import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useProfile } from '../context/ProfileContext';

const RUNNING_POLL_MS = 5000;
const IDLE_POLL_MS = 20000;

export function useDiceSession() {
  const { email } = useProfile();
  const [session, setSession] = useState(null);

  useEffect(() => {
    let ignore = false;
    let timer;
    async function load() {
      let next = null;
      try {
        next = await api.get('/api/dice/session');
      } catch {
        next = null;
      }
      if (ignore) return;
      if (next) setSession(next);
      timer = setTimeout(load, next?.running ? RUNNING_POLL_MS : IDLE_POLL_MS);
    }
    load();
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [email]);

  return session;
}
