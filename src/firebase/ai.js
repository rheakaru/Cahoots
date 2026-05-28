// Thin wrapper around the `cahootsAI` Cloud Function callable.
// All Anthropic calls go through the backend so the API key never ships to the client.
import { getFunctions, httpsCallable } from 'firebase/functions';
import {
  collection, addDoc, query, orderBy, onSnapshot, serverTimestamp,
} from 'firebase/firestore';
import { db } from './config.js';

const functions = getFunctions(undefined, 'us-central1');
const cahootsAI = httpsCallable(functions, 'cahootsAI', { timeout: 120000 });

async function call(action, payload = {}) {
  const res = await cahootsAI({ action, ...payload });
  return res.data;
}

export const aiGenerateRoadmap  = (cahootId, milestoneId) => call('generateRoadmap', { cahootId, milestoneId });
export const aiReviseRoadmap    = (cahootId, milestoneId, nodeId, feedback, blocked) =>
  call('reviseRoadmap', { cahootId, milestoneId, nodeId, feedback, blocked });
export const aiEvolveRoadmap    = (cahootId, milestoneId) => call('evolveRoadmap', { cahootId, milestoneId });
export const aiSetNodeStatus    = (cahootId, milestoneId, nodeId, status) =>
  call('setNodeStatus', { cahootId, milestoneId, nodeId, status });
export const aiProjectNextMoves = (cahootId, milestoneId, nodeId) =>
  call('projectNextMoves', { cahootId, milestoneId, nodeId });
export const aiCommitNode       = (cahootId, milestoneId, node) =>
  call('commitNode', { cahootId, milestoneId, node });
export const aiAttachAttempt    = (cahootId, milestoneId, nodeId, dispatchId, dispatchContent) =>
  call('attachAttempt', { cahootId, milestoneId, nodeId, dispatchId, dispatchContent });
export const aiRunAgentTask     = (cahootId, milestoneId, nodeId, userBrief) =>
  call('runAgentTask', { cahootId, milestoneId, nodeId, userBrief });
export const aiPromoteToNodes   = (cahootId, milestoneId, parentNodeId, content) =>
  call('promoteToNodes', { cahootId, milestoneId, parentNodeId, content });
export const aiBrainstormFromNode = (cahootId, milestoneId, nodeId) =>
  call('brainstormFromNode', { cahootId, milestoneId, nodeId });
export const aiAcceptBrainstormSuggestion = (cahootId, milestoneId, chatMsgId, suggestionId) =>
  call('acceptBrainstormSuggestion', { cahootId, milestoneId, chatMsgId, suggestionId });
export const aiSetNodeFlag      = (cahootId, milestoneId, nodeId, flag, value) =>
  call('setNodeFlag', { cahootId, milestoneId, nodeId, flag, value });
export const aiChat             = (cahootId, milestoneId, history, message) =>
  call('chat', { cahootId, milestoneId, history, message });
export const aiSynthesizeProfile = () => call('synthesizeProfile');

// ─── Persisted chat thread (per waypoint) ──────────────────────────────────

const chatColl = (cahootId, milestoneId) =>
  collection(db, 'cahoots', cahootId, 'milestones', milestoneId, 'chat');

export async function appendChatMessage(cahootId, milestoneId, { role, content, authorId }) {
  return addDoc(chatColl(cahootId, milestoneId), {
    role, content, authorId,
    createdAt: serverTimestamp(),
  });
}

export function subscribeChat(cahootId, milestoneId, callback) {
  const q = query(chatColl(cahootId, milestoneId), orderBy('createdAt', 'asc'));
  return onSnapshot(q, snap => {
    callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  });
}
