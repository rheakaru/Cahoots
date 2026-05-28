import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.jsx';
import { useCahoot } from '../../hooks/useCahoot.js';
import { useMilestones } from '../../hooks/useMilestones.js';
import { useLogs } from '../../hooks/useLogs.js';
import { addLog, setPublicEmbed, deleteCahoot } from '../../firebase/firestore.js';
import Modal from '../shared/Modal.jsx';
import NorthstarHeader from './NorthstarHeader.jsx';
import MilestoneList from './MilestoneList.jsx';
import LogFeedRecent from './LogFeedRecent.jsx';
import SharedCalendar from './SharedCalendar.jsx';
import Drawer from '../shared/Drawer.jsx';
import TourTooltip from '../shared/TourTooltip.jsx';

export default function CahootDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { cahoot, loading } = useCahoot(id);
  const { milestones } = useMilestones(id);
  const { logs } = useLogs(id);
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [embedModalOpen, setEmbedModalOpen] = useState(false);
  const [embedCopied, setEmbedCopied] = useState(false);
  const [togglingPublic, setTogglingPublic] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [mobileTab, setMobileTab] = useState(null); // null → defaults to user's own column once loaded
  const HIDE_PARTNERS_KEY = `cahoot_hide_partners_${id}`;
  const [hidePartners, setHidePartners] = useState(() => {
    try { return localStorage.getItem(HIDE_PARTNERS_KEY) === '1'; } catch { return false; }
  });
  function toggleHidePartners() {
    setHidePartners(prev => {
      const next = !prev;
      try { localStorage.setItem(HIDE_PARTNERS_KEY, next ? '1' : '0'); } catch {}
      return next;
    });
  }

  // Handle query params from iframe embeds: ?dispatch=1 opens the drawer,
  // ?view=<uid> jumps the mobile tab switcher to a partner column.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('dispatch') === '1') setDrawerOpen(true);
    const view = params.get('view');
    if (view) setMobileTab(view);
  }, [location.search]);

  const TOUR_KEY = `cahoot_toured_${id}`;

  useEffect(() => {
    if (loading || !cahoot) return;
    // Show tour if arriving fresh from the join flow, or on first ever visit to this cahoot
    const alreadySeen = localStorage.getItem(TOUR_KEY);
    if (!alreadySeen && location.state?.newJoiner) {
      setShowTour(true);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, cahoot]);

  if (loading) return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>…</div>;
  if (!cahoot) return <div style={{ padding: 40, color: 'var(--text-muted)' }}>not found.</div>;

  // A "solo" cahoot is just a shared cahoot with maxMembers=1 — single
  // member, no invite UI, single-column render via the existing shared path.
  const isSolo = (cahoot.maxMembers ?? 2) === 1;
  const isShared = cahoot.type === 'shared';
  const maxMembers = cahoot.maxMembers ?? 2;
  const partnerIds = cahoot.members.filter(uid => uid !== user.uid);
  const hasAnyPartner = partnerIds.length > 0;

  // Ordered list: me first, then partners in join order. When hidePartners
  // is on, partner columns are dropped from the layout entirely (their data
  // is still loaded — just not rendered).
  const visibleMemberIds = hidePartners ? [user.uid] : [user.uid, ...partnerIds];
  const allMemberIds = visibleMemberIds;

  const myMilestones = milestones.filter(m => m.ownerId === user.uid);
  const spotsLeft = maxMembers - cahoot.members.length;

  async function handleLog({ content, milestoneId }) {
    await addLog(id, { authorId: user.uid, content, milestoneId });
  }

  function copyInvite() {
    navigator.clipboard.writeText(`${window.location.origin}/join/${cahoot.inviteCode}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const embedSrc = `${window.location.origin}/embed/${id}`;
  const embedSnippet = `<iframe src="${embedSrc}" width="360" height="520" frameborder="0" style="border:1px solid #2a2434;border-radius:4px;" title="${(cahoot?.name || 'cahoot').replace(/"/g, '&quot;')}"></iframe>`;

  function copyEmbed() {
    navigator.clipboard.writeText(embedSnippet);
    setEmbedCopied(true);
    setTimeout(() => setEmbedCopied(false), 2000);
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      await deleteCahoot(id);
      navigate('/');
    } catch (e) {
      alert(`couldn't delete: ${e.message}`);
      setDeleting(false);
    }
  }

  async function togglePublic() {
    setTogglingPublic(true);
    try {
      await setPublicEmbed(id, !cahoot.publicEmbed);
    } finally {
      setTogglingPublic(false);
    }
  }

  function ColContent({ memberId }) {
    const isMe = memberId === user.uid;
    const details = cahoot.memberDetails?.[memberId];
    const northstar = isShared
      ? cahoot.northstars?.shared
      : cahoot.northstars?.[memberId];
    const label = isShared
      ? 'the mark'
      : isMe ? 'your mark' : `${details?.displayName || 'their'} mark`;

    return (
      <div className="col">
        <div id={isMe ? 'tour-northstar' : undefined}>
          <NorthstarHeader
            cahootId={id}
            northstar={northstar}
            label={label}
            isOwn={isMe}
            isShared={isShared}
            userId={user.uid}
          />
        </div>

        {!isShared && (
          <div id={isMe ? 'tour-milestones' : undefined}>
            <MilestoneList
              milestones={milestones}
              cahootId={id}
              currentUserId={user.uid}
              filterOwnerId={memberId}
              memberDetails={cahoot.memberDetails}
              isOwn={isMe}
            />
          </div>
        )}

        <div id={isMe ? 'tour-dispatches' : undefined}>
          <LogFeedRecent
            logs={logs}
            filterAuthorId={isShared ? null : memberId}
            currentUserId={user.uid}
            cahootId={id}
            memberDetails={cahoot.memberDetails}
            milestones={milestones}
          />
        </div>
      </div>
    );
  }

  const colClass = allMemberIds.length === 3 ? 'three-col' : 'two-col';

  const partnerLabel = (uid) => {
    const name = cahoot.memberDetails?.[uid]?.displayName;
    return name ? `${name}'s trail` : 'their trail';
  };

  const sharedCalendar = (
    <div id="tour-calendar">
      <SharedCalendar
        logs={logs}
        currentUserId={user.uid}
        partnerIds={partnerIds}
        memberDetails={cahoot.memberDetails}
        milestones={milestones}
      />
    </div>
  );

  return (
    <div>
      {/* Header */}
      <div className="cahoot-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>←</button>
          <span className="cahoot-header-name">{cahoot.name || 'your cahoot'}</span>
        </div>
        <div className="cahoot-header-partner">
          {hasAnyPartner && !isShared && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={toggleHidePartners}
              title={hidePartners ? 'show partner columns again' : 'hide partner columns to focus on your own'}
              style={{ marginRight: 8 }}
            >
              {hidePartners ? '☑ solo view' : '☐ solo view'}
            </button>
          )}
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setEmbedModalOpen(true)}
            title="embed this cahoot elsewhere"
            style={{ marginRight: 8 }}
          >
            ⧉ embed
          </button>
          {cahoot.createdBy === user.uid && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setConfirmDeleteOpen(true)}
              title="permanently delete this cahoot"
              style={{ marginRight: 8, color: 'var(--text-muted)' }}
            >
              delete
            </button>
          )}
          {isSolo ? (
            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>solo</span>
          ) : hasAnyPartner ? (
            <>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent)', display: 'inline-block' }} />
              {partnerIds.map(uid => cahoot.memberDetails?.[uid]?.displayName || 'your person').join(' & ')}
              {spotsLeft > 0 && (
                <button className="btn btn-ghost btn-sm" onClick={copyInvite} style={{ marginLeft: 8 }}>
                  {copied ? 'copied ✓' : `+ invite (${spotsLeft} left)`}
                </button>
              )}
            </>
          ) : (
            <button className="btn btn-ghost btn-sm" onClick={copyInvite}>
              {copied ? 'copied ✓' : `invite: ${cahoot.inviteCode}`}
            </button>
          )}
        </div>
      </div>

      {/* Shared mode */}
      {isShared ? (
        <div style={{ maxWidth: 640, margin: '0 auto' }}>
          <div className="col" style={{ borderRight: 'none' }}>
            <div id="tour-northstar">
              <NorthstarHeader
                cahootId={id}
                northstar={cahoot.northstars?.shared}
                label="the mark"
                isOwn
                isShared
                userId={user.uid}
              />
            </div>
            <div id="tour-milestones">
              <MilestoneList
                milestones={milestones}
                cahootId={id}
                currentUserId={user.uid}
                filterOwnerId={null}
                memberDetails={cahoot.memberDetails}
                isOwn
              />
            </div>
            <div id="tour-dispatches">
              <LogFeedRecent
                logs={logs}
                filterAuthorId={null}
                currentUserId={user.uid}
                cahootId={id}
                memberDetails={cahoot.memberDetails}
                milestones={milestones}
              />
            </div>
          </div>
          {sharedCalendar}
        </div>
      ) : (
        <>
          {/* Mobile tab switcher */}
          <div className="col-tabs" style={{ display: 'none' }} id="col-tabs-mobile">
            <button className={`col-tab ${(mobileTab ?? user.uid) === user.uid ? 'active' : ''}`} onClick={() => setMobileTab(user.uid)}>your trail</button>
            {partnerIds.map(uid => (
              <button
                key={uid}
                className={`col-tab ${(mobileTab ?? user.uid) === uid ? 'active' : ''}`}
                onClick={() => setMobileTab(uid)}
              >
                {partnerLabel(uid)}
              </button>
            ))}
          </div>

          <div className={colClass}>
            {allMemberIds.map(uid => <ColContent key={uid} memberId={uid} />)}
          </div>

          {sharedCalendar}
        </>
      )}

      {/* Mobile col-tabs inject */}
      <style>{`
        @media (max-width: 700px) {
          #col-tabs-mobile { display: flex !important; }
          ${allMemberIds.map((uid, i) =>
            `.${colClass} .col:nth-child(${i + 1}) { display: ${(mobileTab ?? user.uid) === uid ? 'block' : 'none'}; }`
          ).join('\n          ')}
        }
      `}</style>

      <button id="tour-fab" className="fab" onClick={() => setDrawerOpen(true)}>file a dispatch</button>

      {drawerOpen && (
        <Drawer
          onClose={() => setDrawerOpen(false)}
          cahootId={id}
          myMilestones={myMilestones}
          onSubmit={handleLog}
        />
      )}

      {confirmDeleteOpen && (
        <Modal
          title="delete this cahoot?"
          onClose={() => setConfirmDeleteOpen(false)}
          footer={
            <>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirmDeleteOpen(false)}>cancel</button>
              <button className="btn btn-danger btn-sm" onClick={handleDelete} disabled={deleting}>
                {deleting ? 'deleting…' : 'yes, delete'}
              </button>
            </>
          }
        >
          <div style={{ fontSize: 13, color: 'var(--text-dim)', lineHeight: 1.6 }}>
            this will permanently delete <strong>{cahoot.name || 'this cahoot'}</strong>, including all waypoints, dispatches, plot maps, and chat history.
            {hasAnyPartner && (
              <div style={{ marginTop: 10, padding: 8, background: 'rgba(224, 107, 122, 0.08)', border: '1px solid rgba(224, 107, 122, 0.25)', borderRadius: 'var(--radius)', fontSize: 11, color: '#E06B7A' }}>
                your cahoot partner{partnerIds.length > 1 ? 's' : ''} will lose access too.
              </div>
            )}
            <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-muted)' }}>
              there's no undo.
            </div>
          </div>
        </Modal>
      )}

      {embedModalOpen && (
        <Modal title="embed this cahoot" onClose={() => setEmbedModalOpen(false)}>
          <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 16, lineHeight: 1.5 }}>
            paste this into your personal os, notion, or any site that accepts iframes. clicks inside it open cahoots in a new tab.
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 12,
              padding: '12px 14px',
              border: '1px solid var(--divider)',
              borderRadius: 'var(--radius)',
              marginBottom: 14,
            }}
          >
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, color: 'var(--text)', marginBottom: 2 }}>
                public viewing
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                {cahoot.publicEmbed
                  ? 'anyone with the embed link can see this cahoot, even without signing in.'
                  : 'only members (signed in) can see the embed.'}
              </div>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={togglePublic}
              disabled={togglingPublic}
              style={{
                flexShrink: 0,
                color: cahoot.publicEmbed ? 'var(--accent)' : 'var(--text-muted)',
                borderColor: 'var(--divider-2)',
              }}
            >
              {togglingPublic ? '…' : cahoot.publicEmbed ? 'on' : 'off'}
            </button>
          </div>

          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>snippet</div>
          <textarea
            readOnly
            value={embedSnippet}
            onFocus={e => e.target.select()}
            style={{
              width: '100%',
              minHeight: 80,
              padding: 10,
              background: 'var(--bg-2)',
              border: '1px solid var(--divider)',
              borderRadius: 'var(--radius)',
              color: 'var(--text-dim)',
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
              resize: 'vertical',
              marginBottom: 12,
            }}
          />

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost btn-sm" onClick={() => setEmbedModalOpen(false)}>
              close
            </button>
            <button className="btn btn-primary btn-sm" onClick={copyEmbed}>
              {embedCopied ? 'copied ✓' : 'copy snippet'}
            </button>
          </div>
        </Modal>
      )}

      {showTour && (
        <TourTooltip
          onFinish={() => {
            setShowTour(false);
            localStorage.setItem(TOUR_KEY, '1');
          }}
        />
      )}
    </div>
  );
}
