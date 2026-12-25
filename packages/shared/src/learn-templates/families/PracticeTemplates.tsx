"use client";

import React, { useRef, useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, Eraser, Pencil, RotateCcw } from "lucide-react";
import type { TemplateEvidenceEvent } from "../types.js";

// =============================================================================
// 26 — Matching Board (Formative)
// =============================================================================
export interface MatchingBoardData {
  title: string;
  pairs: { id: string; left: string; right: string }[];
}

export const MatchingBoard: React.FC<{
  data: MatchingBoardData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-26", onEvidence }) => {
  const [activeLeft, setActiveLeft] = useState<number | null>(null);
  const [matches, setMatches] = useState<Record<number, number>>({});
  const [checked, setChecked] = useState(false);

  const rightOrder = data.pairs.map((_, i) => (i + 1) % data.pairs.length);
  const correctCount = data.pairs.filter((_, i) => matches[i] === i).length;

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          26 · Matching Board · Formative Practice
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          {data.pairs.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setActiveLeft(i)}
              className={`w-full rounded-[18px] border p-3.5 text-left text-xs font-bold ${
                activeLeft === i ? "border-[#C9A227] bg-[#C9A227]/15" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
              }`}
            >
              <div>{p.left}</div>
              <div className="mt-1 text-[11px] text-[rgb(var(--color-ink-500))]">
                {matches[i] !== undefined ? `→ ${data.pairs[matches[i]]?.right}` : "Tap to match"}
              </div>
            </button>
          ))}
        </div>
        <div className="space-y-2">
          {rightOrder.map((origIdx) => (
            <button
              key={origIdx}
              type="button"
              disabled={activeLeft === null}
              onClick={() => {
                if (activeLeft === null) return;
                setMatches((m) => ({ ...m, [activeLeft]: origIdx }));
                setActiveLeft(null);
                setChecked(false);
              }}
              className="w-full rounded-[18px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5 text-left text-xs font-bold hover:border-[#C9A227] disabled:opacity-60"
            >
              {data.pairs[origIdx].right}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setChecked(true);
            onEvidence?.({
              eventId: `${blockId}-match-${Date.now()}`,
              attemptId: "local",
              blockId,
              templateId: "matching_board",
              templateVersion: "1.0.0",
              stage: "submitted",
              timestamp: new Date().toISOString(),
              privacyScope: "learner_private",
              payload: { correctCount, total: data.pairs.length },
            });
          }}
          className="min-h-[42px] rounded-2xl bg-[#C9A227] px-5 text-xs font-extrabold text-[#0A0A0A]"
        >
          Check Matches
        </button>
        {checked && <span className="text-xs font-extrabold text-[#1B7A4E]">{correctCount}/{data.pairs.length} matched correctly</span>}
      </div>
    </section>
  );
};

// =============================================================================
// 27 — Sorting Baskets
// =============================================================================
export interface SortingBasketsData {
  title: string;
  baskets: { id: string; label: string }[];
  items: { id: string; label: string; correctBasketId: string }[];
}

export const SortingBaskets: React.FC<{
  data: SortingBasketsData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-27", onEvidence }) => {
  const [assigned, setAssigned] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);
  const correct = data.items.filter((it) => assigned[it.id] === it.correctBasketId).length;

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          27 · Sorting Baskets · Formative Practice
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="space-y-2.5">
        {data.items.map((item) => (
          <div key={item.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-[18px] border p-3.5 ${checked ? (assigned[item.id] === item.correctBasketId ? "border-[#1B7A4E] bg-[#1B7A4E]/10" : "border-rose-500/45 bg-rose-500/10") : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}>
            <span className="text-sm font-bold">{item.label}</span>
            <div className="flex flex-wrap gap-1.5">
              {data.baskets.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setAssigned((p) => ({ ...p, [item.id]: b.id }));
                    setChecked(false);
                  }}
                  aria-pressed={assigned[item.id] === b.id}
                  className={`rounded-full border px-3 py-1 text-xs font-extrabold ${assigned[item.id] === b.id ? "border-[#C9A227] bg-[#C9A227] text-[#0A0A0A]" : "border-[var(--border-faint)]"}`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setChecked(true);
            onEvidence?.({
              eventId: `${blockId}-sort-${Date.now()}`,
              attemptId: "local",
              blockId,
              templateId: "sorting_baskets",
              templateVersion: "1.0.0",
              stage: "submitted",
              timestamp: new Date().toISOString(),
              privacyScope: "learner_private",
              payload: { correct, total: data.items.length },
            });
          }}
          className="min-h-[42px] rounded-2xl bg-[#C9A227] px-5 text-xs font-extrabold text-[#0A0A0A]"
        >
          Check Baskets
        </button>
        {checked && <span className="text-xs font-extrabold text-[#1B7A4E]">{correct}/{data.items.length} sorted accurately</span>}
      </div>
    </section>
  );
};

// =============================================================================
// 28 — Trace and Draw (with accessible non-motor text alternative)
// =============================================================================
export interface TraceAndDrawData {
  title: string;
  guideLabel: string;
  guidePathText: string;
}

export const TraceAndDraw: React.FC<{
  data: TraceAndDrawData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-28", onEvidence }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [strokeCount, setStrokeCount] = useState(0);
  const [accessibleMode, setAccessibleMode] = useState(false);
  const [altNote, setAltNote] = useState("");

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    drawingRef.current = true;
    ctx.strokeStyle = "#C9A227";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(((e.clientX - rect.left) / rect.width) * canvas.width, ((e.clientY - rect.top) / rect.height) * canvas.height);
    setStrokeCount((c) => c + 1);
  };

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.lineTo(((e.clientX - rect.left) / rect.width) * canvas.width, ((e.clientY - rect.top) / rect.height) * canvas.height);
    ctx.stroke();
  };

  const endDraw = () => {
    drawingRef.current = false;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    setStrokeCount(0);
  };

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
            <Pencil className="h-3.5 w-3.5" aria-hidden /> 28 · Trace & Draw
          </span>
          <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        </div>
        <button type="button" onClick={() => setAccessibleMode((m) => !m)} className="rounded-full border border-[var(--border-faint)] px-3.5 py-1.5 text-xs font-bold">
          {accessibleMode ? "Switch to Drawing Canvas" : "Accessible Text Alternative"}
        </button>
      </div>

      {!accessibleMode ? (
        <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold">Guide: {data.guideLabel}</span>
            <button type="button" onClick={clearCanvas} className="inline-flex items-center gap-1 font-bold text-rose-500">
              <Eraser className="h-3.5 w-3.5" aria-hidden /> Clear
            </button>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-dashed border-[#C9A227]/60 bg-[#EDE6D6] dark:bg-[#191815]">
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono-tabular text-7xl font-black opacity-15">
              {data.guidePathText}
            </div>
            <canvas
              ref={canvasRef}
              width={600}
              height={220}
              onPointerDown={startDraw}
              onPointerMove={moveDraw}
              onPointerUp={endDraw}
              onPointerLeave={endDraw}
              className="relative h-52 w-full touch-none cursor-crosshair"
            />
          </div>
          <div className="flex items-center justify-between text-xs text-[rgb(var(--color-ink-500))]">
            <span>Strokes drawn: {strokeCount} (no motor ranking)</span>
            <button
              type="button"
              onClick={() =>
                onEvidence?.({
                  eventId: `${blockId}-trace-${Date.now()}`,
                  attemptId: "local",
                  blockId,
                  templateId: "trace_and_draw",
                  templateVersion: "1.0.0",
                  stage: "interacted",
                  timestamp: new Date().toISOString(),
                  privacyScope: "learner_private",
                  payload: { strokes: strokeCount },
                })
              }
              className="rounded-full bg-[#C9A227] px-4 py-1.5 font-extrabold text-[#0A0A0A]"
            >
              Log Practice
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 space-y-2">
          <p className="text-xs font-bold">Describe the stroke direction for “{data.guideLabel}”:</p>
          <div className="field-box rounded-2xl border border-[var(--border-faint)] p-3">
            <textarea rows={3} value={altNote} onChange={(e) => setAltNote(e.target.value)} placeholder="e.g., Start top-left, trace down, then sweep right..." className="w-full resize-none text-xs outline-none" />
          </div>
        </div>
      )}
    </section>
  );
};

// =============================================================================
// 29 — Sequence Builder
// =============================================================================
export interface SequenceBuilderData {
  title: string;
  correctOrder: string[];
}

export const SequenceBuilder: React.FC<{
  data: SequenceBuilderData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-29", onEvidence }) => {
  const [items, setItems] = useState<string[]>(() =>
    data.correctOrder.length > 1 ? [...data.correctOrder.slice(1), data.correctOrder[0]] : [...data.correctOrder],
  );
  const [checked, setChecked] = useState(false);

  const move = (from: number, delta: number) => {
    const to = from + delta;
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    [next[from], next[to]] = [next[to], next[from]];
    setItems(next);
    setChecked(false);
  };
  const allCorrect = items.every((it, idx) => it === data.correctOrder[idx]);

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          29 · Sequence Builder
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="space-y-2">
        {items.map((text, idx) => (
          <div key={text} className={`flex items-center gap-3 rounded-[18px] border p-3.5 ${checked ? (text === data.correctOrder[idx] ? "border-[#1B7A4E] bg-[#1B7A4E]/10" : "border-rose-500/45 bg-rose-500/10") : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 font-mono-tabular text-xs font-black text-[#9A7815] dark:text-[#E0B93D]">
              {idx + 1}
            </span>
            <span className="flex-1 text-sm font-bold">{text}</span>
            <button type="button" disabled={idx === 0} onClick={() => move(idx, -1)} aria-label="Move up" className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint)] disabled:opacity-30">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button type="button" disabled={idx === items.length - 1} onClick={() => move(idx, 1)} aria-label="Move down" className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint)] disabled:opacity-30">
              <ArrowDown className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setChecked(true);
            onEvidence?.({
              eventId: `${blockId}-seq-${Date.now()}`,
              attemptId: "local",
              blockId,
              templateId: "sequence_builder",
              templateVersion: "1.0.0",
              stage: "submitted",
              timestamp: new Date().toISOString(),
              privacyScope: "learner_private",
              payload: { allCorrect },
            });
          }}
          className="min-h-[42px] rounded-2xl bg-[#C9A227] px-5 text-xs font-extrabold text-[#0A0A0A]"
        >
          Check Sequence
        </button>
        {checked && (
          <span className={`text-xs font-extrabold ${allCorrect ? "text-[#1B7A4E]" : "text-rose-500"}`}>
            {allCorrect ? "Perfect sequence!" : "Some steps are out of order — try adjusting them."}
          </span>
        )}
      </div>
    </section>
  );
};

// =============================================================================
// 30 — Practice Sheet
// =============================================================================
export interface PracticeSheetData {
  title: string;
  problems: { id: string; prompt: string; expected: string; hint: string }[];
}

export const PracticeSheet: React.FC<{
  data: PracticeSheetData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-30", onEvidence }) => {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);

  const isRight = (p: { id: string; expected: string }) =>
    (answers[p.id] ?? "").trim().toLowerCase() === p.expected.trim().toLowerCase();

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          30 · Practice Sheet · Formative Drill
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
      </div>
      <div className="space-y-3">
        {data.problems.map((p, idx) => (
          <div key={p.id} className="rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 text-sm font-bold">
              <span>{idx + 1}. {p.prompt}</span>
              {checked && (
                <span className={`text-xs font-extrabold ${isRight(p) ? "text-[#1B7A4E]" : "text-rose-500"}`}>
                  {isRight(p) ? "Correct" : `Expected: ${p.expected}`}
                </span>
              )}
            </div>
            <div className="field-box rounded-2xl border border-[var(--border-faint)] p-3">
              <input
                type="text"
                value={answers[p.id] ?? ""}
                onChange={(e) => {
                  setAnswers((prev) => ({ ...prev, [p.id]: e.target.value }));
                  setChecked(false);
                }}
                placeholder="Type answer..."
                className="w-full text-sm font-medium outline-none"
              />
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setChecked(true);
            onEvidence?.({
              eventId: `${blockId}-sheet-${Date.now()}`,
              attemptId: "local",
              blockId,
              templateId: "practice_sheet",
              templateVersion: "1.0.0",
              stage: "submitted",
              timestamp: new Date().toISOString(),
              privacyScope: "learner_private",
            });
          }}
          className="min-h-[42px] rounded-2xl bg-[#C9A227] px-5 text-xs font-extrabold text-[#0A0A0A]"
        >
          Check Worksheet
        </button>
        <button type="button" onClick={() => { setAnswers({}); setChecked(false); }} className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl border border-[var(--border-faint)] px-4 text-xs font-bold">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset
        </button>
      </div>
    </section>
  );
};
