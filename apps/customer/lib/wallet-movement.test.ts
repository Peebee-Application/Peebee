import assert from "node:assert/strict";
import test from "node:test";
import { clearWalletAttempt, isMovementPending, walletAttemptKey, walletMovementStatus } from "./wallet-movement.js";

test("wallet attempt key is stable on retry, separated by account and movement, and cleared on a confirmed outcome", () => {
  const values = new Map<string, string>();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) },
  });
  try {
    const first = walletAttemptKey("cashout", "fixture-a");
    assert.equal(first, walletAttemptKey("cashout", "fixture-a"));
    assert.notEqual(first, walletAttemptKey("topup", "fixture-a"));
    assert.notEqual(first, walletAttemptKey("cashout", "fixture-b"));
    clearWalletAttempt("cashout", "fixture-a");
    assert.notEqual(first, walletAttemptKey("cashout", "fixture-a"));
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("wallet confirmation language distinguishes pending, in review, credited, paid, and refund", () => {
  assert.equal(isMovementPending("review"), true);
  assert.equal(isMovementPending("pending"), true);
  assert.equal(isMovementPending("successful"), false);
  assert.equal(walletMovementStatus("cashout", "pending"), "Waiting for confirmation");
  assert.equal(walletMovementStatus("cashout", "failed"), "Returned to wallet");
  assert.equal(walletMovementStatus("topup", "failed"), "Not added");
  assert.equal(walletMovementStatus("topup", "successful"), "Added to wallet");
});
