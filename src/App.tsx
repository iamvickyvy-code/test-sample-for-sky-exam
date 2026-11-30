import { useEffect, useState } from 'react';
import { ArrowLeft, LogOut, ShieldAlert } from 'lucide-react';
import { AdminPortalView } from './components/AdminPortalView';
import { AnalyticsView } from './components/AnalyticsView';
import { BanksView } from './components/BanksView';
import { BookmarksView } from './components/BookmarksView';
import { DashboardView } from './components/DashboardView';
import { DriveSourcePickerModal } from './components/DriveSourcePickerModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ImportQuestionBankView } from './components/ImportQuestionBankView';
import { LandingPage } from './components/LandingPage';
import { MockExamView } from './components/MockExamView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SourceVerificationDrawer } from './components/SourceVerificationDrawer';
import { WorkspaceLayout } from './components/WorkspaceLayout';
import { useSkyExamData } from './hooks/useSkyExamData';
import { useTheme } from './hooks/useTheme';
import type {
  ExamMode,
  ExamSession,
  VerificationChatMessage,
  VerificationTargetQuestion,
  WorkspaceTab,
} from './types';

function readAdminHash(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hash.toLowerCase().startsWith('#admin');
}

function SkyExamApp() {
  const data = useSkyExamData();
  const { theme, setTheme } = useTheme(
    data.profile?.themePreference,
    data.updateThemePreference
  );

  const [inAdminPortal, setInAdminPortal] = useState<boolean>(() => readAdminHash());
  const [inWorkspace, setInWorkspace] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [activeExamSession, setActiveExamSession] = useState<ExamSession | null>(null);
  const [preselectedBankId, setPreselectedBankId] = useState<string | null>(null);
  const [focusedBankId, setFocusedBankId] = useState<string | null>(null);
  const [initialExamMode, setInitialExamMode] = useState<ExamMode | null>(null);
  const [verifyTarget, setVerifyTarget] = useState<VerificationTargetQuestion | null>(null);
  const [drivePickerModule, setDrivePickerModule] = useState<string | null>(null);
  const [verificationChats, setVerificationChats] = useState<
    Record<string, VerificationChatMessage[]>
  >({});

  const handleSetVerificationMessages = (
    questionId: string,
    updater: (prev: VerificationChatMessage[]) => VerificationChatMessage[]
  ) => {
    setVerificationChats((prev) => ({
      ...prev,
      [questionId]: updater(prev[questionId] || []),
    }));
  };

  useEffect(() => {
    const onHashChange = () => {
      if (readAdminHash()) {
        setInAdminPortal(true);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleOpenAdminPortal = () => {
    setInAdminPortal(true);
    if (typeof window !== 'undefined' && !window.location.hash.toLowerCase().startsWith('#admin')) {
      window.history.replaceState(null, '', '#admin');
    }
  };

  const handleExitAdminPortal = () => {
    setInAdminPortal(false);
    if (typeof window !== 'undefined' && window.location.hash.toLowerCase().startsWith('#admin')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  };

  const handleEnterWorkspace = (initialModuleCode?: string) => {
    setInAdminPortal(false);
    setInWorkspace(true);
    if (initialModuleCode) {
      const matched = data.banks.find(
        (b) => b.moduleCode.toLowerCase() === initialModuleCode.toLowerCase()
      );
      if (matched) {
        setPreselectedBankId(matched.id);
        setActiveExamSession(null);
        setActiveTab('exam');
        return;
      }
    }
    setActiveTab(data.isSuperAdmin ? 'dashboard' : 'exam');
  };

  const handleQuickStartBank = (bankId: string) => {
    setPreselectedBankId(bankId);
    setInitialExamMode('bank');
    setActiveExamSession(null);
    setActiveTab('exam');
  };

  const handleStartSpacedReview = () => {
    setPreselectedBankId(null);
    setInitialExamMode('spaced');
    setActiveExamSession(null);
    setActiveTab('exam');
  };

  const handleResumeOrReviewSession = (session: ExamSession) => {
    setActiveExamSession(session);
    setActiveTab('exam');
  };

  const handleLaunchReviewDrill = async (
    mode: 'bookmarks' | 'incorrect',
    questionIds: string[]
  ) => {
    if (questionIds.length === 0) return;
    const session = await data.startExamSession(
      {
        mode,
        bankId: 'review',
        title:
          mode === 'bookmarks'
            ? 'Bookmarked Questions Review'
            : 'Incorrect & Skipped Retake',
        moduleCode: 'REVIEW',
        questionCount: questionIds.length,
        timed: false,
        durationMinutes: Math.max(5, Math.ceil(questionIds.length * 1.25)),
        passingPercent: 75,
        negativeMarking: 0,
        shuffleQuestions: true,
      },
      questionIds
    );
    setActiveExamSession(session);
    setActiveTab('exam');
  };

  // Dedicated Separate Super Admin Portal
  if (inAdminPortal) {
    return (
      <>
        <AdminPortalView
          user={data.user}
          isSuperAdmin={data.isSuperAdmin}
          adminCheckLoading={data.adminCheckLoading}
          isSigningIn={data.isSigningIn}
          authError={data.authError}
          theme={theme}
          onChangeTheme={setTheme}
          onSignIn={data.signInWithGoogle}
          onSignOut={data.logout}
          onExitAdmin={handleExitAdminPortal}
        />
        <OfflineIndicator />
      </>
    );
  }

  // Enforced Account Restriction Screen (Blocked / Inactive / Revoked by Super Admin)
  if (inWorkspace && data.accountRestriction.restricted) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl theme-card p-7 text-center space-y-5">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)]">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div>
            <p className="font-mono text-xs font-bold uppercase tracking-widest text-[var(--status-danger)]">
              ACCOUNT {data.accountRestriction.status.toUpperCase()}
            </p>
            <h1 className="mt-2 text-2xl font-extrabold text-[var(--text-primary)]">
              Workspace Access Restricted
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
              {data.accountRestriction.message}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setInWorkspace(false)}
              className="inline-flex items-center gap-1.5 rounded-lg theme-btn-outline px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Return Home</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                await data.logout();
                setInWorkspace(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--status-danger)] px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
        <OfflineIndicator />
      </div>
    );
  }

  return (
    <>
      {!inWorkspace ? (
        <LandingPage
          isSignedIn={Boolean(data.user)}
          isSigningIn={data.isSigningIn}
          authError={data.authError}
          theme={theme}
          onChangeTheme={setTheme}
          onSignIn={data.signInWithGoogle}
          onEnterWorkspace={handleEnterWorkspace}
          onOpenAdminPortal={handleOpenAdminPortal}
        />
      ) : (
        <WorkspaceLayout
          activeTab={activeTab}
          onSelectTab={(tab) => {
            setActiveTab(tab);
            if (tab !== 'exam') {
              setPreselectedBankId(null);
              setInitialExamMode(null);
            }
          }}
          onGoHome={() => setInWorkspace(false)}
          user={data.user}
          profile={data.profile}
          isSuperAdmin={data.isSuperAdmin}
          examActive={activeTab === 'exam' && activeExamSession?.status === 'in_progress'}
          targetCategory={data.targetCategory}
          permissions={data.permissions}
          theme={theme}
          onChangeTheme={setTheme}
          onChangeTargetCategory={data.updateTargetCategory}
          onOpenAdminPortal={handleOpenAdminPortal}
          isSigningIn={data.isSigningIn}
          onSignIn={data.signInWithGoogle}
          onSignOut={data.logout}
        >
          {activeTab === 'dashboard' && (
            <DashboardView
              isCloudMode={data.isCloudMode}
              cloudLoading={data.cloudLoading}
              isSeeding={data.isSeeding}
              targetCategory={data.targetCategory}
              banks={data.banks}
              questions={data.questions}
              sessions={data.sessions}
              srsCards={data.srsCards}
              onChangeTargetCategory={data.updateTargetCategory}
              onSeedStarterBanks={data.seedStarterBanksToCloud}
              onNavigate={(tab) => setActiveTab(tab)}
              onQuickStartBank={handleQuickStartBank}
              onStartSpacedReview={handleStartSpacedReview}
              onResumeSession={handleResumeOrReviewSession}
              onReviewSession={handleResumeOrReviewSession}
              onDeleteSession={data.deleteExamSession}
            />
          )}

          {activeTab === 'banks' && (
            <BanksView
              banks={data.banks}
              questions={data.questions}
              driveSources={data.driveSources}
              permissions={data.permissions}
              isSuperAdmin={data.isSuperAdmin}
              initialSelectedBankId={focusedBankId}
              onCreateBank={data.createBank}
              onDeleteBank={data.deleteBank}
              onAddQuestions={data.addQuestionsToBank}
              onDeleteQuestion={data.deleteQuestion}
              onResolveExplanation={data.resolveAndCacheExplanation}
              onLaunchExamFromBank={handleQuickStartBank}
              onGoToImport={() => setActiveTab('import')}
              onVerifySource={(target) => setVerifyTarget(target)}
              onOpenDriveSources={(mod) => setDrivePickerModule(mod)}
            />
          )}

          {activeTab === 'import' && (
            <ImportQuestionBankView
              user={data.user}
              profile={data.profile}
              isSuperAdmin={data.isSuperAdmin}
              banks={data.banks}
              existingQuestions={data.questions}
              importBatches={data.importBatches}
              defaultCategory={data.targetCategory}
              permissions={data.permissions}
              onCreateBank={data.createBank}
              onCommitQuestions={data.addQuestionsToBank}
              onRecordImportBatch={data.recordImportBatch}
              onOpenBank={(bankId) => {
                if (bankId) setFocusedBankId(bankId);
                setActiveTab('banks');
              }}
            />
          )}

          {activeTab === 'exam' && (
            <MockExamView
              banks={data.banks}
              questions={data.questions}
              sessions={data.sessions}
              srsCards={data.srsCards}
              activeSession={activeExamSession}
              theme={theme}
              onChangeTheme={setTheme}
              preselectedBankId={preselectedBankId}
              initialMode={initialExamMode}
              onStartExam={data.startExamSession}
              onAutoSave={data.autoSaveExamSession}
              onSubmitExam={data.submitExamSession}
              onResolveExplanation={data.resolveAndCacheExplanation}
              onVerifySource={(target) => setVerifyTarget(target)}
              onSetActiveSession={setActiveExamSession}
            />
          )}

          {activeTab === 'bookmarks' && (
            <BookmarksView
              banks={data.banks}
              questions={data.questions}
              sessions={data.sessions}
              onToggleBookmark={data.toggleBookmark}
              onResolveExplanation={data.resolveAndCacheExplanation}
              onLaunchReviewDrill={handleLaunchReviewDrill}
              onVerifySource={(target) => setVerifyTarget(target)}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsView
              questions={data.questions}
              sessions={data.sessions}
              onInspectSession={handleResumeOrReviewSession}
              onDeleteSession={data.deleteExamSession}
            />
          )}
        </WorkspaceLayout>
      )}

      <SourceVerificationDrawer
        target={verifyTarget}
        driveSources={data.driveSources}
        driveAccessToken={data.driveAccessToken}
        isConnectingDrive={data.isConnectingDrive}
        driveAuthError={data.driveAuthError}
        messages={verifyTarget ? verificationChats[verifyTarget.question.id] || [] : []}
        onSetMessages={handleSetVerificationMessages}
        onConnectDrive={data.connectGoogleDrive}
        onClearDriveToken={data.clearDriveToken}
        onOpenDrivePicker={(mod) => setDrivePickerModule(mod)}
        onClose={() => setVerifyTarget(null)}
      />

      <DriveSourcePickerModal
        open={drivePickerModule !== null}
        initialModuleCode={drivePickerModule || 'ALL'}
        banks={data.banks}
        driveSources={data.driveSources}
        driveAccessToken={data.driveAccessToken}
        isConnectingDrive={data.isConnectingDrive}
        driveAuthError={data.driveAuthError}
        onConnectDrive={data.connectGoogleDrive}
        onClearDriveToken={data.clearDriveToken}
        onAddDriveSource={data.addDriveSource}
        onRemoveDriveSource={data.removeDriveSource}
        onClose={() => setDrivePickerModule(null)}
      />

      <OfflineIndicator />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SkyExamApp />
    </ErrorBoundary>
  );
}
