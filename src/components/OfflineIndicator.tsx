import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[76px] md:bottom-4 inset-x-4 sm:inset-x-auto sm:left-4 z-50 flex items-center gap-2.5 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--status-warn)] shadow-md backdrop-blur-sm"
    >
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>Offline mode — Practice continues using cached banks; cloud sync resumes when online.</span>
    </div>
  );
};
