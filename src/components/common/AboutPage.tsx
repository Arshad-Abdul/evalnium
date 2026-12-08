import React, { useRef } from 'react';
import {
  ArrowLeft,
  Mail,
  ExternalLink,
  FileUp,
  MessageSquarePlus,
  Check,
} from 'lucide-react';

interface AboutPageProps {
  onNavigateToCatalog: () => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ onNavigateToCatalog }) => {
  const modesRef = useRef<HTMLElement>(null);
  const scoringRef = useRef<HTMLElement>(null);
  const contributeRef = useRef<HTMLElement>(null);

  const scrollTo = (ref: React.RefObject<HTMLElement | null>) => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="w-full space-y-5 pb-10 animate-in fade-in duration-150">
      {/* Unified Header Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onNavigateToCatalog}
            className="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            aria-label="Return to Examination Catalog"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">
              About Evalnium
            </h1>
            <p className="text-xs text-slate-500">
              Free Mock Test &amp; Study Portal for Library &amp; Information Science
            </p>
          </div>
        </div>

        <nav
          aria-label="About page sections"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-xs font-medium text-slate-600 shrink-0"
        >
          <button
            type="button"
            onClick={() => scrollTo(modesRef)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-white hover:text-indigo-600 transition-colors cursor-pointer whitespace-nowrap"
          >
            Exam Modes
          </button>
          <button
            type="button"
            onClick={() => scrollTo(scoringRef)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-white hover:text-indigo-600 transition-colors cursor-pointer whitespace-nowrap"
          >
            Scoring &amp; Rules
          </button>
          <button
            type="button"
            onClick={() => scrollTo(contributeRef)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-white hover:text-indigo-600 transition-colors cursor-pointer whitespace-nowrap"
          >
            Contribute
          </button>
        </nav>
      </div>

      {/* Overview & Built By */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
          <div className="lg:col-span-8 space-y-3.5 text-xs sm:text-[13.5px] text-slate-600 leading-relaxed">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
              Why Evalnium exists
            </h2>
            <p>
              Preparing for Library &amp; Information Science (LIS) competitive exams often means digging through scattered PDFs, broken answer keys, or generic quiz apps that do not reflect how real online exams work.
            </p>
            <p>
              <strong className="text-slate-900">Evalnium</strong> was built to give LIS students a clean, free, and distraction-free place to practice. Whether you are preparing for <strong className="text-slate-800">UGC NET / JRF (Paper II)</strong>, <strong className="text-slate-800">KVS, NVS &amp; EMRS Librarian</strong>, <strong className="text-slate-800">State SET / PSC</strong>, or <strong className="text-slate-800">Central University &amp; Research Lab</strong> recruitments, you can practice full-length papers, daily quizzes, and previous year questions under realistic exam timing.
            </p>
            <p>
              Every paper on the platform includes instant scorecards, question-wise review, bilingual English/Hindi support where available, and a community Doubts Hub so learners can verify tricky concepts together.
            </p>
          </div>

          <aside className="lg:col-span-4 rounded-xl bg-slate-50/80 border border-slate-200/80 p-4 sm:p-5 space-y-3.5 h-fit">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Portal Snapshot
            </h3>
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-200/70">
                <dt className="text-slate-500">Built by</dt>
                <dd className="font-semibold text-slate-900 text-right">Evalnium Team</dd>
              </div>
              <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-200/70">
                <dt className="text-slate-500">Subject Focus</dt>
                <dd className="font-semibold text-slate-900 text-right">Library &amp; Information Science</dd>
              </div>
              <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-200/70">
                <dt className="text-slate-500">Exams Covered</dt>
                <dd className="font-medium text-slate-700 text-right">UGC NET, KVS/NVS, SET, DSSSB, PSC</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500">Student Access</dt>
                <dd className="font-semibold text-emerald-700 text-right">100% Free</dd>
              </div>
            </dl>
          </aside>
        </div>
      </section>

      {/* Exam Modes */}
      <section ref={modesRef} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 border-b border-slate-100 pb-3">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
            How Exam Modes Work
          </h2>
          <p className="text-xs text-slate-500">
            Different papers follow different schedules and attempt limits
          </p>
        </div>

        <div className="overflow-x-auto -mx-5 sm:mx-0">
          <table className="w-full text-left text-xs text-slate-600 min-w-[600px]">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-2.5 pl-5 sm:pl-3 pr-3">Mode</th>
                <th className="py-2.5 px-3">Schedule</th>
                <th className="py-2.5 px-3">Attempts</th>
                <th className="py-2.5 pl-3 pr-5 sm:pr-3">Rankings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-3 pl-5 sm:pl-3 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-indigo-500 shrink-0" />
                    24/7 Mock Test
                  </span>
                </td>
                <td className="py-3 px-3">Always open for self-paced practice and PYQ revision.</td>
                <td className="py-3 px-3">Retakes allowed</td>
                <td className="py-3 pl-3 pr-5 sm:pr-3 text-emerald-700 font-medium">Ranked</td>
              </tr>
              <tr>
                <td className="py-3 pl-5 sm:pl-3 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                    Daily Scheduled Quiz
                  </span>
                </td>
                <td className="py-3 px-3">Unlocks at a fixed daily time and stays open afterwards.</td>
                <td className="py-3 px-3">Retakes allowed after unlock</td>
                <td className="py-3 pl-3 pr-5 sm:pr-3 text-emerald-700 font-medium">Ranked</td>
              </tr>
              <tr>
                <td className="py-3 pl-5 sm:pl-3 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                    Live Contest
                  </span>
                </td>
                <td className="py-3 px-3">Open only during the announced start and end window.</td>
                <td className="py-3 px-3 font-semibold text-slate-800">Single attempt only</td>
                <td className="py-3 pl-3 pr-5 sm:pr-3 text-emerald-700 font-medium">Ranked</td>
              </tr>
              <tr>
                <td className="py-3 pl-5 sm:pl-3 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                    Practice Quiz
                  </span>
                </td>
                <td className="py-3 px-3">Open anytime for quick revision with full answer review.</td>
                <td className="py-3 px-3">Unlimited</td>
                <td className="py-3 pl-3 pr-5 sm:pr-3 text-slate-500">Unranked (private)</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Scoring & Exam Experience */}
      <section ref={scoringRef} className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Scoring */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
              Marking &amp; Negative Scores
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Each paper displays its exact marking scheme before you begin.
            </p>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            <div className="py-2.5 flex items-start justify-between gap-4">
              <div>
                <span className="font-semibold text-slate-900 block">No Negative Marking</span>
                <span className="text-slate-500">UGC NET Paper II &amp; most SET exams</span>
              </div>
              <span className="font-mono font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-md shrink-0">
                0.00
              </span>
            </div>
            <div className="py-2.5 flex items-start justify-between gap-4">
              <div>
                <span className="font-semibold text-slate-900 block">One-Fourth Deduction</span>
                <span className="text-slate-500">KVS, NVS, EMRS &amp; DSSSB Librarian tests</span>
              </div>
              <span className="font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200/70 px-2 py-0.5 rounded-md shrink-0">
                −0.25
              </span>
            </div>
            <div className="py-2.5 flex items-start justify-between gap-4">
              <div>
                <span className="font-semibold text-slate-900 block">One-Third Deduction</span>
                <span className="text-slate-500">RPSC, MPPSC &amp; selected State PSC exams</span>
              </div>
              <span className="font-mono font-semibold text-rose-700 bg-rose-50 border border-rose-200/70 px-2 py-0.5 rounded-md shrink-0">
                −0.33
              </span>
            </div>
          </div>

          <p className="text-[11px] font-mono text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2.5 leading-relaxed">
            Example (−0.25 penalty): 70 correct (+70) and 20 wrong (−5) = <strong className="text-slate-900">65.00 net marks</strong>.
          </p>
        </div>

        {/* Question Formats & Fair Play */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
              Exam Interface &amp; Fair Practice
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Built to match real exam question patterns and keep rankings fair.
            </p>
          </div>

          <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
            <li className="flex items-start gap-2.5">
              <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
              <span>
                <strong className="text-slate-800">All NTA question formats:</strong> Single-choice MCQs, Assertion–Reason, Match List I &amp; II, Chronological ordering, and Reading Passages.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
              <span>
                <strong className="text-slate-800">Bilingual &amp; Audio support:</strong> Switch between English and Hindi mid-exam, or use Read Out Loud for listening practice.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
              <span>
                <strong className="text-slate-800">Fair timed attempts:</strong> Tab-switch warnings and copy restrictions stay active during timed exams so leaderboard scores stay genuine.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
              <span>
                <strong className="text-slate-800">Revision Bank:</strong> Bookmark tough questions during review to revisit them later from your saved bank.
              </span>
            </li>
          </ul>
        </div>
      </section>

      {/* Contribute & Contact */}
      <section ref={contributeRef} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2.5">
            <h2 className="text-sm font-bold text-slate-900">
              Share Previous Year Question Papers
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Have a state librarian exam paper, university entrance test, or PYQ PDF? Share it with the Evalnium Team and we will convert it into an interactive mock test for everyone—or keep it private for your study group.
            </p>
            <a
              href="https://forms.gle/VCGQKcT5yAuYNkrg6"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>Submit Previous Papers</span>
              <ExternalLink className="w-3 h-3 opacity-80" />
            </a>
          </div>

          <div className="space-y-2.5 md:border-l md:border-slate-100 md:pl-5">
            <h2 className="text-sm font-bold text-slate-900">
              Feedback &amp; Corrections
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Spotted an answer key typo, missing syllabus topic, or bug? Let us know—most improvements on Evalnium come directly from students using the portal every day.
            </p>
            <a
              href="https://forms.gle/r1K6pgTie8TaiyYG8"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold transition-colors"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>Share Platform Feedback</span>
              <ExternalLink className="w-3 h-3 opacity-80" />
            </a>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
          <span>Need help with your account or have a direct question?</span>
          <a
            href="mailto:evalniumlis@gmail.com"
            className="inline-flex items-center gap-1.5 font-mono font-semibold text-indigo-600 hover:text-indigo-700"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>evalniumlis@gmail.com</span>
          </a>
        </div>
      </section>
    </div>
  );
};
