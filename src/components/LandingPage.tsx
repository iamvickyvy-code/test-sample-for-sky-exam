import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  Brain,
  CloudCog,
  FileUp,
  Menu,
  ShieldCheck,
  Smartphone,
  Timer,
  X,
} from 'lucide-react';
import { STARTER_BANKS } from '../data/starterBanks';
import type { ThemeMode } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeSwitcher } from './ThemeSwitcher';

const BRAND_ICON_PATH = '/assets/aistudio/Code_Generated_Image_8dbc8a94.png';
const HERO_IMAGE_PATH = '/src/assets/images/hero_helicopter_aviation_1795687052741.jpg';
const TURBINE_IMAGE_PATH = '/src/assets/images/aviation_turbine_module_1795687052325.jpg';

const FEATURES = [
  {
    icon: FileUp,
    title: 'Direct Question Bank Import',
    desc: 'Upload existing CAR-66 MCQ banks in TXT, DOC, DOCX, or PDF with automatic multi-format recognition, editable validation preview, and duplicate protection.',
  },
  {
    icon: Timer,
    title: 'Instant Practice & CBT Exam Modes',
    desc: 'Switch between Instant Practice with animated haptic answer feedback or full Timed CBT simulations with negative marking and flag palettes.',
  },
  {
    icon: BookOpenCheck,
    title: '3-Tier Smart Explanations',
    desc: 'Preserves original source explanations verbatim, searches verified EASA/FAA/DGCA references when missing, and caches every explanation permanently.',
  },
  {
    icon: Brain,
    title: 'Adaptive Spaced Repetition',
    desc: 'Automatically prioritizes missed and low-accuracy questions using SM-2 scheduling so weak ATA chapters stay sharp before exam day.',
  },
  {
    icon: CloudCog,
    title: 'Cloud Sync & Auto-Save',
    desc: 'Every question bank, theme preference, answer, and exam clock tick syncs automatically across desktop, tablet, and mobile.',
  },
  {
    icon: BarChart3,
    title: 'CAR-66 Readiness Analytics',
    desc: 'Monitor score trends, weak topics, and module pass rates directly against the statutory 75% DGCA CAR-66 & EASA Part-66 benchmark.',
  },
];

interface LandingPageProps {
  isSignedIn: boolean;
  isSigningIn: boolean;
  authError: string | null;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onSignIn: () => Promise<boolean>;
  onEnterWorkspace: (initialModuleCode?: string) => void;
  onOpenAdminPortal: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  isSignedIn,
  isSigningIn,
  authError,
  theme,
  onChangeTheme,
  onSignIn,
  onEnterWorkspace,
  onOpenAdminPortal,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [turbineImgFailed, setTurbineImgFailed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleGetStarted = async () => {
    setMobileMenuOpen(false);
    if (isSignedIn) {
      onEnterWorkspace();
      return;
    }
    const ok = await onSignIn();
    if (ok) {
      onEnterWorkspace();
    }
  };

  return (
    <div className="min-h-dvh-safe bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Adaptive Top Bar (390px iPhone -> 834px iPad -> 1440px Laptop) */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-header)] backdrop-blur-md pt-safe">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 sm:gap-6 px-4 sm:px-6 h-14 sm:h-16">
          <a
            href="#top"
            className="flex items-center gap-2 sm:gap-2.5 text-sm sm:text-lg font-extrabold tracking-wider text-[var(--text-primary)] whitespace-nowrap shrink-0"
          >
            <img
              src={BRAND_ICON_PATH}
              alt="Torque Titans"
              className="h-9 w-9 sm:h-10 sm:w-10 rounded-lg object-cover border border-[var(--border-strong)] shadow-[var(--glow-accent)] shrink-0"
            />
            <span className="font-[var(--font-display)]">TORQUE TITANS</span>
          </a>

          <nav className="hidden md:flex items-center gap-5 lg:gap-7 text-sm font-semibold text-[var(--text-secondary)]">
            <a href="#capabilities" className="hover:text-[var(--accent-primary)] transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#modules" className="hover:text-[var(--accent-primary)] transition-colors whitespace-nowrap shrink-0">
              Modules
            </a>
            <a href="#install" className="hover:text-[var(--accent-primary)] transition-colors whitespace-nowrap shrink-0">
              Install App
            </a>
            <button
              type="button"
              onClick={() => onEnterWorkspace()}
              className="hover:text-[var(--accent-primary)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Practice
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:block">
              <ThemeSwitcher theme={theme} onChange={onChangeTheme} variant="compact" />
            </div>
            <button
              type="button"
              onClick={onOpenAdminPortal}
              className="hidden lg:inline-flex items-center gap-1.5 rounded-lg theme-btn-outline px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-secondary)]" />
              <span>Admin</span>
            </button>
            <button
              type="button"
              onClick={handleGetStarted}
              disabled={isSigningIn}
              className="min-h-[40px] rounded-lg theme-btn-primary px-3.5 sm:px-4 py-2 text-xs sm:text-sm whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              {isSignedIn ? 'Workspace' : isSigningIn ? 'Signing in...' : 'Get Started'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className="md:hidden flex h-10 w-10 items-center justify-center rounded-lg theme-btn-outline cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Slide-Down Navigation Drawer (iPhone 14) */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-4 space-y-4">
            <div className="flex flex-col space-y-1">
              <a
                href="#capabilities"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] flex items-center rounded-lg px-3 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                Capabilities
              </a>
              <a
                href="#modules"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] flex items-center rounded-lg px-3 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                CAR-66 Modules
              </a>
              <a
                href="#install"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] flex items-center rounded-lg px-3 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                Install App
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onEnterWorkspace();
                }}
                className="min-h-[44px] flex items-center rounded-lg px-3 text-left text-sm font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                Try Instant Practice
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAdminPortal();
                }}
                className="min-h-[44px] flex items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold text-[var(--accent-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Super Admin Login</span>
              </button>
            </div>

            <div className="border-t border-[var(--border-muted)] pt-3 flex items-center justify-between gap-3">
              <span className="font-mono text-xs uppercase text-[var(--text-muted)]">Theme</span>
              <ThemeSwitcher theme={theme} onChange={onChangeTheme} variant="compact" />
            </div>
          </div>
        )}
      </header>

      <main id="top">
        {/* Cyber Aviation Hero */}
        <section className="relative isolate overflow-hidden bg-[#050505] border-b border-[var(--border-subtle)]">
          {!heroImgFailed ? (
            <img
              src={HERO_IMAGE_PATH}
              alt="Twin-turbine utility helicopter inside an aviation maintenance hangar at dusk"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center opacity-50"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-br from-[#050505] via-slate-950 to-cyan-950"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-[#050505]/85 via-[#050505]/65 to-[#050505]/95"
          />

          <div className="relative mx-auto max-w-5xl px-4 sm:px-6 py-14 sm:py-24 lg:py-28 text-center text-white">
            <p className="font-mono text-[11px] sm:text-sm font-bold uppercase tracking-[0.16em] sm:tracking-[0.2em] text-[#00F5FF]">
              DGCA CAR-66 <span aria-hidden="true" className="mx-1.5 sm:mx-2 text-[#FFE600]">/</span> EASA PART-66 CBT PLATFORM
            </p>
            <h1 className="mx-auto mt-4 sm:mt-5 max-w-4xl text-[clamp(2rem,6vw,3.75rem)] font-extrabold uppercase leading-[1.08] tracking-tight [text-wrap:balance]">
              <span className={theme === 'cyber' ? 'heading-outline' : 'text-white'}>
                MASTER YOUR CAR-66
              </span>{' '}
              <span className="text-[#FFE600]">EXAMS</span>
            </h1>
            <p className="mx-auto mt-5 sm:mt-6 max-w-2xl text-sm sm:text-base lg:text-lg leading-relaxed text-slate-200">
              Next-generation examination simulator for aircraft maintenance engineers. Import existing MCQ banks from TXT, DOC, DOCX, or PDF files with full validation, drill with instant haptic feedback and verified references, and sync your readiness everywhere.
            </p>

            <div className="mt-8 sm:mt-10 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleGetStarted}
                disabled={isSigningIn}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#00F5FF] px-6 py-3 text-sm font-extrabold uppercase tracking-wider text-[#050505] hover:bg-[#5FFAFA] shadow-[0_0_24px_rgba(0,245,255,0.35)] transition-all whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
              >
                <span>{isSignedIn ? 'Open Workspace' : 'Sign in with Google'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onEnterWorkspace()}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#FFE600] bg-[#FFE600]/12 px-6 py-3 text-sm font-bold uppercase tracking-wider text-[#FFE600] backdrop-blur-sm hover:bg-[#FFE600]/22 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Try Instant Practice
              </button>
              <div className="flex justify-center">
                <PWAInstallButton variant="hero" />
              </div>
            </div>

            {authError && (
              <p className="mx-auto mt-4 max-w-md text-xs text-amber-300" role="alert">
                {authError}
              </p>
            )}
          </div>
        </section>

        {/* Core Capabilities Grid */}
        <section id="capabilities" className="mx-auto max-w-6xl px-4 sm:px-6 py-14 sm:py-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-[var(--accent-primary)]">
              FLIGHT DECK CAPABILITIES
            </p>
            <h2 className="mt-2 text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight [text-wrap:balance] heading-cyber-accent">
              Everything you need to pass at 75%+
            </h2>
            <p className="mt-3 text-sm sm:text-base text-[var(--text-secondary)]">
              Engineered around DGCA CAR-66 and EASA Part-66 modules, structured document bank imports, and instant technical feedback.
            </p>
          </div>

          <div className="mt-10 sm:mt-12 grid gap-4 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div
                key={f.title}
                className="rounded-xl theme-card-interactive p-5 sm:p-6"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
                  <f.icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 sm:mt-5 text-base sm:text-lg font-bold text-[var(--text-primary)]">
                  {f.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">{f.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Starter Modules Showcase */}
        <section id="modules" className="border-y border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-14 sm:py-20">
            <div className="grid gap-8 lg:gap-10 lg:grid-cols-12 lg:items-stretch">
              <div className="lg:col-span-5 flex flex-col">
                <div className="relative flex-1 min-h-[220px] sm:min-h-[280px] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[#050505]">
                  {!turbineImgFailed ? (
                    <img
                      src={TURBINE_IMAGE_PATH}
                      alt="Aircraft maintenance engineer inspecting commercial turbofan compressor blades"
                      referrerPolicy="no-referrer"
                      onError={() => setTurbineImgFailed(true)}
                      className="h-full w-full object-cover object-center"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center text-slate-300">
                      <img
                        src={BRAND_ICON_PATH}
                        alt="Torque Titans"
                        className="h-14 w-14 rounded-xl object-cover border border-white/15"
                      />
                      <p className="mt-3 text-sm font-semibold text-white">CAR-66 & Part-66 Syllabus Ready</p>
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/65 to-transparent p-5 sm:p-6 text-white">
                    <p className="font-mono text-xs font-bold text-[#00F5FF] tabular-nums">
                      5 STARTER MODULES · 35 VERIFIED QUESTIONS
                    </p>
                    <p className="mt-1 text-sm sm:text-base font-semibold">
                      Ready for immediate Instant Practice, Timed CBT, or Document Bank Imports
                    </p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 flex flex-col justify-between">
                <div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--text-primary)] [text-wrap:balance]">
                    Pre-loaded CAR-66 syllabus banks
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                    Launch directly into Aviation Legislation, Gas Turbine Engines, Aeroplane Systems, Helicopter Aerodynamics, and Maintenance Practices — or import your own TXT, DOC, DOCX, and PDF question banks.
                  </p>

                  <div className="mt-6 divide-y divide-[var(--border-muted)] border-y border-[var(--border-muted)]">
                    {STARTER_BANKS.map((bank) => (
                      <div
                        key={bank.key}
                        className="flex items-center justify-between gap-3 py-3.5"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[var(--text-primary)] truncate">{bank.title}</p>
                          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                            <span className="font-mono text-[var(--accent-primary)]">{bank.moduleCode}</span>
                            <span aria-hidden="true" className="mx-1.5">·</span>
                            <span>Cat {bank.category}</span>
                            <span aria-hidden="true" className="mx-1.5">·</span>
                            <span className="tabular-nums">{bank.questions.length} Qs</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onEnterWorkspace(bank.moduleCode)}
                          className="min-h-[40px] inline-flex items-center font-mono text-xs font-bold uppercase tracking-wider text-[var(--accent-primary)] hover:underline whitespace-nowrap shrink-0 cursor-pointer px-2"
                        >
                          Practice →
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Installable Progressive Web App Section */}
        <section id="install" className="mx-auto max-w-6xl px-4 sm:px-6 py-14 sm:py-20">
          <div className="flex flex-col items-start justify-between gap-6 sm:gap-8 rounded-xl theme-card p-6 sm:p-10 md:flex-row md:items-center">
            <div className="max-w-xl">
              <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[var(--accent-secondary)]">
                <Smartphone className="h-4 w-4" />
                <span>Installable Mobile & Desktop App</span>
              </div>
              <h2 className="mt-2 text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--text-primary)]">
                Study anywhere — even offline in the hangar
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                Install Torque Titans directly to your iPhone, iPad, Android, or desktop home screen. Runs full-screen without browser clutter, caches your study interface offline, and syncs completed exams to the cloud as soon as you reconnect.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0 w-full md:w-auto">
              <PWAInstallButton variant="card" />
              <button
                type="button"
                onClick={() => onEnterWorkspace()}
                className="min-h-[44px] rounded-lg theme-btn-outline px-5 py-2.5 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Web App
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] py-8 pb-safe">
        <div className="mx-auto flex max-w-6xl flex-col sm:flex-row items-center justify-between gap-4 px-4 sm:px-6 text-xs text-[var(--text-muted)] text-center sm:text-left">
          <div className="flex items-center gap-2.5">
            <img
              src={BRAND_ICON_PATH}
              alt="Torque Titans"
              className="h-6 w-6 rounded-md object-cover border border-[var(--border-subtle)]"
            />
            <span>Torque Titans — built for DGCA CAR-66 & EASA Part-66 aspirants.</span>
          </div>
          <button
            type="button"
            onClick={onOpenAdminPortal}
            className="min-h-[40px] inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors cursor-pointer"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-secondary)]" />
            <span>Super Admin Login</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
