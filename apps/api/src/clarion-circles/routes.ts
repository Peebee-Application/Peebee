import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { clientIp } from "../lib/ratelimit.js";
import {
  addCircleMember,
  cancelMeeting,
  CircleMeetingError,
  createCircle,
  endMeeting,
  getMeetingDetail,
  grantMeetingHost,
  heartbeatParticipant,
  isCircleMeetingsSchemaReady,
  joinMeeting,
  leaveMeeting,
  leaveCircleMembership,
  listCircleMeetings,
  listCircleMembers,
  listUserCircles,
  listUserInAppReminders,
  muteParticipant,
  postAgendaComment,
  postMeetingMessage,
  refreshMeetingCredentials,
  removeCircleMember,
  revokeMeetingHost,
  saveMeetingMinutes,
  scheduleMeeting,
  startMeeting,
  updateMeeting,
  updateMeetingAgenda,
} from "./service.js";
import {
  CircleCredentialError,
  getClarionCircleMeetingsConfig,
  getCircleMeetingsReadiness,
  saveClarionCircleMeetingsConfig,
} from "./settings.js";

export const clarionCirclesRoutes = new Hono();

function handleCircleError(c: import("hono").Context, err: unknown) {
  if (err instanceof CircleMeetingError) {
    return c.json({ error: err.message, code: err.code }, err.status);
  }
  throw err;
}

const createCircleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).optional().nullable(),
  meetingCadence: z.string().trim().max(120).optional().nullable(),
  timezone: z.string().trim().max(64).optional().nullable(),
});

const addMemberSchema = z.object({
  userId: z.string().trim().min(1).max(120),
  role: z.enum(["admin", "member"]).optional(),
});

const agendaItemSchema = z.object({
  id: z.string().trim().max(64).optional(),
  text: z.string().trim().min(1).max(240),
  done: z.boolean().optional(),
});

const updateAgendaSchema = z.object({
  agenda: z.array(agendaItemSchema).max(20),
});

const agendaCommentSchema = z.object({
  body: z.string().trim().min(1).max(500),
});

const scheduleMeetingSchema = z.object({
  title: z.string().trim().min(2).max(140),
  scheduledStartAt: z.string().trim().min(10).max(64),
  scheduledEndAt: z.string().trim().max(64).optional().nullable(),
  timezone: z.string().trim().max(64).optional().nullable(),
  autoStart: z.boolean().optional(),
  designatedHostUserId: z.string().trim().max(120).optional().nullable(),
  agenda: z.array(agendaItemSchema).max(20).optional(),
});

const updateMeetingSchema = z.object({
  title: z.string().trim().min(2).max(140).optional(),
  scheduledStartAt: z.string().trim().min(10).max(64).optional(),
  scheduledEndAt: z.string().trim().max(64).optional().nullable(),
  timezone: z.string().trim().max(64).optional(),
  autoStart: z.boolean().optional(),
  designatedHostUserId: z.string().trim().min(1).max(120).optional(),
  agenda: z.array(agendaItemSchema).max(20).optional(),
});

const joinSchema = z.object({
  mode: z.enum(["participate", "listen"]).default("participate"),
});

const heartbeatSchema = z.object({
  isMuted: z.boolean().optional(),
  isSpeaking: z.boolean().optional(),
  joinMode: z.enum(["participate", "listen"]).optional(),
  jitsiParticipantId: z.string().trim().max(128).optional().nullable(),
});

const messageSchema = z.object({
  body: z.string().trim().min(1).max(1000),
});

const decisionSchema = z.union([
  z.string().trim().min(1).max(300),
  z.object({
    text: z.string().trim().min(1).max(300),
    agendaRef: z.string().trim().max(64).optional().nullable(),
  }),
]);

const followUpSchema = z.object({
  item: z.string().trim().min(1).max(300),
  assigneeUserId: z.string().trim().max(120).optional().nullable(),
  assigneeName: z.string().trim().max(100).optional().nullable(),
  dueDate: z.string().trim().max(32).optional().nullable(),
  agendaRef: z.string().trim().max(64).optional().nullable(),
});

const minutesSchema = z.object({
  summary: z.string().max(4000),
  keyTakeaways: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  decisions: z.array(decisionSchema).max(30).optional(),
  followUps: z.array(followUpSchema).max(30).optional(),
  publish: z.boolean().optional(),
});

const adminConfigSchema = z
  .object({
    enabled: z.boolean().optional(),
    remindersEnabled: z.boolean().optional(),
    reminderOffsetsMinutes: z.array(z.number().int().min(1).max(1440)).min(1).max(6).optional(),
    reminderChannels: z
      .object({
        push: z.boolean().optional(),
        inApp: z.boolean().optional(),
      })
      .optional(),
    autoStartAllowed: z.boolean().optional(),
    noShowExpiryMinutes: z.number().int().min(5).max(240).optional(),
    maxDurationMinutes: z.number().int().min(15).max(480).optional(),
    tokenTtlMinutes: z.number().int().min(5).max(60).optional(),
    presenceTimeoutSeconds: z.number().int().min(15).max(300).optional(),
    jitsiDomain: z.string().trim().max(120).optional(),
    jitsiAppId: z.string().trim().max(160).optional(),
    jitsiKeyId: z.string().trim().max(160).optional(),
    jitsiPrivateKey: z.string().min(1).max(16000).nullable().optional(),
    jitsiRoomPrefix: z.string().trim().max(40).optional(),
  })
  .strict();

// ─── Authenticated Member Routes (No Public Discovery) ─────────────────────

clarionCirclesRoutes.get("/clarion/circles", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const [data, config, reminders] = await Promise.all([
      listUserCircles(user.sub),
      getClarionCircleMeetingsConfig(),
      listUserInAppReminders(user.sub),
    ]);
    const readiness = await getCircleMeetingsReadiness(config);
    return c.json({
      circles: data.circles,
      reminders,
      serverNow: data.serverNow,
      liveMeetingsEnabled: config.enabled,
      audioReady: config.enabled && readiness.audioReady,
    });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.post("/clarion/circles", requireAuth, async (c) => {
  try {
    const parsed = createCircleSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid circle details", issues: parsed.error.issues }, 400);
    const user = c.get("user");
    const circle = await createCircle({
      creatorUserId: user.sub,
      creatorName: user.name || "Circle Admin",
      ...parsed.data,
    });
    return c.json({ circle }, 201);
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.get("/clarion/circles/:circleId/members", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const members = await listCircleMembers(c.req.param("circleId")!, user.sub);
    return c.json({ members });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.post("/clarion/circles/:circleId/members", requireAuth, async (c) => {
  try {
    const parsed = addMemberSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid member details", issues: parsed.error.issues }, 400);
    const user = c.get("user");
    const member = await addCircleMember({
      circleId: c.req.param("circleId")!,
      actorUserId: user.sub,
      targetUserId: parsed.data.userId,
      role: parsed.data.role,
    });
    return c.json({ member }, 201);
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.delete("/clarion/circles/:circleId/members/:userId", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    await removeCircleMember({
      circleId: c.req.param("circleId")!,
      actorUserId: user.sub,
      targetUserId: c.req.param("userId")!,
    });
    return c.json({ ok: true });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.post("/clarion/circles/:circleId/leave",requireAuth,async c=>{
 try {await leaveCircleMembership(c.req.param("circleId")!,c.get("user").sub);return c.json({ok:true});}
 catch(err){return handleCircleError(c,err);}
});

clarionCirclesRoutes.get("/clarion/circles/:circleId/meetings", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const data = await listCircleMeetings(c.req.param("circleId")!, user.sub);
    return c.json(data);
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.post("/clarion/circles/:circleId/meetings", requireAuth, async (c) => {
  try {
    const parsed = scheduleMeetingSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid meeting schedule", issues: parsed.error.issues }, 400);
    const user = c.get("user");
    const meeting = await scheduleMeeting({
      circleId: c.req.param("circleId")!,
      actorUserId: user.sub,
      ...parsed.data,
      agenda: parsed.data.agenda?.map((item, idx) => ({
        id: item.id || `ag-${idx + 1}`,
        text: item.text,
        done: item.done,
      })),
    });
    return c.json({ meeting }, 201);
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.get("/clarion/circles/:circleId/meetings/:meetingId", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const meeting = await getMeetingDetail(c.req.param("circleId")!, c.req.param("meetingId")!, user.sub);
    return c.json({ meeting });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.patch("/clarion/circles/:circleId/meetings/:meetingId", requireAuth, async (c) => {
  try {
    const parsed = updateMeetingSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid meeting update", issues: parsed.error.issues }, 400);
    const user = c.get("user");
    const meeting = await updateMeeting({
      circleId: c.req.param("circleId")!,
      meetingId: c.req.param("meetingId")!,
      actorUserId: user.sub,
      ...parsed.data,
      agenda: parsed.data.agenda?.map((item, idx) => ({
        id: item.id || `ag-${idx + 1}`,
        text: item.text,
        done: item.done,
      })),
    });
    return c.json({ meeting });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.patch("/clarion/circles/:circleId/meetings/:meetingId/agenda", requireAuth, async (c) => {
  try {
    const parsed = updateAgendaSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid agenda items", issues: parsed.error.issues }, 400);
    const user = c.get("user");
    const meeting = await updateMeetingAgenda({
      circleId: c.req.param("circleId")!,
      meetingId: c.req.param("meetingId")!,
      actorUserId: user.sub,
      agenda: parsed.data.agenda,
    });
    return c.json({ meeting });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.post(
  "/clarion/circles/:circleId/meetings/:meetingId/agenda/:agendaItemId/comments",
  requireAuth,
  async (c) => {
    try {
      const parsed = agendaCommentSchema.safeParse(await c.req.json().catch(() => ({})));
      if (!parsed.success) return c.json({ error: "Invalid comment", issues: parsed.error.issues }, 400);
      const user = c.get("user");
      const comment = await postAgendaComment({
        circleId: c.req.param("circleId")!,
        meetingId: c.req.param("meetingId")!,
        agendaItemId: c.req.param("agendaItemId")!,
        userId: user.sub,
        body: parsed.data.body,
      });
      return c.json({ comment }, 201);
    } catch (err) {
      return handleCircleError(c, err);
    }
  },
);

clarionCirclesRoutes.post("/clarion/circles/:circleId/meetings/:meetingId/cancel", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const meeting = await cancelMeeting({
      circleId: c.req.param("circleId")!,
      meetingId: c.req.param("meetingId")!,
      actorUserId: user.sub,
    });
    return c.json({ meeting });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.post("/clarion/circles/:circleId/meetings/:meetingId/start", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const meeting = await startMeeting({
      circleId: c.req.param("circleId")!,
      meetingId: c.req.param("meetingId")!,
      actorUserId: user.sub,
    });
    return c.json({ meeting });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.post("/clarion/circles/:circleId/meetings/:meetingId/end", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const meeting = await endMeeting({
      circleId: c.req.param("circleId")!,
      meetingId: c.req.param("meetingId")!,
      actorUserId: user.sub,
    });
    return c.json({ meeting });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.post("/clarion/circles/:circleId/meetings/:meetingId/join", requireAuth, async (c) => {
  try {
    const parsed = joinSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid join mode", issues: parsed.error.issues }, 400);
    const user = c.get("user");
    const result = await joinMeeting({
      circleId: c.req.param("circleId")!,
      meetingId: c.req.param("meetingId")!,
      userId: user.sub,
      mode: parsed.data.mode,
    });
    return c.json(result);
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.post("/clarion/circles/:circleId/meetings/:meetingId/token", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const result = await refreshMeetingCredentials({
      circleId: c.req.param("circleId")!,
      meetingId: c.req.param("meetingId")!,
      userId: user.sub,
    });
    return c.json(result);
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.post("/clarion/circles/:circleId/meetings/:meetingId/heartbeat", requireAuth, async (c) => {
  try {
    const parsed = heartbeatSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid heartbeat", issues: parsed.error.issues }, 400);
    const user = c.get("user");
    const meeting = await heartbeatParticipant({
      circleId: c.req.param("circleId")!,
      meetingId: c.req.param("meetingId")!,
      userId: user.sub,
      ...parsed.data,
    });
    return c.json({ meeting });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.post("/clarion/circles/:circleId/meetings/:meetingId/leave", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    await leaveMeeting({
      circleId: c.req.param("circleId")!,
      meetingId: c.req.param("meetingId")!,
      userId: user.sub,
    });
    return c.json({ ok: true });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

// One-way moderation: mute only. Remote unmute is intentionally never supported.
clarionCirclesRoutes.post(
  "/clarion/circles/:circleId/meetings/:meetingId/participants/:targetUserId/mute",
  requireAuth,
  async (c) => {
    try {
      const user = c.get("user");
      const meeting = await muteParticipant({
        circleId: c.req.param("circleId")!,
        meetingId: c.req.param("meetingId")!,
        actorUserId: user.sub,
        targetUserId: c.req.param("targetUserId")!,
      });
      return c.json({ meeting });
    } catch (err) {
      return handleCircleError(c, err);
    }
  },
);

clarionCirclesRoutes.post(
  "/clarion/circles/:circleId/meetings/:meetingId/hosts/:targetUserId",
  requireAuth,
  async (c) => {
    try {
      const user = c.get("user");
      const meeting = await grantMeetingHost({
        circleId: c.req.param("circleId")!,
        meetingId: c.req.param("meetingId")!,
        actorUserId: user.sub,
        targetUserId: c.req.param("targetUserId")!,
      });
      return c.json({ meeting });
    } catch (err) {
      return handleCircleError(c, err);
    }
  },
);

clarionCirclesRoutes.delete(
  "/clarion/circles/:circleId/meetings/:meetingId/hosts/:targetUserId",
  requireAuth,
  async (c) => {
    try {
      const user = c.get("user");
      const meeting = await revokeMeetingHost({
        circleId: c.req.param("circleId")!,
        meetingId: c.req.param("meetingId")!,
        actorUserId: user.sub,
        targetUserId: c.req.param("targetUserId")!,
      });
      return c.json({ meeting });
    } catch (err) {
      return handleCircleError(c, err);
    }
  },
);

clarionCirclesRoutes.post("/clarion/circles/:circleId/meetings/:meetingId/messages", requireAuth, async (c) => {
  try {
    const parsed = messageSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid message", issues: parsed.error.issues }, 400);
    const user = c.get("user");
    const message = await postMeetingMessage({
      circleId: c.req.param("circleId")!,
      meetingId: c.req.param("meetingId")!,
      userId: user.sub,
      body: parsed.data.body,
    });
    return c.json({ message }, 201);
  } catch (err) {
    return handleCircleError(c, err);
  }
});

clarionCirclesRoutes.put("/clarion/circles/:circleId/meetings/:meetingId/minutes", requireAuth, async (c) => {
  try {
    const parsed = minutesSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid minutes", issues: parsed.error.issues }, 400);
    const user = c.get("user");
    const minutes = await saveMeetingMinutes({
      circleId: c.req.param("circleId")!,
      meetingId: c.req.param("meetingId")!,
      actorUserId: user.sub,
      ...parsed.data,
    });
    return c.json({ minutes });
  } catch (err) {
    return handleCircleError(c, err);
  }
});

// ─── Peebee Admin: Clarion → Circles Meetings Configuration ────────────────

const adminViewGate = [requireAuth, requireRole("admin"), requirePermission("channels.view")] as const;
const adminManageGate = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;

clarionCirclesRoutes.get("/admin/clarion/circle-meetings/config", ...adminViewGate, async (c) => {
  const config = await getClarionCircleMeetingsConfig();
  const readiness = await getCircleMeetingsReadiness(config);
  const schemaReady = await isCircleMeetingsSchemaReady();

  let stats = { circles: 0, scheduledMeetings: 0, activeMeetings: 0, remindersDispatched: 0, remindersFailed: 0 };
  if (schemaReady) {
    const [cir, sch, act, remOk, remFail] = await Promise.all([
      db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_circles WHERE status = 'active'", args: [] }),
      db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_circle_meetings WHERE status = 'scheduled'", args: [] }),
      db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_circle_meetings WHERE status = 'active'", args: [] }),
      db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_circle_meeting_reminders WHERE status = 'dispatched'", args: [] }),
      db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_circle_meeting_reminders WHERE status = 'failed'", args: [] }),
    ]);
    stats = {
      circles: Number(cir.rows[0]?.n ?? 0),
      scheduledMeetings: Number(sch.rows[0]?.n ?? 0),
      activeMeetings: Number(act.rows[0]?.n ?? 0),
      remindersDispatched: Number(remOk.rows[0]?.n ?? 0),
      remindersFailed: Number(remFail.rows[0]?.n ?? 0),
    };
  }

  return c.json({ config, readiness, schemaReady, stats });
});

clarionCirclesRoutes.put("/admin/clarion/circle-meetings/config", ...adminManageGate, async (c) => {
  const parsed = adminConfigSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: "Invalid Circle meetings settings", issues: parsed.error.issues }, 400);
  }

  const { jitsiPrivateKey, ...policy } = parsed.data;
  const patch = {
    ...policy,
    ...(parsed.data.reminderChannels
      ? {
          reminderChannels: {
            push: parsed.data.reminderChannels.push,
            inApp: parsed.data.reminderChannels.inApp,
          },
        }
      : {}),
  };

  let change;
  try {
    change = await saveClarionCircleMeetingsConfig(
      patch as Parameters<typeof saveClarionCircleMeetingsConfig>[0], jitsiPrivateKey,
    );
  } catch (error) {
    if (error instanceof CircleCredentialError) return c.json({ error: error.code, message: error.message, ...(error.field ? { field: error.field } : {}) }, error.status);
    // Never return or log arbitrary crypto/database errors: they may contain input.
    return c.json({ error: "circles_settings_unavailable", message: "Circles settings could not be stored. Please try again or contact the API administrator." }, 503);
  }
  const { before, after } = change;
  const readiness = await getCircleMeetingsReadiness(after);
  const actor = c.get("user");

  await logActivity({
    actor,
    action: "clarion.circle_meetings.config.update",
    entityType: "settings",
    entityId: "clarion_circle_meetings_config",
    summary: `Updated Clarion Circle meetings policy (enabled=${after.enabled}, offsets=${after.reminderOffsetsMinutes.join("/")})`,
    before,
    after: { ...after, privateKeyAction: jitsiPrivateKey === undefined ? "unchanged" : jitsiPrivateKey === null ? "removed" : "saved_or_rotated" },
    ip: clientIp(c),
  });

  return c.json({ config: after, readiness });
});
