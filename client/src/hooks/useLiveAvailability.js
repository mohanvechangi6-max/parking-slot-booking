import { useEffect, useState } from 'react';
import { socket } from '../services/socket';

/**
 * Applies real-time "availability:update" events to a list of parkings that
 * each carry an `availability` object. Returns the live list.
 */
export function useLiveParkings(parkings) {
  const [live, setLive] = useState(parkings);
  useEffect(() => { setLive(parkings); }, [parkings]);
  useEffect(() => {
    const onUpdate = (update) => {
      setLive((current) => current.map((parking) => (parking._id === update.parkingId
        ? {
          ...parking,
          availability: {
            ...parking.availability,
            totalSlots: update.totalSlots,
            activeSlots: update.activeSlots,
            availableNow: update.availableNow,
            occupiedNow: update.occupiedNow,
            reservedNow: update.reservedNow,
            maintenanceSlots: update.maintenanceSlots,
          },
          liveUpdatedAt: update.updatedAt,
        }
        : parking)));
    };
    socket.on('availability:update', onUpdate);
    return () => socket.off('availability:update', onUpdate);
  }, []);
  return live;
}

/** Joins a parking's room and returns its live per-slot board. */
export function useLiveSlotBoard(parkingId, initialSlots, onChange) {
  const [slots, setSlots] = useState(initialSlots || []);
  useEffect(() => { setSlots(initialSlots || []); }, [initialSlots]);
  useEffect(() => {
    if (!parkingId) return undefined;
    const join = () => socket.emit('parking:watch', parkingId);
    join();
    socket.on('connect', join);
    const onSlots = (payload) => {
      if (payload.parkingId !== parkingId) return;
      setSlots(payload.slots);
      onChange?.(payload);
    };
    socket.on('parking:slots', onSlots);
    return () => {
      socket.emit('parking:unwatch', parkingId);
      socket.off('connect', join);
      socket.off('parking:slots', onSlots);
    };
  }, [parkingId, onChange]);
  return slots;
}

/** Live availability summary for one parking (Total / Available / Occupied / Reserved / Maintenance). */
export function useLiveParkingSummary(parkingId, initial) {
  const [summary, setSummary] = useState(initial || null);
  useEffect(() => { setSummary(initial || null); }, [initial]);
  useEffect(() => {
    if (!parkingId) return undefined;
    const onUpdate = (update) => {
      if (update.parkingId !== parkingId) return;
      setSummary((current) => ({ ...current, ...update }));
    };
    socket.on('availability:update', onUpdate);
    return () => socket.off('availability:update', onUpdate);
  }, [parkingId]);
  return summary;
}
