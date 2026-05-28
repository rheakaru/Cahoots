import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.jsx';
import { useCahoot } from '../../hooks/useCahoot.js';
import { useLogs } from '../../hooks/useLogs.js';
import { signInWithGoogle } from '../../firebase/auth.js';

function timeAgo(ts) {
  if (!ts) return '';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60)    return 'just now';
  if (diff < 3600)  return `${Math.floor(diff/60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff/3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff/86400)}d ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function EmbedCahoot() {
  const { id } = useParams();
  const { user, loading: authLoading } = useAuth();
  // Subscribe regardless of auth — public cahoots are readable by anyone;
  // private cahoots will hit permission-denied and we fall through to sign-in.
  const { cahoot, loading, error } = useCahoot(id);
  const { logs } = useLogs(id);
  const [signInError, setSignInError] = useState(null);
  const [signingIn, setSigningIn] = useState(false);

  const appOrigin = window.location.origin;
  const openInApp = (path) => window.open(`${appOrigin}${path}`, '_blank', 'noopener');

  async function handleSignIn() {
    setSignInError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (e) {
      // Popup blockers or third-party policy can block signInWithPopup in
      // an iframe. Offer the open-in-tab escape hatch.
      setSignInError(e?.message || 'sign-in failed. try opening cahoots in a new tab.');
    } finally {
      setSigningIn(false);
    }
  }

  if (authLoading || loading) {
    return <div className="embed-root embed-center">…</div>;
  }

  // No cahoot + permission denied → private cahoot, viewer needs to sign in (or isn't a member).
  if (!cahoot) {
    const needsAuth = !user && error;
    return (
      <div className="embed-root embed-center">
        <div style={{ textAlign: 'center', maxWidth: 260 }}>
          <div style={{ marginBottom: 12, color: 'var(--text-dim)' }}>
            {needsAuth
              ? 'sign in to view this cahoot'
              : user
                ? "you're not part of this cahoot."
                : 'not found.'}
          </div>
          {needsAuth && (
            <>
              <button
                className="btn btn-primary btn-sm"
                onClick={handleSignIn}
                disabled={signingIn}
                style={{ marginBottom: 8 }}
              >
                {signingIn ? 'signing in…' : 'sign in with google'}
              </button>
              {signInError && (
                <div style={{ fontSize: 11, color: '#e08080', marginBottom: 8 }}>
                  {signInError}
                </div>
              )}
              <div>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => openInApp(`/cahoot/${id}`)}
                  style={{ fontSize: 11 }}
                >
                  or open in cahoots ↗
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const isMember = user && cahoot.members?.includes(user.uid);
  const isPublic = cahoot.publicEmbed === true;

  // Public cahoot viewed unauth, or member viewing their own cahoot — both render content.
  if (!isMember && !isPublic) {
    return (
      <div className="embed-root embed-center">
        <div style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
          you're not part of this cahoot.
        </div>
      </div>
    );
  }

  const isShared = cahoot.type === 'shared';
  const partnerIds = cahoot.members.filter(uid => uid !== user?.uid);
  const northstar = isShared
    ? cahoot.northstars?.shared
    : (user ? cahoot.northstars?.[user.uid] : cahoot.northstars?.[cahoot.members[0]]);
  const northstarLabel = isShared ? 'the mark' : (isMember ? 'your mark' : 'the mark');
  const recent = logs.slice(0, 3);

  return (
    <div className="embed-root">
      <div className="embed-header">
        <button
          className="embed-title"
          onClick={() => openInApp(`/cahoot/${id}`)}
          title="open in cahoots"
        >
          {cahoot.name || 'cahoot'} ↗
        </button>
        {isMember && (
          <button
            className="embed-dispatch-btn"
            onClick={() => openInApp(`/cahoot/${id}?dispatch=1`)}
            title="file a dispatch"
          >
            + dispatch
          </button>
        )}
      </div>

      <div className="embed-northstar" onClick={() => openInApp(`/cahoot/${id}${isMember ? '?dispatch=1' : ''}`)}>
        <div className="embed-label">{northstarLabel}</div>
        <div className="embed-northstar-title">
          {northstar?.title || <span style={{ color: 'var(--text-muted)' }}>(no mark yet)</span>}
        </div>
      </div>

      {!isShared && partnerIds.length > 0 && (
        <div className="embed-partners">
          <div className="embed-label">partners</div>
          <div className="embed-partner-list">
            {partnerIds.map(uid => {
              const d = cahoot.memberDetails?.[uid];
              const name = d?.displayName || 'partner';
              const initial = name[0].toUpperCase();
              return (
                <button
                  key={uid}
                  className="embed-partner"
                  onClick={() => openInApp(`/cahoot/${id}?view=${uid}`)}
                  title={`see ${name}'s updates`}
                >
                  <span className="embed-partner-avatar">{initial}</span>
                  <span className="embed-partner-name">{name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="embed-dispatches">
        <div className="embed-label">recent dispatches</div>
        {recent.length === 0 ? (
          <div className="embed-empty">nothing filed yet.</div>
        ) : recent.map(log => {
          const author = cahoot.memberDetails?.[log.authorId];
          const name = author?.displayName || 'unknown';
          return (
            <div
              key={log.id}
              className="embed-log"
              onClick={() => openInApp(`/cahoot/${id}?view=${log.authorId}`)}
            >
              <div className="embed-log-meta">
                <span>{name}</span>
                <span>{timeAgo(log.createdAt)}</span>
              </div>
              <div className="embed-log-content">{log.content}</div>
            </div>
          );
        })}
      </div>

      <style>{`
        html, body, #root { background: var(--bg); }
        .embed-root {
          font-family: var(--font-mono);
          color: var(--text);
          padding: 12px 14px;
          min-height: 100vh;
          font-size: 13px;
        }
        .embed-center { display: flex; align-items: center; justify-content: center; }
        .embed-header {
          display: flex; align-items: center; justify-content: space-between;
          margin-bottom: 12px;
          gap: 8px;
        }
        .embed-title {
          font-family: var(--font-serif);
          font-size: 15px;
          color: var(--text);
          background: none;
          padding: 0;
        }
        .embed-title:hover { color: var(--accent); }
        .embed-dispatch-btn {
          font-size: 11px;
          color: var(--accent);
          border: 1px solid var(--divider-2);
          padding: 4px 8px;
          border-radius: var(--radius);
        }
        .embed-dispatch-btn:hover {
          background: var(--accent-dim);
          border-color: var(--accent);
        }
        .embed-label {
          font-size: 10px;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: var(--text-muted);
          margin-bottom: 6px;
        }
        .embed-northstar {
          padding: 10px;
          border: 1px solid var(--divider);
          border-radius: var(--radius);
          margin-bottom: 12px;
          cursor: pointer;
        }
        .embed-northstar:hover { border-color: var(--accent); }
        .embed-northstar-title {
          font-family: var(--font-serif);
          font-size: 14px;
          color: var(--text);
        }
        .embed-partners { margin-bottom: 12px; }
        .embed-partner-list { display: flex; gap: 6px; flex-wrap: wrap; }
        .embed-partner {
          display: flex; align-items: center; gap: 6px;
          padding: 4px 8px 4px 4px;
          border: 1px solid var(--divider);
          border-radius: 999px;
          font-size: 12px;
          color: var(--text-dim);
        }
        .embed-partner:hover {
          border-color: var(--accent);
          color: var(--text);
        }
        .embed-partner-avatar {
          width: 20px; height: 20px; border-radius: 50%;
          background: var(--accent-dim);
          color: var(--accent);
          display: inline-flex; align-items: center; justify-content: center;
          font-size: 10px;
        }
        .embed-log {
          padding: 8px 0;
          border-top: 1px solid var(--divider);
          cursor: pointer;
        }
        .embed-log:hover .embed-log-content { color: var(--text); }
        .embed-log-meta {
          display: flex; justify-content: space-between;
          font-size: 10px; color: var(--text-muted);
          margin-bottom: 3px;
        }
        .embed-log-content {
          font-size: 12px;
          color: var(--text-dim);
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .embed-empty {
          font-size: 12px;
          color: var(--text-muted);
          font-style: italic;
        }
      `}</style>
    </div>
  );
}
