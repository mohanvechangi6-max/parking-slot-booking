import { useEffect, useMemo, useState } from 'react';
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet';
import slotService from '../services/slotService';
import 'leaflet/dist/leaflet.css';

const fallbackCenter = [20.5937, 78.9629];

const getLocalDate = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getTomorrow = () => {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return getLocalDate(tomorrow);
};

const getDateLimit = () => {
  const latestDate = new Date();
  latestDate.setDate(latestDate.getDate() + 30);
  return getLocalDate(latestDate);
};

const formatHour = (hour) => new Date(2024, 0, 1, hour).toLocaleTimeString([], {
  hour: 'numeric',
  hour12: true,
});

const getDemandColor = (demandLevel) => {
  if (demandLevel === 'high') return '#ef4444';
  if (demandLevel === 'moderate') return '#f59e0b';
  if (demandLevel === 'unknown') return '#94a3b8';
  return '#22c55e';
};

function HeatmapBounds({ locations }) {
  const map = useMap();

  useEffect(() => {
    if (locations.length === 1) {
      map.flyTo([locations[0].latitude, locations[0].longitude], 13);
    } else if (locations.length > 1) {
      map.fitBounds(locations.map((location) => [location.latitude, location.longitude]), {
        padding: [24, 24],
        maxZoom: 12,
      });
    }
  }, [locations, map]);

  return null;
}

function DemandForecast() {
  const [locations, setLocations] = useState([]);
  const [selectedLocation, setSelectedLocation] = useState('');
  const [forecastDate, setForecastDate] = useState(getTomorrow);
  const [heatmapHour, setHeatmapHour] = useState('17');
  const [forecast, setForecast] = useState(null);
  const [heatmap, setHeatmap] = useState([]);
  const [loadingLocations, setLoadingLocations] = useState(true);
  const [loadingForecast, setLoadingForecast] = useState(false);
  const [loadingHeatmap, setLoadingHeatmap] = useState(false);
  const [error, setError] = useState('');
  const [heatmapError, setHeatmapError] = useState('');

  useEffect(() => {
    let active = true;

    const loadLocations = async () => {
      try {
        const firstPage = await slotService.getSlots({ isActive: true, page: 1, limit: 100 });
        const otherPages = firstPage.pages > 1
          ? await Promise.all(Array.from(
            { length: firstPage.pages - 1 },
            (_, index) => slotService.getSlots({ isActive: true, page: index + 2, limit: 100 }),
          ))
          : [];
        const allSlots = [...(firstPage.slots || []), ...otherPages.flatMap((page) => page.slots || [])];
        const uniqueLocations = [...new Set(allSlots.map((slot) => slot.location).filter(Boolean))]
          .sort((first, second) => first.localeCompare(second));

        if (active) {
          setLocations(uniqueLocations);
          setSelectedLocation((current) => current || uniqueLocations[0] || '');
          setError(uniqueLocations.length ? '' : 'No active parking locations are available to forecast.');
        }
      } catch (requestError) {
        if (active) {
          setError(requestError.response?.data?.message || 'Unable to load parking locations.');
        }
      } finally {
        if (active) setLoadingLocations(false);
      }
    };

    loadLocations();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedLocation || !forecastDate) {
      setForecast(null);
      return undefined;
    }
    let active = true;
    setLoadingForecast(true);

    slotService.getAvailabilityForecast(selectedLocation, forecastDate)
      .then((data) => {
        if (active) {
          setForecast(data);
          setError('');
        }
      })
      .catch((requestError) => {
        if (active) {
          setForecast(null);
          setError(requestError.response?.data?.message || 'Unable to load the parking forecast.');
        }
      })
      .finally(() => {
        if (active) setLoadingForecast(false);
      });

    return () => {
      active = false;
    };
  }, [forecastDate, selectedLocation]);

  useEffect(() => {
    if (!forecastDate) return undefined;
    let active = true;
    setLoadingHeatmap(true);

    slotService.getDemandHeatmap(forecastDate, Number(heatmapHour))
      .then((data) => {
        if (active) {
          setHeatmap(data.locations || []);
          setHeatmapError('');
        }
      })
      .catch((requestError) => {
        if (active) {
          setHeatmap([]);
          setHeatmapError(requestError.response?.data?.message || 'Unable to load the demand heatmap.');
        }
      })
      .finally(() => {
        if (active) setLoadingHeatmap(false);
      });

    return () => {
      active = false;
    };
  }, [forecastDate, heatmapHour]);

  const mapCenter = useMemo(() => (
    heatmap.length
      ? [heatmap[0].latitude, heatmap[0].longitude]
      : fallbackCenter
  ), [heatmap]);
  const minDate = getLocalDate(new Date());
  const maxDate = getDateLimit();
  const bestTime = forecast?.bestTime;

  return (
    <section className="demand-forecast" aria-labelledby="demand-forecast-heading">
      <div className="demand-forecast-heading">
        <div>
          <span>PLAN AHEAD</span>
          <h2 id="demand-forecast-heading">Parking availability forecast</h2>
          <p>Historical booking-pattern estimates—not a guarantee of future availability.</p>
        </div>
        <label>
          Forecast date
          <input
            type="date"
            min={minDate}
            max={maxDate}
            value={forecastDate}
            onChange={(event) => setForecastDate(event.target.value)}
          />
        </label>
      </div>

      <div className="demand-forecast-controls">
        <label>
          Parking location
          <select
            value={selectedLocation}
            onChange={(event) => setSelectedLocation(event.target.value)}
            disabled={loadingLocations || locations.length === 0}
          >
            {locations.map((location) => <option value={location} key={location}>{location}</option>)}
          </select>
        </label>
        {bestTime && (
          <div className="forecast-best-time" role="status">
            <span>BEST PREDICTED TIME</span>
            <strong>{formatHour(bestTime.hour)}</strong>
            <small>{bestTime.predictedAvailableSlots} of {forecast.totalSlots} spots predicted available</small>
          </div>
        )}
      </div>

      {loadingLocations && <p className="forecast-message">Loading locations…</p>}
      {error && <p className="forecast-message is-error" role="alert">{error}</p>}
      {loadingForecast && <p className="forecast-message">Calculating the hourly estimate…</p>}
      {forecast && !loadingForecast && !bestTime && (
        <p className="forecast-message">There is not enough booking history for a reliable best-time suggestion yet.</p>
      )}
      {forecast && !loadingForecast && (
        <>
          <div className="forecast-chart-header">
            <strong>{forecast.location} · {forecast.totalSlots} active spots</strong>
            <span>{forecast.historicalBookings} historical bookings · {forecast.historyWeeks} weeks scanned</span>
          </div>
          <div className="forecast-chart" role="list" aria-label="Predicted available parking spots by hour">
            {forecast.hourlyForecast.map((item) => {
              const availabilityPercent = forecast.totalSlots
                ? (item.predictedAvailableSlots / forecast.totalSlots) * 100
                : 0;
              return (
                <div
                  className={`forecast-hour demand-${item.demandLevel}`}
                  key={item.hour}
                  role="listitem"
                  title={`${formatHour(item.hour)}: ${item.predictedAvailableSlots} available; ${item.demandLevel} demand; ${item.confidence} confidence`}
                  aria-label={`${formatHour(item.hour)}: ${item.predictedAvailableSlots} of ${forecast.totalSlots} predicted available, ${item.demandLevel} demand, ${item.confidence} confidence`}
                >
                  <div className="forecast-bar-track">
                    <span style={{ height: `${availabilityPercent}%` }} />
                  </div>
                  {item.hour % 4 === 0 && <small>{formatHour(item.hour)}</small>}
                </div>
              );
            })}
          </div>
          <div className="forecast-legend">
            <span><i className="demand-low" /> More availability</span>
            <span><i className="demand-moderate" /> Moderate demand</span>
            <span><i className="demand-high" /> Busy</span>
            <span><i className="demand-unknown" /> Not enough history</span>
            <span>Confidence is based on observed booking history.</span>
          </div>
        </>
      )}

      <div className="demand-heatmap-heading">
        <div>
          <span>LOCATION DEMAND</span>
          <h3>Parking demand heatmap</h3>
        </div>
        <label>
          Hour
          <select value={heatmapHour} onChange={(event) => setHeatmapHour(event.target.value)}>
            {Array.from({ length: 24 }, (_, hour) => (
              <option value={hour} key={hour}>{formatHour(hour)}</option>
            ))}
          </select>
        </label>
      </div>
      {heatmapError && <p className="forecast-message is-error" role="alert">{heatmapError}</p>}
      {loadingHeatmap && <p className="forecast-message">Updating demand heatmap…</p>}
      {!loadingHeatmap && heatmap.length > 0 && (
        <div className="demand-heatmap-map" aria-label="Forecast demand by parking location">
          <MapContainer center={mapCenter} zoom={5} scrollWheelZoom={false}>
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <HeatmapBounds locations={heatmap} />
            {heatmap.map((location) => (
              <CircleMarker
                key={location.location}
                center={[location.latitude, location.longitude]}
                radius={Math.min(24, 10 + Math.sqrt(location.totalSlots))}
                pathOptions={{
                  color: getDemandColor(location.demandLevel),
                  fillColor: getDemandColor(location.demandLevel),
                  fillOpacity: 0.52,
                  weight: 2,
                }}
              >
                <Popup>
                  <strong>{location.location}</strong><br />
                  {location.predictedAvailableSlots} of {location.totalSlots} predicted available<br />
                  {location.demandLevel} demand · {location.confidence} confidence
                </Popup>
              </CircleMarker>
            ))}
          </MapContainer>
        </div>
      )}
      {!loadingHeatmap && !heatmapError && heatmap.length === 0 && (
        <p className="forecast-message">Add map coordinates to active parking slots to display the demand heatmap.</p>
      )}
      <div className="heatmap-legend">
        <span><i className="demand-low" /> Low</span>
        <span><i className="demand-moderate" /> Moderate</span>
        <span><i className="demand-high" /> High demand</span>
        <span><i className="demand-unknown" /> Not enough history</span>
      </div>
    </section>
  );
}

export default DemandForecast;
