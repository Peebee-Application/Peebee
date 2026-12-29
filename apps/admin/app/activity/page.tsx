"use client";

import { hasPermission, type ActivityLogEntry } from "@peebee/shared";
import { ChevronDown, Download, History, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/SettingsPageShell";
import {
  AvatarBadge,
  SegmentedControl,
  StatusPill,
  ToolbarSearch,
  type PillTone,
} from "../../components/ui/AdminKit";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

const ACTION_LABELS: Record<string, string> = {
  "auth.login": "Logged in",
  "user.status": "Changed account status",
  "rider.verify": "Changed rider verification",
  "settings.update": "Updated settings",
  "staff.invite": "Invited staff",
  "staff.role_change": "Changed staff role",
  "staff.status": "Changed staff status",
  "staff.reset_password": "Reset staff password",
  "activity.revert": "Reverted an action",
};

type AreaKey = "Access" | "People" | "Finance" | "Growth" | "Pricing" | "System" | "Experience";
type RangeFilter = "today" | "7d" | "30d";

function actionArea(action: string): AreaKey {
  if (action.startsWith("auth.") || action.startsWith("staff.")) return "Access";
  if (action.startsWith("user.") || action.startsWith("rider.") || action.startsWith("merchant.")) return "People";
  if (action.includes("pay") || action.includes("refund") || action.includes("wallet") || action.includes("payout")) return "Finance";
  if (action.includes("offer") || action.includes("promo") || action.includes("incentive")) return "Growth";
  if (action.includes("price") || action.includes("fare")) return "Pricing";
  if (action.includes("home") || action.includes("menu") || action.includes("template")) return "Experience";
  return "System";
}

function areaTone(area: AreaKey): PillTone {
  switch (area) {
    case "People":
    case "Pricing":
      return "amber";
    case "Finance":
      return "green";
    case "Growth":
    case "Experience":
      return "blue";
    default:
      return "muted";
  }
}

function formatTime(value: string): string {
  const date = new Date(`${value.replace(" ", "T")}Z`);
  if (Number.isNaN(date.getTime())) return value;
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function ActivityLogPage() {
  const { user } = useAuth();
  const [entries, setEntries] = useState<ActivityLogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [staffFilter, setStaffFilter] = useState("all");
  const [areaFilter, setAreaFilter] = useState<string>("all");
  const [range, setRange] = useState<RangeFilter>("30d");
  const [staffOpen, setStaffOpen] = useState(false);
  const [areaOpen, setAreaOpen] = useState(false);
  const [revertingId, setRevertingId] = useState<string | null>(null);

  const canView = hasPermission(user?.adminRole ?? null, "activity_log.view");
  const canRevert = user?.adminRole === "super_admin";

  const reload = useCallback(() => {
    api
      .adminActivityLog({ limit: 150 })
      .then((res) => setEntries(res.entries))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    if (canView) reload();
  }, [canView, reload]);

  const staffCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries ?? []) {
      const name = e.actor_name || "Admin";
      map.set(name, (map.get(name) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [entries]);

  const filtered = useMemo(() => {
    if (!entries) return [];
    const now = Date.now();
    const cutoff =
      range === "today"
        ? now - 24 * 3600 * 1000
        : range === "7d"
          ? now - 7 * 24 * 3600 * 1000
          : now - 30 * 24 * 3600 * 1000;
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      const ts = new Date(`${e.created_at.replace(" ", "T")}Z`).getTime();
      if (!Number.isNaN(ts) && ts < cutoff) return false;
      if (staffFilter !== "all" && (e.actor_name || "Admin") !== staffFilter) return false;
      if (areaFilter !== "all" && actionArea(e.action) !== areaFilter) return false;
      if (q) {
        const hay = `${e.actor_name} ${e.action} ${ACTION_LABELS[e.action] ?? ""} ${e.summary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, range, staffFilter, areaFilter, search]);

  async function handleRevert(id: string) {
    setRevertingId(id);
    setError(null);
    try {
      await api.adminRevertActivity(id);
      reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRevertingId(null);
    }
  }

  function exportCsv() {
    const rows = [
      ["Time", "Staff", "Action", "Summary", "Area"],
      ...filtered.map((e) => [
        e.created_at,
        e.actor_name,
        ACTION_LABELS[e.action] ?? e.action,
        e.summary.replace(/"/g, '""'),
        actionArea(e.action),
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "peebee-activity-log.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (user && !canView) {
    return (
      <div className="px-6 pt-8">
        <p className="text-sm text-ink-500">Your role doesn&apos;t include the activity log.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 px-4 pb-8 pt-4 lg:px-8 lg:pt-6">
      <PageHeader
        eyebrow="Workspace"
        title="Activity log"
        actions={
          <button
            type="button"
            onClick={exportCsv}
            disabled={filtered.length === 0}
            className="admin-btn-secondary h-10 px-4 text-xs font-bold disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            Export
          </button>
        }
      />

      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}

      {/* Unified Search + Filter Toolbar */}
      <div className="admin-toolbar">
        <ToolbarSearch
          value={search}
          onChange={setSearch}
          placeholder="Search actions or people"
        />

        {/* Staff Popover Filter */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setStaffOpen((v) => !v);
              setAreaOpen(false);
            }}
            className="admin-btn-secondary h-10 px-3.5 text-xs"
          >
            <span className="text-ink-500">Staff</span>
            <span className="font-bold text-ink">
              {staffFilter === "all" ? "Everyone" : staffFilter}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-500" aria-hidden />
          </button>
          {staffOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setStaffOpen(false)} aria-hidden />
              <div className="absolute left-0 z-20 mt-2 w-60 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setStaffFilter("all");
                    setStaffOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs ${
                    staffFilter === "all"
                      ? "bg-[#f5f0df] font-bold text-ink dark:bg-gold/15"
                      : "font-medium text-ink hover:bg-black/[0.03]"
                  }`}
                >
                  <span>Everyone</span>
                  <span className="text-ink-500 tabular-nums">{entries?.length ?? 0}</span>
                </button>
                {staffCounts.map(([name, count]) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      setStaffFilter(name);
                      setStaffOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs ${
                      staffFilter === name
                        ? "bg-[#f5f0df] font-bold text-ink dark:bg-gold/15"
                        : "font-medium text-ink hover:bg-black/[0.03]"
                    }`}
                  >
                    <span className="truncate">{name}</span>
                    <span className="text-ink-500 tabular-nums">{count}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Area Popover Filter */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setAreaOpen((v) => !v);
              setStaffOpen(false);
            }}
            className="admin-btn-secondary h-10 px-3.5 text-xs"
          >
            <span className="text-ink-500">Area</span>
            <span className="font-bold text-ink">
              {areaFilter === "all" ? "All" : areaFilter}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-500" aria-hidden />
          </button>
          {areaOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setAreaOpen(false)} aria-hidden />
              <div className="absolute left-0 z-20 mt-2 w-44 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-xl">
                {["all", "Access", "People", "Finance", "Growth", "Pricing", "System", "Experience"].map(
                  (a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => {
                        setAreaFilter(a);
                        setAreaOpen(false);
                      }}
                      className={`block w-full rounded-xl px-3 py-2 text-left text-xs ${
                        areaFilter === a
                          ? "bg-[#f5f0df] font-bold text-ink dark:bg-gold/15"
                          : "font-medium text-ink hover:bg-black/[0.03]"
                      }`}
                    >
                      {a === "all" ? "All" : a}
                    </button>
                  )
                )}
              </div>
            </>
          )}
        </div>

        <SegmentedControl
          label="Period"
          value={range}
          onChange={setRange}
          options={[
            { id: "today", label: "Today" },
            { id: "7d", label: "7 days" },
            { id: "30d", label: "30 days" },
          ]}
        />

        <span className="ml-auto text-xs font-medium text-ink-500 tabular-nums">
          {filtered.length} event{filtered.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* Table Card */}
      <div className="admin-table-card overflow-x-auto">
        {entries === null ? (
          <div className="space-y-2 p-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="admin-skeleton h-11 rounded-xl" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-14 text-center text-sm text-ink-500">
            <History className="mx-auto mb-2 h-6 w-6 opacity-60" strokeWidth={1.5} aria-hidden />
            No matching activity events.
          </div>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Staff</th>
                <th>Action</th>
                <th>Details</th>
                <th>Area</th>
                {canRevert && <th className="text-right">Status</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((entry) => {
                const area = actionArea(entry.action);
                const showRevert =
                  canRevert &&
                  !!entry.revertible &&
                  !entry.reverted_at &&
                  entry.action !== "activity.revert";
                return (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap text-xs font-medium text-ink-500 tabular-nums">
                      {formatTime(entry.created_at)}
                    </td>
                    <td>
                      <div className="flex items-center gap-2.5">
                        <AvatarBadge name={entry.actor_name || "Admin"} />
                        <span className="font-semibold text-ink">{entry.actor_name}</span>
                      </div>
                    </td>
                    <td className="font-bold text-ink">
                      {ACTION_LABELS[entry.action] ?? entry.action}
                    </td>
                    <td className="max-w-md truncate text-ink-500">{entry.summary}</td>
                    <td>
                      <StatusPill tone={areaTone(area)}>{area}</StatusPill>
                    </td>
                    {canRevert && (
                      <td className="text-right">
                        {entry.reverted_at ? (
                          <StatusPill tone="muted">Reverted</StatusPill>
                        ) : showRevert ? (
                          <button
                            type="button"
                            disabled={revertingId === entry.id}
                            onClick={() => handleRevert(entry.id)}
                            className="admin-btn-secondary h-8 px-3 text-xs"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden />
                            {revertingId === entry.id ? "Reverting…" : "Revert"}
                          </button>
                        ) : (
                          <span className="text-xs text-ink-500">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
