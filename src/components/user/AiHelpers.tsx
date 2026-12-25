import React, { useEffect, useState } from 'react';
import {
  Sparkles,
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
} from 'lucide-react';
import type {
  AiDoubtAssistResult,
  AiFlashcardsResult,
  AiJobEligibilityResult,
  AiQuestionExplanation,
  AiStudyPlan,
} from '../../types/ai';

const getApiBase = () => (typeof window !== 'undefined' ? '/api' : 'http://localhost:5050/api');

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
          <Sparkles className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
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
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};

/* =========================================================================
   2. AI Weakness Diagnosis & 7-Day Study Plan — Used in CandidateDashboard
   ========================================================================= */
export const AiStudyPlanCard: React.FC = () => {
  const [plan, setPlan] = useState<AiStudyPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    let active = true;
    fetch(`${getApiBase()}/ai/my-saved`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d?.studyPlan) setPlan(d.studyPlan);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const generatePlan = async (force = false) => {
    setLoading(true);
    setError(null);
    setExpanded(true);
    try {
      const res = await fetch(`${getApiBase()}/ai/study-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ force }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate study plan.');
      setPlan(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to generate AI Study Plan.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              AI Weakness Diagnosis &amp; 7-Day Study Plan
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Analyzes your recent mock test scores and Mistake Notebook to build a focused 7-day LIS revision plan.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {plan && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="px-2.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
            >
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {expanded ? 'Hide' : 'Show'}
            </button>
          )}
          <button
            type="button"
            onClick={() => generatePlan(Boolean(plan))}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Analyzing...' : plan ? 'Refresh Plan' : 'Generate 7-Day Plan'}</span>
          </button>
        </div>
      </div>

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
              <div className="font-bold text-rose-800">Priority Weak Topics</div>
              <ul className="space-y-1 text-slate-700 list-disc list-inside">
                {plan.weakTopics.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          </div>

          {plan.sevenDayPlan.length > 0 && (
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden">
              {plan.sevenDayPlan.map((d, i) => (
                <div key={i} className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 bg-white">
                  <span className="font-mono font-bold text-indigo-700 w-16 shrink-0">{d.day}</span>
                  <span className="font-semibold text-slate-900 sm:w-44 shrink-0">{d.focus}</span>
                  <span className="text-slate-600 flex-1">{d.action}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/* =========================================================================
   3. AI Job Eligibility & Interview Prep — Used in LisJobsPage Detail View
   ========================================================================= */
interface AiJobEligibilityCardProps {
  jobId: string;
  onRequireAuth?: () => void;
  isAuthenticated: boolean;
}

export const AiJobEligibilityCard: React.FC<AiJobEligibilityCardProps> = ({
  jobId,
  onRequireAuth,
  isAuthenticated,
}) => {
  const [open, setOpen] = useState(false);
  const [degree, setDegree] = useState('MLIS');
  const [hasNet, setHasNet] = useState(false);
  const [experienceYears, setExperienceYears] = useState('0');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiJobEligibilityResult | null>(null);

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
        body: JSON.stringify({ jobId, degree, hasNet, experienceYears }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not evaluate eligibility.');
      setResult(json);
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
            <Sparkles className="w-3 h-3" /> AI Career Advisor
          </span>
          <h3 className="text-sm font-bold text-slate-900">Eligibility &amp; Interview Prep</h3>
        </div>
        {isAuthenticated ? (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer shrink-0"
          >
            {open ? 'Hide' : 'Check Now'}
          </button>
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
            Match your DLIS / BLIS / MLIS / UGC NET profile against this vacancy and get likely interview &amp; skill-test questions.
          </p>
          <button
            type="button"
            onClick={() => onRequireAuth?.()}
            className="w-full px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Sign In to Check Eligibility</span>
          </button>
        </div>
      ) : (
        <>
          {!open && (
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Verify your LIS degree eligibility against this post and get tailored interview questions.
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
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
              >
                <option value="DLIS">DLIS / CLIS</option>
                <option value="BLIS">BLIS</option>
                <option value="MLIS">MLIS</option>
                <option value="PhD in LIS">PhD in LIS</option>
                <option value="Any Graduate">Any Graduate</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Experience (Yrs)</label>
              <select
                value={experienceYears}
                onChange={(e) => setExperienceYears(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
              >
                <option value="0">Fresher (0 yr)</option>
                <option value="1">1–2 Years</option>
                <option value="3">3–5 Years</option>
                <option value="6">6+ Years</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
            <input
              type="checkbox"
              checked={hasNet}
              onChange={(e) => setHasNet(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            <span>UGC NET / State SET Qualified</span>
          </label>

          <button
            type="button"
            onClick={handleCheck}
            disabled={loading}
            className="w-full px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>{loading ? 'Evaluating...' : 'Check Eligibility & Interview Qs'}</span>
          </button>

          {error && <p className="text-rose-700 font-medium">{error}</p>}

          {result && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className={`px-3 py-2 rounded-lg border font-bold flex items-center gap-2 ${
                result.verdict === 'Eligible'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : result.verdict === 'Partially Eligible'
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}>
                {result.verdict === 'Eligible' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : result.verdict === 'Partially Eligible' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{result.verdict}</span>
              </div>

              <p className="text-slate-700 leading-relaxed">{result.summary}</p>

              {result.missingRequirements.length > 0 && (
                <div className="space-y-1">
                  <div className="font-bold text-rose-700">Check Carefully:</div>
                  <ul className="list-disc list-inside text-slate-600 space-y-0.5">
                    {result.missingRequirements.map((m, i) => <li key={i}>{m}</li>)}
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
  const [data, setData] = useState<AiFlashcardsResult | null>(null);
  const [deckOrder, setDeckOrder] = useState<number[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [knownMap, setKnownMap] = useState<Record<number, boolean>>({});
  const [viewMode, setViewMode] = useState<'deck' | 'grid'>('deck');
  const [flippedGridMap, setFlippedGridMap] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);

  const initDeck = (cardsLen: number) => {
    setDeckOrder(Array.from({ length: cardsLen }, (_, i) => i));
    setCurrentIdx(0);
    setIsCardFlipped(false);
    setKnownMap({});
    setFlippedGridMap({});
  };

  useEffect(() => {
    if (activeMistakeCount <= 0) return;
    let active = true;
    fetch(`${getApiBase()}/ai/my-saved`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d?.flashcards?.cards?.length) {
          setData(d.flashcards);
          initDeck(d.flashcards.cards.length);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [activeMistakeCount]);

  if (activeMistakeCount <= 0) return null;

  const generateFlashcards = async (force = false) => {
    setLoading(true);
    setError(null);
    setExpanded(true);
    try {
      const res = await fetch(`${getApiBase()}/ai/mistake-flashcards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ force }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate flashcards.');
      setData(json);
      initDeck(Array.isArray(json.cards) ? json.cards.length : 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to generate flashcards.');
    } finally {
      setLoading(false);
    }
  };

  const cards = data?.cards || [];
  const totalCards = cards.length;
  const order = deckOrder.length === totalCards ? deckOrder : Array.from({ length: totalCards }, (_, i) => i);
  const activeCardOriginalIdx = order[currentIdx] ?? 0;
  const activeCard = cards[activeCardOriginalIdx];
  const masteredCount = Object.values(knownMap).filter(Boolean).length;
  const masteryPct = totalCards > 0 ? Math.round((masteredCount / totalCards) * 100) : 0;

  const goPrev = () => {
    if (totalCards <= 1) return;
    setIsCardFlipped(false);
    setCurrentIdx((i) => (i - 1 + totalCards) % totalCards);
  };

  const goNext = () => {
    if (totalCards <= 1) return;
    setIsCardFlipped(false);
    setCurrentIdx((i) => (i + 1) % totalCards);
  };

  const handleShuffle = () => {
    if (totalCards <= 1) return;
    const next = [...order];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    setDeckOrder(next);
    setCurrentIdx(0);
    setIsCardFlipped(false);
  };

  const markCard = (known: boolean) => {
    setKnownMap((prev) => ({ ...prev, [activeCardOriginalIdx]: known }));
    if (currentIdx < totalCards - 1) {
      setIsCardFlipped(false);
      setCurrentIdx((i) => i + 1);
    } else {
      setIsCardFlipped(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">AI Exam-Night Revision Flashcards</h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Interactive 3D recall deck built from your {activeMistakeCount} active mistakes. Click the card to flip.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {data && totalCards > 0 && (
            <>
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => { setViewMode('deck'); setExpanded(true); }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                    viewMode === 'deck' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>Deck</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setViewMode('grid'); setExpanded(true); }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                    viewMode === 'grid' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <LayoutGrid className="w-3 h-3" />
                  <span>All ({totalCards})</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {expanded ? 'Hide' : 'Show'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => generateFlashcards(Boolean(data))}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Building Deck...' : data ? 'Regenerate' : 'Generate Flashcards'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {data && expanded && totalCards > 0 && viewMode === 'deck' && activeCard && (
        <div className="pt-3 border-t border-slate-100 space-y-4">
          {/* Progress Bar & Deck Counter */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-mono text-slate-600">
              <span className="font-bold text-slate-900">Card {currentIdx + 1}</span>
              <span>of {totalCards}</span>
              {knownMap[activeCardOriginalIdx] && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10.5px] font-sans font-semibold">
                  Mastered ✓
                </span>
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

          {/* 3D Interactive Stacked Flashcard */}
          <div className="max-w-2xl mx-auto relative pt-1 pb-2">
            {/* Subtle stacked index-card depth layers */}
            <div className="hidden sm:block absolute inset-x-4 top-3 bottom-0 rounded-2xl bg-slate-100 border border-slate-200/80 pointer-events-none" />
            <div className="hidden sm:block absolute inset-x-2 top-2 bottom-1 rounded-2xl bg-slate-50 border border-slate-200 pointer-events-none" />

            <div className="flashcard-scene relative z-10">
              <div
                role="button"
                tabIndex={0}
                aria-label={isCardFlipped ? 'Flashcard answer side. Click to flip back to question.' : 'Flashcard question side. Click to reveal answer.'}
                onClick={() => setIsCardFlipped((f) => !f)}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setIsCardFlipped((f) => !f);
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    goNext();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    goPrev();
                  }
                }}
                className={`flashcard-inner cursor-pointer select-none focus:outline-none ${isCardFlipped ? 'is-flipped' : ''}`}
              >
                {/* FRONT FACE (Question / Recall Prompt) */}
                <div className="flashcard-face rounded-2xl bg-white border-2 border-slate-200 hover:border-blue-400 shadow-sm p-5 sm:p-7 transition-colors">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-blue-700 text-[10.5px] font-bold uppercase tracking-wider">
                      {activeCard.topic}
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Question
                    </span>
                  </div>

                  <div className="my-auto py-4 text-center">
                    <p className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                      {activeCard.front}
                    </p>
                  </div>

                  <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-blue-600 pt-2 border-t border-slate-100">
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Tap card to reveal answer</span>
                  </div>
                </div>

                {/* BACK FACE (Answer & Memory Hook) */}
                <div className="flashcard-face flashcard-back rounded-2xl bg-emerald-50/70 border-2 border-emerald-400 shadow-sm p-5 sm:p-7">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10.5px] font-bold uppercase tracking-wider">
                      {activeCard.topic}
                    </span>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      Answer &amp; Memory Hook
                    </span>
                  </div>

                  <div className="my-auto py-4 text-center">
                    <p className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed">
                      {activeCard.back}
                    </p>
                  </div>

                  <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-emerald-700 pt-2 border-t border-emerald-200/80">
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Tap card to see question again</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Deck Action Controls */}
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
                <span>Flip Card</span>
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
        </div>
      )}

      {data && expanded && totalCards > 0 && viewMode === 'grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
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
                  <span className={isFlipped ? 'text-emerald-700' : 'text-blue-700'}>{card.topic}</span>
                  <span className="text-slate-400">{isFlipped ? 'Answer' : 'Tap to Flip'}</span>
                </div>
                <div className="text-xs sm:text-[13px] font-semibold text-slate-900 leading-snug">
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
        <Sparkles className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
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
                  AI Assisted Explanation (Verify with Official Faculty Reply)
                </span>
                {result.cached && <span className="text-[10px] font-mono text-slate-400">Cached</span>}
              </div>
              <p className="text-slate-800 leading-relaxed whitespace-pre-line">{result.answer}</p>
              {result.keyTakeaway && (
                <div className="bg-white border border-indigo-100 rounded-lg px-3 py-2 text-slate-700">
                  <strong className="text-slate-900">Key Takeaway:</strong> {result.keyTakeaway}
                </div>
              )}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};
