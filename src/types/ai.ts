export interface AiSuiteSettings {
  enabled: boolean;
  model: 'gemini-3-flash-preview' | 'gemini-2.5-flash' | 'gemini-2.5-flash-lite';
  dailyLimitPerStudent: number;
  dailyTopicPracticeLimit: number;
  minFullExamsForTopicPractice: number;
  maxTopicPracticeQuestions: 5 | 10 | 15 | 20;
  topicPracticeBankOnlyDefault: boolean;
  exemptBankOnlyPyqFromLimit: boolean;
  enableMockInterview: boolean;
  dailyMockInterviewLimit: number;
  mockInterviewQuestionCount: number;
  minExamsForMockInterview: number;
  allowMockInterviewReEval: boolean;
  enableMockInterviewWebSearch: boolean;
  enableCareerCounselor: boolean;
  dailyCareerCounselorLimit: number;
  careerFollowupLimitPerSession: number;
  minExamsForCareerCounselor: number;
  enableCareerWebSearch: boolean;
  enableQuestionTutor: boolean;
  enableFlashcards: boolean;
  dailyFlashcardsLimit: number;
  flashcardsPerDeck: number;
  minMistakesForFlashcards: number;
  enableWeaknessPlan: boolean;
  minExamsForStudyPlan: number;
  studyPlanCooldownHours: number;
  studyPlanMinNewExamsForRefresh: number;
  maxStudyPlanDays: number;
  maxStudyPlanSubtopics: number;
  dashboardSubtopicPreviewCount: number;
  enableJobEligibility: boolean;
  enableAdminJobAutofill: boolean;
  enableAdminExplanationGen: boolean;
}

export const DEFAULT_AI_SETTINGS: AiSuiteSettings = {
  enabled: true,
  model: 'gemini-3-flash-preview',
  dailyLimitPerStudent: 10,
  dailyTopicPracticeLimit: 2,
  minFullExamsForTopicPractice: 1,
  maxTopicPracticeQuestions: 15,
  topicPracticeBankOnlyDefault: true,
  exemptBankOnlyPyqFromLimit: false,
  enableMockInterview: true,
  dailyMockInterviewLimit: 2,
  mockInterviewQuestionCount: 5,
  minExamsForMockInterview: 0,
  allowMockInterviewReEval: false,
  enableMockInterviewWebSearch: false,
  enableCareerCounselor: true,
  dailyCareerCounselorLimit: 3,
  careerFollowupLimitPerSession: 5,
  minExamsForCareerCounselor: 0,
  enableCareerWebSearch: false,
  enableQuestionTutor: true,
  enableFlashcards: true,
  dailyFlashcardsLimit: 2,
  flashcardsPerDeck: 10,
  minMistakesForFlashcards: 3,
  enableWeaknessPlan: true,
  minExamsForStudyPlan: 2,
  studyPlanCooldownHours: 24,
  studyPlanMinNewExamsForRefresh: 1,
  maxStudyPlanDays: 30,
  maxStudyPlanSubtopics: 20,
  dashboardSubtopicPreviewCount: 10,
  enableJobEligibility: true,
  enableAdminJobAutofill: true,
  enableAdminExplanationGen: true,
};

export interface AiQuestionExplanation {
  whyCorrect: string;
  whyWrong?: string | null;
  memoryTrick: string;
  keyConcept: string;
  cached?: boolean;
}

export interface AiStudyPlan {
  summary: string;
  strengths: string[];
  weakTopics: string[];
  timeInsights?: string[];
  planDays?: number;
  subtopicsAnalyzed?: number;
  completedDays?: string[];
  generatedAt?: string;
  attemptsAtGeneration?: number;
  sevenDayPlan: Array<{
    day: string;
    focus: string;
    action: string;
  }>;
  cached?: boolean;
}

export interface StudyPlanMeta {
  enabled: boolean;
  completedExams: number;
  minExamsRequired: number;
  unlocked: boolean;
  maxPlanDays: number;
  maxSubtopicsCap: number;
  availableWeakSubtopics: number;
  cooldownHours: number;
  minNewExamsForRefresh: number;
  canRefresh: boolean;
  refreshBlockedReason: string | null;
  hoursUntilRefresh: number;
  newExamsSinceLastPlan: number;
  isAdminBypass: boolean;
}

export interface AiJobEligibilityResult {
  verdict: 'Eligible' | 'Partially Eligible' | 'Not Eligible';
  matchScore?: number;
  summary: string;
  clauseChecklist?: Array<{
    criterion: string;
    status: 'met' | 'gap' | 'verify';
    detail: string;
  }>;
  documentsChecklist?: string[];
  reasons: string[];
  missingRequirements: string[];
  interviewQuestions: Array<{
    question: string;
    tip: string;
  }>;
  cached?: boolean;
  remainingQuota?: number;
}

export interface AiFlashcardsResult {
  title: string;
  mode?: 'ai' | 'instant';
  source?: 'mistakes' | 'bookmarks';
  subtopic?: string;
  sourceQuestionIds?: string[];
  masteredIndices?: number[];
  reviewAgainIndices?: number[];
  cards: Array<{
    front: string;
    back: string;
    topic: string;
    questionId?: string;
  }>;
  cached?: boolean;
}

export interface AiDoubtAssistResult {
  answer: string;
  keyTakeaway: string;
  cached?: boolean;
}

export interface AdminAiOverview {
  settings: AiSuiteSettings;
  hasApiKey: boolean;
  maskedKey: string | null;
  keySource: 'env' | 'database' | 'none';
  kpis: {
    totalCalls: number;
    cacheHits: number;
    cacheHitRate: number;
    todayCalls: number;
    uniqueStudents: number;
  };
  featureBreakdown: Array<{
    feature: string;
    total: number;
    cachedCount: number;
  }>;
  recentLogs: Array<{
    id: number;
    feature: string;
    actorEmail: string;
    actorRole: string;
    model: string;
    cached: boolean;
    promptSummary: string;
    createdAt: string;
  }>;
}
