import React, { useState, useEffect, useCallback } from 'react';

const STEPS = [
  {
    target: null,
    title: "welcome to your cahoot",
    body: "you're in. let's take a quick look around so you know how everything works.",
    position: 'center',
  },
  {
    target: '#tour-northstar',
    title: "your mark",
    body: "this is your northstar — the goal you're here to chase. tap the pencil to edit it any time.",
    position: 'below',
  },
  {
    target: '#tour-milestones',
    title: "waypoints",
    body: "break your mark into steps. add waypoints, set deadlines, and crack them one by one.",
    position: 'below',
  },
  {
    target: '#tour-dispatches',
    title: "dispatches",
    body: "log every move here. your partner sees your updates in real time, and you see theirs.",
    position: 'above',
  },
  {
    target: '#tour-calendar',
    title: "the trail",
    body: "the shared calendar shows who's been active and when. dots appear for each day a dispatch was filed.",
    position: 'above',
  },
  {
    target: '#tour-fab',
    title: "file a dispatch",
    body: "your main move. tap this to log what you did today — you can link it to a waypoint too.",
    position: 'above',
  },
];

const TIP_W = 300;
const PAD   = 16;

export default function TourTooltip({ onFinish }) {
  const [step, setStep] = useState(0);
  const [spotlight, setSpotlight] = useState(null);

  const current = STEPS[step];
  const isLast  = step === STEPS.length - 1;

  const measure = useCallback(() => {
    if (!current.target) { setSpotlight(null); return; }
    const el = document.querySelector(current.target);
    if (!el) { setSpotlight(null); return; }
    const r = el.getBoundingClientRect();
    setSpotlight({ left: r.left, top: r.top, width: r.width, height: r.height });
  }, [current.target]);

  useEffect(() => {
    if (!current.target) { setSpotlight(null); return; }
    const el = document.querySelector(current.target);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const t = setTimeout(measure, 380);
      return () => clearTimeout(t);
    } else {
      setSpotlight(null);
    }
  }, [step, current.target, measure]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  function go(dir) { setStep(s => Math.min(Math.max(0, s + dir), STEPS.length - 1)); }

  // ── Tooltip position ─────────────────────────────────────────────────────────
  let tipStyle = {};
  let arrowEl  = null;

  if (!spotlight || current.position === 'center') {
    tipStyle = {
      position: 'fixed',
      top: '50%', left: '50%',
      transform: 'translate(-50%, -50%)',
      width: TIP_W,
    };
  } else {
    const cx   = spotlight.left + spotlight.width / 2;
    const left = Math.max(PAD, Math.min(cx - TIP_W / 2, window.innerWidth - TIP_W - PAD));

    if (current.position === 'below') {
      const top = spotlight.top + spotlight.height + 14;
      tipStyle  = { position: 'fixed', top, left, width: TIP_W };
      arrowEl   = (
        <div style={{
          position: 'fixed',
          left: cx - 7,
          top:  spotlight.top + spotlight.height + 6,
          width: 0, height: 0,
          borderLeft:  '7px solid transparent',
          borderRight: '7px solid transparent',
          borderBottom: '8px solid #231E19',
          zIndex: 1000,
          pointerEvents: 'none',
        }} />
      );
    } else {
      // above
      const bottom = window.innerHeight - spotlight.top + 14;
      tipStyle = { position: 'fixed', bottom, left, width: TIP_W };
      arrowEl  = (
        <div style={{
          position: 'fixed',
          left:   cx - 7,
          bottom: window.innerHeight - spotlight.top + 6,
          width: 0, height: 0,
          borderLeft:  '7px solid transparent',
          borderRight: '7px solid transparent',
          borderTop: '8px solid #231E19',
          zIndex: 1000,
          pointerEvents: 'none',
        }} />
      );
    }
  }

  return (
    <>
      {/* Full-screen dismiss layer */}
      <div
        onClick={onFinish}
        style={{
          position: 'fixed', inset: 0, zIndex: 997,
          background: spotlight ? 'transparent' : 'rgba(0,0,0,0.72)',
        }}
      />

      {/* Spotlight — the box-shadow punches a hole in the dim everywhere outside */}
      {spotlight && (
        <div style={{
          position: 'fixed',
          left:   spotlight.left   - 6,
          top:    spotlight.top    - 6,
          width:  spotlight.width  + 12,
          height: spotlight.height + 12,
          borderRadius: 6,
          boxShadow: '0 0 0 9999px rgba(0,0,0,0.72)',
          border: '1.5px solid rgba(200,146,42,0.5)',
          zIndex: 998,
          pointerEvents: 'none',
        }} />
      )}

      {arrowEl}

      {/* Tooltip card */}
      <div
        onClick={e => e.stopPropagation()}
        style={{
          ...tipStyle,
          zIndex: 1001,
          background: '#231E19',
          border: '1px solid rgba(200,146,42,0.18)',
          borderRadius: 6,
          padding: '20px 22px 16px',
          boxShadow: '0 12px 48px rgba(0,0,0,0.75)',
        }}
      >
        {/* Step counter */}
        <div style={{
          fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase',
          color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', marginBottom: 10,
        }}>
          {step + 1} of {STEPS.length}
        </div>

        {/* Title */}
        <div style={{
          fontFamily: 'var(--font-serif)', fontStyle: 'italic',
          fontSize: 18, color: 'var(--text)', lineHeight: 1.2, marginBottom: 8,
        }}>
          {current.title}
        </div>

        {/* Body */}
        <div style={{
          fontSize: 13, color: 'var(--text-dim)', lineHeight: 1.6, marginBottom: 20,
        }}>
          {current.body}
        </div>

        {/* Nav row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <button
            onClick={onFinish}
            style={{
              fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)',
              background: 'none', border: 'none', cursor: 'pointer', padding: 0,
              textDecoration: 'underline', textUnderlineOffset: 3,
            }}
          >
            skip
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            {step > 0 && (
              <button
                onClick={() => go(-1)}
                style={{
                  fontSize: 12, color: 'var(--text-dim)', fontFamily: 'var(--font-mono)',
                  background: 'none', border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: 3, padding: '4px 12px', cursor: 'pointer',
                }}
              >
                ←
              </button>
            )}
            <button
              onClick={isLast ? onFinish : () => go(1)}
              style={{
                fontSize: 12, color: '#0D0C0B', fontFamily: 'var(--font-mono)',
                background: 'var(--accent)', border: 'none', borderRadius: 3,
                padding: '5px 16px', cursor: 'pointer', fontWeight: 600,
              }}
            >
              {isLast ? 'get started' : 'next →'}
            </button>
          </div>
        </div>

        {/* Progress dots */}
        <div style={{ display: 'flex', gap: 5, justifyContent: 'center', marginTop: 16 }}>
          {STEPS.map((_, i) => (
            <div
              key={i}
              onClick={() => setStep(i)}
              style={{
                width: 5, height: 5, borderRadius: '50%', cursor: 'pointer',
                background: i === step ? 'var(--accent)' : 'rgba(200,146,42,0.18)',
                transition: 'background 0.2s',
              }}
            />
          ))}
        </div>
      </div>
    </>
  );
}
