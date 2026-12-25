"use client";

import React, { useState } from "react";
import { Check, ClipboardList, FileText, FolderKanban, MessageSquare, Printer } from "lucide-react";
import type { TemplateEvidenceEvent } from "../types.js";
import { VoiceDictationField } from "../VoiceDictationField.js";

// =============================================================================
// 32 — Case Study Investigation
// =============================================================================
export interface CaseStudyInvestigationData {
  title: string;
  brief: string;
  documents: { id: string; title: string; source: string; excerpt: string }[];
}

export const CaseStudyInvestigation: React.FC<{
  data: CaseStudyInvestigationData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-32", onEvidence }) => {
  const [selectedDocId, setSelectedDocId] = useState(data.documents[0]?.id ?? "");
  const [citedIds, setCitedIds] = useState<string[]>([]);
  const [conclusion, setConclusion] = useState("");
  const [saved, setSaved] = useState(false);

  const active = data.documents.find((d) => d.id === selectedDocId) ?? data.documents[0];

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          32 · Case Study Investigation
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        <p className="text-sm text-[rgb(var(--color-ink-500))]">{data.brief}</p>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-4">
          {data.documents.map((doc) => (
            <button
              key={doc.id}
              type="button"
              onClick={() => setSelectedDocId(doc.id)}
              className={`w-full rounded-[18px] border p-3.5 text-left transition ${
                doc.id === active?.id ? "border-[#C9A227] bg-[#C9A227]/12" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-extrabold">
                <FileText className="h-3.5 w-3.5 text-[#C9A227]" aria-hidden />
                <span>{doc.title}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-[rgb(var(--color-ink-500))]">{doc.source}</div>
            </button>
          ))}
        </div>

        {active && (
          <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] space-y-3 lg:col-span-4">
            <div className="text-xs font-extrabold uppercase text-[#9A7815] dark:text-[#E0B93D]">{active.source}</div>
            <h3 className="text-base font-extrabold">{active.title}</h3>
            <p className="text-sm leading-relaxed">{active.excerpt}</p>
            <button
              type="button"
              onClick={() => setCitedIds((p) => (p.includes(active.id) ? p.filter((x) => x !== active.id) : [...p, active.id]))}
              className="min-h-[40px] w-full rounded-xl border border-[#C9A227] bg-[#C9A227]/15 text-xs font-extrabold"
            >
              {citedIds.includes(active.id) ? "Cited in Evidence Board ✓" : "Pin as Key Evidence"}
            </button>
          </div>
        )}

        <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-3 lg:col-span-4">
          <div className="text-xs font-extrabold uppercase text-[rgb(var(--color-ink-500))]">
            Findings Draft ({citedIds.length} sources cited)
          </div>
          <div className="field-box rounded-2xl border border-[var(--border-faint)] p-3">
            <textarea rows={4} value={conclusion} onChange={(e) => setConclusion(e.target.value)} placeholder="Write your evidence-based conclusion..." className="w-full resize-none text-xs leading-relaxed outline-none" />
          </div>
          <button
            type="button"
            onClick={() => {
              setSaved(true);
              onEvidence?.({
                eventId: `${blockId}-case-${Date.now()}`,
                attemptId: "local",
                blockId,
                templateId: "case_study_investigation",
                templateVersion: "1.0.0",
                stage: "submitted",
                timestamp: new Date().toISOString(),
                privacyScope: "learner_private",
                payload: { citedIds },
              });
            }}
            className="min-h-[42px] w-full rounded-2xl bg-[#C9A227] text-xs font-extrabold text-[#0A0A0A]"
          >
            {saved ? "Case Draft Saved" : "Save Investigation"}
          </button>
        </div>
      </div>
    </section>
  );
};

// =============================================================================
// 33 — Role-Play Dialogue
// =============================================================================
export interface RolePlayDialogueData {
  title: string;
  setting: string;
  partnerName: string;
  turns: { id: string; partnerLine: string; options: { id: string; text: string; feedback: string }[] }[];
}

export const RolePlayDialogue: React.FC<{
  data: RolePlayDialogueData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-33", onEvidence }) => {
  const [turnIdx, setTurnIdx] = useState(0);
  const [pickedOpt, setPickedOpt] = useState<string | null>(null);
  const [customReply, setCustomReply] = useState("");

  const turn = data.turns[turnIdx] ?? data.turns[0];
  const chosen = turn?.options.find((o) => o.id === pickedOpt);

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          <MessageSquare className="h-3.5 w-3.5" aria-hidden /> 33 · Role-Play Dialogue
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        <p className="text-sm text-[rgb(var(--color-ink-500))]">{data.setting}</p>
      </div>
      {turn && (
        <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] space-y-4">
          <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 space-y-1">
            <div className="text-xs font-extrabold text-[#9A7815] dark:text-[#E0B93D]">
              {data.partnerName} · Turn {turnIdx + 1}/{data.turns.length}
            </div>
            <p className="text-sm font-bold leading-relaxed">“{turn.partnerLine}”</p>
          </div>
          <div className="space-y-2">
            {turn.options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPickedOpt(opt.id);
                  onEvidence?.({
                    eventId: `${blockId}-${Date.now()}`,
                    attemptId: "local",
                    blockId,
                    templateId: "role_play_dialogue",
                    templateVersion: "1.0.0",
                    stage: "interacted",
                    timestamp: new Date().toISOString(),
                    privacyScope: "learner_private",
                    progressAnchor: opt.id,
                  });
                }}
                className={`w-full rounded-[18px] border p-3.5 text-left text-sm font-semibold transition ${
                  pickedOpt === opt.id ? "border-[#C9A227] bg-[#C9A227]/12" : "border-[var(--border-faint)]"
                }`}
              >
                {opt.text}
              </button>
            ))}
          </div>
          {chosen && (
            <div className="rounded-2xl border border-[#1B7A4E]/40 bg-[#1B7A4E]/10 p-3.5 text-xs space-y-2">
              <p><strong>Coaching note:</strong> {chosen.feedback}</p>
              {turnIdx < data.turns.length - 1 && (
                <button type="button" onClick={() => { setTurnIdx((i) => i + 1); setPickedOpt(null); }} className="rounded-full bg-[#C9A227] px-4 py-1.5 font-extrabold text-[#0A0A0A]">
                  Next Turn →
                </button>
              )}
            </div>
          )}
          <div className="border-t border-[var(--border-faint)] pt-3 space-y-1.5">
            <div className="text-xs font-bold text-[rgb(var(--color-ink-500))]">Or draft your own spoken/typed reply (Practice):</div>
            <VoiceDictationField
              id={`${blockId}-reply`}
              value={customReply}
              onChange={setCustomReply}
              ariaLabel="Custom role-play reply"
              isPracticeSandbox
              practiceSampleText="Bonjour, je voudrais un café et un croissant, s'il vous plaît."
            />
          </div>
        </div>
      )}
    </section>
  );
};

// =============================================================================
// 34 — Practical Workshop
// =============================================================================
export interface PracticalWorkshopData {
  title: string;
  materials: string[];
  safetyNote: string;
  steps: { id: string; text: string }[];
}

export const PracticalWorkshop: React.FC<{
  data: PracticalWorkshopData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-34", onEvidence }) => {
  const [done, setDone] = useState<string[]>([]);
  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
            <ClipboardList className="h-3.5 w-3.5" aria-hidden /> 34 · Practical Workshop
          </span>
          <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        </div>
        <button type="button" onClick={() => typeof window !== "undefined" && window.print()} className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--border-faint)] px-3.5 text-xs font-bold">
          <Printer className="h-3.5 w-3.5" aria-hidden /> Print Guide
        </button>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 space-y-3 md:col-span-4">
          <h3 className="text-xs font-extrabold uppercase text-[rgb(var(--color-ink-500))]">Materials Needed</h3>
          <ul className="space-y-1.5 text-xs">
            {data.materials.map((m, i) => (
              <li key={i} className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-[#C9A227]" />{m}</li>
            ))}
          </ul>
          <div className="rounded-xl bg-[#C9A227]/12 p-3 text-xs"><strong>Safety:</strong> {data.safetyNote}</div>
        </div>
        <div className="space-y-2 md:col-span-8">
          {data.steps.map((s, idx) => {
            const isDone = done.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setDone((p) => (p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id]));
                  onEvidence?.({
                    eventId: `${blockId}-${Date.now()}`,
                    attemptId: "local",
                    blockId,
                    templateId: "practical_workshop",
                    templateVersion: "1.0.0",
                    stage: "interacted",
                    timestamp: new Date().toISOString(),
                    privacyScope: "learner_private",
                    progressAnchor: s.id,
                  });
                }}
                className={`flex w-full items-center gap-3 rounded-[18px] border p-3.5 text-left text-sm font-semibold ${isDone ? "border-[#1B7A4E] bg-[#1B7A4E]/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}
              >
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${isDone ? "border-[#1B7A4E] bg-[#1B7A4E] text-white" : "border-[var(--border-faint)]"}`}>
                  {isDone ? <Check className="h-4 w-4" /> : idx + 1}
                </span>
                <span>{s.text}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};

// =============================================================================
// 35 — Guided Project
// =============================================================================
export interface GuidedProjectData {
  title: string;
  goal: string;
  milestones: { id: string; title: string; deliverable: string; rubricCue: string }[];
}

export const GuidedProject: React.FC<{
  data: GuidedProjectData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-35", onEvidence }) => {
  const [completed, setCompleted] = useState<string[]>([]);
  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          <FolderKanban className="h-3.5 w-3.5" aria-hidden /> 35 · Guided Project · {completed.length}/{data.milestones.length} milestones
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        <p className="text-sm text-[rgb(var(--color-ink-500))]">{data.goal}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {data.milestones.map((m, idx) => {
          const isDone = completed.includes(m.id);
          return (
            <div key={m.id} className={`rounded-[22px] border p-4 shadow-[var(--shadow-card)] space-y-2.5 ${isDone ? "border-[#1B7A4E] bg-[#1B7A4E]/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}>
              <div className="text-[11px] font-extrabold uppercase text-[#9A7815] dark:text-[#E0B93D]">Milestone {idx + 1}</div>
              <h3 className="text-sm font-extrabold">{m.title}</h3>
              <p className="text-xs leading-relaxed">{m.deliverable}</p>
              <p className="rounded-xl bg-[rgb(var(--surface-muted))] p-2.5 text-[11px]"><strong>Rubric:</strong> {m.rubricCue}</p>
              <button
                type="button"
                onClick={() => {
                  setCompleted((p) => (p.includes(m.id) ? p.filter((x) => x !== m.id) : [...p, m.id]));
                  onEvidence?.({
                    eventId: `${blockId}-${Date.now()}`,
                    attemptId: "local",
                    blockId,
                    templateId: "guided_project",
                    templateVersion: "1.0.0",
                    stage: "submitted",
                    timestamp: new Date().toISOString(),
                    privacyScope: "assigned_educator",
                    progressAnchor: m.id,
                  });
                }}
                className="min-h-[38px] w-full rounded-xl bg-[#C9A227] text-xs font-extrabold text-[#0A0A0A]"
              >
                {isDone ? "Milestone Logged ✓" : "Mark Milestone Ready"}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
};
