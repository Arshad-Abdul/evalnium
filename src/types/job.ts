export type LisJobCategory =
  | 'govt_permanent'
  | 'trainee_internship'
  | 'walkin_contract'
  | 'school_private'
  | 'exam_admission'
  | 'conference_event';

export interface LisJob {
  id: string;
  slug: string;
  category: LisJobCategory;
  title: string;
  organization: string;
  organizationType: string;
  location: string;
  state: string;
  advtNumber: string;
  vacanciesCount: string;
  qualification: string;
  payScale: string;
  applicationFee: string;
  ageLimit: string;
  applicationMode: string;
  postedDate: string | null;
  lastDate: string | null;
  hardCopyLastDate: string | null;
  eventDate: string | null;
  summary: string;
  eligibilityDetails: string;
  howToApply: string;
  applyUrl: string;
  officialPdfUrl: string;
  officialWebsiteUrl: string;
  applicationFormUrl: string;
  linkedQuizId: string;
  isFeatured: boolean;
  isPublished: boolean;
  viewsCount: number;
  isExpired: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export const JOB_CATEGORY_META: Record<
  LisJobCategory,
  { label: string; shortLabel: string; dotClass: string; badgeClass: string }
> = {
  govt_permanent: {
    label: 'Permanent / Govt',
    shortLabel: 'Permanent',
    dotClass: 'bg-indigo-600',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
  },
  trainee_internship: {
    label: 'Trainee & Internships',
    shortLabel: 'Trainee',
    dotClass: 'bg-emerald-600',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  },
  walkin_contract: {
    label: 'Walk-in & Contract',
    shortLabel: 'Walk-in / Contract',
    dotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
  },
  school_private: {
    label: 'School & Private',
    shortLabel: 'School / Private',
    dotClass: 'bg-sky-600',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
  },
  exam_admission: {
    label: 'Exams & Admissions',
    shortLabel: 'Exam / Admission',
    dotClass: 'bg-violet-600',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/80',
  },
  conference_event: {
    label: 'Conferences & Events',
    shortLabel: 'Conference / Event',
    dotClass: 'bg-slate-600',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export const INDIAN_STATES_LIST = [
  'All India',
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

export function formatJobDateLabel(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dateStr;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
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

export function buildJobShareText(job: LisJob): string {
  const url = `https://evalnium.com/jobs/${encodeURIComponent(job.slug || job.id)}`;
  const lines = [
    `*${job.title}*`,
    `Organization: ${job.organization}${job.location ? ` (${job.location})` : ''}`,
    job.vacanciesCount ? `Posts: ${job.vacanciesCount}` : '',
    job.qualification ? `Qualification: ${job.qualification}` : '',
    job.payScale ? `Pay / Stipend: ${job.payScale}` : '',
    job.lastDate ? `Last Date: ${formatJobDateLabel(job.lastDate)}` : '',
    job.eventDate ? `Event / Walk-in Date: ${formatJobDateLabel(job.eventDate)}` : '',
    `Details & Official Links: ${url}`,
  ].filter(Boolean);
  return lines.join('\n');
}
