"use client";

import { formatVehicleSpec, type WorkCustomerAction, type WorkJob, type WorkServiceType } from "@peebee/shared";
import { AlertCircle, ChevronRight, Droplets, Flame, Hammer, Rocket, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useLivePolling } from "../../lib/use-live-polling";
import { cardClass, Notice, secondaryBtn, Spinner, StatusBadge, WorkPage } from "./WorkUI";
import { formatUgx, formatWorkDate, isActiveStatus, WORK_TYPES, workFailure, type WorkFailure } from "./work-utils";

type Row = WorkJob & { actions: WorkCustomerAction[] };

const TYPE_ICON = { clean: Sparkles, fix: Hammer, laundry: Droplets } as const;

const LAUNDRY_STAGE_LABEL: Record<string, string> = {
  booked: "Pickup",
  received: "At the laundry",
  washing: "Washing",
  ready: "Ready",
  delivery_requested: "Finding a return rider",
  out_for_delivery: "On the way back",
  delivered: "Delivered",
};

const ACTION_HINT: Partial<Record<WorkCustomerAction, string>> = {
  choose_provider: "Offers to review",
  accept_quote: "Quote to review",
  confirm: "Please confirm",
  rate: "Rate this job",
};

export function MyWorkJobs() {
  const [filter, setFilter] = useState<WorkServiceType | "all">("all");
  const [jobs, setJobs] = useState<Row[] | null>(null);
  const [failure, setFailure] = useState<WorkFailure | null>(null);
  const jobsRef = useRef<Row[] | null>(null);

  const load = useCallback(() => {
    api
      .workMyJobs()
      .then((r) => {
        // Newest first, whatever order the server used.
        const sorted = [...r.jobs].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
        jobsRef.current = sorted;
        setJobs(sorted);
        setFailure(null);
      })
      .catch((err) => setFailure(workFailure(err)));
  }, []);

  // Keep the list fresh only while something on it is still moving.
  useLivePolling(
    () => {
      if (jobsRef.current && !jobsRef.current.some((j) => isActiveStatus(j.status))) return;
      load();
    },
    15_000,
    [load],
  );

  const visibleJobs = jobs?.filter((job) => filter === "all" || job.service.type === filter);

  return (
    <WorkPage eyebrow="Peebee Work" title="My jobs" backHref="/services" backLabel="Back to Services">
      {failure ? (
        <div className="space-y-3">
          <Notice failure={failure} />
          <button type="button" onClick={load} className={secondaryBtn}>
            Try again
          </button>
        </div>
      ) : null}

      {!jobs && !failure ? <Spinner label="Loading your jobs" /> : null}

      {jobs && jobs.length === 0 ? (
        <section className={`${cardClass} space-y-3 p-6 text-center`}>
          <h2 className="text-lg font-bold">No jobs yet</h2>
          <p className="text-sm text-ink-500">Book a clean, a repair or laundry and it will show up here.</p>
          <div className="grid gap-2">
            {Object.values(WORK_TYPES).map((t) => (
              <Link key={t.href} href={t.href} className={secondaryBtn}>
                {t.title}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {jobs && jobs.length > 0 ? (
        <div className="filter-bar" role="group" aria-label="Filter jobs">
          {(["all", "clean", "fix", "laundry"] as const).map((type) => (
            <button key={type} type="button" aria-pressed={filter === type} onClick={() => setFilter(type)}>
              {type === "all" ? "All" : WORK_TYPES[type].title}
            </button>
          ))}
        </div>
      ) : null}
      {!!jobs?.length && visibleJobs?.length === 0 ? <p className="ph-empty" role="status">No {filter} jobs yet.</p> : null}
      {visibleJobs && visibleJobs.length > 0 ? (
        <ul className="ph-list-rows" aria-label="Your jobs">
          {visibleJobs.map((job) => {
            const Icon = TYPE_ICON[job.service.type] ?? Sparkles;
            const pendingRev = (job as Row & { revisions?: { status: string }[] }).revisions?.some((r) => r.status === "pending");
            const quotes = job.offerCount ?? 0;
            const hint = pendingRev
              ? "Extra work (v2) to review"
              : job.status === "open" && quotes > 0
                ? `${quotes} quote${quotes === 1 ? "" : "s"} to compare`
                : job.actions.map((a) => ACTION_HINT[a]).find(Boolean);
            const laundryStage = job.laundry?.stage ? LAUNDRY_STAGE_LABEL[job.laundry.stage] ?? job.laundry.stage : null;
            const canBookAgain = job.laundry && (job.laundry.stage === "delivered" || job.status === "settled" || job.status === "completed" || job.status === "cancelled");
            const title = job.fix?.subserviceName
              ? `${job.service.name} · ${job.fix.subserviceName}`
              : job.service.name;
            const veh = job.fix?.vehicle ? formatVehicleSpec(job.fix.vehicle) : "";
            const priceLabel = job.pricingMode === "quote" && job.priceUgx <= 0
              ? job.calloutFeeUgx > 0 ? `Call-out ${formatUgx(job.calloutFeeUgx)}` : "Awaiting quotes"
              : formatUgx(job.priceUgx);
            return (
              <li key={job.id} className="space-y-2">
                <Link href={`/services/work/${encodeURIComponent(job.id)}`} className="active:opacity-80">
                  <span className="ph-icon-chip">
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block">
                      <strong>{title}</strong>
                      <StatusBadge status={job.status} />
                    </span>
                    {veh ? <span className="block truncate text-xs font-semibold text-ink">{veh}</span> : null}
                    <small>
                      {laundryStage ? `${laundryStage} · ` : ""}{job.scheduledFor ? `For ${formatWorkDate(job.scheduledFor)}` : `Booked ${formatWorkDate(job.createdAt)}`} · {job.area || job.address}
                    </small>
                    <span className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                      <span className="flex items-center gap-1.5">
                        <span className="font-bold text-gold">{priceLabel}</span>
                        {job.boosted ? (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold">
                            <Rocket className="h-2.5 w-2.5" aria-hidden />Boosted
                          </span>
                        ) : null}
                        {(job.urgentBonusUgx ?? 0) > 0 ? (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold">
                            <Flame className="h-2.5 w-2.5" aria-hidden />+{formatUgx(job.urgentBonusUgx!)}
                          </span>
                        ) : null}
                      </span>
                      {hint ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-gold">
                          {pendingRev ? <AlertCircle className="h-3.5 w-3.5" aria-hidden /> : null}
                          {hint}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-ink-500" aria-hidden />
                </Link>
                {canBookAgain ? (
                  <Link href="/services/laundry/book" className="flex min-h-12 items-center justify-center rounded-2xl border border-[var(--border-faint)] text-sm font-bold text-ink">
                    Book again
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      <Link href="/services" className="flex min-h-11 items-center justify-center text-sm font-semibold text-gold underline">
        Book another service
      </Link>
    </WorkPage>
  );
}
