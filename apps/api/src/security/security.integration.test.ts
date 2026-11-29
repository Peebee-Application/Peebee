import { test } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { Hono } from "hono";
import { freshDatabase, addUser, app } from "../test-support/db.js";
import { setSetting, invalidateSettingsCache } from "../lib/settings.js";
import { resetSchemaCache } from "../lib/schema.js";
import { requireAuth } from "../auth/middleware.js";
import { verifyToken } from "../auth/jwt.js";
import { issueSessionToken } from "./tokens.js";
import { DEFAULT_SECURITY_POLICY } from "./policy.js";
import {
  totpCode,
  matchedTotpStep,
  newTotpSecret,
  recoveryHash,
  securityActionHash,
} from "./crypto.js";
import { securityAccount } from "./state.js";
import { factorProof } from "./challenges.js";
import { replacePassword } from "./passwords.js";
const password = "fixture-password-only";
async function setup() {
  const db = await freshDatabase();
  invalidateSettingsCache();
  process.env.CREDENTIALS_ENCRYPTION_KEY = "fixture-encryption-key-only";
  await addUser(db, "security_owner");
  await addUser(db, "security_other");
  await db.execute({
    sql: "UPDATE users SET password_hash=?,password_set_at=datetime('now')",
    args: [await bcrypt.hash(password, 4)],
  });
  await setSetting(
    "security_policy",
    JSON.stringify({
      ...DEFAULT_SECURITY_POLICY,
      enabled: true,
      challengesPerMinute: 30,
    }),
  );
  const token = await issueSessionToken({
    sub: "security_owner",
    role: "customer",
  });
  const call = (
    path: string,
    method = "GET",
    data?: object,
    actor = token,
    extra: Record<string, string> = {},
  ) =>
    app.request("/v1" + path, {
      method,
      headers: {
        Authorization: "Bearer " + actor,
        "Content-Type": "application/json",
        ...extra,
      },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
  return { db, token, call };
}
async function enroll(x: Awaited<ReturnType<typeof setup>>) {
  const start = await x.call("/security/mfa/enroll", "POST", { password });
  assert.equal(start.status, 200, await start.clone().text());
  const pending = (await start.json()) as any;
  const code = totpCode(pending.secret, Math.floor(Date.now() / 30000));
  const done = await x.call("/security/mfa/confirm", "POST", { code });
  assert.equal(done.status, 200, await done.clone().text());
  return { ...((await done.json()) as any), secret: pending.secret, code };
}
test("TOTP matches RFC 6238 SHA-1 vectors and rejects malformed/expired codes", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  for (const [seconds, expected] of [
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ] as const)
    assert.equal(totpCode(secret, Math.floor(seconds / 30), 8), expected);
  assert.equal(matchedTotpStep(secret, "287082", 59000, 0), 1);
  assert.equal(matchedTotpStep(secret, "287082", 120000, 1), null);
  assert.equal(matchedTotpStep(secret, "287082x", 59000), null);
  assert.match(newTotpSecret(), /^[A-Z2-7]{32}$/);
});
test("enrollment encrypts secrets, hashes recovery codes, rotates all sessions and rejects replay", async () => {
  const x = await setup();
  try {
    const m = await enroll(x),
      state = (await securityAccount("security_owner"))!;
    assert.notEqual(state.secret_cipher, m.secret);
    assert.ok(!state.secret_cipher!.includes(m.secret));
    assert.ok(state.token_epoch);
    const rows = (
      await x.db.execute("SELECT code_hash FROM security_recovery_codes")
    ).rows;
    assert.equal(rows.length, 10);
    assert.ok(
      rows.some((r) => r.code_hash === recoveryHash(m.recoveryCodes[0])),
    );
    assert.ok(!JSON.stringify(rows).includes(m.recoveryCodes[0]));
    assert.equal(
      (await x.call("/auth/me", "GET", undefined, x.token)).status,
      401,
    );
    assert.equal(
      (await x.call("/auth/me", "GET", undefined, m.token)).status,
      200,
    );
    const claims = await verifyToken(m.token);
    assert.equal(claims.mfaVersion, state.factor_version);
    assert.equal(claims.authEpoch, state.token_epoch);
    assert.equal(await factorProof(state, m.code, "totp"), false);
    assert.equal(
      (await x.call("/security/mfa/confirm", "POST", { code: m.code }, m.token))
        .status,
      409,
    );
  } finally {
    x.db.close();
  }
});
test("a password-only token cannot inherit MFA proof; recovery issues a fresh JWT and revokes primary JWT", async () => {
  const x = await setup();
  try {
    const m = await enroll(x),
      primary = await issueSessionToken({
        sub: "security_owner",
        role: "customer",
      });
    const response = await x.call("/auth/me", "GET", undefined, primary);
    assert.equal(response.status, 428);
    const { challenge } = (await response.json()) as any;
    const other = await issueSessionToken({
      sub: "security_other",
      role: "customer",
    });
    assert.equal(
      (
        await x.call(
          "/security/challenges/" + challenge.id + "/verify",
          "POST",
          { method: "recovery", value: m.recoveryCodes[0] },
          other,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await x.call(
          "/security/challenges/" + challenge.id + "/verify",
          "POST",
          { method: "password", value: password },
          primary,
        )
      ).status,
      400,
    );
    const proof = await x.call(
      "/security/challenges/" + challenge.id + "/verify",
      "POST",
      { method: "recovery", value: m.recoveryCodes[0] },
      primary,
    );
    assert.equal(proof.status, 200, await proof.clone().text());
    const strong = (await proof.json()) as any;
    assert.notEqual(strong.token, primary);
    assert.equal(
      (await verifyToken(strong.token)).exp,
      (await verifyToken(primary)).exp,
    );
    assert.equal(
      (await x.call("/auth/me", "GET", undefined, strong.token)).status,
      200,
    );
    assert.equal(
      (await x.call("/auth/me", "GET", undefined, primary)).status,
      401,
    );
    assert.equal(
      await factorProof(
        (await securityAccount("security_owner"))!,
        m.recoveryCodes[0],
        "recovery",
      ),
      false,
    );
    assert.equal(
      (
        await x.call(
          "/security/challenges/" + challenge.id + "/verify",
          "POST",
          { method: "recovery", value: m.recoveryCodes[1] },
          strong.token,
        )
      ).status,
      409,
    );
  } finally {
    x.db.close();
  }
});
test("payment grants bind the exact body, session, idempotency key, expiry and single use", async () => {
  const x = await setup();
  try {
    let transfers = 0;
    const route = new Hono();
    route.post("/v1/wallet/transfer", requireAuth, (c) => {
      transfers++;
      return c.json({ ok: true });
    });
    const send = (amount = 100, grant?: string, actor = x.token, key = "a") =>
      route.request("/v1/wallet/transfer", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + actor,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
          ...(grant ? { "X-Security-Grant": grant } : {}),
        },
        body: JSON.stringify({ amount, recipient: "test" }),
      });
    const response = await send();
    assert.equal(response.status, 428);
    assert.equal(transfers, 0);
    const { challenge } = (await response.json()) as any;
    const proof = await x.call(
      "/security/challenges/" + challenge.id + "/verify",
      "POST",
      { method: "password", value: password },
    );
    assert.equal(proof.status, 200, await proof.clone().text());
    const { grant } = (await proof.json()) as any;
    assert.match(grant, /^[A-Za-z0-9_-]{43}$/);
    assert.equal((await send(101, grant)).status, 428);
    assert.equal(
      (
        await send(
          100,
          grant,
          await issueSessionToken({ sub: "security_owner", role: "customer" }),
        )
      ).status,
      428,
    );
    assert.equal((await send(100, grant, x.token, "b")).status, 428);
    assert.equal(transfers, 0);
    assert.equal((await send(100, grant)).status, 200);
    assert.equal(transfers, 1);
    assert.equal((await send(100, grant)).status, 428);
    assert.equal(transfers, 1);
    const expired = await send(),
      id = ((await expired.json()) as any).challenge.id;
    const approved = await x.call(
      "/security/challenges/" + id + "/verify",
      "POST",
      { method: "password", value: password },
    );
    const g = ((await approved.json()) as any).grant;
    await x.db.execute({
      sql: "UPDATE security_challenges SET grant_expires_at=? WHERE id=?",
      args: [Date.now() - 1, id],
    });
    assert.equal((await send(100, g)).status, 428);
  } finally {
    x.db.close();
  }
});
test("server-priced actions cannot bypass proof using a fake low submitted amount", async () => {
  const x = await setup();
  try {
    await setSetting(
      "security_policy",
      JSON.stringify({
        ...DEFAULT_SECURITY_POLICY,
        enabled: true,
        paymentMinAmount: 1000,
      }),
    );
    const route = new Hono();
    route.post("/v1/wallet/shares", requireAuth, (c) => c.json({ ok: true }));
    const r = await route.request("/v1/wallet/shares", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + x.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ amount: 0 }),
    });
    assert.equal(r.status, 428);
  } finally {
    x.db.close();
  }
});
test("enrollment is session-bound and has a strict attempt budget", async () => {
  const x = await setup();
  try {
    const start = await x.call("/security/mfa/enroll", "POST", { password });
    assert.equal(start.status, 200);
    const p = (await start.json()) as any;
    const second = await issueSessionToken({
      sub: "security_owner",
      role: "customer",
    });
    assert.equal(
      (
        await x.call(
          "/security/mfa/confirm",
          "POST",
          { code: totpCode(p.secret, Math.floor(Date.now() / 30000)) },
          second,
        )
      ).status,
      409,
    );
    for (let i = 0; i < 5; i++)
      assert.equal(
        (await x.call("/security/mfa/confirm", "POST", { code: "wrong" }))
          .status,
        400,
      );
    assert.equal(
      (
        await x.call("/security/mfa/confirm", "POST", {
          code: totpCode(p.secret, Math.floor(Date.now() / 30000)),
        })
      ).status,
      409,
    );
    assert.equal((await securityAccount("security_owner"))?.enabled_at, null);
  } finally {
    x.db.close();
  }
});
test("same-second password replacement atomically invalidates old JWTs and keeps MFA enrolled", async () => {
  const x = await setup();
  try {
    const m = await enroll(x),
      old = await verifyToken(m.token);
    await replacePassword(
      "security_owner",
      await bcrypt.hash("new-fixture-password", 4),
      {
        oldHash: (
          await x.db.execute(
            "SELECT password_hash FROM users WHERE id='security_owner'",
          )
        ).rows[0].password_hash as string,
        epoch: old.authEpoch,
      },
    );
    assert.equal(
      (await x.call("/auth/me", "GET", undefined, m.token)).status,
      401,
    );
    assert.ok((await securityAccount("security_owner"))?.enabled_at);
    const fresh = await issueSessionToken({
      sub: "security_owner",
      role: "customer",
    });
    assert.equal(
      (await x.call("/auth/me", "GET", undefined, fresh)).status,
      428,
    );
    await assert.rejects(() =>
      replacePassword("security_owner", "hash", {
        oldHash: "hash",
        epoch: old.authEpoch,
      }),
    );
  } finally {
    x.db.close();
  }
});
test("a missing migration preserves disabled legacy auth and fails closed after policy activation", async () => {
  const x = await setup();
  try {
    await x.db.execute("DROP TABLE security_challenges");
    resetSchemaCache();
    await setSetting("security_policy", "{}");
    assert.equal((await x.call("/auth/me")).status, 200);
    await setSetting(
      "security_policy",
      JSON.stringify({ ...DEFAULT_SECURITY_POLICY, enabled: true }),
    );
    assert.equal((await x.call("/auth/me")).status, 503);
  } finally {
    x.db.close();
  }
});

test("enrolled payments require a fresh TOTP; parallel retries consume only one grant", async () => {
  const x = await setup();
  try {
    const m = await enroll(x);
    let transfers = 0;
    const route = new Hono();
    route.post("/v1/wallet/transfer", requireAuth, (c) => {
      transfers++;
      return c.json({ ok: true });
    });
    const send = (grant?: string) =>
      route.request("/v1/wallet/transfer", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + m.token,
          "Content-Type": "application/json",
          ...(grant ? { "X-Security-Grant": grant } : {}),
        },
        body: '{"amount":100}',
      });
    const { challenge } = (await (await send()).json()) as any;
    const proof = (method: string, value: string) =>
      x.call(
        "/security/challenges/" + challenge.id + "/verify",
        "POST",
        { method, value },
        m.token,
      );
    assert.equal((await proof("password", password)).status, 400);
    assert.equal((await proof("recovery", m.recoveryCodes[0])).status, 400);
    assert.equal((await proof("totp", m.code)).status, 400);
    const approved = await proof(
      "totp",
      totpCode(m.secret, Math.floor(Date.now() / 30000) + 1),
    );
    assert.equal(approved.status, 200, await approved.clone().text());
    const { grant } = (await approved.json()) as any;
    const results = await Promise.all([send(grant), send(grant)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 428]);
    assert.equal(transfers, 1);
    assert.equal(
      await factorProof(
        (await securityAccount("security_owner"))!,
        m.recoveryCodes[0],
        "recovery",
      ),
      true,
    );
  } finally {
    x.db.close();
  }
});

test("payment fingerprints are keyed and rotate with the server key", () => {
  const previous = process.env.JWT_SECRET;
  try {
    process.env.JWT_SECRET = "fixture-one";
    const first = securityActionHash("fixture-sensitive-payment-body");
    assert.equal(securityActionHash("fixture-sensitive-payment-body"), first);
    process.env.JWT_SECRET = "fixture-two";
    assert.notEqual(
      securityActionHash("fixture-sensitive-payment-body"),
      first,
    );
    delete process.env.JWT_SECRET;
    assert.throws(() => securityActionHash("fixture-sensitive-payment-body"));
  } finally {
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  }
});

test("guest payment refresh stays bound to one order and cannot subscribe to account-wide pushes", async () => {
  const x = await setup();
  try {
    for (const id of ["guest-own", "guest-other"]) {
      await x.db.execute({
        sql: "INSERT INTO lists(id,customer_id,title) VALUES(?,?,?)",
        args: [id, "security_owner", id],
      });
      await x.db.execute({
        sql: "INSERT INTO orders(id,list_id,customer_id,stage) VALUES(?,?,?,?)",
        args: [id, id, "security_owner", "Fund"],
      });
      await x.db.execute({
        sql: "INSERT INTO payments(id,order_id,type,amount,status) VALUES(?,?,'collection',100,'successful')",
        args: [id, id],
      });
    }
    const guest = await issueSessionToken({
      sub: "security_owner",
      role: "customer",
      guestOrderId: "guest-own",
    });
    assert.equal(
      (await x.call("/payments/guest-own/refresh", "GET", undefined, guest))
        .status,
      200,
    );
    assert.equal(
      (await x.call("/payments/guest-other/refresh", "GET", undefined, guest))
        .status,
      403,
    );
    assert.equal(
      (
        await x.call(
          "/push/subscribe",
          "POST",
          {
            endpoint: "https://push.invalid/fixture",
            keys: { p256dh: "fixture", auth: "fixture" },
          },
          guest,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await x.db.execute(
          "SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id='security_owner'",
        )
      ).rows[0].n,
      0,
    );
  } finally {
    x.db.close();
  }
});
test("factor enable and removal revoke existing push endpoints along with account sessions", async () => {
  const x = await setup();
  try {
    const insert = () =>
      x.db.execute(
        "INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth) VALUES('fixture','security_owner','https://push.invalid/fixture','fixture','fixture')",
      );
    const count = async () =>
      (
        await x.db.execute(
          "SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id='security_owner'",
        )
      ).rows[0].n;
    await insert();
    const m = await enroll(x);
    assert.equal(await count(), 0);
    await insert();
    const removed = await x.call(
      "/security/mfa/disable",
      "POST",
      { password, method: "recovery", code: m.recoveryCodes[0] },
      m.token,
    );
    assert.equal(removed.status, 200, await removed.clone().text());
    assert.equal(await count(), 0);
    assert.equal(
      (await x.call("/auth/me", "GET", undefined, m.token)).status,
      401,
    );
  } finally {
    x.db.close();
  }
});

test("password changes revoke push endpoints atomically, and failed changes preserve them", async () => {
  const x = await setup();
  try {
    const insert = () =>
      x.db.execute(
        "INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth) VALUES('fixture','security_owner','https://push.invalid/fixture','fixture','fixture')",
      );
    const count = async () =>
      (
        await x.db.execute(
          "SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id='security_owner'",
        )
      ).rows[0].n;
    const hash = (
      await x.db.execute(
        "SELECT password_hash FROM users WHERE id='security_owner'",
      )
    ).rows[0].password_hash as string;
    await insert();
    await replacePassword(
      "security_owner",
      await bcrypt.hash("new-fixture-password", 4),
      { oldHash: hash },
    );
    assert.equal(await count(), 0);
    await insert();
    await assert.rejects(() =>
      replacePassword("security_owner", "hash", { oldHash: hash }),
    );
    assert.equal(await count(), 1);
  } finally {
    x.db.close();
  }
});
