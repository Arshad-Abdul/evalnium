/**
 * Lightweight, dependency-free list/statement formatting helpers.
 * Split out of parsers.ts so student-facing components do not pull mammoth/papaparse
 * into their bundle. parsers.ts re-exports these for backward compatibility.
 */
import type { ListOrderStyle } from '../types/quiz';

/**
 * Returns formatted prefix (e.g. "A.", "I.", "1.", "•", "➜") according to the chosen order style.
 */
export function getItemPrefix(index: number, style?: ListOrderStyle): string {
  switch (style) {
    case 'alpha_upper':
      return `${String.fromCharCode(65 + index)}.`;
    case 'roman_upper': {
      const roman = ['I.', 'II.', 'III.', 'IV.', 'V.', 'VI.', 'VII.', 'VIII.'];
      return roman[index] || `${index + 1}.`;
    }
    case 'numeric':
      return `${index + 1}.`;
    case 'alpha_lower':
      return `(${String.fromCharCode(97 + index)})`;
    case 'roman_lower': {
      const roman = ['(i)', '(ii)', '(iii)', '(iv)', '(v)', '(vi)', '(vii)', '(viii)'];
      return roman[index] || `(${index + 1})`;
    }
    case 'bullets':
      return '•';
    case 'arrows':
      return '➜';
    case 'none':
    default:
      return '';
  }
}

/**
 * Strips any redundant leading item prefixes e.g. "A. ", "I. ", "1. ", "(A) "
 * so the dynamic list order badge can be applied cleanly.
 */
export function cleanItemText(item: string): string {
  if (!item) return '';
  return item.replace(/^(?:[A-Za-z0-9IVXivx]+[\.\:\)]|\([A-Za-z0-9IVXivx]+\)|[•\-\➜\→])\s+/, '').trim();
}

export interface ExtractedStatementItem {
  label: string; // 'A', 'B', 'Statement I', 'Assertion (A)'
  text: string;
}

export interface MultiStatementStructure {
  lead: string;
  items: ExtractedStatementItem[];
  closing?: string;
}

/**
 * Automatically parses Multi-Premise / Statement questions (e.g., A. ... B. ... C. ... D. ... Choose the correct answer:).
 * Supports UGC-NET, NTA, and State PSC multi-statement formats.
 */
export function extractStatementsStructure(text: string): MultiStatementStructure | null {
  if (!text) return null;

  // If question is a Match the Following question with List I and List II, let Match Following take precedence
  if (/(?:List\s*I|सूची\s*I|Column\s*A|खण्ड\s*A)/i.test(text) && /(?:List\s*II|सूची\s*II|Column\s*B|खण्ड\s*B)/i.test(text)) {
    return null;
  }

  // Strict closing prompt lookahead: only split at genuine instruction prompts (never mid-sentence words like "Code for Classifiers" or "from the results")
  const closingLookahead = '(?=(?:\\s*(?:(?:^|\\n|\\.\\s+)(?:Choose\\s+(?:the\\s+)?(?:correct|most)|Select\\s+(?:the\\s+)?(?:correct|most)|In\\s+(?:the\\s+)?light\\s+of|From\\s+the\\s+(?:above|following)|Codes?\\s*:|Options?\\s*:|नीचे\\s+दिए|सही\\s+उत्तर|उपरोक्त\\s+कथन))|$))';

  // 1. Statements I / II / III / IV (supports "Statement I:", "Statement-I:", "Statement 1:", "कथन I:")
  const stmtRegex = new RegExp(`(?:^|\\s+)(Statement[\\s\\-]*(?:I|1)|कथन[\\s\\-]*(?:I|1))\\s*:?\\s*([\\s\\S]+?)(?:\\s+(Statement[\\s\\-]*(?:II|2)|कथन[\\s\\-]*(?:II|2))\\s*:?\\s*)([\\s\\S]+?)(?:(?:\\s+(Statement[\\s\\-]*(?:III|3)|कथन[\\s\\-]*(?:III|3))\\s*:?\\s*)([\\s\\S]+?))?(?:(?:\\s+(Statement[\\s\\-]*(?:IV|4)|कथन[\\s\\-]*(?:IV|4))\\s*:?\\s*)([\\s\\S]+?))?${closingLookahead}`, 'i');
  let m = text.match(stmtRegex);
  if (m && m.index !== undefined) {
    const items = [
      { label: m[1].trim(), text: m[2].trim() },
      { label: m[3].trim(), text: m[4].trim() },
    ];
    if (m[5] && m[6]) items.push({ label: m[5].trim(), text: m[6].trim() });
    if (m[7] && m[8]) items.push({ label: m[7].trim(), text: m[8].trim() });
    return {
      lead: text.substring(0, m.index).trim(),
      items,
      closing: text.substring(m.index + m[0].length).trim() || undefined
    };
  }

  // 2. Assertion (A) / Reason (R)
  const arRegex = new RegExp(`(?:^|\\s+)(Assertion\\s*\\(?A\\)?|अभिकथन\\s*\\(?A\\)?)\\s*:?\\s*([\\s\\S]+?)(?:\\s+(Reason\\s*\\(?R\\)?|कारण\\s*\\(?R\\)?)\\s*:?\\s*)([\\s\\S]+?)${closingLookahead}`, 'i');
  m = text.match(arRegex);
  if (m && m.index !== undefined) {
    return {
      lead: text.substring(0, m.index).trim(),
      items: [
        { label: m[1].trim(), text: m[2].trim() },
        { label: m[3].trim(), text: m[4].trim() },
      ],
      closing: text.substring(m.index + m[0].length).trim() || undefined
    };
  }

  // 3. Sequential lettered statements: A -> B -> C (and optional D, E, F)
  // Supports A. ... B. ... C. ... OR (A) ... (B) ... (C) ... OR A) ... B) ...
  const lettersRegex = new RegExp(`(?:^|\\s+)(?:A[\\.\\)]|\\(A\\))\\s+([\\s\\S]+?)(?:\\s+(?:B[\\.\\)]|\\(B\\))\\s+)([\\s\\S]+?)(?:\\s+(?:C[\\.\\)]|\\(C\\))\\s+)([\\s\\S]+?)(?:(?:\\s+(?:D[\\.\\)]|\\(D\\))\\s+)([\\s\\S]+?))?(?:(?:\\s+(?:E[\\.\\)]|\\(E\\))\\s+)([\\s\\S]+?))?(?:(?:\\s+(?:F[\\.\\)]|\\(F\\))\\s+)([\\s\\S]+?))?${closingLookahead}`, 'i');
  m = text.match(lettersRegex);
  if (m && m.index !== undefined) {
    const items = [
      { label: 'A', text: m[1].trim() },
      { label: 'B', text: m[2].trim() },
      { label: 'C', text: m[3].trim() },
    ];
    if (m[4]) items.push({ label: 'D', text: m[4].trim() });
    if (m[5]) items.push({ label: 'E', text: m[5].trim() });
    if (m[6]) items.push({ label: 'F', text: m[6].trim() });
    return {
      lead: text.substring(0, m.index).trim(),
      items,
      closing: text.substring(m.index + m[0].length).trim() || undefined
    };
  }

  // 4. Roman numerals: I -> II -> III -> IV (and optional V)
  const romanRegex = new RegExp(`(?:^|\\s+)(?:I[\\.\\)]|\\(I\\)|\\(i\\))\\s+([\\s\\S]+?)(?:\\s+(?:II[\\.\\)]|\\(II\\)|\\(ii\\))\\s+)([\\s\\S]+?)(?:\\s+(?:III[\\.\\)]|\\(III\\)|\\(iii\\))\\s+)([\\s\\S]+?)(?:\\s+(?:IV[\\.\\)]|\\(IV\\)|\\(iv\\))\\s+)([\\s\\S]+?)(?:(?:\\s+(?:V[\\.\\)]|\\(V\\)|\\(v\\))\\s+)([\\s\\S]+?))?${closingLookahead}`, 'i');
  m = text.match(romanRegex);
  if (m && m.index !== undefined) {
    const items = [
      { label: 'I', text: m[1].trim() },
      { label: 'II', text: m[2].trim() },
      { label: 'III', text: m[3].trim() },
      { label: 'IV', text: m[4].trim() },
    ];
    if (m[5]) items.push({ label: 'V', text: m[5].trim() });
    return {
      lead: text.substring(0, m.index).trim(),
      items,
      closing: text.substring(m.index + m[0].length).trim() || undefined
    };
  }

  // 5. Hindi Devanagari letters: क -> ख -> ग -> घ (and optional ङ)
  const hindiLettersRegex = new RegExp(`(?:^|\\s+)(?:क[\\.\\)]|\\(क\\))\\s+([\\s\\S]+?)(?:\\s+(?:ख[\\.\\)]|\\(ख\\))\\s+)([\\s\\S]+?)(?:\\s+(?:ग[\\.\\)]|\\(ग\\))\\s+)([\\s\\S]+?)(?:(?:\\s+(?:घ[\\.\\)]|\\(घ\\))\\s+)([\\s\\S]+?))?(?:(?:\\s+(?:ङ[\\.\\)]|\\(ङ\\))\\s+)([\\s\\S]+?))?${closingLookahead}`, 'i');
  m = text.match(hindiLettersRegex);
  if (m && m.index !== undefined) {
    const items = [
      { label: 'क', text: m[1].trim() },
      { label: 'ख', text: m[2].trim() },
      { label: 'ग', text: m[3].trim() },
    ];
    if (m[4]) items.push({ label: 'घ', text: m[4].trim() });
    if (m[5]) items.push({ label: 'ङ', text: m[5].trim() });
    return {
      lead: text.substring(0, m.index).trim(),
      items,
      closing: text.substring(m.index + m[0].length).trim() || undefined
    };
  }

  return null;
}

/** Minimal answer-key shape shared by Question / ParsedQuestion. */
export interface AnswerKeyLike {
  correctOptionId?: string | null;
  correctOptionIds?: string[] | null;
}

/** True if optionId is a correct answer (MSQ-aware: prefers correctOptionIds when non-empty). */
export function isCorrectOptionId(q: AnswerKeyLike, optionId: string): boolean {
  return Array.isArray(q.correctOptionIds) && q.correctOptionIds.length
    ? q.correctOptionIds.includes(optionId)
    : optionId === q.correctOptionId;
}

/** Human-readable list of correct option ids, e.g. "A" or "A, C". */
export function formatCorrectOptionIds(q: AnswerKeyLike): string {
  return Array.isArray(q.correctOptionIds) && q.correctOptionIds.length
    ? q.correctOptionIds.join(', ')
    : String(q.correctOptionId ?? '');
}

/** True if the question carries any answer key (single or multi). */
export function hasAnswerKey(q: AnswerKeyLike | null | undefined): boolean {
  return Boolean(q && (q.correctOptionId || (Array.isArray(q.correctOptionIds) && q.correctOptionIds.length > 0)));
}
