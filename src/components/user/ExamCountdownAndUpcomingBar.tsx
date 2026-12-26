import React, { useEffect, useState } from 'react';
import { CalendarClock, Plus, Trash2, BellRing, Check, Clock, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface GlobalCountdownItem {
  id: string;
  title: string;
  examCode: string;
  targetDate: string;
  description: string;
  daysLeft: number | null;
}

interface UserCountdownItem {
  id: string;
  title: string;
  targetDate: string;
  notes: string;
  isApproved: boolean;
  daysLeft: number | null;
}

export const ExamCountdownWidget: React.FC = () => {
  const { currentUser } = useAuth();
  const [enabled, setEnabled] = useState(true);
  const [allowCustom, setAllowCustom] = useState(true);
  const [globals, setGlobals] = useState<GlobalCountdownItem[]>([]);
  const [customs, setCustoms] = useState<UserCountdownItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await fetch('/api/exam-countdowns', { credentials: 'include' });
      const json = await res.json();
      if (res.ok) {
        setEnabled(json.settings?.enableExamCountdowns !== false);
        setAllowCustom(json.settings?.allowCustomUserCountdowns !== false);
        setGlobals(json.globalCountdowns || []);
        setCustoms(json.userCountdowns || []);
      }
    } catch { /* ignore */ } finally {
      setLoaded(true);
    }
  };

  useEffect(() => {
    load();
  }, [currentUser?.email]);

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !targetDate) return;
    setSaving(true);
    setErr(null);
    try {
      const res = await fetch('/api/exam-countdowns/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: title.trim(), targetDate, notes: notes.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not save countdown.');
      setTitle('');
      setTargetDate('');
      setNotes('');
      setShowAdd(false);
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Save error.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustom = async (id: string) => {
    try {
      await fetch(`/api/exam-countdowns/custom/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      await load();
    } catch { /* ignore */ }
  };

  if (!loaded || !enabled) return null;
  if (globals.length === 0 && customs.length === 0 && !allowCustom) return null;

  return (
    <div className="portal-card p-5 sm:p-6 space-y-3.5">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5 sm:pb-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 truncate">
            <CalendarClock className="w-4 h-4 text-blue-700 shrink-0" />
            <span className="truncate">Exam Countdowns</span>
          </h2>
          <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
            Track days left for official LIS exams or set your own personal target exam date.
          </p>
        </div>
        {currentUser && allowCustom && (
          <button
            type="button"
            onClick={() => { setShowAdd((v) => !v); setErr(null); }}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            {showAdd ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span className="sm:hidden">{showAdd ? 'Cancel' : 'Add Date'}</span>
            <span className="hidden sm:inline">{showAdd ? 'Cancel' : 'My Target Date'}</span>
          </button>
        )}
      </div>

      {showAdd && (
        <form onSubmit={handleSaveCustom} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Your Target Exam Name</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. IIT Assistant Librarian Written Test"
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Target Date</label>
            <input
              type="date"
              required
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Target'}
          </button>
          {err && <p className="sm:col-span-4 text-xs text-rose-600 font-medium">{err}</p>}
        </form>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {globals.map((g) => (
          <div key={g.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">{g.examCode || 'Official Exam'}</div>
              <div className="text-xs font-bold text-slate-900 truncate" title={g.title}>{g.title}</div>
              <div className="text-[11px] font-mono text-slate-500 mt-0.5">{g.targetDate}</div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-lg font-extrabold font-mono text-slate-900 leading-none">
                {g.daysLeft !== null ? (g.daysLeft >= 0 ? g.daysLeft : 0) : '—'}
              </div>
              <div className="text-[10px] font-semibold uppercase text-slate-500 mt-0.5">
                {g.daysLeft !== null && g.daysLeft < 0 ? 'Completed' : 'Days Left'}
              </div>
            </div>
          </div>
        ))}

        {customs.map((c) => (
          <div key={c.id} className="p-3.5 rounded-xl bg-blue-50/50 border border-blue-200 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">My Target</span>
                {!c.isApproved && (
                  <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800">Pending</span>
                )}
              </div>
              <div className="text-xs font-bold text-slate-900 truncate" title={c.title}>{c.title}</div>
              <div className="text-[11px] font-mono text-slate-500 mt-0.5">{c.targetDate}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="text-right">
                <div className="text-lg font-extrabold font-mono text-blue-800 leading-none">
                  {c.daysLeft !== null ? (c.daysLeft >= 0 ? c.daysLeft : 0) : '—'}
                </div>
                <div className="text-[10px] font-semibold uppercase text-blue-700 mt-0.5">Days Left</div>
              </div>
              <button
                type="button"
                onClick={() => handleDeleteCustom(c.id)}
                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                title="Remove custom target date"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

interface UpcomingLiveTest {
  id: string;
  slug: string;
  title: string;
  topic: string;
  quizType: string;
  durationMinutes: number;
  questionCount: number;
  scheduledStart: string;
  reminderCount: number;
  userReminded: boolean;
}

export const UpcomingLiveTestsStrip: React.FC<{
  onRequireAuth?: () => void;
}> = ({ onRequireAuth }) => {
  const { currentUser } = useAuth();
  const [tests, setTests] = useState<UpcomingLiveTest[]>([]);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await fetch('/api/live-tests/upcoming', { credentials: 'include' });
      const json = await res.json();
      if (res.ok && json.enabled && Array.isArray(json.upcomingTests)) {
        setTests(json.upcomingTests);
      } else {
        setTests([]);
      }
    } catch { /* ignore */ }
  };

  useEffect(() => {
    load();
  }, [currentUser?.email]);

  const toggleRemind = async (testId: string) => {
    if (!currentUser) {
      onRequireAuth?.();
      return;
    }
    setTogglingId(testId);
    try {
      const res = await fetch(`/api/live-tests/${encodeURIComponent(testId)}/remind`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok) {
        setTests((prev) =>
          prev.map((t) =>
            t.id === testId
              ? {
                  ...t,
                  userReminded: Boolean(json.reminded),
                  reminderCount: Math.max(0, t.reminderCount + (json.reminded ? 1 : -1)),
                }
              : t
          )
        );
      }
    } finally {
      setTogglingId(null);
    }
  };

  if (tests.length === 0) return null;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <BellRing className="w-4 h-4 text-blue-700" />
          <span>Upcoming Live &amp; Scheduled Mock Tests</span>
        </h2>
        <span className="text-[11px] font-mono text-slate-500">{tests.length} scheduled</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {tests.slice(0, 4).map((t) => (
          <div
            key={t.id}
            className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 truncate" title={t.title}>{t.title}</div>
              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                <span className="font-mono">
                  {new Date(t.scheduledStart).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
                <span>· {t.questionCount} Qs · {t.durationMinutes}m</span>
              </div>
            </div>

            <button
              type="button"
              disabled={togglingId === t.id}
              onClick={() => toggleRemind(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                t.userReminded
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }`}
            >
              {t.userReminded ? <Check className="w-3.5 h-3.5" /> : <BellRing className="w-3.5 h-3.5" />}
              <span>{t.userReminded ? 'Reminded' : 'Remind Me'}</span>
              {t.reminderCount > 0 && (
                <span className="font-mono text-[10px] opacity-80">({t.reminderCount})</span>
              )}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
};
