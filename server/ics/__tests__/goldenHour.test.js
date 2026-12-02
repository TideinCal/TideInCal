import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SunCalc from 'suncalc';
import { generateGoldenHourICS } from '../goldenHour.js';

function eventFields(ics) {
  return ics.split('BEGIN:VEVENT\n').slice(1).map((event) => Object.fromEntries(
    event.split('\n').filter((line) => line.includes(':')).map((line) => {
      const index = line.indexOf(':');
      return [line.slice(0, index), line.slice(index + 1)];
    })
  ));
}

function utcIcs(date) {
  return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
}

describe('generateGoldenHourICS', () => {
  const originalTimezone = process.env.TZ;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  });

  it.each([
    ['spring DST transition', '2026-03-08T05:00:00Z'],
    ['fall DST transition', '2026-11-01T04:00:00Z'],
    ['non-transition location', '2026-06-01T00:00:00Z'],
  ])('serializes UTC instants for %s', (_name, instant) => {
    const timezone = _name === 'non-transition location' ? 'Asia/Tokyo' : 'America/New_York';
    const ics = generateGoldenHourICS({
      lat: 40.7128,
      lng: -74.006,
      locationName: 'Test Station',
      startDate: new Date(instant),
      endDate: new Date(instant),
      timezone
    });
    const events = eventFields(ics);

    expect(events).toHaveLength(2);
    expect(events.every((event) =>
      event.DTSTAMP.endsWith('Z') && event.DTSTART.endsWith('Z') && event.DTEND.endsWith('Z')
    )).toBe(true);
    expect(events.every((event) => event.DTEND > event.DTSTART)).toBe(true);
  });

  it('matches SunCalc absolute instants for the station-local date', () => {
    const timezone = 'America/New_York';
    const localNoon = new Date('2026-03-08T16:00:00Z');
    const times = SunCalc.getTimes(localNoon, 40.7128, -74.006);
    const events = eventFields(generateGoldenHourICS({
      lat: 40.7128,
      lng: -74.006,
      locationName: 'Test Station',
      startDate: new Date('2026-03-08T05:00:00Z'),
      endDate: new Date('2026-03-08T05:00:00Z'),
      timezone
    }));

    expect(events.map((event) => event.DTSTART)).toEqual([
      utcIcs(times.sunrise),
      utcIcs(times.goldenHour)
    ]);
  });

  it('is independent of the host timezone', () => {
    const input = {
      lat: 40.7128,
      lng: -74.006,
      locationName: 'Test Station',
      startDate: new Date('2026-11-01T04:00:00Z'),
      endDate: new Date('2026-11-02T05:00:00Z'),
      timezone: 'America/New_York'
    };
    process.env.TZ = 'UTC';
    const utcOutput = generateGoldenHourICS(input);
    process.env.TZ = 'America/Los_Angeles';
    const pacificOutput = generateGoldenHourICS(input);

    expect(pacificOutput).toBe(utcOutput);
  });

  it('skips invalid solar windows without emitting invalid ICS', () => {
    const ics = generateGoldenHourICS({
      lat: 89,
      lng: 0,
      locationName: 'Polar Station',
      startDate: new Date('2026-06-21T00:00:00Z'),
      endDate: new Date('2026-06-21T00:00:00Z'),
      timezone: 'UTC'
    });

    expect(eventFields(ics)).toHaveLength(0);
    expect(ics).not.toContain('Invalid Date');
  });
});
