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
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [expandedBookTopics, setExpandedBookTopics] = useState<Record<string, boolean>>({});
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

  const activeUnit = useMemo(() => {
    if (syllabusUnits.length === 0) return null;
    return syllabusUnits.find((u) => u.id === selectedUnitId) || syllabusUnits[0];
  }, [syllabusUnits, selectedUnitId]);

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
          {/* ==================== 1. SYLLABUS EXPLORER ==================== */}
          {activeTab === 'syllabus' && (
            syllabusUnits.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
                No syllabus units matched your filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Left Unit List */}
                <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden lg:sticky lg:top-20">
                  <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">Paper II Units</span>
                    <span className="text-[11px] font-mono text-slate-500">{syllabusUnits.length} Units</span>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-[380px] lg:max-h-[620px] overflow-y-auto">
                    {syllabusUnits.map((unit, idx) => {
                      const isSelected = activeUnit?.id === unit.id;
                      const testCount = resolveLinkedQuizzes(unit).length;
                      return (
                        <button
                          key={unit.id}
                          type="button"
                          onClick={() => setSelectedUnitId(unit.id)}
                          className={`w-full px-3.5 py-2.5 text-left flex items-start gap-2.5 transition-colors cursor-pointer border-l-[3px] ${
                            isSelected
                              ? 'bg-indigo-50/70 border-l-indigo-600'
                              : 'bg-white border-l-transparent hover:bg-slate-50'
                          }`}
                        >
                          <span className={`text-[11px] font-mono font-bold mt-0.5 shrink-0 ${isSelected ? 'text-indigo-700' : 'text-slate-400'}`}>
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className={`text-xs leading-snug ${isSelected ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}`}>
                              {unit.title}
                            </p>
                            {testCount > 0 && (
                              <span className="text-[10px] font-semibold text-indigo-600">
                                {testCount} linked {testCount === 1 ? 'test' : 'tests'}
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
            )
          )}

          {/* ==================== 2. BOOKS DIRECTORY (Clean OPAC / Reading List Rows) ==================== */}
          {activeTab === 'books' && (
            books.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
                No books matched your filter.
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden divide-y divide-slate-200">
                <div className="px-4 py-2.5 bg-slate-50 flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                  <span>Standard Reference Books ({books.length})</span>
                  <span className="hidden sm:inline">Actions</span>
                </div>

                {books.map((book, idx) => {
                  const linked = resolveLinkedQuizzes(book);
                  const topicsOpen = Boolean(expandedBookTopics[book.id]);

                  return (
                    <div key={book.id} className="p-4 hover:bg-slate-50/50 transition-colors">
                      <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                        {/* Show real cover ONLY if Admin uploaded one; otherwise crisp catalog index */}
                        {book.imageUrl ? (
                          <img
                            src={book.imageUrl}
                            alt={book.title}
                            loading="lazy"
                            className="w-16 h-22 sm:w-18 sm:h-24 rounded-md object-cover border border-slate-200 shrink-0 bg-slate-50"
                          />
                        ) : (
                          <div className="hidden sm:flex w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 items-center justify-center shrink-0 text-xs font-mono font-bold text-slate-500 mt-0.5">
                            {String(idx + 1).padStart(2, '0')}
                          </div>
                        )}

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm sm:text-[15px] font-bold text-slate-900">
                              {book.title}
                            </h3>
                            <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                              {book.examTag}
                            </span>
                            {book.isFeatured && (
                              <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded">
                                Essential
                              </span>
                            )}
                          </div>

                          {book.subtitle && (
                            <p className="text-xs font-semibold text-slate-500">Author / Publisher: {book.subtitle}</p>
                          )}

                          {book.description && (
                            <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed pt-0.5">
                              {book.description}
                            </p>
                          )}

                          {book.topics && book.topics.length > 0 && (
                            <div className="pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedBookTopics((p) => ({ ...p, [book.id]: !p[book.id] }))
                                }
                                className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <span>{topicsOpen ? 'Hide covered topics' : `Show ${book.topics.length} covered topics`}</span>
                                {topicsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </button>
                              {topicsOpen && (
                                <ul className="mt-1.5 pl-4 list-disc space-y-0.5 text-xs text-slate-600">
                                  {book.topics.map((t, i) => (
                                    <li key={i}>{t}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Right-Aligned Clean Actions */}
                        <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0 pt-1 sm:pt-0">
                          {linked.length === 1 ? (
                            <button
                              type="button"
                              onClick={() => onSelectQuiz(linked[0])}
                              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                            >
                              Practice Test
                            </button>
                          ) : linked.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => setQuizListModalResource(book)}
                              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                            >
                              {linked.length} Practice Tests
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={onBrowseAllExams}
                              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
                            >
                              Practice MCQs
                            </button>
                          )}

                          {book.externalUrl && (
                            <a
                              href={book.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <span>Open Book</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          )}

          {/* ==================== 3. NOTES & EXAM GUIDES ==================== */}
          {activeTab === 'guides' && (
            notesAndGuides.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
                No study notes or exam guides matched your filter.
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-200 overflow-hidden">
                {notesAndGuides.map((item) => {
                  const linked = resolveLinkedQuizzes(item);
                  const isGuide = item.resourceType === 'guide';
                  return (
                    <div key={item.id} className="p-4 sm:p-5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          {item.imageUrl ? (
                            <img
                              src={item.imageUrl}
                              alt={item.title}
                              loading="lazy"
                              className="w-16 h-20 rounded-md object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                              {isGuide ? <GraduationCap className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">
                                {item.examTag}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                {isGuide ? 'Exam Guide' : 'Study Notes / PDF'}
                              </span>
                            </div>
                            <h3 className="text-sm sm:text-base font-bold text-slate-900 mt-1">
                              {item.title}
                            </h3>
                            {item.subtitle && (
                              <p className="text-xs text-slate-500 font-medium">{item.subtitle}</p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {item.externalUrl && (
                            <a
                              href={item.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <span>Open Material</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {linked.length > 0 && (
                            <button
                              type="button"
                              onClick={() => (linked.length === 1 ? onSelectQuiz(linked[0]) : setQuizListModalResource(item))}
                              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              {linked.length === 1 ? 'Start Test' : `${linked.length} Tests`}
                            </button>
                          )}
                        </div>
                      </div>

                      {item.description && (
                        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{item.description}</p>
                      )}

                      {item.topics && item.topics.length > 0 && (
                        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pl-4 list-disc text-xs text-slate-700">
                          {item.topics.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      )}
                    </div>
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
