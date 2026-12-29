"use client";
import { Select } from "@peebee/shared/select";
import { useEffect, useState } from "react";
import { PROVIDER_TYPES } from "@peebee/shared/provider-workspaces";
import { SettingsPageShell } from "../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";
import { IdentityPlatformPanel } from "./IdentityPlatformPanel";
type Data = Awaited<ReturnType<typeof api.getProviderIdentity>>;
const sections: Record<string, Record<string, string>> = {
  Rollout: {
    enabled: "Offer live verification",
    mandatory: "Require verification for protected work actions",
    sandboxMandatory: "Require checks in sandbox only (independent of live rollout)",
    sandbox: "Allow simulated results in sandbox",
    vendor: "Verification service",
    categories: "Covered workspaces",
  },
  "Repeat checks": {
    renewDays: "Check ID again after (days)",
    freshHours: "Selfie validity (hours)",
    graceHours: "Extra time for routine work (hours)",
    randomPercent: "Random check chance per action (%)",
    newLogin: "Check after a new login",
    payoutCheck: "Require a fresh selfie for payouts",
    payoutMinutes: "Freshness for payouts and high-value jobs (minutes)",
    highValue: "High-value order from UGX (0 disables)",
  },
  "Review and retries": {
    duplicateCheck: "Review duplicate or missing document numbers",
    liveness: "Minimum liveness score (%)",
    similarity: "Minimum face match (%)",
    sessionLimit: "All starts per retry window (including successful checks)",
    retryLimit: "Unsuccessful checks allowed",
    retryHours: "Retry window (hours)",
    sessionMinutes: "Session limit (minutes, AWS caps at 3)",
  },
  "Consent and retention": {
    consentText: "Consent shown before each check",
    consentVersion: "Consent version",
    retentionDays: "Keep check records for days (at least ID validity)",
  },
  "Device sign-in": {
    passkeys: "Allow passkeys for sign-in",
    keyLimit: "Passkeys per account",
    challengeMinutes: "Challenge lifetime (minutes)",
    keyAttempts: "Requests per IP per minute",
  },
  "Estimated costs": { documentCost: "USD per Veriff session", liveCost: "USD per AWS session" },
};
const button = "rounded-full px-4 py-2 bg-ink text-cream font-semibold disabled:opacity-50";
export default function IdentitySettings() {
  const { user } = useAuth();
  const [data, set] = useState<Data>(),
    [busy, working] = useState(false),
    [message, say] = useState("");
  useEffect(() => {
    api
      .getProviderIdentity()
      .then(set)
      .catch((e) => say(errorMessage(e)));
  }, []);
  const locked = busy || user?.adminRole !== "super_admin";
  function change(key: string, v: Data["settings"][string]) {
    if (data) set({ ...data, settings: { ...data.settings, [key]: v } });
  }
  async function run(work: () => Promise<unknown>) {
    working(true);
    say("");
    try {
      await work();
      set(await api.getProviderIdentity(data?.world === "sandbox"));
      say("Settings and review queue updated.");
    } catch (e) {
      say(errorMessage(e));
    } finally {
      working(false);
    }
  }
  return (
    <SettingsPageShell
      title="Provider identity"
      description="One identity across workspaces. Professional approvals stay separate."
      loading={!data && !message}
    >
      {message && (
        <p className="sticky top-2 z-10 bg-cream p-3 rounded-xl" role="status">
          {message}
        </p>
      )}
      {data && (
        <>
          <section className="admin-card p-5 space-y-2">
            <h2 className="font-bold capitalize">
              {data.world} · {data.ready ? "Database ready" : "Migration needed"}
            </h2>
            <p>
              Veriff {data.configured.veriff ? "configured" : "credentials missing"} · AWS{" "}
              {data.configured.aws ? "configured" : "credentials missing"}
            </p>
            <p>
              Sandbox checks use simulated outcomes and never verify a live account. Only super admins can change settings and
              review checks.
            </p>
            <p>
              Estimated spend for retained sessions is USD {data.cost.toFixed(3)}. Confirm vendor pricing and privacy terms before
              enabling live checks.
            </p>
          </section>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!data.settings.mandatory || confirm("Require identity checks for selected workspaces?"))
                void run(() => api.saveProviderIdentity(data.settings));
            }}
          >
            {Object.entries(sections).map(([section, fields]) => (
              <fieldset key={section} disabled={locked} className="admin-card p-5 grid gap-4 md:grid-cols-2">
                <legend className="font-bold text-lg">{section}</legend>
                {Object.entries(fields).map(([k, label]) => {
                  const v = data.settings[k],
                    style = "rounded-xl p-3 w-full";
                  if (Array.isArray(v))
                    return (
                      <div key={k} className="md:col-span-2">
                        <p className="font-semibold mb-2">{label}</p>
                        <div className="flex gap-4 flex-wrap">
                          {PROVIDER_TYPES.map(({ key }) => (
                            <label key={key} className="capitalize">
                              <input
                                type="checkbox"
                                checked={v.includes(key)}
                                onChange={(e) => change(k, e.target.checked ? [...v, key] : v.filter((x) => x !== key))}
                              />{" "}
                              {key}
                            </label>
                          ))}
                        </div>
                      </div>
                    );
                  if (typeof v === "boolean")
                    return (
                      <label key={k} className="flex gap-3 items-center">
                        <input type="checkbox" checked={v} onChange={(e) => change(k, e.target.checked)} />
                        {label}
                      </label>
                    );
                  return (
                    <label key={k} className="grid gap-2">
                      {label}
                      {k === "vendor" ? (
                        <Select sizing="stretch" className={style} value={v} onValueChange={(__val) => change(k, __val)}>
                          <option value="hybrid">Veriff ID and AWS repeat selfies</option>
                          <option value="veriff">Veriff every time</option>
                        </Select>
                      ) : k === "consentText" ? (
                        <textarea className={style} rows={5} required value={v} onChange={(e) => change(k, e.target.value)} />
                      ) : (
                        <input
                          className={style}
                          type={typeof v === "number" ? "number" : "text"}
                          required
                          step="any"
                          value={Number.isNaN(v) ? "" : v}
                          onChange={(e) => change(k, typeof v === "number" ? e.target.valueAsNumber : e.target.value)}
                        />
                      )}
                    </label>
                  );
                })}
              </fieldset>
            ))}
            <button disabled={locked} className={button}>
              Save identity settings
            </button>
          </form>
          <h2 className="admin-title">Recent checks · {data.world}</h2>
          <button
            className={button}
            disabled={busy}
            onClick={() =>
              void api
                .getProviderIdentity(data.world !== "sandbox")
                .then((d) => set({ ...d, settings: data.settings }))
                .catch((e) => say(errorMessage(e)))
            }
          >
            {data.world === "sandbox" ? "Show current platform" : "Show sandbox"} checks
          </button>
          <p>
            Reviews appear first. Confirm evidence in the vendor console before approving. Request a new check if the evidence is
            inconclusive.
          </p>
          {!data.checks.length && <p>No checks in this environment.</p>}
          {data.checks.map((row) => (
            <article className="admin-card p-4 space-y-2" key={row.id}>
              <strong>
                {row.name} · {row.kind} · {row.state}
              </strong>
              <p>
                {row.vendor} · {new Date(row.created_at * 1000).toLocaleString()} · {row.reason} {row.flag}
              </p>
              <p className="break-all">{row.id}</p>
              <div className="flex gap-2 flex-wrap">
                {(row.state === "review" ? ["approve", "decline", "recheck"] : ["recheck"]).map((action) => (
                  <button
                    key={action}
                    className={button + " capitalize"}
                    disabled={locked}
                    onClick={() => {
                      const note = prompt("Give a reason for " + action + " (5–500 characters). Exclude ID numbers.");
                      if (note) void run(() => api.reviewProviderIdentity(row.id, action, note, data.world === "sandbox"));
                    }}
                  >
                    {action}
                  </button>
                ))}
              </div>
            </article>
          ))}
        </>
      )}
      <IdentityPlatformPanel />
    </SettingsPageShell>
  );
}
