"use client";

import { ADMIN_ROLE_LABELS } from "@peebee/shared";
import {
  Bell,
  ChevronRight,
  Headset,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Moon,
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

  // Sync rail zone when navigating to a route in another zone.
  useEffect(() => {
    setActiveZone(routeZone);
  }, [routeZone]);

  // Persist desktop drawer collapsed preference.
  useEffect(() => {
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
      className="desktop-rail hidden w-[70px] shrink-0 select-none flex-col items-center justify-between py-2.5 lg:flex"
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
    <aside
      aria-label={`${zoneMeta.label} navigation`}
      className="desktop-sidebar-col hidden w-[264px] shrink-0 flex-col overflow-hidden lg:flex"
    >
      {/* Drawer Header */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-[var(--border-faint)] px-4">
        <div className="min-w-0">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-gold">
            {zoneMeta.eyebrow}
          </p>
          <h2 className="truncate text-base font-extrabold tracking-tight text-ink">
            {zoneMeta.label}
          </h2>
        </div>
        <span className="rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-2.5 py-0.5 text-[11px] font-bold text-ink-500">
          {isOverview
            ? `${groups[0]?.items.length ?? 0} views`
            : isSettings
              ? `${groups[0]?.items.length ?? 0} settings`
              : `${groups.length} ${isModules ? "modules" : "areas"}`}
        </span>
      </div>

      {/* Pill Quick Filter Trigger */}
      <div className="px-3.5 pb-1.5 pt-3.5">
        <button
          type="button"
          onClick={onSearch}
          className="flex h-10 w-full items-center gap-2 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3.5 text-xs font-medium text-ink-500 transition hover:border-gold/55"
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden />
          <span className="flex-1 truncate text-left">Jump to any page…</span>
          <kbd className="admin-kbd !rounded-full !py-0.5 !text-[10px]">⌘K</kbd>
        </button>
      </div>

      {/* Scrollable Accordion Navigation */}
      <nav className="desktop-scroll min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-2">
        {isOverview || isSettings ? (
          <>
            <ul className="space-y-1">
              {(groups[0]?.items ?? []).map((item) => {
                const Icon = item.icon;
                const on = isActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={on ? "page" : undefined}
                      className={`admin-nav-link !h-11 !rounded-2xl ${on ? "is-active" : ""}`}
                    >
                      <span className="pb-icon-chip h-7 w-7 shrink-0">
                        <Icon className="h-3.5 w-3.5" strokeWidth={on ? 2.2 : 1.9} aria-hidden />
                      </span>
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>

            {isOverview && (
              /* Quick Zone Shortcuts inside Overview */
              <div className="mt-4 space-y-1.5 rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-ink-500">
                  Switch Workspace
                </p>
                <button
                  type="button"
                  onClick={() => state.setActiveZone("functional")}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-bold text-ink transition hover:bg-[var(--admin-hover)]"
                >
                  <span className="flex items-center gap-2">
                    <Layers className="h-3.5 w-3.5 text-gold" aria-hidden />
                    Functional Core
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-ink-500" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => state.setActiveZone("modules")}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-bold text-ink transition hover:bg-[var(--admin-hover)]"
                >
                  <span className="flex items-center gap-2">
                    <LayoutGrid className="h-3.5 w-3.5 text-gold" aria-hidden />
                    Product Modules
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-ink-500" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => state.setActiveZone("settings")}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-bold text-ink transition hover:bg-[var(--admin-hover)]"
                >
                  <span className="flex items-center gap-2">
                    <Settings className="h-3.5 w-3.5 text-gold" aria-hidden />
                    Settings
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-ink-500" aria-hidden />
                </button>
              </div>
            )}
          </>
        ) : (
          groups.map((g) => {
            const GroupIcon = g.icon;
            const isOpen = openGroupId === g.id;
            const hasActiveChild = g.items.some((i) => isActive(pathname, i.href));
            const groupSupportAlert = g.id === "operations" && support.waiting > 0;

            return (
              <div
                key={g.id}
                className={`rounded-[20px] border transition-colors ${
                  hasActiveChild
                    ? "border-gold/45 bg-[rgb(var(--surface-card))] shadow-sm"
                    : isOpen
                      ? "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
                      : "border-transparent"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenGroupId(isOpen ? null : g.id)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-2 rounded-[20px] px-2.5 py-2.5 text-left transition hover:bg-[var(--admin-hover)]"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="pb-icon-chip h-7 w-7 shrink-0 !rounded-[10px]">
                      <GroupIcon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                    </span>
                    <span
                      className={`truncate text-[12.5px] font-bold ${
                        hasActiveChild ? "text-ink" : "text-ink/85"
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
                    {isModules && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Module" aria-hidden />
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
                  <ul className="space-y-0.5 px-1.5 pb-2 pt-0.5">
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
                              className="h-4 w-4 shrink-0"
                              strokeWidth={on ? 2.2 : 1.8}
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
      <div className="shrink-0 border-t border-[var(--border-faint)] p-3.5">
        <div className="flex items-center justify-between gap-2 rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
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
                    ? "Live Mode"
                    : "Sandbox Mode"}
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
            className="shrink-0 rounded-full bg-gold/15 px-2.5 py-1 text-[11px] font-extrabold text-gold transition hover:opacity-85"
          >
            Manage
          </Link>
        </div>
      </div>
    </aside>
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
  const resolvedTheme = useResolvedTheme();
  const { setMode } = useThemeMode();

  return (
    <header className="hidden h-16 shrink-0 items-center justify-between gap-4 border-b border-[var(--border-faint)] px-6 lg:flex">
      {/* Left: Retract/Expand sidebar button + Breadcrumbs */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={state.toggleDrawer}
          aria-label={state.drawerOpen ? "Retract navigation sidebar" : "Expand navigation sidebar"}
          title={state.drawerOpen ? "Retract navigation sidebar" : "Expand navigation sidebar"}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500 transition hover:border-gold/50 hover:text-ink"
        >
          {state.drawerOpen ? (
            <PanelLeftClose className="h-4 w-4" aria-hidden />
          ) : (
            <PanelLeftOpen className="h-4 w-4 text-gold" aria-hidden />
          )}
        </button>
        <Breadcrumbs inline />
      </div>

      {/* Right: Live status pill, Support queue, Activity, Theme toggle, Quick Search */}
      <div className="flex shrink-0 items-center gap-2">
        <Link
          href="/settings/platform"
          className="flex items-center gap-1.5 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-ink transition hover:border-gold/50"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              state.platformMode === "sandbox" ? "bg-amber-500" : "bg-emerald-500"
            }`}
            aria-hidden
          />
          <span>{state.platformMode === "sandbox" ? "Sandbox" : "Live"}</span>
        </Link>

        {support.enabled && (
          <Link
            href="/support-chat"
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
              support.waiting > 0
                ? "border-red-500/30 bg-red-500/10 text-red-600 hover:bg-red-500/15 dark:text-red-400"
                : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500 hover:text-ink"
            }`}
          >
            <Headset className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            <span>{support.waiting > 0 ? `${support.waiting} waiting` : "Support"}</span>
          </Link>
        )}

        <Link
          href="/activity"
          aria-label="Activity log"
          title="Activity log"
          className="relative flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500 transition hover:border-gold/50 hover:text-ink"
        >
          <Bell className="h-4 w-4" strokeWidth={1.9} aria-hidden />
        </Link>

        <button
          type="button"
          onClick={() => setMode(resolvedTheme === "dark" ? "light" : "dark")}
          aria-label={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          title={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          className="flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink transition hover:border-gold/50"
        >
          {resolvedTheme === "dark" ? (
            <>
              <Sun className="h-3.5 w-3.5 text-gold" strokeWidth={2} aria-hidden />
              <span>Dark</span>
            </>
          ) : (
            <>
              <Moon className="h-3.5 w-3.5 text-ink-500" strokeWidth={2} aria-hidden />
              <span>Light</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onSearch}
          className="admin-btn-gold flex h-9 items-center gap-1.5 !rounded-full px-3.5 text-xs font-extrabold"
        >
          <Search className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden />
          <span>⌘K</span>
        </button>
      </div>
    </header>
  );
}
