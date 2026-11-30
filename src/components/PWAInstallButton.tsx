import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'hero' | 'sidebar' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleAction = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  // In header/hero/sidebar, only show when directly installable or on iOS; in dedicated install card always show
  if (!isInstallable && !isIOS && variant !== 'card') {
    return null;
  }

  const buttonClasses =
    variant === 'hero'
      ? 'inline-flex items-center gap-2 rounded-lg border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur-sm hover:bg-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : variant === 'sidebar'
      ? 'w-full flex items-center justify-center gap-2 rounded-lg theme-btn-outline px-3 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer'
      : variant === 'card'
      ? 'inline-flex items-center gap-2 rounded-lg theme-btn-primary px-5 py-2.5 text-sm whitespace-nowrap shrink-0 cursor-pointer'
      : 'inline-flex items-center gap-2 rounded-lg theme-btn-outline px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer';

  return (
    <>
      <button type="button" onClick={handleAction} className={buttonClasses}>
        <Download className="h-4 w-4 shrink-0" />
        <span>{isInstallable ? 'Install App' : isIOS ? 'Install on iOS' : 'Install Web App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
        >
          <div className="sheet-slide-up w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-xl theme-card p-5 sm:p-6 pb-safe sm:pb-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <img
                  src="/assets/aistudio/Code_Generated_Image_8dbc8a94.png"
                  alt="Torque Titans"
                  className="h-11 w-11 rounded-xl object-cover border border-[var(--border-strong)] shrink-0"
                />
                <div>
                  <h3 id="install-guide-title" className="text-lg font-bold text-[var(--text-primary)]">
                    Install Torque Titans as an App
                  </h3>
                  <p className="mt-1 text-sm text-[var(--text-muted)]">
                    Launch full-screen from your home screen or desktop dock with offline study access.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-5 space-y-3 text-sm text-[var(--text-secondary)]">
                <li className="flex items-start gap-3">
                  <span className="font-mono text-xs font-semibold text-[var(--accent-primary)] pt-0.5">01.</span>
                  <span>
                    Tap the <strong className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]"><Share className="h-3.5 w-3.5" /> Share</strong> button in your Safari toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="font-mono text-xs font-semibold text-[var(--accent-primary)] pt-0.5">02.</span>
                  <span>
                    Scroll down and choose <strong className="font-semibold text-[var(--text-primary)]">Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="font-mono text-xs font-semibold text-[var(--accent-primary)] pt-0.5">03.</span>
                  <span>
                    Tap <strong className="font-semibold text-[var(--text-primary)]">Add</strong> to install Torque Titans.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-5 space-y-3 text-sm text-[var(--text-secondary)]">
                <li className="flex items-start gap-3">
                  <span className="font-mono text-xs font-semibold text-[var(--accent-primary)] pt-0.5">01.</span>
                  <span>
                    Open Torque Titans directly in Chrome, Edge, or Brave (outside an embedded preview if needed).
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="font-mono text-xs font-semibold text-[var(--accent-primary)] pt-0.5">02.</span>
                  <span>
                    Click the <strong className="font-semibold text-[var(--text-primary)]">Install Torque Titans</strong> icon in your browser address bar, or open the browser menu and select <strong className="font-semibold text-[var(--text-primary)]">Install App</strong>.
                  </span>
                </li>
              </ol>
            )}

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full sm:w-auto min-h-[44px] rounded-lg theme-btn-primary px-5 py-2 text-sm cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
