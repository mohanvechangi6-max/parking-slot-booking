import { useCallback, useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { adminService, complaintService } from '../../services/parkbayService';
import { getErrorMessage } from '../../services/api';
import { formatMoney, statusLabel } from '../../utils/format';
import { Spinner, useConfirm } from '../../components/ui';
import { socket } from '../../services/socket';
import AvailabilityBreakdown from '../../components/AvailabilityBreakdown';
import { COMPLAINT_CATEGORIES, COMPLAINT_STATUS, ComplaintBadge, ComplaintThread } from '../../components/SupportCenter';

const TABS = [['', 'Overview'], ['users', 'Users & owners'], ['parkings', 'Locations'], ['bookings', 'Bookings'], ['payments', 'Payments & refunds'], ['complaints', 'Complaints']];
const fmt = (v) => (v ? new Date(v).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const categoryLabel = Object.fromEntries(COMPLAINT_CATEGORIES);

export default function AdminDashboard() {
  const { pathname } = useLocation();
  const section = pathname.replace(/^\/admin\/?/, '').split('/')[0];
  const [stats, setStats] = useState(null); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const flash = useCallback((m) => { setNotice(m); setError(''); }, []);
  const fail = useCallback((e) => { setError(typeof e === 'string' ? e : getErrorMessage(e)); setNotice(''); }, []);
  const loadStats = useCallback(() => adminService.stats().then((r) => setStats(r.stats)).catch(fail), [fail]);
  useEffect(() => { loadStats(); }, [loadStats]);
  useEffect(() => { socket.on('notification:new', loadStats); return () => socket.off('notification:new', loadStats); }, [loadStats]);
  const badge = { users: stats?.unverifiedOwners, parkings: stats?.parkingsByStatus?.pending, complaints: stats?.openComplaints };
  return <main className="mx-auto max-w-7xl px-5 py-10">
    <header className="mb-6"><p className="text-sm uppercase tracking-widest text-blue-800">ParkBay administration</p><h1 className="mt-2 text-3xl font-bold">Platform dashboard</h1></header>
    <nav className="mb-6 flex flex-wrap items-center gap-2" aria-label="Admin sections">{TABS.map(([path, label]) => <NavLink key={path} end to={`/admin${path ? `/${path}` : ''}`} className={({ isActive }) => `rounded-full px-4 py-2 text-sm ${isActive ? 'bg-slate-900 text-white' : 'bg-white shadow'}`}>{label}{badge[path] ? <span className="ml-2 rounded-full bg-rose-600 px-2 text-xs text-white">{badge[path]}</span> : null}</NavLink>)}
      <button onClick={() => adminService.downloadReport({}).catch(fail)} className="ml-auto rounded border px-4 py-2 text-sm">Download bookings CSV</button></nav>
    {error && <p role="alert" className="mb-3 rounded bg-red-50 p-3 text-red-800">{error}</p>}{notice && <p role="status" className="mb-3 rounded bg-green-50 p-3 text-green-800">{notice}</p>}
    {section === 'users' ? <Users flash={flash} fail={fail} onChange={loadStats} />
      : section === 'parkings' ? <Parkings flash={flash} fail={fail} onChange={loadStats} />
      : section === 'bookings' ? <Bookings flash={flash} fail={fail} />
      : section === 'payments' ? <Payments flash={flash} fail={fail} />
      : section === 'complaints' ? <Complaints flash={flash} fail={fail} onChange={loadStats} />
      : <Overview stats={stats} fail={fail} />}
  </main>;
}

/** Generic paged list loader with filters. */
function useList(fetcher, key, params, fail) {
  const [rows, setRows] = useState(null); const [meta, setMeta] = useState({});
  const serialized = JSON.stringify(params);
  const reload = useCallback(async () => {
    try { const r = await fetcher({ limit: 100, ...JSON.parse(serialized) }); setRows(r[key]); setMeta(r); } catch (e) { fail(e); setRows([]); }
  }, [fetcher, key, serialized, fail]);
  useEffect(() => { reload(); }, [reload]);
  return [rows, reload, meta];
}
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));

function Table({ headers, rows }) {
  if (rows === null) return <Spinner />;
  if (!rows.length) return <p className="rounded-xl bg-white p-5">Nothing matches these filters.</p>;
  return <div className="overflow-x-auto rounded-xl bg-white shadow"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr>{headers.map((h) => <th className="whitespace-nowrap p-3" key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr className="border-t align-top" key={i}>{row.map((cell, j) => <td className="p-3" key={j}>{cell ?? '—'}</td>)}</tr>)}</tbody></table></div>;
}
const Select = ({ label, value, onChange, options }) => <label className="text-sm">{label}<select className="ml-1 rounded border p-2" value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
const Search = ({ value, onChange, placeholder }) => <input aria-label="Search" className="rounded border p-2 text-sm" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />;

// ---------------------------------------------------------------- overview
function Overview({ stats, fail }) {
  const [analytics, setAnalytics] = useState(null);
  useEffect(() => { adminService.analytics(30).then((r) => setAnalytics(r.analytics)).catch(fail); }, [fail]);
  if (!stats) return <Spinner />;
  const max = Math.max(1, ...(analytics?.series || []).map((d) => d.net));
  return <div className="grid gap-6">
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {[['Users', stats.totalUsers, `${stats.customers} customers · ${stats.owners} owners · ${stats.admins} admins`], ['Locations', stats.totalParkings, `${stats.parkingsByStatus?.pending || 0} waiting for approval`], ['Paid bookings', stats.totalBookings, `${stats.bookingsByStatus?.active || 0} parked now`], ['Net revenue', formatMoney(stats.revenue?.net || 0), `Refunded ${formatMoney(stats.revenue?.refunded || 0)}`],
        ['Revenue today', formatMoney(stats.earnings?.today?.amount || 0), `${stats.earnings?.today?.bookings || 0} payments`], ['Last 7 days', formatMoney(stats.earnings?.week?.amount || 0), `${stats.earnings?.week?.bookings || 0} payments`], ['This month', formatMoney(stats.earnings?.month?.amount || 0), `${stats.earnings?.month?.bookings || 0} payments`], ['Needs attention', `${stats.openComplaints} / ${stats.unverifiedOwners}`, 'open complaints / unverified owners']]
        .map(([label, value, hint]) => <div key={label} className="rounded-xl bg-white p-4 shadow"><p className="text-sm text-slate-500">{label}</p><strong className="text-2xl">{value}</strong><p className="text-xs text-slate-500">{hint}</p></div>)}
    </section>
    <section className="rounded-2xl bg-white p-5 shadow"><h2 className="mb-3 text-lg font-bold">Platform revenue · last 30 days</h2>
      {!analytics ? <Spinner inline /> : <><div className="flex h-40 items-end gap-1" role="img" aria-label="Daily revenue bar chart">{analytics.series.map((d) => <div key={d.date} className="group relative flex-1"><div className="rounded-t bg-blue-800/80 group-hover:bg-blue-800" style={{ height: `${(d.net / max) * 150}px`, minHeight: d.net ? 2 : 0 }} /><span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-2 py-1 text-xs text-white group-hover:block">{d.date}: {formatMoney(d.net)} · {d.bookings} bookings</span></div>)}</div>
        <div className="mt-1 flex justify-between text-xs text-slate-500"><span>{analytics.series[0]?.date}</span><span>{analytics.series.at(-1)?.date}</span></div>
        {analytics.perParking?.length > 0 && <><h3 className="mb-2 mt-5 font-semibold">Top locations by revenue</h3><ol className="grid gap-1 text-sm">{analytics.perParking.slice(0, 5).map((p) => <li key={p.parkingId} className="flex justify-between"><span>{p.name} · {p.city}</span><span>{formatMoney(p.revenue)} · {p.bookings} bookings</span></li>)}</ol></>}</>}
    </section>
    <section className="rounded-2xl bg-white p-5 shadow"><h2 className="mb-3 text-lg font-bold">All slots across ParkBay · live</h2><AvailabilityBreakdown availability={stats.occupancy} /></section>
  </div>;
}

// ---------------------------------------------------------------- users
function Users({ flash, fail, onChange }) {
  const [f, setF] = useState({ role: '', status: '', verified: '', q: '' });
  const [rows, reload] = useList(adminService.users, 'users', clean(f), fail);
  const [dialog, confirm] = useConfirm();
  const act = async (fn, m) => { try { await fn(); flash(m); await reload(); onChange(); } catch (e) { fail(e); } };
  const block = async (u) => {
    const suspend = u.status === 'active';
    const a = await confirm({ title: `${suspend ? 'Block' : 'Unblock'} ${u.name}?`, message: suspend ? 'They are signed out everywhere and cannot sign in until unblocked. Use this for fake or abusive accounts.' : 'They will be able to sign in again.', confirmLabel: suspend ? 'Block account' : 'Unblock', tone: suspend ? 'danger' : undefined });
    if (a.confirmed) act(() => adminService.setUserStatus(u._id, suspend ? 'suspended' : 'active'), `${u.name} ${suspend ? 'blocked' : 'unblocked'}.`);
  };
  const verify = async (u, verified) => {
    const a = await confirm({ title: `${verified ? 'Verify' : 'Remove verification for'} ${u.name}?`, message: verified ? 'Customers will see a "Verified owner" badge on their locations.' : 'The verified badge is removed from their locations.', confirmLabel: verified ? 'Verify owner' : 'Remove verification', askReason: true, reasonLabel: 'Note to the owner (optional)' });
    if (a.confirmed) act(() => adminService.setOwnerVerification(u._id, verified, a.reason), verified ? 'Owner verified.' : 'Verification removed.');
  };
  return <section>{dialog}
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <Select label="Role" value={f.role} onChange={(role) => setF({ ...f, role })} options={[['', 'All'], ['customer', 'Customers'], ['owner', 'Owners'], ['admin', 'Admins']]} />
      <Select label="Status" value={f.status} onChange={(status) => setF({ ...f, status })} options={[['', 'All'], ['active', 'Active'], ['suspended', 'Blocked']]} />
      {f.role === 'owner' && <Select label="Verification" value={f.verified} onChange={(verified) => setF({ ...f, verified })} options={[['', 'All'], ['false', 'Not verified'], ['true', 'Verified']]} />}
      <Search value={f.q} onChange={(q) => setF({ ...f, q })} placeholder="Name, email or phone" />
    </div>
    <Table headers={['Name', 'Contact', 'Role', 'Email verified', 'Status', 'Joined', 'Actions']} rows={rows && rows.map((u) => [
      <strong>{u.name}</strong>, <span>{u.email}<br /><span className="text-slate-500">{u.phone}</span></span>,
      <span>{u.role}{u.role === 'owner' && <span className={`ml-2 rounded-full px-2 py-0.5 text-xs ${u.isOwnerVerified ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{u.isOwnerVerified ? 'Verified owner' : 'Unverified'}</span>}</span>,
      u.isEmailVerified ? 'Yes' : <span className="text-amber-800">No</span>,
      <span className={u.status === 'active' ? '' : 'font-semibold text-rose-700'}>{u.status === 'active' ? 'Active' : 'Blocked'}</span>, fmt(u.createdAt),
      u.role !== 'admin' && <div className="flex flex-wrap gap-2">{u.role === 'owner' && <button className="text-blue-800 underline" onClick={() => verify(u, !u.isOwnerVerified)}>{u.isOwnerVerified ? 'Unverify' : 'Verify owner'}</button>}<button className={u.status === 'active' ? 'text-rose-700 underline' : 'text-green-800 underline'} onClick={() => block(u)}>{u.status === 'active' ? 'Block' : 'Unblock'}</button></div>,
    ])} />
  </section>;
}

// ---------------------------------------------------------------- parkings
function Parkings({ flash, fail, onChange }) {
  const [f, setF] = useState({ status: 'pending', q: '' });
  const [rows, reload] = useList(adminService.parkings, 'parkings', clean(f), fail);
  const [dialog, confirm] = useConfirm();
  const setStatus = async (p, status) => {
    const needsReason = status !== 'approved';
    const a = await confirm({ title: `${status === 'approved' ? 'Approve' : status === 'rejected' ? 'Reject' : 'Suspend'} ${p.name}?`, message: status === 'approved' ? 'It becomes visible to customers and bookable immediately.' : 'The owner is told why. Customers stop seeing it.', confirmLabel: statusLabel(status), tone: needsReason ? 'danger' : undefined, askReason: needsReason, reasonRequired: needsReason, reasonLabel: 'Reason sent to the owner' });
    if (!a.confirmed) return;
    try { await adminService.setParkingStatus(p._id, status, a.reason); flash(`${p.name}: ${statusLabel(status)}.`); await reload(); onChange(); } catch (e) { fail(e); }
  };
  return <section>{dialog}
    <div className="mb-4 flex flex-wrap items-center gap-3"><Select label="Status" value={f.status} onChange={(status) => setF({ ...f, status })} options={[['', 'All'], ['pending', 'Waiting for approval'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['suspended', 'Suspended']]} /><Search value={f.q} onChange={(q) => setF({ ...f, q })} placeholder="Name or city" /></div>
    <Table headers={['Location', 'Owner', 'Address & map', 'Price', 'Slots', 'Status', 'Review']} rows={rows && rows.map((p) => [
      <span><strong>{p.name}</strong><br /><span className="text-xs text-slate-500">Submitted {fmt(p.createdAt)}</span></span>,
      <span>{p.owner?.name}<br /><span className="text-xs text-slate-500">{p.owner?.email}</span><br /><span className={`text-xs ${p.owner?.isVerified ? 'text-emerald-700' : 'text-amber-800'}`}>{p.owner?.isVerified ? '✓ Verified owner' : 'Owner not verified'}</span></span>,
      <span>{p.address?.line1}, {p.address?.city}<br /><a className="text-xs text-blue-800 underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${p.latitude},${p.longitude}`}>Check on map ↗</a></span>,
      `${formatMoney(p.hourlyPrice)}/h`, p.totalSlots,
      <span>{statusLabel(p.status)}{p.statusReason ? <><br /><span className="text-xs text-slate-500">{p.statusReason}</span></> : null}</span>,
      <div className="flex flex-col gap-1">{p.status !== 'approved' && <button className="text-left text-green-800 underline" onClick={() => setStatus(p, 'approved')}>Approve</button>}{p.status === 'pending' && <button className="text-left text-rose-700 underline" onClick={() => setStatus(p, 'rejected')}>Reject</button>}{p.status === 'approved' && <button className="text-left text-rose-700 underline" onClick={() => setStatus(p, 'suspended')}>Suspend</button>}</div>,
    ])} />
  </section>;
}

// ---------------------------------------------------------------- bookings
function Bookings({ flash, fail }) {
  const [f, setF] = useState({ status: '', q: '' });
  const [rows, reload] = useList(adminService.bookings, 'bookings', clean(f), fail);
  const [dialog, confirm] = useConfirm();
  useEffect(() => { socket.on('booking:updated', reload); return () => socket.off('booking:updated', reload); }, [reload]);
  const cancel = async (b) => {
    const a = await confirm({ title: `Cancel ${b.bookingCode}?`, message: b.paymentStatus === 'paid' && b.paymentMethod !== 'offline' ? 'A full refund is issued to the customer automatically.' : 'The customer and owner are notified and the slot is released.', confirmLabel: 'Cancel booking', tone: 'danger', askReason: true, reasonRequired: true, reasonLabel: 'Reason (shown to customer and owner)' });
    if (!a.confirmed) return;
    try { await adminService.cancelBooking(b._id, a.reason); flash('Booking cancelled.'); await reload(); } catch (e) { fail(e); }
  };
  return <section>{dialog}
    <div className="mb-4 flex flex-wrap items-center gap-3"><Select label="Status" value={f.status} onChange={(status) => setF({ ...f, status })} options={[['', 'All'], ['pending', 'Pending'], ['confirmed', 'Confirmed'], ['active', 'Parked now'], ['completed', 'Completed'], ['cancelled', 'Cancelled'], ['expired', 'Expired']]} /><Search value={f.q} onChange={(q) => setF({ ...f, q })} placeholder="Booking ID or vehicle" /></div>
    <Table headers={['Booking', 'Customer', 'Location', 'Time', 'Amount', 'Payment', 'Status', '']} rows={rows && rows.map((b) => [
      <span className="font-mono">{b.bookingCode}<br /><span className="font-sans text-xs text-slate-500">Slot {b.slotNumber} · {b.vehicleNumber}</span></span>,
      <span>{b.user?.name}<br /><span className="text-xs text-slate-500">{b.user?.email}</span></span>, b.parking?.name,
      <span className="whitespace-nowrap">{fmt(b.startTime)}<br />→ {fmt(b.endTime)}</span>,
      <span>{formatMoney(b.amount)}{b.overstayCharge > 0 && <><br /><span className="text-xs text-rose-700">+{formatMoney(b.overstayCharge)} overstay</span></>}</span>,
      <span>{b.paymentMethod === 'offline' ? 'At parking' : 'Online'}<br /><span className="text-xs">{statusLabel(b.paymentStatus)}</span></span>,
      statusLabel(b.status),
      ['pending', 'confirmed'].includes(b.status) && <button className="text-rose-700 underline" onClick={() => cancel(b)}>Cancel</button>,
    ])} />
  </section>;
}

// ---------------------------------------------------------------- payments
function Payments({ flash, fail }) {
  const [f, setF] = useState({ status: '' });
  const [rows, reload] = useList(adminService.payments, 'payments', clean(f), fail);
  const retry = async (p) => { try { await adminService.retryRefund(p._id); flash('Refund retry submitted.'); await reload(); } catch (e) { fail(e); } };
  return <section>
    <div className="mb-4 flex flex-wrap items-center gap-3"><Select label="Status" value={f.status} onChange={(status) => setF({ status })} options={[['', 'All'], ['paid', 'Paid'], ['created', 'Awaiting payment'], ['failed', 'Failed'], ['refund_pending', 'Refund pending'], ['refunded', 'Refunded'], ['cancelled', 'Cancelled']]} /></div>
    <Table headers={['Receipt', 'Booking', 'Customer', 'Location', 'Amount', 'Method', 'Status', 'Refund']} rows={rows && rows.map((p) => [
      p.receiptNumber || '—', <span className="font-mono">{p.booking?.bookingCode}</span>, p.user?.name, p.parking?.name, formatMoney(p.amount),
      p.provider === 'offline' ? `At parking${p.method && p.method !== 'pay_at_parking' ? ` · ${p.method.toUpperCase()}` : ''}` : `Razorpay${p.method ? ` · ${p.method}` : ''}`,
      <span>{statusLabel(p.status)}{p.paidAt ? <><br /><span className="text-xs text-slate-500">{fmt(p.paidAt)}</span></> : null}</span>,
      p.refund?.status && p.refund.status !== 'none' ? <span>{statusLabel(p.refund.status)} · {formatMoney(p.refund.amount)}{p.refund.error ? <><br /><span className="text-xs text-rose-700">{p.refund.error}</span></> : null}{p.status === 'refund_pending' && p.refund.status === 'failed' && <><br /><button className="text-blue-800 underline" onClick={() => retry(p)}>Retry refund</button></>}</span> : '—',
    ])} />
  </section>;
}

// ---------------------------------------------------------------- complaints
function Complaints({ flash, fail, onChange }) {
  const [f, setF] = useState({ status: 'open', q: '' });
  const [rows, reload, meta] = useList(adminService.complaints, 'complaints', clean(f), fail);
  const [openId, setOpenId] = useState(null);
  const [dialog, confirm] = useConfirm();
  useEffect(() => { socket.on('notification:new', reload); return () => socket.off('notification:new', reload); }, [reload]);
  const setStatus = async (c, status) => {
    const a = await confirm({ title: `Mark ${c.ticketCode} as ${COMPLAINT_STATUS[status][0].toLowerCase()}?`, message: 'The customer is notified. Add a note explaining what was done.', confirmLabel: COMPLAINT_STATUS[status][0], askReason: true, reasonRequired: ['resolved', 'closed'].includes(status), reasonLabel: 'Note to the customer' });
    if (!a.confirmed) return;
    try { await adminService.setComplaintStatus(c._id, status, a.reason); flash(`${c.ticketCode} marked ${COMPLAINT_STATUS[status][0].toLowerCase()}.`); await reload(); onChange(); } catch (e) { fail(e); }
  };
  const counts = meta.counts || {};
  return <section>{dialog}
    <div className="mb-4 flex flex-wrap items-center gap-2">{[['open', 'Open'], ['in_progress', 'In progress'], ['resolved', 'Resolved'], ['closed', 'Closed'], ['', 'All']].map(([s, l]) => <button key={s} onClick={() => setF({ ...f, status: s })} className={`rounded-lg border px-3 py-2 text-sm ${f.status === s ? 'border-blue-800 bg-blue-800 text-white' : 'bg-white'}`}>{l}{s && counts[s] ? ` (${counts[s]})` : ''}</button>)}<Search value={f.q} onChange={(q) => setF({ ...f, q })} placeholder="Ticket or subject" /></div>
    {rows === null ? <Spinner /> : rows.length === 0 ? <p className="rounded-xl bg-white p-5">No complaints in this view.</p> : <div className="grid gap-3">{rows.map((c) => <article key={c._id} className="rounded-xl bg-white p-4 shadow">
      <button className="flex w-full flex-wrap items-start justify-between gap-2 text-left" aria-expanded={openId === c._id} onClick={() => setOpenId(openId === c._id ? null : c._id)}>
        <span><strong>{c.subject}</strong><br /><span className="text-sm text-slate-600"><span className="font-mono">{c.ticketCode}</span> · {categoryLabel[c.category] || c.category} · {c.user?.name} ({c.raisedByRole}) · {c.user?.email}</span>{c.booking && <><br /><span className="text-xs text-slate-500">Booking {c.booking.bookingCode} · Slot {c.booking.slotNumber} · {c.booking.vehicleNumber} · {statusLabel(c.booking.status)}</span></>}{c.parking && <span className="text-xs text-slate-500"> · {c.parking.name}</span>}</span>
        <span className="flex items-center gap-2"><ComplaintBadge status={c.status} /><span className="text-xs text-slate-500">{fmt(c.lastActivityAt)}</span></span>
      </button>
      {openId === c._id && <div className="mt-4 border-t pt-4">
        <ComplaintThread complaint={c} replyLabel="Reply as ParkBay support" onReply={async (message) => { await complaintService.reply(c._id, message); await reload(); onChange(); }} />
        <div className="mt-3 flex flex-wrap gap-2 text-sm">{['in_progress', 'resolved', 'closed', 'open'].filter((s) => s !== c.status).map((s) => <button key={s} className="rounded border px-3 py-1" onClick={() => setStatus(c, s)}>Mark {COMPLAINT_STATUS[s][0].toLowerCase()}</button>)}</div>
      </div>}
    </article>)}</div>}
  </section>;
}
