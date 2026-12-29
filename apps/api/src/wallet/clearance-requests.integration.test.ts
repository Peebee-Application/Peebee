import assert from "node:assert/strict";
import test from "node:test";
import { Hono } from "hono";
import { addUser, freshDatabase } from "../test-support/db.js";
import { clearanceRequestRoutes } from "./clearance-requests.js";
import { purposeAccountRoutes } from "./purpose-accounts.js";
import { setRawSetting } from "../lib/settings.js";
import { creditWallet } from "./service.js";

test("Universal Send for Clearance: Peebee List -> paid rider order, Care Lab Test privacy, and Ride/Learn clearance", async () => {
  const client = await freshDatabase();
  try {
    await setRawSetting("platform_environment", "sandbox");

    const app = new Hono();
    app.route("/v1", purposeAccountRoutes);
    app.route("/v1", clearanceRequestRoutes);

    const parentToken = await addUser(client, "u_parent");
    const studentToken = await addUser(client, "u_student");
    const grandmaToken = await addUser(client, "u_grandma");
    const grandchildToken = await addUser(client, "u_grandchild");

    await client.execute({ sql: `UPDATE users SET phone = '+256771000001', name = 'Parent' WHERE id = 'u_parent'`, args: [] });
    await client.execute({ sql: `UPDATE users SET phone = '+256771000002', name = 'Student' WHERE id = 'u_student'`, args: [] });
    await client.execute({ sql: `UPDATE users SET phone = '+256771000003', name = 'Grandma' WHERE id = 'u_grandma'`, args: [] });
    await client.execute({ sql: `UPDATE users SET phone = '+256771000004', name = 'Grandchild' WHERE id = 'u_grandchild'`, args: [] });

    await creditWallet("u_parent", 1_000_000, { type: "topup", environment: "sandbox", note: "Seed parent" });
    await creditWallet("u_grandchild", 500_000, { type: "topup", environment: "sandbox", note: "Seed grandchild" });

    // Seed a Peebee Shopping List written by the student
    await client.execute({
      sql: `INSERT INTO lists (id, customer_id, title, status, environment) VALUES ('list_school_1', 'u_student', 'Term 2 School List', 'draft', 'sandbox')`,
      args: [],
    });

    // Parent creates a Purpose Account for school & groceries and funds it
    const pAccRes = await app.request("/v1/wallet/purpose-accounts", {
      method: "POST",
      headers: { Authorization: `Bearer ${parentToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Student School & Groceries",
        restriction_mode: "category_locked",
        allowed_categories: ["groceries_household", "school_education"],
        monthly_limit_ugx: 500_000,
      }),
    });
    assert.equal(pAccRes.status, 201);
    const pAcc = (await pAccRes.json()) as { id: string };

    await app.request(`/v1/wallet/purpose-accounts/${pAcc.id}/fund`, {
      method: "POST",
      headers: { Authorization: `Bearer ${parentToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ amount_ugx: 300_000, funding_source: "wallet" }),
    });

    // 1. Student sends their Peebee shopping list to Parent for clearance
    const listReqRes = await app.request("/v1/clearance-requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${studentToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        payer_identifier: "+256771000001",
        mode: "list",
        title: "Term 2 School Requirements",
        amount_ugx: 95_000,
        list_id: "list_school_1",
        delivery_address: "Makerere University, Lumumba Hall",
        items: [
          { name: "Exercise Books (Dozen)", quantity: 2, unit_price_ugx: 25_000, line_total_ugx: 50_000 },
          { name: "Scientific Calculator", quantity: 1, unit_price_ugx: 45_000, line_total_ugx: 45_000 },
        ],
      }),
    });
    assert.equal(listReqRes.status, 201);
    const listReq = (await listReqRes.json()) as { id: string; items_count: number };
    assert.equal(listReq.items_count, 2);

    // 2. Parent clears & pays the list from their Purpose Account -> auto-dispatches paid order at stage 'Match'!
    const payListRes = await app.request(`/v1/clearance-requests/${listReq.id}/pay`, {
      method: "POST",
      headers: { Authorization: `Bearer ${parentToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        payment_source: "purpose_account",
        purpose_account_id: pAcc.id,
        purpose_category: "school_education",
      }),
    });
    assert.equal(payListRes.status, 200);
    const paidList = (await payListRes.json()) as { ok: boolean; order_id: string; order_dispatched: boolean; receipt_ref: string };
    assert.equal(paidList.ok, true);
    assert.equal(paidList.order_dispatched, true);
    assert.ok(paidList.order_id);

    // Verify order exists in DB at stage 'Match' for the student
    const ordCheck = await client.execute({ sql: `SELECT stage, customer_id, list_id FROM orders WHERE id = ?`, args: [paidList.order_id] });
    assert.equal(String(ordCheck.rows[0]?.stage), "Match");
    assert.equal(String(ordCheck.rows[0]?.customer_id), "u_student");
    assert.equal(String(ordCheck.rows[0]?.list_id), "list_school_1");

    // 3. Elderly Grandma sends a Care Lab Test fee to Grandchild for clearance
    const careReqRes = await app.request("/v1/clearance-requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${grandmaToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        payer_identifier: "+256771000004",
        mode: "care_lab_test",
        title: "Case Hospital Lab Fee",
        amount_ugx: 110_000,
        merchant_or_facility_name: "Case Hospital Laboratory",
        items: [{ name: "Confidential HbA1c Blood Panel", quantity: 1, unit_price_ugx: 110_000, line_total_ugx: 110_000 }],
      }),
    });
    assert.equal(careReqRes.status, 201);
    const careReq = (await careReqRes.json()) as { id: string };

    // Grandchild views incoming request -> medical details are redacted automatically
    const gcList = await app.request("/v1/clearance-requests", {
      headers: { Authorization: `Bearer ${grandchildToken}` },
    });
    const gcData = (await gcList.json()) as { incoming: Array<{ id: string; is_medical_private: boolean; items: unknown[] }> };
    const incomingCare = gcData.incoming.find((r) => r.id === careReq.id)!;
    assert.equal(incomingCare.is_medical_private, true);
    assert.equal(incomingCare.items.length, 0);

    // Grandchild pays via Peebee Wallet
    const payCareRes = await app.request(`/v1/clearance-requests/${careReq.id}/pay`, {
      method: "POST",
      headers: { Authorization: `Bearer ${grandchildToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ payment_source: "wallet" }),
    });
    assert.equal(payCareRes.status, 200);

    // 4. Student sends a Ride clearance request -> Parent clears via Wallet
    const rideReqRes = await app.request("/v1/clearance-requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${studentToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        payer_identifier: "+256771000001",
        mode: "ride",
        title: "Ride to Entebbe Bus Park",
        amount_ugx: 25_000,
      }),
    });
    assert.equal(rideReqRes.status, 201);
    const rideReq = (await rideReqRes.json()) as { id: string };

    const payRideRes = await app.request(`/v1/clearance-requests/${rideReq.id}/pay`, {
      method: "POST",
      headers: { Authorization: `Bearer ${parentToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ payment_source: "wallet" }),
    });
    assert.equal(payRideRes.status, 200);
  } finally {
    client.close();
  }
});
