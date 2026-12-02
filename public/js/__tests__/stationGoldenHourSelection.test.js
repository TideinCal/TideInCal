import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';

const filename = fileURLToPath(import.meta.url);
const source = fs.readFileSync(
  path.resolve(path.dirname(filename), '..', 'stationGoldenHourSelection.js'),
  'utf8'
);

function selectionApi() {
  const context = { window: {} };
  vm.runInNewContext(source, context);
  return context.window.TideInCalStationGolden;
}

describe('station Golden Hour selection', () => {
  it('carries a checked popup choice into the station checkout context', () => {
    const api = selectionApi();
    const context = api.createStationContext({
      stationID: '9414290',
      stationTitle: 'SAN FRANCISCO (Golden Gate)',
      country: 'usa',
      lat: 37.8,
      lon: -122.4
    }, true);

    expect(context.includeGoldenHour).toBe(true);
    expect(context.stationID).toBe('9414290');
  });

  it('allows the plan modal to change the popup choice before checkout', () => {
    const api = selectionApi();
    const popupContext = api.createStationContext({
      stationID: '9414290',
      stationTitle: 'SAN FRANCISCO (Golden Gate)',
      country: 'usa'
    }, true);

    expect(api.withGoldenHourChoice(popupContext, false)).toMatchObject({
      stationID: '9414290',
      includeGoldenHour: false
    });
  });

  it('creates an unchecked choice for a newly selected station, including Pro flow state', () => {
    const api = selectionApi();
    const previousStation = api.createStationContext({ stationID: '9414290', country: 'usa' }, true);
    const nextStation = api.createStationContext({ stationID: '8720218', country: 'usa' }, false);

    expect(previousStation.includeGoldenHour).toBe(true);
    expect(nextStation).toMatchObject({ stationID: '8720218', includeGoldenHour: false });
  });
});
