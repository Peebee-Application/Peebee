import { db } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { hasTable } from "../lib/schema.js";

export interface CareFeatureFlags {
  care_appointments_enabled: boolean;
  care_clinical_intake_enabled: boolean;
  care_remote_consultations_enabled: boolean;
  care_prescriptions_enabled: boolean;
  care_pharmacy_fulfillment_enabled: boolean;
  care_insurance_enabled: boolean;
  care_clinical_payments_enabled: boolean;
  care_health_vault_enabled: boolean;
  care_home_nursing_enabled: boolean;
  care_sandbox_mode_enabled: boolean;
}

export const DEFAULT_CARE_FEATURE_FLAGS: CareFeatureFlags = {
  care_appointments_enabled: true,
  care_clinical_intake_enabled: false,
  care_remote_consultations_enabled: false,
  care_prescriptions_enabled: false,
  care_pharmacy_fulfillment_enabled: false,
  care_insurance_enabled: false,
  care_clinical_payments_enabled: false,
  care_health_vault_enabled: false,
  care_home_nursing_enabled: false,
  care_sandbox_mode_enabled: false,
};

export async function getCareFeatureFlags(): Promise<CareFeatureFlags> {
  try {
    if (!(await hasTable("settings"))) {
      return { ...DEFAULT_CARE_FEATURE_FLAGS };
    }
    const res = await db.execute({
      sql: `SELECT value FROM settings WHERE key = 'care_feature_flags' LIMIT 1`,
      args: [],
    });
    if (!res.rows.length || !res.rows[0]?.value) {
      return { ...DEFAULT_CARE_FEATURE_FLAGS };
    }
    const parsed = JSON.parse(String(res.rows[0].value)) as Partial<CareFeatureFlags>;
    return {
      ...DEFAULT_CARE_FEATURE_FLAGS,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_CARE_FEATURE_FLAGS };
  }
}

export async function isCareFeatureEnabled(
  flag: keyof CareFeatureFlags,
  options?: { isSandbox?: boolean }
): Promise<{ allowed: boolean; reason?: string }> {
  // Isolated Practice Mode uses fictional prac_* accounts and data — all Care
  // features are active for interactive testing without affecting Live gates.
  if (inPractice()) {
    return { allowed: true };
  }
  const flags = await getCareFeatureFlags();
  if (flags[flag]) {
    return { allowed: true };
  }
  if (options?.isSandbox && flags.care_sandbox_mode_enabled) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Feature '${flag}' is currently disabled in production pending regulatory and operational approval.`,
  };
}
