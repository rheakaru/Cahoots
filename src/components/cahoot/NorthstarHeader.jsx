import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Modal from '../shared/Modal.jsx';
import { updateNorthstar, ensureGoalMilestone, GOAL_MILESTONE_ID } from '../../firebase/firestore.js';

export default function NorthstarHeader({ cahootId, northstar, label, isOwn, isShared, userId }) {
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(northstar?.title || '');
  const [desc, setDesc] = useState(northstar?.description || '');
  const [saving, setSaving] = useState(false);
  const [opening, setOpening] = useState(false);

  async function handleSave() {
    setSaving(true);
    await updateNorthstar(cahootId, userId, { title, description: desc }, isShared);
    setSaving(false);
    setEditing(false);
  }

  async function handlePlotGoal() {
    if (!northstar?.title) return;
    setOpening(true);
    try {
      await ensureGoalMilestone(cahootId, userId, {
        title: northstar.title,
        description: northstar.description || '',
      });
      navigate(`/cahoot/${cahootId}/waypoint/${GOAL_MILESTONE_ID}/plot`);
    } catch (e) {
      alert(`couldn't open: ${e.message}`);
      setOpening(false);
    }
  }

  // Show the "plot the goal" affordance only when there is a goal AND only on
  // the user's own column (or in shared/solo mode where it's everyone's goal).
  const canPlotGoal = !!northstar?.title && (isShared || isOwn);

  return (
    <div style={{ marginBottom: 28 }}>
      <div className="northstar-label">
        <span>{label}</span>
        {isOwn && (
          <button className="pencil-btn" onClick={() => setEditing(true)} title="edit mark">✎</button>
        )}
      </div>

      {northstar?.title
        ? <>
            <div className="northstar-title">{northstar.title}</div>
            {northstar.description && <div className="northstar-desc">{northstar.description}</div>}
            {canPlotGoal && (
              <button
                onClick={handlePlotGoal}
                disabled={opening}
                style={{
                  marginTop: 14,
                  padding: '8px 14px',
                  background: 'var(--accent-dim)',
                  border: '1px solid var(--accent)',
                  borderRadius: 'var(--radius)',
                  color: 'var(--accent)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 11,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                }}
              >
                {opening ? 'opening…' : '✦ plot & scheme this goal'}
              </button>
            )}
          </>
        : <div className="northstar-empty">the mark hasn't been set yet.</div>
      }

      {editing && (
        <Modal title="edit the mark" onClose={() => setEditing(false)} footer={
          <>
            <button className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>cancel</button>
            <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={!title.trim() || saving}>
              {saving ? '…' : 'save'}
            </button>
          </>
        }>
          <div className="form-field">
            <label className="form-label">the mark</label>
            <input className="form-input" value={title} onChange={e => setTitle(e.target.value)} autoFocus />
          </div>
          <div className="form-field">
            <label className="form-label">detail <span className="muted">(optional)</span></label>
            <textarea className="form-input" value={desc} onChange={e => setDesc(e.target.value)} rows={3} style={{ resize: 'vertical' }} />
          </div>
        </Modal>
      )}
    </div>
  );
}
