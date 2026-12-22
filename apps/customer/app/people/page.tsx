"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Search, ChevronRight } from "lucide-react";
import { normalizeUsername, USERNAME_PATTERN, type DiscoverableProfile } from "@peebee/shared/account-username";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { rememberReturnTo } from "../../lib/return-to";

export default function PeopleSearchPage() {
  const { user, ready } = useAuth();
  return <main className="space-y-5 px-5 pb-6 pt-6">
    <h1 className="page-title">Find people</h1>
    {user ? <PeopleSearch key={user.id} /> : ready && (
      <Link href="/login" onClick={() => rememberReturnTo("/people")} className="inline-flex rounded-full bg-gold px-4 py-2 font-semibold text-ink">
        Sign in to search
      </Link>
    )}
  </main>;
}

function PeopleSearch() {
  const [value, setValue] = useState("");
  const [result, setResult] = useState<{ query: string; profiles: DiscoverableProfile[]; minPrefixLength: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function search(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const query = normalizeUsername(value);
    setResult(null);
    setError("");
    if (!USERNAME_PATTERN.test(query)) {
      setError("Enter a username using letters, numbers or underscores.");
      return;
    }
    setBusy(true);
    try {
      setResult({ query, ...await api.searchAccountUsernames(query) });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <form className="home-card space-y-3" onSubmit={search}>
      <label className="block space-y-2">
        <span className="text-sm font-semibold text-ink">Search by username</span>
        <input type="search" className="w-full rounded-xl px-3 py-2.5" value={value} maxLength={65} placeholder="@username"
          autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy}
          onChange={event => { setValue(event.target.value); setResult(null); setError(""); }} />
      </label>
      <button className="inline-flex items-center gap-2 rounded-full bg-gold px-4 py-2 font-semibold text-ink disabled:opacity-50" disabled={busy || !value.trim()}>
        <Search className="h-4 w-4" aria-hidden />{busy ? "Searching…" : "Search"}
      </button>
    </form>
    {error && <p role="alert" className="text-sm text-ink">{error}</p>}
    {result && !result.profiles.length && <p role="status" className="text-sm text-ink-500">
      {result.query.length < result.minPrefixLength
        ? `No exact match. Enter at least ${result.minPrefixLength} characters to search by the start of a username.`
        : `No usernames match @${result.query}.`}
    </p>}
    {!!result?.profiles.length && <ul className="space-y-2" aria-label="Matching profiles">
      {result.profiles.map(profile => <li key={profile.username}>
        <Link href={`/people/@${profile.username}`} className="home-card flex items-center gap-3 !py-3 text-ink">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold/15 font-semibold" aria-hidden>
            {(profile.displayName || profile.username).slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 break-words">
            {profile.displayName && <span className="block font-semibold">{profile.displayName}</span>}
            <span className="block text-sm text-ink-500">@{profile.username}</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-ink-500" aria-hidden />
        </Link>
      </li>)}
    </ul>}
  </>;
}
