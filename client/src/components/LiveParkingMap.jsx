import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import slotService from '../services/slotService';
import 'leaflet/dist/leaflet.css';

const refreshInterval = 30_000;
const fallbackCenter = [20.5937, 78.9629];
const locationOptions = { enableHighAccuracy: true, maximumAge: 30_000, timeout: 10_000 };

const getErrorMessage = (error) => error.response?.data?.message || 'Live parking availability is unavailable.';

const parkingIcon = L.divIcon({
  className: 'live-parking-marker',
  html: '<span><b>P</b></span>',
  iconSize: [34, 34],
  iconAnchor: [17, 30],
  popupAnchor: [0, -28],
});

const userLocationIcon = L.divIcon({
  className: 'live-user-marker',
  html: '<span></span>',
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});

function MapRecenter({ center, zoom }) {
  const map = useMap();

  useEffect(() => {
    map.flyTo(center, zoom, { duration: 0.8 });
  }, [center, map, zoom]);

  return null;
}

function LiveParkingMap() {
  const [availableSlots, setAvailableSlots] = useState([]);
  const [userLocation, setUserLocation] = useState(null);
  const [locationMessage, setLocationMessage] = useState('Finding your location...');
  const [availabilityError, setAvailabilityError] = useState('');
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState(null);

  useEffect(() => {
    let active = true;
    let refreshTimer;

    const refreshAvailability = async () => {
      const start = new Date();
      const end = new Date(start.getTime() + 60 * 60 * 1000);

      try {
        const data = await slotService.getAvailableSlots(start.toISOString(), end.toISOString());
        if (active) {
          setAvailableSlots(data.slots || []);
          setAvailabilityError('');
          setUpdatedAt(new Date());
        }
      } catch (requestError) {
        if (active) {
          setAvailabilityError(getErrorMessage(requestError));
          setAvailableSlots([]);
        }
      } finally {
        if (active) {
          setLoading(false);
          refreshTimer = window.setTimeout(refreshAvailability, refreshInterval);
        }
      }
    };

    refreshAvailability();
    return () => {
      active = false;
      window.clearTimeout(refreshTimer);
    };
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) {
      setLocationMessage('Location access is unavailable in this browser.');
      return undefined;
    }

    const watchId = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setUserLocation([coords.latitude, coords.longitude]);
        setLocationMessage('Map centered on your location.');
      },
      (error) => {
        setLocationMessage(
          error.code === error.PERMISSION_DENIED
            ? 'Allow location access to center the map near you.'
            : 'Could not get your location. You can still browse mapped spots.',
        );
      },
      locationOptions,
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  const mappedSlots = useMemo(
    () => availableSlots.filter((slot) => (
      slot.latitude !== undefined
      && slot.latitude !== null
      && slot.longitude !== undefined
      && slot.longitude !== null
      && Number.isFinite(Number(slot.latitude))
      && Number.isFinite(Number(slot.longitude))
    )),
    [availableSlots],
  );
  const firstMappedSlot = mappedSlots[0];
  const mapCenter = useMemo(() => {
    if (userLocation) return userLocation;
    if (firstMappedSlot) return [Number(firstMappedSlot.latitude), Number(firstMappedSlot.longitude)];
    return fallbackCenter;
  }, [firstMappedSlot, userLocation]);
  const mapZoom = userLocation || firstMappedSlot ? 13 : 4;
  const lowestPrice = availableSlots.length
    ? Math.min(...availableSlots.map((slot) => Number(slot.pricePerHour)))
    : null;

  const requestLocation = () => {
    if (!navigator.geolocation) {
      setLocationMessage('Location access is unavailable in this browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setUserLocation([coords.latitude, coords.longitude]);
        setLocationMessage('Map centered on your location.');
      },
      () => setLocationMessage('Location unavailable. You can still browse mapped spots.'),
      locationOptions,
    );
  };

  return (
    <div className="visual-surface live-map-surface">
      <div className="visual-header">
        <span><i className={availabilityError ? 'live-status-dot is-offline' : 'live-status-dot'} />LIVE PARKING MAP</span>
        <span>{updatedAt ? `UPDATED ${updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'CONNECTING'}</span>
      </div>
      <div className="live-map-panel" aria-label="Live map of available parking spots">
        <MapContainer center={fallbackCenter} zoom={4} scrollWheelZoom>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <MapRecenter center={mapCenter} zoom={mapZoom} />
          {userLocation && (
            <Marker position={userLocation} icon={userLocationIcon}>
              <Popup>Your current location</Popup>
            </Marker>
          )}
          {mappedSlots.map((slot) => (
            <Marker
              key={slot._id}
              position={[Number(slot.latitude), Number(slot.longitude)]}
              icon={parkingIcon}
            >
              <Popup>
                <div className="live-map-popup">
                  <strong>{slot.slotNumber}</strong>
                  <span>{slot.location}</span>
                  <span>${Number(slot.pricePerHour).toFixed(2)} / hour · Available</span>
                  <Link to={`/slots/${slot._id}`}>Book this spot</Link>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
        <button className="live-map-locate" type="button" onClick={requestLocation} aria-label="Center map on my location" title="Center map on my location">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="10" cy="10" r="5.5" />
            <path d="M10 1.5v3M10 15.5v3M1.5 10h3m11 0h3" />
          </svg>
        </button>
        {!userLocation && (
          <div className="live-map-location-note" role="status">{locationMessage}</div>
        )}
        {availabilityError && (
          <div className="live-map-data-note" role="status">Live availability needs a database connection.</div>
        )}
        {!availabilityError && availableSlots.length > 0 && mappedSlots.length === 0 && (
          <div className="live-map-data-note" role="status">Add slot coordinates in Admin to show parking pins.</div>
        )}
      </div>
      <div className="visual-card">
        <div><span className={availabilityError ? 'status-light is-offline' : 'status-light'} />{availabilityError ? 'Live data unavailable' : loading ? 'Checking open spots...' : `${availableSlots.length} spots open now`}</div>
        <strong>
          Starting at <b>{lowestPrice === null ? '--' : `$${lowestPrice.toFixed(2)}`}</b>
          {lowestPrice !== null && <small> / hour</small>}
        </strong>
      </div>
      <div className="visual-footer">OPENSTREETMAP / REFRESHES EVERY 30 SEC</div>
    </div>
  );
}

export default LiveParkingMap;
