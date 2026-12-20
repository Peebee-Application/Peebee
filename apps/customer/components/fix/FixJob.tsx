"use client";

import type {
  WorkBoostTier,
  WorkCustomerAction,
  WorkJob,
  WorkPublicSettings,
  WorkScopeRevision,
} from "@peebee/shared";
import { ApiError, DEFAULT_TRADE_BLUEPRINTS, DEFAULT_WORK_BOOST_CONFIG, formatVehicleSpec } from "@peebee/shared";
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  Clock,
  Flame,
  HelpCircle,
  MessageCircle,
  Phone,
  Rocket,
  Send,
  Shield,
  ShieldCheck,
  Star,
  Truck,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { goUpFromModule } from "../../lib/nav-up";
import { WorkChat } from "../work/WorkChat";
import { WorkPhotos } from "../work/WorkPhotos";
import { WorkTopUp } from "../work/WorkTopUp";
import { Notice, primaryBtn, secondaryBtn } from "../work/WorkUI";
import { formatUgx, formatWorkDate, parseWorkDate, workFailure, type WorkFailure } from "../work/work-utils";
import { WorkBoostCard } from "./WorkBoostCard";

type Detail = Awaited<ReturnType<typeof api.workJob>>;
type Offer = Detail["offers"][number];
type Sort = "best" | "cheap" | "fast";
const TAGS = ["On time", "Tidy work", "Fair price", "Clear explanation"];

export function FixJob({ detail, settings, onChanged }: { detail: Detail; settings: WorkPublicSettings | null; onChanged: () => Promise<void> }) {
  const { job, offers, actions } = detail;
  const revisions: WorkScopeRevision[] = detail.revisions ?? (job as WorkJob & { revisions?: WorkScopeRevision[] }).revisions ?? [];
  const has = (a: WorkCustomerAction) => actions.includes(a);
  const [sort, setSort] = useState<Sort>("best");
  const [chosen, setChosen] = useState<Offer | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<WorkFailure | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [topUp, setTopUp] = useState<{ needed: number; nonce: number; retry?: () => void } | null>(null);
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

  useRegisterNavBack(true, () => goUpFromModule(router, window.location.pathname));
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

  async function run(fn: () => Promise<unknown>, success: string, topUpAmount?: number, retryFn?: () => void) {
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
      const needed = topUpAmount ?? (chosen ? Math.max(0, chosen.priceUgx + (job.urgentBonusUgx ?? 0) - job.heldUgx) : 0);
      if (f.topUp && needed > 0) {
        nonce.current += 1;
        setTopUp({ needed, nonce: nonce.current, retry: retryFn });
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
    const extraToHold = Math.max(0, seen.priceUgx + (job.urgentBonusUgx ?? 0) - job.heldUgx);
    let ok = false;
    await run(
      async () => {
        try {
          await api.workSelectOffer(job.id, seen.id, { priceUgx: seen.priceUgx, version: seen.version ?? 1 });
          ok = true;
        } catch (err) {
          if (err instanceof ApiError && err.code === "quote_changed") {
            // Never combine the new total with stale scope. The busy lock
            // stays on through this fetch; if it fails, go back to the list.
            try {
              const fresh = await api.workJob(job.id);
              setChosen(fresh.job.status === "open" ? fresh.offers.find((offer) => offer.id === seen.id) ?? null : null);
            } catch { setChosen(null); }
            setTopUp(null);
          }
          throw err;
        }
      },
      `${seen.provider.name.split(" ")[0]} is confirmed. ${formatUgx(seen.priceUgx + (job.urgentBonusUgx ?? 0))} is held in escrow.`,
      extraToHold,
      () => void hold(),
    );
    if (ok) setChosen(null);
  }

  const extraOnConfirm = chosen ? Math.max(0, chosen.priceUgx + (job.urgentBonusUgx ?? 0) - job.heldUgx) : 0;
  const confirmNav = holding
    ? reduce
      ? { tone: "gold" as const, label: busy ? "Holding…" : "Confirm & hold", detail: formatUgx(extraOnConfirm), disabled: busy, busy, onClick: () => void hold() }
      : { tone: "gold" as const, confirmation: true, label: "Confirm & hold", confirmationLabel: "Slide to confirm", detail: formatUgx(extraOnConfirm), disabled: busy, busy, onClick: () => void hold() }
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
    <div className="mx-auto max-w-lg space-y-4 px-5 py-6 text-ink">
      <h1 className="page-title">{titleFor(screen, offers.length, job, chosen)}</h1>

      <Notice text={done ?? undefined} tone="info" />
      <Notice failure={failure} inlineTopUp={!!topUp} />
      {topUp ? <WorkTopUp key={topUp.nonce} neededUgx={topUp.needed} onCredited={() => { if (topUp.retry) topUp.retry(); else void hold(); }} /> : null}

      {screen === "waiting" ? (
        <Waiting
          job={job}
          settings={settings}
          leftMs={leftMs}
          windowMs={Math.max(60_000, expires - (parseWorkDate(job.createdAt)?.getTime() ?? now))}
          onCancel={() => setCancelling(true)}
          onBoost={(tier, bonus, charge) =>
            void run(
              () => api.workBoostJob(job.id, { tier, urgentBonusUgx: bonus }),
              tier === "wide_invite" ? "Boosted! Top pros nearby have been invited directly." : "Boost applied to your job.",
              charge,
            )
          }
          busy={busy}
        />
      ) : null}

      {screen === "quotes" ? (
        <QuoteList
          job={job}
          offers={sorted}
          sort={setSort}
          active={sort}
          onChoose={setChosen}
          onChanged={onChanged}
          chatEnabled={settings?.chatEnabled !== false}
          deadlineMinutes={settings?.fixSelectionDeadlineMinutes ?? 60}
          windowOver={windowOver}
        />
      ) : null}

      {screen === "empty" ? (
        <NoQuotes
          job={job}
          settings={settings}
          busy={busy}
          onCancel={() => setCancelling(true)}
          onBoost={(tier, bonus, charge) =>
            void run(
              () => api.workBoostJob(job.id, { tier, urgentBonusUgx: bonus }),
              "Quote window reopened and boosted!",
              charge,
            )
          }
        />
      ) : null}

      {screen === "confirm" && chosen ? (
        <Confirm offer={chosen} job={job} balance={balance} busy={busy} reduce={reduce} settings={settings} onHold={() => void hold()} />
      ) : null}

      {screen === "cancel" ? (
        <CancelTerms settings={settings} etaMinutes={chosen?.etaMinutes ?? null} busy={busy} onKeep={() => setCancelling(false)} onCancel={() => void run(() => api.workCancel(job.id, "Cancelled by customer"), "Job cancelled.")} />
      ) : null}

      {screen === "status" ? (
        <Status
          job={job}
          revisions={revisions}
          settings={settings}
          onCancel={has("cancel") ? () => setCancelling(true) : null}
          onDecideRevision={(rev, decision) =>
            void run(
              () => api.workDecideRevision(job.id, rev.id, decision),
              decision === "approve"
                ? `Approved v${rev.version} (+${formatUgx(rev.extraUgx)} held in escrow).`
                : `Declined v${rev.version}. Pro will complete original v1 scope.`,
              decision === "approve" ? rev.extraUgx : 0,
              decision === "approve" ? () => void run(() => api.workDecideRevision(job.id, rev.id, "approve"), `Approved v${rev.version}.`) : undefined,
            )
          }
          busy={busy}
        />
      ) : null}

      {screen === "done" ? (
        <Done
          job={job}
          settings={settings}
          stars={stars}
          setStars={setStars}
          tags={tags}
          setTags={setTags}
          comment={comment}
          setComment={setComment}
          problem={problem}
          setProblem={setProblem}
          reason={reason}
          setReason={setReason}
          busy={busy}
          canConfirm={has("confirm")}
          canReport={has("report_problem")}
          canRate={has("rate")}
          onConfirm={() => void run(() => api.workConfirm(job.id), "Confirmed. The payment is released.")}
          onReport={() => {
            if (reason.trim().length < 5) return setFailure({ message: "Tell us what went wrong, in a few words.", topUp: false, upgradePending: false, disabled: false });
            return run(() => api.workReportProblem(job.id, reason.trim()), "Reported. Peebee will look at it.");
          }}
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

function BriefSummaryCard({ job }: { job: WorkJob }) {
  const f = job.fix;
  if (!f) return null;
  const veh = f.vehicle ? formatVehicleSpec(f.vehicle) : "";
  return (
    <div className="space-y-1.5 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-left text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-bold text-ink">{f.subserviceName || f.tradeName}</span>
        {job.boostTier ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold">
            <Rocket className="h-3 w-3" aria-hidden />
            {job.boostTier === "wide_invite" ? "Wide-Net + Invited" : "Priority"}
          </span>
        ) : null}
        {(job.urgentBonusUgx ?? 0) > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold">
            <Flame className="h-3 w-3" aria-hidden />+{formatUgx(job.urgentBonusUgx!)} bonus
          </span>
        ) : null}
        {job.calloutGuaranteed ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold">
            <ShieldCheck className="h-3 w-3" aria-hidden />Call-out Protected
          </span>
        ) : null}
      </div>
      {veh ? <p className="font-semibold text-ink-500">Vehicle: {veh}</p> : null}
      {f.answers.length > 0 ? <p className="text-ink-500">{f.answers.map((a) => a.answer).join(" · ")}</p> : null}
      {f.priceGuide ? (
        <p className="text-[11px] text-ink-500">
          Kampala guide: <strong className="text-ink">{formatUgx(f.priceGuide.minUgx)} – {formatUgx(f.priceGuide.maxUgx)}</strong> ({f.priceGuide.unitLabel})
        </p>
      ) : null}
    </div>
  );
}

function RescueBoostDrawer({
  job,
  settings,
  busy,
  onBoost,
  defaultOpen = false,
}: {
  job: WorkJob;
  settings: WorkPublicSettings | null;
  busy: boolean;
  onBoost: (tier: WorkBoostTier, bonus: number, chargeUgx: number) => void;
  defaultOpen?: boolean;
}) {
  const cfg = settings?.boost ?? DEFAULT_WORK_BOOST_CONFIG;
  const [open, setOpen] = useState(defaultOpen);
  const [tier, setTier] = useState<WorkBoostTier>(job.boostTier === "wide_invite" ? "wide_invite" : "wide_invite");
  const [bonus, setBonus] = useState<number>(job.urgentBonusUgx ?? 0);

  if (!cfg.enabled) return null;

  const curFee = job.boostTier === "wide_invite" ? cfg.wideInviteFeeUgx : job.boostTier === "priority" ? cfg.priorityFeeUgx : 0;
  const nextFee = tier === "wide_invite" ? cfg.wideInviteFeeUgx : tier === "priority" ? cfg.priorityFeeUgx : 0;
  const feeDelta = Math.max(0, nextFee - curFee);
  const bonusDelta = Math.max(0, bonus - (job.urgentBonusUgx ?? 0));
  const totalDelta = feeDelta + bonusDelta;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-gold bg-gold/10 px-4 text-sm font-bold text-gold"
      >
        <Rocket className="h-4 w-4" aria-hidden />
        Boost &amp; auto-invite top pros nearby
      </button>
    );
  }

  return (
    <div className="space-y-2 text-left">
      <WorkBoostCard
        config={cfg}
        boostTier={tier}
        onBoostTier={setTier}
        urgentBonusUgx={bonus}
        onUrgentBonus={setBonus}
        compact
      />
      <button
        type="button"
        disabled={busy || (feeDelta === 0 && bonusDelta === 0 && job.boostTier === tier)}
        onClick={() => onBoost(tier, bonus, totalDelta)}
        className={primaryBtn}
      >
        {busy ? "Boosting…" : totalDelta > 0 ? `Boost now (${formatUgx(totalDelta)})` : "Apply boost"}
      </button>
    </div>
  );
}

function Waiting({
  job,
  settings,
  leftMs,
  windowMs,
  onCancel,
  onBoost,
  busy,
}: {
  job: WorkJob;
  settings: WorkPublicSettings | null;
  leftMs: number;
  windowMs: number;
  onCancel: () => void;
  onBoost: (tier: WorkBoostTier, bonus: number, charge: number) => void;
  busy: boolean;
}) {
  const pct = Math.max(4, Math.min(100, (leftMs / windowMs) * 100));
  return (
    <div className="space-y-4 text-center">
      <div className="mx-auto grid h-32 w-32 place-items-center rounded-full bg-gold/15">
        <span className="grid h-18 w-18 place-items-center rounded-full bg-gold p-4 text-ink-gold"><Wrench className="h-8 w-8" aria-hidden /></span>
      </div>
      <div>
        <h2 className="text-2xl font-bold">Waiting for quotes</h2>
        <p className="mt-1 text-sm text-ink-500">Sent to verified {job.fix?.tradeName.toLowerCase() ?? "fix"} pros near {job.area || "you"}.</p>
      </div>
      <BriefSummaryCard job={job} />
      <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-left">
        <div className="flex items-center justify-between text-sm font-semibold">
          <span className="inline-flex items-center gap-1"><Clock className="h-4 w-4 text-gold" aria-hidden /> {minutesLeft(leftMs)} min left</span>
          <span className="text-ink-500">0 quotes so far</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]" aria-hidden><span className="block h-full bg-gold" style={{ width: `${pct}%` }} /></div>
        <p className="mt-2 flex items-center gap-2 text-xs text-ink-500"><Bell className="h-3.5 w-3.5" aria-hidden /> We will notify you as soon as a quote arrives.</p>
      </div>
      <RescueBoostDrawer job={job} settings={settings} busy={busy} onBoost={onBoost} />
      {job.fix?.tradeId === "mechanic" && job.fix?.subserviceGroup === "roadside" ? (
        <Link href="/services/cargo" className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-xs font-bold text-ink">
          <Truck className="h-4 w-4 text-gold" aria-hidden /> Need a tow / breakdown carrier instead?
        </Link>
      ) : null}
      <button type="button" disabled={busy} onClick={onCancel} className="min-h-12 w-full rounded-full border border-[var(--border-faint)] font-bold text-[rgb(var(--color-danger))] disabled:opacity-50">Cancel job</button>
    </div>
  );
}

function marketGuideBadge(priceUgx: number, job: WorkJob): string | null {
  const g = job.fix?.priceGuide;
  if (!g) return null;
  if (priceUgx <= g.maxUgx) return "Within Kampala guide";
  return "Includes parts / extended scope";
}

function QuoteList({
  job,
  offers,
  sort,
  active,
  onChoose,
  onChanged,
  chatEnabled,
  deadlineMinutes,
  windowOver,
}: {
  job: WorkJob;
  offers: Offer[];
  sort: (s: Sort) => void;
  active: Sort;
  onChoose: (o: Offer) => void;
  onChanged: () => Promise<void>;
  chatEnabled: boolean;
  deadlineMinutes: number;
  windowOver: boolean;
}) {
  return (
    <div className="space-y-3">
      <BriefSummaryCard job={job} />
      <div className="filter-bar flex gap-2" role="group" aria-label="Sort quotes">
        {([["best", "Best match"], ["cheap", "Cheapest"], ["fast", "Fastest"]] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={active === id} onClick={() => sort(id)} className="min-h-11 rounded-full px-4 text-sm font-semibold">{label}</button>
        ))}
      </div>
      <ul className="space-y-3">
        {offers.map((offer, index) => {
          const qb = offer.quoteBreakdown;
          const guideLabel = marketGuideBadge(offer.priceUgx, job);
          return (
            <li key={offer.id} className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {active === "best" && index === 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-gold px-2.5 py-0.5 text-[11px] font-bold text-ink-gold">
                    <Star className="h-3 w-3" aria-hidden /> Best match
                  </span>
                ) : null}
                {qb?.warrantyDays ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-gold/15 px-2.5 py-0.5 text-[11px] font-bold text-gold">
                    <ShieldCheck className="h-3 w-3" aria-hidden /> {qb.warrantyDays}-day warranty
                  </span>
                ) : null}
                {guideLabel ? (
                  <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-0.5 text-[11px] font-semibold text-ink-500">
                    {guideLabel}
                  </span>
                ) : null}
              </div>

              <div className="flex items-start gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gold font-bold text-ink-gold">{initials(offer.provider.name)}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{offer.provider.name} {offer.provider.rating != null ? <Check className="inline h-4 w-4 text-gold" aria-hidden /> : null}</p>
                  <p className="text-xs text-ink-500">{offer.provider.rating != null ? `${offer.provider.rating.toFixed(1)} ★ · ${offer.provider.jobsCompleted} jobs` : "New verified pro"}</p>
                  <p className="text-xs text-ink-500">{offer.distanceKm != null ? `${offer.distanceKm} km away` : "Nearby"}{offer.etaMinutes != null ? ` · ~${offer.etaMinutes} min ETA` : ""}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-lg font-bold text-gold">{formatUgx(offer.priceUgx)}</p>
                  {(job.urgentBonusUgx ?? 0) > 0 ? (
                    <p className="text-[10px] text-ink-500">+{formatUgx(job.urgentBonusUgx!)} bonus held</p>
                  ) : null}
                </div>
              </div>

              {offer.message ? <p className="rounded-2xl bg-[rgb(var(--surface-muted))] px-3 py-2 text-xs text-ink">&ldquo;{offer.message}&rdquo;</p> : null}

              {qb && qb.items.length > 0 ? (
                <div className="space-y-1.5 rounded-2xl border border-[var(--border-faint)] p-3 text-xs">
                  <p className="font-bold uppercase tracking-wider text-ink-500">Itemised breakdown</p>
                  {qb.items.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2">
                      <span className="text-ink">
                        <span className="mr-1.5 rounded bg-[rgb(var(--surface-muted))] px-1.5 py-0.5 text-[10px] font-bold uppercase text-ink-500">{item.kind}</span>
                        {item.label}{item.qty !== 1 ? ` × ${item.qty}` : ""}
                      </span>
                      <span className="shrink-0 font-semibold">{formatUgx(Math.round(item.qty * item.unitUgx))}</span>
                    </div>
                  ))}
                  {qb.includes.length > 0 ? (
                    <p className="pt-1 text-[11px] text-ink-500">
                      <strong className="text-ink">Includes:</strong> {qb.includes.join(", ")}
                    </p>
                  ) : null}
                  {qb.excludes.length > 0 ? (
                    <p className="text-[11px] text-ink-500">
                      <strong className="text-ink">Excludes:</strong> {qb.excludes.join(", ")}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {chatEnabled ? <OfferQaBox jobId={job.id} offer={offer} onSent={onChanged} /> : null}

              <button type="button" onClick={() => onChoose(offer)} className="min-h-11 w-full rounded-full bg-gold font-bold text-ink-gold">
                Choose {offer.provider.name.split(" ")[0]} · {formatUgx(offer.priceUgx)}
              </button>
            </li>
          );
        })}
      </ul>
      {windowOver ? <p className="text-sm font-semibold text-ink" role="status">The quote window has closed. You have about {deadlineMinutes} minutes to choose one.</p> : null}
      <p className="flex gap-2 text-xs leading-relaxed text-ink-500"><Shield className="h-4 w-4 shrink-0 text-gold" aria-hidden /> Phone numbers stay private until you confirm a quote. Your payment is held safely in Peebee escrow.</p>
    </div>
  );
}

function OfferQaBox({ jobId, offer, onSent }: { jobId: string; offer: Offer; onSent: () => Promise<void> }) {
  const [open, setOpen] = useState((offer.questions?.length ?? 0) > 0);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const questions = offer.questions ?? [];

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    setErr(null);
    try {
      await api.workAskOfferQuestion(jobId, offer.id, text.trim());
      setText("");
      await onSent();
    } catch (error) {
      setErr(workFailure(error).message);
    } finally {
      setSending(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-9 items-center gap-1.5 text-xs font-bold text-gold"
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden />
        Ask a question before booking
      </button>
    );
  }

  return (
    <div className="space-y-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs">
      {questions.length > 0 ? (
        <ul className="space-y-1.5">
          {questions.map((q) => (
            <li key={q.id} className="flex gap-1.5">
              <strong className={q.senderKind === "provider" ? "text-gold" : "text-ink"}>
                {q.senderKind === "provider" ? `${offer.provider.name.split(" ")[0]}:` : "You:"}
              </strong>
              <span className="text-ink">{q.body}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-ink-500">Ask about part brand, warranty or arrival time (phone numbers stay private).</p>
      )}
      <form onSubmit={ask} className="field-box flex items-center gap-2 rounded-2xl border border-[var(--border-faint)] px-3 py-1.5">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={300}
          placeholder="e.g. Are brake pads genuine Toyota?"
          aria-label="Ask the provider a question"
          className="min-h-9 flex-1 text-xs text-ink"
        />
        <button
          type="submit"
          disabled={sending || text.trim().length < 2}
          aria-label="Send question"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gold text-ink-gold disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" aria-hidden />
        </button>
      </form>
      {err ? <p className="text-[11px] text-[rgb(var(--color-danger))]">{err}</p> : null}
    </div>
  );
}

function NoQuotes({
  job,
  settings,
  busy,
  onCancel,
  onBoost,
}: {
  job: WorkJob;
  settings: WorkPublicSettings | null;
  busy: boolean;
  onCancel: () => void;
  onBoost: (tier: WorkBoostTier, bonus: number, charge: number) => void;
}) {
  const again = `/services/fix?trade=${encodeURIComponent(job.fix?.tradeId || "plumbing")}`;
  return (
    <div className="space-y-3 text-center">
      <div className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-gold text-gold" aria-hidden>⌛</div>
      <h2 className="text-2xl font-bold">No quotes arrived yet</h2>
      <p className="text-sm text-ink-500">Widen your search radius and invite top-rated pros directly, or post again with a photo.</p>
      {job.status === "open" ? (
        <RescueBoostDrawer job={job} settings={settings} busy={busy} onBoost={onBoost} defaultOpen />
      ) : null}
      <Link href={again} className={primaryBtn}>Post again with updated details</Link>
      {job.status === "open" ? (
        <button type="button" disabled={busy} onClick={onCancel} className="min-h-12 w-full rounded-full border border-[var(--border-faint)] font-bold text-[rgb(var(--color-danger))] disabled:opacity-50">
          Cancel job
        </button>
      ) : null}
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
  const bonus = job.urgentBonusUgx ?? 0;
  const totalEscrow = offer.priceUgx + bonus;
  const alreadyHeld = job.heldUgx ?? 0;
  const extraNow = Math.max(0, totalEscrow - alreadyHeld);
  const short = balance != null && balance < extraNow;
  const qb = offer.quoteBreakdown;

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

      {qb && qb.items.length > 0 ? (
        <div className="space-y-1.5 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-xs">
          <p className="font-bold uppercase tracking-wider text-ink-500">Quote scope (v{offer.version ?? 1})</p>
          {qb.items.map((item, idx) => (
            <div key={idx} className="flex justify-between gap-2">
              <span>{item.label}{item.qty !== 1 ? ` × ${item.qty}` : ""}</span>
              <span className="font-semibold">{formatUgx(Math.round(item.qty * item.unitUgx))}</span>
            </div>
          ))}
          {qb.includes.length > 0 ? <p>Includes: {qb.includes.join(", ")}</p> : null}
          {qb.excludes.length > 0 ? <p>Excludes: {qb.excludes.join(", ")}</p> : null}
          {qb.warrantyDays ? <p className="pt-1 text-gold font-semibold">{qb.warrantyDays}-day workmanship warranty included</p> : null}
        </div>
      ) : null}

      <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
        <p className="text-xs text-ink-500">Job</p>
        <p className="font-semibold">{job.fix?.subserviceName || job.fix?.answers.map((a) => a.answer).join(" · ") || job.details || job.service.name} · {job.fix?.scheduledLabel || (job.scheduledFor ? formatWorkDate(job.scheduledFor) : "ASAP")}</p>
        <div className="mt-3 flex items-center justify-between text-sm">
          <span>Peebee wallet balance</span>
          <span className="font-semibold">{balance == null ? "…" : formatUgx(balance)}</span>
        </div>
      </div>

      <div className="rounded-3xl border border-gold/40 bg-[rgb(var(--surface-card))] p-4">
        <p className="text-xs font-bold tracking-wide text-gold">AMOUNT TO HOLD NOW</p>
        <p className="text-3xl font-bold">{formatUgx(extraNow)}</p>
        {alreadyHeld > 0 ? (
          <p className="mt-1 text-xs text-ink-500">
            Total job escrow {formatUgx(totalEscrow)} minus {formatUgx(alreadyHeld)} already held on your job.
          </p>
        ) : null}
        <p className="mt-1 text-xs text-ink-500">Held safely until you confirm the job is done. Any extra work discovered on site requires your separate v2 approval.</p>
        <p className="mt-2 text-xs leading-relaxed text-ink-500">Cancel is free for {settings?.freeCancelMinutes ?? 10} minutes. After that, a {settings?.lateCancelFeePercent ?? 20}% fee applies. If they have not arrived by their ETA plus {settings?.fixNoShowGraceMinutes ?? 15} minutes, cancel is free.</p>
      </div>
      {short ? <p className="text-sm text-ink-500">Your wallet is short by {formatUgx(extraNow - (balance ?? 0))}. Top up, then confirm.</p> : null}
      {reduce ? null : <button type="button" disabled={busy} onClick={onHold} className="min-h-12 w-full rounded-full bg-[rgb(var(--surface-muted))] font-semibold disabled:opacity-50">Tap to confirm instead</button>}
    </div>
  );
}

function Status({
  job,
  revisions,
  settings,
  onCancel,
  onDecideRevision,
  busy,
}: {
  job: WorkJob;
  revisions: WorkScopeRevision[];
  settings: WorkPublicSettings | null;
  onCancel: (() => void) | null;
  onDecideRevision: (rev: WorkScopeRevision, decision: "approve" | "decline") => void;
  busy: boolean;
}) {
  const steps = [
    { label: "Assigned", detail: job.provider ? `${job.provider.name} accepted${job.assignedAt ? ` at ${formatWorkDate(job.assignedAt)}` : ""}` : "A pro is assigned", on: true },
    { label: "On the way", detail: job.arrivedAt ? "Arrived on site" : "Heading to you", on: job.status === "booked" || job.status === "in_progress" || job.status === "completed" || job.status === "settled" },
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

      {revisions.map((rev) => (
        <section
          key={rev.id}
          className={`space-y-2.5 rounded-3xl border p-4 ${
            rev.status === "pending" ? "border-gold bg-gold/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
          }`}
          aria-label={`Additional work v${rev.version}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gold">
              <AlertCircle className="h-4 w-4" aria-hidden />
              On-site extra work (v{rev.version})
            </span>
            <span className="rounded-full bg-[rgb(var(--surface-card))] px-2.5 py-0.5 text-[11px] font-bold">
              {rev.status === "pending" ? "Awaiting approval" : rev.status === "approved" ? "Approved" : "Declined"}
            </span>
          </div>
          <p className="text-sm text-ink">{rev.reason}</p>
          <div className="space-y-1 rounded-2xl bg-[rgb(var(--surface-card))] p-3 text-xs">
            {rev.items.map((item, idx) => (
              <div key={idx} className="flex justify-between gap-2">
                <span>{item.label}{item.qty !== 1 ? ` × ${item.qty}` : ""}</span>
                <span className="font-semibold">{formatUgx(Math.round(item.qty * item.unitUgx))}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-[var(--border-faint)] pt-1.5 font-bold text-gold">
              <span>Additional escrow</span>
              <span>+{formatUgx(rev.extraUgx)}</span>
            </div>
          </div>
          <p className="text-[11px] text-ink-500">Original v1 work remains protected separately. Only approve if you want the pro to add this work.</p>
          {rev.status === "pending" ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => onDecideRevision(rev, "decline")}
                className={secondaryBtn}
              >
                Decline (v1 only)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onDecideRevision(rev, "approve")}
                className={primaryBtn}
              >
                Approve +{formatUgx(rev.extraUgx)}
              </button>
            </div>
          ) : null}
        </section>
      ))}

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
  job: WorkJob; settings: WorkPublicSettings | null; stars: number; setStars: (n: number) => void; tags: string[]; setTags: (t: string[]) => void; comment: string; setComment: (s: string) => void;
  problem: boolean; setProblem: (v: boolean) => void; reason: string; setReason: (s: string) => void; busy: boolean;
  canConfirm: boolean; canReport: boolean; canRate: boolean; onConfirm: () => void; onReport: () => void; onRate: () => void;
}) {
  const { job, settings, stars, setStars, tags, setTags, comment, setComment, problem, setProblem, reason, setReason, busy, canConfirm, canReport, canRate, onConfirm, onReport, onRate } = props;
  const [reminderSaved, setReminderSaved] = useState(false);
  const bp = job.fix?.tradeId ? DEFAULT_TRADE_BLUEPRINTS[job.fix.tradeId] : undefined;
  const cadenceDays = bp?.careReminderDays ?? null;
  const remindersOn = settings?.boost?.careRemindersEnabled !== false;

  async function saveReminder() {
    if (!cadenceDays || reminderSaved) return;
    try {
      const veh = job.fix?.vehicle ? ` (${job.fix.vehicle.make} ${job.fix.vehicle.model})` : "";
      await api.workCreateCareReminder({
        serviceType: "fix",
        tradeId: job.fix?.tradeId,
        subserviceId: job.fix?.subserviceId,
        title: `${job.fix?.subserviceName || job.fix?.tradeName || job.service.name}${veh}`,
        area: job.area ?? undefined,
        cadenceDays,
      });
      setReminderSaved(true);
    } catch {
      /* best effort */
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-gold font-bold text-ink-gold">{initials(job.provider?.name ?? "Pro")}</span>
          <div>
            <p className="font-bold">{job.provider?.name ?? "Your pro"} marked this job done</p>
            <p className="text-sm text-ink-500">{job.fix?.subserviceName || job.fix?.answers[0]?.answer || job.service.name} · {formatUgx(job.heldUgx || job.priceUgx)} held</p>
          </div>
        </div>

        {job.completionReport ? (
          <div className="space-y-1.5 rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs">
            <p className="font-bold text-ink">Pro completion checklist</p>
            {job.completionReport.checklist.map((item, idx) => (
              <p key={idx} className="flex items-center gap-1.5 text-ink">
                <Check className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden /> {item}
              </p>
            ))}
            {job.completionReport.partsNote ? (
              <p className="pt-1 text-ink-500"><strong className="text-ink">Parts & notes:</strong> {job.completionReport.partsNote}</p>
            ) : null}
          </div>
        ) : null}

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

      {cadenceDays && remindersOn ? (
        <div className="flex items-center justify-between gap-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-xs">
          <div className="space-y-0.5">
            <p className="flex items-center gap-1.5 font-bold text-ink">
              <CalendarClock className="h-4 w-4 text-gold" aria-hidden />
              Remind me in {cadenceDays} days
            </p>
            <p className="text-ink-500">Free periodic care reminder — never charges automatically.</p>
          </div>
          <button
            type="button"
            disabled={reminderSaved}
            onClick={() => void saveReminder()}
            className="min-h-10 shrink-0 rounded-full bg-gold px-3.5 font-bold text-ink-gold disabled:opacity-60"
          >
            {reminderSaved ? "Saved" : "Set reminder"}
          </button>
        </div>
      ) : null}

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
              return <button key={tag} type="button" aria-pressed={on} onClick={() => setTags(on ? tags.filter((t) => t !== tag) : [...tags, tag])} className={`min-h-11 rounded-full px-4 text-sm font-semibold ${on ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))]"}`}>{tag}</button>;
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
