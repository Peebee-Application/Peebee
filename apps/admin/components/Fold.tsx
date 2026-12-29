"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

/**
 * A settings section that opens and closes. Long settings pages are lists of these, so a page shows its section titles
 * (or each section's main switch) and the details open on a tap. The body stays mounted while closed, so every field
 * keeps its value and the form saves exactly as before; if the browser finds a required field invalid inside a closed
 * section, that section opens so the person can see it.
 *
 * Give it either a `title`, or a `head` (for example the section's on/off switch) that stays visible beside the arrow.
 */
export function Fold({ title, head, defaultOpen = false, children }: { title?: ReactNode; head?: ReactNode; defaultOpen?: boolean; children?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  if (!children) return <section className="admin-card p-5">{head ?? title}</section>;
  const arrow = <ChevronDown className={`h-4 w-4 shrink-0 text-ink-500 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />;
  return (
    <section className="admin-card overflow-hidden">
      {head ? (
        <div className="flex min-h-14 items-center gap-3 px-5">
          <div className="min-w-0 flex-1 py-3.5">{head}</div>
          <button type="button" aria-expanded={open} aria-controls={id} aria-label={open ? "Hide details" : "Show details"} onClick={() => setOpen((o) => !o)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition hover:bg-black/[0.04]">
            {arrow}
          </button>
        </div>
      ) : (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="flex min-h-14 w-full items-center gap-3 px-5 py-3.5 text-left transition hover:bg-black/[0.015]">
          <span className="min-w-0 flex-1 text-[15px] font-extrabold text-ink">{title}</span>
          {arrow}
        </button>
      )}
      <div id={id} hidden={!open} onInvalidCapture={() => setOpen(true)} className="space-y-4 border-t border-[var(--border-faint)] px-5 py-4">{children}</div>
    </section>
  );
}
