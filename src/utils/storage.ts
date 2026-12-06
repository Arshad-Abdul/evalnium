import type { Quiz, QuizAttemptResult } from '../types/quiz';
import type { Announcement } from '../types/announcement';
import { INITIAL_QUIZZES } from '../data/initialQuizzes';
import { healOptionText } from './parsers';

const QUIZZES_KEY = 'evalnium_quizzes_v3';
const RESULTS_KEY = 'evalnium_results_v3';
export const ANNOUNCEMENTS_KEY = 'evalnium_announcements_v1';

const getApiBaseUrl = () => '/api';


const shouldSkipApiCall = () => {
  if (typeof window === 'undefined') return false;
  const skipApiParam = new URLSearchParams(window.location.search).get('skipApi');
  return skipApiParam === '1' || skipApiParam === 'true';
};

// --- QUIZZES CLOUD & LOCAL SYNC ---
export async function syncQuizzesFromMySQL(): Promise<Quiz[] | null> {
  if (shouldSkipApiCall()) return null;

  try {
    const res = await fetch(`${getApiBaseUrl()}/quizzes`, { credentials: 'include', signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const normalizedData = data.map(q => ({
          ...q,
          difficulty: q.difficulty || 'Medium',
          questions: Array.isArray(q.questions) ? q.questions.map((quest: any) => ({
            ...quest,
            options: Array.isArray(quest.options) ? quest.options.map((o: any) => ({
              ...o,
              text: healOptionText(o.text, o.id)
            })) : quest.options
          })) : q.questions
        }));
        try {
          localStorage.setItem(QUIZZES_KEY, JSON.stringify(normalizedData));
        } catch (storageErr) {
          console.warn('LocalStorage limit reached when caching quizzes, attempting metadata-only fallback:', storageErr);
          try {
            const lightQuizzes = normalizedData.map(q => ({
              ...q,
              questions: []
            }));
            localStorage.setItem(QUIZZES_KEY, JSON.stringify(lightQuizzes));
          } catch {
            // Ignore
          }
        }
        return normalizedData;
      }
    }
  } catch (err) {
    console.warn('Could not fetch quizzes from cloud:', err);
  }
  return null;
}

export function getStoredQuizzes(): Quiz[] {
  try {
    const data = localStorage.getItem(QUIZZES_KEY);
    if (!data) {
      localStorage.setItem(QUIZZES_KEY, JSON.stringify(INITIAL_QUIZZES));
      return INITIAL_QUIZZES;
    }
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) return INITIAL_QUIZZES;
    // Normalize missing difficulty and heal damaged option texts
    return parsed.map(q => ({
      ...q,
      difficulty: q.difficulty || 'Medium',
      questions: Array.isArray(q.questions) ? q.questions.map((quest: any) => ({
        ...quest,
        options: Array.isArray(quest.options) ? quest.options.map((o: any) => ({
          ...o,
          text: healOptionText(o.text, o.id)
        })) : quest.options
      })) : q.questions
    }));
  } catch (err) {
    console.error('Error reading quizzes from storage:', err);
    return INITIAL_QUIZZES;
  }
}

export async function saveQuizToCloud(quiz: Quiz): Promise<boolean> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/quizzes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(quiz),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.error('❌ MySQL quiz save failed:', res.status, err);
      return false;
    }
    return true;
  } catch (err) {
    console.error('❌ MySQL quiz save network error:', err);
    return false;
  }
}

export function saveQuiz(quiz: Quiz, skipCloudSync = false): Quiz[] {
  const quizzes = getStoredQuizzes();
  const existingIdx = quizzes.findIndex(q => q.id === quiz.id);
  
  let updated: Quiz[];
  if (existingIdx >= 0) {
    updated = [...quizzes];
    updated[existingIdx] = { ...quiz, updatedAt: new Date().toISOString() };
  } else {
    updated = [quiz, ...quizzes];
  }
  
  try {
    localStorage.setItem(QUIZZES_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('LocalStorage limit reached when saving quiz:', e);
  }

  if (!skipCloudSync) {
    saveQuizToCloud(quiz);
  }

  return updated;
}

async function fetchQuizQuestionsFromEndpoint(quizId: string, endpoint: 'paper' | 'review'): Promise<{ questions: Quiz['questions'] | null; error?: string }> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/quizzes/${encodeURIComponent(quizId)}/${endpoint}`, {
      credentials: 'include',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return { questions: null, error: errData.error || `Request failed (${res.status})` };
    }
    const data = await res.json();
    if (Array.isArray(data?.questions)) {
      const healed = data.questions.map((quest: any) => ({
        ...quest,
        options: Array.isArray(quest.options) ? quest.options.map((o: any) => ({
          ...o,
          text: healOptionText(o.text, o.id)
        })) : quest.options
      }));
      return { questions: healed };
    }
    return { questions: null, error: 'Invalid response format' };
  } catch (err: any) {
    return { questions: null, error: err?.message || 'Network error' };
  }
}

export const fetchQuizPaperFromCloud = (quizId: string) => fetchQuizQuestionsFromEndpoint(quizId, 'paper');
export const fetchQuizReviewFromCloud = (quizId: string) => fetchQuizQuestionsFromEndpoint(quizId, 'review');

export async function toggleQuizPublishInCloud(id: string, isPublished: boolean): Promise<boolean> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/quizzes/${id}/publish`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ isPublished }),
    });
    return res.ok;
  } catch (err) {
    console.warn('❌ Failed to toggle publish status in cloud:', err);
    return false;
  }
}

export function deleteQuiz(id: string): Quiz[] {
  const quizzes = getStoredQuizzes();
  const updated = quizzes.filter(q => q.id !== id);
  localStorage.setItem(QUIZZES_KEY, JSON.stringify(updated));

  // Clean up results for deleted quiz
  const results = getStoredResults();
  const cleanedResults = results.filter(r => r.quizId !== id);
  localStorage.setItem(RESULTS_KEY, JSON.stringify(cleanedResults));

  fetch(`${getApiBaseUrl()}/quizzes/${id}`, {
    method: 'DELETE',
    credentials: 'include',
  }).catch(() => {});

  return updated;
}

// --- RESULTS & LEADERBOARD CLOUD & LOCAL SYNC ---
async function fetchResultsList(query: string): Promise<QuizAttemptResult[] | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/results${query}`, { credentials: 'include', signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) ? data : null;
  } catch (err) {
    console.warn('Could not fetch results from cloud:', err);
    return null;
  }
}

/**
 * Fetches the public results list (top results used by leaderboards). When `includeMine`
 * is true, the signed-in candidate's own attempts are fetched separately and merged in,
 * so their personal history never disappears just because they are outside the top list.
 */
export async function syncResultsFromMySQL(options: { includeMine?: boolean } = {}): Promise<QuizAttemptResult[] | null> {
  if (shouldSkipApiCall()) return null;

  const [publicList, mine] = await Promise.all([
    fetchResultsList(''),
    options.includeMine ? fetchResultsList('?mine=1&limit=500') : Promise.resolve(null),
  ]);

  if (!publicList && !mine) return null;

  const byId = new Map<string, QuizAttemptResult>();
  for (const r of publicList || []) byId.set(r.id, r);
  for (const r of mine || []) byId.set(r.id, r); // own rows include full email & answers
  const data = Array.from(byId.values());

  try {
    localStorage.setItem(RESULTS_KEY, JSON.stringify(data));
  } catch (storageErr) {
    console.warn('LocalStorage limit reached when caching results:', storageErr);
  }
  return data;
}

export const fetchResultsFromServer = syncResultsFromMySQL;

export function getStoredResults(): QuizAttemptResult[] {
  try {
    const data = localStorage.getItem(RESULTS_KEY);
    return data ? JSON.parse(data) : [];
  } catch (err) {
    console.error('Error reading results from storage:', err);
    return [];
  }
}

export function saveResult(result: QuizAttemptResult, options: { skipCloudSync?: boolean } = {}): QuizAttemptResult[] {
  const results = getStoredResults();
  
  // Check if same candidate has already attempted this quiz (by quizId or title)
  const existingIdx = results.findIndex(
    r => (r.quizId === result.quizId || (r.quizTitle && r.quizTitle === result.quizTitle)) &&
         (r.candidateName.toLowerCase().trim() === result.candidateName.toLowerCase().trim())
  );

  let updated: QuizAttemptResult[];
  if (existingIdx >= 0) {
    const existing = results[existingIdx];
    const newAttemptCount = (existing.attemptsCount || 1) + 1;
    const updatedEntry: QuizAttemptResult = {
      ...result,
      id: existing.id || result.id,
      attemptsCount: newAttemptCount,
      bestScore: Math.max(existing.bestScore || existing.score || 0, result.score),
      bestPercentage: Math.max(existing.bestPercentage || existing.percentage || 0, result.percentage),
    };
    updated = [...results];
    updated[existingIdx] = updatedEntry;
  } else {
    updated = [{ ...result, attemptsCount: 1, bestScore: result.score, bestPercentage: result.percentage }, ...results];
  }

  try {
    localStorage.setItem(RESULTS_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('LocalStorage limit reached when saving exam result:', e);
  }

  // Push to MySQL Server async
  if (!options.skipCloudSync) {
    fetch(`${getApiBaseUrl()}/results`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(result),
    }).catch(() => {});
  }

  return updated;
}

/**
 * Submits a result to the server and returns it merged with the server's
 * authoritative grading (score, percentage, pass/fail, counts).
 * Falls back to the client-calculated result if the server is unreachable.
 */
export async function submitResultToServer(result: QuizAttemptResult): Promise<{ result: QuizAttemptResult; synced: boolean }> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/results`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(result),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { result, synced: false };
    const data = await res.json().catch(() => null);
    const auth = data?.result;
    if (!auth || typeof auth.percentage !== 'number') return { result, synced: true };
    return {
      synced: true,
      result: {
        ...result,
        score: Number(auth.score),
        maxScore: Number(auth.maxScore),
        percentage: Number(auth.percentage),
        passed: Boolean(auth.passed),
        correctAnswers: Number(auth.correctAnswers),
        wrongAnswers: Number(auth.wrongAnswers),
        skippedQuestions: Number(auth.skippedQuestions),
        clientScoreUnavailable: false,
      },
    };
  } catch {
    return { result, synced: false };
  }
}

// --- ANNOUNCEMENTS CLOUD & LOCAL SYNC ---
export function getStoredAnnouncements(): Announcement[] {
  try {
    const data = localStorage.getItem(ANNOUNCEMENTS_KEY);
    return data ? JSON.parse(data) : [
      {
        id: 'ann_default_1',
        title: 'UGC NET 2026 Bilingual Mock Series Live Now!',
        message: 'Practice 100+ LIS metric science questions with negative marking & instant explanations.',
        scheduledDateTime: new Date().toISOString(),
        isActive: true,
        createdAt: new Date().toISOString()
      }
    ];
  } catch {
    return [];
  }
}

export async function syncAnnouncementsFromMySQL(): Promise<Announcement[] | null> {
  if (shouldSkipApiCall()) return null;

  try {
    const res = await fetch(`${getApiBaseUrl()}/announcements`, { credentials: 'include', signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        try {
          localStorage.setItem(ANNOUNCEMENTS_KEY, JSON.stringify(data));
        } catch (storageErr) {
          console.warn('LocalStorage limit reached when caching announcements:', storageErr);
        }
        return data;
      }
    }
  } catch (err) {
    console.warn('Could not fetch announcements from cloud:', err);
  }
  return null;
}

export function saveAnnouncementToCloud(ann: Announcement): void {
  fetch(`${getApiBaseUrl()}/announcements`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(ann),
  }).catch(() => {});
}

export function deleteAnnouncementFromCloud(id: string): void {
  fetch(`${getApiBaseUrl()}/announcements/${id}`, {
    method: 'DELETE',
    credentials: 'include',
  }).catch(() => {});
}
