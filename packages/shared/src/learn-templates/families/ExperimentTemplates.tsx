"use client";

import React, { useState } from "react";
import { Check, CheckCircle2, Eye, FlaskConical, Minus, Plus, RotateCcw, Ruler } from "lucide-react";
import type { TemplateEvidenceEvent } from "../types.js";

// =============================================================================
// 21 — Predict and Reveal
// =============================================================================
export interface PredictAndRevealData {
  title: string;
  setup: string;
  choices: { id: string; label: string; isObservedOutcome: boolean }[];
  reviewedOutcome: string;
  explanation: string;
}

export const PredictAndReveal: React.FC<{
  data: PredictAndRevealData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-21", onEvidence }) => {
  const [prediction, setPrediction] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          <FlaskConical className="h-3.5 w-3.5" aria-hidden /> 21 · Predict & Reveal
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        <p className="text-sm leading-relaxed text-[rgb(var(--color-ink-500))]">{data.setup}</p>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="space-y-2.5 md:col-span-6">
          {data.choices.map((ch) => (
            <button
              key={ch.id}
              type="button"
              disabled={revealed}
              onClick={() => setPrediction(ch.id)}
              aria-pressed={prediction === ch.id}
              className={`w-full rounded-[18px] border p-4 text-left text-sm font-bold transition ${
                revealed && ch.isObservedOutcome
                  ? "border-[#1B7A4E] bg-[#1B7A4E]/15 text-[#1B7A4E]"
                  : prediction === ch.id
                    ? "border-[#C9A227] bg-[#C9A227]/12"
                    : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
              }`}
            >
              {ch.label}
            </button>
          ))}
          {!revealed && (
            <button
              type="button"
              disabled={!prediction}
              onClick={() => {
                setRevealed(true);
                onEvidence?.({
                  eventId: `${blockId}-reveal-${Date.now()}`,
                  attemptId: "local",
                  blockId,
                  templateId: "predict_and_reveal",
                  templateVersion: "1.0.0",
                  stage: "studied",
                  timestamp: new Date().toISOString(),
                  privacyScope: "learner_private",
                  payload: { prediction },
                });
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C9A227] text-xs font-extrabold text-[#0A0A0A] disabled:opacity-40"
            >
              <Eye className="h-4 w-4" aria-hidden />
              <span>Commit Prediction & Reveal Result</span>
            </button>
          )}
        </div>
        <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] md:col-span-6">
          {revealed ? (
            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase text-[#1B7A4E]">Reviewed Outcome</div>
              <p className="text-sm font-extrabold">{data.reviewedOutcome}</p>
              <p className="text-xs leading-relaxed text-[rgb(var(--color-ink-500))]">{data.explanation}</p>
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-[rgb(var(--color-ink-500))]">
              Choose your prediction first to unlock the reviewed empirical outcome and explanation.
            </p>
          )}
        </div>
      </div>
    </section>
  );
};

// =============================================================================
// 23 — Virtual Manipulatives
// =============================================================================
export interface VirtualManipulativesData {
  title: string;
  goalPrompt: string;
  targetValue: number;
  unitLabel: string;
  pieceValues: { id: string; label: string; value: number }[];
}

export const VirtualManipulatives: React.FC<{
  data: VirtualManipulativesData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-23", onEvidence }) => {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const total = data.pieceValues.reduce((sum, p) => sum + (counts[p.id] ?? 0) * p.value, 0);
  const roundedTotal = Number(total.toFixed(4));
  const matched = Math.abs(roundedTotal - data.targetValue) < 0.001;

  const adjust = (id: string, delta: number) => {
    setCounts((prev) => ({ ...prev, [id]: Math.max(0, Math.min(12, (prev[id] ?? 0) + delta)) }));
    onEvidence?.({
      eventId: `${blockId}-${Date.now()}`,
      attemptId: "local",
      blockId,
      templateId: "virtual_manipulatives",
      templateVersion: "1.0.0",
      stage: "interacted",
      timestamp: new Date().toISOString(),
      privacyScope: "learner_private",
      progressAnchor: id,
    });
  };

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
            23 · Virtual Manipulatives
          </span>
          <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
          <p className="text-sm text-[rgb(var(--color-ink-500))]">{data.goalPrompt}</p>
        </div>
        <button type="button" onClick={() => setCounts({})} className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--border-faint)] px-3.5 text-xs font-bold">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="space-y-2.5 md:col-span-5">
          {data.pieceValues.map((p) => (
            <div key={p.id} className="flex items-center justify-between rounded-[18px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5">
              <div>
                <div className="text-sm font-extrabold">{p.label}</div>
                <div className="font-mono-tabular text-xs text-[rgb(var(--color-ink-500))]">
                  {counts[p.id] ?? 0} placed
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => adjust(p.id, -1)} aria-label={`Remove ${p.label}`} className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint)]">
                  <Minus className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => adjust(p.id, 1)} aria-label={`Add ${p.label}`} className="flex h-9 w-9 items-center justify-center rounded-full bg-[#C9A227] text-[#0A0A0A]">
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className={`rounded-[24px] border p-5 shadow-[var(--shadow-card)] space-y-4 md:col-span-7 ${matched ? "border-[#1B7A4E] bg-[#1B7A4E]/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase text-[rgb(var(--color-ink-500))]">Workspace Tray</span>
            <span className="font-mono-tabular text-lg font-black text-[#C9A227]">
              {roundedTotal} / {data.targetValue} {data.unitLabel}
            </span>
          </div>
          <div className="flex min-h-[110px] flex-wrap items-center gap-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-4">
            {data.pieceValues.flatMap((p) =>
              Array.from({ length: counts[p.id] ?? 0 }, (_, idx) => (
                <span key={`${p.id}-${idx}`} className="rounded-xl bg-[#C9A227] px-3 py-2 font-mono-tabular text-xs font-black text-[#0A0A0A] shadow-sm">
                  {p.label}
                </span>
              )),
            )}
            {roundedTotal === 0 && (
              <span className="text-xs text-[rgb(var(--color-ink-500))]">Tap + on any piece to place it in the workspace.</span>
            )}
          </div>
          {matched && (
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#1B7A4E]">
              <CheckCircle2 className="h-4 w-4" /> Target matched ({data.targetValue} {data.unitLabel})!
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

// =============================================================================
// 24 — Measurement Lab
// =============================================================================
export interface MeasurementLabData {
  title: string;
  specimenLabel: string;
  unit: string;
  maxScale: number;
  actualReading: number;
  tolerance: number;
}

export const MeasurementLab: React.FC<{
  data: MeasurementLabData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-24", onEvidence }) => {
  const [reading, setReading] = useState("");
  const [checked, setChecked] = useState(false);
  const parsed = Number(reading);
  const correct = checked && reading.trim() !== "" && Number.isFinite(parsed) && Math.abs(parsed - data.actualReading) <= data.tolerance;
  const barWidthPct = Math.min(100, (data.actualReading / data.maxScale) * 100);

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          <Ruler className="h-3.5 w-3.5" aria-hidden /> 24 · Measurement Lab
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] space-y-5">
        <div className="space-y-2">
          <div className="text-xs font-bold text-[rgb(var(--color-ink-500))]">Specimen: {data.specimenLabel}</div>
          <div className="h-9 rounded-xl bg-[#1B7A4E]/80 text-white flex items-center px-3 text-xs font-extrabold" style={{ width: `${barWidthPct}%` }}>
            {data.specimenLabel}
          </div>
          {/* Calibrated ruler ticks */}
          <div className="relative h-12 rounded-xl border border-[var(--border-faint)] bg-[#EDE6D6] dark:bg-[#1E1C17] px-1">
            <div className="flex h-full items-end justify-between font-mono-tabular text-[10px] font-bold">
              {Array.from({ length: data.maxScale + 1 }, (_, i) => (
                <div key={i} className="flex flex-col items-center">
                  <span className="h-3 w-[1.5px] bg-current opacity-60" />
                  <span>{i}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="field-box flex-1 min-w-[180px] rounded-2xl border border-[var(--border-faint)] p-3">
            <input
              type="number"
              step="0.1"
              value={reading}
              onChange={(e) => {
                setReading(e.target.value);
                setChecked(false);
              }}
              placeholder={`Enter reading in ${data.unit}`}
              aria-label={`Measurement in ${data.unit}`}
              className="w-full font-mono-tabular text-sm font-bold outline-none"
            />
          </div>
          <span className="font-mono-tabular text-sm font-extrabold">{data.unit}</span>
          <button
            type="button"
            onClick={() => {
              setChecked(true);
              onEvidence?.({
                eventId: `${blockId}-measure-${Date.now()}`,
                attemptId: "local",
                blockId,
                templateId: "measurement_lab",
                templateVersion: "1.0.0",
                stage: "submitted",
                timestamp: new Date().toISOString(),
                privacyScope: "learner_private",
                payload: { reading: parsed, unit: data.unit },
              });
            }}
            className="min-h-[44px] rounded-2xl bg-[#C9A227] px-5 text-xs font-extrabold text-[#0A0A0A]"
          >
            Check Reading
          </button>
        </div>

        {checked && (
          <p className={`text-xs font-extrabold ${correct ? "text-[#1B7A4E]" : "text-rose-500"}`}>
            {correct
              ? `Accurate reading! (${data.actualReading} ${data.unit} ± ${data.tolerance} ${data.unit})`
              : `Check the scale carefully — expected around ${data.actualReading} ${data.unit}.`}
          </p>
        )}
      </div>
    </section>
  );
};

// =============================================================================
// 25 — Virtual Experiment Notebook
// =============================================================================
export interface VirtualExperimentNotebookData {
  title: string;
  procedureSteps: string[];
  preparedData: { day: string; observation: string; source: "prepared" }[];
}

export const VirtualExperimentNotebook: React.FC<{
  data: VirtualExperimentNotebookData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-25", onEvidence }) => {
  const [doneSteps, setDoneSteps] = useState<number[]>([]);
  const [conclusion, setConclusion] = useState("");
  const [logged, setLogged] = useState(false);

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          25 · Virtual Experiment Notebook · Prepared Illustrative Dataset
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 space-y-2 lg:col-span-4">
          <h3 className="text-xs font-extrabold uppercase text-[rgb(var(--color-ink-500))]">Procedure</h3>
          {data.procedureSteps.map((st, idx) => {
            const done = doneSteps.includes(idx);
            return (
              <button
                key={idx}
                type="button"
                onClick={() => setDoneSteps((p) => (p.includes(idx) ? p.filter((x) => x !== idx) : [...p, idx]))}
                className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left text-xs font-semibold ${done ? "border-[#1B7A4E] bg-[#1B7A4E]/10" : "border-[var(--border-faint)]"}`}
              >
                <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${done ? "border-[#1B7A4E] bg-[#1B7A4E] text-white" : "border-[var(--border-faint)]"}`}>
                  {done && <Check className="h-3.5 w-3.5" />}
                </span>
                <span>{st}</span>
              </button>
            );
          })}
        </div>

        <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 space-y-2 lg:col-span-4">
          <h3 className="text-xs font-extrabold uppercase text-[rgb(var(--color-ink-500))]">Prepared Observations</h3>
          {data.preparedData.map((d, i) => (
            <div key={i} className="rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-xs space-y-0.5">
              <div className="flex items-center justify-between font-extrabold">
                <span>{d.day}</span>
                <span className="text-[10px] uppercase opacity-70">Prepared data</span>
              </div>
              <p>{d.observation}</p>
            </div>
          ))}
        </div>

        <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 space-y-3 lg:col-span-4">
          <label htmlFor={`${blockId}-conc`} className="block text-xs font-extrabold uppercase text-[rgb(var(--color-ink-500))]">
            Your Conclusion
          </label>
          <div className="field-box rounded-2xl border border-[var(--border-faint)] p-3">
            <textarea
              id={`${blockId}-conc`}
              rows={4}
              value={conclusion}
              onChange={(e) => setConclusion(e.target.value)}
              placeholder="Summarize what the prepared observations show..."
              className="w-full resize-none text-xs leading-relaxed outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setLogged(true);
              onEvidence?.({
                eventId: `${blockId}-log-${Date.now()}`,
                attemptId: "local",
                blockId,
                templateId: "virtual_experiment_notebook",
                templateVersion: "1.0.0",
                stage: "submitted",
                timestamp: new Date().toISOString(),
                privacyScope: "learner_private",
              });
            }}
            className="min-h-[42px] w-full rounded-2xl bg-[#C9A227] text-xs font-extrabold text-[#0A0A0A]"
          >
            {logged ? "Notebook Entry Saved" : "Save Notebook Entry"}
          </button>
        </div>
      </div>
    </section>
  );
};
