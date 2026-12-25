import { db } from "../db/client.js";
import { notifyUser } from "../lib/webpush.js";
import { getLearnSettings } from "../education/settings.js";
import { getLearnStudioOptions } from "./ai/config.js";
import { generateSchema } from "./generation-input.js";
import { generationPayload } from "./generation-lifecycle.js";
import { hasNarrationSchema } from "./narration.js";
import { runCourseGenerationJob } from "./pipeline.js";
import { getGenerationJobStatus } from "./service.js";

// Cloudflare's HTTP waitUntil is limited to 30s after the response. The
// scheduled Worker has a longer execution budget; Node dev remains inline.
export function canDeferGeneration(context: { executionCtx: unknown }): boolean {
  try { return Boolean(context.executionCtx); } catch { return false; }
}
export async function sweepDurableLearnGeneration(
  sendReady: typeof notifyUser = notifyUser,
): Promise<{ processed: number }> {
  const schema = await hasNarrationSchema();
  if (!schema.jobCols) return { processed: 0 };
  const rows = await db.execute({sql: `SELECT j.*,c.language AS course_language
    FROM learn_generation_jobs j JOIN learn_courses c ON c.id=j.course_id
    WHERE j.status='queued' AND c.status='generating' AND c.creator_id=j.user_id
      AND json_valid(j.job_payload_json)
      AND json_extract(j.job_payload_json,'$.durableQueued')=1
      AND (j.running_lock_until IS NULL OR j.running_lock_until<=datetime('now'))
      AND NOT EXISTS(SELECT 1 FROM learn_lessons l WHERE l.course_id=c.id)
      AND NOT EXISTS(SELECT 1 FROM learn_generation_jobs active WHERE active.status='running'
        AND active.running_lock_until>datetime('now') AND json_valid(active.job_payload_json)
        AND json_extract(active.job_payload_json,'$.durableQueued')=1)
    ORDER BY j.created_at ASC LIMIT 1`,args:[]});
  const row = rows.rows[0];
  if (!row) { await notifyCompletedDurableLearn(sendReady); return { processed: 0 }; }
  if (!(await getLearnStudioOptions()).enabled) return { processed: 0 };
  const payload = generationPayload(row);
  const parsed = generateSchema.safeParse(payload.typedInput);
  if (!parsed.success || typeof payload.runNonce !== "string" || payload.cancelledAt) return { processed: 0 };
  const data = parsed.data;
  const requireCompleteNarration=Boolean(payload.requireCompleteNarration)||(await getLearnSettings()).requireCompleteNarration;
  const courseId=String(row.course_id),userId=String(row.user_id),jobId=String(row.id);
  await runCourseGenerationJob({...data,courseId,userId,jobId,runNonce:payload.runNonce,
    generationProfile:"explorer",durableQueue:true,language:data.language||String(row.course_language||"English"),
    includeAudio:requireCompleteNarration||data.includeAudio,includeVideo:false,requireCompleteNarration});
  await notifyCompletedDurableLearn(sendReady);
  return { processed: 1 };
}

// Also runs when no queued job is available: a narration recovery may have
// completed later. The notice record is durable even with push disabled.
export async function notifyCompletedDurableLearn(sendReady: typeof notifyUser=notifyUser): Promise<void> {
  const rows=await db.execute({sql:`SELECT j.id,j.course_id,j.user_id,j.job_payload_json
    FROM learn_generation_jobs j JOIN learn_courses c ON c.id=j.course_id
    WHERE j.status='completed' AND c.status IN ('ready','published') AND c.creator_id=j.user_id
      AND json_valid(j.job_payload_json) AND json_extract(j.job_payload_json,'$.durableQueued')=1
      AND json_extract(j.job_payload_json,'$.readyNoticeAt') IS NULL
    ORDER BY j.updated_at ASC LIMIT 3`,args:[]});
  for(const row of rows.rows){
    const payload=generationPayload(row);
    const courseId=String(row.course_id),userId=String(row.user_id),jobId=String(row.id);
    const job=await getGenerationJobStatus(courseId,userId);
    if(job.status!=="completed"||job.narration?.canOpenCourse===false)continue;
    const claimed=await db.execute({sql:`UPDATE learn_generation_jobs
      SET job_payload_json=json_set(job_payload_json,'$.readyNoticeAt',datetime('now'))
      WHERE id=? AND status='completed' AND json_extract(job_payload_json,'$.runNonce')=?
        AND json_extract(job_payload_json,'$.readyNoticeAt') IS NULL`,args:[jobId,payload.runNonce]});
    if(claimed.rowsAffected===1) await sendReady(userId,{title:"Your AI course is ready",
      body:"Open Peebee to start learning.",url:`/learn/play/${encodeURIComponent(courseId)}`,tag:`learn-ready-${courseId}`}).catch(()=>undefined);
  }
}
