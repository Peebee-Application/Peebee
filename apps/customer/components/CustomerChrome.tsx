"use client";

import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useChatDrawer } from "../lib/chat-drawer";
import { drawerRooms } from "../lib/drawer-rooms";
import { useHeaderDrawer } from "../lib/header-drawer";
import { useHomeMenu } from "../lib/home-menu";
import { useModules } from "../lib/modules";
import { BrandHeader } from "./BrandHeader";
import { HeaderWordmark } from "./HeaderWordmark";
import { OfflineBanner } from "./OfflineBanner";
import { StaleDataNotice } from "./StaleDataNotice";
import { TwoRoomsDrawer } from "./TwoRoomsDrawer";

const brandDescriptionId = "customer-current-location";
const taglines = ["Go with Peebee", "Food, rides and more", "Find your next stop", "Shop closer to home"];

export function CustomerChrome({ children, navigation, hasNav }: { children: ReactNode; navigation: ReactNode; hasNav: boolean }) {
  const pathname = usePathname();
  const drawer = useHeaderDrawer();
  const chat = useChatDrawer();
  const menu = useHomeMenu();
  const isEnabled = useModules();
  const [sidebarPath, setSidebarPath] = useState<string | null>(null);
  const sideOpen = sidebarPath === pathname && !chat.open && drawer.mode === "closed";
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const previousPath = useRef(pathname);
  const scrollPositions = useRef(new Map<string, number>());
  const restore = useRef(false);

  function syncEdges(element: HTMLElement | null) {
    const host = shell.current;
    if (!host || !element) return;
    // Measure the lowest visible content inside .customer-chrome-content relative
    // to the unscrolled sheet. If everything already fits above the floating nav,
    // lock vertical scrolling so empty bottom padding can never push content behind the header.
    const inner = content.current;
    if (inner && element.scrollTop <= 1) {
      const paneRect = element.getBoundingClientRect();
      const nav = hasNav ? document.getElementById("customer-primary-navigation") : null;
      const navRect = nav ? nav.getBoundingClientRect() : null;
      const visibleFloor = navRect && navRect.height > 0 ? navRect.top : paneRect.bottom;
      let contentBottom = paneRect.top;
      const walker = document.createTreeWalker(inner, NodeFilter.SHOW_ELEMENT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const el = node as HTMLElement;
        const tag = el.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") continue;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) continue;
        if (cs.position === "fixed" || cs.position === "sticky") continue;
        const isVisual = tag === "IMG" || tag === "SVG" || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A" || tag === "CANVAS" || tag === "VIDEO" || tag === "HR";
        let hasDirectText = false;
        if (!isVisual) {
          for (let i = 0; i < el.childNodes.length; i += 1) {
            const child = el.childNodes[i];
            if (child.nodeType === 3 && child.textContent && child.textContent.trim().length > 0) {
              hasDirectText = true;
              break;
            }
          }
        }
        if (!isVisual && !hasDirectText) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.bottom > contentBottom) contentBottom = r.bottom;
      }
      const hasContent = contentBottom > paneRect.top;
      const fits = hasContent && contentBottom + element.scrollTop <= visibleFloor;
      element.dataset.fits = fits ? "true" : "false";
    } else if (element.scrollTop > 1) {
      element.dataset.fits = "false";
    }
    const stickyBar = element.querySelector<HTMLElement>("[data-sticky-top-bar], .buy-composer.is-sticky, .buy-collection__bar");
    const top = Boolean(
      stickyBar &&
      element.scrollTop > 4 &&
      stickyBar.getBoundingClientRect().top - element.getBoundingClientRect().top <= 16,
    );
    const bottom = hasNav && element.scrollHeight - element.clientHeight - element.scrollTop > 4;
    host.dataset.edgeTop = top ? "true" : "false";
    host.dataset.edgeBottom = bottom ? "true" : "false";
  }

  function closeSidebar() {
    setSidebarPath(null);
    requestAnimationFrame(() => opener.current?.focus());
  }

  useEffect(() => {
    if (!sideOpen) return;
    closer.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSidebar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sideOpen]);

  useEffect(() => {
    const onPop = () => {
      restore.current = location.pathname !== previousPath.current;
      setSidebarPath(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const element = pane.current;
    const inner = content.current;
    if (!element) return;
    const update = () => syncEdges(element);
    update();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(element);
    if (inner) ro?.observe(inner);
    window.addEventListener("resize", update);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [pathname, hasNav]);

  useLayoutEffect(() => {
    const element = pane.current;
    if (!element || previousPath.current === pathname) return;
    previousPath.current = pathname;
    element.scrollTop = restore.current ? scrollPositions.current.get(pathname) ?? 0 : 0;
    restore.current = false;
    syncEdges(element);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      content.current?.getAnimations().forEach(animation => animation.cancel());
      content.current?.animate({ top: ["12px", "0px"] }, { duration: 180, easing: "ease-out" });
    }
  }, [pathname]);

  const rooms = drawerRooms({
    labels: {
      ride: menu.clusters.ride.label,
      shopping: menu.clusters.shopping.label,
      food: menu.clusters.food.label,
      learn: menu.clusters.learn.label,
      hive: menu.clusters.hive.label,
    },
    spaces: { enabled: menu.navigation.spacesEnabled, label: menu.navigation.spacesLabel },
    isEnabled,
  });

  return (
    <div className="customer-chrome" data-side-open={sideOpen} data-nav={hasNav}>
      <aside id="customer-side-drawer" className="customer-side-drawer customer-side-drawer--rooms" role="dialog" aria-modal="true" aria-label="Peebee menu" inert={!sideOpen}>
        <TwoRoomsDrawer open={sideOpen} pathname={pathname} rooms={rooms} closerRef={closer} onClose={closeSidebar} onNavigate={() => setSidebarPath(null)} />
      </aside>
      <div className="customer-chrome-surface" inert={sideOpen}>
        <BrandHeader
          brandDescriptionId={brandDescriptionId}
          renderBrand={details => <HeaderWordmark {...details} brandDescriptionId={brandDescriptionId} taglines={taglines} />}
          leadingControl={<button ref={opener} type="button" className="customer-header-toggle customer-sidebar-toggle" aria-label="Open sidebar" aria-controls="customer-side-drawer" aria-expanded={sideOpen}
            onClick={() => { drawer.close(); setSidebarPath(pathname); }}>
            <Menu size={24} aria-hidden />
          </button>}
        />
        <div ref={shell} className="customer-content-shell" data-edge-top="false" data-edge-bottom="false">
          <main ref={pane} className={`customer-content-pane ${hasNav ? "customer-nav-content-clearance" : ""}`}
            onScroll={event => {
              scrollPositions.current.set(pathname, event.currentTarget.scrollTop);
              syncEdges(event.currentTarget);
            }}>
            <OfflineBanner />
            <StaleDataNotice />
            <div ref={content} className="customer-chrome-content">{children}</div>
          </main>
          <div className="customer-pane-edge customer-pane-edge--top" aria-hidden="true" />
          {hasNav && <div className="customer-pane-edge customer-pane-edge--bottom" aria-hidden="true" />}
        </div>
        {navigation}
      </div>
      {sideOpen && <button type="button" className="customer-side-dismiss" aria-label="Close sidebar" tabIndex={-1} onClick={closeSidebar} />}
    </div>
  );
}
