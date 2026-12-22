import { z } from "zod";
import { getSetting } from "../lib/settings.js";
import { normalizeUsername, USERNAME_PATTERN, type UsernamePolicy } from "@peebee/shared/account-username";

const discoverySchema = z.object({
  enabled: z.boolean(),
  minPrefixLength: z.number().int().min(1).max(64),
  resultLimit: z.number().int().min(1).max(50),
  requestsPerMinute: z.number().int().min(1).max(300),
}).strict();

export const usernamePolicySchema = z.object({
  enabled: z.boolean(),
  minLength: z.number().int().min(1).max(64),
  maxLength: z.number().int().min(1).max(64),
  reserved: z.array(z.string().max(65).transform(normalizeUsername)
    .pipe(z.string().regex(USERNAME_PATTERN))).max(500)
    .transform(names => [...new Set(names)]),
  discovery: discoverySchema.optional(),
}).strict().refine(policy => policy.minLength <= policy.maxLength, {
  message: "Minimum length must be at most the maximum length.",
});

export const DEFAULT_USERNAME_POLICY: UsernamePolicy = {
  enabled: false,
  minLength: 3,
  maxLength: 30,
  reserved: ["admin", "administrator", "official", "peebee", "peebee_support", "support"],
  discovery: { enabled: false, minPrefixLength: 3, resultLimit: 12, requestsPerMinute: 30 },
};

export async function getUsernamePolicy(): Promise<UsernamePolicy> {
  try {
    const stored = JSON.parse(await getSetting("account_username_policy"));
    const parsed = usernamePolicySchema.parse({ ...DEFAULT_USERNAME_POLICY, ...stored });
    return { ...parsed, discovery: parsed.discovery ?? DEFAULT_USERNAME_POLICY.discovery };
  } catch {
    return DEFAULT_USERNAME_POLICY;
  }
}
