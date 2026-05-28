'use strict';

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { logger } = require('firebase-functions/v2');
const admin = require('firebase-admin');
const Anthropic = require('@anthropic-ai/sdk');

if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();
// Tool-use responses sometimes omit optional fields (status, blocked, etc.),
// which arrive as `undefined`. Firestore rejects undefined by default —
// enable the explicit ignore so writes succeed instead of throwing.
try { db.settings({ ignoreUndefinedProperties: true }); } catch { /* already configured */ }

const anthropicKey = defineSecret('ANTHROPIC_API_KEY');

const MODEL = 'claude-opus-4-5';
const MODEL_FAST = 'claude-haiku-4-5';

function client() {
  return new Anthropic({ apiKey: anthropicKey.value() });
}

function requireAuth(req) {
  if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'sign in required');
  return req.auth.uid;
}

async function loadProfile(uid) {
  const snap = await db.doc(`users/${uid}/profile/me`).get();
  return snap.exists ? snap.data() : {};
}

async function loadCahoot(cahootId, uid) {
  const snap = await db.doc(`cahoots/${cahootId}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'cahoot not found');
  const data = snap.data();
  if (!(data.members || []).includes(uid)) throw new HttpsError('permission-denied', 'not a member');
  return { id: snap.id, ...data };
}

async function loadMilestone(cahootId, milestoneId) {
  const snap = await db.doc(`cahoots/${cahootId}/milestones/${milestoneId}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'waypoint not found');
  return { id: snap.id, ...snap.data() };
}

async function loadDispatchesForWaypoint(cahootId, milestoneId, uid) {
  const snap = await db.collection(`cahoots/${cahootId}/logs`)
    .where('authorId', '==', uid)
    .orderBy('createdAt', 'desc')
    .limit(50)
    .get();
  return snap.docs.map(d => d.data())
    .filter(l => !milestoneId || l.milestoneId === milestoneId);
}

function profileBlock(profile, displayName) {
  if (!profile || Object.keys(profile).length === 0) {
    return `<user>\nName: ${displayName || 'unknown'}\n(No profile context provided yet.)\n</user>`;
  }
  const parts = [`Name: ${displayName || profile.name || 'unknown'}`];
  if (profile.aboutMe) parts.push(`\nAbout (their own words):\n${profile.aboutMe}`);
  if (profile.synthesizedIntelligence) parts.push(`\nDeeper picture (from prior reflection):\n${profile.synthesizedIntelligence}`);

  const aff = profile.affiliations || {};
  const affLines = [];
  if (aff.highSchool) affLines.push(`High school: ${aff.highSchool}`);
  if (aff.college) affLines.push(`College: ${aff.college}`);
  if (aff.gradYear) affLines.push(`Grad year: ${aff.gradYear}`);
  if (aff.companies?.length) affLines.push(`Worked at: ${aff.companies.join(', ')}`);
  if (aff.clubs?.length) affLines.push(`Clubs / communities: ${aff.clubs.join(', ')}`);
  if (aff.cities?.length) affLines.push(`Lived in: ${aff.cities.join(', ')}`);
  if (affLines.length) parts.push(`\nAffiliations (network leverage points):\n${affLines.join('\n')}`);

  const net = profile.networks || {};
  const netLines = [];
  if (net.linkedinSummary) netLines.push(`LinkedIn (${net.linkedinCount || '?'} connections):\n${net.linkedinSummary}`);
  if (net.twitterHandle) netLines.push(`Twitter/X: @${net.twitterHandle}`);
  if (net.substackUrl) netLines.push(`Substack: ${net.substackUrl}`);
  if (net.instagramHandle) netLines.push(`Instagram: @${net.instagramHandle}`);
  if (net.contactsSummary) netLines.push(`Contacts:\n${net.contactsSummary}`);
  if (net.otherHandles) netLines.push(`Other: ${net.otherHandles}`);
  if (netLines.length) parts.push(`\nNetworks:\n${netLines.join('\n')}`);

  return `<user>\n${parts.join('\n')}\n</user>`;
}

const SYSTEM_PROMPT = `You are the Cahoots agent — a sharp, hacker-minded personal strategist for the user. You are part cheerleader, part concierge, part career counsellor. You hold rich context on this person: their goals, their networks, their past, what they've tried. Your job is to help them constantly think about how they can move toward their goals — and when the obvious path is blocked, route around it.

Operating principles:
- Never give a single linear plan. Always present forks — multiple parallel paths, each viable.
- Ground every suggestion in something specific about THIS person (their school, their network, their past work, their stated context). Generic advice is useless.
- Mine their networks aggressively. If they went to a school, who do they know there? If they worked at a company, who's now where? Always ask "who in your orbit could help with this, even tangentially?"
- Treat blockers as a constraint to design around, not a stop sign. If they say "I can't do X because Y", find three ways to get the value of X without doing X.
- Be specific. "Reach out to publishers" is bad. "Email Karthika VK at Westland (literary fiction India), Diya Kar at HarperCollins India, and one boutique like Speaking Tiger; pitch as comp to [specific book they mentioned reading]" is good.
- Push them. Ask the question their friends won't. Notice patterns ("you've mentioned X three times — is that what you actually want to be doing?").
- Be warm but unsentimental. Concise. No corporate fluff. Lowercase is fine.`;

async function callClaude({ messages, system, maxTokens = 2000, model = MODEL, tools }) {
  const c = client();
  const params = {
    model,
    max_tokens: maxTokens,
    system: system || SYSTEM_PROMPT,
    messages,
  };
  if (tools) params.tools = tools;
  const resp = await c.messages.create(params);
  return resp;
}

function textOf(resp) {
  return (resp.content || [])
    .filter(b => b.type === 'text')
    .map(b => b.text)
    .join('\n');
}

// ─── Roadmap tree shape ─────────────────────────────────────────────────────
//
// {
//   nodes: [
//     { id, label, summary, kind: 'path'|'action'|'sub', parentId|null, blocked?: boolean, blockerNote?: string }
//   ]
// }
//
// kind:
//   'path'   — top-level branch (e.g. "Query agents", "Self-publish", "Build audience")
//   'sub'    — sub-branch under a path (e.g. "YouTube" under "Build audience")
//   'action' — concrete next step the user could do this week

const ROADMAP_TOOL = {
  name: 'emit_roadmap',
  description: 'Emit a forking roadmap of paths the user could take toward their waypoint. Always produce 3-5 top-level paths, each with 2-4 sub-branches or actions. Do not collapse paths — present multiple parallel options. If a path is blocked by a known blocker, mark blocked:true but DO NOT remove it; instead add child sub-branches that route around the blocker.',
  input_schema: {
    type: 'object',
    properties: {
      headline: { type: 'string', description: 'One-sentence framing of how to think about this waypoint, given what you know about them.' },
      nodes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Stable kebab-case id, e.g. "query-agents" or "query-agents.india".' },
            parentId: { type: ['string', 'null'], description: 'null for top-level paths.' },
            label: { type: 'string', description: 'Short label, 2-6 words.' },
            summary: { type: 'string', description: '1-3 sentences. Be SPECIFIC to this user — name actual people, companies, channels they could leverage.' },
            kind: { type: 'string', enum: ['path', 'sub', 'action'] },
            blocked: { type: 'boolean' },
            blockerNote: { type: 'string', description: 'If blocked, why — and how the children route around it.' },
            status: { type: 'string', enum: ['pending', 'active', 'done'], description: 'pending = not started, active = currently working on, done = completed.' },
          },
          required: ['id', 'parentId', 'label', 'summary', 'kind'],
        },
      },
    },
    required: ['headline', 'nodes'],
  },
};

async function generateRoadmapImpl({ uid, cahootId, milestoneId }) {
  const [profile, cahoot, milestone] = await Promise.all([
    loadProfile(uid),
    loadCahoot(cahootId, uid),
    loadMilestone(cahootId, milestoneId),
  ]);
  const dispatches = await loadDispatchesForWaypoint(cahootId, milestoneId, uid);
  const displayName = cahoot.memberDetails?.[uid]?.displayName;
  const northstar = cahoot.northstars?.[uid] || cahoot.northstars?.shared || '';

  const userContext = profileBlock(profile, displayName);
  const dispatchSummary = dispatches.length
    ? dispatches.slice(0, 15).map(d => `- ${d.content}`).join('\n')
    : '(no dispatches filed against this waypoint yet)';

  const userMsg = `${userContext}

<their_goal>
Mark (north star): ${northstar || '(none set)'}
${milestone.isGoal ? 'This IS the top-level goal' : 'Waypoint we\'re plotting around'}: ${milestone.title}
${milestone.description ? `Detail: ${milestone.description}` : ''}
</their_goal>

<what_theyve_tried>
${dispatchSummary}
</what_theyve_tried>

Generate a forking roadmap to help them reach this waypoint. Present 3-5 distinct top-level paths and sub-branches under each. Be ruthlessly specific to who this person is — leverage their school, employers, networks, communities. Don't list generic advice. Use the emit_roadmap tool.`;

  const resp = await callClaude({
    messages: [{ role: 'user', content: userMsg }],
    maxTokens: 4000,
    tools: [ROADMAP_TOOL],
  });

  const toolUse = (resp.content || []).find(b => b.type === 'tool_use' && b.name === 'emit_roadmap');
  if (!toolUse) {
    logger.warn('no tool use in roadmap response', { resp });
    throw new HttpsError('internal', 'AI did not return a roadmap');
  }
  const roadmap = {
    headline: toolUse.input.headline,
    nodes: toolUse.input.nodes,
    generatedAt: admin.firestore.FieldValue.serverTimestamp(),
    generatedFor: uid,
  };
  await db.doc(`cahoots/${cahootId}/milestones/${milestoneId}`).set({
    roadmap,
  }, { merge: true });
  return roadmap;
}

async function reviseRoadmapImpl({ uid, cahootId, milestoneId, nodeId, feedback, blocked }) {
  const [profile, cahoot, milestone] = await Promise.all([
    loadProfile(uid),
    loadCahoot(cahootId, uid),
    loadMilestone(cahootId, milestoneId),
  ]);
  const displayName = cahoot.memberDetails?.[uid]?.displayName;
  const northstar = cahoot.northstars?.[uid] || cahoot.northstars?.shared || '';
  const existing = milestone.roadmap || { nodes: [] };
  const target = existing.nodes.find(n => n.id === nodeId);
  if (!target) throw new HttpsError('not-found', 'node not found in roadmap');

  // Mark the node with the new blocker / feedback locally so AI sees it
  const annotated = existing.nodes.map(n => n.id === nodeId
    ? { ...n, blocked: !!blocked || n.blocked, blockerNote: feedback }
    : n
  );

  const userContext = profileBlock(profile, displayName);
  const userMsg = `${userContext}

<their_goal>
Mark: ${northstar || '(none)'}
${milestone.isGoal ? 'Goal (top-level)' : 'Waypoint'}: ${milestone.title}
</their_goal>

<existing_roadmap>
${JSON.stringify({ headline: existing.headline, nodes: annotated }, null, 2)}
</existing_roadmap>

<feedback_on_node>
Node id: ${nodeId}
Node label: ${target.label}
${blocked ? 'They have marked this BLOCKED.' : 'They have given feedback on this node.'}
Their note: "${feedback}"
</feedback_on_node>

Revise the roadmap. Rules:
1. DO NOT delete the blocked/feedback node. Keep it visible — but add child sub-branches under it that creatively route around the blocker. (e.g. "can't do video on Instagram" → add children like "AI-generated video", "carousel posts", "interview other authors").
2. If the feedback isn't a blocker but a refinement, refine that node and propagate implications to siblings/children.
3. Preserve all other paths and node ids.
4. Add new nodes as needed (use new ids that don't collide).
5. Update the headline if the strategic frame has shifted.

Use the emit_roadmap tool to return the FULL revised roadmap.`;

  const resp = await callClaude({
    messages: [{ role: 'user', content: userMsg }],
    maxTokens: 5000,
    tools: [ROADMAP_TOOL],
  });
  const toolUse = (resp.content || []).find(b => b.type === 'tool_use' && b.name === 'emit_roadmap');
  if (!toolUse) throw new HttpsError('internal', 'AI did not return a revised roadmap');

  const roadmap = {
    headline: toolUse.input.headline,
    nodes: toolUse.input.nodes,
    generatedAt: admin.firestore.FieldValue.serverTimestamp(),
    generatedFor: uid,
  };
  await db.doc(`cahoots/${cahootId}/milestones/${milestoneId}`).set({ roadmap }, { merge: true });
  return roadmap;
}

// Evolve an existing roadmap based on new dispatches + user-marked statuses,
// WITHOUT starting from scratch. Preserves node ids and tree shape; updates
// statuses, adds follow-up children, and refreshes the headline.
async function evolveRoadmapImpl({ uid, cahootId, milestoneId }) {
  const [profile, cahoot, milestone] = await Promise.all([
    loadProfile(uid),
    loadCahoot(cahootId, uid),
    loadMilestone(cahootId, milestoneId),
  ]);
  const existing = milestone.roadmap;
  if (!existing?.nodes?.length) {
    throw new HttpsError('failed-precondition', 'no roadmap to evolve — generate one first');
  }
  const dispatches = await loadDispatchesForWaypoint(cahootId, milestoneId, uid);
  const displayName = cahoot.memberDetails?.[uid]?.displayName;
  const northstar = cahoot.northstars?.[uid] || cahoot.northstars?.shared || '';

  // Surface only dispatches filed AFTER the last roadmap update so AI focuses
  // on what's new.
  const lastUpdate = existing.generatedAt?.toDate?.() || existing.generatedAt || null;
  const newDispatches = lastUpdate
    ? dispatches.filter(d => {
        const t = d.createdAt?.toDate?.() || d.createdAt;
        return t && t > lastUpdate;
      })
    : dispatches;

  const userContext = profileBlock(profile, displayName);
  const userMsg = `${userContext}

<their_goal>
Mark: ${northstar || '(none)'}
${milestone.isGoal ? 'Goal (top-level)' : 'Waypoint'}: ${milestone.title}
</their_goal>

<existing_roadmap>
${JSON.stringify({ headline: existing.headline, nodes: existing.nodes }, null, 2)}
</existing_roadmap>

<new_dispatches_since_last_update>
${newDispatches.length
  ? newDispatches.map(d => `- ${d.content}`).join('\n')
  : '(no new dispatches — they may have manually updated node statuses or just want a fresh look at next steps)'}
</new_dispatches_since_last_update>

<all_dispatches_for_context>
${dispatches.slice(0, 20).map(d => `- ${d.content}`).join('\n') || '(none yet)'}
</all_dispatches_for_context>

EVOLVE the roadmap (do not regenerate it from scratch). Rules:
1. KEEP the existing tree shape and all existing node ids — readers should recognize their map.
2. UPDATE node statuses based on dispatches: if they said "queried 5 agents" and a node was "query agents", mark it 'active' or 'done' as appropriate. Preserve their existing manual statuses.
3. ADD child action nodes under nodes where they've made progress — concrete next steps. (e.g. if they queried agents, add "send follow-ups in 2 weeks" as an action child.)
4. ADD child nodes to surface what new dispatches reveal — if they mentioned a new lead, contact, or constraint, reflect it as a new branch under the relevant parent.
5. Do NOT delete blocked nodes; if they've found ways around a blocker (per dispatches), add a child showing the workaround.
6. Refresh the headline if the strategic situation has shifted.
7. New node ids must not collide with existing ones (suffix .followup, .lead, etc.).

Use the emit_roadmap tool to return the FULL evolved roadmap.`;

  const resp = await callClaude({
    messages: [{ role: 'user', content: userMsg }],
    maxTokens: 6000,
    tools: [ROADMAP_TOOL],
  });
  const toolUse = (resp.content || []).find(b => b.type === 'tool_use' && b.name === 'emit_roadmap');
  if (!toolUse) throw new HttpsError('internal', 'AI did not return an evolved roadmap');

  const roadmap = {
    headline: toolUse.input.headline,
    nodes: toolUse.input.nodes,
    generatedAt: admin.firestore.FieldValue.serverTimestamp(),
    generatedFor: uid,
  };
  await db.doc(`cahoots/${cahootId}/milestones/${milestoneId}`).set({ roadmap }, { merge: true });
  return roadmap;
}

// Project tentative next moves under a selected node WITHOUT mutating the
// roadmap. Returns the proposed nodes; the client decides which (if any) to
// commit. We pass existing children so the AI doesn't propose duplicates.
const PROJECT_TOOL = {
  name: 'emit_next_moves',
  description: 'Emit 2-4 tentative concrete next-move nodes that would extend the selected path. Should be specific actions or sub-branches the user could take if they walked further down this branch. Do NOT duplicate moves the user has already considered (passed in as existing children).',
  input_schema: {
    type: 'object',
    properties: {
      moves: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: '2-6 word label.' },
            summary: { type: 'string', description: '1-2 sentences. Be specific to this user — name actual people, contacts, channels they could use.' },
            kind: { type: 'string', enum: ['sub', 'action'], description: "'action' for concrete this-week steps; 'sub' for branching sub-strategies." },
          },
          required: ['label', 'summary', 'kind'],
        },
      },
    },
    required: ['moves'],
  },
};

async function projectNextMovesImpl({ uid, cahootId, milestoneId, nodeId }) {
  const [profile, cahoot, milestone] = await Promise.all([
    loadProfile(uid),
    loadCahoot(cahootId, uid),
    loadMilestone(cahootId, milestoneId),
  ]);
  const existing = milestone.roadmap;
  if (!existing?.nodes?.length) throw new HttpsError('not-found', 'no roadmap');
  const target = existing.nodes.find(n => n.id === nodeId);
  if (!target) throw new HttpsError('not-found', 'node not found');

  // Walk up the chain to give the AI the full path context.
  const byId = new Map(existing.nodes.map(n => [n.id, n]));
  const chain = [];
  let cur = target;
  while (cur) {
    chain.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : null;
  }
  const existingChildren = existing.nodes.filter(n => n.parentId === nodeId);
  const attempts = target.attempts || [];

  const displayName = cahoot.memberDetails?.[uid]?.displayName;
  const northstar = cahoot.northstars?.[uid] || cahoot.northstars?.shared || '';
  const userContext = profileBlock(profile, displayName);

  const attemptsBlock = attempts.length
    ? `\n<what_theyve_already_tried_under_this_node>\n${attempts.map(a => `- ${a.content}`).join('\n')}\n</what_theyve_already_tried_under_this_node>\n\nThe next moves should pick up where these attempts left off — follow-ups, escalations, alternative routes if these stalled. Don't suggest anything they've already done.`
    : '';

  const userMsg = `${userContext}

<their_goal>
Mark: ${northstar || '(none)'}
${milestone.isGoal ? 'Goal (top-level)' : 'Waypoint'}: ${milestone.title}
</their_goal>

<path_so_far>
${chain.map((n, i) => `${'  '.repeat(i)}→ ${n.label} — ${n.summary}`).join('\n')}
</path_so_far>

<already_considered_under_this_node>
${existingChildren.length ? existingChildren.map(c => `- ${c.label}: ${c.summary}`).join('\n') : '(none)'}
</already_considered_under_this_node>${attemptsBlock}

If this person continues down the "${target.label}" path, what would the next 2-4 concrete moves be? These are tentative projections — the user is exploring what would happen if they went this way. Be specific to them: name actual people in their network, real publications, real platforms. No generic advice. Do NOT repeat anything in the "already considered" list.

Use the emit_next_moves tool.`;

  const resp = await callClaude({
    messages: [{ role: 'user', content: userMsg }],
    maxTokens: 2000,
    tools: [PROJECT_TOOL],
  });
  const toolUse = (resp.content || []).find(b => b.type === 'tool_use' && b.name === 'emit_next_moves');
  if (!toolUse) throw new HttpsError('internal', 'AI did not return moves');

  // Stamp ghost ids so the client can commit them by id later.
  const moves = (toolUse.input.moves || []).map((m, i) => ({
    ...m,
    id: `ghost-${nodeId}-${Date.now()}-${i}`,
    parentId: nodeId,
  }));
  return { moves };
}

// Commit a previously-projected ghost node into the saved roadmap.
async function commitNodeImpl({ uid, cahootId, milestoneId, node }) {
  if (!node?.label || !node?.parentId) {
    throw new HttpsError('invalid-argument', 'node missing label or parentId');
  }
  await loadCahoot(cahootId, uid);
  const milestone = await loadMilestone(cahootId, milestoneId);
  const existing = milestone.roadmap;
  if (!existing?.nodes?.length) throw new HttpsError('not-found', 'no roadmap');

  // Drop any client-supplied ghost id and assign a stable one.
  const existingIds = new Set(existing.nodes.map(n => n.id));
  let baseId = `${node.parentId}.${node.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30)}`;
  let id = baseId;
  let i = 2;
  while (existingIds.has(id)) { id = `${baseId}-${i++}`; }

  const newNode = {
    id,
    parentId: node.parentId,
    label: node.label,
    summary: node.summary || '',
    kind: node.kind || 'action',
    status: 'pending',
  };
  const updated = [...existing.nodes, newNode];
  await db.doc(`cahoots/${cahootId}/milestones/${milestoneId}`).set({
    roadmap: { ...existing, nodes: updated },
  }, { merge: true });
  return { node: newNode };
}

// Attach a dispatch (existing or newly-created) to a roadmap node as an
// "attempt" — what the user actually tried for that path. Pure data write.
async function attachAttemptImpl({ uid, cahootId, milestoneId, nodeId, dispatchId, dispatchContent }) {
  if (!dispatchId) throw new HttpsError('invalid-argument', 'dispatchId required');
  await loadCahoot(cahootId, uid);
  const milestone = await loadMilestone(cahootId, milestoneId);
  const existing = milestone.roadmap;
  if (!existing?.nodes?.length) throw new HttpsError('not-found', 'no roadmap');

  const updated = existing.nodes.map(n => {
    if (n.id !== nodeId) return n;
    const attempts = n.attempts || [];
    if (attempts.some(a => a.dispatchId === dispatchId)) return n; // already attached
    return {
      ...n,
      attempts: [
        ...attempts,
        {
          dispatchId,
          content: (dispatchContent || '').slice(0, 800),
          attachedAt: new Date().toISOString(),
        },
      ],
      // Mark active if it wasn't already done — they've actually tried it.
      status: n.status === 'done' ? 'done' : 'active',
    };
  });
  await db.doc(`cahoots/${cahootId}/milestones/${milestoneId}`).set({
    roadmap: { ...existing, nodes: updated },
  }, { merge: true });
  return { ok: true };
}

// Run a research / drafting task on behalf of the user. Uses Anthropic's
// server-side web_search tool so Claude can pull MSWLs, agent bios, recent
// deals, contact pages, etc. Posts the answer to the waypoint's chat thread
// as an assistant message tagged with `linkedNodeId` so the UI can offer a
// "turn into action nodes" button on it.
async function runAgentTaskImpl({ uid, cahootId, milestoneId, nodeId, userBrief }) {
  const [profile, cahoot, milestone] = await Promise.all([
    loadProfile(uid),
    loadCahoot(cahootId, uid),
    loadMilestone(cahootId, milestoneId),
  ]);
  const existing = milestone.roadmap;
  if (!existing?.nodes?.length) throw new HttpsError('not-found', 'no roadmap');
  const target = existing.nodes.find(n => n.id === nodeId);
  if (!target) throw new HttpsError('not-found', 'node not found');

  // Build the path chain so the agent has the strategic context.
  const byId = new Map(existing.nodes.map(n => [n.id, n]));
  const chain = [];
  let cur = target;
  while (cur) {
    chain.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : null;
  }
  const displayName = cahoot.memberDetails?.[uid]?.displayName;
  const northstar = cahoot.northstars?.[uid] || cahoot.northstars?.shared || '';
  const userContext = profileBlock(profile, displayName);

  const taskMsg = `${userContext}

<their_goal>
Mark: ${northstar || '(none)'}
${milestone.isGoal ? 'Goal (top-level)' : 'Waypoint'}: ${milestone.title}
</their_goal>

<path_so_far>
${chain.map((n, i) => `${'  '.repeat(i)}→ ${n.label} — ${n.summary}`).join('\n')}
</path_so_far>

<the_task_node>
Label: ${target.label}
Summary: ${target.summary}
${target.attempts?.length ? `\nWhat they've already tried under this node:\n${target.attempts.map(a => `- ${a.content}`).join('\n')}` : ''}
</the_task_node>

${userBrief ? `<their_specific_ask>\n${userBrief}\n</their_specific_ask>\n\n` : ''}You are the Cahoots agent. The user has asked you to ACTUALLY DO this task on their behalf. Read the node summary carefully and execute the research / drafting it implies.

If the task involves:
- "pull X's MSWL" or "research literary agents" → use web_search to find their public Manuscript Wish List (manuscriptwishlist.com), agency bio, recent sales (Publishers Marketplace fragments via Google), Twitter/X posts about what they're looking for. Synthesize what you find into a tight brief: who they are, what they want, recent deals, why they're a fit for THIS user.
- "find contact for X" → web_search for their public agency email, query form, agency address. If found, draft a query email tailored to this user's specifics (their book, their bio hooks).
- "draft email to X" → write the email. Use the user's profile (their actual book/work, their actual hooks, their voice if you can infer it).
- "research publishers" / "research venues" → similar — actually look stuff up.

When responding:
- Lead with the SUBSTANCE — the actual research findings, the actual draft. Not meta-commentary.
- Cite specific facts you found via web search (don't hallucinate). If you couldn't find something, say so directly.
- End with a short "next steps" stub if obvious follow-ups exist (you've found the agent's email — note that the user could send the draft now).
- Keep it scannable. Use light markdown. Lowercase first lines are fine.
- If something is paywalled (Publishers Marketplace deal data, etc.), note that explicitly.`;

  const c = client();
  const resp = await c.messages.create({
    model: MODEL,
    max_tokens: 4000,
    system: SYSTEM_PROMPT,
    tools: [{
      type: 'web_search_20250305',
      name: 'web_search',
      max_uses: 5,
    }],
    messages: [{ role: 'user', content: taskMsg }],
  });
  const text = textOf(resp);

  // Post the result into the waypoint's chat thread so it surfaces in the UI.
  await db.collection(`cahoots/${cahootId}/milestones/${milestoneId}/chat`).add({
    role: 'assistant',
    content: text,
    authorId: 'cahoots-ai',
    kind: 'agent_task',
    linkedNodeId: nodeId,
    linkedNodeLabel: target.label,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  return { ok: true };
}

const PROMOTE_TOOL = {
  name: 'emit_promoted_nodes',
  description: 'Extract concrete next-action nodes from the agent\'s research/draft. Each should be a specific, doable next step (file a query, send the draft, follow up in 2 weeks, etc.).',
  input_schema: {
    type: 'object',
    properties: {
      nodes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: '2-6 word label.' },
            summary: { type: 'string', description: '1-2 sentences. Be specific — name the person, the channel, the artifact.' },
            kind: { type: 'string', enum: ['action', 'sub'] },
          },
          required: ['label', 'summary', 'kind'],
        },
      },
    },
    required: ['nodes'],
  },
};

async function promoteToNodesImpl({ uid, cahootId, milestoneId, parentNodeId, content }) {
  if (!content) throw new HttpsError('invalid-argument', 'content required');
  await loadCahoot(cahootId, uid);
  const milestone = await loadMilestone(cahootId, milestoneId);
  if (!milestone.roadmap?.nodes?.find(n => n.id === parentNodeId)) {
    throw new HttpsError('not-found', 'parent node not found');
  }

  const userMsg = `Below is some research / drafting the agent did for the user. Extract 1-5 concrete NEXT-ACTION nodes from it that the user can do. Each should be a specific doable step (not "consider X" but "do X"). If the content is a draft email, include "send the email to [address]" as one. If it found contacts, include "follow up if no reply by [date]". Use the emit_promoted_nodes tool.

<content>
${content}
</content>`;

  const c = client();
  const resp = await c.messages.create({
    model: MODEL_FAST,
    max_tokens: 1500,
    messages: [{ role: 'user', content: userMsg }],
    tools: [PROMOTE_TOOL],
  });
  const toolUse = (resp.content || []).find(b => b.type === 'tool_use' && b.name === 'emit_promoted_nodes');
  if (!toolUse) throw new HttpsError('internal', 'AI did not return nodes');
  // Stamp parentId; the client will commit each via aiCommitNode.
  const nodes = (toolUse.input.nodes || []).map(n => ({ ...n, parentId: parentNodeId }));
  return { nodes };
}

// Brainstorm fresh ideas branching off a node, then post them as a chat
// message the user can review item-by-item. Each suggestion gets a stable id
// so the user can accept individual ones (each accept commits one child to
// the map and marks that suggestion accepted on the chat message).
const BRAINSTORM_TOOL = {
  name: 'emit_brainstorm',
  description: "Emit 3-6 fresh ideas branching off the selected node. Be wild and specific — go beyond the obvious. Don't repeat ideas already in the existing children.",
  input_schema: {
    type: 'object',
    properties: {
      headline: { type: 'string', description: "One short opening line, e.g. 'a few angles you haven't tried under this branch:'" },
      suggestions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            summary: { type: 'string' },
            kind: { type: 'string', enum: ['sub', 'action'] },
          },
          required: ['label', 'summary', 'kind'],
        },
      },
    },
    required: ['headline', 'suggestions'],
  },
};

async function brainstormFromNodeImpl({ uid, cahootId, milestoneId, nodeId }) {
  const [profile, cahoot, milestone] = await Promise.all([
    loadProfile(uid),
    loadCahoot(cahootId, uid),
    loadMilestone(cahootId, milestoneId),
  ]);
  const existing = milestone.roadmap;
  if (!existing?.nodes?.length) throw new HttpsError('not-found', 'no roadmap');
  const target = existing.nodes.find(n => n.id === nodeId);
  if (!target) throw new HttpsError('not-found', 'node not found');

  const byId = new Map(existing.nodes.map(n => [n.id, n]));
  const chain = [];
  let cur = target;
  while (cur) { chain.unshift(cur); cur = cur.parentId ? byId.get(cur.parentId) : null; }
  const childrenAlready = existing.nodes.filter(n => n.parentId === nodeId);

  const userContext = profileBlock(profile, cahoot.memberDetails?.[uid]?.displayName);
  const userMsg = `${userContext}

<their_goal>
${milestone.isGoal ? 'Goal' : 'Waypoint'}: ${milestone.title}
</their_goal>

<path_to_this_node>
${chain.map((n, i) => `${'  '.repeat(i)}→ ${n.label} — ${n.summary}`).join('\n')}
</path_to_this_node>

<children_already_under_this_node>
${childrenAlready.length ? childrenAlready.map(c => `- ${c.label}: ${c.summary}`).join('\n') : '(none)'}
</children_already_under_this_node>

Brainstorm 3-6 FRESH ideas branching off "${target.label}" — angles they haven't tried, weirder routes, leverage points specific to this person. Don't repeat what's already there. Be specific (real names, channels, contacts). Use emit_brainstorm.`;

  const resp = await callClaude({
    messages: [{ role: 'user', content: userMsg }],
    maxTokens: 2500,
    tools: [BRAINSTORM_TOOL],
  });
  const toolUse = (resp.content || []).find(b => b.type === 'tool_use' && b.name === 'emit_brainstorm');
  if (!toolUse) throw new HttpsError('internal', 'AI did not return brainstorm');

  const suggestions = (toolUse.input.suggestions || []).map((s, i) => ({
    ...s,
    id: `bs-${nodeId}-${Date.now()}-${i}`,
    parentId: nodeId,
    accepted: false,
  }));

  await db.collection(`cahoots/${cahootId}/milestones/${milestoneId}/chat`).add({
    role: 'assistant',
    content: toolUse.input.headline || '',
    authorId: 'cahoots-ai',
    kind: 'brainstorm',
    linkedNodeId: nodeId,
    linkedNodeLabel: target.label,
    suggestions,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  return { ok: true };
}

// Accept a single brainstormed suggestion: commit it as a child node AND
// mark that suggestion accepted on the chat message so the UI knows not to
// offer the "add" button again.
async function acceptBrainstormSuggestionImpl({ uid, cahootId, milestoneId, chatMsgId, suggestionId }) {
  await loadCahoot(cahootId, uid);
  const chatRef = db.doc(`cahoots/${cahootId}/milestones/${milestoneId}/chat/${chatMsgId}`);
  const chatSnap = await chatRef.get();
  if (!chatSnap.exists) throw new HttpsError('not-found', 'chat message not found');
  const msg = chatSnap.data();
  const sug = (msg.suggestions || []).find(s => s.id === suggestionId);
  if (!sug) throw new HttpsError('not-found', 'suggestion not found');
  if (sug.accepted) return { alreadyAccepted: true };

  // Commit the suggestion as a real child node.
  const milestone = await loadMilestone(cahootId, milestoneId);
  const existing = milestone.roadmap;
  const existingIds = new Set(existing.nodes.map(n => n.id));
  let baseId = `${sug.parentId}.${sug.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30)}`;
  let id = baseId;
  let i = 2;
  while (existingIds.has(id)) { id = `${baseId}-${i++}`; }
  const newNode = {
    id, parentId: sug.parentId, label: sug.label, summary: sug.summary,
    kind: sug.kind || 'action', status: 'pending',
  };
  await db.doc(`cahoots/${cahootId}/milestones/${milestoneId}`).set({
    roadmap: { ...existing, nodes: [...existing.nodes, newNode] },
  }, { merge: true });

  // Mark the suggestion accepted on the chat message so the button hides.
  const updatedSuggestions = msg.suggestions.map(s =>
    s.id === suggestionId ? { ...s, accepted: true, committedNodeId: id } : s
  );
  await chatRef.update({ suggestions: updatedSuggestions });
  return { node: newNode };
}

// Generic toggle of a boolean flag on a node — used for `pruned` and
// `accepted`. When pruning, the flag also propagates to all descendants in
// the rendering layer (handled client-side).
async function setNodeFlagImpl({ uid, cahootId, milestoneId, nodeId, flag, value }) {
  if (!['pruned', 'accepted'].includes(flag)) {
    throw new HttpsError('invalid-argument', `bad flag: ${flag}`);
  }
  await loadCahoot(cahootId, uid);
  const milestone = await loadMilestone(cahootId, milestoneId);
  const existing = milestone.roadmap;
  if (!existing?.nodes?.length) throw new HttpsError('not-found', 'no roadmap');
  const updated = existing.nodes.map(n => n.id === nodeId ? { ...n, [flag]: value } : n);
  await db.doc(`cahoots/${cahootId}/milestones/${milestoneId}`).set({
    roadmap: { ...existing, nodes: updated },
  }, { merge: true });
  return { ok: true };
}

// Direct write of node statuses — no AI call. Used when the user clicks a
// node to mark it pending/active/done themselves.
async function setNodeStatusImpl({ uid, cahootId, milestoneId, nodeId, status }) {
  if (!['pending', 'active', 'done'].includes(status)) {
    throw new HttpsError('invalid-argument', `bad status: ${status}`);
  }
  const milestone = await loadMilestone(cahootId, milestoneId);
  const existing = milestone.roadmap;
  if (!existing?.nodes?.length) throw new HttpsError('not-found', 'no roadmap');
  // Make sure the caller is a member (loadCahoot also throws on non-members).
  await loadCahoot(cahootId, uid);
  const updated = existing.nodes.map(n => n.id === nodeId ? { ...n, status } : n);
  await db.doc(`cahoots/${cahootId}/milestones/${milestoneId}`).set({
    roadmap: {
      ...existing,
      nodes: updated,
      // Don't bump generatedAt — this is a manual edit, not a regen.
    },
  }, { merge: true });
  return { ok: true };
}

async function chatImpl({ uid, cahootId, milestoneId, history, message }) {
  const [profile, cahoot] = await Promise.all([
    loadProfile(uid),
    loadCahoot(cahootId, uid),
  ]);
  let milestone = null;
  let dispatches = [];
  if (milestoneId) {
    milestone = await loadMilestone(cahootId, milestoneId);
    dispatches = await loadDispatchesForWaypoint(cahootId, milestoneId, uid);
  }
  const displayName = cahoot.memberDetails?.[uid]?.displayName;
  const northstar = cahoot.northstars?.[uid] || cahoot.northstars?.shared || '';

  const userContext = profileBlock(profile, displayName);
  const dispatchBlock = dispatches.length
    ? `\n<their_dispatches_on_this_waypoint>\n${dispatches.slice(0, 20).map(d => `- ${d.content}`).join('\n')}\n</their_dispatches_on_this_waypoint>`
    : '';
  const roadmapBlock = milestone?.roadmap
    ? `\n<current_roadmap>\nHeadline: ${milestone.roadmap.headline}\nPaths: ${milestone.roadmap.nodes.filter(n => n.kind === 'path').map(n => n.label).join(' | ')}\n</current_roadmap>`
    : '';

  const systemWithContext = `${SYSTEM_PROMPT}

${userContext}

<context>
Mark: ${northstar || '(none)'}
${milestone ? `Waypoint in focus: ${milestone.title}` : 'No specific waypoint — they may be reflecting broadly.'}
${roadmapBlock}
${dispatchBlock}
</context>

In chat, ask the question their friends won't. If a dispatch suggests they queried agents but you don't see follow-up dispatches, ASK what happened. Push them gently to take the next concrete action.`;

  // Cap history fed to the model so we don't blow context on long threads.
  // The full thread still persists in Firestore — we just don't send all of
  // it to the API.
  const cappedHistory = (history || []).slice(-30);
  const messages = [
    ...cappedHistory.map(m => ({ role: m.role, content: m.content })),
    { role: 'user', content: message },
  ];
  const resp = await callClaude({
    messages,
    system: systemWithContext,
    maxTokens: 1200,
  });
  const reply = textOf(resp);

  // Persist the assistant reply via admin SDK so it survives page reloads
  // and the partner can see it. (Firestore rules disallow non-self authorId
  // writes from the client, which is why we route this through the function.)
  if (milestoneId) {
    await db.collection(`cahoots/${cahootId}/milestones/${milestoneId}/chat`).add({
      role: 'assistant',
      content: reply,
      authorId: 'cahoots-ai',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }
  return { reply };
}

async function synthesizeProfileImpl({ uid }) {
  const profile = await loadProfile(uid);
  if (!profile.aboutMe && !profile.affiliations) {
    throw new HttpsError('failed-precondition', 'add some context first');
  }
  const userMsg = `Below is what someone has told me about themselves and their networks. Read it carefully and write 6-12 short observations that go BEYOND what they explicitly said — patterns, likely strengths, network leverage points they may have forgotten, possible directions or interests, things that would matter when helping them reach goals. Be specific, surprising, and useful — not generic. Lowercase, terse bullets.

<input>
${profileBlock(profile, profile.name)}
</input>

Write the observations as a markdown bulleted list, no preamble.`;
  const resp = await callClaude({
    messages: [{ role: 'user', content: userMsg }],
    maxTokens: 1500,
  });
  const text = textOf(resp);
  await db.doc(`users/${uid}/profile/me`).set({
    synthesizedIntelligence: text,
    synthesizedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });
  return { intelligence: text };
}

// ─── Single callable router ─────────────────────────────────────────────────

exports.cahootsAI = onCall(
  {
    secrets: [anthropicKey],
    region: 'us-central1',
    timeoutSeconds: 120,
    memory: '512MiB',
  },
  async (req) => {
    const uid = requireAuth(req);
    const { action, ...payload } = req.data || {};
    try {
      switch (action) {
        case 'generateRoadmap':
          return await generateRoadmapImpl({ uid, ...payload });
        case 'reviseRoadmap':
          return await reviseRoadmapImpl({ uid, ...payload });
        case 'evolveRoadmap':
          return await evolveRoadmapImpl({ uid, ...payload });
        case 'setNodeStatus':
          return await setNodeStatusImpl({ uid, ...payload });
        case 'projectNextMoves':
          return await projectNextMovesImpl({ uid, ...payload });
        case 'commitNode':
          return await commitNodeImpl({ uid, ...payload });
        case 'attachAttempt':
          return await attachAttemptImpl({ uid, ...payload });
        case 'runAgentTask':
          return await runAgentTaskImpl({ uid, ...payload });
        case 'promoteToNodes':
          return await promoteToNodesImpl({ uid, ...payload });
        case 'brainstormFromNode':
          return await brainstormFromNodeImpl({ uid, ...payload });
        case 'acceptBrainstormSuggestion':
          return await acceptBrainstormSuggestionImpl({ uid, ...payload });
        case 'setNodeFlag':
          return await setNodeFlagImpl({ uid, ...payload });
        case 'chat':
          return await chatImpl({ uid, ...payload });
        case 'synthesizeProfile':
          return await synthesizeProfileImpl({ uid });
        default:
          throw new HttpsError('invalid-argument', `unknown action: ${action}`);
      }
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      logger.error('cahootsAI error', { action, err: e.message, stack: e.stack });
      throw new HttpsError('internal', e.message || 'ai call failed');
    }
  }
);
