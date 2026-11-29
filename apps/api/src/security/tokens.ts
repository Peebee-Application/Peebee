import { signToken } from "../auth/jwt.js";
import { securityAccount } from "./state.js";
import { getSecurityPolicy } from "./policy.js";
export async function issueSessionToken(
  input: Parameters<typeof signToken>[0],
  assurance?: { mfaVersion?: string; mfaAt?: number },
  expectedEpoch?: string | null,
) {
  const state = await securityAccount(input.sub),
    p = await getSecurityPolicy();
  if (
    expectedEpoch !== undefined &&
    (state?.token_epoch || null) !== expectedEpoch
  )
    throw Error("Account security changed. Sign in again.");
  const strong =
    state?.enabled_at &&
    assurance?.mfaVersion === state.factor_version &&
    typeof assurance.mfaAt === "number" &&
    assurance.mfaAt <= Date.now() / 1000 + 5 &&
    assurance.mfaAt + p.proofHours * 3600 > Date.now() / 1000;
  return signToken({
    ...input,
    authEpoch: state?.token_epoch || undefined,
    ...(strong
      ? { mfaVersion: assurance!.mfaVersion, mfaAt: assurance!.mfaAt }
      : { mfaVersion: undefined, mfaAt: undefined }),
  });
}
