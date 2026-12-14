import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import authService from '../services/authService';
import { setUnauthorizedHandler, tokenStore } from '../services/api';
import { connectSocket, disconnectSocket } from '../services/socket';

const AuthContext = createContext(null);

export const homePathFor = (user) => {
  if (!user) return '/login';
  if (user.role === 'admin') return '/admin';
  if (user.role === 'owner') return '/owner';
  return '/dashboard';
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const startSession = useCallback((token, nextUser) => {
    tokenStore.set(token);
    connectSocket(token);
    setUser(nextUser);
  }, []);

  const clearSession = useCallback(() => {
    tokenStore.clear();
    connectSocket(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => { connectSocket(null); setUser(null); });
    const token = tokenStore.get();
    connectSocket(token);
    if (!token) {
      setLoading(false);
      return disconnectSocket;
    }
    authService.getMe()
      .then((response) => setUser(response.user))
      .catch(() => clearSession())
      .finally(() => setLoading(false));
    return disconnectSocket;
  }, [clearSession]);

  const login = useCallback(async (credentials) => {
    const response = await authService.login(credentials);
    startSession(response.token, response.user);
    return response.user;
  }, [startSession]);

  const verifyOtp = useCallback(async (payload) => {
    const response = await authService.verifyOtp(payload);
    startSession(response.token, response.user);
    return response.user;
  }, [startSession]);

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } catch {
      // The session is cleared locally even if the server is unreachable.
    }
    clearSession();
  }, [clearSession]);

  const value = useMemo(() => ({
    user,
    loading,
    login,
    verifyOtp,
    logout,
    setUser,
    replaceToken: (token) => { tokenStore.set(token); connectSocket(token); },
  }), [user, loading, login, verifyOtp, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside an AuthProvider.');
  return context;
}
