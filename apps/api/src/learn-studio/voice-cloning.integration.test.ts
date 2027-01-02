import test from "node:test";
import assert from "node:assert/strict";
import { addAdmin, addUser, app, freshDatabase } from "../test-support/db.js";
import { clearVoiceCloneMemoryForTests } from "./voice-cloning.js";

const json = async (r: Response) => (await r.json()) as any;

function makeSampleFile(name = "sample.wav", size = 2048) {
  return new File([new Uint8Array(size).fill(42)], name, { type: "audio/wav" });
}

test("Voice cloning access control: free customer blocked (403), unpaid provider blocked (402), admin exempt", async (t) => {
  const db = await freshDatabase();
  clearVoiceCloneMemoryForTests();
  const savedEnv = {
    KOKORO_RAILWAY_URL: process.env.KOKORO_RAILWAY_URL,
    ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
  };
  process.env.KOKORO_RAILWAY_URL = "https://tts.example.test";
  process.env.ELEVENLABS_API_KEY = "el_test_key";
  const origFetch = globalThis.fetch;

  let pocketCompileCalls = 0;
  let pocketSynthCalls = 0;
  let elevenCloneCalls = 0;
  let elevenSynthCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith("/v1/voices/compile")) {
      pocketCompileCalls++;
      return new Response(
        JSON.stringify({
          ok: true,
          voice_id: "pocket-test",
          duration_sec: 6.4,
          profile_b64: Buffer.from("ST_PROFILE_BYTES").toString("base64"),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.endsWith("/v1/pocket/synthesize")) {
      pocketSynthCalls++;
      const parsed = JSON.parse(String(init?.body || "{}")) as { profile_b64?: string };
      // Simulate cold start on first synthesize call: require profile_b64 hydration!
      if (pocketSynthCalls === 1 && !parsed.profile_b64) {
        return new Response(JSON.stringify({ detail: "voice_not_loaded" }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    }
    if (url === "https://api.elevenlabs.io/v1/voices/add") {
      elevenCloneCalls++;
      return new Response(JSON.stringify({ voice_id: "mockElVoice123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.startsWith("https://api.elevenlabs.io/v1/text-to-speech/")) {
      elevenSynthCalls++;
      return new Response(new Uint8Array([5, 6, 7, 8]), {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    }
    if (url.startsWith("https://api.elevenlabs.io/v1/voices/") && init?.method === "DELETE") {
      return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
    }
    if (url.includes("/v1/voices/") && init?.method === "DELETE") {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return origFetch(input, init);
  }) as typeof fetch;

  t.after(() => {
    globalThis.fetch = origFetch;
    process.env.KOKORO_RAILWAY_URL = savedEnv.KOKORO_RAILWAY_URL;
    process.env.ELEVENLABS_API_KEY = savedEnv.ELEVENLABS_API_KEY;
    clearVoiceCloneMemoryForTests();
  });

  // Ensure live environment for wallet checkout
  await db.execute({
    sql: "INSERT OR REPLACE INTO settings (key, value) VALUES ('platform_environment', 'live')",
    args: [],
  });

  const adminToken = await addAdmin(db);
  const customerToken = await addUser(db, "free_cust_1", "customer", { phone: "+256700000001" });
  const providerToken = await addUser(db, "prov_1", "customer", { phone: "+256700000002" });
  await db.execute({
    sql: "UPDATE users SET wallet_balance = 200000 WHERE id = 'prov_1'",
    args: [],
  });
  await db.execute({
    sql: "INSERT INTO edu_schools (id, owner_id, name, slug, kind, streams, status) VALUES ('sch_vc_1', 'prov_1', 'Voice School', 'voice-school', 'academy', 'skills', 'active')",
    args: [],
  });

  // 1) Free customer gets 403 on list & clone & checkout
  const custList = await app.request("/v1/learn/studio/voices", {
    headers: { Authorization: `Bearer ${customerToken}` },
  });
  assert.equal(custList.status, 403);
  assert.equal((await json(custList)).error, "provider_role_required");

  const custEnt = await app.request("/v1/learn/studio/voices/entitlement", {
    headers: { Authorization: `Bearer ${customerToken}` },
  });
  assert.equal(custEnt.status, 200);
  assert.equal((await json(custEnt)).isAuthorized, false);

  const custCloneForm = new FormData();
  custCloneForm.append("name", "Blocked Voice");
  custCloneForm.append("consentConfirmed", "true");
  custCloneForm.append("file", makeSampleFile());
  const custClone = await app.request("/v1/learn/studio/voices/clone", {
    method: "POST",
    headers: { Authorization: `Bearer ${customerToken}` },
    body: custCloneForm,
  });
  assert.equal(custClone.status, 403);

  // 2) Unpaid provider gets 402 on clone
  const unpaidForm = new FormData();
  unpaidForm.append("name", "Coach Sarah");
  unpaidForm.append("engine", "pocket-tts");
  unpaidForm.append("consentConfirmed", "true");
  unpaidForm.append("file", makeSampleFile());
  const unpaidRes = await app.request("/v1/learn/studio/voices/clone", {
    method: "POST",
    headers: { Authorization: `Bearer ${providerToken}` },
    body: unpaidForm,
  });
  assert.equal(unpaidRes.status, 402);
  assert.equal((await json(unpaidRes)).error, "voice_clone_subscription_required");

  // 3) Provider buys Standard plan (25,000 UGX) -> Pocket TTS succeeds, ElevenLabs still 402
  const stdBuy = await app.request("/v1/learn/studio/voices/checkout", {
    method: "POST",
    headers: { Authorization: `Bearer ${providerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ tier: "standard", paymentMethod: "wallet" }),
  });
  assert.equal(stdBuy.status, 201);
  assert.equal((await json(stdBuy)).tier, "standard");

  const pocketForm = new FormData();
  pocketForm.append("name", "Coach Sarah");
  pocketForm.append("engine", "pocket-tts");
  pocketForm.append("consentConfirmed", "true");
  pocketForm.append("file", makeSampleFile());
  const pocketRes = await app.request("/v1/learn/studio/voices/clone", {
    method: "POST",
    headers: { Authorization: `Bearer ${providerToken}` },
    body: pocketForm,
  });
  assert.equal(pocketRes.status, 201);
  const pocketVoiceId = (await json(pocketRes)).voice.id as string;
  assert.ok(pocketVoiceId.startsWith("pocket-"));
  assert.equal(pocketCompileCalls, 1);

  // Preview triggers self-healing 404 -> retry with profile_b64!
  const previewRes = await app.request(`/v1/learn/studio/voices/${encodeURIComponent(pocketVoiceId)}/preview`, {
    method: "POST",
    headers: { Authorization: `Bearer ${providerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text: "Welcome to lesson one." }),
  });
  assert.equal(previewRes.status, 200);
  assert.equal(pocketSynthCalls, 2);

  // ElevenLabs still requires Premium upgrade on Standard plan
  const elBlockedForm = new FormData();
  elBlockedForm.append("name", "Sarah Premium");
  elBlockedForm.append("engine", "elevenlabs");
  elBlockedForm.append("consentConfirmed", "true");
  elBlockedForm.append("file", makeSampleFile());
  const elBlocked = await app.request("/v1/learn/studio/voices/clone", {
    method: "POST",
    headers: { Authorization: `Bearer ${providerToken}` },
    body: elBlockedForm,
  });
  assert.equal(elBlocked.status, 402);
  assert.equal((await json(elBlocked)).error, "voice_clone_premium_required");

  // 4) Provider upgrades to Premium -> ElevenLabs clone & preview succeed
  const premBuy = await app.request("/v1/learn/studio/voices/checkout", {
    method: "POST",
    headers: { Authorization: `Bearer ${providerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ tier: "premium", paymentMethod: "wallet" }),
  });
  assert.equal(premBuy.status, 201);
  assert.equal((await json(premBuy)).tier, "premium");

  const elForm = new FormData();
  elForm.append("name", "Sarah Premium");
  elForm.append("engine", "elevenlabs");
  elForm.append("consentConfirmed", "true");
  elForm.append("file", makeSampleFile());
  const elRes = await app.request("/v1/learn/studio/voices/clone", {
    method: "POST",
    headers: { Authorization: `Bearer ${providerToken}` },
    body: elForm,
  });
  assert.equal(elRes.status, 201);
  const elVoiceId = (await json(elRes)).voice.id as string;
  assert.equal(elVoiceId, "el_mockElVoice123");
  assert.equal(elevenCloneCalls, 1);

  const elPreview = await app.request(`/v1/learn/studio/voices/${encodeURIComponent(elVoiceId)}/preview`, {
    method: "POST",
    headers: { Authorization: `Bearer ${providerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text: "Hello from ElevenLabs." }),
  });
  assert.equal(elPreview.status, 200);
  assert.equal(elevenSynthCalls, 1);

  // 5) GET /v1/learn/voices shows custom voices to provider, NOT to customer
  const provVoices = await json(
    await app.request("/v1/learn/voices", { headers: { Authorization: `Bearer ${providerToken}` } }),
  );
  assert.ok(provVoices.voices.some((v: any) => v.id === pocketVoiceId));
  assert.ok(provVoices.voices.some((v: any) => v.id === elVoiceId));

  const custVoices = await json(
    await app.request("/v1/learn/voices", { headers: { Authorization: `Bearer ${customerToken}` } }),
  );
  assert.ok(!custVoices.voices.some((v: any) => v.id === pocketVoiceId));
  assert.ok(!custVoices.voices.some((v: any) => v.id === elVoiceId));

  // 6) Admin is exempt from payment
  const adminEnt = await json(
    await app.request("/v1/learn/studio/voices/entitlement", {
      headers: { Authorization: `Bearer ${typeof adminToken === "string" ? adminToken : adminToken.token}` },
    }),
  );
  assert.equal(adminEnt.isAdminExempt, true);
  assert.equal(adminEnt.canCloneElevenLabs, true);

  // 7) Cleanup delete
  const delRes = await app.request(`/v1/learn/studio/voices/${encodeURIComponent(pocketVoiceId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${providerToken}` },
  });
  assert.equal(delRes.status, 200);
});

test("Simulated human walkthrough: validation, pause/resume, wallet ledger, cross-tenant isolation, error->recompile", async (t) => {
  const db = await freshDatabase();
  clearVoiceCloneMemoryForTests();
  const savedEnv = { KOKORO_RAILWAY_URL: process.env.KOKORO_RAILWAY_URL };
  process.env.KOKORO_RAILWAY_URL = "https://tts.example.test";
  const origFetch = globalThis.fetch;

  let shouldFailCompile = true;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith("/v1/voices/compile")) {
      if (shouldFailCompile) {
        return new Response(JSON.stringify({ detail: "Temporary HF cold start" }), { status: 500 });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          voice_id: "pocket-recovered",
          duration_sec: 5.2,
          profile_b64: Buffer.from("RECOVERED_PROFILE").toString("base64"),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("/v1/voices/") && init?.method === "DELETE") {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return origFetch(input, init);
  }) as typeof fetch;

  t.after(() => {
    globalThis.fetch = origFetch;
    process.env.KOKORO_RAILWAY_URL = savedEnv.KOKORO_RAILWAY_URL;
    clearVoiceCloneMemoryForTests();
  });

  await db.execute({
    sql: "INSERT OR REPLACE INTO settings (key, value) VALUES ('platform_environment', 'live')",
    args: [],
  });
  await db.execute({
    sql: "INSERT OR REPLACE INTO settings (key, value) VALUES ('learn_voice_clone_max_voices', '1')",
    args: [],
  });

  const p1Token = await addUser(db, "prov_a", "customer", { phone: "+256700000011" });
  const p2Token = await addUser(db, "prov_b", "customer", { phone: "+256700000012" });
  await db.execute({ sql: "UPDATE users SET wallet_balance = 50000 WHERE id IN ('prov_a', 'prov_b')", args: [] });
  await db.execute({
    sql: "INSERT INTO edu_schools (id, owner_id, name, slug, kind, streams, status) VALUES ('sch_a', 'prov_a', 'School A', 'school-a', 'academy', 'skills', 'active')",
    args: [],
  });
  await db.execute({
    sql: "INSERT INTO edu_schools (id, owner_id, name, slug, kind, streams, status) VALUES ('sch_b', 'prov_b', 'School B', 'school-b', 'academy', 'skills', 'active')",
    args: [],
  });

  // Buy Standard for both providers and verify exact wallet debit + ledger row for prov_a
  const buyA = await app.request("/v1/learn/studio/voices/checkout", {
    method: "POST",
    headers: { Authorization: `Bearer ${p1Token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ tier: "standard", paymentMethod: "wallet" }),
  });
  assert.equal(buyA.status, 201);
  const balRow = await db.execute({ sql: "SELECT wallet_balance FROM users WHERE id = 'prov_a'", args: [] });
  assert.equal(Number((balRow.rows[0] as any).wallet_balance), 25000);
  const ledgerRow = await db.execute({
    sql: "SELECT amount, note FROM wallet_ledger WHERE user_id = 'prov_a' ORDER BY rowid DESC LIMIT 1",
    args: [],
  });
  assert.equal(Number((ledgerRow.rows[0] as any).amount), -25000);
  assert.match(String((ledgerRow.rows[0] as any).note), /Voice Cloning/i);

  await app.request("/v1/learn/studio/voices/checkout", {
    method: "POST",
    headers: { Authorization: `Bearer ${p2Token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ tier: "standard", paymentMethod: "wallet" }),
  });

  // 1) Missing consent -> 400
  const noConsent = new FormData();
  noConsent.append("name", "No Consent Voice");
  noConsent.append("file", makeSampleFile());
  const noConsentRes = await app.request("/v1/learn/studio/voices/clone", {
    method: "POST",
    headers: { Authorization: `Bearer ${p1Token}` },
    body: noConsent,
  });
  assert.equal(noConsentRes.status, 400);
  assert.equal((await json(noConsentRes)).error, "consent_required");

  // 2) Too-short name -> 400
  const shortName = new FormData();
  shortName.append("name", "A");
  shortName.append("consentConfirmed", "true");
  shortName.append("file", makeSampleFile());
  const shortNameRes = await app.request("/v1/learn/studio/voices/clone", {
    method: "POST",
    headers: { Authorization: `Bearer ${p1Token}` },
    body: shortName,
  });
  assert.equal(shortNameRes.status, 400);
  assert.equal((await json(shortNameRes)).error, "invalid_name");

  // 3) Too-small audio -> 400
  const tinyFile = new FormData();
  tinyFile.append("name", "Tiny Audio");
  tinyFile.append("consentConfirmed", "true");
  tinyFile.append("file", makeSampleFile("tiny.wav", 100));
  const tinyRes = await app.request("/v1/learn/studio/voices/clone", {
    method: "POST",
    headers: { Authorization: `Bearer ${p1Token}` },
    body: tinyFile,
  });
  assert.equal(tinyRes.status, 400);
  assert.equal((await json(tinyRes)).error, "invalid_audio_size");

  // 4) Compile fails -> saved as status='error' -> recompile succeeds -> status='compiled'
  const failForm = new FormData();
  failForm.append("name", "Recoverable Voice");
  failForm.append("consentConfirmed", "true");
  failForm.append("file", makeSampleFile());
  const failRes = await app.request("/v1/learn/studio/voices/clone", {
    method: "POST",
    headers: { Authorization: `Bearer ${p1Token}` },
    body: failForm,
  });
  assert.equal(failRes.status, 502);
  const failedVoice = (await json(failRes)).voice;
  assert.equal(failedVoice.status, "error");

  shouldFailCompile = false;
  const recompileRes = await app.request(`/v1/learn/studio/voices/${encodeURIComponent(failedVoice.id)}/recompile`, {
    method: "POST",
    headers: { Authorization: `Bearer ${p1Token}` },
  });
  assert.equal(recompileRes.status, 200);
  assert.equal((await json(recompileRes)).voice.status, "compiled");

  // 5) Max voice slot cap (set to 1) blocks second voice with 409
  const extraForm = new FormData();
  extraForm.append("name", "Second Voice");
  extraForm.append("consentConfirmed", "true");
  extraForm.append("file", makeSampleFile());
  const capRes = await app.request("/v1/learn/studio/voices/clone", {
    method: "POST",
    headers: { Authorization: `Bearer ${p1Token}` },
    body: extraForm,
  });
  assert.equal(capRes.status, 409);
  assert.equal((await json(capRes)).error, "voice_limit_reached");

  // 6) Pause voice -> hidden from GET /v1/learn/voices; enable -> visible again
  await app.request(`/v1/learn/studio/voices/${encodeURIComponent(failedVoice.id)}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${p1Token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ isActive: false }),
  });
  const pausedList = await json(
    await app.request("/v1/learn/voices", { headers: { Authorization: `Bearer ${p1Token}` } }),
  );
  assert.ok(!pausedList.voices.some((v: any) => v.id === failedVoice.id));

  await app.request(`/v1/learn/studio/voices/${encodeURIComponent(failedVoice.id)}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${p1Token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ isActive: true }),
  });
  const activeList = await json(
    await app.request("/v1/learn/voices", { headers: { Authorization: `Bearer ${p1Token}` } }),
  );
  assert.ok(activeList.voices.some((v: any) => v.id === failedVoice.id));

  // 7) Cross-tenant isolation: prov_b CANNOT sample, patch, or delete prov_a's voice
  assert.equal(
    (
      await app.request(`/v1/learn/studio/voices/${encodeURIComponent(failedVoice.id)}/sample`, {
        headers: { Authorization: `Bearer ${p2Token}` },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await app.request(`/v1/learn/studio/voices/${encodeURIComponent(failedVoice.id)}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${p2Token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Hijacked" }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await app.request(`/v1/learn/studio/voices/${encodeURIComponent(failedVoice.id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${p2Token}` },
      })
    ).status,
    403,
  );
});
