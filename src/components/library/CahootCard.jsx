import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.jsx';

function timeAgo(ts) {
  if (!ts) return '';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60)   return 'just now';
  if (diff < 3600) return `${Math.floor(diff/60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff/3600)}h ago`;
  return `${Math.floor(diff/86400)}d ago`;
}

export default function CahootCard({ cahoot }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const partnerIds = cahoot.members.filter(id => id !== user.uid);
  const partnerNames = partnerIds.map(id => cahoot.memberDetails?.[id]?.displayName).filter(Boolean);
  const maxMembers = cahoot.maxMembers ?? 2;
  const isShared = cahoot.type === 'shared';
  const spotsLeft = maxMembers - cahoot.members.length;

  // For parallel: collect all members' northstars in order (me first)
  const allMemberIds = [user.uid, ...partnerIds];
  const parallelNorthstars = isShared
    ? null
    : allMemberIds.map(uid => cahoot.northstars?.[uid]?.title).filter(Boolean);

  const sharedNorthstar = isShared ? cahoot.northstars?.shared?.title : null;

  return (
    <div className="cahoot-card" onClick={() => navigate(`/cahoot/${cahoot.id}`)}>
      <div className="cahoot-card-type">{isShared ? 'shared mark' : maxMembers === 3 ? 'three trails' : 'parallel trails'}</div>
      {isShared ? (
        <div className="cahoot-card-northstar">{sharedNorthstar || <span className="muted italic">the mark awaits</span>}</div>
      ) : parallelNorthstars.length > 0 ? (
        <div className="cahoot-card-northstars-parallel">
          {parallelNorthstars.map((title, i) => (
            <div key={i} className="cahoot-card-northstar-item">
              <span className="cahoot-card-northstar-who">{i === 0 ? 'you' : (cahoot.memberDetails?.[partnerIds[i - 1]]?.displayName || 'them')}</span>
              <span className="cahoot-card-northstar">{title}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="cahoot-card-northstar"><span className="muted italic">the mark awaits</span></div>
      )}
      <div className="cahoot-card-partner">
        {partnerNames.length > 0
          ? `with ${partnerNames.join(' & ')}${spotsLeft > 0 ? ` · ${spotsLeft} spot${spotsLeft > 1 ? 's' : ''} open` : ''}`
          : <span className="muted">waiting for {maxMembers - 1 === 1 ? 'your person' : 'your people'}…</span>
        }
      </div>
      {cahoot.createdAt && (
        <div className="cahoot-card-meta">{timeAgo(cahoot.createdAt)}</div>
      )}
    </div>
  );
}
