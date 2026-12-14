const moneyFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const dateFormatter = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });
const timeFormatter = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short' });

export const formatMoney = (value) => moneyFormatter.format(Number(value || 0));
export const formatDateTime = (value) => (value ? dateTimeFormatter.format(new Date(value)) : '—');
export const formatDate = (value) => (value ? dateFormatter.format(new Date(value)) : '—');
export const formatTime = (value) => (value ? timeFormatter.format(new Date(value)) : '—');

export const formatRange = (start, end) => {
  const s = new Date(start);
  const e = new Date(end);
  return s.toDateString() === e.toDateString()
    ? `${formatDate(s)}, ${formatTime(s)} – ${formatTime(e)}`
    : `${formatDateTime(s)} – ${formatDateTime(e)}`;
};

export const timeAgo = (value) => {
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return formatDate(value);
};

// <input type="datetime-local"> value in the browser's local time.
export const toLocalInput = (date) => {
  const d = new Date(date);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};

export const toDateKey = (date) => toLocalInput(date).slice(0, 10);

export const roundUpToQuarter = (date = new Date()) => {
  const d = new Date(date);
  d.setSeconds(0, 0);
  d.setMinutes(Math.ceil((d.getMinutes() + 1) / 15) * 15);
  return d;
};

export const STATUS_LABELS = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  active: 'Active',
  completed: 'Completed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  unpaid: 'Unpaid',
  paid: 'Paid',
  failed: 'Failed',
  refund_pending: 'Refund pending',
  refunded: 'Refunded',
  created: 'Awaiting payment',
  approved: 'Approved',
  rejected: 'Rejected',
  suspended: 'Suspended',
  awaiting: 'Awaiting approval',
  available: 'Available',
  reserved: 'Reserved',
  held: 'On hold',
  occupied: 'Occupied',
  maintenance: 'Blocked',
};

export const statusLabel = (status) => STATUS_LABELS[status] || status;

export const addressLine = (address) => [address?.line1, address?.city, address?.state, address?.postalCode].filter(Boolean).join(', ');
export const hoursLabel = (parking) => (parking.isOpen24Hours ? 'Open 24 hours' : `${parking.openingTime} – ${parking.closingTime}`);

// Mirrors the server's billing rule for an instant on-screen estimate; the
// server's /quote response is always the authoritative amount.
export const estimateCost = (start, end, hourly, daily) => {
  const minutes = Math.ceil((new Date(end) - new Date(start)) / 60000);
  if (!(minutes > 0)) return 0;
  const hours = Math.max(1, Math.ceil(minutes / 60));
  if (!daily) return hours * hourly;
  const days = Math.floor(minutes / 1440);
  const rem = minutes - days * 1440;
  const extra = rem > 0 ? Math.ceil(rem / 60) : (days === 0 ? 1 : 0);
  return days * daily + Math.min(extra * hourly, daily);
};
