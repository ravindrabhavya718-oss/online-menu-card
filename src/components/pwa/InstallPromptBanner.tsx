import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function InstallPromptBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (!deferredPrompt || dismissed) return null;

  const handleInstall = async () => {
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  };

  return (
    <aside
      aria-label="Install application"
      className="no-print fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl border border-[#C9A45C]/40 bg-[#141416] px-4 py-3 text-[#FAF7F2] shadow-2xl"
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold text-[#E6C98B]">Install RK RESTAURANT</p>
        <p className="truncate text-xs text-[#D7D0C4]">Quick access on your device home screen</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={handleInstall}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#C9A45C] px-3.5 py-2 text-xs font-semibold text-[#141416] transition hover:bg-[#E6C98B]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Install
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss install banner"
          className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[#D7D0C4] hover:bg-white/10"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
