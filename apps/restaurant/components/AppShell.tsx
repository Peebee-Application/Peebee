"use client";

import { ModuleRouteGate } from "@peebee/shared/module-gate";
import { MODULE_ROUTES } from "../lib/module-routes";
import { useModules } from "../lib/modules";

import { usePathname } from "next/navigation";
import { BusinessTheme } from "@peebee/shared/business-theme";
import { providerHosted } from "@peebee/shared/provider-path";
import { ProviderZoneShell } from "@peebee/shared/provider-zone-shell";
import { useAuth } from "../lib/auth-context";
import { useMemo } from "react";
import type { AvailabilityAdapter } from "@peebee/shared/provider-ui";
import { api } from "../lib/api";
import { AuthGate } from "./AuthGate";
import { BottomNav, isTabActive, useFoodTabs } from "./BottomNav";
import { BrandHeader } from "./BrandHeader";
import { ServiceBanner } from "./ServiceBanner";
import { PracticeModeBanner, PracticeModeGuard, PracticeModePrompt } from "./PracticeMode";

const isAuthPath = (pathname: string) => pathname === "/login" || pathname === "/activate" || pathname === "/forgot-password" || pathname.startsWith("/verify");

export function AppShell({ children }: { children: React.ReactNode }) {
  if (providerHosted) return <HostedShell>{children}</HostedShell>;
  return <StandaloneShell>{children}</StandaloneShell>;
}

/**
 * Inside Peebee Provider, Food uses the Provider app's header, drawer, gold-track navigation (black Home / Provider
 * toggle) and desktop rail. Its own colour scene stays on the customer storefront; the workspace keeps Provider's cream.
 */
function HostedShell({ children }: { children: React.ReactNode }) {
  const { restaurant, restaurantReady, refreshRestaurant } = useAuth();
  const pathname = usePathname();
  // The shared Online / Offline toggle: Online means the food business is open for new orders (restaurant is_open).
  const availability = useMemo<AvailabilityAdapter | null>(() => restaurant ? {
    online: !!restaurant.is_open,
    setOnline: async (next) => { await api.updateRestaurant({ isOpen: next }); await refreshRestaurant(); },
    lockedReason: restaurant.status !== "active" ? "You can go online once Peebee approves your food business." : null,
    offlineNote: `Customers can't order from ${restaurant.name} right now. Your other tabs still work.`,
  } : null, [restaurant, refreshRestaurant]);
  const moduleOn = useModules();
  const tabs = useFoodTabs();
  if (isAuthPath(pathname)) return <AuthGate>{children}</AuthGate>;
  // Before a food business exists, Account is the registration step: no section menu yet.
  const onboarding = restaurantReady && !restaurant;
  // A chat thread is a full-screen conversation with its own composer at the bottom.
  const chatThread = pathname.startsWith("/chat/");
  const items = onboarding ? [] : tabs.map(tab => ({ ...tab, active: isTabActive(tab.href, pathname) }));
  return (
    <ProviderZoneShell service="food" context={restaurant && !onboarding ? `Food · ${restaurant.name}` : "Food"}
      items={items} nav={!onboarding && !chatThread} availability={onboarding ? null : availability}>
      <AuthGate>
        <PracticeModeGuard role="restaurant" pathname={pathname} />
        {!onboarding && <PracticeModePrompt role="restaurant" />}
        {!onboarding && <PracticeModeBanner role="restaurant" />}
        {!onboarding && <ServiceBanner />}
        <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
      </AuthGate>
    </ProviderZoneShell>
  );
}

/** food.peebee.online on its own keeps its original header and bottom bar. */
function StandaloneShell({ children }: { children: React.ReactNode }) {
  const {restaurant}=useAuth();
  const pathname = usePathname();
  const moduleOn = useModules();
  const isAuthPage = isAuthPath(pathname);
  // A specific chat thread ("/chat/<customerId>") is a full-screen
  // takeover — its own header/footer replace BrandHeader/BottomNav so the
  // conversation gets the full viewport with nothing floating over it.
  const isChatThread = pathname.startsWith("/chat/");
  const showHeader = !isAuthPage && !isChatThread;
  const showNav = !isAuthPage && !isChatThread;

  return (
    <AuthGate>
      {restaurant&&<BusinessTheme scene={restaurant.theme_scene} mode={restaurant.theme_mode}/>}
      <PracticeModeGuard role="restaurant" pathname={pathname} />
      {!isAuthPage && <PracticeModePrompt role="restaurant" />}
      {showHeader && <BrandHeader />}
      {!isAuthPage && <PracticeModeBanner role="restaurant" />}
      {!isAuthPage && <ServiceBanner />}
      <main
        className={`mx-auto max-w-lg ${showHeader ? "min-h-[calc(100dvh-4rem)]" : "min-h-dvh"} ${
          showNav ? "pb-[calc(88px+env(safe-area-inset-bottom))]" : ""
        }`}
      >
        <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
      </main>
      {showNav && <BottomNav />}
    </AuthGate>
  );
}
