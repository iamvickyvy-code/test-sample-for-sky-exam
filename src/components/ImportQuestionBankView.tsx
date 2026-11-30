import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  FileSpreadsheet,
  FileText,
  FileUp,
  Globe,
  History,
  Loader2,
  Lock,
  RotateCcw,
  Search,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  CAR66_CATEGORIES,
  getModulesForCategory,
  getSubmodulesForModule,
} from '../data/car66Syllabus';
import {
  SCHEMA_LIMITS,
  type BankScope,
  type ExtractedImportQuestion,
  type ImportBatchError,
  type ImportBatchRecord,
  type ImportFileReport,
  type ImportValidationStatus,
  type LicenseCategory,
  type ParsedQuestionDraft,
  type Question,
  type QuestionBank,
  type UserPermissions,
  type UserProfile,
} from '../types';

const ALLOWED_EXTENSIONS = ['.txt', '.doc', '.docx', '.pdf'];
const MAX_FILES = 10;
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
const PAGE_SIZE = 25;
const OPTION_LABELS = ['A', 'B', 'C', 'D'];

type ImportStage = 'upload' | 'preview' | 'complete';
type ReviewFilter = 'all' | 'valid' | 'needs_fix' | 'duplicates' | 'rejected' | 'approved';

interface ImportQuestionBankViewProps {
  user: User | null;
  profile: UserProfile | null;
  isSuperAdmin: boolean;
  banks: QuestionBank[];
  existingQuestions: Question[];
  importBatches: ImportBatchRecord[];
  defaultCategory: LicenseCategory;
  permissions: UserPermissions;
  onCreateBank: (input: {
    title: string;
    moduleCode: string;
    category: string;
    description: string;
    scope?: BankScope;
  }) => Promise<string>;
  onCommitQuestions: (
    bankId: string,
    drafts: Array<Omit<ParsedQuestionDraft, 'tempId'>>,
    options?: {
      importBatchId?: string;
      bankScope?: BankScope;
      category?: string;
      moduleCode?: string;
      onProgress?: (saved: number, total: number) => void;
    }
  ) => Promise<number>;
  onRecordImportBatch: (
    input: Omit<ImportBatchRecord, 'id' | 'userId' | 'createdAt'>
  ) => Promise<string>;
  onOpenBank: (bankId?: string) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function isSupportedFile(file: File): boolean {
  return ALLOWED_EXTENSIONS.includes(getFileExtension(file.name));
}

function formatShortDate(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString(undefined, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

/**
 * Re-validates a single question draft after inline user edits.
 * Strictly enforces: never invent/guess correct answers, reject missing stems,
 * flag missing options/answers/extra options, allow missing explanations.
 */
function revalidateQuestionItem(item: ExtractedImportQuestion): ExtractedImportQuestion {
  const errors: string[] = [];
  const warnings: string[] = [];

  const stem = item.stem.trim();
  const nonEmptyOptionIndices = item.options
    .map((o, idx) => (o.trim().length > 0 ? idx : -1))
    .filter((idx) => idx >= 0);

  if (stem.length < 3) {
    errors.push('Missing question statement.');
  }

  if (nonEmptyOptionIndices.length < 2) {
    errors.push('At least two non-empty options are required.');
  } else if (nonEmptyOptionIndices.length < 4) {
    warnings.push(`Only ${nonEmptyOptionIndices.length} options provided (standard MCQ has 4).`);
  }

  if (item.extraOptions.length > 0) {
    warnings.push(
      `${item.extraOptions.length} extra option(s) beyond Option D require manual review before importing.`
    );
  }

  let correctIndex = item.correctIndex;
  if (correctIndex === null || correctIndex < 0 || correctIndex > 3) {
    correctIndex = null;
    errors.push('Missing correct answer — select Option A, B, C, or D manually.');
  } else if (!item.options[correctIndex] || !item.options[correctIndex].trim()) {
    errors.push(`Selected correct answer (${OPTION_LABELS[correctIndex]}) is currently empty.`);
  }

  let validationStatus: ImportValidationStatus;
  if (stem.length < 3) {
    validationStatus = 'rejected';
  } else if (errors.length > 0) {
    validationStatus = 'incomplete';
  } else if (item.duplicateKind !== 'none' && item.duplicateAction !== 'import_anyway') {
    validationStatus = 'duplicate';
  } else if (warnings.length > 0) {
    validationStatus = 'warning';
  } else {
    validationStatus = 'valid';
  }

  const canRemainApproved =
    stem.length >= 3 &&
    nonEmptyOptionIndices.length >= 2 &&
    correctIndex !== null &&
    Boolean(item.options[correctIndex]?.trim()) &&
    (item.duplicateKind === 'none' || item.duplicateAction === 'import_anyway');

  let reviewDecision = item.reviewDecision;
  if (reviewDecision === 'approved' && !canRemainApproved) {
    reviewDecision = 'pending';
  }
  if (stem.length < 3 && reviewDecision === 'pending') {
    reviewDecision = 'rejected';
  }

  return {
    ...item,
    correctIndex,
    validationStatus,
    validationErrors: errors,
    validationWarnings: warnings,
    reviewDecision,
  };
}

function canApproveItem(item: ExtractedImportQuestion): boolean {
  if (item.stem.trim().length < 3) return false;
  const nonEmptyCount = item.options.filter((o) => o.trim().length > 0).length;
  if (nonEmptyCount < 2) return false;
  if (item.correctIndex === null || item.correctIndex < 0 || item.correctIndex > 3) return false;
  if (!item.options[item.correctIndex]?.trim()) return false;
  if (item.duplicateKind !== 'none' && item.duplicateAction !== 'import_anyway') return false;
  return true;
}

export const ImportQuestionBankView: React.FC<ImportQuestionBankViewProps> = ({
  user,
  profile,
  isSuperAdmin,
  banks,
  existingQuestions,
  importBatches,
  defaultCategory,
  permissions,
  onCreateBank,
  onCommitQuestions,
  onRecordImportBatch,
  onOpenBank,
}) => {
  const targetScope: BankScope = isSuperAdmin ? 'global' : 'private';
  const eligibleBanks = useMemo(
    () =>
      banks.filter((b) =>
        targetScope === 'global' ? b.scope === 'global' : b.scope !== 'global'
      ),
    [banks, targetScope]
  );

  // Top-level sub-view: Import Documents vs Import History
  const [viewMode, setViewMode] = useState<'import' | 'history'>('import');
  const [stage, setStage] = useState<ImportStage>('upload');

  // CAR-66 Mapping State (driven strictly from car66Syllabus.ts)
  const [selectedCategory, setSelectedCategory] = useState<LicenseCategory>(defaultCategory);
  const availableModules = useMemo(
    () => getModulesForCategory(selectedCategory),
    [selectedCategory]
  );
  const [selectedModuleCode, setSelectedModuleCode] = useState<string>(() => {
    const mods = getModulesForCategory(defaultCategory);
    return mods[0]?.code || 'M10';
  });
  const availableSubmodules = useMemo(
    () => getSubmodulesForModule(selectedModuleCode),
    [selectedModuleCode]
  );
  const [selectedSubmodule, setSelectedSubmodule] = useState<string>('');

  // Target Bank State
  const [destinationMode, setDestinationMode] = useState<'existing' | 'new'>(() =>
    eligibleBanks.length > 0 ? 'existing' : 'new'
  );
  const [targetBankId, setTargetBankId] = useState<string>(() => eligibleBanks[0]?.id || '');
  const [newBankTitle, setNewBankTitle] = useState<string>('');
  const [newBankDescription, setNewBankDescription] = useState<string>('');

  // File Queue & Extraction Progress State
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number>(0);
  const [extractPhaseLabel, setExtractPhaseLabel] = useState<string>('');

  // Stage 2: Preview & Validation Workbench State
  const [items, setItems] = useState<ExtractedImportQuestion[]>([]);
  const [fileReports, setFileReports] = useState<ImportFileReport[]>([]);
  const [expandedUnparsedFiles, setExpandedUnparsedFiles] = useState<Record<string, boolean>>({});
  const [expandedDuplicateIds, setExpandedDuplicateIds] = useState<Record<string, boolean>>({});
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [reviewSearch, setReviewSearch] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Commit State
  const [isCommitting, setIsCommitting] = useState(false);
  const [commitProgress, setCommitProgress] = useState<{ saved: number; total: number }>({
    saved: 0,
    total: 0,
  });
  const [commitError, setCommitError] = useState<string | null>(null);

  // Stage 3: Summary State
  const [completedSummary, setCompletedSummary] = useState<{
    bankId: string;
    bankTitle: string;
    bankScope: BankScope;
    totalDetected: number;
    importedCount: number;
    rejectedCount: number;
    duplicateCount: number;
    skippedCount: number;
    category: LicenseCategory;
    moduleCode: string;
    submodule: string;
  } | null>(null);

  // Import History expanded error reports
  const [expandedBatchErrors, setExpandedBatchErrors] = useState<Record<string, boolean>>({});

  // Sync valid module whenever category changes
  const handleCategoryChange = (nextCategory: LicenseCategory) => {
    setSelectedCategory(nextCategory);
    const nextModules = getModulesForCategory(nextCategory);
    const stillValid = nextModules.some((m) => m.code === selectedModuleCode);
    if (!stillValid) {
      const fallbackMod = nextModules[0]?.code || '';
      setSelectedModuleCode(fallbackMod);
      setSelectedSubmodule('');
    }
  };

  const handleModuleChange = (nextModuleCode: string) => {
    setSelectedModuleCode(nextModuleCode);
    setSelectedSubmodule('');
  };

  const activeModuleObj = useMemo(
    () => availableModules.find((m) => m.code === selectedModuleCode) || availableModules[0],
    [availableModules, selectedModuleCode]
  );

  const suggestedNewBankTitle = useMemo(() => {
    const modLabel = activeModuleObj ? activeModuleObj.title : selectedModuleCode;
    return targetScope === 'global' ? `Common Bank — ${modLabel}` : modLabel;
  }, [activeModuleObj, selectedModuleCode, targetScope]);

  const effectiveTargetBankId = useMemo(() => {
    if (destinationMode === 'new' || eligibleBanks.length === 0) return '';
    return eligibleBanks.some((b) => b.id === targetBankId)
      ? targetBankId
      : eligibleBanks[0]?.id || '';
  }, [destinationMode, eligibleBanks, targetBankId]);

  const effectiveTargetBank = useMemo(
    () => eligibleBanks.find((b) => b.id === effectiveTargetBankId) || null,
    [eligibleBanks, effectiveTargetBankId]
  );

  const handleAddFiles = (incomingList: FileList | File[]) => {
    setUploadError(null);
    const incoming = Array.from(incomingList);
    if (incoming.length === 0) return;

    const rejectedNames: string[] = [];
    const oversizedNames: string[] = [];
    const accepted: File[] = [];

    for (const f of incoming) {
      if (!isSupportedFile(f)) {
        rejectedNames.push(f.name);
        continue;
      }
      if (f.size > MAX_FILE_SIZE_BYTES) {
        oversizedNames.push(f.name);
        continue;
      }
      accepted.push(f);
    }

    setQueuedFiles((prev) => {
      const existingKeys = new Set(prev.map((p) => `${p.name}::${p.size}`));
      const merged = [...prev];
      for (const f of accepted) {
        const key = `${f.name}::${f.size}`;
        if (!existingKeys.has(key) && merged.length < MAX_FILES) {
          merged.push(f);
          existingKeys.add(key);
        }
      }
      return merged;
    });

    const warnings: string[] = [];
    if (rejectedNames.length > 0) {
      warnings.push(
        `Unsupported format skipped (${rejectedNames.join(', ')}). Only TXT, DOC, DOCX, and PDF are supported.`
      );
    }
    if (oversizedNames.length > 0) {
      warnings.push(`Files larger than 25 MB skipped: ${oversizedNames.join(', ')}.`);
    }
    if (queuedFiles.length + accepted.length > MAX_FILES) {
      warnings.push(`Maximum ${MAX_FILES} files per import batch.`);
    }
    if (warnings.length > 0) {
      setUploadError(warnings.join(' '));
    }
  };

  const handleRemoveQueuedFile = (index: number) => {
    setQueuedFiles((prev) => prev.filter((_, idx) => idx !== index));
    setUploadError(null);
  };

  const handleExtractDocuments = async () => {
    if (queuedFiles.length === 0 || isExtracting) return;
    setUploadError(null);
    setCommitError(null);
    setIsExtracting(true);
    setUploadPercent(0);
    setExtractPhaseLabel('Uploading question bank documents...');

    try {
      const formData = new FormData();
      queuedFiles.forEach((file) => {
        formData.append('files', file);
      });
      formData.append('category', selectedCategory);
      formData.append('moduleCode', selectedModuleCode);
      formData.append('submodule', selectedSubmodule);

      // Provide existing bank questions (or all same-scope questions if creating a new bank) for duplicate detection
      const comparisonPool = effectiveTargetBank
        ? existingQuestions.filter((q) => q.bankId === effectiveTargetBank.id)
        : existingQuestions.filter((q) =>
            targetScope === 'global' ? q.bankScope === 'global' : q.bankScope !== 'global'
          );

      const compactExisting = comparisonPool.slice(0, 1500).map((q) => ({
        stem: q.stem,
        options: q.options,
        contentHash: q.contentHash || '',
      }));
      formData.append('existingQuestions', JSON.stringify(compactExisting));

      const responseData = await new Promise<{
        questions: ExtractedImportQuestion[];
        fileReports: ImportFileReport[];
        summary: Record<string, number>;
        error?: string;
      }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/import/parse-documents');

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
            setUploadPercent(pct);
            if (pct >= 100) {
              setExtractPhaseLabel('Recognizing structure, options, answers & duplicates...');
            }
          }
        };

        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText || '{}');
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.error || `Import extraction failed (HTTP ${xhr.status}).`));
            }
          } catch {
            reject(new Error(`Unexpected response from import parser (HTTP ${xhr.status}).`));
          }
        };

        xhr.onerror = () => {
          reject(new Error('Network error while uploading documents for extraction.'));
        };

        xhr.send(formData);
      });

      const extracted = Array.isArray(responseData.questions) ? responseData.questions : [];
      const reports = Array.isArray(responseData.fileReports) ? responseData.fileReports : [];

      setItems(extracted);
      setFileReports(reports);
      setReviewFilter('all');
      setReviewSearch('');
      setCurrentPage(1);
      setExpandedDuplicateIds({});
      setExpandedUnparsedFiles({});

      // If zero questions were extracted across all files and errors occurred, log failed batch automatically
      const fileErrors: ImportBatchError[] = reports
        .filter((r) => Boolean(r.error))
        .map((r) => ({ fileName: r.fileName, message: r.error || 'Extraction failed' }));

      if (extracted.length === 0 && fileErrors.length > 0) {
        const fallbackBankTitle =
          effectiveTargetBank?.title || newBankTitle.trim() || suggestedNewBankTitle;
        void onRecordImportBatch({
          uploadedByName: profile?.displayName || user?.displayName || 'Local Candidate',
          uploadedByEmail: user?.email || 'local@device',
          targetBankId: effectiveTargetBank?.id || '',
          targetBankTitle: fallbackBankTitle,
          bankScope: targetScope,
          fileNames: queuedFiles.map((f) => f.name),
          fileSizes: queuedFiles.map((f) => f.size),
          category: selectedCategory,
          moduleCode: selectedModuleCode,
          submodule: selectedSubmodule,
          totalDetected: 0,
          importedCount: 0,
          rejectedCount: 0,
          duplicateCount: 0,
          skippedCount: 0,
          status: 'failed',
          errors: fileErrors,
        }).catch(() => {});
      }

      setStage('preview');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to parse uploaded documents.';
      setUploadError(msg);
    } finally {
      setIsExtracting(false);
      setExtractPhaseLabel('');
    }
  };

  // Inline Editing Helpers (Stage 2)
  const updateItem = (
    tempId: string,
    updater: (prev: ExtractedImportQuestion) => ExtractedImportQuestion
  ) => {
    setItems((prev) =>
      prev.map((item) => (item.tempId === tempId ? revalidateQuestionItem(updater(item)) : item))
    );
  };

  const handleSetItemDecision = (tempId: string, decision: 'approved' | 'rejected') => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.tempId !== tempId) return item;
        if (decision === 'approved' && !canApproveItem(item)) return item;
        return { ...item, reviewDecision: decision };
      })
    );
  };

  const handleDuplicateAction = (tempId: string, action: 'skip' | 'import_anyway') => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.tempId !== tempId) return item;
        const updated = revalidateQuestionItem({
          ...item,
          duplicateAction: action,
          reviewDecision: action === 'skip' ? 'rejected' : 'pending',
        });
        return updated;
      })
    );
  };

  const handleDismissExtraOptions = (tempId: string) => {
    updateItem(tempId, (item) => ({
      ...item,
      extraOptions: [],
    }));
  };

  const handleApproveAllValid = () => {
    setItems((prev) =>
      prev.map((item) => {
        if (
          item.validationStatus === 'valid' &&
          item.duplicateKind === 'none' &&
          canApproveItem(item)
        ) {
          return { ...item, reviewDecision: 'approved' };
        }
        return item;
      })
    );
  };

  const handleSkipAllDuplicates = () => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.duplicateKind !== 'none') {
          return revalidateQuestionItem({
            ...item,
            duplicateAction: 'skip',
            reviewDecision: 'rejected',
          });
        }
        return item;
      })
    );
  };

  const handleResetWorkflow = () => {
    setStage('upload');
    setQueuedFiles([]);
    setItems([]);
    setFileReports([]);
    setUploadError(null);
    setCommitError(null);
    setCompletedSummary(null);
    setCurrentPage(1);
  };

  // Review Metrics
  const reviewMetrics = useMemo(() => {
    let validCount = 0;
    let needsFixCount = 0;
    let duplicateCount = 0;
    let rejectedCount = 0;
    let approvedCount = 0;

    for (const item of items) {
      if (item.validationStatus === 'valid') validCount += 1;
      if (item.validationStatus === 'incomplete' || item.validationStatus === 'warning') {
        needsFixCount += 1;
      }
      if (item.duplicateKind !== 'none') duplicateCount += 1;
      if (item.validationStatus === 'rejected' || item.reviewDecision === 'rejected') {
        rejectedCount += 1;
      }
      if (item.reviewDecision === 'approved') approvedCount += 1;
    }

    return {
      total: items.length,
      validCount,
      needsFixCount,
      duplicateCount,
      rejectedCount,
      approvedCount,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const term = reviewSearch.trim().toLowerCase();
    return items.filter((item) => {
      if (reviewFilter === 'valid' && item.validationStatus !== 'valid') return false;
      if (
        reviewFilter === 'needs_fix' &&
        item.validationStatus !== 'incomplete' &&
        item.validationStatus !== 'warning'
      ) {
        return false;
      }
      if (reviewFilter === 'duplicates' && item.duplicateKind === 'none') return false;
      if (
        reviewFilter === 'rejected' &&
        item.validationStatus !== 'rejected' &&
        item.reviewDecision !== 'rejected'
      ) {
        return false;
      }
      if (reviewFilter === 'approved' && item.reviewDecision !== 'approved') return false;

      if (!term) return true;
      return (
        item.stem.toLowerCase().includes(term) ||
        item.sourceDocument.toLowerCase().includes(term) ||
        item.questionNumber.toLowerCase().includes(term) ||
        item.options.some((o) => o.toLowerCase().includes(term))
      );
    });
  }, [items, reviewFilter, reviewSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageItems = useMemo(
    () => filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredItems, safePage]
  );

  // Confirm & Commit Approved Questions to Firestore / Local Store
  const handleConfirmImport = async () => {
    const approvedItems = items.filter((item) => item.reviewDecision === 'approved' && canApproveItem(item));
    if (approvedItems.length === 0 || isCommitting) return;

    setIsCommitting(true);
    setCommitError(null);
    setCommitProgress({ saved: 0, total: approvedItems.length });

    try {
      let bankId = effectiveTargetBank?.id || '';
      let bankTitle = effectiveTargetBank?.title || '';

      if (!bankId) {
        bankTitle = (newBankTitle.trim() || suggestedNewBankTitle).slice(
          0,
          SCHEMA_LIMITS.BANK_TITLE_MAX
        );
        bankId = await onCreateBank({
          title: bankTitle,
          moduleCode: selectedModuleCode,
          category: selectedCategory,
          description:
            newBankDescription.trim() ||
            `Imported ${selectedCategory} · ${selectedModuleCode}${
              selectedSubmodule ? ` · ${selectedSubmodule}` : ''
            }`,
          scope: targetScope,
        });
      }

      const fileErrors: ImportBatchError[] = fileReports
        .filter((r) => Boolean(r.error))
        .map((r) => ({ fileName: r.fileName, message: r.error || 'Extraction warning' }));

      const duplicateCount = items.filter((i) => i.duplicateKind !== 'none').length;
      const rejectedCount = items.filter(
        (i) => i.reviewDecision === 'rejected' || i.validationStatus === 'rejected'
      ).length;
      const skippedCount = Math.max(0, items.length - approvedItems.length);

      // Record import batch first so every imported question carries the exact importBatchId
      const importBatchId = await onRecordImportBatch({
        uploadedByName: profile?.displayName || user?.displayName || 'Local Candidate',
        uploadedByEmail: user?.email || 'local@device',
        targetBankId: bankId,
        targetBankTitle: bankTitle,
        bankScope: targetScope,
        fileNames:
          fileReports.length > 0
            ? fileReports.map((r) => r.fileName)
            : queuedFiles.map((f) => f.name),
        fileSizes:
          fileReports.length > 0
            ? fileReports.map((r) => r.fileSize)
            : queuedFiles.map((f) => f.size),
        category: selectedCategory,
        moduleCode: selectedModuleCode,
        submodule: selectedSubmodule,
        totalDetected: items.length,
        importedCount: approvedItems.length,
        rejectedCount,
        duplicateCount,
        skippedCount,
        status: fileErrors.length > 0 ? 'partial' : 'completed',
        errors: fileErrors,
      });

      const drafts: Array<Omit<ParsedQuestionDraft, 'tempId'>> = approvedItems.map((item) => {
        const cleanOptions = item.options.map((o) => o.trim()).filter(Boolean);
        // Map original correctIndex cleanly to compacted non-empty options array
        let mappedCorrect = 0;
        let seen = 0;
        for (let idx = 0; idx < item.options.length; idx++) {
          if (item.options[idx].trim()) {
            if (idx === item.correctIndex) {
              mappedCorrect = seen;
              break;
            }
            seen += 1;
          }
        }

        const hasExplanation = item.explanation.trim().length > 0;
        return {
          stem: item.stem.trim(),
          options: cleanOptions,
          correctIndex: mappedCorrect,
          explanation: item.explanation.trim(),
          explanationSource: hasExplanation ? 'source' : 'none',
          sourceReference: item.sourceDocument,
          topic: activeModuleObj ? activeModuleObj.title : selectedModuleCode,
          category: selectedCategory,
          moduleCode: selectedModuleCode,
          submodule: selectedSubmodule,
          generatedBy: 'document_import',
          importBatchId,
          sourceDocument: item.sourceDocument,
          sourceFilename: item.sourceDocument,
          sourceQuestionNumber: item.questionNumber,
          sourcePage: item.sourcePage,
          verificationStatus: 'verified',
          approvalStatus: 'approved',
          contentHash: item.contentHash,
          difficulty: 'medium',
        };
      });

      const savedCount = await onCommitQuestions(bankId, drafts, {
        importBatchId,
        bankScope: targetScope,
        category: selectedCategory,
        moduleCode: selectedModuleCode,
        onProgress: (saved, total) => setCommitProgress({ saved, total }),
      });

      setCompletedSummary({
        bankId,
        bankTitle,
        bankScope: targetScope,
        totalDetected: items.length,
        importedCount: savedCount,
        rejectedCount,
        duplicateCount,
        skippedCount,
        category: selectedCategory,
        moduleCode: selectedModuleCode,
        submodule: selectedSubmodule,
      });
      setStage('complete');
    } catch (err: unknown) {
      setCommitError(
        err instanceof Error ? err.message : 'Failed to save imported questions to the database.'
      );
    } finally {
      setIsCommitting(false);
    }
  };

  // Permission block for restricted student accounts
  if (!isSuperAdmin && !permissions.canImportOCR) {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <div className="rounded-xl theme-card p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)]">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
            Question Bank Import Restricted
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Document import permissions are currently disabled for your account by the administrator.
            You can continue studying from shared Common Question Banks and your existing libraries.
          </p>
          <button
            type="button"
            onClick={() => onOpenBank()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg theme-btn-primary px-5 py-2.5 text-sm whitespace-nowrap cursor-pointer"
          >
            <BookOpen className="h-4 w-4" />
            <span>Open Question Banks</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header & Top-Level Tabs */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent-primary)]">
            DIRECT DOCUMENT INGESTION
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Import Question Bank
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Upload existing CAR-66 MCQ banks in TXT, DOC, DOCX, or PDF — extract, review, validate,
            and import cleanly.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('import')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'import'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Import Documents</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('history')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'history'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span className="tabular-nums">Import History ({importBatches.length})</span>
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB A: IMPORT DOCUMENTS WORKFLOW                                    */}
      {/* =================================================================== */}
      {viewMode === 'import' && (
        <>
          {/* Step Progress Strip */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 border-b border-[var(--border-muted)] pb-4 text-xs font-mono">
            {[
              { id: 'upload', step: '01', label: 'Map & Upload Files' },
              { id: 'preview', step: '02', label: 'Preview, Edit & Validate' },
              { id: 'complete', step: '03', label: 'Import Summary' },
            ].map((s, idx) => {
              const active = stage === s.id;
              const passed =
                (stage === 'preview' && s.id === 'upload') ||
                (stage === 'complete' && s.id !== 'complete');
              return (
                <React.Fragment key={s.id}>
                  <div
                    className={`flex items-center gap-2 ${
                      active
                        ? 'text-[var(--accent-primary)] font-bold'
                        : passed
                        ? 'text-[var(--status-success)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <span>{s.step}</span>
                    <span>{s.label}</span>
                  </div>
                  {idx < 2 && (
                    <span aria-hidden="true" className="text-[var(--border-strong)]">
                      /
                    </span>
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {/* --------------------------------------------------------------- */}
          {/* STAGE 1: CAR-66 MAPPING + DESTINATION + MULTI-FILE UPLOAD       */}
          {/* --------------------------------------------------------------- */}
          {stage === 'upload' && (
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Left Column: CAR-66 Mapping & Target Bank */}
              <div className="lg:col-span-5 space-y-5">
                {/* Role-Aware Bank Scope Banner */}
                <div className="rounded-xl theme-card p-5 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
                      {isSuperAdmin ? (
                        <Globe className="h-5 w-5" />
                      ) : (
                        <ShieldCheck className="h-5 w-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                        {isSuperAdmin ? 'Authorized Admin Scope' : 'Candidate Scope'}
                      </p>
                      <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                        {isSuperAdmin
                          ? 'Publishing to Shared Common Question Bank'
                          : 'Saving to Your Private Question Bank'}
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                        {isSuperAdmin
                          ? 'Questions you import are published to the shared Common Question Bank, immediately available read-only to all students for practice and mock exams.'
                          : 'Questions you import are saved strictly to your personal library and never modify shared Common Question Banks.'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* CAR-66 Category, Module & Submodule Selectors */}
                <div className="rounded-xl theme-card p-5 space-y-4">
                  <div>
                    <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                      STEP 1 · CAR-66 SYLLABUS MAPPING
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      All extracted questions are automatically tagged with the selected category,
                      module, and submodule.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="import-category-select"
                      className="block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      CAR-66 Category
                    </label>
                    <select
                      id="import-category-select"
                      value={selectedCategory}
                      onChange={(e) => handleCategoryChange(e.target.value as LicenseCategory)}
                      className="mt-1 w-full min-h-[44px] rounded-lg theme-input px-3 py-2 text-sm font-semibold"
                    >
                      {CAR66_CATEGORIES.map((cat) => (
                        <option key={cat.code} value={cat.code}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="import-module-select"
                      className="block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Module ({availableModules.length} applicable to Cat {selectedCategory})
                    </label>
                    <select
                      id="import-module-select"
                      value={selectedModuleCode}
                      onChange={(e) => handleModuleChange(e.target.value)}
                      className="mt-1 w-full min-h-[44px] rounded-lg theme-input px-3 py-2 text-sm font-semibold"
                    >
                      {availableModules.map((mod) => (
                        <option key={mod.code} value={mod.code}>
                          {mod.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="import-submodule-select"
                      className="block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Submodule ({availableSubmodules.length} in {selectedModuleCode})
                    </label>
                    <select
                      id="import-submodule-select"
                      value={selectedSubmodule}
                      onChange={(e) => setSelectedSubmodule(e.target.value)}
                      className="mt-1 w-full min-h-[44px] rounded-lg theme-input px-3 py-2 text-sm"
                    >
                      <option value="">General / All Submodules</option>
                      {availableSubmodules.map((sub) => (
                        <option key={sub.code} value={`${sub.code} ${sub.title}`}>
                          {sub.code} — {sub.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Target Question Bank Selection */}
                <div className="rounded-xl theme-card p-5 space-y-4">
                  <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                    STEP 2 · DESTINATION BANK
                  </p>

                  {eligibleBanks.length > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDestinationMode('existing')}
                        className={`min-h-[40px] rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer transition-colors ${
                          destinationMode === 'existing'
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                            : 'border-[var(--border-muted)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                        }`}
                      >
                        Existing {isSuperAdmin ? 'Common' : 'Private'} Bank
                      </button>
                      <button
                        type="button"
                        onClick={() => setDestinationMode('new')}
                        className={`min-h-[40px] rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer transition-colors ${
                          destinationMode === 'new'
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                            : 'border-[var(--border-muted)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                        }`}
                      >
                        Create New Bank
                      </button>
                    </div>
                  )}

                  {destinationMode === 'existing' && eligibleBanks.length > 0 ? (
                    <div>
                      <label
                        htmlFor="import-target-bank"
                        className="block text-xs font-semibold text-[var(--text-secondary)]"
                      >
                        Select Destination Bank
                      </label>
                      <select
                        id="import-target-bank"
                        value={effectiveTargetBankId}
                        onChange={(e) => setTargetBankId(e.target.value)}
                        className="mt-1 w-full min-h-[44px] rounded-lg theme-input px-3 py-2 text-sm font-semibold"
                      >
                        {eligibleBanks.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.moduleCode} — {b.title} ({b.questionCount} Qs)
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <label
                          htmlFor="import-new-bank-title"
                          className="block text-xs font-semibold text-[var(--text-secondary)]"
                        >
                          New {isSuperAdmin ? 'Common' : 'Private'} Bank Title
                        </label>
                        <input
                          id="import-new-bank-title"
                          type="text"
                          maxLength={SCHEMA_LIMITS.BANK_TITLE_MAX}
                          value={newBankTitle}
                          onChange={(e) => setNewBankTitle(e.target.value)}
                          placeholder={suggestedNewBankTitle}
                          className="mt-1 w-full min-h-[44px] rounded-lg theme-input px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="import-new-bank-desc"
                          className="block text-xs font-semibold text-[var(--text-secondary)]"
                        >
                          Description (Optional)
                        </label>
                        <input
                          id="import-new-bank-desc"
                          type="text"
                          maxLength={SCHEMA_LIMITS.DESCRIPTION_MAX}
                          value={newBankDescription}
                          onChange={(e) => setNewBankDescription(e.target.value)}
                          placeholder="e.g., Official ATA syllabus question set"
                          className="mt-1 w-full min-h-[44px] rounded-lg theme-input px-3 py-2 text-sm"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Drag & Drop File Uploader */}
              <div className="lg:col-span-7 flex flex-col gap-5">
                <div className="rounded-xl theme-card p-5 sm:p-6 space-y-5 flex-1 flex flex-col">
                  <div>
                    <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                      STEP 3 · UPLOAD QUESTION BANK DOCUMENTS
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      Supports TXT, DOC, DOCX, and PDF up to 25 MB each (up to {MAX_FILES} files per
                      batch). Handles numbered, unnumbered, inline options, separate answer keys,
                      separate explanations, and scanned PDFs automatically.
                    </p>
                  </div>

                  {/* Dropzone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      if (e.dataTransfer.files?.length) {
                        handleAddFiles(e.dataTransfer.files);
                      }
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    className={`rounded-xl border-2 border-dashed p-8 sm:p-10 text-center transition-colors cursor-pointer ${
                      isDragging
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".txt,.doc,.docx,.pdf"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          handleAddFiles(e.target.files);
                        }
                        e.target.value = '';
                      }}
                    />
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--accent-primary)]">
                      <Upload className="h-6 w-6" />
                    </div>
                    <p className="mt-4 text-sm font-bold text-[var(--text-primary)]">
                      Drop question bank files here, or click to browse
                    </p>
                    <p className="mt-1.5 font-mono text-xs text-[var(--text-muted)]">
                      .TXT · .DOC · .DOCX · .PDF (max 25 MB per file)
                    </p>
                  </div>

                  {uploadError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-xs text-[var(--status-danger)]"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{uploadError}</span>
                    </div>
                  )}

                  {/* Queued Files List */}
                  {queuedFiles.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold uppercase tracking-wider text-[var(--text-muted)] tabular-nums">
                          Queued Files ({queuedFiles.length}/{MAX_FILES})
                        </span>
                        <button
                          type="button"
                          disabled={isExtracting}
                          onClick={() => setQueuedFiles([])}
                          className="text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--status-danger)] disabled:opacity-40 cursor-pointer"
                        >
                          Clear all
                        </button>
                      </div>

                      <div className="divide-y divide-[var(--border-muted)] rounded-lg border border-[var(--border-muted)] bg-[var(--bg-surface-2)]">
                        {queuedFiles.map((file, idx) => {
                          const ext = getFileExtension(file.name).replace('.', '').toUpperCase();
                          return (
                            <div
                              key={`${file.name}-${file.size}-${idx}`}
                              className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <FileText className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                    {file.name}
                                  </p>
                                  <p className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                                    {ext} · {formatFileSize(file.size)}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={isExtracting}
                                onClick={() => handleRemoveQueuedFile(idx)}
                                aria-label={`Remove ${file.name}`}
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] disabled:opacity-40 cursor-pointer"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Upload & Extraction Progress Bar */}
                  {isExtracting && (
                    <div className="rounded-lg border border-[var(--border-strong)] bg-[var(--accent-primary-soft)] p-4 space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" />
                          <span>{extractPhaseLabel || 'Processing documents...'}</span>
                        </span>
                        <span className="font-mono tabular-nums text-[var(--accent-primary)]">
                          {uploadPercent}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                        <div
                          className="h-full bg-[var(--accent-primary)] transition-all duration-300"
                          style={{ width: `${Math.max(8, uploadPercent)}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Action Footer */}
                  <div className="mt-auto pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-[var(--border-muted)]">
                    <p className="text-xs text-[var(--text-muted)]">
                      No questions are saved until you review and confirm in Step 02.
                    </p>
                    <button
                      type="button"
                      disabled={queuedFiles.length === 0 || isExtracting}
                      onClick={() => void handleExtractDocuments()}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg theme-btn-primary px-5 py-2.5 text-sm whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
                    >
                      {isExtracting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Extracting...</span>
                        </>
                      ) : (
                        <>
                          <span>Extract & Preview Questions</span>
                          <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* --------------------------------------------------------------- */}
          {/* STAGE 2: MANDATORY EDITABLE PREVIEW & VALIDATION WORKBENCH      */}
          {/* --------------------------------------------------------------- */}
          {stage === 'preview' && (
            <div className="space-y-5 pb-24">
              {/* Target Mapping & File Reports Summary */}
              <div className="rounded-xl theme-card p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                      IMPORT REVIEW · {selectedCategory} · {selectedModuleCode}
                      {selectedSubmodule ? ` · ${selectedSubmodule}` : ''}
                    </p>
                    <h2 className="mt-0.5 text-base font-extrabold text-[var(--text-primary)]">
                      Destination:{' '}
                      {effectiveTargetBank?.title || newBankTitle.trim() || suggestedNewBankTitle}{' '}
                      <span className="font-mono text-xs font-semibold text-[var(--text-muted)]">
                        ({targetScope === 'global' ? 'Common Bank' : 'Private Bank'})
                      </span>
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetWorkflow}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg theme-btn-outline px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Start Over</span>
                  </button>
                </div>

                {/* Per-File Extraction Reports */}
                {fileReports.length > 0 && (
                  <div className="divide-y divide-[var(--border-muted)] rounded-lg border border-[var(--border-muted)] bg-[var(--bg-surface-2)]">
                    {fileReports.map((rep) => {
                      const isExpanded = Boolean(expandedUnparsedFiles[rep.fileName]);
                      return (
                        <div key={rep.fileName} className="px-4 py-3 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                              <span className="font-semibold text-[var(--text-primary)] truncate">
                                {rep.fileName}
                              </span>
                              <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                                {rep.format.toUpperCase()} · {formatFileSize(rep.fileSize)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                              <span className="font-bold text-[var(--accent-primary)]">
                                {rep.extractedCount} MCQs extracted
                              </span>
                              {rep.usedScannedFallback && (
                                <span className="text-[var(--accent-secondary)]">
                                  Scanned PDF text recognized
                                </span>
                              )}
                              {rep.unparsedBlocksCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedUnparsedFiles((prev) => ({
                                      ...prev,
                                      [rep.fileName]: !prev[rep.fileName],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 text-[var(--accent-secondary)] hover:underline cursor-pointer"
                                >
                                  <span>{rep.unparsedBlocksCount} unparsed block(s)</span>
                                  {isExpanded ? (
                                    <ChevronUp className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>

                          {rep.error && (
                            <p className="text-[var(--status-danger)] font-medium">
                              Error: {rep.error}
                            </p>
                          )}

                          {rep.warnings.length > 0 && (
                            <div className="text-[var(--text-muted)] space-y-0.5">
                              {rep.warnings.map((w, idx) => (
                                <p key={idx}>Notice: {w}</p>
                              ))}
                            </div>
                          )}

                          {isExpanded && rep.unparsedSample && (
                            <pre className="mt-2 max-h-40 overflow-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 font-mono text-[11px] text-[var(--text-secondary)] whitespace-pre-wrap">
                              {rep.unparsedSample}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Flat Hairline KPI Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-xl theme-card p-4">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Total Detected
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    {reviewMetrics.total}
                  </p>
                </div>
                <div className="rounded-xl theme-card p-4">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Valid Ready
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[var(--status-success)] tabular-nums">
                    {reviewMetrics.validCount}
                  </p>
                </div>
                <div className="rounded-xl theme-card p-4">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Needs Fix
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[var(--accent-secondary)] tabular-nums">
                    {reviewMetrics.needsFixCount}
                  </p>
                </div>
                <div className="rounded-xl theme-card p-4">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Duplicates
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[var(--status-danger)] tabular-nums">
                    {reviewMetrics.duplicateCount}
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1 rounded-xl theme-card p-4">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Approved
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[var(--accent-primary)] tabular-nums">
                    {reviewMetrics.approvedCount}
                  </p>
                </div>
              </div>

              {/* Filter + Search + Bulk Action Bar */}
              <div className="rounded-xl theme-card p-4 space-y-3">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: `All (${reviewMetrics.total})` },
                        { id: 'valid', label: `Valid (${reviewMetrics.validCount})` },
                        { id: 'needs_fix', label: `Needs Fix (${reviewMetrics.needsFixCount})` },
                        { id: 'duplicates', label: `Duplicates (${reviewMetrics.duplicateCount})` },
                        { id: 'rejected', label: `Rejected (${reviewMetrics.rejectedCount})` },
                        { id: 'approved', label: `Approved (${reviewMetrics.approvedCount})` },
                      ] as Array<{ id: ReviewFilter; label: string }>
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          setReviewFilter(f.id);
                          setCurrentPage(1);
                        }}
                        className={`min-h-[36px] rounded-md px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer transition-colors tabular-nums ${
                          reviewFilter === f.id
                            ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                            : 'bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={reviewMetrics.validCount === 0}
                      onClick={handleApproveAllValid}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg theme-btn-primary px-3.5 py-2 text-xs whitespace-nowrap disabled:opacity-40 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Approve All Valid</span>
                    </button>
                    {reviewMetrics.duplicateCount > 0 && (
                      <button
                        type="button"
                        onClick={handleSkipAllDuplicates}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg theme-btn-outline px-3 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Skip All Duplicates</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={reviewSearch}
                    onChange={(e) => {
                      setReviewSearch(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder="Filter extracted questions by stem, option, question number, or source filename..."
                    className="w-full min-h-[40px] rounded-lg theme-input pl-10 pr-4 py-2 text-xs"
                  />
                </div>
              </div>

              {/* Extracted Editable Question List */}
              {items.length === 0 ? (
                <div className="rounded-xl theme-card p-10 text-center space-y-3">
                  <AlertTriangle className="mx-auto h-8 w-8 text-[var(--accent-secondary)]" />
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    No multiple-choice questions were recognized
                  </h3>
                  <p className="mx-auto max-w-lg text-xs leading-relaxed text-[var(--text-muted)]">
                    Review the file report above for errors or unparsed content blocks. Ensure each
                    question includes at least two labeled options (A/B/C/D or 1/2/3/4).
                  </p>
                  <button
                    type="button"
                    onClick={handleResetWorkflow}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-lg theme-btn-primary px-4 py-2 text-xs cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Upload Different Files</span>
                  </button>
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="rounded-xl theme-card p-8 text-center text-xs text-[var(--text-muted)]">
                  No extracted questions match the active filter or search term.
                </div>
              ) : (
                <div className="space-y-4">
                  {pageItems.map((item, pageIdx) => {
                    const globalNumber = (safePage - 1) * PAGE_SIZE + pageIdx + 1;
                    const approvable = canApproveItem(item);
                    const dupExpanded = Boolean(expandedDuplicateIds[item.tempId]);

                    const statusColor =
                      item.reviewDecision === 'approved'
                        ? 'text-[var(--status-success)]'
                        : item.validationStatus === 'rejected' || item.reviewDecision === 'rejected'
                        ? 'text-[var(--status-danger)]'
                        : item.validationStatus === 'valid'
                        ? 'text-[var(--accent-primary)]'
                        : 'text-[var(--accent-secondary)]';

                    const statusLabel =
                      item.reviewDecision === 'approved'
                        ? 'Approved'
                        : item.reviewDecision === 'rejected'
                        ? 'Rejected'
                        : item.validationStatus === 'valid'
                        ? 'Valid'
                        : item.validationStatus === 'duplicate'
                        ? 'Duplicate'
                        : item.validationStatus === 'incomplete'
                        ? 'Incomplete'
                        : item.validationStatus === 'warning'
                        ? 'Warning'
                        : 'Rejected';

                    return (
                      <article
                        key={item.tempId}
                        className={`rounded-xl theme-card p-4 sm:p-5 space-y-4 transition-colors ${
                          item.reviewDecision === 'approved'
                            ? 'border-[var(--status-success-border)]'
                            : item.reviewDecision === 'rejected'
                            ? 'opacity-70'
                            : ''
                        }`}
                      >
                        {/* Top Metadata & Decision Controls */}
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[var(--border-muted)] pb-3">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[var(--text-muted)] tabular-nums">
                            <span className="font-bold text-[var(--accent-primary)]">
                              #{globalNumber}
                            </span>
                            {item.questionNumber && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Q.{item.questionNumber}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[220px]">{item.sourceDocument}</span>
                            {item.sourcePage !== null && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Page {item.sourcePage}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className={`font-bold uppercase ${statusColor}`}>
                              {statusLabel}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={!approvable}
                              onClick={() => handleSetItemDecision(item.tempId, 'approved')}
                              title={
                                approvable
                                  ? 'Approve question for import'
                                  : 'Resolve missing fields, answer key, or duplicate conflict first'
                              }
                              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                                item.reviewDecision === 'approved'
                                  ? 'bg-[var(--status-success)] text-white'
                                  : 'border border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)]'
                              }`}
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>
                                {item.reviewDecision === 'approved' ? 'Approved' : 'Approve'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSetItemDecision(item.tempId, 'rejected')}
                              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                                item.reviewDecision === 'rejected'
                                  ? 'bg-[var(--status-danger)] text-white'
                                  : 'border border-[var(--border-muted)] text-[var(--text-muted)] hover:border-[var(--status-danger-border)] hover:text-[var(--status-danger)]'
                              }`}
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>
                                {item.reviewDecision === 'rejected' ? 'Rejected' : 'Reject'}
                              </span>
                            </button>
                          </div>
                        </div>

                        {/* Validation Errors & Warnings */}
                        {(item.validationErrors.length > 0 ||
                          item.validationWarnings.length > 0) && (
                          <div className="space-y-1.5 text-xs">
                            {item.validationErrors.map((errMsg, i) => (
                              <div
                                key={`err-${i}`}
                                className="flex items-start gap-2 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-[var(--status-danger)]"
                              >
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                <span>
                                  {errMsg}
                                  {item.rawAnswerText && item.correctIndex === null
                                    ? ` (Detected raw answer key: "${item.rawAnswerText}")`
                                    : ''}
                                </span>
                              </div>
                            ))}
                            {item.validationWarnings.map((warnMsg, i) => (
                              <div
                                key={`warn-${i}`}
                                className="flex items-start gap-2 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 text-[var(--accent-secondary)]"
                              >
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                <span>{warnMsg}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Duplicate Conflict Banner */}
                        {item.duplicateKind !== 'none' && (
                          <div className="rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] p-3.5 space-y-3 text-xs">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                              <div className="space-y-0.5">
                                <p className="font-bold text-[var(--accent-secondary)]">
                                  100% Exact Duplicate Detected
                                </p>
                                <p className="text-[var(--text-secondary)]">
                                  Matches an entry in{' '}
                                  {item.duplicateMatchSource === 'existing_bank'
                                    ? 'the existing Question Bank'
                                    : 'earlier in this import batch'}
                                  . Existing questions are never overwritten automatically.
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateAction(item.tempId, 'skip')}
                                  className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                                    item.duplicateAction === 'skip'
                                      ? 'bg-[var(--status-danger)] text-white'
                                      : 'theme-btn-outline'
                                  }`}
                                >
                                  Skip Duplicate
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDuplicateAction(item.tempId, 'import_anyway')
                                  }
                                  className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                                    item.duplicateAction === 'import_anyway'
                                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                                      : 'theme-btn-outline'
                                  }`}
                                >
                                  Import Anyway
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedDuplicateIds((prev) => ({
                                      ...prev,
                                      [item.tempId]: !prev[item.tempId],
                                    }))
                                  }
                                  className="min-h-[34px] rounded-md theme-btn-outline px-2.5 py-1 text-xs font-semibold cursor-pointer"
                                >
                                  {dupExpanded ? 'Hide Match' : 'Review Duplicate'}
                                </button>
                              </div>
                            </div>

                            {dupExpanded && item.duplicateMatchStem && (
                              <div className="grid gap-3 sm:grid-cols-2 border-t border-[var(--border-muted)] pt-3">
                                <div className="rounded-md border border-[var(--border-muted)] bg-[var(--bg-surface)] p-3">
                                  <p className="font-mono text-[10px] font-bold uppercase text-[var(--accent-primary)]">
                                    Incoming Question
                                  </p>
                                  <p className="mt-1 text-xs font-medium text-[var(--text-primary)]">
                                    {item.stem}
                                  </p>
                                </div>
                                <div className="rounded-md border border-[var(--border-muted)] bg-[var(--bg-surface)] p-3">
                                  <p className="font-mono text-[10px] font-bold uppercase text-[var(--accent-secondary)]">
                                    Existing Matched Question
                                  </p>
                                  <p className="mt-1 text-xs font-medium text-[var(--text-primary)]">
                                    {item.duplicateMatchStem}
                                  </p>
                                  {item.duplicateMatchOptions &&
                                    item.duplicateMatchOptions.length > 0 && (
                                      <ul className="mt-1.5 space-y-0.5 text-[11px] text-[var(--text-muted)]">
                                        {item.duplicateMatchOptions.map((mo, idx) => (
                                          <li key={idx}>
                                            {OPTION_LABELS[idx] || idx + 1}. {mo}
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Editable Question Stem */}
                        <div>
                          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                            Question Statement
                          </label>
                          <textarea
                            rows={2}
                            maxLength={SCHEMA_LIMITS.STEM_MAX}
                            value={item.stem}
                            onChange={(e) =>
                              updateItem(item.tempId, (prev) => ({ ...prev, stem: e.target.value }))
                            }
                            placeholder="Enter question statement..."
                            className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-sm font-medium leading-relaxed"
                          />
                        </div>

                        {/* Editable Options A-D + Explicit Correct Answer Selector */}
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                              Options & Correct Answer Selector
                            </span>
                            <span
                              className={`font-mono text-[11px] font-bold ${
                                item.correctIndex === null
                                  ? 'text-[var(--status-danger)]'
                                  : 'text-[var(--status-success)]'
                              }`}
                            >
                              {item.correctIndex === null
                                ? 'Correct Answer: NOT SET (manual selection required)'
                                : `Correct Answer: Option ${OPTION_LABELS[item.correctIndex]}`}
                            </span>
                          </div>

                          <div className="grid gap-2 sm:grid-cols-2">
                            {OPTION_LABELS.map((label, optIdx) => {
                              const isSelected = item.correctIndex === optIdx;
                              return (
                                <div
                                  key={label}
                                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 ${
                                    isSelected
                                      ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)]'
                                      : 'border-[var(--border-muted)] bg-[var(--bg-surface-2)]'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateItem(item.tempId, (prev) => ({
                                        ...prev,
                                        correctIndex: optIdx,
                                      }))
                                    }
                                    aria-label={`Set Option ${label} as correct answer`}
                                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md font-mono text-xs font-bold cursor-pointer transition-colors ${
                                      isSelected
                                        ? 'bg-[var(--status-success)] text-white'
                                        : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
                                    }`}
                                  >
                                    {label}
                                  </button>
                                  <input
                                    type="text"
                                    maxLength={SCHEMA_LIMITS.OPTION_MAX}
                                    value={item.options[optIdx] || ''}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      updateItem(item.tempId, (prev) => {
                                        const nextOpts = [...prev.options];
                                        while (nextOpts.length < 4) nextOpts.push('');
                                        nextOpts[optIdx] = val;
                                        return { ...prev, options: nextOpts };
                                      });
                                    }}
                                    placeholder={`Option ${label}`}
                                    className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-primary)] focus:outline-none"
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Extra Options (>4) Manual Review Box — Never Silently Discarded */}
                        {item.extraOptions.length > 0 && (
                          <div className="rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] p-3 space-y-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-[var(--accent-secondary)]">
                                Extra Options Detected Beyond Option D (Preserved for Manual Review)
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDismissExtraOptions(item.tempId)}
                                className="rounded-md theme-btn-outline px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                              >
                                Mark Reviewed & Clear Extra
                              </button>
                            </div>
                            <ul className="space-y-1 font-mono text-[11px] text-[var(--text-primary)]">
                              {item.extraOptions.map((extra, exIdx) => (
                                <li key={exIdx}>
                                  Option {String.fromCharCode(69 + exIdx)}: {extra}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Editable Explanation (Optional) */}
                        <div>
                          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                            Explanation (Optional — missing explanation allowed)
                          </label>
                          <textarea
                            rows={2}
                            maxLength={SCHEMA_LIMITS.EXPLANATION_MAX}
                            value={item.explanation}
                            onChange={(e) =>
                              updateItem(item.tempId, (prev) => ({
                                ...prev,
                                explanation: e.target.value,
                              }))
                            }
                            placeholder="Add or edit reference explanation if available..."
                            className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-xs leading-relaxed"
                          />
                        </div>
                      </article>
                    );
                  })}

                  {/* Pagination Controls */}
                  {totalPages > 1 && (
                    <div className="flex items-center justify-between rounded-xl theme-card px-4 py-3 text-xs">
                      <span className="font-mono text-[var(--text-muted)] tabular-nums">
                        Showing {(safePage - 1) * PAGE_SIZE + 1}–
                        {Math.min(safePage * PAGE_SIZE, filteredItems.length)} of{' '}
                        {filteredItems.length}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg theme-btn-outline px-3 py-1.5 font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                          <span>Prev</span>
                        </button>
                        <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
                          {safePage} / {totalPages}
                        </span>
                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg theme-btn-outline px-3 py-1.5 font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          <span>Next</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Sticky Bottom Import Confirmation Bar */}
              {items.length > 0 && (
                <div className="sticky bottom-16 md:bottom-4 z-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 backdrop-blur-md p-4 shadow-xl space-y-3">
                  {commitError && (
                    <p className="text-xs font-medium text-[var(--status-danger)]" role="alert">
                      {commitError}
                    </p>
                  )}

                  {isCommitting && commitProgress.total > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="text-[var(--text-secondary)]">
                          Saving questions to {targetScope === 'global' ? 'Common Bank' : 'Private Bank'}...
                        </span>
                        <span className="font-bold text-[var(--accent-primary)] tabular-nums">
                          {commitProgress.saved} / {commitProgress.total}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-2)]">
                        <div
                          className="h-full bg-[var(--accent-primary)] transition-all duration-200"
                          style={{
                            width: `${Math.round(
                              (commitProgress.saved / Math.max(1, commitProgress.total)) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                      <strong className="font-mono text-[var(--accent-primary)]">
                        {reviewMetrics.approvedCount}
                      </strong>{' '}
                      of {reviewMetrics.total} questions approved for{' '}
                      <strong className="text-[var(--text-primary)]">
                        {effectiveTargetBank?.title || newBankTitle.trim() || suggestedNewBankTitle}
                      </strong>
                    </div>

                    <button
                      type="button"
                      disabled={reviewMetrics.approvedCount === 0 || isCommitting}
                      onClick={() => void handleConfirmImport()}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg theme-btn-primary px-5 py-2.5 text-sm whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
                    >
                      {isCommitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Importing...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          <span>
                            Confirm & Import {reviewMetrics.approvedCount} Approved Question
                            {reviewMetrics.approvedCount === 1 ? '' : 's'}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* --------------------------------------------------------------- */}
          {/* STAGE 3: IMPORT COMPLETE SUMMARY                                */}
          {/* --------------------------------------------------------------- */}
          {stage === 'complete' && completedSummary && (
            <div className="mx-auto max-w-2xl rounded-xl theme-card p-6 sm:p-8 space-y-6">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)]">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <p className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--status-success)]">
                    IMPORT COMPLETED
                  </p>
                  <h2 className="mt-1 text-xl font-extrabold text-[var(--text-primary)]">
                    {completedSummary.importedCount} Questions Added to {completedSummary.bankTitle}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    {completedSummary.category} · {completedSummary.moduleCode}
                    {completedSummary.submodule ? ` · ${completedSummary.submodule}` : ''} ·{' '}
                    {completedSummary.bankScope === 'global'
                      ? 'Shared Common Question Bank'
                      : 'Private Question Bank'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 border-y border-[var(--border-muted)] py-4">
                <div>
                  <p className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    Detected
                  </p>
                  <p className="mt-1 font-mono text-xl font-bold text-[var(--text-primary)] tabular-nums">
                    {completedSummary.totalDetected}
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    Imported
                  </p>
                  <p className="mt-1 font-mono text-xl font-bold text-[var(--status-success)] tabular-nums">
                    {completedSummary.importedCount}
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    Duplicates Flagged
                  </p>
                  <p className="mt-1 font-mono text-xl font-bold text-[var(--accent-secondary)] tabular-nums">
                    {completedSummary.duplicateCount}
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    Skipped / Rejected
                  </p>
                  <p className="mt-1 font-mono text-xl font-bold text-[var(--text-muted)] tabular-nums">
                    {completedSummary.skippedCount}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenBank(completedSummary.bankId)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg theme-btn-primary px-5 py-2.5 text-sm whitespace-nowrap cursor-pointer"
                >
                  <BookOpen className="h-4 w-4" />
                  <span>Open Question Bank</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetWorkflow}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg theme-btn-outline px-4 py-2.5 text-sm font-semibold whitespace-nowrap cursor-pointer"
                >
                  <FileUp className="h-4 w-4" />
                  <span>Import More Documents</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('history')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg theme-btn-outline px-4 py-2.5 text-sm font-semibold whitespace-nowrap cursor-pointer"
                >
                  <History className="h-4 w-4" />
                  <span>View Import History</span>
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* =================================================================== */}
      {/* TAB B: IMPORT HISTORY & AUDIT LOG                                   */}
      {/* =================================================================== */}
      {viewMode === 'history' && (
        <section className="rounded-xl theme-card overflow-hidden">
          <div className="border-b border-[var(--border-muted)] bg-[var(--bg-surface-2)] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">Import History</h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Complete audit record of uploaded files, CAR-66 assignments, counts, and error
                reports.
              </p>
            </div>
            <span className="font-mono text-xs font-bold text-[var(--accent-primary)] tabular-nums">
              {importBatches.length} batch{importBatches.length === 1 ? '' : 'es'}
            </span>
          </div>

          {importBatches.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Clock className="mx-auto h-7 w-7 text-[var(--text-muted)]" />
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                No import batches recorded yet
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Uploaded TXT, DOC, DOCX, and PDF question banks will appear here with full audit
                counts.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-muted)]">
              {importBatches.map((batch) => {
                const showErrors = Boolean(expandedBatchErrors[batch.id]);
                const statusColor =
                  batch.status === 'completed'
                    ? 'text-[var(--status-success)]'
                    : batch.status === 'partial'
                    ? 'text-[var(--accent-secondary)]'
                    : 'text-[var(--status-danger)]';

                return (
                  <div key={batch.id} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-[var(--text-primary)]">
                            {batch.fileNames.join(', ')}
                          </span>
                          <span aria-hidden="true" className="text-[var(--text-muted)]">
                            ·
                          </span>
                          <span className={`font-mono font-bold uppercase ${statusColor}`}>
                            {batch.status}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-[var(--text-muted)]">
                          <span>{batch.category}</span>
                          <span aria-hidden="true" className="mx-1.5">
                            ·
                          </span>
                          <span>{batch.moduleCode}</span>
                          {batch.submodule && (
                            <>
                              <span aria-hidden="true" className="mx-1.5">
                                ·
                              </span>
                              <span>{batch.submodule}</span>
                            </>
                          )}
                          <span aria-hidden="true" className="mx-1.5">
                            ·
                          </span>
                          <span>
                            {batch.bankScope === 'global' ? 'Common Bank' : 'Private Bank'}:{' '}
                            {batch.targetBankTitle}
                          </span>
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Uploaded by {batch.uploadedByName}
                          {batch.uploadedByEmail ? ` (${batch.uploadedByEmail})` : ''} ·{' '}
                          {formatShortDate(batch.createdAt)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums shrink-0">
                        <span className="text-[var(--text-secondary)]">
                          Detected: <strong>{batch.totalDetected}</strong>
                        </span>
                        <span className="text-[var(--status-success)]">
                          Imported: <strong>{batch.importedCount}</strong>
                        </span>
                        <span className="text-[var(--accent-secondary)]">
                          Duplicates: <strong>{batch.duplicateCount}</strong>
                        </span>
                        <span className="text-[var(--text-muted)]">
                          Rejected: <strong>{batch.rejectedCount}</strong>
                        </span>
                      </div>
                    </div>

                    {batch.errors.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBatchErrors((prev) => ({
                              ...prev,
                              [batch.id]: !prev[batch.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-[var(--status-danger)] hover:underline cursor-pointer"
                        >
                          <span>
                            {showErrors ? 'Hide' : 'View'} Error Report ({batch.errors.length})
                          </span>
                          {showErrors ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                        {showErrors && (
                          <div className="mt-2 space-y-1 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3 text-xs text-[var(--status-danger)]">
                            {batch.errors.map((e, idx) => (
                              <p key={idx}>
                                <strong>{e.fileName}:</strong> {e.message}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
