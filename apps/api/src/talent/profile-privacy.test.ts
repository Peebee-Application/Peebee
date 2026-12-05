import assert from "node:assert/strict";
import test from "node:test";
import { EMPTY_CV, toCustomerWorker } from "./customer-view.js";

test("profile serializer never copies a supplied phone number into a public worker", () => {
  for (const withCv of [true, false]) {
    const view = toCustomerWorker({ id: "worker", name: "Sample worker", phone: "+256700123456" }, EMPTY_CV, false, { withCv });
    assert.equal(view.phone, null);
    assert.equal(JSON.stringify(view).includes("+256700123456"), false);
  }
});

