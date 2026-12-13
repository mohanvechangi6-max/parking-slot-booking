import { lazy, Suspense, useEffect, useState } from 'react';
import bookingService from '../services/bookingService';
import slotService from '../services/slotService';
import { socket } from '../services/socket';

const QrParkingScanner = lazy(() => import('../components/QrParkingScanner'));

const emptyForm = {
  slotNumber: '',
  location: '',
  pricePerHour: '',
  latitude: '',
  longitude: '',
  isActive: true,
};
const getErrorMessage = (error, fallback) => error.response?.data?.message || fallback;
const formatDateTime = (value) => value
  ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : 'Not recorded';

function AdminSlots() {
  const [slots, setSlots] = useState([]);
  const [stats, setStats] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [bookings, setBookings] = useState([]);
  const [bookingStats, setBookingStats] = useState(null);
  const [bookingAction, setBookingAction] = useState('');
  const [pricingDrafts, setPricingDrafts] = useState({});
  const [savingPricing, setSavingPricing] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanMessage, setScanMessage] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const [slotData, statsData, bookingData, earningsData] = await Promise.all([
        slotService.getSlots({ page: 1, limit: 100 }),
        slotService.getSlotStats(),
        bookingService.getBookings({ page: 1, limit: 100 }),
        bookingService.getBookingStats(),
      ]);
      setSlots(slotData.slots || []);
      setStats(statsData);
      setBookings(bookingData.bookings || []);
      setBookingStats(earningsData);
      setPricingDrafts((currentDrafts) => {
        const nextDrafts = { ...currentDrafts };
        (statsData.locationStats || []).forEach((location) => {
          if (!nextDrafts[location.location]) {
            nextDrafts[location.location] = (location.peakPeriods || []).map((period) => ({ ...period }));
          }
        });
        return nextDrafts;
      });
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to load the admin dashboard.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  useEffect(() => {
    let refreshTimer;
    const refreshLiveDashboard = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(loadDashboard, 120);
    };
    socket.on('parking:availability', refreshLiveDashboard);
    socket.on('admin:booking:changed', refreshLiveDashboard);
    return () => {
      window.clearTimeout(refreshTimer);
      socket.off('parking:availability', refreshLiveDashboard);
      socket.off('admin:booking:changed', refreshLiveDashboard);
    };
  }, []);

  const handleChange = (event) => {
    const { name, type, checked, value } = event.target;
    setForm((currentForm) => ({ ...currentForm, [name]: type === 'checkbox' ? checked : value }));
  };

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!form.slotNumber || !form.location || form.pricePerHour === '') {
      setError('Slot number, location, and price per hour are required.');
      return;
    }

    const hasLatitude = form.latitude !== '';
    const hasLongitude = form.longitude !== '';
    if (hasLatitude !== hasLongitude) {
      setError('Enter both latitude and longitude to show this slot on the map.');
      return;
    }

    if (hasLatitude) {
      const latitude = Number(form.latitude);
      const longitude = Number(form.longitude);
      if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
        setError('Latitude must be between -90 and 90.');
        return;
      }
      if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
        setError('Longitude must be between -180 and 180.');
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        pricePerHour: Number(form.pricePerHour),
        latitude: hasLatitude ? Number(form.latitude) : null,
        longitude: hasLongitude ? Number(form.longitude) : null,
      };
      const data = editingId
        ? await slotService.updateSlot(editingId, payload)
        : await slotService.createSlot(payload);
      if (editingId) {
        setSlots((currentSlots) => currentSlots.map((slot) => (slot._id === editingId ? data.slot : slot)));
      } else {
        setSlots((currentSlots) => [...currentSlots, data.slot]);
      }
      resetForm();
      const statsData = await slotService.getSlotStats();
      setStats(statsData);
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to save this slot.'));
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (slot) => {
    setEditingId(slot._id);
    setForm({
      slotNumber: slot.slotNumber,
      location: slot.location,
      pricePerHour: slot.pricePerHour,
      latitude: slot.latitude ?? '',
      longitude: slot.longitude ?? '',
      isActive: slot.isActive,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (slotId) => {
    if (!window.confirm('Delete this parking slot?')) return;
    setError('');
    try {
      await slotService.deleteSlot(slotId);
      setSlots((currentSlots) => currentSlots.filter((slot) => slot._id !== slotId));
      setStats(await slotService.getSlotStats());
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to delete this slot.'));
    }
  };

  const handleCheckIn = async (bookingId) => {
    setError('');
    setBookingAction(bookingId);
    try {
      const data = await bookingService.checkInBooking(bookingId);
      setBookings((current) => current.map((booking) => booking._id === bookingId ? data.booking : booking));
      setBookingStats(await bookingService.getBookingStats());
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to record vehicle entry.'));
    } finally {
      setBookingAction('');
    }
  };

  const handleCheckOut = async (bookingId) => {
    setError('');
    setBookingAction(bookingId);
    try {
      const data = await bookingService.checkoutBooking(bookingId);
      setBookings((current) => current.map((booking) => booking._id === bookingId ? data.booking : booking));
      setBookingStats(await bookingService.getBookingStats());
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to record vehicle exit.'));
    } finally {
      setBookingAction('');
    }
  };

  const handleCancelBooking = async (bookingId) => {
    setError('');
    setBookingAction(bookingId);
    try {
      const data = await bookingService.updateBooking(bookingId, { status: 'cancelled' });
      setBookings((current) => current.map((booking) => booking._id === bookingId ? data.booking : booking));
      setBookingStats(await bookingService.getBookingStats());
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to cancel this booking.'));
    } finally {
      setBookingAction('');
    }
  };

  const handleConfirmPayment = async (bookingId) => {
    setError('');
    setBookingAction(bookingId);
    try {
      const data = await bookingService.confirmPayment(bookingId);
      setBookings((current) => current.map((booking) => booking._id === bookingId ? data.booking : booking));
      setBookingStats(await bookingService.getBookingStats());
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to confirm payment.'));
    } finally {
      setBookingAction('');
    }
  };

  const handleMarkRefunded = async (bookingId) => {
    setError('');
    setBookingAction(bookingId);
    try {
      const data = await bookingService.markRefunded(bookingId);
      setBookings((current) => current.map((booking) => booking._id === bookingId ? data.booking : booking));
      setBookingStats(await bookingService.getBookingStats());
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to record the refund.'));
    } finally {
      setBookingAction('');
    }
  };

  const handleQrScan = async (decodedText) => {
    const match = /^PARKBAY:([a-f\d]{24})$/i.exec(decodedText.trim());
    if (!match) {
      setError('This QR code is not a valid ParkBay booking ticket.');
      setScannerOpen(false);
      return;
    }

    const bookingId = match[1];
    setError('');
    setScanMessage('');
    setBookingAction(bookingId);
    try {
      const { booking } = await bookingService.getBookingById(bookingId);
      if (booking.status === 'cancelled' || booking.status === 'expired') {
        throw new Error(`This ${booking.status} booking cannot be used for entry or exit.`);
      }

      let updatedBooking;
      let message;
      if (!booking.entryTime) {
        if (booking.paymentStatus !== 'paid') {
          throw new Error('Payment must be recorded before vehicle entry.');
        }
        updatedBooking = (await bookingService.checkInBooking(bookingId)).booking;
        message = `Vehicle entry recorded for ${booking.vehicleNumber || bookingId}.`;
      } else if (!booking.exitTime) {
        updatedBooking = (await bookingService.checkoutBooking(bookingId)).booking;
        message = `Vehicle exit recorded. Final parking fee: $${Number(updatedBooking.totalFee).toFixed(2)}.`;
      } else {
        throw new Error('This booking already has both entry and exit recorded.');
      }

      setBookings((current) => {
        const exists = current.some((item) => item._id === bookingId);
        return exists
          ? current.map((item) => item._id === bookingId ? updatedBooking : item)
          : [updatedBooking, ...current].slice(0, 100);
      });
      setBookingStats(await bookingService.getBookingStats());
      setScanMessage(message);
      setScannerOpen(false);
    } catch (requestError) {
      setError(getErrorMessage(requestError, requestError.message || 'Unable to process this QR ticket.'));
      setScannerOpen(false);
    } finally {
      setBookingAction('');
    }
  };

  const updatePricingDraft = (location, index, field, value) => {
    setPricingDrafts((current) => ({
      ...current,
      [location]: (current[location] || []).map((period, periodIndex) => (
        periodIndex === index ? { ...period, [field]: value } : period
      )),
    }));
  };

  const saveLocationPricing = async (location) => {
    setError('');
    setSavingPricing(location);
    try {
      const data = await slotService.updateLocationPricing(location, pricingDrafts[location] || []);
      setSlots((current) => current.map((slot) => (
        slot.location === location ? { ...slot, peakPeriods: data.peakPeriods } : slot
      )));
      setStats((current) => current && ({
        ...current,
        locationStats: current.locationStats.map((item) => (
          item.location === location ? { ...item, peakPeriods: data.peakPeriods } : item
        )),
      }));
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to save peak-hour pricing.'));
    } finally {
      setSavingPricing('');
    }
  };

  const handleClearSensor = async (slot) => {
    setError('');
    try {
      const data = await slotService.updateSlot(slot._id, {
        sensorOccupied: null,
        sensorUpdatedAt: null,
        sensorDeviceId: null,
      });
      setSlots((current) => current.map((item) => item._id === slot._id ? data.slot : item));
      setStats(await slotService.getSlotStats());
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to clear the sensor reading.'));
    }
  };

  return (
    <main className="admin-page">
      <div className="admin-header">
        <div>
          <p className="eyebrow admin-eyebrow">Operations</p>
          <h1>Slot management</h1>
          <p className="admin-subtitle">Keep inventory, pricing, and availability current.</p>
        </div>
      </div>

      {error && <div role="alert" className="admin-error">{error}</div>}

      <section className="admin-stats">
        {[
          ['Total slots', stats?.totalSlots ?? '--'],
          ['Active slots', stats?.activeSlots ?? '--'],
          ['Available', stats?.availableSlots ?? '--'],
          ['Reserved', stats?.reservedSlots ?? '--'],
          ['Currently occupied', stats?.currentlyOccupied ?? '--'],
          ['Occupancy rate', stats ? `${stats.occupancyRate}%` : '--'],
        ].map(([label, value]) => (
          <div className="stat-card" key={label}>
            <p>{label}</p>
            <strong>{value}</strong>
          </div>
        ))}
      </section>

      {stats?.locationStats?.length > 0 && (
        <section className="admin-location-grid" aria-label="Location availability">
          {stats.locationStats.map((location) => (
            <article className="admin-location-card" key={location.location}>
              <span>{location.location}</span>
              <strong>{location.availableSlots} <small>available</small></strong>
              <p>{location.occupiedSlots} occupied · {location.reservedSlots} reserved · {location.totalSlots} total</p>
              <div className="peak-pricing-editor">
                <h3>Peak-hour rates</h3>
                {(pricingDrafts[location.location] || []).map((period, index) => (
                  <div className="peak-pricing-row" key={`${location.location}-${index}`}>
                    <label>
                      From
                      <input type="time" value={period.startTime} onChange={(event) => updatePricingDraft(location.location, index, 'startTime', event.target.value)} />
                    </label>
                    <label>
                      To
                      <input type="time" value={period.endTime} onChange={(event) => updatePricingDraft(location.location, index, 'endTime', event.target.value)} />
                    </label>
                    <label>
                      Multiplier
                      <input type="number" min="1" max="10" step="0.1" value={period.multiplier} onChange={(event) => updatePricingDraft(location.location, index, 'multiplier', event.target.value)} />
                    </label>
                    <button type="button" onClick={() => setPricingDrafts((current) => ({
                      ...current,
                      [location.location]: (current[location.location] || []).filter((_, periodIndex) => periodIndex !== index),
                    }))}>Remove</button>
                  </div>
                ))}
                <div className="peak-pricing-actions">
                  <button type="button" disabled={(pricingDrafts[location.location] || []).length >= 8} onClick={() => setPricingDrafts((current) => ({
                    ...current,
                    [location.location]: [
                      ...(current[location.location] || []),
                      { startTime: '07:00', endTime: '09:00', multiplier: '1.5' },
                    ],
                  }))}>Add peak period</button>
                  <button type="button" disabled={savingPricing === location.location} onClick={() => saveLocationPricing(location.location)}>
                    {savingPricing === location.location ? 'Saving...' : 'Save rates'}
                  </button>
                </div>
                <small>Times use the parking server&apos;s local timezone. Empty periods use the base hourly price.</small>
              </div>
            </article>
          ))}
        </section>
      )}

      <section className="earnings-grid" aria-label="Parking earnings">
        {[
          ['Daily earnings', bookingStats?.earnings?.daily],
          ['Weekly earnings', bookingStats?.earnings?.weekly],
          ['Monthly earnings', bookingStats?.earnings?.monthly],
          ['Live bookings', bookingStats?.liveBookings],
        ].map(([label, value]) => (
          <div className="earnings-card" key={label}>
            <span>{label}</span>
            <strong>{label.includes('earnings') ? `$${Number(value || 0).toFixed(2)}` : value ?? '--'}</strong>
          </div>
        ))}
      </section>

      <section className="admin-panel form-panel">
        <div className="panel-head">
          <h2>{editingId ? 'Edit parking slot' : 'Add new parking location / slot'}</h2>
          {editingId && (
            <button className="cancel-link" type="button" onClick={resetForm}>
              Cancel edit
            </button>
          )}
        </div>

        <form className="slot-form" onSubmit={handleSubmit}>
          <label>
            Slot number
            <input name="slotNumber" value={form.slotNumber} onChange={handleChange} placeholder="A1, A2, B1, B2" />
          </label>
          <label>
            Parking location
            <input name="location" value={form.location} onChange={handleChange} placeholder="North Garage / Downtown Zone" />
          </label>
          <label>
            Price / hour
            <input name="pricePerHour" type="number" min="0" step="0.01" value={form.pricePerHour} onChange={handleChange} placeholder="5.00" />
          </label>
          <label>
            Latitude (map / distance)
            <input name="latitude" type="number" min="-90" max="90" step="any" value={form.latitude} onChange={handleChange} placeholder="37.7749" />
          </label>
          <label>
            Longitude (map / distance)
            <input name="longitude" type="number" min="-180" max="180" step="any" value={form.longitude} onChange={handleChange} placeholder="-122.4194" />
          </label>
          <p className="coordinate-helper">Add both coordinates to show this parking spot as a map pin and calculate nearby distance.</p>
          <div className="form-actions">
            <label className="checkbox-row">
              <input name="isActive" type="checkbox" checked={form.isActive} onChange={handleChange} />
              Open for bookings
            </label>
            <button className="button button-primary submit-btn" type="submit" disabled={saving}>
              {saving ? 'Saving...' : editingId ? 'Update' : 'Add slot'}
            </button>
          </div>
        </form>
      </section>

      <section className="admin-panel table-panel">
        <div className="panel-head">
          <h2>All slots</h2>
        </div>

        {loading ? (
          <p className="table-empty">Loading slots...</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Slot</th>
                  <th>Location</th>
                  <th>Price / hour</th>
                  <th>Status</th>
                  <th>Sensor</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {slots.map((slot) => (
                  <tr key={slot._id}>
                    <td>{slot.slotNumber}</td>
                    <td>{slot.location}</td>
                    <td>${Number(slot.pricePerHour).toFixed(2)}</td>
                    <td>
                      <span className={`status-badge ${slot.isActive ? 'active' : 'inactive'}`}>
                        {slot.isActive ? 'Available' : 'Maintenance'}
                      </span>
                    </td>
                    <td>
                      {slot.sensorUpdatedAt
                        ? `${slot.sensorOccupied ? 'Occupied' : 'Clear'} · ${formatDateTime(slot.sensorUpdatedAt)}`
                        : 'Not connected'}
                    </td>
                    <td>
                      <div className="row-actions">
                        <button type="button" onClick={() => handleEdit(slot)}>Edit</button>
                        {slot.sensorUpdatedAt && <button type="button" onClick={() => handleClearSensor(slot)}>Clear sensor</button>}
                        <button type="button" className="delete-link" onClick={() => handleDelete(slot._id)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="admin-panel live-bookings-panel">
        <div className="panel-head">
          <h2>Live bookings & vehicle activity</h2>
          <div className="live-booking-tools">
            <span className="live-booking-count">{bookingStats?.liveBookings ?? 0} active</span>
            <button type="button" onClick={() => {
              setError('');
              setScanMessage('');
              setScannerOpen((open) => !open);
            }}>{scannerOpen ? 'Close QR scanner' : 'Scan QR ticket'}</button>
          </div>
        </div>
        {scanMessage && <p className="sensor-success" role="status">{scanMessage}</p>}
        {scannerOpen && (
          <Suspense fallback={<p className="qr-scanner-help">Loading QR scanner...</p>}>
            <QrParkingScanner onScan={handleQrScan} />
          </Suspense>
        )}
        {bookings.length === 0 ? (
          <p className="table-empty">No customer bookings yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Slot</th>
                  <th>Status</th>
                  <th>Entry</th>
                  <th>Exit</th>
                  <th>Payment / refund</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((booking) => (
                  <tr key={booking._id}>
                    <td>
                      <strong>{booking.vehicleNumber || 'Not provided'}</strong>
                      <div className="booking-user-meta">{booking.vehicleType || 'Car'} · {booking.user?.name || 'Customer'}</div>
                    </td>
                    <td>{booking.slot?.slotNumber || '--'}<div className="booking-user-meta">{booking.slot?.location || ''}</div></td>
                    <td><span className={`status-badge ${booking.status === 'cancelled' ? 'inactive' : 'active'}`}>{booking.status}</span></td>
                    <td>{formatDateTime(booking.entryTime)}</td>
                    <td>{formatDateTime(booking.exitTime)}</td>
                    <td>
                      {booking.paymentStatus || 'pending'}
                      {booking.status === 'cancelled' && ` · refund ${booking.refundStatus || 'not_applicable'}`}
                    </td>
                    <td>
                      <div className="row-actions booking-row-actions">
                        {booking.status === 'pending' && booking.paymentStatus === 'pending' && (
                          <button type="button" disabled={bookingAction === booking._id} onClick={() => handleConfirmPayment(booking._id)}>Confirm payment received</button>
                        )}
                        {!booking.entryTime && booking.paymentStatus === 'paid' && !['cancelled', 'completed', 'expired'].includes(booking.status) && (
                          <button type="button" disabled={bookingAction === booking._id} onClick={() => handleCheckIn(booking._id)}>Check entry</button>
                        )}
                        {booking.entryTime && !booking.exitTime && !['cancelled', 'completed', 'expired'].includes(booking.status) && (
                          <button type="button" disabled={bookingAction === booking._id} onClick={() => handleCheckOut(booking._id)}>Check exit</button>
                        )}
                        {booking.refundStatus === 'pending' && (
                          <button type="button" disabled={bookingAction === booking._id} onClick={() => handleMarkRefunded(booking._id)}>Mark refund sent</button>
                        )}
                        {!['cancelled', 'completed', 'expired'].includes(booking.status) && (
                          <button type="button" className="delete-link" disabled={bookingAction === booking._id} onClick={() => handleCancelBooking(booking._id)}>Cancel</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

export default AdminSlots;
