"use client";

import { ClipboardList, MessageCircle, ShieldCheck, User, UtensilsCrossed, WalletCards } from "lucide-react";
import { providerHosted } from "@peebee/shared/provider-path";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { useTranslate, type TranslationKey } from "../lib/i18n";
import { filterByModule, useModules } from "../lib/modules";

const tabs: { href: string; labelKey: TranslationKey; label?: string; icon: LucideIcon; module?: string }[] = [
  { href: "/", labelKey: "nav_orders", icon: ClipboardList, module: "buy.food" },
  { href: "/menu", labelKey: "nav_menu", icon: UtensilsCrossed, module: "buy.food" },
  { href: "/wholesale", labelKey: "nav_orders", label: "Supply", icon: ShieldCheck, module: "buy.wholesale" },
  { href: "/wallet", labelKey: "nav_wallet", icon: WalletCards },
  { href: "/chat", labelKey: "nav_chat", icon: MessageCircle },
  { href: "/account", labelKey: "nav_account", icon: User },
];

export const isTabActive = (href: string, pathname: string) => href === "/" ? pathname === "/" : pathname.startsWith(href);

/** Food's sections this person may open: the bottom bar standalone, the gold track and rail inside Provider. */
export function useFoodTabs() {
  const t = useTranslate();
  const moduleOn = useModules();
  // Inside Provider there is room in the scrolling gold track for rider payments as its own section.
  // Inside Peebee Provider, Account lives only on the Provider hub; the business editors are at /business.
  const all = providerHosted ? [...tabs.slice(0, 3), { href: "/payments", labelKey: "nav_payments" as TranslationKey, icon: ShieldCheck }, ...tabs.slice(3)].filter(tab => tab.href !== "/account") : tabs;
  return filterByModule(all, moduleOn).map(tab => ({ href: tab.href, label: tab.label ?? t(tab.labelKey), icon: tab.icon }));
}

export function BottomNav() {
  const pathname = usePathname();
  const t = useTranslate();
  const moduleOn = useModules();

  // Hide on auth pages or specific full-screen chat threads
  if (
    pathname === "/login" ||
    pathname === "/activate" ||
    pathname === "/forgot-password" ||
    pathname.startsWith("/verify") ||
    pathname.startsWith("/chat/")
  ) {
    return null;
  }

  return (
    <nav
      aria-label="Bottom Navigation"
      className="restaurant-nav fixed inset-x-0 bottom-3 z-40 px-3 pointer-events-none pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex max-w-lg items-center justify-center">
        <ul className="restaurant-nav-capsule pointer-events-auto flex w-full items-stretch justify-around rounded-[24px] p-1.5 gap-1">
          {filterByModule(tabs, moduleOn).map((tab) => {
            const active = tab.href === "/" ? pathname === "/" : pathname.startsWith(tab.href);
            const Icon = tab.icon;

            return (
              <li key={tab.href} className="flex-1">
                <Link
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`restaurant-nav-item relative flex h-[62px] flex-col items-center justify-center gap-1 rounded-[18px] px-1 py-1 text-xs font-bold transition-all duration-200 active:scale-95 ${
                    active ? "is-active" : ""
                  }`}
                >
                  <Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 1.8} aria-hidden />
                  <span className="leading-none truncate max-w-[72px]">{tab.label ?? t(tab.labelKey)}</span>
                  {active && (
                    <span
                      className="restaurant-nav-indicator absolute bottom-1.5 h-1 w-3.5 rounded-full"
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
