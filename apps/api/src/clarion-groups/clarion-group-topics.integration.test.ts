import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache } from "../lib/settings.js";
import { saveChannelsConfig } from "../channels/settings.js";
import { clarionGroupsRoutes } from "./routes.js";
import { setR2Binding, type R2Bucket } from "../storage/r2.js";

const TOPICS_MIGRATION = "0381_clarion_group_topics.sql";

test("Group topics: migration backfill, leader controls, posting rules, unread, mute, reorder and privacy", async () => {
  process.env.JWT_SECRET = "synthetic-topics-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  const run = async (file: string) => { for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) await client.execute(sql); };
  // Everything except the topics migration first, so the pre-migration fallback and the backfill are both exercised.
  for (const file of readdirSync(folder).filter(f => f.endsWith(".sql") && f !== TOPICS_MIGRATION).sort()) await run(file);
  setD1Binding({
    prepare(sql: string) { return { bind(...args: unknown[]) { return { sql, args, async all() {
      const r = await client.execute({ sql, args: args as InArgs });
      return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: 0 } };
    } }; } }; },
    async batch(statements: { sql: string; args: InArgs }[]) {
      const rows = await client.batch(statements, "write");
      return rows.map(r => ({ results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: 0 } }));
    },
  } as unknown as D1Database);
  resetSchemaCache(); invalidateSettingsCache();
  await client.execute("INSERT INTO users(id,phone,name,password_hash,role) VALUES ('owner','+256700000101','Owner','h','customer'),('free1','+256700000102','Free One','h','customer'),('free2','+256700000103','Free Two','h','customer'),('other','+256700000104','Other','h','customer')");
  const tokens: Record<string, string> = {};
  for (const user of ["owner", "free1", "free2", "other"]) tokens[user] = await signToken({ sub: user, role: "customer" });
  const app = new Hono().route("/v1", clarionGroupsRoutes);
  const call = (path: string, method = "GET", user?: string, body?: unknown) => app.request("/v1" + path, {
    method, headers: { ...(user ? { Authorization: `Bearer ${tokens[user]}` } : {}), "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = async (res: Response) => { const text = await res.text(); assert.ok(!/\+2567/.test(text), "responses never carry phone numbers"); return JSON.parse(text); };
  type T = { id: string; title: string; isGeneral: boolean; isPinned: boolean; unread: number; muted: boolean; canPost: boolean; isClosed: boolean; lastMessage: { body: string; mine: boolean } | null };
  const topics = async (user: string): Promise<T[]> => (await json(await call(path + "/topics", "GET", user))).topics;
  let path = "";
  try {
    await saveChannelsConfig({ groups: { enabled: true, allowedAdmissions: ["open", "approval", "private"] } });
    const created = await call("/clarion/groups", "POST", "owner", { name: "Synthetic topic growers", admission: "open", publishRole: "owner" });
    assert.equal(created.status, 201);
    const groupId = (await created.json()).id as string;
    path = `/clarion/groups/${groupId}`;
    assert.equal((await call(path + "/join", "POST", "free1")).status, 200);
    assert.equal((await call(path + "/join", "POST", "free2")).status, 200);
    assert.equal((await call(path + "/messages", "POST", "free1", { body: "Before topics" })).status, 201);
    assert.equal((await call(path + "/topics", "GET", "free1")).status, 503, "topics wait for migration 0381");

    await run(TOPICS_MIGRATION); resetSchemaCache();
    const general = (await client.execute({ sql: "SELECT id,is_general,is_pinned FROM clarion_group_topics WHERE group_id=?", args: [groupId] })).rows;
    assert.equal(general.length, 1, "backfill creates one General topic");
    assert.equal((await client.execute("SELECT COUNT(*) AS n FROM clarion_group_messages WHERE topic_id IS NULL")).rows[0].n, 0, "backfill files old messages under General");

    assert.equal((await call(path + "/topics", "GET")).status, 401);
    assert.equal((await call(path + "/topics", "GET", "other")).status, 404, "non-members cannot see topics");
    let list = await topics("free2");
    assert.equal(list[0].title, "General"); assert.ok(list[0].isGeneral && list[0].isPinned);
    assert.equal(list[0].lastMessage?.body, "Before topics");
    assert.equal(list[0].unread, 1);
    assert.equal((await topics("free1"))[0].unread, 0, "own messages are never unread");

    // Leaders manage topics; members cannot.
    assert.equal((await call(path + "/topics", "POST", "free1", { title: "Mine" })).status, 403);
    assert.equal((await call(path + "/topics", "POST", "owner", { title: "   " })).status, 400);
    assert.equal((await call(path + "/topics", "POST", "owner", { title: "Market", icon: "rocket" })).status, 400, "icon must be a known key");
    const market = (await json(await call(path + "/topics", "POST", "owner", { title: "  Market ", icon: "market" }))).id as string;
    assert.equal((await call(path + "/topics", "POST", "owner", { title: "market" })).status, 409, "names are unique per group");
    const notices = (await json(await call(path + "/topics", "POST", "owner", { title: "Notices", icon: "notice", colour: "red", posting: "leaders" }))).id as string;

    // Posting rules.
    assert.equal((await call(path + "/topics/" + market + "/messages", "POST", "free1", { body: "Maize at 1,200 a kilo" })).status, 201);
    const noticeByMember = await call(path + "/topics/" + notices + "/messages", "POST", "free1", { body: "Can I post?" });
    assert.equal(noticeByMember.status, 403); assert.equal((await noticeByMember.json()).error, "leaders_only");
    assert.equal((await call(path + "/topics/" + notices + "/messages", "POST", "owner", { body: "Meeting on Friday" })).status, 201);
    assert.equal((await call(path + "/topics/" + market + "/messages", "POST", "other", { body: "Intruder" })).status, 404);
    assert.equal((await call(path + "/topics/nope_topic/messages", "POST", "free1", { body: "Lost" })).status, 404);
    const retry = { body: "Retry-safe", requestId: "topic_req_123456" };
    const [a, b] = await Promise.all([call(path + "/topics/" + market + "/messages", "POST", "free1", retry), call(path + "/topics/" + market + "/messages", "POST", "free1", retry)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 201], "requestId makes a retry land once");
    list = await topics("free2");
    const byTitle = (t: string) => list.find(x => x.title === t)!;
    assert.equal(byTitle("Market").unread, 2); assert.equal(byTitle("Notices").unread, 1);
    assert.equal(byTitle("Notices").canPost, false); assert.equal(byTitle("Market").canPost, true);
    assert.equal((await topics("owner")).find(x => x.title === "Notices")!.canPost, true);

    // Thread paging and read position.
    for (const body of ["one", "two", "three"]) assert.equal((await call(path + "/topics/" + market + "/messages", "POST", "free1", { body })).status, 201);
    const page1 = await json(await call(path + "/topics/" + market + "/messages?limit=2", "GET", "free2"));
    assert.equal(page1.messages.length, 2); assert.equal(page1.hasMore, true); assert.equal(page1.topic.title, "Market");
    const page2 = await json(await call(path + "/topics/" + market + "/messages?limit=50&before=" + page1.messages[0].id, "GET", "free2"));
    assert.equal(page2.messages.length, 3); assert.equal(page2.hasMore, false);
    assert.ok(!page2.messages.some((m: { id: string }) => page1.messages.some((n: { id: string }) => n.id === m.id)), "pages never overlap");
    const newest = page1.messages[page1.messages.length - 1].id;
    assert.equal((await call(path + "/topics/" + market + "/read", "POST", "free2", { messageId: newest })).status, 200);
    assert.equal((await topics("free2")).find(x => x.title === "Market")!.unread, 0);
    assert.equal((await call(path + "/topics/" + market + "/read", "POST", "free2", { messageId: page2.messages[0].id })).status, 200);
    assert.equal((await topics("free2")).find(x => x.title === "Market")!.unread, 0, "read position never moves backwards");
    assert.equal((await call(path + "/topics/" + notices + "/read", "POST", "free2", { messageId: newest })).status, 404, "message must belong to the topic");

    // Mute.
    assert.equal((await call(path + "/topics/" + market + "/mute", "POST", "free2", { muted: true })).status, 200);
    assert.equal((await topics("free2")).find(x => x.title === "Market")!.muted, true);
    assert.equal((await topics("free1")).find(x => x.title === "Market")!.muted, false, "mute is per member");

    // Close and reopen.
    assert.equal((await call(path + "/topics/" + market, "POST", "free1", { isClosed: true })).status, 403);
    assert.equal((await call(path + "/topics/" + market, "POST", "owner", { isClosed: true })).status, 200);
    assert.equal((await (await call(path + "/topics/" + market + "/messages", "POST", "free1", { body: "Closed?" })).json()).error, "topic_closed");
    assert.equal((await call(path + "/topics/" + market + "/messages", "POST", "owner", { body: "Leaders may still post" })).status, 201);
    assert.equal((await call(path + "/topics/" + market, "POST", "owner", { isClosed: false, title: "Prices" })).status, 200);
    assert.equal((await topics("free1")).find(x => x.id === market)!.title, "Prices");
    assert.equal((await call(path + "/topics/" + market, "POST", "owner", {})).status, 400);

    // General is protected.
    const generalId = String(general[0].id);
    assert.equal((await call(path + "/topics/" + generalId, "POST", "owner", { isClosed: true })).status, 400);
    assert.equal((await call(path + "/topics/" + generalId + "/delete", "POST", "owner")).status, 400);

    // Reorder.
    assert.equal((await call(path + "/topics/reorder", "POST", "free1", { topicIds: [notices, market] })).status, 403);
    assert.equal((await call(path + "/topics/reorder", "POST", "owner", { topicIds: [notices, notices] })).status, 400);
    assert.equal((await call(path + "/topics/reorder", "POST", "owner", { topicIds: [notices, market] })).status, 200);
    assert.deepEqual((await topics("free1")).map(t => t.id), [generalId, notices, market], "pinned General first, then leader order");

    // The old single-chat endpoint now posts into General.
    assert.equal((await call(path + "/messages", "POST", "free2", { body: "From an old app" })).status, 201);
    assert.equal((await topics("free1"))[0].lastMessage?.body, "From an old app");

    // Topic limit is an Admin setting.
    await saveChannelsConfig({ groups: { maxTopics: 3 } });
    assert.equal((await call(path + "/topics", "POST", "owner", { title: "Help" })).status, 409);
    await saveChannelsConfig({ groups: { maxTopics: 25 } });

    // Delete.
    assert.equal((await call(path + "/topics/" + market + "/delete", "POST", "free1")).status, 403);
    assert.equal((await call(path + "/topics/" + market + "/delete", "POST", "owner")).status, 200);
    assert.ok(!(await topics("free1")).some(t => t.id === market));
    assert.equal((await call(path + "/topics/" + market + "/messages", "GET", "free1")).status, 404);

    // Voice messages: stored in R2, member-only playback, same posting rules as text.
    const objects = new Map<string, { bytes: Uint8Array<ArrayBuffer>; type?: string }>();
    setR2Binding({
      async put(key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }) { objects.set(key, { bytes: new Uint8Array(value), type: options?.httpMetadata?.contentType }); },
      async get(key: string) { const o = objects.get(key); return o ? { body: new Response(o.bytes).body!, httpMetadata: { contentType: o.type } } : null; },
      async delete(key: string) { objects.delete(key); },
    } as unknown as R2Bucket);
    const voice = (user: string, topicId: string, opts: { type?: string; size?: number; requestId?: string } = {}) => {
      const form = new FormData();
      const bytes = new Uint8Array(opts.size ?? 64).fill(7);
      if ((opts.type ?? "audio/webm") === "audio/webm" && bytes.length >= 4) { bytes[0] = 0x1a; bytes[1] = 0x45; bytes[2] = 0xdf; bytes[3] = 0xa3; }
      form.append("audio", new Blob([bytes], { type: opts.type ?? "audio/webm" }), "voice.webm");
      form.append("durationMs", "4200");
      if (opts.requestId) form.append("requestId", opts.requestId);
      return app.request("/v1" + path + "/topics/" + topicId + "/voice", { method: "POST", headers: { Authorization: `Bearer ${tokens[user]}` }, body: form });
    };
    assert.equal((await voice("free1", notices)).status, 403, "leaders-only topics refuse member voice too");
    assert.equal((await voice("free1", generalId, { type: "text/html" })).status, 400);
    assert.equal((await voice("free1", generalId, { size: 4 * 1024 * 1024 })).status, 413);
    assert.equal((await voice("other", generalId)).status, 404);
    const sent = await voice("free1", generalId, { requestId: "voice_req_1234567" });
    assert.equal(sent.status, 201);
    const voiceId = (await sent.json()).id as string;
    assert.equal((await voice("free1", generalId, { requestId: "voice_req_1234567" })).status, 200, "voice retries land once");
    assert.equal(objects.size, 1);
    const thread = await json(await call(path + "/topics/" + generalId + "/messages", "GET", "free2"));
    const vm = thread.messages.find((m: { id: string }) => m.id === voiceId);
    assert.equal(vm.kind, "voice"); assert.equal(vm.durationMs, 4200); assert.equal(vm.body, "Voice message");
    assert.ok(!JSON.stringify(thread).includes("clarion-groups/"), "storage keys never leave the API");
    const audio = await call(path + "/topics/" + generalId + "/messages/" + voiceId + "/voice", "GET", "free2");
    assert.equal(audio.status, 200); assert.equal(audio.headers.get("content-type"), "audio/webm"); assert.equal((await audio.arrayBuffer()).byteLength, 64);
    assert.equal((await call(path + "/topics/" + generalId + "/messages/" + voiceId + "/voice", "GET", "other")).status, 404);
    assert.equal((await call(path + "/topics/" + notices + "/messages/" + voiceId + "/voice", "GET", "free2")).status, 404, "voice belongs to its topic");
    setR2Binding(undefined);

    // Leaving the group ends access.
    assert.equal((await call(path + "/leave", "POST", "free2")).status, 200);
    assert.equal((await call(path + "/topics", "GET", "free2")).status, 404);

    // New groups get General on first open.
    const fresh = (await (await call("/clarion/groups", "POST", "owner", { name: "Fresh topic group", admission: "open", publishRole: "owner" })).json()).id as string;
    path = `/clarion/groups/${fresh}`;
    assert.deepEqual((await topics("owner")).map(t => t.title), ["General"]);
  } finally {
    setD1Binding(undefined); client.close();
  }
});
