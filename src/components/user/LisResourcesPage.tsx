import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Search,
  ExternalLink,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileText,
  GraduationCap,
  X,
  Clock,
  HelpCircle,
  Play,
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
  const [activeTab, setActiveTab] = useState<'all' | 'book' | 'syllabus' | 'notes_guides' | 'faq'>('all');
  const [examTrack, setExamTrack] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedUnitId, setExpandedUnitId] = useState<string | null>(null);
  const [expandedUnitQuizzes, setExpandedUnitQuizzes] = useState<Record<string, boolean>>({});
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
  const [detailResource, setDetailResource] = useState<LisResource | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/resources', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (active && Array.isArray(data)) {
          const pub = data.filter((r: LisResource) => r.isPublished !== false);
          setResources(pub);
          const firstUnit = pub.find((r: LisResource) => r.resourceType === 'syllabus');
          if (firstUnit) setExpandedUnitId(firstUnit.id);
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

  const totalMatches = books.length + syllabusUnits.length + notesAndGuides.length + faqs.length;

  const showBooks = activeTab === 'all' || activeTab === 'book';
  const showSyllabus = activeTab === 'all' || activeTab === 'syllabus';
  const showNotesGuides = activeTab === 'all' || activeTab === 'notes_guides';
  const showFaqs = activeTab === 'all' || activeTab === 'faq';

  const detailLinkedQuizzes = detailResource ? resolveLinkedQuizzes(detailResource) : [];

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-6 sm:py-8 space-y-7">
      {/* Clean Editorial Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-extrabold text-slate-900 tracking-tight">
            LIS Books &amp; Syllabus
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Standard Library &amp; Information Science textbooks, UGC NET Paper-II units, and KVS/NVS study guides.
          </p>
        </div>

        <div className="flex items-center gap-2.5 w-full md:w-auto">
          <div className="relative flex-1 md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search books, authors, units..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <button
            type="button"
            onClick={onBrowseAllExams}
            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer"
          >
            Mock Tests
          </button>
        </div>
      </div>

      {/* Tabs + Exam-Track Filter Row */}
      <div className="space-y-3 -mt-3">
        <div className="flex items-center gap-5 border-b border-slate-200 overflow-x-auto">
          {[
            { id: 'all', label: 'All Resources', count: resources.length },
            { id: 'book', label: 'Books', count: resources.filter((r) => r.resourceType === 'book').length },
            { id: 'syllabus', label: 'UGC NET Syllabus', count: resources.filter((r) => r.resourceType === 'syllabus').length },
            { id: 'notes_guides', label: 'Notes & Guides', count: resources.filter((r) => r.resourceType === 'notes' || r.resourceType === 'guide').length },
            { id: 'faq', label: 'FAQs', count: resources.filter((r) => r.resourceType === 'faq').length },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`pb-3 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                  isActive
                    ? 'border-indigo-600 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-[11px] font-mono text-slate-400">{tab.count}</span>
              </button>
            );
          })}
        </div>

        {/* Exam-Track Quick Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <span className="text-[11px] font-semibold text-slate-400 mr-1 shrink-0">Exam:</span>
          {EXAM_TRACKS.map((track) => {
            const active = examTrack === track.id;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => setExamTrack(track.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer border ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {track.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : totalMatches === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 py-12 px-6 text-center">
          <p className="text-sm font-semibold text-slate-700">No resources matched your filter</p>
          <button
            type="button"
            onClick={() => { setSearchQuery(''); setExamTrack('all'); setActiveTab('all'); }}
            className="mt-2 text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
          >
            Reset all filters
          </button>
        </div>
      ) : (
        <div className="space-y-10">
          {/* SECTION 1: RECOMMENDED BOOKS */}
          {showBooks && books.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base sm:text-lg font-bold text-slate-900">Recommended LIS Textbooks</h2>
                <span className="text-xs text-slate-400">{books.length} titles</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {books.map((book) => {
                  const linked = resolveLinkedQuizzes(book);
                  return (
                    <article
                      key={book.id}
                      onClick={() => setDetailResource(book)}
                      className="bg-white rounded-xl border border-slate-200 hover:border-indigo-300 hover:shadow-xs transition-all p-4 flex gap-4 cursor-pointer"
                    >
                      {book.imageUrl ? (
                        <img
                          src={book.imageUrl}
                          alt={book.title}
                          loading="lazy"
                          className="w-20 h-28 sm:w-22 sm:h-30 rounded-md object-cover border border-slate-200 shrink-0 bg-slate-50"
                        />
                      ) : (
                        <div className="w-20 h-28 sm:w-22 sm:h-30 rounded-md bg-slate-100 border border-slate-200 border-l-4 border-l-indigo-600 shrink-0 flex flex-col justify-between p-2.5 select-none">
                          <BookOpen className="w-4 h-4 text-slate-400" />
                          <span className="text-[10px] font-bold text-slate-600 leading-tight line-clamp-3">
                            {book.title}
                          </span>
                        </div>
                      )}

                      <div className="min-w-0 flex-1 flex flex-col justify-between">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-slate-500">{book.examTag}</span>
                            {book.isFeatured && (
                              <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                Core Read
                              </span>
                            )}
                          </div>
                          <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 leading-snug">
                            {book.title}
                          </h3>
                          {book.subtitle && (
                            <p className="text-xs text-slate-500 font-medium">by {book.subtitle}</p>
                          )}
                          {book.description && (
                            <p className="text-xs text-slate-600 leading-relaxed pt-1 line-clamp-2">
                              {book.description}
                            </p>
                          )}
                        </div>

                        <div
                          className="flex flex-wrap items-center gap-3 pt-3 mt-2 border-t border-slate-100"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {linked.length === 1 ? (
                            <button
                              type="button"
                              onClick={() => onSelectQuiz(linked[0])}
                              className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>Practice Quiz</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          ) : linked.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => setDetailResource(book)}
                              className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>{linked.length} Practice Tests</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDetailResource(book)}
                              className="text-xs font-semibold text-slate-700 hover:text-indigo-700 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>View Details</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {book.externalUrl && (
                            <a
                              href={book.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 ml-auto"
                            >
                              <span>Open Link</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* SECTION 2: UGC NET SYLLABUS — Clean Numbered Accordion with Multi-Quiz Strip */}
          {showSyllabus && syllabusUnits.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-baseline justify-between">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">UGC NET / JRF Paper-II Syllabus</h2>
                  <p className="text-xs text-slate-500">Select a unit to view topics and all linked CBT practice tests.</p>
                </div>
                <span className="text-xs font-mono text-slate-400">{syllabusUnits.length} units</span>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-200 overflow-hidden">
                {syllabusUnits.map((unit, idx) => {
                  const isOpen = expandedUnitId === unit.id;
                  const linked = resolveLinkedQuizzes(unit);
                  const showAllUnitQuizzes = Boolean(expandedUnitQuizzes[unit.id]);
                  const visibleQuizzes = showAllUnitQuizzes ? linked : linked.slice(0, 3);
                  const num = String(idx + 1).padStart(2, '0');

                  return (
                    <div key={unit.id}>
                      <button
                        type="button"
                        onClick={() => setExpandedUnitId(isOpen ? null : unit.id)}
                        className="w-full px-4 sm:px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <span className="text-xs font-mono font-bold text-slate-400 shrink-0 w-6">
                            {num}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                                {unit.title}
                              </h3>
                              {linked.length > 0 && (
                                <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                  {linked.length} {linked.length === 1 ? 'Test' : 'Tests'}
                                </span>
                              )}
                            </div>
                            {!isOpen && unit.topics && unit.topics.length > 0 && (
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                {unit.topics.slice(0, 3).join(' · ')}
                              </p>
                            )}
                          </div>
                        </div>
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                      </button>

                      {isOpen && (
                        <div className="px-4 sm:px-5 pb-4 pt-1 pl-12 sm:pl-14 bg-slate-50/40 space-y-3.5">
                          {unit.imageUrl && (
                            <img
                              src={unit.imageUrl}
                              alt={unit.title}
                              loading="lazy"
                              className="max-h-44 rounded-lg border border-slate-200 object-cover"
                            />
                          )}
                          {unit.description && (
                            <p className="text-xs text-slate-600 leading-relaxed">{unit.description}</p>
                          )}
                          {unit.topics && unit.topics.length > 0 && (
                            <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700">
                              {unit.topics.map((topic, tIdx) => (
                                <li key={tIdx}>{topic}</li>
                              ))}
                            </ul>
                          )}

                          {/* Multi-Quiz Strip for this Syllabus Unit */}
                          {linked.length > 0 ? (
                            <div className="pt-2 space-y-2">
                              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                                Practice Tests for this Unit ({linked.length})
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                {visibleQuizzes.map((qz) => (
                                  <button
                                    key={qz.id}
                                    type="button"
                                    onClick={() => onSelectQuiz(qz)}
                                    className="text-left p-2.5 rounded-lg bg-white border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/30 transition-colors cursor-pointer flex items-center justify-between gap-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold text-slate-900 truncate">{qz.title}</p>
                                      <p className="text-[10px] text-slate-500 mt-0.5">
                                        {qz.questionCount ?? qz.questions?.length ?? 0} Qs · {qz.timeLimitMinutes > 0 ? `${qz.timeLimitMinutes}m` : 'Untimed'}
                                      </p>
                                    </div>
                                    <Play className="w-3.5 h-3.5 text-indigo-600 fill-indigo-600 shrink-0" />
                                  </button>
                                ))}
                              </div>
                              {linked.length > 3 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedUnitQuizzes((p) => ({ ...p, [unit.id]: !p[unit.id] }))
                                  }
                                  className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
                                >
                                  {showAllUnitQuizzes ? 'Show fewer tests' : `Show all ${linked.length} tests`}
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-4 pt-1">
                              <button
                                type="button"
                                onClick={onBrowseAllExams}
                                className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <span>Browse related mock tests</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}

                          {unit.externalUrl && (
                            <a
                              href={unit.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
                            >
                              <span>Official Reference / PDF</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* SECTION 3: NOTES & EXAM GUIDES */}
          {showNotesGuides && notesAndGuides.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base sm:text-lg font-bold text-slate-900">Study Notes &amp; Exam Guides</h2>
                <span className="text-xs text-slate-400">{notesAndGuides.length} guides</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {notesAndGuides.map((item) => {
                  const linked = resolveLinkedQuizzes(item);
                  const isGuide = item.resourceType === 'guide';
                  return (
                    <article
                      key={item.id}
                      onClick={() => setDetailResource(item)}
                      className="bg-white rounded-xl border border-slate-200 hover:border-indigo-300 hover:shadow-xs transition-all p-4 sm:p-5 flex flex-col justify-between gap-4 cursor-pointer"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start gap-3">
                          {item.imageUrl ? (
                            <img
                              src={item.imageUrl}
                              alt={item.title}
                              loading="lazy"
                              className="w-16 h-20 rounded-md object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                              {isGuide ? <GraduationCap className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                            </div>
                          )}
                          <div className="min-w-0">
                            <span className="text-[11px] font-medium text-slate-500">{item.examTag}</span>
                            <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 leading-snug mt-0.5">
                              {item.title}
                            </h3>
                            {item.subtitle && (
                              <p className="text-xs text-slate-500 mt-0.5">{item.subtitle}</p>
                            )}
                          </div>
                        </div>

                        {item.description && (
                          <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{item.description}</p>
                        )}
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100"
                        onClick={(e) => e.stopPropagation()}
                      >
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
                        {linked.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => (linked.length === 1 ? onSelectQuiz(linked[0]) : setDetailResource(item))}
                            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>{linked.length === 1 ? 'Practice Test' : `${linked.length} Practice Tests`}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDetailResource(item)}
                            className="text-xs font-semibold text-slate-700 hover:text-indigo-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>View Details</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* SECTION 4: FAQs */}
          {showFaqs && faqs.length > 0 && (
            <section className="space-y-3 pt-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Common Questions</h2>
              <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-200">
                {faqs.map((faq) => {
                  const isOpen = openFaqId === faq.id;
                  return (
                    <div key={faq.id}>
                      <button
                        type="button"
                        onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                        className="w-full px-4 sm:px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors cursor-pointer"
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
            </section>
          )}
        </div>
      )}

      {/* Book / Resource Detail Modal */}
      {detailResource && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
          onClick={() => setDetailResource(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                {detailResource.examTag || 'LIS Resource'}
              </span>
              <button
                type="button"
                onClick={() => setDetailResource(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              <div className="flex flex-col sm:flex-row gap-4">
                {detailResource.imageUrl ? (
                  <img
                    src={detailResource.imageUrl}
                    alt={detailResource.title}
                    className="w-28 h-38 sm:w-32 sm:h-44 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-50"
                  />
                ) : (
                  <div className="w-24 h-32 rounded-lg bg-slate-100 border border-slate-200 border-l-4 border-l-indigo-600 shrink-0 flex flex-col justify-between p-3">
                    <BookOpen className="w-5 h-5 text-slate-400" />
                    <span className="text-[11px] font-bold text-slate-600 line-clamp-3">{detailResource.title}</span>
                  </div>
                )}

                <div className="space-y-2 min-w-0">
                  <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-snug">
                    {detailResource.title}
                  </h2>
                  {detailResource.subtitle && (
                    <p className="text-xs sm:text-sm font-semibold text-indigo-700">{detailResource.subtitle}</p>
                  )}
                  {detailResource.description && (
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                      {detailResource.description}
                    </p>
                  )}
                </div>
              </div>

              {detailResource.topics && detailResource.topics.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                    Key Topics &amp; Coverage
                  </h3>
                  <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-slate-700">
                    {detailResource.topics.map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* All Linked Practice Tests */}
              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                  {detailLinkedQuizzes.length > 0
                    ? `Linked Evalnium Mock Tests (${detailLinkedQuizzes.length})`
                    : 'Practice on Evalnium'}
                </h3>

                {detailLinkedQuizzes.length > 0 ? (
                  <div className="space-y-2">
                    {detailLinkedQuizzes.map((qz) => (
                      <div
                        key={qz.id}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">{qz.title}</p>
                          <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-0.5">
                            <span className="inline-flex items-center gap-1">
                              <HelpCircle className="w-3 h-3" />
                              {qz.questionCount ?? qz.questions?.length ?? 0} MCQs
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {qz.timeLimitMinutes > 0 ? `${qz.timeLimitMinutes} Mins` : 'Untimed'}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDetailResource(null);
                            onSelectQuiz(qz);
                          }}
                          className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                        >
                          Start Test
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setDetailResource(null);
                      onBrowseAllExams();
                    }}
                    className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Browse All LIS Mock Tests</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
              {detailResource.externalUrl ? (
                <a
                  href={detailResource.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <span>Open External Resource</span>
                  <ExternalLink className="w-3.5 h-3.5 text-indigo-600" />
                </a>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setDetailResource(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
