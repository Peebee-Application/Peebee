"use client";

import { MoreHorizontal, Briefcase, Building2, CreditCard, LayoutGrid, Store, UserRound, WalletCards } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "../lib/auth-context";
import { filterByModule, useModules } from "../lib/modules";
import { useMerchantPlan } from "../lib/merchant-plan-context";
import { providerHosted } from "@peebee/shared/provider-path";

// The first four are the bar; on a phone the rest sit under More.
const tabs = [
  { href: "/", label: "Home", icon: LayoutGrid },
  { href: "/payments", label: "Payments", icon: CreditCard },
  { href: "/wallet", label: "Wallet", icon: WalletCards },
  { href: "/store", label: "Store", icon: Store, module: "buy.marketplace" },
  { href: "/services", label: "Services", icon: Briefcase },
  { href: "/outlets", label: "Outlets", icon: Building2 },
  { href: "/account", label: "Account", icon: UserRound },
];

/** Step-by-step flows use the whole screen; their own bar sits at the bottom. */
export const isFullScreenFlow = (pathname: string) => pathname.startsWith("/store/plans/checkout") || pathname.startsWith("/store/items/new");
export const isTabActive = (href: string, pathname: string) => href === "/" ? pathname === "/" : pathname.startsWith(href);

/** Merchant's sections this person may open: the bottom bar standalone, the gold track and rail inside Provider. */
export function useMerchantTabs() {
  const { merchant } = useAuth();
  const moduleOn = useModules();
  const { plan } = useMerchantPlan();
  // Inside Peebee Provider, Account lives only on the Provider hub; the business editors are at /business.
  return filterByModule(tabs.filter(tab => !(providerHosted && tab.href === "/account")).filter(tab => (tab.href !== "/services" || plan?.pages?.services === true)
    && (tab.href !== "/outlets" || plan?.pages?.outlets === true)
    && (tab.href !== "/wallet" || merchant?.member_role !== "cashier")), moduleOn);
}

export function BottomNav() {
  const pathname = usePathname();
  const visibleTabs = useMerchantTabs();

  if (pathname === "/login" || pathname === "/apply" || pathname === "/activate") return null;
  if (isFullScreenFlow(pathname)) return null;

  const overflow = visibleTabs.length > 5;

  return (
    <nav
      aria-label="Bottom Navigation"
      className="merchant-nav fixed inset-x-0 bottom-3 z-40 px-3 pointer-events-none pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex max-w-lg items-center justify-center">
        <ul className="merchant-nav-capsule pointer-events-auto flex w-full items-stretch justify-around rounded-[24px] p-1.5 gap-1">
          {visibleTabs.map((tab, index) => {
            const active = isTabActive(tab.href, pathname);
            const Icon = tab.icon;

            return (
              <li key={tab.href} className={`min-w-0 flex-1 ${overflow && index >= 4 ? "hidden sm:block" : ""}`}>
                <Link
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`merchant-nav-item relative flex h-[62px] flex-col items-center justify-center gap-1 rounded-[18px] px-1 py-1 text-xs font-bold transition-all duration-200 active:scale-95 ${
                    active ? "is-active" : ""
                  }`}
                >
                  <Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 1.8} aria-hidden />
                  <span className="leading-none truncate max-w-[72px]">{tab.label}</span>
                  {active && (
                    <span
                      className="merchant-nav-indicator absolute bottom-1.5 h-1 w-3.5 rounded-full"
                      aria-hidden
                    />
                  )}
                </Link>
              </li>
            );
          })}
          {overflow && <li className="min-w-0 flex-1 sm:hidden">
            <details className="relative">
              <summary className="merchant-nav-item flex h-[62px] cursor-pointer list-none flex-col items-center justify-center gap-1 rounded-[18px] text-xs font-bold" aria-label="More merchant pages">
                <MoreHorizontal className="h-6 w-6" aria-hidden /><span>More</span>
              </summary>
              <ul className="absolute bottom-full right-0 mb-3 min-w-52 space-y-1 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-2 shadow-xl">
                {visibleTabs.slice(4).map(tab => <li key={tab.href}><Link href={tab.href} aria-current={pathname.startsWith(tab.href) ? "page" : undefined} className="flex min-h-14 items-center gap-3 rounded-xl px-4 text-lg font-bold text-ink" onClick={event => event.currentTarget.closest("details")?.removeAttribute("open")}><tab.icon className="h-6 w-6 text-gold" aria-hidden />{tab.label}</Link></li>)}
              </ul>
            </details>
          </li>}
        </ul>
      </div>
    </nav>
  );
}
