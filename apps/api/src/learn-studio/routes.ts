import type { InArgs } from "@libsql/client/web";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { CourseDepth, LearnStudioQuestionFeedback } from "@peebee/shared";
import { requireAuth, resolveOptionalAuth } from "../auth/middleware.js";
import { db,executeBatch,requireChangedRow,type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasColumns } from "../lib/schema.js";
import { consume, tooManyRequests } from "../lib/ratelimit.js";
import { uploadResponseHeaders } from "../storage/r2.js";
import { createLearnAiSuite } from "./ai/index.js";
import { getLearnStudioOptions } from "./ai/config.js";
import {canReadNarration,narrationCourseScope,signNarrationUrl,signSynthesizedPreview,verifyNarrationUrl} from "./narration-access.js";
import { readMediaAsset, saveMediaAsset, sha256Hex } from "./ai/media-store.js";
import { canReadOriginal, signOriginalGrant, verifyOriginalGrant } from "./original-media.js";
import {canReadGeneratedVisual,generatedVisualScope,isGeneratedVisual,signGeneratedVisual,verifyGeneratedVisual} from "./visual-access.js";
import {safePublicVisualQuery} from "./ai/licensed-images.js";
import { isAllowedAudioMime, MAX_STT_AUDIO_BYTES } from "./ai/stt-service.js";
import { getLearnSettings } from "../education/settings.js";
import { buildCertificateSvg } from "./certificate-svg.js";
import { resolveAllowedCourseLanguage } from "./learning-ai-config.js";
import { DEFAULT_KOKORO_VOICE_ID, KOKORO_CURATED_VOICES, findKokoroVoice } from "./kokoro-voices.js";
import { uploadAudioToActiveCdn } from "./ai/audio-cdn.js";
import { findCachedMedia } from "./ai/media-store.js";
import { isPaidImageTierUser } from "./image-provider-routes.js";
import { hasNarrationSchema, renderCourseNarration, syncCourseNarrationSummary } from "./narration.js";
import { runCourseGenerationJob,type GenerationJobInput } from "./pipeline.js";
import { generateSchema } from "./generation-input.js";
import { canDeferGeneration } from "./durable-generation.js";
import {GENERATION_CANCELLED,generationPayload,preContentLifecycle} from "./generation-lifecycle.js";
import { learnStageRoutes } from "./stage-routes.js";
import { professionalStudioRoutes } from "./professional-routes.js";
import { learnCommunityRoutes } from "./community-routes.js";
import { studyRoutes } from "./study-routes.js";
import { activeDeepPass, getDeepPassSettings, deepPassRoutes } from "./deep-pass.js";
import { playCourseRoutes } from "./play-courses.js";
import { videoToCourseRoutes } from "./video-to-course-routes.js";
import { listAvailableCustomVoicesForUser, voiceCloningRoutes } from "./voice-cloning.js";
import { visibleStudyLessons,studyRevision,lessonProgressPct } from "./study-plan.js";
import {stageDraftSchema} from "./stage-draft-schema.js";
import {
  getProviderCapabilities,
  getNumSetting,
  recordOutcomeEvent,
  requireProviderSellAccess,
  requireProviderStudioAccess,
} from "./entitlements.js";
import {
  LearnStudioError,
  computeAssessmentRating,
  ensureLearnUser,
  getActiveSchoolPassForCourse,
  getCourseDetail,
  getCreatorEarnings,
  getGenerationJobStatus,
  isCourseCertificateEligible,
  issueCertificateForEnrollment,
  learnStudioReady,
  mapCertificate,
  mapCourseSummary,
  mapPublicLearnCourseRow,
  oneRow,
  processLearnCheckout,
  requestCreatorPayout,
  slugifyCourseTopic,
} from "./service.js";

type Row = Record<string, unknown>;

export const learnStudioRoutes = new Hono();

learnStudioRoutes.onError((err, c) => {
  if (err instanceof LearnStudioError) {
    return c.json({ error: err.code, message: err.message, ...(err.details ?? {}) }, err.status);
  }
  if (err instanceof z.ZodError) {
    return c.json(
      { error: "invalid_body", message: err.issues[0]?.message ?? "Invalid request payload." },
      400,
    );
  }
  console.error("Learn Studio error:", err);
  return c.json(
    { error: "learn_studio_error", message: "Something went wrong on Learn Studio. Please try again." },
    500,
  );
});

async function readJson<T extends z.ZodTypeAny>(
  c: Context,
  schema: T,
): Promise<{ ok: true; data: z.infer<T> } | { ok: false; res: Response }> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return {
      ok: false,
      res: c.json(
        { error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid request body." },
        400,
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

// Config is always reachable (even before migration 0207 lands) so the UI can report readiness cleanly.
learnStudioRoutes.get("/config", async (c) => {
  const [ready, cfg, learnSettings] = await Promise.all([
    learnStudioReady(),
    getLearnStudioOptions(),
    getLearnSettings(),
  ]);
  return c.json({
    enabled: cfg.enabled,
    ready,
    marketplaceEnabled: cfg.marketplaceEnabled,
    platformFeePct: cfg.platformFeePct,
    passScorePct: cfg.passScorePct,
    meritScorePct: cfg.meritScorePct,
    distinctionScorePct: cfg.distinctionScorePct,
    maxModules: cfg.maxModules,
    deepTrialPerDay: cfg.deepTrialPerDay,
    minPayoutUgx: cfg.minPayoutUgx,
    providers: {
      text: cfg.textProvider,
      outline: cfg.outlineProvider,
      lesson: cfg.lessonProvider,
      quiz: cfg.quizProvider,
      image: cfg.imageProvider,
      video: cfg.videoProvider,
      tts: cfg.ttsPrimary,
      stt: cfg.sttProvider,
    },
    supportedLanguages: cfg.activeLanguages,
    requireCompleteNarration: learnSettings.requireCompleteNarration,
  });
});

// Curated narrator voices + permanently cached sample previews.
// Authenticated Learn Providers and Admins also receive their compiled custom cloned voices.
learnStudioRoutes.get("/voices", async (c) => {
  const viewer = await resolveOptionalAuth(c).catch(() => null);
  const customVoices = viewer ? await listAvailableCustomVoicesForUser(viewer).catch(() => []) : [];
  c.header("Cache-Control", viewer ? "private, max-age=60" : "public, max-age=300");
  return c.json({
    defaultVoiceId: DEFAULT_KOKORO_VOICE_ID,
    voices: [
      ...customVoices,
      ...KOKORO_CURATED_VOICES.map((v) => ({
        ...v,
        sampleUrl: `/v1/learn/voices/${encodeURIComponent(v.id)}/sample`,
      })),
    ],
  });
});

async function readMediaBytes(id: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  const media = await readMediaAsset(id).catch(() => null);
  if (!media) return null;
  const bytes =
    media.body instanceof Uint8Array
      ? media.body
      : new Uint8Array(await new Response(media.body).arrayBuffer());
  return bytes.byteLength > 0 ? { bytes, mimeType: media.mimeType || "audio/mpeg" } : null;
}

learnStudioRoutes.get("/voices/:voiceId/sample", async (c) => {
  const voice = findKokoroVoice(c.req.param("voiceId"));
  const cacheKey = await sha256Hex(`kokoro-voice-sample:v1:${voice.id}:${voice.sampleText}`);
  const cached = await findCachedMedia(cacheKey).catch(() => null);
  if (cached) {
    const media = await readMediaBytes(cached.id);
    if (media) {
      const body = new Uint8Array(media.bytes.byteLength);
      body.set(media.bytes);
      return new Response(body.buffer, {
        status: 200,
        headers: {
          "Content-Type": media.mimeType,
          "Cache-Control": "public, max-age=31536000, immutable",
          "Accept-Ranges": "bytes",
        },
      });
    }
  }

  const ai = await createLearnAiSuite();
  const synth = await ai.tts.synthesizeSpeech(voice.sampleText, "en", voice.id);
  if (!synth.audioUrl) {
    return c.json(
      { error: "voice_sample_unavailable", message: "Voice sample is unavailable right now. Please try again in a moment." },
      503,
    );
  }

  // If synthesizeSpeech returned a stored media URL, read its bytes and store permanently under voice sample key.
  const match = /\/learn\/media\/([^/?#]+)/i.exec(synth.audioUrl);
  if (match?.[1]) {
    const media = await readMediaBytes(decodeURIComponent(match[1]));
    if (media) {
      const cdn = await uploadAudioToActiveCdn({
        bytes: media.bytes,
        mimeType: media.mimeType,
        publicId: `sample_${voice.id}`,
        folder: "voice-samples",
      });
      await saveMediaAsset({
        cacheKey,
        kind: "audio",
        mimeType: media.mimeType,
        bytes: media.bytes,
        providerUsed: synth.providerUsed || "kokoro-onnx",
      }).catch(() => undefined);
      if (cdn?.url) {
        return c.redirect(cdn.url, 302);
      }
      const body = new Uint8Array(media.bytes.byteLength);
      body.set(media.bytes);
      return new Response(body.buffer, {
        status: 200,
        headers: {
          "Content-Type": media.mimeType,
          "Cache-Control": "public, max-age=31536000, immutable",
          "Accept-Ranges": "bytes",
        },
      });
    }
  }

  return c.json({ error: "voice_sample_unavailable", message: "Could not load voice sample." }, 503);
});

// Gate all database-backed routes on migration 0207 readiness.
learnStudioRoutes.use("*", async (c, next) => {
  if (c.req.path.endsWith("/config") || c.req.path.endsWith("/voices") || /\/voices\/[^/]+\/sample$/.test(c.req.path)) return next();
  if (!(await learnStudioReady())) {
    return c.json(
      {
        error: "migration_pending",
        message: "Peebee Learn AI Studio is waiting for migration 0207_learn_ai_studio.sql to be applied.",
      },
      503,
    );
  }
  return next();
});

// ---------------------------------------------------------------------------
// Public / Anonymous-Capable Endpoints
// ---------------------------------------------------------------------------

// Mount exact Stage media search before the /media/:id asset route.
learnStudioRoutes.route("/", learnStageRoutes);

learnStudioRoutes.get("/media/:id/access", async (c) => {
  const record = await oneRow("SELECT * FROM learn_media_assets WHERE id=? LIMIT 1",[c.req.param("id")]);
  const auth = await resolveOptionalAuth(c);
  if(record && !record.removed_at && !auth?.guestOrderId && !auth?.practice && record.kind==="audio" && record.provider_used!=="creator-upload"){
    const scope=await narrationCourseScope(record,c.req.query("courseId"),c.req.query("lessonId"));
    if(!scope || !(await canReadNarration(record,auth,scope)))return c.json({error:"media_not_found",message:"Media asset not found."},404);
    c.header("Cache-Control","private, no-store");
    return c.json({url:await signNarrationUrl(record,auth,scope),expiresInSeconds:300});
  }
  if(record&&!record.removed_at&&!auth?.guestOrderId&&!auth?.practice&&isGeneratedVisual(record)){
    const scope=await generatedVisualScope(record,c.req.query("courseId"),c.req.query("lessonId"));
    if(!scope||!await canReadGeneratedVisual(record,auth,scope))return c.json({error:"media_not_found",message:"Media asset not found."},404);
    c.header("Cache-Control","private, no-store");return c.json({url:await signGeneratedVisual(record,auth,scope),expiresInSeconds:300});
  }
  if (!record || record.removed_at || auth?.guestOrderId || auth?.practice || !(await canReadOriginal(record, auth))) {
    return c.json({error:"media_not_found",message:"Media asset not found."},404);
  }
  const ticket=await signOriginalGrant(record,auth);
  c.header("Cache-Control","private, no-store");
  return c.json({url:`/v1/learn/media/${encodeURIComponent(String(record.id))}?grant=${encodeURIComponent(ticket)}`,expiresInSeconds:300});
});

learnStudioRoutes.get("/media/:id", async (c) => {
  const mediaId = c.req.param("id");
  const record = await oneRow("SELECT * FROM learn_media_assets WHERE id = ? LIMIT 1", [mediaId]);
  if (!record) return c.json({error:"media_not_found",message:"Media asset not found."},404);
  if (record?.removed_at) {
    return c.json({ error: "asset_removed", message: "This media asset has been removed by Peebee Admin." }, 410);
  }
  // Voice samples are private biometric-like recordings, not public course assets.
  if (record?.kind === "voice_sample") {
    const viewer = await resolveOptionalAuth(c);
    if (!viewer || (viewer.sub !== String(record.owner_id ?? "") && viewer.role !== "admin")) {
      return c.json({ error: "media_not_found", message: "Media asset not found." }, 404);
    }
  }
  const isOriginal=record?.provider_used==="creator-upload";
  const isNarration=record.kind==="audio"&&!isOriginal;
  const isVisual=isGeneratedVisual(record);
  if(isNarration){
    const auth=await resolveOptionalAuth(c);
    if(auth?.guestOrderId||auth?.practice)return c.json({error:"media_not_found",message:"Media asset not found."},404);
    const grant=c.req.query("grant"),scope=c.req.query("scope");
    const allowed=grant&&scope?await verifyNarrationUrl(record,scope,grant,auth):Boolean(auth && await (async()=>{
      const course=await narrationCourseScope(record,c.req.query("courseId"),c.req.query("lessonId"));
      return course&&await canReadNarration(record,auth,course);
    })());
    if(!allowed)return c.json({error:"media_not_found",message:"Media asset not found."},404);
  }
  if(isVisual){
    const auth=await resolveOptionalAuth(c);
    if(auth?.guestOrderId||auth?.practice)return c.json({error:"media_not_found",message:"Media asset not found."},404);
    const grant=c.req.query("grant"),scope=c.req.query("scope");
    const allowed=grant&&scope?await verifyGeneratedVisual(record,auth,scope,grant):Boolean(await (async()=>{
      const course=await generatedVisualScope(record,c.req.query("courseId"),c.req.query("lessonId"));
      return course&&await canReadGeneratedVisual(record,auth,course);
    })());
    if(!allowed)return c.json({error:"media_not_found",message:"Media asset not found."},404);
  }
  if (isOriginal && record) {
    const auth=await resolveOptionalAuth(c);
    const grant=c.req.query("grant");
    if (auth?.guestOrderId || auth?.practice) return c.json({error:"media_not_found",message:"Media asset not found."},404);
    const viewer=auth;
    if (grant) {
      const verified=await verifyOriginalGrant(grant,record);
      if (!verified.valid || (auth && verified.viewer?.sub!==auth.sub)) return c.json({error:"media_not_found",message:"Media asset not found."},404);
      if (!(await canReadOriginal(record, verified.viewer))) return c.json({error:"media_not_found",message:"Media asset not found."},404);
    } else if (!viewer || !(await canReadOriginal(record, viewer))) {
      return c.json({error:"media_not_found",message:"Media asset not found."},404);
    }
  }
  const rangeHeader=c.req.header("range");
  const total=Number(record?.size_bytes??0);
  let range:{offset:number;length:number}|undefined;
  if((isOriginal||isNarration||isVisual) && rangeHeader && Number.isSafeInteger(total) && total>0){
    const m=/^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if(m && (m[1] || m[2])){
      const start=m[1]?Number(m[1]):Math.max(0,total-Number(m[2]));
      const end=m[1]&&m[2]?Math.min(total-1,Number(m[2])):total-1;
      if(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<=end&&end<total){
        range={offset:start,length:end-start+1};
      }
    }
    if(!range)return new Response(null,{status:416,headers:{"Content-Range":`bytes */${total}`,"Cache-Control":"private, no-store"}});
  }
  const asset = await readMediaAsset(mediaId,range);
  if (!asset) return c.json({ error: "media_not_found", message: "Media asset not found." }, 404);
  const baseHeaders: Record<string, string> = {
    ...uploadResponseHeaders(asset.mimeType, "application/octet-stream"),
    "Cache-Control": record?.kind === "voice_sample" || isOriginal || isNarration || isVisual ? "private, no-store" : "public, max-age=31536000, immutable",
    "Accept-Ranges": "bytes",
  };
  if(isNarration||isVisual)baseHeaders["Referrer-Policy"]="no-referrer";
  if(isVisual){baseHeaders["Content-Security-Policy"]="sandbox; default-src 'none'";if(!/^(image\/(jpeg|png|webp)|video\/(mp4|webm|quicktime))$/.test(asset.mimeType))baseHeaders["Content-Type"]="application/octet-stream";}
  if(isOriginal) {
    baseHeaders["Referrer-Policy"]="no-referrer";
    baseHeaders["Content-Security-Policy"]="sandbox; default-src 'none'";
    // Existing uploads were not signature checked. Never serve an active
    // document or a claimed non-media type inline from the API origin.
    if (record?.asset_kind==="document" || record?.asset_kind==="slide_deck" ||
      !/^(image\/(jpeg|png|webp)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|webm|wav|ogg))$/.test(asset.mimeType)) {
      baseHeaders["Content-Type"]="application/octet-stream";
      const ext=asset.mimeType==="application/pdf"?"pdf":asset.mimeType==="application/vnd.openxmlformats-officedocument.presentationml.presentation"?"pptx":asset.mimeType==="application/vnd.openxmlformats-officedocument.wordprocessingml.document"?"docx":"bin";
      const name=String(record?.original_filename??"resource").replace(/\.[^.]+$/,"").replace(/[^a-z0-9_-]/gi,"_").slice(0,100)||"resource";
      baseHeaders["Content-Disposition"]=`attachment; filename="${name}.${ext}"`;
    }
  }
  if(range){
    baseHeaders["Content-Range"]=`bytes ${range.offset}-${range.offset+range.length-1}/${total}`;
    baseHeaders["Content-Length"]=String(range.length);
    return new Response(asset.body instanceof Uint8Array?Buffer.from(asset.body):asset.body,{status:206,headers:baseHeaders});
  }
  if (rangeHeader && asset.body instanceof Uint8Array) {
    const total = asset.body.byteLength;
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < total) {
        const slice = asset.body.subarray(start, end + 1);
        return new Response(Buffer.from(slice), {
          status: 206,
          headers: {
            ...baseHeaders,
            "Content-Range": `bytes ${start}-${end}/${total}`,
            "Content-Length": String(slice.byteLength),
          },
        });
      }
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${total}` },
      });
    }
  }
  if (asset.sizeBytes) {
    baseHeaders["Content-Length"] = String(asset.sizeBytes);
  }
  const body: BodyInit = asset.body instanceof Uint8Array ? Buffer.from(asset.body) : asset.body;
  return new Response(body, { headers: baseHeaders });
});

learnStudioRoutes.get("/certificates/:code", async (c) => {
  const code = c.req.param("code").trim().toUpperCase();
  const row = await oneRow("SELECT * FROM learn_certificates WHERE verification_code = ? LIMIT 1", [code]);
  if (!row) {
    return c.json({ error: "certificate_not_found", message: "No certificate matches that verification code." }, 404);
  }
  return c.json({ certificate: mapCertificate(row) });
});

learnStudioRoutes.get("/certificates/:code/svg", async (c) => {
  const code = c.req.param("code").trim().toUpperCase();
  const row = await oneRow("SELECT * FROM learn_certificates WHERE verification_code = ? LIMIT 1", [code]);
  if (!row) {
    return c.json({ error: "certificate_not_found", message: "No certificate matches that verification code." }, 404);
  }
  const cert = mapCertificate(row);
  const svg = buildCertificateSvg({
    learnerName: cert.learnerName,
    courseTitle: cert.courseTitle,
    creatorName: cert.creatorName,
    scorePct: cert.scorePct,
    rating: cert.rating,
    issuedAt: cert.issuedAt,
    verificationCode: cert.verificationCode,
  });
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename="peebee-certificate-${cert.verificationCode}.svg"`,
    },
  });
});

learnStudioRoutes.get("/marketplace/courses", async (c) => {
  const cfg = await getLearnStudioOptions();
  if (!cfg.enabled || !cfg.marketplaceEnabled) {
    return c.json({ courses: [], categories: [] });
  }
  const q = (c.req.query("q") || "").trim().toLowerCase();
  const category = (c.req.query("category") || "").trim();
  const price = (c.req.query("price") || "").trim();
  const language = (c.req.query("language") || "").trim();

  const conditions = ["c.visibility = 'public'", "c.status = 'published'"];
  const args: InArgs = [];

  if (q) {
    const hasPeebeeCol = await hasColumn("learn_courses", "is_peebee_authored");
    conditions.push(
      hasPeebeeCol
        ? "(LOWER(CASE WHEN json_valid(c.live_snapshot_json) THEN COALESCE(json_extract(c.live_snapshot_json,'$.title'),c.title) ELSE c.title END) LIKE ? OR LOWER(CASE WHEN json_valid(c.live_snapshot_json) THEN COALESCE(json_extract(c.live_snapshot_json,'$.description'),c.description) ELSE c.description END) LIKE ? OR LOWER(c.category) LIKE ? OR (CASE WHEN COALESCE(c.is_peebee_authored, 0) = 1 OR c.slug LIKE 'seed-%' THEN 'course by peebee' WHEN COALESCE(c.origin_mode,'explorer')='explorer' THEN 'shared learning course' ELSE LOWER(u.name) END) LIKE ?)"
        : "(LOWER(CASE WHEN json_valid(c.live_snapshot_json) THEN COALESCE(json_extract(c.live_snapshot_json,'$.title'),c.title) ELSE c.title END) LIKE ? OR LOWER(CASE WHEN json_valid(c.live_snapshot_json) THEN COALESCE(json_extract(c.live_snapshot_json,'$.description'),c.description) ELSE c.description END) LIKE ? OR LOWER(c.category) LIKE ? OR (CASE WHEN c.slug LIKE 'seed-%' THEN 'course by peebee' WHEN COALESCE(c.origin_mode,'explorer')='explorer' THEN 'shared learning course' ELSE LOWER(u.name) END) LIKE ?)",
    );
    const pat = `%${q}%`;
    args.push(pat, pat, pat, pat);
  }
  if (category && category !== "All") {
    conditions.push("c.category = ?");
    args.push(category);
  }
  if (language && language !== "All") {
    conditions.push("c.language = ?");
    args.push(language);
  }
  if (price === "free") {
    conditions.push("c.monetization_type = 'free'");
  } else if (price === "paid") {
    conditions.push("c.monetization_type = 'paid'");
  } else if (price === "certificate_paid") {
    conditions.push("c.monetization_type = 'certificate_paid'");
  }

  const res = await db.execute({
    sql: `SELECT c.*, u.name AS creator_name, u.voice_sample_url AS creator_voice_sample_url,
            (SELECT COUNT(*) FROM learn_modules m WHERE m.course_id = c.id) AS module_count,
            (SELECT COUNT(*) FROM learn_lessons l WHERE l.course_id = c.id) AS lesson_count
          FROM learn_courses c
          JOIN learn_users u ON u.id = c.creator_id
          WHERE ${conditions.join(" AND ")}
          ORDER BY c.enroll_count DESC, c.rating_avg DESC, c.created_at DESC
          LIMIT 60`,
    args,
  });

  const catRes = await db.execute({
    sql: "SELECT DISTINCT category FROM learn_courses WHERE visibility = 'public' AND status = 'published' ORDER BY category",
    args: [],
  });

  return c.json({
    courses: (res.rows as Row[]).map(mapPublicLearnCourseRow),
    categories: (catRes.rows as Row[]).map((r) => String(r.category)).filter(Boolean),
  });
});

learnStudioRoutes.get("/courses/by-slug/:slug", async (c) => {
  const user = await resolveOptionalAuth(c);
  const course = await getCourseDetail(c.req.param("slug"), user?.sub ?? null, true, user?.role ?? null);
  return c.json({ course });
});

learnStudioRoutes.get("/schools", async (c) => {
  const hasFlag = await hasColumn("edu_schools", "is_peebee_school");
  if (!hasFlag) return c.json({ schools: [] });

  const schoolsRes = await db.execute({
    sql: `SELECT s.id, s.name, s.slug, s.tagline, s.bio, s.motto, s.badge, s.location,
            (SELECT COUNT(*) FROM learn_courses c WHERE c.school_id = s.id AND c.status = 'published' AND c.visibility = 'public') AS published_course_count
          FROM edu_schools s
          WHERE COALESCE(s.is_peebee_school, 0) = 1 AND s.status = 'active'
          ORDER BY s.created_at DESC
          LIMIT 60`,
    args: [],
  });

  const schools = await Promise.all(
    (schoolsRes.rows as Row[]).map(async (s) => {
      const plansRes = await db
        .execute({
          sql: `SELECT id, title, summary, price_ugx, days
                FROM edu_plans
                WHERE school_id = ? AND status = 'published'
                ORDER BY price_ugx ASC
                LIMIT 10`,
          args: [String(s.id)],
        })
        .catch(() => ({ rows: [] as Row[] }));
      return {
        id: String(s.id),
        name: String(s.name),
        slug: String(s.slug),
        tagline: String(s.tagline || ""),
        bio: String(s.bio || ""),
        motto: String(s.motto || ""),
        badge: String(s.badge || ""),
        location: String(s.location || ""),
        publishedCourseCount: Number(s.published_course_count ?? 0),
        plans: (plansRes.rows as Row[]).map((p) => ({
          id: String(p.id),
          title: String(p.title),
          summary: String(p.summary || ""),
          priceUgx: Number(p.price_ugx ?? 0),
          days: Number(p.days ?? 30),
          autoRenew: false,
        })),
      };
    }),
  );

  return c.json({ schools });
});

learnStudioRoutes.get("/schools/:slug", async (c) => {
  const hasFlag = await hasColumn("edu_schools", "is_peebee_school");
  if (!hasFlag) {
    return c.json({ error: "not_found", message: "Peebee school not found." }, 404);
  }
  const slug = c.req.param("slug").trim();
  const school = await oneRow(
    `SELECT id, name, slug, tagline, bio, motto, badge, location, contact_email, contact_phone, status
     FROM edu_schools
     WHERE slug = ? AND COALESCE(is_peebee_school, 0) = 1 AND status = 'active'
     LIMIT 1`,
    [slug],
  );
  if (!school) {
    return c.json({ error: "not_found", message: "Peebee school not found." }, 404);
  }

  const schoolId = String(school.id);
  const viewer = await resolveOptionalAuth(c);

  const [coursesRes, plansRes, activePass] = await Promise.all([
    db.execute({
      sql: `SELECT c.*, u.name AS creator_name, u.voice_sample_url AS creator_voice_sample_url,
              ? AS school_name, ? AS school_slug,
              (SELECT COUNT(*) FROM learn_modules m WHERE m.course_id = c.id) AS module_count,
              (SELECT COUNT(*) FROM learn_lessons l WHERE l.course_id = c.id) AS lesson_count
            FROM learn_courses c
            JOIN learn_users u ON u.id = c.creator_id
            WHERE c.school_id = ? AND c.status = 'published' AND c.visibility = 'public'
            ORDER BY c.published_at DESC, c.updated_at DESC
            LIMIT 100`,
      args: [String(school.name), String(school.slug), schoolId],
    }),
    db
      .execute({
        sql: `SELECT id, title, summary, price_ugx, days
              FROM edu_plans
              WHERE school_id = ? AND status = 'published'
              ORDER BY price_ugx ASC
              LIMIT 10`,
        args: [schoolId],
      })
      .catch(() => ({ rows: [] as Row[] })),
    viewer ? getActiveSchoolPassForCourse(viewer.sub, schoolId) : Promise.resolve(null),
  ]);

  return c.json({
    school: {
      id: schoolId,
      name: String(school.name),
      slug: String(school.slug),
      tagline: String(school.tagline || ""),
      bio: String(school.bio || ""),
      motto: String(school.motto || ""),
      badge: String(school.badge || ""),
      location: String(school.location || ""),
      contactEmail: String(school.contact_email || ""),
      contactPhone: String(school.contact_phone || ""),
      publishedCourseCount: coursesRes.rows.length,
    },
    plans: (plansRes.rows as Row[]).map((p) => ({
      id: String(p.id),
      title: String(p.title),
      summary: String(p.summary || ""),
      priceUgx: Number(p.price_ugx ?? 0),
      days: Number(p.days ?? 30),
      autoRenew: false,
    })),
    activeSubscription: activePass
      ? { id: activePass.id, startedAt: activePass.startedAt, expiresAt: activePass.expiresAt, autoRenew: false }
      : null,
    courses: (coursesRes.rows as Row[]).map(mapPublicLearnCourseRow),
  });
});

/**
 * "Go deeper" discovery: returns genuinely relevant published, approved, active paid courses
 * from Learn Providers (or Peebee) matching the free exploration's topic/category/outcome.
 * Never returns private drafts, unpublished courses, or unrelated filler.
 */
learnStudioRoutes.get("/courses/:id/related-paid", async (c) => {
  const courseId = c.req.param("id");
  const viewer=await resolveOptionalAuth(c);
  const source = await oneRow(
    "SELECT id, title, prompt_topic, category, language, creator_id, visibility, status,live_snapshot_json FROM learn_courses WHERE id = ? LIMIT 1",
    [courseId],
  );
  if (!source || (String(source.creator_id)!==viewer?.sub && viewer?.role!=="admin" &&
      (source.visibility==="private" || source.status!=="published"))) {
    return c.json({ recommendations: [] });
  }

  const stopWords = new Set([
    "the", "and", "for", "with", "from", "that", "this", "into", "about", "your", "how",
    "what", "when", "where", "why", "guide", "intro", "introduction", "basics", "course", "learn",
  ]);
  const ownsSource=String(source.creator_id)===viewer?.sub;
  let approvedSourceTitle=String(source.title||"");
  if(!ownsSource&&typeof source.live_snapshot_json==="string")try{approvedSourceTitle=String(JSON.parse(source.live_snapshot_json).title||approvedSourceTitle);}catch{}
  const rawTokens = `${approvedSourceTitle} ${ownsSource?source.prompt_topic||"":""} ${String(source.category || "")}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stopWords.has(t));
  const keywords = [...new Set(rawTokens)].slice(0, 8);
  const sourceCategory = String(source.category || "").trim().toLowerCase();

  const res = await db.execute({
    sql: `SELECT c.*, u.name AS creator_name,
            (SELECT COUNT(*) FROM learn_lessons l WHERE l.course_id = c.id AND l.is_free_preview = 1) AS free_preview_count
          FROM learn_courses c
          JOIN learn_users u ON u.id = c.creator_id
          WHERE c.id != ?
            AND c.origin_mode IN ('provider', 'admin')
            AND c.status = 'published'
            AND c.visibility = 'public'
            AND (c.review_status = 'approved' OR (c.published_revision>0 AND c.live_snapshot_json IS NOT NULL))
            AND c.withdrawal_state = 'active'
            AND c.monetization_type = 'paid'
            AND c.price_amount > 0
          ORDER BY c.rating_avg DESC, c.enroll_count DESC, c.created_at DESC
          LIMIT 40`,
    args: [courseId],
  });

  const scored = (res.rows as Row[])
    .map((row) => {
      const published=mapPublicLearnCourseRow(row);
      let snapshot:Record<string,any>|null=null;
      try {snapshot=typeof row.live_snapshot_json==="string"?JSON.parse(row.live_snapshot_json):null;}catch{}
      const publishedAbout=snapshot?JSON.stringify(snapshot.about??{}):String(row.about_json||"");
      const haystack=`${published.title} ${published.description} ${published.category} ${publishedAbout}`.toLowerCase();
      let score = 0;
      for (const kw of keywords) {
        if (haystack.includes(kw)) score += 3;
      }
      if (sourceCategory && sourceCategory !== "general" && String(row.category || "").toLowerCase() === sourceCategory) {
        score += 2;
      }
      let intendedOutcome = published.description.slice(0, 220);
      if (publishedAbout.trim()) {
        try {
          const about = JSON.parse(publishedAbout) as { intendedOutcome?: string };
          if (about.intendedOutcome) intendedOutcome = about.intendedOutcome;
        } catch {
          // ignore
        }
      }
      return {
        score,
        item: {
          id: String(row.id),
          slug: String(row.slug),
          title: published.title,
          creatorName:
            String(row.origin_mode) === "admin"
              ? "Course by Peebee"
              : String(row.author_byline || row.creator_name || "Learn Provider"),
          intendedOutcome,
          priceAmount: Number(row.price_amount ?? 0),
          currency: String(row.currency || "UGX"),
          hasFreePreview: snapshot&&Array.isArray(snapshot.modules)?snapshot.modules.some((m:any)=>Array.isArray(m?.lessons)&&m.lessons.some((l:any)=>l?.isFreePreview)):Number(row.free_preview_count??0)>0,
          coverImageUrl: published.coverImageUrl,
          ratingAvg: Number(row.rating_avg ?? 0),
          ratingCount: Number(row.rating_count ?? 0),
          category: String(row.category || "General"),
        },
      };
    })
    .filter((entry) => entry.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((entry) => entry.item);

  return c.json({ recommendations: scored });
});

// ---------------------------------------------------------------------------
// Authenticated Endpoints
// ---------------------------------------------------------------------------
const authed = new Hono();
authed.use("*", requireAuth);



function inferPromptLanguage(
  topic: string,
  requested: string | undefined,
  activeLanguages: string[],
  isAdmin = false,
): string {
  return resolveAllowedCourseLanguage(topic, requested, activeLanguages, isAdmin);
}

async function generationSummaryRow(courseId:string,userId:string){
  return oneRow(`SELECT c.*,u.name AS creator_name,u.voice_sample_url AS creator_voice_sample_url,
    (SELECT COUNT(*) FROM learn_modules m WHERE m.course_id=c.id) AS module_count,
    (SELECT COUNT(*) FROM learn_lessons l WHERE l.course_id=c.id) AS lesson_count
    FROM learn_courses c JOIN learn_users u ON u.id=c.creator_id WHERE c.id=? AND c.creator_id=?`,[courseId,userId]);
}
authed.get("/generation-requests/:requestKey",async c=>{
  const key=c.req.param("requestKey"),user=c.get("user");
  if(!/^[A-Za-z0-9_-]{16,100}$/.test(key))return c.json({error:"generation_request_not_found",message:"Request not found."},404);
  const hash=await sha256Hex(JSON.stringify([user.sub,key])),courseId=`lcrs_${hash.slice(0,24)}`,jobId=`ljob_${hash.slice(24,48)}`;
  const course=await generationSummaryRow(courseId,user.sub);
  const jobRow=await oneRow("SELECT id FROM learn_generation_jobs WHERE id=? AND course_id=? AND user_id=?",[jobId,courseId,user.sub]);
  if(!course||!jobRow)return c.json({error:"generation_request_not_found",message:"Request has not been accepted yet."},404);
  const job=await getGenerationJobStatus(courseId,user.sub);
  c.header("Cache-Control","private, no-store");
  return c.json({courseId,jobId,course:mapCourseSummary(course),job,narration:job.narration,replay:true});
});

authed.post("/courses/generate", async (c) => {
  const user = c.get("user");
  const cfg = await getLearnStudioOptions();
  if (!cfg.enabled) {
    throw new LearnStudioError(503, "learn_studio_disabled", "AI Course Studio is switched off by Admin.");
  }

  let parsedInput: z.infer<typeof generateSchema>;
  let audioBytes: Uint8Array | undefined;
  let audioMimeType: string | undefined;

  const contentType = c.req.header("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const form = await c.req.formData().catch(() => null);
    if (!form) {
      throw new LearnStudioError(400, "invalid_form", "Invalid multipart form upload.");
    }
    const audio = form.get("audio");
    if (audio instanceof File && audio.size > 0) {
      if (audio.size > MAX_STT_AUDIO_BYTES) {
        throw new LearnStudioError(400, "file_too_large", "Audio recording exceeds 10 MB.");
      }
      audioBytes = new Uint8Array(await audio.arrayBuffer());
      audioMimeType = audio.type || "audio/webm";
    }
    const rawTopic = String(form.get("topic") || (audioBytes ? "Voice Note Course" : "")).trim();
    parsedInput = generateSchema.parse({
      topic: rawTopic,
      requestKey:form.get("requestKey")?String(form.get("requestKey")):undefined,
      learnerMode: form.get("learnerMode") ? String(form.get("learnerMode")) : undefined,
      priorKnowledge: form.get("priorKnowledge") ? String(form.get("priorKnowledge")) : undefined,
      curriculum: form.get("curriculum") ? String(form.get("curriculum")) : undefined,
      studyTime: form.get("studyTime") ? String(form.get("studyTime")) : undefined,
      audience: form.get("audience") ? String(form.get("audience")) : undefined,
      learningGoal: form.get("learningGoal") ? String(form.get("learningGoal")) : undefined,
      misconceptions: form.get("misconceptions") ? String(form.get("misconceptions")) : undefined,
      language: form.get("language") ? String(form.get("language")) : undefined,
      voiceId: form.get("voiceId") ? String(form.get("voiceId")) : undefined,
      depth: form.get("depth") ? String(form.get("depth")) : undefined,
      category: form.get("category") ? String(form.get("category")) : undefined,
      difficulty: form.get("difficulty") ? String(form.get("difficulty")) : undefined,
      includeImages: form.get("includeImages") !== "false",
      imageMode: form.get("imageMode") ? (String(form.get("imageMode")) as "stock" | "archival" | "ai") : undefined,
      imageProvider: form.get("imageProvider") ? String(form.get("imageProvider")) : undefined,
      imageModel: form.get("imageModel") ? String(form.get("imageModel")) : undefined,
      includeAudio: form.get("includeAudio") !== "false",
      includeVideo: form.get("includeVideo") === "true",
      useVoiceClone: form.get("useVoiceClone") === "true",
      wait: form.get("wait") === "true",
    });
  } else {
    const body = await readJson(c, generateSchema);
    if (!body.ok) return body.res;
    parsedInput = body.data;
  }

  const schema=await hasNarrationSchema();
  const requestKey=parsedInput.requestKey;
  const requestHash=requestKey?await sha256Hex(JSON.stringify([user.sub,requestKey])):null;
  const courseId=requestHash?`lcrs_${requestHash.slice(0,24)}`:newId("lcrs");
  const jobId=requestHash?`ljob_${requestHash.slice(24,48)}`:newId("ljob");
  const requestFingerprint=requestKey?await sha256Hex(JSON.stringify({
    ...parsedInput,wait:undefined,requestKey:undefined,
    audioDigest:audioBytes?Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",audioBytes.slice().buffer))):null,
    audioMimeType:audioMimeType??null,
  })):null;
  // New idempotent clients require the existing durable job payload column.
  // Older clients can still use the legacy path during schema rollout.
  if(requestKey&&!schema.jobCols)return c.json({error:"generation_schema_pending",message:"Reliable course request recovery is waiting for the existing Learn job migration."},503);
  const replay=async()=>{
    if(!requestKey)return null;
    const existing=await oneRow("SELECT * FROM learn_generation_jobs WHERE id=? AND course_id=? AND user_id=?",[jobId,courseId,user.sub]);
    if(!existing)return null;
    let stored:string|null=null;try{stored=JSON.parse(String(existing.job_payload_json??"{}")).requestFingerprint??null;}catch{}
    if(stored!==requestFingerprint)return c.json({error:"generation_key_conflict",message:"This request key belongs to a different course request. Start a new request."},409);
    const row=await generationSummaryRow(courseId,user.sub);
    const job=await getGenerationJobStatus(courseId,user.sub);
    return c.json({courseId,jobId,course:row?mapCourseSummary(row):null,job,narration:job.narration,replay:true},job.status==="completed"?200:202);
  };
  const already=await replay();if(already)return already;
  if(requestHash){
    // Bound admission for concurrent retries before consuming the actual
    // per-user/model allowance. The course/job PKs are the durable fallback.
    const slot=await db.execute({sql:`INSERT INTO rate_limits(key,count,window_start) VALUES(?,1,datetime('now'))
      ON CONFLICT(key) DO UPDATE SET count=1,window_start=datetime('now')
      WHERE rate_limits.window_start<=datetime('now','-30 seconds')`,args:[`learn-generation-start:${requestHash}`]});
    if((slot.rowsAffected??0)!==1){
      const admitted=await replay();if(admitted)return admitted;
      c.header("Retry-After","2");return c.json({error:"generation_request_pending",message:"This request is already being accepted. Reconnect using the same request key."},409);
    }
  }
  const quota = await consume(`learn-studio-gen:${user.sub}`, cfg.generationsPerDay, 86_400);
  if (!quota.allowed) {
    return tooManyRequests(c, quota, "Daily AI course generation limit reached. Try again later.");
  }

  // Older clients without an explicit tier cannot bypass the preview budget.
  parsedInput.learnerMode = parsedInput.learnerMode ?? "quick";
  if (parsedInput.learnerMode === "deep_paid") {
    const paid = await getDeepPassSettings();
    if (user.practice || !paid.enabled || !(await activeDeepPass(user.sub)))
      throw new LearnStudioError(403,"deep_pass_required","A verified active Deep Learn pass is required. Quick Learn and the available free preview remain separate.");
    if(paid.dailyLimit <= 0 || paid.globalLimit <= 0) throw new LearnStudioError(503,"deep_capacity_unavailable","Paid Deep Learn generation is temporarily unavailable.");
    const userQuota=await consume(`learn-deep-paid:${user.sub}`,paid.dailyLimit,86400);
    if(!userQuota.allowed) return tooManyRequests(c,userQuota,"Your paid daily generation allowance is used. Existing courses remain available.");
    const globalQuota=await consume("learn-deep-paid:global",paid.globalLimit,86400);
    if(!globalQuota.allowed) return tooManyRequests(c,globalQuota,"Deep Learn is at capacity. Please retry later; no additional fee was taken.");
    parsedInput.depth="deep";
  } else if (parsedInput.learnerMode === "deep_trial") {
    if (cfg.deepTrialPerDay <= 0) throw new LearnStudioError(403, "deep_trial_unavailable", "Deep Learn previews are not currently available.");
    const trial = await consume(`learn-deep-preview:${user.sub}`, cfg.deepTrialPerDay, 86_400);
    if (!trial.allowed) return tooManyRequests(c, trial, "Your free Deep Learn preview allowance is used for today. Quick Learn is still available.");
    parsedInput.depth = "deep";
    // Personalized preview is free and bounded; never grant a premium entitlement or charge money.
  } else if (parsedInput.learnerMode === "quick") {
    parsedInput.depth = "short";
    parsedInput.audience = "Everyday self-learner";
    parsedInput.learningGoal = undefined;
    parsedInput.misconceptions = undefined;
  }
  const [creator,learnSettings]=await Promise.all([ensureLearnUser(user.sub),getLearnSettings()]);
  const requireCompleteNarration = learnSettings.requireCompleteNarration;
  // An enabled Admin readiness gate always requires voice generation for new Explorer courses.
  const includeAudio = requireCompleteNarration || parsedInput.includeAudio;
  const resolvedLanguage = inferPromptLanguage(
    parsedInput.topic,
    parsedInput.language,
    cfg.activeLanguages,
    user.role === "admin",
  );
  const slug = slugifyCourseTopic(parsedInput.topic);
  const creationStatements:DbStatement[]=[];

  if (schema.courseCols) {
    creationStatements.push({
      sql: `INSERT INTO learn_courses
            (id, creator_id, title, slug, prompt_topic, description, category, difficulty, language, audience, module_length, status, visibility, monetization_type, price_amount, certificate_price_amount, platform_fee_pct, llm_provider_used, origin_mode, generation_profile, review_status, require_complete_narration, narration_revision, narration_status)
            VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 'generating', 'private', 'free', 0, 0, ?, ?, 'explorer', 'explorer', 'not_required', ?, 1, ?)`,
      args: [
        courseId,
        creator.id,
        parsedInput.topic.slice(0, 120),
        slug,
        parsedInput.topic,
        parsedInput.category || "General",
        parsedInput.difficulty || "Beginner",
        resolvedLanguage,
        parsedInput.audience,
        parsedInput.depth as CourseDepth,
        cfg.platformFeePct,
        cfg.textProvider,
        requireCompleteNarration ? 1 : 0,
        parsedInput.includeAudio ? "pending" : "not_required",
      ],
    });
  } else {
    creationStatements.push({
      sql: `INSERT INTO learn_courses
            (id, creator_id, title, slug, prompt_topic, description, category, difficulty, language, audience, module_length, status, visibility, monetization_type, price_amount, certificate_price_amount, platform_fee_pct, llm_provider_used, origin_mode, generation_profile, review_status)
            VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 'generating', 'private', 'free', 0, 0, ?, ?, 'explorer', 'explorer', 'not_required')`,
      args: [
        courseId,
        creator.id,
        parsedInput.topic.slice(0, 120),
        slug,
        parsedInput.topic,
        parsedInput.category || "General",
        parsedInput.difficulty || "Beginner",
        resolvedLanguage,
        parsedInput.audience,
        parsedInput.depth as CourseDepth,
        cfg.platformFeePct,
        cfg.textProvider,
      ],
    });
  }

  const shouldWait = parsedInput.wait !== false && c.req.query("async") !== "1";
  const defer = !shouldWait && !audioBytes && schema.jobCols && canDeferGeneration(c);
  const runNonce=schema.jobCols?crypto.randomUUID():undefined;
  const durableJobPayload = JSON.stringify({
    runNonce,retryCount:0,requestFingerprint,durableQueued:defer, typedInput:!audioBytes?{...parsedInput,requestKey:undefined,wait:undefined,language:resolvedLanguage,includeAudio,requireCompleteNarration}:null,
    includeAudio,
    learnerMode: parsedInput.learnerMode,
    paidViaDeepPass: parsedInput.learnerMode === "deep_paid",
    awardCertificate: parsedInput.learnerMode === "deep_paid",
    priorKnowledge: parsedInput.priorKnowledge,
    curriculum: parsedInput.curriculum,
    studyTime: parsedInput.studyTime,
    useVoiceClone: parsedInput.useVoiceClone,
    language: resolvedLanguage,
    requireCompleteNarration,
  });

  if (schema.jobCols) {
    creationStatements.push({
      sql: `INSERT INTO learn_generation_jobs
            (id, course_id, user_id, stage, progress_pct, status, stage_log_json, providers_json, require_complete_narration, narration_revision, job_payload_json)
            VALUES (?, ?, ?, 'research', 5, 'queued', ?, ?, ?, 1, ?)`,
      args: [
        jobId,
        courseId,
        user.sub,
        JSON.stringify([{ stage: "queued", label: "Queued for AI generation", at: new Date().toISOString() }]),
        JSON.stringify({ text: cfg.textProvider, image: cfg.imageProvider, tts: cfg.ttsPrimary, stt: cfg.sttProvider }),
        requireCompleteNarration ? 1 : 0,
        durableJobPayload,
      ],
    });
  } else {
    creationStatements.push({
      sql: `INSERT INTO learn_generation_jobs
            (id, course_id, user_id, stage, progress_pct, status, stage_log_json, providers_json)
            VALUES (?, ?, ?, 'research', 5, 'queued', ?, ?)`,
      args: [
        jobId,
        courseId,
        user.sub,
        JSON.stringify([{ stage: "queued", label: "Queued for AI generation", at: new Date().toISOString() }]),
        JSON.stringify({ text: cfg.textProvider, image: cfg.imageProvider, tts: cfg.ttsPrimary, stt: cfg.sttProvider }),
      ],
    });
  }

  try{
    await executeBatch(creationStatements);
  }catch(err){
    const duplicate=await replay();if(duplicate)return duplicate;
    throw err;
  }

  const [isPaidUser, hasJobImageCols] = await Promise.all([
    isPaidImageTierUser(user),
    hasColumns("learn_generation_jobs", ["image_mode", "image_provider", "image_model"]),
  ]);
  if (hasJobImageCols) {
    await db
      .execute({
        sql: "UPDATE learn_generation_jobs SET image_mode = ?, image_provider = ?, image_model = ? WHERE id = ?",
        args: [
          parsedInput.imageMode ?? null,
          parsedInput.imageProvider ?? null,
          parsedInput.imageModel ?? null,
          jobId,
        ],
      })
      .catch(() => undefined);
  }

  if (!defer) {
  const runPromise = runCourseGenerationJob({
    jobId,runNonce,
    courseId,
    userId: user.sub,
    generationProfile: "explorer",
    learnerMode: parsedInput.learnerMode,
    priorKnowledge: parsedInput.priorKnowledge,
    curriculum: parsedInput.curriculum,
    studyTime: parsedInput.studyTime,
    requireCompleteNarration,
    topic: parsedInput.topic,
    audience: parsedInput.audience,
    learningGoal: parsedInput.learningGoal,
    misconceptions: parsedInput.misconceptions,
    language: resolvedLanguage,
    voiceId: parsedInput.voiceId,
    depth: parsedInput.depth,
    preset: parsedInput.preset,
    category: parsedInput.category,
    difficulty: parsedInput.difficulty,
    includeImages: parsedInput.includeImages,
    imageMode: parsedInput.imageMode,
    imageProvider: parsedInput.imageProvider,
    imageModel: parsedInput.imageModel,
    isPaidUser,
    includeAudio,
    includeVideo: parsedInput.includeVideo,
    useVoiceClone: parsedInput.useVoiceClone,
    audioBytes,
    audioMimeType,
  });

  if (shouldWait) {
    await runPromise;
  } else {
    try {
      c.executionCtx.waitUntil(runPromise);
    } catch {
      void runPromise;
    }
  }

  }
  const [courseRow,job]=await Promise.all([
    generationSummaryRow(courseId,user.sub),
    getGenerationJobStatus(courseId, user.sub),
  ]);

  return c.json(
    {
      courseId,
      jobId,
      course: courseRow ? mapCourseSummary(courseRow) : null,
      job,
      narration: job.narration,
    },
    shouldWait ? 201 : 202,
  );
});

authed.get("/generation-notifications", async c=>{
  const user=c.get("user"),schema=await hasNarrationSchema();
  if(!schema.jobCols)return c.json({notifications:[]});
  const {rows}=await db.execute({sql:`SELECT c.id AS courseId,c.title,json_extract(j.job_payload_json,'$.readyNoticeAt') AS readyAt
    FROM learn_generation_jobs j JOIN learn_courses c ON c.id=j.course_id
    WHERE j.user_id=? AND c.creator_id=? AND j.status='completed' AND c.status IN ('ready','published')
      AND json_valid(j.job_payload_json) AND json_extract(j.job_payload_json,'$.readyNoticeAt') IS NOT NULL
    ORDER BY readyAt DESC LIMIT 20`,args:[user.sub,user.sub]});
  return c.json({notifications:rows});
});

authed.get("/courses/:id/status", async (c) => {
  const user = c.get("user");
  const job = await getGenerationJobStatus(c.req.param("id"), user.sub);
  return c.json({ job, narration: job.narration });
});

async function ownedGenerationControl(courseId:string,userId:string){
  const course=await oneRow("SELECT * FROM learn_courses WHERE id=? AND creator_id=?",[courseId,userId]);
  if(!course||String(course.origin_mode??"explorer")!=="explorer")throw new LearnStudioError(404,"course_not_found","Choose your own learner course.");
  const schema=await hasNarrationSchema();
  if(!schema.jobCols)throw new LearnStudioError(503,"generation_schema_pending","Course recovery is not ready.");
  const job=await oneRow("SELECT * FROM learn_generation_jobs WHERE course_id=? AND user_id=? ORDER BY created_at DESC LIMIT 1",[courseId,userId]);
  if(!job)throw new LearnStudioError(404,"job_not_found","No generation request found.");
  const lessons=await oneRow("SELECT COUNT(*) AS n FROM learn_lessons WHERE course_id=?",[courseId]);
  const state=preContentLifecycle(job,Number(lessons?.n??0));
  return {course,job,state,payload:generationPayload(job)};
}
authed.post("/courses/:id/generation/cancel",async c=>{
  const user=c.get("user"),courseId=c.req.param("id");
  const {job,state,payload}=await ownedGenerationControl(courseId,user.sub);
  if(state.cancelled)return c.json({ok:true,job:await getGenerationJobStatus(courseId,user.sub)});
  if(!state.cancelEligible)return c.json({error:"generation_cannot_cancel",message:"This request has already completed or saved lessons. You can still study the available material."},409);
  const nextPayload=JSON.stringify({...payload,cancelledAt:new Date().toISOString()});
  try{
    await executeBatch([
      {sql:`UPDATE learn_generation_jobs SET stage='failed',status='failed',error_message=?,job_payload_json=?,updated_at=datetime('now')
        WHERE id=? AND job_payload_json=? AND status IN ('queued','running')
          AND NOT EXISTS(SELECT 1 FROM learn_lessons WHERE course_id=?)`,args:[GENERATION_CANCELLED,nextPayload,String(job.id),String(job.job_payload_json),courseId]},requireChangedRow,
      {sql:"UPDATE learn_courses SET status='failed',updated_at=datetime('now') WHERE id=? AND status='generating'",args:[courseId]},requireChangedRow,
    ]);
  }catch{return c.json({error:"generation_changed",message:"The request changed while stopping. Check its current status."},409);}
  return c.json({ok:true,job:await getGenerationJobStatus(courseId,user.sub)});
});
authed.post("/courses/:id/generation/retry",async c=>{
  const user=c.get("user"),courseId=c.req.param("id");
  const retry=await readJson(c,z.object({confirm:z.literal(true),wait:z.boolean().default(false)}));if(!retry.ok)return retry.res;
  if(user.practice)return c.json({error:"practice_only",message:"No real generation retry in Practice."},403);
  const {course,job,state,payload}=await ownedGenerationControl(courseId,user.sub);
  if(!state.retryEligible)return c.json({error:"generation_cannot_retry",message:"Only an interrupted or failed text course without saved lessons can be retried once. If lessons exist, use missing narration retry."},409);
  const input=generateSchema.safeParse(payload.typedInput);
  if(!input.success)return c.json({error:"saved_input_unavailable",message:"The original typed request cannot be recovered. Start a new course."},409);
  const data=input.data;
  const config=await getLearnStudioOptions();
  if(!config.enabled)return c.json({error:"learn_studio_disabled",message:"AI Learn is temporarily disabled."},503);
  if(data.learnerMode==="deep_paid"){
    const paid=await getDeepPassSettings();
    if(!paid.enabled||!await activeDeepPass(user.sub))return c.json({error:"deep_pass_required",message:"An active Deep Learn pass is required to retry this paid-tier request."},403);
  }
  const daily=Math.max(0,Math.min(10,Math.floor(await getNumSetting("learn_studio_generation_retries_per_day",2))));
  const global=Math.max(0,Math.min(500,Math.floor(await getNumSetting("learn_studio_generation_retries_global_per_day",30))));
  if(!daily||!global)return c.json({error:"retry_capacity_unavailable",message:"Course retries are temporarily disabled."},503);
  // Atomically admit one explicit retry per original attempt. Concurrent
  // clicks cannot consume the new retry allowance or issue duplicate calls.
  const admission=await db.execute({sql:`INSERT INTO rate_limits(key,count,window_start) VALUES(?,1,datetime('now'))
    ON CONFLICT(key) DO UPDATE SET count=1,window_start=datetime('now') WHERE rate_limits.window_start<=datetime('now','-30 seconds')`,args:[`learn-generation-retry:${job.id}:${Number(payload.retryCount??0)}`]});
  if(admission.rowsAffected!==1)return c.json({error:"generation_retry_pending",message:"A retry is being accepted. Check the same course status."},409);
  const quota=await consume(`learn-gen-retry:${user.sub}`,daily,86400);
  if(!quota.allowed)return tooManyRequests(c,quota,"Daily generation retry allowance used.");
  const all=await consume("learn-gen-retry:global",global,86400);
  if(!all.allowed)return tooManyRequests(c,all,"Generation retries are at capacity; try later.");
  const runNonce=crypto.randomUUID();
  const defer = !retry.data.wait && canDeferGeneration(c);
  const nextPayload=JSON.stringify({...payload,runNonce,retryCount:Number(payload.retryCount??0)+1,cancelledAt:undefined,durableQueued:defer,readyNoticeAt:undefined});
  try{
    await executeBatch([
      {sql:`UPDATE learn_generation_jobs SET stage='research',progress_pct=5,status='queued',error_message=NULL,running_lock_until=NULL,job_payload_json=?,
        stage_log_json=?,updated_at=datetime('now') WHERE id=? AND job_payload_json=?
          AND (running_lock_until IS NULL OR running_lock_until<=datetime('now'))
          AND (status='failed' OR (status IN ('queued','running') AND updated_at<=datetime('now','-15 minutes')))
          AND NOT EXISTS(SELECT 1 FROM learn_lessons WHERE course_id=?)`,args:[nextPayload,JSON.stringify([{stage:"queued",label:"Explicit retry of the same course",at:new Date().toISOString()}]),String(job.id),String(job.job_payload_json),courseId]},requireChangedRow,
      {sql:"UPDATE learn_courses SET status='generating',updated_at=datetime('now') WHERE id=? AND status IN ('failed','generating')",args:[courseId]},requireChangedRow,
    ]);
  }catch{return c.json({error:"generation_changed",message:"The original request changed. Check its status; no new generation was started."},409);}
  const requireCompleteNarration=Boolean(payload.requireCompleteNarration)||(await getLearnSettings()).requireCompleteNarration;
  if (!defer) {
  const run=runCourseGenerationJob({
    ...data,courseId,jobId:String(job.id),userId:user.sub,runNonce,generationProfile:"explorer",
    language:data.language||String(course.language||"English"),includeAudio:requireCompleteNarration||data.includeAudio,
    includeVideo:false,requireCompleteNarration,
  } satisfies GenerationJobInput);
  if(retry.data.wait)await run;else try{c.executionCtx.waitUntil(run);}catch{void run;}
  }
  return c.json({ok:true,courseId,job:await getGenerationJobStatus(courseId,user.sub)},retry.data.wait?200:202);
});

authed.post("/courses/:id/narration/retry", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (String(course.creator_id) !== user.sub && user.role !== "admin") {
    throw new LearnStudioError(403, "forbidden", "Only the course creator can retry narration.");
  }

  const body = await readJson(
    c,
    z
      .object({
        lessonId: z.string().trim().min(1).max(120).optional(),
        wait: z.boolean().optional(),
      })
      .default({}),
  );
  if (!body.ok) return body.res;

  // Narration recovery must never revive an interrupted pre-content job.
  if (!await oneRow("SELECT id FROM learn_lessons WHERE course_id = ? LIMIT 1", [courseId])) {
    throw new LearnStudioError(409, "no_saved_lessons", "There are no saved lessons to narrate. Check course generation status.");
  }

  if (body.data.lessonId) {
    const lesson = await oneRow("SELECT id FROM learn_lessons WHERE id = ? AND course_id = ? LIMIT 1", [
      body.data.lessonId,
      courseId,
    ]);
    if (!lesson) throw new LearnStudioError(404, "lesson_not_found", "Lesson not found.");
  }

  const schema = await hasNarrationSchema();
  const latestJob = await oneRow(
    schema.jobCols
      ? "SELECT id, job_payload_json FROM learn_generation_jobs WHERE course_id = ? ORDER BY created_at DESC LIMIT 1"
      : "SELECT id FROM learn_generation_jobs WHERE course_id = ? ORDER BY created_at DESC LIMIT 1",
    [courseId],
  );
  const jobId = latestJob ? String(latestJob.id) : undefined;
  let useVoiceClone = false;
  if (schema.jobCols && typeof latestJob?.job_payload_json === "string" && latestJob.job_payload_json) {
    try {
      const parsed = JSON.parse(latestJob.job_payload_json) as { useVoiceClone?: boolean };
      useVoiceClone = Boolean(parsed.useVoiceClone);
    } catch {
      /* ignore */
    }
  }

  const shouldWait = body.data.wait === true;
  const runPromise = renderCourseNarration({
    courseId,
    jobId,
    userId: user.sub,
    onlyLessonIds: body.data.lessonId ? [body.data.lessonId] : undefined,
    useVoiceClone,
  });

  if (shouldWait) {
    const result = await runPromise;
    const job = jobId ? await getGenerationJobStatus(courseId, user.sub).catch(() => undefined) : undefined;
    return c.json(
      {
        ok: true,
        alreadyRunning: result.alreadyRunning,
        ...(jobId ? { jobId } : {}),
        ...(job ? { job } : {}),
        narration: result.readiness,
      },
      result.alreadyRunning ? 202 : 200,
    );
  }

  try {
    c.executionCtx.waitUntil(runPromise);
  } catch {
    void runPromise;
  }

  const [job, readiness] = await Promise.all([
    jobId ? getGenerationJobStatus(courseId, user.sub).catch(() => undefined) : Promise.resolve(undefined),
    syncCourseNarrationSummary(courseId, { verifyAssets: true }),
  ]);
  return c.json(
    {
      ok: true,
      alreadyRunning: false,
      ...(jobId ? { jobId } : {}),
      ...(job ? { job } : {}),
      narration: readiness,
    },
    202,
  );
});

authed.get("/courses", async (c) => {
  const user = c.get("user");
  await ensureLearnUser(user.sub);

  const [createdRes, enrolledRes] = await Promise.all([
    db.execute({
      sql: `SELECT c.*,
              COALESCE(NULLIF(c.cover_image_url, ''), (SELECT l.media_url FROM learn_lessons l WHERE l.course_id = c.id AND l.media_url IS NOT NULL AND l.media_url != '' ORDER BY l.order_index ASC LIMIT 1)) AS cover_image_url,
              u.name AS creator_name, u.voice_sample_url AS creator_voice_sample_url,
              (SELECT COUNT(*) FROM learn_modules m WHERE m.course_id = c.id) AS module_count,
              (SELECT COUNT(*) FROM learn_lessons l WHERE l.course_id = c.id) AS lesson_count
            FROM learn_courses c
            JOIN learn_users u ON u.id = c.creator_id
            WHERE c.creator_id = ?
            ORDER BY c.updated_at DESC
            LIMIT 100`,
      args: [user.sub],
    }),
    db.execute({
      sql: `SELECT c.*,
              COALESCE(NULLIF(c.cover_image_url, ''), (SELECT l.media_url FROM learn_lessons l WHERE l.course_id = c.id AND l.media_url IS NOT NULL AND l.media_url != '' ORDER BY l.order_index ASC LIMIT 1)) AS cover_image_url,
              u.name AS creator_name, u.voice_sample_url AS creator_voice_sample_url,
              e.progress_pct, 1 AS enrolled, e.has_paid_course, e.has_paid_certificate,
              (SELECT cert.verification_code FROM learn_certificates cert WHERE cert.enrollment_id = e.id LIMIT 1) AS certificate_code,
              (SELECT COUNT(*) FROM learn_modules m WHERE m.course_id = c.id) AS module_count,
              (SELECT COUNT(*) FROM learn_lessons l WHERE l.course_id = c.id) AS lesson_count
            FROM learn_enrollments e
            JOIN learn_courses c ON c.id = e.course_id
            JOIN learn_users u ON u.id = c.creator_id
            WHERE e.user_id = ?
            ORDER BY COALESCE(e.completed_at, e.enrolled_at) DESC
            LIMIT 100`,
      args: [user.sub],
    }),
  ]);

  return c.json({
    created: (createdRes.rows as Row[]).map(mapCourseSummary),
    enrolled: (enrolledRes.rows as Row[]).map(r=>String(r.creator_id)===user.sub?mapCourseSummary(r):mapPublicLearnCourseRow(r)),
  });
});

authed.get("/courses/:id", async (c) => {
  const user = c.get("user");
  const forEditor = c.req.query("forEditor") === "1";
  const course = await getCourseDetail(c.req.param("id"), user.sub, false, user.role, {
    allowIncompleteForEditor: forEditor,
  });
  return c.json({ course });
});

authed.get("/capabilities", async (c) => {
  const user = c.get("user");
  const caps = await getProviderCapabilities(user);
  return c.json(caps);
});

/**
 * Explicit free sharing for Customer Explorer courses (share with Peebee friends or free online).
 * Never requires payment or triggers checkout.
 */
authed.post("/courses/:id/share", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (String(course.creator_id) !== user.sub && user.role !== "admin") {
    throw new LearnStudioError(403, "forbidden", "Only the course creator can share this course.");
  }

  const body = await readJson(
    c,
    z.object({
      channel: z.enum(["peebee_friend", "public_link"]).default("peebee_friend"),
      visibility: z.enum(["unlisted", "public"]).optional(),
      recipientUserId: z.string().trim().min(1).max(120).optional(),
      note: z.string().trim().max(400).default(""),
    }),
  );
  if (!body.ok) return body.res;

  const targetVisibility = body.data.visibility ?? (body.data.channel === "public_link" ? "public" : "unlisted");
  const cfg = await getLearnStudioOptions();
  if (targetVisibility === "public" && !cfg.marketplaceEnabled) {
    throw new LearnStudioError(403, "marketplace_disabled", "Public publishing is currently turned off by Admin.");
  }

  if (String(course.origin_mode || "explorer") === "explorer") {
    if (!["ready", "published"].includes(String(course.status))
        || !await oneRow("SELECT id FROM learn_lessons WHERE course_id = ? LIMIT 1", [courseId])) {
      throw new LearnStudioError(409, "course_not_ready", "Finish generating the course before sharing.");
    }
    await db.execute({
      sql: `UPDATE learn_courses
            SET visibility = ?, status = 'published', monetization_type = 'free', price_amount = 0, certificate_price_amount = 0, updated_at = datetime('now')
            WHERE id = ?`,
      args: [targetVisibility, courseId],
    });
  }

  const shareId = newId("lshr");
  await db.execute({
    sql: `INSERT INTO learn_course_shares (id, course_id, shared_by, recipient_user_id, share_channel, note)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [shareId, courseId, user.sub, body.data.recipientUserId ?? null, body.data.channel, body.data.note],
  });

  const updated = await getCourseDetail(courseId, user.sub, false, user.role);
  return c.json({
    ok: true,
    shareId,
    shareUrl: `/c/${updated.slug}`,
    requiresPayment: false,
    course: updated,
  });
});

/**
 * Start a brand-new, separate Professional Provider draft from an existing Explorer topic.
 * Never alters or unlocks the original Explorer course for sale.
 */
authed.post("/courses/:id/start-professional-draft", async (c) => {
  const user = c.get("user");
  await requireProviderStudioAccess(user);
  const sourceId = c.req.param("id");
  const source = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [sourceId]);
  if (!source) throw new LearnStudioError(404, "course_not_found", "Source exploration not found.");
  if (String(source.creator_id) !== user.sub && user.role !== "admin") {
    throw new LearnStudioError(403, "forbidden", "You can only branch your own exploration into a professional draft.");
  }

  await ensureLearnUser(user.sub);
  const newCourseId = newId("lcrs");
  const slug = slugifyCourseTopic(String(source.title || source.prompt_topic));
  const originMode = user.role === "admin" ? "admin" : "provider";
  const byline = user.role === "admin" ? "Course by Peebee" : "";

  await db.execute({
    sql: `INSERT INTO learn_courses
          (id, creator_id, title, slug, prompt_topic, description, category, difficulty, language, audience, module_length, status, visibility, monetization_type, price_amount, certificate_price_amount, platform_fee_pct, llm_provider_used, origin_mode, generation_profile, source_exploration_id, author_byline, review_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 'private', 'free', 0, 0, ?, ?, ?, 'professional', ?, ?, 'draft')`,
    args: [
      newCourseId,
      user.sub,
      String(source.title),
      slug,
      String(source.prompt_topic),
      String(source.description || ""),
      String(source.category || "General"),
      String(source.difficulty || "Intermediate"),
      String(source.language || "English"),
      String(source.audience || "Learners aiming for a concrete practical result"),
      String(source.module_length || "standard"),
      Number(source.platform_fee_pct ?? 15),
      String(source.llm_provider_used || "cf-llama-3.3-70b"),
      originMode,
      sourceId,
      byline,
    ],
  });

  const draft = await getCourseDetail(newCourseId, user.sub, false, user.role);
  return c.json({ ok: true, course: draft, sourceExplorationId: sourceId }, 201);
});

const patchCourseSchema = z.object({
  expectedRevision: z.number().int().positive().optional(),
  title: z.string().trim().min(2).max(180).optional(),
  description: z.string().trim().max(3000).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  difficulty: z.string().trim().min(2).max(40).optional(),
  language: z.string().trim().min(1).max(60).optional(),
  audience: z.string().trim().max(200).optional(),
  status: z.enum(["draft", "ready", "published"]).optional(),
  visibility: z.enum(["private", "unlisted", "public"]).optional(),
  monetizationType: z.enum(["free", "paid", "certificate_paid"]).optional(),
  priceAmount: z.number().int().min(0).max(50_000_000).optional(),
  certificatePriceAmount: z.number().int().min(0).max(50_000_000).optional(),
  modules: z
    .array(
      z.object({
        id: z.string(),
        title: z.string().min(1).max(180),
        summary: z.string().max(1000).optional(),
        orderIndex: z.number().int().min(0),
        lessons: z.array(
          z.object({
            id: z.string(),
            title: z.string().min(1).max(180),
            orderIndex: z.number().int().min(0),
            estimatedMinutes: z.number().int().min(1).max(180).optional(),
            audioScript: z.string().max(8000).optional(),
            content: z
              .object({
                slides: z.array(
                  z
                    .object({
                      id: z.string(),
                      heading: z.string().min(1).max(200),
                      bullets: z.array(z.string().max(500)),
                      takeaway: z.string().max(500),
                      visualPrompt: z.string().max(500).optional(),
                    })
                    .passthrough(),
                ),
                studyNotes: z.string().max(10000),
                poll: z
                  .object({
                    question: z.string().max(400),
                    options: z.array(z.string().max(200)),
                    reflectionPrompt: z.string().max(300).optional(),
                  })
                  .nullable()
                  .optional(),
                keyTerms: z.array(z.string().max(100)).optional(),
                stageData: stageDraftSchema.optional(),
              })
              .passthrough()
              .optional(),
          }),
        ),
      }),
    )
    .optional(),
});

authed.patch("/courses/:id", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (String(course.creator_id) !== user.sub && user.role !== "admin") {
    throw new LearnStudioError(403, "forbidden", "Only the course creator can edit this course.");
  }

  const body = await readJson(c, patchCourseSchema);
  if (!body.ok) return body.res;
  const p = body.data;

  const cfg = await getLearnStudioOptions();
  if (p.visibility === "public" && !cfg.marketplaceEnabled) {
    throw new LearnStudioError(403, "marketplace_disabled", "Public marketplace publishing is currently turned off by Admin.");
  }

  const originMode = String(course.origin_mode || "explorer");
  if(p.modules){
    if(originMode==="explorer")throw new LearnStudioError(403,"provider_studio_only","Learner courses are for studying and sharing. Open an authorized Provider Studio draft to edit lesson blocks.");
    await requireProviderStudioAccess(user);
  }
  const wantsMonetization =
    (p.monetizationType !== undefined && p.monetizationType !== "free") ||
    (p.priceAmount !== undefined && p.priceAmount > 0) ||
    (p.certificatePriceAmount !== undefined && p.certificatePriceAmount > 0);

  // Server-side hard enforcement: Customer Explorer courses can NEVER be priced, sold, or moved into paid catalogues,
  // even if the creator later activates Learn Provider access on their account.
  if (originMode === "explorer" && wantsMonetization) {
    throw new LearnStudioError(
      403,
      "explorer_cannot_monetize",
      "Free Customer Explorer courses cannot be priced or sold. Start a separate Professional Provider draft from this topic instead.",
    );
  }

  if (originMode !== "explorer" && wantsMonetization) {
    await requireProviderSellAccess(user);
  }

  const nextVisibility = p.visibility ?? (String(course.visibility) as "private" | "unlisted" | "public");
  const nextMonetization = originMode === "explorer" ? "free" : (p.monetizationType ?? String(course.monetization_type || "free"));
  const nextPrice = originMode === "explorer" ? 0 : (p.priceAmount ?? Number(course.price_amount ?? 0));
  const nextCertPrice = originMode === "explorer" ? 0 : (p.certificatePriceAmount ?? Number(course.certificate_price_amount ?? 0));
  // Professional publication must use the exact reviewed immutable snapshot.
  // Generic edits may not publish or change the commercial terms of a live edition.
  if(originMode!=="explorer"&&(p.status==="published"||p.visibility==="public"||p.visibility==="unlisted"||
    (String(course.status)==="published"&&(p.status!==undefined||p.visibility!==undefined||p.monetizationType!==undefined||p.priceAmount!==undefined||p.certificatePriceAmount!==undefined)))){
    throw new LearnStudioError(403,"professional_review_publish_required","Publish a reviewed professional edition using Provider Studio's review and publication workflow.");
  }

  const hasContentMutation = [p.title,p.description,p.category,p.difficulty,p.language,p.audience,p.modules].some(v=>v!==undefined);
  const bumpPrivateRevision = originMode !== "explorer" && hasContentMutation;
  if(bumpPrivateRevision)await requireProviderStudioAccess(user);
  const revision=Number(course.current_revision??1);
  if(p.expectedRevision!==undefined&&p.expectedRevision!==revision)
    throw new LearnStudioError(409,"draft_changed","This draft changed on another device. Reload it before saving.");
  if(p.modules){
    const mods=new Set((await db.execute({sql:"SELECT id FROM learn_modules WHERE course_id=?",args:[courseId]})).rows.map(r=>String(r.id)));
    const lessons=new Set((await db.execute({sql:"SELECT id FROM learn_lessons WHERE course_id=?",args:[courseId]})).rows.map(r=>String(r.id)));
    const usedModules=new Set<string>(),usedLessons=new Set<string>();let stageSnapshots=0;
    for(const mod of p.modules){
      if(!mods.has(mod.id)||usedModules.has(mod.id))throw new LearnStudioError(400,"invalid_module","Use unique modules within this course.");
      usedModules.add(mod.id);
      for(const les of mod.lessons){
        if(!lessons.has(les.id)||usedLessons.has(les.id))throw new LearnStudioError(400,"invalid_lesson","Use unique lessons within this course.");
        usedLessons.add(les.id);
        if(les.content?.stageData){
          if(++stageSnapshots>1)throw new LearnStudioError(400,"duplicate_stage_draft","Only one visual draft may be saved per course.");
          for(const stage of les.content.stageData)for(const slide of stage.slides){
            if(slide.lessonId&&!lessons.has(slide.lessonId))throw new LearnStudioError(400,"invalid_lesson","A visual block must belong to this course.");
          }
        }
      }
    }
  }
  const nextStatus =
    p.status ??
    (originMode==="explorer"&&(nextVisibility === "public" || nextVisibility === "unlisted")
      ? "published"
      : (String(course.status) as "draft" | "ready" | "published"));

  const schema = await hasNarrationSchema();
  let nextLanguage = p.language ?? null;
  if (nextLanguage && user.role !== "admin") {
    const cfg = await getLearnStudioOptions();
    const matched = cfg.activeLanguages.find(
      (l) => l.trim().toLowerCase() === nextLanguage!.trim().toLowerCase(),
    );
    if (!matched) {
      throw new LearnStudioError(
        400,
        "language_not_enabled",
        "Non-English course languages are currently switched off by Admin.",
      );
    }
    nextLanguage = matched;
  }
  const languageChanged =
    Boolean(nextLanguage) &&
    nextLanguage!.trim().toLowerCase() !== String(course.language || "English").trim().toLowerCase();

  const writes:DbStatement[]=[];
  writes.push({
    sql: schema.courseCols
      ? `UPDATE learn_courses
            SET title = COALESCE(?, title),
                description = COALESCE(?, description),
                category = COALESCE(?, category),
                difficulty = COALESCE(?, difficulty),
                language = COALESCE(?, language),
                audience = COALESCE(?, audience),
                status = ?,
                visibility = ?,
                monetization_type = ?,
                price_amount = ?,
                certificate_price_amount = ?,
                current_revision = CASE WHEN ? = 1 THEN current_revision + 1 ELSE current_revision END,
                review_status = CASE WHEN ? = 1 THEN 'draft' ELSE review_status END,
                narration_revision = CASE WHEN ? = 1 THEN narration_revision + 1 ELSE narration_revision END,
                updated_at = datetime('now')
            WHERE id = ? AND current_revision = ?`
      : `UPDATE learn_courses
            SET title = COALESCE(?, title),
                description = COALESCE(?, description),
                category = COALESCE(?, category),
                difficulty = COALESCE(?, difficulty),
                language = COALESCE(?, language),
                audience = COALESCE(?, audience),
                status = ?,
                visibility = ?,
                monetization_type = ?,
                price_amount = ?,
                certificate_price_amount = ?,
                current_revision = CASE WHEN ? = 1 THEN current_revision + 1 ELSE current_revision END,
                review_status = CASE WHEN ? = 1 THEN 'draft' ELSE review_status END,
                updated_at = datetime('now')
            WHERE id = ? AND current_revision = ?`,
    args: schema.courseCols
      ? [
          p.title ?? null,
          p.description ?? null,
          p.category ?? null,
          p.difficulty ?? null,
          nextLanguage,
          p.audience ?? null,
          nextStatus,
          nextVisibility,
          nextMonetization,
          nextPrice,
          nextCertPrice,
          bumpPrivateRevision ? 1 : 0,
          bumpPrivateRevision ? 1 : 0,
          languageChanged ? 1 : 0,
          courseId,revision,
        ]
      : [
          p.title ?? null,
          p.description ?? null,
          p.category ?? null,
          p.difficulty ?? null,
          nextLanguage,
          p.audience ?? null,
          nextStatus,
          nextVisibility,
          nextMonetization,
          nextPrice,
          nextCertPrice,
          bumpPrivateRevision ? 1 : 0,
          bumpPrivateRevision ? 1 : 0,
          courseId,revision,
        ],
  },requireChangedRow);

  if (languageChanged && schema.lessonCols) {
    writes.push({
      sql: `UPDATE learn_lessons
            SET audio_url = NULL,
                audio_provider = NULL,
                narration_asset_id = NULL,
                narration_status = CASE WHEN narration_required = 1 THEN 'pending' ELSE narration_status END,
                narration_error = NULL,
                narration_updated_at = datetime('now')
            WHERE course_id = ?`,
      args: [courseId],
    });
  }

  if (p.modules) {
    for (const mod of p.modules) {
      writes.push({
        sql: "UPDATE learn_modules SET title = ?, summary = COALESCE(?, summary), order_index = ? WHERE id = ? AND course_id = ?",
        args: [mod.title, mod.summary ?? null, mod.orderIndex, mod.id, courseId],
      },requireChangedRow);
      for (const les of mod.lessons) {
        let scriptChanged = false;
        if (les.audioScript !== undefined && schema.lessonCols) {
          const prevLes = await oneRow("SELECT audio_script FROM learn_lessons WHERE id = ? AND course_id = ?", [
            les.id,
            courseId,
          ]);
          scriptChanged = Boolean(prevLes && String(prevLes.audio_script || "") !== les.audioScript);
        }
        writes.push({
          sql:
            scriptChanged && schema.lessonCols
              ? `UPDATE learn_lessons
                    SET module_id = ?,
                        title = ?,
                        order_index = ?,
                        estimated_minutes = COALESCE(?, estimated_minutes),
                        audio_script = COALESCE(?, audio_script),
                        content_json = COALESCE(?, content_json),
                        audio_url = NULL,
                        audio_provider = NULL,
                        narration_asset_id = NULL,
                        narration_status = CASE WHEN narration_required = 1 THEN 'pending' ELSE narration_status END,
                        narration_error = NULL,
                        narration_updated_at = datetime('now')
                    WHERE id = ? AND course_id = ?`
              : `UPDATE learn_lessons
                    SET module_id = ?,
                        title = ?,
                        order_index = ?,
                        estimated_minutes = COALESCE(?, estimated_minutes),
                        audio_script = COALESCE(?, audio_script),
                        content_json = COALESCE(?, content_json)
                    WHERE id = ? AND course_id = ?`,
          args: [
            mod.id,
            les.title,
            les.orderIndex,
            les.estimatedMinutes ?? null,
            les.audioScript ?? null,
            les.content ? JSON.stringify(les.content) : null,
            les.id,
            courseId,
          ],
        },requireChangedRow);
      }
    }
  }

  try{await executeBatch(writes);}catch(err){
    const now=await oneRow("SELECT current_revision FROM learn_courses WHERE id=?",[courseId]);
    if(Number(now?.current_revision??0)!==revision)throw new LearnStudioError(409,"draft_changed","This draft changed on another device. Reload it before saving.");
    throw err;
  }

  if (languageChanged || p.modules) {
    await syncCourseNarrationSummary(courseId, { verifyAssets: false });
  }

  const updated = await getCourseDetail(courseId, user.sub, false, user.role, {
    allowIncompleteForEditor: true,
  });
  return c.json({ course: updated });
});

authed.post("/courses/:id/archive", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (String(course.creator_id) !== user.sub && user.role !== "admin") {
    throw new LearnStudioError(403, "forbidden", "Only the course creator can archive this course.");
  }

  await db.execute({
    sql: "UPDATE learn_courses SET status = 'draft', visibility = 'private', updated_at = datetime('now') WHERE id = ?",
    args: [courseId],
  });

  const updated = await getCourseDetail(courseId, user.sub, false);
  return c.json({ ok: true, archived: true, course: updated });
});

authed.post("/courses/:id/restore", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (String(course.creator_id) !== user.sub && user.role !== "admin") {
    throw new LearnStudioError(403, "forbidden", "Only the course creator can restore this course.");
  }

  await db.execute({
    sql: "UPDATE learn_courses SET status = 'ready', updated_at = datetime('now') WHERE id = ?",
    args: [courseId],
  });

  const updated = await getCourseDetail(courseId, user.sub, false);
  return c.json({ ok: true, archived: false, course: updated });
});

authed.delete("/courses/:id", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (String(course.creator_id) !== user.sub && user.role !== "admin") {
    throw new LearnStudioError(403, "forbidden", "Only the course creator can delete this course.");
  }

  await db.execute({ sql: "DELETE FROM learn_courses WHERE id = ?", args: [courseId] });
  return c.json({ ok: true, deletedId: courseId });
});

authed.post("/courses/:id/lessons/:lessonId/regenerate-media", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const lessonId = c.req.param("lessonId");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ?", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (String(course.creator_id) !== user.sub) {
    throw new LearnStudioError(403, "forbidden", "Only the course creator can regenerate lesson media.");
  }
  const lesson = await oneRow("SELECT * FROM learn_lessons WHERE id = ? AND course_id = ?", [lessonId, courseId]);
  if (!lesson) throw new LearnStudioError(404, "lesson_not_found", "Lesson not found.");

  const body = await readJson(c, z.object({ kind: z.enum(["image", "audio", "video"]) }));
  if (!body.ok) return body.res;

  if(String(course.origin_mode||"explorer")==="explorer" && body.data.kind!=="audio"){
    throw new LearnStudioError(403,"provider_studio_only","Lesson media authoring requires Provider Studio.");
  }
  if(String(course.origin_mode||"explorer")!=="explorer")await requireProviderStudioAccess(user);
    const ai = await createLearnAiSuite(courseId);
  const learnUser = await ensureLearnUser(user.sub);

  if (body.data.kind === "image") {
    if(user.practice)return c.json({error:"practice_only",message:"Real media generation is unavailable in Practice."},403);
    const limit=Math.max(0,Math.min(200,Math.floor(await getNumSetting("learn_studio_open_images_per_day",25))));
    if(!limit)return c.json({error:"image_generation_disabled",message:"Image generation is disabled."},403);
    const prompt=`Educational illustration for ${String(lesson.title)} (${String(course.title)})`;
    if(!safePublicVisualQuery(prompt))return c.json({error:"invalid_prompt",message:"Use an educational subject without personal information."},400);
    const quota=await consume(`learn-open-img:${user.sub}`,limit,86400);
    if(!quota.allowed)return tooManyRequests(c,quota,"Daily Studio visual generation quota reached.");
    const img = await ai.image.generateImage(prompt,{courseId,label:String(lesson.title)});
    if(!img.url)return c.json({error:"image_unavailable",message:"No eligible image was returned; the existing lesson is unchanged."},503);
    const content=JSON.parse(String(lesson.content_json||"{}"));
    if(img.source)content.imageSources=[...(content.imageSources??[]).filter((s:{id:string})=>s.id!==img.source!.id),img.source];
    const revision=Number(course.current_revision??1);
    await executeBatch([
      {sql:"UPDATE learn_courses SET current_revision=current_revision+1,review_status='draft',updated_at=datetime('now') WHERE id=? AND current_revision=?",args:[courseId,revision]},requireChangedRow,
      {sql:"UPDATE learn_lessons SET media_url=?,media_provider=?,content_json=? WHERE id=? AND course_id=?",args:[img.url,img.providerUsed,JSON.stringify(content),lessonId,courseId]},requireChangedRow,
    ]);
    return c.json({lessonId,mediaUrl:img.url,providerUsed:img.providerUsed});
  }

  if (body.data.kind === "video") {
    return c.json({error:"private_video_not_ready",message:"Generated video is unavailable until private storage and delivery are verified. Upload your own original lesson video instead."},503);
  }

  const schema = await hasNarrationSchema();
  if (schema.lessonCols) {
    await db.execute({
      sql: "UPDATE learn_lessons SET narration_required = 1, narration_status = 'pending', narration_error = NULL WHERE id = ?",
      args: [lessonId],
    });
  }
  const { readiness } = await renderCourseNarration({
    courseId,
    userId: user.sub,
    onlyLessonIds: [lessonId],
    useVoiceClone: Boolean(learnUser.voiceSampleUrl),
    skipLease: true,
  });
  const lesSummary = readiness.lessons?.find((l) => l.lessonId === lessonId);
  return c.json({
    lessonId,
    mediaUrl: lesSummary?.audioUrl ?? null,
    providerUsed: lesSummary?.provider ?? null,
    narration: lesSummary ?? null,
  });
});

authed.post("/courses/:id/enroll", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  await ensureLearnUser(user.sub);
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");

  const isOwner = String(course.creator_id) === user.sub;
  if (String(course.visibility) === "private" && !isOwner) {
    throw new LearnStudioError(403, "course_private", "This course is private.");
  }
  const isPublishedPublic = String(course.status) === "published" && String(course.visibility) === "public";
  const schoolPass =
    isPublishedPublic && course.school_id
      ? await getActiveSchoolPassForCourse(user.sub, String(course.school_id))
      : null;
  const requiresCoursePay =
    !isOwner && String(course.monetization_type) === "paid" && Number(course.price_amount) > 0;
  const existing = await oneRow("SELECT * FROM learn_enrollments WHERE user_id = ? AND course_id = ?", [
    user.sub,
    courseId,
  ]);
  const hasIndividualPay = Boolean(existing && Number(existing.has_paid_course) === 1);
  if (requiresCoursePay && !hasIndividualPay && !schoolPass) {
    throw new LearnStudioError(402, "payment_required", "Please purchase this course or an active school pass before enrolling.");
  }

  if (!existing) {
    const freeCert = isOwner || Number(course.certificate_price_amount ?? 0) <= 0 ? 1 : 0;
    // IMPORTANT: enrolling via a school pass on a paid course MUST keep has_paid_course = 0
    // so when the school pass expires, access ends (while individual purchases stay permanent).
    const paidFlag = !requiresCoursePay || isOwner ? 1 : 0;
    await db.execute({
      sql: `INSERT INTO learn_enrollments (id, user_id, course_id, progress_pct, has_paid_course, has_paid_certificate)
            VALUES (?, ?, ?, 0, ?, ?)`,
      args: [newId("lenr"), user.sub, courseId, paidFlag, freeCert],
    });
    await db.execute({
      sql: "UPDATE learn_courses SET enroll_count = enroll_count + 1 WHERE id = ?",
      args: [courseId],
    });
  }

  return c.json({ ok: true, enrolled: true, viaSchoolPass: Boolean(schoolPass && !hasIndividualPay) });
});

authed.get("/courses/:id/offline-bundle", async (c) => {
  const user = c.get("user");
  const course = await getCourseDetail(c.req.param("id"), user.sub, false, user.role);
  if (!course.hasAccess) {
    throw new LearnStudioError(403, "access_required", "Enroll in this course before downloading it for offline study.");
  }
  if(user.practice)throw new LearnStudioError(403,"offline_practice_unavailable","Practice does not download live course content.");
  const now=Date.now();
  const passExpiry=course.schoolPassExpiresAt??"";
  const passEnd=course.accessViaSchoolPass?Date.parse(passExpiry.includes("T")?passExpiry:passExpiry.replace(" ","T")+"Z"):Infinity;
  if(course.accessViaSchoolPass&&!Number.isFinite(passEnd))throw new LearnStudioError(403,"offline_pass_unverified","Reconnect to verify the school pass before downloading.");
  const until=Math.min(now+24*3600*1000,passEnd);
  if(until<=now)throw new LearnStudioError(403,"offline_pass_expired","Your school pass has expired.");
  const mediaUrls = new Set<string>();
  const requiredAudioUrls = new Set<string>();
  if (course.coverImageUrl) mediaUrls.add(course.coverImageUrl);
  for (const mod of course.modules) {
    for (const les of mod.lessons) {
      if(les.isLocked)continue;
      if (les.mediaUrl) mediaUrls.add(les.mediaUrl);
      if (les.audioUrl) {
        mediaUrls.add(les.audioUrl);
        if (les.narrationRequired !== false) requiredAudioUrls.add(les.audioUrl);
      }
      for(const sl of les.content.slides??[]){
        if(sl.media?.url)mediaUrls.add(sl.media.url);
        for(const item of sl.items??[])if(item.imageUrl)mediaUrls.add(item.imageUrl);
      }
    }
  }
  // A downloaded course is a study copy, not an author/reviewer or exam answer bundle.
  const {blueprint:_blueprint,teachingBrief:_brief,...readable}=course;
  const offlineCourse={...readable,isOwner:false,canClaimCertificate:false,certificate:null,finalExam:null,
    modules:course.modules.map(m=>({...m,lessons:m.lessons.map(l=>{
      const {stageData,...rest}=l.content;
      const stages=stageData?.filter(st=>!st.assessmentWeight&&!st.hardFloorPercent).flatMap(st=>{
        const slides=st.slides.filter(sl=>sl.template!=="scenario_quiz"&&!sl.quiz);
        if(!slides.length)return [];
        for(const sl of slides){if(sl.media?.url)mediaUrls.add(sl.media.url);for(const item of sl.items??[])if(item.imageUrl)mediaUrls.add(item.imageUrl);}
        const {lessons:_nested,...stRest}=st;return [{...stRest,slides}];
      });
      return {...l,quiz:null,attachments:[],content:{...rest,...(stages?.length?{stageData:stages}:{})}};
    })})),
  };
  c.header("Cache-Control","private, no-store");
  return c.json({
    version: 2, downloadedAt: new Date(now).toISOString(),viewerId:user.sub,validUntil:new Date(until).toISOString(),studyRevision:studyRevision(course),
    course:offlineCourse,mediaUrls:[...mediaUrls],requiredAudioUrls:[...requiredAudioUrls],
  });
});

authed.post("/courses/:id/rate", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const body = await readJson(
    c,
    z.object({
      stars: z.number().int().min(1).max(5),
      comment: z.string().trim().max(1000).default(""),
    }),
  );
  if (!body.ok) return body.res;
  await ensureLearnUser(user.sub);

  const course = await oneRow("SELECT id FROM learn_courses WHERE id = ?", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");

  await db.execute({
    sql: `INSERT INTO learn_course_ratings (id, course_id, user_id, stars, comment)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(course_id, user_id) DO UPDATE SET
            stars = excluded.stars,
            comment = excluded.comment,
            created_at = datetime('now')`,
    args: [newId("lrat"), courseId, user.sub, body.data.stars, body.data.comment],
  });

  const agg = await oneRow(
    "SELECT AVG(stars) AS avg_stars, COUNT(*) AS cnt FROM learn_course_ratings WHERE course_id = ?",
    [courseId],
  );
  const ratingAvg = Math.round(Number(agg?.avg_stars ?? body.data.stars) * 10) / 10;
  const ratingCount = Number(agg?.cnt ?? 1);

  await db.execute({
    sql: "UPDATE learn_courses SET rating_avg = ?, rating_count = ? WHERE id = ?",
    args: [ratingAvg, ratingCount, courseId],
  });

  return c.json({ ok: true, ratingAvg, ratingCount });
});

authed.post("/lessons/:id/complete", async (c) => {
  const user = c.get("user");
  const lessonId = c.req.param("id");
  const body = await readJson(
    c,
    z.object({
      pollResponse: z.string().trim().max(300).optional(),
      reflectionResponse: z.string().trim().max(2000).optional(),
      completed: z.boolean().default(true),
    }),
  );
  if (!body.ok) return body.res;

  const lesson = await oneRow("SELECT * FROM learn_lessons WHERE id = ? LIMIT 1", [lessonId]);
  if (!lesson) throw new LearnStudioError(404, "lesson_not_found", "Lesson not found.");
  const courseId = String(lesson.course_id);
  const detail = await getCourseDetail(courseId, user.sub, false, user.role);
  if (!detail.hasAccess) {
    throw new LearnStudioError(403, "access_required", "Enroll or purchase this course first.");
  }

  const visibleIds=visibleStudyLessons(detail).map(x=>x.lesson.id);
  if(!visibleIds.includes(lessonId))throw new LearnStudioError(404,"lesson_not_found","This lesson is not in your accessible course version.");
  let enrollment = await oneRow("SELECT * FROM learn_enrollments WHERE user_id = ? AND course_id = ?", [
    user.sub,
    courseId,
  ]);
  if (!enrollment) {
    const eid = newId("lenr");
    const detailCertEligible =
      detail.certificateEligible ??
      (await isCourseCertificateEligible(courseId, detail.monetizationType));
    await db.execute({
      sql: "INSERT OR IGNORE INTO learn_enrollments (id, user_id, course_id, progress_pct, has_paid_course, has_paid_certificate) VALUES (?, ?, ?, 0, ?, ?)",
      args: [eid, user.sub, courseId, detail.isOwner || detail.monetizationType !== "paid" || detail.priceAmount <= 0 ? 1 : 0,
        detailCertEligible && detail.certificatePriceAmount <= 0 ? 1 : 0],
    });
    enrollment = await oneRow("SELECT * FROM learn_enrollments WHERE user_id=? AND course_id=?", [user.sub,courseId]);
  }
  const enrollmentId = String(enrollment!.id);
  const markDone = body.data.completed ? 1 : 0;

  await db.execute({
    sql: `INSERT INTO learn_lesson_progress (id, enrollment_id, lesson_id, is_completed, poll_response, reflection_response, completed_at)
          VALUES (?, ?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END)
          ON CONFLICT(enrollment_id, lesson_id) DO UPDATE SET
            is_completed = MAX(learn_lesson_progress.is_completed, excluded.is_completed),
            poll_response = COALESCE(excluded.poll_response, learn_lesson_progress.poll_response),
            reflection_response = COALESCE(excluded.reflection_response, learn_lesson_progress.reflection_response),
            completed_at = COALESCE(learn_lesson_progress.completed_at, excluded.completed_at)`,
    args: [
      newId("lprog"),
      enrollmentId,
      lessonId,
      markDone,
      body.data.pollResponse ?? null,
      body.data.reflectionResponse ?? null,
      markDone,
    ],
  });

  // Access checks above use released/readable lessons, but course progress
  // refers to the full effective edition (approved snapshot for learners).
  // Keep current visible-study progress separate from the full curriculum.
  const courseIds=[...new Set(detail.modules.flatMap(m=>m.lessons.map(l=>l.id)))];
  const totalLessons=courseIds.length;
  const ids=JSON.stringify(courseIds);
  const releasedIds=JSON.stringify([...new Set(visibleIds)]);
  const releasedTotalLessons=new Set(visibleIds).size;
  // Compute against committed lesson progress in SQL so concurrent updates
  // cannot overwrite a newer count. Never round incomplete progress to 100.
  await db.execute({
    sql:`UPDATE learn_enrollments SET progress_pct=CASE WHEN (SELECT COUNT(*) FROM learn_lesson_progress p
      WHERE p.enrollment_id=learn_enrollments.id AND p.is_completed=1 AND p.lesson_id IN (SELECT value FROM json_each(?)))>=?
      THEN 100 ELSE MIN(99,ROUND((SELECT COUNT(*) FROM learn_lesson_progress p
      WHERE p.enrollment_id=learn_enrollments.id AND p.is_completed=1 AND p.lesson_id IN (SELECT value FROM json_each(?)))*100.0/?)) END WHERE id=?`,
    args:[ids,totalLessons,ids,totalLessons,enrollmentId],
  });
  // Preserve historical completion dates, and only record a new completion
  // if all lessons in this edition are done, regardless of displayed percent.
  const completion=await db.execute({
    sql:`UPDATE learn_enrollments SET completed_at=datetime('now') WHERE id=? AND completed_at IS NULL
      AND (SELECT COUNT(*) FROM learn_lesson_progress p WHERE p.enrollment_id=learn_enrollments.id
        AND p.is_completed=1 AND p.lesson_id IN (SELECT value FROM json_each(?)))>=?`,
    args:[enrollmentId,ids,totalLessons],
  });
  const doneRow=await oneRow(`SELECT COUNT(*) AS cnt,
    COUNT(CASE WHEN lesson_id IN (SELECT value FROM json_each(?)) THEN 1 END) AS released_cnt
    FROM learn_lesson_progress WHERE enrollment_id=? AND is_completed=1 AND lesson_id IN (SELECT value FROM json_each(?))`,
    [releasedIds,enrollmentId,ids]);
  const completedLessons=Number(doneRow?.cnt??0);
  const releasedCompletedLessons=Number(doneRow?.released_cnt??0);
  const progressPct=lessonProgressPct(completedLessons,totalLessons);

  if (completion.rowsAffected > 0 && detail.originMode === "explorer") {
    void recordOutcomeEvent({
      eventType: "exploration_completed",
      courseId,
      originMode: "explorer",
      topicSlug: detail.slug,
      courseVersion: detail.publishedRevision || 1,
    });
  }

  return c.json({ ok: true, progressPct, completedLessons, totalLessons,
    releasedProgressPct:lessonProgressPct(releasedCompletedLessons,releasedTotalLessons),
    releasedCompletedLessons,releasedTotalLessons });

});

authed.post("/assessments/:id/submit", async (c) => {
  const user = c.get("user");
  const assessmentId = c.req.param("id");
  const body = await readJson(
    c,
    z.object({
      answers: z.record(z.string(), z.number().int().min(0).max(10)),
    }),
  );
  if (!body.ok) return body.res;

  const assess = await oneRow("SELECT * FROM learn_assessments WHERE id = ? LIMIT 1", [assessmentId]);
  if (!assess) throw new LearnStudioError(404, "assessment_not_found", "Assessment not found.");
  const courseId = String(assess.course_id);
  const courseDetail = await getCourseDetail(courseId, user.sub, false);
  if (!courseDetail.hasAccess) {
    throw new LearnStudioError(403, "access_required", "Enroll or purchase this course before taking assessments.");
  }

  let enrollment = await oneRow("SELECT * FROM learn_enrollments WHERE user_id = ? AND course_id = ?", [
    user.sub,
    courseId,
  ]);
  if (!enrollment) {
    const eid = newId("lenr");
    const enrollCertEligible =
      courseDetail.certificateEligible ??
      (await isCourseCertificateEligible(courseId, courseDetail.monetizationType));
    await db.execute({
      sql: "INSERT INTO learn_enrollments (id, user_id, course_id, progress_pct, has_paid_course, has_paid_certificate) VALUES (?, ?, ?, 0, ?, ?)",
      args: [eid, user.sub, courseId, courseDetail.isOwner || courseDetail.monetizationType !== "paid" || courseDetail.priceAmount <= 0 ? 1 : 0,
        enrollCertEligible && courseDetail.certificatePriceAmount <= 0 ? 1 : 0],
    });
    enrollment = await oneRow("SELECT * FROM learn_enrollments WHERE id = ?", [eid]);
  }
  const enrollmentId = String(enrollment!.id);

  const approved = await oneRow("SELECT live_snapshot_json, published_revision, current_revision FROM learn_courses WHERE id = ?", [courseId]);
  let questions: Row[] | null = null;
  let approvedPassScore: number | undefined;
  if (approved?.live_snapshot_json && !courseDetail.isOwner) {
    try {
      const snapshot = JSON.parse(String(approved.live_snapshot_json)) as {
        finalExam?: import("@peebee/shared").LearnStudioAssessment;
        modules?: import("@peebee/shared").LearnStudioModule[];
      };
      const candidates = [snapshot.finalExam, ...(snapshot.modules ?? []).flatMap(module => module.lessons.map(lesson => lesson.quiz))];
      const reviewed = candidates.find(item => item?.id === assessmentId);
      if (reviewed?.questions.length && reviewed.questions.every(question => Number.isInteger(question.correctIndex))) {
        questions = reviewed.questions.map(question => ({
          id: question.id, correct_index: question.correctIndex, prompt: question.prompt,
          topic_tag: question.topicTag, explanation: question.explanation,
        }));
        approvedPassScore = reviewed.passScorePct;
      } else if (Number(approved.published_revision) !== Number(approved.current_revision) || snapshot.finalExam) {
        throw new LearnStudioError(409, "assessment_revision_pending", "The reviewed assessment is not available. Ask your educator to publish a reviewed revision.");
      }
    } catch (err) {
      if (err instanceof LearnStudioError) throw err;
      throw new LearnStudioError(409, "assessment_revision_pending", "The reviewed assessment is not available.");
    }
  }
  if (!questions) {
    const qRes = await db.execute({
      sql: "SELECT * FROM learn_questions WHERE assessment_id = ? ORDER BY order_index ASC",
      args: [assessmentId],
    });
    questions = qRes.rows as Row[];
  }
  if (questions.length === 0) {
    throw new LearnStudioError(400, "empty_assessment", "This assessment has no questions yet.");
  }

  let correctCount = 0;
  const weakAreasSet = new Set<string>();
  const feedback: LearnStudioQuestionFeedback[] = [];

  for (const q of questions) {
    const qid = String(q.id);
    const correctIndex = Number(q.correct_index);
    const selectedIndex = body.data.answers[qid] ?? -1;
    const correct = selectedIndex === correctIndex;
    const topicTag = String(q.topic_tag || "Core concepts");
    if (correct) {
      correctCount += 1;
    } else {
      weakAreasSet.add(topicTag);
    }
    feedback.push({
      questionId: qid,
      prompt: String(q.prompt),
      topicTag,
      selectedIndex,
      correctIndex: String(assess.type) === "final_exam" && !courseDetail.isOwner ? -1 : correctIndex,
      correct,
      explanation: String(assess.type) === "final_exam" && !courseDetail.isOwner
        ? (correct ? "Correct." : "Review this topic before your next attempt.")
        : String(q.explanation || ""),
    });
  }

  const scorePct = Math.round((correctCount / questions.length) * 100);
  const cfg = await getLearnStudioOptions();
  const rating = computeAssessmentRating(scorePct, {
    passScorePct: Number(approvedPassScore ?? assess.pass_score_pct ?? cfg.passScorePct),
    meritScorePct: cfg.meritScorePct,
    distinctionScorePct: cfg.distinctionScorePct,
  });
  const passed = rating !== "Fail";
  const weakAreas = [...weakAreasSet];
  const attemptId = newId("latt");

  await db.execute({
    sql: `INSERT INTO learn_assessment_attempts
          (id, enrollment_id, assessment_id, score_pct, rating, weak_areas_json, answers_json)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [
      attemptId,
      enrollmentId,
      assessmentId,
      scorePct,
      rating,
      JSON.stringify(weakAreas),
      JSON.stringify(body.data.answers),
    ],
  });

  let certificate = null;
  let requiresCertificateCheckout = false;
  const certEligible =
    courseDetail.certificateEligible ??
    (await isCourseCertificateEligible(courseId, courseDetail.monetizationType));

  if (String(assess.type) === "final_exam" && passed) {
    await db.execute({
      sql: "UPDATE learn_enrollments SET progress_pct = 100, completed_at = COALESCE(completed_at, datetime('now')) WHERE id = ?",
      args: [enrollmentId],
    });
    const canClaim =
      certEligible &&
      (courseDetail.certificatePriceAmount <= 0 ||
        Number(enrollment!.has_paid_certificate) === 1);

    if (canClaim) {
      certificate = await issueCertificateForEnrollment({
        enrollmentId,
        courseId,
        userId: user.sub,
        scorePct,
        rating: rating as Exclude<typeof rating, "Fail">,
      });
    } else if (certEligible) {
      requiresCertificateCheckout = true;
    }
  }

  return c.json({
    attemptId,
    assessmentId,
    type: assess.type as "lesson_quiz" | "final_exam",
    scorePct,
    passed,
    rating,
    weakAreas,
    feedback,
    certificate,
    requiresCertificateCheckout,
    certificateEligible: certEligible,
    certificatePriceAmount: certEligible ? courseDetail.certificatePriceAmount : 0,
    currency: courseDetail.currency,
  });
});

authed.post("/tts/synthesize", async (c) => {
  const user = c.get("user");
  const cfg = await getLearnStudioOptions();
  const quota = await consume(`learn-studio-tts:${user.sub}`, cfg.ttsRequestsPerHour, 3600);
  if (!quota.allowed) {
    return tooManyRequests(c, quota, "Hourly audio synthesis limit reached. Try again soon.");
  }

  const body = await readJson(
    c,
    z.object({
      text: z.string().trim().min(1).max(4000),
      lang: z.string().trim().max(40).default("English"),
      voiceId: z.string().trim().max(200).optional(),
      lessonId: z.string().trim().max(100).optional(),
    }),
  );
  if (!body.ok) return body.res;

  const ai = await createLearnAiSuite();
  const learnUser = await ensureLearnUser(user.sub);
  const voiceId = body.data.voiceId || learnUser.voiceSampleUrl || undefined;
  const result = await ai.tts.synthesizeSpeech(body.data.text, body.data.lang, voiceId);

  // Preview/caption clips are kept strictly separate from canonical full-lesson recordings
  // and must never overwrite learn_lessons.audio_url.
  const playableUrl=result.audioUrl?await signSynthesizedPreview(result.audioUrl,user):null;
  c.header("Cache-Control","private, no-store");
  return c.json({...result,audioUrl:playableUrl});
});

authed.post("/stt/transcribe", async (c) => {
  const user = c.get("user");
  const cfg = await getLearnStudioOptions();
  const quota = await consume(`learn-studio-stt:${user.sub}`, cfg.sttRequestsPerHour, 3600);
  if (!quota.allowed) {
    return tooManyRequests(c, quota, "Hourly voice transcription limit reached. Try again soon.");
  }

  const form = await c.req.formData().catch(() => null);
  const file = form?.get("audio");
  if (!(file instanceof File)) {
    throw new LearnStudioError(400, "missing_audio", "Attach an audio file under the 'audio' field.");
  }
  if (file.size === 0) {
    throw new LearnStudioError(400, "empty_audio", "Audio recording is empty.");
  }
  if (file.size > MAX_STT_AUDIO_BYTES) {
    throw new LearnStudioError(400, "file_too_large", "Audio recording exceeds 10 MB.");
  }
  if (file.type && !isAllowedAudioMime(file.type)) {
    throw new LearnStudioError(
      400,
      "unsupported_audio_type",
      "Supported formats: audio/webm, audio/mp4, audio/mpeg, audio/wav.",
    );
  }

  const lang = form?.get("lang") ? String(form.get("lang")) : undefined;
  const ai = await createLearnAiSuite();
  try {
    const res = await ai.stt.transcribeAudio(file, lang);
    return c.json(res);
  } catch (err) {
    return c.json(
      {
        error: "transcription_unavailable",
        message: err instanceof Error ? err.message : "Could not transcribe audio.",
      },
      502,
    );
  }
});

authed.post("/users/me/voice-sample", async (c) => {
  const user = c.get("user");
  await ensureLearnUser(user.sub);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("audio");
  if (!(file instanceof File)) {
    throw new LearnStudioError(400, "missing_audio", "Attach a consented voice sample file.");
  }
  if (file.size === 0 || file.size > MAX_STT_AUDIO_BYTES) {
    throw new LearnStudioError(400, "invalid_audio_size", "Voice sample must be between 1 byte and 10 MB.");
  }
  if (file.type && !isAllowedAudioMime(file.type)) {
    throw new LearnStudioError(400, "unsupported_audio_type", "Use WebM, MP4, MP3, or WAV audio.");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const cacheKey = await sha256Hex(`voice-sample:${user.sub}:${bytes.byteLength}:${bytes.slice(0, 64).join(",")}`);
  const saved = await saveMediaAsset({
    cacheKey,
    kind: "voice_sample",
    mimeType: file.type || "audio/webm",
    bytes,
    providerUsed: "creator-voice-sample",
    ownerId: user.sub,
  });

  const ai = await createLearnAiSuite();
  let transcript = "";
  let providerUsed = "stored";
  try {
    const stt = await ai.stt.transcribeAudio(
      bytes.slice().buffer,
      form?.get("lang") ? String(form.get("lang")) : undefined,
    );
    transcript = stt.text;
    providerUsed = stt.providerUsed;
  } catch {
    transcript = "Voice sample saved for Kyutai Pocket TTS narration.";
  }

  await db.execute({
    sql: "UPDATE learn_users SET voice_sample_url = ?, voice_sample_transcript = ? WHERE id = ?",
    args: [saved.url, transcript, user.sub],
  });

  return c.json({
    voiceSampleUrl: saved.url,
    transcript,
    providerUsed,
  });
});

authed.post("/checkout", async (c) => {
  const user = c.get("user");
  if(user.practice||user.guestOrderId)throw new LearnStudioError(403,"practice_payment_unavailable","Practice or guest sessions cannot perform live Learn wallet operations.");
  const body = await readJson(
    c,
    z.object({
      courseId: z.string().min(1).max(100),
      purchaseKind: z.enum(["course", "certificate"]).default("course"),
      paymentMethod: z.enum(["wallet", "mobile_money", "card"]).default("mobile_money"),
      phoneNumber: z.string().max(30).optional(),
      paymentRef: z.string().max(120).optional(),
    }),
  );
  if (!body.ok) return body.res;

  const result = await processLearnCheckout({
    buyerId: user.sub,
    courseId: body.data.courseId,
    purchaseKind: body.data.purchaseKind,
    paymentMethod: body.data.paymentMethod,
    phoneNumber: body.data.phoneNumber,
    paymentRef: body.data.paymentRef,
  });

  return c.json(result);
});

authed.get("/creator/earnings", async (c) => {
  const user = c.get("user");
  const earnings = await getCreatorEarnings(user.sub);
  return c.json(earnings);
});

authed.post("/creator/payouts", async (c) => {
  const user = c.get("user");
  if(user.practice||user.guestOrderId)throw new LearnStudioError(403,"practice_payment_unavailable","Practice or guest sessions cannot perform live Learn wallet operations.");
  const body = await readJson(
    c,
    z.object({
      amount: z.number().int().positive(),
      destinationType: z.enum(["mobile_money", "bank"]).default("mobile_money"),
      destinationAccount: z.string().trim().min(4).max(120),
    }),
  );
  if (!body.ok) return body.res;

  const res = await requestCreatorPayout({
    userId: user.sub,
    amount: body.data.amount,
    destinationType: body.data.destinationType,
    destinationAccount: body.data.destinationAccount,
  });
  return c.json(res, 201);
});

// Mount Voice Cloning Studio routes (/studio/voices/*) before /studio
learnStudioRoutes.route("/studio/voices", voiceCloningRoutes);
// Mount Professional Provider Studio routes (/studio/*)
learnStudioRoutes.route("/studio", professionalStudioRoutes);
// Mount Community, Feedback, Verified Reviews, Q&A, Shared Chat & Outcomes routes
learnStudioRoutes.route("/", learnCommunityRoutes);
authed.route("/",studyRoutes);
authed.route("/",deepPassRoutes);
authed.route("/",playCourseRoutes);
authed.route("/",videoToCourseRoutes);
learnStudioRoutes.route("/", authed);
