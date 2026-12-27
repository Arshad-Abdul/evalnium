import React, { useEffect, useMemo, useState } from 'react';
import {
  Wrench,
  Calculator,
  Clock,
  BookMarked,
  Plus,
  Trash2,
  Copy,
  Check,
  Printer,
  Search,
  X,
  ArrowUpDown,
  Shuffle,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  BookOpen,
  Scale,
  Tag,
  TrendingUp,
} from 'lucide-react';
import {
  CHRONO_CATEGORY_META,
  INDIAN_LIBRARY_ACTS,
  LIS_CHRONO_MILESTONES,
  type ChronoCategory,
  type ChronoMilestone,
} from '../../data/lisChronoData';
import {
  COLON_PMEST_FACETS,
  DDC_AUXILIARY_TABLES,
  DDC_MAIN_AND_DIVISIONS,
  MARC21_TAGS,
  type MarcBlock,
} from '../../data/lisMarcDdcData';
import {
  UGC_NET_LIS_CUTOFFS,
  NET_CATEGORY_META,
  type NetCategoryKey,
} from '../../data/ugcNetCutoffData';
import { toast } from '../../utils/feedback';
import { EditorialReviewerStrip } from '../common/EditorialReviewerStrip';

export type LisToolId = 'experience-calculator' | 'chrono-atlas' | 'marc-ddc-finder' | 'ugc-net-cutoff';

interface LisToolsConfig {
  enabled: boolean;
  enableExperienceCalculator: boolean;
  enableChronoAtlas: boolean;
  enableMarcDdcFinder: boolean;
  enableUgcNetCutoff: boolean;
  noticeBanner: string;
  customMilestones: ChronoMilestone[];
}

interface LisToolsPageProps {
  initialTool?: LisToolId;
  onToolChange?: (tool: LisToolId) => void;
  onLaunchSubtopicPractice?: (topic: string) => void;
}

interface ServiceSpell {
  id: string;
  organization: string;
  designation: string;
  payLevel: string;
  startDate: string;
  endDate: string;
  tillCutoff: boolean;
}

const PAY_LEVEL_OPTIONS = [
  'Trainee / Apprenticeship',
  'Contractual / Consolidated',
  'Level 2 (GP 1900)',
  'Level 3 (GP 2000)',
  'Level 4 (GP 2400)',
  'Level 5 (GP 2800)',
  'Level 6 (GP 4200)',
  'Level 7 (GP 4600)',
  'Level 8 (GP 4800)',
  'Level 10 / Academic Level 10 (Asst. Librarian)',
  'Academic Level 11 (Sr. Scale)',
  'Academic Level 12 (Deputy Librarian)',
  'Academic Level 13A / 14 (Librarian)',
];

const POST_PRESETS = [
  { id: 'kvs_nvs', label: 'KVS / NVS Librarian', maxAge: 35, note: 'Standard KVS/NVS upper age limit: 35 yrs (UR); women candidates get +10 yrs in KVS.' },
  { id: 'dsssb', label: 'DSSSB Librarian', maxAge: 30, note: 'Standard DSSSB Librarian upper age limit: 30 yrs (UR).' },
  { id: 'iit_la', label: 'IIT / NIT Library Assistant (L-3/4)', maxAge: 27, note: 'Typical IIT/NIT Jr. Library Assistant limit: 27–30 yrs (check institute advt).' },
  { id: 'iit_pa', label: 'IIT / NIT Professional Asst. / JLS (L-6)', maxAge: 32, note: 'Typical Level 6 post limit: 32–35 yrs + 2–5 yrs experience in Level 4/5.' },
  { id: 'cu_al', label: 'Central Univ. Asst. Librarian (AL-10)', maxAge: 40, note: 'UGC Regulations 2018: Many universities have no upper age limit; some specify 35–40 yrs.' },
  { id: 'dl', label: 'Deputy Librarian (AL-12)', maxAge: 50, note: 'UGC 2018: 8 years experience as Assistant University Librarian / College Librarian.' },
  { id: 'custom', label: 'Custom Post', maxAge: 35, note: 'Enter your exact advertisement upper age limit below.' },
];

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseUtcDate(dateStr: string): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/** Exact calendar years, months, days between start and end (inclusive option for service spells) */
function diffCalendarYMD(startStr: string, endStr: string, inclusiveDay = false): { years: number; months: number; days: number; totalDays: number } | null {
  const s = parseUtcDate(startStr);
  const eRaw = parseUtcDate(endStr);
  if (!s || !eRaw || eRaw.getTime() < s.getTime()) return null;

  const e = new Date(eRaw.getTime());
  if (inclusiveDay) {
    e.setUTCDate(e.getUTCDate() + 1);
  }

  let years = e.getUTCFullYear() - s.getUTCFullYear();
  let months = e.getUTCMonth() - s.getUTCMonth();
  let days = e.getUTCDate() - s.getUTCDate();

  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), 0)).getUTCDate();
    days += prevMonthLastDay;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const totalDays = Math.max(0, Math.round((e.getTime() - s.getTime()) / 86400000));
  return { years, months, days, totalDays };
}

function daysToYMD(totalDays: number): { years: number; months: number; days: number } {
  const safe = Math.max(0, Math.floor(totalDays));
  const years = Math.floor(safe / 365);
  const remAfterYears = safe % 365;
  const months = Math.floor(remAfterYears / 30);
  const days = remAfterYears % 30;
  return { years, months, days };
}

function formatYMD(v: { years: number; months: number; days: number }): string {
  const parts: string[] = [];
  if (v.years > 0) parts.push(`${v.years} yr${v.years > 1 ? 's' : ''}`);
  if (v.months > 0) parts.push(`${v.months} mo${v.months > 1 ? 's' : ''}`);
  if (v.days > 0 || parts.length === 0) parts.push(`${v.days} day${v.days === 1 ? '' : 's'}`);
  return parts.join(', ');
}

function logToolEvent(toolId: string, actionType: string, metaSummary = '') {
  fetch('/api/tools/event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ toolId, actionType, metaSummary }),
  }).catch(() => {});
}

export const LisToolsPage: React.FC<LisToolsPageProps> = ({
  initialTool = 'experience-calculator',
  onToolChange,
  onLaunchSubtopicPractice,
}) => {
  const [activeTool, setActiveTool] = useState<LisToolId>(initialTool);
  const [config, setConfig] = useState<LisToolsConfig>({
    enabled: true,
    enableExperienceCalculator: true,
    enableChronoAtlas: true,
    enableMarcDdcFinder: true,
    enableUgcNetCutoff: true,
    noticeBanner: '',
    customMilestones: [],
  });
  const [cutoffCategory, setCutoffCategory] = useState<NetCategoryKey>('UR');
  const [myP1Marks, setMyP1Marks] = useState<number>(62);
  const [myP2Marks, setMyP2Marks] = useState<number>(126);

  useEffect(() => {
    setActiveTool(initialTool);
  }, [initialTool]);

  useEffect(() => {
    let mounted = true;
    fetch('/api/tools/config', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!mounted || !data?.config) return;
        setConfig({
          enabled: data.config.enabled !== false,
          enableExperienceCalculator: data.config.enableExperienceCalculator !== false,
          enableChronoAtlas: data.config.enableChronoAtlas !== false,
          enableMarcDdcFinder: data.config.enableMarcDdcFinder !== false,
          enableUgcNetCutoff: data.config.enableUgcNetCutoff !== false,
          noticeBanner: String(data.config.noticeBanner || ''),
          customMilestones: Array.isArray(data.config.customMilestones) ? data.config.customMilestones : [],
        });
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    logToolEvent(activeTool, 'view');
  }, [activeTool]);

  const switchTool = (tool: LisToolId) => {
    setActiveTool(tool);
    onToolChange?.(tool);
  };

  // =========================================================
  // TOOL 1 STATE: EXPERIENCE & AGE-RELAXATION CALCULATOR
  // =========================================================
  const [cutoffDate, setCutoffDate] = useState<string>(todayIsoDate());
  const [postPreset, setPostPreset] = useState<string>('iit_pa');
  const [dob, setDob] = useState<string>('1996-08-15');
  const [urUpperAge, setUrUpperAge] = useState<number>(32);
  const [category, setCategory] = useState<'UR' | 'EWS' | 'OBC' | 'SC_ST'>('UR');
  const [pwbd, setPwbd] = useState<boolean>(false);
  const [centralGovtEmp, setCentralGovtEmp] = useState<boolean>(false);
  const [spells, setSpells] = useState<ServiceSpell[]>([
    {
      id: 'sp_1',
      organization: 'Central / IIT Library',
      designation: 'Library Trainee',
      payLevel: 'Trainee / Apprenticeship',
      startDate: '2022-07-01',
      endDate: '2023-06-30',
      tillCutoff: false,
    },
    {
      id: 'sp_2',
      organization: 'Institute Library',
      designation: 'Library Assistant',
      payLevel: 'Level 4 (GP 2400)',
      startDate: '2023-08-01',
      endDate: todayIsoDate(),
      tillCutoff: true,
    },
  ]);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  const addSpell = () => {
    setSpells((prev) => [
      ...prev,
      {
        id: `sp_${Date.now()}`,
        organization: '',
        designation: 'Library Assistant',
        payLevel: 'Level 4 (GP 2400)',
        startDate: '',
        endDate: cutoffDate,
        tillCutoff: false,
      },
    ]);
  };

  const removeSpell = (id: string) => {
    setSpells((prev) => (prev.length > 1 ? prev.filter((s) => s.id !== id) : prev));
  };

  const updateSpell = (id: string, patch: Partial<ServiceSpell>) => {
    setSpells((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const experienceReport = useMemo(() => {
    const validRanges: Array<{ startMs: number; endMs: number; days: number; payLevel: string; spell: ServiceSpell; ymd: { years: number; months: number; days: number } }> = [];
    let rawTotalDays = 0;
    const byPayLevel = new Map<string, number>();

    for (const sp of spells) {
      const effectiveEnd = sp.tillCutoff ? cutoffDate : sp.endDate;
      const diff = diffCalendarYMD(sp.startDate, effectiveEnd, true);
      if (!diff) continue;
      const s = parseUtcDate(sp.startDate)!;
      const e = parseUtcDate(effectiveEnd)!;
      rawTotalDays += diff.totalDays;
      byPayLevel.set(sp.payLevel, (byPayLevel.get(sp.payLevel) || 0) + diff.totalDays);
      validRanges.push({
        startMs: s.getTime(),
        endMs: e.getTime() + 86400000, // exclusive end
        days: diff.totalDays,
        payLevel: sp.payLevel,
        spell: sp,
        ymd: { years: diff.years, months: diff.months, days: diff.days },
      });
    }

    // Merge overlapping intervals to compute true non-overlapping service days
    const sorted = [...validRanges].sort((a, b) => a.startMs - b.startMs);
    const merged: Array<{ startMs: number; endMs: number }> = [];
    for (const r of sorted) {
      if (merged.length === 0 || r.startMs > merged[merged.length - 1].endMs) {
        merged.push({ startMs: r.startMs, endMs: r.endMs });
      } else {
        merged[merged.length - 1].endMs = Math.max(merged[merged.length - 1].endMs, r.endMs);
      }
    }
    const netTotalDays = merged.reduce((sum, m) => sum + Math.round((m.endMs - m.startMs) / 86400000), 0);
    const overlapDays = Math.max(0, rawTotalDays - netTotalDays);

    return {
      validCount: validRanges.length,
      rawTotalDays,
      rawYMD: daysToYMD(rawTotalDays),
      netTotalDays,
      netYMD: daysToYMD(netTotalDays),
      overlapDays,
      byPayLevel: Array.from(byPayLevel.entries()).map(([level, days]) => ({
        level,
        days,
        ymd: daysToYMD(days),
      })),
    };
  }, [spells, cutoffDate]);

  const ageReport = useMemo(() => {
    const exact = diffCalendarYMD(dob, cutoffDate, false);
    if (!exact) return null;

    let categoryRelax = 0;
    let relaxNotes: string[] = [];
    if (category === 'OBC') {
      categoryRelax = 3;
      relaxNotes.push('+3 yrs (OBC-NCL)');
    } else if (category === 'SC_ST') {
      categoryRelax = 5;
      relaxNotes.push('+5 yrs (SC/ST)');
    }

    let pwbdRelax = 0;
    if (pwbd) {
      pwbdRelax = 10;
      relaxNotes.push('+10 yrs (PwBD)');
    }

    let govtRelax = 0;
    if (centralGovtEmp) {
      govtRelax = 5;
      relaxNotes.push('+5 yrs (Central Govt Regular Employee)');
    }

    // Standard DoPT: PwBD combines with category (10/13/15); govt employee relaxation is non-cumulative with PwBD in most ads
    const totalRelax = pwbd ? categoryRelax + pwbdRelax : Math.max(categoryRelax + govtRelax, categoryRelax);
    const effectiveLimit = urUpperAge + totalRelax;

    // Exact eligibility check: born on or after (cutoffDate - effectiveLimit years)
    const cutDt = parseUtcDate(cutoffDate)!;
    const dobDt = parseUtcDate(dob)!;
    const minAllowedDob = new Date(Date.UTC(cutDt.getUTCFullYear() - effectiveLimit, cutDt.getUTCMonth(), cutDt.getUTCDate()));
    const eligible = dobDt.getTime() >= minAllowedDob.getTime();

    return {
      exact,
      effectiveLimit,
      totalRelax,
      relaxNotes,
      eligible,
    };
  }, [dob, cutoffDate, urUpperAge, category, pwbd, centralGovtEmp]);

  const handleCopyExperienceSummary = async () => {
    const lines = [
      `Evalnium LIS Experience & Age Summary (Cut-off: ${cutoffDate})`,
      `Net Non-Overlapping Service: ${formatYMD(experienceReport.netYMD)} (${experienceReport.netTotalDays} days)`,
      experienceReport.overlapDays > 0 ? `Overlap Deducted: ${experienceReport.overlapDays} days` : '',
      ...experienceReport.byPayLevel.map((b) => `• ${b.level}: ${formatYMD(b.ymd)}`),
      ageReport
        ? `Age on Cut-off: ${formatYMD(ageReport.exact)} | Limit: ${ageReport.effectiveLimit} yrs (${ageReport.eligible ? 'ELIGIBLE' : 'EXCEEDS LIMIT'})`
        : '',
      `Calculated free at https://evalnium.com/tools/experience-calculator`,
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      toast.success('Experience & Age summary copied.');
      logToolEvent('experience-calculator', 'copy', `netDays=${experienceReport.netTotalDays}`);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      toast.info('Copy failed — please use Print Summary.');
    }
  };

  // =========================================================
  // TOOL 2 STATE: INTERACTIVE LIS CHRONO ATLAS
  // =========================================================
  const [chronoView, setChronoView] = useState<'timeline' | 'acts_table' | 'flash_quiz'>('timeline');
  const [chronoCategory, setChronoCategory] = useState<ChronoCategory | 'all'>('all');
  const [chronoRegion, setChronoRegion] = useState<'all' | 'India' | 'Global'>('all');
  const [chronoEra, setChronoEra] = useState<'all' | 'pre1900' | '1900_1949' | '1950_1999' | '2000_plus'>('all');
  const [chronoSortAsc, setChronoSortAsc] = useState<boolean>(true);
  const [chronoQuery, setChronoQuery] = useState<string>('');

  // Chronology Flash-Quiz (0 AI cost)
  const [quizItems, setQuizItems] = useState<ChronoMilestone[]>([]);
  const [quizChecked, setQuizChecked] = useState<boolean>(false);
  const [quizScore, setQuizScore] = useState<{ right: number; total: number }>({ right: 0, total: 0 });

  const allMilestones = useMemo(() => {
    return [...LIS_CHRONO_MILESTONES, ...(config.customMilestones || [])];
  }, [config.customMilestones]);

  const filteredMilestones = useMemo(() => {
    const q = chronoQuery.trim().toLowerCase();
    return allMilestones
      .filter((m) => {
        if (chronoCategory !== 'all' && m.category !== chronoCategory) return false;
        if (chronoRegion !== 'all' && m.region !== chronoRegion) return false;
        if (chronoEra === 'pre1900' && m.year >= 1900) return false;
        if (chronoEra === '1900_1949' && (m.year < 1900 || m.year > 1949)) return false;
        if (chronoEra === '1950_1999' && (m.year < 1950 || m.year > 1999)) return false;
        if (chronoEra === '2000_plus' && m.year < 2000) return false;
        if (q) {
          const hay = `${m.year} ${m.title} ${m.keyFigure || ''} ${m.examNote} ${m.region}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (chronoSortAsc ? a.year - b.year : b.year - a.year));
  }, [allMilestones, chronoCategory, chronoRegion, chronoEra, chronoQuery, chronoSortAsc]);

  const startChronoFlashQuiz = () => {
    const pool = filteredMilestones.length >= 4 ? filteredMilestones : allMilestones;
    // Pick 4 milestones with STRICTLY DISTINCT years so ordering is unambiguous
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    const picked: ChronoMilestone[] = [];
    const seenYears = new Set<number>();
    for (const item of shuffled) {
      if (!seenYears.has(item.year)) {
        seenYears.add(item.year);
        picked.push(item);
        if (picked.length === 4) break;
      }
    }
    setQuizItems(picked);
    setQuizChecked(false);
    setChronoView('flash_quiz');
  };

  const moveQuizItem = (idx: number, dir: -1 | 1) => {
    if (quizChecked) return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= quizItems.length) return;
    setQuizItems((prev) => {
      const copy = [...prev];
      const tmp = copy[idx];
      copy[idx] = copy[nextIdx];
      copy[nextIdx] = tmp;
      return copy;
    });
  };

  const checkChronoQuiz = () => {
    const isExactOrder = quizItems.every((item, i) => i === 0 || quizItems[i - 1].year < item.year);
    setQuizChecked(true);
    setQuizScore((s) => ({ right: s.right + (isExactOrder ? 1 : 0), total: s.total + 1 }));
    logToolEvent('chrono-atlas', 'quiz_attempt', isExactOrder ? 'correct' : 'wrong');
    if (isExactOrder) {
      toast.success('Correct chronological order!');
    } else {
      toast.warning('Not quite — check the exact years revealed below.');
    }
  };

  // =========================================================
  // TOOL 3 STATE: MARC 21 & DDC 23 REFERENCE FINDER
  // =========================================================
  const [refMode, setRefMode] = useState<'marc' | 'ddc' | 'colon'>('marc');
  const [marcBlock, setMarcBlock] = useState<MarcBlock | 'ALL'>('ALL');
  const [refQuery, setRefQuery] = useState<string>('');
  const [ddcMainFilter, setDdcMainFilter] = useState<string>('ALL');
  const [copiedMarcTag, setCopiedMarcTag] = useState<string | null>(null);

  const filteredMarcTags = useMemo(() => {
    const q = refQuery.trim().toLowerCase();
    return MARC21_TAGS.filter((t) => {
      if (marcBlock !== 'ALL' && t.block !== marcBlock) return false;
      if (!q) return true;
      return `${t.tag} ${t.name} ${t.subfields} ${t.example} ${t.examTip || ''}`.toLowerCase().includes(q);
    });
  }, [marcBlock, refQuery]);

  const filteredDdcClasses = useMemo(() => {
    const q = refQuery.trim().toLowerCase();
    return DDC_MAIN_AND_DIVISIONS.filter((c) => {
      if (ddcMainFilter !== 'ALL' && c.parentMain !== ddcMainFilter) return false;
      if (!q) return true;
      return `${c.code} ${c.title} ${c.note || ''}`.toLowerCase().includes(q);
    });
  }, [ddcMainFilter, refQuery]);

  const handleCopyMarc = async (tag: string, example: string) => {
    try {
      await navigator.clipboard.writeText(example);
      setCopiedMarcTag(tag);
      toast.success(`Copied MARC ${tag} example.`);
      logToolEvent('marc-ddc-finder', 'copy', `tag=${tag}`);
      setTimeout(() => setCopiedMarcTag(null), 1800);
    } catch {
      toast.warning('Could not copy automatically.');
    }
  };

  if (!config.enabled) {
    return (
      <div className="max-w-3xl mx-auto py-12 text-center bg-white border border-slate-200 rounded-xl p-8 space-y-2">
        <Wrench className="w-8 h-8 text-slate-400 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">LIS Free Tools Hub Temporarily Paused</h1>
        <p className="text-sm text-slate-500">Admin is updating the tools directory. Please check back shortly.</p>
      </div>
    );
  }

  const allTabs: Array<{ id: LisToolId; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }>; enabled: boolean }> = [
    { id: 'experience-calculator', label: 'Experience & Age Calculator', shortLabel: 'Exp & Age', icon: Calculator, enabled: config.enableExperienceCalculator },
    { id: 'chrono-atlas', label: 'LIS Chrono Atlas & Acts', shortLabel: 'Chrono Atlas', icon: Clock, enabled: config.enableChronoAtlas },
    { id: 'marc-ddc-finder', label: 'MARC 21 & DDC 23 Finder', shortLabel: 'MARC / DDC', icon: BookMarked, enabled: config.enableMarcDdcFinder },
    { id: 'ugc-net-cutoff', label: 'UGC NET LIS Cutoff Table', shortLabel: 'NET Cutoffs', icon: TrendingUp, enabled: config.enableUgcNetCutoff },
  ];
  const tabs = allTabs.filter((t) => t.enabled);

  return (
    <div className="w-full space-y-5">
      {/* Unified Editorial Masthead */}
      <header className="pb-3.5 sm:pb-4 border-b border-slate-200 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700 mb-0.5">
              Free LIS Utilities · Zero Login
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              LIS Free Tools &amp; Reference Hub
            </h1>
            <p className="hidden sm:block text-[13.5px] text-slate-500 mt-0.5">
              Practical Indian Govt Librarian experience &amp; age calculators, UGC NET chronology atlas, and MARC 21 / DDC 23rd edition lookup.
            </p>
          </div>
          {onLaunchSubtopicPractice && (
            <button
              type="button"
              onClick={() => onLaunchSubtopicPractice(activeTool === 'marc-ddc-finder' ? 'MARC 21' : 'Library Legislation')}
              className="self-start sm:self-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-blue-700" />
              <span>Practice Related PYQs</span>
            </button>
          )}
        </div>

        {/* Evalnium Blue Underline Tabs */}
        <nav aria-label="LIS Tools" className="flex items-center gap-1 border-b border-slate-200 -mb-4 overflow-x-auto no-scrollbar">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTool === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTool(tab.id)}
                className={`relative px-3.5 py-2.5 text-xs sm:text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  active ? 'text-blue-700' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="sm:hidden">{tab.shortLabel}</span>
                {active && <span className="absolute bottom-0 inset-x-1 h-0.5 bg-blue-700 rounded-t-full" />}
              </button>
            );
          })}
        </nav>
      </header>

      {config.noticeBanner && (
        <div className="px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs font-medium text-blue-900">
          {config.noticeBanner}
        </div>
      )}

      {/* =================================================================== */}
      {/* TOOL 1: INDIAN GOVT LIS EXPERIENCE & AGE-RELAXATION CALCULATOR      */}
      {/* =================================================================== */}
      {activeTool === 'experience-calculator' && config.enableExperienceCalculator && (
        <div className="space-y-5">
          {/* Top Summary Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Net Non-Overlapping Service</div>
              <div className="text-xl font-bold text-slate-900">{formatYMD(experienceReport.netYMD)}</div>
              <div className="text-xs text-slate-500">
                {experienceReport.netTotalDays.toLocaleString('en-IN')} days across {experienceReport.validCount} valid spell{experienceReport.validCount === 1 ? '' : 's'}
                {experienceReport.overlapDays > 0 && (
                  <span className="text-amber-700 font-semibold"> · {experienceReport.overlapDays} overlap days deducted</span>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Exact Age on Cut-off Date</div>
              <div className="text-xl font-bold text-slate-900">
                {ageReport ? formatYMD(ageReport.exact) : 'Enter DOB'}
              </div>
              <div className="text-xs text-slate-500">
                As on <span className="font-mono font-semibold text-slate-700">{cutoffDate}</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Age Eligibility Verdict</div>
              {ageReport ? (
                <>
                  <div className={`text-xl font-bold flex items-center gap-1.5 ${ageReport.eligible ? 'text-emerald-700' : 'text-rose-600'}`}>
                    {ageReport.eligible ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertCircle className="w-5 h-5 shrink-0" />}
                    <span>{ageReport.eligible ? 'Eligible' : 'Exceeds Limit'}</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    Effective upper limit: <strong className="text-slate-800">{ageReport.effectiveLimit} yrs</strong>
                    {ageReport.totalRelax > 0 ? ` (${urUpperAge} + ${ageReport.totalRelax} relaxation)` : ' (UR)'}
                  </div>
                </>
              ) : (
                <div className="text-sm text-slate-400">Select DOB &amp; cut-off date</div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Multi-Spell Experience Calculator */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Service Experience Spells</h2>
                  <p className="text-xs text-slate-500">Automatically merges overlapping dates &amp; breaks down by 7th CPC Pay Level.</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={addSpell}
                    className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Spell</span>
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {spells.map((sp, idx) => {
                  const effEnd = sp.tillCutoff ? cutoffDate : sp.endDate;
                  const diff = diffCalendarYMD(sp.startDate, effEnd, true);
                  return (
                    <div key={sp.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-700">
                          Spell #{idx + 1}{' '}
                          {diff ? (
                            <span className="text-blue-700 font-semibold ml-1">({formatYMD(diff)})</span>
                          ) : (
                            <span className="text-rose-600 font-semibold ml-1">(Check dates)</span>
                          )}
                        </span>
                        {spells.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeSpell(sp.id)}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            aria-label="Remove spell"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          placeholder="Institute / Organization"
                          value={sp.organization}
                          onChange={(e) => updateSpell(sp.id, { organization: e.target.value })}
                          className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                        <input
                          type="text"
                          placeholder="Designation (e.g. Library Assistant)"
                          value={sp.designation}
                          onChange={(e) => updateSpell(sp.id, { designation: e.target.value })}
                          className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <select
                          value={sp.payLevel}
                          onChange={(e) => updateSpell(sp.id, { payLevel: e.target.value })}
                          className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          {PAY_LEVEL_OPTIONS.map((lvl) => (
                            <option key={lvl} value={lvl}>{lvl}</option>
                          ))}
                        </select>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">From Date</label>
                          <input
                            type="date"
                            value={sp.startDate}
                            onChange={(e) => updateSpell(sp.id, { startDate: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-900"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-0.5">
                            <label className="text-[11px] font-semibold text-slate-500">To Date</label>
                            <label className="inline-flex items-center gap-1 text-[11px] text-blue-700 font-semibold cursor-pointer">
                              <input
                                type="checkbox"
                                checked={sp.tillCutoff}
                                onChange={(e) => updateSpell(sp.id, { tillCutoff: e.target.checked })}
                                className="accent-blue-700"
                              />
                              <span>Till Cut-off</span>
                            </label>
                          </div>
                          <input
                            type="date"
                            disabled={sp.tillCutoff}
                            value={sp.tillCutoff ? cutoffDate : sp.endDate}
                            onChange={(e) => updateSpell(sp.id, { endDate: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white disabled:bg-slate-100 text-xs font-mono text-slate-900"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pay Level Breakdown */}
              {experienceReport.byPayLevel.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Pay-Level Experience Breakdown</div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                    {experienceReport.byPayLevel.map((row) => (
                      <div key={row.level} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs bg-white">
                        <span className="font-medium text-slate-700">{row.level}</span>
                        <span className="font-bold text-slate-900 font-mono shrink-0">{formatYMD(row.ymd)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleCopyExperienceSummary}
                  className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedSummary ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSummary ? 'Copied Summary' : 'Copy Plain Summary'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    logToolEvent('experience-calculator', 'calculate', `print_netDays=${experienceReport.netTotalDays}`);
                    window.print();
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Sheet</span>
                </button>
              </div>
            </div>

            {/* Right: Central Govt Age & DoPT Relaxation Calculator */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-base font-bold text-slate-900">Age &amp; DoPT Relaxation Check</h2>
                <p className="text-xs text-slate-500">Exact age on closing date with Central Govt category norms.</p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Target LIS Post Preset</label>
                  <select
                    value={postPreset}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPostPreset(val);
                      const found = POST_PRESETS.find((p) => p.id === val);
                      if (found && val !== 'custom') setUrUpperAge(found.maxAge);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900"
                  >
                    {POST_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {POST_PRESETS.find((p) => p.id === postPreset)?.note}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Date of Birth</label>
                    <input
                      type="date"
                      value={dob}
                      onChange={(e) => setDob(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Advt Cut-off Date</label>
                    <input
                      type="date"
                      value={cutoffDate}
                      onChange={(e) => setCutoffDate(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">UR Upper Age (Years)</label>
                    <input
                      type="number"
                      min={18}
                      max={65}
                      value={urUpperAge}
                      onChange={(e) => setUrUpperAge(Math.max(18, Math.min(65, Number(e.target.value) || 30)))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900"
                    >
                      <option value="UR">UR / General (0 yrs)</option>
                      <option value="EWS">EWS (0 yrs)</option>
                      <option value="OBC">OBC-NCL (+3 yrs)</option>
                      <option value="SC_ST">SC / ST (+5 yrs)</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pwbd}
                      onChange={(e) => setPwbd(e.target.checked)}
                      className="h-4 w-4 accent-blue-700 cursor-pointer"
                    />
                    <span>PwBD / Benchmark Disability (+10 yrs; +13 OBC / +15 SC-ST)</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={centralGovtEmp}
                      onChange={(e) => setCentralGovtEmp(e.target.checked)}
                      className="h-4 w-4 accent-blue-700 cursor-pointer"
                    />
                    <span>Central Govt Regular Employee (3+ yrs service, +5 yrs)</span>
                  </label>
                </div>

                {ageReport && ageReport.relaxNotes.length > 0 && (
                  <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900">
                    <strong>Applied Relaxation:</strong> {ageReport.relaxNotes.join(' + ')} → Effective limit <strong>{ageReport.effectiveLimit} years</strong>.
                  </div>
                )}

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-500 flex items-start gap-2 leading-relaxed">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Indicative guide based on standard DoPT Central Govt norms. Always verify institute-specific clauses (e.g., IIT internal candidates, KVS women relaxation, state domicile rules) in the official advertisement.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TOOL 2: INTERACTIVE LIS CHRONO ATLAS & INDIAN LIBRARY ACTS          */}
      {/* =================================================================== */}
      {activeTool === 'chrono-atlas' && config.enableChronoAtlas && (
        <div className="space-y-4">
          {/* Sub-mode Switcher + Quick Flash-Quiz */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setChronoView('timeline')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  chronoView === 'timeline' ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Full Timeline ({allMilestones.length})
              </button>
              <button
                type="button"
                onClick={() => setChronoView('acts_table')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  chronoView === 'acts_table' ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
                <span>19 Indian Library Acts Table</span>
              </button>
              <button
                type="button"
                onClick={startChronoFlashQuiz}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  chronoView === 'flash_quiz' ? 'bg-blue-700 text-white' : 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100'
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Chronology Flash-Quiz</span>
              </button>
            </div>

            {chronoView === 'timeline' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:w-60">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search year, act, founder, code..."
                    value={chronoQuery}
                    onChange={(e) => setChronoQuery(e.target.value)}
                    className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {chronoQuery && (
                    <button
                      type="button"
                      onClick={() => setChronoQuery('')}
                      className="p-0.5 text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setChronoSortAsc((v) => !v)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  <span>{chronoSortAsc ? 'Oldest → Newest' : 'Newest → Oldest'}</span>
                </button>
              </div>
            )}
          </div>

          {chronoView === 'timeline' && (
            <>
              {/* Category & Era Filters */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setChronoCategory('all')}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                    chronoCategory === 'all' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  All Categories
                </button>
                {(Object.keys(CHRONO_CATEGORY_META) as ChronoCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setChronoCategory(cat)}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                      chronoCategory === cat ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {CHRONO_CATEGORY_META[cat].shortLabel}
                  </button>
                ))}
                <select
                  value={chronoRegion}
                  onChange={(e) => setChronoRegion(e.target.value as any)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                >
                  <option value="all">India + Global</option>
                  <option value="India">India Only</option>
                  <option value="Global">Global Only</option>
                </select>
                <select
                  value={chronoEra}
                  onChange={(e) => setChronoEra(e.target.value as any)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Eras</option>
                  <option value="pre1900">Before 1900</option>
                  <option value="1900_1949">1900 – 1949</option>
                  <option value="1950_1999">1950 – 1999</option>
                  <option value="2000_plus">2000 – Present</option>
                </select>
                <span className="text-xs text-slate-500 ml-auto font-medium">{filteredMilestones.length} milestones</span>
              </div>

              {/* Crisp Hairline Timeline Ledger */}
              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                {filteredMilestones.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">No milestones matched your filter.</div>
                ) : (
                  filteredMilestones.map((m) => (
                    <div key={m.id} className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-start gap-2.5 sm:gap-5 hover:bg-slate-50/70 transition-colors">
                      <div className="flex items-center sm:flex-col sm:items-start gap-2 sm:gap-1 sm:w-24 shrink-0">
                        <span className="font-mono text-base font-bold text-blue-700">{m.yearLabel || m.year}</span>
                        <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                          m.region === 'India'
                            ? 'bg-amber-50 text-amber-900 border-amber-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}>
                          {m.region}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-slate-900">{m.title}</h3>
                          <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                            {CHRONO_CATEGORY_META[m.category]?.shortLabel || m.category}
                          </span>
                        </div>
                        {m.keyFigure && (
                          <div className="text-xs font-semibold text-slate-600">Key Figure / Body: {m.keyFigure}</div>
                        )}
                        <p className="text-xs text-slate-600 leading-relaxed">{m.examNote}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {/* Dedicated 19 Indian Public Library Acts Comparison Table */}
          {chronoView === 'acts_table' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">19 Indian Public Library Acts — Chronology &amp; Cess Table</h2>
                  <p className="text-xs text-slate-500">Only 6 states have a Library Cess provision: Tamil Nadu, Andhra Pradesh, Karnataka, Kerala, Haryana, and Goa.</p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">#</th>
                      <th className="py-3 px-4">State / UT</th>
                      <th className="py-3 px-4">Year</th>
                      <th className="py-3 px-4">Library Cess</th>
                      <th className="py-3 px-4">Exam High-Yield Fact</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {INDIAN_LIBRARY_ACTS.map((act, i) => (
                      <tr key={act.state} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono text-slate-500">{i + 1}</td>
                        <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">{act.state}</td>
                        <td className="py-3 px-4 font-mono font-bold text-blue-700">{act.year}</td>
                        <td className="py-3 px-4">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                            act.hasCess
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}>
                            {act.hasCess ? 'Yes' : 'No'}
                          </span>
                          <div className="text-[11px] text-slate-500 mt-0.5">{act.cessDetail}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 leading-relaxed min-w-[240px]">{act.examHighlight}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Chronology Flash-Quiz (0 AI Cost Self-Test for UGC NET Paper 2!) */}
          {chronoView === 'flash_quiz' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 max-w-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">UGC NET Chronology Order Drill</h2>
                  <p className="text-xs text-slate-500">Arrange these 4 LIS landmarks from <strong>Earliest (Top)</strong> to <strong>Latest (Bottom)</strong>.</p>
                </div>
                {quizScore.total > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-800 text-xs font-bold font-mono">
                    Score: {quizScore.right}/{quizScore.total}
                  </span>
                )}
              </div>

              <div className="space-y-2.5">
                {quizItems.map((item, idx) => {
                  const sortedYears = [...quizItems].sort((a, b) => a.year - b.year);
                  const isPositionRight = quizChecked && sortedYears[idx]?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                        quizChecked
                          ? isPositionRight
                            ? 'bg-emerald-50 border-emerald-300'
                            : 'bg-rose-50 border-rose-300'
                          : 'bg-slate-50/70 border-slate-200'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="w-6 h-6 rounded-md bg-slate-900 text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900">{item.title}</div>
                          {quizChecked && (
                            <div className="text-xs font-mono font-bold text-blue-700 mt-0.5">
                              Year: {item.year} — <span className="font-sans font-normal text-slate-600">{item.examNote}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      {!quizChecked && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveQuizItem(idx, -1)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                            aria-label="Move up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === quizItems.length - 1}
                            onClick={() => moveQuizItem(idx, 1)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                            aria-label="Move down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 pt-1">
                {!quizChecked ? (
                  <button
                    type="button"
                    onClick={checkChronoQuiz}
                    className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
                  >
                    Check Order
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startChronoFlashQuiz}
                    className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Next 4 Landmarks</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TOOL 3: MARC 21 FIELDS & DDC 23RD EDITION REFERENCE FINDER          */}
      {/* =================================================================== */}
      {activeTool === 'marc-ddc-finder' && config.enableMarcDdcFinder && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => { setRefMode('marc'); setRefQuery(''); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  refMode === 'marc' ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                MARC 21 Tags ({MARC21_TAGS.length})
              </button>
              <button
                type="button"
                onClick={() => { setRefMode('ddc'); setRefQuery(''); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  refMode === 'ddc' ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                DDC 23rd Ed. + 6 Tables
              </button>
              <button
                type="button"
                onClick={() => { setRefMode('colon'); setRefQuery(''); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  refMode === 'colon' ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Colon PMEST Reference
              </button>
            </div>

            {refMode !== 'colon' && (
              <div className="relative sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={refMode === 'marc' ? 'Search tag (245, 020, 856) or field...' : 'Search DDC code (025, 510) or subject...'}
                  value={refQuery}
                  onChange={(e) => setRefQuery(e.target.value)}
                  className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {refQuery && (
                  <button
                    type="button"
                    onClick={() => setRefQuery('')}
                    className="p-0.5 text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Mode A: MARC 21 Lookup */}
          {refMode === 'marc' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', '0XX', '1XX', '2XX', '3XX', '4XX', '5XX', '6XX', '7XX', '8XX'] as const).map((blk) => (
                  <button
                    key={blk}
                    type="button"
                    onClick={() => setMarcBlock(blk)}
                    className={`px-2.5 py-1 rounded-full text-xs font-mono font-bold border cursor-pointer ${
                      marcBlock === blk
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {blk}
                  </button>
                ))}
                <span className="text-xs text-slate-500 ml-auto">{filteredMarcTags.length} tags</span>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                {filteredMarcTags.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">No MARC 21 tags matched your search.</div>
                ) : (
                  filteredMarcTags.map((t) => (
                    <div key={t.tag} className="p-4 sm:px-5 space-y-2 hover:bg-slate-50/70 transition-colors">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-xs font-bold">{t.tag}</span>
                          <h3 className="text-sm font-bold text-slate-900">{t.name}</h3>
                          <span className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-bold border ${
                            t.repeatable === 'R'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}>
                            {t.repeatable === 'R' ? 'Repeatable (R)' : 'Non-Repeatable (NR)'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyMarc(t.tag, t.example)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-600 flex items-center gap-1 cursor-pointer"
                        >
                          {copiedMarcTag === t.tag ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedMarcTag === t.tag ? 'Copied' : 'Copy Example'}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-600">
                        <div><span className="font-semibold text-slate-800">Indicators:</span> {t.indicators}</div>
                        <div><span className="font-semibold text-slate-800">Subfields:</span> {t.subfields}</div>
                      </div>

                      <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800 overflow-x-auto">
                        {t.example}
                      </div>

                      {t.examTip && (
                        <div className="text-xs text-blue-800 bg-blue-50/70 border border-blue-200 rounded-lg px-3 py-1.5 flex items-start gap-1.5">
                          <Tag className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
                          <span><strong>Exam Tip:</strong> {t.examTip}</span>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Mode B: DDC 23rd Edition Classes & 6 Auxiliary Tables */}
          {refMode === 'ddc' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-1.5">
                {['ALL', '000', '100', '200', '300', '400', '500', '600', '700', '800', '900'].map((mc) => (
                  <button
                    key={mc}
                    type="button"
                    onClick={() => setDdcMainFilter(mc)}
                    className={`px-2.5 py-1 rounded-full text-xs font-mono font-bold border cursor-pointer ${
                      ddcMainFilter === mc
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {mc === 'ALL' ? 'All 000–999' : mc}
                  </button>
                ))}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                {filteredDdcClasses.map((c) => (
                  <div
                    key={c.code}
                    className={`px-4 py-3 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4 ${
                      c.isLisHighlight ? 'bg-blue-50/40' : ''
                    }`}
                  >
                    <span className="font-mono text-sm font-bold text-blue-700 w-20 shrink-0">{c.code}</span>
                    <div className="flex-1 min-w-0">
                      <span className="text-sm font-semibold text-slate-900">{c.title}</span>
                      {c.isLisHighlight && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 text-[11px] font-bold">Core LIS</span>
                      )}
                      {c.note && <p className="text-xs text-slate-500 mt-0.5">{c.note}</p>}
                    </div>
                  </div>
                ))}
              </div>

              {/* DDC 23 Auxiliary Tables */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
                  <h2 className="text-base font-bold text-slate-900">DDC 23rd Edition — 6 Auxiliary Tables</h2>
                  <p className="text-xs text-slate-500">
                    High-yield UGC NET fact: <strong>Table 7 (Groups of Persons) was discontinued in DDC 22nd Edition (2003)</strong> and relocated to Table 1 (`-08`) &amp; schedules.
                  </p>
                </div>
                <div className="divide-y divide-slate-100">
                  {DDC_AUXILIARY_TABLES.map((tb) => (
                    <div key={tb.table} className="p-4 sm:px-5 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-xs font-bold">{tb.table}</span>
                        <span className="text-sm font-bold text-slate-900">{tb.name}</span>
                      </div>
                      <p className="text-xs text-slate-600">{tb.scope}</p>
                      <p className="text-xs font-mono text-blue-800 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 mt-1">{tb.examples}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Mode C: Colon Classification PMEST Reference */}
          {refMode === 'colon' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
                <h2 className="text-base font-bold text-slate-900">Colon Classification (6th Ed.) — PMEST Facets &amp; Indicator Digits</h2>
                <p className="text-xs text-slate-500">
                  Formula for Library Science (Main Class <code className="font-mono font-bold text-blue-700">2</code>): <code className="font-mono font-bold text-slate-900">2 [P] ; [M] : [E] [2P] . [S] &apos; [T]</code>
                </p>
              </div>
              <div className="divide-y divide-slate-100">
                {COLON_PMEST_FACETS.map((f) => (
                  <div key={f.facet} className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex items-center gap-3 sm:w-52 shrink-0">
                      <span className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 font-mono text-lg font-extrabold flex items-center justify-center">
                        {f.symbol}
                      </span>
                      <div>
                        <div className="text-sm font-bold text-slate-900">{f.facet}</div>
                        <div className="text-[11px] text-slate-500">{f.symbolName}</div>
                      </div>
                    </div>
                    <div className="flex-1 space-y-1">
                      <div className="text-xs text-slate-700">{f.meaning}</div>
                      <div className="text-xs font-mono text-slate-800 bg-slate-50 border border-slate-200 rounded px-2.5 py-1">{f.example}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TOOL 4: UGC NET LIS (CODE 59) YEAR-WISE CUTOFF TABLE & COMPARATOR   */}
      {/* =================================================================== */}
      {activeTool === 'ugc-net-cutoff' && config.enableUgcNetCutoff && (() => {
        const latestCycle = UGC_NET_LIS_CUTOFFS[0];
        const totalMyMarks = Math.max(0, Math.min(300, (Number(myP1Marks) || 0) + (Number(myP2Marks) || 0)));
        const myPct = Math.round((totalMyMarks / 300) * 1000) / 10;
        const latestJrf = latestCycle.jrf[cutoffCategory];
        const latestNet = latestCycle.assistantProfessor[cutoffCategory];
        const latestPhd = latestCycle.phdOnly?.[cutoffCategory] ?? Math.round(latestNet - 20);
        const verdict =
          totalMyMarks >= latestJrf
            ? { label: 'Above Latest JRF Cutoff', tone: 'text-emerald-700 bg-emerald-50 border-emerald-200', delta: `+${totalMyMarks - latestJrf} marks above JRF` }
            : totalMyMarks >= latestNet
            ? { label: 'Above Assistant Professor (NET) Cutoff', tone: 'text-blue-700 bg-blue-50 border-blue-200', delta: `${latestJrf - totalMyMarks} marks short of JRF` }
            : totalMyMarks >= latestPhd
            ? { label: 'Above Category-3 (PhD Admission) Cutoff', tone: 'text-amber-700 bg-amber-50 border-amber-200', delta: `${latestNet - totalMyMarks} marks short of Asst. Prof.` }
            : { label: 'Below Cutoff Benchmark — Keep Practicing', tone: 'text-rose-700 bg-rose-50 border-rose-200', delta: `${latestNet - totalMyMarks} marks needed for NET` };

        return (
          <div className="space-y-5">
            {/* Interactive Score vs Cutoff Readiness Box */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Compare Your Mock Score vs UGC NET LIS (Code 59) Cutoff</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Paper 1 (100 marks) + Paper 2 LIS (200 marks) = 300 Marks · Zero negative marking.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(Object.keys(NET_CATEGORY_META) as NetCategoryKey[]).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setCutoffCategory(cat);
                        logToolEvent('ugc-net-cutoff', 'calculate', `cat=${cat}`);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                        cutoffCategory === cat
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-blue-300'
                      }`}
                    >
                      {NET_CATEGORY_META[cat].short}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                <div className="space-y-1.5">
                  <label className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span>Paper 1 Score (out of 100)</span>
                    <span className="font-mono text-blue-700">{myP1Marks} / 100</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={2}
                    value={myP1Marks}
                    onChange={(e) => setMyP1Marks(Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span>Paper 2 LIS Score (out of 200)</span>
                    <span className="font-mono text-blue-700">{myP2Marks} / 200</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={2}
                    value={myP2Marks}
                    onChange={(e) => setMyP2Marks(Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </div>
                <div className={`rounded-xl border p-3.5 ${verdict.tone}`}>
                  <div className="flex items-baseline justify-between">
                    <span className="text-lg font-extrabold font-mono">{totalMyMarks} / 300</span>
                    <span className="text-xs font-mono font-bold">{myPct}%</span>
                  </div>
                  <div className="text-xs font-bold mt-1">{verdict.label}</div>
                  <div className="text-[11px] opacity-85 mt-0.5">
                    {NET_CATEGORY_META[cutoffCategory].label} ({latestCycle.cycle}): {verdict.delta}
                  </div>
                </div>
              </div>
            </div>

            {/* Full Historical Category-Wise Cutoff Table */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    UGC NET LIS (Code 59) Year-Wise Cutoff Reference ({NET_CATEGORY_META[cutoffCategory].label})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Historical NTA marks out of 300 &amp; equivalent percentage across 8 cycles (2020–2024).
                  </p>
                </div>
                <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full self-start sm:self-auto">
                  Subject Code: 059
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      <th className="px-4 py-3">Exam Cycle</th>
                      <th className="px-4 py-3">JRF + Asst. Prof.</th>
                      <th className="px-4 py-3">Assistant Professor (NET)</th>
                      <th className="px-4 py-3">PhD Admission Only</th>
                      <th className="px-4 py-3 hidden md:table-cell">Cycle Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {UGC_NET_LIS_CUTOFFS.map((row) => {
                      const j = row.jrf[cutoffCategory];
                      const n = row.assistantProfessor[cutoffCategory];
                      const p = row.phdOnly?.[cutoffCategory];
                      return (
                        <tr key={row.cycle} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">{row.cycle}</td>
                          <td className="px-4 py-3 font-mono font-bold text-emerald-700 whitespace-nowrap">
                            {j} / 300 <span className="text-[11px] font-normal text-slate-500">({((j / 300) * 100).toFixed(1)}%)</span>
                          </td>
                          <td className="px-4 py-3 font-mono font-bold text-blue-700 whitespace-nowrap">
                            {n} / 300 <span className="text-[11px] font-normal text-slate-500">({((n / 300) * 100).toFixed(1)}%)</span>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                            {p ? (
                              <>
                                {p} / 300 <span className="text-[11px] text-slate-500">({((p / 300) * 100).toFixed(1)}%)</span>
                              </>
                            ) : (
                              <span className="text-slate-400">N/A (pre-2024)</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 hidden md:table-cell">{row.note || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 text-[11.5px] text-slate-600 leading-relaxed">
                <strong>Safe Target Rule of Thumb:</strong> Aim for <strong>195+ / 300 (65%+)</strong> for General JRF and <strong>170+ / 300 (56.7%+)</strong> for General Assistant Professor. Reference benchmarks are compiled from historical NTA Code 59 notices; exact cutoffs vary slightly per shift normalization — always verify final official PDFs on <code className="font-mono">ugcnet.nta.ac.in</code>.
              </div>
            </div>
          </div>
        );
      })()}

      <EditorialReviewerStrip scopeLabel="DoPT age norms, 19 Indian Library Acts chronology, MARC 21 / DDC 23 tables & UGC NET LIS cutoffs" />
    </div>
  );
};
