import { createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";

const ITERATIONS = 100_000;
const KEY_LEN = 32;
const DIGEST = "sha256";

export function isValidUssdPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

export function hashUssdPin(pin: string): { pinHash: string; pinSalt: string; pinAlgo: string } {
  const pinSalt = randomBytes(16).toString("hex");
  const pinHash = pbkdf2Sync(pin, pinSalt, ITERATIONS, KEY_LEN, DIGEST).toString("hex");
  return { pinHash, pinSalt, pinAlgo: "pbkdf2_sha256_v1" };
}

export function verifyUssdPin(pin: string, pinHash: string, pinSalt: string): boolean {
  if (!isValidUssdPin(pin)) return false;
  try {
    const derived = pbkdf2Sync(pin, pinSalt, ITERATIONS, KEY_LEN, DIGEST);
    const stored = Buffer.from(pinHash, "hex");
    if (derived.length !== stored.length) return false;
    return timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

/**
 * Normalizes MSISDN values from MTN Uganda, Airtel Uganda, and Africa's Talking
 * into E.164 format.
 * Examples (defaultCountryCode = "256"):
 * - "0772123456"    -> "+256772123456"
 * - "772123456"     -> "+256772123456"
 * - "256772123456"  -> "+256772123456"
 * - "+256772123456" -> "+256772123456"
 * - "+254712345678" -> "+254712345678" (already international, preserved)
 */
export function normalizeE164(phone: string, defaultCountryCode = "256"): string {
  const trimmed = phone.trim().replace(/[^\d+]/g, "");
  if (!trimmed) return "";
  if (trimmed.startsWith("+")) return trimmed;

  const digits = trimmed.replace(/\D/g, "");
  const cc = defaultCountryCode.replace(/\D/g, "") || "256";

  if (digits.startsWith("00") && digits.length > 4) {
    return `+${digits.slice(2)}`;
  }
  if (digits.startsWith(cc) && digits.length >= cc.length + 8) {
    return `+${digits}`;
  }
  if (digits.startsWith("0") && digits.length === 10) {
    return `+${cc}${digits.slice(1)}`;
  }
  if (digits.length === 9 && digits.startsWith("7")) {
    return `+${cc}${digits}`;
  }
  return `+${digits}`;
}

export function hashPhoneForSession(phone: string): string {
  const secret = process.env.CLARION_USSD_CALLBACK_SECRET || process.env.JWT_SECRET || "peebee-ussd-dev-salt";
  return createHmac("sha256", secret).update(normalizeE164(phone)).digest("hex").slice(0, 32);
}
