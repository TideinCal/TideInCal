// server/routes/__tests__/checkout.test.js
import { describe, it, expect } from 'vitest';
import { ObjectId } from 'mongodb';
import { attributionTouchFromQuery, mergeAttributionRecord } from '../../attribution/index.js';
import { checkoutSchema, getProCouponSessionOptions, recordCheckoutStarted } from '../checkout.js';

describe('Golden Hour checkout station requirement', () => {
  it('rejects a standalone Golden Hour checkout request', () => {
    const result = checkoutSchema.safeParse({
      plan: 'single',
      goldenOnly: true,
      goldenLat: 49.28,
      goldenLng: -123.12,
      goldenLocationName: 'Vancouver'
    });
    expect(result.success).toBe(false);
  });

  it('accepts a selected-station tide and Golden Hour bundle', () => {
    const result = checkoutSchema.safeParse({
      plan: 'single',
      stationID: '9414290',
      stationTitle: 'San Francisco',
      country: 'usa',
      includeGoldenHour: true
    });
    expect(result.success).toBe(true);
    expect(result.data.includeGoldenHour).toBe(true);
  });
});

describe('getProCouponSessionOptions (Pro coupon at checkout)', () => {
  const testCouponId = 'Qs5nl4do';

  it('applies coupon when plan is unlimited, useProOffer is true, and env coupon is set', () => {
    const result = getProCouponSessionOptions('unlimited', true, testCouponId);
    expect(result.allow_promotion_codes).toBe(false);
    expect(result.discounts).toEqual([{ coupon: testCouponId }]);
  });

  it('applies coupon when useProOffer is string "true" (client JSON)', () => {
    const result = getProCouponSessionOptions('unlimited', 'true', testCouponId);
    expect(result.allow_promotion_codes).toBe(false);
    expect(result.discounts).toEqual([{ coupon: testCouponId }]);
  });

  it('does not apply coupon when useProOffer is false', () => {
    const result = getProCouponSessionOptions('unlimited', false, testCouponId);
    expect(result.allow_promotion_codes).toBe(true);
    expect(result.discounts).toBeUndefined();
  });

  it('does not apply coupon when useProOffer is undefined', () => {
    const result = getProCouponSessionOptions('unlimited', undefined, testCouponId);
    expect(result.allow_promotion_codes).toBe(true);
    expect(result.discounts).toBeUndefined();
  });

  it('does not apply coupon when env coupon is missing', () => {
    const result = getProCouponSessionOptions('unlimited', true, undefined);
    expect(result.allow_promotion_codes).toBe(true);
    expect(result.discounts).toBeUndefined();
  });

  it('does not apply coupon when env coupon is empty string', () => {
    const result = getProCouponSessionOptions('unlimited', true, '  ');
    expect(result.allow_promotion_codes).toBe(true);
    expect(result.discounts).toBeUndefined();
  });

  it('does not apply coupon for single plan even with useProOffer and coupon set', () => {
    const result = getProCouponSessionOptions('single', true, testCouponId);
    expect(result.allow_promotion_codes).toBe(true);
    expect(result.discounts).toBeUndefined();
  });

  it('trims env coupon value', () => {
    const result = getProCouponSessionOptions('unlimited', true, `  ${testCouponId}  `);
    expect(result.discounts).toEqual([{ coupon: testCouponId }]);
  });
});

describe('checkout-started authority', () => {
  it('records only after Stripe returns a Checkout Session and deduplicates retries', async () => {
    const rows = [];
    const db = { collection: () => ({
      insertOne: async (doc) => {
        if (rows.some((row) => row.eventName === doc.eventName && row.dedupeKey === doc.dedupeKey)) {
          const error = new Error('duplicate');
          error.code = 11000;
          throw error;
        }
        rows.push(doc);
      },
    }) };
    const user = {
      _id: new ObjectId(),
      isTest: false,
      acquisition: mergeAttributionRecord(null, attributionTouchFromQuery({ utm_campaign: 'launch' }, '/')),
    };
    const validated = { plan: 'single', country: 'usa' };
    expect(await recordCheckoutStarted({ db, user, validated, session: null }))
      .toMatchObject({ recorded: false });
    expect(rows).toHaveLength(0);
    expect((await recordCheckoutStarted({ db, user, validated, session: { id: 'cs_1' } })).recorded).toBe(true);
    expect((await recordCheckoutStarted({ db, user, validated, session: { id: 'cs_1' } })).recorded).toBe(false);
    expect(rows).toHaveLength(1);
  });
});
