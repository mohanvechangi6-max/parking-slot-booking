import { useNotifications } from '../context/NotificationContext';

function Toasts() {
  const { toasts, dismissToast } = useNotifications();
  return (
    <div className="pb-toasts" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div className={`pb-toast pb-toast-${toast.tone}`} key={toast.id} role={toast.tone === 'error' ? 'alert' : 'status'}>
          <div>
            {toast.title && <strong>{toast.title}</strong>}
            <p>{toast.message}</p>
          </div>
          <button type="button" onClick={() => dismissToast(toast.id)} aria-label="Dismiss notification">×</button>
        </div>
      ))}
    </div>
  );
}

export default Toasts;
