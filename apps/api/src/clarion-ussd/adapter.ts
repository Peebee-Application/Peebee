import type { UssdDialect } from "../clarion-enterprise/config.js";

export interface NormalizedUssdRequest {
  providerSessionId: string;
  phoneNumber: string;
  serviceCode: string;
  rawText: string;
  latestSegment: string;
  segments: string[];
  isInitialHop: boolean;
}

/**
 * Normalizes incoming webhook payloads from both Africa's Talking and direct
 * telco Freeflow gateways (MTN / Airtel / Comviva-style).
 */
export function parseUssdPayload(
  raw: Record<string, unknown>,
  configuredShortcode: string,
): NormalizedUssdRequest {
  const providerSessionId = String(
    raw.sessionId ?? raw.session_id ?? raw.cpRefId ?? "",
  ).trim();
  const phoneNumber = String(
    raw.phoneNumber ?? raw.msisdn ?? raw.phone_no ?? "",
  ).trim();
  const serviceCode = String(raw.serviceCode ?? raw.code ?? configuredShortcode ?? "").trim();
  const inputRaw = String(
    raw.text ?? raw.ussdString ?? raw.message ?? raw.input ?? "",
  ).trim();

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
    providerSessionId,
    phoneNumber,
    serviceCode,
    rawText: inputRaw,
    latestSegment,
    segments,
    isInitialHop: segments.length === 0,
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
 * Formats a USSD response according to the configured gateway dialect:
 * - africas_talking: "CON " / "END " text prefix
 * - freeflow: plain UTF-8 body + HTTP header Freeflow: FC / FB
 */
export function formatUssdResponse(
  message: string,
  end: boolean,
  dialect: UssdDialect,
  maxChars = 160,
): Response {
  const safeBody = clampUssdText(message, maxChars);

  if (dialect === "freeflow") {
    return new Response(safeBody, {
      status: 200,
      headers: {
        Freeflow: end ? "FB" : "FC",
        "Content-Type": "text/plain; charset=utf-8",
        Connection: "close",
        Pragma: "no-cache",
        "Cache-Control": "max-age=0",
      },
    });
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
