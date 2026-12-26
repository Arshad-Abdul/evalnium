import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, BookOpen, Flame, X, CheckCircle2, FileText, Target, RotateCcw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface SubtopicTimeItem {
  subtopic: string;
  totalSeconds: number;
  questionCount: number;
  avgSeconds: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  accuracyPct: number;
  speedTag: 'Fast' | 'Optimal' | 'Slow';
}

interface SubtopicWeakItem {
  tag: string;
  activeCount: number;
  masteredCount: number;
  totalWrongCount: number;
  recoveryPct: number;
}

export interface SyllabusUnitDef {
  id: string;
  code: string;
  title: string;
  tags?: string[];
  keywords: string[];
}

export interface SyllabusPresetDef {
  id: string;
  label: string;
  description?: string;
  units: SyllabusUnitDef[];
}

interface DayDetail {
  exams: number;
  topicDrills: number;
  qotd: number;
  mistakes: number;
  items: Array<{ type: string; title: string; meta?: string }>;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDateKey(dt: Date): string {
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getLevel(cnt: number): 0 | 1 | 2 | 3 | 4 {
  if (cnt <= 0) return 0;
  if (cnt === 1) return 1;
  if (cnt <= 3) return 2;
  if (cnt <= 6) return 3;
  return 4;
}

export const StudyConsistencyHeatmap: React.FC = () => {
  const { currentUser } = useAuth();
  const [data, setData] = useState<{
    days: Record<string, number>;
    details?: Record<string, DayDetail>;
    availableYears?: number[];
    totalActiveDays: number;
    totalActivities: number;
    currentStreak: number;
    longestStreak: number;
  } | null>(null);
  const [selectedRange, setSelectedRange] = useState<'last365' | number>('last365');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const heatmapScrollRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll heatmap to the latest (rightmost) month on mobile so recent green squares are immediately visible
  useEffect(() => {
    const el = heatmapScrollRef.current;
    if (!el || !data) return;
    requestAnimationFrame(() => {
      el.scrollLeft = el.scrollWidth;
    });
  }, [data, selectedRange]);

  useEffect(() => {
    let active = true;
    setData(null);
    setSelectedDay(null);
    if (!currentUser?.email) return () => { active = false; };
    fetch('/api/dashboard/activity-heatmap', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (active && d?.days) setData(d); })
      .catch(() => {});
    return () => { active = false; };
  }, [currentUser?.email]);

  const { weeks, monthLabels, rangeActivities, rangeActiveDays } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let start: Date;
    let end: Date;
    if (selectedRange === 'last365') {
      end = new Date(today);
      start = new Date(today.getTime() - 364 * 86400000);
    } else {
      start = new Date(selectedRange, 0, 1);
      end = new Date(selectedRange, 11, 31);
    }

    // Align start backward to Sunday (exact GitHub layout)
    const gridStart = new Date(start);
    gridStart.setDate(gridStart.getDate() - gridStart.getDay());
    // Align end forward to Saturday so every week has 7 rows
    const gridEnd = new Date(end);
    gridEnd.setDate(gridEnd.getDate() + (6 - gridEnd.getDay()));

    const cols: Array<Array<{ dateStr: string; count: number; label: string; inRange: boolean }>> = [];
    const months: Array<{ colIndex: number; label: string }> = [];
    let lastMonth = -1;
    let totalInRange = 0;
    let activeInRange = 0;

    let cursor = new Date(gridStart);
    let colIdx = 0;
    while (cursor <= gridEnd) {
      const col: Array<{ dateStr: string; count: number; label: string; inRange: boolean }> = [];
      let monthForCol = -1;
      for (let d = 0; d < 7; d++) {
        const inRange = cursor >= start && cursor <= end;
        const dateStr = formatDateKey(cursor);
        const count = inRange ? (data?.days?.[dateStr] || 0) : 0;
        if (inRange && count > 0) {
          totalInRange += count;
          activeInRange += 1;
        }
        if (d === 0 && inRange) {
          monthForCol = cursor.getMonth();
        } else if (monthForCol === -1 && inRange && cursor.getDate() === 1) {
          monthForCol = cursor.getMonth();
        }
        const label = cursor.toLocaleDateString('en-IN', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
        col.push({ dateStr, count, label, inRange });
        cursor = new Date(cursor.getTime() + 86400000);
      }
      if (monthForCol !== -1 && monthForCol !== lastMonth) {
        // Avoid crowded label right next to previous month label
        if (months.length === 0 || colIdx - months[months.length - 1].colIndex >= 3) {
          months.push({ colIndex: colIdx, label: MONTHS_SHORT[monthForCol] });
        }
        lastMonth = monthForCol;
      }
      cols.push(col);
      colIdx += 1;
    }

    return {
      weeks: cols,
      monthLabels: months,
      rangeActivities: totalInRange,
      rangeActiveDays: activeInRange,
    };
  }, [data, selectedRange]);

  const cellClasses = (level: 0 | 1 | 2 | 3 | 4, inRange: boolean, isSelected: boolean) => {
    if (!inRange) return 'opacity-0 pointer-events-none';
    const ring = isSelected ? 'ring-2 ring-slate-900 ring-offset-1 z-10' : 'hover:ring-1 hover:ring-slate-500';
    if (level === 0) return `bg-[#ebedf0] border-[#d0d7de]/70 ${ring}`;
    if (level === 1) return `bg-[#9be9a8] border-[#80c98e] ${ring}`;
    if (level === 2) return `bg-[#40c463] border-[#30a14e] ${ring}`;
    if (level === 3) return `bg-[#30a14e] border-[#216e39] ${ring}`;
    return `bg-[#216e39] border-[#164f28] ${ring}`;
  };

  if (!data) return null;

  const years = data.availableYears && data.availableYears.length > 0 ? data.availableYears : [new Date().getFullYear()];
  const selectedDayDetail = selectedDay ? data.details?.[selectedDay] : null;
  const selectedDayCount = selectedDay ? (data.days?.[selectedDay] || 0) : 0;
  const selectedDayPretty = selectedDay
    ? new Date(`${selectedDay}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : '';

  return (
    <div className="portal-card p-5 sm:p-6 space-y-4 w-full">
      {/* GitHub-style Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-emerald-600" />
            <span>
              {rangeActivities.toLocaleString()} study {rangeActivities === 1 ? 'activity' : 'activities'}{' '}
              {selectedRange === 'last365' ? 'in the last year' : `in ${selectedRange}`}
            </span>
          </h2>
          <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
            Click any square to inspect that day&apos;s mock tests, topic drills, QOTD answers &amp; mistake reviews
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
            Active: <strong className="text-slate-900">{rangeActiveDays}d</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 inline-flex items-center gap-1">
            <Flame className="w-3 h-3 text-amber-600" />
            Streak: <strong>{data.currentStreak}d</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
            Best: <strong className="text-slate-900">{data.longestStreak}d</strong>
          </span>
          <div className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 ml-1">
            <button
              type="button"
              onClick={() => { setSelectedRange('last365'); setSelectedDay(null); }}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                selectedRange === 'last365' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Last 12m
            </button>
            {years.slice(0, 3).map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => { setSelectedRange(yr); setSelectedDay(null); }}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  selectedRange === yr ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {yr}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 100% Full-Width GitHub Grid */}
      <div className="sm:hidden text-[11px] font-medium text-slate-500 flex items-center justify-between">
        <span>← Swipe for earlier months</span>
        <span>Tap any square</span>
      </div>
      <div ref={heatmapScrollRef} className="w-full overflow-x-auto pb-1">
        <div className="w-full min-w-[680px]">
          {/* Month Headers Row */}
          <div className="flex items-end mb-1.5">
            <div className="w-8 shrink-0" />
            <div
              className="flex-1 grid gap-[3px] relative h-4"
              style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
            >
              {monthLabels.map((m) => (
                <span
                  key={`${m.label}-${m.colIndex}`}
                  style={{ gridColumnStart: m.colIndex + 1 }}
                  className="text-[10.5px] font-medium text-slate-500 whitespace-nowrap leading-none"
                >
                  {m.label}
                </span>
              ))}
            </div>
          </div>

          {/* Weekday Labels + 53-Column Square Matrix */}
          <div className="flex items-stretch">
            <div className="w-8 shrink-0 grid grid-rows-7 gap-[3px] text-[11px] text-slate-500 pr-1.5 select-none">
              <span />
              <span className="flex items-center">Mon</span>
              <span />
              <span className="flex items-center">Wed</span>
              <span />
              <span className="flex items-center">Fri</span>
              <span />
            </div>

            <div
              className="flex-1 grid gap-[3px]"
              style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
            >
              {weeks.map((col, ci) => (
                <div key={ci} className="grid grid-rows-7 gap-[3px]">
                  {col.map((cell) => {
                    const level = getLevel(cell.count);
                    const isSel = selectedDay === cell.dateStr;
                    return (
                      <button
                        key={cell.dateStr}
                        type="button"
                        disabled={!cell.inRange}
                        data-heatmap-cell={cell.inRange ? String(level) : undefined}
                        onClick={() => cell.inRange && setSelectedDay(isSel ? null : cell.dateStr)}
                        title={
                          cell.inRange
                            ? `${cell.count === 0 ? 'No study activity' : `${cell.count} study ${cell.count === 1 ? 'activity' : 'activities'}`} on ${cell.label}`
                            : undefined
                        }
                        aria-label={`${cell.label}: ${cell.count} activities`}
                        className={`w-full aspect-square rounded-[2px] border transition-transform cursor-pointer ${cellClasses(level, cell.inRange, isSel)}`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Footer Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span className="font-mono">
          {data.totalActivities.toLocaleString()} lifetime study actions · {data.totalActiveDays} active days
        </span>
        <div className="flex items-center gap-1.5">
          <span>Less</span>
          {[0, 1, 2, 3, 4].map((lvl) => (
            <span
              key={lvl}
              data-heatmap-cell={String(lvl)}
              className={`w-3 h-3 rounded-[2px] border inline-block ${cellClasses(lvl as 0 | 1 | 2 | 3 | 4, true, false)}`}
            />
          ))}
          <span>More</span>
        </div>
      </div>

      {/* Clickable Day Breakdown Panel (Exact GitHub Contribution Activity Drawer) */}
      {selectedDay && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900">{selectedDayPretty}</h3>
              <p className="text-[11px] text-slate-500">
                {selectedDayCount === 0
                  ? 'No recorded study activity on this date.'
                  : `${selectedDayCount} total ${selectedDayCount === 1 ? 'activity' : 'activities'} recorded`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDay(null)}
              className="p-1 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer"
              aria-label="Close day activity details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {selectedDayDetail && selectedDayCount > 0 && (
            <>
              <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                {selectedDayDetail.exams > 0 && (
                  <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800">
                    Mock Tests: <strong>{selectedDayDetail.exams}</strong>
                  </span>
                )}
                {selectedDayDetail.topicDrills > 0 && (
                  <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800">
                    Topic Drills: <strong>{selectedDayDetail.topicDrills}</strong>
                  </span>
                )}
                {selectedDayDetail.qotd > 0 && (
                  <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
                    QOTD: <strong>{selectedDayDetail.qotd}</strong>
                  </span>
                )}
                {selectedDayDetail.mistakes > 0 && (
                  <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                    Mistake Reviews: <strong>{selectedDayDetail.mistakes}</strong>
                  </span>
                )}
              </div>

              {selectedDayDetail.items.length > 0 && (
                <div className="divide-y divide-slate-200/70 border border-slate-200 rounded-lg bg-white overflow-hidden">
                  {selectedDayDetail.items.map((item, idx) => (
                    <div key={idx} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        {item.type === 'exam' && <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                        {item.type === 'topic_drill' && <Target className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                        {item.type === 'qotd' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                        {item.type === 'mistake_review' && <RotateCcw className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                        <span className="font-medium text-slate-800 truncate">{item.title}</span>
                      </div>
                      {item.meta && (
                        <span className="font-mono text-[11px] font-semibold text-slate-600 shrink-0">
                          {item.meta}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

function matchesUnitTag(subtopicStr: string, unit: SyllabusUnitDef): boolean {
  const lower = String(subtopicStr || '').trim().toLowerCase();
  if (!lower) return false;
  if (Array.isArray(unit.tags) && unit.tags.some((t) => String(t).trim().toLowerCase() === lower)) {
    return true;
  }
  if (Array.isArray(unit.keywords) && unit.keywords.some((kw) => {
    const k = String(kw || '').trim().toLowerCase();
    if (!k) return false;
    if (k.length <= 3) return lower === k || lower.split(/[\s/&,-]+/).includes(k);
    return lower.includes(k);
  })) {
    return true;
  }
  return false;
}

export const SyllabusMasteryTracker: React.FC<{
  subtopicTimeStats: SubtopicTimeItem[];
  subtopicWeakStats: SubtopicWeakItem[];
}> = ({ subtopicTimeStats, subtopicWeakStats }) => {
  const [presets, setPresets] = useState<SyllabusPresetDef[]>([]);
  const [presetKey, setPresetKey] = useState<string>('');

  useEffect(() => {
    let active = true;
    fetch('/api/syllabus-presets')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && Array.isArray(d?.presets) && d.presets.length > 0) {
          setPresets(d.presets);
          setPresetKey((prev) => prev || d.presets[0].id);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const { computedUnits, unmappedPracticedCount } = useMemo(() => {
    if (presetKey === 'dynamic' || presets.length === 0) {
      return {
        computedUnits: subtopicTimeStats.slice(0, 12).map((s, idx) => ({
          id: `dyn_${idx}`,
          code: `#${idx + 1}`,
          title: s.subtopic,
          questionsPracticed: s.questionCount,
          accuracyPct: s.accuracyPct,
          avgSeconds: s.avgSeconds,
          activeWeak: subtopicWeakStats.find((w) => w.tag.toLowerCase() === s.subtopic.toLowerCase())?.activeCount || 0,
        })),
        unmappedPracticedCount: 0,
      };
    }

    const activePreset = presets.find((p) => p.id === presetKey) || presets[0];
    const matchedSubtopicsAny = new Set<string>();

    const units = activePreset.units.map((u) => {
      let qCount = 0;
      let correct = 0;
      let wrong = 0;
      let totalSecs = 0;
      let activeWeak = 0;

      for (const st of subtopicTimeStats) {
        if (matchesUnitTag(st.subtopic, u)) {
          matchedSubtopicsAny.add(st.subtopic.toLowerCase());
          qCount += st.questionCount;
          correct += st.correctCount;
          wrong += st.wrongCount;
          totalSecs += st.totalSeconds;
        }
      }
      for (const wk of subtopicWeakStats) {
        if (matchesUnitTag(wk.tag, u)) {
          activeWeak += wk.activeCount;
        }
      }

      const attempted = correct + wrong;
      const accuracyPct = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
      const avgSeconds = qCount > 0 ? Math.round(totalSecs / qCount) : 0;
      return {
        id: u.id,
        code: u.code,
        title: u.title,
        questionsPracticed: qCount,
        accuracyPct,
        avgSeconds,
        activeWeak,
      };
    });

    const unmapped = subtopicTimeStats.filter((st) => !matchedSubtopicsAny.has(st.subtopic.toLowerCase())).length;
    return { computedUnits: units, unmappedPracticedCount: unmapped };
  }, [presetKey, presets, subtopicTimeStats, subtopicWeakStats]);

  const coveredUnits = computedUnits.filter((u) => u.questionsPracticed > 0);
  const coveredCount = coveredUnits.length;
  const overallAvg = coveredCount > 0
    ? Math.round(coveredUnits.reduce((acc, u) => acc + u.accuracyPct, 0) / coveredCount)
    : 0;
  const strongestUnit = coveredCount > 0
    ? [...coveredUnits].sort((a, b) => b.accuracyPct - a.accuracyPct || b.questionsPracticed - a.questionsPracticed)[0]
    : null;
  const weakestUnit = coveredCount > 1
    ? [...coveredUnits].sort((a, b) => a.accuracyPct - b.accuracyPct || b.activeWeak - a.activeWeak)[0]
    : (coveredCount === 1 && coveredUnits[0].accuracyPct < 70 ? coveredUnits[0] : null);

  const launchUnitPractice = (unitId: string, label: string) => {
    window.dispatchEvent(
      new CustomEvent('evalnium:launch-topic-practice', {
        detail: {
          mode: presetKey === 'dynamic' ? 'subtopic' : 'syllabus_unit',
          syllabusExamId: presetKey,
          syllabusUnitId: unitId,
          topic: label,
          source: 'dashboard_syllabus',
        },
      })
    );
  };

  return (
    <div className="portal-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <BookOpen className="hidden sm:block w-4 h-4 text-blue-600 shrink-0" />
            <h2 className="hidden sm:block text-sm font-bold text-slate-900">Syllabus Mastery Tracker</h2>
            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-mono font-semibold text-slate-600">
              {coveredCount}/{computedUnits.length} units practiced{coveredCount > 0 ? ` · ${overallAvg}% avg` : ''}
            </span>
          </div>
          <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
            Maps your tagged exam performance &amp; mistakes across admin-curated exam syllabus units
          </p>
        </div>

        <select
          value={presetKey || 'dynamic'}
          onChange={(e) => setPresetKey(e.target.value)}
          aria-label="Select exam syllabus"
          className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer shrink-0"
        >
          {presets.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
          <option value="dynamic">All Practiced Subtopics (Dynamic)</option>
        </select>
      </div>

      {/* Strongest & Weakest Syllabus Unit Highlights */}
      {(strongestUnit || weakestUnit) && (
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 text-xs">
          {strongestUnit && (
            <div className="w-full sm:w-auto max-w-full px-3 py-2 sm:py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
              <span className="font-semibold shrink-0">Strongest:</span>
              <span className="font-mono font-bold shrink-0">{strongestUnit.code}</span>
              <span className="truncate min-w-0 flex-1 sm:flex-initial sm:max-w-[200px]">{strongestUnit.title}</span>
              <span className="font-mono font-bold text-emerald-700 shrink-0">({strongestUnit.accuracyPct}%)</span>
            </div>
          )}
          {weakestUnit && (!strongestUnit || weakestUnit.id !== strongestUnit.id) && (
            <div className="w-full sm:w-auto max-w-full px-3 py-2 sm:py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
              <span className="font-semibold shrink-0">Weakest:</span>
              <span className="font-mono font-bold shrink-0">{weakestUnit.code}</span>
              <span className="truncate min-w-0 flex-1 sm:flex-initial sm:max-w-[200px]">{weakestUnit.title}</span>
              <span className="font-mono font-bold text-rose-700 shrink-0">({weakestUnit.accuracyPct}%)</span>
              {presetKey !== 'dynamic' && (
                <button
                  type="button"
                  onClick={() => launchUnitPractice(weakestUnit.id, `${weakestUnit.code}: ${weakestUnit.title}`)}
                  className="ml-auto sm:ml-1 text-[11px] font-bold text-rose-800 underline hover:text-rose-950 cursor-pointer shrink-0"
                >
                  Practice →
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {computedUnits.map((u) => {
          const statusLabel =
            u.questionsPracticed === 0
              ? 'Not Started'
              : u.accuracyPct >= 70
                ? 'Strong'
                : u.accuracyPct >= 50
                  ? 'In Progress'
                  : 'Needs Focus';
          const statusClass =
            u.questionsPracticed === 0
              ? 'text-slate-400'
              : u.accuracyPct >= 70
                ? 'text-emerald-700'
                : u.accuracyPct >= 50
                  ? 'text-amber-700'
                  : 'text-rose-700';
          const barClass =
            u.questionsPracticed === 0
              ? 'bg-slate-200'
              : u.accuracyPct >= 70
                ? 'bg-emerald-600'
                : u.accuracyPct >= 50
                  ? 'bg-amber-500'
                  : 'bg-rose-500';

          return (
            <div key={u.id} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-2">
              <div className="flex items-start justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="font-mono text-[10.5px] font-bold text-blue-700 mr-1.5">{u.code}</span>
                  <span className="font-semibold text-slate-900">{u.title}</span>
                </div>
                <span className={`font-mono text-[11px] font-bold shrink-0 ${statusClass}`}>
                  {u.questionsPracticed > 0 ? `${u.accuracyPct}%` : '—'}
                </span>
              </div>

              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${barClass}`}
                  style={{ width: `${u.questionsPracticed > 0 ? Math.max(6, u.accuracyPct) : 0}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  {u.questionsPracticed > 0
                    ? `${u.questionsPracticed} Qs${u.avgSeconds > 0 ? ` · ${u.avgSeconds}s/Q` : ''}${u.activeWeak > 0 ? ` · ${u.activeWeak} weak` : ''}`
                    : 'No questions attempted yet'}
                </span>
                <span className={`font-semibold ${statusClass}`}>{statusLabel}</span>
              </div>
            </div>
          );
        })}
      </div>

      {unmappedPracticedCount > 0 && presetKey !== 'dynamic' && (
        <p className="text-[11px] text-slate-500">
          Note: {unmappedPracticedCount} additional practiced subtopics fall outside this exam&apos;s mapped units — switch to{' '}
          <button
            type="button"
            onClick={() => setPresetKey('dynamic')}
            className="text-blue-700 font-semibold hover:underline cursor-pointer"
          >
            All Practiced Subtopics
          </button>{' '}
          to view them.
        </p>
      )}
    </div>
  );
};
