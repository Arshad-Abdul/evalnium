import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  FileText,
  GraduationCap,
  HelpCircle,
  Search,
  ExternalLink,
  Play,
  Star,
  ChevronDown,
  ChevronUp,
  Layers,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import type { Quiz } from '../../types/quiz';
import type { LisResource, LisResourceType } from '../../types/resource';

interface LisResourcesPageProps {
  quizzes: Quiz[];
  onSelectQuiz: (quiz: Quiz) => void;
  onBrowseAllExams: () => void;
}

const TYPE_META: Record<LisResourceType, { label: string; color: string; bg: string; border: string; icon: React.FC<{ className?: string }> }> = {
  book: { label: 'Book', color: 'text-indigo-700', bg: 'bg-indigo-50', border: 'border-indigo-200', icon: BookOpen },
  syllabus: { label: 'Syllabus Unit', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', icon: Layers },
  notes: { label: 'Notes & PDF', color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200', icon: FileText },
  guide: { label: 'Exam Guide', color: 'text-violet-700', bg: 'bg-violet-50', border: 'border-violet-200', icon: GraduationCap },
  faq: { label: 'FAQ', color: 'text-sky-700', bg: 'bg-sky-50', border: 'border-sky-200', icon: HelpCircle },
};

export const LisResourcesPage: React.FC<LisResourcesPageProps> = ({
  quizzes,
  onSelectQuiz,
  onBrowseAllExams,
}) => {
  const [resources, setResources] = useState<LisResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'all' | 'syllabus' | 'book' | 'notes_guides' | 'faq'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/resources', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (active && Array.isArray(data)) {
          setResources(data.filter((r: LisResource) => r.isPublished !== false));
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

  const resolveLinkedQuiz = (res: LisResource): Quiz | null => {
    if (res.linkedQuizId) {
      const exact = publishedQuizzes.find((q) => q.id === res.linkedQuizId || q.slug === res.linkedQuizId);
      if (exact) return exact;
    }
    return null;
  };

  const counts = useMemo(() => {
    const syllabus = resources.filter((r) => r.resourceType === 'syllabus').length;
    const book = resources.filter((r) => r.resourceType === 'book').length;
    const notesGuides = resources.filter((r) => r.resourceType === 'notes' || r.resourceType === 'guide').length;
    const faq = resources.filter((r) => r.resourceType === 'faq').length;
    return { all: resources.length, syllabus, book, notesGuides, faq };
  }, [resources]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return resources.filter((item) => {
      if (activeTab === 'syllabus' && item.resourceType !== 'syllabus') return false;
      if (activeTab === 'book' && item.resourceType !== 'book') return false;
      if (activeTab === 'notes_guides' && item.resourceType !== 'notes' && item.resourceType !== 'guide') return false;
      if (activeTab === 'faq' && item.resourceType !== 'faq') return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.subtitle || '').toLowerCase().includes(q) ||
        (item.examTag || '').toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q) ||
        (item.topics || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [resources, activeTab, searchQuery]);

  const regularItems = useMemo(() => filtered.filter((r) => r.resourceType !== 'faq'), [filtered]);
  const faqItems = useMemo(() => filtered.filter((r) => r.resourceType === 'faq'), [filtered]);

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-6 sm:py-8 space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-indigo-950 via-indigo-900 to-slate-900 text-white p-5 sm:p-7 shadow-sm border border-indigo-800/40">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-indigo-100">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>Library &amp; Information Science Preparation Hub</span>
            </div>
            <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold tracking-tight">
              LIS Books, UGC NET Syllabus &amp; Study Guides
            </h1>
            <p className="text-xs sm:text-sm text-indigo-100/90 leading-relaxed">
              Curated UGC NET/JRF Paper-II syllabus (Units 1–10), KVS &amp; NVS Librarian guides, recommended standard LIS textbooks, and free IGNOU notes — directly linked with Evalnium CBT mock tests.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBrowseAllExams}
              className="px-4 py-2.5 rounded-xl bg-white text-indigo-950 hover:bg-indigo-50 font-bold text-xs sm:text-sm flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-indigo-700 text-indigo-700" />
              <span>Practice CBT Mock Tests</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filter Tabs + Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { id: 'all', label: `All (${counts.all})` },
            { id: 'syllabus', label: `UGC NET Syllabus (${counts.syllabus})` },
            { id: 'book', label: `Books (${counts.book})` },
            { id: 'notes_guides', label: `Notes & Guides (${counts.notesGuides})` },
            { id: 'faq', label: `FAQs (${counts.faq})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer border ${
                activeTab === tab.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search books, authors, UGC NET units..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Loading State */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-44 rounded-2xl bg-white border border-slate-200 animate-pulse p-5" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-700">No matching resources found</p>
          <p className="text-xs text-slate-500">Try clearing the search filter or switching tabs.</p>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Books, Syllabus Units, Notes & Guides Grid */}
          {regularItems.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {regularItems.map((item) => {
                const meta = TYPE_META[item.resourceType] || TYPE_META.book;
                const IconComp = meta.icon;
                const linkedQuiz = resolveLinkedQuiz(item);

                return (
                  <article
                    key={item.id}
                    className="bg-white rounded-2xl border border-slate-200/90 hover:border-indigo-300 shadow-2xs hover:shadow-sm transition-all p-4 sm:p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start gap-4">
                      {/* Optional Cover Image */}
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          loading="lazy"
                          className="w-20 h-28 sm:w-24 sm:h-32 rounded-xl object-cover border border-slate-200 shrink-0 bg-slate-50 shadow-2xs"
                        />
                      ) : (
                        <div className={`w-11 h-11 rounded-xl ${meta.bg} ${meta.border} border flex items-center justify-center shrink-0`}>
                          <IconComp className={`w-5 h-5 ${meta.color}`} />
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide border ${meta.bg} ${meta.color} ${meta.border}`}>
                            {meta.label}
                          </span>
                          {item.examTag && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                              {item.examTag}
                            </span>
                          )}
                          {item.isFeatured && (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                              <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                              Recommended
                            </span>
                          )}
                        </div>

                        <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                          {item.title}
                        </h2>

                        {item.subtitle && (
                          <p className="text-xs font-semibold text-indigo-700">{item.subtitle}</p>
                        )}

                        {item.description && (
                          <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
                        )}
                      </div>
                    </div>

                    {/* Key Topics / Highlights */}
                    {item.topics && item.topics.length > 0 && (
                      <ul className="space-y-1 bg-slate-50/80 rounded-xl p-3 border border-slate-100">
                        {item.topics.map((topic, idx) => (
                          <li key={idx} className="text-[11px] sm:text-xs text-slate-700 flex items-start gap-2">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{topic}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      {linkedQuiz ? (
                        <button
                          type="button"
                          onClick={() => onSelectQuiz(linkedQuiz)}
                          className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-white" />
                          <span>Practice: {linkedQuiz.title.slice(0, 34)}{linkedQuiz.title.length > 34 ? '...' : ''}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onBrowseAllExams}
                          className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-white" />
                          <span>Practice LIS Mock Tests</span>
                        </button>
                      )}

                      {item.externalUrl && (
                        <a
                          href={item.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold text-xs flex items-center gap-1.5 transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-indigo-600" />
                          <span>Open Resource</span>
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* FAQ Section */}
          {faqItems.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <HelpCircle className="w-5 h-5 text-indigo-600" />
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                  Frequently Asked Questions (LIS Exams &amp; Books)
                </h2>
              </div>
              <div className="space-y-2.5">
                {faqItems.map((faq) => {
                  const isOpen = openFaqId === faq.id;
                  return (
                    <div
                      key={faq.id}
                      className="bg-white rounded-xl border border-slate-200 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                        className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <span className="text-xs sm:text-sm font-bold text-slate-900">{faq.title}</span>
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                        )}
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-4 pt-1 text-xs sm:text-sm text-slate-600 leading-relaxed border-t border-slate-100">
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
    </div>
  );
};
