import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-18 left-4 z-50 flex items-center gap-2 rounded-[8px] border border-[#2a2e39] bg-[#131722] px-3.5 py-2 text-xs font-medium text-[#d1d4dc] shadow-lg sm:bottom-4"
    >
      <WifiOff className="h-3.5 w-3.5 text-[#ef5350]" aria-hidden="true" />
      <span>Offline mode — cached shell assets active</span>
    </div>
  );
};
