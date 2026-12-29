"use client";

import { ChevronRight, Fingerprint, LogOut, Search, Settings, Shield, Wallet } from "lucide-react";
import Link from "next/link";
import { ChannelEntryCard } from "../../components/channels/ChannelEntryCard";
import { AccountProfileDetails } from "@peebee/shared/account-profile-details";
import { AccountUsernameSettings } from "@peebee/shared/account-username-settings";
import { Privacy } from "../people/People";
import { ProfilePhoto } from "../../components/ProfilePhoto";
import { PracticeModeCard } from "../../components/PracticeMode";
import { SavedLocations } from "../../components/SavedLocations";
import { useAuth } from "../../lib/auth-context";
import {api,errorMessage} from "../../lib/api";
import {useState} from "react";
import { useTranslate } from "../../lib/i18n";

export default function AccountPage() {
  const t = useTranslate();
  const [securityError,setSecurityError]=useState('');
  const { user, logout, updateUser } = useAuth();

  return (
    <div className="space-y-5 px-5 pb-6 pt-6">
      <h1 className="page-title">{t("account_title")}</h1>

      <Link
        href="/account/identity"
        className="home-card flex items-center gap-3 !rounded-2xl !py-3 text-sm font-semibold text-ink"
      >
        <Fingerprint className="h-5 w-5 text-gold" strokeWidth={1.75} aria-hidden />
        <span className="flex-1">Identity &amp; biometrics</span>
        <ChevronRight className="h-4 w-4 text-ink-500" aria-hidden />
      </Link>

      <button type="button" className="home-card flex w-full items-center gap-3 text-left" onClick={()=>{setSecurityError('');void api.manageAccountSecurity().catch(e=>setSecurityError(errorMessage(e)));}}><Shield className="h-5 w-5 text-gold"/>Authenticator and recovery codes</button>
      {securityError&&<p role="alert">{securityError}</p>}
      <section className="home-card flex items-center gap-3">
        <ProfilePhoto />
        <span>
          <span className="block text-[15px] font-bold text-ink">{user?.name ?? "—"}</span>
          {user?.accountCode && <span className="mt-1 block font-mono text-xs text-ink-500">Peebee ID · {user.accountCode}</span>}
        </span>
      </section>

      <Link
        href="/wallet"
        className="home-card flex items-center gap-3 !rounded-2xl !py-3 text-sm font-semibold text-ink"
      >
        <Wallet className="h-5 w-5 text-gold" strokeWidth={1.75} aria-hidden />
        {t("nav_wallet")}
      </Link>

      <ChannelEntryCard />

      {user && <Link href="/people" className="home-card flex items-center gap-3 !rounded-2xl !py-3 text-sm font-semibold text-ink">
        <Search className="h-5 w-5 text-gold" aria-hidden />
        <span className="flex-1">Find people</span>
        <ChevronRight className="h-4 w-4 text-ink-500" aria-hidden />
      </Link>}

      {user && <Privacy key={user.id} />}
      {user && <AccountProfileDetails key={user.id} user={user} api={api} onUpdated={updateUser} recoveryHref="/forgot-password"
        className="home-card space-y-4" inputClassName="w-full rounded-xl px-3 py-2.5"
        buttonClassName="rounded-full bg-gold px-4 py-2 text-sm font-semibold text-ink disabled:opacity-50" />}
      {user && <AccountUsernameSettings key={user.id} api={api} className="home-card space-y-3" inputClassName="w-full rounded-xl px-3 py-2.5" buttonClassName="rounded-full bg-gold px-4 py-2 font-semibold text-ink disabled:opacity-50" />}

      <PracticeModeCard role="customer" />

      <SavedLocations />

      <Link
        href="/settings"
        className="home-card flex items-center gap-3 !rounded-2xl !py-3 text-sm font-semibold text-ink"
      >
        <Settings className="h-5 w-5 text-gold" strokeWidth={1.75} aria-hidden />
        <span className="flex-1">Settings</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-500/60" strokeWidth={1.75} aria-hidden />
      </Link>

      {user?.role === "admin" && (
        <Link
          href="/admin"
          className="home-card flex items-center gap-3 !rounded-2xl !py-3 text-sm font-semibold text-ink"
        >
          <Shield className="h-5 w-5 text-green" strokeWidth={1.75} aria-hidden />
          Rider verification (admin)
        </Link>
      )}

      <button
        onClick={logout}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-[var(--border-faint)] px-4 text-sm font-bold text-ink"
      >
        <LogOut className="h-4 w-4" strokeWidth={2} aria-hidden />
        {t("log_out")}
      </button>
    </div>
  );
}
