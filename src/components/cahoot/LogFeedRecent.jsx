import React from 'react';
import LogEntry from './LogEntry.jsx';

export default function LogFeedRecent({ logs, filterAuthorId, currentUserId, cahootId, memberDetails, milestones }) {
  const filtered = filterAuthorId === null
    ? logs
    : logs.filter(l => l.authorId === filterAuthorId);

  const recent = filtered.slice(0, 3);

  return (
    <div className="log-section">
      <div className="log-section-label">recent dispatches</div>
      {recent.length === 0
        ? <div className="log-empty">nothing filed yet. what are you scheming?</div>
        : recent.map(log => (
          <LogEntry
            key={log.id}
            log={log}
            currentUserId={currentUserId}
            cahootId={cahootId}
            memberDetails={memberDetails}
            milestones={milestones}
          />
        ))
      }
    </div>
  );
}
