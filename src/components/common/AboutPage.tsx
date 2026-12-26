import React, { useRef } from 'react';
import {
  ArrowLeft,
  Mail,
  ExternalLink,
  FileUp,
  MessageSquarePlus,
  Check,
  ShieldCheck,
} from 'lucide-react';

interface AboutPageProps {
  onNavigateToCatalog: () => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ onNavigateToCatalog }) => {
  const modesRef = useRef<HTMLElement>(null);
  const scoringRef = useRef<HTMLElement>(null);
  const formatsRef = useRef<HTMLElement>(null);
  const fairPlayRef = useRef<HTMLElement>(null);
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
            <p className="hidden sm:block text-xs text-slate-500">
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
            Scoring
          </button>
          <button
            type="button"
            onClick={() => scrollTo(formatsRef)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-white hover:text-indigo-600 transition-colors cursor-pointer whitespace-nowrap"
          >
            Formats
          </button>
          <button
            type="button"
            onClick={() => scrollTo(fairPlayRef)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-white hover:text-indigo-600 transition-colors cursor-pointer whitespace-nowrap"
          >
            Fair Play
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

      {/* Overview, Exam Scope & Built By */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
          <div className="lg:col-span-8 space-y-3.5 text-[13.5px] text-slate-700 leading-relaxed">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
              Why Evalnium exists
            </h2>
            <p>
              Preparing for Library &amp; Information Science (LIS) competitive exams often means digging through scattered PDFs, broken answer keys, or generic quiz apps that do not reflect how real online exams work.
            </p>
            <p>
              <strong className="text-slate-900">Evalnium</strong> is an independent, free Mock Test &amp; Study Portal built for LIS students, scholars, and working professionals across India. It mirrors the exact interface, question navigation palette, and timing conditions of National Testing Agency (NTA) online exams—so you walk into the exam hall already comfortable with the format.
            </p>
          </div>

          <aside className="lg:col-span-4 rounded-xl bg-slate-50/80 border border-slate-200/80 p-4 sm:p-5 space-y-3 h-fit">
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
                <dt className="text-slate-500">Interface Style</dt>
                <dd className="font-medium text-slate-700 text-right">NTA-Style Exam Palette</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500">Student Access</dt>
                <dd className="font-semibold text-emerald-700 text-right">100% Free</dd>
              </div>
            </dl>
          </aside>
        </div>

        {/* Exam Coverage Breakdown */}
        <div className="pt-5 border-t border-slate-100 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Examinations &amp; Syllabus Covered
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-lg border border-slate-200/80 bg-slate-50/60 space-y-1">
              <span className="font-bold text-slate-900 block">UGC NET / JRF (Paper II)</span>
              <p className="text-slate-600 leading-relaxed">
                Information Sources, Knowledge Organization (DDC, UDC, CC), Library Automation &amp; Research Methodology.
              </p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200/80 bg-slate-50/60 space-y-1">
              <span className="font-bold text-slate-900 block">KVS / NVS / EMRS Librarians</span>
              <p className="text-slate-600 leading-relaxed">
                Direct school librarian recruitment papers covering library management and school administration.
              </p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200/80 bg-slate-50/60 space-y-1">
              <span className="font-bold text-slate-900 block">State SET &amp; PSC Exams</span>
              <p className="text-slate-600 leading-relaxed">
                State eligibility tests (MHSET, GSET, KSET, JKSET) and Public Service Commission librarian recruitments.
              </p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200/80 bg-slate-50/60 space-y-1">
              <span className="font-bold text-slate-900 block">Central Universities &amp; Labs</span>
              <p className="text-slate-600 leading-relaxed">
                DRDO, ISRO, CSIR, and Central University Library Professional Assistant &amp; Semi-Professional exams.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Exam Modes Comparison Table */}
      <section ref={modesRef} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 border-b border-slate-100 pb-3">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
            How Exam Modes Work
          </h2>
          <p className="text-xs text-slate-500">
            Timing, retake policy, and leaderboard rules across all 4 test modes
          </p>
        </div>

        <div className="overflow-x-auto -mx-5 sm:mx-0">
          <table className="w-full text-left text-xs text-slate-600 min-w-[700px]">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-2.5 pl-5 sm:pl-3 pr-3">Exam Mode</th>
                <th className="py-2.5 px-3">Availability &amp; Access</th>
                <th className="py-2.5 px-3">Attempt Policy</th>
                <th className="py-2.5 px-3">Rankings</th>
                <th className="py-2.5 pl-3 pr-5 sm:pr-3">Best For</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="hover:bg-slate-50/60 transition-colors">
                <td className="py-3 pl-5 sm:pl-3 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-indigo-500 shrink-0" />
                    24/7 Practice Exam
                  </span>
                </td>
                <td className="py-3 px-3">Immediate 24/7 access with no schedule restriction.</td>
                <td className="py-3 px-3">Unlimited retakes; every attempt is saved to history.</td>
                <td className="py-3 px-3 text-emerald-700 font-medium whitespace-nowrap">Public rankings</td>
                <td className="py-3 pl-3 pr-5 sm:pr-3">Evergreen PYQ revision and chapter-wise practice at your own pace.</td>
              </tr>
              <tr className="hover:bg-slate-50/60 transition-colors">
                <td className="py-3 pl-5 sm:pl-3 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                    Scheduled Daily Quiz
                  </span>
                </td>
                <td className="py-3 px-3">Live countdown until launch time; stays open 24/7 after unlock.</td>
                <td className="py-3 px-3">Unlimited retakes after initial unlock.</td>
                <td className="py-3 px-3 text-emerald-700 font-medium whitespace-nowrap">Public rankings</td>
                <td className="py-3 pl-3 pr-5 sm:pr-3">Daily practice series (such as 8:00 PM LIS tests) to build study discipline.</td>
              </tr>
              <tr className="hover:bg-slate-50/60 transition-colors">
                <td className="py-3 pl-5 sm:pl-3 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                    Strict Live Contest
                  </span>
                </td>
                <td className="py-3 px-3">Fixed start and closing window; auto-locks when time expires.</td>
                <td className="py-3 px-3 font-semibold text-amber-800">Single attempt only; no retakes.</td>
                <td className="py-3 px-3 text-emerald-700 font-medium whitespace-nowrap">One-shot rankings</td>
                <td className="py-3 pl-3 pr-5 sm:pr-3">All-India / state mock drives testing real exam-hall pressure and speed.</td>
              </tr>
              <tr className="hover:bg-slate-50/60 transition-colors">
                <td className="py-3 pl-5 sm:pl-3 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                    Practice Quiz (Unranked)
                  </span>
                </td>
                <td className="py-3 px-3">Immediate 24/7 access with unlimited trial runs.</td>
                <td className="py-3 px-3">Unlimited retakes with complete solutions on scorecard.</td>
                <td className="py-3 px-3 text-slate-500 whitespace-nowrap">Private (unranked)</td>
                <td className="py-3 pl-3 pr-5 sm:pr-3">Stress-free self-study where scores stay visible only to you.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Scoring & Negative Marking Calculations */}
      <section ref={scoringRef} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 border-b border-slate-100 pb-3">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
            Scoring Rules &amp; Negative Marking
          </h2>
          <p className="text-xs text-slate-500">
            Calculated strictly according to each exam&apos;s official marking scheme
          </p>
        </div>

        <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-lg font-mono text-xs text-slate-800 leading-relaxed">
          <strong className="text-slate-900">Formula:</strong> Final Marks = (Correct Answers × Marks per Question) − (Incorrect Answers × Negative Penalty)
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-lg border border-slate-200/80 bg-white space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900">No Negative Marking</span>
              <span className="font-mono font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-md text-[11px]">
                0.00
              </span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Standard for UGC NET Paper II and most SET exams. Wrong answers carry zero deduction, so attempting every question is recommended.
            </p>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200/80 bg-white space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900">1/4th Penalty</span>
              <span className="font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200/70 px-2 py-0.5 rounded-md text-[11px]">
                −0.25
              </span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Used in KVS, NVS, EMRS, and DSSSB Librarian papers. Every four incorrect responses cancel out one correct answer.
            </p>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200/80 bg-white space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900">1/3rd Penalty</span>
              <span className="font-mono font-semibold text-rose-700 bg-rose-50 border border-rose-200/70 px-2 py-0.5 rounded-md text-[11px]">
                −0.33
              </span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Standard for State PSC and Polytechnic exams (such as RPSC and MPPSC) where high accuracy matters most.
            </p>
          </div>
        </div>

        {/* Practical Calculation Example */}
        <div className="p-4 bg-slate-50/80 border border-slate-200/80 rounded-lg space-y-2.5">
          <span className="text-xs font-bold text-slate-900 block">
            Worked Example — 100 Questions Paper (−0.25 Penalty)
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-[11px]">
            <div className="bg-white p-2.5 rounded-lg border border-slate-200/80">
              <span className="text-slate-400 block text-[10px] uppercase">Correct</span>
              <span className="font-bold text-emerald-700 text-xs">70 (+70.0)</span>
            </div>
            <div className="bg-white p-2.5 rounded-lg border border-slate-200/80">
              <span className="text-slate-400 block text-[10px] uppercase">Incorrect</span>
              <span className="font-bold text-rose-700 text-xs">20 (−5.0)</span>
            </div>
            <div className="bg-white p-2.5 rounded-lg border border-slate-200/80">
              <span className="text-slate-400 block text-[10px] uppercase">Unattempted</span>
              <span className="font-bold text-slate-700 text-xs">10 (0.0)</span>
            </div>
            <div className="bg-white p-2.5 rounded-lg border border-indigo-200/80">
              <span className="text-indigo-500 block text-[10px] uppercase">Net Final Score</span>
              <span className="font-bold text-slate-950 text-xs">65.00 / 100 (65%)</span>
            </div>
          </div>
        </div>
      </section>

      {/* Question Formats & Fair Play (2-column split) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Supported Question Formats & Accessibility */}
        <section ref={formatsRef} className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
              Question Formats &amp; Accessibility
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Supports all major NTA-style LIS question patterns and study aids
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3 text-xs">
            <div className="flex items-start gap-2.5">
              <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
              <div>
                <strong className="text-slate-900 block">Single-Choice MCQ</strong>
                <p className="text-slate-600 leading-relaxed">Standard 4-option objective questions with one correct answer.</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
              <div>
                <strong className="text-slate-900 block">Assertion &amp; Reason (A/R)</strong>
                <p className="text-slate-600 leading-relaxed">Tests conceptual logic between Statement (A) and Reason (R).</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
              <div>
                <strong className="text-slate-900 block">Match List I with List II</strong>
                <p className="text-slate-600 leading-relaxed">Classification schemes, authors, laws, and committee pairing tables.</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
              <div>
                <strong className="text-slate-900 block">Chronological Sequencing</strong>
                <p className="text-slate-600 leading-relaxed">Ordering library acts, cataloguing codes, and standards by year.</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
              <div>
                <strong className="text-slate-900 block">Instant Bilingual Switch</strong>
                <p className="text-slate-600 leading-relaxed">1-click toggle between English, Hindi, and Dual side-by-side mode.</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
              <div>
                <strong className="text-slate-900 block">Text-to-Speech (TTS) Audio</strong>
                <p className="text-slate-600 leading-relaxed">Read Out Loud playback of questions and options for listening practice.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Proctoring & Fair Play */}
        <section ref={fairPlayRef} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="border-b border-slate-100 pb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
                Proctoring &amp; Fair Play
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Active during timed tests to keep rankings honest
              </p>
            </div>
            <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
          </div>

          <ul className="space-y-3 text-xs text-slate-600 leading-relaxed">
            <li className="p-3 rounded-lg bg-slate-50/80 border border-slate-200/70">
              <strong className="text-slate-900 block mb-0.5">Tab-Switch Monitoring</strong>
              Leaving the exam tab triggers an immediate warning. Crossing the paper&apos;s allowed limit automatically locks and submits the attempt.
            </li>
            <li className="p-3 rounded-lg bg-slate-50/80 border border-slate-200/70">
              <strong className="text-slate-900 block mb-0.5">Copy-Paste Protection</strong>
              Question stems and answer options cannot be copied while an exam is in progress.
            </li>
            <li className="p-3 rounded-lg bg-slate-50/80 border border-slate-200/70">
              <strong className="text-slate-900 block mb-0.5">Candidate Watermark</strong>
              Live papers display a subtle verification watermark to discourage unauthorized screen captures and redistribution.
            </li>
          </ul>
        </section>
      </div>

      {/* Contribute & Contact */}
      <section ref={contributeRef} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2.5">
            <h2 className="text-sm font-bold text-slate-900">
              Share Previous Year Question Papers
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Have a state librarian exam paper, university entrance test, or PYQ PDF? Share it with the Evalnium Team and we will convert it into an interactive mock test—either public for everyone or private for your study group.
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
