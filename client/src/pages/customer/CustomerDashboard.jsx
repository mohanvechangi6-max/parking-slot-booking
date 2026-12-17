import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { QRCodeCanvas } from 'qrcode.react';
import { bookingService, parkingService, paymentService } from '../../services/parkbayService';
import { useConfirm, Spinner } from '../../components/ui';
import SupportCenter from '../../components/SupportCenter';
import { formatMoney, statusLabel } from '../../utils/format';
import { directionsUrl } from '../../utils/maps';
import { getErrorMessage } from '../../services/api';
import { openRazorpayCheckout } from '../../services/razorpay';
import authService from '../../services/authService';
import { useAuth } from '../../context/AuthContext';
import { useConfig } from '../../context/ConfigContext';
import { socket } from '../../services/socket';

const SECTIONS = [['', 'My bookings'], ['payments', 'Payments'], ['support', 'Help & complaints'], ['profile', 'Profile']];
const TABS = [['upcoming', 'Upcoming'], ['active', 'Active parking'], ['completed', 'Completed'], ['cancelled', 'Cancelled']];
const tabOf = (b, now) => {
  if (b.status === 'active') return 'active';
  if (b.status === 'completed') return 'completed';
  if (['cancelled', 'expired'].includes(b.status)) return 'cancelled';
  return new Date(b.endTime) > now ? 'upcoming' : 'cancelled';
};
const fmt = (value) => (value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const duration = (ms) => {
  const minutes = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(minutes / 60);
  return h ? `${h} h ${minutes % 60} min` : `${minutes} min`;
};

function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), intervalMs); return () => clearInterval(t); }, [intervalMs]);
  return now;
}

export default function CustomerDashboard() {
  const { user, setUser, replaceToken } = useAuth();
  const { pathname, state } = useLocation(); const navigate = useNavigate(); const [query] = useSearchParams();
  const section = pathname.replace(/^\/dashboard\/?/, '').split('/')[0];
  const [bookings, setBookings] = useState([]); const [payments, setPayments] = useState([]); const [loading, setLoading] = useState(true);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(state?.notice || ''); const [dialog, confirm] = useConfirm();
  const [tab, setTab] = useState('upcoming'); const [complaintBooking, setComplaintBooking] = useState('');
  const now = useNow();

  const load = useCallback(async () => {
    try {
      const [b, p] = await Promise.all([bookingService.mine({ limit: 100 }), paymentService.mine({ limit: 100 })]);
      setBookings(b.bookings); setPayments(p.payments); setError('');
    } catch (e) { setError(getErrorMessage(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { socket.on('booking:updated', load); return () => socket.off('booking:updated', load); }, [load]);

  const grouped = useMemo(() => {
    const groups = { upcoming: [], active: [], completed: [], cancelled: [] };
    bookings.forEach((b) => groups[tabOf(b, now)].push(b));
    groups.upcoming.sort((a, b) => new Date(a.startTime) - new Date(b.startTime));
    return groups;
  }, [bookings, now]);
  // Open the tab that holds a booking linked from a notification (/bookings/:id).
  useEffect(() => {
    const target = query.get('booking');
    const found = target && bookings.find((b) => b._id === target);
    if (found) setTab(tabOf(found, new Date()));
    else if (!target && grouped.active.length && !grouped.upcoming.length) setTab('active');
  }, [query, bookings, grouped.active.length, grouped.upcoming.length]);

  const cancel = async (b) => {
    const paid = b.paymentStatus === 'paid';
    const answer = await confirm({ title: 'Cancel this reservation?', message: paid ? 'Cancellations before the cutoff get a full refund to your original payment method.' : 'Nothing has been paid, so there is no charge.', confirmLabel: 'Cancel booking', tone: 'danger' });
    if (!answer.confirmed) return;
    try { await bookingService.cancel(b._id, 'Cancelled by customer'); setNotice(paid ? 'Reservation cancelled. Your refund has been initiated.' : 'Reservation cancelled.'); await load(); } catch (e) { setError(getErrorMessage(e)); }
  };
  const resumePayment = async (b) => {
    try { const { checkout } = await bookingService.checkout(b._id); const response = await openRazorpayCheckout(checkout); await paymentService.verify(response); setNotice('Payment verified. Booking confirmed.'); await load(); } catch (e) { if (e?.payload) await paymentService.failure({ ...e.payload, reason: e.reason }); else setError(e?.dismissed ? 'Checkout closed. You can resume payment while the hold is active.' : getErrorMessage(e)); }
  };
  const reportProblem = (b) => { setComplaintBooking(b._id); navigate('/dashboard/support'); };

  return <main className="customer-dashboard mx-auto max-w-6xl px-5 py-10">{dialog}
    <header className="customer-dashboard-heading mb-8 flex flex-wrap items-end justify-between gap-5">
      <div>
        <p className="customer-dashboard-kicker">CUSTOMER DASHBOARD</p>
        <h1>Hi, <span>{user?.name?.split(' ')[0]}</span></h1>
        <p className="customer-dashboard-lede">Your bookings, parking activity, payments and support — all in one place.</p>
      </div>
      <Link className="customer-dashboard-find" to="/parkings">Find parking <b aria-hidden="true">↗</b></Link>
    </header>
    <nav className="mb-6 flex flex-wrap gap-2" aria-label="Dashboard sections">{SECTIONS.map(([path, label]) => <NavLink key={path} end to={`/dashboard${path ? `/${path}` : ''}`} className={({ isActive }) => `customer-section-tab customer-section-tab-${path || 'bookings'} rounded-full px-4 py-2 text-sm${isActive ? ' is-active' : ''}`}>{label}</NavLink>)}</nav>
    {notice && <p className="mb-4 rounded bg-green-50 p-3 text-green-800" role="status">{notice}</p>}{error && <p className="mb-4 rounded bg-red-50 p-3 text-red-800" role="alert">{error}</p>}

    {loading ? <Spinner label="Loading your dashboard…" /> : section === 'payments' ? <Payments payments={payments} onError={setError} />
      : section === 'support' ? <SupportCenter bookings={bookings} presetBookingId={complaintBooking} onPresetUsed={() => setComplaintBooking('')} />
      : section === 'profile' ? <Profile user={user} onSaved={(next) => { setUser(next); setNotice('Profile updated.'); }} onPasswordChanged={(token) => { replaceToken(token); setNotice('Password changed.'); }} onError={setError} />
      : <>
        <div className="mb-5 flex flex-wrap gap-2" role="tablist">{TABS.map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`customer-booking-filter customer-booking-filter-${key} rounded-lg border px-4 py-2 text-sm${tab === key ? ' is-active' : ''}`}>{label} <span className="ml-1 opacity-70">{grouped[key].length}</span></button>)}</div>
        {grouped[tab].length === 0 ? <section className="customer-empty-panel rounded-2xl p-8 shadow"><h2 className="text-xl font-semibold">{tab === 'upcoming' ? 'No upcoming reservations' : tab === 'active' ? 'No vehicle parked right now' : tab === 'completed' ? 'No completed bookings yet' : 'No cancelled bookings'}</h2>{tab === 'upcoming' && <><p className="mt-2 text-slate-600">Search parking near you to make a reservation.</p><Link className="mt-4 inline-block text-blue-800 underline" to="/parkings">Browse parking</Link></>}</section>
          : <section className="grid gap-4">{grouped[tab].map((b) => <Ticket key={b._id} booking={b} now={now} highlighted={query.get('booking') === b._id} onCancel={() => cancel(b)} onPay={() => resumePayment(b)} onReport={() => reportProblem(b)} onReviewed={() => { setNotice('Thanks for your review!'); load(); }} onError={setError} />)}</section>}
      </>}
  </main>;
}

function Ticket({ booking: b, now, highlighted, onCancel, onPay, onReport, onReviewed, onError }) {
  const { config } = useConfig();
  const offline = b.paymentMethod === 'offline';
  const place = b.parking?.location?.coordinates;
  const start = new Date(b.startTime); const end = new Date(b.endTime);
  const left = end - now; const overstay = b.status === 'active' && left < 0;
  const graceEnds = new Date(start.getTime() + (config?.checkInGraceMinutes ?? 15) * 60000);
  const refund = b.paymentStatus === 'refunded' ? `Refunded ${formatMoney(b.refundAmount || b.amount)}` : b.paymentStatus === 'refund_pending' ? `Refund of ${formatMoney(b.refundAmount || b.amount)} in progress (5–7 working days)` : null;
  const payLine = offline
    ? (b.paymentStatus === 'paid' ? `Paid at parking · ${formatMoney(b.payment?.amount ?? b.amount)}` : `Pay ${formatMoney(b.amount)} at the parking counter (cash / UPI / card)`)
    : `Online · ${statusLabel(b.paymentStatus)}`;
  return <article className={`grid gap-5 rounded-2xl bg-white p-5 shadow md:grid-cols-[1fr_auto] ${highlighted ? 'ring-2 ring-blue-800' : ''}`}>
    <div>
      <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-bold">{b.parking?.name || 'Parking'}</h2><span className="rounded-full bg-slate-100 px-3 py-1 text-xs">{statusLabel(b.status)}</span>{b.approvalStatus === 'awaiting' && <span className="rounded-full bg-amber-50 px-3 py-1 text-xs text-amber-900">Awaiting owner approval</span>}<span className={`rounded-full px-3 py-1 text-xs ${b.paymentStatus === 'paid' ? 'bg-emerald-50 text-emerald-800' : 'bg-blue-50'}`}>{payLine}</span></div>
      <p className="mt-1 text-sm text-slate-600">{[b.parking?.address?.line1, b.parking?.address?.city].filter(Boolean).join(', ')}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        <div><dt className="text-slate-500">Booking ID</dt><dd className="font-mono font-semibold">{b.bookingCode}</dd></div>
        <div><dt className="text-slate-500">Slot</dt><dd className="font-semibold">{b.slotNumber}</dd></div>
        <div><dt className="text-slate-500">Vehicle</dt><dd className="font-semibold">{b.vehicleNumber} · {b.vehicleType}</dd></div>
        <div><dt className="text-slate-500">Entry (booked)</dt><dd>{fmt(b.startTime)}</dd></div>
        <div><dt className="text-slate-500">Exit (booked)</dt><dd>{fmt(b.endTime)}</dd></div>
        <div><dt className="text-slate-500">Amount</dt><dd className="font-semibold">{formatMoney(b.amount)}{b.overstayCharge ? ` + ${formatMoney(b.overstayCharge)} overstay` : ''}</dd></div>
        {b.checkedInAt && <div><dt className="text-slate-500">Entered at</dt><dd>{fmt(b.checkedInAt)}</dd></div>}
        {b.checkedOutAt && <div><dt className="text-slate-500">Exited at</dt><dd>{fmt(b.checkedOutAt)}</dd></div>}
      </dl>
      {b.status === 'active' && <p className={`mt-3 rounded-lg p-3 text-sm font-semibold ${overstay ? 'bg-rose-50 text-rose-800' : left < 15 * 60000 ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`} role="status">{overstay ? `Overstaying by ${duration(-left)} — extra time is charged per started hour after a ${config?.overstayGraceMinutes ?? 10}-minute grace period.` : `Time left: ${duration(left)} (until ${end.toLocaleTimeString([], { timeStyle: 'short' })})`}</p>}
      {b.status === 'confirmed' && offline && b.paymentStatus !== 'paid' && now < graceEnds && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Check in by {graceEnds.toLocaleTimeString([], { timeStyle: 'short' })} or the slot is released automatically.</p>}
      {b.status === 'confirmed' && start > now && <p className="mt-3 text-sm text-slate-600">Starts in {duration(start - now)}.</p>}
      {refund && <p className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">Refund status: {refund}</p>}
      {b.cancellationReason && <p className="mt-2 text-sm text-slate-500">Reason: {b.cancellationReason}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {b.status === 'pending' && !offline && b.paymentStatus !== 'paid' && <button className="rounded bg-blue-800 px-3 py-2 text-sm text-white" onClick={onPay}>Complete payment</button>}
        {['pending', 'confirmed'].includes(b.status) && <button className="customer-cancel-button rounded px-3 py-2 text-sm" onClick={onCancel}>Cancel reservation</button>}
        {place && ['pending', 'confirmed', 'active'].includes(b.status) && <a className="rounded border px-3 py-2 text-sm" href={directionsUrl(place[1], place[0])} target="_blank" rel="noreferrer">Directions ↗</a>}
        {b.payment?._id && ['paid', 'refund_pending', 'refunded'].includes(b.payment.status) && <button type="button" className="rounded border px-3 py-2 text-sm" onClick={() => paymentService.openReceipt(b.payment._id).catch((e) => onError(getErrorMessage(e)))}>Receipt</button>}
        <button className="rounded border px-3 py-2 text-sm" onClick={onReport}>Report a problem</button>
      </div>
      {b.status === 'completed' && !b.reviewed && <Review booking={b} onDone={onReviewed} onError={onError} />}
    </div>
    {b.qrValue && <div className="text-center"><QRCodeCanvas value={b.qrValue} size={148} includeMargin /><p className="mt-1 text-xs text-slate-500">Show at entry &amp; exit</p><p className="font-mono text-xs">{b.bookingCode}</p></div>}
  </article>;
}

function Review({ booking, onDone, onError }) {
  const [rating, setRating] = useState(5); const [comment, setComment] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e) => { e.preventDefault(); setBusy(true); try { await parkingService.addReview(booking.parking._id, { bookingId: booking._id, rating, comment }); onDone(); } catch (err) { onError(getErrorMessage(err)); } finally { setBusy(false); } };
  return <form onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-2 border-t pt-4 text-sm"><label>Rate this parking<select className="ml-2 rounded border p-1" value={rating} onChange={(e) => setRating(Number(e.target.value))}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{'★'.repeat(n)}</option>)}</select></label><input className="min-w-48 flex-1 rounded border p-1" placeholder="Optional comment" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} /><button disabled={busy} className="rounded bg-slate-900 px-3 py-1 text-white">Submit review</button></form>;
}

function Payments({ payments, onError }) {
  if (!payments.length) return <p className="rounded-xl bg-white p-5 text-slate-600">No payments recorded yet.</p>;
  return <div className="overflow-x-auto rounded-xl bg-white shadow"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr><th className="p-3">Receipt</th><th className="p-3">Booking</th><th className="p-3">Parking</th><th className="p-3">Method</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Refund</th><th className="p-3" /></tr></thead><tbody>{payments.map((p) => <tr className="border-t" key={p._id}><td className="p-3">{p.receiptNumber}</td><td className="p-3 font-mono text-xs">{p.booking?.bookingCode}</td><td className="p-3">{p.parking?.name}</td><td className="p-3">{p.provider === 'offline' ? `At parking${p.method && p.method !== 'pay_at_parking' ? ` · ${p.method.toUpperCase()}` : ''}` : `Online${p.method ? ` · ${p.method}` : ''}`}</td><td className="p-3">{formatMoney(p.amount)}</td><td className="p-3">{statusLabel(p.status)}</td><td className="p-3">{p.refund?.amount ? `${formatMoney(p.refund.amount)} · ${p.refund.status}` : '—'}</td><td className="p-3">{['paid', 'refund_pending', 'refunded'].includes(p.status) && <button type="button" className="text-blue-800 underline" onClick={() => paymentService.openReceipt(p._id).catch((e) => onError(getErrorMessage(e)))}>Open receipt</button>}</td></tr>)}</tbody></table></div>;
}

function Profile({ user, onSaved, onPasswordChanged, onError }) {
  const [name, setName] = useState(user?.name || ''); const [phone, setPhone] = useState(user?.phone || '');
  const [vehicleNumber, setVehicleNumber] = useState(user?.defaultVehicleNumber || ''); const [vehicleType, setVehicleType] = useState(user?.defaultVehicleType || 'Car');
  const [currentPassword, setCurrentPassword] = useState(''); const [newPassword, setNewPassword] = useState(''); const [confirmPassword, setConfirmPassword] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const save = async (e) => { e.preventDefault(); try { const r = await authService.updateProfile({ name: name.trim(), phone: phone.trim(), defaultVehicleNumber: vehicleNumber.trim(), defaultVehicleType: vehicleType }); onSaved(r.user); } catch (e2) { onError(getErrorMessage(e2)); } };
  const change = async (e) => { e.preventDefault(); if (newPassword !== confirmPassword) { onError('New passwords do not match.'); return; } try { const r = await authService.changePassword({ currentPassword, newPassword, confirmPassword }); onPasswordChanged(r.token); setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); } catch (e2) { onError(getErrorMessage(e2)); } };
  const uploadPhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { onError('Choose a JPG, PNG, or WebP image.'); return; }
    if (file.size > 5 * 1024 * 1024) { onError('Profile photos must be 5 MB or smaller.'); return; }
    setPhotoBusy(true);
    try { const response = await authService.uploadProfilePhoto(file); onSaved(response.user); } catch (error) { onError(getErrorMessage(error)); } finally { setPhotoBusy(false); }
  };
  const removePhoto = async () => {
    setPhotoBusy(true);
    try { const response = await authService.removeProfilePhoto(); onSaved(response.user); } catch (error) { onError(getErrorMessage(error)); } finally { setPhotoBusy(false); }
  };
  return <section className="grid gap-5 md:grid-cols-2">
    <div className="grid content-start gap-5">
      <div className="rounded-2xl bg-white p-5 shadow">
        <h2 className="mb-4 text-xl font-bold">Profile photo</h2>
        <div className="mb-4 flex items-center gap-4">
          <div className="profile-photo-picker">
            {user?.avatar?.url
              ? <img src={user.avatar.url} alt={`${user.name}'s profile`} className="h-20 w-20 rounded-full border object-cover" />
              : <div className="grid h-20 w-20 place-items-center rounded-full bg-blue-100 text-2xl font-bold text-blue-900" aria-label="Profile photo placeholder">{user?.name?.[0]?.toUpperCase() || 'P'}</div>}
            <label className="profile-photo-camera" title="Choose profile photo" aria-label="Choose profile photo">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8.2 5.5 9.7 3h4.6l1.5 2.5H19a2 2 0 0 1 2 2v9.2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2h3.2Z" /><circle cx="12" cy="12.5" r="3.2" /></svg>
              <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={photoBusy} onChange={uploadPhoto} />
            </label>
          </div>
          <div><p className="font-semibold">{user?.name}</p><p className="text-sm text-slate-500">JPG, PNG, or WebP · up to 5 MB</p></div>
        </div>
        {user?.avatar?.url && <button type="button" disabled={photoBusy} onClick={removePhoto} className="mt-4 rounded-lg border px-3 py-2 text-sm text-rose-700 disabled:opacity-50">Remove photo</button>}
      </div>
      <form onSubmit={save} className="rounded-2xl bg-white p-5 shadow">
        <h2 className="mb-4 text-xl font-bold">Profile details</h2>
        <label className="mb-3 block text-sm">Full name<input className="mt-1 w-full rounded border p-2" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} /></label>
        <label className="mb-3 block text-sm">Phone<input className="mt-1 w-full rounded border p-2" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        <div className="grid grid-cols-2 gap-3"><label className="mb-3 block text-sm">Default vehicle number<input className="mt-1 w-full rounded border p-2 uppercase" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} maxLength={20} /></label><label className="mb-3 block text-sm">Vehicle type<select className="mt-1 w-full rounded border p-2" value={vehicleType} onChange={(e) => setVehicleType(e.target.value)}>{['Car', 'Bike', 'SUV', 'EV'].map((v) => <option key={v}>{v}</option>)}</select></label></div>
        <p className="mb-3 text-sm text-slate-500">Email: {user?.email}</p>
        <button className="rounded bg-slate-900 px-4 py-2 text-white">Save profile</button>
      </form>
    </div>
    <form id="password" onSubmit={change} className="h-fit rounded-2xl bg-white p-5 shadow scroll-mt-28">
      <h2 className="mb-4 text-xl font-bold">Change password</h2>
      {[['Current password', currentPassword, setCurrentPassword], ['New password', newPassword, setNewPassword], ['Confirm new password', confirmPassword, setConfirmPassword]].map(([label, value, set]) => <label key={label} className="mb-3 block text-sm">{label}<input className="mt-1 w-full rounded border p-2" type="password" value={value} onChange={(e) => set(e.target.value)} required minLength={8} /></label>)}
      <button className="rounded bg-slate-900 px-4 py-2 text-white">Update password</button>
    </form>
  </section>;
}
