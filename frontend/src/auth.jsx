import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, clearToken, getToken, setToken } from './api.js';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export const NAV_ROLES = {
  dashboard: ['admin', 'operator', 'viewer'],
  attendance: ['admin', 'operator'],
  people: ['admin', 'operator'],
  groups: ['admin', 'operator'],
  records: ['admin', 'operator'],
  reports: ['admin', 'operator', 'viewer'],
  ai: ['admin', 'operator'],
  settings: ['admin', 'operator'],
};

export function AuthProvider({ children, enabled }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!enabled) return;
    if (!getToken()) { setLoading(false); return; }
    api.get('/auth/me')
      .then(setUser)
      .catch(() => clearToken())
      .finally(() => setLoading(false));
  }, [enabled]);

  useEffect(() => {
    const h = () => setUser(null);
    window.addEventListener('fa-unauthorized', h);
    return () => window.removeEventListener('fa-unauthorized', h);
  }, []);

  const login = useCallback(async (username, password) => {
    const res = await api.post('/auth/login', { username, password });
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    clearToken();
    setUser(null);
    window.location.hash = '#/login';
  }, []);

  return (
    <AuthCtx.Provider value={{ user, loading, login, logout, role: user ? user.role : null }}>
      {children}
    </AuthCtx.Provider>
  );
}
