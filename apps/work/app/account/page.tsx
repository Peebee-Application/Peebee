"use client";

import {
  WORK_ID_TYPES,
  workCategoryLabel,
  type WorkProviderIdType,
} from "@peebee/shared";
import { ChevronRight, LifeBuoy, LogOut, MapPin, ShieldCheck, UserRound, Wrench } from "lucide-react";
import { Banner, CardHead, Field, IconCircle } from "../../components/ui/WorkUI";
import { IdDocumentPicker } from "../../components/ui/IdDocumentPicker";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ProviderServicesPicker, type PickerService } from "../../components/ProviderServicesPicker";
import { WorkingZonesEditor } from "../../components/WorkingZonesEditor";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

const ID_ERROR = "Enter a valid ID or registration number.";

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

  const name = provider?.companyName || provider?.displayName || user.name;
  const initials = (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

  return (
    <div className="wk-screen">
      <div className="wk-title-row">
        <IconCircle><UserRound className="h-[22px] w-[22px]" aria-hidden /></IconCircle>
        <h1 className="wk-h1" style={{ marginTop: 0, fontSize: 28 }}>Account &amp; Settings</h1>
      </div>

      <section className="wk-card" style={{ gap: 12 }}>
        <div className="flex items-center gap-3.5">
          <span className="wk-avatar" aria-hidden>{initials}</span>
          <div className="min-w-0 flex-1">
            <p className="text-[21px] font-[750] leading-tight tracking-tight" style={{ overflowWrap: "anywhere" }}>{name}</p>
            <p className="mt-0.5 text-[15.5px] font-medium" style={{ color: "var(--wk-ink5)" }}>{user.phone || user.email}</p>
            {provider && (
              <span className={`wk-status mt-2 ${verificationStatus === "verified" ? "good" : verificationStatus === "rejected" ? "bad" : ""}`}>
                {VERIFICATION_LABEL[verificationStatus] ?? verificationStatus}
              </span>
            )}
          </div>
        </div>
        {provider && (
          <p className="border-t pt-3 text-[14.5px] font-medium leading-snug" style={{ color: "var(--wk-ink5)", borderColor: "var(--wk-bd)" }}>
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
        <section className="wk-card">
          <div className="wk-row">
            <IconCircle small><Wrench className="h-5 w-5" aria-hidden /></IconCircle>
            <p className="wk-sh-title">Company services</p>
          </div>
          <div className="wk-chips">
            {provider.services.map((s) => (
              <span key={s.id} className="wk-chip sm is-on">
                {s.name}
              </span>
            ))}
          </div>
          {provider.workingZones && provider.workingZones.length > 0 && (
            <p className="wk-meta" style={{ fontSize: 15, alignItems: "flex-start" }}>
              <MapPin className="mt-0.5 h-[18px] w-[18px]" aria-hidden />
              Zones: {provider.workingZones.join(", ")}
            </p>
          )}
        </section>
      )}

      <Link href="/help" className="wk-card" style={{ flexDirection: "row", alignItems: "center", minHeight: 76, padding: "14px 18px" }}>
        <IconCircle small><LifeBuoy className="h-5 w-5" strokeWidth={1.9} aria-hidden /></IconCircle>
        <span className="flex-1 text-[19px] font-bold">Help &amp; support</span>
        <ChevronRight className="h-5 w-5 shrink-0" style={{ color: "var(--wk-ink5)" }} strokeWidth={1.9} aria-hidden />
      </Link>
      <button type="button" onClick={logout} className="wk-btn">
        <LogOut className="h-5 w-5" aria-hidden />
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
      setError(ID_ERROR);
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
  const idError = error === ID_ERROR;

  const TABS = [
    { id: "profile", label: "Profile", icon: UserRound },
    { id: "services", label: "Field & Services", icon: Wrench },
    { id: "zones", label: "Working Zones", icon: MapPin },
    { id: "verification", label: "Verification", icon: ShieldCheck },
  ] as const;

  return (
    <div className="wk-stack" style={{ gap: 22 }}>
      <div className="wk-seg grid2" role="tablist" aria-label="Settings sections">
        {TABS.map((t) => (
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
            <t.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={2.4} aria-hidden />
            {t.label}
          </button>
        ))}
      </div>

      {error && <Banner tone="err">{error}</Banner>}
      {savedMsg && <Banner tone="ok">{savedMsg}</Banner>}

      {tab === "profile" && (
        <form onSubmit={saveProfile} className="wk-card" style={{ gap: 12 }}>
          <Field label={provider.kind === "company" ? "Contact person" : "Your full name"}>
            <input
              required
              minLength={2}
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </Field>

          {provider.kind === "company" && (
            <Field label="Company name">
              <input
                required
                minLength={2}
                maxLength={100}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
              />
            </Field>
          )}

          <Field label="Work phone">
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Years of experience">
            <input
              type="number"
              min={0}
              max={60}
              inputMode="numeric"
              value={experienceYears}
              onChange={(e) => setExperienceYears(e.target.value)}
            />
          </Field>

          <Field label="Bio" textarea>
            <textarea
              rows={3}
              maxLength={500}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Experience, tools, areas you cover…"
            />
          </Field>

          <button type="submit" disabled={busy} className="wk-btn primary">
            {busy ? "Saving…" : "Save profile"}
          </button>
        </form>
      )}

      {tab === "services" && (
        <div className="wk-stack" style={{ gap: 22 }}>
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
            className="wk-btn primary"
          >
            {busy ? "Saving…" : "Save field & services"}
          </button>
        </div>
      )}

      {tab === "zones" && (
        <div className="wk-stack" style={{ gap: 22 }}>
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
          <button type="button" disabled={busy} onClick={() => saveZones()} className="wk-btn primary">
            {busy ? "Saving…" : "Save working zones"}
          </button>
        </div>
      )}

      {tab === "verification" && (
        <form onSubmit={saveVerification} className="wk-stack" style={{ gap: 22 }}>
          <section className="wk-card">
            <CardHead
              icon={<ShieldCheck className="h-5 w-5" aria-hidden />}
              title={`Status: ${VERIFICATION_LABEL[verificationStatus] ?? verificationStatus}`}
              caption="Updating your ID number queues a quick re-verification with Peebee staff. Your ID is never shown to customers."
            />
          </section>

          <IdDocumentPicker idType={idType} onChange={setIdType} />

          <div className="wk-stack">
            <Field label={`${activeIdMeta.label} number`} error={idError}>
              <input
                required
                minLength={4}
                maxLength={60}
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                placeholder={activeIdMeta.placeholder}
                aria-invalid={idError || undefined}
              />
            </Field>
            <Field label="Trade licence / certificate (optional)">
              <input
                maxLength={120}
                value={tradeCert}
                onChange={(e) => setTradeCert(e.target.value)}
                placeholder="e.g. ERA Permit, NWSC Plumber ID, DIT certificate"
              />
            </Field>
          </div>

          <button type="submit" disabled={busy} className="wk-btn primary">
            {busy ? "Saving…" : "Save verification details"}
          </button>
        </form>
      )}
    </div>
  );
}
