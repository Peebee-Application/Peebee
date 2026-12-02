"use client";

import type { WorkJob } from "@peebee/shared";
import { Camera, ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../../../lib/api";
import { ugx } from "../../../../lib/format";

/**
 * Counter price, at the laundry before washing, for an order the customer sent without approved Peebee bags. The
 * customer approves the new total with a slider (more is held, less is refunded) or has the laundry returned unwashed.
 */
export default function CounterPricePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [job, setJob] = useState<WorkJob | null>(null);
  const [total, setTotal] = useState("");
  const [reason, setReason] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.workProviderJob(id).then((r) => setJob(r.job)).catch((err) => setError(errorMessage(err)));
  }, [id]);

  if (!job) return error ? <p role="alert" className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-600">{error}</p> : <p className="text-base text-ink-500">Loading…</p>;
  const l = job.laundry;
  if (!l) return <p className="text-base text-ink-500">This isn&apos;t a laundry job.</p>;
  const canSend = job.status === "in_progress" && l.stage === "received" && l.policy?.status === "none" && l.hasApprovedBag === false;
  const amount = Number(total);
  const valid = total !== "" && amount !== l.goodsUgx && reason.trim().length >= 3;

  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const up = photo ? await api.workProviderUploadPhoto(job!.id, photo, "before", "Counter price") : null;
      await api.workLaundryCounter(job!.id, { totalUgx: amount, reason: reason.trim(), photoId: up?.photo.id });
      router.push(`/jobs/${encodeURIComponent(job!.id)}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/jobs/${encodeURIComponent(job.id)}`} className="inline-flex min-h-8 items-center gap-1 text-[17px] font-semibold text-ink-500"><ChevronLeft size={20} aria-hidden />Job</Link>
        <h1 className="mt-1 text-[30px] font-bold leading-tight tracking-tight text-ink">Send a new price</h1>
        <p className="mt-1 text-[17px] text-ink-500">This laundry came without a Peebee bag. The customer approves the new price, or gets it back unwashed.</p>
      </div>

      <section className="flex items-baseline justify-between rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)]">
        <span className="text-[16px] font-semibold text-ink-500">Booked price</span>
        <span className="text-[20px] font-bold text-ink">{ugx(l.goodsUgx)}</span>
      </section>

      <label className="block">
        <span className="mb-2 block text-[17px] font-semibold text-ink-500">New price (UGX)</span>
        <input inputMode="numeric" value={total} disabled={!canSend} onChange={(e) => setTotal(e.target.value.replace(/[^\d]/g, ""))}
          className="w-full rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-4 text-2xl font-bold text-ink outline-none" />
      </label>

      <label className="block">
        <span className="mb-2 block text-[17px] font-semibold text-ink-500">Reason</span>
        <textarea rows={2} maxLength={300} value={reason} disabled={!canSend} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Two heavy jackets and a duvet"
          className="w-full resize-none rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-4 text-lg text-ink outline-none" />
      </label>

      <input ref={file} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
      <button type="button" disabled={!canSend} onClick={() => file.current?.click()}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-lg font-bold text-ink">
        <Camera size={22} aria-hidden />{photo ? "Photo added. Change it" : "Add a photo (optional)"}
      </button>

      {!canSend ? <p role="status" className="rounded-2xl bg-gold/10 p-3 text-base font-medium text-ink">{l.hasApprovedBag === false ? "This order was already checked." : "This order came in Peebee bags, so its price is fixed."}</p> : null}
      {error ? <p role="alert" className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-600">{error}</p> : null}

      <button type="button" onClick={() => void submit()} disabled={!canSend || !valid || busy}
        className="flex min-h-14 w-full items-center justify-center rounded-full bg-gold px-4 text-lg font-bold text-ink-gold disabled:opacity-50">{busy ? "Sending…" : "Send to the customer"}</button>
    </div>
  );
}
