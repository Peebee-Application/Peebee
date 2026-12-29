"use client";

import { ChevronDown, ChevronRight, Download } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../../components/SettingsPageShell";
import { StatusPill, ToolbarSearch } from "../../../components/ui/AdminKit";
import { adminRequest, requestErrorMessage } from "../../../lib/admin-request";

type Person = {
  key: string;
  group: string;
  label: string;
  what: string;
  href: string | null;
  reviewable?: boolean;
  total: number | null;
  last30: number | null;
  pending: number | null;
};
type Loaded = { groups: { id: string; label: string }[]; people: Person[] };

const n = (v: number | null) => (v == null ? "—" : v.toLocaleString("en-UG"));

export default function UserTypesPage() {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "waiting" | "approval">("all");
  const [groupOpen, setGroupOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);

  useEffect(() => {
    adminRequest<Loaded>("/admin/platform/people")
      .then(setData)
      .catch((err) => setError(requestErrorMessage(err)));
  }, []);

  const groupLabels = useMemo(
    () => Object.fromEntries((data?.groups ?? []).map((g) => [g.id, g.label])),
    [data]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.people ?? []).filter((p) => {
      if (groupFilter !== "all" && p.group !== groupFilter) return false;
      if (statusFilter === "waiting" && !(p.pending && p.pending > 0)) return false;
      if (statusFilter === "approval" && !p.reviewable) return false;
      if (q && !`${p.label} ${p.what} ${groupLabels[p.group] ?? ""}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [data, search, groupFilter, statusFilter, groupLabels]);

  function exportCsv() {
    const rows = [
      ["User type", "Group", "Total", "Active 30d", "Waiting", "Approval"],
      ...filtered.map((p) => [
        p.label,
        groupLabels[p.group] ?? p.group,
        String(p.total ?? 0),
        String(p.last30 ?? 0),
        String(p.pending ?? 0),
        p.reviewable ? "Required" : "Not needed",
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "peebee-user-types.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <PageHeader
        eyebrow="People & Access"
        title="All user types"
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

      {/* Toolbar */}
      <div className="admin-toolbar">
        <ToolbarSearch value={search} onChange={setSearch} placeholder="Search user types" />

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setGroupOpen((v) => !v);
              setStatusOpen(false);
            }}
            className="admin-btn-secondary h-10 px-3.5 text-xs"
          >
            <span className="text-ink-500">App</span>
            <span className="font-bold text-ink">
              {groupFilter === "all" ? "All" : groupLabels[groupFilter]}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-500" aria-hidden />
          </button>
          {groupOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setGroupOpen(false)} aria-hidden />
              <div className="absolute left-0 z-20 mt-2 w-48 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setGroupFilter("all");
                    setGroupOpen(false);
                  }}
                  className={`block w-full rounded-xl px-3 py-2 text-left text-xs ${
                    groupFilter === "all" ? "bg-[#f5f0df] font-bold text-ink" : "font-medium text-ink hover:bg-black/[0.03]"
                  }`}
                >
                  All
                </button>
                {(data?.groups ?? []).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setGroupFilter(g.id);
                      setGroupOpen(false);
                    }}
                    className={`block w-full rounded-xl px-3 py-2 text-left text-xs ${
                      groupFilter === g.id ? "bg-[#f5f0df] font-bold text-ink" : "font-medium text-ink hover:bg-black/[0.03]"
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setStatusOpen((v) => !v);
              setGroupOpen(false);
            }}
            className="admin-btn-secondary h-10 px-3.5 text-xs"
          >
            <span className="text-ink-500">Status</span>
            <span className="font-bold text-ink capitalize">
              {statusFilter === "all" ? "All" : statusFilter === "waiting" ? "Waiting" : "Approval required"}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-500" aria-hidden />
          </button>
          {statusOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setStatusOpen(false)} aria-hidden />
              <div className="absolute left-0 z-20 mt-2 w-44 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-xl">
                {(
                  [
                    ["all", "All"],
                    ["waiting", "Has waiting"],
                    ["approval", "Approval required"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(id);
                      setStatusOpen(false);
                    }}
                    className={`block w-full rounded-xl px-3 py-2 text-left text-xs ${
                      statusFilter === id ? "bg-[#f5f0df] font-bold text-ink" : "font-medium text-ink hover:bg-black/[0.03]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <span className="ml-auto text-xs font-medium text-ink-500 tabular-nums">
          {filtered.length} types
        </span>
      </div>

      {/* Table */}
      <div className="admin-table-card overflow-x-auto">
        {!data ? (
          <div className="space-y-2 p-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="admin-skeleton h-11 rounded-xl" />
            ))}
          </div>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th>User type</th>
                <th>App / Group</th>
                <th className="text-right">Total</th>
                <th className="text-right">Active 30d</th>
                <th className="text-right">Waiting</th>
                <th>Approval</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const dest = p.reviewable ? `/people/types/${p.key}` : p.href;
                return (
                  <tr key={p.key}>
                    <td className="font-bold text-ink">
                      {dest ? (
                        <Link href={dest} className="hover:text-[#9a7a16]">
                          {p.label}
                        </Link>
                      ) : (
                        p.label
                      )}
                    </td>
                    <td className="text-ink-500">{groupLabels[p.group] ?? p.group}</td>
                    <td className="text-right font-bold text-ink tabular-nums">{n(p.total)}</td>
                    <td className="text-right font-semibold text-ink tabular-nums">{n(p.last30)}</td>
                    <td className="text-right tabular-nums">
                      {p.pending != null && p.pending > 0 ? (
                        <StatusPill tone="amber">{p.pending}</StatusPill>
                      ) : (
                        <span className="text-ink-500">0</span>
                      )}
                    </td>
                    <td>
                      <StatusPill tone={p.reviewable ? "gold" : "muted"}>
                        {p.reviewable ? "Required" : "Not needed"}
                      </StatusPill>
                    </td>
                    <td className="text-right">
                      {dest && (
                        <Link href={dest} aria-label={`Open ${p.label}`} className="text-ink-500 hover:text-ink">
                          <ChevronRight className="inline h-4 w-4" aria-hidden />
                        </Link>
                      )}
                    </td>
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
