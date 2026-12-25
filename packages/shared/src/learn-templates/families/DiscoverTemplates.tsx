"use client";

import React, { useState } from "react";
import { CheckCircle2, Eye, Landmark, Search, Sparkles } from "lucide-react";
import type { TemplateEvidenceEvent } from "../types.js";

// =============================================================================
// 07 — Hotspot Scene
// =============================================================================
export interface HotspotSceneData {
  title: string;
  subtitle?: string;
  sceneLabel: string;
  hotspots: { id: string; label: string; x: number; y: number; detail: string }[];
}

export const HotspotScene: React.FC<{
  data: HotspotSceneData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-07", onEvidence }) => {
  const [selectedId, setSelectedId] = useState(data.hotspots[0]?.id ?? "");
  const [explored, setExplored] = useState<string[]>(() => (data.hotspots[0] ? [data.hotspots[0].id] : []));
  const active = data.hotspots.find((h) => h.id === selectedId) ?? data.hotspots[0];

  const select = (id: string) => {
    setSelectedId(id);
    setExplored((p) => (p.includes(id) ? p : [...p, id]));
    onEvidence?.({
      eventId: `${blockId}-${Date.now()}`,
      attemptId: "local",
      blockId,
      templateId: "hotspot_scene",
      templateVersion: "1.0.0",
      stage: "interacted",
      timestamp: new Date().toISOString(),
      privacyScope: "learner_private",
      progressAnchor: id,
    });
  };

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          07 · Hotspot Scene · {explored.length}/{data.hotspots.length} explored
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="relative aspect-[16/10] overflow-hidden rounded-[24px] border border-[var(--border-faint)] bg-[#EDE6D6] dark:bg-[#191815] md:col-span-7">
          <svg viewBox="0 0 400 250" className="h-full w-full" role="img" aria-label={data.sceneLabel}>
            <circle cx="200" cy="125" r="76" fill="#C9A227" fillOpacity="0.16" stroke="#C9A227" strokeWidth="2" />
            <circle cx="200" cy="125" r="32" fill="#1B7A4E" fillOpacity="0.28" stroke="#1B7A4E" strokeWidth="2" />
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <ellipse key={deg} cx="200" cy="68" rx="18" ry="34" transform={`rotate(${deg} 200 125)`} fill="#C9A227" fillOpacity="0.24" stroke="#C9A227" strokeOpacity="0.6" />
            ))}
          </svg>
          {data.hotspots.map((h, i) => (
            <button
              key={h.id}
              type="button"
              onClick={() => select(h.id)}
              style={{ left: `${h.x}%`, top: `${h.y}%` }}
              aria-label={h.label}
              aria-pressed={h.id === active?.id}
              className={`absolute -translate-x-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border-2 font-mono-tabular text-xs font-black shadow-md transition ${
                h.id === active?.id ? "scale-110 border-[#0A0A0A] bg-[#C9A227] text-[#0A0A0A]" : "border-white bg-[#0A0A0A] text-white"
              }`}
            >
              {i + 1}
            </button>
          ))}
        </div>
        <div className="space-y-3 md:col-span-5">
          {active && (
            <div className="rounded-[22px] border border-[#C9A227]/40 bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-2">
              <h3 className="text-base font-extrabold">{active.label}</h3>
              <p className="text-sm leading-relaxed text-[rgb(var(--color-ink-500))]">{active.detail}</p>
            </div>
          )}
          <div className="space-y-1.5">
            {data.hotspots.map((h, i) => (
              <button key={h.id} type="button" onClick={() => select(h.id)} className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-bold ${h.id === active?.id ? "border-[#C9A227] bg-[#C9A227]/12" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}>
                <span>{i + 1}. {h.label}</span>
                {explored.includes(h.id) && <CheckCircle2 className="h-3.5 w-3.5 text-[#1B7A4E]" />}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

// =============================================================================
// 08 — Virtual Museum
// =============================================================================
export interface VirtualMuseumData {
  title: string;
  exhibits: { id: string; name: string; era: string; origin: string; material: string; description: string }[];
}

export const VirtualMuseum: React.FC<{
  data: VirtualMuseumData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-08", onEvidence }) => {
  const [selectedId, setSelectedId] = useState(data.exhibits[0]?.id ?? "");
  const [collected, setCollected] = useState<string[]>([]);
  const active = data.exhibits.find((e) => e.id === selectedId) ?? data.exhibits[0];

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          08 · Virtual Museum · {collected.length} saved to gallery notes
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:col-span-7">
          {data.exhibits.map((ex) => (
            <button
              key={ex.id}
              type="button"
              onClick={() => {
                setSelectedId(ex.id);
                onEvidence?.({
                  eventId: `${blockId}-${Date.now()}`,
                  attemptId: "local",
                  blockId,
                  templateId: "virtual_museum",
                  templateVersion: "1.0.0",
                  stage: "interacted",
                  timestamp: new Date().toISOString(),
                  privacyScope: "learner_private",
                  progressAnchor: ex.id,
                });
              }}
              className={`rounded-[20px] border p-4 text-left transition ${
                ex.id === active?.id ? "border-[#C9A227] bg-[#C9A227]/12" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#9A7815] dark:text-[#E0B93D]">
                <Landmark className="h-4 w-4" aria-hidden />
                <span>{ex.era}</span>
              </div>
              <div className="mt-1 text-sm font-extrabold">{ex.name}</div>
              <div className="mt-0.5 text-xs text-[rgb(var(--color-ink-500))]">{ex.origin}</div>
            </button>
          ))}
        </div>
        {active && (
          <aside className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] space-y-3 lg:col-span-5">
            <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-1 text-[11px] font-bold">{active.era} · {active.origin}</span>
            <h3 className="text-lg font-extrabold">{active.name}</h3>
            <p className="text-xs font-semibold text-[#9A7815] dark:text-[#E0B93D]">Material: {active.material}</p>
            <p className="text-sm leading-relaxed">{active.description}</p>
            <button
              type="button"
              onClick={() => setCollected((p) => (p.includes(active.id) ? p.filter((x) => x !== active.id) : [...p, active.id]))}
              className="min-h-[42px] w-full rounded-2xl bg-[#C9A227] text-xs font-extrabold text-[#0A0A0A]"
            >
              {collected.includes(active.id) ? "Saved in Discovery Collection" : "Add to Discovery Collection"}
            </button>
          </aside>
        )}
      </div>
    </section>
  );
};

// =============================================================================
// 09 — Picture Detective
// =============================================================================
export interface PictureDetectiveData {
  title: string;
  question: string;
  clues: { id: string; label: string; isKeyEvidence: boolean; note: string }[];
  conclusion: string;
}

export const PictureDetective: React.FC<{
  data: PictureDetectiveData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-09", onEvidence }) => {
  const [picked, setPicked] = useState<string[]>([]);
  const [revealed, setRevealed] = useState(false);

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          09 · Picture Detective
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        <p className="text-sm text-[rgb(var(--color-ink-500))]">{data.question}</p>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="space-y-2.5 md:col-span-7">
          {data.clues.map((c) => {
            const on = picked.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setPicked((p) => (p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id]))}
                aria-pressed={on}
                className={`w-full rounded-[18px] border p-3.5 text-left transition ${
                  revealed && c.isKeyEvidence
                    ? "border-[#1B7A4E] bg-[#1B7A4E]/12"
                    : on
                      ? "border-[#C9A227] bg-[#C9A227]/12"
                      : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-sm font-bold">
                  <span>{c.label}</span>
                  <Search className="h-4 w-4 opacity-60" aria-hidden />
                </div>
                {revealed && <p className="mt-1.5 text-xs text-[rgb(var(--color-ink-500))]">{c.note}</p>}
              </button>
            );
          })}
        </div>
        <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-3 md:col-span-5">
          <div className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500))]">
            Clue Notebook ({picked.length} selected)
          </div>
          <button
            type="button"
            disabled={picked.length === 0}
            onClick={() => {
              setRevealed(true);
              onEvidence?.({
                eventId: `${blockId}-reveal-${Date.now()}`,
                attemptId: "local",
                blockId,
                templateId: "picture_detective",
                templateVersion: "1.0.0",
                stage: "studied",
                timestamp: new Date().toISOString(),
                privacyScope: "learner_private",
                payload: { picked },
              });
            }}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C9A227] text-xs font-extrabold text-[#0A0A0A] disabled:opacity-40"
          >
            <Eye className="h-4 w-4" aria-hidden />
            <span>Reveal Evidence Analysis</span>
          </button>
          {revealed && (
            <div className="rounded-2xl bg-[#1B7A4E]/12 p-3.5 text-xs leading-relaxed">
              <strong className="text-[#1B7A4E]">Finding: </strong>
              {data.conclusion}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

// =============================================================================
// 10 — Discovery Grid
// =============================================================================
export interface DiscoveryGridData {
  title: string;
  categories: string[];
  tiles: { id: string; title: string; category: string; teaser: string; detail: string }[];
}

export const DiscoveryGrid: React.FC<{
  data: DiscoveryGridData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-10", onEvidence }) => {
  const [cat, setCat] = useState("All");
  const [selectedId, setSelectedId] = useState(data.tiles[0]?.id ?? "");
  const filtered = cat === "All" ? data.tiles : data.tiles.filter((t) => t.category === cat);
  const active = filtered.find((t) => t.id === selectedId) ?? filtered[0];

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          10 · Discovery Grid
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="filter-bar" role="tablist" aria-label="Grid categories">
        {["All", ...data.categories].map((c) => (
          <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="grid grid-cols-2 gap-2.5 md:col-span-7">
          {filtered.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSelectedId(t.id);
                onEvidence?.({
                  eventId: `${blockId}-${Date.now()}`,
                  attemptId: "local",
                  blockId,
                  templateId: "discovery_grid",
                  templateVersion: "1.0.0",
                  stage: "interacted",
                  timestamp: new Date().toISOString(),
                  privacyScope: "learner_private",
                  progressAnchor: t.id,
                });
              }}
              className={`rounded-[20px] border p-3.5 text-left transition ${
                t.id === active?.id ? "border-[#C9A227] bg-[#C9A227]/12" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
              }`}
            >
              <div className="text-[11px] font-extrabold text-[#9A7815] dark:text-[#E0B93D]">{t.category}</div>
              <div className="mt-1 text-sm font-extrabold">{t.title}</div>
              <div className="mt-0.5 text-xs text-[rgb(var(--color-ink-500))]">{t.teaser}</div>
            </button>
          ))}
        </div>
        {active && (
          <aside className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] space-y-2 md:col-span-5">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#9A7815] dark:text-[#E0B93D]">
              <Sparkles className="h-4 w-4" aria-hidden />
              <span>{active.category}</span>
            </div>
            <h3 className="text-lg font-extrabold">{active.title}</h3>
            <p className="text-sm leading-relaxed">{active.detail}</p>
          </aside>
        )}
      </div>
    </section>
  );
};
