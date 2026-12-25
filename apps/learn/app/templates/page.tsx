"use client";

import React, { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import {
  AUDIENCE_STAGE_TAGS,
  BranchingScenario,
  COLD_CHAIN_SCENARIO_FIXTURE,
  DYNAMIC_QUIZ_FORMAL_FIXTURE,
  DYNAMIC_QUIZ_PRACTICE_FIXTURE,
  DynamicQuizPlayer,
  ExplorerMap,
  NARRATED_NAPOLEON_FIXTURE,
  OHMS_LAW_FIXTURE,
  PlayableNarratedLesson,
  TEMPLATE_FAMILIES,
  TEMPLATE_REGISTRY,
  UGANDA_MAP_FIXTURE,
  VariableExplorer,
  type TemplateEvidenceEvent,
} from "@peebee/shared/learn-templates";

type PreviewTab =
  | "01_narrated"
  | "06_map"
  | "22_variable"
  | "31_scenario"
  | "36_quiz_practice"
  | "38_quiz_formal"
  | "registry";

const TABS: { id: PreviewTab; label: string }[] = [
  { id: "01_narrated", label: "01 Narrated Lesson" },
  { id: "06_map", label: "06 Explorer Map" },
  { id: "22_variable", label: "22 Variable Explorer" },
  { id: "31_scenario", label: "31 Branching Scenario" },
  { id: "36_quiz_practice", label: "36 Dynamic Quiz (Practice)" },
  { id: "38_quiz_formal", label: "38 Exam Simulator (Formal)" },
  { id: "registry", label: "40-Template Registry" },
];

export default function AdaptiveTemplatesLabPage() {
  const [activeTab, setActiveTab] = useState<PreviewTab>("01_narrated");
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

  const handleEvidence = (ev: TemplateEvidenceEvent) => {
    setEvents((prev) => [ev, ...prev].slice(0, 12));
  };

  const toggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", next ? "dark" : "light");
    }
  };

  const releasedCount = TEMPLATE_REGISTRY.filter((t) => t.releaseStatus === "released").length;

  return (
    <main className="mx-auto min-h-screen w-full max-w-[1280px] px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Adaptive Lesson Templates</h1>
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

      {/* Shared Peebee .filter-bar */}
      <div className="mb-6">
        <div className="filter-bar" role="tablist" aria-label="Phase 1 template previews">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Renderer Surface */}
      <div className="space-y-6">
        {activeTab === "01_narrated" && (
          <PlayableNarratedLesson
            data={NARRATED_NAPOLEON_FIXTURE}
            blockId="preview-narrated-01"
            onEvidence={handleEvidence}
          />
        )}

        {activeTab === "06_map" && (
          <ExplorerMap
            data={UGANDA_MAP_FIXTURE}
            blockId="preview-map-06"
            onEvidence={handleEvidence}
          />
        )}

        {activeTab === "22_variable" && (
          <VariableExplorer
            data={OHMS_LAW_FIXTURE}
            blockId="preview-variable-22"
            onEvidence={handleEvidence}
          />
        )}

        {activeTab === "31_scenario" && (
          <BranchingScenario
            data={COLD_CHAIN_SCENARIO_FIXTURE}
            blockId="preview-scenario-31"
            onEvidence={handleEvidence}
          />
        )}

        {activeTab === "36_quiz_practice" && (
          <DynamicQuizPlayer
            key="practice"
            data={DYNAMIC_QUIZ_PRACTICE_FIXTURE}
            blockId="preview-quiz-36"
            onEvidence={handleEvidence}
          />
        )}

        {activeTab === "38_quiz_formal" && (
          <DynamicQuizPlayer
            key="formal"
            data={DYNAMIC_QUIZ_FORMAL_FIXTURE}
            blockId="preview-quiz-38"
            onEvidence={handleEvidence}
          />
        )}

        {activeTab === "registry" && (
          <section className="space-y-4">
            <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-extrabold">
                  40 Templates · 8 Learning-Purpose Families · {releasedCount} Released & AI-Selectable
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {AUDIENCE_STAGE_TAGS.map((tag) => (
                    <span
                      key={tag.id}
                      className="rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-0.5 text-[11px] font-bold"
                    >
                      {tag.shortCode} = {tag.label}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {TEMPLATE_FAMILIES.map((fam) => {
                const members = TEMPLATE_REGISTRY.filter((t) => t.family === fam.id);
                return (
                  <div
                    key={fam.id}
                    className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-2.5"
                  >
                    <div>
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
                        Family {fam.code}
                      </span>
                      <h2 className="text-base font-extrabold">{fam.label}</h2>
                      <p className="text-xs text-[rgb(var(--color-ink-500))]">{fam.description}</p>
                    </div>
                    <ul className="space-y-1.5">
                      {members.map((tpl) => (
                        <li
                          key={tpl.templateId}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[rgb(var(--surface-muted))] px-3 py-2 text-xs"
                        >
                          <span className="font-bold">
                            {tpl.number} {tpl.label}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                              tpl.releaseStatus === "released"
                                ? "bg-[#1B7A4E]/15 text-[#1B7A4E]"
                                : "bg-black/10 text-[rgb(var(--color-ink-500))] dark:bg-white/10"
                            }`}
                          >
                            {tpl.releaseStatus}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Minimal Privacy-Aware Evidence Stream */}
        <aside className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)]">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500))]">
              Live Semantic Evidence Log ({events.length})
            </h3>
            <span className="text-[11px] text-[rgb(var(--color-ink-500))]">
              Minimal privacy-aware events · No pixel coordinates · No raw audio
            </span>
          </div>
          {events.length === 0 ? (
            <p className="text-xs text-[rgb(var(--color-ink-500))]">
              Interact with any template above to observe emitted semantic evidence events.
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
