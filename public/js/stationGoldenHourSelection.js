(function attachStationGoldenHourSelection(global) {
  function createStationContext({ stationID, stationTitle, country, lat, lon }, includeGoldenHour = false) {
    return {
      stationID,
      stationTitle,
      country,
      lat,
      lon,
      includeGoldenHour: includeGoldenHour === true
    };
  }

  function withGoldenHourChoice(context, includeGoldenHour) {
    return {
      ...context,
      includeGoldenHour: includeGoldenHour === true
    };
  }

  global.TideInCalStationGolden = Object.freeze({
    createStationContext,
    withGoldenHourChoice
  });
})(window);
