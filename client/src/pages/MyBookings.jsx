import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import bookingService from '../services/bookingService';
import downloadBookingReceipt from '../services/receiptService';
import { socket } from '../services/socket';

const statusStyles = {
  pending: 'bg-amber-50 text-amber-700',
  confirmed: 'bg-blue-50 text-blue-700',
  completed: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-slate-100 text-slate-500',
  expired: 'bg-slate-100 text-slate-500',
};

const getErrorMessage = (error, fallback) => error.response?.data?.message || fallback;

const formatStatus = (value) => value
  ? value.charAt(0).toUpperCase() + value.slice(1)
  : 'Pending';

const formatDate = (value) => new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
}).format(new Date(value));

function MyBookings() {
  const [bookings, setBookings] = useState([]);
  const [activeTab, setActiveTab] = useState('upcoming');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [activeAction, setActiveAction] = useState('');

  useEffect(() => {
    const loadBookings = async () => {
      try {
        const data = await bookingService.getMyBookings({ page: 1, limit: 50 });
        setBookings(data.bookings || []);
      } catch (requestError) {
        setError(getErrorMessage(requestError, 'Unable to load your bookings.'));
      } finally {
        setLoading(false);
      }
    };

    loadBookings();
    socket.on('booking:changed', loadBookings);
    return () => socket.off('booking:changed', loadBookings);
  }, []);

  const updateBookingInList = (updatedBooking) => {
    setBookings((currentBookings) => currentBookings.map((booking) => (
      booking._id === updatedBooking._id ? { ...booking, ...updatedBooking } : booking
    )));
  };

  const handleCancel = async (bookingId) => {
    setActionError('');
    setActiveAction(bookingId);
    try {
      const data = await bookingService.updateBooking(bookingId, { status: 'cancelled' });
      updateBookingInList(data.booking);
    } catch (requestError) {
      setActionError(getErrorMessage(requestError, 'Unable to cancel this booking.'));
    } finally {
      setActiveAction('');
    }
  };

  const handleCheckout = async (bookingId) => {
    setActionError('');
    setActiveAction(bookingId);
    try {
      const data = await bookingService.checkoutBooking(bookingId);
      updateBookingInList(data.booking);
    } catch (requestError) {
      setActionError(getErrorMessage(requestError, 'Unable to check out this booking.'));
    } finally {
      setActiveAction('');
    }
  };

  const handleDownloadReceipt = (booking, bookingCode) => {
    setActionError('');
    try {
      downloadBookingReceipt(booking, bookingCode);
    } catch (downloadError) {
      setActionError(downloadError.message || 'Unable to download this receipt.');
    }
  };

  const now = Date.now();
  const visibleBookings = bookings.filter((booking) => {
    const start = new Date(booking.startTime).getTime();
    const end = new Date(booking.endTime).getTime();
    if (activeTab === 'completed') return booking.status === 'completed';
    if (activeTab === 'cancelled') return booking.status === 'cancelled';
    if (activeTab === 'expired') return booking.status === 'expired';
    if (activeTab === 'active') return booking.status === 'confirmed' && start <= now && end >= now;
    return booking.status === 'pending' || (booking.status === 'confirmed' && start > now);
  });

  return (
    <main className="booking-page">
      <div className="booking-shell">
        <div className="booking-video-wrap">
          <video className="booking-video" autoPlay muted loop playsInline preload="metadata" aria-hidden="true">
            <source src="/my-bookings-city.mp4" type="video/mp4" />
          </video>
        </div>
        <div className="booking-overlay" />

        <div className="booking-content">
          <header className="booking-header">
            <div>
              <p className="booking-kicker">Your activity</p>
              <h1>My bookings</h1>
            </div>
            <div className="booking-header-badge">Live garage</div>
          </header>

          <div className="booking-summary">
            <div className="booking-stat">
              <span>Total</span>
              <strong>{bookings.length}</strong>
            </div>

            <div className="booking-stat">
              <span>Active</span>
              <strong>{bookings.filter((booking) => booking.status === 'confirmed' || booking.status === 'pending').length}</strong>
            </div>
            <div className="booking-stat">
              <span>Value</span>
              <strong>${bookings.reduce((sum, booking) => sum + Number(booking.totalFee || 0), 0).toFixed(2)}</strong>
            </div>
          </div>

          <div className="booking-tabs" role="tablist" aria-label="Booking status filters">
            {[
              ['upcoming', 'Upcoming'],
              ['active', 'Active'],
              ['completed', 'Completed'],
              ['cancelled', 'Cancelled'],
              ['expired', 'Expired'],
            ].map(([key, label]) => (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                className={activeTab === key ? 'is-active' : ''}
                onClick={() => setActiveTab(key)}
                key={key}
              >
                {label}
              </button>
            ))}
          </div>

          {error && <div role="alert" className="booking-alert booking-alert-error">{error}</div>}
          {actionError && <div role="alert" className="booking-alert booking-alert-error">{actionError}</div>}

          {loading ? (
            <div className="booking-empty booking-empty-loading">Loading your bookings...</div>
          ) : bookings.length === 0 ? (
            <div className="booking-empty">
              <h2>No bookings yet</h2>
              <p>Your parking reservations will appear here.</p>
            </div>
          ) : visibleBookings.length === 0 ? (
            <div className="booking-empty">
              <h2>No {activeTab} bookings</h2>
              <p>Bookings in this category will appear here.</p>
            </div>
          ) : (
            <div className="booking-list">
              {visibleBookings.map((booking) => {
                const canManage = booking.status === 'pending' || booking.status === 'confirmed';
                const isBusy = activeAction === booking._id;
                const bookingCode = `PB-${String(booking._id).slice(-8).toUpperCase()}`;

                return (
                  <article className="booking-card" key={booking._id}>
                    <div className="booking-card-row">
                      <div>
                        <div className="booking-card-title-wrap">
                          <h2>{booking.slot?.slotNumber || 'Parking slot'}</h2>
                          <span className={`booking-status ${statusStyles[booking.status] || statusStyles.cancelled}`}>
                            {formatStatus(booking.status)}
                          </span>
                        </div>
                        <p className="booking-slot-location">{booking.slot?.location || 'Location unavailable'}</p>
                      </div>
                      <p className="booking-price">${Number(booking.totalFee).toFixed(2)}</p>
                    </div>

                    <dl className="booking-meta">
                      <div>
                        <dt>Starts</dt>
                        <dd>{formatDate(booking.startTime)}</dd>
                      </div>
                      <div>
                        <dt>Ends</dt>
                        <dd>{formatDate(booking.endTime)}</dd>
                      </div>
                    </dl>
                    {booking.status === 'pending' && booking.paymentExpiresAt && (
                      <p className="booking-payment-expiry">
                        Payment must be confirmed by {formatDate(booking.paymentExpiresAt)} or this booking expires.
                      </p>
                    )}

                    <div className="booking-ticket">
                      <div className={`booking-qr${['cancelled', 'expired'].includes(booking.status) ? ' booking-qr-invalid' : ''}`}>
                        {['cancelled', 'expired'].includes(booking.status)
                          ? <span>Ticket<br />{booking.status}</span>
                          : <QRCodeSVG value={`PARKBAY:${booking._id}`} size={104} level="M" title={`Entry ticket ${bookingCode}`} />}
                      </div>
                      <div className="booking-ticket-info">
                        <p className="booking-ticket-heading">Booking details</p>
                        <dl>
                          <div><dt>Booking ID</dt><dd>{bookingCode}</dd></div>
                          <div><dt>Vehicle</dt><dd>{booking.vehicleNumber || 'Not provided'} · {booking.vehicleType || 'Car'}</dd></div>
                          {booking.basePricePerHour != null && (
                            <div><dt>Booked rate</dt><dd>${Number(booking.basePricePerHour).toFixed(2)} / hr</dd></div>
                          )}
                        </dl>
                      </div>
                      <div className="booking-payment-details">
                        <p className="booking-ticket-heading">Payment details</p>
                        <dl>
                          <div><dt>Method</dt><dd>{booking.paymentMethod || 'UPI'}</dd></div>
                          <div><dt>Status</dt><dd>{formatStatus(booking.paymentStatus)}</dd></div>
                          <div>
                            <dt>{booking.paymentStatus === 'paid' ? 'Amount paid' : booking.paymentStatus === 'refunded' ? 'Amount refunded' : 'Amount due'}</dt>
                            <dd>${Number(booking.totalFee || 0).toFixed(2)}</dd>
                          </div>
                          {booking.status === 'cancelled' && (
                            <div>
                              <dt>Refund</dt>
                              <dd>{booking.refundStatus === 'refunded' ? 'Refunded' : booking.refundStatus === 'pending' ? 'Pending' : 'Not initiated'}</dd>
                            </div>
                          )}
                        </dl>
                        <p className="booking-payment-note">
                          {booking.paymentStatus === 'pending'
                            ? 'Payment is pending; no payment is confirmed.'
                            : `Payment ${formatStatus(booking.paymentStatus).toLowerCase()}.`}
                        </p>
                      </div>
                    </div>

                    <div className="booking-actions">
                      <button className="booking-button booking-button-ghost" type="button" onClick={() => handleDownloadReceipt(booking, bookingCode)}>
                        Download receipt
                      </button>
                      {canManage && (
                        <>
                          {booking.status === 'confirmed' && booking.entryTime && !booking.exitTime && (
                            <button className="booking-button booking-button-primary" type="button" disabled={isBusy} onClick={() => handleCheckout(booking._id)}>
                              {isBusy ? 'Updating...' : 'Check out'}
                            </button>
                          )}
                          <button className="booking-button booking-button-ghost" type="button" disabled={isBusy} onClick={() => handleCancel(booking._id)}>
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

export default MyBookings;
