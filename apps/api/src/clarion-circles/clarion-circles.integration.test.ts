import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { importSPKI, jwtVerify } from "jose";

import { DEFAULT_LEARN_SETTINGS, type ClarionCircleMeetingsConfig } from "@peebee/shared";
import { buildClassroomMeeting, saveJitsiPrivateKey } from "../education/jitsi.js";
import { getCircleMeetingsReadiness, getClarionCircleMeetingsConfig, issueCircleMeetingCredentials } from "./settings.js";
import { runInPractice } from "../db/practice-context.js";
import { decryptSecret } from "../lib/crypto.js";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setSetting } from "../lib/settings.js";
import { clarionCirclesRoutes } from "./routes.js";
import { sweepClarionCircleMeetings } from "./scheduler.js";

async function setupTestDb() {
  process.env.JWT_SECRET = "test-clarion-circle-meetings-jwt-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) {
      await client.execute(sql);
    }
  }

  setD1Binding({
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            sql,
            args,
            async all() {
              const result = await client.execute({ sql, args: args as InArgs });
              return {
                results: result.rows,
                success: true,
                meta: { changes: result.rowsAffected, last_row_id: 0 },
              };
            },
          };
        },
      };
    },
    async batch(statements: { sql: string; args: InArgs }[]) {
      const results = await client.batch(statements, "write");
      return results.map((result) => ({
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: 0 },
      }));
    },
  } as unknown as D1Database);

  resetSchemaCache();
  invalidateSettingsCache();

  await client.execute(
    `INSERT INTO users (id, phone, name, password_hash, role, admin_role) VALUES
      ('u_admin', '+256700000001', 'Amina Admin', 'h', 'customer', NULL),
      ('u_host', '+256700000002', 'Grace Host', 'h', 'customer', NULL),
      ('u_member', '+256700000003', 'Peter Member', 'h', 'customer', NULL),
      ('u_outsider', '+256700000004', 'External User', 'h', 'customer', NULL),
      ('u_removed', '+256700000005', 'Removed Member', 'h', 'customer', NULL),
      ('u_platform_admin', '+256700000099', 'Platform Admin', 'h', 'admin', 'super_admin')`,
  );

  const [tAdmin, tHost, tMember, tOutsider, tRemoved, tPlatformAdmin] = await Promise.all([
    signToken({ sub: "u_admin", role: "customer" }),
    signToken({ sub: "u_host", role: "customer" }),
    signToken({ sub: "u_member", role: "customer" }),
    signToken({ sub: "u_outsider", role: "customer" }),
    signToken({ sub: "u_removed", role: "customer" }),
    signToken({ sub: "u_platform_admin", role: "admin" }),
  ]);

  const app = new Hono().route("/v1", clarionCirclesRoutes);
  const call = (path: string, method = "GET", token?: string, body?: unknown) =>
    app.request(`/v1${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "Content-Type": "application/json",
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  return {
    client,
    call,
    tokens: { tAdmin, tHost, tMember, tOutsider, tRemoved, tPlatformAdmin },
  };
}

test("Clarion Circle meetings: lifecycle, isolation, JaaS JWT scoping, moderation, delegation, and durable history", async () => {
  const { client, call, tokens } = await setupTestDb();
  const prevKey = process.env.CLARION_JAAS_PRIVATE_KEY;

  // Generate ephemeral test RSA-2048 keypair for RS256 JaaS JWT verification
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });

  try {
    // 1. Create two isolated Circles
    const c1Res = await call("/clarion/circles", "POST", tokens.tAdmin, {
      name: "Katabi Neighbours Circle",
      meetingCadence: "First Saturday 10:00",
    });
    assert.equal(c1Res.status, 201);
    const circleA = ((await c1Res.json()) as { circle: { id: string } }).circle;

    const c2Res = await call("/clarion/circles", "POST", tokens.tOutsider, {
      name: "Other Private Circle",
    });
    assert.equal(c2Res.status, 201);
    const circleB = ((await c2Res.json()) as { circle: { id: string } }).circle;

    // Add members to Circle A
    for (const uid of ["u_host", "u_member", "u_removed"]) {
      const addRes = await call(`/clarion/circles/${circleA.id}/members`, "POST", tokens.tAdmin, {
        userId: uid,
        role: "member",
      });
      assert.equal(addRes.status, 201);
    }

    // Privacy check: member listing NEVER includes phone numbers
    const memListRes = await call(`/clarion/circles/${circleA.id}/members`, "GET", tokens.tMember);
    assert.equal(memListRes.status, 200);
    const memText = await memListRes.text();
    assert.ok(!memText.includes("+2567000000"), "Phone numbers must never leak in Circle member responses");

    // Isolation check: outsider cannot view Circle A members or meetings; Circle A admin cannot view Circle B
    assert.equal((await call(`/clarion/circles/${circleA.id}/members`, "GET", tokens.tOutsider)).status, 403);
    assert.equal((await call(`/clarion/circles/${circleB.id}/meetings`, "GET", tokens.tAdmin)).status, 403);

    // 2. Schedule meeting: ordinary member rejected; Circle admin succeeds and designates u_host
    const startAt = new Date(Date.now() + 30 * 60_000).toISOString();
    assert.equal(
      (
        await call(`/clarion/circles/${circleA.id}/meetings`, "POST", tokens.tMember, {
          title: "Unauthorized schedule",
          scheduledStartAt: startAt,
        })
      ).status,
      403,
    );

    const schedRes = await call(`/clarion/circles/${circleA.id}/meetings`, "POST", tokens.tAdmin, {
      title: "Monthly SACCO Review",
      scheduledStartAt: startAt,
      autoStart: false,
      designatedHostUserId: "u_host",
      agenda: [{ text: "Attendance roll call" }, { text: "Cycle progress" }],
    });
    assert.equal(schedRes.status, 201);
    const meeting = ((await schedRes.json()) as { meeting: { id: string; status: string; canHost: boolean } }).meeting;
    assert.equal(meeting.status, "scheduled");

    // Designated host cannot add Circle members (host authority is meeting-scoped only!)
    assert.equal(
      (
        await call(`/clarion/circles/${circleA.id}/members`, "POST", tokens.tHost, {
          userId: "u_outsider",
          role: "member",
        })
      ).status,
      403,
    );

    // 3. Designated host starts meeting (idempotent); ordinary member cannot start
    assert.equal(
      (await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/start`, "POST", tokens.tMember)).status,
      403,
    );
    const start1 = await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/start`, "POST", tokens.tHost);
    assert.equal(start1.status, 200);
    const start2 = await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/start`, "POST", tokens.tAdmin);
    assert.equal(start2.status, 200);

    // 4. Fail-closed media credentials when feature is disabled (default OFF)
    const joinDisabledRes = await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/join`, "POST", tokens.tHost, {
      mode: "participate",
    });
    assert.equal(joinDisabledRes.status, 200);
    const joinDisabled = (await joinDisabledRes.json()) as {
      audioReady: boolean;
      media: unknown;
      audioUnavailableReason: string;
      participant: { isMuted: boolean };
    };
    assert.equal(joinDisabled.audioReady, false);
    assert.equal(joinDisabled.media, null);
    assert.equal(joinDisabled.audioUnavailableReason, "feature_disabled");
    assert.equal(joinDisabled.participant.isMuted, true, "Participants must always join muted");

    // 5. Platform Admin enables live meetings & configures JaaS Key ID + private key
    // Non-admin cannot change Admin config
    assert.equal(
      (await call("/admin/clarion/circle-meetings/config", "PUT", tokens.tAdmin, { enabled: true })).status,
      403,
    );
    process.env.CLARION_JAAS_PRIVATE_KEY = privateKey;

    const adminSaveRes = await call("/admin/clarion/circle-meetings/config", "PUT", tokens.tPlatformAdmin, {
      enabled: true,
      jitsiDomain: "8x8.vc",
      jitsiAppId: "vpaas-magic-cookie-testapp",
      jitsiKeyId: "test-key-1",
      tokenTtlMinutes: 15,
      reminderOffsetsMinutes: [15, 10, 5],
    });
    assert.equal(adminSaveRes.status, 200);
    const adminSaveBody = (await adminSaveRes.json()) as { readiness: { audioReady: boolean } };
    assert.equal(adminSaveBody.readiness.audioReady, true);

    // Verify activity log recorded the Admin change
    const actRows = await client.execute(
      "SELECT action FROM admin_activity_log WHERE action = 'clarion.circle_meetings.config.update'",
    );
    assert.equal(actRows.rows.length, 1);

    // 6. Join with signed short-lived RS256 JaaS JWT: verify moderator claim for host vs member
    const [hostJoinRes, memberJoinRes] = await Promise.all([
      call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/join`, "POST", tokens.tHost, { mode: "participate" }),
      call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/join`, "POST", tokens.tMember, { mode: "participate" }),
    ]);
    assert.equal(hostJoinRes.status, 200);
    assert.equal(memberJoinRes.status, 200);

    const hostJoin = (await hostJoinRes.json()) as {
      audioReady: boolean;
      media: { jwt: string; roomName: string; moderator: boolean; startWithAudioMuted: boolean };
    };
    const memberJoin = (await memberJoinRes.json()) as {
      audioReady: boolean;
      media: { jwt: string; roomName: string; moderator: boolean };
    };
    assert.equal(hostJoin.audioReady, true);
    assert.equal(hostJoin.media.moderator, true);
    assert.equal(hostJoin.media.startWithAudioMuted, true);
    assert.equal(memberJoin.media.moderator, false);
    assert.equal(hostJoin.media.roomName, memberJoin.media.roomName);

    // Cryptographically verify RS256 JWT claims with public key
    const spkiKey = await importSPKI(publicKey, "RS256");
    const hostVerified = await jwtVerify(hostJoin.media.jwt, spkiKey, { audience: "jitsi", issuer: "chat" });
    const hostCtx = hostVerified.payload.context as { user: { moderator: string }; features: { recording: string } };
    assert.equal(hostCtx.user.moderator, "true");
    assert.equal(hostCtx.features.recording, "false");
    assert.equal((hostVerified.payload.exp ?? 0) - (hostVerified.payload.iat ?? 0), 15 * 60);

    const memberVerified = await jwtVerify(memberJoin.media.jwt, spkiKey, { audience: "jitsi", issuer: "chat" });
    const memberCtx = memberVerified.payload.context as { user: { moderator: string } };
    assert.equal(memberCtx.user.moderator, "false");

    // 7. Moderation: ordinary member cannot mute; host can mute participant (one-way)
    assert.equal(
      (
        await call(
          `/clarion/circles/${circleA.id}/meetings/${meeting.id}/participants/u_host/mute`,
          "POST",
          tokens.tMember,
        )
      ).status,
      403,
    );
    const muteRes = await call(
      `/clarion/circles/${circleA.id}/meetings/${meeting.id}/participants/u_member/mute`,
      "POST",
      tokens.tHost,
    );
    assert.equal(muteRes.status, 200);
    const afterMute = (await muteRes.json()) as {
      meeting: { participants: Array<{ userId: string; isMuted: boolean; muteEnforcedAt: string | null }> };
    };
    const mutedMember = afterMute.meeting.participants.find((p) => p.userId === "u_member");
    assert.equal(mutedMember?.isMuted, true);
    assert.ok(mutedMember?.muteEnforcedAt);

    // 8. Host delegation during active meeting + revocation + Circle admin protection
    const grantRes = await call(
      `/clarion/circles/${circleA.id}/meetings/${meeting.id}/hosts/u_member`,
      "POST",
      tokens.tHost,
    );
    assert.equal(grantRes.status, 200);
    // Delegated member now gets moderator=true on token refresh
    const refreshRes = await call(
      `/clarion/circles/${circleA.id}/meetings/${meeting.id}/token`,
      "POST",
      tokens.tMember,
    );
    assert.equal(refreshRes.status, 200);
    const refreshed = (await refreshRes.json()) as { media: { moderator: boolean }; canHost: boolean };
    assert.equal(refreshed.canHost, true);
    assert.equal(refreshed.media.moderator, true);

    // Cannot revoke Circle admin's hosting authority
    assert.equal(
      (
        await call(
          `/clarion/circles/${circleA.id}/meetings/${meeting.id}/hosts/u_admin`,
          "DELETE",
          tokens.tHost,
        )
      ).status,
      400,
    );

    // Revoke delegated host
    assert.equal(
      (
        await call(
          `/clarion/circles/${circleA.id}/meetings/${meeting.id}/hosts/u_member`,
          "DELETE",
          tokens.tHost,
        )
      ).status,
      200,
    );

    // 9. Removed member loses access immediately
    assert.equal(
      (await call(`/clarion/circles/${circleA.id}/members/u_removed`, "DELETE", tokens.tAdmin)).status,
      200,
    );
    assert.equal(
      (await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/join`, "POST", tokens.tRemoved, { mode: "listen" })).status,
      403,
    );

    // 10. Agenda comments (member), Admin agenda edit, and live Host checkmarking
    const commentRes = await call(
      `/clarion/circles/${circleA.id}/meetings/${meeting.id}/agenda/ag-1/comments`,
      "POST",
      tokens.tMember,
      { body: "Please include the attendance sheet." },
    );
    assert.equal(commentRes.status, 201);

    // Admin updates agenda (adds item #3 and edits item #1)
    const adminAgendaRes = await call(
      `/clarion/circles/${circleA.id}/meetings/${meeting.id}/agenda`,
      "PATCH",
      tokens.tAdmin,
      {
        agenda: [
          { id: "ag-1", text: "Attendance roll call & opening", done: false },
          { id: "ag-2", text: "Cycle progress", done: false },
          { id: "ag-3", text: "Next meeting date", done: false },
        ],
      },
    );
    assert.equal(adminAgendaRes.status, 200);

    // Host checkmarks discussed item #1 live during the meeting
    const hostCheckRes = await call(
      `/clarion/circles/${circleA.id}/meetings/${meeting.id}/agenda`,
      "PATCH",
      tokens.tHost,
      {
        agenda: [
          { id: "ag-1", text: "Attendance roll call & opening", done: true },
          { id: "ag-2", text: "Cycle progress", done: false },
          { id: "ag-3", text: "Next meeting date", done: false },
        ],
      },
    );
    assert.equal(hostCheckRes.status, 200);
    const hostCheckBody = (await hostCheckRes.json()) as {
      meeting: { agenda: Array<{ id: string; done?: boolean; comments?: unknown[] }> };
    };
    assert.equal(hostCheckBody.meeting.agenda.length, 3);
    assert.equal(hostCheckBody.meeting.agenda[0]?.done, true);
    assert.equal(hostCheckBody.meeting.agenda[0]?.comments?.length, 1);

    // Persistent discussion & minutes
    const msgRes = await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/messages`, "POST", tokens.tMember, {
      body: "Agreed on next month savings target.",
    });
    assert.equal(msgRes.status, 201);

    // Ordinary member cannot publish minutes
    assert.equal(
      (
        await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/minutes`, "PUT", tokens.tMember, {
          summary: "Unauthorized minutes",
          publish: true,
        })
      ).status,
      403,
    );

    // 11. End meeting (idempotent); cannot restart or rejoin; token refresh returns 410
    assert.equal(
      (await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/end`, "POST", tokens.tMember)).status,
      403,
    );
    assert.equal(
      (await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/end`, "POST", tokens.tHost)).status,
      200,
    );
    assert.equal(
      (await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/end`, "POST", tokens.tAdmin)).status,
      200,
    );
    // Never resurrects ended meeting
    assert.equal(
      (await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/start`, "POST", tokens.tAdmin)).status,
      410,
    );
    assert.equal(
      (await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/join`, "POST", tokens.tMember, { mode: "listen" })).status,
      410,
    );
    assert.equal(
      (await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/token`, "POST", tokens.tHost)).status,
      410,
    );

    // Host publishes minutes with keyTakeaways, agenda-referenced decisions, and user-assigned follow-ups
    const minRes = await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}/minutes`, "PUT", tokens.tHost, {
      summary: "All members confirmed attendance.",
      keyTakeaways: ["100% member alignment on Saturday cadence"],
      decisions: [{ text: "Keep Saturday 10 AM cadence", agendaRef: "ag-3" }],
      followUps: [
        {
          item: "Send cycle report",
          assigneeUserId: "u_host",
          assigneeName: "Grace Host",
          dueDate: "2026-12-30",
          agendaRef: "ag-2",
        },
      ],
      publish: true,
    });
    assert.equal(minRes.status, 200);

    const detailReload = await call(`/clarion/circles/${circleA.id}/meetings/${meeting.id}`, "GET", tokens.tMember);
    assert.equal(detailReload.status, 200);
    const reloaded = (await detailReload.json()) as {
      meeting: {
        status: string;
        durationMinutes: number | null;
        attendeeCount: number;
        messages: unknown[];
        minutes: {
          status: string;
          keyTakeaways: string[];
          decisions: Array<{ text: string; agendaRef?: string | null }>;
          followUps: Array<{ item: string; assigneeUserId?: string | null; agendaRef?: string | null }>;
        };
      };
    };
    assert.equal(reloaded.meeting.status, "concluded");
    assert.ok((reloaded.meeting.durationMinutes ?? 0) >= 1);
    assert.equal(reloaded.meeting.attendeeCount, 2);
    assert.equal(reloaded.meeting.messages.length, 1);
    assert.equal(reloaded.meeting.minutes.status, "published");
    assert.deepEqual(reloaded.meeting.minutes.keyTakeaways, ["100% member alignment on Saturday cadence"]);
    assert.deepEqual(reloaded.meeting.minutes.decisions, [
      { text: "Keep Saturday 10 AM cadence", agendaRef: "ag-3" },
    ]);
    assert.equal(reloaded.meeting.minutes.followUps[0]?.assigneeUserId, "u_host");
    assert.equal(reloaded.meeting.minutes.followUps[0]?.agendaRef, "ag-2");
  } finally {
    if (prevKey === undefined) delete process.env.CLARION_JAAS_PRIVATE_KEY;
    else process.env.CLARION_JAAS_PRIVATE_KEY = prevKey;
    client.close();
  }
});

test("Clarion Circle meetings scheduler: 15/10/5m fake-clock reminders, retries, reschedule/cancel invalidation, auto-start, and no-show expiry", async () => {
  const { client, call, tokens } = await setupTestDb();
  try {
    // Enable live meetings + reminders via Admin
    assert.equal(
      (
        await call("/admin/clarion/circle-meetings/config", "PUT", tokens.tPlatformAdmin, {
          enabled: true,
          remindersEnabled: true,
          reminderOffsetsMinutes: [15, 10, 5],
          reminderChannels: { push: true, inApp: true },
          autoStartAllowed: true,
          noShowExpiryMinutes: 30,
        })
      ).status,
      200,
    );

    const cRes = await call("/clarion/circles", "POST", tokens.tAdmin, { name: "Kitoro Circle" });
    const circleId = ((await cRes.json()) as { circle: { id: string } }).circle.id;
    await call(`/clarion/circles/${circleId}/members`, "POST", tokens.tAdmin, { userId: "u_member", role: "member" });
    await call(`/clarion/circles/${circleId}/members`, "POST", tokens.tAdmin, { userId: "u_removed", role: "member" });

    // The schedule HTTP route uses the real clock; keep T0 in its future even on later CI dates.
    // Sweeps below still use explicit fake-clock offsets from this single anchor.
    const t0 = new Date(Date.now() + 24 * 60 * 60_000);
    const mRes = await call(`/clarion/circles/${circleId}/meetings`, "POST", tokens.tAdmin, {
      title: "Auto-Start Weekly Sync",
      scheduledStartAt: t0.toISOString(),
      autoStart: true,
    });
    assert.equal(mRes.status, 201);
    const scheduled = (await mRes.json()) as { meeting: { id: string; status: string } };
    assert.equal(scheduled.meeting.status, "scheduled");
    const meetingId = scheduled.meeting.id;

    const sentPushes: Array<{ userId: string; title: string; url: string }> = [];
    let failNextPush = true;

    const fakePushSender = async (userId: string, payload: { title: string; url: string }) => {
      if (failNextPush && userId === "u_member") {
        failNextPush = false;
        return { status: "failed" as const, deliveredCount: 0, failedCount: 1 };
      }
      sentPushes.push({ userId, title: payload.title, url: payload.url });
      return { status: "dispatched" as const, deliveredCount: 1, failedCount: 0 };
    };

    // At T-16m: nothing fires yet
    const r16 = await sweepClarionCircleMeetings({
      now: new Date(t0.getTime() - 16 * 60_000),
      pushSender: fakePushSender,
    });
    assert.equal(r16.remindersEnqueued, 0);
    assert.equal(sentPushes.length, 0);

    // At T-14m (inside 15m window): 3 members * 2 channels = 6 enqueued; 1 push fails (u_member)
    const r14 = await sweepClarionCircleMeetings({
      now: new Date(t0.getTime() - 14 * 60_000),
      pushSender: fakePushSender,
    });
    assert.equal(r14.remindersEnqueued, 6);
    assert.equal(r14.remindersFailed, 1);
    assert.equal(r14.remindersDispatched, 5);

    // Re-running at T-13m: 0 new enqueued, retries the 1 failed push for u_member, no duplicates!
    const r13 = await sweepClarionCircleMeetings({
      now: new Date(t0.getTime() - 13 * 60_000),
      pushSender: fakePushSender,
    });
    assert.equal(r13.remindersEnqueued, 0);
    assert.equal(r13.remindersDispatched, 1);
    assert.equal(r13.remindersFailed, 0);
    assert.equal(sentPushes.filter((p) => p.title === "Circle meeting in 15 min").length, 3);

    // Remove u_removed before 10m offset -> should NOT receive 10m or 5m reminders
    await call(`/clarion/circles/${circleId}/members/u_removed`, "DELETE", tokens.tAdmin);

    // At T-9m (inside 10m window): only 2 active members receive 10m reminders
    const r9 = await sweepClarionCircleMeetings({
      now: new Date(t0.getTime() - 9 * 60_000),
      pushSender: fakePushSender,
    });
    assert.equal(r9.remindersEnqueued, 4);
    assert.equal(sentPushes.filter((p) => p.title === "Circle meeting in 10 min").length, 2);
    assert.ok(!sentPushes.some((p) => p.userId === "u_removed" && p.title === "Circle meeting in 10 min"));

    // At T-4m (inside 5m window): 2 active members receive 5m reminders
    const r4 = await sweepClarionCircleMeetings({
      now: new Date(t0.getTime() - 4 * 60_000),
      pushSender: fakePushSender,
    });
    assert.equal(r4.remindersEnqueued, 4);
    assert.equal(sentPushes.filter((p) => p.title === "Circle meeting in 5 min").length, 2);

    // At T0: auto-starts the room (never auto-joins members)
    const r0 = await sweepClarionCircleMeetings({ now: t0, pushSender: fakePushSender });
    assert.equal(r0.autoStarted, 1);
    const detail = (await (await call(`/clarion/circles/${circleId}/meetings/${meetingId}`, "GET", tokens.tMember)).json()) as {
      meeting: { status: string; participants: unknown[] };
    };
    assert.equal(detail.meeting.status, "active");
    assert.equal(detail.meeting.participants.length, 0, "Auto-start must never auto-join members");

    // Member can join even when host is absent
    const joinAbsentHost = await call(`/clarion/circles/${circleId}/meetings/${meetingId}/join`, "POST", tokens.tMember, {
      mode: "participate",
    });
    assert.equal(joinAbsentHost.status, 200);

    // Test reschedule & cancellation invalidation + no-show expiry on a second meeting
    const t2 = new Date(t0.getTime() + 24 * 60 * 60_000);
    const m2Res = await call(`/clarion/circles/${circleId}/meetings`, "POST", tokens.tAdmin, {
      title: "Manual Start Meeting",
      scheduledStartAt: t2.toISOString(),
      autoStart: false,
    });
    const m2Id = ((await m2Res.json()) as { meeting: { id: string } }).meeting.id;

    // Reschedule +1 hour -> bumps schedule_version to 2
    const t2New = new Date(t2.getTime() + 60 * 60_000);
    const updRes = await call(`/clarion/circles/${circleId}/meetings/${m2Id}`, "PATCH", tokens.tAdmin, {
      scheduledStartAt: t2New.toISOString(),
    });
    assert.equal(updRes.status, 200);
    const updBody = (await updRes.json()) as { meeting: { scheduleVersion: number } };
    assert.equal(updBody.meeting.scheduleVersion, 2);

    // At old T2 - 14m: should NOT fire any reminder because meeting moved one hour later
    const rOld = await sweepClarionCircleMeetings({
      now: new Date(t2.getTime() - 14 * 60_000),
      pushSender: fakePushSender,
    });
    assert.equal(rOld.remindersEnqueued, 0);

    // At T2New + 31m (> 30m noShowExpiryMinutes): manual meeting expires to concluded
    const rNoShow = await sweepClarionCircleMeetings({
      now: new Date(t2New.getTime() + 31 * 60_000),
      pushSender: fakePushSender,
    });
    assert.equal(rNoShow.noShowExpired, 1);
    const m2After = (await (await call(`/clarion/circles/${circleId}/meetings/${m2Id}`, "GET", tokens.tAdmin)).json()) as {
      meeting: { status: string };
    };
    assert.equal(m2After.meeting.status, "concluded");
  } finally {
    client.close();
  }
});


test("Circles credentials: isolated RSA pairs, encrypted write-only uploads, permissions, rotation, removal and fail-closed readiness", async () => {
  const { client, call, tokens } = await setupTestDb();
  const names = ["JITSI_JAAS_PRIVATE_KEY", "CLARION_JAAS_PRIVATE_KEY", "CREDENTIALS_ENCRYPTION_KEY"] as const;
  const previous = names.map((name) => process.env[name]);
  const pair = () => crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const learnPair = pair();
  const circlesPair = pair();
  const endpoint = "/admin/clarion/circle-meetings/config";
  const save = (body: unknown) => call(endpoint, "PUT", tokens.tPlatformAdmin, body);
  const issue = (config: ClarionCircleMeetingsConfig) => issueCircleMeetingCredentials({
    config, circleId: "circle", meetingId: "meeting", roomSecret: "unguessable-room-secret-12345",
    userId: "u_member", displayName: "Member", moderator: false,
  });
  try {
    delete process.env.CLARION_JAAS_PRIVATE_KEY;
    process.env.CREDENTIALS_ENCRYPTION_KEY = "ephemeral-test-encryption-key";
    process.env.JITSI_JAAS_PRIVATE_KEY = learnPair.privateKey;
    await saveJitsiPrivateKey(learnPair.privateKey);
    await setSetting("learn_jitsi_app_id", "learn-app");
    await setSetting("learn_jitsi_key_id", "learn-key");
    await setSetting("learn_jitsi_domain", "learn.example.com");
    const learnStored = await client.execute("SELECT value FROM settings WHERE key = 'learn_jitsi_private_key_enc'");

    assert.equal((await call(endpoint)).status, 401);
    assert.equal((await call(endpoint, "PUT", tokens.tAdmin, { jitsiPrivateKey: circlesPair.privateKey })).status, 403);
    await client.execute("INSERT INTO users (id, phone, name, password_hash, role, admin_role) VALUES ('viewer', '+256700000088', 'Viewer', 'h', 'admin', 'support_manager')");
    const viewer = await signToken({ sub: "viewer", role: "admin" });
    assert.equal((await call(endpoint, "GET", viewer)).status, 200);
    for (const body of [{ jitsiPrivateKey: circlesPair.privateKey }, { jitsiPrivateKey: null }, { jitsiKeyId: "rotated" }]) {
      assert.equal((await call(endpoint, "PUT", viewer, body)).status, 403);
    }

    // Learn credentials alone must not make Circles ready, even with an override Key ID.
    await save({ enabled: true, jitsiKeyId: "circles-key" });
    assert.equal((await getCircleMeetingsReadiness()).credentialsConfigured, false);
    assert.equal((await issue(await getClarionCircleMeetingsConfig())).credentials, null);
    const incomplete = await save({ jitsiPrivateKey: circlesPair.privateKey });
    assert.equal(incomplete.status, 400);
    assert.equal((await incomplete.json() as { field: string }).field, "jitsiDomain");
    for (const [patch, field] of [
      [{ jitsiDomain: "https://8x8.vc" }, "jitsiDomain"],
      [{ jitsiDomain: "8x8.vc", jitsiAppId: "" }, "jitsiAppId"],
      [{ jitsiDomain: "8x8.vc", jitsiAppId: "circles-app", jitsiKeyId: "" }, "jitsiKeyId"],
      [{ jitsiDomain: "8x8.vc", jitsiAppId: "circles-app", jitsiKeyId: "other-app/key" }, "jitsiKeyId"],
    ] as const) {
      const rejected = await save({ ...patch, jitsiPrivateKey: circlesPair.privateKey });
      assert.equal(rejected.status, 400);
      const body = await rejected.text();
      assert.equal(JSON.parse(body).field, field);
      assert.ok(!body.includes(circlesPair.privateKey.split("\n")[1]));
    }

    const config = { jitsiDomain: "8x8.vc", jitsiAppId: "circles-app", jitsiKeyId: "circles-key" };
    const saved = await save({ ...config, jitsiPrivateKey: circlesPair.privateKey });
    assert.equal(saved.status, 200);
    const savedText = await saved.text();
    assert.ok(!savedText.includes("PRIVATE KEY") && !savedText.includes(circlesPair.privateKey.split("\n")[1]));
    assert.equal("jitsiPrivateKey" in JSON.parse(savedText).config, false);
    const ready = JSON.parse(savedText).readiness;
    assert.equal(ready.privateKeyValid, true);
    assert.equal(ready.credentialsConfigured, true);
    assert.equal(ready.providerConnectivity, "unverified");
    assert.equal(ready.privateKeySource, "admin");
    const encrypted = String((await client.execute("SELECT value FROM settings WHERE key = 'clarion_jaas_private_key_enc'")).rows[0].value);
    assert.ok(!encrypted.includes("PRIVATE KEY"));
    assert.ok(JSON.parse(await decryptSecret(encrypted)).pem.includes("PRIVATE KEY"));
    const fetchedText = await (await call(endpoint, "GET", viewer)).text();
    assert.ok(!fetchedText.includes("PRIVATE KEY") && !fetchedText.includes(encrypted));

    const circleMedia = (await issue(await getClarionCircleMeetingsConfig())).credentials!;
    const learnMedia = await buildClassroomMeeting({ ...DEFAULT_LEARN_SETTINGS, jitsiEnabled: true,
      jitsiDomain: "learn.example.com", jitsiAppId: "learn-app", jitsiKeyId: "learn-key" }, "session", { sub: "u_member" });
    assert.ok(circleMedia?.jwt && learnMedia?.jwt);
    const circlesPublic = await importSPKI(circlesPair.publicKey, "RS256");
    const learnPublic = await importSPKI(learnPair.publicKey, "RS256");
    assert.equal((await jwtVerify(circleMedia.jwt, circlesPublic)).protectedHeader.kid, "circles-app/circles-key");
    assert.equal((await jwtVerify(learnMedia.jwt, learnPublic)).protectedHeader.kid, "learn-app/learn-key");
    await assert.rejects(jwtVerify(circleMedia.jwt, learnPublic));
    await assert.rejects(jwtVerify(learnMedia.jwt, circlesPublic));

    // Identity edits cannot reuse a previously uploaded pair, even if env has a valid key.
    process.env.CLARION_JAAS_PRIVATE_KEY = circlesPair.privateKey;
    for (const patch of [{ jitsiKeyId: "other-key" }, { jitsiAppId: "other-app" }, { jitsiDomain: "other.example.com" }, { jitsiDomain: "" }, { jitsiKeyId: "wrong-app/key" }]) {
      const cfg = { ...await getClarionCircleMeetingsConfig(), ...patch };
      assert.equal((await getCircleMeetingsReadiness(cfg)).credentialsConfigured, false);
      assert.equal((await issue(cfg)).credentials, null);
    }
    const malformed = "-----BEGIN PRIVATE KEY-----\nnot-a-key\n-----END PRIVATE KEY-----";
    const ec = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1", privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const weak = crypto.generateKeyPairSync("rsa", { modulusLength: 1024, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    for (const invalid of [malformed, ec.privateKey, weak.privateKey, circlesPair.privateKey + learnPair.privateKey, " ", "x".repeat(16001)]) {
      const rejected = await save({ jitsiPrivateKey: invalid });
      assert.equal(rejected.status, 400);
      assert.ok(!(await rejected.text()).includes(invalid.trim() || "never-match"));
    }
    assert.equal((await getCircleMeetingsReadiness()).credentialsConfigured, true, "Failed uploads preserve existing key");
    delete process.env.CREDENTIALS_ENCRYPTION_KEY;
    const encryptionUnavailable = await save({ jitsiPrivateKey: circlesPair.privateKey });
    assert.equal(encryptionUnavailable.status, 503);
    assert.equal((await encryptionUnavailable.json() as { error: string }).error, "circles_encryption_unavailable");
    assert.equal((await getCircleMeetingsReadiness()).privateKeyValid, false, "No decrypt key must not fall back to Worker secret");
    process.env.CREDENTIALS_ENCRYPTION_KEY = "ephemeral-test-encryption-key";

    // Explicit removal disables env fallback; rotation stores and binds a replacement atomically.
    assert.equal((await save({ jitsiPrivateKey: null })).status, 200);
    assert.equal((await getCircleMeetingsReadiness()).hasPrivateKey, false);
    assert.equal((await issue(await getClarionCircleMeetingsConfig())).credentials, null);
    const pkcs1 = crypto.createPrivateKey(circlesPair.privateKey).export({ type: "pkcs1", format: "pem" }).toString();
    assert.equal((await save({ jitsiPrivateKey: pkcs1, jitsiKeyId: "rotated-key" })).status, 200);
    const rotated = (await issue(await getClarionCircleMeetingsConfig())).credentials!;
    assert.equal((await jwtVerify(rotated.jwt, circlesPublic)).protectedHeader.kid, "circles-app/rotated-key");
    const practice = await runInPractice(() => issue({ ...JSON.parse(savedText).config, enabled: true }));
    assert.equal(practice.credentials, null);
    assert.equal(practice.unavailableReason, "practice_mode");
    assert.equal((await runInPractice(() => save({ jitsiPrivateKey: null }))).status, 403);
    assert.equal((await getCircleMeetingsReadiness()).credentialsConfigured, true);

    await setSetting("clarion_jaas_private_key_enc", "corrupt");
    assert.equal((await getCircleMeetingsReadiness()).privateKeyValid, false);
    assert.equal((await issue(await getClarionCircleMeetingsConfig())).credentials, null);
    await setSetting("clarion_jaas_private_key_enc", "");
    process.env.CLARION_JAAS_PRIVATE_KEY = malformed;
    assert.equal((await getCircleMeetingsReadiness()).credentialsConfigured, false);
    assert.equal((await issue(await getClarionCircleMeetingsConfig())).credentials, null);
    process.env.CLARION_JAAS_PRIVATE_KEY = circlesPair.privateKey;
    assert.equal((await getCircleMeetingsReadiness()).privateKeySource, "worker");
    assert.equal((await getCircleMeetingsReadiness()).credentialsConfigured, true);
    const logs = JSON.stringify((await client.execute("SELECT * FROM admin_activity_log")).rows);
    for (const secret of [circlesPair.privateKey, learnPair.privateKey, encrypted, circlesPair.privateKey.split("\n")[1]]) assert.ok(!logs.includes(secret));
    assert.ok(logs.includes("saved_or_rotated") && logs.includes("removed"));
    assert.equal((await client.execute("SELECT value FROM settings WHERE key = 'learn_jitsi_private_key_enc'")).rows[0].value, learnStored.rows[0].value);
  } finally {
    names.forEach((name, i) => { if (previous[i] === undefined) delete process.env[name]; else process.env[name] = previous[i]; });
    client.close();
  }
});
