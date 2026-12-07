import { FIX_MAX_QUOTES_DEFAULT, FIX_QUOTE_WINDOW_DEFAULT, parseFixTrades, type FixTrade } from "@peebee/shared";
import { getSetting, setSetting } from "../lib/settings.js";

/**
 * Peebee Work is controlled from Admin: which kinds of work are open, how they
 * are priced and matched, who can provide them, and every limit and window.
 * Nothing here is a constant in the code beyond structural safety rails.
 */

export const WORK_SERVICE_TYPES = ["clean", "fix", "laundry"] as const;
export const WORK_PRICING_MODES = ["fixed", "quote"] as const;
export const WORK_MATCHING_MODES = ["broadcast", "customer_picks", "admin_assigns"] as const;
export const WORK_PROVIDER_KINDS = ["individual", "company"] as const;

export type WorkServiceType = (typeof WORK_SERVICE_TYPES)[number];
export type WorkPricingMode = (typeof WORK_PRICING_MODES)[number];
export type WorkMatchingMode = (typeof WORK_MATCHING_MODES)[number];
export type WorkProviderKind = (typeof WORK_PROVIDER_KINDS)[number];

export type WorkSettings = {
  enabled: boolean;
  /** Kinds of work customers can book right now. */
  serviceTypes: WorkServiceType[];
  /** Whether fixed-price and quote-after-inspection jobs are allowed. */
  pricingModes: WorkPricingMode[];
  /** How jobs reach providers. If several are on, the customer chooses; otherwise the default applies. */
  matchingModes: WorkMatchingMode[];
  defaultMatching: WorkMatchingMode;
  /** Who may register as a provider. */
  providerKinds: WorkProviderKind[];
  /** Peebee's share of each job, in percent. A service can override it. */
  commissionPercent: number;
  /** Providers must be approved by staff before they receive jobs. */
  requireApproval: boolean;
  /** How long an unclaimed job stays open before it expires and is refunded. */
  offerWindowMinutes: number;
  radiusKm: number;
  /** Most providers pinged about one job. */
  maxNotified: number;
  /** Earliest a booking can be scheduled, and how far ahead. */
  minLeadMinutes: number;
  maxAdvanceDays: number;
  quoteValidHours: number;
  maxQuoteUgx: number;
  /** Customer may cancel free for this long after a provider is assigned; later cancellations pay the provider a fee. */
  freeCancelMinutes: number;
  lateCancelFeePercent: number;
  /** A finished job pays out by itself after this long if the customer says nothing.
   *  If the dispute window is longer, payout waits until that window ends too. The customer can confirm earlier. */
  autoConfirmHours: number;
  /** How long after completion the customer can still raise a problem. Payment is not released automatically until this and the auto-confirm wait have both passed. */
  disputeWindowHours: number;
  /** Most jobs one customer can book per hour. */
  jobsPerHour: number;
  /** When a provider cancels after taking a job, offer it to others instead of refunding the customer. */
  rematchOnProviderCancel: boolean;
  /** Most times one job can go back to other providers before it is refunded instead. */
  maxRematches: number;
  /** Customers and providers can attach photos to a job. */
  photosEnabled: boolean;
  maxPhotosPerJob: number;
  /** Largest single photo, in kilobytes. */
  maxPhotoKb: number;
  /** Customer and provider can message each other about a job. */
  chatEnabled: boolean;
  /** Customer can see where the provider is while the job is on. */
  trackingEnabled: boolean;
  /** Record where providers are during a job and flag cancellations that follow a long stay at the address. */
  onsiteCheckEnabled: boolean;
  /** How close to the job address counts as "on site", in metres. */
  onsiteRadiusM: number;
  /** Minutes on site before a cancellation is flagged. */
  onsiteMinMinutes: number;
  /** What a flag does: "flag" puts it in the review queue; "suspend" also suspends the provider until admin reviews it. */
  onsiteAction: "flag" | "suspend";
  /** Also flag a cancellation when the provider held the job that long without ever sharing a location. */
  onsiteFlagNoLocation: boolean;
  /** With on-site checks on, a provider can only start a job after sharing their location (a fresh fix from the last few minutes). */
  onsiteRequireLocation: boolean;
  /** Suspend a provider automatically once they have this many open or upheld flags inside the window. 0 turns it off. */
  onsiteSuspendAfterFlags: number;
  onsiteWindowDays: number;
  /** Location trails are deleted after this many days. */
  locationRetentionDays: number;
  /** Quick scheduling choices: this many minutes from now (up to 4, each 5-4320). */
  scheduleQuickMinutes: number[];
  /** A "Tomorrow" choice at scheduleTomorrowTime (HH:MM, the customer's local time). */
  scheduleTomorrowEnabled: boolean;
  scheduleTomorrowTime: string;
  /** How long a posted Fix job stays open for quotes. Nothing is held until the customer picks one. */
  fixQuoteWindowMinutes: number;
  /** Most quotes collected on one Fix job. */
  fixMaxQuotes: number;
  /** Trades, chip questions, and the photo and voice prompts on the Fix flow. */
  fixTrades: FixTrade[];
  /** The pro must enter the customer's finish code to mark a Fix job done. */
  fixFinishCodeRequired: boolean;
  /** Wrong finish codes allowed before the job locks. */
  fixFinishCodeAttempts: number;
  /** How long a locked finish code stays locked, in minutes. */
  fixFinishCodeLockMinutes: number;
  /** After the quote window, how long the customer still has to pick a quote. */
  fixSelectionDeadlineMinutes: number;
  /** Lowest quote a pro may send on a Fix job, in whole UGX. */
  fixMinQuoteUgx: number;
  /** Minutes after the stated ETA before a missing pro is a no-show. */
  fixNoShowGraceMinutes: number;
  /** Fallback ETA when a pro does not name one: minutes per kilometre, with a minimum. */
  fixEtaMinutesPerKm: number;
  fixEtaMinMinutes: number;
  /** Largest voice note, and how long a recording may run. */
  fixVoiceMaxKb: number;
  fixVoiceMaxSeconds: number;
  /** Job boosting, customer express bonuses, call-out guarantee, care reminders, and Clean utility fees. */
  boostEnabled: boolean;
  boostPriorityFeeUgx: number;
  boostWideInviteFeeUgx: number;
  boostWideRadiusMultiplier: number;
  boostAutoInviteCount: number;
  urgentBonusOptionsUgx: number[];
  urgentBonusCommissionPercent: number;
  calloutGuaranteeEnabled: boolean;
  careRemindersEnabled: boolean;
  cleanWaterFeeUgx: number;
  cleanPowerFeeUgx: number;
  cleanHaulAwayFeeUgx: number;
  /** Max distinct service categories an individual provider may select (companies are unrestricted). */
  individualMaxCategories: number;
  /** When on, API registration requires ID verification details and at least one working zone. */
  providerRequireVerification: boolean;
};

/**
 * Payment stays held until the customer confirms, or until both waits have passed.
 * Auto-confirm never closes the dispute window early: it releases at the later of the two.
 * The customer can still confirm and release before that.
 */
export function payoutReleaseHours(settings: { autoConfirmHours: number; disputeWindowHours: number }): number {
  return Math.max(settings.autoConfirmHours, settings.disputeWindowHours);
}

/** Distance fallback when a quote has no ETA of its own. */
export function fallbackEtaMinutes(distanceKm: number, settings: { fixEtaMinutesPerKm: number; fixEtaMinMinutes: number }): number {
  return Math.max(settings.fixEtaMinMinutes, Math.round(distanceKm * settings.fixEtaMinutesPerKm));
}

function list<T extends string>(raw: string | undefined, allowed: readonly T[]): T[] {
  const wanted = new Set((raw ?? "").split(",").map((v) => v.trim()));
  return allowed.filter((v) => wanted.has(v));
}

const int = (raw: string | undefined, fallback: number, min: number, max: number) => {
  const n = Number(raw);
  return Number.isFinite(n) && raw !== undefined && raw !== "" ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
};

const float = (raw: string | undefined, fallback: number, min: number, max: number) => {
  const n = Number(raw);
  return Number.isFinite(n) && raw !== undefined && raw !== "" ? Math.max(min, Math.min(max, Math.round(n * 10) / 10)) : fallback;
};

function bonusOptions(raw: string | undefined): number[] {
  if (raw === undefined) return [10_000, 20_000, 35_000];
  const vals = raw.split(",").map((v) => Number(v.trim())).filter((n) => Number.isInteger(n) && n >= 1000 && n <= 1_000_000);
  return [...new Set(vals)].sort((a, b) => a - b).slice(0, 5);
}

/** "60,180" -> [60, 180]: whole minutes 5-4320 (72 hours), no repeats, at most four, ascending. Unset falls back to 1 and 3 hours; an empty list means none. */
function quickMinutes(raw: string | undefined): number[] {
  if (raw === undefined) return [60, 180];
  const mins = raw.split(",").map((h) => Number(h.trim())).filter((m) => Number.isInteger(m) && m >= 5 && m <= 4320);
  return [...new Set(mins)].sort((a, b) => a - b).slice(0, 4);
}

export async function getWorkSettings(): Promise<WorkSettings> {
  const keys = [
    "work_enabled", "work_service_types", "work_pricing_modes", "work_matching_modes", "work_default_matching", "work_provider_kinds",
    "work_commission_percent", "work_require_approval", "work_offer_window_minutes", "work_radius_km", "work_max_notified",
    "work_min_lead_minutes", "work_max_advance_days", "work_quote_valid_hours", "work_max_quote_ugx", "work_free_cancel_minutes",
    "work_late_cancel_fee_percent", "work_auto_confirm_hours", "work_dispute_window_hours", "work_jobs_per_hour",
    "work_rematch_on_provider_cancel", "work_max_rematches", "work_photos_enabled", "work_max_photos_per_job", "work_max_photo_kb",
    "work_chat_enabled", "work_tracking_enabled",
    "work_onsite_check_enabled", "work_onsite_radius_m", "work_onsite_min_minutes", "work_onsite_action", "work_onsite_flag_no_location", "work_onsite_require_location",
    "work_onsite_suspend_after_flags", "work_onsite_window_days", "work_location_retention_days",
    "work_schedule_quick_minutes", "work_schedule_tomorrow_enabled", "work_schedule_tomorrow_time",
    "work_fix_quote_window_minutes", "work_fix_max_quotes", "work_fix_trades",
    "work_fix_finish_code_required", "work_fix_finish_code_attempts", "work_fix_finish_code_lock_minutes",
    "work_fix_selection_deadline_minutes", "work_fix_min_quote_ugx", "work_fix_no_show_grace_minutes",
    "work_fix_eta_minutes_per_km", "work_fix_eta_min_minutes", "work_fix_voice_max_kb", "work_fix_voice_max_seconds",
    "work_boost_enabled", "work_boost_priority_ugx", "work_boost_wide_ugx", "work_boost_radius_multiplier", "work_boost_auto_invite_count",
    "work_urgent_bonus_options_ugx", "work_urgent_bonus_commission_percent", "work_callout_guarantee_enabled", "work_care_reminders_enabled",
    "work_clean_water_fee_ugx", "work_clean_power_fee_ugx", "work_clean_haul_away_fee_ugx",
    "work_individual_max_categories", "work_provider_require_verification",
  ] as const;
  const v = Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await getSetting(k)]))) as Record<(typeof keys)[number], string>;
  const matchingModes = list(v.work_matching_modes, WORK_MATCHING_MODES);
  const defaultMatching = (WORK_MATCHING_MODES as readonly string[]).includes(v.work_default_matching) ? (v.work_default_matching as WorkMatchingMode) : "broadcast";
  return {
    enabled: v.work_enabled !== "0",
    serviceTypes: list(v.work_service_types, WORK_SERVICE_TYPES),
    pricingModes: list(v.work_pricing_modes, WORK_PRICING_MODES),
    matchingModes,
    // The default is always one that is switched on.
    defaultMatching: matchingModes.includes(defaultMatching) ? defaultMatching : (matchingModes[0] ?? "broadcast"),
    providerKinds: list(v.work_provider_kinds, WORK_PROVIDER_KINDS),
    commissionPercent: int(v.work_commission_percent, 15, 0, 60),
    requireApproval: v.work_require_approval !== "0",
    offerWindowMinutes: int(v.work_offer_window_minutes, 60, 5, 7 * 24 * 60),
    radiusKm: int(v.work_radius_km, 15, 1, 200),
    maxNotified: int(v.work_max_notified, 20, 1, 200),
    minLeadMinutes: int(v.work_min_lead_minutes, 30, 0, 7 * 24 * 60),
    maxAdvanceDays: int(v.work_max_advance_days, 30, 1, 365),
    quoteValidHours: int(v.work_quote_valid_hours, 24, 1, 24 * 14),
    maxQuoteUgx: int(v.work_max_quote_ugx, 5_000_000, 1000, 1_000_000_000),
    freeCancelMinutes: int(v.work_free_cancel_minutes, 10, 0, 24 * 60),
    lateCancelFeePercent: int(v.work_late_cancel_fee_percent, 20, 0, 100),
    autoConfirmHours: int(v.work_auto_confirm_hours, 24, 1, 24 * 14),
    disputeWindowHours: int(v.work_dispute_window_hours, 48, 1, 24 * 30),
    jobsPerHour: int(v.work_jobs_per_hour, 6, 1, 100),
    rematchOnProviderCancel: v.work_rematch_on_provider_cancel !== "0",
    maxRematches: int(v.work_max_rematches, 2, 0, 10),
    photosEnabled: v.work_photos_enabled !== "0",
    maxPhotosPerJob: int(v.work_max_photos_per_job, 8, 1, 30),
    maxPhotoKb: int(v.work_max_photo_kb, 4096, 100, 10240),
    chatEnabled: v.work_chat_enabled !== "0",
    trackingEnabled: v.work_tracking_enabled !== "0",
    onsiteCheckEnabled: v.work_onsite_check_enabled === "1",
    onsiteRadiusM: int(v.work_onsite_radius_m, 150, 20, 2000),
    onsiteMinMinutes: int(v.work_onsite_min_minutes, 20, 1, 24 * 60),
    onsiteAction: v.work_onsite_action === "suspend" ? "suspend" : "flag",
    onsiteFlagNoLocation: v.work_onsite_flag_no_location !== "0",
    onsiteRequireLocation: v.work_onsite_require_location !== "0",
    onsiteSuspendAfterFlags: int(v.work_onsite_suspend_after_flags, 0, 0, 50),
    onsiteWindowDays: int(v.work_onsite_window_days, 30, 1, 365),
    locationRetentionDays: int(v.work_location_retention_days, 30, 1, 365),
    scheduleQuickMinutes: quickMinutes(v.work_schedule_quick_minutes),
    scheduleTomorrowEnabled: v.work_schedule_tomorrow_enabled !== "0",
    scheduleTomorrowTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(v.work_schedule_tomorrow_time ?? "") ? v.work_schedule_tomorrow_time : "09:00",
    fixQuoteWindowMinutes: int(v.work_fix_quote_window_minutes, FIX_QUOTE_WINDOW_DEFAULT, 5, 180),
    fixMaxQuotes: int(v.work_fix_max_quotes, FIX_MAX_QUOTES_DEFAULT, 1, 20),
    fixTrades: parseFixTrades(safeJson(v.work_fix_trades)),
    fixFinishCodeRequired: v.work_fix_finish_code_required !== "0",
    fixFinishCodeAttempts: int(v.work_fix_finish_code_attempts, 5, 3, 20),
    fixFinishCodeLockMinutes: int(v.work_fix_finish_code_lock_minutes, 15, 1, 1440),
    fixSelectionDeadlineMinutes: int(v.work_fix_selection_deadline_minutes, 60, 5, 1440),
    fixMinQuoteUgx: int(v.work_fix_min_quote_ugx, 5000, 1, 1_000_000_000),
    fixNoShowGraceMinutes: int(v.work_fix_no_show_grace_minutes, 15, 0, 180),
    fixEtaMinutesPerKm: int(v.work_fix_eta_minutes_per_km, 4, 1, 30),
    fixEtaMinMinutes: int(v.work_fix_eta_min_minutes, 10, 1, 180),
    fixVoiceMaxKb: int(v.work_fix_voice_max_kb, 8192, 100, 20480),
    fixVoiceMaxSeconds: int(v.work_fix_voice_max_seconds, 60, 5, 300),
    boostEnabled: v.work_boost_enabled !== "0",
    boostPriorityFeeUgx: int(v.work_boost_priority_ugx, 5_000, 0, 1_000_000),
    boostWideInviteFeeUgx: int(v.work_boost_wide_ugx, 10_000, 0, 1_000_000),
    boostWideRadiusMultiplier: float(v.work_boost_radius_multiplier, 2, 1, 5),
    boostAutoInviteCount: int(v.work_boost_auto_invite_count, 5, 1, 30),
    urgentBonusOptionsUgx: bonusOptions(v.work_urgent_bonus_options_ugx),
    urgentBonusCommissionPercent: int(v.work_urgent_bonus_commission_percent, 0, 0, 60),
    calloutGuaranteeEnabled: v.work_callout_guarantee_enabled !== "0",
    careRemindersEnabled: v.work_care_reminders_enabled !== "0",
    cleanWaterFeeUgx: int(v.work_clean_water_fee_ugx, 15_000, 0, 500_000),
    cleanPowerFeeUgx: int(v.work_clean_power_fee_ugx, 15_000, 0, 500_000),
    cleanHaulAwayFeeUgx: int(v.work_clean_haul_away_fee_ugx, 25_000, 0, 500_000),
    individualMaxCategories: int(v.work_individual_max_categories, 3, 1, 10),
    providerRequireVerification: v.work_provider_require_verification === "1",
  };
}

function safeJson(raw: string | undefined): unknown {
  if (!raw) return undefined;
  try { return JSON.parse(raw); } catch { return undefined; }
}

export async function setWorkSettings(next: Partial<WorkSettings>): Promise<void> {
  const writes: Promise<void>[] = [];
  const put = (key: Parameters<typeof setSetting>[0], value: string) => writes.push(setSetting(key, value));
  if (next.enabled != null) put("work_enabled", next.enabled ? "1" : "0");
  if (next.serviceTypes) put("work_service_types", next.serviceTypes.join(","));
  if (next.pricingModes) put("work_pricing_modes", next.pricingModes.join(","));
  if (next.matchingModes) put("work_matching_modes", next.matchingModes.join(","));
  if (next.defaultMatching) put("work_default_matching", next.defaultMatching);
  if (next.providerKinds) put("work_provider_kinds", next.providerKinds.join(","));
  if (next.commissionPercent != null) put("work_commission_percent", String(next.commissionPercent));
  if (next.requireApproval != null) put("work_require_approval", next.requireApproval ? "1" : "0");
  if (next.offerWindowMinutes != null) put("work_offer_window_minutes", String(next.offerWindowMinutes));
  if (next.radiusKm != null) put("work_radius_km", String(next.radiusKm));
  if (next.maxNotified != null) put("work_max_notified", String(next.maxNotified));
  if (next.minLeadMinutes != null) put("work_min_lead_minutes", String(next.minLeadMinutes));
  if (next.maxAdvanceDays != null) put("work_max_advance_days", String(next.maxAdvanceDays));
  if (next.quoteValidHours != null) put("work_quote_valid_hours", String(next.quoteValidHours));
  if (next.maxQuoteUgx != null) put("work_max_quote_ugx", String(next.maxQuoteUgx));
  if (next.freeCancelMinutes != null) put("work_free_cancel_minutes", String(next.freeCancelMinutes));
  if (next.lateCancelFeePercent != null) put("work_late_cancel_fee_percent", String(next.lateCancelFeePercent));
  if (next.autoConfirmHours != null) put("work_auto_confirm_hours", String(next.autoConfirmHours));
  if (next.disputeWindowHours != null) put("work_dispute_window_hours", String(next.disputeWindowHours));
  if (next.jobsPerHour != null) put("work_jobs_per_hour", String(next.jobsPerHour));
  if (next.rematchOnProviderCancel != null) put("work_rematch_on_provider_cancel", next.rematchOnProviderCancel ? "1" : "0");
  if (next.maxRematches != null) put("work_max_rematches", String(next.maxRematches));
  if (next.photosEnabled != null) put("work_photos_enabled", next.photosEnabled ? "1" : "0");
  if (next.maxPhotosPerJob != null) put("work_max_photos_per_job", String(next.maxPhotosPerJob));
  if (next.maxPhotoKb != null) put("work_max_photo_kb", String(next.maxPhotoKb));
  if (next.chatEnabled != null) put("work_chat_enabled", next.chatEnabled ? "1" : "0");
  if (next.trackingEnabled != null) put("work_tracking_enabled", next.trackingEnabled ? "1" : "0");
  if (next.onsiteCheckEnabled != null) put("work_onsite_check_enabled", next.onsiteCheckEnabled ? "1" : "0");
  if (next.onsiteRadiusM != null) put("work_onsite_radius_m", String(next.onsiteRadiusM));
  if (next.onsiteMinMinutes != null) put("work_onsite_min_minutes", String(next.onsiteMinMinutes));
  if (next.onsiteAction) put("work_onsite_action", next.onsiteAction);
  if (next.onsiteFlagNoLocation != null) put("work_onsite_flag_no_location", next.onsiteFlagNoLocation ? "1" : "0");
  if (next.onsiteRequireLocation != null) put("work_onsite_require_location", next.onsiteRequireLocation ? "1" : "0");
  if (next.onsiteSuspendAfterFlags != null) put("work_onsite_suspend_after_flags", String(next.onsiteSuspendAfterFlags));
  if (next.onsiteWindowDays != null) put("work_onsite_window_days", String(next.onsiteWindowDays));
  if (next.locationRetentionDays != null) put("work_location_retention_days", String(next.locationRetentionDays));
  if (next.scheduleQuickMinutes) put("work_schedule_quick_minutes", next.scheduleQuickMinutes.join(","));
  if (next.scheduleTomorrowEnabled != null) put("work_schedule_tomorrow_enabled", next.scheduleTomorrowEnabled ? "1" : "0");
  if (next.scheduleTomorrowTime) put("work_schedule_tomorrow_time", next.scheduleTomorrowTime);
  if (next.fixQuoteWindowMinutes != null) put("work_fix_quote_window_minutes", String(next.fixQuoteWindowMinutes));
  if (next.fixMaxQuotes != null) put("work_fix_max_quotes", String(next.fixMaxQuotes));
  if (next.fixTrades) put("work_fix_trades", JSON.stringify(parseFixTrades(next.fixTrades)));
  if (next.fixFinishCodeRequired != null) put("work_fix_finish_code_required", next.fixFinishCodeRequired ? "1" : "0");
  if (next.fixFinishCodeAttempts != null) put("work_fix_finish_code_attempts", String(next.fixFinishCodeAttempts));
  if (next.fixFinishCodeLockMinutes != null) put("work_fix_finish_code_lock_minutes", String(next.fixFinishCodeLockMinutes));
  if (next.fixSelectionDeadlineMinutes != null) put("work_fix_selection_deadline_minutes", String(next.fixSelectionDeadlineMinutes));
  if (next.fixMinQuoteUgx != null) put("work_fix_min_quote_ugx", String(next.fixMinQuoteUgx));
  if (next.fixNoShowGraceMinutes != null) put("work_fix_no_show_grace_minutes", String(next.fixNoShowGraceMinutes));
  if (next.fixEtaMinutesPerKm != null) put("work_fix_eta_minutes_per_km", String(next.fixEtaMinutesPerKm));
  if (next.fixEtaMinMinutes != null) put("work_fix_eta_min_minutes", String(next.fixEtaMinMinutes));
  if (next.fixVoiceMaxKb != null) put("work_fix_voice_max_kb", String(next.fixVoiceMaxKb));
  if (next.fixVoiceMaxSeconds != null) put("work_fix_voice_max_seconds", String(next.fixVoiceMaxSeconds));
  if (next.boostEnabled != null) put("work_boost_enabled", next.boostEnabled ? "1" : "0");
  if (next.boostPriorityFeeUgx != null) put("work_boost_priority_ugx", String(next.boostPriorityFeeUgx));
  if (next.boostWideInviteFeeUgx != null) put("work_boost_wide_ugx", String(next.boostWideInviteFeeUgx));
  if (next.boostWideRadiusMultiplier != null) put("work_boost_radius_multiplier", String(next.boostWideRadiusMultiplier));
  if (next.boostAutoInviteCount != null) put("work_boost_auto_invite_count", String(next.boostAutoInviteCount));
  if (next.urgentBonusOptionsUgx) put("work_urgent_bonus_options_ugx", next.urgentBonusOptionsUgx.join(","));
  if (next.urgentBonusCommissionPercent != null) put("work_urgent_bonus_commission_percent", String(next.urgentBonusCommissionPercent));
  if (next.calloutGuaranteeEnabled != null) put("work_callout_guarantee_enabled", next.calloutGuaranteeEnabled ? "1" : "0");
  if (next.careRemindersEnabled != null) put("work_care_reminders_enabled", next.careRemindersEnabled ? "1" : "0");
  if (next.cleanWaterFeeUgx != null) put("work_clean_water_fee_ugx", String(next.cleanWaterFeeUgx));
  if (next.cleanPowerFeeUgx != null) put("work_clean_power_fee_ugx", String(next.cleanPowerFeeUgx));
  if (next.cleanHaulAwayFeeUgx != null) put("work_clean_haul_away_fee_ugx", String(next.cleanHaulAwayFeeUgx));
  if (next.individualMaxCategories != null) put("work_individual_max_categories", String(next.individualMaxCategories));
  if (next.providerRequireVerification != null) put("work_provider_require_verification", next.providerRequireVerification ? "1" : "0");
  await Promise.all(writes);
}
