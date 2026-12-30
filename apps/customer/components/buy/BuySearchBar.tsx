"use client";

import { Mic, Search, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useStickyExpand } from "./motion";
import "../../app/buy-redesign.css";

export type BuySearchTab = { id: string; label: string };

export const BUY_SEARCH_PLACEHOLDER = "Search products, stores and brands";

type SpeechResultList = ArrayLike<ArrayLike<{ transcript: string }>>;
type SpeechRec = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: SpeechResultList }) => void) | null;
  onerror: (() => void) | null; onend: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};

/** Browser speech recognition (Web Speech API). Returns null when the browser has none, so the mic only shows. */
export function speechRecognitionCtor(): (new () => SpeechRec) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Simple voice search for Buy pages: Web Speech API when present, otherwise the mic is UI only. */
export function useSpeechSearch(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRec | null>(null);
  useEffect(() => () => recRef.current?.abort(), []);
  const toggle = useCallback(() => {
    if (recRef.current) { recRef.current.stop(); return; }
    const Ctor = speechRecognitionCtor();
    if (!Ctor) return;
    try {
      const rec = new Ctor();
      rec.lang = navigator.language || "en-US";
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (e) => {
        const parts: string[] = [];
        for (let i = 0; i < e.results.length; i++) { const t = e.results[i]?.[0]?.transcript; if (t) parts.push(t); }
        const text = parts.join(" ").trim();
        if (text) onText(text);
      };
      rec.onerror = () => { recRef.current = null; setListening(false); };
      rec.onend = () => { recRef.current = null; setListening(false); };
      recRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      recRef.current = null;
      setListening(false);
    }
  }, [onText]);
  return { listening, toggle };
}

export interface BuySearchBarProps {
  tabs: BuySearchTab[];
  activeId: string;
  onSelect: (id: string) => void;
  query: string;
  onQueryChange: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  inputId?: string;
  onFilterClick?: () => void;
  filterCount?: number;
  /** Replaces the built-in Web Speech mic (Buy home records and transcribes). */
  onMicClick?: () => void;
  micActive?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  keepOpenWhen?: boolean;
  /** Replaces the input while open, e.g. the live voice wave. */
  activeOverlay?: ReactNode;
  leadingPreview?: ReactNode;
  trailingActions?: ReactNode;
  onImagePaste?: (file: File) => void;
  containerRef?: RefObject<HTMLElement | null>;
  className?: string;
  /** Sticky dock that expands to the pane edges at the top of the scroll. */
  sticky?: boolean;
}

/**
 * One search bar for every Buy page (built from FilterSearchBar's behaviour, laid out for Buy):
 * search icon on the left with the filter pills sliding under it, then the filter button and the mic.
 * Tapping search spreads the field across the bar.
 */
export function BuySearchBar({
  tabs, activeId, onSelect, query, onQueryChange, placeholder = BUY_SEARCH_PLACEHOLDER, ariaLabel = "Filters", inputId,
  onFilterClick, filterCount = 0, onMicClick, micActive, open, onOpenChange, keepOpenWhen = false, activeOverlay,
  leadingPreview, trailingActions, onImagePaste, containerRef, className = "", sticky = true,
}: BuySearchBarProps) {
  const [localOpen, setLocalOpen] = useState(() => query.trim().length > 0);
  const rootRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  useStickyExpand(dockRef, sticky ? 70 : 100000);
  const controlled = open !== undefined;
  const isOpen = controlled ? open : localOpen;
  const setOpen = useCallback((next: boolean) => { if (!controlled) setLocalOpen(next); onOpenChange?.(next); }, [controlled, onOpenChange]);
  const expanded = isOpen || query.length > 0 || keepOpenWhen;
  const speech = useSpeechSearch(useCallback((text: string) => { onQueryChange(text); setOpen(true); }, [onQueryChange, setOpen]));
  const micOn = micActive ?? speech.listening;

  useEffect(() => {
    if (!isOpen || activeOverlay) return;
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [isOpen, activeOverlay]);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || containerRef?.current?.contains(t)) return;
      if (query.trim() === "" && !keepOpenWhen) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [isOpen, query, keepOpenWhen, containerRef, setOpen]);

  // Keep the active pill in view when it changes.
  useEffect(() => {
    const track = trackRef.current;
    const on = track?.querySelector<HTMLElement>("[aria-selected='true']");
    if (!track || !on) return;
    const left = on.offsetLeft - 12;
    if (left < track.scrollLeft || on.offsetLeft + on.offsetWidth > track.scrollLeft + track.clientWidth - 60) {
      track.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
    }
  }, [activeId]);

  return (
    <div ref={dockRef} className={`filter-search-dock buyx-sb-dock ${className}`.trim()} data-sticky-top-bar="" data-buy-no-pull="">
      <div ref={rootRef} className={`filter-search buyx-sb${expanded ? " is-open" : ""}`}>
        {tabs.length > 0 && (
          <div ref={trackRef} role="tablist" aria-label={ariaLabel} className="filter-search-tabs">
            {tabs.map((tab) => {
              const active = tab.id === activeId;
              return (
                <button
                  key={tab.id || "__all"}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelect(tab.id)}
                  className={`filter-search-tab${active ? " is-on" : ""}`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        <div className={`filter-search-drawer${expanded ? " field-box" : ""}`}>
          {expanded && activeOverlay ? (
            activeOverlay
          ) : (
            <>
              <button
                type="button"
                className="filter-search-trigger"
                aria-label={expanded ? "Search" : filterCount > 0 ? `Open search (${filterCount} active filter${filterCount === 1 ? "" : "s"})` : "Open search"}
                aria-expanded={expanded}
                onClick={() => (expanded ? inputRef.current?.focus() : setOpen(true))}
              >
                <Search size={21} strokeWidth={2.2} aria-hidden />
                {!expanded && filterCount > 0 && <span className="filter-search-badge">{filterCount}</span>}
              </button>

              {expanded && (
                <>
                  {leadingPreview}
                  <input
                    ref={inputRef}
                    id={inputId}
                    type="search"
                    value={query}
                    placeholder={placeholder}
                    aria-label={placeholder}
                    onChange={(e) => onQueryChange(e.target.value)}
                    onPaste={(e) => {
                      if (!onImagePaste) return;
                      for (const item of Array.from(e.clipboardData?.items ?? [])) {
                        if (item.type.startsWith("image/")) {
                          const f = item.getAsFile();
                          if (f) {
                            e.preventDefault();
                            onImagePaste(f);
                            return;
                          }
                        }
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        onQueryChange("");
                        setOpen(false);
                      }
                    }}
                    className="filter-search-input"
                  />
                  {query.length > 0 && (
                    <button
                      type="button"
                      className="filter-search-clear"
                      aria-label="Clear search"
                      onClick={() => {
                        onQueryChange("");
                        inputRef.current?.focus();
                      }}
                    >
                      <X size={17} aria-hidden />
                    </button>
                  )}
                  {trailingActions}
                  {onFilterClick && (
                    <button
                      type="button"
                      className="filter-search-action filter-search-filter-trigger"
                      aria-label={filterCount > 0 ? `Filters, ${filterCount} active` : "Filters"}
                      onClick={onFilterClick}
                    >
                      <SlidersHorizontal size={19} strokeWidth={2.2} aria-hidden />
                      {filterCount > 0 && <span className="filter-search-badge">{filterCount}</span>}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`filter-search-action${micOn ? " is-live" : ""}`}
                    aria-label={micOn ? "Stop voice search" : "Search by voice"}
                    aria-pressed={micOn}
                    onClick={() => {
                      if (onMicClick) onMicClick();
                      else {
                        setOpen(true);
                        speech.toggle();
                      }
                    }}
                  >
                    <Mic size={19} strokeWidth={2.2} aria-hidden />
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
