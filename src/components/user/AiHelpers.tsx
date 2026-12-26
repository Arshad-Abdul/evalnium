import React, { useEffect, useState } from 'react';
import {
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  BookOpen,
  Lightbulb,
  Briefcase,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  RotateCw,
  Shuffle,
  Layers,
  LayoutGrid,
  Lock,
  Mic,
  FileCheck2,
  HelpCircle,
} from 'lucide-react';
import type {
  AiDoubtAssistResult,
  AiFlashcardsResult,
  AiJobEligibilityResult,
  AiQuestionExplanation,
  AiStudyPlan,
  StudyPlanMeta,
} from '../../types/ai';
import { translateToHindi } from '../../utils/translator';
import { useAuth } from '../../context/AuthContext';

const getApiBase = () => (typeof window !== 'undefined' ? '/api' : 'http://localhost:5050/api');

export const AiDisclaimerNote: React.FC<{ variant?: 'general' | 'recruitment' }> = ({
  variant = 'general',
}) => (
  <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100 leading-relaxed">
    <strong className="font-semibold text-slate-600">AI-generated guidance:</strong>{' '}
    {variant === 'recruitment'
      ? 'May occasionally contain mistakes. Always verify official eligibility, age limits, dates, and instructions from the official recruitment PDF.'
      : 'May occasionally contain mistakes. Always verify critical facts with standard LIS textbooks or official NTA/UGC answer keys.'}
  </p>
);

/* =========================================================================
   1. AI Question Tutor ("Explain My Mistake") — Used in Scorecard & Mistakes
   ========================================================================= */
interface AiExplainButtonProps {
  questionId: string;
  questionText: string;
  options: Array<{ id: string; text: string }>;
  correctOptionId: string;
  selectedOptionId?: string | null;
}

export const AiExplainButton: React.FC<AiExplainButtonProps> = ({
  questionId,
  questionText,
  options,
  correctOptionId,
  selectedOptionId,
}) => {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiQuestionExplanation | null>(null);

  const fetchExplanation = async (targetLang: 'en' | 'hi') => {
    setOpen(true);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/ai/explain-question`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          questionId,
          questionText,
          options,
          correctOptionId,
          selectedOptionId: selectedOptionId || '',
          language: targetLang,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate AI explanation.');
      setResult(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to reach AI Tutor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            if (result && open) {
              setOpen(false);
            } else if (result) {
              setOpen(true);
            } else {
              fetchExplanation(lang);
            }
          }}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 transition-colors cursor-pointer disabled:opacity-50"
        >
          {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Lightbulb className="w-3.5 h-3.5" />}
          <span>{loading ? 'Explaining...' : open && result ? 'Hide AI Tutor' : 'Explain with AI'}</span>
        </button>

        {open && (
          <div className="inline-flex rounded-md border border-slate-200 bg-white overflow-hidden text-[11px] font-semibold">
            {(['en', 'hi'] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => {
                  setLang(l);
                  fetchExplanation(l);
                }}
                className={`px-2 py-1 cursor-pointer ${lang === l ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
              >
                {l === 'en' ? 'EN' : 'हिंदी'}
              </button>
            ))}
          </div>
        )}
      </div>

      {open && (
        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 text-xs space-y-2">
          {loading ? (
            <div className="flex items-center gap-2 text-slate-600">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-600" />
              <span>Analyzing question &amp; options...</span>
            </div>
          ) : error ? (
            <div className="text-rose-700 font-medium flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : result ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-indigo-100">
                <span className="font-bold text-indigo-800 inline-flex items-center gap-1">
                  <BookOpen className="w-3.5 h-3.5" />
                  {result.keyConcept}
                </span>
                {result.cached && (
                  <span className="text-[10px] font-mono text-slate-400">Instant Cached</span>
                )}
              </div>
              <p className="text-slate-800 leading-relaxed">
                <strong className="text-emerald-800">Why Correct:</strong> {result.whyCorrect}
              </p>
              {result.whyWrong && (
                <p className="text-slate-700 leading-relaxed">
                  <strong className="text-rose-700">Why Your Choice Missed:</strong> {result.whyWrong}
                </p>
              )}
              {result.memoryTrick && (
                <div className="bg-white border border-indigo-100 rounded-lg px-3 py-2 text-slate-700 flex items-start gap-2">
                  <Lightbulb className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-slate-900">Exam Trick:</strong> {result.memoryTrick}
                  </span>
                </div>
              )}
              <AiDisclaimerNote />
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};

/* =========================================================================
   2. AI Weakness Diagnosis & Flexible-Day Study Plan — Used in CandidateDashboard
   ========================================================================= */
export const AiStudyPlanCard: React.FC = () => {
  const { currentUser } = useAuth();
  const [plan, setPlan] = useState<AiStudyPlan | null>(null);
  const [meta, setMeta] = useState<StudyPlanMeta | null>(null);
  const [planDays, setPlanDays] = useState<number>(7);
  const [subtopicCount, setSubtopicCount] = useState<number>(10);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);

  const loadMeta = () => {
    if (!currentUser?.email) return;
    fetch(`${getApiBase()}/ai/study-plan/meta`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((m: StudyPlanMeta | null) => {
        if (!m) return;
        setMeta(m);
        const maxSub = Math.max(3, Math.min(m.maxSubtopicsCap || 20, m.availableWeakSubtopics || 10));
        setSubtopicCount((prev) => Math.min(prev, maxSub));
        setPlanDays((prev) => Math.min(prev, m.maxPlanDays || 30));
      })
      .catch(() => {});
  };

  useEffect(() => {
    let active = true;
    // Strictly clear previous user's study plan & meta immediately on account switch / logout
    setPlan(null);
    setMeta(null);
    setError(null);
    if (!currentUser?.email) return () => { active = false; };
    fetch(`${getApiBase()}/ai/my-saved`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d?.studyPlan) {
          setPlan(d.studyPlan);
          if (d.studyPlan.planDays) setPlanDays(Number(d.studyPlan.planDays));
        }
      })
      .catch(() => {});
    loadMeta();
    return () => { active = false; };
  }, [currentUser?.email]);

  const generatePlan = async (force = false) => {
    setLoading(true);
    setError(null);
    setExpanded(true);
    try {
      const res = await fetch(`${getApiBase()}/ai/study-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ force, planDays, subtopicCount }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate study plan.');
      setPlan(json);
      loadMeta();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to generate AI Study Plan.');
    } finally {
      setLoading(false);
    }
  };

  const toggleDayDone = async (dayLabel: string) => {
    if (!plan) return;
    const prevDays = Array.isArray(plan.completedDays) ? plan.completedDays : [];
    const nextDays = prevDays.includes(dayLabel)
      ? prevDays.filter((d) => d !== dayLabel)
      : [...prevDays, dayLabel];
    setPlan({ ...plan, completedDays: nextDays });
    try {
      await fetch(`${getApiBase()}/ai/study-plan/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ day: dayLabel }),
      });
    } catch { /* non-blocking */ }
  };

  const maxAllowedDays = meta?.maxPlanDays || 30;
  const dayOptions = [7, 14, 21, 30].filter((d) => d <= maxAllowedDays);
  if (dayOptions.length === 0) dayOptions.push(7);

  const actualAvailableSubs = meta?.availableWeakSubtopics ?? 0;
  const maxSelectableSubs = Math.min(meta?.maxSubtopicsCap || 20, actualAvailableSubs);
  const subtopicOptions = Array.from(
    new Set([5, 10, 15, 20, 30].filter((n) => n < maxSelectableSubs).concat(maxSelectableSubs > 0 ? [maxSelectableSubs] : []))
  ).sort((a, b) => a - b);

  const isLocked = Boolean(meta && !meta.unlocked);
  const refreshDisabled = Boolean(loading || isLocked || (plan && meta && !meta.canRefresh));
  const completedCount = Array.isArray(plan?.completedDays) ? plan.completedDays.length : 0;
  const totalPlanDays = plan?.sevenDayPlan?.length || 0;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-blue-700 shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Weakness Diagnosis &amp; Study Plan
            </h3>
            {plan?.planDays && (
              <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10.5px] font-mono font-semibold text-slate-600">
                {plan.planDays}-Day Plan
              </span>
            )}
          </div>
          <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
            Built from your subtopic accuracy, per-question speed, bookmarks, repeat attempts, and target exam.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          {!isLocked && (
            <>
              <select
                value={planDays}
                onChange={(e) => setPlanDays(Number(e.target.value))}
                aria-label="Study plan duration"
                className="w-full sm:w-auto px-2.5 py-2 sm:py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {dayOptions.map((d) => (
                  <option key={d} value={d}>{d} Days</option>
                ))}
              </select>
              {subtopicOptions.length > 0 && (
                <select
                  value={Math.min(subtopicCount, maxSelectableSubs)}
                  onChange={(e) => setSubtopicCount(Number(e.target.value))}
                  aria-label="Weak subtopics to analyze"
                  className="w-full sm:w-auto px-2.5 py-2 sm:py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                  title={`Up to ${maxSelectableSubs} of your weak LIS subtopics`}
                >
                  {subtopicOptions.map((n) => (
                    <option key={n} value={n}>
                      {n === maxSelectableSubs ? `All ${n} Weak Subtopics` : `Top ${n} Subtopics`}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}

          {plan && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="w-full sm:w-auto px-2.5 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {expanded ? 'Hide Plan' : 'Show Plan'}
            </button>
          )}

          <button
            type="button"
            onClick={() => generatePlan(Boolean(plan))}
            disabled={refreshDisabled}
            title={plan && meta?.refreshBlockedReason ? meta.refreshBlockedReason : undefined}
            className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 sm:py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed transition-colors ${!plan ? 'col-span-2 sm:col-span-1' : ''}`}
          >
            {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>{loading ? 'Analyzing...' : plan ? 'Refresh Plan' : `Generate ${planDays}-Day Plan`}</span>
          </button>
        </div>
      </div>

      {isLocked && meta && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Complete at least <strong>{meta.minExamsRequired}</strong> mock tests so diagnosis uses real performance data (<strong>{meta.completedExams}/{meta.minExamsRequired}</strong> completed).
            </span>
          </div>
          <div className="w-full sm:w-32 h-1.5 bg-amber-200 rounded-full overflow-hidden shrink-0">
            <div
              className="h-full bg-amber-600 rounded-full"
              style={{ width: `${Math.min(100, Math.round((meta.completedExams / Math.max(1, meta.minExamsRequired)) * 100))}%` }}
            />
          </div>
        </div>
      )}

      {!isLocked && plan && meta && !meta.canRefresh && meta.refreshBlockedReason && (
        <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11.5px] text-slate-600 flex items-center justify-between gap-2">
          <span>{meta.refreshBlockedReason}</span>
          <span className="font-mono text-[10.5px] text-slate-500 shrink-0">Saved plan stays active</span>
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs font-medium text-rose-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {plan && expanded && (
        <div className="space-y-4 pt-2 border-t border-slate-100 text-xs">
          <p className="text-slate-700 leading-relaxed">{plan.summary}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg bg-emerald-50/60 border border-emerald-200/80 p-3 space-y-1.5">
              <div className="font-bold text-emerald-800">Strong Areas</div>
              <ul className="space-y-1 text-slate-700 list-disc list-inside">
                {plan.strengths.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            </div>
            <div className="rounded-lg bg-rose-50/60 border border-rose-200/80 p-3 space-y-1.5">
              <div className="font-bold text-rose-800">Priority Weak Subtopics</div>
              <ul className="space-y-1 text-slate-700 list-disc list-inside">
                {plan.weakTopics.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          </div>

          {Array.isArray(plan.timeInsights) && plan.timeInsights.length > 0 && (
            <div className="rounded-lg bg-blue-50/60 border border-blue-200/80 p-3 space-y-1.5">
              <div className="font-bold text-blue-800">Time &amp; Exam-Strategy Insights</div>
              <ul className="space-y-1 text-slate-700 list-disc list-inside">
                {plan.timeInsights.map((t, i) => <li key={i}>{t}</li>)}
              </ul>
            </div>
          )}

          {totalPlanDays > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                <span>Daily Revision Checklist</span>
                <span className="font-mono text-emerald-700">
                  {completedCount}/{totalPlanDays} Days Completed
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all"
                  style={{ width: `${Math.round((completedCount / totalPlanDays) * 100)}%` }}
                />
              </div>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden max-h-[420px] overflow-y-auto">
                {plan.sevenDayPlan.map((d, i) => {
                  const isDone = Array.isArray(plan.completedDays) && plan.completedDays.includes(d.day);
                  return (
                    <label
                      key={i}
                      className={`px-3.5 py-2.5 flex items-start sm:items-center gap-2.5 sm:gap-3.5 cursor-pointer transition-colors ${
                        isDone ? 'bg-emerald-50/40' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isDone}
                        onChange={() => toggleDayDone(d.day)}
                        className="mt-0.5 sm:mt-0 rounded border-slate-300 text-emerald-600 shrink-0 cursor-pointer"
                      />
                      <span className={`font-mono font-bold w-16 shrink-0 ${isDone ? 'text-emerald-700 line-through' : 'text-blue-700'}`}>
                        {d.day}
                      </span>
                      <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-4">
                        <span className={`font-semibold sm:w-44 shrink-0 ${isDone ? 'text-slate-500 line-through' : 'text-slate-900'}`}>
                          {d.focus}
                        </span>
                        <span className={`flex-1 ${isDone ? 'text-slate-400 line-through' : 'text-slate-600'}`}>
                          {d.action}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          <AiDisclaimerNote />
        </div>
      )}
    </div>
  );
};

/* =========================================================================
   3. AI Job Eligibility & Interview Prep — Used in LisJobsPage Detail View
   ========================================================================= */
const LIS_AUTOMATION_SKILLS = ['Koha', 'DSpace', 'MARC 21', 'RFID', 'PGDLAN', 'SOUL'];

interface AiJobEligibilityCardProps {
  jobId: string;
  jobTitle?: string;
  jobOrganization?: string;
  onRequireAuth?: () => void;
  onPracticeMockInterview?: (postLabel: string) => void;
  isAuthenticated: boolean;
}

export const AiJobEligibilityCard: React.FC<AiJobEligibilityCardProps> = ({
  jobId,
  jobTitle,
  jobOrganization,
  onRequireAuth,
  onPracticeMockInterview,
  isAuthenticated,
}) => {
  const [open, setOpen] = useState(false);
  const [degree, setDegree] = useState('MLIS');
  const [marksDivision, setMarksDivision] = useState('60%+ (First Class)');
  const [age, setAge] = useState('26');
  const [category, setCategory] = useState('UR');
  const [hasNet, setHasNet] = useState(false);
  const [hasPhd, setHasPhd] = useState(false);
  const [experienceYears, setExperienceYears] = useState('0');
  const [skills, setSkills] = useState<string[]>(['Koha', 'MARC 21']);
  const [customNote, setCustomNote] = useState('');
  const [quotaInfo, setQuotaInfo] = useState<{ remaining: number; limit: number; isAdminBypass?: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiJobEligibilityResult | null>(null);

  useEffect(() => {
    setResult(null);
    setError(null);
  }, [jobId]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    fetch(`${getApiBase()}/ai/career-profile`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        if (d.profile) {
          if (d.profile.degree) setDegree(d.profile.degree);
          if (d.profile.marksDivision) setMarksDivision(d.profile.marksDivision);
          if (d.profile.age) setAge(String(d.profile.age));
          if (d.profile.category) setCategory(d.profile.category);
          setHasNet(Boolean(d.profile.hasNet));
          setHasPhd(Boolean(d.profile.hasPhd));
          if (d.profile.experienceYears !== undefined) setExperienceYears(String(d.profile.experienceYears));
          if (Array.isArray(d.profile.skills)) setSkills(d.profile.skills);
          if (typeof d.profile.customNote === 'string') setCustomNote(d.profile.customNote);
        }
        if (d.quota) setQuotaInfo(d.quota);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [isAuthenticated]);

  const toggleSkill = (sk: string) => {
    setSkills((prev) => (prev.includes(sk) ? prev.filter((x) => x !== sk) : [...prev, sk]));
  };

  const handleCheck = async () => {
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/ai/job-eligibility`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          jobId,
          degree,
          marksDivision,
          age,
          category,
          hasNet,
          hasPhd,
          experienceYears,
          skills,
          customNote,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not evaluate eligibility.');
      setResult(json);
      if (typeof json.remainingQuota === 'number') {
        setQuotaInfo((prev) => prev ? { ...prev, remaining: json.remainingQuota } : prev);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to check eligibility.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-indigo-600 inline-flex items-center gap-1">
            <Briefcase className="w-3 h-3" /> AI Career Advisor
          </span>
          <h3 className="text-sm font-bold text-slate-900">Eligibility &amp; Interview Prep</h3>
        </div>
        {isAuthenticated ? (
          <div className="flex items-center gap-2 shrink-0">
            {quotaInfo && (
              <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-mono font-semibold text-slate-600">
                {quotaInfo.isAdminBypass ? 'Admin ∞' : `${quotaInfo.remaining}/${quotaInfo.limit} left`}
              </span>
            )}
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
            >
              {open ? 'Hide' : 'Check Now'}
            </button>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-600 shrink-0">
            <Lock className="w-2.5 h-2.5" />
            <span>Members</span>
          </span>
        )}
      </div>

      {!isAuthenticated ? (
        <div className="space-y-2.5">
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Match your DLIS / BLIS / MLIS / UGC NET, Age, Category &amp; Automation Skills against this vacancy and get a clause-by-clause checklist + interview prep.
          </p>
          <button
            type="button"
            onClick={() => onRequireAuth?.()}
            className="w-full px-3 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Sign In to Check Eligibility</span>
          </button>
        </div>
      ) : (
        <>
          {!open && (
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Your career profile auto-saves. Get a clause-by-clause eligibility matrix (Age, Category, Marks, Experience) &amp; likely interview questions.
            </p>
          )}

          {open && (
        <div className="space-y-3 pt-1 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Highest Degree</label>
              <select
                value={degree}
                onChange={(e) => setDegree(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-800"
              >
                <option value="DLIS">DLIS / CLIS</option>
                <option value="BLIS">BLIS</option>
                <option value="MLIS">MLIS</option>
                <option value="PhD in LIS">PhD in LIS</option>
                <option value="Any Graduate">Any Graduate</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Marks / Division</label>
              <select
                value={marksDivision}
                onChange={(e) => setMarksDivision(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-800"
              >
                <option value="60%+ (First Class)">60%+ (First Class)</option>
                <option value="55%–59% (High Second)">55%–59%</option>
                <option value="50%–54%">50%–54%</option>
                <option value="Below 50%">Below 50%</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Age (Yrs)</label>
              <input
                type="number"
                min={18}
                max={65}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-800"
              >
                <option value="UR">UR (General)</option>
                <option value="OBC-NCL">OBC-NCL (+3y)</option>
                <option value="EWS">EWS</option>
                <option value="SC">SC (+5y)</option>
                <option value="ST">ST (+5y)</option>
                <option value="PwBD">PwBD (+10y)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Relevant Library Experience</label>
            <select
              value={experienceYears}
              onChange={(e) => setExperienceYears(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-800"
            >
              <option value="0">Fresher (0 yr)</option>
              <option value="1">1–2 Years</option>
              <option value="3">3–5 Years</option>
              <option value="6">6+ Years</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
              <input
                type="checkbox"
                checked={hasNet}
                onChange={(e) => setHasNet(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span>UGC NET / SET</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
              <input
                type="checkbox"
                checked={hasPhd}
                onChange={(e) => setHasPhd(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span>PhD in LIS</span>
            </label>
          </div>

          <div className="space-y-1">
            <span className="block text-[11px] font-semibold text-slate-600">LIS Automation Skills</span>
            <div className="flex flex-wrap gap-1.5">
              {LIS_AUTOMATION_SKILLS.map((sk) => {
                const active = skills.includes(sk);
                return (
                  <button
                    key={sk}
                    type="button"
                    onClick={() => toggleSkill(sk)}
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50 border-blue-300 text-blue-800'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {active ? '✓ ' : '+ '}{sk}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-slate-600">
              Extra Skills / Special Situation (Optional)
            </label>
            <input
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              maxLength={300}
              placeholder="e.g. MLIS final sem, 2y contractual NIT exp, EPrints, Ex-Serviceman..."
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-blue-600"
            />
          </div>

          <button
            type="button"
            onClick={handleCheck}
            disabled={loading}
            className="w-full px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>{loading ? 'Auditing Notification...' : 'Check Eligibility & Interview Qs'}</span>
          </button>

          {error && <p className="text-rose-700 font-medium">{error}</p>}

          {result && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className={`px-3 py-2 rounded-lg border font-bold flex items-center justify-between gap-2 ${
                result.verdict === 'Eligible'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : result.verdict === 'Partially Eligible'
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}>
                <div className="flex items-center gap-2">
                  {result.verdict === 'Eligible' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : result.verdict === 'Partially Eligible' ? (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{result.verdict}</span>
                </div>
                {typeof result.matchScore === 'number' && (
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-white/70 border border-current/20">
                    {result.matchScore}% Match
                  </span>
                )}
              </div>

              <p className="text-slate-700 leading-relaxed">{result.summary}</p>

              {/* Clause-by-Clause Eligibility Matrix */}
              {result.clauseChecklist && result.clauseChecklist.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-900">Clause-by-Clause Matrix:</div>
                  <div className="space-y-1.5">
                    {result.clauseChecklist.map((c, i) => (
                      <div key={i} className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 flex items-start gap-2">
                        {c.status === 'met' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        ) : c.status === 'gap' ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                        ) : (
                          <HelpCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900">{c.criterion}: </span>
                          <span className="text-slate-600">{c.detail}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Documents Checklist */}
              {result.documentsChecklist && result.documentsChecklist.length > 0 && (
                <div className="space-y-1">
                  <div className="font-bold text-slate-900 inline-flex items-center gap-1">
                    <FileCheck2 className="w-3.5 h-3.5 text-blue-600" />
                    <span>Documents to Keep Ready:</span>
                  </div>
                  <ul className="list-disc list-inside text-slate-600 space-y-0.5">
                    {result.documentsChecklist.map((doc, i) => <li key={i}>{doc}</li>)}
                  </ul>
                </div>
              )}

              {result.interviewQuestions.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="font-bold text-slate-900">Likely Interview / Skill-Test Questions:</div>
                  <div className="space-y-2">
                    {result.interviewQuestions.map((iq, i) => (
                      <div key={i} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-0.5">
                        <div className="font-semibold text-slate-900">{i + 1}. {iq.question}</div>
                        <div className="text-[11px] text-slate-600">{iq.tip}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Direct Bridge to 5-Question AI Mock Interview for THIS Exact Post */}
              {onPracticeMockInterview && (
                <button
                  type="button"
                  onClick={() =>
                    onPracticeMockInterview(
                      jobTitle && jobOrganization
                        ? `${jobTitle} at ${jobOrganization}`
                        : jobTitle || 'IIT / NIT Assistant Librarian'
                    )
                  }
                  className="w-full px-3 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Practice Mock Interview for THIS Post →</span>
                </button>
              )}
              <AiDisclaimerNote variant="recruitment" />
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
};

/* =========================================================================
   4. AI Mistake-to-Flashcards (Interactive 3D Study Deck + Grid View)
   ========================================================================= */
export const AiMistakeFlashcardsCard: React.FC<{ activeMistakeCount: number }> = ({
  activeMistakeCount,
}) => {
  const { currentUser } = useAuth();
  const [data, setData] = useState<AiFlashcardsResult | null>(null);
  const [meta, setMeta] = useState<{
    enabled: boolean;
    activeMistakeCount: number;
    bookmarksCount: number;
    subtopics: Array<{ subtopic: string; count: number }>;
    dailyLimit: number;
    remainingToday: number;
    cardsPerDeck: number;
    minMistakesRequired: number;
    isAdminBypass: boolean;
  } | null>(null);
  const [deckMode, setDeckMode] = useState<'ai' | 'instant'>('ai');
  const [filterChoice, setFilterChoice] = useState<string>('mistakes::all');
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [hiCache, setHiCache] = useState<Record<string, { front: string; back: string }>>({});
  const [translatingHi, setTranslatingHi] = useState(false);

  const [viewMode, setViewMode] = useState<'deck' | 'grid'>('deck');
  const [reviewWeakOnly, setReviewWeakOnly] = useState(false);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [deckOrder, setDeckOrder] = useState<number[]>([]);
  const [knownMap, setKnownMap] = useState<Record<number, boolean>>({});
  const [reviewMap, setReviewMap] = useState<Record<number, boolean>>({});
  const [flippedGridMap, setFlippedGridMap] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);

  const initDeck = (cardsLen: number, masteredIndices?: number[], reviewAgainIndices?: number[]) => {
    setDeckOrder(Array.from({ length: cardsLen }, (_, i) => i));
    setCurrentIdx(0);
    setIsCardFlipped(false);
    setReviewWeakOnly(false);
    const nextKnown: Record<number, boolean> = {};
    (masteredIndices || []).forEach((i) => { nextKnown[i] = true; });
    const nextRev: Record<number, boolean> = {};
    (reviewAgainIndices || []).forEach((i) => { if (!nextKnown[i]) nextRev[i] = true; });
    setKnownMap(nextKnown);
    setReviewMap(nextRev);
    setFlippedGridMap({});
  };

  const loadMeta = () => {
    fetch(`${getApiBase()}/ai/mistake-flashcards/meta`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => { if (m) setMeta(m); })
      .catch(() => {});
  };

  useEffect(() => {
    let active = true;
    setData(null);
    setMeta(null);
    setError(null);
    if (!currentUser?.email) return () => { active = false; };
    loadMeta();
    if (activeMistakeCount > 0) {
      fetch(`${getApiBase()}/ai/my-saved`, { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active && d?.flashcards?.cards?.length) {
            setData(d.flashcards);
            setDeckMode(d.flashcards.mode === 'instant' ? 'instant' : 'ai');
            initDeck(d.flashcards.cards.length, d.flashcards.masteredIndices, d.flashcards.reviewAgainIndices);
          }
        })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [activeMistakeCount, currentUser?.email]);

  const parseFilter = (choice: string): { source: 'mistakes' | 'bookmarks'; subtopic: string } => {
    if (choice === 'bookmarks::all') return { source: 'bookmarks', subtopic: 'all' };
    if (choice.startsWith('sub::')) return { source: 'mistakes', subtopic: choice.slice(5) };
    return { source: 'mistakes', subtopic: 'all' };
  };

  const loadInstantDeck = async (choiceOverride?: string) => {
    const { source, subtopic } = parseFilter(choiceOverride ?? filterChoice);
    setLoading(true);
    setError(null);
    setExpanded(true);
    setDeckMode('instant');
    try {
      const params = new URLSearchParams({ source, subtopic });
      const res = await fetch(`${getApiBase()}/ai/mistake-flashcards/instant?${params.toString()}`, { credentials: 'include' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load instant flashcards.');
      if (!json.cards || json.cards.length === 0) {
        throw new Error('No cards found for this filter.');
      }
      setData(json);
      initDeck(json.cards.length);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load instant flashcards.');
    } finally {
      setLoading(false);
    }
  };

  const generateAiFlashcards = async (force = false, choiceOverride?: string) => {
    const { source, subtopic } = parseFilter(choiceOverride ?? filterChoice);
    setLoading(true);
    setError(null);
    setExpanded(true);
    setDeckMode('ai');
    try {
      const res = await fetch(`${getApiBase()}/ai/mistake-flashcards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          force,
          source,
          subtopic,
          excludeIds: force && Array.isArray(data?.sourceQuestionIds) ? data.sourceQuestionIds : [],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate flashcards.');
      setData(json);
      initDeck(Array.isArray(json.cards) ? json.cards.length : 0, json.masteredIndices, json.reviewAgainIndices);
      loadMeta();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to generate flashcards.');
    } finally {
      setLoading(false);
    }
  };

  const cards = data?.cards || [];
  const totalCards = cards.length;
  const fullOrder = deckOrder.length === totalCards ? deckOrder : Array.from({ length: totalCards }, (_, i) => i);
  const reviewWeakIndices = fullOrder.filter((idx) => Boolean(reviewMap[idx]) && !knownMap[idx]);
  const visibleOrder = reviewWeakOnly && reviewWeakIndices.length > 0 ? reviewWeakIndices : fullOrder;
  const visibleCount = visibleOrder.length;
  const safeIdx = visibleCount > 0 ? Math.min(currentIdx, visibleCount - 1) : 0;
  const activeCardOriginalIdx = visibleOrder[safeIdx] ?? 0;
  const activeCard = cards[activeCardOriginalIdx];
  const masteredCount = Object.values(knownMap).filter(Boolean).length;
  const masteryPct = totalCards > 0 ? Math.round((masteredCount / totalCards) * 100) : 0;

  useEffect(() => {
    if (lang !== 'hi' || !activeCard) return;
    const key = `${activeCardOriginalIdx}:${activeCard.front.slice(0, 40)}`;
    if (hiCache[key]) return;
    let active = true;
    setTranslatingHi(true);
    Promise.all([
      translateToHindi(activeCard.front),
      translateToHindi(activeCard.back),
    ])
      .then(([hiFront, hiBack]) => {
        if (!active) return;
        setHiCache((prev) => ({
          ...prev,
          [key]: { front: hiFront || activeCard.front, back: hiBack || activeCard.back },
        }));
      })
      .catch(() => {})
      .finally(() => { if (active) setTranslatingHi(false); });
    return () => { active = false; };
  }, [lang, activeCardOriginalIdx, activeCard]);

  const persistProgress = (nextKnown: Record<number, boolean>, nextReview: Record<number, boolean>) => {
    if (data?.mode === 'instant') return;
    const masteredIndices = Object.entries(nextKnown).filter(([, v]) => v).map(([k]) => Number(k));
    const reviewAgainIndices = Object.entries(nextReview).filter(([, v]) => v).map(([k]) => Number(k));
    fetch(`${getApiBase()}/ai/mistake-flashcards/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ masteredIndices, reviewAgainIndices }),
    }).catch(() => {});
  };

  const goPrev = () => {
    if (visibleCount <= 1) return;
    setIsCardFlipped(false);
    setCurrentIdx((i) => (i - 1 + visibleCount) % visibleCount);
  };

  const goNext = () => {
    if (visibleCount <= 1) return;
    setIsCardFlipped(false);
    setCurrentIdx((i) => (i + 1) % visibleCount);
  };

  const handleShuffle = () => {
    if (totalCards <= 1) return;
    const next = [...fullOrder];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    setDeckOrder(next);
    setCurrentIdx(0);
    setIsCardFlipped(false);
  };

  const markCard = (known: boolean) => {
    const nextKnown = { ...knownMap, [activeCardOriginalIdx]: known };
    const nextReview = { ...reviewMap, [activeCardOriginalIdx]: !known };
    setKnownMap(nextKnown);
    setReviewMap(nextReview);
    persistProgress(nextKnown, nextReview);
    setIsCardFlipped(false);
    if (safeIdx < visibleCount - 1) {
      setCurrentIdx((i) => i + 1);
    }
  };

  useEffect(() => {
    if (!expanded || viewMode !== 'deck' || !activeCard) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === ' ') {
        e.preventDefault();
        setIsCardFlipped((f) => !f);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key.toLowerCase() === 'g') {
        e.preventDefault();
        markCard(true);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        markCard(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded, viewMode, activeCard, safeIdx, visibleCount, knownMap, reviewMap]);

  if (activeMistakeCount <= 0 && (meta?.bookmarksCount || 0) <= 0) return null;

  const activeHiKey = activeCard ? `${activeCardOriginalIdx}:${activeCard.front.slice(0, 40)}` : '';
  const displayFront = lang === 'hi' && hiCache[activeHiKey]?.front ? hiCache[activeHiKey].front : (activeCard?.front || '');
  const displayBack = lang === 'hi' && hiCache[activeHiKey]?.back ? hiCache[activeHiKey].back : (activeCard?.back || '');

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 space-y-3 sm:space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="w-4 h-4 text-blue-600 shrink-0" />
            <h3 className="text-[14.5px] sm:text-[15px] font-bold text-slate-900">Exam-Night Revision Flashcards</h3>
            {meta && deckMode === 'ai' && (
              <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10.5px] font-mono font-semibold text-slate-600">
                {meta.isAdminBypass ? 'Admin ∞' : `${meta.remainingToday}/${meta.dailyLimit} left`}
              </span>
            )}
          </div>
          <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
            Active recall deck from your {activeMistakeCount} mistakes{meta?.bookmarksCount ? ` & ${meta.bookmarksCount} bookmarks` : ''}.
          </p>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => { setDeckMode('ai'); if (!data || data.mode === 'instant') generateAiFlashcards(false); }}
              className={`px-2.5 py-1 rounded-md text-[11.5px] font-semibold cursor-pointer transition-colors ${
                deckMode === 'ai' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              AI Smart
            </button>
            <button
              type="button"
              onClick={() => loadInstantDeck()}
              className={`px-2.5 py-1 rounded-md text-[11.5px] font-semibold cursor-pointer transition-colors ${
                deckMode === 'instant' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Unlimited ₹0 cost instant deck from all your active mistakes or bookmarks"
            >
              <span className="sm:hidden">Instant Free</span>
              <span className="hidden sm:inline">Instant Bank (Free)</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 overflow-hidden text-[11.5px] font-semibold">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2 py-1 cursor-pointer ${lang === 'en' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'}`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('hi')}
                className={`px-2 py-1 cursor-pointer ${lang === 'hi' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'}`}
              >
                हिंदी
              </button>
            </div>

            {data && totalCards > 0 && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11.5px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {expanded ? 'Hide' : 'Show'}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
          <select
            value={filterChoice}
            onChange={(e) => {
              const val = e.target.value;
              setFilterChoice(val);
              if (deckMode === 'instant') loadInstantDeck(val);
            }}
            aria-label="Flashcard source or subtopic"
            className="w-full sm:w-auto sm:max-w-[230px] px-2.5 py-2 sm:py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <option value="mistakes::all">All Active Mistakes ({activeMistakeCount})</option>
            {(meta?.bookmarksCount || 0) > 0 && (
              <option value="bookmarks::all">Saved Bookmarks ({meta?.bookmarksCount})</option>
            )}
            {(meta?.subtopics || []).map((st) => (
              <option key={st.subtopic} value={`sub::${st.subtopic}`}>
                {st.subtopic} ({st.count})
              </option>
            ))}
          </select>

          <div className="flex items-center justify-between sm:justify-start gap-2">
            {data && totalCards > 0 && (
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => { setViewMode('deck'); setExpanded(true); }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-semibold cursor-pointer ${
                    viewMode === 'deck' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>Deck</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setViewMode('grid'); setExpanded(true); }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-semibold cursor-pointer ${
                    viewMode === 'grid' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <LayoutGrid className="w-3 h-3" />
                  <span>All ({totalCards})</span>
                </button>
              </div>
            )}

            {reviewWeakIndices.length > 0 && (
              <button
                type="button"
                onClick={() => { setReviewWeakOnly((v) => !v); setCurrentIdx(0); setIsCardFlipped(false); }}
                className={`px-2.5 py-1.5 rounded-lg border text-[11.5px] font-semibold cursor-pointer transition-colors ${
                  reviewWeakOnly
                    ? 'bg-amber-600 border-amber-600 text-white'
                    : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                }`}
              >
                Weak ({reviewWeakIndices.length})
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => (deckMode === 'instant' ? loadInstantDeck() : generateAiFlashcards(true))}
          disabled={loading}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 sm:py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>
            {loading
              ? 'Loading...'
              : deckMode === 'instant'
                ? 'Load Instant Deck'
                : data?.mode === 'ai'
                  ? 'Next Unseen AI Deck'
                  : 'Generate AI Deck'}
          </span>
        </button>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {data && expanded && visibleCount > 0 && viewMode === 'deck' && activeCard && (
        <div className="pt-2 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-mono text-slate-600">
              <span className="font-bold text-slate-900">Card {safeIdx + 1}</span>
              <span>of {visibleCount}</span>
              {knownMap[activeCardOriginalIdx] && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10.5px] font-sans font-semibold">
                  Mastered ✓
                </span>
              )}
              {reviewMap[activeCardOriginalIdx] && !knownMap[activeCardOriginalIdx] && (
                <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-sans font-semibold">
                  Review Again
                </span>
              )}
              {lang === 'hi' && translatingHi && (
                <span className="text-[11px] font-sans text-blue-600 animate-pulse">Translating...</span>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-[11px] font-medium text-slate-500">
                Mastered: <strong className="text-emerald-700 tabular-nums">{masteredCount}/{totalCards}</strong>
              </span>
              <button
                type="button"
                onClick={handleShuffle}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-600 cursor-pointer"
                title="Shuffle deck order"
              >
                <Shuffle className="w-3 h-3" />
                <span>Shuffle</span>
              </button>
            </div>
          </div>

          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full transition-all duration-300"
              style={{ width: `${masteryPct}%` }}
            />
          </div>

          <div className="max-w-2xl mx-auto relative pt-1 pb-2">
            <div className="hidden sm:block absolute inset-x-5 top-3.5 bottom-0 rounded-2xl bg-slate-100 border border-slate-200/80 pointer-events-none" />
            <div className="hidden sm:block absolute inset-x-2.5 top-2 bottom-1 rounded-2xl bg-slate-50 border border-slate-200 pointer-events-none" />

            <div className="flashcard-scene relative z-10">
              <div
                role="button"
                tabIndex={0}
                aria-label={isCardFlipped ? 'Flashcard answer side. Click to flip back to question.' : 'Flashcard question side. Click to reveal answer.'}
                onClick={() => setIsCardFlipped((f) => !f)}
                className={`flashcard-inner cursor-pointer select-none focus:outline-none ${isCardFlipped ? 'is-flipped' : ''}`}
              >
                <div className="flashcard-face rounded-2xl bg-white border border-slate-200 hover:border-blue-400 shadow-xs p-5 sm:p-7 transition-colors">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <span className="px-2.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-700 text-[10.5px] font-bold uppercase tracking-wider truncate max-w-[70%]">
                      {activeCard.topic}
                    </span>
                    <span className="text-[10.5px] font-mono font-semibold uppercase tracking-wider text-slate-400 shrink-0">
                      Question
                    </span>
                  </div>

                  <div className="my-auto py-4 text-center max-h-[210px] overflow-y-auto">
                    <p className="text-base sm:text-[17px] font-bold text-slate-900 leading-snug">
                      {displayFront}
                    </p>
                  </div>

                  <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-blue-600 pt-2 border-t border-slate-100">
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Tap card or press Space to reveal answer</span>
                  </div>
                </div>

                <div className="flashcard-face flashcard-back rounded-2xl bg-emerald-50/70 border border-emerald-400 shadow-xs p-5 sm:p-7">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-emerald-200/80">
                    <span className="px-2.5 py-0.5 rounded bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10.5px] font-bold uppercase tracking-wider truncate max-w-[65%]">
                      {activeCard.topic}
                    </span>
                    <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-emerald-700 shrink-0">
                      {data.mode === 'instant' ? 'Answer & Rationale' : 'Answer & Hook'}
                    </span>
                  </div>

                  <div className="my-auto py-3 text-center max-h-[210px] overflow-y-auto">
                    <p className="text-sm sm:text-[15px] font-semibold text-slate-900 leading-relaxed whitespace-pre-line">
                      {displayBack}
                    </p>
                  </div>

                  <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-emerald-700 pt-2 border-t border-emerald-200/80">
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Tap to flip back</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="max-w-2xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 w-full sm:w-auto justify-center">
              <button
                type="button"
                onClick={goPrev}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                onClick={() => setIsCardFlipped((f) => !f)}
                className="px-4 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-bold text-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Flip</span>
              </button>
              <button
                type="button"
                onClick={goNext}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-center">
              <button
                type="button"
                onClick={() => markCard(false)}
                className="flex-1 sm:flex-initial px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-800 cursor-pointer"
              >
                Review Again
              </button>
              <button
                type="button"
                onClick={() => markCard(true)}
                className="flex-1 sm:flex-initial px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Got It</span>
              </button>
            </div>
          </div>

          <div className="hidden sm:flex items-center justify-center gap-4 text-[10.5px] font-mono text-slate-400">
            <span>Space: Flip</span>
            <span>·</span>
            <span>←/→: Prev/Next</span>
            <span>·</span>
            <span>G: Got It</span>
            <span>·</span>
            <span>R: Review Again</span>
          </div>
          {data.mode !== 'instant' && <AiDisclaimerNote />}
        </div>
      )}

      {data && expanded && totalCards > 0 && viewMode === 'grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 max-h-[520px] overflow-y-auto pr-0.5">
          {cards.map((card, i) => {
            const isFlipped = Boolean(flippedGridMap[i]);
            return (
              <button
                key={i}
                type="button"
                onClick={() => setFlippedGridMap((prev) => ({ ...prev, [i]: !prev[i] }))}
                className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer space-y-1.5 ${
                  isFlipped
                    ? 'bg-emerald-50/70 border-emerald-300'
                    : 'bg-slate-50/70 border-slate-200 hover:border-blue-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold uppercase tracking-wider">
                  <span className={`truncate ${isFlipped ? 'text-emerald-700' : 'text-blue-700'}`}>{card.topic}</span>
                  <span className="text-slate-400 shrink-0">{isFlipped ? 'Answer' : 'Flip'}</span>
                </div>
                <div className="text-xs sm:text-[13px] font-semibold text-slate-900 leading-snug whitespace-pre-line">
                  {isFlipped ? card.back : card.front}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* =========================================================================
   5. AI First-Response Helper in Doubts Hub
   ========================================================================= */
interface AiDoubtAssistButtonProps {
  doubtId: string;
  doubtText: string;
  questionText?: string;
  isAuthenticated: boolean;
  onRequireAuth?: () => void;
}

export const AiDoubtAssistButton: React.FC<AiDoubtAssistButtonProps> = ({
  doubtId,
  doubtText,
  questionText,
  isAuthenticated,
  onRequireAuth,
}) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiDoubtAssistResult | null>(null);

  const handleAsk = async () => {
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    if (result) {
      setOpen((v) => !v);
      return;
    }
    setOpen(true);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/ai/doubt-assist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ doubtId, doubtText, questionText: questionText || '' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate AI answer.');
      setResult(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to reach AI Assistant.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleAsk}
        disabled={loading}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
      >
        {loading ? <RefreshCw className="w-3 h-3 animate-spin" /> : <HelpCircle className="w-3 h-3" />}
        <span>{loading ? 'Generating AI Answer...' : open && result ? 'Hide AI Assisted Answer' : 'Get Instant AI Assisted Answer'}</span>
      </button>

      {open && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 text-xs space-y-2">
          {loading ? (
            <div className="flex items-center gap-2 text-slate-600">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-600" />
              <span>Preparing academic explanation...</span>
            </div>
          ) : error ? (
            <div className="text-rose-700 font-medium">{error}</div>
          ) : result ? (
            <>
              <div className="flex items-center justify-between gap-2 pb-1 border-b border-indigo-100">
                <span className="font-bold text-indigo-800 text-[11px] uppercase tracking-wider">
                  AI Assisted Explanation (Verify with Official Admin Team Reply)
                </span>
                {result.cached && <span className="text-[10px] font-mono text-slate-400">Cached</span>}
              </div>
              <p className="text-slate-800 leading-relaxed whitespace-pre-line">{result.answer}</p>
              {result.keyTakeaway && (
                <div className="bg-white border border-indigo-100 rounded-lg px-3 py-2 text-slate-700">
                  <strong className="text-slate-900">Key Takeaway:</strong> {result.keyTakeaway}
                </div>
              )}
              <AiDisclaimerNote />
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};
