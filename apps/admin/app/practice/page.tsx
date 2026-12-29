"use client";

import {
  MODULE_CLUSTERS,
  PRACTICE_MODULES,
  resolveModuleAvailability,
  type ModuleFlags,
  type PracticeWorldStatus,
} from "@peebee/shared";
import { ChevronDown, FlaskConical, RotateCcw, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/SettingsPageShell";
import { StatusPill, ToolbarSearch } from "../../components/ui/AdminKit";
import { Switch } from "../../components/ui/Switch";
import { api, errorMessage } from "../../lib/api";

export default function PracticePage() {
  const [flags, setFlags] = useState<ModuleFlags | null>(null);
  const [practiceMode, setPracticeMode] = useState(false);
  const [sharedWorld, setSharedWorld] = useState(false);
  const [world, setWorld] = useState<PracticeWorldStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [clusterFilter, setClusterFilter] = useState("all");
  const [coverageFilter, setCoverageFilter] = useState<"all" | "full" | "empty">("all");
  const [clusterOpen, setClusterOpen] = useState(false);
  const [covOpen, setCovOpen] = useState(false);

  useEffect(() => {
    api
      .adminGetModules()
      .then((r) => {
        setFlags(r.modules.flags);
        setPracticeMode(r.practiceModeEnabled);
        setSharedWorld(r.practiceSharedWorld);
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
    api.adminPracticeWorld().then(setWorld).catch(() => undefined);
  }, []);

  async function worldAction(label: string, run: () => Promise<unknown>) {
    setBusy(label);
    setError(null);
    try {
      await run();
      setWorld(await api.adminPracticeWorld());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function save(label: string, update: Parameters<typeof api.adminUpdateModules>[0]) {
    setBusy(label);
    setError(null);
    try {
      const r = await api.adminUpdateModules(update);
      setFlags(r.modules.flags);
      setPracticeMode(r.practiceModeEnabled);
      setSharedWorld(r.practiceSharedWorld);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const available = useMemo(() => (flags ? resolveModuleAvailability(flags) : null), [flags]);
  const totals = useMemo(() => {
    const filled = PRACTICE_MODULES.filter((m) => (world?.coverage?.[m.key] ?? 0) > 0).length;
    return { filled, total: PRACTICE_MODULES.length };
  }, [world]);

  const clusterLabelById = useMemo(
    () => Object.fromEntries(MODULE_CLUSTERS.map((c) => [c.id, c.label])),
    []
  );

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PRACTICE_MODULES.filter((m) => {
      if (clusterFilter !== "all" && m.cluster !== clusterFilter) return false;
      const count = world?.coverage?.[m.key] ?? 0;
      if (coverageFilter === "full" && count === 0) return false;
      if (coverageFilter === "empty" && count > 0) return false;
      if (q && !`${m.label} ${clusterLabelById[m.cluster] ?? ""}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [search, clusterFilter, coverageFilter, world, clusterLabelById]);

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <PageHeader
        eyebrow="Operations & Support"
        title="Practice world"
        actions={
          <>
            <button
              type="button"
              disabled={!!busy || !world?.seeded}
              onClick={() => {
                if (
                  window.confirm(
                    "Clear every practice order and put demo balances back? Real data is not touched."
                  )
                ) {
                  void worldAction("reset", () => api.adminResetPractice());
                }
              }}
              className="admin-btn-secondary h-10 px-4 text-xs font-bold disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              {busy === "reset" ? "Resetting…" : "Reset world"}
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => worldAction("seed", () => api.adminSeedPractice())}
              className="admin-btn-gold h-10 px-4 text-xs font-extrabold disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              {busy === "seed" ? "Working…" : "Fill empty modules"}
            </button>
          </>
        }
      />

      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="admin-skeleton h-24 rounded-[20px]" />
          ))}
        </div>
      ) : (
        flags &&
        available && (
          <>
            {/* Top 3 Control Cards */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <label className="admin-card px-5 py-4">
                <Switch
                  aria-label="Practice mode"
                  checked={practiceMode}
                  disabled={busy === "mode"}
                  onChange={(e) => save("mode", { practiceModeEnabled: e.target.checked })}
                />
                <span>
                  <span className="block text-sm font-extrabold text-ink">Practice mode</span>
                  <span className="mt-0.5 block text-xs text-ink-500">
                    ?practice=ui in every app
                  </span>
                </span>
              </label>

              <label className="admin-card px-5 py-4">
                <Switch
                  aria-label="Shared world"
                  checked={sharedWorld}
                  disabled={busy === "shared"}
                  onChange={(e) => save("shared", { practiceSharedWorld: e.target.checked })}
                />
                <span>
                  <span className="block text-sm font-extrabold text-ink">Shared world</span>
                  <span className="mt-0.5 block text-xs text-ink-500">
                    Everyone sees one world
                  </span>
                </span>
              </label>

              <div className="admin-card flex items-center gap-3.5 px-5 py-4">
                <span className="pb-icon-chip h-10 w-10 shrink-0">
                  <FlaskConical className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden />
                </span>
                <div>
                  <p className="text-xs font-medium text-ink-500">Modules filled</p>
                  <p className="text-xl font-extrabold text-ink tabular-nums">
                    {totals.filled} / {totals.total}
                  </p>
                </div>
              </div>
            </div>

            {/* Filter Toolbar */}
            <div className="admin-toolbar">
              <ToolbarSearch
                value={search}
                onChange={setSearch}
                placeholder="Search modules"
              />

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setClusterOpen((v) => !v);
                    setCovOpen(false);
                  }}
                  className="admin-btn-secondary h-10 px-3.5 text-xs"
                >
                  <span className="text-ink-500">Cluster</span>
                  <span className="font-bold text-ink">
                    {clusterFilter === "all" ? "All" : clusterLabelById[clusterFilter]}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-ink-500" aria-hidden />
                </button>
                {clusterOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setClusterOpen(false)}
                      aria-hidden
                    />
                    <div className="absolute left-0 z-20 mt-2 w-48 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-xl">
                      <button
                        type="button"
                        onClick={() => {
                          setClusterFilter("all");
                          setClusterOpen(false);
                        }}
                        className={`block w-full rounded-xl px-3 py-2 text-left text-xs ${
                          clusterFilter === "all"
                            ? "bg-[#f5f0df] font-bold text-ink"
                            : "font-medium text-ink hover:bg-black/[0.03]"
                        }`}
                      >
                        All
                      </button>
                      {MODULE_CLUSTERS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setClusterFilter(c.id);
                            setClusterOpen(false);
                          }}
                          className={`block w-full rounded-xl px-3 py-2 text-left text-xs ${
                            clusterFilter === c.id
                              ? "bg-[#f5f0df] font-bold text-ink"
                              : "font-medium text-ink hover:bg-black/[0.03]"
                          }`}
                        >
                          {c.label}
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
                    setCovOpen((v) => !v);
                    setClusterOpen(false);
                  }}
                  className="admin-btn-secondary h-10 px-3.5 text-xs"
                >
                  <span className="text-ink-500">Coverage</span>
                  <span className="font-bold text-ink capitalize">{coverageFilter}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-ink-500" aria-hidden />
                </button>
                {covOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setCovOpen(false)}
                      aria-hidden
                    />
                    <div className="absolute left-0 z-20 mt-2 w-40 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-xl">
                      {(["all", "full", "empty"] as const).map((cov) => (
                        <button
                          key={cov}
                          type="button"
                          onClick={() => {
                            setCoverageFilter(cov);
                            setCovOpen(false);
                          }}
                          className={`block w-full rounded-xl px-3 py-2 text-left text-xs capitalize ${
                            coverageFilter === cov
                              ? "bg-[#f5f0df] font-bold text-ink"
                              : "font-medium text-ink hover:bg-black/[0.03]"
                          }`}
                        >
                          {cov}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <span className="ml-auto text-xs font-medium text-ink-500 tabular-nums">
                {filteredModules.length} modules
              </span>
            </div>

            {/* Modules Table */}
            <div className="admin-table-card overflow-x-auto">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Module</th>
                    <th>Cluster</th>
                    <th className="text-right">Records</th>
                    <th>Coverage</th>
                    <th>Practice</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredModules.map((m) => {
                    const count = world?.coverage?.[m.key] ?? 0;
                    const on = available[m.key]?.practice ?? false;
                    return (
                      <tr key={m.key}>
                        <td className="font-bold text-ink">{m.label}</td>
                        <td className="text-ink-500">{clusterLabelById[m.cluster] ?? m.cluster}</td>
                        <td className="text-right font-bold text-ink tabular-nums">{count}</td>
                        <td>
                          <StatusPill tone={count > 0 ? "green" : "red"}>
                            {count > 0 ? "Full" : "Empty"}
                          </StatusPill>
                        </td>
                        <td>
                          <Switch
                            checked={on}
                            disabled={busy === m.key}
                            onChange={(e) =>
                              save(m.key, {
                                practice: { [m.key]: e.target.checked },
                              })
                            }
                            aria-label={`Toggle ${m.label} in practice`}
                          />
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            disabled={!!busy}
                            onClick={() => worldAction("seed", () => api.adminSeedPractice())}
                            className="admin-btn-secondary h-8 px-3.5 text-xs font-bold disabled:opacity-50"
                          >
                            {count > 0 ? "Refill" : "Fill"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )
      )}
    </div>
  );
}
