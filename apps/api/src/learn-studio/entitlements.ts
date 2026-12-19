import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { getRawSetting } from "../lib/settings.js";
import { LearnStudioError, oneRow } from "./service.js";

type Row = Record<string, unknown>;

export type AuthUserLike = {
  sub: string;
  role: string;
  name?: string;
};

export type ProviderStudioSubscriptionSettings = {
  required: boolean;
  priceUgx: number;
  durationDays: number;
};

export async function getBoolSetting(key: string, fallback: boolean): Promise<boolean> {
  const raw = await getRawSetting(key);
  if (raw == null || raw === "") return fallback;
  return raw === "1" || raw.toLowerCase() === "true";
}

export async function getNumSetting(key: string, fallback: number): Promise<number> {
  const raw = await getRawSetting(key);
  if (raw == null || raw === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export async function getProviderStudioSubscriptionSettings(): Promise<ProviderStudioSubscriptionSettings> {
  const [required, priceUgx, durationDays] = await Promise.all([
    getBoolSetting("learn_provider_studio_subscription_required", false),
    getNumSetting("learn_provider_studio_price_ugx", 50_000),
    getNumSetting("learn_provider_studio_days", 30),
  ]);
  return {
    required,
    priceUgx: Math.max(0, Math.round(priceUgx)),
    durationDays: Math.max(1, Math.round(durationDays)),
  };
}

/**
 * Checks whether an existing Peebee account has activated the Learn Provider role
 * (via existing edu_schools ownership, co-instructor assignment, or delegated creator permissions).
 * Never requires a second identity; preserves customer history and library.
 */
export async function getLearnProviderSchools(userId: string): Promise<Array<{ id: string; name: string; status: string }>> {
  try {
    const res = await db.execute({
      sql: `SELECT id, name, COALESCE(status, 'active') AS status
            FROM edu_schools
            WHERE owner_id = ? AND COALESCE(status, 'active') != 'suspended'
            ORDER BY created_at DESC`,
      args: [userId],
    });
    return (res.rows as Row[]).map((r) => ({
      id: String(r.id),
      name: String(r.name || "Learn School"),
      status: String(r.status || "active"),
    }));
  } catch {
    return [];
  }
}

export async function isLearnProviderAccount(userId: string): Promise<boolean> {
  const schools = await getLearnProviderSchools(userId);
  if (schools.length > 0) return true;
  try {
    const perm = await oneRow(
      "SELECT 1 AS ok FROM edu_creator_permissions WHERE user_id = ? AND permission IN ('publish', 'sell') LIMIT 1",
      [userId],
    );
    if (perm) return true;
  } catch {
    // Table may not exist in minimal test envs
  }
  return false;
}

export async function getActiveProviderStudioSubscription(userId: string): Promise<{
  id: string;
  expiresAt: string;
  startsAt: string;
} | null> {
  try {
    const row = await oneRow(
      `SELECT id, starts_at, expires_at
       FROM learn_provider_studio_subscriptions
       WHERE user_id = ? AND status = 'active' AND datetime(expires_at) > datetime('now')
       ORDER BY datetime(expires_at) DESC
       LIMIT 1`,
      [userId],
    );
    if (!row) return null;
    return {
      id: String(row.id),
      startsAt: String(row.starts_at),
      expiresAt: String(row.expires_at),
    };
  } catch {
    return null;
  }
}

export async function getPremiumImageCreditsBalance(userId: string): Promise<number> {
  try {
    const row = await oneRow("SELECT credits_balance FROM learn_ai_credit_balances WHERE user_id = ? LIMIT 1", [userId]);
    return Number(row?.credits_balance ?? 0);
  } catch {
    return 0;
  }
}

export async function getProviderCapabilities(user: AuthUserLike) {
  const isAdmin = user.role === "admin";
  const [schools, isProvider, subSettings, activeSub, premiumCreditsBalance] = await Promise.all([
    getLearnProviderSchools(user.sub),
    isLearnProviderAccount(user.sub),
    getProviderStudioSubscriptionSettings(),
    getActiveProviderStudioSubscription(user.sub),
    getPremiumImageCreditsBalance(user.sub),
  ]);

  // Admin staff are never gated behind a Provider Studio subscription.
  const canAccessStudio = isAdmin || (isProvider && (!subSettings.required || Boolean(activeSub)));
  const canPublishAndSell = isAdmin || isProvider;

  return {
    isProvider,
    isAdmin,
    schools,
    canAccessStudio,
    canPublishAndSell,
    canUseAdminStudio: isAdmin,
    studioSubscriptionRequired: subSettings.required,
    studioSubscriptionPriceUgx: subSettings.priceUgx,
    studioSubscriptionDays: subSettings.durationDays,
    hasActiveStudioSubscription: Boolean(activeSub),
    studioSubscriptionExpiresAt: activeSub?.expiresAt ?? null,
    premiumCreditsBalance,
  };
}

export async function requireProviderStudioAccess(user: AuthUserLike): Promise<void> {
  if (user.role === "admin") return;
  const isProvider = await isLearnProviderAccount(user.sub);
  if (!isProvider) {
    throw new LearnStudioError(
      403,
      "provider_role_required",
      "Activate your Learn Provider role on your Peebee account to use Professional Provider Studio.",
    );
  }
  const subSettings = await getProviderStudioSubscriptionSettings();
  if (subSettings.required) {
    const active = await getActiveProviderStudioSubscription(user.sub);
    if (!active) {
      throw new LearnStudioError(
        402,
        "studio_subscription_required",
        `An active Provider Studio subscription (${subSettings.priceUgx.toLocaleString()} UGX / ${subSettings.durationDays} days) is required to create or expand professional courses.`,
      );
    }
  }
}

export async function requireProviderSellAccess(user: AuthUserLike): Promise<void> {
  if (user.role === "admin") return;
  const isProvider = await isLearnProviderAccount(user.sub);
  if (!isProvider) {
    throw new LearnStudioError(
      403,
      "provider_role_required",
      "Only eligible Learn Providers can publish or sell paid courses.",
    );
  }
}

export async function hasActiveSchoolSubscription(userId: string, schoolId: string | null | undefined): Promise<boolean> {
  if (!schoolId) return false;
  try {
    const row = await oneRow(
      `SELECT 1 AS ok
       FROM edu_subscriptions
       WHERE user_id = ? AND school_id = ? AND status = 'active' AND datetime(expires_at) > datetime('now')
       LIMIT 1`,
      [userId, schoolId],
    );
    return Boolean(row);
  } catch {
    return false;
  }
}

export async function isCourseStaff(courseRow: Row, userId: string, isAdmin: boolean): Promise<boolean> {
  if (isAdmin) return true;
  if (String(courseRow.creator_id) === userId) return true;
  const schoolId = courseRow.destination_school_id ? String(courseRow.destination_school_id) : null;
  if (schoolId) {
    try {
      const owner = await oneRow("SELECT 1 AS ok FROM edu_schools WHERE id = ? AND owner_id = ? LIMIT 1", [schoolId, userId]);
      if (owner) return true;
    } catch {
      // ignore
    }
  }
  return false;
}

export async function hasCourseEntitlement(courseRow: Row, userId: string | null, isAdmin = false): Promise<{
  hasAccess: boolean;
  viaSchoolSubscription: boolean;
  isStaff: boolean;
  isVerifiedBuyer: boolean;
}> {
  if (!userId) {
    return { hasAccess: false, viaSchoolSubscription: false, isStaff: false, isVerifiedBuyer: false };
  }
  const staff = await isCourseStaff(courseRow, userId, isAdmin);
  if (staff) {
    return { hasAccess: true, viaSchoolSubscription: false, isStaff: true, isVerifiedBuyer: false };
  }

  const withdrawalState = String(courseRow.withdrawal_state || "active");
  if (withdrawalState === "access_revoked") {
    return { hasAccess: false, viaSchoolSubscription: false, isStaff: false, isVerifiedBuyer: false };
  }

  const courseId = String(courseRow.id);
  const enrollment = await oneRow("SELECT * FROM learn_enrollments WHERE user_id = ? AND course_id = ? LIMIT 1", [
    userId,
    courseId,
  ]);

  const tx = await oneRow(
    `SELECT 1 AS ok FROM learn_transactions
     WHERE buyer_id = ? AND course_id = ? AND purchase_kind = 'course' AND status = 'completed'
     LIMIT 1`,
    [userId, courseId],
  );
  const isVerifiedBuyer = Boolean(tx);

  const isPeebeeAuthored = Number(courseRow.is_peebee_authored ?? 0) === 1 || String(courseRow.slug || "").startsWith("seed-");
  const isFreeCourse =
    (!isPeebeeAuthored && String(courseRow.origin_mode || "explorer") === "explorer") ||
    String(courseRow.monetization_type || "free") === "free" ||
    String(courseRow.monetization_type || "free") === "certificate_paid" ||
    Number(courseRow.price_amount ?? 0) <= 0;

  if (enrollment && (isFreeCourse || Number(enrollment.has_paid_course) === 1 || isVerifiedBuyer)) {
    return { hasAccess: true, viaSchoolSubscription: false, isStaff: false, isVerifiedBuyer };
  }

  // An active school subscription grants access ONLY to published courses in that exact school, never drafts or other schools.
  const schoolId = courseRow.destination_school_id ? String(courseRow.destination_school_id) : null;
  if (schoolId && String(courseRow.status) === "published") {
    const viaSub = await hasActiveSchoolSubscription(userId, schoolId);
    if (viaSub) {
      return { hasAccess: true, viaSchoolSubscription: true, isStaff: false, isVerifiedBuyer };
    }
  }

  return { hasAccess: false, viaSchoolSubscription: false, isStaff: false, isVerifiedBuyer };
}

export type OutcomeEventType =
  | "exploration_completed"
  | "paid_preview_viewed"
  | "course_purchased"
  | "practical_task_completed"
  | "rubric_passed";

/**
 * Records privacy-safe outcome analytics events.
 * Strictly NEVER accepts feedback text, learner submissions, chat content, or personal details.
 */
export async function recordOutcomeEvent(input: {
  eventType: OutcomeEventType;
  courseId: string;
  originMode: "explorer" | "provider" | "admin";
  topicSlug?: string;
  courseVersion?: number;
  rubricPassed?: boolean | null;
}): Promise<void> {
  try {
    const cleanTopic = (input.topicSlug || "")
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64);
    await db.execute({
      sql: `INSERT INTO learn_outcome_events (id, event_type, course_id, origin_mode, topic_slug, course_version, rubric_passed)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [
        newId("loev"),
        input.eventType,
        input.courseId,
        input.originMode,
        cleanTopic,
        input.courseVersion ?? 1,
        input.rubricPassed == null ? null : input.rubricPassed ? 1 : 0,
      ],
    });
  } catch {
    // Non-blocking analytics
  }
}
