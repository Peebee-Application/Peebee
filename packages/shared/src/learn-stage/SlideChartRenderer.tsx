"use client";

import type { SlideChartData } from "../ai/providers.js";

const PALETTE = ["#f5b700", "#111827", "#0ea5e9", "#10b981", "#f43f5e", "#6366f1"];

export function SlideChartRenderer({ chart }: { chart: SlideChartData }) {
  const series = chart.series ?? [];
  if (series.length === 0) return null;

  const maxVal = Math.max(1, ...series.map((s) => Math.abs(s.value)));
  const totalVal = series.reduce((sum, s) => sum + Math.max(0, s.value), 0) || 1;
  const unit = chart.unit ? ` ${chart.unit}` : "";

  return (
    <figure className="w-full space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-ink">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <figcaption className="text-sm font-black text-ink">{chart.title}</figcaption>
        {chart.isIllustrative && (
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
            Illustrative example data
          </span>
        )}
      </div>

      {/* Bar chart */}
      {chart.type === "bar" && (
        <div className="space-y-2" role="img" aria-label={chart.accessibleSummary}>
          {series.map((pt, idx) => {
            const pct = Math.max(4, Math.round((Math.max(0, pt.value) / maxVal) * 100));
            const color = pt.color || PALETTE[idx % PALETTE.length];
            return (
              <div key={`${pt.label}-${idx}`} className="space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="truncate text-ink">{pt.label}</span>
                  <span className="tabular-nums text-ink-500">
                    {pt.value.toLocaleString()}
                    {unit}
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
                  <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pie / Donut chart */}
      {(chart.type === "pie" || chart.type === "donut") && (() => {
        let cumulative = 0;
        const radius = 40;
        const circumference = 2 * Math.PI * radius;
        return (
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <svg viewBox="0 0 120 120" className="h-36 w-36 shrink-0 -rotate-90" role="img" aria-label={chart.accessibleSummary}>
              {series.map((pt, idx) => {
                const frac = Math.max(0, pt.value) / totalVal;
                const dash = frac * circumference;
                const offset = -cumulative * circumference;
                cumulative += frac;
                const color = pt.color || PALETTE[idx % PALETTE.length];
                return (
                  <circle
                    key={`${pt.label}-${idx}`}
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="transparent"
                    stroke={color}
                    strokeWidth={chart.type === "donut" ? 18 : 38}
                    strokeDasharray={`${dash} ${circumference}`}
                    strokeDashoffset={offset}
                  />
                );
              })}
            </svg>
            {chart.showLegend !== false && (
              <ul className="w-full space-y-1.5 text-xs">
                {series.map((pt, idx) => {
                  const pct = Math.round((Math.max(0, pt.value) / totalVal) * 100);
                  const color = pt.color || PALETTE[idx % PALETTE.length];
                  return (
                    <li key={`${pt.label}-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 truncate">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                        <span className="truncate font-semibold text-ink">{pt.label}</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-ink-500">
                        {pt.value.toLocaleString()}
                        {unit} ({pct}%)
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })()}

      {/* Line chart */}
      {chart.type === "line" && (() => {
        const w = 320;
        const h = 130;
        const pad = 22;
        const points = series.map((pt, idx) => {
          const x = series.length === 1 ? w / 2 : pad + (idx / (series.length - 1)) * (w - pad * 2);
          const y = h - pad - (Math.max(0, pt.value) / maxVal) * (h - pad * 2);
          return { x, y, ...pt };
        });
        const path = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
        return (
          <div className="space-y-2">
            <svg viewBox={`0 0 ${w} ${h}`} className="w-full overflow-visible" role="img" aria-label={chart.accessibleSummary}>
              <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} stroke="currentColor" strokeOpacity={0.2} />
              <path d={path} fill="none" stroke={PALETTE[0]} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
              {points.map((p, idx) => (
                <g key={`${p.label}-${idx}`}>
                  <circle cx={p.x} cy={p.y} r={4.5} fill={PALETTE[1]} stroke="#fff" strokeWidth={1.5} />
                  <text x={p.x} y={h - 6} textAnchor="middle" fontSize="9" fill="currentColor" opacity={0.7}>
                    {p.label.slice(0, 10)}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        );
      })()}

      {chart.source && <p className="text-[11px] text-ink-500">Source: {chart.source}</p>}

      {/* Accessible text & data table alternative */}
      <details className="rounded-xl bg-[rgb(var(--surface-muted))] px-3 py-2 text-xs">
        <summary className="cursor-pointer font-bold text-ink">View accessible data table</summary>
        <p className="mt-1.5 text-ink-500">{chart.accessibleSummary}</p>
        <table className="mt-2 w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border-faint)]">
              <th className="py-1 font-bold">Label</th>
              <th className="py-1 text-right font-bold">Value{unit ? ` (${chart.unit})` : ""}</th>
            </tr>
          </thead>
          <tbody>
            {series.map((pt, idx) => (
              <tr key={`row-${idx}`} className="border-b border-[var(--border-faint)] last:border-0">
                <td className="py-1">{pt.label}</td>
                <td className="py-1 text-right tabular-nums">
                  {pt.value.toLocaleString()}
                  {unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
