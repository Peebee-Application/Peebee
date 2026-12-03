"use client";

import type { FixTrade, SavedLocation, WorkJob } from "@peebee/shared";
import { DEFAULT_FIX_TRADES } from "@peebee/shared";
import { Camera, Car, Check, ChevronLeft, ChevronRight, Droplets, Hammer, MapPin, Mic, Paintbrush, Play, Refrigerator, Square, Trash2, Wrench, Zap } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { answersReady, clearDraft, dayChoices, emptyDraft, loadDraft, placeReady, saveDraft, scheduledInstant, scheduledLabel, whenReady, type FixBand, type FixDraft } from "../../lib/fix-flow";
import { compressImage } from "../../lib/image-compress";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { useVoiceNoteMaxSeconds } from "../../lib/useVoiceNoteMaxSeconds";
import type { PickedLocation } from "../maps/map-types";
import { Notice, Spinner } from "../work/WorkUI";
import { formatWorkDate, workFailure, type WorkFailure } from "../work/work-utils";

const LocationMapPicker = dynamic(() => import("../LocationMapPicker").then((m) => m.LocationMapPicker), { ssr: false });

const ICONS: Record<string, typeof Wrench> = {
  plumbing: Droplets, electrical: Zap, mechanic: Car, carpentry: Hammer, painting: Paintbrush, appliances: Refrigerator,
};

type Config = { quoteWindowMinutes: number; maxQuotes: number; trades: FixTrade[]; photosEnabled: boolean; voiceEnabled: boolean; voiceMaxSeconds?: number; maxPhotoKb?: number };
type JobRow = WorkJob & { actions?: string[]; offerCount?: number };

export function FixScreen() {
  const params = useSearchParams();
  const tradeId = params.get("trade");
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

  useEffect(load, [load]); // eslint-disable-line react-hooks/set-state-in-effect -- load the admin trade list after mount

  if (loading && !config) return <Shell><Spinner label="Loading Fix" /></Shell>;
  if (!config && failure) {
    return (
      <Shell>
        <Notice failure={failure} />
        <button type="button" onClick={load} className="min-h-12 w-full rounded-full bg-gold font-bold text-ink-gold">Try again</button>
      </Shell>
    );
  }
  const ready = config ?? { quoteWindowMinutes: 20, maxQuotes: 5, trades: DEFAULT_FIX_TRADES, photosEnabled: true, voiceEnabled: false };
  const trade = tradeId ? ready.trades.find((t) => t.id === tradeId) : undefined;
  if (tradeId && !trade) {
    return (
      <Shell>
        <Notice text="That trade isn't available." />
        <Link href="/services/fix" className="font-bold text-gold">Back to Fix</Link>
      </Shell>
    );
  }
  return trade ? <FixWizard trade={trade} config={ready} /> : <FixHome config={ready} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-lg space-y-4 px-4 py-4 text-ink">{children}</div>;
}

function FixHome({ config }: { config: Config }) {
  const router = useRouter();
  const [jobs, setJobs] = useState<JobRow[] | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);
  const [allTrades, setAllTrades] = useState(false);
  const [allJobs, setAllJobs] = useState(false);
  useRegisterNavBack(false, () => router.push("/services"));

  useEffect(() => {
    api.workMyJobs()
      .then((r) => setJobs(r.jobs.filter((j) => j.service.type === "fix")))
      .catch(() => setJobError("Couldn't load your jobs."));
  }, []);

  const trades = allTrades ? config.trades : config.trades.slice(0, 6);
  const shownJobs = allJobs ? jobs ?? [] : (jobs ?? []).slice(0, 3);

  return (
    <Shell>
      <BackLink href="/services" label="Work" />
      <h1 className="text-4xl font-bold tracking-tight">Fix</h1>
      <section className="relative overflow-hidden rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
        <div className="pointer-events-none absolute -right-6 -top-8 h-40 w-40 rounded-full bg-gold/20 blur-2xl" aria-hidden />
        <p className="relative inline-flex items-center gap-1.5 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-1 text-xs font-semibold">
          <Check className="h-3.5 w-3.5 text-gold" aria-hidden /> Verified local pros
        </p>
        <h2 className="relative mt-4 max-w-[16rem] text-3xl font-bold leading-tight">Fixed right, close to home</h2>
        <Wrench className="absolute bottom-4 right-4 h-16 w-16 text-gold/80" aria-hidden />
      </section>

      <SectionTitle title="What needs fixing?" action={config.trades.length > 6 ? <button type="button" className="text-sm font-bold text-gold" onClick={() => setAllTrades((v) => !v)}>{allTrades ? "Show less" : "See all"}</button> : null} />
      <div className="grid grid-cols-2 gap-3">
        {trades.map((trade) => {
          const Icon = ICONS[trade.id] ?? Wrench;
          return (
            <Link key={trade.id} href={`/services/fix?trade=${encodeURIComponent(trade.id)}`} className="relative flex min-h-[76px] items-center gap-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-3">
              {trade.popular ? <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-gold px-2 py-0.5 text-[10px] font-bold text-ink-gold">Popular</span> : null}
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gold/15 text-gold"><Icon className="h-5 w-5" aria-hidden /></span>
              <span className="font-semibold">{trade.name}</span>
            </Link>
          );
        })}
      </div>

      <SectionTitle title="My jobs" action={(jobs?.length ?? 0) > 3 ? <button type="button" className="text-sm font-bold text-gold" onClick={() => setAllJobs((v) => !v)}>{allJobs ? "Show less" : "See all"}</button> : <Link href="/services/work" className="text-sm font-bold text-gold">See all</Link>} />
      {jobError ? <Notice text={jobError} /> : null}
      {jobs === null && !jobError ? <Spinner label="Loading your jobs" /> : null}
      {jobs && jobs.length === 0 ? <p className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-sm text-ink-500">Your Fix jobs will show up here.</p> : null}
      <ul className="space-y-3">
        {shownJobs.map((job) => <JobRowLink key={job.id} job={job} />)}
      </ul>
      <p className="text-xs leading-relaxed text-ink-500">Post a job, compare quotes from pros near you, then pay from your wallet only when you choose one. Peebee holds it until you confirm the work is done.</p>
    </Shell>
  );
}

function JobRowLink({ job }: { job: JobRow }) {
  const Icon = ICONS[job.fix?.tradeId ?? ""] ?? Wrench;
  const quotes = job.offerCount ?? 0;
  const hint = job.status === "open"
    ? quotes > 0 ? `${job.fix?.tradeName ?? job.service.name}: ${quotes} quote${quotes === 1 ? "" : "s"} ready` : "Waiting for quotes"
    : job.status === "booked" || job.status === "in_progress" ? "On the way"
    : job.status === "completed" ? "Please confirm"
    : job.status === "expired" ? "No quotes"
    : formatWorkDate(job.createdAt);
  return (
    <li>
      <Link href={`/services/work/${encodeURIComponent(job.id)}`} className="flex items-center gap-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gold/15 text-gold"><Icon className="h-5 w-5" aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{job.fix?.answers[0]?.answer ?? job.service.name}</span>
          <span className="block truncate text-xs text-ink-500">{job.status === "settled" ? `Done · ${formatWorkDate(job.settledAt)}` : hint}</span>
        </span>
        {quotes > 0 && job.status === "open" ? <span className="text-sm font-bold text-gold">View</span> : <ChevronRight className="h-4 w-4 text-ink-500" aria-hidden />}
      </Link>
    </li>
  );
}

function FixWizard({ trade, config }: { trade: FixTrade; config: Config }) {
  const router = useRouter();
  const [draft, setDraft] = useState<FixDraft>(() => emptyDraft(trade.id));
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<WorkFailure | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedLocation[]>([]);
  const [mapOpen, setMapOpen] = useState(false);
  const [reduce, setReduce] = useState(false);
  const posting = useRef(false);
  const [postedId, setPostedId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const globalVoice = useVoiceNoteMaxSeconds();
  const maxVoice = config.voiceMaxSeconds ?? globalVoice;

  useEffect(() => {
    // The draft is in localStorage, readable only after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(loadDraft(trade.id));
    setReady(true);
    api.getLocations().then((r) => setSaved(r.locations)).catch(() => {});
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduce(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [trade.id]);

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

  const stepOk = draft.step === 1
    ? answersReady(trade.questions.map((q) => q.id), draft.answers)
    : draft.step === 2
      ? placeReady(draft) && whenReady(draft)
      : placeReady(draft) && whenReady(draft) && answersReady(trade.questions.map((q) => q.id), draft.answers);

  function goBack() {
    if (draft.step > 1) patch({ step: (draft.step - 1) as 1 | 2 });
    else router.push("/services/fix");
  }
  useRegisterNavBack(true, goBack);

  async function post() {
    if (posting.current || busy) return;
    if (!stepOk || draft.lat == null || draft.lng == null) {
      setLocalError("Add what's wrong, a map pin, and when you need it.");
      return;
    }
    posting.current = true;
    setBusy(true);
    setFailure(null);
    setLocalError(null);
    setUploadError(null);
    const later = draft.when === "later" && draft.band;
    try {
      let jobId = postedId;
      if (!jobId) {
        const res = await api.workPostFixJob({
          tradeId: trade.id,
          answers: draft.answers,
          note: draft.note.trim(),
          address: draft.address.trim(),
          area: draft.area || undefined,
          lat: draft.lat,
          lng: draft.lng,
          placeLabel: draft.placeLabel || undefined,
          timeBand: later ? draft.band as FixBand : "asap",
          scheduledFor: later ? scheduledInstant(draft.day, draft.band as FixBand).toISOString() : undefined,
          scheduledLabel: later ? scheduledLabel(draft.day, draft.band as FixBand) : undefined,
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
      setFailure(workFailure(err));
      posting.current = false;
      setBusy(false);
    }
  }

  function next() {
    if (!stepOk) {
      setLocalError(draft.step === 1 ? "Choose an answer for each question." : "Pin the place on the map and choose when.");
      return;
    }
    patch({ step: (draft.step + 1) as 2 | 3 });
  }

  const nav = draft.step < 3
    ? { tone: "gold" as const, label: draft.step === 1 ? "Continue" : "Review job", sublabel: draft.step === 1 ? "Where and when" : "Step 2 of 3", disabled: busy || !stepOk, busy, onClick: next }
      : reduce
      ? { tone: "gold" as const, label: busy ? "Posting…" : uploadError ? "Retry upload" : "Post job", sublabel: uploadError ? "Job is posted" : "No payment yet", disabled: busy || !stepOk, busy, onClick: post }
      : { tone: "gold" as const, confirmation: true, label: "Post job", confirmationLabel: "Swipe to post job", detail: "No payment yet", disabled: busy || !stepOk, busy, onClick: post };
  useRegisterNavPrimaryAction(nav);

  const days = useMemo(() => dayChoices(), []);
  const summary = trade.questions.map((q) => q.chips.find((c) => c.id === draft.answers[q.id])?.label).filter(Boolean).join(" · ");

  return (
    <Shell>
      <BackLink onClick={goBack} label="Fix" />
      <h1 className="text-4xl font-bold tracking-tight">{draft.step === 1 ? trade.name : draft.step === 2 ? "Where and when?" : "Review your job"}</h1>
      {draft.step === 1 ? <p className="text-lg text-ink-500">Tell us what is wrong</p> : draft.step === 2 ? <p className="text-lg text-ink-500">Pros see your area, not your door</p> : null}
      <Progress step={draft.step} />

      {draft.step === 1 ? (
        <div className="space-y-5">
          {trade.questions.map((q) => (
            <fieldset key={q.id} className="space-y-2">
              <legend className="text-base font-bold">{q.prompt}</legend>
              <div className="flex flex-wrap gap-2">
                {q.chips.map((chip) => {
                  const on = draft.answers[q.id] === chip.id;
                  return (
                    <button key={chip.id} type="button" aria-pressed={on} onClick={() => patch({ answers: { ...draft.answers, [q.id]: chip.id } })} className={chipClass(on)}>
                      {on ? <Check className="h-4 w-4" aria-hidden /> : null}{chip.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <label className="block space-y-2" htmlFor="fix-note">
            <span className="text-base font-bold">Anything else? <span className="font-normal text-ink-500">(optional)</span></span>
            <textarea id="fix-note" value={draft.note} maxLength={500} rows={3} onChange={(e) => patch({ note: e.target.value })} placeholder="The tap under the sink drips all day" className="w-full rounded-3xl border border-[var(--border-faint)] text-base text-ink" />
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
        </div>
      ) : null}

      {draft.step === 2 ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Saved places">
            {saved.map((place) => {
              const on = draft.placeId === place.id;
              return <button key={place.id} type="button" aria-pressed={on} onClick={() => pickSaved(place, patch)} className={chipClass(on)}>{place.label}</button>;
            })}
            <button type="button" onClick={() => setMapOpen(true)} className={chipClass(false)}>+ Add</button>
          </div>
          <div className="overflow-hidden rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))]">
            <div className="relative h-36 bg-[rgb(var(--surface-muted))]" aria-hidden>
              <div className="absolute inset-0 opacity-40" style={{ backgroundImage: "linear-gradient(rgb(var(--color-ink-500)) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--color-ink-500)) 1px, transparent 1px)", backgroundSize: "28px 28px" }} />
              <MapPin className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-full text-gold" />
            </div>
            <div className="flex items-center justify-between gap-3 p-4">
              <p className="min-w-0 font-semibold">{draft.address || "Pin the place on the map"}</p>
              <button type="button" onClick={() => setMapOpen(true)} className="shrink-0 font-bold text-gold">Change</button>
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-base font-bold">When?</legend>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" aria-pressed={draft.when === "asap"} onClick={() => patch({ when: "asap" })} className={wideClass(draft.when === "asap")}>ASAP</button>
              <button type="button" aria-pressed={draft.when === "later"} onClick={() => patch({ when: "later" })} className={wideClass(draft.when === "later")}>Pick a time</button>
            </div>
            {draft.when === "later" ? (
              <>
                <div className="grid grid-cols-4 gap-2" role="group" aria-label="Day">
                  {days.map((day) => (
                    <button key={day.id} type="button" aria-pressed={draft.day === day.id} onClick={() => patch({ day: day.id })} className={`min-h-16 rounded-2xl border text-center ${draft.day === day.id ? "border-gold bg-gold text-ink-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}>
                      <span className="block text-xs">{day.name}</span>
                      <span className="text-lg font-bold">{day.num}</span>
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Time of day">
                  {(["morning", "afternoon", "evening"] as const).map((band) => (
                    <button key={band} type="button" aria-pressed={draft.band === band} onClick={() => patch({ band })} className={chipClass(draft.band === band)}>{band[0].toUpperCase() + band.slice(1)}</button>
                  ))}
                </div>
              </>
            ) : null}
          </fieldset>
        </div>
      ) : null}

      {draft.step === 3 ? (
        <div className="space-y-3">
          <ReviewRow icon={<Droplets className="h-4 w-4" />} kicker="Job" title={`${trade.name}: ${summary || "the problem you described"}`} onEdit={() => patch({ step: 1 })} />
          <ReviewRow icon={<Camera className="h-4 w-4" />} kicker="Photo and voice" title={`${draft.photoDataUrl ? "1 photo" : "No photo"}${draft.voiceDataUrl ? ", voice note" : ""}`} onEdit={() => patch({ step: 1 })} />
          <ReviewRow icon={<MapPin className="h-4 w-4" />} kicker="Where" title={[draft.placeLabel, draft.area || draft.address].filter(Boolean).join(", ") || draft.address} onEdit={() => patch({ step: 2 })} />
          <ReviewRow icon={<Check className="h-4 w-4" />} kicker="When" title={draft.when === "later" && draft.band ? scheduledLabel(draft.day, draft.band) : "As soon as possible"} onEdit={() => patch({ step: 2 })} />
          <p className="flex gap-2 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-sm leading-relaxed">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
            No payment yet. You pay only when you accept a quote, and Peebee holds it until you confirm the job is done.
          </p>
          {uploadError ? (
            <div className="space-y-2 rounded-3xl border border-[rgb(var(--color-danger))] p-4" role="alert">
              <p className="text-sm font-semibold">{uploadError}</p>
              <button type="button" disabled={busy} onClick={() => void post()} className="min-h-12 w-full rounded-full bg-gold font-bold text-ink-gold disabled:opacity-50">Retry upload</button>
            </div>
          ) : null}
          {reduce ? null : (
            <button type="button" disabled={busy || !stepOk} onClick={() => void post()} className="min-h-12 w-full rounded-full bg-[rgb(var(--surface-muted))] font-semibold disabled:opacity-50">{uploadError ? "Tap to retry" : "Tap to post instead"}</button>
          )}
        </div>
      ) : null}

      <Notice text={localError ?? undefined} />
      <Notice failure={failure} />
      {busy ? <p role="status" className="text-sm font-semibold text-gold">Posting your job…</p> : null}
      {mapOpen ? (
        <LocationMapPicker
          initial={draft.lat != null && draft.lng != null ? { lat: draft.lat, lng: draft.lng } : undefined}
          onCancel={() => setMapOpen(false)}
          onConfirm={(loc) => { applyPin(loc, patch); setMapOpen(false); }}
        />
      ) : null}
    </Shell>
  );
}

function pickSaved(place: SavedLocation, patch: (next: Partial<FixDraft>) => void) {
  if (place.lat == null || place.lng == null) {
    patch({ placeId: place.id, placeLabel: place.label, address: place.address || place.area || place.label, area: place.area ?? "", lat: null, lng: null });
    return;
  }
  patch({ placeId: place.id, placeLabel: place.label, address: place.address || place.area || place.label, area: place.area ?? "", lat: place.lat, lng: place.lng });
}

function applyPin(loc: PickedLocation, patch: (next: Partial<FixDraft>) => void) {
  const address = loc.address || loc.area || "Pinned location";
  patch({ placeId: null, placeLabel: "", address, area: loc.area ?? "", lat: loc.lat, lng: loc.lng });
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

function BackLink({ href, label, onClick }: { href?: string; label: string; onClick?: () => void }) {
  const className = "inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-ink-500";
  const inner = <><ChevronLeft className="h-4 w-4" aria-hidden /> {label}</>;
  return href ? <Link href={href} className={className}>{inner}</Link> : <button type="button" onClick={onClick} className={className}>{inner}</button>;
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
function wideClass(on: boolean) {
  return `min-h-12 rounded-full px-3 text-sm font-semibold ${on ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"}`;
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
