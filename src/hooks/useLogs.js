import { useState, useEffect } from 'react';
import { subscribeLogs } from '../firebase/firestore.js';

export function useLogs(cahootId) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!cahootId) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    const unsub = subscribeLogs(
      cahootId,
      data => { setLogs(data); setLoading(false); },
      err => { setError(err); setLoading(false); }
    );
    return unsub;
  }, [cahootId]);

  return { logs, loading, error };
}
