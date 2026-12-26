import React, { useEffect, useMemo, useState } from 'react';
import type { ParsedQuestion, ParseResult, Quiz, DifficultyLevel, ListOrderStyle } from '../../types/quiz';
import { translateToHindi } from '../../utils/translator';
import { getStoredQuizzes } from '../../utils/storage';
import { detectAndExtractMatchFollowing, healMatchOption, healOptionText, extractComprehensionPassage, getItemPrefix, cleanItemText, formatPremiseStatements } from '../../utils/parsers';
import { calculateTimeRemaining, addMinutesToDateTimeLocal } from '../../utils/countdown';
import { resolveSmartBadge, getQuizCardAccent } from '../../utils/badgeHelper';
import { Mail, Trash2, Plus, ArrowLeft, Save, ListChecks, HelpCircle, Layers, Clock, Award, Shuffle, ShieldAlert, X, Languages, Eye, EyeOff, BookOpen, Lock, Fingerprint, Tag } from 'lucide-react';
import { QuizPreviewModal } from './QuizPreviewModal';
import { AiBulkQuizAuditorModal } from './AiBulkQuizAuditorModal';
import type { SyllabusPresetDef } from '../user/DashboardConsistencyAndSyllabus';


interface McqPreviewEditorProps {
  parseResult: ParseResult;
  sourceFileName: string;
  onBack: () => void;
  onSaveQuiz: (quiz: Quiz) => void;
  registeredEmails?: string[];
}

export const McqPreviewEditor: React.FC<McqPreviewEditorProps> = ({
  parseResult,
  sourceFileName,
  onBack,
  onSaveQuiz,
  registeredEmails = [],
}) => {
  const [title, setTitle] = useState(parseResult.title || sourceFileName.replace(/\.[^/.]+$/, ''));
  const [slug, setSlug] = useState<string>(parseResult.slug || '');
  const [topic, setTopic] = useState(parseResult.topic || 'General Knowledge');
  const [existingTopics, setExistingTopics] = useState<string[]>(() =>
    Array.from(
      new Set([
        'General Knowledge',
        'Library and Information Science',
        ...getStoredQuizzes()
          .map((q) => (q.topic || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean),
      ])
    ).sort((a, b) => a.localeCompare(b))
  );
  const [isCustomTopic, setIsCustomTopic] = useState<boolean>(() => {
    const raw = (parseResult.topic || 'General Knowledge').trim();
    return Boolean(raw && !existingTopics.includes(raw));
  });
  const [existingCategories, setExistingCategories] = useState<string[]>(() =>
    Array.from(
      new Set([
        'Daily Quiz',
        'PYQ Archive',
        'Full Mock Test',
        'Topic & Practice Tests',
        'Live Contest',
        ...getStoredQuizzes()
          .map((q) => (q.category || '').replace(/\s+/g, ' ').trim())
          .filter((c) => c && c !== 'General'),
      ])
    )
  );
  const [category, setCategory] = useState<string>(() => {
    const raw = (parseResult.category || '').trim();
    return raw && raw !== 'General' ? raw : '';
  });
  const [isCustomCategory, setIsCustomCategory] = useState<boolean>(() => {
    const raw = (parseResult.category || '').trim();
    return Boolean(raw && raw !== 'General' && !existingCategories.includes(raw));
  });

  useEffect(() => {
    let active = true;
    fetch('/api/quizzes/taxonomies', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (Array.isArray(data.topics)) {
          setExistingTopics((prev) =>
            Array.from(new Set([...prev, ...data.topics])).sort((a, b) => a.localeCompare(b))
          );
        }
        if (Array.isArray(data.categories)) {
          setExistingCategories((prev) =>
            Array.from(new Set([...prev, ...data.categories]))
          );
        }
      })
      .catch(() => { /* ignore network errors */ });
    return () => { active = false; };
  }, []);
  const [description, setDescription] = useState(parseResult.description || `Comprehensive assessment covering ${parseResult.questions.length} MCQs.`);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>(parseResult.difficulty || 'Medium');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(parseResult.timeLimitMinutes ?? 15);
  const [passingPercentage, setPassingPercentage] = useState(parseResult.passingPercentage ?? 60);
  const [negativeMarks, setNegativeMarks] = useState<number>(parseResult.negativeMarks ?? 0.25);
  const [shuffleQuestions, setShuffleQuestions] = useState(parseResult.shuffleQuestions ?? true);
  const [shuffleOptions, setShuffleOptions] = useState(parseResult.shuffleOptions ?? false);
  const [enablePracticeMode, setEnablePracticeMode] = useState(parseResult.enablePracticeMode ?? false);
  const [lockOptionOnSelect, setLockOptionOnSelect] = useState(parseResult.lockOptionOnSelect ?? false);
  const [quizType, setQuizType] = useState<'practice' | 'live_contest' | 'scheduled_unlock' | 'unranked_practice'>(parseResult.quizType || 'practice');
  const [scheduledStartDateTime, setScheduledStartDateTime] = useState<string>(parseResult.scheduledStartDateTime || '');
  const [scheduledEndDateTime, setScheduledEndDateTime] = useState<string>(parseResult.scheduledEndDateTime || '');
  const [contestEndBehavior, setContestEndBehavior] = useState<'strict_cutoff' | 'allow_full_duration'>(
    parseResult.contestEndBehavior === 'strict_cutoff' ? 'strict_cutoff' : 'allow_full_duration'
  );
  const [defaultLanguageMode, setDefaultLanguageMode] = useState<'en' | 'hi' | 'dual'>(parseResult.defaultLanguageMode || 'en');
  const [publishAt, setPublishAt] = useState<string>(parseResult.publishAt || '');
  const [publishMode, setPublishMode] = useState<'immediate' | 'scheduled' | 'draft'>(() => {
    if (parseResult.publishAt && new Date(parseResult.publishAt).getTime() > Date.now()) {
      return 'scheduled';
    }
    return parseResult.isPublished === false ? 'draft' : 'immediate';
  });
  const [activeEditorTab, setActiveEditorTab] = useState<'settings' | 'questions'>('settings');
  const [previewQuiz, setPreviewQuiz] = useState<Quiz | null>(null);
  const [showBulkAuditor, setShowBulkAuditor] = useState<boolean>(false);
  const [bulkTagInput, setBulkTagInput] = useState<string>('');
  const [syllabusPresets, setSyllabusPresets] = useState<SyllabusPresetDef[]>([]);
  const [selectedSyllabusId, setSelectedSyllabusId] = useState<string>('');
  const [aiTaggingDraft, setAiTaggingDraft] = useState<boolean>(false);
  const [aiTagProgress, setAiTagProgress] = useState<string>('');
  const [isPublished, setIsPublished] = useState<boolean>(parseResult.isPublished ?? true);

  useEffect(() => {
    let active = true;
    fetch('/api/syllabus-presets')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && Array.isArray(d?.presets) && d.presets.length > 0) {
          setSyllabusPresets(d.presets);
          setSelectedSyllabusId((prev) => prev || d.presets[0].id);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const activeSyllabusUnits = useMemo(() => {
    const preset = syllabusPresets.find((p) => p.id === selectedSyllabusId) || syllabusPresets[0];
    if (!preset) return [];
    return preset.units.map((u) => ({
      value: `${preset.id}::${u.id}`,
      label: `${u.code}: ${u.title}`,
    }));
  }, [syllabusPresets, selectedSyllabusId]);

  const handleAiTagDraftQuestions = async () => {
    if (aiTaggingDraft || questions.length === 0) return;
    setAiTaggingDraft(true);
    setAiTagProgress(`0/${questions.length}`);
    try {
      const BATCH = 25;
      let done = 0;
      const updatesByTempId = new Map<string, { subtopicTags?: string; syllabusUnit?: string }>();
      for (let i = 0; i < questions.length; i += BATCH) {
        const slice = questions.slice(i, i + BATCH);
        setAiTagProgress(`${Math.min(i + slice.length, questions.length)}/${questions.length}`);
        const res = await fetch('/api/admin/ai/tag-draft-questions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            examId: selectedSyllabusId || syllabusPresets[0]?.id || 'ugc_net_lis',
            questions: slice.map((q) => ({
              tempId: q.tempId,
              questionEnglish: q.questionEnglish || q.questionText,
            })),
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'AI tagging failed');
        for (const item of (Array.isArray(json.items) ? json.items : [])) {
          if (item.tempId) {
            updatesByTempId.set(String(item.tempId), {
              subtopicTags: item.subtopicTags || '',
              syllabusUnit: item.syllabusUnit || '',
            });
          }
        }
        done += slice.length;
      }
      setQuestions((prev) =>
        prev.map((q) => {
          const upd = q.tempId ? updatesByTempId.get(q.tempId) : undefined;
          if (!upd) return q;
          const existingTags = String(q.subtopicTags || '').split(',').map((t) => t.trim()).filter(Boolean);
          const aiTags = String(upd.subtopicTags || '').split(',').map((t) => t.trim()).filter(Boolean);
          const mergedTags = Array.from(new Set([...existingTags, ...aiTags])).join(', ').slice(0, 500);
          return {
            ...q,
            subtopicTags: mergedTags || q.subtopicTags,
            syllabusUnit: q.syllabusUnit || upd.syllabusUnit || '',
          };
        })
      );
      setAiTagProgress(`Tagged ${done} Qs`);
      setTimeout(() => setAiTagProgress(''), 4000);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'AI tagging failed.');
      setAiTagProgress('');
    } finally {
      setAiTaggingDraft(false);
    }
  };

  // --- Smart Badges & Card Presentation (Items 12 & 13) ---
  const [customBadge, setCustomBadge] = useState<string>(parseResult.customBadge || '');
  const [badgeExpiresAt, setBadgeExpiresAt] = useState<string>(parseResult.badgeExpiresAt || '');
  const [showBadge, setShowBadge] = useState<boolean>(parseResult.showBadge !== false);
  const [showCountdown, setShowCountdown] = useState<boolean>(parseResult.showCountdown !== false);
  const [showDates, setShowDates] = useState<boolean>(parseResult.showDates !== false);

  // --- Privacy & Access Controls ---
  const [accessCode, setAccessCode] = useState<string>(parseResult.accessCode || '');
  const [allowedEmails, setAllowedEmails] = useState<string[]>(
    parseResult.allowedEmails || []
  );
  const [emailInput, setEmailInput] = useState<string>('');
  const [emailSuggestions, setEmailSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);

  // --- Granular Admin Settings & Rules ---
  const [enableCertificate, setEnableCertificate] = useState<boolean>(
    parseResult.enableCertificate !== undefined ? Boolean(parseResult.enableCertificate) : true
  );
  const [enableAntiCheating, setEnableAntiCheating] = useState(parseResult.enableAntiCheating ?? false);
  const [enableCameraProctoring, setEnableCameraProctoring] = useState(parseResult.enableCameraProctoring ?? false);
  const [maxAttempts, setMaxAttempts] = useState<number>(parseResult.maxAttempts ?? 0);
  const [maxTabSwitches, setMaxTabSwitches] = useState<number>(parseResult.maxTabSwitches ?? 3);
  const [resultAnnouncementDateTime, setResultAnnouncementDateTime] = useState<string>(parseResult.resultAnnouncementDateTime || '');
  const [autoEmailResults, setAutoEmailResults] = useState<boolean>(parseResult.autoEmailResults ?? true);
  const [timingMode, setTimingMode] = useState<'quiz' | 'sectional' | 'question'>(parseResult.timingMode || 'quiz');
  const [questionTimeLimitSeconds, setQuestionTimeLimitSeconds] = useState(parseResult.questionTimeLimitSeconds ?? 60);
  const [preventPreviousSectionReturn, setPreventPreviousSectionReturn] = useState(parseResult.preventPreviousSectionReturn ?? false);
  const [preventEarlyNextSection, setPreventEarlyNextSection] = useState(parseResult.preventEarlyNextSection ?? false);
  const [preventPreviousQuestionReturn, setPreventPreviousQuestionReturn] = useState(parseResult.preventPreviousQuestionReturn ?? false);
  const [preventEarlyNextQuestion, setPreventEarlyNextQuestion] = useState(parseResult.preventEarlyNextQuestion ?? false);
  const [questionViewMode, setQuestionViewMode] = useState<'both' | 'single_only' | 'all_only'>(parseResult.questionViewMode || 'both');
  const [allowManualEarlyMove, setAllowManualEarlyMove] = useState(parseResult.allowManualEarlyMove ?? false);
  const [preventQuestionCopy, setPreventQuestionCopy] = useState<boolean>(parseResult.preventQuestionCopy ?? true);
  const [preventScreenshot, setPreventScreenshot] = useState<boolean>(parseResult.preventScreenshot ?? true);
  const [enableWatermark, setEnableWatermark] = useState<boolean>(parseResult.enableWatermark ?? true);
  const [hideResultQuestions, setHideResultQuestions] = useState<boolean>(parseResult.hideResultQuestions ?? false);
  const [notifyCandidates, setNotifyCandidates] = useState<boolean>(false);


  // Section type with both auto-range and manual question pick support
  type SectionDef = {
    id: string;
    sectionName: string;
    questionCount: number;
    timeLimitMinutes: number;
    assignmentMode: 'auto' | 'manual';
    manualQuestionIds: string[];
    expanded: boolean;
  };

  const buildDefaultSections = (qList: typeof parseResult.questions, totalMins: number): SectionDef[] => {
    const half = Math.ceil(qList.length / 2);
    const half2 = qList.length - half;
    const mins1 = Math.round((half / qList.length) * totalMins) || 1;
    const mins2 = Math.max(1, totalMins - mins1);
    return [
      { id: 'sec_1', sectionName: 'Section 1: General Aptitude', questionCount: half, timeLimitMinutes: mins1, assignmentMode: 'auto', manualQuestionIds: [], expanded: false },
      { id: 'sec_2', sectionName: 'Section 2: Technical Domain', questionCount: half2, timeLimitMinutes: mins2, assignmentMode: 'auto', manualQuestionIds: [], expanded: false },
    ];
  };

  const [sections, setSections] = useState<SectionDef[]>(
    parseResult.sectionalConfig
      ? parseResult.sectionalConfig.map((s: any) => ({
        ...s,
        assignmentMode: s.assignmentMode || 'auto',
        manualQuestionIds: s.questionIds || [],
        expanded: false,
      }))
      : buildDefaultSections(parseResult.questions, parseResult.timeLimitMinutes ?? 15)
  );

  const [questions, setQuestions] = useState<ParsedQuestion[]>(() => {
    return parseResult.questions.map((q) => {
      // Auto-heal any option that suffered from prefix stripping (e.g. " , (B), (C) Only", "-(I), (B)-(II)...")
      const opts = (q.options && q.options.length > 0) ? q.options.map(o => ({
        ...o,
        text: healOptionText(o.text, o.id)
      })) : [
        { id: 'A', text: '' },
        { id: 'B', text: '' },
        { id: 'C', text: '' },
        { id: 'D', text: '' },
      ];

      let listI = q.listI;
      let listII = q.listII;
      let listITitle = q.listITitle;
      let listIITitle = q.listIITitle;
      let listIOrder = q.listIOrder || 'alpha_upper';
      let listIIOrder = q.listIIOrder || 'roman_upper';
      let qType = q.questionType;
      let qText = q.questionText;
      let qEng = q.questionEnglish;
      let passage = q.passage;

      if (!passage) {
        const comp = extractComprehensionPassage(qText || qEng || '');
        if (comp) {
          passage = comp.passage;
          qText = comp.question;
          if (qEng) qEng = comp.question;
        }
      }

      if (!listI || listI.every(x => !x)) {
        const extracted = detectAndExtractMatchFollowing(qText || qEng || '');
        if (extracted) {
          qType = 'match_following';
          listI = extracted.listI;
          listII = extracted.listII;
          listITitle = extracted.listITitle || listITitle;
          listIITitle = extracted.listIITitle || listIITitle;
          listIOrder = extracted.listIOrder || listIOrder;
          listIIOrder = extracted.listIIOrder || listIIOrder;
          qText = extracted.cleanStem || qText;
          if (qEng) qEng = extracted.cleanStem || qEng;
        }
      }

      if (qType !== 'match_following' && !parseResult.existingQuizId) {
        if (qText) qText = formatPremiseStatements(qText);
        if (qEng) qEng = formatPremiseStatements(qEng);
      }

      // Auto-heal default explanation if it quoted a damaged option
      let explanation = q.explanation;
      if (explanation) {
        const correctId = q.correctOptionId || 'A';
        const targetOpt = opts.find(o => o.id === correctId);
        if (targetOpt && targetOpt.text) {
          explanation = explanation.replace(
            new RegExp(`Option\\s*\\([${correctId}]\\):\\s*"[^"]*"\\s*is the correct answer\\.`, 'i'),
            `Option (${correctId}): "${targetOpt.text}" is the correct answer.`
          );
        }
      }

      return {
        ...q,
        questionText: qText,
        passage,
        questionEnglish: qEng,
        questionType: qType || 'mcq',
        listI,
        listII,
        listITitle: listITitle || 'List I',
        listIITitle: listIITitle || 'List II',
        listIOrder: listIOrder || 'alpha_upper',
        listIIOrder: listIIOrder || 'roman_upper',
        options: opts,
        correctOptionId: q.correctOptionId || 'A',
        explanation,
      };
    });
  });

  // Real-time Badge Preview Resolver
  const previewBadge = useMemo(() => {
    return resolveSmartBadge({
      title,
      quizType,
      customBadge,
      badgeExpiresAt,
      showBadge,
      questionCount: questions.length,
    });
  }, [title, quizType, customBadge, badgeExpiresAt, showBadge, questions.length]);

  // Real-time Card Accent Strip Preview Resolver
  const previewAccent = useMemo(() => {
    return getQuizCardAccent({
      title,
      quizType,
      customBadge,
      questionCount: questions.length,
    });
  }, [title, quizType, customBadge, questions.length]);

  // Stable per-question edit actions (functional updates only) so that the memoized
  // QuestionEditorCard for untouched questions doesn't re-render on every keystroke.
  const questionActions = useMemo<QuestionEditorActions>(() => {
    const handleAutoExtractPassage = (targetQ: ParsedQuestion) => {
      const qId = targetQ.tempId;
      if (!qId) return;
      const raw = targetQ.questionText || targetQ.questionEnglish || '';
      const extracted = extractComprehensionPassage(raw);
      if (extracted) {
        setQuestions(prev => prev.map(item => item.tempId === qId ? {
          ...item,
          passage: extracted.passage,
          questionText: extracted.question,
          questionEnglish: extracted.question,
        } : item));
      } else {
        alert('Could not automatically isolate a reading passage from the question text. You can click "+ Add Passage" to paste or enter the passage text manually.');
      }
    };

    const handleAutoExtractMatchLists = (targetQ: ParsedQuestion) => {
      const qId = targetQ.tempId;
      if (!qId) return;
      const raw = targetQ.questionText || targetQ.questionEnglish || '';
      const extracted = detectAndExtractMatchFollowing(raw);
      if (extracted) {
        setQuestions(prev => prev.map(item => item.tempId === qId ? {
          ...item,
          questionType: 'match_following',
          listI: extracted.listI,
          listII: extracted.listII,
          listITitle: extracted.listITitle || item.listITitle || 'List I',
          listIITitle: extracted.listIITitle || item.listIITitle || 'List II',
          listIOrder: extracted.listIOrder || item.listIOrder || 'alpha_upper',
          listIIOrder: extracted.listIIOrder || item.listIIOrder || 'roman_upper',
          questionText: extracted.cleanStem || item.questionText,
          questionEnglish: extracted.cleanStem || item.questionEnglish,
        } : item));
      } else {
        alert('Could not automatically detect List I & List II columns in the question text. Please fill in the items manually in the boxes below.');
      }
    };

    const handleAddOptionToQuestion = (qId: string) => {
      setQuestions(prev => prev.map(q => {
        if (q.tempId !== qId) return q;
        const nextChar = String.fromCharCode(65 + q.options.length); // e.g. E, F
        return {
          ...q,
          options: [...q.options, { id: nextChar, text: '' }],
        };
      }));
    };

    const handleDeleteOptionFromQuestion = (qId: string, optId: string) => {
      setQuestions(prev => prev.map(q => {
        if (q.tempId !== qId) return q;
        if (q.options.length <= 2) return q; // Minimum 2 options required
        const filtered = q.options.filter(o => o.id !== optId);
        const reindexed = filtered.map((o, idx) => ({
          ...o,
          id: String.fromCharCode(65 + idx),
        }));
        return {
          ...q,
          options: reindexed,
          correctOptionId: reindexed.some(o => o.id === q.correctOptionId) ? q.correctOptionId : reindexed[0].id,
        };
      }));
    };

    const handleGenerateDefaultOptions = (qId: string) => {
      setQuestions(prev => prev.map(q => {
        if (q.tempId !== qId) return q;
        return {
          ...q,
          options: [
            { id: 'A', text: '' },
            { id: 'B', text: '' },
            { id: 'C', text: '' },
            { id: 'D', text: '' },
          ],
          correctOptionId: 'A',
        };
      }));
    };

    const handleUpdateQuestionText = (id: string, text: string) => {
      setQuestions(prev => prev.map(q => q.tempId === id ? {
        ...q,
        questionText: text,
        questionEnglish: text,
      } : q));
    };

    const handleUpdateQuestionHindi = (id: string, hindiText: string) => {
      setQuestions(prev => prev.map(q => q.tempId === id ? { ...q, questionHindi: hindiText } : q));
    };

    const handleAutoTranslateQuestion = async (targetQ: ParsedQuestion) => {
      const id = targetQ.tempId || '';
      const srcText = targetQ.questionText || targetQ.questionEnglish;
      if (!srcText) return;
      try {
        const translated = await translateToHindi(srcText);
        if (translated) {
          setQuestions(prev => prev.map(q => q.tempId === id ? { ...q, questionHindi: translated } : q));
        }
      } catch { }
    };

    const handleUpdateOptionText = (qId: string, optId: string, text: string) => {
      setQuestions(prev => prev.map(q => {
        if (q.tempId !== qId) return q;
        const newOptions = q.options.map(o => o.id === optId ? { ...o, text } : o);
        return { ...q, options: newOptions };
      }));
    };

    const handleSetCorrectOption = (qId: string, correctOptionId: string) => {
      setQuestions(prev => prev.map(q => q.tempId === qId ? { ...q, correctOptionId, correctOptionIds: [correctOptionId] } : q));
    };

    const handleToggleCorrectOptionMultiple = (qId: string, optId: string) => {
      setQuestions(prev => prev.map(q => {
        if (q.tempId !== qId) return q;
        const currentIds = q.correctOptionIds || [q.correctOptionId || 'A'];
        let updatedIds: string[];
        if (currentIds.includes(optId)) {
          updatedIds = currentIds.filter(id => id !== optId);
          if (updatedIds.length === 0) updatedIds = [optId];
        } else {
          updatedIds = [...currentIds, optId].sort();
        }
        return {
          ...q,
          correctOptionIds: updatedIds,
          correctOptionId: updatedIds.join(', '),
        };
      }));
    };

    const handleUpdateExplanation = (qId: string, exp: string) => {
      setQuestions(prev => prev.map(q => q.tempId === qId ? { ...q, explanation: exp } : q));
    };

    const handleAiGenerateExplanation = async (targetQ: ParsedQuestion) => {
      const qId = targetQ.tempId;
      if (!qId) return;
      try {
        const res = await fetch('/api/admin/ai/generate-explanation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            questionText: targetQ.questionEnglish || targetQ.questionText,
            options: targetQ.options,
            correctOptionId: targetQ.correctOptionId,
            includeHindi: true,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          alert(json.error || 'AI explanation generation failed.');
          return;
        }
        setQuestions(prev => prev.map(q => {
          if (q.tempId !== qId) return q;
          return {
            ...q,
            explanation: json.explanationEnglish || q.explanation,
            explanationEnglish: json.explanationEnglish || q.explanationEnglish,
            explanationHindi: json.explanationHindi || q.explanationHindi,
            questionHindi: q.questionHindi || json.questionHindi || undefined,
          };
        }));
      } catch {
        alert('Network error generating AI explanation.');
      }
    };

    const handleImageFileUpload = (qId: string, file: File) => {
      if (!file || !file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target?.result as string;
        setQuestions(prev => prev.map(item => item.tempId === qId ? { ...item, imageUrl: dataUrl } : item));
      };
      reader.readAsDataURL(file);
    };

    const handleUpdateSubtopicTags = (qId: string, tagsStr: string) => {
      setQuestions(prev => prev.map(q => q.tempId === qId ? { ...q, subtopicTags: tagsStr } : q));
    };

    const handleUpdateSyllabusUnit = (qId: string, unitVal: string) => {
      setQuestions(prev => prev.map(q => q.tempId === qId ? { ...q, syllabusUnit: unitVal } : q));
    };

    const handleDeleteQuestion = (id: string) => {
      setQuestions(prev => prev.filter(q => q.tempId !== id));
    };

    return {
      setQuestions,
      handleAutoExtractPassage,
      handleAutoExtractMatchLists,
      handleAddOptionToQuestion,
      handleDeleteOptionFromQuestion,
      handleGenerateDefaultOptions,
      handleUpdateQuestionText,
      handleUpdateQuestionHindi,
      handleAutoTranslateQuestion,
      handleUpdateOptionText,
      handleSetCorrectOption,
      handleToggleCorrectOptionMultiple,
      handleUpdateExplanation,
      handleUpdateSubtopicTags,
      handleUpdateSyllabusUnit,
      handleAiGenerateExplanation,
      handleImageFileUpload,
      handleDeleteQuestion,
    };
  }, []);

  const handleAddEmptyQuestion = () => {
    const newQ: ParsedQuestion = {
      tempId: `custom_${Date.now()}`,
      questionText: 'New Multiple Choice Question',
      options: [
        { id: 'A', text: 'Option A' },
        { id: 'B', text: 'Option B' },
        { id: 'C', text: 'Option C' },
        { id: 'D', text: 'Option D' }
      ],
      correctOptionId: 'A',
      explanation: '',
      isValid: true
    };
    setQuestions([...questions, newQ]);
  };

  const buildQuizObject = (activeMode: 'immediate' | 'scheduled' | 'draft'): Quiz => {
    const effectivePublished = activeMode !== 'draft';

    return {
      id: parseResult.existingQuizId || `quiz_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      slug: (slug || '').trim() || undefined,
      title: title.trim() || 'Untitled Quiz',
      description: description.trim(),
      topic: topic.trim() || 'General Knowledge',
      category: category.trim() || 'General',
      difficulty,
      timeLimitMinutes: Math.max(0, timeLimitMinutes),
      passingPercentage: Math.min(100, Math.max(0, passingPercentage)),
      negativeMarks,
      shuffleQuestions,
      shuffleOptions,
      enablePracticeMode,
      lockOptionOnSelect: enablePracticeMode ? lockOptionOnSelect : false,
      quizType,
      scheduledStartDateTime: (quizType === 'practice' || quizType === 'unranked_practice') ? undefined : (scheduledStartDateTime || undefined),
      scheduledEndDateTime: quizType === 'live_contest' ? (scheduledEndDateTime || undefined) : undefined,
      contestEndBehavior: quizType === 'live_contest' ? contestEndBehavior : undefined,
      publishAt: activeMode === 'scheduled' ? (publishAt || undefined) : undefined,
      customBadge: customBadge.trim() || undefined,
      badgeExpiresAt: badgeExpiresAt || undefined,
      showBadge,
      showCountdown,
      showDates,
      defaultLanguageMode,
      isPublished: effectivePublished,
      createdAt: parseResult.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      author: 'Admin Importer',

      accessCode: accessCode.trim() || undefined,
      allowedEmails: allowedEmails.length > 0 ? allowedEmails : undefined,

      // Granular Admin Controls
      enableCertificate,
      enableAntiCheating,
      enableCameraProctoring,
      maxAttempts,
      maxTabSwitches,
      resultAnnouncementDateTime: resultAnnouncementDateTime || undefined,
      autoEmailResults,
      timingMode,
      questionTimeLimitSeconds,
      preventPreviousSectionReturn,
      preventEarlyNextSection,
      preventPreviousQuestionReturn,
      preventEarlyNextQuestion,
      questionViewMode,
      allowManualEarlyMove,
      preventQuestionCopy,
      preventScreenshot,
      enableWatermark,
      hideResultQuestions,
      notifyCandidates,
      sectionalConfig: (() => {
        // Build sequential auto-ranges for 'auto' sections; use manual picks for 'manual' sections
        let cursor = 0;
        return sections.map(sec => {
          let qIds: string[];
          if (sec.assignmentMode === 'manual') {
            qIds = sec.manualQuestionIds;
          } else {
            qIds = questions.slice(cursor, cursor + sec.questionCount).map((q, i) => q.tempId || `q_${cursor + i + 1}`);
          }
          cursor += sec.questionCount;
          return {
            id: sec.id,
            sectionName: sec.sectionName,
            questionIds: qIds,
            questionCount: sec.questionCount,
            timeLimitMinutes: sec.timeLimitMinutes,
          };
        });
      })(),
      questions: questions.map((q, idx) => ({
        id: q.tempId || `q_${idx + 1}_${Date.now()}`,
        questionText: q.questionText,
        passage: q.passage,
        questionEnglish: q.questionEnglish,
        questionHindi: q.questionHindi,
        options: (q.options && q.options.length >= 2) ? q.options.map(o => ({
          ...o,
          text: healOptionText(o.text, o.id)
        })) : [
          { id: 'A', text: 'Option A' },
          { id: 'B', text: 'Option B' },
          { id: 'C', text: 'Option C' },
          { id: 'D', text: 'Option D' }
        ],
        correctOptionId: q.correctOptionId || 'A',
        correctOptionIds: q.correctOptionIds,
        questionType: q.questionType || 'mcq',
        imageUrl: q.imageUrl,
        listI: q.listI,
        listII: q.listII,
        listITitle: q.listITitle,
        listIITitle: q.listIITitle,
        listIOrder: q.listIOrder,
        listIIOrder: q.listIIOrder,
        explanation: q.explanation,
        explanationEnglish: q.explanationEnglish,
        explanationHindi: q.explanationHindi,
        topic: topic,
        subtopicTags: q.subtopicTags,
        syllabusUnit: q.syllabusUnit,
        marks: q.marks || 1
      }))
    };
  };

  const handleSaveForm = (overrideMode?: 'immediate' | 'scheduled' | 'draft') => {
    const activeMode = overrideMode || publishMode;

    if (questions.length === 0) {
      alert('Quiz must have at least 1 question before saving.');
      return;
    }

    if (quizType === 'live_contest') {
      if (!scheduledStartDateTime || !scheduledEndDateTime) {
        alert('Validation Error: Strict Live Contest requires both Official Start Date & Time and Official Closing Date & Time.');
        return;
      }
      if (new Date(scheduledEndDateTime).getTime() <= new Date(scheduledStartDateTime).getTime()) {
        alert('Validation Error: Official Closing Date & Time must be strictly after the Start Date & Time.');
        return;
      }
    }

    if (quizType === 'scheduled_unlock') {
      if (!scheduledStartDateTime) {
        alert('Validation Error: Scheduled Unlock (Daily Quiz) requires an Unlock Date & Time.');
        return;
      }
    }

    if (activeMode === 'scheduled') {
      if (!publishAt) {
        alert('Validation Error: Please select the Auto-Publish Date & Time.');
        return;
      }
      if ((quizType === 'scheduled_unlock' || quizType === 'live_contest') && scheduledStartDateTime) {
        if (new Date(publishAt).getTime() > new Date(scheduledStartDateTime).getTime()) {
          alert('Timing Conflict Error: Auto-Publish date cannot be AFTER the Exam Start/Unlock date! Students would not be able to see the exam until after it starts.');
          return;
        }
      }
    }

    onSaveQuiz(buildQuizObject(activeMode));
  };

  const applyCategoryDefaults = (selectedCategory: string) => {
    if (selectedCategory === 'Daily Quiz') {
      setQuizType('scheduled_unlock');
      setPassingPercentage(40);
      setNegativeMarks(0);
      setMaxAttempts(0);
      setEnablePracticeMode(false);
      setLockOptionOnSelect(false);
      setEnableAntiCheating(false);
      setEnableCertificate(true);
    } else if (selectedCategory === 'Live Contest') {
      setQuizType('live_contest');
      setPassingPercentage(40);
      setNegativeMarks(0.25);
      setMaxAttempts(1);
      setEnablePracticeMode(false);
      setLockOptionOnSelect(false);
      setEnableAntiCheating(true);
      setEnableCertificate(true);
    } else if (selectedCategory === 'PYQ Archive') {
      setQuizType('practice');
      setPassingPercentage(40);
      setNegativeMarks(0);
      setMaxAttempts(0);
      setEnablePracticeMode(true);
      setLockOptionOnSelect(true);
      setEnableAntiCheating(false);
      setEnableCertificate(true);
    } else if (selectedCategory === 'Full Mock Test') {
      setQuizType('practice');
      setPassingPercentage(40);
      setNegativeMarks(0.25);
      setMaxAttempts(0);
      setEnablePracticeMode(false);
      setLockOptionOnSelect(false);
      setEnableAntiCheating(false);
      setEnableCertificate(true);
    } else if (selectedCategory === 'Topic & Practice Tests') {
      setQuizType('unranked_practice');
      setTimeLimitMinutes(0);
      setPassingPercentage(0);
      setNegativeMarks(0);
      setMaxAttempts(0);
      setEnablePracticeMode(true);
      setLockOptionOnSelect(false);
      setEnableAntiCheating(false);
      setEnableCertificate(false);
    }
  };

  const handleOpenPreview = () => {
    if (questions.length === 0) {
      alert('Add at least 1 question to preview.');
      return;
    }
    setPreviewQuiz(buildQuizObject(publishMode));
  };

  const validCount = questions.filter(q => q.questionText && q.options.length >= 2).length;

  // Whitelist Tag Input Helper Actions
  const handleEmailInputChange = (val: string) => {
    setEmailInput(val);
    if (!val.trim()) {
      setEmailSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    const typed = val.toLowerCase().trim();
    if (registeredEmails) {
      const matches = registeredEmails.filter(
        (email) => email.toLowerCase().includes(typed) && !allowedEmails.includes(email)
      );
      setEmailSuggestions(matches);
      setShowSuggestions(matches.length > 0);
    }
  };

  const addEmailTag = (email: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail) return;

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (emailRegex.test(cleanEmail) && !allowedEmails.includes(cleanEmail)) {
      setAllowedEmails([...allowedEmails, cleanEmail]);
      setEmailInput('');
      setEmailSuggestions([]);
      setShowSuggestions(false);
    }
  };

  const removeEmailTag = (emailToRemove: string) => {
    setAllowedEmails(allowedEmails.filter((email) => email !== emailToRemove));
  };

  const handleEmailKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addEmailTag(emailInput);
    } else if (e.key === 'Backspace' && !emailInput && allowedEmails.length > 0) {
      removeEmailTag(allowedEmails[allowedEmails.length - 1]);
    }
  };

  const renderSaveActionButtons = () => (
    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
      <button
        type="button"
        onClick={handleOpenPreview}
        className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer shadow-2xs"
        title="Preview how this exam looks to students before publishing"
      >
        <Eye className="w-3.5 h-3.5 text-slate-600 shrink-0" />
        <span>Preview</span>
      </button>

      {publishMode !== 'draft' ? (
        <button
          type="button"
          onClick={() => handleSaveForm('draft')}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer"
          title="Save as Draft: hidden from candidates"
        >
          <EyeOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>Save as Draft</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => handleSaveForm('immediate')}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer"
          title="Make live immediately in student catalog"
        >
          <Eye className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>Make Live Now</span>
        </button>
      )}

      <button
        type="button"
        onClick={() => handleSaveForm()}
        className={`w-full sm:w-auto px-4 py-2 rounded-xl text-white text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
          publishMode === 'immediate'
            ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
            : publishMode === 'scheduled'
              ? 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-600/20'
              : 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/20'
        }`}
      >
        {publishMode === 'immediate' && (
          <>
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span>Save &amp; Publish Live</span>
          </>
        )}
        {publishMode === 'scheduled' && (
          <>
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>Save &amp; Schedule</span>
          </>
        )}
        {publishMode === 'draft' && (
          <>
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span>Save as Draft</span>
          </>
        )}
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Top Header & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white px-4 sm:px-5 py-4 rounded-2xl border border-slate-200 shadow-xs max-w-full overflow-hidden">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            onClick={onBack}
            className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200 transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="text-base sm:text-xl font-bold text-slate-900 truncate">MCQ Verification &amp; Exam Settings</h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate" title={sourceFileName}>
              Source: <span className="font-medium text-slate-700">{sourceFileName}</span>
              <span className="mx-1.5 text-slate-300">·</span>
              <span className="font-semibold text-emerald-700">{validCount} of {questions.length} valid</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <button
            onClick={() => {
              handleAddEmptyQuestion();
              setActiveEditorTab('questions');
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span>Add Question</span>
          </button>

          {renderSaveActionButtons()}
        </div>
      </div>

      {/* Clean Segmented Tabs: Settings vs Questions */}
      <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
        <button
          type="button"
          onClick={() => setActiveEditorTab('settings')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
            activeEditorTab === 'settings'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Exam Settings</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveEditorTab('questions')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
            activeEditorTab === 'questions'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ListChecks className="w-3.5 h-3.5" />
          <span>Questions ({questions.length})</span>
        </button>
      </div>

      {/* Quiz Metadata & Advanced Rules Form */}
      {activeEditorTab === 'settings' && (
      <>
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Layers className="w-4 h-4 text-slate-600" />
          <span>Quiz Information &amp; Advanced Controls</span>
        </h3>

        {/* Publication Status & Auto-Publishing Engine */}
        <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center space-x-2.5">
              <span className="text-xs font-bold text-slate-700">Exam Visibility:</span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${
                publishMode === 'immediate'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : publishMode === 'scheduled'
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}>
                <span className={`w-2 h-2 rounded-full ${
                  publishMode === 'immediate'
                    ? 'bg-emerald-500 animate-pulse'
                    : publishMode === 'scheduled'
                      ? 'bg-indigo-500 animate-pulse'
                      : 'bg-amber-400'
                }`}></span>
                {publishMode === 'immediate'
                  ? 'Published (Live Now)'
                  : publishMode === 'scheduled'
                    ? 'Auto-Publish Scheduled'
                    : 'Draft (Hidden from Candidates)'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1 bg-slate-200/70 p-1 rounded-lg w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  setPublishMode('immediate');
                  setIsPublished(true);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  publishMode === 'immediate'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5 shrink-0" />
                <span>Live Now</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPublishMode('scheduled');
                  setIsPublished(true);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  publishMode === 'scheduled'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>Auto-Publish</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPublishMode('draft');
                  setIsPublished(false);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  publishMode === 'draft'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <EyeOff className="w-3.5 h-3.5 shrink-0" />
                <span>Draft</span>
              </button>
            </div>
          </div>

          {/* Auto-Publish Schedule Input Strip */}
          {publishMode === 'scheduled' && (
            <div className="pt-3 border-t border-slate-200/80 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="flex-1 max-w-sm">
                <label className="block text-[11px] font-bold text-indigo-900 mb-1 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-indigo-600" />
                  <span>Auto-Publish Go-Live Date & Time (IST)</span>
                </label>
                <input
                  type="datetime-local"
                  required
                  value={publishAt}
                  onChange={(e) => setPublishAt(e.target.value)}
                  className="w-full p-2 rounded-lg border border-indigo-300 bg-white font-mono text-xs font-bold text-slate-900 focus:outline-none focus:border-indigo-600"
                />
              </div>

              <div className="flex-1 text-xs">
                {publishAt ? (
                  <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 font-mono text-[11px] space-y-0.5">
                    <p className="font-sans font-semibold text-indigo-700 flex items-center gap-1">
                      <Lock className="w-3 h-3 text-indigo-600" />
                      Admin Scheduling Status (Hidden from Candidates):
                    </p>
                    <p className="font-bold">
                      {calculateTimeRemaining(publishAt).isExpired
                        ? 'Passed (Will be live immediately upon save)'
                        : `Will automatically appear on candidate portal in ${calculateTimeRemaining(publishAt).formatted}`}
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-700 font-medium bg-amber-50 p-2 rounded-lg border border-amber-200">
                    ⚠️ Select date & time above. This quiz will remain 100% hidden from candidates until that moment.
                  </p>
                )}

                {/* Timing conflict warning if publishAt > scheduledStartDateTime */}
                {publishAt && (quizType === 'scheduled_unlock' || quizType === 'live_contest') && scheduledStartDateTime && new Date(publishAt).getTime() > new Date(scheduledStartDateTime).getTime() && (
                  <div className="mt-2 p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 text-[11px] font-bold flex items-center gap-2 shadow-2xs">
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    <span>Timing Conflict: Auto-Publish date cannot be AFTER the Exam Start Time! Candidates would miss the start of the test.</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Quiz Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-semibold focus:border-indigo-500 focus:bg-white focus:outline-none"
              placeholder="e.g. Library Information Science Topic Test"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Subject / Topic</label>
            {!isCustomTopic ? (
              <select
                value={existingTopics.includes(topic) ? topic : ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setIsCustomTopic(true);
                    setTopic('');
                  } else {
                    setTopic(val);
                  }
                }}
                className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-semibold focus:border-indigo-500 focus:bg-white focus:outline-none cursor-pointer"
              >
                {!existingTopics.includes(topic) && <option value="">Select Subject / Topic...</option>}
                {existingTopics.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
                <option value="__custom__">+ Custom Subject / Topic...</option>
              </select>
            ) : (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-white border border-indigo-300 text-slate-900 text-sm font-semibold focus:border-indigo-500 focus:outline-none"
                  placeholder="Type custom subject / topic..."
                />
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomTopic(false);
                    if (!existingTopics.includes(topic)) {
                      setTopic(existingTopics[0] || 'General Knowledge');
                    }
                  }}
                  className="px-2.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  title="Back to subject dropdown"
                >
                  List
                </button>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Catalog Folder / Category
            </label>
            {!isCustomCategory ? (
              <select
                value={existingCategories.includes(category) ? category : ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setIsCustomCategory(true);
                    setCategory('');
                  } else {
                    setCategory(val);
                    applyCategoryDefaults(val);
                  }
                }}
                className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-semibold focus:border-indigo-500 focus:bg-white focus:outline-none cursor-pointer"
              >
                <option value="">Auto-detect from Title / Mode</option>
                {existingCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="__custom__">+ Custom Folder...</option>
              </select>
            ) : (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-white border border-indigo-300 text-slate-900 text-sm font-semibold focus:border-indigo-500 focus:outline-none"
                  placeholder="Type custom folder name..."
                />
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomCategory(false);
                    if (!existingCategories.includes(category)) {
                      setCategory('');
                    }
                  }}
                  className="px-2.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  title="Back to folder dropdown"
                >
                  List
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Custom Exam URL Slug Field with Live Link Preview */}
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
          <label className="block text-xs font-bold text-slate-700">
            Custom Exam URL Slug <span className="text-slate-400 font-normal">(Optional - auto-generated from title)</span>
          </label>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-slate-400 select-none hidden sm:inline">https://evalnium.com/exam/</span>
            <input
              type="text"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-').replace(/[^\w\-]/g, ''))}
              className="flex-1 min-w-0 w-full p-2 rounded-lg bg-white border border-slate-200 text-slate-900 text-xs font-mono font-semibold focus:border-indigo-500 focus:outline-none"
              placeholder={title ? title.toLowerCase().trim().replace(/['’]/g, '').replace(/\s+/g, '-').replace(/[^\w\-]/g, '') : 'e.g. five-laws-of-lis'}
            />
          </div>
          <p className="text-[11px] text-slate-500 font-mono truncate">
            🔗 Shareable Link: <span className="text-indigo-600 font-semibold">{typeof window !== 'undefined' ? window.location.origin : 'https://evalnium.com'}/exam/{slug || (title ? title.toLowerCase().trim().replace(/['’]/g, '').replace(/\s+/g, '-').replace(/[^\w\-]/g, '') : 'exam-slug')}</span>
          </p>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 text-sm font-medium focus:border-indigo-500 focus:bg-white focus:outline-none"
            placeholder="Brief details about what topics this quiz covers..."
          />
        </div>

        {/* Exam Type Selector: Practice vs Strict Live Contest */}
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2">
          <label className="block text-xs font-bold text-slate-900">Select Exam Mode & Candidate Access Rule</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => setQuizType('practice')}
              className={`p-3 rounded-lg border text-left flex items-start space-x-3 transition-all ${quizType === 'practice'
                ? 'bg-white border-blue-600 ring-1 ring-blue-600 text-blue-950 font-bold shadow-xs'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
            >
              <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5">🌐</span>
              <div>
                <p className="text-xs font-bold text-slate-900">24/7 Practice Exam</p>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5 leading-snug">Permanent live test. Immediate access with unlimited practice retakes.</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setQuizType('scheduled_unlock')}
              className={`p-3 rounded-lg border text-left flex items-start space-x-3 transition-all ${quizType === 'scheduled_unlock'
                ? 'bg-white border-indigo-600 ring-1 ring-indigo-600 text-indigo-950 font-bold shadow-xs'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
            >
              <span className="w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5">⏰</span>
              <div>
                <p className="text-xs font-bold text-slate-900">Scheduled Unlock (Daily Quiz)</p>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5 leading-snug">Live countdown until scheduled time, then unlocks permanently 24/7 for practice!</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setQuizType('live_contest')}
              className={`p-3 rounded-lg border text-left flex items-start space-x-3 transition-all ${quizType === 'live_contest'
                ? 'bg-white border-amber-600 ring-1 ring-amber-600 text-amber-950 font-bold shadow-xs'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
            >
              <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5">🏆</span>
              <div>
                <p className="text-xs font-bold text-slate-900">Strict Live Contest</p>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5 leading-snug">1-Time Lock Exam with strict start & closing window. Closes permanently after end time!</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setQuizType('unranked_practice')}
              className={`p-3 rounded-lg border text-left flex items-start space-x-3 transition-all ${quizType === 'unranked_practice'
                ? 'bg-white border-teal-600 ring-1 ring-teal-600 text-teal-950 font-bold shadow-xs'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
            >
              <span className="w-5 h-5 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5">🛡️</span>
              <div>
                <p className="text-xs font-bold text-slate-900">Practice Quiz (No Ranking)</p>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5 leading-snug">Self-assessment test. Score is not published on public rankings.</p>
              </div>
            </button>
          </div>

          {quizType === 'scheduled_unlock' && (
            <div className="pt-3 border-t border-slate-200">
              <div className="max-w-md">
                <label className="block text-xs font-bold text-slate-800 mb-1 flex items-center space-x-1">
                  <Clock className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Scheduled Unlock Date & Time (IST)</span>
                </label>
                <input
                  type="datetime-local"
                  required
                  value={scheduledStartDateTime}
                  onChange={(e) => setScheduledStartDateTime(e.target.value)}
                  className={`w-full p-2 rounded-lg border bg-white font-mono text-xs font-bold text-slate-900 focus:outline-none ${
                    !scheduledStartDateTime ? 'border-indigo-400 focus:border-indigo-600' : 'border-indigo-300 focus:border-indigo-600'
                  }`}
                />
                {!scheduledStartDateTime ? (
                  <p className="text-[11px] font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded mt-1.5 flex items-center gap-1.5 shadow-2xs">
                    <span>⏰ Required: Select the unlock date & time for this Daily Quiz.</span>
                  </p>
                ) : (
                  <div className="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200/80 rounded px-2.5 py-1 mt-1.5 font-mono flex items-center justify-between shadow-2xs">
                    <span className="font-sans font-semibold text-[10px] text-indigo-700 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-indigo-600" />
                      Card Countdown Preview:
                    </span>
                    <span className="font-bold tabular-nums">
                      {calculateTimeRemaining(scheduledStartDateTime).isExpired
                        ? 'Passed (Unlocked & Live 24/7)'
                        : `Unlocks in ${calculateTimeRemaining(scheduledStartDateTime).formatted}`}
                    </span>
                  </div>
                )}
                <p className="text-[10px] text-slate-500 mt-1 font-medium">
                  Paper will display a ticking countdown until this exact time, then automatically unlock permanently for 24/7 practice (no closing time needed).
                </p>
              </div>
            </div>
          )}

          {quizType === 'live_contest' && (
            <div className="pt-3 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1 flex items-center space-x-1">
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                  <span>Contest Official Start Date & Time (IST)</span>
                </label>
                <input
                  type="datetime-local"
                  required
                  value={scheduledStartDateTime}
                  onChange={(e) => {
                    const newStart = e.target.value;
                    setScheduledStartDateTime(newStart);
                    if (newStart && timeLimitMinutes > 0) {
                      const autoEnd = addMinutesToDateTimeLocal(newStart, timeLimitMinutes);
                      if (autoEnd) setScheduledEndDateTime(autoEnd);
                    }
                  }}
                  className={`w-full p-2 rounded-lg border bg-white font-mono text-xs font-bold text-slate-900 focus:outline-none ${
                    !scheduledStartDateTime ? 'border-amber-400 focus:border-amber-600' : 'border-amber-300 focus:border-amber-600'
                  }`}
                />
                {!scheduledStartDateTime ? (
                  <p className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded mt-1.5 flex items-center gap-1.5 shadow-2xs">
                    <span>⚠️ Required: Set contest official start date & time.</span>
                  </p>
                ) : (
                  <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded px-2.5 py-1 mt-1.5 font-mono flex items-center justify-between shadow-2xs">
                    <span className="font-sans font-semibold text-[10px] text-amber-700 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-amber-600" />
                      Card Countdown Preview:
                    </span>
                    <span className="font-bold tabular-nums">
                      {calculateTimeRemaining(scheduledStartDateTime).isExpired
                        ? 'Passed (Unlocked)'
                        : `Starts in ${calculateTimeRemaining(scheduledStartDateTime).formatted}`}
                    </span>
                  </div>
                )}
                <p className="text-[10px] text-slate-500 mt-1 font-medium">Candidates CANNOT start test before this exact time.</p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-800 flex items-center space-x-1">
                    <Clock className="w-3.5 h-3.5 text-rose-600" />
                    <span>Contest Official Closing Date & Time (IST)</span>
                  </label>
                  {scheduledStartDateTime && timeLimitMinutes > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const auto = addMinutesToDateTimeLocal(scheduledStartDateTime, timeLimitMinutes);
                        if (auto) setScheduledEndDateTime(auto);
                      }}
                      className="text-[10px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-0.5 rounded transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                      title="Auto-calculate: Start Time + Exam Duration"
                    >
                      <span>⚡ Auto-fill: +{timeLimitMinutes}m</span>
                    </button>
                  )}
                </div>
                <input
                  type="datetime-local"
                  required
                  value={scheduledEndDateTime}
                  onChange={(e) => setScheduledEndDateTime(e.target.value)}
                  className={`w-full p-2 rounded-lg border bg-white font-mono text-xs font-bold text-slate-900 focus:outline-none ${
                    !scheduledEndDateTime ? 'border-rose-400 focus:border-rose-600' : 'border-rose-300 focus:border-rose-600'
                  }`}
                />
                {!scheduledEndDateTime ? (
                  <p className="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded mt-1.5 flex items-center gap-1.5 shadow-2xs">
                    <span>⚠️ Required: Set contest official closing date & time.</span>
                  </p>
                ) : (
                  <div className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200/80 rounded px-2.5 py-1 mt-1.5 font-mono flex items-center justify-between shadow-2xs">
                    <span className="font-sans font-semibold text-[10px] text-rose-700 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-rose-600" />
                      Closes in:
                    </span>
                    <span className="font-bold tabular-nums">
                      {calculateTimeRemaining(scheduledEndDateTime).isExpired
                        ? 'Closed (Ended)'
                        : calculateTimeRemaining(scheduledEndDateTime).formatted}
                    </span>
                  </div>
                )}
                <p className="text-[10px] text-slate-500 mt-1 font-medium">New entries stop after this time. Choose closing rule below.</p>
              </div>

              {/* Admin Control: Contest Closing Behavior (Option A vs Option B) */}
              <div className="md:col-span-2 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <label className="block text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                  Closing Time Rule (For Candidates Already Taking the Exam)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setContestEndBehavior('allow_full_duration')}
                    className={`text-left p-3 rounded-lg border transition-all cursor-pointer ${
                      contestEndBehavior === 'allow_full_duration'
                        ? 'bg-indigo-50 border-indigo-500 ring-1 ring-indigo-500'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">Allow Full Exam Duration</span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Recommended
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                      Entry closes at End Time, but candidates who started before closing time get their full {timeLimitMinutes || 60} mins to finish and submit.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setContestEndBehavior('strict_cutoff')}
                    className={`text-left p-3 rounded-lg border transition-all cursor-pointer ${
                      contestEndBehavior === 'strict_cutoff'
                        ? 'bg-rose-50 border-rose-500 ring-1 ring-rose-500'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">Strict Hard Cutoff</span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200">
                        Auto-Submit
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                      Everyone&apos;s timer caps at the exact Closing Time and auto-submits sharply when the contest window closes.
                    </p>
                  </button>
                </div>
              </div>

              {/* Date Conflict Alert Banner */}
              {scheduledStartDateTime && scheduledEndDateTime && new Date(scheduledEndDateTime).getTime() <= new Date(scheduledStartDateTime).getTime() && (
                <div className="md:col-span-2 p-2.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-2 shadow-2xs">
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>Date Conflict Error: Closing Date & Time must be strictly AFTER the Start Date & Time!</span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
              <span className="flex items-center space-x-1">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                <span>Time Limit (Mins)</span>
              </span>
              {timeLimitMinutes === 0 && (
                <span className="text-[10px] text-indigo-600 font-bold bg-indigo-50 px-1.5 py-0.2 rounded border border-indigo-200">
                  Untimed Practice
                </span>
              )}
            </label>
            <input
              type="number"
              min={0}
              max={360}
              value={timeLimitMinutes}
              onChange={(e) => {
                const val = e.target.value === '' ? 0 : Math.max(0, parseInt(e.target.value) || 0);
                setTimeLimitMinutes(val);
                if (quizType === 'live_contest' && scheduledStartDateTime && val > 0) {
                  const autoEnd = addMinutesToDateTimeLocal(scheduledStartDateTime, val);
                  if (autoEnd) setScheduledEndDateTime(autoEnd);
                }
                if (timingMode === 'question' && questions.length > 0 && val > 0) {
                  setQuestionTimeLimitSeconds(Math.round((val * 60) / questions.length));
                }
              }}
              className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-mono font-bold focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <p className="text-[10px] text-slate-500 font-medium mt-1">
              {timeLimitMinutes === 0 ? "⚡ 0 = Untimed Practice (No countdown)" : "Exam countdown timer in minutes"}
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
              <span className="flex items-center space-x-1">
                <Award className="w-3.5 h-3.5 text-emerald-600" />
                <span>Passing %</span>
              </span>
              {passingPercentage === 0 && (
                <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                  No Cutoff
                </span>
              )}
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={passingPercentage}
              onChange={(e) => {
                const val = e.target.value === '' ? 0 : Math.max(0, Math.min(100, parseInt(e.target.value) || 0));
                setPassingPercentage(val);
              }}
              className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-mono font-bold focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <p className="text-[10px] text-slate-500 font-medium mt-1">
              {passingPercentage === 0 ? "⚡ 0 = No Pass/Fail cutoff (Self-Assessment)" : "Minimum score % required to qualify"}
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center space-x-1">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
              <span>Negative Marking</span>
            </label>
            <select
              value={negativeMarks}
              onChange={(e) => setNegativeMarks(parseFloat(e.target.value))}
              className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-bold focus:border-indigo-500 focus:bg-white focus:outline-none"
            >
              <option value={0}>None (0 Marks)</option>
              <option value={0.25}>-0.25 Marks (25%)</option>
              <option value={0.33}>-0.33 Marks (1/3rd)</option>
              <option value={0.5}>-0.50 Marks (50%)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Difficulty Level</label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
              className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-bold focus:border-indigo-500 focus:bg-white focus:outline-none"
            >
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
          </div>
        </div>

        {/* --- Smart Badge & Candidate Card Presentation (Items 12 & 13) --- */}
        <div className="bg-slate-50 p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center space-x-2.5">
              <span className="w-6 h-6 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs shrink-0">
                🏷️
              </span>
              <div>
                <h4 className="text-xs font-bold text-slate-900">Card Badge & Visual Presentation</h4>
                <p className="text-[11px] text-slate-500 font-medium">Auto-detection from title/mode, custom label overrides, auto-expiry, and student card toggles.</p>
              </div>
            </div>

            {/* Real-time Top Strip & Badge Preview */}
            <div className="flex items-center gap-2.5 bg-white px-3 py-1.5 rounded-lg border border-slate-200 shadow-2xs">
              <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400">Card Preview:</span>
              <div className="flex items-center gap-2">
                <span
                  className={`w-6 h-1.5 rounded-full ${previewAccent.topStripClass} shadow-2xs`}
                  title={`Top Accent Strip: ${previewAccent.topStripClass}`}
                />
                {showBadge && previewBadge ? (
                  <span className={`inline-flex items-center font-mono font-bold tracking-wider uppercase border text-[10.5px] px-2 py-0.5 rounded-md shadow-2xs ${previewBadge.colorClass}`}>
                    {previewBadge.text}
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-400 font-mono italic">No badge</span>
                )}
              </div>
            </div>
          </div>

          {/* Quick-Preset Pills */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Quick Badge Presets:</label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCustomBadge('')}
                className={`px-2.5 py-1 rounded-md text-xs font-mono font-bold border transition-all cursor-pointer ${
                  !customBadge
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                ⚡ Auto-Detect (Recommended)
              </button>
              {[
                { label: '🔥 NEW', val: 'NEW' },
                { label: '📚 PYQ ARCHIVE', val: 'PYQ ARCHIVE' },
                { label: '⚡ FULL MOCK', val: 'FULL MOCK' },
                { label: '🎯 TOPIC TEST', val: 'TOPIC TEST' },
                { label: '⭐ SCHOLARSHIP', val: 'SCHOLARSHIP' },
                { label: '📝 CHAPTER TEST', val: 'CHAPTER TEST' },
                { label: '🏅 SPECIAL', val: 'SPECIAL' },
              ].map((preset) => {
                const isSelected = customBadge.trim().toUpperCase() === preset.val;
                return (
                  <button
                    key={preset.val}
                    type="button"
                    onClick={() => setCustomBadge(isSelected ? '' : preset.val)}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono font-bold border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-slate-500 font-medium mt-1">
              {!customBadge
                ? `Auto-detect active: Mode "${quizType === 'live_contest' ? 'Strict Live Contest' : quizType === 'scheduled_unlock' ? 'Daily Quiz' : quizType === 'unranked_practice' ? 'Practice Quiz (No Ranking)' : '24/7 Practice'}" currently resolves to: "${previewBadge?.text || 'Standard Paper'}"`
                : `Custom override active ("${customBadge}"). Click "Auto-Detect" anytime to restore automatic categorization.`}
            </p>
          </div>

          {/* Custom Badge Text & Expiry Inputs */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-200/80">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Custom Badge Text (Optional Override)
              </label>
              <input
                type="text"
                value={customBadge}
                onChange={(e) => setCustomBadge(e.target.value)}
                placeholder="e.g. DAY 2 SPECIAL, UGC NET 2024, FINAL MOCK"
                maxLength={30}
                className="w-full p-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-600"
              />
              <p className="text-[10px] text-slate-400 mt-0.5">Leave blank to use automatic smart title detection.</p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[11px] font-bold text-slate-700">
                  Badge Auto-Expiry Date & Time (Optional)
                </label>
                {badgeExpiresAt && (
                  <button
                    type="button"
                    onClick={() => setBadgeExpiresAt('')}
                    className="text-[10px] text-rose-600 hover:underline font-bold cursor-pointer"
                  >
                    Clear Expiry
                  </button>
                )}
              </div>
              <input
                type="datetime-local"
                value={badgeExpiresAt}
                onChange={(e) => setBadgeExpiresAt(e.target.value)}
                className="w-full p-2 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold text-slate-900 focus:outline-none focus:border-indigo-600"
              />
              <p className="text-[10px] text-slate-500 mt-0.5">
                {badgeExpiresAt
                  ? `Badge will automatically disappear on candidate portal on ${new Date(badgeExpiresAt).toLocaleString()}.`
                  : 'Never expires. Set a date if you want e.g. "NEW" badge to disappear after 3 days.'}
              </p>
            </div>
          </div>

          {/* Card Display Controls (Item 13) */}
          <div className="pt-2 border-t border-slate-200/80">
            <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Candidate Portal Display Toggles:</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-slate-200 cursor-pointer hover:border-slate-300 text-xs font-medium text-slate-800 shadow-2xs">
                <input
                  type="checkbox"
                  checked={showBadge}
                  onChange={(e) => setShowBadge(e.target.checked)}
                  className="w-3.5 h-3.5 text-indigo-600 rounded focus:ring-indigo-500"
                />
                <span>Show Badge on Card</span>
              </label>

              {(quizType === 'scheduled_unlock' || quizType === 'live_contest' || publishMode === 'scheduled') && (
                <>
                  <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-slate-200 cursor-pointer hover:border-slate-300 text-xs font-medium text-slate-800 shadow-2xs">
                    <input
                      type="checkbox"
                      checked={showCountdown}
                      onChange={(e) => setShowCountdown(e.target.checked)}
                      className="w-3.5 h-3.5 text-indigo-600 rounded focus:ring-indigo-500"
                    />
                    <span>Show Countdown Timer</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-slate-200 cursor-pointer hover:border-slate-300 text-xs font-medium text-slate-800 shadow-2xs">
                    <input
                      type="checkbox"
                      checked={showDates}
                      onChange={(e) => setShowDates(e.target.checked)}
                      className="w-3.5 h-3.5 text-indigo-600 rounded focus:ring-indigo-500"
                    />
                    <span>Show Scheduled Dates</span>
                  </label>
                </>
              )}
            </div>
            {(quizType === 'practice' || quizType === 'unranked_practice') && publishMode !== 'scheduled' && (
              <p className="text-[10px] text-slate-400 font-medium italic mt-1.5">
                ⚡ Practice papers are permanently available — countdown timer & scheduled dates only apply to Scheduled Daily Quizzes & Live Contests.
              </p>
            )}
          </div>
        </div>

        {/* --- Granular Security & Timing Control Panel --- */}
        <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
          <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider flex items-center space-x-2">
            <ShieldAlert className="w-4 h-4 text-indigo-600" />
            <span>Granular Anti-Cheating & Exam Timing Rules</span>
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Certificate Switch */}
            <label className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between cursor-pointer hover:border-slate-300">
              <div>
                <span className="text-xs font-bold text-slate-900 block">📜 Merit Certificate Download</span>
                <span className="text-[11px] text-slate-500 font-medium block">Allow candidate to download PDF Certificate on passing</span>
              </div>
              <input
                type="checkbox"
                checked={enableCertificate}
                onChange={(e) => setEnableCertificate(e.target.checked)}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
              />
            </label>

            {/* Anti Cheating Switch */}
            <label className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between cursor-pointer hover:border-slate-300">
              <div>
                <span className="text-xs font-bold text-slate-900 block">⚠️ Tab-Switch Anti-Cheating Warning</span>
                <span className="text-[11px] text-slate-500 font-medium block">Auto-submit exam after tab-switching violations</span>
              </div>
              <input
                type="checkbox"
                checked={enableAntiCheating}
                onChange={(e) => {
                  setEnableAntiCheating(e.target.checked);
                  if (!e.target.checked) setEnableCameraProctoring(false);
                }}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
              />
            </label>

            {enableAntiCheating && (
              <label className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between cursor-pointer hover:border-slate-300 ml-3 sm:ml-4">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">📷 Enable Camera Proctoring (Webcam Snapshots)</span>
                  <span className="text-[11px] text-slate-500 font-medium block">
                    Captures a webcam photo into MySQL on each violation (viewable in Admin Activity Logs → Camera Snapshots)
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={enableCameraProctoring}
                  onChange={(e) => setEnableCameraProctoring(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                />
              </label>
            )}

            {/* Anti-Piracy Question Copy Protection */}
            <label className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between cursor-pointer hover:border-slate-300">
              <div>
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-indigo-600" />
                  🔒 Prevent Question Copying (Anti-Piracy Guard)
                </span>
                <span className="text-[11px] text-slate-500 font-medium block">
                  Disables text selection, copy shortcuts, and right-click during exam
                </span>
              </div>
              <input
                type="checkbox"
                checked={preventQuestionCopy}
                onChange={(e) => setPreventQuestionCopy(e.target.checked)}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
              />
            </label>

            {/* Anti-Screenshot & Screen Capture Protection */}
            <label className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between cursor-pointer hover:border-slate-300">
              <div>
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
                  📸 Block Screenshots & Screen Capture Shield
                </span>
                <span className="text-[11px] text-slate-500 font-medium block">
                  Blackouts screen on focus loss (Win+Shift+S), blocks PrtScn key, and disables Print/PDF
                </span>
              </div>
              <input
                type="checkbox"
                checked={preventScreenshot}
                onChange={(e) => setPreventScreenshot(e.target.checked)}
                className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500"
              />
            </label>

            {/* Candidate Forensic Watermark Switch */}
            <label className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between cursor-pointer hover:border-slate-300">
              <div>
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Fingerprint className="w-3.5 h-3.5 text-blue-600" />
                  💧 Candidate Forensic Watermark (Camera Shield)
                </span>
                <span className="text-[11px] text-slate-500 font-medium block">
                  Stamps candidate Name, Email & UID across questions to deter mobile camera leaks
                </span>
              </div>
              <input
                type="checkbox"
                checked={enableWatermark}
                onChange={(e) => setEnableWatermark(e.target.checked)}
                className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
              />
            </label>

            {/* Score-Only Result Mode (Hide Questions & Answer Key after Submit) */}
            <label className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between cursor-pointer hover:border-slate-300">
              <div>
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-600" />
                  Score-Only Result (Hide Questions After Submit)
                </span>
                <span className="text-[11px] text-slate-500 font-medium block">
                  Candidates see Score, Rank &amp; Certificate only — question paper &amp; answer key stay hidden in Result Review
                </span>
              </div>
              <input
                type="checkbox"
                checked={hideResultQuestions}
                onChange={(e) => setHideResultQuestions(e.target.checked)}
                className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500"
              />
            </label>

            {/* Outgoing Candidate Email Notification Switch */}
            <label className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 flex items-center justify-between cursor-pointer hover:border-blue-300 transition-colors">
              <div>
                <span className="text-xs font-bold text-blue-950 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-blue-600" />
                  📢 Notify Candidates via Email
                </span>
                <span className="text-[11px] text-blue-700/80 font-medium block">
                  Automatically dispatch "New Assessment Available" email alerts to all verified students upon publishing
                </span>
              </div>
              <input
                type="checkbox"
                checked={notifyCandidates}
                onChange={(e) => setNotifyCandidates(e.target.checked)}
                className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
              />
            </label>


            {/* Max Tab Switches */}
            {enableAntiCheating && (
              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">🚨 Violations Before Auto-Submit</span>
                  <span className="text-[11px] text-slate-500 font-medium block">Also triggers on window blur (Alt+Tab) and significant resize (split-screen)</span>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {[1, 2, 3, 5].map(n => (
                    <button key={n} type="button" onClick={() => setMaxTabSwitches(n)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${maxTabSwitches === n ? 'bg-rose-600 text-white border-rose-700' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                        }`}>
                      {n} Violation{n > 1 ? 's' : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Max Attempts Control */}
            <div className="p-3 rounded-xl bg-white border border-slate-200 md:col-span-2 space-y-2">
              <div>
                <span className="text-xs font-bold text-slate-900 block">🔁 Retake / Attempt Limit</span>
                <span className="text-[11px] text-slate-500 font-medium block">Control how many times a candidate can attempt this exam</span>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {[{ label: 'Unlimited', value: 0 }, { label: '1 Attempt', value: 1 }, { label: '2 Attempts', value: 2 }, { label: '3 Attempts', value: 3 }].map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMaxAttempts(opt.value)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${maxAttempts === opt.value
                      ? 'bg-indigo-600 text-white border-indigo-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                      }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Result Announcement Date/Time */}
          <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
            <div>
              <span className="text-xs font-bold text-slate-900 block">📅 Result Announcement Date &amp; Time</span>
              <span className="text-[11px] text-slate-500 font-medium block">Leave blank for instant results. Set a future date to hide scores &amp; leaderboard until announced.</span>
            </div>
            <input
              type="datetime-local"
              value={resultAnnouncementDateTime}
              onChange={(e) => setResultAnnouncementDateTime(e.target.value)}
              className="w-full sm:w-72 px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono focus:outline-none focus:border-indigo-500"
            />
            {resultAnnouncementDateTime && (
              <div className="pt-2 border-t border-slate-100 flex flex-col gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoEmailResults}
                    onChange={(e) => setAutoEmailResults(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300"
                  />
                  <span>Auto-email official scorecard &amp; marks to candidates when announcement time arrives</span>
                </label>
                <div>
                  <button type="button" onClick={() => setResultAnnouncementDateTime('')}
                    className="text-[11px] text-rose-600 hover:underline font-semibold">
                    Clear (revert to instant results)
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Timing Mode Radio Selector */}
          <div className="pt-2">
            <label className="block text-xs font-bold text-slate-800 mb-2">Exam Timing Control Mode</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => setTimingMode('quiz')}
                className={`p-3 rounded-xl border text-left text-xs font-bold transition-all ${timingMode === 'quiz' ? 'bg-indigo-50 border-indigo-600 text-indigo-900' : 'bg-white border-slate-200 text-slate-700'
                  }`}
              >
                ⏱️ Standard Quiz Time ({timeLimitMinutes} Mins)
              </button>

              <button
                type="button"
                onClick={() => setTimingMode('sectional')}
                className={`p-3 rounded-xl border text-left text-xs font-bold transition-all ${timingMode === 'sectional' ? 'bg-indigo-50 border-indigo-600 text-indigo-900' : 'bg-white border-slate-200 text-slate-700'
                  }`}
              >
                📊 Sectional Timed Mode
              </button>

              <button
                type="button"
                onClick={() => setTimingMode('question')}
                className={`p-3 rounded-xl border text-left text-xs font-bold transition-all ${timingMode === 'question' ? 'bg-indigo-50 border-indigo-600 text-indigo-900' : 'bg-white border-slate-200 text-slate-700'
                  }`}
              >
                ⚡ Question-Wise Timer
              </button>
            </div>
          </div>

          {/* Question Display Layout Control */}
          <div className="pt-2">
            <label className="block text-xs font-bold text-slate-800 mb-2 flex items-center space-x-1">
              <Layers className="w-3.5 h-3.5 text-indigo-600" />
              <span>Question Screen Display Layout Controls (Exam Interface Mode)</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => setQuestionViewMode('both')}
                className={`p-3 rounded-xl border text-left text-xs font-bold transition-all ${questionViewMode === 'both' ? 'bg-indigo-50 border-indigo-600 text-indigo-900 shadow-xs' : 'bg-white border-slate-200 text-slate-700'
                  }`}
              >
                🔄 Both Options Allowed (Candidate Choice)
              </button>

              <button
                type="button"
                onClick={() => setQuestionViewMode('single_only')}
                className={`p-3 rounded-xl border text-left text-xs font-bold transition-all ${questionViewMode === 'single_only' ? 'bg-indigo-50 border-indigo-600 text-indigo-900 shadow-xs' : 'bg-white border-slate-200 text-slate-700'
                  }`}
              >
                📄 Force 1 Question / Screen Only
              </button>

              <button
                type="button"
                onClick={() => setQuestionViewMode('all_only')}
                className={`p-3 rounded-xl border text-left text-xs font-bold transition-all ${questionViewMode === 'all_only' ? 'bg-indigo-50 border-indigo-600 text-indigo-900 shadow-xs' : 'bg-white border-slate-200 text-slate-700'
                  }`}
              >
                📜 Force All Questions On 1 Screen
              </button>
            </div>
          </div>

          {/* Interactive Sectional Builder — Redesigned */}
          {timingMode === 'sectional' && (() => {
            const totalAssigned = sections.reduce((s, sec) => s + (sec.assignmentMode === 'manual' ? sec.manualQuestionIds.length : sec.questionCount), 0);
            const totalTime = sections.reduce((s, sec) => s + sec.timeLimitMinutes, 0);
            const isOverAssigned = totalAssigned > questions.length;
            const isUnderAssigned = totalAssigned < questions.length;

            const redistributeQuestions = (newSections: typeof sections) => {
              const n = newSections.length;
              if (n === 0) return newSections;
              const base = Math.floor(questions.length / n);
              const remainder = questions.length % n;
              const totalMins = timeLimitMinutes;
              return newSections.map((sec, i) => {
                const qCount = base + (i < remainder ? 1 : 0);
                const minsForSec = Math.max(1, Math.round((qCount / questions.length) * totalMins));
                return { ...sec, questionCount: qCount, timeLimitMinutes: minsForSec };
              });
            };

            return (
              <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-4">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h5 className="text-xs font-extrabold text-slate-900 flex items-center space-x-1">
                      <span>📊 Sectional Exam Breakdown</span>
                    </h5>
                    <p className="text-[11px] text-slate-500 mt-0.5">Each section gets its own timer. Questions are assigned sequentially (auto) or hand-picked (manual).</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const newSec: typeof sections[0] = {
                        id: `sec_${Date.now()}`,
                        sectionName: `Section ${sections.length + 1}: New Subject`,
                        questionCount: 0,
                        timeLimitMinutes: 0,
                        assignmentMode: 'auto',
                        manualQuestionIds: [],
                        expanded: false,
                      };
                      const updated = redistributeQuestions([...sections, newSec]);
                      setSections(updated);
                      // Sync total time
                      const newTotal = updated.reduce((s, sec) => s + sec.timeLimitMinutes, 0);
                      setTimeLimitMinutes(Math.max(1, newTotal));
                    }}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 text-xs font-bold flex items-center space-x-1 shadow-sm"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Section</span>
                  </button>
                </div>

                {/* Validation Bar */}
                <div className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-bold ${isOverAssigned ? 'bg-rose-50 border border-rose-300 text-rose-700'
                  : isUnderAssigned ? 'bg-amber-50 border border-amber-300 text-amber-700'
                    : 'bg-emerald-50 border border-emerald-300 text-emerald-700'
                  }`}>
                  <span>
                    {isOverAssigned ? '⚠️' : isUnderAssigned ? '⚡' : '✅'}
                    &nbsp;Questions assigned: <span className="font-mono">{totalAssigned}</span> / <span className="font-mono">{questions.length}</span>
                    {isOverAssigned && ' — Over-assigned! Reduce question counts.'}
                    {isUnderAssigned && ` — ${questions.length - totalAssigned} questions unassigned`}
                    {!isOverAssigned && !isUnderAssigned && ' — All questions assigned perfectly!'}
                  </span>
                  <span className="text-slate-500 font-medium">Total time: <span className="font-mono font-bold text-slate-800">{totalTime} mins</span></span>
                </div>

                {/* Section Rows */}
                <div className="space-y-3">
                  {sections.map((sec, secIdx) => {
                    // Calculate auto-range start index for display
                    let rangeStart = 1;
                    for (let i = 0; i < secIdx; i++) {
                      rangeStart += sections[i].assignmentMode === 'manual'
                        ? sections[i].manualQuestionIds.length
                        : sections[i].questionCount;
                    }
                    const rangeEnd = rangeStart + (sec.assignmentMode === 'auto' ? sec.questionCount : sec.manualQuestionIds.length) - 1;

                    return (
                      <div key={sec.id} className="rounded-xl border border-slate-200 overflow-hidden">
                        {/* Section Card Top Row */}
                        <div className="p-3 bg-slate-50 grid grid-cols-12 gap-2 items-end">
                          {/* Section Name */}
                          <div className="col-span-12 sm:col-span-4">
                            <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Section Name</label>
                            <input
                              type="text"
                              value={sec.sectionName}
                              onChange={(e) => {
                                setSections(sections.map(s => s.id === sec.id ? { ...s, sectionName: e.target.value } : s));
                              }}
                              className="w-full p-2 rounded-lg border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:border-indigo-400"
                            />
                          </div>

                          {/* Questions Count (auto mode only) */}
                          <div className="col-span-5 sm:col-span-2">
                            <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                              {sec.assignmentMode === 'auto' ? 'Questions Count' : 'Selected Qs'}
                            </label>
                            {sec.assignmentMode === 'auto' ? (
                              <input
                                type="number"
                                min={1}
                                max={questions.length}
                                value={sec.questionCount}
                                onChange={(e) => {
                                  const newCount = parseInt(e.target.value) || 1;
                                  const updatedSections = sections.map(s => s.id === sec.id ? { ...s, questionCount: newCount } : s);
                                  const newTotal = updatedSections.reduce((sum, s) => sum + s.timeLimitMinutes, 0);
                                  setSections(updatedSections);
                                  setTimeLimitMinutes(Math.max(1, newTotal));
                                }}
                                className="w-full p-2 rounded-lg border border-slate-300 text-xs font-bold bg-white font-mono focus:outline-none focus:border-indigo-400"
                              />
                            ) : (
                              <div className="p-2 rounded-lg border border-slate-200 bg-white text-xs font-mono font-bold text-indigo-700">
                                {sec.manualQuestionIds.length} picked
                              </div>
                            )}
                          </div>

                          {/* Time Limit */}
                          <div className="col-span-5 sm:col-span-2">
                            <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Time (Mins)</label>
                            <input
                              type="number"
                              min={1}
                              max={300}
                              value={sec.timeLimitMinutes}
                              onChange={(e) => {
                                const newMins = parseInt(e.target.value) || 1;
                                const updatedSections = sections.map(s => s.id === sec.id ? { ...s, timeLimitMinutes: newMins } : s);
                                setSections(updatedSections);
                                // Sync total time limit
                                const newTotal = updatedSections.reduce((sum, s) => sum + s.timeLimitMinutes, 0);
                                setTimeLimitMinutes(Math.max(1, newTotal));
                              }}
                              className="w-full p-2 rounded-lg border border-slate-300 text-xs font-bold bg-white font-mono focus:outline-none focus:border-indigo-400"
                            />
                          </div>

                          {/* Auto/Manual toggle + Expand + Delete */}
                          <div className="col-span-12 sm:col-span-4 flex items-center justify-end space-x-1.5">
                            {/* Auto range badge */}
                            {sec.assignmentMode === 'auto' && sec.questionCount > 0 && (
                              <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-1 rounded-md whitespace-nowrap">
                                Q{rangeStart}–Q{Math.min(rangeEnd, questions.length)}
                              </span>
                            )}
                            <button
                              type="button"
                              title={sec.assignmentMode === 'auto' ? 'Switch to Manual Question Pick' : 'Switch to Auto Range'}
                              onClick={() => {
                                setSections(sections.map(s => s.id === sec.id
                                  ? { ...s, assignmentMode: s.assignmentMode === 'auto' ? 'manual' : 'auto', expanded: s.assignmentMode === 'auto' ? true : false }
                                  : s
                                ));
                              }}
                              className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-all ${sec.assignmentMode === 'manual'
                                ? 'bg-violet-50 border-violet-400 text-violet-700 hover:bg-violet-100'
                                : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                                }`}
                            >
                              {sec.assignmentMode === 'auto' ? '🎯 Manual Pick' : '⚡ Auto Range'}
                            </button>
                            <button
                              type="button"
                              title="Expand / Collapse"
                              onClick={() => {
                                setSections(sections.map(s => s.id === sec.id ? { ...s, expanded: !s.expanded } : s));
                              }}
                              className="p-1.5 rounded-md bg-white border border-slate-300 text-slate-500 hover:text-indigo-600 hover:border-indigo-400 transition-all text-[10px] font-bold"
                            >
                              {sec.expanded ? '▲' : '▼'}
                            </button>
                            <button
                              type="button"
                              title="Delete Section"
                              disabled={sections.length <= 1}
                              onClick={() => {
                                const remaining = sections.filter(s => s.id !== sec.id);
                                const updated = redistributeQuestions(remaining);
                                setSections(updated);
                                const newTotal = updated.reduce((sum, s) => sum + s.timeLimitMinutes, 0);
                                setTimeLimitMinutes(Math.max(1, newTotal));
                              }}
                              className="p-1.5 rounded-md bg-white border border-rose-200 text-rose-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Expanded Manual Picker */}
                        {sec.expanded && sec.assignmentMode === 'manual' && (
                          <div className="p-3 bg-white border-t border-slate-100">
                            <p className="text-[10px] font-bold text-slate-500 mb-2">Click questions to add/remove from this section:</p>
                            <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                              {questions.map((q, qIdx) => {
                                const qId = q.tempId || `q_${qIdx}`;
                                const isSelected = sec.manualQuestionIds.includes(qId);
                                // Check if this question is used in another section
                                const usedInOther = sections.some(s => s.id !== sec.id && s.assignmentMode === 'manual' && s.manualQuestionIds.includes(qId));
                                return (
                                  <button
                                    key={qId}
                                    type="button"
                                    disabled={usedInOther}
                                    title={usedInOther ? 'Already used in another section' : `Q${qIdx + 1}: ${q.questionText?.slice(0, 60)}...`}
                                    onClick={() => {
                                      const newIds = isSelected
                                        ? sec.manualQuestionIds.filter(id => id !== qId)
                                        : [...sec.manualQuestionIds, qId];
                                      setSections(sections.map(s => s.id === sec.id ? { ...s, manualQuestionIds: newIds } : s));
                                    }}
                                    className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-all ${usedInOther
                                      ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                      : isSelected
                                        ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm'
                                        : 'bg-white border-slate-300 text-slate-600 hover:border-indigo-400 hover:text-indigo-700'
                                      }`}
                                  >
                                    Q{qIdx + 1}
                                  </button>
                                );
                              })}
                            </div>
                            <p className="text-[10px] text-slate-400 mt-2">{sec.manualQuestionIds.length} question{sec.manualQuestionIds.length !== 1 ? 's' : ''} selected for this section.</p>
                          </div>
                        )}

                        {/* Expanded Auto Range Info */}
                        {sec.expanded && sec.assignmentMode === 'auto' && (
                          <div className="p-3 bg-white border-t border-slate-100">
                            <p className="text-[10px] font-bold text-slate-500 mb-2">Auto-assigned questions (sequential range):</p>
                            <div className="flex flex-wrap gap-1.5">
                              {(() => {
                                const startIdx = rangeStart - 1;
                                return questions.slice(startIdx, startIdx + sec.questionCount).map((q, i) => (
                                  <span key={q.tempId || i} className="px-2 py-1 rounded-md text-[10px] font-bold bg-indigo-50 border border-indigo-200 text-indigo-700">
                                    Q{startIdx + i + 1}
                                  </span>
                                ));
                              })()}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Redistribute & Reset Button */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      const updated = redistributeQuestions(sections);
                      setSections(updated);
                      const newTotal = updated.reduce((sum, s) => sum + s.timeLimitMinutes, 0);
                      setTimeLimitMinutes(Math.max(1, newTotal));
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-300 hover:bg-amber-100 text-xs font-bold flex items-center space-x-1"
                  >
                    <span>⚖️ Auto-Redistribute Questions Evenly</span>
                  </button>
                  <span className="text-[10px] text-slate-400 font-medium">Main timer syncs automatically</span>
                </div>

                {/* Checkboxes */}
                <div className="space-y-2 pt-2 border-t border-slate-100 text-xs font-bold text-slate-800">
                  <label className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      checked={preventPreviousSectionReturn}
                      onChange={(e) => setPreventPreviousSectionReturn(e.target.checked)}
                      className="rounded text-indigo-600"
                    />
                    <span>Prevent candidate from returning to previous sections</span>
                  </label>
                  <label className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      checked={preventEarlyNextSection}
                      onChange={(e) => setPreventEarlyNextSection(e.target.checked)}
                      className="rounded text-indigo-600"
                    />
                    <span>Prevent candidate from moving to next section until current section time ends</span>
                  </label>
                  {preventEarlyNextSection && (
                    <label className="flex items-center space-x-2 ml-5 text-violet-800">
                      <input
                        type="checkbox"
                        checked={allowManualEarlyMove}
                        onChange={(e) => setAllowManualEarlyMove(e.target.checked)}
                        className="rounded text-violet-600"
                      />
                      <span>↳ Allow candidate to manually finish section early &amp; move to next (but cannot go back)</span>
                    </label>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Question Controls */}
          {timingMode === 'question' && (
            <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-3 text-xs">
              <div className="flex items-center space-x-3">
                <label className="font-bold text-slate-800">Time Limit per Question (Seconds):</label>
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={questionTimeLimitSeconds}
                  onChange={(e) => {
                    const newSecs = parseInt(e.target.value) || 60;
                    setQuestionTimeLimitSeconds(newSecs);
                    if (questions.length > 0) {
                      setTimeLimitMinutes(Math.round((newSecs * questions.length) / 60));
                    }
                  }}
                  className="w-24 p-1.5 rounded-lg border border-slate-300 font-mono font-bold"
                />
              </div>

              <div className="space-y-1.5 pt-1 border-t border-slate-100">
                <label className="flex items-center space-x-2 font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={preventPreviousQuestionReturn}
                    onChange={(e) => setPreventPreviousQuestionReturn(e.target.checked)}
                    className="rounded text-indigo-600"
                  />
                  <span>Prevent candidate from returning to previous questions</span>
                </label>

                <label className="flex items-center space-x-2 font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={preventEarlyNextQuestion}
                    onChange={(e) => setPreventEarlyNextQuestion(e.target.checked)}
                    className="rounded text-indigo-600"
                  />
                  <span>Prevent candidate from advancing until current question timer ends</span>
                </label>
              </div>
            </div>
          )}

        </div>

        {/* Shuffling & Practice Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100">
          <label className="flex items-center space-x-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer hover:bg-slate-100/70 transition-colors">
            <input
              type="checkbox"
              checked={shuffleQuestions}
              onChange={(e) => setShuffleQuestions(e.target.checked)}
              className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
            />
            <div>
              <span className="block text-xs font-bold text-slate-900 flex items-center space-x-1">
                <Shuffle className="w-3.5 h-3.5 text-indigo-600" />
                <span>Shuffle Questions</span>
              </span>
              <span className="text-[10px] text-slate-500">Randomize question order for each candidate</span>
            </div>
          </label>

          <label className="flex items-center space-x-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer hover:bg-slate-100/70 transition-colors">
            <input
              type="checkbox"
              checked={shuffleOptions}
              onChange={(e) => setShuffleOptions(e.target.checked)}
              className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
            />
            <div>
              <span className="block text-xs font-bold text-slate-900 flex items-center space-x-1">
                <Shuffle className="w-3.5 h-3.5 text-indigo-600" />
                <span>Shuffle Options</span>
              </span>
              <span className="text-[10px] text-slate-500">Randomize choice order (A, B, C, D)</span>
            </div>
          </label>

          <div className="space-y-2">
            <label className="flex items-center space-x-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer hover:bg-slate-100/70 transition-colors">
              <input
                type="checkbox"
                checked={enablePracticeMode}
                onChange={(e) => {
                  setEnablePracticeMode(e.target.checked);
                  if (!e.target.checked) setLockOptionOnSelect(false);
                }}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
              />
              <div>
                <span className="block text-xs font-bold text-slate-900 flex items-center space-x-1">
                  <BookOpen className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Instant Practice Mode</span>
                </span>
                <span className="text-[10px] text-slate-500">Show instant answer explanation on selection</span>
              </div>
            </label>

            {enablePracticeMode && (
              <label className="flex items-center space-x-3 p-2.5 rounded-xl bg-amber-50/90 border border-amber-200/90 cursor-pointer hover:bg-amber-100/80 transition-colors ml-3 sm:ml-4">
                <input
                  type="checkbox"
                  checked={lockOptionOnSelect}
                  onChange={(e) => setLockOptionOnSelect(e.target.checked)}
                  className="w-4 h-4 text-amber-600 rounded border-amber-300 focus:ring-amber-500"
                />
                <div>
                  <span className="block text-xs font-bold text-amber-950 flex items-center space-x-1">
                    <Lock className="w-3.5 h-3.5 text-amber-700" />
                    <span>Lock Selection After Choice (Prevent Score Cheating)</span>
                  </span>
                  <span className="text-[10.5px] text-amber-800 leading-tight block">
                    Disables option switching once selected so candidates cannot change answer after seeing the explanation in ranked exams.
                  </span>
                </div>
              </label>
            )}
          </div>
        </div>

        {/* Default Language Selector */}
        <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
          <label className="text-xs font-bold text-slate-700 flex items-center space-x-2">
            <span>🌐 Default Exam Starting Language Mode for Candidates:</span>
          </label>
          <select
            value={defaultLanguageMode}
            onChange={(e) => setDefaultLanguageMode(e.target.value as any)}
            className="p-2 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="en">🇬🇧 English Only (Default)</option>
            <option value="hi">🇮🇳 Hindi Only (हिन्दी)</option>
            <option value="dual">🌐 Dual Mode (English + Hindi)</option>
          </select>
        </div>

      </div>

      {/* Privacy & Access Controls */}
      <div className="bg-rose-50/50 p-6 rounded-2xl border border-rose-100 shadow-xs space-y-6">
        <h3 className="text-sm font-black text-rose-900 flex items-center space-x-2 border-b border-rose-200 pb-3">
          <span>🔒 Privacy & Access Control (Targeted Exams)</span>
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 flex flex-col">
              <span>🔑 Exam Passcode (Optional)</span>
              <span className="text-[10px] font-normal text-slate-500">Require candidates to enter this code to start.</span>
            </label>
            <input
              type="text"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value)}
              placeholder="e.g. BATCH-A-123"
              className="w-full p-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:border-rose-400 bg-white"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 flex flex-col">
              <span>🎯 Allowed Emails Whitelist (Optional)</span>
              <span className="text-[10px] font-normal text-slate-500">Add candidates allowed to attempt. Leave empty for public.</span>
            </label>

            {/* Tag Container */}
            <div className="flex flex-wrap gap-1.5 p-2 border border-slate-200 rounded-xl bg-white focus-within:border-rose-400 min-h-[42px] items-center relative transition-all">
              {allowedEmails.map((email) => (
                <span
                  key={email}
                  className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-100 text-xs font-bold text-indigo-700 animate-in zoom-in-95 duration-150"
                >
                  <span>{email}</span>
                  <button
                    type="button"
                    onClick={() => removeEmailTag(email)}
                    className="text-indigo-400 hover:text-indigo-600 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}

              <input
                type="text"
                value={emailInput}
                onChange={(e) => handleEmailInputChange(e.target.value)}
                onKeyDown={handleEmailKeyDown}
                placeholder={allowedEmails.length === 0 ? "type email and press Enter..." : ""}
                className="flex-1 min-w-[150px] border-none outline-none text-sm font-semibold text-slate-900 bg-transparent p-1 focus:ring-0"
              />

              {/* Floating Dropdown Autocomplete */}
              {showSuggestions && emailSuggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl max-h-48 overflow-y-auto z-50 p-2 space-y-1 animate-in slide-in-from-top-2 duration-200">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 px-2 py-1">Registered Candidates</p>
                  {emailSuggestions.map((email) => (
                    <button
                      key={email}
                      type="button"
                      onClick={() => addEmailTag(email)}
                      className="w-full text-left px-3 py-2 text-xs font-bold text-slate-700 hover:text-white hover:bg-indigo-600 rounded-xl transition-all cursor-pointer"
                    >
                      {email}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      </>
      )}

      {/* Extracted MCQ Items List */}
      {activeEditorTab === 'questions' && (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-slate-600" />
            <span>Questions ({questions.length})</span>
          </h3>
          <div className="flex flex-col items-end space-y-1.5">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkAuditor(true)}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                title="AI Bulk Audit: Fill missing explanations, Hindi translations, subtopic tags & check answer keys"
              >
                <ListChecks className="w-3.5 h-3.5 text-emerald-300" />
                <span>AI Bulk Audit &amp; Hindi Fill</span>
              </button>
              {syllabusPresets.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 bg-blue-50/70 border border-blue-200 px-2.5 py-1 rounded-xl">
                  <BookOpen className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                  <select
                    value={selectedSyllabusId}
                    onChange={(e) => setSelectedSyllabusId(e.target.value)}
                    title="Target Exam Syllabus for Manual & AI Unit Mapping"
                    className="p-1 rounded-lg border border-blue-200 text-xs font-semibold bg-white text-slate-800 max-w-[180px]"
                  >
                    {syllabusPresets.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={aiTaggingDraft || questions.length === 0}
                    onClick={handleAiTagDraftQuestions}
                    className="px-2.5 py-1 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    title="Auto-fill Subtopic Tags & Syllabus Unit for all questions using Gemini AI before saving"
                  >
                    {aiTaggingDraft ? `AI Tagging ${aiTagProgress}...` : (aiTagProgress || 'AI Tag Subtopics & Units')}
                  </button>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      setQuestions((prev) => prev.map((q) => ({ ...q, syllabusUnit: val })));
                      e.target.value = '';
                    }}
                    title="Assign one Syllabus Unit to ALL questions in this quiz"
                    className="p-1 rounded-lg border border-blue-200 text-[11px] font-medium bg-white text-slate-700 max-w-[140px] cursor-pointer"
                  >
                    <option value="">Set Unit (All)...</option>
                    {activeSyllabusUnits.map((u) => (
                      <option key={u.value} value={u.value}>{u.label.slice(0, 36)}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex items-center space-x-1.5 bg-emerald-50/70 border border-emerald-200 px-2.5 py-1 rounded-xl">
                <Tag className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <input
                  type="text"
                  value={bulkTagInput}
                  onChange={(e) => setBulkTagInput(e.target.value)}
                  placeholder="Tag all Qs (e.g. DDC, Five Laws)"
                  className="w-44 p-1 rounded-lg border border-emerald-200 text-xs font-medium focus:outline-none focus:border-emerald-500 bg-white text-slate-800"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && bulkTagInput.trim()) {
                      e.preventDefault();
                      const incoming = bulkTagInput.split(',').map(t => t.trim()).filter(Boolean);
                      if (incoming.length > 0) {
                        setQuestions(prev => prev.map(q => {
                          const existing = String(q.subtopicTags || '').split(',').map(t => t.trim()).filter(Boolean);
                          const merged = Array.from(new Set([...existing, ...incoming])).join(', ').slice(0, 500);
                          return { ...q, subtopicTags: merged };
                        }));
                        setBulkTagInput('');
                      }
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={!bulkTagInput.trim()}
                  onClick={() => {
                    const incoming = bulkTagInput.split(',').map(t => t.trim()).filter(Boolean);
                    if (incoming.length > 0) {
                      setQuestions(prev => prev.map(q => {
                        const existing = String(q.subtopicTags || '').split(',').map(t => t.trim()).filter(Boolean);
                        const merged = Array.from(new Set([...existing, ...incoming])).join(', ').slice(0, 500);
                        return { ...q, subtopicTags: merged };
                      }));
                      setBulkTagInput('');
                    }
                  }}
                  className="px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                >
                  Apply All
                </button>
              </div>
              <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
              <span className="text-[10px] font-bold text-slate-600 uppercase">Set Marks for All:</span>
              <input
                type="number"
                min="1"
                placeholder="Ex: 2"
                className="w-16 p-1 rounded-lg border border-slate-300 text-xs font-bold text-center focus:outline-none focus:border-indigo-500 bg-white"
                onBlur={(e) => {
                  const val = parseInt(e.target.value);
                  if (val > 0) {
                    setQuestions(prev => prev.map(q => ({ ...q, marks: val })));
                    e.target.value = ''; // clear after apply
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  }
                }}
              />
              </div>
            </div>
            <p className="text-xs text-slate-500 font-medium">Select radio button on option to assign the Correct Answer Key</p>
          </div>
        </div>

        {questions.map((q, qIndex) => (
          <QuestionEditorCard
            key={q.tempId}
            q={q}
            qIndex={qIndex}
            actions={questionActions}
            syllabusUnits={activeSyllabusUnits}
          />
        ))}
      </div>
      )}

      {/* Bottom Action Footer */}
      <div className="flex justify-end space-x-3 pt-4 border-t border-slate-200">
        <button
          onClick={onBack}
          className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-bold"
        >
          Cancel & Back
        </button>
        {renderSaveActionButtons()}
      </div>

      {previewQuiz && (
        <QuizPreviewModal
          quiz={previewQuiz}
          onClose={() => setPreviewQuiz(null)}
        />
      )}

      <AiBulkQuizAuditorModal
        isOpen={showBulkAuditor}
        onClose={() => setShowBulkAuditor(false)}
        quizTitle={title}
        topic={topic}
        questions={questions}
        onApplyUpdates={setQuestions}
      />
    </div>
  );
};

interface QuestionEditorActions {
  setQuestions: React.Dispatch<React.SetStateAction<ParsedQuestion[]>>;
  handleAutoExtractPassage: (q: ParsedQuestion) => void;
  handleAutoExtractMatchLists: (q: ParsedQuestion) => void;
  handleAddOptionToQuestion: (qId: string) => void;
  handleDeleteOptionFromQuestion: (qId: string, optId: string) => void;
  handleGenerateDefaultOptions: (qId: string) => void;
  handleUpdateQuestionText: (id: string, text: string) => void;
  handleUpdateQuestionHindi: (id: string, hindiText: string) => void;
  handleAutoTranslateQuestion: (q: ParsedQuestion) => Promise<void>;
  handleUpdateOptionText: (qId: string, optId: string, text: string) => void;
  handleSetCorrectOption: (qId: string, correctOptionId: string) => void;
  handleToggleCorrectOptionMultiple: (qId: string, optId: string) => void;
  handleUpdateExplanation: (qId: string, exp: string) => void;
  handleUpdateSubtopicTags: (qId: string, tagsStr: string) => void;
  handleUpdateSyllabusUnit: (qId: string, unitVal: string) => void;
  handleAiGenerateExplanation: (q: ParsedQuestion) => Promise<void>;
  handleImageFileUpload: (qId: string, file: File) => void;
  handleDeleteQuestion: (id: string) => void;
}

interface QuestionEditorCardProps {
  q: ParsedQuestion;
  qIndex: number;
  actions: QuestionEditorActions;
  syllabusUnits: Array<{ value: string; label: string }>;
}

/** One editable question card. Memoized: only re-renders when its own question object changes. */
const QuestionEditorCard = React.memo<QuestionEditorCardProps>(({ q, qIndex, actions, syllabusUnits }) => {
  const {
    setQuestions,
    handleAutoExtractPassage,
    handleAutoExtractMatchLists,
    handleAddOptionToQuestion,
    handleDeleteOptionFromQuestion,
    handleGenerateDefaultOptions,
    handleUpdateQuestionText,
    handleUpdateQuestionHindi,
    handleAutoTranslateQuestion,
    handleUpdateOptionText,
    handleSetCorrectOption,
    handleToggleCorrectOptionMultiple,
    handleUpdateExplanation,
    handleImageFileUpload,
    handleDeleteQuestion,
  } = actions;

  return (
    <div
      className={`p-6 rounded-2xl space-y-4 border bg-white shadow-xs transition-all ${q.questionText && q.options.length >= 2
        ? 'border-slate-200'
        : 'border-amber-300 bg-amber-50/20'
        }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center space-x-2">
          <span className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center justify-center text-xs font-bold font-mono">
            {qIndex + 1}
          </span>

          {/* Question Type Selector */}
          <select
            value={q.questionType || 'mcq'}
            onChange={(e) => {
              const newType = e.target.value as any;
              setQuestions(prev => prev.map(item => {
                if (item.tempId !== q.tempId) return item;
                let updated = { ...item, questionType: newType };
                // If switching to match_following and lists are empty, try auto-extracting from text
                if (newType === 'match_following' && (!item.listI || item.listI.every(x => !x))) {
                  const extracted = detectAndExtractMatchFollowing(item.questionText || item.questionEnglish || '');
                  if (extracted) {
                    updated.listI = extracted.listI;
                    updated.listII = extracted.listII;
                    updated.questionText = extracted.cleanStem || item.questionText;
                    updated.questionEnglish = extracted.cleanStem || item.questionEnglish;
                  }
                }
                return updated;
              }));
            }}
            className="p-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="mcq">🔘 Single Choice MCQ</option>
            <option value="multiple_select">☑️ Multiple Select (MSQ)</option>
            <option value="match_following">🧩 Match the Following</option>
          </select>

          {/* Marks Selector */}
          <div className="flex items-center space-x-1.5 bg-emerald-50 border border-emerald-200 p-1.5 rounded-lg">
            <span className="text-[10px] font-extrabold text-emerald-800 uppercase">Marks:</span>
            <input
              type="number"
              min="1"
              max="100"
              value={q.marks || 1}
              onChange={(e) => {
                const val = parseInt(e.target.value) || 1;
                setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, marks: val } : item));
              }}
              className="w-12 p-0.5 rounded bg-white border border-emerald-300 text-xs font-bold text-center text-emerald-900 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <button
          onClick={() => handleDeleteQuestion(q.tempId || '')}
          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
          title="Delete question"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Reading Comprehension Passage (Optional / Case Study) */}
      {q.passage !== undefined && (
        <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900">
              <BookOpen className="w-4 h-4 text-blue-600" />
              <span>📖 Reading Comprehension Passage / Case Study</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, passage: undefined } : item));
              }}
              className="text-[11px] text-rose-600 hover:text-rose-800 font-semibold"
            >
              Remove Passage
            </button>
          </div>
          <textarea
            rows={4}
            value={q.passage}
            onChange={(e) => {
              const val = e.target.value;
              setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, passage: val } : item));
            }}
            placeholder="Paste or edit the comprehension passage / case study text here..."
            className="w-full p-2.5 rounded-lg bg-white border border-blue-200 text-slate-800 text-xs font-serif leading-relaxed focus:border-blue-500 focus:outline-none"
          />
          <p className="text-[10px] text-blue-600 font-medium">
            💡 This passage will be displayed in a dedicated, scrollable reading pane for the candidate during the CBT exam.
          </p>
        </div>
      )}

      {/* Question Text Field & Image Attachment URL */}
      <div className="space-y-2">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <span className="text-xs font-bold text-slate-700">Question Text (English / Primary):</span>
          <div className="flex items-center gap-2">
            {q.passage === undefined && (
              <button
                type="button"
                onClick={() => handleAutoExtractPassage(q)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-semibold flex items-center space-x-1.5 transition-all"
                title="Auto-isolate reading passage from question statement"
              >
                <BookOpen className="w-3.5 h-3.5 text-slate-600" />
                <span>Extract Passage</span>
              </button>
            )}
            {q.passage === undefined && (
              <button
                type="button"
                onClick={() => {
                  setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, passage: '' } : item));
                }}
                className="text-[11px] font-semibold text-slate-500 hover:text-indigo-600 flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                <span>Add Passage</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleAutoTranslateQuestion(q)}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-semibold flex items-center space-x-1.5 transition-all"
              title="Automatically generate Hindi translation"
            >
              <Languages className="w-3.5 h-3.5 text-slate-600" />
              <span>Translate to Hindi</span>
            </button>
          </div>
        </div>

        <textarea
          rows={4}
          value={q.questionText}
          onChange={(e) => handleUpdateQuestionText(q.tempId || '', e.target.value)}
          placeholder="Enter Question Text..."
          className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 font-semibold text-sm leading-relaxed focus:border-indigo-500 focus:bg-white focus:outline-none"
        />

        {/* Hindi Question Field */}
        <div className="space-y-1">
          <span className="text-[11px] font-semibold text-slate-600 flex items-center space-x-1">
            <Languages className="w-3 h-3 text-slate-500" />
            <span>हिन्दी प्रश्न (Hindi Question Text - Optional):</span>
          </span>
          <textarea
            rows={2}
            value={q.questionHindi || ''}
            onChange={(e) => handleUpdateQuestionHindi(q.tempId || '', e.target.value)}
            placeholder="हिन्दी प्रश्न यहाँ दर्ज करें (या 'Translate to Hindi' पर क्लिक करें)..."
            className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 font-medium text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2">
          <span className="text-[11px] font-bold text-slate-500 flex items-center space-x-1 flex-shrink-0">
            <span>📷 Diagram / Image:</span>
          </span>

          <input
            type="text"
            value={q.imageUrl || ''}
            onChange={(e) => {
              const val = e.target.value;
              setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, imageUrl: val } : item));
            }}
            placeholder="Paste Image URL (https://...) OR click Upload File..."
            className="flex-1 p-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium focus:outline-none focus:border-indigo-500"
          />

          <label className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 flex-shrink-0 justify-center">
            <span>📁 Upload Image</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageFileUpload(q.tempId || '', file);
              }}
            />
          </label>

          {q.imageUrl && (
            <button
              type="button"
              onClick={() => {
                setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, imageUrl: '' } : item));
              }}
              className="px-2.5 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs font-bold transition-all cursor-pointer flex-shrink-0"
            >
              ❌ Remove Image
            </button>
          )}
        </div>

        {/* Image Preview Box if imageUrl present */}
        {q.imageUrl && (
          <div className="mt-2 p-2 rounded-xl bg-slate-100 border border-slate-200 flex items-center space-x-3">
            <img src={q.imageUrl} alt="Uploaded Diagram" className="w-16 h-16 object-contain rounded-lg bg-white border border-slate-200 flex-shrink-0" />
            <div className="text-xs">
              <span className="font-bold text-slate-800 block">Image Attached Successfully!</span>
              <span className="text-slate-500 font-mono text-[10px]">Will be displayed to candidates during live exam.</span>
            </div>
          </div>
        )}
      </div>

      {/* Match the Following List I & List II Builder */}
      {q.questionType === 'match_following' && (
        <div className="p-4 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="text-xs font-extrabold text-indigo-950 flex items-center space-x-1.5">
              <span>🧩 Match the Following List Columns</span>
            </h5>
            <button
              type="button"
              onClick={() => handleAutoExtractMatchLists(q)}
              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] flex items-center space-x-1 shadow-2xs transition-colors cursor-pointer"
              title="Automatically extract List I & List II columns from the question text above"
            >
              <ListChecks className="w-3.5 h-3.5" />
              <span>Auto-Extract Columns from Text</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {/* Column I */}
            <div className="space-y-2.5 p-3.5 rounded-xl bg-white border border-indigo-200 shadow-2xs">
              {/* Heading & Order Selector */}
              <div className="space-y-1.5 pb-2 border-b border-indigo-100">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-indigo-950 uppercase tracking-wide">
                    Column I Heading:
                  </label>
                  <select
                    value={q.listIOrder || 'alpha_upper'}
                    onChange={(e) => {
                      const newOrder = e.target.value as ListOrderStyle;
                      setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, listIOrder: newOrder } : item));
                    }}
                    className="p-1 rounded-md bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-900 focus:outline-none"
                    title="Prefix / Order style for List I"
                  >
                    <option value="alpha_upper">🔤 Capital (A, B, C, D)</option>
                    <option value="roman_upper">🔢 Roman Upper (I, II, III, IV)</option>
                    <option value="numeric">1️⃣ Numbers (1, 2, 3, 4)</option>
                    <option value="alpha_lower">🔡 Small (a, b, c, d)</option>
                    <option value="roman_lower">ⅰ Roman Lower (i, ii, iii, iv)</option>
                    <option value="bullets">• Bullets</option>
                    <option value="arrows">➜ Arrows</option>
                    <option value="none">∅ None (No prefix)</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={q.listITitle ?? 'List I'}
                  onChange={(e) => {
                    const val = e.target.value;
                    setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, listITitle: val } : item));
                  }}
                  placeholder="e.g. List I (Name of Canon) or Column A"
                  className="w-full p-2 rounded-lg bg-indigo-50/50 border border-indigo-200 text-xs font-bold text-indigo-950 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Column I Items */}
              <div className="space-y-2">
                {[0, 1, 2, 3].map(i => {
                  const prefix = getItemPrefix(i, q.listIOrder || 'alpha_upper');
                  return (
                    <div key={i} className="flex items-center gap-1.5">
                      {prefix && (
                        <span className="w-8 py-1.5 rounded-md bg-indigo-100/90 text-indigo-900 font-mono font-bold text-xs text-center shrink-0 border border-indigo-200 select-none">
                          {prefix}
                        </span>
                      )}
                      <input
                        type="text"
                        value={q.listI?.[i] || ''}
                        onChange={(e) => {
                          const newListI = [...(q.listI || ['', '', '', ''])];
                          newListI[i] = e.target.value;
                          setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, listI: newListI } : item));
                        }}
                        placeholder={`Item ${i + 1}...`}
                        className="w-full p-2 rounded-lg bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 focus:border-indigo-500 text-xs font-medium text-slate-800"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Column II */}
            <div className="space-y-2.5 p-3.5 rounded-xl bg-white border border-indigo-200 shadow-2xs">
              {/* Heading & Order Selector */}
              <div className="space-y-1.5 pb-2 border-b border-indigo-100">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-indigo-950 uppercase tracking-wide">
                    Column II Heading:
                  </label>
                  <select
                    value={q.listIIOrder || 'roman_upper'}
                    onChange={(e) => {
                      const newOrder = e.target.value as ListOrderStyle;
                      setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, listIIOrder: newOrder } : item));
                    }}
                    className="p-1 rounded-md bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-900 focus:outline-none"
                    title="Prefix / Order style for List II"
                  >
                    <option value="roman_upper">🔢 Roman Upper (I, II, III, IV)</option>
                    <option value="alpha_upper">🔤 Capital (A, B, C, D)</option>
                    <option value="numeric">1️⃣ Numbers (1, 2, 3, 4)</option>
                    <option value="alpha_lower">🔡 Small (a, b, c, d)</option>
                    <option value="roman_lower">ⅰ Roman Lower (i, ii, iii, iv)</option>
                    <option value="bullets">• Bullets</option>
                    <option value="arrows">➜ Arrows</option>
                    <option value="none">∅ None (No prefix)</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={q.listIITitle ?? 'List II'}
                  onChange={(e) => {
                    const val = e.target.value;
                    setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, listIITitle: val } : item));
                  }}
                  placeholder="e.g. List II (No. of Canons) or Column B"
                  className="w-full p-2 rounded-lg bg-indigo-50/50 border border-indigo-200 text-xs font-bold text-indigo-950 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Column II Items */}
              <div className="space-y-2">
                {[0, 1, 2, 3].map(i => {
                  const prefix = getItemPrefix(i, q.listIIOrder || 'roman_upper');
                  return (
                    <div key={i} className="flex items-center gap-1.5">
                      {prefix && (
                        <span className="w-8 py-1.5 rounded-md bg-indigo-100/90 text-indigo-900 font-mono font-bold text-xs text-center shrink-0 border border-indigo-200 select-none">
                          {prefix}
                        </span>
                      )}
                      <input
                        type="text"
                        value={q.listII?.[i] || ''}
                        onChange={(e) => {
                          const newListII = [...(q.listII || ['', '', '', ''])];
                          newListII[i] = e.target.value;
                          setQuestions(prev => prev.map(item => item.tempId === q.tempId ? { ...item, listII: newListII } : item));
                        }}
                        placeholder={`Match ${i + 1}...`}
                        className="w-full p-2 rounded-lg bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 focus:border-indigo-500 text-xs font-medium text-slate-800"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Options List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
        {q.options.map((opt) => {
          const isMSQ = q.questionType === 'multiple_select';
          const isCorrect = isMSQ
            ? (q.correctOptionIds || [q.correctOptionId]).includes(opt.id)
            : q.correctOptionId === opt.id;

          return (
            <div
              key={opt.id}
              className={`p-2.5 rounded-xl border flex items-center space-x-3 transition-all ${isCorrect
                ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-bold shadow-2xs'
                : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
            >
              <label className="cursor-pointer flex items-center space-x-2 flex-shrink-0">
                <input
                  type={isMSQ ? "checkbox" : "radio"}
                  name={`correct_${q.tempId}`}
                  checked={isCorrect}
                  onChange={() => {
                    if (isMSQ) {
                      handleToggleCorrectOptionMultiple(q.tempId || '', opt.id);
                    } else {
                      handleSetCorrectOption(q.tempId || '', opt.id);
                    }
                  }}
                  className="w-4 h-4 text-emerald-600 focus:ring-emerald-500 bg-white border-slate-300 rounded"
                />
                <span className={`w-6 h-6 rounded-md font-bold text-xs flex items-center justify-center ${isCorrect ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                  }`}>
                  {opt.id}
                </span>
              </label>

              <input
                type="text"
                value={opt.text}
                onChange={(e) => handleUpdateOptionText(q.tempId || '', opt.id, e.target.value)}
                placeholder={`Option ${opt.id} text...`}
                className="flex-1 min-w-0 w-full bg-transparent text-sm text-slate-900 font-semibold focus:outline-none"
              />

              {q.options.length > 2 && (
                <button
                  type="button"
                  onClick={() => handleDeleteOptionFromQuestion(q.tempId || '', opt.id)}
                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-100 transition-colors cursor-pointer"
                  title="Delete this option"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={() => handleAddOptionToQuestion(q.tempId || '')}
            className="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-bold transition-all cursor-pointer"
          >
            + Add Option ({String.fromCharCode(65 + q.options.length)})
          </button>
          <button
            type="button"
            onClick={() => handleGenerateDefaultOptions(q.tempId || '')}
            className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-all cursor-pointer"
          >
            Auto-Generate (A, B, C, D)
          </button>
        </div>
        <span className="text-[10px] text-slate-500 font-medium">
          Click radio button on option (A, B, C, D) to set Correct Answer Key
        </span>
      </div>

      {/* Explanation Field */}
      <div className="pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <label className="text-[11px] font-bold text-slate-600 flex items-center space-x-1">
            <HelpCircle className="w-3.5 h-3.5 text-indigo-600" />
            <span>Explanation / Answer Rationale (Shown to candidates after test submission)</span>
          </label>
          <button
            type="button"
            onClick={() => actions.handleAiGenerateExplanation(q)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[11px] font-bold transition-colors cursor-pointer"
            title="Generate accurate LIS explanation + Hindi translation with Gemini AI"
          >
            <Languages className="w-3 h-3" />
            <span>AI Explain + Hindi</span>
          </button>
        </div>
        <textarea
          rows={2}
          value={q.explanation || ''}
          onChange={(e) => handleUpdateExplanation(q.tempId || '', e.target.value)}
          placeholder="Detailed explanation for the correct answer..."
          className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder-slate-400 font-medium focus:border-indigo-500 focus:bg-white focus:outline-none"
        />
      </div>

      {/* Syllabus Unit Selector (Per-Question Manual / Imported / AI Mapped) */}
      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold text-slate-600 inline-flex items-center gap-1 shrink-0">
          <BookOpen className="w-3.5 h-3.5 text-blue-600" />
          <span>Syllabus Unit:</span>
        </span>
        <select
          value={syllabusUnits.some((u) => u.value === (q.syllabusUnit || '')) ? (q.syllabusUnit || '') : ''}
          onChange={(e) => actions.handleUpdateSyllabusUnit(q.tempId || '', e.target.value)}
          className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 max-w-full sm:max-w-md cursor-pointer"
        >
          <option value="">— Auto-detect from Subtopic Tags —</option>
          {syllabusUnits.map((u) => (
            <option key={u.value} value={u.value}>{u.label}</option>
          ))}
        </select>
        {q.syllabusUnit && !syllabusUnits.some((u) => u.value === q.syllabusUnit) && (
          <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] font-mono text-blue-800">
            Imported: {q.syllabusUnit}
          </span>
        )}
      </div>

      {/* Subtopic Tags Field (Visible & Editable per question for 0ms Topic Practice) */}
      <QuestionSubtopicTagsBar
        tagsString={q.subtopicTags || ''}
        onChange={(next) => actions.handleUpdateSubtopicTags(q.tempId || '', next)}
      />
    </div>
  );
});
QuestionEditorCard.displayName = 'QuestionEditorCard';

const QUICK_LIS_TAGS = [
  'DDC',
  'Colon Classification',
  'UDC',
  'MARC 21',
  'Five Laws',
  'Koha',
  'DSpace',
  'Bibliometrics',
  'Library Legislation',
  'Reference Service',
  'UGC NET Paper 1',
];

const QuestionSubtopicTagsBar: React.FC<{
  tagsString: string;
  onChange: (next: string) => void;
}> = React.memo(({ tagsString, onChange }) => {
  const [draft, setDraft] = useState('');
  const tags = useMemo(
    () => tagsString.split(',').map((t) => t.trim()).filter(Boolean),
    [tagsString]
  );

  const addTags = (raw: string) => {
    const incoming = raw.split(',').map((t) => t.trim()).filter(Boolean);
    if (incoming.length === 0) return;
    const seen = new Set(tags.map((t) => t.toLowerCase()));
    const next = [...tags];
    for (const item of incoming) {
      if (!seen.has(item.toLowerCase())) {
        seen.add(item.toLowerCase());
        next.push(item);
      }
    }
    onChange(next.join(', ').slice(0, 500));
  };

  const removeTag = (target: string) => {
    onChange(tags.filter((t) => t.toLowerCase() !== target.toLowerCase()).join(', '));
  };

  return (
    <div className="pt-2 space-y-1.5 border-t border-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
          <Tag className="w-3.5 h-3.5 text-emerald-600" />
          <span>Subtopic Tags (Used by Custom Topic Practice — {tags.length} tag{tags.length === 1 ? '' : 's'})</span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-xl bg-slate-50 border border-slate-200">
        {tags.map((t) => (
          <span
            key={t}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold"
          >
            <span>{t}</span>
            <button
              type="button"
              onClick={() => removeTag(t)}
              className="hover:text-rose-600 cursor-pointer"
              title={`Remove "${t}"`}
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ',') && draft.trim()) {
              e.preventDefault();
              addTags(draft);
              setDraft('');
            }
          }}
          onBlur={() => {
            if (draft.trim()) {
              addTags(draft);
              setDraft('');
            }
          }}
          placeholder="Type tag & press Enter (e.g. DDC, Melvil Dewey)..."
          className="flex-1 min-w-[160px] bg-transparent text-xs text-slate-800 placeholder-slate-400 focus:outline-none px-1 py-0.5"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <span className="text-[10px] font-semibold text-slate-400 mr-1">Quick add:</span>
        {QUICK_LIS_TAGS.filter((qt) => !tags.some((t) => t.toLowerCase() === qt.toLowerCase())).slice(0, 7).map((qt) => (
          <button
            key={qt}
            type="button"
            onClick={() => addTags(qt)}
            className="px-2 py-0.5 rounded-md bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-[10.5px] font-medium text-slate-600 hover:text-emerald-800 transition-colors cursor-pointer"
          >
            + {qt}
          </button>
        ))}
      </div>
    </div>
  );
});
QuestionSubtopicTagsBar.displayName = 'QuestionSubtopicTagsBar';
