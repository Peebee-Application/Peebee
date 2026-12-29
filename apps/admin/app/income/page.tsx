"use client";

import { Banknote, BarChart3, List, Percent, Receipt } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/SettingsPageShell";
import {
  HeroKpiCard,
  KpiCard,
  SectionCard,
  SegmentedControl,
} from "../../components/ui/AdminKit";
import { requestErrorMessage } from "../../lib/admin-request";
import { loadIncome, type IncomeRange, type IncomeRow } from "../../lib/income";
import { formatUgx } from "../../lib/order-display";

type Range = IncomeRange;

const RANGES: { id: Range; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "week", label: "7 days" },
  { id: "month", label: "30 days" },
  { id: "all", label: "All time" },
];

export default function IncomePage() {
  const [range, setRange] = useState<Range>("month");
  const [data, setData] = useState<Awaited<ReturnType<typeof loadIncome>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadIncome(range)
      .then((d) => {
        if (alive) {
          setData(d);
          setError(null);
        }
      })
      .catch((err) => {
        if (alive) setError(requestErrorMessage(err));
      });
    return () => {
      alive = false;
    };
  }, [range]);

  const breakdown = useMemo(() => {
    if (!data) return null;
    const commission = data.rows
      .filter((r) => r.kind === "commission")
      .reduce((s, r) => s + (r.value ?? 0), 0);
    const fees = data.rows
      .filter((r) => r.kind !== "commission")
      .reduce((s, r) => s + (r.value ?? 0), 0);
    const byGroup = data.income.groups
      .map((g) => {
        const list = data.rows.filter((r: IncomeRow) => r.group === g.id);
        const sum = list.reduce((s, r) => s + (r.value ?? 0), 0);
        return { id: g.id, label: g.label, sum };
      })
      .sort((a, b) => b.sum - a.sum);
    const maxGroup = Math.max(1, ...byGroup.map((g) => g.sum));
    return { commission, fees, byGroup, maxGroup };
  }, [data]);

  const rangeLabel = RANGES.find((r) => r.id === range)?.label.toLowerCase() ?? "30 days";

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <PageHeader
        eyebrow="Finance & Pricing"
        title="How Peebee earns"
        actions={
          <SegmentedControl
            label="Period"
            value={range}
            onChange={setRange}
            options={RANGES}
          />
        }
      />

      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}

      {!data || !breakdown ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="admin-skeleton h-36 rounded-[20px] lg:col-span-6" />
          <div className="admin-skeleton h-36 rounded-[20px] lg:col-span-3" />
          <div className="admin-skeleton h-36 rounded-[20px] lg:col-span-3" />
        </div>
      ) : (
        <>
          {/* Top KPI Row: Dark Hero (6 cols) + Commission (3 cols) + Fees (3 cols) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <HeroKpiCard
                icon={Banknote}
                label={`Platform income · ${rangeLabel}`}
                value={formatUgx(data.total)}
                badge={`${data.counted} of ${data.rows.length} streams`}
              />
            </div>
            <div className="lg:col-span-3">
              <KpiCard
                icon={Percent}
                label="Commission"
                value={formatUgx(breakdown.commission)}
              />
            </div>
            <div className="lg:col-span-3">
              <KpiCard icon={Receipt} label="Fees & other" value={formatUgx(breakdown.fees)} />
            </div>
          </div>

          {/* 2-Column Split: By module bars + Streams table */}
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            <SectionCard icon={BarChart3} title="By module" className="lg:col-span-6">
              <ul className="space-y-4">
                {breakdown.byGroup.map((g) => {
                  const pct = Math.max(g.sum > 0 ? 4 : 0, Math.round((g.sum / breakdown.maxGroup) * 100));
                  return (
                    <li key={g.id} className="grid grid-cols-[120px_1fr_110px] items-center gap-3 text-xs">
                      <span className="truncate font-semibold text-ink">{g.label}</span>
                      <div className="h-2 overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
                        <div
                          className="h-full rounded-full bg-gold transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-right font-bold text-ink tabular-nums">
                        {formatUgx(g.sum)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </SectionCard>

            <SectionCard
              icon={List}
              title="Streams"
              count={data.rows.length}
              noPadding
              className="lg:col-span-6"
            >
              <div className="overflow-x-auto">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Stream</th>
                      <th>Kind</th>
                      <th className="text-right">Income</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.key}>
                        <td className="font-semibold text-ink">
                          {r.href ? (
                            <Link href={r.href} className="hover:text-[#9a7a16]">
                              {r.label}
                            </Link>
                          ) : (
                            r.label
                          )}
                        </td>
                        <td className="text-xs capitalize text-ink-500">{r.kind}</td>
                        <td className="text-right font-bold text-ink tabular-nums">
                          {r.value != null ? formatUgx(r.value) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          </div>
        </>
      )}
    </div>
  );
}
