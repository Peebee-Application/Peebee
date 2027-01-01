"use client";

/**
 * Templates 41-48 (Peebee template pack, Jan 2027): Myth Buster, Safety Procedure, Local Glossary,
 * FAQ Drawer, Tips & Mistakes, UGX Money Calculator, Reflection Journal and Story Panels.
 * Black-and-gold lesson room style: big tap targets, minimal text, custom controls only,
 * real image areas (ImageSlot) and at most one contrasting feature section per screen.
 */

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  Footprints,
  HardHat,
  Lightbulb,
  Minus,
  Phone,
  Plus,
  RotateCcw,
  Shirt,
  ShieldCheck,
  XCircle,
  Glasses,
  Hand,
} from "lucide-react";
import type { AdaptiveTemplateId, TemplateEvidenceEvent } from "../types.js";
import { FeatureSection, ImageSlot, MediaCard, useTemplateImage, type LearnImageSlot } from "../lesson-room.js";
import { VoiceDictationField } from "../VoiceDictationField.js";

type ImagesField = { images?: Record<string, LearnImageSlot> };

export interface MythBusterData extends ImagesField {
  title: string;
  subtitle?: string;
  myths: { id: string; myth: string; fact: string; whyItMatters: string; imageUrl?: string; imageAlt?: string }[];
}
export interface SafetyProcedureData extends ImagesField {
  title: string;
  subtitle?: string;
  hazard: string;
  protectiveGear: { id: string; label: string; icon?: string }[];
  steps: { id: string; instruction: string; warning?: string; imageUrl?: string; imageAlt?: string }[];
  stopSigns: string[];
  emergency?: { label: string; phone: string };
}
export interface LocalGlossaryData extends ImagesField {
  title: string;
  subtitle?: string;
  localLanguage: string;
  terms: { id: string; term: string; localTerm: string; meaning: string; example: string; audioUrl?: string }[];
}
export interface FaqDrawerData extends ImagesField {
  title: string;
  subtitle?: string;
  faqs: { id: string; question: string; answer: string; tag?: string }[];
}
export interface TipsAndMistakesData extends ImagesField {
  title: string;
  subtitle?: string;
  tips: { id: string; text: string }[];
  mistakes: { id: string; text: string; fix: string; costUgx?: number }[];
}
export interface MoneyCalculatorData extends ImagesField {
  title: string;
  subtitle?: string;
  currency: "UGX";
  lines: { id: string; label: string; kind: "cost" | "income"; unitPriceUgx: number; quantity: number; unit: string; adjustable: boolean; min?: number; max?: number; step?: number }[];
  resultLabel: string;
  takeaway: string;
  isIllustrativeFigures: boolean;
}
export interface ReflectionJournalData extends ImagesField {
  title: string;
  subtitle?: string;
  prompts: { id: string; prompt: string; starter?: string; allowDictation: boolean }[];
  privacyNote: string;
}
export interface StoryPanelsData extends ImagesField {
  title: string;
  subtitle?: string;
  characters: { id: string; name: string; role: string }[];
  panels: { id: string; characterId: string; caption: string; speech?: string; imageUrl?: string; imageAlt: string }[];
  lesson: string;
}

type Props<T> = { data: T; blockId?: string; onEvidence?: (e: TemplateEvidenceEvent) => void };

const card = "rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-card,255_255_255))]";
const chip = "inline-flex items-center rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]";

export function formatUgx(n: number): string {
  const v = Math.round(Number.isFinite(n) ? n : 0);
  return (v < 0 ? "-" : "") + "UGX " + Math.abs(v).toLocaleString("en-US");
}

function useEvidence(templateId: AdaptiveTemplateId, blockId: string, onEvidence?: (e: TemplateEvidenceEvent) => void) {
  return (stage: TemplateEvidenceEvent["stage"], anchor?: string, payload?: Record<string, unknown>) =>
    onEvidence?.({
      eventId: blockId + "-" + Date.now(),
      attemptId: "local",
      blockId,
      templateId,
      templateVersion: "1.0.0",
      stage,
      timestamp: new Date().toISOString(),
      privacyScope: "learner_private",
      progressAnchor: anchor,
      payload,
    });
}

function Header({ label, title, subtitle, right }: { label: string; title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className={chip}>{label}</span>
        {right}
      </div>
      <h2 className="text-[22px] font-extrabold leading-tight sm:text-2xl">{title}</h2>
      {subtitle ? <p className="text-sm font-semibold opacity-70">{subtitle}</p> : null}
    </div>
  );
}

// 41 — Myth Buster ---------------------------------------------------------------
export const MythBuster: React.FC<Props<MythBusterData>> = ({ data, blockId = "tpl-41", onEvidence }) => {
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const emit = useEvidence("myth_buster", blockId, onEvidence);
  const seen = Object.values(flipped).filter(Boolean).length;
  const firstOpen = data.myths.find((m) => flipped[m.id])?.id ?? data.myths[0]?.id;
  return (
    <section aria-label={data.title} className="space-y-4">
      <Header label="Myth Buster" title={data.title} subtitle={data.subtitle} right={<span className="text-sm font-extrabold opacity-70">{seen}/{data.myths.length}</span>} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {data.myths.map((m, i) => {
          const open = Boolean(flipped[m.id]);
          const featured = m.id === firstOpen;
          const body = (
            <>
              <span className={"text-[11px] font-extrabold uppercase tracking-wider " + (open ? "text-[#1B7A4E] dark:text-[#3EC480]" : "text-rose-600 dark:text-rose-400")}>
                {open ? "Fact" : "Myth"}
              </span>
              <p className="text-[17px] font-extrabold leading-snug">{open ? m.fact : m.myth}</p>
              {open ? <p className="text-sm font-semibold opacity-75">{m.whyItMatters}</p> : null}
            </>
          );
          const toggle = () => {
            setFlipped((p) => ({ ...p, [m.id]: !p[m.id] }));
            emit(seen + 1 >= data.myths.length ? "studied" : "interacted", m.id);
          };
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={open}
              onClick={toggle}
              className={"min-h-[112px] w-full text-left transition active:scale-[0.99] " + (data.myths.length % 2 === 1 && i === data.myths.length - 1 ? "sm:col-span-2" : "")}
            >
              {m.imageUrl || m.imageAlt ? (
                <MediaCard url={m.imageUrl} alt={m.imageAlt} source="ai_generated" aspectRatio="1:1" feature={featured}>
                  {body}
                </MediaCard>
              ) : (
                <div className={card + " flex h-full flex-col gap-1.5 p-4"} {...(featured ? { "data-lr-feature-target": "" } : {})}>
                  {body}
                  <span className="mt-auto inline-flex items-center gap-1 pt-1 text-xs font-extrabold opacity-60">
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {open ? "Show myth" : "Show fact"}
                  </span>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
};

// 42 — Safety Procedure ------------------------------------------------------------
const GEAR_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "hard-hat": HardHat,
  helmet: HardHat,
  shirt: Shirt,
  vest: Shirt,
  footprints: Footprints,
  shoes: Footprints,
  glasses: Glasses,
  goggles: Glasses,
  gloves: Hand,
  hand: Hand,
};

export const SafetyProcedure: React.FC<Props<SafetyProcedureData>> = ({ data, blockId = "tpl-42", onEvidence }) => {
  const hero = useTemplateImage("hero");
  const [done, setDone] = useState<Record<string, boolean>>({});
  const emit = useEvidence("safety_procedure", blockId, onEvidence);
  const doneCount = data.steps.filter((s) => done[s.id]).length;
  return (
    <section aria-label={data.title} className="space-y-4">
      <Header label="Safety" title={data.title} subtitle={data.subtitle} right={<span className="text-sm font-extrabold opacity-70">{doneCount}/{data.steps.length}</span>} />
      <ImageSlot slot={hero ?? { source: "ai_generated", aspectRatio: "16:9", alt: data.hazard }} />
      <FeatureSection className="flex items-center gap-3">
        <AlertTriangle className="h-8 w-8 shrink-0" aria-hidden />
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider opacity-80">Danger</div>
          <div className="text-[17px] font-extrabold leading-snug">{data.hazard}</div>
        </div>
      </FeatureSection>
      {data.protectiveGear.length ? (
        <div className="grid grid-cols-3 gap-2">
          {data.protectiveGear.map((g, i) => {
            const Icon = GEAR_ICONS[(g.icon || "").toLowerCase()] ?? ShieldCheck;
            const span = data.protectiveGear.length % 3 !== 0 && i === data.protectiveGear.length - 1 && data.protectiveGear.length % 3 === 1 ? "col-span-3" : "";
            return (
              <div key={g.id} className={card + " flex flex-col items-center justify-center gap-1.5 p-3 text-center " + span}>
                <Icon className="h-8 w-8 text-[#9A7815] dark:text-[#E0B93D]" />
                <span className="text-sm font-extrabold leading-tight">{g.label}</span>
              </div>
            );
          })}
        </div>
      ) : null}
      <ol className="space-y-2">
        {data.steps.map((s, i) => {
          const on = Boolean(done[s.id]);
          return (
            <li key={s.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setDone((p) => ({ ...p, [s.id]: !p[s.id] }));
                  emit(doneCount + 1 >= data.steps.length ? "studied" : "interacted", s.id);
                }}
                className={"flex w-full items-start gap-3 rounded-[20px] border p-3.5 text-left transition " + (on ? "border-[#C9A227] bg-[#C9A227]/12" : "border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-card,255_255_255))]")}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#C9A227]/20 text-base font-black text-[#9A7815] dark:text-[#E0B93D]">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block text-[16px] font-extrabold leading-snug">{s.instruction}</span>
                  {s.warning ? <span className="mt-1 block text-sm font-semibold text-rose-600 dark:text-rose-400">{s.warning}</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {data.stopSigns.length ? (
        <div className={card + " space-y-2 p-4"}>
          <div className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400">
            <XCircle className="h-5 w-5" aria-hidden /> Stop if
          </div>
          <ul className="space-y-1.5">
            {data.stopSigns.map((s) => (
              <li key={s} className="text-[15px] font-semibold leading-snug">{s}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {data.emergency ? (
        <a href={"tel:" + data.emergency.phone.replace(/[^0-9+]/g, "")} className={card + " flex min-h-[56px] items-center justify-between gap-3 px-4 py-3"}>
          <span className="flex items-center gap-2 text-[15px] font-extrabold"><Phone className="h-5 w-5 text-[#9A7815] dark:text-[#E0B93D]" />{data.emergency.label}</span>
          <span className="font-mono-tabular text-lg font-black">{data.emergency.phone}</span>
        </a>
      ) : null}
    </section>
  );
};

// 43 — Local Glossary --------------------------------------------------------------
export const LocalGlossary: React.FC<Props<LocalGlossaryData>> = ({ data, blockId = "tpl-43", onEvidence }) => {
  const [active, setActive] = useState(data.terms[0]?.id ?? "");
  const emit = useEvidence("local_glossary", blockId, onEvidence);
  const term = data.terms.find((t) => t.id === active) ?? data.terms[0];
  return (
    <section aria-label={data.title} className="space-y-4">
      <Header label={"Words · " + data.localLanguage} title={data.title} subtitle={data.subtitle} />
      <div className="grid grid-cols-2 gap-2">
        {data.terms.map((t, i) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={t.id === term?.id}
            onClick={() => {
              setActive(t.id);
              emit("interacted", t.id);
            }}
            className={"min-h-[64px] rounded-[18px] border px-3 py-2.5 text-left transition " + (t.id === term?.id ? "border-[#C9A227] bg-[#C9A227]/12" : "border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-card,255_255_255))]") + (data.terms.length % 2 === 1 && i === data.terms.length - 1 ? " col-span-2" : "")}
          >
            <span className="block text-[16px] font-extrabold leading-tight">{t.term}</span>
            <span className="block text-sm font-bold text-[#9A7815] dark:text-[#E0B93D]">{t.localTerm}</span>
          </button>
        ))}
      </div>
      {term ? (
        <div className={card + " space-y-2 p-4"} aria-live="polite">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-black">{term.localTerm}</span>
            <span className="text-sm font-bold opacity-60">{term.term}</span>
          </div>
          <p className="text-[16px] font-semibold leading-snug">{term.meaning}</p>
          <p className="rounded-2xl bg-[#C9A227]/12 p-3 text-[15px] font-semibold italic leading-snug">{term.example}</p>
          {term.audioUrl ? <audio controls preload="none" src={term.audioUrl} className="w-full" /> : null}
        </div>
      ) : null}
    </section>
  );
};

// 44 — FAQ Drawer ------------------------------------------------------------------
export const FaqDrawer: React.FC<Props<FaqDrawerData>> = ({ data, blockId = "tpl-44", onEvidence }) => {
  const [open, setOpen] = useState<string | null>(data.faqs[0]?.id ?? null);
  const emit = useEvidence("faq_drawer", blockId, onEvidence);
  return (
    <section aria-label={data.title} className="space-y-4">
      <Header label="Questions" title={data.title} subtitle={data.subtitle} />
      <div className="space-y-2">
        {data.faqs.map((f) => {
          const isOpen = open === f.id;
          return (
            <div key={f.id} className={card + " overflow-hidden " + (isOpen ? "border-[#C9A227]" : "")}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => {
                  setOpen(isOpen ? null : f.id);
                  if (!isOpen) emit("interacted", f.id);
                }}
                className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3 text-left"
              >
                <span className="min-w-0">
                  {f.tag ? <span className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">{f.tag}</span> : null}
                  <span className="block text-[16px] font-extrabold leading-snug">{f.question}</span>
                </span>
                <ChevronDown className={"h-6 w-6 shrink-0 transition " + (isOpen ? "rotate-180" : "")} aria-hidden />
              </button>
              {isOpen ? <p className="px-4 pb-4 text-[15px] font-semibold leading-relaxed opacity-85">{f.answer}</p> : null}
            </div>
          );
        })}
      </div>
    </section>
  );
};

// 45 — Tips & Mistakes -------------------------------------------------------------
export const TipsAndMistakes: React.FC<Props<TipsAndMistakesData>> = ({ data, blockId = "tpl-45", onEvidence }) => {
  const [tab, setTab] = useState<"tips" | "mistakes">("tips");
  const [fixed, setFixed] = useState<Record<string, boolean>>({});
  const emit = useEvidence("tips_and_mistakes", blockId, onEvidence);
  return (
    <section aria-label={data.title} className="space-y-4">
      <Header label="Tips & Mistakes" title={data.title} subtitle={data.subtitle} />
      <div role="tablist" aria-label="Tips or mistakes" className="grid grid-cols-2 gap-2 rounded-[18px] bg-black/[0.05] p-1 dark:bg-white/[0.06]">
        {(["tips", "mistakes"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={"min-h-[46px] rounded-[14px] text-[15px] font-extrabold transition " + (tab === t ? "bg-[#0A0A0A] text-white dark:bg-[#C9A227] dark:text-[#0A0A0A]" : "")}
          >
            {t === "tips" ? "Do this" : "Avoid this"}
          </button>
        ))}
      </div>
      {tab === "tips" ? (
        <ul className="space-y-2">
          {data.tips.map((t, i) => (
            <li key={t.id} className={card + " flex items-start gap-3 p-4"} {...(i === 0 ? { "data-lr-feature-target": "" } : {})}>
              <Lightbulb className="mt-0.5 h-6 w-6 shrink-0 text-[#9A7815] dark:text-[#E0B93D]" aria-hidden />
              <span className="text-[16px] font-extrabold leading-snug">{t.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="space-y-2">
          {data.mistakes.map((m) => {
            const on = Boolean(fixed[m.id]);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setFixed((p) => ({ ...p, [m.id]: !p[m.id] }));
                    emit("interacted", m.id);
                  }}
                  className={"w-full rounded-[20px] border p-4 text-left transition " + (on ? "border-[#C9A227] bg-[#C9A227]/12" : "border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-card,255_255_255))]")}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="flex items-start gap-2">
                      <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden />
                      <span className="text-[16px] font-extrabold leading-snug">{m.text}</span>
                    </span>
                    {typeof m.costUgx === "number" ? <span className="shrink-0 text-right font-mono-tabular text-sm font-black text-rose-600 dark:text-rose-400">-{formatUgx(m.costUgx).replace("UGX ", "UGX ")}</span> : null}
                  </span>
                  <span className={"mt-2 block text-[15px] font-semibold leading-snug " + (on ? "" : "opacity-0 h-0 overflow-hidden mt-0")}>{m.fix}</span>
                  {!on ? <span className="mt-1 block text-xs font-extrabold opacity-60">Tap for the fix</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

// 46 — UGX Money Calculator ----------------------------------------------------------
function Stepper({ value, min, max, step, onChange, label }: { value: number; min: number; max: number; step: number; onChange: (n: number) => void; label: string }) {
  const btn = "flex h-11 w-11 items-center justify-center rounded-full bg-[#0A0A0A] text-white transition active:scale-95 disabled:opacity-30 dark:bg-[#C9A227] dark:text-[#0A0A0A]";
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={btn} aria-label={"Less " + label} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>
        <Minus className="h-5 w-5" />
      </button>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowUp") onChange(Math.min(max, value + step));
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") onChange(Math.max(min, value - step));
        }}
        onPointerDown={(e) => {
          const el = e.currentTarget;
          const set = (clientX: number) => {
            const r = el.getBoundingClientRect();
            const raw = min + ((clientX - r.left) / r.width) * (max - min);
            onChange(Math.max(min, Math.min(max, Math.round(raw / step) * step)));
          };
          set(e.clientX);
          el.setPointerCapture(e.pointerId);
          el.onpointermove = (ev) => set(ev.clientX);
          el.onpointerup = () => {
            el.onpointermove = null;
          };
        }}
        className="relative h-11 flex-1 cursor-pointer touch-none"
      >
        <div className="absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 rounded-full bg-black/10 dark:bg-white/15" />
        <div className="absolute left-0 top-1/2 h-3 -translate-y-1/2 rounded-full bg-[#C9A227]" style={{ width: pct + "%" }} />
        <div className="absolute top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-[#C9A227] bg-white shadow" style={{ left: pct + "%" }} />
      </div>
      <button type="button" className={btn} aria-label={"More " + label} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>
        <Plus className="h-5 w-5" />
      </button>
    </div>
  );
}

export const MoneyCalculator: React.FC<Props<MoneyCalculatorData>> = ({ data, blockId = "tpl-46", onEvidence }) => {
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(data.lines.map((l) => [l.id, l.quantity])));
  const emit = useEvidence("money_calculator", blockId, onEvidence);
  const totals = useMemo(() => {
    let income = 0;
    let cost = 0;
    for (const l of data.lines) {
      const v = (qty[l.id] ?? l.quantity) * l.unitPriceUgx;
      if (l.kind === "income") income += v;
      else cost += v;
    }
    return { income, cost, result: income - cost };
  }, [data.lines, qty]);
  return (
    <section aria-label={data.title} className="space-y-4">
      <Header label="Money calculator" title={data.title} subtitle={data.subtitle} />
      <FeatureSection className="space-y-1">
        <div className="text-[11px] font-extrabold uppercase tracking-wider opacity-80">{data.resultLabel}</div>
        <div className={"text-right font-mono-tabular text-[30px] font-black leading-none " + (totals.result < 0 ? "text-rose-400" : "")} aria-live="polite">
          {formatUgx(totals.result)}
        </div>
        <div className="flex justify-between text-sm font-bold opacity-80">
          <span>In {formatUgx(totals.income)}</span>
          <span>Out {formatUgx(totals.cost)}</span>
        </div>
      </FeatureSection>
      <div className="space-y-2">
        {data.lines.map((l) => {
          const q = qty[l.id] ?? l.quantity;
          return (
            <div key={l.id} className={card + " space-y-2 p-4"}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[16px] font-extrabold leading-tight">{l.label}</div>
                  <div className="text-sm font-semibold opacity-65">
                    {q} {l.unit} × {formatUgx(l.unitPriceUgx)}
                  </div>
                </div>
                <div className={"shrink-0 text-right font-mono-tabular text-[16px] font-black " + (l.kind === "income" ? "text-[#1B7A4E] dark:text-[#3EC480]" : "text-rose-600 dark:text-rose-400")}>
                  {l.kind === "income" ? "+" : "-"}
                  {formatUgx(q * l.unitPriceUgx).replace("UGX ", "UGX ")}
                </div>
              </div>
              {l.adjustable ? (
                <Stepper
                  label={l.label}
                  value={q}
                  min={l.min ?? 0}
                  max={l.max ?? Math.max(10, l.quantity * 2)}
                  step={l.step ?? 1}
                  onChange={(n) => {
                    setQty((p) => ({ ...p, [l.id]: n }));
                    emit("interacted", l.id, { quantity: n });
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      <p className="text-[15px] font-extrabold leading-snug">{data.takeaway}</p>
      {data.isIllustrativeFigures ? <p className="text-xs font-bold opacity-60">Example prices</p> : null}
    </section>
  );
};

// 47 — Reflection Journal ----------------------------------------------------------
export const ReflectionJournal: React.FC<Props<ReflectionJournalData>> = ({ data, blockId = "tpl-47", onEvidence }) => {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const emit = useEvidence("reflection_journal", blockId, onEvidence);
  return (
    <section aria-label={data.title} className="space-y-4">
      <Header label="My notes" title={data.title} subtitle={data.subtitle} />
      {data.prompts.map((p) => (
        <div key={p.id} className={card + " space-y-2 p-4"}>
          <label className="block text-[16px] font-extrabold leading-snug" htmlFor={blockId + "-" + p.id}>
            {p.prompt}
          </label>
          <VoiceDictationField
            id={blockId + "-" + p.id}
            ariaLabel={p.prompt}
            value={answers[p.id] ?? ""}
            placeholder={p.starter}
            multiline
            rows={3}
            maxLength={1200}
            onChange={(v) => {
              setAnswers((a) => ({ ...a, [p.id]: v }));
              emit("interacted", p.id);
            }}
          />
        </div>
      ))}
      <p className="flex items-center gap-2 text-sm font-bold opacity-65">
        <ShieldCheck className="h-4 w-4" aria-hidden /> {data.privacyNote}
      </p>
    </section>
  );
};

// 48 — Story Panels ----------------------------------------------------------------
function PanelImage({ panelId, url, alt }: { panelId: string; url?: string; alt: string }) {
  const slot = useTemplateImage(panelId);
  return <ImageSlot slot={slot ?? { source: "ai_generated", aspectRatio: "4:3", alt }} url={url} alt={alt} compact />;
}

export const StoryPanels: React.FC<Props<StoryPanelsData>> = ({ data, blockId = "tpl-48", onEvidence }) => {
  const [index, setIndex] = useState(0);
  const emit = useEvidence("story_panels", blockId, onEvidence);
  const people = useMemo(() => Object.fromEntries(data.characters.map((c) => [c.id, c])), [data.characters]);
  const shown = data.panels.slice(0, index + 1);
  const finished = index >= data.panels.length - 1;
  return (
    <section aria-label={data.title} className="space-y-4">
      <Header label="Story" title={data.title} subtitle={data.subtitle} right={<span className="text-sm font-extrabold opacity-70">{index + 1}/{data.panels.length}</span>} />
      <div className="space-y-3">
        {shown.map((p) => {
          const who = people[p.characterId];
          return (
            <div key={p.id} className={card + " lr-media-card"}>
              <div className="lr-media">
                <PanelImage panelId={p.id} url={p.imageUrl} alt={p.imageAlt} />
              </div>
              <div className="lr-body">
                {who ? <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">{who.name}</span> : null}
                <p className="text-[15px] font-bold leading-snug">{p.caption}</p>
                {p.speech ? <p className="rounded-2xl bg-[#C9A227]/12 px-3 py-2 text-[15px] font-extrabold leading-snug">“{p.speech}”</p> : null}
              </div>
            </div>
          );
        })}
      </div>
      {!finished ? (
        <button
          type="button"
          onClick={() => {
            setIndex((i) => Math.min(data.panels.length - 1, i + 1));
            emit(index + 2 >= data.panels.length ? "studied" : "interacted", data.panels[index + 1]?.id);
          }}
          className="min-h-[52px] w-full rounded-[18px] border-2 border-[#C9A227] text-[16px] font-extrabold text-[#9A7815] transition active:scale-[0.99] dark:text-[#E0B93D]"
        >
          What happens next?
        </button>
      ) : (
        <FeatureSection className="text-[17px] font-extrabold leading-snug">{data.lesson}</FeatureSection>
      )}
    </section>
  );
};
