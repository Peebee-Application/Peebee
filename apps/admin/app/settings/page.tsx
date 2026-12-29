"use client";

import { ADMIN_ROLE_LABELS } from "@peebee/shared";
import { Activity, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/SettingsPageShell";
import {
  AvatarBadge,
  SegmentedControl,
  ToolbarSearch,
} from "../../components/ui/AdminKit";
import { visibleGroups, type NavZone } from "../../lib/admin-nav";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

type ZoneFilter = "all" | "functional" | "modules" | "settings";

export default function ControlCenterPage() {
  const { user } = useAuth();
  const role = user?.adminRole ?? null;
  const [search, setSearch] = useState("");
  const [zone, setZone] = useState<ZoneFilter>("all");
  const [platformMode, setPlatformMode] = useState<string>("live");
  const [activeServices, setActiveServices] = useState<number | null>(null);

  useEffect(() => {
    api
      .getSettings()
      .then(({ settings }) => {
        setPlatformMode(settings.platformEnvironment ?? "live");
        setActiveServices(Object.values(settings.services ?? {}).filter(Boolean).length);
      })
      .catch(() => {});
  }, []);

  const groups = useMemo(() => {
    const all = visibleGroups(role).filter((g) => g.zone !== "overview");
    const q = search.trim().toLowerCase();
    return all
      .filter((g) => zone === "all" || g.zone === (zone as NavZone))
      .map((g) => ({
        ...g,
        items: q
          ? g.items.filter((i) =>
              `${i.label} ${i.hint ?? ""} ${i.keywords ?? ""} ${g.label}`.toLowerCase().includes(q)
            )
          : g.items,
      }))
      .filter((g) => g.items.length > 0);
  }, [role, zone, search]);

  const totalPages = useMemo(
    () => groups.reduce((sum, g) => sum + g.items.length, 0),
    [groups]
  );

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <PageHeader eyebrow="Directory" title="Control center" />

      {/* Top 2 Summary Cards: Admin Profile + Platform State */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="admin-card flex items-center justify-between gap-4 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <AvatarBadge name={user?.name ?? "Admin"} size="md" dark />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-extrabold text-ink">
                {user?.name ?? "Admin"}
              </p>
              <p className="truncate text-xs text-ink-500">
                {role ? ADMIN_ROLE_LABELS[role] : "Admin"}
                {user?.phone ? ` · ${user.phone}` : user?.email ? ` · ${user.email}` : ""}
              </p>
            </div>
          </div>
          <Link href="/account" className="admin-btn-secondary h-10 shrink-0 px-4 text-xs font-bold">
            My account
          </Link>
        </div>

        <div className="admin-card flex items-center justify-between gap-4 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="pb-icon-chip pb-icon-chip--green h-11 w-11 shrink-0 !rounded-xl">
              <Activity className="h-5 w-5" strokeWidth={2} aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[15px] font-extrabold text-ink">
                {platformMode === "sandbox" ? "Sandbox" : "Live"}
              </p>
              <p className="text-xs text-ink-500">
                {activeServices !== null ? `${activeServices} services active` : "Checking…"}
              </p>
            </div>
          </div>
          <Link href="/settings/platform" className="admin-btn-dark h-10 shrink-0 px-5 text-xs font-bold">
            Manage
          </Link>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="admin-toolbar">
        <ToolbarSearch
          value={search}
          onChange={setSearch}
          placeholder="Filter settings & modules"
        />
        <SegmentedControl
          label="Areas"
          value={zone}
          onChange={setZone}
          options={[
            { id: "all", label: "All areas" },
            { id: "functional", label: "Functional" },
            { id: "modules", label: "Modules" },
            { id: "settings", label: "Settings" },
          ]}
        />
        <span className="ml-auto text-xs font-medium text-ink-500 tabular-nums">
          {totalPages} pages
        </span>
      </div>

      {/* 3-Column Directory Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => {
          const GroupIcon = g.icon;
          return (
            <section key={g.id} className="admin-card overflow-hidden">
              <div className="flex items-center gap-2.5 border-b border-[var(--border-faint)] px-5 py-3.5">
                <GroupIcon
                  className="h-4 w-4 shrink-0 text-[#b58f1d] dark:text-gold-400"
                  strokeWidth={2}
                  aria-hidden
                />
                <h2 className="truncate text-sm font-extrabold text-ink">{g.label}</h2>
                <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[11px] font-bold text-ink-500 tabular-nums">
                  {g.items.length}
                </span>
              </div>
              <ul className="divide-y divide-[var(--border-faint)]">
                {g.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="flex items-center justify-between gap-2 px-5 py-3 text-[13.5px] font-medium text-ink transition hover:bg-[#faf8ef]/80 dark:hover:bg-white/[0.03]"
                    >
                      <span className="truncate">{item.label}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-500/60" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
