import assert from "node:assert/strict";
import test from "node:test";
import type { CustomerWallet, CustomerWalletSummary, WalletShares } from "@peebee/shared";
import { loadHomeWallet } from "./home-wallet-loading";

test("balance is published while account details and shares are still pending", async () => {
  let finishAccounts!: (value: { wallets: CustomerWalletSummary[] }) => void;
  let finishShares!: (value: WalletShares) => void;
  const wallet: CustomerWallet = { balance: 6000, cap: 2000000, verified: true, ledger: [] };
  const seen: string[] = [];
  const pending = loadHomeWallet({
    getWallet: async () => wallet,
    getWallets: () => new Promise(resolve => { finishAccounts = resolve; }),
    getWalletShares: () => new Promise(resolve => { finishShares = resolve; }),
  }, {
    wallet: value => { assert.equal(value.balance, 6000); seen.push("balance"); },
    accounts: () => seen.push("accounts"), shares: () => seen.push("shares"),
    failed: section => seen.push(`failed:${section}`), settled: () => {},
  });
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(seen, ["balance"]);
  finishAccounts({ wallets: [] }); finishShares({ granted: [], received: [] });
  await pending;
  assert.deepEqual(seen, ["balance", "accounts", "shares"]);
});

test("an optional section failure keeps the balance and identifies the failed section", async () => {
  const seen: string[] = [];
  await loadHomeWallet({
    getWallet: async () => ({ balance: 6000, cap: 2000000, verified: true, ledger: [] }),
    getWallets: async () => { throw new Error("timeout"); },
    getWalletShares: async () => ({ granted: [], received: [] }),
  }, { wallet: () => seen.push("balance"), accounts: () => {}, shares: () => seen.push("shares"), failed: section => seen.push(section), settled: () => {} });
  assert.ok(seen.includes("balance")); assert.ok(seen.includes("accounts")); assert.ok(seen.includes("shares"));
});
