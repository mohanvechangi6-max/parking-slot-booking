const escapeHtml = (value) => String(value ?? 'Not provided').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));

const formatReceiptDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Not recorded'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};

const downloadBookingReceipt = (booking, bookingCode) => {
  const paymentStatus = booking.paymentStatus || 'pending';
  const paymentLabel = paymentStatus.charAt(0).toUpperCase() + paymentStatus.slice(1);
  const refundStatus = booking.refundStatus === 'refunded'
    ? 'Refunded'
    : booking.refundStatus === 'pending'
      ? 'Refund pending'
      : 'Not initiated';
  const rows = [
    ['Booking ID', bookingCode],
    ['Booking status', booking.status],
    ['Parking slot', booking.slot?.slotNumber],
    ['Location', booking.slot?.location],
    ['Vehicle', `${booking.vehicleNumber || 'Not provided'} · ${booking.vehicleType || 'Car'}`],
    ...(booking.basePricePerHour != null ? [['Booked hourly rate', `$${Number(booking.basePricePerHour).toFixed(2)}`]] : []),
    ['Peak pricing', booking.peakPeriods?.length
      ? booking.peakPeriods.map((period) => `${period.startTime}-${period.endTime} at ${Number(period.multiplier)}x`).join(', ')
      : 'None'],
    ['Start time', formatReceiptDate(booking.startTime)],
    ['End time', formatReceiptDate(booking.endTime)],
    ['Payment method', booking.paymentMethod || 'UPI'],
    ['Payment status', paymentLabel],
    ...(booking.paidAt ? [['Paid at', formatReceiptDate(booking.paidAt)]] : []),
    ...(booking.status === 'cancelled' ? [['Refund status', refundStatus]] : []),
    ['Total amount', `$${Number(booking.totalFee || 0).toFixed(2)}`],
    ['Receipt date', formatReceiptDate(new Date())],
  ];
  const tableRows = rows.map(([label, value]) => (
    `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`
  )).join('');
  const receipt = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ParkBay receipt ${escapeHtml(bookingCode)}</title>
  <style>
    body{margin:0;padding:40px 18px;background:#f3f5f3;color:#17231f;font:15px/1.5 Arial,sans-serif}
    main{max-width:680px;margin:auto;border:1px solid #dfe5df;border-radius:18px;padding:32px;background:#fff}
    header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e6ebe6;padding-bottom:20px}
    h1{margin:0;font-size:26px}header strong{color:#607a5e;font-size:20px}
    p{color:#657168}table{width:100%;margin-top:22px;border-collapse:collapse}
    th,td{border-bottom:1px solid #edf0ed;padding:12px 4px;text-align:left;vertical-align:top}
    th{width:38%;color:#69756c;font-size:13px;font-weight:600}td{font-weight:700}
    .note{margin-top:24px;padding:14px;border-radius:10px;background:#f3f7f1;color:#586b58;font-size:13px}
    @media print{body{padding:0;background:#fff}main{border:0;box-shadow:none}}
  </style>
</head>
<body>
  <main>
    <header><strong>ParkBay</strong><h1>Booking receipt</h1></header>
    <p>Thank you for choosing ParkBay. Keep this receipt with your booking ticket.</p>
    <table><tbody>${tableRows}</tbody></table>
    <div class="note">Payment status is shown as recorded in your booking. This receipt does not represent a payment confirmation when the status is pending.</div>
  </main>
</body>
</html>`;
  const blob = new Blob([receipt], { type: 'text/html;charset=utf-8' });
  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = `parkbay-receipt-${bookingCode}.html`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
};

export default downloadBookingReceipt;
