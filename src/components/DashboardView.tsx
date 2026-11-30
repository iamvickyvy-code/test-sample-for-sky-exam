import React, { useMemo } from 'react';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  Brain,
  CheckCircle2,
  Clock,
  CloudUpload,
  FileUp,
  Play,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  rankQuestionsBySpacedRepetition,
  summarizeSRSQueue,
} from '../lib/spacedRepetition';
import type {
  ExamSession,
  LicenseCategory,
  Question,
  QuestionBank,
  SRSCard,
  WorkspaceTab,
} from '../types';

const LICENSE_CATEGORIES: LicenseCategory[] = ['B1.1', 'B1.2', 'B1.3', 'B1.4', 'B2', 'A1', 'A3'];

interface DashboardViewProps {
  isCloudMode: boolean;
  cloudLoading: boolean;
  isSeeding: boolean;
  targetCategory: LicenseCategory;
  banks: QuestionBank[];
  questions: Question[];
  sessions: ExamSession[];
  srsCards: Record<string, SRSCard>;
  onChangeTargetCategory: (cat: LicenseCategory) => void;
  onSeedStarterBanks: () => Promise<void>;
  onNavigate: (tab: WorkspaceTab) => void;
  onQuickStartBank: (bankId: string) => void;
  onStartSpacedReview: () => void;
  onResumeSession: (session: ExamSession) => void;
  onReviewSession: (session: ExamSession) => void;
  onDeleteSession: (sessionId: string) => void;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  isCloudMode,
  cloudLoading,
  isSeeding,
  targetCategory,
  banks,
  questions,
  sessions,
  srsCards,
  onChangeTargetCategory,
  onSeedStarterBanks,
  onNavigate,
  onQuickStartBank,
  onStartSpacedReview,
  onResumeSession,
  onReviewSession,
  onDeleteSession,
}) => {
  const inProgressSessions = sessions.filter((s) => s.status === 'in_progress');
  const completedSessions = sessions.filter((s) => s.status === 'completed');
  const bookmarkedCount = questions.filter((q) => q.bookmarked).length;
  const srsSummary = useMemo(
    () => summarizeSRSQueue(rankQuestionsBySpacedRepetition(questions, srsCards)),
    [questions, srsCards]
  );

  const avgScore =
    completedSessions.length > 0
      ? Number(
          (
            completedSessions.reduce((acc, s) => acc + s.scorePercent, 0) /
            completedSessions.length
          ).toFixed(1)
        )
      : null;

  const passedCount = completedSessions.filter((s) => s.passed).length;

  return (
    <div className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent-primary)]">
            CAR-66 MISSION CONTROL
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-3xl heading-cyber-accent">
            Candidate Dashboard
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            DGCA CAR-66 / EASA Part-66 exam readiness overview
            <span aria-hidden="true" className="mx-2">·</span>
            <span className="text-[var(--accent-secondary)] font-semibold">75% statutory pass standard</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
            <span className="hidden sm:inline">Target Licence</span>
            <select
              aria-label="Target CAR-66 Licence Category"
              value={targetCategory}
              onChange={(e) => onChangeTargetCategory(e.target.value as LicenseCategory)}
              className="min-h-[42px] rounded-lg theme-input px-3 py-2 text-xs font-semibold"
            >
              {LICENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  Category {cat}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => onNavigate('exam')}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-lg theme-btn-primary px-4 py-2 text-xs sm:text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-4 w-4" />
            <span>New Mock Exam</span>
          </button>
        </div>
      </div>

      {/* First-Time Cloud Account Starter Seed Callout */}
      {isCloudMode && !cloudLoading && banks.length === 0 && (
        <div className="flex flex-col gap-4 rounded-xl border border-[var(--border-strong)] bg-[var(--accent-primary-soft)] p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Your cloud workspace is ready
            </h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Load 5 curated DGCA CAR-66 / EASA Part-66 starter banks (35 questions across Modules 07A, 10, 11A, 12, and 15) into your cloud library, or import your own question banks from TXT, DOC, DOCX, or PDF files.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onSeedStarterBanks}
              disabled={isSeeding}
              className="inline-flex items-center gap-2 rounded-lg theme-btn-primary px-4 py-2.5 text-sm disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <CloudUpload className="h-4 w-4" />
              <span>{isSeeding ? 'Loading Banks...' : 'Load Starter CAR-66 Banks'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('import')}
              className="inline-flex items-center gap-2 rounded-lg theme-btn-outline px-4 py-2.5 text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              <FileUp className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>Import Bank</span>
            </button>
          </div>
        </div>
      )}

      {/* Auto-Saved In-Progress Exams */}
      {inProgressSessions.length > 0 && (
        <section aria-labelledby="resume-heading" className="rounded-xl theme-card p-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 id="resume-heading" className="text-base font-bold text-[var(--text-primary)]">
                Resume Auto-Saved Exams
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Your answers, flags, and remaining timer are preserved automatically.
              </p>
            </div>
          </div>

          <div className="mt-4 divide-y divide-[var(--border-muted)] border-t border-[var(--border-muted)]">
            {inProgressSessions.map((session) => {
              const answeredCount = Object.keys(session.answers).length;
              return (
                <div
                  key={session.id}
                  className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {session.title}
                    </p>
                    <p className="mt-1 text-xs text-[var(--text-muted)] font-mono tabular-nums">
                      <span className="text-[var(--accent-primary)]">{session.moduleCode}</span>
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span>
                        {answeredCount}/{session.questionIds.length} answered
                      </span>
                      {session.timed && (
                        <>
                          <span aria-hidden="true" className="mx-1.5">·</span>
                          <span className="text-[var(--accent-secondary)]">
                            {formatClock(session.remainingSeconds)} left
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onResumeSession(session)}
                      className="inline-flex items-center gap-1.5 rounded-lg theme-btn-primary px-3.5 py-2 text-xs cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Resume</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSession(session.id)}
                      aria-label={`Discard ${session.title}`}
                      className="rounded-lg border border-[var(--border-muted)] p-2 text-[var(--text-muted)] hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 2-Column Mobile / 4-Column Desktop Tabular KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-xl theme-card p-4 sm:p-5">
          <p className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Question Banks
          </p>
          <p className="mt-1.5 sm:mt-2 font-mono text-xl sm:text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {cloudLoading ? '—' : banks.length}
          </p>
          <p className="mt-1 text-[11px] sm:text-xs text-[var(--text-muted)] tabular-nums">
            {questions.length} indexed
          </p>
        </div>

        <div className="rounded-xl theme-card p-4 sm:p-5">
          <p className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Average Score
          </p>
          <p className="mt-1.5 sm:mt-2 font-mono text-xl sm:text-2xl font-bold text-[var(--accent-primary)] tabular-nums">
            {avgScore !== null ? `${avgScore}%` : '—'}
          </p>
          <p className="mt-1 text-[11px] sm:text-xs text-[var(--text-muted)]">
            {avgScore !== null
              ? avgScore >= 75
                ? 'Above 75% pass mark'
                : 'Target 75% pass mark'
              : 'Complete a mock test'}
          </p>
        </div>

        <div className="rounded-xl theme-card p-4 sm:p-5">
          <p className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Exams Passed
          </p>
          <p className="mt-1.5 sm:mt-2 font-mono text-xl sm:text-2xl font-bold text-[var(--status-success)] tabular-nums">
            {passedCount} / {completedSessions.length}
          </p>
          <p className="mt-1 text-[11px] sm:text-xs text-[var(--text-muted)]">
            {inProgressSessions.length} in progress
          </p>
        </div>

        <div className="rounded-xl theme-card p-4 sm:p-5">
          <p className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Spaced Review
          </p>
          <p className="mt-1.5 sm:mt-2 font-mono text-xl sm:text-2xl font-bold text-[var(--accent-secondary)] tabular-nums">
            {srsSummary.totalActionableCount}
          </p>
          <button
            type="button"
            onClick={onStartSpacedReview}
            className="mt-1 text-[11px] sm:text-xs font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer text-left"
          >
            {srsSummary.incorrectPriorityCount > 0
              ? `${srsSummary.incorrectPriorityCount} missed priority →`
              : 'Launch review →'}
          </button>
        </div>
      </div>

      {/* Main Split: Question Banks Quick Launch + Recent Attempts */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Banks Quick Launch */}
        <section className="lg:col-span-7 rounded-xl theme-card p-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">Your Question Banks</h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Launch an Instant Practice or Timed CBT exam directly from any module bank.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('banks')}
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap cursor-pointer"
            >
              Manage all →
            </button>
          </div>

          {cloudLoading ? (
            <div className="mt-4 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-lg bg-[var(--bg-surface-2)]" />
              ))}
            </div>
          ) : banks.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed border-[var(--border-subtle)] p-8 text-center">
              <BookOpen className="mx-auto h-7 w-7 text-[var(--text-muted)]" />
              <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">No question banks yet</p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Create a bank manually or import existing MCQ documents in TXT, DOC, DOCX, or PDF format.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('import')}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg theme-btn-primary px-4 py-2 text-xs cursor-pointer"
              >
                <FileUp className="h-3.5 w-3.5" />
                <span>Import Question Bank</span>
              </button>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-[var(--border-muted)] border-t border-[var(--border-muted)]">
              {banks.slice(0, 6).map((bank) => (
                <div
                  key={bank.id}
                  className="flex items-center justify-between gap-4 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {bank.title}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      <span className="font-mono text-[var(--accent-primary)]">{bank.moduleCode}</span>
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span>Cat {bank.category}</span>
                      {bank.scope === 'global' && (
                        <>
                          <span aria-hidden="true" className="mx-1.5">·</span>
                          <span className="text-[var(--accent-secondary)]">Common</span>
                        </>
                      )}
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span className="tabular-nums">{bank.questionCount} questions</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={bank.questionCount === 0}
                    onClick={() => onQuickStartBank(bank.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg theme-btn-outline px-3 py-1.5 text-xs font-semibold disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Start Exam</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Completed Exams + Quick Tools */}
        <section className="lg:col-span-5 flex flex-col gap-6">
          <div className="rounded-xl theme-card p-6">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-base font-bold text-[var(--text-primary)]">Recent Attempts</h2>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="text-xs font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap cursor-pointer"
              >
                Analytics →
              </button>
            </div>

            {completedSessions.length === 0 ? (
              <div className="mt-5 py-6 text-center">
                <Clock className="mx-auto h-6 w-6 text-[var(--text-muted)]" />
                <p className="mt-2 text-sm font-medium text-[var(--text-secondary)]">
                  No completed exams yet
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Your graded attempts and topic breakdowns will appear here.
                </p>
              </div>
            ) : (
              <div className="mt-4 divide-y divide-[var(--border-muted)] border-t border-[var(--border-muted)]">
                {completedSessions.slice(0, 5).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onReviewSession(s)}
                    className="w-full flex items-center justify-between gap-3 py-3 text-left hover:bg-[var(--bg-surface-hover)] -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {s.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                        <span className="font-mono text-[var(--accent-primary)]">{s.moduleCode}</span>
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        <span>
                          {s.correctCount}/{s.questionIds.length} correct
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-sm font-bold text-[var(--text-primary)] tabular-nums">
                        {s.scorePercent}%
                      </span>
                      {s.passed ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--status-success)]">
                          <CheckCircle2 className="h-4 w-4" />
                          <span>Pass</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--status-danger)]">
                          <XCircle className="h-4 w-4" />
                          <span>Fail</span>
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl theme-card p-6">
            <h2 className="text-base font-bold text-[var(--text-primary)]">Quick Actions</h2>
            <div className="mt-4 grid grid-cols-3 gap-3">
              <button
                type="button"
                onClick={onStartSpacedReview}
                className="flex flex-col items-start rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-3 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                <Brain className="h-5 w-5 text-[var(--accent-primary)]" />
                <span className="mt-2 text-xs font-semibold text-[var(--text-primary)]">Spaced Review</span>
                <span className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                  {srsSummary.totalActionableCount} due
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('import')}
                className="flex flex-col items-start rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-3 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                <FileUp className="h-5 w-5 text-[var(--accent-secondary)]" />
                <span className="mt-2 text-xs font-semibold text-[var(--text-primary)]">Import Bank</span>
                <span className="mt-0.5 text-[11px] text-[var(--text-muted)]">TXT, DOC, DOCX, PDF</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('bookmarks')}
                className="flex flex-col items-start rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-3 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                <Bookmark className="h-5 w-5 text-[var(--accent-primary)]" />
                <span className="mt-2 text-xs font-semibold text-[var(--text-primary)]">Bookmarks</span>
                <span className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                  {bookmarkedCount} saved
                </span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
