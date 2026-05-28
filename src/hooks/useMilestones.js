import { useState, useEffect } from 'react';
import { subscribeMilestones } from '../firebase/firestore.js';

export function useMilestones(cahootId) {
  const [milestones, setMilestones] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!cahootId) return;
    const unsub = subscribeMilestones(cahootId, data => {
      setMilestones(data);
      setLoading(false);
    });
    return unsub;
  }, [cahootId]);

  return { milestones, loading };
}
