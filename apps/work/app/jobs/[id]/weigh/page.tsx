"use client";

import type { WorkJob } from "@peebee/shared";
import { Calculator, Check, ChevronLeft, Scale, WashingMachine } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../../../lib/api";
import { ugx, whenLabel } from "../../../../lib/format";

const plain = (n: number) => Math.round(n).toLocaleString("en-UG");

/** Weigh a laundry bag at pickup. A price change goes to the customer to approve before washing starts. */
export default function WeighPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [job, setJob] = useState<WorkJob | null>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [kg, setKg] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.workProviderJob(id).then((r) => {
      setJob(r.job);
      if (r.job.laundry?.weighedKg != null) setKg(String(r.job.laundry.weighedKg));
    }).catch((err) => setError(errorMessage(err)));
    api.laundryCatalog().then((c) => setRate(c.settings.extraKgUgx ?? null)).catch(() => {});
  }, [id]);

  if (!job) return error ? <p role="alert" className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-600">{error}</p> : <p className="text-base text-ink-500">Loading…</p>;
  const l = job.laundry;
  if (!l) return <p className="text-base text-ink-500">This isn&apos;t a laundry job.</p>;

  const bags = l.lines.filter((x) => x.kind === "package");
  const bagsUgx = bags.reduce((s, b) => s + b.lineTotalUgx, 0);
  const itemsUgx = l.lines.filter((x) => x.kind === "item").reduce((s, b) => s + b.lineTotalUgx, 0);
  const included = bags.reduce((s, b) => s + (b.maxKg ?? 0) * b.count, 0);
  const weight = Number(kg.replace(",", "."));
  const valid = Number.isFinite(weight) && weight >= 0.1 && weight <= 500;
  const overKg = valid && included > 0 ? Math.max(0, Math.ceil(Math.round((weight - included) * 10) / 10)) : 0;
  const extraUgx = overKg * (rate ?? 0);
  const total = l.bookedGoodsUgx + extraUgx;
  const net = total - Math.round((total * job.commissionPercent) / 100) - l.providerRideUgx;
  const bag = bags[0];
  const bagName = bag ? `${bag.name}${bag.minKg != null && bag.maxKg != null ? ` (${plain(bag.minKg)} – ${plain(bag.maxKg)} kg)` : ""}` : null;
  const canWeigh = job.status === "in_progress" && (l.stage === "picked_up" || l.stage === "weighed") && l.weightStatus !== "approved";

  async function confirm() {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.workLaundryWeigh(job!.id, Math.round(weight * 10) / 10);
      router.push(`/jobs/${encodeURIComponent(job!.id)}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/jobs/${encodeURIComponent(job.id)}`} className="inline-flex min-h-8 items-center gap-1 text-[17px] font-semibold text-ink-500"><ChevronLeft size={20} aria-hidden />Jobs</Link>
        <h1 className="mt-1 text-[30px] font-bold leading-tight tracking-tight text-ink">Weigh &amp; confirm</h1>
      </div>

      <section className="flex items-center gap-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3 shadow-[var(--shadow-card)]">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gold/15 text-ink"><WashingMachine size={24} aria-hidden /></span>
        <div className="min-w-0">
          <p className="text-[17px] font-semibold text-ink">Laundry pickup</p>
          <p className="truncate text-[15px] text-ink-500">{job.area || job.address} · {whenLabel(job.scheduledFor)}</p>
        </div>
      </section>

      <label className="block">
        <span className="mb-2 block text-[17px] font-semibold text-ink-500">Weight at pickup</span>
        <span className="flex min-h-16 items-center justify-between gap-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-4 shadow-[var(--shadow-card)]">
          <input inputMode="decimal" autoFocus value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.,]/g, ""))} placeholder="0.0" aria-label="Weight in kg"
            className="min-w-0 flex-1 bg-transparent text-[32px] font-extrabold text-ink outline-none" disabled={!canWeigh || busy} />
          <span className="text-[22px] text-ink-500">kg</span>
        </span>
      </label>

      <section className="flex flex-col gap-2 rounded-[28px] border border-gold/25 bg-black-700 px-5 py-6 text-white dark:bg-[rgb(var(--surface-card))]">
        <p className="flex items-center gap-2 text-[15px] font-bold uppercase tracking-[.14em] text-gold-400"><Calculator size={18} aria-hidden />Laundry total</p>
        <p className="text-right text-[36px] font-extrabold tracking-tight"><small className="mr-2 text-[18px] font-bold opacity-70">UGX</small>{plain(total)}</p>
        {bagName && valid ? (
          <p className="mt-1 flex items-center gap-2.5 border-t border-white/15 pt-3 text-[17px] text-white/80">
            {overKg > 0 ? <Scale size={20} aria-hidden /> : <Check size={20} strokeWidth={2.6} aria-hidden />}
            {overKg > 0 ? `${plain(overKg)} kg over ${bag!.name}` : `Within ${bagName}`}
          </p>
        ) : null}
      </section>

      <section className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 text-[17px] shadow-[var(--shadow-card)]">
        {bags.length ? <Row label={bags.length === 1 && bags[0].count === 1 ? bags[0].name : "Bags"} value={plain(bagsUgx)} /> : null}
        {itemsUgx ? <Row label="Items" value={plain(itemsUgx)} /> : null}
        <Row label="Extra kg" value={plain(extraUgx)} />
        <Row label={`You get after ${job.commissionPercent}%`} value={ugx(net)} />
      </section>

      {l.weightStatus === "awaiting_approval" ? (
        <p role="status" className="rounded-2xl bg-gold/10 p-3 text-base font-medium text-ink">Waiting for the customer to approve {ugx(job.heldUgx + l.weightDiffUgx)}. You can weigh again until they do.</p>
      ) : null}
      {error ? <p role="alert" className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-600">{error}</p> : null}

      <div className="flex gap-3">
        <Link href={`/jobs/${encodeURIComponent(job.id)}#chat`} className="flex min-h-14 flex-1 items-center justify-center rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 text-lg font-bold text-ink">Report issue</Link>
        <button type="button" onClick={() => void confirm()} disabled={!canWeigh || !valid || busy}
          className="flex min-h-14 flex-1 items-center justify-center rounded-full bg-gold px-4 text-lg font-bold text-ink-gold disabled:opacity-50">{busy ? "Saving…" : "Confirm weight"}</button>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex items-baseline justify-between gap-3"><span>{label}</span><span className="font-bold">{value}</span></div>;
}
