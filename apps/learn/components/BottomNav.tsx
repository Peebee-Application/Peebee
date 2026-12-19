"use client";

import { GraduationCap, Home, LifeBuoy, MessageSquare, Sparkles, Video } from "lucide-react";
import { providerHosted } from "@peebee/shared/provider-path";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type CSSProperties } from "react";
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

/** Learn's core sections: Home (black anchor) + Create, Schools, Live, Chat (gold track), plus Help in Provider. Account lives in the top header. */
export function useLearnTabs() {
  const moduleOn = useModules();
  const unread = useUnreadMessages();
  const items: Array<{ href: string; label: string; icon: typeof Home; badge?: boolean; module?: string }> = [
    { href: "/", label: "Home", icon: Home },
    { href: "/create", label: "Create", icon: Sparkles },
    { href: "/schools", label: "Schools", icon: GraduationCap },
    { href: "/classroom", label: "Live", icon: Video, module: "learn.live" },
    { href: "/chat", label: "Chat", icon: MessageSquare, badge: unread },
    ...(providerHosted ? [{ href: "/help", label: "Help", icon: LifeBuoy }] : []),
  ];
  return filterByModule(items, moduleOn).map(({ href, label, icon, badge }) => ({ href, label, icon, ...(badge ? { badge } : {}) }));
}

export function isTabActive(href: string, pathname: string) {
  if (href === "/") return pathname === "/";
  if (href === "/create") {
    return ["/create", "/explore", "/c/", "/play", "/studio"].some((p) => pathname.startsWith(p));
  }
  if (href === "/schools") {
    return pathname.startsWith("/schools") || ["/classes", "/courses", "/business"].some((p) => pathname.startsWith(p));
  }
  if (href === "/classroom") return pathname.startsWith("/classroom") || pathname.startsWith("/live");
  return pathname.startsWith(href);
}

/** Matches the Customer app's continuous black shell + left Home anchor + right gold menu track. */
export function BottomNav() {
  const pathname = usePathname();
  const tabs = useLearnTabs();
  const homeTab = tabs.find((t) => t.href === "/") ?? { href: "/", label: "Home", icon: Home };
  const trackTabs = tabs.filter((t) => t.href !== "/");
  const homeActive = isTabActive(homeTab.href, pathname);
  const HomeIcon = homeTab.icon;

  return (
    <>
      <div aria-hidden className="customer-nav-scrim" />
      <nav aria-label="Primary navigation" className="customer-nav fixed inset-x-0 bottom-3 z-40 px-3 pointer-events-none pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-[640px] flex-col items-center gap-2">
          <div className="customer-nav-shell pointer-events-auto flex w-full items-stretch">
            <div className="customer-nav-anchor">
              <Link
                href={homeTab.href}
                aria-current={homeActive ? "page" : undefined}
                className={`customer-nav-anchor-button ${homeActive ? "is-active" : ""}`}
              >
                <HomeIcon strokeWidth={homeActive ? 2.5 : 2} aria-hidden />
                <span>{homeTab.label}</span>
              </Link>
            </div>
            <div
              className="customer-nav-menu-track"
              style={{ "--nav-count": Math.max(1, trackTabs.length) } as CSSProperties}
            >
              <ul className="customer-nav-items" aria-label="Learn menu">
                {trackTabs.map((tab) => {
                  const active = isTabActive(tab.href, pathname);
                  const Icon = tab.icon;
                  return (
                    <li key={tab.href}>
                      <Link
                        href={tab.href}
                        aria-current={active ? "page" : undefined}
                        className={`customer-nav-item ${active ? "is-active" : ""}`}
                      >
                        <Icon strokeWidth={active ? 2.6 : 2.1} aria-hidden />
                        {tab.href === "/chat" && tab.badge && (
                          <span
                            className="absolute right-[24%] top-2 h-2.5 w-2.5 rounded-full bg-black ring-2 ring-gold"
                            aria-label="New messages"
                          />
                        )}
                        <span>{tab.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      </nav>
    </>
  );
}
