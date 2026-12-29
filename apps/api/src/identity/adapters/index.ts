/**
 * Unified Identity Capability Router.
 *
 * Dispatches each verification capability (NIN, Phone KYC, SIM Swap, TIN, KYB,
 * Document + Liveness) to whichever adapter is currently selected in Admin
 * settings (`identity_platform_v2`), with automatic sandbox mock support,
 * optional fallback (e.g. Laboremus -> Smile ID for NIRA), and Veriff kept
 * fully toggleable.
 */

import { getPlatformEnvironment } from "../../lib/settings.js";
import { isIdentityVendorConfigured, type IdentityVendorId } from "../credentials.js";
import { getIdentityPlatformPolicy } from "../routing.js";
import { documentSession as veriffDocumentSession } from "../vendors.js";
import {
  laboremusVerifyKyb,
  laboremusVerifyNin,
  laboremusVerifyPhoneKyc,
  laboremusVerifyTin,
  testLaboremusConnection,
} from "./laboremus.js";
import { smileIdStartDocumentSession, smileIdVerifyNin, testSmileIdConnection } from "./smile-id.js";
import {
  directTelcoCheckSimSwap,
  directTelcoVerifyPhoneKyc,
  testDirectTelcoConnection,
  testUgHubConnection,
  ugHubVerifyKyb,
  ugHubVerifyNin,
  ugHubVerifyTin,
} from "./institutional.js";
import {
  maskIdentifier,
  type DocumentSessionInput,
  type DocumentSessionResult,
  type KybCheckInput,
  type NinCheckInput,
  type PhoneKycInput,
  type SimSwapInput,
  type TinCheckInput,
  type VendorConnectionTestResult,
  type VerificationOutcome,
} from "./types.js";

async function useMock(selectedProvider: string): Promise<boolean> {
  if (selectedProvider === "mock") return true;
  const [world, p] = await Promise.all([getPlatformEnvironment(), getIdentityPlatformPolicy()]);
  return world === "sandbox" && p.sandboxUseMock;
}

export async function routeVerifyNin(input: NinCheckInput): Promise<VerificationOutcome> {
  const p = await getIdentityPlatformPolicy();
  if (await useMock(p.ninProvider)) {
    const valid = /^[A-Z]{2}[A-Z0-9]{12}$/i.test(input.nin.trim());
    return {
      vendor: "mock",
      state: valid ? "approved" : "declined",
      externalId: `mock-nin-${input.checkId}`,
      score: valid ? 100 : 0,
      reason: valid ? "mock_nin_verified" : "mock_nin_invalid_format",
      maskedIdentifier: maskIdentifier(input.nin),
      claims: { simulated: true },
    };
  }

  try {
    if (p.ninProvider === "nita_ughub") return await ugHubVerifyNin(input);
    if (p.ninProvider === "smile_id") return await smileIdVerifyNin(input);
    return await laboremusVerifyNin(input);
  } catch (err) {
    if (p.ninFallbackProvider === "smile_id" && p.ninProvider !== "smile_id") {
      return await smileIdVerifyNin(input);
    }
    if (p.ninFallbackProvider === "laboremus" && p.ninProvider !== "laboremus") {
      return await laboremusVerifyNin(input);
    }
    throw err;
  }
}

export async function routeVerifyPhoneKyc(input: PhoneKycInput): Promise<VerificationOutcome> {
  const p = await getIdentityPlatformPolicy();
  if (await useMock(p.phoneKycProvider)) {
    return {
      vendor: "mock",
      state: "approved",
      externalId: `mock-phone-${input.checkId}`,
      score: 100,
      reason: "mock_phone_kyc_matched",
      maskedIdentifier: maskIdentifier(input.msisdn),
      claims: { simulated: true },
    };
  }
  if (p.phoneKycProvider === "telco_direct") {
    return directTelcoVerifyPhoneKyc(input, p.simNameMatchMinScore);
  }
  return laboremusVerifyPhoneKyc(input, p.simNameMatchMinScore);
}

export async function routeCheckSimSwap(input: SimSwapInput): Promise<VerificationOutcome> {
  const p = await getIdentityPlatformPolicy();
  if (p.simSwapProvider === "off") {
    return {
      vendor: "mock",
      state: "approved",
      externalId: null,
      score: null,
      reason: "sim_swap_disabled",
      maskedIdentifier: maskIdentifier(input.msisdn),
    };
  }
  if (await useMock(p.simSwapProvider)) {
    return {
      vendor: "mock",
      state: "approved",
      externalId: `mock-simswap-${input.checkId}`,
      score: 100,
      reason: "mock_sim_swap_clear",
      maskedIdentifier: maskIdentifier(input.msisdn),
      lastSimSwapAt: null,
    };
  }
  return directTelcoCheckSimSwap(input, p.simSwapCooldownHours);
}

export async function routeVerifyTin(input: TinCheckInput): Promise<VerificationOutcome> {
  const p = await getIdentityPlatformPolicy();
  if (await useMock(p.tinProvider)) {
    const valid = /^\d{10}$/.test(input.tin.trim());
    return {
      vendor: "mock",
      state: valid ? "approved" : "declined",
      externalId: `mock-tin-${input.checkId}`,
      score: valid ? 100 : 0,
      reason: valid ? "mock_tin_active" : "mock_tin_invalid_format",
      maskedIdentifier: maskIdentifier(input.tin),
      claims: { simulated: true },
    };
  }
  if (p.tinProvider === "nita_ughub") return ugHubVerifyTin(input);
  return laboremusVerifyTin(input);
}

export async function routeVerifyKyb(input: KybCheckInput): Promise<VerificationOutcome> {
  const p = await getIdentityPlatformPolicy();
  if (await useMock(p.kybProvider)) {
    return {
      vendor: "mock",
      state: "approved",
      externalId: `mock-kyb-${input.checkId}`,
      score: 100,
      reason: "mock_kyb_verified",
      maskedIdentifier: maskIdentifier(input.registrationNumber),
      claims: { simulated: true },
    };
  }
  if (p.kybProvider === "nita_ughub") return ugHubVerifyKyb(input);
  return laboremusVerifyKyb(input);
}

export async function routeStartDocumentSession(input: DocumentSessionInput): Promise<DocumentSessionResult> {
  const p = await getIdentityPlatformPolicy();
  if (await useMock(p.documentProvider)) {
    return {
      vendor: "mock",
      externalId: `mock-doc-${input.checkId}`,
      launchUrl: null,
      sdkConfig: { simulated: true, docType: input.docType },
    };
  }
  if (p.documentProvider === "veriff") {
    const session = await veriffDocumentSession(input.checkId);
    return {
      vendor: "veriff",
      externalId: session.id,
      launchUrl: session.url,
    };
  }
  return smileIdStartDocumentSession(input);
}

export async function testIdentityVendorConnection(vendor: IdentityVendorId): Promise<VendorConnectionTestResult> {
  switch (vendor) {
    case "laboremus":
      return testLaboremusConnection();
    case "smile_id":
      return testSmileIdConnection();
    case "nita_ughub":
      return testUgHubConnection();
    case "mtn_kyc":
    case "airtel_kyc":
      return testDirectTelcoConnection(vendor);
    case "veriff":
    case "aws": {
      const ok = await isIdentityVendorConfigured(vendor);
      return {
        ok,
        vendor,
        mode: ok ? "configured" : "unconfigured",
        message: ok
          ? `${vendor.toUpperCase()} credentials are configured.`
          : `${vendor.toUpperCase()} credentials are missing.`,
      };
    }
  }
}
