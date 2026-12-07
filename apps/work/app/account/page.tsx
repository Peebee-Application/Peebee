"use client";

import {
  WORK_ID_TYPES,
  workCategoryLabel,
  type WorkProviderIdType,
} from "@peebee/shared";
import { Check, ChevronRight, LifeBuoy, LogOut, MapPin, ShieldCheck, UserRound, Wrench } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ProviderServicesPicker, type PickerService } from "../../components/ProviderServicesPicker";
import { WorkingZonesEditor } from "../../components/WorkingZonesEditor";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

type Tab = "profile" | "services" | "zones" | "verification";

const VERIFICATION_LABEL: Record<string, string> = {
  verified: "Verified",
  pending: "Pending review",
  rejected: "Needs update",
  unsubmitted: "Not submitted",
};

export default function AccountPage() {
  const { user, provider, logout, refreshProvider, isOwner } = useAuth();

  if (!user) return null;

  const verificationStatus = provider?.verificationStatus ?? "unsubmitted";

  return (
    <div className="space-y-4 pb-6">
      <h1 className="flex items-center gap-2 text-2xl font-black text-ink">
        <UserRound className="h-7 w-7 text-gold" aria-hidden /> Account &amp; Settings
      </h1>

      <section className="home-card space-y-1.5 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-lg font-black text-ink">{provider?.companyName || provider?.displayName || user.name}</p>
            <p className="text-sm font-medium text-ink-500">{user.phone || user.email}</p>
          </div>
          {provider && (
            <span className="shrink-0 rounded-full bg-gold/15 px-2.5 py-1 text-xs font-black text-gold">
              {VERIFICATION_LABEL[verificationStatus] ?? verificationStatus}
            </span>
          )}
        </div>
        {provider && (
          <p className="text-sm font-medium text-ink-500">
            {provider.kind === "company" ? "Company" : "Individual"} · {provider.status}
            {provider.primaryField ? ` · ${workCategoryLabel(provider.primaryField)}` : ""}
            {provider.rating != null ? ` · ★ ${provider.rating.toFixed(1)} (${provider.ratingCount})` : ""} · {provider.jobsCompleted} jobs
          </p>
        )}
      </section>

      {provider && isOwner && (
        <OwnerSettings
          key={provider.id}
          provider={provider}
          refreshProvider={refreshProvider}
        />
      )}

      {provider && !isOwner && (
        <section className="home-card space-y-3 p-4">
          <p className="flex items-center gap-1.5 text-sm font-black uppercase tracking-wider text-ink-500">
            <Wrench className="h-4 w-4 text-gold" aria-hidden /> Company services
          </p>
          <div className="flex flex-wrap gap-1.5">
            {provider.services.map((s) => (
              <span key={s.id} className="rounded-full bg-gold/15 px-2.5 py-1 text-sm font-bold text-gold">
                {s.name}
              </span>
            ))}
          </div>
          {provider.workingZones && provider.workingZones.length > 0 && (
            <p className="flex items-center gap-1.5 text-xs font-medium text-ink-500">
              <MapPin className="h-3.5 w-3.5 text-gold" aria-hidden />
              Zones: {provider.workingZones.join(", ")}
            </p>
          )}
        </section>
      )}

      <Link href="/help" className="home-card flex min-h-16 items-center gap-3 !rounded-2xl text-xl font-bold text-ink">
        <LifeBuoy className="h-7 w-7 text-gold" strokeWidth={1.75} aria-hidden />
        <span className="flex-1">Help &amp; support</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-500/60" strokeWidth={1.75} aria-hidden />
      </Link>
      <button
        type="button"
        onClick={logout}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border-faint)] text-lg font-black text-ink transition active:scale-[0.98]"
      >
        <LogOut className="h-4 w-4" aria-hidden />
        Sign out
      </button>
    </div>
  );
}

function OwnerSettings({
  provider,
  refreshProvider,
}: {
  provider: NonNullable<ReturnType<typeof useAuth>["provider"]>;
  refreshProvider: () => Promise<void>;
}) {
  const [tab, setTab] = useState<Tab>("profile");
  const [catalogue, setCatalogue] = useState<PickerService[]>([]);
  const [maxCategories, setMaxCategories] = useState<number>(3);

  const [displayName, setDisplayName] = useState(provider.displayName ?? "");
  const [companyName, setCompanyName] = useState(provider.companyName ?? "");
  const [phone, setPhone] = useState(provider.phone ?? "");
  const [experienceYears, setExperienceYears] = useState(
    provider.experienceYears == null ? "" : String(provider.experienceYears),
  );
  const [bio, setBio] = useState(provider.bio ?? "");

  const [serviceIds, setServiceIds] = useState<string[]>(() => provider.services.map((s) => s.id));
  const [primaryField, setPrimaryField] = useState(provider.primaryField ?? "");

  const [baseArea, setBaseArea] = useState(provider.baseArea ?? "");
  const [workingZones, setWorkingZones] = useState<string[]>(() => provider.workingZones ?? []);
  const [serviceRadiusKm, setServiceRadiusKm] = useState<number>(provider.serviceRadiusKm ?? 15);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(() =>
    provider.lat != null && provider.lng != null ? { lat: provider.lat, lng: provider.lng } : null,
  );

  const [idType, setIdType] = useState<WorkProviderIdType>(
    (provider.idType as WorkProviderIdType) ?? (provider.kind === "company" ? "business_reg" : "national_id"),
  );
  const [idNumber, setIdNumber] = useState(provider.idNumber ?? "");
  const [tradeCert, setTradeCert] = useState(provider.tradeCert ?? "");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    api
      .workProviderServices()
      .then((r) => {
        setCatalogue(r.services);
        if (r.individualMaxCategories) setMaxCategories(r.individualMaxCategories);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  async function save(payload: Parameters<typeof api.workProviderUpdate>[0], message: string) {
    setBusy(true);
    setError(null);
    setSavedMsg(null);
    try {
      await api.workProviderUpdate(payload);
      await refreshProvider();
      setSavedMsg(message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const exp = experienceYears.trim() === "" ? undefined : Math.max(0, Math.min(60, Math.round(Number(experienceYears))));
    void save(
      {
        displayName: displayName.trim(),
        ...(provider?.kind === "company" && companyName.trim() ? { companyName: companyName.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        bio: bio.trim(),
        ...(Number.isFinite(exp) ? { experienceYears: exp } : {}),
      },
      "Profile settings saved.",
    );
  }

  function saveServices() {
    if (serviceIds.length === 0) {
      setError("Keep at least one service selected.");
      return;
    }
    void save({ serviceIds, ...(primaryField ? { primaryField } : {}) }, "Field & services saved.");
  }

  function saveZones() {
    void save(
      {
        baseArea: baseArea.trim(),
        workingZones,
        serviceRadiusKm,
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
      },
      "Working zones & radius saved.",
    );
  }

  function saveVerification(e: React.FormEvent) {
    e.preventDefault();
    if (idNumber.trim().length < 4) {
      setError("Enter a valid ID or registration number.");
      return;
    }
    void save(
      {
        idType,
        idNumber: idNumber.trim(),
        tradeCert: tradeCert.trim(),
      },
      "Verification details submitted for review.",
    );
  }

  const verificationStatus = provider.verificationStatus ?? "unsubmitted";
  const activeIdMeta = WORK_ID_TYPES.find((t) => t.id === idType) ?? WORK_ID_TYPES[0];

  return (
    <div className="space-y-4">
      <div className="filter-bar" role="tablist" aria-label="Settings sections">
            {(
              [
                { id: "profile", label: "Profile" },
                { id: "services", label: "Field & Services" },
                { id: "zones", label: "Working Zones" },
                { id: "verification", label: "Verification" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => {
                  setTab(t.id);
                  setError(null);
                  setSavedMsg(null);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          {error && (
            <p className="rounded-2xl bg-red-500/10 p-3 text-sm font-bold text-red-600" role="alert">
              {error}
            </p>
          )}
          {savedMsg && (
            <p className="rounded-2xl bg-gold/15 p-3 text-sm font-bold text-ink" role="status">
              {savedMsg}
            </p>
          )}

          {tab === "profile" && (
            <form onSubmit={saveProfile} className="home-card space-y-4 p-4">
              <label className="block space-y-1">
                <span className="text-sm font-bold text-ink-500">{provider.kind === "company" ? "Contact person" : "Your full name"}</span>
                <input
                  required
                  minLength={2}
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full text-base font-medium text-ink outline-none"
                />
              </label>

              {provider.kind === "company" && (
                <label className="block space-y-1">
                  <span className="text-sm font-bold text-ink-500">Company name</span>
                  <input
                    required
                    minLength={2}
                    maxLength={100}
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="w-full text-base font-medium text-ink outline-none"
                  />
                </label>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-sm font-bold text-ink-500">Work phone</span>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full text-base font-medium text-ink outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-sm font-bold text-ink-500">Years of experience</span>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    inputMode="numeric"
                    value={experienceYears}
                    onChange={(e) => setExperienceYears(e.target.value)}
                    className="w-full text-base font-medium text-ink outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-sm font-bold text-ink-500">Bio</span>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Experience, tools, areas you cover…"
                  className="w-full resize-none text-base font-medium text-ink outline-none"
                />
              </label>

              <button
                type="submit"
                disabled={busy}
                className="min-h-14 w-full rounded-2xl bg-gold text-lg font-black text-ink-gold disabled:opacity-50"
              >
                {busy ? "Saving…" : "Save profile"}
              </button>
            </form>
          )}

          {tab === "services" && (
            <div className="space-y-4">
              <ProviderServicesPicker
                kind={provider.kind}
                maxCategories={maxCategories}
                services={catalogue.length ? catalogue : provider.services}
                selectedIds={serviceIds}
                primaryField={primaryField}
                onChange={(nextIds, nextPrimary) => {
                  setServiceIds(nextIds);
                  setPrimaryField(nextPrimary);
                  setSavedMsg(null);
                }}
              />
              <button
                type="button"
                disabled={busy || serviceIds.length === 0}
                onClick={() => saveServices()}
                className="min-h-14 w-full rounded-2xl bg-gold text-lg font-black text-ink-gold disabled:opacity-50"
              >
                {busy ? "Saving…" : "Save field & services"}
              </button>
            </div>
          )}

          {tab === "zones" && (
            <div className="space-y-4">
              <WorkingZonesEditor
                baseArea={baseArea}
                workingZones={workingZones}
                serviceRadiusKm={serviceRadiusKm}
                lat={coords?.lat ?? null}
                lng={coords?.lng ?? null}
                onBaseAreaChange={setBaseArea}
                onZonesChange={setWorkingZones}
                onRadiusChange={setServiceRadiusKm}
                onCoordsChange={(lat, lng) => setCoords({ lat, lng })}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => saveZones()}
                className="min-h-14 w-full rounded-2xl bg-gold text-lg font-black text-ink-gold disabled:opacity-50"
              >
                {busy ? "Saving…" : "Save working zones"}
              </button>
            </div>
          )}

          {tab === "verification" && (
            <form onSubmit={saveVerification} className="home-card space-y-4 p-4">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden />
                <div>
                  <p className="text-sm font-black text-ink">
                    Status: {VERIFICATION_LABEL[verificationStatus] ?? verificationStatus}
                  </p>
                  <p className="text-xs font-medium text-ink-500">
                    Updating your ID number queues a quick re-verification with Peebee staff. Your ID is never shown to customers.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-sm font-bold text-ink-500">Document type</span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {WORK_ID_TYPES.map((t) => {
                    const on = idType === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setIdType(t.id)}
                        className={`flex items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left text-sm font-bold transition ${
                          on ? "border-gold bg-gold/15 text-ink" : "border-[var(--border-faint)] text-ink-500"
                        }`}
                      >
                        <span>{t.label}</span>
                        {on && <Check className="h-4 w-4 text-gold" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-sm font-bold text-ink-500">{activeIdMeta.label} number</span>
                <input
                  required
                  minLength={4}
                  maxLength={60}
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  placeholder={activeIdMeta.placeholder}
                  className="w-full text-base font-medium text-ink outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-sm font-bold text-ink-500">Trade licence / certificate (optional)</span>
                <input
                  maxLength={120}
                  value={tradeCert}
                  onChange={(e) => setTradeCert(e.target.value)}
                  placeholder="e.g. ERA Permit, NWSC Plumber ID, DIT certificate"
                  className="w-full text-base font-medium text-ink outline-none"
                />
              </label>

              <button
                type="submit"
                disabled={busy}
                className="min-h-14 w-full rounded-2xl bg-gold text-lg font-black text-ink-gold disabled:opacity-50"
              >
                {busy ? "Saving…" : "Save verification details"}
              </button>
            </form>
          )}
    </div>
  );
}
