"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { normalizeUsername, type DiscoverableProfile } from "@peebee/shared/account-username";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";
import { rememberReturnTo } from "../../../lib/return-to";

export default function AccountPublicProfilePage() {
  const { user, ready } = useAuth();
  const { username: handle } = useParams<{ username: string }>();
  const username = normalizeUsername(handle);
  if (user) return <Profile key={`${user.id}:${username}`} username={username} />;
  return <main className="space-y-5 px-5 pb-6 pt-6">
    <h1 className="page-title">Profile</h1>
    {ready && <Link href="/login" onClick={() => rememberReturnTo(`/people/@${encodeURIComponent(username)}`)}
      className="inline-flex rounded-full bg-gold px-4 py-2 font-semibold text-ink">Sign in to view profile</Link>}
  </main>;
}

function Profile({ username }: { username: string }) {
  const [profile, setProfile] = useState<DiscoverableProfile | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api.accountProfileByUsername(username).then(result => {
      if (active) setProfile(result.profile);
    }).catch(cause => { if (active) setError(errorMessage(cause)); });
    return () => { active = false; };
  }, [username]);

  return <main className="space-y-5 px-5 pb-6 pt-6">
    <h1 className="page-title">Profile</h1>
    {profile ? <section className="home-card flex items-center gap-4">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gold/15 text-xl font-semibold text-ink" aria-hidden>
        {(profile.displayName || profile.username).slice(0, 1).toUpperCase()}
      </span>
      <div className="min-w-0 break-words">
        <h2 className="font-semibold text-ink">{profile.displayName || `@${profile.username}`}</h2>
        {profile.displayName && <p className="text-sm text-ink-500">@{profile.username}</p>}
      </div>
    </section> : error ? <p role="alert" className="text-sm text-ink">{error}</p> : <p role="status" className="text-sm text-ink-500">Loading profile…</p>}
    <Link href="/people" className="inline-flex text-sm font-semibold text-ink underline">Find people</Link>
  </main>;
}
