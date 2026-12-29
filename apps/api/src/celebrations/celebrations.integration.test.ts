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
import { setSmsSenderForTests } from "../lib/sms-gateway.js";
import { setEmailSenderForTests } from "../lib/email-gateway.js";
import { redeemChallenge } from "../lib/phone-proof.js";
import { saveChannelsConfig } from "../channels/settings.js";
import { setPlatformEnvironment } from "../lib/settings.js";
import { sweepBirthdayReminders,birthdayReminders } from "./reminders.js";
import { getWalletCap } from "../wallet/service.js";
import { walletRoutes } from "../wallet/routes.js";
import { celebrationRoutes } from "./routes.js";

test("private Celebration: verified RSVP, pass reopen, staffed admission and denials", async () => {
  process.env.JWT_SECRET = "synthetic-celebration-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  for (const file of readdirSync(folder).filter(f => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) await client.execute(sql);
  }
  // The additive migration can be applied twice to a disposable database.
  for (const sql of splitSqlStatements(readFileSync(new URL("0227_clarion_celebration_guests.sql", folder), "utf8"))) await client.execute(sql);
  for (const sql of splitSqlStatements(readFileSync(new URL("0231_clarion_celebration_content.sql", folder), "utf8"))) await client.execute(sql);
  for (const file of ["0233_clarion_celebration_gifts.sql","0234_clarion_birthday_reminders.sql"]) for(const sql of splitSqlStatements(readFileSync(new URL(file,folder),"utf8"))) await client.execute(sql);
  setD1Binding({
    prepare(sql: string) {
      return { bind(...args: unknown[]) { return { sql, args, async all() {
        const r = await client.execute({ sql, args: args as InArgs });
        return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: 0 } };
      } }; } };
    },
    async batch(statements: { sql: string; args: InArgs }[]) {
      const results = await client.batch(statements, "write");
      return results.map(r => ({ results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: 0 } }));
    },
  } as unknown as D1Database);
  resetSchemaCache();
  invalidateSettingsCache();
  await client.execute("INSERT INTO users(id,phone,name,password_hash,role) VALUES ('owner','+256700000001','Owner','h','customer'),('staff','+256700000002','Staff','h','customer'),('other','+256700000003','Other','h','customer')");
  const owner = await signToken({ sub: "owner", role: "customer" });
  const staff = await signToken({ sub: "staff", role: "customer" });
  const other = await signToken({ sub: "other", role: "customer" });
  await client.execute("INSERT INTO users(id,phone,name,password_hash,role,wallet_balance_sandbox) VALUES ('payer','+256700000004','Synthetic Payer','h','customer',50000)");
  await client.execute("INSERT INTO personal_wallets(user_id) VALUES ('payer'),('owner')");
  const payer=await signToken({sub:"payer",role:"customer"});
  await setPlatformEnvironment("sandbox");
  const app = new Hono().route("/v1", celebrationRoutes).route("/v1",walletRoutes);
  const call = (path: string, method = "GET", token?: string, body?: unknown) => app.request("/v1" + path, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  assert.equal((await call("/clarion/celebrations", "GET", owner)).status, 404, "flag defaults off");
  await saveChannelsConfig({ celebrations: { enabled: true } });
  const created = await call("/clarion/celebrations", "POST", owner, { template: "wedding", title: "Synthetic wedding", startsAt: "2030-01-01T12:00:00.000Z", venue: "Private venue" });
  assert.equal(created.status, 201);
  const eventId = (await created.json()).id as string;
  assert.equal((await call(`/clarion/celebrations/${eventId}`, "GET", other)).status, 404);
  assert.equal((await call("/clarion/celebrations", "GET")).status, 401);
  const invite = await call(`/clarion/celebrations/${eventId}/invites`, "POST", owner, { name: "Synthetic Guest", phone: "+256700000004" });
  assert.equal(invite.status, 201);
  const { guestId, link, delivery } = await invite.json() as { guestId: string; link: string; delivery: string };
  assert.equal(delivery, "link_ready");
  assert.ok(!link.includes("Private venue"));
  const inviteToken = new URL(link, "https://example.test").searchParams.get("invite")!;
  assert.equal((await call(`/guest/celebration/${eventId}/view`, "POST", undefined, { invite: inviteToken, phone: "+256700000004", proof: "wrong" })).status, 400);
  assert.equal((await call(`/guest/celebration/${eventId}/code`, "POST", undefined, { invite: inviteToken, phone: "+256700000099" })).status, 404);
  await call(`/clarion/celebrations/${eventId}/publish`, "POST", owner);
  let sentCode = "";
  setSmsSenderForTests(async (_to, body) => {
    sentCode = body.match(/\b\d{6}\b/)?.[0] ?? "";
    return { status: "sent", provider: "twilio", externalId: "synthetic" };
  });
  try {
    const codeResponse = await call(`/guest/celebration/${eventId}/code`, "POST", undefined, { invite: inviteToken, phone: "+256700000004" });
    assert.equal(codeResponse.status, 200);
    const challenge = (await codeResponse.json()).challenge as string;
    const verified = await redeemChallenge(challenge, sentCode);
    assert.equal(verified.ok, true);
    if (!verified.ok) throw new Error("proof failed");
    const auth = { invite: inviteToken, phone: "+256700000004", proof: verified.proof };
    const before = await call(`/guest/celebration/${eventId}/view`, "POST", undefined, auth);
    assert.equal(before.status, 200);
    const beforeData = await before.json();
    assert.equal(beforeData.pass, null);
    assert.equal(beforeData.venue, null);
    const giftBody={amount:10000,idempotencyKey:"cgift_test_1234567890",celebrationGift:{eventId,...auth}};
    assert.equal((await call("/wallet/transfer","POST",payer,giftBody)).status,404,"gifts default off");
    await saveChannelsConfig({celebrations:{giftsEnabled:true}});
    assert.equal((await call(`/clarion/celebrations/${eventId}/gifts/settings`,"POST",other,{enabled:true})).status,404);
    assert.equal((await call(`/clarion/celebrations/${eventId}/gifts/settings`,"POST",owner,{enabled:true})).status,200);
    assert.equal((await (await call(`/guest/celebration/${eventId}/view`,"POST",undefined,auth)).json()).gift.recipientName,"Owner");
    assert.equal((await call("/wallet/transfer","POST",undefined,giftBody)).status,401);
    assert.equal((await call("/wallet/transfer","POST",other,giftBody)).status,409,"inactive payer wallet is denied");
    const gifts=await Promise.all([call("/wallet/transfer","POST",payer,giftBody),call("/wallet/transfer","POST",payer,giftBody)]);
    assert.deepEqual(gifts.map(r=>r.status).sort(),[200,201],"same reference cannot debit twice");
    const giftResults=await Promise.all(gifts.map(r=>r.json()));
    assert.equal(giftResults[0].giftId,giftResults[1].giftId);
    assert.equal((await call("/wallet/transfer","POST",payer,{...giftBody,amount:20000})).status,409);
    assert.equal((await call("/wallet/transfer","POST",payer,{...giftBody,amount:90000,idempotencyKey:"cgift_test_insufficient"})).status,409);
    const amounts=await client.execute("SELECT id,wallet_balance,wallet_balance_sandbox FROM users WHERE id IN ('payer','owner') ORDER BY id");
    assert.deepEqual(amounts.rows.map(row=>[row.id,Number(row.wallet_balance),Number(row.wallet_balance_sandbox)]),[["owner",0,10000],["payer",0,40000]]);
    const giftLedger=await client.execute({sql:"SELECT COUNT(*) AS n FROM wallet_ledger WHERE idempotency_key=?",args:["celebration:"+giftResults[0].giftId]});
    assert.equal(Number(giftLedger.rows[0].n),2);
    const otherKey={...giftBody,idempotencyKey:"cgift_test_frozen_wallet"};
    await client.execute("UPDATE users SET primary_wallet_frozen_at=CURRENT_TIMESTAMP WHERE id='payer'");
    assert.equal((await call("/wallet/transfer","POST",payer,otherKey)).status,409);
    await client.execute("UPDATE users SET primary_wallet_frozen_at=NULL WHERE id='payer'");
    const {cap}=await getWalletCap("owner");
    await client.execute({sql:"UPDATE users SET wallet_balance_sandbox=? WHERE id='owner'",args:[cap-500]});
    assert.equal((await call("/wallet/transfer","POST",payer,{...giftBody,idempotencyKey:"cgift_test_recipient_cap"})).status,409);
    await client.execute("UPDATE users SET wallet_balance_sandbox=10000 WHERE id='owner'");
    const giftRecords=await client.execute("SELECT COUNT(*) AS n FROM clarion_celebration_gifts");
    assert.equal(Number(giftRecords.rows[0].n),1);
    const initialGiftSummary=await (await call(`/clarion/celebrations/${eventId}`,"GET",owner)).json();
    assert.deepEqual(initialGiftSummary.giftSummary,{count:1,totalUgx:10000});
    // Synthetic reporting-only rows in the disposable database. No payment or wallet changes.
    try {
      await client.batch(Array.from({length:124},(_,i)=>({sql:"INSERT INTO clarion_celebration_gifts(id,event_id,guest_id,payer_id,beneficiary_id,environment,amount_ugx,request_key) VALUES(?,?,?,?,?,'sandbox',?,?)",args:["report-fixture-"+i,eventId,guestId,"payer","owner",10000,"report-fixture-"+i]})),"write");
      const report=await (await call(`/clarion/celebrations/${eventId}`,"GET",owner)).json();
      assert.equal(report.gifts.length,100);
      assert.deepEqual(report.giftSummary,{count:125,totalUgx:1250000});
      assert.equal(report.gifts.reduce((sum:number,g:{amount_ugx:number})=>sum+g.amount_ugx,0),1000000);
    } finally {
      await client.execute("DELETE FROM clarion_celebration_gifts WHERE id LIKE 'report-fixture-%'");
    }

    const yes = await call(`/guest/celebration/${eventId}/rsvp`, "POST", undefined, { ...auth, answer: "yes" });
    assert.equal(yes.status, 200);
    const reopened = await call(`/guest/celebration/${eventId}/view`, "POST", undefined, auth);
    const reopenedData = await reopened.json();
    assert.equal(reopenedData.venue, "Private venue");
    const pass = reopenedData.pass as string;
    assert.ok(pass);
    // Retrying an RSVP after its response was lost must preserve an already issued pass.
    assert.equal((await call(`/guest/celebration/${eventId}/rsvp`, "POST", undefined, { ...auth, answer: "yes" })).status, 200);
    assert.equal((await call(`/clarion/celebrations/${eventId}/check-in`, "POST", other, { pass })).status, 404);
    assert.equal((await call(`/clarion/celebrations/${eventId}/staff`, "POST", owner, { userId: "missing", allow: true })).status,400);
    await call(`/clarion/celebrations/${eventId}/staff`, "POST", owner, { userId: "staff", allow: true });
    const scans = await Promise.all([
      call(`/clarion/celebrations/${eventId}/check-in`, "POST", staff, { pass }),
      call(`/clarion/celebrations/${eventId}/check-in`, "POST", owner, { pass }),
    ]);
    const results = await Promise.all(scans.map(r => r.json()));
    assert.deepEqual(results.map(r => r.result).sort(), ["admitted", "already_admitted"]);
    assert.equal((await (await call(`/clarion/celebrations/${eventId}/check-in`, "POST", staff, { pass })).json()).result, "already_admitted");
    assert.equal((await (await call(`/guest/celebration/${eventId}/view`, "POST", undefined, auth)).json()).admitted, true);
    const audit = await client.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_celebration_audit WHERE event_id=? AND action='admitted'", args: [eventId] });
    assert.equal(Number(audit.rows[0]?.n), 1);
    async function anotherGuest(name: string, phone: string) {
      const invited = await call(`/clarion/celebrations/${eventId}/invites`, "POST", owner, { name, phone });
      assert.equal(invited.status, 201);
      const data = await invited.json() as { guestId: string; link: string };
      const token = new URL(data.link, "https://example.test").searchParams.get("invite")!;
      const codeRes = await call(`/guest/celebration/${eventId}/code`, "POST", undefined, { invite: token, phone });
      const challenge2 = (await codeRes.json()).challenge as string;
      const verified2 = await redeemChallenge(challenge2, sentCode);
      if (!verified2.ok) throw new Error("proof failed");
      const guestAuth = { invite: token, phone, proof: verified2.proof };
      await call(`/guest/celebration/${eventId}/rsvp`, "POST", undefined, { ...guestAuth, answer: "yes" });
      const reopened2 = await call(`/guest/celebration/${eventId}/view`, "POST", undefined, guestAuth);
      return { guestId: data.guestId, guestAuth, pass: (await reopened2.json()).pass as string };
    }
    const revoked = await anotherGuest("Revoked Guest", "+256700000005");
    assert.equal((await call(`/clarion/celebrations/${eventId}/guests/${revoked.guestId}/revoke`, "POST", owner)).status, 200);
    assert.equal((await (await call(`/clarion/celebrations/${eventId}/check-in`, "POST", staff, { pass: revoked.pass })).json()).result, "invalid");
    assert.equal((await call(`/guest/celebration/${eventId}/view`, "POST", undefined, revoked.guestAuth)).status, 404);
    const rev = await call(`/clarion/celebrations/${eventId}/guests/${revoked.guestId}/reissue`, "POST", owner);
    assert.equal(rev.status, 200);
    assert.equal((await call(`/guest/celebration/${eventId}/view`, "POST", undefined, revoked.guestAuth)).status,404,"old link invalid");
    assert.equal((await call(`/clarion/celebrations/${eventId}/guests/${revoked.guestId}/reissue`, "POST", other)).status,404);
    const updated = await call(`/clarion/celebrations/${eventId}/updates`, "POST", owner,{text:"Time unchanged."});
    assert.equal(updated.status,201);
    assert.equal((await call(`/clarion/celebrations/${eventId}/updates`, "POST", staff,{text:"No."})).status,404);
    const comment=await call(`/guest/celebration/${eventId}/comments`,"POST",undefined,{...auth,text:"Thank you!"});
    assert.equal(comment.status,201);
    const commentId=(await comment.json()).id;
    const guestContent=()=>call(`/guest/celebration/${eventId}/content`,"POST",undefined,auth);
    assert.equal((await (await guestContent()).json()).entries.length,2);
    assert.equal((await call(`/guest/celebration/${eventId}/content`,"POST",undefined,revoked.guestAuth)).status,404);
    assert.equal((await call(`/clarion/celebrations/${eventId}/content`,"GET",staff)).status,404);
    assert.equal((await call(`/clarion/celebrations/${eventId}/content/moderate`,"POST",owner,{kind:"entry",id:commentId,hidden:true})).status,200);
    assert.equal((await (await guestContent()).json()).entries.length,1);
    assert.equal((await call(`/clarion/celebrations/${eventId}/content/moderate`,"POST",owner,{kind:"entry",id:commentId,hidden:false})).status,200);
    assert.equal((await (await guestContent()).json()).entries.length,2);
    const fallback = await anotherGuest("Desk Guest", "+256700000006");
    const detail = await call(`/clarion/celebrations/${eventId}`, "GET", owner);
    const roster = (await detail.json()).guests as { id: string; invite_version: number }[];
    const version = roster.find(g => g.id === fallback.guestId)!.invite_version;
    const admitted = await call(`/clarion/celebrations/${eventId}/check-in/manual`, "POST", staff, { guestId: fallback.guestId, version });
    assert.equal((await admitted.json()).result, "admitted");
    const repeated = await call(`/clarion/celebrations/${eventId}/check-in/manual`, "POST", owner, { guestId: fallback.guestId, version });
    assert.equal((await repeated.json()).result, "already_admitted");
    const stale = await call(`/clarion/celebrations/${eventId}/check-in/manual`, "POST", owner, { guestId: fallback.guestId, version: version - 1 });
    assert.equal((await stale.json()).result, "invalid");
    await saveChannelsConfig({ celebrations: { enabled: false } });
    assert.equal((await call(`/clarion/celebrations/${eventId}`, "GET", owner)).status, 404, "kill switch hides existing data without dropping it");
    await saveChannelsConfig({ celebrations: { enabled: true } });
    assert.equal((await call(`/clarion/celebrations/${eventId}`, "GET", owner)).status, 200);
    const graduation=await call("/clarion/celebrations","POST",owner,{template:"wedding",occasion:"graduation",story:"A private graduation.",title:"Synthetic graduation",startsAt:"2030-02-01T12:00:00.000Z",venue:"Private place"});
    assert.equal(graduation.status,201);
    const graduationId=(await graduation.json()).id;
    const graduationDetail=await call(`/clarion/celebrations/${graduationId}`,"GET",owner);
    assert.equal((await graduationDetail.json()).profile.occasion,"graduation");
    const ownerList=await (await call("/clarion/celebrations","GET",owner)).json() as {events:{id:string;occasion:string;story?:string;venue?:string}[]};
    const thumbnailRecord=ownerList.events.find(row=>row.id===graduationId);
    assert.equal(thumbnailRecord?.occasion,"graduation");
    assert.equal(thumbnailRecord?.story,undefined);
    assert.equal(thumbnailRecord?.venue,undefined);
    const otherList=await (await call("/clarion/celebrations","GET",other)).json() as {events:{id:string}[]};
    assert.equal(otherList.events.some(row=>row.id===graduationId),false);
    const savedContactInvitePath=`/clarion/celebrations/${graduationId}/invites`;
    // A caller cannot use an arbitrary Peebee user ID, even if they know it.
    assert.equal((await call(savedContactInvitePath,"POST",owner,{name:"Saved guest",savedContactId:"staff"})).status,400);
    await client.execute("INSERT INTO wallet_contacts(id,owner_id,contact_user_id) VALUES ('contact-owner-staff','owner','staff')");
    assert.equal((await call(savedContactInvitePath,"POST",owner,{name:"Saved guest",savedContactId:"staff",phone:"+256700000099"})).status,400);
    const savedInvite=await call(savedContactInvitePath,"POST",owner,{name:"Saved guest",savedContactId:"staff"});
    assert.equal(savedInvite.status,201);
    const savedInviteBody=await savedInvite.json() as {guestId:string;link:string;delivery:string;phone?:string};
    assert.equal(savedInviteBody.delivery,"link_ready");
    assert.equal(savedInviteBody.phone,undefined);
    assert.ok(!savedInviteBody.link.includes("+256700000002"));
    assert.equal((await client.execute({sql:"SELECT phone FROM clarion_celebration_guests WHERE id=?",args:[savedInviteBody.guestId]})).rows[0]?.phone,"+256700000002");
    assert.equal((await call(savedContactInvitePath,"POST",owner,{name:"Duplicate",savedContactId:"staff"})).status,409);
    // Email delivery uses Peebee's configured transactional gateway. Neither the
    // link nor the roster exposes the private address; no real email is sent.
    let deliveredEmail="",emailCode="";
    setEmailSenderForTests(async(to,_subject,text)=>{deliveredEmail=to;emailCode=text.match(/\b\d{6}\b/)?.[0]??"";});
    try{
      const emailInvite=await call(savedContactInvitePath,"POST",owner,{name:"Email guest",email:"Guest@example.test"});
      assert.equal(emailInvite.status,201);
      const emailInviteBody=await emailInvite.json() as {link:string;guestId:string};
      assert.ok(!emailInviteBody.link.includes("example.test"));
      assert.equal(deliveredEmail,"","preparing a link does not send any email");
      assert.equal((await call(savedContactInvitePath,"POST",owner,{name:"Duplicate email",email:"guest@example.test"})).status,409);
      const token=new URL(emailInviteBody.link,"https://example.test").searchParams.get("invite");
      await call(`/clarion/celebrations/${graduationId}/publish`,"POST",owner);
      const emailPath=`/guest/celebration/${graduationId}`;
      assert.equal((await call(emailPath+"/code","POST",undefined,{invite:token,email:"wrong@example.test"})).status,404);
      assert.equal((await call(emailPath+"/code","POST",undefined,{invite:token,phone:"+256700000002"})).status,404);
      const codeResponse=await call(emailPath+"/code","POST",undefined,{invite:token,email:"Guest@example.test"});
      assert.equal(codeResponse.status,200);
      assert.equal(deliveredEmail,"guest@example.test");
      const challenge=(await codeResponse.json()).challenge;
      assert.equal((await redeemChallenge(challenge,emailCode==="000000"?"111111":"000000")).ok,false);
      const verified=await redeemChallenge(challenge,emailCode);
      assert.ok(verified.ok);
      if(!verified.ok)throw Error("Email proof not redeemed");
      const auth={invite:token,email:"guest@example.test",proof:verified.proof};
      const view=await call(emailPath+"/view","POST",undefined,auth);assert.equal(view.status,200);
      assert.equal((await view.json()).guestName,"Email guest");
      assert.equal((await call(emailPath+"/view","POST",undefined,{...auth,email:"other@example.test"})).status,404);
      assert.equal((await call(emailPath+"/rsvp","POST",undefined,{...auth,answer:"yes"})).status,200);
      const rsvp=await (await call(emailPath+"/view","POST",undefined,auth)).json();
      assert.equal(rsvp.venue,"Private place");assert.ok(rsvp.pass);
    }finally{setEmailSenderForTests(null);}



    assert.equal((await call("/clarion/celebrations","POST",owner,{template:"birthday",occasion:"graduation",title:"Invalid",startsAt:"2030-02-01T12:00:00.000Z",venue:"Private place"})).status,400);
    const birthday = await call("/clarion/celebrations", "POST", owner, { template: "birthday", title: "Synthetic birthday", startsAt: "2030-02-01T12:00:00.000Z", venue: "Birthday venue" });
    const birthdayId = (await birthday.json()).id as string;
    await call(`/clarion/celebrations/${birthdayId}/publish`, "POST", owner);
    const birthdayInvite = await call(`/clarion/celebrations/${birthdayId}/invites`, "POST", owner, { name: "Birthday Guest", phone: "+256700000007" });
    const birthdayToken = new URL((await birthdayInvite.json()).link, "https://example.test").searchParams.get("invite")!;
    const birthdayCode = await call(`/guest/celebration/${birthdayId}/code`, "POST", undefined, { invite: birthdayToken, phone: "+256700000007" });
    const birthdayProof = await redeemChallenge((await birthdayCode.json()).challenge, sentCode);
    if (!birthdayProof.ok) throw new Error("birthday proof failed");
    const birthdayAuth = { invite: birthdayToken, phone: "+256700000007", proof: birthdayProof.proof };
    await client.execute("INSERT INTO users(id,phone,name,password_hash,role) VALUES ('birthday_guest','+256700000007','Birthday guest','h','customer')");
    const birthdayGuest=await signToken({sub:"birthday_guest",role:"customer"});
    await saveChannelsConfig({celebrations:{birthdayRemindersEnabled:true,birthdayRemindersPush:true,birthdayReminderHour:8}});
    assert.equal((await call(`/guest/celebration/${birthdayId}/reminder`,"POST",birthdayGuest,{...birthdayAuth,enabled:true,push:true})).status,404,"organizer has not opted in");
    assert.equal((await call(`/clarion/celebrations/${birthdayId}/birthday-reminder/settings`,"POST",owner,{enabled:true})).status,200);
    assert.equal((await call(`/guest/celebration/${birthdayId}/reminder`,"POST",other,{...birthdayAuth,enabled:true,push:true})).status,404,"unrelated account cannot subscribe");
    assert.equal((await call(`/guest/celebration/${birthdayId}/reminder`,"POST",birthdayGuest,{...birthdayAuth,enabled:true,push:true})).status,200);
    assert.equal((await birthdayReminders("birthday_guest",new Date("2030-02-01T05:00:00Z"))).length,1);
    assert.equal((await birthdayReminders("other",new Date("2030-02-01T05:00:00Z"))).length,0);
    const delivered:string[]=[];
    const sender=async (userId:string,payload:{title:string;body:string;url:string})=>{assert.ok(!payload.title.includes("Synthetic birthday"));assert.equal(payload.url,"/clarion/celebrations");delivered.push(userId);return {status:"dispatched" as const,deliveredCount:1,failedCount:0};};
    await setPlatformEnvironment("live"); // disposable fixture and fake push transport only
    assert.equal((await sweepBirthdayReminders({now:new Date("2030-02-01T04:59:00Z"),sender})).dispatched,0);
    assert.equal((await sweepBirthdayReminders({now:new Date("2030-02-01T05:00:00Z"),sender})).dispatched,1);
    assert.equal((await sweepBirthdayReminders({now:new Date("2030-02-01T05:10:00Z"),sender})).dispatched,0);
    assert.deepEqual(delivered,["birthday_guest"]);
    await setPlatformEnvironment("sandbox");
    assert.equal((await call(`/clarion/celebrations/birthday-reminders/${birthdayId}/wish`,"POST",other,{text:"unauthorized"})).status,404);
    assert.equal((await call(`/clarion/celebrations/birthday-reminders/${birthdayId}/disable`,"POST",birthdayGuest)).status,200);
    assert.equal((await birthdayReminders("birthday_guest",new Date("2030-02-01T05:00:00Z"))).length,0);

    assert.equal((await call(`/guest/celebration/${birthdayId}/rsvp`, "POST", undefined, { ...birthdayAuth, answer: "yes" })).status, 409);
    assert.equal((await call(`/guest/celebration/${birthdayId}/wish`, "POST", undefined, { ...birthdayAuth, text: "Happy birthday!" })).status, 200);
    assert.equal((await call(`/guest/celebration/${birthdayId}/rsvp`, "POST", undefined, { ...birthdayAuth, answer: "yes" })).status, 200);
    const birthdayView = await call(`/guest/celebration/${birthdayId}/view`, "POST", undefined, birthdayAuth);
    assert.equal((await birthdayView.json()).wish, "Happy birthday!");
    const birthdayOwner = await call(`/clarion/celebrations/${birthdayId}`, "GET", owner);
    assert.equal((await birthdayOwner.json()).wishes.length, 1);
    const rosterBirthday=await call(`/clarion/celebrations/${birthdayId}/content`,"GET",owner);
    const wishId=(await rosterBirthday.json()).wishes[0].guest_id;
    assert.equal((await call(`/clarion/celebrations/${birthdayId}/content/moderate`,"POST",owner,{kind:"wish",id:wishId,hidden:true})).status,200);
    assert.equal((await (await call(`/guest/celebration/${birthdayId}/content`,"POST",undefined,birthdayAuth)).json()).wishes.length,0);
    assert.equal((await call(`/guest/celebration/${birthdayId}/reminder`,"POST",birthdayGuest,{...birthdayAuth,enabled:true,push:false})).status,200);
    const birthdayDetail=await call(`/clarion/celebrations/${birthdayId}`,"GET",owner);
    const birthdayGuestId=(await birthdayDetail.json()).guests[0].id;
    assert.equal((await call(`/clarion/celebrations/${birthdayId}/guests/${birthdayGuestId}/reissue`,"POST",owner)).status,200);
    assert.equal((await birthdayReminders("birthday_guest",new Date("2030-02-01T05:00:00Z"))).length,0,"reissue requires fresh reminder consent");
    assert.equal((await call(`/clarion/celebrations/${birthdayId}/cancel`,"POST",other)).status,404);
    assert.equal((await call(`/clarion/celebrations/${birthdayId}/cancel`,"POST",owner)).status,200);
    assert.equal((await call(`/guest/celebration/${birthdayId}/view`,"POST",undefined,birthdayAuth)).status,404);
    assert.equal((await call(`/clarion/celebrations/${birthdayId}/publish`,"POST",owner)).status,404);

  } finally {
    setSmsSenderForTests(null);
    setD1Binding(undefined);
    client.close();
  }
});
