import React, { useState } from 'react';
import MilestoneItem from './MilestoneItem.jsx';
import Modal from '../shared/Modal.jsx';
import { addMilestone } from '../../firebase/firestore.js';

const MAX_VISIBLE = 7;

export default function MilestoneList({ milestones, cahootId, currentUserId, filterOwnerId, memberDetails, isOwn }) {
  const [showModal, setShowModal] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [deadline, setDeadline] = useState('');
  const [saving, setSaving] = useState(false);

  // The synthetic goal-level milestone (isGoal === true) is plotted via the
  // northstar header, not listed as a waypoint.
  const realMilestones = milestones.filter(m => !m.isGoal);
  const filtered = filterOwnerId === null
    ? realMilestones
    : realMilestones.filter(m => m.ownerId === filterOwnerId);

  const open = filtered.filter(m => !m.completed);
  const closed = filtered.filter(m => m.completed);
  const showClosedToggle = closed.length > 0;

  async function handleAdd() {
    if (!title.trim()) return;
    setSaving(true);
    await addMilestone(cahootId, {
      ownerId: currentUserId,
      title: title.trim(),
      description: desc.trim(),
      deadline: deadline ? new Date(deadline) : null,
    });
    setTitle(''); setDesc(''); setDeadline('');
    setSaving(false);
    setShowModal(false);
  }

  return (
    <div className="milestones-section">
      <div className="milestones-label">waypoints</div>

      {filtered.length === 0 && (
        <div style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', fontSize: 13, color: 'var(--text-muted)', padding: '8px 0 16px', paddingLeft: 22 }}>
          no waypoints yet. how are you getting to the mark?
        </div>
      )}

      <div className="milestone-thread">
        {open.map(m => (
          <MilestoneItem
            key={m.id}
            milestone={m}
            cahootId={cahootId}
            currentUserId={currentUserId}
            memberDetails={memberDetails}
          />
        ))}

        {showClosed && closed.map(m => (
          <MilestoneItem
            key={m.id}
            milestone={m}
            cahootId={cahootId}
            currentUserId={currentUserId}
            memberDetails={memberDetails}
          />
        ))}
      </div>

      {showClosedToggle && (
        <button className="collapsed-toggle" onClick={() => setShowClosed(s => !s)}>
          {showClosed ? '↑ hide closed' : `↓ ${closed.length} closed case${closed.length > 1 ? 's' : ''}`}
        </button>
      )}

      {isOwn && (
        <button className="add-waypoint-btn" onClick={() => setShowModal(true)}>
          + add a waypoint
        </button>
      )}

      {showModal && (
        <Modal
          title="new waypoint"
          onClose={() => setShowModal(false)}
          footer={
            <>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowModal(false)}>cancel</button>
              <button className="btn btn-primary btn-sm" onClick={handleAdd} disabled={!title.trim() || saving}>
                {saving ? '…' : 'add'}
              </button>
            </>
          }
        >
          <div className="form-field">
            <label className="form-label">waypoint title</label>
            <input className="form-input" value={title} onChange={e => setTitle(e.target.value)} placeholder="what needs to happen" autoFocus />
          </div>
          <div className="form-field">
            <label className="form-label">detail <span className="muted">(optional)</span></label>
            <textarea className="form-input" value={desc} onChange={e => setDesc(e.target.value)} placeholder="more context if needed" rows={2} style={{ resize: 'vertical' }} />
          </div>
          <div className="form-field">
            <label className="form-label">by when <span className="muted">(optional)</span></label>
            <input type="date" className="form-input" value={deadline} onChange={e => setDeadline(e.target.value)} />
          </div>
        </Modal>
      )}
    </div>
  );
}
