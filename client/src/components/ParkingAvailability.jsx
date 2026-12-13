import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import slotService from '../services/slotService';
import { socket } from '../services/socket';

function ParkingAvailability() {
  const [locations, setLocations] = useState([]);
  const [selectedLocation, setSelectedLocation] = useState('');
  const [error, setError] = useState('');
  const liveUpdateVersion = useRef(0);

  useEffect(() => {
    let active = true;
    const requestVersion = liveUpdateVersion.current;
    slotService.getSlotStats()
      .then((data) => {
        if (active && requestVersion === liveUpdateVersion.current) {
          const nextLocations = data.locationStats || [];
          setLocations(nextLocations);
          setSelectedLocation((current) => current || nextLocations[0]?.location || '');
        }
      })
      .catch(() => {
        if (active) setError('Live location availability is unavailable.');
      });

    const handleAvailability = (update) => {
      liveUpdateVersion.current += 1;
      setLocations((current) => {
        const index = current.findIndex((location) => location.location === update.location);
        if (index === -1) return [...current, update];
        return current.map((location, locationIndex) => (
          locationIndex === index ? update : location
        ));
      });
      setSelectedLocation((current) => current || update.location);
      setError('');
    };

    socket.on('parking:availability', handleAvailability);
    return () => {
      active = false;
      socket.off('parking:availability', handleAvailability);
    };
  }, []);

  const selectedLocationData = locations.find((location) => location.location === selectedLocation);

  return (
    <section className="location-availability" aria-labelledby="location-availability-heading">
      <div className="location-availability-heading">
        <div>
          <span>LIVE CAPACITY</span>
          <h2 id="location-availability-heading">Parking by location</h2>
        </div>
        <span className="location-live-indicator"><i /> Live updates</span>
      </div>
      {error && <p className="location-availability-error" role="status">{error}</p>}
      {locations.length === 0 && !error ? (
        <p className="location-availability-empty">Loading parking locations...</p>
      ) : locations.length === 0 ? (
        <p className="location-availability-empty">No active parking locations yet.</p>
      ) : (
        <div className="location-availability-grid">
          {locations.map((item) => (
            <article className="location-availability-card" key={item.location}>
              <div className="location-availability-title">
                <h3>{item.location}</h3>
                <span>{item.totalSlots} total</span>
              </div>
              <div className="location-availability-counts">
                <div><strong>{item.availableSlots}</strong><span>Available</span></div>
                <div><strong>{item.reservedSlots || 0}</strong><span>Reserved</span></div>
                <div><strong>{item.occupiedSlots}</strong><span>Occupied</span></div>
                <div><strong>{item.maintenanceSlots || 0}</strong><span>Maintenance</span></div>
              </div>
              <div
                className="location-availability-bar"
                role="img"
                aria-label={`${item.availableSlots} available, ${item.reservedSlots || 0} reserved, ${item.occupiedSlots} occupied, ${item.maintenanceSlots || 0} under maintenance`}
              >
                <span style={{ width: `${item.totalSlots ? (item.availableSlots / item.totalSlots) * 100 : 0}%` }} />
                <i style={{ width: `${item.totalSlots ? (item.reservedSlots / item.totalSlots) * 100 : 0}%` }} />
                <b style={{ width: `${item.totalSlots ? (item.occupiedSlots / item.totalSlots) * 100 : 0}%` }} />
                <em style={{ width: `${item.totalSlots ? (item.maintenanceSlots / item.totalSlots) * 100 : 0}%` }} />
              </div>
              <p>Live status syncs across the map and dashboards.</p>
            </article>
          ))}
        </div>
      )}
      {selectedLocationData && (
        <section className="parking-layout" aria-labelledby="parking-layout-heading">
          <div className="parking-layout-header">
            <div>
              <span>LIVE BAY STATUS</span>
              <h3 id="parking-layout-heading">Visual parking layout</h3>
            </div>
            <label>
              Location
              <select value={selectedLocation} onChange={(event) => setSelectedLocation(event.target.value)}>
                {locations.map((item) => <option value={item.location} key={item.location}>{item.location}</option>)}
              </select>
            </label>
          </div>
          <div className="parking-layout-legend" aria-label="Parking slot status legend">
            {[
              ['available', 'Available'],
              ['occupied', 'Occupied'],
              ['reserved', 'Reserved'],
              ['maintenance', 'Maintenance'],
            ].map(([status, label]) => (
              <span key={status}><i className={`parking-status-dot is-${status}`} />{label}</span>
            ))}
          </div>
          {selectedLocationData.slots?.length ? (
            <div className="parking-layout-grid" role="list" aria-label={`${selectedLocation} parking bays`}>
              {selectedLocationData.slots.map((slot) => {
                const label = slot.status.charAt(0).toUpperCase() + slot.status.slice(1);
                const className = `parking-bay is-${slot.status}`;
                return slot.status === 'available' ? (
                  <Link
                    className={className}
                    to={`/slots/${slot.id}`}
                    role="listitem"
                    aria-label={`${slot.slotNumber}: ${label}. Select to book.`}
                    key={slot.id}
                  >
                    <span className="parking-bay-icon" aria-hidden="true">P</span>
                    <strong>{slot.slotNumber}</strong>
                    <small>{label}</small>
                  </Link>
                ) : (
                  <div
                    className={className}
                    role="listitem"
                    aria-label={`${slot.slotNumber}: ${label}`}
                    key={slot.id}
                  >
                    <span className="parking-bay-icon" aria-hidden="true">P</span>
                    <strong>{slot.slotNumber}</strong>
                    <small>{label}</small>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="parking-layout-empty">No bays are currently listed at this location.</p>
          )}
        </section>
      )}
    </section>
  );
}

export default ParkingAvailability;
