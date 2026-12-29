"use client";

import {
  Bike,
  Briefcase,
  ChevronRight,
  Clapperboard,
  Clock,
  GraduationCap,
  Store,
  UserCheck,
  Users,
  UsersRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { adminRequest, requestErrorMessage } from "../../lib/admin-request";
import { KpiCard, SectionCard, StatusPill } from "../ui/AdminKit";

export type Segment = {
  key: string;
  group: string;
  label: string;
  what: string;
  href: string | null;
  notReady: boolean;
  failed: boolean;
  total: number | null;
  active: number | null;
  fresh: number | null;
  pending: number | null;
  now: number | null;
};
type Loaded = {
  environment: string;
  groups: { id: string; label: string }[];
  segments: Segment[];
};

const ICON: Record<string, LucideIcon> = {
  customers: UsersRound,
  learn: GraduationCap,
  creators: Clapperboard,
  merchants: Store,
  riders: Bike,
  hive: Briefcase,
};
const n = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-UG"));
const pct = (a: number | null, t: number | null) =>
  a == null || !t ? null : Math.min(100, Math.round((a / t) * 100));

function Share({ active, total }: { active: number | null; total: number | null }) {
  const p = pct(active, total);
  if (p == null) return <span className="text-ink-500">—</span>;
  return (
    <span className="inline-flex items-center gap-2.5" title={`${p}% active in the last 30 days`}>
      <span
        className="h-1.5 w-16 overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]"
        aria-hidden
      >
        <span className="block h-full rounded-full bg-gold" style={{ width: `${p}%` }} />
      </span>
      <span className="w-8 text-right text-xs font-semibold tabular-nums text-ink-500">{p}%</span>
    </span>
  );
}

export function Segments() {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminRequest<Loaded>("/admin/platform/segments")
      .then(setData)
      .catch((err) => setError(requestErrorMessage(err)));
  }, []);

  if (error) {
    return (
      <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
        {error}
      </p>
    );
  }
  if (!data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="admin-skeleton h-32 rounded-[20px]" />
          ))}
        </div>
      </div>
    );
  }

  const seg = (k: string) => data.segments.find((s) => s.key === k);
  const waiting = data.segments.reduce((sum, s) => sum + (s.pending ?? 0), 0);

  return (
    <div className="space-y-5">
      {/* 4 KPI Cards matching users.png */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          icon={UsersRound}
          label="Customers"
          value={n(seg("customers")?.total)}
          sub={`${n(seg("customers")?.active)} active this month`}
        />
        <KpiCard
          icon={Bike}
          iconTone="green"
          label="Riders online"
          value={n(seg("boda_riders")?.now)}
          sub={`of ${n(seg("boda_riders")?.total)} verified`}
        />
        <Link href="/people/types" className="block transition hover:opacity-95">
          <KpiCard
            icon={UserCheck}
            label="Waiting approval"
            value={n(waiting)}
            sub="across every kind"
            subTone="gold"
          />
        </Link>
        <KpiCard
          icon={GraduationCap}
          label="Students"
          value={n(seg("students")?.total)}
          sub={`${n(seg("students")?.active)} learning this month`}
        />
      </section>

      {/* 2-Column Segment Tables matching users.png */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        {data.groups.map((g) => {
          const rows = data.segments.filter((s) => s.group === g.id);
          const Icon = ICON[g.id] ?? Users;
          const pending = rows.reduce((sum, s) => sum + (s.pending ?? 0), 0);
          return (
            <SectionCard
              key={g.id}
              icon={Icon}
              title={g.label}
              noPadding
              right={
                pending > 0 ? (
                  <StatusPill tone="amber">
                    <Clock className="h-3 w-3" aria-hidden />
                    {pending} waiting
                  </StatusPill>
                ) : undefined
              }
            >
              <div className="overflow-x-auto">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Segment</th>
                      <th className="text-right">Total</th>
                      <th>Active 30d</th>
                      <th className="text-right">New</th>
                      <th className="text-right">Waiting</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((s) => (
                      <tr key={s.key}>
                        <td>
                          {s.href ? (
                            <Link
                              href={s.href}
                              className="inline-flex items-center gap-1 font-semibold text-ink hover:text-[#9a7a16]"
                            >
                              {s.label}
                              <ChevronRight className="h-3.5 w-3.5 opacity-40" aria-hidden />
                            </Link>
                          ) : (
                            <span className="font-semibold text-ink">{s.label}</span>
                          )}
                        </td>
                        <td className="text-right font-bold text-ink tabular-nums">
                          {n(s.total)}
                        </td>
                        <td>
                          <Share active={s.active} total={s.total} />
                        </td>
                        <td className="text-right font-semibold text-ink tabular-nums">
                          {s.fresh != null ? `+${n(s.fresh)}` : "—"}
                        </td>
                        <td className="text-right tabular-nums">
                          {s.pending != null && s.pending > 0 ? (
                            <StatusPill tone="amber">{s.pending}</StatusPill>
                          ) : (
                            <span className="text-xs text-ink-500">0</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          );
        })}
      </div>
    </div>
  );
}
