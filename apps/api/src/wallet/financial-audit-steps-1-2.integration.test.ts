import assert from "node:assert/strict";
import test from "node:test";
import { Hono } from "hono";
import { addUser, freshDatabase } from "../test-support/db.js";
import { setRawSetting } from "../lib/settings.js";
import { purposeAccountRoutes } from "./purpose-accounts.js";
import { clearanceRequestRoutes } from "./clearance-requests.js";
import { creditWallet } from "./service.js";
import { withdrawalAllowance } from "./customer-withdrawals.js";
import { finishWaiting } from "../orders/time-fees.js";

test("Financial audit Steps 1 & 2 regression guards", async () => {
  const client = await freshDatabase();
  try {
    await setRawSetting("platform_environment", "sandbox");
    const app = new Hono();
    app.route("/v1", purposeAccountRoutes);
    app.route("/v1", clearanceRequestRoutes);

    const ownerToken = await addUser(client, "u_owner");
    const spenderToken = await addUser(client, "u_spender");
    const attackerToken = await addUser(client, "u_attacker");
    await client.execute({ sql: "UPDATE users SET phone = '+256771001001', name = 'Owner' WHERE id = 'u_owner'", args: [] });
    await client.execute({ sql: "UPDATE users SET phone = '+256771001002', name = 'Spender' WHERE id = 'u_spender'", args: [] });
    await client.execute({ sql: "UPDATE users SET phone = '+256771001003', name = 'Attacker' WHERE id = 'u_attacker'", args: [] });

    await creditWallet("u_owner", 500_000, { type: "topup", environment: "sandbox", note: "seed" });

    // 1. Unique idempotency key on wallet_ledger (migration 0374)
    await creditWallet("u_owner", 10_000, { type: "topup", environment: "sandbox", idempotencyKey: "idem_unique_1" });
    await assert.rejects(
      () => creditWallet("u_owner", 10_000, { type: "topup", environment: "sandbox", idempotencyKey: "idem_unique_1" }),
      /UNIQUE constraint failed/i,
    );

    // 2. Purpose Account: item-total mismatch blocked; MoMo USSD push returns 202 and does NOT credit balance
    const pCreate = await app.request("/v1/wallet/purpose-accounts", {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Test Purpose",
        restriction_mode: "category_locked",
        allowed_categories: ["groceries_household"],
        monthly_limit_ugx: 300_000,
        spender_identifier: "+256771001002",
      }),
    });
    assert.equal(pCreate.status, 201);
    const { id: pId } = (await pCreate.json()) as { id: string };

    const momoFund = await app.request(`/v1/wallet/purpose-accounts/${pId}/fund`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ amount_ugx: 100_000, funding_source: "mtn_momo", phone_number: "+256771001001" }),
    });
    assert.equal(momoFund.status, 202);
    const balAfterMomo = await client.execute({ sql: "SELECT balance_ugx FROM purpose_accounts WHERE id = ?", args: [pId] });
    assert.equal(Number(balAfterMomo.rows[0]?.balance_ugx ?? 0), 0);

    // Fund from wallet and verify item-total mismatch is rejected
    const wFund = await app.request(`/v1/wallet/purpose-accounts/${pId}/fund`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ amount_ugx: 100_000, funding_source: "wallet" }),
    });
    assert.equal(wFund.status, 200);

    const mismatchSpend = await app.request(`/v1/wallet/purpose-accounts/${pId}/spend`, {
      method: "POST",
      headers: { Authorization: `Bearer ${spenderToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount_ugx: 50_000,
        category: "groceries_household",
        merchant_name: "Shop",
        items: [{ item_name: "Sugar", quantity: 1, unit_price_ugx: 5_000, line_total_ugx: 5_000 }],
      }),
    });
    assert.equal(mismatchSpend.status, 400);

    // 3. Purpose Account sandbox -> live return-to-funder is blocked by environment isolation
    await setRawSetting("platform_environment", "live");
    const crossEnvReturn = await app.request(`/v1/wallet/purpose-accounts/${pId}/return-to-funder`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ amount_ugx: 50_000 }),
    });
    assert.equal(crossEnvReturn.status, 403);
    await setRawSetting("platform_environment", "sandbox");

    // 4. Clearance: attacker cannot drain another user's Family Care Account
    await client.execute({
      sql: `INSERT INTO care_family_wallets (id, sponsor_user_id, beneficiary_label, balance_ugx, monthly_limit_ugx, status)
            VALUES ('cfw_test', 'u_owner', 'Mom', 200000, 500000, 'active')`,
      args: [],
    });
    const careReq = await app.request("/v1/clearance-requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${spenderToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        payer_identifier: "+256771001003",
        mode: "care_lab_test",
        title: "Clinic Lab",
        amount_ugx: 50_000,
      }),
    });
    assert.equal(careReq.status, 201);
    const { id: clrId } = (await careReq.json()) as { id: string };

    const hijackRes = await app.request(`/v1/clearance-requests/${clrId}/pay`, {
      method: "POST",
      headers: { Authorization: `Bearer ${attackerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ payment_source: "family_care_account", family_care_account_id: "cfw_test" }),
    });
    assert.equal(hijackRes.status, 403);
    const cfwBal = await client.execute({ sql: "SELECT balance_ugx FROM care_family_wallets WHERE id = 'cfw_test'", args: [] });
    assert.equal(Number(cfwBal.rows[0]?.balance_ugx ?? 0), 200_000);

    // 5. Clearance: unpaid MoMo USSD push returns 202 and does NOT mark request paid
    const momoClr = await app.request(`/v1/clearance-requests/${clrId}/pay`, {
      method: "POST",
      headers: { Authorization: `Bearer ${attackerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ payment_source: "mtn_momo", phone_number: "+256771001003" }),
    });
    assert.equal(momoClr.status, 202);
    const clrStatus = await client.execute({ sql: "SELECT status FROM clearance_requests WHERE id = ?", args: [clrId] });
    assert.equal(String(clrStatus.rows[0]?.status), "pending");

    // 6. Clearance: paying a linked list writes a successful collection row in `payments`
    await client.execute({
      sql: "INSERT INTO lists (id, customer_id, title, status, environment) VALUES ('list_esc_1', 'u_spender', 'Escrow List', 'draft', 'sandbox')",
      args: [],
    });
    const listClr = await app.request("/v1/clearance-requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${spenderToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        payer_identifier: "+256771001001",
        mode: "list",
        title: "Escrow List",
        amount_ugx: 40_000,
        list_id: "list_esc_1",
      }),
    });
    assert.equal(listClr.status, 201);
    const { id: listClrId } = (await listClr.json()) as { id: string };
    const payListClr = await app.request(`/v1/clearance-requests/${listClrId}/pay`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ payment_source: "wallet" }),
    });
    assert.equal(payListClr.status, 200);
    const { order_id: escOrderId } = (await payListClr.json()) as { order_id: string };
    const payRow = await client.execute({
      sql: "SELECT amount, status, type FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful'",
      args: [escOrderId],
    });
    assert.equal(Number(payRow.rows[0]?.amount ?? 0), 40_000);

    // 7. External-rail order refund stays locked inside withdrawalAllowance
    await client.execute({
      sql: "INSERT INTO orders (id, list_id, customer_id, stage, type, payment_rail, estimated_total, delivery_fee, destination_address, environment) VALUES ('ord_ext', 'list_esc_1', 'u_attacker', 'Cancelled', 'parcel', 'escrow', 30000, 30000, 'Kampala', 'sandbox')",
      args: [],
    });
    await client.execute({
      sql: "INSERT INTO payments (id, order_id, type, provider, amount, currency, status) VALUES ('pay_ext', 'ord_ext', 'collection', 'mtn', 30000, 'UGX', 'successful')",
      args: [],
    });
    await creditWallet("u_attacker", 30_000, { type: "refund", environment: "sandbox", orderId: "ord_ext", note: "MoMo refund" });
    const allowance = await withdrawalAllowance("u_attacker", "sandbox");
    assert.equal(allowance.locked, 30_000);

    // 8. Time-fees balance guard prevents negative customer wallet balance
    await addUser(client, "u_zero");
    await addUser(client, "u_rider");
    await client.execute({
      sql: "INSERT INTO riders (user_id, is_online) VALUES ('u_rider', 1)",
      args: [],
    });
    await client.execute({
      sql: `INSERT INTO orders (id, list_id, customer_id, rider_id, stage, type, payment_rail, estimated_total, delivery_fee, destination_address, environment, rider_arrived_at, time_fee_policy)
            VALUES ('ord_wait', 'list_esc_1', 'u_zero', 'u_rider', 'Arrived', 'parcel', 'float', 10000, 10000, 'Kampala', 'sandbox', ?, ?)`,
      args: [
        new Date(Date.now() - 30 * 60_000).toISOString(),
        JSON.stringify({ cancellationFee: 1000, waitingFee: 2000, freeWaitingMinutes: 5, waitingWarningMinutes: 2 }),
      ],
    });
    const orderRow = (await client.execute({ sql: "SELECT * FROM orders WHERE id = 'ord_wait'", args: [] })).rows[0] as Record<string, unknown>;
    await finishWaiting(orderRow, "PickedUp", "u_rider");
    const zeroBal = await client.execute({ sql: "SELECT wallet_balance_sandbox FROM users WHERE id = 'u_zero'", args: [] });
    assert.equal(Number(zeroBal.rows[0]?.wallet_balance_sandbox ?? 0), 0);
  } finally {
    client.close();
  }
});
