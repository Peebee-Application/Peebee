"use client";
import { ProviderHeader } from "@peebee/shared/provider-host";

import { ModuleRouteGate } from "@peebee/shared/module-gate";
import { MODULE_ROUTES } from "../lib/module-routes";
import { useModules } from "../lib/modules";

import { AttentionReceiver } from "@peebee/shared/attention-receiver";
import { api } from "../lib/api";
import { BrandLogo } from "./BrandLogo";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "../lib/auth-context";
import { useResolvedTheme } from "../lib/theme";
import { AuthGate } from "./AuthGate";
import { StorePlanGate } from "./StorePlanGate";
import { MerchantPlanProvider } from "../lib/merchant-plan-context";
import { BottomNav, isFullScreenFlow, isTabActive, useMerchantTabs } from "./BottomNav";
import { providerHosted } from "@peebee/shared/provider-path";
import { ProviderZoneShell } from "@peebee/shared/provider-zone-shell";
import { ServiceBanner } from "./ServiceBanner";
import { PracticeModeBanner, PracticeModeGuard, PracticeModePrompt } from "./PracticeMode";
import { usePracticeModeActive } from "@peebee/shared/practice-ui";
import type { AvailabilityAdapter } from "@peebee/shared/provider-ui";
import { useMerchantPlan } from "../lib/merchant-plan-context";

/** Inside Peebee Provider, Merchant uses the Provider app's header, drawer, gold-track navigation and desktop rail. */
function HostedShell({ children }: { children: React.ReactNode }) {
  // The plan is read by the navigation too (Services and Outlets only show on plans that include them), so it wraps the whole shell.
  return <MerchantPlanProvider><HostedFrame>{children}</HostedFrame></MerchantPlanProvider>;
}

function HostedFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const moduleOn = useModules();
  const { merchant, user } = useAuth();
  const tabs = useMerchantTabs();
  const { storeOpen, savingStoreOpen, setStoreOpen } = useMerchantPlan();
  // The shared Online / Offline toggle: Online means the store accepts new orders (stores.is_open).
  const canEdit = merchant?.member_role === "owner" || merchant?.member_role === "manager";
  const availability: AvailabilityAdapter | null = merchant ? {
    online: storeOpen === undefined ? false : storeOpen,
    setOnline: setStoreOpen,
    lockedReason: savingStoreOpen ? "Saving store status." : storeOpen === undefined ? "Set up your store first to take orders." : !canEdit ? "Only owners and managers can change this." : null,
    offlineNote: `${merchant.display_name} is closed to new orders. Payments and your other tabs still work.`,
  } : null;
  if (pathname === "/activate" || pathname === "/login" || pathname === "/forgot-password") return <AuthGate>{children}</AuthGate>;
  const onboarding = pathname === "/apply";
  const items = onboarding ? [] : tabs.map(tab => ({ href: tab.href, label: tab.label, icon: tab.icon, active: isTabActive(tab.href, pathname) }));
  return (
    <ProviderZoneShell service="merchant" context={merchant?.display_name && !onboarding ? `Merchant · ${merchant.display_name}` : "Merchant"}
      items={items} nav={!onboarding && !isFullScreenFlow(pathname)} availability={onboarding ? null : availability}>
      <AuthGate>
        <AttentionReceiver api={api} accountId={user?.id ?? null} />
        <>
          <PracticeModeGuard role="merchant" pathname={pathname} />
          {!onboarding && <PracticeModePrompt role="merchant" />}
          {!onboarding && <PracticeModeBanner role="merchant" />}
          {!onboarding && <ServiceBanner />}
          <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}><StorePlanGate pathname={pathname}>{children}</StorePlanGate></ModuleRouteGate>
        </>
      </AuthGate>
    </ProviderZoneShell>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  if (providerHosted) return <HostedShell>{children}</HostedShell>;
  return <StandaloneShell>{children}</StandaloneShell>;
}

/** merchant.peebee.online on its own keeps its original header and bottom bar. */
function StandaloneShell({ children }: { children: React.ReactNode }) {
  // Practice is shown by the shared blue border + tab, so the sandbox "Demo" chip is hidden while practising.
  const practiceActive = usePracticeModeActive();
  const pathname = usePathname();
  const moduleOn = useModules();
  const { merchant, user } = useAuth();
  const activeTheme = useResolvedTheme();
  const isDarkMode = activeTheme === "dark";
  const bare = pathname === "/forgot-password" || pathname === "/login" || pathname === "/apply" || pathname === "/activate";

  return (
    <AuthGate>
      <AttentionReceiver api={api} accountId={user?.id ?? null} />
      <MerchantPlanProvider>
      <PracticeModeGuard role="merchant" pathname={pathname} />
      {!bare && <PracticeModePrompt role="merchant" />}
      {!bare && (
        <ProviderHeader service="merchant" legacy={<header className="customer-header sticky top-0 z-30 transition-colors">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
            <Link
              href="/"
              aria-label="Go to merchant home"
              className="flex shrink-0 items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold rounded-xl"
            >
              <BrandLogo variant={isDarkMode ? "dark" : "light"} />
              <sup
                aria-hidden="true"
                className={`pt-1 text-[10px] font-black uppercase tracking-widest ${
                  isDarkMode ? "text-black" : "text-gold"
                }`}
              >
                Merchant
              </sup>
            </Link>
            <div className="flex items-center gap-2 min-w-0">
              {merchant?.display_name && (
                <p
                  className={`max-w-[180px] truncate text-xs font-semibold ${
                    isDarkMode ? "text-black/80" : "text-white/80"
                  }`}
                >
                  {merchant.display_name}
                </p>
              )}
              {merchant?.environment === "sandbox" && !practiceActive && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${
                    isDarkMode
                      ? "bg-black/15 text-black"
                      : "bg-sky-500/20 text-sky-300"
                  }`}
                >
                  Demo
                </span>
              )}
            </div>
          </div>
        </header>} />
      )}
      {!bare && <PracticeModeBanner role="merchant" />}
      {!bare && <ServiceBanner />}
      <main className={`mx-auto min-h-dvh max-w-6xl ${bare ? "" : "pb-[calc(88px+env(safe-area-inset-bottom))]"}`}>
        <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}><StorePlanGate pathname={pathname}>{children}</StorePlanGate></ModuleRouteGate>
      </main>
      {!bare && <BottomNav />}
      </MerchantPlanProvider>
    </AuthGate>
  );
}
