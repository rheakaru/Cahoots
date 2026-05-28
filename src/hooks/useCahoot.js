import { useState, useEffect } from 'react';
import { subscribeCahoot, subscribeUserCahoots } from '../firebase/firestore.js';

export function useCahoot(cahootId) {
  const [cahoot, setCahoot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!cahootId) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    const unsub = subscribeCahoot(
      cahootId,
      data => { setCahoot(data); setLoading(false); },
      err => { setError(err); setLoading(false); }
    );
    return unsub;
  }, [cahootId]);

  return { cahoot, loading, error };
}

export function useUserCahoots(userId) {
  const [cahoots, setCahoots] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;
    const unsub = subscribeUserCahoots(userId, data => {
      setCahoots(data);
      setLoading(false);
    });
    return unsub;
  }, [userId]);

  return { cahoots, loading };
}
