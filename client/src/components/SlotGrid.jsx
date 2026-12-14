import { statusLabel } from '../utils/format';

const STYLE = {
  available: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  free: 'border-emerald-400 bg-emerald-50 text-emerald-900 hover:bg-emerald-100',
  occupied: 'border-rose-300 bg-rose-50 text-rose-900',
  reserved: 'border-amber-300 bg-amber-50 text-amber-900',
  held: 'border-amber-300 bg-amber-50 text-amber-900',
  maintenance: 'border-slate-300 bg-slate-100 text-slate-500 line-through',
  unavailable: 'border-slate-200 bg-slate-50 text-slate-400',
  selected: 'border-blue-800 bg-blue-800 text-white ring-2 ring-blue-300',
};

/**
 * mode="pick":   customer chooses one of `freeIds` (free for the chosen time window).
 * mode="manage": owner clicks any slot to act on it (onSelect gets the slot).
 */
export default function SlotGrid({ slots, mode = 'manage', freeIds, selectedId, onSelect }) {
  if (!slots?.length) return <p className="text-sm text-slate-500">No slots yet.</p>;
  return (
    <div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8" role={mode === 'pick' ? 'radiogroup' : 'list'} aria-label="Parking slots">
        {slots.map((slot) => {
          const id = String(slot.id);
          let tone;
          let disabled = false;
          let label;
          if (mode === 'pick') {
            const free = freeIds?.has(id);
            disabled = !free;
            tone = id === selectedId ? 'selected' : free ? 'free' : 'unavailable';
            label = free ? 'free for your time' : 'not available for your time';
          } else {
            tone = slot.status;
            label = statusLabel(slot.status);
          }
          return (
            <button
              key={id}
              type="button"
              role={mode === 'pick' ? 'radio' : 'listitem'}
              aria-checked={mode === 'pick' ? id === selectedId : undefined}
              disabled={disabled}
              title={`${slot.slotNumber} · ${slot.vehicleType} · ${label}`}
              onClick={() => onSelect?.(slot)}
              className={`rounded-lg border px-1 py-2 text-center text-sm font-semibold transition disabled:cursor-not-allowed ${STYLE[tone] || STYLE.available}`}
            >
              {slot.slotNumber}
              <span className="block text-[10px] font-normal opacity-80">{slot.vehicleType === 'Any' ? (mode === 'pick' ? '' : label) : slot.vehicleType}</span>
            </button>
          );
        })}
      </div>
      <ul className="mt-3 flex flex-wrap gap-3 text-xs text-slate-600">
        {(mode === 'pick'
          ? [['free', 'Free for your time'], ['selected', 'Your choice'], ['unavailable', 'Taken / not suitable']]
          : [['available', 'Available'], ['reserved', 'Reserved'], ['occupied', 'Occupied'], ['maintenance', 'Maintenance']]
        ).map(([tone, text]) => (
          <li key={tone} className="flex items-center gap-1.5"><i className={`inline-block h-3 w-3 rounded border ${STYLE[tone]}`} aria-hidden="true" />{text}</li>
        ))}
      </ul>
    </div>
  );
}
