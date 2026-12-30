import type { UssdDialect } from "../clarion-enterprise/config.js";

export type UssdCarrier = "generic" | "africas_talking" | "mtn_ug" | "airtel_ug";

export interface NormalizedUssdRequest {
  carrier: UssdCarrier;
  providerSessionId: string;
  namespacedSessionId: string;
  phoneNumber: string;
  serviceCode: string;
  rawText: string;
  latestSegment: string;
  segments: string[];
  isInitialHop: boolean;
  isNewRequest: boolean;
  isAbort: boolean;
}

const CARRIER_PREFIX: Record<UssdCarrier, string> = {
  generic: "",
  africas_talking: "at:",
  mtn_ug: "mtn_ug:",
  airtel_ug: "airtel_ug:",
};

export function carrierDialect(carrier: UssdCarrier, fallback: UssdDialect): UssdDialect {
  if (carrier === "africas_talking") return "africas_talking";
  if (carrier === "mtn_ug" || carrier === "airtel_ug") return "freeflow";
  return fallback;
}

export function namespaceSessionId(carrier: UssdCarrier, providerSessionId: string): string {
  const clean = providerSessionId.trim();
  if (!clean) return "";
  const prefix = CARRIER_PREFIX[carrier];
  if (!prefix || clean.startsWith(prefix)) return clean;
  return `${prefix}${clean}`;
}

/**
 * Lightweight Comviva/Ericsson XML `<ussd>` tag extractor for direct MTN/Airtel
 * gateways that send XML bodies instead of form-encoded or JSON payloads.
 */
export function parseUssdXml(xml: string): Record<string, unknown> {
  const pick = (tag: string): string | undefined => {
    const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
    return m ? m[1]!.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim() : undefined;
  };
  return {
    msisdn: pick("msisdn"),
    sessionId: pick("sessionid") ?? pick("session_id") ?? pick("transactionid"),
    type: pick("type") ?? pick("requesttype"),
    msg: pick("msg") ?? pick("message") ?? pick("ussdstring") ?? pick("input"),
    serviceCode: pick("servicecode") ?? pick("service_code"),
  };
}

/**
 * Normalizes incoming webhook payloads from:
 * - Africa's Talking (CON/END form POST)
 * - MTN Uganda Direct (Freeflow / Comviva XML / POST or GET)
 * - Airtel Uganda Direct (uppercase MSISDN/SESSION_ID/INPUT/NEW_REQUEST, POST or GET)
 */
export function parseUssdPayload(
  raw: Record<string, unknown>,
  configuredShortcode: string,
  carrier: UssdCarrier = "generic",
): NormalizedUssdRequest {
  const providerSessionId = String(
    raw.sessionId ??
      raw.session_id ??
      raw.SESSION_ID ??
      raw.SESSIONID ??
      raw.transactionId ??
      raw.transaction_id ??
      raw.cpRefId ??
      "",
  ).trim();

  const phoneNumber = String(
    raw.phoneNumber ??
      raw.msisdn ??
      raw.MSISDN ??
      raw.phone_no ??
      raw.PHONE ??
      "",
  ).trim();

  const serviceCode = String(
    raw.serviceCode ??
      raw.SERVICE_CODE ??
      raw.service_code ??
      raw.code ??
      configuredShortcode ??
      "",
  ).trim();

  const inputRaw = String(
    raw.text ??
      raw.ussdString ??
      raw.USSD_STRING ??
      raw.message ??
      raw.msg ??
      raw.input ??
      raw.INPUT ??
      "",
  ).trim();

  const rawType = String(raw.type ?? raw.requestType ?? raw.REQUEST_TYPE ?? "").trim().toLowerCase();
  const rawNewReq = String(raw.newRequest ?? raw.NEW_REQUEST ?? raw.new_request ?? "").trim().toLowerCase();
  const isNewRequest = rawNewReq === "1" || rawNewReq === "true" || rawNewReq === "y" || rawType === "1";
  const isAbort = rawType === "3" || rawType === "4" || rawType === "abort" || rawType === "end" || rawType === "cancel";

  // Safely strip ONLY a leading *<shortcode>* / #<shortcode> prefix (never corrupting
  // user-entered amounts such as 12719 when the shortcode is 2719).
  let cleaned = inputRaw;
  const codeDigits = configuredShortcode.replace(/[^\d]/g, "");
  if (codeDigits.length > 0) {
    const anchored = new RegExp(`^\\*?${codeDigits}#?(\\*|$)`);
    cleaned = cleaned.replace(anchored, "");
  }
  cleaned = cleaned.replace(/#$/, "").trim();

  const segments = cleaned.length > 0 ? cleaned.split("*").map((s) => s.trim()) : [];
  const latestSegment = segments.length > 0 ? segments[segments.length - 1]! : "";

  return {
    carrier,
    providerSessionId,
    namespacedSessionId: namespaceSessionId(carrier, providerSessionId),
    phoneNumber,
    serviceCode,
    rawText: inputRaw,
    latestSegment,
    segments,
    isInitialHop: segments.length === 0,
    isNewRequest,
    isAbort,
  };
}

/**
 * Ensures outgoing USSD copy respects the Admin-configured GSM screen budget.
 */
export function clampUssdText(body: string, maxChars: number): string {
  const normalized = body.replace(/\r\n|\r/g, "\n").trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}

/**
 * Formats a USSD response according to the configured gateway dialect & carrier:
 * - africas_talking: "CON " / "END " text prefix
 * - freeflow (MTN / Airtel): plain UTF-8 body + HTTP header Freeflow: FC / FB
 *   (plus charge: N / amount: 0 headers for Airtel/Comviva compatibility).
 */
export function formatUssdResponse(
  message: string,
  end: boolean,
  dialect: UssdDialect,
  maxChars = 160,
  carrier: UssdCarrier = "generic",
): Response {
  const safeBody = clampUssdText(message, maxChars);

  if (dialect === "freeflow") {
    const headers: Record<string, string> = {
      Freeflow: end ? "FB" : "FC",
      "Content-Type": "text/plain; charset=utf-8",
      Connection: "close",
      Pragma: "no-cache",
      "Cache-Control": "max-age=0",
    };
    if (carrier === "airtel_ug") {
      headers.charge = "N";
      headers.amount = "0";
    }
    return new Response(safeBody, { status: 200, headers });
  }

  return new Response(`${end ? "END" : "CON"} ${safeBody}`, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      Connection: "close",
      Pragma: "no-cache",
      "Cache-Control": "max-age=0",
    },
  });
}
