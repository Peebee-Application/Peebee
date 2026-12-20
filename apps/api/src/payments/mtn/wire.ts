/**
 * MTN MoMo Open API client — direct integration, no aggregator in between.
 * Collections (customer -> escrow) and Disbursements (escrow -> rider).
 * Only used once its required credentials resolve (admin-entered via
 * ../credentials.ts, or the MOMO_* env vars as a fallback) — otherwise
 * ../service.ts routes to ./mock.ts instead.
 *
 * Supersedes the old apps/api/src/momo/client.ts (same API, wired into the
 * env-vars-only settings model that predates ../credentials.ts).
 *
 * Docs: https://momodeveloper.mtn.com/
 */

import { normalizeUgandaMsisdn } from "@peebee/shared";
import { getCredential, isProviderConfigured } from "../credentials.js";
import { PaymentProviderError, type GatewayChargeInput, type GatewayResult, type PaymentGatewayAdapter } from "../gateway.js";

type Product = "collection" | "disbursement";

export type MomoStatus = "PENDING" | "SUCCESSFUL" | "FAILED";
type MomoStatusResponse = { status: MomoStatus; amount?: string | number; currency?: string };

async function baseUrl(): Promise<string> {
  return process.env.MOMO_BASE_URL || "https://sandbox.momodeveloper.mtn.com";
}

async function targetEnv(): Promise<string> {
  return (await getCredential("mtn", "targetEnv")) ?? "sandbox";
}

async function subscriptionKey(product: Product): Promise<string> {
  const key =
    product === "collection"
      ? await getCredential("mtn", "collectionSubscriptionKey")
      : await getCredential("mtn", "disbursementSubscriptionKey");
  if (!key) throw new Error(`MTN MoMo ${product} subscription key is not set`);
  return key;
}

async function apiUser(product: Product): Promise<string> {
  // MTN ties an API user to the subscription key it was created under, so a
  // Disbursements-only user can be saved separately; it falls back to the shared one.
  const user =
    (product === "disbursement" ? await getCredential("mtn", "disbursementApiUser") : undefined) ??
    (await getCredential("mtn", "apiUser"));
  if (!user) throw new Error("MTN MoMo API user is not set");
  return user;
}

async function apiKey(product: Product): Promise<string> {
  const key =
    (product === "disbursement" ? await getCredential("mtn", "disbursementApiKey") : undefined) ??
    (await getCredential("mtn", "apiKey"));
  if (!key) throw new Error("MTN MoMo API key is not set");
  return key;
}

export function isMtnConfigured(): Promise<boolean> {
  return isProviderConfigured("mtn");
}

/** Keeps provider error bodies useful for support without writing phone numbers (or anything
 * token-shaped) into logs: digit runs of 7+ are masked down to their last 3 digits. */
export function safeProviderBody(text: string): string {
  return text
    .replace(/\+?\d{7,}/g, (m) => `***${m.slice(-3)}`)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***")
    .slice(0, 300);
}

class MomoHttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "MomoHttpError";
  }
}

/** MTN wants the payer in international form without a plus (256772345678), not as typed (0772345678). */
export function momoPartyId(msisdn: string): string {
  return normalizeUgandaMsisdn(msisdn) ?? msisdn.replace(/[^\d]/g, "");
}

/** MTN's sandbox only accepts EUR (it moves no real money); production is charged in the order's own currency. */
async function chargeCurrency(requested: string): Promise<string> {
  return (await targetEnv()) === "sandbox" ? "EUR" : requested;
}

/**
 * A failed request-to-pay or transfer, as an error the customer can be told about. Only the reviewed message crosses
 * the API boundary; MTN's own reply (phone numbers masked) goes to the Worker logs, where the route's own log line
 * shows a stack but not the message.
 */
function providerRejection(operation: string, status: number, body: string): PaymentProviderError {
  const upstream = `${operation} ${status} ${safeProviderBody(body)}`;
  console.error(`MTN MoMo ${upstream}`);
  if (status === 401 || status === 403) {
    return new PaymentProviderError("mtn", "payment_provider_auth_failed", "MTN MoMo isn't connected correctly right now. Please try again later or pay another way.", status, upstream);
  }
  if (status === 429 || status >= 500) {
    return new PaymentProviderError("mtn", "payment_provider_unavailable", "MTN MoMo isn't responding right now. Please try again in a moment.", status, upstream);
  }
  return new PaymentProviderError("mtn", "payment_provider_rejected", "MTN MoMo couldn't accept this payment request. Check that the number is an MTN MoMo number and try again.", status, upstream);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** MTN requires X-Reference-Id to be a UUID, but Peebee's own ids are not. A UUID is derived
 * deterministically from the Peebee id (SHA-256, formatted as a v5-style UUID), so a retry of the
 * same payment always sends the same reference and MTN de-duplicates it, and a status check can
 * recompute it. An id that is already a UUID is used unchanged. */
export async function momoReference(referenceId: string): Promise<string> {
  if (UUID_RE.test(referenceId)) return referenceId.toLowerCase();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`peebee-momo:${referenceId}`)));
  const b = digest.slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// Access tokens are reused for their valid lifetime (minus a safety margin) instead of being
// requested on every call, and never shared between products. Per-isolate only, and never logged.
const tokenCache = new Map<string, { token: string; expiresAt: number }>();
const TOKEN_MARGIN_MS = 60_000;

async function getAccessToken(product: Product): Promise<string> {
  const user = await apiUser(product);
  const key = await apiKey(product);
  const subscription = await subscriptionKey(product);
  const base = await baseUrl();
  const cacheKey = `${product}|${base}|${user}|${key.length}|${key.slice(-4)}|${subscription.slice(-4)}`;
  const hit = tokenCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.token;

  const res = await fetch(`${base}/${product}/token/`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${user}:${key}`)}`,
      "Ocp-Apim-Subscription-Key": subscription,
    },
  });
  if (!res.ok) throw providerRejection(`${product} token`, res.status, await res.text());
  const data = (await res.json()) as { access_token: string; expires_in?: number };
  const lifetimeMs = Math.max(0, (data.expires_in ?? 0) * 1000 - TOKEN_MARGIN_MS);
  if (lifetimeMs > 0) tokenCache.set(cacheKey, { token: data.access_token, expiresAt: Date.now() + lifetimeMs });
  return data.access_token;
}

/** Drops cached tokens, e.g. after a 401 that means the cached one was revoked early. */
function forgetTokens(): void {
  tokenCache.clear();
}

/** Collections: RequestToPay — pulls funds from the customer's MoMo wallet into escrow. */
async function requestToPay(input: GatewayChargeInput): Promise<void> {
  if (!input.msisdn) throw new Error("MTN MoMo requires a resolved mobile money number");
  const token = await getAccessToken("collection");
  const res = await fetch(`${await baseUrl()}/collection/v1_0/requesttopay`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Reference-Id": await momoReference(input.referenceId),
      "X-Target-Environment": await targetEnv(),
      "Ocp-Apim-Subscription-Key": await subscriptionKey("collection"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: String(input.amount),
      currency: await chargeCurrency(input.currency),
      externalId: input.referenceId,
      payer: { partyIdType: "MSISDN", partyId: momoPartyId(input.msisdn) },
      payerMessage: input.narrative,
      payeeNote: input.narrative,
    }),
  });
  if (res.status !== 202) {
    if (res.status === 401) forgetTokens();
    throw providerRejection("requestToPay", res.status, await res.text());
  }
}

async function getRequestToPayStatus(referenceId: string): Promise<MomoStatusResponse> {
  const token = await getAccessToken("collection");
  const res = await fetch(`${await baseUrl()}/collection/v1_0/requesttopay/${await momoReference(referenceId)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Target-Environment": await targetEnv(),
      "Ocp-Apim-Subscription-Key": await subscriptionKey("collection"),
    },
  });
  if (!res.ok) {
    throw new MomoHttpError(`MoMo requestToPay status failed: ${res.status} ${safeProviderBody(await res.text())}`, res.status);
  }
  return await res.json() as MomoStatusResponse;
}

/** Disbursements: Transfer — pays the rider out of escrow at Settle. */
async function transfer(input: GatewayChargeInput): Promise<void> {
  if (!input.msisdn) throw new Error("MTN MoMo requires a resolved mobile money number");
  const token = await getAccessToken("disbursement");
  const res = await fetch(`${await baseUrl()}/disbursement/v1_0/transfer`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Reference-Id": await momoReference(input.referenceId),
      "X-Target-Environment": await targetEnv(),
      "Ocp-Apim-Subscription-Key": await subscriptionKey("disbursement"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: String(input.amount),
      currency: await chargeCurrency(input.currency),
      externalId: input.referenceId,
      payee: { partyIdType: "MSISDN", partyId: momoPartyId(input.msisdn) },
      payerMessage: input.narrative,
      payeeNote: input.narrative,
    }),
  });
  if (res.status !== 202) {
    if (res.status === 401) forgetTokens();
    throw providerRejection("transfer", res.status, await res.text());
  }
}

async function getTransferStatus(referenceId: string): Promise<MomoStatusResponse> {
  const token = await getAccessToken("disbursement");
  const res = await fetch(`${await baseUrl()}/disbursement/v1_0/transfer/${await momoReference(referenceId)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Target-Environment": await targetEnv(),
      "Ocp-Apim-Subscription-Key": await subscriptionKey("disbursement"),
    },
  });
  if (!res.ok) {
    throw new MomoHttpError(`MoMo transfer status failed: ${res.status} ${safeProviderBody(await res.text())}`, res.status);
  }
  return await res.json() as MomoStatusResponse;
}

function mapStatus(status: MomoStatus): GatewayResult["status"] {
  if (status === "SUCCESSFUL") return "SUCCEEDED";
  if (status === "FAILED") return "FAILED";
  return "PENDING";
}

export const mtnAdapter: PaymentGatewayAdapter = {
  key: "mtn",
  displayName: "MTN MoMo (direct)",
  // Both the collections and disbursements subscription keys are required
  // fields (see ../credentials.ts) — MTN approves each product separately,
  // so this only reports "configured" once both are in, which is what
  // lets resolveProvider() safely route a rider payout here too.
  isConfigured: isMtnConfigured,
  supportsDisbursement: true,
  requiresNetwork: false,
  async depositFunds(input): Promise<GatewayResult> {
    await requestToPay(input);
    return { status: "PENDING", transactionReference: await momoReference(input.referenceId) };
  },
  async withdrawFunds(input): Promise<GatewayResult> {
    await transfer(input);
    return { status: "PENDING", transactionReference: await momoReference(input.referenceId) };
  },
  async checkStatus(transactionReference, _createdAt, operationType): Promise<GatewayResult> {
    // Collections and disbursements are separate reference spaces on MTN's side. When the caller
    // knows the leg we ask only that one; otherwise try collections and fall back to
    // disbursements only when MTN says the reference is unknown there (404). Any other error
    // (network, auth, 5xx) is a real failure and is surfaced instead of being masked.
    const check = async (leg: "collection" | "disbursement"): Promise<GatewayResult> => {
      const data = await (leg === "collection" ? getRequestToPayStatus(transactionReference) : getTransferStatus(transactionReference));
      return { status: mapStatus(data.status), transactionReference, verification: {
        reference: transactionReference,
        amount: data.amount != null && /^\d+(?:\.\d+)?$/.test(String(data.amount)) ? Number(data.amount) : null,
        currency: data.currency ?? null,
      } };
    };
    if (operationType === "disbursement") return check("disbursement");
    if (operationType === "collection" || operationType === "refund") return check("collection");
    try {
      return await check("collection");
    } catch (err) {
      if (!(err instanceof MomoHttpError) || err.status !== 404) throw err;
      return check("disbursement");
    }
  },
};
