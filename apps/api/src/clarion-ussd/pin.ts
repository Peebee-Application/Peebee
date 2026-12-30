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

export function normalizeE164(phone: string): string {
  const trimmed = phone.trim().replace(/[^\d+]/g, "");
  if (!trimmed) return "";
  return trimmed.startsWith("+") ? trimmed : `+${trimmed}`;
}

export function hashPhoneForSession(phone: string): string {
  const secret = process.env.CLARION_USSD_CALLBACK_SECRET || process.env.JWT_SECRET || "peebee-ussd-dev-salt";
  return createHmac("sha256", secret).update(normalizeE164(phone)).digest("hex").slice(0, 32);
}
