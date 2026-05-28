import { doc, getDoc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from './config.js';

const profileRef = (uid) => doc(db, 'users', uid, 'profile', 'me');

export async function getProfile(uid) {
  const snap = await getDoc(profileRef(uid));
  return snap.exists() ? snap.data() : {};
}

export function subscribeProfile(uid, callback) {
  return onSnapshot(profileRef(uid), snap => {
    callback(snap.exists() ? snap.data() : {});
  });
}

// Merge-write so we never blow away other fields. The callable functions
// also write to this doc (synthesizedIntelligence) and we don't want to
// race them.
export async function saveProfile(uid, patch) {
  await setDoc(profileRef(uid), {
    ...patch,
    updatedAt: serverTimestamp(),
  }, { merge: true });
}
