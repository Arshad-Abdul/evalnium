export interface ChallengePayload {
  q: string; // quizId
  n: string; // challenger name
  s: number; // score
  m: number; // maxScore
  p: number; // percentage
  t: number; // timeSpentSeconds
}

const STORAGE_PREFIX = 'evalnium_h2h_challenge_';

export function encodeChallenge(payload: ChallengePayload): string {
  try {
    const json = JSON.stringify(payload);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

export function decodeChallenge(raw: string | null): ChallengePayload | null {
  if (!raw) return null;
  try {
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    if (!obj || typeof obj.n !== 'string' || typeof obj.p !== 'number') return null;
    return {
      q: String(obj.q || ''),
      n: String(obj.n).slice(0, 60),
      s: Number(obj.s || 0),
      m: Number(obj.m || 0),
      p: Number(obj.p || 0),
      t: Number(obj.t || 0),
    };
  } catch {
    return null;
  }
}

export function getActiveChallenge(quizId: string): ChallengePayload | null {
  if (typeof window === 'undefined' || !quizId) return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = decodeChallenge(params.get('challenge'));
    if (fromUrl && (!fromUrl.q || fromUrl.q === quizId)) {
      sessionStorage.setItem(`${STORAGE_PREFIX}${quizId}`, JSON.stringify(fromUrl));
      return fromUrl;
    }
    const cached = sessionStorage.getItem(`${STORAGE_PREFIX}${quizId}`);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && typeof parsed.n === 'string') return parsed;
    }
  } catch { /* ignore */ }
  return null;
}

export function buildChallengeUrl(quizSlugOrId: string, payload: ChallengePayload): string {
  const token = encodeChallenge(payload);
  const base = typeof window !== 'undefined' ? window.location.origin : 'https://evalnium.com';
  return `${base}/exam/${encodeURIComponent(quizSlugOrId)}?challenge=${encodeURIComponent(token)}`;
}

export function formatChallengeTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
}
