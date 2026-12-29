"use client";

import { KeyRound } from "lucide-react";
import { useState } from "react";
import { PasswordInput } from "./PasswordInput";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";

/**
 * Shared by the Account page (an admin changing their password by choice)
 * and /set-password (a staff member forced to, right after being invited
 * or reset) — same form either way, since the API's own current-password
 * requirement doubles as the invite flow: the "current" password is
 * whatever came in the invite email.
 */
export function ChangePasswordPanel({ onDone }: { onDone?: () => void } = {}) {
  const { setSession } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    if (newPassword !== confirmPassword) {
      setError("New passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.changePassword(currentPassword, newPassword);
      // The server issues a fresh token for this session and ends every
      // other one — swap it in so this tab keeps working without a re-login.
      setSession(res.token, res.user);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSaved(true);
      onDone?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="admin-card overflow-hidden">
      <div className="flex items-center gap-2.5 border-b border-[var(--border-faint)] px-5 py-4">
        <KeyRound className="h-4 w-4 text-[#b58f1d] dark:text-gold-400" strokeWidth={2} aria-hidden />
        <h2 className="text-[15px] font-extrabold text-ink">Change password</h2>
      </div>

      <div className="space-y-4 p-5">
        <div className="max-w-sm space-y-1.5">
          <label className="text-xs font-medium text-ink-500" htmlFor="currentPassword">
            Current password
          </label>
          <PasswordInput
            id="currentPassword"
            placeholder="••••••••••••"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full rounded-xl border border-[var(--border-faint)] px-3.5 py-2.5 text-sm outline-none focus:border-gold"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-ink-500" htmlFor="newPassword">
              New password
            </label>
            <PasswordInput
              id="newPassword"
              placeholder="••••••••••••"
              required
              minLength={6}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-faint)] px-3.5 py-2.5 text-sm outline-none focus:border-gold"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-ink-500" htmlFor="confirmPassword">
              Confirm new password
            </label>
            <PasswordInput
              id="confirmPassword"
              placeholder="••••••••••••"
              required
              minLength={6}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-faint)] px-3.5 py-2.5 text-sm outline-none focus:border-gold"
            />
          </div>
        </div>

        {error && (
          <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}
        {saved && <p className="text-xs font-semibold text-green">Password updated.</p>}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-ink-500">
            Any other device you&apos;re signed in on will be signed out.
          </p>
          <button
            type="submit"
            disabled={busy}
            className="admin-btn-gold h-10 px-5 text-xs font-bold"
          >
            {busy ? "Updating…" : "Update password"}
          </button>
        </div>
      </div>
    </form>
  );
}
