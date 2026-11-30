import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { DriveBrowseItem, DriveSourceMapping, QuestionBank } from '../types';

const STANDARD_CAR66_MODULES = [
  'ALL',
  'M01',
  'M02',
  'M03',
  'M04',
  'M05',
  'M06',
  'M07A',
  'M08',
  'M09A',
  'M10',
  'M11A',
  'M12',
  'M13',
  'M14',
  'M15',
  'M16',
  'M17A',
];

interface Breadcrumb {
  id: string;
  name: string;
}

interface DriveSourcePickerModalProps {
  open: boolean;
  initialModuleCode: string;
  banks: QuestionBank[];
  driveSources: DriveSourceMapping[];
  driveAccessToken: string | null;
  isConnectingDrive: boolean;
  driveAuthError: string | null;
  onConnectDrive: () => Promise<string | null>;
  onClearDriveToken: () => void;
  onAddDriveSource: (input: {
    moduleCode: string;
    driveFileId: string;
    name: string;
    mimeType: string;
    isFolder: boolean;
    webViewLink?: string;
  }) => Promise<string>;
  onRemoveDriveSource: (sourceId: string) => Promise<void>;
  onClose: () => void;
}

function GoogleGIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatMimeLabel(mimeType: string, isFolder: boolean): string {
  if (isFolder) return 'Folder';
  if (mimeType === 'application/pdf') return 'PDF';
  if (mimeType === 'application/vnd.google-apps.document') return 'Google Doc';
  if (mimeType.includes('wordprocessingml')) return 'DOCX';
  if (mimeType.startsWith('text/')) return 'Text';
  if (mimeType.startsWith('image/')) return 'Image';
  return 'File';
}

export const DriveSourcePickerModal: React.FC<DriveSourcePickerModalProps> = ({
  open,
  initialModuleCode,
  banks,
  driveSources,
  driveAccessToken,
  isConnectingDrive,
  driveAuthError,
  onConnectDrive,
  onClearDriveToken,
  onAddDriveSource,
  onRemoveDriveSource,
  onClose,
}) => {
  const [selectedModule, setSelectedModule] = useState<string>(
    (initialModuleCode || 'ALL').toUpperCase()
  );
  const [breadcrumbs, setBreadcrumbs] = useState<Breadcrumb[]>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [items, setItems] = useState<DriveBrowseItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [mutatingId, setMutatingId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedModule((initialModuleCode || 'ALL').toUpperCase());
      setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
      setSearchInput('');
      setActiveSearch('');
      setFetchError(null);
    }
  }, [open, initialModuleCode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const moduleOptions = useMemo(() => {
    const set = new Set<string>(STANDARD_CAR66_MODULES);
    banks.forEach((b) => {
      if (b.moduleCode) set.add(b.moduleCode.toUpperCase());
    });
    if (selectedModule) set.add(selectedModule.toUpperCase());
    return Array.from(set);
  }, [banks, selectedModule]);

  const mappedForSelectedModule = useMemo(() => {
    const target = selectedModule.toUpperCase();
    return driveSources.filter((s) => s.moduleCode.toUpperCase() === target);
  }, [driveSources, selectedModule]);

  const mappedIdLookup = useMemo(() => {
    const map = new Map<string, string>();
    mappedForSelectedModule.forEach((s) => map.set(s.driveFileId, s.id));
    return map;
  }, [mappedForSelectedModule]);

  const currentFolderId = breadcrumbs[breadcrumbs.length - 1]?.id || 'root';

  const loadDriveFiles = useCallback(
    async (token: string, folderId: string, queryText: string) => {
      setLoading(true);
      setFetchError(null);
      try {
        const params = new URLSearchParams();
        if (queryText.trim()) {
          params.set('q', queryText.trim());
        } else {
          params.set('folderId', folderId);
        }

        const res = await fetch(`/api/drive/files?${params.toString()}`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const data = (await res.json()) as {
          files?: DriveBrowseItem[];
          error?: string;
          message?: string;
        };

        if (res.status === 401 || data.error === 'DRIVE_TOKEN_EXPIRED') {
          onClearDriveToken();
          setItems([]);
          setFetchError(
            data.message || 'Your Google Drive session expired. Reconnect below to browse files.'
          );
          return;
        }
        if (!res.ok) {
          throw new Error(data.error || data.message || 'Unable to load Google Drive files.');
        }

        setItems(Array.isArray(data.files) ? data.files : []);
      } catch (err: unknown) {
        setFetchError(err instanceof Error ? err.message : 'Unable to browse Google Drive.');
      } finally {
        setLoading(false);
      }
    },
    [onClearDriveToken]
  );

  useEffect(() => {
    if (!open || !driveAccessToken) return;
    void loadDriveFiles(driveAccessToken, currentFolderId, activeSearch);
  }, [open, driveAccessToken, currentFolderId, activeSearch, loadDriveFiles]);

  if (!open) return null;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveSearch(searchInput.trim());
  };

  const handleOpenFolder = (folder: DriveBrowseItem) => {
    setActiveSearch('');
    setSearchInput('');
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const handleJumpBreadcrumb = (index: number) => {
    setActiveSearch('');
    setSearchInput('');
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
  };

  const handleToggleLink = async (item: DriveBrowseItem) => {
    setMutatingId(item.id);
    try {
      const existingSourceId = mappedIdLookup.get(item.id);
      if (existingSourceId) {
        await onRemoveDriveSource(existingSourceId);
      } else {
        await onAddDriveSource({
          moduleCode: selectedModule,
          driveFileId: item.id,
          name: item.name,
          mimeType: item.mimeType,
          isFolder: item.isFolder,
          webViewLink: item.webViewLink,
        });
      }
    } finally {
      setMutatingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Manage Google Drive Verification Sources"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-slide-up w-full sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-xl theme-card shadow-2xl overflow-hidden">
        <div className="mx-auto mt-2.5 h-1.5 w-11 rounded-full bg-[var(--border-strong)] sm:hidden" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-muted)] px-5 py-4">
          <div className="min-w-0">
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--accent-primary)]">
              GOOGLE DRIVE REFERENCE LIBRARY
            </p>
            <h2 className="mt-0.5 text-lg font-extrabold text-[var(--text-primary)]">
              Map Drive Folders & Manuals
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Read-only access. Link CAR-66 PDFs, Google Docs, DOCX, or folders per module for Gemini verification.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Google Drive source picker"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Module Mapping Selector + Currently Linked Chips */}
        <div className="border-b border-[var(--border-muted)] bg-[var(--bg-surface-2)] px-5 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <label
                htmlFor="drive-module-select"
                className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]"
              >
                Target Module
              </label>
              <select
                id="drive-module-select"
                value={selectedModule}
                onChange={(e) => setSelectedModule(e.target.value)}
                className="min-h-[38px] rounded-lg theme-input px-3 py-1.5 font-mono text-xs font-bold"
              >
                {moduleOptions.map((mod) => (
                  <option key={mod} value={mod}>
                    {mod === 'ALL' ? 'ALL — Global Fallback Manuals' : `Module ${mod}`}
                  </option>
                ))}
              </select>
            </div>
            <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
              {mappedForSelectedModule.length} linked to {selectedModule}
            </span>
          </div>

          {mappedForSelectedModule.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {mappedForSelectedModule.map((src) => (
                <div
                  key={src.id}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  {src.isFolder ? (
                    <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent-secondary)]" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                  )}
                  <span className="truncate max-w-[200px] font-medium">{src.name}</span>
                  <button
                    type="button"
                    onClick={() => void onRemoveDriveSource(src.id)}
                    aria-label={`Remove ${src.name}`}
                    className="ml-0.5 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Main Body: Connect Gate OR Live Drive Browser */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5">
          {!driveAccessToken ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] p-7 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent-primary)]">
                <HardDrive className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  Connect Google Drive to Select Reference Manuals
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)] max-w-md mx-auto">
                  Torque Titans reads your selected CAR-66 PDFs, Google Docs, and folders strictly in read-only mode to verify CBT questions. Your OAuth token stays strictly in memory for this session.
                </p>
              </div>

              {(driveAuthError || fetchError) && (
                <p className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger)]">
                  {driveAuthError || fetchError}
                </p>
              )}

              <button
                type="button"
                disabled={isConnectingDrive}
                onClick={() => void onConnectDrive()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                {isConnectingDrive ? (
                  <Loader2 className="h-4 w-4 animate-spin text-slate-700" />
                ) : (
                  <GoogleGIcon />
                )}
                <span>
                  {isConnectingDrive ? 'Connecting Google Drive...' : 'Sign in with Google Drive'}
                </span>
              </button>
            </div>
          ) : (
            <>
              {/* Search & Refresh Row */}
              <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search Drive folders, PDFs, CAR-66 manuals..."
                    className="w-full min-h-[40px] rounded-lg theme-input pl-9 pr-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[40px] rounded-lg theme-btn-outline px-3.5 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  Search
                </button>
                {activeSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setActiveSearch('');
                    }}
                    className="min-h-[40px] rounded-lg theme-btn-outline px-3 py-2 text-xs font-semibold cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void loadDriveFiles(driveAccessToken, currentFolderId, activeSearch)}
                  aria-label="Refresh Drive list"
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg theme-btn-outline cursor-pointer"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </form>

              {/* Folder Breadcrumbs */}
              {!activeSearch && (
                <nav aria-label="Google Drive folders" className="flex flex-wrap items-center gap-1 text-xs">
                  {breadcrumbs.map((crumb, idx) => {
                    const isLast = idx === breadcrumbs.length - 1;
                    return (
                      <React.Fragment key={crumb.id}>
                        {idx > 0 && (
                          <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
                        )}
                        <button
                          type="button"
                          disabled={isLast}
                          onClick={() => handleJumpBreadcrumb(idx)}
                          className={`rounded px-1.5 py-1 font-medium transition-colors ${
                            isLast
                              ? 'font-bold text-[var(--text-primary)] cursor-default'
                              : 'text-[var(--accent-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer'
                          }`}
                        >
                          {crumb.name}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </nav>
              )}

              {fetchError && (
                <div className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--status-danger)]">
                  {fetchError}
                </div>
              )}

              {/* File List */}
              {loading ? (
                <div className="flex flex-col items-center justify-center py-12 text-xs text-[var(--text-muted)] gap-2.5">
                  <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-primary)]" />
                  <span>Loading your Google Drive files...</span>
                </div>
              ) : items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-8 text-center">
                  <FolderOpen className="mx-auto h-7 w-7 text-[var(--text-muted)]" />
                  <p className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
                    No supported folders or manuals found here
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Supported formats: Folders, PDF, Google Docs, DOCX, TXT, and images.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-muted)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] overflow-hidden">
                  {items.map((item) => {
                    const isLinked = mappedIdLookup.has(item.id);
                    const isBusy = mutatingId === item.id;

                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-[var(--bg-surface-hover)] transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {item.isFolder ? (
                            <button
                              type="button"
                              onClick={() => handleOpenFolder(item)}
                              className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
                            >
                              <Folder className="h-4 w-4 shrink-0 text-[var(--accent-secondary)]" />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-[var(--text-primary)] truncate group-hover:text-[var(--accent-primary)]">
                                  {item.name}
                                </p>
                                <p className="text-[11px] text-[var(--text-muted)]">
                                  Folder · Click to open
                                </p>
                              </div>
                            </button>
                          ) : (
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <FileText className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                                  {item.name}
                                </p>
                                <p className="text-[11px] text-[var(--text-muted)] font-mono">
                                  {formatMimeLabel(item.mimeType, false)}
                                  {item.size > 0 ? ` · ${formatFileSize(item.size)}` : ''}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {item.isFolder && (
                            <button
                              type="button"
                              onClick={() => handleOpenFolder(item)}
                              className="min-h-[34px] rounded-md theme-btn-outline px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                            >
                              Open
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleLink(item)}
                            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                              isLinked
                                ? 'border border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)]'
                                : 'theme-btn-primary'
                            }`}
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : isLinked ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : (
                              <Plus className="h-3.5 w-3.5" />
                            )}
                            <span>{isLinked ? `Linked (${selectedModule})` : `Link to ${selectedModule}`}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-muted)] bg-[var(--bg-surface)] px-5 py-3.5 pb-safe sm:pb-3.5">
          <p className="text-xs text-[var(--text-muted)]">
            Total mapped sources across all modules:{' '}
            <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
              {driveSources.length}
            </span>
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-lg theme-btn-primary px-5 py-2 text-sm whitespace-nowrap cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
