import { executeBatch, type DbStatement } from "../db/client.js";
import { type PlatformEnvironment } from "../lib/settings.js";
import { newId } from "../lib/ids.js";
import { creditWallet, debitWallet, isAtomicAbort, primaryWalletMovementStatements } from "../wallet/service.js";
import { creditProviderWorkWallet, providerWalletCreditStatements } from "../wallet/provider-work-wallet.js";

/** Splits a sale between the educator and Peebee. The commission is rounded down, so the educator never gets less than their share. */
export function splitPayment(amount: number, commissionPercent: number): { commission: number; payout: number } {
  const commission = Math.floor((amount * commissionPercent) / 100);
  return { commission, payout: amount - commission };
}

/**
 * Takes `amount` from the payer's wallet and pays the educator their share.
 * If paying the educator fails after the payer was charged, the payer is refunded,
 * so money is never left half-moved.
 */
export async function chargeAndPayOut(input: {
  payerId: string;
  ownerId: string;
  schoolId: string;
  amount: number;
  commissionPercent: number;
  environment: PlatformEnvironment;
  note: string;
}): Promise<{ ok: true; commission: number } | { ok: false }> {
  const balance = await debitWallet(input.payerId, input.amount, { type: "order_payment", environment: input.environment, counterpartyId: input.ownerId, note: input.note });
  if (balance === null) return { ok: false };
  const { commission, payout } = splitPayment(input.amount, input.commissionPercent);
  try {
    if (payout > 0) await creditProviderWorkWallet({
      providerType: "education",
      providerId: input.schoolId,
      amount: payout,
      environment: input.environment,
      kind: "earning",
      referenceType: "education_sale",
      referenceId: input.schoolId,
      idempotencyKey: `education-payout:${newId("edp")}`,
      actorId: input.payerId,
      note: input.note,
      legacyUserId: input.ownerId,
    });
  } catch (err) {
    await creditWallet(input.payerId, input.amount, { type: "refund", environment: input.environment, note: `Refund: ${input.note}` });
    throw err;
  }
  return { ok: true, commission };
}


/** One DB commit for the purchase, its entitlement, and both ledger entries.
 * Callers must give each logical purchase a durable unique receipt ID.
 */
export async function completeEducationSale(input: {
  payerId: string;
  ownerId: string;
  schoolId: string;
  amount: number;
  payout: number;
  environment: PlatformEnvironment;
  note: string;
  receiptId: string;
  grant: DbStatement[];
}): Promise<boolean> {
  if (input.amount === 0) {
    try {
      await executeBatch(input.grant);
      return true;
    } catch (error) {
      if (isAtomicAbort(error)) return false;
      throw error;
    }
  }
  const debit = await primaryWalletMovementStatements({
    userId: input.payerId, amount: input.amount, environment: input.environment, type: "order_payment",
    note: input.note, counterpartyId: input.ownerId, idempotencyKey: `education-buy:${input.receiptId}`,
  });
  if (!debit) return false;
  let credit: DbStatement[] = [];
  if (input.payout > 0) {
    const idempotencyKey = `education-payout:${input.receiptId}`;
    credit = (await providerWalletCreditStatements({
      providerType: "education", providerId: input.schoolId, amount: input.payout, environment: input.environment,
      idempotencyKey, referenceType: "education_sale", referenceId: input.receiptId, actorId: input.payerId, note: input.note,
    })) ?? (await primaryWalletMovementStatements({
      userId: input.ownerId, amount: input.payout, environment: input.environment, type: "adjustment",
      note: input.note, counterpartyId: input.payerId, idempotencyKey,
    }))!;
  }
  try {
    await executeBatch([...debit, ...input.grant, ...credit]);
    return true;
  } catch (error) {
    // A lost response after the commit must be resolved by looking up that receipt.
    if (isAtomicAbort(error)) return false;
    throw error;
  }
}
