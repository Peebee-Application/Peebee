"use client";

import { Briefcase, Home, LifeBuoy, Users, UserRound, Wallet } from "lucide-react";
import { providerHosted } from "@peebee/shared/provider-path";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "../lib/auth-context";
import { filterByModule, useModules } from "../lib/modules";

export const isTabActive = (href: string, pathname: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));

/** Work's sections: the standalone bottom bar and, inside Peebee Provider, the shared gold track and rail. */
export function useWorkTabs() {
  const { provider, isOwner } = useAuth();
  const moduleOn = useModules();
  return filterByModule([
    { href: "/", label: "Home", icon: Home },
    { href: "/jobs", label: "Jobs", icon: Briefcase, module: "hive.work" },
    ...(isOwner ? [{ href: "/earnings", label: "Earnings", icon: Wallet }] : []),
    ...(isOwner && provider?.kind === "company" ? [{ href: "/team", label: "Team", icon: Users }] : []),
    // Inside Peebee Provider, Account lives only on the Provider hub; the Work editors are at /business.
    ...(providerHosted ? [] : [{ href: "/account", label: "Account", icon: UserRound }]),
    // Inside Provider the gold track also carries Help, so it scrolls like the other zones.
    ...(providerHosted ? [{ href: "/help", label: "Help", icon: LifeBuoy }] : []),
  ], moduleOn).map(({ href, label, icon }) => ({ href, label, icon }));
}

/** work.peebee.online on its own keeps this bottom bar. */
export function BottomNav() {
  const pathname = usePathname();
  const tabs = useWorkTabs();

  return (
    <nav aria-label="Primary navigation" className="work-nav fixed inset-x-0 bottom-3 z-40 px-3 pointer-events-none pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-lg items-center justify-center">
        <ul className="work-nav-capsule pointer-events-auto flex w-full items-stretch justify-around gap-1 rounded-[24px] p-1.5">
          {tabs.map((tab) => {
            const active = isTabActive(tab.href, pathname);
            const Icon = tab.icon;
            return (
              <li key={tab.href} className="flex-1">
                <Link
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`work-nav-item relative flex h-16 flex-col items-center justify-center gap-1 rounded-[18px] px-1 py-1 text-xs font-bold transition-all duration-200 active:scale-95 ${active ? "is-active" : ""}`}
                >
                  <Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 1.8} aria-hidden />
                  <span className="leading-none">{tab.label}</span>
                  {active && <span className="work-nav-indicator absolute bottom-1.5 h-1 w-3.5 rounded-full" aria-hidden />}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
