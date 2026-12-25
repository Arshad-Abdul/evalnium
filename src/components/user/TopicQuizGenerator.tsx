import React, { useState } from 'react';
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
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { FormattedQuestionStem } from '../common/FormattedQuestionStem';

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
  sourceQuizTitle: string;
}

interface TopicQuizPayload {
  topic: string;
  totalCount: number;
  bankCount: number;
  aiCount: number;
  questions: TopicQuizQuestion[];
}

const PRESET_TOPICS = [
  'Colon Classification',
  'DDC 23rd Edition',
  'MARC 21',
  'Five Laws of Library Science',
  'Research Methodology',
  'Cataloguing & RDA',
];

export const TopicQuizGenerator: React.FC<{ onRequireAuth?: () => void }> = ({ onRequireAuth }) => {
  const { currentUser } = useAuth();
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState<number>(10);
  const [bankOnly, setBankOnly] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Runner modal state
  const [quizData, setQuizData] = useState<TopicQuizPayload | null>(null);
  const [index, setIndex] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [finished, setFinished] = useState<boolean>(false);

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
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to generate topic quiz.');
    } finally {
      setLoading(false);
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

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') launchTopicQuiz();
            }}
            placeholder="Enter topic: Colon Classification, MARC 21, UGC NET Paper 1..."
            className="flex-1 px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500"
          />
          <select
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs font-semibold text-slate-700"
          >
            <option value={5}>5 MCQs</option>
            <option value={10}>10 MCQs</option>
            <option value={15}>15 MCQs</option>
          </select>
          <button
            type="button"
            onClick={() => launchTopicQuiz()}
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{loading ? 'Preparing...' : 'Start Practice'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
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
