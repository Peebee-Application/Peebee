"use client";

import { Search, X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

// Faithful copy of apps/customer/components/FilterSearchBar.tsx (same class names, same shared
// .filter-search styles from packages/shared/filter-bar.css). Buy-only extras (voice overlay,
// image paste, sticky dock) are left out; the provider bar only needs tabs plus search.

export interface FilterTabOption {
  id: string;
  label: string;
  icon?: ReactNode;
}

export function FilterSearchBar({
  tabs,
  activeId,
  onSelect,
  query,
  onQueryChange,
  placeholder = "Search…",
  ariaLabel = "Filter",
  searchAriaLabel = "Search",
  className,
}: {
  tabs: FilterTabOption[];
  activeId: string;
  onSelect: (id: string) => void;
  query: string;
  onQueryChange: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  searchAriaLabel?: string;
  className?: string;
}) {
  const [isOpen, setOpen] = useState(() => query.trim().length > 0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const alwaysOpen = tabs.length === 0;
  const expanded = alwaysOpen || isOpen || query.length > 0;
  const openSearch = useCallback(() => setOpen(true), []);

  useEffect(() => {
    if (!isOpen) return;
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [isOpen]);

  // Retract back to the right-end icon when the user taps outside without typing.
  useEffect(() => {
    if (!isOpen || alwaysOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (query.trim() === "") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isOpen, alwaysOpen, query]);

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
        <button
          type="button"
          aria-label={expanded ? searchAriaLabel : `Open ${searchAriaLabel.toLowerCase()}`}
          aria-expanded={expanded}
          onClick={() => {
            if (!expanded) openSearch();
            else inputRef.current?.focus();
          }}
          className="filter-search-trigger"
        >
          <Search size={21} strokeWidth={2.2} aria-hidden />
        </button>

        {expanded && (
          <>
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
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
          </>
        )}
      </div>
    </div>
  );
}
