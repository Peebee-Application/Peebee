"use client";

import { formatUgx } from "../../lib/order-display";
import { isMovementPending, walletMovementStatus } from "../../lib/wallet-movement";

export function WalletMovementHistory({
  topups = [], withdrawals = [], topupCheck, cashoutCheck, busy = false,
}: {
  topups?: Array<{ id: string; amount: number; status: string }>;
  withdrawals?: Array<{ id: string; amount: number; status: string }>;
  topupCheck?: (id: string) => void;
  cashoutCheck?: (id: string) => void;
  busy?: boolean;
}) {
  const entries = [
    ...topups.slice(0, 4).map((row) => ({ ...row, kind: "topup" as const, label: "Top-up", check: topupCheck })),
    ...withdrawals.slice(0, 4).map((row) => ({ ...row, kind: "cashout" as const, label: "Cash out", check: cashoutCheck })),
  ];
  if (!entries.length) return null;
  return (
    <ul className="mb-3 space-y-2 text-sm" aria-label="Recent wallet payment status">
      {entries.map(({ id, amount, status, kind, label, check }) => (
        <li key={id} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-faint)] px-3 py-2">
          <div><p className="font-semibold text-ink">{label} · {formatUgx(amount)}</p><p className="text-ink-500">{walletMovementStatus(kind, status)}</p></div>
          {check && isMovementPending(status) && <button type="button" disabled={busy} onClick={() => check(id)} className="text-xs font-bold text-ink disabled:opacity-50">Check status</button>}
        </li>
      ))}
    </ul>
  );
}
