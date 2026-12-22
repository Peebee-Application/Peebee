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
import { redeemChallenge } from "../lib/phone-proof.js";
import { saveChannelsConfig } from "../channels/settings.js";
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
  const app = new Hono().route("/v1", celebrationRoutes);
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
    const yes = await call(`/guest/celebration/${eventId}/rsvp`, "POST", undefined, { ...auth, answer: "yes" });
    assert.equal(yes.status, 200);
    const reopened = await call(`/guest/celebration/${eventId}/view`, "POST", undefined, auth);
    const reopenedData = await reopened.json();
    assert.equal(reopenedData.venue, "Private venue");
    const pass = reopenedData.pass as string;
    assert.ok(pass);
    assert.equal((await call(`/clarion/celebrations/${eventId}/check-in`, "POST", other, { pass })).status, 404);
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
