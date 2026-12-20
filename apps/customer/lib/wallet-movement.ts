type Kind = "topup" | "cashout";
function storageKey(kind: Kind, owner?: string) { return owner ? `peebee-wallet-attempt:${owner}:${kind}` : null; }

/** Only an opaque attempt key is stored. Phone, PIN and card data stay out of storage. */
export function walletAttemptKey(kind: Kind, owner?: string) {
  const key = storageKey(kind, owner);
  const fresh = globalThis.crypto?.randomUUID?.() ?? `wallet-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    if (!key) return fresh;
    const saved = localStorage.getItem(key);
    if (saved) return saved;
    localStorage.setItem(key, fresh);
  } catch { /* the server also deduplicates outstanding equivalent requests */ }
  return fresh;
}

export function clearWalletAttempt(kind: Kind, owner?: string) {
  const key = storageKey(kind, owner);
  try { if (key) localStorage.removeItem(key); } catch { /* keep the server attempt */ }
}

export function isMovementPending(status: string) {
  return status === "pending" || status === "review";
}

export function walletMovementStatus(kind: Kind, status: string) {
  if (status === "review") return "In review";
  if (status === "pending") return "Waiting for confirmation";
  if (status === "successful") return kind === "topup" ? "Added to wallet" : "Paid out";
  if (status === "failed" || status === "rejected") return kind === "topup" ? "Not added" : "Returned to wallet";
  return "Check status";
}
