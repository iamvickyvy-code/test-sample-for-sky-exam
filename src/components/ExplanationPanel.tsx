import React, { useEffect, useState } from 'react';
import {
  BookOpenCheck,
  ExternalLink,
  Globe,
  Loader2,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { isSafeHttpUrl } from '../lib/questionUtils';
import type { Question, ResolvedExplanation } from '../types';

const OPTION_LABELS = ['A', 'B', 'C', 'D'];

interface ExplanationPanelProps {
  question: Question;
  autoResolve?: boolean;
  onResolveExplanation: (question: Question) => Promise<ResolvedExplanation>;
}

export const ExplanationPanel: React.FC<ExplanationPanelProps> = ({
  question,
  autoResolve = false,
  onResolveExplanation,
}) => {
  const [resolved, setResolved] = useState<ResolvedExplanation | null>(() => {
    if (question.explanation && question.explanation.trim().length > 0) {
      return {
        explanation: question.explanation,
        explanationSource:
          question.explanationSource && question.explanationSource !== 'none'
            ? question.explanationSource
            : 'source',
        sourceReference: question.sourceReference || '',
        sourceUrl: isSafeHttpUrl(question.sourceUrl) ? question.sourceUrl! : '',
        keyPoints: question.keyPoints || [],
        cached: true,
      };
    }
    return null;
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync when question changes
  useEffect(() => {
    if (question.explanation && question.explanation.trim().length > 0) {
      setResolved({
        explanation: question.explanation,
        explanationSource:
          question.explanationSource && question.explanationSource !== 'none'
            ? question.explanationSource
            : 'source',
        sourceReference: question.sourceReference || '',
        sourceUrl: isSafeHttpUrl(question.sourceUrl) ? question.sourceUrl! : '',
        keyPoints: question.keyPoints || [],
        cached: true,
      });
      setError(null);
      setLoading(false);
    } else {
      setResolved(null);
      setError(null);
      setLoading(false);
    }
  }, [
    question.id,
    question.explanation,
    question.explanationSource,
    question.sourceReference,
    question.sourceUrl,
    question.keyPoints,
  ]);

  const handleFetch = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const result = await onResolveExplanation(question);
      setResolved(result);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch technical explanation right now.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (autoResolve && !resolved && !loading && !error) {
      void handleFetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoResolve, question.id]);

  const correctLabel = OPTION_LABELS[question.correctIndex] || 'A';
  const correctText = question.options[question.correctIndex] || '';

  const sourceMeta = (() => {
    const src = resolved?.explanationSource || 'none';
    if (src === 'source') {
      return {
        label: 'Source Explanation',
        icon: BookOpenCheck,
        toneClass: 'text-[var(--status-success)] border-[var(--status-success-border)] bg-[var(--status-success-bg)]',
        note: 'Preserved verbatim from uploaded study material.',
      };
    }
    if (src === 'web') {
      return {
        label: 'Web-Based Explanation',
        icon: Globe,
        toneClass: 'text-[var(--accent-primary)] border-[var(--border-strong)] bg-[var(--accent-primary-soft)]',
        note: 'Grounded in authoritative aviation documentation.',
      };
    }
    return {
      label: 'AI-Generated Explanation',
      icon: Sparkles,
      toneClass: 'text-[var(--accent-secondary)] border-[var(--status-warn-border)] bg-[var(--status-warn-bg)]',
      note: 'AI-synthesized technical rationale (verify against current AMM/CAR-66).',
    };
  })();

  return (
    <div className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4 space-y-3">
      {/* Correct Answer Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-muted)] pb-2.5">
        <div className="text-xs font-semibold text-[var(--text-secondary)]">
          <span className="uppercase tracking-wider text-[10px] font-mono text-[var(--text-muted)] mr-2">
            Correct Answer
          </span>
          <span className="font-mono font-bold text-[var(--status-success)]">
            {correctLabel}. {correctText}
          </span>
        </div>

        {resolved && (
          <span
            className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${sourceMeta.toneClass}`}
          >
            <sourceMeta.icon className="h-3 w-3" />
            <span>{sourceMeta.label}</span>
          </span>
        )}
      </div>

      {/* Explanation Content / Loader / Trigger */}
      {loading ? (
        <div className="flex items-center gap-2.5 py-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" />
          <span>Searching authoritative aviation references (EASA / FAA / DGCA) & caching...</span>
        </div>
      ) : resolved ? (
        <div className="space-y-3">
          <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)]">
            {resolved.explanation}
          </p>

          {resolved.keyPoints && resolved.keyPoints.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Key Technical Points
              </p>
              <ul className="space-y-1 text-xs text-[var(--text-secondary)] list-disc pl-4">
                {resolved.keyPoints.map((pt, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {pt}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-muted)] text-[11px] text-[var(--text-muted)]">
            <span>{sourceMeta.note}</span>
            {resolved.explanationSource === 'web' &&
              resolved.sourceUrl &&
              isSafeHttpUrl(resolved.sourceUrl) && (
                <a
                  href={resolved.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  <span className="max-w-[240px] truncate">
                    {resolved.sourceReference || 'Official Reference'}
                  </span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 py-1">
          {error ? (
            <div className="flex items-center gap-2 text-xs text-[var(--status-danger)]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              No source explanation stored yet. Resolve an authoritative aviation explanation and cache it to this question.
            </p>
          )}
          <button
            type="button"
            onClick={handleFetch}
            className="inline-flex items-center gap-1.5 rounded-lg theme-btn-outline px-3 py-1.5 text-xs font-semibold cursor-pointer"
          >
            <Globe className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>Load Smart Explanation</span>
          </button>
        </div>
      )}
    </div>
  );
};
