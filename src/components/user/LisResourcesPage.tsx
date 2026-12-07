import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Clock,
  HelpCircle,
  Play,
  FileText,
  GraduationCap,
  BookOpen,
  Layers,
  ArrowRight,
  X,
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

export const LisResourcesPage: React.FC<LisResourcesPageProps> = ({
  quizzes,
  onSelectQuiz,
  onBrowseAllExams,
}) => {
  const [resources, setResources] = useState<LisResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'syllabus' | 'books' | 'guides' | 'faq'>('syllabus');
  const [examTrack, setExamTrack] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSyllabusGroup, setSelectedSyllabusGroup] = useState<string>('');
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
  const [quizListModalResource, setQuizListModalResource] = useState<LisResource | null>(null);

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
    const ids =
      Array.isArray(res.linkedQuizIds) && res.linkedQuizIds.length > 0
        ? res.linkedQuizIds
        : res.linkedQuizId
          ? [res.linkedQuizId]
          : [];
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

  const syllabusUnits = useMemo(
    () => resources.filter((r) => r.resourceType === 'syllabus' && matchesFilters(r)),
    [resources, searchQuery, examTrack]
  );
  const books = useMemo(
    () => resources.filter((r) => r.resourceType === 'book' && matchesFilters(r)),
    [resources, searchQuery, examTrack]
  );
  const notesAndGuides = useMemo(
    () => resources.filter((r) => (r.resourceType === 'notes' || r.resourceType === 'guide') && matchesFilters(r)),
    [resources, searchQuery, examTrack]
  );
  const faqs = useMemo(
    () => resources.filter((r) => r.resourceType === 'faq' && matchesFilters(r)),
    [resources, searchQuery, examTrack]
  );

  const syllabusGroups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const u of syllabusUnits) {
      const grp = (u.subtitle || u.examTag || 'General Syllabus').trim();
      counts.set(grp, (counts.get(grp) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [syllabusUnits]);

  // Always select a specific Paper/Exam group so Paper I, Paper II, KVS, etc. NEVER mix together
  const activeSyllabusGroup = useMemo(() => {
    if (syllabusGroups.length === 0) return '';
    if (selectedSyllabusGroup && syllabusGroups.some((g) => g.name === selectedSyllabusGroup)) {
      return selectedSyllabusGroup;
    }
    return syllabusGroups[0].name;
  }, [syllabusGroups, selectedSyllabusGroup]);

  const visibleSyllabusUnits = useMemo(() => {
    if (!activeSyllabusGroup) return syllabusUnits;
    return syllabusUnits.filter(
      (u) => (u.subtitle || u.examTag || 'General Syllabus').trim() === activeSyllabusGroup
    );
  }, [syllabusUnits, activeSyllabusGroup]);

  const activeUnit = useMemo(() => {
    if (visibleSyllabusUnits.length === 0) return null;
    return visibleSyllabusUnits.find((u) => u.id === selectedUnitId) || visibleSyllabusUnits[0];
  }, [visibleSyllabusUnits, selectedUnitId]);

  const activeUnitQuizzes = activeUnit ? resolveLinkedQuizzes(activeUnit) : [];
  const modalQuizzes = quizListModalResource ? resolveLinkedQuizzes(quizListModalResource) : [];

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-5 sm:py-6 space-y-5">
      {/* Compact Header — exact same weight & rhythm as Examination Catalog */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            LIS Syllabus, Books &amp; Study Material
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            UGC NET Paper-II (Code 59), KVS/NVS Librarian syllabus, standard textbooks, and linked CBT mock tests.
          </p>
        </div>
        <button
          type="button"
          onClick={onBrowseAllExams}
          className="self-start sm:self-auto px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
        >
          <Play className="w-3.5 h-3.5 fill-white" />
          <span>Go to Exam Catalog</span>
        </button>
      </div>

      {/* Unified Toolbar Card — matches TopicCatalog filter bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-3 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search syllabus units, book titles, authors..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* Primary Section Tabs */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg overflow-x-auto">
            {[
              { id: 'syllabus', label: 'Syllabus', count: syllabusUnits.length, icon: Layers },
              { id: 'books', label: 'Books', count: books.length, icon: BookOpen },
              { id: 'guides', label: 'Notes & Guides', count: notesAndGuides.length, icon: FileText },
              { id: 'faq', label: 'FAQs', count: faqs.length, icon: HelpCircle },
            ].map((tab) => {
              const active = activeTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                  <span>{tab.label}</span>
                  <span className="text-[10px] font-mono text-slate-400">{tab.count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Secondary Exam Filter Strip */}
        <div className="flex items-center gap-1.5 pt-2.5 border-t border-slate-100 overflow-x-auto">
          <span className="text-[11px] font-semibold text-slate-400 mr-1 shrink-0">Filter by exam:</span>
          {EXAM_TRACKS.map((track) => {
            const active = examTrack === track.id;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => setExamTrack(track.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                {track.label}
              </button>
            );
          })}
          {(searchQuery || examTrack !== 'all') && (
            <button
              type="button"
              onClick={() => { setSearchQuery(''); setExamTrack('all'); }}
              className="ml-auto text-[11px] font-semibold text-indigo-600 hover:underline whitespace-nowrap cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-xs text-slate-500">
          Loading LIS syllabus and study catalog...
        </div>
      ) : (
        <>
          {/* ==================== 1. SYLLABUS EXPLORER (Strictly Separated by Paper / Exam Group) ==================== */}
          {activeTab === 'syllabus' && (
            syllabusUnits.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
                No syllabus units matched your filter.
              </div>
            ) : (
              <div className="space-y-5">
                {/* Separate Paper / Exam Selector (Paper I, Paper II, KVS, etc. stay strictly separated) */}
                {syllabusGroups.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {syllabusGroups.map((g) => {
                      const isActiveGroup = activeSyllabusGroup === g.name;
                      return (
                        <button
                          key={g.name}
                          type="button"
                          onClick={() => {
                            setSelectedSyllabusGroup(g.name);
                            setSelectedUnitId(null);
                          }}
                          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-colors cursor-pointer flex items-center gap-2 ${
                            isActiveGroup
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <span>{g.name}</span>
                          <span className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${isActiveGroup ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}`}>
                            {g.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Left Unit List */}
                  <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden lg:sticky lg:top-20">
                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 truncate">
                        {activeSyllabusGroup || 'Syllabus Units'}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 shrink-0">
                        {visibleSyllabusUnits.length} {visibleSyllabusUnits.length === 1 ? 'Unit' : 'Units'}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-[380px] lg:max-h-[620px] overflow-y-auto">
                      {visibleSyllabusUnits.map((unit, idx) => {
                        const isSelected = activeUnit?.id === unit.id;
                        const testCount = resolveLinkedQuizzes(unit).length;
                        return (
                          <button
                            key={unit.id}
                            type="button"
                            onClick={() => setSelectedUnitId(unit.id)}
                            className={`w-full px-4 py-3 text-left flex items-start gap-3 transition-colors cursor-pointer border-l-[3px] ${
                              isSelected
                                ? 'bg-indigo-50/70 border-l-indigo-600'
                                : 'bg-white border-l-transparent hover:bg-slate-50'
                            }`}
                          >
                            <span className={`text-xs font-mono font-bold mt-0.5 shrink-0 ${isSelected ? 'text-indigo-700' : 'text-slate-400'}`}>
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className={`text-[13px] leading-snug ${isSelected ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}`}>
                                {unit.title}
                              </p>
                              {testCount > 0 && (
                                <span className="text-[11px] font-semibold text-indigo-600 mt-0.5 inline-block">
                                  {testCount} {testCount === 1 ? 'test' : 'tests'} linked
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                {/* Right Study Sheet */}
                {activeUnit && (
                  <div className="lg:col-span-8 space-y-4">
                    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                      <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/50">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded">
                            {activeUnit.examTag}
                          </span>
                          {activeUnit.externalUrl && (
                            <a
                              href={activeUnit.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-semibold text-slate-600 hover:text-indigo-700 inline-flex items-center gap-1"
                            >
                              <span>Official PDF</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        <h2 className="text-base sm:text-lg font-bold text-slate-900 mt-2">
                          {activeUnit.title}
                        </h2>
                        {activeUnit.description && (
                          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed mt-1">
                            {activeUnit.description}
                          </p>
                        )}
                      </div>

                      <div className="p-5 space-y-5">
                        {activeUnit.imageUrl && (
                          <img
                            src={activeUnit.imageUrl}
                            alt={activeUnit.title}
                            className="w-full max-h-56 object-cover rounded-lg border border-slate-200"
                          />
                        )}

                        {activeUnit.topics && activeUnit.topics.length > 0 && (
                          <div>
                            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-2.5">
                              Detailed Syllabus Topics
                            </h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {activeUnit.topics.map((topic, i) => (
                                <div
                                  key={i}
                                  className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/70 text-xs text-slate-700 flex items-start gap-2"
                                >
                                  <span className="font-mono text-[11px] text-slate-400 shrink-0">{i + 1}.</span>
                                  <span>{topic}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Linked Mock Tests Table */}
                        <div className="pt-3 border-t border-slate-100">
                          <div className="flex items-center justify-between mb-2.5">
                            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                              Practice Mock Tests {activeUnitQuizzes.length > 0 ? `(${activeUnitQuizzes.length})` : ''}
                            </h3>
                          </div>

                          {activeUnitQuizzes.length > 0 ? (
                            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden">
                              {activeUnitQuizzes.map((qz) => (
                                <div
                                  key={qz.id}
                                  className="px-3.5 py-2.5 bg-white hover:bg-slate-50 flex items-center justify-between gap-3"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">{qz.title}</p>
                                    <p className="text-[11px] text-slate-500">
                                      {qz.questionCount ?? qz.questions?.length ?? 0} MCQs · {qz.timeLimitMinutes > 0 ? `${qz.timeLimitMinutes} min` : 'Untimed'}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => onSelectQuiz(qz)}
                                    className="px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                                  >
                                    Start Test
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="px-3.5 py-3 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3">
                              <span className="text-xs text-slate-600">
                                Practice topic-wise &amp; PYQ papers from the Exam Catalog.
                              </span>
                              <button
                                type="button"
                                onClick={onBrowseAllExams}
                                className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                              >
                                <span>Browse Exams</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                </div>
              </div>
            )
          )}

          {/* ==================== 2. BOOKS — Spacious, Easy-to-Read Editorial Cards (Zero Congestion) ==================== */}
          {activeTab === 'books' && (
            books.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
                No books matched your filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {books.map((book) => {
                  const linked = resolveLinkedQuizzes(book);

                  return (
                    <article
                      key={book.id}
                      className="bg-white rounded-2xl border border-slate-200/90 hover:border-slate-300 shadow-2xs transition-colors flex flex-col justify-between"
                    >
                      <div className="p-6 space-y-5 flex-1">
                        {/* Top Section: Optional Cover + Clean Title/Author Hierarchy */}
                        <div className="flex items-start gap-5">
                          {book.imageUrl && (
                            <img
                              src={book.imageUrl}
                              alt={book.title}
                              loading="lazy"
                              className="w-24 h-32 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-50"
                            />
                          )}

                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-indigo-700">{book.examTag}</span>
                              {book.isFeatured && (
                                <>
                                  <span className="text-slate-300">•</span>
                                  <span className="font-semibold text-amber-700">Recommended</span>
                                </>
                              )}
                            </div>

                            <h3 className="text-lg font-bold text-slate-900 leading-snug">
                              {book.title}
                            </h3>

                            {book.subtitle && (
                              <p className="text-sm text-slate-500 font-medium">
                                {book.subtitle}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Readable Description */}
                        {book.description && (
                          <p className="text-sm text-slate-600 leading-[1.7]">
                            {book.description}
                          </p>
                        )}

                        {/* Clean, Uncluttered Key Topics List */}
                        {book.topics && book.topics.length > 0 && (
                          <div className="pt-4 border-t border-slate-100 space-y-2">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                              Key Coverage
                            </p>
                            <ul className="space-y-1.5 text-[13px] text-slate-700 leading-relaxed">
                              {book.topics.map((topic, i) => (
                                <li key={i} className="flex items-start gap-2.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 mt-2 shrink-0" />
                                  <span>{topic}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>

                      {/* Calm, Spacious Footer */}
                      <div className="px-6 py-4 bg-slate-50/60 border-t border-slate-100 rounded-b-2xl flex flex-wrap items-center justify-between gap-3">
                        {linked.length === 1 ? (
                          <button
                            type="button"
                            onClick={() => onSelectQuiz(linked[0])}
                            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 fill-white" />
                            <span>Practice Test</span>
                          </button>
                        ) : linked.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => setQuizListModalResource(book)}
                            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 fill-white" />
                            <span>{linked.length} Practice Tests</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onBrowseAllExams}
                            className="text-xs sm:text-sm font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <span>Browse Related Mock Tests</span>
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        )}

                        {book.externalUrl && (
                          <a
                            href={book.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
                          >
                            <span>Open Book</span>
                            <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          )}

          {/* ==================== 3. NOTES & EXAM GUIDES — Spacious Readable Articles ==================== */}
          {activeTab === 'guides' && (
            notesAndGuides.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
                No study notes or exam guides matched your filter.
              </div>
            ) : (
              <div className="space-y-5 max-w-4xl">
                {notesAndGuides.map((item) => {
                  const linked = resolveLinkedQuizzes(item);
                  const isGuide = item.resourceType === 'guide';
                  return (
                    <article
                      key={item.id}
                      className="bg-white rounded-2xl border border-slate-200/90 p-6 sm:p-7 space-y-5 shadow-2xs"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start gap-5">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.title}
                            loading="lazy"
                            className="w-24 h-28 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                            {isGuide ? <GraduationCap className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
                          </div>
                        )}

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-indigo-700">{item.examTag}</span>
                            <span className="text-slate-300">•</span>
                            <span className="text-slate-500">{isGuide ? 'Exam Guide' : 'Study Notes & PDF'}</span>
                          </div>
                          <h3 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug">
                            {item.title}
                          </h3>
                          {item.subtitle && (
                            <p className="text-sm text-slate-500 font-medium">{item.subtitle}</p>
                          )}
                        </div>
                      </div>

                      {item.description && (
                        <p className="text-sm text-slate-600 leading-[1.75]">
                          {item.description}
                        </p>
                      )}

                      {item.topics && item.topics.length > 0 && (
                        <div className="pt-4 border-t border-slate-100 space-y-2.5">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                            Topics Included
                          </p>
                          <ul className="space-y-2 text-sm text-slate-700 leading-relaxed">
                            {item.topics.map((t, i) => (
                              <li key={i} className="flex items-start gap-2.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 mt-2 shrink-0" />
                                <span>{t}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-3">
                        {item.externalUrl && (
                          <a
                            href={item.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
                          >
                            <span>Open Material</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {linked.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => (linked.length === 1 ? onSelectQuiz(linked[0]) : setQuizListModalResource(item))}
                            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 fill-white" />
                            <span>{linked.length === 1 ? 'Start Practice Test' : `${linked.length} Practice Tests`}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onBrowseAllExams}
                            className="text-xs sm:text-sm font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <span>Browse Mock Tests</span>
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          )}

          {/* ==================== 4. FAQs ==================== */}
          {activeTab === 'faq' && (
            faqs.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
                No FAQs matched your filter.
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-200 overflow-hidden">
                {faqs.map((faq) => {
                  const isOpen = openFaqId === faq.id;
                  return (
                    <div key={faq.id}>
                      <button
                        type="button"
                        onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                        className="w-full px-4 sm:px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <span className="text-xs sm:text-sm font-semibold text-slate-900">{faq.title}</span>
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                      </button>
                      {isOpen && (
                        <div className="px-4 sm:px-5 pb-4 text-xs sm:text-sm text-slate-600 leading-relaxed">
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

      {/* Multi-Quiz Picker Modal (when a Book/Guide has 2+ linked quizzes) */}
      {quizListModalResource && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setQuizListModalResource(null)}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-slate-400 uppercase">Linked Practice Tests</p>
                <h3 className="text-sm font-bold text-slate-900 truncate">{quizListModalResource.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setQuizListModalResource(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {modalQuizzes.map((qz) => (
                <div key={qz.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">{qz.title}</p>
                    <p className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                      <span>{qz.questionCount ?? qz.questions?.length ?? 0} MCQs</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {qz.timeLimitMinutes > 0 ? `${qz.timeLimitMinutes}m` : 'Untimed'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuizListModalResource(null);
                      onSelectQuiz(qz);
                    }}
                    className="px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    Start
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
