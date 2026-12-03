"use client";

import { ChevronDown, Clock, Search } from "lucide-react";

/**
 * The Rides "Where to?" bar: a big grey search field, with an optional
 * white time pill on the right that opens the when-picker.
 */
export function RideWhereField({
  label,
  onSearch,
  whenLabel,
  whenOpen,
  onToggleWhen,
  showClock = true,
}: {
  label: string;
  onSearch: () => void;
  whenLabel?: string;
  whenOpen?: boolean;
  onToggleWhen?: () => void;
  /** Show the clock beside the time. Off for a plain "Now". */
  showClock?: boolean;
}) {
  return (
    <div className="ride-where flex items-center gap-2 rounded-[18px] p-1.5 pl-4">
      <button type="button" onClick={onSearch} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left">
        <Search className="h-[22px] w-[22px] shrink-0 text-ink" strokeWidth={2.2} aria-hidden />
        <span className="truncate text-[19px] font-bold tracking-tight text-ink">{label}</span>
      </button>
      {whenLabel && onToggleWhen ? (
        <button
          type="button"
          onClick={onToggleWhen}
          aria-expanded={!!whenOpen}
          aria-controls="ride-when"
          className={`ride-when-btn${showClock ? " is-set" : ""} flex h-11 shrink-0 items-center gap-1.5 rounded-[13px] px-3 text-[13px] font-bold text-ink`}
        >
          {showClock ? <Clock className="h-4 w-4" aria-hidden /> : null} {whenLabel}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${whenOpen ? "rotate-180" : ""}`} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
