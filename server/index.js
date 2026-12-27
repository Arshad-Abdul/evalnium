import dotenv from 'dotenv';
dotenv.config();
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import mysql from 'mysql2/promise';
import nodemailer from 'nodemailer';
import bcrypt from 'bcryptjs';
import os from 'os';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { authenticateAdmin, isAdminAuthenticatedRequest, safeCompareSecret } from './middleware/auth.js';
import { createRateLimiter } from './middleware/rateLimiter.js';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Parse naive datetime-local strings (e.g. "2026-11-27T20:00") as IST (+05:30)
 * so scheduled unlocks and result releases match Indian Standard Time regardless of VPS timezone.
 */
function parseISTDateMs(dateStr) {
  if (!dateStr) return NaN;
  if (dateStr instanceof Date) return dateStr.getTime();
  const s = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) {
    return new Date(s.replace(' ', 'T') + '+05:30').getTime();
  }
  return new Date(s).getTime();
}

function getNetworkIp() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

const allowedOrigins = new Set([
  'http://localhost:5173',
  'http://localhost:5175',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5175',
  'http://localhost:5050',
  'http://127.0.0.1:5050',
  'https://evalnium.com',
  'http://evalnium.com',
  'https://www.evalnium.com',
  'http://www.evalnium.com',
]);

const networkIp = getNetworkIp();
if (networkIp && networkIp !== 'localhost') {
  allowedOrigins.add(`http://${networkIp}:5173`);
  allowedOrigins.add(`http://${networkIp}:5175`);
  allowedOrigins.add(`http://${networkIp}:5050`);
}
if (process.env.FRONTEND_URL) {
  allowedOrigins.add(process.env.FRONTEND_URL.replace(/\/+$/, ''));
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Canonical host consolidation: 301-redirect www.evalnium.com -> evalnium.com ONLY for safe non-API GET/HEAD requests.
// Never 301-redirect POST/PUT/PATCH/DELETE or /api/ requests, because HTTP 301 converts POST into GET and causes 404s.
app.use((req, res, next) => {
  const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
  const host = (fwdHost || String(req.headers.host || '')).toLowerCase();
  const isSafeMethod = req.method === 'GET' || req.method === 'HEAD';
  if (host === 'www.evalnium.com' && isSafeMethod && !req.path.startsWith('/api/')) {
    return res.redirect(301, `https://evalnium.com${req.originalUrl || '/'}`);
  }
  next();
});

// Protocol detector: enforces Secure cookie flag and HSTS exclusively over true HTTPS connections (CWE-614)
function isHttpsRequest(req) {
  return Boolean(
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.COOKIE_SECURE === 'true'
  );
}

// Defense-in-depth security headers (OWASP Recommended)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Required by Google Identity Services (GSI) popup so window.opener.postMessage succeeds instead of stranding users on a blank white POST page
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (isHttpsRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }
  next();
});

// CSRF Origin Guard on state-changing API requests (defense-in-depth alongside SameSite=Lax cookies)
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  const origin = req.headers.origin;
  if (!origin) return next();
  if (allowedOrigins.has(origin)) return next();
  const allowTunnels = process.env.NODE_ENV !== 'production' || process.env.ALLOW_TUNNEL_ORIGINS === 'true';
  if (allowTunnels && (origin.endsWith('.trycloudflare.com') || origin.endsWith('.ngrok-free.app'))) {
    return next();
  }
  return res.status(403).json({ success: false, error: 'Cross-site request blocked by CSRF origin policy.' });
});

app.use(cors({
  origin: function (origin, callback) {
    // Allow non-browser requests or same-origin requests with no origin header (curl, mobile, health checks)
    if (!origin) return callback(null, true);

    if (allowedOrigins.has(origin)) {
      return callback(null, true);
    }

    // Allow Cloudflare quick tunnels or ngrok ONLY outside strict production mode unless explicitly opted in
    const allowTunnels = process.env.NODE_ENV !== 'production' || process.env.ALLOW_TUNNEL_ORIGINS === 'true';
    if (allowTunnels && (origin.endsWith('.trycloudflare.com') || origin.endsWith('.ngrok-free.app'))) {
      return callback(null, true);
    }

    // Refuse unauthorized cross-origin requests
    return callback(null, false);
  },
  credentials: true
}));
const SESSION_SECRET = process.env.SESSION_SECRET || (
  process.env.NODE_ENV === 'production'
    ? (() => { throw new Error('FATAL: SESSION_SECRET must be set in production.'); })()
    : crypto.randomBytes(32).toString('hex')
);
if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_PASSCODE) {
  throw new Error('FATAL: ADMIN_PASSCODE must be set in production.');
}
app.use(cookieParser(SESSION_SECRET));
// High-capacity payload parser for anti-cheating proctoring webcam snapshots & promotional banners
app.use('/api/proctoring', express.json({ limit: '10mb' }));
app.use('/api/banners', express.json({ limit: '10mb' }));
app.use('/api/admin/jobs/upload-file', express.json({ limit: '15mb' }));
// Safe global payload parser mitigating memory exhaustion Denial of Service (CWE-400)
app.use(express.json({ limit: '2mb' }));

const DB_CONFIG = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS ?? '',
  port: parseInt(process.env.DB_PORT || '3306', 10),
};

const DB_NAME = process.env.DB_NAME || 'evalnium_db';
const PORT = parseInt(process.env.PORT || '5050', 10);

// Initialize MySQL pool immediately so `pool` is never undefined even if initDatabase() is still connecting/retrying
const pool = mysql.createPool({
  ...DB_CONFIG,
  database: DB_NAME,
  waitForConnections: true,
  connectionLimit: 25,
  queueLimit: 0,
  connectTimeout: 10000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
});
let dbInitialized = false;

function safeJsonParse(raw, fallback) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

const activeResultSubmissions = new Set();

// Cross-process advisory lock (MySQL GET_LOCK) so concurrent submissions / the auto-finalize worker can never
// both pass the attempt-limit check and insert duplicate result rows for the same candidate + quiz.
function buildSubmissionLockName(quizId, identity) {
  const raw = `evalnium_submit:${String(quizId || '')}:${String(identity || '').toLowerCase().trim()}`;
  // MySQL lock names are limited to 64 chars
  return raw.length <= 64 ? raw : `evalnium_submit:${crypto.createHash('sha1').update(raw).digest('hex')}`;
}

async function acquireSubmissionDbLock(lockName, timeoutSeconds = 5) {
  if (!pool) return null;
  const conn = await pool.getConnection();
  try {
    const [[row]] = await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [lockName, timeoutSeconds]);
    if (Number(row?.acquired) === 1) return conn;
    conn.release();
    return null;
  } catch (err) {
    conn.release();
    throw err;
  }
}

async function releaseSubmissionDbLock(conn, lockName) {
  if (!conn) return;
  try { await conn.query('SELECT RELEASE_LOCK(?)', [lockName]); } catch { }
  conn.release();
}

// In-Memory OTP Store: email -> { otp, expiresAt, attempts }
const otpStore = new Map();
// Server-Issued Verified Email Tokens (proof of OTP verification for register / password reset)
const verifiedEmailTokens = new Map();
// Rate Limiter Store: email -> { count, windowStart }
const otpRateLimitStore = new Map();

function issueVerifiedEmailToken(email) {
  const token = crypto.randomBytes(32).toString('hex');
  verifiedEmailTokens.set(token, {
    email: String(email).toLowerCase().trim(),
    expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes
  });
  return token;
}

// Validate a verification token WITHOUT consuming it (so a failed/duplicate registration doesn't burn the user's OTP proof)
function isVerifiedEmailTokenValid(token, email) {
  if (typeof token !== 'string' || !token) return false;
  const record = verifiedEmailTokens.get(token);
  if (!record) return false;
  if (Date.now() > record.expiresAt) {
    verifiedEmailTokens.delete(token);
    return false;
  }
  return record.email === String(email).toLowerCase().trim();
}

function consumeVerifiedEmailToken(token, email) {
  if (typeof token !== 'string' || !token) return false;
  const record = verifiedEmailTokens.get(token);
  if (!record) return false;
  if (Date.now() > record.expiresAt) {
    verifiedEmailTokens.delete(token);
    return false;
  }
  if (record.email !== String(email).toLowerCase().trim()) {
    return false;
  }
  verifiedEmailTokens.delete(token);
  return true;
}

// Constant-time string comparison preventing side-channel timing attacks (CWE-208)
function safeCompareOtp(storedOtp, candidateOtp) {
  if (typeof storedOtp !== 'string' || typeof candidateOtp !== 'string') return false;
  const storedBuf = Buffer.from(storedOtp, 'utf8');
  const candidateBuf = Buffer.from(candidateOtp.trim(), 'utf8');
  if (storedBuf.length !== candidateBuf.length) return false;
  return crypto.timingSafeEqual(storedBuf, candidateBuf);
}

// Automated heap cleanup sweep for expired OTPs, verified tokens, and email rate limits every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of otpStore.entries()) {
    if (now > value.expiresAt) {
      otpStore.delete(key);
    }
  }
  for (const [token, value] of verifiedEmailTokens.entries()) {
    if (now > value.expiresAt) {
      verifiedEmailTokens.delete(token);
    }
  }
  for (const [emailKey, rateData] of otpRateLimitStore.entries()) {
    if (now - rateData.windowStart > 5 * 60 * 1000) {
      otpRateLimitStore.delete(emailKey);
    }
  }
}, 5 * 60 * 1000).unref();

// --- CENTRAL IN-MEMORY EVENT ACTIVITY FEED BUFFER & AUDIT LOG PIPELINE ---
const globalActivityLog = [];

async function recordAuditLog({
  eventType = 'info',
  severity = 'info', // 'info' | 'success' | 'warning' | 'danger'
  actorName = 'System',
  actorEmail = null,
  actorRole = 'student',
  actionTitle = '',
  detailsText = '',
  ipAddress = '127.0.0.1'
}) {
  const nowIso = new Date().toISOString();

  // 1. Maintain in-memory buffer for real-time live terminal streaming
  const memoryItem = {
    id: `act_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
    type: eventType,
    severity: severity,
    message: actionTitle,
    actorName: actorName,
    actorEmail: actorEmail,
    timestamp: nowIso
  };
  globalActivityLog.unshift(memoryItem);
  if (globalActivityLog.length > 60) {
    globalActivityLog.pop();
  }

  // 2. Persist permanently to MySQL activity_audit_logs table
  if (pool) {
    try {
      await pool.query(
        `INSERT INTO activity_audit_logs (
          event_type, severity, actor_name, actor_email, actor_role, action_title, details_text, ip_address, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          eventType,
          severity,
          actorName || 'Anonymous',
          actorEmail || null,
          actorRole || 'student',
          actionTitle,
          detailsText || '',
          ipAddress || '127.0.0.1',
          nowIso
        ]
      );
    } catch (err) {
      console.error('Failed to persist audit log into MySQL:', err.message);
    }
  }

  return memoryItem;
}

function logActivityEvent(type, message) {
  return recordAuditLog({
    eventType: type,
    actionTitle: message,
    severity: type === 'proctoring' || type === 'danger' ? 'danger' : type === 'completed' ? 'success' : 'info'
  });
}


// Reuse SMTP transporters across sends (one TLS handshake / pooled connections instead of per-recipient)
const mailTransporterCache = new Map();

function createMailTransporter(useFallback = false) {
  const user = useFallback
    ? (process.env.SMTP_FALLBACK_USER || process.env.SMTP_SECONDARY_USER)
    : process.env.SMTP_USER;
  const pass = (
    useFallback
      ? (process.env.SMTP_FALLBACK_PASS || process.env.SMTP_SECONDARY_PASS || '')
      : (process.env.SMTP_PASS || '')
  ).replace(/\s+/g, '');

  if (!user || !pass) {
    throw new Error(useFallback
      ? 'Fallback SMTP credentials (SMTP_FALLBACK_USER / SMTP_FALLBACK_PASS) are not configured in environment.'
      : 'SMTP credentials (SMTP_USER and SMTP_PASS) are not configured in environment.');
  }

  const smtpHost = useFallback
    ? (process.env.SMTP_FALLBACK_HOST || '').trim()
    : (process.env.SMTP_HOST || '').trim();
  const smtpPort = Number(
    useFallback
      ? (process.env.SMTP_FALLBACK_PORT || 587)
      : (process.env.SMTP_PORT || 587)
  ) || 587;
  const isCustomHost = Boolean(smtpHost && !smtpHost.toLowerCase().includes('gmail.com'));

  const cacheKey = `${useFallback ? 'fallback' : 'primary'}:${isCustomHost ? `${smtpHost}:${smtpPort}` : 'gmail'}:${user}:${pass.length}`;
  const cached = mailTransporterCache.get(cacheKey);
  if (cached) return cached;

  const transportOptions = isCustomHost
    ? {
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        pool: true,
        maxConnections: 5,
        maxMessages: 200,
        auth: { user, pass },
      }
    : {
        service: 'gmail',
        pool: true,
        maxConnections: 3,
        maxMessages: 100,
        auth: { user, pass },
      };

  const transporter = nodemailer.createTransport(transportOptions);
  mailTransporterCache.set(cacheKey, transporter);
  return transporter;
}

// Short-lived email template & automation settings cache so bulk sends stay fast
const emailTemplateCache = new Map();
const EMAIL_TEMPLATE_CACHE_TTL_MS = 60 * 1000;
let emailAutomationSettingsCache = null;
let emailAutomationSettingsCacheAt = 0;

const DEFAULT_EMAIL_AUTOMATION_SETTINGS = {
  enableWelcomeEmail: true,
  enableStreakReminder: false,
  streakInactivityDays: 7,
  streakCooldownDays: 14,
  senderDisplayName: 'Evalnium',
  replyToEmail: '',
};

function invalidateEmailTemplateCache(templateId) {
  if (templateId) emailTemplateCache.delete(templateId);
  else emailTemplateCache.clear();
}

function invalidateEmailAutomationSettingsCache() {
  emailAutomationSettingsCache = null;
  emailAutomationSettingsCacheAt = 0;
}

async function getEmailAutomationSettings() {
  if (emailAutomationSettingsCache && Date.now() - emailAutomationSettingsCacheAt < EMAIL_TEMPLATE_CACHE_TTL_MS) {
    return emailAutomationSettingsCache;
  }
  const merged = { ...DEFAULT_EMAIL_AUTOMATION_SETTINGS };
  if (pool) {
    try {
      const [rows] = await pool.query(
        "SELECT setting_value FROM system_settings WHERE setting_key = 'email_automation_settings' LIMIT 1"
      );
      if (rows && rows.length > 0 && rows[0].setting_value) {
        const parsed = JSON.parse(rows[0].setting_value);
        if (parsed && typeof parsed === 'object') {
          merged.enableWelcomeEmail = parsed.enableWelcomeEmail !== false;
          merged.enableStreakReminder = Boolean(parsed.enableStreakReminder);
          merged.streakInactivityDays = Math.min(60, Math.max(2, Number(parsed.streakInactivityDays) || 7));
          merged.streakCooldownDays = Math.min(90, Math.max(3, Number(parsed.streakCooldownDays) || 14));
          merged.senderDisplayName = String(parsed.senderDisplayName || 'Evalnium').trim().slice(0, 60) || 'Evalnium';
          merged.replyToEmail = String(parsed.replyToEmail || '').trim().slice(0, 160);
        }
      }
    } catch { }
  }
  emailAutomationSettingsCache = merged;
  emailAutomationSettingsCacheAt = Date.now();
  return merged;
}

async function getEmailTemplateCached(templateId) {
  if (!pool || !templateId) return null;
  const hit = emailTemplateCache.get(templateId);
  if (hit && Date.now() - hit.at < EMAIL_TEMPLATE_CACHE_TTL_MS) return hit.tpl;
  const [rows] = await pool.query('SELECT * FROM email_templates WHERE id = ?', [templateId]);
  const tpl = rows && rows.length > 0 ? rows[0] : null;
  emailTemplateCache.set(templateId, { tpl, at: Date.now() });
  return tpl;
}

function getPublicAppBaseUrl() {
  let appBaseUrl = (process.env.APP_URL || process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (!appBaseUrl || appBaseUrl.includes('localhost') || /^http:\/\/(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|127\.)/.test(appBaseUrl)) {
    appBaseUrl = 'https://evalnium.com';
  }
  return appBaseUrl;
}

function resolveEmailHref(rawUrl, appBaseUrl) {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('/') && !cleaned.startsWith('//')) {
    return `${appBaseUrl}${cleaned}`;
  }
  if (cleaned.startsWith('https://') || cleaned.startsWith('http://')) {
    return cleaned;
  }
  return appBaseUrl;
}

function escapeEmailHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getEmailCategoryBadge(templateId, richBlocks) {
  if (richBlocks?.type === 'weekly_digest') return 'Weekly Digest';
  if (richBlocks?.type === 'live_reminder') return 'Live Exam Reminder';
  switch (templateId) {
    case 'otp_verification': return 'Security';
    case 'exam_result': return 'Scorecard';
    case 'new_exam_alert': return 'New Mock Test';
    case 'welcome_onboarding': return 'Welcome';
    case 'streak_reminder': return 'Study Check-In';
    case 'candidate_notice': return 'Announcement';
    default: return 'Evalnium';
  }
}

/**
 * Editorial HTML + Plain-Text Email Builder (Substack / GitHub / Linear standard)
 * - Clean white surface + 3px Evalnium Blue (#1d4ed8) top accent (Outlook Windows safe)
 * - Hidden inbox preheader text + zero-width spacer (no header leakage in Gmail snippet)
 * - Dark-mode safe (<meta name="color-scheme" content="light dark"> + prefers-color-scheme)
 * - Dedicated card blocks: OTP code, Scorecard 3-col stat bar, New Exam meta strip,
 *   Welcome 3-step quick-start, Weekly LIS Digest cards, Live Reminder details table
 * - Automatic multipart text/plain version for Gmail Primary Inbox deliverability
 */
function buildEditorialEmail({
  to = 'candidate@evalnium.com',
  templateId = 'candidate_notice',
  subject = 'Update from Evalnium',
  preheader = '',
  heading = 'Notice from Evalnium',
  bodyText = '',
  ctaText = '',
  ctaUrl = '',
  templateData = {},
  richBlocks = null,
}) {
  const appBaseUrl = getPublicAppBaseUrl();

  const replaceVars = (str, mode = 'plain') => {
    if (!str) return '';
    return String(str).replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key) => {
      if (templateData[key] !== undefined && templateData[key] !== null) {
        const rawVal = String(templateData[key]);
        if (mode === 'html' && key === 'otp') {
          return `[[OTP_TOKEN:${escapeEmailHtml(rawVal)}]]`;
        }
        return mode === 'html' ? escapeEmailHtml(rawVal) : rawVal;
      }
      return match;
    });
  };

  // Subjects & preheaders MUST be plain text (RFC 5322)
  const finalSubject = replaceVars(subject, 'plain').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  const finalHeadingPlain = replaceVars(heading, 'plain').replace(/<[^>]*>/g, '').trim();
  const finalHeadingHtml = escapeEmailHtml(finalHeadingPlain);
  const rawBodyPlain = replaceVars(bodyText, 'plain').trim();
  const rawPreheader = replaceVars(preheader, 'plain').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  const computedPreheader = rawPreheader || rawBodyPlain.replace(/\s+/g, ' ').slice(0, 115);

  const finalCtaTextPlain = replaceVars(ctaText, 'plain').replace(/<[^>]*>/g, '').trim();
  const finalCtaTextHtml = escapeEmailHtml(finalCtaTextPlain);
  const rawCtaUrl = replaceVars(ctaUrl, 'plain').replace(/<[^>]*>/g, '').trim();
  const finalCtaUrl = finalCtaTextPlain ? resolveEmailHref(rawCtaUrl || '/', appBaseUrl) : '';
  const safeHrefUrl = escapeEmailHtml(finalCtaUrl);
  const safeRecipientDisplay = escapeEmailHtml(to);
  const categoryLabel = escapeEmailHtml(getEmailCategoryBadge(templateId, richBlocks));

  // Inline markdown (**bold**) + auto-link https:// URLs on already-escaped text
  const formatInlineHtml = (escapedText) => {
    let out = escapedText.replace(/\*\*([^*\n]+)\*\*/g, '<strong style="color:#0f172a;font-weight:600;" class="em-strong">$1</strong>');
    out = out.replace(
      /(https?:\/\/[^\s<]+)/g,
      (url) => `<a href="${url}" target="_blank" style="color:#1d4ed8;text-decoration:underline;word-break:break-word;" class="em-link">${url}</a>`
    );
    return out;
  };

  // Convert body paragraphs cleanly, rendering [[OTP_TOKEN:...]] as an isolated security code card
  const bodyEscapedWithTokens = replaceVars(bodyText, 'html').trim();
  const paragraphs = bodyEscapedWithTokens
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const formattedHtmlBody = paragraphs.map((paragraph) => {
    const otpOnlyMatch = paragraph.match(/^\[\[OTP_TOKEN:([^\]]+)\]\]$/);
    if (otpOnlyMatch) {
      return `
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 18px 0 22px 0;">
          <tr>
            <td align="center" class="em-otp-box" style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 18px 16px;">
              <div style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #0f172a; line-height: 1.2;" class="em-otp-code">${otpOnlyMatch[1]}</div>
              <div style="margin-top: 6px; font-size: 12px; color: #64748b;" class="em-muted">Valid for 5 minutes · Do not share this code</div>
            </td>
          </tr>
        </table>`;
    }
    const inlineOtpReplaced = paragraph.replace(
      /\[\[OTP_TOKEN:([^\]]+)\]\]/g,
      `<span style="display:inline-block;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:18px;font-weight:700;letter-spacing:4px;color:#0f172a;background:#f1f5f9;padding:3px 10px;border-radius:6px;border:1px solid #cbd5e1;">$1</span>`
    );
    return `<p class="em-text" style="margin: 0 0 15px 0; color: #334155; font-size: 15px; line-height: 1.65;">${formatInlineHtml(inlineOtpReplaced).replace(/\n/g, '<br/>')}</p>`;
  }).join('');

  // --- DEDICATED CARD-BASED RICH BLOCKS ---
  let richBlockHtml = '';
  let richBlockPlain = '';

  // 1. Exam Scorecard 3-Column Metrics Bar
  if (
    templateId === 'exam_result' &&
    templateData.score !== undefined &&
    templateData.max_score !== undefined
  ) {
    const scoreStr = escapeEmailHtml(`${templateData.score} / ${templateData.max_score}`);
    const pctStr = escapeEmailHtml(`${templateData.percentage ?? 0}%`);
    const statusRaw = String(templateData.result_status || '').trim();
    const isPassed = /pass|qualif/i.test(statusRaw);
    const statusLabel = escapeEmailHtml(statusRaw.replace(/[✓✗]/g, '').trim() || (isPassed ? 'PASSED' : 'REVIEW'));
    const statusColor = isPassed ? '#047857' : '#b45309';

    richBlockHtml = `
      <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="em-panel" style="margin: 18px 0 22px 0; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: separate;">
        <tr>
          <td width="33%" align="center" style="padding: 14px 10px; border-right: 1px solid #e2e8f0;" class="em-border-r">
            <div class="em-muted" style="font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin-bottom: 4px;">Score</div>
            <div class="em-strong" style="font-size: 18px; font-weight: 700; color: #0f172a;">${scoreStr}</div>
          </td>
          <td width="33%" align="center" style="padding: 14px 10px; border-right: 1px solid #e2e8f0;" class="em-border-r">
            <div class="em-muted" style="font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin-bottom: 4px;">Percentage</div>
            <div class="em-strong" style="font-size: 18px; font-weight: 700; color: #1d4ed8;">${pctStr}</div>
          </td>
          <td width="34%" align="center" style="padding: 14px 10px;">
            <div class="em-muted" style="font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin-bottom: 4px;">Status</div>
            <div style="font-size: 15px; font-weight: 700; color: ${statusColor};">${statusLabel}</div>
          </td>
        </tr>
      </table>`;
    richBlockPlain = `\n----------------------------------------\nSCORE: ${templateData.score}/${templateData.max_score} | PERCENTAGE: ${templateData.percentage ?? 0}% | STATUS: ${statusRaw || (isPassed ? 'PASSED' : 'REVIEW')}\n----------------------------------------\n`;
  }

  // 2. New Exam Alert Meta Strip
  if (
    templateId === 'new_exam_alert' &&
    (templateData.question_count || templateData.duration_minutes)
  ) {
    const qCnt = escapeEmailHtml(templateData.question_count || '—');
    const dur = escapeEmailHtml(templateData.duration_minutes || '—');
    richBlockHtml = `
      <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="em-panel" style="margin: 16px 0 22px 0; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: separate;">
        <tr>
          <td width="50%" style="padding: 12px 14px; border-right: 1px solid #e2e8f0;" class="em-border-r">
            <div class="em-muted" style="font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b;">Questions</div>
            <div class="em-strong" style="font-size: 15px; font-weight: 700; color: #0f172a; margin-top: 2px;">${qCnt} MCQs (EN / HI)</div>
          </td>
          <td width="50%" style="padding: 12px 14px;">
            <div class="em-muted" style="font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b;">Duration</div>
            <div class="em-strong" style="font-size: 15px; font-weight: 700; color: #0f172a; margin-top: 2px;">${dur} minutes</div>
          </td>
        </tr>
      </table>`;
  }

  // 3. Welcome Onboarding 3-Step Quick-Start Card
  if (templateId === 'welcome_onboarding') {
    const steps = [
      { n: '1', title: 'Take a Free NTA-Style Mock Test', desc: 'Timed bilingual CBT papers for UGC NET LIS (Code 59), Paper 1, KVS, NVS & DSSSB.', href: `${appBaseUrl}/exams`, label: 'Browse Exams' },
      { n: '2', title: 'Track Weak Subtopics & Mistakes', desc: 'Every wrong answer auto-saves to your Mistake Notebook and 10-Unit Syllabus Tracker.', href: `${appBaseUrl}/dashboard`, label: 'Open Dashboard' },
      { n: '3', title: 'Check Verified LIS Jobs & AI Eligibility', desc: 'Browse IIT, NIT, KVS & University Librarian openings with clause-by-clause checks.', href: `${appBaseUrl}/jobs`, label: 'View LIS Jobs' },
    ];
    richBlockHtml = `
      <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="em-panel" style="margin: 18px 0 22px 0; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: separate;">
        ${steps.map((s, idx) => `
          <tr>
            <td style="padding: 13px 16px; ${idx < steps.length - 1 ? 'border-bottom: 1px solid #e2e8f0;' : ''}" class="em-border-b">
              <div class="em-strong" style="font-size: 14px; font-weight: 700; color: #0f172a; margin-bottom: 3px;">${s.n}. ${s.title}</div>
              <div class="em-muted" style="font-size: 13px; color: #475569; line-height: 1.5; margin-bottom: 5px;">${s.desc}</div>
              <a href="${escapeEmailHtml(s.href)}" target="_blank" class="em-link" style="font-size: 13px; font-weight: 600; color: #1d4ed8; text-decoration: none;">${s.label} &rarr;</a>
            </td>
          </tr>`).join('')}
      </table>`;
    richBlockPlain = `\nQUICK-START CHECKLIST:\n${steps.map((s) => `${s.n}. ${s.title} — ${s.href}`).join('\n')}\n`;
  }

  // 4. Weekly LIS Digest Structured Cards (Jobs + Mock Tests + QOTD)
  if (richBlocks?.type === 'weekly_digest') {
    const jobs = Array.isArray(richBlocks.jobs) ? richBlocks.jobs : [];
    const quizzes = Array.isArray(richBlocks.quizzes) ? richBlocks.quizzes : [];
    const qotd = richBlocks.qotd || null;

    const sections = [];
    const plainSections = [];

    if (jobs.length > 0) {
      sections.push(`
        <div style="margin: 20px 0 8px 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b;" class="em-muted">Active LIS Vacancies &amp; Traineeships (${jobs.length})</div>
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="em-panel" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: separate; margin-bottom: 18px;">
          ${jobs.map((j, idx) => {
            const jobUrl = `${appBaseUrl}/jobs/${encodeURIComponent(j.slug || j.id)}`;
            const metaBits = [j.organization, j.location || j.state || 'India', j.last_date ? `Last date: ${j.last_date}` : ''].filter(Boolean).join(' · ');
            return `
              <tr>
                <td style="padding: 12px 14px; ${idx < jobs.length - 1 ? 'border-bottom: 1px solid #e2e8f0;' : ''}" class="em-border-b">
                  <div class="em-strong" style="font-size: 14px; font-weight: 600; color: #0f172a; line-height: 1.35;">${escapeEmailHtml(j.title)}</div>
                  <div class="em-muted" style="font-size: 12px; color: #64748b; margin: 3px 0 6px 0;">${escapeEmailHtml(metaBits)}</div>
                  <a href="${escapeEmailHtml(jobUrl)}" target="_blank" class="em-link" style="font-size: 12px; font-weight: 600; color: #1d4ed8; text-decoration: none;">Check Eligibility &amp; Apply &rarr;</a>
                </td>
              </tr>`;
          }).join('')}
        </table>`);
      plainSections.push(
        `ACTIVE LIS VACANCIES (${jobs.length}):\n` +
        jobs.map((j, i) => `${i + 1}. ${j.title} — ${j.organization} (${j.location || j.state || 'India'})${j.last_date ? ` | Last date: ${j.last_date}` : ''}\n   ${appBaseUrl}/jobs/${encodeURIComponent(j.slug || j.id)}`).join('\n')
      );
    }

    if (quizzes.length > 0) {
      sections.push(`
        <div style="margin: 18px 0 8px 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b;" class="em-muted">Recommended Free CBT Mock Tests</div>
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="em-panel" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: separate; margin-bottom: 18px;">
          ${quizzes.map((q, idx) => {
            const quizUrl = `${appBaseUrl}/exam/${encodeURIComponent(q.slug || q.id)}`;
            return `
              <tr>
                <td style="padding: 11px 14px; ${idx < quizzes.length - 1 ? 'border-bottom: 1px solid #e2e8f0;' : ''}" class="em-border-b">
                  <div class="em-strong" style="font-size: 14px; font-weight: 600; color: #0f172a;">${escapeEmailHtml(q.title)}</div>
                  <div class="em-muted" style="font-size: 12px; color: #64748b; margin: 2px 0 5px 0;">${escapeEmailHtml(q.topic || 'Library & Information Science')} · ${Number(q.time_limit_minutes || 60)} mins</div>
                  <a href="${escapeEmailHtml(quizUrl)}" target="_blank" class="em-link" style="font-size: 12px; font-weight: 600; color: #1d4ed8; text-decoration: none;">Attempt Free &rarr;</a>
                </td>
              </tr>`;
          }).join('')}
        </table>`);
      plainSections.push(
        `RECOMMENDED FREE CBT MOCK TESTS:\n` +
        quizzes.map((q, i) => `${i + 1}. ${q.title} (${q.topic || 'LIS'})\n   ${appBaseUrl}/exam/${encodeURIComponent(q.slug || q.id)}`).join('\n')
      );
    }

    if (qotd && qotd.question) {
      sections.push(`
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="em-panel" style="background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; border-collapse: separate; margin: 16px 0 20px 0;">
          <tr>
            <td style="padding: 14px 16px;">
              <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #1d4ed8; margin-bottom: 5px;">Question of the Day</div>
              <div class="em-strong" style="font-size: 14px; color: #0f172a; line-height: 1.5; margin-bottom: 8px;">&ldquo;${escapeEmailHtml(String(qotd.question).slice(0, 240))}&rdquo;</div>
              <a href="${escapeEmailHtml(appBaseUrl)}/" target="_blank" class="em-link" style="font-size: 13px; font-weight: 600; color: #1d4ed8; text-decoration: none;">Answer &amp; keep your streak alive &rarr;</a>
            </td>
          </tr>
        </table>`);
      plainSections.push(`QUESTION OF THE DAY:\n"${String(qotd.question).slice(0, 240)}"\nAnswer on Evalnium: ${appBaseUrl}/`);
    }

    richBlockHtml = sections.join('');
    richBlockPlain = plainSections.length > 0 ? `\n\n${plainSections.join('\n\n')}\n` : '';
  }

  // 5. Live Exam Reminder Key-Value Card
  if (richBlocks?.type === 'live_reminder') {
    const rows = [
      ['Exam', richBlocks.examTitle || ''],
      ['Subject', richBlocks.subject || 'Library & Information Science'],
      ['Schedule', richBlocks.whenText || 'Scheduled Soon'],
      ['Format', `${Number(richBlocks.questionCount || 0)} MCQs · ${Number(richBlocks.durationMinutes || 60)} mins (Bilingual EN/HI)`],
    ].filter(([, v]) => Boolean(v));
    richBlockHtml = `
      <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="em-panel" style="margin: 16px 0 22px 0; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: separate;">
        ${rows.map(([k, v], idx) => `
          <tr>
            <td width="110" class="em-muted em-border-b" style="padding: 10px 14px; font-size: 12px; font-weight: 600; color: #64748b; ${idx < rows.length - 1 ? 'border-bottom: 1px solid #e2e8f0;' : ''}">${escapeEmailHtml(k)}</td>
            <td class="em-strong em-border-b" style="padding: 10px 14px; font-size: 13px; font-weight: 600; color: #0f172a; ${idx < rows.length - 1 ? 'border-bottom: 1px solid #e2e8f0;' : ''}">${escapeEmailHtml(v)}</td>
          </tr>`).join('')}
      </table>`;
  }

  // Build crisp multipart text/plain version (critical for Gmail Primary Inbox placement)
  const plainLines = [
    `EVALNIUM — ${getEmailCategoryBadge(templateId, richBlocks).toUpperCase()}`,
    `========================================`,
    finalHeadingPlain,
    '',
    rawBodyPlain.replace(/\*\*([^*\n]+)\*\*/g, '$1'),
  ];
  if (richBlockPlain) plainLines.push(richBlockPlain.trim());
  if (finalCtaTextPlain && finalCtaUrl) {
    plainLines.push('', `${finalCtaTextPlain}: ${finalCtaUrl}`);
  }
  plainLines.push(
    '',
    '----------------------------------------',
    `Sent to ${to} by Evalnium (https://evalnium.com)`,
    `Free Mock Tests: ${appBaseUrl}/exams | LIS Jobs: ${appBaseUrl}/jobs | Topic MCQs: ${appBaseUrl}/topics`,
    '© 2026 Evalnium Assessment Portal'
  );
  const textEmail = plainLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

  // Hidden preheader filler prevents email clients from pulling body/header text into preview
  const preheaderSpacer = '&zwnj;&nbsp;'.repeat(42);

  // Editorial Substack / GitHub / Linear HTML layout
  const htmlEmail = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${escapeEmailHtml(finalSubject)}</title>
  <style type="text/css">
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    @media (prefers-color-scheme: dark) {
      body, .em-bg { background-color: #0b1120 !important; }
      .em-card { background-color: #111827 !important; border-color: #1f2937 !important; }
      .em-header, .em-footer, .em-border-b { border-color: #1f2937 !important; }
      .em-border-r { border-color: #1f2937 !important; }
      .em-footer { background-color: #0f172a !important; }
      .em-panel, .em-otp-box { background-color: #1e293b !important; border-color: #334155 !important; }
      .em-heading, .em-strong, .em-otp-code, .em-brand { color: #f8fafc !important; }
      .em-text { color: #cbd5e1 !important; }
      .em-muted { color: #94a3b8 !important; }
      .em-link { color: #60a5fa !important; }
      .em-badge { background-color: #1e293b !important; color: #93c5fd !important; border-color: #334155 !important; }
    }
    @media only screen and (max-width: 600px) {
      .em-wrap { padding: 12px 10px !important; }
      .em-pad { padding-left: 20px !important; padding-right: 20px !important; }
      .em-heading { font-size: 19px !important; }
    }
  </style>
</head>
<body class="em-bg" style="margin: 0; padding: 0; background-color: #f8fafc; font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a;">
  <!-- Hidden Inbox Preheader -->
  <div style="display: none; font-size: 1px; line-height: 1px; max-height: 0px; max-width: 0px; opacity: 0; overflow: hidden; mso-hide: all;">
    ${escapeEmailHtml(computedPreheader)}${preheaderSpacer}
  </div>

  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="em-bg" style="background-color: #f8fafc;">
    <tr>
      <td align="center" class="em-wrap" style="padding: 28px 16px;">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="em-card" style="max-width: 580px; background-color: #ffffff; border: 1px solid #e2e8f0; border-top: 3px solid #1d4ed8; border-radius: 10px; overflow: hidden;">

          <!-- Editorial White Brand Header -->
          <tr>
            <td class="em-pad em-header" style="padding: 18px 28px; border-bottom: 1px solid #f1f5f9;">
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="left" valign="middle">
                    <a href="${escapeEmailHtml(appBaseUrl)}" target="_blank" style="text-decoration: none; display: inline-flex; align-items: center;">
                      <img src="${escapeEmailHtml(appBaseUrl)}/evalnium-icon-32.png" width="22" height="22" alt="Evalnium" style="display: inline-block; vertical-align: middle; border-radius: 5px; margin-right: 8px;" />
                      <span class="em-brand" style="font-size: 16px; font-weight: 700; color: #0f172a; letter-spacing: -0.02em; vertical-align: middle;">Evalnium</span>
                    </a>
                  </td>
                  <td align="right" valign="middle">
                    <span class="em-badge" style="display: inline-block; font-size: 11px; font-weight: 600; color: #1d4ed8; background-color: #eff6ff; border: 1px solid #dbeafe; border-radius: 999px; padding: 3px 10px;">${categoryLabel}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td class="em-pad" style="padding: 26px 28px 28px 28px;">
              <h1 class="em-heading" style="margin: 0 0 18px 0; font-size: 21px; font-weight: 700; color: #0f172a; line-height: 1.32; letter-spacing: -0.015em;">
                ${finalHeadingHtml}
              </h1>

              ${formattedHtmlBody}
              ${richBlockHtml}

              ${finalCtaTextHtml && safeHrefUrl ? `
              <table role="presentation" border="0" cellspacing="0" cellpadding="0" style="margin-top: 22px;">
                <tr>
                  <td align="left" bgcolor="#1d4ed8" style="border-radius: 8px;">
                    <a href="${safeHrefUrl}" target="_blank" style="display: inline-block; background-color: #1d4ed8; color: #ffffff; font-size: 14px; font-weight: 600; text-decoration: none; padding: 12px 22px; border-radius: 8px; border: 1px solid #1d4ed8;">
                      ${finalCtaTextHtml} &rarr;
                    </a>
                  </td>
                </tr>
              </table>
              ` : ''}
            </td>
          </tr>

          <!-- Minimal Editorial Footer -->
          <tr>
            <td class="em-pad em-footer" style="background-color: #f8fafc; padding: 18px 28px; border-top: 1px solid #e2e8f0;">
              <p class="em-muted" style="margin: 0 0 6px 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                Sent to <strong class="em-strong" style="color: #334155; font-weight: 600;">${safeRecipientDisplay}</strong> &middot; Evalnium LIS Assessment &amp; Career Portal
              </p>
              <p class="em-muted" style="margin: 0; font-size: 11px; color: #94a3b8; line-height: 1.5;">
                <a href="${escapeEmailHtml(appBaseUrl)}/exams" target="_blank" class="em-muted" style="color: #64748b; text-decoration: none;">Mock Tests</a> &middot;
                <a href="${escapeEmailHtml(appBaseUrl)}/jobs" target="_blank" class="em-muted" style="color: #64748b; text-decoration: none;">LIS Jobs</a> &middot;
                <a href="${escapeEmailHtml(appBaseUrl)}/topics" target="_blank" class="em-muted" style="color: #64748b; text-decoration: none;">Topic MCQs</a> &middot;
                <a href="${escapeEmailHtml(appBaseUrl)}/resources" target="_blank" class="em-muted" style="color: #64748b; text-decoration: none;">Syllabus</a>
                &nbsp;&middot;&nbsp; &copy; 2026 Evalnium
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    subject: finalSubject,
    preheader: computedPreheader,
    heading: finalHeadingPlain,
    html: htmlEmail,
    text: textEmail,
    ctaUrl: finalCtaUrl,
  };
}

async function sendTemplatedEmail({
  to,
  templateId,
  templateData = {},
  fallbackSubject = 'Update from Evalnium',
  fallbackPreheader = '',
  fallbackHeading = 'Notice from Evalnium',
  fallbackBody = 'You have a new update from Evalnium.',
  fallbackCtaText = '',
  fallbackCtaUrl = '/',
  overrideSubject = null,
  overridePreheader = null,
  overrideHeading = null,
  overrideBody = null,
  overrideCtaText = null,
  overrideCtaUrl = null,
  richBlocks = null,
  logTypeOverride = null,
}) {
  let finalSubject = overrideSubject || fallbackSubject;
  const emailLogType = logTypeOverride || templateId || 'direct_notice';

  try {
    let subject = fallbackSubject;
    let preheader = fallbackPreheader;
    let heading = fallbackHeading;
    let bodyText = fallbackBody;
    let ctaText = fallbackCtaText;
    let ctaUrl = fallbackCtaUrl;

    // 1. Fetch live template from MySQL database (cached briefly) if pool is ready
    if (pool && templateId) {
      const tpl = await getEmailTemplateCached(templateId);
      if (tpl) {
        subject = tpl.subject || subject;
        preheader = tpl.preheader || preheader;
        heading = tpl.heading || heading;
        bodyText = tpl.body_text || bodyText;
        // Preserve intentionally blank cta_text (e.g., otp_verification has no CTA button)
        ctaText = tpl.cta_text !== undefined && tpl.cta_text !== null ? tpl.cta_text : ctaText;
        ctaUrl = tpl.cta_url !== undefined && tpl.cta_url !== null ? tpl.cta_url : ctaUrl;
      }
    }

    // Apply explicit per-send overrides (fixes Broadcast / Weekly Digest custom subject & heading!)
    if (overrideSubject !== null && overrideSubject !== undefined && String(overrideSubject).trim()) {
      subject = String(overrideSubject);
    }
    if (overridePreheader !== null && overridePreheader !== undefined) {
      preheader = String(overridePreheader);
    }
    if (overrideHeading !== null && overrideHeading !== undefined && String(overrideHeading).trim()) {
      heading = String(overrideHeading);
    }
    if (overrideBody !== null && overrideBody !== undefined && String(overrideBody).trim()) {
      bodyText = String(overrideBody);
    }
    if (overrideCtaText !== null && overrideCtaText !== undefined) {
      ctaText = String(overrideCtaText);
    }
    if (overrideCtaUrl !== null && overrideCtaUrl !== undefined) {
      ctaUrl = String(overrideCtaUrl);
    }

    // 2. Build editorial HTML + automatic multipart text/plain fallback
    const built = buildEditorialEmail({
      to,
      templateId,
      subject,
      preheader,
      heading,
      bodyText,
      ctaText,
      ctaUrl,
      templateData,
      richBlocks,
    });
    finalSubject = built.subject;

    // 3. Send via Nodemailer Transporter with Branded Sender + Automated Fallback Support
    const automationCfg = await getEmailAutomationSettings();
    const senderName = (process.env.SMTP_FROM_NAME || automationCfg.senderDisplayName || 'Evalnium').replace(/["\r\n]/g, '').trim() || 'Evalnium';
    const primarySender = (process.env.SMTP_FROM || process.env.SMTP_USER || 'evalniumlis@gmail.com').trim();
    const replyToAddress = (process.env.SMTP_REPLY_TO || automationCfg.replyToEmail || '').trim();

    const isUrgentOtp = templateId === 'otp_verification';
    const emailHeaders = isUrgentOtp ? {
      'X-Priority': '1',
      'X-MSMail-Priority': 'High',
      'Importance': 'high',
    } : {
      'List-Unsubscribe': `<mailto:${primarySender}?subject=Unsubscribe>`,
      'X-Auto-Response-Suppress': 'OOF, AutoReply',
    };

    let info;
    const hasFallback = Boolean(
      (process.env.SMTP_FALLBACK_USER || process.env.SMTP_SECONDARY_USER) &&
      (process.env.SMTP_FALLBACK_PASS || process.env.SMTP_SECONDARY_PASS)
    );

    const buildMailPayload = (fromEmail) => {
      const payload = {
        from: `"${senderName}" <${fromEmail}>`,
        to,
        subject: built.subject,
        text: built.text,
        html: built.html,
        priority: isUrgentOtp ? 'high' : 'normal',
        headers: emailHeaders,
      };
      if (replyToAddress && replyToAddress !== fromEmail) {
        payload.replyTo = replyToAddress;
      }
      return payload;
    };

    try {
      const transporter = createMailTransporter(false);
      info = await transporter.sendMail(buildMailPayload(primarySender));
    } catch (primaryErr) {
      if (hasFallback) {
        console.warn(`[SMTP FAILOVER] Primary SMTP failed (${primaryErr.message}). Retrying via secondary fallback transporter...`);
        const fallbackTransporter = createMailTransporter(true);
        const fallbackSender = (process.env.SMTP_FALLBACK_FROM || process.env.SMTP_FALLBACK_USER || process.env.SMTP_SECONDARY_USER).trim();
        info = await fallbackTransporter.sendMail(buildMailPayload(fallbackSender));
        console.log(`[SMTP FAILOVER DELIVERED] ✅ Sent "${emailLogType}" to ${to} via fallback SMTP. MessageID: ${info.messageId}`);
      } else {
        throw primaryErr;
      }
    }

    console.log(`[TEMPLATED EMAIL DELIVERED] ✅ Sent "${emailLogType}" to ${to}. MessageID: ${info.messageId}`);

    // 4. Asynchronously log successful dispatch to email_logs
    if (pool) {
      try {
        await pool.query(
          `INSERT INTO email_logs (recipient_email, recipient_name, email_type, subject, status, error_message)
           VALUES (?, ?, ?, ?, 'sent', NULL)`,
          [to, templateData.candidate_name || null, emailLogType, finalSubject]
        );
      } catch (logErr) {
        console.error('[EMAIL LOG ERROR] Failed to record success telemetry:', logErr.message);
      }
    }

    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.error(`[TEMPLATED EMAIL FAILED] ❌ Failed to dispatch email to ${to}:`, err);

    if (pool) {
      try {
        await pool.query(
          `INSERT INTO email_logs (recipient_email, recipient_name, email_type, subject, status, error_message)
           VALUES (?, ?, ?, ?, 'failed', ?)`,
          [to, templateData.candidate_name || null, emailLogType, finalSubject, err.message || String(err)]
        );
      } catch (logErr) {
        console.error('[EMAIL LOG ERROR] Failed to record failure telemetry:', logErr.message);
      }
    }

    throw err;
  }
}



async function initDatabase(retryCount = 0) {
  try {
    // 1. Best-effort ensure database exists (skip gracefully if user only has DB-level privileges)
    try {
      const connection = await mysql.createConnection(DB_CONFIG);
      await connection.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
      await connection.end();
    } catch (createErr) {
      console.warn(`⚠️ Skipping CREATE DATABASE check (${createErr.code || createErr.message}); connecting directly to "${DB_NAME}".`);
    }

    // 2. Verify pool connection to DB
    await pool.query('SELECT 1');
    console.log(`✅ Connected to MySQL Server database "${DB_NAME}"`);

    // 3. Create tables
    await pool.query(`
      CREATE TABLE IF NOT EXISTS quizzes (
        id VARCHAR(100) PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        topic VARCHAR(150),
        category VARCHAR(150),
        difficulty VARCHAR(50),
        time_limit_minutes INT DEFAULT 15,
        passing_percentage INT DEFAULT 60,
        negative_marks DOUBLE DEFAULT 0.25,
        quiz_type VARCHAR(50) DEFAULT 'practice',
        scheduled_start_datetime VARCHAR(100),
        scheduled_end_datetime VARCHAR(100),
        is_published TINYINT(1) DEFAULT 1,
        created_at VARCHAR(100),
        updated_at VARCHAR(100),
        author VARCHAR(100),
        enable_certificate TINYINT(1) DEFAULT 1,
        enable_anti_cheating TINYINT(1) DEFAULT 0,
        enable_camera_proctoring TINYINT(1) DEFAULT 0,
        timing_mode VARCHAR(50) DEFAULT 'quiz',
        sectional_config_json LONGTEXT,
        question_time_limit_seconds INT DEFAULT 60,
        prevent_prev_section TINYINT(1) DEFAULT 0,
        prevent_early_next_section TINYINT(1) DEFAULT 0,
        prevent_prev_question TINYINT(1) DEFAULT 0,
        prevent_early_next_question TINYINT(1) DEFAULT 0,
        question_view_mode VARCHAR(50) DEFAULT 'both',
        allow_manual_early_move TINYINT(1) DEFAULT 0,
        prevent_question_copy TINYINT(1) DEFAULT 1,
        prevent_screenshot TINYINT(1) DEFAULT 1,
        enable_watermark TINYINT(1) DEFAULT 1,
        hide_result_questions TINYINT(1) DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // Auto-migrate columns if missing
    const columnsToAdd = [
      `ALTER TABLE quizzes ADD COLUMN scheduled_start_datetime VARCHAR(100);`,
      `ALTER TABLE quizzes ADD COLUMN scheduled_end_datetime VARCHAR(100);`,
      `ALTER TABLE quizzes ADD COLUMN enable_certificate TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE quizzes ADD COLUMN enable_anti_cheating TINYINT(1) DEFAULT 0;`,
      `ALTER TABLE quizzes ADD COLUMN timing_mode VARCHAR(50) DEFAULT 'quiz';`,
      `ALTER TABLE quizzes ADD COLUMN sectional_config_json LONGTEXT;`,
      `ALTER TABLE quizzes ADD COLUMN question_time_limit_seconds INT DEFAULT 60;`,
      `ALTER TABLE quizzes ADD COLUMN prevent_prev_section TINYINT(1) DEFAULT 0;`,
      `ALTER TABLE quizzes ADD COLUMN prevent_early_next_section TINYINT(1) DEFAULT 0;`,
      `ALTER TABLE quizzes ADD COLUMN prevent_prev_question TINYINT(1) DEFAULT 0;`,
      `ALTER TABLE quizzes ADD COLUMN prevent_early_next_question TINYINT(1) DEFAULT 0;`,
      `ALTER TABLE quizzes ADD COLUMN shuffle_questions TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE quizzes ADD COLUMN shuffle_options TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE quizzes ADD COLUMN enable_practice_mode TINYINT(1) DEFAULT 0;`,
      `ALTER TABLE quizzes ADD COLUMN lock_option_on_select TINYINT(1) DEFAULT 0;`,
      `ALTER TABLE quizzes ADD COLUMN default_language_mode VARCHAR(20) DEFAULT 'en';`,
      `ALTER TABLE questions ADD COLUMN question_english TEXT;`,
      `ALTER TABLE questions ADD COLUMN question_hindi TEXT;`,
      `ALTER TABLE questions ADD COLUMN explanation_english TEXT;`,
      `ALTER TABLE questions ADD COLUMN explanation_hindi TEXT;`,
      `ALTER TABLE questions ADD COLUMN subtopic_tags VARCHAR(500) DEFAULT NULL;`,
      `ALTER TABLE questions ADD COLUMN syllabus_unit VARCHAR(200) DEFAULT NULL;`,
      `ALTER TABLE questions ADD COLUMN question_type VARCHAR(50) DEFAULT 'mcq';`,
      `ALTER TABLE questions ADD COLUMN image_url LONGTEXT;`,
      `ALTER TABLE questions ADD COLUMN list_i_json LONGTEXT;`,
      `ALTER TABLE questions ADD COLUMN list_ii_json LONGTEXT;`,
      `ALTER TABLE questions ADD COLUMN correct_option_ids_json LONGTEXT;`,
      `ALTER TABLE options ADD COLUMN image_url LONGTEXT;`,
      `ALTER TABLE quizzes ADD COLUMN access_code VARCHAR(100) DEFAULT NULL;`,
      `ALTER TABLE quizzes ADD COLUMN allowed_emails LONGTEXT DEFAULT NULL;`,
      `ALTER TABLE quizzes ADD COLUMN question_view_mode VARCHAR(50) DEFAULT 'both';`,
      `ALTER TABLE results ADD COLUMN candidate_email VARCHAR(150) DEFAULT NULL;`,
      `ALTER TABLE quizzes ADD COLUMN max_attempts INT DEFAULT 0;`,
      `ALTER TABLE quizzes ADD COLUMN allow_manual_early_move TINYINT(1) DEFAULT 0;`,
      `ALTER TABLE quizzes ADD COLUMN result_announcement_datetime VARCHAR(100) DEFAULT NULL;`,
      `ALTER TABLE quizzes ADD COLUMN result_emails_sent TINYINT(1) DEFAULT 0;`,
      `ALTER TABLE quizzes ADD COLUMN auto_email_results TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE quizzes ADD COLUMN max_tab_switches INT DEFAULT 3;`,
      `ALTER TABLE visitor_logs ADD COLUMN visit_count INT DEFAULT 1;`,
      `ALTER TABLE visitor_logs ADD COLUMN duration_seconds INT DEFAULT 0;`,
      `ALTER TABLE announcements ADD COLUMN category VARCHAR(50) DEFAULT 'bulletin';`,
      `ALTER TABLE announcements ADD COLUMN show_timer TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE announcements ADD COLUMN show_date TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE announcements ADD COLUMN show_time TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE quizzes ADD COLUMN prevent_question_copy TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE quizzes ADD COLUMN prevent_screenshot TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE quizzes ADD COLUMN enable_watermark TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE quizzes ADD COLUMN enable_camera_proctoring TINYINT(1) DEFAULT 0;`,
      `ALTER TABLE quizzes ADD COLUMN hide_result_questions TINYINT(1) DEFAULT 0;`,
      `ALTER TABLE questions ADD COLUMN passage LONGTEXT DEFAULT NULL;`,
      `ALTER TABLE questions ADD COLUMN list_i_title VARCHAR(255) DEFAULT NULL;`,
      `ALTER TABLE questions ADD COLUMN list_ii_title VARCHAR(255) DEFAULT NULL;`,
      `ALTER TABLE questions ADD COLUMN list_i_order VARCHAR(50) DEFAULT 'alpha_upper';`,
      `ALTER TABLE questions ADD COLUMN list_ii_order VARCHAR(50) DEFAULT 'roman_upper';`,
      `ALTER TABLE quizzes ADD COLUMN publish_at VARCHAR(100) DEFAULT NULL;`,
      `ALTER TABLE quizzes ADD COLUMN custom_badge VARCHAR(100) DEFAULT NULL;`,
      `ALTER TABLE quizzes ADD COLUMN badge_expires_at VARCHAR(100) DEFAULT NULL;`,
      `ALTER TABLE quizzes ADD COLUMN show_badge TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE quizzes ADD COLUMN show_timer TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE quizzes ADD COLUMN show_dates TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE quizzes ADD COLUMN contest_end_behavior VARCHAR(30) DEFAULT 'allow_full_duration';`,
      `ALTER TABLE quizzes ADD COLUMN is_guest_demo TINYINT(1) DEFAULT 0;`,
    ];

    for (const alterSql of columnsToAdd) {
      try {
        await pool.query(alterSql);
      } catch (err) {
        // Ignore column already exists errors
      }
    }

    // One-time auto-seed: mark 1 flagship published practice paper as Free Guest Demo (Admin can toggle anytime)
    try {
      const [demoFlagRows] = await pool.query(
        "SELECT setting_value FROM system_settings WHERE setting_key = 'guest_demo_seeded_v1' LIMIT 1"
      );
      if (!demoFlagRows || demoFlagRows.length === 0) {
        const [[existingDemo]] = await pool.query('SELECT id FROM quizzes WHERE is_guest_demo = 1 LIMIT 1');
        if (!existingDemo) {
          const [[pickQuiz]] = await pool.query(
            `SELECT id FROM quizzes
             WHERE is_published = 1
               AND COALESCE(quiz_type, 'practice') != 'live_contest'
               AND (access_code IS NULL OR access_code = '')
               AND (allowed_emails IS NULL OR allowed_emails = '')
             ORDER BY (LOWER(title) LIKE '%ugc net%' AND LOWER(title) LIKE '%practice set%') DESC, created_at DESC
             LIMIT 1`
          );
          if (pickQuiz?.id) {
            await pool.query('UPDATE quizzes SET is_guest_demo = 1 WHERE id = ?', [pickQuiz.id]);
          }
        }
        await pool.query(
          "INSERT INTO system_settings (setting_key, setting_value) VALUES ('guest_demo_seeded_v1', '1') ON DUPLICATE KEY UPDATE setting_value = '1'"
        );
      }
    } catch { }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS questions (
        id VARCHAR(100) PRIMARY KEY,
        quiz_id VARCHAR(100),
        question_text TEXT NOT NULL,
        question_english TEXT,
        question_hindi TEXT,
        correct_option_id VARCHAR(10),
        explanation TEXT,
        explanation_english TEXT,
        explanation_hindi TEXT,
        topic VARCHAR(150),
        marks DOUBLE DEFAULT 1,
        question_type VARCHAR(50) DEFAULT 'mcq',
        image_url LONGTEXT,
        list_i_json LONGTEXT,
        list_ii_json LONGTEXT,
        list_i_title VARCHAR(255) DEFAULT NULL,
        list_ii_title VARCHAR(255) DEFAULT NULL,
        list_i_order VARCHAR(50) DEFAULT 'alpha_upper',
        list_ii_order VARCHAR(50) DEFAULT 'roman_upper',
        passage LONGTEXT DEFAULT NULL,
        correct_option_ids_json LONGTEXT,
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS options (
        id INT AUTO_INCREMENT PRIMARY KEY,
        question_id VARCHAR(100),
        option_letter VARCHAR(10),
        option_text TEXT,
        image_url LONGTEXT,
        FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS results (
        id VARCHAR(100) PRIMARY KEY,
        quiz_id VARCHAR(100),
        quiz_title VARCHAR(255),
        candidate_name VARCHAR(150),
        candidate_email VARCHAR(150),
        topic VARCHAR(150),
        score DOUBLE,
        max_score DOUBLE,
        percentage DOUBLE,
        passed TINYINT(1),
        time_spent_seconds INT,
        correct_answers INT,
        wrong_answers INT,
        skipped_questions INT,
        user_answers_json LONGTEXT,
        attempted_at VARCHAR(100)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS announcements (
        id VARCHAR(100) PRIMARY KEY,
        title VARCHAR(255),
        message TEXT,
        category VARCHAR(50) DEFAULT 'bulletin',
        show_timer TINYINT(1) DEFAULT 1,
        show_date TINYINT(1) DEFAULT 1,
        show_time TINYINT(1) DEFAULT 1,
        scheduled_datetime VARCHAR(100),
        target_quiz_id VARCHAR(100),
        is_active TINYINT(1) DEFAULT 1,
        created_at VARCHAR(100)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        uid VARCHAR(100) PRIMARY KEY,
        name VARCHAR(150),
        email VARCHAR(150),
        role VARCHAR(50),
        target_exam VARCHAR(150),
        phone VARCHAR(50),
        institution VARCHAR(200),
        gender VARCHAR(20),
        occupation_status VARCHAR(50) DEFAULT 'Student',
        designation VARCHAR(150),
        university_institute VARCHAR(255),
        city VARCHAR(100),
        address TEXT,
        password_hash VARCHAR(255),
        auth_provider VARCHAR(50) DEFAULT 'local',
        is_verified TINYINT(1) DEFAULT 1,
        created_at VARCHAR(100),
        avatar LONGTEXT DEFAULT NULL,
        terms_accepted_at VARCHAR(100) DEFAULT NULL,
        active_session_token VARCHAR(128) DEFAULT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query(`ALTER TABLE users ADD COLUMN active_session_token VARCHAR(128) DEFAULT NULL;`); } catch { }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS visitor_logs (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        session_id VARCHAR(100) NOT NULL UNIQUE,
        ip_address VARCHAR(50),
        country VARCHAR(100) DEFAULT 'India',
        candidate_name VARCHAR(150) DEFAULT 'Anonymous Guest',
        candidate_email VARCHAR(150) DEFAULT NULL,
        is_registered TINYINT(1) DEFAULT 0,
        browser VARCHAR(50) DEFAULT 'Chrome',
        os VARCHAR(50) DEFAULT 'Windows',
        device_type VARCHAR(50) DEFAULT 'Desktop',
        current_page VARCHAR(255) DEFAULT 'Home / Catalog',
        first_seen VARCHAR(100),
        last_seen VARCHAR(100)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // Performance Indexing
    try {
      await pool.query(`CREATE INDEX idx_visitor_last_seen ON visitor_logs(last_seen);`);
      await pool.query(`CREATE INDEX idx_visitor_ip ON visitor_logs(ip_address);`);
    } catch {
      // Indexes already exist
    }
    try {
      await pool.query(`CREATE INDEX idx_results_quiz_id ON results(quiz_id);`);
      await pool.query(`CREATE INDEX idx_results_candidate_name ON results(candidate_name);`);
      await pool.query(`CREATE INDEX idx_quizzes_category ON quizzes(category);`);
    } catch {
      // Indexes already exist
    }

    try {
      await pool.query(`CREATE UNIQUE INDEX idx_users_email ON users(email);`);
    } catch {
      // Index already exists
    }
    try {
      await pool.query(`ALTER TABLE users ADD COLUMN is_verified TINYINT(1) DEFAULT 1;`);
    } catch {
      // Column already exists
    }
    try {
      await pool.query(`ALTER TABLE users ADD COLUMN password_hash VARCHAR(255);`);
    } catch {
      // Column already exists
    }
    try { await pool.query(`ALTER TABLE users ADD COLUMN gender VARCHAR(20) DEFAULT NULL;`); } catch { }
    try { await pool.query(`ALTER TABLE users ADD COLUMN occupation_status VARCHAR(50) DEFAULT 'Student';`); } catch { }
    try { await pool.query(`ALTER TABLE users ADD COLUMN designation VARCHAR(150) DEFAULT NULL;`); } catch { }
    try { await pool.query(`ALTER TABLE users ADD COLUMN university_institute VARCHAR(255) DEFAULT NULL;`); } catch { }
    try { await pool.query(`ALTER TABLE users ADD COLUMN city VARCHAR(100) DEFAULT NULL;`); } catch { }
    try { await pool.query(`ALTER TABLE users ADD COLUMN address TEXT DEFAULT NULL;`); } catch { }
    try { await pool.query(`ALTER TABLE users ADD COLUMN terms_accepted_at VARCHAR(100) DEFAULT NULL;`); } catch { }
    try { await pool.query(`ALTER TABLE users ADD COLUMN auth_provider VARCHAR(50) DEFAULT 'local';`); } catch { }
    try { await pool.query(`ALTER TABLE users ADD COLUMN avatar LONGTEXT DEFAULT NULL;`); } catch { }
    try { await pool.query(`CREATE INDEX idx_users_occupation ON users(occupation_status);`); } catch { }
    try { await pool.query(`CREATE INDEX idx_users_city ON users(city);`); } catch { }

    await syncCandidatesToUsersTable();

    await pool.query(`
      CREATE TABLE IF NOT EXISTS bookmarks (
        id VARCHAR(150) PRIMARY KEY,
        uid VARCHAR(100) NOT NULL,
        question_id VARCHAR(100) NOT NULL,
        quiz_id VARCHAR(100),
        quiz_title VARCHAR(255),
        question_json LONGTEXT,
        bookmarked_at VARCHAR(100),
        UNIQUE KEY unique_user_question (uid, question_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query(`CREATE INDEX idx_bookmarks_uid ON bookmarks(uid);`); } catch { }
    try { await pool.query(`ALTER TABLE bookmarks ADD COLUMN quiz_id VARCHAR(100);`); } catch { }
    try { await pool.query(`ALTER TABLE bookmarks ADD COLUMN quiz_title VARCHAR(255);`); } catch { }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS site_visits (
        ip_address VARCHAR(100),
        visited_date DATE,
        PRIMARY KEY (ip_address, visited_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 1. Promotional Banners Table & Seed
    await pool.query(`
      CREATE TABLE IF NOT EXISTS banners (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        subtitle TEXT,
        image_url LONGTEXT NOT NULL,
        badge_text VARCHAR(100) DEFAULT 'HOT ANNOUNCEMENT',
        cta_text VARCHAR(100) DEFAULT 'Take Test Now',
        cta_link TEXT,
        quiz_id VARCHAR(100) DEFAULT NULL,
        slot_type VARCHAR(50) DEFAULT 'hero',
        allow_dismiss TINYINT(1) DEFAULT 1,
        image_only TINYINT(1) DEFAULT 0,
        is_active TINYINT(1) DEFAULT 1,
        display_order INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    try {
      await pool.query(`ALTER TABLE banners ADD COLUMN slot_type VARCHAR(50) DEFAULT 'hero';`);
    } catch {
      // Column already exists
    }

    try {
      await pool.query(`ALTER TABLE banners ADD COLUMN allow_dismiss TINYINT(1) DEFAULT 1;`);
    } catch {
      // Column already exists
    }

    try {
      await pool.query(`ALTER TABLE banners ADD COLUMN image_only TINYINT(1) DEFAULT 0;`);
    } catch {
      // Column already exists
    }

    // Ensure system_settings table exists to track administrative configurations
    await pool.query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        setting_key VARCHAR(100) PRIMARY KEY,
        setting_value TEXT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // Question of the Day (Multi-Question Daily Capsule) & Study Streak Tables
    await pool.query(`
      CREATE TABLE IF NOT EXISTS qotd_items (
        id VARCHAR(100) PRIMARY KEY,
        scheduled_date VARCHAR(10) NOT NULL,
        display_order INT DEFAULT 0,
        source_question_id VARCHAR(100) DEFAULT NULL,
        topic VARCHAR(180) DEFAULT 'Library & Information Science',
        question_english TEXT NOT NULL,
        question_hindi TEXT DEFAULT NULL,
        options_json LONGTEXT NOT NULL,
        correct_option_id VARCHAR(10) NOT NULL,
        explanation_english TEXT DEFAULT NULL,
        explanation_hindi TEXT DEFAULT NULL,
        is_active TINYINT(1) DEFAULT 1,
        is_auto_picked TINYINT(1) DEFAULT 0,
        created_at VARCHAR(50),
        updated_at VARCHAR(50),
        INDEX idx_qotd_date_order (scheduled_date, display_order)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS qotd_responses (
        id INT AUTO_INCREMENT PRIMARY KEY,
        qotd_id VARCHAR(100) NOT NULL,
        scheduled_date VARCHAR(10) NOT NULL,
        user_email VARCHAR(255) NOT NULL,
        user_name VARCHAR(255),
        selected_option_id VARCHAR(10) NOT NULL,
        is_correct TINYINT(1) DEFAULT 0,
        answered_at VARCHAR(50),
        UNIQUE KEY uniq_qotd_user (qotd_id, user_email),
        INDEX idx_qotd_resp_date_user (scheduled_date, user_email)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_streaks (
        user_email VARCHAR(255) PRIMARY KEY,
        user_name VARCHAR(255),
        current_streak INT DEFAULT 0,
        longest_streak INT DEFAULT 0,
        last_active_date VARCHAR(10) DEFAULT NULL,
        total_qotd_solved INT DEFAULT 0,
        total_qotd_correct INT DEFAULT 0,
        shield_used_week VARCHAR(20) DEFAULT NULL,
        updated_at VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_mistakes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        uid VARCHAR(120) NOT NULL,
        candidate_email VARCHAR(255) NOT NULL,
        candidate_name VARCHAR(255),
        quiz_id VARCHAR(120) NOT NULL,
        quiz_title VARCHAR(255),
        question_id VARCHAR(120) NOT NULL,
        question_json LONGTEXT NOT NULL,
        last_selected_option VARCHAR(100) DEFAULT NULL,
        wrong_count INT DEFAULT 1,
        retest_attempts INT DEFAULT 0,
        consecutive_correct INT DEFAULT 0,
        status VARCHAR(20) DEFAULT 'active',
        first_missed_at VARCHAR(50),
        last_missed_at VARCHAR(50),
        mastered_at VARCHAR(50) DEFAULT NULL,
        UNIQUE KEY uniq_mistake_email_q (candidate_email, question_id),
        INDEX idx_mistakes_uid_status (uid, status),
        INDEX idx_mistakes_email_status (candidate_email, status),
        INDEX idx_mistakes_question (question_id),
        INDEX idx_mistakes_quiz (quiz_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS mistake_retest_sessions (
        id VARCHAR(120) PRIMARY KEY,
        uid VARCHAR(120) NOT NULL,
        candidate_email VARCHAR(255) NOT NULL,
        candidate_name VARCHAR(255),
        quiz_filter VARCHAR(255) DEFAULT 'all',
        total_questions INT DEFAULT 0,
        correct_count INT DEFAULT 0,
        wrong_count INT DEFAULT 0,
        mastered_count INT DEFAULT 0,
        accuracy INT DEFAULT 0,
        time_spent_seconds INT DEFAULT 0,
        answers_json LONGTEXT,
        started_at VARCHAR(50),
        completed_at VARCHAR(50),
        INDEX idx_retest_email_completed (candidate_email, completed_at),
        INDEX idx_retest_uid (uid)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_cache (
        cache_key VARCHAR(190) PRIMARY KEY,
        feature VARCHAR(50) NOT NULL,
        response_json LONGTEXT NOT NULL,
        model VARCHAR(60),
        hit_count INT DEFAULT 0,
        created_at VARCHAR(50),
        INDEX idx_ai_cache_feature (feature)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_usage_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        feature VARCHAR(50) NOT NULL,
        actor_email VARCHAR(255) NOT NULL,
        actor_role VARCHAR(30) DEFAULT 'student',
        model VARCHAR(60),
        cached TINYINT(1) DEFAULT 0,
        prompt_summary VARCHAR(255),
        created_at VARCHAR(50),
        INDEX idx_ai_usage_email_date (actor_email, created_at),
        INDEX idx_ai_usage_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query("ALTER TABLE ai_usage_logs ADD COLUMN request_payload_json MEDIUMTEXT DEFAULT NULL"); } catch { }
    try { await pool.query("ALTER TABLE ai_usage_logs ADD COLUMN response_payload_json MEDIUMTEXT DEFAULT NULL"); } catch { }
    try { await pool.query("ALTER TABLE ai_usage_logs ADD COLUMN quota_exempt TINYINT(1) DEFAULT 0"); } catch { }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_notifications_state (
        user_email VARCHAR(255) PRIMARY KEY,
        cleared_before VARCHAR(50) DEFAULT NULL,
        read_ids_json LONGTEXT,
        updated_at VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_career_sessions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_email VARCHAR(255) NOT NULL,
        user_name VARCHAR(255),
        profile_json LONGTEXT,
        question_text TEXT NOT NULL,
        response_json LONGTEXT NOT NULL,
        model VARCHAR(60),
        created_at VARCHAR(50),
        INDEX idx_career_email_created (user_email, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query("ALTER TABLE ai_career_sessions ADD COLUMN followups_json LONGTEXT DEFAULT NULL"); } catch { }
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_career_profiles (
        user_email VARCHAR(255) PRIMARY KEY,
        profile_json TEXT NOT NULL,
        updated_at VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_mock_interviews (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_email VARCHAR(255) NOT NULL,
        user_name VARCHAR(255),
        target_post VARCHAR(160) NOT NULL,
        interview_mode VARCHAR(80),
        language VARCHAR(16) DEFAULT "en",
        profile_json TEXT,
        questions_json LONGTEXT NOT NULL,
        total_score INT DEFAULT 0,
        max_score INT DEFAULT 50,
        status VARCHAR(32) DEFAULT "in_progress",
        summary_json TEXT,
        model VARCHAR(100),
        created_at VARCHAR(50),
        updated_at VARCHAR(50),
        INDEX idx_mock_interview_user (user_email)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // Check if banners initial seed has ever been executed
    // Once seed flag is set, user deletions are permanent and will NEVER be resurrected on server restart
    const [seedFlagRows] = await pool.query("SELECT setting_value FROM system_settings WHERE setting_key = 'banners_seed_completed'");
    const isBannerSeedCompleted = seedFlagRows.length > 0;

    if (!isBannerSeedCompleted) {
      // Mark as completed immediately so future restarts respect any admin deletions
      await pool.query("INSERT INTO system_settings (setting_key, setting_value) VALUES ('banners_seed_completed', 'true') ON DUPLICATE KEY UPDATE setting_value = 'true'");
      console.log(`ℹ️ Banner seeding lifecycle initialized - admin banner deletions are permanent.`);
    }

    // 2. Question Discussions & Doubts Forum Table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS question_discussions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        quiz_id VARCHAR(100) NOT NULL,
        question_id VARCHAR(100) NOT NULL,
        user_name VARCHAR(150) NOT NULL,
        user_email VARCHAR(150),
        role VARCHAR(50) DEFAULT 'candidate',
        comment TEXT NOT NULL,
        image_url MEDIUMTEXT,
        likes_count INT DEFAULT 0,
        is_pinned TINYINT(1) DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query(`CREATE INDEX idx_discussions_quiz_q ON question_discussions(quiz_id, question_id);`); } catch { }
    try { await pool.query(`ALTER TABLE question_discussions ADD COLUMN image_url MEDIUMTEXT;`); } catch { }
    try { await pool.query(`ALTER TABLE question_discussions ADD COLUMN updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP;`); } catch { }

    // 3. Live Proctoring & Anti-Cheating Logs Table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS proctoring_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        session_id VARCHAR(100) NOT NULL,
        quiz_id VARCHAR(100) NOT NULL,
        candidate_name VARCHAR(150),
        candidate_email VARCHAR(150),
        violation_type VARCHAR(100) NOT NULL,
        details TEXT,
        snapshot_base64 LONGTEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query(`CREATE INDEX idx_proctoring_quiz ON proctoring_logs(quiz_id);`); } catch { }

    // 4. Permanent Activity Audit Logs Table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS activity_audit_logs (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        event_type VARCHAR(50) NOT NULL,
        severity VARCHAR(20) DEFAULT 'info',
        actor_name VARCHAR(150),
        actor_email VARCHAR(150),
        actor_role VARCHAR(50) DEFAULT 'student',
        action_title VARCHAR(255) NOT NULL,
        details_text TEXT,
        ip_address VARCHAR(50),
        created_at VARCHAR(100) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query(`CREATE INDEX idx_audit_created_at ON activity_audit_logs(created_at);`); } catch { }
    try { await pool.query(`CREATE INDEX idx_audit_event_type ON activity_audit_logs(event_type);`); } catch { }
    try { await pool.query(`CREATE INDEX idx_audit_severity ON activity_audit_logs(severity);`); } catch { }
    try { await pool.query(`CREATE INDEX idx_audit_actor_email ON activity_audit_logs(actor_email);`); } catch { }

    //5. Outgoing Email Templates and Broadcasts Tables
    await pool.query(`
      CREATE TABLE IF NOT EXISTS email_templates(
      id VARCHAR(50) PRIMARY KEY,
      template_name VARCHAR(100) NOT NULL,
      subject VARCHAR(255) NOT NULL,
      preheader VARCHAR(255) NULL,
      heading VARCHAR(255) NOT NULL,
      body_text TEXT NOT NULL,
      cta_text VARCHAR(100) DEFAULT '',
      cta_url VARCHAR(255) DEFAULT '/',
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`
    );
    try { await pool.query(`ALTER TABLE email_templates ADD COLUMN preheader VARCHAR(255) NULL AFTER subject`); } catch { }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS email_broadcasts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      subject VARCHAR(255) NOT NULL,
      message_body TEXT NOT NULL,
      target_audience VARCHAR(50) DEFAULT 'all',
      recipients_count INT DEFAULT 0,
      status VARCHAR(30) DEFAULT 'sent',
      scheduled_for VARCHAR(100) NULL,
      rich_payload_json LONGTEXT NULL,
      sent_at VARCHAR(100) NOT NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query(`ALTER TABLE email_broadcasts ADD COLUMN rich_payload_json LONGTEXT NULL AFTER scheduled_for`); } catch { }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS email_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        recipient_email VARCHAR(255) NOT NULL,
        recipient_name VARCHAR(255) NULL,
        email_type VARCHAR(50) NOT NULL,
        subject VARCHAR(255) NOT NULL,
        status ENUM('sent', 'failed') NOT NULL DEFAULT 'sent',
        error_message TEXT NULL,
        sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query(`CREATE INDEX idx_email_logs_status ON email_logs(status);`); } catch { }
    try { await pool.query(`CREATE INDEX idx_email_logs_type ON email_logs(email_type);`); } catch { }
    try { await pool.query(`CREATE INDEX idx_email_logs_recipient ON email_logs(recipient_email);`); } catch { }
    try { await pool.query(`CREATE INDEX idx_email_logs_sent_at ON email_logs(sent_at);`); } catch { }

    // 6. Seed Default Outgoing Email Templates (clean, spam-free, accurate routes, preheaders)
    await pool.query(`
      INSERT IGNORE INTO email_templates (id, template_name, subject, preheader, heading, body_text, cta_text, cta_url)
      VALUES
      (
        'new_exam_alert',
        'New Exam / Mock Test Alert',
        'New LIS Mock Test: {{quiz_title}}',
        '{{question_count}} MCQs · {{duration_minutes}} mins — Practice under NTA CBT conditions',
        '{{quiz_title}}',
        'Hello {{candidate_name}},\n\nA new timed CBT mock test, **{{quiz_title}}**, is now live on Evalnium. Attempt it under exam-hall timing to benchmark your accuracy and update your syllabus mastery.',
        'Start Mock Test',
        '/exam/{{quiz_id}}'
      ),
      (
        'candidate_notice',
        'General Announcement & Broadcast',
        'Update from Evalnium',
        'Important update for Evalnium LIS aspirants',
        'Update from Evalnium',
        'Hello {{candidate_name}},\n\n{{custom_message}}\n\nVisit your Evalnium dashboard anytime to track your progress, active LIS vacancies, and syllabus mastery.',
        'Open Evalnium',
        '/dashboard'
      ),
      (
        'otp_verification',
        'OTP Verification Code',
        'Your Evalnium verification code',
        'Use this 6-digit code within 5 minutes to verify your account',
        'Verification code',
        'Hello {{candidate_name}},\n\nEnter the 6-digit verification code below to confirm your Evalnium account:\n\n{{otp}}\n\nThis code expires in **5 minutes**. If you did not request this code, you can safely ignore this email.',
        '',
        ''
      ),
      (
        'exam_result',
        'Exam Result & Scorecard Release',
        'Your Scorecard: {{quiz_title}} ({{percentage}}%)',
        'Score: {{score}}/{{max_score}} ({{percentage}}%) · Review answers & Mistake Notebook',
        'Scorecard Released: {{quiz_title}}',
        'Hello {{candidate_name}},\n\nYour scorecard for **{{quiz_title}}** is now ready on Evalnium. Review your question-by-question answer key, explanations, and auto-saved Mistake Notebook entries.',
        'Review Answers & Scorecard',
        '/dashboard'
      ),
      (
        'welcome_onboarding',
        'Welcome & Quick-Start Guide',
        'Welcome to Evalnium — Start your LIS preparation',
        '32+ free NTA-style CBT mock tests, verified LIS jobs, and Mistake Notebook',
        'Welcome to Evalnium, {{candidate_name}}',
        'Thanks for joining Evalnium — a free CBT assessment and career portal built specifically for Library & Information Science (LIS) aspirants across India.\n\nHere are three quick ways to get the most out of your account right away:',
        'Explore Free Mock Tests',
        '/exams'
      ),
      (
        'streak_reminder',
        '7-Day Study & Consistency Reminder',
        'Keep your LIS preparation moving, {{candidate_name}}',
        '5 minutes of daily LIS practice keeps your UGC NET & KVS recall sharp',
        'Ready for a quick 5-minute LIS drill?',
        'Hello {{candidate_name}},\n\nIt has been a few days since your last session on Evalnium. Consistent short practice sessions build far stronger exam recall than last-minute cramming.\n\nAnswer today''s **Question of the Day** or clear a few items from your Mistake Notebook to restart your study streak.',
        'Resume Practice on Dashboard',
        '/dashboard'
      );
    `);

    // One-time safe v2 template migration: fixes broken /quiz/ & /login links, spam emojis,
    // OTP 10m->5m mismatch, and populates preheaders without overwriting future admin edits
    try {
      const [migRows] = await pool.query(
        "SELECT setting_value FROM system_settings WHERE setting_key = 'email_templates_v2_migrated' LIMIT 1"
      );
      if (!migRows || migRows.length === 0) {
        await pool.query(
          `UPDATE email_templates
           SET template_name = 'New Exam / Mock Test Alert',
               subject = 'New LIS Mock Test: {{quiz_title}}',
               preheader = '{{question_count}} MCQs · {{duration_minutes}} mins — Practice under NTA CBT conditions',
               heading = '{{quiz_title}}',
               body_text = 'Hello {{candidate_name}},\n\nA new timed CBT mock test, **{{quiz_title}}**, is now live on Evalnium. Attempt it under exam-hall timing to benchmark your accuracy and update your syllabus mastery.',
               cta_text = 'Start Mock Test',
               cta_url = '/exam/{{quiz_id}}'
           WHERE id = 'new_exam_alert'`
        );
        await pool.query(
          `UPDATE email_templates
           SET template_name = 'General Announcement & Broadcast',
               subject = 'Update from Evalnium',
               preheader = 'Important update for Evalnium LIS aspirants',
               heading = 'Update from Evalnium',
               body_text = 'Hello {{candidate_name}},\n\n{{custom_message}}\n\nVisit your Evalnium dashboard anytime to track your progress, active LIS vacancies, and syllabus mastery.',
               cta_text = 'Open Evalnium',
               cta_url = '/dashboard'
           WHERE id = 'candidate_notice'`
        );
        await pool.query(
          `UPDATE email_templates
           SET subject = 'Your Evalnium verification code',
               preheader = 'Use this 6-digit code within 5 minutes to verify your account',
               heading = 'Verification code',
               body_text = 'Hello {{candidate_name}},\n\nEnter the 6-digit verification code below to confirm your Evalnium account:\n\n{{otp}}\n\nThis code expires in **5 minutes**. If you did not request this code, you can safely ignore this email.',
               cta_text = '',
               cta_url = ''
           WHERE id = 'otp_verification'`
        );
        await pool.query(
          `UPDATE email_templates
           SET subject = 'Your Scorecard: {{quiz_title}} ({{percentage}}%)',
               preheader = 'Score: {{score}}/{{max_score}} ({{percentage}}%) · Review answers & Mistake Notebook',
               heading = 'Scorecard Released: {{quiz_title}}',
               body_text = 'Hello {{candidate_name}},\n\nYour scorecard for **{{quiz_title}}** is now ready on Evalnium. Review your question-by-question answer key, explanations, and auto-saved Mistake Notebook entries.',
               cta_text = 'Review Answers & Scorecard',
               cta_url = '/dashboard'
           WHERE id = 'exam_result'`
        );
        await pool.query(
          "INSERT INTO system_settings (setting_key, setting_value) VALUES ('email_templates_v2_migrated', 'true') ON DUPLICATE KEY UPDATE setting_value = 'true'"
        );
        invalidateEmailTemplateCache();
        console.log('✅ [EMAIL V2 MIGRATION] Upgraded live email_templates (fixed broken /quiz/ & /login CTAs, removed spam emojis, added preheaders, seeded Welcome & Streak templates).');
      }
    } catch (migErr) {
      console.warn('⚠️ [EMAIL V2 MIGRATION] Skipped:', migErr.message);
    }


    // Seed initial audit log if empty
    const [auditCountRows] = await pool.query('SELECT COUNT(*) as count FROM activity_audit_logs');
    if (auditCountRows[0].count === 0) {
      const nowIso = new Date().toISOString();
      await pool.query(`
        INSERT INTO activity_audit_logs (event_type, severity, actor_name, actor_email, actor_role, action_title, details_text, ip_address, created_at)
        VALUES 
        ('admin_action', 'success', 'Admin System', 'system@evalnium.com', 'admin', '🛡️ Evalnium Secure CBT Engine & MySQL Tables Initialized', 'Database verified with active indexes on results, quizzes, users, banners, and audit logs.', '127.0.0.1', ?),
        ('admin_action', 'info', 'Admin System', 'system@evalnium.com', 'admin', '🎯 All-India Mock Test Series Armed & Ready', 'NTA UGC NET Paper 1 and specialized assessment catalogs prepared for testing.', '127.0.0.1', ?)
      `, [nowIso, nowIso]);
    }

    // 1. Safe historical results sync (restores any missing exam_submit logs per exact attempt timestamp)
    try {
      const [unsyncedResults] = await pool.query(`
        SELECT r.* FROM results r 
        WHERE NOT EXISTS (
          SELECT 1 FROM activity_audit_logs a 
          WHERE a.actor_name = r.candidate_name 
            AND a.event_type = 'exam_submit' 
            AND a.action_title LIKE CONCAT('%', r.quiz_title, '%')
            AND LEFT(a.created_at, 19) = LEFT(r.attempted_at, 19)
        )
      `);
      if (unsyncedResults.length > 0) {
        for (const r of unsyncedResults) {
          const actionTitle = `🎯 Exam Completed: ${r.candidate_name} completed "${r.quiz_title}" (${r.percentage}%)`;
          const detailsText = `Result: ${r.score}/${r.max_score} (${r.percentage}%), Verdict: ${r.passed ? 'PASSED ✓' : 'FAILED ✗'}, Time Spent: ${r.time_spent_seconds || 0}s, Correct: ${r.correct_answers || 0}, Wrong: ${r.wrong_answers || 0}, Skipped: ${r.skipped_questions || 0}`;
          await pool.query(
            `INSERT INTO activity_audit_logs (event_type, severity, actor_name, actor_email, actor_role, action_title, details_text, ip_address, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              'exam_submit',
              r.passed ? 'success' : 'warning',
              r.candidate_name,
              r.candidate_email || null,
              'student',
              actionTitle,
              detailsText,
              '127.0.0.1',
              r.attempted_at
            ]
          );
        }
        console.log(`✅ Synced ${unsyncedResults.length} historical exam submissions to activity_audit_logs.`);
      }
    } catch (e) {
      console.warn('Sync results to audit logs skipped:', e.message);
    }

    // LIS Books, Syllabus & Study Resources Table (100% Admin-Controlled with One-Time Starter Seed)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS lis_resources (
        id VARCHAR(100) PRIMARY KEY,
        resource_type VARCHAR(40) NOT NULL DEFAULT 'book',
        title VARCHAR(255) NOT NULL,
        subtitle VARCHAR(255) DEFAULT NULL,
        exam_tag VARCHAR(120) DEFAULT 'UGC NET LIS',
        description TEXT,
        topics_json LONGTEXT DEFAULT NULL,
        external_url VARCHAR(500) DEFAULT NULL,
        image_url LONGTEXT DEFAULT NULL,
        linked_quiz_id VARCHAR(100) DEFAULT NULL,
        linked_quiz_ids_json LONGTEXT DEFAULT NULL,
        is_featured TINYINT(1) DEFAULT 0,
        is_published TINYINT(1) DEFAULT 1,
        sort_order INT DEFAULT 100,
        created_at VARCHAR(100),
        updated_at VARCHAR(100)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query(`CREATE INDEX idx_lis_resources_type_pub ON lis_resources(resource_type, is_published);`); } catch { }
    try { await pool.query(`ALTER TABLE lis_resources ADD COLUMN linked_quiz_ids_json LONGTEXT DEFAULT NULL;`); } catch { }

    // LIS Jobs, Internships, Notifications & Conferences Board
    await pool.query(`
      CREATE TABLE IF NOT EXISTS lis_jobs (
        id VARCHAR(100) PRIMARY KEY,
        slug VARCHAR(220) NOT NULL UNIQUE,
        category VARCHAR(40) NOT NULL DEFAULT 'govt_permanent',
        title VARCHAR(255) NOT NULL,
        organization VARCHAR(255) NOT NULL,
        organization_type VARCHAR(80) DEFAULT 'University',
        location VARCHAR(160) DEFAULT '',
        state VARCHAR(80) DEFAULT 'All India',
        advt_number VARCHAR(140) DEFAULT '',
        vacancies_count VARCHAR(60) DEFAULT '',
        qualification VARCHAR(180) DEFAULT '',
        pay_scale VARCHAR(140) DEFAULT '',
        application_fee VARCHAR(180) DEFAULT '',
        age_limit VARCHAR(80) DEFAULT '',
        application_mode VARCHAR(40) DEFAULT 'Online',
        posted_date VARCHAR(40) DEFAULT NULL,
        last_date VARCHAR(40) DEFAULT NULL,
        hard_copy_last_date VARCHAR(40) DEFAULT NULL,
        event_date VARCHAR(40) DEFAULT NULL,
        summary TEXT,
        eligibility_details TEXT,
        how_to_apply TEXT,
        apply_url VARCHAR(500) DEFAULT '',
        official_pdf_url VARCHAR(500) DEFAULT '',
        official_website_url VARCHAR(500) DEFAULT '',
        application_form_url VARCHAR(500) DEFAULT '',
        linked_quiz_id VARCHAR(100) DEFAULT '',
        is_featured TINYINT(1) NOT NULL DEFAULT 0,
        is_published TINYINT(1) NOT NULL DEFAULT 1,
        views_count INT NOT NULL DEFAULT 0,
        created_at VARCHAR(100),
        updated_at VARCHAR(100)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query(`CREATE INDEX idx_lis_jobs_pub_cat ON lis_jobs(is_published, category);`); } catch { }
    try { await pool.query(`CREATE INDEX idx_lis_jobs_last_date ON lis_jobs(last_date);`); } catch { }
    try { await pool.query(`CREATE INDEX idx_lis_jobs_state ON lis_jobs(state);`); } catch { }
    try { await pool.query(`ALTER TABLE lis_jobs ADD COLUMN country VARCHAR(80) DEFAULT 'India';`); } catch { }
    try { await pool.query(`ALTER TABLE lis_jobs ADD COLUMN posts_breakdown_json LONGTEXT DEFAULT NULL;`); } catch { }
    try { await pool.query(`ALTER TABLE lis_jobs ADD COLUMN fee_breakdown_json LONGTEXT DEFAULT NULL;`); } catch { }
    try { await pool.query(`ALTER TABLE lis_jobs ADD COLUMN selection_process VARCHAR(500) DEFAULT '';`); } catch { }
    try { await pool.query(`ALTER TABLE lis_jobs ADD COLUMN appointment_period VARCHAR(500) DEFAULT '';`); } catch { }
    try { await pool.query(`ALTER TABLE lis_jobs ADD COLUMN required_documents TEXT DEFAULT NULL;`); } catch { }
    try { await pool.query(`ALTER TABLE lis_jobs MODIFY COLUMN application_mode VARCHAR(255) DEFAULT 'Online';`); } catch { }
    try { await pool.query(`ALTER TABLE lis_jobs MODIFY COLUMN selection_process VARCHAR(500) DEFAULT '';`); } catch { }
    try { await pool.query(`ALTER TABLE lis_jobs MODIFY COLUMN appointment_period VARCHAR(500) DEFAULT '';`); } catch { }

    // Dynamic Admin-Managed Job Categories
    await pool.query(`
      CREATE TABLE IF NOT EXISTS lis_job_categories (
        slug VARCHAR(60) PRIMARY KEY,
        label VARCHAR(100) NOT NULL,
        short_label VARCHAR(60) NOT NULL,
        color VARCHAR(24) NOT NULL DEFAULT 'indigo',
        schema_type VARCHAR(30) NOT NULL DEFAULT 'JobPosting',
        sort_order INT DEFAULT 100,
        is_system TINYINT(1) DEFAULT 0,
        created_at VARCHAR(100)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try {
      const nowJobCat = new Date().toISOString();
      const defaultJobCats = [
        { slug: 'govt_permanent', label: 'Permanent / Govt', short_label: 'Permanent', color: 'indigo', schema_type: 'JobPosting', sort_order: 10 },
        { slug: 'trainee_internship', label: 'Trainee & Internships', short_label: 'Trainee', color: 'emerald', schema_type: 'JobPosting', sort_order: 20 },
        { slug: 'walkin_contract', label: 'Walk-in & Contract', short_label: 'Walk-in / Contract', color: 'amber', schema_type: 'JobPosting', sort_order: 30 },
        { slug: 'school_private', label: 'School & Private', short_label: 'School / Private', color: 'sky', schema_type: 'JobPosting', sort_order: 40 },
        { slug: 'exam_admission', label: 'Exams & Admissions', short_label: 'Exam / Admission', color: 'violet', schema_type: 'Notification', sort_order: 50 },
        { slug: 'admit_result', label: 'Admit Cards & Results', short_label: 'Admit / Result', color: 'rose', schema_type: 'Notification', sort_order: 55 },
        { slug: 'conference_event', label: 'Conferences & Events', short_label: 'Conference / Event', color: 'slate', schema_type: 'Event', sort_order: 60 },
      ];
      for (const jc of defaultJobCats) {
        await pool.query(
          `INSERT IGNORE INTO lis_job_categories (slug, label, short_label, color, schema_type, sort_order, is_system, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
          [jc.slug, jc.label, jc.short_label, jc.color, jc.schema_type, jc.sort_order, nowJobCat]
        );
      }
    } catch { }

    // Account-Synced Saved & Applied LIS Jobs (MySQL)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS lis_job_bookmarks (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_email VARCHAR(190) NOT NULL,
        user_name VARCHAR(160) DEFAULT '',
        job_id VARCHAR(100) NOT NULL,
        status VARCHAR(32) DEFAULT 'saved',
        created_at VARCHAR(100),
        UNIQUE KEY uq_lis_job_bm (user_email, job_id),
        INDEX idx_lis_job_bm_job (job_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try {
      await pool.query("ALTER TABLE lis_job_bookmarks ADD COLUMN status VARCHAR(32) DEFAULT 'saved'");
    } catch { }

    // Detailed Job Engagement Telemetry (Views, Outbound Link Clicks, Shares, Saves)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS lis_job_events (
        id INT AUTO_INCREMENT PRIMARY KEY,
        job_id VARCHAR(100) NOT NULL,
        event_type VARCHAR(40) NOT NULL,
        user_email VARCHAR(190) DEFAULT '',
        user_name VARCHAR(160) DEFAULT 'Visitor',
        user_role VARCHAR(30) DEFAULT 'visitor',
        device VARCHAR(120) DEFAULT '',
        ip_address VARCHAR(80) DEFAULT '',
        created_at VARCHAR(100),
        INDEX idx_lis_job_ev_job (job_id, event_type),
        INDEX idx_lis_job_ev_time (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // Dynamic Admin-Managed Resource Types (maps each custom type to one of 4 proven UI layouts)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS lis_resource_types (
        slug VARCHAR(60) PRIMARY KEY,
        label VARCHAR(100) NOT NULL,
        layout VARCHAR(30) NOT NULL DEFAULT 'full_cards',
        sort_order INT DEFAULT 100,
        is_system TINYINT(1) DEFAULT 0,
        created_at VARCHAR(100)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try {
      const nowTypes = new Date().toISOString();
      const defaultTypes = [
        { slug: 'syllabus', label: 'Syllabus', layout: 'split_explorer', sort_order: 10 },
        { slug: 'book', label: 'Books', layout: 'catalogue_grid', sort_order: 20 },
        { slug: 'notes', label: 'Notes & PDFs', layout: 'full_cards', sort_order: 30 },
        { slug: 'guide', label: 'Exam Guides', layout: 'full_cards', sort_order: 40 },
        { slug: 'faq', label: 'FAQs', layout: 'accordion', sort_order: 50 },
      ];
      for (const dt of defaultTypes) {
        await pool.query(
          `INSERT IGNORE INTO lis_resource_types (slug, label, layout, sort_order, is_system, created_at)
           VALUES (?, ?, ?, ?, 1, ?)`,
          [dt.slug, dt.label, dt.layout, dt.sort_order, nowTypes]
        );
      }

    // Feature #1: Global Admin-Managed Exam Countdowns & Student Custom Target Dates
    await pool.query(`
      CREATE TABLE IF NOT EXISTS exam_countdowns (
        id VARCHAR(64) PRIMARY KEY,
        title VARCHAR(180) NOT NULL,
        exam_code VARCHAR(60) DEFAULT '',
        target_date VARCHAR(20) NOT NULL,
        description VARCHAR(300) DEFAULT '',
        is_active TINYINT(1) DEFAULT 1,
        sort_order INT DEFAULT 100,
        created_at VARCHAR(100),
        updated_at VARCHAR(100)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_exam_countdowns (
        id VARCHAR(64) PRIMARY KEY,
        user_email VARCHAR(180) NOT NULL,
        user_name VARCHAR(150) DEFAULT '',
        title VARCHAR(180) NOT NULL,
        target_date VARCHAR(20) NOT NULL,
        notes VARCHAR(300) DEFAULT '',
        is_approved TINYINT(1) DEFAULT 1,
        created_at VARCHAR(100),
        updated_at VARCHAR(100),
        INDEX idx_uec_email (user_email),
        INDEX idx_uec_date (target_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    // Feature #5: Upcoming Live Tests Remind-Me Opt-Ins (with Admin Approval, Email Draft & Broadcast)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS exam_reminders (
        id VARCHAR(64) PRIMARY KEY,
        quiz_id VARCHAR(120) NOT NULL,
        quiz_title VARCHAR(255) NOT NULL,
        user_email VARCHAR(180) NOT NULL,
        user_name VARCHAR(150) DEFAULT '',
        scheduled_start VARCHAR(100) DEFAULT '',
        status VARCHAR(24) DEFAULT 'active',
        notified_at VARCHAR(100) DEFAULT NULL,
        created_at VARCHAR(100),
        UNIQUE KEY uniq_quiz_user (quiz_id, user_email),
        INDEX idx_er_quiz (quiz_id),
        INDEX idx_er_user (user_email)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    // P0 #2: Candidate Question Error / Wrong Answer Key Reports Queue
    await pool.query(`
      CREATE TABLE IF NOT EXISTS question_reports (
        id INT AUTO_INCREMENT PRIMARY KEY,
        quiz_id VARCHAR(120) NOT NULL,
        quiz_title VARCHAR(255) NOT NULL,
        question_id VARCHAR(120) NOT NULL,
        question_number INT DEFAULT 0,
        question_text_preview TEXT NULL,
        reported_by_email VARCHAR(255) NOT NULL,
        reported_by_name VARCHAR(255) DEFAULT 'Candidate',
        issue_type VARCHAR(60) NOT NULL DEFAULT 'wrong_answer_key',
        details TEXT NULL,
        status ENUM('open', 'reviewed', 'resolved', 'dismissed') NOT NULL DEFAULT 'open',
        admin_note TEXT NULL,
        resolved_by VARCHAR(120) NULL,
        resolved_at VARCHAR(60) NULL,
        created_at VARCHAR(60) NOT NULL,
        INDEX idx_qrep_status (status),
        INDEX idx_qrep_quiz (quiz_id),
        INDEX idx_qrep_user_q (reported_by_email, question_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    // P1 #3: LIS Free Tools Hub Usage Telemetry
    await pool.query(`
      CREATE TABLE IF NOT EXISTS lis_tool_events (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tool_id VARCHAR(60) NOT NULL,
        action_type VARCHAR(40) NOT NULL DEFAULT 'view',
        meta_summary VARCHAR(255) NULL,
        user_email VARCHAR(255) NULL,
        ip_address VARCHAR(80) NULL,
        created_at VARCHAR(60) NOT NULL,
        INDEX idx_tool_ev_tool (tool_id, created_at),
        INDEX idx_tool_ev_time (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    // P1 #4: Moderated Community LIS Job / Event / Admit Card Submissions
    await pool.query(`
      CREATE TABLE IF NOT EXISTS lis_job_submissions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        submitter_name VARCHAR(160) NOT NULL,
        submitter_email VARCHAR(255) NOT NULL,
        category VARCHAR(60) NOT NULL DEFAULT 'govt_permanent',
        title VARCHAR(255) NOT NULL,
        organization VARCHAR(255) NOT NULL,
        location VARCHAR(160) DEFAULT '',
        state VARCHAR(100) DEFAULT '',
        qualification VARCHAR(255) DEFAULT '',
        vacancies_count VARCHAR(80) DEFAULT '',
        last_date VARCHAR(40) DEFAULT '',
        official_url VARCHAR(500) DEFAULT '',
        pdf_url VARCHAR(500) DEFAULT '',
        notes TEXT NULL,
        status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
        published_job_id VARCHAR(120) NULL,
        admin_note TEXT NULL,
        ip_address VARCHAR(80) NULL,
        created_at VARCHAR(60) NOT NULL,
        reviewed_at VARCHAR(60) NULL,
        INDEX idx_ljs_status (status),
        INDEX idx_ljs_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try {
      const [[ecCnt]] = await pool.query('SELECT COUNT(*) AS cnt FROM exam_countdowns');
      if (Number(ecCnt?.cnt || 0) === 0) {
        const nowEc = new Date().toISOString();
        await pool.query(
          `INSERT IGNORE INTO exam_countdowns (id, title, exam_code, target_date, description, is_active, sort_order, created_at, updated_at)
           VALUES
           ('cd_ugc_net_2027', 'UGC NET LIS (Code 59) — June Cycle', 'UGC NET', '2027-06-18', 'NTA UGC NET Paper 1 + Paper 2 Library & Information Science', 1, 10, ?, ?),
           ('cd_kvs_lib_2027', 'KVS / NVS / DSSSB Librarian Exam', 'KVS/NVS', '2027-04-15', 'National School & Institutional Librarian Recruitment Exam', 1, 20, ?, ?)`,
          [nowEc, nowEc, nowEc, nowEc]
        );
      }
    } catch { /* ignore seed errors */ }
    } catch (rtErr) {
      console.warn('Default resource types seed skipped:', rtErr.message);
    }

    try {
      const [[{ cnt: existingResCount }]] = await pool.query('SELECT COUNT(*) AS cnt FROM lis_resources');
      if (Number(existingResCount) === 0) {
        const nowSeed = new Date().toISOString();
        const starterResources = [
          // UGC NET Paper-II Units 1–10
          { id: 'res_ugc_u1', resource_type: 'syllabus', title: 'Unit I: Data, Information, Knowledge & Wisdom', subtitle: 'UGC NET / JRF Paper II (Code 59)', exam_tag: 'UGC NET Unit 1', description: 'Foundations of Information Science, Information Life Cycle, Information Society, Knowledge Management, IPR, Copyright, and National Knowledge Commission.', topics: ['Data, Information, Knowledge & Wisdom (DIKW)', 'Information Transfer Cycle & Communication Models', 'Intellectual Property Rights (Copyright, Patents, Plagiarism)', 'Right to Information (RTI) Act & IT Act', 'National Knowledge Commission & Policy'], sort_order: 10, is_featured: 1 },
          { id: 'res_ugc_u2', resource_type: 'syllabus', title: 'Unit II: Historical Development of Libraries & Five Laws', subtitle: 'UGC NET / JRF Paper II (Code 59)', exam_tag: 'UGC NET Unit 2', description: 'Library legislation in India, Five Laws of Library Science by S.R. Ranganathan, Library Associations (ILA, IASLIC, IFLA, ALA), and LIS Education.', topics: ['Five Laws of Library Science & Implications', 'Library Legislation & Public Library Acts in India', 'National & International Associations (ILA, IASLIC, IFLA, ALA, CILIP)', 'UNESCO, RRRLF & Library Extension Services', 'Professional Ethics & Public Relations'], sort_order: 20, is_featured: 1 },
          { id: 'res_ugc_u3', resource_type: 'syllabus', title: 'Unit III: Information Sources (Primary, Secondary & Tertiary)', subtitle: 'UGC NET / JRF Paper II (Code 59)', exam_tag: 'UGC NET Unit 3', description: 'Categorization of documentary and non-documentary sources, reference sources (dictionaries, encyclopaedias, directories, almanacs), and electronic databases.', topics: ['Primary, Secondary & Tertiary Sources', 'Dictionaries, Encyclopaedias, Yearbooks & Biographical Sources', 'Bibliographical & Indexing/Abstracting Sources', 'Electronic Databases, Open Access Repositories & Institutional Archives', 'Evaluation of Reference & Web Sources'], sort_order: 30, is_featured: 0 },
          { id: 'res_ugc_u4', resource_type: 'syllabus', title: 'Unit IV: Community Information Services & Reference Service', subtitle: 'UGC NET / JRF Paper II (Code 59)', exam_tag: 'UGC NET Unit 4', description: 'Ready & Long-Range Reference Service, CAS, SDI, Alerting Services, Web 2.0/3.0, Library Consortia (e-ShodhSindhu, INFLIBNET, DELNET), and User Studies.', topics: ['Reference Service (Ready vs Long-Range)', 'CAS, SDI, Document Delivery & Translation Services', 'Web 2.0/3.0, Social Networking & Mobile Library Services', 'Resource Sharing & Consortia (INFLIBNET, DELNET, e-ShodhSindhu, OCLC)', 'Information Literacy & User Education Models'], sort_order: 40, is_featured: 0 },
          { id: 'res_ugc_u5', resource_type: 'syllabus', title: 'Unit V: Universe of Knowledge, Classification & Cataloguing', subtitle: 'UGC NET / JRF Paper II (Code 59)', exam_tag: 'UGC NET Unit 5', description: 'Modes of Formation of Subjects, Classification Schemes (CC, DDC, UDC), Cataloguing Standards (CCC, AACR-2, RDA, FRBR), Metadata (MARC 21, Dublin Core), and Indexing.', topics: ['Modes of Formation of Subjects', 'Colon Classification (CC), DDC & UDC', 'AACR-2, CCC, RDA, FRBR & ISBD', 'Metadata Standards: MARC 21, Dublin Core, MODS, METS, Z39.50', 'Indexing (PRECIS, POPSI, Chain Indexing) & Vocabulary Control (Thesaurus)'], sort_order: 50, is_featured: 1 },
          { id: 'res_ugc_u6', resource_type: 'syllabus', title: 'Unit VI: Management of Libraries & Information Centres', subtitle: 'UGC NET / JRF Paper II (Code 59)', exam_tag: 'UGC NET Unit 6', description: 'Management schools, HRM, Financial Management & Budgeting (PPBS, ZBB), Collection Development, Preservation, TQM, Six Sigma, SWOT, and Project Management (PERT/CPM).', topics: ['Principles & Schools of Management (Fayol, Taylor, Drucker)', 'Human Resource Management & Motivation Theories', 'Budgeting Methods: Line-Item, PPBS, ZBB, Formula', 'Collection Development, Weeding & Preservation', 'TQM, ISO 9000, Six Sigma, SWOT & PERT/CPM'], sort_order: 60, is_featured: 0 },
          { id: 'res_ugc_u7', resource_type: 'syllabus', title: 'Unit VII: Computer Technology & Networking', subtitle: 'UGC NET / JRF Paper II (Code 59)', exam_tag: 'UGC NET Unit 7', description: 'Computer hardware/software, OS, Character sets (ASCII, UNICODE), DBMS, Networking (LAN/WAN, OSI, TCP/IP), Internet protocols, Hypertext, and Data Security.', topics: ['Hardware, Software, Operating Systems & Open Source Software', 'Character Representation: ASCII, ISCII, UNICODE', 'Network Topologies, OSI Model & TCP/IP Protocols', 'DBMS, RDBMS, SQL & Cloud Computing', 'Cyber Security, Firewalls & Encryption'], sort_order: 70, is_featured: 0 },
          { id: 'res_ugc_u8', resource_type: 'syllabus', title: 'Unit VIII: Library Automation & Digital Libraries', subtitle: 'UGC NET / JRF Paper II (Code 59)', exam_tag: 'UGC NET Unit 8', description: 'ILS software (Koha, SOUL, NewGenLib), RFID & Barcode, Digitization, Digital Library Software (DSpace, Greenstone, EPrints), Ontology, Semantic Web, and AI in Libraries.', topics: ['Library Automation: Koha, SOUL, Evergreen, LibSys', 'Barcode, QR Code & RFID Technology in Libraries', 'Digital Library Software: DSpace, Greenstone, EPrints, Fedora', 'OAI-PMH, Institutional Repositories & Digital Preservation', 'Semantic Web, Linked Data, Big Data & AI in Libraries'], sort_order: 80, is_featured: 0 },
          { id: 'res_ugc_u9', resource_type: 'syllabus', title: 'Unit IX: Research Methodology & Bibliometrics', subtitle: 'UGC NET / JRF Paper II (Code 59)', exam_tag: 'UGC NET Unit 9', description: 'Research types, Hypothesis, Sampling, Data Collection, Statistical packages (SPSS), Citation Analysis, Bibliometrics, Scientometrics, Altmetrics, h-index, and Impact Factor.', topics: ['Types of Research, Research Design & Hypothesis Testing', 'Sampling Techniques & Data Collection Methods', 'Bibliometrics, Scientometrics, Webometrics & Altmetrics', 'Laws: Lotka, Bradford & Zipf Laws', 'Impact Factor, h-index, i10-index, Citation Styles (APA, MLA, Chicago)'], sort_order: 90, is_featured: 0 },
          { id: 'res_ugc_u10', resource_type: 'syllabus', title: 'Unit X: Academic, Public, Special & National Libraries', subtitle: 'UGC NET / JRF Paper II (Code 59)', exam_tag: 'UGC NET Unit 10', description: 'Role and governance of Academic (School, College, University), Public, Special (DRDO, CSIR, ICAR, Medical, Law), and National Libraries (National Library of India, LC, British Library).', topics: ['Academic Libraries: UGC Committees & NAAC Standards', 'Public Libraries & RRRLF Initiatives', 'Special Libraries: NIScPR, DESIDOC, NASSDOC, SENDOC', 'National Library of India (Kolkata), Library of Congress, British Library', 'Libraries for Differently Abled & Digital Inclusion'], sort_order: 100, is_featured: 0 },
          // KVS / NVS / SET Guide
          { id: 'res_guide_kvs', resource_type: 'guide', title: 'KVS & NVS Librarian Complete Exam Syllabus & Strategy', subtitle: 'Kendriya Vidyalaya & Navodaya Vidyalaya Recruitment', exam_tag: 'KVS / NVS Librarian', description: 'Focused 6-unit recruitment syllabus covering Foundation of LIS, Knowledge Organization (DDC/CC/AACR2), IT Basics & Library Automation (Koha/SOUL), Library Management, Information Sources & Services, and School Library Users.', topics: ['Foundation of Library & Information Science + Five Laws', 'Classification (DDC 19th–23rd Ed., CC) & Cataloguing (AACR-2, MARC 21)', 'Library Automation, Barcode/RFID & E-Resources', 'Management of School Libraries, Stock Verification & Budgeting', 'Reference Sources, CAS/SDI & Information Literacy'], sort_order: 110, is_featured: 1 },
          // Classic Standard LIS Books
          { id: 'res_book_ranganathan_5laws', resource_type: 'book', title: 'The Five Laws of Library Science', subtitle: 'S.R. Ranganathan', exam_tag: 'UGC NET / KVS / BLIS', description: 'The foundational classic of Library & Information Science — essential for Unit II, library philosophy, legislation, and conceptual MCQs across every LIS exam in India.', topics: ['All Five Laws & their Modern Digital Implications', 'Library Legislation & Public Library Movement', 'Core Concept Builder for UGC NET & Interviews'], sort_order: 210, is_featured: 1 },
          { id: 'res_book_krishan_class', resource_type: 'book', title: 'Theory of Classification', subtitle: 'Krishan Kumar', exam_tag: 'UGC NET Unit 5 / MLIS', description: 'Most widely recommended textbook for Knowledge Organization: Modes of Formation of Subjects, Canons, Facet Analysis (PMEST), CC, DDC, and UDC.', topics: ['Universe of Subjects & Modes of Formation', 'Canons & Postulates of Classification', 'Comparative Study of CC, DDC & UDC'], sort_order: 220, is_featured: 1 },
          { id: 'res_book_krishan_ref', resource_type: 'book', title: 'Reference Service', subtitle: 'Krishan Kumar', exam_tag: 'UGC NET Unit 3 & 4', description: 'Comprehensive guide to Ready & Long-Range Reference Service, Reference Sources, Indexing/Abstracting services, and User Studies.', topics: ['Types of Reference Sources & Evaluation Criteria', 'CAS, SDI & Bibliographical Services', 'Reference Interview & User Education'], sort_order: 230, is_featured: 0 },
          { id: 'res_book_psg_kumar', resource_type: 'book', title: 'Foundations of Library and Information Science', subtitle: 'P.S.G. Kumar', exam_tag: 'UGC NET / SET / BLIS', description: 'Structured, syllabus-aligned reference covering Library Movement in India, Associations, Information Society, IPR, and LIS Profession.', topics: ['History of Libraries in India & Abroad', 'Library Acts, Associations & National Agencies', 'Information Science & Knowledge Society'], sort_order: 240, is_featured: 0 },
          { id: 'res_book_ignou', resource_type: 'notes', title: 'IGNOU BLIS & MLIS Self-Learning Material (eGyanKosh)', subtitle: 'Indira Gandhi National Open University (Free Official PDFs)', exam_tag: 'UGC NET / KVS / BLIS / MLIS', description: 'Authentic, free, and exam-oriented unit-wise PDFs directly from IGNOU eGyanKosh covering Classification, Cataloguing, ICT, Research Methodology, and Library Management.', topics: ['Free Official Unit-wise PDFs on eGyanKosh', 'Best Base Material for UGC NET Paper II & KVS/NVS', 'Clear Definitions & Solved Examples'], external_url: 'https://egyankosh.ac.in/', sort_order: 250, is_featured: 1 },
          // High-Search FAQs
          { id: 'res_faq_1', resource_type: 'faq', title: 'Which are the best books for UGC NET Library and Information Science (Paper II)?', subtitle: 'UGC NET Preparation FAQ', exam_tag: 'UGC NET LIS', description: 'Start with IGNOU BLIS & MLIS study material (eGyanKosh) for syllabus coverage, S.R. Ranganathan (Five Laws), Krishan Kumar (Theory of Classification & Reference Service), P.S.G. Kumar (Foundations), and practice daily NTA-style CBT previous year papers (PYQs) on Evalnium.', topics: [], sort_order: 310, is_featured: 0 },
          { id: 'res_faq_2', resource_type: 'faq', title: 'How can I practice free NTA-style CBT mock tests for UGC NET & KVS Librarian?', subtitle: 'Evalnium CBT FAQ', exam_tag: 'KVS / NVS / UGC NET', description: 'Evalnium provides free bilingual (English & Hindi) Computer-Based Test simulations with question palettes, negative marking, sectional/full timers, All-India leaderboards, and instant explanations for UGC NET LIS, KVS/NVS Librarian, and SET exams.', topics: [], sort_order: 320, is_featured: 0 },
          { id: 'res_faq_3', resource_type: 'faq', title: 'Is IGNOU MLIS study material enough for KVS, NVS, and University Librarian exams?', subtitle: 'Study Strategy FAQ', exam_tag: 'KVS / NVS Librarian', description: 'IGNOU BLIS & MLIS notes cover almost 80–85% of the theoretical syllabus cleanly. Combine them with recent ICT/Digital Library updates (Koha, DSpace, RDA, MARC 21, AI in Libraries) and timed MCQ practice on Evalnium for top scores.', topics: [], sort_order: 330, is_featured: 0 }
        ];

        for (const item of starterResources) {
          await pool.query(
            `INSERT INTO lis_resources (
              id, resource_type, title, subtitle, exam_tag, description, topics_json, external_url, image_url, linked_quiz_id, is_featured, is_published, sort_order, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
            [
              item.id,
              item.resource_type,
              item.title,
              item.subtitle || null,
              item.exam_tag || 'UGC NET LIS',
              item.description || '',
              JSON.stringify(item.topics || []),
              item.external_url || null,
              null,
              null,
              item.is_featured ? 1 : 0,
              item.sort_order || 100,
              nowSeed,
              nowSeed
            ]
          );
        }
        console.log(`✅ Seeded ${starterResources.length} starter LIS Books, Syllabus Units & FAQs into lis_resources.`);
      }

      // One-time seed for UGC NET Paper I (Units 1–10) if not yet present in lis_resources (100% Admin-editable)
      const [[{ cnt: paper1Count }]] = await pool.query(
        `SELECT COUNT(*) AS cnt FROM lis_resources WHERE resource_type = 'syllabus' AND LOWER(COALESCE(subtitle, '')) LIKE '%paper i%' AND LOWER(COALESCE(subtitle, '')) NOT LIKE '%paper ii%'`
      );
      if (Number(paper1Count) === 0) {
        const nowP1 = new Date().toISOString();
        const paper1Units = [
          { id: 'res_ugc_p1_u1', title: 'Unit I: Teaching Aptitude', description: 'Concept, objectives, and levels of teaching (Memory, Understanding, Reflective), learner characteristics, factors affecting teaching, methods of teaching (SWAYAM, SWAYAMPRABHA, MOOCs), and evaluation systems (CBCS, CBT).', topics: ['Teaching: Concept, Objectives & Levels (Memory, Understanding, Reflective)', 'Learner Characteristics (Adolescent & Adult Learners)', 'Methods of Teaching: Teacher-centred vs Learner-centred, SWAYAM & MOOCs', 'Teaching Support Systems (Traditional, Modern & ICT-based)', 'Evaluation Systems: Elements, Types & Choice Based Credit System (CBCS)'], sort_order: 11 },
          { id: 'res_ugc_p1_u2', title: 'Unit II: Research Aptitude', description: 'Meaning, types, and characteristics of research, positivism & post-positivism, methods of research, steps of research, thesis/article writing format, ICT in research, and research ethics.', topics: ['Research: Meaning, Types & Positivist / Post-positivist Approaches', 'Methods: Experimental, Descriptive, Historical, Qualitative & Quantitative', 'Steps of Research & Hypothesis Formulation', 'Thesis & Article Writing: Format & Referencing Styles (APA, MLA)', 'Application of ICT in Research & Research Ethics'], sort_order: 12 },
          { id: 'res_ugc_p1_u3', title: 'Unit III: Comprehension', description: 'Reading comprehension passages followed by factual, inferential, and analytical questions testing speed and accuracy.', topics: ['Reading Unseen Academic Passages', 'Identifying Main Idea, Tone & Author Intent', 'Inference & Fact-based MCQ Practice'], sort_order: 13 },
          { id: 'res_ugc_p1_u4', title: 'Unit IV: Communication', description: 'Meaning, types, and characteristics of communication, verbal & non-verbal, inter-cultural & classroom communication, barriers to effective communication, and mass-media & society.', topics: ['Communication: Meaning, Types & Characteristics', 'Effective Communication: Verbal, Non-verbal & Classroom Communication', 'Barriers to Effective Communication', 'Mass-Media & Society'], sort_order: 14 },
          { id: 'res_ugc_p1_u5', title: 'Unit V: Mathematical Reasoning & Aptitude', description: 'Types of reasoning, number series, letter series, codes & relationships, and mathematical aptitude (fractions, time & distance, ratio & proportion, percentage, profit & loss, interest, averages).', topics: ['Number Series, Letter Series, Coding-Decoding & Blood Relations', 'Percentage, Ratio, Proportion & Averages', 'Profit & Loss, Simple & Compound Interest, Discounting', 'Time, Speed, Distance & Fractions'], sort_order: 15 },
          { id: 'res_ugc_p1_u6', title: 'Unit VI: Logical Reasoning', description: 'Structure of arguments, mood and figure, formal & informal fallacies, square of opposition, deductive & inductive reasoning, Venn diagrams, and Indian Logic (Pramanas & Hetvabhasas).', topics: ['Structure of Arguments, Mood, Figure & Fallacies', 'Classical Square of Opposition & Venn Diagrams', 'Deductive & Inductive Reasoning, Analogies', 'Indian Logic: Pramanas (Pratyaksha, Anumana, Upamana, Shabda, Arthapatti, Anupalabdhi)', 'Structure & Kinds of Anumana, Vyapti & Hetvabhasas'], sort_order: 16 },
          { id: 'res_ugc_p1_u7', title: 'Unit VII: Data Interpretation', description: 'Sources, acquisition, and classification of data; quantitative and qualitative data; graphical representation (bar charts, histograms, pie charts, tables, line charts) and data governance.', topics: ['Tables, Bar Charts, Pie Charts & Line Graphs', 'Percentage Change, Ratio & Average Calculations from Tables', 'Qualitative vs Quantitative Data & Data Governance'], sort_order: 17 },
          { id: 'res_ugc_p1_u8', title: 'Unit VIII: Information & Communication Technology (ICT)', description: 'General abbreviations and terminology, basics of Internet, Intranet, Email, Audio & Video-conferencing, digital initiatives in higher education, and ICT & Governance.', topics: ['ICT General Abbreviations, Memory Units & Terminology', 'Basics of Internet, Intranet, Email & Video-conferencing', 'Digital Initiatives in Higher Education (SWAYAM, NDLI, e-PG Pathshala, NAD)', 'ICT & E-Governance'], sort_order: 18 },
          { id: 'res_ugc_p1_u9', title: 'Unit IX: People, Development & Environment', description: 'MDGs & SDGs, human-environment interaction, environmental issues (air/water/soil/noise pollution, climate change), natural hazards, and Environmental Protection Act, Rio Summit, Kyoto, Paris Agreement, ISA.', topics: ['Millennium Development Goals (MDGs) & Sustainable Development Goals (SDGs)', 'Pollution Types, Climate Change & Renewable Energy Resources', 'Natural Hazards, Disasters & Mitigation Strategies', 'Environmental Protection Act (1986), NAPCC, Montreal & Kyoto Protocols, Paris Agreement, ISA'], sort_order: 19 },
          { id: 'res_ugc_p1_u10', title: 'Unit X: Higher Education System', description: 'Institutions of higher learning in ancient India, evolution post-independence, Oriental/Conventional/Non-conventional learning, UGC/NAAC/AICTE, NEP 2020, value & environmental education, and governance/polity.', topics: ['Ancient Indian Universities (Takshashila, Nalanda, Vikramashila)', 'Post-Independence Committees (Radhakrishnan, Kothari) & Regulatory Bodies (UGC, NAAC, AICTE)', 'National Education Policy (NEP 2020) & Skill-Based Education', 'Policies, Governance & Administration in Higher Education'], sort_order: 20 }
        ];
        for (const u of paper1Units) {
          await pool.query(
            `INSERT IGNORE INTO lis_resources (
              id, resource_type, title, subtitle, exam_tag, description, topics_json, external_url, image_url, linked_quiz_id, is_featured, is_published, sort_order, created_at, updated_at
            ) VALUES (?, 'syllabus', ?, 'UGC NET Paper I (General)', 'UGC NET Paper I', ?, ?, NULL, NULL, NULL, 0, 1, ?, ?, ?)`,
            [u.id, u.title, u.description, JSON.stringify(u.topics), u.sort_order, nowP1, nowP1]
          );
        }
        console.log(`✅ Seeded ${paper1Units.length} UGC NET Paper I syllabus units into lis_resources.`);
      }

      // One-time seed for additional high-search LIS FAQs if fewer than 4 FAQs exist
      const [[{ cnt: faqCount }]] = await pool.query(`SELECT COUNT(*) AS cnt FROM lis_resources WHERE resource_type = 'faq'`);
      if (Number(faqCount) <= 3) {
        const nowFaq = new Date().toISOString();
        const extraFaqs = [
          { id: 'res_faq_4', exam_tag: 'UGC NET Paper I', title: 'What is the exam pattern and marking scheme for UGC NET Paper I and Paper II (LIS)?', description: 'UGC NET is a 3-hour single-session CBT exam with zero negative marking. Paper I has 50 MCQs (100 marks) testing Teaching & Research Aptitude, and Paper II (Library & Information Science, Code 59) has 100 MCQs (200 marks) — total 150 questions for 300 marks.', sort_order: 340 },
          { id: 'res_faq_5', exam_tag: 'UGC NET LIS', title: 'Which units carry the highest weightage in UGC NET Library & Information Science?', description: 'Unit V (Classification, Cataloguing, RDA, MARC 21, Indexing), Unit VIII (Library Automation, Koha, DSpace, Digital Libraries), Unit IX (Research Methodology & Bibliometrics), and Unit II (Five Laws & Library Legislation) consistently contribute the highest share of Paper II questions.', sort_order: 350 },
          { id: 'res_faq_6', exam_tag: 'KVS / NVS Librarian', title: 'What is the eligibility criteria for KVS and NVS Librarian recruitment?', description: 'Candidates generally need a Bachelor’s Degree in Library Science (BLIS) OR a Graduation degree with a 1-year Diploma in Library Science from a recognized institution, along with working knowledge of Hindi, English, and Computer Applications.', sort_order: 360 },
          { id: 'res_faq_7', exam_tag: 'BLIS / MLIS', title: 'How should a BLIS or MLIS student start preparing for UGC NET JRF?', description: 'Begin by mapping your MLIS coursework to the 10 UGC NET Paper II units, read IGNOU eGyanKosh blocks alongside standard texts (Ranganathan & Krishan Kumar), solve the last 10 years of PYQs topic-wise on Evalnium, and take weekly full-length timed CBT mocks.', sort_order: 370 },
          { id: 'res_faq_8', exam_tag: 'UGC NET LIS', title: 'Are Evalnium mock tests and practice certificates completely free?', description: 'Yes. All core Daily Quizzes, UGC NET PYQ papers, KVS/NVS Librarian mock tests, All-India leaderboards, doubt discussions, and practice merit certificates on Evalnium are free for LIS aspirants.', sort_order: 380 }
        ];
        for (const f of extraFaqs) {
          await pool.query(
            `INSERT IGNORE INTO lis_resources (
              id, resource_type, title, subtitle, exam_tag, description, topics_json, external_url, image_url, linked_quiz_id, is_featured, is_published, sort_order, created_at, updated_at
            ) VALUES (?, 'faq', ?, '', ?, ?, '[]', NULL, NULL, NULL, 0, 1, ?, ?, ?)`,
            [f.id, f.title, f.exam_tag, f.description, f.sort_order, nowFaq, nowFaq]
          );
        }
        console.log(`✅ Seeded ${extraFaqs.length} additional LIS FAQs into lis_resources.`);
      }
    } catch (seedErr) {
      console.warn('LIS resources starter seed skipped:', seedErr.message);
    }

    // Additional performance indexes (each created independently so one existing index never blocks the rest)
    const performanceIndexes = [
      ['idx_results_candidate_email', 'results', '(candidate_email)'],
      ['idx_results_quiz_email', 'results', '(quiz_id, candidate_email)'],
      ['idx_results_rank', 'results', '(percentage, time_spent_seconds)'],
      ['idx_results_attempted_at', 'results', '(attempted_at)'],
      ['idx_quizzes_pub_created', 'quizzes', '(is_published, created_at)'],
      ['idx_questions_quiz_id', 'questions', '(quiz_id)'],
      ['idx_options_question_id', 'options', '(question_id)'],
      ['idx_announcements_created', 'announcements', '(created_at)'],
      ['idx_audit_type_created', 'activity_audit_logs', '(event_type, created_at)'],
      ['idx_audit_severity_created', 'activity_audit_logs', '(severity, created_at)'],
      ['idx_visitor_email', 'visitor_logs', '(candidate_email)'],
      ['idx_proctoring_quiz_email', 'proctoring_logs', '(quiz_id, candidate_email, id)'],
    ];
    for (const [indexName, tableName, columns] of performanceIndexes) {
      try {
        const [existingIdx] = await pool.query(
          'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
          [tableName, indexName]
        );
        if (existingIdx.length === 0) {
          await pool.query(`CREATE INDEX ${indexName} ON ${tableName}${columns}`);
          console.log(`✅ Created performance index ${indexName} on ${tableName}${columns}`);
        }
      } catch (idxErr) {
        // Table may not exist yet on very first boot (it is created further below); retried on next start
        if (idxErr?.code !== 'ER_NO_SUCH_TABLE') {
          console.warn(`⚠️ Could not create index ${indexName}: ${idxErr.message}`);
        }
      }
    }

    // Normalize stored candidate emails once so equality lookups can use idx_results_candidate_email
    // (the column collation is case-insensitive, so only stray whitespace/case needs cleanup).
    try {
      await pool.query(
        `UPDATE results SET candidate_email = LOWER(TRIM(candidate_email))
         WHERE candidate_email IS NOT NULL AND BINARY candidate_email <> BINARY LOWER(TRIM(candidate_email))`
      );
    } catch { }
    console.log(`✅ All MySQL Database Tables & Indexes (Banners, Discussions, Proctoring, Audit Logs, LIS Resources) Verified & Ready!`);

    // Ensure existing submissions for No-Cutoff (0%) Practice quizzes are never marked failed
    try {
      await pool.query(
        'UPDATE results r INNER JOIN quizzes q ON r.quiz_id = q.id SET r.passed = 1 WHERE q.passing_percentage = 0 AND r.passed = 0'
      );
    } catch { }

    // Automated periodic check for scheduled result announcement releases
    setInterval(async () => {
      if (!pool) return;
      try {
        const [dueQuizzes] = await pool.query(
          'SELECT id, title, result_announcement_datetime, auto_email_results FROM quizzes WHERE result_announcement_datetime IS NOT NULL AND result_announcement_datetime != "" AND (result_emails_sent IS NULL OR result_emails_sent = 0)'
        );

        const now = Date.now();
        for (const q of dueQuizzes) {
          const scheduledTime = parseISTDateMs(q.result_announcement_datetime);
          if (!isNaN(scheduledTime) && now >= scheduledTime) {
            await pool.query('UPDATE quizzes SET result_emails_sent = 1 WHERE id = ?', [q.id]);

            if (q.auto_email_results === 0 || q.auto_email_results === false) {
              console.log(`[Auto-Result-Announce] Quiz ${q.id} ("${q.title}") announced on portal. Auto-email toggle is disabled; skipped mass scorecard email.`);
              continue;
            }

            const [results] = await pool.query(
              'SELECT DISTINCT candidate_email, candidate_name, score, max_score, percentage, passed, attempted_at FROM results WHERE quiz_id = ? AND candidate_email IS NOT NULL AND candidate_email != "" ORDER BY attempted_at DESC',
              [q.id]
            );

            if (results.length > 0) {
              const candidatesMap = new Map();
              for (const r of results) {
                const email = String(r.candidate_email).toLowerCase().trim();
                if (!candidatesMap.has(email)) candidatesMap.set(email, r);
              }

              const candidates = Array.from(candidatesMap.values());
              const appUrl = (process.env.APP_URL || process.env.FRONTEND_URL || 'https://evalnium.com').replace(/\/+$/, '');

              for (const cand of candidates) {
                try {
                  await sendTemplatedEmail({
                    to: cand.candidate_email,
                    templateId: 'exam_result',
                    templateData: {
                      candidate_name: cand.candidate_name || 'Candidate',
                      quiz_title: q.title,
                      score: cand.score,
                      max_score: cand.max_score,
                      percentage: cand.percentage,
                      result_status: cand.passed ? 'PASSED' : 'NEEDS REVIEW'
                    },
                    fallbackSubject: `Your Scorecard: ${q.title} (${cand.percentage}%)`,
                    fallbackPreheader: `Score: ${cand.score}/${cand.max_score} (${cand.percentage}%) · Review answers & Mistake Notebook`,
                    fallbackHeading: `Scorecard Released: ${q.title}`,
                    fallbackBody: `Hello ${cand.candidate_name || 'Candidate'},\n\nYour scorecard for **${q.title}** is now ready on Evalnium. Review your question-by-question answer key, explanations, and Mistake Notebook.`,
                    fallbackCtaText: 'Review Answers & Scorecard',
                    fallbackCtaUrl: `${appUrl}/dashboard`
                  });
                  await new Promise(resolve => setTimeout(resolve, 80));
                } catch (mailErr) {
                  console.error(`Auto result dispatch failed for ${cand.candidate_email}:`, mailErr.message);
                }
              }
              console.log(`[AUTO RESULT ANNOUNCEMENT] Dispatched scorecard emails to ${candidates.length} candidates for "${q.title}".`);
            }
          }
        }
      } catch (err) {
        console.error('[AUTO RESULT DISPATCH ERROR]:', err.message);
      }
    }, 5 * 60 * 1000);
    dbInitialized = true;
  } catch (err) {
    console.error('❌ Failed to initialize MySQL Database:', err.code || err.message || err);
    if (retryCount < 24) {
      const delayMs = 5000;
      console.log(`🔄 Retrying MySQL initialization in ${delayMs / 1000}s (attempt ${retryCount + 1}/24)...`);
      setTimeout(() => initDatabase(retryCount + 1), delayMs);
    }
  }
}

async function syncCandidatesToUsersTable() {
  try {
    const [results] = await pool.query(`
      SELECT candidate_name, candidate_email, MIN(attempted_at) as first_attempt 
      FROM results 
      WHERE candidate_name IS NOT NULL AND candidate_name != ''
      GROUP BY candidate_name, candidate_email
    `);

    for (const r of results) {
      const name = r.candidate_name.trim();
      let email = (r.candidate_email || '').trim().toLowerCase();

      if (!email || email === 'not provided') {
        const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '');
        email = `${slug || 'candidate'}@evalnium.app`;
        await pool.query('UPDATE results SET candidate_email = ? WHERE candidate_name = ? AND (candidate_email IS NULL OR candidate_email = "" OR candidate_email = "Not Provided")', [email, name]);
      }

      const uid = `usr_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
      const createdAt = r.first_attempt || new Date().toISOString();

      await pool.query(`
        INSERT INTO users (uid, name, email, role, created_at)
        VALUES (?, ?, ?, 'candidate', ?)
        ON DUPLICATE KEY UPDATE name = VALUES(name)
      `, [uid, name, email, createdAt]);
    }
    await pool.query(`
      UPDATE results r
      INNER JOIN quizzes q ON r.quiz_id = q.id
      SET r.topic = q.topic, r.quiz_title = q.title
      WHERE COALESCE(r.topic, '') <> COALESCE(q.topic, '')
         OR COALESCE(r.quiz_title, '') <> COALESCE(q.title, '')
    `);
    console.log(`✅ Candidates auto-synced to users table.`);
  } catch (err) {
    console.error('Failed to sync candidates to users table:', err.message);
  }
}

initDatabase();

// STRICT ROLE SEGREGATION & SESSION SANITIZATION MIDDLEWARE
// Ensures ordinary candidates/students can NEVER inherit or hold administrative privileges
const CANDIDATE_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const ACTIVE_EXAM_GRACE_MS = 6 * 60 * 60 * 1000;

function isCandidateSessionExpiredOrInvalid(session, dbRow, allowExamGrace = false) {
  if (!session || !session.uid || !session.sessionToken || !session.issuedAt) return true;
  if (dbRow?.active_session_token && session.sessionToken !== dbRow.active_session_token) return true;
  const maxAge = allowExamGrace
    ? CANDIDATE_SESSION_MAX_AGE_MS + ACTIVE_EXAM_GRACE_MS
    : CANDIDATE_SESSION_MAX_AGE_MS;
  if (Date.now() - Number(session.issuedAt) > maxAge) return true;
  return false;
}

// Short-lived per-uid session row cache: avoids a users-table round-trip on every /api/* request.
// A cache hit is only trusted when the cookie's sessionToken matches the cached token, so a fresh
// login on a new device always re-validates against MySQL immediately.
const sessionUserCache = new Map();
const SESSION_USER_CACHE_TTL_MS = 10 * 1000;
const SESSION_USER_CACHE_MAX = 5000;

function invalidateSessionUserCache(uid) {
  if (uid) sessionUserCache.delete(uid);
  else sessionUserCache.clear();
}

async function loadSessionUserRow(session) {
  const hit = sessionUserCache.get(session.uid);
  if (
    hit &&
    Date.now() - hit.at < SESSION_USER_CACHE_TTL_MS &&
    hit.row &&
    hit.row.active_session_token === session.sessionToken
  ) {
    return hit.row;
  }
  const [rows] = await pool.query('SELECT uid, name, email, role, active_session_token FROM users WHERE uid = ?', [session.uid]);
  const row = rows.length > 0 ? rows[0] : null;
  if (row) {
    if (sessionUserCache.size >= SESSION_USER_CACHE_MAX) {
      const oldestKey = sessionUserCache.keys().next().value;
      if (oldestKey) sessionUserCache.delete(oldestKey);
    }
    sessionUserCache.set(session.uid, { row, at: Date.now() });
  } else {
    sessionUserCache.delete(session.uid);
  }
  return row;
}

setInterval(() => {
  const now = Date.now();
  for (const [uid, entry] of sessionUserCache.entries()) {
    if (now - entry.at > SESSION_USER_CACHE_TTL_MS) sessionUserCache.delete(uid);
  }
}, 60 * 1000).unref();

app.use(async (req, res, next) => {
  if (!req.path.startsWith('/api/')) {
    return next();
  }
  const sessionCookie = req.signedCookies?.evalnium_session;
  if (sessionCookie) {
    try {
      const session = JSON.parse(sessionCookie);
      if (session?.uid && pool) {
        const dbRow = await loadSessionUserRow(session);
        const rows = dbRow ? [dbRow] : [];
        if (rows.length === 0) {
          // Account no longer exists (deleted by admin) -> revoke the orphaned session cookie
          delete req.signedCookies.evalnium_session;
          if (req.cookies) delete req.cookies.evalnium_session;
          res.clearCookie('evalnium_session', { path: '/' });
          req.sessionRevoked = true;
        } else {
          const allowExamGrace =
            req.path === '/api/results' ||
            req.path === '/api/sessions/heartbeat' ||
            (req.path === '/api/site/heartbeat' && Boolean(req.body?.inActiveExam));
          // Enforce 12-hour max session age (with active-exam grace so students never get logged out mid-exam),
          // issuedAt presence (revokes legacy cookies), and single-device token
          if (isCandidateSessionExpiredOrInvalid(session, rows[0], allowExamGrace)) {
            delete req.signedCookies.evalnium_session;
            if (req.cookies) delete req.cookies.evalnium_session;
            res.clearCookie('evalnium_session', { path: '/' });
            req.sessionRevoked = true;
          } else {
            req.candidateUser = rows[0];
            // If the user in DB is NOT an admin, forcefully wipe and ignore any admin session cookie
            if (rows[0].role !== 'admin') {
              if (req.signedCookies?.evalnium_admin_session) {
                delete req.signedCookies.evalnium_admin_session;
                if (req.cookies) delete req.cookies.evalnium_admin_session;
                res.clearCookie('evalnium_admin_session', { path: '/' });
              }
            }
          }
        }
      } else if (session?.uid && !pool) {
        // Database not ready yet: fall back to signed-cookie trust (prior behaviour) instead of logging users out
        req.sessionCheckFailed = true;
      }
    } catch {
      // Transient DB failure (or malformed cookie). Do not force-logout on transient errors.
      req.sessionCheckFailed = true;
      if (req.signedCookies?.evalnium_admin_session) {
        delete req.signedCookies.evalnium_admin_session;
        if (req.cookies) delete req.cookies.evalnium_admin_session;
        res.clearCookie('evalnium_admin_session', { path: '/' });
      }
    }
  }
  next();
});

// ==========================================
// COMPREHENSIVE DIAGNOSTIC LOGGING & TELEMETRY
// ==========================================
function describeDevice(req) {
  const ua = String(req?.headers?.['user-agent'] || '');
  if (!ua) return 'Unknown Device';
  let os = 'Other OS';
  if (/android/i.test(ua)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/windows/i.test(ua)) os = 'Windows';
  else if (/mac os x|macintosh/i.test(ua)) os = 'macOS';
  else if (/linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/opr\/|opera/i.test(ua)) browser = 'Opera';
  else if (/chrome|crios/i.test(ua)) browser = 'Chrome';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/safari/i.test(ua)) browser = 'Safari';

  return `${os} · ${browser}`;
}

// Automatically capture ALL 5xx server crashes, critical 4xx auth/exam failures, and slow API calls (>2s)
// Strictly excludes passwords, OTPs, and session tokens.
app.use('/api', (req, res, next) => {
  const startedAt = Date.now();
  let capturedErrorMsg = '';
  const rawOriginalPath = String(req.originalUrl || req.url || '').split('?')[0];
  const subPath = rawOriginalPath.startsWith('/api/') ? rawOriginalPath.slice(4) : req.path;
  const fullPath = `${req.method} ${rawOriginalPath.startsWith('/api') ? rawOriginalPath : `/api${req.path}`}`;

  const origJson = res.json.bind(res);
  res.json = (body) => {
    if (body && typeof body === 'object' && (body.error || body.message)) {
      capturedErrorMsg = String(body.error || body.message).slice(0, 300);
    }
    return origJson(body);
  };

  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    const status = res.statusCode;
    const isAdmin = isAdminAuthenticatedRequest(req);
    const cand = req.candidateUser || getAuthenticatedCandidate(req);
    const actorName = cand?.name || (isAdmin ? 'Admin' : 'Visitor');
    const actorEmail = cand?.email || (typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 150) : null);
    const actorRole = isAdmin ? 'admin' : (cand ? 'student' : 'visitor');
    const device = describeDevice(req);

    // 1. Log EVERY 5xx server error automatically so no backend crash ever goes unnoticed
    if (status >= 500) {
      recordAuditLog({
        eventType: 'server_error',
        severity: 'danger',
        actorName,
        actorEmail,
        actorRole,
        actionTitle: `💥 Server Error ${status}: ${fullPath}`,
        detailsText: `Error: ${capturedErrorMsg || 'Internal Server Error'} | Duration: ${durationMs}ms | Device: ${device}`,
        ipAddress: req.ip || '127.0.0.1'
      });
      return;
    }

    // 2. Log critical 4xx failures on submission, paper access, review, Google auth, and admin mutations
    //    (skip passive 401 checks and endpoints that already write their own specific login-fail audit log)
    const isCriticalFailurePath =
      subPath === '/auth/google' ||
      subPath === '/results' ||
      subPath.endsWith('/paper') ||
      subPath.endsWith('/review') ||
      subPath.startsWith('/bookmarks') ||
      subPath.startsWith('/mistakes') ||
      subPath.startsWith('/discussions') ||
      (subPath.startsWith('/admin') && req.method !== 'GET');

    if (status >= 400 && status < 500 && isCriticalFailurePath && !(status === 401 && req.method === 'GET')) {
      recordAuditLog({
        eventType: 'api_error',
        severity: 'warning',
        actorName,
        actorEmail,
        actorRole,
        actionTitle: `⚠️ API Rejected (${status}): ${fullPath}`,
        detailsText: `Reason: ${capturedErrorMsg || `HTTP ${status}`} | Duration: ${durationMs}ms | Device: ${device}`,
        ipAddress: req.ip || '127.0.0.1'
      });
    }

    // 3. Flag unexpectedly slow API endpoints (> 2000ms) for proactive performance monitoring
    if (durationMs > 2000 && !req.path.includes('broadcast') && !req.path.includes('dispatch-results-email')) {
      recordAuditLog({
        eventType: 'slow_api',
        severity: 'warning',
        actorName,
        actorEmail,
        actorRole,
        actionTitle: `🐢 Slow API (${durationMs}ms): ${fullPath}`,
        detailsText: `Status: ${status} | Response took ${durationMs}ms | Device: ${device}`,
        ipAddress: req.ip || '127.0.0.1'
      });
    }
  });

  next();
});

// Rate-limited frontend crash & unhandled JS error collector (receives ErrorBoundary & window.onerror reports)
const clientTelemetryLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 15,
  message: 'Too many client error reports.'
});

app.post('/api/telemetry/client-error', clientTelemetryLimiter, (req, res) => {
  try {
    const { source = 'window_error', message = 'Unknown client error', stack = '', route = '/' } = req.body || {};
    const isAdmin = isAdminAuthenticatedRequest(req);
    const cand = req.candidateUser || getAuthenticatedCandidate(req);
    const device = describeDevice(req);
    const cleanMsg = String(message || 'Unknown error').slice(0, 300);
    const cleanStack = String(stack || '').replace(/\s+/g, ' ').slice(0, 450);
    const cleanRoute = String(route || '/').slice(0, 200);

    recordAuditLog({
      eventType: 'client_error',
      severity: 'danger',
      actorName: cand?.name || (isAdmin ? 'Admin' : 'Visitor'),
      actorEmail: cand?.email || null,
      actorRole: isAdmin ? 'admin' : (cand ? 'student' : 'visitor'),
      actionTitle: `🖥️ Frontend Crash (${String(source).slice(0, 30)}): ${cleanRoute}`,
      detailsText: `Error: ${cleanMsg} | Device: ${device}${cleanStack ? ` | Trace: ${cleanStack}` : ''}`,
      ipAddress: req.ip || '127.0.0.1'
    });
    res.json({ success: true });
  } catch {
    res.json({ success: false });
  }
});

// --- OTP AUTH ENDPOINTS WITH RATE LIMITING ---
const otpIpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyGenerator: (req, ip) => {
    const email = String(req.body?.email || '').toLowerCase().trim();
    return email ? `${ip}:${email}` : ip;
  },
  message: 'Too many OTP requests for this account. Please wait 15 minutes before requesting another verification code.'
});

app.post('/api/auth/send-otp', otpIpLimiter, async (req, res) => {
  try {
    const { email, name: candidateName } = req.body;
    if (!email) return res.status(400).json({ error: 'Email address is required' });

    const key = email.toLowerCase().trim();

    // Strict email domain validation & typo rejection
    const atIdx = key.lastIndexOf('@');
    if (atIdx <= 0 || atIdx === key.length - 1) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const domain = key.slice(atIdx + 1);
    const knownTypoDomains = [
      'gma.com', 'gmai.com', 'gmal.com', 'gamil.com', 'gmaill.com', 'gmial.com', 'gmil.com',
      'gimail.com', 'gmeil.com', 'gmali.com', 'gamail.com', 'gnail.com', 'gemail.com',
      'gmail.co', 'gmail.cm', 'gmail.con', 'gmail.cpm', 'gmail.om', 'gmailcom',
      'yaho.com', 'yahooo.com', 'ymail.com', 'yhaoo.com', 'hotmial.com', 'hotmaill.com',
      'outlok.com', 'outloo.com', 'redifmail.com'
    ];
    if (knownTypoDomains.includes(domain) || ((domain.startsWith('gm') || domain.startsWith('g-m')) && domain.endsWith('.com') && domain !== 'gmail.com' && domain !== 'gmx.com')) {
      return res.status(400).json({
        error: `The email domain "@${domain}" appears to be a typo. Did you mean @gmail.com? Please correct your email address.`
      });
    }

    const now = Date.now();
    const rateData = otpRateLimitStore.get(key) || { count: 0, windowStart: now };

    if (now - rateData.windowStart > 5 * 60 * 1000) {
      rateData.count = 0;
      rateData.windowStart = now;
    }

    if (rateData.count >= 3) {
      const waitSeconds = Math.ceil((rateData.windowStart + 5 * 60 * 1000 - now) / 1000);
      return res.status(429).json({
        error: `Too many OTP requests. For security, please wait ${waitSeconds} seconds before trying again.`
      });
    }

    rateData.count += 1;
    otpRateLimitStore.set(key, rateData);

    // Cryptographically secure 6-digit OTP generation using kernel entropy (CWE-330)
    const otp = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000; // 5 mins validity

    otpStore.set(key, { otp, expiresAt, attempts: 0 });
    console.log(`[REAL EMAIL DISPATCH] 📩 Sending 6-digit OTP code to ${email}...`);

    let emailDispatched = true;
    let deliveryWarning = null;

    try {
      await sendTemplatedEmail({
        to: email,
        templateId: 'otp_verification',
        templateData: {
          otp: otp,
          candidate_name: candidateName || 'Candidate'
        },
        fallbackSubject: 'Your Evalnium Verification Code',
        fallbackHeading: 'Confirm Your Candidate Account',
        fallbackBody: `Dear Candidate,\n\nYour one-time security code to verify your Evalnium account is:\n\n{{otp}}\n\nThis code will expire in 5 minutes. If you did not initiate this request, please ignore this email.`
      });

      // Audit Log: OTP Dispatched Successfully
      recordAuditLog({
        eventType: 'otp_sent',
        severity: 'info',
        actorName: candidateName || 'Candidate',
        actorEmail: key,
        actorRole: 'candidate',
        actionTitle: `📨 OTP Dispatched: Verification code sent to ${key}`,
        detailsText: `6-digit email OTP generated and delivered. Domain: @${domain}. Valid for 5 minutes.`,
        ipAddress: req.ip || '127.0.0.1'
      });
    } catch (sendErr) {
      emailDispatched = false;
      const isDailyLimit = String(sendErr.message || '').includes('550-5.4.5') ||
        String(sendErr.message || '').toLowerCase().includes('daily user sending limit');

      console.error('❌ Error sending OTP email via Gmail SMTP:', sendErr.message);

      // Audit Log: Failure to Deliver (Danger severity)
      recordAuditLog({
        eventType: 'otp_send_failed',
        severity: 'danger',
        actorName: candidateName || 'Candidate',
        actorEmail: key,
        actorRole: 'candidate',
        actionTitle: `🚨 OTP Delivery Failed: ${key}`,
        detailsText: `Gmail SMTP Error: ${sendErr.message || 'Failed to dispatch email'}. (Note: OTP code ${otp} is active for 5 minutes and accessible in Emergency Live OTP panel).`,
        ipAddress: req.ip || '127.0.0.1'
      });

      deliveryWarning = isDailyLimit
        ? 'Automated email delivery reached Google daily limit. Your verification code is safely generated! Contact Admin or support (evalniumlis@gmail.com) for your 6-digit code.'
        : `Temporary delay delivering verification email: ${sendErr.message || 'Failed to dispatch'}. Your code is safely generated and valid for 5 minutes.`;

      // Allow candidate to proceed to OTP verification screen so Admin can provide code via Live OTP Support
      return res.json({
        success: true,
        emailSent: false,
        deliveryWarning: deliveryWarning,
        message: deliveryWarning,
      });
    }

    res.json({
      success: true,
      emailSent: true,
      message: 'Verification OTP code dispatched to candidate email address.',
    });
  } catch (err) {
    console.error('❌ Error in send-otp endpoint:', err);
    res.status(500).json({ error: err.message || 'Failed to process OTP request.' });
  }
});

app.post('/api/auth/verify-otp', async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) return res.status(400).json({ error: 'Email and OTP are required' });

    const key = email.toLowerCase().trim();
    const record = otpStore.get(key);
    if (!record) {
      recordAuditLog({
        eventType: 'otp_expired',
        severity: 'warning',
        actorName: 'Candidate',
        actorEmail: key,
        actorRole: 'candidate',
        actionTitle: `⚠️ No Active OTP Found for ${key}`,
        detailsText: 'Verification code was not found or has already expired. Candidate must request a new code.',
        ipAddress: req.ip || '127.0.0.1'
      });
      return res.status(400).json({ error: 'No OTP found or expired. Please request a new code.' });
    }

    if (Date.now() > record.expiresAt) {
      otpStore.delete(key);
      recordAuditLog({
        eventType: 'otp_expired',
        severity: 'warning',
        actorName: 'Candidate',
        actorEmail: key,
        actorRole: 'candidate',
        actionTitle: `⏰ OTP Code Expired: ${key}`,
        detailsText: 'Candidate attempted to enter verification code after the 5-minute validity window expired.',
        ipAddress: req.ip || '127.0.0.1'
      });
      return res.status(400).json({ error: 'Verification code has expired (5-minute limit). Please request a new code.' });
    }

    // Enforce brute-force attempt quota: maximum 5 attempts per OTP code (CWE-307)
    record.attempts = (record.attempts || 0) + 1;
    if (record.attempts > 5) {
      otpStore.delete(key);
      recordAuditLog({
        eventType: 'otp_lockout',
        severity: 'danger',
        actorName: 'Candidate',
        actorEmail: key,
        actorRole: 'candidate',
        actionTitle: `🚨 OTP Brute-Force Lockout: ${key}`,
        detailsText: 'Too many failed verification attempts (5 exceeded). Verification code revoked.',
        ipAddress: req.ip || '127.0.0.1'
      });
      return res.status(429).json({
        error: 'Too many failed verification attempts. For your security, this verification code has been revoked. Please request a new code.'
      });
    }

    // Constant-time timing-safe comparison preventing timing attacks (CWE-208)
    const isMatch = safeCompareOtp(record.otp, otp);
    if (!isMatch) {
      const remaining = 5 - record.attempts;
      if (remaining <= 0) {
        otpStore.delete(key);
        recordAuditLog({
          eventType: 'otp_lockout',
          severity: 'danger',
          actorName: 'Candidate',
          actorEmail: key,
          actorRole: 'candidate',
          actionTitle: `🚨 OTP Revoked (All Attempts Exhausted): ${key}`,
          detailsText: 'Candidate exhausted all 5 attempts with incorrect codes.',
          ipAddress: req.ip || '127.0.0.1'
        });
        return res.status(429).json({
          error: 'Too many failed verification attempts. This verification code has been revoked. Please request a new code.'
        });
      }
      recordAuditLog({
        eventType: 'otp_verify_failed',
        severity: 'warning',
        actorName: 'Candidate',
        actorEmail: key,
        actorRole: 'candidate',
        actionTitle: `⚠️ Invalid OTP Entered: ${key} (Attempt ${record.attempts}/5)`,
        detailsText: `Candidate entered incorrect OTP code. ${remaining} attempt(s) remaining.`,
        ipAddress: req.ip || '127.0.0.1'
      });
      return res.status(400).json({
        error: `Incorrect OTP code entered. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
      });
    }

    // OTP Verified successfully! Issue short-lived verification token for register / reset-password
    const attemptsCount = record.attempts;
    otpStore.delete(key);
    const verificationToken = issueVerifiedEmailToken(key);

    recordAuditLog({
      eventType: 'otp_verified',
      severity: 'success',
      actorName: 'Candidate',
      actorEmail: key,
      actorRole: 'candidate',
      actionTitle: `✅ OTP Verified: ${key}`,
      detailsText: `Candidate email successfully verified via 6-digit code in ${attemptsCount} attempt(s).`,
      ipAddress: req.ip || '127.0.0.1'
    });

    res.json({ success: true, message: 'OTP verified successfully!', verificationToken });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// --- USER AUTHENTICATION ENDPOINTS ---
const userCheckLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  message: 'Too many account lookup requests. Please wait a few minutes.'
});

app.get('/api/users/check', userCheckLimiter, async (req, res) => {
  try {
    const email = req.query.email?.toString().toLowerCase().trim();
    if (!email) return res.status(400).json({ error: 'Email is required' });

    const [rows] = await pool.query('SELECT uid FROM users WHERE email = ?', [email]);
    res.json({ exists: rows.length > 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function validateAndFormatPhone(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return { valid: false, error: 'Mobile number is required.' };

  const digits = raw.replace(/\D/g, '');
  const startsWithIndia = raw.startsWith('+91');
  const isGenericTenDigits = !raw.startsWith('+') && digits.length === 10;

  if (startsWithIndia || isGenericTenDigits) {
    const last10 = digits.slice(-10);
    if (last10.length !== 10 || !/^[6-9]\d{9}$/.test(last10)) {
      return { valid: false, error: 'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.' };
    }
    return { valid: true, formatted: `+91 ${last10}` };
  }

  if (digits.length < 7 || digits.length > 15) {
    return { valid: false, error: 'Please enter a valid mobile number with country code (7 to 15 digits).' };
  }

  const match = raw.match(/^(\+\d{1,4})/);
  if (match) {
    const code = match[1];
    const rest = digits.slice(code.replace(/\D/g, '').length);
    return { valid: true, formatted: `${code} ${rest}` };
  }

  return { valid: true, formatted: `+${digits}` };
}

// Rate Limiter: Per-IP+email registration guard (avoids blocking multiple students on shared college/library WiFi)
const candidateRegistrationLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyGenerator: (req, ip) => {
    const email = String(req.body?.email || '').toLowerCase().trim();
    return email ? `${ip}:${email}` : ip;
  },
  message: 'Too many registration attempts. Please wait 15 minutes before trying again.'
});

app.post('/api/users/register', candidateRegistrationLimiter, async (req, res) => {
  try {
    const {
      name,
      email,
      uid,
      password,
      verificationToken,
      phone,
      gender,
      occupation_status,
      designation,
      university_institute,
      city,
      address,
      target_exam,
      termsAccepted
    } = req.body;

    if (!email || !name || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required fields.' });
    }

    if (!termsAccepted) {
      return res.status(400).json({ error: 'Please accept the Terms & Conditions and Privacy Policy to create an account.' });
    }

    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    const cleanName = String(name || '').trim();
    if (cleanName.length < 3 || !/^[a-zA-Z\s.']{3,60}$/.test(cleanName)) {
      return res.status(400).json({ error: 'Please enter a valid candidate full name (at least 3 alphabetic characters).' });
    }

    const phoneCheck = validateAndFormatPhone(phone);
    if (!phoneCheck.valid) {
      return res.status(400).json({ error: phoneCheck.error });
    }
    const cleanPhone = phoneCheck.formatted;

    const cleanCity = String(city || '').trim();
    if (cleanCity.length < 2) {
      return res.status(400).json({ error: 'City is compulsory for exam center & regional test allocation.' });
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Require cryptographic server-side proof of Email OTP verification before creating or updating any account
    if (!isVerifiedEmailTokenValid(verificationToken, normalizedEmail)) {
      recordAuditLog({
        eventType: 'security_alert',
        severity: 'warning',
        actorName: name.trim(),
        actorEmail: normalizedEmail,
        actorRole: 'anonymous',
        actionTitle: `🚨 Unverified Registration Attempt Blocked: ${normalizedEmail}`,
        detailsText: 'Attempted /api/users/register without a valid server-issued Email OTP verification token.',
        ipAddress: req.ip || '127.0.0.1'
      });
      return res.status(403).json({
        error: 'Email verification required. Please verify your Email OTP before creating an account.'
      });
    }

    // Prevent overwriting an already-registered passworded account via /register
    const [existingRows] = await pool.query('SELECT uid, password_hash FROM users WHERE email = ?', [normalizedEmail]);
    if (existingRows.length > 0 && existingRows[0].password_hash) {
      recordAuditLog({
        eventType: 'user_register_failed',
        severity: 'warning',
        actorName: cleanName,
        actorEmail: normalizedEmail,
        actorRole: 'candidate',
        actionTitle: `🚫 Duplicate Registration Blocked: ${normalizedEmail}`,
        detailsText: `Candidate "${cleanName}" attempted to register with email "${normalizedEmail}" which is already an active registered candidate account.`,
        ipAddress: req.ip || '127.0.0.1'
      });
      return res.status(409).json({
        error: 'An account with this email already exists. Please sign in or use Forgot Password.'
      });
    }

    const serverUid = existingRows.length > 0
      ? existingRows[0].uid
      : (uid || `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`);

    const createdAt = new Date().toISOString();

    // Hash the password securely
    const passwordHash = await bcrypt.hash(password, 10);

    // Single-use: consume the verification proof only now that validation & duplicate checks have passed
    if (!consumeVerifiedEmailToken(verificationToken, normalizedEmail)) {
      return res.status(403).json({
        error: 'Email verification expired. Please verify your Email OTP again.'
      });
    }

    const safeOccupation = occupation_status || 'Student';
    const safeGender = gender || 'Prefer not to say';
    const safeDesignation = designation ? designation.trim() : null;
    const safeInstitute = university_institute ? university_institute.trim() : (req.body.institution ? req.body.institution.trim() : null);
    const safeCity = city.trim();
    const safeAddress = address ? address.trim() : null;
    const safeTargetExam = target_exam ? target_exam.trim() : 'General / LIS';

    if (existingRows.length > 0) {
      await pool.query(
        `UPDATE users SET
          name = ?, phone = ?, institution = ?, gender = ?, occupation_status = ?,
          designation = ?, university_institute = ?, city = ?, address = ?, target_exam = ?,
          is_verified = 1, password_hash = ?, terms_accepted_at = COALESCE(terms_accepted_at, ?)
         WHERE email = ?`,
        [
          cleanName,
          cleanPhone,
          safeInstitute,
          safeGender,
          safeOccupation,
          safeDesignation,
          safeInstitute,
          safeCity,
          safeAddress,
          safeTargetExam,
          passwordHash,
          createdAt,
          normalizedEmail
        ]
      );
    } else {
      await pool.query(
        `INSERT INTO users (
          uid, name, email, role, phone, institution, gender, occupation_status, designation, university_institute, city, address, target_exam, is_verified, created_at, password_hash, terms_accepted_at
        ) VALUES (?, ?, ?, 'candidate', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        [
          serverUid,
          cleanName,
          normalizedEmail,
          cleanPhone,
          safeInstitute,
          safeGender,
          safeOccupation,
          safeDesignation,
          safeInstitute,
          safeCity,
          safeAddress,
          safeTargetExam,
          createdAt,
          passwordHash,
          createdAt
        ]
      );
    }

    // Fetch the actual user record to get their real UID (in case it was an existing user)
    const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [normalizedEmail]);
    const user = rows[0];

    // Generate single-device session token and enforce 12-hour cookie expiry
    const sessionToken = crypto.randomBytes(24).toString('hex');
    await pool.query('UPDATE users SET active_session_token = ? WHERE uid = ?', [sessionToken, user.uid]);

    // Set Cryptographically Signed HTTP-Only session cookie (CWE-565 / CWE-614)
    res.cookie('evalnium_session', JSON.stringify({ uid: user.uid, email: user.email, sessionToken, issuedAt: Date.now() }), {
      httpOnly: true,
      secure: isHttpsRequest(req),
      sameSite: 'lax',
      signed: true,
      maxAge: 12 * 60 * 60 * 1000 // 12 hours
    });
    res.clearCookie('evalnium_admin_session');

    recordAuditLog({
      eventType: 'user_register',
      severity: 'success',
      actorName: user.name,
      actorEmail: user.email,
      actorRole: user.role || 'candidate',
      actionTitle: `👤 Candidate Registration: ${user.name} (${user.email})`,
      detailsText: `New candidate profile created. Category: ${user.occupation_status}, City: ${user.city}, Institute: ${user.university_institute || 'N/A'}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    // Non-blocking Welcome Quick-Start email (respects Admin enableWelcomeEmail toggle)
    if (user.email && !String(user.email).endsWith('@evalnium.app')) {
      (async () => {
        try {
          const emailCfg = await getEmailAutomationSettings();
          if (!emailCfg.enableWelcomeEmail) return;
          await sendTemplatedEmail({
            to: user.email,
            templateId: 'welcome_onboarding',
            templateData: {
              candidate_name: user.name || 'Aspirant',
              target_exam: user.target_exam || 'UGC NET LIS',
            },
          });
        } catch (welcomeErr) {
          console.warn(`[WELCOME EMAIL] Skipped for ${user.email}:`, welcomeErr.message);
        }
      })();
    }

    res.json({
      success: true,
      user: {
        uid: user.uid,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        gender: user.gender,
        occupationStatus: user.occupation_status,
        designation: user.designation,
        universityInstitute: user.university_institute,
        city: user.city,
        address: user.address,
        targetExam: user.target_exam,
        avatarUrl: user.avatar || undefined
      }
    });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'An account with this email already exists. Please sign in or use Forgot Password.' });
    }
    res.status(500).json({ error: err.message });
  }
});

// Rate Limiter: Per-IP+email login guard (prevents brute force without blocking shared campus/hostel WiFi)
const candidateLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyGenerator: (req, ip) => {
    const email = String(req.body?.email || '').toLowerCase().trim();
    return email ? `${ip}:${email}` : ip;
  },
  message: 'Too many login attempts for this account. Please wait 15 minutes before retrying.'
});

const googleLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 80,
  message: 'Too many Google sign-in requests from this network. Please wait a few minutes and try again.'
});

app.post('/api/users/login', candidateLoginLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });

    const normalizedEmail = email.toLowerCase().trim();
    const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [normalizedEmail]);

    if (rows.length === 0) {
      recordAuditLog({
        eventType: 'user_login_failed',
        severity: 'warning',
        actorName: 'Unknown Candidate',
        actorEmail: normalizedEmail,
        actorRole: 'anonymous',
        actionTitle: `🔒 Login Failed (Account Not Found): ${normalizedEmail}`,
        detailsText: 'Attempted login with an email address not found in Evalnium database.',
        ipAddress: req.ip || '127.0.0.1'
      });
      return res.status(404).json({ error: 'Account not found. Please create an account first.' });
    }

    const user = rows[0];

    // Handle old users who don't have a password set yet
    if (!user.password_hash) {
      const accountOrigin = user.auth_provider === 'google' ? 'Google OAuth account' : 'Legacy auto-synced account';
      recordAuditLog({
        eventType: 'user_login_failed',
        severity: 'warning',
        actorName: user.name,
        actorEmail: normalizedEmail,
        actorRole: user.role || 'candidate',
        actionTitle: `🔒 Login Blocked (Password Not Set): ${normalizedEmail}`,
        detailsText: `${accountOrigin} attempted email/password login without a password set. Device: ${describeDevice(req)}.`,
        ipAddress: req.ip || '127.0.0.1'
      });
      return res.status(403).json({
        error: 'This account does not have a password set yet (for example, if you signed up with Google or have an older account). Please click "Continue with Google" to sign in, or use "Forgot Password?" / "Create Account" to set a password. Your existing exam history will be preserved.'
      });
    }

    // Verify password
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      recordAuditLog({
        eventType: 'user_login_failed',
        severity: 'warning',
        actorName: user.name,
        actorEmail: normalizedEmail,
        actorRole: user.role || 'candidate',
        actionTitle: `🔒 Login Failed (Incorrect Password): ${normalizedEmail}`,
        detailsText: `Invalid password entered for candidate "${user.name}".`,
        ipAddress: req.ip || '127.0.0.1'
      });
      return res.status(401).json({ error: 'Incorrect password entered.' });
    }

    // Generate single-device session token and enforce 12-hour cookie expiry
    const sessionToken = crypto.randomBytes(24).toString('hex');
    await pool.query('UPDATE users SET active_session_token = ? WHERE uid = ?', [sessionToken, user.uid]);

    // Set Cryptographically Signed HTTP-Only session cookie (CWE-565 / CWE-614)
    res.cookie('evalnium_session', JSON.stringify({ uid: user.uid, email: user.email, sessionToken, issuedAt: Date.now() }), {
      httpOnly: true,
      secure: isHttpsRequest(req),
      sameSite: 'lax',
      signed: true,
      maxAge: 12 * 60 * 60 * 1000 // 12 hours
    });
    res.clearCookie('evalnium_admin_session');

    recordAuditLog({
      eventType: 'user_login',
      severity: 'info',
      actorName: user.name,
      actorEmail: user.email,
      actorRole: user.role || 'student',
      actionTitle: `🔑 Email Sign-In: ${user.name} (${user.email})`,
      detailsText: `Method: Email & Password | Target Exam: ${user.target_exam || 'General'} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    res.json({
      uid: user.uid,
      name: user.name,
      email: user.email,
      role: user.role,
      targetExam: user.target_exam,
      phone: user.phone,
      institution: user.institution,
      gender: user.gender,
      occupationStatus: user.occupation_status,
      designation: user.designation,
      universityInstitute: user.university_institute,
      city: user.city,
      address: user.address,
      avatarUrl: user.avatar || undefined,
      createdAt: user.created_at
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/auth/google-config', (req, res) => {
  const clientId = (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  res.json({ clientId });
});

app.post('/api/auth/google', googleLoginLimiter, async (req, res) => {
  try {
    const { credential } = req.body || {};
    if (!credential || typeof credential !== 'string') {
      return res.status(400).json({ error: 'Google credential token is required.' });
    }

    const expectedClientId = (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
    if (!expectedClientId) {
      return res.status(500).json({ error: 'Google Sign-In is not configured on the server.' });
    }

    const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!verifyRes.ok) {
      return res.status(401).json({ error: 'Invalid or expired Google sign-in token.' });
    }
    const payload = await verifyRes.json();
    if (payload.aud !== expectedClientId) {
      return res.status(401).json({ error: 'Google token audience mismatch.' });
    }
    if (payload.email_verified !== 'true' && payload.email_verified !== true) {
      return res.status(401).json({ error: 'Google email is not verified.' });
    }

    const normalizedEmail = String(payload.email || '').trim().toLowerCase();
    if (!normalizedEmail) {
      return res.status(400).json({ error: 'Google account did not return an email address.' });
    }
    const displayName = String(payload.name || normalizedEmail.split('@')[0] || 'Candidate').trim().slice(0, 120);
    const pictureUrl = typeof payload.picture === 'string' ? payload.picture : null;

    const [existingRows] = await pool.query('SELECT * FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
    let user = existingRows[0];
    let isNewUser = false;

    if (!user) {
      isNewUser = true;
      const newUid = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date().toISOString();
      await pool.query(
        `INSERT INTO users (uid, name, email, role, target_exam, avatar, auth_provider, terms_accepted_at, created_at)
         VALUES (?, ?, ?, 'student', 'Library and Information Science', ?, 'google', ?, ?)`,
        [newUid, displayName, normalizedEmail, pictureUrl, nowIso, nowIso]
      );
      const [createdRows] = await pool.query('SELECT * FROM users WHERE uid = ? LIMIT 1', [newUid]);
      user = createdRows[0];
    } else {
      const updates = [];
      const updateVals = [];
      if (!user.avatar && pictureUrl) {
        updates.push('avatar = ?');
        updateVals.push(pictureUrl);
        user.avatar = pictureUrl;
      }
      if (!user.terms_accepted_at) {
        const nowIso = new Date().toISOString();
        updates.push('terms_accepted_at = ?');
        updateVals.push(nowIso);
        user.terms_accepted_at = nowIso;
      }
      if (updates.length > 0) {
        updateVals.push(user.uid);
        await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE uid = ?`, updateVals);
      }
    }

    const sessionToken = crypto.randomBytes(24).toString('hex');
    await pool.query('UPDATE users SET active_session_token = ? WHERE uid = ?', [sessionToken, user.uid]);

    res.cookie('evalnium_session', JSON.stringify({ uid: user.uid, email: user.email, sessionToken, issuedAt: Date.now() }), {
      httpOnly: true,
      secure: isHttpsRequest(req),
      sameSite: 'lax',
      signed: true,
      maxAge: 12 * 60 * 60 * 1000
    });
    res.clearCookie('evalnium_admin_session');

    recordAuditLog({
      eventType: isNewUser ? 'user_register' : 'user_login',
      severity: isNewUser ? 'success' : 'info',
      actorName: user.name,
      actorEmail: user.email,
      actorRole: user.role || 'student',
      actionTitle: isNewUser
        ? `👤 Google Registration: ${user.name} (${user.email})`
        : `🔑 Google Sign-In: ${user.name} (${user.email})`,
      detailsText: `Method: Google OAuth 2.0 (${isNewUser ? 'New account created' : 'Existing account'}) | Target Exam: ${user.target_exam || 'General / LIS'} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    // Non-blocking Welcome Quick-Start email for brand-new Google signups (respects Admin toggle)
    if (isNewUser && user.email && !String(user.email).endsWith('@evalnium.app')) {
      (async () => {
        try {
          const emailCfg = await getEmailAutomationSettings();
          if (!emailCfg.enableWelcomeEmail) return;
          await sendTemplatedEmail({
            to: user.email,
            templateId: 'welcome_onboarding',
            templateData: {
              candidate_name: user.name || 'Aspirant',
              target_exam: user.target_exam || 'UGC NET LIS',
            },
          });
        } catch (welcomeErr) {
          console.warn(`[WELCOME EMAIL - GOOGLE] Skipped for ${user.email}:`, welcomeErr.message);
        }
      })();
    }

    res.json({
      uid: user.uid,
      name: user.name,
      email: user.email,
      role: user.role,
      targetExam: user.target_exam,
      phone: user.phone,
      institution: user.institution,
      gender: user.gender,
      occupationStatus: user.occupation_status,
      designation: user.designation,
      universityInstitute: user.university_institute,
      city: user.city,
      address: user.address,
      avatarUrl: user.avatar || undefined,
      createdAt: user.created_at,
      isNewUser
    });
  } catch (err) {
    console.error('❌ Google Auth Error:', err);
    res.status(500).json({ error: err.message || 'Google authentication failed.' });
  }
});

const resetPasswordLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: 'Too many password reset attempts. Please wait 15 minutes before retrying.'
});

app.post('/api/users/reset-password', resetPasswordLimiter, async (req, res) => {
  try {
    const { email, otp, verificationToken, newPassword } = req.body;
    if (!email || !newPassword || (!otp && !verificationToken)) {
      return res.status(400).json({ error: 'Email, verification proof, and new password are required' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Check if account exists
    const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [normalizedEmail]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Account not found. Please create an account.' });
    }

    // Verify either short-lived server verificationToken (already issued by /verify-otp) or raw OTP
    const tokenValid = verificationToken ? consumeVerifiedEmailToken(verificationToken, normalizedEmail) : false;

    if (!tokenValid) {
      if (!otp) {
        return res.status(400).json({ error: 'Verification token expired or missing. Please request a new OTP.' });
      }
      const record = otpStore.get(normalizedEmail);
      if (!record) {
        return res.status(400).json({ error: 'No OTP found or expired. Please request a new code.' });
      }
      if (Date.now() > record.expiresAt) {
        otpStore.delete(normalizedEmail);
        return res.status(400).json({ error: 'OTP expired. Please request a new code.' });
      }

      record.attempts = (record.attempts || 0) + 1;
      if (record.attempts > 5) {
        otpStore.delete(normalizedEmail);
        return res.status(429).json({
          error: 'Too many failed verification attempts. This verification code has been revoked. Please request a new code.'
        });
      }

      const isMatch = safeCompareOtp(record.otp, otp);
      if (!isMatch) {
        const remaining = 5 - record.attempts;
        if (remaining <= 0) {
          otpStore.delete(normalizedEmail);
          return res.status(429).json({
            error: 'Too many failed verification attempts. This verification code has been revoked. Please request a new code.'
          });
        }
        return res.status(400).json({
          error: `Incorrect OTP code entered. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
        });
      }
      otpStore.delete(normalizedEmail);
    }

    // Verification succeeded! Hash new password, save, and revoke ALL previous sessions.
    // (A NULL token would disable the single-device check entirely, so rotate to a fresh random value instead.)
    const passwordHash = await bcrypt.hash(newPassword, 10);
    const revokedToken = crypto.randomBytes(24).toString('hex');
    await pool.query('UPDATE users SET password_hash = ?, active_session_token = ? WHERE email = ?', [passwordHash, revokedToken, normalizedEmail]);
    if (rows[0]?.uid) invalidateSessionUserCache(rows[0].uid); else invalidateSessionUserCache();

    recordAuditLog({
      eventType: 'password_reset',
      severity: 'success',
      actorName: rows[0]?.name || 'Candidate',
      actorEmail: normalizedEmail,
      actorRole: rows[0]?.role || 'candidate',
      actionTitle: `🔑 Password Reset Successfully: ${rows[0]?.name || normalizedEmail}`,
      detailsText: 'Candidate successfully changed their account password via verified OTP code.',
      ipAddress: req.ip || '127.0.0.1'
    });

    res.json({ success: true, message: 'Password reset successfully!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- SESSION COOKIES CORE ROUTING ---
// Rate Limiter: Maximum 5 login attempts per 15 minutes per IP
const adminLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  message: 'Too many administrative login attempts. Please wait 15 minutes before retrying.'
});

// Admin Login passcode verification endpoint (sets 5-day httpOnly cookie)
app.post('/api/admin/login', adminLoginLimiter, (req, res) => {
  try {
    if (req.candidateUser && req.candidateUser.role !== 'admin') {
      return res.status(403).json({
        error: 'A candidate account is currently active. Please sign out of your student account before accessing Admin Studio.'
      });
    }

    const { passcode } = req.body;
    if (!passcode) return res.status(400).json({ error: 'Passcode is required' });

    const expectedPasscode = process.env.ADMIN_PASSCODE;
    if (!expectedPasscode) {
      return res.status(503).json({ error: 'Admin passcode is not configured on the server.' });
    }

    if (safeCompareSecret(passcode, expectedPasscode)) {
      res.cookie('evalnium_admin_session', 'true', {
        httpOnly: true,
        secure: isHttpsRequest(req),
        sameSite: 'lax',
        signed: true,
        maxAge: 5 * 24 * 60 * 60 * 1000 // 5 days
      });
      return res.json({ success: true });
    }

    recordAuditLog({
      eventType: 'security_alert',
      severity: 'warning',
      actorName: 'Admin Login Gate',
      actorRole: 'anonymous',
      actionTitle: '🚨 Failed Admin Studio Passcode Attempt',
      detailsText: 'An invalid administrative passcode was submitted to /api/admin/login.',
      ipAddress: req.ip || '127.0.0.1'
    });

    res.status(401).json({ error: 'Incorrect passcode entered.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Universal Administrative Route Perimeter Guard
// Protects all subsequent /api/admin/* endpoints while keeping /api/admin/login public
app.use('/api/admin', authenticateAdmin);

// Emergency Active OTP Lookup for Direct Student Assistance
app.get('/api/admin/active-otps', (req, res) => {
  try {
    const now = Date.now();
    const active = [];
    for (const [email, record] of otpStore.entries()) {
      if (record && record.expiresAt > now) {
        active.push({
          email,
          otp: record.otp,
          expiresAt: record.expiresAt,
          expiresInSeconds: Math.max(0, Math.round((record.expiresAt - now) / 1000)),
          attempts: record.attempts || 0,
        });
      }
    }
    active.sort((a, b) => b.expiresAt - a.expiresAt);
    res.json({ activeOtps: active });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// RESTORE session details from browser HTTP cookies
app.get('/api/users/me', async (req, res) => {
  try {
    const sessionCookie = req.signedCookies?.evalnium_session;
    const adminCookie = req.signedCookies?.evalnium_admin_session;

    let currentUser = null;
    let isAdminAuthenticated = false;

    if (adminCookie === 'true') {
      isAdminAuthenticated = true;
    }

    if (sessionCookie) {
      try {
        const session = JSON.parse(sessionCookie);
        const [rows] = await pool.query(
          `SELECT 
            uid, name, email, role, active_session_token,
            target_exam as targetExam, phone, institution, 
            gender, occupation_status as occupationStatus, designation, university_institute as universityInstitute, city, address, 
            avatar as avatarUrl,
            created_at as createdAt 
           FROM users WHERE uid = ?`,
          [session.uid]
        );
        if (rows.length > 0) {
          if (isCandidateSessionExpiredOrInvalid(session, rows[0])) {
            res.clearCookie('evalnium_session', { path: '/' });
          } else {
            const { active_session_token: _ignored, ...safeUser } = rows[0];
            currentUser = safeUser;
            // STRICT SECURITY: A candidate account can NEVER inherit admin privileges.
            // If the logged-in user does not have explicit 'admin' role in MySQL,
            // revoke any admin authentication flag and clear the admin cookie.
            if (currentUser.role !== 'admin') {
              isAdminAuthenticated = false;
              res.clearCookie('evalnium_admin_session', { path: '/' });
            }
          }
        } else {
          // Account was deleted: drop the orphaned candidate session
          res.clearCookie('evalnium_session', { path: '/' });
        }
      } catch (parseErr) {
        console.error('Failed to parse session cookie:', parseErr.message);
      }
    }

    res.json({
      currentUser,
      isAdminAuthenticated
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// CLEAR both candidate & admin sessions on sign out
app.post('/api/users/logout', (req, res) => {
  try {
    const cand = getAuthenticatedCandidate(req);
    const isAdmin = isAdminAuthenticatedRequest(req);
    const clientId = req.body?.clientId;
    if (clientId) {
      activeVisitors.delete(clientId);
    }
    if (cand || isAdmin) {
      recordAuditLog({
        eventType: 'user_logout',
        severity: 'info',
        actorName: cand?.name || (isAdmin ? 'Admin' : 'User'),
        actorEmail: cand?.email || null,
        actorRole: isAdmin ? 'admin' : 'student',
        actionTitle: `🚪 Signed Out: ${cand?.name || (isAdmin ? 'Admin' : 'User')}`,
        detailsText: `Session ended cleanly. Email: ${cand?.email || 'Admin Console'} | Device: ${describeDevice(req)}`,
        ipAddress: req.ip || '127.0.0.1'
      });
    }
    const secureCookie = isHttpsRequest(req);
    res.clearCookie('evalnium_session', { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookie });
    res.clearCookie('evalnium_session', { path: '/' });
    res.clearCookie('evalnium_admin_session', { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookie });
    res.clearCookie('evalnium_admin_session', { path: '/' });
    res.clearCookie('evalnium_unlocked_quizzes', { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookie });
    res.clearCookie('evalnium_unlocked_quizzes', { path: '/' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// UPDATE signed-in candidate profile in MySQL
app.put('/api/users/profile', async (req, res) => {
  try {
    const authenticatedCandidate = getAuthenticatedCandidate(req);
    if (!authenticatedCandidate) {
      return res.status(401).json({ error: 'Authentication required. Please sign in again.' });
    }

    const {
      name,
      phone,
      city,
      gender,
      occupationStatus,
      occupation_status,
      designation,
      universityInstitute,
      university_institute,
      institution,
      targetExam,
      target_exam,
      address,
      avatarUrl,
      avatar
    } = req.body || {};

    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanCity = typeof city === 'string' ? city.trim() : '';

    if (!cleanName || cleanName.length < 3) {
      return res.status(400).json({ error: 'Full Candidate Name must be at least 3 characters.' });
    }
    const phoneCheck = validateAndFormatPhone(phone);
    if (!phoneCheck.valid) {
      return res.status(400).json({ error: phoneCheck.error });
    }
    const cleanPhone = phoneCheck.formatted;
    if (!cleanCity || cleanCity.length < 2) {
      return res.status(400).json({ error: 'Valid City of Residence is required.' });
    }

    const cleanGender = typeof gender === 'string' && gender.trim() ? gender.trim() : 'Prefer not to say';
    const rawOccupation = occupationStatus ?? occupation_status;
    const cleanOccupation = typeof rawOccupation === 'string' && rawOccupation.trim() ? rawOccupation.trim() : 'Student';
    const cleanDesignation = typeof designation === 'string' && designation.trim() ? designation.trim() : null;
    const rawInstitute = universityInstitute ?? university_institute ?? institution;
    const cleanInstitute = typeof rawInstitute === 'string' && rawInstitute.trim() ? rawInstitute.trim() : null;
    const rawTargetExam = targetExam ?? target_exam;
    const cleanTargetExam = typeof rawTargetExam === 'string' && rawTargetExam.trim() ? rawTargetExam.trim() : 'UGC NET / LIS';
    const cleanAddress = typeof address === 'string' && address.trim() ? address.trim() : null;
    const hasAvatar = avatarUrl !== undefined || avatar !== undefined;
    const cleanAvatar = avatarUrl !== undefined
      ? (typeof avatarUrl === 'string' && avatarUrl.trim() ? avatarUrl.trim() : null)
      : (typeof avatar === 'string' && avatar.trim() ? avatar.trim() : null);

    if (hasAvatar) {
      await pool.query(
        `UPDATE users SET
          name = ?, phone = ?, city = ?, gender = ?, occupation_status = ?,
          designation = ?, university_institute = ?, institution = ?, target_exam = ?, address = ?,
          avatar = ?
         WHERE uid = ?`,
        [
          cleanName,
          cleanPhone,
          cleanCity,
          cleanGender,
          cleanOccupation,
          cleanDesignation,
          cleanInstitute,
          cleanInstitute,
          cleanTargetExam,
          cleanAddress,
          cleanAvatar,
          authenticatedCandidate.uid
        ]
      );
    } else {
      await pool.query(
        `UPDATE users SET
          name = ?, phone = ?, city = ?, gender = ?, occupation_status = ?,
          designation = ?, university_institute = ?, institution = ?, target_exam = ?, address = ?
         WHERE uid = ?`,
        [
          cleanName,
          cleanPhone,
          cleanCity,
          cleanGender,
          cleanOccupation,
          cleanDesignation,
          cleanInstitute,
          cleanInstitute,
          cleanTargetExam,
          cleanAddress,
          authenticatedCandidate.uid
        ]
      );
    }

    const [rows] = await pool.query(
      `SELECT 
        uid, name, email, role, 
        target_exam as targetExam, phone, institution, 
        gender, occupation_status as occupationStatus, designation, university_institute as universityInstitute, city, address, 
        avatar as avatarUrl,
        created_at as createdAt 
       FROM users WHERE uid = ?`,
      [authenticatedCandidate.uid]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User profile not found.' });
    }

    const updatedUser = rows[0];
    if (isAdminAuthenticatedRequest(req)) {
      updatedUser.role = 'admin';
    }

    recordAuditLog({
      eventType: 'profile_update',
      severity: 'info',
      actorName: updatedUser.name,
      actorEmail: updatedUser.email,
      actorRole: updatedUser.role || 'candidate',
      actionTitle: `✏️ Profile Updated: ${updatedUser.name}`,
      detailsText: `Updated details. Category: ${updatedUser.occupationStatus}, City: ${updatedUser.city}, Institute: ${updatedUser.universityInstitute || 'N/A'}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    res.json({ success: true, user: updatedUser });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List all users (for admin only - CWE-200 / CWE-306)
app.get('/api/users', authenticateAdmin, async (req, res) => {
  try {
    // Optional pagination (?limit=&offset=) and avatar exclusion (?avatars=0) for large candidate bases.
    // Default response shape (full array) is unchanged for existing admin UI consumers.
    const limitParam = parseInt(req.query.limit, 10);
    const offsetParam = Math.max(0, parseInt(req.query.offset, 10) || 0);
    const hasLimit = Number.isFinite(limitParam) && limitParam > 0;
    const includeAvatars = req.query.avatars !== '0' && req.query.avatars !== 'false';
    const [rows] = await pool.query(`
      SELECT 
        uid, name, email, role, target_exam, phone, institution,
        gender, occupation_status, designation, university_institute, city, address,
        ${includeAvatars ? 'avatar' : 'NULL'} as avatarUrl, created_at, terms_accepted_at 
      FROM users ORDER BY created_at DESC
      ${hasLimit ? 'LIMIT ? OFFSET ?' : ''}
    `, hasLimit ? [Math.min(limitParam, 1000), offsetParam] : []);
    res.json(rows.map(u => ({
      uid: u.uid,
      name: u.name,
      email: u.email,
      role: u.role,
      targetExam: u.target_exam,
      phone: u.phone,
      institution: u.institution,
      gender: u.gender,
      occupationStatus: u.occupation_status,
      designation: u.designation,
      universityInstitute: u.university_institute,
      city: u.city,
      address: u.address,
      avatarUrl: u.avatarUrl || null,
      createdAt: u.created_at,
      termsAcceptedAt: u.terms_accepted_at || null
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete a user and their test results (admin only)
app.delete('/api/users/:uid', authenticateAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT uid, name, email, role FROM users WHERE uid = ?', [req.params.uid]);
    let deletedResultsCount = 0;
    if (rows.length > 0) {
      const { name, email, role } = rows[0];
      await pool.query('DELETE FROM users WHERE uid = ?', [req.params.uid]);
      invalidateSessionUserCache(req.params.uid);
      if (email) {
        const [rDel] = await pool.query('DELETE FROM results WHERE candidate_email = ?', [String(email).toLowerCase().trim()]);
        deletedResultsCount += Number(rDel?.affectedRows || 0);
      } else if (name) {
        const [rDel] = await pool.query('DELETE FROM results WHERE candidate_email IS NULL AND candidate_name = ?', [name]);
        deletedResultsCount += Number(rDel?.affectedRows || 0);
      }
      recordAuditLog({
        eventType: 'admin_action',
        severity: 'danger',
        actorName: 'Admin',
        actorRole: 'admin',
        actionTitle: `🗑️ User Account Deleted: ${name || email || req.params.uid}`,
        detailsText: `Admin permanently deleted user "${name || 'Unknown'}" (${email || 'no email'}, role: ${role || 'candidate'}, UID: ${req.params.uid}) along with ${deletedResultsCount} exam result(s). Device: ${describeDevice(req)}`,
        ipAddress: req.ip || '127.0.0.1'
      });
    } else {
      await pool.query('DELETE FROM users WHERE uid = ?', [req.params.uid]);
      recordAuditLog({
        eventType: 'admin_action',
        severity: 'warning',
        actorName: 'Admin',
        actorRole: 'admin',
        actionTitle: `🗑️ User Delete Requested (UID: ${req.params.uid})`,
        detailsText: `No matching user row found in users table. Device: ${describeDevice(req)}`,
        ipAddress: req.ip || '127.0.0.1'
      });
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Trigger manual sync of legacy candidates to users table (Admin Only - SEC-01)
app.post('/api/users/sync', authenticateAdmin, async (req, res) => {
  try {
    await syncCandidatesToUsersTable();
    res.json({ success: true, message: 'Candidates synced successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// API Endpoints

// Simple memory store for live exam sessions
const activeSessions = new Map();
const activeVisitors = new Map();

// Authoritative auto-finalization helper for disconnected expired exams
async function autoFinalizeExpiredSession(session) {
  if (!pool) return;
  try {
    const [quizRows] = await pool.query('SELECT * FROM quizzes WHERE id = ?', [session.quizId]);
    if (quizRows.length === 0) return;
    const quiz = quizRows[0];

    const [questionRows] = await pool.query('SELECT * FROM questions WHERE quiz_id = ?', [session.quizId]);
    if (questionRows.length === 0) return;

    let calculatedScore = 0;
    let calculatedCorrect = 0;
    let calculatedWrong = 0;
    let calculatedSkipped = 0;
    const negativeMarks = Number(quiz.negative_marks || 0);

    for (const q of questionRows) {
      const uAns = session.userAnswers ? session.userAnswers[q.id] : null;
      const isMSQ = q.question_type === 'multiple_select';
      let isCorrect = false;
      let isSkipped = false;

      if (isMSQ) {
        const selected = Array.isArray(uAns?.selectedOptionIds) ? uAns.selectedOptionIds : [];
        let correct = [];
        try { correct = JSON.parse(q.correct_option_ids_json || '[]'); } catch { }
        if (correct.length === 0 && q.correct_option_id) correct = [q.correct_option_id];

        isSkipped = selected.length === 0;
        if (!isSkipped) {
          isCorrect = selected.length === correct.length && selected.every(val => correct.includes(val));
        }
      } else {
        const selected = uAns?.selectedOptionId || null;
        isSkipped = selected === null || selected === undefined || selected === '';
        if (!isSkipped) {
          isCorrect = String(selected).trim().toUpperCase() === String(q.correct_option_id).trim().toUpperCase();
        }
      }

      if (isSkipped) {
        calculatedSkipped++;
      } else if (isCorrect) {
        calculatedCorrect++;
        calculatedScore += Number(q.marks || 1);
      } else {
        calculatedWrong++;
        if (negativeMarks > 0) {
          calculatedScore -= negativeMarks;
        }
      }
    }

    const calculatedMaxScore = questionRows.reduce((acc, q) => acc + Number(q.marks || 1), 0);
    const finalScore = Math.max(0, Math.round(calculatedScore * 100) / 100);
    const computedPercentage = calculatedMaxScore > 0 ? Math.round((finalScore / calculatedMaxScore) * 100) : 0;
    const passingCutoff = (quiz.passing_percentage !== null && quiz.passing_percentage !== undefined) ? Number(quiz.passing_percentage) : 40;
    const passed = passingCutoff <= 0 ? true : computedPercentage >= passingCutoff;
    const timeSpent = session.timeLimitMinutes > 0 ? session.timeLimitMinutes * 60 : 0;
    const safeResultId = `res_auto_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const attemptedAt = new Date().toISOString();

    await pool.query(
      `INSERT INTO results (
        id, quiz_id, quiz_title, candidate_name, candidate_email, topic, score, max_score, percentage,
        passed, time_spent_seconds, correct_answers, wrong_answers, skipped_questions, user_answers_json, attempted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        score=?, percentage=?, passed=?, time_spent_seconds=?, correct_answers=?, wrong_answers=?, skipped_questions=?, user_answers_json=?`,
      [
        safeResultId, quiz.id, quiz.title, session.candidateName, session.candidateEmail ? String(session.candidateEmail).toLowerCase().trim() : null, quiz.topic || session.topic || '',
        finalScore, calculatedMaxScore, computedPercentage, passed ? 1 : 0, timeSpent, calculatedCorrect, calculatedWrong, calculatedSkipped,
        JSON.stringify(session.userAnswers || {}), attemptedAt,
        finalScore, computedPercentage, passed ? 1 : 0, timeSpent, calculatedCorrect, calculatedWrong, calculatedSkipped, JSON.stringify(session.userAnswers || {})
      ]
    );

    recordAuditLog({
      eventType: 'exam_submit',
      severity: passed ? 'success' : 'warning',
      actorName: session.candidateName,
      actorEmail: session.candidateEmail || null,
      actorRole: 'student',
      actionTitle: `⏱️ Exam Auto-Submitted (Time Expired): ${session.candidateName} completed "${quiz.title}" (${computedPercentage}%)`,
      detailsText: `Candidate session timed out while disconnected. Auto-submitted with ${calculatedCorrect + calculatedWrong}/${questionRows.length} questions attempted. Result: ${finalScore}/${calculatedMaxScore} (${computedPercentage}%), Verdict: ${passed ? 'PASSED ✓' : 'FAILED ✗'}, Time Spent: ${timeSpent}s, Correct: ${calculatedCorrect}, Wrong: ${calculatedWrong}, Skipped: ${calculatedSkipped}.`,
      ipAddress: '127.0.0.1'
    });

    console.log(`[Auto-Submit] Successfully auto-finalized expired exam session for ${session.candidateName} on quiz "${quiz.title}" (${computedPercentage}%)`);

    if (session.candidateEmail) {
      collectMistakesFromSubmission({
        quizId: quiz.id,
        quizTitle: quiz.title,
        candidateEmail: session.candidateEmail,
        candidateName: session.candidateName,
        userAnswers: session.userAnswers || {},
        ipAddress: '127.0.0.1',
      }).catch(() => {});
    }
  } catch (err) {
    console.error('[autoFinalizeExpiredSession error]:', err.message);
  }
}

// Monitor active exam sessions & auto-finalize expired abandoned attempts every 20 seconds
let activeSessionsWorkerRunning = false;
setInterval(async () => {
  // Overlap guard: if a previous tick is still waiting on MySQL, skip this tick instead of piling up
  if (activeSessionsWorkerRunning) return;
  activeSessionsWorkerRunning = true;
  try {
  const now = Date.now();

  for (const [key, session] of activeSessions.entries()) {
    // A. Clean up abandoned/closed UNTIMED sessions if no ping received for > 5 minutes.
    // Keep TIMED exam sessions in memory until their time limit + grace period expires
    // so autoFinalizeExpiredSession can submit them even if the candidate closes the tab early.
    const isTimedSession = !session.isUntimed && session.timeLimitMinutes > 0;
    if (!isTimedSession && (now - session.lastSeen > 5 * 60 * 1000)) {
      activeSessions.delete(key);
      continue;
    }

    // 1. Timed exams: check if candidate's time has completely expired
    if (isTimedSession) {
      const totalAllowedMs = session.timeLimitMinutes * 60 * 1000;
      // 60-second grace buffer after timer hits 0 to allow client-side submission to complete first
      const hasTimeExpired = (now - session.startedAt) >= (totalAllowedMs + 60 * 1000);
      const isClientDisconnected = (now - session.lastSeen) > 40 * 1000; // No heartbeat for 40s

      if (hasTimeExpired && isClientDisconnected) {
        // Remove from memory immediately so we don't process it twice
        activeSessions.delete(key);

        if (pool) {
          const workerIdentity = String(session.candidateEmail || session.candidateName || '').toLowerCase().trim();
          const workerLockKey = `${session.quizId}:${workerIdentity}`;
          if (activeResultSubmissions.has(workerLockKey)) {
            // Candidate's own submission is in flight right now; it takes precedence
            continue;
          }
          activeResultSubmissions.add(workerLockKey);
          const workerDbLockName = buildSubmissionLockName(session.quizId, workerIdentity);
          let workerDbLockConn = null;
          try {
            workerDbLockConn = await acquireSubmissionDbLock(workerDbLockName, 0);
            if (!workerDbLockConn) {
              continue;
            }
            // Check if already submitted by the client
            const [existing] = await pool.query(
              `SELECT id FROM results 
               WHERE quiz_id = ? 
                 AND (candidate_email = ? OR candidate_name = ?)
                 AND attempted_at >= ?
               LIMIT 1`,
              [
                session.quizId,
                session.candidateEmail || '',
                session.candidateName || '',
                new Date(session.startedAt - 60000).toISOString()
              ]
            );

            if (existing.length === 0) {
              await autoFinalizeExpiredSession(session);
            }
          } catch (err) {
            console.error('[ActiveSessions Worker]: Error checking existing results:', err.message);
          } finally {
            await releaseSubmissionDbLock(workerDbLockConn, workerDbLockName);
            activeResultSubmissions.delete(workerLockKey);
          }
        }
      }
    } else {
      // 2. Untimed or idle sessions cleanup: remove after 2 hours of inactivity
      if (now - session.lastSeen > 2 * 60 * 60 * 1000) {
        activeSessions.delete(key);
      }
    }
  }

  // Active visitors cleanup (40 seconds without heartbeat)
  for (const [key, visitor] of activeVisitors.entries()) {
    if (now - visitor.lastSeen > 40 * 1000) {
      activeVisitors.delete(key);
    }
  }
  } finally {
    activeSessionsWorkerRunning = false;
  }
}, 20 * 1000);

function getAuthenticatedCandidate(req) {
  const raw = req.signedCookies?.evalnium_session;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.uid || !parsed.email) return null;
    // Only trust the cookie if the session middleware verified it against the users table
    // (prevents deleted / revoked accounts from passing auth with a still-signed cookie).
    if (req.candidateUser && req.candidateUser.uid === parsed.uid) {
      return { ...parsed, name: parsed.name || req.candidateUser.name };
    }
    if (req.sessionCheckFailed && !req.sessionRevoked) {
      return parsed;
    }
  } catch { }
  return null;
}

function getUnlockedQuizIds(req) {
  const raw = req.signedCookies?.evalnium_unlocked_quizzes;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function slugifyQuizTitle(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/['’]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^\w\-]+/g, '')
    .replace(/\-\-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');
}

async function ensureUniqueQuizSlug(conn, desiredSlug, quizId) {
  let base = slugifyQuizTitle(desiredSlug) || `exam-${Date.now().toString(36)}`;
  let candidate = base;
  let counter = 1;
  while (true) {
    const [existing] = await conn.query('SELECT id FROM quizzes WHERE slug = ? AND id != ? LIMIT 1', [candidate, quizId]);
    if (existing.length === 0) {
      return candidate;
    }
    candidate = `${base}-${counter}`;
    counter++;
  }
}

async function upsertTaxonomySetting(connection, settingKey, rawValue) {
  const clean = String(rawValue || '').replace(/\s+/g, ' ').trim();
  if (!clean || clean === 'General') return;
  const [rows] = await connection.query(
    'SELECT setting_value FROM system_settings WHERE setting_key = ?',
    [settingKey]
  );
  let list = [];
  if (rows.length > 0 && rows[0].setting_value) {
    try {
      const parsed = JSON.parse(rows[0].setting_value);
      if (Array.isArray(parsed)) list = parsed;
    } catch { /* ignore malformed JSON */ }
  }
  if (!list.includes(clean)) {
    list.push(clean);
    await connection.query(
      'INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = ?',
      [settingKey, JSON.stringify(list), JSON.stringify(list)]
    );
  }
}

app.get('/api/quizzes/taxonomies', async (req, res) => {
  try {
    const [settingRows] = await pool.query(
      "SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('custom_topics', 'custom_categories')"
    );
    const settingsMap = new Map();
    for (const row of settingRows) {
      try {
        const parsed = JSON.parse(row.setting_value || '[]');
        if (Array.isArray(parsed)) settingsMap.set(row.setting_key, parsed);
      } catch { /* ignore */ }
    }

    const [topicRows] = await pool.query('SELECT DISTINCT topic FROM quizzes WHERE topic IS NOT NULL AND topic != ""');
    const [catRows] = await pool.query('SELECT DISTINCT category FROM quizzes WHERE category IS NOT NULL AND category != "" AND category != "General"');

    const topics = Array.from(new Set([
      ...(settingsMap.get('custom_topics') || []),
      ...topicRows.map(r => String(r.topic).replace(/\s+/g, ' ').trim()).filter(Boolean)
    ])).sort((a, b) => a.localeCompare(b));

    const categories = Array.from(new Set([
      ...(settingsMap.get('custom_categories') || []),
      ...catRows.map(r => String(r.category).replace(/\s+/g, ' ').trim()).filter(c => c && c !== 'General')
    ]));

    res.json({ topics, categories });
  } catch (err) {
    console.error('❌ GET /api/quizzes/taxonomies error:', err);
    res.status(500).json({ error: 'Failed to load taxonomies' });
  }
});

// 1. Quizzes (with Granular Admin Settings & Rules)
// Cache of the formatted admin question bank + public question counts. Invalidated on every quiz write,
// so repeated admin catalog polls no longer re-scan and re-parse the entire questions/options tables.
let questionBankCache = null; // { at, adminQuestionsByQuiz, questionCountMap }
let questionCountCache = null; // { at, questionCountMap }
const QUESTION_BANK_CACHE_TTL_MS = 5 * 60 * 1000;
function invalidateQuestionBankCache() {
  questionBankCache = null;
  questionCountCache = null;
}

app.get('/api/quizzes', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    const isAdmin = isAdminAuthenticatedRequest(req);
    // Optional lightweight mode for admin dashboards that only need catalog metadata
    const metaOnly = req.query.meta === '1' || req.query.meta === 'true';
    const authenticatedCandidate = getAuthenticatedCandidate(req);

    // Non-admin candidates can only see published quizzes; admins see drafts and published quizzes
    const quizQuery = isAdmin
      ? 'SELECT * FROM quizzes ORDER BY created_at DESC'
      : 'SELECT * FROM quizzes WHERE is_published = 1 ORDER BY created_at DESC';

    const [quizRows] = await pool.query(quizQuery);

    // Fetch question counts (and full question bank for Admin) in bulk — eliminates N+1 / N*M query bottlenecks
    let questionCountMap;
    let adminQuestionsByQuiz = null;

    if (isAdmin && !metaOnly && questionBankCache && Date.now() - questionBankCache.at < QUESTION_BANK_CACHE_TTL_MS) {
      adminQuestionsByQuiz = questionBankCache.adminQuestionsByQuiz;
      questionCountMap = questionBankCache.questionCountMap;
    } else if (isAdmin && !metaOnly) {
      const [[allQuestionRows], [allOptionRows]] = await Promise.all([
        pool.query('SELECT * FROM questions'),
        pool.query('SELECT question_id, option_letter as id, option_text as text, image_url as imageUrl FROM options ORDER BY option_letter ASC')
      ]);
      const optionsByQuestion = new Map();
      for (const o of allOptionRows) {
        let list = optionsByQuestion.get(o.question_id);
        if (!list) {
          list = [];
          optionsByQuestion.set(o.question_id, list);
        }
        list.push(o);
      }
      adminQuestionsByQuiz = new Map();
      questionCountMap = new Map();
      for (const quest of allQuestionRows) {
        const formatted = formatQuestionRow(quest, optionsByQuestion.get(quest.id) || [], false);
        let qList = adminQuestionsByQuiz.get(quest.quiz_id);
        if (!qList) {
          qList = [];
          adminQuestionsByQuiz.set(quest.quiz_id, qList);
        }
        qList.push(formatted);
        questionCountMap.set(quest.quiz_id, qList.length);
      }
      questionBankCache = { at: Date.now(), adminQuestionsByQuiz, questionCountMap };
    } else if (questionCountCache && Date.now() - questionCountCache.at < 60 * 1000) {
      questionCountMap = questionCountCache.questionCountMap;
    } else {
      const [countRowsAll] = await pool.query('SELECT quiz_id, COUNT(*) AS total FROM questions GROUP BY quiz_id');
      questionCountMap = new Map(countRowsAll.map((row) => [row.quiz_id, Number(row.total || 0)]));
      questionCountCache = { at: Date.now(), questionCountMap };
    }

    const quizzes = [];
    for (const q of quizRows) {
      let allowedList = null;
      try {
        allowedList = q.allowed_emails ? JSON.parse(q.allowed_emails) : null;
      } catch {
        allowedList = null;
      }

      // Enforce invite-only allowedEmails server-side so unauthorized callers cannot pull restricted papers
      if (!isAdmin && Array.isArray(allowedList) && allowedList.length > 0) {
        const callerEmail = authenticatedCandidate?.email?.toLowerCase().trim() || '';
        const isAllowed = callerEmail && allowedList.some((e) => String(e).toLowerCase().trim() === callerEmail);
        if (!isAllowed) {
          continue;
        }
      }

      // Enforce scheduled auto-publishing so candidates cannot see future drafts before publish_at
      if (!isAdmin && q.publish_at) {
        const pubMs = parseISTDateMs(q.publish_at);
        if (!isNaN(pubMs) && Date.now() < pubMs) {
          continue;
        }
      }

      const questionCount = questionCountMap.get(q.id) || 0;
      // Anti-scraping protection: catalog endpoint only returns full question arrays to authenticated Admins.
      // Candidates fetch questions on demand via GET /api/quizzes/:id/paper when starting an exam.
      const questions = isAdmin && adminQuestionsByQuiz
        ? (adminQuestionsByQuiz.get(q.id) || [])
        : [];

      quizzes.push({
        id: q.id,
        slug: q.slug || undefined,
        title: q.title,
        description: q.description,
        topic: q.topic,
        category: q.category,
        difficulty: q.difficulty || 'Medium',
        timeLimitMinutes: q.time_limit_minutes,
        passingPercentage: q.passing_percentage,
        negativeMarks: q.negative_marks,
        quizType: q.quiz_type,
        scheduledStartDateTime: q.scheduled_start_datetime,
        scheduledEndDateTime: q.scheduled_end_datetime,
        isPublished: Boolean(q.is_published),
        isGuestDemo: Boolean(q.is_guest_demo),
        createdAt: q.created_at,
        updatedAt: q.updated_at,
        author: q.author,
        enableCertificate: Boolean(q.enable_certificate),
        enableAntiCheating: Boolean(q.enable_anti_cheating),
        enableCameraProctoring: Boolean(q.enable_camera_proctoring),
        timingMode: q.timing_mode || 'quiz',
        sectionalConfig: safeJsonParse(q.sectional_config_json, []),
        questionTimeLimitSeconds: q.question_time_limit_seconds || 60,
        preventPreviousSectionReturn: Boolean(q.prevent_prev_section),
        preventEarlyNextSection: Boolean(q.prevent_early_next_section),
        preventPreviousQuestionReturn: Boolean(q.prevent_prev_question),
        preventEarlyNextQuestion: Boolean(q.prevent_early_next_question),
        preventQuestionCopy: q.prevent_question_copy !== undefined && q.prevent_question_copy !== null ? Boolean(q.prevent_question_copy) : true,
        preventScreenshot: q.prevent_screenshot !== undefined && q.prevent_screenshot !== null ? Boolean(q.prevent_screenshot) : true,
        enableWatermark: q.enable_watermark !== undefined && q.enable_watermark !== null ? Boolean(q.enable_watermark) : true,
        hideResultQuestions: Boolean(q.hide_result_questions),
        shuffleQuestions: q.shuffle_questions !== undefined ? Boolean(q.shuffle_questions) : true,
        shuffleOptions: q.shuffle_options !== undefined ? Boolean(q.shuffle_options) : true,
        enablePracticeMode: Boolean(q.enable_practice_mode),
        lockOptionOnSelect: Boolean(q.lock_option_on_select),
        defaultLanguageMode: q.default_language_mode || 'en',
        hasAccessCode: Boolean(q.access_code),
        accessCode: isAdmin ? (q.access_code || undefined) : undefined,
        allowedEmails: isAdmin ? (allowedList || undefined) : undefined,
        questionViewMode: q.question_view_mode || 'both',
        maxAttempts: q.max_attempts || 0,
        allowManualEarlyMove: Boolean(q.allow_manual_early_move),
        maxTabSwitches: q.max_tab_switches || 3,
        resultAnnouncementDateTime: q.result_announcement_datetime || undefined,
        autoEmailResults: q.auto_email_results !== 0 && q.auto_email_results !== false,
        publishAt: q.publish_at || undefined,
        customBadge: q.custom_badge || undefined,
        badgeExpiresAt: q.badge_expires_at || undefined,
        showBadge: q.show_badge !== 0,
        showCountdown: q.show_timer !== 0,
        showDates: q.show_dates !== 0,
        contestEndBehavior: q.contest_end_behavior === 'strict_cutoff' ? 'strict_cutoff' : 'allow_full_duration',
        questionCount,
        questions,
      });
    }

    res.json(quizzes);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function formatQuestionRow(quest, optRows, stripAnswers = false) {
  return {
    id: quest.id,
    questionText: quest.question_text,
    passage: quest.passage || undefined,
    questionEnglish: quest.question_english,
    questionHindi: quest.question_hindi,
    correctOptionId: stripAnswers ? undefined : quest.correct_option_id,
    explanation: stripAnswers ? undefined : quest.explanation,
    explanationEnglish: stripAnswers ? undefined : quest.explanation_english,
    explanationHindi: stripAnswers ? undefined : quest.explanation_hindi,
    subtopicTags: quest.subtopic_tags || '',
    syllabusUnit: quest.syllabus_unit || '',
    topic: quest.topic,
    marks: quest.marks,
    questionType: quest.question_type || 'mcq',
    imageUrl: quest.image_url || undefined,
    listI: safeJsonParse(quest.list_i_json, []),
    listII: safeJsonParse(quest.list_ii_json, []),
    listITitle: quest.list_i_title || undefined,
    listIITitle: quest.list_ii_title || undefined,
    listIOrder: quest.list_i_order || undefined,
    listIIOrder: quest.list_ii_order || undefined,
    correctOptionIds: stripAnswers ? undefined : safeJsonParse(quest.correct_option_ids_json, []),
    options: optRows.map(o => ({ id: o.id, text: o.text, imageUrl: o.imageUrl || undefined })),
  };
}

async function loadQuizQuestions(quizId, { stripAnswers = false } = {}) {
  const [qRows] = await pool.query('SELECT * FROM questions WHERE quiz_id = ?', [quizId]);
  if (qRows.length === 0) return [];

  const qIds = qRows.map(q => q.id);
  const placeholders = qIds.map(() => '?').join(',');
  const [allOptRows] = await pool.query(
    `SELECT question_id, option_letter as id, option_text as text, image_url as imageUrl
     FROM options
     WHERE question_id IN (${placeholders})
     ORDER BY option_letter ASC`,
    qIds
  );

  const optionsByQuestion = new Map();
  for (const o of allOptRows) {
    let list = optionsByQuestion.get(o.question_id);
    if (!list) {
      list = [];
      optionsByQuestion.set(o.question_id, list);
    }
    list.push(o);
  }

  return qRows.map(quest => formatQuestionRow(quest, optionsByQuestion.get(quest.id) || [], stripAnswers));
}

async function authorizeQuizAccess(req, q, { checkScheduleStart = true } = {}) {
  const isAdmin = isAdminAuthenticatedRequest(req);
  if (isAdmin) return { allowed: true, isAdmin: true };

  if (!q.is_published) return { allowed: false, status: 403, error: 'This exam is not published.' };

  if (q.publish_at) {
    const pubMs = parseISTDateMs(q.publish_at);
    if (!isNaN(pubMs) && Date.now() < pubMs) {
      return { allowed: false, status: 403, error: 'This exam is not published yet.' };
    }
  }

  let allowedList = null;
  try { allowedList = q.allowed_emails ? JSON.parse(q.allowed_emails) : null; } catch { allowedList = null; }
  if (Array.isArray(allowedList) && allowedList.length > 0) {
    const authenticatedCandidate = getAuthenticatedCandidate(req);
    const callerEmail = authenticatedCandidate?.email?.toLowerCase().trim() || '';
    const isAllowed = callerEmail && allowedList.some((e) => String(e).toLowerCase().trim() === callerEmail);
    if (!isAllowed) {
      return { allowed: false, status: 403, error: 'Access restricted to invited candidates.' };
    }
  }

  if (checkScheduleStart && q.scheduled_start_datetime && Date.now() < parseISTDateMs(q.scheduled_start_datetime)) {
    return { allowed: false, status: 403, error: 'This exam has not started yet.' };
  }

  const unlockedIds = getUnlockedQuizIds(req);
  if (q.access_code && !unlockedIds.includes(q.id)) {
    return { allowed: false, status: 403, error: 'Passcode verification required.' };
  }

  return { allowed: true, isAdmin: false };
}

// Fetch exam questions when starting an exam; strips answers/explanations for non-practice exams
app.get('/api/quizzes/:id/paper', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM quizzes WHERE id = ? OR slug = ? LIMIT 1', [req.params.id, req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Quiz not found' });
    const q = rows[0];

    const gate = await authorizeQuizAccess(req, q, { checkScheduleStart: true });
    if (!gate.allowed) return res.status(gate.status).json({ error: gate.error });

    if (!gate.isAdmin) {
      if (q.scheduled_end_datetime && Date.now() > parseISTDateMs(q.scheduled_end_datetime)) {
        return res.status(403).json({ error: 'The window for this scheduled examination has closed.' });
      }
      const maxAllowed = q.quiz_type === 'live_contest' ? 1 : Number(q.max_attempts || 0);
      const caller = getAuthenticatedCandidate(req);
      if (maxAllowed > 0 && caller?.email) {
        const [[{ used }]] = await pool.query(
          'SELECT COUNT(*) as used FROM results WHERE quiz_id = ? AND candidate_email = ?',
          [q.id, caller.email]
        );
        if (Number(used) >= maxAllowed) {
          return res.status(403).json({ error: `Attempt limit reached (${used}/${maxAllowed}) for this exam.` });
        }
      }
    }

    const stripAnswers = !gate.isAdmin && !Boolean(q.enable_practice_mode);
    const questions = await loadQuizQuestions(q.id, { stripAnswers });
    res.json({ quizId: q.id, questions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fetch full questions + answers for post-exam result review (respects hide_result_questions & result_announcement_datetime)
app.get('/api/quizzes/:id/review', async (req, res) => {
  try {
    const isAdmin = isAdminAuthenticatedRequest(req);
    const authenticatedCandidate = getAuthenticatedCandidate(req);
    if (!isAdmin && !authenticatedCandidate) {
      return res.status(401).json({ error: 'Sign in required to review answers.' });
    }

    const [rows] = await pool.query('SELECT * FROM quizzes WHERE id = ? OR slug = ? LIMIT 1', [req.params.id, req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Quiz not found' });
    const q = rows[0];

    const gate = await authorizeQuizAccess(req, q, { checkScheduleStart: false });
    if (!gate.allowed) return res.status(gate.status).json({ error: gate.error });

    if (!isAdmin && q.hide_result_questions) {
      return res.status(403).json({ error: 'Question review is restricted for this exam.' });
    }

    // Security: Prevent pre-submission answer-key harvesting by requiring at least one completed attempt
    if (!isAdmin) {
      const callerEmail = String(authenticatedCandidate?.email || '').toLowerCase().trim();
      const [attemptCheck] = await pool.query(
        'SELECT 1 FROM results WHERE quiz_id = ? AND candidate_email = ? LIMIT 1',
        [q.id, callerEmail]
      );
      if (attemptCheck.length === 0) {
        return res.status(403).json({ error: 'Complete and submit the exam before viewing the answer key and review.' });
      }
    }

    const isResultGated = q.result_announcement_datetime && Date.now() < parseISTDateMs(q.result_announcement_datetime);
    const stripAnswers = !isAdmin && Boolean(isResultGated);
    const questions = await loadQuizQuestions(q.id, { stripAnswers });
    res.json({ quizId: q.id, questions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const quizAccessLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 60,
  keyGenerator: (req, ip) => `${ip}:${req.params?.id || ''}`,
  message: 'Too many exam passcode attempts. Please wait 15 minutes before retrying.'
});

app.post('/api/quizzes/:id/verify-access', quizAccessLimiter, async (req, res) => {
  try {
    const { id } = req.params;
    const { passcode } = req.body || {};
    const [rows] = await pool.query('SELECT id, access_code, is_published FROM quizzes WHERE id = ? OR slug = ? LIMIT 1', [id, id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Exam not found.' });
    }
    const quiz = rows[0];
    if (!quiz.is_published && !isAdminAuthenticatedRequest(req)) {
      return res.status(404).json({ error: 'Exam not found.' });
    }
    if (!quiz.access_code) {
      return res.json({ success: true, verified: true });
    }
    if (!passcode || !safeCompareSecret(String(passcode), String(quiz.access_code))) {
      return res.status(403).json({ error: 'Incorrect Passcode. Please try again.' });
    }

    // Always store the canonical quiz id (never the slug) so /paper and /results checks match
    const canonicalId = String(quiz.id);
    const existingUnlocked = getUnlockedQuizIds(req).filter((qid) => qid !== canonicalId);
    const updatedUnlocked = [...existingUnlocked, canonicalId].slice(-50);
    res.cookie('evalnium_unlocked_quizzes', JSON.stringify(updatedUnlocked), {
      httpOnly: true,
      secure: isHttpsRequest(req),
      sameSite: 'lax',
      signed: true,
      maxAge: 12 * 60 * 60 * 1000 // 12 hours
    });
    return res.json({ success: true, verified: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fast atomic toggle for quiz publishing / unpublishing
app.patch('/api/quizzes/:id/publish', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  const { isPublished } = req.body;
  try {
    const pubVal = isPublished ? 1 : 0;
    const updatedAt = new Date().toISOString();
    const [[existingQuizMeta]] = await pool.query('SELECT title FROM quizzes WHERE id = ? LIMIT 1', [id]);
    const [result] = await pool.query(
      'UPDATE quizzes SET is_published = ?, updated_at = ? WHERE id = ?',
      [pubVal, updatedAt, id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Quiz not found' });
    }
    invalidateSeoQuizzesCache();
    recordAuditLog({
      eventType: 'admin_action',
      severity: pubVal ? 'success' : 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `${pubVal ? '📢 Quiz Published' : '📝 Quiz Unpublished'}: "${existingQuizMeta?.title || id}"`,
      detailsText: `Quiz ID: ${id} | New Status: ${pubVal ? 'LIVE (Published)' : 'DRAFT (Unpublished)'} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });
    return res.json({ success: true, id, isPublished: Boolean(pubVal), updatedAt });
  } catch (err) {
    console.error('Error toggling quiz publish status:', err);
    return res.status(500).json({ error: err.message || 'Failed to update publish status' });
  }
});

app.post('/api/quizzes', authenticateAdmin, async (req, res) => {
  let connection;
  try {
    const q = req.body;
    const normalizedTopic = String(q.topic || 'General').replace(/\s+/g, ' ').trim();

    connection = await pool.getConnection();
    await connection.beginTransaction();

    // Capture previous snapshot (if updating) so admin audit log records exact field diffs
    const [[prevQuizRow]] = await connection.query(
      `SELECT title, category, topic, time_limit_minutes, passing_percentage, negative_marks, is_published, max_attempts, quiz_type, enable_anti_cheating, enable_camera_proctoring, hide_result_questions,
        (SELECT COUNT(*) FROM questions WHERE quiz_id = quizzes.id) AS prev_q_count
       FROM quizzes WHERE id = ? LIMIT 1`,
      [q.id]
    );

    const finalSlug = await ensureUniqueQuizSlug(connection, q.slug || q.title, q.id);

    // Insert or update quiz
    await connection.query(
      `INSERT INTO quizzes (
        id, slug, title, description, topic, category, difficulty, time_limit_minutes, passing_percentage, negative_marks, quiz_type, scheduled_start_datetime, scheduled_end_datetime, is_published, is_guest_demo, created_at, updated_at, author,
        enable_certificate, enable_anti_cheating, enable_camera_proctoring, timing_mode, sectional_config_json, question_time_limit_seconds, prevent_prev_section, prevent_early_next_section, prevent_prev_question, prevent_early_next_question,
        shuffle_questions, shuffle_options, enable_practice_mode, lock_option_on_select, default_language_mode, access_code, allowed_emails, question_view_mode, max_attempts, allow_manual_early_move, result_announcement_datetime, auto_email_results, max_tab_switches, prevent_question_copy, prevent_screenshot, enable_watermark, hide_result_questions,
        publish_at, custom_badge, badge_expires_at, show_badge, show_timer, show_dates, contest_end_behavior
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE 
        slug=?, title=?, description=?, topic=?, category=?, difficulty=?, time_limit_minutes=?, passing_percentage=?, negative_marks=?, quiz_type=?, scheduled_start_datetime=?, scheduled_end_datetime=?, is_published=?, is_guest_demo=?, updated_at=?,
        enable_certificate=?, enable_anti_cheating=?, enable_camera_proctoring=?, timing_mode=?, sectional_config_json=?, question_time_limit_seconds=?, prevent_prev_section=?, prevent_early_next_section=?, prevent_prev_question=?, prevent_early_next_question=?,
        shuffle_questions=?, shuffle_options=?, enable_practice_mode=?, lock_option_on_select=?, default_language_mode=?, access_code=?, allowed_emails=?, question_view_mode=?, max_attempts=?, allow_manual_early_move=?, result_announcement_datetime=?, auto_email_results=?, max_tab_switches=?, prevent_question_copy=?, prevent_screenshot=?, enable_watermark=?, hide_result_questions=?,
        publish_at=?, custom_badge=?, badge_expires_at=?, show_badge=?, show_timer=?, show_dates=?, contest_end_behavior=?`,
      [
        q.id, finalSlug, q.title, q.description, normalizedTopic, q.category || 'General', q.difficulty || 'Medium', q.timeLimitMinutes, q.passingPercentage, q.negativeMarks, q.quizType || 'practice', q.scheduledStartDateTime || null, q.scheduledEndDateTime || null, q.isPublished ? 1 : 0, q.isGuestDemo ? 1 : 0, q.createdAt, q.updatedAt, q.author || 'Admin',
        q.enableCertificate !== false ? 1 : 0, q.enableAntiCheating ? 1 : 0, q.enableCameraProctoring ? 1 : 0, q.timingMode || 'quiz', JSON.stringify(q.sectionalConfig || []), q.questionTimeLimitSeconds || 60, q.preventPreviousSectionReturn ? 1 : 0, q.preventEarlyNextSection ? 1 : 0, q.preventPreviousQuestionReturn ? 1 : 0, q.preventEarlyNextQuestion ? 1 : 0,
        q.shuffleQuestions !== false ? 1 : 0, q.shuffleOptions !== false ? 1 : 0, q.enablePracticeMode ? 1 : 0, q.lockOptionOnSelect ? 1 : 0, q.defaultLanguageMode || 'en', q.accessCode || null, q.allowedEmails ? JSON.stringify(q.allowedEmails) : null, q.questionViewMode || 'both', q.maxAttempts || 0, q.allowManualEarlyMove ? 1 : 0, q.resultAnnouncementDateTime || null, q.autoEmailResults !== false ? 1 : 0, q.maxTabSwitches || 3, q.preventQuestionCopy !== false ? 1 : 0, q.preventScreenshot !== false ? 1 : 0, q.enableWatermark !== false ? 1 : 0, q.hideResultQuestions ? 1 : 0,
        q.publishAt || null, q.customBadge || null, q.badgeExpiresAt || null, q.showBadge !== false ? 1 : 0, q.showCountdown !== false ? 1 : 0, q.showDates !== false ? 1 : 0, q.contestEndBehavior === 'strict_cutoff' ? 'strict_cutoff' : 'allow_full_duration',

        finalSlug, q.title, q.description, normalizedTopic, q.category || 'General', q.difficulty || 'Medium', q.timeLimitMinutes, q.passingPercentage, q.negativeMarks, q.quizType || 'practice', q.scheduledStartDateTime || null, q.scheduledEndDateTime || null, q.isPublished ? 1 : 0, q.isGuestDemo ? 1 : 0, q.updatedAt,
        q.enableCertificate !== false ? 1 : 0, q.enableAntiCheating ? 1 : 0, q.enableCameraProctoring ? 1 : 0, q.timingMode || 'quiz', JSON.stringify(q.sectionalConfig || []), q.questionTimeLimitSeconds || 60, q.preventPreviousSectionReturn ? 1 : 0, q.preventEarlyNextSection ? 1 : 0, q.preventPreviousQuestionReturn ? 1 : 0, q.preventEarlyNextQuestion ? 1 : 0,
        q.shuffleQuestions !== false ? 1 : 0, q.shuffleOptions !== false ? 1 : 0, q.enablePracticeMode ? 1 : 0, q.lockOptionOnSelect ? 1 : 0, q.defaultLanguageMode || 'en', q.accessCode || null, q.allowedEmails ? JSON.stringify(q.allowedEmails) : null, q.questionViewMode || 'both', q.maxAttempts || 0, q.allowManualEarlyMove ? 1 : 0, q.resultAnnouncementDateTime || null, q.autoEmailResults !== false ? 1 : 0, q.maxTabSwitches || 3, q.preventQuestionCopy !== false ? 1 : 0, q.preventScreenshot !== false ? 1 : 0, q.enableWatermark !== false ? 1 : 0, q.hideResultQuestions ? 1 : 0,
        q.publishAt || null, q.customBadge || null, q.badgeExpiresAt || null, q.showBadge !== false ? 1 : 0, q.showCountdown !== false ? 1 : 0, q.showDates !== false ? 1 : 0, q.contestEndBehavior === 'strict_cutoff' ? 'strict_cutoff' : 'allow_full_duration'
      ]
    );

    // Keep historical scorecard subjects/titles synced with updated quiz metadata
    await connection.query(
      'UPDATE results SET topic = ?, quiz_title = ? WHERE quiz_id = ?',
      [normalizedTopic, q.title, q.id]
    );

    // Permanently record subject/topic and folder/category in MySQL system_settings
    await upsertTaxonomySetting(connection, 'custom_topics', normalizedTopic);
    await upsertTaxonomySetting(connection, 'custom_categories', q.category);

    // Replace questions (batched multi-row INSERTs instead of one round-trip per question/option)
    await connection.query('DELETE FROM questions WHERE quiz_id = ?', [q.id]);
    const questionList = Array.isArray(q.questions) ? q.questions : [];

    // Guard against primary-key collisions with OTHER quizzes (e.g. re-imported JSON files)
    // without touching valid IDs belonging to the current quiz (preserves all historical responses/bookmarks).
    const incomingIds = questionList.map((quest) => quest?.id).filter(Boolean);
    const collidingIds = new Set();
    if (incomingIds.length > 0) {
      const [existingOtherRows] = await connection.query(
        'SELECT id FROM questions WHERE id IN (?)',
        [incomingIds]
      );
      for (const row of existingOtherRows) {
        collidingIds.add(String(row.id));
      }
    }
    const usedIdsInBatch = new Set();
    const questionRowsToInsert = [];
    const optionRowsToInsert = [];
    for (let idx = 0; idx < questionList.length; idx++) {
      const quest = questionList[idx];
      let resolvedId = quest.id ? String(quest.id).trim() : '';
      if (!resolvedId || collidingIds.has(resolvedId) || usedIdsInBatch.has(resolvedId)) {
        resolvedId = `${q.id}_q_${idx}_${crypto.randomBytes(3).toString('hex')}`;
      }
      usedIdsInBatch.add(resolvedId);
      questionRowsToInsert.push([
        resolvedId, q.id, quest.questionText, quest.passage || null, quest.questionEnglish || null, quest.questionHindi || null, quest.correctOptionId || null, quest.explanation || null, quest.explanationEnglish || null, quest.explanationHindi || null, quest.topic || q.topic, quest.marks || 1,
        quest.questionType || 'mcq', quest.imageUrl || null, JSON.stringify(quest.listI || []), JSON.stringify(quest.listII || []), quest.listITitle || null, quest.listIITitle || null, quest.listIOrder || 'alpha_upper', quest.listIIOrder || 'roman_upper', JSON.stringify(quest.correctOptionIds || [quest.correctOptionId || 'A']), String(quest.subtopicTags || '').trim().slice(0, 500) || null, String(quest.syllabusUnit || '').trim().slice(0, 200) || null
      ]);
      for (const opt of (Array.isArray(quest.options) ? quest.options : [])) {
        optionRowsToInsert.push([resolvedId, opt.id, opt.text, opt.imageUrl || null]);
      }
    }
    // Chunk to stay well under max_allowed_packet when questions embed base64 images
    const QUESTION_INSERT_CHUNK = 50;
    for (let i = 0; i < questionRowsToInsert.length; i += QUESTION_INSERT_CHUNK) {
      await connection.query(
        `INSERT INTO questions (
          id, quiz_id, question_text, passage, question_english, question_hindi, correct_option_id, explanation, explanation_english, explanation_hindi, topic, marks,
          question_type, image_url, list_i_json, list_ii_json, list_i_title, list_ii_title, list_i_order, list_ii_order, correct_option_ids_json, subtopic_tags, syllabus_unit
         ) VALUES ?`,
        [questionRowsToInsert.slice(i, i + QUESTION_INSERT_CHUNK)]
      );
    }
    const OPTION_INSERT_CHUNK = 400;
    for (let i = 0; i < optionRowsToInsert.length; i += OPTION_INSERT_CHUNK) {
      await connection.query(
        `INSERT INTO options (question_id, option_letter, option_text, image_url) VALUES ?`,
        [optionRowsToInsert.slice(i, i + OPTION_INSERT_CHUNK)]
      );
    }

    await connection.commit();
    invalidateSeoQuizzesCache();
    invalidateQuestionBankCache();

    const newQCount = q.questions?.length || 0;
    let diffSummary = `Category: ${q.category || 'General'}, Topic: ${normalizedTopic}, Time: ${q.timeLimitMinutes}m, Pass: ${q.passingPercentage}%, Published: ${q.isPublished ? 'Yes' : 'No'}`;
    if (prevQuizRow) {
      const diffs = [];
      if (prevQuizRow.title !== q.title) diffs.push(`Title: "${prevQuizRow.title}" → "${q.title}"`);
      if (Number(prevQuizRow.prev_q_count) !== newQCount) diffs.push(`Questions: ${prevQuizRow.prev_q_count} → ${newQCount}`);
      if (Number(prevQuizRow.time_limit_minutes) !== Number(q.timeLimitMinutes)) diffs.push(`Time: ${prevQuizRow.time_limit_minutes}m → ${q.timeLimitMinutes}m`);
      if (Number(prevQuizRow.passing_percentage) !== Number(q.passingPercentage)) diffs.push(`Pass: ${prevQuizRow.passing_percentage}% → ${q.passingPercentage}%`);
      if (Number(prevQuizRow.negative_marks || 0) !== Number(q.negativeMarks || 0)) diffs.push(`Negative: ${prevQuizRow.negative_marks || 0} → ${q.negativeMarks || 0}`);
      if (Boolean(prevQuizRow.is_published) !== Boolean(q.isPublished)) diffs.push(`Status: ${prevQuizRow.is_published ? 'Live' : 'Draft'} → ${q.isPublished ? 'Live' : 'Draft'}`);
      if (Number(prevQuizRow.max_attempts || 0) !== Number(q.maxAttempts || 0)) diffs.push(`MaxAttempts: ${prevQuizRow.max_attempts || 0} → ${q.maxAttempts || 0}`);
      if (Boolean(prevQuizRow.enable_anti_cheating) !== Boolean(q.enableAntiCheating)) diffs.push(`Anti-Cheat: ${prevQuizRow.enable_anti_cheating ? 'ON' : 'OFF'} → ${q.enableAntiCheating ? 'ON' : 'OFF'}`);
      if (Boolean(prevQuizRow.enable_camera_proctoring) !== Boolean(q.enableCameraProctoring)) diffs.push(`Camera: ${prevQuizRow.enable_camera_proctoring ? 'ON' : 'OFF'} → ${q.enableCameraProctoring ? 'ON' : 'OFF'}`);
      if (Boolean(prevQuizRow.hide_result_questions) !== Boolean(q.hideResultQuestions)) diffs.push(`HideResultQ: ${prevQuizRow.hide_result_questions ? 'ON' : 'OFF'} → ${q.hideResultQuestions ? 'ON' : 'OFF'}`);
      diffSummary = diffs.length > 0
        ? `Edited fields: ${diffs.join(' | ')} | Device: ${describeDevice(req)}`
        : `Questions/content re-saved (${newQCount} Qs, no metadata fields changed) | Device: ${describeDevice(req)}`;
    } else {
      diffSummary = `New Exam Created | ${diffSummary} | Device: ${describeDevice(req)}`;
    }

    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: prevQuizRow
        ? `✏️ Quiz Edited: "${q.title}" (${newQCount} Qs)`
        : `🆕 Quiz Created: "${q.title}" (${newQCount} Qs)`,
      detailsText: diffSummary,
      ipAddress: req.ip || '127.0.0.1'
    });

    // 4. Automatic Email Notification Trigger on New Exam Publish
    if (q.notifyCandidates) {
      (async () => {
        try {
          const [candidateRows] = await pool.query(
            `SELECT DISTINCT email, name 
             FROM users 
             WHERE email IS NOT NULL 
               AND email != '' 
               AND email NOT LIKE '%@evalnium.app'`
          );
          console.log(`[EXAM ALERT] 📢 Notifying ${candidateRows.length} candidates about new assessment: "${q.title}"`);

          for (const cand of candidateRows) {
            try {
              await sendTemplatedEmail({
                to: cand.email,
                templateId: 'new_exam_alert',
                templateData: {
                  candidate_name: cand.name || 'Candidate',
                  quiz_title: q.title,
                  question_count: q.questions?.length || 0,
                  duration_minutes: q.timeLimitMinutes || 15,
                  quiz_id: q.slug || q.id
                }
              });
              // 1200ms cooldown between dispatches to respect Gmail SMTP rate limits and avoid spam bounce
              await new Promise(resolve => setTimeout(resolve, 1200));
            } catch (candErr) {
              console.error(`Failed to dispatch new exam alert to ${cand.email}:`, candErr.message);
            }
          }
        } catch (fetchErr) {
          console.error('Failed to query candidate list for new exam alert:', fetchErr.message);
        }
      })();
    }


    res.json({ success: true });
  } catch (err) {
    if (connection) {
      await connection.rollback();
    }
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

// Admin: 1-Click Toggle "Free Open Demo Paper" (No Login Wall) on any published quiz
app.patch('/api/admin/quizzes/:id/guest-demo', authenticateAdmin, async (req, res) => {
  try {
    const quizId = String(req.params.id || '').trim().slice(0, 100);
    const [[existing]] = await pool.query('SELECT id, title, is_guest_demo FROM quizzes WHERE id = ? LIMIT 1', [quizId]);
    if (!existing) return res.status(404).json({ error: 'Quiz not found.' });
    const nextVal = req.body?.isGuestDemo !== undefined ? (req.body.isGuestDemo ? 1 : 0) : (existing.is_guest_demo ? 0 : 1);
    await pool.query('UPDATE quizzes SET is_guest_demo = ?, updated_at = ? WHERE id = ?', [nextVal, new Date().toISOString(), quizId]);
    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `${nextVal ? 'Enabled' : 'Disabled'} Free Guest Demo Mode: "${existing.title}"`,
      detailsText: `Quiz ID: ${quizId} | is_guest_demo=${nextVal}`,
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.json({ success: true, quizId, isGuestDemo: Boolean(nextVal) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

const guestDemoGradeLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 40,
  message: 'Too many demo grading requests. Please wait a few minutes or sign in for unlimited tests.'
});

// Public Server-Side Grader STRICTLY for Admin-Designated Free Open Demo Papers (is_guest_demo = 1)
app.post('/api/public/demo-grade', guestDemoGradeLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const quizId = String(b.quizId || '').trim().slice(0, 120);
    if (!quizId) return res.status(400).json({ error: 'quizId is required.' });

    const [[quiz]] = await pool.query('SELECT * FROM quizzes WHERE (id = ? OR slug = ?) AND is_published = 1 AND is_guest_demo = 1 LIMIT 1', [quizId, quizId]);
    if (!quiz) {
      return res.status(403).json({ error: 'This paper is not enabled for Guest Demo mode. Please sign in to submit.' });
    }

    const [questionRows] = await pool.query('SELECT * FROM questions WHERE quiz_id = ? ORDER BY id ASC', [quiz.id]);
    if (questionRows.length === 0) {
      return res.status(400).json({ error: 'Demo paper has no questions.' });
    }

    const userAnswers = (b.userAnswers && typeof b.userAnswers === 'object') ? b.userAnswers : {};
    const negativeMarks = Number(quiz.negative_marks || 0);
    let calculatedScore = 0;
    let calculatedCorrect = 0;
    let calculatedWrong = 0;
    let calculatedSkipped = 0;

    for (const q of questionRows) {
      const uAns = userAnswers[q.id] || null;
      const isMSQ = q.question_type === 'multiple_select';
      let isCorrect = false;
      let isSkipped = false;

      if (isMSQ) {
        const rawSelected = Array.isArray(uAns?.selectedOptionIds) ? uAns.selectedOptionIds : [];
        const selectedSet = new Set(rawSelected.map((v) => String(v).trim().toUpperCase()).filter(Boolean));
        let rawCorrect = [];
        try { rawCorrect = JSON.parse(q.correct_option_ids_json || '[]'); } catch { }
        if (rawCorrect.length === 0 && q.correct_option_id) rawCorrect = [q.correct_option_id];
        const correctSet = new Set(rawCorrect.map((v) => String(v).trim().toUpperCase()).filter(Boolean));
        isSkipped = selectedSet.size === 0;
        if (!isSkipped && correctSet.size > 0) {
          isCorrect = selectedSet.size === correctSet.size && [...selectedSet].every((val) => correctSet.has(val));
        }
      } else {
        const selected = uAns?.selectedOptionId || null;
        isSkipped = selected === null || selected === undefined || selected === '';
        if (!isSkipped) {
          isCorrect = String(selected).trim().toUpperCase() === String(q.correct_option_id || '').trim().toUpperCase();
        }
      }

      if (isSkipped) {
        calculatedSkipped++;
      } else if (isCorrect) {
        calculatedCorrect++;
        calculatedScore += Number(q.marks || 1);
      } else {
        calculatedWrong++;
        if (negativeMarks > 0) calculatedScore -= negativeMarks;
      }
    }

    const calculatedMaxScore = questionRows.reduce((acc, q) => acc + Number(q.marks || 1), 0);
    const computedScore = Math.max(0, Math.round(calculatedScore * 100) / 100);
    const computedPercentage = calculatedMaxScore > 0 ? Math.round((computedScore / calculatedMaxScore) * 100) : 0;
    const passingCutoff = (quiz.passing_percentage !== null && quiz.passing_percentage !== undefined) ? Number(quiz.passing_percentage) : 60;
    const computedPassed = passingCutoff <= 0 ? true : computedPercentage >= passingCutoff;

    const fullQuestions = await loadQuizQuestions(quiz.id, { stripAnswers: false });

    return res.json({
      success: true,
      isGuestDemoResult: true,
      result: {
        id: `demo_${Date.now()}`,
        quizId: quiz.id,
        quizTitle: quiz.title,
        candidateName: String(b.candidateName || 'Guest Aspirant').trim().slice(0, 80),
        topic: quiz.topic || 'Library and Information Science',
        score: computedScore,
        maxScore: calculatedMaxScore,
        percentage: computedPercentage,
        passed: computedPassed,
        timeSpentSeconds: Math.max(0, parseInt(b.timeSpentSeconds, 10) || 0),
        attemptedAt: new Date().toISOString(),
        userAnswers,
        correctAnswers: calculatedCorrect,
        wrongAnswers: calculatedWrong,
        skippedQuestions: calculatedSkipped,
      },
      questions: fullQuestions,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Dispatch Result Announcement Emails to candidates who attempted the exam
app.post('/api/quizzes/:id/dispatch-results-email', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const [[quiz]] = await pool.query('SELECT * FROM quizzes WHERE id = ?', [id]);
    if (!quiz) {
      return res.status(404).json({ error: 'Quiz not found' });
    }

    const [results] = await pool.query(
      'SELECT DISTINCT candidate_email, candidate_name, score, max_score, percentage, passed, attempted_at FROM results WHERE quiz_id = ? AND candidate_email IS NOT NULL AND candidate_email != "" ORDER BY attempted_at DESC',
      [id]
    );

    if (results.length === 0) {
      return res.json({ success: true, count: 0, message: 'No candidate submissions with email found for this exam.' });
    }

    // Deduplicate by email (keeping latest attempt)
    const candidatesMap = new Map();
    for (const r of results) {
      const email = String(r.candidate_email).toLowerCase().trim();
      if (!candidatesMap.has(email)) {
        candidatesMap.set(email, r);
      }
    }

    const candidates = Array.from(candidatesMap.values());
    const appUrl = (process.env.APP_URL || process.env.FRONTEND_URL || 'https://evalnium.com').replace(/\/+$/, '');

    // Fire dispatches in background
    (async () => {
      let dispatchedCount = 0;
      for (const cand of candidates) {
        try {
          await sendTemplatedEmail({
            to: cand.candidate_email,
            templateId: 'exam_result',
            templateData: {
              candidate_name: cand.candidate_name || 'Candidate',
              quiz_title: quiz.title,
              score: cand.score,
              max_score: cand.max_score,
              percentage: cand.percentage,
              result_status: cand.passed ? 'PASSED' : 'NEEDS REVIEW'
            },
            fallbackSubject: `Your Scorecard: ${quiz.title} (${cand.percentage}%)`,
            fallbackPreheader: `Score: ${cand.score}/${cand.max_score} (${cand.percentage}%) · Review answers & Mistake Notebook`,
            fallbackHeading: `Scorecard Released: ${quiz.title}`,
            fallbackBody: `Hello ${cand.candidate_name || 'Candidate'},\n\nYour scorecard for **${quiz.title}** is now ready on Evalnium. Review your question-by-question answer key, explanations, and Mistake Notebook.`,
            fallbackCtaText: 'Review Answers & Scorecard',
            fallbackCtaUrl: `${appUrl}/dashboard`
          });
          dispatchedCount++;
          // 1200ms cooldown between emails to respect SMTP throughput
          await new Promise(resolve => setTimeout(resolve, 1200));
        } catch (mailErr) {
          console.error(`Failed to dispatch result email to ${cand.candidate_email}:`, mailErr.message);
        }
      }
      console.log(`[RESULT EMAILS] Successfully delivered ${dispatchedCount} result notifications for "${quiz.title}".`);
    })();

    res.json({ success: true, count: candidates.length, message: `Dispatched result announcement emails to ${candidates.length} candidate(s).` });
  } catch (err) {
    console.error('Failed to dispatch result emails:', err);
    res.status(500).json({ error: err.message || 'Server error' });
  }
});

app.delete('/api/quizzes/:id', authenticateAdmin, async (req, res) => {
  try {
    const [[deletedMeta]] = await pool.query(
      `SELECT title, (SELECT COUNT(*) FROM questions WHERE quiz_id = quizzes.id) AS q_count FROM quizzes WHERE id = ? LIMIT 1`,
      [req.params.id]
    );
    await pool.query('DELETE FROM quizzes WHERE id = ?', [req.params.id]);
    invalidateSeoQuizzesCache();
    invalidateQuestionBankCache();

    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `🗑️ Quiz Deleted: "${deletedMeta?.title || req.params.id}"`,
      detailsText: `Quiz ID: ${req.params.id} (${deletedMeta?.q_count || 0} questions) permanently removed. Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Live Sessions Tracking ---
app.post('/api/sessions/heartbeat', (req, res) => {
  const {
    quizId,
    quizTitle,
    candidateName,
    candidateEmail,
    timeRemaining,
    timeLimitMinutes,
    isUntimed,
    topic,
    percentageComplete,
    userAnswers,
    questionsCount,
    tabSwitchCount
  } = req.body;
  if (!quizId || !candidateName) return res.status(400).json({ error: 'Missing required fields' });

  const isAdmin = isAdminAuthenticatedRequest(req);
  const authenticatedCandidate = getAuthenticatedCandidate(req);
  if (!isAdmin && !authenticatedCandidate) {
    return res.status(401).json({ error: 'Authentication required for exam session.' });
  }

  const verifiedEmail = authenticatedCandidate?.email || candidateEmail;
  const verifiedName = authenticatedCandidate?.name || candidateName;
  const sessionKey = `${quizId}_${verifiedEmail || verifiedName}`;
  const isNewSession = !activeSessions.has(sessionKey);
  const now = Date.now();

  const prevSession = activeSessions.get(sessionKey);
  const startedAt = prevSession ? prevSession.startedAt : now;
  const limitMinutes = Number(timeLimitMinutes ?? (prevSession ? prevSession.timeLimitMinutes : 0));

  activeSessions.set(sessionKey, {
    quizId,
    quizTitle: quizTitle || (prevSession ? prevSession.quizTitle : 'CBT Exam'),
    candidateName: verifiedName,
    candidateEmail: verifiedEmail || null,
    timeRemaining: Number(timeRemaining ?? 0),
    timeLimitMinutes: limitMinutes,
    isUntimed: Boolean(isUntimed),
    topic: topic || (prevSession ? prevSession.topic : ''),
    percentageComplete: Number(percentageComplete || 0),
    userAnswers: (userAnswers && typeof userAnswers === 'object') ? userAnswers : (prevSession?.userAnswers || {}),
    questionsCount: Number(questionsCount || (prevSession ? prevSession.questionsCount : 0)),
    tabSwitchCount: Math.max(Number(tabSwitchCount || 0), Number(prevSession?.tabSwitchCount || 0)),
    startedAt,
    lastSeen: now
  });

  if (isNewSession) {
    recordAuditLog({
      eventType: 'exam_start',
      severity: 'info',
      actorName: verifiedName,
      actorEmail: verifiedEmail || null,
      actorRole: 'student',
      actionTitle: `📝 Exam Started: ${verifiedName} initiated "${quizTitle || 'CBT Exam'}"`,
      detailsText: `Candidate launched exam session. Initial time remaining: ${timeRemaining || 'standard'}.`,
      ipAddress: req.ip || '127.0.0.1'
    });
  }

  res.json({ success: true });
});

// Candidate active exam session status & recovery endpoint
app.get('/api/sessions/active-exam/:quizId', (req, res) => {
  const { quizId } = req.params;
  const isAdmin = isAdminAuthenticatedRequest(req);
  const authenticatedCandidate = getAuthenticatedCandidate(req);
  if (!isAdmin && !authenticatedCandidate) {
    return res.json({ active: false });
  }
  const email = authenticatedCandidate?.email || req.query.email;
  const name = authenticatedCandidate?.name || req.query.name;

  const sessionKey = `${quizId}_${email || name}`;
  const session = activeSessions.get(sessionKey);
  if (!session) {
    return res.json({ active: false });
  }

  if (!session.isUntimed && session.timeLimitMinutes > 0) {
    const elapsedSeconds = Math.floor((Date.now() - session.startedAt) / 1000);
    const totalLimitSeconds = session.timeLimitMinutes * 60;
    if (elapsedSeconds >= totalLimitSeconds + 60) {
      return res.json({ active: false, expired: true });
    }
  }

  res.json({
    active: true,
    quizId: session.quizId,
    quizTitle: session.quizTitle,
    startTime: session.startedAt,
    timeRemaining: session.timeRemaining,
    timeLimitMinutes: session.timeLimitMinutes,
    isUntimed: session.isUntimed,
    userAnswers: session.userAnswers,
    tabSwitchCount: Number(session.tabSwitchCount || 0)
  });
});

app.post('/api/sessions/end', (req, res) => {
  const { quizId, candidateName, candidateEmail } = req.body || {};
  if (!quizId) return res.json({ success: true });
  const isAdmin = isAdminAuthenticatedRequest(req);
  const authenticatedCandidate = getAuthenticatedCandidate(req);
  if (!isAdmin && !authenticatedCandidate) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const email = isAdmin ? (candidateEmail || authenticatedCandidate?.email) : authenticatedCandidate.email;
  const name = isAdmin ? (candidateName || authenticatedCandidate?.name) : authenticatedCandidate.name;
  if (email) activeSessions.delete(`${quizId}_${email}`);
  if (name) activeSessions.delete(`${quizId}_${name}`);
  res.json({ success: true });
});

app.get('/api/sessions/live', authenticateAdmin, (req, res) => {
  const now = Date.now();
  // Filter out stale sessions where last ping was more than 60 seconds ago
  const sessions = Array.from(activeSessions.values()).filter(s => (now - s.lastSeen) <= 60 * 1000);
  res.json(sessions);
});

// --- Global Page Visits & Online User Heartbeats ---
app.post('/api/site/visit', async (req, res) => {
  try {
    let ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    if (ip.substr(0, 7) === "::ffff:") {
      ip = ip.substr(7);
    }
    const today = new Date().toISOString().slice(0, 10);

    await pool.query(
      `INSERT IGNORE INTO site_visits (ip_address, visited_date) VALUES (?, ?)`,
      [ip, today]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function parseUserAgent(uaString) {
  if (!uaString) return { browser: 'Chrome', os: 'Windows', deviceType: 'Desktop' };

  let browser = 'Chrome';
  if (uaString.includes('Firefox')) browser = 'Firefox';
  else if (uaString.includes('Edg/')) browser = 'Microsoft Edge';
  else if (uaString.includes('Safari') && !uaString.includes('Chrome')) browser = 'Safari';
  else if (uaString.includes('OPR') || uaString.includes('Opera')) browser = 'Opera';

  let os = 'Windows';
  let deviceType = 'Desktop';
  if (uaString.includes('Windows')) os = 'Windows';
  else if (uaString.includes('Android')) { os = 'Android'; deviceType = 'Mobile'; }
  else if (uaString.includes('iPhone') || uaString.includes('iPad')) { os = 'iOS'; deviceType = uaString.includes('iPad') ? 'Tablet' : 'Mobile'; }
  else if (uaString.includes('Macintosh') || uaString.includes('Mac OS')) os = 'macOS';
  else if (uaString.includes('Linux')) os = 'Linux';

  return { browser, os, deviceType };
}

app.post('/api/site/heartbeat', async (req, res) => {
  try {
    const { clientId, name, email, role, isRegistered, currentPage, clientCountry } = req.body;
    if (!clientId) return res.status(400).json({ error: 'clientId required' });

    // Never trust a client-supplied role: only a verified admin session may skip visitor tracking
    const isVerifiedAdmin = isAdminAuthenticatedRequest(req);
    const isPureAdminBrowser =
      (role === 'admin' && isVerifiedAdmin) ||
      (req.signedCookies?.evalnium_admin_session === 'true' && !req.signedCookies?.evalnium_session);

    const nowMs = Date.now();

    // Never track an active Administrator session as an online candidate/visitor
    if (isPureAdminBrowser) {
      activeVisitors.delete(clientId);
      const [[{ total }]] = await pool.query('SELECT COUNT(*) as total FROM site_visits');
      const liveCandidateCount = Array.from(activeVisitors.values()).filter(
        v => v.role !== 'admin' && (nowMs - v.lastSeen < 45000)
      ).length;
      return res.json({
        success: true,
        totalVisitors: total,
        activeVisitorsCount: liveCandidateCount
      });
    }

    const authenticatedCandidate = getAuthenticatedCandidate(req);
    const isAdminReq = isAdminAuthenticatedRequest(req);
    const verifiedEmail = authenticatedCandidate?.email || (isAdminReq ? (email || null) : null);
    const verifiedRegistered = Boolean(authenticatedCandidate) || (isAdminReq ? Boolean(isRegistered) : false);
    const verifiedName = authenticatedCandidate ? (name || 'Candidate') : (isAdminReq ? (name || 'Administrator') : 'Guest Candidate');
    const sessionExpired = Boolean(!authenticatedCandidate && !isAdminReq && (isRegistered || req.sessionRevoked));

    let rawIp = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    if (rawIp.substr(0, 7) === "::ffff:") {
      rawIp = rawIp.substr(7);
    }
    if (rawIp === '::1') rawIp = '127.0.0.1';

    const userAgentStr = req.headers['user-agent'] || '';
    const { browser, os, deviceType } = parseUserAgent(userAgentStr);
    const country = clientCountry || (rawIp.startsWith('10.') || rawIp.startsWith('192.168.') || rawIp.startsWith('127.') ? 'Local Network (India)' : 'India');
    const nowIso = new Date().toISOString();

    const nextPage = String(currentPage || 'Exam Portal').slice(0, 120);
    const prevVisitor = activeVisitors.get(clientId);

    activeVisitors.set(clientId, {
      name: verifiedName,
      email: verifiedEmail,
      role: role === 'admin' && isAdminReq ? 'admin' : (authenticatedCandidate ? 'candidate' : 'guest'),
      isRegistered: verifiedRegistered,
      ip: rawIp,
      country: country,
      browser: browser,
      os: os,
      deviceType: deviceType,
      currentPage: nextPage,
      lastSeen: nowMs
    });

    // Log visitor/user page navigation ONLY when page actually changes (zero heartbeat spam)
    if (!prevVisitor || prevVisitor.currentPage !== nextPage) {
      recordAuditLog({
        eventType: 'page_visit',
        severity: 'info',
        actorName: verifiedName,
        actorEmail: verifiedEmail,
        actorRole: authenticatedCandidate ? 'student' : 'visitor',
        actionTitle: `👁️ Page Visited: ${nextPage}`,
        detailsText: `From: ${prevVisitor?.currentPage || 'Direct Entry'} -> ${nextPage} | Device: ${deviceType} (${os} / ${browser}) | Country: ${country}`,
        ipAddress: rawIp,
        metadata: {
          clientId,
          fromPage: prevVisitor?.currentPage || null,
          toPage: nextPage,
          deviceType,
          os,
          browser,
          country,
          isRegistered: verifiedRegistered
        }
      });
    }

    // Save or Update in visitor_logs table in MySQL
    await pool.query(
      `INSERT INTO visitor_logs (
        session_id, ip_address, country, candidate_name, candidate_email, is_registered,
        browser, os, device_type, current_page, first_seen, last_seen, visit_count, duration_seconds
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)
      ON DUPLICATE KEY UPDATE
        ip_address = VALUES(ip_address),
        country = VALUES(country),
        candidate_name = IF(VALUES(candidate_name) NOT IN ('Guest Candidate', 'Anonymous Guest', ''), VALUES(candidate_name), visitor_logs.candidate_name),
        candidate_email = IF(VALUES(candidate_email) IS NOT NULL AND VALUES(candidate_email) != '', VALUES(candidate_email), visitor_logs.candidate_email),
        is_registered = IF(VALUES(is_registered) = 1, 1, visitor_logs.is_registered),
        browser = VALUES(browser),
        os = VALUES(os),
        device_type = VALUES(device_type),
        current_page = VALUES(current_page),
        last_seen = VALUES(last_seen),
        visit_count = IFNULL(visitor_logs.visit_count, 0) + 1,
        duration_seconds = GREATEST(0, IFNULL(TIMESTAMPDIFF(SECOND, STR_TO_DATE(SUBSTRING(visitor_logs.first_seen, 1, 19), '%Y-%m-%dT%T'), STR_TO_DATE(SUBSTRING(VALUES(last_seen), 1, 19), '%Y-%m-%dT%T')), 0))`,
      [
        clientId, rawIp, country, verifiedName, verifiedEmail, verifiedRegistered ? 1 : 0,
        browser, os, deviceType, nextPage, nowIso, nowIso
      ]
    );

    const [[{ total }]] = await pool.query('SELECT COUNT(*) as total FROM site_visits');
    const liveCandidateCount = Array.from(activeVisitors.values()).filter(
      v => v.role !== 'admin' && (nowMs - v.lastSeen < 45000)
    ).length;
    res.json({
      success: true,
      totalVisitors: total,
      activeVisitorsCount: liveCandidateCount,
      sessionExpired
    });
  } catch (err) {
    console.warn('[site/heartbeat] failed:', err?.message || err);
    res.json({
      success: true,
      totalVisitors: 0,
      activeVisitorsCount: Array.from(activeVisitors.values()).filter(v => v.role !== 'admin').length
    });
  }
});

// Visitor Intelligence Logs & Real-Time Radar with Comprehensive Historical Analytics
const adminVisitorsCache = new Map();
const ADMIN_VISITORS_CACHE_TTL_MS = 15 * 1000;

app.get('/api/admin/visitors', async (req, res) => {
  try {
    const range = req.query.range || 'all';
    const trendRange = req.query.trend || req.query.trendDays || 'all';
    const cacheKey = `${String(range).slice(0, 32)}:${String(trendRange).slice(0, 32)}`;
    const cached = adminVisitorsCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts) < ADMIN_VISITORS_CACHE_TTL_MS) {
      const nowMs = Date.now();
      const activeList = Array.from(activeVisitors.entries())
        .filter(([_, v]) => v.role !== 'admin' && nowMs - v.lastSeen < 45000)
        .map(([id, v]) => ({ sessionId: id, ...v }));
      return res.json({ ...cached.payload, activeVisitors: activeList });
    }
    const now = new Date();

    // Start of today in local/UTC
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const yesterdayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toISOString();
    const yesterdayEnd = todayStart;
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();

    let whereClause = '';
    let whereParams = [];

    if (range === 'today') {
      whereClause = 'WHERE last_seen >= ?';
      whereParams = [todayStart];
    } else if (range === 'yesterday') {
      whereClause = 'WHERE last_seen >= ? AND last_seen < ?';
      whereParams = [yesterdayStart, yesterdayEnd];
    } else if (range === '7days') {
      whereClause = 'WHERE last_seen >= ?';
      whereParams = [sevenDaysAgo];
    } else if (range === '30days') {
      whereClause = 'WHERE last_seen >= ?';
      whereParams = [thirtyDaysAgo];
    }

    let logWhereClause = '';
    if (range === 'today') {
      logWhereClause = 'WHERE v.last_seen >= ?';
    } else if (range === 'yesterday') {
      logWhereClause = 'WHERE v.last_seen >= ? AND v.last_seen < ?';
    } else if (range === '7days') {
      logWhereClause = 'WHERE v.last_seen >= ?';
    } else if (range === '30days') {
      logWhereClause = 'WHERE v.last_seen >= ?';
    }

    // Daily traffic trend with customizable historical range (default: all time)
    let trendWhere = '';
    let trendParams = [];

    if (trendRange === '7') {
      trendWhere = 'WHERE last_seen >= ?';
      trendParams = [sevenDaysAgo];
    } else if (trendRange === '14') {
      trendWhere = 'WHERE last_seen >= ?';
      trendParams = [fourteenDaysAgo];
    } else if (trendRange === '30') {
      trendWhere = 'WHERE last_seen >= ?';
      trendParams = [thirtyDaysAgo];
    } else if (trendRange === '90') {
      const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
      trendWhere = 'WHERE last_seen >= ?';
      trendParams = [ninetyDaysAgo];
    }
    // If 'all', trendWhere is empty, returning all historical days from day 1

    // All independent analytics queries run in parallel (previously 5 sequential round-trips)
    const [
      [baseRows],
      [[summaryCounts]],
      [[filteredCounts]],
      [dailyTrend],
      [topPages],
      [topCountries],
    ] = await Promise.all([
      // Latest 500 sessions only (uses idx_visitor_last_seen). Per-IP / per-user visit totals are computed
      // afterwards for just these rows instead of GROUP BY over the whole table.
      pool.query(`
        SELECT v.*
        FROM visitor_logs v
        ${logWhereClause}
        ORDER BY v.last_seen DESC 
        LIMIT 500
      `, whereParams),
      pool.query(`
        SELECT 
          COUNT(*) as totalStoredSessions,
          SUM(IF(last_seen >= ?, 1, 0)) as todayCount,
          SUM(IF(last_seen >= ? AND last_seen < ?, 1, 0)) as yesterdayCount,
          SUM(IF(last_seen >= ?, 1, 0)) as last7DaysCount,
          SUM(IF(last_seen >= ?, 1, 0)) as last30DaysCount,
          SUM(IF(is_registered = 1, 1, 0)) as registeredTotal,
          SUM(IF(is_registered = 0, 1, 0)) as guestTotal,
          SUM(IF(device_type = 'Desktop', 1, 0)) as desktopTotal,
          SUM(IF(device_type IN ('Mobile', 'Tablet'), 1, 0)) as mobileTotal,
          AVG(LEAST(GREATEST(COALESCE(duration_seconds, 0), 0), 7200)) as avgDurationSeconds
        FROM visitor_logs
      `, [todayStart, yesterdayStart, yesterdayEnd, sevenDaysAgo, thirtyDaysAgo]),
      pool.query(`
        SELECT
          COUNT(*) as total,
          SUM(IF(is_registered = 1, 1, 0)) as registered,
          SUM(IF(is_registered = 0, 1, 0)) as guests,
          SUM(IF(device_type = 'Desktop', 1, 0)) as desktop,
          SUM(IF(device_type IN ('Mobile', 'Tablet'), 1, 0)) as mobile,
          AVG(LEAST(GREATEST(COALESCE(duration_seconds, 0), 0), 7200)) as avgDurationSeconds
        FROM visitor_logs
        ${whereClause}
      `, whereParams),
      pool.query(`
        SELECT 
          LEFT(last_seen, 10) as date,
          COUNT(*) as total,
          SUM(IF(is_registered = 1, 1, 0)) as registered,
          SUM(IF(is_registered = 0, 1, 0)) as guests
        FROM visitor_logs
        ${trendWhere}
        GROUP BY LEFT(last_seen, 10)
        ORDER BY date ASC
      `, trendParams),
      pool.query(`
        SELECT current_page as page, COUNT(*) as count 
        FROM visitor_logs 
        ${whereClause}
        GROUP BY current_page 
        ORDER BY count DESC 
        LIMIT 8
      `, whereParams),
      pool.query(`
        SELECT country, COUNT(*) as count 
        FROM visitor_logs 
        ${whereClause}
        GROUP BY country 
        ORDER BY count DESC 
        LIMIT 8
      `, whereParams),
    ]);

    const uniqueIps = [...new Set(baseRows.map((r) => r.ip_address).filter(Boolean))];
    const uniqueEmails = [...new Set(baseRows.map((r) => r.candidate_email).filter((e) => e && String(e).trim() !== ''))];
    const [ipCountRows, userCountRows] = await Promise.all([
      uniqueIps.length > 0
        ? pool.query('SELECT ip_address, COUNT(*) AS c FROM visitor_logs WHERE ip_address IN (?) GROUP BY ip_address', [uniqueIps]).then(([r]) => r)
        : Promise.resolve([]),
      uniqueEmails.length > 0
        ? pool.query('SELECT candidate_email, COUNT(*) AS c FROM visitor_logs WHERE candidate_email IN (?) GROUP BY candidate_email', [uniqueEmails]).then(([r]) => r)
        : Promise.resolve([]),
    ]);
    const ipCountMap = new Map(ipCountRows.map((r) => [r.ip_address, Number(r.c || 0)]));
    const userCountMap = new Map(userCountRows.map((r) => [String(r.candidate_email).toLowerCase(), Number(r.c || 0)]));
    const rows = baseRows.map((r) => ({
      ...r,
      ip_total_visits: ipCountMap.get(r.ip_address) || 1,
      user_total_visits: r.candidate_email ? (userCountMap.get(String(r.candidate_email).toLowerCase()) || 0) : 0,
    }));

    const nowMs = Date.now();
    const activeList = Array.from(activeVisitors.entries())
      .filter(([_, v]) => v.role !== 'admin' && nowMs - v.lastSeen < 45000)
      .map(([id, v]) => ({
        sessionId: id,
        ...v
      }));

    const payload = {
      activeVisitors: activeList,
      recentVisitorLogs: rows.map(r => ({
        id: r.id,
        sessionId: r.session_id,
        ipAddress: r.ip_address,
        country: r.country,
        candidateName: r.candidate_name,
        candidateEmail: r.candidate_email,
        isRegistered: Boolean(r.is_registered),
        browser: r.browser,
        os: r.os,
        deviceType: r.device_type,
        currentPage: r.current_page,
        firstSeen: r.first_seen,
        lastSeen: r.last_seen,
        visitCount: r.visit_count || 1,
        ipTotalVisits: r.ip_total_visits || 1,
        userTotalVisits: r.user_total_visits || (r.is_registered ? 1 : 0),
        durationSeconds: r.duration_seconds || 0
      })),
      summary: {
        totalStoredSessions: Number(summaryCounts?.totalStoredSessions || 0),
        todayCount: Number(summaryCounts?.todayCount || 0),
        yesterdayCount: Number(summaryCounts?.yesterdayCount || 0),
        last7DaysCount: Number(summaryCounts?.last7DaysCount || 0),
        last30DaysCount: Number(summaryCounts?.last30DaysCount || 0),
        registeredTotal: Number(summaryCounts?.registeredTotal || 0),
        guestTotal: Number(summaryCounts?.guestTotal || 0),
        desktopTotal: Number(summaryCounts?.desktopTotal || 0),
        mobileTotal: Number(summaryCounts?.mobileTotal || 0),
        avgDurationSeconds: Math.round(Number(summaryCounts?.avgDurationSeconds || 0))
      },
      filteredSummary: {
        total: Number(filteredCounts?.total || 0),
        registered: Number(filteredCounts?.registered || 0),
        guests: Number(filteredCounts?.guests || 0),
        desktop: Number(filteredCounts?.desktop || 0),
        mobile: Number(filteredCounts?.mobile || 0),
        avgDurationSeconds: Math.round(Number(filteredCounts?.avgDurationSeconds || 0))
      },
      dailyTrend,
      topPages,
      topCountries
    };
    // Bounded cache: evict expired entries and cap total keys
    for (const [k, v] of adminVisitorsCache.entries()) {
      if (Date.now() - v.ts > ADMIN_VISITORS_CACHE_TTL_MS) adminVisitorsCache.delete(k);
    }
    if (adminVisitorsCache.size >= 50) {
      const oldestKey = adminVisitorsCache.keys().next().value;
      if (oldestKey) adminVisitorsCache.delete(oldestKey);
    }
    adminVisitorsCache.set(cacheKey, { ts: Date.now(), payload });
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Purge Old Visitor Telemetry Logs
app.delete('/api/admin/visitors/purge', authenticateAdmin, async (req, res) => {
  try {
    const { days } = req.query;
    adminVisitorsCache.clear();
    if (days === 'all') {
      await pool.query('TRUNCATE TABLE visitor_logs');
      return res.json({ success: true, message: 'All visitor telemetry logs have been cleared successfully.' });
    }
    const daysNum = Math.max(0, parseInt(days || '30', 10) || 30);
    const cutoffDate = new Date(Date.now() - daysNum * 24 * 60 * 60 * 1000).toISOString();
    const [result] = await pool.query('DELETE FROM visitor_logs WHERE last_seen < ?', [cutoffDate]);
    res.json({ success: true, deletedCount: result.affectedRows, message: `Purged logs older than ${daysNum} days.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 1.5 PERMANENT ACTIVITY AUDIT LOGS & ARCHIVE API
// ==========================================
app.get('/api/admin/audit-logs', async (req, res) => {
  try {
    const page = parseInt(req.query.page || '1', 10);
    const limit = parseInt(req.query.limit || '25', 10);
    const offset = Math.max(0, (page - 1) * limit);

    const { eventType, severity, range, year, search } = req.query;

    const whereConditions = [];
    const queryParams = [];

    // Filter by Event Type
    if (eventType && eventType !== 'all') {
      if (eventType === 'auth_all') {
        whereConditions.push("event_type IN ('otp_sent', 'otp_send_failed', 'otp_verified', 'otp_verify_failed', 'otp_expired', 'otp_lockout', 'user_register', 'user_register_failed', 'user_login', 'user_login_failed', 'password_reset')");
      } else if (eventType === 'otp_issues') {
        whereConditions.push("event_type IN ('otp_send_failed', 'otp_expired', 'otp_lockout', 'otp_verify_failed', 'user_register_failed', 'user_login_failed')");
      } else if (eventType === 'user_register') {
        whereConditions.push("event_type IN ('user_register', 'user_register_failed')");
      } else if (eventType === 'user_login') {
        whereConditions.push("event_type IN ('user_login', 'user_login_failed')");
      } else {
        whereConditions.push('event_type = ?');
        queryParams.push(eventType);
      }
    }

    // Filter by Severity
    if (severity && severity !== 'all') {
      whereConditions.push('severity = ?');
      queryParams.push(severity);
    }

    // Filter by Calendar Year (e.g. 2026, 2025, 2024)
    if (year && year !== 'all') {
      // created_at is an ISO-8601 string, so a lexical range keeps idx_audit_created_at usable (YEAR() forced a full scan)
      const yearNum = parseInt(year, 10);
      if (Number.isFinite(yearNum)) {
        whereConditions.push('created_at >= ? AND created_at < ?');
        queryParams.push(`${yearNum}-01-01`, `${yearNum + 1}-01-01`);
      }
    }

    // Filter by Date Range Preset
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const yesterdayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toISOString();
    const yesterdayEnd = todayStart;
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    if (range === 'today') {
      whereConditions.push('created_at >= ?');
      queryParams.push(todayStart);
    } else if (range === 'yesterday') {
      whereConditions.push('created_at >= ? AND created_at < ?');
      queryParams.push(yesterdayStart, yesterdayEnd);
    } else if (range === '7days') {
      whereConditions.push('created_at >= ?');
      queryParams.push(sevenDaysAgo);
    } else if (range === '30days') {
      whereConditions.push('created_at >= ?');
      queryParams.push(thirtyDaysAgo);
    }

    // Keyword Search
    if (search && search.trim()) {
      const q = `%${search.trim().toLowerCase()}%`;
      whereConditions.push('(actor_name LIKE ? OR actor_email LIKE ? OR action_title LIKE ? OR details_text LIKE ? OR ip_address LIKE ?)');
      queryParams.push(q, q, q, q, q);
    }

    const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';

    // Total Count matching filters
    const [[{ totalCount }]] = await pool.query(
      `SELECT COUNT(*) as totalCount FROM activity_audit_logs ${whereClause}`,
      queryParams
    );

    // Fetch Paginated Logs (chronological newest first)
    const [rows] = await pool.query(
      `SELECT * FROM activity_audit_logs ${whereClause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      [...queryParams, limit, offset]
    );

    // Available Distinct Years in Vault
    const [yearRows] = await pool.query(`
      SELECT DISTINCT LEFT(created_at, 4) as yr 
      FROM activity_audit_logs 
      WHERE created_at IS NOT NULL 
      ORDER BY yr DESC
    `);
    const availableYears = yearRows.map(r => parseInt(r.yr, 10)).filter((y) => Number.isFinite(y) && y > 2000);

    // Global Summary Counts across all logs
    const [[summaryCounts]] = await pool.query(`
      SELECT 
        COUNT(*) as totalStored,
        SUM(IF(severity = 'info', 1, 0)) as infoCount,
        SUM(IF(severity = 'success', 1, 0)) as successCount,
        SUM(IF(severity = 'warning', 1, 0)) as warningCount,
        SUM(IF(severity = 'danger', 1, 0)) as dangerCount,
        SUM(IF(event_type = 'exam_submit', 1, 0)) as examSubmitCount,
        SUM(IF(event_type = 'exam_start', 1, 0)) as examStartCount,
        SUM(IF(event_type = 'proctoring_alert', 1, 0)) as proctoringCount,
        SUM(IF(event_type IN ('user_login', 'user_register', 'user_login_failed', 'user_register_failed', 'otp_sent', 'otp_send_failed', 'otp_verified', 'otp_verify_failed', 'otp_expired', 'otp_lockout', 'password_reset'), 1, 0)) as authCount
      FROM activity_audit_logs
    `);

    res.json({
      logs: rows.map(r => ({
        id: r.id,
        eventType: r.event_type,
        severity: r.severity,
        actorName: r.actor_name,
        actorEmail: r.actor_email,
        actorRole: r.actor_role,
        actionTitle: r.action_title,
        detailsText: r.details_text,
        ipAddress: r.ip_address,
        createdAt: r.created_at
      })),
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit) || 1
      },
      summary: {
        totalStored: summaryCounts?.totalStored || 0,
        infoCount: summaryCounts?.infoCount || 0,
        successCount: summaryCounts?.successCount || 0,
        warningCount: summaryCounts?.warningCount || 0,
        dangerCount: summaryCounts?.dangerCount || 0,
        examSubmitCount: summaryCounts?.examSubmitCount || 0,
        examStartCount: summaryCounts?.examStartCount || 0,
        proctoringCount: summaryCounts?.proctoringCount || 0,
        authCount: summaryCounts?.authCount || 0
      },
      availableYears
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Purge Old Activity Audit Logs
app.delete('/api/admin/audit-logs/purge', authenticateAdmin, async (req, res) => {
  try {
    const { days } = req.query;
    if (days === 'all') {
      await pool.query('TRUNCATE TABLE activity_audit_logs');
      return res.json({ success: true, message: 'All activity audit logs have been permanently cleared.' });
    }
    const daysNum = parseInt(days || '30', 10);
    const cutoffDate = new Date(Date.now() - daysNum * 24 * 60 * 60 * 1000).toISOString();
    const [result] = await pool.query('DELETE FROM activity_audit_logs WHERE created_at < ?', [cutoffDate]);
    res.json({ success: true, deletedCount: result.affectedRows, message: `Purged activity audit logs older than ${daysNum} days.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Deduplicate Activity Audit Logs on-demand (only exact same-timestamp duplicates)
app.post('/api/admin/audit-logs/deduplicate', authenticateAdmin, async (req, res) => {
  try {
    const [dedupRes] = await pool.query(`
      DELETE a1 FROM activity_audit_logs a1
      INNER JOIN activity_audit_logs a2 
      WHERE a1.id > a2.id 
        AND a1.event_type = a2.event_type 
        AND a1.actor_name = a2.actor_name 
        AND a1.action_title = a2.action_title
        AND a1.created_at = a2.created_at
    `);
    res.json({ success: true, removedCount: dedupRes.affectedRows, message: `Successfully removed ${dedupRes.affectedRows} duplicate audit log entries.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Results / Leaderboard (with Pagination support)
app.get('/api/results', async (req, res) => {
  try {
    const isAdmin = isAdminAuthenticatedRequest(req);
    const authenticatedCandidate = getAuthenticatedCandidate(req);

    if (!isAdmin && !authenticatedCandidate) {
      return res.status(401).json({ error: 'Authentication required to access candidate results.' });
    }

    const page = parseInt(req.query.page || '1', 10);
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit || '100', 10)));
    const offset = Math.max(0, (page - 1) * limit);

    const callerEmail = authenticatedCandidate?.email?.toLowerCase().trim() || '';
    const onlyMine = req.query.mine === '1' || req.query.mine === 'true';

    let whereClause = '';
    const queryParams = [];

    if (onlyMine) {
      // Caller's own attempts only (used for personal history / dashboard / attempt counting)
      if (!callerEmail) return res.json([]);
      whereClause = 'WHERE r.candidate_email = ?';
      queryParams.push(callerEmail);
    } else if (!isAdmin) {
      // Admin sees ALL submissions (including practice & untimed tests).
      // For non-admins, exclude unranked practice tests from public lists, but allow candidates to see their own attempts.
      if (callerEmail) {
        whereClause = `WHERE (q.quiz_type IS NULL OR q.quiz_type != 'unranked_practice' OR r.candidate_email = ?)`;
        queryParams.push(callerEmail);
      } else {
        whereClause = `WHERE (q.quiz_type IS NULL OR q.quiz_type != 'unranked_practice')`;
      }
    }

    // Only pull the heavy user_answers_json LONGTEXT for rows the caller is actually allowed to see
    let answersSelect = 'NULL AS user_answers_json';
    const answersParams = [];
    if (isAdmin || onlyMine) {
      answersSelect = 'r.user_answers_json';
    } else if (callerEmail) {
      answersSelect = 'IF(r.candidate_email = ?, r.user_answers_json, NULL) AS user_answers_json';
      answersParams.push(callerEmail);
    }

    const [rows] = await pool.query(
      `SELECT r.id, r.quiz_id, r.quiz_title, r.candidate_name, r.candidate_email, r.topic, r.score, r.max_score,
              r.percentage, r.passed, r.time_spent_seconds, r.correct_answers, r.wrong_answers, r.skipped_questions,
              r.attempted_at, ${answersSelect},
              COALESCE(q.title, r.quiz_title) AS current_quiz_title 
       FROM results r 
       LEFT JOIN quizzes q ON r.quiz_id = q.id 
       ${whereClause}
       ORDER BY r.percentage DESC, r.time_spent_seconds ASC LIMIT ? OFFSET ?`,
      [...answersParams, ...queryParams, limit, offset]
    );

    const results = rows.map(r => {
      const isRowOwner = Boolean(callerEmail && r.candidate_email && r.candidate_email.toLowerCase().trim() === callerEmail);
      return {
        id: r.id,
        quizId: r.quiz_id,
        quizTitle: r.current_quiz_title || r.quiz_title,
        candidateName: r.candidate_name,
        candidateEmail: (isAdmin || isRowOwner) ? r.candidate_email : (r.candidate_email ? r.candidate_email.replace(/(.{2})(.*)(?=@)/, '$1***') : null),
        topic: r.topic,
        score: r.score,
        maxScore: r.max_score,
        percentage: r.percentage,
        passed: Boolean(r.passed),
        timeSpentSeconds: r.time_spent_seconds,
        correctAnswers: r.correct_answers,
        wrongAnswers: r.wrong_answers,
        skippedQuestions: r.skipped_questions,
        totalQuestions: (r.correct_answers || 0) + (r.wrong_answers || 0) + (r.skipped_questions || 0),
        attemptedQuestions: (r.correct_answers || 0) + (r.wrong_answers || 0),
        userAnswers: (isAdmin || isRowOwner) ? safeJsonParse(r.user_answers_json, {}) : undefined,
        attemptedAt: r.attempted_at,
      };
    });

    res.json(results);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/results', async (req, res) => {
  let submissionLockKey = null;
  let submissionDbLockName = null;
  let submissionDbLockConn = null;
  try {
    const isAdmin = isAdminAuthenticatedRequest(req);
    const authenticatedCandidate = getAuthenticatedCandidate(req);

    if (!isAdmin && !authenticatedCandidate) {
      return res.status(401).json({ error: 'Authentication required to submit examination results.' });
    }

    const r = req.body || {};
    let effectiveCandidateName = r.candidateName || 'Candidate';
    let effectiveCandidateEmail = r.candidateEmail || null;

    // Bind candidate identity strictly to the signed session cookie + users table for non-admins
    if (!isAdmin && authenticatedCandidate) {
      const [userRows] = await pool.query('SELECT name, email FROM users WHERE uid = ? LIMIT 1', [authenticatedCandidate.uid]);
      if (userRows.length === 0) {
        return res.status(401).json({ error: 'Candidate session account no longer exists.' });
      }
      effectiveCandidateEmail = userRows[0].email;
      effectiveCandidateName = userRows[0].name || effectiveCandidateName;
    }

    const lockIdentity = String(effectiveCandidateEmail || authenticatedCandidate?.uid || r.id || '').toLowerCase().trim();
    if (!isAdmin && r.quizId && lockIdentity) {
      submissionLockKey = `${r.quizId}:${lockIdentity}`;
      if (activeResultSubmissions.has(submissionLockKey)) {
        return res.status(409).json({ error: 'Submission is already being processed. Please wait a moment.' });
      }
      activeResultSubmissions.add(submissionLockKey);
      submissionDbLockName = buildSubmissionLockName(r.quizId, lockIdentity);
      submissionDbLockConn = await acquireSubmissionDbLock(submissionDbLockName, 5);
      if (!submissionDbLockConn) {
        return res.status(409).json({ error: 'Submission is already being processed. Please wait a moment.' });
      }
    }

    let finalScore = Number(r.score || 0);
    let finalMaxScore = Number(r.maxScore || 0);
    let finalPercentage = Number(r.percentage || 0);
    let finalPassed = Boolean(r.passed);
    let finalCorrectAnswers = Number(r.correctAnswers || 0);
    let finalWrongAnswers = Number(r.wrongAnswers || 0);
    let finalSkippedQuestions = Number(r.skippedQuestions || 0);
    let isTampered = false;

    // --- AUTHORITATIVE SERVER-SIDE GRADING & ACCESS POLICY ENGINE ---
    if (!r.quizId) {
      return res.status(400).json({ error: 'Valid quizId is required to submit results.' });
    }

    const [quizRows] = await pool.query('SELECT * FROM quizzes WHERE id = ?', [r.quizId]);
    if (quizRows.length === 0) {
      if (!isAdmin) {
        return res.status(404).json({ error: 'Examination not found on server.' });
      }
    } else {
      const quiz = quizRows[0];

      if (!isAdmin) {
        // 1. Ensure exam is published (and past scheduled publish_at if configured)
        if (!quiz.is_published) {
          return res.status(403).json({ error: 'This examination is not currently published.' });
        }
        if (quiz.publish_at) {
          const pubMs = parseISTDateMs(quiz.publish_at);
          if (!isNaN(pubMs) && Date.now() < pubMs) {
            return res.status(403).json({ error: 'This examination is not published yet.' });
          }
        }

        // 2. Enforce invite-only email restriction
        let allowedList = null;
        try {
          allowedList = quiz.allowed_emails ? JSON.parse(quiz.allowed_emails) : null;
        } catch { }
        if (Array.isArray(allowedList) && allowedList.length > 0) {
          const emailLower = String(effectiveCandidateEmail || '').toLowerCase().trim();
          const isInvited = emailLower && allowedList.some((e) => String(e).toLowerCase().trim() === emailLower);
          if (!isInvited) {
            return res.status(403).json({ error: 'Your account is not authorized to submit this restricted exam.' });
          }
        }

        // 3. Enforce exam access passcode verification
        if (quiz.access_code) {
          const unlockedIds = getUnlockedQuizIds(req);
          if (!unlockedIds.includes(quiz.id)) {
            return res.status(403).json({ error: 'Protected exam passcode verification required before submission.' });
          }
        }

        // 4. Enforce scheduled window respecting contest_end_behavior
        const nowMs = Date.now();
        if (quiz.scheduled_start_datetime && nowMs < parseISTDateMs(quiz.scheduled_start_datetime)) {
          return res.status(403).json({ error: 'This scheduled examination has not started yet.' });
        }
        if (quiz.scheduled_end_datetime) {
          const endMs = parseISTDateMs(quiz.scheduled_end_datetime);
          const endBehavior = quiz.contest_end_behavior === 'strict_cutoff' ? 'strict_cutoff' : 'allow_full_duration';
          const durationAllowanceMs = endBehavior === 'allow_full_duration'
            ? Math.max(0, Number(quiz.time_limit_minutes || 0)) * 60 * 1000
            : 0;
          if (!isNaN(endMs) && nowMs > endMs + durationAllowanceMs + 5 * 60 * 1000) {
            return res.status(403).json({ error: 'The submission window for this scheduled examination has closed.' });
          }
        }

        // 5. Enforce live_contest single-attempt & max_attempts limits
        const effectiveLimit = quiz.quiz_type === 'live_contest'
          ? 1
          : (Number(quiz.max_attempts || 0) > 0 ? Number(quiz.max_attempts) : 0);

        if (effectiveLimit > 0 && effectiveCandidateEmail) {
          const [attemptRows] = await pool.query(
            'SELECT COUNT(*) AS cnt FROM results WHERE quiz_id = ? AND candidate_email = ?',
            [quiz.id, effectiveCandidateEmail]
          );
          const previousCount = Number(attemptRows[0]?.cnt || 0);
          if (previousCount >= effectiveLimit) {
            return res.status(403).json({
              error: quiz.quiz_type === 'live_contest'
                ? 'Live Contest exams allow strictly 1 attempt.'
                : `Maximum attempt limit (${effectiveLimit}) reached for this exam.`
            });
          }
        }
      }

      const [questionRows] = await pool.query('SELECT * FROM questions WHERE quiz_id = ?', [r.quizId]);

      if (questionRows.length === 0 && !isAdmin) {
        return res.status(400).json({ error: 'Cannot score an examination with no questions.' });
      }

      if (questionRows.length > 0) {
        let calculatedScore = 0;
        let calculatedCorrect = 0;
        let calculatedWrong = 0;
        let calculatedSkipped = 0;
        const negativeMarks = Number(quiz.negative_marks || 0);

        for (const q of questionRows) {
          const uAns = r.userAnswers ? r.userAnswers[q.id] : null;
          const isMSQ = q.question_type === 'multiple_select';
          let isCorrect = false;
          let isSkipped = false;

          if (isMSQ) {
            const rawSelected = Array.isArray(uAns?.selectedOptionIds) ? uAns.selectedOptionIds : [];
            const selectedSet = new Set(rawSelected.map(v => String(v).trim().toUpperCase()).filter(Boolean));
            let rawCorrect = [];
            try { rawCorrect = JSON.parse(q.correct_option_ids_json || '[]'); } catch { }
            if (rawCorrect.length === 0 && q.correct_option_id) rawCorrect = [q.correct_option_id];
            const correctSet = new Set(rawCorrect.map(v => String(v).trim().toUpperCase()).filter(Boolean));

            isSkipped = selectedSet.size === 0;
            if (!isSkipped && correctSet.size > 0) {
              isCorrect = selectedSet.size === correctSet.size && [...selectedSet].every(val => correctSet.has(val));
            }
          } else {
            const selected = uAns?.selectedOptionId || null;
            isSkipped = selected === null || selected === undefined || selected === '';
            if (!isSkipped) {
              isCorrect = String(selected).trim().toUpperCase() === String(q.correct_option_id).trim().toUpperCase();
            }
          }

          if (isSkipped) {
            calculatedSkipped++;
          } else if (isCorrect) {
            calculatedCorrect++;
            calculatedScore += Number(q.marks || 1);
          } else {
            calculatedWrong++;
            if (negativeMarks > 0) {
              calculatedScore -= negativeMarks;
            }
          }
        }

        const calculatedMaxScore = questionRows.reduce((acc, q) => acc + Number(q.marks || 1), 0);
        const computedScore = Math.max(0, Math.round(calculatedScore * 100) / 100);
        const computedPercentage = calculatedMaxScore > 0 ? Math.round((computedScore / calculatedMaxScore) * 100) : 0;
        const passingCutoff = (quiz.passing_percentage !== null && quiz.passing_percentage !== undefined) ? Number(quiz.passing_percentage) : 60;
        const computedPassed = passingCutoff <= 0 ? true : computedPercentage >= passingCutoff;

        // Detect client-side score forgery or tampering attempt.
        // During non-practice exams the server strips the answer key from /paper, so the browser
        // cannot grade and honestly submits 0 (flagged via clientScoreUnavailable). Only a client
        // that CLAIMS A HIGHER score than the server's grading is treated as a forgery attempt.
        const clientCouldGrade = r.clientScoreUnavailable !== true;
        const claimedHigherScore = (finalScore - computedScore) > 0.05 || (finalPercentage - computedPercentage) > 1;
        if (clientCouldGrade && claimedHigherScore) {
          isTampered = true;
          recordAuditLog({
            eventType: 'security_alert',
            severity: 'danger',
            actorName: effectiveCandidateName || 'Unknown Candidate',
            actorEmail: effectiveCandidateEmail || null,
            actorRole: 'student',
            actionTitle: `🚨 Client Score Tampering Detected: "${r.quizTitle}"`,
            detailsText: `Candidate submitted forged score: ${finalScore}/${finalMaxScore} (${finalPercentage}%). Authoritative server recalculation yielded: ${computedScore}/${calculatedMaxScore} (${computedPercentage}%). Tampered score was rejected and overridden with authoritative grade.`,
            ipAddress: req.ip || '127.0.0.1'
          });
        }

        // Enforce authoritative values
        finalScore = computedScore;
        finalMaxScore = calculatedMaxScore;
        finalPercentage = computedPercentage;
        finalPassed = computedPassed;
        finalCorrectAnswers = calculatedCorrect;
        finalWrongAnswers = calculatedWrong;
        finalSkippedQuestions = calculatedSkipped;
      }
    }

    // Prevent overwriting existing finalized result rows for non-admins
    let safeResultId = (typeof r.id === 'string' && r.id.trim())
      ? r.id.trim().slice(0, 120)
      : `res_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const [existingResult] = await pool.query('SELECT candidate_email FROM results WHERE id = ? LIMIT 1', [safeResultId]);
    if (existingResult.length > 0 && !isAdmin) {
      const existingEmail = String(existingResult[0].candidate_email || '').toLowerCase().trim();
      const callerEmail = String(effectiveCandidateEmail || '').toLowerCase().trim();
      if (!callerEmail || existingEmail !== callerEmail) {
        return res.status(403).json({ error: 'Cannot overwrite another candidate’s examination record.' });
      }
      return res.status(409).json({ error: 'This examination attempt has already been finalized.' });
    }

    const safeTimeSpent = Math.max(0, Math.round(Number(r.timeSpentSeconds) || 0));
    const safeAttemptedAt = (typeof r.attemptedAt === 'string' && r.attemptedAt.trim()) ? r.attemptedAt.trim() : new Date().toISOString();

    await pool.query(
      `INSERT INTO results (
        id, quiz_id, quiz_title, candidate_name, candidate_email, topic, score, max_score, percentage,
        passed, time_spent_seconds, correct_answers, wrong_answers, skipped_questions, user_answers_json, attempted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        score=?, percentage=?, passed=?, time_spent_seconds=?, correct_answers=?, wrong_answers=?, skipped_questions=?, user_answers_json=?`,
      [
        safeResultId, r.quizId, r.quizTitle, effectiveCandidateName, effectiveCandidateEmail ? String(effectiveCandidateEmail).toLowerCase().trim() : null, r.topic, finalScore, finalMaxScore, finalPercentage,
        finalPassed ? 1 : 0, safeTimeSpent, finalCorrectAnswers, finalWrongAnswers, finalSkippedQuestions, JSON.stringify(r.userAnswers || {}), safeAttemptedAt,
        finalScore, finalPercentage, finalPassed ? 1 : 0, safeTimeSpent, finalCorrectAnswers, finalWrongAnswers, finalSkippedQuestions, JSON.stringify(r.userAnswers || {})
      ]
    );

    recordAuditLog({
      eventType: 'exam_submit',
      severity: finalPassed ? 'success' : 'warning',
      actorName: effectiveCandidateName,
      actorEmail: effectiveCandidateEmail || null,
      actorRole: 'student',
      actionTitle: `🎯 Exam Completed: ${effectiveCandidateName} completed "${r.quizTitle}" (${finalPercentage}%)`,
      detailsText: `Result: ${finalScore}/${finalMaxScore} (${finalPercentage}%), Verdict: ${finalPassed ? 'PASSED ✓' : 'FAILED ✗'}, Time Spent: ${r.timeSpentSeconds}s, Correct: ${finalCorrectAnswers}, Wrong: ${finalWrongAnswers}, Skipped: ${finalSkippedQuestions}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    // Clean up active in-memory session tracking upon submission so retakes/future attempts always trigger a fresh "Exam Started" audit log
    if (r.quizId) {
      if (effectiveCandidateEmail) activeSessions.delete(`${r.quizId}_${effectiveCandidateEmail}`);
      if (effectiveCandidateName) activeSessions.delete(`${r.quizId}_${effectiveCandidateName}`);
    }

    // Also count completed mock exam towards candidate's Daily Study Streak when streakRule === 'qotd_or_exam'
    if (effectiveCandidateEmail) {
      getQotdSettings()
        .then((qSettings) => {
          if (qSettings.streakRule === 'qotd_or_exam') {
            return recordUserDailyStreakActivity(effectiveCandidateEmail, effectiveCandidateName, qSettings, { isQotd: false });
          }
        })
        .catch(() => {});

      // Non-blocking Auto Mistake Notebook collection (zero impact on submit latency)
      collectMistakesFromSubmission({
        quizId: r.quizId,
        quizTitle: r.quizTitle,
        candidateEmail: effectiveCandidateEmail,
        candidateName: effectiveCandidateName,
        userAnswers: r.userAnswers || {},
        ipAddress: req.ip || '127.0.0.1',
      }).catch(() => {});
    }

    res.json({
      success: true,
      authoritative: true,
      tamperDetected: isTampered,
      result: {
        score: finalScore,
        maxScore: finalMaxScore,
        percentage: finalPercentage,
        passed: finalPassed,
        correctAnswers: finalCorrectAnswers,
        wrongAnswers: finalWrongAnswers,
        skippedQuestions: finalSkippedQuestions
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    if (submissionDbLockConn) await releaseSubmissionDbLock(submissionDbLockConn, submissionDbLockName);
    if (submissionLockKey) activeResultSubmissions.delete(submissionLockKey);
  }
});

// 3. Admin Executive Stats Endpoint
app.get('/api/admin/stats', async (req, res) => {
  try {
    // Run all independent aggregate queries in parallel (previously 10 sequential round-trips)
    const [
      [[{ totalUsers }]],
      [[{ totalQuizzes }]],
      [[resultAgg]],
      [recentResults],
      [[{ totalVisitors }]],
      [topPerformers],
      [[weekAgg]],
    ] = await Promise.all([
      pool.query('SELECT COUNT(*) as totalUsers FROM users'),
      pool.query('SELECT COUNT(*) as totalQuizzes FROM quizzes'),
      pool.query('SELECT COUNT(*) AS totalAttempts, IFNULL(AVG(percentage), 0) AS avgScore, IFNULL(SUM(passed = 1), 0) AS passedAttempts FROM results'),
      pool.query('SELECT id, candidate_name, quiz_title, score, max_score, percentage, passed, attempted_at FROM results ORDER BY attempted_at DESC LIMIT 10'),
      pool.query('SELECT COUNT(*) as totalVisitors FROM site_visits'),
      pool.query(`
        SELECT candidate_name as candidateName, candidate_email as candidateEmail, COUNT(*) as attemptsCount, AVG(percentage) as avgScore 
        FROM results 
        GROUP BY candidate_name, candidate_email 
        ORDER BY avgScore DESC, attemptsCount DESC 
        LIMIT 5
      `),
      pool.query(`
        SELECT
          IFNULL(SUM(attempted_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)), 0) AS attemptsThisWeek,
          IFNULL(SUM(attempted_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 14 DAY) AND attempted_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)), 0) AS attemptsLastWeek
        FROM results
        WHERE attempted_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 14 DAY)
      `),
    ]);
    const totalAttempts = Number(resultAgg?.totalAttempts || 0);
    const avgScore = Number(resultAgg?.avgScore || 0);
    const passedAttempts = Number(resultAgg?.passedAttempts || 0);
    const attemptsThisWeek = Number(weekAgg?.attemptsThisWeek || 0);
    const attemptsLastWeek = Number(weekAgg?.attemptsLastWeek || 0);

    // 1. Visitor Counts
    const nowMs = Date.now();
    const activeVisitorsCount = Array.from(activeVisitors.values()).filter(
      v => v.role !== 'admin' && (nowMs - v.lastSeen < 45000)
    ).length;
    const activeExamsCount = Array.from(activeSessions.values()).filter(s => (nowMs - s.lastSeen) <= 3 * 60 * 1000).length;


    // 4. Live Activity Feed (Persistent MySQL Audit Logs + Active Exam Sessions + Recent Submissions)
    const liveSessionsList = Array.from(activeSessions.values()).map(s => ({
      id: `live_${s.quizId}_${s.candidateEmail || s.candidateName}`,
      type: 'live',
      message: `⚡ ${s.candidateName} is taking "${s.quizTitle || 'Exam'}" (${s.percentageComplete}% complete)`,
      timestamp: new Date(s.lastSeen).toISOString()
    }));

    const completedList = recentResults.map(r => ({
      id: `comp_${r.id}`,
      type: 'completed',
      message: `🎯 ${r.candidate_name} completed "${r.quiz_title}" with ${r.percentage}% (${r.passed ? 'Passed ✓' : 'Failed ✗'})`,
      timestamp: r.attempted_at
    }));

    let persistedEvents = [];
    try {
      const [auditRows] = await pool.query(
        `SELECT id, event_type, action_title, created_at 
         FROM activity_audit_logs 
         WHERE event_type != 'exam_submit'
         ORDER BY created_at DESC, id DESC 
         LIMIT 15`
      );
      persistedEvents = auditRows.map(row => ({
        id: `audit_${row.id}`,
        type: row.event_type || 'event',
        message: row.action_title,
        timestamp: row.created_at
      }));
    } catch { }

    // Deduplicate any overlapping messages by unique signature
    const seenSignatures = new Set();
    const rawFeed = [...liveSessionsList, ...persistedEvents, ...globalActivityLog, ...completedList];
    const liveActivityFeed = rawFeed
      .filter(item => {
        const signature = `${item.type}_${item.message}_${String(item.timestamp || '').slice(0, 16)}`;
        if (seenSignatures.has(signature)) return false;
        seenSignatures.add(signature);
        return true;
      })
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 15);



    res.json({
      totalUsers,
      totalQuizzes,
      totalAttempts,
      avgScore: Math.round(avgScore * 10) / 10,
      passRate: totalAttempts > 0 ? Math.round((passedAttempts / totalAttempts) * 100) : 0,
      totalVisitors,
      activeVisitorsCount,
      activeExamsCount,
      topPerformers: topPerformers.map(t => ({
        ...t,
        avgScore: Math.round(t.avgScore * 10) / 10
      })),
      attemptsThisWeek,
      attemptsLastWeek,
      liveActivityFeed,
      recentResults: recentResults.map(r => ({
        id: r.id,
        quizTitle: r.quiz_title,
        candidateName: r.candidate_name,
        score: r.score,
        maxScore: r.max_score,
        percentage: r.percentage,
        passed: Boolean(r.passed),
        attemptedAt: r.attempted_at,
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Announcements & Bulletins
app.get('/api/announcements', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM announcements ORDER BY created_at DESC');
    res.json(rows.map(a => ({
      id: a.id,
      title: a.title,
      message: a.message,
      category: a.category || 'bulletin',
      showTimer: a.show_timer === 1 || a.show_timer === true,
      showDate: a.show_date === null || a.show_date === undefined ? true : (a.show_date === 1 || a.show_date === true),
      showTime: a.show_time === null || a.show_time === undefined ? true : (a.show_time === 1 || a.show_time === true),
      scheduledDateTime: a.scheduled_datetime,
      targetQuizId: a.target_quiz_id,
      isActive: Boolean(a.is_active),
      createdAt: a.created_at,
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/announcements', authenticateAdmin, async (req, res) => {
  try {
    const a = req.body;
    await pool.query(
      `INSERT INTO announcements (id, title, message, category, show_timer, show_date, show_time, scheduled_datetime, target_quiz_id, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         title = VALUES(title),
         message = VALUES(message),
         category = VALUES(category),
         show_timer = VALUES(show_timer),
         show_date = VALUES(show_date),
         show_time = VALUES(show_time),
         scheduled_datetime = VALUES(scheduled_datetime),
         target_quiz_id = VALUES(target_quiz_id),
         is_active = VALUES(is_active)`,
      [
        a.id,
        a.title,
        a.message,
        a.category || 'bulletin',
        a.showTimer ? 1 : 0,
        a.showDate === false ? 0 : 1,
        a.showTime === false ? 0 : 1,
        a.scheduledDateTime || new Date().toISOString(),
        a.targetQuizId || null,
        a.isActive === false ? 0 : 1,
        a.createdAt || new Date().toISOString()
      ]
    );
    publicBannersCache.clear();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/announcements/:id/toggle', authenticateAdmin, async (req, res) => {
  try {
    const { isActive } = req.body;
    const [[annRow]] = await pool.query('SELECT title FROM announcements WHERE id = ? LIMIT 1', [req.params.id]);
    await pool.query('UPDATE announcements SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, req.params.id]);
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `${isActive ? '📢 Announcement Activated' : '🔇 Announcement Paused'}: "${annRow?.title || req.params.id}"`,
      detailsText: `Announcement ID: ${req.params.id} | Active: ${Boolean(isActive)} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });
    res.json({ success: true, isActive: Boolean(isActive) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/announcements/:id', authenticateAdmin, async (req, res) => {
  try {
    const [[annRow]] = await pool.query('SELECT title FROM announcements WHERE id = ? LIMIT 1', [req.params.id]);
    await pool.query('DELETE FROM announcements WHERE id = ?', [req.params.id]);
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `🗑️ Announcement Deleted: "${annRow?.title || req.params.id}"`,
      detailsText: `Announcement ID: ${req.params.id} permanently removed. Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Bookmarks (per-user Revision Hub) ---
app.delete('/api/results/:id', authenticateAdmin, async (req, res) => {
  try {
    const [[resRow]] = await pool.query('SELECT candidate_name, candidate_email, quiz_title, percentage FROM results WHERE id = ? LIMIT 1', [req.params.id]);
    await pool.query('DELETE FROM results WHERE id = ?', [req.params.id]);
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `🗑️ Exam Attempt Deleted: ${resRow?.candidate_name || req.params.id} (${resRow?.quiz_title || 'Exam'})`,
      detailsText: `Result ID: ${req.params.id} | Candidate: ${resRow?.candidate_name || 'Unknown'} (${resRow?.candidate_email || 'no email'}) | Score: ${resRow?.percentage ?? '?'}% | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Bulk delete: All attempts by a specific candidate
app.delete('/api/results/candidate/:email', authenticateAdmin, async (req, res) => {
  try {
    const rawEmail = decodeURIComponent(req.params.email || '').trim();
    if (!rawEmail) {
      return res.status(400).json({ error: 'Valid candidate email or identifier required' });
    }
    const [result] = await pool.query(
      'DELETE FROM results WHERE candidate_email = ? OR (candidate_email IS NULL AND candidate_name = ?)',
      [rawEmail.toLowerCase(), rawEmail]
    );

    recordAuditLog({
      eventType: 'exam_admin',
      severity: 'warning',
      actorName: req.adminUser?.name || 'Administrator',
      actorRole: 'admin',
      actionTitle: `🗑️ Bulk Delete: Candidate Attempts (${rawEmail})`,
      detailsText: `Admin permanently deleted ${result.affectedRows || 0} exam attempts for candidate "${rawEmail}".`,
      ipAddress: req.ip || '127.0.0.1'
    });

    res.json({ success: true, count: result.affectedRows || 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Bulk delete: All candidate attempts under a specific exam
app.delete('/api/results/quiz/:quizId', authenticateAdmin, async (req, res) => {
  try {
    const quizId = String(req.params.quizId || '').trim();
    if (!quizId) {
      return res.status(400).json({ error: 'Quiz ID required' });
    }
    const [[quizMeta]] = await pool.query('SELECT title FROM quizzes WHERE id = ? LIMIT 1', [quizId]);
    const [result] = await pool.query('DELETE FROM results WHERE quiz_id = ?', [quizId]);

    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: req.adminUser?.name || 'Administrator',
      actorRole: 'admin',
      actionTitle: `🗑️ Bulk Delete: Exam Submissions ("${quizMeta?.title || quizId}")`,
      detailsText: `Admin permanently deleted all ${result.affectedRows || 0} candidate attempts for exam "${quizMeta?.title || quizId}" (ID: ${quizId}). Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: { quizId, quizTitle: quizMeta?.title || null, deletedCount: result.affectedRows || 0 }
    });

    res.json({ success: true, count: result.affectedRows || 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Rate Limiter: Maximum 60 bookmark operations per minute per IP (CWE-770)
const bookmarksLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 60,
  message: 'Excessive bookmark operations. Throttled to prevent service degradation.'
});

// Helper function to resolve and authenticate caller UID for bookmarks
function resolveAuthenticatedUid(req) {
  const isAdmin = isAdminAuthenticatedRequest(req);
  const authenticatedCandidate = getAuthenticatedCandidate(req);

  return { isAdmin, authenticatedCandidate };
}

app.get('/api/bookmarks', async (req, res) => {
  const { isAdmin, authenticatedCandidate } = resolveAuthenticatedUid(req);
  const targetUid = req.query.uid;

  if (!isAdmin && !authenticatedCandidate) {
    return res.status(401).json({ error: 'Access Denied: Authentication required to access bookmarks.' });
  }

  // Admin global inspect mode: fetch all saved questions across candidates
  if (isAdmin && (!targetUid || req.query.all === 'true')) {
    try {
      const [rows] = await pool.query(
        `SELECT b.id, b.uid, u.name AS candidate_name, u.email AS candidate_email,
                b.quiz_id, b.quiz_title, b.question_id, b.question_json, b.bookmarked_at
         FROM bookmarks b
         LEFT JOIN users u ON b.uid = u.uid
         ORDER BY b.bookmarked_at DESC LIMIT 500`
      );
      return res.json(rows.map(r => {
        let parsed = null;
        try {
          parsed = JSON.parse(r.question_json);
        } catch {
          parsed = null;
        }
        return {
          id: r.question_id,
          uid: r.uid,
          candidateName: r.candidate_name || 'Registered Candidate',
          candidateEmail: r.candidate_email || null,
          quizId: r.quiz_id || parsed?.quizId || 'exam_quiz',
          quizTitle: r.quiz_title || parsed?.quizTitle || 'Practice Assessment',
          question: parsed?.question || parsed,
          bookmarkedAt: r.bookmarked_at,
        };
      }));
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // Non-admins can strictly only fetch their own bookmarks (CWE-639 IDOR Defense)
  const effectiveUid = isAdmin ? (targetUid || authenticatedCandidate?.uid) : authenticatedCandidate.uid;
  if (!effectiveUid) {
    return res.status(400).json({ error: 'Valid user identifier required.' });
  }

  try {
    const [rows] = await pool.query(
      'SELECT quiz_id, quiz_title, question_id, question_json, bookmarked_at FROM bookmarks WHERE uid = ? ORDER BY bookmarked_at DESC',
      [effectiveUid]
    );
    res.json(rows.map(r => {
      let parsed = null;
      try {
        parsed = JSON.parse(r.question_json);
      } catch {
        parsed = null;
      }
      return {
        id: r.question_id,
        quizId: r.quiz_id || parsed?.quizId || 'exam_quiz',
        quizTitle: r.quiz_title || parsed?.quizTitle || 'Practice Assessment',
        question: parsed?.question || parsed,
        bookmarkedAt: r.bookmarked_at,
      };
    }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/bookmarks', bookmarksLimiter, async (req, res) => {
  const { isAdmin, authenticatedCandidate } = resolveAuthenticatedUid(req);
  const { uid, questionId, quizId, quizTitle, question } = req.body;

  if (!isAdmin && !authenticatedCandidate) {
    return res.status(401).json({ error: 'Access Denied: Authentication required to save bookmarks.' });
  }

  if (!questionId || !question) {
    return res.status(400).json({ error: 'questionId and question payload required' });
  }

  // Enforce caller ownership (CWE-639)
  const effectiveUid = isAdmin ? (uid || authenticatedCandidate?.uid) : authenticatedCandidate.uid;
  if (!effectiveUid) {
    return res.status(400).json({ error: 'Valid user identifier required.' });
  }

  // Input validation
  const safeQuestionId = String(questionId).slice(0, 100);
  const safeQuizId = quizId ? String(quizId).slice(0, 100) : null;
  const safeQuizTitle = quizTitle ? String(quizTitle).slice(0, 255) : null;

  let safeQuestionJson;
  try {
    const enrichedPayload = {
      id: safeQuestionId,
      quizId: safeQuizId,
      quizTitle: safeQuizTitle,
      question: question,
      bookmarkedAt: new Date().toISOString()
    };
    safeQuestionJson = JSON.stringify(enrichedPayload);
    if (safeQuestionJson.length > 50000) {
      return res.status(400).json({ error: 'Question data payload too large.' });
    }
  } catch (e) {
    return res.status(400).json({ error: 'Invalid question payload.' });
  }

  try {
    const id = `bm_${effectiveUid}_${safeQuizId || 'quiz'}_${safeQuestionId}`.slice(0, 150);
    const nowIso = new Date().toISOString();
    await pool.query(
      `INSERT INTO bookmarks (id, uid, question_id, quiz_id, quiz_title, question_json, bookmarked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE 
         quiz_id = VALUES(quiz_id),
         quiz_title = VALUES(quiz_title),
         question_json = VALUES(question_json), 
         bookmarked_at = VALUES(bookmarked_at)`,
      [id, effectiveUid, safeQuestionId, safeQuizId, safeQuizTitle, safeQuestionJson, nowIso]
    );

    // Audit Logging: Detailed Bookmark Record (Paper + Question ID + Question Text preview + Device)
    const rawQText = String(question?.questionText || question?.questionEnglish || question?.questionHindi || '').replace(/\s+/g, ' ').trim();
    const qPreview = rawQText ? `"${rawQText.slice(0, 160)}${rawQText.length > 160 ? '...' : ''}"` : 'Question payload saved';
    const qTopic = question?.topic ? ` | Topic: ${String(question.topic).slice(0, 80)}` : '';
    recordAuditLog({
      eventType: 'bookmark_add',
      severity: 'info',
      actorName: authenticatedCandidate?.name || (isAdmin ? 'Admin' : 'Candidate'),
      actorEmail: authenticatedCandidate?.email || null,
      actorRole: isAdmin ? 'admin' : 'student',
      actionTitle: `🔖 Bookmarked Q.${safeQuestionId} in "${safeQuizTitle || safeQuizId || 'Practice Exam'}"`,
      detailsText: `Paper: "${safeQuizTitle || safeQuizId || 'Unknown'}" | Q.${safeQuestionId}${qTopic} | Text: ${qPreview} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/bookmarks/:questionId', bookmarksLimiter, async (req, res) => {
  const { isAdmin, authenticatedCandidate } = resolveAuthenticatedUid(req);
  const { uid } = req.query;

  if (!isAdmin && !authenticatedCandidate) {
    return res.status(401).json({ error: 'Access Denied: Authentication required to delete bookmarks.' });
  }

  // Enforce caller ownership (CWE-639)
  const effectiveUid = isAdmin ? (uid || authenticatedCandidate?.uid) : authenticatedCandidate.uid;
  if (!effectiveUid) {
    return res.status(400).json({ error: 'Valid user identifier required.' });
  }

  const safeQuestionId = String(req.params.questionId).slice(0, 100);
  const safeQuizId = req.query.quizId ? String(req.query.quizId).slice(0, 100) : null;

  try {
    const [[existingBm]] = safeQuizId
      ? await pool.query('SELECT quiz_title, question_json FROM bookmarks WHERE uid = ? AND quiz_id = ? AND question_id = ? LIMIT 1', [effectiveUid, safeQuizId, safeQuestionId])
      : await pool.query('SELECT quiz_title, question_json FROM bookmarks WHERE uid = ? AND question_id = ? LIMIT 1', [effectiveUid, safeQuestionId]);

    let qSnippet = '';
    try {
      const parsed = existingBm?.question_json ? JSON.parse(existingBm.question_json) : null;
      const rawText = parsed?.text || parsed?.questionText || parsed?.questionEnglish || '';
      qSnippet = rawText ? String(rawText).replace(/\s+/g, ' ').trim().slice(0, 100) : '';
    } catch { }

    if (safeQuizId) {
      await pool.query('DELETE FROM bookmarks WHERE uid = ? AND quiz_id = ? AND question_id = ?', [effectiveUid, safeQuizId, safeQuestionId]);
    } else {
      await pool.query('DELETE FROM bookmarks WHERE uid = ? AND question_id = ?', [effectiveUid, safeQuestionId]);
    }

    // Audit Logging: Student Removed Question from Revision Bank
    recordAuditLog({
      eventType: 'bookmark_remove',
      severity: 'info',
      actorName: authenticatedCandidate?.name || (isAdmin ? 'Admin' : 'Candidate'),
      actorEmail: authenticatedCandidate?.email || null,
      actorRole: isAdmin ? 'admin' : 'student',
      actionTitle: `🗑️ Question Removed from Revision Bank: Q.${safeQuestionId}`,
      detailsText: `Quiz: "${existingBm?.quiz_title || safeQuizId || 'Unknown'}" | Question: "${qSnippet || safeQuestionId}" | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 1. PROMOTIONAL BANNERS & SPOTLIGHT API
// ==========================================
let publicBannersCache = new Map();
const bannerImageCache = new Map(); // id -> { contentType, buffer, version }

function toBannerPublicImageUrl(id, rawImageUrl) {
  if (typeof rawImageUrl === 'string' && rawImageUrl.startsWith('data:image/')) {
    const version = crypto.createHash('sha1').update(rawImageUrl).digest('hex').slice(0, 10);
    const mimeMatch = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.exec(rawImageUrl);
    const rawExt = mimeMatch ? mimeMatch[1].toLowerCase() : 'png';
    const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
    // File extension (.png/.webp/.jpg) lets Cloudflare CDN auto-cache banner images at the edge
    return `/api/banners/${id}/image.${ext}?v=${version}`;
  }
  return rawImageUrl;
}

app.get(['/api/banners/:id/image', '/api/banners/:id/image.:ext'], async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).end();
    }

    let cached = bannerImageCache.get(id);
    if (!cached) {
      const [[row]] = await pool.query('SELECT image_url FROM banners WHERE id = ? LIMIT 1', [id]);
      if (!row || !row.image_url) {
        return res.status(404).end();
      }
      const raw = String(row.image_url).trim();
      const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/i.exec(raw);
      if (!match) {
        if (raw.startsWith('https://') || raw.startsWith('http://') || (raw.startsWith('/') && !raw.startsWith('//'))) {
          return res.redirect(302, raw);
        }
        return res.status(404).end();
      }
      const contentType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
      const buffer = Buffer.from(match[2], 'base64');
      const version = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 10);
      if (bannerImageCache.size >= 50) {
        const oldestKey = bannerImageCache.keys().next().value;
        if (oldestKey !== undefined) bannerImageCache.delete(oldestKey);
      }
      cached = { contentType, buffer, version };
      bannerImageCache.set(id, cached);
    }

    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Content-Length', cached.buffer.length);
    res.setHeader('ETag', `"banner-${id}-${cached.version}"`);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    if (req.headers['if-none-match'] === `"banner-${id}-${cached.version}"`) {
      return res.status(304).end();
    }
    return res.send(cached.buffer);
  } catch (err) {
    console.error('[GET /api/banners/:id/image] error:', err.message);
    return res.status(500).end();
  }
});

// Catalog Discovery & Spotlight Display Settings (stored in MySQL system_settings)
const DEFAULT_CATALOG_DISPLAY_SETTINGS = {
  showLiveContestsStrip: true,
  liveContestsHeading: 'Live & Upcoming Contests',
  upcomingHoursWindow: 48,
  showRecentQuizzesStrip: true,
  recentQuizzesHeading: 'Recently Added Tests',
  recentDaysWindow: 7,
  recentMaxItems: 6,
  showFolderNewBadge: true,
  folderNewHours: 72,
  showFolderLiveBadge: true,
  folderOrder: ['Live Contest', 'Daily Quiz', 'PYQ Archive', 'Full Mock Test', 'Topic & Practice Tests'],
};

let catalogDisplaySettingsCache = null; // { at, data }
function normalizeCatalogDisplaySettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const clamp = (val, fallback, min, max) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  const cleanText = (val, fallback, maxLen = 64) => {
    const s = typeof val === 'string' ? val.trim() : '';
    return s ? s.slice(0, maxLen) : fallback;
  };
  return {
    showLiveContestsStrip: typeof src.showLiveContestsStrip === 'boolean' ? src.showLiveContestsStrip : DEFAULT_CATALOG_DISPLAY_SETTINGS.showLiveContestsStrip,
    liveContestsHeading: cleanText(src.liveContestsHeading, DEFAULT_CATALOG_DISPLAY_SETTINGS.liveContestsHeading),
    upcomingHoursWindow: clamp(src.upcomingHoursWindow, DEFAULT_CATALOG_DISPLAY_SETTINGS.upcomingHoursWindow, 1, 720),
    showRecentQuizzesStrip: typeof src.showRecentQuizzesStrip === 'boolean' ? src.showRecentQuizzesStrip : DEFAULT_CATALOG_DISPLAY_SETTINGS.showRecentQuizzesStrip,
    recentQuizzesHeading: cleanText(src.recentQuizzesHeading, DEFAULT_CATALOG_DISPLAY_SETTINGS.recentQuizzesHeading),
    recentDaysWindow: clamp(src.recentDaysWindow, DEFAULT_CATALOG_DISPLAY_SETTINGS.recentDaysWindow, 1, 90),
    recentMaxItems: clamp(src.recentMaxItems, DEFAULT_CATALOG_DISPLAY_SETTINGS.recentMaxItems, 2, 12),
    showFolderNewBadge: typeof src.showFolderNewBadge === 'boolean' ? src.showFolderNewBadge : DEFAULT_CATALOG_DISPLAY_SETTINGS.showFolderNewBadge,
    folderNewHours: clamp(src.folderNewHours, DEFAULT_CATALOG_DISPLAY_SETTINGS.folderNewHours, 1, 720),
    showFolderLiveBadge: typeof src.showFolderLiveBadge === 'boolean' ? src.showFolderLiveBadge : DEFAULT_CATALOG_DISPLAY_SETTINGS.showFolderLiveBadge,
    folderOrder: Array.isArray(src.folderOrder)
      ? Array.from(new Set(src.folderOrder.map((x) => String(x || "").trim()).filter(Boolean)))
      : DEFAULT_CATALOG_DISPLAY_SETTINGS.folderOrder,
  };
}

async function getCatalogDisplaySettings() {
  if (catalogDisplaySettingsCache && Date.now() - catalogDisplaySettingsCache.at < 60 * 1000) {
    return catalogDisplaySettingsCache.data;
  }
  try {
    const [rows] = await pool.query(
      "SELECT setting_value FROM system_settings WHERE setting_key = 'catalog_display_settings' LIMIT 1"
    );
    const parsed = rows[0]?.setting_value ? JSON.parse(rows[0].setting_value) : {};
    const normalized = normalizeCatalogDisplaySettings(parsed);
    catalogDisplaySettingsCache = { at: Date.now(), data: normalized };
    return normalized;
  } catch {
    return { ...DEFAULT_CATALOG_DISPLAY_SETTINGS };
  }
}

app.get('/api/catalog-display-settings', async (req, res) => {
  try {
    const data = await getCatalogDisplaySettings();
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/catalog-display-settings', authenticateAdmin, async (req, res) => {
  try {
    const normalized = normalizeCatalogDisplaySettings(req.body);
    await pool.query(
      "INSERT INTO system_settings (setting_key, setting_value) VALUES ('catalog_display_settings', ?) ON DUPLICATE KEY UPDATE setting_value = ?",
      [JSON.stringify(normalized), JSON.stringify(normalized)]
    );
    catalogDisplaySettingsCache = { at: Date.now(), data: normalized };
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: 'Updated Home Catalog Discovery & Spotlight Settings',
      detailsText: `Live Strip: ${normalized.showLiveContestsStrip ? `ON (${normalized.upcomingHoursWindow}h)` : 'OFF'} | Recent Strip: ${normalized.showRecentQuizzesStrip ? `ON (${normalized.recentDaysWindow}d, max ${normalized.recentMaxItems})` : 'OFF'} | Folder Badges: NEW=${normalized.showFolderNewBadge ? `${normalized.folderNewHours}h` : 'OFF'}, LIVE=${normalized.showFolderLiveBadge ? 'ON' : 'OFF'}`,
      ipAddress: req.ip || '127.0.0.1'
    });
    return res.json({ success: true, settings: normalized });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// QUESTION OF THE DAY (MULTI-QUESTION DAILY CAPSULE) & DAILY STUDY STREAK APIs
// ============================================================================
const DEFAULT_QOTD_SETTINGS = {
  enabled: true,
  heading: 'Question of the Day',
  placement: 'top',
  questionsPerDay: 1,
  autoFillFromBank: true,
  allowGuests: true,
  showCommunityStats: true,
  showArchive: true,
  showShareButton: true,
  enableStreakShield: true,
  streakRule: 'qotd_or_exam',
};

let qotdSettingsCache = null; // { at, data }
function normalizeQotdSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const clamp = (v, fb, min, max) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb;
  };
  const cleanStr = (v, fb, maxLen = 64) => {
    const s = typeof v === 'string' ? v.trim() : '';
    return s ? s.slice(0, maxLen) : fb;
  };
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_QOTD_SETTINGS.enabled,
    heading: cleanStr(src.heading, DEFAULT_QOTD_SETTINGS.heading),
    placement: src.placement === 'above_folders' ? 'above_folders' : 'top',
    questionsPerDay: clamp(src.questionsPerDay, DEFAULT_QOTD_SETTINGS.questionsPerDay, 1, 10),
    autoFillFromBank: typeof src.autoFillFromBank === 'boolean' ? src.autoFillFromBank : DEFAULT_QOTD_SETTINGS.autoFillFromBank,
    allowGuests: typeof src.allowGuests === 'boolean' ? src.allowGuests : DEFAULT_QOTD_SETTINGS.allowGuests,
    showCommunityStats: typeof src.showCommunityStats === 'boolean' ? src.showCommunityStats : DEFAULT_QOTD_SETTINGS.showCommunityStats,
    showArchive: typeof src.showArchive === 'boolean' ? src.showArchive : DEFAULT_QOTD_SETTINGS.showArchive,
    showShareButton: typeof src.showShareButton === 'boolean' ? src.showShareButton : DEFAULT_QOTD_SETTINGS.showShareButton,
    enableStreakShield: typeof src.enableStreakShield === 'boolean' ? src.enableStreakShield : DEFAULT_QOTD_SETTINGS.enableStreakShield,
    streakRule: src.streakRule === 'qotd_only' ? 'qotd_only' : 'qotd_or_exam',
  };
}

async function getQotdSettings() {
  if (qotdSettingsCache && Date.now() - qotdSettingsCache.at < 60 * 1000) {
    return qotdSettingsCache.data;
  }
  try {
    const [rows] = await pool.query(
      "SELECT setting_value FROM system_settings WHERE setting_key = 'qotd_settings' LIMIT 1"
    );
    const parsed = rows[0]?.setting_value ? JSON.parse(rows[0].setting_value) : {};
    const normalized = normalizeQotdSettings(parsed);
    qotdSettingsCache = { at: Date.now(), data: normalized };
    return normalized;
  } catch {
    return { ...DEFAULT_QOTD_SETTINGS };
  }
}

function getISTDateString(offsetDays = 0) {
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000 + offsetDays * 86400 * 1000);
  return istNow.toISOString().slice(0, 10);
}

function getISTWeekKey(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function daysBetweenDates(d1, d2) {
  if (!d1 || !d2) return 999;
  const a = Date.parse(`${d1}T00:00:00Z`);
  const b = Date.parse(`${d2}T00:00:00Z`);
  if (isNaN(a) || isNaN(b)) return 999;
  return Math.round((b - a) / 86400000);
}

async function recordUserDailyStreakActivity(email, name, settings, { isQotd = true, isCorrect = false } = {}) {
  const normEmail = String(email || '').toLowerCase().trim();
  if (!normEmail) return null;
  const todayStr = getISTDateString(0);
  const currentWeek = getISTWeekKey(todayStr);

  const [[existing]] = await pool.query('SELECT * FROM user_streaks WHERE user_email = ? LIMIT 1', [normEmail]);
  let currentStreak = Number(existing?.current_streak || 0);
  let longestStreak = Number(existing?.longest_streak || 0);
  let lastActiveDate = existing?.last_active_date || null;
  let totalSolved = Number(existing?.total_qotd_solved || 0) + (isQotd ? 1 : 0);
  let totalCorrect = Number(existing?.total_qotd_correct || 0) + (isQotd && isCorrect ? 1 : 0);
  let shieldUsedWeek = existing?.shield_used_week || null;

  if (lastActiveDate !== todayStr) {
    const gap = daysBetweenDates(lastActiveDate, todayStr);
    if (gap === 1) {
      currentStreak = Math.max(1, currentStreak + 1);
    } else if (gap === 2 && settings.enableStreakShield && shieldUsedWeek !== currentWeek && currentStreak > 0) {
      // Weekly Streak Shield saves a single missed day
      currentStreak = currentStreak + 1;
      shieldUsedWeek = currentWeek;
    } else {
      currentStreak = 1;
    }
    if (currentStreak > longestStreak) longestStreak = currentStreak;
    lastActiveDate = todayStr;
  }

  const nowIso = new Date().toISOString();
  await pool.query(
    `INSERT INTO user_streaks (user_email, user_name, current_streak, longest_streak, last_active_date, total_qotd_solved, total_qotd_correct, shield_used_week, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       user_name = VALUES(user_name),
       current_streak = VALUES(current_streak),
       longest_streak = VALUES(longest_streak),
       last_active_date = VALUES(last_active_date),
       total_qotd_solved = VALUES(total_qotd_solved),
       total_qotd_correct = VALUES(total_qotd_correct),
       shield_used_week = VALUES(shield_used_week),
       updated_at = VALUES(updated_at)`,
    [normEmail, name || existing?.user_name || 'Candidate', currentStreak, longestStreak, lastActiveDate, totalSolved, totalCorrect, shieldUsedWeek, nowIso]
  );

  const [[todayCntRow]] = await pool.query(
    'SELECT COUNT(*) AS cnt FROM qotd_responses WHERE scheduled_date = ? AND user_email = ?',
    [todayStr, normEmail]
  );

  return {
    currentStreak,
    longestStreak,
    lastActiveDate,
    totalQotdSolved: totalSolved,
    totalQotdCorrect: totalCorrect,
    shieldAvailable: Boolean(settings.enableStreakShield && shieldUsedWeek !== currentWeek),
    solvedTodayCount: Number(todayCntRow?.cnt || 0),
  };
}

async function getUserStreakSummary(email, settings) {
  const normEmail = String(email || '').toLowerCase().trim();
  if (!normEmail) return null;
  const todayStr = getISTDateString(0);
  const currentWeek = getISTWeekKey(todayStr);

  const [[[row]], [[todayCntRow]]] = await Promise.all([
    pool.query('SELECT * FROM user_streaks WHERE user_email = ? LIMIT 1', [normEmail]),
    pool.query('SELECT COUNT(*) AS cnt FROM qotd_responses WHERE scheduled_date = ? AND user_email = ?', [todayStr, normEmail]),
  ]);

  if (!row) {
    return {
      currentStreak: 0,
      longestStreak: 0,
      lastActiveDate: null,
      totalQotdSolved: 0,
      totalQotdCorrect: 0,
      shieldAvailable: Boolean(settings.enableStreakShield),
      solvedTodayCount: Number(todayCntRow?.cnt || 0),
    };
  }

  const gap = daysBetweenDates(row.last_active_date, todayStr);
  const canShield = Boolean(settings.enableStreakShield && row.shield_used_week !== currentWeek);
  const effectiveStreak =
    gap <= 1 ? Number(row.current_streak || 0) : (gap === 2 && canShield ? Number(row.current_streak || 0) : 0);

  return {
    currentStreak: effectiveStreak,
    longestStreak: Number(row.longest_streak || 0),
    lastActiveDate: row.last_active_date || null,
    totalQotdSolved: Number(row.total_qotd_solved || 0),
    totalQotdCorrect: Number(row.total_qotd_correct || 0),
    shieldAvailable: canShield,
    solvedTodayCount: Number(todayCntRow?.cnt || 0),
  };
}

const qotdResolveLocks = new Map();

function dedupeQotdRows(rows) {
  const seenSource = new Set();
  const seenText = new Set();
  const unique = [];
  for (const r of rows) {
    const srcKey = r.source_question_id ? String(r.source_question_id).trim() : '';
    const txtKey = String(r.question_english || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 220);
    if ((srcKey && seenSource.has(srcKey)) || (txtKey && seenText.has(txtKey))) {
      continue;
    }
    if (srcKey) seenSource.add(srcKey);
    if (txtKey) seenText.add(txtKey);
    unique.push(r);
  }
  return unique;
}

async function resolveQotdItemsForDate(dateStr, settings, allowAutoFill = true) {
  if (!allowAutoFill) {
    return _resolveQotdItemsForDateImpl(dateStr, settings, false);
  }
  const lockKey = `${dateStr}:${Math.max(1, Math.min(10, Number(settings.questionsPerDay || 1)))}`;
  if (qotdResolveLocks.has(lockKey)) {
    return qotdResolveLocks.get(lockKey);
  }
  const promise = _resolveQotdItemsForDateImpl(dateStr, settings, true).finally(() => {
    qotdResolveLocks.delete(lockKey);
  });
  qotdResolveLocks.set(lockKey, promise);
  return promise;
}

async function _resolveQotdItemsForDateImpl(dateStr, settings, allowAutoFill = true) {
  const [rawExistingRows] = await pool.query(
    'SELECT * FROM qotd_items WHERE scheduled_date = ? AND is_active = 1 ORDER BY display_order ASC, created_at ASC',
    [dateStr]
  );
  const existingRows = dedupeQotdRows(rawExistingRows);

  const targetCount = Math.max(1, Math.min(10, Number(settings.questionsPerDay || 1)));
  if (existingRows.length >= targetCount || !settings.autoFillFromBank || !allowAutoFill) {
    return existingRows.slice(0, targetCount);
  }

  // Auto-fill remaining slots from published single-choice MCQ bank (avoiding repeats from last 90 days)
  const needed = targetCount - existingRows.length;
  const cutoffDate = getISTDateString(-90);
  const [recentUsedRows] = await pool.query(
    'SELECT source_question_id, question_english FROM qotd_items WHERE scheduled_date >= ? AND is_active = 1',
    [cutoffDate]
  );
  const usedIds = new Set(recentUsedRows.map((r) => String(r.source_question_id || '')).filter(Boolean));
  const usedTexts = new Set(
    recentUsedRows
      .map((r) => String(r.question_english || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 220))
      .filter(Boolean)
  );

  const [candidateQs] = await pool.query(
    `SELECT q.id, q.topic, q.question_text, q.question_english, q.question_hindi, q.correct_option_id, q.explanation, q.explanation_english, q.explanation_hindi
     FROM questions q
     INNER JOIN quizzes qz ON qz.id = q.quiz_id
     WHERE qz.is_published = 1
       AND (q.question_type IS NULL OR q.question_type = 'mcq')
       AND q.correct_option_id IS NOT NULL AND q.correct_option_id != ''
       AND (q.passage IS NULL OR q.passage = '')
     ORDER BY CRC32(CONCAT(?, ':', q.id)) ASC
     LIMIT 80`,
    [dateStr]
  );

  const picked = [];
  for (const cand of candidateQs) {
    if (picked.length >= needed) break;
    const candIdStr = String(cand.id);
    const candTextNorm = String(cand.question_english || cand.question_text || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 220);
    if (usedIds.has(candIdStr) || (candTextNorm && usedTexts.has(candTextNorm))) continue;

    const [optRows] = await pool.query(
      'SELECT option_letter, option_text FROM options WHERE question_id = ? ORDER BY option_letter ASC',
      [cand.id]
    );
    if (optRows.length < 2) continue;
    const options = optRows.map((o) => ({ id: String(o.option_letter || '').trim(), text: String(o.option_text || '').trim() })).filter((o) => o.id && o.text);
    if (options.length < 2) continue;

    // Deterministic primary key per (date, source_question_id) prevents race-condition duplicates at DB level
    const deterministicHash = crypto.createHash('md5').update(candIdStr).digest('hex').slice(0, 12);
    const newId = `qotd_auto_${dateStr.replace(/-/g, '')}_${deterministicHash}`;
    const nowIso = new Date().toISOString();
    const displayOrder = existingRows.length + picked.length + 1;
    const rowObj = {
      id: newId,
      scheduled_date: dateStr,
      display_order: displayOrder,
      source_question_id: cand.id,
      topic: cand.topic || 'Library & Information Science',
      question_english: cand.question_english || cand.question_text || '',
      question_hindi: cand.question_hindi || null,
      options_json: JSON.stringify(options),
      correct_option_id: String(cand.correct_option_id).trim(),
      explanation_english: cand.explanation_english || cand.explanation || null,
      explanation_hindi: cand.explanation_hindi || null,
      is_active: 1,
      is_auto_picked: 1,
      created_at: nowIso,
      updated_at: nowIso,
    };
    try {
      const [insRes] = await pool.query(
        `INSERT IGNORE INTO qotd_items (id, scheduled_date, display_order, source_question_id, topic, question_english, question_hindi, options_json, correct_option_id, explanation_english, explanation_hindi, is_active, is_auto_picked, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
        [
          rowObj.id, rowObj.scheduled_date, rowObj.display_order, rowObj.source_question_id, rowObj.topic,
          rowObj.question_english, rowObj.question_hindi, rowObj.options_json, rowObj.correct_option_id,
          rowObj.explanation_english, rowObj.explanation_hindi, rowObj.created_at, rowObj.updated_at,
        ]
      );
      if (insRes.affectedRows > 0) {
        picked.push(rowObj);
        usedIds.add(candIdStr);
        if (candTextNorm) usedTexts.add(candTextNorm);
      }
    } catch { }
  }

  return dedupeQotdRows([...existingRows, ...picked]).slice(0, targetCount);
}

async function getQotdStatsMap(qotdIds) {
  const map = new Map();
  if (!Array.isArray(qotdIds) || qotdIds.length === 0) return map;
  const [rows] = await pool.query(
    `SELECT qotd_id, selected_option_id, COUNT(*) AS cnt, SUM(is_correct) AS correct_cnt
     FROM qotd_responses
     WHERE qotd_id IN (?)
     GROUP BY qotd_id, selected_option_id`,
    [qotdIds]
  );
  for (const r of rows) {
    const id = String(r.qotd_id);
    if (!map.has(id)) {
      map.set(id, { totalResponses: 0, correctCount: 0, accuracyPct: 0, optionCounts: {} });
    }
    const entry = map.get(id);
    const cnt = Number(r.cnt || 0);
    entry.totalResponses += cnt;
    entry.correctCount += Number(r.correct_cnt || 0);
    entry.optionCounts[String(r.selected_option_id)] = cnt;
  }
  for (const entry of map.values()) {
    entry.accuracyPct = entry.totalResponses > 0 ? Math.round((entry.correctCount / entry.totalResponses) * 100) : 0;
  }
  return map;
}

app.get('/api/qotd/today', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    const settings = await getQotdSettings();
    const todayDate = getISTDateString(0);
    const requestedDate = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : todayDate;

    // Only allow viewing today or past 7 days (never future scheduled QOTDs for non-admins!)
    const isAdmin = isAdminAuthenticatedRequest(req);
    const gapFromToday = daysBetweenDates(requestedDate, todayDate);
    const selectedDate = (!isAdmin && (gapFromToday < 0 || gapFromToday > 7)) ? todayDate : requestedDate;

    if (!settings.enabled && !isAdmin) {
      return res.json({ settings, todayDate, selectedDate, items: [], streak: null, archiveDates: [] });
    }

    const itemsRaw = await resolveQotdItemsForDate(selectedDate, settings, selectedDate === todayDate);
    const itemIds = itemsRaw.map((r) => r.id);
    const authenticatedCandidate = getAuthenticatedCandidate(req);
    const userEmail = authenticatedCandidate?.email ? String(authenticatedCandidate.email).toLowerCase().trim() : null;

    const [statsMap, userRespRows, streak, [archiveRows]] = await Promise.all([
      settings.showCommunityStats ? getQotdStatsMap(itemIds) : Promise.resolve(new Map()),
      userEmail && itemIds.length > 0
        ? pool.query('SELECT qotd_id, selected_option_id, is_correct, answered_at FROM qotd_responses WHERE qotd_id IN (?) AND user_email = ?', [itemIds, userEmail]).then(([r]) => r)
        : Promise.resolve([]),
      userEmail ? getUserStreakSummary(userEmail, settings) : Promise.resolve(null),
      settings.showArchive
        ? pool.query('SELECT DISTINCT scheduled_date FROM qotd_items WHERE is_active = 1 AND scheduled_date <= ? AND scheduled_date >= ? ORDER BY scheduled_date DESC', [todayDate, getISTDateString(-7)])
        : Promise.resolve([[]]),
    ]);

    const userRespMap = new Map(userRespRows.map((r) => [String(r.qotd_id), r]));
    const items = itemsRaw.map((r) => {
      let opts = [];
      try { opts = JSON.parse(r.options_json || '[]'); } catch { opts = []; }
      const uResp = userRespMap.get(String(r.id));
      const revealAnswer = Boolean(uResp);
      return {
        id: r.id,
        scheduledDate: r.scheduled_date,
        displayOrder: Number(r.display_order || 0),
        sourceQuestionId: r.source_question_id || null,
        topic: r.topic || 'Library & Information Science',
        questionEnglish: r.question_english,
        questionHindi: r.question_hindi || null,
        options: opts,
        correctOptionId: revealAnswer ? r.correct_option_id : undefined,
        explanationEnglish: revealAnswer ? (r.explanation_english || null) : undefined,
        explanationHindi: revealAnswer ? (r.explanation_hindi || null) : undefined,
        isAutoPicked: Boolean(r.is_auto_picked),
        userAnswer: uResp
          ? {
              selectedOptionId: uResp.selected_option_id,
              isCorrect: Boolean(uResp.is_correct),
              answeredAt: uResp.answered_at,
            }
          : null,
        stats: settings.showCommunityStats
          ? (statsMap.get(String(r.id)) || { totalResponses: 0, correctCount: 0, accuracyPct: 0, optionCounts: {} })
          : undefined,
      };
    });

    const archiveDates = archiveRows.map((r) => String(r.scheduled_date));
    if (!archiveDates.includes(todayDate) && items.length > 0) archiveDates.unshift(todayDate);

    return res.json({ settings, todayDate, selectedDate, items, streak, archiveDates });
  } catch (err) {
    console.error('[GET /api/qotd/today] error:', err.message);
    return res.status(500).json({ error: 'Failed to load daily questions.' });
  }
});

app.post('/api/qotd/answer', async (req, res) => {
  try {
    const settings = await getQotdSettings();
    const { qotdId, selectedOptionId } = req.body || {};
    if (!qotdId || !selectedOptionId) {
      return res.status(400).json({ error: 'Missing qotdId or selectedOptionId.' });
    }

    const authenticatedCandidate = getAuthenticatedCandidate(req);
    if (!authenticatedCandidate && !settings.allowGuests) {
      return res.status(401).json({ error: 'Please sign in to answer today’s question.' });
    }

    const [[item]] = await pool.query('SELECT * FROM qotd_items WHERE id = ? AND is_active = 1 LIMIT 1', [String(qotdId)]);
    if (!item) {
      return res.status(404).json({ error: 'Daily question not found.' });
    }

    const cleanSelected = String(selectedOptionId).trim().toUpperCase();
    const cleanCorrect = String(item.correct_option_id || '').trim().toUpperCase();
    const isCorrect = cleanSelected === cleanCorrect;
    const todayDate = getISTDateString(0);

    let streak = null;
    if (authenticatedCandidate?.email) {
      const normEmail = String(authenticatedCandidate.email).toLowerCase().trim();
      const nowIso = new Date().toISOString();
      const [ins] = await pool.query(
        `INSERT IGNORE INTO qotd_responses (qotd_id, scheduled_date, user_email, user_name, selected_option_id, is_correct, answered_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [item.id, item.scheduled_date, normEmail, authenticatedCandidate.name || 'Candidate', cleanSelected, isCorrect ? 1 : 0, nowIso]
      );
      // Only extend live daily streak when answering TODAY's question (keeps archive fair)
      if (ins.affectedRows > 0 && item.scheduled_date === todayDate) {
        streak = await recordUserDailyStreakActivity(normEmail, authenticatedCandidate.name, settings, {
          isQotd: true,
          isCorrect,
        });
      } else {
        streak = await getUserStreakSummary(normEmail, settings);
      }
    }

    const statsMap = settings.showCommunityStats ? await getQotdStatsMap([item.id]) : new Map();
    const stats = statsMap.get(String(item.id)) || { totalResponses: 0, correctCount: 0, accuracyPct: 0, optionCounts: {} };

    return res.json({
      success: true,
      qotdId: item.id,
      selectedOptionId: cleanSelected,
      isCorrect,
      correctOptionId: cleanCorrect,
      explanationEnglish: item.explanation_english || null,
      explanationHindi: item.explanation_hindi || null,
      stats: settings.showCommunityStats ? stats : undefined,
      streak,
    });
  } catch (err) {
    console.error('[POST /api/qotd/answer] error:', err.message);
    return res.status(500).json({ error: 'Failed to submit answer.' });
  }
});

// Admin QOTD Management Endpoints
app.get('/api/admin/qotd', authenticateAdmin, async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const settings = await getQotdSettings();
    const todayDate = getISTDateString(0);
    const [[itemsRaw], [topStreaks]] = await Promise.all([
      pool.query('SELECT * FROM qotd_items ORDER BY scheduled_date DESC, display_order ASC, created_at DESC LIMIT 250'),
      pool.query('SELECT user_email, user_name, current_streak, longest_streak, last_active_date, total_qotd_solved, total_qotd_correct FROM user_streaks ORDER BY current_streak DESC, longest_streak DESC LIMIT 20'),
    ]);

    const statsMap = await getQotdStatsMap(itemsRaw.map((r) => r.id));
    const items = itemsRaw.map((r) => {
      let opts = [];
      try { opts = JSON.parse(r.options_json || '[]'); } catch { opts = []; }
      return {
        id: r.id,
        scheduledDate: r.scheduled_date,
        displayOrder: Number(r.display_order || 0),
        sourceQuestionId: r.source_question_id || null,
        topic: r.topic || 'Library & Information Science',
        questionEnglish: r.question_english,
        questionHindi: r.question_hindi || null,
        options: opts,
        correctOptionId: r.correct_option_id,
        explanationEnglish: r.explanation_english || null,
        explanationHindi: r.explanation_hindi || null,
        isActive: Boolean(r.is_active),
        isAutoPicked: Boolean(r.is_auto_picked),
        stats: statsMap.get(String(r.id)) || { totalResponses: 0, correctCount: 0, accuracyPct: 0, optionCounts: {} },
      };
    });

    return res.json({ settings, todayDate, items, topStreaks });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/qotd/settings', authenticateAdmin, async (req, res) => {
  try {
    const normalized = normalizeQotdSettings(req.body);
    await pool.query(
      "INSERT INTO system_settings (setting_key, setting_value) VALUES ('qotd_settings', ?) ON DUPLICATE KEY UPDATE setting_value = ?",
      [JSON.stringify(normalized), JSON.stringify(normalized)]
    );
    qotdSettingsCache = { at: Date.now(), data: normalized };
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: 'Updated Daily Questions (QOTD) & Streak Settings',
      detailsText: `Enabled: ${normalized.enabled} | Qs/Day: ${normalized.questionsPerDay} | AutoFill: ${normalized.autoFillFromBank} | Placement: ${normalized.placement} | Guests: ${normalized.allowGuests} | Shield: ${normalized.enableStreakShield}`,
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.json({ success: true, settings: normalized });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/qotd/items', authenticateAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const scheduledDate = typeof b.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.scheduledDate)
      ? b.scheduledDate
      : getISTDateString(0);
    const questionEnglish = String(b.questionEnglish || '').trim();
    const options = Array.isArray(b.options)
      ? b.options.map((o) => ({ id: String(o.id || '').trim().toUpperCase(), text: String(o.text || '').trim(), textHindi: o.textHindi ? String(o.textHindi).trim() : undefined })).filter((o) => o.id && o.text)
      : [];
    const correctOptionId = String(b.correctOptionId || '').trim().toUpperCase();

    if (!questionEnglish || options.length < 2 || !correctOptionId) {
      return res.status(400).json({ error: 'Question text, at least 2 options, and a valid correct option are required.' });
    }

    const id = b.id && String(b.id).trim() ? String(b.id).trim() : `qotd_${scheduledDate.replace(/-/g, '')}_${crypto.randomBytes(4).toString('hex')}`;
    const displayOrder = Number.isFinite(Number(b.displayOrder)) ? Number(b.displayOrder) : 1;
    const nowIso = new Date().toISOString();

    await pool.query(
      `INSERT INTO qotd_items (id, scheduled_date, display_order, source_question_id, topic, question_english, question_hindi, options_json, correct_option_id, explanation_english, explanation_hindi, is_active, is_auto_picked, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
       ON DUPLICATE KEY UPDATE
         scheduled_date = VALUES(scheduled_date),
         display_order = VALUES(display_order),
         topic = VALUES(topic),
         question_english = VALUES(question_english),
         question_hindi = VALUES(question_hindi),
         options_json = VALUES(options_json),
         correct_option_id = VALUES(correct_option_id),
         explanation_english = VALUES(explanation_english),
         explanation_hindi = VALUES(explanation_hindi),
         is_active = VALUES(is_active),
         is_auto_picked = 0,
         updated_at = VALUES(updated_at)`,
      [
        id,
        scheduledDate,
        displayOrder,
        b.sourceQuestionId || null,
        String(b.topic || 'Library & Information Science').trim().slice(0, 180),
        questionEnglish,
        b.questionHindi ? String(b.questionHindi).trim() : null,
        JSON.stringify(options),
        correctOptionId,
        b.explanationEnglish ? String(b.explanationEnglish).trim() : null,
        b.explanationHindi ? String(b.explanationHindi).trim() : null,
        b.isActive === false ? 0 : 1,
        nowIso,
        nowIso,
      ]
    );

    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `${b.id ? 'Updated' : 'Scheduled'} Daily Question for ${scheduledDate}`,
      detailsText: `QOTD ID: ${id} | Topic: ${b.topic || 'LIS'} | Order: #${displayOrder}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true, id });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/qotd/items/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    await pool.query('DELETE FROM qotd_items WHERE id = ?', [id]);
    await pool.query('DELETE FROM qotd_responses WHERE qotd_id = ?', [id]);
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `Deleted Daily Question (${id})`,
      detailsText: `Removed QOTD item and its response records.`,
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/qotd/bank-search', authenticateAdmin, async (req, res) => {
  try {
    const qStr = String(req.query.q || '').trim();
    const topicStr = String(req.query.topic || '').trim();
    const params = [];
    let where = "WHERE qz.is_published = 1 AND (q.question_type IS NULL OR q.question_type = 'mcq') AND q.correct_option_id IS NOT NULL AND q.correct_option_id != ''";
    if (qStr) {
      where += ' AND (q.question_text LIKE ? OR q.question_english LIKE ? OR q.topic LIKE ? OR qz.title LIKE ?)';
      const like = `%${qStr}%`;
      params.push(like, like, like, like);
    }
    if (topicStr && topicStr !== 'All') {
      where += ' AND q.topic = ?';
      params.push(topicStr);
    }
    const [rows] = await pool.query(
      `SELECT q.id, q.topic, q.question_text, q.question_english, q.question_hindi, q.correct_option_id, q.explanation, q.explanation_english, q.explanation_hindi, qz.title AS quiz_title
       FROM questions q
       INNER JOIN quizzes qz ON qz.id = q.quiz_id
       ${where}
       ORDER BY q.id DESC
       LIMIT 30`,
      params
    );
    const ids = rows.map((r) => r.id);
    const optMap = new Map();
    if (ids.length > 0) {
      const [optRows] = await pool.query(
        'SELECT question_id, option_letter, option_text FROM options WHERE question_id IN (?) ORDER BY option_letter ASC',
        [ids]
      );
      for (const o of optRows) {
        if (!optMap.has(o.question_id)) optMap.set(o.question_id, []);
        optMap.get(o.question_id).push({ id: o.option_letter, text: o.option_text });
      }
    }
    const results = rows.map((r) => ({
      id: r.id,
      quizTitle: r.quiz_title,
      topic: r.topic || 'Library & Information Science',
      questionEnglish: r.question_english || r.question_text,
      questionHindi: r.question_hindi || null,
      options: optMap.get(r.id) || [],
      correctOptionId: r.correct_option_id,
      explanationEnglish: r.explanation_english || r.explanation || null,
      explanationHindi: r.explanation_hindi || null,
    }));
    return res.json(results);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// AUTO MISTAKE NOTEBOOK (Wrong Questions Re-Practice & Full Admin Suite)
// =========================================================================

const DEFAULT_MISTAKE_SETTINGS = {
  enabled: true,
  autoCollectOnSubmit: true,
  includeSkippedQuestions: false,
  excludeHiddenResultQuizzes: true,
  masteryThreshold: 1,
  maxQuestionsPerRetest: 25,
  shuffleQuestions: true,
  shuffleOptions: true,
  revealMode: 'instant', // 'instant' | 'end_of_test'
  timerMode: 'off', // 'off' | 'per_question' | 'total'
  secondsPerQuestion: 60,
  lockOptionOnSelect: false,
  allowStudentDismiss: true,
  preventCopy: true,
  preventScreenshot: true,
  forensicWatermark: true,
};

let mistakeSettingsCache = null;

function sanitizeMistakeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const threshold = Number(src.masteryThreshold);
  const maxQ = Number(src.maxQuestionsPerRetest);
  const secPerQ = Number(src.secondsPerQuestion);
  return {
    enabled: src.enabled !== false,
    autoCollectOnSubmit: src.autoCollectOnSubmit !== false,
    includeSkippedQuestions: src.includeSkippedQuestions === true,
    excludeHiddenResultQuizzes: src.excludeHiddenResultQuizzes !== false,
    masteryThreshold: [1, 2, 3].includes(threshold) ? threshold : DEFAULT_MISTAKE_SETTINGS.masteryThreshold,
    maxQuestionsPerRetest: Number.isFinite(maxQ) ? Math.min(100, Math.max(5, Math.round(maxQ))) : DEFAULT_MISTAKE_SETTINGS.maxQuestionsPerRetest,
    shuffleQuestions: src.shuffleQuestions !== false,
    shuffleOptions: src.shuffleOptions !== false,
    revealMode: src.revealMode === 'end_of_test' ? 'end_of_test' : 'instant',
    timerMode: ['off', 'per_question', 'total'].includes(src.timerMode) ? src.timerMode : 'off',
    secondsPerQuestion: Number.isFinite(secPerQ) ? Math.min(300, Math.max(15, Math.round(secPerQ))) : 60,
    lockOptionOnSelect: src.lockOptionOnSelect === true,
    allowStudentDismiss: src.allowStudentDismiss !== false,
    preventCopy: src.preventCopy !== false,
    preventScreenshot: src.preventScreenshot !== false,
    forensicWatermark: src.forensicWatermark !== false,
  };
}

async function getMistakeSettings() {
  if (mistakeSettingsCache && Date.now() - mistakeSettingsCache.at < 30 * 1000) {
    return mistakeSettingsCache.value;
  }
  try {
    const [rows] = await pool.query("SELECT setting_value FROM system_settings WHERE setting_key = 'mistake_notebook_settings' LIMIT 1");
    let parsed = {};
    if (rows.length > 0 && rows[0].setting_value) {
      try { parsed = JSON.parse(rows[0].setting_value); } catch { parsed = {}; }
    }
    const clean = sanitizeMistakeSettings(parsed);
    mistakeSettingsCache = { at: Date.now(), value: clean };
    return clean;
  } catch {
    return { ...DEFAULT_MISTAKE_SETTINGS };
  }
}

function formatMistakeRow(r) {
  let qObj = {};
  try { qObj = JSON.parse(r.question_json || '{}'); } catch { qObj = {}; }
  return {
    id: r.id,
    uid: r.uid,
    candidateEmail: r.candidate_email,
    candidateName: r.candidate_name || 'Student',
    quizId: r.quiz_id,
    quizTitle: r.quiz_title || 'Practice Assessment',
    questionId: r.question_id,
    question: qObj,
    lastSelectedOption: r.last_selected_option || null,
    wrongCount: Number(r.wrong_count || 1),
    retestAttempts: Number(r.retest_attempts || 0),
    consecutiveCorrect: Number(r.consecutive_correct || 0),
    status: r.status || 'active',
    firstMissedAt: r.first_missed_at || '',
    lastMissedAt: r.last_missed_at || '',
    masteredAt: r.mastered_at || null,
  };
}

function formatRetestSessionRow(s) {
  return {
    id: s.id,
    uid: s.uid,
    candidateEmail: s.candidate_email,
    candidateName: s.candidate_name || 'Student',
    quizFilter: s.quiz_filter || 'all',
    totalQuestions: Number(s.total_questions || 0),
    correctCount: Number(s.correct_count || 0),
    wrongCount: Number(s.wrong_count || 0),
    masteredCount: Number(s.mastered_count || 0),
    accuracy: Number(s.accuracy || 0),
    timeSpentSeconds: Number(s.time_spent_seconds || 0),
    startedAt: s.started_at || '',
    completedAt: s.completed_at || '',
  };
}

function isQuizResultHiddenForMistakes(quizRow) {
  if (!quizRow) return false;
  if (quizRow.hide_result_questions === 1 || quizRow.hide_result_questions === true) {
    return true;
  }
  if (quizRow.result_announcement_datetime) {
    const releaseMs = new Date(quizRow.result_announcement_datetime).getTime();
    if (Number.isFinite(releaseMs) && Date.now() < releaseMs) {
      return true;
    }
  }
  return false;
}

async function collectMistakesFromSubmission({
  quizId,
  quizTitle,
  candidateEmail,
  candidateName,
  userAnswers,
  ipAddress = '127.0.0.1',
  skipAuditLog = false,
  overrideSettings = null,
}) {
  if (!quizId || !candidateEmail || !userAnswers || typeof userAnswers !== 'object') return 0;
  const settings = overrideSettings || await getMistakeSettings();
  if (!settings.enabled || !settings.autoCollectOnSubmit) return 0;

  const normEmail = String(candidateEmail).toLowerCase().trim();
  if (!normEmail) return 0;

  const [quizRows] = await pool.query(
    'SELECT id, title, topic, hide_result_questions, result_announcement_datetime FROM quizzes WHERE id = ? LIMIT 1',
    [quizId]
  );
  if (quizRows.length === 0) return 0;
  const quiz = quizRows[0];

  if (settings.excludeHiddenResultQuizzes && isQuizResultHiddenForMistakes(quiz)) {
    return 0;
  }

  const [questionRows] = await pool.query('SELECT * FROM questions WHERE quiz_id = ?', [quizId]);
  if (questionRows.length === 0) return 0;

  const missedItems = [];
  for (const q of questionRows) {
    const uAns = userAnswers[q.id];
    const qType = q.question_type || 'mcq';
    let isCorrect = false;
    let isSkipped = true;
    let selectedLabel = null;

    if (qType === 'msq') {
      const selectedArr = Array.isArray(uAns?.selectedOptionIds)
        ? uAns.selectedOptionIds.map((x) => String(x).trim().toUpperCase()).filter(Boolean)
        : [];
      let correctArr = [];
      try {
        const parsed = typeof q.correct_option_ids_json === 'string'
          ? JSON.parse(q.correct_option_ids_json)
          : q.correct_option_ids_json;
        if (Array.isArray(parsed)) correctArr = parsed.map((x) => String(x).trim().toUpperCase()).filter(Boolean);
      } catch { /* ignore */ }
      if (correctArr.length === 0 && q.correct_option_id) {
        correctArr = [String(q.correct_option_id).trim().toUpperCase()];
      }
      isSkipped = selectedArr.length === 0;
      if (!isSkipped && correctArr.length > 0) {
        const selSet = new Set(selectedArr);
        const corSet = new Set(correctArr);
        isCorrect = selSet.size === corSet.size && [...selSet].every((x) => corSet.has(x));
        selectedLabel = [...selSet].sort().join(',');
      }
    } else {
      const selected = uAns?.selectedOptionId || null;
      isSkipped = selected === null || selected === undefined || String(selected).trim() === '';
      if (!isSkipped && q.correct_option_id) {
        selectedLabel = String(selected).trim().toUpperCase();
        isCorrect = selectedLabel === String(q.correct_option_id).trim().toUpperCase();
      }
    }

    if (isCorrect) continue;
    if (isSkipped && !settings.includeSkippedQuestions) continue;
    if (!q.correct_option_id && !q.correct_option_ids_json) continue;

    missedItems.push({ q, selectedLabel: isSkipped ? 'SKIPPED' : selectedLabel });
  }

  if (missedItems.length === 0) return 0;

  // Resolve UID from users table (fallback to email)
  let resolvedUid = normEmail;
  try {
    const [uRows] = await pool.query('SELECT uid FROM users WHERE email = ? LIMIT 1', [normEmail]);
    if (uRows.length > 0 && uRows[0].uid) resolvedUid = String(uRows[0].uid);
  } catch { /* ignore */ }

  // Batch fetch options for missed questions
  const missedIds = missedItems.map((m) => m.q.id);
  const optMap = new Map();
  const [optRows] = await pool.query(
    'SELECT question_id, option_letter, option_text FROM options WHERE question_id IN (?) ORDER BY option_letter ASC',
    [missedIds]
  );
  for (const o of optRows) {
    if (!optMap.has(o.question_id)) optMap.set(o.question_id, []);
    optMap.get(o.question_id).push({ id: o.option_letter, text: o.option_text });
  }

  const nowIso = new Date().toISOString();
  const effectiveTitle = quizTitle || quiz.title || 'Practice Assessment';

  for (const { q, selectedLabel } of missedItems) {
    let correctIdsArr = [];
    try {
      const parsed = typeof q.correct_option_ids_json === 'string'
        ? JSON.parse(q.correct_option_ids_json)
        : q.correct_option_ids_json;
      if (Array.isArray(parsed)) correctIdsArr = parsed;
    } catch { /* ignore */ }
    if (correctIdsArr.length === 0 && q.correct_option_id) {
      correctIdsArr = [q.correct_option_id];
    }

    const qSnapshot = {
      id: q.id,
      questionType: q.question_type || 'mcq',
      questionText: q.question_text || q.question_english || '',
      questionEnglish: q.question_english || q.question_text || '',
      questionHindi: q.question_hindi || undefined,
      options: optMap.get(q.id) || [],
      correctOptionId: q.correct_option_id || correctIdsArr[0] || '',
      correctOptionIds: correctIdsArr,
      explanation: q.explanation || q.explanation_english || '',
      explanationEnglish: q.explanation_english || q.explanation || '',
      explanationHindi: q.explanation_hindi || undefined,
      topic: q.topic || quiz.topic || 'General',
      marks: Number(q.marks || 1),
    };

    await pool.query(
      `INSERT INTO user_mistakes (
        uid, candidate_email, candidate_name, quiz_id, quiz_title, question_id, question_json,
        last_selected_option, wrong_count, retest_attempts, consecutive_correct, status,
        first_missed_at, last_missed_at, mastered_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 'active', ?, ?, NULL)
      ON DUPLICATE KEY UPDATE
        uid = VALUES(uid),
        candidate_name = COALESCE(NULLIF(VALUES(candidate_name), ''), candidate_name),
        quiz_id = VALUES(quiz_id),
        quiz_title = VALUES(quiz_title),
        question_json = VALUES(question_json),
        last_selected_option = VALUES(last_selected_option),
        wrong_count = wrong_count + 1,
        consecutive_correct = 0,
        status = 'active',
        last_missed_at = VALUES(last_missed_at),
        mastered_at = NULL`,
      [
        resolvedUid,
        normEmail,
        candidateName || 'Student',
        quizId,
        effectiveTitle,
        q.id,
        JSON.stringify(qSnapshot),
        selectedLabel,
        nowIso,
        nowIso,
      ]
    );
  }

  if (!skipAuditLog) {
    recordAuditLog({
      eventType: 'mistake_collected',
      severity: 'info',
      actorName: candidateName || 'Student',
      actorEmail: normEmail,
      actorRole: 'student',
      actionTitle: `Auto-Collected ${missedItems.length} Mistake${missedItems.length > 1 ? 's' : ''}: "${effectiveTitle}"`,
      detailsText: `Captured ${missedItems.length} wrong question(s) into ${candidateName || normEmail}'s Mistake Notebook for future 1-click re-practice.`,
      ipAddress,
    });
  }

  return missedItems.length;
}

const mistakesLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60, message: 'Too many Mistake Notebook requests. Please slow down.' });

// Student: Fetch own Mistake Notebook + settings + stats + recent re-test sessions
app.get('/api/mistakes', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required to access Mistake Notebook.' });
  }
  try {
    const settings = await getMistakeSettings();
    const normEmail = String(candidate.email).toLowerCase().trim();

    if (!settings.enabled) {
      return res.json({
        settings,
        stats: { activeCount: 0, masteredCount: 0, dismissedCount: 0, totalCount: 0, recoveryRate: 0, retestCount: 0, avgRetestAccuracy: 0 },
        items: [],
        recentSessions: [],
      });
    }

    const [[mistakeRows], [sessionRows]] = await Promise.all([
      pool.query(
        'SELECT * FROM user_mistakes WHERE candidate_email = ? ORDER BY last_missed_at DESC LIMIT 500',
        [normEmail]
      ),
      pool.query(
        'SELECT * FROM mistake_retest_sessions WHERE candidate_email = ? ORDER BY completed_at DESC LIMIT 20',
        [normEmail]
      ),
    ]);

    const items = mistakeRows.map(formatMistakeRow);
    const recentSessions = sessionRows.map(formatRetestSessionRow);

    let activeCount = 0;
    let masteredCount = 0;
    let dismissedCount = 0;
    for (const it of items) {
      if (it.status === 'active') activeCount++;
      else if (it.status === 'mastered') masteredCount++;
      else if (it.status === 'dismissed') dismissedCount++;
    }
    const denominator = activeCount + masteredCount;
    const recoveryRate = denominator > 0 ? Math.round((masteredCount / denominator) * 100) : 0;
    const avgRetestAccuracy = recentSessions.length > 0
      ? Math.round(recentSessions.reduce((acc, s) => acc + s.accuracy, 0) / recentSessions.length)
      : 0;

    return res.json({
      settings,
      stats: {
        activeCount,
        masteredCount,
        dismissedCount,
        totalCount: items.length,
        recoveryRate,
        retestCount: recentSessions.length,
        avgRetestAccuracy,
      },
      items,
      recentSessions,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Student: Update status of own mistake ('active' | 'mastered' | 'dismissed')
app.patch('/api/mistakes/:questionId/status', mistakesLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const settings = await getMistakeSettings();
    const normEmail = String(candidate.email).toLowerCase().trim();
    const questionId = String(req.params.questionId || '').trim();
    const status = String(req.body?.status || '').trim();
    if (!['active', 'mastered', 'dismissed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status value.' });
    }
    if (status === 'dismissed' && !settings.allowStudentDismiss) {
      return res.status(403).json({ error: 'Dismissing mistakes is disabled by the administrator.' });
    }

    const nowIso = new Date().toISOString();
    const masteredAt = status === 'mastered' ? nowIso : null;
    const [result] = await pool.query(
      'UPDATE user_mistakes SET status = ?, mastered_at = ?, consecutive_correct = ? WHERE candidate_email = ? AND question_id = ?',
      [status, masteredAt, status === 'mastered' ? settings.masteryThreshold : 0, normEmail, questionId]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Mistake entry not found.' });
    }

    recordAuditLog({
      eventType: 'mistake_status_changed',
      severity: 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: 'student',
      actionTitle: `Mistake Marked as ${status.toUpperCase()} (${questionId})`,
      detailsText: `Student updated mistake status for question ${questionId} to "${status}".`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true, questionId, status });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Student: Delete own mistake
app.delete('/api/mistakes/:questionId', mistakesLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const settings = await getMistakeSettings();
    if (!settings.allowStudentDismiss) {
      return res.status(403).json({ error: 'Removing mistakes is disabled by the administrator.' });
    }
    const normEmail = String(candidate.email).toLowerCase().trim();
    const questionId = String(req.params.questionId || '').trim();
    const [result] = await pool.query(
      'DELETE FROM user_mistakes WHERE candidate_email = ? AND question_id = ?',
      [normEmail, questionId]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Mistake entry not found.' });
    }

    recordAuditLog({
      eventType: 'mistake_status_changed',
      severity: 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: 'student',
      actionTitle: `Removed Mistake from Notebook (${questionId})`,
      detailsText: `Student permanently removed question ${questionId} from their Mistake Notebook.`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Student: Submit a 1-click Mistake Re-Test session
app.post('/api/mistakes/retest/submit', mistakesLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const settings = await getMistakeSettings();
    if (!settings.enabled) {
      return res.status(403).json({ error: 'Mistake Notebook is currently disabled.' });
    }

    const normEmail = String(candidate.email).toLowerCase().trim();
    const uid = String(candidate.uid || normEmail);
    const quizFilter = String(req.body?.quizFilter || 'all').slice(0, 250);
    const timeSpentSeconds = Math.max(0, Math.round(Number(req.body?.timeSpentSeconds) || 0));
    const startedAt = typeof req.body?.startedAt === 'string' ? req.body.startedAt : new Date().toISOString();
    const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];

    if (answers.length === 0) {
      return res.status(400).json({ error: 'No answers provided for Mistake Re-Test.' });
    }

    const qIds = [...new Set(answers.map((a) => String(a?.questionId || '').trim()).filter(Boolean))].slice(0, 120);
    if (qIds.length === 0) {
      return res.status(400).json({ error: 'Invalid question IDs.' });
    }

    const [mistakeRows] = await pool.query(
      'SELECT * FROM user_mistakes WHERE candidate_email = ? AND question_id IN (?)',
      [normEmail, qIds]
    );
    const mistakeByQid = new Map(mistakeRows.map((r) => [r.question_id, r]));

    let correctCount = 0;
    let wrongCount = 0;
    let masteredCount = 0;
    const nowIso = new Date().toISOString();
    const evaluatedDetails = [];

    for (const ans of answers) {
      const qId = String(ans?.questionId || '').trim();
      const row = mistakeByQid.get(qId);
      if (!row) continue;

      let qObj = {};
      try { qObj = JSON.parse(row.question_json || '{}'); } catch { qObj = {}; }

      const isMsq = qObj.questionType === 'multiple_select' || qObj.questionType === 'msq' || (Array.isArray(qObj.correctOptionIds) && qObj.correctOptionIds.length > 1);
      let isCorrect = false;
      let selectedLabel = null;

      if (isMsq) {
        const selArr = Array.isArray(ans?.selectedOptionIds)
          ? ans.selectedOptionIds.map((x) => String(x).trim().toUpperCase()).filter(Boolean)
          : (ans?.selectedOptionId ? [String(ans.selectedOptionId).trim().toUpperCase()] : []);
        const corArr = Array.isArray(qObj.correctOptionIds) && qObj.correctOptionIds.length > 0
          ? qObj.correctOptionIds.map((x) => String(x).trim().toUpperCase()).filter(Boolean)
          : (qObj.correctOptionId ? [String(qObj.correctOptionId).trim().toUpperCase()] : []);
        const selSet = new Set(selArr);
        const corSet = new Set(corArr);
        selectedLabel = [...selSet].sort().join(',') || null;
        isCorrect = selSet.size > 0 && selSet.size === corSet.size && [...selSet].every((x) => corSet.has(x));
      } else {
        const sel = ans?.selectedOptionId ? String(ans.selectedOptionId).trim().toUpperCase() : null;
        const cor = qObj.correctOptionId ? String(qObj.correctOptionId).trim().toUpperCase() : '';
        selectedLabel = sel;
        isCorrect = Boolean(sel && cor && sel === cor);
      }

      const prevStreak = Number(row.consecutive_correct || 0);
      const nextStreak = isCorrect ? prevStreak + 1 : 0;
      const becameMastered = isCorrect && nextStreak >= settings.masteryThreshold;
      const nextStatus = becameMastered ? 'mastered' : 'active';

      if (isCorrect) {
        correctCount++;
        if (becameMastered && row.status !== 'mastered') masteredCount++;
        await pool.query(
          `UPDATE user_mistakes
           SET retest_attempts = retest_attempts + 1,
               consecutive_correct = ?,
               status = ?,
               mastered_at = CASE WHEN ? = 'mastered' THEN COALESCE(mastered_at, ?) ELSE mastered_at END
           WHERE id = ?`,
          [nextStreak, nextStatus, nextStatus, nowIso, row.id]
        );
      } else {
        wrongCount++;
        await pool.query(
          `UPDATE user_mistakes
           SET retest_attempts = retest_attempts + 1,
               wrong_count = wrong_count + 1,
               consecutive_correct = 0,
               status = 'active',
               last_selected_option = COALESCE(?, last_selected_option),
               last_missed_at = ?,
               mastered_at = NULL
           WHERE id = ?`,
          [selectedLabel, nowIso, row.id]
        );
      }

      evaluatedDetails.push({
        questionId: qId,
        selected: selectedLabel,
        isCorrect,
        nextStatus,
        consecutiveCorrect: nextStreak,
      });
    }

    const totalQuestions = correctCount + wrongCount;
    const accuracy = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
    const sessionId = `retest_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    await pool.query(
      `INSERT INTO mistake_retest_sessions (
        id, uid, candidate_email, candidate_name, quiz_filter, total_questions,
        correct_count, wrong_count, mastered_count, accuracy, time_spent_seconds,
        answers_json, started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sessionId, uid, normEmail, candidate.name || 'Student', quizFilter, totalQuestions,
        correctCount, wrongCount, masteredCount, accuracy, timeSpentSeconds,
        JSON.stringify(evaluatedDetails), startedAt, nowIso,
      ]
    );

    recordAuditLog({
      eventType: 'mistake_retest_completed',
      severity: accuracy >= 70 ? 'success' : 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: 'student',
      actionTitle: `Mistake Re-Test Completed: ${candidate.name || normEmail} scored ${correctCount}/${totalQuestions} (${accuracy}%)`,
      detailsText: `Filter: ${quizFilter} | Mastered: ${masteredCount} Qs | Wrong: ${wrongCount} Qs | Time: ${timeSpentSeconds}s | Threshold: ${settings.masteryThreshold}x correct.`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({
      success: true,
      session: {
        id: sessionId,
        uid,
        candidateEmail: normEmail,
        candidateName: candidate.name || 'Student',
        quizFilter,
        totalQuestions,
        correctCount,
        wrongCount,
        masteredCount,
        accuracy,
        timeSpentSeconds,
        startedAt,
        completedAt: nowIso,
      },
      evaluatedDetails,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Full Mistake Notebook Overview, Analytics, Hardest Questions & Student Ledger
app.get('/api/admin/mistakes/overview', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getMistakeSettings();

    const [
      [kpiRows],
      [sessionKpiRows],
      [hardestRows],
      [quizRows],
      [studentRows],
      [studentSessionRows],
      [recentSessionRows],
    ] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*) AS total_rows,
          SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_count,
          SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) AS mastered_count,
          COUNT(DISTINCT candidate_email) AS unique_students
        FROM user_mistakes
      `),
      pool.query(`
        SELECT
          COUNT(*) AS total_sessions,
          COALESCE(AVG(accuracy), 0) AS avg_accuracy,
          COALESCE(SUM(mastered_count), 0) AS total_mastered_via_retest
        FROM mistake_retest_sessions
      `),
      pool.query(`
        SELECT
          question_id,
          MAX(quiz_id) AS quiz_id,
          MAX(quiz_title) AS quiz_title,
          MAX(question_json) AS question_json,
          COUNT(DISTINCT candidate_email) AS unique_students,
          SUM(wrong_count) AS total_wrongs,
          SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) AS mastered_students,
          MAX(last_missed_at) AS last_missed_at
        FROM user_mistakes
        GROUP BY question_id
        ORDER BY unique_students DESC, total_wrongs DESC
        LIMIT 50
      `),
      pool.query(`
        SELECT
          quiz_id,
          MAX(quiz_title) AS quiz_title,
          COUNT(*) AS total_mistakes,
          SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_mistakes,
          SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) AS mastered_mistakes,
          COUNT(DISTINCT candidate_email) AS unique_students
        FROM user_mistakes
        GROUP BY quiz_id
        ORDER BY total_mistakes DESC
        LIMIT 50
      `),
      pool.query(`
        SELECT
          MAX(uid) AS uid,
          candidate_email,
          MAX(candidate_name) AS candidate_name,
          SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_count,
          SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) AS mastered_count,
          COUNT(*) AS total_count,
          SUM(wrong_count) AS total_wrong_events,
          MAX(last_missed_at) AS last_missed_at
        FROM user_mistakes
        GROUP BY candidate_email
        ORDER BY active_count DESC, last_missed_at DESC
        LIMIT 200
      `),
      pool.query(`
        SELECT
          candidate_email,
          COUNT(*) AS retest_count,
          COALESCE(AVG(accuracy), 0) AS avg_accuracy
        FROM mistake_retest_sessions
        GROUP BY candidate_email
      `),
      pool.query(`
        SELECT * FROM mistake_retest_sessions ORDER BY completed_at DESC LIMIT 40
      `),
    ]);

    const kpi = kpiRows[0] || {};
    const skpi = sessionKpiRows[0] || {};
    const totalActive = Number(kpi.active_count || 0);
    const totalMastered = Number(kpi.mastered_count || 0);
    const overallDenom = totalActive + totalMastered;

    const sessionByEmail = new Map(
      studentSessionRows.map((r) => [
        String(r.candidate_email || '').toLowerCase(),
        { retestCount: Number(r.retest_count || 0), avgAccuracy: Math.round(Number(r.avg_accuracy || 0)) },
      ])
    );

    const hardestQuestions = hardestRows.map((r) => {
      let qObj = {};
      try { qObj = JSON.parse(r.question_json || '{}'); } catch { qObj = {}; }
      const uniq = Number(r.unique_students || 0);
      const mast = Number(r.mastered_students || 0);
      return {
        questionId: r.question_id,
        quizId: r.quiz_id,
        quizTitle: r.quiz_title || 'Practice Assessment',
        questionText: qObj.questionEnglish || qObj.questionText || qObj.textEnglish || qObj.text || 'Question text unavailable',
        topic: qObj.topic || 'General',
        uniqueStudents: uniq,
        totalWrongs: Number(r.total_wrongs || 0),
        masteredStudents: mast,
        recoveryRate: uniq > 0 ? Math.round((mast / uniq) * 100) : 0,
        lastMissedAt: r.last_missed_at || '',
      };
    });

    const quizBreakdown = quizRows.map((r) => {
      const act = Number(r.active_mistakes || 0);
      const mast = Number(r.mastered_mistakes || 0);
      const denom = act + mast;
      return {
        quizId: r.quiz_id,
        quizTitle: r.quiz_title || 'Practice Assessment',
        totalMistakes: Number(r.total_mistakes || 0),
        activeMistakes: act,
        masteredMistakes: mast,
        uniqueStudents: Number(r.unique_students || 0),
        recoveryRate: denom > 0 ? Math.round((mast / denom) * 100) : 0,
      };
    });

    const students = studentRows.map((r) => {
      const email = String(r.candidate_email || '').toLowerCase();
      const act = Number(r.active_count || 0);
      const mast = Number(r.mastered_count || 0);
      const denom = act + mast;
      const sess = sessionByEmail.get(email) || { retestCount: 0, avgAccuracy: 0 };
      return {
        uid: r.uid || email,
        candidateEmail: email,
        candidateName: r.candidate_name || 'Student',
        activeCount: act,
        masteredCount: mast,
        totalCount: Number(r.total_count || 0),
        totalWrongEvents: Number(r.total_wrong_events || 0),
        recoveryRate: denom > 0 ? Math.round((mast / denom) * 100) : 0,
        retestCount: sess.retestCount,
        avgRetestAccuracy: sess.avgAccuracy,
        lastMissedAt: r.last_missed_at || '',
      };
    });

    return res.json({
      settings,
      kpis: {
        totalActiveMistakes: totalActive,
        totalMasteredMistakes: totalMastered,
        totalMistakeRows: Number(kpi.total_rows || 0),
        overallRecoveryRate: overallDenom > 0 ? Math.round((totalMastered / overallDenom) * 100) : 0,
        uniqueStudentsWithMistakes: Number(kpi.unique_students || 0),
        totalRetestSessions: Number(skpi.total_sessions || 0),
        avgRetestAccuracy: Math.round(Number(skpi.avg_accuracy || 0)),
        totalQuestionsMasteredViaRetest: Number(skpi.total_mastered_via_retest || 0),
      },
      hardestQuestions,
      quizBreakdown,
      students,
      recentSessions: recentSessionRows.map(formatRetestSessionRow),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Student-level Drill-Down
app.get('/api/admin/mistakes/student', authenticateAdmin, async (req, res) => {
  try {
    const email = String(req.query.email || '').toLowerCase().trim();
    if (!email) return res.status(400).json({ error: 'Student email is required.' });

    const [[mistakeRows], [sessionRows]] = await Promise.all([
      pool.query('SELECT * FROM user_mistakes WHERE candidate_email = ? ORDER BY last_missed_at DESC LIMIT 500', [email]),
      pool.query('SELECT * FROM mistake_retest_sessions WHERE candidate_email = ? ORDER BY completed_at DESC LIMIT 50', [email]),
    ]);

    return res.json({
      email,
      items: mistakeRows.map(formatMistakeRow),
      sessions: sessionRows.map(formatRetestSessionRow),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Update Mistake Notebook global settings
app.put('/api/admin/mistakes/settings', authenticateAdmin, async (req, res) => {
  try {
    const next = sanitizeMistakeSettings(req.body);
    await pool.query(
      `INSERT INTO system_settings (setting_key, setting_value)
       VALUES ('mistake_notebook_settings', ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [JSON.stringify(next)]
    );
    mistakeSettingsCache = { at: Date.now(), value: next };

    recordAuditLog({
      eventType: 'mistake_settings_updated',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `Updated Mistake Notebook Settings (Enabled: ${next.enabled ? 'ON' : 'OFF'})`,
      detailsText: `AutoCollect: ${next.autoCollectOnSubmit}, IncludeSkipped: ${next.includeSkippedQuestions}, MasteryThreshold: ${next.masteryThreshold}x, Reveal: ${next.revealMode}, Timer: ${next.timerMode}, AntiCopy: ${next.preventCopy}, ScreenshotShield: ${next.preventScreenshot}, Watermark: ${next.forensicWatermark}.`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true, settings: next });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Update a specific mistake item status
app.patch('/api/admin/mistakes/item/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = String(req.body?.status || '').trim();
    if (!Number.isFinite(id) || !['active', 'mastered', 'dismissed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid mistake ID or status.' });
    }
    const nowIso = new Date().toISOString();
    await pool.query(
      'UPDATE user_mistakes SET status = ?, mastered_at = ? WHERE id = ?',
      [status, status === 'mastered' ? nowIso : null, id]
    );
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `Admin Updated Mistake #${id} Status → ${status.toUpperCase()}`,
      detailsText: `Administrator updated mistake record #${id} status to "${status}".`,
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Delete a specific mistake item
app.delete('/api/admin/mistakes/item/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid mistake ID.' });
    await pool.query('DELETE FROM user_mistakes WHERE id = ?', [id]);
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `Admin Deleted Mistake Record #${id}`,
      detailsText: `Removed mistake record #${id} from user_mistakes.`,
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: One-click historical backfill from existing results table
app.post('/api/admin/mistakes/backfill', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getMistakeSettings();
    const limit = Math.min(1000, Math.max(10, Number(req.body?.limit) || 500));
    const [resultRows] = await pool.query(
      `SELECT id, quiz_id, quiz_title, candidate_name, candidate_email, user_answers_json
       FROM results
       WHERE candidate_email IS NOT NULL AND candidate_email != '' AND wrong_answers > 0
       ORDER BY attempted_at DESC
       LIMIT ?`,
      [limit]
    );

    let scannedResults = 0;
    let totalMistakesSynced = 0;
    const backfillSettings = { ...settings, enabled: true, autoCollectOnSubmit: true };

    for (const r of resultRows) {
      let answersObj = null;
      try {
        answersObj = typeof r.user_answers_json === 'string' ? JSON.parse(r.user_answers_json) : r.user_answers_json;
      } catch { answersObj = null; }
      if (!answersObj || typeof answersObj !== 'object') continue;
      scannedResults++;
      try {
        const count = await collectMistakesFromSubmission({
          quizId: r.quiz_id,
          quizTitle: r.quiz_title,
          candidateEmail: r.candidate_email,
          candidateName: r.candidate_name,
          userAnswers: answersObj,
          ipAddress: req.ip || '127.0.0.1',
          skipAuditLog: true,
          overrideSettings: backfillSettings,
        });
        totalMistakesSynced += count;
      } catch (rowErr) {
        console.error('[Backfill Mistake Row Error]:', r.id, rowErr.message);
      }
    }

    recordAuditLog({
      eventType: 'mistake_backfill_run',
      severity: 'success',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `Historical Mistake Backfill Completed (${totalMistakesSynced} entries synced)`,
      detailsText: `Scanned ${scannedResults} historical exam result records and synced ${totalMistakesSynced} wrong questions into student Mistake Notebooks.`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true, scannedResults, totalMistakesSynced });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// EVALNIUM AI SUITE (Gemini 2.5 Flash + MySQL Caching + Full Admin Control)
// =========================================================================

const DEFAULT_AI_SETTINGS = {
  enabled: true,
  model: 'gemini-3-flash-preview',
  dailyLimitPerStudent: 10,
  dailyTopicPracticeLimit: 2,
  minFullExamsForTopicPractice: 1,
  maxTopicPracticeQuestions: 15,
  topicPracticeBankOnlyDefault: true,
  exemptBankOnlyPyqFromLimit: false,
  enableMockInterview: true,
  dailyMockInterviewLimit: 2,
  mockInterviewQuestionCount: 5,
  minExamsForMockInterview: 0,
  allowMockInterviewReEval: false,
  enableMockInterviewWebSearch: false,
  enableCareerCounselor: true,
  dailyCareerCounselorLimit: 3,
  careerFollowupLimitPerSession: 5,
  minExamsForCareerCounselor: 0,
  enableCareerWebSearch: false,
  enableQuestionTutor: true,
  enableFlashcards: true,
  dailyFlashcardsLimit: 2,
  flashcardsPerDeck: 10,
  minMistakesForFlashcards: 3,
  enableWeaknessPlan: true,
  minExamsForStudyPlan: 2,
  studyPlanCooldownHours: 24,
  studyPlanMinNewExamsForRefresh: 1,
  maxStudyPlanDays: 30,
  maxStudyPlanSubtopics: 20,
  dashboardSubtopicPreviewCount: 10,
  enableJobEligibility: true,
  enableAdminJobAutofill: true,
  enableAdminExplanationGen: true,
};

let aiSettingsCache = null;

function sanitizeAiSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const limitNum = Number(src.dailyLimitPerStudent);
  const topicLimitNum = Number(src.dailyTopicPracticeLimit);
  const minExamsNum = Number(src.minFullExamsForTopicPractice);
  const maxQNum = Number(src.maxTopicPracticeQuestions);
  const mockLimitNum = Number(src.dailyMockInterviewLimit);
  const mockQCountNum = Number(src.mockInterviewQuestionCount);
  const mockMinExamsNum = Number(src.minExamsForMockInterview);
  const careerLimitNum = Number(src.dailyCareerCounselorLimit);
  const careerFollowupNum = Number(src.careerFollowupLimitPerSession);
  const careerMinExamsNum = Number(src.minExamsForCareerCounselor);
  const minStudyExamsNum = Number(src.minExamsForStudyPlan);
  const studyCooldownNum = Number(src.studyPlanCooldownHours);
  const studyMinNewNum = Number(src.studyPlanMinNewExamsForRefresh);
  const maxStudyDaysNum = Number(src.maxStudyPlanDays);
  const maxStudySubNum = Number(src.maxStudyPlanSubtopics);
  const dashSubPreviewNum = Number(src.dashboardSubtopicPreviewCount);
  const fcLimitNum = Number(src.dailyFlashcardsLimit);
  const fcPerDeckNum = Number(src.flashcardsPerDeck);
  const fcMinMistakesNum = Number(src.minMistakesForFlashcards);
  return {
    enabled: src.enabled !== false,
    model: ['gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].includes(src.model) ? src.model : 'gemini-3-flash-preview',
    dailyLimitPerStudent: Number.isFinite(limitNum) ? Math.min(100, Math.max(1, Math.round(limitNum))) : 10,
    dailyTopicPracticeLimit: Number.isFinite(topicLimitNum) ? Math.min(50, Math.max(1, Math.round(topicLimitNum))) : 2,
    minFullExamsForTopicPractice: Number.isFinite(minExamsNum) ? Math.min(100, Math.max(0, Math.round(minExamsNum))) : 1,
    maxTopicPracticeQuestions: [5, 10, 15, 20].includes(maxQNum) ? maxQNum : 15,
    topicPracticeBankOnlyDefault: src.topicPracticeBankOnlyDefault !== false,
    exemptBankOnlyPyqFromLimit: src.exemptBankOnlyPyqFromLimit === true,
    enableMockInterview: src.enableMockInterview !== false,
    dailyMockInterviewLimit: Number.isFinite(mockLimitNum) ? Math.min(50, Math.max(1, Math.round(mockLimitNum))) : 2,
    mockInterviewQuestionCount: Number.isFinite(mockQCountNum) ? Math.min(15, Math.max(1, Math.round(mockQCountNum))) : 5,
    minExamsForMockInterview: Number.isFinite(mockMinExamsNum) ? Math.min(20, Math.max(0, Math.round(mockMinExamsNum))) : 0,
    allowMockInterviewReEval: src.allowMockInterviewReEval === true,
    enableMockInterviewWebSearch: src.enableMockInterviewWebSearch === true,
    enableCareerCounselor: src.enableCareerCounselor !== false,
    dailyCareerCounselorLimit: Number.isFinite(careerLimitNum) ? Math.min(50, Math.max(1, Math.round(careerLimitNum))) : 3,
    careerFollowupLimitPerSession: Number.isFinite(careerFollowupNum) ? Math.min(20, Math.max(1, Math.round(careerFollowupNum))) : 5,
    minExamsForCareerCounselor: Number.isFinite(careerMinExamsNum) ? Math.min(20, Math.max(0, Math.round(careerMinExamsNum))) : 0,
    enableCareerWebSearch: src.enableCareerWebSearch === true,
    enableQuestionTutor: src.enableQuestionTutor !== false,
    enableFlashcards: src.enableFlashcards !== false,
    dailyFlashcardsLimit: Number.isFinite(fcLimitNum) ? Math.min(20, Math.max(1, Math.round(fcLimitNum))) : 2,
    flashcardsPerDeck: Number.isFinite(fcPerDeckNum) ? Math.min(20, Math.max(5, Math.round(fcPerDeckNum))) : 10,
    minMistakesForFlashcards: Number.isFinite(fcMinMistakesNum) ? Math.min(20, Math.max(1, Math.round(fcMinMistakesNum))) : 3,
    enableWeaknessPlan: src.enableWeaknessPlan !== false,
    minExamsForStudyPlan: Number.isFinite(minStudyExamsNum) ? Math.min(20, Math.max(0, Math.round(minStudyExamsNum))) : 2,
    studyPlanCooldownHours: Number.isFinite(studyCooldownNum) ? Math.min(168, Math.max(0, Math.round(studyCooldownNum))) : 24,
    studyPlanMinNewExamsForRefresh: Number.isFinite(studyMinNewNum) ? Math.min(10, Math.max(0, Math.round(studyMinNewNum))) : 1,
    maxStudyPlanDays: Number.isFinite(maxStudyDaysNum) ? Math.min(30, Math.max(7, Math.round(maxStudyDaysNum))) : 30,
    maxStudyPlanSubtopics: Number.isFinite(maxStudySubNum) ? Math.min(30, Math.max(5, Math.round(maxStudySubNum))) : 20,
    dashboardSubtopicPreviewCount: Number.isFinite(dashSubPreviewNum) ? Math.min(30, Math.max(5, Math.round(dashSubPreviewNum))) : 10,
    enableJobEligibility: src.enableJobEligibility !== false,
    enableAdminJobAutofill: src.enableAdminJobAutofill !== false,
    enableAdminExplanationGen: src.enableAdminExplanationGen !== false,
  };
}

async function getAiSettings() {
  if (aiSettingsCache && Date.now() - aiSettingsCache.at < 30 * 1000) {
    return aiSettingsCache.value;
  }
  try {
    const [rows] = await pool.query("SELECT setting_value FROM system_settings WHERE setting_key = 'ai_suite_settings' LIMIT 1");
    let parsed = {};
    if (rows.length > 0 && rows[0].setting_value) {
      try { parsed = JSON.parse(rows[0].setting_value); } catch { parsed = {}; }
    }
    const clean = sanitizeAiSettings(parsed);
    aiSettingsCache = { at: Date.now(), value: clean };
    return clean;
  } catch {
    return { ...DEFAULT_AI_SETTINGS };
  }
}

async function resolveGeminiApiKey() {
  const envKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (envKey) return { key: envKey, source: 'env' };
  try {
    const [rows] = await pool.query("SELECT setting_value FROM system_settings WHERE setting_key = 'gemini_api_key' LIMIT 1");
    const dbKey = rows.length > 0 ? String(rows[0].setting_value || '').trim() : '';
    if (dbKey) return { key: dbKey, source: 'database' };
  } catch { /* ignore */ }
  return { key: '', source: 'none' };
}

function maskApiKey(k) {
  if (!k || k.length < 10) return null;
  return `${k.slice(0, 6)}••••••${k.slice(-4)}`;
}

async function checkStudentAiQuota(email, limit, isAdmin = false) {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const [rows] = await pool.query(
    "SELECT COUNT(*) AS cnt FROM ai_usage_logs WHERE actor_email = ? AND cached = 0 AND COALESCE(quota_exempt, 0) = 0 AND created_at LIKE ?",
    [email, `${todayPrefix}%`]
  );
  const used = Number(rows[0]?.cnt || 0);
  if (isAdmin) {
    return { used, allowed: true, remaining: 999, isAdminBypass: true };
  }
  return { used, allowed: used < limit, remaining: Math.max(0, limit - used), isAdminBypass: false };
}

let lastAiExchangeCapture = { at: 0, req: null, res: null };

async function logAiUsage({ feature, actorEmail, actorRole, model, cached, promptSummary, requestPayload, responsePayload }) {
  try {
    const recent = Date.now() - lastAiExchangeCapture.at < 8000 ? lastAiExchangeCapture : null;
    const reqJson = requestPayload !== undefined
      ? JSON.stringify(requestPayload)
      : (recent?.req ? JSON.stringify(recent.req) : null);
    const resJson = responsePayload !== undefined
      ? JSON.stringify(responsePayload)
      : (recent?.res ? JSON.stringify(recent.res) : null);
    await pool.query(
      'INSERT INTO ai_usage_logs (feature, actor_email, actor_role, model, cached, prompt_summary, request_payload_json, response_payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        feature,
        actorEmail || 'admin',
        actorRole || 'student',
        model || 'gemini-3-flash-preview',
        cached ? 1 : 0,
        String(promptSummary || '').slice(0, 240),
        reqJson ? reqJson.slice(0, 120000) : null,
        resJson ? resJson.slice(0, 120000) : null,
        new Date().toISOString(),
      ]
    );
  } catch { /* non-blocking */ }
}

async function getAiCache(cacheKey, maxAgeMs = null) {
  try {
    const [rows] = await pool.query('SELECT response_json, created_at FROM ai_cache WHERE cache_key = ? LIMIT 1', [cacheKey]);
    if (rows.length === 0) return null;
    if (maxAgeMs) {
      const age = Date.now() - new Date(rows[0].created_at).getTime();
      if (Number.isFinite(age) && age > maxAgeMs) return null;
    }
    pool.query('UPDATE ai_cache SET hit_count = hit_count + 1 WHERE cache_key = ?', [cacheKey]).catch(() => {});
    const parsedCached = JSON.parse(rows[0].response_json);
    lastAiExchangeCapture = { at: Date.now(), req: { cacheKey, source: 'ai_cache' }, res: parsedCached };
    return parsedCached;
  } catch {
    return null;
  }
}

async function setAiCache(cacheKey, feature, model, payload) {
  try {
    await pool.query(
      `INSERT INTO ai_cache (cache_key, feature, response_json, model, hit_count, created_at)
       VALUES (?, ?, ?, ?, 0, ?)
       ON DUPLICATE KEY UPDATE response_json = VALUES(response_json), model = VALUES(model), created_at = VALUES(created_at)`,
      [cacheKey, feature, JSON.stringify(payload), model, new Date().toISOString()]
    );
  } catch { /* non-blocking */ }
}

async function callGeminiJson({ systemInstruction, userPrompt, model, useWebSearch = false }) {
  const { key } = await resolveGeminiApiKey();
  if (!key) {
    const err = new Error('Gemini API key is not configured yet. Admin can add a free key from aistudio.google.com in Admin Studio → AI Studio.');
    err.statusCode = 503;
    throw err;
  }
  const activeModel = model || 'gemini-3-flash-preview';
  const vertexUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(activeModel)}:generateContent?key=${encodeURIComponent(key)}`;
  const aiStudioUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(activeModel)}:generateContent?key=${encodeURIComponent(key)}`;
  const fallbackVertex3 = `https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-3-flash-preview:generateContent?key=${encodeURIComponent(key)}`;
  const endpoints = key.startsWith('AQ.') ? [vertexUrl, fallbackVertex3, aiStudioUrl] : [aiStudioUrl, vertexUrl, fallbackVertex3];
  const buildBody = (withSearch) => JSON.stringify({
    systemInstruction: { parts: [{ text: withSearch ? systemInstruction + "\nIMPORTANT: Return ONLY raw valid JSON with no markdown or commentary." : systemInstruction }] },
    contents: [{ role: "user", parts: [{ text: userPrompt }] }],
    ...(withSearch ? { tools: [{ googleSearch: {} }] } : {}),
    generationConfig: withSearch
      ? { temperature: 0.25 }
      : { temperature: 0.25, responseMimeType: "application/json" },
  });
  let reqBody = buildBody(Boolean(useWebSearch));

  let resp = null;
  let data = {};
  for (const endpoint of endpoints) {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: reqBody,
    });
    data = await resp.json().catch(() => ({}));
    if (resp.ok) break;
    if (resp.status !== 402 && resp.status !== 403 && resp.status !== 404) break;
  }

  // If Google Search grounding failed (e.g. unsupported on key/region), gracefully retry standard JSON mode
  if ((!resp || !resp.ok) && useWebSearch) {
    reqBody = buildBody(false);
    for (const endpoint of endpoints) {
      resp = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: reqBody,
      });
      data = await resp.json().catch(() => ({}));
      if (resp.ok) break;
      if (resp.status !== 402 && resp.status !== 403 && resp.status !== 404) break;
    }
  }

  if (!resp || !resp.ok) {
    const msg = data?.error?.message || `Gemini API returned HTTP ${resp?.status || 500}`;
    const err = new Error(msg);
    err.statusCode = resp?.status === 429 ? 429 : 400;
    throw err;
  }

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const rawText = parts.map((pt) => pt?.text || "").join("").trim();
  if (!rawText) {
    throw new Error("Gemini returned an empty response.");
  }
  const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  let finalParsed;
  try {
    finalParsed = JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      finalParsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    } else {
      throw new Error("Gemini returned non-JSON response.");
    }
  }
  lastAiExchangeCapture = { at: Date.now(), req: { model: activeModel, useWebSearch: Boolean(useWebSearch), userPrompt: String(userPrompt || '').slice(0, 8000) }, res: finalParsed };
  return finalParsed;
}

const aiStudentLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20, message: 'Too many AI requests. Please wait a moment.' });

// Public/Student: Lightweight AI feature flags so UI knows which AI buttons to show
app.get('/api/ai/status', async (req, res) => {
  try {
    const settings = await getAiSettings();
    const { key } = await resolveGeminiApiKey();
    return res.json({
      enabled: settings.enabled && Boolean(key),
      configured: Boolean(key),
      enableQuestionTutor: settings.enabled && settings.enableQuestionTutor,
      enableWeaknessPlan: settings.enabled && settings.enableWeaknessPlan,
      enableJobEligibility: settings.enabled && settings.enableJobEligibility,
      dailyLimitPerStudent: settings.dailyLimitPerStudent,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 1. STUDENT AI: Explain My Mistake / Question Tutor (Cached in MySQL!)
app.post('/api/ai/explain-question', aiStudentLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Please sign in to use AI Question Tutor.' });
  }
  try {
    const settings = await getAiSettings();
    if (!settings.enabled || !settings.enableQuestionTutor) {
      return res.status(403).json({ error: 'AI Question Tutor is currently paused by the administrator.' });
    }

    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === 'admin';
    const questionId = String(req.body?.questionId || '').trim().slice(0, 100);
    const questionText = String(req.body?.questionText || '').trim().slice(0, 1500);
    const options = Array.isArray(req.body?.options) ? req.body.options.slice(0, 6) : [];
    const correctOptionId = String(req.body?.correctOptionId || '').trim().toUpperCase();
    const selectedOptionId = req.body?.selectedOptionId ? String(req.body.selectedOptionId).trim().toUpperCase() : '';
    const language = req.body?.language === 'hi' ? 'hi' : 'en';

    if (!questionText || !correctOptionId) {
      return res.status(400).json({ error: 'Question text and correct answer are required.' });
    }

    const cacheKey = `q_tutor:${questionId || crypto.createHash('md5').update(questionText).digest('hex')}:${selectedOptionId || 'none'}:${language}`;
    const cached = await getAiCache(cacheKey);
    if (cached) {
      await logAiUsage({ feature: 'question_tutor', actorEmail: normEmail, actorRole: 'student', model: settings.model, cached: true, promptSummary: questionText.slice(0, 120) });
      return res.json({ ...cached, cached: true });
    }

    const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
    if (!quota.allowed) {
      return res.status(429).json({ error: `Daily AI limit reached (${settings.dailyLimitPerStudent}/day). Cached explanations remain unlimited.` });
    }

    const optLines = options.map((o) => `(${o.id}) ${o.text}`).join('\n');
    const langInstruction = language === 'hi'
      ? 'Respond in clear, simple Hindi (Devanagari) with standard English LIS technical terms in brackets where helpful.'
      : 'Respond in crisp, clear academic English suitable for UGC NET / KVS Librarian aspirants.';

    const parsed = await callGeminiJson({
      model: settings.model,
      systemInstruction: `You are an expert Library & Information Science (LIS) and UGC NET educator for Evalnium. ${langInstruction} Return STRICT JSON with keys: "whyCorrect" (2-3 crisp sentences), "whyWrong" (1-2 sentences explaining the student's wrong choice or null if they didn't select a wrong option), "keyConcept" (short topic/law/edition name), "memoryTrick" (1 short exam-day mnemonic or tip).`,
      userPrompt: `Question:\n${questionText}\n\nOptions:\n${optLines}\n\nCorrect Answer: ${correctOptionId}\nStudent Selected: ${selectedOptionId || 'Not specified'}`,
    });

    const result = {
      whyCorrect: String(parsed.whyCorrect || '').trim(),
      whyWrong: parsed.whyWrong ? String(parsed.whyWrong).trim() : null,
      keyConcept: String(parsed.keyConcept || 'Core LIS Concept').trim(),
      memoryTrick: String(parsed.memoryTrick || '').trim(),
    };

    await setAiCache(cacheKey, 'question_tutor', settings.model, result);
    await logAiUsage({ feature: 'question_tutor', actorEmail: normEmail, actorRole: 'student', model: settings.model, cached: false, promptSummary: questionText.slice(0, 120) });
    recordAuditLog({
      eventType: 'ai_tutor',
      severity: 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: 'student',
      actionTitle: `AI Question Tutor (${language.toUpperCase()}): ${candidate.name || normEmail}`,
      detailsText: `Question: ${questionText.slice(0, 140)} | Selected: ${selectedOptionId || 'None'} | Correct: ${correctOptionId} | Model: ${settings.model}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ ...result, cached: false });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Shared Helper: Deep Student Time, Subtopic, Repeat-Attempt, Bookmark & Profile Analytics (100% MySQL)
async function buildStudentDeepAnalytics(normEmail, uid = null) {
  const genericSkip = new Set(['general', 'library and information science', 'library science', 'lis', 'ugc net', 'ugc net lis', 'general knowledge']);

  const [[allResults], [mistakeRows], [streakRows], [profileRows], [userRows], [bookmarkRows]] = await Promise.all([
    pool.query(
      'SELECT id, quiz_id, quiz_title, topic, score, max_score, percentage, correct_answers, wrong_answers, skipped_questions, time_spent_seconds, user_answers_json, attempted_at FROM results WHERE LOWER(TRIM(COALESCE(candidate_email, ""))) = ? ORDER BY attempted_at DESC LIMIT 40',
      [normEmail]
    ),
    pool.query(
      'SELECT m.question_id, m.quiz_title, m.status, m.wrong_count, m.question_json, q.subtopic_tags, q.topic FROM user_mistakes m LEFT JOIN questions q ON q.id = m.question_id WHERE LOWER(TRIM(m.candidate_email)) = ? ORDER BY m.wrong_count DESC, m.last_missed_at DESC',
      [normEmail]
    ),
    pool.query(
      'SELECT current_streak, longest_streak, total_qotd_solved, total_qotd_correct FROM user_streaks WHERE LOWER(TRIM(user_email)) = ? LIMIT 1',
      [normEmail]
    ),
    pool.query(
      'SELECT profile_json FROM user_career_profiles WHERE LOWER(TRIM(user_email)) = ? LIMIT 1',
      [normEmail]
    ),
    pool.query(
      'SELECT uid, name, target_exam FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1',
      [normEmail]
    ),
    uid
      ? pool.query('SELECT b.question_id, b.quiz_title, q.subtopic_tags, q.topic FROM bookmarks b LEFT JOIN questions q ON q.id = b.question_id WHERE b.uid = ? ORDER BY b.bookmarked_at DESC LIMIT 100', [uid])
      : pool.query('SELECT b.question_id, b.quiz_title, q.subtopic_tags, q.topic FROM bookmarks b INNER JOIN users u ON u.uid = b.uid LEFT JOIN questions q ON q.id = b.question_id WHERE LOWER(TRIM(u.email)) = ? ORDER BY b.bookmarked_at DESC LIMIT 100', [normEmail]),
  ]);

  const subjectMap = new Map();
  const repeatMap = new Map();
  const qIdSet = new Set();
  const parsedAnswersByResult = [];

  for (const r of allResults) {
    const subj = String(r.topic || 'Library and Information Science').trim() || 'Library and Information Science';
    if (!subjectMap.has(subj)) {
      subjectMap.set(subj, { subject: subj, attempts: 0, totalPct: 0, totalSeconds: 0 });
    }
    const se = subjectMap.get(subj);
    se.attempts += 1;
    se.totalPct += Number(r.percentage || 0);
    se.totalSeconds += Math.max(0, Number(r.time_spent_seconds || 0));

    const qKey = String(r.quiz_id || r.quiz_title || '');
    if (qKey) {
      if (!repeatMap.has(qKey)) {
        repeatMap.set(qKey, { quizTitle: r.quiz_title, attempts: [] });
      }
      repeatMap.get(qKey).attempts.push({ pct: Number(r.percentage || 0), at: r.attempted_at });
    }

    if (r.user_answers_json && parsedAnswersByResult.length < 25) {
      try {
        const ansObj = typeof r.user_answers_json === 'string' ? JSON.parse(r.user_answers_json) : r.user_answers_json;
        if (ansObj && typeof ansObj === 'object') {
          const entries = Object.entries(ansObj);
          if (entries.length > 0) {
            parsedAnswersByResult.push({ result: r, entries });
            for (const [qid] of entries) qIdSet.add(String(qid));
          }
        }
      } catch { /* ignore */ }
    }
  }

  const subjectBreakdown = Array.from(subjectMap.values()).map((s) => ({
    subject: s.subject,
    attempts: s.attempts,
    avgPct: s.attempts > 0 ? Math.round(s.totalPct / s.attempts) : 0,
    totalSeconds: s.totalSeconds,
  })).sort((a, b) => b.attempts - a.attempts);

  const repeatExamStats = Array.from(repeatMap.values())
    .filter((x) => x.attempts.length >= 2)
    .map((x) => {
      const sorted = [...x.attempts].sort((a, b) => String(a.at).localeCompare(String(b.at)));
      const firstPct = Math.round(sorted[0].pct);
      const latestPct = Math.round(sorted[sorted.length - 1].pct);
      return {
        quizTitle: x.quizTitle,
        attemptCount: sorted.length,
        firstPct,
        latestPct,
        deltaPct: latestPct - firstPct,
      };
    })
    .sort((a, b) => b.attemptCount - a.attemptCount)
    .slice(0, 10);

  const qMetaMap = new Map();
  const allQIds = Array.from(qIdSet);
  if (allQIds.length > 0) {
    for (let i = 0; i < allQIds.length; i += 400) {
      const chunk = allQIds.slice(i, i + 400);
      const [qRows] = await pool.query(
        'SELECT id, question_english, question_text, topic, subtopic_tags, correct_option_id FROM questions WHERE id IN (?)',
        [chunk]
      );
      for (const qr of qRows) qMetaMap.set(String(qr.id), qr);
    }
  }

  const subtopicTimeMap = new Map();
  const subjectTimeMap = new Map();
  const slowestList = [];
  let totalMarkedForReview = 0;
  let markedWrongCount = 0;
  let markedCorrectCount = 0;

  for (const { result, entries } of parsedAnswersByResult) {
    for (const [qid, ans] of entries) {
      if (!ans || typeof ans !== 'object') continue;
      const secs = Math.min(600, Math.max(0, Math.round(Number(ans.timeSpentSeconds || 0))));
      const qm = qMetaMap.get(String(qid));
      const selected = ans.selectedOptionId ? String(ans.selectedOptionId).trim().toUpperCase() : null;
      const correctOpt = qm?.correct_option_id ? String(qm.correct_option_id).trim().toUpperCase() : null;
      const status = !selected ? 'skipped' : (correctOpt && selected === correctOpt ? 'correct' : 'wrong');

      if (ans.isMarkedForReview) {
        totalMarkedForReview += 1;
        if (status === 'correct') markedCorrectCount += 1;
        else markedWrongCount += 1;
      }

      const rawTags = String(qm?.subtopic_tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !genericSkip.has(t.toLowerCase()));
      const primaryTags = rawTags.slice(0, 2);
      const fallbackTopic = String(qm?.topic || result.topic || 'LIS').trim();

      const subjName = String(result.topic || qm?.topic || 'Library and Information Science').trim();
      if (!subjectTimeMap.has(subjName)) {
        subjectTimeMap.set(subjName, { subject: subjName, totalSeconds: 0, questionCount: 0, correctCount: 0, wrongCount: 0, skippedCount: 0 });
      }
      const stm = subjectTimeMap.get(subjName);
      stm.totalSeconds += secs;
      stm.questionCount += 1;
      if (status === 'correct') stm.correctCount += 1;
      else if (status === 'wrong') stm.wrongCount += 1;
      else stm.skippedCount += 1;

      const tagsToCredit = primaryTags.length > 0 ? primaryTags : (!genericSkip.has(fallbackTopic.toLowerCase()) ? [fallbackTopic] : []);
      for (const tag of tagsToCredit) {
        const tk = tag.toLowerCase();
        if (!subtopicTimeMap.has(tk)) {
          subtopicTimeMap.set(tk, { subtopic: tag, totalSeconds: 0, questionCount: 0, correctCount: 0, wrongCount: 0, skippedCount: 0 });
        }
        const entry = subtopicTimeMap.get(tk);
        entry.totalSeconds += secs;
        entry.questionCount += 1;
        if (status === 'correct') entry.correctCount += 1;
        else if (status === 'wrong') entry.wrongCount += 1;
        else entry.skippedCount += 1;
      }

      if (secs >= 15 && qm) {
        slowestList.push({
          questionId: String(qid),
          questionText: String(qm.question_english || qm.question_text || '').replace(/\s+/g, ' ').trim().slice(0, 180),
          quizTitle: String(result.quiz_title || 'Mock Test'),
          subtopic: primaryTags[0] || fallbackTopic,
          timeSpentSeconds: secs,
          status,
          markedForReview: Boolean(ans.isMarkedForReview),
          attemptedAt: result.attempted_at,
        });
      }
    }
  }

  const subtopicTimeStats = Array.from(subtopicTimeMap.values())
    .map((s) => {
      const avgSeconds = s.questionCount > 0 ? Math.round(s.totalSeconds / s.questionCount) : 0;
      const attempted = s.correctCount + s.wrongCount;
      const accuracyPct = attempted > 0 ? Math.round((s.correctCount / attempted) * 100) : 0;
      const speedTag = avgSeconds > 65 ? 'Slow' : avgSeconds >= 25 ? 'Optimal' : 'Fast';
      return { ...s, avgSeconds, accuracyPct, speedTag };
    })
    .sort((a, b) => b.totalSeconds - a.totalSeconds || b.avgSeconds - a.avgSeconds);

  const subjectTimeStats = Array.from(subjectTimeMap.values())
    .map((s) => {
      const avgSeconds = s.questionCount > 0 ? Math.round(s.totalSeconds / s.questionCount) : 0;
      const attempted = s.correctCount + s.wrongCount;
      const accuracyPct = attempted > 0 ? Math.round((s.correctCount / attempted) * 100) : 0;
      return { ...s, avgSeconds, accuracyPct };
    })
    .sort((a, b) => b.totalSeconds - a.totalSeconds);

  const slowestByQ = new Map();
  for (const item of slowestList) {
    const prev = slowestByQ.get(item.questionId);
    if (!prev || item.timeSpentSeconds > prev.timeSpentSeconds) {
      slowestByQ.set(item.questionId, item);
    }
  }
  const slowestQuestions = Array.from(slowestByQ.values())
    .sort((a, b) => b.timeSpentSeconds - a.timeSpentSeconds)
    .slice(0, 30);

  const subWeakMap = new Map();
  let activeMistakeCount = 0;
  let masteredMistakeCount = 0;
  for (const r of mistakeRows) {
    if (r.status === 'mastered') masteredMistakeCount += 1;
    else activeMistakeCount += 1;
    const rawTags = String(r.subtopic_tags || '')
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !genericSkip.has(t.toLowerCase()));
    const primaryTags = rawTags.slice(0, 2);
    if (primaryTags.length === 0 && r.topic && !genericSkip.has(String(r.topic).toLowerCase().trim())) {
      primaryTags.push(String(r.topic).trim());
    }
    for (const tag of primaryTags) {
      const k = tag.toLowerCase();
      if (!subWeakMap.has(k)) {
        subWeakMap.set(k, { tag, activeCount: 0, masteredCount: 0, totalWrongCount: 0 });
      }
      const entry = subWeakMap.get(k);
      if (r.status === 'mastered') entry.masteredCount += 1;
      else entry.activeCount += 1;
      entry.totalWrongCount += Math.max(1, Number(r.wrong_count || 1));
    }
  }
  const allWeakSubtopics = Array.from(subWeakMap.values())
    .map((s) => {
      const total = s.activeCount + s.masteredCount;
      const tStat = subtopicTimeMap.get(s.tag.toLowerCase());
      const avgSeconds = tStat && tStat.questionCount > 0 ? Math.round(tStat.totalSeconds / tStat.questionCount) : 0;
      return {
        ...s,
        recoveryPct: total > 0 ? Math.round((s.masteredCount / total) * 100) : 0,
        avgSeconds,
        totalSeconds: tStat ? tStat.totalSeconds : 0,
      };
    })
    .sort((a, b) => b.activeCount - a.activeCount || b.totalWrongCount - a.totalWrongCount);

  const bmMap = new Map();
  for (const b of bookmarkRows) {
    const rawTags = String(b.subtopic_tags || '')
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !genericSkip.has(t.toLowerCase()));
    for (const tag of rawTags.slice(0, 2)) {
      const k = tag.toLowerCase();
      if (!bmMap.has(k)) bmMap.set(k, { subtopic: tag, count: 0 });
      bmMap.get(k).count += 1;
    }
  }
  const bookmarkedSubtopics = Array.from(bmMap.values()).sort((a, b) => b.count - a.count).slice(0, 15);

  let careerProfile = null;
  if (profileRows[0]?.profile_json) {
    try { careerProfile = JSON.parse(profileRows[0].profile_json); } catch {}
  }

  return {
    totalAttempts: allResults.length,
    recentResults: allResults.slice(0, 12),
    subjectBreakdown,
    repeatExamStats,
    subjectTimeStats,
    subtopicTimeStats,
    slowestQuestions,
    reviewPattern: { totalMarkedForReview, markedWrongCount, markedCorrectCount },
    allWeakSubtopics,
    activeMistakeCount,
    masteredMistakeCount,
    topMistakes: mistakeRows.filter((m) => m.status !== 'mastered').slice(0, 20),
    bookmarkedCount: bookmarkRows.length,
    bookmarkedSubtopics,
    streak: streakRows[0] || { current_streak: 0, longest_streak: 0, total_qotd_solved: 0, total_qotd_correct: 0 },
    careerProfile,
    targetExam: userRows[0]?.target_exam || 'UGC NET / JRF (LIS)',
  };
}

// 2A. STUDENT AI: Study Plan Eligibility, Cooldown & Dynamic Subtopic Meta
app.get('/api/ai/study-plan/meta', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === 'admin';
    const [settings, [cntRows], [cacheRows], [subRows]] = await Promise.all([
      getAiSettings(),
      pool.query('SELECT COUNT(*) AS cnt FROM results WHERE LOWER(TRIM(COALESCE(candidate_email, ""))) = ?', [normEmail]),
      pool.query('SELECT response_json, created_at FROM ai_cache WHERE cache_key = ? LIMIT 1', [`study_plan:${normEmail}`]),
      pool.query(
        'SELECT q.subtopic_tags FROM user_mistakes m LEFT JOIN questions q ON q.id = m.question_id WHERE LOWER(TRIM(m.candidate_email)) = ? AND m.status = "active"',
        [normEmail]
      ),
    ]);

    const completedExams = Number(cntRows[0]?.cnt || 0);
    const minExamsRequired = settings.minExamsForStudyPlan;
    const unlocked = isAdmin || completedExams >= minExamsRequired;

    const genericSkip = new Set(['general', 'library and information science', 'library science', 'lis', 'ugc net', 'ugc net lis', 'general knowledge']);
    const uniqSub = new Set();
    for (const r of subRows) {
      String(r.subtopic_tags || '').split(',').map((t) => t.trim()).filter((t) => t.length >= 2 && !genericSkip.has(t.toLowerCase())).slice(0, 2).forEach((t) => uniqSub.add(t.toLowerCase()));
    }
    const availableWeakSubtopics = uniqSub.size;

    let canRefresh = unlocked;
    let refreshBlockedReason = null;
    let hoursUntilRefresh = 0;
    let newExamsSinceLastPlan = completedExams;

    if (cacheRows[0]?.response_json && !isAdmin) {
      let cachedObj = {};
      try { cachedObj = JSON.parse(cacheRows[0].response_json); } catch {}
      const genAtMs = new Date(cachedObj.generatedAt || cacheRows[0].created_at || 0).getTime();
      const prevAttempts = Number(cachedObj.attemptsAtGeneration ?? 0);
      newExamsSinceLastPlan = Math.max(0, completedExams - prevAttempts);
      const elapsedHrs = Number.isFinite(genAtMs) && genAtMs > 0 ? (Date.now() - genAtMs) / (1000 * 60 * 60) : 999;

      if (settings.studyPlanCooldownHours > 0 && elapsedHrs < settings.studyPlanCooldownHours) {
        hoursUntilRefresh = Math.max(1, Math.ceil(settings.studyPlanCooldownHours - elapsedHrs));
        canRefresh = false;
        refreshBlockedReason = `Refresh available in ${hoursUntilRefresh}h (cooldown: ${settings.studyPlanCooldownHours}h).`;
      } else if (settings.studyPlanMinNewExamsForRefresh > 0 && newExamsSinceLastPlan < settings.studyPlanMinNewExamsForRefresh) {
        canRefresh = false;
        const needMore = settings.studyPlanMinNewExamsForRefresh - newExamsSinceLastPlan;
        refreshBlockedReason = `Complete ${needMore} new exam${needMore === 1 ? '' : 's'} before refreshing your plan.`;
      }
    }

    return res.json({
      enabled: Boolean(settings.enabled && settings.enableWeaknessPlan),
      completedExams,
      minExamsRequired,
      unlocked,
      maxPlanDays: settings.maxStudyPlanDays,
      maxSubtopicsCap: settings.maxStudyPlanSubtopics,
      availableWeakSubtopics,
      cooldownHours: settings.studyPlanCooldownHours,
      minNewExamsForRefresh: settings.studyPlanMinNewExamsForRefresh,
      canRefresh,
      refreshBlockedReason,
      hoursUntilRefresh,
      newExamsSinceLastPlan,
      isAdminBypass: isAdmin,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2A-2. STUDENT AI: Toggle Daily Plan Progress Checkboxes (100% MySQL, Zero AI Cost)
app.post('/api/ai/study-plan/progress', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const dayLabel = String(req.body?.day || '').trim().slice(0, 40);
    if (!dayLabel) return res.status(400).json({ error: 'Day label required.' });

    const cacheKey = `study_plan:${normEmail}`;
    const [rows] = await pool.query('SELECT response_json FROM ai_cache WHERE cache_key = ? LIMIT 1', [cacheKey]);
    if (rows.length === 0 || !rows[0].response_json) {
      return res.status(404).json({ error: 'No saved study plan found.' });
    }
    const planObj = JSON.parse(rows[0].response_json);
    const current = Array.isArray(planObj.completedDays) ? planObj.completedDays.map(String) : [];
    const exists = current.includes(dayLabel);
    planObj.completedDays = exists ? current.filter((d) => d !== dayLabel) : [...current, dayLabel];

    await pool.query('UPDATE ai_cache SET response_json = ? WHERE cache_key = ?', [JSON.stringify(planObj), cacheKey]);
    return res.json({ success: true, completedDays: planObj.completedDays });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2. STUDENT AI: Deep 9-Signal Personalized Weakness Diagnosis & Flexible-Day Study Plan
app.post('/api/ai/study-plan', aiStudentLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Please sign in to generate your AI Study Plan.' });
  }
  try {
    const settings = await getAiSettings();
    if (!settings.enabled || !settings.enableWeaknessPlan) {
      return res.status(403).json({ error: 'AI Study Plan is currently paused by the administrator.' });
    }

    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === 'admin';
    const forceRefresh = req.body?.force === true;
    const requestedDays = Math.min(settings.maxStudyPlanDays || 30, Math.max(3, Math.round(Number(req.body?.planDays) || 7)));
    const requestedSubtopics = Math.min(settings.maxStudyPlanSubtopics || 20, Math.max(3, Math.round(Number(req.body?.subtopicCount) || settings.maxStudyPlanSubtopics || 20)));
    const cacheKey = `study_plan:${normEmail}`;

    const deep = await buildStudentDeepAnalytics(normEmail, candidate.uid || null);

    if (!isAdmin && settings.minExamsForStudyPlan > 0 && deep.totalAttempts < settings.minExamsForStudyPlan) {
      return res.status(403).json({
        code: 'MIN_EXAMS_REQUIRED',
        error: `Complete at least ${settings.minExamsForStudyPlan} mock tests first so AI has enough real data to diagnose your weak subtopics (${deep.totalAttempts}/${settings.minExamsForStudyPlan} completed).`,
      });
    }
    if (deep.totalAttempts === 0 && deep.activeMistakeCount === 0) {
      return res.status(400).json({ error: 'Attempt at least 1 mock test first so AI can diagnose your strengths and weak areas.' });
    }

    const [existingCacheRows] = await pool.query('SELECT response_json, created_at FROM ai_cache WHERE cache_key = ? LIMIT 1', [cacheKey]);
    if (existingCacheRows[0]?.response_json) {
      let cachedPlan = null;
      try { cachedPlan = JSON.parse(existingCacheRows[0].response_json); } catch {}
      if (cachedPlan) {
        if (!forceRefresh && Number(cachedPlan.planDays || 7) === requestedDays) {
          await logAiUsage({ feature: 'study_plan', actorEmail: normEmail, actorRole: isAdmin ? 'admin' : 'student', model: settings.model, cached: true, promptSummary: `${requestedDays}-Day Personalized Study Plan` });
          return res.json({ ...cachedPlan, cached: true });
        }
        if (forceRefresh && !isAdmin) {
          const genAtMs = new Date(cachedPlan.generatedAt || existingCacheRows[0].created_at || 0).getTime();
          const elapsedHrs = Number.isFinite(genAtMs) && genAtMs > 0 ? (Date.now() - genAtMs) / (1000 * 60 * 60) : 999;
          const newExams = Math.max(0, deep.totalAttempts - Number(cachedPlan.attemptsAtGeneration ?? 0));
          if (settings.studyPlanCooldownHours > 0 && elapsedHrs < settings.studyPlanCooldownHours) {
            const hrsLeft = Math.max(1, Math.ceil(settings.studyPlanCooldownHours - elapsedHrs));
            return res.status(429).json({ error: `Study plan refresh cooldown active. Next refresh available in ${hrsLeft}h (saved plan remains accessible below).` });
          }
          if (settings.studyPlanMinNewExamsForRefresh > 0 && newExams < settings.studyPlanMinNewExamsForRefresh) {
            const needMore = settings.studyPlanMinNewExamsForRefresh - newExams;
            return res.status(429).json({ error: `Complete at least ${needMore} more new mock exam${needMore === 1 ? '' : 's'} before regenerating your study plan.` });
          }
        }
      }
    }

    const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
    if (!quota.allowed) {
      return res.status(429).json({ error: `Daily AI limit reached (${settings.dailyLimitPerStudent}/day). Try again tomorrow.` });
    }

    const activeWeakSubtopics = deep.allWeakSubtopics.filter((s) => s.activeCount > 0);
    const effectiveSubtopicCount = Math.min(requestedSubtopics, activeWeakSubtopics.length);
    const selectedWeakSubtopics = activeWeakSubtopics.slice(0, effectiveSubtopicCount);
    const masteredSubtopics = deep.allWeakSubtopics.filter((s) => s.masteredCount > 0).slice(0, 8);

    const subjectSummary = deep.subjectBreakdown.map((s) => `- ${s.subject}: ${s.attempts} exams, avg ${s.avgPct}%, total time ${Math.round(s.totalSeconds / 60)}m`).join('\n');
    const repeatSummary = deep.repeatExamStats.map((r) => `- ${r.quizTitle}: attempted ${r.attemptCount}x (${r.firstPct}% -> ${r.latestPct}%, delta ${r.deltaPct >= 0 ? '+' : ''}${r.deltaPct}%)`).join('\n');
    const weakSubSummary = selectedWeakSubtopics.map((s) => `- ${s.tag}: ${s.activeCount} active weak Qs (${s.totalWrongCount}x missed, ${s.masteredCount} mastered${s.avgSeconds > 0 ? `, avg ${s.avgSeconds}s/Q` : ''})`).join('\n');
    const slowSubSummary = deep.subtopicTimeStats.slice(0, 10).map((s) => `- ${s.subtopic}: avg ${s.avgSeconds}s/Q (${s.speedTag}), total ${Math.round(s.totalSeconds / 60)}m across ${s.questionCount} Qs, accuracy ${s.accuracyPct}%`).join('\n');
    const slowQSummary = deep.slowestQuestions.slice(0, 8).map((q) => `- [${q.timeSpentSeconds}s | ${q.status} | ${q.subtopic}] ${q.questionText.slice(0, 110)}`).join('\n');
    const bookmarkSummary = deep.bookmarkedSubtopics.slice(0, 8).map((b) => `${b.subtopic} (${b.count})`).join(', ');
    const resultSummary = deep.recentResults.slice(0, 10).map((r) => `- ${r.quiz_title} (${r.topic || 'LIS'}): ${r.percentage}% (${r.correct_answers}C / ${r.wrong_answers}W / ${r.skipped_questions}S, ${Math.round(Number(r.time_spent_seconds || 0) / 60)}m)`).join('\n');
    const profileLine = deep.careerProfile
      ? `${deep.careerProfile.degree || 'MLIS'} | ${deep.careerProfile.marksDivision || ''} | NET: ${deep.careerProfile.hasNet ? 'Yes' : 'No'} | Exp: ${deep.careerProfile.experienceYears || '0'} yrs | Skills: ${(deep.careerProfile.skills || []).join(', ') || 'Standard LIS'}`
      : 'Not saved yet';

    const sylSummary = await computeStudentSyllabusSummary(deep.subtopicTimeStats, deep.allWeakSubtopics, deep.targetExam);
    const sylStrongText = sylSummary.strongestUnits.length > 0
      ? sylSummary.strongestUnits.map((u) => `${u.code}: ${u.title} (${u.accuracyPct}% acc, ${u.practicedCount} Qs)`).join('; ')
      : 'None yet';
    const sylWeakText = sylSummary.weakestUnits.length > 0
      ? sylSummary.weakestUnits.map((u) => `${u.code}: ${u.title} (${u.accuracyPct}% acc, ${u.practicedCount} Qs, ${u.activeWeak} active weak)`).join('; ')
      : 'None yet';

    const parsed = await callGeminiJson({
      model: settings.model,
      systemInstruction: `You are a senior UGC NET LIS (Code 59), KVS/NVS/DSSSB & IIT/NIT Librarian Recruitment mentor.
CRITICAL AUTHENTICITY RULE: Ground EVERY insight strictly in the student's real subtopic miss counts, per-question time-spent data, bookmarked subtopics, repeat-attempt trends, and qualification below. Never give generic advice like "study more" — reference exact LIS subtopics, standards, years, schedules, or speed traps (e.g., if a subtopic has >65s/Q and low accuracy, call out the time-trap!).
Return STRICT JSON with keys:
- "summary": 2-3 sharp, data-backed sentences citing their real subtopics, speed pattern, and target exam
- "strengths": array of 2-4 concise data-backed strengths (e.g., improving repeat scores, fast accuracy, mastered subtopics)
- "weakTopics": array of up to ${Math.min(10, Math.max(3, effectiveSubtopicCount))} exact weak LIS subtopic names from their data
- "timeInsights": array of 2-3 crisp time-management & exam-strategy findings from their per-question time & mark-for-review data
- "sevenDayPlan": array of EXACTLY ${requestedDays} day objects each with "day" ("Day 1".."Day ${requestedDays}"), "focus" (specific LIS subtopic), and "action" (concrete 1-2 sentence study + timed practice task tailored to their qualification & weak/slow areas).`,
      userPrompt: `Student: ${candidate.name || 'Aspirant'}
Target Exam: ${deep.targetExam}
Qualification Profile: ${profileLine}
Mistake Notebook: ${deep.activeMistakeCount} active wrong Qs, ${deep.masteredMistakeCount} mastered
Bookmarks Saved: ${deep.bookmarkedCount} questions | Top Bookmarked Subtopics: ${bookmarkSummary || 'None'}
Marked for Review Pattern: ${deep.reviewPattern.totalMarkedForReview} flagged (${deep.reviewPattern.markedCorrectCount} correct, ${deep.reviewPattern.markedWrongCount} wrong/skipped)
Daily Streak: ${Number(deep.streak.current_streak || 0)} days (${Number(deep.streak.total_qotd_correct || 0)}/${Number(deep.streak.total_qotd_solved || 0)} QOTD correct)

1. Broader Subjects Attempted:
${subjectSummary || 'None'}

2. Repeat Exam Progression (Same Paper Retaken):
${repeatSummary || 'No papers retaken yet'}

3. Top ${selectedWeakSubtopics.length} Weak LIS Subtopics (Exact Miss Counts & Avg Speed):
${weakSubSummary || 'None'}

4. Mastered Subtopics:
${masteredSubtopics.map((s) => `${s.tag} (${s.masteredCount} mastered)`).join(', ') || 'None yet'}

5. Time Spent by LIS Subtopic (Avg Seconds/Q & Accuracy):
${slowSubSummary || 'Not enough timed data yet'}

6. Slowest / Time-Trap Questions:
${slowQSummary || 'None'}

7. Recent Exam Attempts:
${resultSummary || 'None'}

8. Official Syllabus Unit Mastery (${sylSummary.examLabel}):
- Strongest Units: ${sylStrongText}
- Weakest Units (Prioritize these official units in the day-by-day plan): ${sylWeakText}`,
    });

    const nowIso = new Date().toISOString();
    const result = {
      summary: String(parsed.summary || '').trim(),
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(String).slice(0, 6) : [],
      weakTopics: Array.isArray(parsed.weakTopics) ? parsed.weakTopics.map(String).slice(0, 12) : selectedWeakSubtopics.slice(0, 6).map((s) => s.tag),
      timeInsights: Array.isArray(parsed.timeInsights) ? parsed.timeInsights.map(String).slice(0, 4) : [],
      planDays: requestedDays,
      subtopicsAnalyzed: selectedWeakSubtopics.length,
      completedDays: [],
      generatedAt: nowIso,
      attemptsAtGeneration: deep.totalAttempts,
      sevenDayPlan: Array.isArray(parsed.sevenDayPlan)
        ? parsed.sevenDayPlan.slice(0, requestedDays).map((d, i) => ({
            day: String(d?.day || `Day ${i + 1}`),
            focus: String(d?.focus || ''),
            action: String(d?.action || ''),
          }))
        : [],
    };

    await setAiCache(cacheKey, 'study_plan', settings.model, result);
    await logAiUsage({
      feature: 'study_plan',
      actorEmail: normEmail,
      actorRole: isAdmin ? 'admin' : 'student',
      model: settings.model,
      cached: false,
      promptSummary: `${requestedDays}-Day Plan (${deep.totalAttempts} exams, ${selectedWeakSubtopics.length} subtopics)`,
      requestPayload: { requestedDays, subtopicsAnalyzed: selectedWeakSubtopics.length, targetExam: deep.targetExam, subjects: deep.subjectBreakdown.length },
      responsePayload: result,
    });
    recordAuditLog({
      eventType: 'ai_study_plan',
      severity: 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: isAdmin ? 'admin' : 'student',
      actionTitle: `AI ${requestedDays}-Day Study Plan Generated: ${candidate.name || normEmail}`,
      detailsText: `Analyzed ${deep.totalAttempts} exams, ${selectedWeakSubtopics.length} weak subtopics, ${deep.slowestQuestions.length} timed Qs & ${deep.bookmarkedCount} bookmarks.`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ ...result, cached: false });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// 2D. STUDENT DASHBOARD: Deep Per-Question, Subject & Subtopic Time Analytics (100% MySQL, Zero AI Cost)
app.get('/api/dashboard/time-analytics', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const [settings, deep] = await Promise.all([
      getAiSettings(),
      buildStudentDeepAnalytics(normEmail, candidate.uid || null),
    ]);
    return res.json({
      subjectTimeStats: deep.subjectTimeStats,
      subtopicTimeStats: deep.subtopicTimeStats,
      slowestQuestions: deep.slowestQuestions,
      reviewPattern: deep.reviewPattern,
      bookmarkedSubtopics: deep.bookmarkedSubtopics,
      bookmarkedCount: deep.bookmarkedCount,
      repeatExamStats: deep.repeatExamStats,
      dashboardSubtopicPreviewCount: settings.dashboardSubtopicPreviewCount || 10,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2E. PUBLIC ANALYTICS: PYQ Subtopic Weightage Analyzer (100% MySQL, 5-min memory cache, Zero AI Cost)
let pyqWeightageCache = { at: 0, payload: null };
app.get('/api/analytics/pyq-weightage', async (req, res) => {
  try {
    if (pyqWeightageCache.payload && Date.now() - pyqWeightageCache.at < 5 * 60 * 1000) {
      return res.json(pyqWeightageCache.payload);
    }
    const [rows] = await pool.query(
      "SELECT q.subtopic_tags, q.topic FROM questions q INNER JOIN quizzes qz ON qz.id = q.quiz_id WHERE qz.is_published = 1 AND q.subtopic_tags IS NOT NULL AND q.subtopic_tags != ''"
    );
    const genericSkip = new Set(['general', 'library and information science', 'library science', 'lis', 'ugc net', 'ugc net lis', 'general knowledge']);
    const counts = new Map();
    const display = new Map();
    for (const r of rows) {
      const tags = String(r.subtopic_tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !genericSkip.has(t.toLowerCase()));
      const uniq = new Set();
      for (const t of tags.slice(0, 3)) {
        const k = t.toLowerCase();
        if (uniq.has(k)) continue;
        uniq.add(k);
        counts.set(k, (counts.get(k) || 0) + 1);
        if (!display.has(k)) display.set(k, t);
      }
    }
    const totalTaggedQuestions = rows.length;
    const subtopics = Array.from(counts.entries())
      .map(([k, count]) => ({
        subtopic: display.get(k) || k,
        count,
        sharePct: totalTaggedQuestions > 0 ? Math.round((count / totalTaggedQuestions) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const payload = { totalTaggedQuestions, totalSubtopics: subtopics.length, subtopics };
    pyqWeightageCache = { at: Date.now(), payload };
    return res.json(payload);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2F. STUDENT: Record Completed Custom Topic Practice / PYQ Weightage Drill (Saved to Student Attempt History + Admin Audit Log!)
app.post('/api/ai/topic-quiz/complete', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const topic = String(req.body?.topic || 'LIS Topic').trim().slice(0, 120);
    const source = String(req.body?.source || 'topic_search').trim().slice(0, 40);
    const totalCount = Math.max(1, Math.min(50, Math.round(Number(req.body?.totalCount) || 10)));
    const correctCount = Math.max(0, Math.min(totalCount, Math.round(Number(req.body?.correctCount) || 0)));
    const wrongCount = Math.max(0, Math.min(totalCount, Math.round(Number(req.body?.wrongCount) || 0)));
    const skippedCount = Math.max(0, totalCount - correctCount - wrongCount);
    const bankCount = Math.max(0, Math.round(Number(req.body?.bankCount) || 0));
    const aiCount = Math.max(0, Math.round(Number(req.body?.aiCount) || 0));
    const timeSpentSeconds = Math.max(0, Math.min(7200, Math.round(Number(req.body?.timeSpentSeconds) || 0)));
    const percentage = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
    const nowIso = new Date().toISOString();
    const attemptId = `td_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const quizId = `topic_drill:${topic.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48)}`;
    const quizTitle = `Topic Practice: ${topic}`;

    await pool.query(
      `INSERT INTO results (id, quiz_id, quiz_title, candidate_name, candidate_email, topic, score, max_score, percentage, passed, time_spent_seconds, correct_answers, wrong_answers, skipped_questions, user_answers_json, attempted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      [
        attemptId,
        quizId,
        quizTitle,
        String(candidate.name || 'Student').slice(0, 160),
        normEmail,
        topic,
        correctCount,
        totalCount,
        percentage,
        timeSpentSeconds,
        correctCount,
        wrongCount,
        skippedCount,
        JSON.stringify({ _type: 'topic_practice', source, bankCount, aiCount }),
        nowIso,
      ]
    );

    recordAuditLog({
      eventType: 'topic_practice_completed',
      severity: 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: candidate.role === 'admin' ? 'admin' : 'student',
      actionTitle: `Topic Practice Completed ("${topic}"): ${correctCount}/${totalCount} (${percentage}%)`,
      detailsText: `Source: ${source} | Bank Qs: ${bankCount}, AI Qs: ${aiCount} | Correct: ${correctCount}, Wrong: ${wrongCount}, Skipped: ${skippedCount} | Time: ${timeSpentSeconds}s`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true, attemptId, percentage });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2G. STUDENT DASHBOARD: 365-Day / Multi-Year GitHub-Style Study Consistency Heatmap + Per-Day Activity Breakdown
app.get('/api/dashboard/activity-heatmap', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const [[resRows], [qotdRows], [mpRows]] = await Promise.all([
      pool.query(
        'SELECT LEFT(attempted_at, 10) AS d, quiz_id, quiz_title, score, max_score, percentage FROM results WHERE LOWER(TRIM(COALESCE(candidate_email, ""))) = ? ORDER BY attempted_at DESC LIMIT 2000',
        [normEmail]
      ),
      pool.query(
        'SELECT scheduled_date AS d, is_correct FROM qotd_responses WHERE LOWER(TRIM(user_email)) = ? ORDER BY scheduled_date DESC LIMIT 2000',
        [normEmail]
      ),
      pool.query(
        'SELECT LEFT(completed_at, 10) AS d, total_questions, correct_count, mastered_count FROM mistake_retest_sessions WHERE LOWER(TRIM(candidate_email)) = ? ORDER BY completed_at DESC LIMIT 1000',
        [normEmail]
      ).catch(() => [[]]),
    ]);

    const dayMap = {};
    const detailsMap = {};
    const yearsSet = new Set([new Date().getFullYear()]);
    const ensureDay = (rawD) => {
      const key = String(rawD || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
      const yr = Number(key.slice(0, 4));
      if (yr >= 2020 && yr <= 2100) yearsSet.add(yr);
      if (!detailsMap[key]) {
        detailsMap[key] = { exams: 0, topicDrills: 0, qotd: 0, mistakes: 0, items: [] };
      }
      return key;
    };

    for (const r of resRows) {
      const key = ensureDay(r.d);
      if (!key) continue;
      dayMap[key] = (dayMap[key] || 0) + 1;
      const isTopicDrill = String(r.quiz_id || '').startsWith('topic_practice_');
      if (isTopicDrill) {
        detailsMap[key].topicDrills += 1;
      } else {
        detailsMap[key].exams += 1;
      }
      if (detailsMap[key].items.length < 15) {
        detailsMap[key].items.push({
          type: isTopicDrill ? 'topic_drill' : 'exam',
          title: String(r.quiz_title || (isTopicDrill ? 'Topic Practice Drill' : 'Mock Test')),
          meta: `${Math.round(Number(r.percentage || 0))}% (${Number(r.score || 0)}/${Number(r.max_score || 0)})`,
        });
      }
    }

    const qotdByDay = {};
    for (const r of qotdRows) {
      const key = ensureDay(r.d);
      if (!key) continue;
      dayMap[key] = (dayMap[key] || 0) + 1;
      detailsMap[key].qotd += 1;
      if (!qotdByDay[key]) qotdByDay[key] = { total: 0, correct: 0 };
      qotdByDay[key].total += 1;
      if (Number(r.is_correct) === 1) qotdByDay[key].correct += 1;
    }
    for (const [key, qInfo] of Object.entries(qotdByDay)) {
      if (detailsMap[key] && detailsMap[key].items.length < 15) {
        detailsMap[key].items.push({
          type: 'qotd',
          title: `Daily LIS Question (${qInfo.total} answered)`,
          meta: `${qInfo.correct}/${qInfo.total} correct`,
        });
      }
    }

    for (const r of mpRows) {
      const key = ensureDay(r.d);
      if (!key) continue;
      dayMap[key] = (dayMap[key] || 0) + 1;
      detailsMap[key].mistakes += 1;
      if (detailsMap[key].items.length < 15) {
        detailsMap[key].items.push({
          type: 'mistake_review',
          title: 'Mistake Notebook Re-Test',
          meta: `${Number(r.correct_count || 0)}/${Number(r.total_questions || 0)} right${Number(r.mastered_count || 0) > 0 ? ` · ${Number(r.mastered_count)} mastered` : ''}`,
        });
      }
    }

    const activeDates = Object.keys(dayMap).filter((k) => dayMap[k] > 0).sort();
    let longestStreak = 0;
    let running = 0;
    let prevMs = null;
    for (const d of activeDates) {
      const ms = new Date(`${d}T00:00:00Z`).getTime();
      if (prevMs !== null && ms - prevMs === 86400000) {
        running += 1;
      } else {
        running = 1;
      }
      if (running > longestStreak) longestStreak = running;
      prevMs = ms;
    }

    // Current streak ending today or yesterday (IST)
    const todayKey = getISTDateString(0);
    const yestKey = getISTDateString(-1);
    let currentStreak = 0;
    let cursorOffset = dayMap[todayKey] ? 0 : (dayMap[yestKey] ? -1 : null);
    if (cursorOffset !== null) {
      while (dayMap[getISTDateString(cursorOffset)] > 0) {
        currentStreak += 1;
        cursorOffset -= 1;
        if (currentStreak > 400) break;
      }
    }

    const totalActivities = Object.values(dayMap).reduce((a, b) => a + b, 0);
    const availableYears = Array.from(yearsSet).sort((a, b) => b - a);
    return res.json({
      days: dayMap,
      details: detailsMap,
      availableYears,
      totalActiveDays: activeDates.length,
      totalActivities,
      currentStreak,
      longestStreak,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// 2H. ADMIN-CONTROLLED MULTI-EXAM SYLLABUS MANAGER + AI AUTO-MAPPER (MySQL)
// =========================================================================
const DEFAULT_SYLLABUS_PRESETS = [
  {
    id: 'ugc_net_lis',
    label: 'UGC NET Paper 2 — LIS (10 Units)',
    description: 'Official NTA UGC NET Library & Information Science (Code 59) 10-Unit Syllabus',
    units: [
      { id: 'u1', code: 'Unit I', title: 'Data, Information, Knowledge & Communication', tags: ['Communication Models', 'IPR', 'Copyright', 'Right to Information', 'Scholarly Communication', 'Open Access'], keywords: ['information', 'communication', 'knowledge', 'ipr', 'copyright', 'rti', 'right to information', 'plagiarism', 'scholarly', 'open access'] },
      { id: 'u2', code: 'Unit II', title: 'Historical Development, Five Laws & Legislation', tags: ['Five Laws of Library Science', 'S.R. Ranganathan', 'Library Legislation', 'Public Libraries Act', 'Library History', 'Library Associations'], keywords: ['five laws', 'ranganathan', 'legislation', 'public libraries act', 'history', 'association', 'ila', 'ifla', 'ala', 'rrrlf', 'delivery of books'] },
      { id: 'u3', code: 'Unit III', title: 'Information Sources (Primary, Secondary, Tertiary)', tags: ['Reference Sources', 'Information Sources', 'Bibliographies', 'Dictionaries', 'Encyclopedias'], keywords: ['source', 'reference', 'encyclopedia', 'dictionary', 'directory', 'yearbook', 'bibliography', 'abstract', 'index'] },
      { id: 'u4', code: 'Unit IV', title: 'Community Information & Reference Services', tags: ['Reference Service', 'CAS & SDI', 'User Studies', 'Information Literacy'], keywords: ['reference service', 'cas', 'sdi', 'alerting', 'user study', 'user education', 'information literacy', 'document delivery'] },
      { id: 'u5', code: 'Unit V', title: 'Universe of Knowledge, Classification & Cataloguing', tags: ['Knowledge Organization', 'DDC', 'CC', 'UDC', 'Cataloguing', 'MARC 21', 'AACR2', 'RDA', 'Indexing Systems'], keywords: ['classification', 'ddc', 'dewey', 'colon', 'cc', 'udc', 'catalogu', 'cataloging', 'aacr', 'rda', 'marc', 'frbr', 'isbd', 'indexing', 'thesaurus', 'skos', 'subject heading'] },
      { id: 'u6', code: 'Unit VI', title: 'Management of Libraries & Information Centres', tags: ['Library Management', 'Budgeting', 'Collection Development', 'Preservation', 'TQM'], keywords: ['management', 'tqm', 'budget', 'ppbs', 'zbb', 'acquisition', 'collection', 'serial', 'preservation', 'conservation', 'hrm', 'marketing', 'building'] },
      { id: 'u7', code: 'Unit VII', title: 'Computer Technology, Networking & Web Standards', tags: ['Computer Technology', 'Networking', 'Metadata', 'Dublin Core', 'Semantic Web'], keywords: ['computer', 'network', 'internet', 'protocol', 'tcp', 'osi', 'semantic web', 'xml', 'dublin core', 'metadata', 'ict', 'cloud', 'blockchain'] },
      { id: 'u8', code: 'Unit VIII', title: 'Library Automation, Digital Libraries & Consortia', tags: ['Library Automation', 'Koha', 'DSpace', 'Digital Libraries', 'INFLIBNET', 'Consortia'], keywords: ['automation', 'koha', 'soul', 'dspace', 'eprints', 'greenstone', 'rfid', 'opac', 'digital library', 'institutional repository', 'inflibnet', 'delnet', 'consortia', 'shodhganga', 'onos'] },
      { id: 'u9', code: 'Unit IX', title: 'Research Methodology & Bibliometrics', tags: ['Research Methodology', 'Bibliometrics', 'Scientometrics', 'Citation Analysis'], keywords: ['research', 'hypothesis', 'sampling', 'bibliometric', 'scientometric', 'webometric', 'citation', 'h-index', 'impact factor', 'bradford', 'lotka', 'zipf', 'statistics'] },
      { id: 'u10', code: 'Unit X', title: 'Academic, Public & Special Library Systems', tags: ['Academic Libraries', 'Public Libraries', 'Special Libraries', 'National Library'], keywords: ['academic library', 'university library', 'school library', 'public library', 'special library', 'national library', 'nep', 'ugc', 'naac'] },
    ],
  },
  {
    id: 'ugc_net_p1',
    label: 'UGC NET Paper 1 — General Aptitude (10 Units)',
    description: 'NTA UGC NET Paper 1 Teaching & Research Aptitude',
    units: [
      { id: 'p1', code: 'Unit I', title: 'Teaching Aptitude', tags: ['Teaching Aptitude'], keywords: ['teaching', 'pedagogy', 'learner', 'swayam', 'mooc', 'evaluation'] },
      { id: 'p2', code: 'Unit II', title: 'Research Aptitude', tags: ['Research Aptitude', 'Research Methodology'], keywords: ['research', 'hypothesis', 'sampling', 'thesis', 'ethics', 'plagiarism'] },
      { id: 'p3', code: 'Unit III', title: 'Comprehension', tags: ['Comprehension'], keywords: ['comprehension', 'passage', 'reading'] },
      { id: 'p4', code: 'Unit IV', title: 'Communication', tags: ['Communication Models', 'Communication'], keywords: ['communication', 'barrier', 'classroom', 'mass media'] },
      { id: 'p5', code: 'Unit V', title: 'Mathematical Reasoning & Aptitude', tags: ['Mathematical Reasoning'], keywords: ['math', 'number series', 'percentage', 'ratio', 'average', 'profit'] },
      { id: 'p6', code: 'Unit VI', title: 'Logical Reasoning', tags: ['Logical Reasoning'], keywords: ['logic', 'syllogism', 'indian logic', 'pramana', 'hetvabhasa', 'fallacy', 'deductive'] },
      { id: 'p7', code: 'Unit VII', title: 'Data Interpretation', tags: ['Data Interpretation'], keywords: ['data interpretation', 'table', 'chart', 'graph'] },
      { id: 'p8', code: 'Unit VIII', title: 'Information & Communication Technology (ICT)', tags: ['ICT', 'Computer Technology'], keywords: ['ict', 'computer', 'internet', 'memory', 'network', 'cyber', 'digital'] },
      { id: 'p9', code: 'Unit IX', title: 'People, Development & Environment', tags: ['Environment'], keywords: ['environment', 'sdg', 'mdg', 'pollution', 'climate', 'paris', 'kyoto', 'solar'] },
      { id: 'p10', code: 'Unit X', title: 'Higher Education System', tags: ['Higher Education', 'UGC'], keywords: ['higher education', 'ugc', 'aicte', 'naac', 'nep', 'nirf', 'university', 'ancient'] },
    ],
  },
  {
    id: 'kvs_nvs_dsssb',
    label: 'KVS / NVS / DSSSB / EMRS Librarian (6 Modules)',
    description: 'School & Institutional Librarian Recruitment Syllabus',
    units: [
      { id: 'k1', code: 'Module 1', title: 'Foundations of Library & Information Science', tags: ['Five Laws of Library Science', 'S.R. Ranganathan', 'Library Legislation'], keywords: ['five laws', 'ranganathan', 'legislation', 'public library', 'school library', 'association', 'history', 'ipr'] },
      { id: 'k2', code: 'Module 2', title: 'Knowledge Organization (DDC, CC, UDC, AACR2, MARC)', tags: ['Knowledge Organization', 'DDC', 'CC', 'MARC 21', 'Cataloguing'], keywords: ['classification', 'ddc', 'colon', 'cc', 'udc', 'catalogu', 'aacr', 'rda', 'marc', 'isbd', 'indexing'] },
      { id: 'k3', code: 'Module 3', title: 'Information Technology & Library Automation', tags: ['Library Automation', 'Koha', 'DSpace', 'Digital Libraries'], keywords: ['automation', 'koha', 'soul', 'dspace', 'rfid', 'opac', 'ict', 'computer', 'network', 'internet', 'digital'] },
      { id: 'k4', code: 'Module 4', title: 'Management of Libraries & Stock Verification', tags: ['Library Management', 'Collection Development'], keywords: ['management', 'budget', 'acquisition', 'circulation', 'newark', 'browne', 'stock', 'preservation', 'serial'] },
      { id: 'k5', code: 'Module 5', title: 'Information Sources & Reference Services', tags: ['Reference Sources', 'Reference Service'], keywords: ['source', 'reference', 'encyclopedia', 'dictionary', 'bibliography', 'cas', 'sdi', 'user'] },
      { id: 'k6', code: 'Module 6', title: 'Library Users, Literacy & Academic Standards', tags: ['Information Literacy', 'Academic Libraries'], keywords: ['literacy', 'academic', 'nep', 'cbse', 'ncert', 'reading', 'extension'] },
    ],
  },
];

function sanitizeSyllabusPresets(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_SYLLABUS_PRESETS;
  const cleaned = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || `exam_${i + 1}`).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 60) || `exam_${i + 1}`;
    const label = String(item.label || '').trim().slice(0, 140);
    if (!label) continue;
    const description = String(item.description || '').trim().slice(0, 240);
    const rawUnits = Array.isArray(item.units) ? item.units : [];
    const units = [];
    for (let u = 0; u < rawUnits.length; u++) {
      const unit = rawUnits[u];
      if (!unit || typeof unit !== 'object') continue;
      const uid = String(unit.id || `u_${u + 1}`).trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || `u_${u + 1}`;
      const code = String(unit.code || `Unit ${u + 1}`).trim().slice(0, 40);
      const title = String(unit.title || '').trim().slice(0, 180);
      if (!title) continue;
      const tags = Array.from(new Set(
        (Array.isArray(unit.tags) ? unit.tags : [])
          .map((t) => String(t || '').trim())
          .filter((t) => t.length >= 1)
      )).slice(0, 200);
      const keywords = Array.from(new Set(
        (Array.isArray(unit.keywords) ? unit.keywords : [])
          .map((k) => String(k || '').trim().toLowerCase())
          .filter((k) => k.length >= 2)
      )).slice(0, 100);
      units.push({ id: uid, code, title, tags, keywords });
    }
    if (units.length > 0) cleaned.push({ id, label, description, units });
  }
  return cleaned.length > 0 ? cleaned : DEFAULT_SYLLABUS_PRESETS;
}

async function getSyllabusPresets() {
  try {
    const [rows] = await pool.query("SELECT setting_value FROM system_settings WHERE setting_key = 'syllabus_presets' LIMIT 1");
    if (rows.length > 0 && rows[0].setting_value) {
      const parsed = JSON.parse(rows[0].setting_value);
      return sanitizeSyllabusPresets(parsed);
    }
  } catch { /* fallback to defaults */ }
  return DEFAULT_SYLLABUS_PRESETS;
}

function doesTagMatchUnit(tagStr, unit) {
  const lower = String(tagStr || '').trim().toLowerCase();
  if (!lower) return false;
  if (Array.isArray(unit.tags) && unit.tags.some((t) => String(t).trim().toLowerCase() === lower)) {
    return true;
  }
  if (Array.isArray(unit.keywords) && unit.keywords.some((kw) => {
    const k = String(kw || '').trim().toLowerCase();
    if (!k) return false;
    if (k.length <= 3) return lower === k || lower.split(/[\s/&,-]+/).includes(k);
    return lower.includes(k);
  })) {
    return true;
  }
  return false;
}

async function computeStudentSyllabusSummary(subtopicTimeStats = [], allWeakSubtopics = [], targetExamLabel = '') {
  try {
    const presets = await getSyllabusPresets();
    if (!presets || presets.length === 0) {
      return { examLabel: 'LIS Syllabus', strongestUnits: [], weakestUnits: [] };
    }
    const lowerTarget = String(targetExamLabel || '').toLowerCase();
    let examObj = presets[0];
    if (lowerTarget.includes('paper 1') || lowerTarget.includes('aptitude')) {
      examObj = presets.find((p) => p.id.includes('p1') || p.label.toLowerCase().includes('paper 1')) || presets[0];
    } else if (lowerTarget.includes('kvs') || lowerTarget.includes('nvs') || lowerTarget.includes('dsssb')) {
      examObj = presets.find((p) => p.id.includes('kvs') || p.label.toLowerCase().includes('kvs')) || presets[0];
    }

    const scored = examObj.units.map((u) => {
      let qCount = 0;
      let correct = 0;
      let wrong = 0;
      let activeWeak = 0;
      for (const st of subtopicTimeStats) {
        if (doesTagMatchUnit(st.subtopic, u)) {
          qCount += Number(st.questionCount || 0);
          correct += Number(st.correctCount || 0);
          wrong += Number(st.wrongCount || 0);
        }
      }
      for (const wk of allWeakSubtopics) {
        if (doesTagMatchUnit(wk.tag, u)) {
          activeWeak += Number(wk.activeCount || 0);
        }
      }
      const attempted = correct + wrong;
      const accuracyPct = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
      return {
        id: u.id,
        code: u.code,
        title: u.title,
        practicedCount: qCount,
        accuracyPct,
        activeWeak,
      };
    });

    const practiced = scored.filter((u) => u.practicedCount > 0 || u.activeWeak > 0);
    const strongestUnits = practiced
      .filter((u) => u.practicedCount > 0 && u.accuracyPct >= 55)
      .sort((a, b) => b.accuracyPct - a.accuracyPct || b.practicedCount - a.practicedCount)
      .slice(0, 3);
    const weakestUnits = practiced
      .sort((a, b) => a.accuracyPct - b.accuracyPct || b.activeWeak - a.activeWeak)
      .slice(0, 3);

    return { examLabel: examObj.label, strongestUnits, weakestUnits };
  } catch {
    return { examLabel: 'LIS Syllabus', strongestUnits: [], weakestUnits: [] };
  }
}

async function computeSyllabusCoverage(examObj) {
  const [qRows] = await pool.query(
    `SELECT q.id, q.subtopic_tags, q.syllabus_unit, q.topic AS q_topic, z.topic AS quiz_topic, z.category AS quiz_category
     FROM questions q
     INNER JOIN quizzes z ON z.id = q.quiz_id`
  );

  const unitQuestionSets = new Map();
  const unitMatchedTagSets = new Map();
  for (const u of examObj.units) {
    unitQuestionSets.set(u.id, new Set());
    unitMatchedTagSets.set(u.id, new Set());
  }

  const bankTagCount = new Map();
  const bankTagDisplay = new Map();
  const unmappedTagCount = new Map();
  const tagUnitsMap = new Map();
  const majorSubjectCount = new Map();
  const majorSubjectDisplay = new Map();
  let totalTaggedQuestions = 0;
  let mappedQuestions = 0;
  let unmappedQuestions = 0;
  let multiUnitQuestions = 0;

  const addMajor = (raw) => {
    const clean = String(raw || '').trim();
    if (clean.length < 2) return;
    const key = clean.toLowerCase();
    majorSubjectCount.set(key, (majorSubjectCount.get(key) || 0) + 1);
    if (!majorSubjectDisplay.has(key)) majorSubjectDisplay.set(key, clean);
  };

  for (const row of qRows) {
    addMajor(row.quiz_topic);
    addMajor(row.q_topic);

    const tags = String(row.subtopic_tags || '')
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    const explicitUnit = String(row.syllabus_unit || '').trim().toLowerCase();

    if (tags.length === 0 && !explicitUnit) continue;
    totalTaggedQuestions += 1;

    const matchedUnitsForQ = new Set();

    // Direct explicit syllabus_unit match (set at upload time via CSV/TXT/MD, manual dropdown, or AI)
    if (explicitUnit) {
      for (const u of examObj.units) {
        const uid = String(u.id || '').toLowerCase();
        const ucode = String(u.code || '').toLowerCase();
        const utitle = String(u.title || '').toLowerCase();
        if (
          explicitUnit === uid ||
          explicitUnit === `${examObj.id.toLowerCase()}::${uid}` ||
          explicitUnit === ucode ||
          explicitUnit.includes(ucode) && explicitUnit.includes(examObj.id.toLowerCase()) ||
          (utitle.length > 4 && explicitUnit.includes(utitle))
        ) {
          unitQuestionSets.get(u.id).add(row.id);
          matchedUnitsForQ.add(u.id);
        }
      }
    }

    for (const tag of tags) {
      const lower = tag.toLowerCase();
      bankTagCount.set(lower, (bankTagCount.get(lower) || 0) + 1);
      if (!bankTagDisplay.has(lower)) bankTagDisplay.set(lower, tag);

      let tagMatchedAny = false;
      for (const u of examObj.units) {
        if (doesTagMatchUnit(tag, u)) {
          unitQuestionSets.get(u.id).add(row.id);
          unitMatchedTagSets.get(u.id).add(tag);
          matchedUnitsForQ.add(u.id);
          if (!tagUnitsMap.has(lower)) tagUnitsMap.set(lower, new Set());
          tagUnitsMap.get(lower).add(u.id);
          tagMatchedAny = true;
        }
      }
      if (!tagMatchedAny) {
        unmappedTagCount.set(lower, (unmappedTagCount.get(lower) || 0) + 1);
      }
    }

    if (matchedUnitsForQ.size === 0) {
      unmappedQuestions += 1;
    } else {
      mappedQuestions += 1;
      if (matchedUnitsForQ.size >= 2) multiUnitQuestions += 1;
    }
  }

  const perUnit = examObj.units.map((u) => ({
    unitId: u.id,
    code: u.code,
    title: u.title,
    questionCount: unitQuestionSets.get(u.id)?.size || 0,
    matchedTagsCount: unitMatchedTagSets.get(u.id)?.size || 0,
  }));

  const unitMetaById = new Map(examObj.units.map((u) => [u.id, { unitId: u.id, code: u.code, title: u.title }]));
  const getTagUnits = (lower) =>
    Array.from(tagUnitsMap.get(lower) || [])
      .map((uid) => unitMetaById.get(uid))
      .filter(Boolean);

  const unmappedSubtopics = Array.from(unmappedTagCount.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2500)
    .map(([lower, count]) => ({ tag: bankTagDisplay.get(lower) || lower, count, units: [] }));

  const allBankSubtopics = Array.from(bankTagCount.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2500)
    .map(([lower, count]) => ({
      tag: bankTagDisplay.get(lower) || lower,
      count,
      units: getTagUnits(lower),
    }));

  const mappedSubtopics = allBankSubtopics.filter((item) => item.units.length > 0);

  const majorSubjects = Array.from(majorSubjectCount.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 200)
    .map(([lower, count]) => ({
      tag: majorSubjectDisplay.get(lower) || lower,
      count,
      units: getTagUnits(lower),
    }));

  return {
    examId: examObj.id,
    summary: {
      totalTaggedQuestions,
      mappedQuestions,
      unmappedQuestions,
      multiUnitQuestions,
      totalUniqueSubtopics: bankTagCount.size,
      mappedSubtopicsCount: mappedSubtopics.length,
      unmappedSubtopicsCount: unmappedTagCount.size,
    },
    perUnit,
    unmappedSubtopics,
    mappedSubtopics,
    allBankSubtopics,
    majorSubjects,
  };
}

app.get('/api/syllabus-presets', async (_req, res) => {
  try {
    const presets = await getSyllabusPresets();
    return res.json({ presets });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/syllabus-presets/coverage', authenticateAdmin, async (req, res) => {
  try {
    const presets = await getSyllabusPresets();
    const examId = String(req.query?.examId || presets[0]?.id || '').trim();
    const examObj = presets.find((p) => p.id === examId) || presets[0];
    if (!examObj) return res.status(404).json({ error: 'Syllabus not found.' });
    const coverage = await computeSyllabusCoverage(examObj);
    return res.json(coverage);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/syllabus-presets', authenticateAdmin, async (req, res) => {
  try {
    const rawPresets = req.body?.presets;
    if (!Array.isArray(rawPresets) || rawPresets.length === 0) {
      return res.status(400).json({ error: 'At least one exam syllabus is required.' });
    }
    const sanitized = sanitizeSyllabusPresets(rawPresets);
    await pool.query(
      "INSERT INTO system_settings (setting_key, setting_value) VALUES ('syllabus_presets', ?) ON DUPLICATE KEY UPDATE setting_value = ?",
      [JSON.stringify(sanitized), JSON.stringify(sanitized)]
    );
    await recordAuditLog({
      eventType: 'admin_syllabus_update',
      severity: 'info',
      actorName: 'Admin',
      actorEmail: 'admin',
      actorRole: 'admin',
      actionTitle: 'Updated Multi-Exam Syllabus Presets',
      detailsText: `Saved ${sanitized.length} exam syllabi (${sanitized.reduce((a, p) => a + p.units.length, 0)} total units).`,
      req,
    });
    return res.json({ ok: true, presets: sanitized });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/syllabus-presets/ai-map', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getAiSettings();
    const presets = await getSyllabusPresets();
    const examId = String(req.body?.examId || '').trim();
    const mode = req.body?.mode === 'all' ? 'all' : 'unmapped';
    const maxTags = Math.min(180, Math.max(20, Number(req.body?.maxTags) || 100));
    const excludeSet = new Set(
      (Array.isArray(req.body?.excludeTags) ? req.body.excludeTags : [])
        .map((t) => String(t || '').trim().toLowerCase())
        .filter(Boolean)
    );
    const examObj = presets.find((p) => p.id === examId) || presets[0];
    if (!examObj) return res.status(404).json({ error: 'Syllabus not found.' });

    const coverage = await computeSyllabusCoverage(examObj);
    const sourceTags = (mode === 'all' ? coverage.allBankSubtopics : coverage.unmappedSubtopics)
      .filter((item) => !excludeSet.has(item.tag.toLowerCase()))
      .slice(0, maxTags)
      .map((item) => item.tag);

    if (sourceTags.length === 0) {
      return res.json({
        ok: true,
        examId: examObj.id,
        processedCount: 0,
        suggestions: [],
        unassignable: [],
        note: 'All bank subtopics are already mapped to this syllabus!',
      });
    }

    const unitsSummary = examObj.units
      .map((u) => `- id: "${u.id}" | ${u.code}: ${u.title}`)
      .join('\n');

    const systemInstruction = `You are a Senior Library & Information Science (LIS) & UGC NET Academic Curriculum Specialist.
Your task is to accurately map bank subtopic tags to the official syllabus units provided.
Rules:
1. A subtopic tag MAY belong to 1 unit (or 2 units ONLY if genuinely interdisciplinary).
2. If a subtopic does NOT belong to any unit of this exam (e.g., an unrelated subject), put it in "unassignable".
3. NEVER invent new tag names — return ONLY exact tag strings from the provided list.
4. NEVER invent unit IDs — use ONLY the exact unit IDs provided.
5. Return strict JSON:
{
  "mappings": [
    { "unitId": "u1", "addTags": ["Tag A", "Tag B"] }
  ],
  "unassignable": ["Irrelevant Tag"]
}`;

    const userPrompt = `Exam Syllabus: ${examObj.label}
Units:
${unitsSummary}

Subtopic Tags to Map (${sourceTags.length} tags):
${JSON.stringify(sourceTags)}`;

    const aiResp = await callGeminiJson({
      systemInstruction,
      userPrompt,
      model: settings.model || 'gemini-3-flash-preview',
    });

    const validUnitIds = new Set(examObj.units.map((u) => u.id));
    const validTagLookup = new Map(sourceTags.map((t) => [t.toLowerCase(), t]));
    const suggestions = [];
    const rawMappings = Array.isArray(aiResp?.mappings) ? aiResp.mappings : [];
    for (const m of rawMappings) {
      const uid = String(m?.unitId || '').trim();
      if (!validUnitIds.has(uid)) continue;
      const unit = examObj.units.find((u) => u.id === uid);
      const existingLower = new Set((unit?.tags || []).map((t) => String(t).toLowerCase()));
      const addTags = Array.from(new Set(
        (Array.isArray(m?.addTags) ? m.addTags : [])
          .map((t) => validTagLookup.get(String(t || '').trim().toLowerCase()))
          .filter((t) => Boolean(t) && !existingLower.has(String(t).toLowerCase()))
      ));
      if (addTags.length > 0) {
        suggestions.push({ unitId: uid, code: unit.code, title: unit.title, addTags });
      }
    }

    const unassignable = Array.from(new Set(
      (Array.isArray(aiResp?.unassignable) ? aiResp.unassignable : [])
        .map((t) => validTagLookup.get(String(t || '').trim().toLowerCase()))
        .filter(Boolean)
    ));

    await logAiUsage({
      feature: 'admin_syllabus_ai_map',
      actorEmail: 'admin',
      actorRole: 'admin',
      model: settings.model || 'gemini-3-flash-preview',
      cached: false,
      promptSummary: `AI Syllabus Map (${examObj.label}): ${sourceTags.length} ${mode} tags`,
      requestPayload: { examId: examObj.id, mode, tagCount: sourceTags.length },
      responsePayload: { suggestionUnits: suggestions.length, unassignableCount: unassignable.length },
    });

    return res.json({
      ok: true,
      examId: examObj.id,
      processedCount: sourceTags.length,
      suggestions,
      unassignable,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Admin Upload-Time AI Auto-Tagger: Assigns subtopicTags + syllabusUnit to draft questions before saving
app.post('/api/admin/ai/tag-draft-questions', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getAiSettings();
    const presets = await getSyllabusPresets();
    const examId = String(req.body?.examId || presets[0]?.id || '').trim();
    const examObj = presets.find((p) => p.id === examId) || presets[0];
    const rawQuestions = Array.isArray(req.body?.questions) ? req.body.questions.slice(0, 30) : [];
    if (rawQuestions.length === 0) {
      return res.status(400).json({ error: 'No questions supplied for AI tagging.' });
    }

    const unitsText = examObj
      ? examObj.units.map((u) => `- id: "${u.id}" | ${u.code}: ${u.title}`).join('\n')
      : '';

    const compactQs = rawQuestions.map((q) => ({
      tempId: String(q.tempId || q.id || ''),
      text: String(q.questionEnglish || q.questionText || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320),
    }));

    const systemInstruction = `You are an expert Indian LIS & UGC NET Academic Question Curator.
For each MCQ provided, assign:
1. "subtopicTags": 2 to 4 concise, standardized academic subtopic tags (comma-separated string, e.g. "DDC, Knowledge Organization, Classification").
2. "unitId": the single best matching unit id from the syllabus list below (or "" if none fits).
Return STRICT JSON ONLY:
{
  "items": [
    { "tempId": "...", "subtopicTags": "Tag 1, Tag 2", "unitId": "u5" }
  ]
}`;

    const userPrompt = `Target Exam Syllabus: ${examObj?.label || 'General'}
Syllabus Units:
${unitsText}

Questions (${compactQs.length}):
${JSON.stringify(compactQs)}`;

    const aiResp = await callGeminiJson({
      systemInstruction,
      userPrompt,
      model: settings.model || 'gemini-3-flash-preview',
    });

    const validUnitMap = new Map((examObj?.units || []).map((u) => [u.id, u]));
    const items = (Array.isArray(aiResp?.items) ? aiResp.items : []).map((it) => {
      const uid = String(it?.unitId || '').trim();
      const matchedUnit = validUnitMap.get(uid);
      return {
        tempId: String(it?.tempId || ''),
        subtopicTags: String(it?.subtopicTags || '').trim().slice(0, 480),
        syllabusUnit: matchedUnit ? `${examObj.id}::${matchedUnit.id}` : '',
      };
    });

    await logAiUsage({
      feature: 'admin_upload_syllabus_tag',
      actorEmail: 'admin',
      actorRole: 'admin',
      model: settings.model || 'gemini-3-flash-preview',
      cached: false,
      promptSummary: `Upload-Time Syllabus Tag (${examObj?.label || 'General'}): ${compactQs.length} Qs`,
      requestPayload: { examId: examObj?.id, count: compactQs.length },
      responsePayload: { taggedCount: items.length },
    });

    return res.json({ ok: true, examId: examObj?.id || '', items });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// =========================================================================
// FEATURE #1 & #5: EXAM COUNTDOWNS (ADMIN + USER) & LIVE TEST REMINDERS
// Full Admin CRUD, Toggle ON/OFF, Approval, Paginated Monitoring & Audit Logs
// =========================================================================
const DEFAULT_COUNTDOWN_REMINDER_SETTINGS = {
  enableExamCountdowns: true,
  allowCustomUserCountdowns: true,
  requireApprovalForUserCountdowns: false,
  enableLiveTestReminders: true,
};

async function getCountdownReminderSettings() {
  try {
    const [rows] = await pool.query(
      "SELECT setting_value FROM system_settings WHERE setting_key = 'countdown_reminder_settings' LIMIT 1"
    );
    if (rows.length > 0 && rows[0].setting_value) {
      const parsed = JSON.parse(rows[0].setting_value);
      return {
        enableExamCountdowns: parsed.enableExamCountdowns !== false,
        allowCustomUserCountdowns: parsed.allowCustomUserCountdowns !== false,
        requireApprovalForUserCountdowns: parsed.requireApprovalForUserCountdowns === true,
        enableLiveTestReminders: parsed.enableLiveTestReminders !== false,
      };
    }
  } catch { /* fallback */ }
  return { ...DEFAULT_COUNTDOWN_REMINDER_SETTINGS };
}

function calcDaysLeft(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(String(dateStr))) return null;
  const targetMs = new Date(`${String(dateStr).slice(0, 10)}T00:00:00+05:30`).getTime();
  const todayStr = getISTDateString(0);
  const todayMs = new Date(`${todayStr}T00:00:00+05:30`).getTime();
  return Math.round((targetMs - todayMs) / 86400000);
}

// 1A. PUBLIC / AUTH: Get active global exam countdowns + user's own custom countdowns
app.get('/api/exam-countdowns', async (req, res) => {
  try {
    const settings = await getCountdownReminderSettings();
    if (!settings.enableExamCountdowns) {
      return res.json({ settings, globalCountdowns: [], userCountdowns: [] });
    }
    const [globalRows] = await pool.query(
      'SELECT * FROM exam_countdowns WHERE is_active = 1 ORDER BY sort_order ASC, target_date ASC'
    );
    const globalCountdowns = globalRows.map((r) => ({
      id: r.id,
      title: r.title,
      examCode: r.exam_code || '',
      targetDate: r.target_date,
      description: r.description || '',
      daysLeft: calcDaysLeft(r.target_date),
    }));

    let userCountdowns = [];
    const candidate = getAuthenticatedCandidate(req);
    if (candidate?.email && settings.allowCustomUserCountdowns) {
      const normEmail = String(candidate.email).toLowerCase().trim();
      const [uRows] = await pool.query(
        'SELECT * FROM user_exam_countdowns WHERE LOWER(TRIM(user_email)) = ? ORDER BY target_date ASC',
        [normEmail]
      );
      userCountdowns = uRows.map((r) => ({
        id: r.id,
        title: r.title,
        targetDate: r.target_date,
        notes: r.notes || '',
        isApproved: Number(r.is_approved) === 1,
        daysLeft: calcDaysLeft(r.target_date),
        createdAt: r.created_at,
      }));
    }
    return res.json({ settings, globalCountdowns, userCountdowns });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 1B. AUTH STUDENT: Create or update own custom target exam date
app.post('/api/exam-countdowns/custom', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Please sign in to save a custom exam target date.' });
  }
  try {
    const settings = await getCountdownReminderSettings();
    if (!settings.enableExamCountdowns || !settings.allowCustomUserCountdowns) {
      return res.status(403).json({ error: 'Custom exam target dates are currently disabled by Admin.' });
    }
    const normEmail = String(candidate.email).toLowerCase().trim();
    const title = String(req.body?.title || '').trim().slice(0, 160);
    const targetDate = String(req.body?.targetDate || '').trim().slice(0, 10);
    const notes = String(req.body?.notes || '').trim().slice(0, 280);
    const editId = String(req.body?.id || '').trim();
    if (title.length < 2) return res.status(400).json({ error: 'Enter an exam name (min 2 characters).' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return res.status(400).json({ error: 'Select a valid target date (YYYY-MM-DD).' });

    const nowIso = new Date().toISOString();
    const isApproved = settings.requireApprovalForUserCountdowns ? 0 : 1;

    if (editId) {
      await pool.query(
        'UPDATE user_exam_countdowns SET title = ?, target_date = ?, notes = ?, updated_at = ? WHERE id = ? AND LOWER(TRIM(user_email)) = ?',
        [title, targetDate, notes, nowIso, editId, normEmail]
      );
      await recordAuditLog({
        eventType: 'user_countdown_update',
        severity: 'info',
        actorName: candidate.name || normEmail,
        actorEmail: normEmail,
        actorRole: 'student',
        actionTitle: `Updated Custom Exam Countdown: ${title}`,
        detailsText: `Target Date: ${targetDate}${notes ? ` | Notes: ${notes}` : ''}`,
        req,
      });
      return res.json({ ok: true, id: editId });
    }

    const [[cntRow]] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM user_exam_countdowns WHERE LOWER(TRIM(user_email)) = ?',
      [normEmail]
    );
    if (Number(cntRow?.cnt || 0) >= 5) {
      return res.status(400).json({ error: 'You can save up to 5 custom target exam dates.' });
    }

    const id = `ucd_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    await pool.query(
      'INSERT INTO user_exam_countdowns (id, user_email, user_name, title, target_date, notes, is_approved, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, normEmail, String(candidate.name || '').slice(0, 140), title, targetDate, notes, isApproved, nowIso, nowIso]
    );
    await recordAuditLog({
      eventType: 'user_countdown_create',
      severity: 'info',
      actorName: candidate.name || normEmail,
      actorEmail: normEmail,
      actorRole: 'student',
      actionTitle: `Added Custom Exam Countdown: ${title}`,
      detailsText: `Target Date: ${targetDate} | Approved: ${isApproved ? 'Yes' : 'Pending'}`,
      req,
    });
    return res.json({ ok: true, id, isApproved: isApproved === 1 });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 1C. AUTH STUDENT: Delete own custom countdown
app.delete('/api/exam-countdowns/custom/:id', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const id = String(req.params.id || '').trim();
    await pool.query('DELETE FROM user_exam_countdowns WHERE id = ? AND LOWER(TRIM(user_email)) = ?', [id, normEmail]);
    await recordAuditLog({
      eventType: 'user_countdown_delete',
      severity: 'info',
      actorName: candidate.name || normEmail,
      actorEmail: normEmail,
      actorRole: 'student',
      actionTitle: 'Deleted Custom Exam Countdown',
      detailsText: `Countdown ID: ${id}`,
      req,
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 1D. ADMIN: Monitor & Manage Global + All Student Custom Countdowns (with Pagination & Search)
app.get('/api/admin/exam-countdowns', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getCountdownReminderSettings();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(50, Math.max(5, parseInt(String(req.query.limit || '15'), 10) || 15));
    const offset = (page - 1) * limit;
    const search = String(req.query.search || '').trim().toLowerCase();

    const [globalRows] = await pool.query('SELECT * FROM exam_countdowns ORDER BY sort_order ASC, target_date ASC');

    let whereSql = '1=1';
    const params = [];
    if (search) {
      whereSql = '(LOWER(user_email) LIKE ? OR LOWER(user_name) LIKE ? OR LOWER(title) LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like);
    }
    const [[[totalRow]], [userRows]] = await Promise.all([
      pool.query(`SELECT COUNT(*) AS cnt FROM user_exam_countdowns WHERE ${whereSql}`, params),
      pool.query(
        `SELECT * FROM user_exam_countdowns WHERE ${whereSql} ORDER BY updated_at DESC, created_at DESC LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      ),
    ]);

    return res.json({
      settings,
      globalCountdowns: globalRows.map((r) => ({
        id: r.id,
        title: r.title,
        examCode: r.exam_code || '',
        targetDate: r.target_date,
        description: r.description || '',
        isActive: Number(r.is_active) === 1,
        sortOrder: Number(r.sort_order || 100),
        daysLeft: calcDaysLeft(r.target_date),
        updatedAt: r.updated_at,
      })),
      userCountdowns: {
        items: userRows.map((r) => ({
          id: r.id,
          userEmail: r.user_email,
          userName: r.user_name || '',
          title: r.title,
          targetDate: r.target_date,
          notes: r.notes || '',
          isApproved: Number(r.is_approved) === 1,
          daysLeft: calcDaysLeft(r.target_date),
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        })),
        total: Number(totalRow?.cnt || 0),
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(Number(totalRow?.cnt || 0) / limit)),
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/exam-countdowns/settings', authenticateAdmin, async (req, res) => {
  try {
    const cur = await getCountdownReminderSettings();
    const next = {
      enableExamCountdowns: typeof req.body?.enableExamCountdowns === 'boolean' ? req.body.enableExamCountdowns : cur.enableExamCountdowns,
      allowCustomUserCountdowns: typeof req.body?.allowCustomUserCountdowns === 'boolean' ? req.body.allowCustomUserCountdowns : cur.allowCustomUserCountdowns,
      requireApprovalForUserCountdowns: typeof req.body?.requireApprovalForUserCountdowns === 'boolean' ? req.body.requireApprovalForUserCountdowns : cur.requireApprovalForUserCountdowns,
      enableLiveTestReminders: typeof req.body?.enableLiveTestReminders === 'boolean' ? req.body.enableLiveTestReminders : cur.enableLiveTestReminders,
    };
    await pool.query(
      "INSERT INTO system_settings (setting_key, setting_value) VALUES ('countdown_reminder_settings', ?) ON DUPLICATE KEY UPDATE setting_value = ?",
      [JSON.stringify(next), JSON.stringify(next)]
    );
    await recordAuditLog({
      eventType: 'admin_feature_toggle',
      severity: 'info',
      actorName: 'Admin',
      actorEmail: 'admin',
      actorRole: 'admin',
      actionTitle: 'Updated Exam Countdown & Live Reminder Controls',
      detailsText: JSON.stringify(next),
      req,
    });
    return res.json({ ok: true, settings: next });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/exam-countdowns/global', authenticateAdmin, async (req, res) => {
  try {
    const title = String(req.body?.title || '').trim().slice(0, 180);
    const examCode = String(req.body?.examCode || '').trim().slice(0, 60);
    const targetDate = String(req.body?.targetDate || '').trim().slice(0, 10);
    const description = String(req.body?.description || '').trim().slice(0, 300);
    const isActive = req.body?.isActive !== false ? 1 : 0;
    const sortOrder = Number(req.body?.sortOrder) || 100;
    if (title.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      return res.status(400).json({ error: 'Valid exam title and target date (YYYY-MM-DD) are required.' });
    }
    const id = `cd_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const nowIso = new Date().toISOString();
    await pool.query(
      'INSERT INTO exam_countdowns (id, title, exam_code, target_date, description, is_active, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, title, examCode, targetDate, description, isActive, sortOrder, nowIso, nowIso]
    );
    await recordAuditLog({
      eventType: 'admin_countdown_create',
      severity: 'info',
      actorName: 'Admin',
      actorEmail: 'admin',
      actorRole: 'admin',
      actionTitle: `Created Official Exam Countdown: ${title}`,
      detailsText: `Target Date: ${targetDate} | Active: ${isActive ? 'Yes' : 'No'}`,
      req,
    });
    return res.json({ ok: true, id });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/exam-countdowns/global/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const title = String(req.body?.title || '').trim().slice(0, 180);
    const examCode = String(req.body?.examCode || '').trim().slice(0, 60);
    const targetDate = String(req.body?.targetDate || '').trim().slice(0, 10);
    const description = String(req.body?.description || '').trim().slice(0, 300);
    const isActive = req.body?.isActive !== false ? 1 : 0;
    const sortOrder = Number(req.body?.sortOrder) || 100;
    if (title.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      return res.status(400).json({ error: 'Valid exam title and target date are required.' });
    }
    const nowIso = new Date().toISOString();
    await pool.query(
      'UPDATE exam_countdowns SET title = ?, exam_code = ?, target_date = ?, description = ?, is_active = ?, sort_order = ?, updated_at = ? WHERE id = ?',
      [title, examCode, targetDate, description, isActive, sortOrder, nowIso, id]
    );
    await recordAuditLog({
      eventType: 'admin_countdown_update',
      severity: 'info',
      actorName: 'Admin',
      actorEmail: 'admin',
      actorRole: 'admin',
      actionTitle: `Updated Official Exam Countdown: ${title}`,
      detailsText: `ID: ${id} | Target: ${targetDate} | Active: ${isActive ? 'Yes' : 'No'}`,
      req,
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/exam-countdowns/global/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    await pool.query('DELETE FROM exam_countdowns WHERE id = ?', [id]);
    await recordAuditLog({
      eventType: 'admin_countdown_delete',
      severity: 'warning',
      actorName: 'Admin',
      actorEmail: 'admin',
      actorRole: 'admin',
      actionTitle: 'Deleted Official Exam Countdown',
      detailsText: `ID: ${id}`,
      req,
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/exam-countdowns/user/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const isApproved = req.body?.isApproved ? 1 : 0;
    const nowIso = new Date().toISOString();
    await pool.query('UPDATE user_exam_countdowns SET is_approved = ?, updated_at = ? WHERE id = ?', [isApproved, nowIso, id]);
    await recordAuditLog({
      eventType: 'admin_user_countdown_moderate',
      severity: 'info',
      actorName: 'Admin',
      actorEmail: 'admin',
      actorRole: 'admin',
      actionTitle: `${isApproved ? 'Approved' : 'Unapproved'} Student Exam Countdown`,
      detailsText: `Countdown ID: ${id}`,
      req,
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/exam-countdowns/user/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    await pool.query('DELETE FROM user_exam_countdowns WHERE id = ?', [id]);
    await recordAuditLog({
      eventType: 'admin_user_countdown_delete',
      severity: 'warning',
      actorName: 'Admin',
      actorEmail: 'admin',
      actorRole: 'admin',
      actionTitle: 'Deleted Student Custom Exam Countdown',
      detailsText: `Countdown ID: ${id}`,
      req,
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 5A. PUBLIC / AUTH: Upcoming Live & Scheduled Tests + Remind Me Status
app.get('/api/live-tests/upcoming', async (req, res) => {
  try {
    const settings = await getCountdownReminderSettings();
    if (!settings.enableLiveTestReminders) {
      return res.json({ enabled: false, upcomingTests: [] });
    }
    const [quizRows] = await pool.query(
      `SELECT q.id, q.slug, q.title, q.topic, q.category, q.quiz_type, q.time_limit_minutes,
              q.scheduled_start_datetime, q.scheduled_end_datetime,
              (SELECT COUNT(*) FROM questions WHERE quiz_id = q.id) AS question_count,
              (SELECT COUNT(*) FROM exam_reminders WHERE quiz_id = q.id AND status != 'muted') AS reminder_count
       FROM quizzes q
       WHERE q.is_published = 1
         AND q.quiz_type IN ('live_contest', 'scheduled_unlock')
         AND q.scheduled_start_datetime IS NOT NULL AND TRIM(q.scheduled_start_datetime) != ''
       ORDER BY q.scheduled_start_datetime ASC
       LIMIT 20`
    );

    const nowMs = Date.now();
    const futureRows = quizRows.filter((q) => {
      const startMs = new Date(q.scheduled_start_datetime).getTime();
      return Number.isFinite(startMs) && startMs > nowMs - 30 * 60 * 1000;
    });

    const candidate = getAuthenticatedCandidate(req);
    const remindedSet = new Set();
    if (candidate?.email && futureRows.length > 0) {
      const normEmail = String(candidate.email).toLowerCase().trim();
      const [remRows] = await pool.query(
        "SELECT quiz_id FROM exam_reminders WHERE LOWER(TRIM(user_email)) = ? AND status != 'muted'",
        [normEmail]
      );
      remRows.forEach((r) => remindedSet.add(String(r.quiz_id)));
    }

    return res.json({
      enabled: true,
      upcomingTests: futureRows.map((q) => ({
        id: q.id,
        slug: q.slug || q.id,
        title: q.title,
        topic: q.topic || 'LIS',
        quizType: q.quiz_type,
        durationMinutes: Number(q.time_limit_minutes || 60),
        questionCount: Number(q.question_count || 0),
        scheduledStart: q.scheduled_start_datetime,
        scheduledEnd: q.scheduled_end_datetime || null,
        reminderCount: Number(q.reminder_count || 0),
        userReminded: remindedSet.has(String(q.id)),
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 5B. AUTH STUDENT: Toggle Remind Me for an upcoming Live Test
app.post('/api/live-tests/:quizId/remind', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Please sign in to set a Live Test reminder.' });
  }
  try {
    const settings = await getCountdownReminderSettings();
    if (!settings.enableLiveTestReminders) {
      return res.status(403).json({ error: 'Live Test Reminders are currently disabled by Admin.' });
    }
    const quizId = String(req.params.quizId || '').trim();
    const normEmail = String(candidate.email).toLowerCase().trim();
    const [qRows] = await pool.query('SELECT id, title, scheduled_start_datetime FROM quizzes WHERE id = ? LIMIT 1', [quizId]);
    if (qRows.length === 0) return res.status(404).json({ error: 'Exam not found.' });
    const quiz = qRows[0];

    const [existing] = await pool.query(
      'SELECT id FROM exam_reminders WHERE quiz_id = ? AND LOWER(TRIM(user_email)) = ? LIMIT 1',
      [quizId, normEmail]
    );
    if (existing.length > 0) {
      await pool.query('DELETE FROM exam_reminders WHERE id = ?', [existing[0].id]);
      await recordAuditLog({
        eventType: 'live_reminder_opt_out',
        severity: 'info',
        actorName: candidate.name || normEmail,
        actorEmail: normEmail,
        actorRole: 'student',
        actionTitle: `Removed Reminder: ${quiz.title}`,
        detailsText: `Quiz ID: ${quizId}`,
        req,
      });
      return res.json({ ok: true, reminded: false });
    }

    const id = `rem_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const nowIso = new Date().toISOString();
    await pool.query(
      "INSERT INTO exam_reminders (id, quiz_id, quiz_title, user_email, user_name, scheduled_start, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?)",
      [id, quizId, quiz.title, normEmail, String(candidate.name || '').slice(0, 140), String(quiz.scheduled_start_datetime || ''), nowIso]
    );
    await recordAuditLog({
      eventType: 'live_reminder_opt_in',
      severity: 'info',
      actorName: candidate.name || normEmail,
      actorEmail: normEmail,
      actorRole: 'student',
      actionTitle: `Opted In for Live Reminder: ${quiz.title}`,
      detailsText: `Quiz ID: ${quizId} | Scheduled: ${quiz.scheduled_start_datetime || 'TBD'}`,
      req,
    });
    return res.json({ ok: true, reminded: true, id });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 5C. ADMIN: Live Test Reminders Monitor & Management Page
app.get('/api/admin/live-reminders', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getCountdownReminderSettings();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(50, Math.max(5, parseInt(String(req.query.limit || '15'), 10) || 15));
    const offset = (page - 1) * limit;
    const quizFilter = String(req.query.quizId || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();

    const [liveQuizRows] = await pool.query(
      `SELECT q.id, q.slug, q.title, q.quiz_type, q.time_limit_minutes, q.scheduled_start_datetime,
              (SELECT COUNT(*) FROM exam_reminders WHERE quiz_id = q.id AND status != 'muted') AS active_reminders,
              (SELECT COUNT(*) FROM exam_reminders WHERE quiz_id = q.id AND notified_at IS NOT NULL) AS notified_count
       FROM quizzes q
       WHERE q.quiz_type IN ('live_contest', 'scheduled_unlock')
          OR EXISTS (SELECT 1 FROM exam_reminders er WHERE er.quiz_id = q.id)
       ORDER BY q.scheduled_start_datetime DESC, q.created_at DESC
       LIMIT 40`
    );

    const whereParts = ['1=1'];
    const params = [];
    if (quizFilter) {
      whereParts.push('quiz_id = ?');
      params.push(quizFilter);
    }
    if (search) {
      whereParts.push('(LOWER(user_email) LIKE ? OR LOWER(user_name) LIKE ? OR LOWER(quiz_title) LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like);
    }
    const whereSql = whereParts.join(' AND ');
    const [[[totalRow]], [remRows]] = await Promise.all([
      pool.query(`SELECT COUNT(*) AS cnt FROM exam_reminders WHERE ${whereSql}`, params),
      pool.query(
        `SELECT * FROM exam_reminders WHERE ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      ),
    ]);

    return res.json({
      settings,
      quizzesSummary: liveQuizRows.map((q) => ({
        id: q.id,
        slug: q.slug || q.id,
        title: q.title,
        quizType: q.quiz_type,
        durationMinutes: Number(q.time_limit_minutes || 60),
        scheduledStart: q.scheduled_start_datetime || '',
        activeReminders: Number(q.active_reminders || 0),
        notifiedCount: Number(q.notified_count || 0),
      })),
      reminders: {
        items: remRows.map((r) => ({
          id: r.id,
          quizId: r.quiz_id,
          quizTitle: r.quiz_title,
          userEmail: r.user_email,
          userName: r.user_name || '',
          scheduledStart: r.scheduled_start || '',
          status: r.status || 'active',
          notifiedAt: r.notified_at || null,
          createdAt: r.created_at,
        })),
        total: Number(totalRow?.cnt || 0),
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(Number(totalRow?.cnt || 0) / limit)),
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/live-reminders/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const status = ['active', 'approved', 'muted'].includes(String(req.body?.status)) ? String(req.body.status) : 'active';
    await pool.query('UPDATE exam_reminders SET status = ? WHERE id = ?', [status, id]);
    await recordAuditLog({
      eventType: 'admin_reminder_status_update',
      severity: 'info',
      actorName: 'Admin',
      actorEmail: 'admin',
      actorRole: 'admin',
      actionTitle: `Updated Live Test Reminder Status → ${status}`,
      detailsText: `Reminder ID: ${id}`,
      req,
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/live-reminders/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    await pool.query('DELETE FROM exam_reminders WHERE id = ?', [id]);
    await recordAuditLog({
      eventType: 'admin_reminder_delete',
      severity: 'warning',
      actorName: 'Admin',
      actorEmail: 'admin',
      actorRole: 'admin',
      actionTitle: 'Deleted Live Test Reminder',
      detailsText: `Reminder ID: ${id}`,
      req,
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 5D. ADMIN: Generate Ready-to-Send Reminder Email Draft (Subject + HTML + Plain Text + Opted-In Emails)
app.post('/api/admin/live-reminders/:quizId/email-draft', authenticateAdmin, async (req, res) => {
  try {
    const quizId = String(req.params.quizId || '').trim();
    const [qRows] = await pool.query(
      'SELECT id, slug, title, topic, time_limit_minutes, scheduled_start_datetime, (SELECT COUNT(*) FROM questions WHERE quiz_id = quizzes.id) AS q_count FROM quizzes WHERE id = ? LIMIT 1',
      [quizId]
    );
    if (qRows.length === 0) return res.status(404).json({ error: 'Quiz not found.' });
    const q = qRows[0];
    const [remRows] = await pool.query(
      "SELECT user_email, user_name FROM exam_reminders WHERE quiz_id = ? AND status != 'muted' ORDER BY created_at ASC",
      [quizId]
    );
    const recipients = remRows.map((r) => r.user_email);
    const examUrl = `https://evalnium.com/exam/${encodeURIComponent(q.slug || q.id)}`;
    const whenText = q.scheduled_start_datetime
      ? new Date(q.scheduled_start_datetime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) + ' IST'
      : 'Scheduled Soon';

    const subject = `Reminder: ${q.title} starts on ${whenText}`;
    const builtReminder = buildEditorialEmail({
      to: recipients[0] || 'aspirant@evalnium.com',
      templateId: 'candidate_notice',
      subject,
      preheader: `${Number(q.q_count || 0)} MCQs · ${Number(q.time_limit_minutes || 60)} mins · Starts ${whenText}`,
      heading: `Live Exam Reminder: ${q.title}`,
      bodyText: `Hello Aspirant,\n\nYour scheduled CBT Mock Test on **Evalnium** is starting soon. Join on time to compete on the All-India Leaderboard and unlock your instant weakness diagnosis.`,
      ctaText: 'Open Exam on Evalnium',
      ctaUrl: examUrl,
      richBlocks: {
        type: 'live_reminder',
        examTitle: q.title,
        subject: q.topic || 'Library & Information Science',
        whenText,
        questionCount: Number(q.q_count || 0),
        durationMinutes: Number(q.time_limit_minutes || 60),
      },
    });
    const plainText = builtReminder.text;
    const htmlBody = builtReminder.html;

    await recordAuditLog({
      eventType: 'admin_reminder_email_draft',
      severity: 'info',
      actorName: 'Admin',
      actorEmail: 'admin',
      actorRole: 'admin',
      actionTitle: `Generated Reminder Email Draft: ${q.title}`,
      detailsText: `Opted-in recipients: ${recipients.length}`,
      req,
    });

    return res.json({
      ok: true,
      quizTitle: q.title,
      recipientCount: recipients.length,
      recipients,
      subject,
      plainText,
      htmlBody,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 5E. ADMIN: Broadcast In-App Bell Notification to All Opted-In Students (Creates Announcement + Marks Notified)
app.post('/api/admin/live-reminders/:quizId/broadcast-notification', authenticateAdmin, async (req, res) => {
  try {
    const quizId = String(req.params.quizId || '').trim();
    const [qRows] = await pool.query('SELECT id, title, scheduled_start_datetime FROM quizzes WHERE id = ? LIMIT 1', [quizId]);
    if (qRows.length === 0) return res.status(404).json({ error: 'Quiz not found.' });
    const q = qRows[0];
    const nowIso = new Date().toISOString();
    const [upd] = await pool.query(
      "UPDATE exam_reminders SET notified_at = ? WHERE quiz_id = ? AND status != 'muted'",
      [nowIso, quizId]
    );
    const affected = Number(upd?.affectedRows || 0);
    await recordAuditLog({
      eventType: 'admin_reminder_broadcast',
      severity: 'info',
      actorName: 'Admin',
      actorEmail: 'admin',
      actorRole: 'admin',
      actionTitle: `Broadcasted Live Test Reminder Bell Alert: ${q.title}`,
      detailsText: `Notified ${affected} opted-in students`,
      req,
    });
    return res.json({ ok: true, notifiedCount: affected, notifiedAt: nowIso });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2B-0. STUDENT AI: Flashcards Meta (Subtopics, Bookmarks count, Quota & Admin Settings)
app.get('/api/ai/mistake-flashcards/meta', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === 'admin';
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const [settings, [mRows], [bmRows], [usedRows]] = await Promise.all([
      getAiSettings(),
      pool.query(
        "SELECT m.question_id, q.subtopic_tags, q.topic FROM user_mistakes m LEFT JOIN questions q ON q.id = m.question_id WHERE LOWER(TRIM(m.candidate_email)) = ? AND m.status = 'active'",
        [normEmail]
      ),
      candidate.uid
        ? pool.query('SELECT COUNT(*) AS cnt FROM bookmarks WHERE uid = ?', [candidate.uid])
        : pool.query('SELECT COUNT(*) AS cnt FROM bookmarks b INNER JOIN users u ON u.uid = b.uid WHERE LOWER(TRIM(u.email)) = ?', [normEmail]),
      pool.query(
        "SELECT COUNT(*) AS cnt FROM ai_usage_logs WHERE actor_email = ? AND feature = 'mistake_flashcards' AND cached = 0 AND COALESCE(quota_exempt, 0) = 0 AND created_at LIKE ?",
        [normEmail, `${todayPrefix}%`]
      ),
    ]);

    const genericSkip = new Set(['general', 'library and information science', 'library science', 'lis', 'ugc net', 'ugc net lis', 'general knowledge']);
    const subMap = new Map();
    const subDisp = new Map();
    for (const r of mRows) {
      const tags = String(r.subtopic_tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !genericSkip.has(t.toLowerCase()));
      for (const t of tags.slice(0, 2)) {
        const k = t.toLowerCase();
        subMap.set(k, (subMap.get(k) || 0) + 1);
        if (!subDisp.has(k)) subDisp.set(k, t);
      }
    }
    const subtopics = Array.from(subMap.entries())
      .map(([k, count]) => ({ subtopic: subDisp.get(k) || k, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 40);

    const usedToday = Number(usedRows[0]?.cnt || 0);
    const dailyLimit = settings.dailyFlashcardsLimit || 2;
    return res.json({
      enabled: Boolean(settings.enabled && settings.enableFlashcards),
      activeMistakeCount: mRows.length,
      bookmarksCount: Number(bmRows[0]?.cnt || 0),
      subtopics,
      dailyLimit,
      usedToday,
      remainingToday: isAdmin ? 999 : Math.max(0, dailyLimit - usedToday),
      cardsPerDeck: settings.flashcardsPerDeck || 10,
      minMistakesRequired: settings.minMistakesForFlashcards || 3,
      isAdminBypass: isAdmin,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2B-1. STUDENT: Instant Zero-Cost Bank Flashcards (All Active Mistakes or Bookmarks, Filtered by Subtopic)
app.get('/api/ai/mistake-flashcards/instant', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const source = req.query.source === 'bookmarks' ? 'bookmarks' : 'mistakes';
    const subtopic = String(req.query.subtopic || '').trim().toLowerCase();

    let rows = [];
    if (source === 'bookmarks') {
      const [bRows] = candidate.uid
        ? await pool.query(
            'SELECT b.question_id, b.quiz_title, b.question_json, q.subtopic_tags, q.topic AS db_topic FROM bookmarks b LEFT JOIN questions q ON q.id = b.question_id WHERE b.uid = ? ORDER BY b.bookmarked_at DESC LIMIT 120',
            [candidate.uid]
          )
        : await pool.query(
            'SELECT b.question_id, b.quiz_title, b.question_json, q.subtopic_tags, q.topic AS db_topic FROM bookmarks b INNER JOIN users u ON u.uid = b.uid LEFT JOIN questions q ON q.id = b.question_id WHERE LOWER(TRIM(u.email)) = ? ORDER BY b.bookmarked_at DESC LIMIT 120',
            [normEmail]
          );
      rows = bRows;
    } else {
      const [mRows] = await pool.query(
        "SELECT m.question_id, m.quiz_title, m.wrong_count, m.question_json, q.subtopic_tags, q.topic AS db_topic FROM user_mistakes m LEFT JOIN questions q ON q.id = m.question_id WHERE LOWER(TRIM(m.candidate_email)) = ? AND m.status = 'active' ORDER BY m.wrong_count DESC, m.last_missed_at DESC LIMIT 150",
        [normEmail]
      );
      rows = mRows;
    }

    const cards = [];
    for (const r of rows) {
      if (subtopic && subtopic !== 'all') {
        const hay = `${r.subtopic_tags || ''} ${r.db_topic || ''} ${r.quiz_title || ''}`.toLowerCase();
        if (!hay.includes(subtopic)) continue;
      }
      let q = {};
      try {
        const parsed = JSON.parse(r.question_json || '{}');
        q = parsed?.question || parsed || {};
      } catch { q = {}; }
      const front = String(q.questionEnglish || q.questionText || '').trim();
      if (!front) continue;
      const ansOpt = (Array.isArray(q.options) ? q.options : []).find(
        (o) => String(o.id).toUpperCase() === String(q.correctOptionId || '').toUpperCase()
      );
      const ansLine = ansOpt ? `(${ansOpt.id}) ${ansOpt.text}` : String(q.correctOptionId || '');
      const expl = String(q.explanationEnglish || q.explanation || '').trim();
      const back = expl ? `${ansLine}\n\n${expl}` : ansLine;
      const primaryTag = String(r.subtopic_tags || '').split(',').map((t) => t.trim()).filter(Boolean)[0] || r.db_topic || r.quiz_title || 'LIS';
      cards.push({
        questionId: String(r.question_id || ''),
        topic: String(primaryTag).slice(0, 42),
        front,
        back,
      });
    }

    return res.json({
      title: source === 'bookmarks' ? 'Saved Bookmarks Instant Deck' : (subtopic && subtopic !== 'all' ? `${req.query.subtopic} — Instant Deck` : 'All Active Mistakes — Instant Deck'),
      mode: 'instant',
      source,
      subtopic: subtopic || 'all',
      cards,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2B-2. STUDENT: Save Flashcard Mastery & Review-Again Progress (MySQL, Zero AI Cost)
app.post('/api/ai/mistake-flashcards/progress', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const masteredIndices = Array.isArray(req.body?.masteredIndices) ? req.body.masteredIndices.map(Number).filter((n) => Number.isInteger(n) && n >= 0) : [];
    const reviewAgainIndices = Array.isArray(req.body?.reviewAgainIndices) ? req.body.reviewAgainIndices.map(Number).filter((n) => Number.isInteger(n) && n >= 0) : [];
    const cacheKey = `mistake_flashcards:${normEmail}`;
    const [rows] = await pool.query('SELECT response_json FROM ai_cache WHERE cache_key = ? LIMIT 1', [cacheKey]);
    if (rows.length === 0 || !rows[0].response_json) {
      return res.json({ success: true, masteredIndices, reviewAgainIndices });
    }
    const obj = JSON.parse(rows[0].response_json);
    obj.masteredIndices = masteredIndices;
    obj.reviewAgainIndices = reviewAgainIndices;
    await pool.query('UPDATE ai_cache SET response_json = ? WHERE cache_key = ?', [JSON.stringify(obj), cacheKey]);
    return res.json({ success: true, masteredIndices, reviewAgainIndices });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2B. STUDENT AI: Mistake-to-Flashcards (Exam-Night Rapid Revision with Subtopic Filter & Unseen Rotation)
app.post('/api/ai/mistake-flashcards', aiStudentLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Please sign in to generate AI Revision Flashcards.' });
  }
  try {
    const settings = await getAiSettings();
    if (!settings.enabled || !settings.enableFlashcards) {
      return res.status(403).json({ error: 'AI Flashcards are currently paused by the administrator.' });
    }
    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === 'admin';
    const force = req.body?.force === true;
    const source = req.body?.source === 'bookmarks' ? 'bookmarks' : 'mistakes';
    const subtopic = String(req.body?.subtopic || 'all').trim();
    const subtopicLower = subtopic.toLowerCase();
    const excludeIds = new Set(Array.isArray(req.body?.excludeIds) ? req.body.excludeIds.map(String) : []);
    const cacheKey = `mistake_flashcards:${normEmail}`;

    if (!force && source === 'mistakes' && (!subtopicLower || subtopicLower === 'all')) {
      const cached = await getAiCache(cacheKey, 12 * 60 * 60 * 1000);
      if (cached) {
        await logAiUsage({ feature: 'mistake_flashcards', actorEmail: normEmail, actorRole: isAdmin ? 'admin' : 'student', model: settings.model, cached: true, promptSummary: 'Mistake Notebook Flashcards' });
        return res.json({ ...cached, cached: true });
      }
    }

    // Dedicated Daily Flashcards Limit check (Admin bypassed)
    if (!isAdmin) {
      const todayPrefix = new Date().toISOString().slice(0, 10);
      const [fcUsedRows] = await pool.query(
        "SELECT COUNT(*) AS cnt FROM ai_usage_logs WHERE actor_email = ? AND feature = 'mistake_flashcards' AND cached = 0 AND COALESCE(quota_exempt, 0) = 0 AND created_at LIKE ?",
        [normEmail, `${todayPrefix}%`]
      );
      if (Number(fcUsedRows[0]?.cnt || 0) >= (settings.dailyFlashcardsLimit || 2)) {
        return res.status(429).json({
          error: `Daily AI Flashcard deck limit reached (${settings.dailyFlashcardsLimit || 2}/day). Switch to "Instant Bank" mode for unlimited free revision!`,
        });
      }
    }

    const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
    if (!quota.allowed) {
      return res.status(429).json({ error: `Daily AI limit reached (${settings.dailyLimitPerStudent}/day). Use "Instant Bank" mode for unlimited free flashcards!` });
    }

    let rawRows = [];
    if (source === 'bookmarks') {
      const [bRows] = candidate.uid
        ? await pool.query(
            'SELECT b.question_id, b.quiz_title, b.question_json, q.subtopic_tags, q.topic AS db_topic FROM bookmarks b LEFT JOIN questions q ON q.id = b.question_id WHERE b.uid = ? ORDER BY b.bookmarked_at DESC LIMIT 80',
            [candidate.uid]
          )
        : await pool.query(
            'SELECT b.question_id, b.quiz_title, b.question_json, q.subtopic_tags, q.topic AS db_topic FROM bookmarks b INNER JOIN users u ON u.uid = b.uid LEFT JOIN questions q ON q.id = b.question_id WHERE LOWER(TRIM(u.email)) = ? ORDER BY b.bookmarked_at DESC LIMIT 80',
            [normEmail]
          );
      rawRows = bRows;
    } else {
      const [mRows] = await pool.query(
        "SELECT m.question_id, m.quiz_title, m.wrong_count, m.question_json, q.subtopic_tags, q.topic AS db_topic FROM user_mistakes m LEFT JOIN questions q ON q.id = m.question_id WHERE LOWER(TRIM(m.candidate_email)) = ? AND m.status = 'active' ORDER BY m.wrong_count DESC, m.last_missed_at DESC LIMIT 100",
        [normEmail]
      );
      rawRows = mRows;
    }

    if (subtopicLower && subtopicLower !== 'all') {
      rawRows = rawRows.filter((r) => `${r.subtopic_tags || ''} ${r.db_topic || ''} ${r.quiz_title || ''}`.toLowerCase().includes(subtopicLower));
    }

    const minReq = source === 'mistakes' && (!subtopicLower || subtopicLower === 'all') ? (settings.minMistakesForFlashcards || 3) : 1;
    if (!isAdmin && rawRows.length < minReq) {
      return res.status(400).json({
        error: source === 'bookmarks'
          ? 'No matching saved bookmarks found for this filter.'
          : `At least ${minReq} active mistakes are needed to build an AI Flashcard deck (you currently have ${rawRows.length}).`,
      });
    }
    if (rawRows.length === 0) {
      return res.status(400).json({ error: 'No matching questions found for this filter.' });
    }

    // Rotate to unseen mistakes first so Regenerate gives FRESH cards instead of repeating the same 15!
    const cardsTarget = Math.min(20, Math.max(5, Number(settings.flashcardsPerDeck) || 10));
    const unseen = rawRows.filter((r) => !excludeIds.has(String(r.question_id)));
    const seen = rawRows.filter((r) => excludeIds.has(String(r.question_id)));
    const chosenRows = [...unseen, ...seen].slice(0, Math.min(20, cardsTarget + 4));

    const itemsText = chosenRows.map((m, idx) => {
      let q = {};
      try {
        const parsed = JSON.parse(m.question_json || '{}');
        q = parsed?.question || parsed || {};
      } catch {}
      const stem = (q.questionEnglish || q.questionText || '').slice(0, 220);
      const ansOpt = (q.options || []).find((o) => String(o.id).toUpperCase() === String(q.correctOptionId || '').toUpperCase());
      const tag = String(m.subtopic_tags || '').split(',')[0]?.trim() || m.db_topic || m.quiz_title || 'LIS';
      return `${idx + 1}. [${tag}] ${stem} => Correct: ${ansOpt ? ansOpt.text : q.correctOptionId}`;
    }).join('\n');

    const parsed = await callGeminiJson({
      model: settings.model,
      systemInstruction: `You create ultra-crisp, exam-night revision flashcards for UGC NET LIS & Librarian Recruitment students from their missed/bookmarked questions. Return STRICT JSON with keys: "title" (short title), "cards" (array of ${Math.min(cardsTarget, chosenRows.length)} objects each with "topic" short 2-3 word LIS subtopic tag, "front" concise active-recall question, and "back" crisp 1-2 line factual answer + year/author/edition memory hook).`,
      userPrompt: `Create rapid-revision flashcards (${source}${subtopicLower !== 'all' ? `, subtopic: ${subtopic}` : ''}):\n\n${itemsText}`,
    });

    const sourceQuestionIds = chosenRows.map((r) => String(r.question_id || '')).filter(Boolean);
    const result = {
      title: String(parsed.title || 'Rapid Revision Flashcards').trim(),
      mode: 'ai',
      source,
      subtopic: subtopic || 'all',
      sourceQuestionIds,
      masteredIndices: [],
      reviewAgainIndices: [],
      cards: Array.isArray(parsed.cards)
        ? parsed.cards.slice(0, cardsTarget).map((c) => ({
            topic: String(c?.topic || 'LIS').trim(),
            front: String(c?.front || '').trim(),
            back: String(c?.back || '').trim(),
          })).filter((c) => c.front && c.back)
        : [],
    };

    await setAiCache(cacheKey, 'mistake_flashcards', settings.model, result);
    await logAiUsage({
      feature: 'mistake_flashcards',
      actorEmail: normEmail,
      actorRole: isAdmin ? 'admin' : 'student',
      model: settings.model,
      cached: false,
      promptSummary: `${result.cards.length} flashcards (${source}/${subtopic})`,
      requestPayload: { source, subtopic, cardsTarget, rotatedUnseen: unseen.length },
      responsePayload: result,
    });
    recordAuditLog({
      eventType: 'ai_flashcards',
      severity: 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: isAdmin ? 'admin' : 'student',
      actionTitle: `AI Revision Flashcards (${result.cards.length} cards): ${candidate.name || normEmail}`,
      detailsText: `Source: ${source} | Subtopic: ${subtopic} | Cards: ${result.cards.length} | Model: ${settings.model}.`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ ...result, cached: false });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// 2C. STUDENT AI: Doubts Hub First-Response AI Assistant (Cached per doubt/question)
app.post('/api/ai/doubt-assist', aiStudentLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Please sign in to use AI Doubt Assistant.' });
  }
  try {
    const settings = await getAiSettings();
    if (!settings.enabled || !settings.enableQuestionTutor) {
      return res.status(403).json({ error: 'AI Doubt Assistant is currently paused by the administrator.' });
    }

    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === 'admin';
    const doubtId = String(req.body?.doubtId || '').trim().slice(0, 80);
    const doubtText = String(req.body?.doubtText || '').trim().slice(0, 1200);
    const questionText = String(req.body?.questionText || '').trim().slice(0, 1200);
    if (!doubtText) {
      return res.status(400).json({ error: 'Doubt text is required.' });
    }

    const cacheKey = `doubt_assist:${doubtId || crypto.createHash('md5').update(doubtText).digest('hex')}`;
    const cached = await getAiCache(cacheKey);
    if (cached) {
      await logAiUsage({ feature: 'doubt_assist', actorEmail: normEmail, actorRole: 'student', model: settings.model, cached: true, promptSummary: doubtText.slice(0, 100) });
      return res.json({ ...cached, cached: true });
    }

    const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
    if (!quota.allowed) {
      return res.status(429).json({ error: `Daily AI limit reached (${settings.dailyLimitPerStudent}/day).` });
    }

    const parsed = await callGeminiJson({
      model: settings.model,
      systemInstruction: `You are a helpful Library & Information Science (LIS) & UGC NET academic tutor answering a student doubt clearly and accurately. Do NOT reveal the exam option letter if the student is still practicing; instead explain the core concept clearly in 3-4 sentences. Return STRICT JSON with keys: "answer" (clear explanation), "keyTakeaway" (1 short exam-ready sentence).`,
      userPrompt: `Context Question: ${questionText || 'General LIS Doubt'}\n\nStudent Doubt: ${doubtText}`,
    });

    const result = {
      answer: String(parsed.answer || '').trim(),
      keyTakeaway: String(parsed.keyTakeaway || '').trim(),
    };

    await setAiCache(cacheKey, 'doubt_assist', settings.model, result);
    await logAiUsage({ feature: 'doubt_assist', actorEmail: normEmail, actorRole: 'student', model: settings.model, cached: false, promptSummary: doubtText.slice(0, 100) });
    recordAuditLog({
      eventType: 'ai_doubt_assist',
      severity: 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: 'student',
      actionTitle: `AI Doubt Assistant Used: ${candidate.name || normEmail}`,
      detailsText: `Doubt #${doubtId || 'inline'}: ${doubtText.slice(0, 160)}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ ...result, cached: false });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// 3. STUDENT AI: Job Eligibility Checker & Interview Prep Helper
// One-Time Saved Career Profile + Remaining AI Quota Status
app.get("/api/ai/career-profile", async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: "Authentication required." });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === "admin";
    const [settings, [rows]] = await Promise.all([
      getAiSettings(),
      pool.query("SELECT profile_json FROM user_career_profiles WHERE user_email = ? LIMIT 1", [normEmail]),
    ]);
    const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
    let profile = null;
    if (rows.length > 0 && rows[0].profile_json) {
      try { profile = JSON.parse(rows[0].profile_json); } catch {}
    }
    return res.json({
      profile: profile || {
        degree: "MLIS",
        marksDivision: "60%+ (First Class)",
        age: "26",
        category: "UR",
        hasNet: false,
        hasPhd: false,
        experienceYears: "0",
        skills: ["Koha", "MARC 21"],
      },
      quota: {
        used: quota.used,
        limit: settings.dailyLimitPerStudent,
        remaining: quota.remaining,
        isAdminBypass: Boolean(quota.isAdminBypass),
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put("/api/ai/career-profile", async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: "Authentication required." });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const profile = {
      degree: String(req.body?.degree || "MLIS").trim().slice(0, 80),
      marksDivision: String(req.body?.marksDivision || "60%+ (First Class)").trim().slice(0, 60),
      age: String(req.body?.age || "26").trim().slice(0, 10),
      category: String(req.body?.category || "UR").trim().slice(0, 24),
      hasNet: Boolean(req.body?.hasNet),
      hasPhd: Boolean(req.body?.hasPhd),
      experienceYears: String(req.body?.experienceYears || "0").trim().slice(0, 40),
      skills: Array.isArray(req.body?.skills) ? req.body.skills.map((s) => String(s).trim()).filter(Boolean).slice(0, 12) : [],
      customNote: String(req.body?.customNote || "").trim().slice(0, 300),
    };
    await pool.query(
      "INSERT INTO user_career_profiles (user_email, profile_json, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE profile_json = VALUES(profile_json), updated_at = VALUES(updated_at)",
      [normEmail, JSON.stringify(profile), new Date().toISOString()]
    );
    return res.json({ success: true, profile });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/ai/job-eligibility', aiStudentLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Please sign in to check eligibility & get interview questions.' });
  }
  try {
    const settings = await getAiSettings();
    if (!settings.enabled || !settings.enableJobEligibility) {
      return res.status(403).json({ error: 'AI Job Eligibility Helper is currently paused by the administrator.' });
    }

    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === "admin";
    const jobId = String(req.body?.jobId || '').trim();
    const degree = String(req.body?.degree || '').trim().slice(0, 120);
    const marksDivision = String(req.body?.marksDivision || '60%+ (First Class)').trim().slice(0, 60);
    const age = String(req.body?.age || '26').trim().slice(0, 10);
    const category = String(req.body?.category || 'UR').trim().slice(0, 24);
    const hasNet = Boolean(req.body?.hasNet);
    const hasPhd = Boolean(req.body?.hasPhd);
    const experienceYears = String(req.body?.experienceYears || '0').trim().slice(0, 40);
    const skills = Array.isArray(req.body?.skills)
      ? req.body.skills.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
      : [];
    const customNote = String(req.body?.customNote || "").trim().slice(0, 300);

    if (!jobId || !degree) {
      return res.status(400).json({ error: 'Job ID and your highest LIS degree are required.' });
    }

    // Auto-save candidate career profile for future 1-click pre-fill
    const savedProfileObj = { degree, marksDivision, age, category, hasNet, hasPhd, experienceYears, skills, customNote };
    pool.query(
      "INSERT INTO user_career_profiles (user_email, profile_json, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE profile_json = VALUES(profile_json), updated_at = VALUES(updated_at)",
      [normEmail, JSON.stringify(savedProfileObj), new Date().toISOString()]
    ).catch(() => {});

    const [jobRows] = await pool.query('SELECT * FROM lis_jobs WHERE id = ? LIMIT 1', [jobId]);
    if (jobRows.length === 0) {
      return res.status(404).json({ error: 'Job listing not found.' });
    }
    const job = jobRows[0];

    const skillsKey = [...skills].map((s) => s.toLowerCase()).sort().join(",") + "|" + customNote.toLowerCase();
    const cacheKey = `job_elig_v2:${jobId}:${degree.toLowerCase()}:${marksDivision.toLowerCase()}:${age}:${category.toLowerCase()}:${hasNet ? 1 : 0}:${hasPhd ? 1 : 0}:${experienceYears}:${crypto.createHash("md5").update(skillsKey).digest("hex").slice(0, 8)}`;
    const cached = await getAiCache(cacheKey);
    if (cached) {
      await logAiUsage({ feature: 'job_eligibility', actorEmail: normEmail, actorRole: isAdmin ? 'admin' : 'student', model: settings.model, cached: true, promptSummary: `${job.title} (${degree}, ${category})` });
      return res.json({ ...cached, cached: true });
    }

    const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
    if (!quota.allowed) {
      return res.status(429).json({ error: `Daily AI limit reached (${settings.dailyLimitPerStudent}/day). Cached job reports remain free & instant!` });
    }

    const parsed = await callGeminiJson({
      model: settings.model,
      useWebSearch: Boolean(settings.enableCareerWebSearch),
      systemInstruction: `You are a strict, accurate Indian Government Library & Information Science (LIS) recruitment eligibility auditor (IIT/NIT/AIIMS/KVS/NVS/DSSSB/Central Univ).
CRITICAL GROUNDING RULE: Evaluate strictly based on the provided official job fields below. Apply standard Central Govt age relaxation rules (OBC-NCL +3 yrs, SC/ST +5 yrs, PwBD +10 yrs) ONLY when age_limit is mentioned. Never invent requirements not in the notification — if a detail (like exact minimum percentage or experience pay level) is not explicitly stated, mark its clause status as "verify" and tell the candidate to confirm in the official PDF.
Return STRICT JSON:
{
  "verdict": "Eligible" | "Partially Eligible" | "Not Eligible",
  "matchScore": 85,
  "summary": "1-2 crisp sentences",
  "clauseChecklist": [
    { "criterion": "Qualification", "status": "met" | "gap" | "verify", "detail": "Short exact comparison" },
    { "criterion": "Age & Relaxation", "status": "met" | "gap" | "verify", "detail": "..." },
    { "criterion": "Marks / Division", "status": "met" | "gap" | "verify", "detail": "..." },
    { "criterion": "Experience", "status": "met" | "gap" | "verify", "detail": "..." },
    { "criterion": "LIS Automation Skills", "status": "met" | "gap" | "verify", "detail": "..." }
  ],
  "documentsChecklist": ["4-6 exact documents to keep ready before applying"],
  "reasons": ["2-3 concise bullet points"],
  "missingRequirements": ["0-3 clear gaps or items to verify"],
  "interviewQuestions": [{ "question": "...", "tip": "1-sentence practical answer hint" }]
}`,
      userPrompt: `Official Job Notification Fields:
- Job Title: ${job.title}
- Organization: ${job.organization}
- Category: ${job.category}
- Qualification Required: ${job.qualification || 'Not specified'}
- Age Limit: ${job.age_limit || 'Not specified'}
- Pay Scale: ${job.pay_scale || 'Not specified'}
- Selection Process: ${job.selection_process || 'Not specified'}
- Application Mode: ${job.application_mode || 'Not specified'}
- Summary / Details: ${String(job.summary || job.description || '').slice(0, 1400)}

Candidate Profile:
- Highest LIS Degree: ${degree}
- Marks / Division: ${marksDivision}
- Age: ${age} years
- Reservation Category: ${category}
- UGC NET / State SET Qualified: ${hasNet ? 'Yes' : 'No'}
- PhD in LIS: ${hasPhd ? 'Yes' : 'No'}
- Relevant Library Experience: ${experienceYears} years
- Technical / Automation Skills: ${skills.length > 0 ? skills.join(", ") : "None listed"}
- Candidate Special Note / Extra Certifications: ${customNote || "None"}`,
    });

    const validVerdict = ['Eligible', 'Partially Eligible', 'Not Eligible'].includes(parsed.verdict)
      ? parsed.verdict
      : 'Partially Eligible';

    const validStatus = (s) => (['met', 'gap', 'verify'].includes(s) ? s : 'verify');
    const result = {
      verdict: validVerdict,
      matchScore: Math.max(0, Math.min(100, Math.round(Number(parsed.matchScore ?? (validVerdict === 'Eligible' ? 88 : validVerdict === 'Partially Eligible' ? 62 : 28))))),
      summary: String(parsed.summary || '').trim(),
      clauseChecklist: Array.isArray(parsed.clauseChecklist)
        ? parsed.clauseChecklist.slice(0, 6).map((c) => ({
            criterion: String(c?.criterion || 'Requirement').slice(0, 60),
            status: validStatus(c?.status),
            detail: String(c?.detail || '').slice(0, 240),
          }))
        : [],
      documentsChecklist: Array.isArray(parsed.documentsChecklist)
        ? parsed.documentsChecklist.map(String).slice(0, 7)
        : [],
      reasons: Array.isArray(parsed.reasons) ? parsed.reasons.map(String).slice(0, 5) : [],
      missingRequirements: Array.isArray(parsed.missingRequirements) ? parsed.missingRequirements.map(String).slice(0, 5) : [],
      interviewQuestions: Array.isArray(parsed.interviewQuestions)
        ? parsed.interviewQuestions.slice(0, 6).map((iq) => ({
            question: String(iq?.question || ''),
            tip: String(iq?.tip || ''),
          }))
        : [],
    };

    await setAiCache(cacheKey, 'job_eligibility', settings.model, result);
    await logAiUsage({ feature: 'job_eligibility', actorEmail: normEmail, actorRole: isAdmin ? 'admin' : 'student', model: settings.model, cached: false, promptSummary: `${job.title} (${degree}, ${category})` });
    recordAuditLog({
      eventType: 'ai_job_eligibility',
      severity: 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: isAdmin ? 'admin' : 'student',
      actionTitle: `AI Job Eligibility (${result.verdict} · ${result.matchScore}%): ${job.title}`,
      detailsText: `Candidate: ${candidate.name || normEmail} | Degree: ${degree} (${marksDivision}) | Age: ${age} (${category}) | NET: ${hasNet ? 'Yes' : 'No'} | Exp: ${experienceYears}y`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({
      ...result,
      cached: false,
      remainingQuota: isAdmin ? 999 : Math.max(0, quota.remaining - 1),
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// 4. ADMIN AI: Parse Raw Job Notification Text into Structured LisJob Form Fields
app.post('/api/admin/ai/parse-job', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getAiSettings();
    if (!settings.enabled || !settings.enableAdminJobAutofill) {
      return res.status(403).json({ error: 'Admin AI Job Auto-Fill is disabled in AI Studio settings.' });
    }
    const rawText = String(req.body?.rawText || '').trim();
    if (rawText.length < 30) {
      return res.status(400).json({ error: 'Please paste at least 30 characters of the job notification text.' });
    }

    const parsed = await callGeminiJson({
      model: settings.model,
      systemInstruction: `You extract Indian Library & Information Science (LIS) job/event notifications into structured JSON for Evalnium Jobs Studio. Leave any unknown field as empty string "". Return STRICT JSON with keys:
"title", "organization", "category" (one of: "permanent", "trainee", "walkin", "contractual", "deputation", "school", "admission", "conference"), "state" (Indian state/UT name or "All India"), "location" (city, state), "advtNumber", "vacanciesCount", "payScale", "qualification", "ageLimit", "applicationFee", "applicationMode" (e.g. "Online Portal", "Hard Copy / Speed Post", "Walk-in Interview", "Email Application"), "appointmentPeriod", "selectionProcess", "requiredDocuments", "lastDate" (YYYY-MM-DD or ""), "lastDateTime" (e.g. "5:00 PM" or ""), "officialWebsiteUrl", "officialNotificationUrl", "summary" (2-4 crisp bullet points or clean paragraph), "tags" (array of 3-5 short keywords).`,
      userPrompt: `Extract job fields from this notification:\n\n${rawText.slice(0, 12000)}`,
    });

    const jobObj = Array.isArray(parsed)
      ? (parsed[0] || {})
      : (parsed?.job && typeof parsed.job === 'object' ? parsed.job : (parsed || {}));

    await logAiUsage({ feature: 'admin_job_autofill', actorEmail: 'admin', actorRole: 'admin', model: settings.model, cached: false, promptSummary: String(jobObj.title || rawText.slice(0, 80)) });

    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `AI Auto-Filled Job Draft: "${String(jobObj.title || 'Untitled').slice(0, 80)}"`,
      detailsText: `Parsed notification text (${rawText.length} chars) using ${settings.model}.`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true, job: jobObj });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// 5. ADMIN AI: Generate Accurate LIS Explanation + Clean Hindi Translation for an MCQ
app.post('/api/admin/ai/generate-explanation', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getAiSettings();
    if (!settings.enabled || !settings.enableAdminExplanationGen) {
      return res.status(403).json({ error: 'Admin AI Explanation Generator is disabled in AI Studio settings.' });
    }

    const questionText = String(req.body?.questionText || '').trim();
    const options = Array.isArray(req.body?.options) ? req.body.options.slice(0, 6) : [];
    const correctOptionId = String(req.body?.correctOptionId || '').trim();
    const includeHindi = req.body?.includeHindi !== false;

    if (!questionText) {
      return res.status(400).json({ error: 'Question text is required.' });
    }

    const optLines = options.map((o) => `(${o.id}) ${o.text}`).join('\n');
    const parsed = await callGeminiJson({
      model: settings.model,
      systemInstruction: `You are an authoritative UGC NET Library & Information Science professor. Generate a crisp, factually accurate explanation for this MCQ (2-3 sentences). ${includeHindi ? 'Also provide a natural, accurate Hindi (Devanagari) translation of the question and explanation.' : ''} Return STRICT JSON with keys: "explanationEnglish", "explanationHindi", "questionHindi".`,
      userPrompt: `Question:\n${questionText}\n\nOptions:\n${optLines}\n\nCorrect Answer: ${correctOptionId || 'Not specified'}`,
    });

    await logAiUsage({ feature: 'admin_explanation_gen', actorEmail: 'admin', actorRole: 'admin', model: settings.model, cached: false, promptSummary: questionText.slice(0, 100) });
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `AI Generated MCQ Explanation & Hindi`,
      detailsText: `Question: ${questionText.slice(0, 140)} | Model: ${settings.model}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({
      success: true,
      explanationEnglish: String(parsed.explanationEnglish || '').trim(),
      explanationHindi: String(parsed.explanationHindi || '').trim(),
      questionHindi: String(parsed.questionHindi || '').trim(),
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// ADMIN AI STUDIO: Overview, KPIs, Usage Logs & Settings
app.get('/api/admin/ai/overview', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getAiSettings();
    const { key, source } = await resolveGeminiApiKey();
    const todayPrefix = new Date().toISOString().slice(0, 10);

    const [[kpiRows], [todayRows], [featureRows], [recentRows]] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*) AS total_calls,
          SUM(CASE WHEN cached = 1 THEN 1 ELSE 0 END) AS cache_hits,
          COUNT(DISTINCT CASE WHEN actor_role = 'student' THEN actor_email END) AS unique_students
        FROM ai_usage_logs
      `),
      pool.query('SELECT COUNT(*) AS today_calls FROM ai_usage_logs WHERE created_at LIKE ?', [`${todayPrefix}%`]),
      pool.query(`
        SELECT feature, COUNT(*) AS total, SUM(CASE WHEN cached = 1 THEN 1 ELSE 0 END) AS cached_count
        FROM ai_usage_logs
        GROUP BY feature
        ORDER BY total DESC
      `),
      pool.query('SELECT * FROM ai_usage_logs ORDER BY id DESC LIMIT 40'),
    ]);

    const totalCalls = Number(kpiRows[0]?.total_calls || 0);
    const cacheHits = Number(kpiRows[0]?.cache_hits || 0);

    return res.json({
      settings,
      hasApiKey: Boolean(key),
      maskedKey: maskApiKey(key),
      keySource: source,
      kpis: {
        totalCalls,
        cacheHits,
        cacheHitRate: totalCalls > 0 ? Math.round((cacheHits / totalCalls) * 100) : 0,
        todayCalls: Number(todayRows[0]?.today_calls || 0),
        uniqueStudents: Number(kpiRows[0]?.unique_students || 0),
      },
      featureBreakdown: featureRows.map((r) => ({
        feature: r.feature,
        total: Number(r.total || 0),
        cachedCount: Number(r.cached_count || 0),
      })),
      recentLogs: recentRows.map((r) => ({
        id: r.id,
        feature: r.feature,
        actorEmail: r.actor_email,
        actorRole: r.actor_role,
        model: r.model,
        cached: r.cached === 1,
        promptSummary: r.prompt_summary || '',
        createdAt: r.created_at || '',
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/ai/settings', authenticateAdmin, async (req, res) => {
  try {
    const next = sanitizeAiSettings(req.body?.settings || req.body);
    await pool.query(
      `INSERT INTO system_settings (setting_key, setting_value)
       VALUES ('ai_suite_settings', ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [JSON.stringify(next)]
    );
    aiSettingsCache = { at: Date.now(), value: next };

    // Optional: save or clear Gemini API key stored in DB (never logged in plaintext!)
    if (typeof req.body?.geminiApiKey === 'string') {
      const trimmedKey = req.body.geminiApiKey.trim();
      if (trimmedKey) {
        if ((!trimmedKey.startsWith('AIza') && !trimmedKey.startsWith('AQ.')) || trimmedKey.length < 30) {
          return res.status(400).json({ error: 'Invalid Gemini API key format. Keys must start with "AIza" (AI Studio) or "AQ." (Vertex AI / Google Cloud).' });
        }
        await pool.query(
          `INSERT INTO system_settings (setting_key, setting_value)
           VALUES ('gemini_api_key', ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
          [trimmedKey]
        );
      }
    } else if (req.body?.clearApiKey === true) {
      await pool.query("DELETE FROM system_settings WHERE setting_key = 'gemini_api_key'");
    }

    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `Updated AI Studio Settings (Enabled: ${next.enabled ? 'ON' : 'OFF'}, Model: ${next.model})`,
      detailsText: `DailyLimit: ${next.dailyLimitPerStudent}/student | Tutor: ${next.enableQuestionTutor} | StudyPlan: ${next.enableWeaknessPlan} | JobElig: ${next.enableJobEligibility} | JobAutofill: ${next.enableAdminJobAutofill} | ExpGen: ${next.enableAdminExplanationGen}.`,
      ipAddress: req.ip || '127.0.0.1',
    });

    const { key, source } = await resolveGeminiApiKey();
    return res.json({ success: true, settings: next, hasApiKey: Boolean(key), maskedKey: maskApiKey(key), keySource: source });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/ai/test', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getAiSettings();
    const reply = await callGeminiJson({
      model: settings.model,
      systemInstruction: 'Return JSON {"ok": true, "message": "Connected to Evalnium AI"}',
      userPrompt: 'Ping',
    });
    return res.json({ success: true, model: settings.model, reply });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// =========================================================================
// IN-APP NOTIFICATION BELL (Logged-in Users Only + Persistent Clear All)
// =========================================================================

app.get('/api/notifications', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const [stateRows] = await pool.query(
      'SELECT cleared_before, read_ids_json FROM user_notifications_state WHERE user_email = ? LIMIT 1',
      [normEmail]
    );
    const defaultCutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
    const clearedBefore = stateRows[0]?.cleared_before || null;
    const cutoffIso = clearedBefore && clearedBefore > defaultCutoff ? clearedBefore : defaultCutoff;

    let readIds = new Set();
    if (stateRows[0]?.read_ids_json) {
      try {
        const parsed = JSON.parse(stateRows[0].read_ids_json);
        if (Array.isArray(parsed)) readIds = new Set(parsed.map(String));
      } catch { /* ignore */ }
    }

    const [[quizRows], [jobRows], [doubtReplyRows], [reminderAlertRows]] = await Promise.all([
      pool.query(
        'SELECT id, slug, title, quiz_type, created_at FROM quizzes WHERE is_published = 1 AND created_at > ? ORDER BY created_at DESC LIMIT 12',
        [cutoffIso]
      ),
      pool.query(
        'SELECT id, slug, title, organization, created_at FROM lis_jobs WHERE is_published = 1 AND created_at > ? ORDER BY created_at DESC LIMIT 10',
        [cutoffIso]
      ),
      pool.query(
        `SELECT d.id, d.quiz_id, d.question_id, d.user_name, d.role, d.comment, d.created_at
         FROM question_discussions d
         WHERE d.created_at > ?
           AND LOWER(TRIM(COALESCE(d.user_email, ''))) != ?
           AND EXISTS (
             SELECT 1 FROM question_discussions mine
             WHERE mine.quiz_id = d.quiz_id
               AND mine.question_id = d.question_id
               AND LOWER(TRIM(COALESCE(mine.user_email, ''))) = ?
           )
         ORDER BY d.created_at DESC
         LIMIT 10`,
        [cutoffIso.slice(0, 19).replace("T", " "), normEmail, normEmail]
      ),
      pool.query(
        "SELECT id, quiz_id, quiz_title, scheduled_start, notified_at FROM exam_reminders WHERE LOWER(TRIM(user_email)) = ? AND status != 'muted' AND notified_at IS NOT NULL AND notified_at > ? ORDER BY notified_at DESC LIMIT 10",
        [normEmail, cutoffIso]
      ).catch(() => [[]]),
    ]);

    const items = [];
    for (const r of reminderAlertRows) {
      const id = `rem:${r.id}:${r.notified_at}`;
      items.push({
        id,
        type: 'live_contest',
        title: `Live Test Reminder: ${r.quiz_title}`,
        subtitle: r.scheduled_start
          ? `Starts ${new Date(r.scheduled_start).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })} IST`
          : 'Your opted-in live test is starting soon!',
        targetTab: 'user',
        targetId: r.quiz_id,
        createdAt: r.notified_at,
        isRead: readIds.has(id),
      });
    }
    for (const q of quizRows) {
      const id = `quiz:${q.id}`;
      const isLive = q.quiz_type === 'live_contest';
      items.push({
        id,
        type: isLive ? 'live_contest' : 'new_quiz',
        title: isLive ? `Live Contest: ${q.title}` : `New Mock Test: ${q.title}`,
        subtitle: isLive ? 'Join the live timed contest now' : 'Free NTA-style CBT paper added',
        targetTab: 'user',
        targetId: q.slug || q.id,
        createdAt: q.created_at,
        isRead: readIds.has(id),
      });
    }

    for (const j of jobRows) {
      const id = `job:${j.id}`;
      items.push({
        id,
        type: 'new_job',
        title: `New LIS Job: ${j.title}`,
        subtitle: j.organization || 'Latest Librarian / LIS Recruitment',
        targetTab: 'jobs',
        targetId: j.slug || j.id,
        createdAt: j.created_at,
        isRead: readIds.has(id),
      });
    }

    for (const r of doubtReplyRows) {
      const id = `doubt:${r.id}`;
      const isOfficial = r.role === 'admin' || r.role === 'faculty';
      items.push({
        id,
        type: 'doubt_reply',
        title: isOfficial ? `Faculty replied to your doubt` : `${r.user_name || 'A learner'} replied to your doubt`,
        subtitle: String(r.comment || '').slice(0, 90),
        targetTab: 'doubts',
        targetId: r.question_id || '',
        createdAt: r.created_at,
        isRead: readIds.has(id),
      });
    }

    items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const limited = items.slice(0, 25);
    const unreadCount = limited.filter((it) => !it.isRead).length;

    return res.json({ items: limited, unreadCount });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/notifications/read', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const idsToMark = Array.isArray(req.body?.ids)
      ? req.body.ids.map(String).filter(Boolean).slice(0, 50)
      : (req.body?.id ? [String(req.body.id)] : []);

    const [rows] = await pool.query(
      'SELECT read_ids_json FROM user_notifications_state WHERE user_email = ? LIMIT 1',
      [normEmail]
    );
    let existing = [];
    if (rows[0]?.read_ids_json) {
      try {
        const parsed = JSON.parse(rows[0].read_ids_json);
        if (Array.isArray(parsed)) existing = parsed.map(String);
      } catch { /* ignore */ }
    }
    const merged = Array.from(new Set([...existing, ...idsToMark])).slice(-150);
    const nowIso = new Date().toISOString();
    await pool.query(
      `INSERT INTO user_notifications_state (user_email, read_ids_json, updated_at)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE read_ids_json = VALUES(read_ids_json), updated_at = VALUES(updated_at)`,
      [normEmail, JSON.stringify(merged), nowIso]
    );
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/notifications/clear', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const nowIso = new Date().toISOString();
    await pool.query(
      `INSERT INTO user_notifications_state (user_email, cleared_before, read_ids_json, updated_at)
       VALUES (?, ?, '[]', ?)
       ON DUPLICATE KEY UPDATE cleared_before = VALUES(cleared_before), read_ids_json = '[]', updated_at = VALUES(updated_at)`,
      [normEmail, nowIso, nowIso]
    );
    recordAuditLog({
      eventType: 'notifications_cleared',
      severity: 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: 'student',
      actionTitle: `Cleared In-App Notifications: ${candidate.name || normEmail}`,
      detailsText: `Cleared all notifications prior to ${nowIso}.`,
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.json({ success: true, clearedBefore: nowIso });

  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// BANK-FIRST AI CUSTOM TOPIC PRACTICE QUIZ GENERATOR
// Searches Evalnium uploaded question bank FIRST, optionally fills remaining via Gemini
// =========================================================================


// Topic Practice Meta: returns Admin limits, student daily usage, full-exam unlock status, and Weakest Topic chip
let popularSubtopicsCache = { at: 0, items: [] };
async function getPopularSubtopicsCached() {
  if (popularSubtopicsCache.items.length > 0 && Date.now() - popularSubtopicsCache.at < 5 * 60 * 1000) {
    return popularSubtopicsCache.items;
  }
  try {
    const [tagRows] = await pool.query(
      `SELECT q.subtopic_tags
       FROM questions q
       INNER JOIN quizzes qz ON qz.id = q.quiz_id
       WHERE qz.is_published = 1
         AND (qz.hide_result_questions IS NULL OR qz.hide_result_questions = 0)
         AND q.subtopic_tags IS NOT NULL AND TRIM(q.subtopic_tags) != ""`
    );
    const genericSkip = new Set(["general", "library and information science", "library science", "lis", "ugc net", "ugc net lis", "general knowledge", "lis foundations"]);
    const freqMap = new Map();
    const displayMap = new Map();
    for (const r of tagRows) {
      const parts = String(r.subtopic_tags || "").split(",").map((t) => t.trim()).filter(Boolean);
      const seenInQ = new Set();
      for (const rawTag of parts) {
        const key = rawTag.toLowerCase();
        if (key.length < 2 || genericSkip.has(key) || seenInQ.has(key)) continue;
        seenInQ.add(key);
        freqMap.set(key, (freqMap.get(key) || 0) + 1);
        if (!displayMap.has(key)) displayMap.set(key, rawTag);
      }
    }
    const items = Array.from(freqMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([k, count]) => ({ topic: displayMap.get(k) || k, count }));
    popularSubtopicsCache = { at: Date.now(), items };
    return items;
  } catch {
    return popularSubtopicsCache.items;
  }
}

app.get("/api/ai/topic-quiz/meta", async (req, res) => {
  try {
    const [settings, popularTopics, syllabusPresets, [majorRows]] = await Promise.all([
      getAiSettings(),
      getPopularSubtopicsCached(),
      getSyllabusPresets(),
      pool.query(
        `SELECT COALESCE(NULLIF(TRIM(qz.topic), ''), NULLIF(TRIM(q.topic), '')) AS subj, COUNT(*) AS cnt
         FROM questions q
         INNER JOIN quizzes qz ON qz.id = q.quiz_id
         WHERE qz.is_published = 1 AND (qz.hide_result_questions IS NULL OR qz.hide_result_questions = 0)
         GROUP BY subj
         HAVING subj IS NOT NULL AND CHAR_LENGTH(subj) >= 2
         ORDER BY cnt DESC
         LIMIT 25`
      ),
    ]);
    const majorSubjects = majorRows.map((r) => ({ subject: String(r.subj), count: Number(r.cnt || 0) }));
    const candidate = getAuthenticatedCandidate(req);
    if (!candidate || !candidate.email) {
      return res.json({
        maxQuestions: settings.maxTopicPracticeQuestions,
        popularTopics,
        majorSubjects,
        syllabusPresets,
        bankOnlyDefault: settings.topicPracticeBankOnlyDefault,
        exemptBankOnlyPyqFromLimit: Boolean(settings.exemptBankOnlyPyqFromLimit),
        dailyLimit: settings.dailyTopicPracticeLimit,
        minFullExamsRequired: settings.minFullExamsForTopicPractice,
        usedToday: 0,
        remainingToday: settings.dailyTopicPracticeLimit,
        completedFullExams: 0,
        weakestTopic: null,
      });
    }
    const normEmail = String(candidate.email).toLowerCase().trim();
    const todayPrefix = new Date().toISOString().slice(0, 10);

    const [[usedRows], [attemptRows], [mistakeRows]] = await Promise.all([
      pool.query(
        "SELECT COUNT(*) AS cnt FROM ai_usage_logs WHERE actor_email = ? AND feature = 'topic_quiz_session' AND created_at LIKE ?",
        [normEmail, `${todayPrefix}%`]
      ),
      pool.query(
        "SELECT COUNT(DISTINCT quiz_id) AS cnt FROM results WHERE LOWER(TRIM(COALESCE(candidate_email, ''))) = ?",
        [normEmail]
      ),
      pool.query(
        `SELECT m.question_id, m.wrong_count, q.subtopic_tags, q.topic
         FROM user_mistakes m
         LEFT JOIN questions q ON q.id = m.question_id
         WHERE LOWER(TRIM(m.candidate_email)) = ? AND m.status = 'active'
         ORDER BY m.wrong_count DESC
         LIMIT 60`,
        [normEmail]
      ),
    ]);

    const usedToday = Number(usedRows[0]?.cnt || 0);
    const completedFullExams = Number(attemptRows[0]?.cnt || 0);

    // Derive sharpest Weakest Topic from active mistakes (preferring specific subtopic_tags over generic paper topic)
    const genericSkip = new Set(["general", "library and information science", "library science", "lis", "ugc net", "general knowledge"]);
    const tagScore = new Map();
    const tagDisplay = new Map();
    for (const r of mistakeRows) {
      const weight = Math.max(1, Number(r.wrong_count || 1));
      const rawTags = String(r.subtopic_tags || "")
        .split(",")
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !genericSkip.has(t.toLowerCase()));
      const candidates = rawTags.length > 0 ? [rawTags[0]] : (r.topic && !genericSkip.has(String(r.topic).toLowerCase().trim()) ? [String(r.topic).trim()] : []);
      for (const c of candidates) {
        const key = c.toLowerCase();
        tagScore.set(key, (tagScore.get(key) || 0) + weight);
        if (!tagDisplay.has(key)) tagDisplay.set(key, c);
      }
    }
    let weakestTopic = null;
    if (tagScore.size > 0) {
      const sorted = Array.from(tagScore.entries()).sort((a, b) => b[1] - a[1]);
      weakestTopic = { topic: tagDisplay.get(sorted[0][0]) || sorted[0][0], wrongCount: sorted[0][1] };
    }

    return res.json({
      maxQuestions: settings.maxTopicPracticeQuestions,
      bankOnlyDefault: settings.topicPracticeBankOnlyDefault,
      exemptBankOnlyPyqFromLimit: Boolean(settings.exemptBankOnlyPyqFromLimit),
      dailyLimit: settings.dailyTopicPracticeLimit,
      minFullExamsRequired: settings.minFullExamsForTopicPractice,
      usedToday,
      remainingToday: Math.max(0, settings.dailyTopicPracticeLimit - usedToday),
      completedFullExams,
      weakestTopic,
      popularTopics,
      majorSubjects,
      syllabusPresets,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Mistake Notebook Bridge: sync wrong Verified Bank questions from Topic Practice into user_mistakes
app.post("/api/ai/topic-quiz/sync-mistakes", async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: "Authentication required." });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const uid = String(candidate.uid || normEmail);
    const items = Array.isArray(req.body?.mistakes) ? req.body.mistakes.slice(0, 20) : [];
    const validItems = items
      .map((m) => ({
        questionId: String(m?.questionId || "").trim(),
        selectedOptionId: String(m?.selectedOptionId || "SKIPPED").trim().slice(0, 40),
      }))
      .filter((m) => m.questionId && !m.questionId.startsWith("ai_topic_"));

    if (validItems.length === 0) {
      return res.json({ success: true, syncedCount: 0 });
    }

    const qIds = validItems.map((m) => m.questionId);
    const [qRows] = await pool.query(
      `SELECT q.id, q.quiz_id, q.topic, q.question_text, q.question_english, q.question_hindi,
              q.correct_option_id, q.explanation, q.explanation_english, q.explanation_hindi,
              qz.title AS quiz_title
       FROM questions q
       INNER JOIN quizzes qz ON qz.id = q.quiz_id
       WHERE q.id IN (?)`,
      [qIds]
    );
    const [optRows] = await pool.query(
      "SELECT question_id, option_letter, option_text FROM options WHERE question_id IN (?) ORDER BY option_letter ASC",
      [qIds]
    );
    const optMap = new Map();
    for (const o of optRows) {
      if (!optMap.has(o.question_id)) optMap.set(o.question_id, []);
      optMap.get(o.question_id).push({ id: o.option_letter, text: o.option_text });
    }
    const selMap = new Map(validItems.map((v) => [v.questionId, v.selectedOptionId]));
    const nowIso = new Date().toISOString();
    let syncedCount = 0;

    for (const r of qRows) {
      const qObj = {
        id: r.id,
        questionText: r.question_english || r.question_text || "",
        questionEnglish: r.question_english || r.question_text || "",
        questionHindi: r.question_hindi || undefined,
        options: optMap.get(r.id) || [],
        correctOptionId: String(r.correct_option_id || "").trim().toUpperCase(),
        explanation: r.explanation_english || r.explanation || "",
        explanationEnglish: r.explanation_english || r.explanation || "",
        explanationHindi: r.explanation_hindi || undefined,
        topic: r.topic || "Library and Information Science",
      };
      const selected = selMap.get(r.id) || "SKIPPED";
      await pool.query(
        `INSERT INTO user_mistakes
          (uid, candidate_email, candidate_name, quiz_id, quiz_title, question_id, question_json, last_selected_option, wrong_count, retest_attempts, consecutive_correct, status, first_missed_at, last_missed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 'active', ?, ?)
         ON DUPLICATE KEY UPDATE
          wrong_count = wrong_count + 1,
          consecutive_correct = 0,
          status = 'active',
          last_selected_option = VALUES(last_selected_option),
          last_missed_at = VALUES(last_missed_at),
          question_json = VALUES(question_json)`,
        [uid, normEmail, candidate.name || "Candidate", r.quiz_id, r.quiz_title || "Topic Practice", r.id, JSON.stringify(qObj), selected, nowIso, nowIso]
      );
      syncedCount++;
    }

    if (syncedCount > 0) {
      recordAuditLog({
        eventType: "topic_practice_mistakes",
        severity: "info",
        actorName: candidate.name || "Student",
        actorEmail: normEmail,
        actorRole: "student",
        actionTitle: `Synced ${syncedCount} Topic Practice Mistakes to Mistake Notebook`,
        detailsText: `Topic: ${String(req.body?.topic || "").slice(0, 100)}`,
        ipAddress: req.ip || "127.0.0.1",
      });
    }

    return res.json({ success: true, syncedCount });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/ai/topic-quiz', aiStudentLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Please sign in to launch Custom Topic Practice.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === 'admin';
    const settings = await getAiSettings();
    const practiceMode = ['subtopic', 'subject', 'syllabus_unit'].includes(String(req.body?.mode || ''))
      ? String(req.body.mode)
      : 'subtopic';
    const syllabusExamId = String(req.body?.syllabusExamId || '').trim();
    const syllabusUnitId = String(req.body?.syllabusUnitId || '').trim();
    let rawTopic = String(req.body?.topic || '').trim().slice(0, 120);
    let resolvedSyllabusUnit = null;
    let resolvedSyllabusExam = null;
    if (practiceMode === 'syllabus_unit' && syllabusExamId && syllabusUnitId) {
      const allPresets = await getSyllabusPresets();
      resolvedSyllabusExam = allPresets.find((p) => p.id === syllabusExamId) || null;
      resolvedSyllabusUnit = resolvedSyllabusExam?.units.find((u) => u.id === syllabusUnitId) || null;
      if (resolvedSyllabusUnit) {
        rawTopic = `${resolvedSyllabusUnit.code}: ${resolvedSyllabusUnit.title}`.slice(0, 120);
      }
    }
    const maxAllowedQ = settings.maxTopicPracticeQuestions || 15;
    const requestedCount = Math.min(maxAllowedQ, Math.max(5, Math.round(Number(req.body?.count) || Math.min(10, maxAllowedQ))));
    const bankOnly = req.body?.bankOnly === true;
    const drillSource = String(req.body?.source || 'topic_search').trim();
    const isExemptPyqBankDrill = Boolean(settings.exemptBankOnlyPyqFromLimit && bankOnly && drillSource === 'pyq_weightage');

    // Gate 1: Minimum Full Exams Required (Admin-configurable; 0 disables; Admins exempt)
    if (!isAdmin && settings.minFullExamsForTopicPractice > 0) {
      const [attRows] = await pool.query(
        "SELECT COUNT(DISTINCT quiz_id) AS cnt FROM results WHERE LOWER(TRIM(COALESCE(candidate_email, ''))) = ?",
        [normEmail]
      );
      const completedCount = Number(attRows[0]?.cnt || 0);
      if (completedCount < settings.minFullExamsForTopicPractice) {
        return res.status(403).json({
          code: "MIN_EXAMS_REQUIRED",
          completedCount,
          requiredCount: settings.minFullExamsForTopicPractice,
          error: `Complete at least ${settings.minFullExamsForTopicPractice} full mock exam${settings.minFullExamsForTopicPractice === 1 ? "" : "s"} first to unlock Custom Topic Practice (you have completed ${completedCount}).`,
        });
      }
    }

    // Gate 2: Daily Topic Practice Limit / Student + 30-Min Same-Topic Grace Window (prevents double-count on reload/device switch)
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const thirtyMinAgoIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const [[tqUsedRows], [graceRows]] = await Promise.all([
      pool.query(
        "SELECT COUNT(*) AS cnt FROM ai_usage_logs WHERE actor_email = ? AND feature = 'topic_quiz_session' AND COALESCE(quota_exempt, 0) = 0 AND created_at LIKE ?",
        [normEmail, `${todayPrefix}%`]
      ),
      pool.query(
        "SELECT id FROM ai_usage_logs WHERE actor_email = ? AND feature = 'topic_quiz_session' AND created_at >= ? AND LOWER(prompt_summary) LIKE ? LIMIT 1",
        [normEmail, thirtyMinAgoIso, `drill: ${rawTopic.toLowerCase()} (%`]
      ),
    ]);
    const tqUsedToday = Number(tqUsedRows[0]?.cnt || 0);
    const isSameTopicGrace = graceRows.length > 0;
    if (!isAdmin && !isExemptPyqBankDrill && !isSameTopicGrace && tqUsedToday >= settings.dailyTopicPracticeLimit) {
      return res.status(429).json({
        error: `Daily Topic Practice limit reached (${settings.dailyTopicPracticeLimit}/day). Attempt full mock tests or review your Mistake Notebook!`,
      });
    }

    if (rawTopic.length < 2) {
      return res.status(400).json({ error: 'Please enter a topic (e.g. Colon Classification, MARC 21, Five Laws, Teaching Aptitude).' });
    }

    // Build LIS-aware acronym/synonym expansion + keyword tokens
    const LIS_SYNONYMS = {
      ddc: ["ddc", "dewey decimal", "dewey", "melvil dewey", "relative index", "phoenix schedule"],
      "dewey decimal classification": ["dewey decimal", "ddc", "melvil dewey", "relative index"],
      cc: ["colon classification", "pmest", "ranganathan", "facet formula", "fundamental categories", "phase relation"],
      "colon classification": ["colon classification", "pmest", "facet", "ranganathan", "phase relation"],
      udc: ["udc", "universal decimal", "paul otlet", "henri la fontaine"],
      "universal decimal classification": ["universal decimal", "udc", "paul otlet"],
      marc: ["marc", "marc 21", "marc21", "iso 2709", "bibliographic record"],
      "marc 21": ["marc 21", "marc21", "marc", "iso 2709"],
      "five laws": ["five laws", "first law", "second law", "third law", "fourth law", "fifth law", "every reader", "every book", "growing organism"],
      opac: ["opac", "web opac", "online public access"],
      koha: ["koha", "ilms", "library automation", "libsys", "soul"],
      dspace: ["dspace", "institutional repository", "eprints", "greenstone", "oai-pmh"],
      ifla: ["ifla", "frbr", "isbd", "lrm"],
      aacr: ["aacr", "aacr2", "rda", "cataloguing", "ccc"],
      rda: ["rda", "frbr", "aacr", "cataloguing"],
      bibliometrics: ["bibliometrics", "scientometrics", "lotka", "bradford", "zipf", "h-index", "impact factor", "citation"],
      "reference service": ["reference service", "ready reference", "long range reference", "cas", "sdi"],
      "library legislation": ["public libraries act", "madras public", "model public library", "library legislation", "delivery of books"],
      "research methodology": ["hypothesis", "sampling", "chi-square", "anova", "plagiarism", "research design"],
      "teaching aptitude": ["teaching", "pedagogy", "bloom", "evaluation", "micro-teaching"],
      classification: ["classification", "ddc", "dewey decimal", "colon classification", "cc", "udc", "universal decimal", "knowledge organization", "library classification", "facet"],
      ranganathan: ["ranganathan", "s.r. ranganathan", "s r ranganathan", "five laws", "colon classification"],
      "s.r. ranganathan": ["s.r. ranganathan", "ranganathan", "five laws", "colon classification"],
      ipr: ["ipr", "intellectual property", "intellectual property rights", "copyright", "patent", "trademark"],
      "intellectual property rights": ["intellectual property rights", "ipr", "copyright", "patent"],
      cataloguing: ["cataloguing", "cataloging", "cataloguing standards", "aacr", "aacr2", "rda", "marc 21", "ccc"],
      cataloging: ["cataloguing", "cataloging", "cataloguing standards", "aacr", "aacr2", "rda", "marc 21", "ccc"],
    };

    const normLower = rawTopic.toLowerCase().trim();
    const stop = new Set(["the", "and", "for", "of", "in", "to", "on", "by", "with", "a", "an", "mcq", "mcqs", "quiz", "test", "questions", "library", "science"]);
    const baseTokens = normLower
      .split(/[\s,/&-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !stop.has(t))
      .slice(0, 5);

    const expandedSet = new Set([normLower, ...baseTokens]);
    for (const [key, syns] of Object.entries(LIS_SYNONYMS)) {
      if (normLower === key || baseTokens.includes(key) || normLower.includes(key)) {
        for (const s of syns) expandedSet.add(s);
      }
    }
    const searchTerms = Array.from(expandedSet).filter((t) => t.length >= 2).slice(0, 8);

    const likeConditions = [];
    const params = [];
    for (const term of searchTerms) {
      const like = `%${term}%`;
      likeConditions.push("(LOWER(COALESCE(q.subtopic_tags, '')) LIKE ? OR LOWER(COALESCE(q.topic, '')) LIKE ? OR LOWER(COALESCE(q.question_english, q.question_text, '')) LIKE ? OR LOWER(COALESCE(q.explanation_english, q.explanation, '')) LIKE ? OR LOWER(COALESCE(qz.title, '')) LIKE ?)");
      params.push(like, like, like, like, like);
    }

    let selectedRows = [];

    // Direct fast path for Syllabus Unit or Major Subject Practice Mode
    if (practiceMode === 'syllabus_unit' && resolvedSyllabusUnit && resolvedSyllabusExam) {
      const [allPubRows] = await pool.query(
        `SELECT q.id, q.quiz_id, q.topic, q.subtopic_tags, q.syllabus_unit, q.question_text, q.question_english, q.question_hindi,
                q.correct_option_id, q.explanation, q.explanation_english, q.explanation_hindi,
                qz.title AS quiz_title
         FROM questions q
         INNER JOIN quizzes qz ON qz.id = q.quiz_id
         WHERE qz.is_published = 1
           AND (qz.hide_result_questions IS NULL OR qz.hide_result_questions = 0)
           AND (
             qz.quiz_type NOT IN ('live_contest', 'scheduled_unlock')
             OR EXISTS (
               SELECT 1 FROM results r_done
               WHERE r_done.quiz_id = qz.id AND LOWER(TRIM(COALESCE(r_done.candidate_email, ''))) = ?
             )
           )
           AND (q.question_type IS NULL OR q.question_type = 'mcq')
           AND q.correct_option_id IS NOT NULL AND q.correct_option_id != ''`,
        [normEmail]
      );
      const targetKey = `${resolvedSyllabusExam.id.toLowerCase()}::${resolvedSyllabusUnit.id.toLowerCase()}`;
      const matched = allPubRows.filter((r) => {
        const expU = String(r.syllabus_unit || '').trim().toLowerCase();
        if (expU && (expU === targetKey || expU === resolvedSyllabusUnit.id.toLowerCase())) return true;
        const tags = String(r.subtopic_tags || '').split(',').map((t) => t.trim()).filter(Boolean);
        return tags.some((t) => doesTagMatchUnit(t, resolvedSyllabusUnit));
      });
      for (let i = matched.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [matched[i], matched[j]] = [matched[j], matched[i]];
      }
      selectedRows = matched.slice(0, requestedCount);
    } else if (practiceMode === 'subject') {
      const [subjRows] = await pool.query(
        `SELECT q.id, q.quiz_id, q.topic, q.subtopic_tags, q.question_text, q.question_english, q.question_hindi,
                q.correct_option_id, q.explanation, q.explanation_english, q.explanation_hindi,
                qz.title AS quiz_title
         FROM questions q
         INNER JOIN quizzes qz ON qz.id = q.quiz_id
         WHERE qz.is_published = 1
           AND (qz.hide_result_questions IS NULL OR qz.hide_result_questions = 0)
           AND (
             qz.quiz_type NOT IN ('live_contest', 'scheduled_unlock')
             OR EXISTS (
               SELECT 1 FROM results r_done
               WHERE r_done.quiz_id = qz.id AND LOWER(TRIM(COALESCE(r_done.candidate_email, ''))) = ?
             )
           )
           AND (q.question_type IS NULL OR q.question_type = 'mcq')
           AND q.correct_option_id IS NOT NULL AND q.correct_option_id != ''
           AND (LOWER(TRIM(COALESCE(qz.topic, ''))) = LOWER(?) OR LOWER(TRIM(COALESCE(q.topic, ''))) = LOWER(?))
         ORDER BY RAND()
         LIMIT ?`,
        [normEmail, rawTopic, rawTopic, requestedCount]
      );
      selectedRows = subjRows;
    }

    if (selectedRows.length === 0 && practiceMode === 'subtopic') {
    // Step 1: Fetch up to 60 candidate questions from Admin uploaded Question Bank
    const [rawBankRows] = await pool.query(
      `SELECT q.id, q.quiz_id, q.topic, q.subtopic_tags, q.question_text, q.question_english, q.question_hindi,
              q.correct_option_id, q.explanation, q.explanation_english, q.explanation_hindi,
              qz.title AS quiz_title
       FROM questions q
       INNER JOIN quizzes qz ON qz.id = q.quiz_id
       WHERE qz.is_published = 1
         AND (qz.hide_result_questions IS NULL OR qz.hide_result_questions = 0)
         AND (
           qz.quiz_type NOT IN ('live_contest', 'scheduled_unlock')
           OR EXISTS (
             SELECT 1 FROM results r_done
             WHERE r_done.quiz_id = qz.id AND LOWER(TRIM(COALESCE(r_done.candidate_email, ''))) = ?
           )
         )
         AND (q.question_type IS NULL OR q.question_type = \x27mcq\x27)
         AND q.correct_option_id IS NOT NULL AND q.correct_option_id != \x27\x27
         AND (${likeConditions.join(" OR ")})
       LIMIT 60`,
      [normEmail, ...params]
    );

    // Score candidates with strict word-boundary matching so "ddc" never matches substrings inside unrelated words
    const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const termRegexes = searchTerms.map((t) => ({ term: t, re: new RegExp(`\\b${escRe(t)}\\b`, "i") }));
    const exactTopicRe = new RegExp(`\\b${escRe(normLower)}\\b`, "i");

    const scoredCandidates = rawBankRows
      .map((r) => {
        const stem = String(r.question_english || r.question_text || "");
        const exp = String(r.explanation_english || r.explanation || "");
        const qTopic = String(r.topic || "");
        const qTags = String(r.subtopic_tags || "");
        const qzTitle = String(r.quiz_title || "");
        let score = 0;
        let isTagMatch = false;
        if (qTags && exactTopicRe.test(qTags)) { score += 18; isTagMatch = true; }
        if (exactTopicRe.test(stem)) score += 10;
        if (exactTopicRe.test(qzTitle)) score += 6;
        if (exactTopicRe.test(qTopic)) score += 5;
        if (exactTopicRe.test(exp)) score += 4;
        for (const { re } of termRegexes) {
          if (qTags && re.test(qTags)) { score += 12; isTagMatch = true; }
          if (re.test(stem)) score += 4;
          if (re.test(exp)) score += 2;
          if (re.test(qzTitle)) score += 2;
        }
        return { row: r, score, isTagMatch };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 45);

    // Step 1B: Fast-path if Admin-tagged subtopic_tags already satisfy requestedCount (5ms, 0 AI cost!)
    const taggedDirectRows = scoredCandidates.filter((x) => x.isTagMatch).map((x) => x.row);
    selectedRows = scoredCandidates.map((x) => x.row);

    if (taggedDirectRows.length >= requestedCount) {
      selectedRows = taggedDirectRows.slice(0, requestedCount);
    } else if (scoredCandidates.length > 0) {
      // Layer B: Check ai_cache first (auto-invalidated when published question count changes!)
      try {
        const [cntRows] = await pool.query(
          "SELECT COUNT(*) AS cnt FROM questions q INNER JOIN quizzes qz ON qz.id = q.quiz_id WHERE qz.is_published = 1"
        );
        const pubCount = Number(cntRows[0]?.cnt || 0);
        const curateCacheKey = `topic_bank_curate:${normLower}:${pubCount}`;
        const cachedPick = await getAiCache(curateCacheKey);
        const byId = new Map(scoredCandidates.map(({ row }) => [String(row.id), row]));

        if (cachedPick && Array.isArray(cachedPick.selectedIds)) {
          const curated = cachedPick.selectedIds.map((pid) => byId.get(String(pid))).filter(Boolean);
          selectedRows = curated;
          await logAiUsage({ feature: "topic_bank_curate", actorEmail: normEmail, actorRole: "student", model: "cache", cached: true, promptSummary: rawTopic.slice(0, 120) });
        } else {
          const settings = await getAiSettings();
          const { key } = await resolveGeminiApiKey();
          if (settings.enabled && key) {
            const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
            if (quota.allowed) {
              const compactPool = scoredCandidates.map(({ row }, i) => ({
                id: String(row.id),
                idx: i + 1,
                tags: String(row.subtopic_tags || "").slice(0, 80),
                q: String(row.question_english || row.question_text || "").replace(/\s+/g, " ").slice(0, 220),
              }));
              const aiPick = await callGeminiJson({
                model: settings.model,
                systemInstruction: `You are a strict Library & Information Science (LIS) exam curator.
Given a student requested topic and a list of existing Admin-uploaded bank questions, return ONLY the IDs of questions that are genuinely and specifically about the requested topic.
STRICT RULE: Exclude questions that merely mention the topic as one of 4 unrelated schemes/options unless the core question tests that topic. Order IDs from most directly relevant to least relevant. Return STRICT JSON: { "selectedIds": ["id1", "id2"] }`,
                userPrompt: `Requested Topic: "${rawTopic}"
Max Questions Needed: ${requestedCount}
Uploaded Bank Candidates:
${JSON.stringify(compactPool)}`,
              });
              const pickedIds = Array.isArray(aiPick?.selectedIds) ? aiPick.selectedIds.map(String) : [];
              await setAiCache(curateCacheKey, "topic_bank_curate", settings.model, { selectedIds: pickedIds });
              await logAiUsage({ feature: "topic_bank_curate", actorEmail: normEmail, actorRole: "student", model: settings.model, cached: false, promptSummary: `${rawTopic} -> ${pickedIds.length} bank Qs`.slice(0, 120) });

              if (pickedIds.length > 0) {
                const curated = [];
                for (const pid of pickedIds) {
                  const found = byId.get(pid);
                  if (found && !curated.some((c) => String(c.id) === pid)) {
                    curated.push(found);
                  }
                  if (curated.length >= requestedCount) break;
                }
                selectedRows = curated;
              } else {
                selectedRows = [];
              }
            } else {
              // Quota reached: fall back cleanly to tagged + high-score word-boundary matches
              selectedRows = (taggedDirectRows.length > 0 ? taggedDirectRows : scoredCandidates.map((x) => x.row)).slice(0, requestedCount);
            }
          }
        }
      } catch (aiSelErr) {
        console.warn("[AI Topic Bank Selector fallback]", aiSelErr.message);
        selectedRows = scoredCandidates.slice(0, requestedCount).map((x) => x.row);
      }
    }
    }

    const bankRows = selectedRows.slice(0, requestedCount);

    const bankIds = bankRows.map((r) => r.id);
    const optMap = new Map();
    if (bankIds.length > 0) {
      const [optRows] = await pool.query(
        "SELECT question_id, option_letter, option_text FROM options WHERE question_id IN (?) ORDER BY option_letter ASC",
        [bankIds]
      );
      for (const o of optRows) {
        if (!optMap.has(o.question_id)) optMap.set(o.question_id, []);
        optMap.get(o.question_id).push({ id: o.option_letter, text: o.option_text });
      }
    }

    const bankQuestions = bankRows
      .filter((r) => (optMap.get(r.id) || []).length >= 2)
      .map((r) => ({
        id: r.id,
        questionEnglish: r.question_english || r.question_text || "",
        questionHindi: r.question_hindi || null,
        options: optMap.get(r.id) || [],
        correctOptionId: String(r.correct_option_id).trim().toUpperCase(),
        explanationEnglish: r.explanation_english || r.explanation || "",
        explanationHindi: r.explanation_hindi || null,
        topic: r.topic || rawTopic,
        source: "bank",
        sourceQuizId: r.quiz_id,
        sourceQuizTitle: r.quiz_title || "Evalnium Question Bank",
      }));

    // Step 2: If bank has fewer than requested and AI fill is allowed, generate only the remaining MCQs via Gemini
    let aiQuestions = [];
    const needed = requestedCount - bankQuestions.length;
    if (needed > 0 && !bankOnly) {
      const aiGenCacheKey = `topic_ai_gen:${normLower}:${needed}`;
      const cachedAiGen = await getAiCache(aiGenCacheKey);
      if (cachedAiGen && Array.isArray(cachedAiGen.questions) && cachedAiGen.questions.length > 0) {
        aiQuestions = cachedAiGen.questions.slice(0, needed);
        await logAiUsage({
          feature: "topic_quiz",
          actorEmail: normEmail,
          actorRole: "student",
          model: "cache",
          cached: true,
          promptSummary: `Topic: ${rawTopic} (${bankQuestions.length} bank + ${aiQuestions.length} AI cached)`,
        });
      } else {
        const { key } = await resolveGeminiApiKey();
        if (settings.enabled && key) {
          const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
          if (quota.allowed) {
            const parsed = await callGeminiJson({
              model: settings.model,
              systemInstruction: `You are an expert UGC NET Paper 1 & Library & Information Science (LIS) exam paper setter. Generate ${needed} factually accurate, high-yield NTA-style bilingual MCQs (English + Hindi) on the given topic. Every question must have exactly 4 distinct options with IDs "A", "B", "C", "D" and 1 unambiguously correct answer. Return STRICT JSON: {"questions": [{"questionEnglish": "...", "questionHindi": "...", "options": [{"id": "A", "text": "..."}, {"id": "B", "text": "..."}, {"id": "C", "text": "..."}, {"id": "D", "text": "..."}], "correctOptionId": "A", "explanationEnglish": "2 concise sentences", "explanationHindi": "..."}]}`,
              userPrompt: `Topic: ${rawTopic}\nGenerate exactly ${needed} unique exam-level MCQs.`,
            });

            const rawList = Array.isArray(parsed?.questions) ? parsed.questions : (Array.isArray(parsed) ? parsed : []);
            aiQuestions = rawList.slice(0, needed).map((q, idx) => ({
              id: `ai_topic_${Date.now()}_${idx}`,
              questionEnglish: String(q?.questionEnglish || q?.questionText || "").trim(),
              questionHindi: q?.questionHindi ? String(q.questionHindi).trim() : null,
              options: Array.isArray(q?.options) ? q.options.slice(0, 4).map((o, oi) => ({
                id: String(o?.id || ["A", "B", "C", "D"][oi] || "A").trim().toUpperCase(),
                text: String(o?.text || "").trim(),
              })) : [],
              correctOptionId: String(q?.correctOptionId || "A").trim().toUpperCase(),
              explanationEnglish: String(q?.explanationEnglish || "").trim(),
              explanationHindi: q?.explanationHindi ? String(q.explanationHindi).trim() : null,
              topic: rawTopic,
              source: "ai",
              sourceQuizTitle: "AI Generated Practice",
            })).filter((q) => q.questionEnglish && q.options.length >= 2);

            if (aiQuestions.length > 0) {
              await setAiCache(aiGenCacheKey, "topic_quiz", settings.model, { questions: aiQuestions });
            }
            await logAiUsage({
              feature: "topic_quiz",
              actorEmail: normEmail,
              actorRole: "student",
              model: settings.model,
              cached: false,
              promptSummary: `Topic: ${rawTopic} (${bankQuestions.length} bank + ${aiQuestions.length} AI)`,
            });
          }
        }
      }
    }

    const combined = [...bankQuestions, ...aiQuestions];
    if (combined.length === 0) {
      return res.status(404).json({
        error: bankOnly
          ? `No uploaded questions matched "${rawTopic}" in the question bank. Try a broader keyword or enable AI Fill.`
          : `Could not find or generate questions for "${rawTopic}". Please try another topic.`,
      });
    }

    recordAuditLog({
      eventType: 'ai_topic_quiz',
      severity: 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: 'student',
      actionTitle: `Custom Topic Practice ("${rawTopic}"): ${combined.length} Qs`,
      detailsText: `Candidate: ${candidate.name || normEmail} | Bank Qs: ${bankQuestions.length} | AI Qs: ${aiQuestions.length} | BankOnly: ${bankOnly}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    if (!isSameTopicGrace) {
      await logAiUsage({
        feature: isExemptPyqBankDrill ? "topic_quiz_pyq_bank" : "topic_quiz_session",
        actorEmail: normEmail,
        actorRole: isAdmin ? "admin" : "student",
        model: aiQuestions.length > 0 ? settings.model : "bank",
        cached: aiQuestions.length === 0,
        promptSummary: `${isExemptPyqBankDrill ? '[PYQ Free Bank] ' : ''}Drill: ${rawTopic} (${bankQuestions.length}B + ${aiQuestions.length}AI)`.slice(0, 120),
      });
    }

    // Build up to 3 recommended full papers from matched bank questions
    const recMap = new Map();
    for (const bq of bankQuestions) {
      if (bq.sourceQuizId && !recMap.has(bq.sourceQuizId)) {
        recMap.set(bq.sourceQuizId, { id: bq.sourceQuizId, title: bq.sourceQuizTitle });
      }
    }
    const recommendedQuizzes = Array.from(recMap.values()).slice(0, 3);

    return res.json({
      topic: rawTopic,
      totalCount: combined.length,
      bankCount: bankQuestions.length,
      aiCount: aiQuestions.length,
      remainingToday: (isSameTopicGrace || isExemptPyqBankDrill)
        ? Math.max(0, settings.dailyTopicPracticeLimit - tqUsedToday)
        : Math.max(0, settings.dailyTopicPracticeLimit - (tqUsedToday + 1)),
      dailyLimit: settings.dailyTopicPracticeLimit,
      recommendedQuizzes,
      questions: combined,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// =========================================================================
// STUDENT SAVED AI OUTPUTS + ADVANCED AI LIS CAREER COUNSELOR (Auth Only)
// =========================================================================

// Returns student's own previously generated Study Plan & Flashcards so they stay visible on reload
app.get('/api/ai/my-saved', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const [[planRows], [cardRows]] = await Promise.all([
      pool.query('SELECT response_json, created_at FROM ai_cache WHERE cache_key = ? LIMIT 1', [`study_plan:${normEmail}`]),
      pool.query('SELECT response_json, created_at FROM ai_cache WHERE cache_key = ? LIMIT 1', [`mistake_flashcards:${normEmail}`]),
    ]);
    let studyPlan = null;
    let flashcards = null;
    if (planRows[0]?.response_json) {
      try { studyPlan = { ...JSON.parse(planRows[0].response_json), cached: true, generatedAt: planRows[0].created_at }; } catch { /* ignore */ }
    }
    if (cardRows[0]?.response_json) {
      try { flashcards = { ...JSON.parse(cardRows[0].response_json), cached: true, generatedAt: cardRows[0].created_at }; } catch { /* ignore */ }
    }
    return res.json({ studyPlan, flashcards });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Fetch student's own AI Career Counseling history + Live Jobs + Quota Meta
app.get('/api/ai/career-counselor', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === 'admin';
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const [settings, [rows], [jobRows], [usedRows], [examCntRows]] = await Promise.all([
      getAiSettings(),
      pool.query(
        'SELECT id, profile_json, question_text, response_json, followups_json, model, created_at FROM ai_career_sessions WHERE user_email = ? ORDER BY id DESC LIMIT 20',
        [normEmail]
      ),
      pool.query(
        'SELECT id, slug, title, organization, category, pay_scale, last_date FROM lis_jobs WHERE is_published = 1 ORDER BY created_at DESC LIMIT 40'
      ),
      pool.query(
        'SELECT COUNT(*) AS cnt FROM ai_career_sessions WHERE user_email = ? AND created_at LIKE ?',
        [normEmail, `${todayPrefix}%`]
      ),
      pool.query(
        'SELECT COUNT(*) AS cnt FROM results WHERE LOWER(TRIM(COALESCE(candidate_email, ""))) = ?',
        [normEmail]
      ),
    ]);

    const sessions = rows.map((r) => {
      let profile = {};
      let response = {};
      let followups = [];
      try { profile = JSON.parse(r.profile_json || '{}'); } catch {}
      try { response = JSON.parse(r.response_json || '{}'); } catch {}
      try { followups = JSON.parse(r.followups_json || '[]'); } catch {}
      return {
        id: r.id,
        profile,
        question: r.question_text,
        response,
        followups: Array.isArray(followups) ? followups : [],
        model: r.model,
        createdAt: r.created_at,
      };
    });

    const usedToday = Number(usedRows[0]?.cnt || 0);
    const completedExams = Number(examCntRows[0]?.cnt || 0);
    const dailyLimit = settings.dailyCareerCounselorLimit || 3;
    const minExamsRequired = settings.minExamsForCareerCounselor || 0;

    return res.json({
      sessions,
      liveJobs: jobRows.map((j) => ({
        id: j.id,
        slug: j.slug || j.id,
        title: j.title,
        organization: j.organization || '',
        category: j.category || '',
        payScale: j.pay_scale || '',
        lastDate: j.last_date || '',
      })),
      quota: {
        enabled: Boolean(settings.enabled && settings.enableCareerCounselor),
        dailyLimit,
        usedToday,
        remainingToday: isAdmin ? 999 : Math.max(0, dailyLimit - usedToday),
        followupLimitPerSession: settings.careerFollowupLimitPerSession || 5,
        minExamsRequired,
        completedExams,
        unlocked: isAdmin || completedExams >= minExamsRequired,
        isAdminBypass: isAdmin,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Toggle 90-Day Action Plan step completion checkbox (MySQL, Zero AI Cost)
app.post('/api/ai/career-counselor/:id/progress', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const sessionId = Number(req.params.id);
    const stepIndex = Number(req.body?.stepIndex);
    if (!sessionId || !Number.isInteger(stepIndex) || stepIndex < 0) {
      return res.status(400).json({ error: 'Invalid session or step index.' });
    }
    const [rows] = await pool.query(
      'SELECT response_json FROM ai_career_sessions WHERE id = ? AND user_email = ? LIMIT 1',
      [sessionId, normEmail]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Session not found.' });
    const respObj = JSON.parse(rows[0].response_json || '{}');
    const current = Array.isArray(respObj.completedSteps) ? respObj.completedSteps.map(Number) : [];
    respObj.completedSteps = current.includes(stepIndex)
      ? current.filter((i) => i !== stepIndex)
      : [...current, stepIndex];
    await pool.query('UPDATE ai_career_sessions SET response_json = ? WHERE id = ?', [JSON.stringify(respObj), sessionId]);
    return res.json({ success: true, completedSteps: respObj.completedSteps });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Delete a student's own saved Career Counseling session
app.delete('/api/ai/career-counselor/:id', async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const sessionId = Number(req.params.id);
    if (!sessionId) return res.status(400).json({ error: 'Invalid session ID.' });
    await pool.query('DELETE FROM ai_career_sessions WHERE id = ? AND user_email = ?', [sessionId, normEmail]);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Submit a detailed AI Career Counseling query (matches live open LIS jobs + full strong/weak subjects & subtopics!)
app.post('/api/ai/career-counselor', aiStudentLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: 'Please sign in to use AI Career Advisor.' });
  }
  try {
    const settings = await getAiSettings();
    if (!settings.enabled || !settings.enableCareerCounselor) {
      return res.status(403).json({ error: 'AI Career Counselor is currently paused by the administrator.' });
    }
    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === 'admin';
    const todayPrefix = new Date().toISOString().slice(0, 10);

    const [ccUsedRows] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM ai_career_sessions WHERE user_email = ? AND created_at LIKE ?',
      [normEmail, `${todayPrefix}%`]
    );
    if (!isAdmin && Number(ccUsedRows[0]?.cnt || 0) >= (settings.dailyCareerCounselorLimit || 3)) {
      return res.status(429).json({ error: `Daily Career Counselor limit reached (${settings.dailyCareerCounselorLimit || 3}/day). Review your saved reports or ask a follow-up below.` });
    }

    const deep = await buildStudentDeepAnalytics(normEmail, candidate.uid || null);
    if (!isAdmin && (settings.minExamsForCareerCounselor || 0) > 0 && deep.totalAttempts < settings.minExamsForCareerCounselor) {
      return res.status(403).json({
        error: `Complete at least ${settings.minExamsForCareerCounselor} mock tests first to unlock AI Career Advisor (${deep.totalAttempts}/${settings.minExamsForCareerCounselor} completed).`,
      });
    }

    const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
    if (!quota.allowed) {
      return res.status(429).json({ error: `Daily AI limit reached (${settings.dailyLimitPerStudent}/day). Your past counseling reports remain saved below.` });
    }

    const rawPhdStatus = String(req.body?.phdStatus || (req.body?.hasPhd ? 'completed' : 'none')).toLowerCase();
    const phdStatus = ['none', 'pursuing', 'completed'].includes(rawPhdStatus) ? rawPhdStatus : 'none';
    const skills = Array.isArray(req.body?.skills)
      ? req.body.skills.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
      : [];
    const targetJobId = String(req.body?.targetJobId || '').trim().slice(0, 100);

    const profile = {
      degree: String(req.body?.degree || 'MLIS').slice(0, 80),
      marksDivision: String(req.body?.marksDivision || '60%+ (First Class)').slice(0, 60),
      age: String(req.body?.age || '26').slice(0, 10),
      category: String(req.body?.category || 'UR').slice(0, 24),
      hasNet: Boolean(req.body?.hasNet),
      phdStatus,
      hasPhd: phdStatus === 'completed',
      experienceYears: String(req.body?.experienceYears || '0').slice(0, 40),
      preferredSector: String(req.body?.preferredSector || 'IIT / NIT / Central University').slice(0, 100),
      targetLocation: String(req.body?.targetLocation || 'All India').slice(0, 80),
      skills,
      targetJobId,
      language: req.body?.language === 'hi' ? 'hi' : 'en',
    };
    const question = String(req.body?.question || '').trim().slice(0, 1200);
    if (question.length < 5) {
      return res.status(400).json({ error: 'Please describe your career question or goal (at least 5 characters).' });
    }

    // Sync saved career profile for seamless pre-fill across Jobs & Counselor
    pool.query(
      'INSERT INTO user_career_profiles (user_email, profile_json, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE profile_json = VALUES(profile_json), updated_at = VALUES(updated_at)',
      [normEmail, JSON.stringify({ degree: profile.degree, marksDivision: profile.marksDivision, age: profile.age, category: profile.category, hasNet: profile.hasNet, hasPhd: profile.hasPhd, phdStatus: profile.phdStatus, experienceYears: profile.experienceYears, skills: profile.skills }), new Date().toISOString()]
    ).catch(() => {});

    const [[openJobs], [selectedJobRows]] = await Promise.all([
      pool.query('SELECT id, slug, title, organization, category, pay_scale, qualification, last_date FROM lis_jobs WHERE is_published = 1 ORDER BY created_at DESC LIMIT 18'),
      targetJobId
        ? pool.query('SELECT * FROM lis_jobs WHERE id = ? OR slug = ? LIMIT 1', [targetJobId, targetJobId])
        : Promise.resolve([[]]),
    ]);

    const selectedJob = selectedJobRows[0] || null;
    const selectedJobBlock = selectedJob
      ? `\nSPECIFIC TARGET VACANCY SELECTED BY CANDIDATE (Evaluate fit & build roadmap specifically for this post!):\n- Title: ${selectedJob.title}\n- Organization: ${selectedJob.organization}\n- Category: ${selectedJob.category}\n- Qualification: ${selectedJob.qualification || 'Not specified'}\n- Age Limit: ${selectedJob.age_limit || 'Not specified'}\n- Pay Scale: ${selectedJob.pay_scale || 'Not specified'}\n- Selection Process: ${selectedJob.selection_process || 'Not specified'}\n- Summary: ${String(selectedJob.summary || selectedJob.description || '').slice(0, 1000)}\n`
      : '';

    const strongSubjects = deep.subjectBreakdown.filter((s) => s.avgPct >= 60);
    const weakSubjects = deep.subjectBreakdown.filter((s) => s.avgPct < 60);
    const topWeakSubtopics = deep.allWeakSubtopics.filter((s) => s.activeCount > 0).slice(0, 10);
    const strongSubtopicsFromTime = deep.subtopicTimeStats.filter((s) => s.questionCount >= 2 && s.accuracyPct >= 65).sort((a, b) => b.accuracyPct - a.accuracyPct).slice(0, 8);
    const masteredSubtopics = deep.allWeakSubtopics.filter((s) => s.masteredCount > 0).slice(0, 8);

    const avgScorePct = deep.totalAttempts > 0
      ? Math.round((deep.recentResults.reduce((acc, r) => acc + Number(r.percentage || 0), 0) / Math.max(1, deep.recentResults.length)) * 10) / 10
      : 0;

    const sylSummary = await computeStudentSyllabusSummary(deep.subtopicTimeStats, deep.allWeakSubtopics, deep.targetExam);
    const examPerfContext = deep.totalAttempts > 0
      ? `- Evalnium CBT Performance: ${deep.totalAttempts} mock tests completed, Recent Avg: ${avgScorePct}%
- Strong Broad Subjects (>=60%): ${strongSubjects.length > 0 ? strongSubjects.map((s) => `${s.subject} (${s.avgPct}%, ${s.attempts} exams)`).join(', ') : 'None yet'}
- Weak Broad Subjects (<60%): ${weakSubjects.length > 0 ? weakSubjects.map((s) => `${s.subject} (${s.avgPct}%, ${s.attempts} exams)`).join(', ') : 'None'}
- Strongest Official Syllabus Units (${sylSummary.examLabel}): ${sylSummary.strongestUnits.length > 0 ? sylSummary.strongestUnits.map((u) => `${u.code} ${u.title} (${u.accuracyPct}%)`).join(', ') : 'None yet'}
- Weakest Official Syllabus Units (${sylSummary.examLabel}): ${sylSummary.weakestUnits.length > 0 ? sylSummary.weakestUnits.map((u) => `${u.code} ${u.title} (${u.accuracyPct}%, ${u.activeWeak} weak)`).join(', ') : 'None yet'}
- Strong / High-Accuracy LIS Subtopics: ${strongSubtopicsFromTime.length > 0 ? strongSubtopicsFromTime.map((s) => `${s.subtopic} (${s.accuracyPct}% acc, ${s.avgSeconds}s/Q)`).join(', ') : (masteredSubtopics.map((s) => s.tag).join(', ') || 'None yet')}
- Top 10 Weak LIS Subtopics (Mistake Notebook): ${topWeakSubtopics.length > 0 ? topWeakSubtopics.map((x) => `${x.tag} (${x.activeCount} active weak, ${x.totalWrongCount}x missed)`).join(', ') : 'None recorded yet'}`
      : '- Evalnium CBT Performance: No mock tests completed yet';

    const jobsContext = openJobs.map((j) => `- [${j.title}] at ${j.organization} | Cat: ${j.category} | Pay: ${j.pay_scale || 'N/A'} | Qual: ${(j.qualification || '').slice(0, 120)} | Last Date: ${j.last_date || 'Open'}`).join('\n');

    const langRule = profile.language === 'hi'
      ? 'Write all text in clear, practical Hindi (Devanagari) with standard LIS/exam terms in English brackets.'
      : 'Write in clear, encouraging, practical Indian academic career-counselor English.';

    const phdLabel = phdStatus === 'completed' ? 'PhD Completed (Awarded)' : phdStatus === 'pursuing' ? 'Pursuing PhD in LIS (Not yet awarded)' : 'No PhD';

    const ccSharedKey = `career_adv_v2:${profile.degree.toLowerCase()}:${profile.marksDivision.toLowerCase()}:${profile.age}:${profile.category.toLowerCase()}:${profile.hasNet ? 1 : 0}:${phdStatus}:${profile.experienceYears.toLowerCase()}:${profile.preferredSector.toLowerCase()}:${targetJobId || 'none'}:${profile.language}:${deep.totalAttempts > 0 ? normEmail : 'shared'}:${crypto.createHash('md5').update(question.toLowerCase() + '|' + skills.join(',')).digest('hex').slice(0, 12)}`;
    const cachedCareer = await getAiCache(ccSharedKey, 7 * 24 * 60 * 60 * 1000);
    const parsed = cachedCareer || await callGeminiJson({
      model: settings.model,
      useWebSearch: Boolean(settings.enableCareerWebSearch),
      systemInstruction: `You are a senior Indian Library & Information Science (LIS) Career Counselor (UGC NET/JRF, KVS/NVS/DSSSB/EMRS Librarian, IIT/NIT/AIIMS/Central University Assistant/Deputy Librarian, Library Trainee, Koha/DSpace/AI skills). ${langRule}
CRITICAL GROUNDING RULE: Factor in Indian Govt reservation age relaxation (OBC-NCL +3 yrs, SC/ST +5 yrs, PwBD +10 yrs), minimum marks% rules (55%/60%), exact distinction between "Pursuing PhD" vs "PhD Completed (Awarded)", and the student's real strong & weak subjects/subtopics below.
Return STRICT JSON with keys:
"headline" (short 1-line summary),
"detailedAdvice" (well-structured 3-5 sentence direct answer referencing their age/category/degree/strong & weak subjects/subtopics and target job if selected),
"recommendedExams" (array of 3-5 exact Indian LIS exams/recruitments matching their profile),
"skillRoadmap" (array of 4-5 high-value technical/LIS skills to build next with brief reason),
"actionSteps" (array of 4-5 concrete step-by-step actions for the next 90 days),
"matchingLiveJobs" (array of up to 3 job titles from the provided live vacancies list that best fit them, or empty array if none fit).`,
      userPrompt: `Candidate Profile:
- Name: ${candidate.name || 'Aspirant'}
- Highest LIS Degree: ${profile.degree} (${profile.marksDivision})
- Age: ${profile.age} years | Reservation Category: ${profile.category}
- UGC NET / SET: ${profile.hasNet ? 'Yes' : 'No'}
- PhD Status: ${phdLabel}
- Library Experience: ${profile.experienceYears}
- LIS Automation Skills: ${skills.length > 0 ? skills.join(', ') : 'None listed'}
- Preferred Sector: ${profile.preferredSector}
- Target Location: ${profile.targetLocation}
${examPerfContext}
${selectedJobBlock}
Candidate Career Question:
${question}

Currently Active LIS Vacancies on Evalnium:
${jobsContext || 'None currently listed'}`,
    });

    const responseObj = {
      headline: String(parsed.headline || 'Personalized LIS Career Guidance').trim(),
      detailedAdvice: String(parsed.detailedAdvice || '').trim(),
      recommendedExams: Array.isArray(parsed.recommendedExams) ? parsed.recommendedExams.map(String).slice(0, 6) : [],
      skillRoadmap: Array.isArray(parsed.skillRoadmap) ? parsed.skillRoadmap.map(String).slice(0, 6) : [],
      actionSteps: Array.isArray(parsed.actionSteps) ? parsed.actionSteps.map(String).slice(0, 6) : [],
      completedSteps: [],
      targetJob: selectedJob ? { id: selectedJob.id, slug: selectedJob.slug || selectedJob.id, title: selectedJob.title, organization: selectedJob.organization || '' } : null,
      matchingLiveJobs: Array.isArray(parsed.matchingLiveJobs)
        ? parsed.matchingLiveJobs.map((rawTitle) => {
            const titleStr = String(rawTitle || '').trim();
            const lower = titleStr.toLowerCase();
            const found = openJobs.find((j) => lower.includes(String(j.title || '').toLowerCase()) || String(j.title || '').toLowerCase().includes(lower));
            return found
              ? { title: found.title, slug: found.slug || found.id, organization: found.organization || '' }
              : { title: titleStr, slug: '', organization: '' };
          }).slice(0, 4)
        : [],
      examContext: {
        attemptsCount: deep.totalAttempts,
        avgScorePct,
        strongSubjects: strongSubjects.slice(0, 4).map((s) => ({ subject: s.subject, avgPct: s.avgPct })),
        weakSubjects: weakSubjects.slice(0, 4).map((s) => ({ subject: s.subject, avgPct: s.avgPct })),
        topStrongSubtopics: strongSubtopicsFromTime.slice(0, 5).map((s) => ({ subtopic: s.subtopic, accuracyPct: s.accuracyPct })),
        topWeakSubtopics: topWeakSubtopics.slice(0, 6).map((s) => ({ subtopic: s.tag, wrongCount: s.totalWrongCount })),
      },
    };

    const nowIso = new Date().toISOString();
    const [ins] = await pool.query(
      'INSERT INTO ai_career_sessions (user_email, user_name, profile_json, question_text, response_json, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [normEmail, candidate.name || 'Student', JSON.stringify(profile), question, JSON.stringify(responseObj), settings.model, nowIso]
    );

    if (!cachedCareer) {
      await setAiCache(ccSharedKey, 'career_counselor', settings.model, parsed);
    }
    await logAiUsage({
      feature: 'career_counselor',
      actorEmail: normEmail,
      actorRole: isAdmin ? 'admin' : 'student',
      model: settings.model,
      cached: Boolean(cachedCareer),
      promptSummary: question.slice(0, 120),
      requestPayload: { profile, question, targetJobId },
      responsePayload: responseObj,
    });

    recordAuditLog({
      eventType: 'ai_career_counselor',
      severity: 'info',
      actorName: candidate.name || 'Student',
      actorEmail: normEmail,
      actorRole: isAdmin ? 'admin' : 'student',
      actionTitle: `AI Career Counselor Session: ${candidate.name || normEmail}`,
      detailsText: `Profile: ${profile.degree} (${profile.category}, ${profile.age}y), NET: ${profile.hasNet ? 'Yes' : 'No'}, PhD: ${phdStatus} | Q: ${question.slice(0, 140)}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({
      success: true,
      session: {
        id: ins.insertId,
        profile,
        question,
        response: responseObj,
        followups: [],
        model: settings.model,
        createdAt: nowIso,
      },
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Follow-Up Chat Thread on an existing AI Career Counseling Report
app.post("/api/ai/career-counselor/followup", aiStudentLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: "Authentication required." });
  }
  try {
    const settings = await getAiSettings();
    if (!settings.enabled || !settings.enableCareerCounselor) {
      return res.status(403).json({ error: "AI Career Counselor is currently paused by the administrator." });
    }
    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === "admin";
    const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
    if (!quota.allowed) {
      return res.status(429).json({ error: `Daily AI limit reached (${settings.dailyLimitPerStudent}/day).` });
    }

    const sessionId = Number(req.body?.sessionId);
    const followupQuestion = String(req.body?.question || "").trim().slice(0, 600);
    if (!sessionId || followupQuestion.length < 3) {
      return res.status(400).json({ error: "Please enter a follow-up question." });
    }

    const [rows] = await pool.query(
      "SELECT * FROM ai_career_sessions WHERE id = ? AND user_email = ? LIMIT 1",
      [sessionId, normEmail]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: "Counseling session not found." });
    }
    const row = rows[0];
    let profile = {};
    let origResp = {};
    let followups = [];
    try { profile = JSON.parse(row.profile_json || "{}"); } catch {}
    try { origResp = JSON.parse(row.response_json || "{}"); } catch {}
    try { followups = JSON.parse(row.followups_json || "[]"); } catch {}
    if (!Array.isArray(followups)) followups = [];

    const maxFollowups = settings.careerFollowupLimitPerSession || 5;
    if (!isAdmin && followups.length >= maxFollowups) {
      return res.status(429).json({ error: `Follow-up limit reached for this report (${maxFollowups}/${maxFollowups}). Start a new Career Counseling session for more questions.` });
    }

    const langRule = profile.language === "hi"
      ? "Reply in clear, practical Hindi (Devanagari) with standard LIS/govt terms in English."
      : "Reply in crisp, accurate Indian academic/govt recruitment counselor English.";

    const prevThread = followups.slice(-4).map((f, i) => `Follow-up ${i + 1} Q: ${f.question}\nA: ${f.answer}`).join("\n\n");
    const parsed = await callGeminiJson({
      model: settings.model,
      useWebSearch: Boolean(settings.enableCareerWebSearch),
      systemInstruction: `You are continuing an Indian LIS Career Counseling session. ${langRule}
Answer the candidate follow-up directly in 3-5 clear, actionable sentences. Never fabricate official rules — if something depends on a specific university/govt notification, explicitly say so.
Return STRICT JSON: { "answer": "..." }`,
      userPrompt: `Candidate Profile: ${JSON.stringify(profile)}
Original Question: ${row.question_text}
Original Advice Summary: ${origResp.detailedAdvice || origResp.headline || ""}
${prevThread ? "\nPrevious Follow-Ups:\n" + prevThread : ""}

New Follow-Up Question:
${followupQuestion}`,
    });

    const newItem = {
      question: followupQuestion,
      answer: String(parsed.answer || "").trim(),
      createdAt: new Date().toISOString(),
    };
    const nextFollowups = [...followups, newItem].slice(-20);

    await pool.query(
      "UPDATE ai_career_sessions SET followups_json = ? WHERE id = ?",
      [JSON.stringify(nextFollowups), sessionId]
    );
    await logAiUsage({ feature: "career_followup", actorEmail: normEmail, actorRole: isAdmin ? "admin" : "student", model: settings.model, cached: false, promptSummary: followupQuestion.slice(0, 120), requestPayload: { sessionId, followupQuestion }, responsePayload: newItem });

    return res.json({ success: true, followups: nextFollowups });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// =========================================================================
// AI Mock Interview Simulator (LIS Librarian & Trainee Viva Panel)
// =========================================================================
function serializeMockInterviewRow(r) {
  let profile = {};
  let questions = [];
  let summary = null;
  try { profile = JSON.parse(r.profile_json || "{}"); } catch {}
  try { questions = JSON.parse(r.questions_json || "[]"); } catch {}
  try { summary = r.summary_json ? JSON.parse(r.summary_json) : null; } catch {}
  return {
    id: r.id,
    targetPost: r.target_post,
    interviewMode: r.interview_mode || "Mixed Panel",
    language: r.language || "en",
    profile,
    questions,
    totalScore: Number(r.total_score || 0),
    maxScore: Number(r.max_score || 50),
    status: r.status || "in_progress",
    summary,
    model: r.model,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

app.get("/api/ai/mock-interview", async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: "Authentication required." });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === "admin";
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const [settings, [rows], [jobRows], [usedRows], [examCntRows], [weakRows]] = await Promise.all([
      getAiSettings(),
      pool.query("SELECT * FROM ai_mock_interviews WHERE user_email = ? ORDER BY id DESC LIMIT 15", [normEmail]),
      pool.query("SELECT id, title, organization, category, pay_scale FROM lis_jobs WHERE is_published = 1 ORDER BY created_at DESC LIMIT 30"),
      pool.query("SELECT COUNT(*) AS cnt FROM ai_mock_interviews WHERE user_email = ? AND created_at LIKE ?", [normEmail, `${todayPrefix}%`]),
      pool.query("SELECT COUNT(*) AS cnt FROM results WHERE LOWER(TRIM(COALESCE(candidate_email, ''))) = ?", [normEmail]),
      pool.query("SELECT q.subtopic_tags FROM user_mistakes m LEFT JOIN questions q ON q.id = m.question_id WHERE LOWER(TRIM(m.candidate_email)) = ? AND m.status = 'active' LIMIT 60", [normEmail]),
    ]);
    const usedToday = Number(usedRows[0]?.cnt || 0);
    const completedExams = Number(examCntRows[0]?.cnt || 0);
    const minExamsRequired = settings.minExamsForMockInterview || 0;
    const genericSkip = new Set(["general", "library and information science", "library science", "lis", "ugc net", "ugc net lis", "general knowledge"]);
    const weakCountMap = new Map();
    for (const wr of weakRows) {
      String(wr.subtopic_tags || "").split(",").map((t) => t.trim()).filter((t) => t.length >= 2 && !genericSkip.has(t.toLowerCase())).slice(0, 2).forEach((t) => {
        weakCountMap.set(t, (weakCountMap.get(t) || 0) + 1);
      });
    }
    const topWeakSubtopics = Array.from(weakCountMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([s]) => s);

    return res.json({
      sessions: rows.map(serializeMockInterviewRow),
      liveJobs: jobRows.map((j) => ({
        id: j.id,
        title: j.title,
        organization: j.organization || "",
        category: j.category || "",
        payScale: j.pay_scale || "",
      })),
      config: {
        enabled: Boolean(settings.enabled && settings.enableMockInterview),
        dailyLimit: settings.dailyMockInterviewLimit,
        usedToday,
        remainingToday: isAdmin ? 999 : Math.max(0, settings.dailyMockInterviewLimit - usedToday),
        questionCount: settings.mockInterviewQuestionCount,
        minExamsRequired,
        completedExams,
        unlocked: isAdmin || completedExams >= minExamsRequired,
        allowReEval: Boolean(isAdmin || settings.allowMockInterviewReEval),
        webSearchEnabled: Boolean(settings.enableMockInterviewWebSearch),
        topWeakSubtopics,
        isAdminBypass: isAdmin,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post("/api/ai/mock-interview/start", aiStudentLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: "Please sign in to start an AI Mock Interview." });
  }
  try {
    const settings = await getAiSettings();
    if (!settings.enabled || !settings.enableMockInterview) {
      return res.status(403).json({ error: "AI Mock Interview Simulator is currently paused by the administrator." });
    }
    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === "admin";
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const [miUsedRows] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM ai_mock_interviews WHERE user_email = ? AND created_at LIKE ?",
      [normEmail, `${todayPrefix}%`]
    );
    const miUsedToday = Number(miUsedRows[0]?.cnt || 0);
    if (!isAdmin && miUsedToday >= settings.dailyMockInterviewLimit) {
      return res.status(429).json({ error: `Daily Mock Interview limit reached (${settings.dailyMockInterviewLimit}/day). Review your past interviews below.` });
    }
    if (!isAdmin && (settings.minExamsForMockInterview || 0) > 0) {
      const [eCnt] = await pool.query("SELECT COUNT(*) AS cnt FROM results WHERE LOWER(TRIM(COALESCE(candidate_email, ''))) = ?", [normEmail]);
      const doneCnt = Number(eCnt[0]?.cnt || 0);
      if (doneCnt < settings.minExamsForMockInterview) {
        return res.status(403).json({ error: `Complete at least ${settings.minExamsForMockInterview} mock tests to unlock AI Mock Interview (${doneCnt}/${settings.minExamsForMockInterview} completed).` });
      }
    }
    const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
    if (!quota.allowed) {
      return res.status(429).json({ error: `Daily AI limit reached (${settings.dailyLimitPerStudent}/day). Review your past interviews below.` });
    }

    const qCount = Math.min(15, Math.max(1, Number(settings.mockInterviewQuestionCount) || 5));
    const jobId = String(req.body?.jobId || "").trim();
    let targetPost = String(req.body?.targetPost || "IIT / NIT Assistant Librarian").trim().slice(0, 140);
    const interviewMode = String(req.body?.interviewMode || "Mixed Technical + Viva Panel").trim().slice(0, 100);
    const qualification = String(req.body?.qualification || "MLIS + UGC NET").trim().slice(0, 100);
    const experience = String(req.body?.experience || "Fresher / 0-1 yr").trim().slice(0, 80);
    const skills = Array.isArray(req.body?.skills) ? req.body.skills.map((s) => String(s).trim()).filter(Boolean).slice(0, 12) : [];
    const extraSkills = String(req.body?.extraSkills || "").trim().slice(0, 300);
    const rawStrict = String(req.body?.panelStrictness || "standard").toLowerCase();
    const panelStrictness = ["supportive", "standard", "strict"].includes(rawStrict) ? rawStrict : "standard";
    const includeWeakSubtopics = req.body?.includeWeakSubtopics === true;
    const language = req.body?.language === "hi" ? "hi" : "en";

    let weakSubtopicsBlock = "";
    let weakSubtopicsList = [];
    if (includeWeakSubtopics) {
      const [wRows] = await pool.query(
        "SELECT q.subtopic_tags FROM user_mistakes m LEFT JOIN questions q ON q.id = m.question_id WHERE LOWER(TRIM(m.candidate_email)) = ? AND m.status = 'active' ORDER BY m.wrong_count DESC LIMIT 50",
        [normEmail]
      );
      const genericSkip = new Set(["general", "library and information science", "library science", "lis", "ugc net", "ugc net lis", "general knowledge"]);
      const wMap = new Map();
      for (const wr of wRows) {
        String(wr.subtopic_tags || "").split(",").map((t) => t.trim()).filter((t) => t.length >= 2 && !genericSkip.has(t.toLowerCase())).slice(0, 2).forEach((t) => {
          wMap.set(t, (wMap.get(t) || 0) + 1);
        });
      }
      weakSubtopicsList = Array.from(wMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([s]) => s);
      if (weakSubtopicsList.length > 0) {
        weakSubtopicsBlock = `\nCandidate Weak LIS Subtopics (From Evalnium Mistake Notebook — include 1-2 probing cross-questions specifically on these): ${weakSubtopicsList.join(", ")}`;
      }
      const miSylSummary = await computeStudentSyllabusSummary([], weakSubtopicsList.map((tag) => ({ tag, activeCount: 1 })), targetPost);
      if (miSylSummary.weakestUnits.length > 0) {
        weakSubtopicsBlock += `\nCandidate Weakest Official Syllabus Units (${miSylSummary.examLabel}): ${miSylSummary.weakestUnits.map((u) => `${u.code}: ${u.title}`).join('; ')}`;
      }
    }

    // Pull full official job details from MySQL if a live Evalnium job was selected
    let officialJobBlock = "";
    if (jobId) {
      const [jRows] = await pool.query("SELECT * FROM lis_jobs WHERE id = ? LIMIT 1", [jobId]);
      if (jRows.length > 0) {
        const j = jRows[0];
        targetPost = `${j.title}${j.organization ? " at " + j.organization : ""}`.slice(0, 140);
        officialJobBlock = `\nOfficial Recruitment Notification Details (From Evalnium Jobs):
- Post: ${j.title}
- Organization: ${j.organization || "N/A"}
- Category: ${j.category || "N/A"}
- Qualification: ${j.qualification || "N/A"}
- Pay Scale: ${j.pay_scale || "N/A"}
- Selection Process: ${j.selection_process || "N/A"}
- Summary: ${String(j.summary || j.description || "").slice(0, 900)}`;
      }
    }

    const langRule = language === "hi"
      ? "Write all interview questions in clear Hindi (Devanagari) keeping standard LIS terms like Koha, MARC21, DDC, UDC, DSpace, RFID, OPAC in English."
      : "Write all interview questions in crisp, formal Indian academic interview-panel English.";

    const skillsSig = [...skills].map((s) => s.toLowerCase()).sort().join(',') + '|' + extraSkills.toLowerCase() + '|' + panelStrictness + '|' + weakSubtopicsList.join(',');
    const miQsetCacheKey = `mock_qset:${(jobId || targetPost).toLowerCase()}:${interviewMode.toLowerCase()}:${qualification.toLowerCase()}:${language}:${qCount}:${crypto.createHash('md5').update(skillsSig).digest('hex').slice(0, 8)}`;
    const cachedQset = await getAiCache(miQsetCacheKey, 7 * 24 * 60 * 60 * 1000);
    const strictTone = panelStrictness === "strict"
      ? "Adopt a rigorous IIT/NIT/Central University Senior Professor selection board tone with deep technical cross-questions."
      : panelStrictness === "supportive"
        ? "Adopt a supportive Library Trainee / fresher-friendly interview tone focusing on clear core concepts."
        : "Adopt a balanced, authentic Indian Government Librarian selection board tone.";
    const parsed = cachedQset || await callGeminiJson({
      model: settings.model,
      useWebSearch: Boolean(settings.enableMockInterviewWebSearch),
      systemInstruction: `You are the Chairperson of an Indian Library & Information Science (LIS) selection interview board (IIT/NIT/AIIMS/KVS/Central University/Research Institutes). ${langRule} ${strictTone}
Generate exactly ${qCount} sequential, authentic oral viva/interview questions tailored specifically to the target post, organization, and the candidate's listed LIS automation skills — progressing from foundational LIS concept -> practical automation/cataloguing cross-questions based on their skills -> institutional/situational scenario -> current trends (NEP 2020, ONOS, Open Access, AI in libraries).
Return STRICT JSON:
{ "questions": [ { "question": "...", "focusArea": "Short 2-4 word tag e.g. Koha & MARC21" } ] }`,
      userPrompt: `Target Post: ${targetPost}
Panel Focus: ${interviewMode}
Panel Style: ${panelStrictness}
Candidate Qualification: ${qualification}
Experience: ${experience}
Candidate LIS Automation Skills: ${skills.length > 0 ? skills.join(", ") : "Standard LIS"}
Candidate Extra Skills / Resume Highlights: ${extraSkills || "None"}${weakSubtopicsBlock}${officialJobBlock}`,
    });

    const rawQs = Array.isArray(parsed.questions) ? parsed.questions.slice(0, qCount) : [];
    if (rawQs.length === 0) {
      return res.status(502).json({ error: "AI could not generate interview questions. Please try again." });
    }

    const questions = rawQs.map((q, idx) => ({
      index: idx,
      question: String(q.question || "").trim(),
      focusArea: String(q.focusArea || "LIS Viva").trim().slice(0, 60),
      userAnswer: "",
      score: null,
      verdict: null,
      modelAnswer: "",
      tips: [],
    }));

    const nowIso = new Date().toISOString();
    const profileObj = { qualification, experience, panelStrictness, includeWeakSubtopics };
    const [ins] = await pool.query(
      "INSERT INTO ai_mock_interviews (user_email, user_name, target_post, interview_mode, language, profile_json, questions_json, total_score, max_score, status, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)",
      [normEmail, candidate.name || "Student", targetPost, interviewMode, language, JSON.stringify(profileObj), JSON.stringify(questions), questions.length * 10, "in_progress", settings.model, nowIso, nowIso]
    );

    if (!cachedQset && rawQs.length > 0) {
      await setAiCache(miQsetCacheKey, 'mock_interview_start', settings.model, { questions: rawQs });
    }
    await logAiUsage({ feature: "mock_interview_start", actorEmail: normEmail, actorRole: isAdmin ? "admin" : "student", model: settings.model, cached: Boolean(cachedQset), promptSummary: `${targetPost} (${interviewMode})`.slice(0, 120), requestPayload: { jobId, targetPost, interviewMode, qualification, experience, skills, extraSkills, language }, responsePayload: { questions } });

    recordAuditLog({
      eventType: "ai_mock_interview",
      severity: "info",
      actorName: candidate.name || "Student",
      actorEmail: normEmail,
      actorRole: "student",
      actionTitle: `AI Mock Interview Started: ${targetPost}`,
      detailsText: `Mode: ${interviewMode} | Qualification: ${qualification} | Exp: ${experience}`,
      ipAddress: req.ip || "127.0.0.1",
    });

    return res.json({
      success: true,
      session: serializeMockInterviewRow({
        id: ins.insertId,
        target_post: targetPost,
        interview_mode: interviewMode,
        language,
        profile_json: JSON.stringify(profileObj),
        questions_json: JSON.stringify(questions),
        total_score: 0,
        max_score: questions.length * 10,
        status: "in_progress",
        summary_json: null,
        model: settings.model,
        created_at: nowIso,
        updated_at: nowIso,
      }),
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post("/api/ai/mock-interview/evaluate", aiStudentLimiter, async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: "Authentication required." });
  }
  try {
    const settings = await getAiSettings();
    if (!settings.enabled || !settings.enableMockInterview) {
      return res.status(403).json({ error: "AI Mock Interview Simulator is currently paused by the administrator." });
    }
    const normEmail = String(candidate.email).toLowerCase().trim();
    const isAdmin = isAdminAuthenticatedRequest(req) || candidate.role === "admin";
    const sessionId = Number(req.body?.sessionId);
    const questionIndex = Number(req.body?.questionIndex);
    const answer = String(req.body?.answer || "").trim().slice(0, 2000);

    if (!sessionId || Number.isNaN(questionIndex) || answer.length < 3) {
      return res.status(400).json({ error: "Please write a brief answer before submitting." });
    }

    const [rows] = await pool.query(
      "SELECT * FROM ai_mock_interviews WHERE id = ? AND user_email = ? LIMIT 1",
      [sessionId, normEmail]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: "Interview session not found." });
    }

    const row = rows[0];
    let questions = [];
    try { questions = JSON.parse(row.questions_json || "[]"); } catch {}
    if (!questions[questionIndex]) {
      return res.status(400).json({ error: "Invalid question index." });
    }
    if (typeof questions[questionIndex].score === "number" && !isAdmin && !settings.allowMockInterviewReEval) {
      return res.status(403).json({ error: "This answer has already been evaluated. Move to the next question or start a new mock interview." });
    }

    const quota = await checkStudentAiQuota(normEmail, settings.dailyLimitPerStudent, isAdmin);
    if (!quota.allowed) {
      return res.status(429).json({ error: `Daily AI limit reached (${settings.dailyLimitPerStudent}/day).` });
    }

    let profObj = {};
    try { profObj = JSON.parse(row.profile_json || "{}"); } catch {}
    const evalStrictness = profObj.panelStrictness || "standard";
    const evalToneRule = evalStrictness === "strict"
      ? "Grade strictly like an IIT/NIT Professor panel — deduct marks for vague answers lacking LIS standards, MARC tags, or concrete workflows."
      : evalStrictness === "supportive"
        ? "Grade encouragingly for a fresher/trainee while clearly pointing out key terms to add."
        : "Be fair, constructive, and specific.";

    const targetQ = questions[questionIndex];
    const langRule = row.language === "hi"
      ? "Write feedback, modelAnswer, and tips in clear Hindi (Devanagari) with standard LIS terms in English."
      : "Write feedback, modelAnswer, and tips in crisp, encouraging Indian academic interview-panel English.";

    const parsed = await callGeminiJson({
      model: settings.model,
      systemInstruction: `You are evaluating a candidate answer in an Indian LIS Librarian selection interview for "${row.target_post}". ${langRule}
${evalToneRule} Score strictly 0 to 10 (integer).
Return STRICT JSON:
{
  "score": 7,
  "verdict": "Strong" | "Good" | "Needs Depth" | "Weak",
  "modelAnswer": "Crisp 3-4 sentence panel-ready model answer",
  "tips": ["Concrete tip 1", "Concrete tip 2", "Concrete tip 3"]
}`,
      userPrompt: `Interview Question (${targetQ.focusArea}):
${targetQ.question}

Candidate Answer:
${answer}`,
    });

    const score = Math.max(0, Math.min(10, Math.round(Number(parsed.score ?? 5))));
    const validVerdicts = ["Strong", "Good", "Needs Depth", "Weak"];
    const verdict = validVerdicts.includes(parsed.verdict)
      ? parsed.verdict
      : score >= 8 ? "Strong" : score >= 6 ? "Good" : score >= 4 ? "Needs Depth" : "Weak";

    questions[questionIndex] = {
      ...targetQ,
      userAnswer: answer,
      score,
      verdict,
      modelAnswer: String(parsed.modelAnswer || "").trim(),
      tips: Array.isArray(parsed.tips) ? parsed.tips.map(String).slice(0, 4) : [],
    };

    const answeredCount = questions.filter((q) => typeof q.score === "number").length;
    const totalScore = questions.reduce((sum, q) => sum + (typeof q.score === "number" ? q.score : 0), 0);
    const maxScore = questions.length * 10;
    const isCompleted = answeredCount >= questions.length;
    let summaryObj = null;
    if (isCompleted) {
      const pct = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;
      const weakAreas = questions.filter((q) => (q.score ?? 0) < 6).map((q) => q.focusArea);
      const strongAreas = questions.filter((q) => (q.score ?? 0) >= 7).map((q) => q.focusArea);
      summaryObj = {
        percentage: pct,
        readiness: pct >= 75 ? "Panel Ready" : pct >= 55 ? "Good Foundation — Polish Depth" : "Needs Focused Viva Revision",
        strongAreas,
        weakAreas,
      };
    }

    const nowIso = new Date().toISOString();
    await pool.query(
      "UPDATE ai_mock_interviews SET questions_json = ?, total_score = ?, status = ?, summary_json = ?, updated_at = ? WHERE id = ?",
      [JSON.stringify(questions), totalScore, isCompleted ? "completed" : "in_progress", summaryObj ? JSON.stringify(summaryObj) : null, nowIso, sessionId]
    );

    await logAiUsage({ feature: "mock_interview_eval", actorEmail: normEmail, actorRole: "student", model: settings.model, cached: false, promptSummary: `Q${questionIndex + 1} (${score}/10) - ${row.target_post}`.slice(0, 120) });

    if (isCompleted) {
      recordAuditLog({
        eventType: "ai_mock_interview",
        severity: "info",
        actorName: candidate.name || "Student",
        actorEmail: normEmail,
        actorRole: "student",
        actionTitle: `AI Mock Interview Completed: ${totalScore}/${maxScore} (${row.target_post})`,
        detailsText: `Readiness: ${summaryObj?.readiness || "Done"}`,
        ipAddress: req.ip || "127.0.0.1",
      });
    }

    return res.json({
      success: true,
      session: serializeMockInterviewRow({
        ...row,
        questions_json: JSON.stringify(questions),
        total_score: totalScore,
        status: isCompleted ? "completed" : "in_progress",
        summary_json: summaryObj ? JSON.stringify(summaryObj) : null,
        updated_at: nowIso,
      }),
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Delete a student's own saved Mock Interview session
app.delete("/api/ai/mock-interview/:id", async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: "Authentication required." });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const sessionId = Number(req.params.id);
    if (!sessionId) return res.status(400).json({ error: "Invalid session ID." });
    await pool.query("DELETE FROM ai_mock_interviews WHERE id = ? AND user_email = ?", [sessionId, normEmail]);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// Admin AI Bulk Quiz Auditor & Auto-Hindi Filler (Batched)
// =========================================================================
app.post("/api/admin/ai-bulk-audit-quiz", authenticateAdmin, async (req, res) => {
  try {
    const settings = await getAiSettings();
    const { key } = await resolveGeminiApiKey();
    if (!key) {
      return res.status(400).json({ error: "Gemini API key is not configured. Add it in Admin -> AI Studio." });
    }

    const quizTitle = String(req.body?.quizTitle || "LIS Assessment").slice(0, 180);
    const topic = String(req.body?.topic || "Library and Information Science").slice(0, 120);
    const fillExplanations = Boolean(req.body?.fillExplanations);
    const fillHindi = Boolean(req.body?.fillHindi);
    const auditAnswerKeys = Boolean(req.body?.auditAnswerKeys);
    const autoTagSubtopics = Boolean(req.body?.autoTagSubtopics);
    const batch = Array.isArray(req.body?.questions) ? req.body.questions.slice(0, 8) : [];

    if (batch.length === 0) {
      return res.status(400).json({ error: "No questions provided in batch." });
    }
    if (!fillExplanations && !fillHindi && !auditAnswerKeys && !autoTagSubtopics) {
      return res.status(400).json({ error: "Select at least one audit/fill action." });
    }

    const tasks = [];
    if (fillExplanations) tasks.push("1) For each question where needsExplanation=true, provide a crisp 2-3 sentence academic explanationEnglish justifying the correct answer.");
    if (fillHindi) tasks.push("2) For each question where needsHindi=true, provide accurate Hindi (Devanagari) translation in questionHindi and optionHindiMap (keys matching option IDs like A, B, C, D). Keep proper nouns/acronyms like MARC21, DDC, UDC, Koha, IFLA, Ranganathan accurate.");
    if (auditAnswerKeys) tasks.push("3) Audit the marked correctOptionId strictly for factual correctness in Indian LIS/UGC NET exams. ONLY set answerKeyAudit.hasMismatch=true if you are highly confident the marked answer is factually wrong; provide suggestedOptionId and a 1-sentence reason.");
    if (autoTagSubtopics) tasks.push("4) Provide 2-4 crisp, standardized Indian LIS / UGC NET subtopic tags in subtopicTags (comma-separated string, e.g. \"DDC, Dewey Decimal Classification, Unit 3: Knowledge Organization\" or \"Five Laws, Ranganathan, LIS Foundations\").");

    const compactBatch = batch.map((q) => ({
      tempId: String(q.tempId || ""),
      questionEnglish: String(q.questionEnglish || "").slice(0, 700),
      options: Array.isArray(q.options) ? q.options.map((o) => ({ id: String(o.id), text: String(o.text || "").slice(0, 260) })) : [],
      correctOptionId: String(q.correctOptionId || ""),
      needsExplanation: fillExplanations && !String(q.explanationEnglish || "").trim(),
      needsHindi: fillHindi && (!String(q.questionHindi || "").trim() || (Array.isArray(q.options) && q.options.some((o) => !String(o.textHindi || "").trim()))),
    }));

    const parsed = await callGeminiJson({
      model: settings.model,
      systemInstruction: `You are a senior UGC NET / Library & Information Science (LIS) exam editor and subject-matter auditor.
Perform the requested tasks for this batch of MCQs from "${quizTitle}" (Topic: ${topic}):
${tasks.join("\n")}

Return STRICT JSON:
{
  "results": [
    {
      "tempId": "exact tempId from input",
      "explanationEnglish": "string or empty if not needed",
      "questionHindi": "string or empty if not needed",
      "optionHindiMap": { "A": "...", "B": "...", "C": "...", "D": "..." },
      "subtopicTags": "DDC, Dewey Decimal Classification, Unit 3: Knowledge Organization",
      "answerKeyAudit": { "hasMismatch": false, "suggestedOptionId": "", "reason": "" }
    }
  ]
}`,
      userPrompt: JSON.stringify(compactBatch),
    });

    const results = Array.isArray(parsed.results) ? parsed.results : [];
    await logAiUsage({
      feature: "admin_bulk_audit",
      actorEmail: "admin",
      actorRole: "admin",
      model: settings.model,
      cached: false,
      promptSummary: `Bulk audit ${batch.length} Qs: ${quizTitle}`.slice(0, 120),
    });

    recordAuditLog({
      eventType: "ai_bulk_audit",
      severity: "info",
      actorName: "Admin",
      actorEmail: "admin",
      actorRole: "admin",
      actionTitle: `AI Bulk Quiz Audit (${batch.length} Qs): ${quizTitle}`,
      detailsText: `Flags: explain=${fillExplanations}, hindi=${fillHindi}, keyAudit=${auditAnswerKeys}`,
      ipAddress: req.ip || "127.0.0.1",
    });

    return res.json({ success: true, results });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});


// Admin Subtopic Tagging Stats & One-Click Existing Bank Backfill
app.get("/api/admin/ai-subtopic-stats", authenticateAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT
         COUNT(*) AS totalQuestions,
         SUM(CASE WHEN q.subtopic_tags IS NOT NULL AND TRIM(q.subtopic_tags) != "" THEN 1 ELSE 0 END) AS taggedQuestions
       FROM questions q
       INNER JOIN quizzes qz ON qz.id = q.quiz_id
       WHERE qz.is_published = 1`
    );
    const [tagRows] = await pool.query(
      `SELECT q.subtopic_tags
       FROM questions q
       INNER JOIN quizzes qz ON qz.id = q.quiz_id
       WHERE qz.is_published = 1 AND q.subtopic_tags IS NOT NULL AND TRIM(q.subtopic_tags) != ""`
    );
    const freqMap = new Map();
    const displayMap = new Map();
    for (const r of tagRows) {
      const parts = String(r.subtopic_tags || "").split(",").map((t) => t.trim()).filter(Boolean);
      const seenInQ = new Set();
      for (const rawTag of parts) {
        const key = rawTag.toLowerCase();
        if (seenInQ.has(key)) continue;
        seenInQ.add(key);
        freqMap.set(key, (freqMap.get(key) || 0) + 1);
        if (!displayMap.has(key)) displayMap.set(key, rawTag);
      }
    }
    const topTags = Array.from(freqMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([k, count]) => ({ tag: displayMap.get(k) || k, count }));

    const totalQuestions = Number(rows[0]?.totalQuestions || 0);
    const taggedQuestions = Number(rows[0]?.taggedQuestions || 0);
    return res.json({
      totalQuestions,
      taggedQuestions,
      untaggedQuestions: Math.max(0, totalQuestions - taggedQuestions),
      topTags,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get("/api/admin/ai-subtopic-questions", authenticateAdmin, async (req, res) => {
  try {
    const tag = String(req.query?.tag || "").trim().slice(0, 120);
    const qText = String(req.query?.q || "").trim().slice(0, 120);
    const page = Math.max(1, Math.round(Number(req.query?.page) || 1));
    const limit = Math.min(50, Math.max(5, Math.round(Number(req.query?.limit) || 20)));
    const offset = (page - 1) * limit;

    const where = ["qz.is_published = 1"];
    const params = [];
    if (tag) {
      where.push("LOWER(COALESCE(q.subtopic_tags, '')) LIKE ?");
      params.push(`%${tag.toLowerCase()}%`);
    }
    if (qText) {
      where.push("(LOWER(COALESCE(q.question_english, q.question_text, '')) LIKE ? OR LOWER(COALESCE(q.subtopic_tags, '')) LIKE ? OR LOWER(COALESCE(qz.title, '')) LIKE ?)");
      const lk = `%${qText.toLowerCase()}%`;
      params.push(lk, lk, lk);
    }
    const whereSql = where.join(" AND ");
    const [[cntRows], [rows]] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) AS cnt FROM questions q INNER JOIN quizzes qz ON qz.id = q.quiz_id WHERE ${whereSql}`,
        params
      ),
      pool.query(
        `SELECT q.id, q.quiz_id, q.question_english, q.question_text, q.subtopic_tags, qz.title AS quiz_title
         FROM questions q
         INNER JOIN quizzes qz ON qz.id = q.quiz_id
         WHERE ${whereSql}
         ORDER BY q.id DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      ),
    ]);
    const total = Number(cntRows[0]?.cnt || 0);
    return res.json({
      questions: rows.map((r) => ({
        id: r.id,
        quizId: r.quiz_id,
        quizTitle: r.quiz_title || "Quiz",
        questionText: String(r.question_english || r.question_text || "").replace(/\s+/g, " ").slice(0, 220),
        subtopicTags: String(r.subtopic_tags || ""),
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin 1-Click Merge Duplicate Subtopic Tag (pure SQL, 0 AI cost)
app.post("/api/admin/ai-subtopic-merge", authenticateAdmin, async (req, res) => {
  try {
    const sourceTag = String(req.body?.sourceTag || "").trim().slice(0, 120);
    const targetTag = String(req.body?.targetTag || "").trim().slice(0, 120);
    if (!sourceTag || !targetTag) {
      return res.status(400).json({ error: "Both source tag and target tag are required." });
    }
    if (sourceTag.toLowerCase() === targetTag.toLowerCase()) {
      return res.status(400).json({ error: "Source and target tags must be different." });
    }

    const [rows] = await pool.query(
      "SELECT id, subtopic_tags FROM questions WHERE LOWER(COALESCE(subtopic_tags, '')) LIKE ?",
      [`%${sourceTag.toLowerCase()}%`]
    );
    const srcLower = sourceTag.toLowerCase();
    let updatedCount = 0;
    for (const r of rows) {
      const parts = String(r.subtopic_tags || "").split(",").map((t) => t.trim()).filter(Boolean);
      let matched = false;
      const mapped = parts.map((t) => {
        if (t.toLowerCase() === srcLower) {
          matched = true;
          return targetTag;
        }
        return t;
      });
      if (!matched) continue;
      // Deduplicate case-insensitively while preserving order
      const seen = new Set();
      const deduped = [];
      for (const item of mapped) {
        const k = item.toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          deduped.push(item);
        }
      }
      await pool.query("UPDATE questions SET subtopic_tags = ? WHERE id = ?", [deduped.join(", ").slice(0, 500), r.id]);
      updatedCount++;
    }

    invalidateQuestionBankCache();
    recordAuditLog({
      eventType: "ai_subtopic_merge",
      severity: "info",
      actorName: "Admin",
      actorEmail: "admin",
      actorRole: "admin",
      actionTitle: `Merged Subtopic Tag: "${sourceTag}" -> "${targetTag}" (${updatedCount} Qs)`,
      detailsText: `Updated ${updatedCount} questions cleanly in MySQL.`,
      ipAddress: req.ip || "127.0.0.1",
    });

    return res.json({ success: true, updatedCount, sourceTag, targetTag });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin Paginated AI Usage & Cache Logs + Full I/O Inspector + Per-User Analytics + Cache Quality Manager
app.get("/api/admin/ai/logs", authenticateAdmin, async (req, res) => {
  try {
    const page = Math.max(1, Math.round(Number(req.query?.page) || 1));
    const limit = Math.min(50, Math.max(5, Math.round(Number(req.query?.limit) || 20)));
    const offset = (page - 1) * limit;
    const feature = String(req.query?.feature || "all").trim();
    const email = String(req.query?.email || "").trim().toLowerCase();
    const sourceFilter = String(req.query?.source || "all").trim();

    const conds = [];
    const params = [];
    if (feature && feature !== "all") {
      conds.push("feature = ?");
      params.push(feature);
    }
    if (email) {
      conds.push("LOWER(actor_email) LIKE ?");
      params.push(`%${email}%`);
    }
    if (sourceFilter === "cached") {
      conds.push("cached = 1");
    } else if (sourceFilter === "live") {
      conds.push("cached = 0");
    }
    const whereSql = conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : "";

    const [[cntRows], [rows], [featRows], [userRows]] = await Promise.all([
      pool.query(`SELECT COUNT(*) AS cnt FROM ai_usage_logs ${whereSql}`, params),
      pool.query(
        `SELECT id, feature, actor_email, actor_role, model, cached, quota_exempt, prompt_summary,
                (request_payload_json IS NOT NULL OR response_payload_json IS NOT NULL) AS has_io,
                created_at
         FROM ai_usage_logs ${whereSql}
         ORDER BY id DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      ),
      pool.query("SELECT DISTINCT feature FROM ai_usage_logs ORDER BY feature ASC"),
      pool.query(
        `SELECT actor_email,
                COUNT(*) AS totalCalls,
                SUM(CASE WHEN cached = 1 THEN 1 ELSE 0 END) AS cachedCalls,
                SUM(CASE WHEN cached = 0 THEN 1 ELSE 0 END) AS liveCalls
         FROM ai_usage_logs
         GROUP BY actor_email
         ORDER BY totalCalls DESC
         LIMIT 15`
      ),
    ]);

    const total = Number(cntRows[0]?.cnt || 0);
    return res.json({
      logs: rows.map((r) => ({
        id: r.id,
        feature: r.feature,
        actorEmail: r.actor_email,
        actorRole: r.actor_role,
        model: r.model,
        cached: Boolean(r.cached),
        quotaExempt: Boolean(r.quota_exempt),
        hasIo: Boolean(r.has_io),
        promptSummary: r.prompt_summary,
        createdAt: r.created_at,
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      features: featRows.map((f) => f.feature).filter(Boolean),
      topUsers: userRows.map((u) => ({
        email: u.actor_email,
        totalCalls: Number(u.totalCalls || 0),
        cachedCalls: Number(u.cachedCalls || 0),
        liveCalls: Number(u.liveCalls || 0),
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get("/api/admin/ai/logs/:id", authenticateAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.query("SELECT * FROM ai_usage_logs WHERE id = ? LIMIT 1", [id]);
    if (rows.length === 0) return res.status(404).json({ error: "Log record not found." });
    const r = rows[0];
    let requestPayload = null;
    let responsePayload = null;
    try { requestPayload = r.request_payload_json ? JSON.parse(r.request_payload_json) : null; } catch { requestPayload = r.request_payload_json; }
    try { responsePayload = r.response_payload_json ? JSON.parse(r.response_payload_json) : null; } catch { responsePayload = r.response_payload_json; }
    return res.json({
      id: r.id,
      feature: r.feature,
      actorEmail: r.actor_email,
      actorRole: r.actor_role,
      model: r.model,
      cached: Boolean(r.cached),
      promptSummary: r.prompt_summary,
      requestPayload,
      responsePayload,
      createdAt: r.created_at,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post("/api/admin/ai/reset-user-quota", authenticateAdmin, async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email) return res.status(400).json({ error: "User email is required." });
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const [upd] = await pool.query(
      "UPDATE ai_usage_logs SET quota_exempt = 1 WHERE LOWER(actor_email) = ? AND created_at LIKE ?",
      [email, `${todayPrefix}%`]
    );
    recordAuditLog({
      eventType: "ai_quota_reset",
      severity: "info",
      actorName: "Admin",
      actorEmail: "admin",
      actorRole: "admin",
      actionTitle: `Reset Today AI Quota for ${email}`,
      detailsText: `Exempted ${upd.affectedRows || 0} log entries from today quota (permanent logs preserved).`,
      ipAddress: req.ip || "127.0.0.1",
    });
    return res.json({ success: true, email, exemptedRows: upd.affectedRows || 0 });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get("/api/admin/ai/cache", authenticateAdmin, async (req, res) => {
  try {
    const page = Math.max(1, Math.round(Number(req.query?.page) || 1));
    const limit = Math.min(50, Math.max(5, Math.round(Number(req.query?.limit) || 15)));
    const offset = (page - 1) * limit;
    const feature = String(req.query?.feature || "all").trim();
    const q = String(req.query?.q || "").trim().toLowerCase();

    const conds = [];
    const params = [];
    if (feature && feature !== "all") {
      conds.push("feature = ?");
      params.push(feature);
    }
    if (q) {
      conds.push("(LOWER(cache_key) LIKE ? OR LOWER(response_json) LIKE ?)");
      params.push(`%${q}%`, `%${q}%`);
    }
    const whereSql = conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : "";

    const [[cntRows], [rows]] = await Promise.all([
      pool.query(`SELECT COUNT(*) AS cnt, COALESCE(SUM(hit_count), 0) AS totalHits FROM ai_cache ${whereSql}`, params),
      pool.query(
        `SELECT cache_key, feature, model, hit_count, response_json, created_at
         FROM ai_cache ${whereSql}
         ORDER BY hit_count DESC, created_at DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      ),
    ]);

    const total = Number(cntRows[0]?.cnt || 0);
    return res.json({
      items: rows.map((r) => ({
        cacheKey: r.cache_key,
        feature: r.feature,
        model: r.model,
        hitCount: Number(r.hit_count || 0),
        responsePreview: String(r.response_json || "").slice(0, 600),
        responseFull: r.response_json,
        createdAt: r.created_at,
      })),
      total,
      totalHitsSaved: Number(cntRows[0]?.totalHits || 0),
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete("/api/admin/ai/cache", authenticateAdmin, async (req, res) => {
  try {
    const cacheKey = String(req.query?.key || req.body?.cacheKey || "").trim();
    if (!cacheKey) return res.status(400).json({ error: "cacheKey is required." });
    await pool.query("DELETE FROM ai_cache WHERE cache_key = ?", [cacheKey]);
    return res.json({ success: true, deletedKey: cacheKey });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Candidate Dashboard: Subtopic Weakness & Mastery Analytics (powered by questions.subtopic_tags!)
app.get("/api/dashboard/subtopic-analytics", async (req, res) => {
  const candidate = getAuthenticatedCandidate(req);
  if (!candidate || !candidate.email) {
    return res.status(401).json({ error: "Authentication required." });
  }
  try {
    const normEmail = String(candidate.email).toLowerCase().trim();
    const [rows] = await pool.query(
      `SELECT m.status, m.wrong_count, q.subtopic_tags, q.topic
       FROM user_mistakes m
       LEFT JOIN questions q ON q.id = m.question_id
       WHERE LOWER(TRIM(m.candidate_email)) = ?`,
      [normEmail]
    );

    const genericSkip = new Set(["general", "library and information science", "library science", "lis", "ugc net", "ugc net lis", "general knowledge"]);
    const map = new Map();
    for (const r of rows) {
      const rawTags = String(r.subtopic_tags || "")
        .split(",")
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !genericSkip.has(t.toLowerCase()));
      const primaryTags = rawTags.slice(0, 2);
      if (primaryTags.length === 0 && r.topic && !genericSkip.has(String(r.topic).toLowerCase().trim())) {
        primaryTags.push(String(r.topic).trim());
      }
      for (const tag of primaryTags) {
        const key = tag.toLowerCase();
        if (!map.has(key)) {
          map.set(key, { tag, activeCount: 0, masteredCount: 0, totalWrongCount: 0 });
        }
        const entry = map.get(key);
        if (r.status === "mastered") entry.masteredCount += 1;
        else entry.activeCount += 1;
        entry.totalWrongCount += Math.max(1, Number(r.wrong_count || 1));
      }
    }

    const subtopics = Array.from(map.values())
      .map((s) => {
        const total = s.activeCount + s.masteredCount;
        return {
          ...s,
          recoveryPct: total > 0 ? Math.round((s.masteredCount / total) * 100) : 0,
        };
      })
      .sort((a, b) => b.activeCount - a.activeCount || b.totalWrongCount - a.totalWrongCount);

    return res.json({ subtopics, totalSubtopics: subtopics.length, totalRecords: rows.length });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put("/api/admin/ai-subtopic-questions/:questionId", authenticateAdmin, async (req, res) => {
  try {
    const qId = String(req.params.questionId || "").trim();
    const rawTags = String(req.body?.subtopicTags || "");
    const cleanTags = Array.from(
      new Set(rawTags.split(",").map((t) => t.trim()).filter(Boolean))
    ).join(", ").slice(0, 500);
    await pool.query("UPDATE questions SET subtopic_tags = ? WHERE id = ?", [cleanTags || null, qId]);
    invalidateQuestionBankCache();
    return res.json({ success: true, id: qId, subtopicTags: cleanTags });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post("/api/admin/ai-backfill-subtopic-tags", authenticateAdmin, async (req, res) => {
  try {
    const settings = await getAiSettings();
    const { key } = await resolveGeminiApiKey();
    if (!key) {
      return res.status(400).json({ error: "Gemini API key is not configured." });
    }
    const batchSize = Math.min(15, Math.max(5, Number(req.body?.batchSize) || 12));
    const [untagged] = await pool.query(
      `SELECT q.id, q.topic, q.question_english, q.question_text, qz.title AS quiz_title
       FROM questions q
       INNER JOIN quizzes qz ON qz.id = q.quiz_id
       WHERE qz.is_published = 1
         AND (q.subtopic_tags IS NULL OR TRIM(q.subtopic_tags) = "")
       ORDER BY q.id ASC
       LIMIT ?`,
      [batchSize]
    );

    if (untagged.length === 0) {
      return res.json({ success: true, processed: 0, remaining: 0 });
    }

    const compact = untagged.map((r) => ({
      id: String(r.id),
      quiz: String(r.quiz_title || "").slice(0, 80),
      q: String(r.question_english || r.question_text || "").replace(/\s+/g, " ").slice(0, 260),
    }));

    const parsed = await callGeminiJson({
      model: settings.model,
      systemInstruction: `You are an expert Indian Library & Information Science (LIS) & UGC NET taxonomist.
For each MCQ, assign 2-4 crisp, searchable subtopic tags as a comma-separated string (include both acronym and full name when relevant, e.g. "DDC, Dewey Decimal Classification, Knowledge Organization" or "CC, Colon Classification, PMEST, Ranganathan" or "MARC 21, Cataloguing Standards" or "Five Laws, Ranganathan" or "Library Legislation, Public Libraries Act" or "Koha, Library Automation" or "Bibliometrics, Bradford Law" or "UGC NET Paper 1, Teaching Aptitude").
Return STRICT JSON: { "tags": [ { "id": "exact id", "subtopicTags": "Tag 1, Tag 2, Tag 3" } ] }`,
      userPrompt: JSON.stringify(compact),
    });

    const tagList = Array.isArray(parsed?.tags) ? parsed.tags : [];
    let updatedCount = 0;
    for (const item of tagList) {
      const id = String(item?.id || "").trim();
      const tags = String(item?.subtopicTags || "").trim().slice(0, 500);
      if (id && tags) {
        await pool.query("UPDATE questions SET subtopic_tags = ? WHERE id = ?", [tags, id]);
        updatedCount++;
      }
    }

    await logAiUsage({
      feature: "admin_subtopic_backfill",
      actorEmail: "admin",
      actorRole: "admin",
      model: settings.model,
      cached: false,
      promptSummary: `Auto-tagged ${updatedCount} bank questions`,
    });

    const [statsRows] = await pool.query(
      `SELECT
         COUNT(*) AS totalQuestions,
         SUM(CASE WHEN q.subtopic_tags IS NOT NULL AND TRIM(q.subtopic_tags) != "" THEN 1 ELSE 0 END) AS taggedQuestions
       FROM questions q
       INNER JOIN quizzes qz ON qz.id = q.quiz_id
       WHERE qz.is_published = 1`
    );
    const totalQuestions = Number(statsRows[0]?.totalQuestions || 0);
    const taggedQuestions = Number(statsRows[0]?.taggedQuestions || 0);

    return res.json({
      success: true,
      processed: updatedCount,
      totalQuestions,
      taggedQuestions,
      remaining: Math.max(0, totalQuestions - taggedQuestions),
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Unified Initial Page Bootstrap: returns quizzes (meta), announcements, active banners, and catalog display settings in 1 round-trip
app.get('/api/bootstrap', async (req, res) => {
  try {
    const isAdmin = isAdminAuthenticatedRequest(req);
    const authenticatedCandidate = getAuthenticatedCandidate(req);

    const quizQuery = isAdmin
      ? 'SELECT * FROM quizzes ORDER BY created_at DESC'
      : 'SELECT * FROM quizzes WHERE is_published = 1 ORDER BY created_at DESC';

    const countPromise = (questionCountCache && Date.now() - questionCountCache.at < 60 * 1000)
      ? Promise.resolve(questionCountCache.questionCountMap)
      : pool.query('SELECT quiz_id, COUNT(*) AS total FROM questions GROUP BY quiz_id').then(([rows]) => {
          const map = new Map(rows.map((row) => [row.quiz_id, Number(row.total || 0)]));
          questionCountCache = { at: Date.now(), questionCountMap: map };
          return map;
        });

    const [[quizRows], questionCountMap, [announcementRows], [bannerRows], catalogDisplaySettings] = await Promise.all([
      pool.query(quizQuery),
      countPromise,
      pool.query('SELECT * FROM announcements ORDER BY created_at DESC'),
      pool.query('SELECT * FROM banners WHERE is_active = 1 ORDER BY display_order ASC, id DESC'),
      getCatalogDisplaySettings(),
    ]);

    const quizzes = [];
    for (const q of quizRows) {
      let allowedList = null;
      try { allowedList = q.allowed_emails ? JSON.parse(q.allowed_emails) : null; } catch { allowedList = null; }
      if (!isAdmin && Array.isArray(allowedList) && allowedList.length > 0) {
        const callerEmail = authenticatedCandidate?.email?.toLowerCase().trim() || '';
        if (!callerEmail || !allowedList.some((e) => String(e).toLowerCase().trim() === callerEmail)) continue;
      }
      if (!isAdmin && q.publish_at) {
        const pubMs = parseISTDateMs(q.publish_at);
        if (!isNaN(pubMs) && Date.now() < pubMs) continue;
      }
      quizzes.push({
        id: q.id,
        slug: q.slug || undefined,
        title: q.title,
        description: q.description,
        topic: q.topic,
        category: q.category,
        difficulty: q.difficulty || 'Medium',
        timeLimitMinutes: q.time_limit_minutes,
        passingPercentage: q.passing_percentage,
        negativeMarks: q.negative_marks,
        quizType: q.quiz_type,
        scheduledStartDateTime: q.scheduled_start_datetime,
        scheduledEndDateTime: q.scheduled_end_datetime,
        isPublished: Boolean(q.is_published),
        isGuestDemo: Boolean(q.is_guest_demo),
        createdAt: q.created_at,
        updatedAt: q.updated_at,
        author: q.author,
        enableCertificate: Boolean(q.enable_certificate),
        enableAntiCheating: Boolean(q.enable_anti_cheating),
        enableCameraProctoring: Boolean(q.enable_camera_proctoring),
        timingMode: q.timing_mode || 'quiz',
        sectionalConfig: safeJsonParse(q.sectional_config_json, []),
        questionTimeLimitSeconds: q.question_time_limit_seconds || 60,
        preventPreviousSectionReturn: Boolean(q.prevent_prev_section),
        preventEarlyNextSection: Boolean(q.prevent_early_next_section),
        preventPreviousQuestionReturn: Boolean(q.prevent_prev_question),
        preventEarlyNextQuestion: Boolean(q.prevent_early_next_question),
        preventQuestionCopy: q.prevent_question_copy !== undefined && q.prevent_question_copy !== null ? Boolean(q.prevent_question_copy) : true,
        preventScreenshot: q.prevent_screenshot !== undefined && q.prevent_screenshot !== null ? Boolean(q.prevent_screenshot) : true,
        enableWatermark: q.enable_watermark !== undefined && q.enable_watermark !== null ? Boolean(q.enable_watermark) : true,
        hideResultQuestions: Boolean(q.hide_result_questions),
        shuffleQuestions: q.shuffle_questions !== undefined ? Boolean(q.shuffle_questions) : true,
        shuffleOptions: q.shuffle_options !== undefined ? Boolean(q.shuffle_options) : true,
        enablePracticeMode: Boolean(q.enable_practice_mode),
        lockOptionOnSelect: Boolean(q.lock_option_on_select),
        defaultLanguageMode: q.default_language_mode || 'en',
        hasAccessCode: Boolean(q.access_code),
        accessCode: isAdmin ? (q.access_code || undefined) : undefined,
        allowedEmails: isAdmin ? (allowedList || undefined) : undefined,
        questionViewMode: q.question_view_mode || 'both',
        maxAttempts: q.max_attempts || 0,
        allowManualEarlyMove: Boolean(q.allow_manual_early_move),
        maxTabSwitches: q.max_tab_switches || 3,
        resultAnnouncementDateTime: q.result_announcement_datetime || undefined,
        autoEmailResults: q.auto_email_results !== 0 && q.auto_email_results !== false,
        publishAt: q.publish_at || undefined,
        customBadge: q.custom_badge || undefined,
        badgeExpiresAt: q.badge_expires_at || undefined,
        showBadge: q.show_badge !== 0,
        showCountdown: q.show_timer !== 0,
        showDates: q.show_dates !== 0,
        contestEndBehavior: q.contest_end_behavior === 'strict_cutoff' ? 'strict_cutoff' : 'allow_full_duration',
        questionCount: questionCountMap.get(q.id) || 0,
        questions: [],
      });
    }

    const announcements = announcementRows.map((a) => ({
      id: a.id,
      title: a.title,
      message: a.message,
      category: a.category || 'notice',
      showTimer: Boolean(a.show_timer),
      showDate: Boolean(a.show_date),
      showTime: Boolean(a.show_time),
      scheduledDateTime: a.scheduled_datetime,
      targetQuizId: a.target_quiz_id,
      isActive: Boolean(a.is_active),
      createdAt: a.created_at,
    }));

    const bannersBySlot = { hero: [], header_ad: [], footer_ad: [], catalog_ad: [] };
    for (const r of bannerRows) {
      const slotType = r.slot_type || 'hero';
      const item = {
        id: r.id,
        title: r.title,
        subtitle: r.subtitle,
        imageUrl: toBannerPublicImageUrl(r.id, r.image_url),
        badgeText: r.badge_text,
        ctaText: r.cta_text,
        ctaLink: r.cta_link,
        quizId: r.quiz_id,
        slotType,
        isActive: Boolean(r.is_active),
        displayOrder: r.display_order,
        allowDismiss: r.allow_dismiss === null || r.allow_dismiss === undefined ? true : Boolean(r.allow_dismiss),
        imageOnly: Boolean(r.image_only),
        createdAt: r.created_at,
      };
      if (!bannersBySlot[slotType]) bannersBySlot[slotType] = [];
      bannersBySlot[slotType].push(item);
    }

    if (!isAdmin && !authenticatedCandidate) {
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=15, must-revalidate');
    } else {
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    }
    return res.json({ quizzes, announcements, banners: bannersBySlot, catalogDisplaySettings });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/banners', async (req, res) => {
  try {
    const showAll = req.query.all === 'true' && isAdminAuthenticatedRequest(req);
    const slot = req.query.slot; // 'hero' | 'header_ad' | 'catalog_ad' | 'header_ad,catalog_ad'
    const cacheKey = showAll ? null : String(slot || '__all__').slice(0, 80);

    if (cacheKey && publicBannersCache.has(cacheKey)) {
      const cached = publicBannersCache.get(cacheKey);
      if (Date.now() - cached.ts < 60000) {
        res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
        return res.json(cached.data);
      }
    }

    let query = 'SELECT * FROM banners WHERE 1=1';
    const params = [];

    if (!showAll) {
      query += ' AND is_active = 1';
    }
    if (slot) {
      const slots = slot.split(',').map(s => s.trim());
      if (slots.length === 1) {
        query += ' AND slot_type = ?';
        params.push(slots[0]);
      } else {
        query += ` AND slot_type IN (${slots.map(() => '?').join(',')})`;
        params.push(...slots);
      }
    }

    query += ' ORDER BY display_order ASC, id DESC';

    const [rows] = await pool.query(query, params);
    const payload = rows.map(r => ({
      id: r.id,
      title: r.title,
      subtitle: r.subtitle,
      imageUrl: toBannerPublicImageUrl(r.id, r.image_url),
      badgeText: r.badge_text,
      ctaText: r.cta_text,
      ctaLink: r.cta_link,
      quizId: r.quiz_id,
      slotType: r.slot_type || 'hero',
      isActive: Boolean(r.is_active),
      displayOrder: r.display_order,
      allowDismiss: r.allow_dismiss === null || r.allow_dismiss === undefined ? true : Boolean(r.allow_dismiss),
      imageOnly: Boolean(r.image_only),
      createdAt: r.created_at,
    }));

    if (cacheKey) {
      // Bounded cache: arbitrary ?slot= values must never grow memory without limit
      for (const [k, v] of publicBannersCache.entries()) {
        if (Date.now() - v.ts > 60000) publicBannersCache.delete(k);
      }
      if (publicBannersCache.size >= 50) {
        const oldestKey = publicBannersCache.keys().next().value;
        if (oldestKey) publicBannersCache.delete(oldestKey);
      }
      publicBannersCache.set(cacheKey, { ts: Date.now(), data: payload });
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    }
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function isSafeNavUrl(url) {
  if (!url) return true;
  const trimmed = String(url).trim();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://') || (trimmed.startsWith('/') && !trimmed.startsWith('//'));
}

function isSafeImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return true;
  }
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed);
}

app.post('/api/banners', authenticateAdmin, async (req, res) => {
  const { title, subtitle, imageUrl, badgeText, ctaText, ctaLink, quizId, slotType = 'hero', isActive = true, displayOrder = 0, allowDismiss = true, imageOnly = false } = req.body;
  if (!imageUrl) {
    return res.status(400).json({ error: 'imageUrl is required' });
  }
  if (!isSafeImageUrl(imageUrl)) {
    return res.status(400).json({ error: 'Invalid imageUrl scheme. Use PNG/JPG/WebP/GIF upload or HTTP/HTTPS image URL.' });
  }
  if (ctaLink && !isSafeNavUrl(ctaLink)) {
    return res.status(400).json({ error: 'Invalid ctaLink protocol. Only https://, http://, or relative paths starting with / are allowed.' });
  }
  try {
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const cleanSubtitle = typeof subtitle === 'string' ? subtitle.trim() : '';
    const cleanBadge = typeof badgeText === 'string' ? badgeText.trim() : '';
    const cleanCta = typeof ctaText === 'string' ? ctaText.trim() : '';
    const safeCtaLink = ctaLink && isSafeNavUrl(ctaLink) ? String(ctaLink).trim() : '/';

    const [result] = await pool.query(
      `INSERT INTO banners (title, subtitle, image_url, badge_text, cta_text, cta_link, quiz_id, slot_type, is_active, display_order, allow_dismiss, image_only)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        cleanTitle,
        cleanSubtitle,
        imageUrl,
        cleanBadge,
        cleanCta,
        safeCtaLink,
        quizId || null,
        slotType || 'hero',
        isActive ? 1 : 0,
        parseInt(displayOrder || 0, 10),
        allowDismiss !== false ? 1 : 0,
        imageOnly ? 1 : 0,
      ]
    );
    publicBannersCache.clear(); bannerImageCache.clear();
    res.json({ success: true, id: result.insertId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/banners/:id', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  const { title, subtitle, imageUrl, badgeText, ctaText, ctaLink, quizId, slotType, isActive, displayOrder, allowDismiss, imageOnly } = req.body;
  if (imageUrl && !isSafeImageUrl(imageUrl)) {
    return res.status(400).json({ error: 'Invalid imageUrl scheme.' });
  }
  if (ctaLink && !isSafeNavUrl(ctaLink)) {
    return res.status(400).json({ error: 'Invalid ctaLink protocol.' });
  }
  try {
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const cleanSubtitle = typeof subtitle === 'string' ? subtitle.trim() : '';
    const cleanBadge = typeof badgeText === 'string' ? badgeText.trim() : '';
    const cleanCta = typeof ctaText === 'string' ? ctaText.trim() : '';
    const safeCtaLink = ctaLink && isSafeNavUrl(ctaLink) ? String(ctaLink).trim() : '/';

    // If admin edited metadata without replacing the image, keep the stored image_url intact
    const isSelfImageProxy = typeof imageUrl === 'string' && imageUrl.trim().startsWith(`/api/banners/${id}/image`);
    let finalImageUrl = imageUrl || '';
    if (isSelfImageProxy) {
      const [[existing]] = await pool.query('SELECT image_url FROM banners WHERE id = ? LIMIT 1', [id]);
      if (existing?.image_url) {
        finalImageUrl = existing.image_url;
      }
    }

    await pool.query(
      `UPDATE banners 
       SET title = ?,
           subtitle = ?,
           image_url = ?,
           badge_text = ?,
           cta_text = ?,
           cta_link = ?,
           quiz_id = ?,
           slot_type = ?,
           is_active = ?,
           display_order = ?,
           allow_dismiss = ?,
           image_only = ?
       WHERE id = ?`,
      [
        cleanTitle,
        cleanSubtitle,
        finalImageUrl,
        cleanBadge,
        cleanCta,
        safeCtaLink,
        quizId ? quizId : null,
        slotType || 'hero',
        isActive ? 1 : 0,
        parseInt(displayOrder || 0, 10),
        allowDismiss !== false ? 1 : 0,
        imageOnly ? 1 : 0,
        id,
      ]
    );
    publicBannersCache.clear(); bannerImageCache.clear();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/banners/:id/toggle', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const [[bRow]] = await pool.query('SELECT title, is_active FROM banners WHERE id = ? LIMIT 1', [id]);
    await pool.query('UPDATE banners SET is_active = NOT is_active WHERE id = ?', [id]);
    publicBannersCache.clear(); bannerImageCache.clear();
    const nowActive = bRow ? !Boolean(bRow.is_active) : true;
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `${nowActive ? '🖼️ Banner Enabled' : '🖼️ Banner Disabled'}: "${bRow?.title || id}"`,
      detailsText: `Banner ID: ${id} | New Status: ${nowActive ? 'ACTIVE' : 'HIDDEN'} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/banners/:id', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const [[bRow]] = await pool.query('SELECT title FROM banners WHERE id = ? LIMIT 1', [id]);
    await pool.query('DELETE FROM banners WHERE id = ?', [id]);
    publicBannersCache.clear(); bannerImageCache.clear();
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `🗑️ Banner Deleted: "${bRow?.title || id}"`,
      detailsText: `Banner ID: ${id} permanently removed. Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 2. QUESTION DISCUSSIONS & DOUBTS FORUM API
// ==========================================
// Central Public Discussions API (All Discussions / Filtered by Quiz or Candidate)
app.get('/api/discussions', async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '100', 10)));
    const quizId = req.query.quizId;
    const userEmail = req.query.userEmail;

    let query = `
      SELECT d.*, COALESCE(q.title, d.quiz_id) AS quiz_title,
        qs.question_text AS question_text, qs.question_english AS question_english, qs.question_hindi AS question_hindi
      FROM question_discussions d
      LEFT JOIN quizzes q ON d.quiz_id = q.id
      LEFT JOIN questions qs ON d.question_id = qs.id AND d.quiz_id = qs.quiz_id
    `;
    const params = [];
    const conditions = [];

    if (quizId) {
      conditions.push('d.quiz_id = ?');
      params.push(quizId);
    }
    if (userEmail) {
      conditions.push('d.user_email = ?');
      params.push(userEmail);
    }

    if (conditions.length > 0) {
      query += ` WHERE ${conditions.join(' AND ')}`;
    }

    query += ` ORDER BY d.is_pinned DESC, d.created_at DESC LIMIT ?`;
    params.push(limit);

    const [rows] = await pool.query(query, params);
    const uniqueQIds = [...new Set(rows.map((r) => r.question_id).filter(Boolean))];
    const optionsByQuestion = new Map();
    if (uniqueQIds.length > 0) {
      const [optRows] = await pool.query(
        'SELECT question_id, option_letter AS id, option_text AS text, image_url AS imageUrl FROM options WHERE question_id IN (?) ORDER BY option_letter ASC',
        [uniqueQIds]
      );
      for (const o of optRows) {
        let list = optionsByQuestion.get(o.question_id);
        if (!list) {
          list = [];
          optionsByQuestion.set(o.question_id, list);
        }
        list.push({ id: o.id, text: o.text, imageUrl: o.imageUrl || undefined });
      }
    }

    const isAdminViewer = isAdminAuthenticatedRequest(req);
    const viewerEmail = String(getAuthenticatedCandidate(req)?.email || '').toLowerCase().trim();
    const maskDiscussionEmail = (em) => {
      if (!em) return null;
      if (isAdminViewer || (viewerEmail && String(em).toLowerCase().trim() === viewerEmail)) return em;
      return String(em).replace(/(.{2})(.*)(?=@)/, '$1***');
    };
    res.json(rows.map(r => ({
      id: r.id,
      quizId: r.quiz_id,
      quizTitle: r.quiz_title || r.quiz_id,
      questionId: r.question_id,
      questionText: r.question_text || null,
      questionEnglish: r.question_english || null,
      questionHindi: r.question_hindi || null,
      // Neutral options only — never expose correctOptionId or explanation on public doubts
      questionOptions: optionsByQuestion.get(r.question_id) || [],
      userName: r.user_name,
      userEmail: maskDiscussionEmail(r.user_email),
      role: r.role,
      comment: r.comment,
      imageUrl: r.image_url || null,
      likesCount: r.likes_count,
      isPinned: Boolean(r.is_pinned),
      createdAt: r.created_at,
      updatedAt: r.updated_at || null,
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/discussions/:quizId/:questionId', async (req, res) => {
  const { quizId, questionId } = req.params;
  try {
    const [rows] = await pool.query(
      `SELECT * FROM question_discussions 
       WHERE quiz_id = ? AND question_id = ? 
       ORDER BY is_pinned DESC, id ASC`,
      [quizId, questionId]
    );
    const isAdminViewer = isAdminAuthenticatedRequest(req);
    const viewerEmail = String(getAuthenticatedCandidate(req)?.email || '').toLowerCase().trim();
    const maskDiscussionEmail = (em) => {
      if (!em) return null;
      if (isAdminViewer || (viewerEmail && String(em).toLowerCase().trim() === viewerEmail)) return em;
      return String(em).replace(/(.{2})(.*)(?=@)/, '$1***');
    };
    res.json(rows.map(r => ({
      id: r.id,
      quizId: r.quiz_id,
      questionId: r.question_id,
      userName: r.user_name,
      userEmail: maskDiscussionEmail(r.user_email),
      role: r.role,
      comment: r.comment,
      imageUrl: r.image_url || null,
      likesCount: r.likes_count,
      isPinned: Boolean(r.is_pinned),
      createdAt: r.created_at,
      updatedAt: r.updated_at || null,
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Rate Limiter: Maximum 30 like clicks per minute per IP (CWE-770)
const discussionLikeLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 30,
  message: 'Too many reactions submitted. Please wait a moment.'
});

app.post('/api/discussions/:id/like', discussionLikeLimiter, async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('UPDATE question_discussions SET likes_count = likes_count + 1 WHERE id = ?', [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/discussions', authenticateAdmin, async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '100', 10)));
    const [rows] = await pool.query(
      `SELECT d.*, q.title AS quiz_title,
              qs.question_text, qs.question_english, qs.question_hindi,
              qs.correct_option_id, qs.correct_option_ids_json, qs.explanation
       FROM question_discussions d
       LEFT JOIN quizzes q ON d.quiz_id = q.id
       LEFT JOIN questions qs ON qs.id = d.question_id AND qs.quiz_id = d.quiz_id
       ORDER BY d.created_at DESC LIMIT ?`,
      [limit]
    );
    const uniqueQIds = [...new Set(rows.map((r) => r.question_id).filter(Boolean))];
    const optionsByQuestion = new Map();
    if (uniqueQIds.length > 0) {
      const [optRows] = await pool.query(
        'SELECT question_id, option_letter AS id, option_text AS text, image_url AS imageUrl FROM options WHERE question_id IN (?) ORDER BY option_letter ASC',
        [uniqueQIds]
      );
      for (const o of optRows) {
        let list = optionsByQuestion.get(o.question_id);
        if (!list) {
          list = [];
          optionsByQuestion.set(o.question_id, list);
        }
        list.push({ id: o.id, text: o.text, imageUrl: o.imageUrl || undefined });
      }
    }
    res.json(rows.map(r => ({
      id: r.id,
      quizId: r.quiz_id,
      quizTitle: r.quiz_title || r.quiz_id,
      questionId: r.question_id,
      questionText: r.question_text || null,
      questionEnglish: r.question_english || null,
      questionHindi: r.question_hindi || null,
      questionOptions: optionsByQuestion.get(r.question_id) || [],
      correctOptionId: r.correct_option_id || null,
      correctOptionIds: safeJsonParse(r.correct_option_ids_json, undefined),
      explanation: r.explanation || null,
      userName: r.user_name,
      userEmail: r.user_email,
      role: r.role,
      comment: r.comment,
      imageUrl: r.image_url || null,
      likesCount: r.likes_count,
      isPinned: Boolean(r.is_pinned),
      createdAt: r.created_at,
      updatedAt: r.updated_at || null,
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/discussions/:id/pin', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const [[existingRow]] = await pool.query(
      `SELECT d.*, q.title AS quiz_title
       FROM question_discussions d
       LEFT JOIN quizzes q ON q.id = d.quiz_id
       WHERE d.id = ? LIMIT 1`,
      [id]
    );
    await pool.query('UPDATE question_discussions SET is_pinned = NOT is_pinned WHERE id = ?', [id]);
    const nowPinned = existingRow ? !Boolean(existingRow.is_pinned) : true;
    const commentPreview = existingRow?.comment
      ? String(existingRow.comment).replace(/\s+/g, ' ').trim().slice(0, 140)
      : '(empty)';

    // Audit Log: Solution Pinned / Unpinned with full comment context
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: req.adminUser?.name || 'Evalnium Admin',
      actorRole: 'admin',
      actionTitle: `${nowPinned ? '📌 Discussion Pinned' : '📌 Discussion Unpinned'} (Author: ${existingRow?.user_name || 'Unknown'})`,
      detailsText: `Comment ID: ${id} | Text: "${commentPreview}" | Author: ${existingRow?.user_name || 'Unknown'} (${existingRow?.user_email || 'N/A'}) | Quiz: "${existingRow?.quiz_title || existingRow?.quiz_id || 'N/A'}" | Q.${existingRow?.question_id || 'N/A'} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: existingRow ? {
        commentId: Number(id),
        nowPinned,
        authorName: existingRow.user_name,
        authorEmail: existingRow.user_email,
        quizId: existingRow.quiz_id,
        quizTitle: existingRow.quiz_title || null,
        questionId: existingRow.question_id,
        comment: existingRow.comment
      } : null
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/discussions/:id', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const [[existingRow]] = await pool.query(
      `SELECT d.*, q.title AS quiz_title
       FROM question_discussions d
       LEFT JOIN quizzes q ON q.id = d.quiz_id
       WHERE d.id = ? LIMIT 1`,
      [id]
    );

    await pool.query('DELETE FROM question_discussions WHERE id = ?', [id]);

    const commentPreview = existingRow?.comment
      ? String(existingRow.comment).replace(/\s+/g, ' ').trim().slice(0, 160)
      : '(not found / already deleted)';

    // Audit Log: Comment Deleted by Admin with full forensic snapshot
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: req.adminUser?.name || 'Evalnium Admin',
      actorRole: 'admin',
      actionTitle: `🗑️ Discussion Deleted: "${commentPreview.slice(0, 60)}" (Author: ${existingRow?.user_name || 'Unknown'})`,
      detailsText: `Comment ID: ${id} | Full Text: "${commentPreview}" | Author: ${existingRow?.user_name || 'Unknown'} (${existingRow?.user_email || 'N/A'}) | Quiz: "${existingRow?.quiz_title || existingRow?.quiz_id || 'N/A'}" | Q.${existingRow?.question_id || 'N/A'} | Likes: ${existingRow?.likes_count || 0} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: existingRow ? {
        commentId: Number(id),
        parentId: existingRow.parent_id || null,
        authorName: existingRow.user_name,
        authorEmail: existingRow.user_email,
        quizId: existingRow.quiz_id,
        quizTitle: existingRow.quiz_title || null,
        questionId: existingRow.question_id,
        likes: existingRow.likes_count || 0,
        deletedComment: existingRow.comment
      } : { commentId: Number(id) }
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Discussion Comment by Admin
const handleUpdateDiscussionComment = async (req, res) => {
  const { id } = req.params;
  const { comment } = req.body;

  if (!comment || typeof comment !== 'string' || !comment.trim()) {
    return res.status(400).json({ error: 'Comment text cannot be empty.' });
  }

  try {
    const [existing] = await pool.query(
      `SELECT d.*, q.title AS quiz_title
       FROM question_discussions d
       LEFT JOIN quizzes q ON q.id = d.quiz_id
       WHERE d.id = ? LIMIT 1`,
      [id]
    );
    if (!existing || existing.length === 0) {
      return res.status(404).json({ error: 'Discussion comment not found.' });
    }

    const row = existing[0];
    const trimmed = comment.trim();
    await pool.query(
      'UPDATE question_discussions SET comment = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [trimmed, id]
    );

    const oldPreview = String(row.comment || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const newPreview = trimmed.replace(/\s+/g, ' ').slice(0, 120);

    // Audit Log: Comment Edited by Admin with BEFORE -> AFTER diff
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: req.adminUser?.name || 'Evalnium Admin',
      actorRole: 'admin',
      actionTitle: `✏️ Discussion Comment Edited (Author: ${row.user_name || 'Unknown'})`,
      detailsText: `Comment ID: ${id} | Quiz: "${row.quiz_title || row.quiz_id}" | Q.${row.question_id} | Before: "${oldPreview}" -> After: "${newPreview}" | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: {
        commentId: Number(id),
        authorName: row.user_name,
        authorEmail: row.user_email,
        quizId: row.quiz_id,
        quizTitle: row.quiz_title || null,
        questionId: row.question_id,
        beforeComment: row.comment,
        afterComment: trimmed
      }
    });

    res.json({
      success: true,
      id: Number(id),
      comment: trimmed,
      updatedAt: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

app.put('/api/admin/discussions/:id', authenticateAdmin, handleUpdateDiscussionComment);
app.put('/api/discussions/:id', authenticateAdmin, handleUpdateDiscussionComment);

// Rate Limiter: Maximum 10 discussion comments per 5 minutes per IP (CWE-770)
const discussionCommentLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 10,
  message: 'Comment submission rate limit exceeded. Please wait a few minutes before posting again.'
});

app.post('/api/discussions/:quizId/:questionId', discussionCommentLimiter, async (req, res) => {
  const { quizId, questionId } = req.params;
  const { userName, userEmail, role = 'candidate', comment, imageUrl } = req.body;

  // Verification: Require authenticated user (Admin or Candidate)
  const isAdmin = isAdminAuthenticatedRequest(req);
  const authenticatedCandidate = getAuthenticatedCandidate(req);

  if (!isAdmin && !authenticatedCandidate) {
    return res.status(401).json({ error: 'Authentication required. Please sign in to ask doubts or participate in discussions.' });
  }

  if (!comment && !imageUrl) {
    return res.status(400).json({ error: 'Comment text or an attached image is required.' });
  }

  // Type and length validation
  const safeComment = typeof comment === 'string' ? comment.trim() : '';
  if (safeComment.length > 2000) {
    return res.status(400).json({ error: 'Comment must not exceed 2000 characters.' });
  }

  // If user requests a privileged role (admin, faculty, staff) but lacks credentials, forcefully demote to 'candidate'
  let verifiedRole = 'candidate';
  const requestedRole = String(role).toLowerCase().trim();
  if (requestedRole === 'admin' || requestedRole === 'faculty' || requestedRole === 'moderator' || requestedRole === 'staff') {
    if (isAdmin) {
      verifiedRole = 'admin';
    } else {
      console.warn(`[SECURITY ALERT] Unauthenticated actor attempted role impersonation: ${requestedRole}`);
      verifiedRole = 'candidate';
    }
  } else {
    verifiedRole = 'candidate';
  }

  // Resolve verified identity
  const verifiedName = isAdmin
    ? 'Evalnium Admin'
    : (authenticatedCandidate?.name || (typeof userName === 'string' && userName.trim()) || 'Candidate');

  const verifiedEmail = isAdmin
    ? 'evalniumlis@gmail.com'
    : (authenticatedCandidate?.email || (userEmail ? String(userEmail).slice(0, 255).trim() : null));

  // Sanitize attached picture / link (base64 image or url)
  let cleanImageUrl = null;
  if (typeof imageUrl === 'string' && imageUrl.trim().length > 0) {
    const trimmed = imageUrl.trim();
    if (trimmed.startsWith('data:image/') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      cleanImageUrl = trimmed.slice(0, 1000000); // 1MB ceiling
    }
  }

  try {
    // Check if this is the original thread question or a subsequent reply
    const [existingRows] = await pool.query(
      'SELECT COUNT(*) as count FROM question_discussions WHERE quiz_id = ? AND question_id = ?',
      [String(quizId).slice(0, 100), String(questionId).slice(0, 100)]
    );
    const isReply = (existingRows[0]?.count || 0) > 0;

    const [result] = await pool.query(
      `INSERT INTO question_discussions (quiz_id, question_id, user_name, user_email, role, comment, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        String(quizId).slice(0, 100),
        String(questionId).slice(0, 100),
        verifiedName.slice(0, 100),
        verifiedEmail,
        verifiedRole,
        safeComment || 'Attached image / solution',
        cleanImageUrl
      ]
    );

    // Audit Logging: Detailed Discussion Post / Reply (Actual Paper Title + Question preview + Comment + Device)
    let discQuizTitle = String(quizId).slice(0, 60);
    let discQPreview = '';
    try {
      const [[qMeta]] = await pool.query(
        `SELECT qz.title AS quiz_title, q.question_text, q.question_english
         FROM quizzes qz
         LEFT JOIN questions q ON q.quiz_id = qz.id AND q.id = ?
         WHERE qz.id = ? LIMIT 1`,
        [String(questionId).slice(0, 100), String(quizId).slice(0, 100)]
      );
      if (qMeta?.quiz_title) discQuizTitle = qMeta.quiz_title;
      const qt = String(qMeta?.question_text || qMeta?.question_english || '').replace(/\s+/g, ' ').trim();
      if (qt) discQPreview = ` | Q: "${qt.slice(0, 110)}${qt.length > 110 ? '...' : ''}"`;
    } catch { }

    recordAuditLog({
      eventType: isReply ? 'doubt_reply' : 'doubt_post',
      severity: 'info',
      actorName: verifiedName,
      actorEmail: verifiedEmail,
      actorRole: verifiedRole === 'admin' ? 'admin' : 'student',
      actionTitle: isReply
        ? `💬 Discussion Reply in "${discQuizTitle}" (Q.${String(questionId).slice(0, 24)})`
        : `❓ New Doubt in "${discQuizTitle}" (Q.${String(questionId).slice(0, 24)})`,
      detailsText: `Comment: "${safeComment.slice(0, 320)}${safeComment.length > 320 ? '...' : ''}"${cleanImageUrl ? ' [Image Attached]' : ''}${discQPreview} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    res.json({ success: true, id: result.insertId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Rate Limiter: Maximum 30 proctoring telemetry submissions per minute per IP to prevent flood DoS (CWE-400)
const proctoringLogLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 120,
  message: 'Excessive proctoring telemetry events submitted. Throttled to prevent service degradation.'
});

// ==========================================
// 3. LIVE PROCTORING & ANTI-CHEATING API
// ==========================================
app.post('/api/proctoring/log', proctoringLogLimiter, async (req, res) => {
  const isAdmin = isAdminAuthenticatedRequest(req);
  const authenticatedCandidate = getAuthenticatedCandidate(req);
  if (!isAdmin && !authenticatedCandidate) {
    return res.status(401).json({ error: 'Authentication required for proctoring telemetry.' });
  }

  const { sessionId, quizId, candidateName, candidateEmail, violationType, details, snapshotBase64 } = req.body;
  if (!quizId || !violationType) {
    return res.status(400).json({ error: 'quizId and violationType are required' });
  }

  // Type and length validation to defend against memory exhaustion and buffer overflows (CWE-20)
  if (typeof quizId !== 'string' || quizId.length > 100 || typeof violationType !== 'string' || violationType.length > 100) {
    return res.status(400).json({ error: 'Invalid quizId or violationType format.' });
  }

  // Bind candidate identity to signed session cookie if authenticated to prevent identity spoofing (CWE-639)
  let effectiveEmail = candidateEmail ? String(candidateEmail).slice(0, 255) : null;
  let effectiveName = candidateName ? String(candidateName).slice(0, 255) : 'Anonymous Candidate';

  if (req.signedCookies?.evalnium_session) {
    try {
      const session = JSON.parse(req.signedCookies.evalnium_session);
      if (session.email) effectiveEmail = session.email;
    } catch { }
  }

  // Validate snapshotBase64 format and length (max 10MB)
  let validatedSnapshot = null;
  if (snapshotBase64) {
    if (typeof snapshotBase64 === 'string' && snapshotBase64.length <= 10 * 1024 * 1024 && snapshotBase64.startsWith('data:image/')) {
      validatedSnapshot = snapshotBase64;
    } else {
      console.warn('[PROCTORING SECURITY] Rejected invalid or oversized webcam snapshot.');
    }
  }

  try {
    await pool.query(
      `INSERT INTO proctoring_logs (session_id, quiz_id, candidate_name, candidate_email, violation_type, details, snapshot_base64)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        (sessionId && typeof sessionId === 'string') ? sessionId.slice(0, 100) : 'session_' + Date.now(),
        quizId,
        effectiveName,
        effectiveEmail,
        violationType,
        (details && typeof details === 'string') ? details.slice(0, 1000) : '',
        validatedSnapshot,
      ]
    );

    recordAuditLog({
      eventType: 'proctoring_alert',
      severity: 'danger',
      actorName: effectiveName,
      actorEmail: effectiveEmail,
      actorRole: 'student',
      actionTitle: `🚨 Anti-Cheating Alert: ${violationType} by ${effectiveName}`,
      detailsText: details ? String(details).slice(0, 500) : `Proctoring violation event logged for quiz ID: ${quizId}. Snapshot: ${Boolean(validatedSnapshot)}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin-only endpoint to inspect all captured proctoring snapshots & violation logs
app.get('/api/proctoring/logs', authenticateAdmin, async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '100', 10)));
    const [rows] = await pool.query(
      `SELECT id, session_id, quiz_id, candidate_name, candidate_email, violation_type, details, snapshot_base64, created_at
       FROM proctoring_logs
       ORDER BY id DESC
       LIMIT ?`,
      [limit]
    );
    res.json({
      success: true,
      logs: rows.map(r => ({
        id: r.id,
        sessionId: r.session_id,
        quizId: r.quiz_id,
        candidateName: r.candidate_name,
        candidateEmail: r.candidate_email,
        violationType: r.violation_type,
        details: r.details,
        snapshotBase64: r.snapshot_base64 || null,
        createdAt: r.created_at,
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Authoritative Proctoring Telemetry & Biometric Audit Log Guard (CWE-200 / CWE-306)
app.get('/api/proctoring/logs/:quizId', async (req, res) => {
  const { quizId } = req.params;
  const { candidateEmail, sessionId } = req.query;

  // Verify administrative privileges via signed session cookie or security headers
  const isAdmin = isAdminAuthenticatedRequest(req);

  // Inspect authenticated candidate session
  const authenticatedCandidate = getAuthenticatedCandidate(req);

  // Deny anonymous exfiltration of candidate webcam captures and violation records
  if (!isAdmin && !authenticatedCandidate) {
    return res.status(401).json({
      success: false,
      error: 'Access Denied: Authentication required to inspect proctoring telemetry.'
    });
  }

  try {
    let query = 'SELECT * FROM proctoring_logs WHERE quiz_id = ?';
    const params = [quizId];

    if (isAdmin) {
      // Administrators have granular filter capabilities
      if (candidateEmail) {
        query += ' AND candidate_email = ?';
        params.push(candidateEmail);
      } else if (sessionId) {
        query += ' AND session_id = ?';
        params.push(sessionId);
      }
    } else {
      // Non-administrative candidates are strictly restricted to their own session telemetry (CWE-639 IDOR protection)
      query += ' AND candidate_email = ?';
      params.push(authenticatedCandidate.email);
    }

    query += ' ORDER BY id DESC LIMIT 100';

    const [rows] = await pool.query(query, params);
    res.json(rows.map(r => ({
      id: r.id,
      sessionId: r.session_id,
      quizId: r.quiz_id,
      candidateName: r.candidate_name,
      candidateEmail: r.candidate_email,
      violationType: r.violation_type,
      details: r.details,
      snapshotBase64: r.snapshot_base64,
      createdAt: r.created_at,
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 4. CERTIFICATE VERIFICATION API
// ==========================================
// Rate Limiter: Maximum 30 certificate verifications per minute per IP to prevent automated scraping (CWE-799)
const certificateVerificationLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 30,
  message: 'Certificate verification rate limit reached. Please wait a moment before trying again.'
});

app.get('/api/certificates/verify/:certId', certificateVerificationLimiter, async (req, res) => {
  const { certId } = req.params;

  // Validate certId format
  if (!certId || typeof certId !== 'string' || certId.length > 100) {
    return res.status(400).json({ valid: false, message: 'Invalid certificate identifier format.' });
  }

  try {
    const [rows] = await pool.query(
      `SELECT r.*, COALESCE(q.title, r.quiz_title) AS current_quiz_title 
       FROM results r 
       LEFT JOIN quizzes q ON r.quiz_id = q.id 
       WHERE r.id = ? LIMIT 1`,
      [certId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ valid: false, message: 'Certificate record not found in National Registry.' });
    }

    const r = rows[0];

    // Determine administrative access
    const isAdmin = isAdminAuthenticatedRequest(req);

    // Check if caller is the certificate owner (via signed candidate session)
    let isOwner = false;
    if (req.signedCookies?.evalnium_session) {
      try {
        const session = JSON.parse(req.signedCookies.evalnium_session);
        if (session.email && r.candidate_email && session.email.toLowerCase() === r.candidate_email.toLowerCase()) {
          isOwner = true;
        }
      } catch { }
    }

    // PII Protection: Mask email address for general public verifiers (CWE-200)
    const maskedEmail = (isAdmin || isOwner)
      ? r.candidate_email
      : (r.candidate_email ? r.candidate_email.replace(/(.{2})(.*)(?=@)/, '$1***') : null);

    res.json({
      valid: true,
      certificateId: r.id,
      candidateName: r.candidate_name,
      candidateEmail: maskedEmail,
      quizTitle: r.current_quiz_title || r.quiz_title,
      score: r.score,
      maxScore: r.max_score,
      percentage: r.percentage,
      passed: Boolean(r.passed),
      attemptedAt: r.attempted_at,
      issuedBy: 'Evalnium Online Practice Portal',
      verificationUrl: `https://evalnium.app/verify/${r.id}`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 5. ADMIN OUTGOING EMAIL TEMPLATES API
// ==========================================

// Endpoint A: Fetch all email templates for Admin Studio
app.get('/api/admin/email/templates', authenticateAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM email_templates ORDER BY id ASC');
    res.json({
      success: true,
      templates: rows
    });
  } catch (err) {
    console.error('Error fetching email templates:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Endpoint B: Update an existing email template
app.put('/api/admin/email/templates/:id', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  const { template_name, subject, preheader, heading, body_text, cta_text, cta_url } = req.body;

  if (!subject || !heading || !body_text) {
    return res.status(400).json({
      success: false,
      error: 'Subject, heading, and body_text are required fields.'
    });
  }

  // Enforce string lengths to prevent buffer bloat and database errors
  const safeSubject = String(subject).trim().slice(0, 255);
  const safePreheader = String(preheader || '').trim().slice(0, 255);
  const safeHeading = String(heading).trim().slice(0, 255);
  const safeBodyText = String(body_text).trim().slice(0, 10000);
  // Allow intentionally blank CTA text (e.g., minimal OTP verification letter without button)
  const safeCtaText = cta_text === undefined || cta_text === null ? '' : String(cta_text).trim().slice(0, 100);
  const safeTemplateName = String(template_name || id).trim().slice(0, 100);

  // Protocol Whitelist & Phishing / XSS Link Sanitization (CWE-79 / CWE-601)
  const rawUrl = cta_url === undefined || cta_url === null ? '' : String(cta_url).trim();
  if (rawUrl && !rawUrl.startsWith('https://') && !rawUrl.startsWith('http://') && !(rawUrl.startsWith('/') && !rawUrl.startsWith('//'))) {
    return res.status(400).json({
      success: false,
      error: 'Security Violation: CTA URL must use HTTPS, HTTP, or a relative root-scoped path (e.g., "/exam/{{quiz_id}}"). Pseudo-protocols like javascript: or protocol-relative // links are prohibited.'
    });
  }
  const safeCtaUrl = safeCtaText ? (rawUrl || '/').slice(0, 500) : rawUrl.slice(0, 500);

  try {
    const [result] = await pool.query(
      `UPDATE email_templates 
       SET template_name = ?, subject = ?, preheader = ?, heading = ?, body_text = ?, cta_text = ?, cta_url = ? 
       WHERE id = ?`,
      [
        safeTemplateName,
        safeSubject,
        safePreheader || null,
        safeHeading,
        safeBodyText,
        safeCtaText,
        safeCtaUrl,
        String(id).slice(0, 50)
      ]
    );

    invalidateEmailTemplateCache(String(id).slice(0, 50));

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, error: 'Email template not found.' });
    }

    // Record an audit log for the administrator's activity trail
    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin System',
      actionTitle: `📝 Email Template Updated: ${safeTemplateName}`,
      detailsText: `Subject: "${safeSubject}" | Preheader: "${safePreheader || '(auto)'}" | CTA: "${safeCtaText || '(none)'}" -> "${safeCtaUrl || '(none)'}"`
    });

    res.json({
      success: true,
      message: `Template "${id}" successfully updated.`,
      template: {
        id,
        template_name: safeTemplateName,
        subject: safeSubject,
        preheader: safePreheader,
        heading: safeHeading,
        body_text: safeBodyText,
        cta_text: safeCtaText,
        cta_url: safeCtaUrl
      }
    });
  } catch (err) {
    console.error(`Error updating email template "${id}":`, err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Endpoint B2: Server-rendered Pixel-Accurate Editorial Preview (HTML + Plain Text)
app.post('/api/admin/email/preview-html', authenticateAdmin, async (req, res) => {
  try {
    const {
      templateId = 'candidate_notice',
      subject = '',
      preheader = '',
      heading = '',
      body_text = '',
      cta_text = '',
      cta_url = '',
      richBlocks = null,
      sampleData = {},
    } = req.body || {};

    const mergedSample = {
      candidate_name: 'Priya Sharma',
      quiz_title: 'UGC NET LIS (Code 59) — Full Mock Test 06',
      question_count: 100,
      duration_minutes: 120,
      quiz_id: 'ugc-net-lis-mock-06',
      score: 164,
      max_score: 200,
      percentage: 82.0,
      result_status: 'PASSED',
      custom_message: 'Phase 1 of the All-India UGC NET LIS CBT series is live. Attempt before Sunday 9 PM IST for the national ranking.',
      otp: '849201',
      target_exam: 'UGC NET / JRF (LIS)',
      active_mistakes: 14,
      ...sampleData,
    };

    const built = buildEditorialEmail({
      to: 'priya.sharma@example.com',
      templateId,
      subject,
      preheader,
      heading,
      bodyText: body_text,
      ctaText: cta_text,
      ctaUrl: cta_url,
      templateData: mergedSample,
      richBlocks,
    });

    return res.json({
      success: true,
      subject: built.subject,
      preheader: built.preheader,
      html: built.html,
      text: built.text,
      ctaUrl: built.ctaUrl,
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Helper: Find inactive registered candidates eligible for 7-day study/streak reminder
async function findInactiveStreakCandidates(inactivityDays = 7, cooldownDays = 14) {
  const [rows] = await pool.query(
    `SELECT u.uid, u.name, u.email, u.target_exam, u.created_at,
            MAX(r.attempted_at) AS last_attempt_at,
            (SELECT COUNT(*) FROM user_mistakes um WHERE LOWER(um.candidate_email) = LOWER(u.email) AND um.status = 'active') AS active_mistakes
     FROM users u
     LEFT JOIN results r ON LOWER(r.candidate_email) = LOWER(u.email)
     WHERE u.email IS NOT NULL
       AND u.email != ''
       AND u.email NOT LIKE '%@evalnium.app'
       AND NOT EXISTS (
         SELECT 1 FROM email_logs el
         WHERE LOWER(el.recipient_email) = LOWER(u.email)
           AND el.email_type = 'streak_reminder'
           AND el.status = 'sent'
           AND el.sent_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
       )
     GROUP BY u.uid, u.name, u.email, u.target_exam, u.created_at
     HAVING (
       (last_attempt_at IS NOT NULL AND STR_TO_DATE(LEFT(REPLACE(last_attempt_at, 'T', ' '), 19), '%Y-%m-%d %H:%i:%s') <= DATE_SUB(NOW(), INTERVAL ? DAY))
       OR
       (last_attempt_at IS NULL AND STR_TO_DATE(LEFT(REPLACE(u.created_at, 'T', ' '), 19), '%Y-%m-%d %H:%i:%s') <= DATE_SUB(NOW(), INTERVAL ? DAY))
     )
     ORDER BY u.created_at DESC
     LIMIT 250`,
    [cooldownDays, inactivityDays, inactivityDays]
  );
  return rows || [];
}

// Endpoint B3: Admin Email Automation Settings & Deliverability Diagnostics
app.get('/api/admin/email/settings', authenticateAdmin, async (_req, res) => {
  try {
    const settings = await getEmailAutomationSettings();
    const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
    const smtpPort = Number(process.env.SMTP_PORT || 587) || 587;
    const senderEmail = (process.env.SMTP_FROM || process.env.SMTP_USER || '').trim();
    const senderDomain = senderEmail.includes('@') ? senderEmail.split('@')[1].toLowerCase() : '';
    const isBrandedDomain = Boolean(senderDomain && senderDomain !== 'gmail.com' && senderDomain !== 'googlemail.com');
    const hasFallbackSmtp = Boolean(
      (process.env.SMTP_FALLBACK_USER || process.env.SMTP_SECONDARY_USER) &&
      (process.env.SMTP_FALLBACK_PASS || process.env.SMTP_SECONDARY_PASS)
    );

    let eligibleInactiveCount = 0;
    try {
      const eligible = await findInactiveStreakCandidates(settings.streakInactivityDays, settings.streakCooldownDays);
      eligibleInactiveCount = eligible.length;
    } catch { }

    return res.json({
      success: true,
      settings,
      deliverability: {
        smtpHost,
        smtpPort,
        senderEmail: senderEmail || '(not configured)',
        senderDomain: senderDomain || 'unknown',
        isBrandedDomain,
        hasFallbackSmtp,
        multipartPlainText: true,
        hiddenPreheader: true,
        darkModeSafe: true,
        editorialWhiteLayout: true,
        eligibleInactiveCount,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Endpoint B4: Update Email Automation Settings (Full Admin Control + Audit Logged)
app.put('/api/admin/email/settings', authenticateAdmin, async (req, res) => {
  try {
    const prev = await getEmailAutomationSettings();
    const next = {
      enableWelcomeEmail: req.body.enableWelcomeEmail !== undefined ? Boolean(req.body.enableWelcomeEmail) : prev.enableWelcomeEmail,
      enableStreakReminder: req.body.enableStreakReminder !== undefined ? Boolean(req.body.enableStreakReminder) : prev.enableStreakReminder,
      streakInactivityDays: Math.min(60, Math.max(2, Number(req.body.streakInactivityDays ?? prev.streakInactivityDays) || 7)),
      streakCooldownDays: Math.min(90, Math.max(3, Number(req.body.streakCooldownDays ?? prev.streakCooldownDays) || 14)),
      senderDisplayName: String(req.body.senderDisplayName ?? prev.senderDisplayName ?? 'Evalnium').trim().slice(0, 60) || 'Evalnium',
      replyToEmail: String(req.body.replyToEmail ?? prev.replyToEmail ?? '').trim().slice(0, 160),
    };

    if (next.replyToEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.replyToEmail)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid Reply-To email address or leave it blank.' });
    }

    const serialized = JSON.stringify(next);
    await pool.query(
      "INSERT INTO system_settings (setting_key, setting_value) VALUES ('email_automation_settings', ?) ON DUPLICATE KEY UPDATE setting_value = ?",
      [serialized, serialized]
    );
    invalidateEmailAutomationSettingsCache();

    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin System',
      actionTitle: 'Email Automation Settings Updated',
      detailsText: `Welcome Email: ${next.enableWelcomeEmail ? 'ON' : 'OFF'} | Streak Reminder: ${next.enableStreakReminder ? 'ON' : 'OFF'} (${next.streakInactivityDays}d inactive / ${next.streakCooldownDays}d cooldown) | Sender Name: ${next.senderDisplayName}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true, settings: next });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Endpoint B5: Run (or Dry-Run Preview) 7-Day Inactivity / Streak Reminder Batch
app.post('/api/admin/email/streak-reminder/run', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getEmailAutomationSettings();
    const dryRun = Boolean(req.body?.dryRun);
    const maxBatch = Math.min(100, Math.max(1, Number(req.body?.maxBatch) || 40));
    const eligible = await findInactiveStreakCandidates(settings.streakInactivityDays, settings.streakCooldownDays);

    if (dryRun) {
      return res.json({
        success: true,
        dryRun: true,
        eligibleCount: eligible.length,
        sampleRecipients: eligible.slice(0, 10).map((u) => ({
          name: u.name,
          email: u.email,
          lastAttemptAt: u.last_attempt_at || null,
          activeMistakes: Number(u.active_mistakes || 0),
        })),
      });
    }

    const batch = eligible.slice(0, maxBatch);
    if (batch.length === 0) {
      return res.json({
        success: true,
        dispatchedCount: 0,
        message: 'No inactive candidates currently match the inactivity & cooldown window.',
      });
    }

    (async () => {
      let sent = 0;
      for (const cand of batch) {
        try {
          await sendTemplatedEmail({
            to: cand.email,
            templateId: 'streak_reminder',
            templateData: {
              candidate_name: cand.name || 'Aspirant',
              target_exam: cand.target_exam || 'UGC NET LIS',
              active_mistakes: Number(cand.active_mistakes || 0),
            },
          });
          sent++;
          await new Promise((r) => setTimeout(r, 1200));
        } catch (err) {
          console.error(`[STREAK REMINDER] Failed for ${cand.email}:`, err.message);
        }
      }
      console.log(`[STREAK REMINDER] Dispatched ${sent}/${batch.length} study check-in emails.`);
    })();

    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'success',
      actorName: 'Admin System',
      actionTitle: `Study Streak Reminder Batch Initiated (${batch.length} candidates)`,
      detailsText: `Inactivity >= ${settings.streakInactivityDays}d | Cooldown >= ${settings.streakCooldownDays}d`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({
      success: true,
      dispatchedCount: batch.length,
      message: `Study check-in emails queued in background for ${batch.length} inactive candidate(s).`,
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Background worker: 6-hour automatic inactivity reminder (strictly gated by Admin enableStreakReminder toggle)
let streakReminderWorkerRunning = false;
async function processAutomaticStreakReminders() {
  if (streakReminderWorkerRunning || !pool) return;
  streakReminderWorkerRunning = true;
  try {
    const settings = await getEmailAutomationSettings();
    if (!settings.enableStreakReminder) return;
    const eligible = await findInactiveStreakCandidates(settings.streakInactivityDays, settings.streakCooldownDays);
    const batch = eligible.slice(0, 25);
    for (const cand of batch) {
      try {
        await sendTemplatedEmail({
          to: cand.email,
          templateId: 'streak_reminder',
          templateData: {
            candidate_name: cand.name || 'Aspirant',
            target_exam: cand.target_exam || 'UGC NET LIS',
            active_mistakes: Number(cand.active_mistakes || 0),
          },
        });
        await new Promise((r) => setTimeout(r, 1500));
      } catch (err) {
        console.error(`[AUTO STREAK REMINDER] Failed for ${cand.email}:`, err.message);
      }
    }
  } catch {
    // Ignore early-boot errors before DB tables initialize
  } finally {
    streakReminderWorkerRunning = false;
  }
}
setInterval(processAutomaticStreakReminders, 6 * 60 * 60 * 1000).unref();

// ==========================================
// 6. ADMIN BROADCAST & TEST PREVIEW APIs
// ==========================================

// Endpoint C: Fetch Broadcast History
app.get('/api/admin/email/broadcasts', authenticateAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM email_broadcasts ORDER BY id DESC LIMIT 50');
    res.json({
      success: true,
      broadcasts: rows
    });
  } catch (err) {
    console.error('Error fetching broadcast logs:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Endpoint D: Send or Schedule Broadcast Announcement to Candidates
app.post('/api/admin/email/broadcast', authenticateAdmin, async (req, res) => {
  const {
    title,
    subject,
    preheader = '',
    message_body,
    target_audience = 'all',
    scheduled_for = null,
    rich_blocks = null,
    cta_text = 'Open Evalnium',
    cta_url = '/dashboard',
  } = req.body;

  if (!title || !subject || !message_body) {
    return res.status(400).json({
      success: false,
      error: 'Title, subject, and message_body are required for broadcasting.'
    });
  }

  try {
    // 1. Gather distinct candidate recipients
    let recipients = [];
    if (target_audience === 'inactive_7d') {
      const cfg = await getEmailAutomationSettings();
      const inactiveRows = await findInactiveStreakCandidates(cfg.streakInactivityDays, cfg.streakCooldownDays);
      recipients = inactiveRows.map((u) => ({ email: u.email, name: u.name }));
    } else if (target_audience && target_audience !== 'all') {
      const [quizRows] = await pool.query(
        `SELECT DISTINCT candidate_email AS email, candidate_name AS name 
         FROM results 
         WHERE quiz_id = ? 
           AND candidate_email IS NOT NULL 
           AND candidate_email != '' 
           AND candidate_email NOT LIKE '%@evalnium.app'`,
        [target_audience]
      );
      recipients = quizRows;
    } else {
      const [allRows] = await pool.query(
        `SELECT DISTINCT email, name 
         FROM users 
         WHERE email IS NOT NULL 
           AND email != '' 
           AND email NOT LIKE '%@evalnium.app'`
      );
      recipients = allRows;
    }

    const count = recipients.length;
    const nowIso = new Date().toISOString();
    const isWeeklyDigest = rich_blocks?.type === 'weekly_digest';
    const richPayloadObj = rich_blocks || preheader || cta_text || cta_url
      ? { rich_blocks: rich_blocks || null, preheader: String(preheader || ''), cta_text: String(cta_text || ''), cta_url: String(cta_url || '') }
      : null;

    // 2. Persist broadcast record in MySQL
    const [insertResult] = await pool.query(
      `INSERT INTO email_broadcasts 
       (title, subject, message_body, target_audience, recipients_count, status, scheduled_for, rich_payload_json, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title,
        subject,
        message_body,
        target_audience,
        count,
        scheduled_for ? 'scheduled' : 'sent',
        scheduled_for || null,
        richPayloadObj ? JSON.stringify(richPayloadObj) : null,
        nowIso
      ]
    );

    // 3. Asynchronous Batch Dispatch (Non-blocking background loop, preserves Admin custom Subject & Heading!)
    if (!scheduled_for && count > 0) {
      (async () => {
        console.log(`[BROADCAST START] 📢 Dispatching "${title}" to ${count} candidate(s)...`);
        let successCount = 0;
        for (const recipient of recipients) {
          try {
            await sendTemplatedEmail({
              to: recipient.email,
              templateId: 'candidate_notice',
              templateData: {
                candidate_name: recipient.name || 'Aspirant',
                custom_message: message_body
              },
              overrideSubject: subject,
              overridePreheader: String(preheader || ''),
              overrideHeading: title,
              overrideBody: isWeeklyDigest
                ? message_body
                : `Hello {{candidate_name}},\n\n${message_body}`,
              overrideCtaText: String(cta_text ?? 'Open Evalnium'),
              overrideCtaUrl: String(cta_url ?? '/dashboard'),
              richBlocks: rich_blocks || null,
              logTypeOverride: isWeeklyDigest ? 'weekly_digest' : 'broadcast',
            });
            successCount++;
            // 1200ms cooldown between emails to respect SMTP throughput and prevent spam block
            await new Promise(resolve => setTimeout(resolve, 1200));
          } catch (sendErr) {
            console.error(`Failed sending broadcast email to ${recipient.email}:`, sendErr.message);
          }
        }
        console.log(`[BROADCAST FINISHED] 🏁 Dispatched ${successCount}/${count} emails for "${title}".`);
      })();
    }

    // 4. Record admin audit log
    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'success',
      actorName: 'Admin System',
      actionTitle: `📢 Broadcast Email Dispatched: "${title}"`,
      detailsText: `Sent to ${count} candidate recipient(s). Subject: "${subject}". Target: ${target_audience}.${isWeeklyDigest ? ' (Structured Weekly Digest cards)' : ''}`
    });

    res.json({
      success: true,
      message: scheduled_for
        ? `Broadcast scheduled for ${count} candidate(s).`
        : `Broadcast initiated for ${count} candidate(s) in background.`,
      broadcastId: insertResult.insertId,
      recipientsCount: count
    });
  } catch (err) {
    console.error('Error initiating broadcast email:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Background worker: dispatch scheduled email broadcasts once their scheduled_for (IST) arrives
let scheduledBroadcastWorkerRunning = false;
async function processScheduledEmailBroadcasts() {
  if (scheduledBroadcastWorkerRunning) return;
  scheduledBroadcastWorkerRunning = true;
  try {
    const [pendingRows] = await pool.query(
      `SELECT id, title, subject, message_body, target_audience, scheduled_for, rich_payload_json
       FROM email_broadcasts
       WHERE status = 'scheduled' AND scheduled_for IS NOT NULL`
    );
    const nowMs = Date.now();
    for (const b of pendingRows) {
      const dueMs = parseISTDateMs(b.scheduled_for);
      if (isNaN(dueMs) || dueMs > nowMs) continue;

      // Atomically claim the row so concurrent ticks can never double-send
      const [claim] = await pool.query(
        `UPDATE email_broadcasts SET status = 'sending' WHERE id = ? AND status = 'scheduled'`,
        [b.id]
      );
      if (!claim || claim.affectedRows === 0) continue;

      try {
        let recipients = [];
        if (b.target_audience === 'inactive_7d') {
          const cfg = await getEmailAutomationSettings();
          const inactiveRows = await findInactiveStreakCandidates(cfg.streakInactivityDays, cfg.streakCooldownDays);
          recipients = inactiveRows.map((u) => ({ email: u.email, name: u.name }));
        } else if (b.target_audience && b.target_audience !== 'all') {
          const [qRows] = await pool.query(
            `SELECT DISTINCT candidate_email AS email, candidate_name AS name
             FROM results
             WHERE quiz_id = ? AND candidate_email IS NOT NULL AND candidate_email != '' AND candidate_email NOT LIKE '%@evalnium.app'`,
            [b.target_audience]
          );
          recipients = qRows;
        } else {
          const [allRows] = await pool.query(
            `SELECT DISTINCT email, name
             FROM users
             WHERE email IS NOT NULL AND email != '' AND email NOT LIKE '%@evalnium.app'`
          );
          recipients = allRows;
        }

        let parsedPayload = null;
        try {
          if (b.rich_payload_json) parsedPayload = JSON.parse(b.rich_payload_json);
        } catch { }
        const richBlocks = parsedPayload?.rich_blocks || null;
        const isWeeklyDigest = richBlocks?.type === 'weekly_digest';

        let successCount = 0;
        for (const recipient of recipients) {
          try {
            await sendTemplatedEmail({
              to: recipient.email,
              templateId: 'candidate_notice',
              templateData: {
                candidate_name: recipient.name || 'Aspirant',
                custom_message: b.message_body
              },
              overrideSubject: b.subject,
              overridePreheader: parsedPayload?.preheader || '',
              overrideHeading: b.title,
              overrideBody: isWeeklyDigest
                ? b.message_body
                : `Hello {{candidate_name}},\n\n${b.message_body}`,
              overrideCtaText: parsedPayload?.cta_text ?? 'Open Evalnium',
              overrideCtaUrl: parsedPayload?.cta_url ?? '/dashboard',
              richBlocks,
              logTypeOverride: isWeeklyDigest ? 'weekly_digest' : 'broadcast',
            });
            successCount++;
            await new Promise(resolve => setTimeout(resolve, 1200));
          } catch (sendErr) {
            console.error(`[SCHEDULED BROADCAST] Failed sending to ${recipient.email}:`, sendErr.message);
          }
        }

        await pool.query(
          `UPDATE email_broadcasts SET status = 'sent', recipients_count = ?, sent_at = ? WHERE id = ?`,
          [recipients.length, new Date().toISOString(), b.id]
        );
        console.log(`[SCHEDULED BROADCAST] 🏁 Sent ${successCount}/${recipients.length} emails for "${b.title}" (id=${b.id}).`);
      } catch (innerErr) {
        console.error(`[SCHEDULED BROADCAST] Error dispatching broadcast id=${b.id}:`, innerErr.message);
        await pool.query(`UPDATE email_broadcasts SET status = 'failed' WHERE id = ?`, [b.id]).catch(() => {});
      }
    }
  } catch (err) {
    // Table may not exist yet during very first startup before initDatabase finishes
  } finally {
    scheduledBroadcastWorkerRunning = false;
  }
}
setInterval(processScheduledEmailBroadcasts, 60 * 1000);

// Endpoint E: Send Test Preview Email (For Admin verification)
app.post('/api/admin/email/test', authenticateAdmin, async (req, res) => {
  const { templateId, toEmail, sampleData = {} } = req.body;

  if (!templateId || !toEmail) {
    return res.status(400).json({
      success: false,
      error: 'templateId and toEmail are required to send a test preview.'
    });
  }

  try {
    const defaultSample = {
      candidate_name: 'Priya Sharma (Preview)',
      quiz_title: 'UGC NET LIS (Code 59) — Full Mock Test 06',
      question_count: 100,
      duration_minutes: 120,
      quiz_id: 'ugc-net-lis-mock-06',
      score: 164,
      max_score: 200,
      percentage: 82.0,
      result_status: 'PASSED',
      custom_message: 'This is a test broadcast preview sent from the Evalnium Email Hub.',
      otp: '749201',
      target_exam: 'UGC NET / JRF (LIS)',
      active_mistakes: 14,
      ...sampleData
    };

    const result = await sendTemplatedEmail({
      to: toEmail,
      templateId: templateId,
      templateData: defaultSample
    });

    res.json({
      success: true,
      message: `Test preview email successfully dispatched to ${toEmail}!`,
      messageId: result.messageId
    });
  } catch (err) {
    console.error('Failed to send test email preview:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 7B. QUESTION ERROR REPORTS & ADMIN REVIEW QUEUE
// ==========================================
const DEFAULT_QUESTION_REPORT_SETTINGS = {
  enabled: true,
  maxReportsPerDay: 15,
};

async function getQuestionReportSettings() {
  const merged = { ...DEFAULT_QUESTION_REPORT_SETTINGS };
  if (pool) {
    try {
      const [rows] = await pool.query(
        "SELECT setting_value FROM system_settings WHERE setting_key = 'question_report_settings' LIMIT 1"
      );
      if (rows && rows.length > 0 && rows[0].setting_value) {
        const parsed = JSON.parse(rows[0].setting_value);
        if (parsed && typeof parsed === 'object') {
          merged.enabled = parsed.enabled !== false;
          merged.maxReportsPerDay = Math.min(100, Math.max(1, Number(parsed.maxReportsPerDay) || 15));
        }
      }
    } catch { }
  }
  return merged;
}

const VALID_REPORT_ISSUE_TYPES = new Set([
  'wrong_answer_key',
  'typo_grammar',
  'ambiguous_options',
  'wrong_explanation',
  'translation_issue',
  'other',
]);

app.post('/api/questions/report', async (req, res) => {
  try {
    const candidate = getAuthenticatedCandidate(req);
    const isAdmin = isAdminAuthenticatedRequest(req);
    if (!candidate && !isAdmin) {
      return res.status(401).json({ error: 'Please sign in to report a question issue.' });
    }

    const settings = await getQuestionReportSettings();
    if (!settings.enabled && !isAdmin) {
      return res.status(403).json({ error: 'Question reporting is temporarily disabled by Admin.' });
    }

    const reporterEmail = String(candidate?.email || 'admin@evalnium.com').toLowerCase().trim();
    const reporterName = String(candidate?.name || (isAdmin ? 'Admin' : 'Candidate')).trim().slice(0, 160);
    const quizId = String(req.body?.quizId || '').trim().slice(0, 120);
    const quizTitle = String(req.body?.quizTitle || 'Mock Assessment').trim().slice(0, 255);
    const questionId = String(req.body?.questionId || '').trim().slice(0, 120);
    const questionNumber = Math.max(0, parseInt(req.body?.questionNumber, 10) || 0);
    const questionTextPreview = String(req.body?.questionTextPreview || '').trim().slice(0, 600);
    const issueType = VALID_REPORT_ISSUE_TYPES.has(String(req.body?.issueType || ''))
      ? String(req.body.issueType)
      : 'wrong_answer_key';
    const details = String(req.body?.details || '').trim().slice(0, 1000);

    if (!quizId || !questionId) {
      return res.status(400).json({ error: 'quizId and questionId are required.' });
    }

    // Prevent duplicate reports for the same question by the same user within 24h
    const since24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [dupRows] = await pool.query(
      `SELECT id FROM question_reports
       WHERE reported_by_email = ? AND question_id = ? AND created_at >= ? LIMIT 1`,
      [reporterEmail, questionId, since24hIso]
    );
    if (dupRows.length > 0) {
      return res.status(409).json({ error: 'You already flagged this question recently. Our team is reviewing it.' });
    }

    if (!isAdmin) {
      const [[dayCountRow]] = await pool.query(
        `SELECT COUNT(*) AS cnt FROM question_reports WHERE reported_by_email = ? AND created_at >= ?`,
        [reporterEmail, since24hIso]
      );
      if (Number(dayCountRow?.cnt || 0) >= settings.maxReportsPerDay) {
        return res.status(429).json({ error: `Daily question report limit (${settings.maxReportsPerDay}/day) reached.` });
      }
    }

    const nowIso = new Date().toISOString();
    const [ins] = await pool.query(
      `INSERT INTO question_reports
       (quiz_id, quiz_title, question_id, question_number, question_text_preview, reported_by_email, reported_by_name, issue_type, details, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
      [quizId, quizTitle, questionId, questionNumber, questionTextPreview, reporterEmail, reporterName, issueType, details, nowIso]
    );

    await recordAuditLog({
      eventType: 'question_reported',
      severity: 'warning',
      actorName: reporterName,
      actorEmail: reporterEmail,
      actorRole: isAdmin ? 'admin' : 'candidate',
      actionTitle: `Question Flagged (${issueType}): ${quizTitle} Q.${questionNumber || '?'}`,
      detailsText: details || questionTextPreview.slice(0, 200),
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({
      success: true,
      reportId: ins.insertId,
      message: 'Question flagged for Admin review. Thank you for helping keep Evalnium accurate!',
    });
  } catch (err) {
    console.error('Error submitting question report:', err);
    return res.status(500).json({ error: err.message || 'Could not submit question report.' });
  }
});

app.get('/api/admin/question-reports', authenticateAdmin, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const offset = (page - 1) * limit;
    const status = String(req.query.status || 'all').trim();
    const issueType = String(req.query.issueType || 'all').trim();
    const search = String(req.query.search || '').trim();

    const conds = [];
    const params = [];
    if (status && status !== 'all') {
      conds.push('status = ?');
      params.push(status);
    }
    if (issueType && issueType !== 'all') {
      conds.push('issue_type = ?');
      params.push(issueType);
    }
    if (search) {
      conds.push('(quiz_title LIKE ? OR question_text_preview LIKE ? OR reported_by_name LIKE ? OR reported_by_email LIKE ? OR details LIKE ?)');
      const term = `%${search}%`;
      params.push(term, term, term, term, term);
    }
    const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';

    const [[statsRow], [[countRow]], [rows], settings] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_cnt,
          SUM(CASE WHEN status = 'reviewed' THEN 1 ELSE 0 END) AS reviewed_cnt,
          SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) AS resolved_cnt,
          SUM(CASE WHEN status = 'dismissed' THEN 1 ELSE 0 END) AS dismissed_cnt
        FROM question_reports
      `).then(([r]) => r),
      pool.query(`SELECT COUNT(*) AS cnt FROM question_reports ${whereSql}`, params),
      pool.query(
        `SELECT * FROM question_reports ${whereSql} ORDER BY FIELD(status, 'open', 'reviewed', 'resolved', 'dismissed'), id DESC LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      ),
      getQuestionReportSettings(),
    ]);

    const totalMatching = Number(countRow?.cnt || 0);
    return res.json({
      success: true,
      reports: rows,
      settings,
      stats: {
        total: Number(statsRow?.total || 0),
        open: Number(statsRow?.open_cnt || 0),
        reviewed: Number(statsRow?.reviewed_cnt || 0),
        resolved: Number(statsRow?.resolved_cnt || 0),
        dismissed: Number(statsRow?.dismissed_cnt || 0),
      },
      pagination: {
        page,
        limit,
        totalMatching,
        totalPages: Math.max(1, Math.ceil(totalMatching / limit)),
      },
    });
  } catch (err) {
    console.error('Error fetching question reports:', err);
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/question-reports/settings', authenticateAdmin, async (req, res) => {
  try {
    const prev = await getQuestionReportSettings();
    const next = {
      enabled: req.body.enabled !== undefined ? Boolean(req.body.enabled) : prev.enabled,
      maxReportsPerDay: Math.min(100, Math.max(1, Number(req.body.maxReportsPerDay ?? prev.maxReportsPerDay) || 15)),
    };
    const serialized = JSON.stringify(next);
    await pool.query(
      "INSERT INTO system_settings (setting_key, setting_value) VALUES ('question_report_settings', ?) ON DUPLICATE KEY UPDATE setting_value = ?",
      [serialized, serialized]
    );
    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin System',
      actionTitle: 'Question Reporting Settings Updated',
      detailsText: `Enabled: ${next.enabled ? 'ON' : 'OFF'} | Max/day/user: ${next.maxReportsPerDay}`,
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.json({ success: true, settings: next });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/question-reports/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid report id.' });
    const status = String(req.body?.status || '').trim();
    const adminNote = String(req.body?.adminNote ?? '').trim().slice(0, 1000);
    if (!['open', 'reviewed', 'resolved', 'dismissed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status value.' });
    }
    const resolvedAt = status === 'resolved' || status === 'dismissed' ? new Date().toISOString() : null;
    const resolvedBy = status === 'resolved' || status === 'dismissed' ? 'Admin' : null;
    const [result] = await pool.query(
      `UPDATE question_reports SET status = ?, admin_note = ?, resolved_by = ?, resolved_at = ? WHERE id = ?`,
      [status, adminNote || null, resolvedBy, resolvedAt, id]
    );
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Report not found.' });

    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'success',
      actorName: 'Admin System',
      actionTitle: `Question Report #${id} marked ${status}`,
      detailsText: adminNote || `Status changed to ${status}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/question-reports/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid report id.' });
    const [result] = await pool.query('DELETE FROM question_reports WHERE id = ?', [id]);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Report not found.' });

    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin System',
      actionTitle: `Question Report #${id} Deleted`,
      detailsText: 'Permanently removed from Question Reports Queue.',
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 7C. LIS FREE TOOLS HUB (/tools) CONFIG, TELEMETRY & ADMIN CONTROL
// ==========================================
const DEFAULT_LIS_TOOLS_CONFIG = {
  enabled: true,
  enableExperienceCalculator: true,
  enableChronoAtlas: true,
  enableMarcDdcFinder: true,
  enableUgcNetCutoff: true,
  noticeBanner: '',
  customMilestones: [],
};

async function getLisToolsConfig() {
  const merged = { ...DEFAULT_LIS_TOOLS_CONFIG, customMilestones: [] };
  if (pool) {
    try {
      const [rows] = await pool.query(
        "SELECT setting_value FROM system_settings WHERE setting_key = 'lis_tools_settings' LIMIT 1"
      );
      if (rows && rows.length > 0 && rows[0].setting_value) {
        const parsed = JSON.parse(rows[0].setting_value);
        if (parsed && typeof parsed === 'object') {
          merged.enabled = parsed.enabled !== false;
          merged.enableExperienceCalculator = parsed.enableExperienceCalculator !== false;
          merged.enableChronoAtlas = parsed.enableChronoAtlas !== false;
          merged.enableMarcDdcFinder = parsed.enableMarcDdcFinder !== false;
          merged.enableUgcNetCutoff = parsed.enableUgcNetCutoff !== false;
          merged.noticeBanner = String(parsed.noticeBanner || '').trim().slice(0, 300);
          merged.customMilestones = Array.isArray(parsed.customMilestones) ? parsed.customMilestones.slice(0, 200) : [];
        }
      }
    } catch { }
  }
  return merged;
}

app.get('/api/tools/config', async (_req, res) => {
  try {
    const config = await getLisToolsConfig();
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.json({ success: true, config });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/tools/event', async (req, res) => {
  try {
    const validTools = new Set(['experience-calculator', 'chrono-atlas', 'marc-ddc-finder', 'ugc-net-cutoff']);
    const toolId = String(req.body?.toolId || '').trim();
    if (!validTools.has(toolId)) return res.json({ ok: false });
    const actionType = String(req.body?.actionType || 'view').trim().slice(0, 40);
    const metaSummary = String(req.body?.metaSummary || '').trim().slice(0, 250);
    const candidate = getAuthenticatedCandidate(req);
    const userEmail = candidate?.email ? String(candidate.email).toLowerCase().trim() : null;
    await pool.query(
      `INSERT INTO lis_tool_events (tool_id, action_type, meta_summary, user_email, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [toolId, actionType, metaSummary || null, userEmail, String(req.ip || '').slice(0, 80), new Date().toISOString()]
    );
    return res.json({ ok: true });
  } catch {
    return res.json({ ok: false });
  }
});

app.get('/api/admin/tools/overview', authenticateAdmin, async (_req, res) => {
  try {
    const since7dIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const [config, [toolCounts], [recentRows]] = await Promise.all([
      getLisToolsConfig(),
      pool.query(
        `SELECT tool_id,
                COUNT(*) AS total_events,
                SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last_7d,
                SUM(CASE WHEN action_type = 'quiz_attempt' THEN 1 ELSE 0 END) AS quiz_attempts,
                SUM(CASE WHEN action_type IN ('copy', 'calculate') THEN 1 ELSE 0 END) AS utility_actions
         FROM lis_tool_events
         GROUP BY tool_id`,
        [since7dIso]
      ),
      pool.query(
        `SELECT id, tool_id, action_type, meta_summary, user_email, created_at
         FROM lis_tool_events
         ORDER BY id DESC
         LIMIT 25`
      ),
    ]);

    const byTool = {};
    let totalAll = 0;
    let total7d = 0;
    for (const row of toolCounts) {
      const t = Number(row.total_events || 0);
      const d7 = Number(row.last_7d || 0);
      totalAll += t;
      total7d += d7;
      byTool[row.tool_id] = {
        total: t,
        last7d: d7,
        quizAttempts: Number(row.quiz_attempts || 0),
        utilityActions: Number(row.utility_actions || 0),
      };
    }

    return res.json({
      success: true,
      config,
      stats: { totalAll, total7d, byTool },
      recentEvents: recentRows,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/tools/config', authenticateAdmin, async (req, res) => {
  try {
    const prev = await getLisToolsConfig();
    const rawCustom = Array.isArray(req.body?.customMilestones) ? req.body.customMilestones : prev.customMilestones;
    const sanitizedCustom = rawCustom
      .filter((m) => m && m.title && m.year)
      .slice(0, 200)
      .map((m, idx) => ({
        id: String(m.id || `custom_${Date.now()}_${idx}`).slice(0, 60),
        year: Math.max(1500, Math.min(2100, parseInt(m.year, 10) || 2025)),
        title: String(m.title).trim().slice(0, 180),
        category: ['acts', 'ranganathan', 'classification', 'cataloguing', 'associations', 'software_ict'].includes(m.category)
          ? m.category
          : 'ranganathan',
        region: m.region === 'Global' ? 'Global' : 'India',
        keyFigure: String(m.keyFigure || '').trim().slice(0, 140) || undefined,
        examNote: String(m.examNote || '').trim().slice(0, 400),
      }));

    const next = {
      enabled: req.body.enabled !== undefined ? Boolean(req.body.enabled) : prev.enabled,
      enableExperienceCalculator: req.body.enableExperienceCalculator !== undefined ? Boolean(req.body.enableExperienceCalculator) : prev.enableExperienceCalculator,
      enableChronoAtlas: req.body.enableChronoAtlas !== undefined ? Boolean(req.body.enableChronoAtlas) : prev.enableChronoAtlas,
      enableMarcDdcFinder: req.body.enableMarcDdcFinder !== undefined ? Boolean(req.body.enableMarcDdcFinder) : prev.enableMarcDdcFinder,
      enableUgcNetCutoff: req.body.enableUgcNetCutoff !== undefined ? Boolean(req.body.enableUgcNetCutoff) : prev.enableUgcNetCutoff,
      noticeBanner: String(req.body.noticeBanner ?? prev.noticeBanner ?? '').trim().slice(0, 300),
      customMilestones: sanitizedCustom,
    };

    const serialized = JSON.stringify(next);
    await pool.query(
      "INSERT INTO system_settings (setting_key, setting_value) VALUES ('lis_tools_settings', ?) ON DUPLICATE KEY UPDATE setting_value = ?",
      [serialized, serialized]
    );

    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin System',
      actionTitle: 'LIS Free Tools Hub Settings Updated',
      detailsText: `Hub: ${next.enabled ? 'ON' : 'OFF'} | ExpCalc: ${next.enableExperienceCalculator ? 'ON' : 'OFF'} | Chrono: ${next.enableChronoAtlas ? 'ON' : 'OFF'} | MARC/DDC: ${next.enableMarcDdcFinder ? 'ON' : 'OFF'} | Custom Milestones: ${next.customMilestones.length}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true, config: next });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 7D. COMMUNITY JOB / EVENT SUBMISSIONS (MODERATED) & RSS 2.0 FEEDS
// ==========================================
const DEFAULT_JOB_SUBMISSION_SETTINGS = {
  enabled: true,
  requireSignIn: false,
  maxPerDay: 5,
};

async function getJobSubmissionSettings() {
  const merged = { ...DEFAULT_JOB_SUBMISSION_SETTINGS };
  if (pool) {
    try {
      const [rows] = await pool.query(
        "SELECT setting_value FROM system_settings WHERE setting_key = 'lis_job_submission_settings' LIMIT 1"
      );
      if (rows && rows.length > 0 && rows[0].setting_value) {
        const parsed = JSON.parse(rows[0].setting_value);
        if (parsed && typeof parsed === 'object') {
          merged.enabled = parsed.enabled !== false;
          merged.requireSignIn = Boolean(parsed.requireSignIn);
          merged.maxPerDay = Math.min(50, Math.max(1, Number(parsed.maxPerDay) || 5));
        }
      }
    } catch { }
  }
  return merged;
}

function sanitizeOptionalHttpUrl(raw) {
  const s = String(raw || '').trim().slice(0, 500);
  if (!s) return '';
  if (s.startsWith('https://') || s.startsWith('http://')) return s;
  return '';
}

app.get('/api/jobs/submission-config', async (_req, res) => {
  try {
    const settings = await getJobSubmissionSettings();
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.json({ success: true, enabled: settings.enabled, requireSignIn: settings.requireSignIn });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/jobs/submissions', async (req, res) => {
  try {
    // Honeypot anti-bot field (hidden input should always be empty)
    if (req.body?.website_hp && String(req.body.website_hp).trim().length > 0) {
      return res.json({ success: true, message: 'Thank you! Your submission has been received for review.' });
    }

    const settings = await getJobSubmissionSettings();
    const isAdmin = isAdminAuthenticatedRequest(req);
    if (!settings.enabled && !isAdmin) {
      return res.status(403).json({ error: 'Community job submissions are currently paused by Admin.' });
    }

    const candidate = getAuthenticatedCandidate(req);
    if (settings.requireSignIn && !candidate && !isAdmin) {
      return res.status(401).json({ error: 'Please sign in to submit a vacancy or LIS event.' });
    }

    const submitterName = String(req.body?.submitterName || candidate?.name || '').trim().slice(0, 160);
    const submitterEmail = String(req.body?.submitterEmail || candidate?.email || '').trim().toLowerCase().slice(0, 255);
    const category = String(req.body?.category || 'govt_permanent').trim().slice(0, 60);
    const title = String(req.body?.title || '').trim().slice(0, 255);
    const organization = String(req.body?.organization || '').trim().slice(0, 255);
    const location = String(req.body?.location || '').trim().slice(0, 160);
    const state = String(req.body?.state || '').trim().slice(0, 100);
    const qualification = String(req.body?.qualification || '').trim().slice(0, 255);
    const vacanciesCount = String(req.body?.vacanciesCount || '').trim().slice(0, 80);
    const lastDate = String(req.body?.lastDate || '').trim().slice(0, 40);
    const officialUrl = sanitizeOptionalHttpUrl(req.body?.officialUrl);
    const pdfUrl = sanitizeOptionalHttpUrl(req.body?.pdfUrl);
    const notes = String(req.body?.notes || '').trim().slice(0, 1500);

    if (!submitterName || submitterName.length < 2) {
      return res.status(400).json({ error: 'Please enter your name.' });
    }
    if (!submitterEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submitterEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!title || title.length < 4) {
      return res.status(400).json({ error: 'Please enter the Post / Event / Admit Card title.' });
    }
    if (!organization || organization.length < 2) {
      return res.status(400).json({ error: 'Please enter the Organization / Institute name.' });
    }
    if (!officialUrl && !pdfUrl) {
      return res.status(400).json({ error: 'Please provide an official website URL or Notification PDF link (https://...) so Admin can verify it.' });
    }

    const clientIp = String(req.ip || '').slice(0, 80);
    if (!isAdmin) {
      const since24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const [[dayRow]] = await pool.query(
        `SELECT COUNT(*) AS cnt FROM lis_job_submissions
         WHERE (submitter_email = ? OR (ip_address = ? AND ip_address != '')) AND created_at >= ?`,
        [submitterEmail, clientIp, since24hIso]
      );
      if (Number(dayRow?.cnt || 0) >= settings.maxPerDay) {
        return res.status(429).json({ error: `Daily submission limit (${settings.maxPerDay}/day) reached. Thank you for contributing!` });
      }
    }

    const nowIso = new Date().toISOString();
    const [ins] = await pool.query(
      `INSERT INTO lis_job_submissions
       (submitter_name, submitter_email, category, title, organization, location, state, qualification, vacancies_count, last_date, official_url, pdf_url, notes, status, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      [submitterName, submitterEmail, category, title, organization, location, state, qualification, vacanciesCount, lastDate, officialUrl, pdfUrl, notes || null, clientIp, nowIso]
    );

    await recordAuditLog({
      eventType: 'community_job_submitted',
      severity: 'info',
      actorName: submitterName,
      actorEmail: submitterEmail,
      actorRole: candidate ? 'candidate' : 'visitor',
      actionTitle: `Community Vacancy Submitted: ${title} (${organization})`,
      detailsText: `Category: ${category} | Official URL: ${officialUrl || pdfUrl}`,
      ipAddress: clientIp || '127.0.0.1',
    });

    return res.json({
      success: true,
      submissionId: ins.insertId,
      message: 'Submitted! Our Admin team will verify the official source and publish it shortly.',
    });
  } catch (err) {
    console.error('Error submitting community job:', err);
    return res.status(500).json({ error: err.message || 'Could not submit listing.' });
  }
});

app.get('/api/admin/jobs/submissions', authenticateAdmin, async (req, res) => {
  try {
    const status = String(req.query.status || 'all').trim();
    const cond = status && status !== 'all' ? 'WHERE status = ?' : '';
    const params = status && status !== 'all' ? [status] : [];

    const [[countsRow], [rows], settings] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_cnt,
          SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved_cnt,
          SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected_cnt
        FROM lis_job_submissions
      `).then(([r]) => r),
      pool.query(
        `SELECT * FROM lis_job_submissions ${cond} ORDER BY FIELD(status, 'pending', 'approved', 'rejected'), id DESC LIMIT 100`,
        params
      ),
      getJobSubmissionSettings(),
    ]);

    return res.json({
      success: true,
      submissions: rows,
      settings,
      counts: {
        total: Number(countsRow?.total || 0),
        pending: Number(countsRow?.pending_cnt || 0),
        approved: Number(countsRow?.approved_cnt || 0),
        rejected: Number(countsRow?.rejected_cnt || 0),
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/jobs/submission-settings', authenticateAdmin, async (req, res) => {
  try {
    const prev = await getJobSubmissionSettings();
    const next = {
      enabled: req.body.enabled !== undefined ? Boolean(req.body.enabled) : prev.enabled,
      requireSignIn: req.body.requireSignIn !== undefined ? Boolean(req.body.requireSignIn) : prev.requireSignIn,
      maxPerDay: Math.min(50, Math.max(1, Number(req.body.maxPerDay ?? prev.maxPerDay) || 5)),
    };
    const serialized = JSON.stringify(next);
    await pool.query(
      "INSERT INTO system_settings (setting_key, setting_value) VALUES ('lis_job_submission_settings', ?) ON DUPLICATE KEY UPDATE setting_value = ?",
      [serialized, serialized]
    );
    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin System',
      actionTitle: 'Community Job Submission Settings Updated',
      detailsText: `Enabled: ${next.enabled ? 'ON' : 'OFF'} | Require Sign-In: ${next.requireSignIn ? 'YES' : 'NO'} | Max/day: ${next.maxPerDay}`,
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.json({ success: true, settings: next });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/jobs/submissions/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid submission id.' });
    const status = String(req.body?.status || '').trim();
    if (!['pending', 'approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    const adminNote = String(req.body?.adminNote ?? '').trim().slice(0, 1000);
    const publishedJobId = req.body?.publishedJobId ? String(req.body.publishedJobId).trim().slice(0, 120) : null;
    const reviewedAt = status === 'pending' ? null : new Date().toISOString();

    const [result] = await pool.query(
      `UPDATE lis_job_submissions
       SET status = ?, admin_note = COALESCE(?, admin_note), published_job_id = COALESCE(?, published_job_id), reviewed_at = ?
       WHERE id = ?`,
      [status, adminNote || null, publishedJobId, reviewedAt, id]
    );
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Submission not found.' });

    await recordAuditLog({
      eventType: 'admin_action',
      severity: status === 'approved' ? 'success' : 'info',
      actorName: 'Admin System',
      actionTitle: `Community Job Submission #${id} marked ${status}`,
      detailsText: publishedJobId ? `Published as Job ID: ${publishedJobId}` : (adminNote || `Status: ${status}`),
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/jobs/submissions/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid submission id.' });
    const [result] = await pool.query('DELETE FROM lis_job_submissions WHERE id = ?', [id]);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Submission not found.' });
    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin System',
      actionTitle: `Community Job Submission #${id} Deleted`,
      detailsText: 'Removed from community moderation queue.',
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Helper: Escape XML special characters for RFC-compliant RSS 2.0 feeds
function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toRssDate(dateStr) {
  const dt = dateStr ? new Date(dateStr) : new Date();
  return Number.isNaN(dt.getTime()) ? new Date().toUTCString() : dt.toUTCString();
}

// Public RSS 2.0 Feed: Latest LIS Jobs, Traineeships, Admit Cards & Conferences
app.get('/jobs/rss.xml', async (_req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, slug, category, title, organization, location, state, qualification, pay_scale, last_date, summary, created_at, updated_at
       FROM lis_jobs
       WHERE is_published = 1
       ORDER BY created_at DESC
       LIMIT 40`
    );

    const lastBuildDate = rows[0] ? toRssDate(rows[0].updated_at || rows[0].created_at) : new Date().toUTCString();
    const itemsXml = rows.map((j) => {
      const link = `https://evalnium.com/jobs/${encodeURIComponent(j.slug || j.id)}`;
      const bits = [
        j.organization,
        j.location || j.state || 'India',
        j.qualification ? `Qualification: ${j.qualification}` : '',
        j.pay_scale ? `Pay: ${j.pay_scale}` : '',
        j.last_date ? `Last Date: ${j.last_date}` : '',
      ].filter(Boolean);
      const desc = `${bits.join(' | ')}${j.summary ? ` — ${String(j.summary).slice(0, 320)}` : ''}`;
      return `    <item>
      <title>${escapeXml(`${j.title} — ${j.organization}`)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <category>${escapeXml(j.category || 'LIS Job')}</category>
      <pubDate>${escapeXml(toRssDate(j.created_at))}</pubDate>
      <description>${escapeXml(desc)}</description>
    </item>`;
    }).join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Evalnium LIS Jobs, Traineeships, Admit Cards &amp; Conferences</title>
    <link>https://evalnium.com/jobs</link>
    <atom:link href="https://evalnium.com/jobs/rss.xml" rel="self" type="application/rss+xml" />
    <description>Verified Library &amp; Information Science (LIS) vacancies, IIT/NIT traineeships, KVS/NVS/DSSSB notifications, admit cards, results &amp; conferences across India.</description>
    <language>en-in</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
${itemsXml}
  </channel>
</rss>`;

    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.send(xml);
  } catch (err) {
    console.error('Error generating /jobs/rss.xml:', err);
    return res.status(500).send('Could not generate jobs RSS feed.');
  }
});

// Public RSS 2.0 Feed: Latest Free LIS CBT Mock Tests & PYQs
app.get('/exams/rss.xml', async (_req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT z.id, z.slug, z.title, z.topic, z.category, z.time_limit_minutes, z.description, z.created_at, z.updated_at,
              (SELECT COUNT(*) FROM questions q WHERE q.quiz_id = z.id) AS q_count
       FROM quizzes z
       WHERE z.is_published = 1
       ORDER BY z.created_at DESC
       LIMIT 40`
    );

    const lastBuildDate = rows[0] ? toRssDate(rows[0].updated_at || rows[0].created_at) : new Date().toUTCString();
    const itemsXml = rows.map((q) => {
      const link = `https://evalnium.com/exam/${encodeURIComponent(q.slug || q.id)}`;
      const meta = `${Number(q.q_count || 0)} MCQs · ${Number(q.time_limit_minutes || 0) > 0 ? `${q.time_limit_minutes} mins` : 'Untimed'} · ${q.topic || 'Library & Information Science'}`;
      const desc = `${meta}${q.description ? ` — ${String(q.description).slice(0, 300)}` : ' — Free NTA-style bilingual CBT mock test with instant scorecard & Mistake Notebook on Evalnium.'}`;
      return `    <item>
      <title>${escapeXml(q.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <category>${escapeXml(q.category || q.topic || 'LIS Mock Test')}</category>
      <pubDate>${escapeXml(toRssDate(q.created_at))}</pubDate>
      <description>${escapeXml(desc)}</description>
    </item>`;
    }).join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Evalnium Free LIS CBT Mock Tests &amp; UGC NET PYQs</title>
    <link>https://evalnium.com/exams</link>
    <atom:link href="https://evalnium.com/exams/rss.xml" rel="self" type="application/rss+xml" />
    <description>Latest free NTA-style bilingual Library &amp; Information Science CBT mock tests for UGC NET Paper 2 (Code 59), KVS/NVS/DSSSB Librarian &amp; State SET.</description>
    <language>en-in</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
${itemsXml}
  </channel>
</rss>`;

    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.send(xml);
  } catch (err) {
    console.error('Error generating /exams/rss.xml:', err);
    return res.status(500).send('Could not generate exams RSS feed.');
  }
});

// ==========================================
// 7. ADMIN EMAIL TELEMETRY & AUDIT LOGS API
// ==========================================

// Endpoint F: Fetch Paginated Email Telemetry Audit Logs with Filters & KPI Stats
app.get('/api/admin/email/logs', authenticateAdmin, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;
    const { status, type, search, startDate, endDate, exportAll } = req.query;

    const conditions = [];
    const params = [];

    if (status && status !== 'all') {
      conditions.push('status = ?');
      params.push(status);
    }

    if (type && type !== 'all') {
      conditions.push('email_type = ?');
      params.push(type);
    }

    if (search && search.trim()) {
      conditions.push('(recipient_email LIKE ? OR recipient_name LIKE ? OR subject LIKE ?)');
      const searchTerm = `%${search.trim()}%`;
      params.push(searchTerm, searchTerm, searchTerm);
    }

    if (startDate) {
      conditions.push('sent_at >= ?');
      params.push(startDate);
    }

    if (endDate) {
      conditions.push('sent_at <= ?');
      params.push(`${endDate} 23:59:59`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // 1. Fetch Global KPI Statistics for Telemetry Banner
    const [statsRows] = await pool.query(`
      SELECT 
        COUNT(*) AS total_dispatched,
        SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS total_sent,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS total_failed
      FROM email_logs;
    `);

    const totalDispatched = parseInt(statsRows[0].total_dispatched) || 0;
    const totalSent = parseInt(statsRows[0].total_sent) || 0;
    const totalFailed = parseInt(statsRows[0].total_failed) || 0;
    const deliveryRate = totalDispatched > 0 ? ((totalSent / totalDispatched) * 100).toFixed(1) : '100.0';

    // 2. Count total rows matching the current filter
    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total_matching FROM email_logs ${whereClause}`,
      params
    );
    const totalMatching = parseInt(countRows[0].total_matching) || 0;

    // 3. Fetch Paginated Records or Full Export Records
    let querySql = '';
    let queryParams = [...params];

    if (exportAll === 'true') {
      querySql = `SELECT * FROM email_logs ${whereClause} ORDER BY id DESC LIMIT 5000`;
    } else {
      querySql = `SELECT * FROM email_logs ${whereClause} ORDER BY id DESC LIMIT ? OFFSET ?`;
      queryParams.push(limit, offset);
    }

    const [logs] = await pool.query(querySql, queryParams);

    // 4. Return unified JSON response
    res.json({
      success: true,
      stats: {
        totalDispatched,
        totalSent,
        totalFailed,
        deliveryRate
      },
      pagination: {
        page,
        limit,
        totalMatching,
        totalPages: Math.ceil(totalMatching / limit) || 1
      },
      logs
    });
  } catch (err) {
    console.error('Error fetching email telemetry logs:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});


// ==========================================
// LIS BOOKS, SYLLABUS & STUDY RESOURCES API (100% Admin Controlled)
// ==========================================
let seoResourcesCache = { fetchedAt: 0, rows: [] };
let seoJobsCache = { fetchedAt: 0, rows: [] };

function mapLisResourceRow(row) {
  let topics = [];
  try {
    const parsed = row.topics_json ? JSON.parse(row.topics_json) : [];
    if (Array.isArray(parsed)) topics = parsed;
  } catch { }
  let linkedQuizIds = [];
  try {
    const parsedIds = row.linked_quiz_ids_json ? JSON.parse(row.linked_quiz_ids_json) : [];
    if (Array.isArray(parsedIds)) {
      linkedQuizIds = parsedIds.map(v => String(v).trim()).filter(Boolean);
    }
  } catch { }
  if (linkedQuizIds.length === 0 && row.linked_quiz_id) {
    linkedQuizIds = [String(row.linked_quiz_id).trim()];
  }
  return {
    id: row.id,
    resourceType: row.resource_type || 'book',
    title: row.title,
    subtitle: row.subtitle || '',
    examTag: row.exam_tag || 'UGC NET LIS',
    description: row.description || '',
    topics,
    externalUrl: row.external_url || '',
    imageUrl: row.image_url || '',
    linkedQuizId: linkedQuizIds[0] || '',
    linkedQuizIds,
    isFeatured: Boolean(row.is_featured),
    isPublished: Boolean(row.is_published),
    sortOrder: Number(row.sort_order ?? 100),
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null
  };
}

app.get('/api/resource-types', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM lis_resource_types ORDER BY sort_order ASC, label ASC');
    res.json(rows.map(r => ({
      slug: r.slug,
      label: r.label,
      layout: r.layout || 'full_cards',
      sortOrder: Number(r.sort_order ?? 100),
      isSystem: Boolean(r.is_system)
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/resource-types', authenticateAdmin, async (req, res) => {
  try {
    const label = String(req.body?.label || '').trim().slice(0, 80);
    if (!label) return res.status(400).json({ error: 'Resource type name is required.' });
    const rawSlug = String(req.body?.slug || label)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 50);
    if (!rawSlug) return res.status(400).json({ error: 'Valid resource type name required.' });

    const allowedLayouts = new Set([
      'split_explorer',
      'catalogue_grid',
      'full_cards',
      'accordion',
      'compact_list',
      'media_grid',
      'timeline',
      'revision_grid'
    ]);
    const layout = allowedLayouts.has(String(req.body?.layout || '')) ? String(req.body.layout) : 'full_cards';
    const sortOrder = Number.isFinite(Number(req.body?.sortOrder)) ? Number(req.body.sortOrder) : 100;
    const nowIso = new Date().toISOString();

    const [[existing]] = await pool.query('SELECT slug, is_system FROM lis_resource_types WHERE slug = ? LIMIT 1', [rawSlug]);
    if (existing) {
      await pool.query(
        'UPDATE lis_resource_types SET label = ?, layout = ?, sort_order = ? WHERE slug = ?',
        [label, layout, sortOrder, rawSlug]
      );
    } else {
      await pool.query(
        'INSERT INTO lis_resource_types (slug, label, layout, sort_order, is_system, created_at) VALUES (?, ?, ?, ?, 0, ?)',
        [rawSlug, label, layout, sortOrder, nowIso]
      );
    }

    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `${existing ? '✏️ Resource Type Updated' : '➕ Resource Type Added'}: "${label}"`,
      detailsText: `Slug: ${rawSlug} | Layout: ${layout} | Order: ${sortOrder} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    res.json({ success: true, type: { slug: rawSlug, label, layout, sortOrder, isSystem: Boolean(existing?.is_system) } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/resource-types/:slug', authenticateAdmin, async (req, res) => {
  try {
    const slug = String(req.params.slug || '').trim().slice(0, 60);
    const [[existing]] = await pool.query('SELECT slug, label, is_system FROM lis_resource_types WHERE slug = ? LIMIT 1', [slug]);
    if (!existing) return res.status(404).json({ error: 'Resource type not found.' });
    if (existing.is_system) return res.status(400).json({ error: 'Built-in system types cannot be deleted.' });

    const [[{ cnt }]] = await pool.query('SELECT COUNT(*) AS cnt FROM lis_resources WHERE resource_type = ?', [slug]);
    if (Number(cnt) > 0) {
      return res.status(400).json({ error: `Cannot delete "${existing.label}" while ${cnt} resource(s) use it. Delete or move those resources first.` });
    }

    await pool.query('DELETE FROM lis_resource_types WHERE slug = ?', [slug]);
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `🗑️ Resource Type Deleted: "${existing.label}"`,
      detailsText: `Custom resource type "${slug}" removed. Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/resources', async (req, res) => {
  try {
    const isAdmin = isAdminAuthenticatedRequest(req);
    const sql = isAdmin
      ? 'SELECT * FROM lis_resources ORDER BY is_featured DESC, sort_order ASC, updated_at DESC'
      : 'SELECT * FROM lis_resources WHERE is_published = 1 ORDER BY is_featured DESC, sort_order ASC, updated_at DESC';
    const [rows] = await pool.query(sql);
    res.json(rows.map(mapLisResourceRow));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/resources', authenticateAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const title = String(body.title || '').trim().slice(0, 255);
    if (!title) {
      return res.status(400).json({ error: 'Resource title is required.' });
    }
    const rawType = String(body.resourceType || 'book')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 50) || 'book';
    const [[validTypeRow]] = await pool.query('SELECT slug FROM lis_resource_types WHERE slug = ? LIMIT 1', [rawType]);
    const resourceType = validTypeRow ? validTypeRow.slug : rawType;

    const subtitle = body.subtitle ? String(body.subtitle).trim().slice(0, 255) : null;
    const examTag = body.examTag ? String(body.examTag).trim().slice(0, 120) : 'UGC NET LIS';
    const description = body.description ? String(body.description).trim().slice(0, 4000) : '';
    const topics = Array.isArray(body.topics)
      ? body.topics.map(t => String(t).trim()).filter(Boolean).slice(0, 30)
      : [];

    let externalUrl = null;
    if (body.externalUrl && typeof body.externalUrl === 'string') {
      const trimmedUrl = body.externalUrl.trim();
      if (/^https?:\/\//i.test(trimmedUrl)) {
        externalUrl = trimmedUrl.slice(0, 500);
      }
    }

    let imageUrl = null;
    if (body.imageUrl && typeof body.imageUrl === 'string') {
      const trimmedImg = body.imageUrl.trim();
      if (trimmedImg.startsWith('data:image/') || /^https?:\/\//i.test(trimmedImg)) {
        if (trimmedImg.length > 1500000) {
          return res.status(400).json({ error: 'Image size is too large (max ~1MB after compression).' });
        }
        imageUrl = trimmedImg;
      }
    }

    const linkedQuizIds = Array.isArray(body.linkedQuizIds)
      ? Array.from(new Set(body.linkedQuizIds.map(v => String(v).trim()).filter(Boolean))).slice(0, 30)
      : (body.linkedQuizId ? [String(body.linkedQuizId).trim().slice(0, 100)] : []);
    const linkedQuizId = linkedQuizIds[0] || null;
    const isFeatured = body.isFeatured ? 1 : 0;
    const isPublished = body.isPublished === false ? 0 : 1;
    const sortOrder = Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 100;
    const nowIso = new Date().toISOString();
    const id = (body.id && String(body.id).trim())
      ? String(body.id).trim().slice(0, 100)
      : `res_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    const [[existing]] = await pool.query('SELECT id, title FROM lis_resources WHERE id = ? LIMIT 1', [id]);

    if (existing) {
      await pool.query(
        `UPDATE lis_resources SET
          resource_type = ?, title = ?, subtitle = ?, exam_tag = ?, description = ?,
          topics_json = ?, external_url = ?, image_url = ?, linked_quiz_id = ?, linked_quiz_ids_json = ?,
          is_featured = ?, is_published = ?, sort_order = ?, updated_at = ?
         WHERE id = ?`,
        [
          resourceType, title, subtitle, examTag, description,
          JSON.stringify(topics), externalUrl, imageUrl, linkedQuizId, JSON.stringify(linkedQuizIds),
          isFeatured, isPublished, sortOrder, nowIso, id
        ]
      );
    } else {
      await pool.query(
        `INSERT INTO lis_resources (
          id, resource_type, title, subtitle, exam_tag, description, topics_json,
          external_url, image_url, linked_quiz_id, linked_quiz_ids_json, is_featured, is_published, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, resourceType, title, subtitle, examTag, description, JSON.stringify(topics),
          externalUrl, imageUrl, linkedQuizId, JSON.stringify(linkedQuizIds), isFeatured, isPublished, sortOrder, nowIso, nowIso
        ]
      );
    }

    seoResourcesCache = { fetchedAt: 0, rows: [] };

    const [[typeRow]] = await pool.query('SELECT label FROM lis_resource_types WHERE slug = ? LIMIT 1', [resourceType]);
    const typeLabel = typeRow?.label || resourceType.toUpperCase();

    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `${existing ? '✏️ Resource Updated' : '📚 Resource Added'} (${typeLabel}): "${title}"`,
      detailsText: `Type: ${typeLabel} (${resourceType}) | Subtitle: ${subtitle || 'N/A'} | Exam Tag: ${examTag} | Published: ${isPublished ? 'Yes' : 'Draft'} | Featured: ${isFeatured ? 'Yes' : 'No'} | Cover Image: ${imageUrl ? 'Attached' : 'None'} | Linked Quizzes: ${linkedQuizIds.length} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });

    const [[savedRow]] = await pool.query('SELECT * FROM lis_resources WHERE id = ? LIMIT 1', [id]);
    res.json({ success: true, resource: mapLisResourceRow(savedRow) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/resources/:id/publish', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id).slice(0, 100);
    const isPublished = req.body?.isPublished ? 1 : 0;
    const [[existing]] = await pool.query(
      `SELECT r.title, r.resource_type, r.exam_tag, rt.label AS type_label
       FROM lis_resources r
       LEFT JOIN lis_resource_types rt ON rt.slug = r.resource_type
       WHERE r.id = ? LIMIT 1`,
      [id]
    );
    if (!existing) return res.status(404).json({ error: 'Resource not found.' });
    const typeLabel = existing.type_label || (existing.resource_type || 'RESOURCE').toUpperCase();

    await pool.query(
      'UPDATE lis_resources SET is_published = ?, updated_at = ? WHERE id = ?',
      [isPublished, new Date().toISOString(), id]
    );
    seoResourcesCache = { fetchedAt: 0, rows: [] };

    recordAuditLog({
      eventType: 'admin_action',
      severity: isPublished ? 'success' : 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `${isPublished ? '📢 Resource Published' : '📝 Resource Unpublished'} (${typeLabel}): "${existing.title}"`,
      detailsText: `Resource ID: ${id} | Type: ${typeLabel} (${existing.resource_type}) | Exam Tag: ${existing.exam_tag || 'N/A'} | Status: ${isPublished ? 'LIVE' : 'DRAFT'} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1'
    });
    res.json({ success: true, id, isPublished: Boolean(isPublished) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/resources/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id).slice(0, 100);
    const [[existing]] = await pool.query(
      `SELECT r.*, rt.label AS type_label
       FROM lis_resources r
       LEFT JOIN lis_resource_types rt ON rt.slug = r.resource_type
       WHERE r.id = ? LIMIT 1`,
      [id]
    );
    await pool.query('DELETE FROM lis_resources WHERE id = ?', [id]);
    seoResourcesCache = { fetchedAt: 0, rows: [] };

    const typeLabel = existing?.type_label || (existing?.resource_type || 'Resource').toUpperCase();
    const descPreview = existing?.description
      ? String(existing.description).replace(/\s+/g, ' ').trim().slice(0, 140)
      : '';

    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `🗑️ Resource Deleted (${typeLabel}): "${existing?.title || id}"`,
      detailsText: `Type: ${typeLabel} (${existing?.resource_type || 'unknown'}) | Subtitle: ${existing?.subtitle || 'N/A'} | Exam Tag: ${existing?.exam_tag || 'N/A'}${descPreview ? ` | Summary: "${descPreview}"` : ''} | Resource ID: ${id} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: existing ? {
        id: existing.id,
        resourceType: existing.resource_type,
        typeLabel,
        title: existing.title,
        subtitle: existing.subtitle,
        examTag: existing.exam_tag,
        externalUrl: existing.external_url
      } : { id }
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// LIS JOBS, INTERNSHIPS, NOTIFICATIONS & CONFERENCES API (/api/jobs)
// =========================================================================
function normalizeJobCategorySlug(raw) {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return clean || 'govt_permanent';
}

function safeParseJsonArray(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Public: List all job categories
app.get('/api/job-categories', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM lis_job_categories ORDER BY sort_order ASC, label ASC');
    res.json({
      categories: rows.map((r) => ({
        slug: r.slug,
        label: r.label,
        shortLabel: r.short_label || r.label,
        color: r.color || 'indigo',
        schemaType: r.schema_type || 'JobPosting',
        sortOrder: Number(r.sort_order || 100),
        isSystem: Boolean(r.is_system),
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Create custom job category
app.post('/api/admin/job-categories', authenticateAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const label = String(b.label || '').trim().slice(0, 100);
    if (!label) return res.status(400).json({ error: 'Category label is required' });
    const slug = normalizeJobCategorySlug(b.slug || label);
    const shortLabel = String(b.shortLabel || label).trim().slice(0, 60);
    const color = String(b.color || 'indigo').trim().slice(0, 24);
    const schemaType = ['JobPosting', 'Event', 'Notification'].includes(String(b.schemaType)) ? String(b.schemaType) : 'JobPosting';
    const sortOrder = Number.isFinite(Number(b.sortOrder)) ? Number(b.sortOrder) : 100;

    const [exists] = await pool.query('SELECT slug FROM lis_job_categories WHERE slug = ? LIMIT 1', [slug]);
    if (exists.length > 0) return res.status(409).json({ error: `Category "${slug}" already exists.` });

    await pool.query(
      `INSERT INTO lis_job_categories (slug, label, short_label, color, schema_type, sort_order, is_system, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [slug, label, shortLabel, color, schemaType, sortOrder, new Date().toISOString()]
    );
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `Job Category Added: "${label}" (${slug})`,
      detailsText: `Schema: ${schemaType} | Color: ${color} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: { slug, label, shortLabel, color, schemaType }
    });
    res.json({ success: true, category: { slug, label, shortLabel, color, schemaType, sortOrder, isSystem: false } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Update job category
app.put('/api/admin/job-categories/:slug', authenticateAdmin, async (req, res) => {
  try {
    const slug = normalizeJobCategorySlug(req.params.slug);
    const b = req.body || {};
    const label = String(b.label || '').trim().slice(0, 100);
    if (!label) return res.status(400).json({ error: 'Category label is required' });
    const shortLabel = String(b.shortLabel || label).trim().slice(0, 60);
    const color = String(b.color || 'indigo').trim().slice(0, 24);
    const schemaType = ['JobPosting', 'Event', 'Notification'].includes(String(b.schemaType)) ? String(b.schemaType) : 'JobPosting';
    const sortOrder = Number.isFinite(Number(b.sortOrder)) ? Number(b.sortOrder) : 100;

    await pool.query(
      'UPDATE lis_job_categories SET label = ?, short_label = ?, color = ?, schema_type = ?, sort_order = ? WHERE slug = ?',
      [label, shortLabel, color, schemaType, sortOrder, slug]
    );
    publicBannersCache.clear();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Delete custom job category
app.delete('/api/admin/job-categories/:slug', authenticateAdmin, async (req, res) => {
  try {
    const slug = normalizeJobCategorySlug(req.params.slug);
    const [[existing]] = await pool.query('SELECT * FROM lis_job_categories WHERE slug = ? LIMIT 1', [slug]);
    if (!existing) return res.status(404).json({ error: 'Category not found' });
    const [[usage]] = await pool.query('SELECT COUNT(*) AS cnt FROM lis_jobs WHERE category = ?', [slug]);
    if (Number(usage?.cnt || 0) > 0) {
      return res.status(400).json({ error: `Cannot delete "${existing.label}" because ${usage.cnt} listing(s) still use it. Move or delete them first.` });
    }
    await pool.query('DELETE FROM lis_job_categories WHERE slug = ?', [slug]);
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `Job Category Deleted: "${existing.label}" (${slug})`,
      detailsText: `Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: { slug, label: existing.label }
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function normalizeJobDate(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  const dt = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  if (dt) return `${dt[1]}T${dt[2]}`;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : s.slice(0, 40);
}

function slugifyJobTitle(title, org) {
  const base = `${org || ''} ${title || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 170);
  return base || `lis-job-${Date.now()}`;
}

function getTodayISTDateStr() {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

function mapJobRow(row) {
  const todayStr = getTodayISTDateStr();
  const effectiveDeadline = row.last_date || row.event_date || null;
  let isExpired = false;
  if (effectiveDeadline) {
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(effectiveDeadline)) {
      const deadlineMs = parseISTDateMs(effectiveDeadline.replace(' ', 'T'));
      isExpired = !isNaN(deadlineMs) && Date.now() > deadlineMs;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(effectiveDeadline)) {
      isExpired = effectiveDeadline < todayStr;
    }
  }
  return {
    id: row.id,
    slug: row.slug,
    category: row.category || 'govt_permanent',
    title: row.title,
    organization: row.organization,
    organizationType: row.organization_type || 'University',
    location: row.location || '',
    state: row.state || 'All India',
    country: row.country || 'India',
    advtNumber: row.advt_number || '',
    vacanciesCount: row.vacancies_count || '',
    postsBreakdown: safeParseJsonArray(row.posts_breakdown_json),
    qualification: row.qualification || '',
    payScale: row.pay_scale || '',
    applicationFee: row.application_fee || '',
    feeBreakdown: safeParseJsonArray(row.fee_breakdown_json),
    ageLimit: row.age_limit || '',
    applicationMode: row.application_mode || 'Online',
    postedDate: row.posted_date || null,
    lastDate: row.last_date || null,
    hardCopyLastDate: row.hard_copy_last_date || null,
    eventDate: row.event_date || null,
    summary: row.summary || '',
    eligibilityDetails: row.eligibility_details || '',
    howToApply: row.how_to_apply || '',
    selectionProcess: row.selection_process || '',
    appointmentPeriod: row.appointment_period || '',
    requiredDocuments: row.required_documents || '',
    applyUrl: row.apply_url || '',
    officialPdfUrl: row.official_pdf_url || '',
    officialWebsiteUrl: row.official_website_url || '',
    applicationFormUrl: row.application_form_url || '',
    linkedQuizId: row.linked_quiz_id || '',
    isFeatured: Boolean(row.is_featured),
    isPublished: Boolean(row.is_published),
    viewsCount: Number(row.views_count || 0),
    clicksCount: row.clicks_count !== undefined ? Number(row.clicks_count || 0) : undefined,
    savedCount: row.saved_count !== undefined ? Number(row.saved_count || 0) : undefined,
    isExpired,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Serve uploaded job forms / notification PDFs from persistent /uploads/jobs directory (survives Vite rebuilds)
const JOB_UPLOADS_DIR = path.join(process.cwd(), 'uploads', 'jobs');
const ALLOWED_JOB_UPLOAD_MIMES = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

app.get('/api/jobs/files/:filename', (req, res) => {
  const safeName = path.basename(String(req.params.filename || ''));
  if (!safeName || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
    return res.status(400).end();
  }
  const fullPath = path.join(JOB_UPLOADS_DIR, safeName);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).end();
  }
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  return res.sendFile(fullPath);
});

app.post('/api/admin/jobs/upload-file', authenticateAdmin, async (req, res) => {
  try {
    const { fileName, dataUrl } = req.body || {};
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
      return res.status(400).json({ error: 'Valid file payload required.' });
    }
    const match = /^data:([^;]+);base64,(.+)$/i.exec(dataUrl.trim());
    if (!match) {
      return res.status(400).json({ error: 'Invalid base64 data URL.' });
    }
    const mime = match[1].toLowerCase().trim();
    const ext = ALLOWED_JOB_UPLOAD_MIMES[mime];
    if (!ext) {
      return res.status(400).json({ error: 'Allowed formats: PDF, DOC, DOCX, PNG, JPG, WebP.' });
    }
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > 10 * 1024 * 1024) {
      return res.status(413).json({ error: 'File size exceeds 10 MB limit.' });
    }
    fs.mkdirSync(JOB_UPLOADS_DIR, { recursive: true });
    const cleanBase = String(fileName || 'form')
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'document';
    const finalName = `${cleanBase}-${Date.now().toString(36)}.${ext}`;
    fs.writeFileSync(path.join(JOB_UPLOADS_DIR, finalName), buffer);
    return res.json({ success: true, url: `/api/jobs/files/${finalName}`, fileName: finalName, size: buffer.length });
  } catch (err) {
    console.error('[POST /api/admin/jobs/upload-file] error:', err.message);
    return res.status(500).json({ error: 'Failed to upload document.' });
  }
});

// Public: List published jobs, internships, notifications & conferences
app.get('/api/jobs', async (req, res) => {
  try {
    const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';

    let sql = 'SELECT * FROM lis_jobs WHERE is_published = 1';
    const params = [];
    if (category && category !== 'all') {
      sql += ' AND category = ?';
      params.push(normalizeJobCategorySlug(category));
    }
    if (state && state !== 'All') {
      sql += ' AND state = ?';
      params.push(state);
    }
    sql += ' ORDER BY is_featured DESC, created_at DESC';

    const [rows] = await pool.query(sql, params);
    let mapped = rows.map(mapJobRow);
    if (status === 'active') {
      mapped = mapped.filter((j) => !j.isExpired);
    } else if (status === 'expired') {
      mapped = mapped.filter((j) => j.isExpired);
    }
    res.json({ jobs: mapped });
  } catch (err) {
    console.error('Error fetching public LIS jobs:', err);
    res.status(500).json({ error: 'Failed to load LIS jobs' });
  }
});

// Signed-in Candidate: Get saved & applied job IDs from MySQL
app.get('/api/jobs/bookmarks/me', async (req, res) => {
  try {
    const user = req.candidateUser;
    if (!user || !user.email) {
      return res.json({ jobIds: [], appliedJobIds: [], authenticated: false });
    }
    const [rows] = await pool.query(
      'SELECT job_id, status FROM lis_job_bookmarks WHERE user_email = ? ORDER BY created_at DESC',
      [user.email.toLowerCase().trim()]
    );
    const jobIds = rows.map((r) => r.job_id);
    const appliedJobIds = rows.filter((r) => String(r.status || 'saved') === 'applied').map((r) => r.job_id);
    res.json({ jobIds, appliedJobIds, authenticated: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Signed-in Candidate: Toggle "Applied" tracker status for a job in MySQL
app.post('/api/jobs/:id/applied', async (req, res) => {
  try {
    const user = req.candidateUser;
    if (!user || !user.email) {
      return res.status(401).json({ error: 'Please sign in to track applied jobs.' });
    }
    const jobId = String(req.params.id || '').trim().slice(0, 100);
    const email = user.email.toLowerCase().trim();
    const name = String(user.name || 'Candidate').trim().slice(0, 160);
    const applied = req.body?.applied !== false;
    const nextStatus = applied ? 'applied' : 'saved';
    const nowIso = new Date().toISOString();

    await pool.query(
      `INSERT INTO lis_job_bookmarks (user_email, user_name, job_id, status, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = VALUES(status)`,
      [email, name, jobId, nextStatus, nowIso]
    );

    const [[jobMeta]] = await pool.query('SELECT title, organization FROM lis_jobs WHERE id = ? OR slug = ? LIMIT 1', [jobId, jobId]);
    recordAuditLog({
      eventType: applied ? 'job_applied' : 'job_unapplied',
      severity: 'info',
      actorName: name,
      actorEmail: email,
      actorRole: 'student',
      actionTitle: `${applied ? 'Marked Job Applied' : 'Unmarked Job Applied'}: ${jobMeta?.title || jobId}`,
      detailsText: `Organization: ${jobMeta?.organization || 'N/A'}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    res.json({ success: true, jobId, status: nextStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Signed-in Candidate: Save/Bookmark a job in MySQL
app.post('/api/jobs/:id/bookmark', async (req, res) => {
  try {
    const user = req.candidateUser;
    if (!user || !user.email) {
      return res.status(401).json({ error: 'Please sign in to save jobs to your account.' });
    }
    const jobId = String(req.params.id || '').trim().slice(0, 100);
    const email = user.email.toLowerCase().trim();
    const name = String(user.name || 'Candidate').trim().slice(0, 160);
    const nowIso = new Date().toISOString();

    await pool.query(
      `INSERT IGNORE INTO lis_job_bookmarks (user_email, user_name, job_id, created_at)
       VALUES (?, ?, ?, ?)`,
      [email, name, jobId, nowIso]
    );
    pool.query(
      `INSERT INTO lis_job_events (job_id, event_type, user_email, user_name, user_role, device, ip_address, created_at)
       VALUES (?, 'save', ?, ?, ?, ?, ?, ?)`,
      [jobId, email, name, user.role || 'candidate', describeDevice(req), req.ip || '127.0.0.1', nowIso]
    ).catch(() => {});

    // Permanently record in Activity Audit Logs so Admin can track who saved which job
    const [[jobMeta]] = await pool.query('SELECT title, organization FROM lis_jobs WHERE id = ? OR slug = ? LIMIT 1', [jobId, jobId]);
    recordAuditLog({
      eventType: 'job_bookmark',
      severity: 'info',
      actorName: name,
      actorEmail: email,
      actorRole: user.role || 'student',
      actionTitle: `🔖 Job Saved: "${jobMeta?.title || jobId}"`,
      detailsText: `Organization: ${jobMeta?.organization || 'N/A'} | Job ID: ${jobId} | Saved to account bookmarks | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    res.json({ success: true, saved: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Signed-in Candidate: Remove job bookmark from MySQL
app.delete('/api/jobs/:id/bookmark', async (req, res) => {
  try {
    const user = req.candidateUser;
    if (!user || !user.email) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const jobId = String(req.params.id || '').trim().slice(0, 100);
    const email = user.email.toLowerCase().trim();
    const [[jobMeta]] = await pool.query('SELECT title, organization FROM lis_jobs WHERE id = ? OR slug = ? LIMIT 1', [jobId, jobId]);
    await pool.query('DELETE FROM lis_job_bookmarks WHERE user_email = ? AND job_id = ?', [email, jobId]);

    recordAuditLog({
      eventType: 'job_unbookmark',
      severity: 'info',
      actorName: String(user.name || 'Candidate').trim().slice(0, 160),
      actorEmail: email,
      actorRole: user.role || 'student',
      actionTitle: `🗑️ Job Unsaved: "${jobMeta?.title || jobId}"`,
      detailsText: `Organization: ${jobMeta?.organization || 'N/A'} | Job ID: ${jobId} | Removed from account bookmarks | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    res.json({ success: true, saved: false });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public: Track job view / outbound link click / share (identifies signed-in candidate or visitor)
const VALID_JOB_EVENTS = new Set(['view', 'click_apply', 'click_pdf', 'click_website', 'click_form', 'share']);
app.post('/api/jobs/:id/track', async (req, res) => {
  try {
    const jobId = String(req.params.id || '').trim().slice(0, 100);
    const eventType = String(req.body?.eventType || '').trim().toLowerCase();
    if (!jobId || !VALID_JOB_EVENTS.has(eventType)) {
      return res.status(400).json({ error: 'Invalid job event' });
    }
    const user = req.candidateUser;
    const email = user?.email ? user.email.toLowerCase().trim() : '';
    const name = user?.name ? String(user.name).trim().slice(0, 160) : 'Visitor';
    const role = user?.role || 'visitor';
    const nowIso = new Date().toISOString();

    await pool.query(
      `INSERT INTO lis_job_events (job_id, event_type, user_email, user_name, user_role, device, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [jobId, eventType, email, name, role, describeDevice(req), req.ip || '127.0.0.1', nowIso]
    );
    if (eventType === 'view') {
      await pool.query('UPDATE lis_jobs SET views_count = COALESCE(views_count, 0) + 1 WHERE id = ? OR slug = ?', [jobId, jobId]);
    }

    // Permanently record job engagement (views, apply/pdf/form clicks, shares) in Activity Audit Logs
    pool.query('SELECT title, organization FROM lis_jobs WHERE id = ? OR slug = ? LIMIT 1', [jobId, jobId])
      .then(([[jobMeta]]) => {
        const eventLabels = {
          view: '👁️ Job Viewed',
          click_apply: '🚀 Apply Link Clicked',
          click_pdf: '📄 Official PDF Clicked',
          click_website: '🌐 Official Website Clicked',
          click_form: '📝 Application Form Clicked',
          share: '🔗 Job Shared',
        };
        recordAuditLog({
          eventType: 'job_activity',
          severity: 'info',
          actorName: name,
          actorEmail: email || null,
          actorRole: role === 'visitor' ? 'visitor' : (role || 'student'),
          actionTitle: `${eventLabels[eventType] || '💼 Job Action'}: "${jobMeta?.title || jobId}"`,
          detailsText: `Action: ${eventType} | Org: ${jobMeta?.organization || 'N/A'} | Job ID: ${jobId} | Device: ${describeDevice(req)}`,
          ipAddress: req.ip || '127.0.0.1',
        });
      })
      .catch(() => {});

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public: Get single job by slug or id (views are tracked cleanly via POST /api/jobs/:id/track to avoid double-counting)
app.get('/api/jobs/:identifier', async (req, res) => {
  try {
    const identifier = String(req.params.identifier || '').trim().slice(0, 220);
    if (!identifier) return res.status(400).json({ error: 'Missing job identifier' });

    const [rows] = await pool.query(
      'SELECT * FROM lis_jobs WHERE is_published = 1 AND (slug = ? OR id = ?) LIMIT 1',
      [identifier, identifier]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Job or notification not found' });
    }
    res.json({ job: mapJobRow(rows[0]) });
  } catch (err) {
    console.error('Error fetching LIS job detail:', err);
    res.status(500).json({ error: 'Failed to load job detail' });
  }
});

// Admin: List all jobs (including drafts, expired, and live engagement counts)
app.get('/api/admin/jobs', authenticateAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT j.*,
        (SELECT COUNT(*) FROM lis_job_events e WHERE e.job_id = j.id AND e.event_type IN ('click_apply','click_pdf','click_website','click_form')) AS clicks_count,
        (SELECT COUNT(*) FROM lis_job_bookmarks b WHERE b.job_id = j.id) AS saved_count
      FROM lis_jobs j
      ORDER BY j.is_featured DESC, j.created_at DESC
    `);
    res.json({ jobs: rows.map(mapJobRow) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Detailed Job Insights (KPI breakdown, visitors & link clicks, and saved-by-students list)
app.get('/api/admin/jobs/:id/insights', authenticateAdmin, async (req, res) => {
  try {
    const jobId = String(req.params.id || '').trim().slice(0, 100);
    const [[jobRow]] = await pool.query('SELECT id, title, organization, views_count FROM lis_jobs WHERE id = ? LIMIT 1', [jobId]);
    if (!jobRow) return res.status(404).json({ error: 'Job not found' });

    const [countsRows] = await pool.query(
      `SELECT event_type, COUNT(*) AS cnt FROM lis_job_events WHERE job_id = ? GROUP BY event_type`,
      [jobId]
    );
    const counts = {};
    for (const r of countsRows) counts[r.event_type] = Number(r.cnt || 0);

    const [events] = await pool.query(
      `SELECT id, event_type, user_email, user_name, user_role, device, ip_address, created_at
       FROM lis_job_events
       WHERE job_id = ?
       ORDER BY id DESC
       LIMIT 150`,
      [jobId]
    );

    const [savedBy] = await pool.query(
      `SELECT user_email, user_name, created_at
       FROM lis_job_bookmarks
       WHERE job_id = ?
       ORDER BY id DESC
       LIMIT 200`,
      [jobId]
    );

    res.json({
      job: { id: jobRow.id, title: jobRow.title, organization: jobRow.organization },
      summary: {
        views: Math.max(Number(jobRow.views_count || 0), counts.view || 0),
        applyClicks: counts.click_apply || 0,
        pdfClicks: counts.click_pdf || 0,
        websiteClicks: counts.click_website || 0,
        formClicks: counts.click_form || 0,
        shares: counts.share || 0,
        savedCount: savedBy.length,
      },
      events: events.map((e) => ({
        id: e.id,
        eventType: e.event_type,
        userEmail: e.user_email || '',
        userName: e.user_name || 'Visitor',
        userRole: e.user_role || 'visitor',
        device: e.device || '',
        ipAddress: e.ip_address || '',
        createdAt: e.created_at,
      })),
      savedBy: savedBy.map((s) => ({
        userEmail: s.user_email,
        userName: s.user_name || s.user_email,
        createdAt: s.created_at,
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Helper: Match a published LIS Job against saved user_career_profiles + users
async function findMatchingCandidatesForJob(job) {
  const jobText = `${job.title || ''} ${job.qualification || ''} ${job.eligibility_details || ''} ${job.summary || ''}`.toLowerCase();
  const jobState = String(job.state || '').trim().toLowerCase();
  const isAllIndiaJob = !jobState || jobState === 'all india' || jobState === 'pan india';

  const requiresPhd = /\bph\.?\s*d\b|doctorate/.test(jobText);
  const requiresNet = /\bugc[\s-]*net\b|\bnet\/set\b|\bslet\b|assistant\s+(university\s+)?librarian/.test(jobText);
  const acceptsMlis = /\bmlis\b|\bm\.?l\.?i\.?s\b|master.*library/.test(jobText);
  const acceptsBlis = /\bblis\b|\bb\.?l\.?i\.?s\b|bachelor.*library/.test(jobText);
  const acceptsDlis = /\bdlis\b|\bclis\b|diploma.*library/.test(jobText);

  const [[profileRows], [userRows], [alreadySentRows]] = await Promise.all([
    pool.query('SELECT user_email, profile_json FROM user_career_profiles'),
    pool.query("SELECT email, name, target_exam FROM users WHERE email IS NOT NULL AND email != '' AND email NOT LIKE '%@evalnium.app'"),
    pool.query("SELECT DISTINCT recipient_email FROM email_logs WHERE email_type = ? AND status = 'sent'", [`job_match:${job.id}`]),
  ]);

  const alreadySentSet = new Set(alreadySentRows.map((r) => String(r.recipient_email || '').toLowerCase().trim()));
  const userNameMap = new Map();
  for (const u of userRows) {
    const em = String(u.email || '').toLowerCase().trim();
    if (em) userNameMap.set(em, { name: u.name || 'Candidate', targetExam: u.target_exam || '' });
  }

  const matched = [];
  for (const row of profileRows) {
    const email = String(row.user_email || '').toLowerCase().trim();
    if (!email || email.endsWith('@evalnium.app')) continue;
    let p = {};
    try { p = JSON.parse(row.profile_json || '{}'); } catch { p = {}; }

    const pText = JSON.stringify(p).toLowerCase();
    const qual = String(p.qualification || p.highestQualification || p.degree || '').toLowerCase();
    const hasPhd = /ph\.?d|doctorate/.test(qual) || /ph\.?d|pursuing phd/.test(pText);
    const hasMlis = /mlis|m\.?l\.?i\.?s|master/.test(qual) || hasPhd;
    const hasBlis = /blis|b\.?l\.?i\.?s|bachelor/.test(qual) || hasMlis;
    const hasDlis = /dlis|clis|diploma/.test(qual) || hasBlis;
    const hasNet = Boolean(p.netQualified || p.ugcNet || /\bnet\b|\bjrf\b|\bset\b|\bslet\b/.test(pText));

    const prefState = String(p.preferredLocation || p.preferredState || p.state || p.location || '').toLowerCase();
    const stateMatch = isAllIndiaJob || !prefState || prefState.includes('all india') || prefState.includes('any') || (jobState && prefState.includes(jobState));

    const reasons = [];
    let qualOk = false;
    if (requiresPhd) {
      qualOk = hasPhd;
      if (qualOk) reasons.push('PhD Match');
    } else if (acceptsMlis && !acceptsBlis && !acceptsDlis) {
      qualOk = hasMlis;
      if (qualOk) reasons.push('MLIS+ Match');
    } else if (acceptsBlis && !acceptsDlis) {
      qualOk = hasBlis;
      if (qualOk) reasons.push(hasMlis ? 'MLIS / BLIS Match' : 'BLIS Match');
    } else if (acceptsDlis) {
      qualOk = hasDlis;
      if (qualOk) reasons.push('LIS Qualification Match');
    } else {
      // Open LIS vacancy where qualification wasn't strictly structured
      qualOk = hasDlis || Boolean(qual);
      if (qualOk) reasons.push('LIS Career Profile');
    }

    if (requiresNet && hasNet) {
      reasons.push('UGC NET / SET');
    } else if (requiresNet && !hasNet && !hasPhd) {
      qualOk = false;
    }

    if (qualOk && stateMatch) {
      reasons.push(isAllIndiaJob ? 'All India' : (job.state || 'State Match'));
      const meta = userNameMap.get(email) || { name: p.fullName || p.name || 'Candidate', targetExam: '' };
      matched.push({
        email,
        name: meta.name,
        qualification: p.qualification || p.highestQualification || p.degree || 'Saved Profile',
        reasons,
        alreadySent: alreadySentSet.has(email),
      });
    }
  }

  return {
    totalProfilesChecked: profileRows.length,
    totalUsersCount: userRows.length,
    alreadySentCount: matched.filter((m) => m.alreadySent).length,
    eligiblePendingCount: matched.filter((m) => !m.alreadySent).length,
    matched,
    criteria: {
      state: job.state || 'All India',
      requiresPhd,
      requiresNet,
      acceptsMlis,
      acceptsBlis,
      acceptsDlis,
    },
  };
}

// Admin: Preview Matching Candidates for a Job (Profile-Based Matching Alert)
app.get('/api/admin/jobs/:id/matching-candidates', authenticateAdmin, async (req, res) => {
  try {
    const jobId = String(req.params.id || '').trim().slice(0, 100);
    const [[job]] = await pool.query('SELECT * FROM lis_jobs WHERE id = ? LIMIT 1', [jobId]);
    if (!job) return res.status(404).json({ error: 'Job not found.' });

    const data = await findMatchingCandidatesForJob(job);
    return res.json({
      success: true,
      job: {
        id: job.id,
        slug: job.slug,
        title: job.title,
        organization: job.organization,
        state: job.state,
        qualification: job.qualification,
        lastDate: job.last_date,
      },
      ...data,
      sample: data.matched.slice(0, 50),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Send 1-Click Profile-Matching Job Alert Email Blast (Safe Batch + Duplicate Protection)
app.post('/api/admin/jobs/:id/send-match-alert', authenticateAdmin, async (req, res) => {
  try {
    const jobId = String(req.params.id || '').trim().slice(0, 100);
    const [[job]] = await pool.query('SELECT * FROM lis_jobs WHERE id = ? LIMIT 1', [jobId]);
    if (!job) return res.status(404).json({ error: 'Job not found.' });

    const maxRecipients = Math.min(50, Math.max(1, parseInt(req.body?.maxRecipients, 10) || 40));
    const customIntro = String(req.body?.customIntro || '').trim().slice(0, 400);
    const includeAllIfZero = Boolean(req.body?.includeAllRegisteredFallback);

    const matchData = await findMatchingCandidatesForJob(job);
    let targets = matchData.matched.filter((m) => !m.alreadySent);

    if (targets.length === 0 && includeAllIfZero) {
      const [alreadySentRows] = await pool.query(
        "SELECT DISTINCT recipient_email FROM email_logs WHERE email_type = ? AND status = 'sent'",
        [`job_match:${job.id}`]
      );
      const sentSet = new Set(alreadySentRows.map((r) => String(r.recipient_email || '').toLowerCase().trim()));
      const [uRows] = await pool.query(
        "SELECT DISTINCT email, name FROM users WHERE email IS NOT NULL AND email != '' AND email NOT LIKE '%@evalnium.app' LIMIT ?",
        [maxRecipients * 2]
      );
      targets = uRows
        .map((u) => ({ email: String(u.email).toLowerCase().trim(), name: u.name || 'Candidate', reasons: ['Registered LIS Aspirant'] }))
        .filter((u) => !sentSet.has(u.email));
    }

    targets = targets.slice(0, maxRecipients);
    if (targets.length === 0) {
      return res.json({ success: true, sent: 0, failed: 0, skipped: matchData.alreadySentCount, message: 'No new unsent matching candidates found for this job.' });
    }

    const jobUrl = `/jobs/${encodeURIComponent(job.slug || job.id)}`;
    const subject = `Matching LIS Vacancy: ${job.title} — ${job.organization}`;
    const preheader = `${job.location || job.state || 'India'}${job.last_date ? ` · Last Date: ${job.last_date}` : ''} · Check your AI eligibility on Evalnium`;
    const bodyText =
      customIntro ||
      `Hello {{candidate_name}},\n\nA verified Library & Information Science opening matching your saved career profile is now live on Evalnium. Review the eligibility clauses, official PDF notification, and try a post-specific AI Mock Interview.`;

    let sent = 0;
    let failed = 0;

    for (const cand of targets) {
      try {
        await sendTemplatedEmail({
          to: cand.email,
          templateId: 'general_announcement',
          templateData: { candidate_name: cand.name || 'Candidate' },
          overrideSubject: subject,
          overridePreheader: preheader,
          overrideHeading: `${job.title} — ${job.organization}`,
          overrideBody: bodyText,
          overrideCtaText: 'View Notification & Check AI Eligibility',
          overrideCtaUrl: jobUrl,
          richBlocks: {
            jobs: [
              {
                title: job.title,
                organization: job.organization,
                location: job.location || job.state || 'India',
                last_date: job.last_date || '',
                slug: job.slug || job.id,
                pay_scale: job.pay_scale || '',
                qualification: job.qualification || '',
              },
            ],
          },
          logTypeOverride: `job_match:${job.id}`,
        });
        sent++;
        if (targets.length > 1) {
          await new Promise((r) => setTimeout(r, 400));
        }
      } catch (err) {
        failed++;
        console.error(`[JOB MATCH ALERT] Failed for ${cand.email}:`, err.message);
      }
    }

    await recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `Profile-Matching Job Alert Sent: "${job.title}"`,
      detailsText: `Sent: ${sent}, Failed: ${failed}, Already Sent Skipped: ${matchData.alreadySentCount}, FallbackAll: ${includeAllIfZero}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({
      success: true,
      sent,
      failed,
      skipped: matchData.alreadySentCount,
      totalMatched: matchData.matched.length,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Create new job / notification / conference
app.post('/api/admin/jobs', authenticateAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const title = String(b.title || '').trim().slice(0, 255);
    const organization = String(b.organization || '').trim().slice(0, 255);
    if (!title || !organization) {
      return res.status(400).json({ error: 'Title and Organization are required' });
    }
    const category = normalizeJobCategorySlug(b.category || 'govt_permanent');
    const postsBreakdownArr = safeParseJsonArray(b.postsBreakdown).filter((r) => r && String(r.label || '').trim() && String(r.count || '').trim());
    const feeBreakdownArr = safeParseJsonArray(b.feeBreakdown).filter((r) => r && String(r.label || '').trim() && String(r.amount || '').trim());
    const countryVal = String(b.state || '') === 'International / Abroad'
      ? (String(b.country || '').trim().slice(0, 80) || 'International')
      : 'India';
    const id = `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    let baseSlug = String(b.slug || '').trim()
      ? String(b.slug).trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 190)
      : slugifyJobTitle(title, organization);
    let slug = baseSlug;
    const [existingSlug] = await pool.query('SELECT id FROM lis_jobs WHERE slug = ? LIMIT 1', [slug]);
    if (existingSlug.length > 0) {
      slug = `${baseSlug}-${Date.now().toString().slice(-4)}`;
    }

    const nowIso = new Date().toISOString();
    const postedDate = normalizeJobDate(b.postedDate) || getTodayISTDateStr();

    await pool.query(
      `INSERT INTO lis_jobs (
        id, slug, category, title, organization, organization_type, location, state, country,
        advt_number, vacancies_count, posts_breakdown_json, qualification, pay_scale, application_fee, fee_breakdown_json, age_limit,
        application_mode, posted_date, last_date, hard_copy_last_date, event_date,
        summary, eligibility_details, how_to_apply, selection_process, appointment_period, required_documents,
        apply_url, official_pdf_url, official_website_url, application_form_url,
        linked_quiz_id, is_featured, is_published, views_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [
        id,
        slug,
        category,
        title,
        organization,
        String(b.organizationType || 'University').trim().slice(0, 80),
        String(b.location || '').trim().slice(0, 160),
        String(b.state || 'All India').trim().slice(0, 80),
        countryVal,
        String(b.advtNumber || '').trim().slice(0, 140),
        String(b.vacanciesCount || '').trim().slice(0, 60),
        postsBreakdownArr.length > 0 ? JSON.stringify(postsBreakdownArr) : null,
        String(b.qualification || '').trim().slice(0, 180),
        String(b.payScale || '').trim().slice(0, 140),
        String(b.applicationFee || '').trim().slice(0, 180),
        feeBreakdownArr.length > 0 ? JSON.stringify(feeBreakdownArr) : null,
        String(b.ageLimit || '').trim().slice(0, 80),
        String(b.applicationMode || 'Online').trim().slice(0, 255),
        postedDate,
        normalizeJobDate(b.lastDate),
        normalizeJobDate(b.hardCopyLastDate),
        normalizeJobDate(b.eventDate),
        String(b.summary || '').trim(),
        String(b.eligibilityDetails || '').trim(),
        String(b.howToApply || '').trim(),
        String(b.selectionProcess || '').trim().slice(0, 500),
        String(b.appointmentPeriod || '').trim().slice(0, 500),
        String(b.requiredDocuments || '').trim() || null,
        String(b.applyUrl || '').trim().slice(0, 500),
        String(b.officialPdfUrl || '').trim().slice(0, 500),
        String(b.officialWebsiteUrl || '').trim().slice(0, 500),
        String(b.applicationFormUrl || '').trim().slice(0, 500),
        String(b.linkedQuizId || '').trim().slice(0, 100),
        b.isFeatured ? 1 : 0,
        b.isPublished !== false ? 1 : 0,
        nowIso,
        nowIso,
      ]
    );

    seoJobsCache = { fetchedAt: 0, rows: [] };
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `💼 Job Added (${category}): "${title}"`,
      detailsText: `Org: ${organization} | State: ${b.state || 'All India'} | Last Date: ${b.lastDate || 'N/A'} | Published: ${b.isPublished !== false ? 'Yes' : 'Draft'} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: { id, slug, category, title, organization }
    });

    const [[created]] = await pool.query('SELECT * FROM lis_jobs WHERE id = ? LIMIT 1', [id]);
    res.json({ success: true, job: mapJobRow(created) });
  } catch (err) {
    console.error('Error creating LIS job:', err);
    res.status(500).json({ error: err.message });
  }
});

// Admin: Update job
app.put('/api/admin/jobs/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id).slice(0, 100);
    const b = req.body || {};
    const title = String(b.title || '').trim().slice(0, 255);
    const organization = String(b.organization || '').trim().slice(0, 255);
    if (!title || !organization) {
      return res.status(400).json({ error: 'Title and Organization are required' });
    }
    const category = normalizeJobCategorySlug(b.category || 'govt_permanent');
    const postsBreakdownArr = safeParseJsonArray(b.postsBreakdown).filter((r) => r && String(r.label || '').trim() && String(r.count || '').trim());
    const feeBreakdownArr = safeParseJsonArray(b.feeBreakdown).filter((r) => r && String(r.label || '').trim() && String(r.amount || '').trim());
    const countryVal = String(b.state || '') === 'International / Abroad'
      ? (String(b.country || '').trim().slice(0, 80) || 'International')
      : 'India';
    const nowIso = new Date().toISOString();

    await pool.query(
      `UPDATE lis_jobs SET
        category = ?, title = ?, organization = ?, organization_type = ?,
        location = ?, state = ?, country = ?, advt_number = ?, vacancies_count = ?, posts_breakdown_json = ?,
        qualification = ?, pay_scale = ?, application_fee = ?, fee_breakdown_json = ?, age_limit = ?,
        application_mode = ?, posted_date = ?, last_date = ?, hard_copy_last_date = ?, event_date = ?,
        summary = ?, eligibility_details = ?, how_to_apply = ?, selection_process = ?, appointment_period = ?, required_documents = ?,
        apply_url = ?, official_pdf_url = ?, official_website_url = ?, application_form_url = ?,
        linked_quiz_id = ?, is_featured = ?, is_published = ?, updated_at = ?
      WHERE id = ?`,
      [
        category,
        title,
        organization,
        String(b.organizationType || 'University').trim().slice(0, 80),
        String(b.location || '').trim().slice(0, 160),
        String(b.state || 'All India').trim().slice(0, 80),
        countryVal,
        String(b.advtNumber || '').trim().slice(0, 140),
        String(b.vacanciesCount || '').trim().slice(0, 60),
        postsBreakdownArr.length > 0 ? JSON.stringify(postsBreakdownArr) : null,
        String(b.qualification || '').trim().slice(0, 180),
        String(b.payScale || '').trim().slice(0, 140),
        String(b.applicationFee || '').trim().slice(0, 180),
        feeBreakdownArr.length > 0 ? JSON.stringify(feeBreakdownArr) : null,
        String(b.ageLimit || '').trim().slice(0, 80),
        String(b.applicationMode || 'Online').trim().slice(0, 255),
        normalizeJobDate(b.postedDate) || getTodayISTDateStr(),
        normalizeJobDate(b.lastDate),
        normalizeJobDate(b.hardCopyLastDate),
        normalizeJobDate(b.eventDate),
        String(b.summary || '').trim(),
        String(b.eligibilityDetails || '').trim(),
        String(b.howToApply || '').trim(),
        String(b.selectionProcess || '').trim().slice(0, 500),
        String(b.appointmentPeriod || '').trim().slice(0, 500),
        String(b.requiredDocuments || '').trim() || null,
        String(b.applyUrl || '').trim().slice(0, 500),
        String(b.officialPdfUrl || '').trim().slice(0, 500),
        String(b.officialWebsiteUrl || '').trim().slice(0, 500),
        String(b.applicationFormUrl || '').trim().slice(0, 500),
        String(b.linkedQuizId || '').trim().slice(0, 100),
        b.isFeatured ? 1 : 0,
        b.isPublished !== false ? 1 : 0,
        nowIso,
        id,
      ]
    );

    seoJobsCache = { fetchedAt: 0, rows: [] };
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `✏️ Job Updated (${category}): "${title}"`,
      detailsText: `Org: ${organization} | Last Date: ${b.lastDate || 'N/A'} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: { id, category, title, organization }
    });

    const [[updated]] = await pool.query('SELECT * FROM lis_jobs WHERE id = ? LIMIT 1', [id]);
    res.json({ success: true, job: updated ? mapJobRow(updated) : null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Toggle publish state
app.patch('/api/admin/jobs/:id/toggle-publish', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id).slice(0, 100);
    const [[existing]] = await pool.query('SELECT id, title, is_published FROM lis_jobs WHERE id = ? LIMIT 1', [id]);
    if (!existing) return res.status(404).json({ error: 'Job not found' });
    const nextPub = existing.is_published ? 0 : 1;
    await pool.query('UPDATE lis_jobs SET is_published = ?, updated_at = ? WHERE id = ?', [nextPub, new Date().toISOString(), id]);
    seoJobsCache = { fetchedAt: 0, rows: [] };
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'info',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `${nextPub ? '✅ Job Published' : '📝 Job Moved to Draft'}: "${existing.title}"`,
      detailsText: `Job ID: ${id} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: { id, isPublished: Boolean(nextPub) }
    });
    res.json({ success: true, isPublished: Boolean(nextPub) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Delete job
app.delete('/api/admin/jobs/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = String(req.params.id).slice(0, 100);
    const [[existing]] = await pool.query('SELECT * FROM lis_jobs WHERE id = ? LIMIT 1', [id]);
    await pool.query('DELETE FROM lis_jobs WHERE id = ?', [id]);
    seoJobsCache = { fetchedAt: 0, rows: [] };
    recordAuditLog({
      eventType: 'admin_action',
      severity: 'warning',
      actorName: 'Admin',
      actorRole: 'admin',
      actionTitle: `🗑️ Job Deleted: "${existing?.title || id}"`,
      detailsText: `Org: ${existing?.organization || 'N/A'} | Category: ${existing?.category || 'N/A'} | Job ID: ${id} | Device: ${describeDevice(req)}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: existing ? { id: existing.id, title: existing.title, organization: existing.organization, category: existing.category } : { id }
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve dynamic SEO meta tags, canonicals, JSON-LD, and crawler-readable HTML for public routes
const distPath = path.join(__dirname, '..', 'dist');
const publicPath = path.join(__dirname, '..', 'public');

function escapeHtmlMeta(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getIndexHtmlPath() {
  const distIndex = path.join(distPath, 'index.html');
  if (fs.existsSync(distIndex)) return distIndex;
  const rootIndex = path.join(__dirname, '..', 'index.html');
  return fs.existsSync(rootIndex) ? rootIndex : null;
}

let cachedIndexHtml = { path: null, mtimeMs: 0, content: null };
let seoQuizzesCache = { fetchedAt: 0, rows: [] };
function invalidateSeoQuizzesCache() {
  seoQuizzesCache = { fetchedAt: 0, rows: [] };
}

function readIndexHtmlCached() {
  const indexPath = getIndexHtmlPath();
  if (!indexPath) return null;
  try {
    const stat = fs.statSync(indexPath);
    if (cachedIndexHtml.content && cachedIndexHtml.path === indexPath && cachedIndexHtml.mtimeMs === stat.mtimeMs) {
      return cachedIndexHtml.content;
    }
    const content = fs.readFileSync(indexPath, 'utf8');
    cachedIndexHtml = { path: indexPath, mtimeMs: stat.mtimeMs, content };
    return content;
  } catch {
    return null;
  }
}

function renderSeoHtml({ title, description, canonicalUrl, extraJsonLd, seoBodyHtml }) {
  let html = readIndexHtmlCached();
  if (!html) return null;
  const safeTitle = escapeHtmlMeta(title);
  const safeDesc = escapeHtmlMeta(description);
  const safeUrl = escapeHtmlMeta(canonicalUrl);

  html = html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(/<meta\s+name=["']description["'][\s\S]*?content=["'][\s\S]*?["']\s*\/?>/i, `<meta name="description" content="${safeDesc}" />`)
    .replace(/<meta\s+property=["']og:title["'][\s\S]*?content=["'][\s\S]*?["']\s*\/?>/i, `<meta property="og:title" content="${safeTitle}" />`)
    .replace(/<meta\s+property=["']og:description["'][\s\S]*?content=["'][\s\S]*?["']\s*\/?>/i, `<meta property="og:description" content="${safeDesc}" />`)
    .replace(/<meta\s+property=["']og:url["'][\s\S]*?content=["'][\s\S]*?["']\s*\/?>/i, `<meta property="og:url" content="${safeUrl}" />`)
    .replace(/<meta\s+name=["']twitter:title["'][\s\S]*?content=["'][\s\S]*?["']\s*\/?>/i, `<meta name="twitter:title" content="${safeTitle}" />`)
    .replace(/<meta\s+name=["']twitter:description["'][\s\S]*?content=["'][\s\S]*?["']\s*\/?>/i, `<meta name="twitter:description" content="${safeDesc}" />`)
    .replace(/<meta\s+name=["']twitter:url["'][\s\S]*?content=["'][\s\S]*?["']\s*\/?>/i, `<meta name="twitter:url" content="${safeUrl}" />`)
    .replace(/<link\s+rel=["']canonical["'][\s\S]*?href=["'][\s\S]*?["']\s*\/?>/i, `<link rel="canonical" href="${safeUrl}" />`)
    .replace(/<link\s+rel=["']alternate["']\s+hreflang=["']en-IN["'][\s\S]*?\/?>/i, `<link rel="alternate" hreflang="en-IN" href="${safeUrl}" />`)
    .replace(/<link\s+rel=["']alternate["']\s+hreflang=["']x-default["'][\s\S]*?\/?>/i, `<link rel="alternate" hreflang="x-default" href="${safeUrl}" />`);

  if (extraJsonLd) {
    html = html.replace(
      '</head>',
      `<script type="application/ld+json">\n${JSON.stringify(extraJsonLd, null, 2)}\n</script>\n</head>`
    );
  }

  if (seoBodyHtml) {
    html = html.replace(
      /<div id="root">[\s\S]*?<\/div>\s*(?=<\/body>|<script)/i,
      `<div id="root">${seoBodyHtml}</div>\n`
    );
  }

  return html;
}

let dynamicLlmsCache = { fetchedAt: 0, text: '' };
app.get('/llms.txt', async (req, res, next) => {
  try {
    if (dynamicLlmsCache.text && Date.now() - dynamicLlmsCache.fetchedAt < 15 * 60 * 1000) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=900');
      return res.send(dynamicLlmsCache.text);
    }

    const distLlms = path.join(distPath, 'llms.txt');
    const pubLlms = path.join(publicPath, 'llms.txt');
    const filePath = fs.existsSync(distLlms) ? distLlms : pubLlms;
    const baseText = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8').trim() : '# Evalnium — Library & Information Science (LIS) CBT Mock Test & Jobs Portal';

    const [[recentQuizzes], [recentJobs], seoTopics] = await Promise.all([
      pool.query('SELECT id, slug, title, topic FROM quizzes WHERE is_published = 1 ORDER BY updated_at DESC LIMIT 20'),
      pool.query('SELECT id, slug, title, organization, location, state, last_date FROM lis_jobs WHERE is_published = 1 ORDER BY is_featured DESC, created_at DESC LIMIT 20'),
      getSeoSubtopicsIndex().catch(() => ({ items: [] })),
    ]);

    const sections = [baseText];
    sections.push(
      `## Free LIS Utilities & Reference Tools (Zero Login Required)\n` +
      `- [LIS Free Tools Hub](https://evalnium.com/tools) — Practical utilities for Indian Librarian aspirants & working librarians\n` +
      `- [Indian Govt LIS Experience & DoPT Age-Relaxation Calculator](https://evalnium.com/tools/experience-calculator) — Multi-spell overlap-deducted service calculator & 7th CPC pay-level breakdown\n` +
      `- [Interactive LIS Chrono Atlas & 19 Indian Public Library Acts Table](https://evalnium.com/tools/chrono-atlas) — UGC NET chronology timeline, cess comparison table & self-quiz\n` +
      `- [MARC 21 Fields & DDC 23rd Edition Reference Finder](https://evalnium.com/tools/marc-ddc-finder) — Searchable MARC 21 tags (001–856), DDC 000–999 + 6 Auxiliary Tables & Colon PMEST guide\n` +
      `- [UGC NET LIS (Code 59) Year-Wise Cutoff Reference Table](https://evalnium.com/tools/ugc-net-cutoff) — Category-wise JRF & Assistant Professor historical cutoff trends + score comparator\n` +
      `- [Year-Wise LIS Previous Year Question (PYQ) Papers Hub](https://evalnium.com/pyq) — 2026, 2025, 2024 & 2023 UGC NET LIS & Library Assistant solved CBT papers\n` +
      `- [RSS Feed — Latest LIS Jobs & Admit Cards](https://evalnium.com/jobs/rss.xml)\n` +
      `- [RSS Feed — Latest Free LIS CBT Mock Tests](https://evalnium.com/exams/rss.xml)\n` +
      `- [MLIS Librarian Jobs in India](https://evalnium.com/jobs/qualification/mlis) · [BLIS Jobs](https://evalnium.com/jobs/qualification/blis) · [UGC NET LIS Jobs](https://evalnium.com/jobs/qualification/ugc-net) · [Delhi LIS Jobs](https://evalnium.com/jobs/state/delhi)`
    );
    if (seoTopics?.items?.length > 0) {
      sections.push(
        `## Open Topic-Wise LIS MCQ Bank (${seoTopics.items.length} Subtopics, Zero Login Required)\n` +
        `- [Browse All ${seoTopics.items.length} LIS Topic-Wise MCQ Pages](https://evalnium.com/topics)\n` +
        seoTopics.items.slice(0, 25).map((t) => `- [${t.label} MCQs with Answers (${t.count} PYQs)](https://evalnium.com/topics/${encodeURIComponent(t.slug)})`).join('\n')
      );
    }
    if (recentQuizzes.length > 0) {
      sections.push(
        `## Live LIS CBT Mock Tests & PYQs (${recentQuizzes.length} featured)\n` +
        recentQuizzes.map((q) => `- [${q.title}](https://evalnium.com/exam/${encodeURIComponent(q.slug || q.id)}) — ${q.topic || 'Library & Information Science'}`).join('\n')
      );
    }
    if (recentJobs.length > 0) {
      sections.push(
        `## Latest LIS Jobs, Librarian Vacancies & Traineeships (${recentJobs.length} active)\n` +
        recentJobs.map((j) => `- [${j.title} — ${j.organization}](https://evalnium.com/jobs/${encodeURIComponent(j.slug || j.id)}) (${j.location || j.state || 'India'}${j.last_date ? `, Last Date: ${j.last_date}` : ''})`).join('\n')
      );
    }

    const fullText = sections.join('\n\n') + '\n';
    dynamicLlmsCache = { fetchedAt: Date.now(), text: fullText };
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=900');
    return res.send(fullText);
  } catch (err) {
    console.error('Error generating dynamic llms.txt:', err);
    next();
  }
});

const EEAT_REVIEWER_PERSON_JSONLD = {
  '@type': 'Person',
  'name': 'Arshad Abdul',
  'jobTitle': 'Library Assistant',
  'affiliation': {
    '@type': 'Organization',
    'name': 'Indian Institute of Technology Hyderabad',
    'sameAs': 'https://www.iith.ac.in/',
  },
  'url': 'https://evalnium.com/about',
};

const EEAT_REVIEWER_HTML_BOX = `<aside style="margin-top:24px;padding:12px 16px;background:#ffffff;border:1px solid #e2e8f0;border-left:3px solid #1d4ed8;border-radius:8px;font-size:12.5px;color:#475569;line-height:1.55;"><strong style="color:#0f172a;">Editorial Verification &amp; Review:</strong> Curated and verified by the <strong style="color:#0f172a;">Evalnium LIS Editorial Team</strong> — led by <strong style="color:#0f172a;">Arshad Abdul</strong>, Library Assistant, Indian Institute of Technology Hyderabad (IIT Hyderabad). Official notifications and UGC NET LIS syllabus norms are cross-checked against primary sources.</aside>`;

const SEO_JOB_STATES = [
  { slug: 'all-india', label: 'All India' },
  { slug: 'delhi', label: 'Delhi' },
  { slug: 'maharashtra', label: 'Maharashtra' },
  { slug: 'telangana', label: 'Telangana' },
  { slug: 'uttar-pradesh', label: 'Uttar Pradesh' },
  { slug: 'rajasthan', label: 'Rajasthan' },
  { slug: 'karnataka', label: 'Karnataka' },
  { slug: 'tamil-nadu', label: 'Tamil Nadu' },
  { slug: 'west-bengal', label: 'West Bengal' },
  { slug: 'bihar', label: 'Bihar' },
  { slug: 'kerala', label: 'Kerala' },
  { slug: 'gujarat', label: 'Gujarat' },
  { slug: 'haryana', label: 'Haryana' },
  { slug: 'madhya-pradesh', label: 'Madhya Pradesh' },
  { slug: 'punjab', label: 'Punjab' },
  { slug: 'odisha', label: 'Odisha' },
];

const SEO_JOB_QUALIFICATIONS = [
  { slug: 'mlis', label: 'MLIS', title: 'MLIS Librarian & Assistant Librarian Jobs in India', pattern: 'MLIS|M\\.?L\\.?I\\.?S|Master.*Library', searchFull: false },
  { slug: 'blis', label: 'BLIS', title: 'BLIS Library Assistant & Librarian Vacancies in India', pattern: 'BLIS|B\\.?L\\.?I\\.?S|Bachelor.*Library', searchFull: false },
  { slug: 'ugc-net', label: 'UGC NET / SET', title: 'UGC NET / SET Qualified Assistant Librarian & College Librarian Jobs', pattern: 'UGC[ -]?NET|NET/?SET|SLET|Assistant (University )?Librarian', searchFull: true },
  { slug: 'phd', label: 'PhD', title: 'PhD Deputy Librarian, University Librarian & LIS Faculty Jobs', pattern: 'Ph\\.?D|Doctorate', searchFull: false },
  { slug: 'dlis-clis', label: 'CLIS / Diploma', title: 'DLIS / CLIS Diploma Library Attendant & Junior Library Jobs', pattern: 'DLIS|CLIS|Diploma.*Library|Certificate.*Library', searchFull: false },
];

app.get([
  '/', '/exams', '/rankings', '/doubts', '/about', '/resources', '/books', '/jobs',
  '/tools', '/tools/experience-calculator', '/tools/chrono-atlas', '/tools/marc-ddc-finder', '/tools/ugc-net-cutoff',
  '/terms', '/privacy'
], async (req, res, next) => {
  try {
    const reqPath = req.path === '/' ? '/' : req.path.replace(/\/+$/, '').toLowerCase();
    const canonicalPath = reqPath === '/books' ? '/resources' : reqPath;
    const canonicalUrl = `https://evalnium.com${canonicalPath === '/' ? '/' : canonicalPath}`;

    const routeMeta = {
      '/': {
        title: 'Evalnium | Library & Information Science (LIS) CBT Mock Tests & UGC NET Portal',
        description: 'Free NTA-style Library & Information Science (LIS) CBT mock tests for UGC NET Paper-II (Code 59), KVS/NVS Librarian, State SET, and BLIS/MLIS aspirants.'
      },
      '/exams': {
        title: 'Library & Information Science (LIS) Mock Tests & PYQ Catalog | Evalnium',
        description: 'Browse all free Library & Information Science mock tests, UGC NET PYQs, KVS/NVS Librarian practice papers, and topic-wise LIS quizzes on Evalnium.'
      },
      '/rankings': {
        title: 'All-India LIS Leaderboard & Exam Rankings | Evalnium',
        description: 'Check live All-India rankings, top scores, accuracy, and percentile standings across Library & Information Science CBT mock tests on Evalnium.'
      },
      '/doubts': {
        title: 'LIS Doubts Hub & PYQ Discussions | Evalnium',
        description: 'Ask and discuss Library & Information Science MCQs, UGC NET previous year questions, and library classification/cataloguing concepts with peers.'
      },
      '/about': {
        title: 'About Evalnium | Library & Information Science Mock Test & Study Portal',
        description: 'Learn about Evalnium, an NTA-style Mock Test & Study Portal built for Library & Information Science students and librarian exam aspirants in India.'
      },
      '/resources': {
        title: 'Library Science Books, UGC NET LIS Syllabus (Units 1–10) & KVS/NVS Guide | Evalnium',
        description: 'Complete UGC NET/JRF Library & Information Science Paper II syllabus (Units 1–10), KVS/NVS Librarian syllabus, recommended standard LIS books, IGNOU BLIS/MLIS notes, and free CBT practice tests.'
      },
      '/books': {
        title: 'Best Library & Information Science Books & Syllabus Guide | Evalnium',
        description: 'Curated Library & Information Science books, UGC NET LIS Units 1–10 syllabus, KVS/NVS Librarian preparation guides, and free mock tests on Evalnium.'
      },
      '/jobs': {
        title: 'LIS Jobs, Librarian Vacancies, Traineeships & Conferences 2026 | Evalnium',
        description: 'Latest Library & Information Science (LIS) jobs in India: IIT/NIT/Central University Librarian vacancies, Library Trainee internships, walk-in interviews, admissions, and LIS conferences.'
      },
      '/tools': {
        title: 'Free LIS Tools Hub: Experience Calculator, LIS Chrono Atlas & MARC 21 / DDC 23 Finder | Evalnium',
        description: 'Free zero-login tools for Indian LIS students and librarians: Central Govt Experience & DoPT Age-Relaxation Calculator, 19 Indian Public Library Acts Chrono Atlas, and MARC 21 / DDC 23rd Edition lookup.'
      },
      '/tools/experience-calculator': {
        title: 'Indian Govt LIS Experience & Age-Relaxation Calculator (7th CPC / DoPT) | Evalnium',
        description: 'Calculate exact overlap-deducted service experience by 7th CPC Pay Level and DoPT category age relaxation for IIT, NIT, KVS, NVS, DSSSB & Central University Librarian vacancies.'
      },
      '/tools/chrono-atlas': {
        title: 'LIS Chrono Atlas & 19 Indian Public Library Acts Chronology Table | Evalnium',
        description: 'Complete UGC NET LIS chronology timeline: all 19 Indian Public Library Acts with Library Cess status, S.R. Ranganathan milestones, DDC/CC/AACR2/RDA/MARC 21 editions, ILA/IFLA/INFLIBNET, plus free chronology drill.'
      },
      '/tools/marc-ddc-finder': {
        title: 'MARC 21 Tags, DDC 23rd Edition Classes & Colon PMEST Quick Reference Finder | Evalnium',
        description: 'Instant searchable reference for MARC 21 bibliographic tags (001–856), RDA 336/337/338, DDC 23rd Edition 000–999 classes & 6 Auxiliary Tables, and Colon Classification PMEST indicator digits.'
      },
      '/tools/ugc-net-cutoff': {
        title: 'UGC NET LIS (Code 59) Year-Wise Cutoff Marks & Trends (JRF & Assistant Professor) | Evalnium',
        description: 'Category-wise UGC NET Library & Information Science (Code 59) historical JRF and Assistant Professor cutoff marks (UR, EWS, OBC-NCL, SC, ST, PwBD) across 2020–2025 cycles with mock score comparator.'
      },
      '/terms': {
        title: 'Terms & Conditions | Evalnium Assessment Portal',
        description: 'Terms and Conditions for Evalnium, an independent Library & Information Science (LIS) Mock Test & Study Portal.'
      },
      '/privacy': {
        title: 'Privacy Policy | Evalnium Assessment Portal',
        description: 'Privacy Policy for Evalnium Assessment Portal covering learner account data, session cookies, leaderboard visibility, and data security.'
      }
    };

    const meta = routeMeta[reqPath] || routeMeta['/'];
    let extraJsonLd = null;
    let examLinksHtml = '';

    if (reqPath === '/resources' || reqPath === '/books') {
      let publishedRes = seoResourcesCache.rows;
      if (Date.now() - seoResourcesCache.fetchedAt > 60000) {
        const [rows] = await pool.query(
          'SELECT id, resource_type, title, subtitle, exam_tag, description FROM lis_resources WHERE is_published = 1 ORDER BY is_featured DESC, sort_order ASC LIMIT 60'
        );
        publishedRes = rows;
        seoResourcesCache = { fetchedAt: Date.now(), rows };
      }
      if (publishedRes.length > 0) {
        examLinksHtml = `<h2>Library &amp; Information Science Syllabus, Books &amp; Guides</h2><ul>${publishedRes
          .map((item) => `<li><strong>${escapeHtmlMeta(item.title)}</strong>${item.subtitle ? ` — ${escapeHtmlMeta(item.subtitle)}` : ''} (${escapeHtmlMeta(item.exam_tag || 'LIS')}): ${escapeHtmlMeta(String(item.description || '').slice(0, 220))}</li>`)
          .join('')}</ul>`;

        const faqRows = publishedRes.filter((item) => item.resource_type === 'faq');
        if (faqRows.length > 0) {
          extraJsonLd = {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            'mainEntity': faqRows.map((f) => ({
              '@type': 'Question',
              'name': f.title,
              'acceptedAnswer': { '@type': 'Answer', 'text': f.description }
            }))
          };
        }
      }
    } else if (reqPath === '/' || reqPath === '/exams') {
      let publishedQuizzes = seoQuizzesCache.rows;
      if (Date.now() - seoQuizzesCache.fetchedAt > 60000) {
        const [rows] = await pool.query(
          'SELECT id, slug, title, topic, time_limit_minutes FROM quizzes WHERE is_published = 1 ORDER BY updated_at DESC LIMIT 25'
        );
        publishedQuizzes = rows;
        seoQuizzesCache = { fetchedAt: Date.now(), rows };
      }
      if (publishedQuizzes.length > 0) {
        examLinksHtml = `<h2>Available Library &amp; Information Science Mock Tests</h2><ul>${publishedQuizzes
          .map((q) => {
            const url = `https://evalnium.com/exam/${encodeURIComponent(q.slug || q.id)}`;
            return `<li><a href="${escapeHtmlMeta(url)}">${escapeHtmlMeta(q.title)}</a> — ${escapeHtmlMeta(q.topic || 'Library & Information Science')}</li>`;
          })
          .join('')}</ul>`;

        extraJsonLd = {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          'name': 'Evalnium Library & Information Science Mock Tests',
          'itemListElement': publishedQuizzes.map((q, idx) => ({
            '@type': 'ListItem',
            'position': idx + 1,
            'name': q.title,
            'url': `https://evalnium.com/exam/${encodeURIComponent(q.slug || q.id)}`
          }))
        };
      }
    } else if (reqPath === '/jobs') {
      let publishedJobs = seoJobsCache.rows;
      if (Date.now() - seoJobsCache.fetchedAt > 60000) {
        const [rows] = await pool.query(
          'SELECT id, slug, category, title, organization, location, state, qualification, pay_scale, last_date, event_date FROM lis_jobs WHERE is_published = 1 ORDER BY is_featured DESC, created_at DESC LIMIT 40'
        );
        publishedJobs = rows;
        seoJobsCache = { fetchedAt: Date.now(), rows };
      }
      if (publishedJobs.length > 0) {
        const browseByQualHtml = `<p style="font-size:13px;margin:12px 0;"><strong>Browse by Qualification:</strong> ${SEO_JOB_QUALIFICATIONS.map((q) => `<a href="https://evalnium.com/jobs/qualification/${q.slug}">${escapeHtmlMeta(q.label)} Jobs</a>`).join(' · ')}</p>`;
        const browseByStateHtml = `<p style="font-size:13px;margin:0 0 16px;"><strong>Browse by State:</strong> ${SEO_JOB_STATES.map((s) => `<a href="https://evalnium.com/jobs/state/${s.slug}">${escapeHtmlMeta(s.label)}</a>`).join(' · ')}</p>`;
        examLinksHtml = `<h2>Latest Library &amp; Information Science Jobs, Traineeships &amp; Notifications</h2>${browseByQualHtml}${browseByStateHtml}<ul>${publishedJobs
          .map((j) => {
            const url = `https://evalnium.com/jobs/${encodeURIComponent(j.slug || j.id)}`;
            return `<li><a href="${escapeHtmlMeta(url)}">${escapeHtmlMeta(j.title)} — ${escapeHtmlMeta(j.organization)}</a> (${escapeHtmlMeta(j.location || j.state || 'India')})${j.last_date ? ` · Last Date: ${escapeHtmlMeta(j.last_date)}` : ''}</li>`;
          })
          .join('')}</ul>`;

        extraJsonLd = {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'ItemList',
              'name': 'Evalnium LIS Jobs, Traineeships & Notifications',
              'itemListElement': publishedJobs.map((j, idx) => ({
                '@type': 'ListItem',
                'position': idx + 1,
                'name': `${j.title} — ${j.organization}`,
                'url': `https://evalnium.com/jobs/${encodeURIComponent(j.slug || j.id)}`
              }))
            },
            EEAT_REVIEWER_PERSON_JSONLD
          ]
        };
      }
    } else if (reqPath === '/doubts') {
      const [doubtRows] = await pool.query(
        `SELECT d.id, d.quiz_id, d.question_id, d.user_name, d.role, d.comment, d.created_at,
                z.title AS quiz_title, q.question_english, q.question_text
         FROM question_discussions d
         LEFT JOIN quizzes z ON z.id = d.quiz_id
         LEFT JOIN questions q ON q.id = d.question_id
         ORDER BY d.created_at DESC
         LIMIT 25`
      );
      if (doubtRows.length > 0) {
        examLinksHtml = `<h2>Recent Library &amp; Information Science Student Doubts &amp; Official Admin Solutions</h2><section>${doubtRows
          .map((d) => {
            const qStem = String(d.question_english || d.question_text || d.quiz_title || 'LIS Question Discussion').slice(0, 260);
            const authorLabel = d.role === 'admin' ? 'Official Evalnium Admin Team' : (d.user_name || 'LIS Aspirant');
            return `<article style="margin-bottom:16px;padding:12px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;"><h3 style="font-size:15px;margin:0 0 6px;">${escapeHtmlMeta(qStem)}</h3><p style="font-size:13px;color:#334155;margin:0 0 4px;"><strong>${escapeHtmlMeta(authorLabel)}:</strong> ${escapeHtmlMeta(String(d.comment || '').slice(0, 600))}</p><small style="color:#64748b;">Paper: ${escapeHtmlMeta(d.quiz_title || 'LIS Mock Test')}</small></article>`;
          })
          .join('')}</section>`;
        extraJsonLd = {
          '@context': 'https://schema.org',
          '@type': 'QAPage',
          'mainEntity': {
            '@type': 'Question',
            'name': String(doubtRows[0].question_english || doubtRows[0].question_text || 'LIS Exam Question Doubt').slice(0, 200),
            'answerCount': doubtRows.length,
            'suggestedAnswer': doubtRows.slice(0, 5).map((d) => ({
              '@type': 'Answer',
              'text': String(d.comment || '').slice(0, 500),
              'author': { '@type': 'Person', 'name': d.role === 'admin' ? 'Evalnium Admin Team' : (d.user_name || 'LIS Candidate') }
            }))
          }
        };
      }
    } else if (reqPath === '/tools' || reqPath.startsWith('/tools/')) {
      examLinksHtml = `
        <section>
          <h2>Free Library &amp; Information Science (LIS) Utilities on Evalnium</h2>
          <ul>
            <li><a href="https://evalnium.com/tools/experience-calculator"><strong>Indian Govt LIS Experience &amp; DoPT Age-Relaxation Calculator</strong></a> — Multi-spell overlap-deducted service calculator by 7th CPC Pay Level (Trainee, Level 2–14, Academic Level 10–12) plus DoPT category age-relaxation check (UR, EWS, OBC-NCL +3 yrs, SC/ST +5 yrs, PwBD +10/+13/+15 yrs, Central Govt +5 yrs) for IIT, NIT, KVS, NVS, DSSSB &amp; Central University Librarian recruitment.</li>
            <li><a href="https://evalnium.com/tools/chrono-atlas"><strong>Interactive LIS Chrono Atlas &amp; 19 Indian Public Library Acts Table</strong></a> — Chronological table of all 19 Indian State/UT Public Library Acts (Madras 1948, Andhra Pradesh 1960, Karnataka 1965, Maharashtra 1967, West Bengal 1979, Manipur 1988, Kerala 1989, Haryana 1989, Mizoram 1993, Goa 1993, Gujarat 2001, Odisha 2001, Uttarakhand 2005, Rajasthan 2006, Uttar Pradesh 2006, Lakshadweep 2007, Bihar 2008, Chhattisgarh 2008, Arunachal Pradesh 2009) with Library Cess comparison, S.R. Ranganathan milestones, Classification/Cataloguing editions, Associations &amp; free UGC NET chronology drill.</li>
            <li><a href="https://evalnium.com/tools/marc-ddc-finder"><strong>MARC 21 Fields, DDC 23rd Edition &amp; Colon PMEST Finder</strong></a> — Searchable MARC 21 bibliographic tags (001, 008, 020 ISBN, 022 ISSN, 082 DDC, 100 Main Entry, 245 Title Statement, 260/264 Imprint, 300 Physical Description, 336/337/338 RDA Content/Media/Carrier, 650 Subject, 856 Electronic URL), complete DDC 23rd Edition Main Classes (000–999) + LIS 020–028 + 6 Auxiliary Tables (noting Table 7 discontinued in DDC 22), and Colon Classification PMEST indicator digits ( , ; : . ' ).</li>
            <li><a href="https://evalnium.com/tools/ugc-net-cutoff"><strong>UGC NET LIS (Code 59) Year-Wise Cutoff Reference Table</strong></a> — Historical NTA category-wise JRF &amp; Assistant Professor cutoff benchmarks (UR, EWS, OBC-NCL, SC, ST, PwBD) from 2020 to 2025 cycles plus an instant Mock Score vs Cutoff readiness calculator.</li>
          </ul>
          <h3>Quick Reference: 6 Indian States with Library Cess Provision</h3>
          <p>Out of 19 Indian State/UT Public Library Acts, only 6 states explicitly provide for a Library Cess: <strong>Tamil Nadu (Madras 1948)</strong>, <strong>Andhra Pradesh (1960)</strong>, <strong>Karnataka (1965)</strong>, <strong>Kerala (1989)</strong>, <strong>Haryana (1989)</strong>, and <strong>Goa (1993, excise surcharge)</strong>. Maharashtra (1967) was the first state act enacted without a library cess.</p>
          <h3>High-Yield MARC 21 Tags for UGC NET &amp; KVS Librarian</h3>
          <p><strong>020</strong> ISBN · <strong>022</strong> ISSN · <strong>082</strong> DDC Number · <strong>100</strong> Personal Author Main Entry · <strong>245</strong> Title &amp; Statement of Responsibility · <strong>264</strong> RDA Publication/Copyright · <strong>300</strong> Physical Description · <strong>336/337/338</strong> RDA Content/Media/Carrier · <strong>650</strong> Topical Subject (Ind2=0 LCSH, 2 MeSH) · <strong>856</strong> Electronic Location &amp; Access (URL).</p>
        </section>`;
      extraJsonLd = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebApplication',
            'name': meta.title,
            'url': canonicalUrl,
            'applicationCategory': 'EducationalApplication',
            'operatingSystem': 'All',
            'offers': { '@type': 'Offer', 'price': '0', 'priceCurrency': 'INR' },
            'description': meta.description,
          },
          {
            '@type': 'FAQPage',
            'mainEntity': [
              {
                '@type': 'Question',
                'name': 'Which Indian states levy a Library Cess under their Public Libraries Act?',
                'acceptedAnswer': { '@type': 'Answer', 'text': 'Six Indian states have a Library Cess provision: Tamil Nadu (Madras 1948), Andhra Pradesh (1960), Karnataka (1965), Kerala (1989), Haryana (1989), and Goa (1993). Maharashtra (1967) was the first state Public Libraries Act without a library cess.' }
              },
              {
                '@type': 'Question',
                'name': 'How many Auxiliary Tables are in DDC 23rd Edition?',
                'acceptedAnswer': { '@type': 'Answer', 'text': 'DDC 23rd Edition (2011) has 6 Auxiliary Tables (Table 1 Standard Subdivisions through Table 6 Languages). Table 7 (Groups of Persons) was discontinued in DDC 22nd Edition (2003).' }
              },
              {
                '@type': 'Question',
                'name': 'Which MARC 21 tags are used for ISBN, DDC number, Title, and URL?',
                'acceptedAnswer': { '@type': 'Answer', 'text': 'In MARC 21 Bibliographic format, 020 is ISBN, 022 is ISSN, 082 is DDC Classification Number, 245 is Title Statement, 264 is RDA Publication/Copyright, 336/337/338 are RDA Content/Media/Carrier types, and 856 is Electronic Location and Access (URL).' }
              }
            ]
          },
          EEAT_REVIEWER_PERSON_JSONLD
        ]
      };
    } else if (reqPath === '/terms') {
      examLinksHtml = `<h2>Terms &amp; Conditions</h2><p>Evalnium is an independent educational quiz and practice platform for Library &amp; Information Science (LIS) aspirants and is not affiliated with or endorsed by NTA, UGC, or any government examination authority. Accounts, mock tests, scorecards, rankings, and certificates are provided strictly for personal, non-commercial study and self-evaluation.</p>`;
    } else if (reqPath === '/privacy') {
      examLinksHtml = `<h2>Privacy Policy</h2><p>Evalnium collects learner profile details, practice attempt history, and essential security logs strictly to authenticate accounts, generate scorecards and rankings, and maintain platform reliability. Evalnium uses HTTP-only session cookies, hashes passwords with salt, never sells learner data to third parties, and never exposes private email or phone details on public leaderboards.</p>`;
    }

    const seoBodyHtml = `<main style="max-width:960px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;background:#f8fafc;"><header style="padding-bottom:12px;border-bottom:1px solid #e2e8f0;margin-bottom:16px;"><strong style="font-size:16px;">Evalnium</strong><nav style="margin-top:8px;font-size:13px;"><a href="https://evalnium.com/">Home</a> · <a href="https://evalnium.com/exams">LIS Mock Tests</a> · <a href="https://evalnium.com/topics">Topic-Wise LIS MCQs</a> · <a href="https://evalnium.com/tools">LIS Free Tools</a> · <a href="https://evalnium.com/jobs">LIS Jobs &amp; Vacancies</a> · <a href="https://evalnium.com/resources">LIS Syllabus &amp; Books</a> · <a href="https://evalnium.com/rankings">Rankings</a> · <a href="https://evalnium.com/doubts">Doubts Hub</a> · <a href="https://evalnium.com/about">About</a></nav></header><h1 style="font-size:22px;margin:0 0 8px;">${escapeHtmlMeta(meta.title)}</h1><p style="font-size:14px;color:#475569;margin:0 0 16px;">${escapeHtmlMeta(meta.description)}</p>${examLinksHtml}${EEAT_REVIEWER_HTML_BOX}</main>`;

    const html = renderSeoHtml({
      title: meta.title,
      description: meta.description,
      canonicalUrl,
      extraJsonLd,
      seoBodyHtml
    });

    if (!html) return next();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (err) {
    console.error('Error rendering route SEO HTML:', err);
    next();
  }
});

app.get('/jobs/state/:stateSlug', async (req, res, next) => {
  try {
    const rawSlug = String(req.params.stateSlug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
    const matched = SEO_JOB_STATES.find((s) => s.slug === rawSlug);
    const stateLabel = matched
      ? matched.label
      : rawSlug.split('-').filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    if (!stateLabel) return res.redirect(302, '/jobs');

    const [rows] = await pool.query(
      `SELECT id, slug, category, title, organization, location, state, qualification, pay_scale, last_date
       FROM lis_jobs
       WHERE is_published = 1
         AND (LOWER(COALESCE(state, '')) LIKE LOWER(?) OR LOWER(COALESCE(location, '')) LIKE LOWER(?) OR LOWER(COALESCE(state, '')) = 'all india')
       ORDER BY (LOWER(COALESCE(state, '')) LIKE LOWER(?)) DESC, created_at DESC
       LIMIT 40`,
      [`%${stateLabel}%`, `%${stateLabel}%`, `%${stateLabel}%`]
    );

    const canonicalUrl = `https://evalnium.com/jobs/state/${encodeURIComponent(matched ? matched.slug : rawSlug)}`;
    const title = `LIS & Librarian Jobs in ${stateLabel} (2026) — Latest Vacancies & Traineeships | Evalnium`;
    const description = `Latest Library & Information Science (LIS) jobs, Librarian vacancies, IIT/NIT Library Trainee internships, and recruitment notifications in ${stateLabel} & All India on Evalnium.`;
    const jobsListHtml = rows.length > 0
      ? `<ul>${rows.map((j) => `<li><a href="https://evalnium.com/jobs/${encodeURIComponent(j.slug || j.id)}"><strong>${escapeHtmlMeta(j.title)} — ${escapeHtmlMeta(j.organization)}</strong></a> (${escapeHtmlMeta(j.location || j.state || 'India')})${j.qualification ? ` · ${escapeHtmlMeta(j.qualification)}` : ''}${j.last_date ? ` · Last Date: ${escapeHtmlMeta(j.last_date)}` : ''}</li>`).join('')}</ul>`
      : `<p>Check back soon for new ${escapeHtmlMeta(stateLabel)} Librarian notifications, or <a href="https://evalnium.com/jobs">browse all active LIS vacancies across India</a>.</p>`;

    const otherStatesHtml = `<p style="font-size:13px;margin-top:16px;"><strong>Browse by State:</strong> ${SEO_JOB_STATES.map((s) => `<a href="https://evalnium.com/jobs/state/${s.slug}">${escapeHtmlMeta(s.label)}</a>`).join(' · ')}</p>`;
    const seoBodyHtml = `<main style="max-width:960px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;background:#f8fafc;"><nav style="font-size:13px;margin-bottom:12px;"><a href="https://evalnium.com/">Home</a> › <a href="https://evalnium.com/jobs">LIS Jobs</a> › ${escapeHtmlMeta(stateLabel)}</nav><h1 style="font-size:22px;margin:0 0 8px;">${escapeHtmlMeta(title)}</h1><p style="font-size:14px;color:#475569;margin:0 0 16px;">${escapeHtmlMeta(description)}</p>${jobsListHtml}${otherStatesHtml}${EEAT_REVIEWER_HTML_BOX}</main>`;

    const extraJsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'ItemList',
          'name': `LIS Jobs in ${stateLabel}`,
          'itemListElement': rows.slice(0, 25).map((j, idx) => ({
            '@type': 'ListItem',
            'position': idx + 1,
            'name': `${j.title} — ${j.organization}`,
            'url': `https://evalnium.com/jobs/${encodeURIComponent(j.slug || j.id)}`,
          })),
        },
        {
          '@type': 'BreadcrumbList',
          'itemListElement': [
            { '@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': 'https://evalnium.com/' },
            { '@type': 'ListItem', 'position': 2, 'name': 'LIS Jobs', 'item': 'https://evalnium.com/jobs' },
            { '@type': 'ListItem', 'position': 3, 'name': stateLabel, 'item': canonicalUrl },
          ],
        },
        EEAT_REVIEWER_PERSON_JSONLD,
      ],
    };

    const html = renderSeoHtml({ title, description, canonicalUrl, extraJsonLd, seoBodyHtml });
    if (!html) return next();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (err) {
    console.error('Error rendering /jobs/state/:stateSlug:', err);
    next();
  }
});

app.get('/jobs/qualification/:qualSlug', async (req, res, next) => {
  try {
    const rawSlug = String(req.params.qualSlug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
    const matched = SEO_JOB_QUALIFICATIONS.find((q) => q.slug === rawSlug);
    if (!matched) return res.redirect(302, '/jobs');

    const sqlFilter = matched.searchFull
      ? "CONCAT_WS(' ', COALESCE(qualification, ''), COALESCE(eligibility_details, ''), COALESCE(summary, ''), COALESCE(title, '')) REGEXP ?"
      : "COALESCE(qualification, '') REGEXP ?";

    const [rows] = await pool.query(
      `SELECT id, slug, category, title, organization, location, state, qualification, pay_scale, last_date
       FROM lis_jobs
       WHERE is_published = 1
         AND ${sqlFilter}
       ORDER BY created_at DESC
       LIMIT 40`,
      [matched.pattern]
    );

    const canonicalUrl = `https://evalnium.com/jobs/qualification/${encodeURIComponent(matched.slug)}`;
    const title = `${matched.title} (2026) | Evalnium LIS Jobs`;
    const description = `Verified ${matched.label} Library & Information Science vacancies, IIT/NIT traineeships, Central University, KVS/NVS/DSSSB recruitment notifications, and AI clause-by-clause eligibility checker on Evalnium.`;
    const jobsListHtml = rows.length > 0
      ? `<ul>${rows.map((j) => `<li><a href="https://evalnium.com/jobs/${encodeURIComponent(j.slug || j.id)}"><strong>${escapeHtmlMeta(j.title)} — ${escapeHtmlMeta(j.organization)}</strong></a> (${escapeHtmlMeta(j.location || j.state || 'India')})${j.qualification ? ` · ${escapeHtmlMeta(j.qualification)}` : ''}${j.last_date ? ` · Last Date: ${escapeHtmlMeta(j.last_date)}` : ''}</li>`).join('')}</ul>`
      : `<p>Check back soon for new ${escapeHtmlMeta(matched.label)} vacancies, or <a href="https://evalnium.com/jobs">browse all active LIS openings</a>.</p>`;

    const otherQualsHtml = `<p style="font-size:13px;margin-top:16px;"><strong>Browse by Qualification:</strong> ${SEO_JOB_QUALIFICATIONS.map((q) => `<a href="https://evalnium.com/jobs/qualification/${q.slug}">${escapeHtmlMeta(q.label)} Jobs</a>`).join(' · ')}</p>`;
    const seoBodyHtml = `<main style="max-width:960px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;background:#f8fafc;"><nav style="font-size:13px;margin-bottom:12px;"><a href="https://evalnium.com/">Home</a> › <a href="https://evalnium.com/jobs">LIS Jobs</a> › ${escapeHtmlMeta(matched.label)}</nav><h1 style="font-size:22px;margin:0 0 8px;">${escapeHtmlMeta(title)}</h1><p style="font-size:14px;color:#475569;margin:0 0 16px;">${escapeHtmlMeta(description)}</p>${jobsListHtml}${otherQualsHtml}${EEAT_REVIEWER_HTML_BOX}</main>`;

    const extraJsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'ItemList',
          'name': matched.title,
          'itemListElement': rows.slice(0, 25).map((j, idx) => ({
            '@type': 'ListItem',
            'position': idx + 1,
            'name': `${j.title} — ${j.organization}`,
            'url': `https://evalnium.com/jobs/${encodeURIComponent(j.slug || j.id)}`,
          })),
        },
        {
          '@type': 'BreadcrumbList',
          'itemListElement': [
            { '@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': 'https://evalnium.com/' },
            { '@type': 'ListItem', 'position': 2, 'name': 'LIS Jobs', 'item': 'https://evalnium.com/jobs' },
            { '@type': 'ListItem', 'position': 3, 'name': `${matched.label} Jobs`, 'item': canonicalUrl },
          ],
        },
        EEAT_REVIEWER_PERSON_JSONLD,
      ],
    };

    const html = renderSeoHtml({ title, description, canonicalUrl, extraJsonLd, seoBodyHtml });
    if (!html) return next();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (err) {
    console.error('Error rendering /jobs/qualification/:qualSlug:', err);
    next();
  }
});

app.get('/jobs/:identifier', async (req, res, next) => {
  try {
    const identifier = String(req.params.identifier || '').trim().slice(0, 220);
    const [rows] = await pool.query(
      'SELECT * FROM lis_jobs WHERE is_published = 1 AND (slug = ? OR id = ?) LIMIT 1',
      [identifier, identifier]
    );
    const indexPath = getIndexHtmlPath();
    if (!indexPath) return next();

    if (rows.length > 0) {
      const job = rows[0];
      const canonicalUrl = `https://evalnium.com/jobs/${encodeURIComponent(job.slug || job.id)}`;
      const pageTitle = `${job.title} at ${job.organization} | Evalnium LIS Jobs`;
      const descParts = [
        `${job.title} at ${job.organization}`,
        job.location || job.state ? `(${job.location || job.state})` : '',
        job.qualification ? `Qualification: ${job.qualification}` : '',
        job.pay_scale ? `Pay: ${job.pay_scale}` : '',
        job.last_date ? `Last Date: ${job.last_date}` : '',
      ].filter(Boolean);
      const pageDesc = `${descParts.join(' · ')}. Verified LIS recruitment & notification details on Evalnium.`.slice(0, 240);

      const [[catRow]] = await pool.query('SELECT schema_type FROM lis_job_categories WHERE slug = ? LIMIT 1', [job.category]);
      const schemaType = catRow?.schema_type || (job.category === 'conference_event' ? 'Event' : job.category === 'exam_admission' ? 'Notification' : 'JobPosting');

      let extraJsonLd = null;
      if (schemaType === 'Event') {
        extraJsonLd = {
          '@context': 'https://schema.org',
          '@type': 'Event',
          'name': job.title,
          'description': job.summary || pageDesc,
          'startDate': job.event_date || job.last_date || job.posted_date || getTodayISTDateStr(),
          'organizer': {
            '@type': 'Organization',
            'name': job.organization,
            'url': job.official_website_url || canonicalUrl,
          },
          'location': {
            '@type': 'Place',
            'name': job.organization,
            'address': {
              '@type': 'PostalAddress',
              'addressLocality': job.location || job.state || 'India',
              'addressRegion': job.state === 'International / Abroad' ? (job.country || 'International') : (job.state || 'India'),
              'addressCountry': job.state === 'International / Abroad' ? (job.country || 'International') : 'IN',
            },
          },
          'url': canonicalUrl,
        };
      } else if (schemaType === 'JobPosting') {
        const employmentType =
          job.category === 'trainee_internship'
            ? 'INTERN'
            : job.category === 'walkin_contract'
              ? 'CONTRACTOR'
              : 'FULL_TIME';
        extraJsonLd = {
          '@context': 'https://schema.org',
          '@type': 'JobPosting',
          'title': job.title,
          'description': [job.summary, job.eligibility_details, job.how_to_apply].filter(Boolean).join('\n\n') || pageDesc,
          'identifier': {
            '@type': 'PropertyValue',
            'name': job.organization || 'Evalnium',
            'value': job.advt_number || job.id,
          },
          'datePosted': job.posted_date || getTodayISTDateStr(),
          'validThrough': job.last_date ? `${job.last_date}T23:59:59+05:30` : undefined,
          'employmentType': employmentType,
          'directApply': Boolean(job.apply_url),
          'hiringOrganization': {
            '@type': 'Organization',
            'name': job.organization,
            'sameAs': job.official_website_url || undefined,
          },
          'jobLocation': {
            '@type': 'Place',
            'address': {
              '@type': 'PostalAddress',
              'addressLocality': job.location || job.state || 'India',
              'addressRegion': job.state === 'International / Abroad' ? (job.country || 'International') : (job.state || 'India'),
              'addressCountry': job.state === 'International / Abroad' ? (job.country || 'International') : 'IN',
            },
          },
          'applicantLocationRequirements': {
            '@type': 'Country',
            'name': job.state === 'International / Abroad' ? (job.country || 'International') : 'India',
          },
          'educationRequirements': job.qualification || undefined,
          'url': canonicalUrl,
        };
      }

      const seoBodyHtml = `<main style="max-width:960px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;background:#f8fafc;"><h1>${escapeHtmlMeta(job.title)} — ${escapeHtmlMeta(job.organization)}</h1><p>${escapeHtmlMeta(pageDesc)}</p><table><tr><th>Organization</th><td>${escapeHtmlMeta(job.organization)}</td></tr><tr><th>Location</th><td>${escapeHtmlMeta(job.location || job.state || 'India')}</td></tr><tr><th>Qualification</th><td>${escapeHtmlMeta(job.qualification || 'As per notification')}</td></tr><tr><th>Pay Scale</th><td>${escapeHtmlMeta(job.pay_scale || 'As per rules')}</td></tr>${job.appointment_period ? `<tr><th>Appointment Period</th><td>${escapeHtmlMeta(job.appointment_period)}</td></tr>` : ''}${job.selection_process ? `<tr><th>Selection Process</th><td>${escapeHtmlMeta(job.selection_process)}</td></tr>` : ''}<tr><th>Last Date</th><td>${escapeHtmlMeta(job.last_date || 'See notification')}</td></tr></table><p>${escapeHtmlMeta(job.summary || '')}</p><p>${escapeHtmlMeta(job.eligibility_details || '')}</p>${job.required_documents ? `<h2>Required Documents</h2><p>${escapeHtmlMeta(job.required_documents)}</p>` : ''}<p><a href="https://evalnium.com/jobs">Browse all LIS Jobs &amp; Notifications</a></p></main>`;

      const html = renderSeoHtml({
        title: pageTitle,
        description: pageDesc,
        canonicalUrl,
        extraJsonLd,
        seoBodyHtml,
      });
      if (!html) return next();
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(html);
    }
    return res.sendFile(indexPath);
  } catch (err) {
    console.error('Error rendering dynamic job SEO HTML:', err);
    next();
  }
});

app.get('/exam/:identifier', async (req, res, next) => {
  try {
    const identifier = req.params.identifier;
    const [quizRows] = await pool.query(
      `SELECT q.*, 
        (SELECT COUNT(*) FROM questions WHERE quiz_id = q.id) AS question_count 
       FROM quizzes q 
       WHERE q.id = ? OR q.slug = ? 
       LIMIT 1`,
      [identifier, identifier]
    );

    const indexPath = getIndexHtmlPath();
    if (!indexPath) {
      return next();
    }

    if (quizRows.length > 0) {
      const quiz = quizRows[0];
      const qCount = quiz.question_count || 0;
      const durationStr = Number(quiz.time_limit_minutes) > 0 ? `${quiz.time_limit_minutes} Mins` : 'Untimed';
      const examTitle = `${quiz.title} | Evalnium CBT Exam`;
      const examDesc = `${qCount} MCQs · ${durationStr} · Topic: ${quiz.topic || 'Library & Information Science'} · Official CBT Mock Assessment Practice on Evalnium`;
      const canonicalUrl = `https://evalnium.com/exam/${encodeURIComponent(quiz.slug || quiz.id)}`;

      // Pull top covered LIS subtopics + 3 non-spoiler sample preview questions so Googlebot sees 500-800+ substantive words (zero thin-content penalty!)
      const [examQRows] = await pool.query(
        'SELECT id, question_english, question_text, subtopic_tags FROM questions WHERE quiz_id = ? ORDER BY id ASC LIMIT 60',
        [quiz.id]
      );
      const subCounts = new Map();
      for (const r of examQRows) {
        if (!r.subtopic_tags) continue;
        for (const raw of String(r.subtopic_tags).split(',')) {
          const t = raw.trim();
          if (t.length >= 2) subCounts.set(t, (subCounts.get(t) || 0) + 1);
        }
      }
      const topExamSubs = Array.from(subCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10);
      const sampleQs = quiz.quiz_type === 'live_contest' ? [] : examQRows.slice(0, 3);
      let sampleOptionsMap = new Map();
      if (sampleQs.length > 0) {
        const [optRows] = await pool.query(
          'SELECT question_id, option_letter, option_text FROM options WHERE question_id IN (?) ORDER BY option_letter ASC',
          [sampleQs.map((x) => x.id)]
        );
        for (const o of optRows) {
          if (!sampleOptionsMap.has(o.question_id)) sampleOptionsMap.set(o.question_id, []);
          sampleOptionsMap.get(o.question_id).push(o);
        }
      }
      const passingText = Number(quiz.passing_percentage) > 0 ? `${quiz.passing_percentage}% qualifying cutoff` : 'Self-assessment practice mode (No cutoff)';
      const negText = Number(quiz.negative_marks) > 0 ? `-${quiz.negative_marks} negative marking per wrong answer` : 'No negative marking';

      // Inject Schema.org Quiz + FAQPage + BreadcrumbList JSON-LD for Google Rich Results & AI Citations
      const quizSchema = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Quiz',
            'name': quiz.title,
            'description': examDesc,
            'url': canonicalUrl,
            'inLanguage': ['en-IN', 'hi-IN'],
            'isAccessibleForFree': true,
            'learningResourceType': 'Practice test',
            'numberOfQuestions': Number(qCount) || 25,
            'about': {
              '@type': 'Thing',
              'name': quiz.topic || 'Library and Information Science'
            },
            'assesses': quiz.topic || 'Library and Information Science',
            'educationalLevel': 'Higher Education / UGC NET / KVS / NVS / SET / BLIS / MLIS',
            'timeRequired': Number(quiz.time_limit_minutes) > 0 ? `PT${quiz.time_limit_minutes}M` : undefined,
            'provider': {
              '@type': 'EducationalOrganization',
              'name': 'Evalnium',
              'url': 'https://evalnium.com/'
            }
          },
          {
            '@type': 'FAQPage',
            'mainEntity': [
              {
                '@type': 'Question',
                'name': `How many questions and how much time are in ${quiz.title}?`,
                'acceptedAnswer': {
                  '@type': 'Answer',
                  'text': `${quiz.title} contains ${Number(qCount)} multiple-choice questions (${durationStr}, ${passingText}, ${negText}) in NTA-style Bilingual (English & Hindi) CBT mode on Evalnium.`
                }
              },
              {
                '@type': 'Question',
                'name': `Is ${quiz.title} free to attempt with solutions and Mistake Notebook?`,
                'acceptedAnswer': {
                  '@type': 'Answer',
                  'text': 'Yes. Every CBT mock test on Evalnium is 100% free with instant scorecard, detailed explanations, Mistake Notebook auto-tracking, and AI weakness analysis.'
                }
              }
            ]
          },
          {
            '@type': 'BreadcrumbList',
            'itemListElement': [
              { '@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': 'https://evalnium.com/' },
              { '@type': 'ListItem', 'position': 2, 'name': 'LIS Mock Tests', 'item': 'https://evalnium.com/exams' },
              { '@type': 'ListItem', 'position': 3, 'name': quiz.title, 'item': canonicalUrl }
            ]
          }
        ]
      };

      const subtopicsListHtml = topExamSubs.length > 0
        ? `<h2>Key LIS Topics &amp; Subtopics Covered in This Paper</h2><ul>${topExamSubs.map(([t, c]) => `<li><a href="https://evalnium.com/topics/${encodeURIComponent(slugifySeoTopic(t))}">${escapeHtmlMeta(t)} MCQs</a> (${c} questions in this paper)</li>`).join('')}</ul>`
        : '';
      const sampleQsHtml = sampleQs.length > 0
        ? `<h2>Sample Preview Questions from ${escapeHtmlMeta(quiz.title)}</h2><ol>${sampleQs.map((sq) => {
            const opts = sampleOptionsMap.get(sq.id) || [];
            return `<li style="margin-bottom:12px;"><strong>${escapeHtmlMeta(sq.question_english || sq.question_text || '')}</strong>${opts.length ? `<ul>${opts.map((o) => `<li>(${escapeHtmlMeta(o.option_letter)}) ${escapeHtmlMeta(o.option_text)}</li>`).join('')}</ul>` : ''}</li>`;
          }).join('')}</ol>`
        : '';

      const seoBodyHtml = `<main style="max-width:960px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;background:#f8fafc;"><nav style="font-size:13px;margin-bottom:12px;"><a href="https://evalnium.com/">Home</a> › <a href="https://evalnium.com/exams">LIS Mock Tests</a> › ${escapeHtmlMeta(quiz.title)}</nav><h1>${escapeHtmlMeta(quiz.title)}</h1><p>${escapeHtmlMeta(quiz.description || examDesc)}</p><h2>Exam Pattern &amp; CBT Specifications</h2><table><tr><th>Subject / Exam Track</th><td>${escapeHtmlMeta(quiz.topic || 'Library & Information Science')}</td></tr><tr><th>Total Questions</th><td>${Number(qCount)} Objective MCQs</td></tr><tr><th>Duration</th><td>${escapeHtmlMeta(durationStr)}</td></tr><tr><th>Languages</th><td>Bilingual (English &amp; Hindi)</td></tr><tr><th>Passing Criteria</th><td>${escapeHtmlMeta(passingText)}</td></tr><tr><th>Marking Scheme</th><td>${escapeHtmlMeta(negText)}</td></tr></table>${subtopicsListHtml}${sampleQsHtml}<h2>About NTA-Style CBT Practice on Evalnium</h2><p>Evalnium mirrors the official National Testing Agency (NTA) UGC NET Computer-Based Test interface with question palette tracking, per-question time analytics, instant Mistake Notebook sync, and personalized LIS weakness diagnosis.</p><p><a href="https://evalnium.com/exams">Browse all LIS Mock Tests</a> · <a href="https://evalnium.com/topics">Browse 200+ Topic-Wise LIS MCQs</a> · <a href="https://evalnium.com/jobs">Latest LIS Jobs &amp; Vacancies</a></p></main>`;

      const html = renderSeoHtml({
        title: examTitle,
        description: examDesc,
        canonicalUrl,
        extraJsonLd: quizSchema,
        seoBodyHtml
      });

      if (!html) return next();
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(html);
    }

    return res.sendFile(indexPath);
  } catch (err) {
    console.error('Error rendering dynamic exam meta tags:', err);
    next();
  }
});

// =========================================================================
// PACK 2: PUBLIC SSR TOPIC-WISE LIS MCQ PAGES (/topics & /topics/:slug)
// Turns 2,187 MySQL LIS MCQs into 200+ High-Intent Google / AI Search Pages
// =========================================================================
function slugifySeoTopic(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
}

let seoSubtopicsCache = { fetchedAt: 0, items: [], bySlug: new Map() };
async function getSeoSubtopicsIndex(force = false) {
  if (!force && seoSubtopicsCache.items.length > 0 && Date.now() - seoSubtopicsCache.fetchedAt < 10 * 60 * 1000) {
    return seoSubtopicsCache;
  }
  const [rows] = await pool.query(
    `SELECT q.subtopic_tags
     FROM questions q
     INNER JOIN quizzes z ON z.id = q.quiz_id
     WHERE z.is_published = 1
       AND COALESCE(z.quiz_type, 'practice') != 'live_contest'
       AND q.subtopic_tags IS NOT NULL AND q.subtopic_tags != ''`
  );
  const counts = new Map();
  for (const r of rows) {
    for (const part of String(r.subtopic_tags).split(',')) {
      const label = part.trim();
      if (label.length < 2 || label.length > 80) continue;
      const slug = slugifySeoTopic(label);
      if (!slug || slug.length < 2) continue;
      const prev = counts.get(slug);
      if (prev) {
        prev.count += 1;
        if (label.length > prev.label.length && label.length <= 48) prev.label = label;
      } else {
        counts.set(slug, { slug, label, count: 1 });
      }
    }
  }
  // Keep top 200 highest-value topics with at least 4 MCQs so every page is genuinely substantive (no thin content!)
  const items = Array.from(counts.values())
    .filter((x) => x.count >= 4)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 200);
  const bySlug = new Map(items.map((x) => [x.slug, x]));
  seoSubtopicsCache = { fetchedAt: Date.now(), items, bySlug };
  return seoSubtopicsCache;
}

const TOPIC_PAGE_STYLES = `
  body{margin:0;background:#f5f6f8;color:#0f172a;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.55;-webkit-font-smoothing:antialiased}
  a{color:#1d4ed8;text-decoration:none}a:hover{text-decoration:underline}
  .topbar{background:#fff;border-bottom:1px solid #e2e8f0;position:sticky;top:0;z-index:20}
  .topbar-in{max-width:1024px;margin:0 auto;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
  .brand{font-weight:800;font-size:17px;color:#0f172a;letter-spacing:-0.02em}
  .nav{display:flex;gap:14px;font-size:13px;font-weight:600;flex-wrap:wrap}
  .nav a{color:#475569}.nav a:hover{color:#1d4ed8}
  .wrap{max-width:1024px;margin:0 auto;padding:20px 16px 56px}
  .crumb{font-size:12.5px;color:#64748b;margin-bottom:10px}
  .masthead{border-bottom:1px solid #e2e8f0;padding-bottom:16px;margin-bottom:20px}
  h1{font-size:24px;line-height:1.25;margin:0 0 8px;letter-spacing:-0.02em;color:#0f172a}
  .lead{font-size:14px;color:#475569;margin:0}
  .cta-bar{background:#fff;border:1px solid #bfdbfe;border-left:4px solid #1d4ed8;border-radius:12px;padding:16px;margin:18px 0 22px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
  .btn{display:inline-flex;align-items:center;gap:6px;background:#1d4ed8;color:#fff !important;font-weight:600;font-size:13.5px;padding:10px 16px;border-radius:8px;text-decoration:none !important}
  .btn:hover{background:#1e40af}
  .q-card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px 18px;margin-bottom:14px}
  .q-num{font-size:11.5px;font-weight:700;color:#1d4ed8;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:6px}
  .q-stem{font-size:15px;font-weight:600;color:#0f172a;margin:0 0 12px}
  .opts{list-style:none;padding:0;margin:0 0 12px;display:grid;gap:7px}
  .opts li{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:9px 12px;font-size:13.5px;color:#1e293b}
  details{border-top:1px solid #f1f5f9;padding-top:10px}
  summary{cursor:pointer;font-size:13px;font-weight:600;color:#1d4ed8;user-select:none}
  .ans-box{margin-top:10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:10px 12px;font-size:13.5px;color:#1e3a8a}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}
  .chip{display:flex;align-items:center;justify-content:space-between;gap:8px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:11px 14px;font-size:13.5px;font-weight:600;color:#0f172a}
  .chip:hover{border-color:#1d4ed8;color:#1d4ed8;text-decoration:none}
  .cnt{font-size:11.5px;font-family:ui-monospace,monospace;background:#f1f5f9;color:#475569;padding:2px 7px;border-radius:999px}
  .search-box{width:100%;max-width:420px;padding:10px 14px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px;margin:14px 0 18px;background:#fff;box-sizing:border-box}
  .lang-bar{display:inline-flex;gap:4px;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:8px;padding:3px;margin-top:12px}
  .lang-btn{border:none;background:transparent;color:#475569;font-size:12.5px;font-weight:600;padding:5px 10px;border-radius:6px;cursor:pointer}
  .lang-btn.active{background:#1d4ed8;color:#fff}
  .q-hi{font-size:14.5px;color:#334155;margin:6px 0 12px;padding-top:8px;border-top:1px dashed #e2e8f0;line-height:1.6}
  .hi-tag{display:inline-block;font-size:10.5px;font-weight:700;background:#fef3c7;color:#92400e;border:1px solid #fde68a;padding:1px 6px;border-radius:4px;margin-right:6px;vertical-align:middle}
  body[data-lang="en"] .only-hi{display:none}
  body[data-lang="hi"] .only-en{display:none}
  @media(max-width:640px){h1{font-size:20px}.q-card{padding:14px}}
`;

app.get('/topics', async (req, res, next) => {
  try {
    const idx = await getSeoSubtopicsIndex();
    const items = idx.items;
    const canonical = 'https://evalnium.com/topics';
    const title = '200+ Library & Information Science (LIS) Topic-Wise MCQs & PYQs | Evalnium';
    const desc = `Practice free topic-wise solved MCQs across ${items.length}+ LIS subtopics including S.R. Ranganathan, Five Laws, Colon Classification, DDC, MARC 21, Koha, DSpace, Research Methodology & UGC NET Paper 2 Code 59.`;
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      'name': 'Evalnium LIS Topic-Wise MCQ Directory',
      'numberOfItems': items.length,
      'itemListElement': items.slice(0, 100).map((it, i) => ({
        '@type': 'ListItem',
        'position': i + 1,
        'name': `${it.label} MCQs (${it.count} Questions)`,
        'url': `https://evalnium.com/topics/${encodeURIComponent(it.slug)}`
      }))
    };

    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtmlMeta(title)}</title><meta name="description" content="${escapeHtmlMeta(desc)}"><link rel="canonical" href="${canonical}"><meta name="robots" content="index, follow"><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet"><script type="application/ld+json">${JSON.stringify(jsonLd)}</script><style>${TOPIC_PAGE_STYLES}</style></head><body><header class="topbar"><div class="topbar-in"><a href="https://evalnium.com/" class="brand">Evalnium</a><nav class="nav"><a href="https://evalnium.com/exams">Mock Tests</a><a href="https://evalnium.com/topics" style="color:#1d4ed8">LIS Topics</a><a href="https://evalnium.com/jobs">LIS Jobs</a><a href="https://evalnium.com/resources">Syllabus &amp; Books</a><a href="https://evalnium.com/doubts">Doubts</a></nav></div></header><main class="wrap"><div class="crumb"><a href="https://evalnium.com/">Home</a> › LIS Topic-Wise MCQs</div><div class="masthead"><h1>Library &amp; Information Science Topic-Wise MCQs</h1><p class="lead">Open, zero-login solved MCQs &amp; UGC NET / KVS / NVS / DSSSB PYQs across ${items.length} LIS subtopics — built from Evalnium's verified question bank.</p></div><input id="ts" class="search-box" type="search" placeholder="Filter ${items.length} LIS topics (e.g. Ranganathan, MARC 21, DDC, Koha)..." oninput="var v=this.value.toLowerCase();document.querySelectorAll('.chip').forEach(function(el){el.style.display=el.textContent.toLowerCase().indexOf(v)>-1?'flex':'none'})"><div class="grid">${items.map((it) => `<a class="chip" href="https://evalnium.com/topics/${encodeURIComponent(it.slug)}"><span>${escapeHtmlMeta(it.label)}</span><span class="cnt">${it.count} Qs</span></a>`).join('')}</div></main></body></html>`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.send(html);
  } catch (err) {
    console.error('Error rendering /topics directory:', err);
    next();
  }
});

app.get('/topics/:slug', async (req, res, next) => {
  try {
    const slug = slugifySeoTopic(req.params.slug || '');
    const idx = await getSeoSubtopicsIndex();
    const matched = idx.bySlug.get(slug);
    if (!matched) {
      return res.redirect(302, '/topics');
    }

    const likeTerm = `%${matched.label}%`;
    const [qRows] = await pool.query(
      `SELECT q.id, q.question_english, q.question_text, q.question_hindi, q.correct_option_id,
              q.explanation_english, q.explanation, q.explanation_hindi, q.subtopic_tags, z.title AS quiz_title, z.slug AS quiz_slug
       FROM questions q
       INNER JOIN quizzes z ON z.id = q.quiz_id
       WHERE z.is_published = 1
         AND COALESCE(z.quiz_type, 'practice') != 'live_contest'
         AND (LOWER(COALESCE(q.subtopic_tags, '')) LIKE LOWER(?) OR LOWER(COALESCE(q.topic, '')) LIKE LOWER(?))
       ORDER BY CHAR_LENGTH(COALESCE(q.explanation_english, q.explanation, '')) DESC, q.id ASC
       LIMIT 12`,
      [likeTerm, likeTerm]
    );

    const optMap = new Map();
    if (qRows.length > 0) {
      const [optRows] = await pool.query(
        'SELECT question_id, option_letter, option_text FROM options WHERE question_id IN (?) ORDER BY option_letter ASC',
        [qRows.map((x) => x.id)]
      );
      for (const o of optRows) {
        if (!optMap.has(o.question_id)) optMap.set(o.question_id, []);
        optMap.get(o.question_id).push(o);
      }
    }

    const hindiCount = qRows.filter((q) => String(q.question_hindi || '').trim().length > 4).length;
    const canonical = `https://evalnium.com/topics/${encodeURIComponent(matched.slug)}`;
    const title = `${matched.label} MCQs with Answers (English & Hindi · ${matched.count} PYQs) | Evalnium LIS`;
    const desc = `Practice ${matched.count} verified ${matched.label} multiple-choice questions with answers & explanations in English and Hindi (पुस्तकालय विज्ञान MCQ हिंदी में) for UGC NET LIS (Code 59), KVS/NVS/DSSSB Librarian & State SET.`;
    const hindiIntro = `पुस्तकालय एवं सूचना विज्ञान (LIS) — ${matched.label} के ${matched.count} महत्वपूर्ण वस्तुनिष्ठ प्रश्न (MCQ) एवं व्याख्या सहित उत्तर: UGC NET पेपर-2 (Code 59), KVS, NVS, DSSSB, बिहार व राजस्थान लाइब्रेरियन परीक्षा के लिए।`;
    const related = idx.items.filter((x) => x.slug !== matched.slug).slice(0, 12);
    const uniqueQuizzes = Array.from(new Map(qRows.filter((q) => q.quiz_title).map((q) => [q.quiz_slug || q.quiz_title, { title: q.quiz_title, slug: q.quiz_slug }])).values()).slice(0, 5);

    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Quiz',
          'name': `${matched.label} MCQs & PYQs (Bilingual EN/HI)`,
          'description': desc,
          'url': canonical,
          'isAccessibleForFree': true,
          'inLanguage': ['en-IN', 'hi-IN'],
          'numberOfQuestions': matched.count,
          'about': { '@type': 'Thing', 'name': matched.label },
          'provider': { '@type': 'EducationalOrganization', 'name': 'Evalnium', 'url': 'https://evalnium.com/' }
        },
        {
          '@type': 'FAQPage',
          'mainEntity': [
            ...qRows.slice(0, 5).map((q) => {
              const opts = optMap.get(q.id) || [];
              const correctOpt = opts.find((o) => String(o.option_letter).toUpperCase() === String(q.correct_option_id || '').toUpperCase());
              const ansText = correctOpt ? `(${correctOpt.option_letter}) ${correctOpt.option_text}` : String(q.correct_option_id || 'See explanation');
              const exp = String(q.explanation_english || q.explanation || '').trim();
              return {
                '@type': 'Question',
                'name': String(q.question_english || q.question_text || '').slice(0, 300),
                'acceptedAnswer': {
                  '@type': 'Answer',
                  'text': exp ? `Correct Answer: ${ansText}. ${exp.slice(0, 600)}` : `Correct Answer: ${ansText}.`
                }
              };
            }),
            {
              '@type': 'Question',
              'name': `${matched.label} पुस्तकालय विज्ञान (LIS) के महत्वपूर्ण प्रश्न हिंदी और अंग्रेजी में कहाँ से अभ्यास करें?`,
              'acceptedAnswer': {
                '@type': 'Answer',
                'text': `Evalnium पर ${matched.label} के ${matched.count} प्रामाणिक पिछले वर्षों के प्रश्न (PYQs) और व्याख्या सहित उत्तर बिल्कुल मुफ्त (EN/HI द्विभाषी CBT मोड में) उपलब्ध हैं।`
              }
            }
          ]
        },
        {
          '@type': 'BreadcrumbList',
          'itemListElement': [
            { '@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': 'https://evalnium.com/' },
            { '@type': 'ListItem', 'position': 2, 'name': 'LIS Topic MCQs', 'item': 'https://evalnium.com/topics' },
            { '@type': 'ListItem', 'position': 3, 'name': matched.label, 'item': canonical }
          ]
        },
        EEAT_REVIEWER_PERSON_JSONLD
      ]
    };

    const qHtml = qRows.map((q, i) => {
      const opts = optMap.get(q.id) || [];
      const correctLetter = String(q.correct_option_id || '').trim().toUpperCase();
      const correctOpt = opts.find((o) => String(o.option_letter).toUpperCase() === correctLetter);
      const exp = String(q.explanation_english || q.explanation || '').trim();
      const qHi = String(q.question_hindi || '').trim();
      const expHi = String(q.explanation_hindi || '').trim();
      return `<article class="q-card"><div class="q-num">Question ${i + 1} · ${escapeHtmlMeta(q.quiz_title || 'LIS PYQ Bank')}</div><p class="q-stem${qHi ? ' only-en' : ''}">${escapeHtmlMeta(q.question_english || q.question_text || '')}</p>${qHi ? `<p class="q-hi only-hi" lang="hi"><span class="hi-tag">हिन्दी</span>${escapeHtmlMeta(qHi)}</p>` : ''}${opts.length ? `<ul class="opts">${opts.map((o) => `<li><strong>(${escapeHtmlMeta(o.option_letter)})</strong> ${escapeHtmlMeta(o.option_text)}</li>`).join('')}</ul>` : ''}<details><summary>View Correct Answer &amp; Explanation / सही उत्तर और व्याख्या देखें</summary><div class="ans-box"><strong>Answer: (${escapeHtmlMeta(correctLetter)})</strong> ${correctOpt ? escapeHtmlMeta(correctOpt.option_text) : ''}${exp ? `<p class="${expHi ? 'only-en' : ''}" style="margin:6px 0 0;color:#1e293b">${escapeHtmlMeta(exp)}</p>` : ''}${expHi ? `<p class="only-hi" lang="hi" style="margin:6px 0 0;color:#1e293b"><span class="hi-tag">हिन्दी व्याख्या</span>${escapeHtmlMeta(expHi)}</p>` : ''}</div></details></article>`;
    }).join('');

    const langToggleHtml = `<div class="lang-bar" role="group" aria-label="Language view"><button type="button" class="lang-btn active" onclick="setTopicLang('both',this)">EN + हिन्दी (Bilingual)</button><button type="button" class="lang-btn" onclick="setTopicLang('en',this)">English Only</button>${hindiCount > 0 ? `<button type="button" class="lang-btn" onclick="setTopicLang('hi',this)">हिन्दी (${hindiCount})</button>` : ''}</div>`;
    const langScript = `<script>function setTopicLang(m,b){document.body.setAttribute('data-lang',m);document.querySelectorAll('.lang-btn').forEach(function(x){x.classList.remove('active')});if(b)b.classList.add('active');}</script>`;

    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtmlMeta(title)}</title><meta name="description" content="${escapeHtmlMeta(desc)}"><link rel="canonical" href="${canonical}"><meta name="robots" content="index, follow"><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet"><script type="application/ld+json">${JSON.stringify(jsonLd)}</script><style>${TOPIC_PAGE_STYLES}</style></head><body data-lang="both"><header class="topbar"><div class="topbar-in"><a href="https://evalnium.com/" class="brand">Evalnium</a><nav class="nav"><a href="https://evalnium.com/exams">Mock Tests</a><a href="https://evalnium.com/pyq">Year-Wise PYQs</a><a href="https://evalnium.com/topics" style="color:#1d4ed8">LIS Topics</a><a href="https://evalnium.com/tools">LIS Tools</a><a href="https://evalnium.com/jobs">LIS Jobs</a><a href="https://evalnium.com/resources">Syllabus &amp; Books</a><a href="https://evalnium.com/doubts">Doubts</a></nav></div></header><main class="wrap"><div class="crumb"><a href="https://evalnium.com/">Home</a> › <a href="https://evalnium.com/topics">LIS Topic MCQs</a> › ${escapeHtmlMeta(matched.label)}</div><div class="masthead"><h1>${escapeHtmlMeta(matched.label)} — Important MCQs &amp; Solved PYQs (${matched.count} Qs)</h1><p class="lead">${escapeHtmlMeta(desc)}</p><p class="lead only-hi" lang="hi" style="margin-top:6px;color:#334155">${escapeHtmlMeta(hindiIntro)}</p>${langToggleHtml}</div><div class="cta-bar"><div><strong style="font-size:14.5px;display:block;margin-bottom:2px">Practice ${escapeHtmlMeta(matched.label)} in Timed NTA CBT Mode</strong><span style="font-size:12.5px;color:#475569">Auto-tracked Mistake Notebook, Bilingual EN/HI &amp; AI Weakness Diagnosis — 100% Free</span></div><a class="btn" href="https://evalnium.com/exams?topic=${encodeURIComponent(matched.label)}">Start Free CBT Practice →</a></div>${qHtml}${uniqueQuizzes.length ? `<section style="margin-top:24px"><h2 style="font-size:17px;margin:0 0 10px">Full Mock Tests Featuring ${escapeHtmlMeta(matched.label)}</h2><div class="grid">${uniqueQuizzes.map((qz) => `<a class="chip" href="https://evalnium.com/exam/${encodeURIComponent(qz.slug || '')}"><span>${escapeHtmlMeta(qz.title)}</span><span class="cnt">CBT →</span></a>`).join('')}</div></section>` : ''}<section style="margin-top:28px"><h2 style="font-size:17px;margin:0 0 10px">Explore More High-Weightage LIS Topics</h2><div class="grid">${related.map((it) => `<a class="chip" href="https://evalnium.com/topics/${encodeURIComponent(it.slug)}"><span>${escapeHtmlMeta(it.label)}</span><span class="cnt">${it.count} Qs</span></a>`).join('')}</div></section>${EEAT_REVIEWER_HTML_BOX}</main>${langScript}</body></html>`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.send(html);
  } catch (err) {
    console.error('Error rendering /topics/:slug SEO page:', err);
    next();
  }
});

// =========================================================================
// YEAR-WISE PYQ HUB (/pyq & /pyq/:slug) — Programmatic SSR SEO + SPA Hydration
// =========================================================================
const SEO_PYQ_COLLECTIONS = [
  { slug: 'ugc-net-lis', label: 'UGC NET LIS (Code 59)', title: 'UGC NET Library & Information Science (Code 59) Solved PYQ Papers & Mock Tests', desc: 'Year-wise UGC NET Paper 2 Library & Information Science (Code 59) solved previous year question papers (2023–2026) and NTA-style full-length CBT mocks.', regex: /ugc\s*net|lis\s*pyq/i },
  { slug: '2026', label: '2026 Papers', title: '2026 UGC NET LIS & Librarian Previous Year Solved Papers (CBT)', desc: 'Attempt 2026 June UGC NET Library & Information Science (Code 59) solved previous year question papers in free NTA CBT mode with explanations.', regex: /\b2026\b/ },
  { slug: '2025', label: '2025 Papers', title: '2025 UGC NET LIS & Library Assistant Solved PYQ Papers (CBT)', desc: 'Attempt 2025 December UGC NET LIS and Library Assistant solved previous year papers with detailed answer keys and Mistake Notebook tracking.', regex: /\b2025\b/ },
  { slug: '2024', label: '2024 Papers', title: '2024 UGC NET Library & Information Science Solved PYQ Papers (CBT)', desc: 'Practice 2024 UGC NET Paper 2 Library Science solved PYQ papers in timed bilingual CBT format with instant accuracy & subtopic analytics.', regex: /\b2024\b/ },
  { slug: '2023', label: '2023 Papers', title: '2023 UGC NET LIS & Junior Library Information Assistant (JLIA) Solved Papers', desc: 'Practice 2023 UGC NET LIS and Junior Library Information Assistant (JLIA) previous year solved papers with official explanations.', regex: /\b2023\b/ },
  { slug: 'kvs-nvs-dsssb-librarian', label: 'Library Assistant & Recruitment PYQs', title: 'Library Assistant, JLIA, KVS, NVS & DSSSB Librarian Solved PYQ Papers', desc: 'Previous year question papers and recruitment mock tests for Library Assistant, Junior Library Information Assistant (JLIA), KVS, NVS, DSSSB & IIT/NIT Librarian exams.', regex: /library\s*assistant|jlia|kvs|nvs|dsssb|librarian|pyq\s*archive/i },
  { slug: 'topic-mastery-sets', label: 'Topic-Wise 100+ MCQ Papers', title: 'High-Weightage LIS Topic-Wise 100+ MCQ Practice Papers (Five Laws, Classification, Management)', desc: 'Deep topic-wise 90–100+ MCQ marathon sets covering Five Laws of Library Science, Classification Schemes & SKOS, Advanced LIS Management, and Communication.', regex: /top\s+\d+|5\s*laws|classification|management|communication/i },
];

async function fetchPublishedQuizzesWithCounts() {
  const [rows] = await pool.query(
    `SELECT z.id, z.slug, z.title, z.topic, z.category, z.time_limit_minutes, z.is_guest_demo, z.updated_at,
            COUNT(q.id) AS q_count
     FROM quizzes z
     LEFT JOIN questions q ON q.quiz_id = z.id
     WHERE z.is_published = 1
     GROUP BY z.id
     ORDER BY z.created_at DESC`
  );
  return rows;
}

app.get('/pyq', async (_req, res, next) => {
  try {
    const quizzes = await fetchPublishedQuizzesWithCounts();
    const canonicalUrl = 'https://evalnium.com/pyq';
    const title = 'Year-Wise LIS Previous Year Question (PYQ) Papers (2023–2026) — UGC NET, JLIA & Librarian | Evalnium';
    const description = `Attempt ${quizzes.length} free year-wise UGC NET Library & Information Science (Code 59), Library Assistant (2025), and JLIA (2023) solved PYQ papers and NTA CBT mock tests with bilingual EN/HI support.`;

    const collectionLinksHtml = `<p style="font-size:13px;margin:12px 0 18px;"><strong>Browse by Year &amp; Exam:</strong> ${SEO_PYQ_COLLECTIONS.map((c) => `<a href="https://evalnium.com/pyq/${c.slug}">${escapeHtmlMeta(c.label)}</a>`).join(' · ')}</p>`;
    const papersHtml = `<ul>${quizzes.map((q) => `<li><a href="https://evalnium.com/exam/${encodeURIComponent(q.slug || q.id)}"><strong>${escapeHtmlMeta(q.title)}</strong></a> — ${Number(q.q_count || 0)} MCQs · ${Number(q.time_limit_minutes || 60)} mins${q.is_guest_demo ? ' · Free Demo (No Login)' : ''}</li>`).join('')}</ul>`;
    const seoBodyHtml = `<main style="max-width:960px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;background:#f8fafc;"><nav style="font-size:13px;margin-bottom:12px;"><a href="https://evalnium.com/">Home</a> › <a href="https://evalnium.com/exams">Exams</a> › Year-Wise PYQ Hub</nav><h1 style="font-size:22px;margin:0 0 8px;">${escapeHtmlMeta(title)}</h1><p style="font-size:14px;color:#475569;margin:0 0 16px;">${escapeHtmlMeta(description)}</p>${collectionLinksHtml}${papersHtml}${EEAT_REVIEWER_HTML_BOX}</main>`;

    const extraJsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'CollectionPage',
          'name': title,
          'description': description,
          'url': canonicalUrl,
        },
        {
          '@type': 'ItemList',
          'name': 'Year-Wise LIS Previous Year Question Papers',
          'itemListElement': quizzes.slice(0, 35).map((q, idx) => ({
            '@type': 'ListItem',
            'position': idx + 1,
            'name': q.title,
            'url': `https://evalnium.com/exam/${encodeURIComponent(q.slug || q.id)}`,
          })),
        },
        {
          '@type': 'BreadcrumbList',
          'itemListElement': [
            { '@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': 'https://evalnium.com/' },
            { '@type': 'ListItem', 'position': 2, 'name': 'Year-Wise PYQ Hub', 'item': canonicalUrl },
          ],
        },
        EEAT_REVIEWER_PERSON_JSONLD,
      ],
    };

    const html = renderSeoHtml({ title, description, canonicalUrl, extraJsonLd, seoBodyHtml });
    if (!html) return next();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (err) {
    console.error('Error rendering /pyq hub:', err);
    next();
  }
});

app.get('/pyq/:slug', async (req, res, next) => {
  try {
    const rawSlug = String(req.params.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
    const col = SEO_PYQ_COLLECTIONS.find((c) => c.slug === rawSlug);
    if (!col) return res.redirect(302, '/pyq');

    const allQuizzes = await fetchPublishedQuizzesWithCounts();
    const matched = allQuizzes.filter((q) => col.regex.test(`${q.title || ''} ${q.category || ''} ${q.topic || ''}`));
    const list = matched.length > 0 ? matched : allQuizzes.slice(0, 12);

    const canonicalUrl = `https://evalnium.com/pyq/${encodeURIComponent(col.slug)}`;
    const title = `${col.title} | Evalnium`;
    const description = col.desc;

    const papersHtml = `<ul>${list.map((q) => `<li><a href="https://evalnium.com/exam/${encodeURIComponent(q.slug || q.id)}"><strong>${escapeHtmlMeta(q.title)}</strong></a> — ${Number(q.q_count || 0)} MCQs · ${Number(q.time_limit_minutes || 60)} mins</li>`).join('')}</ul>`;
    const otherLinksHtml = `<p style="font-size:13px;margin-top:16px;"><strong>Explore Other PYQ Archives:</strong> ${SEO_PYQ_COLLECTIONS.map((c) => `<a href="https://evalnium.com/pyq/${c.slug}">${escapeHtmlMeta(c.label)}</a>`).join(' · ')}</p>`;
    const seoBodyHtml = `<main style="max-width:960px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;background:#f8fafc;"><nav style="font-size:13px;margin-bottom:12px;"><a href="https://evalnium.com/">Home</a> › <a href="https://evalnium.com/pyq">Year-Wise PYQ Hub</a> › ${escapeHtmlMeta(col.label)}</nav><h1 style="font-size:22px;margin:0 0 8px;">${escapeHtmlMeta(title)}</h1><p style="font-size:14px;color:#475569;margin:0 0 16px;">${escapeHtmlMeta(description)}</p>${papersHtml}${otherLinksHtml}${EEAT_REVIEWER_HTML_BOX}</main>`;

    const extraJsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'ItemList',
          'name': col.title,
          'itemListElement': list.slice(0, 30).map((q, idx) => ({
            '@type': 'ListItem',
            'position': idx + 1,
            'name': q.title,
            'url': `https://evalnium.com/exam/${encodeURIComponent(q.slug || q.id)}`,
          })),
        },
        {
          '@type': 'BreadcrumbList',
          'itemListElement': [
            { '@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': 'https://evalnium.com/' },
            { '@type': 'ListItem', 'position': 2, 'name': 'Year-Wise PYQ Hub', 'item': 'https://evalnium.com/pyq' },
            { '@type': 'ListItem', 'position': 3, 'name': col.label, 'item': canonicalUrl },
          ],
        },
        EEAT_REVIEWER_PERSON_JSONLD,
      ],
    };

    const html = renderSeoHtml({ title, description, canonicalUrl, extraJsonLd, seoBodyHtml });
    if (!html) return next();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (err) {
    console.error('Error rendering /pyq/:slug:', err);
    next();
  }
});

// =========================================================================
// PACK 3 BACKEND: GUEST 5-Q FREE BANK-ONLY QUICK PREVIEW (Zero Login Friction!)
// + ADMIN 1-CLICK WEEKLY LIS JOBS & LIVE MOCK DIGEST EMAIL GENERATOR
// =========================================================================
app.get('/api/public/topic-sample', async (req, res) => {
  try {
    const rawTopic = String(req.query.topic || '').trim().slice(0, 100);
    const topicLabel = rawTopic || 'Library & Information Science';
    const likeTerm = rawTopic ? `%${rawTopic}%` : '%';

    let [rows] = await pool.query(
      `SELECT q.id, q.question_english, q.question_text, q.question_hindi, q.correct_option_id,
              q.explanation_english, q.explanation, q.explanation_hindi, q.topic, q.subtopic_tags,
              z.id AS quiz_id, z.title AS quiz_title
       FROM questions q
       INNER JOIN quizzes z ON z.id = q.quiz_id
       WHERE z.is_published = 1
         AND COALESCE(z.quiz_type, 'practice') != 'live_contest'
         AND (q.correct_option_id IS NOT NULL AND q.correct_option_id != '')
         AND (
           LOWER(COALESCE(q.subtopic_tags, '')) LIKE LOWER(?)
           OR LOWER(COALESCE(q.topic, '')) LIKE LOWER(?)
           OR LOWER(COALESCE(q.question_english, q.question_text, '')) LIKE LOWER(?)
         )
       ORDER BY RAND()
       LIMIT 5`,
      [likeTerm, likeTerm, likeTerm]
    );

    if (rows.length < 3 && rawTopic) {
      [rows] = await pool.query(
        `SELECT q.id, q.question_english, q.question_text, q.question_hindi, q.correct_option_id,
                q.explanation_english, q.explanation, q.explanation_hindi, q.topic, q.subtopic_tags,
                z.id AS quiz_id, z.title AS quiz_title
         FROM questions q
         INNER JOIN quizzes z ON z.id = q.quiz_id
         WHERE z.is_published = 1 AND COALESCE(z.quiz_type, 'practice') != 'live_contest'
           AND (q.correct_option_id IS NOT NULL AND q.correct_option_id != '')
         ORDER BY RAND()
         LIMIT 5`
      );
    }

    if (rows.length === 0) {
      return res.status(404).json({ error: 'No sample questions available right now.' });
    }

    const [optRows] = await pool.query(
      'SELECT question_id, option_letter, option_text FROM options WHERE question_id IN (?) ORDER BY option_letter ASC',
      [rows.map((r) => r.id)]
    );
    const optMap = new Map();
    for (const o of optRows) {
      if (!optMap.has(o.question_id)) optMap.set(o.question_id, []);
      optMap.get(o.question_id).push({ id: o.option_letter, text: o.option_text });
    }

    const questions = rows.map((r) => ({
      id: r.id,
      questionEnglish: r.question_english || r.question_text || '',
      questionHindi: r.question_hindi || null,
      options: optMap.get(r.id) || [],
      correctOptionId: String(r.correct_option_id || '').trim().toUpperCase(),
      explanationEnglish: r.explanation_english || r.explanation || 'Review standard LIS reference text for this concept.',
      explanationHindi: r.explanation_hindi || null,
      topic: r.subtopic_tags ? String(r.subtopic_tags).split(',')[0].trim() : (r.topic || topicLabel),
      source: 'bank',
      sourceQuizId: r.quiz_id,
      sourceQuizTitle: r.quiz_title || 'Evalnium LIS Bank',
    }));

    return res.json({
      topic: `${topicLabel} (Free 5-Q Preview)`,
      isGuestPreview: true,
      totalCount: questions.length,
      bankCount: questions.length,
      aiCount: 0,
      questions,
    });
  } catch (err) {
    console.error('Guest topic sample error:', err);
    return res.status(500).json({ error: 'Could not prepare free preview quiz.' });
  }
});

app.get('/api/admin/email/weekly-digest-draft', authenticateAdmin, async (_req, res) => {
  try {
    const [[jobs], [quizzes], [qotdRows]] = await Promise.all([
      pool.query(
        `SELECT id, slug, title, organization, location, state, last_date
         FROM lis_jobs
         WHERE is_published = 1 AND (last_date IS NULL OR last_date >= CURDATE())
         ORDER BY created_at DESC
         LIMIT 6`
      ),
      pool.query(
        `SELECT id, slug, title, topic, time_limit_minutes, quiz_type
         FROM quizzes
         WHERE is_published = 1
         ORDER BY created_at DESC
         LIMIT 4`
      ),
      pool.query(
        `SELECT question_english, topic
         FROM qotd_items
         WHERE is_active = 1
         ORDER BY scheduled_date DESC, display_order ASC
         LIMIT 1`
      ).catch(() => [[]]),
    ]);

    const dateLabel = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const title = `Weekly LIS Jobs & Mock Test Digest — ${dateLabel}`;
    const subject = `Evalnium Weekly LIS Digest (${dateLabel}): ${jobs.length} Active Vacancies + Free CBT Mocks`;
    const preheader = `${jobs.length} verified Librarian vacancies, ${quizzes.length} free NTA-style CBT mocks & today's QOTD`;

    const qotdTextRaw = qotdRows && qotdRows[0]
      ? String(qotdRows[0].question_english || '').trim()
      : '';

    const richBlocks = {
      type: 'weekly_digest',
      jobs: jobs.map((j) => ({
        id: j.id,
        slug: j.slug || j.id,
        title: j.title,
        organization: j.organization,
        location: j.location || '',
        state: j.state || '',
        last_date: j.last_date ? String(j.last_date).slice(0, 10) : '',
      })),
      quizzes: quizzes.map((q) => ({
        id: q.id,
        slug: q.slug || q.id,
        title: q.title,
        topic: q.topic || 'Library & Information Science',
        time_limit_minutes: Number(q.time_limit_minutes || 60),
      })),
      qotd: qotdTextRaw ? { question: qotdTextRaw.slice(0, 240), topic: qotdRows[0].topic || 'LIS' } : null,
    };

    const body = `Hello {{candidate_name}},\n\nHere is your weekly Library & Information Science preparation and career roundup from Evalnium. Click any vacancy below to check your clause-by-clause AI eligibility, or jump directly into a timed bilingual CBT mock test.`;

    return res.json({
      success: true,
      title,
      subject,
      preheader,
      body,
      cta_text: 'Explore 200+ Open Topic MCQs',
      cta_url: '/topics',
      richBlocks,
      jobsCount: jobs.length,
      quizzesCount: quizzes.length,
    });
  } catch (err) {
    console.error('Weekly digest draft error:', err);
    return res.status(500).json({ error: 'Could not build weekly digest draft.' });
  }
});

// Dynamic SEO Sitemap Endpoint (/sitemap.xml)
app.get('/sitemap.xml', async (req, res) => {
  try {
    const [publishedQuizzes] = await pool.query(
      'SELECT id, slug, updated_at FROM quizzes WHERE is_published = 1 ORDER BY updated_at DESC'
    );
    const [publishedJobs] = await pool.query(
      'SELECT id, slug, updated_at FROM lis_jobs WHERE is_published = 1 ORDER BY updated_at DESC LIMIT 500'
    );
    const seoTopics = await getSeoSubtopicsIndex().catch(() => ({ items: [] }));

    const staticRoutes = [
      { loc: 'https://evalnium.com/', changefreq: 'daily', priority: '1.0' },
      { loc: 'https://evalnium.com/exams', changefreq: 'daily', priority: '0.9' },
      { loc: 'https://evalnium.com/pyq', changefreq: 'weekly', priority: '0.95' },
      { loc: 'https://evalnium.com/topics', changefreq: 'daily', priority: '0.95' },
      { loc: 'https://evalnium.com/tools', changefreq: 'weekly', priority: '0.95' },
      { loc: 'https://evalnium.com/tools/experience-calculator', changefreq: 'monthly', priority: '0.9' },
      { loc: 'https://evalnium.com/tools/chrono-atlas', changefreq: 'monthly', priority: '0.9' },
      { loc: 'https://evalnium.com/tools/marc-ddc-finder', changefreq: 'monthly', priority: '0.9' },
      { loc: 'https://evalnium.com/tools/ugc-net-cutoff', changefreq: 'monthly', priority: '0.9' },
      { loc: 'https://evalnium.com/jobs', changefreq: 'daily', priority: '0.95' },
      { loc: 'https://evalnium.com/resources', changefreq: 'weekly', priority: '0.9' },
      { loc: 'https://evalnium.com/rankings', changefreq: 'hourly', priority: '0.9' },
      { loc: 'https://evalnium.com/doubts', changefreq: 'daily', priority: '0.8' },
      { loc: 'https://evalnium.com/about', changefreq: 'monthly', priority: '0.7' },
      { loc: 'https://evalnium.com/terms', changefreq: 'yearly', priority: '0.4' },
      { loc: 'https://evalnium.com/privacy', changefreq: 'yearly', priority: '0.4' },
    ];

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;

    const todayDate = new Date().toISOString().split('T')[0];
    for (const r of staticRoutes) {
      xml += `  <url>\n    <loc>${r.loc}</loc>\n    <lastmod>${todayDate}</lastmod>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n  </url>\n`;
    }

    for (const q of publishedQuizzes) {
      const slugOrId = q.slug || q.id;
      const modDate = q.updated_at ? new Date(q.updated_at).toISOString().split('T')[0] : todayDate;
      xml += `  <url>\n    <loc>https://evalnium.com/exam/${encodeURIComponent(slugOrId)}</loc>\n    <lastmod>${modDate}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.85</priority>\n  </url>\n`;
    }

    for (const j of publishedJobs) {
      const slugOrId = j.slug || j.id;
      const modDate = j.updated_at ? new Date(j.updated_at).toISOString().split('T')[0] : todayDate;
      xml += `  <url>\n    <loc>https://evalnium.com/jobs/${encodeURIComponent(slugOrId)}</loc>\n    <lastmod>${modDate}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.85</priority>\n  </url>\n`;
    }

    for (const st of SEO_JOB_STATES) {
      xml += `  <url>\n    <loc>https://evalnium.com/jobs/state/${encodeURIComponent(st.slug)}</loc>\n    <lastmod>${todayDate}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.82</priority>\n  </url>\n`;
    }

    for (const ql of SEO_JOB_QUALIFICATIONS) {
      xml += `  <url>\n    <loc>https://evalnium.com/jobs/qualification/${encodeURIComponent(ql.slug)}</loc>\n    <lastmod>${todayDate}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.82</priority>\n  </url>\n`;
    }

    for (const pyqCol of SEO_PYQ_COLLECTIONS) {
      xml += `  <url>\n    <loc>https://evalnium.com/pyq/${encodeURIComponent(pyqCol.slug)}</loc>\n    <lastmod>${todayDate}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.86</priority>\n  </url>\n`;
    }

    for (const t of (seoTopics.items || [])) {
      xml += `  <url>\n    <loc>https://evalnium.com/topics/${encodeURIComponent(t.slug)}</loc>\n    <lastmod>${todayDate}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>\n`;
    }

    xml += `</urlset>`;

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(xml);
  } catch (err) {
    console.error('Error generating dynamic sitemap:', err);
    res.sendFile(path.join(distPath, 'sitemap.xml'));
  }
});

// Lightweight DB & server healthcheck endpoint
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    return res.json({ ok: true, db: 'connected', initialized: dbInitialized });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      db: 'error',
      code: err.code || 'UNKNOWN',
      initialized: dbInitialized,
    });
  }
});

// Serve static client build if present (SPA fallback for direct routes like /exam/:id, /about, /rankings, etc.)
if (fs.existsSync(distPath)) {
  app.use('/assets', express.static(path.join(distPath, 'assets'), {
    maxAge: '1y',
    immutable: true,
  }));
  // Never serve index.html for missing /assets/* files (prevents MIME-type errors on stale chunks)
  app.use('/assets', (_req, res) => {
    res.status(404).type('text/plain').send('Asset not found');
  });
  app.use(express.static(distPath));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) {
      return res.sendFile(path.join(distPath, 'index.html'));
    }
    next();
  });
}

// JSON 404 fallback for unmatched /api/* routes
app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, error: 'API endpoint not found.' });
});

// Global Zero-Trust Error Sanitization Middleware (CWE-209)
app.use((err, req, res, next) => {
  console.error('[UNHANDLED RUNTIME EXCEPTION]', err);
  const isDev = process.env.NODE_ENV !== 'production';
  res.status(err.status || 500).json({
    success: false,
    error: isDev ? err.message : 'An internal processing error occurred. Telemetry has been logged.'
  });
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Evalnium MySQL Express Backend Server running on http://0.0.0.0:${PORT}`);
});

// Graceful shutdown: drain active HTTP connections and close MySQL pool cleanly on PM2 restart/stop
let isShuttingDown = false;
function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[SHUTDOWN] Received ${signal}. Closing HTTP server and MySQL pool...`);
  const forceTimer = setTimeout(() => {
    console.warn('[SHUTDOWN] Forced exit after 8s timeout.');
    process.exit(0);
  }, 8000);
  forceTimer.unref();
  server.close(async () => {
    try {
      if (pool) await pool.end();
    } catch { }
    process.exit(0);
  });
}
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Backward-compatibility redirector: Automatically forward any legacy port 5173 requests to port 5175
try {
  const legacyPortServer = http.createServer((req, res) => {
    const hostHeader = req.headers.host || '';
    const hostWithoutPort = hostHeader.split(':')[0] || 'localhost';
    res.writeHead(302, {
      'Location': `http://${hostWithoutPort}:5175${req.url}`,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
    });
    res.end();
  });
  legacyPortServer.listen(5173, '0.0.0.0', () => {
    console.log('🔄 Port 5173 Legacy Forwarder active -> automatically redirecting to http://0.0.0.0:5175');
  });
  legacyPortServer.on('error', (err) => {
    console.log('ℹ️ Port 5173 forwarder status:', err.message);
  });
} catch (e) {
  // Silent fallback
}
