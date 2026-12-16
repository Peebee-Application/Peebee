"use client";
import { providerHosted } from "@peebee/shared/provider-path";
import { providerPath } from "@peebee/shared/provider-path";


import { ModuleRouteGate } from "@peebee/shared/module-gate";
import { MODULE_ROUTES } from "../lib/module-routes";
import { useModules } from "../lib/modules";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ProviderZoneShell } from "@peebee/shared/provider-zone-shell";
import { Settings2, CircleHelp } from "lucide-react";
import { useAuth } from "../lib/auth-context";
import { filterByModule } from "../lib/modules";
import { BASE_TABS, BottomNav } from "./BottomNav";
import { BrandHeader } from "./BrandHeader";
import { PwaInstallPrompt } from "./PwaInstallPrompt";
import { PracticeProposalPrompt } from "./PracticeProposalPrompt";
import { exitPracticeMode } from "@peebee/shared";
import { PracticeModeFrame } from "@peebee/shared/practice-ui";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const moduleOn = useModules();
  const isAuthPage = pathname === "/login" || pathname === "/apply";

  const { attendant, manager, outlet, toggleDuty } = useAuth();
  if (providerHosted && !isAuthPage && pathname !== "/activate") {
    const home = manager ? "/manager" : "/";
    const tabs = filterByModule(BASE_TABS, moduleOn)
      .filter(tab => tab.href !== (manager ? "/" : "/manager"));
    const items = [...tabs, {href:"/business",label:"Business",icon:Settings2}, {href:"/help",label:"Help",icon:CircleHelp}]
      .map(tab => ({...tab, active: pathname === tab.href || (tab.href !== "/" && pathname.startsWith(tab.href + "/"))}));
    return <ProviderZoneShell service="gas" context={outlet?.name || "Fuel station"} items={items} homeHref={home}
      availability={attendant && !manager ? { online: !!attendant.on_duty, setOnline: toggleDuty, offlineNote: "You are off duty at this pump." } : null}>
      <main className={pathname === "/" || pathname === "/manager" ? "pz-page" : "pz-page pz-narrow"}>
        <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
      </main>
      <PracticeProposalPrompt />
      <PracticeModeFrame onExit={() => { exitPracticeMode("gas"); window.dispatchEvent(new Event("storage")); window.location.replace(providerPath("/")); }} />
    </ProviderZoneShell>;
  }

  return (
    <div className="min-h-dvh bg-cream text-ink">
      {!isAuthPage && <BrandHeader />}
      <main
        className={`mx-auto max-w-lg px-4 py-4 ${
          !isAuthPage ? "customer-nav-content-clearance" : ""
        }`}
      >
        <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
      </main>
      {!isAuthPage && <BottomNav />}
      {!providerHosted && <PwaInstallPrompt />}
      <PracticeProposalPrompt />
      {/* Same exit as the practice screen's "Back to Pump": leave practice and return to the pump. */}
      <PracticeModeFrame onExit={() => { exitPracticeMode("gas"); window.dispatchEvent(new Event("storage")); window.location.replace(providerPath("/")); }} />
    </div>
  );
}
