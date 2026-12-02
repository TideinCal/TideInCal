import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ObjectId } from 'mongodb';

const { checkoutCreate, generateICS, generateGoldenHourICS, mergeIcs, db } = vi.hoisted(() => ({
  checkoutCreate: vi.fn(async () => ({ id: 'cs_test', url: 'https://checkout.test/session' })),
  generateICS: vi.fn(async () => 'TIDE_ICS'),
  generateGoldenHourICS: vi.fn(() => 'GOLDEN_ICS'),
  mergeIcs: vi.fn(() => 'COMBINED_ICS'),
  db: { collection: vi.fn() }
}));

vi.mock('stripe', () => ({
  default: class StripeMock {
    checkout = { sessions: { create: checkoutCreate } };
    subscriptions = { retrieve: vi.fn() };
  }
}));
vi.mock('csurf', () => ({ default: () => (_req, _res, next) => next() }));
vi.mock('../../auth/index.js', () => ({
  attachUser: (req, _res, next) => {
    req.user = { _id: '65b000000000000000000001', email: 'test@example.com' };
    next();
  },
  requireAuth: (_req, _res, next) => next()
}));
vi.mock('../../db/index.js', () => ({ getDatabase: () => db }));
vi.mock('../../ics/index.js', () => ({
  generateICS,
  mergeTideAndGoldenHourICS: mergeIcs
}));
vi.mock('../../ics/goldenHour.js', () => ({ generateGoldenHourICS }));
vi.mock('../../services/refund/purchaseRefundHelpers.js', () => ({
  hasProSubscriptionFullyRefundedPurchase: vi.fn(async () => false),
  purchaseNotFullyRefundedFilter: { fullyRefundedAt: { $exists: false } }
}));

import checkoutRouter from '../checkout.js';
import downloadsRouter from '../downloads.js';

const userId = new ObjectId('65b000000000000000000001');
const activeUser = {
  _id: userId,
  email: 'test@example.com',
  subscriptionStatus: 'active',
  subscriptionCurrentPeriodEnd: new Date('2027-01-01T00:00:00Z')
};

function appFor(router) {
  const app = express();
  app.use(express.json());
  app.use(router);
  return app;
}

beforeEach(() => {
  process.env.APP_URL = 'https://tideincal.test';
  process.env.STRIPE_PRICE_SINGLE = 'price_tide';
  process.env.STRIPE_PRICE_GOLDEN = 'price_golden';
  checkoutCreate.mockClear();
  generateICS.mockClear();
  generateGoldenHourICS.mockClear();
  mergeIcs.mockClear();
  db.collection.mockImplementation((name) => {
    if (name === 'users') return {
      findOne: vi.fn(async () => activeUser),
      updateOne: vi.fn(async () => ({}))
    };
    if (name === 'subscription_downloads') return {
      findOne: vi.fn(async () => null),
      updateOne: vi.fn(async () => ({}))
    };
    if (name === 'purchases') return {
      findOne: vi.fn(async () => null)
    };
    throw new Error(`unexpected collection: ${name}`);
  });
});

describe('Golden Hour checkout routes', () => {
  it('rejects standalone Golden Hour, including a request that also supplies a station', async () => {
    const response = await request(appFor(checkoutRouter)).post('/session').send({
      plan: 'single',
      stationID: '9414290',
      stationTitle: 'spoofed',
      country: 'usa',
      goldenOnly: true
    });

    expect(response.status).toBe(400);
    expect(checkoutCreate).not.toHaveBeenCalled();
  });

  it('creates a valid station tide + Golden Hour bundle with canonical station metadata', async () => {
    db.collection.mockImplementation((name) => {
      if (name === 'users') return {
        findOne: vi.fn(async () => ({ _id: userId, email: 'test@example.com' })),
        updateOne: vi.fn(async () => ({}))
      };
      throw new Error(`unexpected collection: ${name}`);
    });
    const response = await request(appFor(checkoutRouter)).post('/session').send({
      plan: 'single',
      stationID: '9414290',
      stationTitle: 'spoofed',
      country: 'usa',
      includeGoldenHour: true
    });

    expect(response.status).toBe(200);
    expect(checkoutCreate).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'payment',
      line_items: [{ price: 'price_tide', quantity: 1 }, { price: 'price_golden', quantity: 1 }],
      metadata: expect.objectContaining({
        stationID: '9414290',
        stationTitle: 'SAN FRANCISCO (Golden Gate)',
        country: 'usa',
        goldenLocationSource: 'station',
        productType: 'tide_and_golden'
      })
    }));
  });

  it('generates one combined Pro file from the supported station', async () => {
    const response = await request(appFor(downloadsRouter)).post('/generate').send({
      stationID: '9414290',
      stationTitle: 'spoofed',
      country: 'usa',
      includeGoldenHour: true
    });

    expect(response.status).toBe(200);
    expect(generateGoldenHourICS).toHaveBeenCalledWith(expect.objectContaining({
      locationName: 'SAN FRANCISCO (Golden Gate)'
    }));
    expect(mergeIcs).toHaveBeenCalled();
    expect(response.text).toBe('COMBINED_ICS');
  });

  it('allows only a matching historical Pro location to regenerate', async () => {
    db.collection.mockImplementation((name) => {
      if (name === 'users') return {
        findOne: vi.fn(async () => activeUser),
        updateOne: vi.fn(async () => ({}))
      };
      if (name === 'purchases') return { findOne: vi.fn(async () => null) };
      if (name === 'subscription_downloads') return {
        findOne: vi.fn(async (query) => query.lat === 49.28 && query.lng === -123.12 ? { _id: new ObjectId() } : null),
        updateOne: vi.fn(async () => ({}))
      };
      throw new Error(`unexpected collection: ${name}`);
    });
    const app = appFor(downloadsRouter);

    const historical = await request(app).post('/golden').send({
      lat: 49.28, lng: -123.12, locationName: 'Legacy', legacyHistory: true
    });
    const newLocation = await request(app).post('/golden').send({
      lat: 49.29, lng: -123.13, locationName: 'New', legacyHistory: true
    });

    expect(historical.status).toBe(200);
    expect(newLocation.status).toBe(403);
  });

  it('regenerates an owned existing Golden Hour purchase', async () => {
    db.collection.mockImplementation((name) => {
      if (name === 'users') return { updateOne: vi.fn(async () => ({})) };
      if (name === 'purchases') return {
        findOne: vi.fn(async () => ({
          _id: new ObjectId(),
          product: 'golden',
          purchaseDate: new Date('2026-01-01T00:00:00Z'),
          expiresAt: new Date('2027-01-01T00:00:00Z'),
          regenerationParams: { lat: 49.28, lng: -123.12, locationName: 'Legacy' }
        }))
      };
      throw new Error(`unexpected collection: ${name}`);
    });

    const response = await request(appFor(downloadsRouter))
      .post('/golden/regenerate/65b000000000000000000002')
      .send({});

    expect(response.status).toBe(200);
    expect(response.text).toBe('GOLDEN_ICS');
  });
});
