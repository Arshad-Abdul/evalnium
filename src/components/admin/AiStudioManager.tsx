import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Save,
  Settings,
  Sparkles,
  Zap,
  AlertTriangle,
  Activity,
  Tag,
  Square,
  Search,
  Check,
  ChevronLeft,
  ChevronRight,
  GitMerge,
} from 'lucide-react';
import {
  DEFAULT_AI_SETTINGS,
  type AdminAiOverview,
  type AiSuiteSettings,
} from '../../types/ai';

const getApiBase = () => (typeof window !== 'undefined' ? '/api' : 'http://localhost:5050/api');

export const AiStudioManager: React.FC = () => {
  const [overview, setOverview] = useState<AdminAiOverview | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<AiSuiteSettings>(DEFAULT_AI_SETTINGS);
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [testing, setTesting] = useState<boolean>(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Layer A: Bank Subtopic Auto-Tagger & Tag Explorer state
  const [tagStats, setTagStats] = useState<{
    totalQuestions: number;
    taggedQuestions: number;
    untaggedQuestions: number;
    topTags?: Array<{ tag: string; count: number }>;
  } | null>(null);
  const [tagging, setTagging] = useState<boolean>(false);
  const [tagMsg, setTagMsg] = useState<string | null>(null);
  const stopTagRef = useRef<boolean>(false);

  const [selectedInspectTag, setSelectedInspectTag] = useState<string>('');
  const [inspectQuery, setInspectQuery] = useState<string>('');
  const [tagFilterText, setTagFilterText] = useState<string>('');
  const [tagPage, setTagPage] = useState<number>(1);
  const [inspectRows, setInspectRows] = useState<Array<{ id: string; quizTitle: string; questionText: string; subtopicTags: string }>>([]);
  const [inspectPage, setInspectPage] = useState<number>(1);
  const [inspectTotal, setInspectTotal] = useState<number>(0);
  const [inspectTotalPages, setInspectTotalPages] = useState<number>(1);
  const [inspectLoading, setInspectLoading] = useState<boolean>(false);
  const [editingTagsMap, setEditingTagsMap] = useState<Record<string, string>>({});
  const [savingTagId, setSavingTagId] = useState<string | null>(null);
  const [savedTagId, setSavedTagId] = useState<string | null>(null);

  // Merge duplicate tag controls
  const [mergeSource, setMergeSource] = useState<string>('');
  const [mergeTarget, setMergeTarget] = useState<string>('');
  const [merging, setMerging] = useState<boolean>(false);
  const [mergeMsg, setMergeMsg] = useState<string | null>(null);

  // Paginated AI Activity Logs state
  const [logsPage, setLogsPage] = useState<number>(1);
  const [logsFeature, setLogsFeature] = useState<string>('all');
  const [logsRows, setLogsRows] = useState<AdminAiOverview['recentLogs']>([]);
  const [logsTotal, setLogsTotal] = useState<number>(0);
  const [logsTotalPages, setLogsTotalPages] = useState<number>(1);
  const [logsFeaturesList, setLogsFeaturesList] = useState<string[]>([]);
  const [logsLoading, setLogsLoading] = useState<boolean>(false);

  const fetchPaginatedLogs = async (pageNum = 1, feat = 'all') => {
    setLogsLoading(true);
    try {
      const params = new URLSearchParams({ page: String(pageNum), limit: '20', feature: feat });
      const res = await fetch(`${getApiBase()}/admin/ai/logs?${params.toString()}`, { credentials: 'include' });
      if (res.ok) {
        const d = await res.json();
        setLogsRows(Array.isArray(d.logs) ? d.logs : []);
        setLogsTotal(Number(d.total || 0));
        setLogsPage(Number(d.page || pageNum));
        setLogsTotalPages(Number(d.totalPages || 1));
        if (Array.isArray(d.features)) setLogsFeaturesList(d.features);
      }
    } catch { /* ignore */ } finally {
      setLogsLoading(false);
    }
  };

  const loadInspectQuestions = async (tagVal: string, qVal: string, pageNum = 1) => {
    setInspectLoading(true);
    try {
      const params = new URLSearchParams({ page: String(pageNum), limit: '20' });
      if (tagVal) params.set('tag', tagVal);
      if (qVal) params.set('q', qVal);
      const res = await fetch(`${getApiBase()}/admin/ai-subtopic-questions?${params.toString()}`, { credentials: 'include' });
      if (res.ok) {
        const d = await res.json();
        const list = Array.isArray(d.questions) ? d.questions : [];
        setInspectRows(list);
        setInspectTotal(Number(d.total || list.length));
        setInspectPage(Number(d.page || pageNum));
        setInspectTotalPages(Number(d.totalPages || 1));
        const map: Record<string, string> = {};
        for (const item of list) map[item.id] = item.subtopicTags || '';
        setEditingTagsMap(map);
      }
    } catch { /* ignore */ } finally {
      setInspectLoading(false);
    }
  };

  const handleMergeTags = async () => {
    if (!mergeSource.trim() || !mergeTarget.trim()) return;
    setMerging(true);
    setMergeMsg(null);
    try {
      const res = await fetch(`${getApiBase()}/admin/ai-subtopic-merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ sourceTag: mergeSource.trim(), targetTag: mergeTarget.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Merge failed.');
      setMergeMsg(`Merged "${json.sourceTag}" → "${json.targetTag}" across ${json.updatedCount} questions.`);
      setMergeSource('');
      setMergeTarget('');
      await fetchTagStats();
      if (selectedInspectTag) {
        loadInspectQuestions(selectedInspectTag, inspectQuery.trim(), 1);
      }
    } catch (e) {
      setMergeMsg(e instanceof Error ? e.message : 'Unable to merge tags.');
    } finally {
      setMerging(false);
    }
  };

  const handleSaveInlineTag = async (qId: string) => {
    setSavingTagId(qId);
    try {
      const res = await fetch(`${getApiBase()}/admin/ai-subtopic-questions/${encodeURIComponent(qId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ subtopicTags: editingTagsMap[qId] || '' }),
      });
      if (res.ok) {
        const d = await res.json();
        setInspectRows((prev) => prev.map((r) => (r.id === qId ? { ...r, subtopicTags: d.subtopicTags } : r)));
        setEditingTagsMap((prev) => ({ ...prev, [qId]: d.subtopicTags }));
        setSavedTagId(qId);
        setTimeout(() => setSavedTagId((curr) => (curr === qId ? null : curr)), 1800);
        fetchTagStats();
      }
    } catch { /* ignore */ } finally {
      setSavingTagId(null);
    }
  };

  const fetchTagStats = async () => {
    try {
      const res = await fetch(`${getApiBase()}/admin/ai-subtopic-stats`, { credentials: 'include' });
      if (res.ok) {
        const d = await res.json();
        setTagStats(d);
      }
    } catch { /* ignore */ }
  };

  const fetchOverview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/admin/ai/overview`, { credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load AI Studio.');
      setOverview(data);
      setForm(data.settings || DEFAULT_AI_SETTINGS);
      fetchTagStats();
      fetchPaginatedLogs(1, logsFeature);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to fetch AI Studio overview.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  const handleSave = async (clearKey = false) => {
    setSaving(true);
    setSaveMsg(null);
    try {
      const payload: Record<string, unknown> = { settings: form };
      if (clearKey) {
        payload.clearApiKey = true;
      } else if (apiKeyInput.trim()) {
        payload.geminiApiKey = apiKeyInput.trim();
      }
      const res = await fetch(`${getApiBase()}/admin/ai/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save AI settings.');
      setApiKeyInput('');
      setSaveMsg(clearKey ? 'Stored API key cleared.' : 'AI Studio settings saved.');
      await fetchOverview();
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : 'Error saving settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestMsg(null);
    try {
      const res = await fetch(`${getApiBase()}/admin/ai/test`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = await res.json().catch(() => ({ error: `Server returned HTTP ${res.status}` }));
      if (!res.ok) throw new Error(json.error || `Connection test failed (${res.status}).`);
      setTestMsg({ ok: true, text: `Connected cleanly to ${json.model}!` });
    } catch (e) {
      setTestMsg({ ok: false, text: e instanceof Error ? e.message : 'Test failed.' });
    } finally {
      setTesting(false);
    }
  };

  const kpis = overview?.kpis;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Evalnium AI Studio</h2>
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
              overview?.hasApiKey && form.enabled
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-amber-50 text-amber-800 border border-amber-200'
            }`}>
              {overview?.hasApiKey ? (form.enabled ? 'Connected & Active' : 'Paused') : 'API Key Needed'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage Gemini 2.5 Flash API connection, per-student daily limits, MySQL cache savings, and individual AI feature switches.
          </p>
        </div>

        <button
          onClick={fetchOverview}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs font-semibold text-rose-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total AI Requests</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{kpis?.totalCalls ?? 0}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Today: {kpis?.todayCalls ?? 0}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Cache Hits (₹0 Cost)</div>
          <div className="text-2xl font-bold text-emerald-600 mt-1">
            {kpis?.cacheHits ?? 0} <span className="text-sm font-semibold">({kpis?.cacheHitRate ?? 0}%)</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Served instantly from MySQL</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Students Served</div>
          <div className="text-2xl font-bold text-indigo-600 mt-1">{kpis?.uniqueStudents ?? 0}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Unique AI tutor learners</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Active Model</div>
          <div className="text-sm font-bold text-slate-900 mt-2 font-mono">{form.model}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Limit: {form.dailyLimitPerStudent}/student/day</div>
        </div>
      </div>

      {/* Main 2-Column Config Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Gemini API Key & Connection */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <KeyRound className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">Gemini API Key Connection</h3>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-700">Status:</span>
              {overview?.hasApiKey ? (
                <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Configured ({overview.keySource === 'env' ? '.env' : 'Admin DB'})
                </span>
              ) : (
                <span className="font-bold text-amber-700">Not Configured</span>
              )}
            </div>
            {overview?.maskedKey && (
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700">Active Key:</span>
                <span className="font-mono text-slate-600">{overview.maskedKey}</span>
              </div>
            )}
            <p className="text-[11px] text-slate-500 pt-1">
              Get a free Gemini API key in 30 seconds at{' '}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="text-indigo-600 font-semibold hover:underline"
              >
                aistudio.google.com/apikey
              </a>{' '}
              and paste it below (or set <code className="bg-slate-200/70 px-1 rounded">GEMINI_API_KEY</code> in <code className="bg-slate-200/70 px-1 rounded">.env</code>).
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {overview?.hasApiKey ? 'Replace Gemini API Key (optional)' : 'Paste Gemini API Key'}
            </label>
            <input
              type="text"
              name="gemini_api_key_manual"
              autoComplete="off"
              spellCheck={false}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="Paste your AIzaSy... key from aistudio.google.com/apikey"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handleSave(false)}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Key & Settings'}
            </button>
            <button
              onClick={handleTest}
              disabled={testing || !overview?.hasApiKey}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              {testing ? 'Testing...' : 'Test Connection'}
            </button>
            {overview?.keySource === 'database' && (
              <button
                onClick={() => handleSave(true)}
                disabled={saving}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
              >
                Clear DB Key
              </button>
            )}
          </div>

          {saveMsg && <p className="text-xs font-semibold text-emerald-700">{saveMsg}</p>}
          {testMsg && (
            <p className={`text-xs font-semibold ${testMsg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
              {testMsg.text}
            </p>
          )}
        </div>

        {/* Feature Switches & Quotas */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <Settings className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">Feature Controls &amp; Student Quotas</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Gemini Model</label>
              <select
                value={form.model}
                onChange={(e) => setForm((p) => ({ ...p, model: e.target.value as AiSuiteSettings['model'] }))}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs font-mono text-slate-800"
              >
                <option value="gemini-3-flash-preview">gemini-3-flash-preview (Recommended)</option>
                <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                <option value="gemini-2.5-flash-lite">gemini-2.5-flash-lite</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Daily New AI Calls / Student</label>
              <input
                type="number"
                min={1}
                max={100}
                value={form.dailyLimitPerStudent}
                onChange={(e) => setForm((p) => ({ ...p, dailyLimitPerStudent: Number(e.target.value) || 10 }))}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Daily Topic Practice / Student</label>
              <input
                type="number"
                min={1}
                max={50}
                value={form.dailyTopicPracticeLimit ?? 2}
                onChange={(e) => setForm((p) => ({ ...p, dailyTopicPracticeLimit: Math.max(1, Number(e.target.value) || 2) }))}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Min Full Exams to Unlock Topic Practice (0 = Off)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={form.minFullExamsForTopicPractice ?? 1}
                onChange={(e) => setForm((p) => ({ ...p, minFullExamsForTopicPractice: Math.max(0, Number(e.target.value) || 0) }))}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Max Questions per Topic Practice</label>
              <select
                value={form.maxTopicPracticeQuestions ?? 15}
                onChange={(e) => setForm((p) => ({ ...p, maxTopicPracticeQuestions: Number(e.target.value) as 5 | 10 | 15 | 20 }))}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
              >
                <option value={5}>5 MCQs</option>
                <option value={10}>10 MCQs</option>
                <option value={15}>15 MCQs</option>
                <option value={20}>20 MCQs</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Daily Mock Interviews / Student (Custom)</label>
              <input
                type="number"
                min={1}
                max={50}
                value={form.dailyMockInterviewLimit ?? 2}
                onChange={(e) => setForm((p) => ({ ...p, dailyMockInterviewLimit: Math.max(1, Math.min(50, Number(e.target.value) || 2)) }))}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Questions per Mock Interview (Custom 1–15)</label>
              <input
                type="number"
                min={1}
                max={15}
                value={form.mockInterviewQuestionCount ?? 5}
                onChange={(e) => setForm((p) => ({ ...p, mockInterviewQuestionCount: Math.max(1, Math.min(15, Number(e.target.value) || 5)) }))}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            {([
              { key: 'enabled', label: 'Master Switch: Enable Evalnium AI Suite' },
              { key: 'topicPracticeBankOnlyDefault', label: 'Topic Practice: Default to "Uploaded Bank Only" (₹0 Cost)' },
              { key: 'enableMockInterview', label: 'Student: AI Mock Interview Simulator' },
              { key: 'enableMockInterviewWebSearch', label: 'Mock Interview: Live Google Search Grounding (Authentic Institute Info)' },
              { key: 'enableQuestionTutor', label: 'Student: AI "Explain My Mistake" Question Tutor' },
              { key: 'enableWeaknessPlan', label: 'Student: AI Weakness Diagnosis & 7-Day Study Plan' },
              { key: 'enableJobEligibility', label: 'Student: AI Job Eligibility & Interview Prep Helper' },
              { key: 'enableAdminJobAutofill', label: 'Admin: AI Job Notification Auto-Fill Parser' },
              { key: 'enableAdminExplanationGen', label: 'Admin: AI MCQ Explanation & Hindi Translator' },
            ] as const).map((item) => (
              <label key={item.key} className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-semibold text-slate-800">{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(form[item.key])}
                  onChange={(e) => setForm((p) => ({ ...p, [item.key]: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
              </label>
            ))}
          </div>

          <button
            onClick={() => handleSave(false)}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Feature Controls'}
          </button>
        </div>
      </div>

      {/* Bank Subtopic Auto-Tagger (Layer A — 0ms ₹0 Topic Search) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">Question Bank Subtopic Auto-Tagger (Zero-Cost Topic Practice)</h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              One-time AI tagging assigns exact LIS/UGC NET subtopics (DDC, CC, MARC 21, Five Laws, Koha, etc.) to uploaded questions so student Custom Topic Practice runs in 5ms at ₹0 AI cost.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {tagging ? (
              <button
                type="button"
                onClick={() => { stopTagRef.current = true; }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                <Square className="w-3 h-3 fill-white" />
                <span>Stop Tagging</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!tagStats || tagStats.untaggedQuestions === 0}
                onClick={async () => {
                  stopTagRef.current = false;
                  setTagging(true);
                  setTagMsg(null);
                  let totalTaggedNow = 0;
                  try {
                    while (!stopTagRef.current) {
                      const res = await fetch(`${getApiBase()}/admin/ai-backfill-subtopic-tags`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        body: JSON.stringify({ batchSize: 12 }),
                      });
                      const json = await res.json();
                      if (!res.ok) throw new Error(json.error || `Failed (${res.status})`);
                      totalTaggedNow += Number(json.processed || 0);
                      if (typeof json.totalQuestions === 'number') {
                        setTagStats({
                          totalQuestions: json.totalQuestions,
                          taggedQuestions: json.taggedQuestions,
                          untaggedQuestions: json.remaining,
                        });
                      }
                      if (!json.processed || !json.remaining) break;
                    }
                    setTagMsg(
                      stopTagRef.current
                        ? `Paused after tagging ${totalTaggedNow} questions.`
                        : `Successfully auto-tagged ${totalTaggedNow} questions!`
                    );
                    fetchOverview();
                  } catch (e) {
                    setTagMsg(e instanceof Error ? e.message : 'Auto-tagging stopped due to an error.');
                  } finally {
                    setTagging(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>
                  {tagStats && tagStats.untaggedQuestions === 0
                    ? 'All Bank Questions Tagged'
                    : `Auto-Tag Remaining (${tagStats?.untaggedQuestions ?? '...'})`}
                </span>
              </button>
            )}
          </div>
        </div>

        {tagStats && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-mono text-slate-600">
              <span>Tagged: <strong className="text-emerald-700">{tagStats.taggedQuestions}</strong> / {tagStats.totalQuestions} published questions</span>
              <span>{tagStats.totalQuestions > 0 ? Math.round((tagStats.taggedQuestions / tagStats.totalQuestions) * 100) : 0}%</span>
            </div>
            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                style={{ width: `${tagStats.totalQuestions > 0 ? Math.round((tagStats.taggedQuestions / tagStats.totalQuestions) * 100) : 0}%` }}
              />
            </div>
          </div>
        )}

        {tagMsg && (
          <p className="text-xs font-semibold text-slate-700">{tagMsg}</p>
        )}

        {/* Tag Explorer: Full Paginated Tags + Merge Duplicate Tags + Paginated Question Inspector */}
        {tagStats && (tagStats.topTags?.length || 0) > 0 && (() => {
          const allTags = tagStats.topTags || [];
          const filteredTags = tagFilterText.trim()
            ? allTags.filter((t) => t.tag.toLowerCase().includes(tagFilterText.trim().toLowerCase()))
            : allTags;
          const TAGS_PER_PAGE = 30;
          const totalTagPages = Math.max(1, Math.ceil(filteredTags.length / TAGS_PER_PAGE));
          const safeTagPage = Math.min(tagPage, totalTagPages);
          const visibleTags = filteredTags.slice((safeTagPage - 1) * TAGS_PER_PAGE, safeTagPage * TAGS_PER_PAGE);

          return (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                All Subtopic Tags ({filteredTags.length} unique · Page {safeTagPage}/{totalTagPages})
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={tagFilterText}
                    onChange={(e) => { setTagFilterText(e.target.value); setTagPage(1); }}
                    placeholder="Filter tags..."
                    className="pl-7 pr-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 w-36 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={inspectQuery}
                    onChange={(e) => setInspectQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') loadInspectQuestions(selectedInspectTag, inspectQuery.trim(), 1);
                    }}
                    placeholder="Search questions..."
                    className="pl-7 pr-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 w-44 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => loadInspectQuestions(selectedInspectTag, inspectQuery.trim(), 1)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Inspect
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {visibleTags.map((item) => {
                const isActive = selectedInspectTag.toLowerCase() === item.tag.toLowerCase();
                return (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => {
                      const nextTag = isActive ? '' : item.tag;
                      setSelectedInspectTag(nextTag);
                      if (nextTag) {
                        loadInspectQuestions(nextTag, inspectQuery.trim(), 1);
                      } else {
                        setInspectRows([]);
                        setInspectTotal(0);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    <span>{item.tag}</span>
                    <span className={`font-mono text-[10px] px-1 rounded ${isActive ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Tag List Pagination */}
            {totalTagPages > 1 && (
              <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                <span>
                  Showing {(safeTagPage - 1) * TAGS_PER_PAGE + 1}–{Math.min(safeTagPage * TAGS_PER_PAGE, filteredTags.length)} of {filteredTags.length} subtopics
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeTagPage <= 1}
                    onClick={() => setTagPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Prev
                  </button>
                  <button
                    type="button"
                    disabled={safeTagPage >= totalTagPages}
                    onClick={() => setTagPage((p) => Math.min(totalTagPages, p + 1))}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                  >
                    Next <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* 1-Click Merge Duplicate Tag Tool (₹0 SQL cleanup) */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center gap-2 text-xs">
              <div className="inline-flex items-center gap-1.5 font-bold text-slate-700 shrink-0">
                <GitMerge className="w-3.5 h-3.5 text-blue-600" />
                <span>Merge Duplicate Tag:</span>
              </div>
              <input
                type="text"
                list="evalnium-all-subtopics-list"
                value={mergeSource}
                onChange={(e) => setMergeSource(e.target.value)}
                placeholder="Old tag (e.g. Ranganathan)"
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-blue-600"
              />
              <span className="text-slate-400 font-bold text-center">→</span>
              <input
                type="text"
                list="evalnium-all-subtopics-list"
                value={mergeTarget}
                onChange={(e) => setMergeTarget(e.target.value)}
                placeholder="Target tag (e.g. S.R. Ranganathan)"
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-blue-600"
              />
              <datalist id="evalnium-all-subtopics-list">
                {allTags.map((t) => <option key={t.tag} value={t.tag} />)}
              </datalist>
              <button
                type="button"
                disabled={merging || !mergeSource.trim() || !mergeTarget.trim()}
                onClick={handleMergeTags}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-45 cursor-pointer shrink-0"
              >
                {merging ? 'Merging...' : 'Merge (₹0)'}
              </button>
            </div>
            {mergeMsg && <p className="text-xs font-semibold text-emerald-700">{mergeMsg}</p>}

            {inspectLoading && (
              <p className="text-xs text-slate-500 py-2">Loading tagged questions...</p>
            )}

            {!inspectLoading && inspectRows.length > 0 && (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-600">
                  <span>
                    Showing {(inspectPage - 1) * 20 + 1}–{Math.min(inspectPage * 20, inspectTotal)} of <strong>{inspectTotal}</strong> questions {selectedInspectTag ? `for "${selectedInspectTag}"` : ''} (Page {inspectPage}/{inspectTotalPages})
                  </span>
                  <div className="flex items-center gap-2">
                    {inspectTotalPages > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={inspectPage <= 1}
                          onClick={() => loadInspectQuestions(selectedInspectTag, inspectQuery.trim(), inspectPage - 1)}
                          className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        >
                          Prev
                        </button>
                        <button
                          type="button"
                          disabled={inspectPage >= inspectTotalPages}
                          onClick={() => loadInspectQuestions(selectedInspectTag, inspectQuery.trim(), inspectPage + 1)}
                          className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        >
                          Next
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => { setSelectedInspectTag(''); setInspectRows([]); setInspectTotal(0); }}
                      className="text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
                <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                  {inspectRows.map((row) => (
                    <div key={row.id} className="p-3 space-y-1.5 bg-white text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-slate-900 leading-snug">{row.questionText}</p>
                        <span className="text-[10px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded shrink-0 max-w-[180px] truncate">
                          {row.quizTitle}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingTagsMap[row.id] ?? row.subtopicTags}
                          onChange={(e) => setEditingTagsMap((prev) => ({ ...prev, [row.id]: e.target.value }))}
                          placeholder="Comma-separated tags (e.g. DDC, Dewey Decimal)"
                          className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-blue-600"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveInlineTag(row.id)}
                          disabled={savingTagId === row.id}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          {savedTagId === row.id ? (
                            <><Check className="w-3 h-3 text-emerald-400" /> Saved</>
                          ) : (
                            <span>{savingTagId === row.id ? 'Saving...' : 'Save'}</span>
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          );
        })()}
      </div>

      {/* Paginated AI Usage & Cache Logs */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-bold text-slate-900">AI Activity &amp; Cache Log ({logsTotal})</h3>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <select
              value={logsFeature}
              onChange={(e) => {
                const nextFeat = e.target.value;
                setLogsFeature(nextFeat);
                fetchPaginatedLogs(1, nextFeat);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <option value="all">All Features</option>
              {logsFeaturesList.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
            {logsTotalPages > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={logsPage <= 1 || logsLoading}
                  onClick={() => fetchPaginatedLogs(logsPage - 1, logsFeature)}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-[11px] text-slate-600 px-1">
                  {logsPage}/{logsTotalPages}
                </span>
                <button
                  type="button"
                  disabled={logsPage >= logsTotalPages || logsLoading}
                  onClick={() => fetchPaginatedLogs(logsPage + 1, logsFeature)}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Feature</th>
                <th className="px-4 py-2.5 font-semibold">User</th>
                <th className="px-4 py-2.5 font-semibold">Summary</th>
                <th className="px-4 py-2.5 font-semibold text-center">Source</th>
                <th className="px-4 py-2.5 font-semibold">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logsLoading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">Loading AI logs...</td>
                </tr>
              ) : logsRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    No AI calls recorded yet.
                  </td>
                </tr>
              ) : (
                logsRows.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-slate-800">{log.feature}</td>
                    <td className="px-4 py-2.5 text-slate-700">{log.actorEmail}</td>
                    <td className="px-4 py-2.5 text-slate-600 max-w-xs truncate">{log.promptSummary}</td>
                    <td className="px-4 py-2.5 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                        log.cached ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-50 text-indigo-700'
                      }`}>
                        {log.cached ? 'MySQL Cache' : log.model}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                      {log.createdAt ? new Date(log.createdAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
