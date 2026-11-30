export type LicenseCategory = 'B1.1' | 'B1.2' | 'B1.3' | 'B1.4' | 'B2' | 'A1' | 'A3';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type ExamMode = 'bank' | 'bookmarks' | 'incorrect' | 'spaced';
export type ExamStatus = 'in_progress' | 'completed';
export type SRSResult = 'correct' | 'incorrect' | 'skipped';
export type ThemeMode = 'cyber' | 'dark' | 'light';
export type UserRole = 'student' | 'admin';
export type AccountStatus = 'active' | 'inactive' | 'blocked' | 'revoked';
export type QuestionEngineSource = 'manual' | 'document_import' | 'gemini_ocr' | 'openai';
export type ExplanationSource = 'source' | 'web' | 'ai' | 'none';
export type ExamFeedbackMode = 'instant' | 'timed_exam';
export type BankScope = 'private' | 'global';
export type ApprovalStatus = 'draft' | 'pending_review' | 'approved' | 'rejected';
export type SourceVerificationStatus = 'verified' | 'unverified' | 'unavailable';

export type WorkspaceTab =
  | 'dashboard'
  | 'banks'
  | 'import'
  | 'exam'
  | 'bookmarks'
  | 'analytics';

export const SCHEMA_LIMITS = {
  DISPLAY_NAME_MAX: 120,
  BANK_TITLE_MAX: 160,
  MODULE_CODE_MAX: 32,
  CATEGORY_MAX: 32,
  DESCRIPTION_MAX: 500,
  STEM_MAX: 1500,
  OPTION_MAX: 400,
  EXPLANATION_MAX: 2000,
  SOURCE_REF_MAX: 240,
  SOURCE_URL_MAX: 500,
  KEY_POINT_MAX: 240,
  TOPIC_MAX: 120,
  SUBMODULE_MAX: 120,
  SESSION_TITLE_MAX: 160,
  MAX_SESSION_QUESTIONS: 500,
  MAX_DURATION_SECONDS: 28800,
  DRIVE_FILE_ID_MAX: 200,
  DRIVE_NAME_MAX: 240,
  DRIVE_MIME_MAX: 160,
  DRIVE_LINK_MAX: 500,
} as const;

export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export interface UserPermissions {
  canUseAI: boolean;
  canImportOCR: boolean;
  canCreateBanks: boolean;
}

export const DEFAULT_USER_PERMISSIONS: UserPermissions = {
  canUseAI: true,
  canImportOCR: true,
  canCreateBanks: true,
};

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  targetCategory: LicenseCategory;
  role: UserRole;
  status: AccountStatus;
  themePreference: ThemeMode;
  permissions: UserPermissions;
  lastLoginAt?: number;
  createdByAdmin?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface SRSCard {
  userId: string;
  questionId: string;
  bankId: string;
  attempts: number;
  correctCount: number;
  incorrectCount: number;
  streak: number;
  easeFactor: number;
  intervalDays: number;
  lastResult: SRSResult;
  nextReviewAt: number;
  lastReviewedAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface QuestionBank {
  id: string;
  userId: string;
  title: string;
  moduleCode: string;
  category: string;
  description: string;
  questionCount: number;
  scope?: BankScope;
  createdAt: number;
  updatedAt: number;
}

export interface Question {
  id: string;
  userId: string;
  bankId: string;
  bankScope?: BankScope;
  stem: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  explanationSource?: ExplanationSource;
  sourceReference?: string;
  sourceUrl?: string;
  keyPoints?: string[];
  topic: string;
  category?: string;
  moduleCode?: string;
  submodule?: string;
  generatedBy?: QuestionEngineSource;
  importBatchId?: string;
  sourceDocument?: string;
  sourceFilename?: string;
  sourceQuestionNumber?: string;
  sourcePage?: number | null;
  supportingText?: string;
  verificationStatus?: SourceVerificationStatus;
  approvalStatus?: ApprovalStatus;
  contentHash?: string;
  difficulty: Difficulty;
  bookmarked: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ParsedQuestionDraft {
  tempId: string;
  stem: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  explanationSource?: ExplanationSource;
  sourceReference?: string;
  sourceUrl?: string;
  keyPoints?: string[];
  topic: string;
  category?: string;
  moduleCode?: string;
  submodule?: string;
  generatedBy?: QuestionEngineSource;
  importBatchId?: string;
  sourceDocument?: string;
  sourceFilename?: string;
  sourceQuestionNumber?: string;
  sourcePage?: number | null;
  supportingText?: string;
  verificationStatus?: SourceVerificationStatus;
  approvalStatus?: ApprovalStatus;
  contentHash?: string;
  difficulty: Difficulty;
}

export type ImportValidationStatus =
  | 'valid'
  | 'incomplete'
  | 'warning'
  | 'duplicate'
  | 'rejected';

export type ImportDuplicateKind = 'none' | 'exact' | 'normalized' | 'similar';
export type ImportDuplicateAction = 'skip' | 'import_anyway';

export interface ExtractedImportQuestion {
  tempId: string;
  questionNumber: string;
  stem: string;
  options: string[];
  extraOptions: string[];
  correctIndex: number | null;
  rawAnswerText: string;
  explanation: string;
  sourceDocument: string;
  sourcePage: number | null;
  category: LicenseCategory;
  moduleCode: string;
  submodule: string;
  validationStatus: ImportValidationStatus;
  validationErrors: string[];
  validationWarnings: string[];
  duplicateKind: ImportDuplicateKind;
  duplicateMatchStem?: string;
  duplicateMatchOptions?: string[];
  duplicateMatchSource?: 'existing_bank' | 'current_batch';
  similarityScore?: number;
  duplicateAction: ImportDuplicateAction;
  reviewDecision: 'pending' | 'approved' | 'rejected';
  contentHash: string;
}

export interface ImportFileReport {
  fileName: string;
  fileSize: number;
  format: 'txt' | 'doc' | 'docx' | 'pdf' | 'unknown';
  extractedCount: number;
  usedScannedFallback: boolean;
  warnings: string[];
  error?: string;
  unparsedBlocksCount: number;
  unparsedSample?: string;
}

export interface ImportBatchError {
  fileName: string;
  message: string;
}

export interface ImportBatchRecord {
  id: string;
  userId: string;
  uploadedByName: string;
  uploadedByEmail: string;
  targetBankId: string;
  targetBankTitle: string;
  bankScope: BankScope;
  fileNames: string[];
  fileSizes: number[];
  category: string;
  moduleCode: string;
  submodule: string;
  totalDetected: number;
  importedCount: number;
  rejectedCount: number;
  duplicateCount: number;
  skippedCount: number;
  status: 'completed' | 'partial' | 'failed';
  errors: ImportBatchError[];
  createdAt: number;
}

export interface ResolvedExplanation {
  explanation: string;
  explanationSource: ExplanationSource;
  sourceReference: string;
  sourceUrl: string;
  keyPoints: string[];
  cached?: boolean;
}

export interface ExamSession {
  id: string;
  userId: string;
  bankId: string;
  title: string;
  moduleCode: string;
  mode: ExamMode;
  status: ExamStatus;
  timed: boolean;
  durationSeconds: number;
  remainingSeconds: number;
  passingPercent: number;
  negativeMarking: number;
  currentIndex: number;
  questionIds: string[];
  answers: Record<string, number>;
  questionTimes: Record<string, number>;
  prolongedQuestionIds: string[];
  flaggedIds: string[];
  scorePercent: number;
  correctCount: number;
  incorrectCount: number;
  skippedCount: number;
  passed: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ExamLaunchConfig {
  mode: ExamMode;
  bankId: string;
  title: string;
  moduleCode: string;
  questionCount: number;
  timed: boolean;
  durationMinutes: number;
  passingPercent: number;
  negativeMarking: number;
  shuffleQuestions: boolean;
}

export interface DriveSourceMapping {
  id: string;
  userId: string;
  moduleCode: string;
  driveFileId: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  webViewLink: string;
  createdAt: number;
  updatedAt: number;
}

export interface DriveBrowseItem {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  modifiedTime: string;
  size: number;
  webViewLink: string;
}

export type VerificationSourceStatus =
  | 'drive_verified'
  | 'drive_conflict'
  | 'external_fallback';

export type VerificationAnswerVerdict = 'confirmed' | 'conflict' | 'clarified';

export interface VerificationCitation {
  fileName: string;
  sectionOrPage: string;
  quote: string;
  url?: string;
}

export interface VerificationChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  sourceStatus?: VerificationSourceStatus;
  answerVerdict?: VerificationAnswerVerdict;
  citations?: VerificationCitation[];
  keyTakeaways?: string[];
  checkedFiles?: string[];
  foundInDrive?: boolean;
  error?: boolean;
}

export interface VerificationTargetQuestion {
  question: Question;
  moduleCode: string;
  selectedIndex?: number;
  sourceView: 'exam' | 'review' | 'bookmarks' | 'banks';
}
