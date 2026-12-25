"use client";

import React, { useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, SlidersHorizontal } from "lucide-react";
import type { TemplateEvidenceEvent } from "../types.js";

// =============================================================================
// 16 — Side-by-Side Comparison
// =============================================================================
export interface SideBySideComparisonData {
  title: string;
  subjectA: string;
  subjectB: string;
  rows: { id: string; criterion: string; valueA: string; valueB: string }[];
}

export const SideBySideComparison: React.FC<{
  data: SideBySideComparisonData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-16", onEvidence }) => {
  const [reviewed, setReviewed] = useState<string[]>([]);
  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          16 · Side-by-Side Comparison
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="space-y-2.5">
        {data.rows.map((r) => {
          const on = reviewed.includes(r.id);
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                setReviewed((p) => (p.includes(r.id) ? p : [...p, r.id]));
                onEvidence?.({
                  eventId: `${blockId}-${Date.now()}`,
                  attemptId: "local",
                  blockId,
                  templateId: "side_by_side_comparison",
                  templateVersion: "1.0.0",
                  stage: "interacted",
                  timestamp: new Date().toISOString(),
                  privacyScope: "learner_private",
                  progressAnchor: r.id,
                });
              }}
              className={`w-full rounded-[20px] border p-4 text-left transition ${
                on ? "border-[#1B7A4E]/45 bg-[rgb(var(--surface-card))]" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
              }`}
            >
              <div className="mb-2 flex items-center justify-between text-xs font-extrabold uppercase text-[#9A7815] dark:text-[#E0B93D]">
                <span>{r.criterion}</span>
                {on && <CheckCircle2 className="h-4 w-4 text-[#1B7A4E]" />}
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-xs">
                  <div className="mb-0.5 font-extrabold">{data.subjectA}</div>
                  <p className="leading-relaxed">{r.valueA}</p>
                </div>
                <div className="rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-xs">
                  <div className="mb-0.5 font-extrabold">{data.subjectB}</div>
                  <p className="leading-relaxed">{r.valueB}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};

// =============================================================================
// 17 — Before-and-After Slider
// =============================================================================
export interface BeforeAfterSliderData {
  title: string;
  beforeLabel: string;
  beforeSummary: string;
  afterLabel: string;
  afterSummary: string;
}

export const BeforeAfterSlider: React.FC<{
  data: BeforeAfterSliderData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-17", onEvidence }) => {
  const [split, setSplit] = useState(50);
  const setPos = (val: number) => {
    setSplit(val);
    onEvidence?.({
      eventId: `${blockId}-${Date.now()}`,
      attemptId: "local",
      blockId,
      templateId: "before_after_slider",
      templateVersion: "1.0.0",
      stage: "interacted",
      timestamp: new Date().toISOString(),
      privacyScope: "learner_private",
      payload: { split: val },
    });
  };

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          17 · Before & After Slider
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-4">
        <div className="relative h-56 overflow-hidden rounded-2xl border border-[var(--border-faint)]">
          {/* After layer (full) */}
          <div className="absolute inset-0 flex flex-col justify-center bg-[#1B7A4E]/15 p-6 text-right">
            <span className="text-xs font-extrabold uppercase text-[#1B7A4E]">{data.afterLabel}</span>
            <p className="ml-auto mt-1 max-w-xs text-sm font-bold">{data.afterSummary}</p>
          </div>
          {/* Before layer (clipped by split %) */}
          <div
            className="absolute inset-y-0 left-0 flex flex-col justify-center overflow-hidden bg-[#EDE6D6] p-6 dark:bg-[#242016]"
            style={{ width: `${split}%` }}
          >
            <span className="text-xs font-extrabold uppercase text-[#9A7815] dark:text-[#E0B93D]">{data.beforeLabel}</span>
            <p className="mt-1 max-w-xs text-sm font-bold">{data.beforeSummary}</p>
          </div>
          <div
            className="pointer-events-none absolute inset-y-0 w-1 bg-[#C9A227]"
            style={{ left: `${split}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SlidersHorizontal className="h-4 w-4 text-[#C9A227]" aria-hidden />
          <input
            type="range"
            min={0}
            max={100}
            value={split}
            onChange={(e) => setPos(Number(e.target.value))}
            aria-label="Before and after comparison position"
            className="h-2 flex-1 cursor-pointer accent-[#C9A227]"
          />
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setPos(100)} className="rounded-full border border-[var(--border-faint)] px-3 py-1 text-xs font-bold">
              {data.beforeLabel}
            </button>
            <button type="button" onClick={() => setPos(50)} className="rounded-full border border-[var(--border-faint)] px-3 py-1 text-xs font-bold">
              50 / 50
            </button>
            <button type="button" onClick={() => setPos(0)} className="rounded-full border border-[var(--border-faint)] px-3 py-1 text-xs font-bold">
              {data.afterLabel}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};

// =============================================================================
// 18 — Comparison Matrix
// =============================================================================
export interface ComparisonMatrixData {
  title: string;
  columns: string[];
  rows: { id: string; criterion: string; cells: string[] }[];
}

export const ComparisonMatrix: React.FC<{
  data: ComparisonMatrixData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-18", onEvidence }) => {
  const [highlightCol, setHighlightCol] = useState<number | null>(null);

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          18 · Comparison Matrix
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="overflow-x-auto rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-[var(--shadow-card)]">
        <table className="w-full min-w-[520px] text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]">
              <th className="p-3.5 font-extrabold">Criterion</th>
              {data.columns.map((col, idx) => (
                <th key={col} className="p-3.5 font-extrabold">
                  <button
                    type="button"
                    onClick={() => {
                      setHighlightCol((c) => (c === idx ? null : idx));
                      onEvidence?.({
                        eventId: `${blockId}-${Date.now()}`,
                        attemptId: "local",
                        blockId,
                        templateId: "comparison_matrix",
                        templateVersion: "1.0.0",
                        stage: "interacted",
                        timestamp: new Date().toISOString(),
                        privacyScope: "learner_private",
                        progressAnchor: col,
                      });
                    }}
                    className={`rounded-full px-2.5 py-1 ${highlightCol === idx ? "bg-[#C9A227] text-[#0A0A0A]" : ""}`}
                  >
                    {col}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.id} className="border-b border-[var(--border-faint)]">
                <td className="p-3.5 font-bold">{r.criterion}</td>
                {r.cells.map((cell, ci) => (
                  <td key={ci} className={`p-3.5 ${highlightCol === ci ? "bg-[#C9A227]/12 font-bold" : ""}`}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};

// =============================================================================
// 19 — Venn Builder
// =============================================================================
export interface VennBuilderData {
  title: string;
  leftLabel: string;
  rightLabel: string;
  traits: { id: string; label: string; correctZone: "left" | "both" | "right" }[];
}

export const VennBuilder: React.FC<{
  data: VennBuilderData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-19", onEvidence }) => {
  const [placements, setPlacements] = useState<Record<string, "left" | "both" | "right">>({});
  const [checked, setChecked] = useState(false);

  const score = data.traits.filter((t) => placements[t.id] === t.correctZone).length;

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          19 · Venn Builder
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="space-y-2.5">
        {data.traits.map((t) => {
          const picked = placements[t.id];
          const right = checked && picked === t.correctZone;
          return (
            <div key={t.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-[18px] border p-3.5 ${checked ? (right ? "border-[#1B7A4E] bg-[#1B7A4E]/10" : "border-rose-500/45 bg-rose-500/10") : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}>
              <span className="text-sm font-bold">{t.label}</span>
              <div className="flex gap-1.5">
                {(["left", "both", "right"] as const).map((zone) => (
                  <button
                    key={zone}
                    type="button"
                    onClick={() => {
                      setPlacements((p) => ({ ...p, [t.id]: zone }));
                      setChecked(false);
                    }}
                    aria-pressed={picked === zone}
                    className={`rounded-full border px-3 py-1 text-xs font-extrabold transition ${
                      picked === zone ? "border-[#C9A227] bg-[#C9A227] text-[#0A0A0A]" : "border-[var(--border-faint)]"
                    }`}
                  >
                    {zone === "left" ? data.leftLabel : zone === "right" ? data.rightLabel : "Both"}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            setChecked(true);
            onEvidence?.({
              eventId: `${blockId}-check-${Date.now()}`,
              attemptId: "local",
              blockId,
              templateId: "venn_builder",
              templateVersion: "1.0.0",
              stage: "submitted",
              timestamp: new Date().toISOString(),
              privacyScope: "learner_private",
              payload: { score, total: data.traits.length },
            });
          }}
          className="min-h-[44px] rounded-2xl bg-[#C9A227] px-5 text-xs font-extrabold text-[#0A0A0A]"
        >
          Check Placements
        </button>
        {checked && (
          <span className="text-xs font-extrabold text-[#1B7A4E]">
            {score}/{data.traits.length} accurately classified
          </span>
        )}
      </div>
    </section>
  );
};

// =============================================================================
// 20 — Ranking Ladder
// =============================================================================
export interface RankingLadderData {
  title: string;
  criterionLabel: string;
  items: { id: string; label: string; note: string }[];
}

export const RankingLadder: React.FC<{
  data: RankingLadderData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-20", onEvidence }) => {
  const [order, setOrder] = useState(data.items);
  const [saved, setSaved] = useState(false);

  const move = (from: number, delta: number) => {
    const to = from + delta;
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    [next[from], next[to]] = [next[to], next[from]];
    setOrder(next);
    setSaved(false);
  };

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          20 · Ranking Ladder · {data.criterionLabel}
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="space-y-2">
        {order.map((item, idx) => (
          <div key={item.id} className="flex items-center gap-3 rounded-[18px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5 shadow-[var(--shadow-card)]">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 font-mono-tabular text-xs font-black text-[#9A7815] dark:text-[#E0B93D]">
              #{idx + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-extrabold">{item.label}</div>
              <div className="text-xs text-[rgb(var(--color-ink-500))]">{item.note}</div>
            </div>
            <button type="button" disabled={idx === 0} onClick={() => move(idx, -1)} aria-label={`Move ${item.label} up`} className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint)] disabled:opacity-30">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button type="button" disabled={idx === order.length - 1} onClick={() => move(idx, 1)} aria-label={`Move ${item.label} down`} className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint)] disabled:opacity-30">
              <ArrowDown className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => {
          setSaved(true);
          onEvidence?.({
            eventId: `${blockId}-rank-${Date.now()}`,
            attemptId: "local",
            blockId,
            templateId: "ranking_ladder",
            templateVersion: "1.0.0",
            stage: "submitted",
            timestamp: new Date().toISOString(),
            privacyScope: "learner_private",
            payload: { order: order.map((o) => o.id) },
          });
        }}
        className="min-h-[44px] rounded-2xl bg-[#C9A227] px-5 text-xs font-extrabold text-[#0A0A0A]"
      >
        {saved ? "Ranking Saved" : "Save My Ranking"}
      </button>
    </section>
  );
};
