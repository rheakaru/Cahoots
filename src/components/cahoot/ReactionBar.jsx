import React from 'react';
import { setReaction } from '../../firebase/firestore.js';

const REACTIONS = ['👏', '🤝', '😤', '🔥', '👀'];

export default function ReactionBar({ cahootId, logId, reactions, currentUserId, authorId, memberDetails }) {
  const isOwnLog = currentUserId === authorId;
  const myReaction = reactions?.[currentUserId];

  function getReacterName(uid) {
    return memberDetails?.[uid]?.displayName || 'them';
  }

  // Group reactions by emoji
  const grouped = {};
  Object.entries(reactions || {}).forEach(([uid, emoji]) => {
    if (!grouped[emoji]) grouped[emoji] = [];
    grouped[emoji].push(uid);
  });

  return (
    <div className="reaction-bar">
      {/* Existing reactions */}
      <div className="reaction-display">
        {Object.entries(grouped).map(([emoji, uids]) => {
          const isMine = uids.includes(currentUserId);
          return (
            <div
              key={emoji}
              className="reaction-chip"
              onClick={() => !isOwnLog && setReaction(cahootId, logId, currentUserId, emoji)}
              style={isOwnLog ? { cursor: 'default' } : {}}
            >
              {emoji}
              <span className="reaction-chip-name">{uids.map(getReacterName).join(', ')}</span>
            </div>
          );
        })}
      </div>

      {/* Reaction options — only for partner's logs, shown on hover */}
      {!isOwnLog && (
        <div className="reaction-options">
          {REACTIONS.map(emoji => (
            <button
              key={emoji}
              className="reaction-btn"
              onClick={() => setReaction(cahootId, logId, currentUserId, emoji)}
              style={myReaction === emoji ? { background: 'var(--accent-dim)' } : {}}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
