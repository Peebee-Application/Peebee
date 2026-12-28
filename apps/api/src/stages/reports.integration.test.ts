import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import type { StageReports } from "@peebee/shared";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setSetting } from "../lib/settings.js";
import { stageRoutes } from "./routes.js";

test("RSLA reports keep one selected cycle and use recorded confirmation dates in Uganda business months", async () => {
  process.env.JWT_SECRET = "rsla-reports-test-secret";
  const client = createClient({ url: "file::memory:" });
  try {
    const dir = join(process.cwd(), "src/db/migrations");
    for (const file of readdirSync(dir).filter((file) => file.endsWith(".sql")).sort()) {
      for (const sql of splitSqlStatements(readFileSync(join(dir, file), "utf8"))) await client.execute(sql);
    }
    const prepare = (sql: string) => ({
      sql, args: [] as unknown[],
      bind(...args: unknown[]) { this.args = args; return this; },
      async all() {
        const r = await client.execute({ sql: this.sql, args: this.args as InArgs });
        return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) } };
      },
    });
    setD1Binding({ prepare, async batch(statements: ReturnType<typeof prepare>[]) {
      const results = await client.batch(statements.map(({ sql, args }) => ({ sql, args: args as InArgs })), "write");
      return results.map((r) => ({ results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) } }));
    } } as unknown as D1Database);
    resetSchemaCache();
    invalidateSettingsCache();
    await setSetting("platform_environment", "sandbox");
    const stage = "prac_rsla_report_stage";
    for (const [index, who] of ["prac_report_rider", "prac_report_treasurer"].entries()) {
      await client.execute({ sql: "INSERT INTO users(id,phone,name,password_hash,role) VALUES(?,?,?,'x','rider')", args: [who, `07720000${90 + index}`, who] });
      await client.execute({ sql: "INSERT INTO riders(user_id,verified) VALUES(?,1)", args: [who] });
    }
    await client.execute({ sql: "INSERT INTO stages(id,name,approval_status,rsla_launched_at) VALUES(?,'Synthetic report group','approved',datetime('now'))", args: [stage] });
    await client.execute({ sql: "INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES('report-m1',?,'prac_report_rider','member'),('report-m2',?,'prac_report_treasurer','treasurer')", args: [stage, stage] });
    const eatNow = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const year = eatNow.getUTCFullYear(), monthIndex = eatNow.getUTCMonth();
    const thisMonth = eatNow.toISOString().slice(0, 7);
    const priorMonth = new Date(Date.UTC(year, monthIndex - 1, 1)).toISOString().slice(0, 7);
    const boundary = new Date(Date.UTC(year, monthIndex, 0, 22, 30)).toISOString(); // next month in Uganda
    const created = `${priorMonth}-01T08:00:00.000Z`;
    await client.execute({ sql: "INSERT INTO stage_cycles(id,stage_id,start_date,end_date,share_price,status) VALUES('report-old',?,'2020-01-01','2020-02-29',1000,'closed'),('report-current',?,?,?,1000,'active')", args: [stage, stage, `${priorMonth}-01`, `${thisMonth}-28`] });

    // Recorded dates and declared request dates differ. No funds are moved;
    // this is a synthetic ledger used only to read reporting aggregates.
    const contrib = (id: string, cycle: string, member: string, amount: number, status: string, date: string | null) =>
      client.execute({ sql: "INSERT INTO stage_contributions(id,stage_id,cycle_id,member_id,amount,shares,method,status,created_at,confirmed_at) VALUES(?,?,?,?,?,?,'cash',?,?,?)", args: [id, stage, cycle, member, amount, amount / 1000, status, created, date] });
    await contrib("report-c1", "report-current", "prac_report_rider", 3000, "confirmed", boundary);
    await contrib("report-c2", "report-current", "prac_report_rider", 2000, "confirmed", boundary);
    await contrib("report-c3", "report-current", "prac_report_treasurer", 4000, "confirmed", null);
    await contrib("report-c4", "report-current", "prac_report_treasurer", 8000, "pending", null);
    await contrib("report-c5", "report-old", "prac_report_rider", 10000, "confirmed", "2020-02-29 22:30:00");

    const loan = (id: string, cycle: string, amount: number, total: number, status: string, received: string | null) =>
      client.execute({ sql: "INSERT INTO stage_loans(id,stage_id,cycle_id,member_id,amount,interest_rate,total_repayment,status,requested_at,disbursement_confirmed_at) VALUES(?,?,?,'prac_report_rider',?,10,?,?,?,?)", args: [id, stage, cycle, amount, total, status, created, received] });
    await loan("report-l1", "report-current", 10000, 11000, "repaid", boundary);
    await loan("report-l2", "report-current", 20000, 22000, "disbursed", boundary);
    await loan("report-l3", "report-old", 5000, 5500, "repaid", "2020-02-15 12:00:00");
    await loan("report-l4", "report-current", 500, 550, "pending", null);
    const repay = (id: string, loanId: string, amount: number, date: string | null) =>
      client.execute({ sql: "INSERT INTO stage_repayments(id,loan_id,amount,method,status,created_at,confirmed_at) VALUES(?,?,?,'cash','confirmed',?,?)", args: [id, loanId, amount, created, date] });
    await repay("report-r1", "report-l1", 11000, boundary);
    await repay("report-r2", "report-l2", 2000, boundary);
    await repay("report-r3", "report-l3", 5500, "2020-02-29 22:30:00");

    const app = new Hono().route("/v1", stageRoutes);
    const token = await signToken({ sub: "prac_report_rider", role: "rider" });
    const treasurerToken = await signToken({ sub: "prac_report_treasurer", role: "rider" });
    async function report(query = "", auth = token) {
      const response = await app.request(`/v1/stages/${stage}/reports${query}`, { headers: { Authorization: `Bearer ${auth}` } });
      const raw = await response.text();
      assert.equal(response.status, 200, raw);
      return JSON.parse(raw) as StageReports;
    }

    const current = await report();
    assert.equal(current.reportScope, "cycle");
    assert.equal(current.cycle?.id, "report-current");
    assert.equal(current.totalSaved, 9000);
    assert.equal(current.totalDisbursed, 30000);
    assert.equal(current.totalRepaid, 13000);
    assert.equal(current.totalInterestEarned, 1000);
    assert.equal(current.loansCount.repaid, 1);
    assert.equal(current.loansCount.pending, 1);
    assert.equal(current.loanPortfolio?.outstanding, 20000);
    assert.equal(current.undatedConfirmedRecords, 1);
    assert.equal(current.monthlySeries.length, 12);
    assert.equal(current.monthlyThrough, thisMonth);
    assert.deepEqual(current.monthlySeries.at(-1), { month: thisMonth, contributions: 5000, loans: 30000, repayments: 13000, activeContributors: 1 });
    assert.deepEqual(current.monthlySeries.at(-2), { month: priorMonth, contributions: 0, loans: 0, repayments: 0, activeContributors: 0 });
    assert.equal(current.topSavers.length, 1);
    assert.equal(current.topSavers[0].saved, 5000);
    assert.equal((await report("", treasurerToken)).topSavers.length, 2);

    const old = await report("?cycleId=report-old");
    assert.equal(old.cycle?.id, "report-old");
    assert.equal(old.totalSaved, 10000);
    assert.equal(old.totalDisbursed, 5000);
    assert.equal(old.totalRepaid, 5500);
    assert.equal(old.totalInterestEarned, 500);
    assert.equal(old.loansCount.repaid, 1);
    assert.equal(old.loansCount.pending, 0);
    assert.equal(old.monthlyThrough, "2020-03");
    assert.deepEqual(old.monthlySeries.at(-1), { month: "2020-03", contributions: 10000, loans: 0, repayments: 5500, activeContributors: 1 });
    assert.equal(old.monthlySeries.at(-2)?.loans, 5000);
    assert.equal(old.undatedConfirmedRecords, 0);
    assert.equal(old.cycleHistory.length, 2);

    const all = await report("?cycleId=all");
    assert.equal(all.reportScope, "lifetime");
    assert.equal(all.cycle, null);
    assert.equal(all.totalSaved, 19000);
    assert.equal(all.totalDisbursed, 35000);
    assert.equal(all.totalRepaid, 18500);
    assert.equal(all.totalInterestEarned, 1500);
    assert.equal(all.loansCount.repaid, 2);
    assert.equal(all.monthlyThrough, thisMonth);
    assert.equal(all.undatedConfirmedRecords, 1);
    await client.execute("UPDATE stage_cycles SET status='closed' WHERE id='report-current'");
    assert.equal((await report()).reportScope, "lifetime");
    assert.equal((await report()).totalInterestEarned, 1500);
  } finally { client.close(); }
});
