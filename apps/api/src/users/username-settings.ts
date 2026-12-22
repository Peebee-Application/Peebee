import { z } from "zod";
import { getSetting } from "../lib/settings.js";
import { normalizeUsername, USERNAME_PATTERN, type UsernamePolicy } from "@peebee/shared/account-username";

export const usernamePolicySchema = z.object({
  enabled: z.boolean(),
  minLength: z.number().int().min(1).max(64),
  maxLength: z.number().int().min(1).max(64),
  reserved: z.array(z.string().max(65).transform(normalizeUsername)
    .pipe(z.string().regex(USERNAME_PATTERN))).max(500)
    .transform(names => [...new Set(names)]),
}).strict().refine(policy => policy.minLength <= policy.maxLength, {
  message: "Minimum length must be at most the maximum length.",
});

export const DEFAULT_USERNAME_POLICY: UsernamePolicy = {
  enabled: false,
  minLength: 3,
  maxLength: 30,
  reserved: ["admin", "administrator", "official", "peebee", "peebee_support", "support"],
};

export async function getUsernamePolicy(): Promise<UsernamePolicy> {
  try {
    const stored = JSON.parse(await getSetting("account_username_policy"));
    return usernamePolicySchema.parse({ ...DEFAULT_USERNAME_POLICY, ...stored });
  } catch {
    return DEFAULT_USERNAME_POLICY;
  }
}
