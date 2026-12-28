"use client";

import { Bus, CarFront, Fuel, KeyRound, LayoutGrid, LifeBuoy, Package, Route, Search, Settings, Users, UserRound, Stethoscope, WalletCards } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { providerHosted } from "@peebee/shared/provider-path";
import { useAuth } from "../lib/auth-context";
import { filterByModule, useModules } from "../lib/modules";

/** Car's sections for the current mode (driver or owner). Inside Peebee Provider, Account lives only on the Provider hub
 *  and Help joins the gold track. */
export function useCarTabs() {
  const { mode } = useAuth();
  const moduleOn = useModules();
  // Inside Peebee Provider the Car landing (/) is home and the gold track lists Car's arms; the driver/owner Home lives at /dashboard.
  const hostedTabs: { href: string; label: string; icon: typeof LayoutGrid; module?: string }[] = [
    { href: "/", label: "Home", icon: LayoutGrid },
    ...(mode === "driver"
      ? [
          { href: "/dashboard", label: "Driving", icon: LayoutGrid },
          { href: "/jobs", label: "Requests", icon: Search, module: "ride.car" },
          { href: "/trips", label: "Trips", icon: Users, module: "ride.car" },
        ]
      : [
          { href: "/dashboard", label: "Overview", icon: LayoutGrid },
          { href: "/vehicles", label: "Vehicles", icon: CarFront, module: "ride.car" },
          { href: "/rentals", label: "Self-drive", icon: KeyRound, module: "ride.car.selfdrive" },
        ]),
    ...(mode === "driver" ? [{ href: "/find-car", label: "Find a car", icon: Search }] : []),
    { href: "/fuel", label: "Fuel", icon: Fuel },
    { href: "/taxipress", label: "Taxipress", icon: Bus, module: "ride.taxipress" },
    { href: "/relay", label: "Parcels", icon: Package, module: "deliver.relay" },
    { href: "/wallet", label: "Earnings", icon: WalletCards },
    { href: "/care", label: "Care", icon: Stethoscope },
    { href: "/business", label: "Business", icon: Settings },
  ];
  const standaloneTabs: { href: string; label: string; icon: typeof LayoutGrid; module?: string }[] =
    mode === "driver"
      ? [
          { href: "/", label: "Home", icon: LayoutGrid },
          { href: "/jobs", label: "Jobs", icon: Route, module: "ride.car" },
          { href: "/trips", label: "Trips", icon: Users, module: "ride.car" },
          { href: "/wallet", label: "Earnings", icon: WalletCards },
        ]
      : [
          { href: "/", label: "Home", icon: LayoutGrid },
          { href: "/vehicles", label: "Vehicles", icon: CarFront, module: "ride.car" },
          { href: "/rentals", label: "Rentals", icon: KeyRound, module: "ride.car.selfdrive" },
          { href: "/wallet", label: "Earnings", icon: WalletCards },
        ];
  const allTabs = providerHosted ? hostedTabs : standaloneTabs;
  if (providerHosted) allTabs.push({ href: "/help", label: "Help", icon: LifeBuoy });
  else allTabs.push({ href: "/account", label: "Account", icon: UserRound });
  return filterByModule(allTabs, moduleOn);
}

export function isTabActive(href: string, pathname: string) {
  // partner.peebee.online keeps its old Home at "/" and may open /dashboard directly.
  if (!providerHosted && pathname === "/dashboard") pathname = "/";
  const owned = !providerHosted && href === "/vehicles" && ["/find-car", "/business"].some((p) => pathname.startsWith(p));
  return href === "/" ? pathname === "/" : owned || pathname.startsWith(href);
}

/** partner.peebee.online on its own keeps this bottom bar. */
export function BottomNav() {
  const pathname = usePathname();
  const tabs = useCarTabs();

  if (pathname === "/login") return null;

  return (
    <nav
      aria-label="Bottom Navigation"
      className="customer-nav fixed inset-x-0 bottom-3 z-40 px-3 pointer-events-none pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex max-w-lg items-center justify-center">
        <ul className="customer-nav-capsule pointer-events-auto flex w-full items-stretch justify-around rounded-[24px] p-1.5 gap-1">
          {tabs.map((tab) => {
            const active = isTabActive(tab.href, pathname);
            const Icon = tab.icon;

            return (
              <li key={tab.href} className="flex-1">
                <Link
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`customer-nav-item relative flex h-16 flex-col items-center justify-center gap-1 rounded-[18px] px-1 py-1 text-xs font-bold transition-all duration-200 active:scale-95 ${
                    active ? "is-active" : ""
                  }`}
                >
                  <Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 1.8} aria-hidden />
                  <span className="leading-none truncate max-w-[64px]">{tab.label}</span>
                  {active && (
                    <span
                      className="customer-nav-indicator absolute bottom-1.5 h-1 w-3.5 rounded-full"
                      aria-hidden
                    />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
