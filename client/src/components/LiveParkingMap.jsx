import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import slotService from '../services/slotService';
import { socket } from '../services/socket';
import 'leaflet/dist/leaflet.css';

const refreshInterval = 30_000;
const fallbackCenter = [20.5937, 78.9629];
const locationOptions = { enableHighAccuracy: true, maximumAge: 30_000, timeout: 10_000 };

const getErrorMessage = (error) => error.response?.data?.message || 'Live parking availability is unavailable.';
const getDistanceInKm = (origin, destination) => {
  const toRadians = (degrees) => degrees * (Math.PI / 180);
  const [originLat, originLng] = origin.map(toRadians);
  const destinationLat = toRadians(Number(destination.latitude));
  const destinationLng = toRadians(Number(destination.longitude));
  const latitudeDiff = destinationLat - originLat;
  const longitudeDiff = destinationLng - originLng;
  const haversine = Math.sin(latitudeDiff / 2) ** 2
    + Math.cos(originLat) * Math.cos(destinationLat) * Math.sin(longitudeDiff / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
};
const formatDistance = (distance) => distance < 10
  ? `${distance.toFixed(1)} km away`
  : `${Math.round(distance)} km away`;
const hasCoordinates = (slot) => (
  slot.latitude !== undefined
  && slot.latitude !== null
  && slot.longitude !== undefined
  && slot.longitude !== null
  && Number.isFinite(Number(slot.latitude))
  && Number.isFinite(Number(slot.longitude))
);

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
  const [radius, setRadius] = useState('all');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortMode, setSortMode] = useState('recommended');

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

    const handleAvailabilityChange = () => {
      window.clearTimeout(refreshTimer);
      refreshAvailability();
    };

    refreshAvailability();
    socket.on('parking:availability', handleAvailabilityChange);
    return () => {
      active = false;
      window.clearTimeout(refreshTimer);
      socket.off('parking:availability', handleAvailabilityChange);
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
    () => availableSlots.filter(hasCoordinates),
    [availableSlots],
  );
  const nearbySlots = useMemo(() => {
    const filteredSlots = availableSlots
      .map((slot) => ({
      ...slot,
      hasCoordinates: hasCoordinates(slot),
      distanceKm: userLocation
        && hasCoordinates(slot)
        ? getDistanceInKm(userLocation, slot)
        : null,
    }))
      .filter((slot) => maxPrice === '' || Number(slot.pricePerHour) <= Number(maxPrice))
      .filter((slot) => (
        !userLocation || radius === 'all' || (slot.distanceKm !== null && slot.distanceKm <= Number(radius))
      ));

    const availableByLocation = new Map();
    filteredSlots.forEach((slot) => {
      availableByLocation.set(slot.location, (availableByLocation.get(slot.location) || 0) + 1);
    });
    const rankedSlots = filteredSlots.map((slot) => ({
      ...slot,
      locationAvailableCount: availableByLocation.get(slot.location) || 0,
    }));
    const compareDistance = (first, second) => {
      if (first.distanceKm === null) return second.distanceKm === null ? 0 : 1;
      if (second.distanceKm === null) return -1;
      return first.distanceKm - second.distanceKm;
    };

    if (sortMode === 'nearest') {
      return rankedSlots.sort((first, second) => (
        compareDistance(first, second)
        || Number(first.pricePerHour) - Number(second.pricePerHour)
      ));
    }
    if (sortMode === 'cheapest') {
      return rankedSlots.sort((first, second) => (
        Number(first.pricePerHour) - Number(second.pricePerHour)
        || compareDistance(first, second)
      ));
    }
    if (sortMode === 'most-available') {
      return rankedSlots.sort((first, second) => (
        second.locationAvailableCount - first.locationAvailableCount
        || compareDistance(first, second)
        || Number(first.pricePerHour) - Number(second.pricePerHour)
      ));
    }

    const locatedSlots = rankedSlots.filter((slot) => slot.distanceKm !== null);
    const maxDistance = Math.max(...locatedSlots.map((slot) => slot.distanceKm), 0);
    const maxHourlyPrice = Math.max(...rankedSlots.map((slot) => Number(slot.pricePerHour)), 0);
    const maxLocationAvailability = Math.max(
      ...rankedSlots.map((slot) => slot.locationAvailableCount),
      1,
    );
    const getRecommendationScore = (slot) => (
      userLocation && maxDistance > 0 ? slot.distanceKm / maxDistance : 0
    ) * (userLocation ? 0.34 : 0) + (
      maxHourlyPrice > 0 ? Number(slot.pricePerHour) / maxHourlyPrice : 0
    ) * (userLocation ? 0.33 : 0.5) + (
      1 - slot.locationAvailableCount / maxLocationAvailability
    ) * (userLocation ? 0.33 : 0.5);

    return rankedSlots.sort((first, second) => {
      if (userLocation && first.distanceKm === null) return second.distanceKm === null
        ? Number(first.pricePerHour) - Number(second.pricePerHour)
        : 1;
      if (userLocation && second.distanceKm === null) return -1;
      return getRecommendationScore(first) - getRecommendationScore(second)
        || compareDistance(first, second)
        || Number(first.pricePerHour) - Number(second.pricePerHour);
    });
  }, [availableSlots, maxPrice, radius, sortMode, userLocation]);
  const visibleMappedSlots = nearbySlots.filter((slot) => slot.hasCoordinates);
  const firstMappedSlot = visibleMappedSlots[0] || mappedSlots[0];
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
          {visibleMappedSlots.map((slot) => (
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
                  {slot.distanceKm !== null && <span>{formatDistance(slot.distanceKm)}</span>}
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
        <div><span className={availabilityError ? 'status-light is-offline' : 'status-light'} />{availabilityError ? 'Live data unavailable' : loading ? 'Checking open spots...' : `${availableSlots.length} available slots`}</div>
        <strong>
          Starting at <b>{lowestPrice === null ? '--' : `$${lowestPrice.toFixed(2)}`}</b>
          {lowestPrice !== null && <small> / hour</small>}
        </strong>
      </div>
      <section className="nearby-parking" aria-labelledby="nearby-parking-heading">
        <div className="nearby-parking-heading">
          <div>
            <span>AVAILABLE NEARBY</span>
            <h2 id="nearby-parking-heading">Nearby parking</h2>
            <p className="nearby-recommendation-note">
              {sortMode === 'recommended'
                ? userLocation
                  ? 'Best matches balance distance, hourly price, and spots available at each location.'
                  : 'Best matches balance price and location availability. Enable GPS to include distance.'
                : `Sorted by ${sortMode === 'nearest' ? 'distance' : sortMode === 'cheapest' ? 'hourly price' : 'location availability'}.`}
            </p>
          </div>
          <strong>{nearbySlots.length} spots</strong>
        </div>
        <div className="nearby-parking-filters">
          <label>
            Sort by
            <select value={sortMode} onChange={(event) => setSortMode(event.target.value)}>
              <option value="recommended">Best match</option>
              <option value="nearest" disabled={!userLocation}>Nearest</option>
              <option value="cheapest">Cheapest</option>
              <option value="most-available">Most available</option>
            </select>
          </label>
          <label>
            Distance
            <select value={radius} onChange={(event) => setRadius(event.target.value)} disabled={!userLocation}>
              <option value="all">Any distance</option>
              <option value="1">Within 1 km</option>
              <option value="5">Within 5 km</option>
              <option value="10">Within 10 km</option>
              <option value="25">Within 25 km</option>
            </select>
          </label>
          <label>
            Max price / hour
            <div className="nearby-price-input">
              <span>$</span>
              <input
                type="number"
                min="0"
                step="0.5"
                value={maxPrice}
                onChange={(event) => setMaxPrice(event.target.value)}
                placeholder="No limit"
              />
            </div>
          </label>
        </div>
        {!userLocation && (
          <p className="nearby-location-note">{locationMessage} Nearest sorting becomes available after location access is enabled.</p>
        )}
        {nearbySlots.length === 0 ? (
          <p className="nearby-empty">{loading ? 'Loading nearby spots...' : 'No available spots match these filters.'}</p>
        ) : (
          <div className="nearby-parking-list">
            {nearbySlots.map((slot, index) => (
              <Link className="nearby-parking-item" to={`/slots/${slot._id}`} key={slot._id}>
                <span className="nearby-spot-icon" aria-hidden="true">P</span>
                <span className="nearby-spot-info">
                  <strong>{slot.slotNumber}</strong>
                  <small>{slot.location} · {slot.locationAvailableCount} spots available</small>
                </span>
                <span className="nearby-spot-distance">
                  {slot.distanceKm !== null
                    ? formatDistance(slot.distanceKm)
                    : slot.hasCoordinates
                      ? 'Enable location for distance'
                      : 'Add coordinates for distance'}
                </span>
                <span className="nearby-spot-price">${Number(slot.pricePerHour).toFixed(2)}<small> / hr</small></span>
                <span className="nearby-spot-status">
                  {index === 0 && <strong>{sortMode === 'recommended'
                    ? 'Best match'
                    : sortMode === 'nearest'
                      ? 'Nearest'
                      : sortMode === 'cheapest'
                        ? 'Lowest price'
                        : 'Most spots'}</strong>}
                  Available
                </span>
                <span className="nearby-spot-arrow" aria-hidden="true">↗</span>
              </Link>
            ))}
          </div>
        )}
      </section>
      <div className="visual-footer">OPENSTREETMAP / REFRESHES EVERY 30 SEC</div>
    </div>
  );
}

export default LiveParkingMap;
