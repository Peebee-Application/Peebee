"use client";

import {
  PAYMENT_PROVIDER_IDENTITIES,
  type PaymentCredentialFieldStatus,
  type PaymentProfileInfo,
  type PaymentProviderIdentity,
  type PaymentRoutingOverview,
  type PaymentRoutingResolution,
  type PaymentScopeType,
} from "@peebee/shared";
import { AlertTriangle, GitBranch, KeyRound, Plus, Route, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SectionCard, SlideOverDrawer, StatusPill } from "../ui/AdminKit";
import { Switch } from "../ui/Switch";
import { api, errorMessage } from "../../lib/api";

const PROVIDER_LABELS: Record<PaymentProviderIdentity, string> = {
  pesapal: "Pesapal",
  rukapay: "RukaPay",
  payway: "PayWay",
  interswitch: "Interswitch (Quickteller)",
  flutterwave: "Flutterwave",
  mtn: "MTN MoMo",
  airtel: "Airtel Money",
  yo: "Yo! Payments",
};

export function ProfilesAndRoutingSection() {
  const [overview, setOverview] = useState<PaymentRoutingOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create profile form
  const [showCreateProfile, setShowCreateProfile] = useState(false);
  const [newProvider, setNewProvider] = useState<PaymentProviderIdentity>("flutterwave");
  const [newLabel, setNewLabel] = useState("");
  const [newEnv, setNewEnv] = useState<"live" | "sandbox">("live");
  const [newNotes, setNewNotes] = useState("");
  const [creatingProfile, setCreatingProfile] = useState(false);

  // Edit profile keys drawer
  const [keysProfile, setKeysProfile] = useState<PaymentProfileInfo | null>(null);

  // Create routing rule form
  const [scopeType, setScopeType] = useState<PaymentScopeType>("module");
  const [scopeKey, setScopeKey] = useState("eat");
  const [ruleProfileId, setRuleProfileId] = useState("");
  const [rulePriority, setRulePriority] = useState("100");
  const [creatingRule, setCreatingRule] = useState(false);

  // Route tester
  const [testUnit, setTestUnit] = useState("eat.restaurants");
  const [testResult, setTestResult] = useState<PaymentRoutingResolution | null>(null);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.adminPaymentProfiles();
      setOverview(data);
      if (data.profiles.length > 0) {
        setRuleProfileId((prev) => (prev && data.profiles.some((p) => p.id === prev) ? prev : data.profiles[0]!.id));
      }
      if (keysProfile) {
        const refreshed = data.profiles.find((p) => p.id === keysProfile.id) ?? null;
        setKeysProfile(refreshed);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [keysProfile]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCreateProfile() {
    if (!newLabel.trim() || creatingProfile) return;
    setCreatingProfile(true);
    setError(null);
    try {
      await api.adminCreatePaymentProfile({
        provider: newProvider,
        label: newLabel.trim(),
        environment: newEnv,
        notes: newNotes.trim() || undefined,
      });
      setNewLabel("");
      setNewNotes("");
      setShowCreateProfile(false);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreatingProfile(false);
    }
  }

  async function handleToggleProfile(profile: PaymentProfileInfo) {
    try {
      await api.adminUpdatePaymentProfile(profile.id, { enabled: !profile.enabled });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleDeleteProfile(profile: PaymentProfileInfo) {
    try {
      await api.adminDeletePaymentProfile(profile.id);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleCreateRule() {
    if (!ruleProfileId || creatingRule) return;
    setCreatingRule(true);
    setError(null);
    try {
      await api.adminCreatePaymentRoutingRule({
        scopeType,
        scopeKey: scopeType === "global" ? "*" : scopeKey,
        profileId: ruleProfileId,
        priority: Math.max(1, Math.min(9999, Math.floor(Number(rulePriority)) || 100)),
      });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreatingRule(false);
    }
  }

  async function handleToggleRule(id: string, enabled: boolean) {
    try {
      await api.adminUpdatePaymentRoutingRule(id, { enabled });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleDeleteRule(id: string) {
    try {
      await api.adminDeletePaymentRoutingRule(id);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleTestRoute() {
    setTesting(true);
    setError(null);
    try {
      const unitObj = overview?.units.find((u) => u.key === testUnit);
      const res = await api.adminPreviewPaymentRouting({
        unit: unitObj ? unitObj.key : undefined,
        module: unitObj ? unitObj.module : testUnit,
      });
      setTestResult(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setTesting(false);
    }
  }

  function scopeLabel(type: PaymentScopeType, key: string): string {
    if (type === "global") return "Global fallback (*)";
    if (type === "module") {
      const m = overview?.modules.find((item) => item.key === key);
      return m ? `${m.label} (whole module)` : key;
    }
    const u = overview?.units.find((item) => item.key === key);
    return u ? `${u.label} (${u.key})` : key;
  }

  const scopeOptions =
    scopeType === "module"
      ? (overview?.modules ?? []).map((m) => ({ value: m.key, label: m.label }))
      : scopeType === "unit"
        ? (overview?.units ?? []).map((u) => ({ value: u.key, label: `${u.label} (${u.module})` }))
        : [{ value: "*", label: "All modules & units" }];

  return (
    <>
      {error && (
        <div role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {overview && !overview.schemaReady && (
        <section className="rounded-2xl border border-gold/40 bg-[#fdf3df] p-4 dark:bg-amber-500/10">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9a6b16]" strokeWidth={2} aria-hidden />
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-bold text-ink">Migration 0382 not applied yet</p>
              <p className="text-xs text-ink-500">
                Apply <code className="font-mono">apps/api/src/db/migrations/0382_payment_profiles_and_routing.sql</code> to live D1 to enable multi-profile keys and module/unit routing. Existing default keys keep working normally in the meantime.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Key Profiles */}
      <SectionCard
        id="key-profiles"
        icon={KeyRound}
        title="Key profiles"
        noPadding
        right={
          <button
            type="button"
            disabled={!overview?.schemaReady}
            onClick={() => setShowCreateProfile((v) => !v)}
            className="admin-btn-secondary h-8 px-3 text-xs font-bold disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            New profile
          </button>
        }
      >
        <div className="divide-y divide-[var(--border-faint)]">
          <div className="px-5 py-3 text-xs text-ink-500">
            Create separate API key sets for the same aggregator — e.g. <strong>Flutterwave · Eat</strong>, <strong>Flutterwave · Buy</strong>, <strong>Flutterwave · Restaurants</strong>, or <strong>Flutterwave · Boda</strong>.
          </div>

          {showCreateProfile && (
            <div className="space-y-3 bg-[rgb(var(--surface-muted))] px-5 py-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-xs font-bold text-ink">Aggregator</span>
                  <select
                    value={newProvider}
                    onChange={(e) => setNewProvider(e.target.value as PaymentProviderIdentity)}
                    className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink"
                  >
                    {PAYMENT_PROVIDER_IDENTITIES.map((p) => (
                      <option key={p} value={p}>
                        {PROVIDER_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-bold text-ink">Profile label</span>
                  <input
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="e.g. Flutterwave · Eat"
                    className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-bold text-ink">Environment</span>
                  <select
                    value={newEnv}
                    onChange={(e) => setNewEnv(e.target.value as "live" | "sandbox")}
                    className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink"
                  >
                    <option value="live">Live</option>
                    <option value="sandbox">Sandbox</option>
                  </select>
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-ink">Notes (optional)</span>
                <input
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Optional settlement account or owner note"
                  className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink"
                />
              </label>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateProfile(false)}
                  className="admin-btn-secondary h-9 px-3.5 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!newLabel.trim() || creatingProfile}
                  onClick={handleCreateProfile}
                  className="admin-btn-gold h-9 px-4 text-xs font-bold disabled:opacity-50"
                >
                  {creatingProfile ? "Creating…" : "Create profile"}
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="px-5 py-4 text-xs text-ink-500">Loading key profiles…</div>
          ) : (overview?.profiles.length ?? 0) === 0 ? (
            <div className="px-5 py-5 text-xs text-ink-500">
              No custom key profiles yet. Create one above to assign independent keys per module or unit.
            </div>
          ) : (
            overview!.profiles.map((profile) => (
              <div key={profile.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-ink">{profile.label}</span>
                    <StatusPill tone="muted">{profile.providerDisplayName}</StatusPill>
                    {profile.environment === "sandbox" && <StatusPill tone="amber">Sandbox</StatusPill>}
                    {!profile.configured && <StatusPill tone="amber">No keys</StatusPill>}
                    {profile.configured && profile.testMode && <StatusPill tone="amber">Test keys</StatusPill>}
                    {profile.configured && !profile.testMode && <StatusPill tone="green">Ready</StatusPill>}
                  </div>
                  {profile.notes && <p className="text-xs text-ink-500">{profile.notes}</p>}
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setKeysProfile(profile)}
                    className="admin-btn-secondary h-9 px-3 text-xs font-bold"
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden />
                    Keys
                  </button>
                  <Switch
                    checked={profile.enabled}
                    onChange={() => handleToggleProfile(profile)}
                    aria-label={`Toggle ${profile.label}`}
                  />
                  <button
                    type="button"
                    aria-label={`Delete ${profile.label}`}
                    onClick={() => handleDeleteProfile(profile)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-faint)] text-ink-500 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </SectionCard>

      {/* Module & Unit Routing */}
      <SectionCard
        id="routing"
        icon={GitBranch}
        title="Module & unit routing"
        noPadding
        right={<span className="text-xs font-medium text-ink-500">Unit → Module → Global → Default</span>}
      >
        <div className="divide-y divide-[var(--border-faint)]">
          <div className="space-y-3 bg-[rgb(var(--surface-muted))] px-5 py-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <label className="space-y-1">
                <span className="text-xs font-bold text-ink">Scope level</span>
                <select
                  value={scopeType}
                  onChange={(e) => {
                    const next = e.target.value as PaymentScopeType;
                    setScopeType(next);
                    if (next === "global") setScopeKey("*");
                    else if (next === "module") setScopeKey(overview?.modules[0]?.key ?? "eat");
                    else setScopeKey(overview?.units[0]?.key ?? "eat.restaurants");
                  }}
                  className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink"
                >
                  <option value="module">Whole module</option>
                  <option value="unit">Single unit</option>
                  <option value="global">Global fallback</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs font-bold text-ink">Target</span>
                <select
                  value={scopeType === "global" ? "*" : scopeKey}
                  disabled={scopeType === "global"}
                  onChange={(e) => setScopeKey(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink disabled:opacity-60"
                >
                  {scopeOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs font-bold text-ink">Key profile</span>
                <select
                  value={ruleProfileId}
                  onChange={(e) => setRuleProfileId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink"
                >
                  {(overview?.profiles ?? []).length === 0 ? (
                    <option value="">Create a profile first</option>
                  ) : (
                    overview!.profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} ({p.providerDisplayName})
                      </option>
                    ))
                  )}
                </select>
              </label>
              <div className="flex items-end gap-2">
                <label className="w-20 space-y-1">
                  <span className="text-xs font-bold text-ink">Priority</span>
                  <input
                    value={rulePriority}
                    onChange={(e) => setRulePriority(e.target.value)}
                    inputMode="numeric"
                    className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-2.5 text-sm text-ink tabular-nums"
                  />
                </label>
                <button
                  type="button"
                  disabled={!overview?.schemaReady || !ruleProfileId || creatingRule}
                  onClick={handleCreateRule}
                  className="admin-btn-gold h-10 flex-1 px-3 text-xs font-bold disabled:opacity-50"
                >
                  Add rule
                </button>
              </div>
            </div>
          </div>

          {(overview?.rules.length ?? 0) === 0 ? (
            <div className="px-5 py-4 text-xs text-ink-500">
              No routing rules yet. Payments use the default aggregator priority list above.
            </div>
          ) : (
            overview!.rules.map((rule) => (
              <div key={rule.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill tone={rule.scopeType === "unit" ? "gold" : rule.scopeType === "module" ? "muted" : "amber"}>
                      {rule.scopeType}
                    </StatusPill>
                    <span className="text-sm font-bold text-ink">{scopeLabel(rule.scopeType, rule.scopeKey)}</span>
                    <span className="text-xs text-ink-500">→</span>
                    <span className="text-sm font-semibold text-ink">{rule.profileLabel}</span>
                    <span className="text-xs text-ink-500 tabular-nums">Priority {rule.priority}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Switch
                    checked={rule.enabled}
                    onChange={() => handleToggleRule(rule.id, !rule.enabled)}
                    aria-label={`Toggle routing rule ${rule.scopeKey}`}
                  />
                  <button
                    type="button"
                    aria-label={`Delete routing rule ${rule.scopeKey}`}
                    onClick={() => handleDeleteRule(rule.id)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-faint)] text-ink-500 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
              </div>
            ))
          )}

          {/* Live Route Tester */}
          <div className="space-y-3 px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <Route className="h-4 w-4 text-[#b58f1d]" aria-hidden />
              <span className="text-xs font-bold text-ink">Test route resolution</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={testUnit}
                onChange={(e) => setTestUnit(e.target.value)}
                className="h-9 min-w-[220px] flex-1 rounded-xl border border-[var(--border-faint)] px-3 text-xs text-ink"
              >
                <optgroup label="Units">
                  {(overview?.units ?? []).map((u) => (
                    <option key={u.key} value={u.key}>
                      {u.label} ({u.key})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Modules">
                  {(overview?.modules ?? []).map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label} (whole module)
                    </option>
                  ))}
                </optgroup>
              </select>
              <button
                type="button"
                disabled={testing}
                onClick={handleTestRoute}
                className="admin-btn-secondary h-9 px-4 text-xs font-bold"
              >
                {testing ? "Checking…" : "Resolve"}
              </button>
            </div>
            {testResult && (
              <div className="rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 py-2.5 text-xs text-ink">
                <span className="font-bold">{testResult.profileLabel ?? "None matched"}</span>
                {testResult.provider && <span className="ml-2 text-ink-500">({PROVIDER_LABELS[testResult.provider]})</span>}
                <p className="mt-1 text-ink-500">{testResult.reason}</p>
              </div>
            )}
          </div>
        </div>
      </SectionCard>

      <SlideOverDrawer
        open={!!keysProfile}
        onClose={() => setKeysProfile(null)}
        title={keysProfile ? `${keysProfile.label} keys` : "Profile keys"}
        eyebrow={keysProfile ? `${keysProfile.providerDisplayName} · ${keysProfile.environment}` : undefined}
      >
        {keysProfile && (
          <ProfileCredentialsForm
            profile={keysProfile}
            onSaved={async () => {
              await load();
            }}
          />
        )}
      </SlideOverDrawer>
    </>
  );
}

function ProfileCredentialsForm({
  profile,
  onSaved,
}: {
  profile: PaymentProfileInfo;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api.adminSavePaymentProfileCredentials(profile.id, values);
      setValues({});
      await onSaved();
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function clearField(field: PaymentCredentialFieldStatus) {
    setBusy(true);
    setError(null);
    try {
      await api.adminClearPaymentProfileCredential(profile.id, field.key);
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
      {saved && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">Credentials encrypted and saved.</p>}
      {profile.credentialFields.map((field) => (
        <div key={field.key} className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-ink">
              {field.label}
              {field.required && <span className="ml-1 text-rose-500">*</span>}
            </label>
            <div className="flex items-center gap-2">
              <StatusPill tone={field.set ? "green" : "amber"}>{field.set ? "Set" : "Missing"}</StatusPill>
              {field.set && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => clearField(field)}
                  className="text-[11px] font-bold text-rose-600 hover:underline"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
          <input
            type={field.secret ? "password" : "text"}
            value={values[field.key] ?? ""}
            onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
            placeholder={field.set ? "Saved (leave blank to keep)" : field.placeholder ?? ""}
            className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink"
          />
          {field.helpText && <p className="text-[11px] text-ink-500">{field.helpText}</p>}
        </div>
      ))}
      <button type="button" disabled={busy} onClick={save} className="admin-btn-gold h-10 w-full text-xs font-bold disabled:opacity-50">
        {busy ? "Saving…" : "Save encrypted keys"}
      </button>
    </div>
  );
}
