import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Play,
  Clock,
  HelpCircle,
  Search,
  X,
  CheckCircle2,
  SlidersHorizontal,
  BookOpen,
  ArrowRight,
  Unlock,
} from 'lucide-react';
import type { Quiz, QuizAttemptResult } from '../../types/quiz';
import { EditorialReviewerStrip } from '../common/EditorialReviewerStrip';
import { MobileBottomSheet } from '../common/MobileBottomSheet';

export interface PyqCollectionDef {
  slug: string;
  label: string;
  shortLabel: string;
  description: string;
  regex: RegExp;
}

export const PYQ_COLLECTIONS: PyqCollectionDef[] = [
  {
    slug: 'all',
    label: 'All Year-Wise PYQs & Papers',
    shortLabel: 'All Papers',
    description: 'Complete archive of UGC NET Paper 2 (LIS Code 59), Library Assistant, JLIA, and topic-wise solved CBT papers.',
    regex: /.*/,
  },
  {
    slug: 'ugc-net-lis',
    label: 'UGC NET LIS (Code 59)',
    shortLabel: 'UGC NET LIS',
    description: 'Year-wise UGC NET Paper 2 Library & Information Science (Code 59) solved previous year papers & NTA full mock sets.',
    regex: /ugc\s*net|lis\s*pyq/i,
  },
  {
    slug: '2026',
    label: '2026 Papers',
    shortLabel: '2026',
    description: '2026 June UGC NET Library & Information Science (Code 59) solved PYQ sets in timed bilingual CBT mode.',
    regex: /\b2026\b/,
  },
  {
    slug: '2025',
    label: '2025 Papers',
    shortLabel: '2025',
    description: '2025 December UGC NET LIS and Library Assistant solved previous year papers with official explanations.',
    regex: /\b2025\b/,
  },
  {
    slug: '2024',
    label: '2024 Papers',
    shortLabel: '2024',
    description: '2024 UGC NET LIS solved previous year question papers with instant scorecard and Mistake Notebook tracking.',
    regex: /\b2024\b/,
  },
  {
    slug: '2023',
    label: '2023 Papers',
    shortLabel: '2023',
    description: '2023 UGC NET LIS and Junior Library Information Assistant (JLIA) solved previous year papers.',
    regex: /\b2023\b/,
  },
  {
    slug: 'kvs-nvs-dsssb-librarian',
    label: 'Library Assistant & Recruitment PYQs',
    shortLabel: 'Recruitment PYQs',
    description: 'Solved recruitment papers for Library Assistant, Junior Library Information Assistant (JLIA), KVS, NVS & DSSSB Librarian.',
    regex: /library\s*assistant|jlia|kvs|nvs|dsssb|librarian|pyq\s*archive/i,
  },
  {
    slug: 'topic-mastery-sets',
    label: 'Topic-Wise 100+ MCQ Sets',
    shortLabel: '100+ MCQ Sets',
    description: 'Intensive 90–100+ MCQ topic marathons on Five Laws of Library Science, Classification & SKOS, LIS Management, and Communication.',
    regex: /top\s+\d+|5\s*laws|classification|management|communication/i,
  },
];

interface PyqHubPageProps {
  quizzes: Quiz[];
  attemptsHistory: QuizAttemptResult[];
  initialSlug?: string;
  onSelectQuiz: (quiz: Quiz) => void;
  onSlugChange?: (slug: string) => void;
  onOpenCutoffTool?: () => void;
}

function extractYearFromTitle(title: string): string {
  const m = title.match(/\b(202[0-9]|201[5-9])\b/);
  return m ? m[1] : 'Practice & Mocks';
}

export const PyqHubPage: React.FC<PyqHubPageProps> = ({
  quizzes,
  attemptsHistory,
  initialSlug = 'all',
  onSelectQuiz,
  onSlugChange,
  onOpenCutoffTool,
}) => {
  const [activeSlug, setActiveSlug] = useState<string>(initialSlug || 'all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  useEffect(() => {
    setActiveSlug(initialSlug || 'all');
  }, [initialSlug]);

  const publishedQuizzes = useMemo(
    () => quizzes.filter((q) => q.isPublished),
    [quizzes]
  );

  const attemptedMap = useMemo(() => {
    const map = new Map<string, { count: number; bestPct: number }>();
    for (const a of attemptsHistory) {
      const prev = map.get(a.quizId);
      if (!prev) {
        map.set(a.quizId, { count: 1, bestPct: a.percentage });
      } else {
        map.set(a.quizId, { count: prev.count + 1, bestPct: Math.max(prev.bestPct, a.percentage) });
      }
    }
    return map;
  }, [attemptsHistory]);

  const activeCol = useMemo(
    () => PYQ_COLLECTIONS.find((c) => c.slug === activeSlug) || PYQ_COLLECTIONS[0],
    [activeSlug]
  );

  const collectionCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of PYQ_COLLECTIONS) {
      counts[c.slug] = publishedQuizzes.filter((q) =>
        c.regex.test(`${q.title || ''} ${q.category || ''} ${q.topic || ''}`)
      ).length;
    }
    return counts;
  }, [publishedQuizzes]);

  const filteredQuizzes = useMemo(() => {
    const qText = searchQuery.trim().toLowerCase();
    return publishedQuizzes.filter((q) => {
      const hay = `${q.title || ''} ${q.category || ''} ${q.topic || ''}`;
      if (!activeCol.regex.test(hay)) return false;
      if (qText && !hay.toLowerCase().includes(qText)) return false;
      return true;
    });
  }, [publishedQuizzes, activeCol, searchQuery]);

  const groupedByYear = useMemo(() => {
    const groups = new Map<string, Quiz[]>();
    for (const q of filteredQuizzes) {
      const yr = extractYearFromTitle(q.title || '');
      if (!groups.has(yr)) groups.set(yr, []);
      groups.get(yr)!.push(q);
    }
    return Array.from(groups.entries()).sort((a, b) => {
      const aNum = parseInt(a[0], 10);
      const bNum = parseInt(b[0], 10);
      if (!Number.isNaN(aNum) && !Number.isNaN(bNum)) return bNum - aNum;
      if (!Number.isNaN(aNum)) return -1;
      if (!Number.isNaN(bNum)) return 1;
      return a[0].localeCompare(b[0]);
    });
  }, [filteredQuizzes]);

  const handleSelectCollection = (slug: string) => {
    setActiveSlug(slug);
    onSlugChange?.(slug);
    setMobileFilterOpen(false);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5 pb-12">
      {/* Editorial Masthead */}
      <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 mb-1">
            <Archive className="w-3.5 h-3.5" />
            <span>Year-Wise PYQ Archive</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            {activeCol.label}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            {activeCol.description}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenCutoffTool && (
            <button
              type="button"
              onClick={onOpenCutoffTool}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-blue-700" />
              <span>UGC NET Cutoffs</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Search + Mobile Filter Trigger + Desktop Collection Pills */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search papers by year or exam (e.g. 2026, 2025, JLIA, Five Laws)..."
              className="w-full pl-9 pr-8 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="sm:hidden inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-blue-700" />
            <span>{activeCol.shortLabel}</span>
          </button>
        </div>

        {/* Desktop Collection Tabs */}
        <div className="hidden sm:flex flex-wrap items-center gap-1.5">
          {PYQ_COLLECTIONS.map((col) => {
            const active = col.slug === activeSlug;
            const cnt = collectionCounts[col.slug] || 0;
            return (
              <button
                key={col.slug}
                type="button"
                onClick={() => handleSelectCollection(col.slug)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:text-blue-700'
                }`}
              >
                <span>{col.shortLabel}</span>
                <span
                  className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${
                    active ? 'bg-blue-800 text-blue-100' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {cnt}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Grouped Year-Wise Paper Cards */}
      {groupedByYear.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800">No matching PYQ papers found</p>
          <p className="text-xs text-slate-500">Try clearing the search query or selecting All Papers.</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              handleSelectCollection('all');
            }}
            className="mt-2 inline-flex items-center px-3.5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800"
          >
            Show All Papers
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByYear.map(([yearLabel, items]) => (
            <section key={yearLabel} className="space-y-2.5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span>{yearLabel === 'Practice & Mocks' ? 'Full-Length Mocks & Intensive Sets' : `${yearLabel} Solved PYQ Papers`}</span>
                  <span className="text-xs font-mono font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                    {items.length} {items.length === 1 ? 'paper' : 'papers'}
                  </span>
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {items.map((quiz) => {
                  const stats = attemptedMap.get(quiz.id);
                  const qCount = quiz.questionCount ?? quiz.questions.length;
                  return (
                    <div
                      key={quiz.id}
                      className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-3 hover:border-blue-300 transition-colors"
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {quiz.category || 'PYQ'}
                          </span>
                          {quiz.isGuestDemo && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <Unlock className="w-3 h-3" />
                              Free Demo · No Login
                            </span>
                          )}
                          {stats && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                              <CheckCircle2 className="w-3 h-3" />
                              Best: {stats.bestPct}%
                            </span>
                          )}
                        </div>

                        <h3 className="text-sm font-bold text-slate-900 leading-snug">
                          {quiz.title}
                        </h3>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
                            {qCount} MCQs
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            {quiz.timeLimitMinutes > 0 ? `${quiz.timeLimitMinutes} mins` : 'Untimed'}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="truncate max-w-[160px]">{quiz.topic}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2.5 border-t border-slate-100">
                        <a
                          href={`/exam/${encodeURIComponent(quiz.slug || quiz.id)}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onSelectQuiz(quiz);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>{quiz.isGuestDemo ? 'Start Free Demo' : (stats ? 'Re-Attempt CBT' : 'Start CBT Test')}</span>
                        </a>
                        <span className="text-[11px] text-slate-400 font-medium">
                          EN / हिन्दी
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* SEO Cross-Links Strip */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
        <p className="text-xs font-bold text-slate-800">Browse PYQ Archives by Year &amp; Exam</p>
        <div className="flex flex-wrap gap-2">
          {PYQ_COLLECTIONS.filter((c) => c.slug !== 'all').map((col) => (
            <a
              key={col.slug}
              href={`/pyq/${col.slug}`}
              onClick={(e) => {
                e.preventDefault();
                handleSelectCollection(col.slug);
              }}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              {col.label} ({collectionCounts[col.slug] || 0})
            </a>
          ))}
        </div>
      </div>

      <EditorialReviewerStrip scopeLabel="year-wise previous year question papers, official answer keys & bilingual explanations" />

      {/* Mobile Bottom Sheet for Year / Exam Filter */}
      <MobileBottomSheet
        open={mobileFilterOpen}
        title="Filter PYQ Archive"
        subtitle="Select an exam cycle or year to filter solved papers"
        onClose={() => setMobileFilterOpen(false)}
      >
        <div className="space-y-1.5">
          {PYQ_COLLECTIONS.map((col) => {
            const active = col.slug === activeSlug;
            const cnt = collectionCounts[col.slug] || 0;
            return (
              <button
                key={col.slug}
                type="button"
                onClick={() => handleSelectCollection(col.slug)}
                className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl border text-left transition-colors ${
                  active
                    ? 'bg-blue-50 border-blue-300 text-blue-800'
                    : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span className="text-sm font-semibold">{col.label}</span>
                <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                  {cnt}
                </span>
              </button>
            );
          })}
        </div>
      </MobileBottomSheet>
    </div>
  );
};
