export type BillCategoryId = "utilities" | "airtime" | "pay_tv" | "internet" | "solar" | "school" | "gov";

export type BillValidationInput = {
  billerCode: string;
  customerRef: string;
  mode?: "a" | "b";
};

export type BillValidationResult = {
  valid: boolean;
  customerName: string;
  customerRef: string;
  accountType: "prepaid" | "postpaid" | "airtime" | "data" | "active";
  amountDue?: number;
  message?: string;
};

export type BillExecutionInput = {
  referenceId: string;
  billerCode: string;
  customerRef: string;
  amount: number;
  currency: string;
  mode?: "a" | "b";
  customerName?: string;
  profileId?: string | null;
};

export type BillExecutionStatus = "paid" | "pending" | "failed" | "unknown";

export type BillExecutionResult = {
  status: BillExecutionStatus;
  providerRef: string;
  statusMessage?: string;
  tokenValue?: string;
  tokenUnits?: string;
};

export interface BillPaymentAdapter {
  key: string;
  displayName: string;
  validateCustomer(input: BillValidationInput): Promise<BillValidationResult>;
  initiateBillPayment(input: BillExecutionInput): Promise<BillExecutionResult>;
  checkStatus(providerRef: string, createdAt: string): Promise<BillExecutionResult>;
}
