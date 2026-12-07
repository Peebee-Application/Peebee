"use client";

import { Search, X } from "lucide-react";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { useStickyExpand } from "./buy/motion";

export interface FilterTabOption {
  id: string;
  label: string;
  icon?: ReactNode;
}

export interface FilterSearchBarProps {
  tabs: FilterTabOption[];
  activeId: string;
  onSelect: (id: string) => void;
  query: string;
  onQueryChange: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  searchAriaLabel?: string;
  inputId?: string;
  maxLength?: number;
  className?: string;
  /** Controlled expanded state for the search drawer. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Keep the search drawer open (e.g. while listening to voice input or editing budget cap). */
  keepOpenWhen?: boolean;
  /** Optional container ref treated as "inside" for outside-click dismissal. */
  containerRef?: RefObject<HTMLElement | null>;
  /** Optional action buttons rendered at the right end of the expanded search field. */
  trailingActions?: ReactNode;
  /** Optional overlay replacing the search input while expanded (e.g. live voice waveform). */
  activeOverlay?: ReactNode;
  /** Optional small preview shown before the search input (e.g. searched image thumbnail). */
  leadingPreview?: ReactNode;
  /** Called when the user pastes an image directly into the search input. */
  onImagePaste?: (file: File) => void;
}

/**
 * Shared sticky dock for filter/search controls outside the Buy collection shell.
 * It keeps the control inset while resting, then expands to the content pane edges
 * as it reaches the top of the scroll viewport.
 */
export function FilterSearchDock({ children, className = "" }: { children: ReactNode; className?: string }) {
  const dockRef = useRef<HTMLDivElement>(null);
  useStickyExpand(dockRef, 70);
  return (
    <div ref={dockRef} className={`filter-search-dock ${className}`.trim()} data-sticky-top-bar="">
      {children}
    </div>
  );
}

/**
 * Universal single-bar filter + right-end expanding search control (Learn module standard).
 * Scrollable filter tabs live on the left inside the muted pill track; tapping the right-end
 * search button expands a single-fill search field leftward across the bar, and tapping outside
 * when empty retracts it cleanly.
 */
export function FilterSearchBar({
  tabs,
  activeId,
  onSelect,
  query,
  onQueryChange,
  placeholder = "Search…",
  ariaLabel = "Filter",
  searchAriaLabel = "Search",
  inputId,
  maxLength,
  className,
  open,
  onOpenChange,
  keepOpenWhen = false,
  containerRef,
  trailingActions,
  activeOverlay,
  leadingPreview,
  onImagePaste,
}: FilterSearchBarProps) {
  const [localOpen, setLocalOpen] = useState(() => query.trim().length > 0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : localOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setLocalOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  const alwaysOpen = tabs.length === 0;
  const expanded = alwaysOpen || isOpen || query.length > 0 || keepOpenWhen;

  useEffect(() => {
    if (!isOpen || activeOverlay) return;
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [isOpen, activeOverlay]);

  // Retract back to the right-end icon when the user taps outside without typing.
  useEffect(() => {
    if (!isOpen || alwaysOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (containerRef?.current?.contains(target)) return;
      if (query.trim() === "" && !keepOpenWhen) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isOpen, alwaysOpen, query, keepOpenWhen, containerRef, setOpen]);

  return (
    <div ref={rootRef} className={`filter-search ${expanded ? "is-open" : ""}${className ? ` ${className}` : ""}`}>
      {tabs.length > 0 && (
        <div role="tablist" aria-label={ariaLabel} className="filter-search-tabs">
          {tabs.map((tab) => {
            const active = tab.id === activeId;
            return (
              <button
                key={tab.id || "__all"}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelect(tab.id)}
                className={`filter-search-tab ${active ? "is-on" : ""}`}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      <div className={`filter-search-drawer ${expanded ? "field-box" : ""}`}>
        {expanded && activeOverlay ? (
          activeOverlay
        ) : (
          <>
            <button
              type="button"
              aria-label={expanded ? searchAriaLabel : `Open ${searchAriaLabel.toLowerCase()}`}
              aria-expanded={expanded}
              onClick={() => {
                if (!expanded) setOpen(true);
                else inputRef.current?.focus();
              }}
              className="filter-search-trigger"
            >
              <Search size={21} strokeWidth={2.2} aria-hidden />
            </button>

            {expanded && (
              <>
                {leadingPreview}
                <input
                  ref={inputRef}
                  id={inputId}
                  type="search"
                  value={query}
                  maxLength={maxLength}
                  onChange={(e) => onQueryChange(e.target.value)}
                  onFocus={() => {
                    if (!isOpen) setOpen(true);
                  }}
                  onPaste={(e) => {
                    if (!onImagePaste) return;
                    const items = e.clipboardData?.items;
                    if (!items) return;
                    for (const item of Array.from(items)) {
                      if (item.type.startsWith("image/")) {
                        const file = item.getAsFile();
                        if (file) {
                          e.preventDefault();
                          onImagePaste(file);
                          return;
                        }
                      }
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      onQueryChange("");
                      if (!alwaysOpen) setOpen(false);
                    }
                  }}
                  aria-label={searchAriaLabel}
                  placeholder={placeholder}
                  className="filter-search-input"
                />
                {query.length > 0 && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      onQueryChange("");
                      inputRef.current?.focus();
                    }}
                    className="filter-search-clear"
                  >
                    <X size={17} aria-hidden />
                  </button>
                )}
                {trailingActions}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
