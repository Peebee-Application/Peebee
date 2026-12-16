import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import app from "../app.js";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { setR2Binding, type R2Bucket } from "../storage/r2.js";
import { DOCUMENT_FIELD_NAMES, resetCvSchemaCache } from "./customer-view.js";
import { billIsRecent } from "./cv.js";
import { signDocumentPath, verifyDocumentToken } from "./hire-files.js";
import { resetModerationCache } from "./moderation.js";
import { resetTalentSchemaCache } from "./service.js";
import { setTalentSettings } from "./settings.js";

process.env.JWT_SECRET = "hire-cv-test-only-secret";

type Json = Record<string, any>;
const ROLE = "thr_childcare-and-elder-care__nanny-babysitter";
const NIN = "CF12345678ABCD";
const REFEREE_PHONE = "0772123456";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2, 3, 4, 5]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 10, 1, 2, 3]);
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

function bindDatabase(client: Client) {
  const prepare = (sql: string) => ({
    sql,
    args: [] as unknown[],
    bind(...args: unknown[]) {
      this.args = args;
      return this;
    },
    async all() {
      const result = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return { results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } };
    },
  });
  setD1Binding({
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      const results = await client.batch(statements.map(({ sql, args }) => ({ sql, args: args as InArgs })), "write");
      return results.map((result) => ({ results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } }));
    },
  } as unknown as D1Database);
}

function memoryBucket() {
  const files = new Map<string, { bytes: Uint8Array; type?: string }>();
  const bucket: R2Bucket = {
    async put(key, value, options) {
      const bytes = value instanceof Uint8Array ? value : value instanceof ArrayBuffer ? new Uint8Array(value) : new TextEncoder().encode(String(value));
      files.set(key, { bytes, type: options?.httpMetadata?.contentType });
    },
    async get(key) {
      const f = files.get(key);
      return f ? { body: new Response(f.bytes as unknown as BodyInit).body as ReadableStream, httpMetadata: { contentType: f.type }, size: f.bytes.byteLength } : null;
    },
    async delete(key) {
      files.delete(key);
    },
  };
  return { bucket, files };
}

async function setup(opts: { approval?: "review" | "auto" } = {}) {
  resetSchemaCache();
  resetTalentSchemaCache();
  resetModerationCache();
  resetCvSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);
  const store = memoryBucket();
  setR2Binding(store.bucket);
  await setTalentSettings({ enabled: true, workerApproval: opts.approval ?? "review", freeAccess: true, postsPerHour: 100, trialDays: 0 });

  let n = 0;
  const mkUser = async (id: string, o: { role?: "customer" | "admin"; adminRole?: string; name?: string } = {}) => {
    n += 1;
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, role, password_hash, wallet_balance, admin_role) VALUES (?, ?, ?, ?, 'x', 0, ?)",
      args: [id, `+25670020${String(n).padStart(4, "0")}`, o.name ?? `User ${id}`, o.role ?? "customer", o.role === "admin" ? o.adminRole ?? "super_admin" : null],
    });
    return signToken({ sub: id, role: o.role ?? "customer" });
  };
  const call = async (path: string, o: { method?: string; token?: string; body?: unknown; form?: FormData } = {}) => {
    const res = await app.request(path.startsWith("/v1/") ? path : `/v1/talent${path}`, {
      method: o.method ?? (o.body !== undefined || o.form ? "POST" : "GET"),
      headers: { ...(o.form ? {} : { "Content-Type": "application/json" }), ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}) },
      body: o.form ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined),
    });
    const text = await res.text();
    let json: Json = {};
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    return { status: res.status, json, text };
  };
  const form = (fields: Record<string, string>, files: Record<string, Uint8Array> = {}) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    for (const [k, v] of Object.entries(files)) f.set(k, new File([v as unknown as BlobPart], `${k}.bin`, { type: "application/octet-stream" }));
    return f;
  };
  const superAdmin = await mkUser("super_t", { role: "admin", adminRole: "super_admin", name: "Sharon Super" });
  const opsAdmin = await mkUser("ops_t", { role: "admin", adminRole: "operations_manager", name: "Olive Ops" });

  /** A Hire worker with a full CV and every required document submitted (pending). */
  const mkHireWorker = async (id: string) => {
    const token = await mkUser(id, { name: `Grace ${id}` });
    assert.equal((await call("/profile", { method: "PUT", token, body: { headline: "Nanny and childminder", bio: "I look after children in the home.", categoryIds: [ROLE], area: "Ntinda", lat: 0.35, lng: 32.61, rateType: "week", rateUgx: 200000 } })).status, 200);
    assert.equal((await call("/profile/roles", { method: "PUT", token, body: { roleIds: [ROLE] } })).status, 200);
    assert.equal((await call("/profile/experience", { token, body: { title: "Nanny", organization: "A family home in Ntinda", startDate: "2022-01", current: true } })).status, 201);
    assert.equal((await call("/profile/education", { token, body: { school: "Kyambogo University", qualification: "Diploma in Early Childhood" } })).status, 201);
    const up = await call("/profile/media", { token, form: form({}, { file: JPEG }) });
    assert.equal(up.status, 201, up.text);
    assert.equal((await call("/profile/portfolio", { token, body: { kind: "photo", mediaKey: up.json.key, title: "Play corner" } })).status, 201);
    assert.equal((await call("/profile/photo", { method: "PUT", token, body: { photoKey: up.json.key } })).status, 200);
    const docs: [string, Record<string, string>, Record<string, Uint8Array>][] = [
      ["lc1_letter", {}, { file: PDF }],
      ["national_id", { nin: NIN }, { file: JPEG, back: JPEG }],
      ["referee", { refereeName: "Joseph Mukasa", refereePhone: REFEREE_PHONE, refereeRelationship: "LC1 chairman" }, {}],
      ["residence", { residenceType: "utility_bill", issuedOn: daysAgo(20) }, { file: JPEG }],
    ];
    for (const [kind, fields, files] of docs) {
      const r = await call(`/profile/documents/${kind}`, { token, form: form(fields, files) });
      assert.equal(r.status, 200, `${kind}: ${r.text}`);
    }
    assert.equal((await call("/profile/submit", { token, body: {} })).status, 200);
    return token;
  };
  const docIds = async (userId: string) => (await client.execute({ sql: "SELECT id, kind FROM talent_documents WHERE user_id = ?", args: [userId] })).rows.map((r) => ({ id: String(r.id), kind: String(r.kind) }));
  const approveAllDocs = async (userId: string, token = superAdmin) => {
    for (const d of await docIds(userId)) assert.equal((await call(`/admin/workers/${userId}/documents/${d.id}/approve`, { token, body: {} })).status, 200);
  };
  return { client, call, form, mkUser, mkHireWorker, superAdmin, opsAdmin, docIds, approveAllDocs, store };
}

/** Every key at every depth of a JSON value. */
function allKeys(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => allKeys(v, out));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) { out.add(k); allKeys(v, out); }
  return out;
}

test("hire cv: the catalogue seeds 21 categories and 172 roles", async () => {
  const { call, mkUser } = await setup();
  const token = await mkUser("cat_viewer");
  const res = await call("/hire/catalogue", { token });
  assert.equal(res.status, 200);
  assert.equal(res.json.categories.length, 21);
  assert.equal(res.json.categories.reduce((a: number, c: Json) => a + c.roles.length, 0), 172);
});

test("hire cv: customer worker payloads never contain verification documents", async () => {
  const { call, mkUser, mkHireWorker, approveAllDocs, superAdmin } = await setup();
  await mkHireWorker("w_doc");
  await approveAllDocs("w_doc");
  assert.equal((await call("/admin/workers/w_doc/approve", { token: superAdmin, body: {} })).status, 200);
  const customer = await mkUser("cust_doc");

  const one = await call("/workers/w_doc", { token: customer });
  const list = await call(`/workers?lat=0.35&lng=32.61`, { token: customer });
  assert.equal(one.status, 200, one.text);
  assert.equal(list.status, 200, list.text);
  assert.ok(list.json.workers.some((w: Json) => w.id === "w_doc"), "the approved worker is listed");

  for (const [label, res] of [["profile", one], ["search", list]] as const) {
    const keys = allKeys(res.json);
    for (const field of DOCUMENT_FIELD_NAMES) assert.equal(keys.has(field), false, `${label} must not contain "${field}"`);
    // Values too: no NIN, referee phone, private file prefix or signed file address.
    for (const secret of [NIN, REFEREE_PHONE, "Joseph Mukasa", "LC1 chairman", "talent-docs/", "/public/talent-file/"]) {
      assert.equal(res.text.includes(secret), false, `${label} must not contain ${secret}`);
    }
  }
  // What customers do get: the CV and a Verified flag.
  const w = one.json.worker;
  assert.equal(w.verified, true);
  assert.equal(w.rateType, "week");
  assert.equal(w.experience.length, 1);
  assert.equal(w.education.length, 1);
  assert.equal(w.portfolio[0].kind, "photo");
  assert.match(w.photoUrl, /^\/v1\/public\/media\/talent-media\//);
});

test("hire cv: approval is blocked until documents are approved; only Super Admin can override, with a reason", async () => {
  const { call, client, mkHireWorker, approveAllDocs, superAdmin, opsAdmin } = await setup();
  await mkHireWorker("w_gate");

  const ops = await call("/admin/workers/w_gate/approve", { token: opsAdmin, body: {} });
  assert.equal(ops.status, 403);
  assert.equal(ops.json.error, "documents_incomplete");
  // Calling the API directly with an override does not help a non-Super Admin.
  assert.equal((await call("/admin/workers/w_gate/approve", { token: opsAdmin, body: { override: true, reason: "I know this person well" } })).status, 403);
  assert.equal((await call("/admin/workers/w_gate/reinstate", { token: opsAdmin, body: { override: true, reason: "I know this person well" } })).status, 403);

  // A Super Admin must ask for the override and give a reason.
  assert.equal((await call("/admin/workers/w_gate/approve", { token: superAdmin, body: {} })).status, 409);
  assert.equal((await call("/admin/workers/w_gate/approve", { token: superAdmin, body: { override: true } })).status, 409);
  assert.equal((await call("/admin/workers/w_gate/approve", { token: superAdmin, body: { override: true, reason: "no" } })).status, 409);
  assert.equal((await client.execute("SELECT status FROM talent_profiles WHERE user_id = 'w_gate'")).rows[0].status, "pending");

  const ok = await call("/admin/workers/w_gate/approve", { token: superAdmin, body: { override: true, reason: "Known to the Kampala team, documents arriving Monday" } });
  assert.equal(ok.status, 200, ok.text);
  const p = (await client.execute("SELECT status, approved_override, override_by, override_reason FROM talent_profiles WHERE user_id = 'w_gate'")).rows[0];
  assert.equal(p.status, "approved");
  assert.equal(Number(p.approved_override), 1);
  assert.equal(p.override_by, "super_t");
  const log = (await client.execute("SELECT actor_id, actor_role, action, after_json FROM admin_activity_log WHERE action = 'talent.worker.approve_override'")).rows[0];
  assert.ok(log, "override is logged");
  assert.equal(log.actor_id, "super_t");
  assert.match(String(log.after_json), /documents arriving Monday/);

  // An override lists the worker but does not make them Verified.
  const customerView = await call("/workers/w_gate", { token: superAdmin });
  assert.equal(customerView.json.worker.verified, false);

  // Once every document is approved, any admin with talent.manage can approve.
  await mkHireWorker("w_ready");
  await approveAllDocs("w_ready", opsAdmin);
  assert.equal((await call("/admin/workers/w_ready/approve", { token: opsAdmin, body: {} })).status, 200);
  const docLog = (await client.execute("SELECT COUNT(*) AS n FROM admin_activity_log WHERE action = 'talent.document.approve'")).rows[0];
  assert.equal(Number(docLog.n), 4);
});

test("hire cv: auto-approval never lists a worker whose documents are not approved", async () => {
  const { call, client, mkHireWorker, mkUser } = await setup({ approval: "auto" });
  await mkHireWorker("w_auto");
  assert.equal((await client.execute("SELECT status FROM talent_profiles WHERE user_id = 'w_auto'")).rows[0].status, "pending");
  assert.equal((await call("/workers/w_auto", { token: await mkUser("cust_auto") })).status, 404);
});

test("hire cv: documents are private, signed per viewer and short-lived", async () => {
  const { call, mkHireWorker, mkUser, superAdmin } = await setup();
  const worker = await mkHireWorker("w_priv");
  const mine = await call("/profile/documents", { token: worker });
  const id = mine.json.documents.find((d: Json) => d.kind === "national_id");
  assert.equal(id.nin, NIN);
  assert.match(id.fileUrl, /^\/v1\/public\/talent-file\//);
  assert.equal((await call(id.fileUrl)).status, 200, "the owner's signed address works");

  // Change actual signature bits; terminal base64url padding bits can decode identically.
  const signatureStart = id.fileUrl.lastIndexOf(".") + 1;
  assert.ok(signatureStart > id.fileUrl.lastIndexOf("/"));
  const ch = id.fileUrl[signatureStart];
  const tampered = id.fileUrl.slice(0, signatureStart) + (ch === "A" ? "B" : "A") + id.fileUrl.slice(signatureStart + 1);
  assert.equal((await call(tampered)).status, 404);

  const key = String((await call("/admin/workers/w_priv/review", { token: superAdmin })).json.documents[0].fileUrl);
  assert.match(key, /talent-file/);

  // Private files are never on the public media route.
  assert.equal((await call("/v1/public/media/talent-docs/w_priv/x.jpg")).status, 404);
  const expired = await signDocumentPath("talent-docs/w_priv/x.jpg", "w_priv", 60, Date.now() - 3_600_000);
  assert.equal(await verifyDocumentToken(expired.split("/").pop()!), null);

  // A customer cannot read the review data or the documents endpoint of someone else.
  const customer = await mkUser("cust_priv");
  assert.equal((await call("/admin/workers/w_priv/review", { token: customer })).status, 403);
  const theirs = await call("/profile/documents", { token: customer });
  assert.ok(theirs.json.documents.every((d: Json) => d.status === "missing"));
});

test("hire cv: bills and rent receipts must be from the last 3 months; referee needs name, phone and relationship", async () => {
  const { call, form, mkUser } = await setup();
  const token = await mkUser("w_rules");
  await call("/profile/roles", { method: "PUT", token, body: { roleIds: [ROLE] } });
  const old = await call("/profile/documents/residence", { token, form: form({ residenceType: "rental", issuedOn: daysAgo(120) }, { file: JPEG }) });
  assert.equal(old.status, 400);
  assert.equal(old.json.error, "too_old");
  assert.equal((await call("/profile/documents/residence", { token, form: form({ residenceType: "host_letter" }, { file: JPEG }) })).status, 200, "a host letter needs no date");
  assert.equal((await call("/profile/documents/referee", { token, form: form({ refereeName: "Joseph Mukasa", refereePhone: REFEREE_PHONE }) })).status, 400);
  assert.equal((await call("/profile/documents/national_id", { token, form: form({ nin: "123" }, { file: JPEG, back: JPEG }) })).status, 400);
  assert.equal((await call("/profile/documents/lc1_letter", { token, form: form({}, { file: new Uint8Array([1, 2, 3, 4]) }) })).status, 400, "unknown file types are refused");
  assert.equal(billIsRecent(today()), true);
  assert.equal(billIsRecent(daysAgo(100)), false);
  const gaps = await call("/profile/submit", { token, body: {} });
  assert.equal(gaps.status, 409);
  assert.deepEqual(gaps.json.gaps.sort(), ["education_or_experience", "lc1_letter", "national_id", "referee"].sort());
});

test("hire cv: a National ID given for riding can be reused, and still goes to staff for review", async () => {
  const { call, client, mkUser, store } = await setup();
  const token = await mkUser("w_reuse");
  await client.execute("INSERT INTO riders (user_id, national_id_key) VALUES ('w_reuse', 'riders/w_reuse/national-id.jpg')").catch(async () => {
    // riders has required columns in some schemas; fall back to the minimum.
    await client.execute("INSERT INTO riders (user_id, first_name, last_name, national_id_key) VALUES ('w_reuse', 'G', 'A', 'riders/w_reuse/national-id.jpg')");
  });
  await store.bucket.put("riders/w_reuse/national-id.jpg", JPEG, { httpMetadata: { contentType: "image/jpeg" } });
  await call("/profile/roles", { method: "PUT", token, body: { roleIds: [ROLE] } });
  const list = await call("/profile/documents", { token });
  assert.ok(list.json.reusable.some((r: Json) => r.source === "rider" && r.kind === "national_id"));
  assert.equal(JSON.stringify(list.json.reusable).includes("riders/"), false, "no file keys are shown");
  const r = await call("/profile/documents/national_id/reuse", { token, body: { source: "rider", nin: NIN } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.document.status, "pending");
  assert.equal(r.json.document.reusedFrom, "rider");
});
