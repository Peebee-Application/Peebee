"use client";

import type { WorkCustomerAction, WorkJob, WorkPublicSettings } from "@peebee/shared";
import { Bell, Check, Clock, MessageCircle, Phone, Shield, Star, Wrench } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@peebee/shared";
import { api } from "../../lib/api";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { WorkChat } from "../work/WorkChat";
import { WorkPhotos } from "../work/WorkPhotos";
import { WorkTopUp } from "../work/WorkTopUp";
import { Notice, primaryBtn, secondaryBtn } from "../work/WorkUI";
import { formatUgx, formatWorkDate, parseWorkDate, workFailure, type WorkFailure } from "../work/work-utils";

type Detail = Awaited<ReturnType<typeof api.workJob>>;
type Offer = Detail["offers"][number];
type Sort = "best" | "cheap" | "fast";
const TAGS = ["On time", "Tidy work", "Fair price"];

export function FixJob({ detail, settings, onChanged }: { detail: Detail; settings: WorkPublicSettings | null; onChanged: () => Promise<void> }) {
  const { job, offers, actions } = detail;
  const has = (a: WorkCustomerAction) => actions.includes(a);
  const [sort, setSort] = useState<Sort>("best");
  const [chosen, setChosen] = useState<Offer | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<WorkFailure | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [topUp, setTopUp] = useState<{ needed: number; nonce: number } | null>(null);
  const [reduce, setReduce] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [problem, setProblem] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const [stars, setStars] = useState(job.rating ?? 0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const lock = useRef(false);
  const nonce = useRef(0);
  const router = useRouter();

  useRegisterNavBack(true, () => router.push("/services/fix"));
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduce(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => { mq.removeEventListener("change", apply); window.clearInterval(tick); };
  }, []);
  useEffect(() => {
    if (!chosen) return;
    api.getWallet().then((w) => setBalance(w.balance)).catch(() => setBalance(null));
  }, [chosen]);

  const expires = parseWorkDate(job.expiresAt)?.getTime() ?? 0;
  const leftMs = Math.max(0, expires - now);
  const windowOver = expires > 0 && leftMs <= 0;
  const sorted = useMemo(() => sortOffers(offers, sort), [offers, sort]);
  const holding = chosen != null && job.status === "open";

  async function run(fn: () => Promise<unknown>, success: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailure(null);
    setDone(null);
    try {
      await fn();
      setDone(success);
      setProblem(false);
      setTopUp(null);
      await onChanged();
    } catch (err) {
      const f = workFailure(err);
      setFailure(f);
      if (f.topUp && chosen) {
        nonce.current += 1;
        setTopUp({ needed: chosen.priceUgx, nonce: nonce.current });
      }
      await onChanged();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function hold() {
    if (!chosen) return;
    const seen = chosen;
    let ok = false;
    await run(async () => {
      try {
        await api.workSelectOffer(job.id, seen.id, { priceUgx: seen.priceUgx, version: seen.version ?? 1 });
        ok = true;
      } catch (err) {
        if (err instanceof ApiError && err.code === "quote_changed") {
          const price = Number(err.details?.priceUgx);
          const version = Number(err.details?.version);
          if (price > 0) setChosen({ ...seen, priceUgx: price, version: Number.isFinite(version) ? version : seen.version });
        }
        throw err;
      }
    }, `${seen.provider.name.split(" ")[0]} is confirmed. UGX ${seen.priceUgx.toLocaleString("en-UG")} is held.`);
    if (ok) setChosen(null);
  }

  const confirmNav = holding
    ? reduce
      ? { tone: "gold" as const, label: busy ? "Holding…" : "Confirm and hold", detail: formatUgx(chosen.priceUgx), disabled: busy, busy, onClick: () => void hold() }
      : { tone: "gold" as const, confirmation: true, label: "Confirm and hold", confirmationLabel: "Swipe to confirm & hold", detail: formatUgx(chosen.priceUgx), disabled: busy, busy, onClick: () => void hold() }
    : null;
  useRegisterNavPrimaryAction(confirmNav);

  const screen = cancelling ? "cancel"
    : holding ? "confirm"
    : job.status === "open" && offers.length > 0 ? "quotes"
    : job.status === "open" && !windowOver ? "waiting"
    : job.status === "open" || job.status === "expired" ? "empty"
    : job.status === "completed" || (job.status === "settled" && job.rating == null) || job.status === "disputed" ? "done"
    : "status";

  return (
    <div className="mx-auto max-w-lg space-y-4 px-4 py-4 text-ink">
      <Link href="/services/fix" className="inline-flex min-h-11 items-center text-sm font-semibold text-ink-500">‹ Fix</Link>
      <h1 className="text-4xl font-bold tracking-tight">{titleFor(screen, offers.length, job, chosen)}</h1>
      {screen === "quotes" ? <p className="text-ink-500">{job.fix?.answers.map((a) => a.answer).join(" · ") || job.service.name}{leftMs > 0 ? ` · ${minutesLeft(leftMs)} min left` : ""}</p> : null}
      {screen === "status" && job.status === "booked" && !job.arrivedAt ? <p className="text-lg text-ink-500">On the way to you</p> : null}

      <Notice text={done ?? undefined} tone="info" />
      <Notice failure={failure} inlineTopUp={!!topUp} />
      {topUp ? <WorkTopUp key={topUp.nonce} neededUgx={topUp.needed} onCredited={() => void hold()} /> : null}

      {screen === "waiting" ? <Waiting job={job} leftMs={leftMs} windowMs={Math.max(60_000, expires - (parseWorkDate(job.createdAt)?.getTime() ?? now))} onCancel={() => setCancelling(true)} busy={busy} /> : null}
      {screen === "quotes" ? <QuoteList offers={sorted} sort={setSort} active={sort} onChoose={setChosen} deadlineMinutes={settings?.fixSelectionDeadlineMinutes ?? 60} windowOver={windowOver} /> : null}
      {screen === "empty" ? <NoQuotes job={job} busy={busy} onCancel={() => setCancelling(true)} /> : null}
      {screen === "confirm" && chosen ? (
        <Confirm offer={chosen} job={job} balance={balance} busy={busy} reduce={reduce} settings={settings} onHold={() => void hold()} />
      ) : null}
      {screen === "cancel" ? <CancelTerms settings={settings} etaMinutes={chosen?.etaMinutes ?? null} busy={busy} onKeep={() => setCancelling(false)} onCancel={() => void run(() => api.workCancel(job.id, "Cancelled by customer"), "Job cancelled.")} /> : null}
      {screen === "status" ? <Status job={job} settings={settings} onCancel={has("cancel") ? () => setCancelling(true) : null} busy={busy} /> : null}
      {screen === "done" ? (
        <Done job={job} stars={stars} setStars={setStars} tags={tags} setTags={setTags} comment={comment} setComment={setComment} problem={problem} setProblem={setProblem} reason={reason} setReason={setReason} busy={busy}
          canConfirm={has("confirm")} canReport={has("report_problem")} canRate={has("rate")}
          onConfirm={() => void run(() => api.workConfirm(job.id), "Confirmed. The payment is released.")}
          onReport={() => { if (reason.trim().length < 5) return setFailure({ message: "Tell us what went wrong, in a few words.", topUp: false, upgradePending: false, disabled: false }); return run(() => api.workReportProblem(job.id, reason.trim()), "Reported. Peebee will look at it."); }}
          onRate={() => {
            if (stars < 1) return setFailure({ message: "Choose a star rating.", topUp: false, upgradePending: false, disabled: false });
            const review = [...tags, comment.trim()].filter(Boolean).join(". ");
            return run(() => api.workRate(job.id, stars, review), "Thanks. Your rating is in.");
          }}
        />
      ) : null}

      {job.status === "cancelled" || job.status === "refunded" ? <p className="text-sm text-ink-500">{job.cancelReason || "This job is closed."}</p> : null}
      {settings?.photosEnabled && ["open", "booked", "in_progress", "completed"].includes(job.status) ? <WorkPhotos jobId={job.id} settings={settings} canAdd={job.status === "open"} prompt={job.status === "open"} /> : null}
      {settings?.chatEnabled && job.provider && ["booked", "in_progress", "completed", "disputed"].includes(job.status) ? <div id="fix-chat"><WorkChat jobId={job.id} providerName={job.provider.name} /></div> : null}
    </div>
  );
}

function titleFor(screen: string, count: number, job: WorkJob, chosen: Offer | null): string {
  if (screen === "waiting") return "Your job is live";
  if (screen === "quotes") return `${count} quote${count === 1 ? "" : "s"}`;
  if (screen === "empty") return "No quotes yet";
  if (screen === "confirm") return `Confirm ${chosen?.provider.name ?? "this pro"}.`;
  if (screen === "cancel") return "Cancel this job?";
  if (screen === "done") return "Job done?";
  if (job.status === "in_progress") return `${firstName(job.provider?.name)} is working`;
  if (job.status === "booked") return `${firstName(job.provider?.name)} is on the way`;
  if (job.status === "settled") return "Job complete";
  return job.service.name;
}

function Waiting({ job, leftMs, windowMs, onCancel, busy }: { job: WorkJob; leftMs: number; windowMs: number; onCancel: () => void; busy: boolean }) {
  const pct = Math.max(4, Math.min(100, (leftMs / windowMs) * 100));
  return (
    <div className="space-y-4 text-center">
      <div className="mx-auto grid h-36 w-36 place-items-center rounded-full bg-gold/15">
        <span className="grid h-20 w-20 place-items-center rounded-full bg-gold text-ink-gold"><Wrench className="h-8 w-8" aria-hidden /></span>
      </div>
      <div>
        <h2 className="text-2xl font-bold">Waiting for quotes</h2>
        <p className="mt-1 text-ink-500">Posted to {job.fix?.tradeName.toLowerCase() ?? "fix"} pros near {job.area || "you"}.</p>
      </div>
      <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-left">
        <div className="flex items-center justify-between text-sm font-semibold">
          <span className="inline-flex items-center gap-1"><Clock className="h-4 w-4 text-gold" aria-hidden /> {minutesLeft(leftMs)} min left</span>
          <span className="text-ink-500">0 quotes so far</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]" aria-hidden><span className="block h-full bg-gold" style={{ width: `${pct}%` }} /></div>
        <p className="mt-2 flex items-center gap-2 text-xs text-ink-500"><Bell className="h-3.5 w-3.5" aria-hidden /> We will notify you when quotes arrive.</p>
      </div>
      <button type="button" disabled={busy} onClick={onCancel} className="min-h-12 w-full rounded-full border border-[var(--border-faint)] font-bold text-[rgb(var(--color-danger))] disabled:opacity-50">Cancel job</button>
    </div>
  );
}

function QuoteList({ offers, sort, active, onChoose, deadlineMinutes, windowOver }: { offers: Offer[]; sort: (s: Sort) => void; active: Sort; onChoose: (o: Offer) => void; deadlineMinutes: number; windowOver: boolean }) {
  return (
    <div className="space-y-3">
      <div className="flex gap-2" role="group" aria-label="Sort quotes">
        {([["best", "Best match"], ["cheap", "Cheapest"], ["fast", "Fastest"]] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={active === id} onClick={() => sort(id)} className={`min-h-11 rounded-full px-4 text-sm font-semibold ${active === id ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))]"}`}>{label}</button>
        ))}
      </div>
      <ul className="space-y-3">
        {offers.map((offer, index) => (
          <li key={offer.id} className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3">
            {active === "best" && index === 0 ? <p className="mb-2 inline-flex items-center gap-1 rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold text-ink-gold"><Star className="h-3 w-3" aria-hidden /> Best match</p> : null}
            <div className="flex items-start gap-3">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gold font-bold text-ink-gold">{initials(offer.provider.name)}</span>
              <div className="min-w-0 flex-1">
                <p className="font-bold">{offer.provider.name} {offer.provider.rating != null ? <Check className="inline h-4 w-4 text-gold" aria-hidden /> : null}</p>
                <p className="text-xs text-ink-500">{offer.provider.rating != null ? `${offer.provider.rating.toFixed(1)} · ${offer.provider.jobsCompleted} jobs` : "New on Peebee"}</p>
                <p className="text-xs text-ink-500">{offer.distanceKm != null ? `${offer.distanceKm} km` : "Nearby"}{offer.etaMinutes != null ? ` · ${offer.etaMinutes} min` : ""}</p>
              </div>
              <p className="shrink-0 text-right font-bold">{formatUgx(offer.priceUgx)}</p>
            </div>
            <button type="button" onClick={() => onChoose(offer)} className="mt-3 min-h-11 w-full rounded-full bg-gold font-bold text-ink-gold">Choose</button>
          </li>
        ))}
      </ul>
      {windowOver ? <p className="text-sm font-semibold text-ink" role="status">The quote window has closed. You have about {deadlineMinutes} minutes to choose one.</p> : null}
      <p className="flex gap-2 text-xs leading-relaxed text-ink-500"><Shield className="h-4 w-4 shrink-0 text-gold" aria-hidden /> Each price is the pro&apos;s quote for this job. You pay nothing until you accept one.</p>
    </div>
  );
}

function NoQuotes({ job, busy, onCancel }: { job: WorkJob; busy: boolean; onCancel: () => void }) {
  const again = `/services/fix?trade=${encodeURIComponent(job.fix?.tradeId || "plumbing")}`;
  return (
    <div className="space-y-3 text-center">
      <div className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-gold text-gold" aria-hidden>⌛</div>
      <h2 className="text-2xl font-bold">No quotes arrived</h2>
      <p className="text-ink-500">The quote window has ended. Try again with more detail or a wider time.</p>
      <Link href={again} className="flex min-h-12 items-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 text-left font-semibold"><span aria-hidden>＋</span> Add a clear photo</Link>
      <Link href={again} className="flex min-h-12 items-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 text-left font-semibold">Allow any time today</Link>
      <Link href={again} className={primaryBtn}>Post again</Link>
      <Link href={again} className={secondaryBtn}>Edit job details</Link>
      {job.status === "open" ? <button type="button" disabled={busy} onClick={onCancel} className="min-h-12 w-full rounded-full border border-[var(--border-faint)] font-bold text-[rgb(var(--color-danger))] disabled:opacity-50">Cancel job</button> : null}
    </div>
  );
}

function CancelTerms({ settings, etaMinutes, busy, onKeep, onCancel }: { settings: WorkPublicSettings | null; etaMinutes: number | null; busy: boolean; onKeep: () => void; onCancel: () => void }) {
  const free = settings?.freeCancelMinutes ?? 10;
  const fee = settings?.lateCancelFeePercent ?? 20;
  const grace = settings?.fixNoShowGraceMinutes ?? 15;
  return (
    <div className="space-y-3">
      <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-sm leading-relaxed">
        <p>Cancel is free for {free} minutes after the pro is confirmed.</p>
        <p className="mt-2">After that, {fee}% of the amount held goes to the pro. You pay the quote itself, with no extra customer fee.</p>
        <p className="mt-2">If the pro has not arrived by their ETA{etaMinutes != null ? ` (about ${etaMinutes} min)` : ""} plus {grace} minutes, you can cancel for free and the pro gets a strike.</p>
      </div>
      <button type="button" disabled={busy} onClick={onCancel} className="min-h-12 w-full rounded-full bg-[rgb(var(--color-danger))] font-bold text-white disabled:opacity-50">{busy ? "Cancelling…" : "Cancel job"}</button>
      <button type="button" disabled={busy} onClick={onKeep} className={secondaryBtn}>Keep the job</button>
    </div>
  );
}

function Confirm({ offer, job, balance, busy, reduce, settings, onHold }: { offer: Offer; job: WorkJob; balance: number | null; busy: boolean; reduce: boolean; settings: WorkPublicSettings | null; onHold: () => void }) {
  const short = balance != null && balance < offer.priceUgx;
  return (
    <div className="space-y-3">
      <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-gold font-bold text-ink-gold">{initials(offer.provider.name)}</span>
          <div>
            <p className="font-bold">{offer.provider.name} <Check className="inline h-4 w-4 text-gold" aria-hidden /></p>
            <p className="text-sm text-ink-500">{job.fix?.tradeName ?? "Fix"} · {offer.provider.rating != null ? offer.provider.rating.toFixed(1) : "New"} · {offer.provider.jobsCompleted} jobs</p>
            <p className="text-sm text-ink-500">{offer.distanceKm != null ? `${offer.distanceKm} km away` : "Nearby"}{offer.etaMinutes != null ? ` · about ${offer.etaMinutes} min` : ""}</p>
          </div>
        </div>
      </div>
      <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
        <p className="text-xs text-ink-500">Job</p>
        <p className="font-semibold">{job.fix?.answers.map((a) => a.answer).join(" · ") || job.details || job.service.name} · {job.fix?.scheduledLabel || (job.scheduledFor ? formatWorkDate(job.scheduledFor) : "ASAP")}</p>
        <div className="mt-3 flex items-center justify-between text-sm">
          <span>Pay from<br />Peebee wallet</span>
          <span className="font-semibold">{balance == null ? "…" : formatUgx(balance)}</span>
        </div>
      </div>
      <div className="rounded-3xl border border-gold/40 bg-[rgb(var(--surface-card))] p-4">
        <p className="text-xs font-bold tracking-wide text-gold">TOTAL TO HOLD</p>
        <p className="text-3xl font-bold">{formatUgx(offer.priceUgx)}</p>
        <p className="mt-1 text-xs text-ink-500">Held until you confirm the job is done. Peebee&apos;s commission stays on the pro&apos;s side.</p>
        <p className="mt-2 text-xs leading-relaxed text-ink-500">Cancel is free for {settings?.freeCancelMinutes ?? 10} minutes. After that, a {settings?.lateCancelFeePercent ?? 20}% fee applies. If they have not arrived by their ETA plus {settings?.fixNoShowGraceMinutes ?? 15} minutes, cancel is free.</p>
      </div>
      {short ? <p className="text-sm text-ink-500">Your wallet is short by {formatUgx(offer.priceUgx - (balance ?? 0))}. Top up, then confirm.</p> : null}
      {reduce ? null : <button type="button" disabled={busy} onClick={onHold} className="min-h-12 w-full rounded-full bg-[rgb(var(--surface-muted))] font-semibold disabled:opacity-50">Tap to confirm instead</button>}
    </div>
  );
}

function Status({ job, settings, onCancel, busy }: { job: WorkJob; settings: WorkPublicSettings | null; onCancel: (() => void) | null; busy: boolean }) {
  const steps = [
    { label: "Assigned", detail: job.provider ? `${job.provider.name} accepted${job.assignedAt ? ` at ${formatWorkDate(job.assignedAt)}` : ""}` : "A pro is assigned", on: true },
    { label: "On the way", detail: job.arrivedAt ? "Arrived" : "Heading to you", on: job.status === "booked" || job.status === "in_progress" || job.status === "completed" || job.status === "settled" },
    { label: "Working", detail: job.status === "in_progress" ? "Under way" : "Starts when they arrive", on: job.status === "in_progress" || job.status === "completed" || job.status === "settled" },
    { label: "Done", detail: "You confirm to release payment", on: job.status === "completed" || job.status === "settled" },
  ];
  const current = steps.filter((s) => s.on).length - 1;
  return (
    <div className="space-y-3">
      {job.provider ? (
        <div className="flex items-center gap-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-gold font-bold text-ink-gold">{initials(job.provider.name)}</span>
          <div className="min-w-0 flex-1">
            <p className="font-bold">{job.provider.name}</p>
            <p className="text-sm text-ink-500">{job.fix?.tradeName ?? "Fix"} · {job.provider.rating != null ? job.provider.rating.toFixed(1) : "New"}</p>
          </div>
          {job.providerPhone ? <a href={`tel:${job.providerPhone}`} aria-label={`Call ${job.provider.name}`} className="grid h-11 w-11 place-items-center rounded-full bg-gold text-ink-gold"><Phone className="h-5 w-5" aria-hidden /></a> : null}
          {settings?.chatEnabled ? <a href="#fix-chat" aria-label="Message" className="grid h-11 w-11 place-items-center rounded-full border border-[var(--border-faint)]"><MessageCircle className="h-5 w-5" aria-hidden /></a> : null}
        </div>
      ) : null}
      <ol className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
        {steps.map((step, i) => (
          <li key={step.label} className="flex gap-3" aria-current={i === current ? "step" : undefined}>
            <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${i <= current ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink-500"}`}>{i < current ? <Check className="h-4 w-4" /> : i + 1}</span>
            <span>
              <span className="block font-semibold">{step.label}</span>
              <span className="block text-sm text-ink-500">{step.detail}</span>
            </span>
          </li>
        ))}
      </ol>
      {job.finishCode ? (
        <div className="flex items-center justify-between gap-3 rounded-3xl border border-gold/40 bg-[rgb(var(--surface-card))] p-4">
          <p className="text-sm"><span className="block text-xs font-bold tracking-wide text-gold">FINISH CODE</span>Share it only when the work is done.</p>
          <p className="text-3xl font-bold tracking-widest">{job.finishCode}</p>
        </div>
      ) : null}
      {onCancel ? <button type="button" disabled={busy} onClick={onCancel} className="min-h-12 w-full rounded-full border border-[var(--border-faint)] font-bold text-[rgb(var(--color-danger))] disabled:opacity-50">Cancel job</button> : null}
    </div>
  );
}

function Done(props: {
  job: WorkJob; stars: number; setStars: (n: number) => void; tags: string[]; setTags: (t: string[]) => void; comment: string; setComment: (s: string) => void;
  problem: boolean; setProblem: (v: boolean) => void; reason: string; setReason: (s: string) => void; busy: boolean;
  canConfirm: boolean; canReport: boolean; canRate: boolean; onConfirm: () => void; onReport: () => void; onRate: () => void;
}) {
  const { job, stars, setStars, tags, setTags, comment, setComment, problem, setProblem, reason, setReason, busy, canConfirm, canReport, canRate, onConfirm, onReport, onRate } = props;
  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-gold font-bold text-ink-gold">{initials(job.provider?.name ?? "Pro")}</span>
          <div>
            <p className="font-bold">{job.provider?.name ?? "Your pro"} says it is done</p>
            <p className="text-sm text-ink-500">{job.fix?.answers[0]?.answer ?? job.service.name} · {formatUgx(job.heldUgx || job.priceUgx)} held</p>
          </div>
        </div>
        {canConfirm ? <button type="button" disabled={busy} onClick={onConfirm} className={primaryBtn}>{busy ? "Working…" : `Confirm & release ${formatUgx(job.heldUgx || job.priceUgx)}`}</button> : null}
        {canReport ? <button type="button" onClick={() => setProblem(!problem)} className={secondaryBtn}>Report a problem</button> : null}
        {problem ? (
          <div className="space-y-2">
            <label htmlFor="fix-problem" className="text-sm font-semibold">What went wrong?</label>
            <textarea id="fix-problem" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} className="w-full rounded-2xl border border-[var(--border-faint)]" />
            <button type="button" disabled={busy} onClick={onReport} className={secondaryBtn}>Send report</button>
          </div>
        ) : null}
      </div>
      {canRate ? (
        <div className="space-y-3">
          <p className="font-bold">How was {firstName(job.provider?.name)}?</p>
          <div className="flex gap-2" role="radiogroup" aria-label="Star rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} star${n === 1 ? "" : "s"}`} onClick={() => setStars(n)} className="grid h-11 w-11 place-items-center">
                <Star className={`h-8 w-8 ${n <= stars ? "fill-gold text-gold" : "text-ink-500"}`} />
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {TAGS.map((tag) => {
              const on = tags.includes(tag);
              return <button key={tag} type="button" aria-pressed={on} onClick={() => setTags(on ? tags.filter((t) => t !== tag) : [...tags, tag])} className={`min-h-11 rounded-full px-4 text-sm font-semibold ${on ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))]"}`}>{on ? "✓ " : ""}{tag}</button>;
            })}
          </div>
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} rows={2} placeholder="Add a comment (optional)" className="w-full rounded-3xl border border-[var(--border-faint)]" />
          <button type="button" disabled={busy || stars < 1} onClick={onRate} className={primaryBtn}>Submit rating</button>
        </div>
      ) : job.rating ? <p className="text-sm text-ink-500">You rated this {job.rating} out of 5.</p> : null}
    </div>
  );
}

function sortOffers(offers: Offer[], sort: Sort): Offer[] {
  const copy = [...offers];
  if (sort === "cheap") return copy.sort((a, b) => a.priceUgx - b.priceUgx);
  if (sort === "fast") return copy.sort((a, b) => (a.etaMinutes ?? 9_999) - (b.etaMinutes ?? 9_999));
  return copy.sort((a, b) => score(b) - score(a));
}
function score(offer: Offer): number {
  return (offer.provider.rating ?? 0) * 20 - (offer.distanceKm ?? 30);
}
function initials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "P";
}
function firstName(name: string | null | undefined): string {
  return name?.split(" ")[0] || "Your pro";
}
function minutesLeft(ms: number): number {
  return Math.max(0, Math.ceil(ms / 60_000));
}
