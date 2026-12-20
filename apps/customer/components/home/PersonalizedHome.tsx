"use client";
import "./home-deck.css";
import {RepeatRide} from "./RepeatRide";
import {HomeSearch} from "./HomeSearch";
import { availableHomeShortcuts, isModuleOn, isPracticeMode, resolveHomeMenu, type DeliverySettings, type HomeHistoryEntry, type HomeTemplatesSettings, type LearnEnrollment } from "@peebee/shared";
import { BookOpen, BriefcaseBusiness, Building2, ChevronRight, CloudOff, MoreHorizontal, Route, ShoppingBag, UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useSpecialCarServices } from "../../lib/special-car";
import { useTaxipress } from "../../lib/taxipress";
import { useHireAvailability } from "../../lib/home-menu";
import { homeSuggestions, parseHomePreferences, type HomePreferences, type HomeSuggestion } from "../../lib/personalized-home";
import { HomePreferences as HomePreferencesSheet } from "./HomePreferences";
import { HomeClock } from "./HomeClock";
import { homeFont } from "./home-font";
import { ExplorePeebeeCard, HomeLaunch } from "./HomeScreensaver";

const SERVICES = [
  { id: "ride", label: "Ride", href: "/ride", module: "ride", Icon: Route },
  { id: "buy", label: "Buy", href: "/shopping", module: "buy", Icon: ShoppingBag },
  { id: "eat", label: "Eat", href: "/food", module: "buy.food", Icon: UtensilsCrossed },
  { id: "learn", label: "Learn", href: "/learn", module: "learn", Icon: BookOpen },
  { id: "work", label: "Work", href: "/services", module: "hive", Icon: BriefcaseBusiness },
] as const;

function HomeWatermark() {
  return (
    <svg className="ph-deck-mark" viewBox="0 0 1260 1260" aria-hidden="true" fill="none">
      <path stroke="currentColor" strokeWidth="88" strokeLinecap="round" strokeLinejoin="round" d="M458,92 C900,60 1160,350 1160,655 C1160,955 900,1168 600,1168 C300,1168 105,950 105,700 C105,430 320,218 580,218 C760,218 910,320 975,470" />
      <path stroke="currentColor" strokeWidth="80" strokeLinecap="round" strokeLinejoin="round" d="M570,352 C690,345 790,410 842,492" />
      <path fill="currentColor" d="M305,680 C305,540 410,435 550,435 C690,435 790,540 790,670 C790,780 720,850 600,885 C500,915 435,990 435,1060 C435,1100 465,1118 500,1124 L420,1160 L342,1050 C320,980 305,850 305,680 Z" />
      <circle cx="549" cy="671" r="131" fill="currentColor" opacity="0.45" />
    </svg>
  );
}

function SuggestionCard({ suggestion, index, count, onSwitch, onOptions }: {
  suggestion: HomeSuggestion;
  index: number;
  count: number;
  onSwitch: (step: number) => void;
  onOptions: () => void;
}) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const service = SERVICES.find(s => s.id === suggestion.interest)!;
  const Icon = service.Icon;
  return (
    <section className="ph-deck" aria-label="Suggested next move" data-stacked={count > 1}
      onTouchStart={e => {
        const touch = e.touches[0];
        start.current = e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchCancel={() => { start.current = null; }}
      onTouchEnd={e => {
        const from = start.current;
        start.current = null;
        if (!from || count < 2) return;
        const touch = e.changedTouches[0];
        const dx = touch.clientX - from.x;
        if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(touch.clientY - from.y) * 1.5)
          onSwitch(dx < 0 ? 1 : -1);
      }}
      onKeyDown={e => {
        if (count > 1 && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          onSwitch(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}>
      <article className="ph-deck-face" aria-label={`Suggestion ${index + 1} of ${count}`} data-band={index % 2 === 1}>
        <HomeWatermark />
        <div className="ph-deck-head">
          <Icon size={21} aria-hidden />
          <strong>{service.label}</strong>
          <span>{index + 1} / {count}</span>
          <button type="button" aria-label="Suggestion preferences" onClick={onOptions}><MoreHorizontal size={22} aria-hidden /></button>
        </div>
        <div className="ph-deck-copy" aria-live="polite" aria-atomic="true">
          <h2 key={suggestion.id}>{suggestion.title}</h2>
          <p key={suggestion.detail}>{suggestion.detail}</p>
          <small key={suggestion.reason}>{suggestion.reason}</small>
        </div>
        <Link className="ph-deck-action" href={suggestion.href}>
          {suggestion.action}<ChevronRight size={20} aria-hidden />
        </Link>
      </article>
      {count > 1 && <button type="button" className="ph-deck-switch" aria-label="Swipe to switch or tap for the next suggestion" onClick={() => onSwitch(1)}>Swipe to switch</button>}
    </section>
  );
}

export function PersonalizedHome({ settings, config, urgent, children }: { settings: DeliverySettings; config: HomeTemplatesSettings; urgent: ReactNode; children: ReactNode }) {
  const { user } = useAuth();
  const rules = config.personalization;
  const special = useSpecialCarServices(), taxi = useTaxipress(), hire = useHireAvailability();
  const menu = resolveHomeMenu(settings.homeMenu);
  const world = isPracticeMode() ? "practice" : "live";
  const on = useCallback((key: string) => isModuleOn(key, world, settings.modules?.available), [world, settings.modules?.available]);
  const available = availableHomeShortcuts(config, { on, special, taxipress: taxi.enabled, hire, hive: menu.hive.shortcuts });
  const key = `peebee:home-preferences:${world}:${user?.id ?? "guest"}`;
  const subscribePreferences = useCallback((notify: () => void) => {
    window.addEventListener("storage", notify); window.addEventListener("peebee:home-preferences", notify);
    return () => { window.removeEventListener("storage", notify); window.removeEventListener("peebee:home-preferences", notify); };
  }, []);
  const readPreferences = useCallback(() => { try { return localStorage.getItem(key) || "{}"; } catch { return "{}"; } }, [key]);
  const rawPreferences = useSyncExternalStore(subscribePreferences, readPreferences, () => "");
  const [volatilePreferences, setVolatilePreferences] = useState<HomePreferences | null>(null);
  const preferences = useMemo(() => volatilePreferences ?? parseHomePreferences(rawPreferences), [rawPreferences, volatilePreferences]);
  const preferencesReady = rawPreferences !== "";
  const [history, setHistory] = useState<HomeHistoryEntry[]>([]);
  const [enrollments, setEnrollments] = useState<LearnEnrollment[]>([]);
  const [now, setNow] = useState<Date | null>(null);
  const [sheet, setSheet] = useState(false);
  const [contextError, setContextError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [closedRestaurants, setClosedRestaurants] = useState<string[]>([]);
  const [checkedRestaurants, setCheckedRestaurants] = useState<string[]>([]);
  useEffect(() => {
    const update = () => { if (document.visibilityState === "visible") setNow(new Date()); };
    update(); const timer = setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, []);
  useEffect(() => {
    let active = true;
    if (!preferencesReady) return;
    if (!user || !rules.historyEnabled || !preferences.enabled) return;
    Promise.allSettled([api.getHomeContext(), on("learn") && rules.learningSuggestions ? api.learnEnrollments() : Promise.resolve({ enrollments: [] })]).then(([orders, courses]) => {
      if (!active) return;
      setHistory(orders.status === "fulfilled" ? orders.value.history : []);
      setEnrollments(courses.status === "fulfilled" ? courses.value.enrollments : []);
      setContextError(orders.status === "rejected"); setLoading(false);
    });
    return () => { active = false; };
  }, [key, user, preferencesReady, rules.historyEnabled, rules.learningSuggestions, preferences.enabled, on, reload]);
  const suggestions = useMemo(() => now ? homeSuggestions({ now, rules, available, history, enrollments, preferences }) : [], [now, rules, available, history, enrollments, preferences]);
  // Do not advertise a closed/suspended historical restaurant. Until checked, use a general food suggestion.
  const restaurantId = suggestions.find(s => s.id.startsWith("restaurant:"))?.id.slice("restaurant:".length);
  useEffect(() => {
    if (!restaurantId || checkedRestaurants.includes(restaurantId)) return;
    let active = true;
    api.getRestaurant(restaurantId).then(({ restaurant }) => {
      if (active && (restaurant.status !== "active" || !restaurant.is_open)) setClosedRestaurants(v => [...v, restaurantId]);
    }).catch(() => { if (active) setClosedRestaurants(v => [...v, restaurantId]); }).finally(() => { if (active) setCheckedRestaurants(v => [...v, restaurantId]); });
    return () => { active = false; };
  }, [restaurantId, checkedRestaurants]);
  const deck = suggestions.filter(s => !s.id.startsWith("restaurant:") || (checkedRestaurants.includes(s.id.slice(11)) && !closedRestaurants.includes(s.id.slice(11))));
  const [selectedId, setSelectedId] = useState<string>();
  const index = Math.max(0, deck.findIndex(item => item.id === selectedId));
  const suggestion = deck[index];
  function save(next: HomePreferences) {
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { setVolatilePreferences(next); }
    window.dispatchEvent(new Event("peebee:home-preferences"));
  }
  const services = SERVICES.filter(s => on(s.module));
  return <HomeLaunch startClosed><div className={`ph-home ${homeFont.className}`}>
    <HomeClock rules={rules} name={user?.name?.trim().split(/\s+/)[0]} />
    {urgent}
    <HomeSearch available={available}/>
    {!now ? <div className="ph-skeleton ph-hero-skeleton" aria-label="Loading suggestions" /> : suggestion ? <SuggestionCard suggestion={suggestion} index={index} count={deck.length} onSwitch={step => setSelectedId(deck[(index + step + deck.length) % deck.length].id)} onOptions={() => setSheet(true)} /> : <section className="ph-empty"><BookOpen size={36} aria-hidden /><h2>Make today your own</h2><button type="button" className="ph-secondary" onClick={() => setSheet(true)}>Your preferences</button></section>}
    {now && user && preferencesReady && rules.rideSuggestions && available.some(s=>s.id==="boda"||s.id==="car") &&
      <RepeatRide key={key} scope={key+":ride"} now={now} history={history} rules={rules} personalize={preferences.enabled} />}
    {contextError && rules.historyEnabled && preferences.enabled && <div className="ph-context-error"><CloudOff size={20} aria-hidden /><span>Personal suggestions couldn’t load.</span><button type="button" onClick={() => { setLoading(true); setReload(v => v + 1); }}>Try again</button></div>}
    <section className="ph-services"><div className="ph-section-heading"><h2>Explore Peebee</h2><button type="button" aria-label="Personalize Home" onClick={() => setSheet(true)}><MoreHorizontal size={24} aria-hidden /></button></div>
      <div className="ph-service-grid">{services.map(({ id, label, href, Icon }) => <Link key={id} href={href}><span className="ph-icon-chip"><Icon size={28} strokeWidth={2} aria-hidden /></span><span>{id === "buy" ? menu.clusters.shopping.label : id === "eat" ? menu.clusters.food.label : id === "work" ? menu.clusters.hive.label : menu.clusters[id].label || label}</span></Link>)}
        {menu.navigation.spacesEnabled && <Link href="/spaces"><span className="ph-icon-chip"><Building2 size={28} strokeWidth={2} aria-hidden /></span><span>{menu.navigation.spacesLabel}</span></Link>}
      </div>
    </section>
    {loading && rules.historyEnabled && preferences.enabled && <span className="sr-only" role="status">Loading your recent activity</span>}
    {children}
    <ExplorePeebeeCard timing={config} />
    {on("channels") && <section><h2 className="ph-section-title">Discover something new</h2><Link className="ph-stream-row" href="/spotlight"><BookOpen size={24} aria-hidden /><span>Watch Stream</span><ChevronRight size={24} aria-hidden /></Link></section>}
    <HomePreferencesSheet open={sheet} onClose={() => setSheet(false)} preferences={preferences} suggestion={suggestion} onSave={save} />
  </div></HomeLaunch>;
}

