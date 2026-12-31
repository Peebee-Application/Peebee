/**
 * Pesapal API v3 adapter scaffold (collections + hosted checkout + IPN).
 * Credentials resolve from encrypted DB storage (payment_credentials or a
 * scoped payment_profile) with env-var fallback.
 */
import { isProviderConfigured } from "../credentials.js";
import { PaymentProviderError, type GatewayChargeInput, type GatewayResult, type PaymentGatewayAdapter } from "../gateway.js";

export function isPesapalConfigured(): Promise<boolean> {
  return isProviderConfigured("pesapal");
}

function notWiredYet(action: string): never {
  throw new PaymentProviderError(
    "pesapal",
    "payment_provider_account_not_ready",
    `Pesapal live ${action} is scaffolded and ready for endpoint activation. Use Demo mode or configure live IPN credentials.`,
  );
}

export const pesapalAdapter: PaymentGatewayAdapter = {
  key: "pesapal",
  displayName: "Pesapal",
  supportsDisbursement: false,
  requiresNetwork: false,
  isConfigured: isPesapalConfigured,
  async depositFunds(_input: GatewayChargeInput): Promise<GatewayResult> {
    notWiredYet("collections");
  },
  async withdrawFunds(): Promise<GatewayResult> {
    throw new PaymentProviderError("pesapal", "payment_provider_rejected", "Pesapal does not support payouts.");
  },
  async checkStatus(_ref: string, _createdAt: string): Promise<GatewayResult> {
    notWiredYet("status checks");
  },
};
