"use client";

import { useEffect, useRef, useState } from "react";
import { searchPlaces } from "../lib/places";

export type FoundPlace = { label: string; lat: number; lng: number };

/** A search box that finds Ugandan places (Google Places when active, OpenStreetMap fallback) and reports the chosen one. */
export function PlaceSearch({ label, value, onPick, lookup }: {
  label: string; value: FoundPlace | null; onPick: (p: FoundPlace | null) => void;
  lookup?: (query: string) => FoundPlace[];
}) {
  const [query, setQuery] = useState(value?.label ?? "");
  const [results, setResults] = useState<FoundPlace[]>([]);
  const [open, setOpen] = useState(false);
  const [searched, setSearched] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!open || query.trim().length < 3) {
      setResults([]);
      return;
    }
    if (lookup) {
      setResults(lookup(query));
      setSearched(true);
      return;
    }
    let active = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      try {
        const found = await searchPlaces(query);
        if (active) {
          setResults(
            found
              .filter((r) => r.lat != null && r.lng != null)
              .slice(0, 6)
              .map((r) => ({
                label: (r.address ?? r.label).split(",").slice(0, 3).join(",").trim() || r.label,
                lat: r.lat!,
                lng: r.lng!,
              })),
          );
        }
      } catch {
        if (active) setResults([]);
      }
    }, 400);
    return () => { active = false; window.clearTimeout(timer.current); };
  }, [open, query, lookup]);

  return (
    <div className="relative space-y-1">
      <label className="text-xs font-semibold text-ink-500">{label}</label>
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setSearched(false);
          setResults([]);
          setOpen(true);
          if (value) onPick(null);
        }}
        placeholder="Search a town or place"
        className="min-h-12 w-full rounded-xl border border-[var(--border-faint)] px-3"
      />
      {open && results.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface))] shadow-lg">
          {results.map((r) => (
            <li key={`${r.lat},${r.lng}`}>
              <button
                type="button"
                onClick={() => {
                  onPick(r);
                  setQuery(r.label);
                  setOpen(false);
                }}
                className="block w-full px-3 py-2.5 text-left text-sm text-ink"
              >
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {lookup && open && searched && query.trim().length >= 3 && results.length === 0 && <p role="status" className="text-xs text-ink-500">No matching practice places.</p>}
      {value && <p className="text-xs text-green">Selected ✓</p>}
    </div>
  );
}
