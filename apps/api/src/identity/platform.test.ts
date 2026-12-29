import assert from "node:assert/strict";
import test from "node:test";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import app from "../app.js";
import { addAdmin, addUser, freshDatabase } from "../test-support/db.js";
import { setRawSetting } from "../lib/settings.js";
import {
  getIdentityPlatformPolicy,
  saveIdentityPlatformPolicy,
  identityPlatformPolicySchema,
} from "./routing.js";
import {
  saveIdentityVendorCredentials,
  getIdentityVendorCredentials,
  getAllIdentityVendorStatuses,
} from "./credentials.js";
import { signSmileIdRequest, verifySmileIdWebhook } from "./adapters/smile-id.js";
import { createStepUpPasskeyOptions, verifyStepUpPasskeyAssertion } from "./passkeys.js";

test("identity platform v2: routing, encrypted vault, sandbox KYC tiers, Smile ID HMAC, and passkey step-up", async () => {
  process.env.CREDENTIALS_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  process.env.IDENTITY_HASH_SECRET = "test-hash-secret-identity-platform-v2";

  const db = await freshDatabase();
  const admin = await addAdmin(db);
  const userToken = await addUser(db, "kyc-user-1");
  await setRawSetting("platform_environment", "sandbox");

  // 1. Default policy favors Laboremus + Smile ID while allowing Veriff & NITA-U/Telco toggles
  const initial = await getIdentityPlatformPolicy();
  assert.equal(initial.ninProvider, "laboremus");
  assert.equal(initial.documentProvider, "smile_id");
  assert.equal(initial.ongoingLivenessProvider, "aws_rekognition");

  // 2. Super-admin can toggle providers via Admin API
  const putRes = await admin.call(
    "/admin/settings/identity-platform",
    "PUT",
    identityPlatformPolicySchema.parse({
      ...initial,
      enabled: true,
      sandboxUseMock: true,
      ninProvider: "nita_ughub",
      documentProvider: "veriff",
      phoneKycProvider: "telco_direct",
      simSwapProvider: "telco_direct",
      crossAppPasskeys: true,
    }),
  );
  assert.equal(putRes.status, 200);
  const reloaded = await getIdentityPlatformPolicy();
  assert.equal(reloaded.ninProvider, "nita_ughub");
  assert.equal(reloaded.documentProvider, "veriff");
  assert.equal(reloaded.crossAppPasskeys, true);

  // 3. Encrypted credential vault round-trip + masking
  const saved = await saveIdentityVendorCredentials("smile_id", {
    partnerId: "partner-123",
    apiKey: "super-secret-smile-key-xyz",
    environment: "sandbox",
  });
  assert.deepEqual(saved.saved.sort(), ["apiKey", "environment", "partnerId"]);
  const creds = await getIdentityVendorCredentials("smile_id");
  assert.equal(creds.partnerId, "partner-123");
  assert.equal(creds.apiKey, "super-secret-smile-key-xyz");

  const statuses = await getAllIdentityVendorStatuses();
  assert.equal(statuses.smile_id.configured, true);
  const apiKeyField = statuses.smile_id.fields.find((f) => f.key === "apiKey");
  assert.ok(apiKeyField?.preview && !apiKeyField.preview.includes("secret"));

  // 4. Smile ID HMAC signing & webhook verification
  const ts = "2026-12-29T08:00:00.000Z";
  const sig = signSmileIdRequest("super-secret-smile-key-xyz", "partner-123", ts);
  assert.equal(await verifySmileIdWebhook(sig, ts), true);
  assert.equal(await verifySmileIdWebhook("invalid-sig", ts), false);

  // 5. Unified KYC endpoints in sandbox mock mode + KYC tier progression (0 -> 1 -> 2 -> 3)
  const callApi = (path: string, body?: unknown) =>
    app.request(`/v1/identity${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${userToken}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  const phoneRes = await callApi("/kyc/verify-phone", { msisdn: "+256772111222", firstName: "Sarah", lastName: "Nakato" });
  assert.equal(phoneRes.status, 200);
  assert.equal(((await phoneRes.json()) as { state: string }).state, "approved");

  let statusJson = (await (await callApi("/kyc/status")).json()) as { kycTier: number };
  assert.equal(statusJson.kycTier, 1);

  const ninRes = await callApi("/kyc/verify-nin", { nin: "CM90123456ABCD" });
  assert.equal(ninRes.status, 200);
  await db.execute({
    sql: "UPDATE user_kyc_profiles SET liveness_verified_at = ? WHERE user_id = 'kyc-user-1' AND environment = 'sandbox'",
    args: [Math.floor(Date.now() / 1000)],
  });

  const tinRes = await callApi("/kyc/verify-tin", { tin: "1001234567", expectedName: "Sarah Nakato" });
  assert.equal(tinRes.status, 200);
  statusJson = (await (await callApi("/kyc/status")).json()) as { kycTier: number };
  assert.equal(statusJson.kycTier, 3);

  const docRes = await callApi("/kyc/document-session", { docType: "driving_permit" });
  assert.equal(docRes.status, 200);

  // 6. Biometric Passkey wallet step-up assertion verification (cross-app peebee.online)
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const { x, y } = publicKey.export({ format: "jwk" });
  const hex = (v: string) => Buffer.from(v, "hex");
  const coseKey = Buffer.concat([
    hex("a5010203262001215820"),
    Buffer.from(x!, "base64url"),
    hex("225820"),
    Buffer.from(y!, "base64url"),
  ]);
  const credId = randomBytes(32).toString("base64url");
  await db.execute({
    sql: "INSERT INTO provider_passkeys(id, user_id, public_key, counter, created_at) VALUES(?, 'kyc-user-1', ?, 0, ?)",
    args: [credId, coseKey.toString("base64url"), Math.floor(Date.now() / 1000)],
  });

  const challengeId = "ch-wallet-stepup-1";
  const opts = await createStepUpPasskeyOptions(challengeId, "kyc-user-1", Date.now() + 180_000);
  assert.ok(opts);
  assert.equal(opts.rpId, "peebee.online");

  const hash = (v: string | Buffer) => createHash("sha256").update(v).digest();
  const clientData = Buffer.from(
    JSON.stringify({ type: "webauthn.get", challenge: opts.challenge, origin: "https://app.peebee.online" }),
  );
  const authData = Buffer.concat([hash("peebee.online"), hex("0500000001")]);
  const signature = sign("sha256", Buffer.concat([authData, hash(clientData)]), privateKey);

  const verified = await verifyStepUpPasskeyAssertion(challengeId, "kyc-user-1", {
    id: credId,
    rawId: credId,
    type: "public-key",
    clientExtensionResults: {},
    response: {
      authenticatorData: authData.toString("base64url"),
      clientDataJSON: clientData.toString("base64url"),
      signature: signature.toString("base64url"),
    },
  });
  assert.equal(verified, true);

  // Replay of same challenge must fail
  const replayed = await verifyStepUpPasskeyAssertion(challengeId, "kyc-user-1", { id: credId });
  assert.equal(replayed, false);

  db.close();
});
