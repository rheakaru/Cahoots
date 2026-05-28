import React, { useEffect, useRef, useState } from 'react';

export default function Drawer({ onClose, cahootId, myMilestones, onSubmit }) {
  const [content, setContent] = useState('');
  const [milestoneId, setMilestoneId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    ref.current?.focus();
    const handler = e => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  async function handleSubmit() {
    if (!content.trim()) return;
    setSubmitting(true);
    await onSubmit({ content: content.trim(), milestoneId: milestoneId || null });
    onClose();
  }

  const openMilestones = myMilestones.filter(m => !m.completed);

  return (
    <>
      <div className="drawer-overlay" onClick={onClose} />
      <div className="drawer">
        <div className="drawer-label">file a dispatch</div>
        <textarea
          ref={ref}
          className="drawer-textarea"
          value={content}
          onChange={e => setContent(e.target.value)}
          placeholder="what did you scheme today?"
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSubmit(); }}
        />
        {openMilestones.length > 0 && (
          <>
            <label className="form-label" style={{ marginBottom: 6 }}>link to a waypoint <span style={{ color: 'var(--text-muted)' }}>(optional)</span></label>
            <select
              className="drawer-milestone-select"
              value={milestoneId}
              onChange={e => setMilestoneId(e.target.value)}
            >
              <option value="">— none —</option>
              {openMilestones.map(m => (
                <option key={m.id} value={m.id}>{m.title}</option>
              ))}
            </select>
          </>
        )}
        <div className="drawer-footer">
          <button className="btn btn-ghost btn-sm" onClick={onClose}>cancel</button>
          <button className="btn btn-primary btn-sm" onClick={handleSubmit} disabled={!content.trim() || submitting}>
            {submitting ? '…' : 'filed'}
          </button>
        </div>
      </div>
    </>
  );
}
