import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  ExternalLink,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  X,
  Clock,
  HelpCircle,
  Play,
  FileText,
  GraduationCap,
} from 'lucide-react';
import type { Quiz } from '../../types/quiz';
import type { LisResource } from '../../types/resource';

interface LisResourcesPageProps {
  quizzes: Quiz[];
  onSelectQuiz: (quiz: Quiz) => void;
  onBrowseAllExams: () => void;
}

const EXAM_TRACKS = [
  { id: 'all', label: 'All Exams' },
  { id: 'ugc net', label: 'UGC NET' },
  { id: 'kvs', label: 'KVS / NVS' },
  { id: 'blis', label: 'BLIS / MLIS' },
  { id: 'set', label: 'State SET' },
];

// Muted classic cloth-bound library tones for books without uploaded cover photos
const CLOTH_COVERS = [
  { bg: 'bg-[#1E293B]', accent: 'border-[#334155]', text: 'text-slate-100', sub: 'text-slate-300' },
  { bg: 'bg-[#1B3B36]', accent: 'border-[#2D5A52]', text: 'text-emerald-50', sub: 'text-emerald-200/80' },
  { bg: 'bg-[#3F1D2B]', accent: 'border-[#5C2B3F]', text: 'text-rose-50', sub: 'text-rose-200/80' },
  { bg: 'bg-[#2E2A4A]', accent: 'border-[#433D6B]', text: 'text-indigo-50', sub: 'text-indigo-200/80' },
  { bg: 'bg-[#3B2F1E]', accent: 'border-[#59472D]', text: 'text-amber-50', sub: 'text-amber-200/80' },
];

export const LisResourcesPage: React.FC<LisResourcesPageProps> = ({
  quizzes,
  onSelectQuiz,
  onBrowseAllExams,
}) => {
  const [resources, setResources] = useState<LisResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'books' | 'syllabus' | 'guides' | 'faq'>('books');
  const [examTrack, setExamTrack] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
  const [drawerResource, setDrawerResource] = useState<LisResource | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/resources', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (active && Array.isArray(data)) {
          const pub = data.filter((r: LisResource) => r.isPublished !== false);
          setResources(pub);
          const firstUnit = pub.find((r: LisResource) => r.resourceType === 'syllabus');
          if (firstUnit) setSelectedUnitId(firstUnit.id);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const publishedQuizzes = useMemo(
    () => quizzes.filter((q) => q.isPublished !== false),
    [quizzes]
  );

  const resolveLinkedQuizzes = (res: LisResource): Quiz[] => {
    const ids = Array.isArray(res.linkedQuizIds) && res.linkedQuizIds.length > 0
      ? res.linkedQuizIds
      : (res.linkedQuizId ? [res.linkedQuizId] : []);
    if (ids.length === 0) return [];
    const seen = new Set<string>();
    const matched: Quiz[] = [];
    for (const id of ids) {
      const found = publishedQuizzes.find((q) => q.id === id || q.slug === id);
      if (found && !seen.has(found.id)) {
        seen.add(found.id);
        matched.push(found);
      }
    }
    return matched;
  };

  const matchesFilters = (item: LisResource) => {
    if (examTrack !== 'all') {
      const haystack = `${item.examTag || ''} ${item.title || ''} ${item.subtitle || ''}`.toLowerCase();
      if (examTrack === 'kvs') {
        if (!haystack.includes('kvs') && !haystack.includes('nvs')) return false;
      } else if (examTrack === 'blis') {
        if (!haystack.includes('blis') && !haystack.includes('mlis')) return false;
      } else if (!haystack.includes(examTrack)) {
        return false;
      }
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      (item.subtitle || '').toLowerCase().includes(q) ||
      (item.examTag || '').toLowerCase().includes(q) ||
      (item.description || '').toLowerCase().includes(q) ||
      (item.topics || []).some((t) => t.toLowerCase().includes(q))
    );
  };

  const books = useMemo(() => resources.filter((r) => r.resourceType === 'book' && matchesFilters(r)), [resources, searchQuery, examTrack]);
  const syllabusUnits = useMemo(() => resources.filter((r) => r.resourceType === 'syllabus' && matchesFilters(r)), [resources, searchQuery, examTrack]);
  const notesAndGuides = useMemo(
    () => resources.filter((r) => (r.resourceType === 'notes' || r.resourceType === 'guide') && matchesFilters(r)),
    [resources, searchQuery, examTrack]
  );
  const faqs = useMemo(() => resources.filter((r) => r.resourceType === 'faq' && matchesFilters(r)), [resources, searchQuery, examTrack]);

  // Keep selected syllabus unit valid when filtering
  const activeUnit = useMemo(() => {
    if (syllabusUnits.length === 0) return null;
    return syllabusUnits.find((u) => u.id === selectedUnitId) || syllabusUnits[0];
  }, [syllabusUnits, selectedUnitId]);

  const activeUnitQuizzes = activeUnit ? resolveLinkedQuizzes(activeUnit) : [];
  const drawerLinkedQuizzes = drawerResource ? resolveLinkedQuizzes(drawerResource) : [];

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-5 py-6 sm:py-9 space-y-6">
      {/* Top Editorial Masthead */}
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="space-y-1">
          <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-slate-400">
            Evalnium Reference Library
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Books, Syllabus &amp; Study Guides
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 max-w-xl">
            Curated Library &amp; Information Science reading list and unit-wise syllabus, directly connected to Evalnium practice papers.
          </p>
        </div>

        <div className="flex items-center gap-2 w-full lg:w-auto">
          <div className="relative flex-1 lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, author, or topic..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
            />
          </div>
          <button
            type="button"
            onClick={onBrowseAllExams}
            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer"
          >
            All Exams
          </button>
        </div>
      </header>

      {/* Primary Section Switcher + Exam Track Filter */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <nav className="flex items-center gap-1 overflow-x-auto">
          {[
            { id: 'books', label: 'Bookshelf', count: books.length },
            { id: 'syllabus', label: 'UGC NET Syllabus', count: syllabusUnits.length },
            { id: 'guides', label: 'Notes & Guides', count: notesAndGuides.length },
            { id: 'faq', label: 'FAQs', count: faqs.length },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`text-[11px] font-mono ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1 overflow-x-auto">
          {EXAM_TRACKS.map((track) => {
            const active = examTrack === track.id;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => setExamTrack(track.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-indigo-50 text-indigo-700 font-semibold'
                    : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                }`}
              >
                {track.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-[3/4] rounded-lg bg-slate-200/70 animate-pulse" />
              <div className="h-4 w-3/4 bg-slate-200/70 rounded animate-pulse" />
              <div className="h-3 w-1/2 bg-slate-200/60 rounded animate-pulse" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* ================= TAB 1: BOOKSHELF (Portrait Library Grid) ================= */}
          {activeTab === 'books' && (
            books.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-700">No books match your current filter.</p>
                <button
                  type="button"
                  onClick={() => { setSearchQuery(''); setExamTrack('all'); }}
                  className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-5 gap-y-8">
                {books.map((book, idx) => {
                  const linked = resolveLinkedQuizzes(book);
                  const cloth = CLOTH_COVERS[idx % CLOTH_COVERS.length];

                  return (
                    <article
                      key={book.id}
                      onClick={() => setDrawerResource(book)}
                      className="group cursor-pointer flex flex-col"
                    >
                      {/* Realistic Portrait Book Cover */}
                      <div className="relative aspect-[3/4] w-full rounded-r-md rounded-l-[3px] overflow-hidden shadow-sm group-hover:shadow-md group-hover:-translate-y-0.5 transition-all duration-200 border border-slate-200/80 bg-slate-100">
                        {book.imageUrl ? (
                          <img
                            src={book.imageUrl}
                            alt={book.title}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className={`w-full h-full ${cloth.bg} p-4 sm:p-5 flex flex-col justify-between relative`}>
                            {/* Book spine crease */}
                            <div className="absolute inset-y-0 left-0 w-3 bg-black/20 border-r border-white/10" />
                            <div className="pl-2.5 flex items-center justify-between gap-1">
                              <span className={`text-[9px] font-mono uppercase tracking-wider ${cloth.sub} truncate`}>
                                {book.examTag || 'LIS'}
                              </span>
                              {book.isFeatured && (
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" title="Core Read" />
                              )}
                            </div>
                            <div className={`pl-2.5 py-2 border-y ${cloth.accent}`}>
                              <h3 className={`text-sm sm:text-[15px] font-bold leading-snug line-clamp-4 ${cloth.text}`}>
                                {book.title}
                              </h3>
                            </div>
                            <p className={`pl-2.5 text-[11px] font-medium truncate ${cloth.sub}`}>
                              {book.subtitle || 'Standard Reference'}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Clean Metadata Beneath Cover */}
                      <div className="pt-3 space-y-0.5">
                        <h3 className="text-xs sm:text-sm font-bold text-slate-900 group-hover:text-indigo-700 transition-colors line-clamp-2 leading-snug">
                          {book.title}
                        </h3>
                        {book.subtitle && (
                          <p className="text-[11px] sm:text-xs text-slate-500 truncate">{book.subtitle}</p>
                        )}
                        <div className="flex items-center gap-2 pt-1 text-[11px]">
                          <span className="text-slate-400 truncate">{book.examTag}</span>
                          {linked.length > 0 && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="font-semibold text-indigo-600 shrink-0">
                                {linked.length} {linked.length === 1 ? 'Test' : 'Tests'}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          )}

          {/* ================= TAB 2: INTERACTIVE 2-COLUMN SYLLABUS EXPLORER ================= */}
          {activeTab === 'syllabus' && (
            syllabusUnits.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-700">No syllabus units matched your filter.</p>
                <button
                  type="button"
                  onClick={() => { setSearchQuery(''); setExamTrack('all'); }}
                  className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left Unit Index Rail */}
                <aside className="lg:col-span-4 bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden lg:sticky lg:top-20">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-[11px] font-mono uppercase tracking-wider font-bold text-slate-500">
                      Syllabus Units
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">{syllabusUnits.length} total</span>
                  </div>
                  <div className="max-h-[420px] lg:max-h-[600px] overflow-y-auto divide-y divide-slate-100">
                    {syllabusUnits.map((unit, idx) => {
                      const isSelected = activeUnit?.id === unit.id;
                      const count = resolveLinkedQuizzes(unit).length;
                      const num = String(idx + 1).padStart(2, '0');
                      return (
                        <button
                          key={unit.id}
                          type="button"
                          onClick={() => setSelectedUnitId(unit.id)}
                          className={`w-full px-4 py-3 text-left flex items-start gap-3 transition-colors cursor-pointer border-l-2 ${
                            isSelected
                              ? 'bg-slate-50 border-l-indigo-600'
                              : 'bg-white border-l-transparent hover:bg-slate-50/70'
                          }`}
                        >
                          <span className={`text-xs font-mono font-bold mt-0.5 shrink-0 ${isSelected ? 'text-indigo-600' : 'text-slate-400'}`}>
                            {num}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className={`text-xs sm:text-[13px] leading-snug ${isSelected ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}`}>
                              {unit.title}
                            </p>
                            {count > 0 && (
                              <span className="text-[10px] font-medium text-indigo-600 mt-0.5 inline-block">
                                {count} practice {count === 1 ? 'test' : 'tests'}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </aside>

                {/* Right Reading Pane */}
                {activeUnit && (
                  <main className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-5 sm:p-7 space-y-6">
                    <div className="space-y-2 pb-5 border-b border-slate-100">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400 uppercase tracking-wider">
                        <span>{activeUnit.examTag}</span>
                        {activeUnit.subtitle && (
                          <>
                            <span>·</span>
                            <span>{activeUnit.subtitle}</span>
                          </>
                        )}
                      </div>
                      <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-snug">
                        {activeUnit.title}
                      </h2>
                      {activeUnit.description && (
                        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed pt-1">
                          {activeUnit.description}
                        </p>
                      )}
                    </div>

                    {activeUnit.imageUrl && (
                      <img
                        src={activeUnit.imageUrl}
                        alt={activeUnit.title}
                        className="w-full max-h-60 object-cover rounded-lg border border-slate-200"
                      />
                    )}

                    {/* Topics Outline */}
                    {activeUnit.topics && activeUnit.topics.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-xs font-mono uppercase tracking-wider font-bold text-slate-400">
                          Key Topics Covered
                        </h3>
                        <ol className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
                          {activeUnit.topics.map((topic, i) => (
                            <li key={i} className="text-xs sm:text-[13px] text-slate-700 flex items-start gap-2.5 leading-relaxed">
                              <span className="text-[11px] font-mono text-slate-400 mt-0.5 shrink-0">
                                {i + 1}.
                              </span>
                              <span>{topic}</span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {/* Practice Tests Attached to This Unit */}
                    <div className="pt-5 border-t border-slate-100 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-mono uppercase tracking-wider font-bold text-slate-400">
                          Practice Tests {activeUnitQuizzes.length > 0 ? `(${activeUnitQuizzes.length})` : ''}
                        </h3>
                        {activeUnit.externalUrl && (
                          <a
                            href={activeUnit.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
                          >
                            <span>Official Syllabus</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>

                      {activeUnitQuizzes.length > 0 ? (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                          {activeUnitQuizzes.map((qz) => (
                            <div
                              key={qz.id}
                              className="px-4 py-3 bg-white hover:bg-slate-50 transition-colors flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">{qz.title}</p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  {qz.questionCount ?? qz.questions?.length ?? 0} Questions · {qz.timeLimitMinutes > 0 ? `${qz.timeLimitMinutes} mins` : 'Untimed'}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => onSelectQuiz(qz)}
                                className="px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                              >
                                <Play className="w-3 h-3 fill-white" />
                                <span>Start</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
                          <p className="text-xs text-slate-600">
                            Explore full-length and topic-wise CBT papers in the Exam Catalog.
                          </p>
                          <button
                            type="button"
                            onClick={onBrowseAllExams}
                            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <span>Open Catalog</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </main>
                )}
              </div>
            )
          )}

          {/* ================= TAB 3: NOTES & EXAM GUIDES (Clean Editorial List) ================= */}
          {activeTab === 'guides' && (
            notesAndGuides.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-700">No notes or guides match your filter.</p>
                <button
                  type="button"
                  onClick={() => { setSearchQuery(''); setExamTrack('all'); }}
                  className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-200">
                {notesAndGuides.map((item) => {
                  const linked = resolveLinkedQuizzes(item);
                  const isGuide = item.resourceType === 'guide';
                  return (
                    <article
                      key={item.id}
                      onClick={() => setDrawerResource(item)}
                      className="p-5 hover:bg-slate-50/70 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-start gap-4"
                    >
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          loading="lazy"
                          className="w-20 h-24 rounded-md object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                          {isGuide ? <GraduationCap className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400 uppercase">
                          <span>{isGuide ? 'Exam Guide' : 'Study Material'}</span>
                          <span>·</span>
                          <span>{item.examTag}</span>
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                          {item.title}
                        </h3>
                        {item.subtitle && (
                          <p className="text-xs text-slate-500 font-medium">{item.subtitle}</p>
                        )}
                        {item.description && (
                          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-3xl">
                            {item.description}
                          </p>
                        )}
                      </div>

                      <div
                        className="flex sm:flex-col items-center sm:items-end justify-start gap-2 shrink-0 pt-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {item.externalUrl && (
                          <a
                            href={item.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <span>Open</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {linked.length > 0 && (
                          <button
                            type="button"
                            onClick={() => (linked.length === 1 ? onSelectQuiz(linked[0]) : setDrawerResource(item))}
                            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap cursor-pointer"
                          >
                            {linked.length} {linked.length === 1 ? 'Mock Test' : 'Mock Tests'} →
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          )}

          {/* ================= TAB 4: FAQs (Minimal Documentation List) ================= */}
          {activeTab === 'faq' && (
            faqs.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-500">No FAQs found.</div>
            ) : (
              <div className="max-w-3xl bg-white rounded-xl border border-slate-200 divide-y divide-slate-200">
                {faqs.map((faq) => {
                  const isOpen = openFaqId === faq.id;
                  return (
                    <div key={faq.id}>
                      <button
                        type="button"
                        onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                        className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors cursor-pointer"
                      >
                        <span className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                          {faq.title}
                        </span>
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                      </button>
                      {isOpen && (
                        <div className="px-5 pb-4 text-xs sm:text-sm text-slate-600 leading-relaxed">
                          {faq.description}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}
        </>
      )}

      {/* ================= RIGHT-SIDE READING DRAWER (Book / Guide Details) ================= */}
      {drawerResource && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/40 backdrop-blur-[1px] flex justify-end"
          onClick={() => setDrawerResource(null)}
        >
          <aside
            className="w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                {drawerResource.examTag || 'LIS Reference'}
              </span>
              <button
                type="button"
                onClick={() => setDrawerResource(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                aria-label="Close details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-6">
              <div className="flex gap-4 items-start">
                {drawerResource.imageUrl && (
                  <img
                    src={drawerResource.imageUrl}
                    alt={drawerResource.title}
                    className="w-24 h-34 rounded-md object-cover border border-slate-200 shrink-0 shadow-xs"
                  />
                )}
                <div className="space-y-1.5 min-w-0">
                  <h2 className="text-lg font-extrabold text-slate-900 leading-snug">
                    {drawerResource.title}
                  </h2>
                  {drawerResource.subtitle && (
                    <p className="text-xs sm:text-sm font-medium text-slate-500">
                      {drawerResource.subtitle}
                    </p>
                  )}
                </div>
              </div>

              {drawerResource.description && (
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                  {drawerResource.description}
                </p>
              )}

              {drawerResource.topics && drawerResource.topics.length > 0 && (
                <div className="space-y-2.5 pt-4 border-t border-slate-100">
                  <h3 className="text-[11px] font-mono uppercase tracking-wider font-bold text-slate-400">
                    What It Covers
                  </h3>
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700">
                    {drawerResource.topics.map((t, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-slate-400">—</span>
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Linked Evalnium Mock Tests */}
              <div className="space-y-2.5 pt-4 border-t border-slate-100">
                <h3 className="text-[11px] font-mono uppercase tracking-wider font-bold text-slate-400">
                  {drawerLinkedQuizzes.length > 0
                    ? `Related Practice Tests (${drawerLinkedQuizzes.length})`
                    : 'Practice on Evalnium'}
                </h3>

                {drawerLinkedQuizzes.length > 0 ? (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                    {drawerLinkedQuizzes.map((qz) => (
                      <div key={qz.id} className="p-3.5 bg-white flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">{qz.title}</p>
                          <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-0.5">
                            <span className="inline-flex items-center gap-1">
                              <HelpCircle className="w-3 h-3" />
                              {qz.questionCount ?? qz.questions?.length ?? 0} Qs
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {qz.timeLimitMinutes > 0 ? `${qz.timeLimitMinutes}m` : 'Untimed'}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerResource(null);
                            onSelectQuiz(qz);
                          }}
                          className="px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                        >
                          Start
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerResource(null);
                      onBrowseAllExams();
                    }}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Browse Exam Catalog</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {drawerResource.externalUrl && (
              <div className="px-5 py-4 border-t border-slate-200 bg-slate-50">
                <a
                  href={drawerResource.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2"
                >
                  <span>Open External Resource</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
