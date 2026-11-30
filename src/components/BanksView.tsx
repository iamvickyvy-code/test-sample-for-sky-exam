import React, { useEffect, useMemo, useState } from 'react';
import {
  BookCheck,
  Bookmark,
  BookOpen,
  Download,
  FileUp,
  Globe,
  HardDrive,
  Lock,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ExplanationPanel } from './ExplanationPanel';
import {
  SCHEMA_LIMITS,
  type BankScope,
  type Difficulty,
  type DriveSourceMapping,
  type ParsedQuestionDraft,
  type Question,
  type QuestionBank,
  type ResolvedExplanation,
  type UserPermissions,
  type VerificationTargetQuestion,
} from '../types';

interface BanksViewProps {
  banks: QuestionBank[];
  questions: Question[];
  driveSources: DriveSourceMapping[];
  permissions: UserPermissions;
  isSuperAdmin: boolean;
  initialSelectedBankId?: string | null;
  onCreateBank: (input: {
    title: string;
    moduleCode: string;
    category: string;
    description: string;
    scope?: BankScope;
  }) => Promise<string>;
  onDeleteBank: (bankId: string) => Promise<void>;
  onAddQuestions: (
    bankId: string,
    drafts: Array<Omit<ParsedQuestionDraft, 'tempId'>>
  ) => Promise<number>;
  onToggleBookmark: (q: Question) => Promise<void>;
  onDeleteQuestion: (q: Question) => Promise<void>;
  onResolveExplanation: (q: Question) => Promise<ResolvedExplanation>;
  onLaunchExamFromBank: (bankId: string) => void;
  onGoToImport: () => void;
  onVerifySource: (target: VerificationTargetQuestion) => void;
  onOpenDriveSources: (moduleCode: string) => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'];

export const BanksView: React.FC<BanksViewProps> = ({
  banks,
  questions,
  driveSources,
  permissions,
  isSuperAdmin,
  initialSelectedBankId,
  onCreateBank,
  onDeleteBank,
  onAddQuestions,
  onToggleBookmark,
  onDeleteQuestion,
  onResolveExplanation,
  onLaunchExamFromBank,
  onGoToImport,
  onVerifySource,
  onOpenDriveSources,
}) => {
  const [selectedBankId, setSelectedBankId] = useState<string | null>(
    initialSelectedBankId || banks[0]?.id || null
  );

  useEffect(() => {
    if (initialSelectedBankId) {
      setSelectedBankId(initialSelectedBankId);
    }
  }, [initialSelectedBankId]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateBank, setShowCreateBank] = useState(false);
  const [showAddQuestion, setShowAddQuestion] = useState(false);
  const [confirmDeleteBankId, setConfirmDeleteBankId] = useState<string | null>(null);
  const [expandedExplIds, setExpandedExplIds] = useState<Record<string, boolean>>({});

  // Create bank form state
  const [bankTitle, setBankTitle] = useState('');
  const [moduleCode, setModuleCode] = useState('M15');
  const [category, setCategory] = useState('B1.1');
  const [description, setDescription] = useState('');
  const [submittingBank, setSubmittingBank] = useState(false);

  // Add manual question form state
  const [stem, setStem] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctIndex, setCorrectIndex] = useState(0);
  const [topic, setTopic] = useState('');
  const [submodule, setSubmodule] = useState('');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [explanation, setExplanation] = useState('');
  const [submittingQuestion, setSubmittingQuestion] = useState(false);

  const commonBanks = useMemo(
    () => banks.filter((b) => b.scope === 'global'),
    [banks]
  );

  const privateBanks = useMemo(
    () => banks.filter((b) => b.scope !== 'global'),
    [banks]
  );

  const activeBank = useMemo(() => {
    if (banks.length === 0) return null;
    return banks.find((b) => b.id === selectedBankId) || banks[0];
  }, [banks, selectedBankId]);

  const isReadOnlyBank = Boolean(activeBank?.scope === 'global' && !isSuperAdmin);

  const activeBankDriveCount = useMemo(() => {
    if (!activeBank) return 0;
    const mod = activeBank.moduleCode.toUpperCase();
    return driveSources.filter((s) => {
      const m = s.moduleCode.toUpperCase();
      return m === mod || m === 'ALL';
    }).length;
  }, [activeBank, driveSources]);

  const bankQuestions = useMemo(() => {
    if (!activeBank) return [];
    const list = questions.filter((q) => q.bankId === activeBank.id);
    const term = searchQuery.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (q) =>
        q.stem.toLowerCase().includes(term) ||
        q.topic.toLowerCase().includes(term) ||
        (q.submodule && q.submodule.toLowerCase().includes(term)) ||
        q.options.some((o) => o.toLowerCase().includes(term))
    );
  }, [activeBank, questions, searchQuery]);

  const handleCreateBankSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankTitle.trim() || !permissions.canCreateBanks) return;
    setSubmittingBank(true);
    try {
      const id = await onCreateBank({
        title: bankTitle.trim(),
        moduleCode: moduleCode.trim() || 'CAR-66',
        category: category.trim() || 'All',
        description: description.trim(),
      });
      setSelectedBankId(id);
      setBankTitle('');
      setDescription('');
      setShowCreateBank(false);
    } finally {
      setSubmittingBank(false);
    }
  };

  const handleAddQuestionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBank) return;
    const options = [optA, optB, optC, optD].map((s) => s.trim()).filter(Boolean);
    if (stem.trim().length < 3 || options.length < 2) return;
    setSubmittingQuestion(true);
    try {
      await onAddQuestions(activeBank.id, [
        {
          stem: stem.trim(),
          options,
          correctIndex: Math.min(correctIndex, options.length - 1),
          explanation: explanation.trim(),
          explanationSource: explanation.trim() ? 'source' : 'none',
          topic: topic.trim() || activeBank.moduleCode,
          submodule: submodule.trim(),
          difficulty,
          generatedBy: 'manual',
        },
      ]);
      setStem('');
      setOptA('');
      setOptB('');
      setOptC('');
      setOptD('');
      setCorrectIndex(0);
      setTopic('');
      setSubmodule('');
      setExplanation('');
      setShowAddQuestion(false);
    } finally {
      setSubmittingQuestion(false);
    }
  };

  const handleExportBankJson = () => {
    if (!activeBank) return;
    const payload = {
      bank: {
        title: activeBank.title,
        moduleCode: activeBank.moduleCode,
        category: activeBank.category,
        description: activeBank.description,
      },
      questions: questions
        .filter((q) => q.bankId === activeBank.id)
        .map((q) => ({
          stem: q.stem,
          options: q.options,
          correctIndex: q.correctIndex,
          explanation: q.explanation,
          explanationSource: q.explanationSource || 'none',
          sourceReference: q.sourceReference || '',
          sourceUrl: q.sourceUrl || '',
          topic: q.topic,
          submodule: q.submodule || '',
          difficulty: q.difficulty,
          generatedBy: q.generatedBy || 'manual',
        })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeBank.moduleCode.toLowerCase()}-question-bank.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderSourceMeta = (q: Question) => {
    if (q.sourceDocument) {
      return (
        <>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-[11px] truncate max-w-[180px]" title={q.sourceDocument}>
            {q.sourceDocument}
          </span>
        </>
      );
    }
    if (q.generatedBy === 'document_import') {
      return (
        <>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-[11px] text-[var(--accent-primary)]">Imported</span>
        </>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent-primary)]">
            UNIFIED MCQ REPOSITORY
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Question Banks
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)] tabular-nums">
            {banks.length} banks
            <span aria-hidden="true" className="mx-2">·</span>
            {questions.length} total questions stored
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onOpenDriveSources(activeBank?.moduleCode || 'ALL')}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg theme-btn-outline px-4 py-2 text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            <HardDrive className="h-4 w-4 text-[var(--accent-primary)]" />
            <span>Drive Sources ({driveSources.length})</span>
          </button>
          <button
            type="button"
            onClick={onGoToImport}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg theme-btn-outline px-4 py-2 text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            <FileUp className="h-4 w-4 text-[var(--accent-primary)]" />
            <span>Import Bank</span>
          </button>
          <button
            type="button"
            disabled={!permissions.canCreateBanks}
            onClick={() => setShowCreateBank(true)}
            title={
              permissions.canCreateBanks
                ? 'Create a new question bank'
                : 'Creating custom banks is disabled for your account by the Super Admin'
            }
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg theme-btn-primary px-4 py-2 text-sm whitespace-nowrap disabled:opacity-45 cursor-pointer"
          >
            {permissions.canCreateBanks ? (
              <Plus className="h-4 w-4" />
            ) : (
              <Lock className="h-4 w-4" />
            )}
            <span>New Bank</span>
          </button>
        </div>
      </div>

      {/* Mobile Bank Switcher Card (iPhone 14 <768px) */}
      {banks.length > 0 && (
        <div className="md:hidden rounded-xl theme-card p-4 space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="mobile-bank-select"
              className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--accent-primary)]"
            >
              Active Module Bank
            </label>
            <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
              {banks.length} banks
            </span>
          </div>
          <select
            id="mobile-bank-select"
            value={activeBank?.id || banks[0].id}
            onChange={(e) => setSelectedBankId(e.target.value)}
            className="w-full min-h-[44px] rounded-lg theme-input px-3 py-2.5 text-sm font-semibold"
          >
            {commonBanks.length > 0 && (
              <optgroup label="Common Question Banks (Shared)">
                {commonBanks.map((b) => (
                  <option key={b.id} value={b.id}>
                    [Common] {b.moduleCode} — {b.title} ({b.questionCount})
                  </option>
                ))}
              </optgroup>
            )}
            {privateBanks.length > 0 && (
              <optgroup label="Private Question Banks">
                {privateBanks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.moduleCode} — {b.title} ({b.questionCount})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
      )}

      {/* Two-Column Bank Browser (Split pane on iPad 11" Portrait & Landscape + Laptop >=768px) */}
      <div className="grid gap-5 md:grid-cols-12 lg:gap-6">
        {/* Bank List (Hidden on iPhone since dropdown switcher handles selection cleanly) */}
        <aside className="hidden md:block md:col-span-4 md:self-start rounded-xl theme-card overflow-hidden">
          {banks.length === 0 ? (
            <div className="p-8 text-center">
              <BookOpen className="mx-auto h-7 w-7 text-[var(--text-muted)]" />
              <p className="mt-2 text-sm font-semibold text-[var(--text-primary)]">No banks created</p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Create your first CAR-66 module bank or import a question bank document.
              </p>
            </div>
          ) : (
            <div>
              {commonBanks.length > 0 && (
                <div>
                  <div className="border-b border-[var(--border-subtle)] px-4 py-3 bg-[var(--bg-surface-2)] flex items-center justify-between gap-2">
                    <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--accent-secondary)] flex items-center gap-1.5">
                      <Globe className="h-3.5 w-3.5" />
                      <span>Common Question Banks</span>
                    </h2>
                    <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                      {commonBanks.length}
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--border-muted)]">
                    {commonBanks.map((bank) => {
                      const isSelected = activeBank?.id === bank.id;
                      return (
                        <button
                          key={bank.id}
                          type="button"
                          onClick={() => setSelectedBankId(bank.id)}
                          className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer border-l-2 ${
                            isSelected
                              ? 'bg-[var(--accent-primary-soft)] border-l-[var(--accent-primary)]'
                              : 'border-l-transparent hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {bank.title}
                            </p>
                            <span className="font-mono text-xs font-bold text-[var(--accent-primary)] tabular-nums shrink-0">
                              {bank.questionCount}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[var(--text-muted)]">
                            <span className="font-mono">{bank.moduleCode}</span>
                            <span aria-hidden="true" className="mx-1.5">·</span>
                            <span>Cat {bank.category}</span>
                            <span aria-hidden="true" className="mx-1.5">·</span>
                            <span className="text-[var(--accent-secondary)]">Shared</span>
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div
                  className={`border-b border-[var(--border-subtle)] px-4 py-3 bg-[var(--bg-surface-2)] flex items-center justify-between gap-2 ${
                    commonBanks.length > 0 ? 'border-t' : ''
                  }`}
                >
                  <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                    Private Question Banks
                  </h2>
                  <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                    {privateBanks.length}
                  </span>
                </div>
                {privateBanks.length === 0 ? (
                  <p className="px-4 py-5 text-xs text-[var(--text-muted)]">
                    No private banks yet. Use New Bank or Import Bank to add one.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-muted)]">
                    {privateBanks.map((bank) => {
                      const isSelected = activeBank?.id === bank.id;
                      return (
                        <button
                          key={bank.id}
                          type="button"
                          onClick={() => setSelectedBankId(bank.id)}
                          className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer border-l-2 ${
                            isSelected
                              ? 'bg-[var(--accent-primary-soft)] border-l-[var(--accent-primary)]'
                              : 'border-l-transparent hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {bank.title}
                            </p>
                            <span className="font-mono text-xs font-bold text-[var(--accent-primary)] tabular-nums shrink-0">
                              {bank.questionCount}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[var(--text-muted)]">
                            <span className="font-mono">{bank.moduleCode}</span>
                            <span aria-hidden="true" className="mx-1.5">·</span>
                            <span>Cat {bank.category}</span>
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>

        {/* Active Bank Detail & Questions */}
        <section className="md:col-span-8 min-w-0 rounded-xl theme-card p-4 sm:p-6">
          {!activeBank ? (
            <div className="py-16 text-center">
              <p className="text-sm text-[var(--text-muted)]">
                Select or create a question bank to view its items.
              </p>
            </div>
          ) : (
            <div>
              <div className="flex flex-col gap-4 border-b border-[var(--border-muted)] pb-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-bold text-[var(--accent-primary)]">
                    {activeBank.moduleCode} · Category {activeBank.category}
                    {activeBank.scope === 'global' && (
                      <span className="text-[var(--accent-secondary)]">
                        {' '}
                        · Common Bank{isReadOnlyBank ? ' (Read-Only)' : ''}
                      </span>
                    )}
                  </p>
                  <h2 className="mt-1 text-lg sm:text-xl font-extrabold text-[var(--text-primary)]">
                    {activeBank.title}
                  </h2>
                  {activeBank.description && (
                    <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                      {activeBank.description}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={activeBank.questionCount === 0}
                    onClick={() => onLaunchExamFromBank(activeBank.id)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg theme-btn-primary px-3.5 py-2 text-xs disabled:opacity-40 whitespace-nowrap cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Mock Exam</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDriveSources(activeBank.moduleCode)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg theme-btn-outline px-3 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <HardDrive className="h-3.5 w-3.5 text-[var(--accent-secondary)]" />
                    <span>
                      {activeBankDriveCount > 0
                        ? `Drive (${activeBankDriveCount})`
                        : 'Link Drive'}
                    </span>
                  </button>
                  {!isReadOnlyBank && (
                    <button
                      type="button"
                      onClick={() => setShowAddQuestion(true)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg theme-btn-outline px-3 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Question</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleExportBankJson}
                    aria-label="Export bank JSON"
                    className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg theme-btn-outline p-2 cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                  {!isReadOnlyBank && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteBankId(activeBank.id)}
                      aria-label="Delete bank"
                      className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[var(--border-muted)] p-2 text-[var(--text-muted)] hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Delete Bank Inline Confirmation */}
              {confirmDeleteBankId === activeBank.id && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--text-primary)]">
                  <span>
                    Delete &ldquo;{activeBank.title}&rdquo; and all {activeBank.questionCount} questions inside it?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteBankId(null)}
                      className="rounded-md theme-btn-outline px-3 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteBank(activeBank.id);
                        setConfirmDeleteBankId(null);
                      }}
                      className="rounded-md bg-[var(--status-danger)] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                    >
                      Confirm Delete
                    </button>
                  </div>
                </div>
              )}

              {/* Search Bar */}
              <div className="mt-4 relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search questions, options, topics, or submodules..."
                  className="w-full rounded-lg theme-input pl-10 pr-4 py-2 text-sm"
                />
              </div>

              {/* Questions List */}
              {bankQuestions.length === 0 ? (
                <div className="mt-6 rounded-lg border border-dashed border-[var(--border-subtle)] p-10 text-center">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {searchQuery ? 'No matching questions found' : 'This bank has no questions yet'}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Add questions manually or upload a TXT, DOC, DOCX, or PDF bank using Import
                    Question Bank.
                  </p>
                </div>
              ) : (
                <div className="mt-5 divide-y divide-[var(--border-muted)]">
                  {bankQuestions.map((q, idx) => {
                    const showPanel = Boolean(expandedExplIds[q.id] || q.explanation);
                    return (
                      <article key={q.id} className="py-5 first:pt-2">
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                              <span className="font-mono font-bold text-[var(--accent-primary)] tabular-nums">
                                Q{idx + 1}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{q.topic}</span>
                              {q.submodule && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-[11px]">{q.submodule}</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span className="capitalize">{q.difficulty}</span>
                              {renderSourceMeta(q)}
                            </div>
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
                                  moduleCode: activeBank.moduleCode,
                                  sourceView: 'banks',
                                })
                              }
                              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--accent-primary-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <BookCheck className="h-3.5 w-3.5 shrink-0" />
                              <span>Verify Source</span>
                            </button>
                            {!q.explanation && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedExplIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                                }
                                className="rounded-lg theme-btn-outline px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                              >
                                {expandedExplIds[q.id] ? 'Hide Info' : 'Explain'}
                              </button>
                            )}
                            {!isReadOnlyBank && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onToggleBookmark(q)}
                                  aria-label={q.bookmarked ? 'Remove bookmark' : 'Bookmark question'}
                                  className={`rounded-lg p-2 transition-colors cursor-pointer ${
                                    q.bookmarked
                                      ? 'text-[var(--accent-secondary)] bg-[var(--accent-secondary-soft)]'
                                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                                  }`}
                                >
                                  <Bookmark
                                    className="h-4 w-4"
                                    fill={q.bookmarked ? 'currentColor' : 'none'}
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteQuestion(q)}
                                  aria-label="Delete question"
                                  className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] transition-colors cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          {q.options.map((opt, oIdx) => {
                            const isCorrect = oIdx === q.correctIndex;
                            return (
                              <div
                                key={oIdx}
                                className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                                  isCorrect
                                    ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--text-primary)] font-semibold'
                                    : 'border-[var(--border-muted)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                                }`}
                              >
                                <span className="font-mono font-bold mr-2 text-[var(--accent-primary)]">
                                  {OPTION_LABELS[oIdx]}.
                                </span>
                                <span>{opt}</span>
                                {isCorrect && (
                                  <span className="ml-2 font-mono text-[11px] font-bold text-[var(--status-success)]">
                                    [Answer]
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {showPanel && (
                          <ExplanationPanel
                            question={q}
                            autoResolve={Boolean(expandedExplIds[q.id] && !q.explanation)}
                            onResolveExplanation={onResolveExplanation}
                          />
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Create Bank Modal (Bottom Sheet on iPhone, Centered on iPad/Laptop) */}
      {showCreateBank && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4">
          <div className="sheet-slide-up w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-xl theme-card p-5 sm:p-6 pb-safe sm:pb-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[var(--text-primary)]">Create Question Bank</h3>
              <button
                type="button"
                onClick={() => setShowCreateBank(false)}
                aria-label="Close modal"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateBankSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">Bank Title</label>
                <input
                  type="text"
                  required
                  maxLength={SCHEMA_LIMITS.BANK_TITLE_MAX}
                  value={bankTitle}
                  onChange={(e) => setBankTitle(e.target.value)}
                  placeholder="e.g., Module 04 — Electronic Fundamentals"
                  className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">Module Code</label>
                  <input
                    type="text"
                    required
                    maxLength={SCHEMA_LIMITS.MODULE_CODE_MAX}
                    value={moduleCode}
                    onChange={(e) => setModuleCode(e.target.value)}
                    placeholder="M04"
                    className="mt-1 w-full rounded-lg theme-input px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">Category</label>
                  <input
                    type="text"
                    required
                    maxLength={SCHEMA_LIMITS.CATEGORY_MAX}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="B1.1 / B2"
                    className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">Description</label>
                <textarea
                  rows={3}
                  maxLength={SCHEMA_LIMITS.DESCRIPTION_MAX}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Key ATA chapters or sub-modules covered..."
                  className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateBank(false)}
                  className="min-h-[44px] rounded-lg theme-btn-outline px-4 py-2 text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingBank}
                  className="min-h-[44px] rounded-lg theme-btn-primary px-4 py-2 text-sm disabled:opacity-60 cursor-pointer"
                >
                  {submittingBank ? 'Creating...' : 'Create Bank'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Question Modal (Bottom Sheet on iPhone, Centered on iPad/Laptop) */}
      {showAddQuestion && activeBank && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4">
          <div className="sheet-slide-up w-full sm:max-w-xl max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-xl theme-card p-5 sm:p-6 pb-safe sm:pb-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[var(--text-primary)]">
                Add Question to {activeBank.moduleCode}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddQuestion(false)}
                aria-label="Close modal"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddQuestionSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">Question Stem</label>
                <textarea
                  rows={3}
                  required
                  maxLength={SCHEMA_LIMITS.STEM_MAX}
                  value={stem}
                  onChange={(e) => setStem(e.target.value)}
                  placeholder="Enter the full CAR-66 multiple-choice question..."
                  className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                  Options (select the correct answer)
                </label>
                {[
                  { val: optA, set: setOptA, idx: 0, req: true },
                  { val: optB, set: setOptB, idx: 1, req: true },
                  { val: optC, set: setOptC, idx: 2, req: false },
                  { val: optD, set: setOptD, idx: 3, req: false },
                ].map((opt) => (
                  <div key={opt.idx} className="flex items-center gap-2.5">
                    <input
                      type="radio"
                      name="correctOption"
                      checked={correctIndex === opt.idx}
                      onChange={() => setCorrectIndex(opt.idx)}
                      aria-label={`Mark option ${OPTION_LABELS[opt.idx]} as correct`}
                      className="h-4 w-4 accent-[var(--accent-primary)]"
                    />
                    <span className="font-mono text-xs font-bold text-[var(--accent-primary)] w-4">
                      {OPTION_LABELS[opt.idx]}
                    </span>
                    <input
                      type="text"
                      required={opt.req}
                      maxLength={SCHEMA_LIMITS.OPTION_MAX}
                      value={opt.val}
                      onChange={(e) => opt.set(e.target.value)}
                      placeholder={`Option ${OPTION_LABELS[opt.idx]}${opt.req ? '' : ' (optional)'}`}
                      className="flex-1 rounded-lg theme-input px-3 py-1.5 text-sm"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">Topic / ATA Chapter</label>
                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.TOPIC_MAX}
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g., ATA 29 Hydraulics"
                    className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">Submodule</label>
                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.SUBMODULE_MAX}
                    value={submodule}
                    onChange={(e) => setSubmodule(e.target.value)}
                    placeholder="e.g., 15.3 Compressors"
                    className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">Difficulty</label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                    className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-sm"
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                  Source Explanation (Optional — preserved verbatim)
                </label>
                <textarea
                  rows={2}
                  maxLength={SCHEMA_LIMITS.EXPLANATION_MAX}
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  placeholder="Optional reference to CAR-66, EASA Part-66, or AMM..."
                  className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddQuestion(false)}
                  className="min-h-[44px] rounded-lg theme-btn-outline px-4 py-2 text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingQuestion}
                  className="min-h-[44px] rounded-lg theme-btn-primary px-4 py-2 text-sm disabled:opacity-60 cursor-pointer"
                >
                  {submittingQuestion ? 'Saving...' : 'Save Question'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
