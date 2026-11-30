import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookCheck,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Folder,
  Globe,
  HardDrive,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { isSafeHttpUrl } from '../lib/questionUtils';
import type {
  DriveSourceMapping,
  VerificationAnswerVerdict,
  VerificationChatMessage,
  VerificationCitation,
  VerificationSourceStatus,
  VerificationTargetQuestion,
} from '../types';

const OPTION_LABELS = ['A', 'B', 'C', 'D'];

const QUICK_FOLLOWUPS = [
  'Quote the exact section or paragraph',
  'Why are the other options wrong?',
  'Check CAR-66 / EASA exceptions',
];

interface SourceVerificationDrawerProps {
  target: VerificationTargetQuestion | null;
  driveSources: DriveSourceMapping[];
  driveAccessToken: string | null;
  isConnectingDrive: boolean;
  driveAuthError: string | null;
  messages: VerificationChatMessage[];
  onSetMessages: (
    questionId: string,
    updater: (prev: VerificationChatMessage[]) => VerificationChatMessage[]
  ) => void;
  onConnectDrive: () => Promise<string | null>;
  onClearDriveToken: () => void;
  onOpenDrivePicker: (moduleCode: string) => void;
  onClose: () => void;
}

interface VerifyApiResponse {
  sourceStatus?: VerificationSourceStatus;
  answerVerdict?: VerificationAnswerVerdict;
  foundInDrive?: boolean;
  reply?: string;
  citations?: VerificationCitation[];
  keyTakeaways?: string[];
  checkedFiles?: string[];
  error?: string;
  message?: string;
}

function GoogleGIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function makeMessageId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const SourceVerificationDrawer: React.FC<SourceVerificationDrawerProps> = ({
  target,
  driveSources,
  driveAccessToken,
  isConnectingDrive,
  driveAuthError,
  messages,
  onSetMessages,
  onConnectDrive,
  onClearDriveToken,
  onOpenDrivePicker,
  onClose,
}) => {
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(false);
  const [questionExpanded, setQuestionExpanded] = useState(true);
  const [driveExpiredNotice, setDriveExpiredNotice] = useState(false);
  const autoTriggeredForRef = useRef<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  // Match Drive sources assigned to this exact CAR-66 module + any global 'ALL' sources
  const applicableSources = useMemo(() => {
    if (!target) return [];
    const targetMod = (target.moduleCode || '').toUpperCase();
    return driveSources.filter((src) => {
      const m = src.moduleCode.toUpperCase();
      return m === targetMod || m === 'ALL';
    });
  }, [target, driveSources]);

  const needsDriveReconnectToUseMapped = Boolean(
    applicableSources.length > 0 && !driveAccessToken
  );

  // Close drawer on Escape key
  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  // Smooth scroll to latest message
  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, loading]);

  const runVerificationTurn = useCallback(
    async (
      promptText: string,
      options?: {
        tokenOverride?: string | null;
        skipDriveSources?: boolean;
        priorMessages?: VerificationChatMessage[];
      }
    ) => {
      if (!target || loading) return;
      const questionId = target.question.id;
      const trimmed = promptText.trim();
      if (!trimmed) return;

      const userMsg: VerificationChatMessage = {
        id: makeMessageId(),
        role: 'user',
        content: trimmed,
        createdAt: Date.now(),
      };

      const baseHistory = options?.priorMessages ?? messages;
      const nextHistory = [...baseHistory, userMsg];

      onSetMessages(questionId, () => nextHistory);
      setLoading(true);
      setDriveExpiredNotice(false);

      try {
        const effectiveToken =
          options?.tokenOverride !== undefined ? options.tokenOverride : driveAccessToken;
        const sourcesToSend =
          options?.skipDriveSources || !effectiveToken
            ? []
            : applicableSources.map((s) => ({
                driveFileId: s.driveFileId,
                name: s.name,
                mimeType: s.mimeType,
                isFolder: s.isFolder,
              }));

        const res = await fetch('/api/ai/verify-source', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(effectiveToken ? { Authorization: `Bearer ${effectiveToken}` } : {}),
          },
          body: JSON.stringify({
            question: {
              stem: target.question.stem,
              options: target.question.options,
              correctIndex: target.question.correctIndex,
              selectedIndex: target.selectedIndex,
              moduleCode: target.moduleCode,
              topic: target.question.topic,
              submodule: target.question.submodule || '',
            },
            driveSources: sourcesToSend,
            messages: nextHistory.map((m) => ({
              role: m.role,
              content: m.content,
            })),
          }),
        });

        const payload = (await res.json()) as VerifyApiResponse;

        if (res.status === 401 || payload.error === 'DRIVE_TOKEN_EXPIRED') {
          onClearDriveToken();
          setDriveExpiredNotice(true);
          onSetMessages(questionId, (prev) => [
            ...prev,
            {
              id: makeMessageId(),
              role: 'assistant',
              content:
                payload.message ||
                'Your Google Drive session expired. Reconnect Google Drive above to verify against your mapped manuals, or continue with an external aviation reference check.',
              createdAt: Date.now(),
              error: true,
            },
          ]);
          return;
        }

        if (!res.ok || !payload.reply) {
          throw new Error(
            payload.error || payload.message || 'Unable to verify question right now.'
          );
        }

        const assistantMsg: VerificationChatMessage = {
          id: makeMessageId(),
          role: 'assistant',
          content: payload.reply,
          createdAt: Date.now(),
          sourceStatus: payload.sourceStatus || 'external_fallback',
          answerVerdict: payload.answerVerdict || 'clarified',
          citations: Array.isArray(payload.citations) ? payload.citations : [],
          keyTakeaways: Array.isArray(payload.keyTakeaways) ? payload.keyTakeaways : [],
          checkedFiles: Array.isArray(payload.checkedFiles) ? payload.checkedFiles : [],
          foundInDrive: Boolean(payload.foundInDrive),
        };

        onSetMessages(questionId, (prev) => [...prev, assistantMsg]);
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'Unable to reach Gemini verification service.';
        onSetMessages(questionId, (prev) => [
          ...prev,
          {
            id: makeMessageId(),
            role: 'assistant',
            content: message,
            createdAt: Date.now(),
            error: true,
          },
        ]);
      } finally {
        setLoading(false);
      }
    },
    [target, loading, messages, driveAccessToken, applicableSources, onSetMessages, onClearDriveToken]
  );

  // Auto-run initial source verification when drawer opens on a fresh question
  // (unless mapped Drive sources exist and need a quick Drive reconnect first)
  useEffect(() => {
    if (!target) {
      autoTriggeredForRef.current = null;
      return;
    }
    const qId = target.question.id;
    if (messages.length > 0 || loading) return;
    if (needsDriveReconnectToUseMapped) return;
    if (autoTriggeredForRef.current === qId) return;

    autoTriggeredForRef.current = qId;
    const initialPrompt =
      applicableSources.length > 0
        ? `Verify this ${target.moduleCode} question using my linked Google Drive reference manuals and confirm the correct answer with exact citations.`
        : `Verify this ${target.moduleCode} question and justify the correct answer using authoritative CAR-66 / EASA Part-66 aviation references.`;

    void runVerificationTurn(initialPrompt, { priorMessages: [] });
  }, [
    target,
    messages.length,
    loading,
    needsDriveReconnectToUseMapped,
    applicableSources.length,
    runVerificationTurn,
  ]);

  if (!target) return null;

  const handleConnectAndVerify = async () => {
    const newToken = await onConnectDrive();
    if (!newToken) return;
    setDriveExpiredNotice(false);
    const prompt = `Verify this ${target.moduleCode} question using my linked Google Drive reference manuals and confirm the correct answer with exact citations.`;
    void runVerificationTurn(prompt, {
      tokenOverride: newToken,
      priorMessages: messages.filter((m) => !m.error),
    });
  };

  const handleReVerify = () => {
    const prompt =
      applicableSources.length > 0 && driveAccessToken
        ? `Re-verify this ${target.moduleCode} question against my currently mapped Google Drive reference manuals and cite exact sections.`
        : `Re-verify this ${target.moduleCode} question and explain why the marked answer is right or if there is any conflict.`;
    void runVerificationTurn(prompt);
  };

  const handleResetChat = () => {
    autoTriggeredForRef.current = target.question.id;
    onSetMessages(target.question.id, () => []);
    setDriveExpiredNotice(false);
  };

  const handleSubmitChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || loading) return;
    const nextPrompt = inputText.trim();
    setInputText('');
    void runVerificationTurn(nextPrompt);
  };

  const renderVerdictBanner = (msg: VerificationChatMessage) => {
    if (msg.sourceStatus === 'drive_verified') {
      return (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-2 text-xs font-bold text-[var(--status-success)]">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span className="font-mono uppercase tracking-wider">Verified in Google Drive</span>
        </div>
      );
    }
    if (msg.sourceStatus === 'drive_conflict') {
      return (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-bold text-[var(--status-danger)]">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="font-mono uppercase tracking-wider">
            Key Conflict Detected in Drive Manual
          </span>
        </div>
      );
    }
    if (msg.sourceStatus === 'external_fallback') {
      return (
        <div className="mb-3 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 text-xs text-[var(--accent-secondary)] space-y-1">
          <div className="flex items-center gap-2 font-bold">
            <Globe className="h-4 w-4 shrink-0" />
            <span className="font-mono uppercase tracking-wider">
              Not Found in Drive — External Fallback
            </span>
          </div>
          {msg.checkedFiles && msg.checkedFiles.length > 0 ? (
            <p className="text-[11px] text-[var(--text-secondary)]">
              Checked Drive files: {msg.checkedFiles.join(', ')}
            </p>
          ) : (
            <p className="text-[11px] text-[var(--text-secondary)]">
              No linked Google Drive files were matched for {target.moduleCode}; answered from external CAR-66 / EASA / FAA standards.
            </p>
          )}
        </div>
      );
    }
    return null;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Gemini Source Verification Drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="flex h-full w-full sm:w-[490px] lg:w-[540px] flex-col border-l border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
        {/* Drawer Header */}
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-muted)] px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
              <BookCheck className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-extrabold text-[var(--text-primary)] truncate">
                  Verify Source
                </h2>
                <span className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface-2)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--accent-primary)]">
                  {target.moduleCode}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                Gemini Examiner · Google Drive Grounded
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={handleReVerify}
              title="Re-verify with current Drive sources"
              aria-label="Re-verify question"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent-primary)] disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              disabled={loading || messages.length === 0}
              onClick={handleResetChat}
              title="Clear chat history for this question"
              aria-label="Clear verification chat"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-35 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close source verification drawer"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* Active Google Drive Sources Bar */}
        <div className="border-b border-[var(--border-muted)] bg-[var(--bg-surface-2)] px-4 py-2.5 sm:px-5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              <HardDrive className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
              <span className="font-semibold text-[var(--text-primary)]">
                Drive Sources ({applicableSources.length})
              </span>
              {driveAccessToken ? (
                <span className="font-mono text-[10px] font-bold text-[var(--status-success)]">
                  · Connected
                </span>
              ) : (
                <span className="font-mono text-[10px] font-bold text-[var(--accent-secondary)]">
                  · Not Connected
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {!driveAccessToken && (
                <button
                  type="button"
                  disabled={isConnectingDrive}
                  onClick={() => void handleConnectAndVerify()}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  {isConnectingDrive ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <GoogleGIcon />
                  )}
                  <span>Connect Drive</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenDrivePicker(target.moduleCode)}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-md theme-btn-outline px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
              >
                <Folder className="h-3 w-3 text-[var(--accent-secondary)]" />
                <span>Manage Sources</span>
              </button>
            </div>
          </div>

          {applicableSources.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {applicableSources.slice(0, 6).map((src) => (
                <span
                  key={src.id}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] max-w-[210px]"
                >
                  {src.isFolder ? (
                    <Folder className="h-3 w-3 shrink-0 text-[var(--accent-secondary)]" />
                  ) : (
                    <FileText className="h-3 w-3 shrink-0 text-[var(--accent-primary)]" />
                  )}
                  <span className="truncate">{src.name}</span>
                </span>
              ))}
              {applicableSources.length > 6 && (
                <span className="text-[11px] text-[var(--text-muted)] self-center">
                  +{applicableSources.length - 6} more
                </span>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--text-muted)]">
              No Drive folders or PDFs linked to{' '}
              <span className="font-mono font-bold text-[var(--text-secondary)]">
                {target.moduleCode}
              </span>{' '}
              yet. Click <span className="font-semibold text-[var(--text-secondary)]">Manage Sources</span> to map your manuals.
            </p>
          )}
        </div>

        {/* Pinned Question Context Strip */}
        <div className="border-b border-[var(--border-muted)] bg-[var(--bg-surface)] px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={() => setQuestionExpanded((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
          >
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] truncate">
              CBT Question · {target.question.topic}
            </span>
            {questionExpanded ? (
              <ChevronUp className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
            )}
          </button>

          {questionExpanded && (
            <div className="mt-2 space-y-2">
              <p className="text-xs sm:text-sm font-semibold leading-relaxed text-[var(--text-primary)]">
                {target.question.stem}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {target.question.options.map((opt, idx) => {
                  const isKey = idx === target.question.correctIndex;
                  const isSelected = target.selectedIndex === idx;
                  // Keep key discreet in active timed CBT mode unless user already answered or is in banks/review
                  const showKeyHighlight =
                    target.sourceView !== 'exam' || target.selectedIndex !== undefined;

                  return (
                    <div
                      key={idx}
                      className={`rounded-md border px-2.5 py-1.5 text-[11px] leading-snug ${
                        showKeyHighlight && isKey
                          ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--text-primary)] font-semibold'
                          : isSelected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--text-primary)]'
                          : 'border-[var(--border-muted)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="font-mono font-bold mr-1.5 text-[var(--accent-primary)]">
                        {OPTION_LABELS[idx]}.
                      </span>
                      <span>{opt}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Scrollable Multi-Turn Conversation Thread */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-4">
          {/* Prompt if mapped Drive files exist but Drive OAuth token isn't active in memory yet */}
          {needsDriveReconnectToUseMapped && messages.length === 0 && !loading && (
            <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-2)] p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4.5 w-4.5 shrink-0 text-[var(--accent-secondary)] mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    Reconnect Google Drive to Read Your {target.moduleCode} Manuals
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                    You have {applicableSources.length} Drive{' '}
                    {applicableSources.length === 1 ? 'source' : 'sources'} mapped for{' '}
                    {target.moduleCode}. Reconnect your read-only Drive session so Gemini can check your manuals first.
                  </p>
                </div>
              </div>

              {driveAuthError && (
                <p className="text-xs text-[var(--status-danger)]">{driveAuthError}</p>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isConnectingDrive}
                  onClick={() => void handleConnectAndVerify()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 cursor-pointer"
                >
                  {isConnectingDrive ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <GoogleGIcon />
                  )}
                  <span>Connect Drive & Verify</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runVerificationTurn(
                      `Verify this ${target.moduleCode} question using authoritative external CAR-66 / EASA Part-66 aviation sources.`,
                      { skipDriveSources: true, priorMessages: [] }
                    )
                  }
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg theme-btn-outline px-3.5 py-2 text-xs font-semibold cursor-pointer"
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>Use External Sources Instead</span>
                </button>
              </div>
            </div>
          )}

          {driveExpiredNotice && (
            <div className="rounded-xl border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] p-3.5 flex flex-wrap items-center justify-between gap-2.5">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Google Drive token expired. Reconnect to read your mapped manuals.
              </p>
              <button
                type="button"
                disabled={isConnectingDrive}
                onClick={() => void handleConnectAndVerify()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-900 cursor-pointer"
              >
                <GoogleGIcon />
                <span>Reconnect & Retry</span>
              </button>
            </div>
          )}

          {messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[88%] rounded-xl rounded-br-xs border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-3.5 py-2.5 text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
                    {msg.content}
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex justify-start">
                <div
                  className={`w-full rounded-xl rounded-bl-xs border p-3.5 sm:p-4 text-xs sm:text-sm leading-relaxed ${
                    msg.error
                      ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)]'
                  }`}
                >
                  {renderVerdictBanner(msg)}

                  <div className="whitespace-pre-line text-[var(--text-primary)]">
                    {msg.content}
                  </div>

                  {/* Citations */}
                  {msg.citations && msg.citations.length > 0 && (
                    <div className="mt-3.5 space-y-2 border-t border-[var(--border-muted)] pt-3">
                      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        {msg.foundInDrive ? 'Google Drive Citations' : 'External References'}
                      </p>
                      {msg.citations.map((cit, cIdx) => (
                        <div
                          key={`${msg.id}_cit_${cIdx}`}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                              <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                                {cit.fileName}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-[var(--accent-secondary)] shrink-0">
                              {cit.sectionOrPage}
                            </span>
                          </div>
                          {cit.url && isSafeHttpUrl(cit.url) ? (
                            <a
                              href={cit.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline break-all"
                            >
                              <span>{cit.url}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          ) : (
                            <blockquote className="border-l-2 border-[var(--accent-primary)] pl-2.5 text-[11px] italic text-[var(--text-secondary)]">
                              &ldquo;{cit.quote}&rdquo;
                            </blockquote>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Key Takeaways */}
                  {msg.keyTakeaways && msg.keyTakeaways.length > 0 && (
                    <div className="mt-3.5 border-t border-[var(--border-muted)] pt-3">
                      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                        Key Exam Takeaways
                      </p>
                      <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                        {msg.keyTakeaways.map((point, pIdx) => (
                          <li key={pIdx} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]" />
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4 flex items-center gap-3">
              <Loader2 className="h-4.5 w-4.5 animate-spin text-[var(--accent-primary)] shrink-0" />
              <div>
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  {applicableSources.length > 0 && driveAccessToken
                    ? `Scanning ${applicableSources.length} Google Drive ${applicableSources.length === 1 ? 'source' : 'sources'} with Gemini...`
                    : 'Verifying against CAR-66 / EASA Part-66 aviation references...'}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Checking question stem, options, and answer key for exact citations.
                </p>
              </div>
            </div>
          )}

          <div ref={threadEndRef} />
        </div>

        {/* Quick Follow-Up Prompts + Chat Input Composer */}
        <footer className="border-t border-[var(--border-muted)] bg-[var(--bg-surface)] px-4 py-3 sm:px-5 pb-safe sm:pb-3.5 space-y-2.5">
          {messages.length > 0 && !loading && (
            <div className="flex flex-wrap gap-1.5">
              {QUICK_FOLLOWUPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void runVerificationTurn(chip)}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] transition-colors cursor-pointer"
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-[var(--accent-primary)]" />
                  <span>{chip}</span>
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSubmitChat} className="flex items-center gap-2">
            <input
              type="text"
              value={inputText}
              disabled={loading}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Ask a follow-up about this question or Drive source..."
              className="flex-1 min-h-[44px] rounded-lg theme-input px-3.5 py-2 text-sm disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={loading || !inputText.trim()}
              aria-label="Send verification follow-up"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg theme-btn-primary disabled:opacity-45 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </button>
          </form>
        </footer>
      </aside>
    </div>
  );
};
