import { seedSyntheticAuthorization } from "../sacco-live/test-fixtures.js";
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
import { invalidateSettingsCache } from "../lib/settings.js";
import { setSmsSenderForTests } from "../lib/sms-gateway.js";
import { circleFinanceRoutes } from "./finance-routes.js";
import { sweepSaccoRepaymentReminders } from "./optional-features.js";
import { stageRoutes, stageAdminRoutes } from "../stages/routes.js";

function bindDatabase(client: Client) {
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
  invalidateSettingsCache();
}

test("SACCO & Rider RSLA optional features default OFF, enforce independent approvals, and support Live unlock", async () => {
  process.env.JWT_SECRET = "sacco-optional-features-test-secret";
  process.env.CLARION_USSD_CALLBACK_SECRET = "ussd-test-secret";
  const sentSms: Array<{ to: string; body: string }> = [];
  setSmsSenderForTests(async (to, body) => {
    sentSms.push({ to, body });
    return { status: "sent", provider: "africas_talking", externalId: "at-1" };
  });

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
    app.route("/v1", circleFinanceRoutes);
    app.route("/v1", stageRoutes);
    app.route("/v1", stageAdminRoutes);

    // Seed platform in LIVE mode to prove Live unlock defaults OFF
    await client.execute("INSERT OR REPLACE INTO settings(key,value) VALUES('platform_environment','live')");
    invalidateSettingsCache();

    const users = [
      { id: "adm", role: "admin", adminRole: "super_admin", code: "PB-ADM1" },
      { id: "off1", role: "customer", code: "PB-OFF1" },
      { id: "off2", role: "customer", code: "PB-OFF2" },
      { id: "mem1", role: "customer", code: "PB-MEM1" },
      { id: "pros1", role: "customer", code: "PB-PROS1" },
      { id: "r_off1", role: "rider", code: "PB-ROFF1" },
      { id: "r_off2", role: "rider", code: "PB-ROFF2" },
      { id: "r_mem1", role: "rider", code: "PB-RMEM1" },
    ];
    for (let i = 0; i < users.length; i++) {
      const u = users[i];
      await client.execute({
        sql: `INSERT INTO users(id,phone,email,name,password_hash,role,admin_role,wallet_balance,wallet_balance_sandbox,account_code,phone_verified_at)
              VALUES(?,?,?,?,?,?,?,100000,100000,?,datetime('now'))`,
        args: [u.id, `+2567721000${i + 10}`, `${u.id}@example.test`, u.id, "x", u.role, u.adminRole ?? null, u.code],
      });
      if (u.role === "customer") {
        await client.execute({
          sql: "INSERT INTO personal_wallets(user_id) VALUES(?)",
          args: [u.id],
        });
      }
      if (u.role === "rider") {
        await client.execute({
          sql: "INSERT INTO riders(user_id,verified,wallet_balance) VALUES(?,1,50000)",
          args: [u.id],
        });
      }
    }

    // Seed Clarion Circle + Live cycle + disbursed loan
    await client.execute("INSERT INTO clarion_circles(id,name,created_by,status) VALUES('circ1','Kampala SACCO','off1','active')");
    await client.execute(
      `INSERT INTO clarion_circle_members(circle_id,user_id,role,status) VALUES
        ('circ1','off1','admin','active'),
        ('circ1','off2','admin','active'),
        ('circ1','mem1','member','active')`,
    );
    await client.execute(
      `INSERT INTO clarion_circle_member_invitations(id,circle_id,inviter_id,target_id,role,status) VALUES
        ('inv_off1','circ1','off1','off1','admin','accepted'),
        ('inv_off2','circ1','off1','off2','admin','accepted')`,
    );
    await client.execute(
      `INSERT INTO clarion_circle_finance_officers(circle_id,user_id,invitation_id) VALUES
        ('circ1','off1','inv_off1'),
        ('circ1','off2','inv_off2')`,
    );
    await client.execute(
      `INSERT INTO clarion_circle_cycles(id,circle_id,environment,name,share_price,max_loan_multiple,reserve_amount,interest_bps,loan_term_days,pool_balance,status,created_by)
       VALUES('cyc_live','circ1','live','2026 Cycle',5000,2,0,1000,30,50000,'open','off1')`,
    );
    await client.execute(
      `INSERT INTO clarion_circle_finance_acceptances(cycle_id,user_id) VALUES('cyc_live','off1'),('cyc_live','off2'),('cyc_live','mem1')`,
    );
    await client.execute(
      `INSERT INTO clarion_circle_loans(id,cycle_id,user_id,request_key,amount,interest_amount,repaid,term_days,reason,status,due_at)
       VALUES('cloan1','cyc_live','mem1','req-cloan1',10000,1000,0,30,'Stock','disbursed','2026-01-01 00:00:00'),
             ('cloan2','cyc_live','off2','req-cloan2',8000,800,0,30,'Tools','requested',NULL)`,
    );

    // Seed Rider RSLA Stage + active cycle + disbursed & pending loans
    await client.execute(
      "INSERT INTO stages(id,name,approval_status,rsla_launched_at,group_admin_id) VALUES('st1','Stage One','approved',datetime('now'),'r_off1')",
    );
    await client.execute(
      `INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES
        ('sm1','st1','r_off1','chairman'),
        ('sm2','st1','r_off2','treasurer'),
        ('sm3','st1','r_mem1','member')`,
    );
    await client.execute(
      "INSERT INTO stage_cycles(id,stage_id,start_date,end_date,interest_rate,loanable_contribution_multiple,share_price) VALUES('scyc1','st1','2026-01-01','2027-01-01',10,2,1000)",
    );
    await client.execute(
      "INSERT INTO stage_loan_approval_workflow(id,cycle_id,role,approvals_required,rejections_required) VALUES('swf1','scyc1','chairman',1,1),('swf2','scyc1','treasurer',1,1)",
    );
    await client.execute(
      `INSERT INTO stage_loans(id,stage_id,cycle_id,member_id,amount,interest_rate,total_repayment,number_of_installments,status,due_date)
       VALUES('sloan1','st1','scyc1','r_mem1',10000,10,11000,2,'disbursed','2026-01-01'),
             ('sloan2','st1','scyc1','r_mem1',5000,10,5500,1,'pending',NULL)`,
    );

    const tokens = new Map<string, string>();
    for (const u of users) {
      tokens.set(u.id, await signToken({ sub: u.id, role: u.role as "admin" | "customer" | "rider" }));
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
        parsed = { text: raw };
      }
      return { status: res.status, body: parsed };
    }

    // 1. Verify fail-closed defaults in Live mode
    assert.equal((await call("mem1", "/clarion/circles/circ1/social-fund/contribute", "POST", {
      amountUgx: 5000, method: "wallet", requestKey: "sf-key-0001", referenceNote: "Monthly welfare",
    })).status, 503);
    assert.equal((await call("r_mem1", "/stages/st1/social-fund/contribute", "POST", {
      amountUgx: 2000, requestKey: "rsf-key-0001", referenceNote: "Weekly welfare",
    })).status, 403);
    assert.equal((await sweepSaccoRepaymentReminders()).circlesReminded, 0);

    // 2. Synthetic independent approvals are required before live switches.
    await seedSyntheticAuthorization(client,"circle_finance");
    await seedSyntheticAuthorization(client,"circle_cash");
    assert.equal((await call("adm", "/admin/clarion/circle-finance/live-config", "PUT", { liveEnabled: true })).status, 200);
    assert.equal((await call("adm", "/admin/clarion/circle-cash/live-config", "PUT", { liveEnabled: true })).status, 200);
    for (const feature of ["repayment_reminders", "default_tracking", "social_fund", "geo_enrollment", "offline_loan_approval", "live_sms", "live_ussd"]) {
      const r = await call("adm", "/admin/clarion/circle-finance/optional", "PUT", { feature, enabled: true });
      assert.equal(r.status, 200, `Failed to enable Clarion ${feature}: ${JSON.stringify(r.body)}`);
    }

    // 3. Clarion Social Fund: isolated from cycle pool_balance, 2-officer grant credits wallet
    const contrib = await call("mem1", "/clarion/circles/circ1/social-fund/contribute", "POST", {
      amountUgx: 15000, method: "wallet", requestKey: "sf-key-0001", referenceNote: "Welfare deposit",
    });
    assert.equal(contrib.status, 200);
    assert.equal(contrib.body.status, "confirmed");
    const cyclePoolAfter = Number((await client.execute("SELECT pool_balance FROM clarion_circle_cycles WHERE id='cyc_live'")).rows[0]?.pool_balance);
    assert.equal(cyclePoolAfter, 50000, "Social fund must never mutate share cycle pool_balance");

    const grant = await call("off1", "/clarion/circles/circ1/social-fund/grants", "POST", {
      beneficiaryUserId: "mem1", amountUgx: 10000, method: "wallet", requestKey: "sg-key-0001", referenceNote: "Medical emergency",
    });
    assert.equal(grant.status, 200);
    // Borrower/beneficiary cannot vote on own grant
    assert.equal((await call("mem1", `/clarion/circles/circ1/social-fund/entries/${grant.body.id}/vote`, "POST", { decision: "approve" })).status, 403);
    // Second independent officer approves -> paid
    const grantApproved = await call("off2", `/clarion/circles/circ1/social-fund/entries/${grant.body.id}/vote`, "POST", { decision: "approve" });
    assert.equal(grantApproved.status, 200);
    assert.equal(grantApproved.body.status, "paid");

    // 4. Clarion Loan Default Marking (2-officer review)
    const defCase = await call("off1", "/clarion/circles/circ1/finance/cyc_live/default-cases", "POST", {
      loanId: "cloan1", kind: "mark_defaulted", reason: "Overdue more than 60 days",
    });
    assert.equal(defCase.status, 200);
    assert.equal((await call("off2", `/clarion/circles/circ1/finance/cyc_live/default-cases/${defCase.body.id}/vote`, "POST", { decision: "approve" })).body.status, "approved");

    // 5. Clarion Geographic Profile & Field Enrollment (phone-private)
    assert.equal((await call("off1", "/clarion/circles/circ1/geo-profile", "PUT", { district: "Kampala", subcounty: "Central", parish: "Nakasero", fieldAgentName: "Agent Kato" })).status, 200);
    const fe = await call("off1", "/clarion/circles/circ1/field-enrollments", "POST", { accountCode: "PB-PROS1", district: "Kampala", parish: "Nakasero" });
    assert.equal(fe.status, 200);
    assert.equal((await call("off1", `/clarion/circles/circ1/field-enrollments/${fe.body.id}/review`, "POST", { decision: "invite", note: "Self review" })).status, 403);
    const feRev = await call("off2", `/clarion/circles/circ1/field-enrollments/${fe.body.id}/review`, "POST", { decision: "invite", note: "Verified in person" });
    assert.equal(feRev.status, 200);
    assert.equal(feRev.body.status, "invited");

    // 6. Clarion Staged Offline Loan Approval (deduplicated, never disburses offline)
    const offlineUuid = "11111111-1111-4111-8111-111111111111";
    const oa1 = await call("off1", "/clarion/circles/circ1/finance/cyc_live/offline-loan-approvals/sync", "POST", {
      clientUuid: offlineUuid, loanId: "cloan2", decision: "approve",
    });
    assert.equal(oa1.status, 200);
    assert.equal(oa1.body.disbursed, false);
    const oaReplay = await call("off1", "/clarion/circles/circ1/finance/cyc_live/offline-loan-approvals/sync", "POST", {
      clientUuid: offlineUuid, loanId: "cloan2", decision: "approve",
    });
    assert.equal(oaReplay.body.replay, true);

    // 7. Clarion Repayment Reminders + Live SMS + USSD Callback
    assert.equal((await call("mem1", "/clarion/circles/circ1/repayment-reminders/preferences", "PUT", { enabled: true, leadDays: 5 })).status, 200);
    const sweep1 = await sweepSaccoRepaymentReminders();
    assert.equal(sweep1.circlesReminded, 1);
    const sweep2 = await sweepSaccoRepaymentReminders();
    assert.equal(sweep2.circlesReminded, 0, "Idempotent reminder log must prevent duplicate reminders");
    assert.ok(sentSms.length >= 1 && !sentSms[0].body.includes("10000"), "Live SMS must remain privacy-safe (no amounts)");

    const ussdDenied = await app.request("/v1/clarion/circles/ussd/callback", { method: "POST" });
    assert.equal(ussdDenied.status, 403);
    const ussdOk = await app.request("/v1/clarion/circles/ussd/callback", {
      method: "POST",
      headers: { "x-clarion-ussd-secret": "ussd-test-secret", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ phoneNumber: "+256772100013", text: "1" }).toString(),
    });
    assert.equal(ussdOk.status, 200);
    assert.match(await ussdOk.text(), /Active Circles: 1/);

    // 8. Rider RSLA Optional Features + Live Unlocks
    for (const feature of ["repayment_reminders", "default_tracking", "social_fund", "offline_loan_approval", "live_sms", "disputes_live", "offline_live", "installments_live"]) {
      const r = await call("adm", "/admin/stages/optional/settings", "PUT", { feature, enabled: true });
      assert.equal(r.status, 200, `Failed to enable Rider ${feature}: ${JSON.stringify(r.body)}`);
    }

    // Rider Social Fund: contribute -> confirm -> 2-officer grant -> handover -> receipt
    const rsContrib = await call("r_mem1", "/stages/st1/social-fund/contribute", "POST", {
      amountUgx: 5000, requestKey: "rsf-key-0001", referenceNote: "Cashbox welfare",
    });
    assert.equal(rsContrib.status, 200);
    assert.equal((await call("r_off1", `/stages/st1/social-fund/entries/${rsContrib.body.id}/vote`, "POST", { decision: "approve" })).body.status, "confirmed");
    const rsGrant = await call("r_off1", "/stages/st1/social-fund/grants", "POST", {
      beneficiaryRiderId: "r_mem1", amountUgx: 3000, requestKey: "rsg-key-0001", referenceNote: "Hospital support",
    });
    assert.equal(rsGrant.status, 200);
    assert.equal((await call("r_off2", `/stages/st1/social-fund/entries/${rsGrant.body.id}/vote`, "POST", { decision: "approve" })).body.status, "confirmed");
    assert.equal((await call("r_off1", `/stages/st1/social-fund/entries/${rsGrant.body.id}/handover`, "POST")).body.status, "handed_over");
    assert.equal((await call("r_mem1", `/stages/st1/social-fund/entries/${rsGrant.body.id}/receipt`, "POST")).body.status, "received");

    // Rider Loan Default Marking -> transitions stage_loans.status to 'defaulted'
    const rDef = await call("r_off1", "/stages/st1/default-cases", "POST", {
      loanId: "sloan1", kind: "mark_defaulted", reason: "Missed maturity by 45 days",
    });
    assert.equal(rDef.status, 200);
    assert.equal((await call("r_off2", `/stages/st1/default-cases/${rDef.body.id}/vote`, "POST", { decision: "approve" })).body.status, "approved");
    const loanStatus = (await client.execute("SELECT status FROM stage_loans WHERE id='sloan1'")).rows[0]?.status;
    assert.equal(loanStatus, "defaulted");

    // Rider Staged Offline Loan Approval
    const rOfflineUuid = "22222222-2222-4222-8222-222222222222";
    const rOa = await call("r_off1", "/stages/st1/offline-loan-approvals/sync", "POST", {
      clientUuid: rOfflineUuid, loanId: "sloan2", decision: "approved", cycleSnapshot: "snap-1",
    });
    assert.equal(rOa.status, 200);
    assert.equal(rOa.body.disbursed, false);
  } finally {
    setSmsSenderForTests(null);
    client.close();
  }
});
