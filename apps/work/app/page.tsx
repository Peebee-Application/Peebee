"use client";

import { formatVehicleSpec, type WorkJob } from "@peebee/shared";
import { Bookmark, Briefcase, Car, CheckCircle2, Clock, Flame, MapPin, Power, Rocket, ShieldCheck, Timer, Wrench } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { JobPhotos } from "../components/JobPhotos";
import { StatusBadge } from "../components/StatusBadge";
import { Banner, Field, IconCircle } from "../components/ui/WorkUI";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { createJobListLoader } from "../lib/job-lists";
import { providerHosted } from "@peebee/shared/provider-path";
import { estimatedEarnings, parseDbTime, ugx, whenLabel } from "../lib/format";

const PARTS_LABEL: Record<string, string> = {
  customer_has_parts: "Customer has parts",
  pro_supplies_parts: "Quote parts + labour",
  inspect_first: "Inspect before parts",
};

type JobList = "open" | "saved" | "mine";
type ListState = { items: WorkJob[]; loading: boolean; error: unknown };
const INITIAL_LIST: ListState = { items: [], loading: true, error: null };

export default function HomePage() {
  const { user, provider, isOwner } = useAuth();
  if (!user || !provider) return null;
  return <ProviderHome key={JSON.stringify([user.id, provider.id, isOwner])} />;
}

function ProviderHome() {
  const { provider, canWork, isOwner, refreshProvider } = useAuth();
  const [lists, setLists] = useState<Record<JobList, ListState>>({ open: INITIAL_LIST, saved: INITIAL_LIST, mine: INITIAL_LIST });
  const [notices, setNotices] = useState<{ id: string; jobId: string | null; title: string; body: string }[]>([]);
  const online = provider?.online === true;
  const open = online ? lists.open.items : [];
  const saved = lists.saved.items;
  const active = lists.mine.items;
  const loader = useMemo(() => createJobListLoader<JobList, WorkJob>((key, state) => {
    setLists((previous) => ({ ...previous, [key]: { ...previous[key], ...state } }));
  }), []);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"open" | "saved" | "mine">("open");
  const [showAll, setShowAll] = useState(false);
  const load = useCallback(() => loader.load([
    ["mine", async () => (await api.workProviderJobs()).jobs.filter((j) => ["assigned", "quoted", "booked", "in_progress", "completed", "disputed"].includes(j.status))],
    ["open", async () => online && canWork && isOwner ? (await api.workOpenJobs()).jobs : []],
    ["saved", async () => canWork && isOwner ? (await api.workSavedJobs()).jobs : []],
  ]), [loader, online, canWork, isOwner]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 20000);
    return () => { window.clearInterval(timer); loader.invalidate(); };
  }, [load, loader]);

  useEffect(() => {
    if (!isOwner) return;
    let live = true;
    const refresh = () => api.workNotices().then((inbox) => { if (live) setNotices(inbox.notices); }).catch(() => {});
    void refresh();
    const timer = window.setInterval(refresh, 20000);
    return () => { live = false; window.clearInterval(timer); };
  }, [isOwner]);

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
    if (!online) return;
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
  const currentList = lists[view];
  const loadCurrent = view !== "open" || online;

  return (
    <div className={providerHosted ? "wk-screen pz-page pz-master" : "wk-screen"} style={providerHosted ? undefined : { gap: 18 }}>
      {providerHosted && (
        <header className="pz-head">
          <div><p className="pz-kicker">{provider.companyName || provider.displayName}</p><h1 className="pz-title">Home</h1></div>
        </header>
      )}
      <div className="pz-col">
      {provider.status !== "approved" && (
        <div className="pv-card pv-card--pad pv-card--stack" style={{ flexDirection: "row", alignItems: "flex-start", gap: 14 }}>
          <IconCircle><Clock className="h-[22px] w-[22px]" aria-hidden /></IconCircle>
          <div className="min-w-0">
            <p className="text-[24px] font-bold leading-tight tracking-tight">{provider.status === "pending" ? "Waiting for approval" : provider.status === "suspended" ? "Account suspended" : "Not approved"}</p>
            <p className="mt-1 text-[17px] font-medium" style={{ color: "var(--wk-ink5)" }}>{provider.statusNote || (provider.status === "pending" ? "Peebee is checking your account." : "Contact Peebee support.")}</p>
          </div>
        </div>
      )}

      {/* Inside Peebee Provider the shared Online / Offline toggle in the header replaces this button. */}
      {isOwner && !providerHosted && (
        <button
          type="button"
          onClick={toggleOnline}
          disabled={!canWork}
          aria-pressed={provider.online}
          className={`wk-online ${provider.online ? "is-on" : ""}`}
        >
          <span>{provider.online ? "You are online" : "Go online"}</span>
          <Power className="h-8 w-8 shrink-0" aria-hidden />
        </button>
      )}

      {notices.map((n) => (
        <Link key={n.id} href={n.jobId ? `/jobs/${n.jobId}` : "/jobs"} onClick={() => void api.workReadNotice(n.id)} className="pv-info pv-info--note" role="status">
          <b>{n.title}</b>
          <span>{n.body}</span>
        </Link>
      ))}

      {error && <Banner tone="err">{error}</Banner>}
      {notice && <Banner tone="good">{notice}</Banner>}

      {canOpen && (
        <div className="filter-bar pv-tabs" role="tablist" aria-label="Jobs">
          {([
            { id: "open", label: "Open", icon: Briefcase, count: open.length },
            { id: "saved", label: "Saved & offered", icon: Bookmark, count: saved.length },
            { id: "mine", label: "Mine", icon: CheckCircle2, count: active.length },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={view === t.id}
              onClick={() => { setTab(t.id); setShowAll(false); }}
            >
              <t.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={2.2} aria-hidden />
              {t.label}{t.count > 0 ? ` (${t.count})` : ""}
            </button>
          ))}
        </div>
      )}

      {view === "open" && !online && <p className="pv-card pv-empty-state">Go online to see and take new jobs. Your saved jobs and existing commitments remain available.</p>}
      {loadCurrent && currentList.error != null && <Banner tone="err">
        {errorMessage(currentList.error)}{" "}
        <button type="button" className="pv-link" onClick={() => void load()}>Retry</button>
      </Banner>}
      {loadCurrent && currentList.loading && list.length === 0 && <p className="pv-card pv-empty-state" role="status">Loading jobs…</p>}
      {loadCurrent && !currentList.loading && !currentList.error && list.length === 0 && (
        <p className="pv-card pv-empty-state">{view === "open" ? "No jobs right now." : view === "saved" ? "Saved jobs and offers you’ve already sent appear here." : "No jobs yet."}</p>
      )}

      {shown.map((j) =>
        view === "mine" ? (
          <JobCard key={j.id} job={j} />
        ) : (
          <div key={j.id} className="pv-card pv-card--pad pv-card--stack">
            <JobSummary job={j} onToggleSaved={() => void toggleSaved(j.id)} />
            {needsFixQuote(j) ? <QuoteCountdown job={j} /> : null}
            {needsFixQuote(j) ? <JobPhotos jobId={j.id} canAdd={false} /> : null}
            {j.quotesFull ? <p className="text-[17px] font-bold" role="status">Quotes are full on this job.</p> : null}
            {j.myOffer ? (
              <div className="wk-stack" style={{ gap: 4 }}>
                <p className="text-[17px] font-extrabold wk-gold-text">Offer sent{j.myOffer.price_ugx ? ` · ${ugx(j.myOffer.price_ugx)}` : ""}. Waiting.</p>
                <Link href={`/jobs/${j.id}`} className="pv-link" style={{ fontSize: 15, minHeight: 36, textDecoration: "underline" }}>Open &amp; Q&amp;A</Link>
              </div>
            ) : online ? (
              <OpenJobAction job={j} busy={busyId === j.id} onAccept={(price, eta) => accept(j, price, eta)} />
            ) : <p className="wk-meta">Go online to take this job or send a new offer.</p>}
          </div>
        ),
      )}
      {list.length > 6 && !showAll && (
        <button type="button" onClick={() => setShowAll(true)} className="pv-button pv-button--block">Show all {list.length}</button>
      )}
      </div>
      {/* Tablets and desktop inside Provider: a summary and your jobs in hand beside the feed. */}
      {providerHosted && (
        <aside className="pz-detail" aria-label="Your work today">
          <div className="pv-stats">
            <div className="pv-stat"><span>Rating</span><strong>{provider.rating != null ? `★ ${provider.rating.toFixed(1)}` : "New"}</strong></div>
            <div className="pv-stat"><span>Jobs done</span><strong>{provider.jobsCompleted}</strong></div>
            <div className="pv-stat"><span>Open near you</span><strong>{open.length}</strong></div>
            <div className="pv-stat"><span>In hand</span><strong>{active.length}</strong></div>
            <div className="pv-stat pv-stat--wide pv-stat--ink"><span>Status</span><strong>{provider.online ? "Online, taking jobs" : "Offline"}</strong></div>
          </div>
          <section className="grid gap-2" aria-labelledby="wk-in-hand">
            <h2 id="wk-in-hand" className="pv-section-title">Your jobs</h2>
            {active.length ? (
              <ul className="pv-rows pv-card">
                {active.slice(0, 5).map((j) => (
                  <li key={j.id}>
                    <Link href={'/jobs/' + j.id} className="pv-row">
                      <span className="pv-row-text"><strong>{j.service.name}</strong><small>{j.area || j.address} · {whenLabel(j.scheduledFor)}</small></span>
                      <StatusBadge status={j.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="pv-card pv-empty-state">No jobs in hand yet.</p>}
            {isOwner && <Link href="/earnings" className="pv-link">See earnings →</Link>}
          </section>
        </aside>
      )}
    </div>
  );
}

function JobSummary({ job, onToggleSaved }: { job: WorkJob; onToggleSaved?: () => void }) {
  const fix = job.fix ?? null;
  const vehicleText = formatVehicleSpec(fix?.vehicle);
  const hasTags = job.boosted || (job.urgentBonusUgx ?? 0) > 0 || job.calloutGuaranteed || fix?.subserviceGroup === "roadside";
  return (
    <div className="wk-stack">
      {hasTags ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {job.boosted ? (
            <span className="pv-badge pv-badge--solid">
              <Rocket className="h-3.5 w-3.5" aria-hidden />
              {job.boostTier === "wide_invite" ? "Wide-Net Priority" : "Priority"}
            </span>
          ) : null}
          {(job.urgentBonusUgx ?? 0) > 0 ? (
            <span className="pv-badge pv-badge--gold">
              <Flame className="h-3.5 w-3.5" aria-hidden />
              +{ugx(job.urgentBonusUgx ?? 0)} express bonus
            </span>
          ) : null}
          {job.calloutGuaranteed ? (
            <span className="pv-badge pv-badge--gold">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
              Call-out Protected
            </span>
          ) : null}
          {fix?.subserviceGroup === "roadside" ? <span className="pv-badge pv-badge--ink">Roadside Rescue</span> : null}
        </div>
      ) : null}

      <div className="flex items-start justify-between gap-2">
        <Link href={`/jobs/${job.id}`} className="min-w-0 flex-1">
          <p className="wk-price" style={{ fontSize: 22 }}>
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
              className="pv-icon-button"
            >
              <Bookmark className="h-[18px] w-[18px]" aria-hidden />
            </button>
          ) : null}
          <StatusBadge status={job.status} />
        </div>
      </div>

      {fix ? (
        (vehicleText || (fix.partsPolicy && PARTS_LABEL[fix.partsPolicy]) || fix.answers.length > 0) ? (
          <div className="pv-pills">
            {vehicleText ? (
              <span className="pv-pill pv-pill--sm">
                <Car className="h-4 w-4 wk-gold-text" aria-hidden /> {vehicleText}
              </span>
            ) : null}
            {fix.partsPolicy && PARTS_LABEL[fix.partsPolicy] ? (
              <span className="pv-pill pv-pill--sm">
                <Wrench className="h-4 w-4 wk-gold-text" aria-hidden /> {PARTS_LABEL[fix.partsPolicy]}
              </span>
            ) : null}
            {fix.answers.slice(0, 3).map((a) => (
              <span key={`${a.question}-${a.answer}`} className="pv-pill pv-pill--sm">
                {a.answer}
              </span>
            ))}
          </div>
        ) : null
      ) : job.details ? (
        <p className="line-clamp-2 text-base" style={{ color: "var(--wk-ink5)" }}>{job.details}</p>
      ) : null}

      <div className="wk-stack" style={{ gap: 6 }}>
        <p className="wk-meta"><MapPin className="h-5 w-5" aria-hidden />{job.area || job.address || "Nearby area"}{job.distanceKm != null ? ` · ~${job.distanceKm} km` : ""}</p>
        <p className="wk-meta"><Clock className="h-5 w-5" aria-hidden />{fix?.scheduledLabel || whenLabel(job.scheduledFor)}</p>
      </div>
      {fix?.priceGuide ? (
        <p className="text-[14.5px] font-semibold" style={{ color: "var(--wk-ink5)" }}>
          Kampala labour guide: <b style={{ color: "var(--wk-ink)" }}>{ugx(fix.priceGuide.minUgx)} – {ugx(fix.priceGuide.maxUgx)}</b> ({fix.priceGuide.unitLabel})
        </p>
      ) : null}
      <p className="wk-price">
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
  if (left <= 0) return <p className="text-[17px] font-bold" role="status">The quote window has closed.</p>;
  const mins = Math.floor(left / 60_000);
  const secs = Math.floor((left % 60_000) / 1000);
  return (
    <p className="wk-row text-[17px] font-extrabold" style={{ gap: 8 }} role="timer">
      <Timer className="h-5 w-5 wk-gold-text" aria-hidden />
      {mins}:{String(secs).padStart(2, "0")} left to quote
    </p>
  );
}

function OpenJobAction({ job, busy, onAccept }: { job: WorkJob; busy: boolean; onAccept: (price?: number, eta?: number) => void }) {
  const [price, setPrice] = useState("");
  const [eta, setEta] = useState("");
  const amount = Number(price);
  const etaMinutes = Number(eta);
  const floor = job.minQuoteUgx ?? 1;
  if (!needsFixQuote(job)) {
    return (
      <button type="button" onClick={() => onAccept()} disabled={busy} className="pv-button pv-button--primary pv-button--block">
        {busy ? "Please wait…" : job.matchingMode === "broadcast" ? "Accept" : "Send offer"}
      </button>
    );
  }
  return (
    <div className="wk-stack">
      <Field label={`Quick quote total (UGX) · at least ${ugx(floor)}`}>
        <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} aria-label="Your quote in UGX" />
      </Field>
      <Field label="Minutes until you arrive (optional)">
        <input inputMode="numeric" value={eta} onChange={(e) => setEta(e.target.value.replace(/\D/g, ""))} aria-label="Minutes until you arrive" />
      </Field>
      <button type="button" onClick={() => onAccept(amount, etaMinutes || undefined)} disabled={busy || amount < floor || !!job.quotesFull} className="pv-button pv-button--primary pv-button--block">
        {busy ? "Please wait…" : job.quotesFull ? "Quotes are full" : "Send quick quote"}
      </button>
      <Link href={`/jobs/${job.id}`} className="pv-button pv-button--block">
        Itemise parts &amp; labour →
      </Link>
    </div>
  );
}

function JobCard({ job }: { job: WorkJob }) {
  return (
    <Link href={`/jobs/${job.id}`} className="pv-card pv-card--pad pv-card--stack transition active:scale-[0.99] motion-reduce:transform-none">
      <JobSummary job={job} />
    </Link>
  );
}
