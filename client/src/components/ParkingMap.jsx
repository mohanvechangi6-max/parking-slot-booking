import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import { MapContainer, Marker as LeafletMarker, Popup, TileLayer, useMap as useLeafletMap, useMapEvents } from 'react-leaflet';
import { APIProvider, InfoWindow, Map as GoogleMap, Marker as GoogleMarker, useMap as useGoogleMap } from '@vis.gl/react-google-maps';
import 'leaflet/dist/leaflet.css';
import { formatMoney } from '../utils/format';
import { directionsUrl, distanceKm, formatDistance } from '../utils/maps';

const GOOGLE_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
const INDIA = { lat: 20.5937, lng: 78.9629 };

const availableOf = (parking) => parking.availability?.availableForWindow ?? parking.availability?.availableNow;

/** free | few | full | closed — drives marker colour and the popup label. */
export const parkingState = (parking) => {
  const available = availableOf(parking);
  if (parking.isAcceptingBookings === false || parking.isOpenNow === false) return 'closed';
  if (available == null) return 'free';
  if (available <= 0) return 'full';
  const total = parking.availability?.activeSlots ?? parking.totalSlots ?? 0;
  return available <= Math.max(1, Math.ceil(total * 0.2)) ? 'few' : 'free';
};
const STATE = {
  free: { label: 'Available', color: '#059669' },
  few: { label: 'Filling up', color: '#d97706' },
  full: { label: 'Full', color: '#dc2626' },
  closed: { label: 'Closed now', color: '#64748b' },
};

const markerIcon = (parking) => {
  const available = availableOf(parking);
  return L.divIcon({
    className: 'live-parking-marker',
    html: `<span class="is-${parkingState(parking)} live-parking-marker-pulse"><b>${available ?? 'P'}</b></span>`,
    iconSize: [34, 34],
    iconAnchor: [17, 30],
    popupAnchor: [0, -28],
  });
};
const pickedIcon = L.divIcon({ className: 'live-parking-marker', html: '<span><b>P</b></span>', iconSize: [34, 34], iconAnchor: [17, 30] });
const userIcon = L.divIcon({ className: 'live-user-marker', html: '<span></span>', iconSize: [20, 20], iconAnchor: [10, 10] });

// Google Maps pin in the same colours, with the free-slot count as its label.
const googlePin = (parking) => ({
  url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="36" height="46" viewBox="0 0 36 46"><path d="M18 45C18 45 34 28 34 17A16 16 0 0 0 2 17C2 28 18 45 18 45Z" fill="${STATE[parkingState(parking)].color}" stroke="#fff" stroke-width="2"/></svg>`)}`,
  labelOrigin: { x: 18, y: 17 },
});

function PopupBody({ parking, userLocation }) {
  const available = availableOf(parking);
  const state = parkingState(parking);
  const km = userLocation ? distanceKm(userLocation, { lat: parking.latitude, lng: parking.longitude }) : parking.distanceKm;
  return (
    <div className="live-map-popup">
      <strong>{parking.name}</strong>
      <span>{parking.address?.city}{km != null ? ` · ${formatDistance(km)} away` : ''}</span>
      <span style={{ color: STATE[state].color, fontWeight: 700 }}>
        {state === 'full' ? 'Full right now' : state === 'closed' ? 'Closed now' : `${available ?? '–'} of ${parking.availability?.activeSlots ?? parking.totalSlots} free`}
      </span>
      <span>{formatMoney(parking.hourlyPrice)}/hr</span>
      <Link to={`/parkings/${parking._id}`}>View &amp; book →</Link>
      <a href={directionsUrl(parking.latitude, parking.longitude, userLocation)} target="_blank" rel="noreferrer">Directions ↗</a>
    </div>
  );
}

function MapLegend() {
  return (
    <div className="live-map-legend" aria-label="Map legend">
      {['free', 'few', 'full', 'closed'].map((key) => <span key={key}><i style={{ background: STATE[key].color }} />{STATE[key].label}</span>)}
      <span><i className="is-you" />You</span>
    </div>
  );
}

// ---------------------------------------------------------------- Leaflet (default)
function LeafletRecenter({ center, zoom }) {
  const map = useLeafletMap();
  useEffect(() => { if (center) map.flyTo([center.lat, center.lng], zoom, { duration: 0.6 }); }, [center, zoom, map]);
  return null;
}

function LeafletClicks({ onPick }) {
  useMapEvents({ click: (event) => onPick?.({ lat: event.latlng.lat, lng: event.latlng.lng }) });
  return null;
}

function LeafletParkingMap({ parkings, center, zoom, userLocation, onPick, picked }) {
  return (
    <MapContainer center={[center.lat, center.lng]} zoom={zoom} scrollWheelZoom className="pb-map-surface">
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <LeafletRecenter center={center} zoom={zoom} />
      {onPick && <LeafletClicks onPick={onPick} />}
      {userLocation && <LeafletMarker position={[userLocation.lat, userLocation.lng]} icon={userIcon}><Popup>You are here</Popup></LeafletMarker>}
      {picked && <LeafletMarker position={[picked.lat, picked.lng]} icon={pickedIcon} />}
      {parkings.filter((p) => Number.isFinite(Number(p.latitude)) && Number.isFinite(Number(p.longitude))).map((parking) => (
        <LeafletMarker key={parking._id} position={[Number(parking.latitude), Number(parking.longitude)]} icon={markerIcon(parking)}>
          <Popup><PopupBody parking={parking} userLocation={userLocation} /></Popup>
        </LeafletMarker>
      ))}
    </MapContainer>
  );
}

// ---------------------------------------------------------------- Google Maps (when a key is configured)
function GoogleRecenter({ center, zoom }) {
  const map = useGoogleMap();
  useEffect(() => { if (map && center) { map.panTo(center); map.setZoom(zoom); } }, [map, center, zoom]);
  return null;
}

function GoogleParkingMap({ parkings, center, zoom, userLocation, onPick, picked }) {
  const [selected, setSelected] = useState(null);
  return (
    <APIProvider apiKey={GOOGLE_KEY}>
      <GoogleMap
        className="pb-map-surface"
        defaultCenter={center}
        defaultZoom={zoom}
        gestureHandling="greedy"
        disableDefaultUI={false}
        onClick={(event) => { if (onPick && event.detail.latLng) onPick(event.detail.latLng); }}
      >
        <GoogleRecenter center={center} zoom={zoom} />
        {userLocation && <GoogleMarker position={userLocation} title="You are here" />}
        {picked && <GoogleMarker position={picked} title="Parking location" />}
        {parkings.filter((p) => Number.isFinite(Number(p.latitude)) && Number.isFinite(Number(p.longitude))).map((parking) => (
          <GoogleMarker
            key={parking._id}
            position={{ lat: parking.latitude, lng: parking.longitude }}
            icon={googlePin(parking)}
            label={{ text: String(availableOf(parking) ?? 'P'), color: '#fff', fontWeight: '700' }}
            title={parking.name}
            onClick={() => setSelected(parking)}
          />
        ))}
        {selected && (
          <InfoWindow position={{ lat: selected.latitude, lng: selected.longitude }} onCloseClick={() => setSelected(null)}>
            <PopupBody parking={selected} userLocation={userLocation} />
          </InfoWindow>
        )}
      </GoogleMap>
    </APIProvider>
  );
}

function ParkingMap({ parkings = [], center, zoom = 13, userLocation, onPick, picked, height = 420 }) {
  const firstMappedParking = parkings.find((p) => Number.isFinite(Number(p.latitude)) && Number.isFinite(Number(p.longitude)));
  const resolvedCenter = center || userLocation || (firstMappedParking
    ? { lat: Number(firstMappedParking.latitude), lng: Number(firstMappedParking.longitude) }
    : INDIA);
  const resolvedZoom = center || userLocation || firstMappedParking ? zoom : 5;
  const Impl = GOOGLE_KEY ? GoogleParkingMap : LeafletParkingMap;
  return (
    <div className="pb-map" style={{ height }}>
      <Impl parkings={parkings} center={resolvedCenter} zoom={resolvedZoom} userLocation={userLocation} onPick={onPick} picked={picked} />
      {parkings.length > 0 && <MapLegend />}
    </div>
  );
}

export default ParkingMap;
