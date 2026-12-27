export function reviewedReturnInput(input: { disputed: boolean; reason: string; claim: string; deposit: number; pin: string; physicalReturn: boolean }): { claim: number; options: { returnPin?: string; disputed?: boolean; disputeReason?: string; keysReturned: boolean } } | null {
  const claim = Number(input.claim || 0);
  if (!Number.isSafeInteger(claim) || claim < 0 || claim > input.deposit) return null;
  if (input.disputed) {
    const reason = input.reason.trim();
    if (reason.length < 5 || reason.length > 500) return null;
    return { claim, options: { disputed: true, disputeReason: reason, keysReturned: input.physicalReturn } };
  }
  if (!input.physicalReturn || !/^\d{6}$/.test(input.pin) || claim !== 0) return null;
  return { claim: 0, options: { returnPin: input.pin, keysReturned: true } };
}
