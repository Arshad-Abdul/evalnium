import React, { useState, useRef } from 'react';
import { Upload, FileText, FileSpreadsheet, FileCode, AlertTriangle, Sparkles, File, ArrowRight, Download, Copy, HelpCircle, X } from 'lucide-react';
import { parseCSV, parseMarkdown, parseDOCX, parsePlainText } from '../../utils/parsers';
import type { ParseResult } from '../../types/quiz';

interface QuizImporterProps {
  onParsedResult: (result: ParseResult, sourceName: string) => void;
}

export const QuizImporter: React.FC<QuizImporterProps> = ({ onParsedResult }) => {
  const [activeInputType, setActiveInputType] = useState<'file' | 'paste'>('file');
  const [pastedText, setPastedText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (file: File) => {
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const extension = file.name.split('.').pop()?.toLowerCase();
      let parseRes: ParseResult = { questions: [], errors: [] };

      if (extension === 'docx') {
        parseRes = await parseDOCX(file);
      } else {
        const text = await file.text();
        if (extension === 'csv') {
          parseRes = parseCSV(text);
        } else if (extension === 'md' || extension === 'markdown') {
          parseRes = parseMarkdown(text);
        } else if (extension === 'json') {
          try {
            const jsonObj = JSON.parse(text);
            if (Array.isArray(jsonObj.questions)) {
              parseRes = {
                title: jsonObj.title,
                topic: jsonObj.topic,
                questions: jsonObj.questions.map((q: any, i: number) => ({
                  tempId: `json_${i}`,
                  questionText: q.questionText || q.question || '',
                  options: Array.isArray(q.options) ? q.options : [],
                  correctOptionId: q.correctOptionId || q.answer || 'A',
                  explanation: q.explanation,
                  isValid: Boolean(q.questionText || q.question)
                })),
                errors: []
              };
            }
          } catch {
            // Fallthrough to cascading text parsers
          }
        }

        // Multi-Parser Cascading Fallback Strategy: If primary parser yields 0 questions, try other parsers!
        if (!parseRes.questions || parseRes.questions.length === 0) {
          parseRes = parseCSV(text);
        }
        if (!parseRes.questions || parseRes.questions.length === 0) {
          parseRes = parsePlainText(text);
        }
        if (!parseRes.questions || parseRes.questions.length === 0) {
          parseRes = parseMarkdown(text);
        }
      }

      if (!parseRes.questions || parseRes.questions.length === 0) {
        setErrorMsg('Could not detect any MCQs in this file. Click "Format Guide" below to see example templates.');
      } else {
        onParsedResult(parseRes, file.name);
      }
    } catch (err: any) {
      setErrorMsg(`Error reading file: ${err.message || 'Unknown error'}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePasteSubmit = () => {
    if (!pastedText.trim()) {
      setErrorMsg('Please paste quiz text or answer key first.');
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    setTimeout(() => {
      let parseRes: ParseResult = { questions: [], errors: [] };
      // 1. If pasted text has tabs (Excel copy-paste) or comma-separated lines, try CSV/TSV parser first!
      if (pastedText.includes('\t') || (pastedText.includes(',') && pastedText.split('\n').length > 1)) {
        parseRes = parseCSV(pastedText);
      }
      // 2. If no questions detected yet, try plain text parser (handles Q1. A) B) C) D) format)
      if (!parseRes.questions || parseRes.questions.length === 0) {
        parseRes = parsePlainText(pastedText);
      }
      // 3. Fallback to CSV parser if plain text also didn't match
      if (!parseRes.questions || parseRes.questions.length === 0) {
        parseRes = parseCSV(pastedText);
      }

      if (!parseRes.questions || parseRes.questions.length === 0) {
        setErrorMsg('No MCQs found in pasted text. Click "Format Guide" to see exact copy-paste examples.');
      } else {
        onParsedResult(parseRes, 'Pasted Text');
      }
      setIsProcessing(false);
    }, 200);
  };

  const triggerDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadSingleCSVTemplate = () => {
    const csvContent = `"Question","Option A","Option B","Option C","Option D","Correct Answer","Explanation"
"Who coined the term 'Bibliometrics' in 1969?","Paul Otlet","Alan Pritchard","S.R. Ranganathan","Vassily Nalimov","B","Alan Pritchard coined Bibliometrics in 1969."
"Which of the following are examples of post-coordinate indexing systems? (Select all that apply)","Zatocoding System","Cyclic Index","Batten Cards","NEPHIS","A, C","Zatocoding and Batten Cards are post-coordinate indexing systems; Cyclic Index and NEPHIS are pre-coordinate."
"Match LIST-I with LIST-II:
LIST-I (Periodical):
A. INIS Atomindex
B. Indian Science Abstracts
C. Indian Library Science Abstracts
D. Referativnyi Zhurnal
LIST-II (Year):
I. 1965
II. 1967
III. 1953
IV. 1970","A-I, B-III, C-IV, D-II","A-II, B-I, C-IV, D-III","A-IV, B-I, C-II, D-III","A-III, B-II, C-I, D-IV","C","INIS Atomindex (1970), Indian Science Abstracts (1965), ILSA (1967), and Referativnyi Zhurnal (1953)."
"Arrange the following stages of classifying books in proper order:
A. Determining specific subject of the book
B. Allotting class numbers
C. Assigning subject headings
D. Assigning book numbers","A, B, D, C","B, A, C, D","D, C, B, A","A, C, B, D","A","First determine specific subject (A), allot class number (B), assign book number (D), then assign subject headings (C)."
"Given below are two statements:
Statement I: Dewey Decimal Classification (DDC) is an enumerative classification scheme.
Statement II: Colon Classification (CC) is a freely faceted classification scheme.
In the light of the above statements, choose the most appropriate answer:","Both Statement I and Statement II are true","Both Statement I and Statement II are false","Statement I is true but Statement II is false","Statement I is false but Statement II is true","A","DDC is largely enumerative while Ranganathan's Colon Classification is freely faceted; hence both statements are true."
"Given below are two statements, one is labelled as Assertion (A) and the other is labelled as Reason (R):
Assertion (A): Open Access journals increase the visibility and citation impact of scholarly research.
Reason (R): Open Access removes subscription paywalls, allowing readers worldwide to read and cite articles freely.
In the light of the above statements, choose the correct answer:","Both (A) and (R) are true and (R) is the correct explanation of (A)","Both (A) and (R) are true but (R) is NOT the correct explanation of (A)","(A) is true but (R) is false","(A) is false but (R) is true","A","Removing paywalls directly expands global readership and citations, so (R) correctly explains (A)."
"Passage:
The Library Freedom Project is a partnership among librarians, technologists, and advocates aimed at teaching librarians about privacy rights and digital tools such as HTTPS and TOR to protect library patrons from surveillance.

Question: Who are the primary partners in the Library Freedom Project?","Publishers and Vendors","Librarians and Technologists","Telecom Providers","Search Engines","B","According to the passage, the Library Freedom Project is a partnership among librarians, technologists, and advocates."`;

    triggerDownload(csvContent, 'evalnium_all_question_types_sample.csv', 'text/csv;charset=utf-8;');
  };

  const handleDownloadBilingualCSVTemplate = () => {
    const csvContent = `"Question_Number","Question_English","Question_Hindi","Option_A","Option_B","Option_C","Option_D","Correct_Answer","Explanation_English","Explanation_Hindi"
"1","Who coined the term 'Bibliometrics' in 1969?","1969 में बिब्लियोमेट्रिक्स शब्द का प्रतिपादन किसने किया था?","Paul Otlet (पॉल ओटलेट)","Alan Pritchard (एलन प्रिचर्ड)","S.R. Ranganathan (एस.आर. रंगनाथन)","Vassily Nalimov (वसीली नलीमोव)","B","Alan Pritchard coined Bibliometrics in 1969.","एलन प्रिचर्ड ने 1969 में यह शब्द दिया।"
"2","Match LIST-I with LIST-II:
LIST-I (Law):
A. Bradford's Law
B. Lotka's Law
C. Zipf's Law
D. Ranganathan's Laws
LIST-II (Focus):
I. Author Productivity
II. Word Frequency
III. Journal Scattering
IV. Library Science Principles","सूची-I को सूची-II से सुमेलित कीजिए:
LIST-I (नियम):
A. ब्रैडफोर्ड का नियम
B. लोटका का नियम
C. ज़िफ़ का नियम
D. रंगनाथन के नियम
LIST-II (विषय):
I. लेखक उत्पादकता
II. शब्द आवृत्ति
III. पत्रिका बिखराव
IV. पुस्तकालय विज्ञान के सूत्र","A-III, B-I, C-II, D-IV","A-I, B-II, C-III, D-IV","A-II, B-III, C-I, D-IV","A-IV, B-I, C-II, D-III","A","Bradford (Scattering), Lotka (Author Productivity), Zipf (Word Frequency), Ranganathan (Library Science).","ब्रैडफोर्ड (बिखराव), लोटका (लेखक उत्पादकता), ज़िफ़ (शब्द आवृत्ति), रंगनाथन (पुस्तकालय विज्ञान)।"
"3","Given below are two statements:
Statement I: DDC was first published in 1876.
Statement II: Colon Classification was first published in 1933.","नीचे दो कथन दिए गए हैं:
कथन I: डीडीसी पहली बार 1876 में प्रकाशित हुआ था।
कथन II: कोलन क्लासिफिकेशन पहली बार 1933 में प्रकाशित हुआ था।","Both Statement I and II are true (दोनों कथन सत्य हैं)","Both Statement I and II are false (दोनों कथन असत्य हैं)","Statement I is true, II is false (कथन I सत्य, II असत्य)","Statement I is false, II is true (कथन I असत्य, II सत्य)","A","Both 1876 (DDC) and 1933 (CC) are historically correct.","1876 (डीडीसी) और 1933 (सीसी) दोनों सही हैं।"`;

    triggerDownload(csvContent, 'evalnium_bilingual_sample.csv', 'text/csv;charset=utf-8;');
  };

  const getAllTypesPlainSample = () => `Question 1
Who coined the term 'Bibliometrics' in 1969?
A) Paul Otlet
B) Alan Pritchard
C) S.R. Ranganathan
D) Vassily Nalimov
Answer: B
Explanation: Alan Pritchard coined Bibliometrics in 1969.

Question 2
Match LIST-I with LIST-II:
LIST-I (Periodical):
A. INIS Atomindex
B. Indian Science Abstracts
C. Indian Library Science Abstracts
D. Referativnyi Zhurnal
LIST-II (Year):
I. 1965
II. 1967
III. 1953
IV. 1970
A) A-I, B-III, C-IV, D-II
B) A-II, B-I, C-IV, D-III
C) A-IV, B-I, C-II, D-III
D) A-III, B-II, C-I, D-IV
Answer: C
Explanation: INIS Atomindex (1970), Indian Science Abstracts (1965), ILSA (1967), Referativnyi Zhurnal (1953).

Question 3
Arrange the following models of communication in chronological order:
A. Lasswell's Model
B. Gerbner's Model
C. Berlo's SMCR Model
D. Dance's Helical Model
A) A, B, C, D
B) B, A, C, D
C) A, C, B, D
D) D, C, B, A
Answer: A
Explanation: Lasswell (1948), Gerbner (1956), Berlo (1960), Dance (1967).

Question 4
Given below are two statements:
Statement I: Dewey Decimal Classification (DDC) is an enumerative classification scheme.
Statement II: Colon Classification (CC) is a freely faceted classification scheme.
In the light of the above statements, choose the correct answer:
A) Both Statement I and Statement II are true
B) Both Statement I and Statement II are false
C) Statement I is true but Statement II is false
D) Statement I is false but Statement II is true
Answer: A
Explanation: Both DDC (enumerative) and CC (freely faceted) statements are true.

Question 5
Assertion (A): Open Access journals increase the visibility and citation impact of scholarly research.
Reason (R): Open Access removes subscription paywalls, allowing readers worldwide to read and cite articles freely.
Choose the correct answer:
A) Both (A) and (R) are true and (R) is the correct explanation of (A)
B) Both (A) and (R) are true but (R) is NOT the correct explanation of (A)
C) (A) is true but (R) is false
D) (A) is false but (R) is true
Answer: A
Explanation: Removing paywalls directly increases readership and citations, so (R) explains (A).

Question 6
Passage:
The Library Freedom Project is a partnership among librarians, technologists, and advocates aimed at protecting library patrons from digital surveillance using tools like HTTPS and TOR.

Question: Which browser is mentioned in the passage for user anonymity?
A) Chrome
B) TOR
C) Safari
D) Edge
Answer: B
Explanation: The passage mentions TOR as a tool for user anonymity and privacy.`;

  const handleDownloadMarkdownSample = () => {
    const mdContent = `# LIS Sample Quiz (All Question Types)\n\n${getAllTypesPlainSample()}`;
    triggerDownload(mdContent, 'evalnium_all_question_types_sample.md', 'text/markdown;charset=utf-8;');
  };

  const handleDownloadTextSample = () => {
    triggerDownload(getAllTypesPlainSample(), 'evalnium_all_question_types_sample.txt', 'text/plain;charset=utf-8;');
  };

  const handleLoadSampleText = () => {
    setPastedText(getAllTypesPlainSample());
    setActiveInputType('paste');
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2">
              <Sparkles className="w-5 h-5 text-indigo-600" />
              <h2 className="text-xl font-bold text-slate-900">Smart MCQ Converter Studio</h2>
            </div>
            <p className="text-sm text-slate-500 mt-1 font-medium">
              Upload any document format containing questions and answer keys. Our engine automatically parses and converts them into interactive MCQs.
            </p>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setShowGuideModal(true)}
              className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold flex items-center space-x-1.5 transition-all"
            >
              <HelpCircle className="w-4 h-4" />
              <span>Format Guide & Rules</span>
            </button>

            <div className="flex items-center space-x-1 bg-slate-100 p-1.5 rounded-xl border border-slate-200">
              <button
                onClick={() => setActiveInputType('file')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${activeInputType === 'file'
                    ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                Upload Document File
              </button>
              <button
                onClick={() => setActiveInputType('paste')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${activeInputType === 'paste'
                    ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                Paste Raw Text
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Supported Formats Pill Bar & Template Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="bg-white p-3.5 rounded-xl flex flex-col justify-between border border-emerald-200 shadow-xs space-y-2">
          <div className="flex items-center space-x-2">
            <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <h4 className="text-xs font-bold text-slate-900">CSV Templates</h4>
          </div>

          <div className="flex flex-col space-y-1">
            <button
              onClick={handleDownloadSingleCSVTemplate}
              className="text-[11px] text-emerald-700 font-bold hover:underline flex items-center space-x-1"
            >
              <Download className="w-3 h-3" />
              <span>Single-Lang CSV</span>
            </button>
            <button
              onClick={handleDownloadBilingualCSVTemplate}
              className="text-[11px] text-indigo-700 font-bold hover:underline flex items-center space-x-1"
            >
              <Download className="w-3 h-3 text-indigo-600" />
              <span>Bilingual CSV (En+Hi)</span>
            </button>
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-xl flex flex-col justify-between border border-indigo-200 shadow-xs space-y-2">
          <div className="flex items-center space-x-2">
            <div className="p-1.5 rounded-lg bg-indigo-50 text-indigo-600">
              <FileCode className="w-4 h-4" />
            </div>
            <h4 className="text-xs font-bold text-slate-900">Markdown (.md)</h4>
          </div>
          <button
            onClick={handleDownloadMarkdownSample}
            className="text-[11px] text-indigo-700 font-bold hover:underline flex items-center space-x-1"
          >
            <Download className="w-3 h-3" />
            <span>Download .md Sample</span>
          </button>
        </div>

        <div className="bg-white p-3.5 rounded-xl flex items-center space-x-3 border border-blue-200 shadow-xs">
          <div className="p-2 rounded-lg bg-blue-50 text-blue-600">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-900">Word (.docx)</h4>
            <p className="text-[11px] text-slate-500 font-medium">Same Q1 / LIST-I / Passage format</p>
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-xl flex flex-col justify-between border border-amber-200 shadow-xs space-y-2">
          <div className="flex items-center space-x-2">
            <div className="p-1.5 rounded-lg bg-amber-50 text-amber-600">
              <File className="w-4 h-4" />
            </div>
            <h4 className="text-xs font-bold text-slate-900">Text (.txt) &amp; Paste</h4>
          </div>
          <div className="flex flex-col space-y-1">
            <button
              onClick={handleDownloadTextSample}
              className="text-[11px] text-amber-700 font-bold hover:underline flex items-center space-x-1"
            >
              <Download className="w-3 h-3" />
              <span>Download .txt Sample</span>
            </button>
            <button
              onClick={handleLoadSampleText}
              className="text-[11px] text-slate-700 font-bold hover:underline flex items-center space-x-1"
            >
              <Copy className="w-3 h-3" />
              <span>{copied ? 'Sample Loaded!' : 'Load into Paste Box'}</span>
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-700 text-sm font-semibold">
          <div className="flex items-start space-x-3">
            <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            <div className="flex-1">{errorMsg}</div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setShowGuideModal(true)}
              className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-800 text-xs font-bold whitespace-nowrap hover:bg-rose-100"
            >
              View Format Guide
            </button>
            <button
              onClick={handleLoadSampleText}
              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold whitespace-nowrap shadow-xs hover:bg-rose-700"
            >
              Load Sample Text
            </button>
          </div>
        </div>
      )}

      {/* Main Upload Dropzone */}
      {activeInputType === 'file' ? (
        <div
          onDragEnter={handleDrag}
          onDragOver={handleDrag}
          onDragLeave={handleDrag}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`bg-white border-2 border-dashed p-10 rounded-2xl text-center cursor-pointer transition-all duration-150 ${dragActive
              ? 'border-indigo-500 bg-indigo-50/50 scale-[1.01]'
              : 'border-slate-200 hover:border-indigo-400 hover:bg-slate-50/60'
            }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv, .md, .markdown, .docx, .txt, .json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                handleFileChange(file);
                e.target.value = '';
              }
            }}
            className="hidden"
          />

          <div className="w-16 h-16 mx-auto rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 mb-4 shadow-xs">
            {isProcessing ? (
              <Sparkles className="w-8 h-8 animate-spin text-indigo-600" />
            ) : (
              <Upload className="w-8 h-8" />
            )}
          </div>

          <h3 className="text-lg font-bold text-slate-900">
            {isProcessing ? 'Parsing File & Extracting Questions...' : 'Drag & Drop Quiz Document Here'}
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto mt-1 font-medium">
            Supported formats: <span className="font-bold text-indigo-700">.csv</span>, <span className="font-bold text-indigo-700">.md</span>, <span className="font-bold text-indigo-700">.docx</span>, <span className="font-bold text-indigo-700">.txt</span>, or <span className="font-bold text-indigo-700">.json</span>
          </p>

          <button
            type="button"
            className="mt-6 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-600/20 inline-flex items-center space-x-2 transition-all"
          >
            <span>Browse File from Computer</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      ) : (
        /* Direct Text Paste Area */
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex justify-between items-center">
            <label className="block text-sm font-bold text-slate-900">
              Paste Quiz Content with Answer Keys
            </label>
            <button
              onClick={handleLoadSampleText}
              className="text-xs text-indigo-600 font-bold hover:underline flex items-center space-x-1"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Load Sample Format</span>
            </button>
          </div>

          <textarea
            rows={12}
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            placeholder={`Example Format:

Question 1
Who coined the term 'Bibliometrics' in 1969?
A) Paul Otlet
B) Alan Pritchard
C) S.R. Ranganathan
D) Vassily Nalimov
Answer: B
Explanation: Alan Pritchard coined Bibliometrics in 1969.

Question 2
What is the 5th Law of Library Science?
A) Books are for use
B) Every reader his/her book
C) The library is a growing organism
D) Save the time of the reader
Answer: C`}
            className="w-full p-4 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 text-sm font-mono focus:outline-none focus:border-indigo-500 focus:bg-white focus:ring-1 focus:ring-indigo-500"
          />

          <div className="flex justify-end space-x-3">
            <button
              onClick={() => setPastedText('')}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-bold"
            >
              Clear Text
            </button>
            <button
              onClick={handlePasteSubmit}
              disabled={isProcessing || !pastedText.trim()}
              className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold shadow-md shadow-indigo-600/20 flex items-center space-x-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>{isProcessing ? 'Converting to MCQs...' : 'Parse & Convert to MCQs'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Formatting Guide Modal */}
      {showGuideModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white max-w-3xl w-full p-6 sm:p-8 rounded-3xl border border-slate-200 space-y-6 shadow-2xl max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center space-x-2">
                <HelpCircle className="w-5 h-5 text-indigo-600" />
                <h3 className="text-lg font-bold text-slate-900">Supported Quiz File Formats</h3>
              </div>
              <button
                onClick={() => setShowGuideModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 space-y-6 pr-2 text-xs sm:text-sm text-slate-700">

              {/* Single Language CSV Format */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold text-slate-900 text-sm flex items-center space-x-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    <span>1. CSV Format (All Question Types Auto-Detected)</span>
                  </h4>
                  <button
                    onClick={handleDownloadSingleCSVTemplate}
                    className="text-xs text-emerald-700 font-bold hover:underline flex items-center space-x-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download All-Types CSV</span>
                  </button>
                </div>
                <p className="text-slate-600 text-xs">
                  Headers: <code className="font-mono bg-white border px-1 rounded">Question, Option A, Option B, Option C, Option D, Correct Answer, Explanation</code>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600">
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                    <strong className="text-slate-900 block mb-0.5">Single-Choice MCQ</strong>
                    Put <code className="font-mono bg-slate-100 px-1 rounded">A</code>, <code className="font-mono bg-slate-100 px-1 rounded">B</code>, <code className="font-mono bg-slate-100 px-1 rounded">C</code>, or <code className="font-mono bg-slate-100 px-1 rounded">D</code> in Correct Answer.
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                    <strong className="text-slate-900 block mb-0.5">Multiple-Select (MSQ)</strong>
                    Put comma-separated answers like <code className="font-mono bg-slate-100 px-1 rounded">A, C</code> in Correct Answer.
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                    <strong className="text-slate-900 block mb-0.5">Match the Following</strong>
                    Use <code className="font-mono bg-slate-100 px-1 rounded">LIST-I (Title):</code> with <code className="font-mono bg-slate-100 px-1 rounded">A.–D.</code> and <code className="font-mono bg-slate-100 px-1 rounded">LIST-II (Title):</code> with <code className="font-mono bg-slate-100 px-1 rounded">I.–IV.</code>
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                    <strong className="text-slate-900 block mb-0.5">Reading Passage</strong>
                    Start cell with <code className="font-mono bg-slate-100 px-1 rounded">Passage:</code> and separate prompt with <code className="font-mono bg-slate-100 px-1 rounded">Question:</code> on a new line.
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                    <strong className="text-slate-900 block mb-0.5">Statement I &amp; II</strong>
                    Use <code className="font-mono bg-slate-100 px-1 rounded">Statement I:</code> and <code className="font-mono bg-slate-100 px-1 rounded">Statement II:</code> (or <code className="font-mono bg-slate-100 px-1 rounded">कथन I / II</code>).
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                    <strong className="text-slate-900 block mb-0.5">Assertion (A) &amp; Reason (R)</strong>
                    Use <code className="font-mono bg-slate-100 px-1 rounded">Assertion (A):</code> and <code className="font-mono bg-slate-100 px-1 rounded">Reason (R):</code> (or <code className="font-mono bg-slate-100 px-1 rounded">अभिकथन / कारण</code>).
                  </div>
                </div>
                <pre className="p-3 bg-white rounded-xl border border-slate-200 font-mono text-[11px] overflow-x-auto text-slate-800 whitespace-pre">
                  {`"Question","Option A","Option B","Option C","Option D","Correct Answer","Explanation"
"Who coined Bibliometrics?","Paul Otlet","Alan Pritchard","S.R. Ranganathan","Vassily Nalimov","B","Coined in 1969."
"Which are post-coordinate indexing systems?","Zatocoding","Cyclic Index","Batten Cards","NEPHIS","A, C","Both A and C are correct (auto Multiple-Select)."
"Match LIST-I with LIST-II:
LIST-I (Periodical):
A. INIS Atomindex
B. Indian Science Abstracts
C. ILSA
D. Referativnyi Zhurnal
LIST-II (Year):
I. 1965
II. 1967
III. 1953
IV. 1970","A-I, B-III, C-IV, D-II","A-II, B-I, C-IV, D-III","A-IV, B-I, C-II, D-III","A-III, B-II, C-I, D-IV","C","Auto-detected as Match Table."
"Passage:
Library Freedom Project trains librarians on privacy tools like HTTPS and TOR.

Question: Which browser is mentioned for anonymity?","Chrome","TOR","Safari","Edge","B","Auto-extracted Passage + Question."
"Given below are two statements:
Statement I: DDC is an enumerative scheme.
Statement II: Colon Classification is freely faceted.","Both I and II are true","Both I and II are false","I is true, II is false","I is false, II is true","A","Auto-styled Statement I & II card."
"Assertion (A): Open Access increases research visibility.
Reason (R): Open Access removes subscription paywalls.","Both (A) & (R) true and (R) explains (A)","Both true, (R) does not explain (A)","(A) true, (R) false","(A) false, (R) true","A","Auto-styled Assertion & Reason card."`}
                </pre>
              </div>

              {/* Bilingual CSV Format */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold text-slate-900 text-sm flex items-center space-x-2">
                    <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
                    <span>2. Bilingual CSV Format (English + Hindi)</span>
                  </h4>
                  <button
                    onClick={handleDownloadBilingualCSVTemplate}
                    className="text-xs text-indigo-700 font-bold hover:underline flex items-center space-x-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Bilingual CSV</span>
                  </button>
                </div>
                <p className="text-slate-500 text-xs">Headers: <code className="font-mono bg-white border px-1 rounded">Question_Number, Question_English, Question_Hindi, Option_A, Option_B, Option_C, Option_D, Correct_Answer, Explanation_English, Explanation_Hindi</code></p>
                <pre className="p-3 bg-white rounded-xl border border-slate-200 font-mono text-[11px] overflow-x-auto text-slate-800 whitespace-pre">
                  {`"Question_Number","Question_English","Question_Hindi","Option_A","Option_B","Option_C","Option_D","Correct_Answer","Explanation_English","Explanation_Hindi"
"1","Who coined Bibliometrics?","1969 में बिब्लियोमेट्रिक्स शब्द किसने दिया?","Paul Otlet","Alan Pritchard","S.R. Ranganathan","Vassily Nalimov","B","Coined in 1969.","1969 में प्रतिपादन किया।"`}
                </pre>
              </div>

              {/* Plain Text / DOCX / Markdown Format */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold text-slate-900 text-sm flex items-center space-x-2">
                    <FileText className="w-4 h-4 text-indigo-600" />
                    <span>3. Markdown (.md), Plain Text (.txt) &amp; Word (.docx)</span>
                  </h4>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={handleDownloadMarkdownSample}
                      className="text-xs text-indigo-700 font-bold hover:underline flex items-center space-x-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>.md Sample</span>
                    </button>
                    <button
                      onClick={handleDownloadTextSample}
                      className="text-xs text-amber-700 font-bold hover:underline flex items-center space-x-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>.txt Sample</span>
                    </button>
                  </div>
                </div>
                <p className="text-slate-500 text-xs">Supports Single MCQ, Match the Following (<code className="font-mono bg-white border px-1 rounded">LIST-I / LIST-II</code>), Chronological/Statements (<code className="font-mono bg-white border px-1 rounded">A.–E.</code>), and Passages (<code className="font-mono bg-white border px-1 rounded">Passage: ... Question: ...</code>).</p>
                <pre className="p-3 bg-white rounded-xl border border-slate-200 font-mono text-[11px] overflow-x-auto text-slate-800 whitespace-pre">
                  {getAllTypesPlainSample()}
                </pre>
              </div>

            </div>

            <div className="pt-2 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => setShowGuideModal(false)}
                className="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs shadow-xs"
              >
                Got It, Close Guide
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
