import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';

const ProfileContext = createContext(null);
const SELECTED_KEY = 'selectedProfileEmail';

export function ProfileProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [profiles, setProfiles] = useState([]);
  const [selectedEmail, setSelectedEmail] = useState(() => localStorage.getItem(SELECTED_KEY) || '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  function applySession(session) {
    setUser(session.user);
    setProfile(session.profile);
    setProfiles(session.profiles || []);
  }

  async function refresh() {
    const token = api.getAuthToken();
    if (!token) {
      setUser(null);
      setProfile(null);
      setProfiles([]);
      return null;
    }
    const session = await api.get('/api/auth/me');
    applySession(session);
    return session;
  }

  useEffect(() => {
    refresh()
      .catch((err) => {
        api.setAuthToken('');
        setUser(null);
        setProfile(null);
        setProfiles([]);
        setError(err.message);
      })
      .finally(() => setLoading(false));
  }, []);

  async function login(email, password) {
    const session = await api.post('/api/auth/login', { email, password });
    api.setAuthToken(session.token);
    applySession(session);
    setError('');
    return session;
  }

  async function register(payload) {
    const session = await api.post('/api/auth/register', payload);
    api.setAuthToken(session.token);
    applySession({ ...session, profiles: session.profiles || [] });
    setError('');
    return session;
  }

  async function logout() {
    try {
      await api.post('/api/auth/logout', {});
    } finally {
      api.setAuthToken('');
      setUser(null);
      setProfile(null);
      setProfiles([]);
      setSelectedEmail('');
      localStorage.removeItem(SELECTED_KEY);
    }
  }

  function selectProfile(email) {
    const next = String(email || '').trim().toLowerCase();
    setSelectedEmail(next);
    if (next) localStorage.setItem(SELECTED_KEY, next);
    else localStorage.removeItem(SELECTED_KEY);
  }

  const isAdmin = user?.role === 'admin';
  const customers = useMemo(() => {
    const rows = isAdmin ? profiles : (profile ? [profile] : []);
    return rows.filter((person) => !isAdmin || person.email !== user?.email);
  }, [isAdmin, profiles, profile, user?.email]);

  useEffect(() => {
    if (!customers.length) {
      if (selectedEmail && isAdmin) {
        setSelectedEmail('');
        localStorage.removeItem(SELECTED_KEY);
      }
      return;
    }
    const match = customers.some((person) => person.email === selectedEmail);
    if (!match) {
      const fallback = customers[0]?.email || '';
      setSelectedEmail(fallback);
      if (fallback) localStorage.setItem(SELECTED_KEY, fallback);
      else localStorage.removeItem(SELECTED_KEY);
    }
  }, [customers, selectedEmail, isAdmin]);

  const selectedProfile = customers.find((person) => person.email === selectedEmail)
    || customers[0]
    || null;

  const value = useMemo(
    () => ({
      user,
      profile,
      profiles,
      customers,
      managedProfiles: customers,
      selectedProfile,
      selectProfile,
      email: user?.email || '',
      loading,
      error,
      refresh,
      login,
      register,
      logout,
      isAuthenticated: Boolean(user),
      isAdmin,
    }),
    [user, profile, profiles, customers, selectedProfile, loading, error, isAdmin],
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile() {
  const value = useContext(ProfileContext);
  if (!value) throw new Error('useProfile must be used inside ProfileProvider');
  return value;
}
