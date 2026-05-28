import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.jsx';
import { subscribeProfile, saveProfile } from '../../firebase/profile.js';
import { aiSynthesizeProfile } from '../../firebase/ai.js';

// Tags input: comma- or enter-separated chips of strings.
function TagInput({ label, hint, value = [], onChange }) {
  const [draft, setDraft] = useState('');
  function commit() {
    const t = draft.trim();
    if (!t) return;
    if (!value.includes(t)) onChange([...value, t]);
    setDraft('');
  }
  return (
    <div className="form-field">
      <label className="form-label">{label}</label>
      {hint && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>{hint}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
        {value.map((t, i) => (
          <span key={i} style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            padding: '4px 8px',
            background: 'var(--accent-dim)', color: 'var(--text)',
            border: '1px solid var(--divider-2)', borderRadius: 'var(--radius-sm)',
            fontSize: 12,
          }}>
            {t}
            <button
              type="button"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
              style={{ color: 'var(--text-muted)', fontSize: 11 }}
            >×</button>
          </span>
        ))}
      </div>
      <input
        className="form-input"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(); }
        }}
        onBlur={commit}
        placeholder="type and press enter"
      />
    </div>
  );
}

// Parse a LinkedIn-export-style CSV into a compact textual summary.
// LinkedIn's Connections.csv columns: First Name, Last Name, URL, Email, Company, Position, Connected On.
function summarizeLinkedinCSV(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  // Skip "Notes:" preamble blocks LinkedIn sometimes prepends
  const headerIdx = lines.findIndex(l => /first name/i.test(l) && /company/i.test(l));
  if (headerIdx < 0) return null;
  const header = lines[headerIdx].split(',').map(h => h.trim().toLowerCase());
  const idx = (n) => header.findIndex(h => h.includes(n));
  const fIdx = idx('first');
  const lIdx = idx('last');
  const cIdx = idx('company');
  const pIdx = idx('position');

  const rows = lines.slice(headerIdx + 1).map(line => {
    // naive CSV split (LinkedIn doesn't typically quote names/companies)
    const cols = line.split(',');
    return {
      name: `${(cols[fIdx] || '').trim()} ${(cols[lIdx] || '').trim()}`.trim(),
      company: (cols[cIdx] || '').trim(),
      position: (cols[pIdx] || '').trim(),
    };
  }).filter(r => r.name);

  // Group by company → top companies + a few people each.
  const byCompany = new Map();
  for (const r of rows) {
    if (!r.company) continue;
    if (!byCompany.has(r.company)) byCompany.set(r.company, []);
    byCompany.get(r.company).push(r);
  }
  const ranked = [...byCompany.entries()].sort((a, b) => b[1].length - a[1].length);
  const topCompanies = ranked.slice(0, 30).map(([co, people]) =>
    `- ${co} (${people.length}): ${people.slice(0, 3).map(p => `${p.name}${p.position ? ` (${p.position})` : ''}`).join('; ')}`
  ).join('\n');

  return {
    count: rows.length,
    summary: `Top companies represented in their LinkedIn network:\n${topCompanies}`,
  };
}

export default function AboutMePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [aboutMe, setAboutMe] = useState('');
  const [aff, setAff] = useState({});
  const [net, setNet] = useState({});
  const [csvError, setCsvError] = useState('');

  useEffect(() => {
    if (!user) return;
    const unsub = subscribeProfile(user.uid, p => {
      setProfile(p);
      if (aboutMe === '') setAboutMe(p.aboutMe || '');
      setAff(prev => Object.keys(prev).length ? prev : (p.affiliations || {}));
      setNet(prev => Object.keys(prev).length ? prev : (p.networks || {}));
    });
    return unsub;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function handleSave() {
    setSaving(true);
    try {
      await saveProfile(user.uid, {
        aboutMe,
        affiliations: aff,
        networks: net,
      });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1800);
    } finally {
      setSaving(false);
    }
  }

  async function handleSynthesize() {
    // Save first so backend sees the latest.
    setSynthesizing(true);
    try {
      await saveProfile(user.uid, { aboutMe, affiliations: aff, networks: net });
      await aiSynthesizeProfile();
    } catch (e) {
      alert(`AI synthesis failed: ${e.message}`);
    } finally {
      setSynthesizing(false);
    }
  }

  function handleCsvFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvError('');
    const reader = new FileReader();
    reader.onload = () => {
      const result = summarizeLinkedinCSV(String(reader.result || ''));
      if (!result) {
        setCsvError("couldn't find a LinkedIn-style header in that file. expected: first name, last name, company, position");
        return;
      }
      setNet(n => ({ ...n, linkedinCount: result.count, linkedinSummary: result.summary }));
    };
    reader.readAsText(file);
  }

  if (!profile) return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>…</div>;

  return (
    <div className="layout" style={{ paddingBottom: 80 }}>
      <div style={{ padding: '32px 0 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>←</button>
          <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: 26, color: 'var(--text)' }}>about you</h1>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={handleSave} disabled={saving}>
            {savedFlash ? 'saved ✓' : (saving ? '…' : 'save')}
          </button>
          <button className="btn btn-primary btn-sm" onClick={handleSynthesize} disabled={synthesizing}>
            {synthesizing ? 'thinking…' : 'have AI reflect'}
          </button>
        </div>
      </div>

      <div style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic', fontFamily: 'var(--font-serif)', marginBottom: 28, paddingLeft: 0 }}>
        the more your cahoots agent knows about you, the better it can mine your life for next moves. all of this is private — only you can read it.
      </div>

      {/* About */}
      <Section title="your context">
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>
          paste anything about yourself: who you are, what you're doing, what you want, what's blocking you, what you're afraid of, weird interests, side obsessions. messy stream-of-consciousness is better than polished.
        </div>
        <textarea
          className="form-input"
          rows={10}
          value={aboutMe}
          onChange={e => setAboutMe(e.target.value)}
          placeholder="i'm rhea. i run a flower supply chain in india but i actually want to write fiction. my book is about…"
          style={{ resize: 'vertical', fontFamily: 'var(--font-mono)' }}
        />
      </Section>

      {/* Affiliations */}
      <Section title="your affiliations" subtitle="schools, jobs, clubs — these are network leverage points">
        <Row>
          <Field label="high school"><input className="form-input" value={aff.highSchool || ''} onChange={e => setAff({ ...aff, highSchool: e.target.value })} /></Field>
          <Field label="college / university"><input className="form-input" value={aff.college || ''} onChange={e => setAff({ ...aff, college: e.target.value })} /></Field>
          <Field label="grad year"><input className="form-input" value={aff.gradYear || ''} onChange={e => setAff({ ...aff, gradYear: e.target.value })} /></Field>
        </Row>
        <TagInput
          label="companies you've worked at"
          hint="the agent uses this to think about who you might know now"
          value={aff.companies || []}
          onChange={v => setAff({ ...aff, companies: v })}
        />
        <TagInput
          label="clubs & communities"
          hint="grad cohorts, fellowships, professional groups, residencies, online communities, IRL clubs"
          value={aff.clubs || []}
          onChange={v => setAff({ ...aff, clubs: v })}
        />
        <TagInput
          label="cities you've lived in"
          value={aff.cities || []}
          onChange={v => setAff({ ...aff, cities: v })}
        />
      </Section>

      {/* Networks */}
      <Section title="your networks" subtitle="we can't reach into linkedin or twitter — but you can paste/upload">
        <div className="form-field">
          <label className="form-label">linkedin connections export</label>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>
            in linkedin: settings → data privacy → get a copy of your data → connections only. upload the resulting <code>Connections.csv</code> here.
          </div>
          <input type="file" accept=".csv" onChange={handleCsvFile} style={{ fontSize: 12, color: 'var(--text-dim)' }} />
          {csvError && <div style={{ color: '#E06B7A', fontSize: 11, marginTop: 6 }}>{csvError}</div>}
          {net.linkedinCount > 0 && (
            <div style={{ marginTop: 10, padding: 10, background: 'var(--bg-2)', border: '1px solid var(--divider)', borderRadius: 'var(--radius)', fontSize: 11, color: 'var(--text-dim)' }}>
              {net.linkedinCount} connections summarized. <button style={{ color: 'var(--accent)', fontSize: 11 }} onClick={() => setNet(n => ({ ...n, linkedinCount: 0, linkedinSummary: '' }))}>clear</button>
            </div>
          )}
        </div>
        <Row>
          <Field label="twitter / X handle"><input className="form-input" value={net.twitterHandle || ''} onChange={e => setNet({ ...net, twitterHandle: e.target.value })} placeholder="rhea" /></Field>
          <Field label="instagram handle"><input className="form-input" value={net.instagramHandle || ''} onChange={e => setNet({ ...net, instagramHandle: e.target.value })} /></Field>
          <Field label="substack url"><input className="form-input" value={net.substackUrl || ''} onChange={e => setNet({ ...net, substackUrl: e.target.value })} /></Field>
        </Row>
        <div className="form-field">
          <label className="form-label">contacts / friends worth knowing about</label>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>
            paste names + what they do. great for "i know X who's a journalist", "Y who works at penguin", "Z who throws salons in brooklyn".
          </div>
          <textarea
            className="form-input"
            rows={6}
            value={net.contactsSummary || ''}
            onChange={e => setNet({ ...net, contactsSummary: e.target.value })}
            placeholder="- arjun mehta — editor at the caravan&#10;- priya — my college roommate, now does PR for tech startups&#10;- ..."
            style={{ resize: 'vertical', fontFamily: 'var(--font-mono)' }}
          />
        </div>
        <div className="form-field">
          <label className="form-label">other handles / profiles</label>
          <input className="form-input" value={net.otherHandles || ''} onChange={e => setNet({ ...net, otherHandles: e.target.value })} placeholder="github, goodreads, personal site, etc." />
        </div>
      </Section>

      {/* AI synthesis */}
      <Section title="what the agent thinks it knows about you" subtitle="patterns and leverage points the agent has noticed">
        {profile.synthesizedIntelligence ? (
          <div style={{
            padding: 16,
            background: 'var(--bg-2)',
            border: '1px solid var(--divider)',
            borderRadius: 'var(--radius)',
            fontSize: 13,
            color: 'var(--text-dim)',
            whiteSpace: 'pre-wrap',
            lineHeight: 1.6,
          }}>
            {profile.synthesizedIntelligence}
          </div>
        ) : (
          <div style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', fontSize: 13, color: 'var(--text-muted)' }}>
            click "have AI reflect" above once you've added some context.
          </div>
        )}
      </Section>
    </div>
  );
}

function Section({ title, subtitle, children }) {
  return (
    <div style={{ marginTop: 28, paddingTop: 22, borderTop: '1px solid var(--divider)' }}>
      <div style={{ fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--accent)', marginBottom: 4 }}>{title}</div>
      {subtitle && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 16 }}>{subtitle}</div>}
      {children}
    </div>
  );
}

function Row({ children }) {
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>{children}</div>;
}

function Field({ label, children }) {
  return (
    <div className="form-field">
      <label className="form-label">{label}</label>
      {children}
    </div>
  );
}
