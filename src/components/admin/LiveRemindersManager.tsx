import React, { useEffect, useState } from 'react';
import { confirmDialog } from '../../utils/feedback';
import {
  BellRing,
  Mail,
  Send,
  Trash2,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertTriangle,
  Copy,
  X,
} from 'lucide-react';

interface QuizReminderSummary {
  id: string;
  slug: string;
  title: string;
  quizType: string;
  durationMinutes: number;
  scheduledStart: string;
  activeReminders: number;
  notifiedCount: number;
}

interface ReminderRow {
  id: string;
  quizId: string;
  quizTitle: string;
  userEmail: string;
  userName: string;
  scheduledStart: string;
  status: 'active' | 'approved' | 'muted';
  notifiedAt: string | null;
  createdAt: string;
}

interface EmailDraftPayload {
  quizTitle: string;
  recipientCount: number;
  recipients: string[];
  subject: string;
  plainText: string;
  htmlBody: string;
}

export const LiveRemindersManager: React.FC = () => {
  const [enabled, setEnabled] = useState(true);
  const [quizzes, setQuizzes] = useState<QuizReminderSummary[]>([]);
  const [items, setItems] = useState<ReminderRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [quizFilter, setQuizFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [draft, setDraft] = useState<EmailDraftPayload | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadData = async (pg = page, qId = quizFilter, qSearch = search) => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/admin/live-reminders?page=${pg}&limit=15&quizId=${encodeURIComponent(qId)}&search=${encodeURIComponent(qSearch)}`,
        { credentials: 'include' }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load live test reminders.');
      if (json.settings) setEnabled(json.settings.enableLiveTestReminders !== false);
      setQuizzes(json.quizzesSummary || []);
      setItems(json.reminders?.items || []);
      setTotal(json.reminders?.total || 0);
      setTotalPages(json.reminders?.totalPages || 1);
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Load error.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(page, quizFilter, search);
  }, [page, quizFilter]);

  const toggleMaster = async (nextVal: boolean) => {
    setWorking(true);
    try {
      const res = await fetch('/api/admin/exam-countdowns/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ enableLiveTestReminders: nextVal }),
      });
      if (res.ok) {
        setEnabled(nextVal);
        setNotice({ type: 'ok', text: `Live Test Reminders turned ${nextVal ? 'ON' : 'OFF'} & logged.` });
      }
    } finally {
      setWorking(false);
    }
  };

  const handleGenerateDraft = async (quizId: string) => {
    setWorking(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/live-reminders/${encodeURIComponent(quizId)}/email-draft`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to generate draft.');
      setDraft(json);
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Draft error.' });
    } finally {
      setWorking(false);
    }
  };

  const handleBroadcastBell = async (q: QuizReminderSummary) => {
    const ok = await confirmDialog({
      title: 'Broadcast In-App Notification',
      message: `Send in-app Bell Notification to all ${q.activeReminders} opted-in students for "${q.title}"?`,
      confirmText: 'Send Notification',
    });
    if (!ok) return;
    setWorking(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/live-reminders/${encodeURIComponent(q.id)}/broadcast-notification`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Broadcast failed.');
      setNotice({ type: 'ok', text: `In-app Bell Notification sent to ${json.notifiedCount} opted-in students & logged!` });
      await loadData(page, quizFilter, search);
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Broadcast error.' });
    } finally {
      setWorking(false);
    }
  };

  const updateReminderStatus = async (id: string, status: 'active' | 'approved' | 'muted') => {
    setWorking(true);
    try {
      const res = await fetch(`/api/admin/live-reminders/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status }),
      });
      if (res.ok) await loadData(page, quizFilter, search);
    } finally {
      setWorking(false);
    }
  };

  const deleteReminder = async (id: string) => {
    const ok = await confirmDialog({
      title: 'Delete Student Reminder',
      message: 'Delete this student reminder opt-in?',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setWorking(true);
    try {
      const res = await fetch(`/api/admin/live-reminders/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setNotice({ type: 'ok', text: 'Reminder deleted & logged.' });
        await loadData(page, quizFilter, search);
      }
    } finally {
      setWorking(false);
    }
  };

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }).catch(() => {});
  };

  return (
    <div className="space-y-5">
      {/* Header + Master Switch */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <BellRing className="w-4 h-4 text-blue-700" />
              <span>Upcoming Live Test Reminders &amp; Email Drafts</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Monitor student &quot;Remind Me&quot; opt-ins for live contests &amp; scheduled unlocks, generate email drafts, and broadcast in-app bell alerts.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 cursor-pointer">
              <span>Remind Me Feature: {enabled ? 'ON' : 'OFF'}</span>
              <input
                type="checkbox"
                disabled={working}
                checked={enabled}
                onChange={(e) => toggleMaster(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>
            <button
              type="button"
              onClick={() => loadData(page, quizFilter, search)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {notice && (
          <div className={`px-3.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            notice.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}>
            <span className="flex items-center gap-1.5">
              {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
              {notice.text}
            </span>
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {/* Scheduled / Live Quizzes Summary Cards */}
        {quizzes.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            No scheduled unlock or live contest exams found yet. Schedule any exam in Exams Registry to enable student Remind Me opt-ins.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {quizzes.map((q) => (
              <div key={q.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate" title={q.title}>{q.title}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      {q.scheduledStart
                        ? new Date(q.scheduledStart).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
                        : 'No start time'}
                      {' · '}{q.durationMinutes}m
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] font-mono font-bold text-blue-800 shrink-0">
                    {q.activeReminders} opted in
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={working}
                    onClick={() => handleGenerateDraft(q.id)}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Generate Email Draft</span>
                  </button>
                  <button
                    type="button"
                    disabled={working || q.activeReminders === 0}
                    onClick={() => handleBroadcastBell(q)}
                    className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Bell Alert ({q.activeReminders})</span>
                  </button>
                  {q.notifiedCount > 0 && (
                    <span className="text-[10.5px] font-mono text-emerald-700 font-semibold">
                      ✓ {q.notifiedCount} notified
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Ready-to-Send Email Draft Panel */}
      {draft && (
        <div className="bg-white border border-blue-300 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div>
              <h3 className="text-sm font-bold text-blue-950">Email Draft Ready — {draft.quizTitle}</h3>
              <p className="text-xs text-slate-500">{draft.recipientCount} opted-in student email(s) ready to copy into Email Campaigns or Gmail.</p>
            </div>
            <button type="button" onClick={() => setDraft(null)} className="p-1 rounded hover:bg-slate-100 cursor-pointer">
              <X className="w-4 h-4 text-slate-500" />
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="font-bold text-slate-700">Subject Line</span>
                <button type="button" onClick={() => copyText('subj', draft.subject)} className="text-blue-700 font-semibold inline-flex items-center gap-1 cursor-pointer">
                  <Copy className="w-3 h-3" /> {copiedKey === 'subj' ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <input type="text" readOnly value={draft.subject} className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 font-medium" />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="font-bold text-slate-700">Opted-In Recipients ({draft.recipients.length})</span>
                <button type="button" onClick={() => copyText('rec', draft.recipients.join(', '))} className="text-blue-700 font-semibold inline-flex items-center gap-1 cursor-pointer">
                  <Copy className="w-3 h-3" /> {copiedKey === 'rec' ? 'Copied!' : 'Copy Emails'}
                </button>
              </div>
              <textarea readOnly rows={2} value={draft.recipients.join(', ') || 'No students opted in yet.'} className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px]" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold text-slate-700">Plain Text / WhatsApp / Telegram Body</span>
                  <button type="button" onClick={() => copyText('txt', draft.plainText)} className="text-blue-700 font-semibold inline-flex items-center gap-1 cursor-pointer">
                    <Copy className="w-3 h-3" /> {copiedKey === 'txt' ? 'Copied!' : 'Copy Text'}
                  </button>
                </div>
                <textarea readOnly rows={8} value={draft.plainText} className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px]" />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold text-slate-700">HTML Email Body (For Email Campaigns)</span>
                  <button type="button" onClick={() => copyText('html', draft.htmlBody)} className="text-blue-700 font-semibold inline-flex items-center gap-1 cursor-pointer">
                    <Copy className="w-3 h-3" /> {copiedKey === 'html' ? 'Copied!' : 'Copy HTML'}
                  </button>
                </div>
                <textarea readOnly rows={8} value={draft.htmlBody} className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px]" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Opted-In Students Paginated Monitor Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">Student Reminder Opt-Ins ({total})</h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={quizFilter}
              onChange={(e) => { setQuizFilter(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs max-w-[200px]"
            >
              <option value="">All Upcoming Tests</option>
              {quizzes.map((q) => (
                <option key={q.id} value={q.id}>{q.title}</option>
              ))}
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { setPage(1); loadData(1, quizFilter, search); } }}
                placeholder="Search student or exam..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs w-48"
              />
            </div>
            <button
              type="button"
              onClick={() => { setPage(1); loadData(1, quizFilter, search); }}
              className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer"
            >
              Search
            </button>
          </div>
        </div>

        {items.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">No student reminders found.</p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5">Student</th>
                  <th className="px-3.5 py-2.5">Live Test</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5">Bell Notified</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-3.5 py-2.5">
                      <div className="font-semibold text-slate-900">{r.userName || 'Student'}</div>
                      <div className="text-[11px] font-mono text-slate-500">{r.userEmail}</div>
                    </td>
                    <td className="px-3.5 py-2.5 font-medium text-slate-800">{r.quizTitle}</td>
                    <td className="px-3.5 py-2.5">
                      <select
                        value={r.status}
                        onChange={(e) => updateReminderStatus(r.id, e.target.value as 'active' | 'approved' | 'muted')}
                        className="px-2 py-0.5 rounded border border-slate-200 bg-white text-[11px] font-semibold cursor-pointer"
                      >
                        <option value="active">Active</option>
                        <option value="approved">Approved</option>
                        <option value="muted">Muted</option>
                      </select>
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-600">
                      {r.notifiedAt ? new Date(r.notifiedAt).toLocaleDateString('en-IN') : 'Not yet'}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => deleteReminder(r.id)}
                        className="p-1.5 rounded hover:bg-rose-50 text-rose-600 cursor-pointer"
                        title="Delete reminder"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
            <span>Page {page} of {totalPages} ({total} total)</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
