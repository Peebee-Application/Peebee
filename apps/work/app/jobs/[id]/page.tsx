"use client";

import type { WorkJob, WorkPublicSettings, WorkStaffMember } from "@peebee/shared";
import { Phone } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { StatusBadge } from "../../../components/StatusBadge";
import { api, errorMessage } from "../../../lib/api";
import { JobChat } from "../../../components/JobChat";
import { JobPhotos } from "../../../components/JobPhotos";
import { ShareLocation } from "../../../components/ShareLocation";
import { estimatedEarnings, parseDbTime, ugx, whenLabel } from "../../../lib/format";
import Link from "next/link";

export default function JobPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [job, setJob] = useState<WorkJob | null>(null);
  const [role, setRole] = useState<"owner" | "staff">("owner");
  const [staff, setStaff] = useState<WorkStaffMember[]>([]);
  const [flags, setFlags] = useState<WorkPublicSettings | null>(null);
  const [quote, setQuote] = useState("");
  const [eta, setEta] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.workProviderJob(id);
      setJob(res.job);
      setRole(res.role);
      if (res.role === "owner") api.workStaff().then((s) => setStaff(s.staff.filter((m) => m.status === "active"))).catch(() => {});
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);

  useEffect(() => { load(); }, [load]); // eslint-disable-line react-hooks/set-state-in-effect -- load this job after mount
  useEffect(() => { api.workCatalog().then((r) => setFlags(r.settings)).catch(() => {}); }, []);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!job) return error ? <div className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-600" role="alert">{error}</div> : <p className="text-base text-ink-500">Loading…</p>;

  const owner = role === "owner";
  const btn = "w-full min-h-16 rounded-2xl bg-gold text-xl font-black text-ink-gold shadow transition active:scale-[0.98] disabled:opacity-50";
  const quoteNum = Number(quote);
  const laundry = job.laundry ?? null;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <h1 className="text-xl font-black text-ink">{job.service.name}{job.quantity > 1 ? ` × ${job.quantity}` : ""}</h1>
        <StatusBadge status={job.status} />
      </div>

      {error && <div className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-600" role="alert">{error}</div>}

      <section className="home-card space-y-2 p-4 text-base font-medium text-ink-500">
        {job.address ? (
          <p><span className="font-black text-ink">Where: </span>{job.address}{job.area && job.area !== job.address ? ` (${job.area})` : ""}</p>
        ) : (
          <p>
            <span className="font-black text-ink">Area: </span>
            {job.area || "Nearby area"}
            {job.distanceKm != null ? ` · about ${job.distanceKm} km away` : ""}
            <span className="block text-sm text-ink-500">Exact address is shared once the customer picks your quote.</span>
          </p>
        )}
        <p><span className="font-black text-ink">When: </span>{whenLabel(job.scheduledFor)}</p>
        {job.details && <p><span className="font-black text-ink">Details: </span>{job.details}</p>}
        {job.pricingMode === "quote" && job.priceUgx === 0
          ? <p><span className="font-black text-ink">Call-out fee: </span>{ugx(job.calloutFeeUgx)}</p>
          : <p><span className="font-black text-ink">You earn: </span>{ugx(estimatedEarnings(job))} <span>({ugx(job.priceUgx)} less {job.commissionPercent}%)</span></p>}
        {job.workerName && <p><span className="font-black text-ink">Assigned to: </span>{job.workerName}</p>}
        {job.customer && (
          <p className="flex items-center gap-1.5">
            <span className="font-black text-ink">Customer: </span>{job.customer.name}
            {job.customer.phone && <a href={`tel:${job.customer.phone}`} className="ml-1 inline-flex items-center gap-1 font-black text-gold"><Phone className="h-3.5 w-3.5" aria-hidden />{job.customer.phone}</a>}
          </p>
        )}
        {job.disputeReason && <p className="text-red-600"><span className="font-black">Reported problem: </span>{job.disputeReason}</p>}
      </section>

      {owner && staff.length > 0 && ["assigned", "booked"].includes(job.status) && (
        <section className="home-card space-y-2 p-4">
          <label className="block space-y-1">
            <span className="text-base font-bold text-ink-500">Assign to a team member</span>
            <select defaultValue="" disabled={busy} onChange={(e) => e.target.value && run(() => api.workAssignWorker(job.id, e.target.value))} className="w-full text-lg font-medium text-ink outline-none">
              <option value="" disabled>Choose…</option>
              {staff.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
            </select>
          </label>
        </section>
      )}

      {job.hasVoiceNote ? <VoiceNote jobId={job.id} /> : null}

      {owner && job.status === "open" && job.matchingMode === "customer_picks" && job.pricingMode === "quote" && (
        <section className="space-y-3">
          {job.expiresAt ? <QuoteClock expiresAt={job.expiresAt} now={now} /> : null}
          {job.quotesFull ? <p className="text-lg font-bold text-ink" role="status">Quotes are full.</p> : null}
          <label className="field-box block rounded-2xl px-4 py-3">
            <span className="text-base font-bold text-ink-500">Your quote (UGX){job.service.type === "fix" && flags?.fixMinQuoteUgx ? ` · at least ${ugx(flags.fixMinQuoteUgx)}` : ""}</span>
            <input inputMode="numeric" value={quote} onChange={(e) => setQuote(e.target.value.replace(/\D/g, ""))} className="w-full border-0 bg-transparent p-0 text-lg font-medium text-ink outline-none" aria-label="Your quote in UGX" />
          </label>
          <label className="field-box block rounded-2xl px-4 py-3">
            <span className="text-base font-bold text-ink-500">Minutes until you arrive</span>
            <input inputMode="numeric" value={eta} onChange={(e) => setEta(e.target.value.replace(/\D/g, ""))} className="w-full border-0 bg-transparent p-0 text-lg font-medium text-ink outline-none" aria-label="Minutes until you arrive" />
          </label>
          <button type="button" disabled={busy || !quoteNum || (job.service.type === "fix" && !!flags?.fixMinQuoteUgx && quoteNum < flags.fixMinQuoteUgx) || !!job.quotesFull} onClick={() => run(() => api.workOfferOnJob(job.id, { priceUgx: quoteNum, ...(eta ? { etaMinutes: Number(eta) } : {}) }))} className={btn}>{job.quotesFull ? "Quotes are full" : "Send quote"}</button>
        </section>
      )}

      {owner && job.status === "assigned" && job.pricingMode === "quote" && (
        <section className="home-card space-y-3 p-4">
          <label className="block space-y-1">
            <span className="text-base font-bold text-ink-500">Your quote for the whole job (UGX)</span>
            <input inputMode="numeric" value={quote} onChange={(e) => setQuote(e.target.value.replace(/\D/g, ""))} className="w-full text-lg font-medium text-ink outline-none" />
          </label>
          <button type="button" disabled={busy || !quoteNum} onClick={() => run(() => api.workQuote(job.id, quoteNum))} className={btn}>Send quote</button>
        </section>
      )}

      {job.status === "booked" && flags?.trackingEnabled && !job.arrivedAt && !laundry && (
        <button type="button" disabled={busy} onClick={() => run(() => api.workArrived(job.id))} className="w-full min-h-14 rounded-2xl border border-[var(--border-faint)] text-lg font-black text-ink transition active:scale-[0.98] disabled:opacity-50">I&apos;ve arrived</button>
      )}
      {job.status === "booked" && job.arrivedAt && <p className="text-base font-black text-green">Arrived. The customer knows.</p>}
      {job.status === "booked" && !laundry && <button type="button" disabled={busy} onClick={() => run(() => api.workStartJob(job.id))} className={btn}>Start job</button>}

      {laundry && <LaundryStages job={job} busy={busy} btn={btn} run={run} />}

      {job.status === "in_progress" && !laundry && (
        <section className="home-card space-y-3 p-4">
          <label className="block space-y-1">
            <span className="text-base font-bold text-ink-500">Note for the customer (optional)</span>
            <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="w-full resize-none text-lg font-medium text-ink outline-none" />
          </label>
          {job.service.type === "fix" && flags?.fixFinishCodeRequired !== false && (
            <label className="field-box block rounded-2xl px-4 py-3">
              <span className="text-base font-bold text-ink-500">Finish code from the customer</span>
              <input inputMode="numeric" autoComplete="one-time-code" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))} className="w-full border-0 bg-transparent p-0 text-3xl font-black tracking-widest text-ink outline-none" aria-label="Finish code" />
            </label>
          )}
          <button type="button" disabled={busy || (job.service.type === "fix" && flags?.fixFinishCodeRequired !== false && code.length !== 4)} onClick={() => run(() => api.workCompleteJob(job.id, note.trim() || undefined, code || undefined))} className={btn}>Mark as finished</button>
        </section>
      )}

      {job.status === "completed" && <p className="text-base font-medium text-ink-500">Finished. Paid when the customer confirms{job.confirmBy ? `, or automatically ${whenLabel(job.confirmBy)}` : ""}.</p>}
      {job.status === "settled" && <p className="text-base font-black text-green">Paid out to your wallet.</p>}

      {flags?.trackingEnabled && !laundry && <ShareLocation jobId={job.id} active={["booked", "in_progress"].includes(job.status)} />}
      {flags?.photosEnabled && <JobPhotos jobId={job.id} canAdd={["booked", "in_progress", "completed"].includes(job.status)} maxPhotos={flags.maxPhotosPerJob} />}
      {flags?.chatEnabled && job.status !== "open" && <div id="chat" />}
      {flags?.chatEnabled && job.status !== "open" && <JobChat jobId={job.id} canSend={["assigned", "quoted", "booked", "in_progress", "completed", "disputed"].includes(job.status)} />}

      {owner && ["assigned", "quoted", "booked"].includes(job.status) && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!confirm("Cancel this job? It may be offered to another provider, or the customer refunded.")) return;
            setBusy(true);
            setError(null);
            try {
              await api.workProviderCancel(job.id);
              // The job is no longer yours, so there is nothing left to show here.
              router.push("/jobs");
            } catch (err) {
              setError(errorMessage(err));
              setBusy(false);
              await load();
            }
          }}
          className="w-full min-h-14 rounded-2xl border border-red-500/40 text-lg font-black text-red-600 transition active:scale-[0.98] disabled:opacity-50"
        >
          Cancel job
        </button>
      )}
    </div>
  );
}

function QuoteClock({ expiresAt, now }: { expiresAt: string; now: number }) {
  const left = parseDbTime(expiresAt).getTime() - now;
  if (left <= 0) return <p className="text-lg font-bold text-ink" role="status">The quote window has closed.</p>;
  const mins = Math.floor(left / 60_000);
  const secs = Math.floor((left % 60_000) / 1000);
  return <p className="text-lg font-bold text-ink" role="timer">{mins}:{String(secs).padStart(2, "0")} left to quote</p>;
}

function VoiceNote({ jobId }: { jobId: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    api.workVoiceBlob(jobId).then((blob) => {
      if (cancelled) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    }).catch(() => { if (!cancelled) setError("The voice note couldn't be played. Try again."); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [jobId]);
  return (
    <section className="home-card space-y-2 p-4">
      <h2 className="text-base font-black uppercase tracking-wider text-ink-500">Voice note</h2>
      {error ? <p className="text-base font-bold text-red-600" role="alert">{error}</p> : null}
      {src ? <audio controls src={src} className="w-full" /> : !error ? <p className="text-base text-ink-500">Loading the voice note…</p> : null}
    </section>
  );
}

type ManualStage = "received" | "washing" | "ready" | "delivery_requested" | "out_for_delivery" | "delivered";
const STAGE_STEPS: { from: string; to: ManualStage; label: string; hint: string }[] = [
  { from: "booked", to: "received", label: "Bags received", hint: "Confirm when the bags arrive." },
  { from: "received", to: "washing", label: "Start washing", hint: "Check the bags first. Anything outside the bag policy can be flagged." },
  { from: "washing", to: "ready", label: "Packed back in the bags", hint: "Pack the clean clothes back into the same bags they came in." },
  { from: "ready", to: "delivery_requested", label: "Request delivery", hint: "A Peebee rider is sent to collect the bags and take them home." },
  { from: "delivery_requested", to: "out_for_delivery", label: "Handed to rider", hint: "Tap when the rider has the bags." },
];

/** Laundry, like a food order: riders carry the customer's bags both ways. One button for each stage the customer follows. */
function LaundryStages({ job, busy, btn, run }: { job: WorkJob; busy: boolean; btn: string; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [pin, setPin] = useState("");
  const l = job.laundry!;
  if (!["booked", "in_progress"].includes(job.status)) return null;
  const check = `/jobs/${encodeURIComponent(job.id)}/bag-check`;
  const noBag = l.hasApprovedBag === false;
  const unwashed = l.policy?.kind === "counter" && l.policy.status === "return_as_is";
  const bagBadge = l.hasApprovedBag == null ? null : (
    <p className={`home-card p-4 text-base font-bold ${noBag ? "text-ink" : "text-ink-500"}`}>
      {noBag ? "No Peebee bag. You can send a new price after you check the laundry." : "Sent in approved Peebee bags."}
    </p>
  );
  if (l.stage === "received" && l.policy?.status === "awaiting_approval") {
    return l.policy.kind === "counter"
      ? <p role="status" className="home-card p-4 text-base font-bold text-ink">Waiting for the customer to approve the new price of {ugx(l.goodsUgx + l.policy.extraUgx)}, or to have the laundry returned unwashed.</p>
      : <p role="status" className="home-card p-4 text-base font-bold text-ink">Waiting for the customer to approve {ugx(l.policy.extraUgx)} for items outside the bag policy, or to have them returned as they are.</p>;
  }
  if (l.stage === "received" && unwashed) {
    return (
      <section className="space-y-3">
        <p className="text-base font-medium text-ink-500">The customer asked for the laundry back unwashed. Pack it back in the bags.</p>
        <button type="button" disabled={busy} onClick={() => run(() => api.workLaundryStage(job.id, "ready"))} className={btn}>Packed back in the bags</button>
      </section>
    );
  }
  if (l.stage === "out_for_delivery") {
    // With a rider leg, the customer's handover PIN marks it delivered and pays you; without one, you mark it.
    return l.legs?.delivery
      ? <p className="home-card p-4 text-base font-medium text-ink-500">On its way. You&apos;re paid when the customer receives the bags.</p>
      : <button type="button" disabled={busy} onClick={() => run(() => api.workLaundryStage(job.id, "delivered"))} className={btn}>Delivered</button>;
  }
  const next = STAGE_STEPS.find((s) => s.from === l.stage);
  if (!next) return null;
  const pickup = l.legs?.pickup;
  const pickupDone = pickup && ["Handover", "Settle"].includes(pickup.stage);
  const needsCode = next.to === "received" && !!pickup && !pickupDone;
  const riderOnTheWay = needsCode && !["Deliver", "Arrived", "PickedUp"].includes(pickup.stage);
  return (
    <section className="space-y-3">
      {["booked", "received"].includes(l.stage) ? bagBadge : null}
      <p className="text-base font-medium text-ink-500">{
        needsCode
          ? (riderOnTheWay
            ? "A rider is bringing the bags. When they arrive, ask for the 4-digit code and confirm."
            : "Ask the rider for the 4-digit code, then confirm the bags arrived.")
          : next.hint
      }{l.policy?.status === "return_as_is" && l.stage === "received" ? " The flagged items go back as they are." : ""}</p>
      {needsCode ? (
        <>
          <label htmlFor="laundry-receive-pin" className="block text-base font-bold text-ink">Receive code</label>
          <input
            id="laundry-receive-pin"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="1234"
            className="min-h-14 w-full rounded-2xl border border-[var(--border-faint)] px-4 text-center text-2xl font-bold tracking-[0.4em] outline-none focus:border-gold"
          />
          <button type="button" disabled={busy || pin.length !== 4 || riderOnTheWay} onClick={() => run(() => api.workLaundryStage(job.id, "received", pin))} className={btn}>Bags received</button>
        </>
      ) : (
        <button type="button" disabled={busy} onClick={() => run(() => api.workLaundryStage(job.id, next.to))} className={btn}>{next.label}</button>
      )}
      {l.stage === "received" && l.policy?.status === "none" ? (
        noBag
          ? <Link href={`/jobs/${encodeURIComponent(job.id)}/counter`} className="flex min-h-14 w-full items-center justify-center rounded-2xl border border-[var(--border-faint)] text-lg font-black text-ink">Send a new price</Link>
          : <Link href={check} className="flex min-h-14 w-full items-center justify-center rounded-2xl border border-[var(--border-faint)] text-lg font-black text-ink">Doesn&apos;t fit bag policy</Link>
      ) : null}
    </section>
  );
}
