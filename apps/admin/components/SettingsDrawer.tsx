"use client";

import { ADMIN_ROLE_LABELS } from "@peebee/shared";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  LogOut,
  Moon,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ZONE_META, visibleGroups, type NavZone } from "../lib/admin-nav";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { useThemeMode } from "../lib/theme";

export interface SettingsItem {
  href?: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  value?: string | React.ReactNode;
  isExternal?: boolean;
  show?: boolean;
  onClick?: () => void;
}

export function SettingsDrawer({
  open,
  onClose,
  onSearch,
}: {
  open: boolean;
  onClose: () => void;
  onSearch?: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Menu"
      aria-hidden={!open}
      className={`fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[rgb(var(--color-cream))] text-ink transition-transform duration-300 ease-out lg:hidden ${
        open ? "translate-y-0" : "pointer-events-none translate-y-full"
      }`}
    >
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-faint)] bg-[rgb(var(--color-cream))]/95 px-4 backdrop-blur-md">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className="-ml-1.5 flex h-9 w-9 items-center justify-center rounded-full text-ink transition active:opacity-60"
        >
          <ChevronLeft className="h-6 w-6" strokeWidth={2.2} />
        </button>
        <span className="select-none font-serif text-xl font-bold lowercase tracking-tight text-ink">
          peebee
        </span>
        <span className="h-9 w-9" aria-hidden />
      </header>
      <div className="mx-auto w-full max-w-lg px-4 pb-20 pt-3">
        {open && <SettingsListContent onItemClick={onClose} onSearch={onSearch} />}
      </div>
    </div>
  );
}

/**
 * Structured Control Center directory — organized into Functional and Modules tabs
 * with live filtering. Used in the mobile drawer and on /settings.
 */
export function SettingsListContent({
  onItemClick,
  onSearch,
}: {
  onItemClick?: () => void;
  onSearch?: () => void;
}) {
  const { user, logout } = useAuth();
  const role = user?.adminRole ?? null;
  const { mode: themeMode, setMode: setThemeMode } = useThemeMode();

  const [zoneTab, setZoneTab] = useState<"all" | NavZone>("all");
  const [filter, setFilter] = useState("");
  const [platformMode, setPlatformMode] = useState<string | null>(null);
  const [activeServicesCount, setActiveServicesCount] = useState<number | null>(null);
  const [cacheStatus, setCacheStatus] = useState<string>("");

  useEffect(() => {
    api
      .getSettings()
      .then(({ settings }) => {
        setPlatformMode(settings.platformEnvironment ?? "live");
        setActiveServicesCount(Object.values(settings.services ?? {}).filter(Boolean).length);
      })
      .catch(() => {});
  }, []);

  function handleThemeCycle() {
    setThemeMode(themeMode === "auto" ? "dark" : themeMode === "dark" ? "light" : "auto");
  }

  async function handleClearCache() {
    setCacheStatus("Clearing…");
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } finally {
      setCacheStatus("Cleared");
    }
  }

  const themeLabel = themeMode === "auto" ? "Follow system" : themeMode === "dark" ? "Dark" : "Light";

  const filteredGroups = useMemo(() => {
    const all = visibleGroups(role).filter((g) => g.zone !== "overview");
    const byZone = zoneTab === "all" ? all : all.filter((g) => g.zone === zoneTab);
    const terms = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return byZone;
    return byZone
      .map((g) => ({
        ...g,
        items: g.items.filter((i) => {
          const hay = `${i.label} ${g.label} ${ZONE_META[g.zone].label} ${i.hint ?? ""} ${i.keywords ?? ""}`.toLowerCase();
          return terms.every((t) => hay.includes(t));
        }),
      }))
      .filter((g) => g.items.length > 0);
  }, [role, zoneTab, filter]);

  const preferences: SettingsItem[] = [
    { icon: Moon, label: "Appearance", value: themeLabel, onClick: handleThemeCycle },
    { icon: Trash2, label: "Clear app cache", value: cacheStatus || undefined, onClick: handleClearCache },
    { href: "https://preview.peebee.online", icon: Sparkles, label: "Preview hub", isExternal: true },
    { href: "https://github.com/Peebee-Application/Peebee", icon: HelpCircle, label: "Help & documentation", isExternal: true },
  ];

  return (
    <div className="space-y-5">
      {/* Top Summary Strip */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Link
          href="/account"
          onClick={onItemClick}
          className="admin-card flex items-center gap-3.5 p-4 transition active:opacity-75"
        >
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ink text-lg font-black text-gold">
            {(user?.name ?? "A").slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[17px] font-bold leading-tight text-ink">
              {user?.name ?? "Admin"}
            </h2>
            <p className="mt-0.5 text-xs font-medium text-ink-500">
              {role ? (ADMIN_ROLE_LABELS[role] ?? "Admin") : "Admin"}
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-ink-500/50" strokeWidth={1.8} />
        </Link>

        <div className="admin-card flex items-center justify-between gap-4 p-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-500">Platform</p>
            <h3 className="font-serif text-xl font-black tracking-tight text-ink">
              {platformMode === null ? "…" : platformMode === "live" ? "Live" : "Sandbox"}
            </h3>
            <Link
              href="/settings/services"
              onClick={onItemClick}
              className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-bold text-gold hover:underline"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              {activeServicesCount !== null ? `${activeServicesCount} services active` : "Manage services"}
            </Link>
          </div>
          <Link
            href="/settings/platform"
            onClick={onItemClick}
            className="rounded-full bg-ink px-4 py-2 text-sm font-bold text-cream transition hover:opacity-90 active:scale-95"
          >
            Manage
          </Link>
        </div>
      </div>

      {/* Zone Filter Tabs + Live Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter by section type"
          className="inline-flex rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-1"
        >
          {(
            [
              { id: "all", label: "All areas" },
              { id: "functional", label: "Functional" },
              { id: "modules", label: "Modules" },
              { id: "settings", label: "Settings" },
            ] as const
          ).map((tab) => {
            const active = zoneTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setZoneTab(tab.id)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                  active
                    ? "bg-[rgb(var(--surface-card))] text-ink shadow-sm"
                    : "text-ink-500 hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="field-box flex flex-1 items-center gap-2 rounded-xl border border-[var(--border-faint)] px-3 sm:max-w-xs">
          <Search className="h-4 w-4 shrink-0 text-ink-500" aria-hidden />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter settings & modules…"
            className="h-10 w-full border-0 text-sm text-ink outline-none placeholder:text-ink-500"
          />
          {onSearch && (
            <button
              type="button"
              onClick={onSearch}
              className="admin-kbd shrink-0"
              title="Open global command palette"
            >
              ⌘K
            </button>
          )}
        </div>
      </div>

      {/* Grouped Directory Cards */}
      {filteredGroups.length === 0 ? (
        <div className="admin-card p-8 text-center text-sm text-ink-500">
          No sections match “{filter}”.
        </div>
      ) : (
        <div className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
          {filteredGroups.map((g) => (
            <section key={g.id} aria-label={g.label} className="space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <h3 className="admin-nav-group">{g.label}</h3>
                <span className="rounded-md bg-gold/15 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-gold">
                  {ZONE_META[g.zone].label}
                </span>
              </div>
              <SettingsCardSection
                items={g.items.map((i) => ({
                  href: i.href,
                  icon: i.icon,
                  label: i.label,
                  value: i.hint,
                }))}
                onItemClick={onItemClick}
              />
            </section>
          ))}

          <section aria-label="Preferences" className="space-y-1.5">
            <h3 className="admin-nav-group px-1">Preferences</h3>
            <SettingsCardSection items={preferences} onItemClick={onItemClick} />
          </section>
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          onItemClick?.();
          logout();
        }}
        className="admin-card flex w-full items-center gap-3.5 px-4 py-3.5 text-sm font-semibold text-ink transition active:opacity-75"
      >
        <LogOut className="h-5 w-5 shrink-0 text-ink/80" strokeWidth={1.8} />
        <span>Log out</span>
      </button>
      <p className="text-center text-[11px] text-ink-500">Peebee Admin · v26.18.0</p>
    </div>
  );
}

function SettingsCardSection({
  items,
  onItemClick,
}: {
  items: SettingsItem[];
  onItemClick?: () => void;
}) {
  const visible = items.filter((i) => i.show !== false);
  if (visible.length === 0) return null;

  return (
    <div className="admin-card divide-y divide-[var(--border-faint)] overflow-hidden !p-0">
      {visible.map((item, idx) => {
        const Icon = item.icon;
        const content = (
          <>
            <div className="flex min-w-0 items-center gap-3">
              <Icon className="h-5 w-5 shrink-0 text-gold" strokeWidth={1.8} />
              <span className="truncate text-sm font-bold text-ink">{item.label}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {item.value && (
                <span className="hidden max-w-[16rem] truncate text-xs font-medium text-ink-500 sm:inline">
                  {item.value}
                </span>
              )}
              {item.isExternal ? (
                <ArrowUpRight className="h-4 w-4 text-ink-500/60" strokeWidth={1.8} />
              ) : (
                <ChevronRight className="h-4 w-4 text-ink-500/50" strokeWidth={1.8} />
              )}
            </div>
          </>
        );

        if (item.href) {
          if (item.isExternal) {
            return (
              <a
                key={item.label + idx}
                href={item.href}
                target="_blank"
                rel="noreferrer"
                onClick={onItemClick}
                className="flex min-h-12 items-center justify-between px-4 py-3 transition hover:bg-[var(--admin-hover)] active:bg-black/5 dark:active:bg-white/5"
              >
                {content}
              </a>
            );
          }
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onItemClick}
              className="flex min-h-12 items-center justify-between px-4 py-3 transition hover:bg-[var(--admin-hover)] active:bg-black/5 dark:active:bg-white/5"
            >
              {content}
            </Link>
          );
        }

        return (
          <button
            key={item.label + idx}
            type="button"
            onClick={() => {
              item.onClick?.();
            }}
            className="flex min-h-12 w-full items-center justify-between px-4 py-3 text-left transition hover:bg-[var(--admin-hover)] active:bg-black/5 dark:active:bg-white/5"
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
