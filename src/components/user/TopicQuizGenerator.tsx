import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  X,
  CheckCircle2,
  XCircle,
  ChevronLeft,
  ChevronRight,
  Database,
  AlertTriangle,
  Target,
  Lock,
  BookOpen,
  ArrowRight,
  RotateCcw,
  BarChart2,
  Search,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { FormattedQuestionStem } from '../common/FormattedQuestionStem';
import { AiDisclaimerNote } from './AiHelpers';
import { translateToHindi } from '../../utils/translator';
import type { Quiz } from '../../types/quiz';

interface TopicQuizQuestion {
  id: string;
  questionEnglish: string;
  questionHindi: string | null;
  options: Array<{ id: string; text: string }>;
  correctOptionId: string;
  explanationEnglish: string;
  explanationHindi: string | null;
  topic: string;
  source: 'bank' | 'ai';
  sourceQuizId?: string;
  sourceQuizTitle: string;
}

interface TopicQuizPayload {
  topic: string;
  isGuestPreview?: boolean;
  totalCount: number;
  bankCount: number;
  aiCount: number;
  remainingToday?: number;
  dailyLimit?: number;
  recommendedQuizzes?: Array<{ id: string; title: string }>;
  questions: TopicQuizQuestion[];
}

interface TopicQuizMeta {
  maxQuestions: number;
  bankOnlyDefault: boolean;
  exemptBankOnlyPyqFromLimit?: boolean;
  dailyLimit: number;
  minFullExamsRequired: number;
  usedToday: number;
  remainingToday: number;
  completedFullExams: number;
  weakestTopic: { topic: string; wrongCount: number } | null;
  popularTopics?: Array<{ topic: string; count: number }>;
  majorSubjects?: Array<{ subject: string; count: number }>;
  syllabusPresets?: Array<{
    id: string;
    label: string;
    units: Array<{ id: string; code: string; title: string }>;
  }>;
}

const PRESET_TOPICS = [
  'Colon Classification',
  'DDC 23rd Edition',
  'MARC 21',
  'Five Laws of Library Science',
  'Research Methodology',
  'Cataloguing & RDA',
];

export const TopicQuizGenerator: React.FC<{
  onRequireAuth?: () => void;
  quizzes?: Quiz[];
  onSelectQuiz?: (quiz: Quiz) => void;
}> = ({ onRequireAuth, quizzes = [], onSelectQuiz }) => {
  const { currentUser } = useAuth();
  const [meta, setMeta] = useState<TopicQuizMeta | null>(null);
  const [practiceMode, setPracticeMode] = useState<'subtopic' | 'syllabus_unit' | 'subject'>('subtopic');
  const [selectedSyllabusExamId, setSelectedSyllabusExamId] = useState<string>('');
  const [selectedSyllabusUnitId, setSelectedSyllabusUnitId] = useState<string>('');
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState<number>(10);
  const [bankOnly, setBankOnly] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [showWeightage, setShowWeightage] = useState(false);
  const [weightageData, setWeightageData] = useState<{
    totalTaggedQuestions: number;
    totalSubtopics: number;
    subtopics: Array<{ subtopic: string; count: number; sharePct: number }>;
  } | null>(null);
  const [weightageSearch, setWeightageSearch] = useState('');
  const [weightageShowAll, setWeightageShowAll] = useState(false);
  const drillStartedAtRef = useRef<number>(Date.now());
  const drillSourceRef = useRef<string>('topic_search');
  const completionLoggedRef = useRef<boolean>(false);

  // Runner modal state
  const [quizData, setQuizData] = useState<TopicQuizPayload | null>(null);
  const [index, setIndex] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [finished, setFinished] = useState<boolean>(false);
  const [hiCache, setHiCache] = useState<Record<string, { q?: string; exp?: string; opts?: Record<string, string> }>>({});
  const [translatingHi, setTranslatingHi] = useState<boolean>(false);

  // Auto-translate active question + options + explanation (or all scorecard questions) when user toggles Hindi
  useEffect(() => {
    if (lang !== 'hi' || !quizData || quizData.questions.length === 0) return;
    let active = true;

    const translateQuestionItem = async (q: TopicQuizQuestion, includeOpts: boolean) => {
      const existing = hiCache[q.id];
      const needQ = !q.questionHindi && !existing?.q && Boolean(q.questionEnglish);
      const needExp = !q.explanationHindi && !existing?.exp && Boolean(q.explanationEnglish);
      const needOpts = includeOpts && (!existing?.opts || Object.keys(existing.opts).length < q.options.length);
      if (!needQ && !needExp && !needOpts) return null;

      const [qHi, expHi, optsHiEntries] = await Promise.all([
        needQ ? translateToHindi(q.questionEnglish) : Promise.resolve(existing?.q),
        needExp ? translateToHindi(q.explanationEnglish) : Promise.resolve(existing?.exp),
        needOpts
          ? Promise.all(q.options.map(async (o) => [o.id, await translateToHindi(o.text)] as const))
          : Promise.resolve(null),
      ]);

      return {
        id: q.id,
        q: qHi || existing?.q,
        exp: expHi || existing?.exp,
        opts: optsHiEntries ? Object.fromEntries(optsHiEntries) : existing?.opts,
      };
    };

    const run = async () => {
      setTranslatingHi(true);
      try {
        if (finished) {
          const updates = await Promise.all(quizData.questions.map((q) => translateQuestionItem(q, false)));
          if (!active) return;
          setHiCache((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const u of updates) {
              if (u) {
                next[u.id] = { q: u.q, exp: u.exp, opts: u.opts };
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        } else {
          const target = quizData.questions[index];
          if (!target) return;
          const u = await translateQuestionItem(target, true);
          if (active && u) {
            setHiCache((prev) => ({ ...prev, [u.id]: { q: u.q, exp: u.exp, opts: u.opts } }));
          }
        }
      } finally {
        if (active) setTranslatingHi(false);
      }
    };

    run();
    return () => { active = false; };
  }, [lang, quizData, index, finished]);

  // Mistake Notebook sync state
  const [syncingMistakes, setSyncingMistakes] = useState<boolean>(false);
  const [syncedMistakesCount, setSyncedMistakesCount] = useState<number | null>(null);

  // Auto-save & Resume state (prevents accidental close / refresh from wasting a daily attempt)
  const [savedDraft, setSavedDraft] = useState<{
    quizData: TopicQuizPayload;
    index: number;
    answers: Record<string, string>;
    lang: 'en' | 'hi';
    savedAt: number;
  } | null>(null);
  const [showCloseConfirm, setShowCloseConfirm] = useState<boolean>(false);

  const draftStorageKey = currentUser?.email
    ? `evalnium_active_topic_drill_${currentUser.email.toLowerCase().trim()}`
    : null;

  // Hydrate unfinished saved drill on mount / user switch
  useEffect(() => {
    if (!draftStorageKey) {
      setSavedDraft(null);
      return;
    }
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (!raw) {
        setSavedDraft(null);
        return;
      }
      const parsed = JSON.parse(raw);
      const isFresh = parsed?.savedAt && Date.now() - Number(parsed.savedAt) < 24 * 60 * 60 * 1000;
      if (isFresh && parsed?.quizData?.questions?.length > 0) {
        setSavedDraft(parsed);
      } else {
        localStorage.removeItem(draftStorageKey);
        setSavedDraft(null);
      }
    } catch {
      setSavedDraft(null);
    }
  }, [draftStorageKey]);

  // Continuously auto-save active unfinished drill
  useEffect(() => {
    if (!draftStorageKey) return;
    if (quizData && !finished) {
      const payload = { quizData, index, answers, lang, savedAt: Date.now() };
      try {
        localStorage.setItem(draftStorageKey, JSON.stringify(payload));
      } catch { /* ignore quota errors */ }
      setSavedDraft(payload);
    } else if (quizData && finished) {
      try {
        localStorage.removeItem(draftStorageKey);
      } catch { /* ignore */ }
      setSavedDraft(null);
    }
  }, [draftStorageKey, quizData, finished, index, answers, lang]);

  const handleResumeDraft = () => {
    if (!savedDraft) return;
    setQuizData(savedDraft.quizData);
    setIndex(Math.min(savedDraft.index || 0, Math.max(0, savedDraft.quizData.questions.length - 1)));
    setAnswers(savedDraft.answers || {});
    setLang(savedDraft.lang === 'hi' ? 'hi' : 'en');
    setFinished(false);
    setShowCloseConfirm(false);
    setError(null);
  };

  const handleDiscardDraft = () => {
    if (draftStorageKey) {
      try { localStorage.removeItem(draftStorageKey); } catch { /* ignore */ }
    }
    setSavedDraft(null);
  };

  const handleRequestCloseModal = () => {
    if (quizData && !finished) {
      setShowCloseConfirm(true);
    } else {
      setShowCloseConfirm(false);
      setQuizData(null);
    }
  };

  useEffect(() => {
    let active = true;
    setQuizData(null);
    setError(null);
    fetch('/api/ai/topic-quiz/meta', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: TopicQuizMeta | null) => {
        if (!active || !d) return;
        setMeta(d);
        setBankOnly(Boolean(d.bankOnlyDefault));
        setCount((prev) => Math.min(prev, d.maxQuestions || 15));
        if (d.syllabusPresets && d.syllabusPresets.length > 0) {
          setSelectedSyllabusExamId((prev) => prev || d.syllabusPresets![0].id);
          setSelectedSyllabusUnitId((prev) => prev || d.syllabusPresets![0].units[0]?.id || '');
        }
        if (d.majorSubjects && d.majorSubjects.length > 0) {
          setSelectedSubject((prev) => prev || d.majorSubjects![0].subject);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [currentUser?.email]);

  useEffect(() => {
    if (!showWeightage || weightageData) return;
    fetch('/api/analytics/pyq-weightage')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && Array.isArray(d.subtopics)) setWeightageData(d); })
      .catch(() => {});
  }, [showWeightage, weightageData]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlTopic = (params.get('topic') || '').trim();
    if (urlTopic && urlTopic.length >= 2) {
      setTopic(urlTopic);
      // Clean ?topic= from URL so reload doesn't re-trigger unexpectedly
      params.delete('topic');
      const nextQs = params.toString();
      const nextUrl = nextQs ? `${window.location.pathname}?${nextQs}` : window.location.pathname;
      window.history.replaceState(window.history.state, '', nextUrl);
      launchTopicQuiz(urlTopic, 'seo_topic_page');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onExternalLaunch = (evt: Event) => {
      const detail = (evt as CustomEvent<{
        topic?: string;
        source?: string;
        mode?: 'subtopic' | 'syllabus_unit' | 'subject';
        syllabusExamId?: string;
        syllabusUnitId?: string;
      }>).detail;
      if (detail?.mode === 'syllabus_unit' && detail.syllabusExamId && detail.syllabusUnitId) {
        setPracticeMode('syllabus_unit');
        setSelectedSyllabusExamId(detail.syllabusExamId);
        setSelectedSyllabusUnitId(detail.syllabusUnitId);
        launchTopicQuiz(detail.topic || '', detail.source || 'dashboard_syllabus', {
          mode: 'syllabus_unit',
          syllabusExamId: detail.syllabusExamId,
          syllabusUnitId: detail.syllabusUnitId,
        });
      } else if (detail?.topic) {
        launchTopicQuiz(detail.topic, detail.source || 'quick_search');
      }
    };
    window.addEventListener('evalnium:launch-topic-practice', onExternalLaunch);
    return () => window.removeEventListener('evalnium:launch-topic-practice', onExternalLaunch);
  });

  const allowedCounts = [5, 10, 15, 20].filter((n) => n <= (meta?.maxQuestions || 15));
  const isLockedByMinExams = Boolean(
    currentUser && meta && meta.minFullExamsRequired > 0 && meta.completedFullExams < meta.minFullExamsRequired
  );
  const isDailyLimitHit = Boolean(currentUser && meta && meta.remainingToday <= 0);

  const launchTopicQuiz = async (
    overrideTopic?: string,
    sourceTag: string = 'topic_search',
    modeOverride?: { mode: 'subtopic' | 'syllabus_unit' | 'subject'; syllabusExamId?: string; syllabusUnitId?: string }
  ) => {
    const activeMode = modeOverride?.mode || (overrideTopic ? 'subtopic' : practiceMode);
    const activeExamId = modeOverride?.syllabusExamId || selectedSyllabusExamId;
    const activeUnitId = modeOverride?.syllabusUnitId || selectedSyllabusUnitId;

    let targetTopic = (overrideTopic ?? topic).trim();
    if (activeMode === 'subject' && !overrideTopic) {
      targetTopic = selectedSubject.trim();
    } else if (activeMode === 'syllabus_unit' && !overrideTopic) {
      const ex = meta?.syllabusPresets?.find((p) => p.id === activeExamId);
      const un = ex?.units.find((u) => u.id === activeUnitId);
      targetTopic = un ? `${un.code}: ${un.title}` : '';
    }

    if (!currentUser) {
      // Zero-Friction Guest 5-Q Free Bank Preview (no login wall before trying Evalnium!)
      setLoading(true);
      setError(null);
      if (activeMode === 'subtopic' && targetTopic) setTopic(targetTopic);
      try {
        const qs = targetTopic ? `?topic=${encodeURIComponent(targetTopic)}` : '';
        const res = await fetch(`/api/public/topic-sample${qs}`);
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Could not load free sample quiz.');
        setQuizData(json);
        setIndex(0);
        setAnswers({});
        setFinished(false);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Unable to load sample quiz.');
      } finally {
        setLoading(false);
      }
      return;
    }
    if (targetTopic.length < 2) {
      setError(
        activeMode === 'syllabus_unit'
          ? 'Please select an Exam Syllabus and Unit.'
          : activeMode === 'subject'
            ? 'Please select a Major Subject.'
            : 'Enter any LIS or UGC NET topic (e.g. Colon Classification, MARC 21, Five Laws).'
      );
      return;
    }
    drillSourceRef.current = sourceTag;
    drillStartedAtRef.current = Date.now();
    completionLoggedRef.current = false;
    if (activeMode === 'subtopic') setTopic(targetTopic);
    setLoading(true);
    setError(null);
    setSyncedMistakesCount(null);
    try {
      const effectiveBankOnly = sourceTag === 'pyq_weightage' ? true : bankOnly;
      const res = await fetch('/api/ai/topic-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          topic: targetTopic,
          count,
          bankOnly: effectiveBankOnly,
          source: sourceTag,
          mode: activeMode,
          syllabusExamId: activeMode === 'syllabus_unit' ? activeExamId : undefined,
          syllabusUnitId: activeMode === 'syllabus_unit' ? activeUnitId : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not build topic practice quiz.');
      setQuizData(json);
      setIndex(0);
      setAnswers({});
      setFinished(false);
      if (typeof json.remainingToday === 'number') {
        setMeta((prev) => prev ? { ...prev, remainingToday: json.remainingToday, usedToday: (prev.dailyLimit || 2) - json.remainingToday } : prev);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to generate topic quiz.');
    } finally {
      setLoading(false);
    }
  };

  const wrongBankQuestions = quizData
    ? quizData.questions.filter((q) => q.source === 'bank' && answers[q.id] !== q.correctOptionId)
    : [];

  const handleSyncMistakesToNotebook = async () => {
    if (!quizData || wrongBankQuestions.length === 0 || syncingMistakes) return;
    setSyncingMistakes(true);
    try {
      const res = await fetch('/api/ai/topic-quiz/sync-mistakes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          topic: quizData.topic,
          mistakes: wrongBankQuestions.map((q) => ({
            questionId: q.id,
            selectedOptionId: answers[q.id] || 'SKIPPED',
          })),
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setSyncedMistakesCount(Number(json.syncedCount ?? wrongBankQuestions.length));
      }
    } catch { /* ignore */ } finally {
      setSyncingMistakes(false);
    }
  };

  const currentQ = quizData?.questions[index];
  const selectedOpt = currentQ ? answers[currentQ.id] : undefined;
  const totalCorrect = quizData
    ? quizData.questions.filter((q) => answers[q.id] === q.correctOptionId).length
    : 0;

  return (
    <>
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="hidden sm:block text-sm sm:text-[15px] font-bold text-slate-900 tracking-tight">
              Topic Practice
            </h2>
            <button
              type="button"
              onClick={() => setShowWeightage((v) => !v)}
              className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                showWeightage
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
              title="View PYQ subtopic weightage across Evalnium's uploaded question bank"
            >
              <BarChart2 className="w-3 h-3" />
              <span>PYQ Weightage</span>
            </button>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {currentUser && meta && (
              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-mono font-semibold ${
                isDailyLimitHit
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}>
                {meta.remainingToday}/{meta.dailyLimit} left
              </span>
            )}
            <label
              title="Practice using only Evalnium's uploaded question bank"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 cursor-pointer shrink-0"
            >
              <input
                type="checkbox"
                checked={bankOnly}
                onChange={(e) => setBankOnly(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Bank Only</span>
            </label>
          </div>
        </div>

        {isLockedByMinExams && meta && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>
              Complete <strong>{meta.minFullExamsRequired - meta.completedFullExams}</strong> more full exam{meta.minFullExamsRequired - meta.completedFullExams === 1 ? '' : 's'} to unlock Topic Practice ({meta.completedFullExams}/{meta.minFullExamsRequired}).
            </span>
          </div>
        )}

        {savedDraft && !quizData && (
          <div className="rounded-lg bg-blue-50/80 border border-blue-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-blue-950 min-w-0 truncate">
              <span className="font-semibold">Resume:</span>{' '}
              <span>{savedDraft.quizData.topic}</span>{' '}
              <span className="font-mono text-[11px] text-blue-700">
                ({Object.keys(savedDraft.answers || {}).length}/{savedDraft.quizData.questions.length})
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleResumeDraft}
                className="px-2.5 py-1 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>Resume</span>
              </button>
              <button
                type="button"
                onClick={handleDiscardDraft}
                className="px-2.5 py-1 rounded-md border border-blue-200 bg-white hover:bg-blue-100 text-blue-800 text-xs font-medium cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Mode Selector: Subtopic / Syllabus Unit / Major Subject (Clean segmented bar on mobile) */}
        <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5">
          {([
            { id: 'subtopic', label: 'Subtopic / Free Search', shortLabel: 'Subtopic' },
            ...(meta?.syllabusPresets && meta.syllabusPresets.length > 0 ? [{ id: 'syllabus_unit', label: 'By Syllabus Unit', shortLabel: 'Syllabus Unit' }] : []),
            ...(meta?.majorSubjects && meta.majorSubjects.length > 0 ? [{ id: 'subject', label: 'By Major Subject', shortLabel: 'Subject' }] : []),
          ] as Array<{ id: 'subtopic' | 'syllabus_unit' | 'subject'; label: string; shortLabel: string }>).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => { setPracticeMode(m.id); setError(null); }}
              className={`px-2 py-2 sm:px-2.5 sm:py-1 rounded-lg sm:rounded-md text-[11px] font-semibold border text-center transition-colors cursor-pointer ${
                practiceMode === m.id
                  ? 'bg-blue-700 border-blue-700 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="sm:hidden">{m.shortLabel}</span>
              <span className="hidden sm:inline">{m.label}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          {practiceMode === 'subtopic' && (
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isLockedByMinExams && !isDailyLimitHit) launchTopicQuiz();
              }}
              disabled={isLockedByMinExams}
              placeholder="Search any LIS topic (e.g. DDC, MARC 21, Five Laws...)"
              className="flex-1 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-blue-600 disabled:opacity-60"
            />
          )}

          {practiceMode === 'syllabus_unit' && meta?.syllabusPresets && (
            <>
              <select
                value={selectedSyllabusExamId}
                onChange={(e) => {
                  const nextExId = e.target.value;
                  setSelectedSyllabusExamId(nextExId);
                  const nextEx = meta.syllabusPresets?.find((p) => p.id === nextExId);
                  setSelectedSyllabusUnitId(nextEx?.units[0]?.id || '');
                }}
                disabled={isLockedByMinExams}
                className="sm:w-56 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs font-semibold text-slate-800 disabled:opacity-60"
              >
                {meta.syllabusPresets.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <select
                value={selectedSyllabusUnitId}
                onChange={(e) => setSelectedSyllabusUnitId(e.target.value)}
                disabled={isLockedByMinExams}
                className="flex-1 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs font-semibold text-slate-800 disabled:opacity-60"
              >
                {(meta.syllabusPresets.find((p) => p.id === selectedSyllabusExamId)?.units || []).map((u) => (
                  <option key={u.id} value={u.id}>{u.code}: {u.title}</option>
                ))}
              </select>
            </>
          )}

          {practiceMode === 'subject' && meta?.majorSubjects && (
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              disabled={isLockedByMinExams}
              className="flex-1 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs font-semibold text-slate-800 disabled:opacity-60"
            >
              {meta.majorSubjects.map((s) => (
                <option key={s.subject} value={s.subject}>
                  {s.subject} ({s.count} Qs)
                </option>
              ))}
            </select>
          )}

          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              disabled={isLockedByMinExams}
              className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs font-semibold text-slate-700 disabled:opacity-60"
            >
              {allowedCounts.map((n) => (
                <option key={n} value={n}>{n} MCQs</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => launchTopicQuiz()}
              disabled={loading || isLockedByMinExams || isDailyLimitHit}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[13px] sm:text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0 transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{loading ? 'Preparing...' : 'Start Practice'}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {currentUser && meta?.weakestTopic && !isLockedByMinExams && !isDailyLimitHit && (
            <button
              type="button"
              disabled={loading}
              onClick={() => launchTopicQuiz(meta.weakestTopic!.topic)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[11px] font-semibold text-rose-800 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              title={`Your most missed topic (${meta.weakestTopic.wrongCount} mistakes)`}
            >
              <Target className="w-3 h-3 text-rose-600 shrink-0" />
              <span>Weak: {meta.weakestTopic.topic}</span>
            </button>
          )}
          {(meta?.popularTopics && meta.popularTopics.length > 0
            ? meta.popularTopics
            : PRESET_TOPICS.map((t) => ({ topic: t, count: 0 }))
          )
            .filter((item) => !meta?.weakestTopic || item.topic.toLowerCase() !== meta.weakestTopic.topic.toLowerCase())
            .slice(0, 6)
            .map((item) => (
            <button
              key={item.topic}
              type="button"
              disabled={loading || isLockedByMinExams || isDailyLimitHit}
              onClick={() => launchTopicQuiz(item.topic)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 hover:bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
            >
              <span>{item.topic}</span>
              {item.count > 0 && (
                <span className="font-mono text-[11px] text-slate-400">{item.count}</span>
              )}
            </button>
          ))}
        </div>

        {showWeightage && (
          <div className="rounded-xl bg-slate-50/80 border border-slate-200 p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  PYQ Subtopic Weightage Analyzer
                  {weightageData && (
                    <span className="ml-2 font-mono text-[10.5px] font-semibold text-slate-500">
                      {weightageData.totalTaggedQuestions.toLocaleString()} Qs · {weightageData.totalSubtopics} subtopics
                    </span>
                  )}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Click any high-weightage LIS subtopic below to start a focused Bank-Only practice drill.
                  {currentUser && meta && (
                    <span className="ml-1.5 font-mono font-semibold text-slate-700">
                      {isLockedByMinExams
                        ? `· Locked (${meta.completedFullExams}/${meta.minFullExamsRequired} full exams)`
                        : meta.exemptBankOnlyPyqFromLimit
                          ? '· Unlimited Bank Drills (₹0 AI)'
                          : `· ${meta.remainingToday}/${meta.dailyLimit} drills left today`}
                    </span>
                  )}
                </p>
              </div>
              <div className="relative">
                <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={weightageSearch}
                  onChange={(e) => setWeightageSearch(e.target.value)}
                  placeholder="Filter subtopics..."
                  className="pl-7 pr-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs text-slate-900 w-40 focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            {!weightageData ? (
              <div className="text-xs text-slate-500 py-4 text-center">Loading PYQ subtopic weightage...</div>
            ) : (() => {
              const wq = weightageSearch.trim().toLowerCase();
              const filteredW = weightageData.subtopics.filter((s) => !wq || s.subtopic.toLowerCase().includes(wq));
              const maxCount = Math.max(1, filteredW[0]?.count || 1);
              const visibleW = weightageShowAll ? filteredW.slice(0, 60) : filteredW.slice(0, 12);
              return (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {visibleW.map((st) => (
                      <button
                        key={st.subtopic}
                        type="button"
                        disabled={loading || isLockedByMinExams || (isDailyLimitHit && !meta?.exemptBankOnlyPyqFromLimit)}
                        onClick={() => launchTopicQuiz(st.subtopic, 'pyq_weightage')}
                        className="p-2.5 rounded-lg bg-white hover:bg-blue-50/70 border border-slate-200 hover:border-blue-300 text-left space-y-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900 truncate">{st.subtopic}</span>
                          <span className="font-mono text-[10.5px] font-bold text-blue-700 shrink-0">
                            {st.count} Qs ({st.sharePct}%)
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-600 rounded-full"
                            style={{ width: `${Math.max(6, Math.round((st.count / maxCount) * 100))}%` }}
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                  {filteredW.length > 12 && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setWeightageShowAll((v) => !v)}
                        className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        {weightageShowAll ? 'Show Top 12' : `Show All (${Math.min(60, filteredW.length)} subtopics)`}
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {error && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Topic Practice Runner Modal */}
      {quizData && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white w-full max-w-3xl max-h-[92dvh] rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                  <span>Topic Practice: {quizData.topic}</span>
                  <span className="font-mono text-slate-500 normal-case">
                    ({quizData.bankCount} Bank · {quizData.aiCount} AI)
                  </span>
                </div>
                <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                  {finished
                    ? `Completed — Score: ${totalCorrect}/${quizData.questions.length} (${Math.round((totalCorrect / quizData.questions.length) * 100)}%)`
                    : `Question ${index + 1} of ${quizData.questions.length}`}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="inline-flex rounded-md border border-slate-200 bg-white overflow-hidden text-[11px] font-semibold">
                  {(['en', 'hi'] as const).map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setLang(l)}
                      className={`px-2 py-1 cursor-pointer ${lang === l ? 'bg-blue-700 text-white' : 'text-slate-600'}`}
                    >
                      {l === 'en' ? 'EN' : 'हिंदी'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleRequestCloseModal}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {showCloseConfirm && !finished && (
              <div className="px-4 sm:px-5 py-3 bg-amber-50 border-b border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <span className="text-amber-950 font-medium">
                  <strong>Pause &amp; Save Drill?</strong> Your progress is auto-saved — resuming later will <strong>not</strong> use another daily attempt.
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowCloseConfirm(false)}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-900 font-semibold cursor-pointer"
                  >
                    Keep Practicing
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCloseConfirm(false);
                      setQuizData(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer"
                  >
                    Pause &amp; Save
                  </button>
                </div>
              </div>
            )}

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {finished ? (
                <div className="space-y-4">
                  <div className="bg-slate-900 text-white rounded-xl p-5 grid grid-cols-3 gap-3 text-center">
                    <div>
                      <div className="text-[11px] uppercase text-slate-400">Score</div>
                      <div className="text-2xl font-bold mt-1">{totalCorrect}/{quizData.questions.length}</div>
                    </div>
                    <div>
                      <div className="text-[11px] uppercase text-slate-400">Accuracy</div>
                      <div className="text-2xl font-bold text-indigo-300 mt-1">
                        {Math.round((totalCorrect / quizData.questions.length) * 100)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] uppercase text-slate-400">Bank / AI</div>
                      <div className="text-lg font-bold mt-1.5">{quizData.bankCount} / {quizData.aiCount}</div>
                    </div>
                  </div>

                  {/* Mistake Notebook Bridge + Full Paper Funnel CTA */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                    {wrongBankQuestions.length > 0 ? (
                      syncedMistakesCount !== null ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Added {syncedMistakesCount} wrong question{syncedMistakesCount === 1 ? '' : 's'} to Mistake Notebook</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={handleSyncMistakesToNotebook}
                          disabled={syncingMistakes}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{syncingMistakes ? 'Saving...' : `Add ${wrongBankQuestions.length} Wrong Bank Q${wrongBankQuestions.length === 1 ? '' : 's'} to Mistake Notebook`}</span>
                        </button>
                      )
                    ) : (
                      <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Zero wrong bank questions in this drill!</span>
                      </span>
                    )}

                    {onSelectQuiz && (quizData.recommendedQuizzes?.length || 0) > 0 && (() => {
                      const matched = (quizData.recommendedQuizzes || [])
                        .map((rq) => quizzes.find((q) => q.id === rq.id))
                        .filter((q): q is Quiz => Boolean(q));
                      if (matched.length === 0) return null;
                      const topPaper = matched[0];
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            setQuizData(null);
                            onSelectQuiz(topPaper);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate max-w-[220px]">Take Full Paper: {topPaper.title}</span>
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      );
                    })()}
                  </div>

                  <div className="space-y-3">
                    {quizData.questions.map((q, qi) => {
                      const chosen = answers[q.id];
                      const ok = chosen === q.correctOptionId;
                      return (
                        <div key={q.id} className="rounded-xl border border-slate-200 p-3.5 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-700">
                              Q{qi + 1} · {q.source === 'bank' ? `Bank (${q.sourceQuizTitle})` : 'AI Practice'}
                            </span>
                            {ok ? (
                              <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Correct
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-bold text-rose-700">
                                <XCircle className="w-3.5 h-3.5" /> Your: {chosen || 'Skipped'} · Ans: {q.correctOptionId}
                              </span>
                            )}
                          </div>
                          <div className="font-semibold text-slate-900">
                            {lang === 'hi' ? (q.questionHindi || hiCache[q.id]?.q || q.questionEnglish) : q.questionEnglish}
                          </div>
                          {(q.explanationEnglish || q.explanationHindi) && (
                            <p className="text-slate-600 bg-slate-50 p-2 rounded-lg">
                              {lang === 'hi' ? (q.explanationHindi || hiCache[q.id]?.exp || q.explanationEnglish) : q.explanationEnglish}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {quizData.isGuestPreview && !currentUser && (
                    <div className="rounded-xl bg-blue-50 border border-blue-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="text-sm font-bold text-slate-900">Unlock Full Timed NTA CBT Tests &amp; AI Weakness Plan</div>
                        <p className="text-xs text-slate-600">
                          Sign in free to practice all 2,187 verified LIS MCQs, auto-save wrong answers to your Mistake Notebook, and track your 10-Unit UGC NET Syllabus.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setQuizData(null);
                          onRequireAuth?.();
                        }}
                        className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors"
                      >
                        Sign In Free →
                      </button>
                    </div>
                  )}
                  {quizData.aiCount > 0 && <AiDisclaimerNote />}
                </div>
              ) : currentQ ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded font-semibold ${
                      currentQ.source === 'bank'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                    }`}>
                      {currentQ.source === 'bank' ? <Database className="w-3 h-3" /> : <BookOpen className="w-3 h-3" />}
                      {currentQ.source === 'bank' ? `Verified Bank · ${currentQ.sourceQuizTitle}` : 'AI Practice MCQ'}
                    </span>
                    {lang === 'hi' && translatingHi && (
                      <span className="text-[11px] font-medium text-blue-600 animate-pulse">Translating to Hindi...</span>
                    )}
                  </div>

                  <div className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed">
                    <FormattedQuestionStem
                      text={lang === 'hi' ? (currentQ.questionHindi || hiCache[currentQ.id]?.q || currentQ.questionEnglish) : currentQ.questionEnglish}
                    />
                  </div>

                  <div className="space-y-2.5">
                    {currentQ.options.map((opt) => {
                      const isPicked = selectedOpt === opt.id;
                      const isRight = opt.id === currentQ.correctOptionId;
                      let cls = 'bg-white border-slate-200 hover:border-indigo-300 text-slate-800';
                      if (selectedOpt) {
                        if (isRight) cls = 'bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold';
                        else if (isPicked) cls = 'bg-rose-50 border-rose-400 text-rose-950';
                        else cls = 'bg-slate-50 border-slate-200 text-slate-500';
                      }
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={Boolean(selectedOpt)}
                          onClick={() => setAnswers((prev) => ({ ...prev, [currentQ.id]: opt.id }))}
                          className={`w-full text-left px-3.5 py-3 rounded-xl border transition-all flex items-start gap-3 text-xs sm:text-sm cursor-pointer disabled:cursor-default ${cls}`}
                        >
                          <span className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold shrink-0 ${
                            selectedOpt && isRight
                              ? 'bg-emerald-600 text-white'
                              : selectedOpt && isPicked && !isRight
                              ? 'bg-rose-600 text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}>
                            {opt.id}
                          </span>
                          <span className="flex-1">
                            {lang === 'hi' ? (hiCache[currentQ.id]?.opts?.[opt.id] || opt.text) : opt.text}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {selectedOpt && (currentQ.explanationEnglish || currentQ.explanationHindi) && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-700 space-y-1">
                      <div className="font-bold text-slate-900">
                        Correct Answer: {currentQ.correctOptionId}
                      </div>
                      <p className="leading-relaxed">
                        {lang === 'hi' ? (currentQ.explanationHindi || hiCache[currentQ.id]?.exp || currentQ.explanationEnglish) : currentQ.explanationEnglish}
                      </p>
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-6 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              {finished ? (
                <button
                  type="button"
                  onClick={() => setQuizData(null)}
                  className="w-full sm:w-auto sm:ml-auto px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-bold hover:bg-slate-800 cursor-pointer"
                >
                  Close Practice
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => setIndex((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" /> Prev
                  </button>
                  <span className="text-xs text-slate-500 font-medium">
                    {Object.keys(answers).length}/{quizData.questions.length} answered
                  </span>
                  {index < quizData.questions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => setIndex((i) => Math.min(quizData.questions.length - 1, i + 1))}
                      className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer"
                    >
                      Next <ChevronRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setFinished(true);
                        if (!completionLoggedRef.current && quizData) {
                          completionLoggedRef.current = true;
                          const correctCount = quizData.questions.filter((q) => answers[q.id] === q.correctOptionId).length;
                          const wrongCount = quizData.questions.filter((q) => answers[q.id] && answers[q.id] !== q.correctOptionId).length;
                          const elapsedSecs = Math.max(1, Math.round((Date.now() - drillStartedAtRef.current) / 1000));
                          fetch('/api/ai/topic-quiz/complete', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            credentials: 'include',
                            body: JSON.stringify({
                              topic: quizData.topic,
                              source: drillSourceRef.current,
                              totalCount: quizData.questions.length,
                              correctCount,
                              wrongCount,
                              bankCount: quizData.bankCount,
                              aiCount: quizData.aiCount,
                              timeSpentSeconds: elapsedSecs,
                            }),
                          }).catch(() => {});
                        }
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
                    >
                      View Summary
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
