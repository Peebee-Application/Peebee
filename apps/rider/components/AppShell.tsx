"use client";

import { ModuleRouteGate } from "@peebee/shared/module-gate";
import { usePathname } from "next/navigation";
import { MODULE_ROUTES } from "../lib/module-routes";
import { useModules } from "../lib/modules";
import { AuthGate } from "./AuthGate";
import { ActiveJourneyTracking } from "./ActiveJourneyTracking";
import { JobActionProvider } from "./JobAction";
import { isRiderProfileComplete } from "@peebee/shared";
import { providerHosted } from "@peebee/shared/provider-path";
import { ProviderZoneShell } from "@peebee/shared/provider-zone-shell";
import { CircleHelp, Fuel, Settings2 } from "lucide-react";
import { useAuth } from "../lib/auth-context";
import { api } from "../lib/api";
import { useNetworkStatus } from "../lib/use-network-status";
import { useRiderNav, BottomNav } from "./BottomNav";
import { BrandHeader } from "./BrandHeader";
import { ServiceBanner } from "./ServiceBanner";
import { PracticeModeBanner, PracticeModeGuard, PracticeModePrompt } from "./PracticeMode";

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

  if (providerHosted && showHeader) {
    return <AuthGate><JobActionProvider>
      <PracticeModeGuard role="rider" pathname={pathname} />
      <PracticeModePrompt role="rider" />
      <RiderWorkspace>
        <PracticeModeBanner role="rider" />
        <ServiceBanner />
        <ActiveJourneyTracking />
        <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
      </RiderWorkspace>
    </JobActionProvider></AuthGate>;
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

function RiderWorkspace({children}: {children: React.ReactNode}) {
  const { pathname, tabs, hasUnread, hidden } = useRiderNav();
  const { rider, refreshRider } = useAuth();
  const network = useNetworkStatus();
  const modules = useModules();
  const items = [
    ...tabs.filter(tab => tab.href !== "/account"),
    ...(modules("buy.gas") ? [{href:"/fuel",label:"Fuel",icon:Fuel}] : []),
    {href:"/business",label:"Business",icon:Settings2},
    {href:"/help",label:"Help",icon:CircleHelp},
  ].map(tab => ({
    ...tab,
    label: tab.href === "/chat" && hasUnread ? tab.label + " •" : tab.label,
    active: pathname === tab.href || (tab.href !== "/" && pathname.startsWith(tab.href + "/")),
  }));
  return <ProviderZoneShell service="rider" items={items} nav={!hidden} availability={rider?.verified && isRiderProfileComplete(rider) ? {
    online: !!rider.is_online,
    lockedReason: network ? null : "Reconnect to change your availability.",
    offlineNote: "Go online to receive new jobs.",
    setOnline: async next => {
      await api.setRiderOnline(next);
      await refreshRider();
      window.dispatchEvent(new Event("peebee-rider-availability"));
    },
  } : null}>
    <main className={pathname === "/" ? "pv-main" : "pv-main pv-narrow"}>{children}</main>
  </ProviderZoneShell>;
}
