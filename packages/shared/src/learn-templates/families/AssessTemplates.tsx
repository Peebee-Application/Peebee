"use client";

import React, { useState } from "react";
import { Award, CheckCircle2, FolderArchive, ShieldCheck } from "lucide-react";
import type { TemplateEvidenceEvent } from "../types.js";

// =============================================================================
// 39 — Practical Assessment
// =============================================================================
export interface PracticalAssessmentData {
  title: string;
  taskPrompt: string;
  rubric: { id: string; criterion: string; maxPoints: number; standard: string }[];
}

export const PracticalAssessment: React.FC<{
  data: PracticalAssessmentData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-39", onEvidence }) => {
  const [consent, setConsent] = useState(false);
  const [evidenceSummary, setEvidenceSummary] = useState("");
  const [submitted, setSubmitted] = useState(false);

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          <Award className="h-3.5 w-3.5" aria-hidden /> 39 · Practical Assessment · Examiner Reviewed
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        <p className="text-sm text-[rgb(var(--color-ink-500))]">{data.taskPrompt}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-2.5 lg:col-span-6">
          <h3 className="text-xs font-extrabold uppercase text-[rgb(var(--color-ink-500))]">Examiner Rubric</h3>
          {data.rubric.map((r) => (
            <div key={r.id} className="rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-xs space-y-1">
              <div className="flex items-center justify-between font-extrabold">
                <span>{r.criterion}</span>
                <span className="font-mono-tabular text-[#9A7815] dark:text-[#E0B93D]">{r.maxPoints} pts</span>
              </div>
              <p className="text-[rgb(var(--color-ink-500))]">{r.standard}</p>
            </div>
          ))}
        </div>

        <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-3 lg:col-span-6">
          <div className="flex items-center gap-2 text-xs font-extrabold text-[#1B7A4E]">
            <ShieldCheck className="h-4 w-4" aria-hidden />
            <span>Human examiner review required · No automatic credential</span>
          </div>
          <div className="field-box rounded-2xl border border-[var(--border-faint)] p-3">
            <textarea
              rows={4}
              value={evidenceSummary}
              onChange={(e) => setEvidenceSummary(e.target.value)}
              placeholder="Describe your practical demonstration steps and observed result for your examiner..."
              className="w-full resize-none text-xs leading-relaxed outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setConsent((c) => !c)}
            aria-pressed={consent}
            className="flex w-full items-start gap-2.5 rounded-xl border border-[var(--border-faint)] p-3 text-left text-xs font-semibold"
          >
            <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${consent ? "border-[#1B7A4E] bg-[#1B7A4E] text-white" : "border-[var(--border-faint)]"}`}>
              {consent ? "✓" : ""}
            </span>
            <span>I consent to share this practical evidence only with my assigned educator/examiner.</span>
          </button>
          <button
            type="button"
            disabled={!consent || !evidenceSummary.trim()}
            onClick={() => {
              setSubmitted(true);
              onEvidence?.({
                eventId: `${blockId}-practical-${Date.now()}`,
                attemptId: "local",
                blockId,
                templateId: "practical_assessment",
                templateVersion: "1.0.0",
                stage: "submitted",
                timestamp: new Date().toISOString(),
                privacyScope: "school_official",
              });
            }}
            className="min-h-[44px] w-full rounded-2xl bg-[#C9A227] text-xs font-extrabold text-[#0A0A0A] disabled:opacity-40"
          >
            {submitted ? "Submitted for Examiner Review" : "Submit Practical Evidence"}
          </button>
        </div>
      </div>
    </section>
  );
};

// =============================================================================
// 40 — Portfolio Assessment
// =============================================================================
export interface PortfolioAssessmentData {
  title: string;
  termLabel: string;
  artifacts: { id: string; title: string; version: string; date: string; status: "draft" | "submitted" | "reviewed"; summary: string }[];
}

export const PortfolioAssessment: React.FC<{
  data: PortfolioAssessmentData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-40", onEvidence }) => {
  const [selectedId, setSelectedId] = useState(data.artifacts[0]?.id ?? "");
  const [reflection, setReflection] = useState("");
  const [saved, setSaved] = useState(false);
  const active = data.artifacts.find((a) => a.id === selectedId) ?? data.artifacts[0];

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          <FolderArchive className="h-3.5 w-3.5" aria-hidden /> 40 · Portfolio Assessment · {data.termLabel}
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-2.5 lg:col-span-6">
          {data.artifacts.map((art) => (
            <button
              key={art.id}
              type="button"
              onClick={() => setSelectedId(art.id)}
              className={`w-full rounded-[20px] border p-4 text-left transition ${
                art.id === active?.id ? "border-[#C9A227] bg-[#C9A227]/12" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-extrabold">{art.title}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${art.status === "reviewed" ? "bg-[#1B7A4E]/15 text-[#1B7A4E]" : "bg-[rgb(var(--surface-muted))]"}`}>
                  {art.status} · {art.version}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-[rgb(var(--color-ink-500))]">{art.date}</div>
            </button>
          ))}
        </div>

        {active && (
          <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] space-y-3 lg:col-span-6">
            <div className="flex items-center justify-between text-xs">
              <span className="font-extrabold text-[#9A7815] dark:text-[#E0B93D]">{active.version} · {active.date}</span>
              <span className="inline-flex items-center gap-1 font-bold text-[#1B7A4E]">
                <CheckCircle2 className="h-3.5 w-3.5" /> Scoped portfolio artifact
              </span>
            </div>
            <h3 className="text-base font-extrabold">{active.title}</h3>
            <p className="text-sm leading-relaxed">{active.summary}</p>
            <div className="field-box rounded-2xl border border-[var(--border-faint)] p-3">
              <textarea
                rows={3}
                value={reflection}
                onChange={(e) => setReflection(e.target.value)}
                placeholder="Add your growth reflection for this portfolio item..."
                className="w-full resize-none text-xs leading-relaxed outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setSaved(true);
                onEvidence?.({
                  eventId: `${blockId}-portfolio-${Date.now()}`,
                  attemptId: "local",
                  blockId,
                  templateId: "portfolio_assessment",
                  templateVersion: "1.0.0",
                  stage: "submitted",
                  timestamp: new Date().toISOString(),
                  privacyScope: "school_official",
                  progressAnchor: active.id,
                });
              }}
              className="min-h-[42px] w-full rounded-2xl bg-[#C9A227] text-xs font-extrabold text-[#0A0A0A]"
            >
              {saved ? "Portfolio Reflection Saved" : "Save Portfolio Reflection"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
