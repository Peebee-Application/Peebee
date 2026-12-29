/**
 * Smile ID adapter (Uganda & Pan-African Document Forensics, SmartSelfie 3D Liveness,
 * Smile Secure 1:N Face Deduplication, and optional NIRA NIN fallback).
 *
 * Uses Smile ID's HMAC-SHA256 signature scheme:
 *   HMAC_SHA256(apiKey, timestamp + partnerId + "sid_request") -> base64
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { getIdentityVendorCredentials } from "../credentials.js";
import {
  maskIdentifier,
  type DocumentSessionInput,
  type DocumentSessionResult,
  type NinCheckInput,
  type VendorConnectionTestResult,
  type VerificationOutcome,
} from "./types.js";

function smileBaseUrl(env?: string): string {
  return env?.toLowerCase() === "production" || env === "1"
    ? "https://api.smileidentity.com/v1"
    : "https://testapi.smileidentity.com/v1";
}

export function signSmileIdRequest(apiKey: string, partnerId: string, timestamp: string): string {
  return createHmac("sha256", apiKey).update(`${timestamp}${partnerId}sid_request`).digest("base64");
}

export async function verifySmileIdWebhook(signature: string | undefined, timestamp: string | undefined): Promise<boolean> {
  if (!signature || !timestamp) return false;
  const creds = await getIdentityVendorCredentials("smile_id");
  if (!creds.apiKey || !creds.partnerId) return false;
  const expected = signSmileIdRequest(creds.apiKey, creds.partnerId, timestamp);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const SMILE_UG_DOC_TYPE_MAP: Record<DocumentSessionInput["docType"], string> = {
  national_id: "NATIONAL_ID",
  driving_permit: "DRIVERS_LICENSE",
  passport: "PASSPORT",
  refugee_id: "REFUGEE_ID",
};

export async function smileIdStartDocumentSession(input: DocumentSessionInput): Promise<DocumentSessionResult> {
  const creds = await getIdentityVendorCredentials("smile_id");
  if (!creds.partnerId || !creds.apiKey) throw new Error("Smile ID credentials not configured");

  const timestamp = new Date().toISOString();
  const signature = signSmileIdRequest(creds.apiKey, creds.partnerId, timestamp);
  const base = smileBaseUrl(creds.environment);

  const res = await fetch(`${base}/token`, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      partner_id: creds.partnerId,
      timestamp,
      signature,
      user_id: input.userId,
      job_id: input.checkId,
      product: "doc_verification",
      callback_url: input.callbackUrl || creds.callbackUrl || "https://api.peebee.online/v1/identity/webhooks/smile-id",
    }),
  });

  if (!res.ok) throw new Error(`Smile ID token request failed (${res.status})`);
  const data = (await res.json()) as { token?: string; url?: string };

  return {
    vendor: "smile_id",
    externalId: input.checkId,
    launchUrl: data.url ?? null,
    sdkConfig: {
      token: data.token ?? null,
      partnerId: creds.partnerId,
      environment: creds.environment === "production" || creds.environment === "1" ? "live" : "sandbox",
      country: input.country ?? "UG",
      idType: SMILE_UG_DOC_TYPE_MAP[input.docType],
      jobId: input.checkId,
    },
  };
}

export async function smileIdVerifyNin(input: NinCheckInput): Promise<VerificationOutcome> {
  const creds = await getIdentityVendorCredentials("smile_id");
  if (!creds.partnerId || !creds.apiKey) throw new Error("Smile ID credentials not configured");

  const timestamp = new Date().toISOString();
  const signature = signSmileIdRequest(creds.apiKey, creds.partnerId, timestamp);
  const base = smileBaseUrl(creds.environment);

  const res = await fetch(`${base}/id_verification`, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      partner_id: creds.partnerId,
      timestamp,
      signature,
      country: "UG",
      id_type: "NATIONAL_ID",
      id_number: input.nin.trim().toUpperCase(),
      first_name: input.givenNames?.trim(),
      last_name: input.surname?.trim(),
      dob: input.dateOfBirth,
      partner_params: { user_id: input.checkId, job_id: input.checkId, job_type: 5 },
    }),
  });

  if (!res.ok) {
    return {
      vendor: "smile_id",
      state: "review",
      externalId: null,
      score: null,
      reason: `smile_id_nin_http_${res.status}`,
      maskedIdentifier: maskIdentifier(input.nin),
    };
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const resultCode = String(data.ResultCode ?? "");
  const approved = resultCode === "1012" || resultCode === "0810";

  return {
    vendor: "smile_id",
    state: approved ? "approved" : resultCode ? "declined" : "review",
    externalId: String(data.SmileJobID ?? input.checkId),
    score: approved ? 100 : 0,
    reason: `smile_id_${resultCode || "unknown"}`,
    maskedIdentifier: maskIdentifier(input.nin),
    claims: { resultText: data.ResultText ?? null },
  };
}

export async function testSmileIdConnection(): Promise<VendorConnectionTestResult> {
  const creds = await getIdentityVendorCredentials("smile_id");
  if (!creds.partnerId || !creds.apiKey) {
    return { ok: false, vendor: "smile_id", mode: "unconfigured", message: "Smile ID Partner ID or API key is missing." };
  }
  const start = Date.now();
  try {
    const base = smileBaseUrl(creds.environment);
    const res = await fetch(`${base}/services`, { method: "GET", redirect: "error" });
    const latencyMs = Date.now() - start;
    return res.ok
      ? { ok: true, vendor: "smile_id", mode: "configured", message: "Connected to Smile ID API.", latencyMs }
      : { ok: false, vendor: "smile_id", mode: "configured", message: `Smile ID returned HTTP ${res.status}.`, latencyMs };
  } catch (err) {
    return {
      ok: false,
      vendor: "smile_id",
      mode: "configured",
      message: err instanceof Error ? err.message : "Failed to reach Smile ID.",
    };
  }
}
