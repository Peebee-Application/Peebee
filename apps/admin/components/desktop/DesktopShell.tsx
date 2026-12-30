"use client";

import { ADMIN_ROLE_LABELS } from "@peebee/shared";
import {
  Bell,
  ChevronRight,
  FlaskConical,
  Headset,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Moon,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ZONE_META,
  isActive,
  locate,
  visibleGroupsByZone,
  type NavZone,
} from "../../lib/admin-nav";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useResolvedTheme, useThemeMode } from "../../lib/theme";
import { useSupportAlerts } from "../SupportAlerts";
import { Breadcrumbs } from "../shell/Breadcrumbs";

const RAIL_ZONES: { id: NavZone; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "Home", icon: LayoutDashboard },
  { id: "functional", label: "Core", icon: Layers },
  { id: "modules", label: "Modules", icon: LayoutGrid },
  { id: "settings", label: "Settings", icon: Settings },
];

export type DesktopShellState = {
  activeZone: NavZone;
  setActiveZone: (z: NavZone) => void;
  drawerOpen: boolean;
  toggleDrawer: () => void;
  platformMode: string | null;
  activeServicesCount: number | null;
  simulatedPayments: boolean;
};

/** Shared state for the independent desktop shell (active rail zone, drawer collapse, live platform status). */
export function useDesktopShellState(): DesktopShellState {
  const pathname = usePathname();
  const located = locate(pathname);
  const routeZone: NavZone = located?.group.zone ?? "overview";

  const [activeZone, setActiveZone] = useState<NavZone>(routeZone);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [platformMode, setPlatformMode] = useState<string | null>(null);
  const [activeServicesCount, setActiveServicesCount] = useState<number | null>(null);
  const [simulatedPayments, setSimulatedPayments] = useState(false);

  // Sync rail zone when navigating to a route in another zone; auto-close overlay drawer on tablet.
  useEffect(() => {
    setActiveZone(routeZone);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setDrawerOpen(false);
    }
  }, [routeZone, pathname]);

  // Persist desktop drawer collapsed preference; tablet defaults to closed overlay.
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setDrawerOpen(false);
      return;
    }
    try {
      const saved = localStorage.getItem("peebee-admin-desktop-drawer");
      if (saved === "closed") setDrawerOpen(false);
    } catch {}
  }, []);

  function toggleDrawer() {
    setDrawerOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("peebee-admin-desktop-drawer", next ? "open" : "closed");
      } catch {}
      return next;
    });
  }

  useEffect(() => {
    api
      .getSettings()
      .then(({ settings }) => {
        setPlatformMode(settings.platformEnvironment ?? "live");
        setActiveServicesCount(Object.values(settings.services ?? {}).filter(Boolean).length);
        setSimulatedPayments(
          Boolean(settings.paymentsDemoMode) || settings.platformEnvironment === "sandbox"
        );
      })
      .catch(() => {});
  }, []);

  return {
    activeZone,
    setActiveZone,
    drawerOpen,
    toggleDrawer,
    platformMode,
    activeServicesCount,
    simulatedPayments,
  };
}

/**
 * Far-left primary icon rail — ALWAYS rich black with the Peebee logo,
 * workspace domain switcher (Home / Core / Modules), theme toggle, and profile.
 */
export function DesktopRail({
  state,
  onSearch,
}: {
  state: DesktopShellState;
  onSearch: () => void;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const role = user?.adminRole ?? null;
  const support = useSupportAlerts();
  const resolvedTheme = useResolvedTheme();
  const { setMode } = useThemeMode();

  function handleZoneClick(zone: NavZone) {
    state.setActiveZone(zone);
    if (!state.drawerOpen) state.toggleDrawer();
    // If clicking Home when not on an overview page, jump straight to Command Center.
    if (zone === "overview") {
      router.push("/");
    }
  }

  function toggleLightDark() {
    setMode(resolvedTheme === "dark" ? "light" : "dark");
  }

  const initials = (user?.name ?? "Admin")
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "A";

  return (
    <aside
      aria-label="Primary workspace rail"
      className="desktop-rail hidden w-[70px] shrink-0 select-none flex-col items-center justify-between py-2.5 md:flex"
    >
      {/* Top: Always-dark Peebee Logo + Primary Domain Switchers */}
      <div className="flex flex-col items-center gap-2">
        <Link
          href="/"
          title="Peebee Admin"
          aria-label="Peebee Admin Home"
          className="group mb-1 flex flex-col items-center gap-1 rounded-2xl p-1.5 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/peebee-logo-dark.svg?v=logo-6"
            alt="Peebee"
            width={40}
            height={40}
            className="h-9 w-9 object-contain"
          />
          <span className="text-[9px] font-black uppercase tracking-[0.18em] text-gold">
            Admin
          </span>
        </Link>

        <div className="h-px w-8 bg-white/10" aria-hidden />

        <nav aria-label="Workspace zones" className="mt-1 flex flex-col items-center gap-1.5">
          {RAIL_ZONES.map((z) => {
            const Icon = z.icon;
            const active = state.activeZone === z.id;
            const showSupportDot = z.id === "functional" && support.waiting > 0;
            return (
              <button
                key={z.id}
                type="button"
                onClick={() => handleZoneClick(z.id)}
                aria-current={active ? "true" : undefined}
                title={`${ZONE_META[z.id].label} — ${ZONE_META[z.id].description}`}
                className={`desktop-rail-btn ${active ? "is-active" : ""}`}
              >
                <Icon className="h-[19px] w-[19px]" strokeWidth={active ? 2.2 : 1.8} aria-hidden />
                <span className="text-[10px] font-bold leading-none">{z.label}</span>
                {showSupportDot && (
                  <span
                    className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-black leading-none text-white"
                    aria-label={`${support.waiting} support waiting`}
                  >
                    {support.waiting > 9 ? "9+" : support.waiting}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="my-1 h-px w-8 bg-white/10" aria-hidden />

        <button
          type="button"
          onClick={onSearch}
          title="Quick jump (⌘K)"
          aria-label="Search admin"
          className="desktop-rail-btn"
        >
          <Search className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden />
          <span className="text-[10px] font-bold leading-none">⌘K</span>
        </button>
      </div>

      {/* Bottom: Theme Toggle, Drawer Collapse, Profile */}
      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={toggleLightDark}
          title={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          aria-label={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          className="desktop-rail-util"
        >
          {resolvedTheme === "dark" ? (
            <Sun className="h-[18px] w-[18px] text-gold" strokeWidth={2} aria-hidden />
          ) : (
            <Moon className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
          )}
        </button>

        <button
          type="button"
          onClick={state.toggleDrawer}
          title={state.drawerOpen ? "Collapse navigation drawer" : "Expand navigation drawer"}
          aria-label={state.drawerOpen ? "Collapse navigation drawer" : "Expand navigation drawer"}
          className="desktop-rail-util"
        >
          {state.drawerOpen ? (
            <PanelLeftClose className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden />
          ) : (
            <PanelLeftOpen className="h-[18px] w-[18px] text-gold" strokeWidth={1.9} aria-hidden />
          )}
        </button>

        <Link
          href="/account"
          title={`${user?.name ?? "Admin"} · ${role ? (ADMIN_ROLE_LABELS[role] ?? "Admin") : "Admin"}`}
          aria-label="My account"
          className="mt-1 flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/10 text-xs font-black text-gold transition hover:border-gold/60 hover:bg-white/15"
        >
          {initials}
        </Link>
      </div>
    </aside>
  );
}

/**
 * Rounded floating secondary drawer encased inside the black desktop frame.
 * Displays ONLY the active zone's groups (Overview, Functional, or Modules) with
 * compact single-open accordion sections so the sidebar never turns into a wall.
 */
export function DesktopContextDrawer({
  state,
  onSearch,
}: {
  state: DesktopShellState;
  onSearch: () => void;
}) {
  const pathname = usePathname();
  const { user } = useAuth();
  const role = user?.adminRole ?? null;
  const support = useSupportAlerts();

  const groups = visibleGroupsByZone(role, state.activeZone);
  const located = locate(pathname);
  const zoneMeta = ZONE_META[state.activeZone];

  const [openGroupId, setOpenGroupId] = useState<string | null>(
    located?.group.zone === state.activeZone ? located.group.id : (groups[0]?.id ?? null)
  );

  // Keep the active route's group expanded whenever pathname or zone changes.
  useEffect(() => {
    if (located && located.group.zone === state.activeZone) {
      setOpenGroupId(located.group.id);
    } else if (groups.length > 0) {
      setOpenGroupId((prev) => (prev && groups.some((g) => g.id === prev) ? prev : groups[0]!.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, state.activeZone]);

  if (!state.drawerOpen) return null;

  const isOverview = state.activeZone === "overview";
  const isSettings = state.activeZone === "settings";
  const isModules = state.activeZone === "modules";

  return (
    <>
      <div
        className="fixed inset-0 z-20 hidden bg-black/25 backdrop-blur-[1px] md:block lg:hidden"
        onClick={state.toggleDrawer}
        aria-hidden
      />
      <aside
        aria-label={`${zoneMeta.label} navigation`}
        className="desktop-sidebar-col hidden w-[264px] shrink-0 flex-col overflow-hidden md:absolute md:inset-y-0 md:left-0 md:z-30 md:flex md:shadow-2xl lg:static lg:z-auto lg:shadow-none"
      >
      {/* Drawer Header */}
      <div className="flex h-16 shrink-0 items-center justify-between px-4">
        <div className="min-w-0">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#b58f1d] dark:text-gold-400">
            {zoneMeta.eyebrow}
          </p>
          <h2 className="truncate text-[17px] font-extrabold tracking-tight text-ink">
            {zoneMeta.label}
          </h2>
        </div>
        <span className="rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-2.5 py-0.5 text-[11px] font-semibold text-ink-500">
          {isOverview
            ? `${groups[0]?.items.length ?? 0} views`
            : isSettings
              ? `${groups[0]?.items.length ?? 0} pages`
              : `${groups.length} ${isModules ? "modules" : "areas"}`}
        </span>
      </div>

      {/* Pill Quick Filter Trigger */}
      <div className="px-3.5 pb-2 pt-0.5">
        <button
          type="button"
          onClick={onSearch}
          className="flex h-10 w-full items-center gap-2 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3.5 text-xs font-medium text-ink-500 shadow-[0_1px_2px_rgba(10,10,10,0.03)] transition hover:border-gold/55"
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-[#b58f1d] dark:text-gold-400" aria-hidden />
          <span className="flex-1 truncate text-left">Jump to any page</span>
          <kbd className="admin-kbd !rounded-md !py-0.5 !text-[10px]">⌘K</kbd>
        </button>
      </div>

      {/* Scrollable Navigation */}
      <nav className="desktop-scroll min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-2">
        {isOverview || isSettings ? (
          <ul className="space-y-0.5">
            {(groups[0]?.items ?? []).map((item) => {
              const Icon = item.icon;
              const on = isActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={on ? "page" : undefined}
                    className={`admin-nav-link !h-10 !rounded-xl ${on ? "is-active" : ""}`}
                  >
                    <Icon
                      className="h-4 w-4 shrink-0 opacity-75"
                      strokeWidth={on ? 2.1 : 1.8}
                      aria-hidden
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          groups.map((g) => {
            const GroupIcon = g.icon;
            const isOpen = openGroupId === g.id;
            const hasActiveChild = g.items.some((i) => isActive(pathname, i.href));
            const groupSupportAlert = g.id === "operations" && support.waiting > 0;

            return (
              <div
                key={g.id}
                className={`rounded-2xl transition-colors ${
                  isOpen
                    ? "border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1 shadow-[0_2px_10px_rgba(10,10,10,0.04)]"
                    : "border border-transparent"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenGroupId(isOpen ? null : g.id)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--admin-hover)]"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="pb-icon-chip h-7 w-7 shrink-0 !rounded-lg">
                      <GroupIcon className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden />
                    </span>
                    <span
                      className={`truncate text-[13px] ${
                        hasActiveChild || isOpen ? "font-bold text-ink" : "font-semibold text-ink/85"
                      }`}
                    >
                      {g.label}
                    </span>
                  </span>

                  <span className="flex shrink-0 items-center gap-1.5">
                    {groupSupportAlert && !isOpen && (
                      <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-black leading-4 text-white">
                        {support.waiting}
                      </span>
                    )}
                    <ChevronRight
                      className={`h-3.5 w-3.5 text-ink-500 transition-transform duration-150 ${
                        isOpen ? "rotate-90" : ""
                      }`}
                      aria-hidden
                    />
                  </span>
                </button>

                {isOpen && (
                  <ul className="mt-0.5 space-y-0.5 px-1 pb-1">
                    {g.items.map((item) => {
                      const Icon = item.icon;
                      const on = isActive(pathname, item.href);
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            aria-current={on ? "page" : undefined}
                            className={`admin-nav-link !h-9 !text-[13px] ${on ? "is-active" : ""}`}
                          >
                            <Icon
                              className="h-4 w-4 shrink-0 opacity-75"
                              strokeWidth={on ? 2.1 : 1.75}
                              aria-hidden
                            />
                            <span className="truncate">{item.label}</span>
                            {item.href === "/support-chat" && support.waiting > 0 && (
                              <span
                                className="ml-auto rounded-full bg-red-500 px-1.5 text-[10px] font-black leading-4 text-white"
                                aria-label={`${support.waiting} waiting`}
                              >
                                {support.waiting}
                              </span>
                            )}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })
        )}
      </nav>

      {/* Pinned Drawer Footer: Live Environment + Active Services */}
      <div className="shrink-0 p-3">
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3.5 py-2.5 shadow-[0_1px_4px_rgba(10,10,10,0.03)]">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                state.platformMode === "sandbox" ? "bg-amber-500/15" : "bg-emerald-500/15"
              }`}
              aria-hidden
            >
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  state.platformMode === "sandbox" ? "bg-amber-500" : "bg-emerald-500"
                }`}
              />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-ink">
                {state.platformMode === null
                  ? "Checking…"
                  : state.platformMode === "live"
                    ? "Live mode"
                    : "Sandbox mode"}
              </p>
              <p className="truncate text-[11px] text-ink-500">
                {state.activeServicesCount !== null
                  ? `${state.activeServicesCount} services on`
                  : "Loading…"}
              </p>
            </div>
          </div>
          <Link
            href="/settings/services"
            className="shrink-0 rounded-lg bg-[#f6f0d8] px-2.5 py-1 text-[11px] font-bold text-[#9a7a16] transition hover:opacity-85 dark:bg-gold/15 dark:text-gold-400"
          >
            Manage
          </Link>
        </div>
      </div>
      </aside>
    </>
  );
}

/**
 * Desktop top chrome bar embedded cleanly at the top of the rounded main workspace panel.
 */
export function DesktopTopBar({
  state,
  onSearch,
}: {
  state: DesktopShellState;
  onSearch: () => void;
}) {
  const support = useSupportAlerts();

  return (
    <header className="hidden h-16 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-faint)] px-4 md:flex lg:gap-4 lg:px-6">
      {/* Left: Retract/Expand sidebar button + Breadcrumbs */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={state.toggleDrawer}
          aria-label={state.drawerOpen ? "Retract navigation sidebar" : "Expand navigation sidebar"}
          title={state.drawerOpen ? "Retract navigation sidebar" : "Expand navigation sidebar"}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-500 transition hover:bg-black/[0.04] hover:text-ink dark:hover:bg-white/[0.06]"
        >
          <PanelLeft className="h-4 w-4" strokeWidth={1.9} aria-hidden />
        </button>
        <Breadcrumbs inline />
      </div>

      {/* Right: Simulated payments pill (lg+), LIVE badge, Support (lg+), Bell with alert badge, gold Search */}
      <div className="flex shrink-0 items-center gap-2">
        {state.simulatedPayments && (
          <Link
            href="/settings/payments"
            className="hidden items-center gap-1.5 rounded-full bg-[#fdf3df] px-3 py-1.5 text-xs font-semibold text-[#9a6b16] transition hover:opacity-90 lg:flex dark:bg-amber-500/15 dark:text-amber-300"
          >
            <FlaskConical className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            <span>Simulated payments</span>
          </Link>
        )}

        <Link
          href="/settings/platform"
          className="flex items-center gap-1.5 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-ink shadow-[0_1px_2px_rgba(10,10,10,0.03)] transition hover:border-gold/50"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              state.platformMode === "sandbox" ? "bg-amber-500" : "bg-emerald-500"
            }`}
            aria-hidden
          />
          <span>{state.platformMode === "sandbox" ? "SANDBOX" : "LIVE"}</span>
        </Link>

        <Link
          href="/support-chat"
          className="hidden items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3.5 py-2 text-xs font-bold text-ink shadow-[0_1px_2px_rgba(10,10,10,0.03)] transition hover:border-gold/50 lg:flex"
        >
          <Headset className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
          <span>Support</span>
        </Link>

        <Link
          href="/activity"
          aria-label="Activity log"
          title="Activity log"
          className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink shadow-[0_1px_2px_rgba(10,10,10,0.03)] transition hover:border-gold/50"
        >
          <Bell className="h-4 w-4" strokeWidth={1.9} aria-hidden />
          {support.waiting > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-black leading-none text-white">
              {support.waiting > 9 ? "9+" : support.waiting}
            </span>
          )}
        </Link>

        <button
          type="button"
          onClick={onSearch}
          aria-label="Search"
          className="admin-btn-gold h-9 w-9 px-0 text-xs font-extrabold lg:w-auto lg:px-3.5"
        >
          <Search className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden />
          <span className="hidden lg:inline">Search</span>
          <kbd className="hidden rounded bg-black/15 px-1.5 py-0.5 font-mono text-[10px] font-bold lg:inline">⌘K</kbd>
        </button>
      </div>
    </header>
  );
}
