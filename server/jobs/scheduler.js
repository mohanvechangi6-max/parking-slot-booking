const bookingService = require('../services/bookingService');

const jobs = [
  ['expire unpaid checkout holds', bookingService.expireCheckoutHolds],
  ['expire no-show bookings', bookingService.expireNoShows],
  ['cancel unapproved bookings', bookingService.cancelUnapprovedBookings],
  ['send upcoming reservation reminders', bookingService.sendReminders],
  ['send parking-ends-soon reminders', bookingService.sendEndingSoonReminders],
];

let running = false;
let timer = null;

const runJobsOnce = async () => {
  if (running) return;
  running = true;
  try {
    for (const [name, job] of jobs) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await job();
      } catch (error) {
        console.error(`Scheduled job "${name}" failed:`, error.message);
      }
    }
  } finally {
    running = false;
  }
};

const startScheduler = (intervalMs = 30_000) => {
  runJobsOnce();
  timer = setInterval(runJobsOnce, intervalMs);
  timer.unref();
};

const stopScheduler = () => { if (timer) clearInterval(timer); timer = null; };

module.exports = { startScheduler, stopScheduler, runJobsOnce };
