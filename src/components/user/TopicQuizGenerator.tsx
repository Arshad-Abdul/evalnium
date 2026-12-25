import React, { useEffect, useState } from 'react';
import {
  Sparkles,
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
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { FormattedQuestionStem } from '../common/FormattedQuestionStem';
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
  dailyLimit: number;
  minFullExamsRequired: number;
  usedToday: number;
  remainingToday: number;
  completedFullExams: number;
  weakestTopic: { topic: string; wrongCount: number } | null;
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
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState<number>(10);
  const [bankOnly, setBankOnly] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Runner modal state
  const [quizData, setQuizData] = useState<TopicQuizPayload | null>(null);
  const [index, setIndex] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [finished, setFinished] = useState<boolean>(false);

  // Mistake Notebook sync state
  const [syncingMistakes, setSyncingMistakes] = useState<boolean>(false);
  const [syncedMistakesCount, setSyncedMistakesCount] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/ai/topic-quiz/meta', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: TopicQuizMeta | null) => {
        if (!active || !d) return;
        setMeta(d);
        setBankOnly(Boolean(d.bankOnlyDefault));
        setCount((prev) => Math.min(prev, d.maxQuestions || 15));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [currentUser?.email]);

  const allowedCounts = [5, 10, 15, 20].filter((n) => n <= (meta?.maxQuestions || 15));
  const isLockedByMinExams = Boolean(
    currentUser && meta && meta.minFullExamsRequired > 0 && meta.completedFullExams < meta.minFullExamsRequired
  );
  const isDailyLimitHit = Boolean(currentUser && meta && meta.remainingToday <= 0);

  const launchTopicQuiz = async (overrideTopic?: string) => {
    const targetTopic = (overrideTopic ?? topic).trim();
    if (!currentUser) {
      onRequireAuth?.();
      return;
    }
    if (targetTopic.length < 2) {
      setError('Enter any LIS or UGC NET topic (e.g. Colon Classification, MARC 21, Five Laws).');
      return;
    }
    setTopic(targetTopic);
    setLoading(true);
    setError(null);
    setSyncedMistakesCount(null);
    try {
      const res = await fetch('/api/ai/topic-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ topic: targetTopic, count, bankOnly }),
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
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Custom Topic Practice Quiz (Bank + AI)
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Searches Evalnium&apos;s uploaded LIS question bank first, and fills any remaining slots with fresh bilingual AI MCQs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {currentUser && meta && (
              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-mono font-semibold ${
                isDailyLimitHit
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}>
                {meta.remainingToday}/{meta.dailyLimit} left today
              </span>
            )}
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={bankOnly}
                onChange={(e) => setBankOnly(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span>Uploaded Bank Only</span>
            </label>
          </div>
        </div>

        {isLockedByMinExams && meta && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>
              Complete <strong>{meta.minFullExamsRequired - meta.completedFullExams}</strong> more full mock exam{meta.minFullExamsRequired - meta.completedFullExams === 1 ? '' : 's'} below to unlock Custom Topic Practice ({meta.completedFullExams}/{meta.minFullExamsRequired} done).
            </span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isLockedByMinExams && !isDailyLimitHit) launchTopicQuiz();
            }}
            disabled={isLockedByMinExams}
            placeholder="Enter topic: Colon Classification, MARC 21, DDC, UGC NET Paper 1..."
            className="flex-1 px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500 disabled:opacity-60"
          />
          <select
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            disabled={isLockedByMinExams}
            className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs font-semibold text-slate-700 disabled:opacity-60"
          >
            {allowedCounts.map((n) => (
              <option key={n} value={n}>{n} MCQs</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => launchTopicQuiz()}
            disabled={loading || isLockedByMinExams || isDailyLimitHit}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{loading ? 'Preparing...' : 'Start Practice'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {currentUser && meta?.weakestTopic && !isLockedByMinExams && !isDailyLimitHit && (
            <button
              type="button"
              disabled={loading}
              onClick={() => launchTopicQuiz(meta.weakestTopic!.topic)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[11px] font-bold text-rose-800 transition-colors cursor-pointer"
              title={`Your most missed topic (${meta.weakestTopic.wrongCount} mistakes)`}
            >
              <Target className="w-3 h-3 text-rose-600" />
              <span>Weak Area: {meta.weakestTopic.topic}</span>
            </button>
          )}
          <span className="text-[11px] font-semibold text-slate-400 mr-1">Quick topics:</span>
          {PRESET_TOPICS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={loading}
              onClick={() => launchTopicQuiz(preset)}
              className="px-2.5 py-1 rounded-md bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-[11px] font-semibold text-slate-700 hover:text-indigo-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              {preset}
            </button>
          ))}
        </div>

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
          <div className="bg-white w-full max-w-3xl max-h-[92dvh] rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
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
                      className={`px-2 py-1 cursor-pointer ${lang === l ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
                    >
                      {l === 'en' ? 'EN' : 'हिंदी'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setQuizData(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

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
                            {lang === 'hi' && q.questionHindi ? q.questionHindi : q.questionEnglish}
                          </div>
                          {(q.explanationEnglish || q.explanationHindi) && (
                            <p className="text-slate-600 bg-slate-50 p-2 rounded-lg">
                              {lang === 'hi' && q.explanationHindi ? q.explanationHindi : q.explanationEnglish}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : currentQ ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded font-semibold ${
                      currentQ.source === 'bank'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                    }`}>
                      {currentQ.source === 'bank' ? <Database className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
                      {currentQ.source === 'bank' ? `Verified Bank · ${currentQ.sourceQuizTitle}` : 'AI Practice MCQ'}
                    </span>
                  </div>

                  <div className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed">
                    <FormattedQuestionStem
                      text={lang === 'hi' && currentQ.questionHindi ? currentQ.questionHindi : currentQ.questionEnglish}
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
                          <span className="flex-1">{opt.text}</span>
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
                        {lang === 'hi' && currentQ.explanationHindi ? currentQ.explanationHindi : currentQ.explanationEnglish}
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
                      onClick={() => setFinished(true)}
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
