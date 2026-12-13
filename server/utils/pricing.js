const parseTime = (value) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value || '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

const getNextBoundary = (current, periods) => {
  const boundaries = periods.flatMap((period) => [
    parseTime(period.startTime),
    parseTime(period.endTime),
  ]);
  const candidates = boundaries.map((minute) => {
    const candidate = new Date(current);
    candidate.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
    if (candidate <= current) {
      candidate.setDate(candidate.getDate() + 1);
      candidate.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
    }
    return candidate;
  });
  const next = candidates.reduce((nearest, candidate) => (
    !nearest || candidate < nearest ? candidate : nearest
  ), null);

  return next;
};

const getMultiplier = (date, periods) => {
  const minute = date.getHours() * 60 + date.getMinutes();
  const period = periods.find((item) => {
    const start = parseTime(item.startTime);
    const end = parseTime(item.endTime);
    return start !== null && end !== null && minute >= start && minute < end;
  });
  return period ? Number(period.multiplier) : 1;
};

const calculateParkingFee = (startTime, endTime, pricePerHour, periods = []) => {
  const start = new Date(startTime);
  const end = new Date(endTime);
  const baseRate = Number(pricePerHour);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new Error('A valid start and end time are required to calculate parking fees.');
  }
  if (!Number.isFinite(baseRate) || baseRate < 0) {
    throw new Error('A valid hourly parking rate is required.');
  }
  if (!periods.length) {
    return Math.round((((end - start) / 3_600_000) * baseRate + Number.EPSILON) * 100) / 100;
  }

  let current = start;
  let total = 0;
  while (current < end) {
    const nextBoundary = getNextBoundary(current, periods);
    const segmentEnd = nextBoundary && nextBoundary < end ? nextBoundary : end;
    total += ((segmentEnd - current) / 3_600_000)
      * baseRate
      * getMultiplier(current, periods);
    current = segmentEnd;
  }

  return Math.round((total + Number.EPSILON) * 100) / 100;
};

module.exports = { calculateParkingFee, parseTime };
