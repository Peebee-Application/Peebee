/** An indicative home lease breakdown in the listing's currency, not a checkout quote. */
export function homeLeaseEstimate(data: { rate?: string; deposit?: string; pricing_currency?: string; minimum_months?: string }, monthsInput: string) {
  const whole = (value?: string) => value !== undefined && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : NaN;
  const months = whole(monthsInput);
  const monthlyRent = whole(data.rate);
  const deposit = whole(data.deposit);
  const minimumMonths = whole(data.minimum_months);
  const currency = data.pricing_currency;
  if (!Number.isSafeInteger(months) || months < 1 || !Number.isSafeInteger(minimumMonths) || minimumMonths < 1 ||
      months < minimumMonths || !Number.isSafeInteger(monthlyRent) || monthlyRent < 1 ||
      !Number.isSafeInteger(deposit) || deposit < 0 || (currency !== "UGX" && currency !== "USD")) return null;
  const firstPayment = monthlyRent + deposit;
  const remainingRent = monthlyRent * (months - 1);
  const totalRentAndDeposit = firstPayment + remainingRent;
  if (![firstPayment, remainingRent, totalRentAndDeposit].every(Number.isSafeInteger)) return null;
  return { currency, months, monthlyRent, deposit, firstPayment, remainingRent, totalRentAndDeposit };
}
