"use client";

import { Copy, RefreshCw, Smartphone, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useStudio } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";

/** Screen 24: Add a helper device bottom sheet. */
export function HelperSheet({ open, onClose, streamId }: { open: boolean; onClose: () => void; streamId: string }) {
  const { api, helperHref } = useStudio();
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loadingCode, setLoadingCode] = useState(false);

  const mintCode = () => {
    setLoadingCode(true);
    setError(null);
    api.liveHelperCode(streamId)
      .then((r) => setCode(r.code))
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoadingCode(false));
  };

  useEffect(() => {
    if (!open || code) return;
    mintCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, code, streamId]);

  if (!open) return null;
  const formatted = code ? `${code.slice(0, 3)} ${code.slice(3)}` : "··· ···";
  async function copy() {
    if (!code) return;
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* visible on screen */ }
  }
  return (
    <div className="cs-overlay" role="dialog" aria-modal="true" aria-label="Add a helper device">
      <button type="button" className="cs-overlay-bg" aria-label="Close" onClick={onClose} />
      <div className="cs-sheet">
        <div className="cs-sheet-handle" aria-hidden><span /></div>
        <div className="cs-sheet-head">
          <h2>Add a helper device</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="cs-sheet-x"><X aria-hidden /></button>
        </div>
        <div className="cs-sheet-body">
          {error ? (
            <p role="alert" className="cs-notice cs-notice--error">{error}</p>
          ) : (
            <button type="button" onClick={() => void copy()} aria-label="Copy the helper code" className="w-full rounded-2xl bg-[rgb(var(--surface-muted))] py-5 text-center text-3xl font-extrabold tracking-[0.22em] text-ink tabular-nums">
              {formatted}
            </button>
          )}
          <button type="button" disabled={loadingCode} onClick={mintCode} className="cs-btn cs-btn--outline cs-full">
            <RefreshCw aria-hidden className={loadingCode ? "animate-spin" : ""} />{loadingCode ? "Generating…" : "New code"}
          </button>
          <div className="cs-action-row">
            <span className="cs-action-row-ico" aria-hidden><Smartphone /></span>
            <div className="cs-action-row-copy">
              <b>On the other phone</b>
              <small>Studio › Go live › Helper device ({helperHref})</small>
            </div>
          </div>
          {copied && <p role="status" className="text-center text-xs font-bold text-[rgb(var(--color-green))]">Copied</p>}
        </div>
        <div className="cs-sheet-foot">
          <button type="button" onClick={() => void copy()} disabled={!code} className="cs-btn cs-btn--gold cs-full">
            <Copy aria-hidden />{copied ? "Copied" : "Copy code"}
          </button>
        </div>
      </div>
    </div>
  );
}
