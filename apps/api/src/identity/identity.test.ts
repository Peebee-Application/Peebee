import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import bcrypt from "bcryptjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import app from "../app.js";
import { addAdmin, addUser, freshDatabase } from "../test-support/db.js";
import { setRawSetting } from "../lib/settings.js";
import { gate, services, policy, identityKey, status, protectedService } from "./policy.js";
import { cleanIdentity } from "./routes.js";

const settings = "/admin/settings/provider-identity";
const consent = { consent: true, version: "1" };
const call = (token: string, path: string, body?: object) =>
  app.request("/v1/identity/" + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
async function json(res: Response) {
  const obj = (await res.json()) as Record<string, unknown>;
  assert.equal(res.status, 200, JSON.stringify(obj));
  return obj;
}
test("sandbox identity lifecycle, admin, gates and live isolation", async () => {
  const db = await freshDatabase(),
    admin = await addAdmin(db),
    a = await addUser(db, "one"),
    b = await addUser(db, "two");
  await setRawSetting("platform_environment", "sandbox");
  const start = async () => String((await json(await call(a, "start", consent))).id);
  const me = async () => json(await call(a, "me"));
  const complete = async (id: string, outcome: string) => json(await call(a, id + "/complete", { outcome }));
  const p = await policy();
  assert.equal(p.mandatory, false);
  assert.equal(p.enabled, false);
  assert.equal((await me()).world, "sandbox");
  assert.equal((await admin.call(settings)).status, 200);
  assert.equal((await admin.call(settings, "PUT", { ...p, mandatory: true })).status, 400);
  assert.equal((await admin.call(settings, "PUT", { ...p, retryLimit: 2 })).status, 200);
  assert.equal((await call(a, "start", { consent: false })).status, 400);
  const first = await start();
  assert.equal((await call(b, first + "/complete", { outcome: "approved" })).status, 409);
  assert.equal((await call(a, "start", consent)).status, 409);
  await complete(first, "approved");
  assert.equal((await me()).verified, true);
  assert.equal((await call(a, first + "/complete", { outcome: "declined" })).status, 409);
  assert.equal((await me()).kind, "liveness");
  const second = await start();
  await complete(second, "mismatch");
  assert.equal((await me()).review, true);
  assert.equal((await me()).verified, false);
  assert.equal(
    (await admin.call(settings + "/" + second, "POST", { action: "approve", note: "Sandbox evidence reviewed" })).status,
    200,
  );
  assert.equal((await me()).verified, true);
  assert.equal(
    (await admin.call(settings + "/" + second, "POST", { action: "recheck", note: "Sandbox recheck requested" })).status,
    200,
  );
  assert.equal((await me()).verified, false);
  await json(await admin.call(settings, "PUT", { ...p, sandboxMandatory: true, retryLimit: 2 }));
  for (const key of services) assert.equal(await gate("one", key), true, key);
  const blocked = await app.request("/v1/merchants/apply", { method: "POST", headers: { Authorization: "Bearer " + a } });
  assert.equal(blocked.status, 403);
  assert.equal(((await blocked.json()) as { error: string }).error, "provider_identity_required");
  assert.equal(protectedService("/v1/orders/active/complete"), undefined);
  await complete(await start(), "approved");
  for (const key of services) assert.equal(await gate("one", key), false, key);
  await db.execute("UPDATE provider_checks SET decided_at=decided_at-1000 WHERE state='approved'");
  assert.equal(await gate("one", "rider", true), true);
  assert.equal(await gate("one", "rider"), false);
  await complete(await start(), "declined");
  await complete(await start(), "declined");
  assert.equal((await call(a, "start", consent)).status, 429);
  await json(await call(a, "withdraw", {}));
  assert.equal((await me()).verified, false);
  await setRawSetting(identityKey, JSON.stringify(p));
  const open = String((await json(await call(b, "start", consent))).id);
  await setRawSetting("platform_environment", "live");
  assert.equal((await me()).enabled, false);
  assert.equal((await call(b, open + "/complete", { outcome: "approved" })).status, 409);
  assert.equal((await call(a, "start", consent)).status, 409);
  assert.equal((await call(a, "keys/login", {})).status, 403);
  await assert.rejects(db.execute("UPDATE provider_checks SET environment='live'"));
  await db.execute("UPDATE provider_checks SET expires_at=0");
  await cleanIdentity();
  assert.equal((await db.execute("SELECT state FROM provider_checks WHERE user_id='two'")).rows[0].state, "expired");
  db.close();
});

test("mocked vendor contract, signed decisions, duplicate protection and server-only scores", async (t) => {
  const db = await freshDatabase(),
    a = await addUser(db, "a"),
    b = await addUser(db, "b");
  await setRawSetting("platform_environment", "live");
  const vars = {
    VERIFF_API_KEY: "fake",
    VERIFF_SHARED_SECRET: "fixture",
    IDENTITY_HASH_SECRET: "fixture",
    IDENTITY_AWS_KEY: "fake",
    IDENTITY_AWS_SECRET: "fake",
    IDENTITY_AWS_STREAM_ROLE: "fake",
    IDENTITY_AWS_REGION: "us-east-1",
  };
  const saved = { ...process.env };
  Object.assign(process.env, vars);
  t.after(() => {
    for (const key of Object.keys(vars)) {
      if (saved[key]) process.env[key] = saved[key];
      else delete process.env[key];
    }
  });
  let external = "",
    score = 99;
  t.mock.method(globalThis, "fetch", async (input: Request | string) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.endsWith("/sessions")) {
      external = crypto.randomUUID();
      return Response.json({ verification: { id: external, url: "https://magic.veriff.me/session" } });
    }
    if (url.includes("/attempts/")) return Response.json({ images: [{ context: "face", id: crypto.randomUUID() }] });
    if (url.includes("/media/")) return new Response("synthetic");
    if (url.includes("sts."))
      return new Response(
        "<AccessKeyId>fake</AccessKeyId><SecretAccessKey>fake</SecretAccessKey><SessionToken>fake</SessionToken>",
      );
    const action = typeof input === "string" ? "" : input.headers.get("X-Amz-Target");
    if (action?.endsWith("CreateFaceLivenessSession")) return Response.json({ SessionId: crypto.randomUUID() });
    if (action?.endsWith("GetFaceLivenessSessionResults"))
      return Response.json({ Status: "SUCCEEDED", Confidence: score, ReferenceImage: { Bytes: "ZmFrZQ==" } });
    if (action?.endsWith("CompareFaces")) return Response.json({ FaceMatches: [{ Similarity: 99 }] });
    throw Error("Unrecognised mock");
  });
  const p = { ...(await policy()), enabled: true, passkeys: true };
  await setRawSetting(identityKey, JSON.stringify(p));
  for (const token of [a, b]) {
    const id = (await json(await call(token, "start", consent))).id;
    assert.equal((await call(token, id + "/complete", { outcome: "approved" })).status, 403);
    const body = JSON.stringify({
      verification: {
        id: external,
        attemptId: crypto.randomUUID(),
        status: "approved",
        vendorData: id,
        document: { type: "ID", country: "UG", number: "synthetic" },
      },
    });
    const webhook = (signature: string) =>
      app.request("/v1/identity/veriff", {
        method: "POST",
        body,
        headers: { "content-type": "application/json", "x-auth-client": "fake", "x-hmac-signature": signature },
      });
    assert.equal((await webhook("forged")).status, 401);
    const signature = createHmac("sha256", "fixture").update(body).digest("hex");
    await json(await webhook(signature));
    await json(await webhook(signature));
  }
  assert.equal((await status("a", "live", p)).verified, true);
  assert.equal((await status("b", "live", p)).pending?.state, "review");
  for (score of [99, 1]) {
    const session = await json(await call(a, "start", consent));
    assert.equal(session.vendor, "aws");
    await json(await call(a, session.id + "/complete", { outcome: "approved" }));
    assert.equal((await status("a", "live", p)).verified, score === 99);
  }
  const challenge = await json(await call(a, "keys/login", {}));
  assert.equal((await call(a, "keys/authenticate", { id: challenge.id, response: { id: "unknown" } })).status, 401);
  assert.equal((await db.execute("SELECT count(*) n FROM provider_key_challenges")).rows[0].n, 0);
  db.close();
});

test("software WebAuthn authenticator enrolment, login and replay protection", async () => {
  const db = await freshDatabase(),
    a = await addUser(db, "key-person");
  await setRawSetting("platform_environment", "live");
  await setRawSetting(identityKey, JSON.stringify({ ...(await policy()), passkeys: true }));
  const password = "local-test-password";
  await db.execute({ sql: "UPDATE users SET password_hash=? WHERE id='key-person'", args: [await bcrypt.hash(password, 4)] });
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const { x, y } = publicKey.export({ format: "jwk" });
  const hash = (v: string | Buffer) => createHash("sha256").update(v).digest();
  const hex = (v: string) => Buffer.from(v, "hex");
  const rp = new URL(process.env.PROVIDER_APP_URL || "https://provider.peebee.online");
  const credential = randomBytes(32),
    id = credential.toString("base64url");
  const key = Buffer.concat([
    hex("a5010203262001215820"),
    Buffer.from(x!, "base64url"),
    hex("225820"),
    Buffer.from(y!, "base64url"),
  ]);
  const data = Buffer.concat([hash(rp.hostname), hex("4500000000"), Buffer.alloc(16), hex("0020"), credential, key]);
  const att = Buffer.concat([
    hex("a363666d74646e6f6e656761747453746d74a068617574684461746158"),
    Buffer.from([data.length]),
    data,
  ]);
  const clientData = (challenge: unknown, type: string) =>
    Buffer.from(JSON.stringify({ type: "webauthn." + type, challenge, origin: rp.origin }));
  const register = await json(await call(a, "keys/register", {}));
  const signed = clientData((register.options as { challenge: string }).challenge, "create");
  const common = { id, rawId: id, type: "public-key", clientExtensionResults: {} };
  await json(
    await call(a, "keys/save", {
      id: register.id,
      password,
      response: {
        ...common,
        response: { attestationObject: att.toString("base64url"), clientDataJSON: signed.toString("base64url") },
      },
    }),
  );
  const login = await json(await call("", "keys/login", {}));
  const get = clientData((login.options as { challenge: string }).challenge, "get");
  const auth = Buffer.concat([hash(rp.hostname), hex("0500000001")]);
  const signature = sign("sha256", Buffer.concat([auth, hash(get)]), privateKey);
  const assertion = {
    id: login.id,
    response: {
      ...common,
      response: {
        authenticatorData: auth.toString("base64url"),
        clientDataJSON: get.toString("base64url"),
        signature: signature.toString("base64url"),
      },
    },
  };
  const token = String((await json(await call("", "keys/authenticate", assertion))).token);
  assert.equal((await call(token, "me")).status, 200);
  assert.equal((await call("", "keys/authenticate", assertion)).status, 401);
  await json(await call(token, "keys/remove", { id }));
  assert.equal((await db.execute("SELECT count(*) n FROM provider_passkeys")).rows[0].n, 0);
  db.close();
});
