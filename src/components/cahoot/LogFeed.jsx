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
  // parse as local date (avoid UTC shift)
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

export default function LogFeed({ logs, currentUserId, cahootId, memberDetails, milestones, filterAuthorId }) {
  const today = new Date();
  const todayKey = getDateKey({ toDate: () => today });

  const [calMonth, setCalMonth] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [selectedDay, setSelectedDay] = useState(null);
  const [viewAll, setViewAll] = useState(false);
  const [sortOrder, setSortOrder] = useState('desc');
  const [filterMilestone, setFilterMilestone] = useState('');

  const filtered = filterAuthorId === null
    ? logs
    : logs.filter(l => l.authorId === filterAuthorId);

  // Group by date
  const byDate = useMemo(() => {
    const map = {};
    filtered.forEach(l => {
      const key = getDateKey(l.createdAt);
      if (key) {
        if (!map[key]) map[key] = [];
        map[key].push(l);
      }
    });
    return map;
  }, [filtered]);

  const activeDays = new Set(Object.keys(byDate));

  // Calendar
  const { year, month } = calMonth;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDow = new Date(year, month, 1).getDay();

  function dayKey(d) {
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function prevMonth() {
    setCalMonth(c => c.month === 0
      ? { year: c.year - 1, month: 11 }
      : { year: c.year, month: c.month - 1 });
    setSelectedDay(null);
  }

  function nextMonth() {
    setCalMonth(c => c.month === 11
      ? { year: c.year + 1, month: 0 }
      : { year: c.year, month: c.month + 1 });
    setSelectedDay(null);
  }

  // Relevant milestones for filter (own waypoints only in parallel mode)
  const filterableMilestones = milestones.filter(m =>
    filterAuthorId === null || m.ownerId === filterAuthorId
  );

  // View all list
  const allFiltered = useMemo(() => {
    let list = [...filtered];
    if (filterMilestone) list = list.filter(l => l.milestoneId === filterMilestone);
    if (sortOrder === 'asc') list = [...list].reverse();
    return list;
  }, [filtered, filterMilestone, sortOrder]);

  const recent3 = filtered.slice(0, 3);
  const selectedLogs = selectedDay ? (byDate[selectedDay] || []) : [];

  // ── View all ──────────────────────────────────────────────────────────────
  if (viewAll) {
    return (
      <div className="log-section">
        <div className="log-section-header">
          <button className="btn btn-ghost btn-sm" onClick={() => setViewAll(false)}>← back</button>
          <span className="log-section-label" style={{ margin: 0 }}>all dispatches</span>
        </div>

        <div className="log-filters">
          <select className="log-filter-select" value={sortOrder} onChange={e => setSortOrder(e.target.value)}>
            <option value="desc">newest first</option>
            <option value="asc">oldest first</option>
          </select>
          {filterableMilestones.length > 0 && (
            <select className="log-filter-select" value={filterMilestone} onChange={e => setFilterMilestone(e.target.value)}>
              <option value="">all waypoints</option>
              {filterableMilestones.map(m => (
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
              cahootId={cahootId}
              memberDetails={memberDetails}
              milestones={milestones}
            />
          ))
        }
      </div>
    );
  }

  // ── Default view ──────────────────────────────────────────────────────────
  return (
    <div className="log-section">
      <div className="log-section-label">dispatches</div>

      {/* Recent 3 */}
      {recent3.length === 0
        ? <div className="log-empty">nothing filed yet. what are you scheming?</div>
        : recent3.map(log => (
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

      {/* Calendar */}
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
            const hasLog = activeDays.has(key);
            const isSelected = selectedDay === key;
            const isToday = key === todayKey;
            return (
              <div
                key={d}
                className={[
                  'cal-day',
                  hasLog ? 'has-dispatch' : '',
                  isSelected ? 'selected' : '',
                  isToday ? 'today' : '',
                  hasLog ? 'clickable' : '',
                ].filter(Boolean).join(' ')}
                onClick={() => hasLog && setSelectedDay(isSelected ? null : key)}
              >
                {d}
              </div>
            );
          })}
        </div>
      </div>

      {/* Day detail */}
      {selectedDay && (
        <div className="cal-day-detail">
          <div className="cal-day-detail-label">{dayLabel(selectedDay)}</div>
          {selectedLogs.map(log => (
            <LogEntry
              key={log.id}
              log={log}
              currentUserId={currentUserId}
              cahootId={cahootId}
              memberDetails={memberDetails}
              milestones={milestones}
            />
          ))}
        </div>
      )}

      {/* View all */}
      {filtered.length > 3 && (
        <button className="view-all-btn" onClick={() => setViewAll(true)}>
          view all {filtered.length} dispatches →
        </button>
      )}
    </div>
  );
}
