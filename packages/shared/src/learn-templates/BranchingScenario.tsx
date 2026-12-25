"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  History,
  Info,
  RotateCcw,
  Undo2,
} from "lucide-react";
import type {
  BranchingScenarioData,
  ScenarioChoice,
  ScenarioNode,
  TemplateEvidenceEvent,
} from "./types.js";

export interface BranchingScenarioProps {
  data: BranchingScenarioData;
  blockId?: string;
  attemptId?: string;
  onEvidence?: (event: TemplateEvidenceEvent) => void;
}

interface PathEntry {
  nodeId: string;
  nodeTitle: string;
  choiceId: string;
  choiceLabel: string;
  consequence: string;
  quality: ScenarioChoice["quality"];
  deltas?: Record<string, number>;
}

export const BranchingScenario: React.FC<BranchingScenarioProps> = ({
  data,
  blockId = "block-scenario-31",
  attemptId = "local-attempt",
  onEvidence,
}) => {
  const [currentNodeId, setCurrentNodeId] = useState<string>(data.startNodeId);
  const [pendingChoice, setPendingChoice] = useState<ScenarioChoice | null>(null);
  const [history, setHistory] = useState<PathEntry[]>([]);
  const [rationale, setRationale] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const nodeMap = useMemo(
    () => new Map<string, ScenarioNode>(data.nodes.map((n) => [n.id, n])),
    [data.nodes],
  );
  const currentNode = nodeMap.get(currentNodeId) ?? data.nodes[0];

  // Compute metrics deterministically from initial values + history + pending choice
  const currentMetrics = useMemo(() => {
    const metrics = data.metrics ?? [];
    return metrics.map((m) => {
      let val = m.initial;
      for (const step of history) {
        val += step.deltas?.[m.id] ?? 0;
      }
      if (pendingChoice?.metricDeltas?.[m.id]) {
        val += pendingChoice.metricDeltas[m.id];
      }
      const clamped = Math.max(m.min, Math.min(m.max, val));
      const pct = Math.round(((clamped - m.min) / Math.max(1, m.max - m.min)) * 100);
      return { ...m, value: clamped, pct };
    });
  }, [data.metrics, history, pendingChoice]);

  const emitEvidence = useCallback(
    (stage: TemplateEvidenceEvent["stage"], payload?: Record<string, unknown>) => {
      onEvidence?.({
        eventId: `${blockId}-${stage}-${Date.now()}`,
        attemptId,
        blockId,
        templateId: "branching_scenario",
        templateVersion: "1.0.0",
        stage,
        timestamp: new Date().toISOString(),
        privacyScope: "learner_private",
        progressAnchor: currentNode?.id,
        payload,
      });
    },
    [attemptId, blockId, currentNode?.id, onEvidence],
  );

  useEffect(() => {
    emitEvidence("visited", { startNodeId: data.startNodeId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blockId]);

  const handleSelectChoice = (choice: ScenarioChoice) => {
    setPendingChoice(choice);
    emitEvidence("interacted", {
      action: "select_choice",
      nodeId: currentNode?.id,
      choiceId: choice.id,
      quality: choice.quality,
    });
  };

  const handleContinue = () => {
    if (!pendingChoice || !currentNode) return;
    const entry: PathEntry = {
      nodeId: currentNode.id,
      nodeTitle: currentNode.title,
      choiceId: pendingChoice.id,
      choiceLabel: pendingChoice.label,
      consequence: pendingChoice.consequence,
      quality: pendingChoice.quality,
      deltas: pendingChoice.metricDeltas,
    };
    setHistory((prev) => [...prev, entry]);
    setCurrentNodeId(pendingChoice.nextNodeId);
    setPendingChoice(null);
  };

  const handleStepBack = () => {
    if (pendingChoice) {
      setPendingChoice(null);
      return;
    }
    if (history.length === 0) return;
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setCurrentNodeId(last.nodeId);
    setSubmitted(false);
  };

  const handleRestart = () => {
    setCurrentNodeId(data.startNodeId);
    setPendingChoice(null);
    setHistory([]);
    setSubmitted(false);
  };

  const handleSubmitDebrief = () => {
    setSubmitted(true);
    emitEvidence("submitted", {
      pathIds: [...history.map((h) => h.choiceId)],
      endingNodeId: currentNode?.id,
      hasRationale: Boolean(rationale.trim()),
    });
  };

  const qualityBadge = (quality: ScenarioChoice["quality"]) => {
    if (quality === "optimal") {
      return "border-[#1B7A4E]/40 bg-[#1B7A4E]/15 text-[#1B7A4E]";
    }
    if (quality === "risky") {
      return "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-400";
    }
    return "border-[#C9A227]/50 bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]";
  };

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
              31 · Branching Scenario
            </span>
            <span className="text-xs font-semibold text-[rgb(var(--color-ink-500,92_102_112))]">
              {data.roleLabel}
            </span>
          </div>
          <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">{data.title}</h2>
          {data.subtitle && (
            <p className="max-w-2xl text-sm leading-relaxed text-[rgb(var(--color-ink-500,92_102_112))]">
              {data.subtitle}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleStepBack}
            disabled={history.length === 0 && !pendingChoice}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-card,255_255_255))] px-3.5 text-xs font-bold disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden />
            <span>Back</span>
          </button>
          <button
            type="button"
            onClick={handleRestart}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-card,255_255_255))] px-3.5 text-xs font-bold"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            <span>Replay</span>
          </button>
        </div>
      </div>

      {/* Adaptive 3-breakpoint composition:
          - Phone: Metrics strip + Active Scenario + Choices + History below
          - Tablet (md): Active Scenario (7 cols) + Impact & Trail (5 cols)
          - Desktop (lg): 3-column [Decision Trail | Active Scenario | Impact Metrics & Rationale] */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-start">
        {/* Desktop Left Rail: Decision Trail */}
        <aside
          aria-label="Decision history"
          className="hidden rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] lg:col-span-3 lg:block"
        >
          <div className="mb-3 flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-[#C9A227]" aria-hidden />
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
              Decision Path ({history.length})
            </h3>
          </div>
          {history.length === 0 ? (
            <p className="text-xs leading-relaxed text-[rgb(var(--color-ink-500,92_102_112))]">
              Your decisions and their consequences will appear here as you navigate the scenario.
            </p>
          ) : (
            <ol className="space-y-2.5">
              {history.map((item, idx) => (
                <li
                  key={`${item.nodeId}-${idx}`}
                  className="rounded-2xl bg-[rgb(var(--surface-muted,242_242_242))] p-3 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold">Step {idx + 1}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${qualityBadge(item.quality)}`}>
                      {item.quality}
                    </span>
                  </div>
                  <p className="font-semibold leading-snug">{item.choiceLabel}</p>
                  <p className="text-[11px] text-[rgb(var(--color-ink-500,92_102_112))]">
                    {item.consequence}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </aside>

        {/* Center: Active Scenario Panel */}
        <div className="space-y-3.5 md:col-span-7 lg:col-span-6">
          {currentNode && (
            <div className="rounded-[24px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-5 shadow-[var(--shadow-card)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[rgb(var(--surface-muted,242_242_242))] px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider">
                  {currentNode.isEnding ? "Scenario Debrief" : `Decision Point ${history.length + 1}`}
                </span>
                {currentNode.roleCue && (
                  <span className="text-xs font-bold text-[#9A7815] dark:text-[#E0B93D]">
                    {currentNode.roleCue}
                  </span>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-lg font-extrabold leading-snug">{currentNode.title}</h3>
                <p className="text-sm leading-relaxed">{currentNode.situation}</p>
              </div>

              {currentNode.evidenceNote && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#C9A227]/35 bg-[#C9A227]/10 p-3.5 text-xs leading-relaxed">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#9A7815] dark:text-[#E0B93D]" aria-hidden />
                  <div>
                    <span className="font-extrabold">Live Evidence: </span>
                    <span>{currentNode.evidenceNote}</span>
                  </div>
                </div>
              )}

              {/* Choices */}
              {!currentNode.isEnding && currentNode.choices && (
                <div className="space-y-2.5 pt-1">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                    Choose your response
                  </p>
                  {currentNode.choices.map((choice) => {
                    const selected = pendingChoice?.id === choice.id;
                    return (
                      <button
                        key={choice.id}
                        type="button"
                        onClick={() => handleSelectChoice(choice)}
                        aria-pressed={selected}
                        className={`w-full rounded-[20px] border p-4 text-left transition ${
                          selected
                            ? "border-[#C9A227] bg-[#C9A227]/12 ring-2 ring-[#C9A227]/40"
                            : "border-[var(--border-faint,rgba(10,10,10,0.1))] hover:border-[#C9A227]"
                        }`}
                      >
                        <div className="text-sm font-bold leading-snug">{choice.label}</div>
                        {choice.detail && (
                          <p className="mt-1 text-xs text-[rgb(var(--color-ink-500,92_102_112))]">
                            {choice.detail}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Consequence Reveal Banner */}
              {pendingChoice && (
                <div className="rounded-[20px] border border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-muted,242_242_242))] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold uppercase ${qualityBadge(pendingChoice.quality)}`}>
                      {pendingChoice.quality === "optimal" ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      )}
                      {pendingChoice.quality === "optimal"
                        ? "Strong choice"
                        : pendingChoice.quality === "risky"
                          ? "High-risk choice"
                          : "Trade-off choice"}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed">{pendingChoice.consequence}</p>
                  <button
                    type="button"
                    onClick={handleContinue}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C9A227] px-5 text-sm font-extrabold text-[#0A0A0A] shadow-sm transition active:scale-[0.99]"
                  >
                    <span>Continue to Next Step</span>
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              )}

              {/* Ending Summary & Optional Rationale Submission */}
              {currentNode.isEnding && (
                <div
                  className={`rounded-[20px] border p-4 space-y-3 ${
                    currentNode.endingTone === "strong"
                      ? "border-[#1B7A4E]/45 bg-[#1B7A4E]/12"
                      : currentNode.endingTone === "needs_review"
                        ? "border-rose-500/45 bg-rose-500/10"
                        : "border-[#C9A227]/50 bg-[#C9A227]/12"
                  }`}
                >
                  <p className="text-sm font-bold leading-relaxed">{currentNode.endingSummary}</p>

                  <div className="space-y-1.5">
                    <label
                      htmlFor={`${blockId}-rationale`}
                      className="block text-xs font-extrabold uppercase tracking-wider"
                    >
                      Optional Reflection (Why did you take this path?)
                    </label>
                    <div className="field-box rounded-2xl border border-[var(--border-faint,rgba(10,10,10,0.12))] p-3">
                      <textarea
                        id={`${blockId}-rationale`}
                        rows={3}
                        value={rationale}
                        onChange={(e) => setRationale(e.target.value)}
                        placeholder="Summarize the key principle you applied..."
                        className="w-full resize-none text-xs leading-relaxed outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSubmitDebrief}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#C9A227] px-4 text-sm font-extrabold text-[#0A0A0A]"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden />
                      <span>{submitted ? "Path & Reflection Saved" : "Save Scenario Debrief"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRestart}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-faint,rgba(10,10,10,0.15))] bg-[rgb(var(--surface-card,255_255_255))] px-4 text-xs font-extrabold"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                      <span>Try Another Path</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right / Secondary Column: Impact Metrics & Mobile/Tablet Trail */}
        <aside className="space-y-3.5 md:col-span-5 lg:col-span-3">
          {currentMetrics.length > 0 && (
            <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                Impact Indicators
              </h3>
              {currentMetrics.map((m) => (
                <div key={m.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span>{m.label}</span>
                    <span className="font-mono-tabular">
                      {m.value}/{m.max}
                    </span>
                  </div>
                  <div
                    className="h-2.5 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted,242_242_242))]"
                    role="progressbar"
                    aria-label={m.label}
                    aria-valuenow={m.value}
                    aria-valuemin={m.min}
                    aria-valuemax={m.max}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        m.pct >= 70
                          ? "bg-[#1B7A4E]"
                          : m.pct >= 45
                            ? "bg-[#C9A227]"
                            : "bg-rose-500"
                      }`}
                      style={{ width: `${m.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Mobile & Tablet Decision History */}
          {history.length > 0 && (
            <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] space-y-2.5 lg:hidden">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[#C9A227]" aria-hidden />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                  Your Path ({history.length})
                </h3>
              </div>
              <ol className="space-y-2">
                {history.map((item, idx) => (
                  <li
                    key={`${item.nodeId}-m-${idx}`}
                    className="rounded-xl bg-[rgb(var(--surface-muted,242_242_242))] p-2.5 text-xs"
                  >
                    <div className="font-bold">
                      {idx + 1}. {item.choiceLabel}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
};
