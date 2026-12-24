"use client";
import { ProviderHeader } from "@peebee/shared/provider-host";

import { ModuleRouteGate } from "@peebee/shared/module-gate";
import { MODULE_ROUTES } from "../lib/module-routes";
import { useModules } from "../lib/modules";

import { BrandLogo } from "./BrandLogo";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";
import type { AvailabilityAdapter } from "@peebee/shared/provider-ui";
import { Tabs } from "@peebee/shared/provider-ui";
import { providerHosted } from "@peebee/shared/provider-path";
import { ProviderZoneShell } from "@peebee/shared/provider-zone-shell";
import { useAuth } from "../lib/auth-context";
import { api } from "../lib/api";
import { resolveDriverVehicle } from "../lib/car-availability";
import { AuthGate } from "./AuthGate";
import { BottomNav, isTabActive, useCarTabs } from "./BottomNav";
import { ServiceBanner } from "./ServiceBanner";
import { useResolvedTheme } from "../lib/theme";

function currentPosition(): Promise<{ lat: number; lng: number } | undefined> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(undefined);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(undefined),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  });
}

/** Car's adapter for the shared Online / Offline toggle: the driver's car_driver_state.online, the same state as the
 *  "Go online" button on the driver Home. Online means the driver gets ride requests and can take rides. It does not
 *  change self-drive listings (each car's Listed / Paused switch) or which cars are offered to drivers. */
function useCarAvailability(): AvailabilityAdapter | null {
  const { user, me, meReady, refreshMe, vehicleChoice } = useAuth();
  return useMemo<AvailabilityAdapter | null>(() => {
    if (!providerHosted || !user || !meReady) return null;
    if (!me) return { online: null, setOnline: async () => { await refreshMe(); } };
    const driver = me.driverStatus === "approved";
    const selection = resolveDriverVehicle(me.assignedVehicles, vehicleChoice);
    return {
      online: driver ? me.online : false,
      setOnline: async (next) => {
        if (next && selection.reason) throw new Error(selection.reason);
        const position = next ? await currentPosition() : undefined;
        try {
          await api.carDriverOnline(next, position, next ? selection.vehicle?.id : undefined);
        } finally {
          await refreshMe();
        }
        window.dispatchEvent(new Event("peebee-car-availability"));
      },
      lockedReason: !driver
        ? me.ownerStatus === "approved" || me.ownerStatus === "pending"
          ? "Online / Offline is for drivers taking ride requests. Your self-drive listings and cars offered to drivers keep their own switches in Business settings."
          : "Get approved as a driver to go online for ride requests."
        : me.online ? null : selection.reason,
      offlineNote: "You're offline, so you won't get new ride requests. Self-drive bookings for your listed cars and rides already under way aren't affected.",
    };
  }, [user, me, meReady, refreshMe, vehicleChoice]);
}

/** Driver / Owner switch, which the standalone header carries; inside Provider it sits at the top of the content. */
function ModeSwitch() {
  const { mode, setMode, me } = useAuth();
  if (!me) return null;
  const both = me.ownerStatus !== "none" && me.driverStatus !== "none";
  if (!both) return null;
  return (
    <div className="pc-mode">
      <Tabs ariaLabel="Switch between driver and owner" activeId={mode} onSelect={(v) => setMode(v === "owner" ? "owner" : "driver")} tabs={[{ id: "driver", label: "Driver" }, { id: "owner", label: "Owner" }]} />
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const moduleOn = useModules();
  const { mode, setMode } = useAuth();
  const activeTheme = useResolvedTheme();
  const isDarkMode = activeTheme === "dark";
  const bare = pathname === "/login";
  const tabs = useCarTabs();
  const availability = useCarAvailability();

  if (providerHosted && !bare) {
    const items = tabs.map(({ href, label, icon }) => ({ href, label, icon, active: isTabActive(href, pathname) }));
    return (
      <AuthGate>
        <ProviderZoneShell service="car" context={mode === "driver" ? "Car · Driver" : "Car · Owner"} items={items} availability={availability}>
          <ServiceBanner />
          {/* The landing lists both roles' arms, so the Driver / Owner switch only appears on inner screens. */}
          {pathname !== "/" && <ModeSwitch />}
          <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
        </ProviderZoneShell>
      </AuthGate>
    );
  }

  return (
    <AuthGate>
      {!bare && (
        <ProviderHeader service="car" legacy={<header className="customer-header sticky top-0 z-30 transition-colors">
          <div className="mx-auto flex h-16 max-w-xl items-center justify-between gap-3 px-4">
            <Link
              href="/"
              aria-label="Go to Peebee Car home"
              className="flex shrink-0 items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold rounded-xl"
            >
              <BrandLogo variant={isDarkMode ? "dark" : "light"} />
              <sup
                aria-hidden="true"
                className={`pt-1 text-[10px] font-black uppercase tracking-widest ${
                  isDarkMode ? "text-black" : "text-gold"
                }`}
              >
                Car
              </sup>
            </Link>
            <div
              role="tablist"
              aria-label="Switch between owner and driver"
              className={`flex items-center gap-1 rounded-full p-1 border transition ${
                isDarkMode
                  ? "bg-black/10 border-black/15"
                  : "bg-white/10 border-white/15"
              }`}
            >
              {(["driver", "owner"] as const).map((m) => {
                const isSelected = mode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setMode(m)}
                    className={`min-h-8 rounded-full px-3.5 text-xs font-bold capitalize transition ${
                      isSelected
                        ? isDarkMode
                          ? "bg-black text-white shadow-sm"
                          : "bg-gold text-ink-gold shadow-sm"
                        : isDarkMode
                          ? "text-black/70 hover:text-black"
                          : "text-white/70 hover:text-white"
                    }`}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>
        </header>} />
      )}
      {!bare && <ServiceBanner />}
      <main className={`mx-auto min-h-dvh max-w-xl ${bare ? "" : "pb-[calc(88px+env(safe-area-inset-bottom))]"}`}>
        <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>
      </main>
      {/* My routes drives its steps from its own bottom dock. */}
      {!bare && !pathname.startsWith("/routes") && <BottomNav />}
    </AuthGate>
  );
}
