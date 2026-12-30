"use client";

import type { WorkJob } from "@peebee/shared";
import { providerHosted } from "@peebee/shared/provider-path";
import { Briefcase, Clock, MapPin } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { FilterSearchBar } from "../../components/FilterSearchBar";
import { StatusBadge } from "../../components/StatusBadge";
import { api, errorMessage } from "../../lib/api";
import { providerEarningsLabel, timeAgo, ugx, whenLabel } from "../../lib/format";

const GROUPS: Record<string, WorkJob["status"][]> = {
  active: ["assigned", "quoted", "booked", "in_progress", "disputed"],
  done: ["completed", "settled", "refunded"],
  closed: ["cancelled", "expired"],
};

export default function JobsPage() {
  const [jobs, setJobs] = useState<WorkJob[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    api.workProviderJobs().then((r) => setJobs(r.jobs)).catch((e) => setError(errorMessage(e)));
  }, []);

  const shownJobs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (jobs ?? []).filter((j) => (filter === "all" || GROUPS[filter]?.includes(j.status))
      && (!q || `${j.service.name} ${j.area ?? ""} ${j.address} ${j.customer?.name ?? ""}`.toLowerCase().includes(q)));
  }, [jobs, filter, query]);
  const count = (key: string) => (jobs ?? []).filter((j) => GROUPS[key].includes(j.status)).length;
  const selected = shownJobs.find((j) => j.id === selectedId) ?? shownJobs[0] ?? null;
  const visible = showAll ? shownJobs : shownJobs.slice(0, 8);

  return (
    <div className={providerHosted ? "pz-page pz-master" : "space-y-4"}>
      {providerHosted ? (
        <header className="pz-head"><div><p className="pv-date-eyebrow">Your work</p><h1 className="pz-title">Jobs</h1></div></header>
      ) : (
        <h1 className="flex items-center gap-2 text-2xl font-black text-ink"><Briefcase className="h-7 w-7 text-gold" aria-hidden /> Jobs</h1>
      )}
      {jobs && (
        <div className={`pv-kpis pv-kpis--4${providerHosted ? " pz-full" : ""}`} aria-label="Jobs summary">
          <div className="pv-kpi pv-kpi--hero">
            <span className="pv-well"><Briefcase size={20} aria-hidden /></span>
            <span className="pv-kpi-label">Total jobs</span>
            <strong className="pv-kpi-value">{jobs.length}</strong>
            <span className="pv-kpi-sub">All requests</span>
          </div>
          <div className="pv-kpi">
            <span className="pv-well pv-well--gold"><Clock size={20} aria-hidden /></span>
            <span className="pv-kpi-label">Active</span>
            <strong className="pv-kpi-value">{count("active")}</strong>
            <span className="pv-kpi-sub pv-kpi-sub--gold">In progress</span>
          </div>
          <div className="pv-kpi">
            <span className="pv-well pv-well--green"><MapPin size={20} aria-hidden /></span>
            <span className="pv-kpi-label">Completed</span>
            <strong className="pv-kpi-value">{count("done")}</strong>
            <span className="pv-kpi-sub pv-kpi-sub--up">Finished jobs</span>
          </div>
          <div className="pv-kpi">
            <span className="pv-well pv-well--muted"><Briefcase size={20} aria-hidden /></span>
            <span className="pv-kpi-label">Closed</span>
            <strong className="pv-kpi-value">{count("closed")}</strong>
            <span className="pv-kpi-sub">Cancelled / expired</span>
          </div>
        </div>
      )}
      <div className={providerHosted ? "pz-col" : "space-y-4"}>
        <FilterSearchBar
          ariaLabel="Filter jobs"
          searchAriaLabel="Search jobs"
          placeholder="Service, area or customer…"
          query={query}
          onQueryChange={setQuery}
          activeId={filter}
          onSelect={(id) => { setFilter(id); setShowAll(false); }}
          tabs={[
            { id: "all", label: `All${jobs ? ` · ${jobs.length}` : ""}` },
            { id: "active", label: `Active · ${count("active")}` },
            { id: "done", label: `Done · ${count("done")}` },
            { id: "closed", label: `Closed · ${count("closed")}` },
          ]}
        />
        {error && <div className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-600" role="alert">{error}</div>}
        {jobs === null && !error && (
          <div role="status" className="grid gap-3"><span className="sr-only">Loading jobs…</span>{[0, 1, 2].map((n) => <div key={n} aria-hidden className="h-24 animate-pulse rounded-3xl bg-[rgb(var(--surface-muted))]" />)}</div>
        )}
        {jobs && shownJobs.length === 0 && <p className="pv-card pv-empty-state">{jobs.length ? "No jobs match." : "No jobs yet"}</p>}
        {visible.map((j) => (
          <Link key={j.id} href={`/jobs/${j.id}`}
            onClick={(event) => {
              // Wide screens show the job beside the list first; a second click opens it.
              if (providerHosted && window.matchMedia("(min-width: 768px)").matches && selected?.id !== j.id) { event.preventDefault(); setSelectedId(j.id); }
            }}
            className={`home-card wk-job-card flex items-start justify-between gap-3 !p-4 transition active:scale-[0.99]${providerHosted && selected?.id === j.id ? " pv-card--selected" : ""}`}>
            <div className="min-w-0 space-y-1">
              <p className="truncate text-xl font-black text-ink">{j.service.name}</p>
              <p className="truncate text-base font-medium text-ink-500">{j.area || j.address}</p>
              <p className="text-sm font-medium text-ink-500">{timeAgo(j.createdAt)}{j.priceUgx ? ` · ${ugx(j.priceUgx)}` : ""}</p>
            </div>
            <StatusBadge status={j.status} />
          </Link>
        ))}
        {shownJobs.length > 8 && !showAll && (
          <button type="button" onClick={() => setShowAll(true)} className="flex min-h-14 w-full items-center justify-center text-lg font-bold text-gold">Show all {shownJobs.length}</button>
        )}
      </div>
      {providerHosted && (
        <aside className="pz-detail" aria-label="Selected job">
          {selected ? (
            <section className="pv-card pv-card--pad pv-card--stack">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="pz-kicker">#{selected.id.slice(-6).toUpperCase()}</p><h2 className="text-xl font-bold">{selected.service.name}</h2></div>
                <StatusBadge status={selected.status} />
              </div>
              <p className="wk-meta"><MapPin className="h-5 w-5" aria-hidden />{selected.area || selected.address}</p>
              <p className="wk-meta"><Clock className="h-5 w-5" aria-hidden />{whenLabel(selected.scheduledFor)}</p>
              {selected.details && <p className="wk-dl">{selected.details}</p>}
              <div className="wk-total"><span>Provider earnings</span><b>{providerEarningsLabel(selected)}</b></div>
              {selected.customer && <p className="wk-dl"><b>Customer:</b> {selected.customer.name}</p>}
              {selected.workerName && <p className="wk-dl"><b>Assigned to:</b> {selected.workerName}</p>}
              <Link href={`/jobs/${selected.id}`} className="pv-button pv-button--primary pv-button--block">Open job</Link>
            </section>
          ) : <p className="pv-card pv-empty-state">Select a job to see it here.</p>}
        </aside>
      )}
    </div>
  );
}
