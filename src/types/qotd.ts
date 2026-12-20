export interface QotdOption {
  id: string;
  text: string;
  textHindi?: string;
}

export interface QotdSettings {
  enabled: boolean;
  heading: string;
  placement: 'top' | 'above_folders';
  questionsPerDay: number;
  autoFillFromBank: boolean;
  allowGuests: boolean;
  showCommunityStats: boolean;
  showArchive: boolean;
  showShareButton: boolean;
  enableStreakShield: boolean;
  streakRule: 'qotd_or_exam' | 'qotd_only';
}

export const DEFAULT_QOTD_SETTINGS: QotdSettings = {
  enabled: true,
  heading: 'Question of the Day',
  placement: 'top',
  questionsPerDay: 1,
  autoFillFromBank: true,
  allowGuests: true,
  showCommunityStats: true,
  showArchive: true,
  showShareButton: true,
  enableStreakShield: true,
  streakRule: 'qotd_or_exam',
};

export interface QotdStats {
  totalResponses: number;
  correctCount: number;
  accuracyPct: number;
  optionCounts: Record<string, number>;
}

export interface QotdItem {
  id: string;
  scheduledDate: string; // YYYY-MM-DD (IST)
  displayOrder: number;
  sourceQuestionId?: string | null;
  topic: string;
  questionEnglish: string;
  questionHindi?: string | null;
  options: QotdOption[];
  correctOptionId?: string; // Revealed to user once answered (always sent to admin)
  explanationEnglish?: string | null;
  explanationHindi?: string | null;
  isActive?: boolean;
  isAutoPicked?: boolean;
  userAnswer?: {
    selectedOptionId: string;
    isCorrect: boolean;
    answeredAt: string;
  } | null;
  stats?: QotdStats;
}

export interface UserStreakSummary {
  currentStreak: number;
  longestStreak: number;
  lastActiveDate: string | null;
  totalQotdSolved: number;
  totalQotdCorrect: number;
  shieldAvailable: boolean;
  solvedTodayCount: number;
}

export interface QotdTodayPayload {
  settings: QotdSettings;
  todayDate: string;
  selectedDate: string;
  items: QotdItem[];
  streak: UserStreakSummary | null;
  archiveDates: string[];
}
