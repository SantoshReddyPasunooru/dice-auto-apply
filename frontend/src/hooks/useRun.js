import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useProfile } from '../context/ProfileContext';

export function useRun(feature) {
  const { email } = useProfile();
  const [running, setRunning] = useState(false);
  const [lines, setLines] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let ignore = false;
    api.get('/api/status')
      .then((status) => { if (!ignore) setRunning(Boolean(status.processes?.[feature])); })
      .catch(() => {});
    return () => { ignore = true; };
  }, [feature, email]);

  useEffect(() => {
    setLines([]);
    const source = new EventSource(api.streamUrl(feature));
    source.onmessage = (event) => {
      const entry = JSON.parse(event.data);
      if (entry.line === '__PROCESS_ENDED__') {
        setRunning(false);
        return;
      }
      if (entry.line.startsWith('▶ Started')) setRunning(true);
      if (entry.line.startsWith("Couldn't start Dice Apply")) setError(entry.line);
      setLines((current) => [...current, entry].slice(-500));
    };
    return () => source.close();
  }, [feature, email]);

  async function start(payload = {}) {
    setError('');
    try {
      await api.post(`/api/run/${feature}`, payload);
      setRunning(true);
    } catch (err) {
      setError(err.message);
    }
  }

  async function stop() {
    setError('');
    try {
      await api.post(`/api/stop/${feature}`);
    } catch (err) {
      setError(err.message);
    }
  }

  return { running, lines, error, start, stop };
}
