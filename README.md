# Cahoots

> *for you and your person.*

Cahoots is a small-group collaboration app for working toward a shared (or parallel) goal with someone you trust. Two co-conspirators set a *northstar*, break it into *waypoints*, and file *dispatches* as they make moves. An AI co-pilot — built on Claude — helps draft the roadmap, brainstorm next moves, and keep the plot honest as reality changes.

It's a journal, a roadmap, and a thinking partner — designed for two.

---

## What it does

A **Cahoot** is a shared plot between two (or a small group of) members. Each cahoot has:

- **A northstar** — the goal you're working toward. Can be *shared* (one northstar both of you share) or *parallel* (each member has their own northstar, but you're holding each other accountable).
- **Waypoints** — milestones on the way to the northstar. Each waypoint gets its own AI-assisted strategy page.
- **A plot** — for each waypoint, an interactive node-graph (powered by React Flow) the AI generates, where each node is a concrete sub-step. Members can mark nodes as `pending` / `active` / `done`, evolve the roadmap as new information arrives, and attach completed work back to the node that motivated it.
- **A dispatch feed** — append-only log of updates, reflections, and progress notes from members. Reactions, comments, and a "recent dispatches" view keep the back-and-forth alive without the chat-app whiplash.
- **A shared calendar** — overview of milestone dates across the cahoot.
- **An invite link** — anyone with the code can preview the cahoot and join.
- **An optional public embed** — a read-only iframe view at `/embed/:id` for cahoots you want to share publicly.

When a member files a dispatch, the other member gets a (rate-limited, max once per 12h per author) email nudge so the conversation keeps moving even when neither person has the app open.

### The AI co-pilot

Every waypoint has an AI agent (Claude) that knows the cahoot's context — northstars, recent dispatches, the current roadmap, and each member's private profile. It exposes a small set of structured actions:

| Action | What it does |
|---|---|
| `generateRoadmap` | First-time roadmap for a waypoint — produces a connected graph of nodes. |
| `reviseRoadmap` | Edit a specific node based on member feedback or a "this is blocked because…" signal. |
| `evolveRoadmap` | Re-plan the whole graph based on what's been learned since it was last drawn. |
| `projectNextMoves` | Suggest the next 1–3 nodes branching off a given node. |
| `commitNode` | Member writes a node by hand; AI cleans it up and slots it into the graph. |
| `attachAttempt` | Link an existing dispatch to the node it was an attempt at. |
| `runAgentTask` | Open-ended task: "the AI does the next step" for a node, returning a draft for the member to refine. |
| `promoteToNodes` | Take freeform text (e.g. from a dispatch) and turn it into one or more graph nodes. |
| `brainstormFromNode` | Spawn a chat thread off a node to explore options before committing to a path. |
| `acceptBrainstormSuggestion` | Promote a brainstormed option back into the graph as a real node. |
| `setNodeStatus` / `setNodeFlag` | Lifecycle and metadata updates. |
| `chat` | Per-node chat thread shared with all cahoot members (so partners can see the strategy chat, not just the conclusions). |
| `synthesizeProfile` | Distill a member's About-Me + activity into a private intelligence brief the agent can use to ground its suggestions. |

All AI calls run in a single `cahootsAI` Cloud Function so the Anthropic API key never touches the client.

---

## Stack

- **Frontend:** React 18 + Vite, React Router, [@xyflow/react](https://reactflow.dev/) for the plot graph.
- **Auth:** Firebase Auth (Google sign-in).
- **Database:** Cloud Firestore. Security rules ([firestore.rules](firestore.rules)) enforce per-cahoot membership; `publicEmbed` flag opens read-only access to a cahoot for the embeddable view.
- **Functions:** Firebase Cloud Functions (Node 20).
  - `cahootsAI` — single callable that fans out to all AI actions above, gated by Firebase Auth.
  - `notifyPartnerOnDispatch` — Firestore-triggered email via Gmail/Nodemailer when a new dispatch is filed, rate-limited per author.
- **AI:** Anthropic Claude (`claude-opus-4-5` for main reasoning, `claude-haiku-4-5` for lighter calls). Key stored in Firebase Secret Manager (`ANTHROPIC_API_KEY`), never in code.
- **Hosting:** Firebase Hosting.

---

## Project layout

```
.
├── src/
│   ├── App.jsx                          # Routes
│   ├── main.jsx
│   ├── firebase/
│   │   ├── config.js                    # Firebase init (reads from VITE_ env)
│   │   ├── auth.js                      # Google sign-in helpers
│   │   ├── firestore.js                 # CRUD: cahoots, milestones, logs, reactions
│   │   ├── ai.js                        # Client wrappers around the cahootsAI callable
│   │   └── profile.js                   # About-me + private profile reads
│   ├── hooks/
│   │   ├── useAuth.jsx                  # Auth state + provider
│   │   ├── useCahoot.js                 # Single-cahoot live subscription
│   │   ├── useMilestones.js             # Waypoints under a cahoot
│   │   └── useLogs.js                   # Dispatch feed
│   ├── components/
│   │   ├── auth/AuthScreen.jsx          # Google sign-in
│   │   ├── library/                     # Cahoot list / cards (home)
│   │   ├── create/CreateCahootFlow.jsx  # 3-step new-cahoot wizard
│   │   ├── join/JoinCahoot.jsx          # Invite-code landing page
│   │   ├── cahoot/                      # Detail view, dispatch feed, milestones, calendar, embed
│   │   ├── scheme/PlotPage.jsx          # The React Flow plot — the heart of the app
│   │   ├── profile/AboutMePage.jsx
│   │   └── shared/                      # Modal, Drawer, TourTooltip
│   └── styles/
├── functions/
│   ├── index.js                         # notifyPartnerOnDispatch + cahootsAI export
│   └── cahootsAI.js                     # All AI actions, in one callable
├── public/                              # icons + webmanifest
├── firebase.json                        # Hosting + functions config
├── firestore.rules                      # Membership-gated read/write rules
├── firestore.indexes.json
└── vite.config.js
```

---

## Running it locally

You'll need:
- Node 20+
- A Firebase project (free Spark tier works for everything except outbound Gmail — Cloud Functions outbound networking needs Blaze)
- An Anthropic API key

### 1. Install

```bash
npm install
cd functions && npm install && cd ..
```

### 2. Configure Firebase

Create your own Firebase project at [console.firebase.google.com](https://console.firebase.google.com), then in the project root create `.env`:

```bash
VITE_FIREBASE_API_KEY=your-firebase-web-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

Update `.firebaserc` with your project ID.

Enable in the Firebase console:
- **Authentication** → Google provider
- **Firestore** → in production mode (rules are already set in `firestore.rules`)
- **Functions** → requires Blaze plan if you want the email notifier

### 3. Set secrets for the functions

```bash
firebase functions:secrets:set ANTHROPIC_API_KEY    # for the cahootsAI agent
firebase functions:secrets:set EMAIL_USER           # Gmail address for partner notifications
firebase functions:secrets:set EMAIL_PASS           # Gmail app password
```

`EMAIL_USER` / `EMAIL_PASS` are only needed if you want the `notifyPartnerOnDispatch` email feature. Use a [Gmail App Password](https://support.google.com/accounts/answer/185833), not your real password.

### 4. Dev

```bash
npm run dev                    # Vite dev server
firebase emulators:start       # optional: local Firebase emulators
```

### 5. Deploy

```bash
npm run build
firebase deploy
```

---

## Security model

- **Firebase web API key in `.env` is not actually secret** — Firebase web keys are public identifiers, embedded in any deployed web app. The real security is in `firestore.rules` (membership-gated reads/writes) and the Auth → Authorized Domains list. Don't worry if a Firebase web `apiKey` shows up in your bundle.
- **The Anthropic key IS secret** — it's only ever read via `defineSecret('ANTHROPIC_API_KEY')` inside the `cahootsAI` Cloud Function. Clients call the function with their Firebase Auth token; the key never reaches the browser.
- **Per-cahoot membership** — every Firestore read/write under `/cahoots/{id}/...` checks that `request.auth.uid` is in `members[]`. The only exceptions: invite codes (publicly readable so you can preview before joining) and cahoots with `publicEmbed: true` (which trade write privacy for a shareable read-only view).

---

## Status

Cahoots is a personal project — published here as a reference and a working example of a small but feature-complete Firebase + Claude app. Not currently accepting external contributions, but feel free to fork it for your own two-person plots.
