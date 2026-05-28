import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.jsx';
import { useUserCahoots } from '../../hooks/useCahoot.js';
import { signOut } from '../../firebase/auth.js';
import { createSoloCahoot } from '../../firebase/firestore.js';
import { subscribeProfile } from '../../firebase/profile.js';
import CahootCard from './CahootCard.jsx';
import Modal from '../shared/Modal.jsx';

function hasAnyAffiliation(aff) {
  if (!aff) return false;
  return !!(
    aff.highSchool || aff.college || aff.gradYear ||
    (aff.companies?.length) || (aff.clubs?.length) || (aff.cities?.length)
  );
}

export default function CahootLibrary() {
  const { user } = useAuth();
  const { cahoots, loading } = useUserCahoots(user?.uid);
  const navigate = useNavigate();

  const [profile, setProfile] = useState(null);
  const [soloOpen, setSoloOpen] = useState(false);
  const [soloTitle, setSoloTitle] = useState('');
  const [soloDesc, setSoloDesc] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!user) return;
    return subscribeProfile(user.uid, setProfile);
  }, [user]);

  const profileEmpty = profile && !profile.aboutMe && !hasAnyAffiliation(profile.affiliations);
  const atLimit = cahoots.length >= 5;

  async function handleCreateSolo() {
    if (!soloTitle.trim()) return;
    setCreating(true);
    try {
      const cahoot = await createSoloCahoot({
        userId: user.uid,
        userName: user.displayName || user.email,
        title: soloTitle.trim(),
        description: soloDesc.trim(),
      });
      navigate(`/cahoot/${cahoot.id}`);
    } catch (e) {
      alert(`couldn't create: ${e.message}`);
      setCreating(false);
    }
  }

  if (loading) return <div style={{ textAlign: 'center', paddingTop: 80, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>…</div>;

  return (
    <div className="layout">
      <div className="library-header" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div>
          <h1 className="library-title">Cahoots</h1>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
            {cahoots.length === 0 ? 'a place to plot, with the agent or with people.' : `${cahoots.length} active plot${cahoots.length > 1 ? 's' : ''}.`}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => navigate('/me')}
            title="brief the cahoots agent on you"
            style={{ color: profileEmpty ? 'var(--text-muted)' : 'var(--accent)' }}
          >
            ✦ about you
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => signOut()}>out</button>
        </div>
      </div>

      {/* Profile completion banner */}
      {profileEmpty && (
        <div
          onClick={() => navigate('/me')}
          style={{
            marginTop: 20,
            padding: '14px 18px',
            background: 'var(--accent-dim)',
            border: '1px solid var(--accent)',
            borderRadius: 'var(--radius)',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            cursor: 'pointer',
            gap: 16,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, color: 'var(--text)', marginBottom: 2 }}>
              ✦ brief the agent on you first
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5 }}>
              the more it knows about your context, networks, and history, the better it can plot specific moves toward your goals.
            </div>
          </div>
          <span style={{ fontSize: 11, color: 'var(--accent)', whiteSpace: 'nowrap' }}>add context →</span>
        </div>
      )}

      {/* Primary CTAs */}
      <div style={{
        marginTop: 28, marginBottom: 8,
        display: 'flex', gap: 12, alignItems: 'stretch',
      }}>
        <button
          onClick={() => !atLimit && setSoloOpen(true)}
          disabled={atLimit}
          style={{
            flex: 2,
            padding: '20px 22px',
            background: 'var(--accent)',
            color: 'var(--bg)',
            borderRadius: 'var(--radius)',
            textAlign: 'left',
            cursor: atLimit ? 'default' : 'pointer',
            opacity: atLimit ? 0.5 : 1,
            transition: 'background 0.15s',
            fontFamily: 'var(--font-mono)',
          }}
          onMouseEnter={e => { if (!atLimit) e.currentTarget.style.background = '#BF94F0'; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'var(--accent)'; }}
        >
          <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>
            + brainstorm a goal
          </div>
          <div style={{ fontSize: 11, opacity: 0.85, lineHeight: 1.4 }}>
            scheme with the agent solo. add a partner later if you want.
          </div>
        </button>
        <button
          onClick={() => !atLimit && navigate('/create')}
          disabled={atLimit}
          style={{
            flex: 1,
            padding: '20px 22px',
            background: 'var(--bg-2)',
            color: 'var(--text-dim)',
            border: '1px solid var(--divider-2)',
            borderRadius: 'var(--radius)',
            textAlign: 'left',
            cursor: atLimit ? 'default' : 'pointer',
            opacity: atLimit ? 0.5 : 1,
            fontFamily: 'var(--font-mono)',
          }}
        >
          <div style={{ fontSize: 13, marginBottom: 4, color: 'var(--text)' }}>
            + plot with a partner
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
            invite someone to chase the same mark, or hold each other to it.
          </div>
        </button>
      </div>

      {atLimit && (
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 14, fontStyle: 'italic' }}>
          you're already in 5 cahoots. finish one before starting another.
        </p>
      )}

      {cahoots.length === 0 ? (
        <div style={{ paddingTop: 40, textAlign: 'center' }}>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
            no plots yet. start one above.
          </p>
        </div>
      ) : (
        <div className="library-grid">
          {cahoots.map(c => <CahootCard key={c.id} cahoot={c} />)}
        </div>
      )}

      {soloOpen && (
        <Modal
          title="what are you trying to do?"
          onClose={() => setSoloOpen(false)}
          footer={
            <>
              <button className="btn btn-ghost btn-sm" onClick={() => setSoloOpen(false)}>cancel</button>
              <button
                className="btn btn-primary btn-sm"
                onClick={handleCreateSolo}
                disabled={!soloTitle.trim() || creating}
              >
                {creating ? '…' : 'start brainstorming'}
              </button>
            </>
          }
        >
          <div className="form-field">
            <label className="form-label">the goal</label>
            <input
              className="form-input"
              value={soloTitle}
              onChange={e => setSoloTitle(e.target.value)}
              placeholder="publish my book / get a job at X / move to lisbon"
              autoFocus
              onKeyDown={e => { if (e.key === 'Enter' && soloTitle.trim()) handleCreateSolo(); }}
            />
          </div>
          <div className="form-field">
            <label className="form-label">a bit more <span className="muted">(optional)</span></label>
            <textarea
              className="form-input"
              value={soloDesc}
              onChange={e => setSoloDesc(e.target.value)}
              placeholder="anything that gives the agent context — what kind, by when, what you've already tried"
              rows={3}
              style={{ resize: 'vertical', fontFamily: 'var(--font-mono)' }}
            />
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
            you can add waypoints (sub-goals) once you're inside, then plot the paths to each.
          </div>
        </Modal>
      )}
    </div>
  );
}
