import {
  collection, doc, addDoc, setDoc, updateDoc, deleteDoc,
  getDoc, getDocs, query, where, orderBy, onSnapshot,
  serverTimestamp, arrayUnion,
} from 'firebase/firestore';
import { db } from './config.js';

// ─── Invite codes ────────────────────────────────────────────────────────────

export function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

export async function getInvite(code) {
  const snap = await getDoc(doc(db, 'invites', code));
  return snap.exists() ? snap.data() : null;
}

// ─── Cahoots ─────────────────────────────────────────────────────────────────

// Solo cahoot: a goal you brainstorm with the AI agent alone (no partner).
// Stored as a `shared` cahoot with maxMembers=1 so all existing single-column
// rendering paths "just work" (the northstar lives at northstars.shared).
// No invite code is created since there's nothing to invite to.
export async function createSoloCahoot({ userId, userName, title, description }) {
  const cahootData = {
    type: 'shared',
    maxMembers: 1,
    members: [userId],
    memberDetails: { [userId]: { displayName: userName } },
    northstars: { shared: { title, description: description || '' } },
    createdAt: serverTimestamp(),
    createdBy: userId,
    name: title,
  };
  const ref = await addDoc(collection(db, 'cahoots'), cahootData);
  return { id: ref.id, ...cahootData };
}

export async function createCahoot({ type, northstars, createdBy, creatorName, maxMembers = 2 }) {
  const code = generateCode();
  const cahootData = {
    type,
    maxMembers,
    members: [createdBy],
    memberDetails: { [createdBy]: { displayName: creatorName } },
    northstars,
    inviteCode: code,
    inviteUsed: false,
    createdAt: serverTimestamp(),
    createdBy,
    name: '',
  };
  const ref = await addDoc(collection(db, 'cahoots'), cahootData);

  await setDoc(doc(db, 'invites', code), {
    cahootId: ref.id,
    type,
    northstars,
    creatorName,
    maxMembers,
    memberCount: 1,
    isFull: false,
    createdAt: serverTimestamp(),
  });

  return { id: ref.id, code, ...cahootData };
}

export async function joinCahoot(cahootId, userId, displayName, partnerNorthstar, inviteCode, currentMemberCount, maxMembers) {
  const newCount = (currentMemberCount ?? 1) + 1;
  const isFull = newCount >= (maxMembers ?? 2);

  const updates = {
    members: arrayUnion(userId),
    [`memberDetails.${userId}`]: { displayName },
    inviteUsed: isFull,
  };
  if (partnerNorthstar) {
    updates[`northstars.${userId}`] = partnerNorthstar;
  }
  await updateDoc(doc(db, 'cahoots', cahootId), updates);

  if (inviteCode) {
    await updateDoc(doc(db, 'invites', inviteCode), {
      memberCount: newCount,
      isFull,
    });
  }
}

export function subscribeCahoot(cahootId, callback, onError) {
  return onSnapshot(
    doc(db, 'cahoots', cahootId),
    snap => callback(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    err => { if (onError) onError(err); else console.error(err); }
  );
}

// Note: this only deletes the top-level cahoot doc. Sub-collections
// (milestones, logs, chat) are orphaned but become unreachable since the
// security rules check membership against the now-missing cahoot doc.
// A recursive cleanup would need a Cloud Function — skip for now.
export async function deleteCahoot(cahootId) {
  await deleteDoc(doc(db, 'cahoots', cahootId));
}

export async function setPublicEmbed(cahootId, enabled) {
  await updateDoc(doc(db, 'cahoots', cahootId), { publicEmbed: !!enabled });
}

export function subscribeUserCahoots(userId, callback) {
  const q = query(collection(db, 'cahoots'), where('members', 'array-contains', userId));
  return onSnapshot(q, snap => {
    callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  });
}

export async function updateNorthstar(cahootId, userId, northstar, isShared) {
  const key = isShared ? 'northstars.shared' : `northstars.${userId}`;
  await updateDoc(doc(db, 'cahoots', cahootId), { [key]: northstar });
}

// ─── Milestones ───────────────────────────────────────────────────────────────

export async function addMilestone(cahootId, { ownerId, title, description, deadline }) {
  // Get current count for order
  const snap = await getDocs(collection(db, 'cahoots', cahootId, 'milestones'));
  const order = snap.size;
  return addDoc(collection(db, 'cahoots', cahootId, 'milestones'), {
    ownerId, title,
    description: description || '',
    deadline: deadline || null,
    completed: false,
    completedAt: null,
    createdAt: serverTimestamp(),
    order,
  });
}

export async function completeMilestone(cahootId, milestoneId, completed) {
  await updateDoc(doc(db, 'cahoots', cahootId, 'milestones', milestoneId), {
    completed,
    completedAt: completed ? serverTimestamp() : null,
  });
}

// Goal-level "milestone": a synthetic milestone doc at the fixed id
// `__goal__` so the existing PlotPage / chat / attempts machinery can plot
// the cahoot's main goal directly, not just sub-waypoints. Hidden from the
// regular waypoint list via the `isGoal` flag.
// Firestore reserves any document id starting with `__`, so we use plain
// `goal`. Conflict risk is nil since real waypoints get auto-generated ids.
const GOAL_MILESTONE_ID = 'goal';
export { GOAL_MILESTONE_ID };

export async function ensureGoalMilestone(cahootId, ownerId, { title, description }) {
  const ref = doc(db, 'cahoots', cahootId, 'milestones', GOAL_MILESTONE_ID);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    // Refresh title/description in case the northstar changed.
    await updateDoc(ref, {
      title: title || snap.data().title || 'your goal',
      description: description || '',
    });
    return GOAL_MILESTONE_ID;
  }
  await setDoc(ref, {
    isGoal: true,
    ownerId,
    title: title || 'your goal',
    description: description || '',
    completed: false,
    completedAt: null,
    createdAt: serverTimestamp(),
    order: -1,
  });
  return GOAL_MILESTONE_ID;
}

export async function deleteMilestone(cahootId, milestoneId) {
  await deleteDoc(doc(db, 'cahoots', cahootId, 'milestones', milestoneId));
}

export function subscribeMilestones(cahootId, callback) {
  const q = query(
    collection(db, 'cahoots', cahootId, 'milestones'),
    orderBy('order', 'asc')
  );
  return onSnapshot(q, snap => {
    callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  });
}

// ─── Logs ────────────────────────────────────────────────────────────────────

export async function addLog(cahootId, { authorId, content, milestoneId }) {
  return addDoc(collection(db, 'cahoots', cahootId, 'logs'), {
    authorId, content,
    milestoneId: milestoneId || null,
    reactions: {},
    createdAt: serverTimestamp(),
  });
}

export async function setReaction(cahootId, logId, userId, emoji) {
  const ref = doc(db, 'cahoots', cahootId, 'logs', logId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const reactions = snap.data().reactions || {};
  if (reactions[userId] === emoji) {
    // Same emoji → remove reaction
    const updated = { ...reactions };
    delete updated[userId];
    await updateDoc(ref, { reactions: updated });
  } else {
    await updateDoc(ref, { [`reactions.${userId}`]: emoji });
  }
}

export function subscribeLogs(cahootId, callback, onError) {
  const q = query(
    collection(db, 'cahoots', cahootId, 'logs'),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    err => { if (onError) onError(err); else console.error(err); }
  );
}

// ─── Comments ────────────────────────────────────────────────────────────────

export async function addComment(cahootId, milestoneId, { authorId, content }) {
  return addDoc(
    collection(db, 'cahoots', cahootId, 'milestones', milestoneId, 'comments'),
    { authorId, content, createdAt: serverTimestamp() }
  );
}

export function subscribeComments(cahootId, milestoneId, callback) {
  const q = query(
    collection(db, 'cahoots', cahootId, 'milestones', milestoneId, 'comments'),
    orderBy('createdAt', 'asc')
  );
  return onSnapshot(q, snap => {
    callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  });
}
