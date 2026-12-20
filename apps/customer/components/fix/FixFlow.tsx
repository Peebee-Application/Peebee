"use client";

import type {
  FixTrade,
  SavedLocation,
  WorkBoostConfig,
  WorkCareReminder,
  WorkJob,
  WorkFixUpfront,
  WorkPartsPolicy,
} from "@peebee/shared";
import {
  DEFAULT_FIX_TRADES,
  DEFAULT_TRADE_BLUEPRINTS,
  DEFAULT_WORK_BOOST_CONFIG,
  computeFixReadinessScore,
  formatVehicleSpec,
  readWorkFixUpfront,
  workFixUpfrontTotal,
  ApiError,
} from "@peebee/shared";
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  Car,
  Check,
  ChevronRight,
  Droplets,
  Flame,
  Hammer,
  MapPin,
  Mic,
  Paintbrush,
  Play,
  Refrigerator,
  Rocket,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Truck,
  Wind,
  Wrench,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import {
  answersReady,
  clearDraft,
  emptyDraft,
  fixDays,
  fixScheduledLabel,
  fixSlotById,
  fixTimeBand,
  loadDraft,
  placeReady,
  saveDraft,
  subservicePromptsReady,
  whenReady,
  type FixDraft,
} from "../../lib/fix-flow";
import { compressImage } from "../../lib/image-compress";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { goUpFromModule } from "../../lib/nav-up";
import { loadPlaces, type Place } from "../../lib/places";
import { useVoiceNoteMaxSeconds } from "../../lib/useVoiceNoteMaxSeconds";
import { slotWhenLabel } from "../../lib/when-slots";
import { LaundryLocations, pickedFromSearch, type PickedPlace } from "../laundry/LaundryLocations";
import { PlaceFlow } from "../PlaceFlow";
import { BookingLocationTimePrompt } from "../places/BookingLocationTimePrompt";
import { BookingPlaceField } from "../places/BookingPlaceField";
import { BookingSlotChoices } from "../places/BookingSlotChoices";
import { WorkTopUp } from "../work/WorkTopUp";
import { Notice, Spinner } from "../work/WorkUI";
import { formatUgx, formatWorkDate, workFailure, type WorkFailure } from "../work/work-utils";
import { VehiclePicker } from "./VehiclePicker";
import { WorkBoostCard } from "./WorkBoostCard";

const ICONS: Record<string, typeof Wrench> = {
  plumbing: Droplets,
  electrical: Zap,
  mechanic: Car,
  "solar-power": Sun,
  "ac-cooling": Wind,
  appliances: Refrigerator,
  carpentry: Hammer,
  welding: Flame,
  painting: Paintbrush,
};

type Config = {
  quoteWindowMinutes: number;
  maxQuotes: number;
  minLeadMinutes?: number;
  maxAdvanceDays?: number;
  trades: FixTrade[];
  photosEnabled: boolean;
  voiceEnabled: boolean;
  voiceMaxSeconds?: number;
  maxPhotoKb?: number;
  boost?: WorkBoostConfig;
};
type JobRow = WorkJob & { actions?: string[]; offerCount?: number };

const shortUgx = (n: number) => `${Math.round(n / 1000).toLocaleString("en-UG")}k`;

export function FixScreen() {
  const params = useSearchParams();
  const tradeId = params.get("trade");
  const subParam = params.get("sub");
  const [config, setConfig] = useState<Config | null>(null);
  const [failure, setFailure] = useState<WorkFailure | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    api.workFixConfig()
      .then((c) => { setConfig(c); setFailure(null); })
      .catch((err) => setFailure(workFailure(err)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]); // eslint-disable-line react-hooks/set-state-in-effect

  if (loading && !config) return <Shell><Spinner label="Loading Fix" /></Shell>;
  if (!config && failure) {
    return (
      <Shell>
        <Notice failure={failure} />
        <button type="button" onClick={load} className="min-h-12 w-full rounded-full bg-gold font-bold text-ink-gold">Try again</button>
      </Shell>
    );
  }
  const ready = config ?? {
    quoteWindowMinutes: 20,
    maxQuotes: 5,
    trades: DEFAULT_FIX_TRADES,
    photosEnabled: true,
    voiceEnabled: false,
    boost: DEFAULT_WORK_BOOST_CONFIG,
  };
  const trade = tradeId ? ready.trades.find((t) => t.id === tradeId) : undefined;
  if (tradeId && !trade) {
    return (
      <Shell>
        <Notice text="That trade isn't available." />
        <Link href="/services/fix" className="font-bold text-gold">Back to Fix</Link>
      </Shell>
    );
  }
  return trade ? <FixWizard trade={trade} config={ready} initialSubId={subParam} /> : <FixHome config={ready} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-lg space-y-4 px-4 py-4 text-ink">{children}</div>;
}

function FixHome({ config }: { config: Config }) {
  const router = useRouter();
  const [jobs, setJobs] = useState<JobRow[] | null>(null);
  const [reminders, setReminders] = useState<WorkCareReminder[]>([]);
  const [jobError, setJobError] = useState<string | null>(null);
  const [allTrades, setAllTrades] = useState(false);
  const [allJobs, setAllJobs] = useState(false);
  useRegisterNavBack(false, () => router.push("/services"));

  useEffect(() => {
    api.workMyJobs()
      .then((r) => setJobs(r.jobs.filter((j) => j.service.type === "fix")))
      .catch(() => setJobError("Couldn't load your jobs."));
    api.workCareReminders()
      .then((r) => setReminders(r.reminders.filter((x) => x.status === "active" && x.serviceType === "fix")))
      .catch(() => {});
  }, []);

  async function skipReminder(id: string) {
    try {
      const r = await api.workUpdateCareReminder(id, "skip");
      if (r.reminder) setReminders((cur) => cur.map((x) => (x.id === id ? r.reminder! : x)));
    } catch {
      /* ignore */
    }
  }

  const trades = allTrades ? config.trades : config.trades.slice(0, 6);
  const shownJobs = allJobs ? jobs ?? [] : (jobs ?? []).slice(0, 3);

  return (
    <Shell>
      <h1 className="page-title">Fix</h1>

      <section className="relative overflow-hidden rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
        <div className="pointer-events-none absolute -right-6 -top-8 h-40 w-40 rounded-full bg-gold/20 blur-2xl" aria-hidden />
        <p className="relative inline-flex items-center gap-1.5 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-1 text-xs font-semibold">
          <Check className="h-3.5 w-3.5 text-gold" aria-hidden /> Verified pros · Kampala market price guides
        </p>
        <h2 className="relative mt-3 max-w-[16rem] text-2xl font-bold leading-tight">Roadside rescue, home repairs & servicing</h2>
        <p className="relative mt-1.5 max-w-[17rem] text-xs text-ink-500">Compare itemised quotes before paying. Escrow protects your money until you confirm completion.</p>
        <Link
          href="/services/fix?trade=mechanic"
          className="relative mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-gold px-4 text-xs font-bold text-ink-gold"
        >
          <Car className="h-3.5 w-3.5" aria-hidden /> Mobile Mechanic & Roadside
        </Link>
        <Wrench className="absolute bottom-4 right-4 h-14 w-14 text-gold/75" aria-hidden />
      </section>

      {reminders.length > 0 ? (
        <section className="space-y-2 rounded-3xl border border-gold/40 bg-gold/10 p-4" aria-label="Maintenance reminders">
          <p className="flex items-center gap-1.5 text-xs font-bold text-gold">
            <CalendarClock className="h-4 w-4" aria-hidden /> Upcoming care reminders (no auto-charge)
          </p>
          {reminders.slice(0, 2).map((rem) => {
            const href = `/services/fix?trade=${encodeURIComponent(rem.tradeId || "mechanic")}${rem.subserviceId ? `&sub=${encodeURIComponent(rem.subserviceId)}` : ""}`;
            return (
              <div key={rem.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[rgb(var(--surface-card))] p-3 text-xs">
                <div>
                  <p className="font-bold text-ink">{rem.title}</p>
                  <p className="text-ink-500">Target: {formatWorkDate(rem.nextDueAt)}{rem.area ? ` · ${rem.area}` : ""}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Link href={href} className="inline-flex min-h-9 items-center rounded-full bg-gold px-3 font-bold text-ink-gold">
                    Confirm visit
                  </Link>
                  <button
                    type="button"
                    onClick={() => void skipReminder(rem.id)}
                    className="inline-flex min-h-9 items-center rounded-full border border-[var(--border-faint)] px-3 font-semibold text-ink-500"
                  >
                    Skip
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      <SectionTitle
        title="What needs fixing?"
        action={
          config.trades.length > 6 ? (
            <button type="button" className="text-sm font-bold text-gold" onClick={() => setAllTrades((v) => !v)}>
              {allTrades ? "Show less" : `See all (${config.trades.length})`}
            </button>
          ) : null
        }
      />
      <div className="grid grid-cols-2 gap-3">
        {trades.map((trade) => {
          const Icon = ICONS[trade.id] ?? Wrench;
          const bp = DEFAULT_TRADE_BLUEPRINTS[trade.id];
          const minG = trade.guideMinUgx ?? bp?.guideMinUgx;
          const maxG = trade.guideMaxUgx ?? bp?.guideMaxUgx;
          return (
            <Link
              key={trade.id}
              href={`/services/fix?trade=${encodeURIComponent(trade.id)}`}
              className="relative flex min-h-[92px] flex-col justify-between gap-2 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5"
            >
              {trade.popular ? (
                <span className="absolute -top-2 right-3 rounded-full bg-gold px-2 py-0.5 text-[10px] font-bold text-ink-gold">
                  Popular
                </span>
              ) : null}
              <div className="flex items-center gap-2.5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gold/15 text-gold">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="font-bold leading-tight">{trade.name}</span>
              </div>
              {minG && maxG ? (
                <span className="text-[11px] font-semibold text-ink-500">
                  Typical UGX {shortUgx(minG)}–{shortUgx(maxG)}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>

      <SectionTitle
        title="My jobs"
        action={
          (jobs?.length ?? 0) > 3 ? (
            <button type="button" className="text-sm font-bold text-gold" onClick={() => setAllJobs((v) => !v)}>
              {allJobs ? "Show less" : "See all"}
            </button>
          ) : (
            <Link href="/services/work" className="text-sm font-bold text-gold">See all</Link>
          )
        }
      />
      {jobError ? <Notice text={jobError} /> : null}
      {jobs === null && !jobError ? <Spinner label="Loading your jobs" /> : null}
      {jobs && jobs.length === 0 ? (
        <p className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-sm text-ink-500">
          Your Fix jobs will show up here.
        </p>
      ) : null}
      <ul className="space-y-3">
        {shownJobs.map((job) => <JobRowLink key={job.id} job={job} />)}
      </ul>
      <p className="text-xs leading-relaxed text-ink-500">
        Post a job, compare itemised quotes from pros near you, then hold payment in your Peebee wallet only when you pick one.
      </p>
    </Shell>
  );
}

function JobRowLink({ job }: { job: JobRow }) {
  const Icon = ICONS[job.fix?.tradeId ?? ""] ?? Wrench;
  const quotes = job.offerCount ?? 0;
  const headline = job.fix?.subserviceName || job.fix?.answers[0]?.answer || job.service.name;
  const veh = job.fix?.vehicle ? formatVehicleSpec(job.fix.vehicle) : "";
  const hint = job.status === "open"
    ? quotes > 0 ? `${quotes} quote${quotes === 1 ? "" : "s"} ready to compare` : "Waiting for quotes"
    : job.status === "booked" ? "Pro confirmed — heading to you"
    : job.status === "in_progress" ? "Work in progress"
    : job.status === "completed" ? "Finished — please confirm"
    : job.status === "expired" ? "Window ended — tap to boost or repost"
    : formatWorkDate(job.createdAt);
  return (
    <li>
      <Link href={`/services/work/${encodeURIComponent(job.id)}`} className="flex items-center gap-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gold/15 text-gold"><Icon className="h-5 w-5" aria-hidden /></span>
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-semibold">{headline}</span>
            {job.boosted ? <span className="shrink-0 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold">Boosted</span> : null}
          </span>
          {veh ? <span className="block truncate text-[11px] font-semibold text-ink-500">{veh}</span> : null}
          <span className="block truncate text-xs text-ink-500">{job.status === "settled" ? `Done · ${formatWorkDate(job.settledAt)}` : hint}</span>
        </span>
        {quotes > 0 && job.status === "open" ? <span className="text-sm font-bold text-gold">Compare</span> : <ChevronRight className="h-4 w-4 text-ink-500" aria-hidden />}
      </Link>
    </li>
  );
}

function FixWizard({ trade, config, initialSubId }: { trade: FixTrade; config: Config; initialSubId?: string | null }) {
  const router = useRouter();
  const bp = DEFAULT_TRADE_BLUEPRINTS[trade.id];
  const [draft, setDraft] = useState<FixDraft>(() => emptyDraft(trade.id));
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<WorkFailure | null>(null);
  const [updatedUpfront, setUpdatedUpfront] = useState<{ key: string; amount: WorkFixUpfront } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [placeFlowOpen, setPlaceFlowOpen] = useState(false);
  const [whenOpen, setWhenOpen] = useState(false);
  const [reduce, setReduce] = useState(false);
  const [topUp, setTopUp] = useState<{ needed: number; nonce: number } | null>(null);
  const topUpNonce = useRef(0);
  const posting = useRef(false);
  const [postedId, setPostedId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const globalVoice = useVoiceNoteMaxSeconds();
  const maxVoice = config.voiceMaxSeconds ?? globalVoice;
  const minLeadMinutes = config.minLeadMinutes ?? 30;
  const maxAdvanceDays = config.maxAdvanceDays ?? 30;

  useEffect(() => {
    const loaded = loadDraft(trade.id);
    if (initialSubId && bp?.subservices.some((s) => s.id === initialSubId)) {
      const sub = bp.subservices.find((s) => s.id === initialSubId)!;
      loaded.subserviceId = sub.id;
      loaded.subserviceGroup = sub.group === "planned" ? "planned" : "urgent";
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(loaded);
    setReady(true);
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduce(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [trade.id, initialSubId, bp]);

  useEffect(() => {
    if (!ready) return;
    const photoDataUrl = draft.photoDataUrl && draft.photoDataUrl.length < 350_000 ? draft.photoDataUrl : null;
    const voiceDataUrl = draft.voiceDataUrl && draft.voiceDataUrl.length < 350_000 ? draft.voiceDataUrl : null;
    saveDraft({ ...draft, photoDataUrl, voiceDataUrl });
  }, [draft, ready]);

  function patch(next: Partial<FixDraft>) {
    setLocalError(null);
    setDraft((cur) => ({ ...cur, ...next }));
  }

  function applyPickedPlace(place: PickedPlace) {
    patch({
      placeId: place.locationId,
      placeLabel: place.label ?? "",
      address: place.address,
      area: place.area,
      lat: place.lat ?? null,
      lng: place.lng ?? null,
    });
  }

  async function applyFromFlow(dest: Place) {
    const { saved } = await loadPlaces(true).catch(() => ({ saved: [] as SavedLocation[] }));
    applyPickedPlace(pickedFromSearch(dest, saved));
    setPlaceFlowOpen(false);
  }

  const hasUrgentGroup = Boolean(bp?.subservices.some((s) => s.group !== "planned"));
  const hasPlannedGroup = Boolean(bp?.subservices.some((s) => s.group === "planned"));
  const visibleSubservices = useMemo(() => {
    if (!bp) return [];
    if (!hasUrgentGroup || !hasPlannedGroup) return bp.subservices;
    return bp.subservices.filter((s) => (draft.subserviceGroup === "urgent" ? s.group !== "planned" : s.group === "planned"));
  }, [bp, draft.subserviceGroup, hasUrgentGroup, hasPlannedGroup]);

  const activeSub = useMemo(
    () => (bp && draft.subserviceId ? bp.subservices.find((s) => s.id === draft.subserviceId) ?? null : null),
    [bp, draft.subserviceId],
  );

  const days = useMemo(() => fixDays(new Date(), maxAdvanceDays), [maxAdvanceDays]);
  const chosenSlot = useMemo(() => (draft.when === "later" ? fixSlotById(draft.slotId) : null), [draft.when, draft.slotId]);
  const validWhen = whenReady(draft, new Date(), minLeadMinutes, maxAdvanceDays);

  const step1QuestionsOk = bp && bp.subservices.length > 0
    ? Boolean(activeSub) && subservicePromptsReady(activeSub?.prompts, draft.subserviceAnswers)
    : answersReady(trade.questions.map((q) => q.id), draft.answers);

  const stepOk = draft.step === 1
    ? step1QuestionsOk
    : draft.step === 2
      ? placeReady(draft) && validWhen
      : placeReady(draft) && validWhen && step1QuestionsOk;

  const boostCfg = config.boost ?? DEFAULT_WORK_BOOST_CONFIG;
  const calloutAmount = activeSub?.calloutUgx ?? trade.calloutDefaultUgx ?? bp?.calloutDefaultUgx ?? 0;
  const boostFee = draft.boostTier === "wide_invite"
    ? boostCfg.wideInviteFeeUgx
    : draft.boostTier === "priority"
      ? boostCfg.priorityFeeUgx
      : 0;
  const upfrontKey = JSON.stringify([trade.id, activeSub?.id, draft.calloutGuarantee, draft.boostTier, draft.urgentBonusUgx]);
  const upfront = updatedUpfront?.key === upfrontKey ? updatedUpfront.amount : {
    inspectionUgx: draft.calloutGuarantee && boostCfg.calloutGuaranteeEnabled ? calloutAmount : 0,
    expressUgx: boostCfg.enabled ? draft.urgentBonusUgx : 0,
    spotlightUgx: boostCfg.enabled ? boostFee : 0,
  };
  const upfrontTotalUgx = workFixUpfrontTotal(upfront);

  const readiness = useMemo(
    () =>
      computeFixReadinessScore({
        hasSubservice: Boolean(activeSub),
        answersCount: Object.keys(draft.subserviceAnswers).length + Object.keys(draft.answers).length,
        needsVehicle: Boolean(bp?.allowVehicle),
        hasVehicle: Boolean(draft.vehicle?.make && draft.vehicle?.model),
        hasPhoto: Boolean(draft.photoDataUrl),
        hasVoice: Boolean(draft.voiceDataUrl),
        noteLength: draft.note.trim().length + draft.accessNotes.trim().length,
        hasPin: draft.lat != null && draft.lng != null,
      }),
    [activeSub, draft, bp?.allowVehicle],
  );

  function goBack() {
    if (draft.step > 1) patch({ step: (draft.step - 1) as 1 | 2 });
    else goUpFromModule(router, window.location.pathname);
  }
  useRegisterNavBack(true, goBack);

  async function post() {
    if (posting.current || busy) return;
    if (!stepOk || draft.lat == null || draft.lng == null) {
      setLocalError("Complete the service questions, pin the place on the map, and choose when.");
      return;
    }
    posting.current = true;
    setBusy(true);
    setFailure(null);
    setLocalError(null);
    setUploadError(null);
    const slot = draft.when === "later" ? chosenSlot : null;
    try {
      let jobId = postedId;
      if (!jobId) {
        const res = await api.workPostFixJob({
          tradeId: trade.id,
          subserviceId: activeSub?.id,
          answers: draft.answers,
          subserviceAnswers: activeSub ? draft.subserviceAnswers : undefined,
          vehicle: bp?.allowVehicle ? draft.vehicle : undefined,
          partsPolicy: bp?.allowPartsPolicy ? draft.partsPolicy : undefined,
          utilities: bp?.allowUtilities ? draft.utilities : undefined,
          accessNotes: draft.accessNotes.trim() || undefined,
          calloutGuarantee: draft.calloutGuarantee || undefined,
          expectedUpfront: upfront,
          boostTier: draft.boostTier !== "none" ? draft.boostTier : undefined,
          urgentBonusUgx: draft.urgentBonusUgx > 0 ? draft.urgentBonusUgx : undefined,
          note: draft.note.trim(),
          address: draft.address.trim(),
          area: draft.area || undefined,
          lat: draft.lat,
          lng: draft.lng,
          placeLabel: draft.placeLabel || undefined,
          timeBand: fixTimeBand(slot),
          scheduledFor: slot ? slot.startsAt.toISOString() : undefined,
          scheduledLabel: slot ? fixScheduledLabel(slot.startsAt) : undefined,
          idempotencyKey: draft.idempotencyKey,
        });
        jobId = res.job.id;
        setPostedId(jobId);
      }
      const failed: string[] = [];
      if (config.photosEnabled && draft.photoDataUrl) {
        try { await api.workUploadJobPhoto(jobId, dataUrlToBlob(draft.photoDataUrl)); }
        catch { failed.push("photo"); }
      }
      if (config.voiceEnabled && draft.voiceDataUrl) {
        try { await api.workUploadFixVoice(jobId, dataUrlToBlob(draft.voiceDataUrl)); }
        catch { failed.push("voice note"); }
      }
      if (failed.length) {
        setUploadError(`Your job is posted. The ${failed.join(" and ")} didn't upload.`);
        posting.current = false;
        setBusy(false);
        return;
      }
      clearDraft();
      router.push(`/services/work/${encodeURIComponent(jobId)}`);
    } catch (err) {
      const revised = err instanceof ApiError && err.code === "fix_upfront_changed"
        ? readWorkFixUpfront(err.details?.upfront) : null;
      if (revised) {
        setUpdatedUpfront({ key: upfrontKey, amount: revised });
        setTopUp(null);
        setLocalError(`The upfront cost changed from ${formatUgx(upfrontTotalUgx)} to ${formatUgx(workFixUpfrontTotal(revised))}. Nothing was charged or posted. Review each amount and confirm again.`);
        posting.current = false;
        setBusy(false);
        return;
      }
      const f = workFailure(err);
      setFailure(f);
      if (f.topUp && upfrontTotalUgx > 0) {
        topUpNonce.current += 1;
        setTopUp({ needed: upfrontTotalUgx, nonce: topUpNonce.current });
      }
      posting.current = false;
      setBusy(false);
    }
  }

  function next() {
    if (!stepOk) {
      setLocalError(
        draft.step === 1
          ? bp ? "Select the specific service and answer the diagnostic prompts." : "Choose an answer for each question."
          : "Pin the place on the map and choose when.",
      );
      return;
    }
    patch({ step: (draft.step + 1) as 2 | 3 });
  }

  const detailPriceLabel = upfrontTotalUgx > 0 ? formatUgx(upfrontTotalUgx) : "No payment yet";
  const nav = draft.step < 3
    ? {
        tone: "gold" as const,
        label: draft.step === 1 ? "Continue" : "Review",
        sublabel: draft.step === 1 ? "Location & time" : "Step 2 of 3",
        disabled: busy || !stepOk,
        busy,
        onClick: next,
      }
    : reduce
      ? {
          tone: "gold" as const,
          label: busy ? "Posting…" : uploadError ? "Retry upload" : "Post job",
          sublabel: uploadError ? "Job is posted" : detailPriceLabel,
          disabled: busy || !stepOk,
          busy,
          onClick: post,
        }
      : {
          tone: "gold" as const,
          confirmation: true,
          label: "Post job",
          confirmationLabel: upfrontTotalUgx > 0 ? "Slide to pay & post" : "Slide to post",
          detail: detailPriceLabel,
          disabled: busy || !stepOk,
          busy,
          onClick: post,
        };
  useRegisterNavPrimaryAction(draft.step === 2 ? null : nav);

  const summary = activeSub
    ? [
        activeSub.name,
        ...Object.values(draft.subserviceAnswers).map((v) => (Array.isArray(v) ? v.join(", ") : v)),
      ].filter(Boolean).join(" · ")
    : trade.questions.map((q) => q.chips.find((c) => c.id === draft.answers[q.id])?.label).filter(Boolean).join(" · ");

  const whereDisplay = draft.address.trim()
    ? (draft.placeLabel && draft.placeLabel !== draft.address ? `${draft.placeLabel} · ${draft.area || draft.address}` : draft.address)
    : trade.id === "mechanic" ? "Where is the vehicle?" : "Come to?";
  const needsPin = draft.address.trim().length >= 3 && (draft.lat == null || draft.lng == null);

  const guideMin = activeSub?.guideMinUgx ?? trade.guideMinUgx ?? bp?.guideMinUgx;
  const guideAvg = activeSub?.guideAvgUgx ?? trade.guideAvgUgx ?? bp?.guideAvgUgx;
  const guideMax = activeSub?.guideMaxUgx ?? trade.guideMaxUgx ?? bp?.guideMaxUgx;
  const guideUnit = activeSub?.unitLabel ?? bp?.unitLabel ?? "estimated labour";

  function togglePromptAnswer(promptId: string, option: string, kind: "single" | "multi") {
    if (kind === "single") {
      patch({ subserviceAnswers: { ...draft.subserviceAnswers, [promptId]: option } });
      return;
    }
    const cur = draft.subserviceAnswers[promptId];
    const list = Array.isArray(cur) ? cur : cur ? [cur] : [];
    const nextList = list.includes(option) ? list.filter((x) => x !== option) : [...list, option];
    patch({ subserviceAnswers: { ...draft.subserviceAnswers, [promptId]: nextList } });
  }

  return (
    <Shell>
      <h1 className="page-title">{draft.step === 1 ? trade.name : draft.step === 2 ? "Where and when?" : "Review your job"}</h1>
      <Progress step={draft.step} />

      {draft.step === 1 ? (
        <div className="space-y-5">
          {bp && bp.subservices.length > 0 ? (
            <>
              {hasUrgentGroup && hasPlannedGroup ? (
                <div className="filter-bar flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Urgency mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={draft.subserviceGroup === "urgent"}
                    onClick={() => patch({ subserviceGroup: "urgent", subserviceId: null, subserviceAnswers: {}, when: "asap", slotId: null })}
                    className="min-h-11 shrink-0 rounded-full px-4 text-xs font-bold"
                  >
                    {bp.groupLabels?.urgent ?? "Urgent / Roadside"}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={draft.subserviceGroup === "planned"}
                    onClick={() => patch({ subserviceGroup: "planned", subserviceId: null, subserviceAnswers: {} })}
                    className="min-h-11 shrink-0 rounded-full px-4 text-xs font-bold"
                  >
                    {bp.groupLabels?.planned ?? "Planned & Quoted"}
                  </button>
                </div>
              ) : null}

              <fieldset className="space-y-2.5">
                <legend className="text-base font-bold">
                  {trade.id === "mechanic"
                    ? draft.subserviceGroup === "urgent" ? "What happened on the road?" : "Which service or repair?"
                    : "Choose the specific job"}
                </legend>
                <div className="grid grid-cols-1 gap-2">
                  {visibleSubservices.map((sub) => {
                    const selected = draft.subserviceId === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          patch({
                            subserviceId: sub.id,
                            subserviceAnswers: selected ? draft.subserviceAnswers : {},
                            when: sub.group === "roadside" ? "asap" : draft.when,
                          })
                        }
                        className={`flex items-start justify-between gap-3 rounded-3xl border p-3.5 text-left transition-colors ${
                          selected ? "border-gold bg-gold/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-sm font-bold text-ink">
                            {sub.group === "roadside" ? <AlertTriangle className="h-4 w-4 shrink-0 text-gold" aria-hidden /> : null}
                            {sub.name}
                          </span>
                          <span className="mt-0.5 block text-xs leading-snug text-ink-500">{sub.summary}</span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-xs font-bold text-gold">
                            UGX {shortUgx(sub.guideMinUgx)}–{shortUgx(sub.guideMaxUgx)}
                          </span>
                          <span className="block text-[10px] text-ink-500">{sub.unitLabel}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {activeSub && activeSub.prompts && activeSub.prompts.length > 0 ? (
                <div className="space-y-4 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
                  {activeSub.prompts.map((prompt) => {
                    const current = draft.subserviceAnswers[prompt.id];
                    return (
                      <fieldset key={prompt.id} className="space-y-2">
                        <legend className="text-sm font-bold">
                          {prompt.label}
                          {prompt.kind === "multi" ? <span className="ml-1 font-normal text-xs text-ink-500">(pick all that apply)</span> : null}
                        </legend>
                        <div className="flex flex-wrap gap-2">
                          {prompt.options.map((opt) => {
                            const on = Array.isArray(current) ? current.includes(opt) : current === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                aria-pressed={on}
                                onClick={() => togglePromptAnswer(prompt.id, opt, prompt.kind)}
                                className={chipClass(on)}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      </fieldset>
                    );
                  })}
                  {trade.questions[1] ? (
                    <fieldset className="space-y-2 pt-1">
                      <legend className="text-sm font-bold">{trade.questions[1].prompt}</legend>
                      <div className="flex flex-wrap gap-2">
                        {trade.questions[1].chips.map((chip) => {
                          const on = draft.answers[trade.questions[1]!.id] === chip.id;
                          return (
                            <button
                              key={chip.id}
                              type="button"
                              aria-pressed={on}
                              onClick={() => patch({ answers: { ...draft.answers, [trade.questions[1]!.id]: chip.id } })}
                              className={chipClass(on)}
                            >
                              {chip.label}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            trade.questions.map((q) => (
              <fieldset key={q.id} className="space-y-2">
                <legend className="text-base font-bold">{q.prompt}</legend>
                <div className="flex flex-wrap gap-2">
                  {q.chips.map((chip) => {
                    const on = draft.answers[q.id] === chip.id;
                    return (
                      <button key={chip.id} type="button" aria-pressed={on} onClick={() => patch({ answers: { ...draft.answers, [q.id]: chip.id } })} className={chipClass(on)}>
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ))
          )}

          {guideMin != null && guideMax != null ? (
            <section className="rounded-3xl border border-gold/35 bg-gold/10 p-4" aria-label="Ugandan market price guide">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-gold">Kampala Market Guide</p>
                  <p className="mt-0.5 text-lg font-bold text-ink">
                    {formatUgx(guideMin)} – {formatUgx(guideMax)}
                  </p>
                  <p className="text-xs text-ink-500">
                    {guideAvg ? `Typical avg ${formatUgx(guideAvg)} · ` : ""}{guideUnit}
                  </p>
                </div>
                {calloutAmount > 0 ? (
                  <span className="rounded-2xl bg-[rgb(var(--surface-card))] px-2.5 py-1.5 text-right text-[11px]">
                    <span className="block text-ink-500">Inspection norm</span>
                    <strong className="text-ink">{formatUgx(calloutAmount)}</strong>
                  </span>
                ) : null}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-ink-500">
                Guidance only — nearby pros send itemised Labour + Parts quotes and you choose who to hire.
              </p>
            </section>
          ) : null}

          {bp?.allowVehicle ? (
            <>
              <VehiclePicker
                value={draft.vehicle}
                onChange={(vehicle) => patch({ vehicle })}
                isRoadside={draft.subserviceGroup === "urgent"}
              />
              {draft.vehicle?.drivable === "no" ? (
                <Link
                  href="/services/cargo"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3 text-xs"
                >
                  <span className="flex items-center gap-2 font-semibold text-ink">
                    <Truck className="h-4 w-4 text-gold" aria-hidden />
                    Need a flatbed carrier or recovery tow instead?
                  </span>
                  <span className="font-bold text-gold">Open Cargo →</span>
                </Link>
              ) : null}
            </>
          ) : null}

          {bp?.allowPartsPolicy ? (
            <fieldset className="space-y-2 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
              <legend className="text-sm font-bold">Spare parts & materials</legend>
              <div className="space-y-2">
                {(
                  [
                    ["pro_supplies", "Pro quotes & brings parts", "Pro itemises parts separately from labour so you can verify prices"],
                    ["customer_has_parts", "I already bought the parts (labour only)", "Quote covers fitting labour & consumables only"],
                    ["inspect_first", "Not sure — inspect & advise first", "Pro diagnoses on site or from your photo before quoting parts"],
                  ] as const satisfies readonly [WorkPartsPolicy, string, string][]
                ).map(([id, title, sub]) => {
                  const active = draft.partsPolicy === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => patch({ partsPolicy: id })}
                      className={`block w-full rounded-2xl border p-3 text-left ${
                        active ? "border-gold bg-gold/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                      }`}
                    >
                      <span className="block text-xs font-bold text-ink">{title}</span>
                      <span className="block text-[11px] text-ink-500">{sub}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}

          {bp?.allowUtilities ? (
            <section className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4" aria-label="Site utilities">
              <p className="text-sm font-bold">Water & electricity at the site</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={draft.utilities.power === "customer"}
                  onClick={() => patch({ utilities: { ...draft.utilities, power: "customer" } })}
                  className={chipClass(draft.utilities.power === "customer")}
                >
                  Power / Yaka on site
                </button>
                <button
                  type="button"
                  aria-pressed={draft.utilities.power === "provider"}
                  onClick={() => patch({ utilities: { ...draft.utilities, power: "provider" } })}
                  className={chipClass(draft.utilities.power === "provider")}
                >
                  Bring generator / cordless
                </button>
              </div>
              {bp.utilityWaterFeeUgx > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={draft.utilities.water === "customer"}
                    onClick={() => patch({ utilities: { ...draft.utilities, water: "customer" } })}
                    className={chipClass(draft.utilities.water === "customer")}
                  >
                    Tap water on site
                  </button>
                  <button
                    type="button"
                    aria-pressed={draft.utilities.water === "provider"}
                    onClick={() => patch({ utilities: { ...draft.utilities, water: "provider" } })}
                    className={chipClass(draft.utilities.water === "provider")}
                  >
                    Bring water
                  </button>
                </div>
              ) : null}
            </section>
          ) : null}

          <label className="block space-y-2" htmlFor="fix-note">
            <span className="text-base font-bold">Extra details <span className="font-normal text-ink-500">(optional)</span></span>
            <textarea
              id="fix-note"
              value={draft.note}
              maxLength={500}
              rows={3}
              onChange={(e) => patch({ note: e.target.value })}
              placeholder={
                trade.id === "mechanic"
                  ? "e.g. Clicking sound when turning key, parked at Shell Lugogo"
                  : "e.g. Started leaking this morning, mixer tap brand is Cobra"
              }
              className="w-full rounded-3xl border border-[var(--border-faint)] text-base text-ink"
            />
          </label>

          {config.photosEnabled || config.voiceEnabled ? (
            <div className="space-y-2">
              <p className="text-base font-bold">Photo and voice note</p>
              <div className="flex flex-wrap items-center gap-3">
                {config.photosEnabled ? <PhotoSlot draft={draft} prompt={trade.photoPrompt} onChange={(photoDataUrl) => patch({ photoDataUrl })} /> : null}
                {config.voiceEnabled ? <VoiceSlot draft={draft} prompt={trade.voicePrompt} maxSeconds={maxVoice} onChange={(voiceDataUrl) => patch({ voiceDataUrl })} /> : null}
              </div>
              <p className="text-xs text-ink-500">{draft.photoDataUrl ? "1 photo added. " : ""}{draft.voiceDataUrl ? "Voice note added." : trade.voicePrompt}</p>
            </div>
          ) : null}

          <ReadinessBar score={readiness.score} tier={readiness.tier} tips={readiness.tips} />
        </div>
      ) : null}

      {draft.step === 2 && !placeFlowOpen ? (
        <BookingLocationTimePrompt onClose={() => {
          setWhenOpen(false);
          patch({ step: 1, subserviceId: null, subserviceAnswers: {} });
        }} onDone={next} doneLabel="Review" disabled={busy || !stepOk}>
          <BookingPlaceField
            label={whereDisplay}
            onSearch={() => setPlaceFlowOpen(true)}
            whenLabel={draft.when === "later" && chosenSlot ? slotWhenLabel(chosenSlot.startsAt) : "Now"}
            whenOpen={whenOpen}
            whenControls="fix-when"
            onToggleWhen={() => setWhenOpen((o) => !o)}
          />
          {whenOpen ? (
            <BookingSlotChoices
              id="fix-when"
              days={days}
              minLeadMinutes={minLeadMinutes}
              nowSub={trade.id === "mechanic" ? "Dispatch nearest mobile mechanic now" : "As soon as a pro can come"}
              chosen={chosenSlot}
              onNow={() => { patch({ when: "asap", slotId: null }); setWhenOpen(false); }}
              onPick={(slot) => { patch({ when: "later", slotId: slot.id }); setWhenOpen(false); }}
            />
          ) : null}
          <LaundryLocations
            value={{
              locationId: draft.placeId,
              label: draft.placeLabel || undefined,
              address: draft.address,
              area: draft.area,
              lat: draft.lat ?? undefined,
              lng: draft.lng ?? undefined,
            }}
            onChange={applyPickedPlace}
          />
          <label className="block space-y-1.5" htmlFor="fix-access">
            <span className="text-sm font-bold">Gate, parking or landmark note <span className="font-normal text-ink-500">(optional)</span></span>
            <input
              id="fix-access"
              type="text"
              value={draft.accessNotes}
              maxLength={240}
              onChange={(e) => patch({ accessNotes: e.target.value })}
              placeholder={trade.id === "mechanic" ? "e.g. Basement B1 (low roof), askari at black gate" : "e.g. Green gate opposite Total, ask for Apt 4"}
              className="min-h-12 w-full rounded-2xl border border-[var(--border-faint)] px-4 text-sm text-ink"
            />
          </label>
          {needsPin ? (
            <p role="status" className="text-sm text-ink-500">
              This saved place needs a map pin.{" "}
              <button type="button" onClick={() => setPlaceFlowOpen(true)} className="font-bold text-gold">Pin it on the map</button>
            </p>
          ) : null}
          {draft.when === "later" && !validWhen ? (
            <p role="status" className="text-sm text-ink-500">
              That time slot is no longer available.{" "}
              <button type="button" onClick={() => setWhenOpen(true)} className="font-bold text-gold">Pick another time</button>
            </p>
          ) : null}
        </BookingLocationTimePrompt>
      ) : null}

      {draft.step === 3 ? (
        <div className="space-y-3">
          <ReviewRow icon={<Wrench className="h-4 w-4" />} kicker="Service & scope" title={`${trade.name}: ${summary || "the problem you described"}`} onEdit={() => patch({ step: 1 })} />
          {draft.vehicle ? (
            <ReviewRow icon={<Car className="h-4 w-4" />} kicker="Vehicle" title={formatVehicleSpec(draft.vehicle)} onEdit={() => patch({ step: 1 })} />
          ) : null}
          {draft.partsPolicy ? (
            <ReviewRow
              icon={<Sparkles className="h-4 w-4" />}
              kicker="Parts policy"
              title={
                draft.partsPolicy === "customer_has_parts"
                  ? "Customer has parts (labour only)"
                  : draft.partsPolicy === "pro_supplies"
                    ? "Pro quotes & brings parts"
                    : "Inspect & advise first"
              }
              onEdit={() => patch({ step: 1 })}
            />
          ) : null}
          <ReviewRow icon={<Camera className="h-4 w-4" />} kicker="Photo and voice" title={`${draft.photoDataUrl ? "1 photo" : "No photo"}${draft.voiceDataUrl ? ", voice note" : ""}`} onEdit={() => patch({ step: 1 })} />
          <ReviewRow icon={<MapPin className="h-4 w-4" />} kicker="Where" title={[draft.placeLabel, draft.area || draft.address].filter(Boolean).join(", ") || draft.address} onEdit={() => patch({ step: 2 })} />
          <ReviewRow icon={<Check className="h-4 w-4" />} kicker="When" title={draft.when === "later" && chosenSlot ? fixScheduledLabel(chosenSlot.startsAt) : "As soon as possible"} onEdit={() => patch({ step: 2 })} />

          <WorkBoostCard
            config={boostCfg}
            boostTier={draft.boostTier}
            onBoostTier={(boostTier) => patch({ boostTier })}
            urgentBonusUgx={draft.urgentBonusUgx}
            onUrgentBonus={(urgentBonusUgx) => patch({ urgentBonusUgx })}
            calloutGuarantee={draft.calloutGuarantee}
            calloutAmountUgx={calloutAmount}
            onCalloutGuarantee={(calloutGuarantee) => patch({ calloutGuarantee })}
          />

          <p className="flex gap-2 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-sm leading-relaxed">
            {upfrontTotalUgx > 0 ? <Rocket className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden /> : <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />}
            {upfrontTotalUgx > 0
              ? `${formatUgx(upfrontTotalUgx)} will be taken now from your Peebee wallet.`
              : "No payment yet. You pay only when you accept a quote, and Peebee holds it in escrow until you confirm the job is done."}
          </p>
          {upfrontTotalUgx > 0 && <div className="space-y-2 text-sm text-ink-500">
            <dl className="space-y-1">
              <div className="flex justify-between gap-2"><dt>Inspection hold</dt><dd>{formatUgx(upfront.inspectionUgx)}</dd></div>
              <div className="flex justify-between gap-2"><dt>Express bonus hold</dt><dd>{formatUgx(upfront.expressUgx)}</dd></div>
              <div className="flex justify-between gap-2"><dt>Spotlight visibility fee</dt><dd>{formatUgx(upfront.spotlightUgx)}</dd></div>
            </dl>
            <p>Inspection credit counts toward the selected quote. Held amounts are returned if the request ends without a provider; the visibility fee is separate.</p>
          </div>}

          {topUp ? <WorkTopUp key={topUp.nonce} neededUgx={topUp.needed} onCredited={() => void post()} /> : null}

          {uploadError ? (
            <div className="space-y-2 rounded-3xl border border-[rgb(var(--color-danger))] p-4" role="alert">
              <p className="text-sm font-semibold">{uploadError}</p>
              <button type="button" disabled={busy} onClick={() => void post()} className="min-h-12 w-full rounded-full bg-gold font-bold text-ink-gold disabled:opacity-50">Retry upload</button>
            </div>
          ) : null}
          {reduce ? null : (
            <button type="button" disabled={busy || !stepOk} onClick={() => void post()} className="min-h-12 w-full rounded-full bg-[rgb(var(--surface-muted))] font-semibold disabled:opacity-50">
              {uploadError ? "Tap to retry" : upfrontTotalUgx > 0 ? `Tap to pay ${formatUgx(upfrontTotalUgx)} & post` : "Tap to post instead"}
            </button>
          )}
        </div>
      ) : null}

      <Notice text={localError ?? undefined} />
      <Notice failure={failure} inlineTopUp={!!topUp} />
      {busy ? <p role="status" className="text-sm font-semibold text-gold">Posting your job…</p> : null}
      {placeFlowOpen ? (
        <PlaceFlow
          concept="shopping"
          initial={draft.address.trim() ? { destination: { label: draft.placeLabel || draft.area || draft.address, area: draft.area || null, address: draft.address || null, lat: draft.lat, lng: draft.lng } } : undefined}
          labels={{ destination: whereDisplay, confirm: "Use this place", search: whereDisplay }}
          onDone={(r) => { void applyFromFlow(r.destination); }}
          onClose={() => setPlaceFlowOpen(false)}
        />
      ) : null}
    </Shell>
  );
}

function ReadinessBar({ score, tier, tips }: { score: number; tier: "Basic" | "Clear" | "Quote-Ready"; tips: string[] }) {
  return (
    <div className="space-y-1.5 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5" aria-label="Job clarity">
      <div className="flex items-center justify-between text-xs">
        <span className="font-bold text-ink">Job brief clarity: <span className="text-gold">{tier}</span></span>
        <span className="font-semibold text-ink-500">{score}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]" aria-hidden>
        <span className="block h-full bg-gold transition-all" style={{ width: `${score}%` }} />
      </div>
      {tips[0] ? <p className="text-[11px] text-ink-500">Tip: {tips[0]}</p> : <p className="text-[11px] text-gold">Detailed brief — pros can quote accurate parts & labour right away.</p>}
    </div>
  );
}

function Progress({ step }: { step: 1 | 2 | 3 }) {
  return (
    <div className="flex items-center gap-2" aria-label={`Step ${step} of 3`}>
      {[1, 2, 3].map((n) => <span key={n} className={`h-1.5 flex-1 rounded-full ${n <= step ? "bg-gold" : "bg-[rgb(var(--surface-muted))]"}`} />)}
      <span className="text-xs font-semibold text-ink-500">Step {step} of 3</span>
    </div>
  );
}

function SectionTitle({ title, action }: { title: string; action: React.ReactNode }) {
  return <div className="flex items-end justify-between gap-3"><h2 className="text-xl font-bold">{title}</h2>{action}</div>;
}

function ReviewRow({ icon, kicker, title, onEdit }: { icon: React.ReactNode; kicker: string; title: string; onEdit: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gold/15 text-gold">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-ink-500">{kicker}</span>
        <span className="block truncate font-semibold">{title}</span>
      </span>
      <button type="button" onClick={onEdit} className="min-h-11 shrink-0 font-bold text-gold">Edit</button>
    </div>
  );
}

function chipClass(on: boolean) {
  return `inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ${on ? "bg-gold text-ink-gold" : "border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink"}`;
}

function PhotoSlot({ draft, prompt, onChange }: { draft: FixDraft; prompt: string; onChange: (value: string | null) => void }) {
  return (
    <label className="grid h-16 w-16 cursor-pointer place-items-center overflow-hidden rounded-2xl border border-dashed border-gold text-gold">
      {draft.photoDataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={draft.photoDataUrl} alt="Problem" className="h-full w-full object-cover" />
      ) : <Camera className="h-6 w-6" aria-hidden />}
      <input type="file" accept="image/*" capture="environment" className="sr-only" aria-label={prompt} onChange={(e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        void compressImage(file).then((small) => readDataUrl(small)).then(onChange).catch(() => onChange(null));
      }} />
    </label>
  );
}

function VoiceSlot({ draft, prompt, maxSeconds, onChange }: { draft: FixDraft; prompt: string; maxSeconds: number; onChange: (value: string | null) => void }) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | null>(null);

  function stop() {
    rec.current?.stop();
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
    setRecording(false);
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This phone can't record a voice note. You can type it instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunks.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size > 0) void readDataUrl(blob).then(onChange).catch(() => setError("Couldn't save that recording."));
      };
      recorder.start();
      rec.current = recorder;
      setRecording(true);
      setSeconds(0);
      setError(null);
      timer.current = window.setInterval(() => setSeconds((n) => {
        if (n + 1 >= maxSeconds) stop();
        return n + 1;
      }), 1000);
    } catch {
      setError("Allow the microphone to record, or type the problem instead.");
    }
  }

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <button type="button" aria-pressed={recording} aria-label={recording ? "Stop voice note" : prompt} onClick={() => recording ? stop() : void start()} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gold text-ink-gold">
        {recording ? <Square className="h-4 w-4" aria-hidden /> : <Mic className="h-5 w-5" aria-hidden />}
      </button>
      {draft.voiceDataUrl && !recording ? (
        <VoicePlay url={draft.voiceDataUrl} onClear={() => onChange(null)} />
      ) : <span className="text-sm text-ink-500">{recording ? `Recording ${seconds}s` : prompt}</span>}
      {error ? <span className="text-xs text-ink-500">{error}</span> : null}
    </div>
  );
}

function VoicePlay({ url, onClear }: { url: string; onClear: () => void }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  return (
    <span className="flex items-center gap-2">
      <button type="button" aria-label="Play voice note" onClick={() => { audio.current ??= new Audio(url); void audio.current.play(); }} className="grid h-10 w-10 place-items-center rounded-full bg-gold text-ink-gold"><Play className="h-4 w-4" aria-hidden /></button>
      <button type="button" aria-label="Remove voice note" onClick={onClear} className="grid h-10 w-10 place-items-center text-ink-500"><Trash2 className="h-4 w-4" aria-hidden /></button>
    </span>
  );
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(url: string): Blob {
  const [meta, data] = url.split(",");
  const mime = /data:(.*?);/.exec(meta ?? "")?.[1] || "application/octet-stream";
  const binary = atob(data ?? "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
