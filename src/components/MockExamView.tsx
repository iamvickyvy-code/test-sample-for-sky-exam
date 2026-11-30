import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookCheck,
  Brain,
  CheckCircle2,
  Clock,
  Flag,
  LayoutGrid,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Timer,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatNextReviewLabel,
  rankQuestionsBySpacedRepetition,
  summarizeSRSQueue,
} from '../lib/spacedRepetition';
import { triggerHapticFeedback } from '../lib/questionUtils';
import { ExplanationPanel } from './ExplanationPanel';
import { ThemeSwitcher } from './ThemeSwitcher';
import type {
  ExamFeedbackMode,
  ExamLaunchConfig,
  ExamMode,
  ExamSession,
  Question,
  QuestionBank,
  ResolvedExplanation,
  SRSCard,
  ThemeMode,
  VerificationTargetQuestion,
} from '../types';

const OPTION_LABELS = ['A', 'B', 'C', 'D'];
type QuestionOrdering = 'spaced' | 'shuffle' | 'sequential';
type ReviewFilter = 'all' | 'incorrect' | 'slow' | 'topic';

interface MockExamViewProps {
  banks: QuestionBank[];
  questions: Question[];
  sessions: ExamSession[];
  srsCards: Record<string, SRSCard>;
  activeSession: ExamSession | null;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  preselectedBankId: string | null;
  initialMode?: ExamMode | null;
  onStartExam: (config: ExamLaunchConfig, questionIds: string[]) => Promise<ExamSession>;
  onAutoSave: (
    sessionId: string,
    patch: {
      answers: Record<string, number>;
      questionTimes: Record<string, number>;
      prolongedQuestionIds: string[];
      flaggedIds: string[];
      currentIndex: number;
      remainingSeconds: number;
    }
  ) => Promise<void>;
  onSubmitExam: (
    session: ExamSession,
    finalState: {
      answers: Record<string, number>;
      questionTimes: Record<string, number>;
      prolongedQuestionIds: string[];
      flaggedIds: string[];
      currentIndex: number;
      remainingSeconds: number;
    },
    lookup: Map<string, Question>
  ) => Promise<ExamSession>;
  onResolveExplanation: (q: Question) => Promise<ResolvedExplanation>;
  onVerifySource: (target: VerificationTargetQuestion) => void;
  onSetActiveSession: (session: ExamSession | null) => void;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function shuffleList<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getOptionOrder(sessionId: string, questionId: string, count: number): number[] {
  const order = Array.from({ length: count }, (_, index) => index);
  let seed = Array.from(`${sessionId}:${questionId}`).reduce(
    (value, char) => Math.imul(value ^ char.charCodeAt(0), 16777619),
    2166136261
  );
  for (let index = order.length - 1; index > 0; index -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const swapIndex = seed % (index + 1);
    [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
  }
  return order;
}

export const MockExamView: React.FC<MockExamViewProps> = ({
  banks,
  questions,
  sessions,
  srsCards,
  activeSession,
  theme,
  onChangeTheme,
  preselectedBankId,
  initialMode,
  onStartExam,
  onAutoSave,
  onSubmitExam,
  onResolveExplanation,
  onVerifySource,
  onSetActiveSession,
}) => {
  const bankModuleById = useMemo(() => {
    const m = new Map<string, string>();
    banks.forEach((b) => m.set(b.id, b.moduleCode));
    return m;
  }, [banks]);

  const questionMap = useMemo(() => {
    const m = new Map<string, Question>();
    questions.forEach((q) => m.set(q.id, q));
    return m;
  }, [questions]);

  const incorrectOrSkippedIds = useMemo(() => {
    const missed = new Set<string>();
    sessions
      .filter((s) => s.status === 'completed')
      .forEach((s) => {
        s.questionIds.forEach((qId) => {
          const q = questionMap.get(qId);
          if (!q) return;
          const chosen = s.answers[qId];
          if (chosen === undefined || chosen !== q.correctIndex) {
            missed.add(qId);
          }
        });
      });
    return Array.from(missed);
  }, [sessions, questionMap]);

  const bookmarkedQuestions = useMemo(
    () => questions.filter((q) => q.bookmarked),
    [questions]
  );

  const allRankedSRS = useMemo(
    () => rankQuestionsBySpacedRepetition(questions, srsCards),
    [questions, srsCards]
  );
  const globalSRSSummary = useMemo(
    () => summarizeSRSQueue(allRankedSRS),
    [allRankedSRS]
  );

  // Configurator State
  const [mode, setMode] = useState<ExamMode>(initialMode || 'bank');
  const [feedbackMode, setFeedbackMode] = useState<ExamFeedbackMode>('instant');
  const [selectedBankId, setSelectedBankId] = useState<string>(
    preselectedBankId || banks[0]?.id || ''
  );
  const [spacedScopeBankId, setSpacedScopeBankId] = useState<string>('all');
  const [questionOrdering, setQuestionOrdering] = useState<QuestionOrdering>('shuffle');
  const [questionCount, setQuestionCount] = useState<number>(20);
  const [timed, setTimed] = useState<boolean>(false);
  const [durationMinutes, setDurationMinutes] = useState<number>(15);
  const [passingPercent, setPassingPercent] = useState<number>(75);
  const [negativeMarking, setNegativeMarking] = useState<number>(0);
  const [starting, setStarting] = useState<boolean>(false);

  useEffect(() => {
    if (initialMode) {
      setMode(initialMode);
    }
  }, [initialMode]);

  useEffect(() => {
    if (preselectedBankId && banks.some((b) => b.id === preselectedBankId)) {
      setSelectedBankId(preselectedBankId);
      if (!initialMode) setMode('bank');
    } else if (!selectedBankId && banks.length > 0) {
      setSelectedBankId(banks[0].id);
    }
  }, [preselectedBankId, initialMode, banks, selectedBankId]);

  // Keep timed flag aligned with feedback mode selection in configurator
  const handleSelectFeedbackMode = (nextMode: ExamFeedbackMode) => {
    setFeedbackMode(nextMode);
    setTimed(nextMode === 'timed_exam');
  };

  const availablePool = useMemo(() => {
    if (mode === 'spaced') {
      if (spacedScopeBankId === 'all') return questions;
      return questions.filter((q) => q.bankId === spacedScopeBankId);
    }
    if (mode === 'bookmarks') return bookmarkedQuestions;
    if (mode === 'incorrect') {
      return incorrectOrSkippedIds
        .map((id) => questionMap.get(id))
        .filter((q): q is Question => Boolean(q));
    }
    const targetId = selectedBankId || banks[0]?.id;
    if (!targetId) return [];
    return questions.filter((q) => q.bankId === targetId);
  }, [
    mode,
    spacedScopeBankId,
    bookmarkedQuestions,
    incorrectOrSkippedIds,
    questionMap,
    selectedBankId,
    banks,
    questions,
  ]);

  const rankedPool = useMemo(
    () => rankQuestionsBySpacedRepetition(availablePool, srsCards),
    [availablePool, srsCards]
  );

  const poolSRSSummary = useMemo(() => summarizeSRSQueue(rankedPool), [rankedPool]);

  useEffect(() => {
    if (availablePool.length > 0) {
      const clamped = Math.min(500, availablePool.length, Math.max(1, questionCount));
      if (clamped !== questionCount) setQuestionCount(clamped);
    }
  }, [availablePool.length, questionCount]);

  // Live Active Runner State
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [questionTimes, setQuestionTimes] = useState<Record<string, number>>({});
  const [prolongedQuestionIds, setProlongedQuestionIds] = useState<string[]>([]);
  const [questionSeconds, setQuestionSeconds] = useState(0);
  const [lockedIds, setLockedIds] = useState<Record<string, boolean>>({});
  const [animNonce, setAnimNonce] = useState<Record<string, number>>({});
  const [runnerFeedbackMode, setRunnerFeedbackMode] = useState<ExamFeedbackMode>('instant');
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [showSubmitConfirm, setShowSubmitConfirm] = useState<boolean>(false);
  const [paletteDrawerOpen, setPaletteDrawerOpen] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [reviewTopic, setReviewTopic] = useState('');

  const hydratedSessionIdRef = useRef<string | null>(null);
  const questionSecondsRef = useRef(0);
  const latestRunnerRef = useRef({
    answers,
    questionTimes,
    prolongedQuestionIds,
    flaggedIds,
    currentIndex,
    remainingSeconds,
  });
  latestRunnerRef.current = { answers, flaggedIds, currentIndex, remainingSeconds, questionTimes, prolongedQuestionIds };

  // Hydrate runner state whenever switching to a new activeSession
  useEffect(() => {
    if (!activeSession) {
      hydratedSessionIdRef.current = null;
      return;
    }
    if (hydratedSessionIdRef.current !== activeSession.id) {
      hydratedSessionIdRef.current = activeSession.id;
      const loadedAnswers = activeSession.answers || {};
      setAnswers(loadedAnswers);
      setQuestionTimes(activeSession.questionTimes || {});
      setProlongedQuestionIds(activeSession.prolongedQuestionIds || []);
      setQuestionSeconds(activeSession.questionTimes?.[activeSession.questionIds[activeSession.currentIndex]] || 0);
      setFlaggedIds(activeSession.flaggedIds || []);
      setCurrentIndex(
        Math.min(
          Math.max(0, activeSession.currentIndex || 0),
          Math.max(0, activeSession.questionIds.length - 1)
        )
      );
      setRemainingSeconds(activeSession.remainingSeconds || 0);
      setShowSubmitConfirm(false);
      setPaletteDrawerOpen(false);
      // Untimed sessions default to Instant Practice feedback; timed CBT defaults to Timed Exam grading
      const initialRunnerMode: ExamFeedbackMode = activeSession.timed ? 'timed_exam' : 'instant';
      setRunnerFeedbackMode(initialRunnerMode);

      const initialLocked: Record<string, boolean> = {};
      if (initialRunnerMode === 'instant') {
        Object.keys(loadedAnswers).forEach((id) => {
          initialLocked[id] = true;
        });
      }
      setLockedIds(initialLocked);
    }
  }, [activeSession]);

  useEffect(() => {
    if (!paletteDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPaletteDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteDrawerOpen]);

  const persistProgress = useCallback(
    async (
      nextAnswers: Record<string, number>,
      nextFlagged: string[],
      nextIdx: number,
      nextSec: number
    ) => {
      if (!activeSession || activeSession.status !== 'in_progress') return;
      setSaveState('saving');
      try {
        await onAutoSave(activeSession.id, {
          answers: nextAnswers,
          questionTimes: latestRunnerRef.current.questionTimes,
          prolongedQuestionIds: latestRunnerRef.current.prolongedQuestionIds,
          flaggedIds: nextFlagged,
          currentIndex: nextIdx,
          remainingSeconds: nextSec,
        });
      } finally {
        setSaveState('saved');
      }
    },
    [activeSession, onAutoSave]
  );

  const handleFinalSubmit = useCallback(async () => {
    if (!activeSession || activeSession.status !== 'in_progress' || submitting) return;
    setSubmitting(true);
    try {
      const completed = await onSubmitExam(
        activeSession,
        latestRunnerRef.current,
        questionMap
      );
      setShowSubmitConfirm(false);
      onSetActiveSession(completed);
    } finally {
      setSubmitting(false);
    }
  }, [activeSession, submitting, onSubmitExam, questionMap, onSetActiveSession]);

  useEffect(() => {
    if (!activeSession || activeSession.status !== 'in_progress' || !activeSession.timed) {
      return;
    }

    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          void handleFinalSubmit();
          return 0;
        }
        const next = prev - 1;
        if (next % 15 === 0) {
          void persistProgress(
            latestRunnerRef.current.answers,
            latestRunnerRef.current.flaggedIds,
            latestRunnerRef.current.currentIndex,
            next
          );
        }
        return next;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [activeSession, handleFinalSubmit, persistProgress]);

  useEffect(() => {
    if (!activeSession || activeSession.status !== 'in_progress') return;
    const questionId = activeSession.questionIds[currentIndex];
    if (!questionId || prolongedQuestionIds.includes(questionId)) return;
    questionSecondsRef.current = latestRunnerRef.current.questionTimes[questionId] || 0;

    const timer = window.setInterval(() => {
      const nextElapsed = questionSecondsRef.current + 1;
      questionSecondsRef.current = nextElapsed;
      setQuestionSeconds(nextElapsed);
      const nextTimes = { ...latestRunnerRef.current.questionTimes, [questionId]: nextElapsed };
      setQuestionTimes(nextTimes);
      latestRunnerRef.current.questionTimes = nextTimes;
      if (nextElapsed < 45) return;

      window.clearInterval(timer);
      const nextProlongedIds = prolongedQuestionIds.includes(questionId)
        ? prolongedQuestionIds
        : [...prolongedQuestionIds, questionId];
      setProlongedQuestionIds(nextProlongedIds);
      latestRunnerRef.current.prolongedQuestionIds = nextProlongedIds;
      const nextIndex = Math.min(currentIndex + 1, activeSession.questionIds.length - 1);
      setCurrentIndex(nextIndex);
      setQuestionSeconds(latestRunnerRef.current.questionTimes[activeSession.questionIds[nextIndex]] || 0);
      latestRunnerRef.current.currentIndex = nextIndex;
      void persistProgress(
        latestRunnerRef.current.answers,
        latestRunnerRef.current.flaggedIds,
        nextIndex,
        latestRunnerRef.current.remainingSeconds
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeSession, currentIndex, prolongedQuestionIds, persistProgress]);

  const handleLaunch = async () => {
    if (availablePool.length === 0) return;
    setStarting(true);
    try {
      let ordered: Question[];
      if (mode === 'spaced' || questionOrdering === 'spaced') {
        ordered = rankedPool.map((item) => item.question);
      } else if (questionOrdering === 'shuffle') {
        ordered = shuffleList(availablePool);
      } else {
        ordered = [...availablePool];
      }

      const count = Math.min(500, ordered.length, Math.max(1, questionCount));
      const pickedIds = ordered.slice(0, count).map((q) => q.id);

      const bankObj =
        mode === 'spaced'
          ? banks.find((b) => b.id === spacedScopeBankId)
          : banks.find((b) => b.id === selectedBankId) || banks[0];

      const title =
        mode === 'spaced'
          ? spacedScopeBankId === 'all'
            ? 'Spaced Repetition Review — All Modules'
            : `Spaced Review — ${bankObj?.moduleCode || 'CAR-66'}`
          : mode === 'bookmarks'
          ? 'Bookmarked Questions Review'
          : mode === 'incorrect'
          ? 'Incorrect & Skipped Retake'
          : `${bankObj?.title || 'CAR-66 Mock Exam'}`;

      const moduleCode =
        mode === 'bank'
          ? bankObj?.moduleCode || 'CAR-66'
          : mode === 'spaced'
          ? bankObj?.moduleCode || 'SRS'
          : 'REVIEW';

      const useTimed = feedbackMode === 'timed_exam' ? timed : false;

      const created = await onStartExam(
        {
          mode,
          bankId: mode === 'bank' ? bankObj?.id || 'review' : 'review',
          title,
          moduleCode,
          questionCount: count,
          timed: useTimed,
          durationMinutes: Math.max(1, durationMinutes),
          passingPercent,
          negativeMarking,
          shuffleQuestions: questionOrdering === 'shuffle' && mode !== 'spaced',
        },
        pickedIds
      );
      setRunnerFeedbackMode(feedbackMode);
      onSetActiveSession(created);
    } finally {
      setStarting(false);
    }
  };

  // =========================================================================
  // VIEW 1: COMPLETED EXAM RESULTS & 3-TIER EXPLANATION REVIEW
  // =========================================================================
  if (activeSession && activeSession.status === 'completed') {
    const sessionQuestions = activeSession.questionIds
      .map((id) => questionMap.get(id))
      .filter((q): q is Question => Boolean(q));

    const topicStats = new Map<string, { correct: number; total: number }>();
    const missedIds: string[] = [];
    const topics = Array.from(new Set(sessionQuestions.map((question) => question.topic))).sort();
    const filteredReviewQuestions = sessionQuestions.filter((question) => {
      const selected = activeSession.answers[question.id];
      if (reviewFilter === 'incorrect') return selected !== undefined && selected !== question.correctIndex;
      if (reviewFilter === 'slow') return (activeSession.questionTimes?.[question.id] || 0) >= 45;
      if (reviewFilter === 'topic') return question.topic === reviewTopic;
      return true;
    });

    sessionQuestions.forEach((q) => {
      const chosen = activeSession.answers[q.id];
      const isRight = chosen !== undefined && chosen === q.correctIndex;
      if (!isRight) missedIds.push(q.id);
      const curr = topicStats.get(q.topic) || { correct: 0, total: 0 };
      curr.total += 1;
      if (isRight) curr.correct += 1;
      topicStats.set(q.topic, curr);
    });

    const handleRetakeMissed = async () => {
      if (missedIds.length === 0) return;
      const created = await onStartExam(
        {
          mode: 'incorrect',
          bankId: 'review',
          title: `Retake Missed — ${activeSession.moduleCode}`,
          moduleCode: activeSession.moduleCode,
          questionCount: missedIds.length,
          timed: false,
          durationMinutes: Math.max(5, Math.ceil(missedIds.length * 1.25)),
          passingPercent: activeSession.passingPercent,
          negativeMarking: activeSession.negativeMarking,
          shuffleQuestions: true,
        },
        shuffleList(missedIds)
      );
      onSetActiveSession(created);
    };

    const handleStartNextSpacedReview = async () => {
      const ranked = rankQuestionsBySpacedRepetition(questions, srsCards);
      if (ranked.length === 0) return;
      const picked = ranked.slice(0, Math.min(15, ranked.length)).map((r) => r.question.id);
      const created = await onStartExam(
        {
          mode: 'spaced',
          bankId: 'review',
          title: 'Spaced Repetition Review — Priority Queue',
          moduleCode: 'SRS',
          questionCount: picked.length,
          timed: false,
          durationMinutes: Math.max(5, Math.ceil(picked.length * 1.25)),
          passingPercent: activeSession.passingPercent,
          negativeMarking: activeSession.negativeMarking,
          shuffleQuestions: false,
        },
        picked
      );
      onSetActiveSession(created);
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-mono text-xs text-[var(--accent-primary)]">
              {activeSession.moduleCode} · Completed Exam Report · Spaced Schedule Updated
            </p>
            <h1 className="mt-1 text-2xl font-extrabold text-[var(--text-primary)]">
              {activeSession.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {missedIds.length > 0 && (
              <button
                type="button"
                onClick={handleRetakeMissed}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg theme-btn-primary px-4 py-2 text-sm whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Retake {missedIds.length} Missed</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleStartNextSpacedReview}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg theme-btn-secondary px-4 py-2 text-sm whitespace-nowrap cursor-pointer"
            >
              <Brain className="h-4 w-4" />
              <span>Spaced Review</span>
            </button>
            <button
              type="button"
              onClick={() => onSetActiveSession(null)}
              className="min-h-[42px] rounded-lg theme-btn-outline px-4 py-2 text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              Configure Exam
            </button>
          </div>
        </div>

        {/* Verdict & Score Summary */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <div className="rounded-xl theme-card p-4 sm:p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Final Score</p>
            <p className="mt-2 font-mono text-3xl font-bold text-[var(--text-primary)] tabular-nums">
              {activeSession.scorePercent}%
            </p>
            <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold">
              {activeSession.passed ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
                  <span className="text-[var(--status-success)]">
                    Passed (≥ {activeSession.passingPercent}%)
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 text-[var(--status-danger)]" />
                  <span className="text-[var(--status-danger)]">
                    Below {activeSession.passingPercent}% Pass Mark
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="rounded-xl theme-card p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Correct Answers</p>
            <p className="mt-2 font-mono text-3xl font-bold text-[var(--status-success)] tabular-nums">
              {activeSession.correctCount}
            </p>
            <p className="mt-1.5 text-xs text-[var(--text-muted)] tabular-nums">
              out of {activeSession.questionIds.length} questions
            </p>
          </div>

          <div className="rounded-xl theme-card p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Incorrect</p>
            <p className="mt-2 font-mono text-3xl font-bold text-[var(--status-danger)] tabular-nums">
              {activeSession.incorrectCount}
            </p>
            <p className="mt-1.5 text-xs text-[var(--text-muted)] tabular-nums">
              {activeSession.negativeMarking > 0
                ? `−${activeSession.negativeMarking} penalty applied`
                : 'No negative marking'}
            </p>
          </div>

          <div className="rounded-xl theme-card p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Skipped</p>
            <p className="mt-2 font-mono text-3xl font-bold text-[var(--text-secondary)] tabular-nums">
              {activeSession.skippedCount}
            </p>
            <p className="mt-1.5 text-xs text-[var(--text-muted)]">
              {activeSession.flaggedIds.length} flagged during test
            </p>
          </div>
        </div>

        {/* Topic Breakdown */}
        {topicStats.size > 0 && (
          <section className="rounded-xl theme-card p-4 sm:p-6">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Topic Accuracy Breakdown
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from(topicStats.entries()).map(([topicName, st]) => {
                const pct = Math.round((st.correct / st.total) * 100);
                return (
                  <div key={topicName} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--text-secondary)] truncate pr-2">
                        {topicName}
                      </span>
                      <span className="font-mono text-[var(--text-muted)] tabular-nums shrink-0">
                        {st.correct}/{st.total} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-2)]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor:
                            pct >= activeSession.passingPercent
                              ? 'var(--status-success)'
                              : 'var(--accent-secondary)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Detailed Question Review with 3-Tier Explanations */}
        <section className="rounded-xl theme-card p-4 sm:p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">Question-by-Question Review</h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">Filter by incorrect answers, questions taking 45 seconds, or a topic.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                aria-label="Filter review questions"
                value={reviewFilter}
                onChange={(event) => setReviewFilter(event.target.value as ReviewFilter)}
                className="min-h-[40px] rounded-lg theme-input px-3 text-xs font-semibold"
              >
                <option value="all">All questions</option>
                <option value="incorrect">Incorrect answers</option>
                <option value="slow">45-second questions</option>
                <option value="topic">By topic</option>
              </select>
              {reviewFilter === 'topic' && (
                <select
                  aria-label="Choose a topic"
                  value={reviewTopic}
                  onChange={(event) => setReviewTopic(event.target.value)}
                  className="min-h-[40px] max-w-52 rounded-lg theme-input px-3 text-xs font-semibold"
                >
                  <option value="">Choose topic</option>
                  {topics.map((topic) => <option key={topic} value={topic}>{topic}</option>)}
                </select>
              )}
            </div>
          </div>
          <div className="mt-4 divide-y divide-[var(--border-muted)]">
            {filteredReviewQuestions.map((q) => {
              const idx = activeSession.questionIds.indexOf(q.id);
              const chosen = activeSession.answers[q.id];
              const isCorrect = chosen !== undefined && chosen === q.correctIndex;
              const isSkipped = chosen === undefined;
              const card = srsCards[q.id] ?? null;
              const nextReviewText = formatNextReviewLabel(card);
              const historicalAccuracy =
                card && card.attempts > 0
                  ? Math.round((card.correctCount / card.attempts) * 100)
                  : null;

              return (
                <article key={q.id} className="py-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-mono font-bold text-[var(--accent-primary)]">
                          Q{idx + 1}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{q.topic}</span>
                        <span aria-hidden="true">·</span>
                        {isCorrect ? (
                          <span className="font-semibold text-[var(--status-success)]">
                            Correct
                          </span>
                        ) : isSkipped ? (
                          <span className="font-semibold text-[var(--text-muted)]">Skipped</span>
                        ) : (
                          <span className="font-semibold text-[var(--status-danger)]">
                            Incorrect
                          </span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                          Time: {formatClock(activeSession.questionTimes?.[q.id] || 0)} · Next review: {nextReviewText}
                        </span>
                        {historicalAccuracy !== null && card && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-[var(--text-muted)]">
                              Accuracy {historicalAccuracy}% ({card.correctCount}/{card.attempts})
                            </span>
                          </>
                        )}
                      </p>
                      <p className="mt-1.5 text-sm font-semibold text-[var(--text-primary)] leading-relaxed">
                        {q.stem}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onVerifySource({
                            question: q,
                            moduleCode:
                              bankModuleById.get(q.bankId) || activeSession.moduleCode || 'CAR-66',
                            selectedIndex: chosen,
                            sourceView: 'review',
                          })
                        }
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--accent-primary-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <BookCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>Verify Source</span>
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {q.options.map((opt, oIdx) => {
                      const isRightOpt = oIdx === q.correctIndex;
                      const isUserChoice = chosen === oIdx;
                      let style =
                        'border-[var(--border-muted)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]';
                      if (isRightOpt) {
                        style = 'mcq-option-correct-static text-[var(--text-primary)] font-semibold';
                      } else if (isUserChoice && !isRightOpt) {
                        style =
                          'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--text-primary)] font-semibold';
                      }

                      return (
                        <div key={oIdx} className={`rounded-lg border px-3 py-2 text-xs ${style}`}>
                          <span className="font-mono font-bold mr-2">
                            {OPTION_LABELS[oIdx]}.
                          </span>
                          <span>{opt}</span>
                          {isRightOpt && (
                            <span className="ml-2 font-mono text-[11px] font-bold text-[var(--status-success)]">
                              [Correct]
                            </span>
                          )}
                          {isUserChoice && !isRightOpt && (
                            <span className="ml-2 font-mono text-[11px] font-bold text-[var(--status-danger)]">
                              [Your answer]
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <ExplanationPanel
                    question={q}
                    autoResolve={false}
                    onResolveExplanation={onResolveExplanation}
                  />
                </article>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: ACTIVE IN-PROGRESS CBT EXAM RUNNER (Instant Practice & Timed CBT)
  // =========================================================================
  if (activeSession && activeSession.status === 'in_progress') {
    const qId = activeSession.questionIds[currentIndex];
    const currentQ = qId ? questionMap.get(qId) : undefined;
    const total = activeSession.questionIds.length;
    const isFlagged = qId ? flaggedIds.includes(qId) : false;
    const answeredCount = Object.keys(answers).length;
    const isInstantMode = runnerFeedbackMode === 'instant';
    const isCurrentLocked = Boolean(isInstantMode && qId && lockedIds[qId]);
    const currentChoice = qId ? answers[qId] : undefined;
    const optionOrder = currentQ
      ? getOptionOrder(activeSession.id, currentQ.id, currentQ.options.length)
      : [];

    const handleSelectOption = (optIdx: number) => {
      if (!qId || !currentQ) return;
      // In Instant Practice Mode, prevent changing answer once locked until Next or Reset
      if (isInstantMode && lockedIds[qId]) return;

      const nextAnswers = { ...answers, [qId]: optIdx };
      setAnswers(nextAnswers);

      if (isInstantMode) {
        setLockedIds((prev) => ({ ...prev, [qId]: true }));
        setAnimNonce((prev) => ({ ...prev, [qId]: (prev[qId] || 0) + 1 }));
        const isCorrect = optIdx === currentQ.correctIndex;
        if (!isCorrect) {
          // Short haptic vibration pulse for incorrect answer where supported
          triggerHapticFeedback(45);
        }
      }

      void persistProgress(nextAnswers, flaggedIds, currentIndex, remainingSeconds);
    };

    const handleToggleFlag = () => {
      if (!qId) return;
      const nextFlagged = isFlagged
        ? flaggedIds.filter((id) => id !== qId)
        : [...flaggedIds, qId];
      setFlaggedIds(nextFlagged);
      void persistProgress(answers, nextFlagged, currentIndex, remainingSeconds);
    };

    const handleJump = (idx: number) => {
      const safe = Math.max(0, Math.min(total - 1, idx));
      setCurrentIndex(safe);
      setQuestionSeconds(questionTimes[activeSession.questionIds[safe]] || 0);
      setPaletteDrawerOpen(false);
      void persistProgress(answers, flaggedIds, safe, remainingSeconds);
    };

    const renderPaletteGrid = (gridColsClass: string, buttonHeightClass: string) => (
      <div className={`mt-4 grid ${gridColsClass} gap-2`}>
        {activeSession.questionIds.map((id, idx) => {
          const isCurrent = idx === currentIndex;
          const chosen = answers[id];
          const isAnswered = chosen !== undefined;
          const flagged = flaggedIds.includes(id);
          const qObj = questionMap.get(id);

          let cellStyle =
            'border-[var(--border-muted)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]';

          if (isInstantMode && lockedIds[id] && isAnswered && qObj) {
            cellStyle =
              chosen === qObj.correctIndex
                ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)] font-bold'
                : 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)] font-bold';
          } else if (flagged) {
            cellStyle =
              'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--accent-secondary)] font-bold';
          } else if (isAnswered) {
            cellStyle =
              'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-bold';
          }

          return (
            <button
              key={id}
              type="button"
              onClick={() => handleJump(idx)}
              className={`${buttonHeightClass} rounded-lg border font-mono text-xs tabular-nums transition-colors cursor-pointer ${cellStyle} ${
                isCurrent
                  ? 'ring-2 ring-[var(--accent-primary)] ring-offset-1 ring-offset-[var(--bg-surface)]'
                  : ''
              }`}
            >
              {idx + 1}
            </button>
          );
        })}
      </div>
    );

    return (
      <div className="space-y-4 sm:space-y-5">
        {/* CBT Header Strip */}
        <div className="flex flex-col gap-3 rounded-xl theme-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-3.5">
          <div className="min-w-0">
            <p className="text-sm font-bold text-[var(--text-primary)] truncate">
              {activeSession.title}
            </p>
            <p className="mt-0.5 text-xs text-[var(--text-muted)] font-mono tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>Q{currentIndex + 1}/{total}</span>
              <span aria-hidden="true">·</span>
              <span>{answeredCount} answered</span>
              <span aria-hidden="true">·</span>
              <span className={questionSeconds >= 40 ? 'font-bold text-[var(--status-danger)]' : ''}>
                Question {formatClock(Math.max(0, 45 - questionSeconds))}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Save className="h-3 w-3 text-[var(--accent-primary)]" />
                {saveState === 'saving' ? 'Saving...' : 'Saved'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <ThemeSwitcher theme={theme} onChange={onChangeTheme} variant="compact" />
            {activeSession.timed && (
              <div
                className={`flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-sm font-bold tabular-nums ${
                  remainingSeconds <= 120
                    ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--accent-secondary)]'
                }`}
              >
                <Clock className="h-4 w-4 shrink-0" />
                <span>{formatClock(remainingSeconds)}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => onSetActiveSession(null)}
              className="min-h-[38px] rounded-lg theme-btn-outline px-3.5 py-2 text-xs whitespace-nowrap cursor-pointer"
            >
              Exit & Save
            </button>
            <button
              type="button"
              onClick={() => setShowSubmitConfirm(true)}
              className="min-h-[38px] rounded-lg theme-btn-secondary px-3.5 py-2 text-xs whitespace-nowrap cursor-pointer"
            >
              Submit Exam
            </button>
          </div>
        </div>

        {/* Main 2-Zone Exam Desk (Split on iPad Landscape & Laptop >=1024px) */}
        <div className="grid gap-5 lg:grid-cols-12 lg:gap-6">
          {/* Left: Question Stage */}
          <div className="lg:col-span-8 min-w-0 rounded-xl theme-card p-4 sm:p-6 flex flex-col justify-between min-h-[380px] sm:min-h-[440px]">
            {!currentQ ? (
              <div className="py-12 text-center text-sm text-[var(--text-muted)]">
                This question is no longer in your bank. Navigate to another item or submit the exam.
              </div>
            ) : (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-muted)] pb-4">
                  {(() => {
                    const card = srsCards[currentQ.id];
                    const pastAcc =
                      card && card.attempts > 0
                        ? Math.round((card.correctCount / card.attempts) * 100)
                        : null;
                    return (
                      <p className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-mono font-bold text-[var(--accent-primary)]">
                          Q{currentIndex + 1}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{currentQ.topic}</span>
                        {currentQ.submodule && currentQ.submodule !== currentQ.topic && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{currentQ.submodule}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{currentQ.difficulty}</span>
                        {card && pastAcc !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-mono tabular-nums ${
                                card.lastResult === 'incorrect'
                                  ? 'font-bold text-[var(--status-danger)]'
                                  : pastAcc < 75
                                  ? 'font-bold text-[var(--accent-secondary)]'
                                  : 'text-[var(--text-secondary)]'
                              }`}
                            >
                              {card.lastResult === 'incorrect'
                                ? `Priority retry (${pastAcc}% accuracy)`
                                : `Past accuracy ${pastAcc}%`}
                            </span>
                          </>
                        )}
                      </p>
                    );
                  })()}

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleToggleFlag}
                      aria-label={isFlagged ? 'Unflag question' : 'Flag question for review'}
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        isFlagged
                          ? 'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--accent-secondary)]'
                          : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Flag className="h-3.5 w-3.5" />
                      <span>{isFlagged ? 'Flagged' : 'Flag'}</span>
                    </button>
                  </div>
                </div>

                <h2 className="mt-4 sm:mt-5 text-base sm:text-lg font-bold leading-relaxed text-[var(--text-primary)]">
                  {currentQ.stem}
                </h2>

                <div className="mt-6 space-y-3">
                  {optionOrder.map((originalIndex, idx) => {
                    const opt = currentQ.options[originalIndex];
                    const isSelected = currentChoice === originalIndex;
                    const isCorrectOpt = originalIndex === currentQ.correctIndex;
                    const showFeedback = isCurrentLocked && currentChoice !== undefined;
                    const userWasCorrect = currentChoice === currentQ.correctIndex;

                    let optionVisualClass =
                      'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]';
                    let badgeClass =
                      'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]';

                    if (showFeedback) {
                      if (isSelected && isCorrectOpt) {
                        // Selected CORRECT option: zoom-in + neon green + glow
                        optionVisualClass = 'mcq-option-correct text-[var(--text-primary)]';
                        badgeClass =
                          'bg-[var(--status-success)] text-[#050505] border-transparent';
                      } else if (isSelected && !isCorrectOpt) {
                        // Selected INCORRECT option: horizontal shake + red border/bg
                        optionVisualClass = 'mcq-option-wrong text-[var(--text-primary)]';
                        badgeClass =
                          'bg-[var(--status-danger)] text-white border-transparent';
                      } else if (!userWasCorrect && isCorrectOpt) {
                        // Reveal true correct option in green immediately while keeping wrong choice red
                        optionVisualClass =
                          'mcq-option-correct-static text-[var(--text-primary)]';
                        badgeClass =
                          'bg-[var(--status-success)] text-[#050505] border-transparent';
                      } else {
                        // Remaining options unchanged
                        optionVisualClass =
                          'border-[var(--border-muted)] bg-[var(--bg-surface-2)] text-[var(--text-muted)]';
                      }
                    } else if (isSelected) {
                      optionVisualClass =
                        'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--text-primary)] shadow-[var(--glow-accent)]';
                      badgeClass =
                        'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] border-transparent';
                    }

                    return (
                      <button
                        key={`${currentQ.id}_${idx}_${animNonce[currentQ.id] || 0}`}
                        type="button"
                        disabled={isCurrentLocked}
                        onClick={() => handleSelectOption(originalIndex)}
                        className={`w-full flex items-start gap-3.5 rounded-xl border p-4 text-left transition-all min-h-[54px] ${
                          isCurrentLocked ? 'cursor-default' : 'cursor-pointer'
                        } ${optionVisualClass}`}
                      >
                        <span
                          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono text-xs font-bold ${badgeClass}`}
                        >
                          {OPTION_LABELS[idx]}
                        </span>
                        <span className="flex-1 text-sm leading-relaxed">{opt}</span>
                        {showFeedback && isSelected && isCorrectOpt && (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--status-success)] mt-0.5" />
                        )}
                        {showFeedback && isSelected && !isCorrectOpt && (
                          <XCircle className="h-5 w-5 shrink-0 text-[var(--status-danger)] mt-0.5" />
                        )}
                        {showFeedback && !isSelected && !userWasCorrect && isCorrectOpt && (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--status-success)] mt-0.5" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* 3-Tier Intelligent Explanation Panel in Instant Practice Mode */}
                {isCurrentLocked && currentChoice !== undefined && (
                  <ExplanationPanel
                    question={currentQ}
                    autoResolve={true}
                    onResolveExplanation={onResolveExplanation}
                  />
                )}
              </div>
            )}

            {/* Desktop & iPad Landscape Navigation Footer (>=1024px) */}
            <div className="fixed bottom-4 left-1/2 z-30 hidden w-fit -translate-x-1/2 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-header)] p-2 shadow-lg backdrop-blur-md lg:flex">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={() => handleJump(currentIndex - 1)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg theme-btn-outline px-4 py-2 text-sm font-semibold disabled:opacity-40 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Previous</span>
                </button>
                {currentIndex < total - 1 ? (
                  <button
                    type="button"
                    onClick={() => handleJump(currentIndex + 1)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg theme-btn-primary px-4 py-2 text-sm cursor-pointer"
                  >
                    <span>{currentChoice === undefined ? 'Skip' : 'Next'}</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowSubmitConfirm(true)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg theme-btn-secondary px-4 py-2 text-sm cursor-pointer"
                  >
                    <span>Review & Submit</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Question Palette Split Side Panel (iPad 11" Landscape & Laptop >=1024px) */}
          <aside className="hidden lg:flex lg:col-span-4 lg:sticky lg:top-20 lg:self-start rounded-xl theme-card p-5 flex-col justify-between">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Question Palette</h3>
              <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                {answeredCount} answered · {total - answeredCount} remaining · {flaggedIds.length} flagged
              </p>

              {renderPaletteGrid('grid-cols-5', 'h-10')}

              <div className="mt-5 space-y-2 border-t border-[var(--border-muted)] pt-4 text-xs text-[var(--text-muted)]">
                <div className="flex items-center justify-between">
                  <span>Current item</span>
                  <span className="font-mono text-[11px] font-bold text-[var(--accent-primary)]">
                    Active ring
                  </span>
                </div>
                {isInstantMode ? (
                  <>
                    <div className="flex items-center justify-between">
                      <span>Correct</span>
                      <span className="font-mono text-[11px] font-bold text-[var(--status-success)]">
                        Green fill
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Incorrect</span>
                      <span className="font-mono text-[11px] font-bold text-[var(--status-danger)]">
                        Red fill
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-between">
                    <span>Answered</span>
                    <span className="font-mono text-[11px] font-bold text-[var(--accent-primary)]">
                      Cyan highlight
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span>Flagged for review</span>
                  <span className="font-mono text-[11px] font-bold text-[var(--accent-secondary)]">
                    Yellow highlight
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onSetActiveSession(null)}
              className="mt-6 w-full min-h-[42px] rounded-lg theme-btn-outline py-2 text-xs font-semibold cursor-pointer"
            >
              Exit & Save for Later
            </button>
          </aside>
        </div>

        {/* Thumb-Zone Mobile & iPad Portrait Action Bar (<1024px) */}
        <div className="fixed bottom-3 left-2 right-2 z-30 flex items-center justify-between gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-header)] p-2 shadow-lg backdrop-blur-md lg:hidden">
          <button
            type="button"
            disabled={currentIndex === 0}
            onClick={() => handleJump(currentIndex - 1)}
            aria-label="Previous question"
            className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg theme-btn-outline px-3 text-xs font-semibold disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Prev</span>
          </button>

          <button
            type="button"
            onClick={() => setPaletteDrawerOpen(true)}
            aria-label="Open question palette drawer"
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 text-xs font-bold text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
          >
            <LayoutGrid className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
            <span className="font-mono tabular-nums">
              Q{currentIndex + 1}/{total}
            </span>
            <span className="font-mono text-[11px] font-normal text-[var(--text-muted)] tabular-nums">
              ({answeredCount} done)
            </span>
          </button>

          {currentIndex < total - 1 ? (
            <button
              type="button"
              onClick={() => handleJump(currentIndex + 1)}
              aria-label="Next question"
              className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg theme-btn-primary px-3.5 text-xs whitespace-nowrap cursor-pointer"
            >
              <span>{currentChoice === undefined ? 'Skip' : 'Next'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowSubmitConfirm(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg theme-btn-secondary px-3.5 text-xs whitespace-nowrap cursor-pointer"
            >
              <span>Submit</span>
            </button>
          )}
        </div>

        {/* Slide-Up Bottom Sheet Question Palette Drawer (<1024px) */}
        {paletteDrawerOpen && (
          <div
            className="lg:hidden fixed inset-0 z-50 flex items-end bg-black/75 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-label="Question Palette"
            onClick={(e) => {
              if (e.target === e.currentTarget) setPaletteDrawerOpen(false);
            }}
          >
            <div className="sheet-slide-up w-full max-h-[85dvh] flex flex-col rounded-t-2xl border-t border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl pb-safe">
              <div className="mx-auto mt-2.5 h-1.5 w-11 rounded-full bg-[var(--border-strong)]" />
              <div className="flex items-center justify-between border-b border-[var(--border-muted)] px-5 py-3.5">
                <div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    Question Palette
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                    {answeredCount} answered · {total - answeredCount} left · {flaggedIds.length} flagged
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPaletteDrawerOpen(false)}
                  aria-label="Close question palette"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 pb-4">
                {renderPaletteGrid('grid-cols-5 sm:grid-cols-8', 'h-11')}

                <div className="mt-5 grid grid-cols-2 gap-2 border-t border-[var(--border-muted)] pt-4 text-xs text-[var(--text-muted)]">
                  <div className="flex items-center justify-between rounded-lg bg-[var(--bg-surface-2)] px-3 py-2">
                    <span>Current</span>
                    <span className="font-mono text-[11px] font-bold text-[var(--accent-primary)]">
                      Ring
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-[var(--bg-surface-2)] px-3 py-2">
                    <span>Flagged</span>
                    <span className="font-mono text-[11px] font-bold text-[var(--accent-secondary)]">
                      Yellow
                    </span>
                  </div>
                  {isInstantMode ? (
                    <>
                      <div className="flex items-center justify-between rounded-lg bg-[var(--bg-surface-2)] px-3 py-2">
                        <span>Correct</span>
                        <span className="font-mono text-[11px] font-bold text-[var(--status-success)]">
                          Green
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-[var(--bg-surface-2)] px-3 py-2">
                        <span>Incorrect</span>
                        <span className="font-mono text-[11px] font-bold text-[var(--status-danger)]">
                          Red
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="col-span-2 flex items-center justify-between rounded-lg bg-[var(--bg-surface-2)] px-3 py-2">
                      <span>Answered</span>
                      <span className="font-mono text-[11px] font-bold text-[var(--accent-primary)]">
                        Cyan highlight
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 border-t border-[var(--border-muted)] px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setPaletteDrawerOpen(false);
                    onSetActiveSession(null);
                  }}
                  className="min-h-[44px] rounded-lg theme-btn-outline px-3 py-2 text-xs font-semibold cursor-pointer"
                >
                  Exit & Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaletteDrawerOpen(false);
                    setShowSubmitConfirm(true);
                  }}
                  className="min-h-[44px] rounded-lg theme-btn-secondary px-3 py-2 text-xs cursor-pointer"
                >
                  Submit Exam
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Submit Confirmation Modal (Bottom Sheet on iPhone, Centered on iPad/Laptop) */}
        {showSubmitConfirm && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4">
            <div className="sheet-slide-up w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-xl theme-card p-5 sm:p-6 pb-safe sm:pb-6 shadow-2xl">
              <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />
              <h3 className="text-lg font-bold text-[var(--text-primary)]">Submit Mock Exam?</h3>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                You have answered{' '}
                <strong className="font-mono text-[var(--accent-primary)]">{answeredCount}</strong>{' '}
                of <strong className="font-mono text-[var(--text-primary)]">{total}</strong>{' '}
                questions
                {total - answeredCount > 0 ? ` (${total - answeredCount} unanswered)` : ''}.
                {flaggedIds.length > 0
                  ? ` ${flaggedIds.length} questions are flagged for review.`
                  : ''}
              </p>
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                Once submitted, your score is graded, missed questions are available for practice again, and topic results are saved in Analytics.
              </p>

              <div className="mt-6 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowSubmitConfirm(false)}
                  className="min-h-[44px] rounded-lg theme-btn-outline px-4 py-2 text-sm font-semibold cursor-pointer"
                >
                  Continue Exam
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleFinalSubmit}
                  className="min-h-[44px] rounded-lg theme-btn-primary px-4 py-2 text-sm disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Grading...' : 'Submit & Grade'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: MOCK EXAM CONFIGURATOR
  // =========================================================================
  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-[var(--accent-primary)]">
          DGCA CAR-66 / EASA Part-66 CBT Engine
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-3xl heading-cyber-accent">
          Mock Exam Simulator
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Run Instant Practice with live animations, haptic cues, and 3-tier explanations — or launch a realistic Timed CBT Examination.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12 lg:gap-6">
        <div className="lg:col-span-8 min-w-0 rounded-xl theme-card p-4 sm:p-6 space-y-6">
          {/* Interactive Feedback Mode Toggle */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              1. Practice & Feedback Style
            </label>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleSelectFeedbackMode('instant')}
                className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
                  feedbackMode === 'instant'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] shadow-[var(--glow-accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                  <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span>Instant Practice Mode</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                  Immediate green/red answer animations, vibration haptic alert on mistakes, answer lock, and automatic 3-tier aviation explanations.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSelectFeedbackMode('timed_exam')}
                className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
                  feedbackMode === 'timed_exam'
                    ? 'border-[var(--accent-secondary)] bg-[var(--accent-secondary-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                  <Timer className="h-4 w-4 text-[var(--accent-secondary)]" />
                  <span>Timed CBT Exam Mode</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                  Authentic DGCA/EASA exam conditions with countdown clock, no hints during attempt, and full review report on submission.
                </p>
              </button>
            </div>
          </div>

          {/* Question Source Selector */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              2. Question Source
            </label>
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-1">
              {[
                {
                  id: 'spaced' as ExamMode,
                  label:
                    globalSRSSummary.totalActionableCount > 0
                      ? `Spaced Review (${globalSRSSummary.totalActionableCount})`
                      : 'Spaced Review',
                },
                { id: 'bank' as ExamMode, label: 'Question Bank' },
                { id: 'bookmarks' as ExamMode, label: `Bookmarks (${bookmarkedQuestions.length})` },
                { id: 'incorrect' as ExamMode, label: `Missed (${incorrectOrSkippedIds.length})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id)}
                  className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    mode === tab.id
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Bank Selector */}
          {mode === 'bank' && (
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Target Question Bank
              </label>
              <select
                value={selectedBankId || banks[0]?.id || ''}
                onChange={(e) => setSelectedBankId(e.target.value)}
                className="mt-1.5 w-full rounded-lg theme-input px-3 py-2.5 text-sm"
              >
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.moduleCode} — {b.title} ({b.questionCount} questions)
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'spaced' && (
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Spaced Review Module Scope
              </label>
              <select
                value={spacedScopeBankId}
                onChange={(e) => setSpacedScopeBankId(e.target.value)}
                className="mt-1.5 w-full rounded-lg theme-input px-3 py-2.5 text-sm"
              >
                <option value="all">All Modules Combined ({questions.length} questions)</option>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.moduleCode} — {b.title} ({b.questionCount} questions)
                  </option>
                ))}
              </select>
              <p className="mt-2 font-mono text-xs text-[var(--text-muted)] tabular-nums">
                {poolSRSSummary.incorrectPriorityCount} missed priority ·{' '}
                {poolSRSSummary.dueNowCount} due · {poolSRSSummary.unseenCount} unseen
              </p>
            </div>
          )}

          {/* Exam Parameters */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Question Count (max {Math.min(500, availablePool.length)})
              </label>
              <input
                type="number"
                min={1}
                max={Math.min(500, Math.max(1, availablePool.length))}
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value) || 1)}
                className="mt-1.5 w-full rounded-lg theme-input px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Pass Benchmark (%)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={passingPercent}
                onChange={(e) => setPassingPercent(Number(e.target.value) || 75)}
                className="mt-1.5 w-full rounded-lg theme-input px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Negative Marking
              </label>
              <select
                value={negativeMarking}
                onChange={(e) => setNegativeMarking(Number(e.target.value))}
                className="mt-1.5 w-full rounded-lg theme-input px-3 py-2 font-mono text-sm"
              >
                <option value={0}>0 (CAR-66 Standard)</option>
                <option value={0.25}>−0.25 per wrong</option>
                <option value={0.33}>−0.33 per wrong</option>
                <option value={0.5}>−0.50 per wrong</option>
              </select>
            </div>
          </div>

          {/* Ordering & Timer */}
          <div className="grid gap-4 sm:grid-cols-2 border-t border-[var(--border-muted)] pt-4">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Question Ordering
              </label>
              <select
                value={mode === 'spaced' ? 'spaced' : questionOrdering}
                disabled={mode === 'spaced'}
                onChange={(e) => setQuestionOrdering(e.target.value as QuestionOrdering)}
                className="mt-1.5 w-full rounded-lg theme-input px-3 py-2 text-xs font-semibold disabled:opacity-60"
              >
                <option value="spaced">Spaced Repetition Priority (Missed First)</option>
                <option value="shuffle">Random Shuffle</option>
                <option value="sequential">Sequential Order</option>
              </select>
            </div>

            {feedbackMode === 'timed_exam' && (
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                  Timer Duration (Minutes)
                </label>
                <div className="mt-1.5 flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={timed}
                    onChange={(e) => setTimed(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent-primary)]"
                  />
                  <input
                    type="number"
                    min={1}
                    max={480}
                    disabled={!timed}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value) || 15)}
                    className="w-full rounded-lg theme-input px-3 py-2 font-mono text-sm disabled:opacity-40"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Launch Summary */}
        <aside className="lg:col-span-4 rounded-xl theme-card p-4 sm:p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">Session Preflight</h2>
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between border-b border-[var(--border-muted)] pb-2">
                <dt className="text-[var(--text-muted)]">Mode</dt>
                <dd className="font-mono font-bold text-[var(--accent-primary)]">
                  {feedbackMode === 'instant' ? 'Instant Practice' : 'Timed CBT'}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-[var(--border-muted)] pb-2">
                <dt className="text-[var(--text-muted)]">Available Pool</dt>
                <dd className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
                  {availablePool.length} questions
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-[var(--border-muted)] pb-2">
                <dt className="text-[var(--text-muted)]">Selected Length</dt>
                <dd className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
                  {Math.min(availablePool.length, questionCount)} questions
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-[var(--border-muted)] pb-2">
                <dt className="text-[var(--text-muted)]">Pass Threshold</dt>
                <dd className="font-mono font-bold text-[var(--status-success)] tabular-nums">
                  {passingPercent}%
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-[var(--text-muted)]">3-Tier Explanations</dt>
                <dd className="font-mono font-bold text-[var(--accent-secondary)]">
                  Source → Web → AI
                </dd>
              </div>
            </dl>
          </div>

          <button
            type="button"
            disabled={availablePool.length === 0 || starting}
            onClick={handleLaunch}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-lg theme-btn-primary px-5 py-3 text-sm disabled:opacity-45 cursor-pointer"
          >
            <Play className="h-4 w-4" />
            <span>
              {starting
                ? 'Launching Session...'
                : feedbackMode === 'instant'
                ? 'Start Instant Practice'
                : 'Launch Timed CBT Exam'}
            </span>
          </button>
        </aside>
      </div>
    </div>
  );
};
