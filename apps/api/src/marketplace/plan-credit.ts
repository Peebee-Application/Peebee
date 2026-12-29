const DAY = 86_400_000;
export const periodDays = (cycle: "monthly" | "yearly") => cycle === "yearly" ? 365 : 30;
const toMs = (value: unknown): number => {
  if (value == null || value === "") return NaN;
  const raw = String(value);
  return Date.parse(raw.includes("T") || raw.endsWith("Z") ? raw : `${raw.replace(" ", "T")}Z`);
};
type PaidRow = Record<string, unknown>;
/** Value cash actually paid per explicitly recorded interval. Older ambiguous intervals retain capped legacy valuation. */
export function unusedPaidCredit(source: PaidRow[], now: number): {credit:number;days:number} {
  if (!Number.isFinite(now)) return {credit:0,days:0};
  const rows=source.map(r=>({start:toMs(r.starts_at),end:toMs(r.expires_at),paid:Number(r.amount_paid),cycle:r.billing_cycle})).filter(r=>r.end>now).sort((a,b)=>a.start-b.start);
  if (!rows.length) return {credit:0,days:0};
  const paid=rows.reduce((sum,r)=>sum+(Number.isSafeInteger(r.paid)&&r.paid>=0?r.paid:0),0);
  const end=Math.max(...rows.map(r=>r.end));
  const days=Math.floor(Math.max(0,end-now)/DAY);
  const exact=rows.every((r,i)=>Number.isFinite(r.start)&&(r.cycle==="monthly"||r.cycle==="yearly")&&Math.abs(r.end-r.start-periodDays(r.cycle)*DAY)<=1000&&Number.isSafeInteger(r.paid)&&r.paid>=0&&(i===0||r.start>=rows[i-1].end-1000));
  if (exact) {
    const value=rows.reduce((sum,r)=>sum+r.paid*Math.min(1,Math.max(0,(r.end-now)/(r.end-r.start))),0);
    return {credit:Math.min(paid,Math.max(0,Math.floor(value))),days};
  }
  // No retroactive rewriting of incomplete/overlapping legacy periods.
  const start=Math.min(...rows.map(r=>r.start).filter(Number.isFinite));
  const span=end-start;
  return {credit:span>0&&paid>0?Math.min(paid,Math.max(0,Math.floor(paid*Math.max(0,end-now)/span))):0,days};
}
