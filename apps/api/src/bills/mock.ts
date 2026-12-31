import { findBiller } from "./catalog.js";
import type { BillExecutionInput, BillExecutionResult, BillPaymentAdapter, BillValidationInput, BillValidationResult } from "./gateway.js";

function generateMockToken(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const digits: string[] = [];
  let n = Math.abs(hash);
  for (let i = 0; i < 20; i += 1) {
    n = Math.imul(n ^ (i + 17), 1103515245) + 12345;
    digits.push(String(Math.abs(n) % 10));
  }
  return digits.join("").match(/.{1,4}/g)?.join(" ") ?? "4821 9034 1172 8840 5512";
}

export const mockBillPaymentAdapter: BillPaymentAdapter = {
  key: "bills_mock",
  displayName: "Bills Simulator",
  async validateCustomer(input: BillValidationInput): Promise<BillValidationResult> {
    const biller = findBiller(input.billerCode);
    if (!biller) {
      return { valid: false, customerName: "", customerRef: input.customerRef, accountType: "active", message: "Unknown biller" };
    }
    const clean = input.customerRef.replace(/\s+/g, "");
    if (clean.length < 6) {
      return { valid: false, customerName: "", customerRef: input.customerRef, accountType: "active", message: "Enter a valid account or meter number" };
    }
    const isPostpaid = biller.id === "uedcl" && input.mode === "b";
    const isAirtimeData = biller.category === "airtime";
    const accountType: BillValidationResult["accountType"] =
      biller.token && !isPostpaid ? "prepaid"
      : isPostpaid ? "postpaid"
      : isAirtimeData ? (input.mode === "b" ? "data" : "airtime")
      : "active";
    return {
      valid: true,
      customerName: biller.sampleCustomer,
      customerRef: input.customerRef.trim(),
      accountType,
      amountDue: biller.sampleDue && (!biller.modes || isPostpaid || biller.id !== "uedcl") ? biller.sampleDue : undefined,
    };
  },
  async initiateBillPayment(input: BillExecutionInput): Promise<BillExecutionResult> {
    const biller = findBiller(input.billerCode);
    const isPostpaid = biller?.id === "uedcl" && input.mode === "b";
    const hasToken = !!biller?.token && !isPostpaid;
    const units = hasToken
      ? biller?.category === "solar"
        ? `${Math.max(1, Math.round(input.amount / 2000))} days`
        : `${(input.amount / 640).toFixed(1)} kWh`
      : undefined;
    return {
      status: "paid",
      providerRef: `sim-bill-${input.referenceId}`,
      statusMessage: "Simulated bill payment confirmed",
      tokenValue: hasToken ? generateMockToken(`${input.referenceId}:${input.customerRef}`) : undefined,
      tokenUnits: units,
    };
  },
  async checkStatus(providerRef: string): Promise<BillExecutionResult> {
    return { status: "paid", providerRef, statusMessage: "Simulated status confirmed" };
  },
};
