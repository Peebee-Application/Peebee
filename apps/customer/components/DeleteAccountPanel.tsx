"use client";

import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { PasswordInput } from "./PasswordInput";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";

/** Self-service account deletion (Google Play User Data policy). Shown only to customers while Admin allows it. */
export function DeleteAccountPanel() {
  const { user, logout } = useAuth();
  const [status, setStatus] = useState<{ enabled: boolean; blocker: string | null } | null>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.accountDeletionStatus().then((s) => { if (active) setStatus(s); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  if (!user || !status?.enabled) return null;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.deleteAccount(user?.passwordSet ? password : undefined);
      logout();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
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
        Permanently removes your name, phone, email, photo and saved places, and signs you out everywhere. This cannot be undone. Order and payment records are kept without your personal details.
      </p>
      {status.blocker ? (
        <p role="alert" className="text-sm text-ink">{status.blocker}</p>
      ) : !open ? (
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 w-full rounded-full border border-[var(--border-faint)] px-4 text-sm font-bold text-ink">
          Delete my account
        </button>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3">
          {user.passwordSet && (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-500" htmlFor="deletePassword">Password</label>
              <PasswordInput id="deletePassword" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="deleteConfirm">Type DELETE to confirm</label>
            <input id="deleteConfirm" required autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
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
