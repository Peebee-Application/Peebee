"use client";
import { ProviderHeader } from "@peebee/shared/provider-host";

import { ModuleRouteGate } from "@peebee/shared/module-gate";
import { MODULE_ROUTES } from "../lib/module-routes";
import { useModules } from "../lib/modules";

import { exitPracticeMode, isUserVerified } from "@peebee/shared";
import { PracticeModeFrame } from "@peebee/shared/practice-ui";
import { UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AvailabilityAdapter } from "@peebee/shared/provider-ui";
import { providerHosted } from "@peebee/shared/provider-path";
import { ProviderZoneShell } from "@peebee/shared/provider-zone-shell";
import { api } from "../lib/api";
import { useLearnAuth } from "../lib/auth-context";
import { BottomNav, isTabActive, useLearnTabs } from "./BottomNav";
import { BrandLogo } from "./BrandLogo";

const PUBLIC_PAGES = ["/login", "/signup", "/forgot-password"];
// Reachable whatever the auth state — the emailed "Verify Email Address"
// link can be opened signed out, on a different device.
const UNGATED_PAGES = ["/verify/confirmed"];
// Full-screen account screens drawn by the shared AuthScene (same as every
// other Peebee app), so they skip the app header and page padding.
const AUTH_SCENE_PAGES = [...PUBLIC_PAGES, "/verify", ...UNGATED_PAGES];

function isPublicLearnPath(pathname: string): boolean {
  if (pathname === "/explore") return true;
  if (pathname.startsWith("/c/")) return true;
  if (pathname.startsWith("/preview/")) return true;
  if (pathname.startsWith("/verify/") && pathname !== "/verify/confirmed") return true;
  return false;
}

function isFullBleedStagePath(pathname: string): boolean {
  if (pathname.startsWith("/preview/")) return true;
  if (pathname.startsWith("/play/") && !pathname.endsWith("/exam")) return true;
  return false;
}

type Availability = { online: boolean; acceptingEnrolment: boolean; schools: number; ready: boolean };

/** Learn's adapter for the shared Online / Offline toggle: Online means the educator is available for chat and live lessons. */
function useLearnAvailability(enabled: boolean): AvailabilityAdapter | null {
  const [state, setState] = useState<Availability | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      setState(await api.studioAvailability());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    if (!enabled) return;
    void load();
  }, [enabled, load]);
  return useMemo<AvailabilityAdapter | null>(() => {
    if (!enabled || (!state && !failed)) return null;
    if (!state) return { online: null, setOnline: async () => { await load(); } };
    return {
      online: state.online,
      setOnline: async (next) => {
        await api.studioSetAvailability(next);
        await load();
      },
      lockedReason: state.schools === 0 ? "Create a school to set whether you are available for chat and live lessons." : null,
      offlineNote: "Learners see you as unavailable for chat, and live lessons can't be started. Pre-recorded courses keep selling and playing, and enrolment follows your Accepting enrolment switch.",
    };
  }, [enabled, state, failed, load]);
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const moduleOn = useModules();
  const router = useRouter();
  const { user, ready } = useLearnAuth();
  const isAccountActive = ["/account", "/earnings", "/practice", "/streams", "/screens", "/pro"].some((p) => pathname.startsWith(p));
  const isPublic = PUBLIC_PAGES.includes(pathname);
  const isUngated = UNGATED_PAGES.includes(pathname);
  const isPublicBrowse = isPublicLearnPath(pathname);
  const verified = isUserVerified(user);
  const isMeetingRoom = pathname.startsWith("/live/") && pathname !== "/live";
  const isStageFullscreen = isFullBleedStagePath(pathname);
  const hideChrome = isMeetingRoom || isStageFullscreen;
  const tabs = useLearnTabs();
  const availability = useLearnAvailability(providerHosted && !!user && verified);

  // Signed out → sign in (except public marketplace, slug previews, and certificate verification).
  useEffect(() => {
    if (!ready || isUngated || isPublicBrowse) return;
    if (!user && !isPublic) router.replace("/login");
    else if (!user) return;
    else if (!verified) {
      if (pathname !== "/verify") router.replace("/verify");
    } else if (pathname === "/verify" || isPublic) router.replace("/");
  }, [ready, user, verified, pathname, isPublic, isUngated, isPublicBrowse, router]);

  if (isUngated) return <>{children}</>;
  if (!ready) return null;
  if (isPublic) return user ? null : <>{children}</>;

  if (!user && isPublicBrowse) {
    if (isStageFullscreen) {
      return (
        <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>
          {children}
        </ModuleRouteGate>
      );
    }
    return (
      <div className="min-h-dvh bg-cream text-ink">
        <header className="customer-header sticky top-0 z-30 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <Link href="/explore" className="flex min-w-0 items-center gap-2.5" aria-label="Peebee Learn">
              <BrandLogo wordmark={false} className="shrink-0 [&_img]:h-9 [&_img]:w-9" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">Peebee Learn</p>
                <h1 className="truncate text-sm font-bold">Course Studio &amp; Marketplace</h1>
              </div>
            </Link>
            <div className="flex items-center gap-2">
              <Link href="/explore" className="customer-header-toggle rounded-full px-3 py-1.5 text-xs font-semibold">
                Explore
              </Link>
              <Link href="/login" className="rounded-full bg-gold px-4 py-1.5 text-xs font-bold text-ink-gold">
                Sign in
              </Link>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-6">
          <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
        </main>
      </div>
    );
  }

  if (!user) return null;
  if (!verified && !isPublicBrowse) return pathname === "/verify" ? <>{children}</> : null;
  if (AUTH_SCENE_PAGES.includes(pathname)) return null;

  const handleExitPractice = () => {
    exitPracticeMode("learner");
    window.location.reload();
  };

  if (providerHosted) {
    if (isStageFullscreen) {
      return (
        <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>
          {children}
        </ModuleRouteGate>
      );
    }
    // Inside Peebee Provider: the Provider header, drawer, gold-track navigation (black Home / Provider toggle) and
    // desktop rail, with the shared Online / Offline toggle. Account lives only on the Provider hub.
    const items = tabs.map(({ href, label, icon }) => ({ href, label, icon, active: isTabActive(href, pathname) }));
    return (
      <ProviderZoneShell service="learn" context="Learn · Educator Studio" items={items} nav={!hideChrome} availability={availability}>
        <PracticeModeFrame onExit={handleExitPractice} label="Educator Sandbox" />
        <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
      </ProviderZoneShell>
    );
  }

  if (isStageFullscreen) {
    return (
      <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>
        {children}
      </ModuleRouteGate>
    );
  }

  return (
    <div className="min-h-dvh bg-cream text-ink">
      <PracticeModeFrame onExit={handleExitPractice} label="Educator Sandbox" />

      {!hideChrome && (
        <ProviderHeader service="learn" legacy={<header className="customer-header sticky top-0 z-30 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <Link href="/" className="flex min-w-0 items-center gap-2.5" aria-label="Peebee Learn home">
              <BrandLogo wordmark={false} className="shrink-0 [&_img]:h-9 [&_img]:w-9" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">Peebee Learn</p>
                <h1 className="truncate text-sm font-bold">Educator &amp; AI Studio</h1>
              </div>
            </Link>
            <Link
              href="/account"
              aria-current={isAccountActive ? "page" : undefined}
              className={`customer-header-toggle flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${isAccountActive ? "ring-2 ring-gold" : ""}`}
            >
              <UserRound className="h-3.5 w-3.5" aria-hidden />
              <span>Account</span>
            </Link>
          </div>
        </header>} />
      )}

      <main className={hideChrome ? "mx-auto max-w-5xl" : "customer-nav-content-clearance mx-auto max-w-5xl px-4 py-5"}><ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate></main>

      {!hideChrome && <BottomNav />}
    </div>
  );
}
