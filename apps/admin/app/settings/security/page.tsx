"use client";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";
type SecurityEvent = {
  id: string;
  created_at: string;
  actor_kind: string;
  event: string;
};
export default function SecuritySettings() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<Record<
      string,
      boolean | number
    > | null>(null),
    [ready, setReady] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [events, setEvents] = useState<SecurityEvent[]>([]);
  async function load() {
    const result = await api.getSecurityPolicy();
    setSettings(result.settings);
    setReady(result.ready);
    setEvents((await api.getSecurityEvents()).events);
  }
  useEffect(() => {
    void api
      .getSecurityPolicy()
      .then(async (result) => {
        setSettings(result.settings);
        setReady(result.ready);
        setEvents((await api.getSecurityEvents()).events);
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="space-y-5 p-5">
      <h1 className="admin-title">Authenticator and payment security</h1>
      <p>
        Enroll an authenticator on your own device and save its recovery codes.
        Password-only tokens cannot access an enrolled account. Payment
        approvals apply once to the exact request and expire quickly.
      </p>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await api.manageAccountSecurity();
            await load();
          })
        }
      >
        Manage my authenticator
      </button>
      <button
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await api.me();
            setNotice("This session is verified.");
          })
        }
      >
        Verify this session
      </button>
      {!ready && (
        <p>
          Security setup is incomplete. Contact the platform operator before
          activating these controls.
        </p>
      )}
      {settings && (
        <section className="space-y-3 rounded-2xl border border-ink/10 p-4">
          <h2>Server policy</h2>
          <p>
            Only a super administrator can save these settings. Enroll your own
            authenticator before requiring it for staff. Google-only accounts
            need a Peebee password or authenticator for protected payments.
            Older clients must update to handle confirmation.
          </p>
          {Object.entries(settings).map(([key, value]) => (
            <label
              key={key}
              className="flex items-center justify-between gap-3"
            >
              <span>{key.replace(/([A-Z])/g, " $1")}</span>
              <input
                aria-label={key}
                type={typeof value === "boolean" ? "checkbox" : "number"}
                {...(typeof value === "boolean"
                  ? { checked: value }
                  : { value })}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    [key]:
                      typeof value === "boolean"
                        ? e.target.checked
                        : Number(e.target.value),
                  })
                }
              />
            </label>
          ))}
          <button
            disabled={busy || !ready || user?.adminRole !== "super_admin"}
            onClick={() =>
              void run(async () => {
                await api.setSecurityPolicy(settings);
                setNotice("Security policy saved and audited.");
                await load();
              })
            }
          >
            Save security policy
          </button>
        </section>
      )}
      <section className="space-y-3">
        <h2>Security activity</h2>
        {events.map((e) => (
          <p key={e.id}>
            {e.created_at} · {e.actor_kind} · {e.event}
          </p>
        ))}
      </section>
    </main>
  );
}
