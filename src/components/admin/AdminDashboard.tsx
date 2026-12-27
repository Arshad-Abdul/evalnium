import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import type { Quiz, ParseResult, QuizAttemptResult } from '../../types/quiz';
import type { Announcement } from '../../types/announcement';
import {
  type CatalogDisplaySettings,
  DEFAULT_CATALOG_DISPLAY_SETTINGS,
} from '../../types/catalogSettings';
import { ConfirmModal } from '../common/ConfirmModal';
import { confirmDialog, promptDialog, toast } from '../../utils/feedback';
import { Plus, Trash2, FileDown, Layers, Clock, Megaphone, BookOpen, Database, CheckCircle, Users, Edit, AlertCircle, CheckCircle2, WifiOff, Activity, ChevronDown, ChevronRight, Eye, EyeOff, Trophy, LogOut, Globe, Radio, Laptop, Smartphone, Monitor, ShieldCheck, UserCheck, Search, Filter, RefreshCw, Compass, MapPin, Download, Image as ImageIcon, BarChart2, Calendar, TrendingUp, History, Terminal, Mail, Phone, Briefcase, Building2, GraduationCap, KeyRound, Copy, ExternalLink, ShieldAlert, Bookmark, Share2, Check, X } from 'lucide-react';
import { getStoredResults, fetchResultsFromServer, fetchQuizPaperFromCloud } from '../../utils/storage';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

import { McqPreviewEditor } from './McqPreviewEditor';
import { CatalogDisplayManager } from './CatalogDisplayManager';
import { QotdManager } from './QotdManager';
import { MistakeNotebookManager } from './MistakeNotebookManager';
import { AiStudioManager } from './AiStudioManager';
import { SyllabusManager } from './SyllabusManager';
import { ExamCountdownManager } from './ExamCountdownManager';
import { LiveRemindersManager } from './LiveRemindersManager';
import { QuizPreviewModal } from './QuizPreviewModal';
import { StudentDoubtsManager } from './StudentDoubtsManager';
import { QuestionReportsManager } from './QuestionReportsManager';
import { LisToolsManager } from './LisToolsManager';
import { BannerManager } from './BannerManager';
import { AnnouncementManager } from './AnnouncementManager';
import { EmailManager } from './EmailManager';
import { ResourcesManager } from './ResourcesManager';
import { JobsManager } from './JobsManager';
import { AuditLogsManager } from './AuditLogsManager';

const QuizImporter = lazyWithRetry(() => import('./QuizImporter').then(m => ({ default: m.QuizImporter })));
const CandidateResponseModal = lazyWithRetry(() => import('./CandidateResponseModal').then(m => ({ default: m.CandidateResponseModal })));
const CandidateBookmarksModal = lazyWithRetry(() => import('./CandidateBookmarksModal').then(m => ({ default: m.CandidateBookmarksModal })));
export type AdminSubTab = 'overview' | 'import' | 'manage' | 'exam_responses' | 'candidates' | 'announcements' | 'mysql' | 'live' | 'users' | 'visitors' | 'banners' | 'catalog_display' | 'qotd' | 'mistakes' | 'ai_studio' | 'syllabus' | 'exam_countdowns' | 'live_reminders' | 'audit' | 'emails' | 'discussions' | 'question_reports' | 'lis_tools' | 'resources' | 'jobs';

interface AdminDashboardProps {
  quizzes: Quiz[];
  announcements?: Announcement[];
  isActive?: boolean;
  catalogDisplaySettings?: CatalogDisplaySettings;
  onUpdateCatalogDisplaySettings?: (next: CatalogDisplaySettings) => void;
  onSaveQuiz: (quiz: Quiz) => void;
  onDeleteQuiz: (id: string) => void;
  onTogglePublish: (quiz: Quiz) => void;
  onToggleGuestDemo?: (quiz: Quiz) => void;
  onSaveAnnouncement?: (announcement: Announcement) => void;
  onDeleteAnnouncement?: (id: string) => void;
  onLogout?: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  quizzes,
  announcements = [],
  isActive = true,
  catalogDisplaySettings = DEFAULT_CATALOG_DISPLAY_SETTINGS,
  onUpdateCatalogDisplaySettings,
  onSaveQuiz,
  onDeleteQuiz,
  onTogglePublish,
  onToggleGuestDemo,
  onSaveAnnouncement = () => { },
  onDeleteAnnouncement = () => { },
  onLogout,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<AdminSubTab>('overview');
  const [visitedSubTabs, setVisitedSubTabs] = useState<Set<AdminSubTab>>(() => new Set(['overview']));

  useEffect(() => {
    setVisitedSubTabs((prev) => {
      if (prev.has(activeSubTab)) return prev;
      const next = new Set(prev);
      next.add(activeSubTab);
      return next;
    });
  }, [activeSubTab]);

  // Warm QuizImporter chunk in background right after Admin Console mounts
  useEffect(() => {
    const timer = setTimeout(() => {
      import('./QuizImporter').catch(() => { });
    }, 300);
    return () => clearTimeout(timer);
  }, []);
  const editorReturnScrollYRef = useRef<number>(0);
  const [liveSessions, setLiveSessions] = useState<any[]>([]);
  const [registeredUsers, setRegisteredUsers] = useState<Array<{
    uid: string;
    name: string;
    email: string;
    role: string;
    phone?: string;
    institution?: string;
    gender?: string;
    occupationStatus?: string;
    designation?: string;
    universityInstitute?: string;
    city?: string;
    address?: string;
    createdAt: string;
    termsAcceptedAt?: string | null;
  }>>([]);
  const [expandedCandidate, setExpandedCandidate] = useState<string | null>(null);
  const [deletedResultIds, setDeletedResultIds] = useState<Set<string>>(new Set());
  const [copiedQuizId, setCopiedQuizId] = useState<string | null>(null);
  const [previewingQuiz, setPreviewingQuiz] = useState<Quiz | null>(null);
  const [loadingQuizActionId, setLoadingQuizActionId] = useState<string | null>(null);
  const [viewingResultQuiz, setViewingResultQuiz] = useState<Quiz | null>(null);

  const ensureQuizQuestions = async (quiz: Quiz): Promise<Quiz> => {
    if (Array.isArray(quiz.questions) && quiz.questions.length > 0) return quiz;
    setLoadingQuizActionId(quiz.id);
    try {
      const paper = await fetchQuizPaperFromCloud(quiz.id);
      if (paper && Array.isArray(paper.questions) && paper.questions.length > 0) {
        return { ...quiz, questions: paper.questions, questionCount: paper.questions.length };
      }
    } catch (err) {
      console.error('Failed to load quiz questions on demand:', err);
    } finally {
      setLoadingQuizActionId(null);
    }
    return quiz;
  };

  const handleCopyQuizLink = (quiz: Quiz) => {
    const slugOrId = quiz.slug || quiz.id;
    const url = `${window.location.origin}/exam/${encodeURIComponent(slugOrId)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => {
        setCopiedQuizId(quiz.id);
        setTimeout(() => setCopiedQuizId(null), 2500);
      });
    } else {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedQuizId(quiz.id);
        setTimeout(() => setCopiedQuizId(null), 2500);
      } catch { }
    }
  };

  // Visitor Telemetry State
  const [visitorsData, setVisitorsData] = useState<{
    activeVisitors: any[];
    recentVisitorLogs: any[];
    summary?: {
      totalStoredSessions: number;
      todayCount: number;
      yesterdayCount: number;
      last7DaysCount: number;
      last30DaysCount: number;
      registeredTotal: number;
      guestTotal: number;
      desktopTotal: number;
      mobileTotal: number;
      avgDurationSeconds: number;
    };
    filteredSummary?: {
      total: number;
      registered: number;
      guests: number;
      desktop: number;
      mobile: number;
      avgDurationSeconds: number;
    };
    dailyTrend?: Array<{ date: string; total: number; registered: number; guests: number }>;
    topPages?: Array<{ page: string; count: number }>;
    topCountries?: Array<{ country: string; count: number }>;
  } | null>(null);
  const [loadingVisitors, setLoadingVisitors] = useState(false);
  const [visitorFilter, setVisitorFilter] = useState<'all' | 'registered' | 'guest' | 'active'>('all');
  const [visitorTimeRange, setVisitorTimeRange] = useState<'all' | 'today' | 'yesterday' | '7days' | '30days'>('all');
  const [trendTimeRange, setTrendTimeRange] = useState<'all' | '90' | '30' | '14' | '7'>('all');
  const [visitorSearch, setVisitorSearch] = useState('');
  const [visitorPage, setVisitorPage] = useState(1);
  const [visitorLimit, setVisitorLimit] = useState(10);
  const [purgingLogs, setPurgingLogs] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{
    title: string;
    itemName: string;
    message: string;
    confirmLabel?: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [isDeletingItem, setIsDeletingItem] = useState(false);

  // Executive Dashboard Stats State
  const [stats, setStats] = useState<any | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);

  // Active OTP Emergency Support State
  const [activeOtps, setActiveOtps] = useState<Array<{
    email: string;
    otp: string;
    expiresAt: number;
    expiresInSeconds: number;
    attempts: number;
  }>>([]);
  const [loadingActiveOtps, setLoadingActiveOtps] = useState(false);
  const [copiedOtpEmail, setCopiedOtpEmail] = useState<string | null>(null);
  const [otpSearchQuery, setOtpSearchQuery] = useState('');

  const getApiBaseUrl = () => {
    if (typeof window !== 'undefined') {
      return '/api';
    }
    return 'http://localhost:5050/api';
  };

  const fetchAdminStats = async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/admin/stats`, {
        credentials: 'include'
      });
      if (res.ok) {
        setStats(await res.json());
      }
    } catch (e) {
      console.error('Error fetching admin stats:', e);
    } finally {
      setLoadingStats(false);
    }
  };

  // Load registered users & latest server results on mount
  useEffect(() => {
    fetchUsers();
    fetchResultsFromServer().then((fresh: QuizAttemptResult[] | null) => {
      if (Array.isArray(fresh)) {
        // Trust the server even when it reports zero results (avoid keeping stale cache)
        setStoredResults(fresh);
      }
    }).catch(() => { });
  }, []);

  const fetchVisitors = async (rangeOverride?: string, trendOverride?: string) => {
    try {
      const activeRange = rangeOverride !== undefined ? rangeOverride : visitorTimeRange;
      const activeTrend = trendOverride !== undefined ? trendOverride : trendTimeRange;
      const res = await fetch(`${getApiBaseUrl()}/admin/visitors?range=${activeRange}&trend=${activeTrend}`, {
        credentials: 'include'
      });
      if (res.ok) {
        setVisitorsData(await res.json());
      }
    } catch (e) {
      console.error('Error fetching visitor telemetry:', e);
    } finally {
      setLoadingVisitors(false);
    }
  };

  const handlePurgeLogs = (days: string) => {
    const confirmMsg = days === 'all'
      ? 'Are you sure you want to permanently clear ALL visitor history telemetry logs? This cannot be undone.'
      : `Are you sure you want to permanently purge visitor history logs older than ${days} days?`;

    setPendingDelete({
      title: 'Purge Visitor Telemetry Logs',
      itemName: days === 'all' ? 'ALL Visitor History Logs' : `Visitor logs older than ${days} days`,
      message: confirmMsg,
      confirmLabel: 'Yes, Purge Logs',
      onConfirm: async () => {
        try {
          setPurgingLogs(true);
          const res = await fetch(`${getApiBaseUrl()}/admin/visitors/purge?days=${days}`, {
            method: 'DELETE',
            credentials: 'include'
          });
          if (res.ok) {
            fetchVisitors();
          }
        } catch (err) {
          console.error('Error purging visitor logs:', err);
          toast.error('Failed to purge visitor logs.');
        } finally {
          setPurgingLogs(false);
        }
      },
    });
  };

  useEffect(() => {
    // Pause live admin polling whenever Admin Studio is hidden (e.g. browsing Exams/Doubts)
    if (!isActive) return;

    // Visibility-aware polling: skip ticks while the tab is hidden and refetch
    // immediately when it becomes visible again.
    const startPolling = (tick: () => void, intervalMs: number) => {
      const interval = setInterval(() => {
        if (document.hidden) return;
        tick();
      }, intervalMs);
      const onVisibility = () => {
        if (!document.hidden) tick();
      };
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        clearInterval(interval);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    };

    if (activeSubTab === 'overview') {
      fetchAdminStats();
      return startPolling(fetchAdminStats, 5000); // 5s live updates
    } else if (activeSubTab === 'live') {
      const fetchLive = async () => {
        try {
          const res = await fetch(`${getApiBaseUrl()}/sessions/live`, {
            credentials: 'include'
          });
          const data = await res.json();
          setLiveSessions(data);
        } catch (e) {
          console.error(e);
        }
      };
      fetchLive();
      return startPolling(fetchLive, 5000);
    } else if (activeSubTab === 'visitors') {
      if (!visitorsData) setLoadingVisitors(true);
      fetchVisitors();
      return startPolling(() => fetchVisitors(), 15000);
    } else if (activeSubTab === 'users') {
      fetchUsers();
      fetchActiveOtps();
      return startPolling(fetchActiveOtps, 10000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, activeSubTab, visitorTimeRange, trendTimeRange]);

  const fetchActiveOtps = async () => {
    try {
      if (activeOtps.length === 0) setLoadingActiveOtps(true);
      const res = await fetch(`${getApiBaseUrl()}/admin/active-otps`, {
        credentials: 'include'
      });
      if (res.ok) {
        const data = await res.json();
        setActiveOtps(data.activeOtps || []);
      }
    } catch (e) {
      console.error('Error fetching active OTPs:', e);
    } finally {
      setLoadingActiveOtps(false);
    }
  };

  const fetchUsers = async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/users`, {
        credentials: 'include'
      });
      if (res.ok) {
        const data = await res.json();
        if (data.length === 0) {
          // If empty, trigger auto sync once to pull from test results
          await fetch(`${getApiBaseUrl()}/users/sync`, {
            method: 'POST',
            credentials: 'include'
          });
          const syncRes = await fetch(`${getApiBaseUrl()}/users`, {
            credentials: 'include'
          });
          if (syncRes.ok) {
            setRegisteredUsers(await syncRes.json());
            return;
          }
        }
        setRegisteredUsers(data);
      }
    } catch (e) {
      console.error('Error fetching registered users:', e);
    }
  };

  const handleSyncUsers = async () => {
    try {
      await fetch(`${getApiBaseUrl()}/users/sync`, {
        method: 'POST',
        credentials: 'include'
      });
      await fetchUsers();
    } catch (e) {
      console.error('Error syncing users:', e);
    }
  };

  const handleDeleteUser = (uid: string, name: string) => {
    setPendingDelete({
      title: 'Delete Candidate Account',
      itemName: name,
      message: `Are you sure you want to permanently delete candidate "${name}"? This will also delete all of their exam attempt history and cannot be undone.`,
      confirmLabel: 'Delete Candidate',
      onConfirm: async () => {
        try {
          const res = await fetch(`${getApiBaseUrl()}/users/${uid}`, {
            method: 'DELETE',
            credentials: 'include'
          });
          if (res.ok) {
            setRegisteredUsers(prev => prev.filter(u => u.uid !== uid));
            toast.success('Candidate deleted.');
          } else {
            toast.error('Failed to delete user.');
          }
        } catch (e) {
          console.error('Error deleting user:', e);
          toast.error('Error deleting user.');
        }
      },
    });
  };

  // Candidate / User Accounts Management State
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userCategoryFilter, setUserCategoryFilter] = useState('all');
  const [userGenderFilter, setUserGenderFilter] = useState('all');
  const [userPage, setUserPage] = useState(1);
  const [userLimit, setUserLimit] = useState(10);

  const filteredUsers = useMemo(() => registeredUsers.filter(u => {
    const query = userSearchQuery.toLowerCase().trim();
    const matchesSearch = !query ||
      (u.name && u.name.toLowerCase().includes(query)) ||
      (u.email && u.email.toLowerCase().includes(query)) ||
      (u.phone && u.phone.includes(query)) ||
      (u.city && u.city.toLowerCase().includes(query)) ||
      (u.universityInstitute && u.universityInstitute.toLowerCase().includes(query));

    const matchesCategory = userCategoryFilter === 'all' ||
      (u.occupationStatus && u.occupationStatus.toLowerCase() === userCategoryFilter.toLowerCase());

    const matchesGender = userGenderFilter === 'all' ||
      (u.gender && u.gender.toLowerCase() === userGenderFilter.toLowerCase());

    return matchesSearch && matchesCategory && matchesGender;
  }), [registeredUsers, userSearchQuery, userCategoryFilter, userGenderFilter]);

  const totalUserPages = Math.ceil(filteredUsers.length / userLimit) || 1;
  const paginatedUsers = filteredUsers.slice((userPage - 1) * userLimit, userPage * userLimit);

  // Demographic Statistics Aggregates
  const totalRegisteredCount = registeredUsers.length;
  const { studentCount, professionalCount, traineeInternCount } = useMemo(() => {
    let student = 0;
    let professional = 0;
    let traineeIntern = 0;
    registeredUsers.forEach(u => {
      const occ = u.occupationStatus ? u.occupationStatus.toLowerCase() : '';
      if (!u.occupationStatus || occ === 'student') student++;
      if (u.occupationStatus && occ === 'working professional') professional++;
      if (u.occupationStatus && (occ === 'trainee' || occ === 'intern')) traineeIntern++;
    });
    return { studentCount: student, professionalCount: professional, traineeInternCount: traineeIntern };
  }, [registeredUsers]);

  const handleExportCandidatesCsv = () => {
    if (filteredUsers.length === 0) return;
    const headers = ['UID', 'Name', 'Email', 'Phone', 'Gender', 'Category / Occupation', 'Designation', 'University / Institute', 'City', 'Role', 'Joined Date', 'Terms Consent'];
    const rows = [headers.join(',')];
    filteredUsers.forEach(u => {
      rows.push([
        u.uid,
        `"${(u.name || '').replace(/"/g, '""')}"`,
        `"${(u.email || '').replace(/"/g, '""')}"`,
        `"${(u.phone || '').replace(/"/g, '""')}"`,
        `"${(u.gender || 'N/A').replace(/"/g, '""')}"`,
        `"${(u.occupationStatus || 'Student').replace(/"/g, '""')}"`,
        `"${(u.designation || 'N/A').replace(/"/g, '""')}"`,
        `"${(u.universityInstitute || 'N/A').replace(/"/g, '""')}"`,
        `"${(u.city || 'N/A').replace(/"/g, '""')}"`,
        u.role || 'candidate',
        `"${u.createdAt ? new Date(u.createdAt).toLocaleString() : 'N/A'}"`,
        `"${u.termsAcceptedAt ? `Accepted (${new Date(u.termsAcceptedAt).toLocaleString()})` : 'Legacy / Not Recorded'}"`
      ].join(','));
    });
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `evalnium_candidates_demographics_report_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const [parsedResult, setParsedResult] = useState<{ res: ParseResult; sourceName: string } | null>(null);
  const [viewingResult, setViewingResult] = useState<QuizAttemptResult | null>(null);

  useEffect(() => {
    if (!viewingResult) {
      setViewingResultQuiz(null);
      return;
    }
    const baseQuiz = quizzes.find(q => q.id === viewingResult.quizId);
    if (!baseQuiz) return;
    if (Array.isArray(baseQuiz.questions) && baseQuiz.questions.length > 0) {
      setViewingResultQuiz(baseQuiz);
      return;
    }
    let cancelled = false;
    fetchQuizPaperFromCloud(baseQuiz.id).then((paper) => {
      if (!cancelled && paper && Array.isArray(paper.questions)) {
        setViewingResultQuiz({ ...baseQuiz, questions: paper.questions, questionCount: paper.questions.length });
      }
    }).catch(() => { });
    return () => { cancelled = true; };
  }, [viewingResult, quizzes]);
  const [viewingBookmarksCandidate, setViewingBookmarksCandidate] = useState<{ name: string; email?: string | null; uid?: string | null } | null>(null);
  const [storedResults, setStoredResults] = useState<QuizAttemptResult[]>(() => getStoredResults());
  const [expandedExamResponses, setExpandedExamResponses] = useState<string | null>(null);
  const [examResponsesSearch, setExamResponsesSearch] = useState('');

  const allAttemptResults = useMemo(
    () => storedResults.filter(r => !deletedResultIds.has(r.id)),
    [storedResults, deletedResultIds]
  );

  const handleDeleteResult = (resultId: string, candidateName: string) => {
    setPendingDelete({
      title: 'Delete Exam Attempt',
      itemName: candidateName,
      message: `Are you sure you want to permanently delete this exam attempt by "${candidateName}"? Leaderboard and candidate statistics will be updated. This cannot be undone.`,
      confirmLabel: 'Delete Attempt',
      onConfirm: async () => {
        try {
          await fetch(`${getApiBaseUrl()}/results/${resultId}`, {
            method: 'DELETE',
            credentials: 'include'
          });
          setDeletedResultIds(prev => new Set([...prev, resultId]));
          setStoredResults(prev => prev.filter(r => r.id !== resultId));
          // Also remove from localStorage cache
          const RESULTS_KEY = 'evalnium_results_v3';
          try {
            const cached = JSON.parse(localStorage.getItem(RESULTS_KEY) || '[]');
            localStorage.setItem(RESULTS_KEY, JSON.stringify(cached.filter((r: { id: string }) => r.id !== resultId)));
          } catch { }
        } catch {
          toast.error('Failed to delete result. Check server connection.');
        }
      },
    });
  };

  const handleDeleteAllCandidateAttempts = (candidateEmail: string, candidateName: string, count: number) => {
    setPendingDelete({
      title: 'Delete All Exam Attempts',
      itemName: `${candidateName} (${count} Attempts)`,
      message: `DANGER: Are you sure you want to permanently delete ALL ${count} exam attempts for "${candidateName}" (${candidateEmail || 'No Email'})? All past scores, percentages, and response records for this candidate will be wiped. This action CANNOT be undone.`,
      confirmLabel: `Permanently Delete All (${count}) Attempts`,
      onConfirm: async () => {
        try {
          const target = candidateEmail || candidateName;
          const res = await fetch(`${getApiBaseUrl()}/results/candidate/${encodeURIComponent(target)}`, {
            method: 'DELETE',
            credentials: 'include'
          });
          if (!res.ok) throw new Error('Failed to delete candidate attempts');

          setStoredResults(prev => prev.filter(r => {
            const matches = candidateEmail
              ? (r.candidateEmail && r.candidateEmail.toLowerCase().trim() === candidateEmail.toLowerCase().trim())
              : (r.candidateName === candidateName);
            return !matches;
          }));

          const RESULTS_KEY = 'evalnium_results_v3';
          try {
            const cached = JSON.parse(localStorage.getItem(RESULTS_KEY) || '[]');
            const filtered = cached.filter((r: QuizAttemptResult) => {
              const matches = candidateEmail
                ? (r.candidateEmail && r.candidateEmail.toLowerCase().trim() === candidateEmail.toLowerCase().trim())
                : (r.candidateName === candidateName);
              return !matches;
            });
            localStorage.setItem(RESULTS_KEY, JSON.stringify(filtered));
          } catch { }
        } catch {
          toast.error('Failed to delete candidate attempts. Please verify server connection.');
        }
      },
    });
  };

  const handleDeleteAllQuizAttempts = (quizId: string, quizTitle: string, count: number) => {
    setPendingDelete({
      title: 'Reset & Delete All Exam Submissions',
      itemName: `${quizTitle} (${count} Submissions)`,
      message: `DANGER: Are you sure you want to permanently delete ALL ${count} candidate submissions for "${quizTitle}"? All leaderboard rankings, candidate percentiles, and answer records for this exam will be permanently erased. This action CANNOT be undone.`,
      confirmLabel: `Permanently Delete All (${count}) Submissions`,
      onConfirm: async () => {
        try {
          const res = await fetch(`${getApiBaseUrl()}/results/quiz/${quizId}`, {
            method: 'DELETE',
            credentials: 'include'
          });
          if (!res.ok) throw new Error('Failed to delete exam submissions');

          setStoredResults(prev => prev.filter(r => r.quizId !== quizId));

          const RESULTS_KEY = 'evalnium_results_v3';
          try {
            const cached = JSON.parse(localStorage.getItem(RESULTS_KEY) || '[]');
            const filtered = cached.filter((r: QuizAttemptResult) => r.quizId !== quizId);
            localStorage.setItem(RESULTS_KEY, JSON.stringify(filtered));
          } catch { }
        } catch {
          toast.error('Failed to delete exam submissions. Please verify server connection.');
        }
      },
    });
  };

  const handleRequestDeleteQuiz = (quiz: Quiz) => {
    setPendingDelete({
      title: 'Delete Exam',
      itemName: `${quiz.title} (${quiz.questionCount ?? quiz.questions?.length ?? 0} Questions)`,
      message: `Are you sure you want to permanently delete "${quiz.title}"? All questions and exam configuration for this test will be removed from the catalog and database.`,
      confirmLabel: 'Delete Exam',
      onConfirm: () => {
        onDeleteQuiz(quiz.id);
      },
    });
  };

  // Aggregate candidate statistics
  const candidateList = useMemo(() => {
    const candidateStatsMap: Record<string, {
      candidateName: string;
      candidateEmail: string;
      totalAttempts: number;
      totalScorePctSum: number;
      passedCount: number;
      lastAttemptedAt: string;
    }> = {};

    allAttemptResults.forEach(r => {
      const key = r.candidateEmail || r.candidateName || 'Unknown Candidate';
      if (!candidateStatsMap[key]) {
        candidateStatsMap[key] = {
          candidateName: r.candidateName || 'Unknown Candidate',
          candidateEmail: r.candidateEmail || 'Not Provided',
          totalAttempts: 0,
          totalScorePctSum: 0,
          passedCount: 0,
          lastAttemptedAt: r.attemptedAt,
        };
      }
      candidateStatsMap[key].totalAttempts += 1;
      candidateStatsMap[key].totalScorePctSum += r.percentage;
      if (r.passed) candidateStatsMap[key].passedCount += 1;
      if (new Date(r.attemptedAt) > new Date(candidateStatsMap[key].lastAttemptedAt)) {
        candidateStatsMap[key].lastAttemptedAt = r.attemptedAt;
      }
    });

    return Object.values(candidateStatsMap);
  }, [allAttemptResults]);

  // Candidate Performance Inspector State & Pagination
  const [candidateSearchQuery, setCandidateSearchQuery] = useState('');
  const [candidatePerformanceFilter, setCandidatePerformanceFilter] = useState<'all' | 'passed' | 'needs_improvement'>('all');
  const [candidatePage, setCandidatePage] = useState(1);
  const [candidateLimit, setCandidateLimit] = useState(10);

  const filteredCandidateList = useMemo(() => candidateList.filter(cand => {
    const q = candidateSearchQuery.toLowerCase().trim();
    const matchesSearch = !q ||
      cand.candidateName.toLowerCase().includes(q) ||
      cand.candidateEmail.toLowerCase().includes(q);

    const avg = cand.totalAttempts > 0 ? Math.round(cand.totalScorePctSum / cand.totalAttempts) : 0;
    const matchesPerf = candidatePerformanceFilter === 'all' ||
      (candidatePerformanceFilter === 'passed' && avg >= 60) ||
      (candidatePerformanceFilter === 'needs_improvement' && avg < 60);

    return matchesSearch && matchesPerf;
  }), [candidateList, candidateSearchQuery, candidatePerformanceFilter]);

  const totalCandidatePages = Math.ceil(filteredCandidateList.length / candidateLimit) || 1;
  const paginatedCandidateList = filteredCandidateList.slice((candidatePage - 1) * candidateLimit, candidatePage * candidateLimit);

  // Exams Registry Pagination & Filter State
  const [quizSearchQuery, setQuizSearchQuery] = useState('');
  const [quizStatusFilter, setQuizStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [quizPage, setQuizPage] = useState(1);
  const [quizLimit, setQuizLimit] = useState(10);

  const filteredQuizzes = useMemo(() => quizzes.filter(quiz => {
    const q = quizSearchQuery.toLowerCase().trim();
    const matchesSearch = !q ||
      (quiz.title && quiz.title.toLowerCase().includes(q)) ||
      (quiz.topic && quiz.topic.toLowerCase().includes(q)) ||
      (quiz.description && quiz.description.toLowerCase().includes(q));

    const matchesStatus = quizStatusFilter === 'all' ||
      (quizStatusFilter === 'published' && quiz.isPublished) ||
      (quizStatusFilter === 'draft' && !quiz.isPublished);

    return matchesSearch && matchesStatus;
  }), [quizzes, quizSearchQuery, quizStatusFilter]);

  const totalQuizPages = Math.ceil(filteredQuizzes.length / quizLimit) || 1;
  const paginatedQuizzes = filteredQuizzes.slice((quizPage - 1) * quizLimit, quizPage * quizLimit);

  // Visitor Telemetry Pagination & Slicing
  const allVisitorLogs = useMemo(() => visitorsData?.recentVisitorLogs || [], [visitorsData]);
  const activeVisitorMap = useMemo(
    () => new Map<string, any>((visitorsData?.activeVisitors || []).map((a: any) => [a.sessionId, a])),
    [visitorsData]
  );
  const activeVisitorSessionIds = useMemo(() => new Set(activeVisitorMap.keys()), [activeVisitorMap]);

  const filteredVisitorLogs = useMemo(() => allVisitorLogs.filter(v => {
    const isActive = activeVisitorSessionIds.has(v.sessionId);
    if (visitorFilter === 'active' && !isActive) return false;
    if (visitorFilter === 'registered' && !v.isRegistered) return false;
    if (visitorFilter === 'guest' && v.isRegistered) return false;

    if (visitorSearch.trim()) {
      const q = visitorSearch.toLowerCase();
      const matchName = (v.candidateName || '').toLowerCase().includes(q);
      const matchEmail = (v.candidateEmail || '').toLowerCase().includes(q);
      const matchIp = (v.ipAddress || '').toLowerCase().includes(q);
      const matchCountry = (v.country || '').toLowerCase().includes(q);
      const matchOs = (v.os || '').toLowerCase().includes(q);
      const matchBrowser = (v.browser || '').toLowerCase().includes(q);
      const matchPage = (v.currentPage || '').toLowerCase().includes(q);
      if (!matchName && !matchEmail && !matchIp && !matchCountry && !matchOs && !matchBrowser && !matchPage) {
        return false;
      }
    }
    return true;
  }), [allVisitorLogs, activeVisitorSessionIds, visitorFilter, visitorSearch]);

  const totalVisitorPages = Math.ceil(filteredVisitorLogs.length / visitorLimit) || 1;
  const paginatedVisitorLogs = filteredVisitorLogs.slice((visitorPage - 1) * visitorLimit, visitorPage * visitorLimit);

  const handleParsed = (res: ParseResult, sourceName: string) => {
    setParsedResult({ res, sourceName });
  };

  const handleSaveAndClear = (quiz: Quiz) => {
    onSaveQuiz(quiz);
    setParsedResult(null);
    setActiveSubTab('manage');
  };

  const [dispatchingResultId, setDispatchingResultId] = useState<string | null>(null);

  const handleDispatchResultEmails = async (quiz: Quiz) => {
    const ok = await confirmDialog({
      title: 'Send Result Scorecard Emails',
      message: `Send result scorecard notification emails to all candidates who attempted "${quiz.title}"?`,
      confirmText: 'Send Emails',
    });
    if (!ok) {
      return;
    }
    setDispatchingResultId(quiz.id);
    try {
      const res = await fetch(`/api/quizzes/${quiz.id}/dispatch-results-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Result emails dispatched to ${data.count || 0} candidate(s).`);
      } else {
        toast.error(`Failed to dispatch result emails: ${data.error || 'Server error'}`);
      }
    } catch (err: any) {
      toast.error(`Network error while dispatching emails: ${err.message}`);
    } finally {
      setDispatchingResultId(null);
    }
  };

  const handleEditQuizClick = async (rawQuiz: Quiz) => {
      const quiz = await ensureQuizQuestions(rawQuiz);
      const parseRes: ParseResult = {
        existingQuizId: quiz.id,
        slug: quiz.slug,
        isPublished: quiz.isPublished,
        createdAt: quiz.createdAt,
        title: quiz.title,
        description: quiz.description,
        topic: quiz.topic,
        category: quiz.category,
        difficulty: quiz.difficulty,
        timeLimitMinutes: quiz.timeLimitMinutes,
        passingPercentage: quiz.passingPercentage,
        negativeMarks: quiz.negativeMarks,
        shuffleQuestions: quiz.shuffleQuestions,
        shuffleOptions: quiz.shuffleOptions,
        enablePracticeMode: quiz.enablePracticeMode,
        lockOptionOnSelect: quiz.lockOptionOnSelect,
        quizType: quiz.quizType,
        scheduledStartDateTime: quiz.scheduledStartDateTime,
        scheduledEndDateTime: quiz.scheduledEndDateTime,
        contestEndBehavior: quiz.contestEndBehavior || 'allow_full_duration',
        publishAt: quiz.publishAt,
        customBadge: quiz.customBadge,
        badgeExpiresAt: quiz.badgeExpiresAt,
        showBadge: quiz.showBadge,
        showCountdown: quiz.showCountdown,
        showDates: quiz.showDates,
        defaultLanguageMode: quiz.defaultLanguageMode,
        accessCode: quiz.accessCode,
        allowedEmails: quiz.allowedEmails,

        // Granular Admin Controls
        enableCertificate: quiz.enableCertificate,
        enableAntiCheating: quiz.enableAntiCheating,
        enableCameraProctoring: quiz.enableCameraProctoring,
        maxAttempts: quiz.maxAttempts,
        maxTabSwitches: quiz.maxTabSwitches,
        resultAnnouncementDateTime: quiz.resultAnnouncementDateTime,
        autoEmailResults: quiz.autoEmailResults,
        timingMode: quiz.timingMode,
        questionTimeLimitSeconds: quiz.questionTimeLimitSeconds,
        preventPreviousSectionReturn: quiz.preventPreviousSectionReturn,
        preventEarlyNextSection: quiz.preventEarlyNextSection,
        preventPreviousQuestionReturn: quiz.preventPreviousQuestionReturn,
        preventEarlyNextQuestion: quiz.preventEarlyNextQuestion,
        preventQuestionCopy: quiz.preventQuestionCopy,
        preventScreenshot: quiz.preventScreenshot,
        enableWatermark: quiz.enableWatermark,
        hideResultQuestions: quiz.hideResultQuestions,
        questionViewMode: quiz.questionViewMode || 'both',
        allowManualEarlyMove: quiz.allowManualEarlyMove,
        sectionalConfig: quiz.sectionalConfig?.map(sec => ({
          id: sec.id,
          sectionName: sec.sectionName,
          questionCount: (sec as any).questionCount || sec.questionIds?.length || 5,
          timeLimitMinutes: sec.timeLimitMinutes,
        })),

        questions: quiz.questions.map((q, idx) => ({
          tempId: q.id || `q_${idx}`,
          questionText: q.questionText,
          passage: q.passage,
          questionEnglish: q.questionEnglish,
          questionHindi: q.questionHindi,
          options: q.options,
          correctOptionId: q.correctOptionId,
          correctOptionIds: q.correctOptionIds,
          questionType: q.questionType,
          imageUrl: q.imageUrl,
          listI: q.listI,
          listII: q.listII,
          listITitle: q.listITitle,
          listIITitle: q.listIITitle,
          listIOrder: q.listIOrder,
          listIIOrder: q.listIIOrder,
          explanation: q.explanation,
          explanationEnglish: q.explanationEnglish,
          explanationHindi: q.explanationHindi,
          subtopicTags: q.subtopicTags,
          marks: q.marks,
          isValid: true,
        })),
        errors: [],
      };
      editorReturnScrollYRef.current = window.scrollY;
      setParsedResult({ res: parseRes, sourceName: `Editing: ${quiz.title}` });
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      });
    };

    const handlePreviewQuizClick = async (rawQuiz: Quiz) => {
        const quiz = await ensureQuizQuestions(rawQuiz);
        setPreviewingQuiz(quiz);
      };

      const handleExportJSON = async (rawQuiz: Quiz) => {
        const quiz = await ensureQuizQuestions(rawQuiz);
        const jsonStr = JSON.stringify(quiz, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${quiz.title.toLowerCase().replace(/[^a-z0-9]/g, '_')}_quiz.json`;
        a.click();
        URL.revokeObjectURL(url);
      };

      if (parsedResult) {
        return (
          <McqPreviewEditor
            parseResult={parsedResult.res}
            sourceFileName={parsedResult.sourceName}
            onBack={() => {
              setParsedResult(null);
              const restoreY = editorReturnScrollYRef.current;
              window.requestAnimationFrame(() => {
                window.scrollTo({ top: restoreY, left: 0, behavior: 'instant' as ScrollBehavior });
              });
            }}
            onSaveQuiz={handleSaveAndClear}
            registeredEmails={registeredUsers.map(u => u.email)}
          />
        );
      }

      const navGroups: Array<{
        id: 'overview' | 'exams' | 'candidates_group' | 'learning_ai' | 'comms' | 'monitoring';
        label: string;
        icon: React.ReactNode;
        defaultTab: AdminSubTab;
        badge?: string | number;
        items: Array<{ id: AdminSubTab; label: string; count?: number }>;
      }> = [
          {
            id: 'overview',
            label: 'Overview',
            icon: <BarChart2 className="w-4 h-4" />,
            defaultTab: 'overview',
            items: [{ id: 'overview', label: 'Overview' }],
          },
          {
            id: 'exams',
            label: 'Exams',
            icon: <Layers className="w-4 h-4" />,
            defaultTab: 'manage',
            badge: quizzes.length,
            items: [
              { id: 'manage', label: 'Exam Papers', count: quizzes.length },
              { id: 'exam_responses', label: 'Candidate Responses', count: allAttemptResults.length },
              { id: 'import', label: 'Import / Create' },
            ],
          },
          {
            id: 'candidates_group',
            label: 'Candidates',
            icon: <Users className="w-4 h-4" />,
            defaultTab: 'users',
            badge: registeredUsers.length || undefined,
            items: [
              { id: 'users', label: 'User Accounts', count: registeredUsers.length },
              { id: 'candidates', label: 'Score Stats', count: candidateList.length },
            ],
          },
          {
            id: 'learning_ai',
            label: 'Learning & AI',
            icon: <BookOpen className="w-4 h-4" />,
            defaultTab: 'ai_studio',
            items: [
              { id: 'ai_studio', label: 'AI Studio' },
              { id: 'syllabus', label: 'Syllabus & Mapper' },
              { id: 'qotd', label: 'Daily Questions' },
              { id: 'mistakes', label: 'Mistake Notebook' },
              { id: 'exam_countdowns', label: 'Exam Countdowns' },
              { id: 'live_reminders', label: 'Live Reminders' },
            ],
          },
          {
            id: 'comms',
            label: 'Portal & Comms',
            icon: <Megaphone className="w-4 h-4" />,
            defaultTab: 'discussions',
            items: [
              { id: 'discussions', label: 'Student Doubts Hub' },
              { id: 'question_reports', label: 'Question Reports' },
              { id: 'jobs', label: 'Jobs & Events' },
              { id: 'resources', label: 'Books & Resources' },
              { id: 'lis_tools', label: 'LIS Free Tools Hub' },
              { id: 'catalog_display', label: 'Home Discovery' },
              { id: 'banners', label: 'Banners & Ads' },
              { id: 'announcements', label: 'Bulletins & Notices', count: announcements.length },
              { id: 'emails', label: 'Email Campaigns' },
            ],
          },
          {
            id: 'monitoring',
            label: 'Monitoring',
            icon: <Activity className="w-4 h-4" />,
            defaultTab: 'live',
            badge: liveSessions.length > 0 ? `${liveSessions.length} live` : undefined,
            items: [
              { id: 'live', label: 'Live Exams', count: liveSessions.length || undefined },
              { id: 'visitors', label: 'Visitor Traffic' },
              { id: 'audit', label: 'Activity Logs' },
              { id: 'mysql', label: 'System Status' },
            ],
          },
        ];

      const activeGroup = navGroups.find((g) => g.items.some((i) => i.id === activeSubTab)) || navGroups[0];

      return (
          <div className="space-y-4">
            {/* Compact Admin Top Bar */}
            <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Admin Console
                </h1>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('import')}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Exam</span>
                </button>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 border border-slate-200 hover:border-rose-200 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                )}
              </div>
            </div>

            {/* Mobile Section Navigation — Clean 2x2 grid on phones so no tab is ever cut off */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:hidden gap-1.5">
              {navGroups.map((group) => {
                const isSelected = activeGroup.id === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => setActiveSubTab(group.defaultTab)}
                    className={`px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center justify-between gap-1.5 border transition-colors cursor-pointer ${isSelected
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                      <span className="shrink-0">{group.icon}</span>
                      <span className="truncate">{group.label}</span>
                    </span>
                    {group.badge !== undefined && (
                      <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono shrink-0 ${isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                        {group.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Main Workspace: Clean Left Sidebar + Content */}
            <div className="flex flex-col lg:flex-row gap-5 items-start">
              <aside className="hidden lg:flex flex-col w-56 shrink-0 bg-white rounded-xl border border-slate-200 p-2 space-y-0.5 sticky top-20">
                {navGroups.map((group) => {
                  const isSelected = activeGroup.id === group.id;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => setActiveSubTab(group.defaultTab)}
                      className={`w-full px-3 py-2.5 rounded-lg text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${isSelected
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className={isSelected ? 'text-white' : 'text-slate-400'}>{group.icon}</span>
                        <span>{group.label}</span>
                      </span>
                      {group.badge !== undefined && (
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                          }`}>
                          {group.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </aside>

              <div className="flex-1 min-w-0 w-full space-y-4">
                {/* Sub-tab Strip inside grouped sections */}
                {activeGroup.items.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 w-full sm:w-fit">
                    {activeGroup.items.map((item) => {
                      const active = activeSubTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveSubTab(item.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${active
                            ? 'bg-slate-100 text-slate-900 font-bold'
                            : 'text-slate-500 hover:text-slate-800'
                            }`}
                        >
                          <span>{item.label}</span>
                          {item.count !== undefined && (
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-white border border-slate-200 text-slate-600">
                              {item.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <Suspense fallback={<div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs font-semibold text-slate-500">Loading module...</div>}>
                {activeSubTab === 'overview' && (
                  <div className="space-y-4">
                    {loadingStats && !stats ? (
                      <div className="p-10 text-center text-slate-500 text-xs font-medium bg-white rounded-xl border border-slate-200">
                        Loading overview metrics...
                      </div>
                    ) : stats ? (
                      <>
                        {/* Clean 4-Metric Strip */}
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                          <div className="bg-white p-4 rounded-xl border border-slate-200">
                            <div className="flex items-center justify-between text-slate-400">
                              <span className="text-[11px] font-semibold text-slate-500">Total Visits</span>
                              <Eye className="w-4 h-4 text-slate-400" />
                            </div>
                            <div className="mt-2 flex items-baseline justify-between gap-2">
                              <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">{(stats.totalVisitors || 0).toLocaleString()}</span>
                              <span className="text-[11px] text-slate-400">Daily unique</span>
                            </div>
                          </div>

                          <div className="bg-white p-4 rounded-xl border border-slate-200">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-slate-500">Online Now</span>
                              <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            </div>
                            <div className="mt-2 flex items-baseline justify-between gap-2">
                              <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">{stats.activeVisitorsCount ?? 0}</span>
                              <span className="text-[11px] text-slate-400">Active sessions</span>
                            </div>
                          </div>

                          <div className="bg-white p-4 rounded-xl border border-slate-200">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-slate-500">Live Exams</span>
                              <Clock className="w-4 h-4 text-slate-400" />
                            </div>
                            <div className="mt-2 flex items-baseline justify-between gap-2">
                              <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">{stats.activeExamsCount || 0}</span>
                              <span className="text-[11px] text-slate-400">In progress</span>
                            </div>
                          </div>

                          <div className="bg-white p-4 rounded-xl border border-slate-200">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-slate-500">Average Score</span>
                              <Trophy className="w-4 h-4 text-slate-400" />
                            </div>
                            <div className="mt-2 flex items-baseline justify-between gap-2">
                              <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">{stats.avgScore || 0}%</span>
                              <span className="text-[11px] text-slate-500">Pass: {stats.passRate || 0}%</span>
                            </div>
                          </div>
                        </div>

                        {/* Balanced Two-Column Overview */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                          <div className="lg:col-span-7 space-y-4">
                            {/* Weekly Attempts */}
                            <div className="bg-white p-5 rounded-xl border border-slate-200">
                              <div className="flex items-center justify-between gap-2">
                                <h3 className="text-sm font-bold text-slate-900">Weekly Exam Attempts</h3>
                                {(() => {
                                  const diff = (stats.attemptsThisWeek || 0) - (stats.attemptsLastWeek || 0);
                                  const pct = stats.attemptsLastWeek > 0 ? Math.round((diff / stats.attemptsLastWeek) * 100) : 0;
                                  return (
                                    <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${diff >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                                      }`}>
                                      {diff >= 0 ? `+${pct}%` : `${pct}%`} vs last week
                                    </span>
                                  );
                                })()}
                              </div>
                              <div className="grid grid-cols-2 gap-3 mt-4">
                                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
                                  <p className="text-[11px] text-slate-500 font-medium">This Week (Last 7 days)</p>
                                  <p className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">{stats.attemptsThisWeek || 0}</p>
                                </div>
                                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
                                  <p className="text-[11px] text-slate-500 font-medium">Previous Week</p>
                                  <p className="text-xl font-bold text-slate-600 font-mono tabular-nums mt-1">{stats.attemptsLastWeek || 0}</p>
                                </div>
                              </div>
                            </div>

                            {/* Top Performers */}
                            <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
                              <div className="flex items-center justify-between">
                                <div>
                                  <h3 className="text-sm font-bold text-slate-900">Top Performers</h3>
                                  <p className="text-xs text-slate-500">Highest average scores across submitted tests</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setActiveSubTab('candidates')}
                                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer"
                                >
                                  View all
                                </button>
                              </div>

                              <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                  <thead className="border-y border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                                    <tr>
                                      <th className="py-2.5 px-3 w-12">#</th>
                                      <th className="py-2.5 px-3">Candidate</th>
                                      <th className="py-2.5 px-3 text-right">Attempts</th>
                                      <th className="py-2.5 px-3 text-right">Avg. Score</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {(!stats.topPerformers || stats.topPerformers.length === 0) ? (
                                      <tr>
                                        <td colSpan={4} className="p-6 text-center text-slate-400">
                                          No candidate attempts recorded yet.
                                        </td>
                                      </tr>
                                    ) : (
                                      stats.topPerformers.map((cand: any, idx: number) => (
                                        <tr key={idx} className="hover:bg-slate-50/80">
                                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-500">
                                            #{idx + 1}
                                          </td>
                                          <td className="py-2.5 px-3">
                                            <div className="font-semibold text-slate-900">{cand.candidateName}</div>
                                            <div className="text-slate-400 text-[11px]">{cand.candidateEmail}</div>
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                                            {cand.attemptsCount} {cand.attemptsCount === 1 ? 'attempt' : 'attempts'}
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                                            {cand.avgScore}%
                                          </td>
                                        </tr>
                                      ))
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </div>

                          {/* Right Col: Clean Light Recent Activity */}
                          <div className="lg:col-span-5 bg-white p-5 rounded-xl border border-slate-200 flex flex-col">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                              <div>
                                <h3 className="text-sm font-bold text-slate-900">Recent Activity</h3>
                                <p className="text-xs text-slate-500">Latest submissions and system events</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setActiveSubTab('audit')}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                              >
                                All logs
                              </button>
                            </div>

                            <div className="flex-1 overflow-y-auto max-h-[380px] divide-y divide-slate-100 mt-1">
                              {(!stats.liveActivityFeed || stats.liveActivityFeed.length === 0) ? (
                                <p className="text-slate-400 text-xs text-center py-16">No recent activity recorded.</p>
                              ) : (
                                stats.liveActivityFeed.slice(0, 12).map((act: any) => (
                                  <div key={act.id} className="py-3 first:pt-2 last:pb-1">
                                    <div className="flex items-center justify-between gap-2 text-[11px]">
                                      <span className={`px-1.5 py-0.5 rounded font-medium capitalize ${act.type === 'live'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : act.type === 'security_alert'
                                          ? 'bg-rose-50 text-rose-700'
                                          : 'bg-slate-100 text-slate-600'
                                        }`}>
                                        {String(act.type || 'event').replace(/_/g, ' ')}
                                      </span>
                                      <span className="text-slate-400 font-mono tabular-nums">
                                        {new Date(act.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                      </span>
                                    </div>
                                    <p className="mt-1 text-xs text-slate-700 leading-snug">
                                      {String(act.message || '').replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s*/u, '')}
                                    </p>
                                  </div>
                                ))
                              )}
                            </div>
                          </div>
                        </div>
                      </>
                    ) : null}
                  </div>
                )}

                {visitedSubTabs.has('import') && (
                  <div className={activeSubTab === 'import' ? '' : 'hidden'}>
                    <QuizImporter onParsedResult={handleParsed} />
                  </div>
                )}

                {visitedSubTabs.has('resources') && (
                  <div className={activeSubTab === 'resources' ? '' : 'hidden'}>
                    <ResourcesManager quizzes={quizzes} />
                  </div>
                )}

                {visitedSubTabs.has('jobs') && (
                  <div className={activeSubTab === 'jobs' ? '' : 'hidden'}>
                    <JobsManager quizzes={quizzes} />
                  </div>
                )}

                {/* SubTab: User Accounts Management (Delete Users) */}
                {activeSubTab === 'users' && (
                  <div className="space-y-4">
                    {/* Clean Summary Strip */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                      <div className="bg-white p-4 rounded-xl border border-slate-200">
                        <span className="text-[11px] font-semibold text-slate-500">Total Registered</span>
                        <div className="mt-1.5 flex items-baseline justify-between gap-2">
                          <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">{totalRegisteredCount}</span>
                          <span className="text-[11px] text-slate-400">Verified accounts</span>
                        </div>
                      </div>

                      <div className="bg-white p-4 rounded-xl border border-slate-200">
                        <span className="text-[11px] font-semibold text-slate-500">Students</span>
                        <div className="mt-1.5 flex items-baseline justify-between gap-2">
                          <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">{studentCount}</span>
                          <span className="text-[11px] text-slate-400">Learners</span>
                        </div>
                      </div>

                      <div className="bg-white p-4 rounded-xl border border-slate-200">
                        <span className="text-[11px] font-semibold text-slate-500">Professionals</span>
                        <div className="mt-1.5 flex items-baseline justify-between gap-2">
                          <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">{professionalCount}</span>
                          <span className="text-[11px] text-slate-400">Faculty &amp; staff</span>
                        </div>
                      </div>

                      <div className="bg-white p-4 rounded-xl border border-slate-200">
                        <span className="text-[11px] font-semibold text-slate-500">Trainees &amp; Interns</span>
                        <div className="mt-1.5 flex items-baseline justify-between gap-2">
                          <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">{traineeInternCount}</span>
                          <span className="text-[11px] text-slate-400">Fellows</span>
                        </div>
                      </div>
                    </div>

                    {/* Emergency Live OTP Support Panel */}
                    <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3 shadow-xs">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                            <KeyRound className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-xs sm:text-sm font-bold text-slate-900">Emergency Student OTP Support</h3>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                                {activeOtps.length} Active {activeOtps.length === 1 ? 'Code' : 'Codes'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500">
                              Live unexpired verification codes in memory. If a student contacts you saying their code is delayed in email, locate their email and share their code.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              placeholder="Search candidate email..."
                              value={otpSearchQuery}
                              onChange={(e) => setOtpSearchQuery(e.target.value)}
                              className="pl-8 pr-7 py-1 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none w-48 font-medium"
                            />
                            {otpSearchQuery && (
                              <button
                                type="button"
                                onClick={() => setOtpSearchQuery('')}
                                aria-label="Clear search"
                                className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={fetchActiveOtps}
                            disabled={loadingActiveOtps}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                            title="Refresh Active OTPs"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${loadingActiveOtps ? 'animate-spin' : ''}`} />
                            <span className="hidden sm:inline">Refresh</span>
                          </button>
                        </div>
                      </div>

                      {/* OTP Content List / Empty State */}
                      {activeOtps.length === 0 ? (
                        <div className="py-5 text-center text-xs text-slate-400 bg-slate-50/60 rounded-lg border border-dashed border-slate-200">
                          No pending student OTP requests right now. Active verification requests will appear here in real-time.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {activeOtps
                            .filter((item) => !otpSearchQuery || item.email.toLowerCase().includes(otpSearchQuery.toLowerCase()))
                            .map((item) => {
                              const isCopied = copiedOtpEmail === item.email;
                              const mins = Math.floor(item.expiresInSeconds / 60);
                              const secs = item.expiresInSeconds % 60;
                              return (
                                <div
                                  key={item.email}
                                  className="p-3 rounded-lg border border-amber-200 bg-amber-50/30 flex flex-col justify-between gap-2 transition-all hover:border-amber-300 shadow-2xs"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Candidate Email</span>
                                      <span className="text-xs font-semibold text-slate-900 truncate block" title={item.email}>
                                        {item.email}
                                      </span>
                                    </div>
                                    <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200 shrink-0">
                                      <Clock className="w-3 h-3 text-amber-700" />
                                      {mins}m {secs < 10 ? `0${secs}` : secs}s
                                    </span>
                                  </div>

                                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-amber-200/50">
                                    <div>
                                      <span className="text-[10px] text-slate-500 block">Verification Code:</span>
                                      <span className="font-mono text-base font-extrabold tracking-widest text-slate-900 bg-white px-2 py-0.5 rounded border border-amber-200 shadow-2xs">
                                        {item.otp}
                                      </span>
                                    </div>

                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          navigator.clipboard.writeText(item.otp);
                                          setCopiedOtpEmail(item.email);
                                          setTimeout(() => setCopiedOtpEmail(null), 2000);
                                        }}
                                        className={`px-2 py-1 rounded text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer ${isCopied
                                          ? 'bg-emerald-600 text-white'
                                          : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs'
                                          }`}
                                        title="Copy 6-digit OTP code"
                                      >
                                        {isCopied ? <CheckCircle className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                        <span>{isCopied ? 'Copied' : 'Copy'}</span>
                                      </button>

                                      <a
                                        href={`mailto:${item.email}?subject=${encodeURIComponent('Your Evalnium Verification Code')}&body=${encodeURIComponent(`Dear Candidate,\n\nYour active verification code for Evalnium is: ${item.otp}\n\nThis code will expire in ${Math.max(1, mins)} minute(s).\n\nPlease enter it on the portal to complete your verification.\n\nBest regards,\nEvalnium Support Team`)}`}
                                        className="px-2 py-1 rounded text-xs font-semibold flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs transition-colors cursor-pointer"
                                        title="Send Email to Candidate"
                                      >
                                        <Mail className="w-3.5 h-3.5 text-slate-500" />
                                        <span>Email</span>
                                      </a>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                      )}
                    </div>

                    {/* Filter Toolbar & Actions */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                        <div className="relative flex-1 min-w-[200px] max-w-xs">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Search name, email, phone, city..."
                            value={userSearchQuery}
                            onChange={(e) => { setUserSearchQuery(e.target.value); setUserPage(1); }}
                            className="w-full pl-8 pr-8 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-slate-400"
                          />
                          {userSearchQuery && (
                            <button
                              type="button"
                              onClick={() => { setUserSearchQuery(''); setUserPage(1); }}
                              aria-label="Clear search"
                              className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <select
                          value={userCategoryFilter}
                          onChange={(e) => { setUserCategoryFilter(e.target.value); setUserPage(1); }}
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none"
                        >
                          <option value="all">All Categories</option>
                          <option value="student">Student</option>
                          <option value="working professional">Working Professional</option>
                          <option value="trainee">Trainee</option>
                          <option value="intern">Intern</option>
                        </select>

                        <select
                          value={userGenderFilter}
                          onChange={(e) => { setUserGenderFilter(e.target.value); setUserPage(1); }}
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none"
                        >
                          <option value="all">All Genders</option>
                          <option value="female">Female</option>
                          <option value="male">Male</option>
                          <option value="other">Other</option>
                        </select>

                        <button
                          type="button"
                          onClick={fetchUsers}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 transition cursor-pointer shrink-0"
                          title="Refresh Candidate List"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handleSyncUsers}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors border border-slate-200 whitespace-nowrap cursor-pointer"
                        >
                          Sync Candidates
                        </button>
                        <button
                          type="button"
                          onClick={handleExportCandidatesCsv}
                          disabled={filteredUsers.length === 0}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 text-white transition disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export CSV</span>
                        </button>
                      </div>
                    </div>

                    {/* Demographic Data Table */}
                    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600 font-extrabold uppercase text-[11px] tracking-wider">
                            <tr>
                              <th className="p-3.5">Candidate</th>
                              <th className="p-3.5">Contact Details</th>
                              <th className="p-3.5">Category & Role</th>
                              <th className="p-3.5">City & Institute</th>
                              <th className="p-3.5">Joined Date</th>
                              <th className="p-3.5">Terms Consent</th>
                              <th className="p-3.5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-medium">
                            {paginatedUsers.length === 0 ? (
                              <tr>
                                <td colSpan={7} className="p-10 text-center text-slate-400">
                                  No registered candidates found matching your filter criteria.
                                </td>
                              </tr>
                            ) : (
                              paginatedUsers.map(user => (
                                <tr key={user.uid} className="hover:bg-slate-50/80 transition-colors">
                                  <td className="p-3.5">
                                    <div className="flex items-center space-x-3">
                                      <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold text-xs uppercase border border-indigo-100">
                                        {user.name ? user.name.charAt(0) : 'U'}
                                      </div>
                                      <div className="min-w-0">
                                        <div className="text-slate-900 font-bold flex items-center gap-1.5">
                                          <span className="truncate">{user.name || 'Candidate'}</span>
                                          {user.gender && user.gender !== 'Prefer not to say' && (
                                            <span className="text-[10px] text-slate-400 font-normal shrink-0">({user.gender})</span>
                                          )}
                                        </div>
                                        <div className="text-slate-400 text-[10px] font-mono whitespace-nowrap truncate max-w-[180px]" title={user.uid}>
                                          {user.uid}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="p-3.5">
                                    <div className="text-slate-800 font-mono text-xs">{user.email}</div>
                                    {user.phone ? (
                                      <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1 mt-0.5">
                                        <Phone className="w-3 h-3 text-slate-400" />
                                        <span>{user.phone}</span>
                                      </div>
                                    ) : (
                                      <div className="text-[10px] text-slate-400 italic">No phone recorded</div>
                                    )}
                                  </td>
                                  <td className="p-3.5">
                                    <span className={`inline-block px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase ${user.occupationStatus === 'Working Professional'
                                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                      : user.occupationStatus === 'Trainee' || user.occupationStatus === 'Intern'
                                        ? 'bg-purple-50 text-purple-800 border border-purple-200'
                                        : 'bg-blue-50 text-blue-800 border border-blue-200'
                                      }`}>
                                      {user.occupationStatus || 'Student'}
                                    </span>
                                    {user.designation && (
                                      <div className="text-[11px] text-slate-600 font-medium mt-0.5">{user.designation}</div>
                                    )}
                                  </td>
                                  <td className="p-3.5">
                                    {user.city ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                                        <MapPin className="w-3 h-3 text-slate-500" />
                                        {user.city}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-slate-400 italic">City not set</span>
                                    )}
                                    {(user.universityInstitute || user.institution) && (
                                      <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[180px]">
                                        {user.universityInstitute || user.institution}
                                      </div>
                                    )}
                                  </td>
                                  <td className="p-3.5 text-slate-500 font-mono text-[11px]">
                                    {user.createdAt ? new Date(user.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'N/A'}
                                  </td>
                                  <td className="p-3.5">
                                    {user.termsAcceptedAt ? (
                                      <div>
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                          <CheckCircle2 className="w-3 h-3" />
                                          <span>Accepted</span>
                                        </span>
                                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                          {new Date(user.termsAcceptedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                        </div>
                                      </div>
                                    ) : (
                                      <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200">
                                        Legacy / N/A
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-3.5 text-right">
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setViewingBookmarksCandidate({
                                          name: user.name || user.email,
                                          email: user.email,
                                          uid: user.uid,
                                        })}
                                        className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 text-xs font-bold border border-amber-200 transition-colors flex items-center space-x-1 cursor-pointer"
                                        title="View revision bookmarks saved by this student"
                                      >
                                        <Bookmark className="w-3.5 h-3.5 fill-amber-500 text-amber-600" />
                                        <span className="hidden sm:inline">Saved</span>
                                      </button>
                                      <button
                                        onClick={() => handleDeleteUser(user.uid, user.name || user.email)}
                                        className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold border border-rose-200 transition-colors flex items-center space-x-1"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>Delete</span>
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>

                      {/* Pagination Controls Footer */}
                      <div className="p-4 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500 font-medium">
                        <div className="flex items-center gap-2">
                          <span>Showing {filteredUsers.length > 0 ? (userPage - 1) * userLimit + 1 : 0} to {Math.min(userPage * userLimit, filteredUsers.length)} of {filteredUsers.length} candidates</span>
                          <span className="text-slate-300">|</span>
                          <div className="flex items-center gap-1">
                            <span>Rows:</span>
                            <select
                              value={userLimit}
                              onChange={(e) => { setUserLimit(Number(e.target.value)); setUserPage(1); }}
                              className="bg-white border border-slate-200 rounded px-2 py-0.5 text-xs font-semibold focus:outline-none"
                            >
                              <option value={10}>10</option>
                              <option value={20}>20</option>
                              <option value={50}>50</option>
                              <option value={100}>100</option>
                            </select>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setUserPage(p => Math.max(1, p - 1))}
                            disabled={userPage <= 1}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 transition"
                          >
                            <ChevronDown className="w-3.5 h-3.5 rotate-90" />
                            Previous
                          </button>
                          <span className="px-2 font-bold text-slate-800">
                            Page {userPage} of {totalUserPages}
                          </span>
                          <button
                            onClick={() => setUserPage(p => Math.min(totalUserPages, p + 1))}
                            disabled={userPage >= totalUserPages}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 transition"
                          >
                            Next
                            <ChevronDown className="w-3.5 h-3.5 -rotate-90" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* SubTab: Candidate Statistics & Inspector (Addressing Point #3!) */}
                {activeSubTab === 'candidates' && (
                  <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-6 space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <h2 className="text-base font-bold text-slate-900 flex items-center space-x-2">
                          <Users className="w-5 h-5 text-indigo-600" />
                          <span>Registered Candidate Performance Inspector</span>
                        </h2>
                        <p className="text-xs text-slate-500 font-medium">Overview of candidate test attempt histories, average scores, and pass rates</p>
                      </div>
                      <span className="text-xs text-slate-500 font-mono">
                        Total: <strong className="text-slate-800">{filteredCandidateList.length}</strong> candidates
                      </span>
                    </div>

                    {/* Candidate Search & Filter Toolbar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70 p-3.5 rounded-2xl border border-slate-200">
                      <div className="flex flex-wrap items-center gap-2.5 flex-1">
                        <div className="relative min-w-[220px] flex-1 max-w-md">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Search candidate name or email..."
                            value={candidateSearchQuery}
                            onChange={(e) => { setCandidateSearchQuery(e.target.value); setCandidatePage(1); }}
                            className="w-full pl-9 pr-8 py-1.5 text-xs font-medium rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          />
                          {candidateSearchQuery && (
                            <button
                              type="button"
                              onClick={() => { setCandidateSearchQuery(''); setCandidatePage(1); }}
                              aria-label="Clear search"
                              className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 text-xs text-slate-500 font-semibold">
                          <Filter className="w-3.5 h-3.5 text-slate-400" />
                          <select
                            value={candidatePerformanceFilter}
                            onChange={(e) => { setCandidatePerformanceFilter(e.target.value as any); setCandidatePage(1); }}
                            className="px-2.5 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 bg-white focus:outline-none"
                          >
                            <option value="all">All Performance Levels</option>
                            <option value="passed">Passing Avg (≥60%)</option>
                            <option value="needs_improvement">Needs Improvement (&lt;60%)</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                          <tr>
                            <th className="p-3">Candidate</th>
                            <th className="p-3">Total Tests Taken</th>
                            <th className="p-3">Average Score %</th>
                            <th className="p-3">Exams Passed</th>
                            <th className="p-3">Last Active Date</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {paginatedCandidateList.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="p-6 text-center text-slate-400">
                                No candidate attempt statistics found matching your filter criteria.
                              </td>
                            </tr>
                          ) : (
                            paginatedCandidateList.map(cand => {
                              const avg = cand.totalAttempts > 0 ? Math.round(cand.totalScorePctSum / cand.totalAttempts) : 0;
                              const key = `${cand.candidateName}_${cand.candidateEmail}`;
                              const isExpanded = expandedCandidate === key;
                              const candAttempts = allAttemptResults.filter(r =>
                                (r.candidateEmail && r.candidateEmail === cand.candidateEmail) ||
                                (!r.candidateEmail && r.candidateName === cand.candidateName)
                              );
                              return (
                                <React.Fragment key={key}>
                                  <tr
                                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                                    onClick={() => setExpandedCandidate(isExpanded ? null : key)}
                                  >
                                    <td className="p-3">
                                      <div className="flex items-center space-x-3">
                                        {isExpanded ? <ChevronDown className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />}
                                        <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold text-xs uppercase border border-indigo-100">
                                          {cand.candidateName.charAt(0)}
                                        </div>
                                        <div>
                                          <div className="text-slate-900 font-bold">{cand.candidateName}</div>
                                          <div className="text-slate-400 text-[10px] font-mono">{cand.candidateEmail}</div>
                                        </div>
                                      </div>
                                    </td>
                                    <td className="p-3 font-mono text-slate-700">{cand.totalAttempts} Exams</td>
                                    <td className="p-3 font-mono font-bold">
                                      <span className={`px-2 py-0.5 rounded text-[11px] ${avg >= 60 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                        }`}>
                                        {avg}%
                                      </span>
                                    </td>
                                    <td className="p-3 font-mono font-bold text-amber-700">{cand.passedCount} Passed</td>
                                    <td className="p-3 text-slate-500 font-mono">
                                      {new Date(cand.lastAttemptedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                    </td>
                                  </tr>
                                  {isExpanded && (
                                    <tr>
                                      <td colSpan={5} className="bg-slate-50 px-4 py-3 border-b border-slate-200">
                                        <div className="space-y-2">
                                          <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
                                            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                                              Individual Attempts ({candAttempts.length})
                                            </p>
                                            <div className="flex items-center gap-2">
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  const matchedUser = registeredUsers.find(u => u.email?.toLowerCase() === cand.candidateEmail?.toLowerCase() || u.name === cand.candidateName);
                                                  setViewingBookmarksCandidate({
                                                    name: cand.candidateName,
                                                    email: cand.candidateEmail,
                                                    uid: matchedUser?.uid || null,
                                                  });
                                                }}
                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 text-amber-700 hover:text-amber-800 border border-amber-200 text-xs font-bold transition-all shadow-2xs cursor-pointer"
                                                title="View questions this candidate saved in their Revision Bank"
                                              >
                                                <Bookmark className="w-3.5 h-3.5 fill-amber-500 text-amber-600" />
                                                <span>Saved Questions</span>
                                              </button>
                                              {candAttempts.length > 0 && (
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleDeleteAllCandidateAttempts(cand.candidateEmail, cand.candidateName, candAttempts.length);
                                                  }}
                                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-rose-600 hover:text-rose-700 border border-rose-200 text-xs font-bold transition-all shadow-2xs cursor-pointer"
                                                  title="Permanently wipe all attempts for this candidate"
                                                >
                                                  <Trash2 className="w-3.5 h-3.5" />
                                                  <span>Delete All ({candAttempts.length}) Attempts</span>
                                                </button>
                                              )}
                                            </div>
                                          </div>
                                          {candAttempts.length === 0 ? (
                                            <p className="text-xs text-slate-400">No individual attempts visible.</p>
                                          ) : (
                                            candAttempts.map(r => {
                                              const matchedQuiz = quizzes.find(q => q.id === r.quizId);
                                              const isNoCutoff = matchedQuiz && (!matchedQuiz.passingPercentage || Number(matchedQuiz.passingPercentage) <= 0);
                                              const isPassed = isNoCutoff ? true : (matchedQuiz ? r.percentage >= Number(matchedQuiz.passingPercentage) : r.passed);
                                              return (
                                                <div key={r.id} className="flex items-center justify-between bg-white rounded-xl border border-slate-200 px-4 py-2.5 shadow-2xs">
                                                  <div className="flex items-center space-x-3">
                                                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${isNoCutoff ? 'bg-slate-100 text-slate-700' : isPassed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                                      {isNoCutoff ? `${r.percentage}% • Practice` : `${r.percentage}% ${isPassed ? '✓' : '✗'}`}
                                                    </span>
                                                    <span className="font-semibold text-slate-800 text-xs">{r.quizTitle}</span>
                                                    <span className="text-slate-400 text-[10px] font-mono">{new Date(r.attemptedAt).toLocaleDateString()}</span>
                                                  </div>
                                                  <div className="flex items-center space-x-2">
                                                    <button
                                                      onClick={(e) => { e.stopPropagation(); setViewingResult(r as QuizAttemptResult); }}
                                                      className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 border border-indigo-200 transition-all flex items-center space-x-1"
                                                      title="View detailed responses"
                                                    >
                                                      <Eye className="w-3.5 h-3.5" />
                                                      <span className="text-[10px] font-bold uppercase hidden sm:inline">Responses</span>
                                                    </button>
                                                    <button
                                                      onClick={(e) => { e.stopPropagation(); handleDeleteResult(r.id, cand.candidateName); }}
                                                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 border border-rose-200 transition-all"
                                                      title="Delete this attempt"
                                                    >
                                                      <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                  </div>
                                                </div>
                                              );
                                            })
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  )}
                                </React.Fragment>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Universal Pagination Controls Footer */}
                    <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500 font-medium border-t border-slate-100">
                      <div className="flex items-center gap-2">
                        <span>Showing {filteredCandidateList.length > 0 ? (candidatePage - 1) * candidateLimit + 1 : 0} to {Math.min(candidatePage * candidateLimit, filteredCandidateList.length)} of {filteredCandidateList.length} candidates</span>
                        <span className="text-slate-300">|</span>
                        <div className="flex items-center gap-1">
                          <span>Rows:</span>
                          <select
                            value={candidateLimit}
                            onChange={(e) => { setCandidateLimit(Number(e.target.value)); setCandidatePage(1); }}
                            className="bg-white border border-slate-200 rounded px-2 py-0.5 text-xs font-semibold focus:outline-none"
                          >
                            <option value={10}>10</option>
                            <option value={20}>20</option>
                            <option value={50}>50</option>
                            <option value={100}>100</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setCandidatePage(p => Math.max(1, p - 1))}
                          disabled={candidatePage <= 1}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 transition"
                        >
                          <ChevronDown className="w-3.5 h-3.5 rotate-90" />
                          Previous
                        </button>
                        <span className="px-2 font-bold text-slate-800">
                          Page {candidatePage} of {totalCandidatePages}
                        </span>
                        <button
                          onClick={() => setCandidatePage(p => Math.min(totalCandidatePages, p + 1))}
                          disabled={candidatePage >= totalCandidatePages}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 transition"
                        >
                          Next
                          <ChevronDown className="w-3.5 h-3.5 -rotate-90" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* SubTab: Live Exams Tracker */}
                {activeSubTab === 'live' && (
                  <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">Active Exam Sessions</h2>
                        <p className="text-xs text-slate-500">Live progress of candidates currently taking tests</p>
                      </div>
                      <span className="px-2.5 py-1 bg-slate-100 text-slate-700 border border-slate-200 rounded-md font-semibold text-xs">
                        {liveSessions.length} active
                      </span>
                    </div>

                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                          <tr>
                            <th className="px-4 py-2.5">Candidate</th>
                            <th className="px-4 py-2.5">Exam</th>
                            <th className="px-4 py-2.5">Status</th>
                            <th className="px-4 py-2.5">Progress</th>
                            <th className="px-4 py-2.5">Time Remaining</th>
                            <th className="px-4 py-2.5">Last Ping</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white font-medium">
                          {liveSessions.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                                No candidates currently taking exams.
                              </td>
                            </tr>
                          ) : (
                            liveSessions.map((session, idx) => {
                              const secsSincePing = Math.round((Date.now() - session.lastSeen) / 1000);
                              const pct = Math.min(100, Math.max(0, session.percentageComplete || 0));
                              const isCompleted = pct >= 100;
                              const isTimedOut = session.timeRemaining <= 0;
                              const isIdle = !isCompleted && !isTimedOut && secsSincePing > 30;
                              const quizTitle = quizzes.find(q => q.id === session.quizId)?.title || session.quizId;

                              let statusBadge;
                              if (isCompleted) {
                                statusBadge = (
                                  <span className="inline-flex items-center space-x-1 px-2 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                                    <CheckCircle2 className="w-3 h-3" /><span>Completed</span>
                                  </span>
                                );
                              } else if (isTimedOut) {
                                statusBadge = (
                                  <span className="inline-flex items-center space-x-1 px-2 py-1 rounded-full bg-slate-100 text-slate-500 border border-slate-200 font-bold">
                                    <AlertCircle className="w-3 h-3" /><span>Timed Out</span>
                                  </span>
                                );
                              } else if (isIdle) {
                                statusBadge = (
                                  <span className="inline-flex items-center space-x-1 px-2 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-bold">
                                    <WifiOff className="w-3 h-3" /><span>Idle</span>
                                  </span>
                                );
                              } else {
                                statusBadge = (
                                  <span className="inline-flex items-center space-x-1 px-2 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-bold">
                                    <Activity className="w-3 h-3 animate-pulse" /><span>In Progress</span>
                                  </span>
                                );
                              }

                              return (
                                <tr key={idx} className={`hover:bg-slate-50 transition-colors ${isCompleted ? 'bg-emerald-50/30' :
                                  isTimedOut ? 'bg-slate-50/60 opacity-60' :
                                    isIdle ? 'bg-amber-50/30' : ''
                                  }`}>
                                  <td className="px-4 py-3 font-bold text-slate-900">
                                    {session.candidateName}
                                    {session.candidateEmail && (
                                      <div className="text-[10px] text-slate-500 font-normal">{session.candidateEmail}</div>
                                    )}
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="font-semibold text-slate-800 leading-tight">{quizTitle}</div>
                                    <div className="text-[10px] font-mono text-slate-400">{session.quizId}</div>
                                  </td>
                                  <td className="px-4 py-3 text-[11px]">{statusBadge}</td>
                                  <td className="px-4 py-3">
                                    <div className="w-full bg-slate-200 rounded-full h-2 mb-1">
                                      <div
                                        className={`h-2 rounded-full ${isCompleted ? 'bg-emerald-500' : isIdle ? 'bg-amber-400' : 'bg-rose-500'}`}
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                    <span className="text-[10px] text-slate-500">{pct}% Answered</span>
                                  </td>
                                  <td className="px-4 py-3 font-mono font-bold" style={{ color: session.timeRemaining < 120 ? '#e11d48' : '#475569' }}>
                                    {session.timeRemaining > 0 ? `${Math.floor(session.timeRemaining / 60)}m ${session.timeRemaining % 60}s` : 'Expired'}
                                  </td>
                                  <td className="px-4 py-3 text-slate-400">
                                    {secsSincePing < 60 ? `${secsSincePing}s ago` : `${Math.floor(secsSincePing / 60)}m ago`}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* SubTab: System & Database Status */}
                {activeSubTab === 'mysql' && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">System & Database Status</h2>
                        <p className="text-xs text-slate-500">Storage and API connectivity summary</p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
                        <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Database Online</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2.5 bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs">
                        <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wide">Configuration</h3>
                        <div className="space-y-2 text-xs text-slate-700">
                          <div className="flex justify-between p-2.5 rounded-lg bg-white border border-slate-200">
                            <span className="text-slate-500">Database Engine</span>
                            <span className="font-mono font-semibold text-slate-900">MySQL</span>
                          </div>
                          <div className="flex justify-between p-2.5 rounded-lg bg-white border border-slate-200">
                            <span className="text-slate-500">Schema</span>
                            <span className="font-mono font-semibold text-slate-900">evalnium_db</span>
                          </div>
                          <div className="flex justify-between p-2.5 rounded-lg bg-white border border-slate-200">
                            <span className="text-slate-500">API Route</span>
                            <span className="font-mono font-semibold text-slate-900">/api</span>
                          </div>
                          <div className="flex justify-between p-2.5 rounded-lg bg-white border border-slate-200">
                            <span className="text-slate-500">Auth Cookies</span>
                            <span className="font-semibold text-emerald-700">HTTP-Only Signed</span>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2.5 bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs leading-relaxed">
                        <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wide">Active Persistence</h3>
                        <p className="text-slate-600">
                          All exam definitions, question banks, and timing settings persist in <code className="px-1 py-0.5 rounded bg-white border border-slate-200 font-mono text-[11px]">quizzes</code> &amp; <code className="px-1 py-0.5 rounded bg-white border border-slate-200 font-mono text-[11px]">questions</code>.
                        </p>
                        <p className="text-slate-600">
                          Candidate attempts, scores, audit events, and email logs are stored and server-graded in MySQL.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* SubTab: Visitor Traffic */}
                {activeSubTab === 'visitors' && (
                  <div className="space-y-6">
                    {/* Header & Control Bar */}
                    <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5">
                      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                        <div>
                          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                            <Globe className="w-4 h-4 text-slate-500" />
                            <span>Visitor Traffic &amp; Session History</span>
                          </h2>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Active sessions, device breakdown, top pages, and historical visit logs.
                          </p>
                        </div>

                        {/* Time Range Filter Buttons & Action Buttons */}
                        <div className="flex flex-wrap items-center gap-2">
                          {/* Date Range Selector */}
                          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold">
                            {[
                              { id: 'all', label: 'All Time' },
                              { id: 'today', label: 'Today' },
                              { id: 'yesterday', label: 'Yesterday' },
                              { id: '7days', label: 'Last 7 Days' },
                              { id: '30days', label: 'Last 30 Days' },
                            ].map((tab) => (
                              <button
                                key={tab.id}
                                onClick={() => setVisitorTimeRange(tab.id as any)}
                                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all ${visitorTimeRange === tab.id
                                  ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                                  : 'text-slate-600 hover:text-slate-900'
                                  }`}
                              >
                                {tab.label}
                              </button>
                            ))}
                          </div>

                          <button
                            onClick={() => {
                              setLoadingVisitors(true);
                              fetchVisitors();
                            }}
                            disabled={loadingVisitors}
                            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold border border-slate-300 flex items-center space-x-1.5 transition-all disabled:opacity-50"
                            title="Refresh visitor logs"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 text-slate-600 ${loadingVisitors ? 'animate-spin' : ''}`} />
                            <span>Refresh</span>
                          </button>

                          <button
                            onClick={() => {
                              if (!visitorsData?.recentVisitorLogs?.length) return;
                              const headers = ['ID', 'Session ID', 'IP Address', 'Country', 'Candidate Name', 'Candidate Email', 'Is Registered', 'OS', 'Browser', 'Device Type', 'Current Page', 'Visit Count', 'Duration (Seconds)', 'First Seen', 'Last Seen'];
                              const rows = visitorsData.recentVisitorLogs.map(v => [
                                v.id,
                                `"${v.sessionId}"`,
                                `"${v.ipAddress || ''}"`,
                                `"${v.country || ''}"`,
                                `"${v.candidateName || ''}"`,
                                `"${v.candidateEmail || ''}"`,
                                v.isRegistered ? 'YES' : 'NO',
                                `"${v.os || ''}"`,
                                `"${v.browser || ''}"`,
                                `"${v.deviceType || ''}"`,
                                `"${v.currentPage || ''}"`,
                                v.visitCount || 1,
                                v.durationSeconds || 0,
                                `"${v.firstSeen || ''}"`,
                                `"${v.lastSeen || ''}"`,
                              ]);
                              const csvContent = [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
                              const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                              const url = URL.createObjectURL(blob);
                              const link = document.createElement('a');
                              link.setAttribute('href', url);
                              link.setAttribute('download', `evalnium_visitor_telemetry_${visitorTimeRange}_${Date.now()}.csv`);
                              link.click();
                            }}
                            disabled={!visitorsData?.recentVisitorLogs?.length}
                            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs flex items-center space-x-1.5 transition-all disabled:opacity-50"
                            title="Export telemetry data as CSV"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Export CSV</span>
                          </button>

                          {/* Purge Menu */}
                          <button
                            onClick={async () => {
                              const days = await promptDialog({
                                title: 'Purge Historical Visitor Logs',
                                message: "Enter number of days (e.g., '30', '7', or 'all'):",
                                defaultValue: '30',
                                placeholder: '30 or all',
                                confirmText: 'Continue',
                              });
                              if (days) handlePurgeLogs(days.trim());
                            }}
                            disabled={purgingLogs}
                            className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold border border-rose-200 flex items-center space-x-1.5 transition-all disabled:opacity-50"
                            title="Purge old visitor records"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                            <span>{purgingLogs ? 'Purging...' : 'Purge Logs'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Top 5 KPI Metrics */}
                      {(() => {
                        const activeCount = visitorsData?.activeVisitors?.length || 0;
                        const summary = visitorsData?.summary;
                        const filtered = visitorsData?.filteredSummary;
                        const totalLogs = filtered
                          ? filtered.total
                          : (visitorTimeRange === 'all' && summary ? summary.totalStoredSessions : (visitorsData?.recentVisitorLogs?.length || 0));
                        const registeredCount = filtered
                          ? filtered.registered
                          : (visitorTimeRange === 'all' && summary ? summary.registeredTotal : (visitorsData?.recentVisitorLogs?.filter(v => v.isRegistered).length || 0));
                        const guestCount = filtered
                          ? filtered.guests
                          : Math.max(0, totalLogs - registeredCount);
                        const desktopCount = filtered
                          ? filtered.desktop
                          : (visitorTimeRange === 'all' && summary ? summary.desktopTotal : (visitorsData?.recentVisitorLogs?.filter(v => v.deviceType === 'Desktop').length || 0));
                        const mobileCount = filtered
                          ? filtered.mobile
                          : (visitorTimeRange === 'all' && summary ? summary.mobileTotal : (visitorsData?.recentVisitorLogs?.filter(v => v.deviceType === 'Mobile' || v.deviceType === 'Tablet').length || 0));
                        const avgDuration = filtered ? filtered.avgDurationSeconds : (summary?.avgDurationSeconds || 0);
                        const avgDurationStr =
                          avgDuration >= 3600
                            ? `${Math.floor(avgDuration / 3600)}h ${Math.floor((avgDuration % 3600) / 60)}m`
                            : avgDuration >= 60
                              ? `${Math.floor(avgDuration / 60)}m ${avgDuration % 60}s`
                              : `${avgDuration}s`;

                        return (
                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-4">
                            {/* Active Now */}
                            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 flex flex-col justify-between">
                              <div className="flex items-center justify-between text-slate-500">
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Live Heartbeats</span>
                                <span className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700">
                                  <Radio className="w-4 h-4" />
                                </span>
                              </div>
                              <div className="mt-2">
                                <div className="flex items-baseline space-x-2">
                                  <span className="text-2xl font-black text-slate-900 font-mono">{activeCount}</span>
                                  <span className="text-xs font-bold text-emerald-600 flex items-center space-x-1">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping inline-block" />
                                    <span>Active Now</span>
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-500 font-medium mt-0.5">Heartbeat in past 60s</p>
                              </div>
                            </div>

                            {/* Filtered Period Traffic */}
                            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 flex flex-col justify-between">
                              <div className="flex items-center justify-between text-slate-500">
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                                  {visitorTimeRange === 'all' ? 'All-Time Traffic' : visitorTimeRange === 'today' ? "Today's Visits" : visitorTimeRange === 'yesterday' ? "Yesterday's Visits" : visitorTimeRange === '7days' ? 'Past 7 Days' : 'Past 30 Days'}
                                </span>
                                <span className="p-1.5 rounded-lg bg-indigo-100 text-indigo-700">
                                  <Users className="w-4 h-4" />
                                </span>
                              </div>
                              <div className="mt-2">
                                <div className="flex items-baseline space-x-2">
                                  <span className="text-2xl font-black text-slate-900 font-mono">{totalLogs}</span>
                                  <span className="text-[10px] font-bold text-indigo-600 font-mono">Sessions</span>
                                </div>
                                <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                                  Total stored: {summary?.totalStoredSessions || totalLogs} in archive
                                </p>
                              </div>
                            </div>

                            {/* Registered vs Guest */}
                            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 flex flex-col justify-between">
                              <div className="flex items-center justify-between text-slate-500">
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">User Identity</span>
                                <span className="p-1.5 rounded-lg bg-amber-100 text-amber-700">
                                  <ShieldCheck className="w-4 h-4" />
                                </span>
                              </div>
                              <div className="mt-2">
                                <div className="flex items-center space-x-2">
                                  <span className="text-sm font-bold text-indigo-700 font-mono">{registeredCount} Member</span>
                                  <span className="text-slate-300">/</span>
                                  <span className="text-sm font-bold text-slate-600 font-mono">{guestCount} Guest</span>
                                </div>
                                <div className="w-full bg-slate-200 rounded-full h-1.5 mt-1.5 overflow-hidden">
                                  <div
                                    className="bg-indigo-600 h-1.5 rounded-full"
                                    style={{ width: `${totalLogs ? Math.round((registeredCount / totalLogs) * 100) : 0}%` }}
                                  />
                                </div>
                              </div>
                            </div>

                            {/* Avg Session Duration */}
                            <div className="bg-slate-50 p-3.5 sm:p-4 rounded-2xl border border-slate-200 flex flex-col justify-between">
                              <div className="flex items-center justify-between text-slate-500">
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Avg Duration</span>
                                <span className="p-1.5 rounded-lg bg-teal-100 text-teal-700">
                                  <Clock className="w-4 h-4" />
                                </span>
                              </div>
                              <div className="mt-2">
                                <span className="text-lg sm:text-2xl font-black text-slate-900 font-mono">{avgDurationStr}</span>
                                <p className="text-[10px] text-slate-500 font-medium mt-0.5">Time spent on portal</p>
                              </div>
                            </div>

                            {/* Device Platform — spans 2 cols on mobile 2-col grid so no awkward orphan card */}
                            <div className="col-span-2 sm:col-span-1 bg-slate-50 p-3.5 sm:p-4 rounded-2xl border border-slate-200 flex flex-col justify-between">
                              <div className="flex items-center justify-between text-slate-500">
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Device Platform</span>
                                <span className="p-1.5 rounded-lg bg-cyan-100 text-cyan-700">
                                  <Laptop className="w-4 h-4" />
                                </span>
                              </div>
                              <div className="mt-2">
                                <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5">
                                  <span className="text-sm font-bold text-slate-800 font-mono whitespace-nowrap">{desktopCount} Desktop</span>
                                  <span className="text-slate-300">/</span>
                                  <span className="text-sm font-bold text-slate-600 font-mono whitespace-nowrap">{mobileCount} Mobile</span>
                                </div>
                                <p className="text-[10px] text-slate-500 font-medium mt-0.5">Form factor footprint</p>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Dynamic Activity Trend Visualizer (All-Time & Multi-Range Velocity) */}
                      {visitorsData?.dailyTrend && visitorsData.dailyTrend.length > 0 ? (
                        <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <div className="flex items-center space-x-2">
                              <TrendingUp className="w-4 h-4 text-indigo-600" />
                              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider font-mono">
                                {trendTimeRange === 'all' ? 'All-Time' : `${trendTimeRange}-Day`} Traffic Velocity & Daily Volume
                              </span>
                              <span className="text-[10px] font-bold text-slate-500 bg-slate-200/80 px-2 py-0.5 rounded-full font-mono">
                                {visitorsData.dailyTrend.length} {visitorsData.dailyTrend.length === 1 ? 'Day' : 'Days'}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
                              {/* Range Filter Pills */}
                              <div className="flex items-center bg-slate-200/70 p-0.5 rounded-lg border border-slate-300/60">
                                {[
                                  { id: 'all', label: 'All Time' },
                                  { id: '90', label: '90D' },
                                  { id: '30', label: '30D' },
                                  { id: '14', label: '14D' },
                                  { id: '7', label: '7D' },
                                ].map((btn) => (
                                  <button
                                    key={btn.id}
                                    onClick={() => {
                                      setTrendTimeRange(btn.id as any);
                                      fetchVisitors(undefined, btn.id);
                                    }}
                                    className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${trendTimeRange === btn.id
                                      ? 'bg-white text-indigo-700 shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                  >
                                    {btn.label}
                                  </button>
                                ))}
                              </div>

                              {/* Legend */}
                              <div className="flex items-center space-x-3 text-[10px] font-bold">
                                <span className="flex items-center space-x-1 text-indigo-700">
                                  <span className="w-2.5 h-2.5 rounded-xs bg-indigo-600 inline-block" />
                                  <span>Registered</span>
                                </span>
                                <span className="flex items-center space-x-1 text-slate-500">
                                  <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 inline-block" />
                                  <span>Guests</span>
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Bars Container with smooth horizontal scroll for larger date ranges */}
                          <div className="flex items-end gap-2 pt-3 min-h-[115px] overflow-x-auto pb-2 scrollbar-thin">
                            {(() => {
                              const maxVal = Math.max(...visitorsData.dailyTrend.map(d => d.total || 1), 1);
                              return visitorsData.dailyTrend.map((d, i) => {
                                const heightPct = Math.max(Math.round((d.total / maxVal) * 85), 10);
                                const regPct = d.total ? Math.round((d.registered / d.total) * 100) : 0;
                                const dateShort = d.date ? d.date.substring(5) : '';

                                return (
                                  <div key={i} className="flex flex-col items-center flex-1 min-w-[32px] max-w-[50px] group">
                                    <span className="text-[9px] font-mono font-bold text-slate-600 mb-1 group-hover:text-indigo-600 transition-colors">
                                      {d.total}
                                    </span>
                                    <div
                                      className="w-full rounded-t-lg bg-slate-200 overflow-hidden flex flex-col justify-end transition-all group-hover:brightness-95 group-hover:scale-105"
                                      style={{ height: `${heightPct}px` }}
                                      title={`${d.date}: ${d.total} total visits (${d.registered} registered, ${d.guests} guests)`}
                                    >
                                      <div className="w-full bg-slate-300" style={{ height: `${100 - regPct}%` }} />
                                      <div className="w-full bg-indigo-600" style={{ height: `${regPct}%` }} />
                                    </div>
                                    <span className="text-[9px] font-mono text-slate-400 mt-1 truncate" title={d.date}>
                                      {dateShort}
                                    </span>
                                  </div>
                                );
                              });
                            })()}
                          </div>
                        </div>
                      ) : visitorsData?.dailyTrend && visitorsData.dailyTrend.length === 0 ? (
                        <div className="bg-slate-50 rounded-2xl p-6 border border-slate-200 text-center text-xs text-slate-400 font-medium font-mono">
                          No traffic activity recorded for the selected range.
                        </div>
                      ) : null}

                      {/* Quick Analytics Breakdown: Top Pages & Geographies */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Top Pages */}
                        <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider font-mono flex items-center space-x-1.5">
                              <Compass className="w-3.5 h-3.5 text-indigo-600" />
                              <span>Top Visited Examination Pages</span>
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono">Ranked</span>
                          </div>

                          <div className="space-y-2">
                            {visitorsData?.topPages && visitorsData.topPages.length > 0 ? (
                              visitorsData.topPages.slice(0, 5).map((p, idx) => {
                                const total =
                                  visitorsData?.filteredSummary?.total ||
                                  (visitorTimeRange === 'all' ? visitorsData?.summary?.totalStoredSessions : 0) ||
                                  visitorsData?.recentVisitorLogs?.length ||
                                  1;
                                const pct = Math.min(100, Math.round((p.count / total) * 100));
                                return (
                                  <div key={idx} className="space-y-1">
                                    <div className="flex items-center justify-between text-xs font-semibold">
                                      <span className="text-slate-800 font-mono truncate max-w-[240px]">{p.page || 'Home / Catalog'}</span>
                                      <span className="text-slate-500 font-mono text-[11px]">{p.count} visits ({pct}%)</span>
                                    </div>
                                    <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                                      <div className="bg-indigo-500 h-1.5 rounded-full" style={{ width: `${pct}%` }} />
                                    </div>
                                  </div>
                                );
                              })
                            ) : (
                              <p className="text-xs text-slate-400 italic">No page data recorded yet.</p>
                            )}
                          </div>
                        </div>

                        {/* Top Countries / Geographies */}
                        <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider font-mono flex items-center space-x-1.5">
                              <MapPin className="w-3.5 h-3.5 text-rose-500" />
                              <span>Geographic Footprint & Origins</span>
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono">Regions</span>
                          </div>

                          <div className="space-y-2">
                            {visitorsData?.topCountries && visitorsData.topCountries.length > 0 ? (
                              visitorsData.topCountries.slice(0, 5).map((c, idx) => {
                                const total =
                                  visitorsData?.filteredSummary?.total ||
                                  (visitorTimeRange === 'all' ? visitorsData?.summary?.totalStoredSessions : 0) ||
                                  visitorsData?.recentVisitorLogs?.length ||
                                  1;
                                const pct = Math.min(100, Math.round((c.count / total) * 100));
                                return (
                                  <div key={idx} className="space-y-1">
                                    <div className="flex items-center justify-between text-xs font-semibold">
                                      <span className="text-slate-800 truncate max-w-[240px]">📍 {c.country || 'India'}</span>
                                      <span className="text-slate-500 font-mono text-[11px]">{c.count} sessions ({pct}%)</span>
                                    </div>
                                    <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                                      <div className="bg-emerald-500 h-1.5 rounded-full" style={{ width: `${pct}%` }} />
                                    </div>
                                  </div>
                                );
                              })
                            ) : (
                              <p className="text-xs text-slate-400 italic">No geographic data recorded yet.</p>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Search and Filters Bar */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                        <div className="relative flex-1 max-w-md">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Filter by IP, Name, Email, Country, OS, Browser, Page..."
                            value={visitorSearch}
                            onChange={(e) => { setVisitorSearch(e.target.value); setVisitorPage(1); }}
                            className="w-full pl-10 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:border-indigo-500 focus:bg-white transition-all"
                          />
                          {visitorSearch && (
                            <button
                              type="button"
                              onClick={() => { setVisitorSearch(''); setVisitorPage(1); }}
                              aria-label="Clear search"
                              className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold">
                          <button
                            onClick={() => { setVisitorFilter('all'); setVisitorPage(1); }}
                            className={`px-3 py-1.5 rounded-lg transition-all ${visitorFilter === 'all'
                              ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                              : 'text-slate-600 hover:text-slate-900'
                              }`}
                          >
                            All Logs
                          </button>
                          <button
                            onClick={() => { setVisitorFilter('active'); setVisitorPage(1); }}
                            className={`px-3 py-1.5 rounded-lg transition-all flex items-center space-x-1 ${visitorFilter === 'active'
                              ? 'bg-white text-emerald-700 shadow-xs border border-slate-200'
                              : 'text-slate-600 hover:text-slate-900'
                              }`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
                            <span>Active Now</span>
                          </button>
                          <button
                            onClick={() => { setVisitorFilter('registered'); setVisitorPage(1); }}
                            className={`px-3 py-1.5 rounded-lg transition-all ${visitorFilter === 'registered'
                              ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                              : 'text-slate-600 hover:text-slate-900'
                              }`}
                          >
                            Registered Users
                          </button>
                          <button
                            onClick={() => { setVisitorFilter('guest'); setVisitorPage(1); }}
                            className={`px-3 py-1.5 rounded-lg transition-all ${visitorFilter === 'guest'
                              ? 'bg-white text-slate-800 shadow-xs border border-slate-200'
                              : 'text-slate-600 hover:text-slate-900'
                              }`}
                          >
                            Guests
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Telemetry Matrix Table */}
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
                      <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 font-mono flex items-center space-x-2">
                          <Radio className="w-3.5 h-3.5 text-indigo-600" />
                          <span>Live Telemetry & Historical Session Grid</span>
                        </h3>
                        <span className="text-[11px] font-mono text-slate-400">Auto-polling every 5 seconds</span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs text-slate-600 border-collapse">
                          <thead className="bg-slate-50/80 text-[10px] uppercase font-mono tracking-wider text-slate-500 border-b border-slate-200 font-bold">
                            <tr>
                              <th className="px-4 py-3">Pulse</th>
                              <th className="px-4 py-3">Visitor Identity</th>
                              <th className="px-4 py-3">IP Address & Origin</th>
                              <th className="px-4 py-3">Device & Environment</th>
                              <th className="px-4 py-3">Current Location (Page)</th>
                              <th className="px-4 py-3">Session Pulses & Duration</th>
                              <th className="px-4 py-3">Lifetime Visits (IP / User)</th>
                              <th className="px-4 py-3">First Seen</th>
                              <th className="px-4 py-3">Last Active Pulse</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white font-medium">
                            {paginatedVisitorLogs.length === 0 ? (
                              <tr>
                                <td colSpan={9} className="px-4 py-12 text-center text-slate-400 font-medium">
                                  <div className="flex flex-col items-center justify-center space-y-2">
                                    <Globe className="w-8 h-8 text-slate-300 stroke-1" />
                                    <p className="text-xs font-bold text-slate-600">No visitor records matching your current filter.</p>
                                    <p className="text-[11px] text-slate-400">Heartbeats will automatically record as visitors navigate the portal.</p>
                                  </div>
                                </td>
                              </tr>
                            ) : (
                              paginatedVisitorLogs.map((v, idx) => {
                                const liveVisitor = activeVisitorMap.get(v.sessionId);
                                const isActive = Boolean(liveVisitor);
                                const lastSeenDate = v.lastSeen ? new Date(v.lastSeen) : null;
                                const firstSeenDate = v.firstSeen ? new Date(v.firstSeen) : null;
                                const secsSince = lastSeenDate ? Math.round((Date.now() - lastSeenDate.getTime()) / 1000) : 9999;

                                let timeAgoStr = 'Unknown';
                                if (secsSince < 10) timeAgoStr = 'Just now';
                                else if (secsSince < 60) timeAgoStr = `${secsSince}s ago`;
                                else if (secsSince < 3600) timeAgoStr = `${Math.floor(secsSince / 60)}m ago`;
                                else if (secsSince < 86400) timeAgoStr = `${Math.floor(secsSince / 3600)}h ago`;
                                else timeAgoStr = `${Math.floor(secsSince / 86400)}d ago`;

                                const durationSec = v.durationSeconds || 0;
                                const durationDisplay = durationSec > 60
                                  ? `${Math.floor(durationSec / 60)}m ${durationSec % 60}s`
                                  : `${durationSec}s`;

                                const DeviceIcon = v.deviceType === 'Mobile' ? Smartphone : v.deviceType === 'Tablet' ? Smartphone : Laptop;

                                return (
                                  <tr
                                    key={v.id || idx}
                                    className={`hover:bg-slate-50 transition-colors ${isActive ? 'bg-emerald-50/20' : ''}`}
                                  >
                                    {/* Pulse / Status */}
                                    <td className="px-4 py-3 whitespace-nowrap">
                                      {isActive ? (
                                        <span className="inline-flex items-center space-x-1.5 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-mono font-bold">
                                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping inline-block" />
                                          <span>LIVE</span>
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200 text-[10px] font-mono">
                                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400 inline-block" />
                                          <span>Offline</span>
                                        </span>
                                      )}
                                    </td>

                                    {/* Candidate / Visitor Identity */}
                                    <td className="px-4 py-3">
                                      {v.isRegistered ? (
                                        <div className="space-y-0.5">
                                          <div className="flex items-center flex-wrap gap-1.5">
                                            <span className="font-bold text-slate-900">{v.candidateName || 'Registered User'}</span>
                                            <span className="px-1.5 py-0.2 rounded text-[9px] font-extrabold uppercase bg-indigo-50 text-indigo-700 border border-indigo-200">
                                              Member
                                            </span>
                                            {isActive && (
                                              liveVisitor?.isRegistered ? (
                                                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                  Signed In
                                                </span>
                                              ) : (
                                                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200" title="12h session expired or logged out — currently browsing as Guest">
                                                  Logged Out (Guest)
                                                </span>
                                              )
                                            )}
                                          </div>
                                          <div className="text-[10px] text-slate-500 font-mono">{v.candidateEmail || 'No email stored'}</div>
                                        </div>
                                      ) : (
                                        <div className="space-y-0.5">
                                          <div className="flex items-center space-x-1.5">
                                            <span className="font-semibold text-slate-700">{v.candidateName || 'Guest Visitor'}</span>
                                            <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-slate-100 text-slate-500 border border-slate-200">
                                              Guest
                                            </span>
                                          </div>
                                          <div className="text-[10px] text-slate-400 font-mono truncate max-w-[140px]" title={v.sessionId}>
                                            ID: {v.sessionId?.substring(0, 14)}...
                                          </div>
                                        </div>
                                      )}
                                    </td>

                                    {/* IP Address & Country */}
                                    <td className="px-4 py-3 whitespace-nowrap">
                                      <div className="space-y-0.5">
                                        <div className="font-mono font-bold text-slate-800 text-[11px]">
                                          {v.ipAddress || '127.0.0.1'}
                                        </div>
                                        <div className="flex items-center space-x-1 text-[10px] text-slate-500">
                                          <MapPin className="w-3 h-3 text-rose-500" />
                                          <span className="font-semibold">{v.country || 'India 🇮🇳'}</span>
                                        </div>
                                      </div>
                                    </td>

                                    {/* Device & Environment */}
                                    <td className="px-4 py-3 whitespace-nowrap">
                                      <div className="flex items-center space-x-2">
                                        <div className="p-1.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200">
                                          <DeviceIcon className="w-3.5 h-3.5" />
                                        </div>
                                        <div>
                                          <div className="font-bold text-slate-800 text-[11px]">
                                            {v.os || 'Windows'} • {v.browser || 'Chrome'}
                                          </div>
                                          <div className="text-[10px] text-slate-400">
                                            {v.deviceType || 'Desktop'}
                                          </div>
                                        </div>
                                      </div>
                                    </td>

                                    {/* Active Location (Current Page) */}
                                    <td className="px-4 py-3 whitespace-nowrap">
                                      <div className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-mono text-[11px] border border-slate-200">
                                        <Compass className="w-3 h-3 text-indigo-500" />
                                        <span className="font-bold">{v.currentPage || '/'}</span>
                                      </div>
                                    </td>

                                    {/* Visits & Duration */}
                                    <td className="px-4 py-3 whitespace-nowrap">
                                      <div className="space-y-0.5">
                                        <div className="font-mono font-bold text-slate-800 text-[11px] flex items-center space-x-1.5">
                                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px]">
                                            {v.visitCount || 1} {v.visitCount === 1 ? 'pulse' : 'pulses'}
                                          </span>
                                        </div>
                                        <div className="text-[10px] text-slate-500 font-mono flex items-center space-x-1">
                                          <Clock className="w-3 h-3 text-slate-400" />
                                          <span>{durationDisplay}</span>
                                        </div>
                                      </div>
                                    </td>

                                    {/* Lifetime Total Visits: IP & User Count */}
                                    <td className="px-4 py-3 whitespace-nowrap">
                                      <div className="space-y-1">
                                        <div className="flex items-center space-x-1.5">
                                          <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono text-[10px] font-bold" title="Total lifetime visits recorded from this IP address">
                                            🌐 IP: {v.ipTotalVisits || 1} {v.ipTotalVisits === 1 ? 'visit' : 'visits'}
                                          </span>
                                        </div>
                                        <div className="flex items-center space-x-1.5">
                                          {v.isRegistered && v.candidateEmail ? (
                                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono text-[10px] font-bold" title="Total lifetime sessions from this registered candidate">
                                              👤 User: {v.userTotalVisits || 1} {v.userTotalVisits === 1 ? 'login' : 'logins'}
                                            </span>
                                          ) : (
                                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 border border-slate-200 font-mono text-[9px]">
                                              👤 User: Guest (N/A)
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </td>

                                    {/* First Seen */}
                                    <td className="px-4 py-3 whitespace-nowrap text-[11px] font-mono text-slate-500">
                                      {firstSeenDate
                                        ? `${firstSeenDate.toLocaleDateString()} ${firstSeenDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                                        : 'N/A'}
                                    </td>

                                    {/* Last Active Pulse */}
                                    <td className="px-4 py-3 whitespace-nowrap">
                                      <div className="space-y-0.5">
                                        <div className="font-mono font-bold text-slate-800 text-[11px]">
                                          {timeAgoStr}
                                        </div>
                                        <div className="text-[10px] text-slate-400 font-mono">
                                          {lastSeenDate
                                            ? `${lastSeenDate.toLocaleDateString()} ${lastSeenDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                                            : 'N/A'}
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>

                      {/* Universal Pagination Controls Footer for Visitor Logs */}
                      <div className="p-4 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500 font-medium">
                        <div className="flex items-center gap-2">
                          <span>Showing {filteredVisitorLogs.length > 0 ? (visitorPage - 1) * visitorLimit + 1 : 0} to {Math.min(visitorPage * visitorLimit, filteredVisitorLogs.length)} of {filteredVisitorLogs.length} session records</span>
                          <span className="text-slate-300">|</span>
                          <div className="flex items-center gap-1">
                            <span>Rows:</span>
                            <select
                              value={visitorLimit}
                              onChange={(e) => { setVisitorLimit(Number(e.target.value)); setVisitorPage(1); }}
                              className="bg-white border border-slate-200 rounded px-2 py-0.5 text-xs font-semibold focus:outline-none"
                            >
                              <option value={10}>10</option>
                              <option value={25}>25</option>
                              <option value={50}>50</option>
                              <option value={100}>100</option>
                            </select>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setVisitorPage(p => Math.max(1, p - 1))}
                            disabled={visitorPage <= 1}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 transition"
                          >
                            <ChevronDown className="w-3.5 h-3.5 rotate-90" />
                            Previous
                          </button>
                          <span className="px-2 font-bold text-slate-800">
                            Page {visitorPage} of {totalVisitorPages}
                          </span>
                          <button
                            onClick={() => setVisitorPage(p => Math.min(totalVisitorPages, p + 1))}
                            disabled={visitorPage >= totalVisitorPages}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 transition"
                          >
                            Next
                            <ChevronDown className="w-3.5 h-3.5 -rotate-90" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {visitedSubTabs.has('announcements') && (
                  <div className={activeSubTab === 'announcements' ? '' : 'hidden'}>
                    <AnnouncementManager
                      announcements={announcements}
                      quizzes={quizzes}
                      onSaveAnnouncement={onSaveAnnouncement}
                      onDeleteAnnouncement={onDeleteAnnouncement}
                    />
                  </div>
                )}

                {visitedSubTabs.has('discussions') && (
                  <div className={activeSubTab === 'discussions' ? '' : 'hidden'}>
                    <StudentDoubtsManager quizzes={quizzes} />
                  </div>
                )}

                {visitedSubTabs.has('question_reports') && (
                  <div className={activeSubTab === 'question_reports' ? '' : 'hidden'}>
                    <QuestionReportsManager quizzes={quizzes} onEditQuiz={handleEditQuizClick} />
                  </div>
                )}

                {visitedSubTabs.has('lis_tools') && (
                  <div className={activeSubTab === 'lis_tools' ? '' : 'hidden'}>
                    <LisToolsManager />
                  </div>
                )}

                {visitedSubTabs.has('banners') && (
                  <div className={activeSubTab === 'banners' ? '' : 'hidden'}>
                    <BannerManager quizzes={quizzes} />
                  </div>
                )}

                {visitedSubTabs.has('catalog_display') && (
                  <div className={activeSubTab === 'catalog_display' ? '' : 'hidden'}>
                    <CatalogDisplayManager
                      quizzes={quizzes}
                      settings={catalogDisplaySettings}
                      onUpdateSettings={onUpdateCatalogDisplaySettings || (() => {})}
                    />
                  </div>
                )}

                {visitedSubTabs.has('qotd') && (
                  <div className={activeSubTab === 'qotd' ? '' : 'hidden'}>
                    <QotdManager />
                  </div>
                )}

                {visitedSubTabs.has('mistakes') && (
                  <div className={activeSubTab === 'mistakes' ? '' : 'hidden'}>
                    <MistakeNotebookManager />
                  </div>
                )}

                {visitedSubTabs.has('ai_studio') && (
                  <div className={activeSubTab === 'ai_studio' ? '' : 'hidden'}>
                    <AiStudioManager />
                  </div>
                )}

                {visitedSubTabs.has('syllabus') && (
                  <div className={activeSubTab === 'syllabus' ? '' : 'hidden'}>
                    <SyllabusManager />
                  </div>
                )}

                {visitedSubTabs.has('exam_countdowns') && (
                  <div className={activeSubTab === 'exam_countdowns' ? '' : 'hidden'}>
                    <ExamCountdownManager />
                  </div>
                )}

                {visitedSubTabs.has('live_reminders') && (
                  <div className={activeSubTab === 'live_reminders' ? '' : 'hidden'}>
                    <LiveRemindersManager />
                  </div>
                )}

                {visitedSubTabs.has('audit') && (
                  <div className={activeSubTab === 'audit' ? '' : 'hidden'}>
                    <AuditLogsManager isActive={isActive && activeSubTab === 'audit'} />
                  </div>
                )}

                {visitedSubTabs.has('emails') && (
                  <div className={activeSubTab === 'emails' ? '' : 'hidden'}>
                    <EmailManager />
                  </div>
                )}


                {/* SubTab: Exams Registry */}
                {activeSubTab === 'manage' && (
                  <div className="bg-white rounded-xl border border-slate-200 space-y-4 p-3.5 sm:p-6">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">Exams Registry</h2>
                        <p className="text-xs text-slate-500">Edit questions, toggle publish status, or export JSON</p>
                      </div>
                      <span className="text-xs text-slate-500 font-mono">
                        Total: <strong className="text-slate-800">{filteredQuizzes.length}</strong>
                      </span>
                    </div>

                    {/* Exam Search & Status Filter Toolbar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                      <div className="flex flex-wrap items-center gap-2.5 flex-1">
                        <div className="relative min-w-[220px] flex-1 max-w-md">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Search exams by title, topic, description..."
                            value={quizSearchQuery}
                            onChange={(e) => { setQuizSearchQuery(e.target.value); setQuizPage(1); }}
                            className="w-full pl-8 pr-8 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-slate-400"
                          />
                          {quizSearchQuery && (
                            <button
                              type="button"
                              onClick={() => { setQuizSearchQuery(''); setQuizPage(1); }}
                              aria-label="Clear search"
                              className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <select
                          value={quizStatusFilter}
                          onChange={(e) => { setQuizStatusFilter(e.target.value as any); setQuizPage(1); }}
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white focus:outline-none"
                        >
                          <option value="all">All Statuses</option>
                          <option value="published">Published Only</option>
                          <option value="draft">Drafts Only</option>
                        </select>
                      </div>
                    </div>

                    {filteredQuizzes.length === 0 ? (
                      <div className="text-center py-12 text-slate-500 font-medium text-xs">
                        {quizzes.length === 0
                          ? 'No exams published yet. Click "Create New Exam" above to upload your first exam file.'
                          : 'No exams found matching your search and filter criteria.'}
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {paginatedQuizzes.map((quiz) => (
                          <div key={quiz.id} className="py-4 flex flex-col gap-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                                    {quiz.topic}
                                  </span>
                                  <h3 className="font-bold text-slate-900 text-sm break-words">{quiz.title}</h3>
                                </div>
                                {quiz.description && (
                                  <p className="text-xs text-slate-500 line-clamp-1">{quiz.description}</p>
                                )}
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-400 font-mono pt-0.5">
                                  <span>{quiz.questionCount ?? quiz.questions?.length ?? 0} Questions</span>
                                  <span>•</span>
                                  <span className="inline-flex items-center space-x-1">
                                    <Clock className="w-3 h-3 text-amber-600" />
                                    <span>{quiz.timeLimitMinutes} Mins</span>
                                  </span>
                                  <span>•</span>
                                  <span>{Number(quiz.passingPercentage) > 0 ? `Pass: ${quiz.passingPercentage}%` : 'No Cutoff (Practice)'}</span>
                                  {quiz.negativeMarks ? <span className="text-rose-600 font-bold">• Neg: -{quiz.negativeMarks}</span> : null}
                                  {(() => {
                                    const quizResults = allAttemptResults.filter(r => r.quizId === quiz.id);
                                    if (quizResults.length === 0) return null;
                                    const avgPct = Math.round(quizResults.reduce((s, r) => s + r.percentage, 0) / quizResults.length);
                                    return (
                                      <span className="text-slate-600 font-semibold">
                                        • {quizResults.length} {quizResults.length === 1 ? 'attempt' : 'attempts'} (Avg {avgPct}%)
                                      </span>
                                    );
                                  })()}
                                </div>
                              </div>

                              {/* Top-right Status Pill */}
                              {quiz.isPublished ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                  Live
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                                  Draft
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {/* Preview Quiz Button (Student View Sandbox) */}
                                <button
                                  type="button"
                                  onClick={() => handlePreviewQuizClick(quiz)}
                                  disabled={loadingQuizActionId === quiz.id}
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 border border-slate-300 flex items-center gap-1 transition-all shadow-2xs cursor-pointer"
                                  title="Preview how this exam looks to students (responses are not saved)"
                                >
                                  <Eye className="w-3.5 h-3.5 text-slate-600" />
                                  <span>Preview</span>
                                </button>

                                {/* Edit Quiz Button (Addressing Point #4!) */}
                                <button
                                  onClick={() => handleEditQuizClick(quiz)}
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 flex items-center space-x-1 transition-all cursor-pointer"
                                  title="Edit questions, time limit, and sectional rules"
                                >
                                  <Edit className="w-3.5 h-3.5 text-indigo-600" />
                                  <span>Edit Quiz</span>
                                </button>

                                {/* Publish/Unpublish Action */}
                                {quiz.isPublished ? (
                                  <button
                                    type="button"
                                    onClick={() => onTogglePublish(quiz)}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-amber-50 text-amber-700 hover:text-amber-800 border border-amber-300 hover:border-amber-400 flex items-center gap-1 transition-all shadow-2xs cursor-pointer"
                                    title="Unpublish this exam: hides it from students immediately"
                                  >
                                    <EyeOff className="w-3.5 h-3.5 text-amber-600" />
                                    <span>Unpublish</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onTogglePublish(quiz)}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1 transition-all shadow-2xs cursor-pointer"
                                    title="Publish this exam: makes it live in the student catalog"
                                  >
                                    <Eye className="w-3.5 h-3.5 text-white" />
                                    <span>Publish</span>
                                  </button>
                                )}

                                {/* Free Guest Demo Paper Toggle (No Login Wall) */}
                                {onToggleGuestDemo && quiz.isPublished && (
                                  <button
                                    type="button"
                                    onClick={() => onToggleGuestDemo(quiz)}
                                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1 transition-all shadow-2xs cursor-pointer ${
                                      quiz.isGuestDemo
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                                    }`}
                                    title={quiz.isGuestDemo ? 'Active Free Open Demo Paper (guests can attempt without login). Click to disable.' : 'Enable Free Open Demo mode so guests can try this full paper without login'}
                                  >
                                    <span>{quiz.isGuestDemo ? 'Free Demo: ON' : 'Set Free Demo'}</span>
                                  </button>
                                )}

                                {/* Copy Direct Shareable Exam Link */}
                                <button
                                  type="button"
                                  onClick={() => handleCopyQuizLink(quiz)}
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 border border-slate-300 flex items-center gap-1 transition-all shadow-2xs cursor-pointer"
                                  title="Copy clean shareable link for students (WhatsApp / Telegram)"
                                >
                                  {copiedQuizId === quiz.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      <span className="text-emerald-700">Copied!</span>
                                    </>
                                  ) : (
                                    <>
                                      <Share2 className="w-3.5 h-3.5 text-blue-600" />
                                      <span>Copy Link</span>
                                    </>
                                  )}
                                </button>

                                {/* WhatsApp Direct Share */}
                                <a
                                  href={`https://api.whatsapp.com/send?text=${encodeURIComponent(
                                    `📝 *${quiz.title}*\n📊 ${quiz.questionCount ?? quiz.questions?.length ?? 0} MCQs | ⏱️ ${quiz.timeLimitMinutes > 0 ? `${quiz.timeLimitMinutes} Mins` : 'Untimed'} | 📚 ${quiz.topic}\n🎯 Free CBT Mock Test on Evalnium\n👉 Attempt Now: ${window.location.origin}/exam/${encodeURIComponent(quiz.slug || quiz.id)}`
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1 transition-all shadow-2xs cursor-pointer"
                                  title="Share direct formatted message to WhatsApp"
                                >
                                  <span>📲 WhatsApp</span>
                                </a>

                                {/* Email Results to Candidates Button */}
                                <button
                                  type="button"
                                  onClick={() => handleDispatchResultEmails(quiz)}
                                  disabled={dispatchingResultId === quiz.id}
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 hover:border-indigo-300 flex items-center gap-1 transition-all shadow-2xs cursor-pointer disabled:opacity-50"
                                  title="Email results scorecard notification to all candidates who attempted this exam"
                                >
                                  <Mail className="w-3.5 h-3.5 text-indigo-600" />
                                  <span>{dispatchingResultId === quiz.id ? 'Sending...' : 'Email Results'}</span>
                                </button>

                                <button
                                  onClick={() => handleExportJSON(quiz)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 border border-slate-200 cursor-pointer"
                                  title="Export JSON"
                                >
                                  <FileDown className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  onClick={() => handleRequestDeleteQuiz(quiz)}
                                  className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 border border-rose-200/80 cursor-pointer"
                                  title="Delete Quiz"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Universal Pagination Controls Footer */}
                    <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500 font-medium border-t border-slate-100">
                      <div className="flex items-center gap-2">
                        <span>Showing {filteredQuizzes.length > 0 ? (quizPage - 1) * quizLimit + 1 : 0} to {Math.min(quizPage * quizLimit, filteredQuizzes.length)} of {filteredQuizzes.length} exams</span>
                        <span className="text-slate-300">|</span>
                        <div className="flex items-center gap-1">
                          <span>Rows:</span>
                          <select
                            value={quizLimit}
                            onChange={(e) => { setQuizLimit(Number(e.target.value)); setQuizPage(1); }}
                            className="bg-white border border-slate-200 rounded px-2 py-0.5 text-xs font-semibold focus:outline-none"
                          >
                            <option value={10}>10</option>
                            <option value={20}>20</option>
                            <option value={50}>50</option>
                            <option value={100}>100</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setQuizPage(p => Math.max(1, p - 1))}
                          disabled={quizPage <= 1}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 transition"
                        >
                          <ChevronDown className="w-3.5 h-3.5 rotate-90" />
                          Previous
                        </button>
                        <span className="px-2 font-bold text-slate-800">
                          Page {quizPage} of {totalQuizPages}
                        </span>
                        <button
                          onClick={() => setQuizPage(p => Math.min(totalQuizPages, p + 1))}
                          disabled={quizPage >= totalQuizPages}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 transition"
                        >
                          Next
                          <ChevronDown className="w-3.5 h-3.5 -rotate-90" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* SubTab: Exam Candidate Responses & Submissions */}
                {activeSubTab === 'exam_responses' && (
                  <div className="bg-white rounded-xl border border-slate-200 space-y-5 p-5 sm:p-6 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">Exam Submissions &amp; Candidate Responses</h2>
                        <p className="text-xs text-slate-500">
                          Inspect individual candidate answer keys, scores, and manage attempt histories grouped by assessment
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold font-mono">
                          {allAttemptResults.length} Total Submissions
                        </span>
                      </div>
                    </div>

                    {/* Quick Metrics Cards */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Total Exams</span>
                        <span className="text-lg font-extrabold text-slate-900">{quizzes.length}</span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Attempted Exams</span>
                        <span className="text-lg font-extrabold text-indigo-600">
                          {quizzes.filter(q => allAttemptResults.some(r => r.quizId === q.id)).length}
                        </span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Total Attempts</span>
                        <span className="text-lg font-extrabold text-blue-600">{allAttemptResults.length}</span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Overall Pass Rate</span>
                        <span className="text-lg font-extrabold text-emerald-600">
                          {allAttemptResults.length > 0
                            ? `${Math.round((allAttemptResults.filter(r => r.passed).length / allAttemptResults.length) * 100)}%`
                            : '0%'}
                        </span>
                      </div>
                    </div>

                    {/* Search bar */}
                    <div className="relative max-w-md">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Search exams by title or topic..."
                        value={examResponsesSearch}
                        onChange={(e) => setExamResponsesSearch(e.target.value)}
                        className="w-full pl-8 pr-8 py-2 text-xs font-medium rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-slate-400"
                      />
                      {examResponsesSearch && (
                        <button
                          type="button"
                          onClick={() => setExamResponsesSearch('')}
                          aria-label="Clear search"
                          className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Exams List Accordion */}
                    <div className="space-y-3">
                      {quizzes
                        .filter(q => {
                          const s = examResponsesSearch.toLowerCase().trim();
                          if (!s) return true;
                          return q.title.toLowerCase().includes(s) || (q.topic && q.topic.toLowerCase().includes(s));
                        })
                        .map(q => {
                          const quizAttempts = allAttemptResults.filter(r => r.quizId === q.id);
                          const isExpanded = expandedExamResponses === q.id;
                          const isNoCutoff = !q.passingPercentage || Number(q.passingPercentage) <= 0;
                          const passedCount = isNoCutoff
                            ? quizAttempts.length
                            : quizAttempts.filter(r => r.percentage >= Number(q.passingPercentage)).length;
                          const avgPct = quizAttempts.length > 0
                            ? Math.round(quizAttempts.reduce((sum, r) => sum + r.percentage, 0) / quizAttempts.length)
                            : 0;

                          return (
                            <div
                              key={q.id}
                              className="border border-slate-200 rounded-2xl overflow-hidden transition-all bg-white"
                            >
                              {/* Header Row */}
                              <div
                                onClick={() => setExpandedExamResponses(isExpanded ? null : q.id)}
                                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/70 transition-colors select-none"
                              >
                                <div className="flex items-start sm:items-center gap-3 min-w-0">
                                  <div className={`p-2 rounded-xl shrink-0 ${quizAttempts.length > 0 ? 'bg-indigo-50 text-indigo-600 border border-indigo-200' : 'bg-slate-100 text-slate-400'}`}>
                                    <Layers className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 truncate">{q.title}</h4>
                                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                                        {q.topic || 'General'}
                                      </span>
                                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                        {q.questionCount ?? q.questions?.length ?? 0} Qs
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                                      {Number(q.passingPercentage) > 0 ? `Pass Mark: ${q.passingPercentage}%` : 'No Cutoff (Practice)'} | Time: {Number(q.timeLimitMinutes) > 0 ? `${q.timeLimitMinutes}m` : 'Untimed'}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                                  <div className="text-right">
                                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-extrabold ${quizAttempts.length > 0 ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-500'}`}>
                                      {quizAttempts.length} Submissions
                                    </span>
                                    {quizAttempts.length > 0 && (
                                      <p className="text-[10px] text-slate-400 font-semibold mt-0.5">
                                        {isNoCutoff ? `Avg: ${avgPct}% • Practice Mode` : `Avg: ${avgPct}% • Pass: ${Math.round((passedCount / quizAttempts.length) * 100)}%`}
                                      </p>
                                    )}
                                  </div>
                                  <div className="p-1 rounded-lg text-slate-400 hover:text-slate-700">
                                    {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                                  </div>
                                </div>
                              </div>

                              {/* Expanded Content: Submissions under this exam */}
                              {isExpanded && (
                                <div className="bg-slate-50/70 border-t border-slate-200 p-4 space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                                    <p className="text-[11px] font-bold text-slate-600 uppercase tracking-wider min-w-0">
                                      Candidate Submissions ({quizAttempts.length})
                                    </p>
                                    {quizAttempts.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteAllQuizAttempts(q.id, q.title, quizAttempts.length);
                                        }}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-600 hover:text-rose-700 border border-rose-200 text-[11px] font-bold transition-all shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
                                        title="Permanently wipe all submissions for this exam"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>Clear All ({quizAttempts.length}) Submissions</span>
                                      </button>
                                    )}
                                  </div>

                                  {quizAttempts.length === 0 ? (
                                    <div className="p-6 text-center text-slate-400 text-xs font-medium bg-white rounded-xl border border-slate-200/80">
                                      No candidates have attempted this exam yet.
                                    </div>
                                  ) : (
                                    <div className="space-y-2">
                                      {quizAttempts.map(r => {
                                        const isPassed = isNoCutoff ? true : r.percentage >= Number(q.passingPercentage);
                                        return (
                                          <div
                                            key={r.id}
                                            className="flex flex-col sm:flex-row sm:items-center justify-between bg-white rounded-xl border border-slate-200 px-4 py-3 shadow-2xs gap-3 hover:border-slate-300 transition-colors"
                                          >
                                            <div className="flex items-start sm:items-center gap-3 min-w-0">
                                              <span className={`px-2.5 py-1 rounded-lg text-xs font-extrabold shrink-0 ${isNoCutoff ? 'bg-slate-100 text-slate-700' : isPassed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                                {isNoCutoff ? `${r.percentage}% • Practice` : `${r.percentage}% ${isPassed ? '✓ PASSED' : '✗ FAILED'}`}
                                              </span>
                                              <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                  <span className="font-bold text-slate-900 text-xs">{r.candidateName}</span>
                                                  {r.candidateEmail && (
                                                    <span className="text-[11px] text-slate-400 font-mono">({r.candidateEmail})</span>
                                                  )}
                                                </div>
                                                <p className="text-[11px] text-slate-500 font-medium">
                                                  Score: <strong>{r.score}</strong>/{r.maxScore} marks • Time Spent: {Math.floor((r.timeSpentSeconds || 0) / 60)}m {(r.timeSpentSeconds || 0) % 60}s • Attempted: {new Date(r.attemptedAt).toLocaleDateString()} at {new Date(r.attemptedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                </p>
                                              </div>
                                            </div>

                                            <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  setViewingResult(r as QuizAttemptResult);
                                                }}
                                                className="px-2.5 py-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 border border-indigo-200 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
                                                title="View candidate's full question-by-question responses"
                                              >
                                                <Eye className="w-3.5 h-3.5" />
                                                <span>RESPONSES</span>
                                              </button>
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleDeleteResult(r.id, `${r.candidateName} (${q.title})`);
                                                }}
                                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 border border-rose-200 transition-all cursor-pointer"
                                                title="Permanently delete this single attempt"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}

                </Suspense>
              </div>
            </div>

            {viewingResult && (
              <Suspense fallback={null}>
                <CandidateResponseModal
                  attemptResult={viewingResult}
                  quiz={viewingResultQuiz?.id === viewingResult.quizId ? viewingResultQuiz : (quizzes.find(q => q.id === viewingResult.quizId) || null)}
                  onClose={() => {
                    setViewingResult(null);
                    setViewingResultQuiz(null);
                  }}
                />
              </Suspense>
            )}

            {viewingBookmarksCandidate && (
              <Suspense fallback={null}>
                <CandidateBookmarksModal
                  candidateName={viewingBookmarksCandidate.name}
                  candidateEmail={viewingBookmarksCandidate.email}
                  candidateUid={viewingBookmarksCandidate.uid}
                  onClose={() => setViewingBookmarksCandidate(null)}
                />
              </Suspense>
            )}

            {previewingQuiz && (
              <Suspense fallback={null}>
                <QuizPreviewModal
                  quiz={previewingQuiz}
                  onClose={() => setPreviewingQuiz(null)}
                />
              </Suspense>
            )}

            <ConfirmModal
              isOpen={Boolean(pendingDelete)}
              title={pendingDelete?.title || 'Confirm Delete'}
              itemName={pendingDelete?.itemName}
              message={pendingDelete?.message || ''}
              confirmLabel={pendingDelete?.confirmLabel || 'Yes, Delete'}
              isLoading={isDeletingItem}
              onConfirm={async () => {
                if (!pendingDelete) return;
                try {
                  setIsDeletingItem(true);
                  await pendingDelete.onConfirm();
                  setPendingDelete(null);
                } finally {
                  setIsDeletingItem(false);
                }
              }}
              onCancel={() => setPendingDelete(null)}
            />
          </div>
      );
    };
