import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { checkForUpdates, type UpdateInfo } from '../services/updateChecker';

const DISMISS_STORAGE_KEY = 'cajanube_update_dismissed_v1';
const POSTPONE_MS = 24 * 60 * 60 * 1000;

interface DismissedRecord {
  version: string;
  until: number;
}

function isVersionPostponed(version: string): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<DismissedRecord>;
    return (
      parsed.version === version &&
      typeof parsed.until === 'number' &&
      Date.now() < parsed.until
    );
  } catch {
    return false;
  }
}

function postponeVersion(version: string) {
  try {
    const payload: DismissedRecord = {
      version,
      until: Date.now() + POSTPONE_MS,
    };
    localStorage.setItem(DISMISS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function UpdateBanner() {
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let checkedSuccessfully = false;

    const runCheck = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const result = await checkForUpdates();
      checkedSuccessfully = true;
      if (cancelled || !result) return;
      if (isVersionPostponed(result.version)) return;
      setUpdate(result);
    };

    const handleOnline = () => {
      if (!checkedSuccessfully) {
        void runCheck();
      }
    };

    void runCheck();
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  if (!update || dismissed) {
    return null;
  }

  const displayVersion = update.version.replace(/^v/i, '');

  const handleDismiss = () => {
    postponeVersion(displayVersion);
    setDismissed(true);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print relative z-20 shrink-0 bg-slate-900 text-slate-100 border-b border-slate-800 px-3 sm:px-4 py-2 flex items-center justify-between gap-2.5 text-xs"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="font-medium text-slate-100 truncate">
          Nueva actualización disponible{' '}
          <span className="font-mono tabular-nums text-teal-300">
            (v{displayVersion})
          </span>
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <a
          href={update.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1.5 min-h-[32px] px-3 rounded-md bg-teal-600 hover:bg-teal-500 text-white font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Descargar .exe</span>
        </a>

        <button
          type="button"
          onClick={handleDismiss}
          className="inline-flex items-center justify-center gap-1 min-h-[32px] px-2.5 rounded-md text-slate-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          aria-label="Posponer aviso de actualización"
          title="Posponer aviso"
        >
          <span className="hidden sm:inline">Posponer</span>
          <X className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>
    </div>
  );
}
