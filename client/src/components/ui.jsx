import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { statusLabel } from '../utils/format';

export function Spinner({ label = 'Loading…', inline = false }) {
  return (
    <div className={inline ? 'pb-spinner-inline' : 'pb-loading'} role="status" aria-live="polite">
      <span className="pb-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ title, text, action }) {
  return (
    <div className="pb-empty" role="status">
      <div className="pb-empty-mark" aria-hidden="true">P</div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Alert({ tone = 'error', children, onClose }) {
  if (!children) return null;
  return (
    <div className={`pb-alert pb-alert-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span>{children}</span>
      {onClose && <button type="button" onClick={onClose} aria-label="Dismiss message">×</button>}
    </div>
  );
}

export function StatusBadge({ status, children }) {
  return <span className={`pb-badge pb-badge-${status}`}>{children || statusLabel(status)}</span>;
}

export function LiveDot({ connected, label }) {
  return (
    <span className={`pb-live ${connected ? 'is-on' : ''}`} title={connected ? 'Receiving live updates' : 'Reconnecting to live updates'}>
      <i aria-hidden="true" />{label || (connected ? 'Live' : 'Reconnecting…')}
    </span>
  );
}

export function StatTile({ label, value, hint }) {
  return (
    <div className="pb-stat">
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </div>
  );
}

export function Pagination({ page, pages, onChange }) {
  if (!pages || pages <= 1) return null;
  return (
    <nav className="pb-pagination" aria-label="Pagination">
      <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}>← Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" disabled={page >= pages} onClick={() => onChange(page + 1)}>Next →</button>
    </nav>
  );
}

export function Stars({ value = 0, count }) {
  const rounded = Math.round(value);
  return (
    <span className="pb-stars" aria-label={count ? `Rated ${value} out of 5 from ${count} reviews` : 'No reviews yet'}>
      <span aria-hidden="true">{'★'.repeat(rounded)}{'☆'.repeat(5 - rounded)}</span>
      {count ? <small>{Number(value).toFixed(1)} ({count})</small> : <small>No reviews yet</small>}
    </span>
  );
}

export function Field({ label, error, hint, children }) {
  return (
    <label className={`pb-field ${error ? 'has-error' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && !error && <small>{hint}</small>}
      {error && <small className="pb-field-error" role="alert">{error}</small>}
    </label>
  );
}

/**
 * Promise-based confirmation dialog.
 * const [dialog, confirm] = useConfirm();
 * const { confirmed, reason } = await confirm({ title, message, confirmLabel, tone, askReason });
 */
export function useConfirm() {
  const [state, setState] = useState(null);
  const [reason, setReason] = useState('');
  const resolver = useRef(null);
  const titleId = useId();
  const confirmButton = useRef(null);

  const confirm = useCallback((options) => new Promise((resolve) => {
    resolver.current = resolve;
    setReason('');
    setState(options);
  }), []);

  const close = useCallback((confirmed) => {
    resolver.current?.({ confirmed, reason: reason.trim() });
    resolver.current = null;
    setState(null);
  }, [reason]);

  useEffect(() => {
    if (!state) return undefined;
    confirmButton.current?.focus();
    const onKey = (event) => { if (event.key === 'Escape') close(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, close]);

  const reasonMissing = state?.askReason && state?.reasonRequired && !reason.trim();
  const dialog = state ? (
    <div className="pb-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close(false); }}>
      <div className="pb-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{state.title}</h2>
        <p>{state.message}</p>
        {state.askReason && (
          <Field label={state.reasonLabel || 'Reason'}>
            <textarea rows={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={state.reasonPlaceholder || ''} />
          </Field>
        )}
        <div className="pb-modal-actions">
          <button type="button" className="pb-btn pb-btn-ghost" onClick={() => close(false)}>{state.cancelLabel || 'Keep it'}</button>
          <button
            type="button"
            ref={confirmButton}
            className={`pb-btn ${state.tone === 'danger' ? 'pb-btn-danger' : state.tone === 'success' ? 'pb-btn-success' : 'pb-btn-primary'}`}
            disabled={reasonMissing}
            onClick={() => close(true)}
          >
            {state.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return [dialog, confirm];
}

/**
 * Single-series bar chart for a daily time series (one hue, no legend,
 * hover/focus tooltip per bar, recessive baseline, table fallback for screen readers).
 */
export function BarChart({ data, valueKey, label, format = (v) => v }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...data.map((d) => d[valueKey]));
  const width = 640;
  const height = 180;
  const gap = 2;
  const barWidth = Math.max(2, width / data.length - gap);
  return (
    <figure className="pb-chart">
      <figcaption>{label}</figcaption>
      <div className="pb-chart-plot">
        <svg viewBox={`0 0 ${width} ${height + 20}`} role="img" aria-label={`${label} bar chart`} preserveAspectRatio="none">
          <line x1="0" x2={width} y1={height} y2={height} className="pb-chart-axis" />
          {data.map((d, index) => {
            const h = (d[valueKey] / max) * (height - 8);
            const x = index * (barWidth + gap);
            return (
              <g key={d.date}>
                <rect
                  x={x - gap / 2}
                  y={0}
                  width={barWidth + gap}
                  height={height}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${d.date}: ${format(d[valueKey])}`}
                  onMouseEnter={() => setHover(index)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(index)}
                  onBlur={() => setHover(null)}
                />
                {h > 0 && (
                  <path
                    className={`pb-chart-bar ${hover === index ? 'is-hover' : ''}`}
                    d={`M${x},${height} v${-Math.max(h - 4, 0)} q0,-4 4,-4 h${Math.max(barWidth - 8, 0)} q4,0 4,4 v${Math.max(h - 4, 0)} z`}
                    pointerEvents="none"
                  />
                )}
              </g>
            );
          })}
          <text x="0" y={height + 16} className="pb-chart-tick">{data[0]?.date.slice(5)}</text>
          <text x={width} y={height + 16} textAnchor="end" className="pb-chart-tick">{data.at(-1)?.date.slice(5)}</text>
        </svg>
        {hover !== null && data[hover] && (
          <div className="pb-chart-tooltip" style={{ left: `${((hover + 0.5) / data.length) * 100}%` }}>
            <strong>{format(data[hover][valueKey])}</strong>
            <span>{data[hover].date}</span>
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>{data.map((d) => <tr key={d.date}><th>{d.date}</th><td>{format(d[valueKey])}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
