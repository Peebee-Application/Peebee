import assert from "node:assert/strict";
import test from "node:test";
import { Hono } from "hono";
import { addUser, freshDatabase } from "../test-support/db.js";
import { buildFamilyAccountsRoutes } from "../care/family-accounts.js";
import { purposeAccountRoutes } from "./purpose-accounts.js";
import { setRawSetting, setSetting } from "../lib/settings.js";
import { creditWallet } from "./service.js";

test("Purpose Accounts: category lock, itemized non-medical receipts, medical privacy, and Admin-controlled Care release", async () => {
  const client = await freshDatabase();
  try {
    await setRawSetting("platform_environment", "sandbox");

    const app = new Hono();
    app.route("/v1", purposeAccountRoutes);
    app.route("/v1/care/family-accounts", buildFamilyAccountsRoutes());

    const husbandToken = await addUser(client, "u_husband");
    const wifeToken = await addUser(client, "u_wife");
    await client.execute({ sql: `UPDATE users SET phone = '+256771111111', name = 'David' WHERE id = 'u_husband'`, args: [] });
    await client.execute({ sql: `UPDATE users SET phone = '+256772222222', name = 'Sarah' WHERE id = 'u_wife'`, args: [] });
    await creditWallet("u_husband", 1_000_000, { type: "topup", environment: "sandbox", note: "Seed husband wallet" });
    await creditWallet("u_wife", 50_000, { type: "topup", environment: "sandbox", note: "Seed wife wallet" });

    // 1. Husband creates a category-locked Purpose Account for household groceries and invites wife
    const createRes = await app.request("/v1/wallet/purpose-accounts", {
      method: "POST",
      headers: { Authorization: `Bearer ${husbandToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Household Groceries",
        purpose_note: "Weekly home groceries only",
        restriction_mode: "category_locked",
        allowed_categories: ["groceries_household"],
        monthly_limit_ugx: 400_000,
        spender_identifier: "+256772222222",
      }),
    });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { id: string; spender_added: boolean };
  assert.equal(created.spender_added, true);

  // 2. Husband funds UGX 200,000 from his Peebee Wallet
  const fundRes = await app.request(`/v1/wallet/purpose-accounts/${created.id}/fund`, {
    method: "POST",
    headers: { Authorization: `Bearer ${husbandToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount_ugx: 200_000, funding_source: "wallet" }),
  });
  assert.equal(fundRes.status, 200);
  const funded = (await fundRes.json()) as { balance_ugx: number };
  assert.equal(funded.balance_ugx, 200_000);

  // 3. Wife tries to spend at a salon (beauty_personal_care) -> BLOCKED
  const blockedRes = await app.request(`/v1/wallet/purpose-accounts/${created.id}/spend`, {
    method: "POST",
    headers: { Authorization: `Bearer ${wifeToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      amount_ugx: 60_000,
      category: "beauty_personal_care",
      merchant_name: "Glam Salon Kampala",
      items: [{ item_name: "Manicure & Hairdo", quantity: 1, unit_price_ugx: 60_000, line_total_ugx: 60_000 }],
    }),
  });
  assert.equal(blockedRes.status, 403);
  const blockedBody = (await blockedRes.json()) as { error: string };
  assert.equal(blockedBody.error, "category_not_allowed");

  // 4. Wife spends UGX 85,000 on household groceries with itemized lines -> ALLOWED
  const spendRes = await app.request(`/v1/wallet/purpose-accounts/${created.id}/spend`, {
    method: "POST",
    headers: { Authorization: `Bearer ${wifeToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      amount_ugx: 85_000,
      category: "groceries_household",
      merchant_name: "Carrefour Acacia",
      items: [
        { item_name: "Super Rice 5kg", quantity: 1, unit_price_ugx: 45_000, line_total_ugx: 45_000 },
        { item_name: "Cooking Oil 2L", quantity: 2, unit_price_ugx: 20_000, line_total_ugx: 40_000 },
      ],
    }),
  });
  assert.equal(spendRes.status, 200);
  const spent = (await spendRes.json()) as { balance_ugx: number; items_recorded: number; is_medical_private: boolean };
  assert.equal(spent.balance_ugx, 115_000);
  assert.equal(spent.items_recorded, 2);
  assert.equal(spent.is_medical_private, false);

  // 5. Husband lists Purpose Accounts and sees the exact itemized receipt
  const listRes = await app.request("/v1/wallet/purpose-accounts", {
    headers: { Authorization: `Bearer ${husbandToken}` },
  });
  assert.equal(listRes.status, 200);
  const listed = (await listRes.json()) as { accounts: Array<{ id: string; transactions: Array<{ tx_type: string; items: Array<{ item_name: string; line_total_ugx: number }> }> }> };
  const acc = listed.accounts.find((a) => a.id === created.id)!;
  const spendTx = acc.transactions.find((t) => t.tx_type === "spend")!;
  assert.equal(spendTx.items.length, 2);
  assert.equal(spendTx.items[0]!.item_name, "Super Rice 5kg");
  assert.equal(spendTx.items[1]!.line_total_ugx, 40_000);

  // 6. Admin enables `care_family_approvers_control_destination = "1"`
  await setSetting("care_family_approvers_control_destination", "1");

  // Create Family Care Account, fund it, beneficiary requests withdrawal, manager approves ONLY Purpose Account
  const careCreate = await app.request("/v1/care/family-accounts", {
    method: "POST",
    headers: { Authorization: `Bearer ${husbandToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ beneficiary_label: "Sarah Care", beneficiary_identifier: "+256772222222", monthly_limit_ugx: 500_000 }),
  });
  assert.equal(careCreate.status, 201);
  const careAcc = (await careCreate.json()) as { id: string };

  const careFund = await app.request(`/v1/care/family-accounts/${careAcc.id}/contribute`, {
    method: "POST",
    headers: { Authorization: `Bearer ${husbandToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount_ugx: 150_000, funding_source: "wallet" }),
  });
  assert.equal(careFund.status, 200);

  const wreq = await app.request(`/v1/care/family-accounts/${careAcc.id}/withdrawal-requests`, {
    method: "POST",
    headers: { Authorization: `Bearer ${wifeToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ requested_amount_ugx: 70_000, reason: "Groceries & pharmacy" }),
  });
  assert.equal(wreq.status, 201);
  const wreqBody = (await wreq.json()) as { id: string };

  const decide = await app.request(`/v1/care/family-accounts/${careAcc.id}/withdrawal-requests/${wreqBody.id}/decide`, {
    method: "POST",
    headers: { Authorization: `Bearer ${husbandToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "approve",
      allow_wallet_transfer: false,
      allow_momo_withdraw: false,
      allow_purpose_account: true,
    }),
  });
  assert.equal(decide.status, 200);
  const decided = (await decide.json()) as { leeway_id: string };

  // Beneficiary trying Airtel Money -> BLOCKED by approver restriction
  const blockedMomo = await app.request(`/v1/care/family-accounts/${careAcc.id}/release`, {
    method: "POST",
    headers: { Authorization: `Bearer ${wifeToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ leeway_id: decided.leeway_id, destination: "airtel_money", amount_ugx: 70_000, msisdn: "+256701222333" }),
  });
  assert.equal(blockedMomo.status, 403);
  assert.equal(((await blockedMomo.json()) as { error: string }).error, "destination_not_allowed");

  // Beneficiary releasing to Purpose Account -> ALLOWED and auto-creates a monitored Purpose Account!
  const relPurpose = await app.request(`/v1/care/family-accounts/${careAcc.id}/release`, {
    method: "POST",
    headers: { Authorization: `Bearer ${wifeToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ leeway_id: decided.leeway_id, destination: "purpose_account", amount_ugx: 70_000 }),
  });
  assert.equal(relPurpose.status, 200);
  const relBody = (await relPurpose.json()) as { purpose_account_id: string; purpose_account_name: string };
  assert.ok(relBody.purpose_account_id);

  // Spend at a medical clinic on that Purpose Account -> medical privacy hides line items
  const medSpend = await app.request(`/v1/wallet/purpose-accounts/${relBody.purpose_account_id}/spend`, {
    method: "POST",
    headers: { Authorization: `Bearer ${wifeToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      amount_ugx: 35_000,
      category: "health_care",
      merchant_name: "Nakasero Hospital Pharmacy",
      items: [{ item_name: "Confidential Medication", quantity: 1, unit_price_ugx: 35_000, line_total_ugx: 35_000 }],
    }),
  });
  assert.equal(medSpend.status, 200);
  const medBody = (await medSpend.json()) as { is_medical_private: boolean; items_recorded: number };
  assert.equal(medBody.is_medical_private, true);
  assert.equal(medBody.items_recorded, 0);
  } finally {
    client.close();
  }
});
