"use client";

import { ModuleRouteGate } from "@peebee/shared/module-gate";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Rider } from "@peebee/shared";
import { providerHosted } from "@peebee/shared/provider-path";
import { ProviderZoneShell } from "@peebee/shared/provider-zone-shell";
import type { AvailabilityAdapter } from "@peebee/shared/provider-ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { useRiderTabs, isRiderTabActive } from "./BottomNav";
import { MODULE_ROUTES } from "../lib/module-routes";
import { useModules } from "../lib/modules";
import { AuthGate } from "./AuthGate";
import { ActiveJourneyTracking } from "./ActiveJourneyTracking";
import { JobActionProvider } from "./JobAction";
import { BottomNav } from "./BottomNav";
import { BrandHeader } from "./BrandHeader";
import { ServiceBanner } from "./ServiceBanner";
import { PracticeModeBanner, PracticeModeGuard, PracticeModePrompt } from "./PracticeMode";

/** Tells every Rider screen that the header toggle changed the rider's online state, so the Jobs screen reloads. */
export const RIDER_AVAILABILITY_EVENT = "peebee-rider-availability";

/** Rider's adapter for the shared Online / Offline toggle: riders.is_online, the same state as the switch on the
 *  Jobs screen. Online means the rider sees and gets nearby jobs. */
function useRiderAvailability(): AvailabilityAdapter | null {
  const { user } = useAuth();
  const [rider, setRider] = useState<Rider | null | undefined>(undefined);
  const load = useCallback(() => {
    api.myRiderProfile().then((r) => setRider(r.rider)).catch(() => setRider(null));
  }, []);
  useEffect(() => {
    if (!providerHosted || !user) return;
    load();
    window.addEventListener(RIDER_AVAILABILITY_EVENT, load);
    return () => window.removeEventListener(RIDER_AVAILABILITY_EVENT, load);
  }, [load, user]);
  return useMemo<AvailabilityAdapter | null>(() => {
    if (!providerHosted || !user) return null;
    if (rider === undefined) return { online: null, setOnline: async () => { load(); } };
    return {
      online: rider ? !!rider.is_online : false,
      setOnline: async (next) => {
        const res = await api.setRiderOnline(next);
        setRider(res.rider);
        window.dispatchEvent(new Event(RIDER_AVAILABILITY_EVENT));
      },
      lockedReason: !rider
        ? "Finish your rider profile to go online."
        : !rider.verified
          ? "Peebee has to verify your rider profile before you can go online."
          : null,
      offlineNote: "You're offline, so you won't see or get new jobs. Jobs already under way aren't affected.",
    };
  }, [user, rider, load]);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const moduleOn = useModules();
  const isAuthPage = pathname === "/login" || pathname === "/activate" || pathname === "/forgot-password" || pathname.startsWith("/verify");
  // "/chat" itself is a normal list screen (conversations) with the usual
  // header + nav; a specific thread ("/chat/<counterpartId>") is a
  // full-screen takeover — its own header/footer replace
  // BrandHeader/BottomNav so the conversation gets the full viewport
  // with nothing floating over it.
  const isChatThread = pathname.startsWith("/chat/");
  const showHeader = !isAuthPage && !isChatThread;
  const showNav = !isAuthPage && !isChatThread;
  const zoneTabs = useRiderTabs();
  const availability = useRiderAvailability();

  if (providerHosted && !isAuthPage) {
    const items = zoneTabs.map(({ href, label, icon }) => ({ href, label, icon, active: isRiderTabActive(href, pathname) }));
    return (
      <AuthGate>
        <JobActionProvider>
          <PracticeModeGuard role="rider" pathname={pathname} />
          <PracticeModePrompt role="rider" />
          <ProviderZoneShell service="rider" context="Rider" items={items} availability={availability} nav={!isChatThread}>
            <PracticeModeBanner role="rider" />
            <ServiceBanner />
            <ActiveJourneyTracking />
            <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
          </ProviderZoneShell>
        </JobActionProvider>
      </AuthGate>
    );
  }

  return (
    <AuthGate>
      <JobActionProvider>
        <PracticeModeGuard role="rider" pathname={pathname} />
        {!isAuthPage && <PracticeModePrompt role="rider" />}
        {showHeader && <BrandHeader />}
        {!isAuthPage && <PracticeModeBanner role="rider" />}
        {!isAuthPage && <ServiceBanner />}
        {!isAuthPage && <ActiveJourneyTracking />}
        <main
          className={`mx-auto max-w-lg ${showHeader ? "min-h-[calc(100dvh-4rem)]" : "min-h-dvh"} ${
            showNav ? "pb-[calc(88px+env(safe-area-inset-bottom))]" : ""
          }`}
        >
          <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
        </main>
        {showNav && <BottomNav />}
      </JobActionProvider>
    </AuthGate>
  );
}
