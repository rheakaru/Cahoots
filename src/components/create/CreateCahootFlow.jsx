import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.jsx';
import { createCahoot } from '../../firebase/firestore.js';

export default function CreateCahootFlow() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [type, setType] = useState('');
  const [maxMembers, setMaxMembers] = useState(2);
  const [northstarTitle, setNorthstarTitle] = useState('');
  const [northstarDesc, setNorthstarDesc] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  async function handleCreate() {
    setLoading(true);
    const northstars = type === 'shared'
      ? { shared: { title: northstarTitle, description: northstarDesc } }
      : { [user.uid]: { title: northstarTitle, description: northstarDesc } };

    const cahoot = await createCahoot({
      type,
      maxMembers,
      northstars,
      createdBy: user.uid,
      creatorName: user.displayName || user.email,
    });
    setResult(cahoot);
    setStep(3);
    setLoading(false);
  }

  function copy() {
    navigator.clipboard.writeText(`${window.location.origin}/join/${result.code}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const spotsLeft = (type === 'shared' ? 2 : maxMembers) - 1;

  return (
    <div className="create-screen">
      <div className="create-box">
        <button className="btn btn-ghost btn-sm" style={{ marginBottom: 24 }} onClick={() => step > 1 && step < 3 ? setStep(s => s - 1) : navigate('/')}>
          ← {step < 3 ? 'back' : 'home'}
        </button>

        {/* Step 1 */}
        {step === 1 && (
          <>
            <div className="create-step-label">step 1 of 3</div>
            <h2 className="create-title">what kind of plot is this?</h2>
            <div className="type-options">
              <div
                className={`type-option ${type === 'shared' && maxMembers === 2 ? 'selected' : ''}`}
                onClick={() => { setType('shared'); setMaxMembers(2); }}
              >
                <div className="type-option-title">one mark, two of you</div>
                <div className="type-option-sub">one goal, chased together</div>
              </div>
              <div
                className={`type-option ${type === 'shared' && maxMembers === 3 ? 'selected' : ''}`}
                onClick={() => { setType('shared'); setMaxMembers(3); }}
              >
                <div className="type-option-title">one mark, three of you</div>
                <div className="type-option-sub">one goal, three people chasing it together</div>
              </div>
              <div
                className={`type-option ${type === 'parallel' && maxMembers === 2 ? 'selected' : ''}`}
                onClick={() => { setType('parallel'); setMaxMembers(2); }}
              >
                <div className="type-option-title">your trails, your witness</div>
                <div className="type-option-sub">two people, each with their own mark — keeping each other honest</div>
              </div>
              <div
                className={`type-option ${type === 'parallel' && maxMembers === 3 ? 'selected' : ''}`}
                onClick={() => { setType('parallel'); setMaxMembers(3); }}
              >
                <div className="type-option-title">three trails, one pact</div>
                <div className="type-option-sub">three people, each with their own mark — witness each other</div>
              </div>
            </div>
            <button className="btn btn-primary" disabled={!type} onClick={() => setStep(2)}>continue</button>
          </>
        )}

        {/* Step 2 */}
        {step === 2 && (
          <>
            <div className="create-step-label">step 2 of 3</div>
            <h2 className="create-title">
              {type === 'shared' ? "what's the shared mark?" : "what's your mark?"}
            </h2>
            {type === 'parallel' && (
              <p style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 20, lineHeight: 1.5, fontFamily: 'var(--font-serif)', fontStyle: 'italic' }}>
                {maxMembers === 3 ? 'the other two set theirs when they join.' : 'your person sets theirs when they join.'}
              </p>
            )}
            {type === 'shared' && maxMembers === 3 && (
              <p style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 20, lineHeight: 1.5, fontFamily: 'var(--font-serif)', fontStyle: 'italic' }}>
                this is the mark all three of you are chasing.
              </p>
            )}
            <div className="form-field">
              <label className="form-label">the mark</label>
              <input
                className="form-input"
                value={northstarTitle}
                onChange={e => setNorthstarTitle(e.target.value)}
                placeholder="what you're aiming at"
                autoFocus
              />
            </div>
            <div className="form-field">
              <label className="form-label">more detail <span style={{ color: 'var(--text-muted)' }}>(optional)</span></label>
              <textarea
                className="form-input"
                value={northstarDesc}
                onChange={e => setNorthstarDesc(e.target.value)}
                placeholder="what does getting there look like?"
                rows={3}
                style={{ resize: 'vertical' }}
              />
            </div>
            <button
              className="btn btn-primary"
              disabled={!northstarTitle.trim() || loading}
              onClick={handleCreate}
            >
              {loading ? '…' : 'set the mark'}
            </button>
          </>
        )}

        {/* Step 3 */}
        {step === 3 && result && (
          <>
            <div className="create-step-label">step 3 of 3</div>
            <h2 className="create-title">the plot is set.</h2>
            <p style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 8, lineHeight: 1.5 }}>
              {spotsLeft === 1
                ? "send this to your person. they'll know what to do."
                : `send this to your two people. they each join with the same link.`}
            </p>

            <div className="invite-code-box">
              <div className="invite-code">{result.inviteCode}</div>
              <div className="invite-hint">{window.location.origin}/join/{result.inviteCode}</div>
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn btn-primary" onClick={copy} style={{ flex: 1, justifyContent: 'center' }}>
                {copied ? 'copied ✓' : 'copy link'}
              </button>
              <button className="btn btn-ghost" onClick={() => navigate(`/cahoot/${result.id}`)}>
                enter
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
