import React, { useState, useEffect, useCallback } from 'react';
import {
    Mail,
    Send,
    Save,
    RefreshCw,
    Eye,
    Clock,
    CheckCircle2,
    AlertCircle,
    Users,
    Edit3,
    Layers,
    Inbox,
    Activity,
    Download,
    Search,
    Filter,
    ChevronLeft,
    ChevronRight,
    TrendingUp,
    XCircle,
    X,
    Sliders,
    ShieldCheck,
    Monitor,
    Smartphone,
    FileText,
    Code2
} from 'lucide-react';

interface EmailTemplate {
    id: string;
    template_name: string;
    subject: string;
    preheader?: string | null;
    heading: string;
    body_text: string;
    cta_text: string;
    cta_url: string;
    updated_at?: string;
}

interface BroadcastItem {
    id: number;
    title: string;
    subject: string;
    message_body: string;
    target_audience: string;
    recipients_count: number;
    status: string;
    scheduled_for: string | null;
    sent_at: string;
}

interface EmailLogItem {
    id: number;
    recipient_email: string;
    recipient_name: string | null;
    email_type: string;
    subject: string;
    status: 'sent' | 'failed';
    error_message: string | null;
    sent_at: string;
}

interface TelemetryStats {
    totalDispatched: number;
    totalSent: number;
    totalFailed: number;
    deliveryRate: string;
}

interface EmailAutomationSettings {
    enableWelcomeEmail: boolean;
    enableStreakReminder: boolean;
    streakInactivityDays: number;
    streakCooldownDays: number;
    senderDisplayName: string;
    replyToEmail: string;
}

interface DeliverabilityInfo {
    smtpHost: string;
    smtpPort: number;
    senderEmail: string;
    senderDomain: string;
    isBrandedDomain: boolean;
    hasFallbackSmtp: boolean;
    multipartPlainText: boolean;
    hiddenPreheader: boolean;
    darkModeSafe: boolean;
    editorialWhiteLayout: boolean;
    eligibleInactiveCount: number;
}

interface LivePreviewData {
    subject: string;
    preheader: string;
    html: string;
    text: string;
    ctaUrl: string;
}

export const EmailManager: React.FC = () => {
    const [activeTab, setActiveTab] = useState<'templates' | 'broadcast' | 'automation' | 'telemetry'>('templates');

    // Template Management State
    const [templates, setTemplates] = useState<EmailTemplate[]>([]);
    const [selectedTemplateId, setSelectedTemplateId] = useState<string>('new_exam_alert');
    const [editingTemplate, setEditingTemplate] = useState<EmailTemplate | null>(null);
    const [loadingTemplates, setLoadingTemplates] = useState<boolean>(true);
    const [savingTemplate, setSavingTemplate] = useState<boolean>(false);
    const [templateStatusMsg, setTemplateStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    // Server-Rendered Live Preview State
    const [previewData, setPreviewData] = useState<LivePreviewData | null>(null);
    const [previewMode, setPreviewMode] = useState<'html' | 'text'>('html');
    const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
    const [loadingPreview, setLoadingPreview] = useState<boolean>(false);

    // Test Email State
    const [testEmailAddress, setTestEmailAddress] = useState<string>('');
    const [sendingTest, setSendingTest] = useState<boolean>(false);
    const [testStatusMsg, setTestStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    // Broadcast Announcement State
    const [broadcasts, setBroadcasts] = useState<BroadcastItem[]>([]);
    const [loadingBroadcasts, setLoadingBroadcasts] = useState<boolean>(false);
    const [broadcastTitle, setBroadcastTitle] = useState<string>('');
    const [broadcastSubject, setBroadcastSubject] = useState<string>('');
    const [broadcastPreheader, setBroadcastPreheader] = useState<string>('');
    const [broadcastBody, setBroadcastBody] = useState<string>('');
    const [broadcastCtaText, setBroadcastCtaText] = useState<string>('Open Evalnium');
    const [broadcastCtaUrl, setBroadcastCtaUrl] = useState<string>('/dashboard');
    const [broadcastRichBlocks, setBroadcastRichBlocks] = useState<any>(null);
    const [broadcastPreview, setBroadcastPreview] = useState<LivePreviewData | null>(null);
    const [showBroadcastPreview, setShowBroadcastPreview] = useState<boolean>(false);
    const [loadingBroadcastPreview, setLoadingBroadcastPreview] = useState<boolean>(false);
    const [targetAudience, setTargetAudience] = useState<string>('all');
    const [scheduledFor, setScheduledFor] = useState<string>('');
    const [dispatchingBroadcast, setDispatchingBroadcast] = useState<boolean>(false);
    const [loadingWeeklyDigest, setLoadingWeeklyDigest] = useState<boolean>(false);
    const [broadcastStatusMsg, setBroadcastStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    // Automation & Deliverability State
    const [automationSettings, setAutomationSettings] = useState<EmailAutomationSettings>({
        enableWelcomeEmail: true,
        enableStreakReminder: false,
        streakInactivityDays: 7,
        streakCooldownDays: 14,
        senderDisplayName: 'Evalnium',
        replyToEmail: '',
    });
    const [deliverability, setDeliverability] = useState<DeliverabilityInfo | null>(null);
    const [loadingSettings, setLoadingSettings] = useState<boolean>(false);
    const [savingSettings, setSavingSettings] = useState<boolean>(false);
    const [runningStreakBatch, setRunningStreakBatch] = useState<boolean>(false);
    const [streakDryRunList, setStreakDryRunList] = useState<Array<{ name: string; email: string; lastAttemptAt: string | null; activeMistakes: number }> | null>(null);
    const [settingsMsg, setSettingsMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    // Telemetry & Logs State
    const [telemetryLogs, setTelemetryLogs] = useState<EmailLogItem[]>([]);
    const [telemetryStats, setTelemetryStats] = useState<TelemetryStats>({
        totalDispatched: 0,
        totalSent: 0,
        totalFailed: 0,
        deliveryRate: '100.0'
    });
    const [loadingLogs, setLoadingLogs] = useState<boolean>(false);
    const [logStatusFilter, setLogStatusFilter] = useState<string>('all');
    const [logTypeFilter, setLogTypeFilter] = useState<string>('all');
    const [logSearchQuery, setLogSearchQuery] = useState<string>('');
    const [logPage, setLogPage] = useState<number>(1);
    const [logLimit, setLogLimit] = useState<number>(10);
    const [totalMatchingLogs, setTotalMatchingLogs] = useState<number>(0);
    const [totalLogPages, setTotalLogPages] = useState<number>(1);
    const [exportingCsv, setExportingCsv] = useState<boolean>(false);

    const getApiBaseUrl = () => {
        if (typeof window !== 'undefined') {
            return '/api';
        }
        return 'http://localhost:5050/api';
    };

    const getPublicOrigin = () => {
        if (typeof window !== 'undefined' && window.location.origin && !window.location.origin.includes('localhost')) {
            return window.location.origin;
        }
        return 'https://evalnium.com';
    };

    // 1. Fetch live email templates from MySQL
    const fetchTemplates = useCallback(async () => {
        setLoadingTemplates(true);
        try {
            const res = await fetch(`${getApiBaseUrl()}/admin/email/templates`, {
                credentials: 'include'
            });
            const data = await res.json();
            if (data.success && data.templates) {
                setTemplates(data.templates);
                setEditingTemplate((prev) => {
                    const targetId = prev?.id || selectedTemplateId;
                    const current = data.templates.find((t: EmailTemplate) => t.id === targetId) || data.templates[0];
                    if (current) {
                        setSelectedTemplateId(current.id);
                        return { ...current, preheader: current.preheader || '' };
                    }
                    return null;
                });
            }
        } catch (err) {
            console.error('Failed to load email templates:', err);
            setTemplateStatusMsg({ type: 'error', text: 'Could not connect to backend server.' });
        } finally {
            setLoadingTemplates(false);
        }
    }, [selectedTemplateId]);

    // 2. Fetch past broadcast records
    const fetchBroadcasts = async () => {
        setLoadingBroadcasts(true);
        try {
            const res = await fetch(`${getApiBaseUrl()}/admin/email/broadcasts`, {
                credentials: 'include'
            });
            const data = await res.json();
            if (data.success && data.broadcasts) {
                setBroadcasts(data.broadcasts);
            }
        } catch (err) {
            console.error('Failed to load broadcast history:', err);
        } finally {
            setLoadingBroadcasts(false);
        }
    };

    // 3. Fetch automation & deliverability diagnostics
    const fetchEmailSettings = async () => {
        setLoadingSettings(true);
        try {
            const res = await fetch(`${getApiBaseUrl()}/admin/email/settings`, { credentials: 'include' });
            const data = await res.json();
            if (data.success) {
                if (data.settings) setAutomationSettings(data.settings);
                if (data.deliverability) setDeliverability(data.deliverability);
            }
        } catch (err) {
            console.error('Failed to load email automation settings:', err);
        } finally {
            setLoadingSettings(false);
        }
    };

    // 4. Fetch real-time email telemetry logs
    const fetchTelemetryLogs = async (page = logPage, limit = logLimit) => {
        if (telemetryLogs.length === 0) setLoadingLogs(true);
        try {
            const params = new URLSearchParams({
                page: String(page),
                limit: String(limit),
                status: logStatusFilter,
                type: logTypeFilter,
                search: logSearchQuery.trim()
            });
            const res = await fetch(`${getApiBaseUrl()}/admin/email/logs?${params.toString()}`, {
                credentials: 'include'
            });
            const data = await res.json();
            if (data.success) {
                setTelemetryLogs(data.logs || []);
                if (data.stats) setTelemetryStats(data.stats);
                if (data.pagination) {
                    setTotalMatchingLogs(data.pagination.totalMatching || 0);
                    setTotalLogPages(data.pagination.totalPages || 1);
                }
            }
        } catch (err) {
            console.error('Failed to fetch email logs:', err);
        } finally {
            setLoadingLogs(false);
        }
    };

    // 5. Export Telemetry to CSV
    const exportLogsToCsv = async () => {
        setExportingCsv(true);
        try {
            const params = new URLSearchParams({
                exportAll: 'true',
                status: logStatusFilter,
                type: logTypeFilter,
                search: logSearchQuery.trim()
            });
            const res = await fetch(`${getApiBaseUrl()}/admin/email/logs?${params.toString()}`, {
                credentials: 'include'
            });
            const data = await res.json();
            if (data.success && data.logs) {
                const headers = ['ID', 'Recipient Email', 'Recipient Name', 'Email Category', 'Subject', 'Status', 'Error Details', 'Timestamp'];
                const csvRows = [headers.join(',')];
                for (const row of data.logs) {
                    const values = [
                        row.id,
                        `"${(row.recipient_email || '').replace(/"/g, '""')}"`,
                        `"${(row.recipient_name || '').replace(/"/g, '""')}"`,
                        `"${(row.email_type || '').replace(/"/g, '""')}"`,
                        `"${(row.subject || '').replace(/"/g, '""')}"`,
                        row.status,
                        `"${(row.error_message || '').replace(/"/g, '""')}"`,
                        `"${new Date(row.sent_at).toLocaleString()}"`
                    ];
                    csvRows.push(values.join(','));
                }
                const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.setAttribute('href', url);
                link.setAttribute('download', `evalnium_email_telemetry_report_${new Date().toISOString().slice(0, 10)}.csv`);
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            }
        } catch (err) {
            console.error('CSV export failed:', err);
        } finally {
            setExportingCsv(false);
        }
    };

    useEffect(() => {
        fetchTemplates();
        fetchBroadcasts();
        fetchEmailSettings();
    }, []);

    useEffect(() => {
        if (activeTab === 'telemetry') {
            fetchTelemetryLogs(logPage, logLimit);
        } else if (activeTab === 'automation') {
            fetchEmailSettings();
        }
    }, [activeTab, logPage, logLimit, logStatusFilter, logTypeFilter]);

    // Debounced live server-rendered preview for the currently edited template
    useEffect(() => {
        if (!editingTemplate || activeTab !== 'templates') return;
        const timer = setTimeout(async () => {
            setLoadingPreview(true);
            try {
                const res = await fetch(`${getApiBaseUrl()}/admin/email/preview-html`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({
                        templateId: editingTemplate.id,
                        subject: editingTemplate.subject,
                        preheader: editingTemplate.preheader || '',
                        heading: editingTemplate.heading,
                        body_text: editingTemplate.body_text,
                        cta_text: editingTemplate.cta_text || '',
                        cta_url: editingTemplate.cta_url || '',
                    })
                });
                const data = await res.json();
                if (data.success) {
                    setPreviewData({
                        subject: data.subject,
                        preheader: data.preheader,
                        html: data.html,
                        text: data.text,
                        ctaUrl: data.ctaUrl,
                    });
                }
            } catch {
                // Silent preview retry on next edit
            } finally {
                setLoadingPreview(false);
            }
        }, 260);
        return () => clearTimeout(timer);
    }, [editingTemplate, activeTab]);

    const handleSelectTemplate = (tpl: EmailTemplate) => {
        setSelectedTemplateId(tpl.id);
        setEditingTemplate({ ...tpl, preheader: tpl.preheader || '' });
        setTemplateStatusMsg(null);
        setTestStatusMsg(null);
    };

    const handleSaveTemplate = async () => {
        if (!editingTemplate) return;
        setSavingTemplate(true);
        setTemplateStatusMsg(null);

        try {
            const res = await fetch(`${getApiBaseUrl()}/admin/email/templates/${editingTemplate.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify(editingTemplate)
            });
            const data = await res.json();

            if (data.success) {
                setTemplateStatusMsg({ type: 'success', text: 'Template changes saved to database.' });
                fetchTemplates();
            } else {
                setTemplateStatusMsg({ type: 'error', text: data.error || 'Failed to save template.' });
            }
        } catch (err: any) {
            setTemplateStatusMsg({ type: 'error', text: err.message || 'Network error saving template.' });
        } finally {
            setSavingTemplate(false);
        }
    };

    const handleSendTestEmail = async () => {
        if (!testEmailAddress.trim() || !editingTemplate) {
            setTestStatusMsg({ type: 'error', text: 'Please enter a valid recipient email address.' });
            return;
        }

        setSendingTest(true);
        setTestStatusMsg(null);

        try {
            const res = await fetch(`${getApiBaseUrl()}/admin/email/test`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    templateId: editingTemplate.id,
                    toEmail: testEmailAddress.trim()
                })
            });
            const data = await res.json();

            if (data.success) {
                setTestStatusMsg({ type: 'success', text: `Live test email delivered to ${testEmailAddress}.` });
            } else {
                setTestStatusMsg({ type: 'error', text: data.error || 'Failed to dispatch test email.' });
            }
        } catch (err: any) {
            setTestStatusMsg({ type: 'error', text: err.message || 'SMTP Connection Error' });
        } finally {
            setSendingTest(false);
        }
    };

    const handleAutoFillWeeklyDigest = async () => {
        setLoadingWeeklyDigest(true);
        setBroadcastStatusMsg(null);
        try {
            const res = await fetch(`${getApiBaseUrl()}/admin/email/weekly-digest-draft`, { credentials: 'include' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not generate weekly digest.');
            setBroadcastTitle(data.title || '');
            setBroadcastSubject(data.subject || '');
            setBroadcastPreheader(data.preheader || '');
            setBroadcastBody(data.body || '');
            setBroadcastCtaText(data.cta_text || 'Explore 200+ Open Topic MCQs');
            setBroadcastCtaUrl(data.cta_url || '/topics');
            setBroadcastRichBlocks(data.richBlocks || null);
            setBroadcastStatusMsg({
                type: 'success',
                text: `Structured Weekly Digest loaded (${data.jobsCount} active LIS vacancies + ${data.quizzesCount} mock tests + QOTD cards). Click Preview Email to inspect before sending.`
            });
        } catch (err: any) {
            setBroadcastStatusMsg({ type: 'error', text: err.message || 'Failed to build weekly digest.' });
        } finally {
            setLoadingWeeklyDigest(false);
        }
    };

    const handlePreviewBroadcast = async () => {
        if (!broadcastTitle.trim() || !broadcastBody.trim()) {
            setBroadcastStatusMsg({ type: 'error', text: 'Enter Title and Message Content to preview.' });
            return;
        }
        setLoadingBroadcastPreview(true);
        setShowBroadcastPreview(true);
        try {
            const isWeekly = broadcastRichBlocks?.type === 'weekly_digest';
            const res = await fetch(`${getApiBaseUrl()}/admin/email/preview-html`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    templateId: 'candidate_notice',
                    subject: broadcastSubject || broadcastTitle,
                    preheader: broadcastPreheader,
                    heading: broadcastTitle,
                    body_text: isWeekly ? broadcastBody : `Hello {{candidate_name}},\n\n${broadcastBody}`,
                    cta_text: broadcastCtaText,
                    cta_url: broadcastCtaUrl,
                    richBlocks: broadcastRichBlocks,
                })
            });
            const data = await res.json();
            if (data.success) {
                setBroadcastPreview({
                    subject: data.subject,
                    preheader: data.preheader,
                    html: data.html,
                    text: data.text,
                    ctaUrl: data.ctaUrl,
                });
            }
        } catch (err: any) {
            setBroadcastStatusMsg({ type: 'error', text: err.message || 'Could not render broadcast preview.' });
        } finally {
            setLoadingBroadcastPreview(false);
        }
    };

    const handleSendBroadcast = async () => {
        if (!broadcastTitle.trim() || !broadcastSubject.trim() || !broadcastBody.trim()) {
            setBroadcastStatusMsg({ type: 'error', text: 'Title, Subject, and Message Body are required.' });
            return;
        }

        setDispatchingBroadcast(true);
        setBroadcastStatusMsg(null);

        try {
            const res = await fetch(`${getApiBaseUrl()}/admin/email/broadcast`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    title: broadcastTitle,
                    subject: broadcastSubject,
                    preheader: broadcastPreheader,
                    message_body: broadcastBody,
                    target_audience: targetAudience,
                    scheduled_for: scheduledFor || null,
                    rich_blocks: broadcastRichBlocks,
                    cta_text: broadcastCtaText,
                    cta_url: broadcastCtaUrl,
                })
            });
            const data = await res.json();

            if (data.success) {
                setBroadcastStatusMsg({ type: 'success', text: data.message });
                setBroadcastTitle('');
                setBroadcastSubject('');
                setBroadcastPreheader('');
                setBroadcastBody('');
                setBroadcastRichBlocks(null);
                setShowBroadcastPreview(false);
                setScheduledFor('');
                fetchBroadcasts();
            } else {
                setBroadcastStatusMsg({ type: 'error', text: data.error || 'Failed to dispatch broadcast.' });
            }
        } catch (err: any) {
            setBroadcastStatusMsg({ type: 'error', text: err.message || 'Network error dispatching broadcast.' });
        } finally {
            setDispatchingBroadcast(false);
        }
    };

    const handleSaveAutomationSettings = async () => {
        setSavingSettings(true);
        setSettingsMsg(null);
        try {
            const res = await fetch(`${getApiBaseUrl()}/admin/email/settings`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify(automationSettings)
            });
            const data = await res.json();
            if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save automation settings.');
            setAutomationSettings(data.settings);
            setSettingsMsg({ type: 'success', text: 'Email automation settings saved.' });
            fetchEmailSettings();
        } catch (err: any) {
            setSettingsMsg({ type: 'error', text: err.message || 'Could not save settings.' });
        } finally {
            setSavingSettings(false);
        }
    };

    const handleRunStreakReminder = async (dryRun: boolean) => {
        setRunningStreakBatch(true);
        setSettingsMsg(null);
        try {
            const res = await fetch(`${getApiBaseUrl()}/admin/email/streak-reminder/run`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ dryRun, maxBatch: 40 })
            });
            const data = await res.json();
            if (!res.ok || !data.success) throw new Error(data.error || 'Failed to run streak reminder check.');
            if (dryRun) {
                setStreakDryRunList(data.sampleRecipients || []);
                setSettingsMsg({
                    type: 'success',
                    text: `${data.eligibleCount} inactive candidate(s) eligible under current ${automationSettings.streakInactivityDays}-day inactivity & ${automationSettings.streakCooldownDays}-day cooldown rules.`
                });
            } else {
                setStreakDryRunList(null);
                setSettingsMsg({ type: 'success', text: data.message });
                fetchEmailSettings();
            }
        } catch (err: any) {
            setSettingsMsg({ type: 'error', text: err.message || 'Error running streak check.' });
        } finally {
            setRunningStreakBatch(false);
        }
    };

    return (
        <div className="space-y-5">
            {/* Top Header & Navigation Banner */}
            <div className="bg-white border border-slate-200 p-5 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <div className="flex items-center gap-1.5 text-blue-700 text-xs font-bold uppercase tracking-wider mb-1">
                        <Mail className="w-3.5 h-3.5" />
                        <span>Evalnium Editorial Mail Engine v2</span>
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                        Email &amp; Notification Hub
                    </h2>
                    <p className="text-slate-500 text-xs mt-0.5">
                        Substack/GitHub-grade dark-mode-safe HTML + automatic plain-text fallback, structured Weekly LIS Digests, and lifecycle automation.
                    </p>
                </div>

                {/* Studio Sub-Tabs */}
                <div className="flex flex-wrap items-center bg-slate-100 p-1 rounded-xl border border-slate-200 gap-0.5">
                    <button
                        onClick={() => setActiveTab('templates')}
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${activeTab === 'templates'
                            ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                            }`}
                    >
                        <Edit3 className="w-3.5 h-3.5" />
                        Templates ({templates.length})
                    </button>
                    <button
                        onClick={() => setActiveTab('broadcast')}
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${activeTab === 'broadcast'
                            ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                            }`}
                    >
                        <Send className="w-3.5 h-3.5 shrink-0" />
                        <span>Broadcast</span>
                    </button>
                    <button
                        onClick={() => setActiveTab('automation')}
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${activeTab === 'automation'
                            ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                            }`}
                    >
                        <Sliders className="w-3.5 h-3.5 shrink-0" />
                        <span>Automation</span>
                    </button>
                    <button
                        onClick={() => setActiveTab('telemetry')}
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${activeTab === 'telemetry'
                            ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                            }`}
                    >
                        <Activity className="w-3.5 h-3.5 shrink-0" />
                        <span>Logs</span>
                    </button>
                </div>
            </div>

            {/* TAB 1: TEMPLATE STUDIO */}
            {activeTab === 'templates' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Left Column: Template Selector List */}
                    <div className="lg:col-span-4 space-y-3">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider px-1">
                            <span>System &amp; Lifecycle Templates</span>
                            <button
                                onClick={fetchTemplates}
                                className="text-blue-700 hover:text-blue-800 flex items-center gap-1 font-semibold normal-case cursor-pointer"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${loadingTemplates ? 'animate-spin' : ''}`} />
                                Refresh
                            </button>
                        </div>

                        {loadingTemplates ? (
                            <div className="p-8 text-center text-slate-400 bg-white rounded-xl border border-slate-200">
                                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-blue-700" />
                                Loading templates...
                            </div>
                        ) : (
                            templates.map((tpl) => (
                                <div
                                    key={tpl.id}
                                    onClick={() => handleSelectTemplate(tpl)}
                                    className={`p-3.5 rounded-xl cursor-pointer border transition-all ${selectedTemplateId === tpl.id
                                        ? 'bg-blue-50/80 border-blue-600 ring-1 ring-blue-500/20'
                                        : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                                        }`}
                                >
                                    <div className="flex items-center justify-between gap-2 mb-1">
                                        <span className="font-bold text-slate-900 text-sm truncate">{tpl.template_name}</span>
                                        <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                                            {tpl.id}
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-500 truncate">{tpl.subject}</p>
                                </div>
                            ))
                        )}

                        {/* Quick Variable Cheatsheet Card */}
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-600 space-y-2">
                            <span className="font-bold text-slate-900 flex items-center gap-1.5">
                                <Layers className="w-3.5 h-3.5 text-blue-700" />
                                Supported Placeholders
                            </span>
                            <div className="space-y-1 font-mono text-[11px] text-slate-700">
                                <div><code className="bg-blue-100/70 text-blue-800 px-1 rounded">{"{{candidate_name}}"}</code> — Candidate Name</div>
                                <div><code className="bg-blue-100/70 text-blue-800 px-1 rounded">{"{{quiz_title}}"}</code> — Assessment Title</div>
                                <div><code className="bg-blue-100/70 text-blue-800 px-1 rounded">{"{{quiz_id}}"}</code> — Quiz Slug / ID</div>
                                <div><code className="bg-blue-100/70 text-blue-800 px-1 rounded">{"{{score}}"}</code> / <code className="bg-blue-100/70 text-blue-800 px-1 rounded">{"{{max_score}}"}</code> — Marks</div>
                                <div><code className="bg-blue-100/70 text-blue-800 px-1 rounded">{"{{percentage}}"}</code> / <code className="bg-blue-100/70 text-blue-800 px-1 rounded">{"{{result_status}}"}</code></div>
                                <div><code className="bg-blue-100/70 text-blue-800 px-1 rounded">{"{{question_count}}"}</code> / <code className="bg-blue-100/70 text-blue-800 px-1 rounded">{"{{duration_minutes}}"}</code></div>
                                <div><code className="bg-blue-100/70 text-blue-800 px-1 rounded">{"{{otp}}"}</code> — 6-Digit Auth Code</div>
                                <div><code className="bg-blue-100/70 text-blue-800 px-1 rounded">{"{{active_mistakes}}"}</code> — Mistake Count</div>
                            </div>
                        </div>
                    </div>

                    {/* Right Column: Template Editor & Real Server-Rendered Preview */}
                    <div className="lg:col-span-8 space-y-5">
                        {editingTemplate ? (
                            <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
                                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                                    <div>
                                        <h3 className="text-base font-bold text-slate-900">Editing: {editingTemplate.template_name}</h3>
                                        <p className="text-xs text-slate-500">Clean editorial HTML + automatic multipart text/plain fallback.</p>
                                    </div>
                                    <button
                                        onClick={handleSaveTemplate}
                                        disabled={savingTemplate}
                                        className="flex items-center gap-2 bg-blue-700 hover:bg-blue-800 text-white px-4 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                                    >
                                        <Save className="w-3.5 h-3.5" />
                                        {savingTemplate ? 'Saving...' : 'Save Template'}
                                    </button>
                                </div>

                                {templateStatusMsg && (
                                    <div className={`p-3 rounded-lg text-xs font-semibold flex items-center gap-2 ${templateStatusMsg.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                                        }`}>
                                        {templateStatusMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                                        {templateStatusMsg.text}
                                    </div>
                                )}

                                {/* Form Inputs */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                            Email Subject Line
                                        </label>
                                        <input
                                            type="text"
                                            value={editingTemplate.subject}
                                            onChange={(e) => setEditingTemplate({ ...editingTemplate, subject: e.target.value })}
                                            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                            Editorial Heading
                                        </label>
                                        <input
                                            type="text"
                                            value={editingTemplate.heading}
                                            onChange={(e) => setEditingTemplate({ ...editingTemplate, heading: e.target.value })}
                                            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                        Hidden Inbox Preheader (Gmail / Mobile Preview Snippet)
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="Short 1-line summary shown next to subject in Gmail inbox..."
                                        value={editingTemplate.preheader || ''}
                                        onChange={(e) => setEditingTemplate({ ...editingTemplate, preheader: e.target.value })}
                                        className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                        Email Body Content (**bold** and blank lines supported)
                                    </label>
                                    <textarea
                                        rows={6}
                                        value={editingTemplate.body_text}
                                        onChange={(e) => setEditingTemplate({ ...editingTemplate, body_text: e.target.value })}
                                        className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 leading-relaxed"
                                    />
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                            Action Button Text (Leave blank for no button)
                                        </label>
                                        <input
                                            type="text"
                                            placeholder="e.g. Start Mock Test (or leave empty for OTP)"
                                            value={editingTemplate.cta_text || ''}
                                            onChange={(e) => setEditingTemplate({ ...editingTemplate, cta_text: e.target.value })}
                                            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                        />
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between mb-1 gap-2">
                                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                                                Action Button Link (URL)
                                            </label>
                                            {editingTemplate.cta_text && (
                                                <span className="text-[11px] font-mono text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200 truncate max-w-[220px]">
                                                    {editingTemplate.cta_url?.startsWith('http')
                                                        ? editingTemplate.cta_url
                                                        : `${getPublicOrigin()}${editingTemplate.cta_url?.startsWith('/') ? '' : '/'}${editingTemplate.cta_url || ''}`}
                                                </span>
                                            )}
                                        </div>
                                        <input
                                            type="text"
                                            placeholder="/exam/{{quiz_id}}"
                                            value={editingTemplate.cta_url || ''}
                                            onChange={(e) => setEditingTemplate({ ...editingTemplate, cta_url: e.target.value })}
                                            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 font-mono"
                                        />
                                    </div>
                                </div>

                                {/* Real-time Server-Rendered Email Preview Pane */}
                                <div className="pt-4 border-t border-slate-100 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                                            <Eye className="w-4 h-4 text-blue-700" />
                                            Exact Inbox Preview {loadingPreview && <RefreshCw className="w-3 h-3 animate-spin text-slate-400" />}
                                        </span>
                                        <div className="flex items-center gap-2">
                                            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                                                <button
                                                    type="button"
                                                    onClick={() => setPreviewMode('html')}
                                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${previewMode === 'html' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}
                                                >
                                                    <Code2 className="w-3 h-3" /> HTML
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setPreviewMode('text')}
                                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${previewMode === 'text' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}
                                                >
                                                    <FileText className="w-3 h-3" /> Plain Text
                                                </button>
                                            </div>
                                            {previewMode === 'html' && (
                                                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => setPreviewViewport('desktop')}
                                                        className={`p-1.5 rounded cursor-pointer ${previewViewport === 'desktop' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-500'}`}
                                                        title="Desktop Inbox View"
                                                    >
                                                        <Monitor className="w-3.5 h-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setPreviewViewport('mobile')}
                                                        className={`p-1.5 rounded cursor-pointer ${previewViewport === 'mobile' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-500'}`}
                                                        title="Mobile (375px) View"
                                                    >
                                                        <Smartphone className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Simulated Gmail Inbox List Row */}
                                    {previewData && (
                                        <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 flex items-center gap-2 text-xs overflow-hidden">
                                            <span className="font-bold text-slate-900 shrink-0">{automationSettings.senderDisplayName || 'Evalnium'}</span>
                                            <span className="text-slate-300">|</span>
                                            <span className="font-semibold text-slate-900 truncate">{previewData.subject}</span>
                                            <span className="text-slate-400 truncate hidden sm:inline">— {previewData.preheader}</span>
                                        </div>
                                    )}

                                    {/* Actual Iframe / Plain Text Render */}
                                    <div className="bg-slate-100 p-3 sm:p-4 rounded-xl border border-slate-200 flex justify-center">
                                        {previewMode === 'html' ? (
                                            <iframe
                                                title="Editorial Email Live Preview"
                                                sandbox="allow-same-origin"
                                                srcDoc={previewData?.html || '<p style="font-family:sans-serif;padding:24px;color:#64748b;">Rendering preview...</p>'}
                                                style={{
                                                    width: previewViewport === 'mobile' ? '375px' : '100%',
                                                    height: '520px',
                                                    border: '1px solid #cbd5e1',
                                                    borderRadius: '8px',
                                                    background: '#f8fafc',
                                                }}
                                            />
                                        ) : (
                                            <pre className="w-full max-h-[460px] overflow-auto bg-white border border-slate-200 rounded-lg p-4 text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed">
                                                {previewData?.text || 'Rendering plain-text fallback...'}
                                            </pre>
                                        )}
                                    </div>
                                </div>

                                {/* Test Dispatch Bar */}
                                <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center gap-3">
                                    <div className="flex-1 w-full">
                                        <input
                                            type="email"
                                            placeholder="Enter email to send live test (e.g. you@gmail.com)"
                                            value={testEmailAddress}
                                            onChange={(e) => setTestEmailAddress(e.target.value)}
                                            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                        />
                                    </div>
                                    <button
                                        onClick={handleSendTestEmail}
                                        disabled={sendingTest}
                                        className="w-full sm:w-auto flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                                    >
                                        <Send className="w-3.5 h-3.5" />
                                        {sendingTest ? 'Sending...' : 'Send Live Test Email'}
                                    </button>
                                </div>
                                {testStatusMsg && (
                                    <p className={`text-xs font-semibold ${testStatusMsg.type === 'success' ? 'text-emerald-700' : 'text-rose-600'}`}>
                                        {testStatusMsg.text}
                                    </p>
                                )}
                            </div>
                        ) : null}
                    </div>
                </div>
            )}

            {/* TAB 2: BROADCAST ANNOUNCEMENTS */}
            {activeTab === 'broadcast' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Left Column: Compose Broadcast */}
                    <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
                        <div className="border-b border-slate-100 pb-3 flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                    <Send className="w-4 h-4 text-blue-700" />
                                    Compose Broadcast or Weekly Digest
                                </h3>
                                <p className="text-xs text-slate-500">Custom subject, preheader, and heading are preserved verbatim in every recipient inbox.</p>
                            </div>
                            <button
                                type="button"
                                onClick={handleAutoFillWeeklyDigest}
                                disabled={loadingWeeklyDigest}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${loadingWeeklyDigest ? 'animate-spin' : ''}`} />
                                <span>{loadingWeeklyDigest ? 'Building Digest...' : 'Auto-Fill Weekly LIS Digest'}</span>
                            </button>
                        </div>

                        {broadcastStatusMsg && (
                            <div className={`p-3 rounded-lg text-xs font-semibold flex items-center gap-2 ${broadcastStatusMsg.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                                }`}>
                                {broadcastStatusMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                                {broadcastStatusMsg.text}
                            </div>
                        )}

                        {broadcastRichBlocks?.type === 'weekly_digest' && (
                            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-800">
                                <span className="font-semibold">
                                    Structured Card Layout Active: {broadcastRichBlocks.jobs?.length || 0} LIS Jobs · {broadcastRichBlocks.quizzes?.length || 0} Mock Tests{broadcastRichBlocks.qotd ? ' · QOTD Spotlight' : ''}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setBroadcastRichBlocks(null)}
                                    className="text-blue-700 hover:underline font-semibold cursor-pointer"
                                >
                                    Detach Cards
                                </button>
                            </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Editorial Heading / Title
                                </label>
                                <input
                                    type="text"
                                    placeholder="e.g. UGC NET LIS Phase 1 Schedule Released"
                                    value={broadcastTitle}
                                    onChange={(e) => setBroadcastTitle(e.target.value)}
                                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Outgoing Email Subject
                                </label>
                                <input
                                    type="text"
                                    placeholder="e.g. New LIS Mock Schedule & 6 Active Vacancies"
                                    value={broadcastSubject}
                                    onChange={(e) => setBroadcastSubject(e.target.value)}
                                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                Hidden Inbox Preheader (Optional)
                            </label>
                            <input
                                type="text"
                                placeholder="Short preview snippet displayed next to subject line in Gmail"
                                value={broadcastPreheader}
                                onChange={(e) => setBroadcastPreheader(e.target.value)}
                                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Target Audience
                                </label>
                                <select
                                    value={targetAudience}
                                    onChange={(e) => setTargetAudience(e.target.value)}
                                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                >
                                    <option value="all">All Registered Candidates (Verified Directory)</option>
                                    <option value="inactive_7d">Inactive Candidates ({automationSettings.streakInactivityDays}+ days since last test)</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Schedule Send (Optional, IST)
                                </label>
                                <input
                                    type="datetime-local"
                                    value={scheduledFor}
                                    onChange={(e) => setScheduledFor(e.target.value)}
                                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                Message Content (**bold** and URLs auto-formatted)
                            </label>
                            <textarea
                                rows={5}
                                placeholder="Write a crisp, scannable update for LIS candidates..."
                                value={broadcastBody}
                                onChange={(e) => setBroadcastBody(e.target.value)}
                                className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 leading-relaxed"
                            />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    CTA Button Label (Optional)
                                </label>
                                <input
                                    type="text"
                                    value={broadcastCtaText}
                                    onChange={(e) => setBroadcastCtaText(e.target.value)}
                                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    CTA Button Link
                                </label>
                                <input
                                    type="text"
                                    value={broadcastCtaUrl}
                                    onChange={(e) => setBroadcastCtaUrl(e.target.value)}
                                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                            <button
                                type="button"
                                onClick={handlePreviewBroadcast}
                                disabled={loadingBroadcastPreview}
                                className="flex items-center justify-center gap-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 px-4 py-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                            >
                                <Eye className="w-4 h-4 text-blue-700" />
                                {loadingBroadcastPreview ? 'Rendering...' : 'Preview Email'}
                            </button>
                            <button
                                onClick={handleSendBroadcast}
                                disabled={dispatchingBroadcast}
                                className="flex-1 flex items-center justify-center gap-2 bg-blue-700 hover:bg-blue-800 text-white py-2.5 px-4 rounded-lg text-sm font-bold transition-colors disabled:opacity-50 cursor-pointer"
                            >
                                <Send className="w-4 h-4" />
                                {dispatchingBroadcast ? 'Dispatching in Background...' : scheduledFor ? 'Schedule Broadcast' : 'Send Broadcast Now'}
                            </button>
                        </div>

                        {showBroadcastPreview && broadcastPreview && (
                            <div className="pt-3 border-t border-slate-200 space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-slate-700 uppercase">Broadcast HTML Preview</span>
                                    <button
                                        type="button"
                                        onClick={() => setShowBroadcastPreview(false)}
                                        className="text-xs text-slate-500 hover:text-slate-900 font-semibold cursor-pointer"
                                    >
                                        Close Preview
                                    </button>
                                </div>
                                <iframe
                                    title="Broadcast Preview"
                                    sandbox="allow-same-origin"
                                    srcDoc={broadcastPreview.html}
                                    style={{ width: '100%', height: '540px', border: '1px solid #cbd5e1', borderRadius: '8px', background: '#f8fafc' }}
                                />
                            </div>
                        )}
                    </div>

                    {/* Right Column: Broadcast History */}
                    <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div>
                                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                    <Clock className="w-4 h-4 text-blue-700" />
                                    Broadcast Transmission Log
                                </h3>
                                <p className="text-xs text-slate-500">Audit trail of past and scheduled candidate broadcasts.</p>
                            </div>
                            <button
                                onClick={fetchBroadcasts}
                                className="text-blue-700 hover:text-blue-800 p-1.5 rounded-lg hover:bg-blue-50 cursor-pointer"
                            >
                                <RefreshCw className={`w-4 h-4 ${loadingBroadcasts ? 'animate-spin' : ''}`} />
                            </button>
                        </div>

                        {loadingBroadcasts ? (
                            <div className="p-8 text-center text-slate-400">
                                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-blue-700" />
                                Loading history...
                            </div>
                        ) : broadcasts.length === 0 ? (
                            <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                                <Inbox className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                                No broadcast emails sent yet.
                            </div>
                        ) : (
                            <div className="space-y-3 overflow-y-auto max-h-[540px] pr-1">
                                {broadcasts.map((b) => (
                                    <div key={b.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-bold text-slate-900 text-sm">{b.title}</span>
                                            <span className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${b.status === 'sent' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                                                }`}>
                                                {b.status}
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-600 font-medium">{b.subject}</p>
                                        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200/60">
                                            <span className="flex items-center gap-1">
                                                <Users className="w-3.5 h-3.5" />
                                                {b.recipients_count} Recipients
                                            </span>
                                            <span>{new Date(b.sent_at).toLocaleString()}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* TAB 3: AUTOMATION & DELIVERABILITY */}
            {activeTab === 'automation' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Left: Lifecycle Automation Controls */}
                    <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">Lifecycle Email Automation</h3>
                                <p className="text-xs text-slate-500">Full admin control over automated Welcome &amp; Study Consistency emails.</p>
                            </div>
                            <button
                                onClick={handleSaveAutomationSettings}
                                disabled={savingSettings || loadingSettings}
                                className="flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white px-4 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                            >
                                <Save className="w-3.5 h-3.5" />
                                {savingSettings ? 'Saving...' : 'Save Controls'}
                            </button>
                        </div>

                        {settingsMsg && (
                            <div className={`p-3 rounded-lg text-xs font-semibold flex items-center gap-2 ${settingsMsg.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                                }`}>
                                {settingsMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                                {settingsMsg.text}
                            </div>
                        )}

                        {/* Toggle 1: Welcome Email */}
                        <label className="flex items-start justify-between gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/50 cursor-pointer">
                            <div>
                                <div className="text-sm font-bold text-slate-900">Welcome &amp; Quick-Start Email (On Signup)</div>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Automatically sends the 3-step LIS Quick-Start guide (Mock Tests, Dashboard, LIS Jobs) when a new candidate registers via Email or Google Sign-In.
                                </p>
                            </div>
                            <input
                                type="checkbox"
                                checked={automationSettings.enableWelcomeEmail}
                                onChange={(e) => setAutomationSettings({ ...automationSettings, enableWelcomeEmail: e.target.checked })}
                                className="mt-1 h-4 w-4 accent-blue-700 cursor-pointer shrink-0"
                            />
                        </label>

                        {/* Toggle 2: 7-Day Inactivity / Streak Reminder */}
                        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-4">
                            <label className="flex items-start justify-between gap-4 cursor-pointer">
                                <div>
                                    <div className="text-sm font-bold text-slate-900">Automatic Study Consistency Reminder</div>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Gently nudges inactive candidates back to QOTD &amp; Mistake Notebook. Strict cooldown guarantees zero spam.
                                    </p>
                                </div>
                                <input
                                    type="checkbox"
                                    checked={automationSettings.enableStreakReminder}
                                    onChange={(e) => setAutomationSettings({ ...automationSettings, enableStreakReminder: e.target.checked })}
                                    className="mt-1 h-4 w-4 accent-blue-700 cursor-pointer shrink-0"
                                />
                            </label>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Inactivity Threshold (Days)</label>
                                    <input
                                        type="number"
                                        min={2}
                                        max={60}
                                        value={automationSettings.streakInactivityDays}
                                        onChange={(e) => setAutomationSettings({ ...automationSettings, streakInactivityDays: Math.max(2, Number(e.target.value) || 7) })}
                                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-semibold text-slate-900"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Per-User Cooldown (Days)</label>
                                    <input
                                        type="number"
                                        min={3}
                                        max={90}
                                        value={automationSettings.streakCooldownDays}
                                        onChange={(e) => setAutomationSettings({ ...automationSettings, streakCooldownDays: Math.max(3, Number(e.target.value) || 14) })}
                                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-semibold text-slate-900"
                                    />
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                                <span className="text-xs font-semibold text-slate-600">
                                    Currently eligible: <strong className="text-slate-900">{deliverability?.eligibleInactiveCount ?? 0}</strong> inactive candidate(s)
                                </span>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => handleRunStreakReminder(true)}
                                        disabled={runningStreakBatch}
                                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
                                    >
                                        Preview Eligible
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleRunStreakReminder(false)}
                                        disabled={runningStreakBatch || (deliverability?.eligibleInactiveCount ?? 0) === 0}
                                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                                    >
                                        {runningStreakBatch ? 'Running...' : 'Send Check-In Batch Now'}
                                    </button>
                                </div>
                            </div>

                            {streakDryRunList && streakDryRunList.length > 0 && (
                                <div className="bg-white border border-slate-200 rounded-lg p-3 text-xs space-y-1.5">
                                    <div className="font-bold text-slate-700">Sample Eligible Candidates (up to 10):</div>
                                    {streakDryRunList.map((u) => (
                                        <div key={u.email} className="flex items-center justify-between text-slate-600 border-t border-slate-100 pt-1">
                                            <span className="truncate font-medium text-slate-800">{u.name} ({u.email})</span>
                                            <span className="text-[11px] text-slate-500 shrink-0 ml-2">{u.activeMistakes} active mistakes</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Sender Display Name & Reply-To */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Sender Display Name
                                </label>
                                <input
                                    type="text"
                                    value={automationSettings.senderDisplayName}
                                    onChange={(e) => setAutomationSettings({ ...automationSettings, senderDisplayName: e.target.value })}
                                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Reply-To Address (Optional)
                                </label>
                                <input
                                    type="email"
                                    placeholder="support@evalnium.com"
                                    value={automationSettings.replyToEmail}
                                    onChange={(e) => setAutomationSettings({ ...automationSettings, replyToEmail: e.target.value })}
                                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-900"
                                />
                            </div>
                        </div>
                    </div>

                    {/* Right: Deliverability & Branded Domain Checklist */}
                    <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div>
                                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                    <ShieldCheck className="w-4 h-4 text-blue-700" />
                                    Inbox Deliverability Health
                                </h3>
                                <p className="text-xs text-slate-500">Live diagnostics for Gmail Primary Inbox &amp; Outlook rendering.</p>
                            </div>
                            <button
                                onClick={fetchEmailSettings}
                                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
                            >
                                <RefreshCw className={`w-4 h-4 ${loadingSettings ? 'animate-spin' : ''}`} />
                            </button>
                        </div>

                        {deliverability && (
                            <div className="space-y-3 text-xs">
                                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                                    <div className="flex justify-between">
                                        <span className="text-slate-500">Active SMTP Host</span>
                                        <span className="font-mono font-bold text-slate-800">{deliverability.smtpHost}:{deliverability.smtpPort}</span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-slate-500">Sender Address</span>
                                        <span className="font-mono font-semibold text-slate-800 truncate max-w-[210px]">{deliverability.senderEmail}</span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-slate-500">Failover SMTP</span>
                                        <span className={`font-bold ${deliverability.hasFallbackSmtp ? 'text-emerald-700' : 'text-slate-500'}`}>
                                            {deliverability.hasFallbackSmtp ? 'Configured' : 'Single Provider'}
                                        </span>
                                    </div>
                                </div>

                                <div className="space-y-2">
                                    {[
                                        { ok: deliverability.editorialWhiteLayout, label: 'Outlook-Safe Editorial White Layout (No broken gradients)' },
                                        { ok: deliverability.multipartPlainText, label: 'Automatic Multipart text/plain Fallback on Every Email' },
                                        { ok: deliverability.hiddenPreheader, label: 'Hidden Inbox Preheader Snippet (Zero header leakage)' },
                                        { ok: deliverability.darkModeSafe, label: 'iOS / Android Dark Mode color-scheme Protection' },
                                        { ok: deliverability.isBrandedDomain, label: deliverability.isBrandedDomain ? `Branded Domain Active (@${deliverability.senderDomain})` : 'Branded Domain Pending (Currently sending via @gmail.com)' },
                                    ].map((item) => (
                                        <div key={item.label} className="flex items-start gap-2">
                                            {item.ok
                                                ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                                : <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />}
                                            <span className={item.ok ? 'text-slate-700 font-medium' : 'text-amber-800 font-semibold'}>{item.label}</span>
                                        </div>
                                    ))}
                                </div>

                                {!deliverability.isBrandedDomain && (
                                    <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 space-y-1.5 leading-relaxed">
                                        <div className="font-bold">Upgrade to alerts@evalnium.com (Zero Code Change Needed!)</div>
                                        <p className="text-[11px]">
                                            The mail engine already supports custom SMTP hosts (Resend, Brevo, Zoho, AWS SES). Whenever you verify SPF + DKIM + DMARC on <code className="font-mono font-bold">evalnium.com</code>, simply set <code className="font-mono">SMTP_HOST</code>, <code className="font-mono">SMTP_PORT</code>, <code className="font-mono">SMTP_USER</code>, <code className="font-mono">SMTP_PASS</code>, and <code className="font-mono">SMTP_FROM=alerts@evalnium.com</code> in <code className="font-mono">.env</code> and restart PM2.
                                        </p>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* TAB 4: AUDIT LOGS & TELEMETRY */}
            {activeTab === 'telemetry' && (
                <div className="space-y-5">
                    {/* Telemetry KPI Summary Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
                            <div>
                                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Dispatched</span>
                                <h3 className="text-2xl font-bold text-slate-900 mt-1">{telemetryStats.totalDispatched}</h3>
                                <p className="text-[11px] text-slate-500 mt-0.5">All outgoing system emails</p>
                            </div>
                            <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                                <Mail className="w-5 h-5" />
                            </div>
                        </div>

                        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
                            <div>
                                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Delivered</span>
                                <h3 className="text-2xl font-bold text-emerald-700 mt-1">{telemetryStats.totalSent}</h3>
                                <p className="text-[11px] text-slate-500 mt-0.5">Accepted by recipient SMTP</p>
                            </div>
                            <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                                <CheckCircle2 className="w-5 h-5" />
                            </div>
                        </div>

                        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
                            <div>
                                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Delivery Failures</span>
                                <h3 className="text-2xl font-bold text-rose-600 mt-1">{telemetryStats.totalFailed}</h3>
                                <p className="text-[11px] text-slate-500 mt-0.5">Bounces &amp; rejected sockets</p>
                            </div>
                            <div className="w-10 h-10 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
                                <XCircle className="w-5 h-5" />
                            </div>
                        </div>

                        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
                            <div>
                                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Delivery Success Rate</span>
                                <h3 className="text-2xl font-bold text-blue-700 mt-1">{telemetryStats.deliveryRate}%</h3>
                                <p className="text-[11px] text-slate-500 mt-0.5">Overall deliverability</p>
                            </div>
                            <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                                <TrendingUp className="w-5 h-5" />
                            </div>
                        </div>
                    </div>

                    {/* Filter Toolbar & Actions */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                            <div className="relative min-w-[220px]">
                                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    placeholder="Search recipient or subject..."
                                    value={logSearchQuery}
                                    onChange={(e) => { setLogSearchQuery(e.target.value); setLogPage(1); }}
                                    className="w-full pl-9 pr-8 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                                {logSearchQuery && (
                                    <button
                                        type="button"
                                        onClick={() => { setLogSearchQuery(''); setLogPage(1); }}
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
                                    value={logStatusFilter}
                                    onChange={(e) => { setLogStatusFilter(e.target.value); setLogPage(1); }}
                                    className="px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                                >
                                    <option value="all">All Statuses</option>
                                    <option value="sent">Delivered Only</option>
                                    <option value="failed">Failed Only</option>
                                </select>
                            </div>

                            <select
                                value={logTypeFilter}
                                onChange={(e) => { setLogTypeFilter(e.target.value); setLogPage(1); }}
                                className="px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                            >
                                <option value="all">All Email Categories</option>
                                <option value="otp_verification">OTP Verification</option>
                                <option value="welcome_onboarding">Welcome Guide</option>
                                <option value="new_exam_alert">Exam Alerts</option>
                                <option value="exam_result">Exam Scorecards</option>
                                <option value="weekly_digest">Weekly LIS Digest</option>
                                <option value="streak_reminder">Study Streak Reminders</option>
                                <option value="broadcast">Mass Broadcasts</option>
                                <option value="candidate_notice">Candidate Notices</option>
                            </select>

                            <button
                                onClick={() => fetchTelemetryLogs(logPage, logLimit)}
                                className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                                title="Refresh Logs"
                            >
                                <RefreshCw className={`w-4 h-4 ${loadingLogs ? 'animate-spin text-blue-700' : ''}`} />
                            </button>
                        </div>

                        <button
                            onClick={exportLogsToCsv}
                            disabled={exportingCsv || totalMatchingLogs === 0}
                            className="flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg bg-slate-900 hover:bg-slate-800 text-white transition disabled:opacity-50 cursor-pointer"
                        >
                            <Download className="w-3.5 h-3.5" />
                            {exportingCsv ? 'Exporting...' : 'Export Telemetry (CSV)'}
                        </button>
                    </div>

                    {/* Data Grid Table */}
                    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                        <th className="py-3 px-4">Status</th>
                                        <th className="py-3 px-4">Recipient</th>
                                        <th className="py-3 px-4">Category</th>
                                        <th className="py-3 px-4">Subject &amp; Details</th>
                                        <th className="py-3 px-4">Dispatched At</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 text-xs">
                                    {loadingLogs ? (
                                        <tr>
                                            <td colSpan={5} className="py-12 text-center text-slate-400">
                                                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-blue-700" />
                                                Loading transmission logs...
                                            </td>
                                        </tr>
                                    ) : telemetryLogs.length === 0 ? (
                                        <tr>
                                            <td colSpan={5} className="py-12 text-center text-slate-400">
                                                <Inbox className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                                                No email transmissions found matching your filter criteria.
                                            </td>
                                        </tr>
                                    ) : (
                                        telemetryLogs.map((log) => (
                                            <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                                                <td className="py-3 px-4">
                                                    {log.status === 'sent' ? (
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                                            Delivered
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-rose-50 text-rose-700 border border-rose-200">
                                                            <XCircle className="w-3 h-3 text-rose-600" />
                                                            Failed
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-4 font-semibold text-slate-800">
                                                    <div>{log.recipient_name || 'Candidate'}</div>
                                                    <div className="text-[11px] text-slate-500 font-normal">{log.recipient_email}</div>
                                                </td>
                                                <td className="py-3 px-4">
                                                    <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                                        {log.email_type}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4">
                                                    <div className="font-medium text-slate-900 max-w-md truncate">{log.subject}</div>
                                                    {log.error_message && (
                                                        <div className="text-[11px] text-rose-600 font-mono mt-0.5 bg-rose-50 p-1 rounded border border-rose-100 max-w-md truncate">
                                                            Error: {log.error_message}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3 px-4 text-slate-500 text-[11px] whitespace-nowrap">
                                                    {new Date(log.sent_at).toLocaleString()}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Pagination Footer */}
                        <div className="p-4 bg-slate-50/60 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500 font-medium">
                            <div className="flex items-center gap-2">
                                <span>Showing {telemetryLogs.length > 0 ? (logPage - 1) * logLimit + 1 : 0} to {Math.min(logPage * logLimit, totalMatchingLogs)} of {totalMatchingLogs} records</span>
                                <span className="text-slate-300">|</span>
                                <div className="flex items-center gap-1">
                                    <span>Rows:</span>
                                    <select
                                        value={logLimit}
                                        onChange={(e) => { setLogLimit(Number(e.target.value)); setLogPage(1); }}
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
                                    onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                                    disabled={logPage <= 1 || loadingLogs}
                                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 transition cursor-pointer"
                                >
                                    <ChevronLeft className="w-3.5 h-3.5" />
                                    Previous
                                </button>
                                <span className="px-2 font-bold text-slate-800">
                                    Page {logPage} of {totalLogPages}
                                </span>
                                <button
                                    onClick={() => setLogPage((p) => Math.min(totalLogPages, p + 1))}
                                    disabled={logPage >= totalLogPages || loadingLogs}
                                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 transition cursor-pointer"
                                >
                                    Next
                                    <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
