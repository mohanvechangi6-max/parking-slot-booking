// Time helpers that interpret parking opening hours in the app's time zone
// (APP_TIMEZONE, default Asia/Kolkata) regardless of the server's own zone.
const env = require('../config/env');

const partsFormatterCache = new Map();
const getFormatter = (timeZone) => {
  if (!partsFormatterCache.has(timeZone)) {
    partsFormatterCache.set(timeZone, new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }));
  }
  return partsFormatterCache.get(timeZone);
};

const getZonedParts = (date, timeZone = env.timezone) => {
  const parts = Object.fromEntries(
    getFormatter(timeZone).formatToParts(date).map((part) => [part.type, part.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
};

const getOffsetMs = (date, timeZone) => {
  const p = getZonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - (date.getTime() - date.getMilliseconds());
};

// Converts a wall-clock time in `timeZone` into a UTC Date.
const zonedTimeToUtc = (year, month, day, hour, minute, timeZone = env.timezone) => {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const firstOffset = getOffsetMs(new Date(guess), timeZone);
  const candidate = guess - firstOffset;
  const secondOffset = getOffsetMs(new Date(candidate), timeZone);
  return new Date(guess - secondOffset);
};

const parseHHMM = (value) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value || '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

const parseDateKey = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
};

const dateKey = (date, timeZone = env.timezone) => {
  const p = getZonedParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
};

const minutesOfDay = (date, timeZone = env.timezone) => {
  const p = getZonedParts(date, timeZone);
  return p.hour * 60 + p.minute;
};

module.exports = {
  getZonedParts,
  zonedTimeToUtc,
  parseHHMM,
  parseDateKey,
  dateKey,
  minutesOfDay,
};
