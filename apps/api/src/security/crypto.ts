import {
  createHmac,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const randomSecurityToken = () => randomBytes(32).toString("base64url");
export const securityHash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
/** Key request fingerprints so a database disclosure cannot be used to guess
 * low-entropy payment fields (for example a card CVV) offline. */
export function securityActionHash(value: string) {
  const secret = process.env.JWT_SECRET;
  if (!secret)
    throw Error("JWT_SECRET is required for payment approval binding.");
  return createHmac("sha256", secret)
    .update("peebee-payment-action:v1\0")
    .update(value)
    .digest("hex");
}
export function newTotpSecret() {
  const bytes = randomBytes(20);
  let bits = 0,
    value = 0,
    out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}
function secretBytes(secret: string) {
  let bits = 0,
    value = 0;
  const out: number[] = [];
  for (const char of secret) {
    const n = alphabet.indexOf(char);
    if (n < 0) throw Error("Invalid authenticator secret");
    value = (value << 5) | n;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
export function totpCode(secret: string, step: number, digits = 6) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secretBytes(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const value = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(value).padStart(digits, "0");
}
export function matchedTotpStep(
  secret: string,
  code: string,
  now = Date.now(),
  window = 1,
) {
  if (!/^\d{6}$/.test(code)) return null;
  const step = Math.floor(now / 30000);
  for (let delta = -window; delta <= window; delta++) {
    if (step + delta < 0) continue;
    const expected = totpCode(secret, step + delta);
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(code)))
      return step + delta;
  }
  return null;
}
export function newRecoveryCodes(count: number) {
  return Array.from({ length: count }, () =>
    randomBytes(16).toString("hex").match(/.{8}/g)!.join("-"),
  );
}
export const recoveryHash = (code: string) =>
  securityHash(code.replace(/-/g, "").toLowerCase());
