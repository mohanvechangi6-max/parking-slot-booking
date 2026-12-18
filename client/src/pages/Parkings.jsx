import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import ParkingMap from '../components/ParkingMap';
import { Alert, EmptyState, LiveDot, Pagination, Spinner, Stars } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { useLiveParkings } from '../hooks/useLiveAvailability';
import { useLiveLocation } from '../hooks/useLiveLocation';
import { directionsUrl, distanceKm, formatDistance } from '../utils/maps';
import { getErrorMessage } from '../services/api';
import { parkingService, userService } from '../services/parkbayService';
import { socket } from '../services/socket';
import { addressLine, formatMoney, hoursLabel, roundUpToQuarter, toLocalInput } from '../utils/format';
import { parkingTypeLabel } from '../utils/parkingTypes';

const renderRevealWords = (text, className, startDelay, step) => Array.from(text).map((letter, index) => (
  <span className={className} style={{ animationDelay: `${startDelay + index * step}ms` }} key={`${text}-${index}`}>
    {letter === ' ' ? ' ' : letter}
  </span>
));

const parkingFallbackPhotos = [
  'https://images.unsplash.com/photo-1506521781263-d8422e82f27a?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1590674899484-d5640e854abe?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1489824904134-891ab64532f1?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?auto=format&fit=crop&w=900&q=85',
];

function Parkings() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { connected } = useNotifications();
  const [query, setQuery] = useState(params.get('q') || '');
  const [windowOn, setWindowOn] = useState(Boolean(params.get('start')));
  const [start, setStart] = useState(params.get('start') ? toLocalInput(params.get('start')) : toLocalInput(roundUpToQuarter()));
  const [end, setEnd] = useState(params.get('end') ? toLocalInput(params.get('end')) : toLocalInput(new Date(roundUpToQuarter().getTime() + 2 * 3600_000)));
  const [vehicleType, setVehicleType] = useState(params.get('vehicleType') || '');
  const [parkingType, setParkingType] = useState(params.get('parkingType') || '');
  const [amenities, setAmenities] = useState(params.get('amenities')?.split(',').filter(Boolean) || []);
  const [minPrice, setMinPrice] = useState(params.get('minPrice') || '');
  const [maxPrice, setMaxPrice] = useState(params.get('maxPrice') || '');
  const [sort, setSort] = useState(params.get('sort') || 'recommended');
  const [favoritesOnly, setFavoritesOnly] = useState(params.get('favoritesOnly') === 'true');
  const [filterOptions, setFilterOptions] = useState({ parkingTypes: [], amenities: [] });
  const [filterError, setFilterError] = useState('');
  const [favoriteIds, setFavoriteIds] = useState(() => new Set());
  const [favoriteBusyId, setFavoriteBusyId] = useState(null);
  const [favoriteError, setFavoriteError] = useState('');
  const [radiusKm, setRadiusKm] = useState(params.get('radiusKm') || '10');
  const [userLocation, setUserLocation] = useState(params.get('lat') ? { lat: Number(params.get('lat')), lng: Number(params.get('lng')) } : null);
  const [locating, setLocating] = useState(false);
  const [result, setResult] = useState({ parkings: [], total: 0, pages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const page = Number(params.get('page') || 1);

  const parkings = useLiveParkings(result.parkings);
  const geo = useLiveLocation();
  // While live tracking is on, the "you are here" marker and distances follow the device.
  const here = geo.tracking && geo.location ? geo.location : userLocation;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const search = Object.fromEntries([...params.entries()].filter(([, value]) => value !== ''));
      setResult(await parkingService.search({ limit: 100, ...search }));
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Parking search is unavailable right now.'));
      setResult({ parkings: [], total: 0, pages: 0 });
    } finally {
      setLoading(false);
    }
  }, [params]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let active = true;
    parkingService.filterOptions()
      .then(({ filters }) => {
        if (active) setFilterOptions(filters);
      })
      .catch((requestError) => {
        if (active) setFilterError(getErrorMessage(requestError, 'Parking filters are unavailable.'));
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (user?.role !== 'customer') {
      setFavoriteIds(new Set());
      return () => { active = false; };
    }
    userService.favoriteParkingIds()
      .then(({ favoriteParkingIds }) => {
        if (active) setFavoriteIds(new Set(favoriteParkingIds));
      })
      .catch((requestError) => {
        if (active) setFavoriteError(getErrorMessage(requestError, 'Could not load saved parking locations.'));
      });
    return () => { active = false; };
  }, [user?._id, user?.role]);

  useEffect(() => {
    if (!params.get('start') || !params.get('end')) return undefined;
    const visibleIds = new Set(result.parkings.map((parking) => String(parking._id)));
    const refreshWindowAvailability = (update) => {
      if (visibleIds.has(String(update.parkingId))) load();
    };
    socket.on('availability:update', refreshWindowAvailability);
    return () => socket.off('availability:update', refreshWindowAvailability);
  }, [params, result.parkings, load]);

  const applyFilters = (extra = {}) => {
    const next = {
      q: query.trim(),
      vehicleType,
      parkingType,
      amenities: amenities.join(','),
      minPrice,
      maxPrice,
      sort,
      favoritesOnly: favoritesOnly ? 'true' : '',
      ...(userLocation ? { lat: userLocation.lat.toFixed(5), lng: userLocation.lng.toFixed(5), radiusKm } : {}),
      ...(windowOn ? { start: new Date(start).toISOString(), end: new Date(end).toISOString() } : {}),
      ...extra,
    };
    setParams(Object.fromEntries(Object.entries(next).filter(([, value]) => value !== '' && value != null)));
  };

  const toggleFavorite = async (parkingId) => {
    const id = String(parkingId);
    if (!user) {
      const currentQuery = params.toString();
      navigate('/login', { state: { from: `/parkings${currentQuery ? `?${currentQuery}` : ''}` } });
      return;
    }
    if (user.role !== 'customer') {
      setFavoriteError('Saved parking is available for customer accounts.');
      return;
    }
    if (favoriteBusyId) return;
    const wasFavorite = favoriteIds.has(id);
    setFavoriteBusyId(id);
    setFavoriteError('');
    setFavoriteIds((current) => {
      const next = new Set(current);
      if (wasFavorite) next.delete(id);
      else next.add(id);
      return next;
    });
    try {
      if (wasFavorite) await userService.removeFavoriteParking(id);
      else await userService.addFavoriteParking(id);
      if (favoritesOnly) load();
    } catch (requestError) {
      setFavoriteIds((current) => {
        const next = new Set(current);
        if (wasFavorite) next.add(id);
        else next.delete(id);
        return next;
      });
      setFavoriteError(getErrorMessage(requestError, 'Could not update saved parking.'));
    } finally {
      setFavoriteBusyId(null);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (windowOn) {
      if (!(new Date(end) > new Date(start))) { setError('Departure must be after arrival.'); return; }
      if (new Date(start) < new Date(Date.now() - 5 * 60000)) { setError('Arrival must be in the future.'); return; }
    }
    applyFilters();
  };

  const locateMe = () => {
    if (!navigator.geolocation) {
      setError('Your browser does not support location access. Search by area instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const location = { lat: position.coords.latitude, lng: position.coords.longitude };
        setUserLocation(location);
        setLocating(false);
        setSort('distance');
        setParams((current) => {
          const next = Object.fromEntries(current.entries());
          return { ...next, lat: location.lat.toFixed(5), lng: location.lng.toFixed(5), radiusKm, sort: 'distance', page: '1' };
        });
      },
      (geoError) => {
        setLocating(false);
        setError(geoError.code === 1 ? 'Location permission was denied. Allow location access or search by area.' : 'Unable to determine your location right now.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const clearLocation = () => {
    setUserLocation(null);
    const next = Object.fromEntries(params.entries());
    delete next.lat; delete next.lng; delete next.radiusKm;
    if (next.sort === 'distance') next.sort = 'recommended';
    setSort(next.sort || 'recommended');
    setParams(next);
  };

  const windowQuery = useMemo(() => (params.get('start') ? `?start=${encodeURIComponent(params.get('start'))}&end=${encodeURIComponent(params.get('end'))}` : ''), [params]);
  const handleBack = () => {
    if (typeof window.history.state?.idx === 'number' && window.history.state.idx > 0) navigate(-1);
    else navigate('/');
  };

  return (
    <main className="slots-page">
      <video className="slots-page-video" autoPlay muted loop playsInline preload="metadata" aria-hidden="true" tabIndex={-1}>
          <source src="https://cdn.dribbble.com/userupload/14066889/file/original-126962a2d4c696887c1abb28b417ce2a.mp4" type="video/mp4" />
      </video>
      <section className="slots-cover">
        <div className="slots-cover-image" aria-hidden="true" />
        <div className="slots-cover-shade" />
        <button type="button" className="navbar-back navbar-back-login slots-back-button" onClick={handleBack} aria-label="Go back">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5M7.5 10H17" /></svg>
          <span>Back</span>
        </button>
        <div className="slots-cover-content">
          <div className="slots-heading">
            <div>
              <p className="slots-kicker">
                <span className="sr-only">ParkBay / Parking network</span>
                <span aria-hidden="true">{renderRevealWords('ParkBay / Parking network', 'slots-kicker-letter', 0, 60)}</span>
              </p>
              <h1>
                <span className="sr-only">Find your perfect spot.</span>
                <span aria-hidden="true">
                  {renderRevealWords('Find your', 'slots-heading-letter', 900, 75)}{' '}
                  <em>{renderRevealWords('perfect spot.', 'slots-heading-letter', 1500, 75)}</em>
                </span>
              </h1>
              <p>Search by area or use your location. Availability updates live as other drivers book and leave.</p>
            </div>
            <div className="slots-count"><strong>{result.total}</strong><span>{result.total === 1 ? 'parking location' : 'parking locations'}</span></div>
          </div>

          <form className="availability-panel pb-search-panel" id="search-availability" onSubmit={handleSubmit}>
            <div className="availability-title">
              <span className="availability-icon">01</span>
              <div><strong>Search parking</strong><span>Area, mall, street or city — then refine by time and vehicle.</span></div>
            </div>
            <label>Location
              <input type="search" value={query} placeholder="e.g. Koregaon Park, Pune" onChange={(event) => setQuery(event.target.value)} />
            </label>
            <label>Vehicle
              <select value={vehicleType} onChange={(event) => setVehicleType(event.target.value)}>
                <option value="">Any vehicle</option>
                <option value="Car">Car</option>
                <option value="SUV">SUV</option>
                <option value="Bike">Bike</option>
                <option value="EV">Electric vehicle</option>
              </select>
            </label>
            <label>Max price / hr
              <input type="number" min="0" step="10" value={maxPrice} placeholder="Any" onChange={(event) => setMaxPrice(event.target.value)} />
            </label>
            <label>Sort by
              <select value={sort} onChange={(event) => setSort(event.target.value)}>
                <option value="recommended">Recommended</option>
                <option value="distance" disabled={!userLocation}>Nearest</option>
                <option value="price">Lowest price</option>
                <option value="availability">Most available</option>
                <option value="rating">Top rated</option>
              </select>
            </label>
            <details className="pb-search-advanced">
              <summary>Advanced filters</summary>
              <div className="pb-search-advanced-grid">
                <label>Minimum price / hr
                  <input type="number" min="0" step="10" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} placeholder="Any" />
                </label>
                <label>Parking type
                  <select value={parkingType} onChange={(event) => setParkingType(event.target.value)}>
                    <option value="">Any type</option>
                    {filterOptions.parkingTypes.map((type) => <option value={type} key={type}>{parkingTypeLabel(type)}</option>)}
                  </select>
                </label>
                <fieldset className="pb-facility-filters">
                  <legend>Facilities</legend>
                  {filterOptions.amenities.length ? (
                    <div className="pb-facility-options">
                      {filterOptions.amenities.map((amenity) => (
                        <label className="pb-amenity-choice" key={amenity}>
                          <input
                            type="checkbox"
                            checked={amenities.includes(amenity)}
                            onChange={(event) => setAmenities((current) => event.target.checked
                              ? [...current, amenity]
                              : current.filter((value) => value !== amenity))}
                          />
                          <span>{amenity}</span>
                        </label>
                      ))}
                    </div>
                  ) : <p className="pb-no-filter-options">No facilities are listed by approved parking locations yet.</p>}
                </fieldset>
                <label className="pb-check">
                  <input
                    type="checkbox"
                    checked={favoritesOnly}
                    onChange={(event) => {
                      const enabled = event.target.checked;
                      if (enabled && !user) {
                        navigate('/login', { state: { from: `/parkings${params.toString() ? `?${params}` : ''}` } });
                        return;
                      }
                      if (enabled && user.role !== 'customer') {
                        setFavoriteError('Saved parking is available for customer accounts.');
                        return;
                      }
                      setFavoriteError('');
                      setFavoritesOnly(enabled);
                      applyFilters({ favoritesOnly: enabled ? 'true' : '', page: '1' });
                    }}
                  />
                  <span>Show saved parking only</span>
                </label>
              </div>
            </details>
            <label className="pb-check">
              <input type="checkbox" checked={windowOn} onChange={(event) => setWindowOn(event.target.checked)} />
              <span>Check availability for a specific time</span>
            </label>
            {windowOn && (
              <>
                <label>Arrival
                  <input type="datetime-local" value={start} min={toLocalInput(new Date())} onChange={(event) => setStart(event.target.value)} required />
                </label>
                <label>Departure
                  <input type="datetime-local" value={end} min={start} onChange={(event) => setEnd(event.target.value)} required />
                </label>
              </>
            )}
            <div className="availability-actions">
              <button type="submit" disabled={loading}>{loading ? 'Searching…' : 'Find parking'}</button>
              <button className="clear-button" type="button" onClick={locateMe} disabled={locating}>{locating ? 'Locating…' : '◎ Near me'}</button>
              <button className="clear-button" type="button" aria-pressed={geo.tracking} onClick={() => (geo.tracking ? geo.stop() : geo.start())}>{geo.tracking ? '■ Stop live location' : '◉ Live location'}</button>
              {userLocation && (
                <>
                  <select aria-label="Search radius" value={radiusKm} onChange={(event) => { setRadiusKm(event.target.value); applyFilters({ radiusKm: event.target.value, page: '1' }); }}>
                    {[2, 5, 10, 25, 50].map((km) => <option key={km} value={km}>{km} km</option>)}
                  </select>
                  <button className="clear-button" type="button" onClick={clearLocation}>Clear location</button>
                </>
              )}
            </div>
            {error && <div className="availability-error" role="alert">{error}</div>}
            {geo.error && <div className="availability-error" role="alert">{geo.error}</div>}
            {filterError && <p className="availability-error" role="alert">{filterError}</p>}
            {favoriteError && <p className="availability-error" role="alert">{favoriteError}</p>}
            {geo.tracking && geo.location && <p className="text-sm" role="status">Tracking your live location{geo.accuracy ? ` (±${geo.accuracy} m)` : ''}. Distances update as you move.</p>}
          </form>
          <a className="slots-cover-scroll" href="#results"><span>EXPLORE PARKING</span><b aria-hidden="true">&#8595;</b></a>
        </div>
      </section>

      <section className="slots-results" id="results">
        <div className="pb-results-head">
          <h2>{params.get('start') ? 'Available for your time' : 'Parking near you'}</h2>
          <LiveDot connected={connected} label={connected ? 'Live availability' : 'Reconnecting…'} />
        </div>
        <div className="parking-results-summary" aria-label="Parking search summary">
          <div>
            <span>Locations found</span>
            <strong>{result.total}</strong>
          </div>
          <div>
            <span>Available now</span>
            <strong>{parkings.reduce((total, parking) => total + (parking.availability?.availableNow || 0), 0)}</strong>
          </div>
          <div>
            <span>Best hourly price</span>
            <strong>{parkings.length ? formatMoney(Math.min(...parkings.map((parking) => Number(parking.hourlyPrice || 0)))) : '—'}</strong>
          </div>
          <div>
            <span>Search radius</span>
            <strong>{userLocation ? `${radiusKm} km` : 'Area'}</strong>
          </div>
        </div>
        <ParkingMap parkings={parkings} userLocation={here} center={geo.tracking && geo.location ? geo.location : undefined} height="clamp(280px, 40vh, 440px)" />

        {loading ? <Spinner label="Finding parking…" /> : error && !parkings.length ? (
          <Alert>{error}</Alert>
        ) : parkings.length === 0 ? (
          <EmptyState
            title="No parking matches your search"
            text={userLocation ? 'Try a larger radius, a different time, or clear filters.' : 'Try another area, remove filters, or use “Near me”.'}
            action={<a className="slots-empty-action" href="#search-availability">Change search <span aria-hidden="true">→</span></a>}
          />
        ) : (
          <div className="slot-grid">
            {parkings.map((parking, index) => {
              const available = parking.availability.availableForWindow ?? parking.availability.availableNow;
              const full = available === 0;
              const liveKm = geo.tracking ? distanceKm(geo.location, { lat: parking.latitude, lng: parking.longitude }) : null;
              const distanceText = liveKm != null ? formatDistance(liveKm) : parking.distanceKm != null ? `${parking.distanceKm} km` : '';
              return (
                <div className="pb-parking-result" key={parking._id}>
                <article className="slot-card pb-parking-card">
                  <div className="pb-card-photo">
                    {parking.photos[0]
                      ? <img src={parking.photos[0].url} alt={`${parking.name} parking`} loading="lazy" />
                      : <img src={parkingFallbackPhotos[index % parkingFallbackPhotos.length]} alt={`${parking.name} parking area`} loading="lazy" />}
                    <span className={`pb-avail ${full ? 'is-full' : ''}`} aria-live="polite">
                      <i aria-hidden="true" />{full ? 'Full' : `${available} free`}{params.get('start') ? ' for your time' : ' now'}
                    </span>
                  </div>
                  <div className="slot-card-top">
                    <div><p>{parking.address.city}{distanceText ? ` · ${distanceText}` : ''}</p><h2>{parking.name}</h2></div>
                    <button
                      type="button"
                      className={`pb-favorite-button ${favoriteIds.has(String(parking._id)) ? 'is-favorite' : ''}`}
                      aria-pressed={favoriteIds.has(String(parking._id))}
                      aria-label={favoriteIds.has(String(parking._id)) ? `Remove ${parking.name} from saved parking` : `Save ${parking.name}`}
                      disabled={favoriteBusyId === String(parking._id)}
                      onClick={() => toggleFavorite(parking._id)}
                    >
                      <span aria-hidden="true">{favoriteIds.has(String(parking._id)) ? '♥' : '♡'}</span>
                      {favoriteIds.has(String(parking._id)) ? 'Saved' : 'Save'}
                    </button>
                  </div>
                  <Stars value={parking.ratingAverage} count={parking.ratingCount} />
                  <dl className="slot-details">
                    <div><dt>Address</dt><dd>{addressLine(parking.address)}</dd></div>
                    <div><dt>Hours</dt><dd>{hoursLabel(parking)} {parking.isOpenNow ? '' : '· closed now'}</dd></div>
                    <div><dt>Price</dt><dd>{formatMoney(parking.hourlyPrice)} <small>/ hour</small>{parking.dailyPrice ? <> · {formatMoney(parking.dailyPrice)} <small>/ day</small></> : null}</dd></div>
                    <div><dt>Slots</dt><dd>{parking.availability.totalSlots ?? parking.availability.activeSlots} total · {parking.availability.availableNow} available · {parking.availability.occupiedNow ?? 0} occupied · {parking.availability.reservedNow ?? 0} reserved{parking.availability.maintenanceSlots ? ` · ${parking.availability.maintenanceSlots} maintenance` : ''}</dd></div>
                    <div><dt>Vehicles</dt><dd>{parking.vehicleTypes.join(', ')}{parking.acceptsOfflinePayment !== false ? ' · Pay online or at parking' : ' · Online payment'}</dd></div>
                  </dl>
                  <a className="slot-link" href={directionsUrl(parking.latitude, parking.longitude, geo.tracking ? geo.location : null)} target="_blank" rel="noreferrer">Directions <span>↗</span></a>
                  <Link
                    className="slot-link"
                    to={!user && !full ? '/login' : `/parkings/${parking._id}${windowQuery}`}
                    state={!user && !full ? { from: `/parkings/${parking._id}${windowQuery}` } : undefined}
                  >{full ? 'See other times' : !user ? 'Book slots' : 'View & book'} <span>{'->'}</span></Link>
                </article>
                <footer className="pb-parking-card-footer" aria-label={`${parking.name} additional details`}>
                  <strong className="pb-parking-card-footer-title">About this location</strong>
                  <div className="pb-parking-card-footer-meta"><strong>{parkingTypeLabel(parking.parkingType)} parking</strong><span>{parking.vehicleTypes?.length ? parking.vehicleTypes.join(', ') : 'Vehicle details unavailable'}</span></div>
                  {parking.description && <p>{parking.description}</p>}
                  {parking.amenities?.length > 0 && <p><strong>Facilities:</strong> {parking.amenities.join(' · ')}</p>}
                </footer>
                </div>
              );
            })}
          </div>
        )}
        <footer className="parking-results-footer">
          <div>
            <strong>ParkBay live parking</strong>
            <p>Compare availability, hourly prices, and facilities, then open a location to check its slots and book.</p>
          </div>
          <a href="#search-availability">Update your search <span aria-hidden="true">→</span></a>
        </footer>
        <Pagination page={page} pages={result.pages} onChange={(next) => { setParams({ ...Object.fromEntries(params.entries()), page: String(next) }); window.scrollTo({ top: document.getElementById('results').offsetTop - 80, behavior: 'smooth' }); }} />
      </section>
    </main>
  );
}

export default Parkings;
