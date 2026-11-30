import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DEFAULT_USER_PERMISSIONS,
  SCHEMA_LIMITS,
  type AccountStatus,
  type ExamSession,
  type LicenseCategory,
  type Question,
  type QuestionBank,
  type QuestionEngineSource,
  type ThemeMode,
  type UserPermissions,
  type UserProfile,
  type UserRole,
} from '../types';

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (val && typeof val === 'object' && 'seconds' in val) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  return Date.now();
}

function generateSafeUserId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  return `usr_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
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

export function useAdminData(enabled: boolean) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [questionsByBank, setQuestionsByBank] = useState<Record<string, Question[]>>({});
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [loading, setLoading] = useState(false);

  const bankQuestionUnsubsRef = useRef<Record<string, () => void>>({});

  useEffect(() => {
    Object.values(bankQuestionUnsubsRef.current).forEach((fn) => fn());
    bankQuestionUnsubsRef.current = {};

    if (!enabled) {
      setUsers([]);
      setBanks([]);
      setQuestionsByBank({});
      setSessions([]);
      setLoading(false);
      return;
    }

    setLoading(true);

    // 1. All registered users
    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const list: UserProfile[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              uid: String(data.uid || d.id),
              displayName: String(data.displayName || 'AME Candidate'),
              email: String(data.email || ''),
              targetCategory: (data.targetCategory as LicenseCategory) || 'B1.1',
              role: (data.role as UserRole) || 'student',
              status: (data.status as AccountStatus) || 'active',
              themePreference: (data.themePreference as ThemeMode) || 'cyber',
              permissions: parsePermissions(data.permissions),
              lastLoginAt:
                typeof data.lastLoginAt === 'number' ? data.lastLoginAt : toMillis(data.updatedAt),
              createdByAdmin: Boolean(data.createdByAdmin),
              createdAt: toMillis(data.createdAt),
              updatedAt: toMillis(data.updatedAt),
            };
          })
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setUsers(list);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );

    // 2. All question banks + their questions
    const unsubBanks = onSnapshot(
      collection(db, 'banks'),
      (snap) => {
        const loadedBanks: QuestionBank[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            userId: String(data.userId || ''),
            title: String(data.title || 'Untitled Bank'),
            moduleCode: String(data.moduleCode || 'M00'),
            category: String(data.category || 'All'),
            description: String(data.description || ''),
            questionCount: Number(data.questionCount || 0),
            scope: data.scope === 'global' ? 'global' : 'private',
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        setBanks(loadedBanks);

        const activeIds = new Set(loadedBanks.map((b) => b.id));
        for (const existingId of Object.keys(bankQuestionUnsubsRef.current)) {
          if (!activeIds.has(existingId)) {
            bankQuestionUnsubsRef.current[existingId]();
            delete bankQuestionUnsubsRef.current[existingId];
            setQuestionsByBank((prev) => {
              const next = { ...prev };
              delete next[existingId];
              return next;
            });
          }
        }

        for (const bank of loadedBanks) {
          if (!bankQuestionUnsubsRef.current[bank.id]) {
            bankQuestionUnsubsRef.current[bank.id] = onSnapshot(
              collection(db, 'banks', bank.id, 'questions'),
              (qSnap) => {
                const items: Question[] = qSnap.docs.map((qd) => {
                  const qdData = qd.data();
                  return {
                    id: qd.id,
                    userId: String(qdData.userId || ''),
                    bankId: String(qdData.bankId || bank.id),
                    stem: String(qdData.stem || ''),
                    options: Array.isArray(qdData.options) ? qdData.options.map(String) : [],
                    correctIndex: Number(qdData.correctIndex || 0),
                    explanation: String(qdData.explanation || ''),
                    topic: String(qdData.topic || 'General'),
                    submodule: String(qdData.submodule || ''),
                    generatedBy: (qdData.generatedBy as QuestionEngineSource) || 'manual',
                    difficulty: (qdData.difficulty as Question['difficulty']) || 'medium',
                    bookmarked: Boolean(qdData.bookmarked),
                    createdAt: toMillis(qdData.createdAt),
                    updatedAt: toMillis(qdData.updatedAt),
                  };
                });
                setQuestionsByBank((prev) => ({ ...prev, [bank.id]: items }));
              },
              (err) => handleFirestoreError(err, OperationType.LIST, `banks/${bank.id}/questions`)
            );
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'banks')
    );

    // 3. All exam sessions for activity statistics
    const unsubSessions = onSnapshot(
      collection(db, 'examSessions'),
      (snap) => {
        const list: ExamSession[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              userId: String(data.userId || ''),
              bankId: String(data.bankId || ''),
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
        setSessions(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'examSessions')
    );

    return () => {
      unsubUsers();
      unsubBanks();
      unsubSessions();
      Object.values(bankQuestionUnsubsRef.current).forEach((fn) => fn());
      bankQuestionUnsubsRef.current = {};
    };
  }, [enabled]);

  const allQuestions = useMemo(() => Object.values(questionsByBank).flat(), [questionsByBank]);

  const metrics = useMemo(() => {
    const totalUsers = users.length;
    const activeUsers = users.filter((u) => u.status === 'active').length;
    const blockedUsers = users.filter((u) => u.status === 'blocked' || u.status === 'revoked').length;
    const inactiveUsers = users.filter((u) => u.status === 'inactive').length;

    const totalQuestions = allQuestions.length;
    const importedQuestions = allQuestions.filter(
      (q) =>
        q.generatedBy === 'document_import' ||
        q.generatedBy === 'gemini_ocr' ||
        q.generatedBy === 'openai'
    ).length;
    const commonBanksCount = banks.filter((b) => b.scope === 'global').length;

    // Module-wise question distribution
    const bankModuleMap = new Map<string, string>();
    banks.forEach((b) => bankModuleMap.set(b.id, b.moduleCode || 'CAR-66'));

    const moduleCounts = new Map<string, { module: string; count: number; importedCount: number }>();
    allQuestions.forEach((q) => {
      const mod = bankModuleMap.get(q.bankId) || 'CAR-66';
      const curr = moduleCounts.get(mod) || { module: mod, count: 0, importedCount: 0 };
      curr.count += 1;
      if (
        q.generatedBy === 'document_import' ||
        q.generatedBy === 'gemini_ocr' ||
        q.generatedBy === 'openai'
      ) {
        curr.importedCount += 1;
      }
      moduleCounts.set(mod, curr);
    });

    const moduleDistribution = Array.from(moduleCounts.values()).sort((a, b) => b.count - a.count);

    const completedSessions = sessions.filter((s) => s.status === 'completed');
    const avgPlatformScore =
      completedSessions.length > 0
        ? Number(
            (
              completedSessions.reduce((sum, s) => sum + s.scorePercent, 0) /
              completedSessions.length
            ).toFixed(1)
          )
        : 0;
    const passRate =
      completedSessions.length > 0
        ? Math.round(
            (completedSessions.filter((s) => s.passed).length / completedSessions.length) * 100
          )
        : 0;

    return {
      totalUsers,
      activeUsers,
      blockedUsers,
      inactiveUsers,
      totalQuestions,
      importedQuestions,
      commonBanksCount,
      moduleDistribution,
      totalSessions: sessions.length,
      completedSessionsCount: completedSessions.length,
      avgPlatformScore,
      passRate,
    };
  }, [users, banks, allQuestions, sessions]);

  const createManagedUser = useCallback(
    async (input: {
      displayName: string;
      email: string;
      targetCategory: LicenseCategory;
      role: UserRole;
      status: AccountStatus;
      permissions: UserPermissions;
    }) => {
      const uid = generateSafeUserId();
      try {
        await setDoc(doc(db, 'users', uid), {
          uid,
          displayName: input.displayName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX),
          email: input.email.trim().toLowerCase().slice(0, 254),
          targetCategory: input.targetCategory,
          role: input.role,
          status: input.status,
          themePreference: 'cyber' as ThemeMode,
          permissions: input.permissions,
          lastLoginAt: 0,
          createdByAdmin: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return uid;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
      }
    },
    []
  );

  const updateManagedUser = useCallback(
    async (
      uid: string,
      patch: Partial<{
        displayName: string;
        email: string;
        targetCategory: LicenseCategory;
        role: UserRole;
        status: AccountStatus;
        permissions: UserPermissions;
      }>
    ) => {
      const cleanPatch: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (patch.displayName !== undefined) {
        cleanPatch.displayName = patch.displayName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
      }
      if (patch.email !== undefined) {
        cleanPatch.email = patch.email.trim().toLowerCase().slice(0, 254);
      }
      if (patch.targetCategory !== undefined) cleanPatch.targetCategory = patch.targetCategory;
      if (patch.role !== undefined) cleanPatch.role = patch.role;
      if (patch.status !== undefined) cleanPatch.status = patch.status;
      if (patch.permissions !== undefined) cleanPatch.permissions = patch.permissions;

      try {
        await updateDoc(doc(db, 'users', uid), cleanPatch);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
      }
    },
    []
  );

  const setUserStatus = useCallback(
    async (uid: string, status: AccountStatus) => {
      await updateManagedUser(uid, { status });
    },
    [updateManagedUser]
  );

  const deleteManagedUser = useCallback(async (uid: string) => {
    try {
      await updateDoc(doc(db, 'users', uid), {
        status: 'revoked',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
  }, []);

  const triggerPasswordReset = useCallback(
    async (email: string): Promise<{ ok: boolean; message: string }> => {
      try {
        await sendPasswordResetEmail(auth, email.trim());
        return {
          ok: true,
          message: `Password reset email dispatched to ${email}. (Note: Users signing in with Google manage their password through their Google Account.)`,
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('user-not-found') || msg.includes('operation-not-allowed')) {
          return {
            ok: false,
            message:
              'This project uses Google Sign-In by default. Google users reset passwords directly via accounts.google.com (enable Email/Password in Firebase Console to send direct reset emails).',
          };
        }
        return { ok: false, message: msg };
      }
    },
    []
  );

  return {
    users,
    banks,
    allQuestions,
    sessions,
    loading,
    metrics,
    createManagedUser,
    updateManagedUser,
    setUserStatus,
    deleteManagedUser,
    triggerPasswordReset,
  };
}
