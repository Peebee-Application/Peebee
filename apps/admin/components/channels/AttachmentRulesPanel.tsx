"use client";

import { clampAttachmentMax, type StreamAttachmentRules } from "@peebee/shared";
import { Minus, Paperclip, Plus } from "lucide-react";
import { CARD, SectionHead, SwitchRow } from "./ui";

/** Two or three choices side by side; the chosen one fills gold. */
function Segmented<T extends string>({ label, hint, value, options, disabled, onChange, testId }: {
  label: string; hint?: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; disabled: boolean; onChange: (v: T) => void; testId: string;
}) {
  return (
    <div className="space-y-2 border-t border-[var(--border-faint)] pt-4">
      <div>
        <p className="text-sm font-bold text-ink">{label}</p>
        {hint && <p className="text-xs text-ink-500">{hint}</p>}
      </div>
      <div role="radiogroup" aria-label={label} data-testid={testId} className="grid gap-1 rounded-2xl bg-[rgb(var(--surface-muted))] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button key={o.value} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onChange(o.value)}
              className={`h-11 truncate rounded-xl px-3 text-sm font-bold transition disabled:opacity-60 ${on ? "bg-gold text-[#111] shadow-sm" : "text-ink-500 hover:text-ink"}`}>
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Admin › Channels › Attach to stream: how many items a creator may pin to a stream or video, and which. */
export function AttachmentRulesPanel({ rules, disabled, onChange }: { rules: StreamAttachmentRules; disabled: boolean; onChange: (next: StreamAttachmentRules) => void }) {
  const set = (patch: Partial<StreamAttachmentRules>) => onChange({ ...rules, ...patch });
  const max = clampAttachmentMax(rules.maxStreamAttachments);
  const step = (d: number) => set({ maxStreamAttachments: clampAttachmentMax(max + d) });
  return (
    <section className={CARD} data-testid="attach-rules">
      <SectionHead icon={<Paperclip className="h-5 w-5" />} title="Attach to stream" hint="Items creators pin to a live stream or video" />
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-bold text-ink">Max attached items</p>
          <p className="text-xs text-ink-500">Per live stream or video, 1 to 10</p>
        </div>
        <div className="flex shrink-0 items-center gap-2" data-testid="attach-max">
          <button type="button" aria-label="Fewer items" disabled={disabled || max <= 1} onClick={() => step(-1)}
            className="grid h-11 w-11 place-items-center rounded-full bg-[rgb(var(--surface-muted))] text-ink transition active:scale-95 disabled:opacity-40"><Minus className="h-5 w-5" /></button>
          <output aria-live="polite" className="w-10 text-center text-2xl font-extrabold tabular-nums text-ink" data-testid="attach-max-value">{max}</output>
          <button type="button" aria-label="More items" disabled={disabled || max >= 10} onClick={() => step(1)}
            className="grid h-11 w-11 place-items-center rounded-full bg-gold text-[#111] transition active:scale-95 disabled:opacity-40"><Plus className="h-5 w-5" /></button>
        </div>
      </div>
      <Segmented label="Product button" value={rules.productCtaLabel} disabled={disabled} testId="attach-label"
        options={[{ value: "buy", label: "Buy" }, { value: "add_to_cart", label: "Add to cart" }]} onChange={(v) => set({ productCtaLabel: v })} />
      <Segmented label="Products and dishes creators can attach" value={rules.attachableSellerScope} disabled={disabled} testId="attach-scope"
        options={[{ value: "any", label: "Any seller" }, { value: "own", label: "Only their own" }]} onChange={(v) => set({ attachableSellerScope: v })} />
      <SwitchRow title="Private Clarion circles" hint="Off keeps attachments to public Clarion items" on={rules.allowPrivateCircles} disabled={disabled} onChange={(v) => set({ allowPrivateCircles: v })} />
    </section>
  );
}
