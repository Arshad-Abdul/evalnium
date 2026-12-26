import React, { useEffect } from 'react';
import { X, ShieldCheck, FileText, ArrowLeft, Mail } from 'lucide-react';

export type LegalDocType = 'terms' | 'privacy';

interface LegalPolicyModalProps {
  docType: LegalDocType | null;
  onClose: () => void;
}

interface LegalPolicyPageProps {
  docType: LegalDocType;
  onNavigateToCatalog: () => void;
  onSwitchDoc: (docType: LegalDocType) => void;
}

const LegalPolicyBody: React.FC<{ isTerms: boolean }> = ({ isTerms }) =>
  isTerms ? (
    <>
      <section className="space-y-1.5">
        <h2 className="text-sm font-bold text-slate-900">1. Platform Purpose (LIS Practice Only)</h2>
        <p>
          Evalnium is an independent educational practice, mock-test, and self-assessment platform focused exclusively on Library &amp; Information Science (LIS) and related librarian competitive examinations (such as UGC NET, CUET, SET, KVS, NVS, DSSSB, and state librarian tests). Evalnium is strictly a learning and practice portal—it is not an official examination authority and is not affiliated with or endorsed by NTA, UGC, or any government or university body.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-sm font-bold text-slate-900">2. Account &amp; Registration Information</h2>
        <p>
          Learners should register using accurate profile details and verify their email address via OTP. Your account is intended for personal study and practice only; sharing login credentials, impersonating another learner, or creating multiple duplicate accounts to manipulate practice leaderboards is not permitted.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-sm font-bold text-slate-900">3. Fair Practice &amp; Academic Accuracy</h2>
        <p>
          Timed mock tests and practice challenges are designed to simulate real exam speed and accuracy. Using automated scripts, bots, content scrapers, or tampering with test timers and platform APIs is prohibited and may lead to attempt removal or account restriction. Practice questions and explanations are curated for educational preparation; while Evalnium strives for accuracy, minor typographical or answer-key variations may occur and are updated as reviewed.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-sm font-bold text-slate-900">4. Content Usage &amp; Intellectual Property</h2>
        <p>
          All mock test papers, MCQs, explanations, and study resources available on Evalnium are provided solely for your personal, non-commercial study and exam preparation. Copying, bulk downloading, republishing, or commercially redistributing platform questions or study materials without prior permission from Evalnium is not permitted.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-sm font-bold text-slate-900">5. Practice Scorecards, Rankings &amp; Certificates</h2>
        <p>
          Scorecards, leaderboard rankings, and completion certificates generated on Evalnium reflect your practice performance within this portal for self-evaluation and motivation only, and do not confer any academic degree, official qualification, or recruitment eligibility.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-sm font-bold text-slate-900">6. AI-Assisted Features &amp; Accuracy Disclaimer</h2>
        <p>
          Evalnium provides optional AI-assisted educational tools — including AI Question Explanations, 7-Day Study Plans, Revision Flashcards, Custom Topic Practice, AI Career Advisor &amp; Eligibility Matrix, and the AI Mock Interview Simulator — powered by Google Gemini / Vertex AI. All AI outputs are clearly labeled as AI-assisted study aids and may occasionally contain omissions or inaccuracies. Candidates must independently verify official recruitment eligibility, age relaxation rules, last dates, pay scales, and answer keys directly from the official recruitment notification PDF or NTA/UGC website. Evalnium is not liable for recruitment application outcomes or decisions made solely on AI-generated guidance.
        </p>
      </section>
    </>
  ) : (
    <>
      <section className="space-y-1.5">
        <h2 className="text-sm font-bold text-slate-900">1. Information We Collect</h2>
        <p>
          When you create an account or take practice tests on Evalnium, we collect the profile details you provide (name, verified email address, mobile number, city, candidate category, target exam goal, and optional institution/designation), your practice history (responses, scores, and time spent), and standard technical logs (such as browser/device type and IP address) used strictly for OTP/login security, preventing spam or automated abuse, and platform reliability.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-sm font-bold text-slate-900">2. How Your Information Is Used</h2>
        <p>
          Your information is used strictly to authenticate your account, personalize your Library &amp; Information Science practice experience, generate scorecards and rankings, issue practice certificates, maintain platform security, and deliver essential OTPs or practice test updates.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-bold text-slate-900">3. Cookies &amp; Local Storage</h2>
        <p>
          Evalnium uses minimal, strictly necessary cookies and browser storage — we do not use invasive third-party advertising trackers:
        </p>
        <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
          <div className="grid grid-cols-3 bg-slate-50 border-b border-slate-200 font-bold text-slate-800 px-3 py-2">
            <span>Cookie / Storage</span>
            <span>Purpose</span>
            <span>Retention</span>
          </div>
          <div className="divide-y divide-slate-100">
            <div className="grid grid-cols-3 px-3 py-2">
              <span className="font-mono text-slate-800">evalnium_session</span>
              <span>Signed HttpOnly authentication cookie</span>
              <span>Active session</span>
            </div>
            <div className="grid grid-cols-3 px-3 py-2">
              <span className="font-mono text-slate-800">evalnium_theme</span>
              <span>Light / Sepia / Dark reading preference</span>
              <span>Persistent (local)</span>
            </div>
            <div className="grid grid-cols-3 px-3 py-2">
              <span className="font-mono text-slate-800">localStorage drafts</span>
              <span>Auto-saves unfinished exams &amp; topic drills</span>
              <span>Cleared on submit / 24h</span>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-sm font-bold text-slate-900">4. Leaderboard Visibility</h2>
        <p>
          When you complete ranked practice tests, your display name, score, accuracy percentage, and time taken may appear to signed-in learners on the Rankings page. Private contact details such as your email address and mobile number are never displayed publicly on leaderboards.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-sm font-bold text-slate-900">5. AI Processing &amp; Third-Party Processors</h2>
        <p>
          When you explicitly invoke an optional AI feature (such as AI Career Advisor, Job Eligibility Matrix, Mock Interview, or Explain My Mistake), only the necessary prompt context (your selected qualification/profile parameters, question text, or exam performance summary) is transmitted securely to Google Gemini / Vertex AI to generate your response. We never sell learner data to third parties or advertisers.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-sm font-bold text-slate-900">6. Data Security, India DPDP Act 2023 &amp; Your Rights</h2>
        <p>
          Passwords are protected using salted cryptographic hashing and are never stored in plain text. In alignment with India&apos;s Digital Personal Data Protection (DPDP) Act, 2023, as a Data Principal you have the right to: (a) access and review your stored personal profile and exam history, (b) correct or update inaccurate details anytime from Edit Profile, and (c) request complete deletion of your account and associated personal data by writing to our Grievance &amp; Privacy Contact at <strong>evalniumlis@gmail.com</strong>. Valid deletion requests are processed within 7 working days.
        </p>
      </section>
    </>
  );

export const LegalPolicyPage: React.FC<LegalPolicyPageProps> = ({
  docType,
  onNavigateToCatalog,
  onSwitchDoc,
}) => {
  const isTerms = docType === 'terms';

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [docType]);

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onNavigateToCatalog}
            className="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            aria-label="Back to Examination Catalog"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
            {isTerms ? <FileText className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">
              {isTerms ? 'Terms & Conditions' : 'Privacy Policy'}
            </h1>
            <p className="text-xs text-slate-500">
              Evalnium LIS Practice Portal · Updated 2026
            </p>
          </div>
        </div>

        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-1 self-start sm:self-auto">
          <a
            href="/terms"
            onClick={(e) => { e.preventDefault(); onSwitchDoc('terms'); }}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              isTerms ? 'bg-white text-indigo-600 shadow-2xs border border-slate-200/80' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Terms
          </a>
          <a
            href="/privacy"
            onClick={(e) => { e.preventDefault(); onSwitchDoc('privacy'); }}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              !isTerms ? 'bg-white text-indigo-600 shadow-2xs border border-slate-200/80' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Privacy
          </a>
        </div>
      </div>

      <article className="bg-white border border-slate-200 rounded-xl p-4 sm:p-7 space-y-5 text-[13.5px] text-slate-700 leading-relaxed">
        <LegalPolicyBody isTerms={isTerms} />

        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
          <span>Questions regarding this policy? Reach out directly:</span>
          <a
            href="mailto:evalniumlis@gmail.com"
            className="inline-flex items-center gap-1.5 font-mono text-indigo-600 hover:text-indigo-700 font-semibold"
          >
            <Mail className="w-3.5 h-3.5" />
            evalniumlis@gmail.com
          </a>
        </div>
      </article>
    </div>
  );
};

export const LegalPolicyModal: React.FC<LegalPolicyModalProps> = ({ docType, onClose }) => {
  useEffect(() => {
    if (!docType) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [docType, onClose]);

  if (!docType) return null;

  const isTerms = docType === 'terms';

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-modal-title"
        className="bg-white max-w-2xl w-full max-h-[88dvh] sm:max-h-[90dvh] flex flex-col rounded-xl border border-slate-200 shadow-2xl overflow-hidden my-auto"
      >
        <div className="px-4 sm:px-5 py-3 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
              {isTerms ? <FileText className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
            </div>
            <div>
              <h2 id="legal-modal-title" className="text-sm sm:text-base font-bold text-slate-900">
                {isTerms ? 'Terms & Conditions' : 'Privacy Policy'}
              </h2>
              <p className="text-[11px] text-slate-500 font-mono">
                Evalnium LIS Practice Portal · Updated 2026
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-4 text-xs sm:text-[13px] text-slate-600 leading-relaxed">
          <LegalPolicyBody isTerms={isTerms} />
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
