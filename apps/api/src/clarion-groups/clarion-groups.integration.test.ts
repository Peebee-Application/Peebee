import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache,setPlatformEnvironment } from "../lib/settings.js";
import { saveChannelsConfig } from "../channels/settings.js";
import { clarionGroupsRoutes } from "./routes.js";

test("free Groups: admission, role boundaries, chat, articles, polls, offer stock and removal", async () => {
  process.env.JWT_SECRET = "synthetic-groups-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  for (const file of readdirSync(folder).filter(f => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) await client.execute(sql);
  }
  for (const sql of splitSqlStatements(readFileSync(new URL("0228_clarion_groups_free.sql", folder), "utf8"))) await client.execute(sql);
  for(const sql of splitSqlStatements(readFileSync(new URL("0236_clarion_groups_operations.sql",folder),"utf8")))await client.execute(sql);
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
  await client.execute("INSERT INTO users(id,phone,name,password_hash,role) VALUES ('owner','+256700000001','Owner','h','customer'),('free1','+256700000002','Free One','h','customer'),('free2','+256700000003','Free Two','h','customer'),('pending','+256700000004','Pending','h','customer'),('other','+256700000005','Other','h','customer')");
  const tokens: Record<string, string> = {};
  for (const user of ["owner", "free1", "free2", "pending", "other"]) tokens[user] = await signToken({ sub: user, role: "customer" });
  const app = new Hono().route("/v1", clarionGroupsRoutes);
  const call = (path: string, method = "GET", user?: string, body?: unknown) => app.request("/v1" + path, {
    method, headers: { ...(user ? { Authorization: `Bearer ${tokens[user]}` } : {}), "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  try {
    assert.equal((await call("/clarion/groups", "GET", "owner")).status, 404);
    await saveChannelsConfig({ groups: { enabled: true } });
    await saveChannelsConfig({ groups: { allowedAdmissions: ["open"] } });
    assert.equal((await call("/clarion/groups", "POST", "owner", { name: "Not allowed", admission: "private" })).status, 403);
    await saveChannelsConfig({ groups: { allowedAdmissions: ["open", "approval", "private"] } });
    assert.equal((await call("/clarion/groups")).status, 401);
    const open = await call("/clarion/groups", "POST", "owner", { name: "Synthetic growers", admission: "open", publishRole: "owner" });
    assert.equal(open.status, 201);
    const groupId = (await open.json()).id as string;
    const path = `/clarion/groups/${groupId}`;
    assert.equal((await call(path, "GET", "other")).status, 404);
    assert.equal((await call(path + "/join", "POST", "free1")).status, 200);
    assert.equal((await call(path + "/join", "POST", "free2")).status, 200);
    const detail = await call(path, "GET", "free1");
    assert.equal((await detail.json()).members.length, 0, "member list private by default");
    const chat = await call(path + "/messages", "POST", "free1", { body: "Are the seed packs ready?" });
    assert.equal(chat.status, 201, "approved free members can chat");
    const repeatBody={body:"Retry-safe message",requestId:"stable_req_123456"};
    const repeated=await Promise.all([call(path+"/messages","POST","free1",repeatBody),call(path+"/messages","POST","free1",repeatBody)]);
    assert.deepEqual(repeated.map(r=>r.status).sort((a,b)=>a-b),[200,201]);
    const receipts=await Promise.all(repeated.map(r=>r.json()));assert.equal(receipts[0].id,receipts[1].id);
    const report={kind:"message",targetId:receipts[0].id,scope:"group",reason:"Synthetic concern"};
    assert.equal((await call(path+"/report","POST","other",report)).status,404);
    assert.equal((await call(path+"/report","POST","free1",report)).status,200);
    assert.equal((await call(path+"/reports","GET","free1")).status,404);
    const queue=await call(path+"/reports","GET","owner");assert.equal(queue.status,200);
    const reportId=(await queue.json()).reports[0].id;
    assert.equal((await call(path+"/reports/"+reportId,"POST","owner",{action:"hide"})).status,200);
    assert.equal((await call(path + "/posts", "POST", "free1", { kind: "article", title: "Article", body: "Body" })).status, 404, "publish role enforced");
    assert.equal((await call(path + "/posts", "POST", "owner", { kind: "article", title: "VIP offer", body: "Paid not on", visibilityTier: "vip" })).status, 409);
    const article = await call(path + "/posts", "POST", "owner", { kind: "article", title: "Growing notes", body: "Text article", thumbnail: "/clarion/garden.webp" });
    assert.equal(article.status, 201);
    const articleId = (await article.json()).id as string;
    assert.equal((await call(path + `/posts/${articleId}/comments`, "POST", "free1", { body: "Helpful." })).status, 201);
    assert.equal((await (await call(path + `/posts/${articleId}/comments`, "GET", "free2")).json()).comments.length, 1);
    const noComments = await call(path + "/posts", "POST", "owner", { kind: "announcement", title: "Read only", body: "News", commentTier: "off" });
    const noCommentsId = (await noComments.json()).id as string;
    assert.equal((await call(path + `/posts/${noCommentsId}/comments`, "POST", "free1", { body: "No" })).status, 404);
    await call(path + "/members/free2", "POST", "owner", { action: "set_role", role: "moderator" });
    assert.equal((await call(path + "/moderate", "POST", "free2", { kind: "post", targetId: noCommentsId })).status, 200);
    const hiddenDetail = await call(path, "GET", "free1");
    assert.equal((await hiddenDetail.json()).posts.some((p: { id: string }) => p.id === noCommentsId), false);
    const audit = await client.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_group_audit WHERE group_id=? AND action='hidden_post'", args: [groupId] });
    assert.equal(Number(audit.rows[0]?.n), 1);
    const poll = await call(path + "/posts", "POST", "owner", { kind: "poll", title: "Next crop?", body: "Choose one", options: ["Tomatoes", "Beans"] });
    const pollId = (await poll.json()).id as string;
    assert.equal((await (await call(path + `/posts/${pollId}/vote`, "POST", "free1", { option: 0 })).json()).recorded, true);
    assert.equal((await (await call(path + `/posts/${pollId}/vote`, "POST", "free1", { option: 1 })).json()).recorded, false);
    const votes = await client.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_group_votes WHERE post_id=?", args: [pollId] });
    assert.equal(Number(votes.rows[0]?.n), 1);
    assert.equal((await call(path + `/posts/${pollId}/vote`, "POST", "other", { option: 1 })).status, 404);
    const offer = await call(path + "/posts", "POST", "owner", { kind: "offer", title: "Seed pack", body: "Collect at the desk", quantity: 1 });
    assert.equal(offer.status, 201);
    const offerId = (await offer.json()).id as string;
    const reserve = (user: string) => call(path + `/posts/${offerId}/reserve`, "POST", user);
    const concurrent = await Promise.all([reserve("free1"), reserve("free2")]);
    const outcomes = await Promise.all(concurrent.map(async r => (await r.json()).result));
    assert.deepEqual(outcomes.sort(), ["reserved", "sold_out"]);
    const stock = await client.execute({ sql: "SELECT offer_reserved FROM clarion_group_posts WHERE id=?", args: [offerId] });
    assert.equal(Number(stock.rows[0]?.offer_reserved), 1);
    const winner = outcomes[0] === "reserved" ? "free1" : "free2";
    const loser = winner === "free1" ? "free2" : "free1";
    assert.equal((await (await reserve(winner)).json()).result, "already_reserved");
    assert.equal((await (await call(path + `/posts/${offerId}/cancel-reservation`, "POST", winner)).json()).result, "cancelled");
    assert.equal((await (await reserve(loser)).json()).result, "reserved");
    const approval = await call("/clarion/groups", "POST", "owner", { name: "Approval group", admission: "approval" });
    const approvalId = (await approval.json()).id as string;
    const approvalPath = `/clarion/groups/${approvalId}`;
    assert.equal((await (await call(approvalPath + "/join", "POST", "pending")).json()).status, "pending");
    assert.equal((await call(approvalPath + "/messages", "POST", "pending", { body: "Denied" })).status, 404);
    await call(approvalPath + "/members/pending", "POST", "owner", { action: "approve" });
    assert.equal((await call(approvalPath + "/messages", "POST", "pending", { body: "Now approved" })).status, 201);
    const privateGroup = await call("/clarion/groups", "POST", "owner", { name: "Private group", admission: "private" });
    const privateId = (await privateGroup.json()).id as string;
    assert.equal((await call(`/clarion/groups/${privateId}/join`, "POST", "other")).status, 404);
    assert.equal((await call(`/clarion/groups/${privateId}/members/other`, "POST", "owner", {action:"add_private"})).status,200);
    assert.equal((await call(`/clarion/groups/${privateId}`,"GET","other")).status,404,"pending invited member can't see private data");
    const invitedList=await call("/clarion/groups","GET","other");
    assert.equal((await invitedList.json()).groups.some((g:{id:string;my_status:string})=>g.id===privateId&&g.my_status==="pending"),true);
    assert.equal((await call(`/clarion/groups/${privateId}/join`,"POST","other")).status,200,"invited member explicitly accepts");
    assert.equal((await call(`/clarion/groups/${privateId}`,"GET","other")).status,200);
    assert.equal((await call(`/clarion/groups/${privateId}/leave`,"POST","other")).status,200);
    assert.equal((await call(`/clarion/groups/${privateId}`,"GET","other")).status,404);
    const otherList = await call("/clarion/groups", "GET", "other");
    assert.equal(((await otherList.json()) as { groups: { id: string }[] }).groups.some(g => g.id === privateId), false);
    await client.execute({ sql: "INSERT INTO clarion_group_posts(id,group_id,author_id,kind,title,body,visibility_tier,comment_tier) VALUES('vip_fixture',?,'owner','article','VIP notes','Synthetic only','vip','vip')", args: [groupId] });
    const freeView = await call(path, "GET", "free1");
    assert.equal((await freeView.json()).posts.some((p: { id: string }) => p.id === "vip_fixture"), false);
    await client.execute({ sql: "UPDATE clarion_group_members SET tier='vip' WHERE group_id=? AND user_id='free2'", args: [groupId] });
    const vipView = await call(path, "GET", "free2");
    assert.equal((await vipView.json()).posts.some((p: { id: string }) => p.id === "vip_fixture"), true);
    await call(path + `/members/${loser}`, "POST", "owner", { action: "remove" });
    const afterRemoval = await client.execute({ sql: "SELECT offer_reserved FROM clarion_group_posts WHERE id=?", args: [offerId] });
    assert.equal(Number(afterRemoval.rows[0]?.offer_reserved), 0, "removal releases a held offer");
    assert.equal((await call(path, "GET", loser)).status, 404, "old direct link denied");
    assert.equal((await call(path + `/posts/${pollId}/vote`, "POST", loser, { option: 0 })).status, 404, "old notification action denied");
    assert.equal((await call(path+"/settings","POST","free1",{name:"Bad update",admission:"open"})).status,404);
    assert.equal((await call(path+"/settings","POST","owner",{name:"Updated growers",admission:"open",publishRole:"publisher"})).status,200);
    await setPlatformEnvironment("sandbox");
    assert.equal((await call(path,"GET","owner")).status,404,"live groups are not visible in sandbox");
    const sandbox=await call("/clarion/groups","POST","owner",{name:"Sandbox group",admission:"open"});
    assert.equal(sandbox.status,201);
    const sandboxId=(await sandbox.json()).id;
    await setPlatformEnvironment("live");
    assert.equal((await call("/clarion/groups/"+sandboxId,"GET","owner")).status,404,"sandbox groups are not visible in live");
    await saveChannelsConfig({ groups: { enabled: false } });
    assert.equal((await call(path, "GET", "owner")).status, 404);
  } finally {
    setD1Binding(undefined); client.close();
  }
});
