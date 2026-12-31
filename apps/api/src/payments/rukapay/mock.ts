import type { GatewayChargeInput, GatewayResult, PaymentGatewayAdapter } from "../gateway.js";

function simulatedStatus(createdAt: string): GatewayResult["status"] {
  const created = Date.parse(createdAt.includes("T") ? createdAt : `${createdAt.replace(" ", "T")}Z`);
  if (!Number.isFinite(created)) return "SUCCEEDED";
  return Date.now() - created >= 1500 ? "SUCCEEDED" : "PENDING";
}

export const mockRukapayAdapter: PaymentGatewayAdapter = {
  key: "rukapay_mock",
  displayName: "RukaPay (Simulated)",
  supportsDisbursement: true,
  requiresNetwork: true,
  async isConfigured() {
    return true;
  },
  async depositFunds(input: GatewayChargeInput): Promise<GatewayResult> {
    return {
      status: "PENDING",
      transactionReference: `rkp-sim-${input.referenceId}`,
      statusMessage: "Simulated RukaPay collection initiated",
    };
  },
  async withdrawFunds(input: GatewayChargeInput): Promise<GatewayResult> {
    return {
      status: "PENDING",
      transactionReference: `rkp-out-${input.referenceId}`,
      statusMessage: "Simulated RukaPay payout initiated",
    };
  },
  async checkStatus(transactionReference: string, createdAt: string): Promise<GatewayResult> {
    return { status: simulatedStatus(createdAt), transactionReference };
  },
};
