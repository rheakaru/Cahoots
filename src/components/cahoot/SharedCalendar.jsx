import React, { useState, useMemo } from 'react';
import LogEntry from './LogEntry.jsx';

const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function getDateKey(ts) {
  if (!ts) return null;
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function monthLabel(year, month) {
  return new Date(year, month).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function dayLabel(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

export default function SharedCalendar({ logs, currentUserId, partnerIds = [], memberDetails, milestones }) {
  const today = new Date();
  const todayKey = getDateKey({ toDate: () => today });

  const [calMonth, setCalMonth] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [selectedDay, setSelectedDay] = useState(null);
  const [viewAll, setViewAll] = useState(false);
  const [sortOrder, setSortOrder] = useState('desc');
  const [filterMilestone, setFilterMilestone] = useState('');

  // Group all logs by date, tracking per-user
  const byDate = useMemo(() => {
    const map = {};
    logs.forEach(l => {
      const key = getDateKey(l.createdAt);
      if (!key) return;
      if (!map[key]) map[key] = { all: [], byUid: {} };
      map[key].all.push(l);
      if (!map[key].byUid[l.authorId]) map[key].byUid[l.authorId] = [];
      map[key].byUid[l.authorId].push(l);
    });
    return map;
  }, [logs, currentUserId]);

  const { year, month } = calMonth;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDow = new Date(year, month, 1).getDay();

  function dayKey(d) {
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function prevMonth() {
    setCalMonth(c => c.month === 0 ? { year: c.year - 1, month: 11 } : { year: c.year, month: c.month - 1 });
    setSelectedDay(null);
  }
  function nextMonth() {
    setCalMonth(c => c.month === 11 ? { year: c.year + 1, month: 0 } : { year: c.year, month: c.month + 1 });
    setSelectedDay(null);
  }

  const selectedEntry = selectedDay ? byDate[selectedDay] : null;

  // Sort selected day logs by time ascending (chronological within a day)
  const selectedLogs = useMemo(() => {
    if (!selectedEntry) return [];
    return [...selectedEntry.all].sort((a, b) => {
      const ta = a.createdAt?.toDate?.() ?? new Date(a.createdAt);
      const tb = b.createdAt?.toDate?.() ?? new Date(b.createdAt);
      return ta - tb;
    });
  }, [selectedEntry]);

  // View all
  const allFiltered = useMemo(() => {
    let list = [...logs];
    if (filterMilestone) list = list.filter(l => l.milestoneId === filterMilestone);
    list.sort((a, b) => {
      const ta = a.createdAt?.toDate?.() ?? new Date(a.createdAt);
      const tb = b.createdAt?.toDate?.() ?? new Date(b.createdAt);
      return sortOrder === 'desc' ? tb - ta : ta - tb;
    });
    return list;
  }, [logs, filterMilestone, sortOrder]);

  // ── View all ──────────────────────────────────────────────────────────────
  if (viewAll) {
    return (
      <div className="shared-calendar-section">
        <div className="log-section-header">
          <button className="btn btn-ghost btn-sm" onClick={() => setViewAll(false)}>← back</button>
          <span className="log-section-label" style={{ margin: 0 }}>all dispatches</span>
        </div>

        <div className="log-filters">
          <select className="log-filter-select" value={sortOrder} onChange={e => setSortOrder(e.target.value)}>
            <option value="desc">newest first</option>
            <option value="asc">oldest first</option>
          </select>
          {milestones.length > 0 && (
            <select className="log-filter-select" value={filterMilestone} onChange={e => setFilterMilestone(e.target.value)}>
              <option value="">all waypoints</option>
              {milestones.map(m => (
                <option key={m.id} value={m.id}>{m.title}</option>
              ))}
            </select>
          )}
        </div>

        {allFiltered.length === 0
          ? <div className="log-empty">nothing here.</div>
          : allFiltered.map(log => (
            <LogEntry
              key={log.id}
              log={log}
              currentUserId={currentUserId}
              cahootId={null}
              memberDetails={memberDetails}
              milestones={milestones}
            />
          ))
        }
      </div>
    );
  }

  // ── Calendar view ─────────────────────────────────────────────────────────
  return (
    <div className="shared-calendar-section">
      <div className="shared-cal-label">the record</div>

      <div className="dispatch-calendar">
        <div className="cal-nav">
          <button className="cal-nav-btn" onClick={prevMonth}>←</button>
          <span className="cal-month-label">{monthLabel(year, month)}</span>
          <button className="cal-nav-btn" onClick={nextMonth}>→</button>
        </div>

        <div className="cal-grid">
          {DOW.map(d => <div key={d} className="cal-dow">{d}</div>)}
          {Array.from({ length: firstDow }, (_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const d = i + 1;
            const key = dayKey(d);
            const entry = byDate[key];
            const hasMe = !!entry?.byUid[currentUserId]?.length;
            const partnerHas = partnerIds.map(uid => !!entry?.byUid[uid]?.length);
            const hasAny = hasMe || partnerHas.some(Boolean);
            const isSelected = selectedDay === key;
            const isToday = key === todayKey;

            const cls = [
              'cal-day',
              isSelected ? 'selected' : '',
              isToday ? 'today' : '',
              hasAny ? 'clickable' : '',
            ].filter(Boolean).join(' ');

            return (
              <div
                key={d}
                className={cls}
                onClick={() => hasAny && setSelectedDay(isSelected ? null : key)}
              >
                <span className="cal-day-num">{d}</span>
                {!isSelected && (
                  <div className="cal-day-dots">
                    {hasMe && <span className="cal-dot cal-dot-me" />}
                    {partnerHas[0] && <span className="cal-dot cal-dot-p1" />}
                    {partnerHas[1] && <span className="cal-dot cal-dot-p2" />}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Legend */}
        <div className="cal-legend">
          <span className="cal-legend-item"><span className="cal-dot cal-dot-me" />you</span>
          {partnerIds[0] && <span className="cal-legend-item"><span className="cal-dot cal-dot-p1" />{memberDetails?.[partnerIds[0]]?.displayName || 'them'}</span>}
          {partnerIds[1] && <span className="cal-legend-item"><span className="cal-dot cal-dot-p2" />{memberDetails?.[partnerIds[1]]?.displayName || 'them'}</span>}
        </div>
      </div>

      {/* Day detail */}
      {selectedDay && (
        <div className="cal-day-detail">
          <div className="cal-day-detail-label">{dayLabel(selectedDay)}</div>
          {selectedLogs.length === 0
            ? <div className="log-empty">nothing on this day.</div>
            : selectedLogs.map(log => (
              <LogEntry
                key={log.id}
                log={log}
                currentUserId={currentUserId}
                cahootId={null}
                memberDetails={memberDetails}
                milestones={milestones}
              />
            ))
          }
        </div>
      )}

      {logs.length > 0 && (
        <button className="view-all-btn" onClick={() => setViewAll(true)}>
          view all {logs.length} dispatches →
        </button>
      )}
    </div>
  );
}
