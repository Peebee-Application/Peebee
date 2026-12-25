"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Monitor, ShieldCheck, Smartphone, Tablet } from "lucide-react";
import {
  AUDIENCE_STAGE_TAGS,
  AdaptiveTemplateRenderer,
  TEMPLATE_FAMILIES,
  TEMPLATE_REGISTRY,
  type AdaptiveTemplateId,
  type AudienceStageTag,
  type LearnTemplateOverride,
  type TemplateFamilyId,
  type TemplateReleaseStatus,
} from "@peebee/shared/learn-templates";
import { api } from "../../../lib/api";

/**
 * Phase 3 — Admin Template Control Centre
 * Browse all 40 templates by family, stage, and status; preview live at Phone,
 * Tablet, or Desktop width; inspect evidence/privacy policy; approve or disable
 * AI generation availability persisted in `settings` (`learn_templates_config`).
 */
export default function AdminLearnTemplatesControlPage() {
  const [familyFilter, setFamilyFilter] = useState<TemplateFamilyId | "all">("all");
  const [stageFilter, setStageFilter] = useState<AudienceStageTag | "all">("all");
  const [selectedId, setSelectedId] = useState<AdaptiveTemplateId>("playable_narrated_lesson");
  const [viewport, setViewport] = useState<"desktop" | "tablet" | "phone">("desktop");
  const [overrides, setOverrides] = useState<Partial<Record<AdaptiveTemplateId, LearnTemplateOverride>>>({});
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [auditLog, setAuditLog] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    void api
      .getSettings()
      .then(({ settings }) => {
        if (active && settings.learnTemplates?.overrides) {
          setOverrides(settings.learnTemplates.overrides);
        }
      })
      .catch(() => {
        if (active) setStatusMessage("Loaded default registry (settings endpoint unavailable in offline preview).");
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(
    () =>
      TEMPLATE_REGISTRY.filter((tpl) => {
        if (familyFilter !== "all" && tpl.family !== familyFilter) return false;
        if (
          stageFilter !== "all" &&
          !tpl.stages.includes(stageFilter) &&
          !tpl.stages.includes("universal")
        ) {
          return false;
        }
        return true;
      }),
    [familyFilter, stageFilter],
  );

  const selected =
    TEMPLATE_REGISTRY.find((t) => t.templateId === selectedId) ?? filtered[0] ?? TEMPLATE_REGISTRY[0];

  const effectiveStatus = (tplId: AdaptiveTemplateId, base: TemplateReleaseStatus) =>
    overrides[tplId]?.releaseStatus ?? base;
  const effectiveAi = (tplId: AdaptiveTemplateId, base: boolean) =>
    overrides[tplId]?.aiSelectable ?? base;

  const currentGates = overrides[selected.templateId]?.releaseGates ?? {
    schemaValidated: selected.releaseStatus === "released",
    visualChecked: selected.releaseStatus === "released",
    a11yChecked: selected.releaseStatus === "released",
    educatorReviewed: selected.releaseStatus === "released",
  };
  const allGatesMet =
    selected.releaseStatus === "released" ||
    (currentGates.schemaValidated &&
      currentGates.visualChecked &&
      currentGates.a11yChecked &&
      currentGates.educatorReviewed);

  const toggleGate = (
    gate: "schemaValidated" | "visualChecked" | "a11yChecked" | "educatorReviewed",
  ) => {
    const existing = overrides[selected.templateId];
    const nextGates = { ...currentGates, [gate]: !currentGates[gate] };
    setOverrides((prev) => ({
      ...prev,
      [selected.templateId]: {
        releaseStatus: existing?.releaseStatus ?? (selected.releaseStatus === "released" ? "released" : "beta"),
        aiSelectable: existing?.aiSelectable ?? selected.aiSelectable,
        pinnedVersion: existing?.pinnedVersion,
        releaseGates: nextGates,
      },
    }));
  };

  const setTemplateRelease = async (
    tplId: AdaptiveTemplateId,
    releaseStatus: "released" | "beta" | "disabled",
    aiSelectable: boolean,
  ) => {
    const nextOverrides: Partial<Record<AdaptiveTemplateId, LearnTemplateOverride>> = {
      ...overrides,
      [tplId]: {
        releaseStatus,
        aiSelectable: releaseStatus === "released" ? aiSelectable : false,
        releaseGates: currentGates,
      },
    };
    setOverrides(nextOverrides);
    setSaving(true);
    setStatusMessage(null);
    try {
      const { settings } = await api.adminUpdateSettings({
        learnTemplates: { overrides: nextOverrides },
      });
      if (settings.learnTemplates?.overrides) {
        setOverrides(settings.learnTemplates.overrides);
      }
      setStatusMessage(`Saved ${tplId} (${releaseStatus}) to settings and recorded in activity log.`);
    } catch {
      setStatusMessage(`Updated locally; sign in as Admin with settings.manage to persist ${tplId}.`);
    } finally {
      setSaving(false);
    }
    setAuditLog((prev) => [
      `${new Date().toLocaleTimeString()} · ${tplId} → status=${releaseStatus}, aiSelectable=${releaseStatus === "released" ? aiSelectable : false}`,
      ...prev,
    ]);
  };

  const previewMaxWidth =
    viewport === "phone" ? "max-w-[390px]" : viewport === "tablet" ? "max-w-[820px]" : "max-w-full";

  return (
    <main className="mx-auto max-w-[1400px] space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Learn Template Control Centre</h1>
          <p className="mt-1 text-sm text-[rgb(var(--color-ink-500))]">
            Review all 40 adaptive templates, inspect evidence and privacy policies, preview responsive layouts, and control AI generation availability.
          </p>
        </div>
        <div className="filter-bar" role="tablist" aria-label="Preview viewport">
          <button type="button" role="tab" aria-selected={viewport === "phone"} onClick={() => setViewport("phone")}>
            <Smartphone className="h-4 w-4" aria-hidden /> Phone
          </button>
          <button type="button" role="tab" aria-selected={viewport === "tablet"} onClick={() => setViewport("tablet")}>
            <Tablet className="h-4 w-4" aria-hidden /> Tablet
          </button>
          <button type="button" role="tab" aria-selected={viewport === "desktop"} onClick={() => setViewport("desktop")}>
            <Monitor className="h-4 w-4" aria-hidden /> Desktop
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-2.5">
        <div className="filter-bar" role="tablist" aria-label="Filter by family">
          <button type="button" role="tab" aria-selected={familyFilter === "all"} onClick={() => setFamilyFilter("all")}>
            All Families (40)
          </button>
          {TEMPLATE_FAMILIES.map((f) => (
            <button key={f.id} type="button" role="tab" aria-selected={familyFilter === f.id} onClick={() => setFamilyFilter(f.id)}>
              {f.code}. {f.label}
            </button>
          ))}
        </div>

        <div className="filter-bar" role="tablist" aria-label="Filter by audience stage">
          <button type="button" role="tab" aria-selected={stageFilter === "all"} onClick={() => setStageFilter("all")}>
            All Stages
          </button>
          {AUDIENCE_STAGE_TAGS.map((st) => (
            <button key={st.id} type="button" role="tab" aria-selected={stageFilter === st.id} onClick={() => setStageFilter(st.id)}>
              {st.shortCode} · {st.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* Left: Catalogue List */}
        <aside className="max-h-[760px] space-y-1.5 overflow-y-auto rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5 shadow-[var(--shadow-card)] lg:col-span-4">
          {filtered.map((tpl) => {
            const st = effectiveStatus(tpl.templateId, tpl.releaseStatus);
            const ai = effectiveAi(tpl.templateId, tpl.aiSelectable);
            return (
              <button
                key={tpl.templateId}
                type="button"
                onClick={() => setSelectedId(tpl.templateId)}
                className={`w-full rounded-2xl border p-3 text-left transition ${
                  selected.templateId === tpl.templateId
                    ? "border-[#C9A227] bg-[#C9A227]/12"
                    : "border-transparent hover:bg-[rgb(var(--surface-muted))]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
                  <span>{tpl.number} {tpl.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] uppercase ${
                      st === "released"
                        ? "bg-[#1B7A4E]/15 text-[#1B7A4E]"
                        : st === "disabled"
                          ? "bg-rose-500/15 text-rose-600"
                          : "bg-[#C9A227]/15 text-[#9A7815]"
                    }`}
                  >
                    {st}{ai ? " · AI" : ""}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-1 text-[11px] text-[rgb(var(--color-ink-500))]">
                  {tpl.learningPurpose}
                </p>
              </button>
            );
          })}
        </aside>

        {/* Right: Policy Controls + Live Responsive Preview */}
        <div className="space-y-4 lg:col-span-8">
          <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold">
                  #{selected.number} {selected.label} (v{selected.version})
                </h2>
                <p className="text-xs text-[rgb(var(--color-ink-500))]">{selected.learningPurpose}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={saving || !allGatesMet}
                  onClick={() => void setTemplateRelease(selected.templateId, "released", true)}
                  title={!allGatesMet ? "Complete all 4 release-gate checks below before approving for AI" : undefined}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#1B7A4E] px-4 text-xs font-extrabold text-white disabled:opacity-40"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Approve for AI
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void setTemplateRelease(selected.templateId, "beta", false)}
                  className="min-h-[38px] rounded-full border border-[var(--border-faint)] px-3.5 text-xs font-bold disabled:opacity-50"
                >
                  Set Beta (Preview Only)
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void setTemplateRelease(selected.templateId, "disabled", false)}
                  className="min-h-[38px] rounded-full border border-rose-500/40 bg-rose-500/10 px-3.5 text-xs font-bold text-rose-600 disabled:opacity-50"
                >
                  Rollback / Disable
                </button>
              </div>
            </div>

            {/* Mandatory 4-Gate Release Evidence Checklist */}
            <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-extrabold">
                <span>Release-Gate Evidence Attestation (required before AI approval)</span>
                <span className={allGatesMet ? "text-[#1B7A4E]" : "text-[#9A7815]"}>
                  {allGatesMet ? "All 4 gates verified" : "Incomplete"}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    { key: "schemaValidated", label: "1. Schema & fallback validated" },
                    { key: "visualChecked", label: "2. Visual P/T/D & dark screenshots checked" },
                    { key: "a11yChecked", label: "3. Keyboard, contrast & non-drag a11y verified" },
                    { key: "educatorReviewed", label: "4. Educator pedagogy review signed off" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleGate(item.key)}
                    aria-pressed={currentGates[item.key]}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                      currentGates[item.key]
                        ? "border-[#1B7A4E] bg-[#1B7A4E]/12 text-[#1B7A4E]"
                        : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
                    }`}
                  >
                    <span className="font-mono-tabular">{currentGates[item.key] ? "[✓]" : "[ ]"}</span>
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {statusMessage && (
              <div className="rounded-xl bg-[rgb(var(--surface-muted))] px-3.5 py-2 text-xs font-semibold">
                {statusMessage}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
              <div className="rounded-xl bg-[rgb(var(--surface-muted))] p-3">
                <div className="font-extrabold">Evidence Policy</div>
                <p className="mt-1 opacity-80">{selected.evidencePolicy.summary}</p>
              </div>
              <div className="rounded-xl bg-[rgb(var(--surface-muted))] p-3">
                <div className="flex items-center gap-1 font-extrabold">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#1B7A4E]" aria-hidden />
                  Privacy & Retention
                </div>
                <p className="mt-1 opacity-80">
                  {selected.evidencePolicy.privacyScope} · {selected.evidencePolicy.retentionNote}
                </p>
              </div>
              <div className="rounded-xl bg-[rgb(var(--surface-muted))] p-3">
                <div className="font-extrabold">Legacy Aliases</div>
                <p className="mt-1 font-mono-tabular opacity-80">
                  {selected.legacyAliases.length ? selected.legacyAliases.join(", ") : "None"}
                </p>
              </div>
            </div>
          </div>

          {/* Live Viewport-Constrained Renderer */}
          <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4">
            <div className={`mx-auto w-full rounded-[22px] bg-[rgb(var(--color-cream,247_243_238))] p-4 shadow-md transition-all dark:bg-[#121212] ${previewMaxWidth}`}>
              <AdaptiveTemplateRenderer key={selected.templateId} templateId={selected.templateId} />
            </div>
          </div>

          {auditLog.length > 0 && (
            <div className="rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-xs">
              <div className="mb-1.5 font-extrabold uppercase text-[rgb(var(--color-ink-500))]">
                Session Approval Audit Log
              </div>
              <ul className="space-y-1 font-mono-tabular text-[11px]">
                {auditLog.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
