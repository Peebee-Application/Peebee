import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";

export interface CareSweepResult {
  reminders24h: number;
  reminders2h: number;
  waitlistExpired: number;
}

/**
 * Discreet Peebee Care background sweep:
 * 1. Sends T-24h and T-2h logistical appointment reminders (at most once per
 *    appointment, never exposing clinical or specialty details).
 * 2. Expires stale waitlist offers whose 15-minute claim window has elapsed.
 */
export async function sweepCareRemindersAndWaitlist(nowMs = Date.now()): Promise<CareSweepResult> {
  const result: CareSweepResult = { reminders24h: 0, reminders2h: 0, waitlistExpired: 0 };

  if (await hasTable("care_appointments") && await hasTable("care_notifications")) {
    const today = new Date(nowMs + 3 * 3600 * 1000).toISOString().slice(0, 10);
    const tomorrow = new Date(nowMs + 27 * 3600 * 1000).toISOString().slice(0, 10);

    const appts = await db.execute({
      sql: `SELECT id, booking_ref, patient_user_id, appointment_date, slot_start, delay_minutes
            FROM care_appointments
            WHERE status IN ('confirmed', 'rescheduled')
              AND appointment_date IN (?, ?)
            LIMIT 200`,
      args: [today, tomorrow],
    });

    for (const a of appts.rows) {
      const apptMs = Date.parse(`${String(a.appointment_date)}T${String(a.slot_start)}:00+03:00`);
      if (!Number.isFinite(apptMs)) continue;
      const diffMins = (apptMs - nowMs) / 60000;
      if (diffMins <= 0 || diffMins > 24 * 60) continue;

      const reminderType = diffMins <= 120 ? "appointment_reminder_2h" : "appointment_reminder_24h";
      const already = await db.execute({
        sql: `SELECT 1 FROM care_notifications WHERE appointment_id = ? AND notification_type = ? LIMIT 1`,
        args: [a.id, reminderType],
      });
      if (already.rows.length > 0) continue;

      const ref = String(a.booking_ref);
      const delayNote = Number(a.delay_minutes ?? 0) > 0 ? ` Current clinic delay: +${a.delay_minutes} min.` : "";
      const title = reminderType === "appointment_reminder_2h" ? "Upcoming appointment (2h reminder)" : "Upcoming appointment tomorrow";
      const message =
        reminderType === "appointment_reminder_2h"
          ? `Peebee Care Ref ${ref}: Your confirmed visit is scheduled at ${String(a.slot_start)} EAT today.${delayNote}`
          : `Peebee Care Ref ${ref}: Confirmed visit on ${String(a.appointment_date)} at ${String(a.slot_start)} EAT. Please cancel early if you cannot attend.`;

      await db.execute({
        sql: `INSERT INTO care_notifications (id, recipient_user_id, appointment_id, channel, notification_type, title, message, discreet_ref, status)
              VALUES (?, ?, ?, 'in_app', ?, ?, ?, ?, 'sent')`,
        args: [newId("care"), String(a.patient_user_id), String(a.id), reminderType, title, message, ref],
      });

      if (reminderType === "appointment_reminder_2h") result.reminders2h++;
      else result.reminders24h++;
    }
  }

  if (await hasTable("care_waitlist")) {
    const expiredRes = await db.execute({
      sql: `UPDATE care_waitlist SET status = 'expired', updated_at = datetime('now')
            WHERE status = 'offered' AND expires_at IS NOT NULL AND expires_at < ?`,
      args: [new Date(nowMs).toISOString()],
    });
    result.waitlistExpired = Number(expiredRes.rowsAffected ?? 0);
  }

  return result;
}
