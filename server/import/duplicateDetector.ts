import type { ExtractedImportQuestion } from '../../src/types.ts';

export function normalizeStemForComparison(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^(?:q\.?\s*|question\s*)?\d+[.):\-]?\s*/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeStemContentHash(stem: string): string {
  const normalized = normalizeStemForComparison(stem);
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `h_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function canonicalExactText(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function canonicalExactOptions(options?: string[]): string[] {
  if (!Array.isArray(options)) return [];
  return options.map((o) => canonicalExactText(String(o || ''))).filter(Boolean);
}

function isExact100PercentMatch(
  stemA: string,
  optsA: string[],
  stemB: string,
  optsB: string[]
): boolean {
  if (stemA !== stemB) return false;
  // When both questions have options, all options must also match 100%
  if (optsA.length > 0 && optsB.length > 0) {
    if (optsA.length !== optsB.length) return false;
    for (let i = 0; i < optsA.length; i += 1) {
      if (optsA[i] !== optsB[i]) return false;
    }
  }
  return true;
}

export interface ExistingQuestionRef {
  stem: string;
  options?: string[];
}

export function flagDuplicatesInImportBatch(
  questions: ExtractedImportQuestion[],
  existingBankQuestions: ExistingQuestionRef[]
): ExtractedImportQuestion[] {
  interface IndexedEntry {
    rawStem: string;
    exactStem: string;
    exactOptions: string[];
    options?: string[];
    source: 'existing_bank' | 'current_batch';
  }

  // Group by exactStem for fast O(1) lookup on large question banks
  const byStem = new Map<string, IndexedEntry[]>();

  const addToIndex = (entry: IndexedEntry) => {
    const bucket = byStem.get(entry.exactStem);
    if (bucket) {
      bucket.push(entry);
    } else {
      byStem.set(entry.exactStem, [entry]);
    }
  };

  for (const eq of existingBankQuestions) {
    if (!eq || typeof eq.stem !== 'string') continue;
    const rawStem = eq.stem.trim();
    if (rawStem.length < 3) continue;
    const cleanOpts = Array.isArray(eq.options)
      ? eq.options.map((o) => String(o || '').trim()).filter(Boolean)
      : undefined;
    addToIndex({
      rawStem,
      exactStem: canonicalExactText(rawStem),
      exactOptions: canonicalExactOptions(cleanOpts),
      options: cleanOpts,
      source: 'existing_bank',
    });
  }

  return questions.map((q) => {
    const rawStem = q.stem.trim();
    if (rawStem.length < 3) {
      return q;
    }

    const exactStem = canonicalExactText(rawStem);
    const cleanOpts = q.options.map((o) => o.trim()).filter(Boolean);
    const exactOptions = canonicalExactOptions(cleanOpts);

    const candidates = byStem.get(exactStem) || [];
    const matchedEntry =
      candidates.find((entry) =>
        isExact100PercentMatch(exactStem, exactOptions, entry.exactStem, entry.exactOptions)
      ) || null;

    // Add current question to index for intra-batch 100% duplicate detection
    addToIndex({
      rawStem,
      exactStem,
      exactOptions,
      options: cleanOpts,
      source: 'current_batch',
    });

    if (!matchedEntry) {
      return q;
    }

    const sourceLabel =
      matchedEntry.source === 'existing_bank'
        ? 'existing bank question'
        : 'earlier question in this import batch';

    const dupMessage = `100% exact duplicate of an ${sourceLabel}.`;

    const nextStatus =
      q.validationStatus === 'valid' ? 'duplicate' : q.validationStatus;

    return {
      ...q,
      validationStatus: nextStatus,
      validationWarnings: [...q.validationWarnings, dupMessage],
      duplicateKind: 'exact',
      duplicateMatchStem: matchedEntry.rawStem,
      duplicateMatchOptions: matchedEntry.options,
      duplicateMatchSource: matchedEntry.source,
      similarityScore: 1,
      duplicateAction: 'skip',
    };
  });
}
