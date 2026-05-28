import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.jsx';
import { getInvite, joinCahoot } from '../../firebase/firestore.js';

export default function JoinCahoot() {
  const { code } = useParams();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [invite, setInvite] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [northstarTitle, setNorthstarTitle] = useState('');
  const [northstarDesc, setNorthstarDesc] = useState('');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    getInvite(code.toUpperCase()).then(data => {
      if (!data) { setError('this code doesn\'t exist.'); setLoading(false); return; }
      const maxMembers = data.maxMembers ?? 2;
      const memberCount = data.memberCount ?? 1;
      if (data.isFull || memberCount >= maxMembers) {
        setError('this plot is already full.');
        setLoading(false);
        return;
      }
      setInvite(data);
      setLoading(false);
    }).catch(() => { setError('code not found.'); setLoading(false); });
  }, [code]);

  async function handleJoin() {
    if (!user) return;
    setJoining(true);
    const partnerNorthstar = invite.type === 'parallel' && northstarTitle.trim()
      ? { title: northstarTitle.trim(), description: northstarDesc.trim() }
      : null;
    await joinCahoot(
      invite.cahootId,
      user.uid,
      user.displayName || user.email,
      partnerNorthstar,
      code.toUpperCase(),
      invite.memberCount ?? 1,
      invite.maxMembers ?? 2,
    );
    navigate(`/cahoot/${invite.cahootId}`, { state: { newJoiner: true } });
  }

  if (authLoading || loading) {
    return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>…</div>;
  }

  if (!user) {
    return (
      <div className="join-screen">
        <div className="join-box">
          <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: 28, marginBottom: 12 }}>Cahoots</h1>
          <p style={{ color: 'var(--text-dim)', marginBottom: 32, lineHeight: 1.5 }}>
            you've been invited into a plot. sign in first, then you'll be taken right back here.
          </p>
          <Link to={`/auth?return=/join/${code}`} className="btn btn-primary">sign in to continue</Link>
        </div>
      </div>
    );
  }

  if (error || !invite) {
    return (
      <div className="join-screen">
        <div className="join-box">
          <p style={{ color: 'var(--text-dim)', marginBottom: 24 }}>{error || 'something went wrong.'}</p>
          <button className="btn btn-ghost" onClick={() => navigate('/')}>go home</button>
        </div>
      </div>
    );
  }

  const northstar = invite.type === 'shared'
    ? invite.northstars?.shared?.title
    : invite.northstars?.[Object.keys(invite.northstars || {})[0]]?.title;

  const spotsLeft = (invite.maxMembers ?? 2) - (invite.memberCount ?? 1);

  return (
    <div className="join-screen">
      <div className="join-box">
        <div className="create-step-label" style={{ marginBottom: 16 }}>you've been pulled in</div>
        <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: 24, color: 'var(--text)', marginBottom: 8 }}>
          {invite.creatorName} wants you in their cahoots.
        </h2>
        {spotsLeft === 1 && (invite.maxMembers ?? 2) === 3 && (
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 16 }}>
            one spot taken, one more to go after you.
          </p>
        )}

        <div className="join-preview">
          <div className="join-preview-label">
            {invite.type === 'shared' ? 'the shared mark' : `${invite.creatorName}'s mark`}
          </div>
          <div className="join-preview-northstar">{northstar || <span style={{ color: 'var(--text-muted)' }}>the mark will be set once you're in</span>}</div>
        </div>

        {invite.type === 'parallel' && (
          <div style={{ marginBottom: 24 }}>
            <p style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 16, lineHeight: 1.5, fontFamily: 'var(--font-serif)', fontStyle: 'italic' }}>
              this is a parallel plot — you each have your own mark. what's yours?
            </p>
            <div className="form-field">
              <label className="form-label">your mark</label>
              <input
                className="form-input"
                value={northstarTitle}
                onChange={e => setNorthstarTitle(e.target.value)}
                placeholder="what you're aiming at"
                autoFocus
              />
            </div>
            <div className="form-field">
              <label className="form-label">detail <span style={{ color: 'var(--text-muted)' }}>(optional)</span></label>
              <textarea
                className="form-input"
                value={northstarDesc}
                onChange={e => setNorthstarDesc(e.target.value)}
                placeholder="what does getting there look like?"
                rows={2}
                style={{ resize: 'vertical' }}
              />
            </div>
          </div>
        )}

        <button
          className="btn btn-primary"
          onClick={handleJoin}
          disabled={joining || (invite.type === 'parallel' && !northstarTitle.trim())}
        >
          {joining ? '…' : "i'm in"}
        </button>
      </div>
    </div>
  );
}
