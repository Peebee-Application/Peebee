"use client";

import { talentDayTime } from "@peebee/shared";
import { HIRE_CATEGORIES, searchHireRoles, type TalentContractSummary, type TalentWorker } from "@peebee/shared";
import { BadgeCheck, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, ArrowUpRight, Search, SlidersHorizontal, Star, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  activeFilterCount, applyFilters, dayKey, defaultPlan, distanceLabel, hireProgress, initialOf, workerPhotoSrc, isRunning, NO_FILTERS, parsePlan, planPill, planQuery,
  rateParts, workerHref, type HireFilters, type HirePlan, type HireProgress,
} from "../../lib/hire-home";
import { getStoredCustomerCoordinates } from "../../lib/location";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import { goUpFromModule } from "../../lib/nav-up";
import { jobsFailure, type JobsFailure } from "../jobs/jobs-utils";
import { Unavailable } from "../jobs/JobsUI";
import { useJobsConfig } from "../jobs/useJobsConfig";
import { parseWorkDate } from "../work/work-utils";
import { hireIcon } from "./hire-icons";
import { HireFilterSheet, HireMenuSheet, HireWhenSheet } from "./HireSheets";

/** Where a worker goes to list themselves. The workers app has no Hire route yet, so this is its sign-up page. */
export const LIST_YOURSELF_URL = "https://work.peebee.online/hire";
const PLAN_KEY = "peebee-hire-plan";

type MyHire = { contract: TalentContractSummary; progress: HireProgress };

function kindLabel(f: HireFilters, categoryLabel: (id: string) => string): string {
  return f.kind ? (f.kind.type === "role" ? f.kind.role : categoryLabel(f.kind.id)) : "";
}

/**
 * Hire home: say when you need someone, then see who is free nearby. A person's card opens their profile,
 * where the gold Hire button starts the existing invite / post-a-job flow.
 */
export function HireHome() {
  const router = useRouter();
  useRegisterNavBack(true, () => goUpFromModule(router, window.location.pathname));
  const { config, failure: configFailure } = useJobsConfig({ needMe: false });

  // Dates survive a trip to a profile and back. The pill text differs between server and phone, hence suppressHydrationWarning on it.
  const [plan, setPlan] = useState<HirePlan>(() => {
    const fresh = defaultPlan(new Date());
    if (typeof window === "undefined") return fresh;
    try {
      const stored = parsePlan(sessionStorage.getItem(PLAN_KEY) ?? "");
      return stored && stored.start >= dayKey(new Date()) ? stored : fresh;
    } catch { return fresh; }
  });
  const [text, setText] = useState("");
  const [filters, setFilters] = useState<HireFilters>(NO_FILTERS);
  const [whenOpen, setWhenOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [workers, setWorkers] = useState<TalentWorker[] | null>(null);
  const [failure, setFailure] = useState<JobsFailure | null>(null);
  const [hires, setHires] = useState<MyHire[]>([]);

  useEffect(() => {
    try { sessionStorage.setItem(PLAN_KEY, planQuery(plan)); } catch {}
  }, [plan]);

  // Nearby people from the existing talent search. Availability, distance, price and verified are applied here, so no Pro filters are used.
  useEffect(() => {
    if (!config?.enabled) return;
    let live = true;
    const here = getStoredCustomerCoordinates();
    api
      .talentSearchWorkers({ sort: here ? "nearest" : "best", lat: here?.lat, lng: here?.lng, limit: 50 })
      .then((r) => live && setWorkers(r.workers))
      .catch((err) => { if (live) { setFailure(jobsFailure(err)); setWorkers([]); } });
    return () => { live = false; };
  }, [config?.enabled]);

  // My hires: contracts I pay for that are running, with progress to the end date from the job's dates.
  useEffect(() => {
    if (!config?.enabled) return;
    let live = true;
    api
      .talentContracts("employer")
      .then(async (r) => {
        const running = r.contracts.filter(isRunning).slice(0, 3);
        const now = new Date();
        const rows = await Promise.all(running.map(async (contract) => {
          const job = await api.talentJob(contract.jobId).then((j) => ({ startsAt: parseWorkDate(j.job.startsAt), plannedEnd: j.job.plannedEndDay ? talentDayTime(j.job.plannedEndDay, true) : null })).catch(() => null);
          return { contract, progress: hireProgress(contract, job, now) };
        }));
        if (live) setHires(rows);
      })
      .catch(() => {});
    return () => { live = false; };
  }, [config?.enabled]);

  const people = useMemo(() => applyFilters(workers ?? [], filters, text), [workers, filters, text]);
  const suggestions = useMemo(() => (text.trim().length >= 2 ? searchHireRoles(text, 6) : []), [text]);
  const nFilters = activeFilterCount(filters);
  const categoryLabel = (id: string) => HIRE_CATEGORIES.find((c) => c.id === id)?.label ?? id;
  const activeText = [kindLabel(filters, categoryLabel), filters.maxKm ? `within ${filters.maxKm} km` : "", filters.maxRateUgx ? `up to ${filters.maxRateUgx / 1000}k` : "", filters.verifiedOnly ? "verified" : ""].filter(Boolean).join(" · ");

  const header = (
    <div className="hr-head">
      <h1 className="page-title">Hire</h1>
      <div className="hr-head-actions">
        <a href={LIST_YOURSELF_URL} className="hr-listpill"><UserPlus size={18} strokeWidth={2.2} aria-hidden />List yourself<ArrowUpRight size={16} strokeWidth={2.4} aria-hidden /></a>
        <button type="button" className="hr-round" aria-label="More" onClick={() => setMenuOpen(true)}><Ellipsis size={22} aria-hidden /></button>
      </div>
    </div>
  );

  if (configFailure) {
    return (
      <main className="hr-home">
        {header}
        <Unavailable failure={configFailure} />
        <HireMenuSheet open={menuOpen} onClose={() => setMenuOpen(false)} />
      </main>
    );
  }

  const count = people.length;
  const searchOff = config ? !config.workerSearchEnabled : false;

  return (
    <main className="hr-home">
      {header}

      <div className="hr-where">
        <Search size={20} strokeWidth={2.2} aria-hidden />
        <input
          type="text"
          inputMode="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Who do you need?"
          aria-label="Who do you need?"
          enterKeyHint="search"
          autoComplete="off"
        />
        <button type="button" className="hr-when" onClick={() => setWhenOpen(true)} aria-label="Dates">
          <CalendarDays size={18} strokeWidth={2.2} aria-hidden />
          <span suppressHydrationWarning>{planPill(plan)}</span>
          <ChevronDown size={16} strokeWidth={2.4} aria-hidden />
        </button>
      </div>

      {suggestions.length > 0 ? (
        <div className="hr-suggest" role="listbox" aria-label="Kinds of work">
          {suggestions.map((s) => {
            const Icon = hireIcon(s.icon);
            return (
              <button key={s.role} type="button" role="option" aria-selected="false" className="hr-row" onClick={() => { setFilters((f) => ({ ...f, kind: { type: "role", role: s.role } })); setText(""); }}>
                <span className="hr-chip"><Icon size={20} strokeWidth={1.75} aria-hidden /></span>
                <span className="hr-txt"><span className="hr-suggest-text">{s.role}</span><span className="hr-sub">{s.categoryLabel}</span></span>
              </button>
            );
          })}
        </div>
      ) : (
        <>
          <div className="hr-count">
            <h2>{searchOff ? "Hire" : workers === null ? "Finding people" : `${count} open to work`}</h2>
            <button type="button" className="hr-filterbtn" onClick={() => setFilterOpen(true)}>
              <SlidersHorizontal size={18} strokeWidth={2.2} aria-hidden />Filter{nFilters > 0 ? <b>{nFilters}</b> : null}
            </button>
          </div>
          {!searchOff ? <p className="text-xs text-ink-500">Confirm your dates with the worker. Their calendar has not been checked.</p> : null}
          {activeText ? (
            <div className="hr-active"><span>{activeText}</span><button type="button" onClick={() => setFilters(NO_FILTERS)}>Clear</button></div>
          ) : null}

          <div className="hr-list" style={{ marginTop: 12 }} aria-busy={workers === null}>
            {searchOff ? (
              <div className="hr-empty"><h3>People search is off</h3><p>You can still post a job and let people apply.</p><Link href="/services/hire/post" className="ph-secondary">Post a job</Link></div>
            ) : workers === null ? (
              [0, 1, 2].map((i) => <div key={i} className="hr-skel" />)
            ) : failure && workers.length === 0 ? (
              <div className="hr-empty"><h3>Couldn&apos;t load people</h3><p>{failure.message}</p></div>
            ) : count === 0 ? (
              <div className="hr-empty">
                <h3>No matching workers open to work</h3>
                <p>Try fewer filters, or post a job and let people apply.</p>
                {nFilters > 0 || text ? <button type="button" className="ph-secondary" onClick={() => { setFilters(NO_FILTERS); setText(""); }}>Clear filters</button> : <Link href="/services/hire/post" className="ph-secondary">Post a job</Link>}
              </div>
            ) : (
              people.map((w) => <PersonRow key={w.id} w={w} plan={plan} />)
            )}
          </div>
        </>
      )}

      {hires.length > 0 && suggestions.length === 0 ? (
        <section aria-labelledby="hr-mine">
          <h2 className="hr-h2" id="hr-mine">My hires</h2>
          <div className="hr-rows">
            {hires.map(({ contract, progress }) => (
              <Link key={contract.id} href={`/services/hire/contracts/${encodeURIComponent(contract.id)}`} className="hr-row">
                <span className="hr-avatar" aria-hidden>{initialOf(contract.otherParty.name)}</span>
                <span className="hr-txt">
                  <span className="hr-name"><span>{contract.otherParty.name} · {contract.title}</span></span>
                  <span className="hr-bar" role="progressbar" aria-valuenow={progress.pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${progress.pct}%` }} /></span>
                  <span className="hr-sub" style={{ marginTop: 2 }}>{[progress.label, progress.ends].filter(Boolean).join(" · ")}</span>
                </span>
                <ChevronRight className="chev" size={20} strokeWidth={2.2} aria-hidden />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <HireWhenSheet open={whenOpen} onClose={() => setWhenOpen(false)} plan={plan} onChange={setPlan} />
      <HireFilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} filters={filters} onChange={setFilters} count={count} />
      <HireMenuSheet open={menuOpen} onClose={() => setMenuOpen(false)} />
    </main>
  );
}

function PersonRow({ w, plan }: { w: TalentWorker; plan: HirePlan }) {
  const rate = rateParts(w);
  const dist = distanceLabel(w.distanceKm);
  const photo = workerPhotoSrc(w);
  return (
    <Link href={workerHref(w.id, plan)} className="hr-prow">
      {photo ? <img className="hr-avatar hr-avatar-photo" src={photo} alt="" width={48} height={48} loading="lazy" /> : <span className="hr-avatar" aria-hidden>{initialOf(w.name)}</span>}
      <span className="hr-txt">
        <span className="hr-name"><span>{w.name}</span>{w.verified ? <BadgeCheck size={18} strokeWidth={2.2} aria-label="ID verified" /> : null}</span>
        <span className="hr-sub">{w.headline}</span>
        <span className="hr-sub">
          {w.rating != null && w.ratingCount > 0 ? <><Star size={12} strokeWidth={2.4} aria-hidden />{w.rating.toFixed(1)} ({w.ratingCount})</> : "New"}
          {dist ? ` · ${dist}` : ""}
        </span>
      </span>
      <span className="hr-pr">
        <span className="hr-rate">{rate.value}<small>{rate.unit}</small></span>
        <span className="hr-view">View</span>
      </span>
    </Link>
  );
}
