"use client";

import { useEffect, useState, type FormEvent } from "react";
import { normalizeUsername, USERNAME_PATTERN, type AccountUsername } from "./account-username.js";
import type { createApiClient } from "./api-client.js";

type Props = {
  api: Pick<ReturnType<typeof createApiClient>, "accountUsername" | "saveAccountUsername">;
  className: string;
  inputClassName: string;
  buttonClassName: string;
};

export function AccountUsernameSettings({ api, className, inputClassName, buttonClassName }: Props) {
  const [account, setAccount] = useState<AccountUsername | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    api.accountUsername().then(result => {
      if (!active) return;
      setAccount(result);
      setDraft(result.username ?? "");
    }).catch(() => { if (active) setError("Could not load your username."); });
    return () => { active = false; };
  }, [api, retry]);

  const username = normalizeUsername(draft);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!account?.canEdit || busy || username === account.username) return;
    setNotice("");
    setError("");
    if (!USERNAME_PATTERN.test(username) || username.length < account.minLength || username.length > account.maxLength) {
      setError("Enter a username that matches the requirements below.");
      return;
    }
    setBusy(true);
    try {
      const saved = await api.saveAccountUsername(username);
      setAccount({ ...account, username: saved.username });
      setDraft(saved.username);
      setNotice(`@${saved.username} saved.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your username.");
    } finally {
      setBusy(false);
    }
  }

  if (!account && error) return <div className={className}>
    <p role="alert">{error}</p>
    <button type="button" className={buttonClassName} onClick={() => { setError(""); setRetry(value => value + 1); }}>Try again</button>
  </div>;
  if (!account?.canEdit) return account?.username ? <p className={className}>@{account.username}</p> : null;

  return <form className={className} onSubmit={save}>
    <label className="block space-y-1">
      <span>{account.username ? `Username · @${account.username}` : "Username"}</span>
      <input
        className={inputClassName}
        placeholder="@username"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={draft}
        maxLength={Math.max(account.maxLength, account.username?.length ?? 0) + 1}
        disabled={busy}
        onChange={event => { setDraft(event.target.value); setNotice(""); setError(""); }}
      />
    </label>
    <p className="text-sm">{account.minLength}–{account.maxLength} letters, numbers or underscores.</p>
    <button className={buttonClassName} disabled={busy || !username || username === account.username}>
      {busy ? "Saving…" : "Save username"}
    </button>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </form>;
}
