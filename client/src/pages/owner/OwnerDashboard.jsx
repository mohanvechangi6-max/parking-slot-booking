import { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ownerService, parkingService } from '../../services/parkbayService';
import { getErrorMessage } from '../../services/api';
import { formatMoney, statusLabel } from '../../utils/format';
import { Spinner, useConfirm } from '../../components/ui';
import { socket } from '../../services/socket';
import { useAuth } from '../../context/AuthContext';
import authService from '../../services/authService';
import { parkingTypes } from '../../utils/parkingTypes';
import { useLiveParkings, useLiveSlotBoard } from '../../hooks/useLiveAvailability';
import AvailabilityBreakdown from '../../components/AvailabilityBreakdown';
import SlotGrid from '../../components/SlotGrid';
import ParkingMap from '../../components/ParkingMap';
import QrParkingScanner from '../../components/QrParkingScanner';
import SupportCenter from '../../components/SupportCenter';

const SECTIONS = [['', 'Overview'], ['bookings', 'Bookings'], ['gate', 'Entry / Exit'], ['parkings', 'Locations'], ['support', 'Help']];
const fmt = (v) => (v ? new Date(v).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export default function OwnerDashboard() {
  const { user, setUser } = useAuth();
  const { pathname } = useLocation();
  const [section, sub] = pathname.replace(/^\/owner\/?/, '').split('/');
  const [parkings, setParkings] = useState([]); const [bookings, setBookings] = useState([]); const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    try {
      const [p, b, a] = await Promise.all([parkingService.mine(), ownerService.bookings({ limit: 100 }), ownerService.analytics(30)]);
      setParkings(p.parkings); setBookings(b.bookings); setAnalytics(a.analytics); setError('');
    } catch (e) { setError(getErrorMessage(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { socket.on('booking:updated', load); return () => socket.off('booking:updated', load); }, [load]);
  const liveParkings = useLiveParkings(parkings);
  const flash = useCallback((message) => { setNotice(message); setError(''); }, []);
  const fail = useCallback((e) => { setError(typeof e === 'string' ? e : getErrorMessage(e)); setNotice(''); }, []);

  return <main className="mx-auto max-w-6xl px-5 py-10">
    <header className="mb-6"><p className="text-sm uppercase tracking-widest text-blue-800">Parking owner</p><h1 className="mt-2 text-3xl font-bold">Owner dashboard</h1></header>
    <nav className="mb-6 flex flex-wrap gap-2" aria-label="Owner sections">{SECTIONS.map(([path, label]) => <NavLink key={path} end to={`/owner${path ? `/${path}` : ''}`} className={({ isActive }) => `rounded-full px-4 py-2 text-sm ${isActive ? 'bg-slate-900 text-white' : 'bg-white shadow'}`}>{label}{path === 'bookings' && bookings.some((b) => b.approvalStatus === 'awaiting' && b.status === 'pending') ? ' •' : ''}</NavLink>)}</nav>
    {!user?.isOwnerVerified && <p className="mb-4 rounded bg-amber-50 p-3 text-sm text-amber-900">Your owner account is not verified yet. ParkBay admins verify owners after checking ownership details; verified owners get a badge customers can see. Raise a request under Help if you need to share documents.</p>}
    {error && <p className="mb-4 rounded bg-red-50 p-3 text-red-800" role="alert">{error}</p>}{notice && <p className="mb-4 rounded bg-green-50 p-3 text-green-800" role="status">{notice}</p>}
    {loading ? <Spinner /> : section === 'bookings' ? <Bookings bookings={bookings} parkings={parkings} reload={load} flash={flash} fail={fail} />
      : section === 'gate' ? <Gate reload={load} flash={flash} fail={fail} />
      : section === 'parkings' ? <Locations parkings={liveParkings} openNew={sub === 'new'} reload={load} flash={flash} fail={fail} />
      : section === 'support' ? <SupportCenter bookings={bookings} />
      : section === 'profile' ? <OwnerProfile user={user} setUser={setUser} flash={flash} fail={fail} />
      : <Overview analytics={analytics} parkings={liveParkings} />}
  </main>;
}

function OwnerProfile({ user, setUser, flash, fail }) {
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [busy, setBusy] = useState(false);

  const saveProfile = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await authService.updateProfile({ name: name.trim(), phone: phone.trim() });
      setUser(response.user);
      flash('Profile updated.');
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const uploadPhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      fail('Choose a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      fail('Profile photos must be 5 MB or smaller.');
      return;
    }
    setBusy(true);
    try {
      const response = await authService.uploadProfilePhoto(file);
      setUser(response.user);
      flash('Profile photo updated.');
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const removePhoto = async () => {
    setBusy(true);
    try {
      const response = await authService.removeProfilePhoto();
      setUser(response.user);
      flash('Profile photo removed.');
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  return <section className="grid gap-5 md:grid-cols-2">
    <div className="rounded-2xl bg-white p-5 shadow">
      <h2 className="mb-4 text-xl font-bold">Profile photo</h2>
      <div className="mb-4 flex items-center gap-4">
        {user?.avatar?.url
          ? <img src={user.avatar.url} alt={`${user.name}'s profile`} className="h-20 w-20 rounded-full border object-cover" />
          : <div className="grid h-20 w-20 place-items-center rounded-full bg-blue-100 text-2xl font-bold text-blue-900" aria-label="Profile photo placeholder">{user?.name?.[0]?.toUpperCase() || 'P'}</div>}
        <div><p className="font-semibold">{user?.name}</p><p className="text-sm text-slate-500">This photo is shown with your owner profile.</p></div>
      </div>
      <label className="block text-sm font-medium">Choose a profile photo
        <input className="mt-2 block w-full text-sm" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={uploadPhoto} />
      </label>
      <p className="mt-2 text-xs text-slate-500">JPG, PNG, or WebP · up to 5 MB</p>
      {user?.avatar?.url && <button type="button" disabled={busy} onClick={removePhoto} className="mt-4 rounded-lg border px-3 py-2 text-sm text-rose-700 disabled:opacity-50">Remove photo</button>}
    </div>
    <form onSubmit={saveProfile} className="rounded-2xl bg-white p-5 shadow">
      <h2 className="mb-4 text-xl font-bold">Owner details</h2>
      <label className="mb-3 block text-sm">Full name
        <input className="mt-1 w-full rounded border p-2" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={80} />
      </label>
      <label className="mb-3 block text-sm">Phone
        <input className="mt-1 w-full rounded border p-2" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required />
      </label>
      <p className="mb-4 text-sm text-slate-500">Email: {user?.email}</p>
      <button disabled={busy} className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50">Save profile</button>
    </form>
  </section>;
}

// ---------------------------------------------------------------- overview
function Overview({ analytics, parkings }) {
  const totals = useMemo(() => parkings.reduce((acc, p) => {
    const a = p.availability || {};
    ['totalSlots', 'availableNow', 'occupiedNow', 'reservedNow', 'maintenanceSlots'].forEach((k) => { acc[k] = (acc[k] || 0) + (a[k] || 0); });
    return acc;
  }, {}), [parkings]);
  const e = analytics?.earnings;
  const max = Math.max(1, ...(analytics?.series || []).map((d) => d.net));
  return <div className="grid gap-6">
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {[['Today', e?.today], ['Last 7 days', e?.week], ['This month', e?.month]].map(([label, v]) => <div key={label} className="rounded-xl bg-white p-4 shadow"><p className="text-sm text-slate-500">Earnings · {label}</p><strong className="text-2xl">{formatMoney(v?.amount || 0)}</strong><p className="text-xs text-slate-500">{v?.bookings || 0} paid booking(s)</p></div>)}
      <div className="rounded-xl bg-white p-4 shadow"><p className="text-sm text-slate-500">All-time net revenue</p><strong className="text-2xl">{formatMoney(analytics?.revenue?.net || 0)}</strong><p className="text-xs text-slate-500">Refunded {formatMoney(analytics?.revenue?.refunded || 0)}</p></div>
    </section>
    <section className="rounded-2xl bg-white p-5 shadow"><h2 className="mb-3 text-lg font-bold">Daily earnings · last 30 days</h2>
      <div className="flex h-40 items-end gap-1" role="img" aria-label="Daily earnings bar chart">{(analytics?.series || []).map((d) => <div key={d.date} className="group relative flex-1"><div className="rounded-t bg-blue-800/80 group-hover:bg-blue-800" style={{ height: `${(d.net / max) * 150}px`, minHeight: d.net ? 2 : 0 }} /><span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-2 py-1 text-xs text-white group-hover:block">{d.date}: {formatMoney(d.net)} · {d.bookings} bookings</span></div>)}</div>
      <div className="mt-1 flex justify-between text-xs text-slate-500"><span>{analytics?.series?.[0]?.date}</span><span>{analytics?.series?.at(-1)?.date}</span></div>
    </section>
    <section className="rounded-2xl bg-white p-5 shadow"><h2 className="mb-3 text-lg font-bold">All locations · live slot status</h2><AvailabilityBreakdown availability={totals} live /></section>
    <section className="grid gap-4 md:grid-cols-2">{parkings.map((p) => <article key={p._id} className="rounded-xl bg-white p-5 shadow"><div className="mb-3 flex justify-between gap-2"><h3 className="font-bold">{p.name}</h3><span className="text-xs">{statusLabel(p.status)}</span></div><AvailabilityBreakdown availability={p.availability} compact /></article>)}</section>
  </div>;
}

// ---------------------------------------------------------------- bookings
const FILTERS = [['live', 'Live & upcoming'], ['awaiting', 'Awaiting approval'], ['active', 'Parked now'], ['completed', 'Completed'], ['cancelled', 'Cancelled'], ['', 'All']];
function Bookings({ bookings: initial, parkings, reload, flash, fail }) {
  const [filter, setFilter] = useState('live'); const [parkingId, setParkingId] = useState(''); const [q, setQ] = useState('');
  const [rows, setRows] = useState(initial); const [busy, setBusy] = useState(false); const [collecting, setCollecting] = useState(null);
  const [dialog, confirm] = useConfirm();
  const fetchRows = useCallback(async () => {
    setBusy(true);
    try { const r = await ownerService.bookings({ limit: 100, ...(filter ? { status: filter } : {}), ...(parkingId ? { parkingId } : {}), ...(q.trim() ? { q: q.trim() } : {}) }); setRows(r.bookings); } catch (e) { fail(e); } finally { setBusy(false); }
  }, [filter, parkingId, q, fail]);
  useEffect(() => { fetchRows(); }, [fetchRows, initial]);
  const act = async (fn, message) => { try { await fn(); flash(message); await reload(); } catch (e) { if (e?.response?.data?.code === 'PAYMENT_DUE') fail(`${e.response.data.message} Use “Collect payment” first.`); else fail(e); } };
  const cancel = async (b) => {
    const answer = await confirm({ title: `Cancel ${b.bookingCode}?`, message: b.paymentStatus === 'paid' ? 'The customer gets a full refund automatically.' : 'The customer is notified and the slot is released.', confirmLabel: 'Cancel booking', tone: 'danger', askReason: true, reasonRequired: true, reasonLabel: 'Reason shown to the customer' });
    if (answer.confirmed) act(() => ownerService.reject(b._id, answer.reason), 'Booking cancelled.');
  };
  return <section>{dialog}
    <div className="mb-4 flex flex-wrap items-center gap-2">{FILTERS.map(([key, label]) => <button key={key} onClick={() => setFilter(key)} className={`rounded-lg border px-3 py-2 text-sm ${filter === key ? 'border-blue-800 bg-blue-800 text-white' : 'bg-white'}`}>{label}</button>)}
      <select aria-label="Location" className="rounded border p-2 text-sm" value={parkingId} onChange={(e) => setParkingId(e.target.value)}><option value="">All locations</option>{parkings.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
      <input aria-label="Search bookings" className="rounded border p-2 text-sm" placeholder="Booking ID, vehicle or slot" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    {busy && <Spinner inline label="Updating…" />}
    {rows.length === 0 ? <p className="rounded-xl bg-white p-5">No bookings match this view.</p> : <div className="grid gap-3">{rows.map((b) => {
      const offline = b.paymentMethod === 'offline'; const unpaid = offline && b.paymentStatus !== 'paid';
      const late = b.status === 'active' && new Date(b.endTime) < new Date();
      return <article key={b._id} className="rounded-xl bg-white p-4 shadow">
        <div className="flex flex-wrap items-start justify-between gap-3"><div>
          <p className="font-bold">{b.parking?.name} · <span className="font-mono">{b.bookingCode}</span> · Slot {b.slotNumber}</p>
          <p className="text-sm">{b.user?.name} · {b.user?.phone} · <strong>{b.vehicleNumber}</strong> ({b.vehicleType})</p>
          <p className="text-sm text-slate-600">{fmt(b.startTime)} → {fmt(b.endTime)}{b.checkedInAt ? ` · in ${fmt(b.checkedInAt)}` : ''}{b.checkedOutAt ? ` · out ${fmt(b.checkedOutAt)}` : ''}</p>
          <p className="mt-1 flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-slate-100 px-2 py-1">{statusLabel(b.status)}</span>{b.approvalStatus === 'awaiting' && <span className="rounded-full bg-amber-50 px-2 py-1 text-amber-900">Needs approval</span>}<span className={`rounded-full px-2 py-1 ${unpaid ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>{offline ? (unpaid ? `Pay at parking · ${formatMoney(b.amount)} due` : 'Paid at parking') : `Online · ${statusLabel(b.paymentStatus)}`}</span>{late && <span className="rounded-full bg-rose-50 px-2 py-1 text-rose-800">Overstaying</span>}{b.overstayCharge > 0 && <span className="rounded-full bg-rose-50 px-2 py-1 text-rose-800">Overstay {formatMoney(b.overstayCharge)}</span>}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {b.status === 'pending' && b.approvalStatus === 'awaiting' && <><button className="rounded bg-green-700 px-3 py-2 text-sm text-white" onClick={() => act(() => ownerService.approve(b._id), 'Booking approved.')}>Approve</button><button className="rounded border px-3 py-2 text-sm" onClick={() => cancel(b)}>Reject</button></>}
          {b.status === 'confirmed' && <button className="rounded bg-blue-800 px-3 py-2 text-sm text-white" onClick={() => act(() => ownerService.checkIn(b._id), 'Vehicle checked in.')}>Check in</button>}
          {unpaid && ['confirmed', 'active'].includes(b.status) && <button className="rounded bg-amber-600 px-3 py-2 text-sm text-white" onClick={() => setCollecting(collecting === b._id ? null : b._id)}>Collect payment</button>}
          {b.status === 'active' && <button disabled={unpaid} title={unpaid ? 'Collect payment first' : ''} className="rounded bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-40" onClick={() => act(() => ownerService.checkOut(b._id), 'Vehicle checked out.')}>Check out</button>}
          {b.status === 'confirmed' && <button className="rounded border px-3 py-2 text-sm" onClick={() => cancel(b)}>Cancel</button>}
        </div></div>
        {collecting === b._id && <CollectPayment booking={b} onDone={async (message) => { setCollecting(null); flash(message); await reload(); }} fail={fail} />}
      </article>;
    })}</div>}
  </section>;
}

function CollectPayment({ booking, onDone, fail, checkOutAfter = false }) {
  const [due, setDue] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => { ownerService.due(booking._id).then((r) => setDue(r.due)).catch(fail); }, [booking._id, fail]);
  const collect = async (method) => {
    setBusy(true);
    try {
      await ownerService.collectPayment(booking._id, method);
      if (checkOutAfter) await ownerService.checkOut(booking._id);
      onDone(`${formatMoney(due.total)} collected by ${method.toUpperCase()}${checkOutAfter ? ' and vehicle checked out' : ''}. Receipt sent to the customer.`);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  if (!due) return <Spinner inline label="Calculating amount due…" />;
  return <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
    <p>Booking {formatMoney(due.amount)}{due.overstayCharge ? ` + overstay ${formatMoney(due.overstayCharge)} (${due.overstayMinutes} min late)` : ''} = <strong className="text-lg">{formatMoney(due.total)}</strong></p>
    <div className="mt-2 flex flex-wrap gap-2">{[['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card']].map(([m, l]) => <button key={m} disabled={busy} className="rounded bg-slate-900 px-3 py-2 text-white disabled:opacity-50" onClick={() => collect(m)}>Received by {l}{checkOutAfter ? ' & check out' : ''}</button>)}</div>
  </div>;
}

// ---------------------------------------------------------------- entry / exit gate
function Gate({ reload, flash, fail }) {
  const [scanning, setScanning] = useState(false); const [code, setCode] = useState(''); const [last, setLast] = useState(null); const [due, setDue] = useState(null);
  const scan = useCallback(async (raw) => {
    setScanning(false); setDue(null);
    try {
      const r = await ownerService.scan(raw.trim());
      setLast(r); flash(r.message); setCode(''); await reload();
    } catch (e) {
      const data = e?.response?.data;
      if (data?.code === 'PAYMENT_DUE' && data.details?.bookingId) {
        // Pay-at-parking ticket scanned for exit: collect first, then check out.
        const d = data.details;
        setDue({ booking: { _id: d.bookingId, bookingCode: d.bookingCode, vehicleNumber: d.vehicleNumber, slotNumber: d.slotNumber }, message: data.message });
        fail(data.message);
      } else fail(e);
    }
  }, [flash, fail, reload]);
  return <section className="grid gap-5 lg:grid-cols-2">
    <div className="rounded-2xl bg-white p-5 shadow"><h2 className="mb-2 text-lg font-bold">Scan a customer's QR ticket</h2><p className="mb-4 text-sm text-slate-600">First scan checks the vehicle in, second scan checks it out. Pay-at-parking customers must pay before exit.</p>
      {scanning ? <><QrParkingScanner onScan={scan} /><button className="mt-3 rounded border px-3 py-2 text-sm" onClick={() => setScanning(false)}>Stop camera</button></> : <button className="rounded bg-blue-800 px-4 py-3 text-white" onClick={() => setScanning(true)}>Open camera scanner</button>}
      <form className="mt-5 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) scan(code); }}><input className="flex-1 rounded border p-2 font-mono text-sm" placeholder="Or paste ticket code (PARKBAY:…)" value={code} onChange={(e) => setCode(e.target.value)} /><button className="rounded bg-slate-900 px-4 text-white">Submit</button></form>
    </div>
    <div className="rounded-2xl bg-white p-5 shadow"><h2 className="mb-3 text-lg font-bold">Last action</h2>
      {due?.booking ? <><p className="text-sm">{due.message}</p><p className="mt-2 font-semibold">{due.booking.vehicleNumber} · Slot {due.booking.slotNumber} · {due.booking.bookingCode}</p><CollectPayment booking={due.booking} checkOutAfter fail={fail} onDone={async (m) => { setDue(null); flash(m); await reload(); }} /></>
        : due ? <p className="text-sm">{due.message} Open <strong>Bookings → Parked now</strong> to collect it.</p>
        : last ? <dl className="grid grid-cols-2 gap-2 text-sm"><dt className="text-slate-500">Action</dt><dd className="font-semibold">{last.action === 'checked_in' ? 'Entry recorded' : 'Exit recorded'}</dd><dt className="text-slate-500">Vehicle</dt><dd>{last.booking.vehicleNumber}</dd><dt className="text-slate-500">Slot</dt><dd>{last.booking.slotNumber}</dd><dt className="text-slate-500">Booking</dt><dd className="font-mono">{last.booking.bookingCode}</dd><dt className="text-slate-500">Entry</dt><dd>{fmt(last.booking.checkedInAt)}</dd><dt className="text-slate-500">Exit</dt><dd>{fmt(last.booking.checkedOutAt)}</dd>{last.booking.overstayCharge > 0 && <><dt className="text-slate-500">Overstay</dt><dd className="text-rose-700">{last.booking.overstayMinutes} min · collect {formatMoney(last.booking.overstayCharge)}</dd></>}</dl>
        : <p className="text-sm text-slate-500">Scan a ticket to record entry or exit.</p>}
    </div>
  </section>;
}

// ---------------------------------------------------------------- locations
const blank = { name: '', description: '', line1: '', city: '', state: '', postalCode: '', latitude: '', longitude: '', parkingType: 'open_air', amenities: '', hourlyPrice: '', dailyPrice: '', totalSlots: 10, openingTime: '08:00', closingTime: '22:00', isOpen24Hours: false, vehicleTypes: ['Car'], acceptsOfflinePayment: true, autoApproveBookings: true };
function Locations({ parkings, openNew, reload, flash, fail }) {
  const [showForm, setShowForm] = useState(openNew || parkings.length === 0); const [form, setForm] = useState(blank); const [busy, setBusy] = useState(false); const [openId, setOpenId] = useState(null);
  const picked = form.latitude !== '' && form.longitude !== '' ? { lat: Number(form.latitude), lng: Number(form.longitude) } : null;
  const useMyLocation = () => navigator.geolocation?.getCurrentPosition((pos) => setForm((f) => ({ ...f, latitude: pos.coords.latitude.toFixed(6), longitude: pos.coords.longitude.toFixed(6) })), () => fail('Location permission was denied. Click on the map instead.'), { enableHighAccuracy: true, timeout: 10000 });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      await parkingService.create({ name: form.name, description: form.description, address: { line1: form.line1, city: form.city, state: form.state, postalCode: form.postalCode }, latitude: Number(form.latitude), longitude: Number(form.longitude), parkingType: form.parkingType, amenities: form.amenities.split(',').map((item) => item.trim()).filter(Boolean), hourlyPrice: Number(form.hourlyPrice), dailyPrice: form.dailyPrice ? Number(form.dailyPrice) : null, totalSlots: Number(form.totalSlots), openingTime: form.openingTime, closingTime: form.closingTime, isOpen24Hours: form.isOpen24Hours, vehicleTypes: form.vehicleTypes, acceptsOfflinePayment: form.acceptsOfflinePayment, autoApproveBookings: form.autoApproveBookings });
      setForm(blank); setShowForm(false); flash('Location submitted. It goes live after a ParkBay admin approves it. Slots were created as A1, A2, …'); await reload();
    } catch (e2) { fail(e2); } finally { setBusy(false); }
  };
  return <div className="grid gap-6">
    <div className="flex justify-between"><h2 className="text-2xl font-bold">Your locations</h2><button className="rounded-lg bg-slate-900 px-4 py-2 text-white" onClick={() => setShowForm(!showForm)}>{showForm ? 'Close form' : '+ Add new parking location'}</button></div>
    {showForm && <section className="rounded-2xl bg-white p-6 shadow"><h3 className="mb-4 text-xl font-bold">Register a parking location</h3><form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {[['name', 'Location name', 'text'], ['line1', 'Street address', 'text'], ['city', 'City', 'text'], ['state', 'State', 'text'], ['postalCode', 'Postal code', 'text'], ['hourlyPrice', 'Hourly price (INR)', 'number'], ['dailyPrice', 'Daily price (optional)', 'number'], ['totalSlots', 'Number of slots (named A1, A2…)', 'number'], ['openingTime', 'Opens', 'time'], ['closingTime', 'Closes', 'time']].map(([key, label, type]) => <label key={key} className="text-sm">{label}<input required={!['dailyPrice', 'state', 'postalCode'].includes(key) && !(form.isOpen24Hours && ['openingTime', 'closingTime'].includes(key))} disabled={form.isOpen24Hours && ['openingTime', 'closingTime'].includes(key)} min={type === 'number' ? 1 : undefined} step={type === 'number' && key.includes('Price') ? '0.01' : undefined} type={type} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className="mt-1 w-full rounded border p-2 disabled:bg-slate-100" /></label>)}
      <label className="text-sm">Parking type<select className="mt-1 w-full rounded border p-2" value={form.parkingType} onChange={(e) => setForm({ ...form, parkingType: e.target.value })}>{parkingTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>
      <label className="text-sm">Facilities (comma-separated)<input className="mt-1 w-full rounded border p-2" value={form.amenities} onChange={(e) => setForm({ ...form, amenities: e.target.value })} placeholder="CCTV, EV charging" /></label>
      <label className="text-sm sm:col-span-2 lg:col-span-3">Description<textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mt-1 w-full rounded border p-2" rows="2" /></label>
      <div className="sm:col-span-2 lg:col-span-3"><div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm"><span>Map location: <strong>{picked ? `${form.latitude}, ${form.longitude}` : 'click on the map to place the parking'}</strong></span><button type="button" className="rounded border px-3 py-1" onClick={useMyLocation}>◎ Use my current location</button></div><ParkingMap parkings={[]} picked={picked} center={picked || undefined} onPick={(p) => setForm((f) => ({ ...f, latitude: p.lat.toFixed(6), longitude: p.lng.toFixed(6) }))} height={280} /><input type="hidden" required value={form.latitude} /></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isOpen24Hours} onChange={(e) => setForm({ ...form, isOpen24Hours: e.target.checked })} />Open 24 hours</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.acceptsOfflinePayment} onChange={(e) => setForm({ ...form, acceptsOfflinePayment: e.target.checked })} />Accept pay at parking (cash / UPI / card)</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.autoApproveBookings} onChange={(e) => setForm({ ...form, autoApproveBookings: e.target.checked })} />Confirm bookings automatically</label>
      <fieldset className="flex flex-wrap gap-3 text-sm"><legend>Vehicles accepted</legend>{['Car', 'Bike', 'SUV', 'EV'].map((v) => <label key={v} className="flex items-center gap-1"><input type="checkbox" checked={form.vehicleTypes.includes(v)} onChange={(e) => setForm({ ...form, vehicleTypes: e.target.checked ? [...form.vehicleTypes, v] : form.vehicleTypes.filter((x) => x !== v) })} />{v}</label>)}</fieldset>
      <button disabled={busy || !picked} className="rounded-lg bg-slate-900 p-3 text-white disabled:opacity-50 sm:col-span-2 lg:col-span-3">{busy ? 'Submitting…' : picked ? 'Submit location for approval' : 'Pick the location on the map first'}</button>
    </form></section>}
    {parkings.length === 0 ? <p className="rounded-xl bg-white p-5">You have not registered a parking location.</p> : parkings.map((p) => <LocationCard key={p._id} parking={p} open={openId === p._id} onToggle={() => setOpenId(openId === p._id ? null : p._id)} reload={reload} flash={flash} fail={fail} />)}
  </div>;
}

function LocationCard({ parking: p, open, onToggle, reload, flash, fail }) {
  const [dialog, confirm] = useConfirm();
  const remove = async () => { const a = await confirm({ title: `Remove ${p.name}?`, message: 'Customers will no longer see it. Locations with open bookings cannot be removed.', confirmLabel: 'Remove location', tone: 'danger' }); if (!a.confirmed) return; try { await parkingService.remove(p._id); flash('Location removed.'); await reload(); } catch (e) { fail(e); } };
  return <article className="rounded-2xl bg-white p-5 shadow">{dialog}
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-bold">{p.name}</h3><p className="text-sm text-slate-600">{p.address.line1}, {p.address.city} · {formatMoney(p.hourlyPrice)}/hour{p.dailyPrice ? ` · ${formatMoney(p.dailyPrice)}/day` : ''} · {p.isOpen24Hours ? 'Open 24 h' : `${p.openingTime}–${p.closingTime}`}</p><p className="mt-1 text-xs"><span className={`rounded-full px-2 py-1 ${p.status === 'approved' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{statusLabel(p.status)}</span>{p.statusReason ? <span className="ml-2 text-rose-700">{p.statusReason}</span> : null}</p></div>
      <div className="flex gap-2"><button className="rounded bg-slate-900 px-3 py-2 text-sm text-white" aria-expanded={open} onClick={onToggle}>{open ? 'Close' : 'Manage slots & settings'}</button><button className="rounded border px-3 py-2 text-sm" onClick={remove}>Remove</button></div></div>
    <div className="mt-4"><AvailabilityBreakdown availability={p.availability} compact /></div>
    {open && <LocationManager parking={p} reload={reload} flash={flash} fail={fail} />}
  </article>;
}

function LocationManager({ parking: p, reload, flash, fail }) {
  const [initial, setInitial] = useState(null); const [selected, setSelected] = useState(null); const [rename, setRename] = useState('');
  const [add, setAdd] = useState({ count: 1, prefix: 'A', vehicleType: 'Any' });
  const [settings, setSettings] = useState({ parkingType: p.parkingType || 'open_air', amenities: (p.amenities || []).join(', '), hourlyPrice: p.hourlyPrice, dailyPrice: p.dailyPrice || '', isOpen24Hours: p.isOpen24Hours, openingTime: p.openingTime, closingTime: p.closingTime, isAcceptingBookings: p.isAcceptingBookings, autoApproveBookings: p.autoApproveBookings, acceptsOfflinePayment: p.acceptsOfflinePayment !== false });
  useEffect(() => { parkingService.slots(p._id).then((r) => setInitial(r.slots)).catch(fail); }, [p._id, fail]);
  const slots = useLiveSlotBoard(p._id, initial);
  const current = slots.find((s) => String(s.id) === selected);
  const run = async (fn, message) => { try { const r = await fn(); if (r?.slots) setInitial(r.slots); flash(message); await reload(); } catch (e) { fail(e); } };
  const save = (e) => { e.preventDefault(); run(() => parkingService.update(p._id, { ...settings, amenities: settings.amenities.split(',').map((item) => item.trim()).filter(Boolean), hourlyPrice: Number(settings.hourlyPrice), dailyPrice: settings.dailyPrice === '' ? null : Number(settings.dailyPrice) }), 'Prices and settings saved.'); };
  const upload = (files) => run(() => parkingService.uploadPhotos(p._id, files), 'Photos uploaded.');
  return <div className="mt-5 grid gap-6 border-t pt-5">
    <section><h4 className="mb-2 font-semibold">Slots — click a slot to update it</h4><SlotGrid slots={slots} onSelect={(s) => { setSelected(String(s.id)); setRename(s.slotNumber); }} />
      {current && <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-3 text-sm"><strong className="mr-2">Slot {current.slotNumber} · {statusLabel(current.status)}</strong>
        {current.isActive ? <button className="rounded border bg-white px-3 py-2" onClick={() => run(() => parkingService.updateSlot(current.id, { isActive: false }), `Slot ${current.slotNumber} set to maintenance.`)}>Mark under maintenance</button> : <button className="rounded border bg-white px-3 py-2" onClick={() => run(() => parkingService.updateSlot(current.id, { isActive: true }), `Slot ${current.slotNumber} is available again.`)}>Mark available</button>}
        <label>Rename<input className="ml-1 w-24 rounded border p-1 uppercase" value={rename} onChange={(e) => setRename(e.target.value.toUpperCase())} /></label><button className="rounded border bg-white px-3 py-2" onClick={() => run(() => parkingService.updateSlot(current.id, { slotNumber: rename }), 'Slot renamed.')}>Save name</button>
        <select aria-label="Slot vehicle type" className="rounded border p-2" value={current.vehicleType} onChange={(e) => run(() => parkingService.updateSlot(current.id, { vehicleType: e.target.value }), 'Slot vehicle type updated.')}>{['Any', 'Car', 'Bike', 'SUV', 'EV'].map((v) => <option key={v}>{v}</option>)}</select>
        <button className="rounded border border-rose-300 bg-white px-3 py-2 text-rose-700" onClick={() => { setSelected(null); run(() => parkingService.deleteSlot(current.id), `Slot ${current.slotNumber} removed.`); }}>Delete slot</button></div>}
      <form className="mt-3 flex flex-wrap items-end gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); run(() => parkingService.addSlots(p._id, { count: Number(add.count), prefix: add.prefix, vehicleType: add.vehicleType }), `${add.count} slot(s) added.`); }}><label>Add<input type="number" min="1" max="500" className="ml-1 w-20 rounded border p-1" value={add.count} onChange={(e) => setAdd({ ...add, count: e.target.value })} /></label><label>Row / prefix<input className="ml-1 w-16 rounded border p-1 uppercase" maxLength={6} value={add.prefix} onChange={(e) => setAdd({ ...add, prefix: e.target.value.toUpperCase() })} /></label><label>For<select className="ml-1 rounded border p-1" value={add.vehicleType} onChange={(e) => setAdd({ ...add, vehicleType: e.target.value })}>{['Any', 'Car', 'Bike', 'SUV', 'EV'].map((v) => <option key={v}>{v}</option>)}</select></label><button className="rounded bg-slate-900 px-3 py-2 text-white">Add slots</button><span className="text-xs text-slate-500">e.g. prefix B → B1, B2, B3</span></form>
    </section>
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-3"><h4 className="font-semibold sm:col-span-3">Prices, timings &amp; payments</h4>
      <label className="text-sm">Parking type<select className="mt-1 w-full rounded border p-2" value={settings.parkingType} onChange={(e) => setSettings({ ...settings, parkingType: e.target.value })}>{parkingTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>
      <label className="text-sm sm:col-span-2">Facilities (comma-separated)<input className="mt-1 w-full rounded border p-2" value={settings.amenities} onChange={(e) => setSettings({ ...settings, amenities: e.target.value })} placeholder="CCTV, EV charging" /></label>
      <label className="text-sm">Hourly price (INR)<input type="number" min="1" step="0.01" className="mt-1 w-full rounded border p-2" value={settings.hourlyPrice} onChange={(e) => setSettings({ ...settings, hourlyPrice: e.target.value })} required /></label>
      <label className="text-sm">Daily price (optional)<input type="number" min="1" step="0.01" className="mt-1 w-full rounded border p-2" value={settings.dailyPrice} onChange={(e) => setSettings({ ...settings, dailyPrice: e.target.value })} /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.isOpen24Hours} onChange={(e) => setSettings({ ...settings, isOpen24Hours: e.target.checked })} />Open 24 hours</label>
      {!settings.isOpen24Hours && <><label className="text-sm">Opens<input type="time" className="mt-1 w-full rounded border p-2" value={settings.openingTime} onChange={(e) => setSettings({ ...settings, openingTime: e.target.value })} /></label><label className="text-sm">Closes<input type="time" className="mt-1 w-full rounded border p-2" value={settings.closingTime} onChange={(e) => setSettings({ ...settings, closingTime: e.target.value })} /></label></>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.isAcceptingBookings} onChange={(e) => setSettings({ ...settings, isAcceptingBookings: e.target.checked })} />Accepting bookings</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.autoApproveBookings} onChange={(e) => setSettings({ ...settings, autoApproveBookings: e.target.checked })} />Confirm bookings automatically</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.acceptsOfflinePayment} onChange={(e) => setSettings({ ...settings, acceptsOfflinePayment: e.target.checked })} />Accept pay at parking</label>
      <button className="rounded bg-slate-900 px-4 py-2 text-white sm:col-span-3 sm:justify-self-start">Save settings</button></form>
    <section><h4 className="mb-2 font-semibold">Photos</h4><div className="flex flex-wrap gap-3">{p.photos.map((photo) => <figure key={photo._id} className="relative"><img src={photo.url} alt="" className="h-24 w-32 rounded-lg object-cover" /><button className="absolute right-1 top-1 rounded bg-white/90 px-2 text-xs text-rose-700" onClick={() => run(() => parkingService.deletePhoto(p._id, photo._id), 'Photo removed.')}>Remove</button></figure>)}</div><label className="mt-3 block text-sm">Upload photos (JPG, PNG or WebP, up to 5 MB each)<input className="mt-1 block" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => { if (e.target.files.length) upload(e.target.files); e.target.value = ''; }} /></label></section>
  </div>;
}
