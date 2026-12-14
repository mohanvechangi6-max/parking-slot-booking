import { useCallback, useEffect, useState } from 'react';
import { complaintService } from '../services/parkbayService';
import { getErrorMessage } from '../services/api';
import { socket } from '../services/socket';
import { Spinner } from './ui';

export const COMPLAINT_CATEGORIES = [
  ['booking', 'Booking problem'],
  ['payment', 'Payment issue'],
  ['refund', 'Refund not received'],
  ['parking_facility', 'Parking facility / safety'],
  ['owner', 'Parking owner / staff'],
  ['account', 'My account'],
  ['other', 'Something else'],
];
export const COMPLAINT_STATUS = {
  open: ['Open', 'bg-amber-50 text-amber-900'],
  in_progress: ['In progress', 'bg-blue-50 text-blue-900'],
  resolved: ['Resolved', 'bg-emerald-50 text-emerald-900'],
  closed: ['Closed', 'bg-slate-100 text-slate-600'],
};

export function ComplaintBadge({ status }) {
  const [label, tone] = COMPLAINT_STATUS[status] || [status, 'bg-slate-100'];
  return <span className={`rounded-full px-3 py-1 text-xs font-semibold ${tone}`}>{label}</span>;
}

/** Conversation between the person who raised the complaint and ParkBay support. */
export function ComplaintThread({ complaint, onReply, replyLabel = 'Send reply' }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (event) => {
    event.preventDefault();
    if (!message.trim()) return;
    setBusy(true); setError('');
    try { await onReply(message.trim()); setMessage(''); } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div>
      <ol className="grid gap-3">
        {complaint.messages.map((m) => {
          const fromSupport = m.authorRole === 'admin';
          return (
            <li key={m._id} className={`max-w-[85%] rounded-xl p-3 text-sm ${fromSupport ? 'bg-blue-50' : 'ml-auto bg-slate-100'}`}>
              <p className="mb-1 text-xs font-semibold text-slate-600">{fromSupport ? 'ParkBay support' : m.author?.name || 'You'} · {new Date(m.createdAt).toLocaleString()}</p>
              <p className="whitespace-pre-line">{m.body}</p>
            </li>
          );
        })}
      </ol>
      {complaint.status === 'closed' ? (
        <p className="mt-3 text-sm text-slate-500">This complaint is closed.</p>
      ) : (
        <form onSubmit={send} className="mt-3 grid gap-2">
          {error && <p className="rounded bg-red-50 p-2 text-sm text-red-800" role="alert">{error}</p>}
          <label className="text-sm">Your message<textarea className="mt-1 w-full rounded border p-2" rows={3} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} required /></label>
          <button disabled={busy} className="justify-self-start rounded bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-50">{busy ? 'Sending…' : replyLabel}</button>
        </form>
      )}
    </div>
  );
}

/** Raise and follow complaints. `bookings` lets the user attach one; `presetBookingId` pre-selects it. */
export default function SupportCenter({ bookings = [], presetBookingId = '', onPresetUsed }) {
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState({ category: 'booking', subject: '', message: '', bookingId: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const r = await complaintService.mine({ limit: 50 }); setComplaints(r.complaints); setError(''); } catch (e) { setError(getErrorMessage(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  // A support reply or status change arrives as a notification: refresh the list live.
  useEffect(() => {
    const onNote = (n) => { if (n.type === 'complaint') load(); };
    socket.on('notification:new', onNote);
    return () => socket.off('notification:new', onNote);
  }, [load]);
  useEffect(() => {
    if (presetBookingId) { setForm((f) => ({ ...f, bookingId: presetBookingId })); onPresetUsed?.(); document.getElementById('support-form')?.scrollIntoView({ behavior: 'smooth' }); }
  }, [presetBookingId, onPresetUsed]);

  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const r = await complaintService.create({ category: form.category, subject: form.subject.trim(), message: form.message.trim(), ...(form.bookingId ? { bookingId: form.bookingId } : {}) });
      setForm({ category: 'booking', subject: '', message: '', bookingId: '' });
      setNotice(`Complaint ${r.complaint.ticketCode} submitted. Our team will reply here.`);
      setOpenId(r.complaint._id);
      await load();
    } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); }
  };

  const reply = async (id, message) => { await complaintService.reply(id, message); await load(); };

  return (
    <section className="grid gap-5 lg:grid-cols-[.8fr_1.2fr]">
      <form id="support-form" onSubmit={submit} className="h-fit rounded-2xl bg-white p-5 shadow">
        <h3 className="mb-1 text-lg font-bold">Raise a complaint</h3>
        <p className="mb-4 text-sm text-slate-600">Tell us what went wrong. Attach the booking so we can check it quickly.</p>
        {notice && <p className="mb-3 rounded bg-green-50 p-3 text-sm text-green-800" role="status">{notice}</p>}
        {error && <p className="mb-3 rounded bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
        <label className="mb-3 block text-sm">Category<select className="mt-1 w-full rounded border p-2" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{COMPLAINT_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="mb-3 block text-sm">Booking (optional)<select className="mt-1 w-full rounded border p-2" value={form.bookingId} onChange={(e) => setForm({ ...form, bookingId: e.target.value })}><option value="">Not about a specific booking</option>{bookings.map((b) => <option key={b._id} value={b._id}>{b.bookingCode} · {b.parking?.name} · {new Date(b.startTime).toLocaleDateString()}</option>)}</select></label>
        <label className="mb-3 block text-sm">Subject<input className="mt-1 w-full rounded border p-2" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} minLength={3} maxLength={120} required /></label>
        <label className="mb-3 block text-sm">Details<textarea className="mt-1 w-full rounded border p-2" rows={4} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} minLength={10} maxLength={2000} required /></label>
        <button disabled={busy} className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50">{busy ? 'Submitting…' : 'Submit complaint'}</button>
      </form>
      <div className="rounded-2xl bg-white p-5 shadow">
        <h3 className="mb-4 text-lg font-bold">Your complaints</h3>
        {loading ? <Spinner /> : complaints.length === 0 ? <p className="text-sm text-slate-600">You have not raised any complaints.</p> : (
          <ul className="grid gap-3">
            {complaints.map((c) => (
              <li key={c._id} className="rounded-xl border p-4">
                <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 text-left" aria-expanded={openId === c._id} onClick={() => setOpenId(openId === c._id ? null : c._id)}>
                  <span><strong>{c.subject}</strong><span className="block text-xs text-slate-500">{c.ticketCode}{c.booking ? ` · ${c.booking.bookingCode}` : ''} · updated {new Date(c.lastActivityAt).toLocaleString()}</span></span>
                  <ComplaintBadge status={c.status} />
                </button>
                {openId === c._id && <div className="mt-4 border-t pt-4"><ComplaintThread complaint={c} onReply={(message) => reply(c._id, message)} /></div>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
