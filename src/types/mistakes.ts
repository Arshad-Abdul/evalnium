import type { Question } from './quiz';

export type MistakeStatus = 'active' | 'mastered' | 'dismissed';
export type MistakeRevealMode = 'instant' | 'end_of_test';
export type MistakeTimerMode = 'off' | 'per_question' | 'total';

export interface MistakeNotebookSettings {
  enabled: boolean;
  autoCollectOnSubmit: boolean;
  includeSkippedQuestions: boolean;
  excludeHiddenResultQuizzes: boolean;
  masteryThreshold: number; // 1, 2, or 3 consecutive correct answers in re-test
  maxQuestionsPerRetest: number; // 10, 20, 30, 50
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  revealMode: MistakeRevealMode;
  timerMode: MistakeTimerMode;
  secondsPerQuestion: number; // used for per_question or total timer calculation
  lockOptionOnSelect: boolean;
  allowStudentDismiss: boolean;
  // Content protection (Anti-Piracy)
  preventCopy: boolean;
  preventScreenshot: boolean;
  forensicWatermark: boolean;
}

export const DEFAULT_MISTAKE_SETTINGS: MistakeNotebookSettings = {
  enabled: true,
  autoCollectOnSubmit: true,
  includeSkippedQuestions: false,
  excludeHiddenResultQuizzes: true,
  masteryThreshold: 1,
  maxQuestionsPerRetest: 25,
  shuffleQuestions: true,
  shuffleOptions: true,
  revealMode: 'instant',
  timerMode: 'off',
  secondsPerQuestion: 60,
  lockOptionOnSelect: false,
  allowStudentDismiss: true,
  preventCopy: true,
  preventScreenshot: true,
  forensicWatermark: true,
};

export interface MistakeEntry {
  id: number;
  uid: string;
  candidateEmail: string;
  candidateName: string;
  quizId: string;
  quizTitle: string;
  questionId: string;
  question: Question;
  lastSelectedOption: string | null; // e.g. 'B' or 'A,C' or 'SKIPPED'
  wrongCount: number;
  retestAttempts: number;
  consecutiveCorrect: number;
  status: MistakeStatus;
  firstMissedAt: string;
  lastMissedAt: string;
  masteredAt: string | null;
}

export interface MistakeRetestSession {
  id: string;
  uid: string;
  candidateEmail: string;
  candidateName: string;
  quizFilter: string;
  totalQuestions: number;
  correctCount: number;
  wrongCount: number;
  masteredCount: number;
  accuracy: number;
  timeSpentSeconds: number;
  startedAt: string;
  completedAt: string;
}

export interface StudentMistakesPayload {
  settings: MistakeNotebookSettings;
  stats: {
    activeCount: number;
    masteredCount: number;
    dismissedCount: number;
    totalCount: number;
    recoveryRate: number;
    retestCount: number;
    avgRetestAccuracy: number;
  };
  items: MistakeEntry[];
  recentSessions: MistakeRetestSession[];
}

export interface AdminHardestQuestionRow {
  questionId: string;
  quizId: string;
  quizTitle: string;
  questionText: string;
  topic: string;
  uniqueStudents: number;
  totalWrongs: number;
  masteredStudents: number;
  recoveryRate: number;
  lastMissedAt: string;
}

export interface AdminQuizMistakeBreakdown {
  quizId: string;
  quizTitle: string;
  totalMistakes: number;
  activeMistakes: number;
  masteredMistakes: number;
  uniqueStudents: number;
  recoveryRate: number;
}

export interface AdminStudentMistakeSummary {
  uid: string;
  candidateEmail: string;
  candidateName: string;
  activeCount: number;
  masteredCount: number;
  totalCount: number;
  totalWrongEvents: number;
  recoveryRate: number;
  retestCount: number;
  avgRetestAccuracy: number;
  lastMissedAt: string;
}

export interface AdminMistakesOverview {
  settings: MistakeNotebookSettings;
  kpis: {
    totalActiveMistakes: number;
    totalMasteredMistakes: number;
    totalMistakeRows: number;
    overallRecoveryRate: number;
    uniqueStudentsWithMistakes: number;
    totalRetestSessions: number;
    avgRetestAccuracy: number;
    totalQuestionsMasteredViaRetest: number;
  };
  hardestQuestions: AdminHardestQuestionRow[];
  quizBreakdown: AdminQuizMistakeBreakdown[];
  students: AdminStudentMistakeSummary[];
  recentSessions: MistakeRetestSession[];
}
