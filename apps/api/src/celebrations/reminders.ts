import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { getChannelsConfig } from "../channels/settings.js";
import { inPractice } from "../db/practice-context.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { sendPushToUser,type PushPayload,type PushDeliveryResult } from "../lib/webpush.js";

export async function birthdayReminderReady() {
  const cfg=await getChannelsConfig();
  return !inPractice() && cfg.celebrations.enabled && cfg.celebrations.birthdayRemindersEnabled
    && await hasTable("clarion_birthday_reminders") && await hasTable("clarion_birthday_reminder_settings");
}
export function eatDay(now:Date) {
  const local=new Date(now.getTime()+3*3600000);
  const start=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate())-3*3600000;
  return {start:new Date(start).toISOString(),end:new Date(start+86400000).toISOString(),hour:local.getUTCHours()};
}
const validJoins="FROM clarion_birthday_reminders r JOIN clarion_birthday_reminder_settings s ON s.event_id=r.event_id JOIN clarion_celebrations e ON e.id=r.event_id JOIN clarion_celebration_guests g ON g.id=r.guest_id AND g.event_id=e.id JOIN users u ON u.id=r.user_id";
const validWhere="r.enabled=1 AND s.enabled=1 AND e.status='published' AND e.template='birthday' AND g.status!='revoked' AND r.invite_hash=g.invite_hash AND u.status='active' AND u.phone=g.phone";
export async function birthdayReminders(userId:string,now=new Date()) {
  if(!(await birthdayReminderReady()))return [];
  const day=eatDay(now);
  const result=await db.execute({sql:`SELECT r.event_id,e.title,e.starts_at,CASE WHEN e.starts_at>=? AND e.starts_at<? THEN 1 ELSE 0 END AS today ${validJoins} WHERE ${validWhere} AND r.user_id=? AND e.starts_at>=? ORDER BY e.starts_at LIMIT 100`,args:[day.start,day.end,userId,day.start]});
  return result.rows;
}
export async function birthdayReminderEventEnabled(eventId:string) {
  if(!(await birthdayReminderReady()))return false;
  return !!(await db.execute({sql:"SELECT 1 FROM clarion_birthday_reminder_settings s JOIN clarion_celebrations e ON e.id=s.event_id WHERE s.event_id=? AND s.enabled=1 AND e.template='birthday' AND e.status='published'",args:[eventId]})).rows.length;
}
export async function permittedBirthdayGuest(eventId:string,userId:string) {
  if(!(await birthdayReminderReady()))return null;
  return (await db.execute({sql:`SELECT g.id,e.id AS event_id ${validJoins} WHERE ${validWhere} AND r.event_id=? AND r.user_id=?`,args:[eventId,userId]})).rows[0]??null;
}
/** Real opted-in push only. Claim durably before dispatch, not after: an ambiguous send never creates a second notification.
 * The in-app reminder remains available regardless of push outcome. */
export async function sweepBirthdayReminders(opts?:{now?:Date;sender?:(userId:string,payload:PushPayload)=>Promise<PushDeliveryResult>}) {
  const result={dispatched:0,failed:0,skipped:0};
  if(!(await birthdayReminderReady())||await getPlatformEnvironment()!=="live")return result;
  const cfg=(await getChannelsConfig()).celebrations;
  const now=opts?.now??new Date(), day=eatDay(now);
  if(!cfg.birthdayRemindersPush||day.hour<cfg.birthdayReminderHour)return result;
  const rows=(await db.execute({sql:`SELECT r.event_id,r.user_id ${validJoins} WHERE ${validWhere} AND r.allow_push=1 AND r.push_claimed_at IS NULL AND e.starts_at>=? AND e.starts_at<? ORDER BY e.starts_at LIMIT 100`,args:[day.start,day.end]})).rows;
  for(const row of rows){
    const userId=String(row.user_id),eventId=String(row.event_id);
    const claimed=await db.execute({sql:`UPDATE clarion_birthday_reminders SET push_claimed_at=?,push_status='claimed' WHERE event_id=? AND user_id=? AND push_claimed_at IS NULL AND allow_push=1 AND EXISTS(SELECT 1 ${validJoins} WHERE ${validWhere} AND r.event_id=? AND r.user_id=?)`,args:[now.toISOString(),eventId,userId,eventId,userId]});
    if(!claimed.rowsAffected)continue;
    let status:string;
    try {
      const delivery=await (opts?.sender??sendPushToUser)(userId,{title:"A birthday to celebrate",body:"Open Clarion to send a wish.",url:"/clarion/celebrations",tag:"celebration-message-"+eventId,ttlSeconds:3600});
      status=delivery.status;
      if(status==="dispatched")result.dispatched++;else if(status==="failed")result.failed++;else result.skipped++;
    }catch{status="failed";result.failed++;}
    await db.execute({sql:"UPDATE clarion_birthday_reminders SET push_status=? WHERE event_id=? AND user_id=?",args:[status,eventId,userId]});
  }
  return result;
}
