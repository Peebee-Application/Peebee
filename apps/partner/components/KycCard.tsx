"use client";

import { useEffect, useState } from "react";
import type { CarConfig } from "@peebee/shared";
import { api, errorMessage } from "../lib/api";
import { useAuth, type PartnerMode } from "../lib/auth-context";
import { compressImage } from "../lib/image-compress";
import { CAR_DOCUMENT_LABELS, documentProgress, documentStatusMessage, type CarDocumentKind as Kind } from "../lib/onboarding";

/** Show the current configured identity checklist, independently of staff approval. */
export function KycCard({ mode }: { mode: PartnerMode }) {
  const { me, refreshMe } = useAuth();
  const [kyc, setKyc] = useState<CarConfig["kyc"] | null>(null);
  const [policyState, setPolicyState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState<Kind | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    api.getCarConfig().then((c) => {
      if (!current) return;
      setKyc(c.kyc ?? null);
      setPolicyState(c.kyc ? "ready" : "unavailable");
    }).catch(() => {
      if (current) { setKyc(null); setPolicyState("unavailable"); }
    });
    return () => { current = false; };
  }, [reload]);

  const status = mode === "owner" ? me?.ownerStatus : me?.driverStatus;
  if (!me || !status) return null;
  const progress = documentProgress(mode, kyc, me.documents);
  function refreshChecklist() {
    setPolicyState("loading");
    void refreshMe();
    setReload((n) => n + 1);
  }
  if (policyState !== "ready" || !progress) {
    return (
      <section className="home-card space-y-3" aria-live="polite">
        <p className="text-xl font-bold text-ink">Identity document requirements</p>
        <p className="text-base text-ink-500">{policyState === "loading" ? "Checking the current requirements…" : "Current requirements or upload status are unavailable. This is not a completed checklist."}</p>
        {policyState !== "loading" && <button type="button" onClick={refreshChecklist} className="min-h-12 rounded-full bg-gold/15 px-4 text-base font-bold text-ink">Refresh checklist</button>}
      </section>
    );
  }
  // Once approved with every configured document on file, the profile needs no upload prompt.
  if (status === "approved" && progress.missing.length === 0) return null;

  async function upload(kind: Kind, file: File | undefined) {
    if (!file || busy || status === "none") return;
    setBusy(kind);
    setError("");
    try {
      await api.carUploadDocument(kind, await compressImage(file));
      await refreshMe();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="home-card space-y-3">
      <div aria-live="polite">
        <p className="text-xl font-bold text-ink">Identity document checklist</p>
        <p className="text-base text-ink-500">{progress.onFile.length} of {progress.required.length} required uploads on file.</p>
        <p className="text-base text-ink-500">{documentStatusMessage(status, progress)}</p>
        {progress.required.length > 0 && <p className="text-sm text-ink-500">Uploaded means a file is on record, not that it has been verified. Only Peebee staff can review these files.</p>}
      </div>
      {progress.required.map((kind) => {
        const onFile = progress.onFile.includes(kind);
        return status === "none" ? (
          <div key={kind} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-faint)] p-3">
            <span className="text-base font-bold text-ink">{CAR_DOCUMENT_LABELS[kind]}</span><span className="text-sm text-ink-500">{onFile ? "On file" : "Prepare this document"}</span>
          </div>
        ) : (
          <label key={kind} className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border-faint)] p-3 focus-within:ring-2 focus-within:ring-gold">
            <span>
              <span className="block text-xl font-bold text-ink">{CAR_DOCUMENT_LABELS[kind]}</span>
              <span className="block text-base text-ink-500" aria-live="polite">{busy === kind ? "Uploading…" : onFile ? "File on record" : "Not uploaded yet"}</span>
            </span>
            <span className="flex min-h-12 items-center rounded-full bg-gold/15 px-4 text-lg font-bold text-ink">{onFile ? "Replace" : "Upload photo"}</span>
            <input type="file" accept="image/*" aria-label={`${onFile ? "Replace" : "Upload"} ${CAR_DOCUMENT_LABELS[kind]}`} className="sr-only" disabled={busy !== null} onChange={(e) => { void upload(kind, e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        );
      })}
      <button type="button" disabled={busy !== null} onClick={refreshChecklist} className="min-h-12 rounded-full bg-gold/15 px-4 text-base font-bold text-ink disabled:opacity-50">Refresh checklist</button>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-lg text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
    </section>
  );
}
