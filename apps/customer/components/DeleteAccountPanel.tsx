"use client";

import { Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { PasswordInput } from "./PasswordInput";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";

/** Self-service account deletion (Google Play User Data policy). Shown only to customers while Admin allows it. */
export function DeleteAccountPanel({ confirmFirst = false }: { confirmFirst?: boolean } = {}) {
  const { user, logout } = useAuth();
  const [status, setStatus] = useState<{ enabled: boolean; blocker: string | null } | null>(null);
  const [request, setRequest] = useState(0);
  const [statusError, setStatusError] = useState(false);
  const passwordId = useId();
  const confirmId = useId();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let active = true;
    if (user?.id) api.accountDeletionStatus().then((s) => {
      if (active) { setStatus(s); setStatusError(false); }
    }).catch(() => { if (active) setStatusError(true); });
    return () => { active = false; };
  }, [user?.id, request]);

  if (!user) return null;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (confirmFirst && !confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      await api.deleteAccount(user?.passwordSet ? password : undefined);
      logout();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  if (confirmFirst) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-ink-500">
          Permanently removes your profile name, phone, email, photo and saved places, and signs you out everywhere. This cannot be undone. We retain order, payment, safety and support records where needed, which may contain details from the original transaction.
        </p>
        {statusError ? (
          <div className="space-y-2">
            <p role="alert" className="text-sm text-ink">Couldn’t check deletion eligibility.</p>
            <button type="button" className="min-h-11 rounded-full border border-[var(--border-faint)] px-4 text-sm font-bold text-ink" onClick={() => { setStatusError(false); setStatus(null); setRequest((n) => n + 1); }}>Retry</button>
            <a className="ml-3 text-sm underline" href="https://peebee.online/delete-account">Get deletion help</a>
          </div>
        ) : !status ? (
          <p role="status" className="text-sm text-ink-500">Checking deletion eligibility…</p>
        ) : !status.enabled || status.blocker ? (
          <div className="space-y-1">
            <p role="alert" className="text-sm text-ink">{status.blocker ?? "Account deletion is currently unavailable."}</p>
            <a className="text-sm underline" href="https://peebee.online/delete-account">Get deletion help</a>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-3">
            {user.passwordSet && (
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-500" htmlFor={passwordId}>Password</label>
                <PasswordInput id={passwordId} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
              </div>
            )}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-500" htmlFor={confirmId}>Type DELETE to confirm</label>
              <input id={confirmId} required autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
            </div>
            {error && !confirming && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={busy || confirm !== "DELETE"} className="min-h-12 w-full rounded-full bg-gold px-4 text-sm font-bold text-ink-gold disabled:opacity-60">
              Delete my account
            </button>
            {confirming && (
              <div className="acct-sheet-root is-centered" role="presentation">
                <div className="acct-scrim" onClick={() => !busy && setConfirming(false)} aria-hidden />
                <div className="acct-sheet is-centered" role="alertdialog" aria-modal="true" aria-label="Delete account permanently?">
                  <div className="acct-sheet-title"><h2>Delete account permanently?</h2></div>
                  {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
                  <div className="a-confirm-actions">
                    <button type="button" className="d-btn d-btn-outline" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
                    <button type="submit" className="d-btn a-btn-danger" disabled={busy}>{busy ? "Deleting…" : "Delete"}</button>
                  </div>
                </div>
              </div>
            )}
          </form>
        )}
      </div>
    );
  }

  return (
    <section className="home-card space-y-3">
      <div className="flex items-center gap-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold">
          <Trash2 className="h-4.5 w-4.5" strokeWidth={1.75} aria-hidden />
        </span>
        <h2 className="text-sm font-semibold text-ink">Delete account</h2>
      </div>
      <p className="text-sm text-ink-500">
        Permanently removes your profile name, phone, email, photo and saved places, and signs you out everywhere. This cannot be undone. We retain order, payment, safety and support records where needed, which may contain details from the original transaction.
      </p>
      {statusError ? (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-ink">Couldn’t check deletion eligibility.</p>
          <button type="button" className="min-h-11 rounded-full border border-[var(--border-faint)] px-4 text-sm font-bold text-ink" onClick={() => { setStatusError(false); setStatus(null); setRequest((n) => n + 1); }}>Retry</button>
          <a className="ml-3 text-sm underline" href="https://peebee.online/delete-account">Get deletion help</a>
        </div>
      ) : !status ? (
        <p role="status" className="text-sm text-ink-500">Checking deletion eligibility…</p>
      ) : !status.enabled || status.blocker ? (
        <div className="space-y-1">
          <p role="alert" className="text-sm text-ink">{status.blocker ?? "Account deletion is currently unavailable."}</p>
          <a className="text-sm underline" href="https://peebee.online/delete-account">Get deletion help</a>
        </div>
      ) : !open ? (
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 w-full rounded-full border border-[var(--border-faint)] px-4 text-sm font-bold text-ink">
          Delete my account
        </button>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3">
          {user.passwordSet && (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-500" htmlFor={passwordId}>Password</label>
              <PasswordInput id={passwordId} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor={confirmId}>Type DELETE to confirm</label>
            <input id={confirmId} required autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
          </div>
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={busy || confirm !== "DELETE"} className="min-h-11 w-full rounded-full bg-gold px-4 text-sm font-bold text-ink-gold disabled:opacity-60">
            {busy ? "Deleting…" : "Permanently delete my account"}
          </button>
        </form>
      )}
    </section>
  );
}
