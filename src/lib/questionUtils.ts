import type { Question } from '../types';

/**
 * Normalizes a question stem to lowercase alphanumeric words for deterministic
 * deduplication and shared explanation caching.
 */
export function normalizeQuestionStem(stem: string): string {
  return (stem || '')
    .toLowerCase()
    .replace(/^(q?\d+[\.\)\:\-\s]+)/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Produces a deterministic, Firestore-document-ID-safe 32-char hex-like fingerprint
 * from normalized question text (no external crypto dependency required in browser).
 */
export function computeContentHash(stem: string): string {
  const normalized = normalizeQuestionStem(stem);
  let h1 = 0xdeadbeef ^ normalized.length;
  let h2 = 0x41c6ce57 ^ normalized.length;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const part1 = (h2 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h1 >>> 0).toString(16).padStart(8, '0');
  return `qhash_${part1}${part2}`;
}

function tokenSet(text: string): Set<string> {
  return new Set(
    normalizeQuestionStem(text)
      .split(' ')
      .filter((w) => w.length > 2)
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  a.forEach((token) => {
    if (b.has(token)) intersection += 1;
  });
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Checks whether a candidate question stem duplicates an existing question in the bank
 * via exact normalized hash OR high Jaccard lexical overlap (>= 0.85).
 */
export function findDuplicateQuestion(
  candidateStem: string,
  existingQuestions: Array<Pick<Question, 'stem' | 'contentHash'>>
): { isDuplicate: boolean; matchedStem?: string } {
  const candidateHash = computeContentHash(candidateStem);
  const candidateTokens = tokenSet(candidateStem);

  for (const existing of existingQuestions) {
    const existingHash = existing.contentHash || computeContentHash(existing.stem);
    if (existingHash === candidateHash) {
      return { isDuplicate: true, matchedStem: existing.stem };
    }
    if (candidateTokens.size >= 5) {
      const existingTokens = tokenSet(existing.stem);
      if (jaccardSimilarity(candidateTokens, existingTokens) >= 0.85) {
        return { isDuplicate: true, matchedStem: existing.stem };
      }
    }
  }
  return { isDuplicate: false };
}

/**
 * Strictly validates external reference URLs to allow only http:// or https:// schemes,
 * blocking javascript:, data:, or malformed links.
 */
export function isSafeHttpUrl(url: string | undefined | null): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Safely triggers brief haptic feedback on devices supporting the Web Vibration API,
 * failing silently without throwing on unsupported browsers (e.g. iOS Safari / desktop).
 */
export function triggerHapticFeedback(pattern: number | number[] = 45): void {
  try {
    if (
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      const prefersReduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!prefersReduced) {
        navigator.vibrate(pattern);
      }
    }
  } catch {
    // Gracefully ignore when browser blocks vibration
  }
}
