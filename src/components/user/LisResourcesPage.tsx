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
  CheckCircle2,
  Circle,
  RotateCw,
  Shuffle,
  ChevronLeft,
  ChevronRight,
  BookmarkCheck,
  Zap,
  RotateCcw,
} from 'lucide-react';
import type { Quiz } from '../../types/quiz';
import type { LisResource } from '../../types/resource';

interface LisResourcesPageProps {
  quizzes: Quiz[];
  onSelectQuiz: (quiz: Quiz) => void;
  onBrowseAllExams: () => void;
}

interface FlashcardItem {
  id: string;
  tag: string;
  question: string;
  answer: string;
  hint?: string;
}

const LIS_FLASHCARDS: FlashcardItem[] = [
  { id: 'fc1', tag: 'Unit II · Five Laws', question: 'When were the Five Laws of Library Science formulated and first published?', answer: 'Formulated in 1928 at Meenakshi College, Annamalainagar; first published in book form in 1931 by S.R. Ranganathan.', hint: 'Madras Library Association' },
  { id: 'fc2', tag: 'Unit V · Classification', question: 'What does PMEST stand for in Colon Classification?', answer: 'Personality ( , ), Matter ( ; ), Energy ( : ), Space ( . ), Time ( \' ) — the five Fundamental Categories arranged in decreasing concreteness.', hint: '5 Fundamental Categories' },
  { id: 'fc3', tag: 'Unit V · MARC 21', question: 'What is MARC 21 Tag 245 used for?', answer: 'Title Statement (Title proper, remainder of title, and statement of responsibility). Tag 100 = Main Entry Personal Name, Tag 260/264 = Publication, Tag 650 = Subject.', hint: '2XX = Title & Edition block' },
  { id: 'fc4', tag: 'Unit IX · Bibliometrics', question: 'Match the 3 Classical Bibliometric Laws: Lotka, Bradford, and Zipf.', answer: 'Lotka’s Law (1926) = Author productivity; Bradford’s Law (1934) = Scattering of articles across journals; Zipf’s Law (1935) = Word frequency in text.', hint: 'Productivity · Scattering · Word Frequency' },
  { id: 'fc5', tag: 'Unit V · DDC', question: 'When was the 1st edition and 23rd edition of DDC published?', answer: '1st Edition: 1876 (Melvil Dewey, 44 pages); 23rd Edition: 2011 (4 volumes, edited by Joan S. Mitchell, published by OCLC).', hint: '1876 → 2011' },
  { id: 'fc6', tag: 'Unit IV · Consortia', question: 'When and where was INFLIBNET Centre established?', answer: 'Established in March 1991 as a project under IUCAA; became an independent Inter-University Centre of UGC in May 1996. Headquartered at Gandhinagar, Gujarat.', hint: 'Shodhganga · e-ShodhSindhu · SOUL' },
  { id: 'fc7', tag: 'Unit II · Legislation', question: 'Which was the first Indian state to enact a Public Library Act?', answer: 'Madras (Tamil Nadu) Public Libraries Act, 1948 — drafted with major contribution from S.R. Ranganathan.', hint: 'Followed by Andhra Pradesh (1960), Karnataka (1965)' },
  { id: 'fc8', tag: 'Unit VIII · Protocols', question: 'What is the difference between Z39.50 and OAI-PMH?', answer: 'Z39.50 (ISO 23950) is a client-server protocol for searching & retrieving bibliographic records; OAI-PMH harvests metadata (Dublin Core) from institutional repositories like DSpace.', hint: 'Search/Retrieve vs Metadata Harvesting' },
  { id: 'fc9', tag: 'Unit VI · Budgeting', question: 'Who introduced Zero-Based Budgeting (ZBB) and what is its core rule?', answer: 'Introduced by Peter Pyhrr (1970). Every budget cycle starts from a "zero base" — every library activity/expense must be justified afresh rather than copying last year’s budget.', hint: 'Starts from zero every year' },
  { id: 'fc10', tag: 'Unit VIII · ILS & DL', question: 'Name the programming languages / origins of Koha, DSpace, and Greenstone.', answer: 'Koha (1999, Katipo Communications NZ, Perl); DSpace (2002, MIT & HP Labs, Java); Greenstone (Univ. of Waikato NZ, C++/Perl).', hint: 'Open-Source Library Software' },
  { id: 'fc11', tag: 'Unit V · Cataloguing', question: 'What are the 4 Group-1 entities of FRBR (WEMI)?', answer: 'Work, Expression, Manifestation, and Item — published by IFLA in 1998 as the conceptual foundation for RDA (Resource Description and Access, 2010).', hint: 'W-E-M-I' },
  { id: 'fc12', tag: 'Unit X · National Library', question: 'When was the National Library of India (Kolkata) opened to the public?', answer: 'Opened on 1 February 1953 at Belvedere Estate, Alipore, Kolkata by Maulana Abul Kalam Azad (descended from Calcutta Public Library 1836 & Imperial Library 1891).', hint: 'Delivery of Books Act 1954' },
];

const EXAM_TRACKS = [
  { id: 'all', label: 'All Exams' },
  { id: 'ugc net', label: 'UGC NET' },
  { id: 'kvs', label: 'KVS / NVS' },
  { id: 'blis', label: 'BLIS / MLIS' },
  { id: 'set', label: 'State SET' },
];

const STORAGE_TOPICS_KEY = 'evalnium_syllabus_checked_v1';
const STORAGE_BOOKS_KEY = 'evalnium_book_status_v1';
const STORAGE_FC_KEY = 'evalnium_flashcards_known_v1';

type BookStatus = 'none' | 'reading' | 'done';

export const LisResourcesPage: React.FC<LisResourcesPageProps> = ({
  quizzes,
  onSelectQuiz,
  onBrowseAllExams,
}) => {
  const [resources, setResources] = useState<LisResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'syllabus' | 'flashcards' | 'books' | 'guides' | 'faq'>('syllabus');
  const [examTrack, setExamTrack] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [expandedBookTopics, setExpandedBookTopics] = useState<Record<string, boolean>>({});
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
  const [quizListModalResource, setQuizListModalResource] = useState<LisResource | null>(null);

  // Interactive Study Progress (persisted in localStorage)
  const [checkedTopics, setCheckedTopics] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_TOPICS_KEY) || '{}');
    } catch {
      return {};
    }
  });
  const [bookStatus, setBookStatus] = useState<Record<string, BookStatus>>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_BOOKS_KEY) || '{}');
    } catch {
      return {};
    }
  });

  // Flashcards State
  const [deck, setDeck] = useState<FlashcardItem[]>(LIS_FLASHCARDS);
  const [cardIdx, setCardIdx] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [knownCards, setKnownCards] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_FC_KEY) || '{}');
    } catch {
      return {};
    }
  });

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

  const toggleTopicChecked = (unitId: string, topicIdx: number) => {
    const key = `${unitId}__${topicIdx}`;
    setCheckedTopics((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem(STORAGE_TOPICS_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const toggleEntireUnit = (unit: LisResource) => {
    const total = unit.topics?.length || 0;
    if (total === 0) return;
    const allDone = unit.topics.every((_, i) => Boolean(checkedTopics[`${unit.id}__${i}`]));
    setCheckedTopics((prev) => {
      const next = { ...prev };
      unit.topics.forEach((_, i) => {
        next[`${unit.id}__${i}`] = !allDone;
      });
      try { localStorage.setItem(STORAGE_TOPICS_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const cycleBookStatus = (bookId: string) => {
    setBookStatus((prev) => {
      const cur = prev[bookId] || 'none';
      const nextVal: BookStatus = cur === 'none' ? 'reading' : cur === 'reading' ? 'done' : 'none';
      const next = { ...prev, [bookId]: nextVal };
      try { localStorage.setItem(STORAGE_BOOKS_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const toggleKnownCard = (id: string) => {
    setKnownCards((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try { localStorage.setItem(STORAGE_FC_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const shuffleDeck = () => {
    const copy = [...deck];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setDeck(copy);
    setCardIdx(0);
    setIsFlipped(false);
  };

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

  const allSyllabusUnits = useMemo(
    () => resources.filter((r) => r.resourceType === 'syllabus'),
    [resources]
  );
  const syllabusUnits = useMemo(
    () => allSyllabusUnits.filter(matchesFilters),
    [allSyllabusUnits, searchQuery, examTrack]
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

  // Overall Syllabus Mastery Stats
  const masteryStats = useMemo(() => {
    let totalTopics = 0;
    let completedTopics = 0;
    let masteredUnits = 0;
    for (const u of allSyllabusUnits) {
      const len = u.topics?.length || 0;
      totalTopics += len;
      let uDone = 0;
      for (let i = 0; i < len; i++) {
        if (checkedTopics[`${u.id}__${i}`]) {
          completedTopics++;
          uDone++;
        }
      }
      if (len > 0 && uDone === len) masteredUnits++;
    }
    const percent = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;
    const knownCount = LIS_FLASHCARDS.filter((c) => knownCards[c.id]).length;
    const readingCount = Object.values(bookStatus).filter((s) => s === 'reading' || s === 'done').length;
    return { totalTopics, completedTopics, masteredUnits, percent, knownCount, readingCount };
  }, [allSyllabusUnits, checkedTopics, knownCards, bookStatus]);

  const activeUnit = useMemo(() => {
    if (syllabusUnits.length === 0) return null;
    return syllabusUnits.find((u) => u.id === selectedUnitId) || syllabusUnits[0];
  }, [syllabusUnits, selectedUnitId]);

  const activeUnitQuizzes = activeUnit ? resolveLinkedQuizzes(activeUnit) : [];
  const modalQuizzes = quizListModalResource ? resolveLinkedQuizzes(quizListModalResource) : [];
  const currentCard = deck[cardIdx] || deck[0];

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-5 sm:py-6 space-y-5">
      {/* Live Interactive Prep Tracker Strip — Immediately Hooks Student Attention */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                LIS Study Workspace
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                Interactive Tracker
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500">
              Track your UGC NET syllabus completion, flip high-yield LIS flashcards, and practice unit-wise CBT tests.
            </p>
          </div>

          {/* 3 Live Personal Progress Counters */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('syllabus')}
              className="text-left px-3 py-2 rounded-xl bg-slate-50 hover:bg-indigo-50/60 border border-slate-200/80 transition-colors cursor-pointer"
            >
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Syllabus</p>
              <p className="text-base sm:text-lg font-extrabold text-slate-900 font-mono leading-tight mt-0.5">
                {masteryStats.percent}%
              </p>
              <p className="text-[10px] text-slate-500">
                {masteryStats.completedTopics}/{masteryStats.totalTopics} topics
              </p>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('flashcards')}
              className="text-left px-3 py-2 rounded-xl bg-slate-50 hover:bg-indigo-50/60 border border-slate-200/80 transition-colors cursor-pointer"
            >
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Flashcards</p>
              <p className="text-base sm:text-lg font-extrabold text-indigo-700 font-mono leading-tight mt-0.5">
                {masteryStats.knownCount}/{LIS_FLASHCARDS.length}
              </p>
              <p className="text-[10px] text-slate-500">mastered</p>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('books')}
              className="text-left px-3 py-2 rounded-xl bg-slate-50 hover:bg-indigo-50/60 border border-slate-200/80 transition-colors cursor-pointer"
            >
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Reading List</p>
              <p className="text-base sm:text-lg font-extrabold text-emerald-700 font-mono leading-tight mt-0.5">
                {masteryStats.readingCount}
              </p>
              <p className="text-[10px] text-slate-500">books tracked</p>
            </button>
          </div>
        </div>

        {/* Live Syllabus Progress Bar */}
        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-3">
          <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all duration-300"
              style={{ width: `${masteryStats.percent}%` }}
            />
          </div>
          <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap">
            {masteryStats.masteredUnits}/{allSyllabusUnits.length} Units Mastered
          </span>
        </div>
      </div>

      {/* Navigation & Search Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-2.5 sm:p-3 space-y-2.5 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          {/* Mode Tabs */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg overflow-x-auto">
            {[
              { id: 'syllabus', label: 'Syllabus Tracker', count: syllabusUnits.length, icon: Layers },
              { id: 'flashcards', label: 'Flashcards', count: LIS_FLASHCARDS.length, icon: Zap },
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
                  className={`px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                    active ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                  <span>{tab.label}</span>
                  <span className="text-[10px] font-mono text-slate-400">{tab.count}</span>
                </button>
              );
            })}
          </div>

          {activeTab !== 'flashcards' && (
            <div className="relative w-full md:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search topics, books..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          )}
        </div>

        {activeTab !== 'flashcards' && (
          <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 overflow-x-auto">
            <span className="text-[11px] font-semibold text-slate-400 mr-1 shrink-0">Exam:</span>
            {EXAM_TRACKS.map((track) => {
              const active = examTrack === track.id;
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => setExamTrack(track.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active ? 'bg-slate-900 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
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
        )}
      </div>

      {/* ==================== TAB 1: INTERACTIVE SYLLABUS TRACKER ==================== */}
      {activeTab === 'syllabus' && (
        loading ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-xs text-slate-500">
            Loading syllabus tracker...
          </div>
        ) : syllabusUnits.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
            No syllabus units matched your filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Unit Progress Rail */}
            <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden lg:sticky lg:top-20">
              <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">UGC NET Paper-II Units</span>
                <span className="text-[11px] font-mono text-slate-500">Click to track</span>
              </div>
              <div className="divide-y divide-slate-100 max-h-[380px] lg:max-h-[620px] overflow-y-auto">
                {syllabusUnits.map((unit, idx) => {
                  const isSelected = activeUnit?.id === unit.id;
                  const totalT = unit.topics?.length || 0;
                  const doneT = (unit.topics || []).filter((_, i) => Boolean(checkedTopics[`${unit.id}__${i}`])).length;
                  const isUnitComplete = totalT > 0 && doneT === totalT;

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
                      <span className={`text-[11px] font-mono font-bold mt-0.5 shrink-0 ${isUnitComplete ? 'text-emerald-600' : isSelected ? 'text-indigo-700' : 'text-slate-400'}`}>
                        {isUnitComplete ? '✓' : String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`text-xs leading-snug ${isSelected ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}`}>
                          {unit.title}
                        </p>
                        {totalT > 0 && (
                          <div className="flex items-center gap-2 mt-1">
                            <div className="flex-1 h-1 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${isUnitComplete ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                                style={{ width: `${Math.round((doneT / totalT) * 100)}%` }}
                              />
                            </div>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                              {doneT}/{totalT}
                            </span>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Interactive Study Sheet */}
            {activeUnit && (
              <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded">
                      {activeUnit.examTag}
                    </span>
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 mt-2">
                      {activeUnit.title}
                    </h2>
                    {activeUnit.description && (
                      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed mt-1">
                        {activeUnit.description}
                      </p>
                    )}
                  </div>

                  {activeUnit.topics && activeUnit.topics.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleEntireUnit(activeUnit)}
                      className="self-start px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer shrink-0"
                    >
                      {activeUnit.topics.every((_, i) => Boolean(checkedTopics[`${activeUnit.id}__${i}`]))
                        ? 'Uncheck Unit'
                        : 'Mark Unit Done'}
                    </button>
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

                  {/* Interactive Topic Checklist */}
                  {activeUnit.topics && activeUnit.topics.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                          Interactive Topic Checklist (Tap to mark revised)
                        </h3>
                      </div>
                      <div className="space-y-1.5">
                        {activeUnit.topics.map((topic, i) => {
                          const isDone = Boolean(checkedTopics[`${activeUnit.id}__${i}`]);
                          return (
                            <button
                              key={i}
                              type="button"
                              onClick={() => toggleTopicChecked(activeUnit.id, i)}
                              className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer flex items-center gap-3 ${
                                isDone
                                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                                  : 'bg-white border-slate-200 hover:border-indigo-300 text-slate-800'
                              }`}
                            >
                              {isDone ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              ) : (
                                <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                              )}
                              <span className={`text-xs sm:text-[13px] font-medium ${isDone ? 'line-through opacity-75' : ''}`}>
                                {topic}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Linked Mock Tests */}
                  <div className="pt-4 border-t border-slate-100 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                        Practice Tests for this Unit {activeUnitQuizzes.length > 0 ? `(${activeUnitQuizzes.length})` : ''}
                      </h3>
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

                    {activeUnitQuizzes.length > 0 ? (
                      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                        {activeUnitQuizzes.map((qz) => (
                          <div
                            key={qz.id}
                            className="px-3.5 py-3 bg-white hover:bg-slate-50 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">{qz.title}</p>
                              <p className="text-[11px] text-slate-500">
                                {qz.questionCount ?? qz.questions?.length ?? 0} MCQs · {qz.timeLimitMinutes > 0 ? `${qz.timeLimitMinutes} min` : 'Untimed'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onSelectQuiz(qz)}
                              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                            >
                              Start Test
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3">
                        <span className="text-xs text-slate-600">
                          Ready to test yourself? Open Evalnium’s CBT Mock Test Catalog.
                        </span>
                        <button
                          type="button"
                          onClick={onBrowseAllExams}
                          className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <span>Practice Now</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )
      )}

      {/* ==================== TAB 2: INTERACTIVE LIS FLASHCARDS ==================== */}
      {activeTab === 'flashcards' && currentCard && (
        <div className="max-w-2xl mx-auto space-y-4 py-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-500">
              Card <span className="font-mono font-bold text-slate-900">{cardIdx + 1}</span> of{' '}
              <span className="font-mono font-bold text-slate-900">{deck.length}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={shuffleDeck}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5 text-indigo-600" />
                <span>Shuffle</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setKnownCards({});
                  try { localStorage.removeItem(STORAGE_FC_KEY); } catch {}
                }}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          {/* Interactive Flip Card */}
          <div
            onClick={() => setIsFlipped((f) => !f)}
            className={`min-h-[260px] sm:min-h-[290px] rounded-2xl border-2 p-6 sm:p-8 flex flex-col justify-between cursor-pointer transition-all select-none shadow-sm ${
              isFlipped
                ? 'bg-indigo-50/50 border-indigo-300'
                : 'bg-white border-slate-200 hover:border-indigo-300'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-slate-100 text-slate-700">
                {currentCard.tag}
              </span>
              <span className="text-[11px] font-semibold text-indigo-600 inline-flex items-center gap-1">
                <RotateCw className="w-3.5 h-3.5" />
                <span>{isFlipped ? 'Answer' : 'Tap card to reveal answer'}</span>
              </span>
            </div>

            <div className="py-6 text-center space-y-3">
              {!isFlipped ? (
                <>
                  <p className="text-base sm:text-xl font-extrabold text-slate-900 leading-snug">
                    {currentCard.question}
                  </p>
                  {currentCard.hint && (
                    <p className="text-xs text-slate-400 font-medium">Hint: {currentCard.hint}</p>
                  )}
                </>
              ) : (
                <>
                  <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Exam Answer</p>
                  <p className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed">
                    {currentCard.answer}
                  </p>
                </>
              )}
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>{knownCards[currentCard.id] ? '✓ Marked as Known' : 'Still revising'}</span>
              <span>Click anywhere on card to flip</span>
            </div>
          </div>

          {/* Deck Controls */}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setCardIdx((i) => (i - 1 + deck.length) % deck.length);
                setIsFlipped(false);
              }}
              className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs sm:text-sm font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>

            <button
              type="button"
              onClick={() => {
                toggleKnownCard(currentCard.id);
                if (!knownCards[currentCard.id]) {
                  setCardIdx((i) => (i + 1) % deck.length);
                  setIsFlipped(false);
                }
              }}
              className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                knownCards[currentCard.id]
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{knownCards[currentCard.id] ? 'Mastered ✓' : 'I Know This'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setCardIdx((i) => (i + 1) % deck.length);
                setIsFlipped(false);
              }}
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: BOOKS WITH READING STATUS TRACKER ==================== */}
      {activeTab === 'books' && (
        books.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
            No books matched your filter.
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden divide-y divide-slate-200">
            <div className="px-4 py-2.5 bg-slate-50 flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wide">
              <span>Standard LIS Textbooks ({books.length})</span>
              <span className="hidden sm:inline">Reading Status &amp; Practice</span>
            </div>

            {books.map((book, idx) => {
              const linked = resolveLinkedQuizzes(book);
              const topicsOpen = Boolean(expandedBookTopics[book.id]);
              const status = bookStatus[book.id] || 'none';

              return (
                <div key={book.id} className="p-4 hover:bg-slate-50/50 transition-colors">
                  <div className="flex flex-col sm:flex-row sm:items-start gap-4">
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
                        <h3 className="text-sm sm:text-[15px] font-bold text-slate-900">{book.title}</h3>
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
                        <p className="text-xs font-semibold text-slate-500">by {book.subtitle}</p>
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
                            onClick={() => setExpandedBookTopics((p) => ({ ...p, [book.id]: !p[book.id] }))}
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

                    <div className="flex flex-wrap sm:flex-col items-center sm:items-end gap-2 shrink-0 pt-1 sm:pt-0">
                      <button
                        type="button"
                        onClick={() => cycleBookStatus(book.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border transition-colors ${
                          status === 'done'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : status === 'reading'
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <BookmarkCheck className="w-3.5 h-3.5" />
                        <span>
                          {status === 'done' ? 'Finished ✓' : status === 'reading' ? 'Reading…' : 'Track Book'}
                        </span>
                      </button>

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
                      ) : null}

                      {book.externalUrl && (
                        <a
                          href={book.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <span>Open</span>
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

      {/* ==================== TAB 4: NOTES & GUIDES ==================== */}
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
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 mt-1">{item.title}</h3>
                        {item.subtitle && <p className="text-xs text-slate-500 font-medium">{item.subtitle}</p>}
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

      {/* ==================== TAB 5: FAQs ==================== */}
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

      {/* Multi-Quiz Picker Modal */}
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
