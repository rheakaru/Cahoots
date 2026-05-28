import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { completeMilestone, deleteMilestone, addComment, subscribeComments } from '../../firebase/firestore.js';
import { useEffect } from 'react';

function fmt(ts) {
  if (!ts) return '';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function MilestoneItem({ milestone, cahootId, currentUserId, memberDetails }) {
  const [expanded, setExpanded] = useState(false);
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const isOwn = milestone.ownerId === currentUserId;
  const navigate = useNavigate();

  useEffect(() => {
    if (!expanded) return;
    const unsub = subscribeComments(cahootId, milestone.id, setComments);
    return unsub;
  }, [expanded, cahootId, milestone.id]);

  async function handleComplete() {
    await completeMilestone(cahootId, milestone.id, !milestone.completed);
  }

  async function handleDelete() {
    if (confirm('remove this waypoint?')) {
      await deleteMilestone(cahootId, milestone.id);
    }
  }

  async function handleComment(e) {
    e.preventDefault();
    if (!commentText.trim()) return;
    setSubmitting(true);
    await addComment(cahootId, milestone.id, { authorId: currentUserId, content: commentText.trim() });
    setCommentText('');
    setSubmitting(false);
  }

  return (
    <div className={`milestone-item ${milestone.completed ? 'completed' : ''}`}>
      <div
        className={`milestone-row ${expanded ? 'expanded' : ''}`}
        onClick={() => setExpanded(e => !e)}
      >
        <div className="milestone-title">
          {milestone.completed && <span style={{ color: 'var(--accent)', fontSize: 11, marginRight: 4 }}>✓</span>}
          {milestone.title}
        </div>
        {milestone.deadline && (
          <div className="milestone-deadline">by {fmt(milestone.deadline)}</div>
        )}
      </div>

      {expanded && (
        <div className="milestone-expanded">
          {milestone.description && (
            <div className="milestone-desc">{milestone.description}</div>
          )}

          <div className="milestone-actions">
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => navigate(`/cahoot/${cahootId}/waypoint/${milestone.id}/plot`)}
              title="have the agent plot forking paths to this waypoint"
              style={{ color: 'var(--accent)', borderColor: 'var(--divider-2)' }}
            >
              ✦ plot & scheme
            </button>
            {isOwn && (
              <button
                className="btn btn-ghost btn-sm"
                onClick={handleComplete}
              >
                {milestone.completed ? 'reopen' : 'cracked it'}
              </button>
            )}
            {isOwn && (
              <button className="btn btn-danger btn-sm" onClick={handleDelete}>remove</button>
            )}
          </div>

          <div className="comments-thread">
            {comments.map(c => {
              const author = memberDetails?.[c.authorId];
              return (
                <div key={c.id} className="comment-item">
                  <div className="comment-author">{author?.displayName || 'unknown'}</div>
                  <div className="comment-content">{c.content}</div>
                </div>
              );
            })}
            <form className="comment-input-row" onSubmit={handleComment}>
              <input
                className="comment-input"
                value={commentText}
                onChange={e => setCommentText(e.target.value)}
                placeholder="add a note…"
              />
              <button type="submit" className="btn btn-ghost btn-sm" disabled={!commentText.trim() || submitting}>
                {submitting ? '…' : '↵'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
