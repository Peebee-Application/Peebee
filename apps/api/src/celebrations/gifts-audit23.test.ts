import assert from "node:assert/strict";
import test from "node:test";
import { GIFT_RECIPIENT_BASIS, GIFT_RECIPIENT_DISCLOSURE } from "./gifts.js";

test("CEL-DA01: recipient basis explicitly identifies event owner wallet and RSVP refund boundary", () => {
  assert.equal(GIFT_RECIPIENT_BASIS, "event_owner_wallet");
  assert.match(GIFT_RECIPIENT_DISCLOSURE, /event owner/i);
  assert.match(GIFT_RECIPIENT_DISCLOSURE, /celebrant/i);
  assert.match(GIFT_RECIPIENT_DISCLOSURE, /RSVP/i);
  assert.doesNotMatch(GIFT_RECIPIENT_DISCLOSURE, /\+?\d{7,}/);
});
