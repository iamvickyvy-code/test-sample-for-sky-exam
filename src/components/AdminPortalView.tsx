import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Database,
  Edit3,
  FileUp,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { User } from 'firebase/auth';
import { useAdminData } from '../hooks/useAdminData';
import { ThemeSwitcher } from './ThemeSwitcher';
import {
  DEFAULT_USER_PERMISSIONS,
  type AccountStatus,
  type LicenseCategory,
  type ThemeMode,
  type UserPermissions,
  type UserProfile,
} from '../types';

const CATEGORIES: LicenseCategory[] = ['B1.1', 'B1.2', 'B1.3', 'B1.4', 'B2', 'A1', 'A3'];

interface AdminPortalViewProps {
  user: User | null;
  isSuperAdmin: boolean;
  adminCheckLoading: boolean;
  isSigningIn: boolean;
  authError: string | null;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onSignIn: () => Promise<boolean>;
  onSignOut: () => Promise<void>;
  onExitAdmin: () => void;
}

export const AdminPortalView: React.FC<AdminPortalViewProps> = ({
  user,
  isSuperAdmin,
  adminCheckLoading,
  isSigningIn,
  authError,
  theme,
  onChangeTheme,
  onSignIn,
  onSignOut,
  onExitAdmin,
}) => {
  const adminData = useAdminData(Boolean(user && isSuperAdmin));

  const [activeTab, setActiveTab] = useState<'overview' | 'users'>('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountStatus>('all');
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  // Add / Edit User Modal state
  const [modalMode, setModalMode] = useState<'add' | 'edit' | null>(null);
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formCategory, setFormCategory] = useState<LicenseCategory>('B1.1');
  const [formStatus, setFormStatus] = useState<AccountStatus>('active');
  const [formPermissions, setFormPermissions] = useState<UserPermissions>({
    ...DEFAULT_USER_PERMISSIONS,
  });
  const [savingUser, setSavingUser] = useState(false);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return adminData.users.filter((u) => {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.targetCategory.toLowerCase().includes(q)
      );
    });
  }, [adminData.users, searchQuery, statusFilter]);

  const openAddModal = () => {
    setModalMode('add');
    setEditingUid(null);
    setFormName('');
    setFormEmail('');
    setFormCategory('B1.1');
    setFormStatus('active');
    setFormPermissions({ ...DEFAULT_USER_PERMISSIONS });
  };

  const openEditModal = (u: UserProfile) => {
    setModalMode('edit');
    setEditingUid(u.uid);
    setFormName(u.displayName);
    setFormEmail(u.email);
    setFormCategory(u.targetCategory);
    setFormStatus(u.status);
    setFormPermissions({ ...u.permissions });
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formEmail.trim()) return;
    setSavingUser(true);
    setFeedbackBanner(null);
    try {
      if (modalMode === 'add') {
        await adminData.createManagedUser({
          displayName: formName.trim(),
          email: formEmail.trim(),
          targetCategory: formCategory,
          role: 'student',
          status: formStatus,
          permissions: formPermissions,
        });
        setFeedbackBanner({
          type: 'success',
          text: `Added user profile for ${formName.trim()} (${formEmail.trim()}).`,
        });
      } else if (modalMode === 'edit' && editingUid) {
        await adminData.updateManagedUser(editingUid, {
          displayName: formName.trim(),
          email: formEmail.trim(),
          targetCategory: formCategory,
          role: 'student',
          status: formStatus,
          permissions: formPermissions,
        });
        setFeedbackBanner({
          type: 'success',
          text: `Updated profile and permissions for ${formName.trim()}.`,
        });
      }
      setModalMode(null);
    } catch (err: unknown) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save user changes.',
      });
    } finally {
      setSavingUser(false);
    }
  };

  const handleStatusChange = async (u: UserProfile, status: AccountStatus) => {
    try {
      await adminData.setUserStatus(u.uid, status);
      setFeedbackBanner({
        type: 'success',
        text: `${u.displayName} status updated to ${status.toUpperCase()}.`,
      });
    } catch (err: unknown) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update user status.',
      });
    }
  };

  const handlePasswordReset = async (email: string) => {
    const res = await adminData.triggerPasswordReset(email);
    setFeedbackBanner({
      type: res.ok ? 'success' : 'info',
      text: res.message,
    });
  };

  const handleDeleteUser = async (u: UserProfile) => {
    try {
      await adminData.deleteManagedUser(u.uid);
      setConfirmDeleteUid(null);
      setFeedbackBanner({
        type: 'success',
        text: `Access revoked for ${u.displayName}. Their sign-in account remains available for a future restoration.`,
      });
    } catch (err: unknown) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete user.',
      });
    }
  };

  // =========================================================================
  // DEDICATED SUPER ADMIN LOGIN GATE (Separate from Student Login)
  // =========================================================================
  if (!user || adminCheckLoading || !isSuperAdmin) {
    return (
      <div className="min-h-dvh-safe bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
        <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-header)] backdrop-blur-sm pt-safe">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 sm:px-6 h-14 sm:h-16">
            <button
              type="button"
              onClick={onExitAdmin}
              className="inline-flex min-h-[40px] items-center gap-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--accent-primary)] whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span>Return to Torque Titans</span>
            </button>
            <ThemeSwitcher theme={theme} onChange={onChangeTheme} variant="compact" />
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-md rounded-2xl theme-card p-6 sm:p-8 space-y-6">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
                <Lock className="h-6 w-6" />
              </div>
              <div>
                <p className="font-mono text-[11px] font-bold uppercase tracking-widest text-[var(--accent-secondary)]">
                  Restricted RBAC Portal
                </p>
                <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
                  Super Admin Login
                </h1>
              </div>
            </div>

            {!user ? (
              <>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  This administrative console is strictly separated from student login. Authenticate with the authorized Super Admin Google account; backend token verification and Firestore RBAC enforce all privileges.
                </p>

                {authError && (
                  <div className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-xs text-[var(--status-danger)]">
                    {authError}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void onSignIn()}
                  disabled={isSigningIn}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg theme-btn-primary px-5 py-3 text-sm disabled:opacity-60 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>{isSigningIn ? 'Verifying Credentials...' : 'Sign in as Super Admin'}</span>
                </button>
              </>
            ) : adminCheckLoading ? (
              <div className="py-6 text-center text-sm text-[var(--text-muted)]">
                Verifying Super Admin token with backend...
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-4">
                  <div className="flex items-center gap-2 text-sm font-bold text-[var(--status-danger)]">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span>403 — Access Denied</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                    Signed in as <strong className="font-mono">{user.email}</strong>. Student accounts are strictly prohibited from accessing Super Admin controls.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={onExitAdmin}
                    className="flex-1 rounded-lg theme-btn-outline px-4 py-2.5 text-xs font-semibold cursor-pointer"
                  >
                    Back to Student App
                  </button>
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg theme-btn-secondary px-4 py-2.5 text-xs cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Switch Account</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  // =========================================================================
  // AUTHENTICATED SUPER ADMIN DASHBOARD
  // =========================================================================
  const statusStyles: Record<AccountStatus, string> = {
    active: 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)]',
    inactive: 'border-[var(--border-muted)] bg-[var(--bg-surface-2)] text-[var(--text-muted)]',
    blocked: 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)]',
    revoked: 'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--accent-secondary)]',
  };

  return (
    <div className="min-h-dvh-safe bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col pb-safe">
      {/* Top Admin Command Bar */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-subtle)] bg-[var(--bg-header)] backdrop-blur-sm pt-safe">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 sm:gap-4 px-3.5 sm:px-6 lg:px-8 py-2.5 sm:py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--accent-secondary)] truncate">
                <span className="hidden sm:inline">Backend Token Verified · </span>Super Admin
              </p>
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] truncate">
                Torque Titans Command Console
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <div className="hidden sm:block">
              <ThemeSwitcher theme={theme} onChange={onChangeTheme} variant="compact" />
            </div>
            <button
              type="button"
              onClick={onExitAdmin}
              aria-label="Return to Student App"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg theme-btn-outline px-2.5 sm:px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Student App</span>
              <span className="sm:hidden">App</span>
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              aria-label="Sign Out"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg theme-btn-outline px-2.5 sm:px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5 sm:space-y-6">
        {/* Section Tabs */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md px-3 sm:px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'overview'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Activity className="h-3.5 w-3.5 shrink-0" />
              <span>Analytics</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md px-3 sm:px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'users'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Users className="h-3.5 w-3.5 shrink-0" />
              <span>Users ({adminData.metrics.totalUsers})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg theme-btn-primary px-4 py-2 text-xs whitespace-nowrap cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            <span>Add User</span>
          </button>
        </div>

        {feedbackBanner && (
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
              feedbackBanner.type === 'success'
                ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)]'
                : feedbackBanner.type === 'error'
                ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                : 'border-[var(--border-strong)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
            }`}
          >
            <span className="font-medium">{feedbackBanner.text}</span>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              className="p-1 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* =============================================================== */}
        {/* TAB 1: PLATFORM ANALYTICS OVERVIEW                              */}
        {/* =============================================================== */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* 5-Metric Executive Strip */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-5">
              <div className="rounded-xl theme-card p-4 sm:p-5">
                <p className="text-xs font-medium text-[var(--text-muted)]">Registered Users</p>
                <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tabular-nums">
                  {adminData.loading ? '—' : adminData.metrics.totalUsers}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {adminData.metrics.inactiveUsers} inactive
                </p>
              </div>

              <div className="rounded-xl theme-card p-4 sm:p-5">
                <p className="text-xs font-medium text-[var(--text-muted)]">Active Users</p>
                <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-[var(--status-success)] tabular-nums">
                  {adminData.loading ? '—' : adminData.metrics.activeUsers}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">Authorized accounts</p>
              </div>

              <div className="rounded-xl theme-card p-4 sm:p-5">
                <p className="text-xs font-medium text-[var(--text-muted)]">Blocked / Revoked</p>
                <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-[var(--status-danger)] tabular-nums">
                  {adminData.loading ? '—' : adminData.metrics.blockedUsers}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">Access restricted</p>
              </div>

              <div className="rounded-xl theme-card p-4 sm:p-5">
                <p className="text-xs font-medium text-[var(--text-muted)]">Questions in DB</p>
                <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-[var(--accent-primary)] tabular-nums">
                  {adminData.loading ? '—' : adminData.metrics.totalQuestions}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                  Across {adminData.banks.length} banks
                </p>
              </div>

              <div className="col-span-2 md:col-span-1 rounded-xl theme-card p-4 sm:p-5">
                <p className="text-xs font-medium text-[var(--text-muted)] flex items-center gap-1">
                  <FileUp className="h-3.5 w-3.5 text-[var(--accent-secondary)]" />
                  <span>Imported MCQs</span>
                </p>
                <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-[var(--accent-secondary)] tabular-nums">
                  {adminData.loading ? '—' : adminData.metrics.importedQuestions}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                  {adminData.metrics.commonBanksCount} shared Common Bank
                  {adminData.metrics.commonBanksCount === 1 ? '' : 's'}
                </p>
              </div>
            </div>

            {/* Charts & Activity Split */}
            <div className="grid gap-5 lg:grid-cols-12 lg:gap-6">
              {/* Module-Wise Question Distribution */}
              <section className="lg:col-span-7 min-w-0 rounded-xl theme-card p-4 sm:p-6">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                      <Database className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
                      <span>Module-Wise Question Distribution</span>
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      Total central database questions vs. document-imported items per CAR-66 module.
                    </p>
                  </div>
                </div>

                {adminData.metrics.moduleDistribution.length === 0 ? (
                  <div className="mt-6 py-12 text-center text-xs text-[var(--text-muted)]">
                    No questions indexed in Firestore yet.
                  </div>
                ) : (
                  <div className="mt-5 h-52 sm:h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={adminData.metrics.moduleDistribution}
                        margin={{ top: 8, right: 16, left: -12, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                        <XAxis
                          dataKey="module"
                          tick={{ fontSize: 11, fill: 'var(--chart-axis)' }}
                        />
                        <YAxis tick={{ fontSize: 11, fill: 'var(--chart-axis)' }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: 'var(--bg-surface)',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--text-primary)',
                            borderRadius: '8px',
                            fontSize: '12px',
                          }}
                        />
                        <Bar
                          dataKey="count"
                          name="Total Questions"
                          fill="var(--accent-primary)"
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="importedCount"
                          name="Imported MCQs"
                          fill="var(--accent-secondary)"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </section>

              {/* User Activity & Recent Registrations */}
              <section className="lg:col-span-5 space-y-6">
                <div className="rounded-xl theme-card p-6">
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    User Activity Statistics
                  </h2>
                  <div className="mt-4 grid grid-cols-3 gap-3">
                    <div className="rounded-lg border border-[var(--border-muted)] bg-[var(--bg-surface-2)] p-3">
                      <p className="text-[11px] text-[var(--text-muted)]">Total Exams</p>
                      <p className="mt-1 font-mono text-xl font-bold text-[var(--text-primary)] tabular-nums">
                        {adminData.metrics.totalSessions}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--border-muted)] bg-[var(--bg-surface-2)] p-3">
                      <p className="text-[11px] text-[var(--text-muted)]">Avg Score</p>
                      <p className="mt-1 font-mono text-xl font-bold text-[var(--accent-primary)] tabular-nums">
                        {adminData.metrics.avgPlatformScore}%
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--border-muted)] bg-[var(--bg-surface-2)] p-3">
                      <p className="text-[11px] text-[var(--text-muted)]">Pass Rate</p>
                      <p className="mt-1 font-mono text-xl font-bold text-[var(--status-success)] tabular-nums">
                        {adminData.metrics.passRate}%
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl theme-card p-6">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[var(--text-primary)]">
                      Recently Registered Users
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('users')}
                      className="text-xs font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      Manage all →
                    </button>
                  </div>
                  <div className="mt-3 divide-y divide-[var(--border-muted)]">
                    {adminData.users.slice(0, 5).map((u) => (
                      <div key={u.uid} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {u.displayName}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)] truncate">
                            {u.email} · Cat {u.targetCategory}
                          </p>
                        </div>
                        <span
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${statusStyles[u.status]}`}
                        >
                          {u.status}
                        </span>
                      </div>
                    ))}
                    {adminData.users.length === 0 && (
                      <p className="py-4 text-xs text-[var(--text-muted)]">
                        No users registered yet.
                      </p>
                    )}
                  </div>
                </div>
              </section>
            </div>
          </div>
        )}

        {/* =============================================================== */}
        {/* TAB 2: COMPLETE USER MANAGEMENT (Cards on iPhone, Table on iPad/Laptop) */}
        {/* =============================================================== */}
        {activeTab === 'users' && (
          <section className="rounded-xl theme-card overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-[var(--border-muted)] p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by name, email, or CAR-66 category..."
                  className="w-full min-h-[40px] rounded-lg theme-input pl-9 pr-3 py-2 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'active', 'inactive', 'blocked', 'revoked'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`min-h-[36px] rounded-md px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer ${
                      statusFilter === st
                        ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                        : 'bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Mobile Touch User Cards (iPhone 14 <768px) */}
            <div className="md:hidden divide-y divide-[var(--border-muted)]">
              {filteredUsers.map((u) => {
                const isSelfAdmin =
                  u.email.toLowerCase() === (user.email || '').toLowerCase();
                const permsText =
                  [
                    u.permissions.canImportOCR ? 'Import' : null,
                    u.permissions.canCreateBanks ? 'Banks' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Restricted';

                return (
                  <div key={u.uid} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                            {u.displayName}
                          </span>
                          {u.role === 'admin' && (
                            <span className="font-mono text-[10px] font-bold uppercase text-[var(--accent-secondary)]">
                              [Admin]
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--text-muted)] truncate">{u.email}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${statusStyles[u.status]}`}
                      >
                        {u.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--border-muted)] bg-[var(--bg-surface-2)] p-2.5 text-[11px]">
                      <div>
                        <span className="text-[var(--text-muted)]">Category: </span>
                        <span className="font-mono font-bold text-[var(--accent-primary)]">
                          Cat {u.targetCategory}
                        </span>
                      </div>
                      <div className="text-right font-mono text-[var(--text-secondary)] truncate">
                        {permsText}
                      </div>
                      <div className="font-mono text-[var(--text-muted)] tabular-nums">
                        Reg: {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                      </div>
                      <div className="text-right font-mono text-[var(--text-muted)] tabular-nums">
                        Login:{' '}
                        {u.lastLoginAt && u.lastLoginAt > 0
                          ? new Date(u.lastLoginAt).toLocaleDateString()
                          : 'Never'}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(u)}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handlePasswordReset(u.email)}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>Reset PW</span>
                      </button>

                      {!isSelfAdmin && (
                        <>
                          {u.status !== 'active' ? (
                            <button
                              type="button"
                              onClick={() => void handleStatusChange(u, 'active')}
                              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-2 text-xs font-semibold text-[var(--status-success)] cursor-pointer"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              <span>Activate</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleStatusChange(u, 'inactive')}
                              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
                            >
                              <UserX className="h-3.5 w-3.5" />
                              <span>Deactivate</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              void handleStatusChange(
                                u,
                                u.status === 'blocked' ? 'active' : 'blocked'
                              )
                            }
                            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-semibold text-[var(--status-danger)] cursor-pointer"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>{u.status === 'blocked' ? 'Unblock' : 'Block'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleStatusChange(u, 'revoked')}
                            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 text-xs font-semibold text-[var(--accent-secondary)] cursor-pointer"
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            <span>Revoke</span>
                          </button>

                          {confirmDeleteUid === u.uid ? (
                            <button
                              type="button"
                              onClick={() => void handleDeleteUser(u)}
                              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[var(--status-danger)] px-3 py-2 text-xs font-bold text-white cursor-pointer"
                            >
                              <span>Confirm Revoke</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUid(u.uid)}
                              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs font-semibold text-[var(--text-muted)] hover:border-[var(--status-danger-border)] hover:text-[var(--status-danger)] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Revoke Access</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {filteredUsers.length === 0 && (
                <div className="px-6 py-10 text-center text-xs text-[var(--text-muted)]">
                  No users match your current search or filter.
                </div>
              )}
            </div>

            {/* Full User Table (iPad 11" & Laptop >=768px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-muted)] bg-[var(--bg-surface-2)] font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-5 py-3">User & Role</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Permissions</th>
                    <th className="px-4 py-3">Registered / Last Login</th>
                    <th className="px-5 py-3 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-muted)]">
                  {filteredUsers.map((u) => {
                    const isSelfAdmin =
                      u.email.toLowerCase() === (user.email || '').toLowerCase();
                    return (
                      <tr key={u.uid} className="hover:bg-[var(--bg-surface-hover)]/40">
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-[var(--text-primary)]">
                            {u.displayName}
                            {u.role === 'admin' && (
                              <span className="ml-2 font-mono text-[10px] uppercase text-[var(--accent-secondary)]">
                                [Admin]
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">{u.email}</div>
                        </td>

                        <td className="px-4 py-3.5 font-mono font-bold text-[var(--accent-primary)]">
                          Cat {u.targetCategory}
                        </td>

                        <td className="px-4 py-3.5">
                          <span
                            className={`inline-block rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${statusStyles[u.status]}`}
                          >
                            {u.status}
                          </span>
                        </td>

                        <td className="px-4 py-3.5 font-mono text-[11px] text-[var(--text-secondary)]">
                          {[
                            u.permissions.canImportOCR ? 'Import' : null,
                            u.permissions.canCreateBanks ? 'Banks' : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Restricted'}
                        </td>

                        <td className="px-4 py-3.5 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                          <div>
                            Reg: {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                          </div>
                          <div>
                            Login:{' '}
                            {u.lastLoginAt && u.lastLoginAt > 0
                              ? new Date(u.lastLoginAt).toLocaleDateString()
                              : 'Never'}
                          </div>
                        </td>

                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(u)}
                              title="Edit profile, category & permissions"
                              className="rounded-md border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>

                            {!isSelfAdmin && (
                              <>
                                {u.status !== 'active' ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleStatusChange(u, 'active')}
                                    title="Activate / Unblock user"
                                    className="rounded-md border border-[var(--status-success-border)] p-1.5 text-[var(--status-success)] hover:bg-[var(--status-success-bg)] cursor-pointer"
                                  >
                                    <UserCheck className="h-3.5 w-3.5" />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => void handleStatusChange(u, 'inactive')}
                                    title="Deactivate account"
                                    className="rounded-md border border-[var(--border-subtle)] p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                                  >
                                    <UserX className="h-3.5 w-3.5" />
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleStatusChange(
                                      u,
                                      u.status === 'blocked' ? 'active' : 'blocked'
                                    )
                                  }
                                  title={u.status === 'blocked' ? 'Unblock user' : 'Block user'}
                                  className="rounded-md border border-[var(--status-danger-border)] p-1.5 text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => void handleStatusChange(u, 'revoked')}
                                  title="Revoke access"
                                  className="rounded-md border border-[var(--status-warn-border)] p-1.5 text-[var(--accent-secondary)] hover:bg-[var(--status-warn-bg)] cursor-pointer"
                                >
                                  <ShieldAlert className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => void handlePasswordReset(u.email)}
                              title="Send password reset"
                              className="rounded-md border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] cursor-pointer"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                            </button>

                            {!isSelfAdmin &&
                              (confirmDeleteUid === u.uid ? (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteUser(u)}
                                  className="rounded-md bg-[var(--status-danger)] px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                                >
                                  Confirm
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUid(u.uid)}
                                  title="Revoke user access"
                                  className="rounded-md border border-[var(--border-subtle)] p-1.5 text-[var(--text-muted)] hover:border-[var(--status-danger-border)] hover:text-[var(--status-danger)] cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {filteredUsers.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-6 py-10 text-center text-xs text-[var(--text-muted)]"
                      >
                        No users match your current search or filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {/* Add / Edit User Modal (Bottom Sheet on iPhone, Centered on iPad/Laptop) */}
      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4">
          <div className="sheet-slide-up w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-xl theme-card p-5 sm:p-6 pb-safe sm:pb-6 shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />
            <div className="flex items-center justify-between border-b border-[var(--border-muted)] pb-3">
              <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
                {modalMode === 'add' ? (
                  <>
                    <Plus className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span>Add New User</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span>Edit User Profile & Permissions</span>
                  </>
                )}
              </h2>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                aria-label="Close modal"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g., Arjun Sharma"
                    className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="candidate@example.com"
                    className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    CAR-66 Category
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as LicenseCategory)}
                    className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-xs font-semibold"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        Cat {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    Role
                  </label>
                  <div className="mt-1 rounded-lg theme-input px-3 py-2 text-xs font-semibold">Student</div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    Account Status
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as AccountStatus)}
                    className="mt-1 w-full rounded-lg theme-input px-3 py-2 text-xs font-semibold"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="blocked">Blocked</option>
                    <option value="revoked">Revoked</option>
                  </select>
                </div>
              </div>

              <div className="rounded-lg border border-[var(--border-muted)] bg-[var(--bg-surface-2)] p-3.5 space-y-2">
                <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Individual Feature Permissions
                </p>
                <label className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer">
                  <span>Import Question Bank (TXT, DOC, DOCX, PDF)</span>
                  <input
                    type="checkbox"
                    checked={formPermissions.canImportOCR}
                    onChange={(e) =>
                      setFormPermissions((p) => ({ ...p, canImportOCR: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer">
                  <span>Create & Manage Question Banks</span>
                  <input
                    type="checkbox"
                    checked={formPermissions.canCreateBanks}
                    onChange={(e) =>
                      setFormPermissions((p) => ({ ...p, canCreateBanks: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[var(--accent-primary)]"
                  />
                </label>
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="min-h-[44px] rounded-lg theme-btn-outline px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="min-h-[44px] rounded-lg theme-btn-primary px-4 py-2 text-xs disabled:opacity-60 cursor-pointer"
                >
                  {savingUser ? 'Saving...' : modalMode === 'add' ? 'Create User' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
