import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ReactFlow, Background, Controls, MiniMap,
  useNodesState, useEdgesState,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useAuth } from '../../hooks/useAuth.jsx';
import { useCahoot } from '../../hooks/useCahoot.js';
import { useMilestones } from '../../hooks/useMilestones.js';
import { useLogs } from '../../hooks/useLogs.js';
import {
  aiGenerateRoadmap, aiReviseRoadmap, aiEvolveRoadmap, aiSetNodeStatus,
  aiProjectNextMoves, aiCommitNode, aiAttachAttempt,
  aiRunAgentTask, aiPromoteToNodes,
  aiBrainstormFromNode, aiAcceptBrainstormSuggestion, aiSetNodeFlag,
  aiChat,
  appendChatMessage, subscribeChat,
} from '../../firebase/ai.js';
import { addLog } from '../../firebase/firestore.js';
import { subscribeProfile } from '../../firebase/profile.js';
import Modal from '../shared/Modal.jsx';

const STATUS_NEXT = { pending: 'active', active: 'done', done: 'pending' };
const STATUS_COLOR = {
  done:    { bg: 'rgba(120, 200, 150, 0.25)', border: 'rgba(120, 200, 150, 0.7)', dot: '#78c896' },
  active:  { bg: 'rgba(168, 124, 224, 0.30)', border: 'var(--accent)',             dot: 'var(--accent)' },
  pending: null, // fall through to kind colors
};

function timeAgo(ts) {
  if (!ts) return '';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  const ms = Date.now() - d.getTime();
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const dy = Math.floor(h / 24);
  return `${dy}d ago`;
}

// ─── Layout: simple horizontal tree ────────────────────────────────────────

// Layout returns a Map<nodeId, {x,y}>. Root nodes (parentId === null or 'goal')
// expand to the right. Children stack vertically packed by leaf count. Among
// siblings, pruned subtrees are pushed to the bottom so the active map stays
// at the top.
function layoutTree(nodes) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const children = new Map();
  for (const n of nodes) {
    const p = n.parentId || '__root__';
    if (!children.has(p)) children.set(p, []);
    children.get(p).push(n);
  }
  // Sort children: non-pruned first (in order), then pruned (in order).
  for (const [k, list] of children.entries()) {
    list.sort((a, b) => Number(!!a.pruned) - Number(!!b.pruned));
  }
  const roots = children.get('__root__') || [];

  const positions = new Map();
  // X_STEP must be > widest node (240) + horizontal breathing room.
  // Y_STEP must be > tallest leaf node — labels can wrap to 2-3 lines so leave
  // headroom. Each leaf in a sub-tree consumes one Y slot, so nodes never
  // overlap as long as Y_STEP exceeds actual node height.
  const X_STEP = 270;
  const Y_STEP = 80;

  function place(id, depth, yStart) {
    const ch = children.get(id) || [];
    if (!ch.length) {
      positions.set(id, { x: depth * X_STEP, y: yStart * Y_STEP });
      return 1;
    }
    let used = 0;
    for (const c of ch) {
      used += place(c.id, depth + 1, yStart + used);
    }
    const myY = yStart + (used - 1) / 2;
    positions.set(id, { x: depth * X_STEP, y: myY * Y_STEP });
    return Math.max(used, 1);
  }

  let cursor = 0;
  for (const r of roots) {
    cursor += place(r.id, 0, cursor);
  }
  return positions;
}

// Compose nodes for ReactFlow:
//   - Inserts a synthetic "goal" root node holding the waypoint title.
//   - Renders each node as label-only; details live in a floating card.
//   - Honors `customPositions` (a map from node id → {x,y}) so manual drags
//     are preserved across re-renders. Nodes without a custom position get
//     the auto-layout position.
function toReactFlow({ nodes, selectedId, goalLabel, customPositions, ghostNodes = [] }) {
  // Promote top-level paths so the synthetic 'goal' is their parent.
  const withRoot = nodes.map(n => n.parentId == null ? { ...n, parentId: 'goal' } : n);
  const goalNode = {
    id: 'goal',
    parentId: null,
    label: goalLabel,
    summary: '',
    kind: 'goal',
  };
  // Tag ghost nodes with _ghost flag so rendering can style them differently.
  const ghosts = ghostNodes.map(g => ({ ...g, _ghost: true, status: 'pending' }));
  const all = [goalNode, ...withRoot, ...ghosts];

  // Compute derived flags: nodes whose ancestor chain includes a pruned node
  // are treated as pruned themselves; nodes on the chain from goal to any
  // accepted node get _onAcceptedPath so we can highlight the route.
  const nodeById = new Map(all.map(n => [n.id, n]));
  function isAncestorPruned(id) {
    let cur = nodeById.get(id);
    while (cur) {
      if (cur.pruned) return true;
      cur = cur.parentId ? nodeById.get(cur.parentId) : null;
    }
    return false;
  }
  const acceptedChain = new Set();
  for (const n of all) {
    if (!n.accepted) continue;
    let cur = n;
    while (cur) {
      acceptedChain.add(cur.id);
      cur = cur.parentId ? nodeById.get(cur.parentId) : null;
    }
  }
  const decorated = all.map(n => ({
    ...n,
    _effectivelyPruned: isAncestorPruned(n.id),
    _onAcceptedPath: acceptedChain.has(n.id),
  }));

  const layoutPos = layoutTree(decorated);

  const rfNodes = decorated.map(n => {
    const isSelected = n.id === selectedId;
    const isGoal = n.kind === 'goal';
    const colorByKind = {
      goal:   { bg: 'var(--bg)',                  border: 'var(--accent)' },
      path:   { bg: 'rgba(168, 124, 224, 0.18)',  border: 'var(--accent)' },
      sub:    { bg: 'var(--bg-2)',                border: 'var(--divider-2)' },
      action: { bg: 'rgba(120, 200, 150, 0.12)',  border: 'rgba(120, 200, 150, 0.55)' },
    }[n.kind] || { bg: 'var(--bg-2)', border: 'var(--divider-2)' };
    const status = n.status || 'pending';
    const statusColor = !isGoal ? STATUS_COLOR[status] : null;
    const bg = statusColor?.bg || colorByKind.bg;
    const border = statusColor?.border || colorByKind.border;

    const position = customPositions.get(n.id) || layoutPos.get(n.id) || { x: 0, y: 0 };

    return {
      id: n.id,
      position,
      data: { label: (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 6,
          fontSize: isGoal ? 13 : 11,
          color: n.blocked ? '#E06B7A' : 'var(--text)',
          fontWeight: isGoal ? 600 : 500,
          fontFamily: isGoal ? 'var(--font-serif)' : 'var(--font-mono)',
          fontStyle: isGoal ? 'italic' : 'normal',
          lineHeight: 1.3,
          textDecoration: status === 'done' && !isGoal ? 'line-through' : (n.blocked ? 'line-through' : 'none'),
          textAlign: 'left',
        }}>
          {!isGoal && status !== 'pending' && (
            <span style={{
              width: 7, height: 7, borderRadius: '50%',
              background: statusColor?.dot || 'transparent',
              flexShrink: 0,
            }} />
          )}
          {isGoal && '🎯 '}
          {n.blocked && '⚠ '}
          {n.label}
        </div>
      ) },
      style: {
        background: n._ghost ? 'transparent' : bg,
        border: `${isGoal ? 2 : (n._onAcceptedPath ? 2 : 1)}${n._ghost ? 'px dashed' : 'px solid'} ${
          isSelected ? 'var(--accent)'
          : n._ghost ? 'var(--accent-glow)'
          : n._onAcceptedPath ? '#78c896'
          : border
        }`,
        borderRadius: isGoal ? 24 : 4,
        padding: isGoal ? '10px 18px' : '8px 12px',
        width: isGoal ? 240 : 200,
        boxShadow: isSelected
          ? '0 0 0 2px var(--accent-glow)'
          : n._onAcceptedPath ? '0 0 0 1px rgba(120, 200, 150, 0.35)'
          : 'none',
        color: 'var(--text)',
        opacity: n._effectivelyPruned
          ? 0.25
          : n._ghost ? 0.65
          : (!isGoal && status === 'done' ? 0.6 : 1),
        filter: n._effectivelyPruned ? 'grayscale(0.8)' : undefined,
        cursor: 'pointer',
        fontStyle: n._ghost ? 'italic' : undefined,
      },
      sourcePosition: 'right',
      targetPosition: 'left',
      // The synthetic goal node should not be draggable away.
      draggable: !isGoal,
      selectable: !isGoal,
    };
  });
  const rfEdges = decorated
    .filter(n => n.parentId)
    .map(n => ({
      id: `e-${n.parentId}-${n.id}`,
      source: n.parentId,
      target: n.id,
      type: 'smoothstep',
      style: {
        stroke: n._onAcceptedPath ? '#78c896'
          : n._ghost ? 'var(--accent)'
          : 'var(--divider-2)',
        strokeWidth: n._onAcceptedPath ? 2 : 1,
        strokeDasharray: n._ghost ? '4 4' : undefined,
        opacity: n._effectivelyPruned ? 0.2 : (n._ghost ? 0.6 : 1),
      },
      animated: false,
    }));
  return { rfNodes, rfEdges };
}

// ─── Chat panel ─────────────────────────────────────────────────────────────

function ChatPanel({ cahootId, milestoneId, currentUserId, onCollapse }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [promotingId, setPromotingId] = useState(null);
  const [acceptingSuggestion, setAcceptingSuggestion] = useState(null); // `${msgId}:${sugId}`
  const scrollRef = React.useRef(null);

  async function acceptSuggestion(msg, sug) {
    const key = `${msg.id}:${sug.id}`;
    setAcceptingSuggestion(key);
    try {
      await aiAcceptBrainstormSuggestion(cahootId, milestoneId, msg.id, sug.id);
    } catch (e) {
      alert(`couldn't add: ${e.message}`);
    } finally {
      setAcceptingSuggestion(null);
    }
  }

  useEffect(() => {
    return subscribeChat(cahootId, milestoneId, setMessages);
  }, [cahootId, milestoneId]);

  // Auto-scroll to the latest message — important for agent task results
  // that drop in asynchronously.
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  async function promoteMessageToNodes(msg) {
    if (!msg.linkedNodeId) return;
    setPromotingId(msg.id);
    try {
      const { nodes } = await aiPromoteToNodes(cahootId, milestoneId, msg.linkedNodeId, msg.content);
      // Commit each suggested node sequentially.
      for (const n of nodes) {
        await aiCommitNode(cahootId, milestoneId, {
          parentId: msg.linkedNodeId,
          label: n.label,
          summary: n.summary,
          kind: n.kind || 'action',
        });
      }
    } catch (e) {
      alert(`couldn't promote: ${e.message}`);
    } finally {
      setPromotingId(null);
    }
  }

  async function send() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setDraft('');
    try {
      await appendChatMessage(cahootId, milestoneId, {
        role: 'user', content: text, authorId: currentUserId,
      });
      const history = messages.map(m => ({ role: m.role, content: m.content }));
      // The function writes the assistant reply to Firestore (admin SDK).
      // Our subscription will surface it; we don't write it from the client.
      await aiChat(cahootId, milestoneId, history, text);
    } catch (e) {
      alert(`chat failed: ${e.message}`);
    } finally {
      setSending(false);
    }
  }

  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      height: '100%', minHeight: 0, overflow: 'hidden',
      borderLeft: '1px solid var(--divider)',
      background: 'var(--bg)',
    }}>
      <div style={{
        padding: '14px 16px', borderBottom: '1px solid var(--divider)',
        fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase',
        color: 'var(--accent)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
      }}>
        <span>scheme with the agent</span>
        {onCollapse && (
          <button
            onClick={onCollapse}
            title="hide chat — click the tab on the right to bring it back"
            style={{ color: 'var(--text-muted)', fontSize: 14, padding: '0 4px', lineHeight: 1 }}
          >→</button>
        )}
      </div>
      <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
        {messages.length === 0 && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
            ask anything. tell me what's getting in the way. or just — what should i be doing this week.
          </div>
        )}
        {messages.map(m => {
          const isAgentTask = m.kind === 'agent_task';
          const isBrainstorm = m.kind === 'brainstorm';
          return (
            <div key={m.id} style={{ marginBottom: 18 }}>
              <div style={{
                fontSize: 10,
                color: m.role === 'user' ? 'var(--text-muted)' : 'var(--accent)',
                marginBottom: 4, letterSpacing: '0.08em', textTransform: 'uppercase',
                display: 'flex', alignItems: 'center', gap: 6,
              }}>
                {m.role === 'user' ? 'you' : (isAgentTask ? '✦ agent task' : isBrainstorm ? '⚡ brainstorm' : 'cahoots agent')}
                {(isAgentTask || isBrainstorm) && m.linkedNodeLabel && (
                  <span style={{ color: 'var(--text-muted)', textTransform: 'none', letterSpacing: 0, fontStyle: 'italic' }}>
                    · {m.linkedNodeLabel}
                  </span>
                )}
              </div>
              <div style={{
                fontSize: 13, color: 'var(--text-dim)', whiteSpace: 'pre-wrap', lineHeight: 1.55,
                ...(isAgentTask ? {
                  padding: 10,
                  background: 'rgba(168, 124, 224, 0.06)',
                  border: '1px solid var(--divider-2)',
                  borderRadius: 'var(--radius)',
                } : {}),
              }}>
                {m.content}
              </div>
              {isAgentTask && m.linkedNodeId && (
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => promoteMessageToNodes(m)}
                    disabled={promotingId === m.id}
                    style={{ color: 'var(--accent)', fontSize: 10 }}
                  >
                    {promotingId === m.id ? 'adding…' : '+ turn into action nodes'}
                  </button>
                </div>
              )}
              {isBrainstorm && Array.isArray(m.suggestions) && (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {m.suggestions.map(sug => {
                    const key = `${m.id}:${sug.id}`;
                    return (
                      <div key={sug.id} style={{
                        padding: 10,
                        background: sug.accepted ? 'rgba(120, 200, 150, 0.06)' : 'var(--bg-2)',
                        border: `1px solid ${sug.accepted ? 'rgba(120, 200, 150, 0.3)' : 'var(--divider-2)'}`,
                        borderRadius: 'var(--radius)',
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 12, color: 'var(--text)', fontWeight: 500, marginBottom: 3 }}>
                              {sug.label}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5 }}>
                              {sug.summary}
                            </div>
                          </div>
                          {sug.accepted ? (
                            <span style={{ fontSize: 10, color: '#78c896', fontStyle: 'italic', whiteSpace: 'nowrap' }}>
                              ✓ added
                            </span>
                          ) : (
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => acceptSuggestion(m, sug)}
                              disabled={acceptingSuggestion === key}
                              style={{ fontSize: 10, flexShrink: 0 }}
                            >
                              {acceptingSuggestion === key ? '…' : '+ add'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {sending && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>thinking…</div>}
      </div>
      <div style={{ padding: 12, borderTop: '1px solid var(--divider)', display: 'flex', gap: 8 }}>
        <textarea
          className="form-input"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
          }}
          placeholder="message…  (cmd+enter)"
          rows={2}
          style={{ flex: 1, resize: 'none', fontSize: 12, fontFamily: 'var(--font-mono)' }}
        />
        <button className="btn btn-primary btn-sm" onClick={send} disabled={!draft.trim() || sending}>
          send
        </button>
      </div>
    </div>
  );
}

// ─── Main page ──────────────────────────────────────────────────────────────

export default function PlotPage() {
  const { id, waypointId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { cahoot } = useCahoot(id);
  const { milestones } = useMilestones(id);
  const { logs } = useLogs(id);
  const milestone = milestones.find(m => m.id === waypointId);

  const [generating, setGenerating] = useState(false);
  const [evolving, setEvolving] = useState(false);
  const [revising, setRevising] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackBlocker, setFeedbackBlocker] = useState(false);
  const [confirmReplotOpen, setConfirmReplotOpen] = useState(false);
  // ghosts keyed by parent node id, persisted only for the page session
  const [ghostsByParent, setGhostsByParent] = useState({});
  const [projecting, setProjecting] = useState(false);
  const [committingId, setCommittingId] = useState(null);
  const [triedModalOpen, setTriedModalOpen] = useState(false);
  const [attachingAttempt, setAttachingAttempt] = useState(false);
  const [runningAgentTask, setRunningAgentTask] = useState(false);
  const [profile, setProfile] = useState(null);
  // These two used to live further down the file but must be declared
  // unconditionally before any early `return` to satisfy the rules of hooks.
  const [brainstorming, setBrainstorming] = useState(false);
  const [flagBusy, setFlagBusy] = useState(false);
  const [chatOpen, setChatOpen] = useState(() => {
    try { return localStorage.getItem('plot_chat_open') !== '0'; } catch { return true; }
  });
  function toggleChat() {
    setChatOpen(prev => {
      const next = !prev;
      try { localStorage.setItem('plot_chat_open', next ? '1' : '0'); } catch {}
      return next;
    });
  }

  useEffect(() => {
    if (!user) return;
    return subscribeProfile(user.uid, setProfile);
  }, [user]);
  const profileEmpty = profile && !profile.aboutMe && !(
    profile.affiliations && (
      profile.affiliations.highSchool || profile.affiliations.college || profile.affiliations.gradYear ||
      profile.affiliations.companies?.length || profile.affiliations.clubs?.length || profile.affiliations.cities?.length
    )
  );

  const roadmap = milestone?.roadmap;
  const goalLabel = milestone?.title || '';

  // Keep manual drag positions in a ref keyed by node id. Survives re-renders;
  // gets pruned when nodes are removed by an evolve/re-plot.
  const customPositionsRef = useRef(new Map());

  const { rfNodes, rfEdges } = useMemo(() => {
    if (!roadmap?.nodes?.length) return { rfNodes: [], rfEdges: [] };
    // Prune any stale positions for nodes that no longer exist.
    const liveIds = new Set(['goal', ...roadmap.nodes.map(n => n.id)]);
    for (const id of customPositionsRef.current.keys()) {
      if (!liveIds.has(id)) customPositionsRef.current.delete(id);
    }
    // Flatten all session ghosts. Filter out ghosts whose parent no longer exists.
    const liveNodeIds = new Set(roadmap.nodes.map(n => n.id));
    const allGhosts = Object.values(ghostsByParent).flat()
      .filter(g => liveNodeIds.has(g.parentId));
    return toReactFlow({
      nodes: roadmap.nodes,
      selectedId: selectedNodeId,
      goalLabel,
      customPositions: customPositionsRef.current,
      ghostNodes: allGhosts,
    });
  }, [roadmap, selectedNodeId, goalLabel, ghostsByParent]);

  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  useEffect(() => { setNodes(rfNodes); }, [rfNodes, setNodes]);
  useEffect(() => { setEdges(rfEdges); }, [rfEdges, setEdges]);

  const onNodeClick = useCallback((_e, n) => {
    if (n.id === 'goal') return;
    setSelectedNodeId(n.id);
  }, []);

  // Persist position when the user finishes dragging a node.
  const onNodeDragStop = useCallback((_e, n) => {
    customPositionsRef.current.set(n.id, n.position);
  }, []);

  function resetLayout() {
    customPositionsRef.current.clear();
    // Force re-derivation by toggling selection.
    setSelectedNodeId(s => s);
    // Trigger a visible refresh by reseeding nodes from current roadmap.
    if (roadmap?.nodes?.length) {
      const fresh = toReactFlow({
        nodes: roadmap.nodes,
        selectedId: selectedNodeId,
        goalLabel,
        customPositions: customPositionsRef.current,
      });
      setNodes(fresh.rfNodes);
      setEdges(fresh.rfEdges);
    }
  }

  if (!cahoot || !milestone) {
    return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>…</div>;
  }

  const isMine = milestone.ownerId === user.uid;
  const selectedRealNode = roadmap?.nodes?.find(n => n.id === selectedNodeId);
  const selectedGhost = Object.values(ghostsByParent).flat().find(n => n.id === selectedNodeId);
  const selectedNode = selectedRealNode || selectedGhost;
  const isSelectedGhost = !!selectedGhost;

  // Dispatches authored by current user against this waypoint — used in
  // "mark as tried" modal as the picker for existing dispatches.
  const myDispatchesForWaypoint = logs
    .filter(l => l.authorId === user.uid && l.milestoneId === waypointId)
    .sort((a, b) => {
      const ta = a.createdAt?.toDate?.() || a.createdAt || 0;
      const tb = b.createdAt?.toDate?.() || b.createdAt || 0;
      return tb - ta;
    });

  async function handleGenerate() {
    setGenerating(true);
    try {
      await aiGenerateRoadmap(id, waypointId);
      setConfirmReplotOpen(false);
    } catch (e) {
      alert(`couldn't generate: ${e.message}`);
    } finally {
      setGenerating(false);
    }
  }

  async function handleEvolve() {
    setEvolving(true);
    try {
      await aiEvolveRoadmap(id, waypointId);
    } catch (e) {
      alert(`couldn't evolve: ${e.message}`);
    } finally {
      setEvolving(false);
    }
  }

  async function handleProjectMoves() {
    if (!selectedNodeId) return;
    setProjecting(true);
    try {
      const { moves } = await aiProjectNextMoves(id, waypointId, selectedNodeId);
      // Replace any existing ghosts under this parent with the fresh ones.
      setGhostsByParent(prev => ({ ...prev, [selectedNodeId]: moves }));
    } catch (e) {
      alert(`couldn't project: ${e.message}`);
    } finally {
      setProjecting(false);
    }
  }

  async function handleCommitGhost(ghost) {
    setCommittingId(ghost.id);
    try {
      await aiCommitNode(id, waypointId, {
        parentId: ghost.parentId,
        label: ghost.label,
        summary: ghost.summary,
        kind: ghost.kind,
      });
      setGhostsByParent(prev => {
        const list = (prev[ghost.parentId] || []).filter(g => g.id !== ghost.id);
        const next = { ...prev };
        if (list.length) next[ghost.parentId] = list;
        else delete next[ghost.parentId];
        return next;
      });
    } catch (e) {
      alert(`couldn't commit: ${e.message}`);
    } finally {
      setCommittingId(null);
    }
  }

  function handleDismissOneGhost(ghost) {
    setGhostsByParent(prev => {
      const list = (prev[ghost.parentId] || []).filter(g => g.id !== ghost.id);
      const next = { ...prev };
      if (list.length) next[ghost.parentId] = list;
      else delete next[ghost.parentId];
      return next;
    });
    if (selectedNodeId === ghost.id) setSelectedNodeId(null);
  }

  function handleDismissAllGhostsForParent(parentId) {
    setGhostsByParent(prev => {
      const next = { ...prev };
      delete next[parentId];
      return next;
    });
  }

  async function handleAttachExistingDispatch(log) {
    if (!selectedRealNode) return;
    setAttachingAttempt(true);
    try {
      await aiAttachAttempt(id, waypointId, selectedRealNode.id, log.id, log.content);
      setTriedModalOpen(false);
    } catch (e) {
      alert(`couldn't attach: ${e.message}`);
    } finally {
      setAttachingAttempt(false);
    }
  }

  async function handleBrainstorm() {
    if (!selectedRealNode) return;
    setBrainstorming(true);
    try {
      await aiBrainstormFromNode(id, waypointId, selectedRealNode.id);
    } catch (e) {
      alert(`couldn't brainstorm: ${e.message}`);
    } finally {
      setBrainstorming(false);
    }
  }

  async function handleTogglePruned() {
    if (!selectedRealNode) return;
    setFlagBusy(true);
    try {
      await aiSetNodeFlag(id, waypointId, selectedRealNode.id, 'pruned', !selectedRealNode.pruned);
    } catch (e) {
      alert(`couldn't update: ${e.message}`);
    } finally {
      setFlagBusy(false);
    }
  }

  async function handleToggleAccepted() {
    if (!selectedRealNode) return;
    setFlagBusy(true);
    try {
      await aiSetNodeFlag(id, waypointId, selectedRealNode.id, 'accepted', !selectedRealNode.accepted);
    } catch (e) {
      alert(`couldn't update: ${e.message}`);
    } finally {
      setFlagBusy(false);
    }
  }

  async function handleRunAgentTask() {
    if (!selectedRealNode) return;
    setRunningAgentTask(true);
    try {
      // Result is posted to chat by the backend; the chat subscription will
      // surface it on the right panel. We don't need to display the return
      // value here.
      await aiRunAgentTask(id, waypointId, selectedRealNode.id);
    } catch (e) {
      alert(`agent task failed: ${e.message}`);
    } finally {
      setRunningAgentTask(false);
    }
  }

  async function handleAttachNewDispatch(content) {
    if (!selectedRealNode) return;
    setAttachingAttempt(true);
    try {
      // Create the dispatch first, then attach it to the node.
      const ref = await addLog(id, {
        authorId: user.uid,
        content,
        milestoneId: waypointId,
      });
      await aiAttachAttempt(id, waypointId, selectedRealNode.id, ref.id, content);
      setTriedModalOpen(false);
    } catch (e) {
      alert(`couldn't file: ${e.message}`);
    } finally {
      setAttachingAttempt(false);
    }
  }

  async function handleCycleStatus() {
    if (!selectedNode) return;
    const next = STATUS_NEXT[selectedNode.status || 'pending'];
    setStatusUpdating(true);
    try {
      await aiSetNodeStatus(id, waypointId, selectedNode.id, next);
    } catch (e) {
      alert(`couldn't update status: ${e.message}`);
    } finally {
      setStatusUpdating(false);
    }
  }

  // Count dispatches filed against this waypoint after the roadmap was last
  // updated — this is what "evolve" will incorporate.
  const lastUpdate = roadmap?.generatedAt?.toDate?.() || roadmap?.generatedAt || null;
  const newDispatchCount = roadmap && lastUpdate
    ? logs.filter(l => {
        if (l.milestoneId !== waypointId) return false;
        const t = l.createdAt?.toDate?.() || l.createdAt;
        return t && t > lastUpdate;
      }).length
    : 0;

  async function handleSubmitFeedback() {
    if (!selectedNodeId || !feedbackText.trim()) return;
    setRevising(true);
    try {
      await aiReviseRoadmap(id, waypointId, selectedNodeId, feedbackText.trim(), feedbackBlocker);
      setFeedbackOpen(false);
      setFeedbackText('');
      setFeedbackBlocker(false);
    } catch (e) {
      alert(`couldn't revise: ${e.message}`);
    } finally {
      setRevising(false);
    }
  }

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Header */}
      <div style={{
        padding: '14px 22px', borderBottom: '1px solid var(--divider)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        background: 'var(--bg)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/cahoot/${id}`)}>←</button>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>plot & scheme</div>
            <div style={{ fontFamily: 'var(--font-serif)', fontSize: 18, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {milestone.title}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {profileEmpty && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => navigate('/me')}
              title="the agent will give much sharper suggestions if you brief it on you first"
              style={{
                color: 'var(--accent)',
                border: '1px solid var(--accent)',
                background: 'var(--accent-dim)',
                marginRight: 4,
              }}
            >
              ✦ brief the agent on you
            </button>
          )}
          {roadmap && lastUpdate && (
            <span style={{ fontSize: 11, color: 'var(--text-muted)', marginRight: 4 }}>
              updated {timeAgo(lastUpdate)}
            </span>
          )}
          {roadmap && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={resetLayout}
              title="re-snap nodes to auto-layout (clears your manual positions)"
            >
              reset layout
            </button>
          )}
          {roadmap && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={handleEvolve}
              disabled={evolving}
              title="incorporate new dispatches and progress without resetting the map"
              style={{ color: 'var(--accent)' }}
            >
              {evolving ? 'evolving…' : '↻ evolve'}
            </button>
          )}
          <button
            className="btn btn-primary btn-sm"
            onClick={() => roadmap ? setConfirmReplotOpen(true) : handleGenerate()}
            disabled={generating}
          >
            {generating ? 'plotting…' : (roadmap ? 're-plot from scratch' : 'plot the paths')}
          </button>
        </div>
      </div>

      {/* Body */}
      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: chatOpen ? '1fr 380px' : '1fr', minHeight: 0, position: 'relative' }}>
        <div style={{ position: 'relative', minHeight: 0 }}>
          {!roadmap ? (
            <EmptyMap onGenerate={handleGenerate} generating={generating} />
          ) : (
            <>
              <div style={{
                position: 'absolute', top: 12, left: 16, right: 16, zIndex: 10,
                fontSize: 13, color: 'var(--text-dim)',
                fontFamily: 'var(--font-mono)', lineHeight: 1.55,
                background: 'rgba(14, 11, 19, 0.9)', padding: '10px 14px',
                border: '1px solid var(--divider-2)', borderRadius: 'var(--radius)',
                pointerEvents: 'none',
              }}>
                {roadmap.headline}
              </div>

              {newDispatchCount > 0 && (
                <div style={{
                  position: 'absolute', top: 56, left: 16, right: 16, zIndex: 10,
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                  background: 'var(--accent-dim)', border: '1px solid var(--accent)',
                  padding: '8px 12px', borderRadius: 'var(--radius)',
                  fontSize: 12, color: 'var(--text)',
                }}>
                  <div>
                    <strong>{newDispatchCount}</strong> new dispatch{newDispatchCount > 1 ? 'es' : ''} since the map was last updated.
                  </div>
                  <button className="btn btn-primary btn-sm" onClick={handleEvolve} disabled={evolving}>
                    {evolving ? 'evolving…' : 'evolve map'}
                  </button>
                </div>
              )}
              <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodeClick={onNodeClick}
                onNodeDragStop={onNodeDragStop}
                onPaneClick={() => setSelectedNodeId(null)}
                nodesDraggable
                fitView
                fitViewOptions={{ padding: 0.2 }}
                minZoom={0.2}
                maxZoom={1.6}
                proOptions={{ hideAttribution: true }}
                style={{ background: 'var(--bg)' }}
              >
                <Background color="var(--divider-2)" gap={28} />
                <Controls style={{ background: 'var(--bg-2)', border: '1px solid var(--divider)' }} />
                <MiniMap
                  style={{ background: 'var(--bg-2)', border: '1px solid var(--divider)' }}
                  maskColor="rgba(14, 11, 19, 0.7)"
                  nodeColor="var(--accent-dim)"
                />
              </ReactFlow>

              {/* Selected node detail card */}
              {selectedNode && (
                <div style={{
                  position: 'absolute', bottom: 16, left: 16, right: 16,
                  zIndex: 10,
                  background: 'var(--bg-2)', border: '1px solid var(--divider-2)',
                  borderRadius: 'var(--radius)', padding: '14px 16px',
                  maxWidth: 560,
                  boxShadow: '0 4px 20px rgba(0,0,0,0.3)',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 8 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{
                        fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase',
                        color: isSelectedGhost ? 'var(--accent)'
                          : selectedNode.kind === 'path' ? 'var(--accent)'
                          : selectedNode.kind === 'action' ? 'rgba(120, 200, 150, 0.9)'
                          : 'var(--text-muted)',
                        marginBottom: 4,
                      }}>
                        {isSelectedGhost ? `tentative · ${selectedNode.kind}` : selectedNode.kind}
                        {!isSelectedGhost && selectedNode.status && selectedNode.status !== 'pending' ? ` · ${selectedNode.status}` : ''}
                      </div>
                      <div style={{
                        fontSize: 14, color: selectedNode.blocked ? '#E06B7A' : 'var(--text)',
                        fontWeight: 500, lineHeight: 1.35,
                        textDecoration: selectedNode.status === 'done' ? 'line-through' : 'none',
                      }}>
                        {selectedNode.blocked && '⚠ '}{selectedNode.label}
                      </div>
                    </div>
                    <button
                      onClick={() => setSelectedNodeId(null)}
                      style={{ color: 'var(--text-muted)', fontSize: 16, padding: '0 4px' }}
                      title="close"
                    >×</button>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-dim)', lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>
                    {selectedNode.summary}
                  </div>
                  {selectedNode.blockerNote && (
                    <div style={{ marginTop: 10, padding: 8, background: 'rgba(224, 107, 122, 0.08)', border: '1px solid rgba(224, 107, 122, 0.25)', borderRadius: 'var(--radius)', fontSize: 11, color: '#E06B7A', fontStyle: 'italic' }}>
                      blocker: {selectedNode.blockerNote}
                    </div>
                  )}
                  {!isSelectedGhost && selectedNode.attempts?.length > 0 && (
                    <div style={{ marginTop: 10, padding: 8, background: 'rgba(168, 124, 224, 0.06)', border: '1px solid var(--divider-2)', borderRadius: 'var(--radius)' }}>
                      <div style={{ fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--accent)', marginBottom: 6 }}>
                        attempts ({selectedNode.attempts.length})
                      </div>
                      {selectedNode.attempts.map((a, i) => (
                        <div key={i} style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5, marginBottom: 4, paddingLeft: 6, borderLeft: '2px solid var(--divider-2)' }}>
                          {a.content}
                        </div>
                      ))}
                    </div>
                  )}
                  {isSelectedGhost && (
                    <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: 10, color: 'var(--text-muted)', fontStyle: 'italic', flex: 1 }}>
                        tentative — not saved to your map yet
                      </span>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => handleDismissOneGhost(selectedGhost)}
                        title="remove just this ghost"
                      >
                        dismiss
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => handleDismissAllGhostsForParent(selectedGhost.parentId)}
                        title="remove all ghosts in this projection"
                        style={{ fontSize: 10, color: 'var(--text-muted)' }}
                      >
                        dismiss all
                      </button>
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => handleCommitGhost(selectedGhost)}
                        disabled={committingId === selectedGhost.id}
                      >
                        {committingId === selectedGhost.id ? 'adding…' : '+ add to map'}
                      </button>
                    </div>
                  )}
                  {!isSelectedGhost && (
                    <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={handleCycleStatus}
                        disabled={statusUpdating}
                        title="click to cycle: pending → active → done"
                      >
                        {statusUpdating ? '…' : `mark ${STATUS_NEXT[selectedNode.status || 'pending']}`}
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={handleProjectMoves}
                        disabled={projecting}
                        style={{ color: 'var(--accent)' }}
                        title="show tentative next steps if you went down this path"
                      >
                        {projecting ? 'projecting…' : '◌ project next moves'}
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={handleBrainstorm}
                        disabled={brainstorming}
                        style={{ color: 'var(--accent)' }}
                        title="brainstorm fresh ideas in chat — accept individually to add as children"
                      >
                        {brainstorming ? 'brainstorming…' : '⚡ brainstorm in chat'}
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={handleToggleAccepted}
                        disabled={flagBusy}
                        title={selectedNode.accepted ? 'unmark this path' : 'mark this path as the one to pursue'}
                        style={{ color: selectedNode.accepted ? '#78c896' : undefined }}
                      >
                        {selectedNode.accepted ? '★ accepted (click to unmark)' : '★ accept this path'}
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={handleTogglePruned}
                        disabled={flagBusy}
                        title={selectedNode.pruned ? 'restore this path' : 'fade this path and its children — keeps them as reference but deprioritizes'}
                        style={{ color: selectedNode.pruned ? 'var(--text-muted)' : undefined }}
                      >
                        {selectedNode.pruned ? '↻ unprune' : '✂ prune path'}
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => setTriedModalOpen(true)}
                        title="record an attempt — file a dispatch or attach an existing one"
                      >
                        ✓ mark as tried
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={handleRunAgentTask}
                        disabled={runningAgentTask}
                        style={{ color: 'var(--accent)' }}
                        title="have the agent actually research / draft this — uses web search, posts result to chat"
                      >
                        {runningAgentTask ? 'researching…' : '✦ have agent run this'}
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => { setFeedbackBlocker(false); setFeedbackOpen(true); }}>
                        feedback
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => { setFeedbackBlocker(true); setFeedbackOpen(true); }}>
                        add blocker
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {chatOpen && (
          <ChatPanel
            cahootId={id}
            milestoneId={waypointId}
            currentUserId={user.uid}
            onCollapse={toggleChat}
          />
        )}
        {!chatOpen && (
          <button
            onClick={toggleChat}
            title="open agent chat"
            style={{
              position: 'absolute',
              top: '50%', right: 0, transform: 'translateY(-50%)',
              padding: '14px 8px',
              background: 'var(--bg-2)',
              border: '1px solid var(--divider-2)',
              borderRight: 'none',
              borderRadius: '4px 0 0 4px',
              color: 'var(--accent)',
              fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase',
              writingMode: 'vertical-rl',
              cursor: 'pointer',
              zIndex: 20,
            }}
          >
            ← chat
          </button>
        )}
      </div>

      {feedbackOpen && (
        <Modal
          title={feedbackBlocker ? `why can't you do this?` : `feedback on this path`}
          onClose={() => setFeedbackOpen(false)}
          footer={
            <>
              <button className="btn btn-ghost btn-sm" onClick={() => setFeedbackOpen(false)}>cancel</button>
              <button className="btn btn-primary btn-sm" onClick={handleSubmitFeedback} disabled={!feedbackText.trim() || revising}>
                {revising ? 're-plotting…' : 'send to agent'}
              </button>
            </>
          }
        >
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
            <strong style={{ color: 'var(--text-dim)' }}>{selectedNode?.label}</strong>
            <div style={{ fontSize: 11, marginTop: 4 }}>{selectedNode?.summary}</div>
          </div>
          <div className="form-field">
            <label className="form-label">{feedbackBlocker ? 'the blocker' : 'your feedback'}</label>
            <textarea
              className="form-input"
              rows={4}
              value={feedbackText}
              onChange={e => setFeedbackText(e.target.value)}
              autoFocus
              placeholder={feedbackBlocker
                ? "i can't do instagram because i don't like making videos"
                : "this path feels right but i'd want to focus on..."}
              style={{ resize: 'vertical', fontFamily: 'var(--font-mono)' }}
            />
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
              the agent will keep this path on the map but add new branches that route around the issue.
            </div>
          </div>
        </Modal>
      )}

      {triedModalOpen && selectedRealNode && (
        <TriedModal
          node={selectedRealNode}
          existingDispatches={myDispatchesForWaypoint}
          attaching={attachingAttempt}
          onAttachExisting={handleAttachExistingDispatch}
          onAttachNew={handleAttachNewDispatch}
          onClose={() => setTriedModalOpen(false)}
        />
      )}

      {confirmReplotOpen && (
        <Modal
          title="re-plot from scratch?"
          onClose={() => setConfirmReplotOpen(false)}
          footer={
            <>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirmReplotOpen(false)}>cancel</button>
              <button className="btn btn-danger btn-sm" onClick={handleGenerate} disabled={generating}>
                {generating ? 'plotting…' : 'yes, start over'}
              </button>
            </>
          }
        >
          <div style={{ fontSize: 13, color: 'var(--text-dim)', lineHeight: 1.6 }}>
            this will <strong>discard</strong> the current map — including any blockers, feedback, and progress markers you've added — and ask the agent to plot fresh paths from scratch.
            <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-muted)' }}>
              if you just want to incorporate new dispatches or progress, use <strong style={{ color: 'var(--accent)' }}>↻ evolve</strong> instead — it preserves your map and only adds/updates.
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function EmptyMap({ onGenerate, generating }) {
  return (
    <div style={{
      height: '100%', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', padding: 40, textAlign: 'center',
    }}>
      <div style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', fontSize: 22, color: 'var(--text-dim)', marginBottom: 16, maxWidth: 480 }}>
        no map yet. let the agent plot the forking paths.
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 460, marginBottom: 24, lineHeight: 1.6 }}>
        it'll use what you've told it about yourself, your networks, and your dispatches to brainstorm 3-5 distinct paths to this waypoint — then you can click any node to give feedback or add blockers.
      </div>
      {onGenerate && (
        <button className="btn btn-primary" onClick={onGenerate} disabled={generating}>
          {generating ? 'plotting…' : 'plot the paths'}
        </button>
      )}
    </div>
  );
}

function TriedModal({ node, existingDispatches, attaching, onAttachExisting, onAttachNew, onClose }) {
  const [tab, setTab] = useState(existingDispatches.length > 0 ? 'existing' : 'new');
  const [draft, setDraft] = useState(`re: ${node.label}\n\n`);

  return (
    <Modal title="mark as tried" onClose={onClose} footer={null}>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12, lineHeight: 1.5 }}>
        record what you actually did for <strong style={{ color: 'var(--text-dim)' }}>{node.label}</strong>. the agent will use this when projecting next moves so suggestions pick up where you left off.
      </div>

      <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid var(--divider-2)', marginBottom: 16 }}>
        <button
          onClick={() => setTab('new')}
          style={{
            padding: '8px 14px', fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase',
            color: tab === 'new' ? 'var(--accent)' : 'var(--text-muted)',
            borderBottom: `1px solid ${tab === 'new' ? 'var(--accent)' : 'transparent'}`,
            marginBottom: -1,
          }}
        >file a new dispatch</button>
        <button
          onClick={() => setTab('existing')}
          disabled={existingDispatches.length === 0}
          style={{
            padding: '8px 14px', fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase',
            color: tab === 'existing' ? 'var(--accent)' : 'var(--text-muted)',
            borderBottom: `1px solid ${tab === 'existing' ? 'var(--accent)' : 'transparent'}`,
            marginBottom: -1,
            opacity: existingDispatches.length === 0 ? 0.4 : 1,
            cursor: existingDispatches.length === 0 ? 'default' : 'pointer',
          }}
        >use an existing dispatch ({existingDispatches.length})</button>
      </div>

      {tab === 'new' && (
        <>
          <textarea
            className="form-input"
            rows={6}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            autoFocus
            placeholder="what did you do? what happened?"
            style={{ resize: 'vertical', fontFamily: 'var(--font-mono)' }}
          />
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
            files a dispatch tagged to this waypoint and attaches it to this node.
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
            <button className="btn btn-ghost btn-sm" onClick={onClose}>cancel</button>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => onAttachNew(draft.trim())}
              disabled={!draft.trim() || attaching}
            >
              {attaching ? 'filing…' : 'file & attach'}
            </button>
          </div>
        </>
      )}

      {tab === 'existing' && (
        <>
          <div style={{ maxHeight: 320, overflowY: 'auto', border: '1px solid var(--divider)', borderRadius: 'var(--radius)' }}>
            {existingDispatches.length === 0 ? (
              <div style={{ padding: 16, fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                no dispatches filed against this waypoint yet.
              </div>
            ) : existingDispatches.map(log => {
              const alreadyAttached = (node.attempts || []).some(a => a.dispatchId === log.id);
              return (
                <button
                  key={log.id}
                  onClick={() => !alreadyAttached && onAttachExisting(log)}
                  disabled={alreadyAttached || attaching}
                  style={{
                    display: 'block', width: '100%', textAlign: 'left',
                    padding: '10px 12px', borderBottom: '1px solid var(--divider)',
                    background: 'transparent',
                    cursor: alreadyAttached ? 'default' : 'pointer',
                    opacity: alreadyAttached ? 0.4 : 1,
                  }}
                  onMouseEnter={e => { if (!alreadyAttached) e.currentTarget.style.background = 'var(--bg-3)'; }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                >
                  <div style={{ fontSize: 12, color: 'var(--text-dim)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                    {log.content}
                  </div>
                  {alreadyAttached && (
                    <div style={{ fontSize: 10, color: 'var(--accent)', marginTop: 4, fontStyle: 'italic' }}>
                      already attached
                    </div>
                  )}
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
            <button className="btn btn-ghost btn-sm" onClick={onClose}>cancel</button>
          </div>
        </>
      )}
    </Modal>
  );
}
