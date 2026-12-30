"use client";
import { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { request, TOKEN_KEY } from "../../lib/api";
import { ProviderShell } from "../components/ProviderShell";
import "@aws-amplify/ui-react-liveness/styles.css";
const Detector = dynamic(() => import("@aws-amplify/ui-react-liveness").then((m) => m.FaceLivenessDetectorCore), { ssr: false });
type Status = {
  available: boolean;
  world: string;
  enabled: boolean;
  mandatory: boolean;
  passkeys: boolean;
  keys: { id: string; created_at: number }[];
  verified: boolean;
  review: boolean;
  pending?: string;
  reason?: string;
  attemptsLeft: number;
  latest?: string;
  kind: string;
  consent: string;
  version: string;
  retention: number;
};
type Camera = { id: string; region: string; credentials: { accessKeyId: string; secretAccessKey: string; sessionToken: string } };
const call = <T,>(path: string, body?: unknown) => request<T>("/identity/" + path, localStorage.getItem(TOKEN_KEY), body);
export default function Identity() {
  const [s, set] = useState<Status>(),
    [camera, show] = useState<Camera>(),
    [busy, working] = useState(false),
    [error, say] = useState(""),
    [agree, consent] = useState(false),
    [password, secret] = useState("");
  useEffect(() => {
    if (!localStorage.getItem(TOKEN_KEY)) {
      location.replace("/?next=/identity");
      return;
    }
    call<Status>("me")
      .then(set)
      .catch(() => say("Unable to load identity settings. Sign in again or try later."));
  }, []);
  async function run(work: () => Promise<unknown>) {
    working(true);
    say("");
    try {
      await work();
      set(await call<Status>("me"));
      consent(false);
    } catch (e) {
      say(e instanceof Error ? e.message : "Please try again.");
    } finally {
      working(false);
    }
  }
  async function start() {
    const check = await call<{ id: string; vendor: string; session: Camera & { url: string } }>("start", {
      consent: agree,
      version: s?.version,
    });
    if (check.vendor === "veriff") location.assign(check.session.url);
    if (check.vendor === "aws") show(check.session);
  }
  function complete(outcome?: string) {
    show(undefined);
    void run(() => call(s?.pending + "/complete", { outcome }));
  }
  async function enrol() {
    const { startRegistration } = await import("@simplewebauthn/browser");
    const { id, options } = await call<{ id: string; options: PublicKeyCredentialCreationOptionsJSON }>("keys/register", {});
    const response = await startRegistration({ optionsJSON: options });
    await call("keys/save", { id, password, response });
  }
  const sim = s?.world === "sandbox",
    button = "pv-button pv-button--ink";
  return (
    <ProviderShell context="Provider identity" active="account">
      <main id="main" className="pv-main pv-settings">
        <header className="pv-page-head">
          <div>
            <p className="pv-kicker">Peebee Provider</p>
            <h1 className="pv-title">Provider identity</h1>
          </div>
        </header>
        <p role="status">{error || (!s ? "Loading…" : "")}</p>
        {s && (
          <div className="pv-cols-2">
            <section className="pv-col pv-card p-5">
              <h2 className="text-lg font-bold">
                {sim
                  ? "Sandbox · simulated checks"
                  : s.mandatory
                    ? "Identity checks for selected services"
                    : "Optional identity checks"}
              </h2>
              {sim && <p>No camera or ID needed. These results only apply in practice.</p>}
              {!s.enabled ? (
                <p>Identity checks are currently off. You can continue using your account.</p>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="pv-label">Check status</span>
                    <span className={`pv-chip ${s.verified ? "pv-chip--approved" : s.latest === "declined" ? "pv-chip--rejected" : s.review || s.pending ? "pv-chip--pending" : "pv-chip--gold"}`}>
                      {s.review
                        ? "Waiting for review"
                        : s.pending
                          ? "Check in progress"
                          : s.verified
                            ? "Identity confirmed"
                            : s.latest === "declined"
                              ? "Check declined"
                              : s.reason
                                ? "A new check is needed"
                                : "Ready to verify"}
                    </span>
                  </div>
                  {s.pending ? (
                    <>
                      {!s.review &&
                        (sim ? (
                          <div className="pv-actions">
                            {["approved", "declined", "review", "mismatch", "duplicate"].map((o) => (
                              <button className="pv-button" key={o} disabled={busy} onClick={() => complete(o)}>
                                Simulate {o}
                              </button>
                            ))}
                          </div>
                        ) : camera ? (
                          <Detector
                            sessionId={camera.id}
                            region={camera.region}
                            config={{ credentialProvider: async () => camera.credentials }}
                            onAnalysisComplete={async () => complete()}
                            onError={() => {
                              show(undefined);
                              say("Camera check interrupted. Refresh the result or wait for the session to expire.");
                            }}
                          />
                        ) : (
                          <p>
                            Return here after your check. If interrupted, wait for this session to expire before starting again.
                          </p>
                        ))}
                      <button
                        className="pv-button"
                        disabled={busy}
                        onClick={() => (s.kind === "liveness" && !sim && !s.review ? complete() : void run(async () => {}))}
                      >
                        Refresh result
                      </button>
                    </>
                  ) : (
                    <>
                      <p>
                        {sim
                          ? "Simulate a check to try the provider experience."
                          : s.kind === "document"
                            ? "Have a government ID ready and allow camera access for a live selfie."
                            : "Use your camera for a live selfie to match your verified ID."}
                      </p>
                      <p>Peebee keeps check records for {s.retention} days. Photos and video stay out of the Peebee database.</p>
                      <label className="flex gap-3 items-start">
                        <input type="checkbox" checked={agree} onChange={(e) => consent(e.target.checked)} />
                        {sim ? "I agree to run this simulation." : s.consent}
                      </label>
                      <button className={button} disabled={!agree || busy || !s.attemptsLeft} onClick={() => void run(start)}>
                        {s.kind === "document" ? "Check ID and selfie" : "Check live selfie"}
                      </button>
                      {!s.attemptsLeft && <p>Retry limit reached. Wait or contact support.</p>}
                    </>
                  )}
                </>
              )}
              {s.latest && s.latest !== "revoked" && (
                <button
                  className="pv-button"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        "Revoke identity checks and remove Peebee’s verification references? This can affect access to new work.",
                      )
                    ) {
                      show(undefined);
                      void run(() => call("withdraw", {}));
                    }
                  }}
                >
                  Withdraw consent
                </button>
              )}
            </section>
            {s.passkeys && (
              <section className="pv-col pv-card p-5">
                <h2 className="text-lg font-bold">Passkeys</h2>
                <p>Sign in with your device lock, fingerprint or face. You’ll still need a live check when required.</p>
                {s.keys.map((k) => (
                  <button
                    className="pv-button"
                    disabled={busy}
                    key={k.id}
                    onClick={() => void run(() => call("keys/remove", { id: k.id }))}
                  >
                    Remove key added {new Date(k.created_at * 1000).toLocaleDateString()}
                  </button>
                ))}
                <label>
                  Current password
                  <input
                    className="w-full p-3 rounded-xl"
                    autoComplete="current-password"
                    type="password"
                    value={password}
                    onChange={(e) => secret(e.target.value)}
                  />
                </label>
                <button
                  className={button}
                  disabled={busy || !password}
                  onClick={() => {
                    secret("");
                    void run(enrol);
                  }}
                >
                  Add passkey
                </button>
              </section>
            )}
          </div>
        )}
      </main>
    </ProviderShell>
  );
}
