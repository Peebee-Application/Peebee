"use client";

import { useState, type ReactNode } from "react";
import type { CourseStudioAdapter, StudioExtraTab } from "./types";
import { VideoToCourseComposer } from "./VideoToCourseComposer";

/**
 * Single shared Course Creation Studio shell used identically in both
 * Provider (`apps/learn/app/create`) and Admin (`apps/admin/app/course-studio`).
 */
export function CourseCreationStudio({
  adapter,
  promptTab,
  promptLabel = "From Prompt",
  videoLabel = "From Videos",
  initialTab = "prompt",
  extraTabs = [],
  settingsHref,
  onCourseDraftReady,
}: {
  adapter: CourseStudioAdapter;
  promptTab: ReactNode;
  promptLabel?: string;
  videoLabel?: string;
  initialTab?: string;
  extraTabs?: StudioExtraTab[];
  settingsHref?: string;
  onCourseDraftReady?: (courseId: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<string>(initialTab);

  const tabs: Array<{ id: string; label: string; badge?: string | number }> = [
    { id: "prompt", label: promptLabel },
    { id: "video", label: videoLabel, badge: "New" },
    ...extraTabs.map((t) => ({ id: t.id, label: t.label, badge: t.badge })),
  ];

  const activeExtra = extraTabs.find((t) => t.id === activeTab);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-sm">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                active
                  ? "bg-gold text-ink shadow-sm"
                  : "text-ink-500 hover:bg-[rgb(var(--surface-muted))] hover:text-ink"
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active ? "bg-black/15 text-ink" : "bg-gold/15 text-gold"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab === "prompt" && promptTab}
      {activeTab === "video" && (
        <VideoToCourseComposer
          adapter={adapter}
          settingsHref={settingsHref}
          onCourseDraftReady={onCourseDraftReady}
        />
      )}
      {activeExtra && activeExtra.render()}
    </div>
  );
}
