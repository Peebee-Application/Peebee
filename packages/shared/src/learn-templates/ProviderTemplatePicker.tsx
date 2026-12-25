"use client";

import React, { useMemo, useState } from "react";
import { CheckCircle2, Lock, Pin } from "lucide-react";
import {
  AUDIENCE_STAGE_TAGS,
  TEMPLATE_FAMILIES,
  TEMPLATE_REGISTRY,
} from "./registry.js";
import { AdaptiveTemplateRenderer } from "./AdaptiveTemplateRenderer.js";
import type {
  AdaptiveTemplateId,
  AudienceStageTag,
  LearnTemplatesConfig,
  TemplateFamilyId,
} from "./types.js";

export interface ProviderTemplatePickerProps {
  selectedTemplateId: AdaptiveTemplateId;
  pinnedVersion?: string;
  adminConfig?: LearnTemplatesConfig;
  onSelectTemplate: (selection: {
    templateId: AdaptiveTemplateId;
    pinnedVersion: string;
  }) => void;
}

/**
 * Provider Studio template chooser with version pinning.
 * Educators can preview and choose only Admin-released templates; unreviewed
 * beta/disabled templates remain locked so published courses stay safe.
 */
export const ProviderTemplatePicker: React.FC<ProviderTemplatePickerProps> = ({
  selectedTemplateId,
  pinnedVersion,
  adminConfig,
  onSelectTemplate,
}) => {
  const [family, setFamily] = useState<TemplateFamilyId | "all">("all");
  const [stage, setStage] = useState<AudienceStageTag | "all">("all");
  const [previewId, setPreviewId] = useState<AdaptiveTemplateId>(selectedTemplateId);

  const resolvedList = useMemo(
    () =>
      TEMPLATE_REGISTRY.map((tpl) => {
        const ov = adminConfig?.overrides?.[tpl.templateId];
        return {
          ...tpl,
          releaseStatus: ov?.releaseStatus ?? tpl.releaseStatus,
          version: ov?.pinnedVersion ?? tpl.version,
        };
      }).filter((tpl) => {
        if (family !== "all" && tpl.family !== family) return false;
        if (stage !== "all" && !tpl.stages.includes(stage) && !tpl.stages.includes("universal")) {
          return false;
        }
        return true;
      }),
    [adminConfig, family, stage],
  );

  const previewDef =
    resolvedList.find((t) => t.templateId === previewId) ??
    resolvedList[0] ??
    TEMPLATE_REGISTRY[0];
  const canChoose = previewDef.releaseStatus === "released";

  return (
    <section className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold">Choose & Pin Lesson Template</h3>
          <p className="text-xs text-[rgb(var(--color-ink-500))]">
            Approved templates can be selected and version-pinned to protect published courses.
          </p>
        </div>
        {pinnedVersion && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#1B7A4E]/15 px-3 py-1 font-mono-tabular text-xs font-extrabold text-[#1B7A4E]">
            <Pin className="h-3.5 w-3.5" aria-hidden /> Pinned v{pinnedVersion}
          </span>
        )}
      </div>

      <div className="filter-bar" role="tablist" aria-label="Filter templates by family">
        <button type="button" role="tab" aria-selected={family === "all"} onClick={() => setFamily("all")}>
          All Families
        </button>
        {TEMPLATE_FAMILIES.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={family === f.id} onClick={() => setFamily(f.id)}>
            {f.code}. {f.label}
          </button>
        ))}
      </div>

      <div className="filter-bar" role="tablist" aria-label="Filter templates by stage">
        <button type="button" role="tab" aria-selected={stage === "all"} onClick={() => setStage("all")}>
          All Stages
        </button>
        {AUDIENCE_STAGE_TAGS.map((st) => (
          <button key={st.id} type="button" role="tab" aria-selected={stage === st.id} onClick={() => setStage(st.id)}>
            {st.shortCode} · {st.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="max-h-[420px] space-y-1.5 overflow-y-auto rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3 lg:col-span-4">
          {resolvedList.map((tpl) => {
            const released = tpl.releaseStatus === "released";
            return (
              <button
                key={tpl.templateId}
                type="button"
                onClick={() => setPreviewId(tpl.templateId)}
                className={`w-full rounded-xl border p-2.5 text-left text-xs transition ${
                  previewDef.templateId === tpl.templateId
                    ? "border-[#C9A227] bg-[#C9A227]/12"
                    : "border-transparent hover:bg-[rgb(var(--surface-muted))]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-extrabold">
                  <span>{tpl.number} {tpl.label}</span>
                  {released ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#1B7A4E]" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 shrink-0 opacity-50" />
                  )}
                </div>
                <div className="mt-0.5 text-[11px] text-[rgb(var(--color-ink-500))]">
                  {released ? `Approved · v${tpl.version}` : "Awaiting Admin release approval"}
                </div>
              </button>
            );
          })}
        </div>

        <div className="space-y-3 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
            <div>
              <div className="text-sm font-extrabold">
                #{previewDef.number} {previewDef.label} (v{previewDef.version})
              </div>
              <p className="text-xs text-[rgb(var(--color-ink-500))]">{previewDef.learningPurpose}</p>
            </div>
            <button
              type="button"
              disabled={!canChoose}
              onClick={() =>
                onSelectTemplate({
                  templateId: previewDef.templateId,
                  pinnedVersion: previewDef.version,
                })
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#C9A227] px-4 text-xs font-extrabold text-[#0A0A0A] disabled:opacity-40"
            >
              <Pin className="h-3.5 w-3.5" aria-hidden />
              <span>
                {canChoose
                  ? `Use & Pin v${previewDef.version}`
                  : "Locked (Not Yet Released)"}
              </span>
            </button>
          </div>

          <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4">
            <AdaptiveTemplateRenderer key={previewDef.templateId} templateId={previewDef.templateId} />
          </div>
        </div>
      </div>
    </section>
  );
};
