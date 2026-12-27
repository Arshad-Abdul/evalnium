import React, { useEffect, useState } from 'react';
import { X, Send, ShieldCheck } from 'lucide-react';
import type { LisJobCategoryRecord } from '../../types/job';
import { toast } from '../../utils/feedback';

interface SubmitJobModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: LisJobCategoryRecord[];
  defaultName?: string;
  defaultEmail?: string;
}

export const SubmitJobModal: React.FC<SubmitJobModalProps> = ({
  isOpen,
  onClose,
  categories,
  defaultName = '',
  defaultEmail = '',
}) => {
  const [submitterName, setSubmitterName] = useState(defaultName);
  const [submitterEmail, setSubmitterEmail] = useState(defaultEmail);
  const [category, setCategory] = useState('govt_permanent');
  const [title, setTitle] = useState('');
  const [organization, setOrganization] = useState('');
  const [location, setLocation] = useState('');
  const [state, setState] = useState('');
  const [qualification, setQualification] = useState('');
  const [vacanciesCount, setVacanciesCount] = useState('');
  const [lastDate, setLastDate] = useState('');
  const [officialUrl, setOfficialUrl] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (defaultName && !submitterName) setSubmitterName(defaultName);
      if (defaultEmail && !submitterEmail) setSubmitterEmail(defaultEmail);
    }
  }, [isOpen, defaultName, defaultEmail]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submitterName.trim() || !submitterEmail.trim() || !title.trim() || !organization.trim()) {
      toast.warning('Please fill Name, Email, Post/Event Title, and Organization.');
      return;
    }
    if (!officialUrl.trim() && !pdfUrl.trim()) {
      toast.warning('Please include an official website link or Notification PDF URL (https://...).');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/jobs/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          submitterName: submitterName.trim(),
          submitterEmail: submitterEmail.trim(),
          category,
          title: title.trim(),
          organization: organization.trim(),
          location: location.trim(),
          state: state.trim(),
          qualification: qualification.trim(),
          vacanciesCount: vacanciesCount.trim(),
          lastDate: lastDate.trim(),
          officialUrl: officialUrl.trim(),
          pdfUrl: pdfUrl.trim(),
          notes: notes.trim(),
          website_hp: honeypot,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Could not submit listing.');
        return;
      }
      toast.success(data.message || 'Submitted for Admin verification!');
      setTitle('');
      setOrganization('');
      setLocation('');
      setState('');
      setQualification('');
      setVacanciesCount('');
      setLastDate('');
      setOfficialUrl('');
      setPdfUrl('');
      setNotes('');
      onClose();
    } catch {
      toast.error('Network error submitting listing. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="submit-job-modal-title"
      className="fixed inset-0 z-[110] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden my-auto max-h-[90dvh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3 id="submit-job-modal-title" className="text-base font-bold text-slate-900">
              Submit LIS Vacancy, Admit Card or Conference
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Help fellow LIS aspirants — every submission is verified by Admin before going live.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 overflow-y-auto text-xs">
          {/* Hidden Honeypot */}
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
            className="hidden"
            aria-hidden="true"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Your Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. Dr. Rakesh Kumar"
                value={submitterName}
                onChange={(e) => setSubmitterName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Your Email *</label>
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={submitterEmail}
                onChange={(e) => setSubmitterEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Listing Category *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {(categories.length > 0
                  ? categories
                  : [
                      { slug: 'govt_permanent', label: 'Permanent / Govt' },
                      { slug: 'trainee_internship', label: 'Trainee & Internships' },
                      { slug: 'admit_result', label: 'Admit Cards & Results' },
                      { slug: 'conference_event', label: 'Conferences & Events' },
                    ]
                ).map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Last Date / Event Date</label>
              <input
                type="date"
                value={lastDate}
                onChange={(e) => setLastDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Post / Notification / Event Title *</label>
            <input
              type="text"
              required
              placeholder="e.g. Library Trainee Recruitment 2026 / KVS Librarian Admit Card Out"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Organization / Institute *</label>
              <input
                type="text"
                required
                placeholder="e.g. IIT Bombay / NIT Trichy / KVS"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">City &amp; State</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="City"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
                />
                <input
                  type="text"
                  placeholder="State"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Qualification</label>
              <input
                type="text"
                placeholder="e.g. MLIS, BLIS, UGC NET"
                value={qualification}
                onChange={(e) => setQualification(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Vacancies / Posts</label>
              <input
                type="text"
                placeholder="e.g. 4 Posts"
                value={vacanciesCount}
                onChange={(e) => setVacanciesCount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Official Apply / Portal URL *</label>
              <input
                type="url"
                placeholder="https://institute.ac.in/careers..."
                value={officialUrl}
                onChange={(e) => setOfficialUrl(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 font-mono"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Official Notification PDF URL</label>
              <input
                type="url"
                placeholder="https://institute.ac.in/advt.pdf"
                value={pdfUrl}
                onChange={(e) => setPdfUrl(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Additional Details (Optional)</label>
            <textarea
              rows={2}
              placeholder="Pay level, walk-in date, age limit, or special instructions..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 resize-none"
            />
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" />
            <span>Your email is kept private for verification only and is never published publicly.</span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Submitting...' : 'Submit for Review'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
