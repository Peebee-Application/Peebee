import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, type Json } from "../channels/test-harness.js";
import { change, cutoff, read } from "./model.js";
import { reconcile, reversePersonal } from "./gifts.js";
import { mockCheckStatus } from "../payments/yo/mock.js";

const day = "2099-12-31",
  message = "Happy birthday!",
  phone = "+256770123456";
async function fixture(wedding = false) {
  const w = await setup();
  const owner = await w.mkUser("owner"),
    friend = await w.mkUser("friend"),
    staff = await w.mkUser("staff"),
    admin = await w.mkUser("admin", "admin");
  let id = "";
  const send = (token: string, action: string, fields: Json = {}) =>
    w.call("/celebrations", {
      token,
      body: { ...(id ? { id } : {}), action, ...fields },
    });
  const ok = async (...args: Parameters<typeof send>) => {
    const r = await send(...args);
    assert.equal(r.status, 200, r.text);
    return r.json;
  };
  const denied = async (...args: Parameters<typeof send>) =>
    assert.equal((await send(...args)).status, 403);
  await denied(owner, "list");
  await w.configure(admin, {
    enabled: true,
    celebrations: { enabled: true, gifts: true },
    causes: { enabled: true },
  });
  await denied(owner, "create", { day, message, child: true });
  id = (
    await ok(wedding ? owner : friend, "create", {
      day,
      message,
      ...(wedding
        ? { template: "wedding", partner: "staff" }
        : { nominee: "owner" }),
      photo: "data:image/jpeg;base64,/9j/AA==",
    })
  ).id;
  const publish = async () => {
    await ok(owner, "claim");
    await ok(owner, "publish");
  };
  const verify = async () => {
    await w.fund("owner", 0);
    await w.client.execute(
      "UPDATE users SET phone_verified_at=datetime('now') WHERE id='owner'",
    );
    await w.client.execute(
      "INSERT INTO creator_kyc(user_id,full_name,id_type,id_number,date_of_birth,id_front_key,status,reviewed_at) VALUES('owner','Adult','nin','fixture','1970-04-03','test','approved',datetime('now'))",
    );
  };
  return { ...w, owner, staff, friend, id, send, ok, denied, publish, verify };
}
test("Kampala end is exclusive, across leap day and year end", () => {
  assert.equal(new Date(cutoff(day)).toISOString(), "2100-01-01T21:00:00.000Z");
  assert.equal(
    new Date(cutoff("2028-02-29", true)).toISOString(),
    "2028-02-29T21:00:00.000Z",
  );
});
test("guardian creation disabled; nomination gives no authority; private wishes and photos stay scoped", async () => {
  const { ok, denied, owner, friend, publish } = await fixture();
  await denied(friend, "claim");
  await denied(friend, "publish");
  await denied(owner, "publish");
  await denied(owner, "reader", { account: "friend", allow: true });
  await denied(owner, "configure", { mode: "personal", sameDay: false });
  await denied(friend, "give", {
    request: crypto.randomUUID(),
    amount: 5000,
    expected: "personal",
  });
  await publish();
  await denied(owner, "configure", { mode: "personal", sameDay: false });
  const { cover, age } = await ok(owner, "view");
  assert.equal(age, undefined);
  await denied(friend, "view");
  assert.deepEqual((await ok(friend, "list")).cards, []);
  await denied("", "photo", { item: cover });
  await ok(owner, "reader", { account: "friend", allow: true });
  await ok(friend, "photo", { item: cover });
  await ok(friend, "wish", { text: "Many happy returns!" });
  await ok(owner, "settings", { public: true, closed: true });
  assert.equal((await ok("", "view")).wishes.length, 1);
  await denied(friend, "wish", { text: "closed" });
  await ok(owner, "settings", { public: false, closed: false });
  await ok(owner, "reader", { account: "friend", allow: false });
  await denied(friend, "photo", { item: cover });
  await denied(friend, "view");
  await ok(owner, "archive");
  assert.equal((await ok(owner, "view")).wishes.length, 1);
});
test("older web guest verifies number, separate staff scan once, host reissue and cancellation", async () => {
  const { ok, denied, publish, owner, staff, friend, client, call, id } =
    await fixture();
  await publish();
  await ok(owner, "settings", { public: true, closed: false });
  await ok(owner, "party", { venue: "Garden", time: "2099-12-31T12:00" });
  await ok(owner, "staff", { account: "staff", allow: true });
  await ok(owner, "invite", { name: "Grandma", phone });
  assert.ok(!JSON.stringify(await ok(friend, "view")).includes("Garden"));
  await denied(friend, "roster");
  await denied("", "guest", { phone, proof: "forwarded" });
  const { challenge } = await ok("", "code", { phone });
  const code = (
    await client.execute(
      "SELECT message FROM celebration_outbox ORDER BY id DESC LIMIT 1",
    )
  ).rows[0]!.message;
  const {
    json: { proof },
  } = await call("/public/phone-proof/verify", { body: { challenge, code } });
  const auth = { proof, phone };
  await denied("", "guest", { proof, phone: "+256770000000" });
  await ok("", "rsvp", { ...auth, answer: "yes" });
  const pass = async () => String((await ok("", "guest", auth)).pass);
  const beforeMove = await pass();
  await ok(owner, "party", { venue: "Lake", time: "2099-12-31T13:00" });
  assert.equal(
    (await ok(staff, "scan", { pass: beforeMove })).result,
    "Invalid/cancelled",
  );
  const old = await pass();
  const roster = await ok(staff, "roster");
  assert.ok(!/giving|gift|phone|Garden/.test(JSON.stringify(roster)));
  const guest = roster.guests[0].id;
  await ok("", "plus", {
    ...auth,
    extra: { name: "Mary", phone: "+256770000001" },
  });
  assert.equal((await ok(staff, "roster")).guests.length, 1);
  await ok(owner, "manage", {
    operation: "approve",
    guest: (await ok(owner, "view")).party.guests[1].id,
  });
  assert.equal((await ok(staff, "roster")).guests.length, 2);
  await denied(staff, "manual", { guest, version: roster.guests[0].version });
  await ok(owner, "manage", { guest, operation: "reissue" });
  assert.equal(
    (await ok(owner, "manual", { guest, version: roster.guests[0].version }))
      .result,
    "Invalid/cancelled",
  );
  assert.equal(
    (await ok(staff, "scan", { pass: old })).result,
    "Invalid/cancelled",
  );
  const current = await pass();
  const now = Date.now;
  try {
    Date.now = () => now() + 100000;
    assert.equal(
      (await ok(staff, "scan", { pass: current })).result,
      "Invalid/cancelled",
    );
  } finally {
    Date.now = now;
  }
  const results = await Promise.all(
    [owner, staff].map((token) => ok(token, "scan", { pass: current })),
  );
  assert.deepEqual(results.map((r) => r.result).sort(), [
    "Already checked in",
    "Valid",
  ]);
  await ok(owner, "manage", { guest, operation: "revoke" });
  await denied("", "guest", auth);
  await ok(friend, "wish", { text: "Best wishes!" });
  await ok(owner, "cancel");
  await denied(staff, "roster");
  assert.equal(
    (await ok(staff, "scan", { pass: current })).result,
    "Invalid/cancelled",
  );
  assert.equal((await ok(friend, "view")).wishes.length, 1);
  assert.equal((await read(id)).card.party?.cancelled, true);
});
test("verified wallet only, lock on first attempt, late settlement and idempotent reversal", async () => {
  const { ok, denied, publish, owner, friend, staff, verify, id, wallet } =
    await fixture();
  await publish();
  await verify();
  await ok(owner, "settings", { public: true, closed: false });
  const config = { mode: "personal", sameDay: false, target: 1000 };
  await denied(friend, "configure", config);
  await denied(owner, "configure", { ...config, payout: "friend" });
  await ok(owner, "configure", config);
  const payment = {
    amount: 7000,
    request: crypto.randomUUID(),
    expected: "personal",
  };
  await ok(friend, "give", payment);
  await ok(friend, "give", payment);
  await denied(friend, "give", { ...payment, request: crypto.randomUUID() });
  await denied(owner, "configure", { mode: "wishes", sameDay: true });
  assert.equal((await ok(friend, "view")).giving.status, "pending");
  await change(id, async (c) => {
    assert.equal(c.gifts.length, 1);
    c.day = "2020-01-01";
    const g = c.gifts[0];
    g.started = Date.UTC(2020, 0, 1);
    while (
      mockCheckStatus(g.id, new Date(g.started).toISOString()) !== "SUCCEEDED"
    )
      g.id += "a";
  });
  await denied(staff, "give", payment);
  await Promise.all([reconcile(id), reconcile(id)]);
  assert.equal(await wallet("owner"), 7000);
  const view = await ok("", "view");
  assert.equal(view.giving.total, 7000);
  assert.ok(!JSON.stringify(view).includes("1970"));
  const receipt = (await read(id)).card.gifts[0].id;
  await reversePersonal(id, receipt);
  await reversePersonal(id, receipt);
  assert.equal(await wallet("owner"), 0);
  assert.equal((await ok(owner, "view")).giving.total, 0);
});

test("project remains the only recipient through cancellation, pause, confirmation and refund", async () => {
  const {
    ok,
    denied,
    publish,
    owner,
    friend,
    staff,
    client,
    id,
    verify,
    wallet,
  } = await fixture();
  const { createCause, refundCause, serializeCause, getCauseById } =
    await import("../channels/causes.js");
  const project = await createCause("staff", {
    title: "School garden fund",
    story:
      "Help the community plant a garden and provide fruit to local schools.",
    goalUgx: 1000000,
    days: 30,
  });
  await publish();
  await verify();
  await ok(owner, "reader", { account: "friend", allow: true });
  await ok(owner, "configure", {
    mode: "project",
    project: project.id,
    sameDay: true,
  });
  await ok(owner, "party", { time: "2099-12-31T10:00", venue: "Garden" });
  const payment = {
    amount: 12345,
    request: crypto.randomUUID(),
    expected: project.id,
  };
  await denied(friend, "give", { ...payment, expected: "personal" });
  await ok(friend, "give", payment);
  await ok(owner, "cancel");
  await denied(staff, "view");
  await client.execute("UPDATE causes SET status='frozen'");
  assert.equal((await ok(owner, "view")).giving.paused, true);
  await denied(owner, "configure", { mode: "personal", sameDay: true });
  await client.execute("UPDATE causes SET status='live'");
  await change(id, async (c, writes) => {
    const g = c.gifts[0];
    g.started = Date.UTC(2020, 0, 1);
    const ref = g.id;
    while (
      mockCheckStatus(g.id, new Date(g.started).toISOString()) !== "SUCCEEDED"
    )
      g.id += "a";
    writes.push({
      sql: "UPDATE donations SET id=?,provider_ref=? WHERE id=?",
      args: [g.id, g.id, ref],
    });
  });
  await reconcile(id);
  await reconcile(id);
  assert.equal((await ok(owner, "view")).giving.total, 12345);
  const cause = (await getCauseById(project.id))!;
  assert.equal(cause.raised_ugx, 12345);
  assert.equal(await wallet("owner"), 0);
  assert.deepEqual(
    (await serializeCause(cause, "https://fixture.invalid")).donors,
    [],
  );
  await refundCause(project.id, "fixture");
  await reconcile(id);
  assert.equal((await ok(owner, "view")).giving.total, 0);
});
async function couple() {
  const w = await fixture(true);
  const { owner, staff: partner, friend, ok, denied, verify, mkUser } = w;
  const organizer = await mkUser("organizer");
  await ok(owner, "claim");
  await denied(owner, "publish");
  assert.equal((await ok(partner, "list")).cards.length, 1);
  await ok(partner, "claim");
  await ok(partner, "publish");
  await ok(owner, "party", { venue: "Garden", time: "2099-12-31T15:00" });
  await ok(owner, "organizer", { account: "organizer", allow: true });
  await ok(organizer, "invite", { phone, name: "Guest" });
  await denied(organizer, "roster");
  await denied(organizer, "view");
  await ok(owner, "settings", { public: true, closed: false });
  const proposal = {
    payee: "owner",
    closes: "2099-12-01T12:00",
    target: 200000,
  };
  await denied(owner, "propose", proposal);
  await verify();
  await denied(organizer, "propose", proposal);
  await denied(owner, "propose", { ...proposal, payee: "organizer" });
  await denied(owner, "configure", { mode: "personal", sameDay: true });
  await ok(owner, "propose", proposal);
  const first = (await ok(owner, "view")).giving.proposal.id;
  await ok(owner, "approve", { proposal: first });
  assert.equal((await ok(friend, "view")).giving.recipient, undefined);
  await ok(partner, "propose", proposal);
  await denied(owner, "approve", { proposal: first });
  const expected = (await ok(partner, "view")).giving.proposal.id;
  await denied(organizer, "approve", { proposal: expected });
  await ok(partner, "approve", { proposal: expected });
  await denied(friend, "pledge", { expected, amount: 100000, remind: false });
  await ok(owner, "approve", { proposal: expected });
  assert.equal((await ok(friend, "view")).giving.end, Date.UTC(2099, 11, 1, 9));
  return { ...w, expected, organizer, proposal };
}
async function settle(id: string) {
  await change(id, async (c) => {
    for (const g of c.gifts.filter((g) => g.status === "pending")) {
      g.started -= 10000;
      while (
        mockCheckStatus(g.id, new Date(g.started).toISOString()) !== "SUCCEEDED"
      )
        g.id += "a";
    }
  });
  await Promise.all([reconcile(id), reconcile(id)]);
}
test("couple approves one verified wallet; concurrent installments, private changes, refunds and reminders", async () => {
  const {
    ok,
    denied,
    send,
    owner,
    friend,
    staff,
    id,
    expected,
    organizer,
    proposal,
    wallet,
  } = await couple();
  await ok(friend, "pledge", { expected, amount: 100000, remind: true });
  await denied(owner, "propose", proposal);
  await denied(staff, "disable");
  await denied(organizer, "configure", { mode: "personal", sameDay: false });
  const pledge = (await ok(friend, "view")).giving.pledge.id;
  const pay = { amount: 40000, expected, pledge, request: crypto.randomUUID() };
  const attempts = await Promise.all([
    send(friend, "give", pay),
    send(friend, "give", { ...pay, request: crypto.randomUUID() }),
  ]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 403]);
  await ok(friend, "give", {
    ...pay,
    request: (await read(id)).card.gifts[0].request,
  });
  const pending = (await ok(owner, "view")).giving;
  assert.equal(pending.total, 0);
  assert.equal(pending.outstanding, 100000);
  await ok(owner, "cancel");
  await settle(id);
  assert.equal(await wallet("owner"), 40000);
  assert.equal((await ok(friend, "view")).giving.pledge.balance, 60000);
  assert.equal((await ok(staff, "view")).giving.outstanding, 60000);
  assert.equal((await ok("", "view")).giving.outstanding, undefined);
  assert.equal((await ok(organizer, "view")).giving.pledge, undefined);
  await ok(friend, "stop", { pledge });
  assert.equal((await ok(friend, "view")).giving.pledge.remind, false);
  await denied(friend, "give", {
    ...pay,
    amount: 61000,
    request: crypto.randomUUID(),
  });
  await ok(friend, "give", {
    ...pay,
    amount: 20000,
    request: crypto.randomUUID(),
  });
  await settle(id);
  assert.equal((await ok(owner, "view")).giving.total, 60000);
  await reversePersonal(id, (await read(id)).card.gifts[1].id);
  assert.equal((await ok(owner, "view")).giving.outstanding, 60000);
  await ok(friend, "reduce", { pledge, balance: 20000 });
  assert.equal((await ok(owner, "view")).giving.outstanding, 20000);
  await ok(friend, "reduce", { pledge, balance: 0 });
  const g = (await ok(owner, "view")).giving;
  assert.equal(g.total, 40000);
  assert.equal(g.outstanding, 0);
});
test("Kampala wedding deadline rejects new gifts and pledges but settles a pending installment", async () => {
  const { ok, denied, owner, friend, id, expected, organizer } = await couple();
  await ok(friend, "pledge", { expected, amount: 100000, remind: false });
  const pledge = (await ok(friend, "view")).giving.pledge.id;
  await ok(friend, "give", {
    amount: 40000,
    expected,
    pledge,
    request: crypto.randomUUID(),
  });
  const end = Date.now();
  await change(id, async (c) => {
    c.proposal!.end = end;
  });
  await denied(organizer, "pledge", { amount: 10000, expected, remind: false });
  await denied(organizer, "give", {
    expected,
    amount: 10000,
    request: crypto.randomUUID(),
  });
  await settle(id);
  const g = (await ok(owner, "view")).giving;
  assert.equal(g.total, 40000);
  assert.equal(g.outstanding, 0);
  assert.equal((await ok(friend, "view")).giving.pledge.balance, 60000);
  await ok(friend, "wish", { text: "Congratulations!" });
  await ok(owner, "roster");
});
test("production remains closed even with pilot switches enabled", async () => {
  const w = await setup({ sandbox: false });
  const admin = await w.mkUser("admin", "admin");
  await w.configure(admin, {
    enabled: true,
    celebrations: { enabled: true, gifts: true },
  });
  assert.equal(
    (await w.call("/celebrations", { body: { action: "enabled" } })).json
      .enabled,
    false,
  );
});

test("known minors cannot be nominated or publish, even via the adult template", async () => {
  const { owner, verify, client, ok, denied } = await fixture();
  await verify();
  await client.execute(
    "UPDATE creator_kyc SET date_of_birth=date('now','-10 years')",
  );
  await ok(owner, "claim");
  await denied(owner, "publish");
  await denied(owner, "create", { id: undefined, day, message });
});
test("one optional reminder and an unpaid commitment cannot enable attendance", async () => {
  const { ok, owner, friend, expected, id, client, denied } = await couple();
  await ok(friend, "pledge", { expected, amount: 100000, remind: true });
  await change(id, async (c) => {
    c.proposal!.end = Date.now() + 3600000;
  });
  const { sweepCelebrations } = await import("./gifts.js");
  await sweepCelebrations();
  await sweepCelebrations();
  const messages = await client.execute(
    "SELECT COUNT(*) n FROM celebration_outbox WHERE recipient='friend' AND message LIKE '%optional wedding%'",
  );
  assert.equal(messages.rows[0].n, 1);
  await denied(friend, "roster");
  const roster = await ok(owner, "roster");
  assert.equal(roster.guests[0].rsvp, "waiting");
});
