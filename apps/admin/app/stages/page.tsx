"use client";

import { hasPermission, type AdminStageSummary } from "@peebee/shared";
import { Pencil, Plus, Users, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/SettingsPageShell";
import {
  SegmentedControl,
  SlideOverDrawer,
  StatusPill,
  ToolbarSearch,
} from "../../components/ui/AdminKit";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

export default function AdminStagesPage() {
  const { user } = useAuth();
  const canView = hasPermission(user?.adminRole ?? null, "riders.view");
  const canManage = hasPermission(user?.adminRole ?? null, "riders.manage");
  const [stages, setStages] = useState<AdminStageSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"active" | "pending">("active");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [area, setArea] = useState("");
  const [busy, setBusy] = useState(false);

  function load() {
    api
      .adminGetStages()
      .then((res) => setStages(res.stages))
      .catch((err) => setError(errorMessage(err)));
  }

  useEffect(() => {
    if (canView) load();
  }, [canView]);

  async function createStage(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.adminCreateStage({ name: name.trim(), area: area.trim() || undefined });
      setName("");
      setArea("");
      setShowCreate(false);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (stages ?? []).filter((s) => {
      if (q && !`${s.name} ${s.area ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [stages, search]);

  const selectedStage = useMemo(
    () => (stages ?? []).find((s) => s.id === selectedId) ?? null,
    [stages, selectedId]
  );

  if (!canView) {
    return (
      <div className="px-6 py-8">
        <h1 className="admin-title">Boda stages</h1>
        <p className="mt-2 text-sm text-ink-500">You don&apos;t have permission to view this.</p>
      </div>
    );
  }

  return (
    <div className="px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <div className={`grid items-start gap-5 ${selectedStage ? "xl:grid-cols-[1fr_340px]" : ""}`}>
        <div className="min-w-0 space-y-5">
          <PageHeader
            eyebrow="Mobility & Rides"
            title="Boda stages"
            actions={
              canManage ? (
                <button
                  type="button"
                  onClick={() => setShowCreate(true)}
                  className="admin-btn-gold h-10 px-4 text-xs font-extrabold"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                  Add stage
                </button>
              ) : undefined
            }
          />

          <div className="admin-toolbar">
            <ToolbarSearch value={search} onChange={setSearch} placeholder="Search stages" />
            <SegmentedControl
              label="Stage status"
              value={tab}
              onChange={(next) => {
                if (next === "pending") {
                  window.location.href = "/stages/pending";
                  return;
                }
                setTab(next);
              }}
              options={[
                { id: "active", label: "Active" },
                { id: "pending", label: "Pending" },
              ]}
            />
            <span className="ml-auto text-xs font-medium text-ink-500 tabular-nums">
              {filtered.length} stages
            </span>
          </div>

          {error && (
            <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </p>
          )}

          <div className="admin-table-card overflow-x-auto">
            {!stages ? (
              <div className="space-y-2 p-5">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="admin-skeleton h-11 rounded-xl" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <p className="py-12 text-center text-sm text-ink-500">No stage circles yet.</p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Stage</th>
                    <th>Division</th>
                    <th className="text-right">Riders</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => {
                    const isSelected = s.id === selectedId;
                    return (
                      <tr
                        key={s.id}
                        onClick={() => setSelectedId(isSelected ? null : s.id)}
                        className={`cursor-pointer ${isSelected ? "is-selected" : ""}`}
                      >
                        <td className="font-bold text-ink">{s.name}</td>
                        <td className="text-ink-500">{s.area || "—"}</td>
                        <td className="text-right font-bold text-ink tabular-nums">
                          {s.member_count}
                        </td>
                        <td>
                          <StatusPill tone="green">Active</StatusPill>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Right Split Stage Preview Drawer matching boda-stages.png */}
        {selectedStage && (
          <aside className="admin-card sticky top-6 p-5">
            <div className="flex items-start justify-between gap-2 border-b border-[var(--border-faint)] pb-4">
              <div className="min-w-0">
                <p className="admin-eyebrow">
                  Stage {selectedStage.area ? `· ${selectedStage.area}` : ""}
                </p>
                <h2 className="truncate text-lg font-extrabold text-ink">{selectedStage.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="Close preview"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] text-ink-500 hover:text-ink"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <div className="mt-4 flex gap-1.5">
              <StatusPill tone="green">Active</StatusPill>
              <StatusPill tone="gold">{selectedStage.member_count} riders</StatusPill>
            </div>

            <div className="mt-5 space-y-2 border-t border-[var(--border-faint)] pt-4 text-xs">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-500">
                Overview
              </p>
              <div className="flex items-center justify-between py-1">
                <span className="text-ink-500">Area</span>
                <span className="font-bold text-ink">{selectedStage.area || "—"}</span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-ink-500">Members</span>
                <span className="font-bold text-ink tabular-nums">
                  {selectedStage.member_count}
                </span>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-2.5">
              <Link
                href={`/stages/${selectedStage.id}`}
                className="admin-btn-secondary h-10 text-xs font-bold"
              >
                <Users className="h-3.5 w-3.5" aria-hidden />
                Members
              </Link>
              <Link
                href={`/stages/${selectedStage.id}`}
                className="admin-btn-gold h-10 text-xs font-extrabold"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden />
                Open stage
              </Link>
            </div>
          </aside>
        )}
      </div>

      {/* Create Stage Slide-Over Drawer */}
      <SlideOverDrawer
        open={showCreate}
        onClose={() => setShowCreate(false)}
        eyebrow="Mobility & Rides"
        title="Add boda stage"
      >
        <form onSubmit={createStage} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-ink-500" htmlFor="stageName">
              Stage name
            </label>
            <input
              id="stageName"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Ntinda Shopping Centre"
              className="w-full px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-ink-500" htmlFor="stageArea">
              Division / Area (optional)
            </label>
            <input
              id="stageArea"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              placeholder="e.g. Nakawa"
              className="w-full px-3.5 py-2.5 text-sm"
            />
          </div>
          <p className="text-xs text-ink-500">
            Riders join from the app and elect their own chairperson and treasurer.
          </p>
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="admin-btn-gold h-10 w-full text-xs font-extrabold disabled:opacity-50"
          >
            {busy ? "Creating…" : "Create stage"}
          </button>
        </form>
      </SlideOverDrawer>
    </div>
  );
}
