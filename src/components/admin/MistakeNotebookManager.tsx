import React, { useState, useEffect, useMemo } from 'react';
import { confirmDialog } from '../../utils/feedback';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  Download,
  Eye,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_MISTAKE_SETTINGS,
  type AdminMistakesOverview,
  type MistakeEntry,
  type MistakeNotebookSettings,
  type MistakeRetestSession,
} from '../../types/mistakes';
import { formatCorrectOptionIds } from '../../utils/listFormat';

const getApiBase = () => (typeof window !== 'undefined' ? '/api' : 'http://localhost:5050/api');

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
}

export const MistakeNotebookManager: React.FC = () => {
  const [subTab, setSubTab] = useState<'analytics' | 'students' | 'controls'>('analytics');
  const [overview, setOverview] = useState<AdminMistakesOverview | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<MistakeNotebookSettings>(DEFAULT_MISTAKE_SETTINGS);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);

  // Backfill state
  const [backfilling, setBackfilling] = useState<boolean>(false);
  const [backfillMsg, setBackfillMsg] = useState<string | null>(null);

  // Search filters
  const [hardestSearch, setHardestSearch] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState<string>('');

  // Student Drill-down modal state
  const [selectedStudent, setSelectedStudent] = useState<{
    email: string;
    name: string;
    loading: boolean;
    items: MistakeEntry[];
    sessions: MistakeRetestSession[];
  } | null>(null);

  const fetchOverview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/admin/mistakes/overview`, { credentials: 'include' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Failed to load Mistake Notebook overview (${res.status})`);
      }
      const data: AdminMistakesOverview = await res.json();
      setOverview(data);
      setSettingsForm(data.settings || DEFAULT_MISTAKE_SETTINGS);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to fetch Mistake Notebook data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    setSettingsMsg(null);
    try {
      const res = await fetch(`${getApiBase()}/admin/mistakes/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(settingsForm),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Failed to save settings.');
      }
      const json = await res.json();
      setSettingsForm(json.settings);
      setSettingsMsg('Settings saved & logged to Audit Studio.');
      await fetchOverview();
    } catch (e) {
      setSettingsMsg(e instanceof Error ? e.message : 'Error saving settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleBackfill = async () => {
    const ok = await confirmDialog({
      title: 'Backfill Mistake Notebooks',
      message: 'Scan past submitted exam results and populate Mistake Notebooks for all students? Existing entries will not be duplicated.',
      confirmText: 'Run Backfill',
    });
    if (!ok) {
      return;
    }
    setBackfilling(true);
    setBackfillMsg(null);
    try {
      const res = await fetch(`${getApiBase()}/admin/mistakes/backfill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ limit: 500 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Backfill failed.');
      setBackfillMsg(`Scanned ${json.scannedResults} exam results and synced ${json.totalMistakesSynced} mistake entries.`);
      await fetchOverview();
    } catch (e) {
      setBackfillMsg(e instanceof Error ? e.message : 'Backfill failed.');
    } finally {
      setBackfilling(false);
    }
  };

  const openStudentDrilldown = async (email: string, name: string) => {
    setSelectedStudent({ email, name, loading: true, items: [], sessions: [] });
    try {
      const res = await fetch(`${getApiBase()}/admin/mistakes/student?email=${encodeURIComponent(email)}`, {
        credentials: 'include',
      });
      const json = await res.json();
      setSelectedStudent({
        email,
        name,
        loading: false,
        items: Array.isArray(json.items) ? json.items : [],
        sessions: Array.isArray(json.sessions) ? json.sessions : [],
      });
    } catch {
      setSelectedStudent((prev) => (prev ? { ...prev, loading: false } : null));
    }
  };

  const handleAdminStatusChange = async (id: number, status: 'active' | 'mastered' | 'dismissed') => {
    await fetch(`${getApiBase()}/admin/mistakes/item/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ status }),
    });
    if (selectedStudent) {
      await openStudentDrilldown(selectedStudent.email, selectedStudent.name);
    }
    fetchOverview();
  };

  const handleAdminDeleteItem = async (id: number) => {
    const ok = await confirmDialog({
      title: 'Delete Mistake Record',
      message: 'Permanently delete this mistake record?',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    await fetch(`${getApiBase()}/admin/mistakes/item/${id}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (selectedStudent) {
      await openStudentDrilldown(selectedStudent.email, selectedStudent.name);
    }
    fetchOverview();
  };

  const exportStudentCsv = () => {
    if (!selectedStudent) return;
    const headers = ['Question ID', 'Exam Title', 'Topic', 'Status', 'Wrong Count', 'Last Wrong Choice', 'Correct Answer', 'Question Text', 'Last Missed'];
    const rows = selectedStudent.items.map((it) => [
      it.questionId,
      it.quizTitle,
      it.question.topic || '',
      it.status,
      String(it.wrongCount),
      it.lastSelectedOption || '',
      formatCorrectOptionIds(it.question),
      (it.question.questionEnglish || it.question.questionText || '').replace(/\s+/g, ' '),
      it.lastMissedAt,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((cell) => `"${String(cell || '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mistakes-${selectedStudent.email.replace(/[^a-z0-9]/gi, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredHardest = useMemo(() => {
    const list = overview?.hardestQuestions || [];
    if (!hardestSearch.trim()) return list;
    const q = hardestSearch.toLowerCase();
    return list.filter(
      (r) =>
        r.questionText.toLowerCase().includes(q) ||
        r.quizTitle.toLowerCase().includes(q) ||
        r.topic.toLowerCase().includes(q)
    );
  }, [overview?.hardestQuestions, hardestSearch]);

  const filteredStudents = useMemo(() => {
    const list = overview?.students || [];
    if (!studentSearch.trim()) return list;
    const q = studentSearch.toLowerCase();
    return list.filter(
      (s) =>
        s.candidateName.toLowerCase().includes(q) ||
        s.candidateEmail.toLowerCase().includes(q)
    );
  }, [overview?.students, studentSearch]);

  const kpis = overview?.kpis;

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Auto Mistake Notebook & Re-Practice</h2>
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
              settingsForm.enabled ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-600'
            }`}>
              {settingsForm.enabled ? 'Active' : 'Paused'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Track portal-wide wrong questions, inspect student recovery rates, manage anti-piracy & re-test rules, and backfill historical exams.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={fetchOverview}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs font-semibold text-rose-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {/* Sub-tab Switcher */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex w-full sm:w-auto sm:inline-flex items-center gap-1.5 overflow-x-auto">
        {([
          { id: 'analytics', label: 'Analytics & Hardest Qs', icon: BarChart3 },
          { id: 'students', label: `Student Ledger (${overview?.students.length || 0})`, icon: Users },
          { id: 'controls', label: 'Controls & Protection', icon: Settings },
        ] as const).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition-colors shrink-0 ${
                subTab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ANALYTICS & HARDEST QUESTIONS */}
      {subTab === 'analytics' && (
        <div className="space-y-5">
          {/* KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Active Mistakes</div>
              <div className="text-2xl font-bold text-rose-600 mt-1">{kpis?.totalActiveMistakes ?? 0}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Total rows: {kpis?.totalMistakeRows ?? 0}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Mastered & Recovery</div>
              <div className="text-2xl font-bold text-emerald-600 mt-1">
                {kpis?.totalMasteredMistakes ?? 0} <span className="text-sm font-semibold">({kpis?.overallRecoveryRate ?? 0}%)</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">Mastered via Re-Test: {kpis?.totalQuestionsMasteredViaRetest ?? 0}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Students Tracked</div>
              <div className="text-2xl font-bold text-indigo-600 mt-1">{kpis?.uniqueStudentsWithMistakes ?? 0}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">With auto-collected mistakes</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Re-Test Sessions</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">{kpis?.totalRetestSessions ?? 0}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Avg accuracy: {kpis?.avgRetestAccuracy ?? 0}%</div>
            </div>
          </div>

          {/* Hardest / Most Missed Questions Leaderboard */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Most Missed Questions (Portal-Wide Intelligence)</h3>
                <p className="text-xs text-slate-500">Questions where the highest number of students made mistakes — great for identifying tough topics or verifying answer keys.</p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={hardestSearch}
                  onChange={(e) => setHardestSearch(e.target.value)}
                  placeholder="Filter questions or exams..."
                  className="w-full pl-8 pr-3 py-2 sm:py-1.5 text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Question</th>
                    <th className="px-4 py-2.5 font-semibold">Exam</th>
                    <th className="px-4 py-2.5 font-semibold text-center">Students Missed</th>
                    <th className="px-4 py-2.5 font-semibold text-center">Total Wrongs</th>
                    <th className="px-4 py-2.5 font-semibold text-center">Recovery %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHardest.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        No mistake data collected yet. Use &ldquo;Controls &amp; Protection → Backfill Past Results&rdquo; to populate from historical exams.
                      </td>
                    </tr>
                  ) : (
                    filteredHardest.map((row) => (
                      <tr key={row.questionId} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 max-w-md">
                          <div className="font-medium text-slate-900 line-clamp-2">{row.questionText}</div>
                          <div className="text-[10px] text-slate-400 mt-0.5 font-mono">{row.questionId} • {row.topic}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-700 font-medium">{row.quizTitle}</td>
                        <td className="px-4 py-3 text-center font-bold text-rose-600">{row.uniqueStudents}</td>
                        <td className="px-4 py-3 text-center font-semibold text-slate-700">{row.totalWrongs}</td>
                        <td className="px-4 py-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full font-bold ${row.recoveryRate >= 50 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                            {row.recoveryRate}%
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Quiz Breakdown & Recent Re-Test Sessions */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">Exam-Wise Mistake Breakdown</h3>
              </div>
              <div className="overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-100 sticky top-0">
                    <tr>
                      <th className="px-4 py-2 font-semibold">Exam</th>
                      <th className="px-3 py-2 font-semibold text-center">Active</th>
                      <th className="px-3 py-2 font-semibold text-center">Mastered</th>
                      <th className="px-3 py-2 font-semibold text-center">Recovery</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(overview?.quizBreakdown || []).map((q) => (
                      <tr key={q.quizId} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-medium text-slate-800">{q.quizTitle}</td>
                        <td className="px-3 py-2.5 text-center font-semibold text-rose-600">{q.activeMistakes}</td>
                        <td className="px-3 py-2.5 text-center font-semibold text-emerald-600">{q.masteredMistakes}</td>
                        <td className="px-3 py-2.5 text-center font-bold text-slate-700">{q.recoveryRate}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">Recent Student Re-Test Sessions</h3>
              </div>
              <div className="overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-100 sticky top-0">
                    <tr>
                      <th className="px-4 py-2 font-semibold">Student</th>
                      <th className="px-3 py-2 font-semibold text-center">Score</th>
                      <th className="px-3 py-2 font-semibold text-center">Mastered</th>
                      <th className="px-3 py-2 font-semibold">When</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(overview?.recentSessions || []).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-slate-400">No Mistake Re-Tests submitted yet.</td>
                      </tr>
                    ) : (
                      (overview?.recentSessions || []).map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-900">{s.candidateName}</div>
                            <div className="text-[10px] text-slate-400">{s.quizFilter}</div>
                          </td>
                          <td className="px-3 py-2.5 text-center font-bold text-slate-800">
                            {s.correctCount}/{s.totalQuestions} ({s.accuracy}%)
                          </td>
                          <td className="px-3 py-2.5 text-center font-bold text-emerald-600">+{s.masteredCount}</td>
                          <td className="px-3 py-2.5 text-slate-500">
                            {s.completedAt ? new Date(s.completedAt).toLocaleDateString('en-IN') : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: STUDENT LEDGER */}
      {subTab === 'students' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Student-Wise Mistake Ledger</h3>
              <p className="text-xs text-slate-500">Click Inspect to view any student&apos;s exact wrong questions, last chosen options, and re-test history.</p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Search student name or email..."
                className="w-full pl-8 pr-3 py-2 sm:py-1.5 text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Student</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Active</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Mastered</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Recovery %</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Re-Tests</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Avg Accuracy</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">No students found.</td>
                  </tr>
                ) : (
                  filteredStudents.map((s) => (
                    <tr key={s.candidateEmail} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{s.candidateName}</div>
                        <div className="text-[11px] text-slate-500">{s.candidateEmail}</div>
                      </td>
                      <td className="px-3 py-3 text-center font-bold text-rose-600">{s.activeCount}</td>
                      <td className="px-3 py-3 text-center font-bold text-emerald-600">{s.masteredCount}</td>
                      <td className="px-3 py-3 text-center font-semibold text-slate-800">{s.recoveryRate}%</td>
                      <td className="px-3 py-3 text-center font-semibold text-indigo-700">{s.retestCount}</td>
                      <td className="px-3 py-3 text-center text-slate-700">{s.avgRetestAccuracy}%</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => openStudentDrilldown(s.candidateEmail, s.candidateName)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                        >
                          <Eye className="w-3.5 h-3.5" /> Inspect
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CONTROLS & PROTECTION */}
      {subTab === 'controls' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Collection & Mastery Rules */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <Settings className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">Collection &amp; Mastery Rules</h3>
            </div>

            {([
              { key: 'enabled', label: 'Enable Mistake Notebook Globally', desc: 'Shows the Mistake Notebook tab inside Student Revision Hub.' },
              { key: 'autoCollectOnSubmit', label: 'Auto-Collect Wrong Questions on Exam Submit', desc: 'Automatically captures missed questions after every completed exam.' },
              { key: 'includeSkippedQuestions', label: 'Also Collect Skipped / Unattempted Questions', desc: 'Default OFF — turn ON if you want skipped questions added too.' },
              { key: 'excludeHiddenResultQuizzes', label: 'Answer-Key Leak Guard (Exclude Hidden-Result Exams)', desc: 'Skips exams whose results/answer keys are hidden until contest closes.' },
              { key: 'allowStudentDismiss', label: 'Allow Students to Remove / Dismiss Mistakes', desc: 'Lets students delete questions from their own Mistake Notebook.' },
            ] as const).map((item) => (
              <label key={item.key} className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-slate-800">{item.label}</div>
                  <div className="text-[11px] text-slate-500">{item.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm[item.key])}
                  onChange={(e) => setSettingsForm((prev) => ({ ...prev, [item.key]: e.target.checked }))}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
              </label>
            ))}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Mastery Threshold</label>
                <select
                  value={settingsForm.masteryThreshold}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, masteryThreshold: Number(e.target.value) }))}
                  className="w-full text-base sm:text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-slate-50"
                >
                  <option value={1}>1× Correct in Re-Test</option>
                  <option value={2}>2× Consecutive Correct</option>
                  <option value={3}>3× Consecutive Correct</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Max Questions / Re-Test</label>
                <input
                  type="number"
                  min={5}
                  max={100}
                  value={settingsForm.maxQuestionsPerRetest}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, maxQuestionsPerRetest: Number(e.target.value) || 25 }))}
                  className="w-full text-base sm:text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-slate-50"
                />
              </div>
            </div>
          </div>

          {/* Re-Test Behavior & Anti-Piracy */}
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <Shield className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">Re-Test Rules &amp; Content Anti-Piracy</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Answer Reveal Mode</label>
                  <select
                    value={settingsForm.revealMode}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, revealMode: e.target.value as 'instant' | 'end_of_test' }))}
                    className="w-full text-base sm:text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-slate-50"
                  >
                    <option value="instant">Instant Feedback + Explanation</option>
                    <option value="end_of_test">End-of-Test Review Only</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Practice Timer Mode</label>
                  <select
                    value={settingsForm.timerMode}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, timerMode: e.target.value as 'off' | 'per_question' | 'total' }))}
                    className="w-full text-base sm:text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-slate-50"
                  >
                    <option value="off">Untimed (Stress-Free)</option>
                    <option value="per_question">Per-Question Countdown</option>
                    <option value="total">Total Re-Test Countdown</option>
                  </select>
                </div>
              </div>

              {settingsForm.timerMode !== 'off' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Seconds Per Question</label>
                  <input
                    type="number"
                    min={15}
                    max={300}
                    value={settingsForm.secondsPerQuestion}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, secondsPerQuestion: Number(e.target.value) || 60 }))}
                    className="w-full text-base sm:text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-slate-50"
                  />
                </div>
              )}

              {([
                { key: 'shuffleQuestions', label: 'Shuffle Questions in Re-Test' },
                { key: 'shuffleOptions', label: 'Shuffle Options in Re-Test (Prevents Memorizing Option Letters)' },
                { key: 'lockOptionOnSelect', label: 'Lock Option on Select during Re-Test' },
                { key: 'preventCopy', label: 'Anti-Piracy: Block Text Copy & Right-Click' },
                { key: 'preventScreenshot', label: 'Anti-Piracy: Screenshot & Print Blur Shield' },
                { key: 'forensicWatermark', label: 'Anti-Piracy: Candidate Forensic Watermark' },
              ] as const).map((item) => (
                <label key={item.key} className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-xs font-semibold text-slate-800">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settingsForm[item.key])}
                    onChange={(e) => setSettingsForm((prev) => ({ ...prev, [item.key]: e.target.checked }))}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                </label>
              ))}

              <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg p-2.5">
                Strict exam proctoring (webcam, mandatory fullscreen, tab-switch auto-submit) is intentionally disabled in Mistake Re-Practice so genuine students can revise comfortably while your question bank remains copy-protected.
              </p>

              <div className="flex items-center justify-between gap-3 pt-2">
                <button
                  onClick={handleSaveSettings}
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingSettings ? 'Saving...' : 'Save Settings'}
                </button>
                {settingsMsg && <span className="text-xs font-semibold text-emerald-700">{settingsMsg}</span>}
              </div>
            </div>

            {/* Historical Backfill Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">Historical Backfill Utility</h3>
              </div>
              <p className="text-xs text-slate-500">
                Populate student Mistake Notebooks from previously submitted exam results (scans up to 500 recent results safely without creating duplicates).
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={handleBackfill}
                  disabled={backfilling}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${backfilling ? 'animate-spin' : ''}`} />
                  {backfilling ? 'Scanning Past Results...' : 'Backfill Mistakes from Past Exams'}
                </button>
                {backfillMsg && <span className="text-xs font-semibold text-indigo-700">{backfillMsg}</span>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Student Drill-Down Modal */}
      {selectedStudent && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white w-full max-w-4xl max-h-[90dvh] rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
              <div className="min-w-0 flex-1">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">{selectedStudent.name}</h3>
                <p className="text-[11px] sm:text-xs text-slate-500 break-all sm:truncate">{selectedStudent.email} • {selectedStudent.items.length} mistakes • {selectedStudent.sessions.length} re-tests</p>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  onClick={exportStudentCsv}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" /> <span className="hidden sm:inline">Export CSV</span><span className="sm:hidden">CSV</span>
                </button>
                <button
                  onClick={() => setSelectedStudent(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {selectedStudent.loading ? (
                <div className="py-12 text-center text-xs text-slate-500">Loading student records...</div>
              ) : (
                <>
                  {selectedStudent.sessions.length > 0 && (
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Re-Test Sessions</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {selectedStudent.sessions.map((s) => (
                          <div key={s.id} className="rounded-xl border border-slate-200 p-3 text-xs flex items-center justify-between">
                            <div>
                              <div className="font-bold text-slate-800">{s.quizFilter}</div>
                              <div className="text-[11px] text-slate-500">
                                {s.completedAt ? new Date(s.completedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'} • {formatDuration(s.timeSpentSeconds)}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-bold text-slate-900">{s.correctCount}/{s.totalQuestions} ({s.accuracy}%)</div>
                              <div className="text-[11px] font-semibold text-emerald-600">+{s.masteredCount} mastered</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Mistake Records</h4>
                    <div className="space-y-2.5">
                      {selectedStudent.items.map((it) => (
                        <div key={it.id} className="rounded-xl border border-slate-200 p-3.5 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">{it.quizTitle}</span>
                              <span className="font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded">Missed {it.wrongCount}×</span>
                              <span className={`font-bold px-2 py-0.5 rounded ${it.status === 'mastered' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                                {it.status.toUpperCase()}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {it.status !== 'mastered' ? (
                                <button
                                  onClick={() => handleAdminStatusChange(it.id, 'mastered')}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 text-emerald-700 font-semibold hover:bg-emerald-100"
                                >
                                  <CheckCircle2 className="w-3 h-3" /> Master
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleAdminStatusChange(it.id, 'active')}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-50 text-amber-700 font-semibold hover:bg-amber-100"
                                >
                                  <RotateCcw className="w-3 h-3" /> Reset
                                </button>
                              )}
                              <button
                                onClick={() => handleAdminDeleteItem(it.id)}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                title="Delete record"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="font-medium text-slate-900">{it.question.questionEnglish || it.question.questionText}</div>
                          <div className="text-[11px] text-slate-600 flex flex-wrap gap-4">
                            <span>Student Last Choice: <strong className="text-rose-700">{it.lastSelectedOption || '—'}</strong></span>
                            <span>Correct: <strong className="text-emerald-700">{formatCorrectOptionIds(it.question)}</strong></span>
                            <span>Re-Test Attempts: <strong>{it.retestAttempts}</strong></span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
