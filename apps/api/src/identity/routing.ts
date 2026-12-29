/**
 * Admin-controlled per-capability routing & KYC trust-tier policy for the
 * unified Peebee Identity Platform (stored under `identity_platform_v2` in
 * the `settings` table).
 *
 * Allows super-admins to switch active verification APIs independently per
 * capability (e.g. Laboremus + Smile ID now, Veriff kept toggleable, and
 * NITA-U UGHub + Direct MTN/Airtel switched on later with zero code deploys).
 */

import { z } from "zod";
import { db } from "../db/client.js";
import { getRawSetting, setRawSetting } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import type { World } from "./policy.js";

export const identityPlatformKey = "identity_platform_v2";

export const ninProviderEnum = z.enum(["mock", "laboremus", "smile_id", "nita_ughub"]);
export const phoneKycProviderEnum = z.enum(["mock", "laboremus", "telco_direct"]);
export const simSwapProviderEnum = z.enum(["off", "mock", "telco_direct"]);
export const tinProviderEnum = z.enum(["mock", "laboremus", "nita_ughub"]);
export const kybProviderEnum = z.enum(["mock", "laboremus", "nita_ughub"]);
export const documentProviderEnum = z.enum(["mock", "smile_id", "veriff"]);
export const ongoingLivenessProviderEnum = z.enum(["off", "aws_rekognition", "smile_id"]);
export const faceDedupProviderEnum = z.enum(["off", "smile_id"]);

export const identityPlatformPolicySchema = z
  .object({
    enabled: z.boolean().default(false),
    sandboxUseMock: z.boolean().default(true),

    // Per-capability primary providers (Admin-switchable)
    ninProvider: ninProviderEnum.default("laboremus"),
    ninFallbackProvider: z.enum(["none", "smile_id", "laboremus"]).default("smile_id"),
    phoneKycProvider: phoneKycProviderEnum.default("laboremus"),
    simSwapProvider: simSwapProviderEnum.default("off"),
    tinProvider: tinProviderEnum.default("laboremus"),
    kybProvider: kybProviderEnum.default("laboremus"),
    documentProvider: documentProviderEnum.default("smile_id"),
    ongoingLivenessProvider: ongoingLivenessProviderEnum.default("aws_rekognition"),
    faceDedupProvider: faceDedupProviderEnum.default("smile_id"),

    // Shadow-mode canary percentage (0-100) for validating NITA-U UGHub / Direct Telco
    // alongside Laboremus before flipping the primary toggle live.
    shadowInstitutionalPercent: z.number().int().min(0).max(100).default(0),

    // Cross-app biometric Passkeys & Wallet/Profile step-up
    crossAppPasskeys: z.boolean().default(false),
    passkeyWalletStepUp: z.boolean().default(true),
    passkeyProfileStepUp: z.boolean().default(true),
    livenessRecoveryRequired: z.boolean().default(true),

    // Matching & fraud thresholds
    simNameMatchMinScore: z.number().min(50).max(100).default(80),
    simSwapCooldownHours: z.number().int().min(0).max(720).default(72),

    // KYC tier daily wallet limits (UGX, 0 = unlimited)
    tier0WalletDailyLimitUgx: z.number().int().nonnegative().default(100_000),
    tier1WalletDailyLimitUgx: z.number().int().nonnegative().default(1_000_000),
    tier2WalletDailyLimitUgx: z.number().int().nonnegative().default(10_000_000),
    tier3WalletDailyLimitUgx: z.number().int().nonnegative().default(0),
  })
  .strict();

export type IdentityPlatformPolicy = z.infer<typeof identityPlatformPolicySchema>;

export async function getIdentityPlatformPolicy(): Promise<IdentityPlatformPolicy> {
  const raw = await getRawSetting(identityPlatformKey);
  if (!raw) return identityPlatformPolicySchema.parse({});
  try {
    return identityPlatformPolicySchema.parse(JSON.parse(raw));
  } catch {
    return identityPlatformPolicySchema.parse({});
  }
}

export async function saveIdentityPlatformPolicy(policy: IdentityPlatformPolicy): Promise<void> {
  await setRawSetting(identityPlatformKey, JSON.stringify(policy));
}

export async function identityPlatformReady(): Promise<boolean> {
  return (
    (await hasTable("identity_credentials")) &&
    (await hasTable("identity_verifications")) &&
    (await hasTable("user_kyc_profiles"))
  );
}

/**
 * Compute and persist a user's materialized KYC tier (0-3) from their verified
 * capabilities in `user_kyc_profiles`. Safe no-op if migration 0366 is not yet applied.
 */
export async function recomputeUserKycTier(userId: string, world: World): Promise<number> {
  if (!(await hasTable("user_kyc_profiles"))) return 0;

  const res = await db.execute({
    sql: `SELECT nin_verified_at, phone_kyc_verified_at, permit_verified_at,
                 passport_verified_at, tin_verified_at, kyb_verified_at,
                 liveness_verified_at, review_flag
          FROM user_kyc_profiles
          WHERE user_id = ? AND environment = ?`,
    args: [userId, world],
  });
  const row = res.rows[0];
  if (!row) return 0;

  const hasId = Boolean(row.nin_verified_at || row.passport_verified_at);
  const hasPhoneKyc = Boolean(row.phone_kyc_verified_at);
  const hasLiveness = Boolean(row.liveness_verified_at);
  const hasEnhanced = Boolean(row.permit_verified_at || row.tin_verified_at || row.kyb_verified_at);

  let tier = 0;
  if (hasPhoneKyc) tier = 1;
  if (hasId && hasLiveness) tier = 2;
  if (tier >= 2 && hasEnhanced) tier = 3;

  await db.execute({
    sql: `UPDATE user_kyc_profiles SET kyc_tier = ?, updated_at = ? WHERE user_id = ? AND environment = ?`,
    args: [tier, Math.floor(Date.now() / 1000), userId, world],
  });
  return tier;
}
