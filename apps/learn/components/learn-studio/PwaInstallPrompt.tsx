"use client";

import { Download, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "peebee_learn_pwa_dismissed";
const emptySubscribe = () => () => {};

export function PwaInstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [manualDismissed, setManualDismissed] = useState(false);
  const storedDismissed = useSyncExternalStore(
    emptySubscribe,
    () => {
      try {
        return window.localStorage.getItem(DISMISS_KEY) === "1";
      } catch {
        return false;
      }
    },
    () => true,
  );

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (!deferred || manualDismissed || storedDismissed) return null;

  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-bold text-ink">Install Peebee Learn</p>
        <p className="text-xs text-ink-500">Study saved courses offline with low data usage.</p>
      </div>
      <button
        type="button"
        onClick={async () => {
          await deferred.prompt();
          const choice = await deferred.userChoice;
          if (choice.outcome === "accepted") setDeferred(null);
        }}
        className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-gold px-3.5 text-xs font-bold text-ink-gold"
      >
        <Download className="h-3.5 w-3.5" aria-hidden />
        <span>Install</span>
      </button>
      <button
        type="button"
        aria-label="Dismiss install prompt"
        onClick={() => {
          setManualDismissed(true);
          try {
            window.localStorage.setItem(DISMISS_KEY, "1");
          } catch {
            /* ignore */
          }
        }}
        className="text-ink-500 hover:text-ink"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
