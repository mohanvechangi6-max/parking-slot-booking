import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { parkingService, bookingService, paymentService } from '../services/parkbayService';
import { openRazorpayCheckout } from '../services/razorpay';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { useNotifications } from '../context/NotificationContext';
import { getErrorMessage } from '../services/api';
import { formatMoney } from '../utils/format';
import { directionsUrl, distanceKm, formatDistance } from '../utils/maps';
import { LiveDot, Spinner, Stars } from '../components/ui';
import ParkingMap from '../components/ParkingMap';
import AvailabilityBreakdown from '../components/AvailabilityBreakdown';
import SlotGrid from '../components/SlotGrid';
import { useLiveParkingSummary, useLiveSlotBoard } from '../hooks/useLiveAvailability';
import { useLiveLocation } from '../hooks/useLiveLocation';
import { parkingTypeLabel } from '../utils/parkingTypes';

const localValue = (date) => { const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };

export default function ParkingDetail() {
  const { id } = useParams(); const [params] = useSearchParams(); const navigate = useNavigate(); const { user } = useAuth();
  const { config } = useConfig(); const { connected } = useNotifications();
  const [parking, setParking] = useState(null); const [initialSlots, setInitialSlots] = useState(null);
  const [start, setStart] = useState(params.get('start') ? localValue(new Date(params.get('start'))) : localValue(new Date(Date.now() + 3600000)));
  const [end, setEnd] = useState(params.get('end') ? localValue(new Date(params.get('end'))) : localValue(new Date(Date.now() + 3 * 3600000)));
  const [vehicleType, setVehicleType] = useState(user?.defaultVehicleType || 'Car');
  const [vehicleNumber, setVehicleNumber] = useState(user?.defaultVehicleNumber || '');
  const [quote, setQuote] = useState(null); const [freeSlots, setFreeSlots] = useState(null); const [quoteError, setQuoteError] = useState('');
  const [slotChoice, setSlotChoice] = useState('auto'); const [selectedSlot, setSelectedSlot] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('online');
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const geo = useLiveLocation();

  useEffect(() => {
    parkingService.get(id).then((r) => { setParking(r.parking); setInitialSlots(r.slots); }).catch((e) => setError(getErrorMessage(e)));
  }, [id]);

  const onlineAvailable = Boolean(config?.paymentsEnabled);
  const offlineAvailable = parking?.acceptsOfflinePayment !== false;
  useEffect(() => {
    if (!parking || !config) return;
    if (!onlineAvailable && offlineAvailable) setPaymentMethod('offline');
  }, [parking, config, onlineAvailable, offlineAvailable]);
  useEffect(() => {
    if (parking && !parking.vehicleTypes.includes(vehicleType)) setVehicleType(parking.vehicleTypes[0]);
  }, [parking, vehicleType]);

  const windowValid = start && end && new Date(end) > new Date(start);
  const refreshQuote = useCallback(() => {
    if (!parking || !windowValid) { setQuote(null); setFreeSlots(null); return; }
    parkingService.quote(id, new Date(start).toISOString(), new Date(end).toISOString(), vehicleType)
      .then((r) => { setQuote(r.quote); setFreeSlots(r.freeSlots); setQuoteError(''); })
      .catch((e) => { setQuote(null); setFreeSlots(null); setQuoteError(getErrorMessage(e)); });
  }, [parking, id, start, end, vehicleType, windowValid]);
  useEffect(() => { refreshQuote(); }, [refreshQuote]);

  // Live: whenever any slot here changes (someone books, enters, leaves), refresh what is free.
  const summary = useLiveParkingSummary(id, parking?.availability);
  const slots = useLiveSlotBoard(parking ? id : null, initialSlots, refreshQuote);

  const freeIds = useMemo(() => new Set((freeSlots || []).map((s) => String(s.id))), [freeSlots]);
  useEffect(() => {
    if (selectedSlot && freeSlots && !freeIds.has(selectedSlot)) {
      setSelectedSlot(null);
      setNotice('The slot you picked was just taken or does not fit the new time. Choose another one.');
    }
  }, [freeIds, freeSlots, selectedSlot]);

  const book = async (event) => {
    event.preventDefault(); setError(''); setNotice('');
    if (!user) { navigate('/login', { state: { from: `/parkings/${id}` } }); return; }
    if (user.role !== 'customer') { setError('Only customer accounts can book parking.'); return; }
    if (slotChoice === 'pick' && !selectedSlot) { setError('Choose a slot from the map of slots, or let us assign the best one.'); return; }
    setBusy(true);
    try {
      const result = await bookingService.create({
        parkingId: id, startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString(), vehicleType, vehicleNumber,
        paymentMethod, ...(slotChoice === 'pick' ? { slotId: selectedSlot } : {}),
      });
      if (paymentMethod === 'offline') {
        navigate('/dashboard', { replace: true, state: { notice: `${result.message} Booking ${result.booking.bookingCode} — show the QR ticket at the entrance.` } });
        return;
      }
      try {
        const response = await openRazorpayCheckout(result.checkout);
        await paymentService.verify(response);
        navigate('/dashboard', { replace: true, state: { notice: 'Payment verified and booking confirmed.' } });
      } catch (paymentError) {
        if (paymentError?.payload) await paymentService.failure({ ...paymentError.payload, reason: paymentError.reason });
        if (paymentError?.dismissed) setError('Checkout closed. Your slot is held until the timer expires; you can finish payment in My bookings.');
        else throw paymentError;
      }
    } catch (e) { setError(getErrorMessage(e, 'Could not create this booking.')); refreshQuote(); } finally { setBusy(false); }
  };

  if (!parking && !error) return <Spinner label="Loading parking details…" />;
  if (!parking) return <main className="mx-auto max-w-4xl px-6 py-12"><p role="alert">{error}</p><Link to="/parkings">Back to search</Link></main>;

  const place = { lat: parking.latitude, lng: parking.longitude };
  const away = distanceKm(geo.location, place);
  const hours = parking.isOpen24Hours ? 'Open 24 hours' : `${parking.openingTime}–${parking.closingTime}`;
  const durationHours = windowValid ? (new Date(end) - new Date(start)) / 3600000 : 0;

  return <main className="mx-auto grid max-w-6xl gap-8 px-5 py-10 lg:grid-cols-[1.25fr_.75fr]">
    <div className="grid gap-6">
      <section className="rounded-2xl bg-white p-6 shadow">
        <Link to="/parkings" className="text-sm text-blue-800">← All parking</Link>
        <div className="mt-4 flex flex-wrap items-center gap-3"><h1 className="text-3xl font-bold">{parking.name}</h1>{parking.owner?.isVerified && <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">✓ Verified owner</span>}</div>
        <p className="mt-2 text-slate-600">{parking.address.line1}, {parking.address.city}{parking.address.state ? `, ${parking.address.state}` : ''}</p>
        <div className="mt-2"><Stars value={parking.ratingAverage} count={parking.ratingCount} /></div>
        {parking.photos?.length > 0 && <div className="mt-5 grid gap-2"><img className="max-h-96 w-full rounded-xl object-cover" src={parking.photos[0].url} alt={`${parking.name} parking`} />{parking.photos.length > 1 && <div className="flex gap-2 overflow-x-auto">{parking.photos.slice(1).map((p) => <img key={p._id} src={p.url} alt="" className="h-20 w-28 flex-none rounded-lg object-cover" loading="lazy" />)}</div>}</div>}
        <p className="mt-5 whitespace-pre-line">{parking.description || 'Parking location details and availability.'}</p>
        <dl className="mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5"><div><dt className="text-slate-500">Hourly</dt><dd className="font-semibold">{formatMoney(parking.hourlyPrice)}</dd></div><div><dt className="text-slate-500">Daily</dt><dd className="font-semibold">{parking.dailyPrice ? formatMoney(parking.dailyPrice) : 'Not offered'}</dd></div><div><dt className="text-slate-500">Timings</dt><dd>{hours}</dd></div><div><dt className="text-slate-500">Type</dt><dd>{parkingTypeLabel(parking.parkingType)}</dd></div><div><dt className="text-slate-500">Vehicles</dt><dd>{parking.vehicleTypes.join(', ')}</dd></div></dl>
        {parking.amenities?.length > 0 && <ul className="mt-4 flex flex-wrap gap-2 text-xs">{parking.amenities.map((a) => <li key={a} className="rounded-full bg-slate-100 px-3 py-1">{a}</li>)}</ul>}
      </section>

      <section className="rounded-2xl bg-white p-6 shadow">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">Live availability</h2><LiveDot connected={connected} label={connected ? 'Live' : 'Reconnecting…'} /></div>
        <AvailabilityBreakdown availability={summary} live />
        <h3 className="mb-3 mt-6 font-semibold">Slot map {slotChoice === 'pick' ? '— tap a green slot to choose it' : ''}</h3>
        <SlotGrid slots={slots} mode={slotChoice === 'pick' ? 'pick' : 'manage'} freeIds={freeIds} selectedId={selectedSlot} onSelect={(slot) => {
          if (freeIds.has(String(slot.id))) { setSlotChoice('pick'); setSelectedSlot(String(slot.id)); setNotice(''); }
          else setNotice(`Slot ${slot.slotNumber} is not free for your selected time${slot.vehicleType !== 'Any' ? ` or is for ${slot.vehicleType} only` : ''}.`);
        }} />
      </section>

      <section className="rounded-2xl bg-white p-6 shadow">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-xl font-bold">Location &amp; directions</h2>{geo.location && <p className="text-sm text-slate-600">{formatDistance(away)} from you{geo.tracking ? ' · tracking live' : ''}{geo.accuracy ? ` (±${geo.accuracy} m)` : ''}</p>}</div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={() => (geo.tracking ? geo.stop() : geo.start())}>{geo.tracking ? '■ Stop live location' : '◎ Show my live location'}</button>
            <a className="rounded-lg bg-blue-800 px-3 py-2 text-sm font-semibold text-white" href={directionsUrl(place.lat, place.lng, geo.location)} target="_blank" rel="noreferrer">Get directions ↗</a>
          </div>
        </div>
        {geo.error && <p className="mb-3 rounded bg-amber-50 p-3 text-sm text-amber-900" role="alert">{geo.error}</p>}
        <ParkingMap parkings={[{ ...parking, availability: summary }]} center={geo.tracking && geo.location ? geo.location : place} zoom={15} userLocation={geo.location} height={320} />
      </section>
    </div>

    <form onSubmit={book} className="h-fit rounded-2xl bg-white p-6 shadow lg:sticky lg:top-6"><h2 className="text-xl font-bold">Reserve a parking slot</h2>
      {error && <p className="my-3 rounded bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      {notice && <p className="my-3 rounded bg-amber-50 p-3 text-sm text-amber-900" role="status">{notice}</p>}
      <label className="mt-4 block text-sm">Arrival<input className="mt-1 w-full rounded border p-2" type="datetime-local" min={localValue(new Date())} value={start} onChange={(e) => setStart(e.target.value)} required /></label>
      <label className="mt-3 block text-sm">Departure<input className="mt-1 w-full rounded border p-2" type="datetime-local" min={start} value={end} onChange={(e) => setEnd(e.target.value)} required /></label>
      {windowValid && <p className="mt-1 text-xs text-slate-500">Time limit: {durationHours < 24 ? `${Math.round(durationHours * 10) / 10} h` : `${Math.round((durationHours / 24) * 10) / 10} days`} · Timings {hours}</p>}
      <label className="mt-3 block text-sm">Vehicle type<select className="mt-1 w-full rounded border p-2" value={vehicleType} onChange={(e) => setVehicleType(e.target.value)}>{parking.vehicleTypes.map((v) => <option key={v}>{v}</option>)}</select></label>
      <label className="mt-3 block text-sm">Vehicle registration<input className="mt-1 w-full rounded border p-2 uppercase" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} maxLength={20} placeholder="e.g. TS09 AB 1234" required /></label>

      <fieldset className="mt-4 text-sm"><legend className="mb-1 font-medium">Slot</legend>
        <label className="flex items-center gap-2"><input type="radio" name="slotChoice" checked={slotChoice === 'auto'} onChange={() => { setSlotChoice('auto'); setSelectedSlot(null); }} />Assign the best free slot for me</label>
        <label className="mt-1 flex items-center gap-2"><input type="radio" name="slotChoice" checked={slotChoice === 'pick'} onChange={() => setSlotChoice('pick')} />Let me choose a slot</label>
        {slotChoice === 'pick' && <p className="mt-1 text-xs text-slate-600">{selectedSlot ? <>Selected: <strong>{slots.find((s) => String(s.id) === selectedSlot)?.slotNumber}</strong></> : 'Pick a green slot in the slot map.'}</p>}
        <p className="mt-1 text-xs text-slate-500">{freeSlots ? `${freeSlots.length} slot(s) free for this time and vehicle.` : quoteError || 'Choose a valid time to see free slots.'}</p>
      </fieldset>

      <fieldset className="mt-4 text-sm"><legend className="mb-1 font-medium">Payment</legend>
        <label className={`flex items-start gap-2 rounded-lg border p-3 ${paymentMethod === 'online' ? 'border-blue-800 bg-blue-50' : ''} ${!onlineAvailable ? 'opacity-50' : ''}`}><input type="radio" name="paymentMethod" className="mt-1" checked={paymentMethod === 'online'} disabled={!onlineAvailable} onChange={() => setPaymentMethod('online')} /><span><strong>Pay online now</strong><span className="block text-xs text-slate-600">{onlineAvailable ? 'UPI, credit/debit card or netbanking via Razorpay. Instant confirmation and automatic refunds.' : 'Online payment is not enabled on this server yet.'}</span></span></label>
        <label className={`mt-2 flex items-start gap-2 rounded-lg border p-3 ${paymentMethod === 'offline' ? 'border-blue-800 bg-blue-50' : ''} ${!offlineAvailable ? 'opacity-50' : ''}`}><input type="radio" name="paymentMethod" className="mt-1" checked={paymentMethod === 'offline'} disabled={!offlineAvailable} onChange={() => setPaymentMethod('offline')} /><span><strong>Pay at parking</strong><span className="block text-xs text-slate-600">{offlineAvailable ? `Cash, UPI or card at the counter. Check in within ${config?.checkInGraceMinutes ?? 15} minutes of arrival or the slot is released.` : 'This parking accepts online payment only.'}</span></span></label>
      </fieldset>

      <div className="mt-5 flex justify-between border-t pt-4"><span>Estimated total</span><strong>{quote ? formatMoney(quote.amount) : '—'}</strong></div>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-500">
        {paymentMethod === 'online' && <li>Your slot is held for {config?.holdMinutes ?? 10} minutes during secure Razorpay checkout.</li>}
        <li>Overstay after a {config?.overstayGraceMinutes ?? 10}-minute grace period: {formatMoney(parking.hourlyPrice)} per started hour.</li>
        <li>{paymentMethod === 'online' ? `Free cancellation up to ${config?.cancellationCutoffMinutes ?? 60} minutes before arrival, with a full refund.` : 'Cancel any time before arrival at no cost.'}</li>
      </ul>
      <button disabled={busy || !parking.isAcceptingBookings || (!onlineAvailable && !offlineAvailable)} className="mt-5 w-full rounded-lg bg-slate-900 p-3 font-semibold text-white disabled:opacity-50">{busy ? (paymentMethod === 'online' ? 'Opening secure checkout…' : 'Reserving…') : !user ? 'Log in to reserve' : paymentMethod === 'online' ? 'Continue to payment' : 'Reserve — pay at parking'}</button>
      {!parking.isAcceptingBookings && <p className="mt-2 text-xs text-rose-700">This location is not accepting bookings right now.</p>}
    </form>
  </main>;
}
