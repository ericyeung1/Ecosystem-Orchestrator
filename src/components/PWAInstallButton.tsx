import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="eco-touch inline-flex items-center gap-2 rounded-[8px] bg-[#2962ff] px-4 py-2 text-xs font-medium text-white hover:bg-[#1e53e5] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#2962ff] focus-visible:outline-offset-2"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="eco-touch inline-flex items-center gap-2 rounded-[8px] border border-[#2a2e39] bg-[#131722] px-3 py-2 text-xs font-medium text-[#d1d4dc] hover:bg-[#1c2231] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Share className="h-4 w-4" aria-hidden="true" />
          Install on iOS
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="eco-card w-full max-w-sm p-6">
              <div className="flex items-start justify-between gap-4">
                <h3 id="ios-install-title" className="text-base font-semibold text-[#d1d4dc]">
                  Add Ecosystem Shell to Home Screen
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close instructions"
                  className="eco-touch flex h-9 w-9 items-center justify-center rounded-[8px] text-[#787b86] hover:bg-[#1c2231] hover:text-[#d1d4dc] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-[#d1d4dc]/90 list-decimal pl-5">
                <li>Tap the Share button in the Safari toolbar.</li>
                <li>Scroll down and choose Add to Home Screen.</li>
                <li>Open EcoShell from your Home Screen to enable standalone mode and iOS Web Push alerts.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="eco-touch mt-5 w-full rounded-[8px] bg-[#2962ff] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1e53e5] transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
