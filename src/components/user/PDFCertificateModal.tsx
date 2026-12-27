import React, { useRef, useEffect } from 'react';
import { X, Download, Award, ShieldCheck, CheckCircle2 } from 'lucide-react';
import confetti from 'canvas-confetti';

interface PDFCertificateModalProps {
  isOpen: boolean;
  onClose: () => void;
  candidateName: string;
  quizTitle: string;
  topic: string;
  score: number;
  maxScore: number;
  percentage: number;
  date: string;
  attemptId: string;
}

export const PDFCertificateModal: React.FC<PDFCertificateModalProps> = ({
  isOpen,
  onClose,
  candidateName,
  quizTitle,
  topic,
  score,
  maxScore,
  percentage,
  date,
  attemptId,
}) => {
  const certificateRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 },
      });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDownloadPDF = async () => {
    if (!certificateRef.current) return;

    try {
      const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf'),
      ]);
      const canvas = await html2canvas(certificateRef.current, {
        scale: 2,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        logging: false,
        onclone: (clonedDoc) => {
          const allElements = clonedDoc.querySelectorAll('*');
          allElements.forEach((el) => {
            const computed = window.getComputedStyle(el);
            if (computed.color && computed.color.startsWith('rgb')) {
              (el as HTMLElement).style.color = computed.color;
            }
            if (computed.backgroundColor && computed.backgroundColor.startsWith('rgb') && computed.backgroundColor !== 'rgba(0, 0, 0, 0)') {
              (el as HTMLElement).style.backgroundColor = computed.backgroundColor;
            }
            if (computed.borderColor && computed.borderColor.startsWith('rgb')) {
              (el as HTMLElement).style.borderColor = computed.borderColor;
            }
          });
        },
      });

      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });

      pdf.addImage(imgData, 'PNG', 0, 0, 297, 210, undefined, 'FAST');
      pdf.save(`Evalnium_Merit_Certificate_${candidateName.replace(/\s+/g, '_')}.pdf`);
    } catch (err) {
      console.error('Failed to generate certificate PDF:', err);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
      <div className="bg-white max-w-4xl w-full rounded-xl border border-slate-200 shadow-2xl overflow-hidden space-y-4 my-auto animate-in fade-in duration-200">
        
        {/* Top Controls Header */}
        <div className="bg-slate-900 text-white px-3.5 sm:px-5 py-3 sm:py-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 sm:p-2 rounded-lg bg-slate-800 border border-slate-700 text-amber-400 shrink-0">
              <Award className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-bold tracking-wide">Evalnium Certificate of Completion</h3>
              <p className="text-[10px] sm:text-[11px] text-slate-400">Verified Practice Credential</p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPDF}
              className="px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Download PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded-lg bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700 transition-colors cursor-pointer"
              aria-label="Close certificate preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable / PDF Certificate Canvas Area */}
        <div className="p-3 sm:p-8 flex justify-start sm:justify-center bg-slate-100 overflow-x-auto">
          <div
            ref={certificateRef}
            className="w-[760px] sm:w-full max-w-[850px] shrink-0 bg-white border-[12px] border-slate-900 p-8 sm:p-12 rounded-2xl relative shadow-2xl text-center space-y-6 overflow-hidden"
            style={{
              backgroundColor: '#ffffff',
              borderColor: '#0f172a',
              color: '#0f172a',
              backgroundImage: 'radial-gradient(circle at 50% 50%, rgba(245, 243, 255, 0.5) 0%, rgba(255, 255, 255, 1) 100%)',
            }}
          >
            {/* Outer Gold Accent Border Frame */}
            <div className="absolute inset-2 border-2 border-amber-400/60 rounded-xl pointer-events-none" />
            <div className="absolute inset-3 border border-slate-200 rounded-lg pointer-events-none" />

            {/* Header Badge */}
            <div className="flex justify-center items-center gap-2 text-indigo-900 font-bold text-xs uppercase tracking-[3px]">
              <ShieldCheck className="w-4 h-4 text-amber-600" />
              <span>Evalnium Online Practice Portal</span>
            </div>

            {/* Title & Sub-heading */}
            <div>
              <h1 className="text-3xl sm:text-4xl font-serif font-black text-slate-900 tracking-tight uppercase">
                {percentage >= 60 ? 'Certificate of Merit' : 'Certificate of Completion'}
              </h1>
              <p className="text-xs text-amber-700 font-bold uppercase tracking-widest mt-1">
                Library &amp; Information Science (LIS) Practice Assessment
              </p>
            </div>

            <p className="text-xs text-slate-500 font-medium italic">This is to certify that</p>

            {/* Candidate Name */}
            <div className="py-2 border-b-2 border-slate-900 max-w-lg mx-auto">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-indigo-950 capitalize tracking-wide">
                {candidateName}
              </h2>
            </div>

            {/* Core Achievement Statement */}
            <p className="text-xs sm:text-[13px] text-slate-700 max-w-xl mx-auto leading-relaxed font-medium">
              has successfully appeared for and completed the online Computer-Based Practice Test{' '}
              <strong className="text-slate-900 font-bold">"{quizTitle}"</strong> on the Evalnium Assessment Portal, achieving a score of{' '}
              <strong className="text-emerald-700 font-extrabold">{score} / {maxScore} ({percentage.toFixed(1)}%)</strong> on {new Date(date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.
            </p>

            {/* Gold Seal & Verification Details Grid */}
            <div className="grid grid-cols-3 items-end pt-5 border-t border-slate-200/80 mt-5">
              
              {/* Left: Issue Date & Verification Code */}
              <div className="text-left space-y-1">
                <p className="text-[10px] text-slate-400 uppercase tracking-wider font-bold">Date of Issuance</p>
                <p className="text-xs font-bold text-slate-800">{new Date(date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</p>
                <p className="text-[9px] text-slate-400 font-mono mt-1">Cred ID: EV-{attemptId.slice(0, 10).toUpperCase()}</p>
              </div>

              {/* Center: Gold Embossed Stamp */}
              <div className="flex flex-col items-center justify-center">
                <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-amber-500 via-amber-400 to-amber-600 p-1 shadow-lg shadow-amber-500/30 flex items-center justify-center relative">
                  <div className="w-full h-full rounded-full border-2 border-dashed border-amber-100 flex flex-col items-center justify-center bg-amber-500 text-white p-2">
                    <ShieldCheck className="w-7 h-7 text-amber-100" />
                    <span className="text-[8px] font-black tracking-widest uppercase mt-0.5">VERIFIED</span>
                  </div>
                </div>
              </div>

              {/* Right: Signature & Issuing Body */}
              <div className="text-right space-y-1">
                <div className="font-serif italic text-xl font-bold text-slate-900 tracking-wider">Evalnium</div>
                <div className="w-28 h-0.5 bg-slate-900 ml-auto" />
                <p className="text-[10px] text-slate-700 uppercase font-bold tracking-wider">Evalnium Online Practice Portal</p>
                <p className="text-[9px] text-slate-500 font-medium">Academic Assessment &amp; Practice Cell</p>
              </div>

            </div>

            {/* Mandatory Regulatory / Educational Disclaimer */}
            <div className="pt-2 text-center border-t border-slate-100">
              <p className="text-[8px] sm:text-[9px] text-slate-400 font-medium leading-tight max-w-2xl mx-auto">
                This certificate is issued by Evalnium for self-assessment, practice motivation, and academic progress tracking only. It does not constitute an official government appointment or academic degree.
              </p>
            </div>

            {/* Bottom Verification Footer */}
            <div className="flex items-center justify-between text-[9px] text-slate-400 pt-1 font-medium">
              <span className="flex items-center space-x-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                <span>Authenticity Secured by Evalnium Server</span>
              </span>
              <span>evalnium.app/verify</span>
            </div>

          </div>
        </div>

      </div>
    </div>
  );
};
