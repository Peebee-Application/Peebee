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
import { useEffect, useMemo, useState, type ReactNode } from "react";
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
  if (pathname === "/templates") return true;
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

type Availability = Awaited<ReturnType<typeof api.studioAvailability>>;

/** Online stops new chats/live starts for the chosen school; enrolment is independent. */
function useLearnAvailability(userId: string | null) {
  const [snapshot, setSnapshot] = useState<{ userId: string; availability: Availability | null } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let generation = 0;
    async function refresh() {
      const current = ++generation;
      try {
        const availability = await api.studioAvailability();
        if (current === generation) setSnapshot({ userId: userId!, availability });
      } catch {
        if (current === generation) setSnapshot({ userId: userId!, availability: null });
      }
    }
    void refresh();
    window.addEventListener("peebee-learn-availability", refresh);
    return () => { generation++; window.removeEventListener("peebee-learn-availability", refresh); };
  }, [userId]);
  const matching = snapshot && snapshot.userId === userId ? snapshot : null;
  const state = matching?.availability ?? null;
  return useMemo<{ adapter: AvailabilityAdapter | null; note: string | null; multiple: boolean }>(() => {
    if (!userId || !matching) return { adapter: null, note: null, multiple: false };
    const count = state?.activeSchools ?? state?.schools ?? 0;
    if (!state || !(state.availabilityReady ?? state.ready)) {
      return { adapter: null, note: "School availability isn't available right now.", multiple: false };
    }
    if (count > 1) return { adapter: null, note: "Online and Offline are set per school.", multiple: true };
    if (!count) return { adapter: null, note: null, multiple: false };
    return {
      adapter: {
        online: state.online,
        setOnline: async (next) => {
          const availability = await api.studioSetAvailability(next);
          setSnapshot({ userId, availability });
          window.dispatchEvent(new Event("peebee-learn-availability"));
        },
        offlineNote: "New live lessons can't be started. Existing lessons, recordings, and your Accepting enrolment setting are unchanged.",
      },
      note: null,
      multiple: false,
    };
  }, [state, userId, matching]);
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
  const { adapter: availability, note: availabilityNote, multiple: multipleSchools } = useLearnAvailability(providerHosted && user && verified ? user.id : null);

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
        {availabilityNote && pathname !== "/business" && <p className="pv-info pv-info--note" role="status">
          {availabilityNote} {multipleSchools && <Link href="/business" className="pv-link">Manage school availability</Link>}
        </p>}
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
