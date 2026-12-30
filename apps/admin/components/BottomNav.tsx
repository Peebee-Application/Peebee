"use client";

import { Layers, LayoutDashboard, LayoutGrid, Settings, User } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { locate, type NavZone } from "../lib/admin-nav";
import { useSupportAlerts } from "./SupportAlerts";

type Tab = {
  id: NavZone | "account";
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
};

export function BottomNav({ onSettingsClick }: { onSettingsClick?: () => void }) {
  const pathname = usePathname();
  const support = useSupportAlerts();
  const hit = locate(pathname);
  const activeZone: NavZone | "account" =
    pathname.startsWith("/account")
      ? "account"
      : hit?.group.zone ?? "overview";

  const tabs: Tab[] = [
    { id: "overview", href: "/", label: "Home", icon: LayoutDashboard },
    { id: "functional", href: "/orders", label: "Core", icon: Layers, badge: support.waiting },
    { id: "modules", href: "/settings/services", label: "Modules", icon: LayoutGrid },
    { id: "settings", href: "/settings", label: "Settings", icon: Settings },
    { id: "account", href: "/account", label: "Account", icon: User },
  ];

  return (
    <nav
      aria-label="Bottom Navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border-faint)] bg-[rgb(var(--surface-card))] pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_18px_rgba(0,0,0,0.06)] md:hidden"
    >
      <ul className="mx-auto flex h-[64px] max-w-lg items-center justify-around px-1">
        {tabs.map((tab) => {
          const active = activeZone === tab.id;
          const Icon = tab.icon;
          const isDrawerTab = tab.id === "settings" && Boolean(onSettingsClick) && false;

          const inner = (
            <>
              <span
                className={`relative flex h-8 w-12 items-center justify-center rounded-full transition-colors ${
                  active
                    ? "bg-[#f5f0df] text-[#9a7a16] dark:bg-gold/20 dark:text-gold-400"
                    : "text-ink-500"
                }`}
              >
                <Icon className="h-[19px] w-[19px]" strokeWidth={active ? 2.2 : 1.75} aria-hidden />
                {tab.badge != null && tab.badge > 0 && (
                  <span
                    className="absolute -top-1 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-black leading-none text-white"
                    aria-label={`${tab.badge} waiting`}
                  >
                    {tab.badge > 9 ? "9+" : tab.badge}
                  </span>
                )}
              </span>
              <span
                className={`text-[11px] leading-none ${
                  active ? "font-bold text-ink dark:text-gold-400" : "font-medium text-ink-500"
                }`}
              >
                {tab.label}
              </span>
            </>
          );

          return (
            <li key={tab.id} className="flex-1">
              {isDrawerTab ? (
                <button
                  type="button"
                  onClick={onSettingsClick}
                  aria-current={active ? "page" : undefined}
                  className="flex w-full flex-col items-center justify-center gap-1 py-1.5 transition active:scale-95"
                >
                  {inner}
                </button>
              ) : (
                <Link
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className="flex w-full flex-col items-center justify-center gap-1 py-1.5 transition active:scale-95"
                >
                  {inner}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
