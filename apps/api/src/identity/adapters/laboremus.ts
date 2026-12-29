/**
 * Laboremus STREAMLINE adapter (Uganda local registries):
 *   - NIRA National ID Verification (NIV) — async queued lookup + status poll
 *   - MTN & Airtel Phone KYC verification
 *   - URA TIN verification
 *   - URSB & KCCA Business KYB verification
 */

import { getIdentityVendorCredentials } from "../credentials.js";
import {
  maskIdentifier,
  type KybCheckInput,
  type NinCheckInput,
  type PhoneKycInput,
  type TinCheckInput,
  type VendorConnectionTestResult,
  type VerificationOutcome,
} from "./types.js";

const DEFAULT_SANDBOX_URL = "https://api-test.streamline.laboremus.ug";

function resolveBaseUrl(creds: Record<string, string>): string {
  const raw = (creds.baseUrl || DEFAULT_SANDBOX_URL).replace(/\/$/, "");
  if (!/^https:\/\/[a-z0-9.-]+/i.test(raw)) throw new Error("Invalid Laboremus base URL");
  return raw;
}

async function laboremusFetch(path: string, body?: unknown): Promise<Response> {
  const creds = await getIdentityVendorCredentials("laboremus");
  if (!creds.apiKey) throw new Error("Laboremus credentials not configured");
  const base = resolveBaseUrl(creds);
  return fetch(`${base}${path}`, {
    method: body ? "POST" : "GET",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": creds.apiKey,
      ...(creds.clientId ? { "X-Client-Id": creds.clientId } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

export async function laboremusVerifyNin(input: NinCheckInput): Promise<VerificationOutcome> {
  const res = await laboremusFetch("/person-kyc/national-id-verification/v2/requests", {
    referenceId: input.checkId,
    nationalId: input.nin.trim().toUpperCase(),
    ...(input.cardNumber ? { cardNumber: input.cardNumber.trim().toUpperCase() } : {}),
    ...(input.surname ? { surname: input.surname.trim() } : {}),
    ...(input.givenNames ? { givenNames: input.givenNames.trim() } : {}),
    ...(input.dateOfBirth ? { dateOfBirth: input.dateOfBirth } : {}),
  });

  if (!res.ok) {
    return {
      vendor: "laboremus",
      state: res.status >= 500 ? "pending" : "review",
      externalId: null,
      score: null,
      reason: `laboremus_nin_http_${res.status}`,
      maskedIdentifier: maskIdentifier(input.nin),
    };
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const requestId = String(data.requestId ?? data.id ?? input.checkId);
  const status = String(data.status ?? "pending").toLowerCase();

  return {
    vendor: "laboremus",
    state: status === "verified" || status === "approved" ? "approved" : status === "rejected" || status === "failed" ? "declined" : "pending",
    externalId: requestId,
    score: typeof data.matchScore === "number" ? data.matchScore : null,
    reason: `laboremus_nin_${status}`,
    maskedIdentifier: maskIdentifier(input.nin),
    claims: {
      status,
      ...(data.person && typeof data.person === "object" ? { person: data.person } : {}),
    },
  };
}

export async function laboremusVerifyPhoneKyc(input: PhoneKycInput, minScore: number): Promise<VerificationOutcome> {
  const res = await laboremusFetch("/person-kyc/phone-verification/v1/verify", {
    referenceId: input.checkId,
    phoneNumber: input.msisdn,
    ...(input.firstName ? { firstName: input.firstName } : {}),
    ...(input.lastName ? { lastName: input.lastName } : {}),
    ...(input.nin ? { nin: input.nin.trim().toUpperCase() } : {}),
  });

  if (!res.ok) {
    return {
      vendor: "laboremus",
      state: "review",
      externalId: null,
      score: null,
      reason: `laboremus_phone_http_${res.status}`,
      maskedIdentifier: maskIdentifier(input.msisdn),
    };
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const score = typeof data.matchScore === "number" ? data.matchScore : data.matched === true ? 100 : 0;
  const approved = score >= minScore;

  return {
    vendor: "laboremus",
    state: approved ? "approved" : "review",
    externalId: String(data.requestId ?? data.id ?? input.checkId),
    score,
    reason: approved ? "laboremus_phone_matched" : "laboremus_phone_low_match",
    maskedIdentifier: maskIdentifier(input.msisdn),
    claims: { network: data.network ?? input.network ?? "unknown", score },
  };
}

export async function laboremusVerifyTin(input: TinCheckInput): Promise<VerificationOutcome> {
  const res = await laboremusFetch("/person-kyc/tin-verification/v1/verify", {
    referenceId: input.checkId,
    tin: input.tin.trim(),
    ...(input.expectedName ? { name: input.expectedName.trim() } : {}),
  });

  if (!res.ok) {
    return {
      vendor: "laboremus",
      state: "review",
      externalId: null,
      score: null,
      reason: `laboremus_tin_http_${res.status}`,
      maskedIdentifier: maskIdentifier(input.tin),
    };
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const active = data.valid === true || String(data.status ?? "").toLowerCase() === "active";

  return {
    vendor: "laboremus",
    state: active ? "approved" : "declined",
    externalId: String(data.requestId ?? data.id ?? input.checkId),
    score: active ? 100 : 0,
    reason: active ? "laboremus_tin_active" : "laboremus_tin_invalid",
    maskedIdentifier: maskIdentifier(input.tin),
    claims: { taxpayerName: data.taxpayerName ?? null, status: data.status ?? null },
  };
}

export async function laboremusVerifyKyb(input: KybCheckInput): Promise<VerificationOutcome> {
  const res = await laboremusFetch("/verify-business/api/v2/requests", {
    referenceId: input.checkId,
    registrationNumber: input.registrationNumber.trim(),
    ...(input.businessName ? { businessName: input.businessName.trim() } : {}),
    ...(input.tin ? { tin: input.tin.trim() } : {}),
    ...(input.kccaReference ? { kccaReference: input.kccaReference.trim() } : {}),
  });

  if (!res.ok) {
    return {
      vendor: "laboremus",
      state: "review",
      externalId: null,
      score: null,
      reason: `laboremus_kyb_http_${res.status}`,
      maskedIdentifier: maskIdentifier(input.registrationNumber),
    };
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const status = String(data.status ?? "pending").toLowerCase();

  return {
    vendor: "laboremus",
    state: status === "verified" || status === "approved" ? "approved" : status === "rejected" ? "declined" : "pending",
    externalId: String(data.requestId ?? data.id ?? input.checkId),
    score: null,
    reason: `laboremus_kyb_${status}`,
    maskedIdentifier: maskIdentifier(input.registrationNumber),
    claims: { status, entityName: data.entityName ?? input.businessName ?? null },
  };
}

export async function testLaboremusConnection(): Promise<VendorConnectionTestResult> {
  const creds = await getIdentityVendorCredentials("laboremus");
  if (!creds.apiKey) {
    return { ok: false, vendor: "laboremus", mode: "unconfigured", message: "Laboremus API key is not configured." };
  }
  const start = Date.now();
  try {
    const base = resolveBaseUrl(creds);
    const res = await fetch(`${base}/health`, {
      method: "GET",
      redirect: "error",
      headers: { "X-API-Key": creds.apiKey },
    });
    const latencyMs = Date.now() - start;
    // Reachable endpoint (even 404/401 proves network & TLS reachability; 2xx proves auth OK).
    if (res.ok) {
      return { ok: true, vendor: "laboremus", mode: "configured", message: "Connected to Laboremus STREAMLINE.", latencyMs };
    }
    return {
      ok: false,
      vendor: "laboremus",
      mode: "configured",
      message: `Laboremus responded with HTTP ${res.status}. Verify API key and base URL.`,
      latencyMs,
    };
  } catch (err) {
    return {
      ok: false,
      vendor: "laboremus",
      mode: "configured",
      message: err instanceof Error ? err.message : "Failed to reach Laboremus endpoint.",
    };
  }
}
