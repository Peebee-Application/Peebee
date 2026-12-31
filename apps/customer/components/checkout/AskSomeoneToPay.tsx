"use client";

import type { ClearanceMode } from "@peebee/shared";
import { CheckCircle2, Send, User } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { formatUgx } from "../../lib/order-display";

export interface AskSomeoneToPayProps {
  mode: ClearanceMode;
  title: string;
  amountUgx: number;
  orderId?: string;
  listId?: string;
  entityType?: string;
  entityId?: string;
  merchantOrFacilityName?: string;
  deliveryAddress?: string;
  items?: Array<{ name: string; quantity?: number; unit_price_ugx?: number; line_total_ugx?: number }>;
  isMedicalPrivate?: boolean;
  disabled?: boolean;
  onSent?: (result: { id: string; payerName: string }) => void;
}

export function AskSomeoneToPay({
  mode,
  title,
  amountUgx,
  orderId,
  listId,
  entityType,
  entityId,
  merchantOrFacilityName,
  deliveryAddress,
  items,
  isMedicalPrivate,
  disabled = false,
  onSent,
}: AskSomeoneToPayProps) {
  const [open, setOpen] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ id: string; payerName: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const who = identifier.trim();
    if (!who || busy || disabled || amountUgx < 500) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.createClearanceRequest({
        payer_identifier: who,
        mode,
        title: title.trim() || "Peebee order",
        note: note.trim() || undefined,
        amount_ugx: Math.round(amountUgx),
        ...(orderId ? { order_id: orderId } : {}),
        ...(listId ? { list_id: listId } : {}),
        ...(entityType ? { entity_type: entityType } : {}),
        ...(entityId ? { entity_id: entityId } : {}),
        ...(merchantOrFacilityName ? { merchant_or_facility_name: merchantOrFacilityName } : {}),
        ...(deliveryAddress ? { delivery_address: deliveryAddress } : {}),
        ...(items && items.length > 0 ? { items } : {}),
        ...(isMedicalPrivate !== undefined ? { is_medical_private: isMedicalPrivate } : {}),
      });
      const result = { id: res.id, payerName: res.payer_name };
      setSent(result);
      onSent?.(result);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <section className="home-card space-y-3" aria-live="polite">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
            <CheckCircle2 className="h-5 w-5" strokeWidth={2} aria-hidden />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-base font-bold text-ink">Sent to {sent.payerName}</h2>
            <p className="text-sm leading-5 text-ink-500">
              {formatUgx(amountUgx)} is waiting in their inbox. As soon as they pay, your order moves ahead and comes directly to you.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link href="/wallet/clearance" className="font-semibold text-ink underline">
            View sent requests
          </Link>
        </div>
      </section>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled || amountUgx < 500}
        onClick={() => setOpen(true)}
        className="select-card flex w-full items-center gap-3 !px-4 !py-3.5 text-left disabled:opacity-50"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
          <Send className="h-5 w-5" strokeWidth={1.9} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-ink">Send to a Peebee user to pay</span>
          <span className="block text-xs text-ink-500">They receive this in their inbox; once paid, it comes to you</span>
        </span>
      </button>
    );
  }

  return (
    <section className="home-card space-y-3" aria-label="Send to a Peebee user to pay">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Send className="h-4 w-4 text-gold" strokeWidth={2} aria-hidden />
          <h2 className="text-base font-bold text-ink">Send to a Peebee user</h2>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="text-xs font-semibold text-ink-500"
        >
          Cancel
        </button>
      </div>
      <p className="text-sm leading-5 text-ink-500">
        Enter their Peebee <strong>@username</strong>, phone number, or email. They&apos;ll receive this {formatUgx(amountUgx)} order in their inbox to review and pay.
      </p>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <div className="space-y-1">
          <label htmlFor="ask-pay-identifier" className="block text-xs font-semibold text-ink-500">
            Peebee user
          </label>
          <div className="field-box flex items-center gap-2 rounded-xl border border-[var(--border-faint)] px-3 py-2.5">
            <User className="h-4 w-4 shrink-0 text-ink-500" aria-hidden />
            <input
              id="ask-pay-identifier"
              type="text"
              required
              autoComplete="off"
              placeholder="@username, +256..., or email"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              disabled={busy || disabled}
              className="w-full min-w-0 text-sm text-ink outline-none"
            />
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor="ask-pay-note" className="block text-xs font-semibold text-ink-500">
            Note (optional)
          </label>
          <input
            id="ask-pay-note"
            type="text"
            maxLength={300}
            placeholder="e.g. Lunch order — thank you!"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={busy || disabled}
            className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-sm text-ink outline-none"
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || disabled || !identifier.trim() || amountUgx < 500}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-gold px-4 py-3 text-sm font-bold text-ink disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden />
          {busy ? "Sending…" : `Send ${formatUgx(amountUgx)} to pay`}
        </button>
      </form>
    </section>
  );
}
