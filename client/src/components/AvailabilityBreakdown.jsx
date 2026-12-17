// Total / Available / Occupied / Reserved / Maintenance, e.g. 50 = 20 + 25 + 5 + 0.
const ITEMS = [
  { key: 'availableNow', label: 'Available', dot: 'bg-emerald-500', text: 'text-emerald-800', card: 'border-emerald-200 bg-emerald-50' },
  { key: 'occupiedNow', label: 'Occupied', dot: 'bg-rose-500', text: 'text-rose-800', card: 'border-rose-200 bg-rose-50' },
  { key: 'reservedNow', label: 'Reserved', dot: 'bg-amber-500', text: 'text-amber-800', card: 'border-amber-200 bg-amber-50' },
  { key: 'maintenanceSlots', label: 'Maintenance', dot: 'bg-slate-400', text: 'text-slate-600', card: 'border-slate-200 bg-slate-50' },
];

export default function AvailabilityBreakdown({ availability, compact = false, live = false }) {
  if (!availability) return null;
  const total = availability.totalSlots ?? 0;
  const available = availability.availableNow ?? 0;
  const full = total > 0 && available === 0;
  return (
    <div aria-live="polite">
      <div className={`grid gap-2 ${compact ? 'grid-cols-5' : 'grid-cols-2 sm:grid-cols-5'}`}>
        <div className={`rounded-lg border border-indigo-900 bg-indigo-950 text-white ${compact ? 'p-2' : 'p-3'}`}>
          <p className="text-xs uppercase tracking-wide opacity-80">Total</p>
          <strong className={compact ? 'text-lg' : 'text-2xl'}>{total}</strong>
        </div>
        {ITEMS.map((item) => (
          <div key={item.key} className={`rounded-lg border ${item.card} ${compact ? 'p-2' : 'p-3'}`}>
            <p className={`flex items-center gap-1.5 text-xs uppercase tracking-wide ${item.text}`}>
              <i className={`inline-block h-2 w-2 rounded-full ${item.dot}`} aria-hidden="true" />{item.label}
            </p>
            <strong className={compact ? 'text-lg' : 'text-2xl'}>{availability[item.key] ?? 0}</strong>
          </div>
        ))}
      </div>
      {!compact && (
        <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
          {total > 0 && ITEMS.map((item) => (
            <span key={item.key} className={item.dot} style={{ width: `${((availability[item.key] || 0) / total) * 100}%` }} />
          ))}
        </div>
      )}
      {(live || full) && (
        <p className="mt-2 text-xs text-slate-500">
          {full ? <strong className="text-rose-700">Full right now. </strong> : null}
          {live ? 'Updates live as vehicles book, enter and leave.' : null}
        </p>
      )}
    </div>
  );
}
