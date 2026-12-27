import React, { useEffect, useState, useCallback } from 'react';
import {
  Flag,
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Eye,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Save,
  X,
} from 'lucide-react';
import type { Quiz } from '../../types/quiz';
import { confirmDialog, toast } from '../../utils/feedback';

interface QuestionReportItem {
  id: number;
  quiz_id: string;
  quiz_title: string;
  question_id: string;
  question_number: number;
  question_text_preview: string | null;
  reported_by_email: string;
  reported_by_name: string | null;
  issue_type: string;
  details: string | null;
  status: 'open' | 'reviewed' | 'resolved' | 'dismissed';
  admin_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
}

interface ReportStats {
  total: number;
  open: number;
  reviewed: number;
  resolved: number;
  dismissed: number;
}

interface ReportSettings {
  enabled: boolean;
  maxReportsPerDay: number;
}

interface QuestionReportsManagerProps {
  quizzes: Quiz[];
  onEditQuiz?: (quiz: Quiz) => void;
}

const ISSUE_LABELS: Record<string, string> = {
  wrong_answer_key: 'Wrong Answer Key',
  typo_grammar: 'Typo / Formatting',
  ambiguous_options: 'Ambiguous Options',
  wrong_explanation: 'Wrong Explanation',
  translation_issue: 'Hindi Translation',
  other: 'Other',
};

export const QuestionReportsManager: React.FC<QuestionReportsManagerProps> = ({
  quizzes,
  onEditQuiz,
}) => {
  const [reports, setReports] = useState<QuestionReportItem[]>([]);
  const [stats, setStats] = useState<ReportStats>({ total: 0, open: 0, reviewed: 0, resolved: 0, dismissed: 0 });
  const [settings, setSettings] = useState<ReportSettings>({ enabled: true, maxReportsPerDay: 15 });
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('open');
  const [issueFilter, setIssueFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalMatching, setTotalMatching] = useState<number>(0);
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadReports = useCallback(async (targetPage = page) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: '15',
        status: statusFilter,
        issueType: issueFilter,
        search: search.trim(),
      });
      const res = await fetch(`/api/admin/question-reports?${params.toString()}`, {
        credentials: 'include',
      });
      const data = await res.json();
      if (data.success) {
        setReports(data.reports || []);
        if (data.stats) setStats(data.stats);
        if (data.settings) setSettings(data.settings);
        if (data.pagination) {
          setTotalPages(data.pagination.totalPages || 1);
          setTotalMatching(data.pagination.totalMatching || 0);
        }
      }
    } catch {
      toast.error('Failed to load question reports.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, issueFilter, search]);

  useEffect(() => {
    loadReports(page);
  }, [page, statusFilter, issueFilter]);

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await fetch('/api/admin/question-reports/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save settings.');
      setSettings(data.settings);
      toast.success('Question reporting settings saved.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUpdateStatus = async (item: QuestionReportItem, nextStatus: QuestionReportItem['status']) => {
    setBusyId(item.id);
    try {
      const adminNote = noteDrafts[item.id] ?? item.admin_note ?? '';
      const res = await fetch(`/api/admin/question-reports/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status: nextStatus, adminNote }),
      });
      if (!res.ok) throw new Error('Could not update status.');
      toast.success(`Report #${item.id} marked ${nextStatus}.`);
      await loadReports(page);
    } catch (err: any) {
      toast.error(err.message || 'Update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: number) => {
    const ok = await confirmDialog({
      title: 'Delete Question Report',
      message: `Permanently delete Report #${id}?`,
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/question-reports/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        toast.success(`Report #${id} deleted.`);
        await loadReports(page);
      }
    } finally {
      setBusyId(null);
    }
  };

  const getStatusBadge = (st: QuestionReportItem['status']) => {
    switch (st) {
      case 'open':
        return 'bg-rose-50 text-rose-700 border-rose-200';
      case 'reviewed':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'resolved':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      default:
        return 'bg-slate-100 text-slate-600 border-slate-200';
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Master Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-blue-700 text-xs font-bold uppercase tracking-wider mb-1">
            <Flag className="w-3.5 h-3.5" />
            <span>Question Quality Assurance</span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Question Error &amp; Answer Key Reports</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Review student-flagged typos, wrong answer keys, and translation issues across all mock tests.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => setSettings((s) => ({ ...s, enabled: e.target.checked }))}
              className="h-4 w-4 accent-blue-700 cursor-pointer"
            />
            <span>Allow Reporting</span>
          </label>
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <span>Max/day:</span>
            <input
              type="number"
              min={1}
              max={100}
              value={settings.maxReportsPerDay}
              onChange={(e) => setSettings((s) => ({ ...s, maxReportsPerDay: Math.max(1, Number(e.target.value) || 15) }))}
              className="w-16 px-2 py-1 bg-white border border-slate-200 rounded text-xs font-bold text-slate-900"
            />
          </div>
          <button
            type="button"
            onClick={handleSaveSettings}
            disabled={savingSettings}
            className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingSettings ? 'Saving...' : 'Save'}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Total', value: stats.total, color: 'text-slate-900', filter: 'all' },
          { label: 'Open', value: stats.open, color: 'text-rose-600', filter: 'open' },
          { label: 'Reviewed', value: stats.reviewed, color: 'text-amber-700', filter: 'reviewed' },
          { label: 'Resolved', value: stats.resolved, color: 'text-emerald-700', filter: 'resolved' },
          { label: 'Dismissed', value: stats.dismissed, color: 'text-slate-500', filter: 'dismissed' },
        ].map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => {
              setStatusFilter(kpi.filter);
              setPage(1);
            }}
            className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
              statusFilter === kpi.filter
                ? 'bg-blue-50/70 border-blue-600'
                : 'bg-white border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{kpi.label}</div>
            <div className={`text-2xl font-bold mt-0.5 ${kpi.color}`}>{kpi.value}</div>
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search quiz, question, student, or note..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setPage(1);
                  loadReports(1);
                }
              }}
              className="w-full pl-9 pr-8 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setPage(1);
                  setTimeout(() => loadReports(1), 0);
                }}
                className="p-0.5 text-slate-400 hover:text-slate-700 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={issueFilter}
            onChange={(e) => {
              setIssueFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50"
          >
            <option value="all">All Issue Types</option>
            {Object.entries(ISSUE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => loadReports(page)}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-700' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
        <span className="text-xs text-slate-500 font-medium">{totalMatching} matching</span>
      </div>

      {/* Reports Queue */}
      <div className="space-y-3">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
            <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-700" />
            Loading question reports...
          </div>
        ) : reports.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            No question reports in this filter.
          </div>
        ) : (
          reports.map((item) => {
            const matchedQuiz = quizzes.find((q) => q.id === item.quiz_id);
            const isBusy = busyId === item.id;
            return (
              <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono font-bold text-slate-500">#{item.id}</span>
                      <span className={`px-2 py-0.5 rounded-full border text-[11px] font-bold uppercase ${getStatusBadge(item.status)}`}>
                        {item.status}
                      </span>
                      <span className="px-2 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-900 text-[11px] font-semibold">
                        {ISSUE_LABELS[item.issue_type] || item.issue_type}
                      </span>
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {item.quiz_title} · Q.{item.question_number || '?'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Reported by <strong className="text-slate-700">{item.reported_by_name || 'Candidate'}</strong> ({item.reported_by_email}) · {new Date(item.created_at).toLocaleString()}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {matchedQuiz && onEditQuiz && (
                      <button
                        type="button"
                        onClick={() => onEditQuiz(matchedQuiz)}
                        className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Quiz</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      disabled={isBusy}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-40"
                      title="Delete report"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {item.question_text_preview && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 leading-relaxed">
                    {item.question_text_preview}
                  </div>
                )}

                {item.details && (
                  <div className="p-3 rounded-lg bg-amber-50/60 border border-amber-200 text-xs text-slate-800">
                    <span className="font-bold text-amber-900">Student Note:</span> {item.details}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Optional admin resolution note (e.g. Fixed answer key to Option B)..."
                    value={noteDrafts[item.id] ?? item.admin_note ?? ''}
                    onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleUpdateStatus(item, 'reviewed')}
                      className="px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Reviewed</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleUpdateStatus(item, 'resolved')}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Resolve</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleUpdateStatus(item, 'dismissed')}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Dismiss</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
          <span>Page {page} of {totalPages}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 flex items-center gap-1 font-semibold cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 flex items-center gap-1 font-semibold cursor-pointer"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
