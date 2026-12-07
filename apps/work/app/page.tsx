"use client";

import { formatVehicleSpec, type WorkJob } from "@peebee/shared";
import { Bookmark, Briefcase, Car, CheckCircle2, Clock, Flame, MapPin, Power, Rocket, ShieldCheck, Wrench } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { JobPhotos } from "../components/JobPhotos";
import { StatusBadge } from "../components/StatusBadge";
import { TabBar } from "../components/TabBar";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { estimatedEarnings, parseDbTime, ugx, whenLabel } from "../lib/format";

const PARTS_LABEL: Record<string, string> = {
  customer_has_parts: "Customer has parts",
  pro_supplies_parts: "Quote parts + labour",
  inspect_first: "Inspect before parts",
};

export default function HomePage() {
  const { provider, canWork, isOwner, refreshProvider } = useAuth();
  const [open, setOpen] = useState<WorkJob[]>([]);
  const [saved, setSaved] = useState<WorkJob[]>([]);
  const [active, setActive] = useState<WorkJob[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"open" | "saved" | "mine">("open");
  const [showAll, setShowAll] = useState(false);
  const [notices, setNotices] = useState<{ id: string; jobId: string | null; title: string; body: string }[]>([]);

  const load = useCallback(async () => {
    try {
      const [mine, feed, savedRes] = await Promise.all([
        api.workProviderJobs(),
        canWork && isOwner ? api.workOpenJobs() : Promise.resolve({ jobs: [] as WorkJob[] }),
        canWork && isOwner ? api.workSavedJobs().catch(() => ({ jobs: [] as WorkJob[] })) : Promise.resolve({ jobs: [] as WorkJob[] }),
      ]);
      setActive(mine.jobs.filter((j) => ["assigned", "quoted", "booked", "in_progress", "completed", "disputed"].includes(j.status)));
      setOpen(feed.jobs);
      setSaved(savedRes.jobs);
      if (isOwner) {
        const inbox = await api.workNotices().catch(() => ({ notices: [] }));
        setNotices(inbox.notices);
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [canWork, isOwner]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refresh the open-job feed after mount
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);

  if (!provider) return null;

  async function toggleOnline() {
    setError(null);
    try {
      const next = !provider!.online;
      let coords: { lat?: number; lng?: number } = {};
      if (next && typeof navigator !== "undefined" && navigator.geolocation) {
        coords = await new Promise((resolve) =>
          navigator.geolocation.getCurrentPosition(
            (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
            () => resolve({}),
            { timeout: 6000, maximumAge: 60000 },
          ),
        );
      }
      await api.workProviderUpdate({ online: next, ...coords });
      await refreshProvider();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function toggleSaved(jobId: string) {
    try {
      await api.workToggleSavedJob(jobId);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function accept(job: WorkJob, priceUgx?: number, etaMinutes?: number) {
    setBusyId(job.id);
    setError(null);
    setNotice(null);
    try {
      if (job.matchingMode === "broadcast") {
        await api.workAcceptJob(job.id);
        setNotice("Accepted. It is yours.");
      } else {
        await api.workOfferOnJob(job.id, { ...(priceUgx ? { priceUgx } : {}), ...(etaMinutes ? { etaMinutes } : {}) });
        setNotice(priceUgx ? "Quote sent." : "Offer sent.");
      }
      await load();
    } catch (err) {
      setError(errorMessage(err));
      await load();
    } finally {
      setBusyId(null);
    }
  }

  const canOpen = isOwner && canWork;
  const view = !canOpen ? "mine" : tab;
  const list = view === "open" ? open : view === "saved" ? saved : active;
  const shown = showAll ? list : list.slice(0, 6);

  return (
    <div className="space-y-4">
      {provider.status !== "approved" && (
        <div className="home-card space-y-1 !p-4">
          <p className="text-xl font-black text-ink">{provider.status === "pending" ? "Waiting for approval" : provider.status === "suspended" ? "Account suspended" : "Not approved"}</p>
          <p className="text-lg text-ink-500">{provider.statusNote || (provider.status === "pending" ? "Peebee is checking your account." : "Contact Peebee support.")}</p>
        </div>
      )}

      {isOwner && (
        <button
          type="button"
          onClick={toggleOnline}
          disabled={!canWork}
          className={`flex min-h-20 w-full items-center justify-between gap-3 rounded-3xl p-4 text-left transition active:scale-[0.99] disabled:opacity-50 ${provider.online ? "bg-gold text-ink-gold" : "home-card"}`}
        >
          <span className="text-2xl font-black">{provider.online ? "You are online" : "Go online"}</span>
          <Power className="h-8 w-8 shrink-0" aria-hidden />
        </button>
      )}

      {notices.map((n) => (
        <Link key={n.id} href={n.jobId ? `/jobs/${n.jobId}` : "/jobs"} onClick={() => void api.workReadNotice(n.id)} className="block rounded-3xl bg-gold p-4 text-ink-gold" role="status">
          <p className="text-xl font-black">{n.title}</p>
          <p className="text-base">{n.body}</p>
        </Link>
      ))}

      {error && <div className="rounded-2xl bg-red-500/10 p-3 text-lg font-bold text-red-600" role="alert">{error}</div>}
      {notice && <div className="rounded-2xl bg-green/10 p-3 text-lg font-bold text-green" role="status">{notice}</div>}

      {canOpen && (
        <TabBar
          label="Jobs"
          active={view}
          onChange={(t) => { setTab(t); setShowAll(false); }}
          tabs={[
            { id: "open", label: "Open", icon: Briefcase, count: open.length },
            { id: "saved", label: "Saved", icon: Bookmark, count: saved.length },
            { id: "mine", label: "Mine", icon: CheckCircle2, count: active.length },
          ]}
        />
      )}

      {view === "open" && !provider.online && <p className="home-card text-center text-lg text-ink-500">Go online to see jobs.</p>}
      {view === "open" && provider.online && open.length === 0 && <p className="home-card text-center text-lg text-ink-500">No jobs right now.</p>}
      {view === "saved" && saved.length === 0 && <p className="home-card text-center text-lg text-ink-500">Bookmark open jobs to review or quote later.</p>}
      {view === "mine" && active.length === 0 && <p className="home-card text-center text-lg text-ink-500">No jobs yet.</p>}

      {shown.map((j) =>
        view === "mine" ? (
          <JobCard key={j.id} job={j} />
        ) : (
          <div key={j.id} className="home-card space-y-3 !p-4">
            <JobSummary job={j} onToggleSaved={() => void toggleSaved(j.id)} />
            {needsFixQuote(j) ? <QuoteCountdown job={j} /> : null}
            {needsFixQuote(j) ? <JobPhotos jobId={j.id} canAdd={false} /> : null}
            {j.quotesFull ? <p className="text-lg font-bold text-ink" role="status">Quotes are full on this job.</p> : null}
            {j.myOffer ? (
              <div className="flex items-center justify-between gap-2">
                <p className="text-lg font-bold text-gold">Offer sent{j.myOffer.price_ugx ? ` · ${ugx(j.myOffer.price_ugx)}` : ""}. Waiting.</p>
                <Link href={`/jobs/${j.id}`} className="text-sm font-bold text-gold underline">Open &amp; Q&amp;A</Link>
              </div>
            ) : (
              <OpenJobAction job={j} busy={busyId === j.id} onAccept={(price, eta) => accept(j, price, eta)} />
            )}
          </div>
        ),
      )}
      {list.length > 6 && !showAll && (
        <button type="button" onClick={() => setShowAll(true)} className="flex min-h-14 w-full items-center justify-center text-lg font-bold text-gold">Show all {list.length}</button>
      )}
    </div>
  );
}

function JobSummary({ job, onToggleSaved }: { job: WorkJob; onToggleSaved?: () => void }) {
  const fix = job.fix ?? null;
  const vehicleText = formatVehicleSpec(fix?.vehicle);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {job.boosted ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-gold px-2.5 py-0.5 text-xs font-black text-ink-gold">
            <Rocket className="h-3.5 w-3.5" aria-hidden />
            {job.boostTier === "wide_invite" ? "Wide-Net Priority" : "Priority"}
          </span>
        ) : null}
        {(job.urgentBonusUgx ?? 0) > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-gold bg-gold/15 px-2.5 py-0.5 text-xs font-black text-gold">
            <Flame className="h-3.5 w-3.5" aria-hidden />
            +{ugx(job.urgentBonusUgx ?? 0)} express bonus
          </span>
        ) : null}
        {job.calloutGuaranteed ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-xs font-bold text-gold">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
            Call-out Protected
          </span>
        ) : null}
        {fix?.subserviceGroup === "roadside" ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-ink px-2.5 py-0.5 text-xs font-bold text-cream">
            Roadside Rescue
          </span>
        ) : null}
      </div>

      <div className="flex items-start justify-between gap-2">
        <Link href={`/jobs/${job.id}`} className="min-w-0 flex-1">
          <p className="text-xl font-black text-ink">
            {fix?.subserviceName ? `${job.service.name}: ${fix.subserviceName}` : `${job.service.name}${job.quantity > 1 ? ` × ${job.quantity}` : ""}`}
          </p>
        </Link>
        <div className="flex shrink-0 items-center gap-1.5">
          {onToggleSaved ? (
            <button
              type="button"
              aria-pressed={Boolean(job.savedByMe)}
              aria-label={job.savedByMe ? "Remove from saved jobs" : "Save job"}
              onClick={onToggleSaved}
              className={`grid h-10 w-10 place-items-center rounded-full border ${
                job.savedByMe ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500"
              }`}
            >
              <Bookmark className="h-4 w-4" aria-hidden />
            </button>
          ) : null}
          <StatusBadge status={job.status} />
        </div>
      </div>

      {fix ? (
        <div className="flex flex-wrap gap-1.5 text-xs font-bold">
          {vehicleText ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-1 text-ink">
              <Car className="h-3.5 w-3.5 text-gold" aria-hidden /> {vehicleText}
            </span>
          ) : null}
          {fix.partsPolicy && PARTS_LABEL[fix.partsPolicy] ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-1 text-ink">
              <Wrench className="h-3.5 w-3.5 text-gold" aria-hidden /> {PARTS_LABEL[fix.partsPolicy]}
            </span>
          ) : null}
          {fix.answers.slice(0, 3).map((a) => (
            <span key={`${a.question}-${a.answer}`} className="rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-1 text-ink-500">
              {a.answer}
            </span>
          ))}
        </div>
      ) : job.details ? (
        <p className="line-clamp-2 text-base text-ink-500">{job.details}</p>
      ) : null}

      <p className="flex items-center gap-2 text-lg text-ink-500"><MapPin className="h-5 w-5 shrink-0 text-gold" aria-hidden />{job.area || job.address || "Nearby area"}{job.distanceKm != null ? ` · ~${job.distanceKm} km` : ""}</p>
      <p className="flex items-center gap-2 text-lg text-ink-500"><Clock className="h-5 w-5 shrink-0 text-gold" aria-hidden />{fix?.scheduledLabel || whenLabel(job.scheduledFor)}</p>
      {fix?.priceGuide ? (
        <p className="text-sm font-bold text-ink-500">
          Kampala labour guide: <span className="text-ink">{ugx(fix.priceGuide.minUgx)} – {ugx(fix.priceGuide.maxUgx)}</span> ({fix.priceGuide.unitLabel})
        </p>
      ) : null}
      <p className="text-xl font-black text-ink">
        {job.service.type === "fix" && job.pricingMode === "quote" && job.priceUgx === 0
          ? "Send your price for this Fix job"
          : job.pricingMode === "quote" && job.priceUgx === 0
            ? `Quote needed · call-out ${ugx(job.calloutFeeUgx)}`
            : `About ${ugx(estimatedEarnings(job))}`}
      </p>
    </div>
  );
}

function needsFixQuote(job: WorkJob): boolean {
  return job.service.type === "fix" && job.pricingMode === "quote" && job.matchingMode === "customer_picks" && job.priceUgx === 0;
}

function QuoteCountdown({ job }: { job: WorkJob }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (!job.expiresAt) return null;
  const left = parseDbTime(job.expiresAt).getTime() - now;
  if (left <= 0) return <p className="text-lg font-bold text-ink" role="status">The quote window has closed.</p>;
  const mins = Math.floor(left / 60_000);
  const secs = Math.floor((left % 60_000) / 1000);
  return <p className="text-lg font-bold text-ink" role="timer">{mins}:{String(secs).padStart(2, "0")} left to quote</p>;
}

function OpenJobAction({ job, busy, onAccept }: { job: WorkJob; busy: boolean; onAccept: (price?: number, eta?: number) => void }) {
  const [price, setPrice] = useState("");
  const [eta, setEta] = useState("");
  const amount = Number(price);
  const etaMinutes = Number(eta);
  const floor = job.minQuoteUgx ?? 1;
  if (!needsFixQuote(job)) {
    return (
      <button type="button" onClick={() => onAccept()} disabled={busy} className="min-h-16 w-full rounded-2xl bg-gold text-xl font-extrabold text-ink-gold transition active:scale-[0.98] disabled:opacity-50">
        {busy ? "Please wait…" : job.matchingMode === "broadcast" ? "Accept" : "Send offer"}
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <label className="field-box block rounded-2xl px-4 py-3">
        <span className="text-sm font-bold text-ink-500">Quick quote total (UGX) · at least {ugx(floor)}</span>
        <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} className="w-full border-0 bg-transparent p-0 text-lg font-bold text-ink outline-none" aria-label="Your quote in UGX" />
      </label>
      <label className="field-box block rounded-2xl px-4 py-3">
        <span className="text-sm font-bold text-ink-500">Minutes until you arrive (optional)</span>
        <input inputMode="numeric" value={eta} onChange={(e) => setEta(e.target.value.replace(/\D/g, ""))} className="w-full border-0 bg-transparent p-0 text-lg font-bold text-ink outline-none" aria-label="Minutes until you arrive" />
      </label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button type="button" onClick={() => onAccept(amount, etaMinutes || undefined)} disabled={busy || amount < floor || !!job.quotesFull} className="min-h-14 w-full rounded-2xl bg-gold text-lg font-extrabold text-ink-gold transition active:scale-[0.98] disabled:opacity-50">
          {busy ? "Please wait…" : job.quotesFull ? "Quotes are full" : "Send quick quote"}
        </button>
        <Link href={`/jobs/${job.id}`} className="flex min-h-14 w-full items-center justify-center rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-base font-bold text-ink">
          Itemise parts &amp; labour →
        </Link>
      </div>
    </div>
  );
}

function JobCard({ job }: { job: WorkJob }) {
  return (
    <Link href={`/jobs/${job.id}`} className="home-card block !p-4 transition active:scale-[0.99]">
      <JobSummary job={job} />
    </Link>
  );
}
