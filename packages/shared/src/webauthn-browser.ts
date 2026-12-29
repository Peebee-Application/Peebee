/**
 * Lightweight, zero-dependency browser WebAuthn (Passkey / Biometrics) helpers
 * for cross-app Peebee Passkey enrollment and wallet/profile step-up assertions.
 */

function fromBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const raw = atob(padded);
  const buf = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.credentials?.get === "function" &&
    typeof navigator.credentials?.create === "function"
  );
}

export async function runPasskeyAssertion(options: {
  challenge: string;
  rpId?: string;
  timeout?: number;
  userVerification?: UserVerificationRequirement;
  allowCredentials?: Array<{ id: string; type?: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }>;
}): Promise<Record<string, unknown>> {
  if (!isWebAuthnSupported()) {
    throw new Error("Biometric passkeys are not supported on this device or browser.");
  }
  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: fromBase64Url(options.challenge),
    ...(options.rpId ? { rpId: options.rpId } : {}),
    ...(options.timeout ? { timeout: options.timeout } : {}),
    userVerification: options.userVerification ?? "required",
    ...(options.allowCredentials?.length
      ? {
          allowCredentials: options.allowCredentials.map((c) => ({
            id: fromBase64Url(c.id),
            type: c.type ?? "public-key",
            ...(c.transports ? { transports: c.transports } : {}),
          })),
        }
      : {}),
  };

  const cred = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Biometric verification was canceled.");
  const res = cred.response as AuthenticatorAssertionResponse;
  return {
    id: cred.id,
    rawId: toBase64Url(cred.rawId),
    type: cred.type,
    clientExtensionResults: cred.getClientExtensionResults?.() ?? {},
    response: {
      authenticatorData: toBase64Url(res.authenticatorData),
      clientDataJSON: toBase64Url(res.clientDataJSON),
      signature: toBase64Url(res.signature),
      ...(res.userHandle ? { userHandle: toBase64Url(res.userHandle) } : {}),
    },
  };
}

export async function runPasskeyRegistration(options: {
  challenge: string;
  rp: { name: string; id?: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  attestation?: AttestationConveyancePreference;
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  excludeCredentials?: Array<{ id: string; type?: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }>;
}): Promise<Record<string, unknown>> {
  if (!isWebAuthnSupported()) {
    throw new Error("Biometric passkeys are not supported on this device or browser.");
  }
  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: fromBase64Url(options.challenge),
    rp: options.rp,
    user: {
      id: fromBase64Url(options.user.id),
      name: options.user.name,
      displayName: options.user.displayName,
    },
    pubKeyCredParams: options.pubKeyCredParams,
    ...(options.timeout ? { timeout: options.timeout } : {}),
    ...(options.attestation ? { attestation: options.attestation } : {}),
    ...(options.authenticatorSelection ? { authenticatorSelection: options.authenticatorSelection } : {}),
    ...(options.excludeCredentials?.length
      ? {
          excludeCredentials: options.excludeCredentials.map((c) => ({
            id: fromBase64Url(c.id),
            type: c.type ?? "public-key",
            ...(c.transports ? { transports: c.transports } : {}),
          })),
        }
      : {}),
  };

  const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Passkey setup was canceled.");
  const res = cred.response as AuthenticatorAttestationResponse;
  return {
    id: cred.id,
    rawId: toBase64Url(cred.rawId),
    type: cred.type,
    clientExtensionResults: cred.getClientExtensionResults?.() ?? {},
    response: {
      attestationObject: toBase64Url(res.attestationObject),
      clientDataJSON: toBase64Url(res.clientDataJSON),
      ...(typeof res.getTransports === "function" ? { transports: res.getTransports() } : {}),
    },
  };
}
