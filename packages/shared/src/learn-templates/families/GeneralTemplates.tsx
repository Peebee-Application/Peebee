"use client";

import React, { useState } from "react";
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Printer,
  RotateCw,
  Search,
  Sparkles,
} from "lucide-react";
import type { TemplateEvidenceEvent } from "../types.js";

// =============================================================================
// 02 — Interactive Textbook
// =============================================================================
export interface InteractiveTextbookData {
  title: string;
  subtitle?: string;
  chapters: {
    id: string;
    heading: string;
    body: string;
    keyTerm?: { term: string; definition: string };
  }[];
}

export const InteractiveTextbook: React.FC<{
  data: InteractiveTextbookData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-02", onEvidence }) => {
  const [activeId, setActiveId] = useState(data.chapters[0]?.id ?? "");
  const [readIds, setReadIds] = useState<string[]>(() => (data.chapters[0] ? [data.chapters[0].id] : []));
  const [openGlossary, setOpenGlossary] = useState<string | null>(null);
  const [notes, setNotes] = useState("");

  const active = data.chapters.find((c) => c.id === activeId) ?? data.chapters[0];
  const openChapter = (id: string) => {
    setActiveId(id);
    setReadIds((p) => (p.includes(id) ? p : [...p, id]));
    onEvidence?.({
      eventId: `${blockId}-${Date.now()}`,
      attemptId: "local",
      blockId,
      templateId: "interactive_textbook",
      templateVersion: "1.0.0",
      stage: "interacted",
      timestamp: new Date().toISOString(),
      privacyScope: "learner_private",
      progressAnchor: id,
    });
  };

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="space-y-1">
        <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
          02 · Interactive Textbook
        </span>
        <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        {data.subtitle && <p className="text-sm text-[rgb(var(--color-ink-500))]">{data.subtitle}</p>}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Chapter Tree (Desktop/Tablet) */}
        <aside className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5 shadow-[var(--shadow-card)] lg:col-span-3">
          <div className="mb-2 flex items-center justify-between text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500))]">
            <span>Contents</span>
            <span>{readIds.length}/{data.chapters.length}</span>
          </div>
          <ol className="space-y-1.5">
            {data.chapters.map((ch, idx) => (
              <li key={ch.id}>
                <button
                  type="button"
                  onClick={() => openChapter(ch.id)}
                  aria-current={ch.id === active?.id ? "page" : undefined}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-bold transition ${
                    ch.id === active?.id
                      ? "bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]"
                      : "hover:bg-[rgb(var(--surface-muted))]"
                  }`}
                >
                  <span className="truncate">{idx + 1}. {ch.heading}</span>
                  {readIds.includes(ch.id) && <Check className="h-3.5 w-3.5 shrink-0 text-[#1B7A4E]" />}
                </button>
              </li>
            ))}
          </ol>
        </aside>

        {/* Reading Column */}
        <article className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] space-y-4 lg:col-span-6">
          {active && (
            <>
              <div className="flex items-center gap-2 text-xs font-bold text-[#9A7815] dark:text-[#E0B93D]">
                <BookOpen className="h-4 w-4" aria-hidden />
                <span>Chapter Section</span>
              </div>
              <h3 className="text-lg font-extrabold">{active.heading}</h3>
              <p className="max-w-[65ch] text-sm leading-7">{active.body}</p>
              {active.keyTerm && (
                <div className="rounded-2xl border border-[#C9A227]/35 bg-[#C9A227]/10 p-3.5">
                  <button
                    type="button"
                    onClick={() => setOpenGlossary((g) => (g === active.id ? null : active.id))}
                    aria-expanded={openGlossary === active.id}
                    className="flex w-full items-center justify-between text-xs font-extrabold"
                  >
                    <span>Glossary: {active.keyTerm.term}</span>
                    {openGlossary === active.id ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                  {openGlossary === active.id && (
                    <p className="mt-2 text-xs leading-relaxed opacity-90">{active.keyTerm.definition}</p>
                  )}
                </div>
              )}
            </>
          )}
        </article>

        {/* Private Notes Pane */}
        <aside className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-2 lg:col-span-3">
          <label htmlFor={`${blockId}-notes`} className="block text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500))]">
            Private Margin Notes
          </label>
          <div className="field-box rounded-2xl border border-[var(--border-faint)] p-3">
            <textarea
              id={`${blockId}-notes`}
              rows={5}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Write a summary or question for this chapter..."
              className="w-full resize-none text-xs leading-relaxed outline-none"
            />
          </div>
        </aside>
      </div>
    </section>
  );
};

// =============================================================================
// 03 — Illustrated Explainer
// =============================================================================
export interface IllustratedExplainerData {
  title: string;
  subtitle?: string;
  visualCaption: string;
  callouts: { id: string; title: string; explanation: string; badge: string }[];
}

export const IllustratedExplainer: React.FC<{
  data: IllustratedExplainerData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-03", onEvidence }) => {
  const [selectedId, setSelectedId] = useState(data.callouts[0]?.id ?? "");
  const [understood, setUnderstood] = useState(false);
  const active = data.callouts.find((c) => c.id === selectedId) ?? data.callouts[0];

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
            03 · Illustrated Explainer
          </span>
          <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
          {data.subtitle && <p className="text-sm text-[rgb(var(--color-ink-500))]">{data.subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={() => {
            setUnderstood(true);
            onEvidence?.({
              eventId: `${blockId}-studied-${Date.now()}`,
              attemptId: "local",
              blockId,
              templateId: "illustrated_explainer",
              templateVersion: "1.0.0",
              stage: "studied",
              timestamp: new Date().toISOString(),
              privacyScope: "learner_private",
            });
          }}
          aria-pressed={understood}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-full border px-4 text-xs font-extrabold ${
            understood ? "border-[#1B7A4E] bg-[#1B7A4E]/15 text-[#1B7A4E]" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
          }`}
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          <span>{understood ? "Marked Understood" : "I Understand This"}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-start">
        <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-[var(--shadow-card)] md:col-span-6 space-y-3">
          <svg viewBox="0 0 360 220" className="w-full rounded-2xl bg-[#EDE6D6] dark:bg-[#1A1916]" role="img" aria-label={data.visualCaption}>
            <rect x="20" y="155" width="320" height="45" rx="10" fill="#8B6F47" fillOpacity="0.35" />
            <path d="M180,170 C180,120 180,85 180,45" stroke="#1B7A4E" strokeWidth="6" strokeLinecap="round" />
            <path d="M180,155 C150,165 135,180 120,188 M180,155 C210,165 225,180 240,188" stroke="#C9A227" strokeWidth="3.5" fill="none" />
            <ellipse cx="145" cy="85" rx="34" ry="16" transform="rotate(-22 145 85)" fill="#1B7A4E" fillOpacity="0.6" />
            <ellipse cx="215" cy="78" rx="34" ry="16" transform="rotate(22 215 78)" fill="#1B7A4E" fillOpacity="0.6" />
            {data.callouts.slice(0, 3).map((c, idx) => {
              const coords = [[180, 172], [180, 112], [218, 76]][idx];
              const isSel = c.id === active?.id;
              return (
                <g key={c.id} onClick={() => setSelectedId(c.id)} className="cursor-pointer">
                  <circle cx={coords[0]} cy={coords[1]} r={isSel ? 15 : 12} fill={isSel ? "#C9A227" : "#0A0A0A"} stroke="#FFFFFF" strokeWidth="2" />
                  <text x={coords[0]} y={coords[1] + 4} textAnchor="middle" fontSize="11" fontWeight="800" fill={isSel ? "#0A0A0A" : "#FFFFFF"}>
                    {idx + 1}
                  </text>
                </g>
              );
            })}
          </svg>
          <p className="text-xs text-[rgb(var(--color-ink-500))]">{data.visualCaption}</p>
        </div>

        <div className="space-y-2.5 md:col-span-6">
          {data.callouts.map((c, idx) => {
            const isSel = c.id === active?.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                aria-pressed={isSel}
                className={`w-full rounded-[20px] border p-4 text-left transition ${
                  isSel
                    ? "border-[#C9A227] bg-[#C9A227]/12 ring-2 ring-[#C9A227]/30"
                    : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold">{idx + 1}. {c.title}</span>
                  <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-0.5 text-[10px] font-extrabold uppercase">
                    {c.badge}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[rgb(var(--color-ink-500))]">{c.explanation}</p>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};

// =============================================================================
// 04 — Knowledge Cards
// =============================================================================
export interface KnowledgeCardsData {
  title: string;
  subtitle?: string;
  cards: { id: string; front: string; back: string; category: string }[];
}

export const KnowledgeCards: React.FC<{
  data: KnowledgeCardsData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-04", onEvidence }) => {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [layout, setLayout] = useState<"deck" | "grid">("deck");
  const [ratings, setRatings] = useState<Record<string, "again" | "good" | "confident">>({});

  const card = data.cards[index] ?? data.cards[0];
  const rate = (rating: "again" | "good" | "confident") => {
    if (!card) return;
    setRatings((prev) => ({ ...prev, [card.id]: rating }));
    setFlipped(false);
    setIndex((i) => (i + 1) % data.cards.length);
    onEvidence?.({
      eventId: `${blockId}-rate-${Date.now()}`,
      attemptId: "local",
      blockId,
      templateId: "knowledge_cards",
      templateVersion: "1.0.0",
      stage: "interacted",
      timestamp: new Date().toISOString(),
      privacyScope: "learner_private",
      progressAnchor: card.id,
      payload: { rating },
    });
  };

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
            04 · Knowledge Cards
          </span>
          <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        </div>
        <div className="filter-bar" role="tablist" aria-label="Card layout">
          <button type="button" role="tab" aria-selected={layout === "deck"} onClick={() => setLayout("deck")}>
            Study Deck
          </button>
          <button type="button" role="tab" aria-selected={layout === "grid"} onClick={() => setLayout("grid")}>
            All Cards ({data.cards.length})
          </button>
        </div>
      </div>

      {layout === "deck" && card ? (
        <div className="mx-auto max-w-xl space-y-4">
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="flex min-h-[220px] w-full flex-col items-center justify-center rounded-[24px] border border-[#C9A227]/45 bg-[rgb(var(--surface-card))] p-6 text-center shadow-[var(--shadow-card)] transition hover:border-[#C9A227]"
          >
            <span className="mb-3 rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 text-[11px] font-extrabold uppercase">
              {card.category} · Card {index + 1}/{data.cards.length} · {flipped ? "Answer" : "Prompt"}
            </span>
            <p className="text-lg font-extrabold leading-snug">{flipped ? card.back : card.front}</p>
            <span className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold text-[#9A7815] dark:text-[#E0B93D]">
              <RotateCw className="h-3.5 w-3.5" aria-hidden />
              <span>Tap to {flipped ? "show prompt" : "reveal answer"}</span>
            </span>
          </button>

          <div className="grid grid-cols-3 gap-2.5">
            <button type="button" onClick={() => rate("again")} className="min-h-[44px] rounded-2xl border border-rose-500/40 bg-rose-500/10 text-xs font-extrabold text-rose-600 dark:text-rose-400">
              Review Again
            </button>
            <button type="button" onClick={() => rate("good")} className="min-h-[44px] rounded-2xl border border-[#C9A227]/50 bg-[#C9A227]/15 text-xs font-extrabold text-[#9A7815] dark:text-[#E0B93D]">
              Good
            </button>
            <button type="button" onClick={() => rate("confident")} className="min-h-[44px] rounded-2xl bg-[#1B7A4E] text-xs font-extrabold text-white">
              Confident
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.cards.map((c) => (
            <div key={c.id} className="rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-2">
              <div className="flex items-center justify-between text-[11px] font-extrabold">
                <span className="text-[#9A7815] dark:text-[#E0B93D]">{c.category}</span>
                {ratings[c.id] && <span className="uppercase text-[#1B7A4E]">{ratings[c.id]}</span>}
              </div>
              <div className="text-sm font-extrabold">{c.front}</div>
              <div className="border-t border-[var(--border-faint)] pt-2 text-xs text-[rgb(var(--color-ink-500))]">{c.back}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

// =============================================================================
// 05 — Lesson Recap
// =============================================================================
export interface LessonRecapData {
  title: string;
  takeaways: { id: string; text: string; recallPrompt: string }[];
}

export const LessonRecap: React.FC<{
  data: LessonRecapData;
  blockId?: string;
  onEvidence?: (e: TemplateEvidenceEvent) => void;
}> = ({ data, blockId = "tpl-05", onEvidence }) => {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [reflection, setReflection] = useState("");
  const [saved, setSaved] = useState(false);

  return (
    <section aria-label={data.title} className="space-y-4 text-[rgb(var(--color-ink,10_10_10))]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <span className="inline-flex rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
            05 · Lesson Recap
          </span>
          <h2 className="text-xl font-extrabold sm:text-2xl">{data.title}</h2>
        </div>
        <button
          type="button"
          onClick={() => typeof window !== "undefined" && window.print()}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 text-xs font-extrabold"
        >
          <Printer className="h-4 w-4" aria-hidden />
          <span>Print Summary</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="space-y-2.5 md:col-span-7">
          {data.takeaways.map((t) => {
            const done = Boolean(checked[t.id]);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setChecked((p) => ({ ...p, [t.id]: !p[t.id] }))}
                aria-pressed={done}
                className={`flex w-full items-start gap-3 rounded-[20px] border p-4 text-left transition ${
                  done ? "border-[#1B7A4E] bg-[#1B7A4E]/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
                }`}
              >
                <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${done ? "border-[#1B7A4E] bg-[#1B7A4E] text-white" : "border-[var(--border-faint)]"}`}>
                  {done && <Check className="h-4 w-4" />}
                </span>
                <div className="space-y-1">
                  <div className="text-sm font-bold">{t.text}</div>
                  <div className="text-xs text-[rgb(var(--color-ink-500))]">Recall check: {t.recallPrompt}</div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] space-y-3 md:col-span-5">
          <label htmlFor={`${blockId}-reflect`} className="block text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500))]">
            Personal Reflection
          </label>
          <div className="field-box rounded-2xl border border-[var(--border-faint)] p-3">
            <textarea
              id={`${blockId}-reflect`}
              rows={4}
              value={reflection}
              onChange={(e) => setReflection(e.target.value)}
              placeholder="What is one concept you want to revisit?"
              className="w-full resize-none text-xs leading-relaxed outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setSaved(true);
              onEvidence?.({
                eventId: `${blockId}-recap-${Date.now()}`,
                attemptId: "local",
                blockId,
                templateId: "lesson_recap",
                templateVersion: "1.0.0",
                stage: "studied",
                timestamp: new Date().toISOString(),
                privacyScope: "learner_private",
              });
            }}
            className="min-h-[44px] w-full rounded-2xl bg-[#C9A227] text-xs font-extrabold text-[#0A0A0A]"
          >
            {saved ? "Recap Reviewed" : "Mark Lesson Reviewed"}
          </button>
        </div>
      </div>
    </section>
  );
};
