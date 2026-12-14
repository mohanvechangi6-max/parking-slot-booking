import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { notificationService } from '../services/parkbayService';
import { socket } from '../services/socket';
import { useAuth } from './AuthContext';

const NotificationContext = createContext(null);
let toastId = 0;

export function NotificationProvider({ children }) {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [connected, setConnected] = useState(socket.connected);
  const timers = useRef(new Map());

  const dismissToast = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  }, []);

  // toast('Saved', 'success') | toast('Failed', 'error') | toast('Heads up', 'info')
  const toast = useCallback((message, tone = 'info', title = '') => {
    toastId += 1;
    const id = toastId;
    setToasts((current) => [...current.slice(-3), { id, message, tone, title }]);
    timers.current.set(id, setTimeout(() => dismissToast(id), tone === 'error' ? 7000 : 4500));
  }, [dismissToast]);

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const data = await notificationService.list({ limit: 20 });
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch {
      // The bell simply stays empty when notifications cannot be loaded.
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    refresh();
  }, [user, refresh]);

  useEffect(() => {
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onNotification = (notification) => {
      setNotifications((current) => [notification, ...current].slice(0, 30));
      setUnreadCount((count) => count + 1);
      toast(notification.message, notification.type.includes('fail') ? 'error' : 'info', notification.title);
    };
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('notification:new', onNotification);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('notification:new', onNotification);
    };
  }, [toast]);

  const markRead = useCallback(async (id) => {
    setNotifications((current) => current.map((n) => (n._id === id && !n.read ? { ...n, read: true } : n)));
    setUnreadCount((count) => Math.max(0, count - (notifications.find((n) => n._id === id && !n.read) ? 1 : 0)));
    try { await notificationService.markRead(id); } catch { refresh(); }
  }, [notifications, refresh]);

  const markAllRead = useCallback(async () => {
    setNotifications((current) => current.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
    try { await notificationService.markAllRead(); } catch { refresh(); }
  }, [refresh]);

  const value = useMemo(() => ({
    notifications, unreadCount, markRead, markAllRead, toast, toasts, dismissToast, connected,
  }), [notifications, unreadCount, markRead, markAllRead, toast, toasts, dismissToast, connected]);

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('useNotifications must be used inside a NotificationProvider.');
  return context;
}
