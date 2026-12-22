import { db, executeBatch } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { sendPushToUser, type PushDeliveryResult, type PushPayload } from "../lib/webpush.js";
import { isCircleMeetingsSchemaReady, maybeAutoStartMeeting } from "./service.js";
import { getClarionCircleMeetingsConfig } from "./settings.js";

export type ReminderPushSender = (userId: string, payload: PushPayload) => Promise<PushDeliveryResult>;

export interface CircleMeetingsSweepResult {
  autoStarted: number;
  noShowExpired: number;
  maxDurationEnded: number;
  staleParticipantsUpdated: number;
  remindersEnqueued: number;
  remindersDispatched: number;
  remindersFailed: number;
  remindersSkipped: number;
  remindersCancelled: number;
}

const MAX_DISPATCH_ATTEMPTS = 3;

/**
 * Durable server sweep for live Clarion Circle meetings.
 * - Auto-starts scheduled meetings with auto_start=1 at scheduled_start_at (never auto-joins or opens mics).
 * - Expires no-show manual meetings after noShowExpiryMinutes.
 * - Auto-concludes active meetings past maxDurationMinutes.
 * - Marks stale participants reconnecting/left based on presenceTimeoutSeconds.
 * - Enqueues and dispatches idempotent 15/10/5-minute reminders using Admin-controlled policy.
 *
 * Accepts injectable `now` and `pushSender` for deterministic fake-clock tests.
 */
export async function sweepClarionCircleMeetings(opts?: {
  now?: Date;
  pushSender?: ReminderPushSender;
}): Promise<CircleMeetingsSweepResult> {
  const result: CircleMeetingsSweepResult = {
    autoStarted: 0,
    noShowExpired: 0,
    maxDurationEnded: 0,
    staleParticipantsUpdated: 0,
    remindersEnqueued: 0,
    remindersDispatched: 0,
    remindersFailed: 0,
    remindersSkipped: 0,
    remindersCancelled: 0,
  };

  if (!(await isCircleMeetingsSchemaReady())) return result;

  const config = await getClarionCircleMeetingsConfig();
  const now = opts?.now ?? new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const pushSender = opts?.pushSender ?? sendPushToUser;

  // 1. Auto-start eligible scheduled meetings
  if (config.enabled && config.autoStartAllowed) {
    const dueStart = await db.execute({
      sql: `SELECT id, circle_id FROM clarion_circle_meetings
            WHERE status = 'scheduled' AND auto_start = 1 AND scheduled_start_at <= ?`,
      args: [nowIso],
    });
    for (const row of dueStart.rows) {
      const started = await maybeAutoStartMeeting(String(row.circle_id), String(row.id), now);
      if (started) result.autoStarted++;
    }
  }

  // 2. Expire manual-start scheduled meetings that passed noShowExpiryMinutes
  const noShowCutoffIso = new Date(nowMs - config.noShowExpiryMinutes * 60_000).toISOString();
  const expiredRes = await db.execute({
    sql: `SELECT id, circle_id FROM clarion_circle_meetings
          WHERE status = 'scheduled' AND auto_start = 0 AND scheduled_start_at <= ?`,
    args: [noShowCutoffIso],
  });
  for (const row of expiredRes.rows) {
    const meetingId = String(row.id);
    const circleId = String(row.circle_id);
    const upd = await db.execute({
      sql: `UPDATE clarion_circle_meetings
            SET status = 'concluded', ended_at = ?, ended_by = 'system:no_show_expired',
                room_revoked_at = ?, room_secret = '', updated_at = ?
            WHERE id = ? AND status = 'scheduled'`,
      args: [nowIso, nowIso, nowIso, meetingId],
    });
    if ((upd.rowsAffected ?? 0) > 0) {
      result.noShowExpired++;
      await db.execute({
        sql: `INSERT INTO clarion_circle_meeting_audit
              (id, circle_id, meeting_id, actor_user_id, actor_name, action, details_json, created_at)
              VALUES (?, ?, ?, NULL, 'System Scheduler', 'meeting.no_show_expired', ?, ?)`,
        args: [newId("cma"), circleId, meetingId, JSON.stringify({ noShowExpiryMinutes: config.noShowExpiryMinutes }), nowIso],
      });
    }
  }

  // 3. Conclude active meetings that exceeded maxDurationMinutes
  const maxDurCutoffIso = new Date(nowMs - config.maxDurationMinutes * 60_000).toISOString();
  const overdueActive = await db.execute({
    sql: `SELECT id, circle_id FROM clarion_circle_meetings
          WHERE status = 'active' AND started_at IS NOT NULL AND started_at <= ?`,
    args: [maxDurCutoffIso],
  });
  for (const row of overdueActive.rows) {
    const meetingId = String(row.id);
    const circleId = String(row.circle_id);
    await executeBatch([
      {
        sql: `UPDATE clarion_circle_meetings
              SET status = 'concluded', ended_at = ?, ended_by = 'system:max_duration',
                  room_revoked_at = ?, room_secret = '', updated_at = ?
              WHERE id = ? AND status = 'active'`,
        args: [nowIso, nowIso, nowIso, meetingId],
      },
      {
        sql: `UPDATE clarion_circle_meeting_participants
              SET status = 'left', is_muted = 1, is_speaking = 0, left_at = COALESCE(left_at, ?)
              WHERE meeting_id = ? AND status != 'left'`,
        args: [nowIso, meetingId],
      },
    ]);
    result.maxDurationEnded++;
    await db.execute({
      sql: `INSERT INTO clarion_circle_meeting_audit
            (id, circle_id, meeting_id, actor_user_id, actor_name, action, details_json, created_at)
            VALUES (?, ?, ?, NULL, 'System Scheduler', 'meeting.max_duration_ended', ?, ?)`,
      args: [newId("cma"), circleId, meetingId, JSON.stringify({ maxDurationMinutes: config.maxDurationMinutes }), nowIso],
    });
  }

  // 4. Stale participant presence transitions
  const reconnectCutoff = new Date(nowMs - config.presenceTimeoutSeconds * 1000).toISOString();
  const leftCutoff = new Date(nowMs - config.presenceTimeoutSeconds * 3 * 1000).toISOString();
  const [toReconnecting = 0, toLeft = 0] = await executeBatch([
    {
      sql: `UPDATE clarion_circle_meeting_participants
            SET status = 'reconnecting', is_speaking = 0
            WHERE status = 'connected' AND last_seen_at < ?`,
      args: [reconnectCutoff],
    },
    {
      sql: `UPDATE clarion_circle_meeting_participants
            SET status = 'left', is_muted = 1, is_speaking = 0, left_at = ?
            WHERE status = 'reconnecting' AND last_seen_at < ?`,
      args: [nowIso, leftCutoff],
    },
  ]);
  result.staleParticipantsUpdated = toReconnecting + toLeft;

  // 5. Cancel any stale reminders whose meeting was cancelled/concluded or rescheduled
  const cancelStale = await db.execute({
    sql: `UPDATE clarion_circle_meeting_reminders
          SET status = 'cancelled', last_error = 'stale_or_ended'
          WHERE status IN ('pending', 'queued', 'failed')
            AND EXISTS (
              SELECT 1 FROM clarion_circle_meetings m
              WHERE m.id = clarion_circle_meeting_reminders.meeting_id
                AND (m.status != 'scheduled' OR m.schedule_version != clarion_circle_meeting_reminders.schedule_version)
            )`,
    args: [],
  });
  result.remindersCancelled += Number(cancelStale.rowsAffected ?? 0);

  if (!config.enabled || !config.remindersEnabled) {
    return result;
  }

  const activeChannels: ("push" | "in_app")[] = [];
  if (config.reminderChannels.push) activeChannels.push("push");
  if (config.reminderChannels.inApp) activeChannels.push("in_app");
  if (activeChannels.length === 0) return result;

  // 6. Enqueue due reminders for upcoming scheduled meetings
  const maxOffsetMin = Math.max(...config.reminderOffsetsMinutes, 15);
  const horizonIso = new Date(nowMs + maxOffsetMin * 60_000).toISOString();
  const upcomingRes = await db.execute({
    sql: `SELECT m.id, m.circle_id, m.title, m.scheduled_start_at, m.schedule_version, m.created_at
          FROM clarion_circle_meetings m
          JOIN clarion_circles c ON c.id = m.circle_id AND c.status = 'active'
          WHERE m.status = 'scheduled'
            AND m.scheduled_start_at > ?
            AND m.scheduled_start_at <= ?`,
    args: [nowIso, horizonIso],
  });

  // Sort offsets descending (e.g. [15, 10, 5])
  const offsets = [...config.reminderOffsetsMinutes].sort((a, b) => b - a);

  for (const m of upcomingRes.rows) {
    const meetingId = String(m.id);
    const circleId = String(m.circle_id);
    const scheduleVersion = Number(m.schedule_version ?? 1);
    const startMs = new Date(String(m.scheduled_start_at)).getTime();
    if (Number.isNaN(startMs) || startMs <= nowMs) continue;

    // Determine which offsets are due right now.
    // For meetings scheduled < 15 minutes ahead or when scheduler wakes late:
    // find all offsets whose triggerAt <= nowMs, and if multiple were already missed
    // at creation time, only fire the closest relevant offset (avoid bursting 15+10+5 simultaneously).
    const dueOffsets: number[] = [];
    for (let i = 0; i < offsets.length; i++) {
      const offset = offsets[i]!;
      const triggerMs = startMs - offset * 60_000;
      const nextSmallerOffset = offsets[i + 1];
      const nextTriggerMs = nextSmallerOffset !== undefined ? startMs - nextSmallerOffset * 60_000 : startMs;

      // Offset is in its active window: triggerMs <= nowMs < nextTriggerMs
      if (triggerMs <= nowMs && nowMs < nextTriggerMs) {
        dueOffsets.push(offset);
      }
    }

    if (dueOffsets.length === 0) continue;

    const membersRes = await db.execute({
      sql: `SELECT user_id FROM clarion_circle_members WHERE circle_id = ? AND status = 'active'`,
      args: [circleId],
    });

    for (const offset of dueOffsets) {
      const scheduledForIso = new Date(startMs - offset * 60_000).toISOString();
      for (const mem of membersRes.rows) {
        const userId = String(mem.user_id);
        for (const channel of activeChannels) {
          const idempotencyKey = `${meetingId}:v${scheduleVersion}:${userId}:${offset}:${channel}`;
          const ins = await db.execute({
            sql: `INSERT INTO clarion_circle_meeting_reminders
                  (id, meeting_id, circle_id, schedule_version, recipient_user_id, offset_minutes,
                   idempotency_key, scheduled_for, channel, status, attempts, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)
                  ON CONFLICT(idempotency_key) DO NOTHING`,
            args: [
              newId("cmr"),
              meetingId,
              circleId,
              scheduleVersion,
              userId,
              offset,
              idempotencyKey,
              scheduledForIso,
              channel,
              nowIso,
            ],
          });
          if ((ins.rowsAffected ?? 0) > 0) result.remindersEnqueued++;
        }
      }
    }
  }

  // 7. Dispatch pending / retryable failed reminders with membership recheck
  const queueRes = await db.execute({
    sql: `SELECT r.id, r.meeting_id, r.circle_id, r.schedule_version, r.recipient_user_id,
                 r.offset_minutes, r.channel, r.attempts,
                 m.status AS meeting_status, m.schedule_version AS current_version,
                 m.scheduled_start_at,
                 EXISTS (
                   SELECT 1 FROM clarion_circle_members cm
                   WHERE cm.circle_id = r.circle_id AND cm.user_id = r.recipient_user_id AND cm.status = 'active'
                 ) AS is_active_member
          FROM clarion_circle_meeting_reminders r
          JOIN clarion_circle_meetings m ON m.id = r.meeting_id
          WHERE r.status IN ('pending', 'failed')
            AND r.attempts < ?
            AND r.scheduled_for <= ?
          ORDER BY r.scheduled_for ASC
          LIMIT 100`,
    args: [MAX_DISPATCH_ATTEMPTS, nowIso],
  });

  for (const row of queueRes.rows) {
    const id = String(row.id);
    const meetingId = String(row.meeting_id);
    const circleId = String(row.circle_id);
    const userId = String(row.recipient_user_id);
    const offset = Number(row.offset_minutes);
    const channel = String(row.channel) as "push" | "in_app";
    const attempts = Number(row.attempts ?? 0) + 1;
    const meetingStartMs = new Date(String(row.scheduled_start_at)).getTime();

    // Recheck meeting status, version, start time, and active membership before dispatching
    if (
      String(row.meeting_status) !== "scheduled" ||
      Number(row.current_version) !== Number(row.schedule_version) ||
      meetingStartMs <= nowMs
    ) {
      await db.execute({
        sql: `UPDATE clarion_circle_meeting_reminders
              SET status = 'cancelled', last_attempt_at = ?, last_error = 'meeting_no_longer_scheduled'
              WHERE id = ?`,
        args: [nowIso, id],
      });
      result.remindersCancelled++;
      continue;
    }

    if (Number(row.is_active_member) !== 1) {
      await db.execute({
        sql: `UPDATE clarion_circle_meeting_reminders
              SET status = 'skipped', last_attempt_at = ?, last_error = 'not_active_member'
              WHERE id = ?`,
        args: [nowIso, id],
      });
      result.remindersSkipped++;
      continue;
    }

    if (channel === "in_app") {
      await db.execute({
        sql: `UPDATE clarion_circle_meeting_reminders
              SET status = 'dispatched', attempts = ?, last_attempt_at = ?, dispatched_at = ?, last_error = NULL
              WHERE id = ?`,
        args: [attempts, nowIso, nowIso, id],
      });
      result.remindersDispatched++;
      continue;
    }

    // Minimal lock-screen text — no private financial/loan details or sensitive Circle info.
    const url = `/clarion/circles?circle=${encodeURIComponent(circleId)}&meeting=${encodeURIComponent(meetingId)}`;
    const payload: PushPayload = {
      title: `Circle meeting in ${offset} min`,
      body: "Tap to open your private Circle meeting room.",
      url,
      tag: `clarion-circle-meeting-${meetingId}-${offset}`,
      ttlSeconds: Math.max(60, offset * 60),
    };

    try {
      const delivery = await pushSender(userId, payload);
      if (delivery.status === "dispatched") {
        await db.execute({
          sql: `UPDATE clarion_circle_meeting_reminders
                SET status = 'dispatched', attempts = ?, last_attempt_at = ?, dispatched_at = ?, last_error = NULL
                WHERE id = ?`,
          args: [attempts, nowIso, nowIso, id],
        });
        result.remindersDispatched++;
      } else if (delivery.status === "failed") {
        await db.execute({
          sql: `UPDATE clarion_circle_meeting_reminders
                SET status = 'failed', attempts = ?, last_attempt_at = ?, last_error = 'push_delivery_failed'
                WHERE id = ?`,
          args: [attempts, nowIso, id],
        });
        result.remindersFailed++;
      } else {
        // disabled | unconfigured | no_subscriptions — honest skipped state, never pretends dispatched!
        await db.execute({
          sql: `UPDATE clarion_circle_meeting_reminders
                SET status = 'skipped', attempts = ?, last_attempt_at = ?, last_error = ?
                WHERE id = ?`,
          args: [attempts, nowIso, delivery.status, id],
        });
        result.remindersSkipped++;
      }
    } catch (err) {
      await db.execute({
        sql: `UPDATE clarion_circle_meeting_reminders
              SET status = 'failed', attempts = ?, last_attempt_at = ?, last_error = ?
              WHERE id = ?`,
        args: [attempts, nowIso, err instanceof Error ? err.message.slice(0, 200) : "push_error", id],
      });
      result.remindersFailed++;
    }
  }

  return result;
}
