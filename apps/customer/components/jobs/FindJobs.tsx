"use client";

import type { TalentJob, TalentJobType } from "@peebee/shared";
import { ChevronRight, List, LocateFixed, Map as MapIcon, MapPin, Rocket, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FilterSearchBar, FilterSearchDock } from "../FilterSearchBar";
import { RideLiveMap } from "../ride/RideLiveMap";
import { api } from "../../lib/api";
import { Badge, Chip, cardClass, EmptyState, FailureNote, JobsPage, Spinner, Unavailable } from "./JobsUI";
import { budgetLabel, EMPLOYMENT, formatWorkDate, JOB_TYPE, jobsFailure, type JobsFailure } from "./jobs-utils";
import { useJobsConfig } from "./useJobsConfig";
import { Select } from "@peebee/shared/select";

export function JobCard({ job, showStatus }: { job: TalentJob; showStatus?: boolean }) {
  const mine = typeof job.myApplication === "string" ? job.myApplication : job.myApplication?.status;
  return (
    <Link href={`/services/hire/${encodeURIComponent(job.id)}`} className={`${cardClass} block space-y-2 transition-transform active:scale-[0.99]`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gold">{JOB_TYPE[job.type].short}{job.employmentType ? ` · ${EMPLOYMENT[job.employmentType]}` : ""}</span>
          <h3 className="truncate text-sm font-bold">{job.title}</h3>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {job.boosted ? <span className="inline-flex items-center gap-1 text-[10px] font-bold text-gold"><Rocket className="h-3 w-3" aria-hidden />Featured</span> : null}
          {showStatus ? <Badge status={job.status} /> : mine ? <Badge status={mine} /> : job.invited ? <span className="rounded-full bg-gold/15 px-2.5 py-1 text-[11px] font-bold text-gold">Invited</span> : null}
        </div>
      </div>
      <p className="line-clamp-2 text-xs text-ink-500">{job.description}</p>
      {job.perks && job.perks.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {job.perks.slice(0, 3).map((p) => (
            <span key={p} className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[10px] font-semibold text-ink">
              {p}
            </span>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <strong className="text-gold">{budgetLabel(job)}</strong>
        {job.paymentMode === "escrow" ? (
          <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-gold">
            <ShieldCheck className="h-3 w-3" aria-hidden /> Escrow
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1 text-ink-500"><MapPin className="h-3 w-3" aria-hidden />{job.remote ? "Remote" : job.area ?? "—"}{job.distanceKm != null ? ` · ${job.distanceKm} km` : ""}</span>
        <span className="text-ink-500">{formatWorkDate(job.createdAt)}</span>
      </div>
      <div className="flex items-center justify-between text-[11px] text-ink-500">
        <span>{job.employer.name}{job.employer.verified ? " ✓" : ""}{job.employer.rating ? ` · ★ ${job.employer.rating}` : ""}</span>
        <span className="inline-flex items-center gap-1">{job.applicationCount} applied<ChevronRight className="h-4 w-4" aria-hidden /></span>
      </div>
    </Link>
  );
}

export function FindJobs() {
  const { config, failure: configFailure } = useJobsConfig({ needMe: false });
  const [type, setType] = useState<"" | TalentJobType>("");
  const [segment, setSegment] = useState<"" | "informal" | "professional">("");
  const [category, setCategory] = useState("");
  const [q, setQ] = useState("");
  const [remote, setRemote] = useState(false);
  const [sort, setSort] = useState<"newest" | "budget" | "nearest">("newest");
  const [viewMode, setViewMode] = useState<"list" | "map">("list");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [jobs, setJobs] = useState<TalentJob[] | null>(null);
  const [total, setTotal] = useState(0);
  const [failure, setFailure] = useState<JobsFailure | null>(null);

  const load = useCallback(async () => {
    setJobs(null);
    try {
      const r = await api.talentFeed({ type: type || undefined, segment: segment || undefined, category: category || undefined, q: q || undefined, remote: remote || undefined, sort, lat: coords?.lat, lng: coords?.lng });
      setJobs(r.jobs);
      setTotal(r.total);
      setFailure(null);
    } catch (err) {
      setFailure(jobsFailure(err));
      setJobs([]);
    }
  }, [type, segment, category, q, remote, sort, coords]);

  useEffect(() => {
    if (config) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, type, segment, category, remote, sort, coords]);

  function locate() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setCoords({ lat: p.coords.latitude, lng: p.coords.longitude });
        setSort("nearest");
      },
      () => {},
      { timeout: 8000 },
    );
  }

  const mapPins = useMemo(
    () =>
      (jobs ?? [])
        .filter((j) => j.lat != null && j.lng != null)
        .map((j) => ({ type: "fix" as const, lat: j.lat!, lng: j.lng! })),
    [jobs],
  );

  if (configFailure) {
    return (
      <JobsPage eyebrow="Peebee Hire" title="Find work" backHref="/services/hire" backLabel="Back to Hire">
        <Unavailable failure={configFailure} />
      </JobsPage>
    );
  }
  const cats = (config?.categories ?? []).filter((c) => !segment || c.segment === segment || c.segment === "both");

  return (
    <JobsPage eyebrow="Peebee Hire" title="Find work" backHref="/services/hire" backLabel="Back to Hire">
      <form onSubmit={(e) => { e.preventDefault(); void load(); }} className="space-y-3">
        <FilterSearchDock>
          <FilterSearchBar
            tabs={[
            { id: "", label: "All" },
            ...(config?.jobTypes ?? []).map((t) => ({ id: t, label: JOB_TYPE[t].label })),
            ]}
            activeId={type}
            onSelect={(id) => setType(id === "" ? "" : type === id ? "" : (id as TalentJobType))}
            query={q}
            onQueryChange={setQ}
            placeholder="Search jobs, e.g. cleaner, driver"
            ariaLabel="Job types"
            searchAriaLabel="Search jobs"
          />
        </FilterSearchDock>
        <div className="filter-bar flex gap-2 overflow-x-auto pb-1">
          <Chip on={segment === ""} onClick={() => setSegment("")}>All work</Chip>
          <Chip on={segment === "informal"} onClick={() => setSegment("informal")}>Trades & everyday</Chip>
          <Chip on={segment === "professional"} onClick={() => setSegment("professional")}>Professional</Chip>
        </div>
        <div className="filter-bar flex gap-2 overflow-x-auto pb-1">
          <Chip on={category === ""} onClick={() => setCategory("")}>Any kind</Chip>
          {cats.map((c) => <Chip key={c.id} on={category === c.id} onClick={() => setCategory(category === c.id ? "" : c.id)}>{c.name}</Chip>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chip on={Boolean(coords)} onClick={coords ? () => setCoords(null) : locate}><span className="inline-flex items-center gap-1"><LocateFixed className="h-3.5 w-3.5" aria-hidden />{coords ? "Near me" : "Use my location"}</span></Chip>
          <Chip on={remote} onClick={() => setRemote(!remote)}>Remote only</Chip>
          <Select value={sort} onValueChange={(v) => setSort(v as typeof sort)} aria-label="Sort" className="ml-auto rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-semibold">
            <option value="newest">Newest</option>
            <option value="budget">Highest pay</option>
            <option value="nearest" disabled={!coords}>Nearest</option>
          </Select>
        </div>
      </form>

      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-ink-500">{jobs ? `${total} ${total === 1 ? "job" : "jobs"}` : ""}</p>
        <div className="filter-bar inline-flex gap-1" role="group" aria-label="View mode">
          <button
            type="button"
            aria-pressed={viewMode === "list"}
            onClick={() => setViewMode("list")}
            className="inline-flex min-h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold"
          >
            <List className="h-3.5 w-3.5" aria-hidden /> List
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "map"}
            onClick={() => setViewMode("map")}
            className="inline-flex min-h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold"
          >
            <MapIcon className="h-3.5 w-3.5" aria-hidden /> Map
          </button>
        </div>
      </div>

      {viewMode === "map" ? (
        <div className="relative h-64 overflow-hidden rounded-3xl border border-[var(--border-faint)]">
          <RideLiveMap pins={mapPins} onPosition={(lat, lng) => { if (!coords) setCoords({ lat, lng }); }} />
        </div>
      ) : null}

      <FailureNote failure={failure} />
      {!jobs ? <Spinner label="Looking for work" /> : null}
      {jobs && jobs.length === 0 && !failure ? <EmptyState title="No jobs match" text="Try different filters, or check back soon. New jobs are posted all the time." action={<Link href="/services/hire/profile" className="flex min-h-[48px] items-center justify-center rounded-2xl bg-gold font-bold text-ink-gold">Set up my worker profile</Link>} /> : null}
      <ul className="space-y-3">{jobs?.map((j) => <li key={j.id}><JobCard job={j} /></li>)}</ul>
    </JobsPage>
  );
}
