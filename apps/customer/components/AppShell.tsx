"use client";

import { ModuleRouteGate } from "@peebee/shared/module-gate";
import { MODULE_ROUTES } from "../lib/module-routes";
import { useModules } from "../lib/modules";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { noteInAppNavigation } from "../lib/nav-primary-action";
import { noteModuleVisit } from "../lib/nav-up";
import { useOrderNavContext } from "../lib/order-nav-context";
import { usePathname } from "next/navigation";
import { useAuth } from "../lib/auth-context";
import { AuthGate } from "./AuthGate";
import { BottomNav } from "./BottomNav";
import { getWebPracticeExample } from "./clarion-web/practice-examples";
import { isCustomerUiPractice } from "../lib/practice/mode";
import { useClarionPhone } from "../lib/clarion-web-surface";
import { isClarionWeb } from "./clarion-web/sections";
import { CustomerChrome } from "./CustomerChrome";
import { HeaderDrawerProvider } from "../lib/header-drawer";
import { ChatDrawerShell } from "../lib/chat-drawer";
import { FoodBusinessTheme } from "./FoodBusinessTheme";
import { OfflineBanner } from "./OfflineBanner";
import { StaleDataNotice } from "./StaleDataNotice";
import { GuestAccessProvider } from "../lib/guest-access";
import { PracticeModeBanner, PracticeModeGuard, PracticeModePrompt } from "./PracticeMode";
import { ExploreWelcomeExperience } from "./home/HomeScreensaver";
import { isNavigationOverlayOpen, subscribeToNavigationOverlay } from "../lib/location-flow-state";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const moduleOn = useModules();
  const gated = <ModuleRouteGate rules={MODULE_ROUTES} pathname={pathname} modules={moduleOn}>{children}</ModuleRouteGate>;
  const { user } = useAuth();
  // Lets the nav's Back use router.back() only when there is an in-app screen to return to.
  useEffect(() => { noteInAppNavigation(pathname); }, [pathname]);
  // Module trail for the bottom nav's hierarchical Back.
  const orderNav = useOrderNavContext();
  const orderGroup = orderNav?.path === pathname ? orderNav.group : null;
  useEffect(() => { noteModuleVisit(pathname, orderGroup); }, [pathname, orderGroup]);
  const navigationOverlayOpen = useSyncExternalStore(subscribeToNavigationOverlay, isNavigationOverlayOpen, () => false);
  const phone = useClarionPhone();
  // Read ?type= from the address bar so the root shell doesn't need useSearchParams (which forces a Suspense bailout).
  const createType = useSyncExternalStore(subscribeToLocationSearch, readCreateType, () => null);
  const detail = /^\/clarion-web\/(campaigns|projects|celebrations|groups|petitions)\/([a-z-]+)\/?$/.exec(pathname);
  const sample = phone && detail && isCustomerUiPractice()
    ? getWebPracticeExample(detail[1] as Parameters<typeof getWebPracticeExample>[0], detail[2])
    : null;
  // Shared petition links and the web Petitions create page use the app presentation on phones,
  // so the shared bottom nav carries Sign, Next, Save draft and Publish.
  const petitionWebApp = /^\/clarion-web\/petitions\/[^/]+\/?$/.test(pathname)
    || (pathname.replace(/\/$/, "") === "/clarion-web/create" && createType === "petition");
  const mobileClarion = phone && (
    /^\/clarion-web(?:\/(?:campaigns|projects|celebrations|groups|petitions|circles))?\/?$/.test(pathname)
    || Boolean(sample?.listing || (sample && detail?.[1] === "celebrations"))
    || petitionWebApp
  );
  if (isClarionWeb(pathname) && !mobileClarion) return gated;
  // A standalone visitor can always browse public discovery without an account.
  const Access = mobileClarion ? PublicClarionAccess : AuthGate;
  const foodBusinessId=/^\/restaurants\/([^/]+)(?:\/items\/[^/]+)?$/.exec(pathname)?.[1];
  const isFoodDetail=/^\/restaurants\/[^/]+\/items\/[^/]+$/.test(pathname);
  // A shared channel, cause or post link: signed out, it is a clean public page with its own top bar.
  const isPublicChannelPage = !user && /^\/(c|give|post)\/[^/]+\/?$/.test(pathname);
  const isGuestInvite = pathname === "/guest/invite" || pathname.startsWith("/guest/invite/");
  const isAuthPage = isPublicChannelPage || pathname === "/login" || pathname === "/activate" || pathname === "/forgot-password" || pathname.startsWith("/verify") || pathname.startsWith("/trip/") || pathname.startsWith("/guest/") || pathname.startsWith("/receipt/") || pathname.startsWith("/ticket/");
  // "/chat" itself is a normal list screen (conversations) with the usual
  // header + nav; a specific thread ("/chat/<counterpartId>" for order
  // chat, or "/restaurants/<id>/chat" for restaurant chat) takes over the
  // whole screen — its own header/footer replace BrandHeader/BottomNav so
  // the conversation gets the full viewport with nothing floating over it.
  const isChatThread = pathname.startsWith("/chat/") || /^\/restaurants\/[^/]+\/chat$/.test(pathname);
  // A product (/product/<id> or /store/<id>/product/<productId>) takes the full
  // viewport, with no BrandHeader or BottomNav. A restaurant menu and a shop,
  // pharmacy, or other store storefront (/store/<id>, /stores) keep both.
  const isSingleProduct = pathname.startsWith("/product/") || /^\/store\/[^/]+\/product\/[^/]+$/.test(pathname);
  // Spotlight is an edge-to-edge immersive feed: no header. It keeps the bottom nav,
  // which becomes Spotlight's own menu (Home button + five filters) floating over the feed.
  const isSpotlight = pathname === "/spotlight" || pathname.startsWith("/spotlight/");
  // Going live (the camera, or a helper device) takes the whole screen, like Spotlight, with no header or menu.
  const isGoLive = pathname === "/live" || pathname.startsWith("/live/");
  // Peebee Stage course player (/learn/play/<id>) uses its own integrated Peebee gold bottom course navigation.
  const isLearnStage = pathname.startsWith("/learn/play/") && !pathname.endsWith("/exam");
  const isImmersiveFullscreen = isSingleProduct || isGoLive || isLearnStage;

  const showHeader = (!isAuthPage || isGuestInvite) && !isChatThread && !isFoodDetail && !isImmersiveFullscreen && !isSpotlight;
  const showNav = !isAuthPage && !isChatThread && !isFoodDetail && !navigationOverlayOpen && !isImmersiveFullscreen;
  const page = foodBusinessId ? <FoodBusinessTheme key={foodBusinessId} id={foodBusinessId}>{gated}</FoodBusinessTheme> : gated;
  const navigation = showNav && <BottomNav clarionWeb={mobileClarion} />;

  return (
    <GuestAccessProvider>
    <Access>
      <ExploreWelcomeExperience />
      <ChatDrawerShell>

      {user && <PracticeModeGuard role="customer" pathname={pathname} />}
      {user && !isAuthPage && <PracticeModePrompt role="customer" />}
      {user && !isAuthPage && <PracticeModeBanner role="customer" />}
      <HeaderDrawerProvider expandMenu={showHeader}>
      {showHeader ? (
        <CustomerChrome navigation={navigation} hasNav={showNav}>{page}</CustomerChrome>
      ) : <>
        <OfflineBanner />
        <StaleDataNotice />
        <main className={`mx-auto min-h-dvh max-w-lg ${showNav && !isSpotlight ? "customer-nav-content-clearance" : ""}`}>{page}</main>
        {!isSpotlight && !isGoLive && !isChatThread && !isAuthPage && <ViewportScrollEdges hasNav={showNav} />}
        {navigation}
      </>}
      </HeaderDrawerProvider>
      </ChatDrawerShell>
    </Access>
    </GuestAccessProvider>
  );
}

// Next.js client navigation goes through history.pushState/replaceState, so watch those plus Back/Forward.
const subscribeToLocationSearch = (change: () => void) => {
  const history = window.history;
  const push = history.pushState, replace = history.replaceState;
  const notify = () => queueMicrotask(change);
  history.pushState = function (...args) { const result = push.apply(this, args); notify(); return result; };
  history.replaceState = function (...args) { const result = replace.apply(this, args); notify(); return result; };
  window.addEventListener("popstate", change);
  return () => {
    if (history.pushState !== push) history.pushState = push;
    if (history.replaceState !== replace) history.replaceState = replace;
    window.removeEventListener("popstate", change);
  };
};
const readCreateType = () => new URLSearchParams(window.location.search).get("type");

function PublicClarionAccess({ children }: { children: React.ReactNode }) { return children; }

function ViewportScrollEdges({ hasNav }: { hasNav: boolean }) {
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sync = () => {
      const y = window.scrollY;
      const stickyBar = document.querySelector<HTMLElement>("[data-sticky-top-bar]");
      const top = Boolean(stickyBar && y > 4 && stickyBar.getBoundingClientRect().top <= 16);
      if (topRef.current) topRef.current.dataset.active = top ? "true" : "false";
      if (bottomRef.current) bottomRef.current.dataset.active = hasNav && document.documentElement.scrollHeight - window.innerHeight - y > 4 ? "true" : "false";
    };
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    ro?.observe(document.documentElement);
    return () => {
      window.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      ro?.disconnect();
    };
  }, [hasNav]);
  return (
    <>
      <div ref={topRef} className="customer-pane-edge customer-pane-edge--fixed customer-pane-edge--top" data-active="false" aria-hidden="true" />
      {hasNav && <div ref={bottomRef} className="customer-pane-edge customer-pane-edge--fixed customer-pane-edge--bottom" data-active="false" data-has-nav="true" aria-hidden="true" />}
    </>
  );
}
