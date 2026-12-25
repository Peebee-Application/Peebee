"use client";

import React, { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import {
  AUDIENCE_STAGE_TAGS,
  AdaptiveTemplateRenderer,
  TEMPLATE_FAMILIES,
  TEMPLATE_REGISTRY,
  getTemplatesByFamily,
  type AdaptiveTemplateId,
  type TemplateEvidenceEvent,
  type TemplateFamilyId,
} from "@peebee/shared/learn-templates";

export default function AdaptiveTemplatesLabPage() {
  const [selectedFamily, setSelectedFamily] = useState<TemplateFamilyId>("general");
  const [selectedTemplateId, setSelectedTemplateId] = useState<AdaptiveTemplateId>("playable_narrated_lesson");
  const [darkMode, setDarkMode] = useState(false);
  const [events, setEvents] = useState<TemplateEvidenceEvent[]>([]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const attr = document.documentElement.getAttribute("data-theme");
    const isDark =
      attr === "dark" ||
      (attr !== "light" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
    setDarkMode(isDark);
  }, []);

  const familyTemplates = getTemplatesByFamily(selectedFamily);
  const activeDef =
    TEMPLATE_REGISTRY.find((t) => t.templateId === selectedTemplateId) ?? familyTemplates[0];

  const handleSelectFamily = (famId: TemplateFamilyId) => {
    setSelectedFamily(famId);
    const first = getTemplatesByFamily(famId)[0];
    if (first) setSelectedTemplateId(first.templateId);
  };

  const toggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", next ? "dark" : "light");
    }
  };

  const handleEvidence = (ev: TemplateEvidenceEvent) => {
    setEvents((prev) => [ev, ...prev].slice(0, 12));
  };

  const releasedCount = TEMPLATE_REGISTRY.filter((t) => t.releaseStatus === "released").length;
  const betaCount = TEMPLATE_REGISTRY.filter((t) => t.releaseStatus === "beta").length;

  return (
    <main className="mx-auto min-h-screen w-full max-w-[1280px] px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Adaptive Lesson Templates</h1>
          <p className="mt-1 text-xs font-semibold text-[rgb(var(--color-ink-500))]">
            40 interactive templates · 8 families · {releasedCount} Released (AI-selectable) · {betaCount} Beta (awaiting Admin approval)
          </p>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          aria-pressed={darkMode}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 text-xs font-extrabold shadow-[var(--shadow-card)]"
        >
          {darkMode ? <Sun className="h-4 w-4 text-[#C9A227]" /> : <Moon className="h-4 w-4" />}
          <span>{darkMode ? "Light Mode" : "Dark Mode"}</span>
        </button>
      </div>

      {/* Family Filter Bar (.filter-bar standard) */}
      <div className="mb-3">
        <div className="filter-bar" role="tablist" aria-label="Learning-purpose families">
          {TEMPLATE_FAMILIES.map((fam) => (
            <button
              key={fam.id}
              type="button"
              role="tab"
              aria-selected={selectedFamily === fam.id}
              onClick={() => handleSelectFamily(fam.id)}
            >
              {fam.code}. {fam.label}
            </button>
          ))}
        </div>
      </div>

      {/* 5 Templates in Selected Family (.filter-bar standard) */}
      <div className="mb-6">
        <div className="filter-bar" role="tablist" aria-label="Templates in selected family">
          {familyTemplates.map((tpl) => (
            <button
              key={tpl.templateId}
              type="button"
              role="tab"
              aria-selected={activeDef?.templateId === tpl.templateId}
              onClick={() => setSelectedTemplateId(tpl.templateId)}
            >
              {tpl.number} {tpl.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active Template Metadata Strip */}
      {activeDef && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 py-3 text-xs shadow-[var(--shadow-card)]">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-extrabold">
                #{activeDef.number} {activeDef.label}
              </span>
              <span className="font-mono-tabular text-[11px] opacity-70">v{activeDef.version}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                  activeDef.releaseStatus === "released"
                    ? "bg-[#1B7A4E]/15 text-[#1B7A4E]"
                    : "bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]"
                }`}
              >
                {activeDef.releaseStatus}
              </span>
            </div>
            <p className="text-[rgb(var(--color-ink-500))]">{activeDef.learningPurpose}</p>
          </div>
          <div className="flex flex-wrap gap-1">
            {activeDef.stages.map((st) => {
              const tag = AUDIENCE_STAGE_TAGS.find((t) => t.id === st);
              return (
                <span
                  key={st}
                  className="rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-0.5 text-[10px] font-extrabold"
                >
                  {tag?.shortCode} · {tag?.label}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Live Renderer Surface */}
      <div className="space-y-6">
        {activeDef && (
          <AdaptiveTemplateRenderer
            key={activeDef.templateId}
            templateId={activeDef.templateId}
            blockId={`preview-${activeDef.number}`}
            onEvidence={handleEvidence}
          />
        )}

        {/* Minimal Privacy-Aware Evidence Stream */}
        <aside className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)]">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500))]">
              Live Semantic Evidence Log ({events.length})
            </h3>
            <span className="text-[11px] text-[rgb(var(--color-ink-500))]">
              Privacy scope: {activeDef?.evidencePolicy.privacyScope ?? "learner_private"} · No pixel coordinates · No raw audio
            </span>
          </div>
          {events.length === 0 ? (
            <p className="text-xs text-[rgb(var(--color-ink-500))]">
              Interact with any of the 40 templates above to observe emitted semantic evidence events.
            </p>
          ) : (
            <div className="max-h-40 space-y-1.5 overflow-y-auto font-mono-tabular text-[11px]">
              {events.map((ev) => (
                <div
                  key={ev.eventId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[rgb(var(--surface-muted))] px-3 py-1.5"
                >
                  <span>
                    <strong>{ev.templateId}</strong> · {ev.stage} ({ev.privacyScope})
                  </span>
                  <span className="opacity-70">{ev.progressAnchor ?? "—"}</span>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
