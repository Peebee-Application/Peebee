import assert from "node:assert/strict";
import test from "node:test";
import app from "../app.js";
import { addUser, freshDatabase } from "../test-support/db.js";
import { setRawSetting } from "../lib/settings.js";
import { creditWallet, getTotalCustomerWalletBalance } from "../wallet/service.js";

test("Joint Family Care Accounts: multi-contributor real funding, enforced monthly limit, and manager-approved beneficiary leeway", async () => {
  const client = await freshDatabase();
  try {
    await setRawSetting("platform_environment", "sandbox");
    await setRawSetting("care_feature_flags", JSON.stringify({ care_enabled: true }));

    const managerToken = await addUser(client, "care_mgr_1");
    const contributorToken = await addUser(client, "care_contrib_1");
    const beneficiaryToken = await addUser(client, "care_ben_1");

    // Fund manager & contributor Peebee wallets with real sandbox balances
    await creditWallet("care_mgr_1", 200_000, { type: "topup", environment: "sandbox", note: "Seed manager wallet" });
    await creditWallet("care_contrib_1", 150_000, { type: "topup", environment: "sandbox", note: "Seed contributor wallet" });

    // Seed a verified medical facility
    await client.execute({
      sql: `INSERT INTO care_facilities (id, owner_user_id, name, facility_type, license_number, verification_status, district)
            VALUES ('fac_care_acct_1', 'care_mgr_1', 'Kampala Heart & Pharmacy', 'clinic', 'UMDPC-FA-001', 'verified', 'Kampala')`,
      args: [],
    });

    // 1. Manager creates Joint Family Care Account with UGX 120,000 monthly limit
    const createRes = await app.request("/v1/care/family-accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${managerToken}` },
      body: JSON.stringify({
        beneficiary_label: "Mum — Kampala",
        beneficiary_user_id: "care_ben_1",
        monthly_limit_ugx: 120_000,
      }),
    });
    assert.equal(createRes.status, 201);
    const { id: accountId } = (await createRes.json()) as { id: string };

    // 2. Manager adds a second contributor to the joint account
    const addMemberRes = await app.request(`/v1/care/family-accounts/${accountId}/members`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${managerToken}` },
      body: JSON.stringify({ user_id: "care_contrib_1", role: "contributor" }),
    });
    assert.equal(addMemberRes.status, 201);

    // 3. Both manager and second contributor fund the account from their Peebee wallets
    const c1 = await app.request(`/v1/care/family-accounts/${accountId}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${managerToken}` },
      body: JSON.stringify({ amount_ugx: 100_000, funding_source: "wallet" }),
    });
    assert.equal(c1.status, 200);

    const c2 = await app.request(`/v1/care/family-accounts/${accountId}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${contributorToken}` },
      body: JSON.stringify({ amount_ugx: 100_000, funding_source: "wallet" }),
    });
    assert.equal(c2.status, 200);
    assert.equal(((await c2.json()) as { balance_ugx: number }).balance_ugx, 200_000);

    // Contributor cannot contribute more than their remaining Peebee wallet balance (50,000 left)
    const cOver = await app.request(`/v1/care/family-accounts/${accountId}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${contributorToken}` },
      body: JSON.stringify({ amount_ugx: 80_000, funding_source: "wallet" }),
    });
    assert.equal(cOver.status, 400);

    // 4. Beneficiary spends at verified facility — monthly limit (120,000) IS ENFORCED
    const s1 = await app.request(`/v1/care/family-accounts/${accountId}/settle`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({ facility_id: "fac_care_acct_1", amount_ugx: 80_000 }),
    });
    assert.equal(s1.status, 200);
    const s1Json = (await s1.json()) as { remaining_balance_ugx: number; remaining_monthly_ugx: number };
    assert.equal(s1Json.remaining_balance_ugx, 120_000);
    assert.equal(s1Json.remaining_monthly_ugx, 40_000);

    // Second medical spend of 50,000 exceeds monthly limit (80,000 + 50,000 > 120,000) -> REFUSED
    const s2 = await app.request(`/v1/care/family-accounts/${accountId}/settle`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({ facility_id: "fac_care_acct_1", amount_ugx: 50_000 }),
    });
    assert.equal(s2.status, 400);
    assert.equal(((await s2.json()) as { error: string }).error, "monthly_limit_exceeded");

    // 5. Beneficiary cannot transfer/withdraw without manager leeway
    const noLeeway = await app.request(`/v1/care/family-accounts/${accountId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({ leeway_id: "nonexistent", destination: "wallet", amount_ugx: 20_000 }),
    });
    assert.equal(noLeeway.status, 403);

    // Manager grants leeway of UGX 70,000 for wallet transfer or MoMo/Airtel withdrawal
    const lwRes = await app.request(`/v1/care/family-accounts/${accountId}/leeway`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${managerToken}` },
      body: JSON.stringify({
        beneficiary_user_id: "care_ben_1",
        max_amount_ugx: 70_000,
        allow_wallet_transfer: true,
        allow_momo_withdraw: true,
        reason: "Transport & prescribed pharmacy refill",
      }),
    });
    assert.equal(lwRes.status, 201);
    const { id: leewayId } = (await lwRes.json()) as { id: string };

    // Beneficiary transfers UGX 40,000 to their Peebee wallet
    const relWallet = await app.request(`/v1/care/family-accounts/${accountId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({ leeway_id: leewayId, destination: "wallet", amount_ugx: 40_000 }),
    });
    assert.equal(relWallet.status, 200);
    assert.equal(await getTotalCustomerWalletBalance("care_ben_1", "sandbox"), 40_000);

    // Beneficiary withdraws remaining UGX 30,000 to MTN MoMo
    const relMomo = await app.request(`/v1/care/family-accounts/${accountId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({
        leeway_id: leewayId,
        destination: "mtn_momo",
        amount_ugx: 30_000,
        msisdn: "+256772111222",
      }),
    });
    assert.equal(relMomo.status, 200);
    const relMomoJson = (await relMomo.json()) as { remaining_balance_ugx: number; remaining_leeway_ugx: number };
    assert.equal(relMomoJson.remaining_balance_ugx, 50_000);
    assert.equal(relMomoJson.remaining_leeway_ugx, 0);

    // Further release on fully used leeway is refused
    const relExtra = await app.request(`/v1/care/family-accounts/${accountId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({ leeway_id: leewayId, destination: "wallet", amount_ugx: 5_000 }),
    });
    assert.equal(relExtra.status, 403);

    // 6. Beneficiary initiates a withdrawal request; manager approves amount ONLY; beneficiary chooses Airtel Money
    const wReqRes = await app.request(`/v1/care/family-accounts/${accountId}/withdrawal-requests`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({ requested_amount_ugx: 25_000, reason: "Clinic transport & medicine" }),
    });
    assert.equal(wReqRes.status, 201);
    const { id: reqId } = (await wReqRes.json()) as { id: string };

    // Manager approves the request
    const decideRes = await app.request(`/v1/care/family-accounts/${accountId}/withdrawal-requests/${reqId}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${managerToken}` },
      body: JSON.stringify({ action: "approve" }),
    });
    assert.equal(decideRes.status, 200);
    const { leeway_id: approvedLeewayId } = (await decideRes.json()) as { leeway_id: string };
    assert.ok(approvedLeewayId);

    // Beneficiary withdraws to ANY Airtel Money number at their own discretion
    const relAirtel = await app.request(`/v1/care/family-accounts/${accountId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({
        leeway_id: approvedLeewayId,
        destination: "airtel_money",
        amount_ugx: 25_000,
        msisdn: "+256701222333",
      }),
    });
    assert.equal(relAirtel.status, 200);
    assert.equal(((await relAirtel.json()) as { remaining_balance_ugx: number }).remaining_balance_ugx, 25_000);

    // 7. Per-account preset modes: switch to `free_withdraw` -> beneficiary withdraws directly WITHOUT any request or leeway_id
    const switchFree = await app.request(`/v1/care/family-accounts/${accountId}/policy`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${managerToken}` },
      body: JSON.stringify({ withdrawal_mode: "free_withdraw" }),
    });
    assert.equal(switchFree.status, 200);

    const directRel = await app.request(`/v1/care/family-accounts/${accountId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({ destination: "wallet", amount_ugx: 10_000 }),
    });
    assert.equal(directRel.status, 200);
    assert.equal(((await directRel.json()) as { remaining_balance_ugx: number }).remaining_balance_ugx, 15_000);

    // Switch to `purpose_account_only` -> cash/MoMo blocked, direct Purpose Account move succeeds without request
    await app.request(`/v1/care/family-accounts/${accountId}/policy`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${managerToken}` },
      body: JSON.stringify({ withdrawal_mode: "purpose_account_only" }),
    });
    const blockedWallet = await app.request(`/v1/care/family-accounts/${accountId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({ destination: "wallet", amount_ugx: 5_000 }),
    });
    assert.equal(blockedWallet.status, 403);

    const directPurpose = await app.request(`/v1/care/family-accounts/${accountId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({ destination: "purpose_account", amount_ugx: 5_000 }),
    });
    assert.equal(directPurpose.status, 200);

    // Switch to `medical_only` -> withdrawals disabled completely
    await app.request(`/v1/care/family-accounts/${accountId}/policy`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${managerToken}` },
      body: JSON.stringify({ withdrawal_mode: "medical_only" }),
    });
    const blockedMedical = await app.request(`/v1/care/family-accounts/${accountId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${beneficiaryToken}` },
      body: JSON.stringify({ destination: "purpose_account", amount_ugx: 5_000 }),
    });
    assert.equal(blockedMedical.status, 403);
  } finally {
    client.close();
  }
});
