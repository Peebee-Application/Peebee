"use client";
import { useEffect, useState } from "react";
import { request } from "../../lib/api";
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
export function PasskeyLogin({ accept }: { accept: (result: { token: string }) => Promise<void> }) {
  const [enabled, set] = useState(false),
    [busy, working] = useState(false),
    [error, say] = useState("");
  useEffect(() => {
    if (window.PublicKeyCredential)
      request<{ enabled: boolean }>("/identity/keys/options", null)
        .then((r) => set(r.enabled))
        .catch(() => {});
  }, []);
  async function login() {
    working(true);
    say("");
    try {
      const { startAuthentication } = await import("@simplewebauthn/browser");
      const { id, options } = await request<{ id: string; options: PublicKeyCredentialRequestOptionsJSON }>(
        "/identity/keys/login",
        null,
        {},
      );
      const response = await startAuthentication({ optionsJSON: options });
      await accept(await request<{ token: string }>("/identity/keys/authenticate", null, { id, response }));
    } catch {
      say("Passkey sign-in did not finish. Try again or use your password.");
    } finally {
      working(false);
    }
  }
  return enabled ? (
    <>
      <button type="button" className="pv-button pv-button--block" disabled={busy} onClick={login}>
        Sign in with a passkey
      </button>
      <p role="status">{error}</p>
    </>
  ) : null;
}
