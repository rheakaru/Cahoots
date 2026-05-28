import React from 'react';
import ReactionBar from './ReactionBar.jsx';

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

export default function LogEntry({ log, currentUserId, cahootId, memberDetails, milestones }) {
  const author = memberDetails?.[log.authorId];
  const initial = (author?.displayName || '?')[0].toUpperCase();
  const linkedMilestone = milestones?.find(m => m.id === log.milestoneId);

  return (
    <div className="log-entry">
      <div className="log-header">
        <div className="log-avatar">{initial}</div>
        <div className="log-meta">
          {author?.displayName || 'unknown'}
          {log.createdAt && <span style={{ marginLeft: 8 }}>{timeAgo(log.createdAt)}</span>}
          {linkedMilestone && (
            <span className="log-milestone-tag">→ {linkedMilestone.title}</span>
          )}
        </div>
      </div>
      <div className="log-content">{log.content}</div>
      <ReactionBar
        cahootId={cahootId}
        logId={log.id}
        reactions={log.reactions}
        currentUserId={currentUserId}
        authorId={log.authorId}
        memberDetails={memberDetails}
      />
    </div>
  );
}
