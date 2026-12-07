/**
 * Auto-heal options that lost their leading "(A)" or "A-" due to legacy parsing.
 * Extracted into its own lightweight module so storage.ts does not pull mammoth/papaparse
 * into the initial client bundle.
 */
export function healOptionText(text: string, optionId?: string): string {
  if (!text) return text;
  const trimmed = text.trim();
  const hasHindi = /[क-ङ]/.test(trimmed);

  const getRestoredLead = (optId?: string) => {
    if (hasHindi) {
      const u = (optId || 'A').toString().trim().toUpperCase();
      if (u === 'A' || u === '1' || u === 'क') return '(क)';
      if (u === 'B' || u === '2' || u === 'ख') return '(ख)';
      if (u === 'C' || u === '3' || u === 'ग') return '(ग)';
      if (u === 'D' || u === '4' || u === 'घ') return '(घ)';
      if (u === 'E' || u === '5' || u === 'ङ') return '(ङ)';
      return `(${optId})`;
    }
    if (!optId) return '(A)';
    const u = optId.toString().trim().toUpperCase();
    if (u === 'A' || u === '1') return '(A)';
    if (u === 'B' || u === '2') return '(B)';
    if (u === 'C' || u === '3') return '(C)';
    if (u === 'D' || u === '4') return '(D)';
    if (u === 'E' || u === '5') return '(E)';
    if (u === 'क') return '(क)';
    if (u === 'ख') return '(ख)';
    if (u === 'ग') return '(ग)';
    if (u === 'घ') return '(घ)';
    if (u === 'ङ') return '(ङ)';
    return `(${u})`;
  };

  // Case 1: Match-the-following starting with dash or colon
  if (/^[\s\-\–—\:]+\s*\([IVX0-9a-z]+\)[\s\,]+[\(\[]?[B-Eb-e][\)\]]?\s*[\-\–—\:\=→]/i.test(trimmed)) {
    const cleanRest = trimmed.replace(/^[\s\-\–—\:]+/, '');
    return '(A)-' + cleanRest.replace(/^[\-\–—\:]+/, '').trim();
  }
  if (/^[\s\-\–—\:]+\s*[IVX0-9a-z]+[\s\,]+[\(\[]?[B-Eb-e][\)\]]?\s*[\-\–—\:\=→]/i.test(trimmed)) {
    const cleanRest = trimmed.replace(/^[\s\-\–—\:]+/, '');
    return 'A-' + cleanRest.replace(/^[\-\–—\:]+/, '').trim();
  }
  if (/^\([IVX0-9a-z]+\)\s*[\s\,]+[\(\[]?[B-Eb-e][\)\]]?\s*[\-\–—\:\=→]/i.test(trimmed)) {
    return '(A)-' + trimmed;
  }
  if (/^[IVX0-9a-z]+[\s\,]+[\(\[]?[B-Eb-e][\)\]]?\s*[\-\–—\:\=→]/i.test(trimmed)) {
    return 'A-' + trimmed;
  }

  // Case 2: Combo starting with "and " or "& " or "और "
  if (/^[\s\,\|;/]*(?:and|और|\&)\s*(?:\([A-Ea-eक-ङ]\)|[A-Ea-eक-ङ]\b)/i.test(trimmed)) {
    const restored = getRestoredLead(optionId);
    const cleanTail = trimmed.replace(/^[\s\,\|;/]*(?:and|और|\&)\s*/i, '');
    const connector = hasHindi ? ' और ' : ' and ';
    return `${restored}${connector}${cleanTail}`;
  }

  // Case 3: Combo starting with comma / punctuation
  const damagedCommaMatch = trimmed.match(/^[\s\,\|;/]+\s*(\([A-Ea-eक-ङ]\)|[A-Ea-eक-ङ]\))\s*([\,\s].*)$/i);
  if (damagedCommaMatch) {
    const nextLetter = damagedCommaMatch[1].replace(/[\(\)\s]/g, '').toUpperCase();
    let restored = getRestoredLead(optionId);
    if (!optionId) {
      if (nextLetter === 'B' || nextLetter === 'ख') restored = hasHindi ? '(क)' : '(A)';
      else if (nextLetter === 'C' || nextLetter === 'ग') restored = hasHindi ? '(ख)' : '(B)';
      else if (nextLetter === 'D' || nextLetter === 'घ') restored = hasHindi ? '(ग)' : '(C)';
      else restored = hasHindi ? '(क)' : '(A)';
    }
    const cleanTail = trimmed.replace(/^[\s\,\|;/]+\s*/, '');
    return `${restored}, ${cleanTail}`;
  }

  // Corrupted leading commas before a valid letter
  if (/^[\s\,\|;/]+\s*(\([A-Ea-eक-ङ]\)|[A-Ea-eक-ङ]\b)/i.test(trimmed)) {
    return trimmed.replace(/^[\s\,\|;/]+\s*/, '');
  }

  return trimmed;
}

export function healMatchOption(text: string, optionId?: string): string {
  return healOptionText(text, optionId);
}
