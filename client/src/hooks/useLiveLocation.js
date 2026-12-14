import { useCallback, useEffect, useRef, useState } from 'react';

const geoErrorMessage = (error) => {
  if (error?.code === 1) return 'Location permission was denied. Allow location access in your browser settings.';
  if (error?.code === 3) return 'Getting your location took too long. Try again outdoors or with Wi-Fi on.';
  return 'Your location is unavailable right now.';
};

/**
 * Follows the device's position with the browser Geolocation API while `tracking` is on.
 * Returns { location, accuracy, tracking, error, start, stop }.
 * Location stays on the device; it is only sent to the server when a search uses it.
 */
export function useLiveLocation({ initial = null } = {}) {
  const [location, setLocation] = useState(initial);
  const [accuracy, setAccuracy] = useState(null);
  const [tracking, setTracking] = useState(false);
  const [error, setError] = useState('');
  const watchId = useRef(null);

  const stop = useCallback(() => {
    if (watchId.current != null) navigator.geolocation?.clearWatch(watchId.current);
    watchId.current = null;
    setTracking(false);
  }, []);

  const start = useCallback(() => new Promise((resolve) => {
    if (!navigator.geolocation) {
      setError('Your browser does not support location access.');
      resolve(null);
      return;
    }
    setError('');
    setTracking(true);
    let first = true;
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = navigator.geolocation.watchPosition(
      (position) => {
        const next = { lat: position.coords.latitude, lng: position.coords.longitude };
        setLocation(next);
        setAccuracy(Math.round(position.coords.accuracy));
        if (first) { first = false; resolve(next); }
      },
      (geoError) => {
        setError(geoErrorMessage(geoError));
        if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
        watchId.current = null;
        setTracking(false);
        if (first) { first = false; resolve(null); }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
    );
  }), []);

  useEffect(() => () => { if (watchId.current != null) navigator.geolocation?.clearWatch(watchId.current); }, []);

  return { location, setLocation, accuracy, tracking, error, start, stop };
}
