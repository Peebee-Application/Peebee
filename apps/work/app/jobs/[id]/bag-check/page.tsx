"use client";

import type { WorkJob } from "@peebee/shared";
import { Camera, ChevronLeft, Minus, Plus, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../../../../lib/api";
import { ugx } from "../../../../lib/format";

type Item = { id: string; name: string; unitUgx: number };

/**
 * Bag check, at the laundry before washing: items that don't fit the bag policy are flagged with a photo and charged
 * per item from the price list once the customer approves (or come back as they are).
 */
export default function BagCheckPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [job, setJob] = useState<WorkJob | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [policy, setPolicy] = useState<string[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.workProviderJob(id).then((r) => setJob(r.job)).catch((err) => setError(errorMessage(err)));
    api.laundryCatalog().then((c) => {
      // The standard per-item price: wash, else dry clean.
      setItems(c.items.map((i) => ({ id: i.id, name: i.name, unitUgx: i.washUgx ?? i.dryCleanUgx ?? 0 })).filter((i) => i.unitUgx > 0));
      setPolicy([...new Set(c.packages.flatMap((p) => p.notAllowed))]);
    }).catch(() => {});
  }, [id]);

  const picked = useMemo(() => items.filter((i) => (counts[i.id] ?? 0) > 0), [items, counts]);
  const extra = picked.reduce((s, i) => s + i.unitUgx * (counts[i.id] ?? 0), 0);

  if (!job) return error ? <p role="alert" className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-600">{error}</p> : <p className="text-base text-ink-500">Loading…</p>;
  const l = job.laundry;
  if (!l) return <p className="text-base text-ink-500">This isn&apos;t a laundry job.</p>;
  const canFlag = job.status === "in_progress" && l.stage === "received" && l.policy?.status === "none";

  async function submit() {
    if (!photo || !picked.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      const up = await api.workProviderUploadPhoto(job!.id, photo, "before", "Items outside the bag policy");
      await api.workLaundryPolicyFlag(job!.id, { items: picked.map((i) => ({ itemId: i.id, count: counts[i.id] })), note: note.trim() || undefined, photoId: up.photo.id });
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
        <h1 className="mt-1 text-[30px] font-bold leading-tight tracking-tight text-ink">Doesn&apos;t fit bag policy</h1>
        <p className="mt-1 text-[17px] text-ink-500">Pick the items that shouldn&apos;t be in the bag. The customer approves their per-item price, or gets them back as they are.</p>
      </div>

      {policy.length ? (
        <section className="flex items-start gap-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)]">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gold/15 text-ink"><ShoppingBag size={22} aria-hidden /></span>
          <p className="text-[16px] text-ink-500"><span className="font-bold text-ink">Not in the bag: </span>{policy.join(", ")}</p>
        </section>
      ) : null}

      <section className="divide-y divide-[var(--border-faint)] rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-[var(--shadow-card)]">
        {items.map((i) => {
          const n = counts[i.id] ?? 0;
          return (
            <div key={i.id} className="flex min-h-16 items-center gap-3 px-4 py-2">
              <div className="min-w-0 flex-1"><p className="truncate text-[17px] font-semibold text-ink">{i.name}</p><p className="text-[15px] text-ink-500">{ugx(i.unitUgx)} each</p></div>
              {n > 0 ? (
                <>
                  <button type="button" aria-label={`One less ${i.name}`} disabled={!canFlag} onClick={() => setCounts((c) => ({ ...c, [i.id]: n - 1 }))} className="grid h-11 w-11 place-items-center rounded-full border border-[var(--border-faint)]"><Minus size={20} aria-hidden /></button>
                  <span className="w-6 text-center text-lg font-bold text-ink">{n}</span>
                </>
              ) : null}
              <button type="button" aria-label={`Add ${i.name}`} disabled={!canFlag} onClick={() => setCounts((c) => ({ ...c, [i.id]: n + 1 }))} className="grid h-11 w-11 place-items-center rounded-full bg-gold text-ink-gold disabled:opacity-50"><Plus size={20} aria-hidden /></button>
            </div>
          );
        })}
      </section>

      <label className="block">
        <span className="mb-2 block text-[17px] font-semibold text-ink-500">Note for the customer (optional)</span>
        <textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} disabled={!canFlag}
          className="w-full resize-none rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-4 text-lg text-ink outline-none" />
      </label>

      <input ref={file} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
      <button type="button" disabled={!canFlag} onClick={() => file.current?.click()}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-lg font-bold text-ink">
        <Camera size={22} aria-hidden />{photo ? "Photo added. Change it" : "Add a photo"}
      </button>

      <section className="flex items-baseline justify-between rounded-[28px] border border-gold/25 bg-black-700 px-5 py-5 text-white dark:bg-[rgb(var(--surface-card))]">
        <span className="text-[15px] font-bold uppercase tracking-[.14em] text-gold-400">Extra for the customer</span>
        <span className="text-[28px] font-extrabold">{ugx(extra)}</span>
      </section>

      {!canFlag && l.policy?.status !== "none" ? <p role="status" className="rounded-2xl bg-gold/10 p-3 text-base font-medium text-ink">This order was already checked.</p> : null}
      {error ? <p role="alert" className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-600">{error}</p> : null}

      <button type="button" onClick={() => void submit()} disabled={!canFlag || !photo || !picked.length || busy}
        className="flex min-h-14 w-full items-center justify-center rounded-full bg-gold px-4 text-lg font-bold text-ink-gold disabled:opacity-50">{busy ? "Sending…" : "Send to the customer"}</button>
    </div>
  );
}
