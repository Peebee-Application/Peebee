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
import { resetStudioCache } from "./studio.js";
import { setLearnSettings } from "./settings.js";

process.env.JWT_SECRET = "availability-test-only-secret";

type Json = Record<string, any>;

function bind(client: Client) {
  const prepare = (sql: string) => ({
    sql, args: [] as unknown[],
    bind(...args: unknown[]) { this.args = args; return this; },
    async all() {
      const r = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) } };
    },
  });
  setD1Binding({ prepare, async batch(st: { all(): Promise<unknown> }[]) { const o = []; for (const s of st) o.push(await s.all()); return o; } } as unknown as D1Database);
}

async function setup(skip: string[] = []) {
  resetSchemaCache();
  resetStudioCache();
  const client = createClient({ url: "file::memory:" });
  const dir = join(process.cwd(), "src/db/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    if (skip.some((s) => f.startsWith(s))) continue;
    for (const sql of splitSqlStatements(readFileSync(join(dir, f), "utf8"))) await client.execute(sql);
  }
  bind(client);
  await setLearnSettings({ createsPerHour: 1000 });
  let n = 0;
  const mk = async (id: string) => {
    n += 1;
    await client.execute({ sql: "INSERT INTO users (id, phone, name, role, password_hash) VALUES (?, ?, ?, 'customer', 'x')", args: [id, `+25677000${String(n).padStart(4, "0")}`, id] });
    return signToken({ sub: id, role: "customer" });
  };
  const call = async (path: string, o: { method?: string; token?: string; body?: unknown } = {}) => {
    const res = await app.request(`/v1/education${path}`, { method: o.method ?? (o.body !== undefined ? "POST" : "GET"), headers: { "Content-Type": "application/json", ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}) }, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Json };
  };
  return { client, mk, call };
}

async function publishedCourse(call: Awaited<ReturnType<typeof setup>>["call"], owner: string) {
  const school = (await call("/studio/schools", { token: owner, body: { name: "Hilltop School", kind: "school", streams: ["foundations"] } })).json.school;
  const cls = (await call(`/studio/schools/${school.id}/classes`, { token: owner, body: { stream: "foundations", name: "P4", framework: "uganda_primary" } })).json.class;
  const course = (await call(`/studio/classes/${cls.id}/courses`, { token: owner, body: { title: "Fractions", priceUgx: 0 } })).json.course;
  const mod = (await call(`/studio/courses/${course.id}/modules`, { token: owner, body: { title: "Unit 1" } })).json.module;
  await call(`/studio/modules/${mod.id}/lessons`, { token: owner, body: { title: "Intro lesson" } });
  const pub = await call(`/studio/courses/${course.id}`, { method: "PATCH", token: owner, body: { status: "published" } });
  assert.equal(pub.status, 200, JSON.stringify(pub.json));
  return { school, course };
}

test("learn availability: Online / Offline is about chat and live lessons, never enrolment or pre-recorded courses", async () => {
  const { mk, call } = await setup();
  const owner = await mk("owner_a");
  const early = await mk("early_a");
  const late = await mk("late_a");
  const { school, course } = await publishedCourse(call, owner);

  const start = await call("/studio/availability", { token: owner });
  assert.equal(start.json.online, true);
  assert.equal(start.json.acceptingEnrolment, true);
  assert.equal((await call(`/learn/courses/${course.id}/enroll`, { token: early, body: {} })).status, 200);

  const off = await call("/studio/availability", { method: "PUT", token: owner, body: { online: false } });
  assert.equal(off.status, 200, JSON.stringify(off.json));
  assert.equal(off.json.online, false);
  assert.equal(off.json.acceptingEnrolment, true, "going offline leaves Accepting enrolment alone");

  // New students can still enrol in a pre-recorded course while the school is offline.
  assert.equal((await call(`/learn/courses/${course.id}/enroll`, { token: late, body: {} })).status, 200);
  const cat = await call("/catalog/courses");
  assert.ok(JSON.stringify(cat.json).includes(course.id), "the pre-recorded course stays in the catalogue while offline");
  // Enrolled students keep access to their pre-recorded course.
  assert.equal((await call(`/learn/courses/${course.id}`, { token: early })).status, 200);

  // Live lessons can't be started while offline.
  const live = await call("/classroom/sessions", { token: owner, body: { title: "Live", schoolId: school.id, autoCues: false } });
  assert.equal(live.status, 409, JSON.stringify(live.json));
  assert.equal(live.json.error, "offline");

  // Learners see the school as unavailable to chat, but can still leave a message.
  const chatOff = await call(`/messages/schools/${school.id}`, { token: late });
  assert.equal(chatOff.json.availableToChat, false, JSON.stringify(chatOff.json));
  assert.equal((await call(`/messages/schools/${school.id}`, { token: late, body: { body: "Hello?" } })).status, 201);

  const on = await call("/studio/availability", { method: "PUT", token: owner, body: { online: true } });
  assert.equal(on.json.online, true);
  assert.equal((await call(`/messages/schools/${school.id}`, { token: late })).json.availableToChat, true);
  assert.equal((await call("/classroom/sessions", { token: owner, body: { title: "Live", schoolId: school.id, autoCues: false } })).status, 201);
});

test("learn availability: choose one school without changing its enrolment or ending an existing classroom", async () => {
  const { mk, call } = await setup();
  const owner = await mk("two_school_owner");
  const learner = await mk("two_school_learner");
  const { school } = await publishedCourse(call, owner);
  const secondary = (await call("/studio/schools", { token: owner, body: { name: "Second fictional school", kind: "school", streams: ["foundations"] } })).json.school;
  const session = await call("/classroom/sessions", { token: owner, body: { title: "Existing live room", schoolId: school.id, autoCues: false } });
  assert.equal(session.status, 201, JSON.stringify(session.json));
  const generic = await call("/studio/availability", { method: "PUT", token: owner, body: { online: false } });
  assert.equal(generic.json.error, "school_choice_required");
  const individual = await call("/studio/availability", { method: "PUT", token: owner, body: { online: false, schoolId: school.id } });
  assert.equal(individual.status, 200, JSON.stringify(individual.json));
  assert.equal(individual.json.online, true, "the other school is still online");
  assert.equal(individual.json.acceptingEnrolment, true);
  assert.equal((await call(`/messages/schools/${school.id}`, { token: learner })).json.availableToChat, false);
  assert.equal((await call(`/messages/schools/${secondary.id}`, { token: learner })).json.availableToChat, true);
  assert.equal((await call(`/classroom/sessions/${session.json.session.id}`, { token: owner })).status, 200);
});

test("learn enrolment: Accepting enrolment is a separate switch that only stops new students", async () => {
  const { mk, call } = await setup();
  const owner = await mk("owner_b");
  const other = await mk("other_b");
  const early = await mk("early_b");
  const late = await mk("late_b");
  const { school, course } = await publishedCourse(call, owner);
  const otherSchool = (await call("/studio/schools", { token: other, body: { name: "Other", kind: "school", streams: ["foundations"] } })).json.school;
  assert.equal((await call(`/learn/courses/${course.id}/enroll`, { token: early, body: {} })).status, 200);

  const closed = await call("/studio/enrolment", { method: "PUT", token: owner, body: { accepting: false, schoolId: school.id } });
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  assert.equal(closed.json.schools[0].acceptingEnrolment, false);
  assert.equal((await call("/studio/availability", { token: owner })).json.online, true, "closing enrolment leaves Online / Offline alone");

  const refused = await call(`/learn/courses/${course.id}/enroll`, { token: late, body: {} });
  assert.equal(refused.status, 409);
  assert.equal(refused.json.error, "not_accepting");
  assert.equal((await call(`/learn/courses/${course.id}`, { token: early })).status, 200, "current students keep their course");

  // Only the owner can change a school's enrolment switch.
  assert.equal((await call("/studio/enrolment", { method: "PUT", token: other, body: { accepting: false, schoolId: school.id } })).status, 404);
  assert.equal((await call("/studio/enrolment", { token: other })).json.schools[0].id, otherSchool.id);

  // Going offline and back does not reopen or close enrolment.
  await call("/studio/availability", { method: "PUT", token: owner, body: { online: false } });
  await call("/studio/availability", { method: "PUT", token: owner, body: { online: true } });
  assert.equal((await call("/studio/enrolment", { token: owner })).json.schools[0].acceptingEnrolment, false);

  assert.equal((await call("/studio/enrolment", { method: "PUT", token: owner, body: { accepting: true, schoolId: school.id } })).status, 200);
  assert.equal((await call(`/learn/courses/${course.id}/enroll`, { token: late, body: {} })).status, 200);
});

test("learn availability: before migration 0196 the school is online and accepting, and going offline says it isn't available yet", async () => {
  const { mk, call } = await setup(["0196_"]);
  const owner = await mk("owner_c");
  const learner = await mk("learner_c");
  const { school, course } = await publishedCourse(call, owner);
  const state = await call("/studio/availability", { token: owner });
  assert.equal(state.json.online, true);
  assert.equal(state.json.ready, false);
  assert.equal((await call("/studio/availability", { method: "PUT", token: owner, body: { online: false } })).status, 503);
  assert.equal((await call("/studio/enrolment", { method: "PUT", token: owner, body: { accepting: false } })).status, 503);
  assert.equal((await call(`/messages/schools/${school.id}`, { token: learner })).json.availableToChat, true);
  assert.equal((await call(`/learn/courses/${course.id}/enroll`, { token: learner, body: {} })).status, 200);
});
