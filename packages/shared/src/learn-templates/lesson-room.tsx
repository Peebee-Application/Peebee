"use client";

/**
 * Peebee Learn lesson room primitives (2027 design):
 * - ImageSlot: real image areas that fill their frame, with an "AI generated" / "Sourced" placeholder
 *   until a URL is attached.
 * - FeatureSection + auto feature marking: ONE contrasting section on some screens
 *   (near-black in light mode, solid gold in dark mode).
 * - Lesson room action bridge: a template (e.g. a quiz) can hand its main action ("Check answer")
 *   to the bottom nav's gold section instead of rendering an in-page button.
 */

import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Image as ImageIcon, Sparkles, Globe2 } from "lucide-react";

export type LearnImageSource = "ai_generated" | "sourced";

/** One image slot as written by the AI writer into payload.images[key]. */
export interface LearnImageSlot {
  kind: "image";
  source: LearnImageSource;
  aspectRatio: string;
  alt: string;
  /** ai_generated: the generation prompt. */
  prompt?: string;
  /** sourced: what to search for, and the licence to respect. */
  searchQuery?: string;
  licenceNote?: string;
  /** Attached once generated or sourced. */
  url?: string;
  attribution?: string;
}

/** Template-level default slot (registry metadata). */
export interface TemplateImageSlotSpec {
  key: string;
  source: LearnImageSource;
  aspectRatio: string;
  alt: string;
}

export const LESSON_ROOM_CSS = String.raw`
.lr-room{font-family:Roboto,system-ui,-apple-system,"Segoe UI",sans-serif}
.lr-img{position:relative;display:block;width:100%;overflow:hidden;border-radius:20px;background:linear-gradient(135deg,#ece8de 0%,#e0dbcf 100%);color:#9a9384;border:1px solid rgba(10,10,10,.08)}
[data-theme=dark] .lr-img,.dark .lr-img{background:linear-gradient(135deg,#343434 0%,#2a2a2a 100%);color:#7d7d7d;border-color:rgba(255,255,255,.08)}
.lr-img.lr-fill{position:absolute;inset:0;height:100%;border:0;border-radius:inherit}
.lr-img>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.lr-img .lr-glyph{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:clamp(28px,28%,72px);height:auto;aspect-ratio:1;stroke-width:1.5}
.lr-tag{position:absolute;left:8px;top:8px;display:inline-flex;align-items:center;gap:4px;max-width:calc(100% - 16px);padding:4px 8px;border-radius:999px;background:rgba(10,10,10,.72);color:#fff;font-size:10.5px;font-weight:700;line-height:1.15;z-index:1}
.lr-tag svg{width:12px;height:12px;flex:none}
.lr-tag.lr-ai svg{color:#E0B93D}.lr-tag.lr-src svg{color:#8bd3a8}
.lr-room .lr-img .lr-tag,.lr-room .lr-img .lr-tag *{color:#fff!important}.lr-room .lr-img .lr-tag.lr-ai svg{color:#E0B93D!important}.lr-room .lr-img .lr-tag.lr-src svg{color:#8bd3a8!important}
.lr-ratio{position:absolute;right:10px;bottom:8px;font-size:10.5px;font-weight:700;opacity:.8}
.lr-media-card{display:grid;grid-template-columns:35% minmax(0,1fr);align-items:stretch;overflow:hidden;border-radius:22px}
.lr-media-card>.lr-media{position:relative;min-height:120px}
.lr-media-card>.lr-media>.lr-img{position:absolute;inset:0;height:100%;border:0;border-radius:0}
.lr-media-card>.lr-body{padding:14px 16px;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:4px}
.lr-room :is([data-lr-feature="1"],[data-lr-feature="auto"]){background:#141414!important;color:#fff!important;border-color:#141414!important;box-shadow:0 10px 24px -12px rgba(0,0,0,.45)}
.lr-room :is([data-lr-feature="1"],[data-lr-feature="auto"]) *{border-color:rgba(255,255,255,.14)}
.lr-room :is([data-lr-feature="1"],[data-lr-feature="auto"]) :is(p,span,li,div,small,h1,h2,h3,h4,strong,label){color:inherit}
.lr-room :is([data-lr-feature="1"],[data-lr-feature="auto"]) :is([class*="9A7815"],[class*="E0B93D"],[class*="text-[#C9A227]"]),.lr-room :is([data-lr-feature="1"],[data-lr-feature="auto"]) svg{color:#E0B93D!important}
.lr-room :is([data-lr-feature="1"],[data-lr-feature="auto"]) :is([class*="bg-[rgb(var(--surface"],[class*="bg-white"],[class*="bg-[#FAF"],[class*="bg-[#F7"]){background:rgba(255,255,255,.08)!important}
.lr-room [data-theme=dark] :is([data-lr-feature="1"],[data-lr-feature="auto"]),.lr-room[data-theme=dark] :is([data-lr-feature="1"],[data-lr-feature="auto"]),.dark .lr-room :is([data-lr-feature="1"],[data-lr-feature="auto"]){background:#D9B23A!important;color:#141414!important;border-color:#D9B23A!important}
.lr-room [data-theme=dark] :is([data-lr-feature="1"],[data-lr-feature="auto"]) *,.lr-room[data-theme=dark] :is([data-lr-feature="1"],[data-lr-feature="auto"]) *{border-color:rgba(20,20,20,.18)}
.lr-room [data-theme=dark] :is([data-lr-feature="1"],[data-lr-feature="auto"]) :is([class*="9A7815"],[class*="E0B93D"],[class*="text-[#C9A227]"]),.lr-room [data-theme=dark] :is([data-lr-feature="1"],[data-lr-feature="auto"]) svg,.lr-room[data-theme=dark] :is([data-lr-feature="1"],[data-lr-feature="auto"]) :is([class*="9A7815"],[class*="E0B93D"],[class*="text-[#C9A227]"]),.lr-room[data-theme=dark] :is([data-lr-feature="1"],[data-lr-feature="auto"]) svg{color:#141414!important}
.lr-room [data-theme=dark] :is([data-lr-feature="1"],[data-lr-feature="auto"]) :is([class*="bg-[#C9A227]"],[class*="bg-[rgb(var(--surface"]),.lr-room[data-theme=dark] :is([data-lr-feature="1"],[data-lr-feature="auto"]) :is([class*="bg-[#C9A227]"],[class*="bg-[rgb(var(--surface"]){background:rgba(20,20,20,.1)!important}
.lr-room [aria-checked="true"],.lr-room [aria-pressed="true"],.lr-room [aria-selected="true"]{--tw-ring-shadow:0 0 #0000!important}
.lr-snap{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;margin:0 -20px;padding:0 20px;scrollbar-width:none}
.lr-snap::-webkit-scrollbar{display:none}
.lr-snap>*{scroll-snap-align:start;flex:0 0 82%}
`;

/** Injects the lesson room styles once per tree (safe to render multiple times). */
export function LessonRoomStyles() {
  return <style data-lesson-room-styles="">{LESSON_ROOM_CSS}</style>;
}

function ratioToCss(ratio: string | undefined): string {
  const m = /^(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)$/.exec(String(ratio ?? "").trim());
  return m ? m[1] + " / " + m[2] : "16 / 9";
}

export function normaliseImageSlot(raw: unknown, fallback?: Partial<TemplateImageSlotSpec>): LearnImageSlot | null {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const source = r.source === "sourced" || r.source === "ai_generated" ? r.source : fallback?.source;
  if (!source && !fallback) return null;
  const url = typeof r.url === "string" && /^(https?:\/\/|\/(?!\/))/i.test(r.url) ? r.url : undefined;
  return {
    kind: "image",
    source: (source ?? "ai_generated") as LearnImageSource,
    aspectRatio: typeof r.aspectRatio === "string" ? r.aspectRatio : fallback?.aspectRatio ?? "16:9",
    alt: typeof r.alt === "string" && r.alt ? r.alt : fallback?.alt ?? "",
    ...(typeof r.prompt === "string" ? { prompt: r.prompt } : {}),
    ...(typeof r.searchQuery === "string" ? { searchQuery: r.searchQuery } : {}),
    ...(typeof r.licenceNote === "string" ? { licenceNote: r.licenceNote } : {}),
    ...(typeof r.attribution === "string" ? { attribution: r.attribution } : {}),
    ...(url ? { url } : {}),
  };
}

export interface ImageSlotProps {
  slot?: Partial<LearnImageSlot> | null;
  /** Direct URL (e.g. a payload's imageUrl) wins over slot.url. */
  url?: string;
  alt?: string;
  source?: LearnImageSource;
  aspectRatio?: string;
  /** Fill the parent (absolute, full height) instead of keeping the aspect ratio. */
  fill?: boolean;
  className?: string;
  /** Hide the ratio label (small slots). */
  compact?: boolean;
}

/** A real image area. Shows the image when a URL exists, otherwise a neutral placeholder with its source tag and ratio. */
export function ImageSlot({ slot, url, alt, source, aspectRatio, fill, className, compact }: ImageSlotProps) {
  const src = url || slot?.url;
  const label = alt || slot?.alt || "";
  const kind: LearnImageSource = source || (slot?.source as LearnImageSource) || "ai_generated";
  const ratio = aspectRatio || slot?.aspectRatio || "16:9";
  const style = fill ? undefined : { aspectRatio: ratioToCss(ratio) };
  return (
    <div
      className={"lr-img" + (fill ? " lr-fill" : "") + (className ? " " + className : "")}
      style={style}
      role="img"
      aria-label={label || (kind === "sourced" ? "Sourced image" : "AI generated image")}
      data-image-source={kind}
      data-image-state={src ? "ready" : "placeholder"}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={label} loading="lazy" decoding="async" />
      ) : (
        <>
          <span className={"lr-tag " + (kind === "sourced" ? "lr-src" : "lr-ai")}>
            {kind === "sourced" ? <Globe2 aria-hidden /> : <Sparkles aria-hidden />}
            {kind === "sourced" ? "Sourced" : "AI generated"}
          </span>
          <ImageIcon className="lr-glyph" aria-hidden />
          {!compact && <span className="lr-ratio">{ratio}</span>}
        </>
      )}
    </div>
  );
}

/** Image + text card: the image column takes 35% of the card and fills its full height. */
export function MediaCard({
  slot,
  url,
  alt,
  source,
  aspectRatio,
  children,
  className,
  feature,
}: Omit<ImageSlotProps, "fill" | "className"> & { children: React.ReactNode; className?: string; feature?: boolean }) {
  return (
    <div
      className={"lr-media-card border border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-card,255_255_255))] " + (className ?? "")}
      {...(feature ? { "data-lr-feature-target": "" } : {})}
    >
      <div className="lr-media">
        <ImageSlot slot={slot} url={url} alt={alt} source={source} aspectRatio={aspectRatio} compact />
      </div>
      <div className="lr-body">{children}</div>
    </div>
  );
}

/** Explicit contrasting feature section (near-black / solid gold). */
export function FeatureSection({ children, className, as: Tag = "div" }: { children: React.ReactNode; className?: string; as?: "div" | "section" }) {
  return (
    <Tag data-lr-feature="1" className={"rounded-[22px] p-4 " + (className ?? "")}>
      {children}
    </Tag>
  );
}

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * For templates whose layout.featureSection is true: if the renderer has not marked its own feature
 * section, mark the first card-like block so exactly one contrasting section appears.
 */
export function useAutoFeatureSection(ref: React.RefObject<HTMLElement | null>, enabled: boolean, key: unknown) {
  useIsoLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.querySelectorAll('[data-lr-feature="auto"]').forEach((el) => el.removeAttribute("data-lr-feature"));
    if (!enabled) {
      root.querySelectorAll('[data-lr-feature="1"]').forEach((el) => el.setAttribute("data-lr-feature", "off"));
      return;
    }
    if (root.querySelector('[data-lr-feature="1"]')) return;
    const candidates = Array.from(
      root.querySelectorAll<HTMLElement>('[data-lr-feature-target], [class*="rounded-[24px]"], [class*="rounded-[22px]"], [class*="rounded-[20px]"], [class*="rounded-2xl"]'),
    ).filter((el) => {
      if (el.closest(".lr-img") || el.querySelector("input,textarea")) return false;
      const r = el.getBoundingClientRect();
      return el.hasAttribute("data-lr-feature-target") || (r.width === 0 && r.height === 0) || (r.height >= 56 && r.height <= 420);
    });
    const target = candidates.find((el) => el.hasAttribute("data-lr-feature-target")) ?? candidates[0];
    if (target) target.setAttribute("data-lr-feature", "auto");
  });
}

// ---------------------------------------------------------------------------
// Template image context: renderers ask for a slot by key.
// ---------------------------------------------------------------------------

const TemplateImagesContext = createContext<{ images: Record<string, LearnImageSlot>; specs: TemplateImageSlotSpec[] }>({ images: {}, specs: [] });

export function TemplateImagesProvider({ payload, specs, children }: { payload: unknown; specs: TemplateImageSlotSpec[]; children: React.ReactNode }) {
  const value = useMemo(() => {
    const raw = payload && typeof payload === "object" ? (payload as { images?: unknown }).images : undefined;
    const images: Record<string, LearnImageSlot> = {};
    for (const spec of specs) {
      const slot = normaliseImageSlot(raw && typeof raw === "object" ? (raw as Record<string, unknown>)[spec.key] : undefined, spec);
      if (slot) images[spec.key] = slot;
    }
    if (raw && typeof raw === "object") {
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (!images[k]) {
          const slot = normaliseImageSlot(v);
          if (slot) images[k] = slot;
        }
      }
    }
    return { images, specs };
  }, [payload, specs]);
  return <TemplateImagesContext.Provider value={value}>{children}</TemplateImagesContext.Provider>;
}

export function useTemplateImage(key: string): LearnImageSlot | undefined {
  return useContext(TemplateImagesContext).images[key];
}

export function useTemplateImages() {
  return useContext(TemplateImagesContext);
}

// ---------------------------------------------------------------------------
// Bottom-nav action bridge
// ---------------------------------------------------------------------------

export interface LessonRoomAction {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}

type ActionSetter = (owner: string, action: LessonRoomAction | null) => void;
const LessonRoomActionContext = createContext<ActionSetter | null>(null);

export const LessonRoomActionProvider = LessonRoomActionContext.Provider;

/** True when rendered inside a lesson room that can host the main action in its nav. */
export function useInLessonRoom(): boolean {
  return useContext(LessonRoomActionContext) !== null;
}

/** Registers this template's main action in the lesson room nav (no-op outside the room). */
export function useLessonRoomAction(owner: string, action: LessonRoomAction | null) {
  const set = useContext(LessonRoomActionContext);
  const latest = useRef(action);
  latest.current = action;
  const label = action?.label ?? null;
  const disabled = action?.disabled ?? false;
  useEffect(() => {
    if (!set) return;
    if (label === null) {
      set(owner, null);
      return;
    }
    set(owner, { label, disabled, onPress: () => latest.current?.onPress() });
  }, [set, owner, label, disabled]);
  useEffect(() => () => set?.(owner, null), [set, owner]);
}
