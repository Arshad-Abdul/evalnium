import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, BookOpen, Flame } from 'lucide-react';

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

interface SyllabusUnitDef {
  id: string;
  code: string;
  title: string;
  keywords: string[];
}

const SYLLABUS_PRESETS: Record<string, { label: string; units: SyllabusUnitDef[] }> = {
  ugc_net_lis: {
    label: 'UGC NET Paper 2 — LIS (10 Units)',
    units: [
      { id: 'u1', code: 'Unit I', title: 'Data, Information, Knowledge & Communication', keywords: ['information', 'communication', 'knowledge', 'ipr', 'copyright', 'rti', 'right to information', 'plagiarism', 'scholarly', 'open access'] },
      { id: 'u2', code: 'Unit II', title: 'Historical Development, Five Laws & Legislation', keywords: ['five laws', 'ranganathan', 'legislation', 'public libraries act', 'history', 'association', 'ila', 'ifla', 'ala', 'rrrlf', 'delivery of books'] },
      { id: 'u3', code: 'Unit III', title: 'Information Sources (Primary, Secondary, Tertiary)', keywords: ['source', 'reference', 'encyclopedia', 'dictionary', 'directory', 'yearbook', 'bibliography', 'abstract', 'index'] },
      { id: 'u4', code: 'Unit IV', title: 'Community Information & Reference Services', keywords: ['reference service', 'cas', 'sdi', 'alerting', 'user study', 'user education', 'information literacy', 'document delivery'] },
      { id: 'u5', code: 'Unit V', title: 'Universe of Knowledge, Classification & Cataloguing', keywords: ['classification', 'ddc', 'dewey', 'colon', 'cc', 'udc', 'catalogu', 'cataloging', 'aacr', 'rda', 'marc', 'frbr', 'isbd', 'indexing', 'thesaurus', 'skos', 'subject heading'] },
      { id: 'u6', code: 'Unit VI', title: 'Management of Libraries & Information Centres', keywords: ['management', 'tqm', 'budget', 'ppbs', 'zbb', 'acquisition', 'collection', 'serial', 'preservation', 'conservation', 'hrm', 'marketing', 'building'] },
      { id: 'u7', code: 'Unit VII', title: 'Computer Technology, Networking & Web Standards', keywords: ['computer', 'network', 'internet', 'protocol', 'tcp', 'osi', 'semantic web', 'xml', 'dublin core', 'metadata', 'ict', 'cloud', 'ai', 'blockchain'] },
      { id: 'u8', code: 'Unit VIII', title: 'Library Automation, Digital Libraries & Consortia', keywords: ['automation', 'koha', 'soul', 'dspace', 'eprints', 'greenstone', 'rfid', 'opac', 'digital library', 'institutional repository', 'inflibnet', 'delnet', 'consortia', 'shodhganga', 'onos'] },
      { id: 'u9', code: 'Unit IX', title: 'Research Methodology & Bibliometrics', keywords: ['research', 'hypothesis', 'sampling', 'bibliometric', 'scientometric', 'webometric', 'citation', 'h-index', 'impact factor', 'bradford', 'lotka', 'zipf', 'statistics'] },
      { id: 'u10', code: 'Unit X', title: 'Academic, Public & Special Library Systems', keywords: ['academic library', 'university library', 'school library', 'public library', 'special library', 'national library', 'nep', 'ugc', 'naac'] },
    ],
  },
  ugc_net_p1: {
    label: 'UGC NET Paper 1 — General Aptitude (10 Units)',
    units: [
      { id: 'p1', code: 'Unit I', title: 'Teaching Aptitude', keywords: ['teaching', 'pedagogy', 'learner', 'swayam', 'mooc', 'evaluation'] },
      { id: 'p2', code: 'Unit II', title: 'Research Aptitude', keywords: ['research', 'hypothesis', 'sampling', 'thesis', 'ethics', 'plagiarism'] },
      { id: 'p3', code: 'Unit III', title: 'Comprehension', keywords: ['comprehension', 'passage', 'reading'] },
      { id: 'p4', code: 'Unit IV', title: 'Communication', keywords: ['communication', 'barrier', 'classroom', 'mass media'] },
      { id: 'p5', code: 'Unit V', title: 'Mathematical Reasoning & Aptitude', keywords: ['math', 'number series', 'percentage', 'ratio', 'average', 'profit'] },
      { id: 'p6', code: 'Unit VI', title: 'Logical Reasoning', keywords: ['logic', 'syllogism', 'indian logic', 'pramana', 'hetvabhasa', 'fallacy', 'deductive'] },
      { id: 'p7', code: 'Unit VII', title: 'Data Interpretation', keywords: ['data interpretation', 'table', 'chart', 'graph'] },
      { id: 'p8', code: 'Unit VIII', title: 'Information & Communication Technology (ICT)', keywords: ['ict', 'computer', 'internet', 'memory', 'network', 'cyber', 'digital'] },
      { id: 'p9', code: 'Unit IX', title: 'People, Development & Environment', keywords: ['environment', 'sdg', 'mdg', 'pollution', 'climate', 'paris', 'kyoto', 'solar'] },
      { id: 'p10', code: 'Unit X', title: 'Higher Education System', keywords: ['higher education', 'ugc', 'aicte', 'naac', 'nep', 'nirf', 'university', 'ancient'] },
    ],
  },
  kvs_nvs_dsssb: {
    label: 'KVS / NVS / DSSSB / EMRS Librarian (6 Modules)',
    units: [
      { id: 'k1', code: 'Module 1', title: 'Foundations of Library & Information Science', keywords: ['five laws', 'ranganathan', 'legislation', 'public library', 'school library', 'association', 'history', 'ipr'] },
      { id: 'k2', code: 'Module 2', title: 'Knowledge Organization (DDC, CC, UDC, AACR2, MARC)', keywords: ['classification', 'ddc', 'colon', 'cc', 'udc', 'catalogu', 'aacr', 'rda', 'marc', 'isbd', 'indexing'] },
      { id: 'k3', code: 'Module 3', title: 'Information Technology & Library Automation', keywords: ['automation', 'koha', 'soul', 'dspace', 'rfid', 'opac', 'ict', 'computer', 'network', 'internet', 'digital'] },
      { id: 'k4', code: 'Module 4', title: 'Management of Libraries & Stock Verification', keywords: ['management', 'budget', 'acquisition', 'circulation', 'newark', 'browne', 'stock', 'preservation', 'serial'] },
      { id: 'k5', code: 'Module 5', title: 'Information Sources & Reference Services', keywords: ['source', 'reference', 'encyclopedia', 'dictionary', 'bibliography', 'cas', 'sdi', 'user'] },
      { id: 'k6', code: 'Module 6', title: 'Library Users, Literacy & Academic Standards', keywords: ['literacy', 'academic', 'nep', 'cbse', 'ncert', 'reading', 'extension'] },
    ],
  },
};

export const StudyConsistencyHeatmap: React.FC = () => {
  const [data, setData] = useState<{
    days: Record<string, number>;
    totalActiveDays: number;
    totalActivities: number;
    currentStreak: number;
    longestStreak: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/dashboard/activity-heatmap', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (active && d?.days) setData(d); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const weeks = useMemo(() => {
    const today = new Date();
    const totalDays = 26 * 7; // Crisp 6-month (182-day) readable heatmap fits cleanly on desktop & scrolls on mobile
    const start = new Date(today.getTime() - (totalDays - 1) * 86400000);
    // Align to Sunday
    start.setDate(start.getDate() - start.getDay());
    const cols: Array<Array<{ dateStr: string; count: number; label: string }>> = [];
    let cursor = new Date(start);
    while (cursor <= today) {
      const col: Array<{ dateStr: string; count: number; label: string }> = [];
      for (let d = 0; d < 7; d++) {
        const yyyy = cursor.getFullYear();
        const mm = String(cursor.getMonth() + 1).padStart(2, '0');
        const dd = String(cursor.getDate()).padStart(2, '0');
        const dateStr = `${yyyy}-${mm}-${dd}`;
        const count = data?.days?.[dateStr] || 0;
        const label = cursor.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        col.push({ dateStr, count, label });
        cursor = new Date(cursor.getTime() + 86400000);
      }
      cols.push(col);
    }
    return cols;
  }, [data]);

  const cellColor = (cnt: number) => {
    if (cnt <= 0) return 'bg-slate-100 border-slate-200/70';
    if (cnt === 1) return 'bg-emerald-200 border-emerald-300';
    if (cnt <= 3) return 'bg-emerald-400 border-emerald-500';
    if (cnt <= 6) return 'bg-emerald-600 border-emerald-700';
    return 'bg-emerald-800 border-emerald-900';
  };

  if (!data) return null;

  return (
    <div className="portal-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-emerald-600" />
            <span>Study Consistency Heatmap</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Daily mock tests, QOTD answers, topic drills, and mistake reviews over the last 6 months
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-600">
          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
            Active Days: <strong className="text-slate-900">{data.totalActiveDays}</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 inline-flex items-center gap-1">
            <Flame className="w-3 h-3 text-amber-600" />
            Streak: <strong>{data.currentStreak}d</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
            Best: <strong className="text-slate-900">{data.longestStreak}d</strong>
          </span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="inline-flex gap-1 min-w-max">
          {weeks.map((col, ci) => (
            <div key={ci} className="flex flex-col gap-1">
              {col.map((cell) => (
                <div
                  key={cell.dateStr}
                  title={`${cell.label}: ${cell.count} ${cell.count === 1 ? 'activity' : 'activities'}`}
                  className={`w-3.5 h-3.5 rounded-[3px] border ${cellColor(cell.count)}`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <span className="font-mono">{data.totalActivities} total recorded study actions</span>
        <div className="flex items-center gap-1.5">
          <span>Less</span>
          <span className="w-3 h-3 rounded-[2px] bg-slate-100 border border-slate-200" />
          <span className="w-3 h-3 rounded-[2px] bg-emerald-200 border border-emerald-300" />
          <span className="w-3 h-3 rounded-[2px] bg-emerald-400 border border-emerald-500" />
          <span className="w-3 h-3 rounded-[2px] bg-emerald-600 border border-emerald-700" />
          <span className="w-3 h-3 rounded-[2px] bg-emerald-800 border border-emerald-900" />
          <span>More</span>
        </div>
      </div>
    </div>
  );
};

export const SyllabusMasteryTracker: React.FC<{
  subtopicTimeStats: SubtopicTimeItem[];
  subtopicWeakStats: SubtopicWeakItem[];
}> = ({ subtopicTimeStats, subtopicWeakStats }) => {
  const [presetKey, setPresetKey] = useState<string>('ugc_net_lis');

  const computedUnits = useMemo(() => {
    if (presetKey === 'dynamic') {
      return subtopicTimeStats.slice(0, 12).map((s, idx) => ({
        id: `dyn_${idx}`,
        code: `#${idx + 1}`,
        title: s.subtopic,
        questionsPracticed: s.questionCount,
        accuracyPct: s.accuracyPct,
        avgSeconds: s.avgSeconds,
        activeWeak: subtopicWeakStats.find((w) => w.tag.toLowerCase() === s.subtopic.toLowerCase())?.activeCount || 0,
      }));
    }

    const preset = SYLLABUS_PRESETS[presetKey] || SYLLABUS_PRESETS.ugc_net_lis;
    return preset.units.map((u) => {
      let qCount = 0;
      let correct = 0;
      let wrong = 0;
      let totalSecs = 0;
      let activeWeak = 0;

      for (const st of subtopicTimeStats) {
        const lower = st.subtopic.toLowerCase();
        if (u.keywords.some((kw) => lower.includes(kw))) {
          qCount += st.questionCount;
          correct += st.correctCount;
          wrong += st.wrongCount;
          totalSecs += st.totalSeconds;
        }
      }
      for (const wk of subtopicWeakStats) {
        const lower = wk.tag.toLowerCase();
        if (u.keywords.some((kw) => lower.includes(kw))) {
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
  }, [presetKey, subtopicTimeStats, subtopicWeakStats]);

  const coveredCount = computedUnits.filter((u) => u.questionsPracticed > 0).length;
  const overallAvg = coveredCount > 0
    ? Math.round(computedUnits.filter((u) => u.questionsPracticed > 0).reduce((acc, u) => acc + u.accuracyPct, 0) / coveredCount)
    : 0;

  return (
    <div className="portal-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
            <h2 className="text-sm font-bold text-slate-900">Syllabus Mastery Tracker</h2>
            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10.5px] font-mono font-semibold text-slate-600">
              {coveredCount}/{computedUnits.length} units practiced{coveredCount > 0 ? ` · ${overallAvg}% avg` : ''}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Maps your tagged exam performance &amp; mistakes across official syllabus units
          </p>
        </div>

        <select
          value={presetKey}
          onChange={(e) => setPresetKey(e.target.value)}
          aria-label="Select exam syllabus"
          className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer shrink-0"
        >
          <option value="ugc_net_lis">UGC NET Paper 2 — LIS (10 Units)</option>
          <option value="ugc_net_p1">UGC NET Paper 1 — Aptitude (10 Units)</option>
          <option value="kvs_nvs_dsssb">KVS / NVS / DSSSB Librarian (6 Modules)</option>
          <option value="dynamic">All Practiced Subtopics (Dynamic)</option>
        </select>
      </div>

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
    </div>
  );
};
