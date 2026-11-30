import type { ExamSession, Question, SRSCard, SRSResult } from '../types';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type SRSPriorityBucket =
  | 'incorrect_priority'
  | 'due_now'
  | 'weak_accuracy'
  | 'unseen'
  | 'scheduled';

export interface RankedSRSQuestion {
  question: Question;
  card: SRSCard | null;
  bucket: SRSPriorityBucket;
  accuracyPercent: number | null;
  isDue: boolean;
  priorityScore: number;
}

export interface SRSQueueSummary {
  incorrectPriorityCount: number;
  dueNowCount: number;
  weakAccuracyCount: number;
  unseenCount: number;
  scheduledCount: number;
  totalActionableCount: number;
}

/**
 * Computes the next SM-2 / accuracy-weighted spaced-repetition state
 * for a single question after a mock exam attempt.
 *
 * - Incorrect answers reset streak to 0, lower ease factor, and schedule
 *   an immediate review (0-day interval) so they surface first in future sessions.
 * - Skipped answers reset streak and schedule a 12-hour review.
 * - Correct answers increase streak and scale intervals (1d -> 3d -> interval * easeFactor),
 *   modulated by cumulative historical accuracy.
 */
export function computeNextSRSCard(
  existing: SRSCard | undefined,
  params: {
    userId: string;
    questionId: string;
    bankId: string;
    result: SRSResult;
    nowMs?: number;
  }
): SRSCard {
  const now = params.nowMs ?? Date.now();
  const prevAttempts = existing?.attempts ?? 0;
  const prevCorrect = existing?.correctCount ?? 0;
  const prevIncorrect = existing?.incorrectCount ?? 0;
  const prevStreak = existing?.streak ?? 0;
  const prevEase = existing?.easeFactor ?? 2.5;
  const prevInterval = existing?.intervalDays ?? 0;

  const attempts = Math.min(10000, prevAttempts + 1);
  const correctCount = Math.min(attempts, prevCorrect + (params.result === 'correct' ? 1 : 0));
  const incorrectCount = Math.min(attempts, prevIncorrect + (params.result === 'incorrect' ? 1 : 0));
  const accuracy = attempts > 0 ? correctCount / attempts : 0;

  let streak = prevStreak;
  let easeFactor = prevEase;
  let intervalDays = prevInterval;
  let nextReviewAt = now;

  if (params.result === 'incorrect') {
    streak = 0;
    easeFactor = Math.max(1.3, Number((prevEase - 0.3).toFixed(2)));
    intervalDays = 0;
    nextReviewAt = now;
  } else if (params.result === 'skipped') {
    streak = 0;
    easeFactor = Math.max(1.3, Number((prevEase - 0.15).toFixed(2)));
    intervalDays = 0.5;
    nextReviewAt = now + 12 * HOUR_MS;
  } else {
    streak = Math.min(10000, prevStreak + 1);
    const easeDelta = accuracy >= 0.8 ? 0.12 : accuracy >= 0.6 ? 0.06 : 0.02;
    easeFactor = Math.min(2.5, Number((prevEase + easeDelta).toFixed(2)));

    if (streak === 1) {
      // If the candidate previously missed this question, keep the first recovery check tight (1 day)
      intervalDays = 1;
    } else if (streak === 2) {
      intervalDays = accuracy < 0.75 ? 2 : 3;
    } else {
      const base = Math.max(3, prevInterval);
      // Scale growth slightly down if historical accuracy is still below CAR-66 75% pass threshold
      const accuracyMultiplier = accuracy < 0.75 ? 0.85 : 1.0;
      intervalDays = Math.min(
        180,
        Math.max(4, Math.round(base * easeFactor * accuracyMultiplier))
      );
    }
    nextReviewAt = now + intervalDays * DAY_MS;
  }

  return {
    userId: params.userId,
    questionId: params.questionId,
    bankId: params.bankId,
    attempts,
    correctCount,
    incorrectCount,
    streak,
    easeFactor,
    intervalDays,
    lastResult: params.result,
    nextReviewAt,
    lastReviewedAt: now,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

/**
 * Reconstructs SRS cards from historical completed sessions for any question
 * that doesn't yet have a persisted SRS record, ensuring immediate scheduling
 * from past MockExamView performance.
 */
export function mergeSRSWithSessionHistory(
  persistedCards: Record<string, SRSCard>,
  sessions: ExamSession[],
  questions: Question[],
  userId: string
): Record<string, SRSCard> {
  const questionById = new Map<string, Question>();
  questions.forEach((q) => questionById.set(q.id, q));

  const derived: Record<string, SRSCard> = {};
  const completedAsc = sessions
    .filter((s) => s.status === 'completed')
    .sort((a, b) => a.updatedAt - b.updatedAt);

  for (const session of completedAsc) {
    for (const qId of session.questionIds) {
      if (persistedCards[qId]) continue;
      const q = questionById.get(qId);
      if (!q) continue;
      const chosen = session.answers[qId];
      const result: SRSResult =
        chosen === undefined ? 'skipped' : chosen === q.correctIndex ? 'correct' : 'incorrect';
      derived[qId] = computeNextSRSCard(derived[qId], {
        userId,
        questionId: qId,
        bankId: q.bankId,
        result,
        nowMs: session.updatedAt,
      });
    }
  }

  return { ...derived, ...persistedCards };
}

/**
 * Ranks a pool of questions using spaced-repetition priority:
 * 1. Incorrectly answered questions (lowest accuracy & highest miss count first)
 * 2. Due scheduled reviews (most overdue & lowest accuracy first)
 * 3. Low-accuracy questions (<75% CAR-66 threshold) even if interval hasn't expired
 * 4. New / unseen questions
 * 5. Mastered future-scheduled questions (soonest review date first)
 */
export function rankQuestionsBySpacedRepetition(
  pool: Question[],
  srsMap: Record<string, SRSCard>,
  nowMs: number = Date.now()
): RankedSRSQuestion[] {
  const ranked: RankedSRSQuestion[] = pool.map((question) => {
    const card = srsMap[question.id] ?? null;

    if (!card || card.attempts === 0) {
      return {
        question,
        card: null,
        bucket: 'unseen',
        accuracyPercent: null,
        isDue: false,
        priorityScore: 2000,
      };
    }

    const accuracy = card.correctCount / card.attempts;
    const accuracyPercent = Math.round(accuracy * 100);
    const isDue = card.nextReviewAt <= nowMs;
    const overdueDays = Math.max(0, (nowMs - card.nextReviewAt) / DAY_MS);

    // Tier 1: Last answered incorrectly OR has incorrect history and is due now
    if (card.lastResult === 'incorrect' || (card.incorrectCount > 0 && isDue)) {
      const score =
        10000 +
        (1 - accuracy) * 2000 +
        Math.min(500, card.incorrectCount * 120) +
        Math.min(500, overdueDays * 40);
      return {
        question,
        card,
        bucket: 'incorrect_priority',
        accuracyPercent,
        isDue: true,
        priorityScore: score,
      };
    }

    // Tier 2: Scheduled review is due now (including skipped or interval-elapsed items)
    if (isDue) {
      const skippedBoost = card.lastResult === 'skipped' ? 600 : 0;
      const score =
        6000 +
        skippedBoost +
        (1 - accuracy) * 1500 +
        Math.min(600, overdueDays * 50);
      return {
        question,
        card,
        bucket: 'due_now',
        accuracyPercent,
        isDue: true,
        priorityScore: score,
      };
    }

    // Tier 3: Below CAR-66 75% accuracy benchmark (weak mastery)
    if (accuracy < 0.75) {
      const score = 4000 + (0.75 - accuracy) * 1500 + card.incorrectCount * 80;
      return {
        question,
        card,
        bucket: 'weak_accuracy',
        accuracyPercent,
        isDue: false,
        priorityScore: score,
      };
    }

    // Tier 5: Mastered & scheduled for future review (soonest due first)
    const daysUntilDue = Math.max(0, (card.nextReviewAt - nowMs) / DAY_MS);
    const score = Math.max(1, 1000 - Math.min(999, daysUntilDue * 5));
    return {
      question,
      card,
      bucket: 'scheduled',
      accuracyPercent,
      isDue: false,
      priorityScore: score,
    };
  });

  return ranked.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) {
      return b.priorityScore - a.priorityScore;
    }
    return a.question.createdAt - b.question.createdAt;
  });
}

export function summarizeSRSQueue(ranked: RankedSRSQuestion[]): SRSQueueSummary {
  let incorrectPriorityCount = 0;
  let dueNowCount = 0;
  let weakAccuracyCount = 0;
  let unseenCount = 0;
  let scheduledCount = 0;

  for (const item of ranked) {
    if (item.bucket === 'incorrect_priority') incorrectPriorityCount += 1;
    else if (item.bucket === 'due_now') dueNowCount += 1;
    else if (item.bucket === 'weak_accuracy') weakAccuracyCount += 1;
    else if (item.bucket === 'unseen') unseenCount += 1;
    else scheduledCount += 1;
  }

  return {
    incorrectPriorityCount,
    dueNowCount,
    weakAccuracyCount,
    unseenCount,
    scheduledCount,
    totalActionableCount: incorrectPriorityCount + dueNowCount + weakAccuracyCount,
  };
}

export function formatNextReviewLabel(card: SRSCard | null, nowMs: number = Date.now()): string {
  if (!card) return 'Unseen';
  if (card.lastResult === 'incorrect' || card.nextReviewAt <= nowMs) {
    return card.lastResult === 'incorrect' ? 'Now (Priority)' : 'Due now';
  }
  const diffMs = card.nextReviewAt - nowMs;
  if (diffMs < DAY_MS) {
    const hours = Math.max(1, Math.round(diffMs / HOUR_MS));
    return `in ${hours}h`;
  }
  const days = Math.max(1, Math.round(diffMs / DAY_MS));
  return days === 1 ? 'in 1 day' : `in ${days} days`;
}
