import React, { useMemo, useState } from 'react';
import { BookCheck, Bookmark, Eye, EyeOff, Play, Search } from 'lucide-react';
import { ExplanationPanel } from './ExplanationPanel';
import type {
  ExamSession,
  Question,
  QuestionBank,
  ResolvedExplanation,
  VerificationTargetQuestion,
} from '../types';

const OPTION_LABELS = ['A', 'B', 'C', 'D'];

interface BookmarksViewProps {
  banks: QuestionBank[];
  questions: Question[];
  sessions: ExamSession[];
  onToggleBookmark: (q: Question) => Promise<void>;
  onResolveExplanation: (q: Question) => Promise<ResolvedExplanation>;
  onLaunchReviewDrill: (mode: 'bookmarks' | 'incorrect', questionIds: string[]) => Promise<void>;
  onVerifySource: (target: VerificationTargetQuestion) => void;
}

export const BookmarksView: React.FC<BookmarksViewProps> = ({
  banks,
  questions,
  sessions,
  onToggleBookmark,
  onResolveExplanation,
  onLaunchReviewDrill,
  onVerifySource,
}) => {
  const [tab, setTab] = useState<'bookmarks' | 'missed'>('bookmarks');
  const [search, setSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [launching, setLaunching] = useState(false);

  const bankById = useMemo(() => {
    const m = new Map<string, QuestionBank>();
    banks.forEach((b) => m.set(b.id, b));
    return m;
  }, [banks]);

  const questionById = useMemo(() => {
    const m = new Map<string, Question>();
    questions.forEach((q) => m.set(q.id, q));
    return m;
  }, [questions]);

  const bookmarkedList = useMemo(
    () => questions.filter((q) => q.bookmarked),
    [questions]
  );

  const missedList = useMemo(() => {
    const set = new Set<string>();
    sessions
      .filter((s) => s.status === 'completed')
      .forEach((s) => {
        s.questionIds.forEach((qId) => {
          const q = questionById.get(qId);
          if (!q) return;
          const ans = s.answers[qId];
          if (ans === undefined || ans !== q.correctIndex) {
            set.add(qId);
          }
        });
      });
    return Array.from(set)
      .map((id) => questionById.get(id))
      .filter((q): q is Question => Boolean(q));
  }, [sessions, questionById]);

  const activeList = tab === 'bookmarks' ? bookmarkedList : missedList;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return activeList;
    return activeList.filter(
      (q) =>
        q.stem.toLowerCase().includes(term) ||
        q.topic.toLowerCase().includes(term) ||
        (q.submodule && q.submodule.toLowerCase().includes(term))
    );
  }, [activeList, search]);

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleStartDrill = async () => {
    if (filtered.length === 0) return;
    setLaunching(true);
    try {
      await onLaunchReviewDrill(
        tab === 'bookmarks' ? 'bookmarks' : 'incorrect',
        filtered.map((q) => q.id)
      );
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent-primary)]">
            TARGETED REVISION DECK
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Bookmarks & Review
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)] tabular-nums">
            {bookmarkedList.length} bookmarked
            <span aria-hidden="true" className="mx-2">·</span>
            {missedList.length} incorrect or skipped from past exams
          </p>
        </div>

        <button
          type="button"
          disabled={filtered.length === 0 || launching}
          onClick={handleStartDrill}
          className="inline-flex items-center gap-2 rounded-lg theme-btn-primary px-4 py-2 text-sm disabled:opacity-40 whitespace-nowrap cursor-pointer"
        >
          <Play className="h-4 w-4" />
          <span>
            {launching
              ? 'Starting Drill...'
              : `Retake ${filtered.length} ${tab === 'bookmarks' ? 'Bookmarked' : 'Missed'}`}
          </span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-1 self-start">
          <button
            type="button"
            onClick={() => setTab('bookmarks')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'bookmarks'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] font-bold'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Bookmarked ({bookmarkedList.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('missed')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'missed'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] font-bold'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Incorrect & Skipped ({missedList.length})
          </button>
        </div>

        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by keyword or topic..."
            className="w-full rounded-lg theme-input pl-9 pr-3 py-2 text-sm"
          />
        </div>
      </div>

      {/* Review List */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-12 text-center">
          <Bookmark className="mx-auto h-7 w-7 text-[var(--text-muted)]" />
          <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
            {tab === 'bookmarks'
              ? 'No bookmarked questions yet'
              : 'No incorrect or skipped questions recorded'}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {tab === 'bookmarks'
              ? 'Bookmark tricky items during mock exams or inside Question Banks to build your revision deck.'
              : 'Complete a mock exam and any missed or skipped questions will automatically collect here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((q) => {
            const bank = bankById.get(q.bankId);
            const revealed = Boolean(revealedIds[q.id]);

            return (
              <article
                key={q.id}
                className="rounded-xl theme-card p-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[var(--text-muted)]">
                      <span className="font-mono font-bold text-[var(--accent-primary)]">
                        {bank?.moduleCode || 'CAR-66'}
                      </span>
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span>{q.topic}</span>
                      {q.submodule && (
                        <>
                          <span aria-hidden="true" className="mx-1.5">·</span>
                          <span className="font-mono">{q.submodule}</span>
                        </>
                      )}
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span className="capitalize">{q.difficulty}</span>
                    </p>
                    <p className="mt-1.5 text-sm font-semibold leading-relaxed text-[var(--text-primary)]">
                      {q.stem}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onVerifySource({
                          question: q,
                          moduleCode: bank?.moduleCode || 'CAR-66',
                          sourceView: 'bookmarks',
                        })
                      }
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--accent-primary-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <BookCheck className="h-3.5 w-3.5 shrink-0" />
                      <span>Verify Source</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleReveal(q.id)}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg theme-btn-outline px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      {revealed ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          <span>Hide Answer</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                          <span>Reveal Answer</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleBookmark(q)}
                      aria-label={q.bookmarked ? 'Remove bookmark' : 'Bookmark question'}
                      className={`rounded-lg p-2 transition-colors cursor-pointer ${
                        q.bookmarked
                          ? 'bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Bookmark
                        className="h-4 w-4"
                        fill={q.bookmarked ? 'currentColor' : 'none'}
                      />
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {q.options.map((opt, idx) => {
                    const isCorrect = idx === q.correctIndex;
                    return (
                      <div
                        key={idx}
                        className={`rounded-lg border px-3 py-2 text-xs ${
                          revealed && isCorrect
                            ? 'mcq-option-correct-static text-[var(--text-primary)] font-semibold'
                            : 'border-[var(--border-muted)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <span className="font-mono font-bold mr-2 text-[var(--accent-primary)]">
                          {OPTION_LABELS[idx]}.
                        </span>
                        <span>{opt}</span>
                        {revealed && isCorrect && (
                          <span className="ml-2 font-mono text-[11px] font-bold text-[var(--status-success)]">
                            [Correct]
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {revealed && (
                  <ExplanationPanel
                    question={q}
                    autoResolve={!q.explanation}
                    onResolveExplanation={onResolveExplanation}
                  />
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
