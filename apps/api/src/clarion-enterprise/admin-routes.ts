import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { setSetting } from "../lib/settings.js";
import { smsIsReal } from "../lib/sms-gateway.js";
import { getEnterpriseConfig, getEnterpriseSchemaStatus } from "./config.js";

export const clarionEnterpriseAdminRoutes = new Hono();

const adminGate = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;

const presetSchema = z.object({
  id: z.string().min(2).max(40).regex(/^[a-z0-9_]+$/),
  label: z.string().min(2).max(120),
  principalUgx: z.number().int().positive().max(1_000_000_000),
  annualInterestBps: z.number().int().min(0).max(10_000),
  tenorDays: z.number().int().min(1).max(3650),
  graceDays: z.number().int().min(0).max(3649),
  installmentCount: z.number().int().min(1).max(60),
  interestMode: z.enum(["simple_prorated_days", "simple_annual_fixed", "flat_one_time"]),
}).refine((p) => p.graceDays < p.tenorDays, {
  message: "graceDays must be less than tenorDays",
});

const patchSchema = z.object({
  enterpriseGroupsSandboxEnabled: z.boolean().optional(),
  enterpriseGroupsLiveEnabled: z.boolean().optional(),
  groupSizeMin: z.number().int().min(2).max(500).optional(),
  groupSizeMax: z.number().int().min(2).max(500).optional(),
  maxPerHousehold: z.number().int().min(1).max(20).optional(),
  quotaTargets: z.object({
    women: z.number().int().min(0).max(100),
    youth: z.number().int().min(0).max(100),
    general: z.number().int().min(0).max(100),
    pwd: z.number().int().min(0).max(100),
    older_person: z.number().int().min(0).max(100),
  }).optional(),
  sectors: z.array(z.string().min(2).max(40).regex(/^[a-z0-9_]+$/)).min(1).max(50).optional(),
  externalPassbookEnabled: z.boolean().optional(),
  passbookPresets: z.array(presetSchema).min(1).max(20).optional(),
  dailyCashbookEnabled: z.boolean().optional(),
  circleGracePolicyEnabled: z.boolean().optional(),
  ussdSandboxEnabled: z.boolean().optional(),
  ussdLiveEnabled: z.boolean().optional(),
  ussdDialect: z.enum(["africas_talking", "freeflow"]).optional(),
  ussdShortcode: z.string().max(16).regex(/^[*#0-9]*$/).optional(),
  ussdSessionTtlSeconds: z.number().int().min(30).max(300).optional(),
  ussdMaxScreenChars: z.number().int().min(120).max(182).optional(),
  ussdPinMaxAttempts: z.number().int().min(3).max(10).optional(),
  ussdPinLockoutMinutes: z.number().int().min(5).max(1440).optional(),
  ussdPinRequired: z.boolean().optional(),
  ussdLocales: z.array(z.enum(["en", "lg", "nyn", "luo", "teo", "lgg"])).min(1).max(6).optional(),
  ussdSmsReceiptsEnabled: z.boolean().optional(),
  smsInboundEnabled: z.boolean().optional(),
  smsPinRequired: z.boolean().optional(),
  smsFallbackOrder: z.array(z.enum(["africas_talking", "twilio", "mtn_sms", "httpsms"])).min(1).max(4).optional(),
  smsKeywords: z.record(z.string(), z.array(z.string().min(1).max(20))).optional(),
  groupsProEnabled: z.boolean().optional(),
  groupsProPaymentsEnabled: z.boolean().optional(),
  groupsProMonthlyFeeUgx: z.number().int().min(0).max(10_000_000).optional(),
  groupsProAnnualFeeUgx: z.number().int().min(0).max(100_000_000).optional(),
  groupsProTrialDays: z.number().int().min(0).max(365).optional(),
  groupOwnedCirclesEnabled: z.boolean().optional(),
}).strict();

clarionEnterpriseAdminRoutes.get("/admin/clarion/enterprise/config", ...adminGate, async (c) => {
  return c.json(await getEnterpriseConfig());
});

clarionEnterpriseAdminRoutes.put("/admin/clarion/enterprise/config", ...adminGate, async (c) => {
  const parsed = patchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_input", message: parsed.error.issues[0]?.message ?? "Invalid settings payload." }, 400);
  }
  const input = parsed.data;
  const before = await getEnterpriseConfig();
  const schema = await getEnterpriseSchemaStatus();

  if ((input.enterpriseGroupsSandboxEnabled || input.enterpriseGroupsLiveEnabled) && !schema.enterpriseGroups) {
    return c.json({ error: "migration_pending", message: "Apply migration 0375 before enabling Enterprise Groups." }, 503);
  }
  if ((input.externalPassbookEnabled || input.circleGracePolicyEnabled) && !schema.externalPassbooks) {
    return c.json({ error: "migration_pending", message: "Apply migration 0376 before enabling External Loan Passbooks or Circle grace policy." }, 503);
  }
  if (input.dailyCashbookEnabled && !schema.dailyCashbook) {
    return c.json({ error: "migration_pending", message: "Apply migration 0377 before enabling Daily Cashbook." }, 503);
  }
  if ((input.ussdSandboxEnabled || input.ussdLiveEnabled) && !schema.ussd) {
    return c.json({ error: "migration_pending", message: "Apply migration 0378 before enabling USSD." }, 503);
  }
  if ((input.groupsProEnabled || input.groupsProPaymentsEnabled) && !before.groupsProSchemaReady) {
    return c.json({ error: "migration_pending", message: "Apply migration 0380 before enabling Groups Pro or Groups Pro payments." }, 503);
  }
  if (input.ussdLiveEnabled && !process.env.CLARION_USSD_CALLBACK_SECRET) {
    return c.json({ error: "ussd_secret_missing", message: "Set CLARION_USSD_CALLBACK_SECRET before enabling Live USSD." }, 409);
  }
  if (input.ussdSmsReceiptsEnabled && !(await smsIsReal())) {
    return c.json({ error: "sms_credentials_missing", message: "Configure Africa's Talking or Twilio credentials before enabling USSD SMS receipts." }, 409);
  }

  const nextMin = input.groupSizeMin ?? before.groupSizeMin;
  const nextMax = input.groupSizeMax ?? before.groupSizeMax;
  if (nextMin > nextMax) {
    return c.json({ error: "invalid_range", message: "groupSizeMin must be less than or equal to groupSizeMax." }, 400);
  }

  type SettingKey = Parameters<typeof setSetting>[0];
  const updates: Array<[SettingKey, string]> = [];
  if (input.enterpriseGroupsSandboxEnabled !== undefined) updates.push(["clarion_enterprise_groups_sandbox_enabled", input.enterpriseGroupsSandboxEnabled ? "1" : "0"]);
  if (input.enterpriseGroupsLiveEnabled !== undefined) updates.push(["clarion_enterprise_groups_live_enabled", input.enterpriseGroupsLiveEnabled ? "1" : "0"]);
  if (input.groupSizeMin !== undefined) updates.push(["clarion_enterprise_group_size_min", String(input.groupSizeMin)]);
  if (input.groupSizeMax !== undefined) updates.push(["clarion_enterprise_group_size_max", String(input.groupSizeMax)]);
  if (input.maxPerHousehold !== undefined) updates.push(["clarion_enterprise_max_per_household", String(input.maxPerHousehold)]);
  if (input.quotaTargets !== undefined) updates.push(["clarion_enterprise_quota_targets_json", JSON.stringify(input.quotaTargets)]);
  if (input.sectors !== undefined) updates.push(["clarion_enterprise_sectors_json", JSON.stringify(input.sectors)]);
  if (input.externalPassbookEnabled !== undefined) updates.push(["clarion_external_passbook_enabled", input.externalPassbookEnabled ? "1" : "0"]);
  if (input.passbookPresets !== undefined) updates.push(["clarion_external_passbook_presets_json", JSON.stringify(input.passbookPresets)]);
  if (input.dailyCashbookEnabled !== undefined) updates.push(["clarion_daily_cashbook_enabled", input.dailyCashbookEnabled ? "1" : "0"]);
  if (input.circleGracePolicyEnabled !== undefined) updates.push(["clarion_circle_grace_policy_enabled", input.circleGracePolicyEnabled ? "1" : "0"]);
  if (input.ussdSandboxEnabled !== undefined) updates.push(["clarion_ussd_sandbox_enabled", input.ussdSandboxEnabled ? "1" : "0"]);
  if (input.ussdLiveEnabled !== undefined) updates.push(["clarion_circle_live_ussd_enabled", input.ussdLiveEnabled ? "1" : "0"]);
  if (input.ussdDialect !== undefined) updates.push(["clarion_ussd_dialect", input.ussdDialect]);
  if (input.ussdShortcode !== undefined) updates.push(["clarion_ussd_shortcode", input.ussdShortcode]);
  if (input.ussdSessionTtlSeconds !== undefined) updates.push(["clarion_ussd_session_ttl_seconds", String(input.ussdSessionTtlSeconds)]);
  if (input.ussdMaxScreenChars !== undefined) updates.push(["clarion_ussd_max_screen_chars", String(input.ussdMaxScreenChars)]);
  if (input.ussdPinMaxAttempts !== undefined) updates.push(["clarion_ussd_pin_max_attempts", String(input.ussdPinMaxAttempts)]);
  if (input.ussdPinLockoutMinutes !== undefined) updates.push(["clarion_ussd_pin_lockout_minutes", String(input.ussdPinLockoutMinutes)]);
  if (input.ussdPinRequired !== undefined) updates.push(["clarion_ussd_pin_required", input.ussdPinRequired ? "1" : "0"]);
  if (input.ussdLocales !== undefined) updates.push(["clarion_ussd_locales_json", JSON.stringify(input.ussdLocales)]);
  if (input.ussdSmsReceiptsEnabled !== undefined) updates.push(["clarion_ussd_sms_receipts_enabled", input.ussdSmsReceiptsEnabled ? "1" : "0"]);
  if (input.smsInboundEnabled !== undefined) updates.push(["clarion_sms_inbound_enabled", input.smsInboundEnabled ? "1" : "0"]);
  if (input.smsPinRequired !== undefined) updates.push(["clarion_sms_pin_required", input.smsPinRequired ? "1" : "0"]);
  if (input.smsFallbackOrder !== undefined) updates.push(["clarion_sms_fallback_order_json", JSON.stringify(input.smsFallbackOrder)]);
  if (input.smsKeywords !== undefined) updates.push(["clarion_sms_keywords_json", JSON.stringify(input.smsKeywords)]);
  if (input.groupsProEnabled !== undefined) updates.push(["clarion_groups_pro_enabled", input.groupsProEnabled ? "1" : "0"]);
  if (input.groupsProPaymentsEnabled !== undefined) updates.push(["clarion_groups_pro_payments_enabled", input.groupsProPaymentsEnabled ? "1" : "0"]);
  if (input.groupsProMonthlyFeeUgx !== undefined) updates.push(["clarion_groups_pro_monthly_fee_ugx", String(input.groupsProMonthlyFeeUgx)]);
  if (input.groupsProAnnualFeeUgx !== undefined) updates.push(["clarion_groups_pro_annual_fee_ugx", String(input.groupsProAnnualFeeUgx)]);
  if (input.groupsProTrialDays !== undefined) updates.push(["clarion_groups_pro_trial_days", String(input.groupsProTrialDays)]);
  if (input.groupOwnedCirclesEnabled !== undefined) updates.push(["clarion_group_owned_circles_enabled", input.groupOwnedCirclesEnabled ? "1" : "0"]);

  for (const [k, v] of updates) {
    await setSetting(k, v);
  }

  const after = await getEnterpriseConfig();
  await logActivity({
    actor: c.get("user"),
    action: "clarion_enterprise_config_updated",
    summary: `Updated Clarion Enterprise / USSD settings (${updates.map(([k]) => k).join(", ")})`,
    before,
    after,
  });

  return c.json(after);
});
