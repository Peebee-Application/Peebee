export { quoteStayWindow as stayQuote } from "@peebee/shared";

export function stayPayout(totalUgx: number, hostFeeBps: number) {
  const feeUgx = Math.round(totalUgx * hostFeeBps / 10_000);
  return { hostFeeBps, feeUgx, hostNetUgx: totalUgx - feeUgx };
}
