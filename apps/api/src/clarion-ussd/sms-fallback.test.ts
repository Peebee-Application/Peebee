import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseInboundSmsPayload, resolveSmsCommand } from "./sms-fallback.js";

const KEYWORDS: Record<string, string[]> = {
  bal: ["BAL", "BALANCE", "PASSBOOK"],
  sale: ["SALE", "SOLD", "INCOME", "NTUNZE"],
  spend: ["SPEND", "EXP", "BUY"],
  home: ["HOME", "FAMILY", "AWAKA"],
  confirm: ["CONFIRM", "OK", "YES", "KAKASA"],
  dispute: ["DISPUTE", "NO", "WAKANYA"],
  save: ["SAVE", "TEREKA"],
  repay: ["REPAY", "PAY", "SASULA"],
  help: ["HELP", "INFO", "MENU"],
};

describe("Clarion inbound SMS fallback parser", () => {
  it("resolves English and Luganda keyword aliases strictly", () => {
    assert.equal(resolveSmsCommand("ntunze", KEYWORDS), "sale");
    assert.equal(resolveSmsCommand("KAKASA", KEYWORDS), "confirm");
    assert.equal(resolveSmsCommand("tereka", KEYWORDS), "save");
    assert.equal(resolveSmsCommand("UNKNOWN", KEYWORDS), "unknown");
  });

  it("extracts and redacts PIN when PIN requirement is ON", () => {
    const bal = parseInboundSmsPayload(
      { from: "0772123456", text: "BAL 4829", id: "MSG-1" },
      KEYWORDS,
      true,
    );
    assert.equal(bal.command, "bal");
    assert.equal(bal.pin, "4829");
    assert.equal(bal.redactedText, "BAL [PIN]");

    const sale = parseInboundSmsPayload(
      { from: "+256700123456", text: "NTUNZE 45000 4829", SmsSid: "SM123" },
      KEYWORDS,
      true,
    );
    assert.equal(sale.provider, "twilio");
    assert.equal(sale.command, "sale");
    assert.equal(sale.arg, "45000");
    assert.equal(sale.pin, "4829");
    assert.equal(sale.redactedText, "NTUNZE 45000 [PIN]");
  });

  it("allows PIN-less commands when Admin toggles PIN requirement OFF", () => {
    const sale = parseInboundSmsPayload(
      { from: "0750111222", text: "SALE 25000", id: "MSG-2" },
      KEYWORDS,
      false,
    );
    assert.equal(sale.command, "sale");
    assert.equal(sale.arg, "25000");
    assert.equal(sale.pin, null);
    assert.equal(sale.redactedText, "SALE 25000");
  });
});
