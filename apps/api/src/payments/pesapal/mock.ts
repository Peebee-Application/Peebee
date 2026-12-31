import type { GatewayChargeInput, GatewayResult, PaymentGatewayAdapter } from "../gateway.js";

function simulatedStatus(createdAt: string): GatewayResult["status"] {
  const created = Date.parse(createdAt.includes("T") ? createdAt : `${createdAt.replace(" ", "T")}Z`);
  if (!Number.isFinite(created)) return "SUCCEEDED";
  return Date.now() - created >= 1500 ? "SUCCEEDED" : "PENDING";
}

export const mockPesapalAdapter: PaymentGatewayAdapter = {
  key: "pesapal_mock",
  displayName: "Pesapal (Simulated)",
  supportsDisbursement: false,
  requiresNetwork: false,
  async isConfigured() {
    return true;
  },
  async depositFunds(input: GatewayChargeInput): Promise<GatewayResult> {
    return {
      status: "PENDING",
      transactionReference: `psp-sim-${input.referenceId}`,
      statusMessage: "Simulated Pesapal v3 order created",
    };
  },
  async withdrawFunds(): Promise<GatewayResult> {
    return { status: "FAILED", transactionReference: "unsupported", statusMessage: "Pesapal payouts are not enabled" };
  },
  async checkStatus(transactionReference: string, createdAt: string): Promise<GatewayResult> {
    return { status: simulatedStatus(createdAt), transactionReference };
  },
};
