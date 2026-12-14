"use client";
import { ProviderHeader } from "@peebee/shared/provider-host";

import { ModuleRouteGate } from "@peebee/shared/module-gate";
import { MODULE_ROUTES } from "../lib/module-routes";
import { useModules } from "../lib/modules";

import { isUserVerified } from "@peebee/shared";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, type ReactNode } from "react";
import type { AvailabilityAdapter } from "@peebee/shared/provider-ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { providerHosted } from "@peebee/shared/provider-path";
import { ProviderZoneShell } from "@peebee/shared/provider-zone-shell";
import { BottomNav, isTabActive, useWorkTabs } from "./BottomNav";
import { BrandLogo } from "./BrandLogo";

const PUBLIC_PAGES = ["/login", "/signup", "/forgot-password"];
// Reachable whatever the auth state — the emailed "Verify Email Address"
// link can be opened signed out, on a different device.
const UNGATED_PAGES = ["/verify/confirmed"];
// Full-screen account screens drawn by the shared AuthScene (same as every
// other Peebee app), so they skip the app header and page padding.
const AUTH_SCENE_PAGES = [...PUBLIC_PAGES, "/verify", ...UNGATED_PAGES];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const moduleOn = useModules();
  const router = useRouter();
  const { user, provider, ready, canWork, isOwner, refreshProvider } = useAuth();
  // The shared Online / Offline toggle: Online means this Work account takes new jobs (work provider online).
  const availability = useMemo<AvailabilityAdapter | null>(() => provider ? {
    online: !!provider.online,
    setOnline: async (next) => {
      let coords: { lat?: number; lng?: number } = {};
      if (next && typeof navigator !== "undefined" && navigator.geolocation) {
        coords = await new Promise((resolve) => navigator.geolocation.getCurrentPosition(
          (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), () => resolve({}), { timeout: 6000, maximumAge: 60000 }));
      }
      await api.workProviderUpdate({ online: next, ...coords });
      await refreshProvider();
    },
    lockedReason: !isOwner ? "Only the account owner can change this." : !canWork ? "You can go online once Peebee approves your account." : null,
    offlineNote: "You won't get new jobs until you go online.",
  } : null, [provider, canWork, isOwner, refreshProvider]);
  const isPublic = PUBLIC_PAGES.includes(pathname);
  const isUngated = UNGATED_PAGES.includes(pathname);
  const verified = isUserVerified(user);
  const isHire = pathname === "/hire" || pathname.startsWith("/hire/");
  const tabs = useWorkTabs();

  // Signed out → sign in. Signed in but phone/email not confirmed yet →
  // verify it (same identity check as the other Peebee apps). Verified but
  // not a provider yet → set up the provider account.
  useEffect(() => {
    if (!ready || isUngated) return;
    if (!user && !isPublic) router.replace("/login");
    else if (!user) return;
    else if (!verified) {
      if (pathname !== "/verify") router.replace("/verify");
    } else if (pathname === "/verify") router.replace(provider ? "/" : "/onboard");
    else if (isPublic) router.replace(provider ? "/" : "/onboard");
    // Hire sign-up (/hire) is its own application: it doesn't need a Clean / Fix provider account first.
    else if (!provider && pathname !== "/onboard" && pathname !== "/account" && pathname !== "/business" && !isHire) router.replace("/onboard");
    else if (provider && pathname === "/onboard") router.replace("/");
  }, [ready, user, verified, provider, pathname, isPublic, isUngated, isHire, router]);

  if (isUngated) return <>{children}</>;
  if (!ready) return null;
  if (isPublic) return user ? null : <>{children}</>;
  if (!user) return null;
  if (!verified) return pathname === "/verify" ? <>{children}</> : null;
  if (AUTH_SCENE_PAGES.includes(pathname)) return null;
  // The Hire flow draws its own bottom bar (back + the main action), so the tab bar steps aside there.
  const showNav = !!provider && !isHire;

  if (providerHosted) {
    // Inside Peebee Provider: the Provider header, drawer, gold-track navigation (black Home / Provider toggle) and
    // desktop rail. Before a Work account exists (onboarding) there is no section menu; Hire draws its own bottom bar.
    const items = provider ? tabs.map((tab) => ({ ...tab, active: isTabActive(tab.href, pathname) })) : [];
    return (
      <ProviderZoneShell service="work" context={provider ? `Work · ${provider.companyName || provider.displayName}` : "Work"} items={items} nav={showNav} availability={availability}>
        <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
      </ProviderZoneShell>
    );
  }

  return (
    <div className="min-h-dvh bg-cream text-ink">
      <ProviderHeader service="work" legacy={<header className="work-header sticky top-0 z-30 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center justify-between">
          <BrandLogo wordmark={false} className="[&_img]:h-9 [&_img]:w-9" />
          <div className="min-w-0 flex-1 px-3">
            <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">Peebee Work</p>
            <h1 className="truncate text-sm font-bold">{provider ? (provider.companyName || provider.displayName) : user.name}</h1>
          </div>
          {provider && (
            <span className="work-header-toggle flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold">
              <span className={`h-2 w-2 rounded-full ${provider.online ? "bg-green" : "bg-current opacity-50"}`} />
              {provider.online ? "Online" : "Offline"}
            </span>
          )}
        </div>
      </header>} />
      <main className={isHire ? "" : `mx-auto max-w-lg px-4 py-4 ${showNav ? "work-nav-content-clearance" : ""}`}><ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate></main>
      {showNav && <BottomNav />}
    </div>
  );
}
