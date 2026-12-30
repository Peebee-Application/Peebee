import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clampUssdText, formatUssdResponse, parseUssdPayload } from "./adapter.js";
import { hashUssdPin, isValidUssdPin, verifyUssdPin } from "./pin.js";

describe("Clarion USSD adapter", () => {
  it("strips only leading shortcode prefix and NEVER corrupts amounts containing shortcode digits", () => {
    const req = parseUssdPayload(
      { sessionId: "S1", msisdn: "+256700000001", text: "*2719*1234*3*2*12719#" },
      "*2719#",
    );
    assert.deepEqual(req.segments, ["1234", "3", "2", "12719"]);
    assert.equal(req.latestSegment, "12719");
  });

  it("handles direct telco Freeflow headers cleanly", async () => {
    const cont = formatUssdResponse("Hello", false, "freeflow", 160);
    assert.equal(cont.headers.get("Freeflow"), "FC");
    assert.equal(await cont.text(), "Hello");

    const end = formatUssdResponse("Done", true, "freeflow", 160);
    assert.equal(end.headers.get("Freeflow"), "FB");
    assert.equal(await end.text(), "Done");
  });

  it("handles Africa's Talking CON/END prefixes and clamps to screen budget", async () => {
    const longText = "A".repeat(220);
    assert.ok(clampUssdText(longText, 160).length <= 160);

    const cont = formatUssdResponse("Menu", false, "africas_talking", 160);
    assert.equal(await cont.text(), "CON Menu");

    const end = formatUssdResponse("Bye", true, "africas_talking", 160);
    assert.equal(await end.text(), "END Bye");
  });
});

describe("Clarion USSD PIN hashing", () => {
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
