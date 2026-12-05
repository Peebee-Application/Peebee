"use client";

import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export interface FilterTabOption {
  id: string;
  label: string;
}

/**
 * Single rectangular pill filter bar with a right-end search button.
 * Clicking the search button expands a single-fill search field leftward across the bar;
 * clicking outside when unfocused/empty retracts it back to the right-end icon button.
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
}: {
  tabs: FilterTabOption[];
  activeId: string;
  onSelect: (id: string) => void;
  query: string;
  onQueryChange: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  searchAriaLabel?: string;
}) {
  const [open, setOpen] = useState(() => query.trim().length > 0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const expanded = open || query.length > 0;

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  // Retract back to the right-end icon when the user clicks outside without typing.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node) && query.trim() === "") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, query]);

  return (
    <div ref={rootRef} className={`ln-filter-search ${expanded ? "is-open" : ""}`}>
      <div role="tablist" aria-label={ariaLabel} className="ln-filter-search-tabs">
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          return (
            <button
              key={tab.id || "__all"}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(tab.id)}
              className={`ln-seg-tab ${active ? "is-on" : ""}`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className={`ln-filter-search-drawer ${expanded ? "field-box" : ""}`}>
        <button
          type="button"
          aria-label={expanded ? searchAriaLabel : `Open ${searchAriaLabel.toLowerCase()}`}
          aria-expanded={expanded}
          onClick={() => {
            if (!expanded) setOpen(true);
            else inputRef.current?.focus();
          }}
          className="ln-filter-search-trigger"
        >
          <Search size={19} strokeWidth={2.2} aria-hidden />
        </button>

        {expanded && (
          <>
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onBlur={() => {
                // Keep open if text is entered; outside tap handles collapsing cleanly.
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  onQueryChange("");
                  setOpen(false);
                }
              }}
              aria-label={searchAriaLabel}
              placeholder={placeholder}
              className="ln-filter-search-input"
            />
            {query.length > 0 && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  onQueryChange("");
                  inputRef.current?.focus();
                }}
                className="ln-filter-search-clear"
              >
                <X size={17} aria-hidden />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
