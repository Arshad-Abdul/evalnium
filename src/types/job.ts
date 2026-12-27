export type LisJobCategory = string;

export interface PostBreakdownRow {
  label: string;
  count: string;
}

export interface FeeBreakdownRow {
  label: string;
  amount: string;
}

export interface LisJobCategoryRecord {
  slug: string;
  label: string;
  shortLabel: string;
  color: string;
  schemaType: 'JobPosting' | 'Event' | 'Notification';
  sortOrder: number;
  isSystem?: boolean;
}

export interface LisJob {
  id: string;
  slug: string;
  category: LisJobCategory;
  title: string;
  organization: string;
  organizationType: string;
  location: string;
  state: string;
  country?: string;
  advtNumber: string;
  vacanciesCount: string;
  postsBreakdown?: PostBreakdownRow[];
  qualification: string;
  payScale: string;
  applicationFee: string;
  feeBreakdown?: FeeBreakdownRow[];
  ageLimit: string;
  applicationMode: string;
  postedDate: string | null;
  lastDate: string | null;
  hardCopyLastDate: string | null;
  eventDate: string | null;
  summary: string;
  eligibilityDetails: string;
  howToApply: string;
  selectionProcess?: string;
  appointmentPeriod?: string;
  requiredDocuments?: string;
  applyUrl: string;
  officialPdfUrl: string;
  officialWebsiteUrl: string;
  applicationFormUrl: string;
  linkedQuizId: string;
  isFeatured: boolean;
  isPublished: boolean;
  viewsCount: number;
  clicksCount?: number;
  savedCount?: number;
  isExpired: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface JobInsightEvent {
  id: number;
  eventType: 'view' | 'click_apply' | 'click_pdf' | 'click_website' | 'click_form' | 'share' | 'save';
  userEmail: string;
  userName: string;
  userRole: string;
  device: string;
  ipAddress: string;
  createdAt: string;
}

export interface JobSavedByRow {
  userEmail: string;
  userName: string;
  createdAt: string;
}

export interface JobInsightsResponse {
  job: { id: string; title: string; organization: string };
  summary: {
    views: number;
    applyClicks: number;
    pdfClicks: number;
    websiteClicks: number;
    formClicks: number;
    shares: number;
    savedCount: number;
  };
  events: JobInsightEvent[];
  savedBy: JobSavedByRow[];
}

export const JOB_COLOR_STYLES: Record<string, { dotClass: string; badgeClass: string }> = {
  indigo: { dotClass: 'bg-indigo-600', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/80' },
  blue: { dotClass: 'bg-blue-600', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200/80' },
  sky: { dotClass: 'bg-sky-600', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80' },
  cyan: { dotClass: 'bg-cyan-600', badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200/80' },
  teal: { dotClass: 'bg-teal-600', badgeClass: 'bg-teal-50 text-teal-700 border-teal-200/80' },
  emerald: { dotClass: 'bg-emerald-600', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80' },
  green: { dotClass: 'bg-green-600', badgeClass: 'bg-green-50 text-green-800 border-green-200/80' },
  lime: { dotClass: 'bg-lime-600', badgeClass: 'bg-lime-50 text-lime-800 border-lime-200/80' },
  amber: { dotClass: 'bg-amber-500', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80' },
  orange: { dotClass: 'bg-orange-600', badgeClass: 'bg-orange-50 text-orange-800 border-orange-200/80' },
  red: { dotClass: 'bg-red-600', badgeClass: 'bg-red-50 text-red-700 border-red-200/80' },
  rose: { dotClass: 'bg-rose-600', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/80' },
  pink: { dotClass: 'bg-pink-600', badgeClass: 'bg-pink-50 text-pink-700 border-pink-200/80' },
  fuchsia: { dotClass: 'bg-fuchsia-600', badgeClass: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200/80' },
  purple: { dotClass: 'bg-purple-600', badgeClass: 'bg-purple-50 text-purple-700 border-purple-200/80' },
  violet: { dotClass: 'bg-violet-600', badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/80' },
  slate: { dotClass: 'bg-slate-600', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
};

export const SELECTION_PROCESS_OPTIONS = [
  'Written Test',
  'CBT Exam',
  'Interview',
  'Walk-in Interview',
  'Skill / Trade Test',
  'Document Verification',
  'Merit / Shortlisting',
  'Presentation / Demo',
];

export const APPOINTMENT_PERIOD_OPTIONS = [
  'Permanent / Regular',
  '1 Year (Contractual)',
  '1 Year (Extendable)',
  '2 Years (Contractual)',
  '6 Months',
  '11 Months',
  'Project Duration',
  'Deputation Basis',
];

export const REQUIRED_DOCUMENTS_PRESETS = [
  'Updated Resume / CV',
  'BLIS / MLIS Degree & Marksheets',
  '10th & 12th Certificates',
  'UGC NET / JRF / SET Certificate',
  'Experience Certificate(s)',
  'Category / Caste / EWS Certificate',
  'Photo ID Proof (Aadhaar / PAN)',
  'Passport-size Photographs',
  'NOC (if currently employed)',
];

export const DEFAULT_JOB_CATEGORIES: LisJobCategoryRecord[] = [
  { slug: 'govt_permanent', label: 'Permanent / Govt', shortLabel: 'Permanent', color: 'indigo', schemaType: 'JobPosting', sortOrder: 10, isSystem: true },
  { slug: 'trainee_internship', label: 'Trainee & Internships', shortLabel: 'Trainee', color: 'emerald', schemaType: 'JobPosting', sortOrder: 20, isSystem: true },
  { slug: 'walkin_contract', label: 'Walk-in & Contract', shortLabel: 'Walk-in / Contract', color: 'amber', schemaType: 'JobPosting', sortOrder: 30, isSystem: true },
  { slug: 'school_private', label: 'School & Private', shortLabel: 'School / Private', color: 'sky', schemaType: 'JobPosting', sortOrder: 40, isSystem: true },
  { slug: 'exam_admission', label: 'Exams & Admissions', shortLabel: 'Exam / Admission', color: 'violet', schemaType: 'Notification', sortOrder: 50, isSystem: true },
  { slug: 'admit_result', label: 'Admit Cards & Results', shortLabel: 'Admit / Result', color: 'rose', schemaType: 'Notification', sortOrder: 55, isSystem: true },
  { slug: 'conference_event', label: 'Conferences & Events', shortLabel: 'Conference / Event', color: 'slate', schemaType: 'Event', sortOrder: 60, isSystem: true },
];

export function resolveJobCategoryMeta(slug: string, categories: LisJobCategoryRecord[] = DEFAULT_JOB_CATEGORIES) {
  const found = categories.find((c) => c.slug === slug) || DEFAULT_JOB_CATEGORIES.find((c) => c.slug === slug);
  const style = JOB_COLOR_STYLES[found?.color || 'indigo'] || JOB_COLOR_STYLES.indigo;
  return {
    slug,
    label: found?.label || slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    shortLabel: found?.shortLabel || found?.label || slug,
    schemaType: found?.schemaType || 'JobPosting',
    dotClass: style.dotClass,
    badgeClass: style.badgeClass,
  };
}

export const INDIAN_STATES_LIST = [
  'All India',
  'International / Abroad',
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu & Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

export const QUALIFICATION_OPTIONS = [
  'BLIS',
  'MLIS',
  'UGC NET / SET',
  'PhD',
  'CLIS / Diploma',
];

export const APPLICATION_MODES = [
  'Online',
  'Offline / Post',
  'Online + Hard Copy',
  'Walk-in',
  'Email',
  'Deputation',
];

export const ORG_TYPES = [
  'IIT / NIT / IIM',
  'Central University',
  'State University',
  'International University / Body',
  'Research Lab (CSIR / DRDO / ISRO)',
  'School (KVS / NVS / EMRS / Private)',
  'Govt Ministry / PSC / UPSC',
  'Association / Conference Body',
];

export function formatJobDateLabel(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!m) return dateStr;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), m[4] ? Number(m[4]) : 0, m[5] ? Number(m[5]) : 0);
  if (isNaN(d.getTime())) return dateStr;
  const datePart = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  if (m[4] && m[5]) {
    const timePart = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
    return `${datePart}, ${timePart} IST`;
  }
  return datePart;
}

export function getDaysRemaining(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function isRecentlyPosted(postedDate?: string | null, createdAt?: string): boolean {
  const ref = createdAt || postedDate;
  if (!ref) return false;
  const ms = new Date(ref).getTime();
  if (isNaN(ms)) return false;
  return Date.now() - ms <= 48 * 60 * 60 * 1000 && Date.now() - ms >= -86400000;
}

export function buildJobShareText(job: LisJob): string {
  const url = `https://evalnium.com/jobs/${encodeURIComponent(job.slug || job.id)}`;
  const loc = [job.location, job.state === 'International / Abroad' ? job.country : job.state].filter(Boolean).join(', ');
  const lines = [
    `*${job.title}*`,
    `Organization: ${job.organization}${loc ? ` (${loc})` : ''}`,
    job.vacanciesCount ? `Posts: ${job.vacanciesCount}` : '',
    job.qualification ? `Qualification: ${job.qualification}` : '',
    job.payScale ? `Pay / Stipend: ${job.payScale}` : '',
    job.lastDate ? `Last Date: ${formatJobDateLabel(job.lastDate)}` : '',
    job.eventDate ? `Event / Walk-in Date: ${formatJobDateLabel(job.eventDate)}` : '',
    `Details & Official Links: ${url}`,
  ].filter(Boolean);
  return lines.join('\n');
}
