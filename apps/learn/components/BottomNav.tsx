"use client";

import { Compass, GraduationCap, Home, LifeBuoy, MessageSquare, Sparkles, Video, Wallet } from "lucide-react";
import { providerHosted } from "@peebee/shared/provider-path";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { filterByModule, useModules } from "../lib/modules";

/** Whether any student has written and is waiting for a reply. Quiet when messages are off or not ready. */
function useUnreadMessages(): boolean {
  const [unread, setUnread] = useState(false);
  useEffect(() => {
    let stopped = false;
    const check = () => {
      if (document.hidden) return;
      api
        .studioSchoolChats()
        .then((res) => { if (!stopped) setUnread(res.threads.some((t) => t.unread)); })
        .catch(() => { if (!stopped) setUnread(false); });
    };
    check();
    const timer = window.setInterval(check, 20000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, []);
  return unread;
}

/** Learn's sections. Standalone uses the 4-tab navigation (Home, Create, Explore, Earnings). */
export function useLearnTabs() {
  const moduleOn = useModules();
  const unread = useUnreadMessages();
  if (!providerHosted) {
    const items: Array<{ href: string; label: string; icon: typeof Home; badge?: boolean; module?: string }> = [
      { href: "/", label: "Home", icon: Home },
      { href: "/create", label: "Create", icon: Sparkles },
      { href: "/explore", label: "Explore", icon: Compass },
      { href: "/earnings", label: "Earnings", icon: Wallet, badge: unread },
    ];
    return filterByModule(items, moduleOn).map(({ href, label, icon, badge }) => ({ href, label, icon, ...(badge ? { badge } : {}) }));
  }
  return filterByModule([
    { href: "/", label: "Home", icon: Home },
    { href: "/create", label: "Create", icon: Sparkles },
    { href: "/explore", label: "Explore", icon: Compass },
    { href: "/schools", label: "Schools", icon: GraduationCap },
    { href: "/classroom", label: "Live", icon: Video, module: "learn.live" },
    { href: "/chat", label: "Chat", icon: MessageSquare, badge: unread },
    { href: "/earnings", label: "Earnings", icon: Wallet },
    { href: "/help", label: "Help", icon: LifeBuoy },
  ], moduleOn).map(({ href, label, icon, badge }) => ({ href, label, icon, ...(badge ? { badge } : {}) }));
}

export function isTabActive(href: string, pathname: string) {
  if (href === "/") return pathname === "/";
  if (href === "/create") {
    return ["/create", "/schools", "/classes", "/courses", "/classroom", "/live"].some((p) => pathname.startsWith(p));
  }
  if (href === "/explore") {
    return pathname.startsWith("/explore") || pathname.startsWith("/c/") || pathname.startsWith("/play");
  }
  if (href === "/earnings") {
    return ["/earnings", "/account", "/business", "/help", "/practice"].some((p) => pathname.startsWith(p));
  }
  const owned = href === "/schools" && ["/classes", "/courses", "/business"].some((p) => pathname.startsWith(p));
  return owned || pathname.startsWith(href);
}

/** learn.peebee.online on its own keeps this bottom bar. */
export function BottomNav() {
  const pathname = usePathname();
  const tabs = useLearnTabs();
  const unread = tabs.some((t) => t.href === "/chat" && t.badge);

  return (
    <nav aria-label="Primary navigation" className="customer-nav fixed inset-x-0 bottom-3 z-40 px-3 pointer-events-none pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-lg items-center justify-center">
        <ul className="customer-nav-capsule pointer-events-auto flex w-full items-stretch justify-around gap-1 rounded-[24px] p-1.5">
          {tabs.map((tab) => {
            const active = isTabActive(tab.href, pathname);
            const Icon = tab.icon;
            return (
              <li key={tab.href} className="flex-1">
                <Link
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`customer-nav-item relative flex h-16 flex-col items-center justify-center gap-1 rounded-[18px] px-1 py-1 text-xs font-bold transition-all duration-200 active:scale-95 ${active ? "is-active" : ""}`}
                >
                  <Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 1.8} aria-hidden />
                  {tab.href === "/chat" && unread && <span className="absolute right-[28%] top-2.5 h-2.5 w-2.5 rounded-full bg-gold ring-2 ring-[rgb(var(--surface-card))]" aria-label="New messages" />}
                  <span className="leading-none">{tab.label}</span>
                  {active && <span className="customer-nav-indicator absolute bottom-1.5 h-1 w-3.5 rounded-full" aria-hidden />}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
