import React, { useState } from 'react';
import {
  BarChart3,
  Bookmark,
  BookOpen,
  Cloud,
  FileUp,
  LayoutDashboard,
  LogIn,
  LogOut,
  Settings,
  ShieldCheck,
  Timer,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  LicenseCategory,
  ThemeMode,
  UserPermissions,
  UserProfile,
  WorkspaceTab,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeSwitcher } from './ThemeSwitcher';

const BRAND_ICON_PATH = '/assets/aistudio/Code_Generated_Image_8dbc8a94.png';
const LICENSE_CATEGORIES: LicenseCategory[] = ['B1.1', 'B1.2', 'B1.3', 'B1.4', 'B2', 'A1', 'A3'];

interface WorkspaceLayoutProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onGoHome: () => void;
  user: User | null;
  profile: UserProfile | null;
  isSuperAdmin: boolean;
  examActive: boolean;
  targetCategory: LicenseCategory;
  permissions: UserPermissions;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeTargetCategory: (cat: LicenseCategory) => void;
  onOpenAdminPortal: () => void;
  isSigningIn: boolean;
  onSignIn: () => Promise<boolean>;
  onSignOut: () => Promise<void>;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'banks', label: 'Question Banks', shortLabel: 'Banks', icon: BookOpen },
  { id: 'import', label: 'Import Bank', shortLabel: 'Import', icon: FileUp },
  { id: 'exam', label: 'Mock Exam', shortLabel: 'Exam', icon: Timer },
  { id: 'bookmarks', label: 'Bookmarks & Review', shortLabel: 'Review', icon: Bookmark },
  { id: 'analytics', label: 'Analytics', shortLabel: 'Stats', icon: BarChart3 },
];

const TAB_TITLES: Record<WorkspaceTab, string> = {
  dashboard: 'Dashboard',
  banks: 'Question Banks',
  import: 'Import Question Bank',
  exam: 'Mock Exam',
  bookmarks: 'Bookmarks & Review',
  analytics: 'Performance Analytics',
};

export const WorkspaceLayout: React.FC<WorkspaceLayoutProps> = ({
  activeTab,
  onSelectTab,
  onGoHome,
  user,
  profile,
  isSuperAdmin,
  examActive,
  targetCategory,
  permissions,
  theme,
  onChangeTheme,
  onChangeTargetCategory,
  onOpenAdminPortal,
  isSigningIn,
  onSignIn,
  onSignOut,
  children,
}) => {
  const [showSettings, setShowSettings] = useState(false);
  const visibleNavItems = isSuperAdmin
    ? NAV_ITEMS
    : NAV_ITEMS.filter((item) => item.id === 'exam' || item.id === 'analytics');

  return (
    <div className="min-h-dvh-safe bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col md:flex-row">
      {/* ================================================================= */}
      {/* TIER 2: iPad 11" Portrait Compact Icon Rail (768px – 1023px)      */}
      {/* ================================================================= */}
      <aside
        aria-label="Tablet navigation rail"
        className={`${examActive ? 'hidden' : 'hidden md:flex'} lg:hidden md:w-[76px] md:flex-col md:fixed md:inset-y-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] z-20 pt-safe pb-safe`}
      >
        <div className="flex items-center justify-center py-3.5 border-b border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={onGoHome}
            aria-label="Torque Titans Home"
            title="Torque Titans Home"
            className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-strong)] shadow-[var(--glow-accent)] cursor-pointer"
          >
            <img src={BRAND_ICON_PATH} alt="Torque Titans" className="h-full w-full object-cover" />
          </button>
        </div>

        <nav className="flex-1 flex flex-col items-center gap-1.5 px-1.5 py-3 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={item.label}
                aria-current={active ? 'page' : undefined}
                className={`w-full min-h-[52px] flex flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[10px] font-semibold transition-all cursor-pointer border ${
                  active
                    ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--border-strong)] shadow-[var(--glow-card)]'
                    : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span className="truncate max-w-full leading-tight">{item.shortLabel}</span>
              </button>
            );
          })}

          {isSuperAdmin && (
            <button
              type="button"
              onClick={onOpenAdminPortal}
              title="Super Admin Portal"
              className="mt-2 w-full min-h-[52px] flex flex-col items-center justify-center gap-1 rounded-xl border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-1 py-1.5 text-[10px] font-bold text-[var(--accent-secondary)] cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Admin</span>
            </button>
          )}
        </nav>

        <div className="border-t border-[var(--border-subtle)] p-2 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            title="Profile & Theme Settings"
            aria-label="Profile & Theme Settings"
            className="flex h-11 w-11 items-center justify-center rounded-xl theme-btn-outline cursor-pointer"
          >
            <Settings className="h-4 w-4 text-[var(--accent-primary)]" />
          </button>

          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              title={`Sign out (${user.email})`}
              aria-label="Sign out"
              className="flex h-11 w-11 items-center justify-center rounded-xl theme-btn-outline cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              title="Sign in with Google"
              aria-label="Sign in with Google"
              className="flex h-11 w-11 items-center justify-center rounded-xl theme-btn-primary disabled:opacity-60 cursor-pointer"
            >
              <LogIn className="h-4 w-4" />
            </button>
          )}
        </div>
      </aside>

      {/* ================================================================= */}
      {/* TIER 3: iPad 11" Landscape & Laptop Full Sidebar (>= 1024px)      */}
      {/* ================================================================= */}
      <aside
        aria-label="Primary sidebar navigation"
        className={examActive ? 'hidden' : 'hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] z-20'}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={onGoHome}
            className="flex items-center gap-2.5 text-base font-extrabold tracking-tight text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
          >
            <img
              src={BRAND_ICON_PATH}
              alt="Torque Titans"
              className="h-9 w-9 rounded-lg object-cover border border-[var(--border-strong)] shadow-[var(--glow-accent)] shrink-0"
            />
            <span className="font-[var(--font-display)] tracking-wider">TORQUE TITANS</span>
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full min-h-[42px] flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition-all whitespace-nowrap cursor-pointer border ${
                  active
                    ? 'bg-[var(--accent-primary-soft)] text-[var(--text-primary)] border-[var(--border-strong)] shadow-[var(--glow-card)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <item.icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}

          {isSuperAdmin && (
            <div className="pt-3 mt-3 border-t border-[var(--border-muted)]">
              <button
                type="button"
                onClick={onOpenAdminPortal}
                className="w-full min-h-[42px] flex items-center gap-3 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2.5 text-xs font-bold uppercase tracking-wider text-[var(--accent-secondary)] hover:brightness-110 transition-all cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Super Admin Portal</span>
              </button>
            </div>
          )}
        </nav>

        <div className="border-t border-[var(--border-subtle)] p-4 space-y-3">
          <PWAInstallButton variant="sidebar" />

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="w-full min-h-[40px] flex items-center justify-between gap-2 rounded-lg theme-btn-outline px-3 py-2 text-xs font-semibold cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Settings className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span>Profile & Theme</span>
            </span>
            <span className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
              {theme}
            </span>
          </button>

          {user ? (
            <div className="space-y-2 pt-1">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {profile?.displayName || user.displayName || 'AME Candidate'}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] truncate">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg theme-btn-outline py-2 text-xs font-semibold cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2 pt-1">
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Practicing locally on this device. Sign in for cloud sync across devices.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                disabled={isSigningIn}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg theme-btn-primary py-2 text-xs disabled:opacity-60 cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* ================================================================= */}
      {/* Main Content Column (offsets cleanly for iPad rail & laptop bar)  */}
      {/* ================================================================= */}
      <div className="flex-1 md:pl-[76px] lg:pl-64 flex flex-col min-h-dvh-safe min-w-0">
        {/* Compact Sticky Context Header (52px mobile, 56px tablet/laptop) */}
        <header className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--bg-header)] backdrop-blur-md pt-safe">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2.5 sm:gap-4 px-3.5 sm:px-6 lg:px-8 h-[52px] md:h-14">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onGoHome}
                className="md:hidden flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg border border-[var(--border-strong)] shrink-0 cursor-pointer"
                aria-label="Torque Titans Home"
              >
                <img src={BRAND_ICON_PATH} alt="Torque Titans" className="h-full w-full object-cover" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="hidden sm:inline font-mono text-xs uppercase tracking-wider text-[var(--accent-primary)] shrink-0">
                  Torque Titans
                </span>
                <span aria-hidden="true" className="hidden sm:inline text-[var(--text-muted)] shrink-0">/</span>
                <span className="font-bold text-[var(--text-primary)] truncate">
                  {TAB_TITLES[activeTab]}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              <span className="hidden xl:inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] whitespace-nowrap">
                <Cloud className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>{user ? 'Cloud Sync Active' : 'Local Practice Mode'}</span>
              </span>

              <div className="hidden sm:block">
                <ThemeSwitcher theme={theme} onChange={onChangeTheme} variant="compact" />
              </div>

              <button
                type="button"
                onClick={() => setShowSettings(true)}
                aria-label="Open profile and theme settings"
                className="inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-lg theme-btn-outline cursor-pointer"
              >
                <Settings className="h-4 w-4 text-[var(--accent-primary)]" />
              </button>

              <div className="hidden sm:block">
                <PWAInstallButton variant="header" />
              </div>

              {!user && (
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="md:hidden min-h-[38px] rounded-lg theme-btn-primary px-3 py-1.5 text-xs whitespace-nowrap cursor-pointer"
                >
                  {isSigningIn ? '...' : 'Sign in'}
                </button>
              )}
              {user && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="md:hidden min-h-[38px] rounded-lg theme-btn-outline px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  Sign out
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className={`flex-1 mx-auto w-full ${examActive ? 'max-w-none px-2 sm:px-4 py-2 pb-24' : 'max-w-7xl px-3.5 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 md:pb-10'} min-w-0`}>
          {children}
        </main>
      </div>

      {/* ================================================================= */}
      {/* TIER 1: iPhone 14 Fixed Bottom Tab Bar (< 768px, safe-area aware) */}
      {/* ================================================================= */}
      <nav
        aria-label="Mobile navigation"
        className={`${examActive ? 'hidden' : 'md:hidden'} fixed bottom-0 inset-x-0 z-20 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-md pb-safe`}
      >
        <div className="grid grid-cols-6 h-14 px-1">
          {visibleNavItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer transition-colors rounded-lg ${
                  active ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                }`}
              >
                <item.icon className="h-[18px] w-[18px] shrink-0" />
                <span className="truncate max-w-full px-0.5">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Profile & Theme Settings Modal (Bottom-Sheet on iPhone, Centered on iPad/Laptop) */}
      {showSettings && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-settings-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSettings(false);
          }}
        >
          <div className="sheet-slide-up w-full sm:max-w-xl max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-xl theme-card p-5 sm:p-6 pb-safe space-y-5 sm:space-y-6">
            <div className="sm:hidden mx-auto h-1 w-10 rounded-full bg-[var(--border-subtle)] -mt-1 mb-1" />

            <div className="flex items-start justify-between gap-4 border-b border-[var(--border-muted)] pb-4">
              <div>
                <h2
                  id="profile-settings-title"
                  className="text-lg font-extrabold tracking-tight text-[var(--text-primary)]"
                >
                  Candidate Profile & Appearance
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Theme preferences and CAR-66 target category persist automatically across sessions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                aria-label="Close settings"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Theme Selection */}
            <div className="space-y-2.5">
              <p className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                Interface Theme
              </p>
              <ThemeSwitcher theme={theme} onChange={onChangeTheme} variant="full" />
            </div>

            {/* Target CAR-66 Category */}
            {isSuperAdmin && <div className="space-y-2">
              <label
                htmlFor="settings-category-select"
                className="block font-mono text-xs font-bold uppercase tracking-wider text-[var(--accent-primary)]"
              >
                Target DGCA CAR-66 / EASA Part-66 Category
              </label>
              <select
                id="settings-category-select"
                value={targetCategory}
                onChange={(e) => onChangeTargetCategory(e.target.value as LicenseCategory)}
                className="w-full min-h-[44px] rounded-lg theme-input px-3 py-2 text-sm font-semibold"
              >
                {LICENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    Category {cat}
                  </option>
                ))}
              </select>
            </div>}

            {/* Account & Permissions Summary */}
            <div className="rounded-lg border border-[var(--border-muted)] bg-[var(--bg-surface-2)] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                    {user ? profile?.displayName || user.displayName || 'AME Candidate' : 'Local Guest Mode'}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    {user ? user.email : 'Sign in with Google to sync theme, banks & exam history to cloud'}
                  </p>
                </div>
                {user && (
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider rounded border border-[var(--border-strong)] bg-[var(--accent-primary-soft)] px-2 py-0.5 text-[var(--accent-primary)] shrink-0">
                    {isSuperAdmin ? 'Super Admin' : profile?.role || 'Student'}
                  </span>
                )}
              </div>

              {isSuperAdmin && <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[var(--border-muted)] text-[11px]">
                <div>
                  <span className="text-[var(--text-muted)] block">Question Bank Import</span>
                  <span
                    className={`font-mono font-bold ${
                      permissions.canImportOCR ? 'text-[var(--status-success)]' : 'text-[var(--status-danger)]'
                    }`}
                  >
                    {permissions.canImportOCR ? 'ENABLED' : 'RESTRICTED'}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block">Custom Banks</span>
                  <span
                    className={`font-mono font-bold ${
                      permissions.canCreateBanks ? 'text-[var(--status-success)]' : 'text-[var(--status-danger)]'
                    }`}
                  >
                    {permissions.canCreateBanks ? 'ENABLED' : 'RESTRICTED'}
                  </span>
                </div>
              </div>}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              {isSuperAdmin ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowSettings(false);
                    onOpenAdminPortal();
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg theme-btn-secondary px-4 py-2 text-xs uppercase tracking-wider cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>Super Admin Portal</span>
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="min-h-[44px] rounded-lg theme-btn-primary px-6 py-2 text-sm cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
