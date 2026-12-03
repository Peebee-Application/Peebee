import type { CustomerWallet, CustomerWalletSummary, WalletShares } from "@peebee/shared";

export type WalletSection = "balance" | "accounts" | "shares";
type WalletReads = {
  getWallet(): Promise<CustomerWallet>;
  getWallets(): Promise<{ wallets: CustomerWalletSummary[] }>;
  getWalletShares(): Promise<WalletShares>;
};

/** Publish each section as it arrives; an optional section never holds up money. */
export async function loadHomeWallet(reads: WalletReads, callbacks: {
  wallet(value: CustomerWallet): void;
  accounts(value: CustomerWalletSummary[]): void;
  shares(value: WalletShares): void;
  failed(section: WalletSection): void;
  settled(section: WalletSection): void;
}): Promise<void> {
  await Promise.all([
    reads.getWallet().then(callbacks.wallet).catch(() => callbacks.failed("balance")).finally(() => callbacks.settled("balance")),
    reads.getWallets().then(value => callbacks.accounts(value.wallets)).catch(() => callbacks.failed("accounts")).finally(() => callbacks.settled("accounts")),
    reads.getWalletShares().then(callbacks.shares).catch(() => callbacks.failed("shares")).finally(() => callbacks.settled("shares")),
  ]);
}
