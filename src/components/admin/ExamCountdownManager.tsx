import React, { useEffect, useState } from 'react';
import { confirmDialog } from '../../utils/feedback';
import {
  CalendarClock,
  Plus,
  Trash2,
  Edit3,
  CheckCircle2,
  AlertTriangle,
  Search,
  RefreshCw,
  X,
  Users,
  ShieldCheck,
} from 'lucide-react';

interface CountdownSettings {
  enableExamCountdowns: boolean;
  allowCustomUserCountdowns: boolean;
  requireApprovalForUserCountdowns: boolean;
  enableLiveTestReminders: boolean;
}

interface GlobalCountdown {
  id: string;
  title: string;
  examCode: string;
  targetDate: string;
  description: string;
  isActive: boolean;
  sortOrder: number;
  daysLeft: number | null;
}

interface UserCountdownItem {
  id: string;
  userEmail: string;
  userName: string;
  title: string;
  targetDate: string;
  notes: string;
  isApproved: boolean;
  daysLeft: number | null;
  createdAt: string;
  updatedAt: string;
}

export const ExamCountdownManager: React.FC = () => {
  const [settings, setSettings] = useState<CountdownSettings>({
    enableExamCountdowns: true,
    allowCustomUserCountdowns: true,
    requireApprovalForUserCountdowns: false,
    enableLiveTestReminders: true,
  });
  const [globalList, setGlobalList] = useState<GlobalCountdown[]>([]);
  const [userItems, setUserItems] = useState<UserCountdownItem[]>([]);
  const [userTotal, setUserTotal] = useState(0);
  const [userPage, setUserPage] = useState(1);
  const [userTotalPages, setUserTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add / Edit Global Countdown Form
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formActive, setFormActive] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const loadData = async (pg = userPage, q = search) => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/admin/exam-countdowns?page=${pg}&limit=15&search=${encodeURIComponent(q)}`,
        { credentials: 'include' }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load countdowns.');
      if (json.settings) setSettings(json.settings);
      setGlobalList(json.globalCountdowns || []);
      setUserItems(json.userCountdowns?.items || []);
      setUserTotal(json.userCountdowns?.total || 0);
      setUserTotalPages(json.userCountdowns?.totalPages || 1);
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Load error.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(userPage, search);
  }, [userPage]);

  const updateSetting = async (patch: Partial<CountdownSettings>) => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/exam-countdowns/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update settings');
      setSettings(json.settings);
      setNotice({ type: 'ok', text: 'Countdown settings saved & logged.' });
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Error saving settings.' });
    } finally {
      setSaving(false);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setFormTitle('');
    setFormCode('');
    setFormDate('');
    setFormDesc('');
    setFormActive(true);
    setShowForm(false);
  };

  const handleSubmitGlobal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formDate) return;
    setSaving(true);
    setNotice(null);
    try {
      const url = editingId
        ? `/api/admin/exam-countdowns/global/${encodeURIComponent(editingId)}`
        : '/api/admin/exam-countdowns/global';
      const res = await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title: formTitle.trim(),
          examCode: formCode.trim(),
          targetDate: formDate,
          description: formDesc.trim(),
          isActive: formActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Save failed');
      resetForm();
      setNotice({ type: 'ok', text: editingId ? 'Official exam countdown updated.' : 'Official exam countdown added.' });
      await loadData(userPage, search);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Error saving.' });
    } finally {
      setSaving(false);
    }
  };

  const toggleGlobalActive = async (item: GlobalCountdown) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/exam-countdowns/global/${encodeURIComponent(item.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...item, isActive: !item.isActive }),
      });
      if (res.ok) await loadData(userPage, search);
    } finally {
      setSaving(false);
    }
  };

  const deleteGlobal = async (id: string) => {
    const ok = await confirmDialog({
      title: 'Delete Official Countdown',
      message: 'Delete this official exam countdown?',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/exam-countdowns/global/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setNotice({ type: 'ok', text: 'Official countdown deleted & logged.' });
        await loadData(userPage, search);
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleUserApproval = async (item: UserCountdownItem) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/exam-countdowns/user/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ isApproved: !item.isApproved }),
      });
      if (res.ok) await loadData(userPage, search);
    } finally {
      setSaving(false);
    }
  };

  const deleteUserCountdown = async (id: string) => {
    const ok = await confirmDialog({
      title: 'Delete Student Target Date',
      message: 'Delete this student custom target date?',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/exam-countdowns/user/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setNotice({ type: 'ok', text: 'Student countdown deleted & logged.' });
        await loadData(userPage, search);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Master Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-blue-700" />
              <span>Exam Countdowns &amp; Student Target Dates Monitor</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage official upcoming exam countdowns, control student custom dates, and monitor every student&apos;s target date in real time.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { resetForm(); setShowForm(true); }}
              className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Official Exam Date</span>
            </button>
            <button
              type="button"
              onClick={() => loadData(userPage, search)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* 3 Master Admin Switches */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-slate-900">Enable Exam Countdowns</div>
              <div className="text-[11px] text-slate-500">Master ON/OFF switch for Dashboard countdown widget.</div>
            </div>
            <input
              type="checkbox"
              disabled={saving}
              checked={settings.enableExamCountdowns}
              onChange={(e) => updateSetting({ enableExamCountdowns: e.target.checked })}
              className="h-4 w-4 mt-0.5 rounded border-slate-300 text-blue-600"
            />
          </label>
          <label className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-slate-900">Allow Student Custom Target Dates</div>
              <div className="text-[11px] text-slate-500">Lets logged-in students add their own exam target dates.</div>
            </div>
            <input
              type="checkbox"
              disabled={saving}
              checked={settings.allowCustomUserCountdowns}
              onChange={(e) => updateSetting({ allowCustomUserCountdowns: e.target.checked })}
              className="h-4 w-4 mt-0.5 rounded border-slate-300 text-blue-600"
            />
          </label>
          <label className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-slate-900">Require Admin Approval</div>
              <div className="text-[11px] text-slate-500">New student custom dates stay &quot;Pending&quot; until approved.</div>
            </div>
            <input
              type="checkbox"
              disabled={saving}
              checked={settings.requireApprovalForUserCountdowns}
              onChange={(e) => updateSetting({ requireApprovalForUserCountdowns: e.target.checked })}
              className="h-4 w-4 mt-0.5 rounded border-slate-300 text-blue-600"
            />
          </label>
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

        {/* Add/Edit Official Global Countdown Form */}
        {showForm && (
          <form onSubmit={handleSubmitGlobal} className="p-4 rounded-xl bg-blue-50/50 border border-blue-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Official Exam Title</label>
              <input
                type="text"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="e.g. UGC NET LIS (Code 59) — June 2027"
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Short Code</label>
              <input
                type="text"
                value={formCode}
                onChange={(e) => setFormCode(e.target.value)}
                placeholder="UGC NET / KVS / RPSC"
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Target Exam Date</label>
              <input
                type="date"
                required
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Short Subtitle / Note (Optional)</label>
              <input
                type="text"
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                placeholder="e.g. Paper 1 + Paper 2 Library & Information Science"
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 pb-1.5 cursor-pointer">
              <input type="checkbox" checked={formActive} onChange={(e) => setFormActive(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-blue-600" />
              <span>Visible to Students</span>
            </label>
            <div className="flex items-center gap-2">
              <button type="submit" disabled={saving} className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer">
                {editingId ? 'Update Exam' : 'Save Exam'}
              </button>
              <button type="button" onClick={resetForm} className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer">
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Section 1: Official Global Exam Countdowns */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Official Upcoming Exam Countdowns ({globalList.length})</h3>
        {globalList.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">No official exam countdowns configured yet.</p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5">Exam Title</th>
                  <th className="px-3.5 py-2.5">Target Date</th>
                  <th className="px-3.5 py-2.5">Countdown</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {globalList.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-3.5 py-2.5">
                      <div className="font-bold text-slate-900">{item.title}</div>
                      {item.description && <div className="text-[11px] text-slate-500">{item.description}</div>}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-slate-700">{item.targetDate}</td>
                    <td className="px-3.5 py-2.5 font-mono font-bold text-blue-700">
                      {item.daysLeft !== null ? (item.daysLeft >= 0 ? `${item.daysLeft} days left` : `${Math.abs(item.daysLeft)}d ago`) : '—'}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleGlobalActive(item)}
                        className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                          item.isActive ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}
                      >
                        {item.isActive ? 'Active (ON)' : 'Hidden (OFF)'}
                      </button>
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(item.id);
                            setFormTitle(item.title);
                            setFormCode(item.examCode);
                            setFormDate(item.targetDate);
                            setFormDesc(item.description);
                            setFormActive(item.isActive);
                            setShowForm(true);
                          }}
                          className="p-1.5 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"
                          title="Edit"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteGlobal(item.id)}
                          className="p-1.5 rounded hover:bg-rose-50 text-rose-600 cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section 2: Student Custom Target Dates Monitor Table (Paginated & Searchable) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-blue-600" />
              <span>Student Custom Target Dates ({userTotal})</span>
            </h3>
            <p className="text-xs text-slate-500">Monitor every student&apos;s personal exam countdown, approve/hide, or delete entries.</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { setUserPage(1); loadData(1, search); } }}
                placeholder="Search student or exam..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs w-56"
              />
            </div>
            <button
              type="button"
              onClick={() => { setUserPage(1); loadData(1, search); }}
              className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer"
            >
              Search
            </button>
          </div>
        </div>

        {userItems.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">No student custom target dates recorded yet.</p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5">Student</th>
                  <th className="px-3.5 py-2.5">Custom Target Exam</th>
                  <th className="px-3.5 py-2.5">Target Date</th>
                  <th className="px-3.5 py-2.5">Days Left</th>
                  <th className="px-3.5 py-2.5">Approval</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {userItems.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-3.5 py-2.5">
                      <div className="font-semibold text-slate-900">{u.userName || 'Student'}</div>
                      <div className="text-[11px] font-mono text-slate-500">{u.userEmail}</div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="font-bold text-slate-900">{u.title}</div>
                      {u.notes && <div className="text-[11px] text-slate-500">{u.notes}</div>}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-slate-700">{u.targetDate}</td>
                    <td className="px-3.5 py-2.5 font-mono font-bold text-blue-700">
                      {u.daysLeft !== null ? (u.daysLeft >= 0 ? `${u.daysLeft}d` : `${Math.abs(u.daysLeft)}d ago`) : '—'}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleUserApproval(u)}
                        className={`px-2 py-0.5 rounded text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                          u.isApproved ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        <span>{u.isApproved ? 'Approved' : 'Pending'}</span>
                      </button>
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => deleteUserCountdown(u.id)}
                        className="p-1.5 rounded hover:bg-rose-50 text-rose-600 cursor-pointer"
                        title="Delete student target date"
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

        {userTotalPages > 1 && (
          <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
            <span>Page {userPage} of {userTotalPages} ({userTotal} total)</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={userPage <= 1}
                onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={userPage >= userTotalPages}
                onClick={() => setUserPage((p) => Math.min(userTotalPages, p + 1))}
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
