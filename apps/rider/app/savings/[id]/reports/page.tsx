"use client";

import type { StageReports } from "@peebee/shared";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../../../lib/api";
import { downloadCsv } from "../../../../lib/csv";
import { formatUgx } from "../../../../lib/order-display";
import { rslaBarPercent, rslaReportMonth } from "../../../../lib/rsla-chart-display";

const LOAN_STATUS_LABEL: Record<keyof StageReports["loansCount"], string> = {
  pending: "Pending",
  approved: "Approved",
  disbursed: "Disbursed",
  repaid: "Repaid",
  rejected: "Rejected",
  defaulted: "Defaulted",
};

const TABS = ["Contributions", "Loans", "Member Activity", "Cycle Insights"] as const;
type Tab = (typeof TABS)[number];

type MonthlyValue = "contributions" | "loans" | "repayments" | "activeContributors";
const reportValue = (value: number, key: MonthlyValue) =>
  Number.isFinite(value) && value >= 0 ? (key === "activeContributors" ? String(value) : formatUgx(value)) : "Unavailable";

function MonthlyValues({ series, columns }: {
  series: StageReports["monthlySeries"];
  columns: { key: MonthlyValue; label: string }[];
}) {
  return (
    <details className="mt-3 text-xs">
      <summary className="cursor-pointer font-semibold text-ink">Show monthly values</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr><th scope="col" className="py-1 pr-3">Month (EAT)</th>{columns.map(c => <th scope="col" key={c.key} className="py-1 text-right">{c.label}</th>)}</tr></thead>
          <tbody>{series.map(row => (
            <tr key={row.month}>
              <th scope="row" className="py-1 pr-3 font-medium">{rslaReportMonth(row.month, true)}</th>
              {columns.map(c => <td key={c.key} className="py-1 text-right">{reportValue(row[c.key], c.key)}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  );
}

const PIE_COLORS = ["#C9A227", "#101010", "#2F855A", "#B45309", "#7C3AED", "#DB2777", "#0891B2", "#DC2626", "#4B5563", "#65A30D"];

function MiniBarChart({ series, valueKey, color, label }: {
  series: StageReports["monthlySeries"];
  valueKey: "contributions" | "loans" | "repayments" | "activeContributors";
  color: string;
  label: string;
}) {
  const max = Math.max(1, ...series.map((s) => s[valueKey]).filter(Number.isFinite));
  return (
    <div className="home-card !py-3">
      <p className="mb-3 text-xs font-bold uppercase tracking-wide text-ink-500">{label}</p>
      <div aria-hidden="true" className="flex h-28 items-end gap-1.5">
        {series.map((s) => (
          <div key={s.month} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1">
            <div className="flex w-full flex-1 items-end">
              <div
                className="w-full rounded-t"
                style={{ height: `${rslaBarPercent(s[valueKey], max)}%`, backgroundColor: color }}
                title={reportValue(s[valueKey], valueKey)}
              />
            </div>
            <span className="text-[9px] text-ink-500">{rslaReportMonth(s.month)}</span>
          </div>
        ))}
      </div>
      <MonthlyValues series={series} columns={[{ key: valueKey, label: valueKey === "activeContributors" ? "Members" : "Amount (UGX)" }]} />
    </div>
  );
}

/** Contributions vs loans, both lines on one chart — a lightweight SVG
 * polyline, no charting library needed for 12 points. */
function TrendLineChart({ series }: { series: StageReports["monthlySeries"] }) {
  const w = 300;
  const h = 100;
  const max = Math.max(1, ...series.map((s) => Math.max(s.contributions, s.loans)));
  const step = w / Math.max(1, series.length - 1);
  const points = (key: "contributions" | "loans") =>
    series.map((s, i) => `${i * step},${h - (s[key] / max) * h}`).join(" ");
  return (
    <div className="home-card !py-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-bold uppercase tracking-wide text-ink-500">Contributions vs loans</p>
        <div className="flex gap-3 text-[10px]">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-gold" />Contributions</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#101010]" />Loans</span>
        </div>
      </div>
      <svg aria-hidden="true" viewBox={`0 0 ${w} ${h}`} className="h-28 w-full">
        <polyline points={points("contributions")} fill="none" stroke="#C9A227" strokeWidth="2" />
        <polyline points={points("loans")} fill="none" stroke="#101010" strokeWidth="2" />
      </svg>
      <MonthlyValues series={series} columns={[{ key: "contributions", label: "Contributions (UGX)" }, { key: "loans", label: "Loans (UGX)" }]} />
    </div>
  );
}

/** Distribution of the visible savings records only, not a share-out estimate.
 * A member may see only their own record; the officer list is capped at ten. */
function VisibleSavingsPie({ topSavers }: { topSavers: StageReports["topSavers"] }) {
  const total = topSavers.reduce((sum, s) => sum + s.saved, 0);
  if (total === 0) return <p className="py-6 text-center text-sm text-ink-500">No visible confirmed savings in this report.</p>;

  const radius = 45;
  const cx = 50;
  const cy = 50;
  const slices = topSavers.map((s, i) => {
    const fraction = s.saved / total;
    const startFraction=topSavers.slice(0,i).reduce((sum,previous)=>sum+previous.saved,0)/total;
    const startAngle = startFraction * 2 * Math.PI;
    const endAngle = (startFraction+fraction) * 2 * Math.PI;
    const x1 = cx + radius * Math.sin(startAngle);
    const y1 = cy - radius * Math.cos(startAngle);
    const x2 = cx + radius * Math.sin(endAngle);
    const y2 = cy - radius * Math.cos(endAngle);
    const largeArc = fraction > 0.5 ? 1 : 0;
    const path = `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} Z`;
    return { path, color: PIE_COLORS[i % PIE_COLORS.length], name: s.name, fraction };
  });

  return (
    <div className="home-card !py-3">
      <p className="mb-3 text-xs font-bold uppercase tracking-wide text-ink-500">Share of displayed confirmed savings</p>
      <div className="flex items-center gap-4">
        <svg aria-hidden="true" viewBox="0 0 100 100" className="h-28 w-28 shrink-0">
          {slices.map((s, i) => (
            s.fraction === 1
              ? <circle key={i} cx={cx} cy={cy} r={radius} fill={s.color} />
              : <path key={i} d={s.path} fill={s.color} />
          ))}
        </svg>
        <ul className="min-w-0 flex-1 space-y-1">
          {slices.map((s, i) => (
            <li key={i} className="flex items-center gap-1.5 text-xs">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
              <span className="min-w-0 flex-1 truncate text-ink">{s.name}</span>
              <span className="shrink-0 font-bold text-ink-500">{Math.round(s.fraction * 100)}%</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-3 text-xs text-ink-500">Only savings records visible to you are shown, up to ten members. This is not a share-out forecast or payout record.</p>
    </div>
  );
}

export default function StageReportsPage() {
  const params = useParams<{ id: string }>();
  const stageId = params.id;
  const router = useRouter();
  const [reportResult, setReportResult] = useState<{
    stageId: string; cycleId?: string; data: StageReports | null; error: string | null;
  } | null>(null);
  const report = reportResult?.stageId === stageId ? reportResult.data : null;
  const [tab, setTab] = useState<Tab>("Contributions");
  const [selection, setSelection] = useState<{ stageId: string; cycleId: string } | null>(null);
  const cycleSelection = selection?.stageId === stageId ? selection.cycleId : undefined;
  const selectCycle = (cycleId: string) => setSelection({ stageId, cycleId });
  const loading = reportResult?.stageId !== stageId || reportResult.cycleId !== cycleSelection;
  const error = loading ? null : reportResult?.error;

  useEffect(() => {
    let cancelled = false;
    api.getStageReports(stageId, cycleSelection)
      .then((nextReport) => {
        if (!cancelled) setReportResult({ stageId, cycleId: cycleSelection, data: nextReport, error: null });
      })
      .catch((err) => {
        if (!cancelled) setReportResult((previous) => ({
          stageId, cycleId: cycleSelection,
          data: previous?.stageId === stageId ? previous.data : null,
          error: errorMessage(err),
        }));
      });
    return () => { cancelled = true; };
  }, [stageId, cycleSelection]);

  if (!report && error) return <div className="p-4 text-sm text-red-700">{error}</div>;
  if (!report) return <div className="p-4 text-sm text-ink-500">Loading…</div>;
  const scopedReport = report.reportScope !== undefined;
  const scopeLabel = report.cycle
    ? `${report.cycle.start_date} – ${report.cycle.end_date} (${report.cycle.status})`
    : "All cycles (stage lifetime)";
  const currentSelection = report.cycle?.id ?? "all";
  const monthlyLabel = report.monthlyThrough ? `${report.monthlySeries[0]?.month ?? ""} – ${report.monthlyThrough} (Uganda business dates)` : "Legacy reporting period";

  return (
    <div className="space-y-5 px-4 pb-6 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-ink">Reports</h1>
        <button
          type="button"
          disabled={loading || Boolean(error) || !scopedReport}
          onClick={() =>
            downloadCsv(`stage-report-${stageId}-${currentSelection}.csv`, [
              ["Report scope", scopeLabel],
              ["Monthly period", monthlyLabel],
              ["Confirmed records without a usable date", report.undatedConfirmedRecords ?? 0],
              ["Total confirmed contributions (UGX)", report.totalSaved],
              ["Total recorded disbursements (UGX)", report.totalDisbursed],
              ["Total confirmed repayments (UGX)", report.totalRepaid],
              ["Contractual interest on fully repaid loans (UGX)", report.totalInterestEarned],
              [],
              ["Month (confirmed record date)", "Contributions UGX", "Loans UGX", "Repayments UGX", "Active contributors"],
              ...report.monthlySeries.map((m) => [m.month, m.contributions, m.loans, m.repayments, m.activeContributors]),
              [],
              ["Member", "Saved UGX", "Shares"],
              ...report.topSavers.map((s) => [s.name, s.saved, s.shares]),
            ])
          }
          className="rounded-full border border-[var(--border-faint)] px-3 py-1.5 text-xs font-bold text-ink disabled:opacity-50"
        >
          Download CSV
        </button>
      </div>

      {scopedReport ? <div className="space-y-2">
        <label htmlFor="report-cycle" className="block text-xs font-semibold text-ink">Report cycle</label>
        <select id="report-cycle" className="w-full rounded-xl px-3 py-2 text-sm" value={cycleSelection ?? currentSelection}
          disabled={loading} onChange={(event) => selectCycle(event.target.value)}>
          <option value="all">All cycles (stage lifetime)</option>
          {report.cycle && !report.cycleHistory.some((cycle) => cycle.id === report.cycle?.id) &&
            <option value={report.cycle.id}>{scopeLabel}</option>}
          {report.cycleHistory.map((cycle) => <option key={cycle.id} value={cycle.id}>{cycle.start_date} – {cycle.end_date} ({cycle.status})</option>)}
        </select>
        {loading && <p role="status" className="text-xs text-ink-500">Updating report…</p>}
        {error && <div role="alert" className="text-xs text-red-700">{error} <button className="underline" onClick={() => selectCycle(currentSelection)}>Return to last viewed cycle</button></div>}
        <p className="text-xs text-ink-500">Displayed totals: {scopeLabel}. Monthly charts cover only {monthlyLabel}, based on confirmation or recorded receipt dates.</p>
        {(report.undatedConfirmedRecords ?? 0) > 0 && <p className="text-xs text-ink-500">{report.undatedConfirmedRecords} confirmed records have no usable confirmation date; totals include them, monthly charts do not.</p>}
      </div> : <p role="status" className="text-xs text-ink-500">Cycle reporting is awaiting an API update. Legacy totals and charts may use different periods.</p>}

      {report.loanPortfolio&&<section className="home-card space-y-2 text-xs"><h2 className="text-sm font-bold">Loan portfolio</h2><p>Principal disbursed: {formatUgx(report.loanPortfolio.principal)}</p><p>Agreed interest: {formatUgx(report.loanPortfolio.agreedInterest)}</p><p>Confirmed repaid: {formatUgx(report.loanPortfolio.confirmedRepaid)}</p><p>Outstanding: {formatUgx(report.loanPortfolio.outstanding)}</p><p>Defaulted outstanding: {formatUgx(report.loanPortfolio.defaultedOutstanding)}</p></section>}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="home-card !py-3">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-500">Current stage members</p>
          <p className="text-lg font-extrabold text-ink">{report.totalMembers}</p>
        </div>
        <div className="home-card !py-3">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-500">Total contributions</p>
          <p className="text-lg font-extrabold text-ink">{formatUgx(report.totalSaved)}</p>
        </div>
        <div className="home-card !py-3">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-500">Total loans disbursed</p>
          <p className="text-lg font-extrabold text-ink">{formatUgx(report.totalDisbursed)}</p>
        </div>
        <div className="home-card !py-3">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-500">Outstanding loans</p>
          <p className="text-lg font-extrabold text-ink">{formatUgx(report.outstandingLoans)}</p>
        </div>
      </div>

      <div className="filter-bar flex gap-1 rounded-full bg-[rgb(var(--surface-muted))] p-1">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`flex-1 rounded-full py-1.5 text-[11px] font-bold ${
              tab === t ? "bg-gold text-ink-gold" : "text-ink-500"
            }`}
           data-active={tab === t}>
            {t}
          </button>
        ))}
      </div>

      {tab === "Contributions" && (
        <div className="space-y-5">
          <p className="text-xs text-ink-500">
            Tracks individual and group savings contributions, for transparency and an overview of financial growth.
          </p>
          <MiniBarChart series={report.monthlySeries} valueKey="contributions" color="#C9A227" label="Contributions per month" />
          {report.topSavers.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">Top savers</p>
              <ul className="space-y-2">
                {report.topSavers.map((s, i) => (
                  <li key={s.rider_id} className="home-card flex items-center justify-between !rounded-2xl !py-3">
                    <span className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold/20 text-xs font-bold text-ink">{i + 1}</span>
                      <span className="text-sm font-semibold text-ink">{s.name}</span>
                    </span>
                    <span className="text-right">
                      <span className="block text-sm font-bold text-ink">{formatUgx(s.saved)}</span>
                      <span className="block text-[10px] text-ink-500">{s.shares} shares</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {tab === "Loans" && (
        <div className="space-y-5">
          <p className="text-xs text-ink-500">
            Loan disbursements, confirmed repayments, and contractual interest on fully repaid loans. Partial repayments are not allocated to interest in this report.
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="home-card !py-3">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-500">Total repaid</p>
              <p className="text-lg font-extrabold text-ink">{formatUgx(report.totalRepaid)}</p>
            </div>
            <div className="home-card !py-3">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-500">Interest on fully repaid loans</p>
              <p className="text-lg font-extrabold text-ink">{formatUgx(report.totalInterestEarned)}</p>
            </div>
          </div>
          <div className="home-card grid grid-cols-3 gap-2 !py-3 text-center">
            {(Object.keys(report.loansCount) as (keyof StageReports["loansCount"])[]).map((key) => (
              <div key={key}>
                <p className="text-lg font-extrabold text-ink">{report.loansCount[key]}</p>
                <p className="text-[10px] text-ink-500">{LOAN_STATUS_LABEL[key]}</p>
              </div>
            ))}
          </div>
          <MiniBarChart series={report.monthlySeries} valueKey="loans" color="#101010" label="Loans disbursed per month" />
          <MiniBarChart series={report.monthlySeries} valueKey="repayments" color="#2F855A" label="Repayments per month" />
        </div>
      )}

      {tab === "Member Activity" && (
        <div className="space-y-5">
          <p className="text-xs text-ink-500">
            Highlights member engagement and participation over time, supporting group decision-making and
            accountability.
          </p>
          <TrendLineChart series={report.monthlySeries} />
          <MiniBarChart series={report.monthlySeries} valueKey="activeContributors" color="#7C3AED" label="Members who saved, per month" />
        </div>
      )}

      {tab === "Cycle Insights" && (
        <div className="space-y-5">
          <p className="text-xs text-ink-500">
            Tracks each savings cycle&apos;s duration, contributions, and loans for effective group operations.
          </p>
          <VisibleSavingsPie topSavers={report.topSavers} />
          {report.cycleHistory.length > 0 ? (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">Recent cycle history (all stage cycles shown here)</p>
              <ul className="space-y-2">
                {report.cycleHistory.map((cy) => (
                  <li key={cy.id} className="home-card flex items-center justify-between !rounded-2xl !py-3">
                    <span>
                      <span className="block text-sm text-ink">
                        {cy.start_date} – {cy.end_date}
                      </span>
                      <span className="block text-xs capitalize text-ink-500">
                        {cy.status} · {formatUgx(cy.sharePrice)}/share
                      </span>
                    </span>
                    <span className="text-sm font-bold text-ink">{formatUgx(cy.totalSaved)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="py-6 text-center text-sm text-ink-500">No cycles yet.</p>
          )}
        </div>
      )}

      <button type="button" onClick={() => router.back()} className="w-full py-2 text-center text-xs font-semibold text-ink-500">
        Back
      </button>
    </div>
  );
}
