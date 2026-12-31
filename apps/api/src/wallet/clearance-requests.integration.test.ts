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

test("Checkout Send-to-Pay: @username lookup, Match-stage order -> Shop, GET /:id auth, and duplicate guard", async () => {
  const client = await freshDatabase();
  try {
    await setRawSetting("platform_environment", "sandbox");

    const app = new Hono();
    app.route("/v1", clearanceRequestRoutes);

    const senderToken = await addUser(client, "u_sender");
    const payerToken = await addUser(client, "u_payer");
    const strangerToken = await addUser(client, "u_stranger");
    await addUser(client, "u_rider");

    await client.execute({ sql: `UPDATE users SET name = 'Sender', phone = '+256772000001' WHERE id = 'u_sender'`, args: [] });
    await client.execute({ sql: `UPDATE users SET name = 'Payer', phone = '+256772000002', username = 'generous_payer' WHERE id = 'u_payer'`, args: [] });
    await client.execute({ sql: `UPDATE users SET name = 'Stranger', phone = '+256772000003' WHERE id = 'u_stranger'`, args: [] });
    await creditWallet("u_payer", 200_000, { type: "topup", environment: "sandbox", note: "Seed payer" });

    // Seed a food order already matched with a rider at checkout stage 'Match'
    await client.execute({
      sql: `INSERT INTO lists (id, customer_id, title, status, environment) VALUES ('list_match_1', 'u_sender', 'Market Lunch Order', 'draft', 'sandbox')`,
      args: [],
    });
    await client.execute({
      sql: `INSERT INTO orders (id, list_id, customer_id, rider_id, stage, type, payment_rail, estimated_total, delivery_fee, destination_address, environment, is_ride)
            VALUES ('ord_match_1', 'list_match_1', 'u_sender', 'u_rider', 'Match', 'shopping', 'escrow', 45000, 5000, 'Plot 10 Kololo', 'sandbox', 0)`,
      args: [],
    });

    // Send using @username
    const createRes = await app.request("/v1/clearance-requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${senderToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        payer_identifier: "@generous_payer",
        mode: "eat",
        title: "Market Lunch Order",
        amount_ugx: 45_000,
        order_id: "ord_match_1",
        delivery_address: "Plot 10 Kololo",
        items: [{ name: "Rolex Combo", quantity: 2, unit_price_ugx: 20_000, line_total_ugx: 40_000 }],
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string; payer_user_id: string };
    assert.equal(created.payer_user_id, "u_payer");

    // Duplicate send for the same pending order is rejected
    const dupRes = await app.request("/v1/clearance-requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${senderToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        payer_identifier: "@generous_payer",
        mode: "eat",
        title: "Market Lunch Order",
        amount_ugx: 45_000,
        order_id: "ord_match_1",
      }),
    });
    assert.equal(dupRes.status, 409);

    // Stranger cannot view the request
    const strangerGet = await app.request(`/v1/clearance-requests/${created.id}`, {
      headers: { Authorization: `Bearer ${strangerToken}` },
    });
    assert.equal(strangerGet.status, 404);

    // Payer opens the request from inbox
    const payerGet = await app.request(`/v1/clearance-requests/${created.id}`, {
      headers: { Authorization: `Bearer ${payerToken}` },
    });
    assert.equal(payerGet.status, 200);
    const payerBody = (await payerGet.json()) as { viewer_role: string; request: { amount_ugx: number; order_id: string } };
    assert.equal(payerBody.viewer_role, "payer");
    assert.equal(payerBody.request.amount_ugx, 45_000);
    assert.equal(payerBody.request.order_id, "ord_match_1");

    // Payer pays via wallet -> order advances from 'Match' to 'Shop' with escrow payment & event!
    const payRes = await app.request(`/v1/clearance-requests/${created.id}/pay`, {
      method: "POST",
      headers: { Authorization: `Bearer ${payerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ payment_source: "wallet" }),
    });
    assert.equal(payRes.status, 200);

    const ordAfter = await client.execute({ sql: `SELECT stage, payment_rail FROM orders WHERE id = 'ord_match_1'`, args: [] });
    assert.equal(String(ordAfter.rows[0]?.stage), "Shop");
    assert.equal(String(ordAfter.rows[0]?.payment_rail), "escrow");

    const payRow = await client.execute({ sql: `SELECT status, amount FROM payments WHERE order_id = 'ord_match_1'`, args: [] });
    assert.equal(String(payRow.rows[0]?.status), "successful");
    assert.equal(Number(payRow.rows[0]?.amount), 45_000);

    const evtRow = await client.execute({ sql: `SELECT stage, actor_id FROM order_events WHERE order_id = 'ord_match_1' AND stage = 'Fund'`, args: [] });
    assert.equal(String(evtRow.rows[0]?.actor_id), "u_payer");
  } finally {
    client.close();
  }
});
