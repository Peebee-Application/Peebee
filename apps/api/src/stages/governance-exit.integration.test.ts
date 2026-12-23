import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { stageRoutes } from "./routes.js";

function bindDatabase(client: Client, beforeExit?: () => Promise<void>) {
  const prepare = (sql: string) => ({
    sql,
    args: [] as unknown[],
    bind(...args: unknown[]) {
      this.args = args;
      return this;
    },
    async all() {
      const result = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return {
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
      };
    },
  });
  setD1Binding({
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      if (statements[0]?.sql.includes("UPDATE stage_members SET status='left'")) await beforeExit?.();
      const rs = await client.batch(
        statements.map(({ sql, args }) => ({ sql, args: args as InArgs })),
        "write",
      );
      return rs.map((result) => ({
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
      }));
    },
  } as unknown as D1Database);
  resetSchemaCache();
}

test("RSLA: written constitution and safe member exit with mandate revocation", async () => {
  process.env.JWT_SECRET = "stage-governance-exit-test-secret";
  const client = createClient({ url: "file::memory:" });
  try {
    const dir = join(process.cwd(), "src/db/migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      for (const sql of splitSqlStatements(readFileSync(join(dir, file), "utf8"))) {
        await client.execute(sql);
      }
    }
    bindDatabase(client);

    const app = new Hono();
    app.route("/v1", stageRoutes);

    const riders = ["admin_rider", "alice", "bob", "treasurer"];
    for (let i = 0; i < riders.length; i++) {
      const id = riders[i];
      await client.execute({
        sql: "INSERT INTO users(id,phone,email,name,password_hash,role,wallet_balance) VALUES(?,?,?,?,?,'rider',50000)",
        args: [id, `07721000${i + 10}`, `${id}@example.test`, id, "x"],
      });
      await client.execute({
        sql: "INSERT INTO riders(user_id,verified,wallet_balance) VALUES(?,1,20000)",
        args: [id],
      });
    }

    await client.execute(
      "INSERT INTO stages(id,name,approval_status,rsla_launched_at,group_admin_id) VALUES('stage1','Kampala Central Stage','approved',datetime('now'),'admin_rider')",
    );
    await client.execute("UPDATE riders SET stage_id = 'stage1'");
    await client.execute(
      `INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES
        ('m_admin','stage1','admin_rider','chairman'),
        ('m_alice','stage1','alice','member'),
        ('m_bob','stage1','bob','member'),
        ('m_treas','stage1','treasurer','treasurer')`,
    );
    await client.execute(
      "INSERT INTO stage_cycles(id,stage_id,start_date,end_date,interest_rate,loanable_contribution_multiple,share_price) VALUES('cyc1','stage1','2026-01-01','2027-01-01',10,2,1000)",
    );
    await client.execute(
      "INSERT INTO stage_loan_approval_workflow(id,cycle_id,role,approvals_required,rejections_required) VALUES('wf1','cyc1','chairman',1,1),('wf2','cyc1','treasurer',1,1)",
    );

    const tokens = new Map<string, string>();
    for (const id of riders) {
      tokens.set(id, await signToken({ sub: id, role: "rider", phone: "0772000000" }));
    }

    async function call(who: string, path: string, method = "GET", body?: unknown) {
      const res = await app.request("/v1" + path, {
        method,
        headers: { Authorization: "Bearer " + tokens.get(who), "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const raw = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(raw);
      } catch {
        assert.fail(`${method} ${path}: ${res.status}: ${raw}`);
      }
      return { status: res.status, body: parsed };
    }

    // 1. Written constitution: non-admin rejected, group admin saves & clears, member reads
    assert.equal(
      (await call("alice", "/stages/stage1/constitution", "PUT", { constitution: "Article 1: Weekly meetings." })).status,
      403,
    );
    const saved = await call("admin_rider", "/stages/stage1/constitution", "PUT", {
      constitution: "Article 1: Weekly Friday meetings.\nArticle 2: Share price UGX 1,000.",
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.constitution, "Article 1: Weekly Friday meetings.\nArticle 2: Share price UGX 1,000.");

    const memberDetail = await call("alice", "/stages/stage1");
    assert.equal(memberDetail.status, 200);
    assert.equal(
      (memberDetail.body.stage as { constitution: string | null }).constitution,
      "Article 1: Weekly Friday meetings.\nArticle 2: Share price UGX 1,000.",
    );

    const cleared = await call("admin_rider", "/stages/stage1/constitution", "PUT", { constitution: "   " });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.constitution, null);

    // 2. Group admin cannot leave while other active members exist
    const adminLeaveBlocked = await call("admin_rider", "/stages/stage1/leave", "POST");
    assert.equal(adminLeaveBlocked.status, 409);
    assert.equal(adminLeaveBlocked.body.error, "transfer_admin_before_leave");

    // 3. Member with pending cash contribution cannot leave
    const contrib = await call("alice", "/stages/stage1/contributions", "POST", { shares: 5, method: "cash" });
    assert.equal(contrib.status, 200);
    const alicePendingBlocked = await call("alice", "/stages/stage1/leave", "POST");
    assert.equal(alicePendingBlocked.status, 409);
    assert.equal(alicePendingBlocked.body.error, "pending_cash_blocks_leave");

    // Confirm Alice's contribution and record a confirmed contribution for Treasurer so Treasurer has history
    assert.equal(
      (await call("treasurer", `/stages/contributions/${contrib.body.contributionId}/confirm`, "POST")).status,
      200,
    );

    // 4. Member with an active loan cannot leave
    const loan = await call("alice", "/stages/stage1/loans", "POST", {
      amount: 3000,
      numberOfInstallments: 2,
      reason: "Tyre replacement",
    });
    assert.equal(loan.status, 200);
    const aliceLoanBlocked = await call("alice", "/stages/stage1/leave", "POST");
    assert.equal(aliceLoanBlocked.status, 409);
    assert.equal(aliceLoanBlocked.body.error, "active_loan_blocks_leave");

    // 5. Officer (treasurer) votes on Alice's loan, then leaves -> 0265 trigger revokes pending vote mandate
    assert.equal(
      (await call("treasurer", `/stages/loans/${loan.body.loanId}/vote`, "POST", { status: "approved" })).status,
      200,
    );
    const votesBefore = Number(
      (
        await client.execute(
          "SELECT COUNT(*) AS n FROM stage_finance_loan_vote_roles WHERE reviewer_id = 'treasurer' AND revoked_at IS NULL",
        )
      ).rows[0]?.n,
    );
    assert.equal(votesBefore, 1);

    const treasLeave = await call("treasurer", "/stages/stage1/leave", "POST");
    assert.equal(treasLeave.status, 200);

    // Verify status='left', riders.stage_id cleared, vote mandate revoked, active access blocked, history preserved
    const memberRow = (
      await client.execute("SELECT status, left_at FROM stage_members WHERE stage_id = 'stage1' AND rider_id = 'treasurer'")
    ).rows[0];
    assert.equal(memberRow?.status, "left");
    assert.ok(memberRow?.left_at);

    const riderRow = (await client.execute("SELECT stage_id FROM riders WHERE user_id = 'treasurer'")).rows[0];
    assert.equal(riderRow?.stage_id, null);

    const votesAfter = Number(
      (
        await client.execute(
          "SELECT COUNT(*) AS n FROM stage_finance_loan_vote_roles WHERE reviewer_id = 'treasurer' AND revoked_at IS NULL",
        )
      ).rows[0]?.n,
    );
    assert.equal(votesAfter, 0, "0265 trigger must revoke pending loan vote mandate on leave");

    assert.equal((await call("treasurer", "/stages/stage1")).status, 403);
    const history = await call("treasurer", "/stages/finance/history");
    assert.equal(history.status, 200);

    // Simulate a default reaching D1 after the preflight queries but before the write.
    bindDatabase(client, async () => {
      await client.execute(`INSERT INTO stage_loans
        (id,stage_id,cycle_id,member_id,amount,interest_rate,total_repayment,status)
        VALUES ('late','stage1','cyc1','bob',1000,10,1100,'defaulted')`);
    });
    const raced = await call("bob", "/stages/stage1/leave", "POST");
    assert.equal(raced.status, 409);
    assert.equal(raced.body.error, "membership_changed");
    bindDatabase(client);
    assert.equal((await call("bob", "/stages/stage1/leave", "POST")).body.error, "active_loan_blocks_leave");
    assert.equal((await call("bob", "/stages/stage1")).status, 200);
    await client.execute("UPDATE stage_loans SET status='repaid' WHERE id='late'");
    // A clean member can leave once the obligation is settled.
    assert.equal((await call("bob", "/stages/stage1/leave", "POST")).status, 200);
  } finally {
    client.close();
  }
});
