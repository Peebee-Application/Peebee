/**
 * PayWay Uganda adapter scaffold (collections, payouts & wide biller network).
 */
import { isProviderConfigured } from "../credentials.js";
import { PaymentProviderError, type GatewayChargeInput, type GatewayResult, type PaymentGatewayAdapter } from "../gateway.js";

export function isPaywayConfigured(): Promise<boolean> {
  return isProviderConfigured("payway");
}

function notWiredYet(action: string): never {
  throw new PaymentProviderError(
    "payway",
    "payment_provider_account_not_ready",
    `PayWay live ${action} is scaffolded and ready for endpoint activation. Use Demo mode while completing onboarding.`,
  );
}

export const paywayAdapter: PaymentGatewayAdapter = {
  key: "payway",
  displayName: "PayWay",
  supportsDisbursement: true,
  requiresNetwork: false,
  isConfigured: isPaywayConfigured,
  async depositFunds(_input: GatewayChargeInput): Promise<GatewayResult> {
    notWiredYet("collections");
  },
  async withdrawFunds(_input: GatewayChargeInput): Promise<GatewayResult> {
    notWiredYet("payouts");
  },
  async checkStatus(_ref: string, _createdAt: string): Promise<GatewayResult> {
    notWiredYet("status checks");
  },
};
