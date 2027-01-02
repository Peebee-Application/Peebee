"use client";

import { isUserVerified } from "@peebee/shared";
import type { LucideIcon } from "lucide-react";
import {
  Bike,
  BookOpen,
  Briefcase,
  Car,
  ChefHat,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Croissant,
  HardHat,
  ListChecks,
  Package,
  Phone,
  Pill,
  Radio,
  ShoppingBag,
  ShoppingBasket,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
  Tv,
  UtensilsCrossed,
  WashingMachine,
  Wrench,
  X,
} from "lucide-react";
import localFont from "next/font/local";
import { BrandLogo } from "../BrandLogo";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-context";
import { clearExploreWelcome, hasPendingExploreWelcome } from "../../lib/explore-welcome";
import { useHomeMenu } from "../../lib/home-menu";
import {
  SCREENSAVER_MODULES,
  circularOffset,
  entityImagePose,
  entitySubtitle,
  navigateLevel,
  selectScreensaver,
  thumbLabelOf,
  wrapIndex,
  type ScreensaverEntity,
  type ScreensaverIcon,
  type ScreensaverModuleDef,
} from "../../lib/home-screensaver";
import { useModules } from "../../lib/modules";
import { DEFAULT_HOME_TEMPLATES, resolveHomeTemplates, type HomeTemplatesSettings } from "@peebee/shared";
import { api } from "../../lib/api";
import "./home-screensaver.css";

// Latin variable file (one woff2 covers every weight). Each face is declared
// separately so a weight in between still snaps the way the Google CSS did.
const jakarta = localFont({
  src: [
    { path: "../../lib/fonts/plus-jakarta-sans/plus-jakarta-sans-latin.woff2", weight: "400", style: "normal" },
    { path: "../../lib/fonts/plus-jakarta-sans/plus-jakarta-sans-latin.woff2", weight: "500", style: "normal" },
    { path: "../../lib/fonts/plus-jakarta-sans/plus-jakarta-sans-latin.woff2", weight: "600", style: "normal" },
    { path: "../../lib/fonts/plus-jakarta-sans/plus-jakarta-sans-latin.woff2", weight: "700", style: "normal" },
    { path: "../../lib/fonts/plus-jakarta-sans/plus-jakarta-sans-latin.woff2", weight: "800", style: "normal" },
  ],
  display: "swap",
});

const ICONS: Record<ScreensaverIcon, LucideIcon> = {
  phone: Phone,
  package: Package,
  bag: ShoppingBag,
  truck: Truck,
  bike: Bike,
  car: Car,
  utensils: UtensilsCrossed,
  chef: ChefHat,
  croissant: Croissant,
  list: ListChecks,
  basket: ShoppingBasket,
  store: Store,
  pill: Pill,
  sparkles: Sparkles,
  washer: WashingMachine,
  wrench: Wrench,
  hardhat: HardHat,
  briefcase: Briefcase,
  book: BookOpen,
  radio: Radio,
  tv: Tv,
};

const AUTOPLAY_MS = 5600;

/** Survives client navigations so Back returns to the same slide. A full reload is a new launch. */
let launch: { closed: boolean; view: "cover" | "module"; moduleIndex: number; entityIndex: number } = {
  closed: false,
  view: "cover",
  moduleIndex: 0,
  entityIndex: 0,
};
const launchListeners = new Set<() => void>();

function subscribeLaunch(listener: () => void) {
  launchListeners.add(listener);
  return () => { launchListeners.delete(listener); };
}

/** Opens the full-screen slideshow again from the home card. */
export function openHomeScreensaver() {
  launch = { ...launch, closed: false, view: "cover" };
  for (const listener of launchListeners) listener();
}

type Slide = ScreensaverModuleDef & { title: string };

type PageSnap = {
  id: string;
  mode: "cover" | "module";
  src?: string;
  position?: string;
  gradient: string;
  title: string;
  sub: string;
  entity: ScreensaverEntity | null;
};

type Flight = {
  id: string;
  axis: "cluster" | "entity" | "open";
  dir: 1 | -1;
  progress: number;
  dragging: boolean;
  commitOnEnd: boolean;
  reduced: boolean;
  settled?: boolean;
  outgoing: PageSnap;
  incoming: PageSnap;
  apply: () => void;
};

function layerStyle(role: "out" | "in", flight: Flight): React.CSSProperties {
  const { dir, progress, reduced } = flight;
  // Leave a clear handoff between text blocks, including during a dragged slide.
  const copyOpacity = role === "out" ? Math.max(0, 1 - progress * 2.5) : Math.max(0, (progress - 0.35) * 1.7);
  const copyDelay = `${(flight.commitOnEnd ? role === "in" : role === "out") ? 180 : 0}ms`;
  const copyY = `${role === "out" ? -progress * 18 : (1 - progress) * 28}px`;
  if (flight.axis === "open") {
    if (reduced) return { opacity: role === "out" ? 1 - progress : Math.max(progress, 0.001), zIndex: role === "out" ? 2 : 1, transform: "none" };
    return {
      zIndex: role === "out" ? 2 : 1,
      transform: "none",
      "--hs-cover-fade": role === "out" ? 1 - progress : 1,
      "--hs-copy-opacity": role === "out" ? Math.max(0, 1 - progress * 1.35) : Math.min(1, Math.max(0, (progress - 0.15) * 1.3)),
      "--hs-copy-y": copyY,
      "--hs-copy-delay": "0ms",
    } as React.CSSProperties;
  }
  if (reduced && flight.axis !== "entity") return { opacity: role === "out" ? 1 - progress : Math.max(progress, 0.001), zIndex: role === "out" ? 2 : 1, transform: "none", "--hs-copy-opacity": copyOpacity, "--hs-copy-y": "0px" } as React.CSSProperties;
  if (flight.axis === "cluster" && flight.incoming.mode === "cover") return {
    zIndex: role === "out" ? 2 : 1,
    "--hs-image-x": `${role === "out" ? -dir * progress * 100 : dir * (1 - progress) * 100}%`,
    "--hs-copy-opacity": copyOpacity,
    "--hs-copy-delay": copyDelay,
    "--hs-copy-y": reduced ? "0px" : copyY,
  } as React.CSSProperties;
  // The current photo recedes. The next one rises from behind the white sheet.
  if (flight.axis === "entity") {
    const pose = entityImagePose(role, progress, reduced);
    return {
      zIndex: role === "out" ? 2 : 1,
      "--hs-image-y": `${pose.yPercent}%`,
      "--hs-image-scale": pose.scale,
      "--hs-image-opacity": pose.opacity,
      "--hs-copy-opacity": copyOpacity,
      "--hs-copy-delay": copyDelay,
      "--hs-copy-y": reduced ? "0px" : copyY,
      "--hs-copy-x": "0px",
      "--hs-roll": `${reduced ? 0 : role === "out" ? progress * 90 : -90 * (1 - progress)}deg`,
    } as React.CSSProperties;
  }
  const copyStyle = { "--hs-copy-opacity": copyOpacity, "--hs-copy-delay": copyDelay, "--hs-copy-y": reduced ? "0px" : copyY } as React.CSSProperties;
  if (role === "out") return { ...copyStyle, transform: `translate3d(${-dir * progress * 100}%, 0, 0)`, opacity: 1, zIndex: 2 };
  // Cluster pages also stay full size while sliding across the frame.
  return { ...copyStyle, transform: `translate3d(${dir * (1 - progress) * 100}%, 0, 0)`, opacity: 1, zIndex: 1 };
}

function thumbGroupStyle(role: "in" | "out", flight: Flight): React.CSSProperties {
  const { progress, dir, reduced, commitOnEnd } = flight;
  return {
    opacity: role === "out" ? Math.max(0, 1 - progress * 2.5) : Math.max(0, (progress - 0.5) * 2),
    transform: reduced ? "none" : `translateX(${role === "out" ? -dir * progress * 24 : dir * (1 - progress) * 32}px)`,
    transitionDelay: `${(commitOnEnd ? role === "in" : role === "out") ? 380 : 0}ms`,
  };
}

function useSlides(): Slide[] {
  const moduleOn = useModules();
  const menu = useHomeMenu();
  return selectScreensaver(SCREENSAVER_MODULES, moduleOn, menu.hive.shortcuts).map((mod) => ({
    ...mod,
    title: menu.clusters[mod.cluster]?.label?.trim() || mod.title,
  }));
}

export function HomeLaunch({ children, startClosed = false }: { children: React.ReactNode; startClosed?: boolean }) {
  const slides = useSlides();
  const { user } = useAuth();
  const [closed, setClosed] = useState(launch.closed || startClosed);
  useEffect(() => subscribeLaunch(() => setClosed(launch.closed)), []);
  useEffect(() => {
    if (!user || !isUserVerified(user) || !hasPendingExploreWelcome(user.id)) return;
    openHomeScreensaver();
  }, [user?.id, user?.emailVerifiedAt, user?.phoneVerifiedAt]);
  const show = !closed && slides.length > 0;
  return (
    <>
      <div {...(show ? { inert: true, "aria-hidden": true as const } : {})}>{children}</div>
      {show && (
        <HomeScreensaver
          slides={slides}
          onClose={() => {
            launch = { ...launch, closed: true };
            if (user) clearExploreWelcome(user.id);
            setClosed(true);
          }}
        />
      )}
    </>
  );
}

/** Shows the same full Explore experience after registration or a long absence, wherever auth returns the customer. */
export function ExploreWelcomeExperience() {
  const pathname = usePathname();
  const { user } = useAuth();
  const slides = useSlides();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (pathname === "/" || pathname === "/login" || pathname === "/forgot-password" || pathname === "/verify" || !user || !hasPendingExploreWelcome(user.id)) {
      setOpen(false);
      return;
    }
    openHomeScreensaver();
    setOpen(true);
  }, [pathname, user?.id, user?.emailVerifiedAt, user?.phoneVerifiedAt]);
  if (!open || !user || slides.length === 0) return null;
  return <HomeScreensaver key={user.id} slides={slides} onClose={() => { clearExploreWelcome(user.id); setOpen(false); }} />;
}

function ExploreTypewriter({ lines, timing, onIndexChange }: { lines: string[]; timing: HomeTemplatesSettings; onIndexChange: (index: number) => void }) {
  const [frame, setFrame] = useState({ index: 0, letters: 0, leaving: false });
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  const line = lines[frame.index % lines.length];
  useEffect(() => { onIndexChange(reduced ? 0 : frame.index); }, [frame.index, onIndexChange, reduced]);
  useEffect(() => {
    if (reduced) return;
    const delay = frame.leaving ? 240 : frame.letters < line.length ? timing.exploreTypeMs : timing.exploreHoldSeconds * 1000;
    const timer = window.setTimeout(() => setFrame((previous) => previous.leaving
      ? { index: (previous.index + 1) % lines.length, letters: 0, leaving: false }
      : previous.letters < line.length
        ? { ...previous, letters: previous.letters + 1 }
        : { ...previous, leaving: true }), delay);
    return () => window.clearTimeout(timer);
  }, [frame, line, lines.length, reduced, timing.exploreTypeMs, timing.exploreHoldSeconds]);
  return <span className={`hs-home-explore__sub${!reduced && frame.leaving ? " is-leaving" : ""}`} dir="ltr" aria-hidden>
    {reduced ? lines[0] : line.slice(0, frame.letters)}
    {!reduced && <span className="hs-home-explore__cursor" />}
  </span>;
}

/** Reopens the slideshow. Hidden when every module is switched off. */
export function ExplorePeebeeCard({ timing }: { timing?: HomeTemplatesSettings } = {}) {
  const slides = useSlides();
  const [photoIndex, setPhotoIndex] = useState(0);
  const [savedTiming, setSavedTiming] = useState(DEFAULT_HOME_TEMPLATES);
  useEffect(() => {
    if (timing) return;
    let active = true;
    void api.getSettings().then(({ settings }) => { if (active) setSavedTiming(resolveHomeTemplates(settings.homeTemplates)); }).catch(() => {});
    return () => { active = false; };
  }, [timing]);
  if (slides.length === 0) return null;
  const config = timing ?? savedTiming;
  const eligibleLines = config.exploreLines.filter((entry) => slides.some((slide) => slide.id === entry.module));
  const entries = eligibleLines.length ? eligibleLines : DEFAULT_HOME_TEMPLATES.exploreLines.filter((entry) => slides.some((slide) => slide.id === entry.module));
  const lines = entries.map((entry) => entry.text);
  const photo = slides.find((slide) => slide.id === entries[photoIndex % entries.length].module) ?? slides[0];
  return (
    <button type="button" className="hs-home-explore" onClick={openHomeScreensaver} aria-label="Explore Peebee — open screensaver">
      <span className="hs-home-explore__media" aria-hidden style={{ backgroundImage: `url("${photo.cover}")`, backgroundPosition: photo.coverPosition ?? "center" }} />
      <span className="hs-home-explore__copy">
        <span className="hs-home-explore__badge"><ShieldCheck size={14} aria-hidden />Fast. Reliable. Trusted.</span>
        <span className="hs-home-explore__title">Explore Peebee</span>
        <ExploreTypewriter key={JSON.stringify(entries)} lines={lines} timing={config} onIndexChange={setPhotoIndex} />
      </span>
      <ChevronRight size={20} strokeWidth={2.2} aria-hidden />
    </button>
  );
}

function HomeScreensaver({ slides, onClose }: { slides: Slide[]; onClose: () => void }) {
  const [view, setView] = useState(launch.view);
  const [moduleIndex, setModuleIndex] = useState(launch.moduleIndex);
  const [entityIndex, setEntityIndex] = useState(launch.entityIndex);
  const frameRef = useRef<HTMLDivElement>(null);
  const pausedByUser = useRef(false);
  const timer = useRef(0);
  const [flight, setFlight] = useState<Flight | null>(null);
  const flightRef = useRef<Flight | null>(null);
  const [risenCopy, setRisenCopy] = useState<ReadonlySet<string>>(() => new Set());
  const actions = useRef({
    view,
    moduleIndex: 0,
    entityIndex: 0,
    moduleCount: 0,
    entityCount: 0,
    openModule: () => {},
    stepModule: (_dir: 1 | -1) => {},
    stepEntity: (_dir: 1 | -1) => {},
    autoplay: () => {},
  });

  const mi = slides.length === 0 ? 0 : Math.min(moduleIndex, slides.length - 1);
  const slide = slides[mi]!;
  const entities = slide?.entities ?? [];
  const ei = entities.length === 0 ? 0 : Math.min(entityIndex, entities.length - 1);
  const entity = entities[ei];

  useEffect(() => {
    launch = { ...launch, view, moduleIndex: mi, entityIndex: ei };
  }, [view, mi, ei]);

  function stopAutoplay() {
    pausedByUser.current = true;
    window.clearInterval(timer.current);
  }

  function putFlight(next: Flight | null) {
    flightRef.current = next;
    setFlight(next);
  }

  function rememberCopy(id: string) {
    setRisenCopy((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }

  function pageSnap(s: Slide, ent: ScreensaverEntity, mode: "cover" | "module"): PageSnap {
    return {
      id: `${mode}:${s.id}:${ent.id}`,
      mode,
      src: mode === "cover" ? s.cover : ent.image,
      position: mode === "cover" ? s.coverPosition : ent.imagePosition,
      gradient: mode === "cover" ? s.coverGradient : ent.gradient,
      title: mode === "cover" ? s.title : ent.title,
      sub: mode === "cover" ? entitySubtitle(s.entities) : ent.meta,
      entity: mode === "module" ? ent : null,
    };
  }

  function currentSnap(): PageSnap {
    return pageSnap(slide, entity, view);
  }

  function playSnap(dir: 1 | -1, incoming: PageSnap, apply: () => void, dragging = false, progress = 0, axis: Flight["axis"] = "cluster") {
    if (flightRef.current && !dragging) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next: Flight = {
      id: nextFlightId(dir, incoming.id),
      dir,
      axis,
      progress,
      dragging,
      commitOnEnd: !dragging,
      reduced,
      outgoing: currentSnap(),
      incoming,
      apply,
    };
    putFlight(next);
    if (!dragging) requestAnimationFrame(() => requestAnimationFrame(() => putFlight(flightRef.current && flightRef.current.id === next.id ? { ...flightRef.current, progress: 1 } : flightRef.current)));
  }

  // Detail flights animate their children rather than the page itself. Also
  // settle when a browser suppresses transitionend (for example in a hidden tab).
  useEffect(() => {
    if (!flight || flight.dragging) return;
    const timeout = window.setTimeout(() => {
      const current = flightRef.current;
      if (!current || current.id !== flight.id || current.settled) return;
      current.settled = true;
      if (current.commitOnEnd && current.progress >= 1) {
        rememberCopy(current.incoming.id);
        current.apply();
      }
      putFlight(null);
    }, flight.reduced ? 180 : flight.axis === "cluster" ? 1200 : 1520);
    return () => window.clearTimeout(timeout);
  }, [flight]);

  function stepModule(dir: 1 | -1, userInitiated = true) {
    if (slides.length < 2 || !slide || !entity) return;
    if (userInitiated) stopAutoplay();
    const index = wrapIndex(mi + dir, slides.length);
    const next = slides[index];
    const ent = next?.entities[0];
    if (!next || !ent) return;
    playSnap(dir, pageSnap(next, ent, view), () => { setModuleIndex(index); setEntityIndex(0); });
  }

  function stepEntity(dir: 1 | -1) {
    if (view !== "module" || entities.length < 2 || !slide || !entity) return;
    stopAutoplay();
    const index = wrapIndex(ei + dir, entities.length);
    const ent = entities[index];
    if (!ent) return;
    playSnap(dir, pageSnap(slide, ent, "module"), () => setEntityIndex(index), false, 0, "entity");
  }

  function goModule(index: number) {
    if (!slide || !entity || index === mi) return;
    stopAutoplay();
    const dir: 1 | -1 = circularOffset(index, mi, slides.length) >= 0 ? 1 : -1;
    const next = slides[index];
    const ent = next?.entities[0];
    if (!next || !ent) return;
    playSnap(dir, pageSnap(next, ent, view), () => { setModuleIndex(index); setEntityIndex(0); });
  }

  function goEntity(index: number) {
    if (view !== "module" || !slide || !entity || index === ei) return;
    stopAutoplay();
    const dir: 1 | -1 = circularOffset(index, ei, entities.length) >= 0 ? 1 : -1;
    const ent = entities[index];
    if (!ent) return;
    playSnap(dir, pageSnap(slide, ent, "module"), () => setEntityIndex(index), false, 0, "entity");
  }

  function onFlightEnd(event: React.TransitionEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.propertyName !== "transform" && event.propertyName !== "opacity") return;
    const current = flightRef.current;
    if (!current || current.dragging || current.settled) return;
    current.settled = true;
    if (current.commitOnEnd && current.progress >= 1) {
      rememberCopy(current.incoming.id);
      current.apply();
    }
    putFlight(null);
  }

  function openModule() {
    stopAutoplay();
    const first = entities[0];
    if (!first || flightRef.current) return;
    playSnap(1, pageSnap(slide, first, "module"), () => { setEntityIndex(0); setView("module"); }, false, 0, "open");
  }

  function backToCover() {
    stopAutoplay();
    setView("cover");
  }

  useEffect(() => {
    actions.current = {
      view,
      moduleIndex: mi,
      entityIndex: ei,
      moduleCount: slides.length,
      entityCount: entities.length,
      openModule,
      stepModule,
      stepEntity,
      autoplay: () => stepModule(1, false),
    };
  });

  useEffect(() => {
    frameRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const blocked = [document.querySelector(".customer-header"), document.querySelector(".customer-nav")]
      .filter((node): node is Element => !!node);
    for (const node of blocked) node.setAttribute("inert", "");
    return () => {
      document.documentElement.style.overflow = previous;
      for (const node of blocked) node.removeAttribute("inert");
    };
  }, []);

  useEffect(() => {
    if (view !== "cover" || slides.length < 2 || pausedByUser.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = () => {
      window.clearInterval(timer.current);
      if (document.hidden) return;
      timer.current = window.setInterval(() => {
        if (document.hidden || pausedByUser.current) return;
        actions.current.autoplay();
      }, AUTOPLAY_MS);
    };
    const onVisible = () => { if (document.hidden || pausedByUser.current) window.clearInterval(timer.current); else start(); };
    start();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer.current);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [view, slides.length]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let wheelX = 0;
    let wheelY = 0;
    let lockedUntil = 0;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const now = Date.now();
      if (now < lockedUntil || flightRef.current) return;
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      const act = actions.current;
      if (horizontal) {
        wheelX += event.deltaX;
        if (Math.abs(wheelX) < 48) return;
        const dir: 1 | -1 = wheelX > 0 ? 1 : -1;
        wheelX = 0;
        const decision = navigateLevel(act.view, act.moduleIndex, act.entityIndex, act.moduleCount, act.entityCount, "x", dir);
        if (decision !== "ignore" && decision !== "open") act.stepModule(dir);
      } else {
        wheelY += event.deltaY;
        if (Math.abs(wheelY) < 48) return;
        const dir: 1 | -1 = wheelY > 0 ? 1 : -1;
        wheelY = 0;
        const decision = navigateLevel(act.view, act.moduleIndex, act.entityIndex, act.moduleCount, act.entityCount, "y", dir);
        if (decision === "open") act.openModule();
        else if (decision !== "ignore") act.stepEntity(dir);
      }
      lockedUntil = now + 800;
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      const act = actions.current;
      if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
      const keyDir: 1 | -1 | null = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : null;
      if (!keyDir) return;
      event.preventDefault();
      const axis = event.key === "ArrowLeft" || event.key === "ArrowRight" ? "x" : "y";
      const decision = navigateLevel(act.view, act.moduleIndex, act.entityIndex, act.moduleCount, act.entityCount, axis, keyDir);
      if (decision === "open") act.openModule();
      else if (decision !== "ignore" && axis === "x") act.stepModule(keyDir);
      else if (decision !== "ignore") act.stepEntity(keyDir);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const selector = 'a[href], button:not([disabled]):not([tabindex="-1"])';
    function onTab(event: KeyboardEvent) {
      if (event.key !== "Tab" || !frame) return;
      const items = [...frame.querySelectorAll<HTMLElement>(selector)].filter((el) => !el.hasAttribute("disabled"));
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !frame.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !frame.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onTab);
    return () => document.removeEventListener("keydown", onTab);
  }, [view, mi, ei]);

  if (!slide || !entity) return null;

  const pending = flight && flight.progress > 0 && (flight.dragging || flight.commitOnEnd) ? flight.incoming : null;
  const thumbModule = pending ? slides.find((item) => item.entities.some((ent) => pending.id === `${pending.mode}:${item.id}:${ent.id}`)) ?? slide : slide;
  const thumbIndex = pending?.entity ? Math.max(0, thumbModule.entities.findIndex((ent) => ent.id === pending.entity?.id)) : ei;
  const clusterFlight = view === "module" && flight?.axis === "cluster" ? flight : null;
  const incomingModule = clusterFlight ? slides.find((item) => clusterFlight.incoming.id.startsWith(`module:${item.id}:`)) ?? slide : slide;
  const thumbSets: { module: Slide; active: number; role?: "in" | "out" }[] = clusterFlight
    ? [{ module: incomingModule, active: 0, role: "in" }, { module: slide, active: ei, role: "out" }]
    : [{ module: thumbModule, active: thumbIndex }];
  const layers: { snap: PageSnap; role?: "in" | "out" }[] = flight
    ? [{ snap: flight.incoming, role: "in" }, { snap: flight.outgoing, role: "out" }]
    : [{ snap: currentSnap() }];

  return (
    <div className={`${jakarta.className} hs-overlay`}>
      <div
        ref={frameRef}
        className="hs-frame"
        data-view={view}
        role="dialog"
        aria-modal="true"
        aria-label="Peebee"
        aria-describedby="hs-help"
        tabIndex={-1}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={clearGesture}
      >
        <div className="hs-stage">
          {layers.map(({ snap, role }) => (
            <PageLayer key={snap.id} snap={snap} motion={flight?.axis} phase={role}
              className={flight ? (flight.dragging ? "hs-layer is-flight is-drag" : "hs-layer is-flight") : "hs-layer"}
              style={flight && role ? layerStyle(role, flight) : undefined}
              hidden={role === "out"} rise={!role && !risenCopy.has(snap.id)} onEnd={role === "out" ? onFlightEnd : undefined} />
          ))}
        </div>

        <div className="hs-top">
          {view === "cover" ? <BrandLogo variant="light" className="hs-wordmark" /> : (
            <button type="button" className="hs-explore" aria-label="Back to slideshow" onClick={backToCover}>
              <ChevronDown size={18} strokeWidth={2.2} aria-hidden />Explore
            </button>
          )}
          <button type="button" className="hs-glass hs-close" aria-label="Close and go to home" onClick={onClose}>
            <X size={18} strokeWidth={2.2} aria-hidden />
          </button>
        </div>

        {view === "cover" && (
          <div className="hs-cover-nav"><Dots slides={slides} index={slides.indexOf(thumbModule)} onSelect={goModule} /></div>
        )}

        <p id="hs-help" className="hs-sr">
          Left and right move between modules. Up opens a module, then up and down loop through it without leaving the module.
        </p>

        {(view === "cover" || flight?.axis === "open") && (
          <DetailsReveal
            title={slide.title}
            entity={entities[0] ?? entity}
            progress={flight?.axis === "open" && !flight.reduced ? flight.progress : 0}
            dragging={!!flight?.dragging && flight.axis === "open"}
            onOpen={openModule}
          />
        )}

        {(view === "module" || flight?.axis === "open") && (
          <>
            <div className="hs-mod-switch" style={flight?.axis === "open" ? { opacity: flight.progress, transition: flight.dragging ? "none" : "opacity 900ms ease" } : undefined}>
              <span className="hs-glass hs-name-pill">{thumbModule.title}</span>
              <Dots slides={slides} index={slides.indexOf(thumbModule)} onSelect={goModule} />
            </div>
            {thumbSets.map(({ module: mod, active, role }) => (
              <div key={mod.id} className={clusterFlight ? `hs-thumb-group is-flight${clusterFlight.dragging ? " is-drag" : ""}` : "hs-thumb-group"}
                data-phase={role} style={flight?.axis === "open" ? { opacity: flight.reduced ? 1 : flight.progress, transition: flight.dragging ? "none" : "opacity 900ms ease" } : clusterFlight && role ? thumbGroupStyle(role, clusterFlight) : undefined}
                inert={!!clusterFlight || flight?.axis === "open" || undefined} aria-hidden={role === "out" || flight?.axis === "open" || undefined}>
                <Thumbs entities={mod.entities} active={active} moduleId={mod.id} onSelect={goEntity} hideCurrent={flight?.axis === "open"} />
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );

  function clearGesture() {
    const current = flightRef.current;
    gesture.current = null;
    if (current?.dragging) putFlight({ ...current, dragging: false, progress: 0, commitOnEnd: false });
  }

  function trackHorizontal(dx: number) {
    const dir: 1 | -1 = dx < 0 ? 1 : -1;
    const width = frameRef.current?.clientWidth || 1;
    const progress = Math.min(1, Math.abs(dx) / width);
    const existing = flightRef.current;
    if (!existing || existing.dir !== dir || !existing.dragging) {
        if (slides.length < 2) return;
        const index = wrapIndex(mi + dir, slides.length);
        const next = slides[index];
        const ent = next?.entities[0];
        if (!next || !ent) return;
        playSnap(dir, pageSnap(next, ent, view), () => { setModuleIndex(index); setEntityIndex(0); }, true, progress);
      return;
    }
    putFlight({ ...existing, progress, dragging: true });
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (flightRef.current) return;
    stopAutoplay();
    if ((event.target as HTMLElement).closest("button, a")) return;
    gesture.current = { x: event.clientX, y: event.clientY, axis: null };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    if (!start || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      start.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    }
    if (start.axis === "x") { if (view === "cover") trackHorizontal(dx); }
    else if (view === "cover" && (dy < 0 || flightRef.current?.axis === "open")) {
      const progress = Math.min(1, Math.max(0, -dy) / (frameRef.current?.clientHeight || 1));
      const existing = flightRef.current;
      if (existing?.dragging && existing.axis === "open") putFlight({ ...existing, progress });
      else if (entities[0]) playSnap(1, pageSnap(slide, entities[0], "module"), () => { setEntityIndex(0); setView("module"); }, true, progress, "open");
    }
    else if (view === "module" && entities.length > 1) {
      const dir: 1 | -1 = dy < 0 ? 1 : -1;
      const progress = Math.min(1, Math.abs(dy) / (frameRef.current?.clientHeight || 1));
      const existing = flightRef.current;
      if (existing?.dragging && existing.dir === dir) putFlight({ ...existing, progress });
      else {
        const index = wrapIndex(ei + dir, entities.length);
        playSnap(dir, pageSnap(slide, entities[index]!, "module"), () => setEntityIndex(index), true, progress, "entity");
      }
    }
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    gesture.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const verticalFlight = flightRef.current;
    if (verticalFlight?.dragging && verticalFlight.axis !== "cluster") {
      const commit = verticalFlight.axis === "open" ? dy <= -48 : Math.abs(dy) >= 48;
      putFlight({ ...verticalFlight, dragging: false, progress: commit ? 1 : 0, commitOnEnd: commit });
      return;
    }
    const horizontal = start.axis === "x" || (start.axis !== "y" && Math.abs(dx) > Math.abs(dy) && Math.abs(dx) >= 48);
    if (horizontal) {
      if (view !== "cover") return;
      const dir: 1 | -1 = dx < 0 ? 1 : -1;
      const current = flightRef.current;
      if (Math.abs(dx) < 48) {
        if (current?.dragging) putFlight({ ...current, dragging: false, progress: 0, commitOnEnd: false });
        return;
      }
      if (current?.dragging && current.dir === dir) {
        if (current.progress > 0.98) {
          current.settled = true;
          rememberCopy(current.incoming.id);
          current.apply();
          putFlight(null);
        }
        else putFlight({ ...current, dragging: false, progress: 1, commitOnEnd: true });
        return;
      }
      stepModule(dir);
      return;
    }
    if (Math.abs(dy) < 48) return;
    if (dy < 0) { if (view === "cover") openModule(); else stepEntity(1); }
    else if (view === "module") stepEntity(-1);
  }
}

const gesture = { current: null as { x: number; y: number; axis: "x" | "y" | null } | null };
let flightSerial = 0;
function nextFlightId(dir: number, incomingId: string) {
  flightSerial += 1;
  return `${flightSerial}-${dir}-${incomingId}`;
}

function PageLayer({ motion, phase, snap, className, style, hidden, rise, onEnd }: {
  motion?: Flight["axis"];
  phase?: "in" | "out";
  snap: PageSnap;
  className?: string;
  style?: React.CSSProperties;
  hidden?: boolean;
  rise?: boolean;
  onEnd?: (event: React.TransitionEvent<HTMLDivElement>) => void;
}) {
  return (
    <div className={className ?? "hs-layer"} data-mode={snap.mode} data-motion={motion} data-phase={phase} style={style} inert={hidden || undefined} aria-hidden={hidden || undefined} onTransitionEnd={onEnd}>
      <div className="hs-visual" aria-hidden="true">
        <div className="hs-image-motion">
          <HeroPhoto src={snap.src} position={snap.position} gradient={snap.gradient} />
        </div>
      </div>
      <div className="hs-scrim hs-scrim-top" />
      <div className="hs-scrim hs-scrim-bottom" />
      {snap.mode === "cover" ? (
        <div className="hs-cover-stack" data-rise={rise ? "1" : undefined}>
          <h1 className="hs-cover-title">{snap.title}</h1>
          <CoverSubtitle text={snap.sub} entering={phase === "in" || !!rise} />
        </div>
      ) : snap.entity && (
        <>
          <div className="hs-sheet">
            <div className="hs-sheet-bleed" />
            <svg className="hs-sheet-shape" viewBox="0 0 390 438" preserveAspectRatio="none" aria-hidden="true">
              <path className="hs-sheet-fill" d="M0 6C150 4 210 36 390 38V438H0Z" />
            </svg>
          </div>
          <div className="hs-sheet-body">
            <div className="hs-copy" data-rise={rise ? "1" : undefined}>
              <h1 className="hs-entity-title">{snap.entity.title}</h1>
              <p className="hs-meta"><span className="hs-meta-dot" aria-hidden />{snap.entity.meta}</p>
              <p className="hs-desc">{snap.entity.description}</p>
            </div>
            <Cta entity={snap.entity} />
          </div>
        </>
      )}
    </div>
  );
}

function DetailsReveal({ title, entity, progress, dragging, onOpen }: {
  title: string;
  entity: ScreensaverEntity;
  progress: number;
  dragging: boolean;
  onOpen: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const open = Math.min(1, Math.max(0, progress));
  return (
    <button
      type="button"
      className={dragging ? "hs-reveal is-drag" : open > 0 ? "hs-reveal" : "hs-reveal is-rest"}
      style={{ "--hs-open": open } as React.CSSProperties}
      aria-label={`Show ${title} details`}
      onClick={onOpen}
    >
      <span className="hs-reveal-glass" aria-hidden />
      <span className="hs-reveal-photo" aria-hidden style={{ background: entity.gradient }}>
        {entity.image && !failed && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={entity.image} alt="" draggable={false} style={{ objectPosition: entity.imagePosition ?? "50% 40%" }} onError={() => setFailed(true)} />
        )}
      </span>
      <ChevronUp className="hs-reveal-arrow" size={18} strokeWidth={2.2} aria-hidden />
      <span className="hs-thumb-label hs-reveal-label" aria-hidden>{thumbLabelOf(entity)}</span>
    </button>
  );
}

function CoverSubtitle({ text, entering }: { text: string; entering: boolean }) {
  // Keep delays stable when the same incoming page becomes the settled page.
  const [delay] = useState(entering ? 380 : 0);
  const words = text.split(" · ").flatMap((item, itemIndex) => item.split(" ").map((word, wordIndex) => ({
    word, prefix: itemIndex > 0 && wordIndex === 0 ? " · " : wordIndex > 0 ? " " : "",
  })));
  return (
    <p className="hs-cover-sub">
      <span className="hs-sr">{text}</span>
      {words.map(({ word, prefix }, index) => (
        <span key={`${index}:${word}`} className="hs-cover-word" aria-hidden="true" style={{ animationDelay: `${delay + index * 250}ms` }}>
          {prefix && <span className="hs-cover-separator">{prefix}</span>}{word}
        </span>
      ))}
    </p>
  );
}

function Dots({ slides, index, onSelect }: { slides: Slide[]; index: number; onSelect: (index: number) => void }) {
  return (
    <div className="hs-dots" role="tablist" aria-label="Modules">
      {slides.map((item, itemIndex) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={itemIndex === index}
          aria-label={item.title}
          className={itemIndex === index ? "hs-dot is-on" : "hs-dot"}
          onClick={() => onSelect(itemIndex)}
        />
      ))}
    </div>
  );
}

function Cta({ entity }: { entity: ScreensaverEntity }) {
  const Icon = ICONS[entity.icon];
  return (
    <Link className="hs-cta" href={entity.href}>
      <Icon size={22} strokeWidth={2} aria-hidden />
      {entity.cta}
    </Link>
  );
}

function Thumbs({ entities, active, moduleId, onSelect, hideCurrent = false }: { entities: ScreensaverEntity[]; active: number; moduleId: string; onSelect: (index: number) => void; hideCurrent?: boolean }) {
  const [ghost, setGhost] = useState<{ id: string; d: number; entity: ScreensaverEntity } | null>(null);
  const previous = useRef<{ moduleId: string; items: { id: string; d: number; entity: ScreensaverEntity }[] }>({ moduleId: "", items: [] });
  const visible = entities
    .map((item, index) => ({ id: item.id, d: circularOffset(index, active, entities.length), entity: item, index }))
    .filter((item) => Math.abs(item.d) <= 1);
  const visibleKey = `${moduleId}:${visible.map((item) => `${item.id}@${item.d}`).join("|")}`;

  useEffect(() => {
    const current = visible;
    const prior = previous.current;
    previous.current = { moduleId, items: current.map(({ id, d, entity }) => ({ id, d, entity })) };
    if (prior.moduleId !== moduleId) return;
    const ids = new Set(current.map((item) => item.id));
    const left = prior.items.find((item) => !ids.has(item.id));
    if (!left || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setGhost(left);
    const timeout = window.setTimeout(() => setGhost(null), 760);
    return () => window.clearTimeout(timeout);
    // visibleKey changes only when the thumb window changes; `visible` is derived from it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleKey]);

  return (
    <>
      {ghost && <ThumbView key={`ghost-${ghost.id}`} entity={ghost.entity} d={ghost.d} ghost />}
      {visible.map((item) => (
        item.d === 0 && hideCurrent ? null : (
          <ThumbView key={item.id} entity={item.entity} d={item.d} current={item.d === 0} onSelect={() => onSelect(item.index)} />
        )
      ))}
    </>
  );
}

function ThumbView({ entity, d, current = false, ghost = false, onSelect }: { entity: ScreensaverEntity; d: number; current?: boolean; ghost?: boolean; onSelect?: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      className={ghost ? "hs-thumb is-ghost" : "hs-thumb"}
      data-d={d}
      aria-current={current ? "true" : undefined}
      aria-hidden={ghost || undefined}
      tabIndex={ghost ? -1 : undefined}
      aria-label={ghost ? undefined : entity.title}
      onClick={onSelect}
    >
      <span className="hs-thumb-ring" style={{ background: entity.gradient }}>
        {entity.image && !failed && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={entity.image} alt="" draggable={false} className="hs-thumb-img" style={{ objectPosition: entity.imagePosition ?? "50% 40%" }} onError={() => setFailed(true)} />
        )}
      </span>
      <span className="hs-thumb-label">{thumbLabelOf(entity)}</span>
    </button>
  );
}

function HeroPhoto({ src, position, gradient }: { src?: string; position?: string; gradient: string }) {
  const [stack, setStack] = useState<string[]>([]);
  useEffect(() => {
    if (!src) return;
    let live = true;
    const image = new Image();
    image.decoding = "async";
    image.src = src;
    image.onload = () => {
      if (!live) return;
      setStack((prev) => (prev[prev.length - 1] === src ? prev : [...prev.slice(-1), src]));
    };
    image.onerror = () => { if (live) setStack([]); };
    return () => { live = false; };
  }, [src]);
  const shown = src ? stack : [];
  return (
    <div className="hs-visual-bg" style={{ background: gradient }}>
      {shown.map((url) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={url} src={url} alt="" draggable={false} className="hs-visual-img" style={{ objectPosition: position ?? "50% 50%" }} />
      ))}
    </div>
  );
}
