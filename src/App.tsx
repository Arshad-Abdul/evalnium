import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import type { Quiz, QuizAttemptResult } from './types/quiz';
import type { Announcement } from './types/announcement';
import {
  type CatalogDisplaySettings,
  DEFAULT_CATALOG_DISPLAY_SETTINGS,
  normalizeCatalogDisplaySettings,
} from './types/catalogSettings';
import {
  getStoredQuizzes,
  saveQuiz,
  saveQuizToCloud,
  fetchQuizPaperFromCloud,
  fetchQuizReviewFromCloud,
  toggleQuizPublishInCloud,
  deleteQuiz,
  getStoredResults,
  saveResult,
  submitResultToServer,
  syncQuizzesFromMySQL,
  syncResultsFromMySQL,
  syncAnnouncementsFromMySQL,
  saveAnnouncementToCloud,
  deleteAnnouncementFromCloud,
  getStoredAnnouncements,
  ANNOUNCEMENTS_KEY,
} from './utils/storage';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { EvalniumLogo } from './components/brand/EvalniumLogo';
import { TopicCatalog } from './components/user/TopicCatalog';
import { ScrollToTopButton } from './components/common/ScrollToTopButton';
import { AnnouncementBanner } from './components/user/AnnouncementBanner';
import { HeaderAdBanner } from './components/home/HeaderAdBanner';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { CookieConsentBanner } from './components/common/CookieConsentBanner';
import { FeedbackHost } from './components/common/FeedbackHost';
import { PageTabSkeleton } from './components/common/Skeletons';
import { BookOpen, LayoutDashboard, Briefcase, MessageSquare, Library } from 'lucide-react';
import { parseISTDateMs } from './utils/countdown';
import { seedBannerSlot } from './utils/bannerFeed';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { readStoredTheme, type EvalniumThemeMode } from './components/ThemeToggle';

const QuickSearchPalette = lazyWithRetry(() => import('./components/common/QuickSearchPalette').then(m => ({ default: m.QuickSearchPalette })));
const AuthModal = lazyWithRetry(() => import('./components/auth/AuthModal').then(m => ({ default: m.AuthModal })));
const QuizInstructionsModal = lazyWithRetry(() => import('./components/user/QuizInstructionsModal').then(m => ({ default: m.QuizInstructionsModal })));
const RetroPortalView = lazyWithRetry(() => import('./components/user/RetroPortalView').then(m => ({ default: m.RetroPortalView })));

const AdminDashboard = lazyWithRetry(() => import('./components/admin/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const LeaderboardView = lazyWithRetry(() => import('./components/user/LeaderboardView').then(m => ({ default: m.LeaderboardView })));
const CandidateDashboard = lazyWithRetry(() => import('./components/user/CandidateDashboard').then(m => ({ default: m.CandidateDashboard })));
const ExamRunner = lazyWithRetry(() => import('./components/user/ExamRunner').then(m => ({ default: m.ExamRunner })));
const ExamResultView = lazyWithRetry(() => import('./components/user/ExamResultView').then(m => ({ default: m.ExamResultView })));
const RevisionHubModal = lazyWithRetry(() => import('./components/user/RevisionHubModal').then(m => ({ default: m.RevisionHubModal })));
const AboutPage = lazyWithRetry(() => import('./components/common/AboutPage').then(m => ({ default: m.AboutPage })));
const DoubtsHubView = lazyWithRetry(() => import('./components/user/DoubtsHubView').then(m => ({ default: m.DoubtsHubView })));
const LisResourcesPage = lazyWithRetry(() => import('./components/user/LisResourcesPage').then(m => ({ default: m.LisResourcesPage })));
const LisJobsPage = lazyWithRetry(() => import('./components/user/LisJobsPage').then(m => ({ default: m.LisJobsPage })));
const LisToolsPage = lazyWithRetry(() => import('./components/user/LisToolsPage').then(m => ({ default: m.LisToolsPage })));
const PyqHubPage = lazyWithRetry(() => import('./components/user/PyqHubPage').then(m => ({ default: m.PyqHubPage })));
import type { LisToolId } from './components/user/LisToolsPage';
import { toast } from './utils/feedback';
const AdminLockModal = lazyWithRetry(() => import('./components/admin/AdminLockModal').then(m => ({ default: m.AdminLockModal })));
const EditProfileModal = lazyWithRetry(() => import('./components/auth/EditProfileModal').then(m => ({ default: m.EditProfileModal })));
const LegalPolicyModal = lazyWithRetry(() => import('./components/common/LegalPolicyModal').then(m => ({ default: m.LegalPolicyModal })));
const LegalPolicyPage = lazyWithRetry(() => import('./components/common/LegalPolicyModal').then(m => ({ default: m.LegalPolicyPage })));

function MainAppContent() {
  const { isAdminAuthenticated, logoutAdmin, currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState<'user' | 'pyq' | 'dashboard' | 'leaderboard' | 'doubts' | 'resources' | 'jobs' | 'tools' | 'about' | 'saved' | 'terms' | 'privacy' | 'admin'>('user');
  const [activeTool, setActiveTool] = useState<LisToolId>('experience-calculator');
  const [activePyqSlug, setActivePyqSlug] = useState<string>('all');
  const [isGuestDemoResult, setIsGuestDemoResult] = useState<boolean>(false);
  const [dashboardInitialTab, setDashboardInitialTab] = useState<'overview' | 'mistakes' | 'saved' | 'career' | 'interview'>('overview');
  const [dashboardInterviewPost, setDashboardInterviewPost] = useState<string | null>(null);
  const [quickSearchOpen, setQuickSearchOpen] = useState<boolean>(false);
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set(['user']));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((v) => !v);
      }
    };
    const onCustomOpen = () => setQuickSearchOpen(true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('evalnium:open-quick-search', onCustomOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('evalnium:open-quick-search', onCustomOpen);
    };
  }, []);

  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  // STRICT SESSION ISOLATION: Wipe cached visited tabs whenever the signed-in account changes (logout or user switch)
  const prevUserKeyRef = useRef<string>(currentUser?.uid || currentUser?.email || 'guest');
  useEffect(() => {
    const nextUserKey = currentUser?.uid || currentUser?.email || 'guest';
    if (prevUserKeyRef.current !== nextUserKey) {
      prevUserKeyRef.current = nextUserKey;
      setVisitedTabs(new Set([activeTab]));
      setDashboardInterviewPost(null);
    }
  }, [currentUser?.uid, currentUser?.email, activeTab]);
  const [activeJobSlug, setActiveJobSlug] = useState<string | null>(null);
  const [activeJobStateFilter, setActiveJobStateFilter] = useState<string | null>(null);
  const [activeJobQualFilter, setActiveJobQualFilter] = useState<string | null>(null);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [isLoadingQuizzes, setIsLoadingQuizzes] = useState<boolean>(true);
  const [attemptsHistory, setAttemptsHistory] = useState<QuizAttemptResult[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [catalogDisplaySettings, setCatalogDisplaySettings] = useState<CatalogDisplaySettings>(() => {
    try {
      const raw = localStorage.getItem('evalnium_catalog_display_settings_v1');
      return raw ? normalizeCatalogDisplaySettings(JSON.parse(raw)) : DEFAULT_CATALOG_DISPLAY_SETTINGS;
    } catch {
      return DEFAULT_CATALOG_DISPLAY_SETTINGS;
    }
  });
  const handleUpdateCatalogDisplaySettings = useCallback((next: CatalogDisplaySettings) => {
    const normalized = normalizeCatalogDisplaySettings(next);
    setCatalogDisplaySettings(normalized);
    try {
      localStorage.setItem('evalnium_catalog_display_settings_v1', JSON.stringify(normalized));
    } catch { }
  }, []);

  const [showAdminLockModal, setShowAdminLockModal] = useState<boolean>(false);
  const [showRevisionHubModal, setShowRevisionHubModal] = useState<boolean>(false);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [isRetroMode, setIsRetroMode] = useState<boolean>(() => readStoredTheme() === 'retro');

  useEffect(() => {
    const onTheme = (evt: Event) => {
      const next = (evt as CustomEvent<EvalniumThemeMode>).detail;
      setIsRetroMode(next === 'retro');
    };
    window.addEventListener('evalnium:theme-change', onTheme);
    return () => window.removeEventListener('evalnium:theme-change', onTheme);
  }, []);

  useEffect(() => {
    const onDashboardUnitLaunch = (evt: Event) => {
      const detail = (evt as CustomEvent<Record<string, unknown>>).detail;
      if (detail?.source === 'dashboard_syllabus') {
        setActiveTab('user');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('evalnium:launch-topic-practice', { detail: { ...detail, source: 'dashboard_syllabus_routed' } }));
        }, 120);
      }
    };
    window.addEventListener('evalnium:launch-topic-practice', onDashboardUnitLaunch);
    return () => window.removeEventListener('evalnium:launch-topic-practice', onDashboardUnitLaunch);
  }, []);
  const [showCompleteProfileModal, setShowCompleteProfileModal] = useState<boolean>(false);

  useEffect(() => {
    if (isAdminAuthenticated) {
      import('./components/admin/AdminDashboard').catch(() => {});
    }
  }, [isAdminAuthenticated]);

  useEffect(() => {
    const onCompleteProfile = () => setShowCompleteProfileModal(true);
    window.addEventListener('evalnium:complete-profile', onCompleteProfile);
    // Warm secondary tab chunks in background so Rankings, Doubts, Resources, and Jobs open instantly
    const preloadTimer = window.setTimeout(() => {
      import('./components/user/LeaderboardView').catch(() => {});
      import('./components/user/DoubtsHubView').catch(() => {});
      import('./components/user/LisResourcesPage').catch(() => {});
      import('./components/user/LisJobsPage').catch(() => {});
    }, 2000);
    return () => {
      window.removeEventListener('evalnium:complete-profile', onCompleteProfile);
      window.clearTimeout(preloadTimer);
    };
  }, []);
  const [portalNotice, setPortalNotice] = useState<string | null>(null);
  const [legalDoc, setLegalDoc] = useState<'terms' | 'privacy' | null>(null);

  // Real-Time Visitor & Heartbeat Stats
  const [totalVisitors, setTotalVisitors] = useState<number>(0);
  const [activeVisitorsCount, setActiveVisitorsCount] = useState<number>(0);

  // Passcode Protection Global State
  const [pendingPasscodeQuiz, setPendingPasscodeQuiz] = useState<Quiz | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeError, setPasscodeError] = useState('');
  const [isVerifyingPasscode, setIsVerifyingPasscode] = useState(false);

  // Exam Workflow State
  const [selectedQuiz, setSelectedQuiz] = useState<Quiz | null>(null);
  const [examPhase, setExamPhase] = useState<'catalog' | 'instructions' | 'running' | 'results'>('catalog');
  const [candidateName, setCandidateName] = useState('Candidate');
  const [lastResult, setLastResult] = useState<QuizAttemptResult | null>(null);
  const [pendingExamRouteId, setPendingExamRouteId] = useState<string | null>(null);

  // Synchronous state refs to prevent re-entrant router feedback loops
  const examPhaseRef = useRef(examPhase);
  examPhaseRef.current = examPhase;

  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  // Per-tab scroll restoration memory (Back / return restores last position; new pages & footer links start at top)
  const tabScrollPositionsRef = useRef<Record<string, number>>({});
  const forceScrollTopOnNextTabRef = useRef<boolean>(false);
  const hasMountedScrollEffectRef = useRef<boolean>(false);

  const quizzesRef = useRef(quizzes);
  quizzesRef.current = quizzes;

  const isAdminAuthRef = useRef(isAdminAuthenticated);
  isAdminAuthRef.current = isAdminAuthenticated;

  const didMountAuthEffectRef = useRef(false);

  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  // Synchronize browser URL bar without page reload (HTML5 History API)
  const syncUrl = (targetPath: string, replace = false, preserveCatalogFolder = false) => {
    if (typeof window === 'undefined') return;
    const currentFull = window.location.pathname + window.location.hash;
    if (currentFull === targetPath) return;
    const nextState: Record<string, any> = { path: targetPath };
    if (preserveCatalogFolder && window.history.state?.catalogFolder) {
      nextState.catalogFolder = window.history.state.catalogFolder;
    }
    if (replace) {
      window.history.replaceState(nextState, '', targetPath);
    } else {
      window.history.pushState(nextState, '', targetPath);
    }
  };

  const getPathForTab = (tab: 'user' | 'pyq' | 'dashboard' | 'leaderboard' | 'doubts' | 'resources' | 'jobs' | 'tools' | 'about' | 'saved' | 'terms' | 'privacy' | 'admin') => {
    switch (tab) {
      case 'pyq': return '/pyq';
      case 'dashboard': return '/dashboard';
      case 'leaderboard': return '/rankings';
      case 'doubts': return '/doubts';
      case 'resources': return '/resources';
      case 'jobs': return '/jobs';
      case 'tools': return '/tools';
      case 'about': return '/about';
      case 'saved': return '/saved';
      case 'terms': return '/terms';
      case 'privacy': return '/privacy';
      case 'admin': return '/admin';
      case 'user':
      default: return '/';
    }
  };

  const applyRouteFromUrl = useCallback((quizList?: Quiz[]) => {
    if (typeof window === 'undefined') return;
    const rawPath = window.location.pathname.replace(/\/+$/, '') || '/';
    const pathname = rawPath.toLowerCase();
    const hash = (window.location.hash || '').toLowerCase();

    // 1. Stealth Hash-Only Admin Route (e.g. https://evalnium.com/#/admin)
    // Direct /admin path is deliberately disabled for stealth protection so bots and visitors only see the home catalog.
    if (hash === '#/admin' || hash === '#/admin/') {
      // STRICT SECURITY: A candidate account cannot access admin gate. Candidates must sign out first!
      if (currentUserRef.current && currentUserRef.current.role !== 'admin') {
        clearAdminUrlTrigger();
        return;
      }
      if (isAdminAuthRef.current) {
        setActiveTab('admin');
        setShowAdminLockModal(false);
      } else {
        setShowAdminLockModal(true);
      }
      return;
    }

    // 2. Main tabs
    if (pathname === '/dashboard' || hash === '#/dashboard') {
      setActiveTab('dashboard');
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    if (pathname === '/rankings' || pathname === '/leaderboard' || hash === '#/rankings' || hash === '#/leaderboard') {
      setActiveTab('leaderboard');
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    if (pathname === '/doubts' || hash === '#/doubts') {
      setActiveTab('doubts');
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    if (pathname === '/resources' || pathname === '/books' || hash === '#/resources' || hash.startsWith('#/resources?') || hash === '#/books' || hash.startsWith('#/books?')) {
      setActiveTab('resources');
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    if (pathname === '/jobs' || hash === '#/jobs') {
      setActiveTab('jobs');
      setActiveJobSlug(null);
      setActiveJobStateFilter(null);
      setActiveJobQualFilter(null);
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    const jobStateMatch = pathname.match(/^\/jobs\/state\/([^/]+)/) || hash.match(/^#\/jobs\/state\/([^/]+)/);
    if (jobStateMatch && jobStateMatch[1]) {
      const label = decodeURIComponent(jobStateMatch[1])
        .split('-')
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
      setActiveTab('jobs');
      setActiveJobSlug(null);
      setActiveJobStateFilter(label);
      setActiveJobQualFilter(null);
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    const jobQualMatch = pathname.match(/^\/jobs\/qualification\/([^/]+)/) || hash.match(/^#\/jobs\/qualification\/([^/]+)/);
    if (jobQualMatch && jobQualMatch[1]) {
      const slug = decodeURIComponent(jobQualMatch[1]).toLowerCase();
      const qualMap: Record<string, string> = {
        mlis: 'MLIS',
        blis: 'BLIS',
        'ugc-net': 'UGC NET / SET',
        phd: 'PhD',
        'dlis-clis': 'CLIS / Diploma',
      };
      setActiveTab('jobs');
      setActiveJobSlug(null);
      setActiveJobStateFilter(null);
      setActiveJobQualFilter(qualMap[slug] || 'All');
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    const jobMatch = pathname.match(/^\/jobs\/([^/]+)/) || hash.match(/^#\/jobs\/([^/]+)/);
    if (jobMatch && jobMatch[1]) {
      setActiveTab('jobs');
      setActiveJobSlug(decodeURIComponent(jobMatch[1]));
      setActiveJobStateFilter(null);
      setActiveJobQualFilter(null);
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    if (pathname === '/pyq' || pathname.startsWith('/pyq/') || hash === '#/pyq' || hash.startsWith('#/pyq/')) {
      setActiveTab('pyq');
      const pyqMatch = pathname.match(/^\/pyq\/([^/]+)/) || hash.match(/^#\/pyq\/([^/]+)/);
      setActivePyqSlug(pyqMatch && pyqMatch[1] ? decodeURIComponent(pyqMatch[1]) : 'all');
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    if (pathname === '/tools' || pathname.startsWith('/tools/') || hash === '#/tools' || hash.startsWith('#/tools/')) {
      setActiveTab('tools');
      if (pathname.includes('chrono-atlas') || hash.includes('chrono-atlas')) {
        setActiveTool('chrono-atlas');
      } else if (pathname.includes('marc-ddc') || hash.includes('marc-ddc')) {
        setActiveTool('marc-ddc-finder');
      } else if (pathname.includes('ugc-net-cutoff') || hash.includes('ugc-net-cutoff')) {
        setActiveTool('ugc-net-cutoff');
      } else {
        setActiveTool('experience-calculator');
      }
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    if (pathname === '/about' || hash === '#/about') {
      setActiveTab('about');
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    if (pathname === '/saved' || hash === '#/saved') {
      setDashboardInitialTab('saved');
      setActiveTab('dashboard');
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    if (pathname === '/terms' || hash === '#/terms') {
      setActiveTab('terms');
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }
    if (pathname === '/privacy' || hash === '#/privacy') {
      setActiveTab('privacy');
      examPhaseRef.current = 'catalog';
      setExamPhase('catalog');
      setSelectedQuiz(null);
      return;
    }

    // 3. Direct Exam Paper Route (/exam/:quizId)
    const examMatch = pathname.match(/^\/exam\/([^/]+)/) || hash.match(/^#\/exam\/([^/]+)/);
    if (examMatch && examMatch[1]) {
      // If user is actively taking the exam or viewing final scorecard, never reset back to instructions!
      if (examPhaseRef.current === 'running' || examPhaseRef.current === 'results') {
        return;
      }

      const quizId = decodeURIComponent(examMatch[1]);
      const available = (quizList && quizList.length > 0) ? quizList : quizzesRef.current;
      if (available.length > 0) {
        const found = available.find(q => q.id === quizId || (q.slug && q.slug === quizId));
        if (found) {
          if (found.isPublished || isAdminAuthRef.current) {
            setSelectedQuiz(found);
            setActiveTab('user');

            // Detect if authenticated candidate has an existing active session for this exam
            const activeUser = currentUserRef.current;
            let hasActiveSession = false;
            if (activeUser) {
              try {
                const expectedPrefix = `evalnium_live_exam_${activeUser.email || activeUser.name || 'guest'}_${found.id}`;
                const raw = localStorage.getItem(expectedPrefix);
                if (raw) {
                  const parsed = JSON.parse(raw);
                  if (parsed.startTime) {
                    hasActiveSession = true;
                  }
                }
              } catch { }
            }

            if (hasActiveSession && activeUser) {
              setCandidateName(activeUser.name || 'Candidate');
              if (found.questions.length === 0) {
                examPhaseRef.current = 'instructions';
                setExamPhase('instructions');
                fetchQuizPaperFromCloud(found.id).then(({ questions, error }) => {
                  if (questions && questions.length > 0) {
                    setSelectedQuiz({ ...found, questions });
                    examPhaseRef.current = 'running';
                    setExamPhase('running');
                  } else {
                    setPortalNotice(error || 'Unable to resume exam paper. Please start again or sign in.');
                  }
                });
              } else {
                examPhaseRef.current = 'running';
                setExamPhase('running');
              }
            } else {
              examPhaseRef.current = 'instructions';
              setExamPhase('instructions');
            }

            if (found.slug && quizId !== found.slug) {
              syncUrl(`/exam/${encodeURIComponent(found.slug)}`, true);
            }
            if (found.hasAccessCode || found.accessCode) {
              setPendingPasscodeQuiz(found);
            }
          } else {
            setPortalNotice(`The exam "${found.title}" is currently unpublished or scheduled for a later date.`);
            setActiveTab('user');
            examPhaseRef.current = 'catalog';
            setExamPhase('catalog');
            setSelectedQuiz(null);
            syncUrl('/', true);
          }
        } else {
          setPortalNotice('The requested mock assessment is currently unavailable, unpublished, or does not exist.');
          setActiveTab('user');
          examPhaseRef.current = 'catalog';
          setExamPhase('catalog');
          setSelectedQuiz(null);
          syncUrl('/', true);
        }
      } else {
        setPendingExamRouteId(quizId);
      }
      return;
    }

    // 4. Default Home / Catalog
    if (pathname === '/' || pathname === '/exams' || hash === '#/' || hash === '#/exams') {
      setActiveTab('user');
      if (examPhaseRef.current !== 'running' && examPhaseRef.current !== 'results') {
        examPhaseRef.current = 'catalog';
        setExamPhase('catalog');
        setSelectedQuiz(null);
      }
    }
  }, []);

  const refreshDataFromMySQL = async (options: { isBackgroundPoll?: boolean; bypassBootstrap?: boolean } = {}) => {
    if (options.isBackgroundPoll) {
      // Never poll while the browser tab is hidden or while a candidate is actively taking an exam
      if (typeof document !== 'undefined' && document.hidden) return;
      if (examPhaseRef.current === 'running') return;
    }

    const isSignedInCandidate = Boolean(currentUserRef.current);
    const isAdmin = Boolean(isAdminAuthRef.current);

    // Fast path: consume the early /api/bootstrap prefetch (or call /api/bootstrap directly)
    // to hydrate quizzes + announcements + all banner slots in a single HTTP round-trip.
    // Admin mutations & admin refreshes always bypass /api/bootstrap so newly uploaded/edited quizzes appear in 0ms.
    let bootstrapData: {
      quizzes?: Quiz[];
      announcements?: Announcement[];
      banners?: Record<string, any[]>;
      catalogDisplaySettings?: CatalogDisplaySettings;
    } | null = null;
    if (!options.bypassBootstrap && typeof window !== 'undefined' && window.location.search.indexOf('skipApi=1') === -1) {
      const earlyPromise = (window as any).__EVALNIUM_BOOTSTRAP__;
      if (earlyPromise) {
        (window as any).__EVALNIUM_BOOTSTRAP__ = null;
        if (!isAdmin) {
          bootstrapData = await earlyPromise.catch(() => null);
        }
      } else if (!options.isBackgroundPoll && !isAdmin) {
        bootstrapData = await fetch('/api/bootstrap', {
          credentials: 'include',
          cache: 'no-cache',
          signal: AbortSignal.timeout(20000),
        }).then(r => (r.ok ? r.json() : null)).catch(() => null);
      }
    }

    if (bootstrapData && Array.isArray(bootstrapData.quizzes)) {
      const normalizedQuizzes = bootstrapData.quizzes.map((q) => ({
        ...q,
        difficulty: q.difficulty || 'Medium',
      }));
      setQuizzes(normalizedQuizzes);
      quizzesRef.current = normalizedQuizzes;
      setIsLoadingQuizzes(false);
      try { localStorage.setItem('evalnium_quizzes_v3', JSON.stringify(normalizedQuizzes)); } catch { }

      if (Array.isArray(bootstrapData.announcements)) {
        setAnnouncements(bootstrapData.announcements);
        try { localStorage.setItem(ANNOUNCEMENTS_KEY, JSON.stringify(bootstrapData.announcements)); } catch { }
      }
      if (bootstrapData.banners && typeof bootstrapData.banners === 'object') {
        const b = bootstrapData.banners;
        if (Array.isArray(b.hero)) seedBannerSlot('hero', b.hero, 'evalnium_hero_banners_cache');
        if (Array.isArray(b.header_ad)) seedBannerSlot('header_ad', b.header_ad, 'evalnium_ad_banners_header_ad');
        if (Array.isArray(b.footer_ad)) seedBannerSlot('footer_ad', b.footer_ad, 'evalnium_ad_banners_footer_ad');
        if (Array.isArray(b.catalog_ad)) seedBannerSlot('catalog_ad', b.catalog_ad, 'evalnium_catalog_ads_cache');
      }
      if (bootstrapData.catalogDisplaySettings) {
        handleUpdateCatalogDisplaySettings(bootstrapData.catalogDisplaySettings);
      }

      if (isSignedInCandidate || isAdmin) {
        const cloudResults = await syncResultsFromMySQL({ includeMine: isSignedInCandidate && !isAdmin });
        if (cloudResults) setAttemptsHistory(cloudResults);
      }
      return;
    }

    const [cloudQuizzes, cloudResults, cloudAnns, cloudDisplaySettings] = await Promise.all([
      syncQuizzesFromMySQL(),
      (isSignedInCandidate || isAdmin)
        ? syncResultsFromMySQL({ includeMine: isSignedInCandidate && !isAdmin })
        : Promise.resolve(null),
      syncAnnouncementsFromMySQL(),
      !options.isBackgroundPoll
        ? fetch('/api/catalog-display-settings', { credentials: 'include', cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    if (cloudQuizzes) {
      setQuizzes(cloudQuizzes);
      quizzesRef.current = cloudQuizzes;
    }
    setIsLoadingQuizzes(false);
    if (cloudResults) setAttemptsHistory(cloudResults);
    if (cloudAnns) setAnnouncements(cloudAnns);
    if (cloudDisplaySettings) handleUpdateCatalogDisplaySettings(cloudDisplaySettings);
  };

  useEffect(() => {
    const stored = getStoredQuizzes();
    setQuizzes(stored);
    quizzesRef.current = stored;
    if (stored.length > 0) setIsLoadingQuizzes(false);
    setAttemptsHistory(getStoredResults());
    setAnnouncements(getStoredAnnouncements());

    // Resolve initial URL route on page mount
    applyRouteFromUrl(stored);

    // Fetch initial data from MySQL database server
    refreshDataFromMySQL();

    // Auto-poll MySQL server every 60 seconds (paused when tab is hidden or exam is running)
    const timer = setInterval(() => {
      refreshDataFromMySQL({ isBackgroundPoll: true });
    }, 60000);

    const handleVisibilityChange = () => {
      if (!document.hidden && examPhaseRef.current !== 'running') {
        refreshDataFromMySQL({ isBackgroundPoll: true });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [applyRouteFromUrl]);

  useEffect(() => {
    if (currentUser?.name) {
      setCandidateName(currentUser.name);
    }
    // Skip duplicate initial fetch on mount (already triggered by mount useEffect above)
    if (!didMountAuthEffectRef.current) {
      didMountAuthEffectRef.current = true;
      return;
    }
    refreshDataFromMySQL();
  }, [currentUser?.uid, isAdminAuthenticated]);

  // Client ID helper for heartbeat tracking
  const getClientId = () => {
    let id = localStorage.getItem('evalnium_client_id');
    if (!id) {
      id = 'client_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
      localStorage.setItem('evalnium_client_id', id);
    }
    return id;
  };

  // Direct :5050 fallback is only allowed for plain-HTTP local development (avoids mixed content on HTTPS).
  const getLocalDevApiFallback = (path: string): string | null => {
    if (typeof window === 'undefined') return null;
    const { protocol, hostname } = window.location;
    if (protocol !== 'http:' || (hostname !== 'localhost' && hostname !== '127.0.0.1')) return null;
    return `http://${hostname}:5050${path}`;
  };

  const logPageVisit = async () => {
    try {
      await fetch('/api/site/visit', { method: 'POST' }).catch(() => {
        const devUrl = getLocalDevApiFallback('/api/site/visit');
        return devUrl ? fetch(devUrl, { method: 'POST' }) : undefined;
      });
    } catch { }
  };

  const lastUserActivityRef = useRef<number>(Date.now());

  const sendHeartbeat = async () => {
    try {
      // Do not keep background/minimized or 15m+ idle tabs marked as LIVE (except during active exam)
      if (typeof document !== 'undefined' && document.hidden) return;
      if (examPhaseRef.current !== 'running' && Date.now() - lastUserActivityRef.current > 15 * 60 * 1000) {
        return;
      }

      const clientId = getClientId();
      const isAdminSession = Boolean(isAdminAuthenticated || activeTab === 'admin');
      const currentPage = examPhase === 'running'
        ? `Taking Exam: ${selectedQuiz?.title || 'CBT Assessment'}`
        : (activeTab === 'dashboard' ? 'Candidate Dashboard' : (activeTab === 'leaderboard' ? 'Live Rankings' : (activeTab === 'doubts' ? 'Doubts Hub' : (activeTab === 'saved' ? 'Revision Bank' : (activeTab === 'admin' ? 'Admin Studio' : (activeTab === 'about' ? 'About Portal' : 'Exam Catalog'))))));

      const body = JSON.stringify({
        clientId,
        name: isAdminSession && !currentUser ? 'Administrator' : (currentUser?.name || 'Guest Candidate'),
        email: isAdminSession && !currentUser ? null : (currentUser?.email || null),
        role: isAdminSession ? 'admin' : (currentUser?.role || 'guest'),
        isRegistered: Boolean(currentUser),
        inActiveExam: examPhaseRef.current === 'running',
        currentPage,
        clientCountry: 'India'
      });

      const res = await fetch('/api/site/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body
      }).catch(() => {
        const devUrl = getLocalDevApiFallback('/api/site/heartbeat');
        if (!devUrl) return undefined;
        return fetch(devUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body
        });
      });
      if (res && res.ok) {
        const data = await res.json();
        setTotalVisitors(data.totalVisitors || 0);
        setActiveVisitorsCount(data.activeVisitorsCount || 0);
        if (data.sessionExpired && examPhaseRef.current !== 'running') {
          window.dispatchEvent(new Event('evalnium:session-expired'));
        }
      }
    } catch { }
  };

  // Track real user interaction for idle heartbeat cutoff
  useEffect(() => {
    const markActive = () => {
      lastUserActivityRef.current = Date.now();
    };
    const events: Array<keyof WindowEventMap> = ['mousemove', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }));
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, markActive));
    };
  }, []);

  // Log visit and run heartbeat (deferred 2s so analytics never compete with initial paint)
  useEffect(() => {
    const startTimer = setTimeout(() => {
      logPageVisit();
      sendHeartbeat();
    }, 2000);
    const heartbeatTimer = setInterval(sendHeartbeat, 20000);
    return () => {
      clearTimeout(startTimer);
      clearInterval(heartbeatTimer);
    };
  }, [currentUser, isAdminAuthenticated, activeTab]);

  const clearAdminUrlTrigger = () => {
    if (typeof window === 'undefined') return;
    const curHash = window.location.hash.toLowerCase();
    if (curHash === '#/admin' || curHash === '#/admin/') {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  };

  const triggerPrivateAdminGate = () => {
    // STRICT SECURITY: A candidate account cannot trigger the admin gate.
    if (currentUser && currentUser.role !== 'admin') {
      clearAdminUrlTrigger();
      return;
    }
    if (isAdminAuthenticated) {
      setShowAdminLockModal(false);
      setActiveTab('admin');
      syncUrl('/#/admin');
    } else {
      setShowAdminLockModal(true);
    }
  };

  useEffect(() => {
    const checkAdminRoute = () => {
      const curHash = window.location.hash.toLowerCase();
      if (curHash === '#/admin' || curHash === '#/admin/') {
        triggerPrivateAdminGate();
      }
    };

    const handleAdminShortcut = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        triggerPrivateAdminGate();
      }
    };

    checkAdminRoute();
    window.addEventListener('hashchange', checkAdminRoute);
    window.addEventListener('popstate', checkAdminRoute);
    window.addEventListener('keydown', handleAdminShortcut);
    return () => {
      window.removeEventListener('hashchange', checkAdminRoute);
      window.removeEventListener('popstate', checkAdminRoute);
      window.removeEventListener('keydown', handleAdminShortcut);
    };
  }, [isAdminAuthenticated]);

  // Resolve pending exam route when quizzes arrive from MySQL or cache
  useEffect(() => {
    if (pendingExamRouteId && quizzes.length > 0) {
      const targetId = pendingExamRouteId;
      setPendingExamRouteId(null);
      const found = quizzes.find(q => q.id === targetId || (q.slug && q.slug === targetId));
      if (found) {
        if (found.isPublished || isAdminAuthenticated) {
          setSelectedQuiz(found);
          setActiveTab('user');

          let hasActiveSession = false;
          if (currentUser) {
            try {
              const expectedPrefix = `evalnium_live_exam_${currentUser.email || currentUser.name || 'guest'}_${found.id}`;
              const raw = localStorage.getItem(expectedPrefix);
              if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed.startTime) {
                  hasActiveSession = true;
                }
              }
            } catch { }
          }

          if (hasActiveSession && currentUser) {
            setCandidateName(currentUser.name || 'Candidate');
            if (found.questions.length === 0) {
              examPhaseRef.current = 'instructions';
              setExamPhase('instructions');
              fetchQuizPaperFromCloud(found.id).then(({ questions, error }) => {
                if (questions && questions.length > 0) {
                  setSelectedQuiz({ ...found, questions });
                  examPhaseRef.current = 'running';
                  setExamPhase('running');
                } else {
                  setPortalNotice(error || 'Unable to resume exam paper. Please start again or sign in.');
                }
              });
            } else {
              examPhaseRef.current = 'running';
              setExamPhase('running');
            }
          } else {
            examPhaseRef.current = 'instructions';
            setExamPhase('instructions');
          }

          if (found.slug && targetId !== found.slug) {
            syncUrl(`/exam/${encodeURIComponent(found.slug)}`, true);
          }
          if (found.hasAccessCode || found.accessCode) {
            setPendingPasscodeQuiz(found);
          }
        } else {
          setPortalNotice(`The exam "${found.title}" is currently unpublished or scheduled for a later date.`);
          syncUrl('/', true);
        }
      } else {
        setPortalNotice('The requested mock assessment is currently unavailable, unpublished, or does not exist.');
        syncUrl('/', true);
      }
    }
  }, [quizzes, pendingExamRouteId, isAdminAuthenticated]);

  // Handle browser back and forward navigation (popstate)
  useEffect(() => {
    if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    const handlePopState = () => {
      // If candidate is actively taking an exam, ExamRunner handles popstate & exit confirmation
      if (examPhaseRef.current === 'running') return;
      tabScrollPositionsRef.current[activeTabRef.current] = window.scrollY;
      forceScrollTopOnNextTabRef.current = false;
      applyRouteFromUrl();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [applyRouteFromUrl]);

  // Restore saved scroll position when returning to a visited tab, or scroll to top on fresh/footer navigation
  useEffect(() => {
    if (!hasMountedScrollEffectRef.current) {
      hasMountedScrollEffectRef.current = true;
      return;
    }
    const forceTop = forceScrollTopOnNextTabRef.current;
    forceScrollTopOnNextTabRef.current = false;
    const targetY = forceTop ? 0 : (tabScrollPositionsRef.current[activeTab] ?? 0);
    const rafId = window.requestAnimationFrame(() => {
      window.scrollTo({ top: targetY, left: 0, behavior: 'instant' as ScrollBehavior });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeTab]);

  // Always start ExamRunner and ExamResultView cleanly from top of page
  useEffect(() => {
    if (examPhase === 'running' || examPhase === 'results') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [examPhase]);

  // Dynamic Document Title and SEO Canonical Tag based on current active view/exam
  useEffect(() => {
    if (examPhase === 'running' && selectedQuiz) {
      document.title = `[Live CBT] ${selectedQuiz.title} | Evalnium`;
    } else if (examPhase === 'instructions' && selectedQuiz) {
      document.title = `Exam: ${selectedQuiz.title} | Evalnium`;
    } else if (examPhase === 'results' && selectedQuiz) {
      document.title = `Scorecard: ${selectedQuiz.title} | Evalnium`;
    } else if (activeTab === 'admin') {
      document.title = 'Admin Assessment Studio | Evalnium';
    } else if (activeTab === 'dashboard') {
      document.title = 'Candidate Dashboard & Performance | Evalnium';
    } else if (activeTab === 'leaderboard') {
      document.title = 'Rankings & Leaderboard | Evalnium';
    } else if (activeTab === 'doubts') {
      document.title = 'Doubts & Discussion Hub | Evalnium';
    } else if (activeTab === 'saved') {
      document.title = 'Student Revision Bank & Saved Questions | Evalnium';
    } else if (activeTab === 'resources') {
      document.title = 'LIS Books, UGC NET Syllabus & Study Guides | Evalnium';
    } else if (activeTab === 'jobs') {
      document.title = 'LIS Jobs, Librarian Vacancies, Traineeships & Conferences | Evalnium';
    } else if (activeTab === 'pyq') {
      document.title = activePyqSlug && activePyqSlug !== 'all'
        ? `${activePyqSlug.toUpperCase()} LIS Previous Year Question Papers (PYQs) | Evalnium`
        : 'Year-Wise LIS Previous Year Question Papers (2023–2026) | Evalnium';
    } else if (activeTab === 'tools') {
      document.title = activeTool === 'chrono-atlas'
        ? 'LIS Chrono Atlas & 19 Indian Public Library Acts Table | Evalnium'
        : activeTool === 'marc-ddc-finder'
          ? 'MARC 21 Fields, DDC 23rd Edition & Colon PMEST Finder | Evalnium'
          : activeTool === 'ugc-net-cutoff'
            ? 'UGC NET LIS (Code 59) Year-Wise Cutoff Marks & Trends | Evalnium'
            : 'Indian Govt LIS Experience & DoPT Age-Relaxation Calculator | Evalnium';
    } else if (activeTab === 'about') {
      document.title = 'About Evalnium Assessment Portal | Evalnium';
    } else if (activeTab === 'terms') {
      document.title = 'Terms & Conditions | Evalnium Assessment Portal';
    } else if (activeTab === 'privacy') {
      document.title = 'Privacy Policy | Evalnium Assessment Portal';
    } else {
      document.title = 'Evalnium | Library & Information Science Mock Test & Study Portal';
    }

    // Dynamic Canonical Link & Meta Description
    try {
      let canonical = document.querySelector("link[rel='canonical']") as HTMLLinkElement | null;
      if (!canonical) {
        canonical = document.createElement('link');
        canonical.rel = 'canonical';
        document.head.appendChild(canonical);
      }
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://evalnium.com';
      let path = '/';
      let metaDescText = 'Evalnium is India\'s dedicated Mock Test & Study Portal for Library & Information Science competitive examinations.';

      if (selectedQuiz && (examPhase === 'instructions' || examPhase === 'running' || examPhase === 'results')) {
        path = `/exam/${encodeURIComponent(selectedQuiz.slug || selectedQuiz.id)}`;
        metaDescText = `${selectedQuiz.title} - ${selectedQuiz.questionCount ?? selectedQuiz.questions?.length ?? 0} MCQs · ${selectedQuiz.timeLimitMinutes > 0 ? `${selectedQuiz.timeLimitMinutes} Mins` : 'Untimed'} · Topic: ${selectedQuiz.topic}. Authentic CBT practice test with instant scorecards on Evalnium.`;
      } else if (activeTab === 'leaderboard') {
        path = '/rankings';
        metaDescText = 'Explore real-time state and national competitive rankings, candidate percentiles, and completion speeds on Evalnium.';
      } else if (activeTab === 'doubts') {
        path = '/doubts';
        metaDescText = 'Participate in the Library and Information Science community doubts hub, discuss answer keys, and learn with peers.';
      } else if (activeTab === 'resources') {
        path = '/resources';
        metaDescText = 'Complete UGC NET/JRF Library & Information Science syllabus (Units 1–10), KVS/NVS Librarian guides, recommended LIS books, and free CBT mock tests on Evalnium.';
      } else if (activeTab === 'jobs') {
        path = activeJobSlug ? `/jobs/${encodeURIComponent(activeJobSlug)}` : '/jobs';
        metaDescText = 'Latest Library & Information Science (LIS) jobs in India: IIT/NIT/Central University Librarian vacancies, Library Trainee internships, walk-in interviews, admissions, and LIS conferences.';
      } else if (activeTab === 'tools') {
        path = activeTool ? `/tools/${activeTool}` : '/tools';
        metaDescText = 'Free LIS utilities: Indian Govt Experience & DoPT Age-Relaxation Calculator, Interactive LIS Chrono Atlas (19 Library Acts), and MARC 21 / DDC 23rd Edition lookup on Evalnium.';
      } else if (activeTab === 'about') {
        path = '/about';
        metaDescText = 'Learn about Evalnium — authentic NTA-style CBT exam simulation and document-to-MCQ studio for LIS aspirants.';
      } else if (activeTab === 'saved') {
        path = '/saved';
        metaDescText = 'Access your personal revision bank, review bookmarked questions, and master tricky library science concepts.';
      } else if (activeTab === 'dashboard') {
        path = '/dashboard';
        metaDescText = 'Track your exam attempts, accuracy strike-rates, subject performance breakdown, and learning streaks.';
      } else if (activeTab === 'terms') {
        path = '/terms';
        metaDescText = 'Terms and Conditions for using Evalnium, an independent Library & Information Science (LIS) mock test and study portal.';
      } else if (activeTab === 'privacy') {
        path = '/privacy';
        metaDescText = 'Privacy Policy for Evalnium Assessment Portal explaining account data collection, session cookies, leaderboard visibility, and learner security.';
      }

      canonical.href = `${origin}${path}`;

      let metaDesc = document.querySelector("meta[name='description']") as HTMLMetaElement | null;
      if (!metaDesc) {
        metaDesc = document.createElement('meta');
        metaDesc.name = 'description';
        document.head.appendChild(metaDesc);
      }
      metaDesc.content = metaDescText;
    } catch { }
  }, [examPhase, selectedQuiz, activeTab, activeTool]);

  const handleTabChange = (
    tab: 'user' | 'pyq' | 'dashboard' | 'leaderboard' | 'doubts' | 'resources' | 'jobs' | 'tools' | 'about' | 'saved' | 'terms' | 'privacy' | 'admin',
    skipUrlSync = false,
    options?: { scrollToTop?: boolean }
  ) => {
    // Clicking the already-active tab smoothly scrolls back to top
    if (tab === activeTabRef.current && examPhaseRef.current === 'catalog') {
      if (tab === 'jobs') setActiveJobSlug(null);
      window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
      return;
    }

    // Save current tab's scroll position before switching so Browser Back/Forward lands in the exact same spot;
    // forward Navbar/Footer navigation always opens the target page cleanly at top (0px).
    tabScrollPositionsRef.current[activeTabRef.current] = window.scrollY;
    forceScrollTopOnNextTabRef.current = options?.scrollToTop !== false;

    if (tab === 'admin') {
      if (currentUser && currentUser.role !== 'admin') {
        return;
      }
      if (!isAdminAuthenticated) {
        setShowAdminLockModal(true);
      } else {
        setActiveTab('admin');
        syncUrl('/#/admin');
      }
    } else {
      if (window.location.hash.toLowerCase() === '#/admin' || window.location.hash.toLowerCase() === '#/admin/') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      if (tab === 'user') {
        setActiveTab('user');
        setActiveJobSlug(null);
        setExamPhase('catalog');
        setSelectedQuiz(null);
        if (!skipUrlSync) syncUrl('/');
      } else if (tab === 'saved') {
        setDashboardInitialTab('saved');
        setActiveTab('dashboard');
        if (!skipUrlSync) syncUrl('/dashboard');
      } else {
        if (tab === 'dashboard') setDashboardInitialTab('overview');
        setActiveTab(tab);
        if (tab === 'jobs') setActiveJobSlug(null);
        if (!skipUrlSync) syncUrl(getPathForTab(tab));
      }
    }
  };

  const handleUnlockAdmin = () => {
    setShowAdminLockModal(false);
    setActiveTab('admin');
    syncUrl('/#/admin');
  };

  const handleAdminLogout = () => {
    logoutAdmin();
    setActiveTab('user');
    syncUrl('/', true);
  };

  const handleSaveQuiz = async (quiz: Quiz) => {
    const updated = saveQuiz(quiz, true);
    setQuizzes(updated);
    quizzesRef.current = updated;
    await saveQuizToCloud(quiz);
    await refreshDataFromMySQL({ bypassBootstrap: true });
  };

  const handleDeleteQuiz = (id: string) => {
    const updated = deleteQuiz(id);
    setQuizzes(updated);
    quizzesRef.current = updated;
    refreshDataFromMySQL({ bypassBootstrap: true });
  };

  const handleTogglePublish = async (quiz: Quiz) => {
    const nextState = !quiz.isPublished;
    const updatedQuiz = { ...quiz, isPublished: nextState };

    // 1. Immediate optimistic UI update
    setQuizzes(prev => prev.map(q => q.id === quiz.id ? updatedQuiz : q));
    saveQuiz(updatedQuiz);

    // 2. Persist directly to MySQL in background
    await toggleQuizPublishInCloud(quiz.id, nextState);

    // 3. Re-sync directly from MySQL (bypassing /api/bootstrap cache)
    await refreshDataFromMySQL({ bypassBootstrap: true });
  };

  const handleToggleGuestDemo = async (quiz: Quiz) => {
    const nextDemo = !quiz.isGuestDemo;
    setQuizzes(prev => prev.map(q => q.id === quiz.id ? { ...q, isGuestDemo: nextDemo } : q));
    try {
      const res = await fetch(`/api/admin/quizzes/${encodeURIComponent(quiz.id)}/guest-demo`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ isGuestDemo: nextDemo }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not update Free Guest Demo toggle.');
      toast.success(nextDemo ? `"${quiz.title}" is now an Open Free Demo Paper (no login required).` : `Disabled Free Demo mode for "${quiz.title}".`);
      await refreshDataFromMySQL({ bypassBootstrap: true });
    } catch (err: any) {
      toast.error(err.message || 'Failed to update guest demo status.');
      setQuizzes(prev => prev.map(q => q.id === quiz.id ? { ...q, isGuestDemo: !nextDemo } : q));
    }
  };

  const handleSaveAnnouncement = (ann: Announcement) => {
    const existingIndex = announcements.findIndex(a => a.id === ann.id);
    let updated: Announcement[];
    if (existingIndex >= 0) {
      updated = [...announcements];
      updated[existingIndex] = ann;
    } else {
      updated = [ann, ...announcements];
    }
    setAnnouncements(updated);
    localStorage.setItem(ANNOUNCEMENTS_KEY, JSON.stringify(updated));
    saveAnnouncementToCloud(ann);
  };

  const handleToggleAnnouncement = (id: string, nextActiveState: boolean) => {
    const target = announcements.find(a => a.id === id);
    if (!target) return;
    const updated = { ...target, isActive: nextActiveState };
    handleSaveAnnouncement(updated);
  };

  const handleDeleteAnnouncement = (id: string) => {
    const updated = announcements.filter(a => a.id !== id);
    setAnnouncements(updated);
    localStorage.setItem(ANNOUNCEMENTS_KEY, JSON.stringify(updated));
    deleteAnnouncementFromCloud(id);
  };

  // Exam handlers
  const handleSelectQuiz = async (quiz: Quiz) => {
    if (quiz.hasAccessCode || quiz.accessCode) {
      setPendingPasscodeQuiz(quiz);
      setPasscodeInput('');
      setPasscodeError('');
      syncUrl(`/exam/${encodeURIComponent(quiz.id)}`, false, true);
      return;
    }

    let resolvedQuiz = quiz;
    const totalCount = resolvedQuiz.questionCount ?? resolvedQuiz.questions.length;
    if (totalCount === 0) {
      // Re-fetch from server in case the scheduled unlock time just passed while user was waiting on the page
      const refreshedQuizzes = await syncQuizzesFromMySQL().catch(() => null);
      if (refreshedQuizzes) {
        setQuizzes(refreshedQuizzes);
        const freshMatch = refreshedQuizzes.find((q) => q.id === quiz.id);
        if (freshMatch) {
          resolvedQuiz = freshMatch;
        }
      }
    }

    if ((resolvedQuiz.questionCount ?? resolvedQuiz.questions.length) === 0) {
      setPortalNotice(`"${resolvedQuiz.title}" is not open yet. Please check its scheduled start time.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setPortalNotice(null);
    proceedWithQuizStart(resolvedQuiz);
  };

  const proceedWithQuizStart = (quiz: Quiz) => {
    setSelectedQuiz(quiz);
    setActiveTab('user');
    examPhaseRef.current = 'instructions';
    setExamPhase('instructions');
    syncUrl(`/exam/${encodeURIComponent(quiz.slug || quiz.id)}`, false, true);
  };

  const handleVerifyGlobalPasscode = async () => {
    if (!pendingPasscodeQuiz || isVerifyingPasscode) return;
    const entered = passcodeInput.trim();
    if (!entered) {
      setPasscodeError('Please enter the exam passcode.');
      return;
    }

    setIsVerifyingPasscode(true);
    try {
      const res = await fetch(`/api/quizzes/${encodeURIComponent(pendingPasscodeQuiz.id)}/verify-access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ passcode: entered }),
      });

      if (res.ok) {
        const targetId = pendingPasscodeQuiz.id;
        let unlockedQuiz = pendingPasscodeQuiz;
        const refreshedQuizzes = await syncQuizzesFromMySQL();
        if (refreshedQuizzes) {
          setQuizzes(refreshedQuizzes);
          const freshMatch = refreshedQuizzes.find(q => q.id === targetId);
          if (freshMatch) {
            unlockedQuiz = freshMatch;
          }
        }
        proceedWithQuizStart(unlockedQuiz);
        setPendingPasscodeQuiz(null);
      } else {
        const errData = await res.json().catch(() => ({}));
        setPasscodeError(errData.error || 'Incorrect Passcode. Please try again.');
      }
    } catch {
      setPasscodeError('Unable to verify passcode right now. Please try again.');
    } finally {
      setIsVerifyingPasscode(false);
    }
  };

  const handleSelectQuizById = (quizId: string) => {
    const target = quizzes.find(q => q.id === quizId);
    if (target) {
      handleSelectQuiz(target);
    } else {
      setPortalNotice('The requested mock assessment is currently unavailable, unpublished, or does not exist.');
    }
  };

  const handleStartExam = async (name: string) => {
    setCandidateName(name || currentUser?.name || 'Candidate');
    if (selectedQuiz && selectedQuiz.questions.length === 0) {
      const { questions, error } = await fetchQuizPaperFromCloud(selectedQuiz.id);
      if (!questions || questions.length === 0) {
        setPortalNotice(error || 'Unable to load exam questions. Please check exam schedule or sign in again.');
        setExamPhase('catalog');
        return;
      }
      setSelectedQuiz({ ...selectedQuiz, questions });
    }
    examPhaseRef.current = 'running';
    setExamPhase('running');
    if (selectedQuiz) {
      syncUrl(`/exam/${encodeURIComponent(selectedQuiz.id)}`);
    }
  };

  const handleFinishExam = async (clientResult: QuizAttemptResult): Promise<boolean> => {
    // Guest Demo Mode (Admin-designated Free Open Demo Paper): server-grade without requiring login
    if (!currentUser && selectedQuiz?.isGuestDemo) {
      try {
        const res = await fetch('/api/public/demo-grade', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            quizId: clientResult.quizId,
            candidateName: clientResult.candidateName || 'Guest Aspirant',
            userAnswers: clientResult.userAnswers,
            timeSpentSeconds: clientResult.timeSpentSeconds,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success || !data.result) {
          setPortalNotice(data.error || 'Unable to grade guest demo paper right now. Please sign in or retry.');
          return false;
        }
        try {
          localStorage.removeItem(`evalnium_live_exam_${candidateName || 'guest'}_${clientResult.quizId}`);
          localStorage.removeItem(`evalnium_live_exam_guest_${clientResult.quizId}`);
          localStorage.removeItem(`evalnium_live_exam_${clientResult.quizId}`);
        } catch { }
        if (Array.isArray(data.questions) && data.questions.length > 0) {
          setSelectedQuiz((prev) => (prev && prev.id === selectedQuiz.id ? { ...prev, questions: data.questions } : prev));
        }
        setIsGuestDemoResult(true);
        setLastResult(data.result);
        examPhaseRef.current = 'results';
        setExamPhase('results');
        syncUrl(`/exam/${encodeURIComponent(selectedQuiz.slug || selectedQuiz.id)}`);
        return true;
      } catch {
        setPortalNotice('Network error while grading demo paper. Please try submitting again.');
        return false;
      }
    }

    setIsGuestDemoResult(false);
    // Get the official server-graded score first. During non-practice exams the browser has no
    // answer key, so its own score is 0 and must never be shown to the candidate.
    const { result, synced, error } = await submitResultToServer(clientResult);
    if (!synced && clientResult.clientScoreUnavailable) {
      setPortalNotice(
        error || 'Unable to submit your exam to the server. Your answers are safely saved — please check your internet connection or sign in again and re-submit.'
      );
      return false;
    }
    try {
      // Must match ExamRunner's sessionKey: evalnium_live_exam_${email || candidateName || 'guest'}_${quizId}
      localStorage.removeItem(`evalnium_live_exam_${currentUser?.email || candidateName || 'guest'}_${clientResult.quizId}`);
      // Legacy (pre user-scoped) key
      localStorage.removeItem(`evalnium_live_exam_${clientResult.quizId}`);
    } catch { }
    const updatedHistory = saveResult(result, { skipCloudSync: synced });
    setAttemptsHistory(updatedHistory);
    setLastResult(result);
    examPhaseRef.current = 'results';
    setExamPhase('results');
    if (selectedQuiz) {
      syncUrl(`/exam/${encodeURIComponent(selectedQuiz.slug || selectedQuiz.id)}`);
      if (!selectedQuiz.enablePracticeMode && !selectedQuiz.hideResultQuestions) {
        const { questions } = await fetchQuizReviewFromCloud(selectedQuiz.id);
        if (questions && questions.length > 0) {
          setSelectedQuiz((prev) => (prev && prev.id === selectedQuiz.id ? { ...prev, questions } : prev));
        }
      }
    }
    return true;
  };

  const handleRetakeExam = () => {
    if (!selectedQuiz) return;
    const maxAllowed = selectedQuiz.quizType === 'live_contest' ? 1 : (selectedQuiz.maxAttempts || 0);
    if (maxAllowed > 0) {
      const targetEmail = (currentUser?.email || '').toLowerCase().trim();
      const targetName = (currentUser?.name || candidateName || '').toLowerCase().trim();
      const used = attemptsHistory.filter((r) => {
        if (r.quizId !== selectedQuiz.id) return false;
        if (targetEmail && r.candidateEmail) return r.candidateEmail.toLowerCase().trim() === targetEmail;
        return Boolean(targetName) && r.candidateName.toLowerCase().trim() === targetName;
      }).length;
      if (used >= maxAllowed) {
        setPortalNotice(`Attempt limit reached (${used}/${maxAllowed}) for "${selectedQuiz.title}".`);
        setExamPhase('catalog');
        examPhaseRef.current = 'catalog';
        syncUrl('/');
        return;
      }
    }
    // Drop the reviewed questions (which include the answer key) so the retake
    // re-fetches a fresh, answer-free paper from the server.
    if (!selectedQuiz.enablePracticeMode) {
      setSelectedQuiz({ ...selectedQuiz, questions: [] });
    }
    examPhaseRef.current = 'instructions';
    setExamPhase('instructions');
    syncUrl(`/exam/${encodeURIComponent(selectedQuiz.id)}`);
  };

  const handleGoHome = () => {
    examPhaseRef.current = 'catalog';
    setSelectedQuiz(null);
    setLastResult(null);
    setExamPhase('catalog');
    syncUrl('/');
  };

  const handleCandidateLogout = () => {
    examPhaseRef.current = 'catalog';
    setSelectedQuiz(null);
    setLastResult(null);
    setExamPhase('catalog');
    setActiveTab('user');
    syncUrl('/');
  };

  const candidateVisibleQuizzes = quizzes.filter(q => {
    if (!q.isPublished) return false;
    if (q.publishAt) {
      const pubMs = parseISTDateMs(q.publishAt);
      if (!isNaN(pubMs) && pubMs > 0 && Date.now() < pubMs) return false;
    }
    if (q.allowedEmails && q.allowedEmails.length > 0) {
      if (!currentUser || !currentUser.email) return false;
      const lowerEmails = q.allowedEmails.map(e => e.toLowerCase());
      if (!lowerEmails.includes(currentUser.email.toLowerCase())) {
        return false;
      }
    }
    return true;
  });

  const isExamRunning = activeTab === 'user' && examPhase === 'running';

  if (isRetroMode && activeTab !== 'admin') {
    return (
      <>
        <Suspense fallback={<div style={{ padding: '20px', fontFamily: 'Georgia, serif' }}>Loading Plain Text Mode...</div>}>
          <RetroPortalView
            quizzes={candidateVisibleQuizzes}
            attemptsHistory={attemptsHistory}
            onAttemptsUpdated={setAttemptsHistory}
            currentUser={currentUser}
            onRequireAuth={() => setShowAuthModal(true)}
          />
        </Suspense>
        {showAuthModal && (
          <Suspense fallback={null}>
            <AuthModal
              isOpen={showAuthModal}
              onClose={() => setShowAuthModal(false)}
              onSuccess={() => setShowAuthModal(false)}
            />
          </Suspense>
        )}
      </>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#f5f6f8] text-slate-900 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      {!isExamRunning && (
        <Navbar
          activeTab={activeTab}
          setActiveTab={handleTabChange}
          isAdminAuthenticated={isAdminAuthenticated}
          onAdminLogout={handleAdminLogout}
          onCandidateLogout={handleCandidateLogout}
          totalQuizzesCount={candidateVisibleQuizzes.length}
          onOpenRevisionHub={() => handleTabChange('saved')}
        />
      )}

      <main id="main-content" className={`sm:flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 ${isExamRunning ? 'pt-0 pb-6' : 'pt-3 sm:pt-6 pb-5 sm:pb-8 space-y-4 sm:space-y-6'}`}>
        {portalNotice && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 flex items-center justify-between gap-3">
            <span>{portalNotice}</span>
            <button
              type="button"
              onClick={() => setPortalNotice(null)}
              className="text-amber-700 hover:text-amber-950 font-semibold cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Header Ad Strip - Only visible for candidates outside live exam */}
        {activeTab !== 'admin' && !isExamRunning && (
          <HeaderAdBanner quizzes={candidateVisibleQuizzes} onSelectQuiz={handleSelectQuiz} className="w-full" containerClassName="w-full" />
        )}

        <Suspense fallback={<PageTabSkeleton />}>
          {visitedTabs.has('admin') && isAdminAuthenticated && (!currentUser || currentUser.role === 'admin') && (
            <div className={activeTab === 'admin' ? '' : 'hidden'}>
              <AdminDashboard
                quizzes={quizzes}
                announcements={announcements}
                isActive={activeTab === 'admin'}
                catalogDisplaySettings={catalogDisplaySettings}
                onUpdateCatalogDisplaySettings={handleUpdateCatalogDisplaySettings}
                onSaveQuiz={handleSaveQuiz}
                onDeleteQuiz={handleDeleteQuiz}
                onTogglePublish={handleTogglePublish}
                onToggleGuestDemo={handleToggleGuestDemo}
                onSaveAnnouncement={handleSaveAnnouncement}
                onDeleteAnnouncement={handleDeleteAnnouncement}
                onLogout={handleAdminLogout}
              />
            </div>
          )}

          {/* Keep visited student tabs mounted with `hidden` for 0ms instant switching — strictly keyed per user to prevent cross-account state leaks */}
          {visitedTabs.has('dashboard') && (
            <div className={activeTab === 'dashboard' ? '' : 'hidden'}>
              <CandidateDashboard
                key={currentUser?.uid || currentUser?.email || 'guest'}
                quizzes={candidateVisibleQuizzes}
                attemptsHistory={attemptsHistory}
                onSelectQuiz={handleSelectQuiz}
                onNavigateToCatalog={() => handleTabChange('user')}
                onRequireAuth={() => setShowAuthModal(true)}
                onNavigateToDoubts={() => handleTabChange('doubts')}
                onOpenJob={(slug) => {
                  setActiveJobSlug(slug);
                  setActiveTab('jobs');
                  syncUrl(`/jobs/${encodeURIComponent(slug)}`);
                }}
                initialHubTab={dashboardInitialTab}
                initialInterviewPost={dashboardInterviewPost}
              />
            </div>
          )}

          {visitedTabs.has('leaderboard') && (
            <div className={activeTab === 'leaderboard' ? '' : 'hidden'}>
              <LeaderboardView
                quizzes={quizzes}
                attemptsHistory={attemptsHistory}
                onNavigateToCatalog={() => handleTabChange('user')}
              />
            </div>
          )}

          {visitedTabs.has('doubts') && (
            <div className={activeTab === 'doubts' ? '' : 'hidden'}>
              <DoubtsHubView
                quizzes={candidateVisibleQuizzes}
                onSelectQuiz={handleSelectQuiz}
                onNavigateToCatalog={() => handleTabChange('user')}
                onRequireAuth={() => setShowAuthModal(true)}
              />
            </div>
          )}

          {visitedTabs.has('resources') && (
            <div className={activeTab === 'resources' ? '' : 'hidden'}>
              <LisResourcesPage
                quizzes={candidateVisibleQuizzes}
                attemptsHistory={attemptsHistory}
                onSelectQuiz={(q) => {
                  setActiveTab('user');
                  handleSelectQuiz(q);
                }}
                onBrowseAllExams={() => handleTabChange('user')}
                onViewHistory={() => handleTabChange('dashboard')}
                onRequireAuth={() => setShowAuthModal(true)}
              />
            </div>
          )}

          {visitedTabs.has('jobs') && (
            <div className={activeTab === 'jobs' ? '' : 'hidden'}>
              <LisJobsPage
                initialSlug={activeJobSlug}
                initialStateFilter={activeJobStateFilter}
                initialQualificationFilter={activeJobQualFilter}
                quizzes={candidateVisibleQuizzes}
                onSelectQuiz={(q) => {
                  setActiveTab('user');
                  handleSelectQuiz(q);
                }}
                onSyncJobUrl={(slug) => {
                  setActiveJobSlug(slug);
                  syncUrl(slug ? `/jobs/${encodeURIComponent(slug)}` : '/jobs');
                }}
                onRequireAuth={() => setShowAuthModal(true)}
                onPracticeMockInterview={(postLabel) => {
                  setDashboardInterviewPost(postLabel);
                  setDashboardInitialTab('interview');
                  setActiveTab('dashboard');
                  syncUrl('/dashboard');
                }}
              />
            </div>
          )}

          {visitedTabs.has('pyq') && (
            <div className={activeTab === 'pyq' ? '' : 'hidden'}>
              <PyqHubPage
                quizzes={candidateVisibleQuizzes}
                attemptsHistory={attemptsHistory}
                initialSlug={activePyqSlug}
                onSelectQuiz={handleSelectQuiz}
                onSlugChange={(slug) => {
                  setActivePyqSlug(slug);
                  syncUrl(slug && slug !== 'all' ? `/pyq/${encodeURIComponent(slug)}` : '/pyq');
                }}
                onOpenCutoffTool={() => {
                  setActiveTool('ugc-net-cutoff');
                  setActiveTab('tools');
                  syncUrl('/tools/ugc-net-cutoff');
                }}
              />
            </div>
          )}

          {visitedTabs.has('tools') && (
            <div className={activeTab === 'tools' ? '' : 'hidden'}>
              <LisToolsPage
                initialTool={activeTool}
                onToolChange={(tool) => {
                  setActiveTool(tool);
                  syncUrl(`/tools/${tool}`);
                }}
                onLaunchSubtopicPractice={(topic) => {
                  handleTabChange('user', false, { scrollToTop: true });
                  setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('evalnium:launch-topic-practice', { detail: { topic, source: 'tools_hub' } }));
                  }, 100);
                }}
              />
            </div>
          )}

          {visitedTabs.has('about') && (
            <div className={activeTab === 'about' ? '' : 'hidden'}>
              <AboutPage
                onNavigateToCatalog={() => handleTabChange('user')}
              />
            </div>
          )}

          {(activeTab === 'terms' || activeTab === 'privacy') && (
            <LegalPolicyPage
              docType={activeTab}
              onNavigateToCatalog={() => handleTabChange('user')}
              onSwitchDoc={(nextDoc) => handleTabChange(nextDoc)}
            />
          )}

          {/* Home catalog stays mounted during catalog & instructions overlay (and when browsing other tabs) for 0ms return & preserved folder state */}
          {(examPhase === 'catalog' || examPhase === 'instructions') && (
            <div className={activeTab === 'user' ? '' : 'hidden'}>
              <AnnouncementBanner
                announcements={announcements}
                onSelectQuizById={handleSelectQuizById}
              />

              <TopicCatalog
                quizzes={candidateVisibleQuizzes}
                attemptsHistory={attemptsHistory}
                isLoading={isLoadingQuizzes}
                catalogDisplaySettings={catalogDisplaySettings}
                onSelectQuiz={handleSelectQuiz}
                onRequireAuth={() => setShowAuthModal(true)}
                onOpenPyqHub={() => {
                  setActivePyqSlug('all');
                  handleTabChange('pyq', false, { scrollToTop: true });
                }}
              />
            </div>
          )}

          {activeTab === 'user' && examPhase === 'instructions' && selectedQuiz && (
            <QuizInstructionsModal
              quiz={selectedQuiz}
              defaultCandidateName={currentUser?.name || candidateName}
              attemptsUsed={
                currentUser
                  ? attemptsHistory.filter((r) => {
                    if (r.quizId !== selectedQuiz.id) return false;
                    if (currentUser.email && r.candidateEmail) {
                      return r.candidateEmail.toLowerCase().trim() === currentUser.email.toLowerCase().trim();
                    }
                    return Boolean(currentUser.name && r.candidateName.toLowerCase().trim() === currentUser.name.toLowerCase().trim());
                  }).length
                  : 0
              }
              onStartExam={handleStartExam}
              onCancel={() => {
                examPhaseRef.current = 'catalog';
                setExamPhase('catalog');
                setSelectedQuiz(null);
                syncUrl('/', true, true);
              }}
              onRequireAuth={() => setShowAuthModal(true)}
            />
          )}

          {activeTab === 'user' && examPhase === 'running' && selectedQuiz && (
            <ExamRunner
              quiz={selectedQuiz}
              candidateName={candidateName}
              onFinishExam={handleFinishExam}
              onExitExam={handleGoHome}
            />
          )}

          {activeTab === 'user' && examPhase === 'results' && lastResult && selectedQuiz && (
            <ExamResultView
              result={lastResult}
              quiz={selectedQuiz}
              onRetake={handleRetakeExam}
              onGoHome={handleGoHome}
              isGuestDemoResult={isGuestDemoResult}
              onRequireAuth={() => setShowAuthModal(true)}
            />
          )}
        </Suspense>
      </main>

      {showAdminLockModal && (
        <Suspense fallback={null}>
          <AdminLockModal
            onUnlock={handleUnlockAdmin}
            onCancel={() => {
              setShowAdminLockModal(false);
              clearAdminUrlTrigger();
            }}
          />
        </Suspense>
      )}

      {showRevisionHubModal && (
        <Suspense fallback={null}>
          <RevisionHubModal
            isOpen={showRevisionHubModal}
            onClose={() => setShowRevisionHubModal(false)}
          />
        </Suspense>
      )}

      {showAuthModal && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={showAuthModal}
            onClose={() => setShowAuthModal(false)}
            onSuccess={() => setShowAuthModal(false)}
          />
        </Suspense>
      )}

      {showCompleteProfileModal && (
        <Suspense fallback={null}>
          <EditProfileModal
            isOpen={showCompleteProfileModal}
            onClose={() => setShowCompleteProfileModal(false)}
            isOnboarding
          />
        </Suspense>
      )}

      {pendingPasscodeQuiz && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200 my-auto">
            <div className="bg-rose-50 border-b border-rose-100 p-5 sm:p-6 flex flex-col items-center justify-center text-center">
              <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-xs border border-rose-200 mb-3">
                <svg className="w-6 h-6 text-rose-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
              </div>
              <h3 className="text-base sm:text-lg font-black text-slate-900">Protected Exam</h3>
              <p className="text-xs font-semibold text-slate-600 mt-1 break-words max-w-xs">{pendingPasscodeQuiz.title}</p>
            </div>

            <div className="p-6 space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 uppercase">Enter Access Passcode</label>
                <input
                  type="password"
                  value={passcodeInput}
                  onChange={(e) => {
                    setPasscodeInput(e.target.value);
                    setPasscodeError('');
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && handleVerifyGlobalPasscode()}
                  className="w-full p-3 rounded-xl border border-slate-200 focus:outline-none focus:border-rose-500 font-mono text-center tracking-widest text-lg"
                  placeholder="••••••••"
                  autoFocus
                />
                {passcodeError && (
                  <p className="text-xs font-bold text-rose-600 text-center">{passcodeError}</p>
                )}
              </div>

              <div className="flex space-x-3 pt-2">
                <button
                  onClick={() => {
                    if (isVerifyingPasscode) return;
                    setPendingPasscodeQuiz(null);
                    syncUrl('/', true, true);
                  }}
                  disabled={isVerifyingPasscode}
                  className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleVerifyGlobalPasscode}
                  disabled={isVerifyingPasscode}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-bold transition-colors cursor-pointer"
                >
                  {isVerifyingPasscode ? 'Verifying...' : 'Unlock & Start'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {!isExamRunning && activeTab !== 'admin' && (
        <HeaderAdBanner
          quizzes={candidateVisibleQuizzes}
          onSelectQuiz={handleSelectQuiz}
          slotType="footer_ad"
          className="w-full"
          containerClassName="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pb-6"
        />
      )}

      {!isExamRunning && (
        <footer className="bg-white border-t border-slate-200 pt-5 pb-16 md:pt-8 md:pb-10 text-slate-500">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5 md:space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-12 gap-x-6 gap-y-5 lg:gap-8">
              {/* Column 1: Brand, Live Status & Community Actions */}
              <div className="col-span-2 lg:col-span-5 min-w-0 space-y-2.5 md:space-y-3 pb-4 border-b border-slate-100 lg:pb-0 lg:border-b-0">
                <div className="flex flex-wrap items-center justify-between sm:justify-start gap-x-3 gap-y-2">
                  <a
                    href="/"
                    onClick={(e) => { e.preventDefault(); handleTabChange('user'); }}
                    className="inline-flex items-center focus:outline-none cursor-pointer shrink-0"
                    aria-label="Go to Evalnium home"
                  >
                    <EvalniumLogo size="sm" showSubtext={true} lazy={true} />
                  </a>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-600 bg-slate-50 border border-slate-200 px-2.5 py-0.5 rounded-full tabular-nums shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    <span>{activeVisitorsCount || 1} active</span>
                    <span className="text-slate-300">·</span>
                    <span>{totalVisitors ? totalVisitors.toLocaleString() : '—'} visits</span>
                  </span>
                </div>
                <p className="hidden md:block text-xs text-slate-500 leading-relaxed max-w-md">
                  Free NTA-Style CBT Mock Tests, Mistake Notebook, Study Resources &amp; Librarian Job Alerts for UGC NET, KVS/NVS, DSSSB &amp; State SET.
                </p>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  <a
                    href="https://forms.gle/VCGQKcT5yAuYNkrg6"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200/80 hover:bg-blue-100 text-[11.5px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Submit Papers</span>
                    <span aria-hidden="true" className="text-blue-400">↗</span>
                  </a>
                  <a
                    href="https://forms.gle/r1K6pgTie8TaiyYG8"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200/70 text-[11.5px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Feedback</span>
                    <span aria-hidden="true" className="text-slate-400">↗</span>
                  </a>
                </div>
              </div>

              {/* Column 2: Study & Assessments */}
              <div className="col-span-1 lg:col-span-3 min-w-0 space-y-2.5">
                <h3 id="footer-exams-heading" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Exams &amp; Study
                </h3>
                <ul className="space-y-2 text-xs font-medium text-slate-600">
                  <li>
                    <a
                      href="/exams"
                      onClick={(e) => { e.preventDefault(); handleTabChange('user', false, { scrollToTop: true }); }}
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      Mock Test Catalog
                    </a>
                  </li>
                  <li>
                    <a
                      href="/topics"
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      Topic-Wise LIS MCQs
                    </a>
                  </li>
                  <li>
                    <a
                      href="/resources"
                      onClick={(e) => { e.preventDefault(); handleTabChange('resources', false, { scrollToTop: true }); }}
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      Syllabus &amp; Books
                    </a>
                  </li>
                  <li>
                    <a
                      href="/jobs"
                      onClick={(e) => { e.preventDefault(); handleTabChange('jobs', false, { scrollToTop: true }); }}
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      LIS Jobs &amp; Events
                    </a>
                  </li>
                  <li>
                    <a
                      href="/pyq"
                      onClick={(e) => { e.preventDefault(); setActivePyqSlug('all'); handleTabChange('pyq', false, { scrollToTop: true }); }}
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      Year-Wise PYQ Hub
                    </a>
                  </li>
                  <li>
                    <a
                      href="/tools"
                      onClick={(e) => { e.preventDefault(); handleTabChange('tools', false, { scrollToTop: true }); }}
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      LIS Free Tools Hub
                    </a>
                  </li>
                  <li>
                    <a
                      href="/jobs/rss.xml"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      RSS Feeds (Jobs &amp; Exams)
                    </a>
                  </li>
                  <li>
                    <a
                      href="/rankings"
                      onClick={(e) => { e.preventDefault(); handleTabChange('leaderboard', false, { scrollToTop: true }); }}
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      Candidate Rankings
                    </a>
                  </li>
                  <li>
                    <a
                      href="/doubts"
                      onClick={(e) => { e.preventDefault(); handleTabChange('doubts', false, { scrollToTop: true }); }}
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      Student Doubts Hub
                    </a>
                  </li>
                </ul>
              </div>

              {/* Column 3: Portal & Legal */}
              <div className="col-span-1 lg:col-span-4 min-w-0 space-y-2.5">
                <h3 id="footer-portal-heading" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Portal &amp; Legal
                </h3>
                <ul className="space-y-2 text-xs font-medium text-slate-600">
                  <li>
                    <a
                      href="/about"
                      onClick={(e) => { e.preventDefault(); handleTabChange('about', false, { scrollToTop: true }); }}
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      About Evalnium
                    </a>
                  </li>
                  <li>
                    <a
                      href="/terms"
                      onClick={(e) => { e.preventDefault(); handleTabChange('terms', false, { scrollToTop: true }); }}
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      Terms &amp; Conditions
                    </a>
                  </li>
                  <li>
                    <a
                      href="/privacy"
                      onClick={(e) => { e.preventDefault(); handleTabChange('privacy', false, { scrollToTop: true }); }}
                      className="hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      Privacy Policy
                    </a>
                  </li>
                  <li>
                    <a
                      href="mailto:evalniumlis@gmail.com"
                      aria-label="Contact Evalnium via email"
                      className="inline-flex flex-col hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      <span>Contact</span>
                      <span className="font-mono text-[10.5px] sm:text-[11px] text-slate-500 break-all">evalniumlis@gmail.com</span>
                    </a>
                  </li>
                  {isAdminAuthenticated && (!currentUser || currentUser.role === 'admin') && (
                    <li>
                      <button
                        type="button"
                        onClick={() => handleTabChange('admin')}
                        className="text-emerald-700 hover:text-emerald-800 font-semibold transition-colors cursor-pointer"
                      >
                        Admin Studio
                      </button>
                    </li>
                  )}
                </ul>
              </div>
            </div>

            {/* Bottom Copyright & Non-Affiliation Disclaimer */}
            <div className="border-t border-slate-100 pt-4 space-y-2.5">
              <div className="text-[11px] text-slate-400 text-left">
                © 2026 <strong className="font-semibold text-slate-600">Evalnium Portal</strong>. All Rights Reserved.
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed text-left bg-slate-50/70 border border-slate-100 rounded-lg px-3.5 pr-14 py-2.5">
                Evalnium is an independent educational quiz and practice platform and is not affiliated with or endorsed by NTA, UGC, or any government examination authority. Examination names and trademarks belong to their respective owners and are used strictly for educational identification.
              </p>
            </div>
          </div>
        </footer>
      )}

      <ScrollToTopButton />

      {/* Global Ctrl+K Quick-Jump Search Palette (Lazy-loaded only when opened) */}
      {quickSearchOpen && (
        <Suspense fallback={null}>
          <QuickSearchPalette
            isOpen={quickSearchOpen}
            onClose={() => setQuickSearchOpen(false)}
            quizzes={quizzes}
            onSelectQuiz={(quiz) => handleSelectQuiz(quiz)}
            onOpenJob={(slug) => {
              setActiveJobSlug(slug);
              handleTabChange('jobs', false, { scrollToTop: true });
              window.history.pushState({ path: `/jobs/${encodeURIComponent(slug)}` }, '', `/jobs/${encodeURIComponent(slug)}`);
            }}
            onNavigateTab={(tab) => handleTabChange(tab, false, { scrollToTop: true })}
            onLaunchSubtopic={(subtopic) => {
              handleTabChange('user', false, { scrollToTop: true });
              setTimeout(() => {
                window.dispatchEvent(new CustomEvent('evalnium:launch-topic-practice', { detail: { topic: subtopic, source: 'quick_search' } }));
              }, 80);
            }}
          />
        </Suspense>
      )}

      {/* Mobile App-Style Bottom Navigation Bar — LinkedIn/Instagram 20px icons + Evalnium Blue active indicator */}
      {!isExamRunning && activeTab !== 'admin' && (
        <nav
          aria-label="Mobile quick navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
        >
          <div className="grid grid-cols-5 h-14">
            {[
              { id: 'user' as const, label: 'Exams', icon: BookOpen, active: activeTab === 'user' },
              { id: 'dashboard' as const, label: 'Dashboard', icon: LayoutDashboard, active: activeTab === 'dashboard' || activeTab === 'saved' },
              { id: 'jobs' as const, label: 'Jobs', icon: Briefcase, active: activeTab === 'jobs' },
              { id: 'resources' as const, label: 'Resources', icon: Library, active: activeTab === 'resources' },
              { id: 'doubts' as const, label: 'Doubts', icon: MessageSquare, active: activeTab === 'doubts' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'dashboard') {
                    if (currentUser) {
                      setDashboardInitialTab('overview');
                      handleTabChange('dashboard', false, { scrollToTop: true });
                    } else {
                      setShowAuthModal(true);
                    }
                  } else {
                    handleTabChange(item.id, false, { scrollToTop: true });
                  }
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                  item.active ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {item.active && (
                  <span className="absolute top-0 inset-x-4 h-0.5 rounded-b-full bg-blue-700" />
                )}
                <item.icon className={`w-5 h-5 ${item.active ? 'stroke-[2.25]' : 'stroke-[1.8]'}`} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      <CookieConsentBanner
        onOpenPrivacy={() => setLegalDoc('privacy')}
        onOpenTerms={() => setLegalDoc('terms')}
      />

      {legalDoc && (
        <Suspense fallback={null}>
          <LegalPolicyModal docType={legalDoc} onClose={() => setLegalDoc(null)} />
        </Suspense>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <MainAppContent />
        <FeedbackHost />
      </AuthProvider>
    </ErrorBoundary>
  );
}
