"use client";

import { useState } from "react";
import { Award, Banknote, Check, Gift, Globe, Link2, Lock, Save, X } from "lucide-react";
import { formatUGX } from "./studio-ui";

export type PricingDraft = {
  monetizationType: "free" | "paid" | "certificate_paid";
  priceAmount: number;
  visibility: "private" | "unlisted" | "public";
  rightsConfirmed: boolean;
};

/**
 * Shared Pricing & publish drawer (Screen 11).
 * Renders as a right slide-over drawer on desktop and a rounded bottom sheet with grab handle on mobile.
 */
export function PricingPublishDrawer({
  courseTitle,
  initial,
  platformFeePct = 10,
  saving = false,
  onClose,
  onSave,
}: {
  courseTitle: string;
  initial: PricingDraft;
  platformFeePct?: number;
  saving?: boolean;
  onClose: () => void;
  onSave: (draft: PricingDraft) => void;
}) {
  const [draft, setDraft] = useState<PricingDraft>(initial);

  const effectivePrice =
    draft.monetizationType === "free" ? 0 : Math.max(0, Math.round(draft.priceAmount || 0));
  const platformFee = Math.round((effectivePrice * platformFeePct) / 100);
  const netEarnings = Math.max(0, effectivePrice - platformFee);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pricing and publish"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-stretch sm:justify-end"
    >
      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-2xl sm:max-h-none sm:w-[440px] sm:rounded-none sm:rounded-l-3xl">
        {/* Grab handle on mobile */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden>
          <span className="h-1.5 w-12 rounded-full bg-ink-500/25" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-faint)] px-5 py-4">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.14em] text-gold">
              {courseTitle}
            </p>
            <h3 className="text-xl font-black text-ink">Pricing &amp; publish</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pricing drawer"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink hover:border-gold"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Monetization tiles */}
          <div className="space-y-2">
            <span className="text-xs font-bold text-ink-500">Monetization</span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "free", label: "Free", hint: "UGX 0", icon: Gift },
                  { id: "paid", label: "Paid", hint: "Full course", icon: Banknote },
                  { id: "certificate_paid", label: "Cert. paid", hint: "Certificate", icon: Award },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = draft.monetizationType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDraft({ ...draft, monetizationType: opt.id })}
                    className={`flex flex-col items-start gap-1 rounded-2xl border p-3 text-left transition ${
                      active
                        ? "border-gold bg-gold/10 ring-1 ring-gold/30"
                        : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/40 hover:border-gold/40"
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 ${active ? "text-gold" : "text-ink-500"}`}
                      aria-hidden
                    />
                    <span className="text-xs font-extrabold text-ink">{opt.label}</span>
                    <span className="text-[11px] text-ink-500">{opt.hint}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Price input & fee breakdown */}
          {draft.monetizationType !== "free" && (
            <>
              <div className="space-y-2">
                <label htmlFor="studio-price-ugx" className="text-xs font-bold text-ink-500">
                  Price
                </label>
                <div className="field-box flex items-center justify-between gap-2 rounded-2xl border-2 border-gold/65 bg-[rgb(var(--surface-input))] px-4 py-3 shadow-sm">
                  <span className="text-sm font-bold text-ink-500">UGX</span>
                  <input
                    id="studio-price-ugx"
                    type="number"
                    min={0}
                    step={500}
                    value={draft.priceAmount}
                    onChange={(e) =>
                      setDraft({ ...draft, priceAmount: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-full bg-transparent text-right text-2xl font-black tabular-nums text-ink outline-none"
                  />
                </div>
              </div>

              <div className="divide-y divide-[var(--border-faint)] rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/55 px-4 text-sm">
                <div className="flex items-center justify-between py-3">
                  <span className="text-ink-500">Course price</span>
                  <span className="font-bold tabular-nums text-ink">{formatUGX(effectivePrice)}</span>
                </div>
                <div className="flex items-center justify-between py-3">
                  <span className="text-ink-500">Platform fee ({platformFeePct}%)</span>
                  <span className="font-bold tabular-nums text-ink">
                    − {formatUGX(platformFee)}
                  </span>
                </div>
                <div className="flex items-center justify-between py-3.5">
                  <span className="font-extrabold text-ink">You earn</span>
                  <span className="text-lg font-black tabular-nums text-gold">
                    {formatUGX(netEarnings)}
                  </span>
                </div>
              </div>
            </>
          )}

          {/* Visibility tiles */}
          <div className="space-y-2">
            <span className="text-xs font-bold text-ink-500">Visibility</span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "private", label: "Private", icon: Lock },
                  { id: "unlisted", label: "Unlisted", icon: Link2 },
                  { id: "public", label: "Public", icon: Globe },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = draft.visibility === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDraft({ ...draft, visibility: opt.id })}
                    className={`flex flex-col items-start gap-1.5 rounded-2xl border p-3 text-left transition ${
                      active
                        ? "border-gold bg-gold/10 ring-1 ring-gold/30"
                        : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/40 hover:border-gold/40"
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 ${active ? "text-gold" : "text-ink-500"}`}
                      aria-hidden
                    />
                    <span className="text-xs font-extrabold text-ink">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Rights confirmation */}
          <label
            className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3.5 transition ${
              draft.rightsConfirmed
                ? "border-gold bg-gold/10"
                : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/40"
            }`}
          >
            <input
              type="checkbox"
              checked={draft.rightsConfirmed}
              onChange={(e) => setDraft({ ...draft, rightsConfirmed: e.target.checked })}
              className="sr-only"
            />
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 ${
                draft.rightsConfirmed
                  ? "border-gold bg-gold text-[#0A0A0A]"
                  : "border-ink-500/40"
              }`}
            >
              {draft.rightsConfirmed && <Check className="h-4 w-4 stroke-[3]" />}
            </span>
            <span className="text-sm font-bold text-ink">Video rights confirmed</span>
          </label>
        </div>

        {/* Sticky footer */}
        <div className="grid grid-cols-2 gap-2.5 border-t border-[var(--border-faint)] px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-sm font-bold text-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || !draft.rightsConfirmed}
            onClick={() => onSave(draft)}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gold text-sm font-extrabold text-[#0A0A0A] disabled:opacity-45"
          >
            <Save className="h-4 w-4" aria-hidden />
            <span>{saving ? "Saving…" : "Save"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
