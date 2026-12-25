"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  GitFork,
  HelpCircle,
  Layers,
  RefreshCw,
} from "lucide-react";
import type { TemplateEvidenceEvent } from "../types.js";

// =============================================================================
// 11 — Interactive Timeline
// =============================================================================
export interface InteractiveTimelineData {
  title: string;
  periods: string[];
  events: { id: string; date: string; period: string; title: string; summary: string; impact: string }[];
}

export const InteractiveTimeline: React.FC<{
  data: InteractiveTimelineData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-11", onEvidence }) => {
  const [period, setPeriod] = useState("All");
  const [selectedId, setSelectedId] = useState(data.events[0]?.id ?? "");
  const [viewed, setViewed] = useState<string[]>(() => (data.events[0] ? [data.events[0].id] : []));
  const filtered = period === "All" ? data.events : data.events.filter((e) => e.period === period);
  const active = filtered.find((e) => e.id === selectedId) ?? filtered[0];

  const pick = (id: string) => {
    setSelectedId(id);
    setViewed((p) => (p.includes(id) ? p : [...p, id]));
    onEvidence?.({
      eventId: `${blockId}-${Date.now()}`,
      attemptId: "local",
      blockId,
      templateId: "interactive_timeline",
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
          11 · Interactive Timeline · {viewed.length}/{data.events.length} viewed
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="filter-bar" role="tablist" aria-label="Timeline periods">
        {["All", ...data.periods].map((p) => (
          <button key={p} type="button" role="tab" aria-selected={period === p} onClick={() => setPeriod(p)}>
            {p}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <ol className="relative space-y-2.5 border-l-2 border-[#C9A227]/40 pl-4 md:col-span-5">
          {filtered.map((ev) => (
            <li key={ev.id} className="relative">
              <span className={`absolute -left-[23px] top-3 h-3 w-3 rounded-full border-2 ${ev.id === active?.id ? "border-[#0A0A0A] bg-[#C9A227]" : "border-[#C9A227] bg-[rgb(var(--surface-card))]"}`} />
              <button
                type="button"
                onClick={() => pick(ev.id)}
                className={`w-full rounded-[18px] border p-3 text-left transition ${
                  ev.id === active?.id ? "border-[#C9A227] bg-[#C9A227]/12" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
                }`}
              >
                <div className="font-mono-tabular text-[11px] font-extrabold text-[#9A7815] dark:text-[#E0B93D]">{ev.date}</div>
                <div className="text-sm font-extrabold">{ev.title}</div>
              </button>
            </li>
          ))}
        </ol>
        {active && (
          <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] space-y-3 md:col-span-7">
            <span className="rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 font-mono-tabular text-xs font-extrabold">
              {active.date} · {active.period}
            </span>
            <h3 className="text-lg font-extrabold">{active.title}</h3>
            <p className="text-sm leading-relaxed">{active.summary}</p>
            <div className="rounded-2xl bg-[#C9A227]/12 p-3.5 text-xs leading-relaxed">
              <strong className="text-[#9A7815] dark:text-[#E0B93D]">Historical Impact: </strong>
              {active.impact}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

// =============================================================================
// 12 — Connected Process Flow
// =============================================================================
export interface ConnectedProcessFlowData {
  title: string;
  isCyclic?: boolean;
  steps: { id: string; title: string; detail: string; connectorLabel?: string }[];
}

export const ConnectedProcessFlow: React.FC<{
  data: ConnectedProcessFlowData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-12", onEvidence }) => {
  const [idx, setIdx] = useState(0);
  const current = data.steps[idx] ?? data.steps[0];

  const go = (next: number) => {
    setIdx(next);
    onEvidence?.({
      eventId: `${blockId}-${Date.now()}`,
      attemptId: "local",
      blockId,
      templateId: "connected_process_flow",
      templateVersion: "1.0.0",
      stage: next === data.steps.length - 1 ? "studied" : "interacted",
      timestamp: new Date().toISOString(),
      privacyScope: "learner_private",
      progressAnchor: data.steps[next]?.id,
    });
  };

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
            12 · Connected Process Flow {data.isCyclic ? "· Cyclic Loop" : ""}
          </span>
          <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        </div>
        {data.isCyclic && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 text-xs font-bold">
            <RefreshCw className="h-3.5 w-3.5 text-[#1B7A4E]" /> Continuous cycle
          </span>
        )}
      </div>

      {/* Horizontal connected flow on desktop, vertical chain on phone */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        {data.steps.map((s, i) => (
          <React.Fragment key={s.id}>
            <button
              type="button"
              onClick={() => go(i)}
              className={`flex-1 rounded-[20px] border p-3.5 text-left transition ${
                i === idx
                  ? "border-[#C9A227] bg-[#C9A227]/15 ring-2 ring-[#C9A227]/35"
                  : i < idx
                    ? "border-[#1B7A4E]/40 bg-[#1B7A4E]/10"
                    : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
              }`}
            >
              <div className="font-mono-tabular text-[11px] font-extrabold text-[#9A7815] dark:text-[#E0B93D]">
                Stage {i + 1}
              </div>
              <div className="mt-0.5 text-sm font-extrabold">{s.title}</div>
            </button>
            {i < data.steps.length - 1 && (
              <ArrowRight className="mx-auto h-4 w-4 shrink-0 rotate-90 text-[#C9A227] md:rotate-0" aria-hidden />
            )}
          </React.Fragment>
        ))}
      </div>

      {current && (
        <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-2xl space-y-1.5">
            <div className="text-xs font-extrabold uppercase text-[#9A7815] dark:text-[#E0B93D]">
              Stage {idx + 1} of {data.steps.length}
            </div>
            <h3 className="text-lg font-extrabold">{current.title}</h3>
            <p className="text-sm leading-relaxed">{current.detail}</p>
          </div>
          <button
            type="button"
            onClick={() => go((idx + 1) % data.steps.length)}
            className="min-h-[44px] rounded-2xl bg-[#C9A227] px-5 text-xs font-extrabold text-[#0A0A0A]"
          >
            {idx === data.steps.length - 1 ? "Trace Cycle Again" : "Next Stage →"}
          </button>
        </div>
      )}
    </section>
  );
};

// =============================================================================
// 13 — Mind Map Explorer
// =============================================================================
export interface MindMapExplorerData {
  title: string;
  rootLabel: string;
  branches: { id: string; title: string; relation: string; children: { id: string; label: string; detail: string }[] }[];
}

export const MindMapExplorer: React.FC<{
  data: MindMapExplorerData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-13", onEvidence }) => {
  const [expanded, setExpanded] = useState<string[]>([data.branches[0]?.id ?? ""]);
  const [focus, setFocus] = useState<{ title: string; detail: string; relation: string } | null>(
    data.branches[0]?.children[0]
      ? { title: data.branches[0].children[0].label, detail: data.branches[0].children[0].detail, relation: data.branches[0].relation }
      : null,
  );

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          13 · Mind Map Explorer
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#0A0A0A] px-4 py-2 text-xs font-extrabold text-[#F7F3EE] dark:bg-[#C9A227] dark:text-[#0A0A0A]">
            <GitFork className="h-4 w-4" aria-hidden />
            <span>Core Concept: {data.rootLabel}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {data.branches.map((b) => {
              const open = expanded.includes(b.id);
              return (
                <div key={b.id} className="rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5 shadow-[var(--shadow-card)] space-y-2">
                  <button
                    type="button"
                    onClick={() => setExpanded((p) => (p.includes(b.id) ? p.filter((x) => x !== b.id) : [...p, b.id]))}
                    aria-expanded={open}
                    className="flex w-full items-center justify-between text-left"
                  >
                    <div>
                      <div className="text-[10px] font-extrabold uppercase text-[#9A7815] dark:text-[#E0B93D]">{b.relation}</div>
                      <div className="text-sm font-extrabold">{b.title}</div>
                    </div>
                    <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[11px] font-bold">
                      {open ? "−" : "+"}
                    </span>
                  </button>
                  {open && (
                    <div className="space-y-1.5 pt-1">
                      {b.children.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => {
                            setFocus({ title: ch.label, detail: ch.detail, relation: b.relation });
                            onEvidence?.({
                              eventId: `${blockId}-${Date.now()}`,
                              attemptId: "local",
                              blockId,
                              templateId: "mind_map_explorer",
                              templateVersion: "1.0.0",
                              stage: "interacted",
                              timestamp: new Date().toISOString(),
                              privacyScope: "learner_private",
                              progressAnchor: ch.id,
                            });
                          }}
                          className="w-full rounded-xl bg-[rgb(var(--surface-muted))] px-3 py-2 text-left text-xs font-bold hover:ring-2 hover:ring-[#C9A227]"
                        >
                          {ch.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <aside className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] space-y-2 lg:col-span-5">
          <div className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500))]">
            Relationship Inspector
          </div>
          {focus ? (
            <>
              <span className="inline-flex rounded-full bg-[#C9A227]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#9A7815] dark:text-[#E0B93D]">
                {focus.relation}
              </span>
              <h3 className="text-lg font-extrabold">{focus.title}</h3>
              <p className="text-sm leading-relaxed">{focus.detail}</p>
            </>
          ) : (
            <p className="text-xs text-[rgb(var(--color-ink-500))]">Select any branch node to inspect how it connects to {data.rootLabel}.</p>
          )}
        </aside>
      </div>
    </section>
  );
};

// =============================================================================
// 14 — Layered Diagram
// =============================================================================
export interface LayeredDiagramData {
  title: string;
  layers: { id: string; label: string; color: string; functionNote: string }[];
}

export const LayeredDiagram: React.FC<{
  data: LayeredDiagramData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-14", onEvidence }) => {
  const [enabled, setEnabled] = useState<string[]>(() => data.layers.map((l) => l.id));
  const toggle = (id: string) => {
    setEnabled((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
    onEvidence?.({
      eventId: `${blockId}-${Date.now()}`,
      attemptId: "local",
      blockId,
      templateId: "layered_diagram",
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
          14 · Layered Diagram
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] md:col-span-6">
          <svg viewBox="0 0 360 220" className="w-full rounded-2xl bg-[#EDE6D6] dark:bg-[#191815]" role="img" aria-label={data.title}>
            {data.layers.map((layer, idx) =>
              enabled.includes(layer.id) ? (
                <g key={layer.id}>
                  <rect
                    x={30 + idx * 14}
                    y={24 + idx * 42}
                    width={300 - idx * 28}
                    height={36}
                    rx="12"
                    fill={layer.color}
                    fillOpacity="0.28"
                    stroke={layer.color}
                    strokeWidth="2"
                  />
                  <text x="180" y={46 + idx * 42} textAnchor="middle" fontSize="12" fontWeight="800" fill="currentColor">
                    {layer.label}
                  </text>
                </g>
              ) : null,
            )}
          </svg>
        </div>
        <div className="space-y-2.5 md:col-span-6">
          {data.layers.map((l) => {
            const on = enabled.includes(l.id);
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => toggle(l.id)}
                aria-pressed={on}
                className={`w-full rounded-[18px] border p-3.5 text-left transition ${
                  on ? "border-[#C9A227] bg-[rgb(var(--surface-card))]" : "border-[var(--border-faint)] opacity-55"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-sm font-extrabold">
                  <span className="flex items-center gap-2">
                    <Layers className="h-4 w-4" style={{ color: l.color }} aria-hidden />
                    {l.label}
                  </span>
                  <span className="text-[11px] uppercase">{on ? "Visible" : "Hidden"}</span>
                </div>
                <p className="mt-1 text-xs text-[rgb(var(--color-ink-500))]">{l.functionNote}</p>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};

// =============================================================================
// 15 — Step-by-Step Worked Example
// =============================================================================
export interface WorkedExampleData {
  title: string;
  problemStatement: string;
  formula: string;
  steps: { id: string; label: string; working: string; hint?: string }[];
  finalAnswer: string;
}

export const WorkedExample: React.FC<{
  data: WorkedExampleData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-15", onEvidence }) => {
  const [revealedCount, setRevealedCount] = useState(1);
  const [showHint, setShowHint] = useState(false);

  const revealNext = () => {
    const next = Math.min(data.steps.length, revealedCount + 1);
    setRevealedCount(next);
    setShowHint(false);
    onEvidence?.({
      eventId: `${blockId}-${Date.now()}`,
      attemptId: "local",
      blockId,
      templateId: "worked_example",
      templateVersion: "1.0.0",
      stage: next === data.steps.length ? "studied" : "interacted",
      timestamp: new Date().toISOString(),
      privacyScope: "learner_private",
      progressAnchor: `step-${next}`,
    });
  };

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          15 · Worked Example
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-4">
          <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-2">
            <div className="text-xs font-extrabold uppercase text-[rgb(var(--color-ink-500))]">Problem</div>
            <p className="text-sm font-bold leading-relaxed">{data.problemStatement}</p>
          </div>
          <div className="rounded-[22px] border border-[#C9A227]/40 bg-[rgb(var(--surface-card))] p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#9A7815] dark:text-[#E0B93D]">
              <Calculator className="h-4 w-4" aria-hidden />
              <span>Formula Reference</span>
            </div>
            <div className="font-mono-tabular text-sm font-black">{data.formula}</div>
          </div>
        </div>
        <div className="space-y-3 lg:col-span-8">
          {data.steps.slice(0, revealedCount).map((s, idx) => (
            <div key={s.id} className="rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-1.5">
              <div className="text-xs font-extrabold text-[#9A7815] dark:text-[#E0B93D]">
                Step {idx + 1}: {s.label}
              </div>
              <div className="font-mono-tabular text-sm font-bold">{s.working}</div>
            </div>
          ))}
          {revealedCount < data.steps.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={revealNext} className="min-h-[44px] rounded-2xl bg-[#C9A227] px-5 text-xs font-extrabold text-[#0A0A0A]">
                Reveal Step {revealedCount + 1} of {data.steps.length}
              </button>
              {data.steps[revealedCount]?.hint && (
                <button type="button" onClick={() => setShowHint((h) => !h)} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl border border-[var(--border-faint)] px-4 text-xs font-bold">
                  <HelpCircle className="h-4 w-4" aria-hidden />
                  <span>{showHint ? "Hide Hint" : "Hint for Next Step"}</span>
                </button>
              )}
              {showHint && data.steps[revealedCount]?.hint && (
                <p className="w-full rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-xs">{data.steps[revealedCount].hint}</p>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-[20px] border border-[#1B7A4E]/45 bg-[#1B7A4E]/12 p-4 text-sm font-extrabold text-[#1B7A4E]">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>Final Answer: {data.finalAnswer}</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
