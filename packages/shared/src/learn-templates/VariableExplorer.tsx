"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calculator,
  CheckCircle2,
  FlaskConical,
  HelpCircle,
  Minus,
  Plus,
  RotateCcw,
  Table as TableIcon,
} from "lucide-react";
import { clampParam, evaluatePreset, getInitialParamValues } from "./formula-engine.js";
import type { TemplateEvidenceEvent, VariableExplorerData } from "./types.js";

export interface VariableExplorerProps {
  data: VariableExplorerData;
  blockId?: string;
  attemptId?: string;
  onEvidence?: (event: TemplateEvidenceEvent) => void;
}

export const VariableExplorer: React.FC<VariableExplorerProps> = ({
  data,
  blockId = "block-variable-22",
  attemptId = "local-attempt",
  onEvidence,
}) => {
  const [values, setValues] = useState<Record<string, number>>(() =>
    getInitialParamValues(data),
  );
  const [showHint, setShowHint] = useState(false);
  const [activeSubView, setActiveSubView] = useState<"graph" | "table" | "formula">("graph");
  const [interactionCount, setInteractionCount] = useState(0);
  const [markedStudied, setMarkedStudied] = useState(false);

  const xParam =
    data.parameters.find((p) => p.id === data.xAxisParamId) ?? data.parameters[0];

  const evaluation = useMemo(
    () =>
      evaluatePreset(
        data.formulaPreset,
        values,
        xParam.id,
        xParam.min,
        xParam.max,
        13,
      ),
    [data.formulaPreset, values, xParam.id, xParam.max, xParam.min],
  );

  const emitEvidence = useCallback(
    (stage: TemplateEvidenceEvent["stage"], payload?: Record<string, unknown>) => {
      onEvidence?.({
        eventId: `${blockId}-${stage}-${Date.now()}`,
        attemptId,
        blockId,
        templateId: "variable_explorer",
        templateVersion: "1.0.0",
        stage,
        timestamp: new Date().toISOString(),
        privacyScope: "learner_private",
        progressAnchor: data.formulaPreset,
        payload,
      });
    },
    [attemptId, blockId, data.formulaPreset, onEvidence],
  );

  useEffect(() => {
    emitEvidence("visited", { preset: data.formulaPreset });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blockId]);

  const updateParam = (paramId: string, nextVal: number) => {
    const param = data.parameters.find((p) => p.id === paramId);
    if (!param) return;
    const clamped = clampParam(nextVal, param.min, param.max);
    setValues((prev) => ({ ...prev, [paramId]: clamped }));
    setInteractionCount((c) => c + 1);
    emitEvidence("interacted", { paramId, value: clamped });
  };

  const resetDefaults = () => {
    setValues(getInitialParamValues(data));
    setShowHint(false);
  };

  // SVG chart geometry
  const chartW = 460;
  const chartH = 240;
  const padL = 46;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const yMax = Math.max(
    1,
    ...evaluation.series.map((pt) => pt.y),
    evaluation.primary,
  ) * 1.12;
  const xSpan = Math.max(0.0001, xParam.max - xParam.min);

  const toSvgX = (x: number) => padL + ((x - xParam.min) / xSpan) * innerW;
  const toSvgY = (y: number) => padT + innerH - (Math.max(0, y) / yMax) * innerH;

  const polylinePoints = evaluation.series
    .map((pt) => `${toSvgX(pt.x).toFixed(1)},${toSvgY(pt.y).toFixed(1)}`)
    .join(" ");

  const activeX = values[xParam.id] ?? xParam.defaultValue;
  const activeDotX = toSvgX(activeX);
  const activeDotY = toSvgY(evaluation.primary);

  const challengeMet =
    data.formulaPreset === "ohms_law" &&
    values.voltage === 12 &&
    Math.abs(evaluation.primary - 2) < 0.01;

  return (
    <section
      aria-label={data.title}
      className="pb-tpl-shell w-full text-[rgb(var(--color-ink,10_10_10))]"
    >
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
              22 · Variable Explorer
            </span>
            {data.isIllustrativeModel && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[rgb(var(--surface-muted,242_242_242))] px-2.5 py-1 text-[11px] font-bold text-[rgb(var(--color-ink-500,92_102_112))]">
                <FlaskConical className="h-3.5 w-3.5" aria-hidden />
                Validated deterministic model
              </span>
            )}
          </div>
          <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">{data.title}</h2>
          {data.subtitle && (
            <p className="max-w-2xl text-sm leading-relaxed text-[rgb(var(--color-ink-500,92_102_112))]">
              {data.subtitle}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setMarkedStudied(true);
            emitEvidence("studied", { values, interactionCount, challengeMet });
          }}
          aria-pressed={markedStudied}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-full border px-4 py-2 text-xs font-extrabold transition ${
            markedStudied
              ? "border-[#1B7A4E] bg-[#1B7A4E]/15 text-[#1B7A4E]"
              : "border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-card,255_255_255))] hover:border-[#C9A227]"
          }`}
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          <span>{markedStudied ? "Lab Logged" : "Mark Studied"}</span>
        </button>
      </div>

      {/* Adaptive 3-breakpoint composition:
          - Phone: Controls + Live Readout + Switchable Graph/Table/Formula
          - Tablet (md): Controls beside Live Graph + Formula/Table tabs
          - Desktop (lg): 3-pane Workbench [Controls | Live Graph | Data Table & Formula] */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-start">
        {/* Controls & Live Output Readout */}
        <div className="space-y-3.5 md:col-span-5 lg:col-span-4">
          {/* Live Readout Strip */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-[20px] border border-[#C9A227]/45 bg-[rgb(var(--surface-card,255_255_255))] p-3.5 shadow-[var(--shadow-card)]">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                {data.outputLabel} ({data.outputSymbol})
              </div>
              <div className="mt-1 font-mono-tabular text-2xl font-black text-[#C9A227]">
                {evaluation.primary}
                <span className="ml-1 text-sm font-bold text-[rgb(var(--color-ink-500,92_102_112))]">
                  {data.outputUnit}
                </span>
              </div>
            </div>
            {data.secondaryOutputLabel && evaluation.secondary !== undefined && (
              <div className="rounded-[20px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-3.5 shadow-[var(--shadow-card)]">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                  {data.secondaryOutputLabel} ({data.secondaryOutputSymbol})
                </div>
                <div className="mt-1 font-mono-tabular text-2xl font-black text-[#1B7A4E]">
                  {evaluation.secondary}
                  <span className="ml-1 text-sm font-bold text-[rgb(var(--color-ink-500,92_102_112))]">
                    {data.secondaryOutputUnit}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Bounded Parameter Sliders + Step Buttons */}
          <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                Variables
              </h3>
              <button
                type="button"
                onClick={resetDefaults}
                className="inline-flex items-center gap-1 text-xs font-bold text-[rgb(var(--color-ink-500,92_102_112))] hover:text-[#C9A227]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                <span>Reset</span>
              </button>
            </div>

            {data.parameters.map((param) => {
              const val = values[param.id] ?? param.defaultValue;
              return (
                <div key={param.id} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={`${blockId}-${param.id}`} className="text-sm font-bold">
                      {param.label} ({param.symbol})
                    </label>
                    <span className="font-mono-tabular rounded-full bg-[rgb(var(--surface-muted,242_242_242))] px-2.5 py-0.5 text-xs font-extrabold">
                      {val} {param.unit}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateParam(param.id, val - param.step)}
                      disabled={val <= param.min}
                      aria-label={`Decrease ${param.label}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-faint,rgba(10,10,10,0.12))] disabled:opacity-35"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <input
                      id={`${blockId}-${param.id}`}
                      type="range"
                      min={param.min}
                      max={param.max}
                      step={param.step}
                      value={val}
                      onChange={(e) => updateParam(param.id, Number(e.target.value))}
                      className="h-2 w-full cursor-pointer accent-[#C9A227]"
                    />
                    <button
                      type="button"
                      onClick={() => updateParam(param.id, val + param.step)}
                      disabled={val >= param.max}
                      aria-label={`Increase ${param.label}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-faint,rgba(10,10,10,0.12))] disabled:opacity-35"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[rgb(var(--color-ink-500,92_102_112))]">
                    <span>
                      Min: {param.min} {param.unit}
                    </span>
                    <span>
                      Max: {param.max} {param.unit}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Guided Challenge */}
          {data.guidedChallenge && (
            <div
              className={`rounded-[22px] border p-4 space-y-2 ${
                challengeMet
                  ? "border-[#1B7A4E] bg-[#1B7A4E]/12"
                  : "border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
                  Guided Challenge
                </span>
                {challengeMet && (
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#1B7A4E]">
                    <CheckCircle2 className="h-4 w-4" /> Solved
                  </span>
                )}
              </div>
              <p className="text-xs font-semibold leading-relaxed">{data.guidedChallenge.prompt}</p>
              <button
                type="button"
                onClick={() => setShowHint((h) => !h)}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#9A7815] dark:text-[#E0B93D]"
              >
                <HelpCircle className="h-3.5 w-3.5" aria-hidden />
                <span>{showHint ? "Hide hint" : "Show hint"}</span>
              </button>
              {showHint && (
                <p className="rounded-xl bg-[rgb(var(--surface-muted,242_242_242))] p-2.5 text-xs">
                  {data.guidedChallenge.hint}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Center: Responsive Live Graph (plus Mobile/Tablet Sub-view Switch) */}
        <div className="space-y-3.5 md:col-span-7 lg:col-span-5">
          <div className="filter-bar lg:hidden" role="tablist" aria-label="Explorer views">
            <button
              type="button"
              role="tab"
              aria-selected={activeSubView === "graph"}
              onClick={() => setActiveSubView("graph")}
            >
              Live Graph
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubView === "table"}
              onClick={() => setActiveSubView("table")}
            >
              <TableIcon className="h-4 w-4" aria-hidden />
              <span>Data Table</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubView === "formula"}
              onClick={() => setActiveSubView("formula")}
            >
              <Calculator className="h-4 w-4" aria-hidden />
              <span>Formula</span>
            </button>
          </div>

          <div
            className={`rounded-[24px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] ${
              activeSubView !== "graph" ? "hidden lg:block" : ""
            }`}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                {data.outputLabel} vs {xParam.label}
              </h3>
              <span className="font-mono-tabular text-xs font-bold text-[#9A7815] dark:text-[#E0B93D]">
                ({activeX} {xParam.unit}, {evaluation.primary} {data.outputUnit})
              </span>
            </div>

            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="h-auto w-full"
              role="img"
              aria-label={`Graph of ${data.outputLabel} versus ${xParam.label}. Current point: ${activeX} ${xParam.unit} gives ${evaluation.primary} ${data.outputUnit}.`}
            >
              {/* Horizontal grid lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padT + innerH * (1 - frac);
                const labelVal = (yMax * frac).toFixed(1);
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity="0.1"
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      fontSize="10"
                      fill="currentColor"
                      opacity="0.65"
                    >
                      {labelVal}
                    </text>
                  </g>
                );
              })}

              {/* Axes */}
              <line
                x1={padL}
                y1={padT}
                x2={padL}
                y2={chartH - padB}
                stroke="currentColor"
                strokeOpacity="0.3"
              />
              <line
                x1={padL}
                y1={chartH - padB}
                x2={chartW - padR}
                y2={chartH - padB}
                stroke="currentColor"
                strokeOpacity="0.3"
              />

              {/* Curve */}
              <polyline
                fill="none"
                stroke="#C9A227"
                strokeWidth="3"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={polylinePoints}
              />

              {/* Crosshairs & Active Point */}
              <line
                x1={activeDotX}
                y1={padT}
                x2={activeDotX}
                y2={chartH - padB}
                stroke="#1B7A4E"
                strokeDasharray="4 4"
                strokeOpacity="0.7"
              />
              <circle
                cx={activeDotX}
                cy={activeDotY}
                r="6.5"
                fill="#1B7A4E"
                stroke="#FFFFFF"
                strokeWidth="2"
              />

              {/* X-axis label */}
              <text
                x={padL + innerW / 2}
                y={chartH - 6}
                textAnchor="middle"
                fontSize="11"
                fontWeight="700"
                fill="currentColor"
                opacity="0.75"
              >
                {xParam.label} ({xParam.unit})
              </text>
            </svg>

            {data.sourceLabel && (
              <p className="mt-2 text-[11px] text-[rgb(var(--color-ink-500,92_102_112))]">
                Model: {data.sourceLabel}
              </p>
            )}
          </div>

          {/* Mobile/Tablet Table View */}
          {activeSubView === "table" && (
            <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 lg:hidden">
              <table className="w-full text-left font-mono-tabular text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-faint,rgba(10,10,10,0.1))]">
                    <th className="py-2 font-extrabold">
                      {xParam.symbol} ({xParam.unit})
                    </th>
                    <th className="py-2 font-extrabold">
                      {data.outputSymbol} ({data.outputUnit})
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {evaluation.series.filter((_, i) => i % 2 === 0).map((pt) => (
                    <tr key={pt.x} className="border-b border-[var(--border-faint,rgba(10,10,10,0.06))]">
                      <td className="py-1.5">{pt.x}</td>
                      <td className="py-1.5 font-bold">{pt.y}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Mobile/Tablet Formula View */}
          {activeSubView === "formula" && (
            <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 space-y-2 lg:hidden">
              <div className="rounded-2xl bg-[rgb(var(--surface-muted,242_242_242))] p-3 font-mono-tabular text-sm font-black">
                {data.formulaDisplay}
              </div>
              <p className="text-xs leading-relaxed text-[rgb(var(--color-ink-500,92_102_112))]">
                {data.formulaNotes}
              </p>
            </div>
          )}
        </div>

        {/* Desktop Right Rail: Formula Reference & Accessible Data Table */}
        <aside className="hidden space-y-3.5 lg:col-span-3 lg:block">
          <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] space-y-2.5">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-[#C9A227]" aria-hidden />
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                Formula Sheet
              </h3>
            </div>
            <div className="rounded-2xl bg-[rgb(var(--surface-muted,242_242_242))] p-3 font-mono-tabular text-sm font-black">
              {data.formulaDisplay}
            </div>
            <p className="text-xs leading-relaxed text-[rgb(var(--color-ink-500,92_102_112))]">
              {data.formulaNotes}
            </p>
          </div>

          <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)]">
            <div className="mb-2 flex items-center gap-2">
              <TableIcon className="h-4 w-4 text-[#C9A227]" aria-hidden />
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                Accessible Data Table
              </h3>
            </div>
            <table className="w-full text-left font-mono-tabular text-xs">
              <thead>
                <tr className="border-b border-[var(--border-faint,rgba(10,10,10,0.1))]">
                  <th className="py-1.5 font-extrabold">
                    {xParam.symbol} ({xParam.unit})
                  </th>
                  <th className="py-1.5 font-extrabold">
                    {data.outputSymbol} ({data.outputUnit})
                  </th>
                </tr>
              </thead>
              <tbody>
                {evaluation.series.filter((_, i) => i % 2 === 0).map((pt) => (
                  <tr
                    key={pt.x}
                    className="border-b border-[var(--border-faint,rgba(10,10,10,0.06))]"
                  >
                    <td className="py-1.5">{pt.x}</td>
                    <td className="py-1.5 font-bold">{pt.y}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </aside>
      </div>
    </section>
  );
};
