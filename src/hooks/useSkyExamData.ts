import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  captureGoogleDriveTokenFromResult,
  clearDriveAccessToken,
  connectGoogleDriveWithPopup,
  db,
  getDriveAccessToken,
  googleProvider,
  handleFirestoreError,
  OperationType,
  subscribeDriveAccessToken,
} from '../lib/firebase';
import { STARTER_BANKS } from '../data/starterBanks';
import {
  computeNextSRSCard,
  mergeSRSWithSessionHistory,
} from '../lib/spacedRepetition';
import { computeContentHash, isSafeHttpUrl } from '../lib/questionUtils';
import {
  DEFAULT_USER_PERMISSIONS,
  SCHEMA_LIMITS,
  type AccountStatus,
  type ApprovalStatus,
  type BankScope,
  type Difficulty,
  type DriveSourceMapping,
  type ExamLaunchConfig,
  type ExamSession,
  type ExplanationSource,
  type ImportBatchRecord,
  type LicenseCategory,
  type ParsedQuestionDraft,
  type Question,
  type QuestionBank,
  type QuestionEngineSource,
  type ResolvedExplanation,
  type SourceVerificationStatus,
  type SRSCard,
  type SRSResult,
  type ThemeMode,
  type UserPermissions,
  type UserProfile,
  type UserRole,
} from '../types';

const GUEST_STORAGE_KEY = 'skyexam_vicky_guest_v1';
const LOCAL_EXPL_CACHE_KEY = 'skyexam_expl_cache_v1';
const SUPER_ADMIN_EMAIL = 'iamvicky.vy@gmail.com';

interface GuestStore {
  banks: QuestionBank[];
  questions: Question[];
  sessions: ExamSession[];
  srsCards: Record<string, SRSCard>;
  driveSources: DriveSourceMapping[];
  importBatches: ImportBatchRecord[];
  targetCategory: LicenseCategory;
}

function generateSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (val && typeof val === 'object' && 'seconds' in val) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  return Date.now();
}

function clampString(val: string | undefined | null, max: number, fallback = ''): string {
  const trimmed = (val ?? '').trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, max);
}

function parsePermissions(raw: unknown): UserPermissions {
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    return {
      canUseAI: typeof obj.canUseAI === 'boolean' ? obj.canUseAI : true,
      canImportOCR: typeof obj.canImportOCR === 'boolean' ? obj.canImportOCR : true,
      canCreateBanks: typeof obj.canCreateBanks === 'boolean' ? obj.canCreateBanks : true,
    };
  }
  return { ...DEFAULT_USER_PERMISSIONS };
}

function buildStarterGuestStore(): GuestStore {
  const now = Date.now();
  const banks: QuestionBank[] = [];
  const questions: Question[] = [];

  STARTER_BANKS.forEach((tpl, idx) => {
    const bankId = `bank_${tpl.key}`;
    banks.push({
      id: bankId,
      userId: 'guest',
      title: tpl.title,
      moduleCode: tpl.moduleCode,
      category: tpl.category,
      description: tpl.description,
      questionCount: tpl.questions.length,
      createdAt: now - (STARTER_BANKS.length - idx) * 60000,
      updatedAt: now - (STARTER_BANKS.length - idx) * 60000,
    });
    tpl.questions.forEach((q, qIdx) => {
      questions.push({
        id: `q_${tpl.key}_${qIdx + 1}`,
        userId: 'guest',
        bankId,
        stem: q.stem,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        explanationSource: q.explanation ? 'source' : 'none',
        sourceReference: q.explanation ? 'CAR-66 Syllabus Reference' : '',
        sourceUrl: '',
        keyPoints: [],
        topic: q.topic,
        submodule: q.topic,
        generatedBy: 'manual',
        contentHash: computeContentHash(q.stem),
        difficulty: q.difficulty,
        bookmarked: idx === 0 && qIdx === 0,
        createdAt: now - qIdx * 1000,
        updatedAt: now - qIdx * 1000,
      });
    });
  });

  return {
    banks,
    questions,
    sessions: [],
    srsCards: {},
    driveSources: [],
    importBatches: [],
    targetCategory: 'B1.1',
  };
}

function loadGuestStore(): GuestStore {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) {
      const initial = buildStarterGuestStore();
      localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<GuestStore>;
    if (!Array.isArray(parsed.banks) || !Array.isArray(parsed.questions)) {
      const initial = buildStarterGuestStore();
      localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    return {
      banks: parsed.banks,
      questions: parsed.questions,
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      srsCards:
        parsed.srsCards && typeof parsed.srsCards === 'object' ? parsed.srsCards : {},
      driveSources: Array.isArray(parsed.driveSources) ? parsed.driveSources : [],
      importBatches: Array.isArray(parsed.importBatches) ? parsed.importBatches : [],
      targetCategory: parsed.targetCategory || 'B1.1',
    };
  } catch {
    return buildStarterGuestStore();
  }
}

function readLocalExplCache(): Record<string, ResolvedExplanation> {
  try {
    const raw = localStorage.getItem(LOCAL_EXPL_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ResolvedExplanation>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalExplCache(hash: string, entry: ResolvedExplanation): void {
  try {
    const current = readLocalExplCache();
    current[hash] = entry;
    localStorage.setItem(LOCAL_EXPL_CACHE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

export function useSkyExamData() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isBackendVerifiedAdmin, setIsBackendVerifiedAdmin] = useState(false);
  const [adminCheckLoading, setAdminCheckLoading] = useState(false);

  const [cloudBanks, setCloudBanks] = useState<QuestionBank[]>([]);
  const [cloudQuestionsByBank, setCloudQuestionsByBank] = useState<Record<string, Question[]>>({});
  const [cloudSessions, setCloudSessions] = useState<ExamSession[]>([]);
  const [cloudSRSCards, setCloudSRSCards] = useState<Record<string, SRSCard>>({});
  const [cloudDriveSources, setCloudDriveSources] = useState<DriveSourceMapping[]>([]);
  const [cloudImportBatches, setCloudImportBatches] = useState<ImportBatchRecord[]>([]);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);

  const [driveAccessToken, setDriveAccessTokenState] = useState<string | null>(() =>
    getDriveAccessToken()
  );
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [driveAuthError, setDriveAuthError] = useState<string | null>(null);

  const [guestStore, setGuestStore] = useState<GuestStore>(() => loadGuestStore());

  const questionUnsubsRef = useRef<Record<string, () => void>>({});

  // Sync React state with strictly in-memory Drive OAuth access token
  useEffect(() => {
    return subscribeDriveAccessToken((token) => {
      setDriveAccessTokenState(token);
    });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(guestStore));
    } catch {
      // ignore quota failures in private browsing
    }
  }, [guestStore]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Backend Super Admin verification via Firebase ID Token
  const verifyAdminWithBackend = useCallback(async (firebaseUser: User | null): Promise<boolean> => {
    if (!firebaseUser) {
      setIsBackendVerifiedAdmin(false);
      return false;
    }
    setAdminCheckLoading(true);
    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await fetch('/api/admin/verify', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      const verified = res.ok;
      setIsBackendVerifiedAdmin(verified);
      return verified;
    } catch {
      setIsBackendVerifiedAdmin(false);
      return false;
    } finally {
      setAdminCheckLoading(false);
    }
  }, []);

  useEffect(() => {
    void verifyAdminWithBackend(user);
  }, [user, verifyAdminWithBackend]);

  // Ensure user profile & subscribe to cloud data when authenticated
  useEffect(() => {
    Object.values(questionUnsubsRef.current).forEach((fn) => fn());
    questionUnsubsRef.current = {};

    if (!user) {
      setProfile(null);
      setCloudBanks([]);
      setCloudQuestionsByBank({});
      setCloudSessions([]);
      setCloudSRSCards({});
      setCloudDriveSources([]);
      setCloudImportBatches([]);
      setCloudLoading(false);
      return;
    }

    setCloudLoading(true);
    const uid = user.uid;
    const isBootstrappedAdmin =
      (user.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && user.emailVerified;

    // 1. Live profile listener + auto-create / lastLoginAt update
    const profileRef = doc(db, 'users', uid);
    let lastLoginRecorded = false;

    const unsubProfile = onSnapshot(
      profileRef,
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          const parsedProfile: UserProfile = {
            uid: String(d.uid || uid),
            displayName: String(d.displayName || user.displayName || 'AME Candidate'),
            email: String(d.email || user.email || ''),
            targetCategory: (d.targetCategory as LicenseCategory) || 'B1.1',
            role: (d.role as UserRole) || (isBootstrappedAdmin ? 'admin' : 'student'),
            status: (d.status as AccountStatus) || 'active',
            themePreference:
              d.themePreference === 'light' ||
              d.themePreference === 'dark' ||
              d.themePreference === 'cyber'
                ? (d.themePreference as ThemeMode)
                : 'cyber',
            permissions: parsePermissions(d.permissions),
            lastLoginAt: typeof d.lastLoginAt === 'number' ? d.lastLoginAt : toMillis(d.updatedAt),
            createdByAdmin: Boolean(d.createdByAdmin),
            createdAt: toMillis(d.createdAt),
            updatedAt: toMillis(d.updatedAt),
          };
          setProfile(parsedProfile);

          // Record lastLoginAt once per sign-in if account is active
          if (!lastLoginRecorded && parsedProfile.status === 'active' && user.emailVerified) {
            lastLoginRecorded = true;
            void updateDoc(profileRef, {
              lastLoginAt: Date.now(),
              updatedAt: serverTimestamp(),
            }).catch(() => {
              // ignore transient write errors
            });
          }
        } else if (user.email && user.emailVerified) {
          const savedLocalTheme = (() => {
            try {
              const t = localStorage.getItem('skyexam_theme_v1');
              return t === 'light' || t === 'dark' || t === 'cyber' ? (t as ThemeMode) : 'cyber';
            } catch {
              return 'cyber' as ThemeMode;
            }
          })();

          const newProfilePayload = {
            uid,
            displayName: clampString(
              user.displayName || 'AME Candidate',
              SCHEMA_LIMITS.DISPLAY_NAME_MAX,
              'AME Candidate'
            ),
            email: clampString(user.email, 254, 'candidate@skyexam.app'),
            targetCategory: 'B1.1' as LicenseCategory,
            role: (isBootstrappedAdmin ? 'admin' : 'student') as UserRole,
            status: 'active' as AccountStatus,
            themePreference: savedLocalTheme,
            permissions: { ...DEFAULT_USER_PERMISSIONS },
            lastLoginAt: Date.now(),
            createdByAdmin: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          lastLoginRecorded = true;
          void setDoc(profileRef, newProfilePayload).catch((err) => {
            handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
          });
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
    );

    // 2. Subscribe to BOTH user's Private Banks and Shared Common Question Banks (scope == 'global')
    let privateBanksCache: QuestionBank[] = [];
    let globalBanksCache: QuestionBank[] = [];

    const parseBankDoc = (d: { id: string; data: () => Record<string, unknown> }): QuestionBank => {
      const data = d.data();
      return {
        id: d.id,
        userId: String(data.userId || ''),
        title: String(data.title || 'Untitled Bank'),
        moduleCode: String(data.moduleCode || 'M00'),
        category: String(data.category || 'All'),
        description: String(data.description || ''),
        questionCount: Number(data.questionCount || 0),
        scope: (data.scope === 'global' ? 'global' : 'private') as BankScope,
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
      };
    };

    const syncMergedBanks = () => {
      const byId = new Map<string, QuestionBank>();
      for (const b of globalBanksCache) byId.set(b.id, b);
      for (const b of privateBanksCache) byId.set(b.id, b);
      const merged = Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);

      setCloudBanks(merged);
      setCloudLoading(false);

      const activeBankIds = new Set(merged.map((b) => b.id));
      for (const existingId of Object.keys(questionUnsubsRef.current)) {
        if (!activeBankIds.has(existingId)) {
          questionUnsubsRef.current[existingId]();
          delete questionUnsubsRef.current[existingId];
          setCloudQuestionsByBank((prev) => {
            const next = { ...prev };
            delete next[existingId];
            return next;
          });
        }
      }

      for (const bank of merged) {
        if (!questionUnsubsRef.current[bank.id]) {
          const qPath = `banks/${bank.id}/questions`;
          const qQuery =
            bank.scope === 'global'
              ? collection(db, 'banks', bank.id, 'questions')
              : query(collection(db, 'banks', bank.id, 'questions'), where('userId', '==', uid));

          questionUnsubsRef.current[bank.id] = onSnapshot(
            qQuery,
            (qSnap) => {
              const bankQuestions: Question[] = qSnap.docs
                .map((qd) => {
                  const qdData = qd.data();
                  const stem = String(qdData.stem || '');
                  const explanation = String(qdData.explanation || '');
                  const explSource =
                    qdData.explanationSource === 'source' ||
                    qdData.explanationSource === 'web' ||
                    qdData.explanationSource === 'ai' ||
                    qdData.explanationSource === 'none'
                      ? (qdData.explanationSource as ExplanationSource)
                      : explanation
                      ? 'source'
                      : 'none';

                  return {
                    id: qd.id,
                    userId: String(qdData.userId || bank.userId),
                    bankId: String(qdData.bankId || bank.id),
                    bankScope: (qdData.bankScope === 'global' || bank.scope === 'global'
                      ? 'global'
                      : 'private') as BankScope,
                    stem,
                    options: Array.isArray(qdData.options) ? qdData.options.map(String) : [],
                    correctIndex: Number(qdData.correctIndex || 0),
                    explanation,
                    explanationSource: explSource,
                    sourceReference: String(qdData.sourceReference || ''),
                    sourceUrl: String(qdData.sourceUrl || ''),
                    keyPoints: Array.isArray(qdData.keyPoints)
                      ? qdData.keyPoints.map(String).slice(0, 5)
                      : [],
                    topic: String(qdData.topic || 'General'),
                    category: typeof qdData.category === 'string' ? qdData.category : bank.category,
                    moduleCode:
                      typeof qdData.moduleCode === 'string' ? qdData.moduleCode : bank.moduleCode,
                    submodule: String(qdData.submodule || ''),
                    generatedBy:
                      qdData.generatedBy === 'document_import' ||
                      qdData.generatedBy === 'openai' ||
                      qdData.generatedBy === 'gemini_ocr' ||
                      qdData.generatedBy === 'manual'
                        ? (qdData.generatedBy as QuestionEngineSource)
                        : 'manual',
                    importBatchId:
                      typeof qdData.importBatchId === 'string' ? qdData.importBatchId : undefined,
                    sourceDocument:
                      typeof qdData.sourceDocument === 'string'
                        ? qdData.sourceDocument
                        : typeof qdData.sourceFilename === 'string'
                        ? qdData.sourceFilename
                        : undefined,
                    sourceFilename:
                      typeof qdData.sourceFilename === 'string'
                        ? qdData.sourceFilename
                        : undefined,
                    sourceQuestionNumber:
                      typeof qdData.sourceQuestionNumber === 'string'
                        ? qdData.sourceQuestionNumber
                        : undefined,
                    sourcePage:
                      typeof qdData.sourcePage === 'number'
                        ? qdData.sourcePage
                        : qdData.sourcePage === null
                        ? null
                        : undefined,
                    supportingText:
                      typeof qdData.supportingText === 'string' ? qdData.supportingText : undefined,
                    verificationStatus:
                      qdData.verificationStatus === 'verified' ||
                      qdData.verificationStatus === 'unverified' ||
                      qdData.verificationStatus === 'unavailable'
                        ? (qdData.verificationStatus as SourceVerificationStatus)
                        : undefined,
                    approvalStatus:
                      qdData.approvalStatus === 'draft' ||
                      qdData.approvalStatus === 'pending_review' ||
                      qdData.approvalStatus === 'approved' ||
                      qdData.approvalStatus === 'rejected'
                        ? (qdData.approvalStatus as ApprovalStatus)
                        : undefined,
                    contentHash: String(qdData.contentHash || computeContentHash(stem)),
                    difficulty: (qdData.difficulty as Difficulty) || 'medium',
                    bookmarked: Boolean(qdData.bookmarked),
                    createdAt: toMillis(qdData.createdAt),
                    updatedAt: toMillis(qdData.updatedAt),
                  };
                })
                .sort((a, b) => a.createdAt - b.createdAt);

              setCloudQuestionsByBank((prev) => ({
                ...prev,
                [bank.id]: bankQuestions,
              }));
            },
            (err) => handleFirestoreError(err, OperationType.LIST, qPath)
          );
        }
      }
    };

    const privateBanksQuery = query(collection(db, 'banks'), where('userId', '==', uid));
    const unsubPrivateBanks = onSnapshot(
      privateBanksQuery,
      (snapshot) => {
        privateBanksCache = snapshot.docs.map(parseBankDoc);
        syncMergedBanks();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'banks')
    );

    const globalBanksQuery = query(collection(db, 'banks'), where('scope', '==', 'global'));
    const unsubGlobalBanks = onSnapshot(
      globalBanksQuery,
      (snapshot) => {
        globalBanksCache = snapshot.docs.map(parseBankDoc);
        syncMergedBanks();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'banks')
    );

    // 3. Subscribe to user's Exam Sessions
    const sessionsQuery = query(collection(db, 'examSessions'), where('userId', '==', uid));
    const unsubSessions = onSnapshot(
      sessionsQuery,
      (snapshot) => {
        const loaded: ExamSession[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              userId: String(data.userId),
              bankId: String(data.bankId),
              title: String(data.title || 'Mock Exam'),
              moduleCode: String(data.moduleCode || 'CAR-66'),
              mode: (data.mode as ExamSession['mode']) || 'bank',
              status: (data.status as ExamSession['status']) || 'in_progress',
              timed: Boolean(data.timed),
              durationSeconds: Number(data.durationSeconds || 0),
              remainingSeconds: Number(data.remainingSeconds || 0),
              passingPercent: Number(data.passingPercent || 75),
              negativeMarking: Number(data.negativeMarking || 0),
              currentIndex: Number(data.currentIndex || 0),
              questionIds: Array.isArray(data.questionIds) ? data.questionIds.map(String) : [],
              answers:
                data.answers && typeof data.answers === 'object'
                  ? (data.answers as Record<string, number>)
                  : {},
              questionTimes:
                data.questionTimes && typeof data.questionTimes === 'object'
                  ? (data.questionTimes as Record<string, number>)
                  : {},
              prolongedQuestionIds: Array.isArray(data.prolongedQuestionIds)
                ? data.prolongedQuestionIds.map(String)
                : [],
              flaggedIds: Array.isArray(data.flaggedIds) ? data.flaggedIds.map(String) : [],
              scorePercent: Number(data.scorePercent || 0),
              correctCount: Number(data.correctCount || 0),
              incorrectCount: Number(data.incorrectCount || 0),
              skippedCount: Number(data.skippedCount || 0),
              passed: Boolean(data.passed),
              createdAt: toMillis(data.createdAt),
              updatedAt: toMillis(data.updatedAt),
            };
          })
          .sort((a, b) => b.updatedAt - a.updatedAt);

        setCloudSessions(loaded);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'examSessions')
    );

    // 4. Subscribe to user's Spaced Repetition Cards
    const srsPath = `users/${uid}/srsCards`;
    const srsQuery = query(
      collection(db, 'users', uid, 'srsCards'),
      where('userId', '==', uid)
    );
    const unsubSRS = onSnapshot(
      srsQuery,
      (snapshot) => {
        const map: Record<string, SRSCard> = {};
        snapshot.docs.forEach((d) => {
          const data = d.data();
          map[d.id] = {
            userId: String(data.userId || uid),
            questionId: String(data.questionId || d.id),
            bankId: String(data.bankId || ''),
            attempts: Number(data.attempts || 0),
            correctCount: Number(data.correctCount || 0),
            incorrectCount: Number(data.incorrectCount || 0),
            streak: Number(data.streak || 0),
            easeFactor: Number(data.easeFactor || 2.5),
            intervalDays: Number(data.intervalDays || 0),
            lastResult: (data.lastResult as SRSResult) || 'correct',
            nextReviewAt: Number(data.nextReviewAt || 0),
            lastReviewedAt: Number(data.lastReviewedAt || 0),
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        setCloudSRSCards(map);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, srsPath)
    );

    // 5. Subscribe to user's Google Drive Verification Sources
    const drivePath = `users/${uid}/driveSources`;
    const driveQuery = query(
      collection(db, 'users', uid, 'driveSources'),
      where('userId', '==', uid)
    );
    const unsubDriveSources = onSnapshot(
      driveQuery,
      (snapshot) => {
        const list: DriveSourceMapping[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              userId: String(data.userId || uid),
              moduleCode: String(data.moduleCode || 'ALL'),
              driveFileId: String(data.driveFileId || ''),
              name: String(data.name || 'Drive Reference'),
              mimeType: String(data.mimeType || 'application/octet-stream'),
              isFolder: Boolean(data.isFolder),
              webViewLink: String(data.webViewLink || ''),
              createdAt: toMillis(data.createdAt),
              updatedAt: toMillis(data.updatedAt),
            };
          })
          .sort((a, b) => b.updatedAt - a.updatedAt);
        setCloudDriveSources(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, drivePath)
    );

    // 6. Subscribe to Question Bank Import History (All batches for Super Admin, own batches for students)
    const importBatchesQuery = isBootstrappedAdmin
      ? collection(db, 'importBatches')
      : query(collection(db, 'importBatches'), where('userId', '==', uid));
    const unsubImportBatches = onSnapshot(
      importBatchesQuery,
      (snapshot) => {
        const list: ImportBatchRecord[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              userId: String(data.userId || uid),
              uploadedByName: String(data.uploadedByName || 'Candidate'),
              uploadedByEmail: String(data.uploadedByEmail || ''),
              targetBankId: String(data.targetBankId || ''),
              targetBankTitle: String(data.targetBankTitle || 'Question Bank'),
              bankScope: (data.bankScope === 'global' ? 'global' : 'private') as BankScope,
              fileNames: Array.isArray(data.fileNames) ? data.fileNames.map(String) : [],
              fileSizes: Array.isArray(data.fileSizes) ? data.fileSizes.map(Number) : [],
              category: String(data.category || 'B1.1'),
              moduleCode: String(data.moduleCode || 'M10'),
              submodule: String(data.submodule || ''),
              totalDetected: Number(data.totalDetected || 0),
              importedCount: Number(data.importedCount || 0),
              rejectedCount: Number(data.rejectedCount || 0),
              duplicateCount: Number(data.duplicateCount || 0),
              skippedCount: Number(data.skippedCount || 0),
              status: (data.status === 'failed' || data.status === 'partial'
                ? data.status
                : 'completed') as ImportBatchRecord['status'],
              errors: Array.isArray(data.errors)
                ? data.errors.map((e: Record<string, unknown>) => ({
                    fileName: String(e?.fileName || 'File'),
                    message: String(e?.message || 'Error'),
                  }))
                : [],
              createdAt: toMillis(data.createdAt),
            };
          })
          .sort((a, b) => b.createdAt - a.createdAt);
        setCloudImportBatches(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'importBatches')
    );

    return () => {
      unsubProfile();
      unsubPrivateBanks();
      unsubGlobalBanks();
      unsubSessions();
      unsubSRS();
      unsubDriveSources();
      unsubImportBatches();
      Object.values(questionUnsubsRef.current).forEach((fn) => fn());
      questionUnsubsRef.current = {};
    };
  }, [user]);

  const isCloudMode = Boolean(user);

  const isSuperAdmin = useMemo(() => {
    return Boolean(user && isBackendVerifiedAdmin);
  }, [user, isBackendVerifiedAdmin]);

  const accountRestriction = useMemo(() => {
    if (!user || !profile || isSuperAdmin) {
      return { restricted: false, status: 'active' as AccountStatus, message: '' };
    }
    if (profile.status === 'blocked') {
      return {
        restricted: true,
        status: 'blocked' as AccountStatus,
        message: 'Your account has been blocked by the Super Admin. Contact your administrator to restore access.',
      };
    }
    if (profile.status === 'revoked') {
      return {
        restricted: true,
        status: 'revoked' as AccountStatus,
        message: 'Your platform access has been revoked by the Super Admin.',
      };
    }
    if (profile.status === 'inactive') {
      return {
        restricted: true,
        status: 'inactive' as AccountStatus,
        message: 'Your account is currently deactivated. Ask your administrator to re-activate it.',
      };
    }
    return { restricted: false, status: 'active' as AccountStatus, message: '' };
  }, [user, profile, isSuperAdmin]);

  const permissions: UserPermissions = useMemo(() => {
    if (!user || isSuperAdmin) return { ...DEFAULT_USER_PERMISSIONS };
    return profile?.permissions || { ...DEFAULT_USER_PERMISSIONS };
  }, [user, profile, isSuperAdmin]);

  const banks = useMemo(() => {
    if (!isCloudMode) return guestStore.banks;
    return cloudBanks.map((b) => ({
      ...b,
      questionCount: cloudQuestionsByBank[b.id]?.length ?? b.questionCount,
    }));
  }, [isCloudMode, guestStore.banks, cloudBanks, cloudQuestionsByBank]);

  const questions = useMemo(() => {
    if (!isCloudMode) return guestStore.questions;
    return Object.values(cloudQuestionsByBank).flat();
  }, [isCloudMode, guestStore.questions, cloudQuestionsByBank]);

  const sessions = useMemo(() => {
    return isCloudMode ? cloudSessions : guestStore.sessions;
  }, [isCloudMode, cloudSessions, guestStore.sessions]);

  const srsCards = useMemo(() => {
    const persisted = isCloudMode ? cloudSRSCards : guestStore.srsCards;
    return mergeSRSWithSessionHistory(
      persisted,
      sessions,
      questions,
      user ? user.uid : 'guest'
    );
  }, [isCloudMode, cloudSRSCards, guestStore.srsCards, sessions, questions, user]);

  const driveSources = useMemo(() => {
    return isCloudMode ? cloudDriveSources : guestStore.driveSources;
  }, [isCloudMode, cloudDriveSources, guestStore.driveSources]);

  const importBatches = useMemo(() => {
    return isCloudMode ? cloudImportBatches : guestStore.importBatches;
  }, [isCloudMode, cloudImportBatches, guestStore.importBatches]);

  const targetCategory: LicenseCategory = isCloudMode
    ? profile?.targetCategory || 'B1.1'
    : guestStore.targetCategory;

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setDriveAuthError(null);
    setIsSigningIn(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      captureGoogleDriveTokenFromResult(result);
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in with Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
      return false;
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const connectGoogleDrive = useCallback(async (): Promise<string | null> => {
    setDriveAuthError(null);
    setIsConnectingDrive(true);
    try {
      const token = await connectGoogleDriveWithPopup();
      if (!token) {
        setDriveAuthError('Google did not return a Drive access token. Please try again and allow Drive access.');
      }
      return token;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to connect Google Drive.';
      if (!msg.includes('popup-closed-by-user')) {
        setDriveAuthError(msg);
      }
      return null;
    } finally {
      setIsConnectingDrive(false);
    }
  }, []);

  const clearDriveToken = useCallback(() => {
    clearDriveAccessToken();
  }, []);

  const logout = useCallback(async () => {
    clearDriveAccessToken();
    await signOut(auth);
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (!user) return null;
    try {
      return await user.getIdToken();
    } catch {
      return null;
    }
  }, [user]);

  const updateTargetCategory = useCallback(
    async (category: LicenseCategory) => {
      if (!user) {
        setGuestStore((prev) => ({ ...prev, targetCategory: category }));
        return;
      }
      const ref = doc(db, 'users', user.uid);
      try {
        await updateDoc(ref, {
          targetCategory: category,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user]
  );

  const updateThemePreference = useCallback(
    async (theme: ThemeMode) => {
      if (!user || accountRestriction.restricted) return;
      const ref = doc(db, 'users', user.uid);
      try {
        await updateDoc(ref, {
          themePreference: theme,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking: local theme preference still applies
      }
    },
    [user, accountRestriction.restricted]
  );

  const createBank = useCallback(
    async (input: {
      title: string;
      moduleCode: string;
      category: string;
      description: string;
      scope?: BankScope;
    }) => {
      const bankId = generateSafeId('bank');
      const title = clampString(input.title, SCHEMA_LIMITS.BANK_TITLE_MAX, 'New Question Bank');
      const moduleCode = clampString(input.moduleCode, SCHEMA_LIMITS.MODULE_CODE_MAX, 'CAR-66');
      const category = clampString(input.category, SCHEMA_LIMITS.CATEGORY_MAX, 'B1.1');
      const description = clampString(input.description, SCHEMA_LIMITS.DESCRIPTION_MAX, '');
      const resolvedScope: BankScope =
        isSuperAdmin && input.scope === 'global' ? 'global' : 'private';

      if (!user) {
        const now = Date.now();
        const bank: QuestionBank = {
          id: bankId,
          userId: 'guest',
          title,
          moduleCode,
          category,
          description,
          questionCount: 0,
          scope: resolvedScope,
          createdAt: now,
          updatedAt: now,
        };
        setGuestStore((prev) => ({ ...prev, banks: [bank, ...prev.banks] }));
        return bankId;
      }

      const path = `banks/${bankId}`;
      try {
        await setDoc(doc(db, 'banks', bankId), {
          userId: user.uid,
          title,
          moduleCode,
          category,
          description,
          questionCount: 0,
          scope: resolvedScope,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return bankId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [user, isSuperAdmin]
  );

  const deleteBank = useCallback(
    async (bankId: string) => {
      const targetBank = banks.find((b) => b.id === bankId);
      if (targetBank?.scope === 'global' && !isSuperAdmin) {
        throw new Error('Only administrators can delete shared Common Question Banks.');
      }

      if (!user) {
        setGuestStore((prev) => ({
          ...prev,
          banks: prev.banks.filter((b) => b.id !== bankId),
          questions: prev.questions.filter((q) => q.bankId !== bankId),
        }));
        return;
      }

      try {
        const bankQuestions = cloudQuestionsByBank[bankId] || [];
        for (let i = 0; i < bankQuestions.length; i += 400) {
          const batch = writeBatch(db);
          bankQuestions.slice(i, i + 400).forEach((q) => {
            batch.delete(doc(db, 'banks', bankId, 'questions', q.id));
          });
          await batch.commit();
        }
        await deleteDoc(doc(db, 'banks', bankId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `banks/${bankId}`);
      }
    },
    [user, banks, isSuperAdmin, cloudQuestionsByBank]
  );

  const addQuestionsToBank = useCallback(
    async (
      bankId: string,
      drafts: Array<Omit<ParsedQuestionDraft, 'tempId'>>,
      options?: {
        importBatchId?: string;
        bankScope?: BankScope;
        category?: string;
        moduleCode?: string;
        onProgress?: (saved: number, total: number) => void;
      }
    ) => {
      if (drafts.length === 0) return 0;

      const targetBank = banks.find((b) => b.id === bankId);
      const resolvedScope: BankScope =
        options?.bankScope || (targetBank?.scope === 'global' ? 'global' : 'private');
      if (resolvedScope === 'global' && !isSuperAdmin) {
        throw new Error('Only administrators can publish questions to the Common Question Bank.');
      }

      const sanitized = drafts
        .map((d) => {
          const cleanOptions = d.options
            .map((o) => clampString(o, SCHEMA_LIMITS.OPTION_MAX))
            .filter(Boolean)
            .slice(0, 4);
          const stem = clampString(d.stem, SCHEMA_LIMITS.STEM_MAX);
          if (stem.length < 3 || cleanOptions.length < 2) return null;
          const correctIndex =
            d.correctIndex >= 0 && d.correctIndex < cleanOptions.length
              ? Math.floor(d.correctIndex)
              : 0;
          const explanation = clampString(d.explanation, SCHEMA_LIMITS.EXPLANATION_MAX, '');
          const explanationSource: ExplanationSource =
            d.explanationSource === 'source' ||
            d.explanationSource === 'web' ||
            d.explanationSource === 'ai' ||
            d.explanationSource === 'none'
              ? d.explanationSource
              : explanation
              ? 'source'
              : 'none';
          const sourceUrl = isSafeHttpUrl(d.sourceUrl)
            ? clampString(d.sourceUrl, SCHEMA_LIMITS.SOURCE_URL_MAX, '')
            : '';
          const keyPoints = Array.isArray(d.keyPoints)
            ? d.keyPoints
                .map((kp) => clampString(kp, SCHEMA_LIMITS.KEY_POINT_MAX))
                .filter(Boolean)
                .slice(0, 5)
            : [];

          const validSourcePage =
            typeof d.sourcePage === 'number' &&
            Number.isInteger(d.sourcePage) &&
            d.sourcePage >= 1 &&
            d.sourcePage <= 10000
              ? d.sourcePage
              : null;

          const sourceDoc = clampString(d.sourceDocument || d.sourceFilename, 240, '');

          return {
            stem,
            options: cleanOptions,
            correctIndex,
            explanation,
            explanationSource,
            sourceReference: clampString(d.sourceReference || sourceDoc, SCHEMA_LIMITS.SOURCE_REF_MAX, ''),
            sourceUrl,
            keyPoints,
            topic: clampString(d.topic, SCHEMA_LIMITS.TOPIC_MAX, 'General'),
            category: clampString(d.category || options?.category || targetBank?.category, 32, ''),
            moduleCode: clampString(
              d.moduleCode || options?.moduleCode || targetBank?.moduleCode,
              32,
              ''
            ),
            submodule: clampString(d.submodule, SCHEMA_LIMITS.SUBMODULE_MAX, ''),
            generatedBy: (d.generatedBy === 'document_import' ||
            d.generatedBy === 'openai' ||
            d.generatedBy === 'gemini_ocr' ||
            d.generatedBy === 'manual'
              ? d.generatedBy
              : 'manual') as QuestionEngineSource,
            importBatchId: clampString(d.importBatchId || options?.importBatchId, 128, ''),
            sourceDocument: sourceDoc,
            sourceFilename: sourceDoc,
            sourceQuestionNumber: clampString(d.sourceQuestionNumber, 32, ''),
            sourcePage: validSourcePage,
            supportingText: clampString(d.supportingText, 600, ''),
            verificationStatus:
              d.verificationStatus === 'verified' ||
              d.verificationStatus === 'unverified' ||
              d.verificationStatus === 'unavailable'
                ? d.verificationStatus
                : undefined,
            approvalStatus:
              d.approvalStatus === 'draft' ||
              d.approvalStatus === 'pending_review' ||
              d.approvalStatus === 'approved' ||
              d.approvalStatus === 'rejected'
                ? d.approvalStatus
                : 'approved',
            contentHash: d.contentHash || computeContentHash(stem),
            difficulty: (['easy', 'medium', 'hard'].includes(d.difficulty)
              ? d.difficulty
              : 'medium') as Difficulty,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (sanitized.length === 0) return 0;

      if (!user) {
        const now = Date.now();
        const newQuestions: Question[] = sanitized.map((item, i) => ({
          id: generateSafeId(`q${i}`),
          userId: 'guest',
          bankId,
          bankScope: resolvedScope,
          ...item,
          bookmarked: false,
          createdAt: now + i,
          updatedAt: now + i,
        }));
        setGuestStore((prev) => ({
          ...prev,
          questions: [...prev.questions, ...newQuestions],
          banks: prev.banks.map((b) =>
            b.id === bankId
              ? { ...b, questionCount: b.questionCount + newQuestions.length, updatedAt: now }
              : b
          ),
        }));
        options?.onProgress?.(newQuestions.length, newQuestions.length);
        return newQuestions.length;
      }

      try {
        const existingCount = cloudQuestionsByBank[bankId]?.length ?? targetBank?.questionCount ?? 0;
        let savedSoFar = 0;

        for (let i = 0; i < sanitized.length; i += 350) {
          const slice = sanitized.slice(i, i + 350);
          const batch = writeBatch(db);
          slice.forEach((item, idx) => {
            const qId = generateSafeId(`q${i + idx}`);
            const docPayload: Record<string, unknown> = {
              userId: user.uid,
              bankId,
              bankScope: resolvedScope,
              stem: item.stem,
              options: item.options,
              correctIndex: item.correctIndex,
              explanation: item.explanation,
              explanationSource: item.explanationSource,
              sourceReference: item.sourceReference,
              sourceUrl: item.sourceUrl,
              keyPoints: item.keyPoints,
              topic: item.topic,
              submodule: item.submodule,
              generatedBy: item.generatedBy,
              contentHash: item.contentHash,
              difficulty: item.difficulty,
              bookmarked: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (item.category) docPayload.category = item.category;
            if (item.moduleCode) docPayload.moduleCode = item.moduleCode;
            if (item.importBatchId) docPayload.importBatchId = item.importBatchId;
            if (item.sourceDocument) docPayload.sourceDocument = item.sourceDocument;
            if (item.sourceFilename) docPayload.sourceFilename = item.sourceFilename;
            if (item.sourceQuestionNumber) docPayload.sourceQuestionNumber = item.sourceQuestionNumber;
            if (item.sourcePage !== null) docPayload.sourcePage = item.sourcePage;
            if (item.supportingText) docPayload.supportingText = item.supportingText;
            if (item.verificationStatus) docPayload.verificationStatus = item.verificationStatus;
            if (item.approvalStatus) docPayload.approvalStatus = item.approvalStatus;

            batch.set(doc(db, 'banks', bankId, 'questions', qId), docPayload);
          });
          await batch.commit();
          savedSoFar += slice.length;
          options?.onProgress?.(savedSoFar, sanitized.length);
        }

        await updateDoc(doc(db, 'banks', bankId), {
          questionCount: Math.min(10000, existingCount + sanitized.length),
          updatedAt: serverTimestamp(),
        });
        return sanitized.length;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `banks/${bankId}/questions`);
      }
    },
    [user, banks, isSuperAdmin, cloudQuestionsByBank]
  );

  const recordImportBatch = useCallback(
    async (input: Omit<ImportBatchRecord, 'id' | 'userId' | 'createdAt'>): Promise<string> => {
      const batchId = generateSafeId('imp');
      const resolvedScope: BankScope =
        isSuperAdmin && input.bankScope === 'global' ? 'global' : 'private';

      const cleanFiles = input.fileNames.slice(0, 20).map((f) => clampString(f, 240, 'document'));
      const cleanSizes = input.fileSizes.slice(0, 20).map((s) => Math.max(0, Math.floor(Number(s) || 0)));
      const cleanErrors = input.errors.slice(0, 50).map((e) => ({
        fileName: clampString(e.fileName, 240, 'File'),
        message: clampString(e.message, 500, 'Import error'),
      }));

      const record: ImportBatchRecord = {
        id: batchId,
        userId: user ? user.uid : 'guest',
        uploadedByName: clampString(input.uploadedByName, 120, 'AME Candidate'),
        uploadedByEmail: clampString(input.uploadedByEmail, 254, ''),
        targetBankId: clampString(input.targetBankId, 128, ''),
        targetBankTitle: clampString(input.targetBankTitle, 160, 'Question Bank'),
        bankScope: resolvedScope,
        fileNames: cleanFiles.length > 0 ? cleanFiles : ['document'],
        fileSizes: cleanSizes.length > 0 ? cleanSizes : [0],
        category: clampString(input.category, 32, 'B1.1'),
        moduleCode: clampString(input.moduleCode, 32, 'M10'),
        submodule: clampString(input.submodule, 120, ''),
        totalDetected: Math.max(0, Math.floor(input.totalDetected)),
        importedCount: Math.max(0, Math.floor(input.importedCount)),
        rejectedCount: Math.max(0, Math.floor(input.rejectedCount)),
        duplicateCount: Math.max(0, Math.floor(input.duplicateCount)),
        skippedCount: Math.max(0, Math.floor(input.skippedCount)),
        status: input.status,
        errors: cleanErrors,
        createdAt: Date.now(),
      };

      if (!user) {
        setGuestStore((prev) => ({
          ...prev,
          importBatches: [record, ...prev.importBatches].slice(0, 100),
        }));
        return batchId;
      }

      try {
        await setDoc(doc(db, 'importBatches', batchId), {
          userId: user.uid,
          uploadedByName: record.uploadedByName,
          uploadedByEmail: record.uploadedByEmail,
          targetBankId: record.targetBankId,
          targetBankTitle: record.targetBankTitle,
          bankScope: record.bankScope,
          fileNames: record.fileNames,
          fileSizes: record.fileSizes,
          category: record.category,
          moduleCode: record.moduleCode,
          submodule: record.submodule,
          totalDetected: record.totalDetected,
          importedCount: record.importedCount,
          rejectedCount: record.rejectedCount,
          duplicateCount: record.duplicateCount,
          skippedCount: record.skippedCount,
          status: record.status,
          errors: record.errors,
          createdAt: serverTimestamp(),
        });
        return batchId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `importBatches/${batchId}`);
      }
    },
    [user, isSuperAdmin]
  );

  /**
   * 3-Tier Intelligent Explanation Resolver + Persistent Caching
   * Priority 1: Source Explanation (never replaced)
   * Priority 2: Web-Based Grounded Explanation (EASA/FAA/DGCA/MRO) with real URL
   * Priority 3: AI-Generated Explanation (transparently labeled)
   */
  const resolveAndCacheExplanation = useCallback(
    async (question: Question): Promise<ResolvedExplanation> => {
      // Priority 1: Already has Source Explanation
      if (question.explanationSource === 'source' && question.explanation.trim().length > 0) {
        return {
          explanation: question.explanation,
          explanationSource: 'source',
          sourceReference: question.sourceReference || 'Uploaded Study Source',
          sourceUrl: isSafeHttpUrl(question.sourceUrl) ? question.sourceUrl! : '',
          keyPoints: question.keyPoints || [],
          cached: true,
        };
      }

      // Already persisted Web or AI explanation on the question itself (avoid repeated calls)
      if (
        (question.explanationSource === 'web' || question.explanationSource === 'ai') &&
        question.explanation.trim().length > 0
      ) {
        return {
          explanation: question.explanation,
          explanationSource: question.explanationSource,
          sourceReference: question.sourceReference || '',
          sourceUrl: isSafeHttpUrl(question.sourceUrl) ? question.sourceUrl! : '',
          keyPoints: question.keyPoints || [],
          cached: true,
        };
      }

      const contentHash = question.contentHash || computeContentHash(question.stem);

      // Check Firestore ExplanationCache first (when signed in)
      if (user) {
        try {
          const cacheSnap = await getDoc(doc(db, 'explanationCache', contentHash));
          if (cacheSnap.exists()) {
            const c = cacheSnap.data();
            const cachedResult: ResolvedExplanation = {
              explanation: String(c.explanation || ''),
              explanationSource: c.explanationSource === 'web' ? 'web' : 'ai',
              sourceReference: String(c.sourceReference || ''),
              sourceUrl: isSafeHttpUrl(c.sourceUrl) ? String(c.sourceUrl) : '',
              keyPoints: Array.isArray(c.keyPoints) ? c.keyPoints.map(String).slice(0, 5) : [],
              cached: true,
            };
            if (cachedResult.explanation) {
              // Persist onto the question doc so future loads need zero extra reads
              void updateDoc(doc(db, 'banks', question.bankId, 'questions', question.id), {
                explanation: cachedResult.explanation.slice(0, SCHEMA_LIMITS.EXPLANATION_MAX),
                explanationSource: cachedResult.explanationSource,
                sourceReference: cachedResult.sourceReference.slice(0, SCHEMA_LIMITS.SOURCE_REF_MAX),
                sourceUrl: cachedResult.sourceUrl.slice(0, SCHEMA_LIMITS.SOURCE_URL_MAX),
                keyPoints: cachedResult.keyPoints,
                updatedAt: serverTimestamp(),
              }).catch(() => {});
              return cachedResult;
            }
          }
        } catch {
          // Proceed to backend resolver if cache miss/error
        }
      } else {
        const localCache = readLocalExplCache();
        if (localCache[contentHash]?.explanation) {
          const cached = localCache[contentHash];
          setGuestStore((prev) => ({
            ...prev,
            questions: prev.questions.map((q) =>
              q.id === question.id
                ? {
                    ...q,
                    explanation: cached.explanation,
                    explanationSource: cached.explanationSource,
                    sourceReference: cached.sourceReference,
                    sourceUrl: cached.sourceUrl,
                    keyPoints: cached.keyPoints,
                    updatedAt: Date.now(),
                  }
                : q
            ),
          }));
          return { ...cached, cached: true };
        }
      }

      // Call server-side 3-Tier Explanation Resolver (Priority 2 Web -> Priority 3 AI)
      const token = await getIdToken();
      const response = await fetch('/api/explanations/resolve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          stem: question.stem,
          options: question.options,
          correctIndex: question.correctIndex,
          topic: question.topic,
          contentHash,
          existingExplanation: question.explanation,
          existingExplanationSource: question.explanationSource || 'none',
        }),
      });

      const payload = (await response.json()) as Partial<ResolvedExplanation> & { error?: string };
      if (!response.ok || !payload.explanation) {
        throw new Error(payload.error || 'Unable to generate technical explanation.');
      }

      const resolved: ResolvedExplanation = {
        explanation: clampString(payload.explanation, SCHEMA_LIMITS.EXPLANATION_MAX),
        explanationSource:
          payload.explanationSource === 'source' ||
          payload.explanationSource === 'web' ||
          payload.explanationSource === 'ai'
            ? payload.explanationSource
            : 'ai',
        sourceReference: clampString(payload.sourceReference, SCHEMA_LIMITS.SOURCE_REF_MAX, ''),
        sourceUrl: isSafeHttpUrl(payload.sourceUrl)
          ? clampString(payload.sourceUrl, SCHEMA_LIMITS.SOURCE_URL_MAX, '')
          : '',
        keyPoints: Array.isArray(payload.keyPoints)
          ? payload.keyPoints
              .map((kp) => clampString(kp, SCHEMA_LIMITS.KEY_POINT_MAX))
              .filter(Boolean)
              .slice(0, 5)
          : [],
        cached: Boolean(payload.cached),
      };

      // Persist resolved explanation to question + shared cache so we never re-trigger API
      if (!user) {
        writeLocalExplCache(contentHash, resolved);
        setGuestStore((prev) => ({
          ...prev,
          questions: prev.questions.map((q) =>
            q.id === question.id
              ? {
                  ...q,
                  explanation: resolved.explanation,
                  explanationSource: resolved.explanationSource,
                  sourceReference: resolved.sourceReference,
                  sourceUrl: resolved.sourceUrl,
                  keyPoints: resolved.keyPoints,
                  updatedAt: Date.now(),
                }
              : q
          ),
        }));
      } else {
        try {
          await updateDoc(doc(db, 'banks', question.bankId, 'questions', question.id), {
            explanation: resolved.explanation,
            explanationSource: resolved.explanationSource,
            sourceReference: resolved.sourceReference,
            sourceUrl: resolved.sourceUrl,
            keyPoints: resolved.keyPoints,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // non-fatal if question belongs to another bank
        }

        if (resolved.explanationSource === 'web' || resolved.explanationSource === 'ai') {
          try {
            const cacheRef = doc(db, 'explanationCache', contentHash);
            const existingCache = await getDoc(cacheRef);
            if (!existingCache.exists()) {
              await setDoc(cacheRef, {
                contentHash,
                explanation: resolved.explanation,
                explanationSource: resolved.explanationSource,
                sourceReference: resolved.sourceReference,
                sourceUrl: resolved.sourceUrl,
                keyPoints: resolved.keyPoints,
                createdBy: user.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          } catch {
            // non-fatal cache write error
          }
        }
      }

      return resolved;
    },
    [user, getIdToken]
  );

  const toggleBookmark = useCallback(
    async (question: Question) => {
      if (question.bankScope === 'global' && !isSuperAdmin) {
        return;
      }
      const nextVal = !question.bookmarked;
      if (!user) {
        setGuestStore((prev) => ({
          ...prev,
          questions: prev.questions.map((q) =>
            q.id === question.id ? { ...q, bookmarked: nextVal, updatedAt: Date.now() } : q
          ),
        }));
        return;
      }

      const path = `banks/${question.bankId}/questions/${question.id}`;
      try {
        await updateDoc(doc(db, 'banks', question.bankId, 'questions', question.id), {
          bookmarked: nextVal,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user, isSuperAdmin]
  );

  const deleteQuestion = useCallback(
    async (question: Question) => {
      if (question.bankScope === 'global' && !isSuperAdmin) {
        return;
      }
      if (!user) {
        setGuestStore((prev) => ({
          ...prev,
          questions: prev.questions.filter((q) => q.id !== question.id),
          banks: prev.banks.map((b) =>
            b.id === question.bankId
              ? { ...b, questionCount: Math.max(0, b.questionCount - 1), updatedAt: Date.now() }
              : b
          ),
        }));
        return;
      }

      const path = `banks/${question.bankId}/questions/${question.id}`;
      try {
        await deleteDoc(doc(db, 'banks', question.bankId, 'questions', question.id));
        const remaining = Math.max(0, (cloudQuestionsByBank[question.bankId]?.length ?? 1) - 1);
        await updateDoc(doc(db, 'banks', question.bankId), {
          questionCount: remaining,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [user, isSuperAdmin, cloudQuestionsByBank]
  );

  const seedStarterBanksToCloud = useCallback(async () => {
    if (!user) return;
    setIsSeeding(true);
    try {
      for (const tpl of STARTER_BANKS) {
        const bankId = generateSafeId(`bank_${tpl.moduleCode.toLowerCase()}`);
        await setDoc(doc(db, 'banks', bankId), {
          userId: user.uid,
          title: tpl.title.slice(0, SCHEMA_LIMITS.BANK_TITLE_MAX),
          moduleCode: tpl.moduleCode.slice(0, SCHEMA_LIMITS.MODULE_CODE_MAX),
          category: tpl.category.slice(0, SCHEMA_LIMITS.CATEGORY_MAX),
          description: tpl.description.slice(0, SCHEMA_LIMITS.DESCRIPTION_MAX),
          questionCount: tpl.questions.length,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const batch = writeBatch(db);
        tpl.questions.forEach((q, idx) => {
          const qId = generateSafeId(`q${idx}`);
          batch.set(doc(db, 'banks', bankId, 'questions', qId), {
            userId: user.uid,
            bankId,
            stem: q.stem.slice(0, SCHEMA_LIMITS.STEM_MAX),
            options: q.options.map((o) => o.slice(0, SCHEMA_LIMITS.OPTION_MAX)),
            correctIndex: q.correctIndex,
            explanation: q.explanation.slice(0, SCHEMA_LIMITS.EXPLANATION_MAX),
            explanationSource: q.explanation ? 'source' : 'none',
            sourceReference: q.explanation ? 'CAR-66 Syllabus Reference' : '',
            sourceUrl: '',
            keyPoints: [],
            topic: q.topic.slice(0, SCHEMA_LIMITS.TOPIC_MAX),
            submodule: q.topic.slice(0, SCHEMA_LIMITS.SUBMODULE_MAX),
            generatedBy: 'manual',
            contentHash: computeContentHash(q.stem),
            difficulty: q.difficulty,
            bookmarked: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'banks');
    } finally {
      setIsSeeding(false);
    }
  }, [user]);

  const startExamSession = useCallback(
    async (config: ExamLaunchConfig, questionIds: string[]): Promise<ExamSession> => {
      const sessionId = generateSafeId('exam');
      const clampedIds = questionIds.slice(0, SCHEMA_LIMITS.MAX_SESSION_QUESTIONS);
      const durationSeconds = config.timed
        ? Math.min(
            SCHEMA_LIMITS.MAX_DURATION_SECONDS,
            Math.max(60, Math.round(config.durationMinutes * 60))
          )
        : 0;
      const now = Date.now();
      const safeBankId = config.mode === 'bank' ? config.bankId : 'review';

      const sessionObj: ExamSession = {
        id: sessionId,
        userId: user ? user.uid : 'guest',
        bankId: safeBankId,
        title: clampString(config.title, SCHEMA_LIMITS.SESSION_TITLE_MAX, 'CAR-66 Mock Exam'),
        moduleCode: clampString(config.moduleCode, SCHEMA_LIMITS.MODULE_CODE_MAX, 'CAR-66'),
        mode: config.mode,
        status: 'in_progress',
        timed: config.timed,
        durationSeconds,
        remainingSeconds: durationSeconds,
        passingPercent: Math.min(100, Math.max(1, config.passingPercent)),
        negativeMarking: Math.min(1, Math.max(0, config.negativeMarking)),
        currentIndex: 0,
        questionIds: clampedIds,
        answers: {},
        questionTimes: {},
        prolongedQuestionIds: [],
        flaggedIds: [],
        scorePercent: 0,
        correctCount: 0,
        incorrectCount: 0,
        skippedCount: clampedIds.length,
        passed: false,
        createdAt: now,
        updatedAt: now,
      };

      if (!user) {
        setGuestStore((prev) => ({ ...prev, sessions: [sessionObj, ...prev.sessions] }));
        return sessionObj;
      }

      const path = `examSessions/${sessionId}`;
      try {
        await setDoc(doc(db, 'examSessions', sessionId), {
          userId: user.uid,
          bankId: sessionObj.bankId,
          title: sessionObj.title,
          moduleCode: sessionObj.moduleCode,
          mode: sessionObj.mode,
          status: 'in_progress',
          timed: sessionObj.timed,
          durationSeconds: sessionObj.durationSeconds,
          remainingSeconds: sessionObj.remainingSeconds,
          passingPercent: sessionObj.passingPercent,
          negativeMarking: sessionObj.negativeMarking,
          currentIndex: 0,
          questionIds: sessionObj.questionIds,
          answers: {},
          questionTimes: {},
          prolongedQuestionIds: [],
          flaggedIds: [],
          scorePercent: 0,
          correctCount: 0,
          incorrectCount: 0,
          skippedCount: sessionObj.skippedCount,
          passed: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return sessionObj;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [user]
  );

  const autoSaveExamSession = useCallback(
    async (
      sessionId: string,
      patch: {
        answers: Record<string, number>;
        questionTimes: Record<string, number>;
        prolongedQuestionIds: string[];
        flaggedIds: string[];
        currentIndex: number;
        remainingSeconds: number;
      }
    ) => {
      const safeRemaining = Math.max(
        0,
        Math.min(SCHEMA_LIMITS.MAX_DURATION_SECONDS, Math.floor(patch.remainingSeconds))
      );
      const safeIndex = Math.max(
        0,
        Math.min(SCHEMA_LIMITS.MAX_SESSION_QUESTIONS, Math.floor(patch.currentIndex))
      );

      if (!user) {
        setGuestStore((prev) => ({
          ...prev,
          sessions: prev.sessions.map((s) =>
            s.id === sessionId && s.status === 'in_progress'
              ? {
                  ...s,
                  answers: patch.answers,
                  questionTimes: patch.questionTimes,
                  prolongedQuestionIds: patch.prolongedQuestionIds,
                  flaggedIds: patch.flaggedIds,
                  currentIndex: safeIndex,
                  remainingSeconds: safeRemaining,
                  updatedAt: Date.now(),
                }
              : s
          ),
        }));
        return;
      }

      const path = `examSessions/${sessionId}`;
      try {
        await updateDoc(doc(db, 'examSessions', sessionId), {
          answers: patch.answers,
          questionTimes: patch.questionTimes,
          prolongedQuestionIds: patch.prolongedQuestionIds.slice(0, SCHEMA_LIMITS.MAX_SESSION_QUESTIONS),
          flaggedIds: patch.flaggedIds.slice(0, SCHEMA_LIMITS.MAX_SESSION_QUESTIONS),
          currentIndex: safeIndex,
          remainingSeconds: safeRemaining,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user]
  );

  const submitExamSession = useCallback(
    async (
      session: ExamSession,
      finalState: {
        answers: Record<string, number>;
        questionTimes: Record<string, number>;
        prolongedQuestionIds: string[];
        flaggedIds: string[];
        currentIndex: number;
        remainingSeconds: number;
      },
      questionLookup: Map<string, Question>
    ): Promise<ExamSession> => {
      let correctCount = 0;
      let incorrectCount = 0;
      let skippedCount = 0;

      const nowMs = Date.now();
      const srsUpdates: Array<{ qId: string; card: SRSCard; existedInCloud: boolean }> = [];

      for (const qId of session.questionIds) {
        const chosen = finalState.answers[qId];
        const q = questionLookup.get(qId);
        let result: SRSResult;
        if (chosen === undefined || chosen === null) {
          skippedCount += 1;
          result = 'skipped';
        } else if (q && chosen === q.correctIndex) {
          correctCount += 1;
          result = 'correct';
        } else {
          incorrectCount += 1;
          result = 'incorrect';
        }

        if (q) {
          const prevCard = srsCards[qId];
          const nextCard = computeNextSRSCard(prevCard, {
            userId: user ? user.uid : 'guest',
            questionId: qId,
            bankId: q.bankId,
            result,
            nowMs,
          });
          srsUpdates.push({
            qId,
            card: nextCard,
            existedInCloud: Boolean(cloudSRSCards[qId]),
          });
        }
      }

      const total = Math.max(1, session.questionIds.length);
      const rawPoints = Math.max(0, correctCount - incorrectCount * session.negativeMarking);
      const scorePercent = Number(((rawPoints / total) * 100).toFixed(1));
      const passed = scorePercent >= session.passingPercent;

      const safeRemaining = Math.max(
        0,
        Math.min(SCHEMA_LIMITS.MAX_DURATION_SECONDS, Math.floor(finalState.remainingSeconds))
      );
      const safeIndex = Math.max(
        0,
        Math.min(SCHEMA_LIMITS.MAX_SESSION_QUESTIONS, Math.floor(finalState.currentIndex))
      );

      const completedSession: ExamSession = {
        ...session,
        status: 'completed',
        answers: finalState.answers,
        questionTimes: finalState.questionTimes,
        prolongedQuestionIds: finalState.prolongedQuestionIds,
        flaggedIds: finalState.flaggedIds,
        currentIndex: safeIndex,
        remainingSeconds: safeRemaining,
        scorePercent,
        correctCount,
        incorrectCount,
        skippedCount,
        passed,
        updatedAt: nowMs,
      };

      if (!user) {
        setGuestStore((prev) => {
          const nextCards = { ...prev.srsCards };
          srsUpdates.forEach(({ qId, card }) => {
            nextCards[qId] = card;
          });
          return {
            ...prev,
            srsCards: nextCards,
            sessions: prev.sessions.map((s) => (s.id === session.id ? completedSession : s)),
          };
        });
        return completedSession;
      }

      const path = `examSessions/${session.id}`;
      try {
        await updateDoc(doc(db, 'examSessions', session.id), {
          status: 'completed',
          answers: finalState.answers,
          questionTimes: finalState.questionTimes,
          prolongedQuestionIds: finalState.prolongedQuestionIds.slice(0, SCHEMA_LIMITS.MAX_SESSION_QUESTIONS),
          flaggedIds: finalState.flaggedIds.slice(0, SCHEMA_LIMITS.MAX_SESSION_QUESTIONS),
          currentIndex: safeIndex,
          remainingSeconds: safeRemaining,
          scorePercent,
          correctCount,
          incorrectCount,
          skippedCount,
          passed,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }

      const srsPath = `users/${user.uid}/srsCards`;
      try {
        for (let i = 0; i < srsUpdates.length; i += 350) {
          const slice = srsUpdates.slice(i, i + 350);
          const batch = writeBatch(db);
          slice.forEach(({ qId, card, existedInCloud }) => {
            const ref = doc(db, 'users', user.uid, 'srsCards', qId);
            if (existedInCloud) {
              batch.update(ref, {
                attempts: Math.floor(card.attempts),
                correctCount: Math.floor(card.correctCount),
                incorrectCount: Math.floor(card.incorrectCount),
                streak: Math.floor(card.streak),
                easeFactor: card.easeFactor,
                intervalDays: card.intervalDays,
                lastResult: card.lastResult,
                nextReviewAt: Math.floor(card.nextReviewAt),
                lastReviewedAt: Math.floor(card.lastReviewedAt),
                updatedAt: serverTimestamp(),
              });
            } else {
              batch.set(ref, {
                userId: user.uid,
                questionId: qId,
                bankId: card.bankId,
                attempts: Math.floor(card.attempts),
                correctCount: Math.floor(card.correctCount),
                incorrectCount: Math.floor(card.incorrectCount),
                streak: Math.floor(card.streak),
                easeFactor: card.easeFactor,
                intervalDays: card.intervalDays,
                lastResult: card.lastResult,
                nextReviewAt: Math.floor(card.nextReviewAt),
                lastReviewedAt: Math.floor(card.lastReviewedAt),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          });
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, srsPath);
      }

      return completedSession;
    },
    [user, srsCards, cloudSRSCards]
  );

  const deleteExamSession = useCallback(
    async (sessionId: string) => {
      if (!user) {
        setGuestStore((prev) => ({
          ...prev,
          sessions: prev.sessions.filter((s) => s.id !== sessionId),
        }));
        return;
      }
      const path = `examSessions/${sessionId}`;
      try {
        await deleteDoc(doc(db, 'examSessions', sessionId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [user]
  );

  const addDriveSource = useCallback(
    async (input: {
      moduleCode: string;
      driveFileId: string;
      name: string;
      mimeType: string;
      isFolder: boolean;
      webViewLink?: string;
    }) => {
      const moduleCode = clampString(
        input.moduleCode.toUpperCase(),
        SCHEMA_LIMITS.MODULE_CODE_MAX,
        'ALL'
      );
      const driveFileId = clampString(input.driveFileId, SCHEMA_LIMITS.DRIVE_FILE_ID_MAX);
      const name = clampString(input.name, SCHEMA_LIMITS.DRIVE_NAME_MAX, 'Drive Source');
      const mimeType = clampString(
        input.mimeType,
        SCHEMA_LIMITS.DRIVE_MIME_MAX,
        'application/octet-stream'
      );
      const webViewLink = isSafeHttpUrl(input.webViewLink)
        ? clampString(input.webViewLink, SCHEMA_LIMITS.DRIVE_LINK_MAX, '')
        : '';

      if (!driveFileId) return '';

      // Prevent duplicate mapping of the same file/folder to the same module
      const existing = driveSources.find(
        (s) =>
          s.driveFileId === driveFileId &&
          s.moduleCode.toUpperCase() === moduleCode.toUpperCase()
      );
      if (existing) return existing.id;

      const sourceId = generateSafeId('drv');
      const now = Date.now();

      if (!user) {
        const entry: DriveSourceMapping = {
          id: sourceId,
          userId: 'guest',
          moduleCode,
          driveFileId,
          name,
          mimeType,
          isFolder: Boolean(input.isFolder),
          webViewLink,
          createdAt: now,
          updatedAt: now,
        };
        setGuestStore((prev) => ({
          ...prev,
          driveSources: [entry, ...prev.driveSources],
        }));
        return sourceId;
      }

      const path = `users/${user.uid}/driveSources/${sourceId}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'driveSources', sourceId), {
          userId: user.uid,
          moduleCode,
          driveFileId,
          name,
          mimeType,
          isFolder: Boolean(input.isFolder),
          webViewLink,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return sourceId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [user, driveSources]
  );

  const removeDriveSource = useCallback(
    async (sourceId: string) => {
      if (!user) {
        setGuestStore((prev) => ({
          ...prev,
          driveSources: prev.driveSources.filter((s) => s.id !== sourceId),
        }));
        return;
      }
      const path = `users/${user.uid}/driveSources/${sourceId}`;
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'driveSources', sourceId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [user]
  );

  return {
    user,
    authReady,
    authError,
    isSigningIn,
    isCloudMode,
    cloudLoading,
    isSeeding,
    profile,
    isSuperAdmin,
    adminCheckLoading,
    accountRestriction,
    permissions,
    targetCategory,
    banks,
    questions,
    sessions,
    srsCards,
    driveSources,
    importBatches,
    driveAccessToken,
    isDriveConnected: Boolean(driveAccessToken),
    isConnectingDrive,
    driveAuthError,
    signInWithGoogle,
    connectGoogleDrive,
    clearDriveToken,
    logout,
    getIdToken,
    verifyAdminWithBackend,
    updateTargetCategory,
    updateThemePreference,
    createBank,
    deleteBank,
    addQuestionsToBank,
    recordImportBatch,
    resolveAndCacheExplanation,
    toggleBookmark,
    deleteQuestion,
    seedStarterBanksToCloud,
    startExamSession,
    autoSaveExamSession,
    submitExamSession,
    deleteExamSession,
    addDriveSource,
    removeDriveSource,
  };
}
