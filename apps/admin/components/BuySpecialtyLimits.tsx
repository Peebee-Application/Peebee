"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, errorMessage } from "../lib/api";

const services = {
  pharmacy: {
    title: "Pharmacy prescription limits",
    fields: [
      { key: "maxImageMb", label: "Maximum photo size (MB)", min: 1, max: 20, step: 1 },
      { key: "submissionsPerHour", label: "Prescriptions per customer per hour", min: 1, max: 100, step: 1 },
    ],
  },
  gas: {
    title: "Fuel limits",
    fields: [
      { key: "dailyLimitUgx", label: "Daily voucher cap (UGX, 0 for unlimited)", min: 0, max: 10_000_000, step: 1 },
      { key: "voucherExpiryMinutes", label: "Voucher validity (minutes)", min: 5, max: 1_440, step: 1 },
      { key: "sessionHours", label: "Station sign-in session (hours)", min: 1, max: 168, step: 1 },
      { key: "pinMaxAttempts", label: "PIN attempts before lockout", min: 3, max: 20, step: 1 },
      { key: "withdrawalMinUgx", label: "Minimum station withdrawal (UGX)", min: 1_000, max: 100_000_000, step: 1 },
      { key: "voucherLookupsPer5Min", label: "Code lookups per attendant per 5 minutes", min: 5, max: 200, step: 1 },
    ],
  },
} as const;

type Service = keyof typeof services;
type Limits = Record<string, number>;
type SettingsUpdate = Parameters<typeof api.adminUpdateSettings>[0] & Partial<Record<Service, Limits>>;

function readLimits(settings: Awaited<ReturnType<typeof api.getSettings>>["settings"], service: Service): Limits {
  const raw = (settings as typeof settings & Partial<Record<Service, Record<string, unknown>>>)[service];
  const limits: Limits = {};
  for (const { key } of services[service].fields) {
    const value = raw?.[key];
    if (typeof value !== "number") throw new Error("Service limits are unavailable.");
    limits[key] = value;
  }
  return limits;
}

export function BuySpecialtyLimits({ service }: { service: Service }) {
  const { title, fields } = services[service];
  const [limits, setLimits] = useState<Limits | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let current = true;
    api.getSettings()
      .then(({ settings }) => { if (current) setLimits(readLimits(settings, service)); })
      .catch((err) => { if (current) setError(errorMessage(err)); });
    return () => { current = false; };
  }, [attempt, service]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!limits || saving) return;
    const data = new FormData(event.currentTarget);
    const patch: Limits = {};
    for (const field of fields) {
      const value = Number(data.get(field.key));
      if (value !== limits[field.key]) patch[field.key] = value;
    }
    if (!Object.keys(patch).length) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const update: SettingsUpdate = { [service]: patch };
      const { settings } = await api.adminUpdateSettings(update);
      setLimits(readLimits(settings, service));
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return <section className="home-card space-y-4 p-5" aria-label={title}>
    <h2 className="text-lg font-semibold text-ink">{title}</h2>
    {error && <p role="alert" className="text-sm text-ink">{error}</p>}
    {!limits && (error
      ? <button type="button" className="admin-btn-gold px-4 py-2" onClick={() => {
          setError(null);
          setAttempt((n) => n + 1);
        }}>Try again</button>
      : <p role="status" className="text-sm text-ink-500">Loading limits…</p>
    )}
    {limits && <form key={Object.values(limits).join(":")} className="space-y-4" onSubmit={save}>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map(({ key, label, min, max, step }) => <label key={key} className="grid gap-2 text-sm font-semibold text-ink">
          {label}
          <input name={key} type="number" min={min} max={max} step={step} required disabled={saving} defaultValue={limits[key]}
            className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2" />
        </label>)}
      </div>
      <button type="submit" className="admin-btn-gold px-4 py-2" disabled={saving}>{saving ? "Saving…" : "Save limits"}</button>
      {saved && <p role="status" className="text-sm text-ink-500">Limits saved.</p>}
    </form>}
  </section>;
}
