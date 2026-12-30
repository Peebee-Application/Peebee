import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  carrierDialect,
  clampUssdText,
  formatUssdResponse,
  namespaceSessionId,
  parseUssdPayload,
  parseUssdXml,
} from "./adapter.js";
import { hashUssdPin, isValidUssdPin, normalizeE164, verifyUssdPin } from "./pin.js";

describe("Clarion multi-carrier USSD adapter", () => {
  it("strips only leading shortcode prefix and NEVER corrupts amounts containing shortcode digits", () => {
    const req = parseUssdPayload(
      { sessionId: "S1", msisdn: "+256700000001", text: "*2719*1234*3*2*12719#" },
      "*2719#",
      "africas_talking",
    );
    assert.deepEqual(req.segments, ["1234", "3", "2", "12719"]);
    assert.equal(req.latestSegment, "12719");
    assert.equal(req.namespacedSessionId, "at:S1");
  });

  it("namespaces identical session IDs distinctly across MTN, Airtel, and Africa's Talking", () => {
    assert.equal(namespaceSessionId("africas_talking", "999"), "at:999");
    assert.equal(namespaceSessionId("mtn_ug", "999"), "mtn_ug:999");
    assert.equal(namespaceSessionId("airtel_ug", "999"), "airtel_ug:999");
    assert.equal(namespaceSessionId("mtn_ug", "mtn_ug:999"), "mtn_ug:999");
    assert.equal(carrierDialect("africas_talking", "freeflow"), "africas_talking");
    assert.equal(carrierDialect("mtn_ug", "africas_talking"), "freeflow");
    assert.equal(carrierDialect("airtel_ug", "africas_talking"), "freeflow");
  });

  it("parses Airtel uppercase query payloads and sets charge/amount headers", async () => {
    const req = parseUssdPayload(
      { SESSION_ID: "AIR-42", MSISDN: "0700123456", INPUT: "1", NEW_REQUEST: "1", SERVICE_CODE: "*2719#" },
      "*2719#",
      "airtel_ug",
    );
    assert.equal(req.namespacedSessionId, "airtel_ug:AIR-42");
    assert.equal(req.phoneNumber, "0700123456");
    assert.equal(req.isNewRequest, true);
    assert.equal(req.isAbort, false);

    const cont = formatUssdResponse("Hello", false, "freeflow", 160, "airtel_ug");
    assert.equal(cont.headers.get("Freeflow"), "FC");
    assert.equal(cont.headers.get("charge"), "N");
    assert.equal(cont.headers.get("amount"), "0");
    assert.equal(await cont.text(), "Hello");
  });

  it("parses Comviva-style MTN XML and abort signals cleanly", () => {
    const xml = `<ussd><msisdn>256772123456</msisdn><sessionid>MTN-7</sessionid><type>3</type><msg><![CDATA[1*2]]></msg></ussd>`;
    const raw = parseUssdXml(xml);
    const req = parseUssdPayload(raw, "*2719#", "mtn_ug");
    assert.equal(req.namespacedSessionId, "mtn_ug:MTN-7");
    assert.equal(req.phoneNumber, "256772123456");
    assert.equal(req.isAbort, true);
  });

  it("handles Africa's Talking CON/END prefixes and clamps to screen budget", async () => {
    const longText = "A".repeat(220);
    assert.ok(clampUssdText(longText, 160).length <= 160);

    const cont = formatUssdResponse("Menu", false, "africas_talking", 160, "africas_talking");
    assert.equal(await cont.text(), "CON Menu");

    const end = formatUssdResponse("Bye", true, "africas_talking", 160, "africas_talking");
    assert.equal(await end.text(), "END Bye");
  });
});

describe("Uganda MSISDN normalization and USSD PIN hashing", () => {
  it("normalizes Uganda local, national, and international formats consistently", () => {
    assert.equal(normalizeE164("0772123456"), "+256772123456");
    assert.equal(normalizeE164("0700123456"), "+256700123456");
    assert.equal(normalizeE164("772123456"), "+256772123456");
    assert.equal(normalizeE164("256772123456"), "+256772123456");
    assert.equal(normalizeE164("00256772123456"), "+256772123456");
    assert.equal(normalizeE164("+256772123456"), "+256772123456");
    assert.equal(normalizeE164("+254712345678"), "+254712345678");
  });

  it("hashes and verifies valid 4-6 digit PINs securely", () => {
    assert.equal(isValidUssdPin("1234"), true);
    assert.equal(isValidUssdPin("12"), false);
    assert.equal(isValidUssdPin("12ab"), false);

    const { pinHash, pinSalt } = hashUssdPin("4829");
    assert.notEqual(pinHash, "4829");
    assert.equal(verifyUssdPin("4829", pinHash, pinSalt), true);
    assert.equal(verifyUssdPin("0000", pinHash, pinSalt), false);
  });
});
