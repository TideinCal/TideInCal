/**
 * Golden Hour ICS calendar generation using SunCalc.
 * Isolated from moon and tide logic. Two events per day: morning (sunrise → goldenHourEnd), evening (goldenHour → sunset).
 */
import SunCalc from 'suncalc';

function formatDateForICS(date) {
  return new Date(date).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
}

function getLocalDateKey(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function getTimezoneOffsetMs(utcMs, timezone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(utcMs));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const localAsUtcMs = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
    Number(values.hour),
    Number(values.minute),
    Number(values.second)
  );
  return localAsUtcMs - utcMs;
}

function localDateTimeToUtcMs(dateKey, hour, timezone) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const localAsUtcMs = Date.UTC(year, month - 1, day, hour);
  let utcMs = localAsUtcMs;
  for (let i = 0; i < 3; i += 1) {
    utcMs = localAsUtcMs - getTimezoneOffsetMs(utcMs, timezone);
  }
  return utcMs;
}

function addDaysToDateKey(dateKey, days) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function validWindow(start, end) {
  return start instanceof Date &&
    end instanceof Date &&
    Number.isFinite(start.getTime()) &&
    Number.isFinite(end.getTime()) &&
    end > start;
}

/**
 * Generate Golden Hour ICS calendar content.
 * @param {Object} opts
 * @param {number} opts.lat - Latitude
 * @param {number} opts.lng - Longitude
 * @param {string} opts.locationName - Display name for the location
 * @param {Date} opts.startDate - Start of date range
 * @param {Date} opts.endDate - End of date range
 * @param {string} [opts.timezone='UTC'] - IANA timezone for the location
 * @returns {string} ICS content
 */
export function generateGoldenHourICS({ lat, lng, locationName, startDate, endDate, timezone = 'UTC' }) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start) {
    throw new Error('Golden Hour requires a valid date range');
  }
  const events = [];
  const startDateKey = getLocalDateKey(start, timezone);
  const endDateKey = getLocalDateKey(end, timezone);

  for (let dateKey = startDateKey; dateKey <= endDateKey; dateKey = addDaysToDateKey(dateKey, 1)) {
    // A location-local noon identifies the requested civil day without depending
    // on the server/browser timezone. SunCalc returns absolute Date instances.
    const date = new Date(localDateTimeToUtcMs(dateKey, 12, timezone));
    const times = SunCalc.getTimes(date, lat, lng);

    if (validWindow(times.sunrise, times.goldenHourEnd)) {
      const dtStart = new Date(times.sunrise);
      const dtEnd = new Date(times.goldenHourEnd);
      const uid = `golden-morning-${lat}-${lng}-${dateKey}@tideincal.com`;
      events.push(`BEGIN:VEVENT
UID:${uid}
SEQUENCE:0
DTSTAMP:${formatDateForICS(new Date())}
DTSTART:${formatDateForICS(dtStart)}
DTEND:${formatDateForICS(dtEnd)}
SUMMARY:☀️ Morning Golden Hour • ${(locationName || 'Location').replace(/\n/g, ' ')}
DESCRIPTION:Location: ${(locationName || 'Location').replace(/\n/g, ' ')}\\nWindow: Sunrise to golden hour end
LOCATION:${(locationName || '').replace(/\n/g, ' ')}
STATUS:CONFIRMED
END:VEVENT`);
    }

    if (validWindow(times.goldenHour, times.sunset)) {
      const dtStart = new Date(times.goldenHour);
      const dtEnd = new Date(times.sunset);
      const uid = `golden-evening-${lat}-${lng}-${dateKey}@tideincal.com`;
      events.push(`BEGIN:VEVENT
UID:${uid}
SEQUENCE:0
DTSTAMP:${formatDateForICS(new Date())}
DTSTART:${formatDateForICS(dtStart)}
DTEND:${formatDateForICS(dtEnd)}
SUMMARY:☀️ Evening Golden Hour • ${(locationName || 'Location').replace(/\n/g, ' ')}
DESCRIPTION:Location: ${(locationName || 'Location').replace(/\n/g, ' ')}\\nWindow: Golden hour start to sunset
LOCATION:${(locationName || '').replace(/\n/g, ' ')}
STATUS:CONFIRMED
END:VEVENT`);
    }
  }

  const calendarName = `☀️ Golden Hour - ${(locationName || 'Location').replace(/\n/g, ' ')}`;
  return `BEGIN:VCALENDAR
VERSION:2.0
CALSCALE:GREGORIAN
PRODID:-//Tide In Calendar//GoldenHour//EN
METHOD:PUBLISH
X-WR-CALNAME:${calendarName}
X-WR-TIMEZONE:${timezone}
${events.join('\n')}
END:VCALENDAR`;
}
