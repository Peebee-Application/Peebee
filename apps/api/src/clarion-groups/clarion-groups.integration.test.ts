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
import { walletRoutes } from "../wallet/routes.js";
import { clarionGroupsRoutes } from "./routes.js";
import { setR2Binding } from "../storage/r2.js";

test("Groups: admission, roles, chat, posts, votes, stock and prepaid membership", async () => {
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
  const photos=new Map<string,{data:ArrayBuffer;type?:string}>();
  setR2Binding({
    async put(key,value,options){photos.set(key,{data:value as ArrayBuffer,type:options?.httpMetadata?.contentType});},
    async get(key){const photo=photos.get(key);return photo?{body:new Response(photo.data).body!,httpMetadata:{contentType:photo.type}}:null;},
    async head(key){const photo=photos.get(key);return photo?{size:photo.data.byteLength}:null;},
    async delete(key){photos.delete(key);},
  });

  await client.execute("INSERT INTO users(id,phone,name,password_hash,role) VALUES ('owner','+256700000001','Owner','h','customer'),('free1','+256700000002','Free One','h','customer'),('free2','+256700000003','Free Two','h','customer'),('pending','+256700000004','Pending','h','customer'),('other','+256700000005','Other','h','customer')");
  const tokens: Record<string, string> = {};
  for (const user of ["owner", "free1", "free2", "pending", "other"]) tokens[user] = await signToken({ sub: user, role: "customer" });
  const app = new Hono().route("/v1", clarionGroupsRoutes).route("/v1",walletRoutes);
  const call = (path: string, method = "GET", user?: string, body?: unknown) => app.request("/v1" + path, {
    method, headers: { ...(user ? { Authorization: `Bearer ${tokens[user]}` } : {}), "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const uploadPhoto=async(user:string,type="image/png")=>{
    const fd=new FormData();fd.set("file",new File([new Uint8Array([137,80,78,71,13,10,26,10])],"group.png",{type}));
    return app.request("/v1/clarion/groups/media",{method:"POST",headers:{Authorization:`Bearer ${tokens[user]}`},body:fd});
  };
  try {
    assert.equal((await call("/clarion/groups", "GET", "owner")).status, 404);
    await saveChannelsConfig({ groups: { enabled: true } });
    await saveChannelsConfig({ groups: { allowedAdmissions: ["open"] } });
    assert.equal((await call("/clarion/groups", "POST", "owner", { name: "Not allowed", admission: "private" })).status, 403);
    await saveChannelsConfig({ groups: { allowedAdmissions: ["open", "approval", "private"] } });
    assert.equal((await call("/clarion/groups")).status, 401);
    const up=await uploadPhoto("owner");assert.equal(up.status,201);
    const cover=(await up.json()).path as string;
    assert.match(cover,/^\/v1\/clarion\/groups\/media\//);
    const photoPath=cover.slice(3);
    assert.equal((await call(photoPath,"GET","owner")).status,200);
    assert.equal((await call(photoPath,"GET","other")).status,404,"unattached photo is private to uploader");
    assert.equal((await call(photoPath)).status,401,"photo is never public");
    assert.equal((await uploadPhoto("owner","text/html")).status,400);
    assert.equal((await call("/clarion/groups","POST","other",{name:"Steal photo",admission:"open",cover})).status,404,"cannot attach another member's upload");
    const privatePhotoGroup=await call("/clarion/groups","POST","owner",{name:"Private photo group",admission:"private",cover});
    assert.equal(privatePhotoGroup.status,201);
    const privatePhotoGroupId=(await privatePhotoGroup.json()).id as string;
    assert.equal((await call(photoPath,"GET","other")).status,404,"private cover is inaccessible before invitation");
    assert.equal((await call("/clarion/groups/"+privatePhotoGroupId+"/members/other","POST","owner",{action:"add_private"})).status,200);
    assert.equal((await call(photoPath,"GET","other")).status,200,"verified pending invite can see cover teaser");
    assert.equal((await call("/clarion/groups/"+privatePhotoGroupId+"/join","POST","other")).status,200);
    assert.equal((await call(photoPath,"GET","other")).status,200);
    const postUpload=await uploadPhoto("owner");assert.equal(postUpload.status,201);
    const thumbnail=(await postUpload.json()).path as string;
    assert.equal((await call("/clarion/groups/"+privatePhotoGroupId+"/posts","POST","owner",{kind:"article",title:"Private photo",body:"Private post",thumbnail})).status,201);
    assert.equal((await call(thumbnail.slice(3),"GET","other")).status,200,"active member can access associated post image");
    assert.equal((await call(thumbnail.slice(3),"GET","free1")).status,404,"nonmember cannot access post image");
    assert.equal((await call("/clarion/groups/"+privatePhotoGroupId+"/leave","POST","other")).status,200);
    assert.equal((await call(photoPath,"GET","other")).status,404,"revoked membership cannot fetch cover");
    assert.equal((await call(thumbnail.slice(3),"GET","other")).status,404,"revoked membership cannot fetch a post image");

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
    // Real authenticated checkout with a wholly synthetic sandbox wallet.
    const billPath="/clarion/groups/"+sandboxId;
    await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES ('owner','owner'),('free1','free1'),('free2','free2')");
    await client.execute("UPDATE users SET wallet_balance_sandbox=50000 WHERE id='free1'");
    assert.equal((await call(billPath+"/join","POST","free1")).status,200);
    assert.equal((await call(billPath+"/join","POST","free2")).status,200);
    const plan={tier:"vip",enabled:true,priceUgx:10000,periodDays:30,benefits:"Early workshop access"};
    const pay={groupMembership:{groupId:sandboxId,tier:"vip",periodDays:30},amount:10000,idempotencyKey:"gmem_synthetic_reference_1"};
    assert.equal((await call(billPath+"/billing/plan","POST","owner",plan)).status,404);
    assert.equal((await call("/wallet/transfer","POST","free1",pay)).status,404);
    await saveChannelsConfig({groups:{paidEnabled:true}});
    assert.equal((await call(billPath+"/billing/plan","POST","owner",plan)).status,200);
    assert.equal((await call(billPath+"/billing/plan","POST","free1",plan)).status,404);
    assert.equal((await call("/wallet/transfer","POST","free1",{...pay,celebrationGift:{eventId:"synthetic",invite:"x".repeat(20),phone:"+256700000002",proof:"x".repeat(10)}})).status,400,"payment variants are mutually exclusive");
    assert.equal((await call("/wallet/transfer","POST","free1",{...pay,amount:9999})).status,409);
    assert.equal((await call("/wallet/transfer","POST","free1",{...pay,groupMembership:{...pay.groupMembership,periodDays:31}})).status,409);
    assert.equal((await call("/wallet/transfer","POST","free2",{...pay,idempotencyKey:"gmem_synthetic_no_balance"})).status,409);
    const checkout=await Promise.all([call("/wallet/transfer","POST","free1",pay),call("/wallet/transfer","POST","free1",pay)]);
    assert.deepEqual(checkout.map(r=>r.status).sort((a,b)=>a-b),[200,201]);
    const paid=await Promise.all(checkout.map(r=>r.json()));assert.equal(paid[0].membershipId,paid[1].membershipId);
    assert.equal((await call("/wallet/transfer","POST","free1",{...pay,amount:11000})).status,409);
    assert.equal((await call("/wallet/transfer","POST","free1",{...pay,idempotencyKey:"gmem_synthetic_reference_2"})).status,409);
    const bills=await client.execute("SELECT COUNT(*) AS n FROM clarion_group_paid_memberships");assert.equal(Number(bills.rows[0].n),1);
    const balance=await client.execute("SELECT id,wallet_balance,wallet_balance_sandbox FROM users WHERE id IN ('owner','free1') ORDER BY id");
    assert.deepEqual(balance.rows.map(r=>[r.id,Number(r.wallet_balance),Number(r.wallet_balance_sandbox)]),[["free1",0,40000],["owner",0,10000]]);
    const ledger=await client.execute("SELECT COUNT(*) AS n FROM wallet_ledger WHERE environment='sandbox' AND note='Clarion Group membership'");assert.equal(Number(ledger.rows[0].n),2);
    const gated=await call(billPath+"/posts","POST","owner",{kind:"poll",title:"VIP workshop",body:"Which day?",options:["Mon","Tue"],visibilityTier:"vip",commentTier:"vip"});
    assert.equal(gated.status,201);const gatedId=(await gated.json()).id;
    assert.equal((await (await call(billPath,"GET","free1")).json()).me.tier,"vip");
    assert.equal((await (await call(billPath,"GET","free2")).json()).posts.some((p:{id:string})=>p.id===gatedId),false);
    assert.equal((await call(billPath+"/posts/"+gatedId+"/vote","POST","free1",{option:0})).status,200);
    assert.equal((await call(billPath+"/billing/"+paid[0].membershipId+"/cancel","POST","free1")).status,200);
    assert.equal((await (await call(billPath,"GET","free1")).json()).me.tier,"vip");
    await client.execute("UPDATE clarion_group_paid_memberships SET current_period_end='2000-01-01T00:00:00Z'");
    assert.equal((await (await call(billPath,"GET","free1")).json()).me.tier,"free");
    assert.equal((await call(billPath+"/posts/"+gatedId+"/comments","POST","free1",{body:"Expired"})).status,404);
    assert.equal((await call(billPath+"/messages","POST","free1",{body:"Free chat continues"})).status,201);
    assert.equal((await call(billPath+"/members/free1","POST","owner",{action:"remove"})).status,200);
    assert.equal((await call(billPath,"GET","free1")).status,404);
    assert.equal((await call(billPath+"/billing","GET","free1")).status,404);
    assert.equal((await (await call("/clarion/groups/receipts","GET","free1")).json()).receipts[0].id,paid[0].membershipId);
    assert.equal((await (await call("/clarion/groups/receipts","GET","free2")).json()).receipts.length,0);
    assert.equal((await call("/clarion/groups/receipts")).status,401);
    await saveChannelsConfig({groups:{enabled:false}});
    assert.equal((await (await call("/clarion/groups/receipts","GET","free1")).json()).receipts.length,1);
    await saveChannelsConfig({groups:{enabled:true}});
    await client.execute("INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES('staff','+256700000006','Staff','h','admin','super_admin')");
    tokens.staff=await signToken({sub:"staff",role:"admin"});
    const refundPath="/clarion/groups/refunds/"+paid[0].membershipId;
    const adminRefundPath="/admin/channels/group-refunds/"+paid[0].membershipId;
    const reason={reason:"Synthetic membership refund"};
    assert.equal((await call(refundPath+"/request","POST","free1",reason)).status,404);
    await saveChannelsConfig({groups:{refundsEnabled:true}});
    assert.equal((await call(refundPath+"/request","POST","free2",reason)).status,404);
    assert.equal((await call(refundPath+"/request","POST","free1",reason)).status,200);
    assert.equal((await call(adminRefundPath,"POST","staff",reason)).status,404);
    assert.equal((await call(refundPath+"/consent","POST","free1",{amountUgx:10000,confirm:true})).status,404);
    assert.equal((await call(refundPath+"/consent","POST","owner",{amountUgx:9999,confirm:true})).status,404);
    assert.equal((await call(refundPath+"/consent","POST","owner",{amountUgx:10000,confirm:true})).status,200);
    assert.equal((await call(adminRefundPath,"POST","owner",reason)).status,403);
    await client.execute("UPDATE users SET wallet_balance_sandbox=0 WHERE id='owner'");
    assert.equal((await call(adminRefundPath,"POST","staff",reason)).status,409);
    assert.equal((await client.execute("SELECT status FROM clarion_group_refunds")).rows[0].status,"consented");
    await client.execute("UPDATE users SET wallet_balance_sandbox=10000,primary_wallet_frozen_at=CURRENT_TIMESTAMP WHERE id='owner'");
    assert.equal((await call(adminRefundPath,"POST","staff",reason)).status,409);
    await client.execute("UPDATE users SET primary_wallet_frozen_at=NULL WHERE id='owner'");
    await client.execute("UPDATE clarion_group_paid_memberships SET current_period_end='2099-01-01T00:00:00Z'");
    await client.execute({sql:"UPDATE clarion_group_members SET status='active' WHERE user_id='free1' AND group_id=?",args:[sandboxId]});
    assert.equal((await (await call(billPath,"GET","free1")).json()).me.tier,"vip");
    const refunded=await Promise.all([call(adminRefundPath,"POST","staff",reason),call(adminRefundPath,"POST","staff",reason)]);
    assert.deepEqual(refunded.map(r=>r.status),[200,200]);
    const reversed=await client.execute("SELECT id,wallet_balance,wallet_balance_sandbox FROM users WHERE id IN ('owner','free1') ORDER BY id");
    assert.deepEqual(reversed.rows.map(r=>[r.id,Number(r.wallet_balance),Number(r.wallet_balance_sandbox)]),[["free1",0,50000],["owner",0,0]]);
    const refundLedger=await client.execute("SELECT COUNT(*) AS n FROM wallet_ledger WHERE environment='sandbox' AND note='Clarion Group membership refund'");assert.equal(Number(refundLedger.rows[0].n),2);
    assert.equal((await (await call("/clarion/groups/receipts","GET","free1")).json()).receipts[0].refund_status,"refunded");
    assert.equal((await (await call(billPath,"GET","free1")).json()).me.tier,"free");
    assert.equal((await call(refundPath+"/consent","POST","owner",{amountUgx:10000,confirm:true})).status,404);
    const review=(await client.execute("SELECT reviewed_by,review_reason,refunded_at FROM clarion_group_refunds")).rows[0];
    assert.equal(review.reviewed_by,"staff");assert.equal(review.review_reason,reason.reason);assert.ok(review.refunded_at);
    const oldReplay=await call("/wallet/transfer","POST","free1",pay);assert.equal(oldReplay.status,200);assert.equal((await oldReplay.json()).membershipId,paid[0].membershipId);
    const newPayment=await call("/wallet/transfer","POST","free1",{...pay,idempotencyKey:"gmem_synthetic_new_period"});assert.equal(newPayment.status,201);assert.notEqual((await newPayment.json()).membershipId,paid[0].membershipId);
    assert.equal((await (await call(billPath,"GET","free1")).json()).me.tier,"vip");
    await setPlatformEnvironment("live");
    assert.equal((await call(adminRefundPath,"POST","staff",reason)).status,404);

    assert.equal((await (await call("/clarion/groups/receipts","GET","free1")).json()).receipts.length,0);
    assert.equal((await call("/clarion/groups/"+sandboxId,"GET","owner")).status,404,"sandbox groups are not visible in live");
    await saveChannelsConfig({ groups: { enabled: false } });
    assert.equal((await call(path, "GET", "owner")).status, 404);
  } finally {
    setR2Binding(undefined); setD1Binding(undefined); client.close();
  }
});

test("Groups hardening: preview enabled=1, archive obligations, honest 503s, handover lifecycle, private pickup", async () => {
  process.env.JWT_SECRET = "synthetic-groups-hardening-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  for (const file of readdirSync(folder).filter(f => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) await client.execute(sql);
  }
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
  await client.execute("INSERT INTO users(id,phone,name,password_hash,role) VALUES ('howner','+256700000011','Owner','h','customer'),('hm1','+256700000012','Member One','h','customer'),('hm2','+256700000013','Member Two','h','customer')");
  const tokens: Record<string, string> = {};
  for (const u of ["howner", "hm1", "hm2"]) tokens[u] = await signToken({ sub: u, role: "customer" });
  const app = new Hono().route("/v1", clarionGroupsRoutes).route("/v1", walletRoutes);
  const call = (path: string, method = "GET", user?: string, body?: unknown) => app.request("/v1" + path, {
    method, headers: { ...(user ? { Authorization: `Bearer ${tokens[user]}` } : {}), "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  try {
    await setPlatformEnvironment("sandbox");
    await saveChannelsConfig({ groups: { enabled: true, paidEnabled: true, refundsEnabled: true, allowedAdmissions: ["open", "approval", "private"] } });
    await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES ('howner','howner'),('hm1','hm1'),('hm2','hm2')");
    await client.execute("UPDATE users SET wallet_balance_sandbox=50000 WHERE id='hm1'");

    // Create public group + private group
    const pubId = ((await (await call("/clarion/groups", "POST", "howner", { name: "Hardening Public", description: "Public preview test", admission: "open" })).json()) as { id: string }).id;
    const privId = ((await (await call("/clarion/groups", "POST", "howner", { name: "Hardening Private", admission: "private" })).json()) as { id: string }).id;
    assert.equal((await call(`/clarion/groups/${pubId}/join`, "POST", "hm1")).status, 200);
    assert.equal((await call(`/clarion/groups/${pubId}/join`, "POST", "hm2")).status, 200);

    // 1. Paid-group public preview (unauthenticated) uses enabled=1 and hides private group
    assert.equal((await call(`/clarion/groups/${pubId}/billing/plan`, "POST", "howner", { tier: "vip", enabled: true, priceUgx: 15000, periodDays: 30, benefits: "VIP coaching" })).status, 200);
    const previewRes = await call(`/clarion/groups/${pubId}/preview`);
    assert.equal(previewRes.status, 200);
    const previewJson = (await previewRes.json()) as { preview: { id: string; paidTiers: { tier: string; price_ugx: number; benefits: string }[] } };
    assert.equal(previewJson.preview.id, pubId);
    assert.equal(previewJson.preview.paidTiers.length, 1);
    assert.equal(previewJson.preview.paidTiers[0].tier, "vip");
    assert.equal(previewJson.preview.paidTiers[0].price_ugx, 15000);
    assert.equal(previewJson.preview.paidTiers[0].benefits, "VIP coaching");
    assert.equal((await call(`/clarion/groups/${privId}/preview`)).status, 404, "private group preview must never leak");

    // 2. Archive blocked by active paid membership EVEN when paidEnabled is turned OFF
    const payRes = await call("/wallet/transfer", "POST", "hm1", { groupMembership: { groupId: pubId, tier: "vip", periodDays: 30 }, amount: 15000, idempotencyKey: "gmem_hardening_archive_1" });
    assert.equal(payRes.status, 201);
    const membershipId = ((await payRes.json()) as { membershipId: string }).membershipId;
    await saveChannelsConfig({ groups: { paidEnabled: false } });
    const blockedActive = await call(`/clarion/groups/${pubId}/archive`, "POST", "howner");
    assert.equal(blockedActive.status, 409);
    assert.equal(((await blockedActive.json()) as { error: string }).error, "active_paid_memberships");

    // 3. Archive blocked by unresolved refund even after period expires
    assert.equal((await call(`/clarion/groups/refunds/${membershipId}/request`, "POST", "hm1", { reason: "Testing unresolved refund archive block" })).status, 200);
    await client.execute("UPDATE clarion_group_paid_memberships SET current_period_end='2000-01-01T00:00:00Z'");
    const blockedRefund = await call(`/clarion/groups/${pubId}/archive`, "POST", "howner");
    assert.equal(blockedRefund.status, 409);
    assert.equal(((await blockedRefund.json()) as { error: string }).error, "pending_group_refunds");

    // 4. Offer private pickup location & full handover lifecycle
    const offerRes = await call(`/clarion/groups/${pubId}/posts`, "POST", "howner", { kind: "offer", title: "Seed kits", body: "Free kits", quantity: 2, pickupDate: "2026-12-30", pickupTime: "morning", pickupLocation: "Secret Gate B Room 4" });
    assert.equal(offerRes.status, 201);
    const offerId = ((await offerRes.json()) as { id: string }).id;
    const beforeReserve = (await (await call(`/clarion/groups/${pubId}`, "GET", "hm1")).json()) as { posts: { id: string; pickup_location: string | null }[] };
    assert.equal(beforeReserve.posts.find(p => p.id === offerId)?.pickup_location, null, "unreserved member must not see private pickup location");
    assert.equal(JSON.stringify(beforeReserve).includes("Secret Gate B Room 4"), false, "raw private field must never leak in serialized room");
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${offerId}/reserve`, "POST", "hm1")).status, 200);
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${offerId}/reserve`, "POST", "hm2")).status, 200);
    const afterReserve = (await (await call(`/clarion/groups/${pubId}`, "GET", "hm1")).json()) as { posts: { id: string; pickup_location: string | null; my_handover_status: string }[] };
    assert.equal(afterReserve.posts.find(p => p.id === offerId)?.pickup_location, "Secret Gate B Room 4");
    assert.equal(afterReserve.posts.find(p => p.id === offerId)?.my_handover_status, "reserved");

    // Mark hm1 ready then collected, mark hm2 no_show (returns stock)
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${offerId}/handover/hm1`, "POST", "howner", { status: "ready" })).status, 200);
    const handoverRequests = await Promise.all([0,1].map(() => call(`/clarion/groups/${pubId}/posts/${offerId}/handover/hm1`, "POST", "howner", { status: "collected", discrepancyNote: "Picked up on time" })));
    assert.deepEqual(handoverRequests.map(r=>r.status).sort(),[200,409],"parallel collect races cannot increment stock twice");
    assert.equal(Number((await client.execute({sql:"SELECT offer_collected FROM clarion_group_posts WHERE id=?",args:[offerId]})).rows[0].offer_collected),1);
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${offerId}/cancel-reservation`, "POST", "hm1")).status, 409, "cannot cancel a collected item");
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${offerId}/handover/hm1`, "POST", "howner", { status: "collected" })).status, 409, "cannot double-collect");
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${offerId}/handover/hm2`, "POST", "howner", { status: "no_show", discrepancyNote: "Did not arrive" })).status, 200);

    const handoverList = (await (await call(`/clarion/groups/${pubId}/posts/${offerId}/handover`, "GET", "howner")).json()) as { summary: { offered: number; unreserved: number; reserved: number; collected: number; cancelled: number } };
    assert.equal(handoverList.summary.offered, 2);
    assert.equal(handoverList.summary.collected, 1);
    assert.equal(handoverList.summary.cancelled, 1);
    assert.equal(handoverList.summary.unreserved, 1);
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${offerId}/handover`, "GET", "hm1")).status, 404, "member cannot read handover list");

    // Re-reservation after a no-show resets stale handover status.
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${offerId}/reserve`, "POST", "hm2")).status, 200);
    const fresh = await (await call(`/clarion/groups/${pubId}`, "GET", "hm2")).json();
    assert.equal(fresh.posts.find((p:{id:string})=>p.id===offerId).my_handover_status,"reserved");
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${offerId}/handover/hm2`, "POST", "howner", {status:"ready"})).status,200);

    // 5. Delete offer releases only uncollected holds, preserves collected evidence.
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${offerId}`, "DELETE", "howner")).status, 200);
    const postRow = (await client.execute({ sql: "SELECT offer_reserved, status FROM clarion_group_posts WHERE id=?", args: [offerId] })).rows[0];
    assert.equal(Number(postRow?.offer_reserved), 1);
    const afterHide = await (await call(`/clarion/groups/${pubId}/posts/${offerId}/handover`, "GET", "howner")).json();
    assert.equal(afterHide.summary.collected,1);
    assert.equal(afterHide.summary.reserved,0);
    assert.equal(afterHide.summary.unreserved,0);
    assert.equal(afterHide.items.find((i:{user_id:string})=>i.user_id==="hm2").handover_status,"cancelled");
    assert.equal(postRow?.status, "hidden");

    // A collection racing a member cancellation cannot both win, nor return a consumed item to stock.
    const raceId = ((await (await call(`/clarion/groups/${pubId}/posts`,"POST","howner",{kind:"offer",title:"Race kit",body:"One only",quantity:1})).json()) as {id:string}).id;
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${raceId}/reserve`,"POST","hm2")).status,200);
    const race = await Promise.all([
      call(`/clarion/groups/${pubId}/posts/${raceId}/handover/hm2`,"POST","howner",{status:"collected"}),
      call(`/clarion/groups/${pubId}/posts/${raceId}/cancel-reservation`,"POST","hm2"),
    ]);
    assert.equal(race.filter(r=>r.status===200).length,1);
    const raceRow=(await client.execute({sql:"SELECT offer_reserved,offer_collected FROM clarion_group_posts WHERE id=?",args:[raceId]})).rows[0];
    assert.ok([0,1].includes(Number(raceRow.offer_reserved)));
    assert.equal(Number(raceRow.offer_reserved),Number(raceRow.offer_collected));
    const raceH=(await client.execute({sql:"SELECT handover_status FROM clarion_group_reservation_handovers WHERE post_id=? AND user_id='hm2'",args:[raceId]})).rows[0];
    assert.equal(raceH.handover_status,Number(raceRow.offer_collected)===1?"collected":"cancelled");

    // "Mark all read" must never change notifications belonging to another environment.
    const sandboxUnread = Number((await client.execute("SELECT COUNT(*) AS n FROM clarion_group_notifications WHERE user_id='hm1' AND read_at IS NULL")).rows[0].n);
    assert.ok(sandboxUnread>0);
    await setPlatformEnvironment("live");
    assert.equal((await call("/clarion/groups/notifications/read","POST","hm1",{})).status,200);
    assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM clarion_group_notifications WHERE user_id='hm1' AND read_at IS NULL")).rows[0].n),sandboxUnread);
    await setPlatformEnvironment("sandbox");

    // 6. Like works when table exists, returns 503 when table is absent (no false success)
    const artId = ((await (await call(`/clarion/groups/${pubId}/posts`, "POST", "howner", { kind: "article", title: "Like test", body: "Hello" })).json()) as { id: string }).id;
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${artId}/like`, "POST", "hm1")).status, 200);
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${artId}/like`, "DELETE", "hm1")).status, 200);
    await client.execute("DROP TABLE clarion_group_post_likes");
    await client.execute("DROP TABLE clarion_group_notifications");
    resetSchemaCache();
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${artId}/like`, "POST", "hm1")).status, 503);
    assert.equal((await call(`/clarion/groups/${pubId}/posts/${artId}/like`, "DELETE", "hm1")).status, 503);
    assert.equal((await call("/clarion/groups/notifications/read", "POST", "hm1", {})).status, 503);

    // 7. Pagination cursor & mine=1
    const page1 = (await (await call("/clarion/groups?limit=1", "GET", "hm1")).json()) as { groups: { id: string }[]; nextCursor: string | null };
    assert.equal(page1.groups.length, 1);
    const mineList = (await (await call("/clarion/groups?mine=1", "GET", "hm1")).json()) as { groups: { id: string }[] };
    assert.equal(mineList.groups.some(g => g.id === pubId), true);

    // 8. Archive succeeds once unresolved refund is cleared and entitlement expired
    await client.execute({ sql: "UPDATE clarion_group_refunds SET status='refunded' WHERE membership_id=?", args: [membershipId] });
    assert.equal((await call(`/clarion/groups/${pubId}/archive`, "POST", "howner")).status, 200);

    // Production deploys may precede manual D1 migration. Old-schema ordinary reservation still works.
    await client.execute("DROP TABLE clarion_group_reservation_handovers");
    await client.execute("ALTER TABLE clarion_group_posts DROP COLUMN offer_pickup_location");
    await client.execute("ALTER TABLE clarion_group_posts DROP COLUMN offer_collected");
    resetSchemaCache();
    const oldId=((await (await call("/clarion/groups","POST","howner",{name:"Old schema group",admission:"open"})).json()) as {id:string}).id;
    assert.equal((await call(`/clarion/groups/${oldId}/join`,"POST","hm1")).status,200);
    assert.equal((await call(`/clarion/groups/${oldId}/posts`,"POST","howner",{kind:"offer",title:"Private location",body:"Not yet",quantity:1,pickupLocation:"Do not silently discard"})).status,503);
    const legacy=((await (await call(`/clarion/groups/${oldId}/posts`,"POST","howner",{kind:"offer",title:"Legacy kit",body:"Old deployment",quantity:1})).json()) as {id:string}).id;
    assert.equal((await call(`/clarion/groups/${oldId}/posts/${legacy}/reserve`,"POST","hm1")).status,200);
    assert.equal((await call(`/clarion/groups/${oldId}/posts/${legacy}/handover/hm1`,"POST","howner",{status:"collected"})).status,503);
    assert.equal((await call(`/clarion/groups/${oldId}/posts/${legacy}/cancel-reservation`,"POST","hm1")).status,200);
  } finally {
    setR2Binding(undefined); setD1Binding(undefined); client.close();
  }
});
