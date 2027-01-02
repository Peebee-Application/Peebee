"use client";

import { useState, type ReactNode } from "react";
import { BookOpen, Film, Sparkles } from "lucide-react";
import type { CourseStudioAdapter, StudioExtraTab } from "./types";
import { VideoToCourseComposer } from "./VideoToCourseComposer";

/**
 * Single shared Course Creation Studio shell rendered inside both:
 * - Provider Workspace (apps/learn/app/create) — outer shell preserved as-is
 * - Admin Workspace (apps/admin/app/course-studio) — SettingsPageShell preserved as-is
 *
 * Matches the Peebee Learn Course Studio parity mockups:
 * - Light mode: obsidian active mode pill with gold icon & label
 * - Dark mode: solid gold active mode pill with obsidian ink
 * - Mobile: 3-up icon-stacked pill tabs
 */
export function CourseCreationStudio({
  adapter,
  promptTab,
  draftsTab,
  promptLabel = "From Prompt",
  videoLabel = "From Videos",
  draftsLabel = "Drafts & Courses",
  initialTab = "prompt",
  activeTab: controlledTab,
  onTabChange,
  extraTabs = [],
  settingsHref,
  headerAction,
  onCourseDraftReady,
}: {
  adapter: CourseStudioAdapter;
  promptTab: ReactNode;
  draftsTab?: ReactNode;
  promptLabel?: string;
  videoLabel?: string;
  draftsLabel?: string;
  initialTab?: string;
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  extraTabs?: StudioExtraTab[];
  settingsHref?: string;
  headerAction?: ReactNode;
  onCourseDraftReady?: (courseId: string) => void;
}) {
  const [internalTab, setInternalTab] = useState<string>(initialTab);
  const currentTab = controlledTab ?? internalTab;

  const setTab = (id: string) => {
    if (onTabChange) onTabChange(id);
    else setInternalTab(id);
  };

  const primaryTabs: Array<{
    id: string;
    label: string;
    icon: typeof Sparkles;
  }> = [
    { id: "prompt", label: promptLabel, icon: Sparkles },
    { id: "video", label: videoLabel, icon: Film },
    ...(draftsTab
      ? [{ id: "courses", label: draftsLabel, icon: BookOpen }]
      : []),
  ];

  // Legacy extraTabs that are not rendered inside Drafts & Courses
  const topExtraTabs = draftsTab
    ? []
    : extraTabs;
  const activeExtra = extraTabs.find((t) => t.id === currentTab);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-gold">
            Peebee Learn
          </p>
          <h1 className="text-2xl font-black tracking-tight text-ink sm:text-[26px]">
            Course Studio
          </h1>
        </div>
        {headerAction && <div className="shrink-0">{headerAction}</div>}
      </div>

      {/* Primary 3-up segmented mode switcher matching Light (obsidian active) / Dark (gold active) mockups */}
      <div
        role="tablist"
        aria-label="Course Studio modes"
        className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-sm"
      >
        {primaryTabs.map((tab) => {
          const Icon = tab.icon;
          const active = currentTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(tab.id)}
              className={`inline-flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-center text-[11px] font-extrabold transition sm:min-h-[46px] sm:flex-row sm:gap-2 sm:px-4 sm:text-sm ${
                active
                  ? "bg-[#0A0A0A] text-[#E6C554] shadow-sm dark:bg-gold dark:text-[#0A0A0A]"
                  : "text-ink-500 hover:bg-[rgb(var(--surface-muted))] hover:text-ink"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
        {topExtraTabs.map((tab) => {
          const active = currentTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(tab.id)}
              className={`inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition sm:text-sm ${
                active
                  ? "bg-[#0A0A0A] text-[#E6C554] shadow-sm dark:bg-gold dark:text-[#0A0A0A]"
                  : "text-ink-500 hover:bg-[rgb(var(--surface-muted))] hover:text-ink"
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className="rounded-full bg-gold/20 px-1.5 py-0.5 text-[10px] font-bold text-gold">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {currentTab === "prompt" && promptTab}
      {currentTab === "video" && (
        <VideoToCourseComposer
          adapter={adapter}
          settingsHref={settingsHref}
          onCancel={() => setTab("prompt")}
          onCourseDraftReady={onCourseDraftReady}
        />
      )}
      {currentTab === "courses" && draftsTab && (
        <div className="space-y-4">
          {draftsTab}
        </div>
      )}
      {activeExtra && !draftsTab && activeExtra.render()}
    </div>
  );
}
