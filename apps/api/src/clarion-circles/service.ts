import crypto from "node:crypto";
import type {
  CircleMeetingJoinMode,
  CircleMeetingStatus,
  CircleMemberRole,
  ClarionCircleInAppReminderView,
  ClarionCircleMeetingAgendaCommentView,
  ClarionCircleMeetingAgendaItem,
  ClarionCircleMeetingDecision,
  ClarionCircleMeetingDetail,
  ClarionCircleMeetingFollowUp,
  ClarionCircleMeetingJoinResponse,
  ClarionCircleMeetingMessageView,
  ClarionCircleMeetingMinutesView,
  ClarionCircleMeetingParticipantView,
  ClarionCircleMeetingSummary,
  ClarionCircleMemberView,
  ClarionCircleView,
} from "@peebee/shared";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import {
  getClarionCircleMeetingsConfig,
  getCircleMeetingsReadiness,
  issueCircleMeetingCredentials,
} from "./settings.js";

export class CircleMeetingError extends Error {
  constructor(
    public readonly status: 400 | 403 | 404 | 409 | 410 | 503,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function nowIso(now?: Date): string {
  return (now ?? new Date()).toISOString();
}

function newRoomSecret(): string {
  return crypto.randomBytes(16).toString("hex");
}

function parseJsonArray<T>(raw: unknown): T[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export async function isCircleMeetingsSchemaReady(): Promise<boolean> {
  return hasTable("clarion_circle_meetings");
}

export async function assertSchemaReady(): Promise<void> {
  if (!(await isCircleMeetingsSchemaReady())) {
    throw new CircleMeetingError(
      503,
      "migrations_pending",
      "Clarion Circle meetings database tables are not yet migrated.",
    );
  }
}

async function recordAudit(opts: {
  circleId: string;
  meetingId?: string | null;
  actorUserId?: string | null;
  actorName?: string | null;
  action: string;
  targetUserId?: string | null;
  details?: Record<string, unknown>;
  now?: Date;
}): Promise<void> {
  await db.execute({
    sql: `INSERT INTO clarion_circle_meeting_audit
          (id, circle_id, meeting_id, actor_user_id, actor_name, action, target_user_id, details_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      newId("cma"),
      opts.circleId,
      opts.meetingId ?? null,
      opts.actorUserId ?? null,
      opts.actorName ?? null,
      opts.action,
      opts.targetUserId ?? null,
      opts.details ? JSON.stringify(opts.details) : null,
      nowIso(opts.now),
    ],
  });
}

export interface ActiveMembership {
  circleId: string;
  userId: string;
  role: CircleMemberRole;
  displayName: string;
}

export async function getActiveMembership(circleId: string, userId: string): Promise<ActiveMembership | null> {
  const res = await db.execute({
    sql: `SELECT m.circle_id, m.user_id, m.role, COALESCE(u.name, 'Circle Member') AS display_name
          FROM clarion_circle_members m
          JOIN clarion_circles c ON c.id = m.circle_id AND c.status = 'active'
          JOIN users u ON u.id = m.user_id
          WHERE m.circle_id = ? AND m.user_id = ? AND m.status = 'active'`,
    args: [circleId, userId],
  });
  const row = res.rows[0];
  if (!row) return null;
  return {
    circleId: String(row.circle_id),
    userId: String(row.user_id),
    role: row.role === "admin" ? "admin" : "member",
    displayName: String(row.display_name || "Circle Member"),
  };
}

export async function requireActiveMembership(circleId: string, userId: string): Promise<ActiveMembership> {
  const member = await getActiveMembership(circleId, userId);
  if (!member) {
    throw new CircleMeetingError(403, "not_circle_member", "You do not have access to this private Circle.");
  }
  return member;
}

export async function requireCircleAdmin(circleId: string, userId: string): Promise<ActiveMembership> {
  const member = await requireActiveMembership(circleId, userId);
  if (member.role !== "admin") {
    throw new CircleMeetingError(403, "circle_admin_required", "Only Circle administrators can perform this action.");
  }
  return member;
}

async function getMeetingRow(circleId: string, meetingId: string): Promise<Record<string, unknown>> {
  const res = await db.execute({
    sql: `SELECT m.*,
                 dh.name AS designated_host_name,
                 ah.name AS active_host_name
          FROM clarion_circle_meetings m
          LEFT JOIN users dh ON dh.id = m.designated_host_user_id
          LEFT JOIN users ah ON ah.id = m.active_host_user_id
          WHERE m.id = ? AND m.circle_id = ?`,
    args: [meetingId, circleId],
  });
  const row = res.rows[0];
  if (!row) {
    throw new CircleMeetingError(404, "meeting_not_found", "Meeting not found in this Circle.");
  }
  return row as Record<string, unknown>;
}

async function getActiveDelegatedHostIds(meetingId: string, circleId: string): Promise<string[]> {
  const res = await db.execute({
    sql: `SELECT h.user_id
          FROM clarion_circle_meeting_hosts h
          JOIN clarion_circle_members m
            ON m.circle_id = ? AND m.user_id = h.user_id AND m.status = 'active'
          WHERE h.meeting_id = ? AND h.revoked_at IS NULL`,
    args: [circleId, meetingId],
  });
  return res.rows.map((r) => String(r.user_id));
}

export async function hasMeetingHostAuthority(
  member: ActiveMembership,
  meetingRow: Record<string, unknown>,
  delegatedHostIds?: string[],
): Promise<boolean> {
  if (member.role === "admin") return true;
  if (meetingRow.designated_host_user_id && String(meetingRow.designated_host_user_id) === member.userId) {
    return true;
  }
  const delegated =
    delegatedHostIds ?? (await getActiveDelegatedHostIds(String(meetingRow.id), member.circleId));
  return delegated.includes(member.userId);
}

/**
 * If a scheduled meeting has auto_start enabled and its scheduled_start_at has arrived,
 * idempotently activate it. Never auto-joins members or activates microphones.
 */
export async function maybeAutoStartMeeting(
  circleId: string,
  meetingId: string,
  now?: Date,
): Promise<boolean> {
  const currentIso = nowIso(now);
  const res = await db.execute({
    sql: `UPDATE clarion_circle_meetings
          SET status = 'active',
              started_at = COALESCE(started_at, ?),
              started_by = COALESCE(started_by, 'system:auto_start'),
              active_host_user_id = COALESCE(active_host_user_id, designated_host_user_id),
              updated_at = ?
          WHERE id = ?
            AND circle_id = ?
            AND status = 'scheduled'
            AND auto_start = 1
            AND scheduled_start_at <= ?`,
    args: [currentIso, currentIso, meetingId, circleId, currentIso],
  });
  if ((res.rowsAffected ?? 0) > 0) {
    await recordAudit({
      circleId,
      meetingId,
      actorUserId: null,
      actorName: "System Auto-Start",
      action: "meeting.auto_started",
      details: { startedAt: currentIso },
      now,
    });
    return true;
  }
  return false;
}

export async function createCircle(opts: {
  creatorUserId: string;
  creatorName: string;
  name: string;
  description?: string | null;
  meetingCadence?: string | null;
  timezone?: string | null;
  now?: Date;
}): Promise<ClarionCircleView> {
  await assertSchemaReady();
  const id = newId("cir");
  const ts = nowIso(opts.now);
  const tz = (opts.timezone || "Africa/Kampala").trim().slice(0, 64);

  await executeBatch([
    {
      sql: `INSERT INTO clarion_circles (id, name, description, meeting_cadence, timezone, created_by, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      args: [
        id,
        opts.name.trim(),
        opts.description?.trim() || null,
        opts.meetingCadence?.trim() || null,
        tz,
        opts.creatorUserId,
        ts,
        ts,
      ],
    },
    {
      sql: `INSERT INTO clarion_circle_members (id, circle_id, user_id, role, status, joined_at)
            VALUES (?, ?, ?, 'admin', 'active', ?)`,
      args: [newId("cm"), id, opts.creatorUserId, ts],
    },
  ]);

  await recordAudit({
    circleId: id,
    actorUserId: opts.creatorUserId,
    actorName: opts.creatorName,
    action: "circle.created",
    details: { name: opts.name.trim() },
    now: opts.now,
  });

  return {
    id,
    name: opts.name.trim(),
    description: opts.description?.trim() || null,
    meetingCadence: opts.meetingCadence?.trim() || null,
    timezone: tz,
    myRole: "admin",
    memberCount: 1,
    createdAt: ts,
    nextMeeting: null,
  };
}

export async function listUserCircles(userId: string, now?: Date): Promise<{ circles: ClarionCircleView[]; serverNow: string }> {
  await assertSchemaReady();
  const res = await db.execute({
    sql: `SELECT c.id, c.name, c.description, c.meeting_cadence, c.timezone, c.created_at,
                 m.role AS my_role,
                 (SELECT COUNT(*) FROM clarion_circle_members cm WHERE cm.circle_id = c.id AND cm.status = 'active') AS member_count
          FROM clarion_circle_members m
          JOIN clarion_circles c ON c.id = m.circle_id AND c.status = 'active'
          WHERE m.user_id = ? AND m.status = 'active'
          ORDER BY c.created_at DESC`,
    args: [userId],
  });

  const circles: ClarionCircleView[] = [];
  for (const row of res.rows) {
    const circleId = String(row.id);
    const nextMeeting = await getPrimaryMeetingSummary(circleId, now);
    circles.push({
      id: circleId,
      name: String(row.name),
      description: row.description ? String(row.description) : null,
      meetingCadence: row.meeting_cadence ? String(row.meeting_cadence) : null,
      timezone: String(row.timezone || "Africa/Kampala"),
      myRole: row.my_role === "admin" ? "admin" : "member",
      memberCount: Number(row.member_count ?? 1),
      createdAt: String(row.created_at),
      nextMeeting,
    });
  }
  return { circles, serverNow: nowIso(now) };
}

async function mapMeetingSummary(
  row: Record<string, unknown>,
  connectedCount: number,
  attendeeCount: number,
): Promise<ClarionCircleMeetingSummary> {
  const startedAt = row.started_at ? String(row.started_at) : null;
  const endedAt = row.ended_at ? String(row.ended_at) : null;
  let durationMinutes: number | null = null;
  if (startedAt && endedAt) {
    const ms = Date.parse(endedAt) - Date.parse(startedAt);
    if (Number.isFinite(ms) && ms >= 0) {
      durationMinutes = Math.max(1, Math.round(ms / 60_000));
    }
  }
  return {
    id: String(row.id),
    circleId: String(row.circle_id),
    title: String(row.title),
    scheduledStartAt: String(row.scheduled_start_at),
    scheduledEndAt: row.scheduled_end_at ? String(row.scheduled_end_at) : null,
    timezone: String(row.timezone || "Africa/Kampala"),
    autoStart: Number(row.auto_start) === 1,
    status: String(row.status) as CircleMeetingStatus,
    designatedHostUserId: row.designated_host_user_id ? String(row.designated_host_user_id) : null,
    designatedHostName: row.designated_host_name ? String(row.designated_host_name) : null,
    activeHostUserId: row.active_host_user_id ? String(row.active_host_user_id) : null,
    activeHostName: row.active_host_name ? String(row.active_host_name) : null,
    startedAt,
    endedAt,
    durationMinutes,
    connectedCount,
    attendeeCount,
    scheduleVersion: Number(row.schedule_version ?? 1),
  };
}

async function getParticipantCounts(meetingId: string): Promise<{ connectedCount: number; attendeeCount: number }> {
  const res = await db.execute({
    sql: `SELECT
            SUM(CASE WHEN status = 'connected' THEN 1 ELSE 0 END) AS connected_n,
            COUNT(*) AS total_n
          FROM clarion_circle_meeting_participants
          WHERE meeting_id = ?`,
    args: [meetingId],
  });
  return {
    connectedCount: Number(res.rows[0]?.connected_n ?? 0),
    attendeeCount: Number(res.rows[0]?.total_n ?? 0),
  };
}

async function getPrimaryMeetingSummary(circleId: string, now?: Date): Promise<ClarionCircleMeetingSummary | null> {
  // Check if any scheduled meeting should auto-start right now.
  const autoCheck = await db.execute({
    sql: `SELECT id FROM clarion_circle_meetings
          WHERE circle_id = ? AND status = 'scheduled' AND auto_start = 1 AND scheduled_start_at <= ?
          ORDER BY scheduled_start_at ASC LIMIT 1`,
    args: [circleId, nowIso(now)],
  });
  if (autoCheck.rows[0]) {
    await maybeAutoStartMeeting(circleId, String(autoCheck.rows[0].id), now);
  }

  const res = await db.execute({
    sql: `SELECT m.*,
                 dh.name AS designated_host_name,
                 ah.name AS active_host_name
          FROM clarion_circle_meetings m
          LEFT JOIN users dh ON dh.id = m.designated_host_user_id
          LEFT JOIN users ah ON ah.id = m.active_host_user_id
          WHERE m.circle_id = ?
          ORDER BY
            CASE m.status
              WHEN 'active' THEN 0
              WHEN 'scheduled' THEN 1
              WHEN 'concluded' THEN 2
              ELSE 3
            END ASC,
            CASE WHEN m.status = 'scheduled' THEN m.scheduled_start_at ELSE '' END ASC,
            m.scheduled_start_at DESC
          LIMIT 1`,
    args: [circleId],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  const counts = await getParticipantCounts(String(row.id));
  return mapMeetingSummary(row, row.status === "active" ? counts.connectedCount : 0, counts.attendeeCount);
}

export async function listCircleMembers(circleId: string, viewerUserId: string): Promise<ClarionCircleMemberView[]> {
  await assertSchemaReady();
  await requireActiveMembership(circleId, viewerUserId);
  // Privacy rule: never select or return phone numbers.
  const res = await db.execute({
    sql: `SELECT m.user_id, COALESCE(u.name, 'Circle Member') AS display_name, m.role, m.status, m.joined_at
          FROM clarion_circle_members m
          JOIN users u ON u.id = m.user_id
          WHERE m.circle_id = ? AND m.status = 'active'
          ORDER BY CASE WHEN m.role = 'admin' THEN 0 ELSE 1 END ASC, m.joined_at ASC`,
    args: [circleId],
  });
  return res.rows.map((r) => ({
    userId: String(r.user_id),
    displayName: String(r.display_name || "Circle Member"),
    role: r.role === "admin" ? "admin" : "member",
    status: String(r.status) as "active",
    joinedAt: String(r.joined_at),
  }));
}

export async function addCircleMember(opts: {
  circleId: string;
  actorUserId: string;
  targetUserId: string;
  role?: CircleMemberRole;
  now?: Date;
}): Promise<ClarionCircleMemberView> {
  await assertSchemaReady();
  const actor = await requireCircleAdmin(opts.circleId, opts.actorUserId);
  const userRes = await db.execute({
    sql: `SELECT id, COALESCE(name, 'Circle Member') AS display_name FROM users WHERE id = ?`,
    args: [opts.targetUserId],
  });
  const userRow = userRes.rows[0];
  if (!userRow) {
    throw new CircleMeetingError(404, "user_not_found", "User not found.");
  }

  const ts = nowIso(opts.now);
  const role: CircleMemberRole = opts.role === "admin" ? "admin" : "member";
  await db.execute({
    sql: `INSERT INTO clarion_circle_members (id, circle_id, user_id, role, status, joined_at, removed_at, removed_by)
          VALUES (?, ?, ?, ?, 'active', ?, NULL, NULL)
          ON CONFLICT(circle_id, user_id) DO UPDATE SET
            role = excluded.role,
            status = 'active',
            removed_at = NULL,
            removed_by = NULL`,
    args: [newId("cm"), opts.circleId, opts.targetUserId, role, ts],
  });

  await recordAudit({
    circleId: opts.circleId,
    actorUserId: actor.userId,
    actorName: actor.displayName,
    action: "member.added",
    targetUserId: opts.targetUserId,
    details: { role },
    now: opts.now,
  });

  return {
    userId: opts.targetUserId,
    displayName: String(userRow.display_name || "Circle Member"),
    role,
    status: "active",
    joinedAt: ts,
  };
}

export async function removeCircleMember(opts: {
  circleId: string;
  actorUserId: string;
  targetUserId: string;
  now?: Date;
}): Promise<void> {
  await endCircleMembership(opts,false);
}

export async function leaveCircleMembership(circleId:string,userId:string):Promise<void>{
  await endCircleMembership({circleId,actorUserId:userId,targetUserId:userId},true);
}

async function endCircleMembership(opts:{circleId:string;actorUserId:string;targetUserId:string;now?:Date},self:boolean):Promise<void>{
  await assertSchemaReady();
  const actor = self?await requireActiveMembership(opts.circleId,opts.actorUserId):await requireCircleAdmin(opts.circleId, opts.actorUserId);
  if (!self && opts.actorUserId === opts.targetUserId) throw new CircleMeetingError(400,"cannot_remove_self","Use leave Circle to exit.");
  // A group must retain at least one meeting administrator. Financial mandates
  // are separately revoked by the additive finance migration on membership exit.
  if(self&&actor.role==="admin"){
    const other=await db.execute({sql:"SELECT 1 FROM clarion_circle_members WHERE circle_id=? AND user_id<>? AND role='admin' AND status='active' LIMIT 1",args:[opts.circleId,opts.actorUserId]});
    if(!other.rows.length)throw new CircleMeetingError(409,"admin_handoff_required","Appoint another Circle administrator before leaving.");
  }
  const ts = nowIso(opts.now);

  try{await executeBatch([
    {
      sql: `UPDATE clarion_circle_members
            SET status = ?, removed_at = ?, removed_by = ?
            WHERE circle_id = ? AND user_id = ? AND status = 'active'
              AND (?=0 OR EXISTS(SELECT 1 FROM clarion_circle_members other WHERE other.circle_id=? AND other.user_id<>? AND other.role='admin' AND other.status='active'))`,
      args: [self?"left":"removed",ts, actor.userId, opts.circleId, opts.targetUserId,self&&actor.role==="admin"?1:0,opts.circleId,opts.targetUserId],
    },
    ...(self?[requireChangedRow]:[]),
    // Revoke any meeting-scoped host grants for meetings in this Circle.
    {
      sql: `UPDATE clarion_circle_meeting_hosts
            SET revoked_at = ?, revoked_by = ?
            WHERE user_id = ? AND revoked_at IS NULL
              AND meeting_id IN (SELECT id FROM clarion_circle_meetings WHERE circle_id = ?)`,
      args: [ts, actor.userId, opts.targetUserId, opts.circleId],
    },
    // Mark any active meeting sessions as left immediately.
    {
      sql: `UPDATE clarion_circle_meeting_participants
            SET status = 'left', is_muted = 1, is_speaking = 0, left_at = ?
            WHERE user_id = ? AND status != 'left'
              AND meeting_id IN (SELECT id FROM clarion_circle_meetings WHERE circle_id = ?)`,
      args: [ts, opts.targetUserId, opts.circleId],
    },
    // Skip pending reminders for this removed member.
    {
      sql: `UPDATE clarion_circle_meeting_reminders
            SET status = 'skipped', last_error = 'member_removed'
            WHERE circle_id = ? AND recipient_user_id = ? AND status IN ('pending', 'queued')`,
      args: [opts.circleId, opts.targetUserId],
    },
  ]);}catch(err){if(self&&(String(err).includes("abort_atomic_write")||String(err).includes("bad JSON path")))throw new CircleMeetingError(409,"membership_changed","Membership changed; refresh before leaving.");throw err;}

  await recordAudit({
    circleId: opts.circleId,
    actorUserId: actor.userId,
    actorName: actor.displayName,
    action: self?"member.left":"member.removed",
    targetUserId: opts.targetUserId,
    now: opts.now,
  });
}

export async function listCircleMeetings(
  circleId: string,
  viewerUserId: string,
  now?: Date,
): Promise<{ meetings: ClarionCircleMeetingSummary[]; serverNow: string }> {
  await assertSchemaReady();
  await requireActiveMembership(circleId, viewerUserId);

  // Opportunistically auto-start due scheduled meetings for this Circle.
  const due = await db.execute({
    sql: `SELECT id FROM clarion_circle_meetings
          WHERE circle_id = ? AND status = 'scheduled' AND auto_start = 1 AND scheduled_start_at <= ?`,
    args: [circleId, nowIso(now)],
  });
  for (const row of due.rows) {
    await maybeAutoStartMeeting(circleId, String(row.id), now);
  }

  const res = await db.execute({
    sql: `SELECT m.*,
                 dh.name AS designated_host_name,
                 ah.name AS active_host_name
          FROM clarion_circle_meetings m
          LEFT JOIN users dh ON dh.id = m.designated_host_user_id
          LEFT JOIN users ah ON ah.id = m.active_host_user_id
          WHERE m.circle_id = ?
          ORDER BY m.scheduled_start_at DESC`,
    args: [circleId],
  });

  const meetings: ClarionCircleMeetingSummary[] = [];
  for (const row of res.rows as unknown as Record<string, unknown>[]) {
    const counts = await getParticipantCounts(String(row.id));
    meetings.push(await mapMeetingSummary(row, row.status === "active" ? counts.connectedCount : 0, counts.attendeeCount));
  }
  return { meetings, serverNow: nowIso(now) };
}

export async function scheduleMeeting(opts: {
  circleId: string;
  actorUserId: string;
  title: string;
  scheduledStartAt: string;
  scheduledEndAt?: string | null;
  timezone?: string | null;
  autoStart?: boolean;
  designatedHostUserId?: string | null;
  agenda?: ClarionCircleMeetingAgendaItem[];
  now?: Date;
}): Promise<ClarionCircleMeetingDetail> {
  await assertSchemaReady();
  const actor = await requireCircleAdmin(opts.circleId, opts.actorUserId);
  const config = await getClarionCircleMeetingsConfig();

  const parsedStart = new Date(opts.scheduledStartAt);
  if (Number.isNaN(parsedStart.getTime())) {
    throw new CircleMeetingError(400, "invalid_start_time", "Provide a valid ISO-8601 start date and time.");
  }
  let endIso: string | null = null;
  if (opts.scheduledEndAt) {
    const parsedEnd = new Date(opts.scheduledEndAt);
    if (Number.isNaN(parsedEnd.getTime()) || parsedEnd.getTime() <= parsedStart.getTime()) {
      throw new CircleMeetingError(400, "invalid_end_time", "End time must be after the start time.");
    }
    endIso = parsedEnd.toISOString();
  }

  const autoStart = Boolean(opts.autoStart);
  if (autoStart && !config.autoStartAllowed) {
    throw new CircleMeetingError(403, "auto_start_disabled", "Automatic meeting start is currently disabled by Peebee Admin.");
  }

  const designatedHostId = opts.designatedHostUserId?.trim() || actor.userId;
  const hostMember = await getActiveMembership(opts.circleId, designatedHostId);
  if (!hostMember) {
    throw new CircleMeetingError(400, "invalid_host", "The designated host must be an active member of this Circle.");
  }

  const id = newId("cmtg");
  const ts = nowIso(opts.now);
  const agenda = (opts.agenda ?? [])
    .filter((item) => item && typeof item.text === "string" && item.text.trim().length > 0)
    .slice(0, 20)
    .map((item, i) => ({
      id: item.id || `ag-${i + 1}`,
      text: item.text.trim().slice(0, 240),
      done: Boolean(item.done),
    }));

  await db.execute({
    sql: `INSERT INTO clarion_circle_meetings
          (id, circle_id, title, agenda_json, scheduled_start_at, scheduled_end_at, timezone,
           auto_start, designated_host_user_id, active_host_user_id, status, schedule_version,
           room_secret, created_by, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', 1, ?, ?, ?, ?)`,
    args: [
      id,
      opts.circleId,
      opts.title.trim().slice(0, 140),
      JSON.stringify(agenda),
      parsedStart.toISOString(),
      endIso,
      (opts.timezone || "Africa/Kampala").trim().slice(0, 64),
      autoStart ? 1 : 0,
      designatedHostId,
      designatedHostId,
      newRoomSecret(),
      actor.userId,
      ts,
      ts,
    ],
  });

  await recordAudit({
    circleId: opts.circleId,
    meetingId: id,
    actorUserId: actor.userId,
    actorName: actor.displayName,
    action: "meeting.scheduled",
    targetUserId: designatedHostId,
    details: {
      scheduledStartAt: parsedStart.toISOString(),
      autoStart,
      designatedHostUserId: designatedHostId,
    },
    now: opts.now,
  });

  return getMeetingDetail(opts.circleId, id, actor.userId, opts.now);
}

export async function updateMeeting(opts: {
  circleId: string;
  meetingId: string;
  actorUserId: string;
  title?: string;
  scheduledStartAt?: string;
  scheduledEndAt?: string | null;
  timezone?: string;
  autoStart?: boolean;
  designatedHostUserId?: string;
  agenda?: ClarionCircleMeetingAgendaItem[];
  now?: Date;
}): Promise<ClarionCircleMeetingDetail> {
  await assertSchemaReady();
  const actor = await requireCircleAdmin(opts.circleId, opts.actorUserId);
  const existing = await getMeetingRow(opts.circleId, opts.meetingId);
  const status = String(existing.status) as CircleMeetingStatus;

  if (status === "concluded" || status === "cancelled") {
    throw new CircleMeetingError(409, "meeting_immutable", "Concluded or cancelled meetings cannot be edited.");
  }

  const config = await getClarionCircleMeetingsConfig();
  let nextStartIso = String(existing.scheduled_start_at);
  let scheduleChanged = false;

  if (opts.scheduledStartAt !== undefined) {
    if (status === "active") {
      throw new CircleMeetingError(409, "meeting_already_active", "Cannot reschedule a meeting that is already active.");
    }
    const parsed = new Date(opts.scheduledStartAt);
    if (Number.isNaN(parsed.getTime())) {
      throw new CircleMeetingError(400, "invalid_start_time", "Provide a valid ISO-8601 start date and time.");
    }
    if (parsed.toISOString() !== nextStartIso) {
      nextStartIso = parsed.toISOString();
      scheduleChanged = true;
    }
  }

  let nextEndIso = existing.scheduled_end_at ? String(existing.scheduled_end_at) : null;
  if (opts.scheduledEndAt !== undefined) {
    if (opts.scheduledEndAt === null || opts.scheduledEndAt === "") {
      nextEndIso = null;
    } else {
      const parsedEnd = new Date(opts.scheduledEndAt);
      if (Number.isNaN(parsedEnd.getTime()) || parsedEnd.getTime() <= new Date(nextStartIso).getTime()) {
        throw new CircleMeetingError(400, "invalid_end_time", "End time must be after the start time.");
      }
      nextEndIso = parsedEnd.toISOString();
    }
  }

  const nextAutoStart = opts.autoStart !== undefined ? Boolean(opts.autoStart) : Number(existing.auto_start) === 1;
  if (nextAutoStart && !config.autoStartAllowed) {
    throw new CircleMeetingError(403, "auto_start_disabled", "Automatic meeting start is currently disabled by Peebee Admin.");
  }

  let nextHostId = existing.designated_host_user_id ? String(existing.designated_host_user_id) : null;
  if (opts.designatedHostUserId !== undefined) {
    const hostMember = await getActiveMembership(opts.circleId, opts.designatedHostUserId);
    if (!hostMember) {
      throw new CircleMeetingError(400, "invalid_host", "The designated host must be an active member of this Circle.");
    }
    nextHostId = hostMember.userId;
  }

  const nextAgendaJson =
    opts.agenda !== undefined
      ? JSON.stringify(
          opts.agenda
            .filter((item) => item && typeof item.text === "string" && item.text.trim().length > 0)
            .slice(0, 20)
            .map((item, i) => ({
              id: item.id || `ag-${i + 1}`,
              text: item.text.trim().slice(0, 240),
              done: Boolean(item.done),
            })),
        )
      : String(existing.agenda_json || "[]");

  const nextVersion = Number(existing.schedule_version ?? 1) + (scheduleChanged ? 1 : 0);
  const ts = nowIso(opts.now);

  const stmts: DbStatement[] = [
    {
      sql: `UPDATE clarion_circle_meetings
            SET title = ?, agenda_json = ?, scheduled_start_at = ?, scheduled_end_at = ?,
                timezone = ?, auto_start = ?, designated_host_user_id = ?,
                schedule_version = ?, updated_at = ?
            WHERE id = ? AND circle_id = ?`,
      args: [
        opts.title !== undefined ? opts.title.trim().slice(0, 140) : String(existing.title),
        nextAgendaJson,
        nextStartIso,
        nextEndIso,
        opts.timezone !== undefined ? opts.timezone.trim().slice(0, 64) : String(existing.timezone),
        nextAutoStart ? 1 : 0,
        nextHostId,
        nextVersion,
        ts,
        opts.meetingId,
        opts.circleId,
      ],
    },
  ];

  if (scheduleChanged) {
    stmts.push({
      sql: `UPDATE clarion_circle_meeting_reminders
            SET status = 'cancelled', last_error = 'meeting_rescheduled'
            WHERE meeting_id = ? AND schedule_version < ? AND status IN ('pending', 'queued', 'failed')`,
      args: [opts.meetingId, nextVersion],
    });
  }

  await executeBatch(stmts);

  await recordAudit({
    circleId: opts.circleId,
    meetingId: opts.meetingId,
    actorUserId: actor.userId,
    actorName: actor.displayName,
    action: scheduleChanged ? "meeting.rescheduled" : "meeting.updated",
    targetUserId: nextHostId,
    details: { scheduledStartAt: nextStartIso, autoStart: nextAutoStart, scheduleVersion: nextVersion },
    now: opts.now,
  });

  return getMeetingDetail(opts.circleId, opts.meetingId, actor.userId, opts.now);
}

export async function cancelMeeting(opts: {
  circleId: string;
  meetingId: string;
  actorUserId: string;
  now?: Date;
}): Promise<ClarionCircleMeetingDetail> {
  await assertSchemaReady();
  const actor = await requireCircleAdmin(opts.circleId, opts.actorUserId);
  const existing = await getMeetingRow(opts.circleId, opts.meetingId);
  const status = String(existing.status) as CircleMeetingStatus;

  if (status === "cancelled") {
    return getMeetingDetail(opts.circleId, opts.meetingId, actor.userId, opts.now);
  }
  if (status === "concluded") {
    throw new CircleMeetingError(409, "meeting_concluded", "Cannot cancel a meeting that has already concluded.");
  }

  const ts = nowIso(opts.now);
  await executeBatch([
    {
      sql: `UPDATE clarion_circle_meetings
            SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?,
                room_revoked_at = ?, room_secret = '', updated_at = ?
            WHERE id = ? AND circle_id = ? AND status IN ('scheduled', 'active')`,
      args: [ts, actor.userId, ts, ts, opts.meetingId, opts.circleId],
    },
    {
      sql: `UPDATE clarion_circle_meeting_participants
            SET status = 'left', is_muted = 1, is_speaking = 0, left_at = COALESCE(left_at, ?)
            WHERE meeting_id = ? AND status != 'left'`,
      args: [ts, opts.meetingId],
    },
    {
      sql: `UPDATE clarion_circle_meeting_reminders
            SET status = 'cancelled', last_error = 'meeting_cancelled'
            WHERE meeting_id = ? AND status IN ('pending', 'queued', 'failed')`,
      args: [opts.meetingId],
    },
  ]);

  await recordAudit({
    circleId: opts.circleId,
    meetingId: opts.meetingId,
    actorUserId: actor.userId,
    actorName: actor.displayName,
    action: "meeting.cancelled",
    now: opts.now,
  });

  return getMeetingDetail(opts.circleId, opts.meetingId, actor.userId, opts.now);
}

export async function startMeeting(opts: {
  circleId: string;
  meetingId: string;
  actorUserId: string;
  now?: Date;
}): Promise<ClarionCircleMeetingDetail> {
  await assertSchemaReady();
  const actor = await requireActiveMembership(opts.circleId, opts.actorUserId);
  const existing = await getMeetingRow(opts.circleId, opts.meetingId);
  const canHost = await hasMeetingHostAuthority(actor, existing);
  if (!canHost) {
    throw new CircleMeetingError(403, "host_authority_required", "Only Circle admins or the assigned host can start this meeting.");
  }

  const status = String(existing.status) as CircleMeetingStatus;
  if (status === "active") {
    // Idempotent start
    return getMeetingDetail(opts.circleId, opts.meetingId, actor.userId, opts.now);
  }
  if (status === "concluded" || status === "cancelled") {
    throw new CircleMeetingError(410, "meeting_ended", "Ended or cancelled meetings cannot be restarted.");
  }

  const ts = nowIso(opts.now);
  const res = await db.execute({
    sql: `UPDATE clarion_circle_meetings
          SET status = 'active',
              started_at = COALESCE(started_at, ?),
              started_by = COALESCE(started_by, ?),
              active_host_user_id = ?,
              updated_at = ?
          WHERE id = ? AND circle_id = ? AND status = 'scheduled'`,
    args: [ts, actor.userId, actor.userId, ts, opts.meetingId, opts.circleId],
  });

  if ((res.rowsAffected ?? 0) > 0) {
    await recordAudit({
      circleId: opts.circleId,
      meetingId: opts.meetingId,
      actorUserId: actor.userId,
      actorName: actor.displayName,
      action: "meeting.started",
      now: opts.now,
    });
  }

  return getMeetingDetail(opts.circleId, opts.meetingId, actor.userId, opts.now);
}

export async function endMeeting(opts: {
  circleId: string;
  meetingId: string;
  actorUserId: string;
  now?: Date;
}): Promise<ClarionCircleMeetingDetail> {
  await assertSchemaReady();
  const actor = await requireActiveMembership(opts.circleId, opts.actorUserId);
  const existing = await getMeetingRow(opts.circleId, opts.meetingId);
  const canHost = await hasMeetingHostAuthority(actor, existing);
  if (!canHost) {
    throw new CircleMeetingError(403, "host_authority_required", "Only authorized hosts or Circle admins can end this meeting.");
  }

  const status = String(existing.status) as CircleMeetingStatus;
  if (status === "concluded") {
    // Idempotent end
    return getMeetingDetail(opts.circleId, opts.meetingId, actor.userId, opts.now);
  }
  if (status === "cancelled") {
    throw new CircleMeetingError(409, "meeting_cancelled", "This meeting was already cancelled.");
  }

  const ts = nowIso(opts.now);
  await executeBatch([
    {
      sql: `UPDATE clarion_circle_meetings
            SET status = 'concluded',
                ended_at = COALESCE(ended_at, ?),
                ended_by = COALESCE(ended_by, ?),
                room_revoked_at = ?,
                room_secret = '',
                updated_at = ?
            WHERE id = ? AND circle_id = ? AND status IN ('scheduled', 'active')`,
      args: [ts, actor.userId, ts, ts, opts.meetingId, opts.circleId],
    },
    {
      sql: `UPDATE clarion_circle_meeting_participants
            SET status = 'left', is_muted = 1, is_speaking = 0, left_at = COALESCE(left_at, ?)
            WHERE meeting_id = ? AND status != 'left'`,
      args: [ts, opts.meetingId],
    },
    {
      sql: `UPDATE clarion_circle_meeting_reminders
            SET status = 'cancelled', last_error = 'meeting_concluded'
            WHERE meeting_id = ? AND status IN ('pending', 'queued', 'failed')`,
      args: [opts.meetingId],
    },
  ]);

  await recordAudit({
    circleId: opts.circleId,
    meetingId: opts.meetingId,
    actorUserId: actor.userId,
    actorName: actor.displayName,
    action: "meeting.ended",
    now: opts.now,
  });

  return getMeetingDetail(opts.circleId, opts.meetingId, actor.userId, opts.now);
}

export async function getMeetingDetail(
  circleId: string,
  meetingId: string,
  viewerUserId: string,
  now?: Date,
): Promise<ClarionCircleMeetingDetail> {
  await assertSchemaReady();
  const viewer = await requireActiveMembership(circleId, viewerUserId);
  await maybeAutoStartMeeting(circleId, meetingId, now);

  const row = await getMeetingRow(circleId, meetingId);
  const delegatedHostIds = await getActiveDelegatedHostIds(meetingId, circleId);
  const canHost = await hasMeetingHostAuthority(viewer, row, delegatedHostIds);
  const config = await getClarionCircleMeetingsConfig();
  const readiness = await getCircleMeetingsReadiness(config);

  const [hasAgendaCommentsTable, hasKeyTakeawaysCol] = await Promise.all([
    hasTable("clarion_circle_meeting_agenda_comments"),
    hasColumn("clarion_circle_meeting_minutes", "key_takeaways_json"),
  ]);

  const [participantsRes, messagesRes, minutesRes, agendaCommentsRes] = await Promise.all([
    db.execute({
      sql: `SELECT p.user_id, COALESCE(u.name, 'Circle Member') AS display_name,
                   COALESCE(cm.role, 'member') AS circle_role,
                   p.join_mode, p.status, p.is_muted, p.is_speaking,
                   p.mute_enforced_at, p.mute_enforced_by, p.last_seen_at
            FROM clarion_circle_meeting_participants p
            JOIN users u ON u.id = p.user_id
            LEFT JOIN clarion_circle_members cm ON cm.circle_id = ? AND cm.user_id = p.user_id AND cm.status = 'active'
            WHERE p.meeting_id = ?
            ORDER BY CASE p.status WHEN 'connected' THEN 0 WHEN 'reconnecting' THEN 1 ELSE 2 END ASC,
                     p.first_joined_at ASC`,
      args: [circleId, meetingId],
    }),
    db.execute({
      sql: `SELECT id, meeting_id, author_user_id, author_name, body, created_at
            FROM clarion_circle_meeting_messages
            WHERE meeting_id = ? AND circle_id = ?
            ORDER BY created_at ASC`,
      args: [meetingId, circleId],
    }),
    db.execute({
      sql: `SELECT id, meeting_id, summary, ${hasKeyTakeawaysCol ? "key_takeaways_json," : ""} decisions_json, follow_ups_json, status,
                   published_at, published_by_name, updated_at
            FROM clarion_circle_meeting_minutes
            WHERE meeting_id = ? AND circle_id = ?`,
      args: [meetingId, circleId],
    }),
    hasAgendaCommentsTable
      ? db.execute({
          sql: `SELECT id, agenda_item_id, author_user_id, author_name, body, created_at
                FROM clarion_circle_meeting_agenda_comments
                WHERE meeting_id = ? AND circle_id = ?
                ORDER BY created_at ASC`,
          args: [meetingId, circleId],
        })
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
  ]);

  const designatedHostId = row.designated_host_user_id ? String(row.designated_host_user_id) : null;
  const participants: ClarionCircleMeetingParticipantView[] = participantsRes.rows.map((p) => {
    const uid = String(p.user_id);
    const circleRole: CircleMemberRole = p.circle_role === "admin" ? "admin" : "member";
    const isMeetingHost =
      circleRole === "admin" || uid === designatedHostId || delegatedHostIds.includes(uid);
    return {
      userId: uid,
      displayName: String(p.display_name || "Circle Member"),
      circleRole,
      isMeetingHost,
      joinMode: p.join_mode === "listen" ? "listen" : "participate",
      status: String(p.status) as "connected" | "reconnecting" | "left",
      isMuted: Number(p.is_muted) !== 0,
      isSpeaking: Number(p.is_speaking) === 1,
      muteEnforcedAt: p.mute_enforced_at ? String(p.mute_enforced_at) : null,
      muteEnforcedBy: p.mute_enforced_by ? String(p.mute_enforced_by) : null,
      lastSeenAt: String(p.last_seen_at),
    };
  });

  const messages: ClarionCircleMeetingMessageView[] = messagesRes.rows.map((m) => ({
    id: String(m.id),
    meetingId: String(m.meeting_id),
    authorUserId: String(m.author_user_id),
    authorName: String(m.author_name || "Circle Member"),
    body: String(m.body),
    createdAt: String(m.created_at),
  }));

  const commentsByAgenda = new Map<string, ClarionCircleMeetingAgendaCommentView[]>();
  for (const c of agendaCommentsRes.rows) {
    const itemId = String(c.agenda_item_id);
    const list = commentsByAgenda.get(itemId) ?? [];
    list.push({
      id: String(c.id),
      agendaItemId: itemId,
      authorUserId: String(c.author_user_id),
      authorName: String(c.author_name || "Circle Member"),
      body: String(c.body),
      createdAt: String(c.created_at),
    });
    commentsByAgenda.set(itemId, list);
  }

  const rawDecisions = (raw: unknown): ClarionCircleMeetingDecision[] =>
    parseJsonArray<unknown>(raw)
      .map((item): ClarionCircleMeetingDecision | null => {
        if (typeof item === "string" && item.trim()) return { text: item.trim(), agendaRef: null };
        if (item && typeof item === "object" && typeof (item as { text?: unknown }).text === "string") {
          const obj = item as { text: string; agendaRef?: unknown };
          return {
            text: obj.text.trim(),
            agendaRef: typeof obj.agendaRef === "string" && obj.agendaRef.trim() ? obj.agendaRef.trim() : null,
          };
        }
        return null;
      })
      .filter((d): d is ClarionCircleMeetingDecision => Boolean(d && d.text));

  const minRow = minutesRes.rows[0];
  const minutes: ClarionCircleMeetingMinutesView | null = minRow
    ? {
        id: String(minRow.id),
        meetingId: String(minRow.meeting_id),
        summary: String(minRow.summary || ""),
        keyTakeaways: hasKeyTakeawaysCol ? parseJsonArray<string>(minRow.key_takeaways_json) : [],
        decisions: rawDecisions(minRow.decisions_json),
        followUps: parseJsonArray<ClarionCircleMeetingFollowUp>(minRow.follow_ups_json),
        status: minRow.status === "published" ? "published" : "draft",
        publishedAt: minRow.published_at ? String(minRow.published_at) : null,
        publishedByName: minRow.published_by_name ? String(minRow.published_by_name) : null,
        updatedAt: String(minRow.updated_at),
      }
    : null;

  const connectedCount = participants.filter((p) => p.status === "connected").length;
  const attendeeCount = participants.length;
  const summary = await mapMeetingSummary(row, connectedCount, attendeeCount);
  const audioUnavailableReason = !config.enabled
    ? "feature_disabled"
    : !readiness.audioReady
      ? "provider_not_configured"
      : null;

  const agenda = parseJsonArray<ClarionCircleMeetingAgendaItem>(row.agenda_json).map((item, idx) => {
    const id = item.id || `ag-${idx + 1}`;
    return {
      id,
      text: item.text,
      done: Boolean(item.done),
      comments: commentsByAgenda.get(id) ?? [],
    };
  });

  return {
    ...summary,
    agenda,
    delegatedHostUserIds: delegatedHostIds,
    canManageSchedule: viewer.role === "admin",
    canHost,
    participants,
    messages,
    minutes,
    serverNow: nowIso(now),
    audioReady: config.enabled && readiness.audioReady,
    audioUnavailableReason,
  };
}

export async function joinMeeting(opts: {
  circleId: string;
  meetingId: string;
  userId: string;
  mode: CircleMeetingJoinMode;
  now?: Date;
}): Promise<ClarionCircleMeetingJoinResponse> {
  await assertSchemaReady();
  const member = await requireActiveMembership(opts.circleId, opts.userId);
  await maybeAutoStartMeeting(opts.circleId, opts.meetingId, opts.now);

  const row = await getMeetingRow(opts.circleId, opts.meetingId);
  const status = String(row.status) as CircleMeetingStatus;
  if (status === "concluded" || status === "cancelled" || row.room_revoked_at) {
    throw new CircleMeetingError(410, "meeting_ended", "This meeting has concluded and join access is closed.");
  }
  if (status !== "active") {
    throw new CircleMeetingError(409, "meeting_not_active", "This meeting has not started yet.");
  }

  const ts = nowIso(opts.now);
  const mode: CircleMeetingJoinMode = opts.mode === "listen" ? "listen" : "participate";
  // Always join muted — microphones are never activated automatically.
  await db.execute({
    sql: `INSERT INTO clarion_circle_meeting_participants
          (id, meeting_id, user_id, join_mode, status, is_muted, is_speaking, first_joined_at, last_joined_at, last_seen_at, left_at)
          VALUES (?, ?, ?, ?, 'connected', 1, 0, ?, ?, ?, NULL)
          ON CONFLICT(meeting_id, user_id) DO UPDATE SET
            join_mode = excluded.join_mode,
            status = 'connected',
            is_muted = 1,
            is_speaking = 0,
            last_joined_at = excluded.last_joined_at,
            last_seen_at = excluded.last_seen_at,
            left_at = NULL`,
    args: [newId("cmp"), opts.meetingId, member.userId, mode, ts, ts, ts],
  });

  const canHost = await hasMeetingHostAuthority(member, row);
  const config = await getClarionCircleMeetingsConfig();
  const { credentials, unavailableReason } = await issueCircleMeetingCredentials({
    config,
    circleId: opts.circleId,
    meetingId: opts.meetingId,
    roomSecret: String(row.room_secret || ""),
    userId: member.userId,
    displayName: member.displayName,
    moderator: canHost,
    now: opts.now,
  });

  const detail = await getMeetingDetail(opts.circleId, opts.meetingId, member.userId, opts.now);
  const participant = detail.participants.find((p) => p.userId === member.userId)!;

  return {
    meeting: detail,
    participant,
    media: credentials,
    audioReady: Boolean(credentials),
    audioUnavailableReason: unavailableReason,
    serverNow: ts,
  };
}

export async function refreshMeetingCredentials(opts: {
  circleId: string;
  meetingId: string;
  userId: string;
  now?: Date;
}): Promise<{
  media: ClarionCircleMeetingJoinResponse["media"];
  audioReady: boolean;
  audioUnavailableReason: string | null;
  canHost: boolean;
  serverNow: string;
}> {
  await assertSchemaReady();
  const member = await requireActiveMembership(opts.circleId, opts.userId);
  const row = await getMeetingRow(opts.circleId, opts.meetingId);
  if (String(row.status) !== "active" || row.room_revoked_at) {
    throw new CircleMeetingError(410, "meeting_ended", "Meeting credentials have been revoked because the meeting ended.");
  }
  const ts = nowIso(opts.now);
  await db.execute({
    sql: `UPDATE clarion_circle_meeting_participants
          SET status = 'connected', last_seen_at = ?
          WHERE meeting_id = ? AND user_id = ? AND status != 'left'`,
    args: [ts, opts.meetingId, member.userId],
  });

  const canHost = await hasMeetingHostAuthority(member, row);
  const config = await getClarionCircleMeetingsConfig();
  const { credentials, unavailableReason } = await issueCircleMeetingCredentials({
    config,
    circleId: opts.circleId,
    meetingId: opts.meetingId,
    roomSecret: String(row.room_secret || ""),
    userId: member.userId,
    displayName: member.displayName,
    moderator: canHost,
    now: opts.now,
  });

  return {
    media: credentials,
    audioReady: Boolean(credentials),
    audioUnavailableReason: unavailableReason,
    canHost,
    serverNow: ts,
  };
}

export async function heartbeatParticipant(opts: {
  circleId: string;
  meetingId: string;
  userId: string;
  isMuted?: boolean;
  isSpeaking?: boolean;
  joinMode?: CircleMeetingJoinMode;
  jitsiParticipantId?: string | null;
  now?: Date;
}): Promise<ClarionCircleMeetingDetail> {
  await assertSchemaReady();
  const member = await requireActiveMembership(opts.circleId, opts.userId);
  const row = await getMeetingRow(opts.circleId, opts.meetingId);
  if (String(row.status) !== "active") {
    throw new CircleMeetingError(410, "meeting_ended", "This meeting is no longer active.");
  }

  const existingRes = await db.execute({
    sql: `SELECT join_mode, is_muted, is_speaking, jitsi_participant_id
          FROM clarion_circle_meeting_participants
          WHERE meeting_id = ? AND user_id = ?`,
    args: [opts.meetingId, member.userId],
  });
  const existing = existingRes.rows[0];
  if (!existing) {
    throw new CircleMeetingError(409, "not_joined", "Join the meeting before sending presence updates.");
  }

  const mode: CircleMeetingJoinMode =
    opts.joinMode === "listen" || opts.joinMode === "participate"
      ? opts.joinMode
      : existing.join_mode === "listen"
        ? "listen"
        : "participate";
  // Listen-only participants are always muted and never speaking.
  const isMuted = mode === "listen" ? true : opts.isMuted !== undefined ? Boolean(opts.isMuted) : Number(existing.is_muted) !== 0;
  const isSpeaking = isMuted ? false : Boolean(opts.isSpeaking);
  const ts = nowIso(opts.now);

  await db.execute({
    sql: `UPDATE clarion_circle_meeting_participants
          SET join_mode = ?, status = 'connected', is_muted = ?, is_speaking = ?,
              jitsi_participant_id = COALESCE(?, jitsi_participant_id),
              last_seen_at = ?
          WHERE meeting_id = ? AND user_id = ?`,
    args: [mode, isMuted ? 1 : 0, isSpeaking ? 1 : 0, opts.jitsiParticipantId ?? null, ts, opts.meetingId, member.userId],
  });

  return getMeetingDetail(opts.circleId, opts.meetingId, member.userId, opts.now);
}

export async function leaveMeeting(opts: {
  circleId: string;
  meetingId: string;
  userId: string;
  now?: Date;
}): Promise<void> {
  await assertSchemaReady();
  await requireActiveMembership(opts.circleId, opts.userId);
  const ts = nowIso(opts.now);
  await db.execute({
    sql: `UPDATE clarion_circle_meeting_participants
          SET status = 'left', is_muted = 1, is_speaking = 0, left_at = ?, last_seen_at = ?
          WHERE meeting_id = ? AND user_id = ?`,
    args: [ts, ts, opts.meetingId, opts.userId],
  });
}

/**
 * Host/admin remote mute moderation.
 * Deliberately one-way: there is NO remote unmute capability anywhere in the API.
 */
export async function muteParticipant(opts: {
  circleId: string;
  meetingId: string;
  actorUserId: string;
  targetUserId: string;
  now?: Date;
}): Promise<ClarionCircleMeetingDetail> {
  await assertSchemaReady();
  const actor = await requireActiveMembership(opts.circleId, opts.actorUserId);
  const row = await getMeetingRow(opts.circleId, opts.meetingId);
  if (String(row.status) !== "active") {
    throw new CircleMeetingError(409, "meeting_not_active", "Moderation is only available during an active meeting.");
  }
  const canHost = await hasMeetingHostAuthority(actor, row);
  if (!canHost) {
    throw new CircleMeetingError(403, "host_authority_required", "Only authorized hosts or Circle admins can mute participants.");
  }

  const targetRes = await db.execute({
    sql: `SELECT user_id FROM clarion_circle_meeting_participants WHERE meeting_id = ? AND user_id = ?`,
    args: [opts.meetingId, opts.targetUserId],
  });
  if (!targetRes.rows[0]) {
    throw new CircleMeetingError(404, "participant_not_found", "Participant not found in this meeting.");
  }

  const ts = nowIso(opts.now);
  await db.execute({
    sql: `UPDATE clarion_circle_meeting_participants
          SET is_muted = 1, is_speaking = 0, mute_enforced_at = ?, mute_enforced_by = ?
          WHERE meeting_id = ? AND user_id = ?`,
    args: [ts, actor.userId, opts.meetingId, opts.targetUserId],
  });

  await recordAudit({
    circleId: opts.circleId,
    meetingId: opts.meetingId,
    actorUserId: actor.userId,
    actorName: actor.displayName,
    action: "participant.muted",
    targetUserId: opts.targetUserId,
    now: opts.now,
  });

  return getMeetingDetail(opts.circleId, opts.meetingId, actor.userId, opts.now);
}

export async function grantMeetingHost(opts: {
  circleId: string;
  meetingId: string;
  actorUserId: string;
  targetUserId: string;
  now?: Date;
}): Promise<ClarionCircleMeetingDetail> {
  await assertSchemaReady();
  const actor = await requireActiveMembership(opts.circleId, opts.actorUserId);
  const row = await getMeetingRow(opts.circleId, opts.meetingId);
  if (String(row.status) === "concluded" || String(row.status) === "cancelled") {
    throw new CircleMeetingError(409, "meeting_ended", "Cannot delegate host authority on an ended or cancelled meeting.");
  }
  const canHost = await hasMeetingHostAuthority(actor, row);
  if (!canHost) {
    throw new CircleMeetingError(403, "host_authority_required", "Only authorized hosts or Circle admins can delegate host authority.");
  }

  const targetMember = await getActiveMembership(opts.circleId, opts.targetUserId);
  if (!targetMember) {
    throw new CircleMeetingError(400, "invalid_target_member", "Host authority can only be granted to an active member of this Circle.");
  }

  const ts = nowIso(opts.now);
  await executeBatch([
    {
      sql: `INSERT INTO clarion_circle_meeting_hosts (id, meeting_id, user_id, granted_by, granted_at, revoked_at, revoked_by)
            VALUES (?, ?, ?, ?, ?, NULL, NULL)
            ON CONFLICT(meeting_id, user_id) DO UPDATE SET
              granted_by = excluded.granted_by,
              granted_at = excluded.granted_at,
              revoked_at = NULL,
              revoked_by = NULL`,
      args: [newId("cmh"), opts.meetingId, targetMember.userId, actor.userId, ts],
    },
    {
      sql: `UPDATE clarion_circle_meetings
            SET active_host_user_id = ?, updated_at = ?
            WHERE id = ? AND circle_id = ?`,
      args: [targetMember.userId, ts, opts.meetingId, opts.circleId],
    },
  ]);

  await recordAudit({
    circleId: opts.circleId,
    meetingId: opts.meetingId,
    actorUserId: actor.userId,
    actorName: actor.displayName,
    action: "host.granted",
    targetUserId: targetMember.userId,
    details: { scope: "meeting_only" },
    now: opts.now,
  });

  return getMeetingDetail(opts.circleId, opts.meetingId, actor.userId, opts.now);
}

export async function revokeMeetingHost(opts: {
  circleId: string;
  meetingId: string;
  actorUserId: string;
  targetUserId: string;
  now?: Date;
}): Promise<ClarionCircleMeetingDetail> {
  await assertSchemaReady();
  const actor = await requireActiveMembership(opts.circleId, opts.actorUserId);
  const row = await getMeetingRow(opts.circleId, opts.meetingId);
  if (String(row.status) === "concluded" || String(row.status) === "cancelled") {
    throw new CircleMeetingError(409, "meeting_ended", "Cannot change host authority on an ended or cancelled meeting.");
  }
  const canHost = await hasMeetingHostAuthority(actor, row);
  if (!canHost) {
    throw new CircleMeetingError(403, "host_authority_required", "Only authorized hosts or Circle admins can revoke host authority.");
  }

  const targetMember = await getActiveMembership(opts.circleId, opts.targetUserId);
  if (targetMember?.role === "admin") {
    throw new CircleMeetingError(
      400,
      "cannot_revoke_circle_admin",
      "Circle administrators always retain hosting authority.",
    );
  }

  const ts = nowIso(opts.now);
  await executeBatch([
    {
      sql: `UPDATE clarion_circle_meeting_hosts
            SET revoked_at = ?, revoked_by = ?
            WHERE meeting_id = ? AND user_id = ? AND revoked_at IS NULL`,
      args: [ts, actor.userId, opts.meetingId, opts.targetUserId],
    },
    {
      sql: `UPDATE clarion_circle_meetings
            SET designated_host_user_id = CASE WHEN designated_host_user_id = ? THEN NULL ELSE designated_host_user_id END,
                active_host_user_id = CASE WHEN active_host_user_id = ? THEN ? ELSE active_host_user_id END,
                updated_at = ?
            WHERE id = ? AND circle_id = ?`,
      args: [opts.targetUserId, opts.targetUserId, actor.userId, ts, opts.meetingId, opts.circleId],
    },
  ]);

  await recordAudit({
    circleId: opts.circleId,
    meetingId: opts.meetingId,
    actorUserId: actor.userId,
    actorName: actor.displayName,
    action: "host.revoked",
    targetUserId: opts.targetUserId,
    now: opts.now,
  });

  return getMeetingDetail(opts.circleId, opts.meetingId, actor.userId, opts.now);
}

export async function postMeetingMessage(opts: {
  circleId: string;
  meetingId: string;
  userId: string;
  body: string;
  now?: Date;
}): Promise<ClarionCircleMeetingMessageView> {
  await assertSchemaReady();
  const member = await requireActiveMembership(opts.circleId, opts.userId);
  const row = await getMeetingRow(opts.circleId, opts.meetingId);
  const status = String(row.status) as CircleMeetingStatus;
  if (status === "cancelled") {
    throw new CircleMeetingError(409, "meeting_cancelled", "Discussion is closed for cancelled meetings.");
  }
  const cleanBody = opts.body.trim().slice(0, 1000);
  if (!cleanBody) {
    throw new CircleMeetingError(400, "empty_message", "Message cannot be empty.");
  }

  const id = newId("cmm");
  const ts = nowIso(opts.now);
  await db.execute({
    sql: `INSERT INTO clarion_circle_meeting_messages
          (id, meeting_id, circle_id, author_user_id, author_name, body, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [id, opts.meetingId, opts.circleId, member.userId, member.displayName, cleanBody, ts],
  });

  return {
    id,
    meetingId: opts.meetingId,
    authorUserId: member.userId,
    authorName: member.displayName,
    body: cleanBody,
    createdAt: ts,
  };
}

export async function updateMeetingAgenda(opts: {
  circleId: string;
  meetingId: string;
  actorUserId: string;
  agenda: Array<{ id?: string; text: string; done?: boolean }>;
  now?: Date;
}): Promise<ClarionCircleMeetingDetail> {
  await assertSchemaReady();
  const actor = await requireActiveMembership(opts.circleId, opts.actorUserId);
  const row = await getMeetingRow(opts.circleId, opts.meetingId);
  const status = String(row.status) as CircleMeetingStatus;
  if (status === "concluded" || status === "cancelled") {
    throw new CircleMeetingError(409, "meeting_ended", "Agenda cannot be changed after a meeting has ended.");
  }

  const canHost = await hasMeetingHostAuthority(actor, row);
  const isAdmin = actor.role === "admin";
  if (!isAdmin && !canHost) {
    throw new CircleMeetingError(403, "host_authority_required", "Only Circle admins or meeting hosts can update the agenda.");
  }

  const existingAgenda = parseJsonArray<ClarionCircleMeetingAgendaItem>(row.agenda_json);
  let nextAgenda: Array<{ id: string; text: string; done: boolean }>;

  if (isAdmin) {
    // Circle admins can add, edit, remove, and checkmark agenda points.
    nextAgenda = opts.agenda
      .filter((item) => item && typeof item.text === "string" && item.text.trim().length > 0)
      .slice(0, 20)
      .map((item, idx) => ({
        id: item.id?.trim() || `ag-${idx + 1}-${crypto.randomBytes(3).toString("hex")}`,
        text: item.text.trim().slice(0, 240),
        done: Boolean(item.done),
      }));
  } else {
    // Delegated non-admin hosts can checkmark discussed items during the meeting without altering admin agenda items.
    const doneById = new Map<string, boolean>();
    for (const item of opts.agenda) {
      if (item.id) doneById.set(item.id, Boolean(item.done));
    }
    nextAgenda = existingAgenda.map((item, idx) => {
      const id = item.id || `ag-${idx + 1}`;
      return {
        id,
        text: item.text,
        done: doneById.has(id) ? Boolean(doneById.get(id)) : Boolean(item.done),
      };
    });
  }

  const ts = nowIso(opts.now);
  await db.execute({
    sql: `UPDATE clarion_circle_meetings SET agenda_json = ?, updated_at = ? WHERE id = ? AND circle_id = ?`,
    args: [JSON.stringify(nextAgenda), ts, opts.meetingId, opts.circleId],
  });

  await recordAudit({
    circleId: opts.circleId,
    meetingId: opts.meetingId,
    actorUserId: actor.userId,
    actorName: actor.displayName,
    action: isAdmin ? "agenda.updated" : "agenda.checkmarked",
    details: { count: nextAgenda.length, discussed: nextAgenda.filter((a) => a.done).length },
    now: opts.now,
  });

  return getMeetingDetail(opts.circleId, opts.meetingId, actor.userId, opts.now);
}

export async function postAgendaComment(opts: {
  circleId: string;
  meetingId: string;
  agendaItemId: string;
  userId: string;
  body: string;
  now?: Date;
}): Promise<ClarionCircleMeetingAgendaCommentView> {
  await assertSchemaReady();
  const member = await requireActiveMembership(opts.circleId, opts.userId);
  const row = await getMeetingRow(opts.circleId, opts.meetingId);
  const status = String(row.status) as CircleMeetingStatus;
  if (status === "concluded" || status === "cancelled") {
    throw new CircleMeetingError(409, "meeting_ended", "Agenda comments are closed once a meeting has concluded.");
  }

  const agenda = parseJsonArray<ClarionCircleMeetingAgendaItem>(row.agenda_json);
  const exists = agenda.some((item, idx) => (item.id || `ag-${idx + 1}`) === opts.agendaItemId);
  if (!exists) {
    throw new CircleMeetingError(404, "agenda_item_not_found", "Agenda point not found.");
  }

  const cleanBody = opts.body.trim().slice(0, 500);
  if (!cleanBody) {
    throw new CircleMeetingError(400, "empty_comment", "Comment cannot be empty.");
  }

  if (!(await hasTable("clarion_circle_meeting_agenda_comments"))) {
    throw new CircleMeetingError(503, "migrations_pending", "Agenda comments table is not yet migrated.");
  }

  const id = newId("cmac");
  const ts = nowIso(opts.now);
  await db.execute({
    sql: `INSERT INTO clarion_circle_meeting_agenda_comments
          (id, meeting_id, circle_id, agenda_item_id, author_user_id, author_name, body, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, opts.meetingId, opts.circleId, opts.agendaItemId, member.userId, member.displayName, cleanBody, ts],
  });

  return {
    id,
    agendaItemId: opts.agendaItemId,
    authorUserId: member.userId,
    authorName: member.displayName,
    body: cleanBody,
    createdAt: ts,
  };
}

export async function saveMeetingMinutes(opts: {
  circleId: string;
  meetingId: string;
  actorUserId: string;
  summary: string;
  keyTakeaways?: string[];
  decisions?: Array<string | ClarionCircleMeetingDecision>;
  followUps?: ClarionCircleMeetingFollowUp[];
  publish?: boolean;
  now?: Date;
}): Promise<ClarionCircleMeetingMinutesView> {
  await assertSchemaReady();
  const actor = await requireActiveMembership(opts.circleId, opts.actorUserId);
  const row = await getMeetingRow(opts.circleId, opts.meetingId);
  const canHost = await hasMeetingHostAuthority(actor, row);
  if (!canHost) {
    throw new CircleMeetingError(403, "host_authority_required", "Only authorized hosts or Circle admins can prepare or publish minutes.");
  }

  const cleanSummary = opts.summary.trim().slice(0, 4000);
  const keyTakeaways = (opts.keyTakeaways ?? [])
    .map((t) => String(t).trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 20);
  const decisions: ClarionCircleMeetingDecision[] = (opts.decisions ?? [])
    .map((d): ClarionCircleMeetingDecision | null => {
      if (typeof d === "string") {
        const text = d.trim().slice(0, 300);
        return text ? { text, agendaRef: null } : null;
      }
      if (d && typeof d.text === "string") {
        const text = d.text.trim().slice(0, 300);
        return text ? { text, agendaRef: d.agendaRef ? String(d.agendaRef).trim().slice(0, 64) : null } : null;
      }
      return null;
    })
    .filter((d): d is ClarionCircleMeetingDecision => Boolean(d))
    .slice(0, 30);

  const followUps: ClarionCircleMeetingFollowUp[] = (opts.followUps ?? [])
    .filter((f) => f && typeof f.item === "string" && f.item.trim().length > 0)
    .slice(0, 30)
    .map((f) => ({
      item: f.item.trim().slice(0, 300),
      assigneeUserId: f.assigneeUserId ? String(f.assigneeUserId) : null,
      assigneeName: f.assigneeName ? String(f.assigneeName).trim().slice(0, 100) : null,
      dueDate: f.dueDate ? String(f.dueDate).trim().slice(0, 32) : null,
      agendaRef: f.agendaRef ? String(f.agendaRef).trim().slice(0, 64) : null,
    }));

  const status = opts.publish ? "published" : "draft";
  const ts = nowIso(opts.now);
  const id = newId("cmin");
  const hasTakeawaysCol = await hasColumn("clarion_circle_meeting_minutes", "key_takeaways_json");

  if (hasTakeawaysCol) {
    await db.execute({
      sql: `INSERT INTO clarion_circle_meeting_minutes
            (id, meeting_id, circle_id, summary, key_takeaways_json, decisions_json, follow_ups_json, status,
             published_at, published_by, published_by_name, updated_by, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(meeting_id) DO UPDATE SET
              summary = excluded.summary,
              key_takeaways_json = excluded.key_takeaways_json,
              decisions_json = excluded.decisions_json,
              follow_ups_json = excluded.follow_ups_json,
              status = CASE WHEN excluded.status = 'published' THEN 'published' ELSE clarion_circle_meeting_minutes.status END,
              published_at = CASE WHEN excluded.status = 'published' THEN COALESCE(clarion_circle_meeting_minutes.published_at, excluded.published_at) ELSE clarion_circle_meeting_minutes.published_at END,
              published_by = CASE WHEN excluded.status = 'published' THEN COALESCE(clarion_circle_meeting_minutes.published_by, excluded.published_by) ELSE clarion_circle_meeting_minutes.published_by END,
              published_by_name = CASE WHEN excluded.status = 'published' THEN COALESCE(clarion_circle_meeting_minutes.published_by_name, excluded.published_by_name) ELSE clarion_circle_meeting_minutes.published_by_name END,
              updated_by = excluded.updated_by,
              updated_at = excluded.updated_at`,
      args: [
        id,
        opts.meetingId,
        opts.circleId,
        cleanSummary,
        JSON.stringify(keyTakeaways),
        JSON.stringify(decisions),
        JSON.stringify(followUps),
        status,
        opts.publish ? ts : null,
        opts.publish ? actor.userId : null,
        opts.publish ? actor.displayName : null,
        actor.userId,
        ts,
        ts,
      ],
    });
  } else {
    await db.execute({
      sql: `INSERT INTO clarion_circle_meeting_minutes
            (id, meeting_id, circle_id, summary, decisions_json, follow_ups_json, status,
             published_at, published_by, published_by_name, updated_by, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(meeting_id) DO UPDATE SET
              summary = excluded.summary,
              decisions_json = excluded.decisions_json,
              follow_ups_json = excluded.follow_ups_json,
              status = CASE WHEN excluded.status = 'published' THEN 'published' ELSE clarion_circle_meeting_minutes.status END,
              published_at = CASE WHEN excluded.status = 'published' THEN COALESCE(clarion_circle_meeting_minutes.published_at, excluded.published_at) ELSE clarion_circle_meeting_minutes.published_at END,
              published_by = CASE WHEN excluded.status = 'published' THEN COALESCE(clarion_circle_meeting_minutes.published_by, excluded.published_by) ELSE clarion_circle_meeting_minutes.published_by END,
              published_by_name = CASE WHEN excluded.status = 'published' THEN COALESCE(clarion_circle_meeting_minutes.published_by_name, excluded.published_by_name) ELSE clarion_circle_meeting_minutes.published_by_name END,
              updated_by = excluded.updated_by,
              updated_at = excluded.updated_at`,
      args: [
        id,
        opts.meetingId,
        opts.circleId,
        cleanSummary,
        JSON.stringify(decisions),
        JSON.stringify(followUps),
        status,
        opts.publish ? ts : null,
        opts.publish ? actor.userId : null,
        opts.publish ? actor.displayName : null,
        actor.userId,
        ts,
        ts,
      ],
    });
  }

  await recordAudit({
    circleId: opts.circleId,
    meetingId: opts.meetingId,
    actorUserId: actor.userId,
    actorName: actor.displayName,
    action: opts.publish ? "minutes.published" : "minutes.saved_draft",
    now: opts.now,
  });

  const saved = await db.execute({
    sql: `SELECT id, meeting_id, summary, ${hasTakeawaysCol ? "key_takeaways_json," : ""} decisions_json, follow_ups_json, status,
                 published_at, published_by_name, updated_at
          FROM clarion_circle_meeting_minutes WHERE meeting_id = ?`,
    args: [opts.meetingId],
  });
  const r = saved.rows[0]!;
  return {
    id: String(r.id),
    meetingId: String(r.meeting_id),
    summary: String(r.summary || ""),
    keyTakeaways: hasTakeawaysCol ? parseJsonArray<string>(r.key_takeaways_json) : [],
    decisions,
    followUps: parseJsonArray<ClarionCircleMeetingFollowUp>(r.follow_ups_json),
    status: r.status === "published" ? "published" : "draft",
    publishedAt: r.published_at ? String(r.published_at) : null,
    publishedByName: r.published_by_name ? String(r.published_by_name) : null,
    updatedAt: String(r.updated_at),
  };
}

export async function listUserInAppReminders(userId: string): Promise<ClarionCircleInAppReminderView[]> {
  if (!(await isCircleMeetingsSchemaReady())) return [];
  const res = await db.execute({
    sql: `SELECT r.id, r.circle_id, c.name AS circle_name, r.meeting_id, m.title AS meeting_title,
                 r.offset_minutes, m.scheduled_start_at, r.dispatched_at
          FROM clarion_circle_meeting_reminders r
          JOIN clarion_circles c ON c.id = r.circle_id AND c.status = 'active'
          JOIN clarion_circle_meetings m ON m.id = r.meeting_id AND m.status IN ('scheduled', 'active')
          JOIN clarion_circle_members cm ON cm.circle_id = r.circle_id AND cm.user_id = r.recipient_user_id AND cm.status = 'active'
          WHERE r.recipient_user_id = ?
            AND r.channel = 'in_app'
            AND r.status = 'dispatched'
          ORDER BY r.dispatched_at DESC
          LIMIT 20`,
    args: [userId],
  });
  return res.rows.map((r) => ({
    id: String(r.id),
    circleId: String(r.circle_id),
    circleName: String(r.circle_name),
    meetingId: String(r.meeting_id),
    meetingTitle: String(r.meeting_title),
    offsetMinutes: Number(r.offset_minutes),
    scheduledStartAt: String(r.scheduled_start_at),
    dispatchedAt: String(r.dispatched_at),
    url: `/clarion/circles?circle=${encodeURIComponent(String(r.circle_id))}&meeting=${encodeURIComponent(String(r.meeting_id))}`,
  }));
}
