// Opens turn-by-turn directions in Google Maps (app on mobile, website on desktop).
// No API key is needed; Google uses the device's current location as the start.
export const directionsUrl = (lat, lng, origin) => {
  const params = new URLSearchParams({ api: '1', destination: `${lat},${lng}`, travelmode: 'driving' });
  if (origin) params.set('origin', `${origin.lat},${origin.lng}`);
  return `https://www.google.com/maps/dir/?${params}`;
};

// Straight-line distance in km (haversine).
export const distanceKm = (from, to) => {
  if (!from || !to || !Number.isFinite(to.lat) || !Number.isFinite(to.lng)) return null;
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(to.lat - from.lat);
  const dLng = rad(to.lng - from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

export const formatDistance = (km) => {
  if (km == null) return '';
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 1 : 0)} km`;
};
