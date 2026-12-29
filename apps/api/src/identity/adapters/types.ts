/**
 * Shared adapter contracts for the unified Peebee Identity Platform.
 * Every verification provider (Laboremus, Smile ID, Veriff, NITA-U UGHub,
 * Direct MTN/Airtel, Mock) normalizes into these types so switching providers
 * via Admin settings requires zero changes in business logic or frontends.
 */

export type VerificationState = "starting" | "pending" | "review" | "approved" | "declined" | "expired";

export type VerificationOutcome = {
  vendor: "mock" | "laboremus" | "smile_id" | "veriff" | "aws" | "nita_ughub" | "mtn_kyc" | "airtel_kyc";
  state: VerificationState;
  externalId: string | null;
  score: number | null;
  reason: string;
  /** Masked identifier safe to display in logs/UI, e.g. CM90•••••1A */
  maskedIdentifier?: string | null;
  /** Verified claims (encrypted before persistence; never exposed on public profiles). */
  claims?: Record<string, unknown>;
  /** For SIM Swap checks: unix epoch seconds of last detected SIM swap, if any. */
  lastSimSwapAt?: number | null;
};

export type NinCheckInput = {
  checkId: string;
  nin: string;
  cardNumber?: string;
  surname?: string;
  givenNames?: string;
  dateOfBirth?: string;
};

export type PhoneKycInput = {
  checkId: string;
  msisdn: string;
  network?: "mtn" | "airtel" | "unknown";
  firstName?: string;
  lastName?: string;
  nin?: string;
};

export type SimSwapInput = {
  checkId: string;
  msisdn: string;
  network?: "mtn" | "airtel" | "unknown";
};

export type TinCheckInput = {
  checkId: string;
  tin: string;
  expectedName?: string;
};

export type KybCheckInput = {
  checkId: string;
  registrationNumber: string;
  businessName?: string;
  tin?: string;
  kccaReference?: string;
};

export type DocumentSessionInput = {
  checkId: string;
  userId: string;
  docType: "national_id" | "driving_permit" | "passport" | "refugee_id";
  country?: string;
  callbackUrl?: string;
};

export type DocumentSessionResult = {
  vendor: "mock" | "smile_id" | "veriff";
  externalId: string;
  launchUrl: string | null;
  sdkConfig?: Record<string, unknown>;
};

export type VendorConnectionTestResult = {
  ok: boolean;
  vendor: string;
  mode: "configured" | "unconfigured";
  message: string;
  latencyMs?: number;
};

export function maskIdentifier(value: string): string {
  const clean = value.trim();
  if (clean.length <= 4) return "••••";
  return `${clean.slice(0, 3)}${"•".repeat(Math.max(2, clean.length - 5))}${clean.slice(-2)}`;
}

export function detectUgandaNetwork(msisdn: string): "mtn" | "airtel" | "unknown" {
  const digits = msisdn.replace(/\D/g, "");
  const local = digits.startsWith("256") ? digits.slice(3) : digits.startsWith("0") ? digits.slice(1) : digits;
  if (/^(77|78|76|39)/.test(local)) return "mtn";
  if (/^(70|75|74)/.test(local)) return "airtel";
  return "unknown";
}
