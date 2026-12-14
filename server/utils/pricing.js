const AppError = require('./AppError');

const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Billing rule (shown to customers on the booking page):
 * - Every started hour is billed at the hourly price (minimum 1 hour).
 * - When a daily price is set, each full 24 hours is billed at the daily price,
 *   and the remaining hours are capped at one daily price.
 */
const calculateParkingCost = (startTime, endTime, hourlyPrice, dailyPrice) => {
  const start = new Date(startTime);
  const end = new Date(endTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new AppError(400, 'A valid arrival and departure time are required.');
  }
  const hourly = Number(hourlyPrice);
  const daily = dailyPrice == null || dailyPrice === '' ? null : Number(dailyPrice);
  if (!Number.isFinite(hourly) || hourly < 0) {
    throw new AppError(400, 'This parking location has no valid hourly price.');
  }

  const totalMinutes = Math.ceil((end - start) / 60_000);
  const billedHours = Math.max(1, Math.ceil(totalMinutes / 60));

  if (!daily || !Number.isFinite(daily) || daily <= 0) {
    return {
      billedHours,
      days: 0,
      extraHours: billedHours,
      hourlyPrice: hourly,
      dailyPrice: null,
      amount: round2(billedHours * hourly),
    };
  }

  const days = Math.floor(totalMinutes / (24 * 60));
  const remainderMinutes = totalMinutes - days * 24 * 60;
  const extraHours = remainderMinutes > 0 ? Math.ceil(remainderMinutes / 60) : (days === 0 ? 1 : 0);
  const extraCost = Math.min(extraHours * hourly, daily);
  return {
    billedHours,
    days,
    extraHours,
    hourlyPrice: hourly,
    dailyPrice: daily,
    amount: round2(days * daily + extraCost),
  };
};

const toPaise = (amount) => Math.round(Number(amount) * 100);

module.exports = { calculateParkingCost, round2, toPaise };
