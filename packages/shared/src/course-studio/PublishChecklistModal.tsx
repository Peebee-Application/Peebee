"use client";

import { Check, Send, ShieldCheck } from "lucide-react";

export type PublishChecklistItem = {
  label: string;
  detail: string;
  checked: boolean;
};

/**
 * Shared Publish Checklist confirmation modal (Screen 12).
 * Enforces explicit human review — AI drafts are never published automatically.
 */
export function PublishChecklistModal({
  courseTitle,
  items,
  publishing = false,
  onBack,
  onConfirm,
}: {
  courseTitle: string;
  items: PublishChecklistItem[];
  publishing?: boolean;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const allReady = items.every((i) => i.checked);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirm publish"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div className="w-full max-w-md space-y-4 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-2xl sm:p-6">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-gold">
            Publish
          </p>
          <h3 className="text-xl font-black text-ink">{courseTitle}</h3>
        </div>

        <div className="space-y-2.5">
          {items.map((item, idx) => (
            <div
              key={idx}
              className="flex items-center gap-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/55 p-3.5"
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                  item.checked
                    ? "bg-gold text-[#0A0A0A]"
                    : "border border-ink-500/40 bg-transparent text-transparent"
                }`}
              >
                <Check className="h-4 w-4 stroke-[3]" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-ink">{item.label}</p>
                <p className="truncate text-xs text-ink-500">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2.5 rounded-2xl border border-gold/25 bg-gold/15 px-3.5 py-2.5 text-xs font-bold text-[#7A5E08] dark:text-[#F0CF65]">
          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
          <span>AI drafts are never published automatically</span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={publishing}
            onClick={onBack}
            className="min-h-12 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-sm font-bold text-ink"
          >
            Back
          </button>
          <button
            type="button"
            disabled={publishing || !allReady}
            onClick={onConfirm}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gold text-sm font-extrabold text-[#0A0A0A] disabled:opacity-45"
          >
            <Send className="h-4 w-4" aria-hidden />
            <span>{publishing ? "Publishing…" : "Publish"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
