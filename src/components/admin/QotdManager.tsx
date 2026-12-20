import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Plus,
  Search,
  Trash2,
  Edit3,
  Save,
  CheckCircle2,
  AlertCircle,
  Flame,
  Copy,
  Check,
  RefreshCw,
  SlidersHorizontal,
  Database,
  ListChecks,
} from 'lucide-react';
import {
  type QotdItem,
  type QotdSettings,
  DEFAULT_QOTD_SETTINGS,
} from '../../types/qotd';

interface BankQuestionHit {
  id: string;
  quizTitle: string;
  topic: string;
  questionEnglish: string;
  questionHindi?: string | null;
  options: Array<{ id: string; text: string }>;
  correctOptionId: string;
  explanationEnglish?: string | null;
  explanationHindi?: string | null;
}

interface TopStreakRow {
  user_email: string;
  user_name: string;
  current_streak: number;
  longest_streak: number;
  last_active_date: string | null;
  total_qotd_solved: number;
  total_qotd_correct: number;
}

export const QotdManager: React.FC = () => {
  const [subView, setSubView] = useState<'schedule' | 'add' | 'settings'>('schedule');
  const [loading, setLoading] = useState(true);
  const [todayDate, setTodayDate] = useState<string>(() => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10));
  const [settings, setSettings] = useState<QotdSettings>(DEFAULT_QOTD_SETTINGS);
  const [items, setItems] = useState<QotdItem[]>([]);
  const [topStreaks, setTopStreaks] = useState<TopStreakRow[]>([]);
  const [filterScope, setFilterScope] = useState<'all' | 'today' | 'upcoming' | 'past'>('all');
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);

  // Add / Edit Custom QOTD Form State
  const [addMode, setAddMode] = useState<'custom' | 'bank'>('custom');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [scheduledDate, setScheduledDate] = useState<string>(todayDate);
  const [displayOrder, setDisplayOrder] = useState<number>(1);
  const [topic, setTopic] = useState<string>('Library & Information Science');
  const [questionEnglish, setQuestionEnglish] = useState<string>('');
  const [questionHindi, setQuestionHindi] = useState<string>('');
  const [optA, setOptA] = useState<string>('');
  const [optB, setOptB] = useState<string>('');
  const [optC, setOptC] = useState<string>('');
  const [optD, setOptD] = useState<string>('');
  const [correctOptionId, setCorrectOptionId] = useState<string>('A');
  const [explanationEnglish, setExplanationEnglish] = useState<string>('');
  const [explanationHindi, setExplanationHindi] = useState<string>('');
  const [savingItem, setSavingItem] = useState(false);

  // Bank Search State
  const [bankQuery, setBankQuery] = useState<string>('');
  const [bankResults, setBankResults] = useState<BankQuestionHit[]>([]);
  const [searchingBank, setSearchingBank] = useState(false);
  const [bankTargetDate, setBankTargetDate] = useState<string>(todayDate);
  const [schedulingBankId, setSchedulingBankId] = useState<string | null>(null);

  const loadAdminQotd = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/qotd', { credentials: 'include', cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.settings) setSettings(data.settings);
      if (data.todayDate) {
        setTodayDate(data.todayDate);
        setScheduledDate((prev) => prev || data.todayDate);
        setBankTargetDate((prev) => prev || data.todayDate);
      }
      if (Array.isArray(data.items)) setItems(data.items);
      if (Array.isArray(data.topStreaks)) setTopStreaks(data.topStreaks);
    } catch { } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdminQotd();
  }, [loadAdminQotd]);

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      if (filterScope === 'today') return it.scheduledDate === todayDate;
      if (filterScope === 'upcoming') return it.scheduledDate > todayDate;
      if (filterScope === 'past') return it.scheduledDate < todayDate;
      return true;
    });
  }, [items, filterScope, todayDate]);

  const todayItems = useMemo(
    () => items.filter((it) => it.scheduledDate === todayDate && it.isActive !== false),
    [items, todayDate]
  );

  const resetCustomForm = () => {
    setEditingId(null);
    setScheduledDate(todayDate);
    setDisplayOrder(1);
    setTopic('Library & Information Science');
    setQuestionEnglish('');
    setQuestionHindi('');
    setOptA('');
    setOptB('');
    setOptC('');
    setOptD('');
    setCorrectOptionId('A');
    setExplanationEnglish('');
    setExplanationHindi('');
  };

  const handleStartEdit = (item: QotdItem) => {
    setEditingId(item.id);
    setScheduledDate(item.scheduledDate);
    setDisplayOrder(item.displayOrder || 1);
    setTopic(item.topic || 'Library & Information Science');
    setQuestionEnglish(item.questionEnglish || '');
    setQuestionHindi(item.questionHindi || '');
    setOptA(item.options.find((o) => o.id === 'A')?.text || item.options[0]?.text || '');
    setOptB(item.options.find((o) => o.id === 'B')?.text || item.options[1]?.text || '');
    setOptC(item.options.find((o) => o.id === 'C')?.text || item.options[2]?.text || '');
    setOptD(item.options.find((o) => o.id === 'D')?.text || item.options[3]?.text || '');
    setCorrectOptionId(item.correctOptionId || 'A');
    setExplanationEnglish(item.explanationEnglish || '');
    setExplanationHindi(item.explanationHindi || '');
    setAddMode('custom');
    setSubView('add');
    setStatusMsg(null);
  };

  const handleSaveCustomItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const options = [
      { id: 'A', text: optA.trim() },
      { id: 'B', text: optB.trim() },
      { id: 'C', text: optC.trim() },
      { id: 'D', text: optD.trim() },
    ].filter((o) => o.text.length > 0);

    if (!questionEnglish.trim() || options.length < 2) {
      setStatusMsg({ type: 'error', text: 'Please enter the question text and at least 2 options.' });
      return;
    }

    setSavingItem(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/qotd/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          id: editingId || undefined,
          scheduledDate,
          displayOrder,
          topic,
          questionEnglish,
          questionHindi: questionHindi.trim() || null,
          options,
          correctOptionId,
          explanationEnglish: explanationEnglish.trim() || null,
          explanationHindi: explanationHindi.trim() || null,
          isActive: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg({ type: 'error', text: data.error || 'Failed to save daily question.' });
        return;
      }
      setStatusMsg({ type: 'success', text: `Daily question ${editingId ? 'updated' : 'scheduled'} for ${scheduledDate}.` });
      resetCustomForm();
      await loadAdminQotd();
      setSubView('schedule');
    } catch {
      setStatusMsg({ type: 'error', text: 'Network error while saving question.' });
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/qotd/items/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setItems((prev) => prev.filter((it) => it.id !== id));
        setStatusMsg({ type: 'success', text: 'Daily question deleted.' });
      }
    } catch { }
  };

  const handleSearchBank = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSearchingBank(true);
    try {
      const res = await fetch(`/api/admin/qotd/bank-search?q=${encodeURIComponent(bankQuery)}`, {
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        setBankResults(Array.isArray(data) ? data : []);
      }
    } catch { } finally {
      setSearchingBank(false);
    }
  };

  const handleScheduleFromBank = async (bq: BankQuestionHit) => {
    setSchedulingBankId(bq.id);
    setStatusMsg(null);
    const sameDateCount = items.filter((it) => it.scheduledDate === bankTargetDate).length;
    try {
      const res = await fetch('/api/admin/qotd/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          scheduledDate: bankTargetDate,
          displayOrder: sameDateCount + 1,
          sourceQuestionId: bq.id,
          topic: bq.topic,
          questionEnglish: bq.questionEnglish,
          questionHindi: bq.questionHindi,
          options: bq.options,
          correctOptionId: bq.correctOptionId,
          explanationEnglish: bq.explanationEnglish,
          explanationHindi: bq.explanationHindi,
          isActive: true,
        }),
      });
      if (res.ok) {
        setStatusMsg({ type: 'success', text: `Scheduled question #${sameDateCount + 1} for ${bankTargetDate}.` });
        await loadAdminQotd();
      } else {
        const d = await res.json().catch(() => ({}));
        setStatusMsg({ type: 'error', text: d.error || 'Failed to schedule question.' });
      }
    } catch {
      setStatusMsg({ type: 'error', text: 'Network error while scheduling question.' });
    } finally {
      setSchedulingBankId(null);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/qotd/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(settings),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg({ type: 'error', text: data.error || 'Failed to save QOTD settings.' });
        return;
      }
      if (data.settings) setSettings(data.settings);
      setStatusMsg({ type: 'success', text: 'Daily Questions & Streak settings saved and live.' });
    } catch {
      setStatusMsg({ type: 'error', text: 'Network error while saving settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCopyTodayForWhatsApp = async () => {
    if (todayItems.length === 0) return;
    const blocks = todayItems.map((it, idx) => {
      const opts = it.options.map((o) => `(${o.id}) ${o.text}`).join('\n');
      return `${todayItems.length > 1 ? `Q${idx + 1}. ` : 'Q. '}${it.questionEnglish}\n${opts}`;
    });
    const text = `Evalnium LIS Daily Question (${todayDate})\n\n${blocks.join('\n\n')}\n\nSolve & check instant explanation + build your streak:\nhttps://evalnium.com/`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2500);
    } catch { }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">Daily Questions (QOTD) &amp; Study Streak Studio</h2>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
              settings.enabled
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-500 border-slate-200'
            }`}>
              {settings.enabled ? `Live · ${settings.questionsPerDay}/day` : 'Disabled'}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Schedule 1–10 daily LIS questions across any upcoming dates, pick directly from your question bank, and monitor learner streaks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {todayItems.length > 0 && (
            <button
              type="button"
              onClick={handleCopyTodayForWhatsApp}
              className="px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedWa ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedWa ? 'Copied for WhatsApp' : 'Copy Today for WhatsApp'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadAdminQotd}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'schedule' as const, label: `Schedule & Analytics (${items.length})`, icon: ListChecks },
          { id: 'add' as const, label: editingId ? 'Edit Question' : 'Add / Pick Question', icon: Plus },
          { id: 'settings' as const, label: 'Settings & Top Streaks', icon: SlidersHorizontal },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubView(tab.id);
                if (tab.id === 'add' && bankResults.length === 0) handleSearchBank();
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            statusMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {statusMsg.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* VIEW 1: SCHEDULE & ANALYTICS */}
      {subView === 'schedule' && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-1.5">
              {(['all', 'today', 'upcoming', 'past'] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setFilterScope(sc)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold capitalize border cursor-pointer ${
                    filterScope === sc
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {sc}
                </button>
              ))}
            </div>
            <span className="text-xs font-mono text-slate-500">IST Today: {todayDate}</span>
          </div>

          {filteredItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 space-y-2">
              <p>No scheduled daily questions in this view.</p>
              <p className="text-[11px] text-slate-400">
                {settings.autoFillFromBank
                  ? 'Auto-Fill from Question Bank is ON — today’s questions will populate automatically when visited, or add custom ones above.'
                  : 'Click "Add / Pick Question" to schedule questions.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredItems.map((it) => (
                <div key={it.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className={`px-2 py-0.5 rounded font-mono font-bold border ${
                        it.scheduledDate === todayDate
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : it.scheduledDate > todayDate
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}>
                        {it.scheduledDate} · #{it.displayOrder || 1}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 font-medium">
                        {it.topic}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-500 font-mono text-[10px]">
                        {it.isAutoPicked ? 'Auto-Picked' : 'Admin Scheduled'}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono font-bold text-[10px]">
                        Ans: {it.correctOptionId}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(it)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
                        title="Edit / Reschedule"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(it.id)}
                        className="p-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 cursor-pointer"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                    {it.questionEnglish}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500 pt-1 border-t border-slate-200/70">
                    <span>Responses: <strong className="text-slate-800">{it.stats?.totalResponses || 0}</strong></span>
                    <span>Accuracy: <strong className="text-emerald-700">{it.stats?.accuracyPct || 0}%</strong></span>
                    {it.stats && it.stats.totalResponses > 0 && (
                      <span>
                        Choices:{' '}
                        {it.options.map((o) => `${o.id}:${it.stats?.optionCounts?.[o.id] || 0}`).join(' · ')}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: ADD CUSTOM OR PICK FROM BANK */}
      {subView === 'add' && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <button
              type="button"
              onClick={() => setAddMode('custom')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                addMode === 'custom'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {editingId ? 'Edit Scheduled Question' : 'Create Custom Question'}
            </button>
            <button
              type="button"
              onClick={() => {
                setAddMode('bank');
                if (bankResults.length === 0) handleSearchBank();
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer ${
                addMode === 'bank'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>Pick from Question Bank</span>
            </button>
          </div>

          {addMode === 'custom' ? (
            <form onSubmit={handleSaveCustomItem} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Scheduled Date (IST)</label>
                  <input
                    type="date"
                    required
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-slate-900"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Order on Date (#1–#10)</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={displayOrder}
                    onChange={(e) => setDisplayOrder(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-slate-900"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Subject / Topic</label>
                  <input
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g. Cataloguing & Classification"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Question (English) *</label>
                  <textarea
                    rows={3}
                    required
                    value={questionEnglish}
                    onChange={(e) => setQuestionEnglish(e.target.value)}
                    placeholder="Enter question stem..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Question (Hindi — Optional)</label>
                  <textarea
                    rows={3}
                    value={questionHindi}
                    onChange={(e) => setQuestionHindi(e.target.value)}
                    placeholder="हिन्दी अनुवाद (वैकल्पिक)..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { id: 'A', val: optA, set: setOptA },
                  { id: 'B', val: optB, set: setOptB },
                  { id: 'C', val: optC, set: setOptC },
                  { id: 'D', val: optD, set: setOptD },
                ].map((o) => (
                  <div key={o.id} className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-700">Option {o.id}</label>
                    <input
                      type="text"
                      value={o.val}
                      onChange={(e) => o.set(e.target.value)}
                      placeholder={`Option ${o.id} text`}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Correct Answer *</label>
                  <select
                    value={correctOptionId}
                    onChange={(e) => setCorrectOptionId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono font-bold text-slate-900 bg-white"
                  >
                    <option value="A">Option A</option>
                    <option value="B">Option B</option>
                    <option value="C">Option C</option>
                    <option value="D">Option D</option>
                  </select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">Explanation (English)</label>
                  <input
                    type="text"
                    value={explanationEnglish}
                    onChange={(e) => setExplanationEnglish(e.target.value)}
                    placeholder="Concise rationale shown right after answering..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">Explanation (Hindi — Optional)</label>
                <input
                  type="text"
                  value={explanationHindi}
                  onChange={(e) => setExplanationHindi(e.target.value)}
                  placeholder="हिन्दी व्याख्या (वैकल्पिक)..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                {editingId && (
                  <button
                    type="button"
                    onClick={resetCustomForm}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingItem}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingItem ? 'Saving...' : editingId ? 'Update Question' : 'Schedule Question'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <form onSubmit={handleSearchBank} className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={bankQuery}
                    onChange={(e) => setBankQuery(e.target.value)}
                    placeholder="Search 2,200+ LIS questions by keyword, topic, or exam..."
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900"
                  />
                </div>
                <input
                  type="date"
                  value={bankTargetDate}
                  onChange={(e) => setBankTargetDate(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-slate-900"
                  title="Target schedule date"
                />
                <button
                  type="submit"
                  disabled={searchingBank}
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  {searchingBank ? 'Searching...' : 'Search Bank'}
                </button>
              </form>

              <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                {bankResults.map((bq) => (
                  <div key={bq.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                        <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 font-medium">
                          {bq.topic}
                        </span>
                        <span className="text-slate-400 truncate max-w-[220px]">{bq.quizTitle}</span>
                        <span className="font-mono font-bold text-emerald-700">Ans: {bq.correctOptionId}</span>
                      </div>
                      <p className="text-xs font-semibold text-slate-900 line-clamp-2">{bq.questionEnglish}</p>
                    </div>
                    <button
                      type="button"
                      disabled={schedulingBankId === bq.id}
                      onClick={() => handleScheduleFromBank(bq)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      {schedulingBankId === bq.id ? 'Scheduling...' : `Schedule for ${bankTargetDate}`}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: SETTINGS & TOP STREAKS */}
      {subView === 'settings' && (
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Display &amp; Streak Configuration</h3>
                <p className="text-xs text-slate-500">All settings apply live immediately on the homepage.</p>
              </div>
              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={savingSettings}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingSettings ? 'Saving...' : 'Save Settings'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">Card Heading</label>
                <input
                  type="text"
                  value={settings.heading}
                  onChange={(e) => setSettings((s) => ({ ...s, heading: e.target.value }))}
                  maxLength={64}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">Questions Per Day (1–10)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={settings.questionsPerDay}
                    onChange={(e) => setSettings((s) => ({ ...s, questionsPerDay: Math.min(10, Math.max(1, Number(e.target.value) || 1)) }))}
                    className="w-20 px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-slate-900"
                  />
                  <div className="flex gap-1">
                    {[1, 3, 5, 10].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setSettings((s) => ({ ...s, questionsPerDay: n }))}
                        className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                          settings.questionsPerDay === n
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">Homepage Placement</label>
                <select
                  value={settings.placement}
                  onChange={(e) => setSettings((s) => ({ ...s, placement: e.target.value === 'above_folders' ? 'above_folders' : 'top' }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white"
                >
                  <option value="top">Top of Catalog (Above Live/Recent Strips)</option>
                  <option value="above_folders">Above Category Folders</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
              {[
                { key: 'enabled' as const, title: 'Show on Homepage', desc: 'Master ON/OFF switch for Daily Questions card.' },
                { key: 'autoFillFromBank' as const, title: 'Auto-Fill from Question Bank', desc: 'Automatically fills unscheduled daily slots from published MCQs.' },
                { key: 'allowGuests' as const, title: 'Allow Guest Visitors to Solve', desc: 'Guests can solve instantly; signing in saves their streak.' },
                { key: 'showCommunityStats' as const, title: 'Show Community Accuracy %', desc: 'Display learner response count and option percentages.' },
                { key: 'showArchive' as const, title: 'Show Past 7-Day Archive', desc: 'Let visitors practice Yesterday & Past 7 days questions.' },
                { key: 'showShareButton' as const, title: 'Show Share Button', desc: 'Enable one-click WhatsApp/Clipboard sharing.' },
                { key: 'enableStreakShield' as const, title: 'Weekly Streak Shield', desc: 'Auto-protects 1 missed day per week so streaks stay motivating.' },
              ].map((toggle) => (
                <label key={toggle.key} className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50/50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settings[toggle.key])}
                    onChange={(e) => setSettings((s) => ({ ...s, [toggle.key]: e.target.checked }))}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600"
                  />
                  <div>
                    <span className="block text-xs font-bold text-slate-800">{toggle.title}</span>
                    <span className="block text-[11px] text-slate-500">{toggle.desc}</span>
                  </div>
                </label>
              ))}

              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-1">
                <label className="block text-xs font-bold text-slate-800">Streak Counting Rule</label>
                <select
                  value={settings.streakRule}
                  onChange={(e) => setSettings((s) => ({ ...s, streakRule: e.target.value === 'qotd_only' ? 'qotd_only' : 'qotd_or_exam' }))}
                  className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 text-xs text-slate-900 bg-white"
                >
                  <option value="qotd_or_exam">Daily Question OR Any Mock Exam</option>
                  <option value="qotd_only">Daily Question Only</option>
                </select>
              </div>
            </div>
          </div>

          {/* Top Streak Learners */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-600" />
              <h3 className="text-sm font-bold text-slate-900">Top Active Daily Streaks</h3>
            </div>
            {topStreaks.length === 0 ? (
              <p className="text-xs text-slate-500">No learner streaks recorded yet — streaks will appear as candidates solve daily questions or mock tests.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 border-y border-slate-200 text-slate-600 font-semibold">
                    <tr>
                      <th className="py-2 px-3">Candidate</th>
                      <th className="py-2 px-3">Current Streak</th>
                      <th className="py-2 px-3">Best Streak</th>
                      <th className="py-2 px-3">QOTDs Solved</th>
                      <th className="py-2 px-3">Last Active</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {topStreaks.map((s) => (
                      <tr key={s.user_email}>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-900">{s.user_name}</div>
                          <div className="text-[11px] font-mono text-slate-400">{s.user_email}</div>
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-amber-700">{s.current_streak}d</td>
                        <td className="py-2 px-3 font-mono text-slate-700">{s.longest_streak}d</td>
                        <td className="py-2 px-3 font-mono text-slate-700">
                          {s.total_qotd_solved} ({s.total_qotd_solved > 0 ? Math.round((s.total_qotd_correct / s.total_qotd_solved) * 100) : 0}%)
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-500">{s.last_active_date || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
