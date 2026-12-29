"use client";

import { AtSign, User } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { normalizeUsername, USERNAME_PATTERN, type AccountUsername } from "@peebee/shared/account-username";
import { AccountSheet } from "../header-drawer/AccountSheet";
import { ProfilePhoto } from "../ProfilePhoto";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

type Status =
  | { kind: "none" }
  | { kind: "checking" }
  | { kind: "available" }
  | { kind: "taken" }
  | { kind: "invalid" }
  | { kind: "reserved" };

const STATUS_LABEL: Record<Status["kind"], string> = {
  none: "",
  checking: "Checking",
  available: "Available",
  taken: "Taken",
  invalid: "Invalid",
  reserved: "Taken",
};

export function ProfileEditSheet({
  account,
  focusUsername = false,
  onClose,
  onSaved,
}: {
  account: AccountUsername | null;
  focusUsername?: boolean;
  onClose: () => void;
  onSaved: (next: { name?: string; username?: string | null }) => void;
}) {
  const { user, updateUser } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [draft, setDraft] = useState(account?.username ?? "");
  const [status, setStatus] = useState<Status>({ kind: "none" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [photoVersion, setPhotoVersion] = useState(0);
  const usernameRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const canEditUsername = !!account?.canEdit;
  const minLength = account?.minLength || 3;
  const maxLength = account?.maxLength || 30;
  const username = normalizeUsername(draft);
  const current = account?.username ?? null;

  useEffect(() => {
    const target = focusUsername && canEditUsername ? usernameRef.current : nameRef.current;
    const id = window.setTimeout(() => target?.focus({ preventScroll: true }), 280);
    return () => window.clearTimeout(id);
  }, [focusUsername, canEditUsername]);

  useEffect(() => {
    if (!canEditUsername) return;
    if (!username || username === current) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the availability pill when the field is empty or unchanged
      setStatus(username && username === current ? { kind: "available" } : { kind: "none" });
      return;
    }
    if (!USERNAME_PATTERN.test(username) || username.length < minLength || username.length > maxLength) {
      setStatus({ kind: "invalid" });
      return;
    }
    setStatus({ kind: "checking" });
    let live = true;
    const id = window.setTimeout(() => {
      api.accountUsernameAvailable(username)
        .then((r) => {
          if (!live) return;
          if (r.available) setStatus({ kind: "available" });
          else setStatus({ kind: r.reason === "invalid" ? "invalid" : r.reason === "reserved" ? "reserved" : "taken" });
        })
        .catch(() => { if (live) setStatus({ kind: "none" }); });
    }, 400);
    return () => { live = false; window.clearTimeout(id); };
  }, [username, current, canEditUsername, minLength, maxLength]);

  const trimmedName = name.trim();
  const nameChanged = !!trimmedName && trimmedName !== (user?.name ?? "");
  const usernameChanged = canEditUsername && !!username && username !== current;
  const usernameBlocked = usernameChanged && (status.kind === "taken" || status.kind === "invalid" || status.kind === "reserved" || status.kind === "checking");
  const canSave = !busy && (!!trimmedName) && (nameChanged || usernameChanged) && !usernameBlocked;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setError("");
    const next: { name?: string; username?: string | null } = {};
    try {
      if (nameChanged) {
        const saved = await api.updateMyDisplayName(trimmedName);
        if (user) updateUser({ ...user, name: saved.name });
        next.name = saved.name;
      }
      if (usernameChanged) {
        const saved = await api.saveAccountUsername(username);
        next.username = saved.username;
      }
      onSaved(next);
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
      if (next.name) onSaved(next);
    } finally {
      setBusy(false);
    }
  }

  const initial = (user?.name?.trim()?.[0] ?? "P").toUpperCase();

  return (
    <AccountSheet title="Edit profile" onClose={onClose}>
      <form className="a-edit" onSubmit={save}>
        <div className="a-edit-avatar">
          <ProfilePhoto size="lg" initials={initial} version={photoVersion} onSaved={() => setPhotoVersion((v) => v + 1)} />
        </div>

        <label className="a-edit-label" htmlFor="a-edit-name">Name</label>
        <div className="a-edit-field">
          <User size={20} strokeWidth={2} aria-hidden className="a-edit-ico" />
          <input
            id="a-edit-name"
            ref={nameRef}
            value={name}
            maxLength={80}
            autoComplete="name"
            disabled={busy}
            onChange={(e) => { setName(e.target.value); setError(""); }}
          />
        </div>

        {canEditUsername && (
          <>
            <label className="a-edit-label" htmlFor="a-edit-username">Username</label>
            <div className={`a-edit-field${focusUsername || draft ? " is-focus" : ""}`}>
              <AtSign size={20} strokeWidth={2} aria-hidden className="a-edit-ico" />
              <input
                id="a-edit-username"
                ref={usernameRef}
                value={draft}
                placeholder="username"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={maxLength + 1}
                disabled={busy}
                onChange={(e) => { setDraft(e.target.value); setError(""); }}
              />
              {status.kind !== "none" && (
                <span className={`a-edit-pill is-${status.kind}`} role="status">
                  <span className="a-edit-dot" aria-hidden />
                  {STATUS_LABEL[status.kind]}
                </span>
              )}
            </div>
          </>
        )}

        {error && <p className="a-edit-error" role="alert">{error}</p>}

        <button type="submit" className="a-edit-save" disabled={!canSave}>{busy ? "Saving…" : "Save"}</button>
      </form>
    </AccountSheet>
  );
}
