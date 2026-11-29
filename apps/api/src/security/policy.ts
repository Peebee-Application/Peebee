import { z } from "zod";
import { getSetting } from "../lib/settings.js";
export const securityPolicySchema = z
  .object({
    enabled: z.boolean(),
    requireAdminMfa: z.boolean(),
    paymentStepUp: z.boolean(),
    requireMfaForPayments: z.boolean(),
    paymentMinAmount: z.number().int().min(0).max(1000000000),
    challengeMinutes: z.number().int().min(1).max(10),
    grantSeconds: z.number().int().min(15).max(120),
    enrollmentMinutes: z.number().int().min(5).max(30),
    maxAttempts: z.number().int().min(3).max(10),
    challengesPerMinute: z.number().int().min(2).max(30),
    proofHours: z.number().int().min(1).max(168),
    totpWindow: z.number().int().min(0).max(1),
    recoveryCodeCount: z.number().int().min(8).max(16),
  })
  .strict();
export const DEFAULT_SECURITY_POLICY = {
  enabled: false,
  requireAdminMfa: false,
  paymentStepUp: true,
  requireMfaForPayments: false,
  paymentMinAmount: 0,
  challengeMinutes: 5,
  grantSeconds: 60,
  enrollmentMinutes: 10,
  maxAttempts: 5,
  challengesPerMinute: 10,
  proofHours: 12,
  totpWindow: 1,
  recoveryCodeCount: 10,
};
export async function getSecurityPolicy() {
  const raw = await getSetting("security_policy");
  try {
    return securityPolicySchema.parse({
      ...DEFAULT_SECURITY_POLICY,
      ...JSON.parse(raw || "{}"),
    });
  } catch {
    throw new Error("Invalid account security policy");
  }
}
