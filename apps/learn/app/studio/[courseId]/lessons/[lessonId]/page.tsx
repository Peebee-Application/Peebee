"use client";

import { Select } from "@peebee/shared/select";
import { useParams } from "next/navigation";
import { useState } from "react";
import { SlideChartRenderer } from "@peebee/shared/learn-stage/SlideChartRenderer";
import type { SlideChartData } from "@peebee/shared";
import { getStoredToken } from "../../../../../lib/api";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

type AssistProposal = {
  proposalId: string;
  revision:number;
  source:"guided_template";
  note: string;
  proposal: {
    slide?: { id: string; heading: string; bullets: string[]; takeaway: string; chart?: SlideChartData };
    studyNotesAddition?: string | null;
    quizItem?: { prompt: string; questionType: string; pairs?: Array<{ left: string; right: string }> } | null;
  };
};

/**
 * Provider Studio Lesson Workspace:
 * - Dedicated lesson editing page with native slide block & chart editing
 * - Lesson-aware AI assistant in a docked sidebar on desktop and an accessible bottom sheet/drawer on mobile
 * - Shows proposed changes before applying, supports selective apply and undo, and never mutates the live version directly.
 */
export default function ProviderLessonWorkspacePage() {
  const params = useParams<{ courseId: string; lessonId: string }>();
  const courseId = String(params?.courseId || "");
  const lessonId = String(params?.lessonId || "");

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [action, setAction] = useState<
    "write_section" | "worked_example" | "matching_quiz" | "revise_questions" | "illustrative_chart" | "custom"
  >("worked_example");
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [proposal, setProposal] = useState<AssistProposal | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<{content:unknown;grant:string;revision:number}|null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Editable chart builder state (bar, pie/donut, line)
  const [chartType, setChartType] = useState<"bar" | "pie" | "donut" | "line">("bar");
  const [chartTitle, setChartTitle] = useState("Lesson Comparison Chart");
  const [chartUnit, setChartUnit] = useState("%");
  const [chartSource, setChartSource] = useState("Illustrative example");
  const [chartIllustrative, setChartIllustrative] = useState(true);
  const [chartRowsText, setChartRowsText] = useState("Step 1, 30\nStep 2, 45\nStep 3, 25");

  const parsedSeries = chartRowsText
    .split("\n")
    .map((line) => line.split(","))
    .filter((parts) => parts.length >= 2)
    .map(([label, val]) => ({ label: label.trim(), value: Number(val.trim()) || 0 }))
    .filter((pt) => pt.label.length > 0);

  const previewChart: SlideChartData = {
    type: chartType,
    title: chartTitle,
    unit: chartUnit,
    source: chartSource,
    isIllustrative: chartIllustrative,
    showLegend: true,
    accessibleSummary: `${chartTitle}: ${parsedSeries.map((s) => `${s.label} ${s.value}${chartUnit}`).join(", ")}`,
    series: parsedSeries,
  };

  const getToken = () => getStoredToken() || "";

  const requestProposal = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`${API_BASE}/v1/learn/studio/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ action, prompt, selectedMaterials: [] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg(data.message || "Could not generate proposal.");
      } else {
        setProposal(data);
      }
    } finally {
      setLoading(false);
    }
  };

  const applyProposal = async (applySlide: boolean, applyNotes: boolean) => {
    if (!proposal) return;
    setStatusMsg(null);
    const res = await fetch(
      `${API_BASE}/v1/learn/studio/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/apply-proposal`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({
          expectedRevision:proposal.revision,
          appendSlide: applySlide ? proposal.proposal.slide : undefined,
          appendStudyNotes: applyNotes ? proposal.proposal.studyNotesAddition ?? undefined : undefined,
        }),
      },
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setUndoSnapshot(data.undoGrant&&typeof data.revision==="number"?{content:data.undoSnapshot,grant:data.undoGrant,revision:data.revision}:null);
      setProposal(null);
      setStatusMsg("Applied to private draft (live version untouched). Undo is available for this revision for 30 minutes.");
    } else {
      setStatusMsg(data.message || "Could not apply proposal.");
    }
  };

  const handleUndo = async () => {
    if (!undoSnapshot) return;
    const res = await fetch(
      `${API_BASE}/v1/learn/studio/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/apply-proposal`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ expectedRevision:undoSnapshot.revision, restoreContent:undoSnapshot.content,undoGrant:undoSnapshot.grant }),
      },
    );
    if (res.ok) {
      setUndoSnapshot(null);
      setStatusMsg("Previous lesson draft restored.");
    }else{const data=await res.json().catch(()=>({}));setStatusMsg(data.message||"Undo could not be applied.");}
  };

  const assistantPanel = (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Guided lesson template assistant</p>
          <h2 className="text-sm font-black">Scoped to this lesson only</h2>
        </div>
        {mobileDrawerOpen && (
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            className="rounded-lg bg-[rgb(var(--surface-muted))] px-2.5 py-1 text-xs font-bold lg:hidden"
          >
            Close
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[
          { id: "write_section" as const, label: "Write section" },
          { id: "worked_example" as const, label: "Worked example" },
          { id: "matching_quiz" as const, label: "Matching quiz" },
          { id: "revise_questions" as const, label: "Revise questions" },
          { id: "illustrative_chart" as const, label: "Illustrative chart" },
        ].map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => setAction(chip.id)}
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              action === chip.id ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink-500"
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <textarea
        rows={3}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder="Ask for a worked example, rewritten section, matching quiz, or illustrative chart..."
        className="w-full rounded-xl border border-[var(--border-faint)] p-2.5 text-sm"
      />
      <button
        type="button"
        disabled={loading}
        onClick={requestProposal}
        className="min-h-10 rounded-xl bg-gold px-4 text-xs font-black text-ink-gold disabled:opacity-50"
      >
        {loading ? "Drafting proposal..." : "Preview proposed changes"}
      </button>

      {proposal && (
        <div className="space-y-2.5 rounded-2xl border border-gold bg-[rgb(var(--surface-muted))] p-3 text-xs">
          <p className="font-bold text-ink">{proposal.note}</p>
          {proposal.proposal.slide && (
            <div className="rounded-xl bg-[rgb(var(--surface-card))] p-2.5">
              <p className="font-black">{proposal.proposal.slide.heading}</p>
              <ul className="mt-1 list-disc pl-4 text-ink-500">
                {proposal.proposal.slide.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => applyProposal(true, true)}
              className="rounded-lg bg-gold px-3 py-1.5 font-black text-ink-gold"
            >
              Apply all
            </button>
            <button
              type="button"
              onClick={() => applyProposal(true, false)}
              className="rounded-lg border border-[var(--border-faint)] px-3 py-1.5 font-bold"
            >
              Apply slide only
            </button>
            <button
              type="button"
              onClick={() => setProposal(null)}
              className="rounded-lg px-2 py-1.5 text-ink-500"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {Boolean(undoSnapshot) && (
        <button
          type="button"
          onClick={handleUndo}
          className="rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-bold"
        >
          Undo last applied change
        </button>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[rgb(var(--surface-base))] text-ink">
      <div className="mx-auto flex max-w-7xl flex-col lg:flex-row">
        {/* Main Lesson Editor Canvas */}
        <main className="flex-1 space-y-6 p-4 pb-24 sm:p-6 sm:pb-24">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-ink-500">Peebee Provider Studio · Private Draft</p>
              <h1 className="text-2xl font-black">Lesson Workspace</h1>
            </div>
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="min-h-10 rounded-xl bg-gold px-4 text-xs font-black text-ink-gold lg:hidden"
            >
              Open Lesson AI Assistant
            </button>
          </header>

          {statusMsg && (
            <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3 text-xs font-bold">
              {statusMsg}
            </div>
          )}

          {/* Editable Native Chart Block Builder */}
          <section className="space-y-4 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5">
            <h2 className="text-base font-black">Editable Lesson Chart Block (Bar, Pie/Donut, Line)</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-bold">
                <span>Chart Type</span>
                <Select sizing="stretch" value={chartType} onValueChange={(__val) => setChartType(__val as "bar" | "pie" | "donut" | "line")} className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] px-3">
                  <option value="bar">Bar chart</option>
                  <option value="pie">Pie chart</option>
                  <option value="donut">Donut chart</option>
                  <option value="line">Line chart</option>
                </Select>
              </label>
              <label className="space-y-1 text-xs font-bold">
                <span>Title</span>
                <input
                  value={chartTitle}
                  onChange={(e) => setChartTitle(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] px-3"
                />
              </label>
              <label className="space-y-1 text-xs font-bold">
                <span>Unit</span>
                <input
                  value={chartUnit}
                  onChange={(e) => setChartUnit(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] px-3"
                />
              </label>
              <label className="space-y-1 text-xs font-bold">
                <span>Source citation</span>
                <input
                  value={chartSource}
                  onChange={(e) => setChartSource(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] px-3"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold">
              <input
                type="checkbox"
                checked={chartIllustrative}
                onChange={(e) => setChartIllustrative(e.target.checked)}
              />
              <span>Label as illustrative example data (never pass invented figures off as sourced facts)</span>
            </label>
            <label className="block space-y-1 text-xs font-bold">
              <span>Values (one “Label, Value” per line — paste or type)</span>
              <textarea
                rows={4}
                value={chartRowsText}
                onChange={(e) => setChartRowsText(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-faint)] p-2.5 font-mono text-xs"
              />
            </label>
            <SlideChartRenderer chart={previewChart} />
          </section>
        </main>

        {/* Docked Desktop Right Sidebar */}
        <aside
          aria-label="Lesson AI assistant sidebar"
          className="hidden w-96 shrink-0 border-l border-[var(--border-faint)] bg-[rgb(var(--surface-card))] lg:block"
        >
          {assistantPanel}
        </aside>
      </div>

      {/* Accessible Mobile Bottom Sheet / Drawer */}
      {mobileDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Lesson AI assistant drawer"
          className="fixed inset-0 z-50 flex items-end bg-black/60 lg:hidden"
        >
          <div className="max-h-[85dvh] w-full overflow-y-auto rounded-t-3xl bg-[rgb(var(--surface-card))] shadow-2xl">
            {assistantPanel}
          </div>
        </div>
      )}
    </div>
  );
}
