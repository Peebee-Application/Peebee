"use client";

import type { TalentAdminOverview } from "@peebee/shared";
import { Briefcase, Flag, Scale, UserCheck, Wallet } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorNote, label, ugx } from "../../components/talent/ui";
import {
  KpiCard,
  SectionCard,
  StatusPill,
} from "../../components/ui/AdminKit";
import { api, errorMessage } from "../../lib/api";

export default function TalentOverviewPage() {
  const [data, setData] = useState<TalentAdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .talentAdminOverview()
      .then(setData)
      .catch((err) => setError(errorMessage(err)));
  }, []);

  if (error) return <ErrorNote message={error} />;
  if (!data) {
    return (
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="admin-skeleton h-32 rounded-[20px]" />
        ))}
      </div>
    );
  }
  const c = data.counts;

  return (
    <div className="space-y-5">
      {!data.settings.enabled && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gold/40 bg-[#fdf3df] px-4 py-3 text-xs font-semibold text-[#9a6b16] dark:bg-amber-500/15 dark:text-amber-300">
          <span>Jobs is off for customers.</span>
          <Link className="font-bold underline" href="/talent/settings">
            Open Settings
          </Link>
        </div>
      )}

      {/* 4 KPI Cards matching hire.png */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Link href="/talent/jobs?status=pending_review" className="block transition hover:opacity-95">
          <KpiCard
            icon={Briefcase}
            label="Jobs to review"
            value={c.jobsReview}
            sub={c.jobsReview > 0 ? "Needs review" : "All clear"}
            subTone={c.jobsReview > 0 ? "gold" : "muted"}
          />
        </Link>
        <Link href="/talent/workers?status=pending" className="block transition hover:opacity-95">
          <KpiCard icon={UserCheck} label="Profiles to approve" value={c.workersPending} />
        </Link>
        <Link href="/talent/safety" className="block transition hover:opacity-95">
          <KpiCard icon={Flag} iconTone="red" label="Open reports" value={c.openReports} />
        </Link>
        <Link href="/talent/disputes" className="block transition hover:opacity-95">
          <KpiCard icon={Scale} label="Disputes" value={c.disputes} />
        </Link>
      </div>

      {/* 2-Column Split matching hire.png */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <SectionCard
          icon={UserCheck}
          title="Queues & activity"
          count={c.jobsReview + c.workersPending}
          className="lg:col-span-8"
          noPadding
        >
          <table className="admin-table">
            <thead>
              <tr>
                <th>Queue</th>
                <th className="text-right">Count</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="font-semibold text-ink">Open jobs</td>
                <td className="text-right font-bold text-ink tabular-nums">{c.jobsOpen}</td>
                <td className="text-right">
                  <Link href="/talent/jobs" className="admin-btn-secondary h-8 px-3 text-xs">
                    View
                  </Link>
                </td>
              </tr>
              <tr>
                <td className="font-semibold text-ink">Live workers</td>
                <td className="text-right font-bold text-ink tabular-nums">{c.workers}</td>
                <td className="text-right">
                  <Link href="/talent/workers" className="admin-btn-secondary h-8 px-3 text-xs">
                    View
                  </Link>
                </td>
              </tr>
              <tr>
                <td className="font-semibold text-ink">Profiles to approve</td>
                <td className="text-right font-bold text-ink tabular-nums">
                  {c.workersPending > 0 ? (
                    <StatusPill tone="amber">{c.workersPending}</StatusPill>
                  ) : (
                    0
                  )}
                </td>
                <td className="text-right">
                  <Link
                    href="/talent/workers?status=pending"
                    className="admin-btn-gold h-8 px-3.5 text-xs font-extrabold"
                  >
                    Review
                  </Link>
                </td>
              </tr>
            </tbody>
          </table>
        </SectionCard>

        <SectionCard icon={Wallet} title="Money" className="lg:col-span-4">
          <dl className="divide-y divide-[var(--border-faint)] text-xs">
            <div className="flex items-center justify-between py-2.5 first:pt-0">
              <dt className="text-ink-500">Running contracts</dt>
              <dd className="font-bold text-ink tabular-nums">{c.contracts}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-ink-500">Held in escrow</dt>
              <dd className="font-bold text-ink tabular-nums">
                {ugx(data.money.heldInEscrowUgx)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-ink-500">Owed to Peebee</dt>
              <dd className="font-bold text-ink tabular-nums">
                {ugx(data.money.owedToPeebeeUgx)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5 last:pb-0">
              <dt className="text-ink-500">Revenue · 30d</dt>
              <dd className="font-extrabold text-ink tabular-nums">
                {ugx(data.revenue30dTotalUgx)}
              </dd>
            </div>
          </dl>
          {data.revenue30d.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-[var(--border-faint)] pt-3 text-xs">
              {data.revenue30d.map((r) => (
                <li key={r.kind} className="flex justify-between text-ink-500">
                  <span>
                    {label(r.kind)} ×{r.count}
                  </span>
                  <span className="font-bold text-ink tabular-nums">{ugx(r.totalUgx)}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
