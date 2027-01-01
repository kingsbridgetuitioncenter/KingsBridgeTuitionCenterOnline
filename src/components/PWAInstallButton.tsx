import React, {useEffect, useState} from 'react';
import {Download, Share, WifiOff, X} from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches) ||
      (window.navigator as unknown as {standalone?: boolean}).standalone === true;
    setIsInstalled(isStandalone);

    const ua = (window.navigator?.userAgent || '').toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const {outcome} = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return isOnline;
}

interface PWAInstallButtonProps {
  compact?: boolean;
  alwaysShow?: boolean;
  fullWidth?: boolean;
  label?: string;
  shareUrlOverride?: string;
  modalTitle?: string;
  modalSubtitle?: string;
  appShortName?: string;
  whatsappText?: string;
}

export const LIVE_APP_URL = 'https://kingsbridgetuitioncenter.github.io/KingsBridgeTuitionCenterOnline/';

export function PWAInstallButton({
  compact = false,
  alwaysShow = false,
  fullWidth = false,
  label = 'Install App',
  shareUrlOverride,
  modalTitle = 'Install KingsBridge Mobile App',
  modalSubtitle = 'Links live to the website — same students, classes, grades & MoMo payments.',
  appShortName = 'KingsBridge',
  whatsappText,
}: PWAInstallButtonProps) {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) return null;
  if (!isInstallable && !isIOS && !alwaysShow) return null;

  const shareUrl =
    shareUrlOverride ||
    (typeof window !== 'undefined' && window.location.hostname.includes('github.io')
      ? `${window.location.origin}${window.location.pathname}`
      : LIVE_APP_URL);

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
    whatsappText ||
      `Install the KingsBridge Tuition Center App on your phone (Android or iPhone)!\nOpen: ${shareUrl}\n\nTap the browser menu and choose "Install app" or "Add to Home Screen" for live classes, whiteboard, grades & MoMo fees.`,
  )}`;

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuide(true);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-1.5 font-semibold border border-kb-emerald-border text-kb-emerald-text bg-kb-surface rounded-md hover:bg-kb-emerald-soft transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          fullWidth ? 'w-full px-4 py-2.5 text-sm' : compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        {isIOS ? <Share className="w-3.5 h-3.5 text-kb-emerald-text" /> : <Download className="w-3.5 h-3.5" />}
        {label}
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-lg bg-kb-surface border border-kb-border p-6 space-y-4 shadow-lg text-left">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-serif text-lg font-semibold text-kb-ink">
                  {modalTitle}
                </h3>
                <p className="text-xs text-kb-muted mt-0.5">
                  {modalSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close"
                className="text-kb-muted hover:text-kb-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-kb-emerald-text uppercase tracking-wide">iPhone / iPad (Safari)</p>
                <ol className="text-sm text-kb-muted space-y-1.5 list-decimal list-inside leading-relaxed">
                  <li>Tap the <strong className="text-kb-ink">Share</strong> button at the bottom of Safari.</li>
                  <li>Scroll down and tap <strong className="text-kb-ink">Add to Home Screen</strong>.</li>
                  <li>Tap <strong className="text-kb-ink">Add</strong> to open {appShortName} like an app.</li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-kb-emerald-text uppercase tracking-wide">Android Phone (Chrome)</p>
                  <ol className="text-sm text-kb-muted space-y-1 list-decimal list-inside leading-relaxed">
                    <li>Open the link below in <strong className="text-kb-ink">Google Chrome</strong>.</li>
                    <li>Tap the <strong className="text-kb-ink">⋮ menu</strong> (top-right corner).</li>
                    <li>Tap <strong className="text-kb-ink">Install app</strong> or <strong className="text-kb-ink">Add to Home screen</strong>.</li>
                  </ol>
                </div>
                <div className="space-y-1.5 pt-2 border-t border-kb-border">
                  <p className="text-xs font-semibold text-kb-emerald-text uppercase tracking-wide">iPhone / iPad (Safari)</p>
                  <ol className="text-sm text-kb-muted space-y-1 list-decimal list-inside leading-relaxed">
                    <li>Open in Safari, tap <strong className="text-kb-ink">Share</strong>, then <strong className="text-kb-ink">Add to Home Screen</strong>.</li>
                  </ol>
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-kb-border space-y-2">
              <p className="text-[11px] font-mono text-kb-muted bg-kb-canvas border border-kb-border rounded px-2.5 py-1.5 break-all">
                {shareUrl}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="px-3 py-2 text-xs font-semibold border border-kb-border text-kb-ink bg-kb-canvas rounded-md hover:bg-kb-subtle cursor-pointer"
                >
                  {copied ? 'Link Copied!' : 'Copy App Link'}
                </button>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] text-center"
                >
                  Share on WhatsApp
                </a>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 text-xs font-semibold text-kb-muted hover:text-kb-ink cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:right-auto z-50 inline-flex items-center gap-2 rounded-md bg-[#13201B] text-[#F9F9F7] border border-[#9C7125]/60 px-4 py-2 text-xs font-medium shadow-sm no-print">
      <WifiOff className="w-3.5 h-3.5 text-kb-brass-text shrink-0" />
      Offline mode — showing saved pages and quizzes.
    </div>
  );
}
