"use client";

import type { WorkAdminJob, WorkJobStatus, WorkServiceType } from "@peebee/shared";
import { Briefcase, Shirt, Sparkles, UserCheck, Wrench } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  KpiCard,
  SectionCard,
  StatusPill,
  type PillTone,
} from "../../components/ui/AdminKit";
import { Select } from "../../components/ui/Select";
import { ErrorNote, inputCls, label, ugx } from "../../components/work/ui";
import { api, errorMessage } from "../../lib/api";

const STATUSES: WorkJobStatus[] = [
  "open",
  "assigned",
  "quoted",
  "booked",
  "in_progress",
  "completed",
  "settled",
  "disputed",
  "cancelled",
  "expired",
  "refunded",
];
const TYPES: WorkServiceType[] = ["clean", "fix", "laundry"];

function workStatusTone(status: string): PillTone {
  switch (status) {
    case "completed":
    case "settled":
      return "green";
    case "in_progress":
    case "assigned":
      return "blue";
    case "disputed":
    case "cancelled":
    case "refunded":
      return "red";
    default:
      return "amber";
  }
}

export default function WorkJobsPage() {
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [jobs, setJobs] = useState<WorkAdminJob[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setJobs(null);
    setError(null);
    api
      .workAdminJobs(status || undefined)
      .then((r) => setJobs(r.jobs))
      .catch((err) => setError(errorMessage(err)));
  }, [status]);

  const shown = useMemo(
    () => (jobs ?? []).filter((j) => !type || j.service.type === type),
    [jobs, type]
  );

  const counts = useMemo(() => {
    const all = jobs ?? [];
    return {
      clean: all.filter((j) => j.service.type === "clean").length,
      laundry: all.filter((j) => j.service.type === "laundry").length,
      fix: all.filter((j) => j.service.type === "fix").length,
      providers: new Set(all.map((j) => j.provider?.display_name).filter(Boolean)).size,
    };
  }, [jobs]);

  return (
    <div className="space-y-5">
      {/* 4 KPI Cards matching work.png */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard icon={Sparkles} label="Clean jobs" value={counts.clean} />
        <KpiCard icon={Shirt} label="Laundry jobs" value={counts.laundry} />
        <KpiCard icon={Wrench} label="Fix jobs" value={counts.fix} />
        <KpiCard icon={UserCheck} label="Active providers" value={counts.providers} />
      </div>

      {/* Filters */}
      <div className="admin-toolbar">
        <div className="w-48">
          <Select
            aria-label="Status"
            value={status}
            onValueChange={(next) => setStatus(next)}
            className={inputCls}
          >
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-48">
          <Select
            aria-label="Service type"
            value={type}
            onValueChange={(next) => setType(next)}
            className={inputCls}
          >
            <option value="">All service types</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {label(t)}
              </option>
            ))}
          </Select>
        </div>
        <span className="ml-auto text-xs font-medium text-ink-500 tabular-nums">
          {shown.length} jobs
        </span>
      </div>

      <ErrorNote message={error} />

      {/* Latest jobs Table matching work.png */}
      <SectionCard icon={Briefcase} title="Latest jobs" noPadding>
        {jobs === null && !error ? (
          <div className="space-y-2 p-5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="admin-skeleton h-11 rounded-xl" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <p className="py-12 text-center text-sm text-ink-500">No jobs match.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Service</th>
                  <th>Area</th>
                  <th>Provider</th>
                  <th>Status</th>
                  <th className="text-right">Held</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((j) => (
                  <tr key={j.id}>
                    <td className="font-mono text-xs font-bold text-ink">
                      <Link
                        href={`/work/jobs/${encodeURIComponent(j.id)}`}
                        className="hover:text-[#9a7a16]"
                      >
                        {j.id.slice(0, 8).toUpperCase()}
                      </Link>
                    </td>
                    <td className="font-semibold text-ink">
                      <Link href={`/work/jobs/${encodeURIComponent(j.id)}`}>
                        {j.service.name}
                      </Link>
                    </td>
                    <td className="text-ink-500">{j.area || j.address || "—"}</td>
                    <td className="text-ink-500">
                      {j.provider ? j.provider.display_name : "Unassigned"}
                    </td>
                    <td>
                      <StatusPill tone={workStatusTone(j.status)}>{label(j.status)}</StatusPill>
                    </td>
                    <td className="text-right font-bold text-ink tabular-nums">
                      {ugx(j.heldUgx)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
