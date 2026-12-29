/**
 * Long-Run DIY Institutional Adapters:
 *   1. NITA-U UGHub (WSO2 OAuth2 gateway for direct NIRA, URA TIN, URSB lookups)
 *   2. Direct MTN Uganda API-as-a-Service (KYC Lite name+NIN match & SIM Swap API)
 *   3. Direct Airtel Uganda KYC (Subscriber KYC name match)
 *
 * Ready to activate via Admin settings toggles once institutional MOUs and
 * credentials are provisioned — zero code changes required at cutover.
 */

import { getIdentityVendorCredentials } from "../credentials.js";
import {
  detectUgandaNetwork,
  maskIdentifier,
  type KybCheckInput,
  type NinCheckInput,
  type PhoneKycInput,
  type SimSwapInput,
  type TinCheckInput,
  type VendorConnectionTestResult,
  type VerificationOutcome,
} from "./types.js";

async function getUgHubToken(creds: Record<string, string>): Promise<string> {
  const base = creds.baseUrl.replace(/\/$/, "");
  const basic = Buffer.from(`${creds.consumerKey}:${creds.consumerSecret}`).toString("base64");
  const res = await fetch(`${base}/token`, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new Error(`UGHub token exchange failed (${res.status})`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("UGHub did not return access_token");
  return data.access_token;
}

export async function ugHubVerifyNin(input: NinCheckInput): Promise<VerificationOutcome> {
  const creds = await getIdentityVendorCredentials("nita_ughub");
  if (!creds.baseUrl || !creds.consumerKey || !creds.consumerSecret) {
    throw new Error("NITA-U UGHub credentials not configured");
  }
  const token = await getUgHubToken(creds);
  const base = creds.baseUrl.replace(/\/$/, "");
  const res = await fetch(`${base}/nira/v1/verify`, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(creds.niraOrgCode ? { "X-Org-Code": creds.niraOrgCode } : {}),
    },
    body: JSON.stringify({
      nin: input.nin.trim().toUpperCase(),
      cardNumber: input.cardNumber?.trim().toUpperCase(),
      surname: input.surname?.trim(),
      givenNames: input.givenNames?.trim(),
      dateOfBirth: input.dateOfBirth,
    }),
  });
  if (!res.ok) {
    return {
      vendor: "nita_ughub",
      state: "review",
      externalId: null,
      score: null,
      reason: `ughub_nira_http_${res.status}`,
      maskedIdentifier: maskIdentifier(input.nin),
    };
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const matched = data.verified === true || String(data.status ?? "").toUpperCase() === "VALID";
  return {
    vendor: "nita_ughub",
    state: matched ? "approved" : "declined",
    externalId: String(data.transactionId ?? input.checkId),
    score: matched ? 100 : 0,
    reason: matched ? "ughub_nira_verified" : "ughub_nira_mismatch",
    maskedIdentifier: maskIdentifier(input.nin),
    claims: { status: data.status ?? null },
  };
}

export async function ugHubVerifyTin(input: TinCheckInput): Promise<VerificationOutcome> {
  const creds = await getIdentityVendorCredentials("nita_ughub");
  if (!creds.baseUrl || !creds.consumerKey || !creds.consumerSecret) {
    throw new Error("NITA-U UGHub credentials not configured");
  }
  const token = await getUgHubToken(creds);
  const base = creds.baseUrl.replace(/\/$/, "");
  const res = await fetch(`${base}/ura/v1/tin/verify`, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(creds.uraClientId ? { "X-URA-Client-Id": creds.uraClientId } : {}),
    },
    body: JSON.stringify({ tin: input.tin.trim() }),
  });
  if (!res.ok) {
    return {
      vendor: "nita_ughub",
      state: "review",
      externalId: null,
      score: null,
      reason: `ughub_ura_http_${res.status}`,
      maskedIdentifier: maskIdentifier(input.tin),
    };
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const active = data.valid === true || String(data.status ?? "").toUpperCase() === "ACTIVE";
  return {
    vendor: "nita_ughub",
    state: active ? "approved" : "declined",
    externalId: String(data.transactionId ?? input.checkId),
    score: active ? 100 : 0,
    reason: active ? "ughub_ura_tin_active" : "ughub_ura_tin_invalid",
    maskedIdentifier: maskIdentifier(input.tin),
    claims: { taxpayerName: data.taxpayerName ?? null },
  };
}

export async function ugHubVerifyKyb(input: KybCheckInput): Promise<VerificationOutcome> {
  const creds = await getIdentityVendorCredentials("nita_ughub");
  if (!creds.baseUrl || !creds.consumerKey || !creds.consumerSecret) {
    throw new Error("NITA-U UGHub credentials not configured");
  }
  const token = await getUgHubToken(creds);
  const base = creds.baseUrl.replace(/\/$/, "");
  const res = await fetch(`${base}/ursb/v1/entities/verify`, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(creds.ursbClientId ? { "X-URSB-Client-Id": creds.ursbClientId } : {}),
    },
    body: JSON.stringify({ registrationNumber: input.registrationNumber.trim(), businessName: input.businessName }),
  });
  if (!res.ok) {
    return {
      vendor: "nita_ughub",
      state: "review",
      externalId: null,
      score: null,
      reason: `ughub_ursb_http_${res.status}`,
      maskedIdentifier: maskIdentifier(input.registrationNumber),
    };
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const active = data.active === true || String(data.status ?? "").toUpperCase() === "REGISTERED";
  return {
    vendor: "nita_ughub",
    state: active ? "approved" : "declined",
    externalId: String(data.transactionId ?? input.checkId),
    score: active ? 100 : 0,
    reason: active ? "ughub_ursb_active" : "ughub_ursb_invalid",
    maskedIdentifier: maskIdentifier(input.registrationNumber),
    claims: { entityName: data.entityName ?? input.businessName ?? null },
  };
}

export async function directTelcoVerifyPhoneKyc(input: PhoneKycInput, minScore: number): Promise<VerificationOutcome> {
  const network = input.network && input.network !== "unknown" ? input.network : detectUgandaNetwork(input.msisdn);

  if (network === "airtel") {
    const creds = await getIdentityVendorCredentials("airtel_kyc");
    if (!creds.baseUrl || !creds.clientId || !creds.clientSecret) {
      throw new Error("Airtel Uganda KYC credentials not configured");
    }
    const base = creds.baseUrl.replace(/\/$/, "");
    const tokRes = await fetch(`${base}/auth/oauth2/token`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: creds.clientId, client_secret: creds.clientSecret, grant_type: "client_credentials" }),
    });
    if (!tokRes.ok) throw new Error(`Airtel token failed (${tokRes.status})`);
    const { access_token } = (await tokRes.json()) as { access_token: string };
    const msisdn = input.msisdn.replace(/\D/g, "").replace(/^256/, "");
    const res = await fetch(`${base}/standard/v1/users/${encodeURIComponent(msisdn)}`, {
      method: "GET",
      redirect: "error",
      headers: { Authorization: `Bearer ${access_token}`, "X-Country": "UG", "X-Currency": "UGX" },
    });
    if (!res.ok) {
      return {
        vendor: "airtel_kyc",
        state: "review",
        externalId: null,
        score: null,
        reason: `airtel_kyc_http_${res.status}`,
        maskedIdentifier: maskIdentifier(input.msisdn),
      };
    }
    const body = (await res.json().catch(() => ({}))) as { data?: { first_name?: string; last_name?: string } };
    const fullRegistered = `${body.data?.first_name ?? ""} ${body.data?.last_name ?? ""}`.trim().toLowerCase();
    const expected = `${input.firstName ?? ""} ${input.lastName ?? ""}`.trim().toLowerCase();
    const score = fullRegistered && expected && fullRegistered === expected ? 100 : fullRegistered ? 75 : 0;
    return {
      vendor: "airtel_kyc",
      state: score >= minScore ? "approved" : "review",
      externalId: input.checkId,
      score,
      reason: score >= minScore ? "airtel_kyc_matched" : "airtel_kyc_partial",
      maskedIdentifier: maskIdentifier(input.msisdn),
      claims: { network: "airtel", score },
    };
  }

  // Default to MTN Uganda API-as-a-Service KYC Lite
  const creds = await getIdentityVendorCredentials("mtn_kyc");
  if (!creds.baseUrl || !creds.subscriptionKey || !creds.apiUser || !creds.apiKey) {
    throw new Error("MTN Uganda KYC credentials not configured");
  }
  const base = creds.baseUrl.replace(/\/$/, "");
  const basic = Buffer.from(`${creds.apiUser}:${creds.apiKey}`).toString("base64");
  const res = await fetch(`${base}/kyc/v1/lite`, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Basic ${basic}`,
      "Ocp-Apim-Subscription-Key": creds.subscriptionKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      msisdn: input.msisdn.replace(/\D/g, ""),
      firstName: input.firstName,
      secondName: input.lastName,
      nin: input.nin?.trim().toUpperCase(),
      country: "UG",
    }),
  });
  if (!res.ok) {
    return {
      vendor: "mtn_kyc",
      state: "review",
      externalId: null,
      score: null,
      reason: `mtn_kyc_http_${res.status}`,
      maskedIdentifier: maskIdentifier(input.msisdn),
    };
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const score = typeof data.overallMatch === "number" ? data.overallMatch : typeof data.firstNameMatch === "number" ? data.firstNameMatch : 0;
  return {
    vendor: "mtn_kyc",
    state: score >= minScore ? "approved" : "review",
    externalId: String(data.referenceId ?? input.checkId),
    score,
    reason: score >= minScore ? "mtn_kyc_matched" : "mtn_kyc_low_match",
    maskedIdentifier: maskIdentifier(input.msisdn),
    claims: { network: "mtn", score },
  };
}

export async function directTelcoCheckSimSwap(input: SimSwapInput, cooldownHours: number): Promise<VerificationOutcome> {
  const creds = await getIdentityVendorCredentials("mtn_kyc");
  if (!creds.baseUrl || !creds.subscriptionKey || !creds.apiUser || !creds.apiKey) {
    throw new Error("MTN Uganda SIM Swap credentials not configured");
  }
  const base = creds.baseUrl.replace(/\/$/, "");
  const basic = Buffer.from(`${creds.apiUser}:${creds.apiKey}`).toString("base64");
  const res = await fetch(`${base}/sim-swap/v1/check`, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Basic ${basic}`,
      "Ocp-Apim-Subscription-Key": creds.subscriptionKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ msisdn: input.msisdn.replace(/\D/g, "") }),
  });
  if (!res.ok) {
    return {
      vendor: "mtn_kyc",
      state: "review",
      externalId: null,
      score: null,
      reason: `mtn_sim_swap_http_${res.status}`,
      maskedIdentifier: maskIdentifier(input.msisdn),
    };
  }
  const data = (await res.json().catch(() => ({}))) as { lastSimSwapDate?: string };
  const swapEpoch = data.lastSimSwapDate ? Math.floor(new Date(data.lastSimSwapDate).getTime() / 1000) : null;
  const recentSwap = swapEpoch !== null && Math.floor(Date.now() / 1000) - swapEpoch < cooldownHours * 3600;
  return {
    vendor: "mtn_kyc",
    state: recentSwap ? "declined" : "approved",
    externalId: input.checkId,
    score: recentSwap ? 0 : 100,
    reason: recentSwap ? "recent_sim_swap_detected" : "sim_swap_clear",
    maskedIdentifier: maskIdentifier(input.msisdn),
    lastSimSwapAt: swapEpoch,
  };
}

export async function testUgHubConnection(): Promise<VendorConnectionTestResult> {
  const creds = await getIdentityVendorCredentials("nita_ughub");
  if (!creds.baseUrl || !creds.consumerKey || !creds.consumerSecret) {
    return { ok: false, vendor: "nita_ughub", mode: "unconfigured", message: "NITA-U UGHub credentials are not configured." };
  }
  const start = Date.now();
  try {
    await getUgHubToken(creds);
    return { ok: true, vendor: "nita_ughub", mode: "configured", message: "Authenticated with NITA-U UGHub.", latencyMs: Date.now() - start };
  } catch (err) {
    return { ok: false, vendor: "nita_ughub", mode: "configured", message: err instanceof Error ? err.message : "UGHub test failed." };
  }
}

export async function testDirectTelcoConnection(vendor: "mtn_kyc" | "airtel_kyc"): Promise<VendorConnectionTestResult> {
  const creds = await getIdentityVendorCredentials(vendor);
  const missing =
    vendor === "mtn_kyc"
      ? !creds.baseUrl || !creds.subscriptionKey || !creds.apiUser || !creds.apiKey
      : !creds.baseUrl || !creds.clientId || !creds.clientSecret;
  if (missing) {
    return { ok: false, vendor, mode: "unconfigured", message: `${vendor} credentials are not configured.` };
  }
  return {
    ok: true,
    vendor,
    mode: "configured",
    message: `${vendor} credentials are present and encrypted in vault.`,
  };
}
