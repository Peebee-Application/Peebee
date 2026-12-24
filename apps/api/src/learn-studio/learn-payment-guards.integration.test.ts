import test from "node:test";
import assert from "node:assert/strict";
import { addUser, app, freshDatabase } from "../test-support/db.js";
import { ensureLearnUser } from "./service.js";
import { invalidateSettingsCache } from "../lib/settings.js";

test("Learn purchases require funding, bind idempotency to buyer and prevent concurrent double debit", async () => {
  const database = await freshDatabase();
  invalidateSettingsCache();
  const buyer = await addUser(database, "guard_buyer");
  const stranger = await addUser(database, "guard_other");
  const creator = await addUser(database, "guard_creator");
  await Promise.all(["guard_buyer", "guard_other", "guard_creator"].map(ensureLearnUser));
  await database.execute("INSERT INTO learn_courses (id,creator_id,title,slug,prompt_topic,status,visibility,monetization_type,price_amount,origin_mode,review_status) VALUES ('guard_course','guard_creator','Course','guard-course','Course','published','public','paid',20000,'provider','approved')");
  const call = (token: string, paymentMethod: string, paymentRef: string) => app.request("/v1/learn/checkout", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ courseId: "guard_course", purchaseKind: "course", paymentMethod, paymentRef, phoneNumber: "0772123456" }),
  });
  assert.equal((await call(buyer, "mobile_money", "fake")).status, 409);
  assert.equal((await call(buyer, "card", "fake-card")).status, 409);
  assert.equal((await database.execute("SELECT * FROM learn_transactions")).rows.length, 0);
  assert.equal((await call(buyer, "wallet", "insufficient")).status, 402);
  await database.execute("UPDATE users SET wallet_balance=40000 WHERE id='guard_buyer'");
  const results = await Promise.all([call(buyer, "wallet", "purchase-ref"), call(buyer, "wallet", "purchase-ref-2")]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const transaction = (await database.execute("SELECT * FROM learn_transactions")).rows[0];
  assert.equal((await database.execute("SELECT wallet_balance FROM users WHERE id='guard_buyer'")).rows[0].wallet_balance, 20000);
  assert.equal((await database.execute("SELECT available_balance FROM learn_creator_wallets WHERE user_id='guard_creator'")).rows[0].available_balance, 17000);
  assert.equal((await call(stranger, "wallet", String(transaction.payment_ref))).status, 409);
  assert.equal((await call(buyer, "wallet", String(transaction.payment_ref))).status, 200);
  // Deliberately inflated balance does not back a payout.
  await database.execute("UPDATE learn_creator_wallets SET available_balance=50000 WHERE user_id='guard_creator'");
  const payout = (amount: number) => app.request("/v1/learn/creator/payouts", {
    method: "POST", headers: { Authorization: `Bearer ${creator}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount, destinationType: "mobile_money", destinationAccount: "0772123456" }),
  });
  assert.equal((await payout(30000)).status, 400);
  assert.equal((await payout(10000)).status, 201);
});
