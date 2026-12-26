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
  Eye,
  Trash2,
  Database,
  X,
  RotateCcw,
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

  // Paginated AI Activity Logs + Full I/O Inspector + Per-User Analytics + Cache Quality Manager
  const [logsPage, setLogsPage] = useState<number>(1);
  const [logsFeature, setLogsFeature] = useState<string>('all');
  const [logsEmail, setLogsEmail] = useState<string>('');
  const [logsSource, setLogsSource] = useState<string>('all');
  const [logsRows, setLogsRows] = useState<Array<AdminAiOverview['recentLogs'][number] & { hasIo?: boolean; quotaExempt?: boolean }>>([]);
  const [logsTotal, setLogsTotal] = useState<number>(0);
  const [logsTotalPages, setLogsTotalPages] = useState<number>(1);
  const [logsFeaturesList, setLogsFeaturesList] = useState<string[]>([]);
  const [topUsers, setTopUsers] = useState<Array<{ email: string; totalCalls: number; cachedCalls: number; liveCalls: number }>>([]);
  const [logsLoading, setLogsLoading] = useState<boolean>(false);
  const [quotaResetMsg, setQuotaResetMsg] = useState<string | null>(null);

  // Full I/O Log Detail Modal
  const [ioDetail, setIoDetail] = useState<{
    id: number;
    feature: string;
    actorEmail: string;
    model: string;
    cached: boolean;
    promptSummary: string;
    requestPayload: unknown;
    responsePayload: unknown;
    createdAt: string;
  } | null>(null);
  const [ioLoading, setIoLoading] = useState<boolean>(false);

  // Cached AI Knowledge Quality Explorer (ai_cache)
  const [cacheItems, setCacheItems] = useState<Array<{
    cacheKey: string;
    feature: string;
    model: string;
    hitCount: number;
    responsePreview: string;
    responseFull: string;
    createdAt: string;
  }>>([]);
  const [cachePage, setCachePage] = useState<number>(1);
  const [cacheTotal, setCacheTotal] = useState<number>(0);
  const [cacheHitsSaved, setCacheHitsSaved] = useState<number>(0);
  const [cacheTotalPages, setCacheTotalPages] = useState<number>(1);
  const [cacheSearch, setCacheSearch] = useState<string>('');
  const [cacheLoading, setCacheLoading] = useState<boolean>(false);

  const fetchPaginatedLogs = async (pageNum = 1, feat = logsFeature, emailVal = logsEmail, srcVal = logsSource) => {
    setLogsLoading(true);
    try {
      const params = new URLSearchParams({ page: String(pageNum), limit: '20', feature: feat, source: srcVal });
      if (emailVal.trim()) params.set('email', emailVal.trim());
      const res = await fetch(`${getApiBase()}/admin/ai/logs?${params.toString()}`, { credentials: 'include' });
      if (res.ok) {
        const d = await res.json();
        setLogsRows(Array.isArray(d.logs) ? d.logs : []);
        setLogsTotal(Number(d.total || 0));
        setLogsPage(Number(d.page || pageNum));
        setLogsTotalPages(Number(d.totalPages || 1));
        if (Array.isArray(d.features)) setLogsFeaturesList(d.features);
        if (Array.isArray(d.topUsers)) setTopUsers(d.topUsers);
      }
    } catch { /* ignore */ } finally {
      setLogsLoading(false);
    }
  };

  const handleInspectLogIo = async (logId: number) => {
    setIoLoading(true);
    try {
      const res = await fetch(`${getApiBase()}/admin/ai/logs/${logId}`, { credentials: 'include' });
      if (res.ok) {
        const d = await res.json();
        setIoDetail(d);
      }
    } catch { /* ignore */ } finally {
      setIoLoading(false);
    }
  };

  const handleResetUserQuota = async (email: string) => {
    if (!email.trim()) return;
    setQuotaResetMsg(null);
    try {
      const res = await fetch(`${getApiBase()}/admin/ai/reset-user-quota`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: email.trim() }),
      });
      const d = await res.json();
      if (res.ok) {
        setQuotaResetMsg(`Today's AI quota reset for ${d.email} (${d.exemptedRows} entries exempted; permanent logs preserved).`);
        fetchPaginatedLogs(logsPage, logsFeature, logsEmail, logsSource);
      }
    } catch { /* ignore */ }
  };

  const fetchCacheExplorer = async (pageNum = 1, qVal = cacheSearch) => {
    setCacheLoading(true);
    try {
      const params = new URLSearchParams({ page: String(pageNum), limit: '12' });
      if (qVal.trim()) params.set('q', qVal.trim());
      const res = await fetch(`${getApiBase()}/admin/ai/cache?${params.toString()}`, { credentials: 'include' });
      if (res.ok) {
        const d = await res.json();
        setCacheItems(Array.isArray(d.items) ? d.items : []);
        setCacheTotal(Number(d.total || 0));
        setCacheHitsSaved(Number(d.totalHitsSaved || 0));
        setCachePage(Number(d.page || pageNum));
        setCacheTotalPages(Number(d.totalPages || 1));
      }
    } catch { /* ignore */ } finally {
      setCacheLoading(false);
    }
  };

  const handleDeleteCacheItem = async (cacheKey: string) => {
    try {
      const res = await fetch(`${getApiBase()}/admin/ai/cache?key=${encodeURIComponent(cacheKey)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        fetchCacheExplorer(cachePage, cacheSearch);
      }
    } catch { /* ignore */ }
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
      fetchPaginatedLogs(1, logsFeature, logsEmail, logsSource);
      fetchCacheExplorer(1, cacheSearch);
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

        {/* Global AI Engine & Master Switch (Balanced Right Card) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">Global AI Engine &amp; Master Quota</h3>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <span className="text-[11px] font-bold text-slate-700">{form.enabled ? 'AI Suite ON' : 'AI Suite OFF'}</span>
                <input
                  type="checkbox"
                  checked={Boolean(form.enabled)}
                  onChange={(e) => setForm((p) => ({ ...p, enabled: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
              </label>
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
                <p className="text-[10.5px] text-slate-500 mt-1">Default model used across all student &amp; admin AI tools.</p>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Global Daily New AI Calls / Student</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.dailyLimitPerStudent}
                  onChange={(e) => setForm((p) => ({ ...p, dailyLimitPerStudent: Number(e.target.value) || 10 }))}
                  className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
                />
                <p className="text-[10.5px] text-slate-500 mt-1">Overall daily cap for fresh Gemini calls (cached answers are always free).</p>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">Admin accounts always bypass student daily limits for testing.</span>
            <button
              onClick={() => handleSave(false)}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save All Controls'}
            </button>
          </div>
        </div>
      </div>

      {/* Organized Per-Feature Controls (6 Dedicated Cards — Zero Clutter) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Per-Feature Quotas, Unlock Gates &amp; Toggles</h3>
            <p className="text-xs text-slate-500">Each AI feature has its own dedicated card with its ON/OFF switch, limits, and cost controls.</p>
          </div>
          <button
            onClick={() => handleSave(false)}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save All Controls'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Card 1: Topic Practice & PYQ Weightage */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5">
            <div className="border-b border-slate-100 pb-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">1. Topic Practice &amp; PYQ Weightage</h4>
              <p className="text-[11px] text-slate-500 mt-0.5">Controls custom topic drills and PYQ subtopic practice on the Exams page.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Daily Drills / Student</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={form.dailyTopicPracticeLimit ?? 2}
                  onChange={(e) => setForm((p) => ({ ...p, dailyTopicPracticeLimit: Math.max(1, Number(e.target.value) || 2) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Min Full Exams (0=Off)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={form.minFullExamsForTopicPractice ?? 1}
                  onChange={(e) => setForm((p) => ({ ...p, minFullExamsForTopicPractice: Math.max(0, Number(e.target.value) || 0) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Max MCQs / Drill</label>
                <select
                  value={form.maxTopicPracticeQuestions ?? 15}
                  onChange={(e) => setForm((p) => ({ ...p, maxTopicPracticeQuestions: Number(e.target.value) as 5 | 10 | 15 | 20 }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                >
                  <option value={5}>5 MCQs</option>
                  <option value={10}>10 MCQs</option>
                  <option value={15}>15 MCQs</option>
                  <option value={20}>20 MCQs</option>
                </select>
              </div>
            </div>
            <div className="space-y-2 pt-1 border-t border-slate-100">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-800">Default to &quot;Uploaded Bank Only&quot; (₹0 AI Cost)</div>
                  <div className="text-[10.5px] text-slate-500">Pulls questions from your uploaded bank first without spending Gemini credits.</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.topicPracticeBankOnlyDefault)}
                  onChange={(e) => setForm((p) => ({ ...p, topicPracticeBankOnlyDefault: e.target.checked }))}
                  className="h-4 w-4 mt-0.5 rounded border-slate-300 text-indigo-600 shrink-0"
                />
              </label>
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-800">Exempt Bank-Only PYQ Weightage Drills from Daily Limit</div>
                  <div className="text-[10.5px] text-slate-500">When ON, clicking a subtopic in PYQ Weightage won&apos;t consume the daily Topic Practice cap.</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.exemptBankOnlyPyqFromLimit)}
                  onChange={(e) => setForm((p) => ({ ...p, exemptBankOnlyPyqFromLimit: e.target.checked }))}
                  className="h-4 w-4 mt-0.5 rounded border-slate-300 text-indigo-600 shrink-0"
                />
              </label>
            </div>
          </div>

          {/* Card 2: AI Study Plan & Dashboard Analytics */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">2. AI Study Plan &amp; Dashboard Analytics</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">Weakness diagnosis, flexible-day study plan, and Dashboard subtopic preview.</p>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                <span className="text-[11px] font-bold text-slate-700">{form.enableWeaknessPlan ? 'ON' : 'OFF'}</span>
                <input
                  type="checkbox"
                  checked={Boolean(form.enableWeaknessPlan)}
                  onChange={(e) => setForm((p) => ({ ...p, enableWeaknessPlan: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Min Exams to Unlock</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={form.minExamsForStudyPlan ?? 2}
                  onChange={(e) => setForm((p) => ({ ...p, minExamsForStudyPlan: Math.max(0, Math.min(20, Number(e.target.value) || 0)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Refresh Cooldown (hrs)</label>
                <input
                  type="number"
                  min={0}
                  max={168}
                  value={form.studyPlanCooldownHours ?? 24}
                  onChange={(e) => setForm((p) => ({ ...p, studyPlanCooldownHours: Math.max(0, Math.min(168, Number(e.target.value) || 0)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Min New Exams / Refresh</label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={form.studyPlanMinNewExamsForRefresh ?? 1}
                  onChange={(e) => setForm((p) => ({ ...p, studyPlanMinNewExamsForRefresh: Math.max(0, Math.min(10, Number(e.target.value) || 0)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Max Plan Days (7–30)</label>
                <input
                  type="number"
                  min={7}
                  max={30}
                  value={form.maxStudyPlanDays ?? 30}
                  onChange={(e) => setForm((p) => ({ ...p, maxStudyPlanDays: Math.max(7, Math.min(30, Number(e.target.value) || 30)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Max Weak Subtopics</label>
                <input
                  type="number"
                  min={5}
                  max={30}
                  value={form.maxStudyPlanSubtopics ?? 20}
                  onChange={(e) => setForm((p) => ({ ...p, maxStudyPlanSubtopics: Math.max(5, Math.min(30, Number(e.target.value) || 20)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Subject Preview Rows</label>
                <input
                  type="number"
                  min={5}
                  max={30}
                  value={form.dashboardSubtopicPreviewCount ?? 10}
                  onChange={(e) => setForm((p) => ({ ...p, dashboardSubtopicPreviewCount: Math.max(5, Math.min(30, Number(e.target.value) || 10)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
            </div>
          </div>

          {/* Card 3: AI Mock Interview & Viva Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">3. AI Mock Interview &amp; Viva Panel</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">Voice/text LIS viva simulator for IIT, NIT, AIIMS, KVS &amp; listed jobs.</p>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                <span className="text-[11px] font-bold text-slate-700">{form.enableMockInterview ? 'ON' : 'OFF'}</span>
                <input
                  type="checkbox"
                  checked={Boolean(form.enableMockInterview)}
                  onChange={(e) => setForm((p) => ({ ...p, enableMockInterview: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Daily Interviews</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={form.dailyMockInterviewLimit ?? 2}
                  onChange={(e) => setForm((p) => ({ ...p, dailyMockInterviewLimit: Math.max(1, Math.min(50, Number(e.target.value) || 2)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Questions / Viva (1–15)</label>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={form.mockInterviewQuestionCount ?? 5}
                  onChange={(e) => setForm((p) => ({ ...p, mockInterviewQuestionCount: Math.max(1, Math.min(15, Number(e.target.value) || 5)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Min Exams (0=Off)</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={form.minExamsForMockInterview ?? 0}
                  onChange={(e) => setForm((p) => ({ ...p, minExamsForMockInterview: Math.max(0, Math.min(20, Number(e.target.value) || 0)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
            </div>
            <div className="space-y-2 pt-1 border-t border-slate-100">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-800">Allow Answer Re-Evaluation</div>
                  <div className="text-[10.5px] text-slate-500">Keep OFF to prevent students from repeatedly re-scoring the same answer.</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.allowMockInterviewReEval)}
                  onChange={(e) => setForm((p) => ({ ...p, allowMockInterviewReEval: e.target.checked }))}
                  className="h-4 w-4 mt-0.5 rounded border-slate-300 text-indigo-600 shrink-0"
                />
              </label>
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-800">Live Google Search Grounding</div>
                  <div className="text-[10.5px] text-slate-500">Lets AI verify live institute/post details from Google Search (slightly slower).</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.enableMockInterviewWebSearch)}
                  onChange={(e) => setForm((p) => ({ ...p, enableMockInterviewWebSearch: e.target.checked }))}
                  className="h-4 w-4 mt-0.5 rounded border-slate-300 text-indigo-600 shrink-0"
                />
              </label>
            </div>
          </div>

          {/* Card 4: AI Career Counselor & Job Eligibility */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">4. AI Career Counselor &amp; Job Eligibility</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">Dashboard career roadmap advisor and per-job clause-by-clause eligibility checker.</p>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                <span className="text-[11px] font-bold text-slate-700">{form.enableCareerCounselor ? 'ON' : 'OFF'}</span>
                <input
                  type="checkbox"
                  checked={Boolean(form.enableCareerCounselor)}
                  onChange={(e) => setForm((p) => ({ ...p, enableCareerCounselor: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Daily Sessions</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={form.dailyCareerCounselorLimit ?? 3}
                  onChange={(e) => setForm((p) => ({ ...p, dailyCareerCounselorLimit: Math.max(1, Math.min(50, Number(e.target.value) || 3)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Follow-Ups / Report</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={form.careerFollowupLimitPerSession ?? 5}
                  onChange={(e) => setForm((p) => ({ ...p, careerFollowupLimitPerSession: Math.max(1, Math.min(20, Number(e.target.value) || 5)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Min Exams (0=Off)</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={form.minExamsForCareerCounselor ?? 0}
                  onChange={(e) => setForm((p) => ({ ...p, minExamsForCareerCounselor: Math.max(0, Math.min(20, Number(e.target.value) || 0)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
            </div>
            <div className="space-y-2 pt-1 border-t border-slate-100">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-800">Enable Job Page Eligibility Checker</div>
                  <div className="text-[10.5px] text-slate-500">Shows the personalized eligibility &amp; documents checklist on every LIS Job card.</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.enableJobEligibility)}
                  onChange={(e) => setForm((p) => ({ ...p, enableJobEligibility: e.target.checked }))}
                  className="h-4 w-4 mt-0.5 rounded border-slate-300 text-indigo-600 shrink-0"
                />
              </label>
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-800">Live Google Search Grounding</div>
                  <div className="text-[10.5px] text-slate-500">Checks latest govt pay scales &amp; recruitment rules via live web search.</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.enableCareerWebSearch)}
                  onChange={(e) => setForm((p) => ({ ...p, enableCareerWebSearch: e.target.checked }))}
                  className="h-4 w-4 mt-0.5 rounded border-slate-300 text-indigo-600 shrink-0"
                />
              </label>
            </div>
          </div>

          {/* Card 5: Exam-Night Revision Flashcards */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">5. Exam-Night Revision Flashcards</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">Interactive recall decks built from each student&apos;s Mistake Notebook &amp; Bookmarks.</p>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                <span className="text-[11px] font-bold text-slate-700">{form.enableFlashcards ? 'ON' : 'OFF'}</span>
                <input
                  type="checkbox"
                  checked={Boolean(form.enableFlashcards)}
                  onChange={(e) => setForm((p) => ({ ...p, enableFlashcards: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Daily AI Decks</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={form.dailyFlashcardsLimit ?? 2}
                  onChange={(e) => setForm((p) => ({ ...p, dailyFlashcardsLimit: Math.max(1, Math.min(20, Number(e.target.value) || 2)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Cards / AI Deck</label>
                <input
                  type="number"
                  min={5}
                  max={20}
                  value={form.flashcardsPerDeck ?? 10}
                  onChange={(e) => setForm((p) => ({ ...p, flashcardsPerDeck: Math.max(5, Math.min(20, Number(e.target.value) || 10)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Min Active Mistakes</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={form.minMistakesForFlashcards ?? 3}
                  onChange={(e) => setForm((p) => ({ ...p, minMistakesForFlashcards: Math.max(1, Math.min(20, Number(e.target.value) || 3)) }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800"
                />
              </div>
            </div>
            <p className="text-[10.5px] text-slate-500 pt-1 border-t border-slate-100">
              Note: &quot;Instant Bank Mode&quot; flashcards are always ₹0 AI cost and do not use daily AI deck limits.
            </p>
          </div>

          {/* Card 6: Question Tutor & Admin AI Helpers */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5">
            <div className="border-b border-slate-100 pb-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">6. Question Tutor &amp; Admin AI Helpers</h4>
              <p className="text-[11px] text-slate-500 mt-0.5">Per-question AI explanations for students and authoring tools for Admin.</p>
            </div>
            <div className="space-y-2.5">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-800">Student: &quot;Explain My Mistake&quot; Question Tutor</div>
                  <div className="text-[10.5px] text-slate-500">Adds AI explanation + memory trick button inside Exam Result &amp; Mistake Notebook.</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.enableQuestionTutor)}
                  onChange={(e) => setForm((p) => ({ ...p, enableQuestionTutor: e.target.checked }))}
                  className="h-4 w-4 mt-0.5 rounded border-slate-300 text-indigo-600 shrink-0"
                />
              </label>
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-800">Admin: Job Notification Auto-Fill Parser</div>
                  <div className="text-[10.5px] text-slate-500">Extracts structured job fields from pasted recruitment notices in Jobs Manager.</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.enableAdminJobAutofill)}
                  onChange={(e) => setForm((p) => ({ ...p, enableAdminJobAutofill: e.target.checked }))}
                  className="h-4 w-4 mt-0.5 rounded border-slate-300 text-indigo-600 shrink-0"
                />
              </label>
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-800">Admin: MCQ Explanation &amp; Hindi Translator</div>
                  <div className="text-[10.5px] text-slate-500">Powers Bulk Quiz Auditor &amp; single-question explanation generator in Exam Editor.</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.enableAdminExplanationGen)}
                  onChange={(e) => setForm((p) => ({ ...p, enableAdminExplanationGen: e.target.checked }))}
                  className="h-4 w-4 mt-0.5 rounded border-slate-300 text-indigo-600 shrink-0"
                />
              </label>
            </div>
          </div>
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
                <Tag className="w-3.5 h-3.5 text-emerald-300" />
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

      {/* Deep AI Activity & Full I/O Permanent Logs + Per-User Quota Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-slate-500" />
              <h3 className="text-sm font-bold text-slate-900">Permanent AI Deep Logs &amp; User Inspector ({logsTotal})</h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="text"
                value={logsEmail}
                onChange={(e) => setLogsEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') fetchPaginatedLogs(1, logsFeature, logsEmail, logsSource);
                }}
                placeholder="Filter by user email..."
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 w-44 focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                onClick={() => fetchPaginatedLogs(1, logsFeature, logsEmail, logsSource)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
              >
                Filter
              </button>
              {logsEmail.trim() && (
                <button
                  type="button"
                  onClick={() => handleResetUserQuota(logsEmail.trim())}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 font-bold inline-flex items-center gap-1 cursor-pointer"
                  title="Reset today's daily quota for this email without deleting permanent logs"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Today&apos;s Quota</span>
                </button>
              )}
              <select
                value={logsSource}
                onChange={(e) => {
                  const nextSrc = e.target.value;
                  setLogsSource(nextSrc);
                  fetchPaginatedLogs(1, logsFeature, logsEmail, nextSrc);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <option value="all">All Sources</option>
                <option value="live">Live Gemini API</option>
                <option value="cached">MySQL Cache (₹0)</option>
              </select>
              <select
                value={logsFeature}
                onChange={(e) => {
                  const nextFeat = e.target.value;
                  setLogsFeature(nextFeat);
                  fetchPaginatedLogs(1, nextFeat, logsEmail, logsSource);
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
                    onClick={() => fetchPaginatedLogs(logsPage - 1, logsFeature, logsEmail, logsSource)}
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
                    onClick={() => fetchPaginatedLogs(logsPage + 1, logsFeature, logsEmail, logsSource)}
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {topUsers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mr-1">Top AI Users:</span>
              {topUsers.slice(0, 8).map((u) => {
                const active = logsEmail.trim().toLowerCase() === u.email.toLowerCase();
                return (
                  <button
                    key={u.email}
                    type="button"
                    onClick={() => {
                      const nextEmail = active ? '' : u.email;
                      setLogsEmail(nextEmail);
                      fetchPaginatedLogs(1, logsFeature, nextEmail, logsSource);
                    }}
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    <span>{u.email}</span>{' '}
                    <span className="font-mono text-[10px] opacity-80">({u.totalCalls} · {u.cachedCalls} cached)</span>
                  </button>
                );
              })}
            </div>
          )}

          {quotaResetMsg && <p className="text-xs font-semibold text-emerald-700">{quotaResetMsg}</p>}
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
                <th className="px-4 py-2.5 font-semibold text-right">Full I/O</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logsLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading AI logs...</td>
                </tr>
              ) : logsRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No AI calls match your current filter.
                  </td>
                </tr>
              ) : (
                logsRows.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-slate-800">{log.feature}</td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setLogsEmail(log.actorEmail);
                          fetchPaginatedLogs(1, logsFeature, log.actorEmail, logsSource);
                        }}
                        className="text-slate-700 hover:text-blue-700 hover:underline cursor-pointer"
                      >
                        {log.actorEmail}
                      </button>
                    </td>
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
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleInspectLogIo(log.id)}
                        className="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Inspect</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cached AI Knowledge Quality Manager (ai_cache Explorer — 100% Authenticity Control) */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Shared Cached AI Knowledge ({cacheTotal} stored · {cacheHitsSaved} repeat API calls saved)
              </h3>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Reusable AI responses stored permanently in MySQL. Delete any entry below to force a fresh regeneration on the next request.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <input
              type="text"
              value={cacheSearch}
              onChange={(e) => setCacheSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') fetchCacheExplorer(1, cacheSearch);
              }}
              placeholder="Search cached answers..."
              className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 w-44 focus:outline-none focus:border-blue-600"
            />
            <button
              type="button"
              onClick={() => fetchCacheExplorer(1, cacheSearch)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
            >
              Search
            </button>
            {cacheTotalPages > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={cachePage <= 1 || cacheLoading}
                  onClick={() => fetchCacheExplorer(cachePage - 1, cacheSearch)}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-[11px] text-slate-600 px-1">{cachePage}/{cacheTotalPages}</span>
                <button
                  type="button"
                  disabled={cachePage >= cacheTotalPages || cacheLoading}
                  onClick={() => fetchCacheExplorer(cachePage + 1, cacheSearch)}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="divide-y divide-slate-100">
          {cacheLoading ? (
            <div className="px-4 py-6 text-center text-xs text-slate-400">Loading cached AI entries...</div>
          ) : cacheItems.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-400">No cached AI responses found.</div>
          ) : (
            cacheItems.map((item) => (
              <div key={item.cacheKey} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-slate-50/70">
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[11px] font-bold text-slate-800">{item.feature}</span>
                    <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-mono text-[10.5px] font-bold text-emerald-700">
                      {item.hitCount} hits saved
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 truncate max-w-xs">{item.cacheKey}</span>
                  </div>
                  <p className="text-slate-600 font-mono text-[11px] line-clamp-2 break-all">{item.responsePreview}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      let parsed: unknown = item.responseFull;
                      try { parsed = JSON.parse(item.responseFull); } catch {}
                      setIoDetail({
                        id: 0,
                        feature: item.feature,
                        actorEmail: 'Shared Cache',
                        model: item.model,
                        cached: true,
                        promptSummary: item.cacheKey,
                        requestPayload: { cacheKey: item.cacheKey, hitCount: item.hitCount },
                        responsePayload: parsed,
                        createdAt: item.createdAt,
                      });
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                  >
                    View Full
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCacheItem(item.cacheKey)}
                    className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                    title="Invalidate & delete cached response"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Full Request & Response I/O Inspector Modal */}
      {(ioDetail || ioLoading) && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 truncate">
                  {ioLoading ? 'Loading AI Record...' : `AI I/O Record · ${ioDetail?.feature} · ${ioDetail?.actorEmail}`}
                </h4>
                {ioDetail && (
                  <p className="text-[11px] text-slate-500 font-mono truncate">
                    Model: {ioDetail.model} · {ioDetail.cached ? 'Served from MySQL Cache (₹0)' : 'Live Gemini Call'} · {ioDetail.createdAt}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIoDetail(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {ioLoading ? (
                <p className="text-slate-500">Fetching full payload from MySQL...</p>
              ) : ioDetail ? (
                <>
                  <div className="space-y-1.5">
                    <div className="font-bold uppercase tracking-wider text-[11px] text-slate-500">Summary / Key</div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 font-medium text-slate-800 break-words">
                      {ioDetail.promptSummary || '—'}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="font-bold uppercase tracking-wider text-[11px] text-blue-700">Input / Prompt Payload</div>
                    <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap max-h-60">
                      {ioDetail.requestPayload
                        ? JSON.stringify(ioDetail.requestPayload, null, 2)
                        : 'Recorded prior to Full I/O logging upgrade (only summary available above).'}
                    </pre>
                  </div>
                  <div className="space-y-1.5">
                    <div className="font-bold uppercase tracking-wider text-[11px] text-emerald-700">Full AI Response Payload</div>
                    <pre className="p-3 rounded-xl bg-slate-900 text-emerald-200 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap max-h-80">
                      {ioDetail.responsePayload
                        ? JSON.stringify(ioDetail.responsePayload, null, 2)
                        : 'No stored response payload for this older entry.'}
                    </pre>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
