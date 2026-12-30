import { getPlatformEnvironment, getSetting, type PlatformEnvironment } from "../lib/settings.js";
import { hasTable, tablesExist } from "../lib/schema.js";
import { configuredSmsProvider, smsIsReal } from "../lib/sms-gateway.js";

export type UssdDialect = "africas_talking" | "freeflow";
export type InterestMode = "simple_prorated_days" | "simple_annual_fixed" | "flat_one_time";

export interface PassbookPreset {
  id: string;
  label: string;
  principalUgx: number;
  annualInterestBps: number;
  tenorDays: number;
  graceDays: number;
  installmentCount: number;
  interestMode: InterestMode;
}

export interface QuotaTargets {
  women: number;
  youth: number;
  general: number;
  pwd: number;
  older_person: number;
}

export interface EnterpriseConfig {
  environment: PlatformEnvironment;
  schema: {
    enterpriseGroups: boolean;
    externalPassbooks: boolean;
    dailyCashbook: boolean;
    ussd: boolean;
  };
  enterpriseGroupsSandboxEnabled: boolean;
  enterpriseGroupsLiveEnabled: boolean;
  groupSizeMin: number;
  groupSizeMax: number;
  maxPerHousehold: number;
  quotaTargets: QuotaTargets;
  sectors: string[];
  externalPassbookEnabled: boolean;
  passbookPresets: PassbookPreset[];
  dailyCashbookEnabled: boolean;
  circleGracePolicyEnabled: boolean;
  ussdSandboxEnabled: boolean;
  ussdLiveEnabled: boolean;
  ussdDialect: UssdDialect;
  ussdShortcode: string;
  ussdSessionTtlSeconds: number;
  ussdMaxScreenChars: number;
  ussdPinMaxAttempts: number;
  ussdPinLockoutMinutes: number;
  ussdLocales: string[];
  ussdSmsReceiptsEnabled: boolean;
  ussdSecretPresent: boolean;
  smsProvider: "simulator" | "africas_talking" | "twilio";
  smsCredentialsPresent: boolean;
  smsInboundSchemaReady: boolean;
  smsInboundEnabled: boolean;
  ussdPinRequired: boolean;
  smsPinRequired: boolean;
  smsFallbackOrder: Array<"africas_talking" | "twilio" | "mtn_sms" | "httpsms">;
  smsKeywords: Record<string, string[]>;
  smsInboundSecretPresent: boolean;
  groupsProSchemaReady: boolean;
  groupsProEnabled: boolean;
  groupsProPaymentsEnabled: boolean;
  groupsProMonthlyFeeUgx: number;
  groupsProAnnualFeeUgx: number;
  groupsProTrialDays: number;
  groupOwnedCirclesEnabled: boolean;
}

const DEFAULT_QUOTAS: QuotaTargets = {
  women: 30,
  youth: 30,
  general: 20,
  pwd: 10,
  older_person: 10,
};

const DEFAULT_SECTORS = [
  "coffee",
  "dairy",
  "piggery",
  "poultry",
  "fruits",
  "fish",
  "food_crops",
  "value_add_trade",
  "urban_commerce",
];

const DEFAULT_PRESETS: PassbookPreset[] = [
  {
    id: "revolving_3yr",
    label: "3-Year Revolving (2-Yr Grace, 6% p.a.)",
    principalUgx: 1_000_000,
    annualInterestBps: 600,
    tenorDays: 1095,
    graceDays: 730,
    installmentCount: 12,
    interestMode: "simple_prorated_days",
  },
];

const DEFAULT_LOCALES = ["en", "lg", "nyn", "luo", "teo"];

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function clampInt(raw: string | null | undefined, fallback: number, min: number, max: number): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export async function getEnterpriseSchemaStatus() {
  const [enterpriseGroups, externalPassbooks, dailyCashbook, ussd] = await Promise.all([
    tablesExist([
      "clarion_circle_profiles",
      "clarion_group_enterprise_profiles",
      "clarion_group_member_inclusion_tags",
      "clarion_group_circle_links",
    ]),
    tablesExist([
      "clarion_external_loan_passbooks",
      "clarion_external_loan_entries",
      "clarion_external_loan_attestations",
      "clarion_circle_cycle_grace_policy",
    ]),
    hasTable("clarion_enterprise_cashbook_entries"),
    tablesExist([
      "clarion_ussd_credentials",
      "clarion_ussd_sessions",
      "clarion_ussd_steps",
      "clarion_circle_cash_member_confirmations",
    ]),
  ]);
  return { enterpriseGroups, externalPassbooks, dailyCashbook, ussd };
}

export async function getEnterpriseConfig(): Promise<EnterpriseConfig> {
  const [environment, schema, smsProvider, smsCredentialsPresent] = await Promise.all([
    getPlatformEnvironment(),
    getEnterpriseSchemaStatus(),
    configuredSmsProvider(),
    smsIsReal(),
  ]);

  const [
    enterpriseGroupsSandboxEnabled,
    enterpriseGroupsLiveEnabled,
    groupSizeMinRaw,
    groupSizeMaxRaw,
    maxPerHouseholdRaw,
    quotaTargetsRaw,
    sectorsRaw,
    externalPassbookEnabled,
    presetsRaw,
    dailyCashbookEnabled,
    circleGracePolicyEnabled,
    ussdSandboxEnabled,
    ussdLiveEnabled,
    dialectRaw,
    shortcodeRaw,
    ttlRaw,
    maxCharsRaw,
    pinMaxAttemptsRaw,
    pinLockoutRaw,
    ussdPinRequiredRaw,
    localesRaw,
    smsReceiptsRaw,
    smsInboundEnabledRaw,
    smsPinRequiredRaw,
    smsFallbackOrderRaw,
    smsKeywordsRaw,
    groupsProEnabledRaw,
    groupsProPaymentsEnabledRaw,
    groupsProMonthlyFeeRaw,
    groupsProAnnualFeeRaw,
    groupsProTrialDaysRaw,
    groupOwnedCirclesEnabledRaw,
  ] = await Promise.all([
    getSetting("clarion_enterprise_groups_sandbox_enabled"),
    getSetting("clarion_enterprise_groups_live_enabled"),
    getSetting("clarion_enterprise_group_size_min"),
    getSetting("clarion_enterprise_group_size_max"),
    getSetting("clarion_enterprise_max_per_household"),
    getSetting("clarion_enterprise_quota_targets_json"),
    getSetting("clarion_enterprise_sectors_json"),
    getSetting("clarion_external_passbook_enabled"),
    getSetting("clarion_external_passbook_presets_json"),
    getSetting("clarion_daily_cashbook_enabled"),
    getSetting("clarion_circle_grace_policy_enabled"),
    getSetting("clarion_ussd_sandbox_enabled"),
    getSetting("clarion_circle_live_ussd_enabled"),
    getSetting("clarion_ussd_dialect"),
    getSetting("clarion_ussd_shortcode"),
    getSetting("clarion_ussd_session_ttl_seconds"),
    getSetting("clarion_ussd_max_screen_chars"),
    getSetting("clarion_ussd_pin_max_attempts"),
    getSetting("clarion_ussd_pin_lockout_minutes"),
    getSetting("clarion_ussd_pin_required"),
    getSetting("clarion_ussd_locales_json"),
    getSetting("clarion_ussd_sms_receipts_enabled"),
    getSetting("clarion_sms_inbound_enabled"),
    getSetting("clarion_sms_pin_required"),
    getSetting("clarion_sms_fallback_order_json"),
    getSetting("clarion_sms_keywords_json"),
    getSetting("clarion_groups_pro_enabled"),
    getSetting("clarion_groups_pro_payments_enabled"),
    getSetting("clarion_groups_pro_monthly_fee_ugx"),
    getSetting("clarion_groups_pro_annual_fee_ugx"),
    getSetting("clarion_groups_pro_trial_days"),
    getSetting("clarion_group_owned_circles_enabled"),
  ]);

  const smsInboundSchemaReady = await hasTable("clarion_sms_inbound_log");
  const groupsProSchemaReady = await tablesExist([
    "clarion_group_tiers",
    "clarion_group_owned_circles",
    "clarion_group_pro_rule_acceptances",
  ]);
  const defaultOrder: Array<"africas_talking" | "twilio" | "mtn_sms" | "httpsms"> = [
    "africas_talking",
    "twilio",
    "mtn_sms",
    "httpsms",
  ];
  const parsedOrder = safeJson<unknown>(smsFallbackOrderRaw, defaultOrder);
  const validProviders = new Set(defaultOrder);
  const smsFallbackOrder = Array.isArray(parsedOrder)
    ? parsedOrder.filter((p): p is "africas_talking" | "twilio" | "mtn_sms" | "httpsms" =>
        typeof p === "string" && validProviders.has(p as never),
      )
    : defaultOrder;

  const defaultKeywords: Record<string, string[]> = {
    bal: ["BAL", "BALANCE", "PASSBOOK"],
    sale: ["SALE", "SOLD", "INCOME", "NTUNZE"],
    spend: ["SPEND", "EXP", "BUY"],
    home: ["HOME", "FAMILY", "AWAKA"],
    confirm: ["CONFIRM", "OK", "YES", "KAKASA"],
    dispute: ["DISPUTE", "NO", "WAKANYA"],
    save: ["SAVE", "TEREKA"],
    repay: ["REPAY", "PAY", "SASULA"],
    help: ["HELP", "INFO", "MENU"],
  };
  const smsKeywords = safeJson<Record<string, string[]>>(smsKeywordsRaw, defaultKeywords);

  const groupSizeMin = clampInt(groupSizeMinRaw, 10, 2, 500);
  const groupSizeMax = Math.max(groupSizeMin, clampInt(groupSizeMaxRaw, 30, 2, 500));
  const rawQuotas = safeJson<Partial<QuotaTargets>>(quotaTargetsRaw, DEFAULT_QUOTAS);
  const quotaTargets: QuotaTargets = {
    women: clampInt(String(rawQuotas.women ?? DEFAULT_QUOTAS.women), 30, 0, 100),
    youth: clampInt(String(rawQuotas.youth ?? DEFAULT_QUOTAS.youth), 30, 0, 100),
    general: clampInt(String(rawQuotas.general ?? DEFAULT_QUOTAS.general), 20, 0, 100),
    pwd: clampInt(String(rawQuotas.pwd ?? DEFAULT_QUOTAS.pwd), 10, 0, 100),
    older_person: clampInt(String(rawQuotas.older_person ?? DEFAULT_QUOTAS.older_person), 10, 0, 100),
  };

  const parsedSectors = safeJson<unknown>(sectorsRaw, DEFAULT_SECTORS);
  const sectors = Array.isArray(parsedSectors)
    ? parsedSectors.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim().toLowerCase())
    : DEFAULT_SECTORS;

  const parsedPresets = safeJson<unknown>(presetsRaw, DEFAULT_PRESETS);
  const passbookPresets = Array.isArray(parsedPresets) && parsedPresets.length > 0
    ? (parsedPresets as PassbookPreset[])
    : DEFAULT_PRESETS;

  const parsedLocales = safeJson<unknown>(localesRaw, DEFAULT_LOCALES);
  const ussdLocales = Array.isArray(parsedLocales)
    ? parsedLocales.filter((l): l is string => typeof l === "string" && /^[a-z]{2,3}$/.test(l))
    : DEFAULT_LOCALES;

  const ussdDialect: UssdDialect = dialectRaw === "freeflow" ? "freeflow" : "africas_talking";

  return {
    environment,
    schema,
    enterpriseGroupsSandboxEnabled: enterpriseGroupsSandboxEnabled === "1",
    enterpriseGroupsLiveEnabled: enterpriseGroupsLiveEnabled === "1",
    groupSizeMin,
    groupSizeMax,
    maxPerHousehold: clampInt(maxPerHouseholdRaw, 2, 1, 20),
    quotaTargets,
    sectors: sectors.length ? sectors : DEFAULT_SECTORS,
    externalPassbookEnabled: externalPassbookEnabled === "1",
    passbookPresets,
    dailyCashbookEnabled: dailyCashbookEnabled === "1",
    circleGracePolicyEnabled: circleGracePolicyEnabled === "1",
    ussdSandboxEnabled: ussdSandboxEnabled === "1",
    ussdLiveEnabled: ussdLiveEnabled === "1",
    ussdDialect,
    ussdShortcode: (shortcodeRaw ?? "").trim(),
    ussdSessionTtlSeconds: clampInt(ttlRaw, 120, 30, 300),
    ussdMaxScreenChars: clampInt(maxCharsRaw, 160, 120, 182),
    ussdPinMaxAttempts: clampInt(pinMaxAttemptsRaw, 5, 3, 10),
    ussdPinLockoutMinutes: clampInt(pinLockoutRaw, 30, 5, 1440),
    ussdPinRequired: ussdPinRequiredRaw !== "0",
    ussdLocales: ussdLocales.length ? ussdLocales : ["en"],
    ussdSmsReceiptsEnabled: smsReceiptsRaw === "1",
    ussdSecretPresent: Boolean(process.env.CLARION_USSD_CALLBACK_SECRET),
    smsProvider,
    smsCredentialsPresent,
    smsInboundSchemaReady,
    smsInboundEnabled: smsInboundEnabledRaw === "1",
    smsPinRequired: smsPinRequiredRaw !== "0",
    smsFallbackOrder: smsFallbackOrder.length ? smsFallbackOrder : defaultOrder,
    smsKeywords,
    smsInboundSecretPresent: Boolean(process.env.CLARION_SMS_INBOUND_SECRET || process.env.CLARION_USSD_CALLBACK_SECRET),
    groupsProSchemaReady,
    groupsProEnabled: groupsProEnabledRaw === "1",
    groupsProPaymentsEnabled: groupsProPaymentsEnabledRaw === "1",
    groupsProMonthlyFeeUgx: clampInt(groupsProMonthlyFeeRaw, 25000, 0, 10_000_000),
    groupsProAnnualFeeUgx: clampInt(groupsProAnnualFeeRaw, 240000, 0, 100_000_000),
    groupsProTrialDays: clampInt(groupsProTrialDaysRaw, 30, 0, 365),
    groupOwnedCirclesEnabled: groupOwnedCirclesEnabledRaw !== "0",
  };
}

export function isEnterpriseGroupsEnabled(cfg: EnterpriseConfig, env: PlatformEnvironment): boolean {
  if (!cfg.schema.enterpriseGroups) return false;
  return env === "sandbox" ? cfg.enterpriseGroupsSandboxEnabled : cfg.enterpriseGroupsLiveEnabled;
}
