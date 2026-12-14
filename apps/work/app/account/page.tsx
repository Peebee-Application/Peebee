"use client";

import {
  WORK_ID_TYPES,
  workCategoryLabel,
  type WorkProviderIdType,
} from "@peebee/shared";
import { Briefcase, Building2, ChevronRight, LifeBuoy, LogOut, MapPin, Pencil, Settings, ShieldCheck, Star, UserRound, Wrench } from "lucide-react";
import { providerHosted } from "@peebee/shared/provider-path";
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

  // Inside Peebee Provider: name, photo and email live on the one Provider profile (never a phone number). This screen
  // links there and keeps only the Work account: its details, field and services, zones and verification.
  if (providerHosted) {
    const personInitials = (user.name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
    return (
      <div className="wk-screen pz-page pz-dash" data-testid="work-account">
        <header className="pz-head"><div><p className="pz-kicker">{provider?.companyName || provider?.displayName || "Work"}</p><h1 className="pz-title">Account</h1></div></header>
        <div className="pz-col">
          <section aria-labelledby="wk-profile" className="grid gap-2">
            <h2 id="wk-profile" className="pv-label">Provider profile</h2>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Provider root is a full navigation out of the zone. */}
            <a href="/?tab=account" className="pv-card pv-row" data-testid="provider-profile-link">
              <span className="pv-avatar pv-avatar--lg" aria-hidden>{personInitials}</span>
              <span className="pv-row-text"><strong>{user.name}</strong>{user.email && <small>{user.email}</small>}<small>Name, photo and sign-in are managed in Provider</small></span>
              <ChevronRight size={18} aria-hidden className="pv-chevron" />
            </a>
          </section>
          {provider && (
            <section aria-labelledby="wk-business" className="grid gap-2">
              <h2 id="wk-business" className="pv-label">Work account</h2>
              <div className="pv-card pv-rows">
                <div className="pv-row">
                  <span className="pv-well">{provider.kind === "company" ? <Building2 size={20} aria-hidden /> : <UserRound size={20} aria-hidden />}</span>
                  <span className="pv-row-text"><strong>{provider.companyName || provider.displayName}</strong><small>{[provider.kind === "company" ? "Company" : "Individual", provider.primaryField ? workCategoryLabel(provider.primaryField) : null].filter(Boolean).join(" · ")}</small></span>
                  <span className={`pv-badge ${verificationStatus === "verified" ? "pv-badge--green" : verificationStatus === "rejected" ? "pv-badge--red" : "pv-badge--gold"}`}>{VERIFICATION_LABEL[verificationStatus] ?? verificationStatus}</span>
                </div>
                <div className="pv-row">
                  <span className="pv-well"><Star size={20} aria-hidden /></span>
                  <span className="pv-row-text"><strong>{provider.rating != null ? `★ ${provider.rating.toFixed(1)} · ${provider.ratingCount} reviews` : "No reviews yet"}</strong><small>{provider.jobsCompleted} jobs completed · {provider.status}</small></span>
                </div>
                {provider.workingZones && provider.workingZones.length > 0 && (
                  <div className="pv-row">
                    <span className="pv-well"><MapPin size={20} aria-hidden /></span>
                    <span className="pv-row-text"><strong>{provider.baseArea || "Working zones"}</strong><small>{provider.workingZones.join(", ")}{provider.serviceRadiusKm ? ` · ${provider.serviceRadiusKm} km` : ""}</small></span>
                  </div>
                )}
                {isOwner && (
                  // eslint-disable-next-line @next/next/no-html-link-for-pages -- Provider root profile.
                  <a href="/?tab=account#work" className="pv-row"><span className="pv-well"><Pencil size={18} aria-hidden /></span><span className="pv-row-text"><strong>Work details on your profile</strong><small>Business name, bio and base area also show on Provider</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></a>
                )}
              </div>
            </section>
          )}
          {provider && !isOwner && (
            <section className="pv-card pv-card--pad pv-card--stack">
              <p className="wk-sh-title">Company services</p>
              <div className="pv-pills">{provider.services.map((s) => <span key={s.id} className="pv-pill pv-pill--sm is-on">{s.name}</span>)}</div>
            </section>
          )}
          <nav aria-label="Work account" className="pv-tiles">
            <Link href="/help" className="pv-tile"><span className="pv-well"><LifeBuoy size={20} aria-hidden /></span><span className="pv-tile-text"><strong>Help &amp; support</strong><small>Chat with us</small></span></Link>
            <Link href="/hire" className="pv-tile"><span className="pv-well"><Briefcase size={20} aria-hidden /></span><span className="pv-tile-text"><strong>Peebee Hire</strong><small>Your CV for hiring</small></span></Link>
          </nav>
          <a href="/settings" className="pv-card pv-row" data-testid="provider-settings-link"><span className="pv-well"><Settings size={20} aria-hidden /></span><span className="pv-row-text"><strong>Settings</strong><small>Appearance, password, notifications and sign out</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></a>
        </div>
        {provider && isOwner && (
          <div className="pz-col">
            <OwnerSettings key={provider.id} provider={provider} refreshProvider={refreshProvider} hosted />
          </div>
        )}
      </div>
    );
  }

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
        <h1 className="pv-title" style={{ marginTop: 0, fontSize: 28 }}>Account &amp; Settings</h1>
      </div>

      <section className="pv-card pv-card--pad pv-card--stack" style={{ gap: 12 }}>
        <div className="flex items-center gap-3.5">
          <span className="wk-avatar" aria-hidden>{initials}</span>
          <div className="min-w-0 flex-1">
            <p className="text-[21px] font-[750] leading-tight tracking-tight" style={{ overflowWrap: "anywhere" }}>{name}</p>
            <p className="mt-0.5 text-[15.5px] font-medium" style={{ color: "var(--wk-ink5)" }}>{user.phone || user.email}</p>
            {provider && (
              <span className={`pv-badge mt-2 ${verificationStatus === "verified" ? "pv-badge--green" : verificationStatus === "rejected" ? "pv-badge--red" : "pv-badge--gold"}`}>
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
        <section className="pv-card pv-card--pad pv-card--stack">
          <div className="wk-row">
            <IconCircle small><Wrench className="h-5 w-5" aria-hidden /></IconCircle>
            <p className="wk-sh-title">Company services</p>
          </div>
          <div className="pv-pills">
            {provider.services.map((s) => (
              <span key={s.id} className="pv-pill pv-pill--sm is-on">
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

      <Link href="/help" className="pv-card pv-card--pad pv-card--stack" style={{ flexDirection: "row", alignItems: "center", minHeight: 76, padding: "14px 18px" }}>
        <IconCircle small><LifeBuoy className="h-5 w-5" strokeWidth={1.9} aria-hidden /></IconCircle>
        <span className="flex-1 text-[19px] font-bold">Help &amp; support</span>
        <ChevronRight className="h-5 w-5 shrink-0" style={{ color: "var(--wk-ink5)" }} strokeWidth={1.9} aria-hidden />
      </Link>
      <button type="button" onClick={logout} className="pv-button pv-button--block">
        <LogOut className="h-5 w-5" aria-hidden />
        Sign out
      </button>
    </div>
  );
}

function OwnerSettings({
  provider,
  refreshProvider,
  hosted = false,
}: {
  provider: NonNullable<ReturnType<typeof useAuth>["provider"]>;
  refreshProvider: () => Promise<void>;
  /** Inside Provider: the person's name comes from the Provider profile and phone numbers are never asked for. */
  hosted?: boolean;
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
        ...(!hosted && phone.trim() ? { phone: phone.trim() } : {}),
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
      <div className="filter-bar pv-tabs pv-tabs--grid" role="tablist" aria-label="Settings sections">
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
        <form onSubmit={saveProfile} className={`pv-card pv-card--pad pv-card--stack${hosted ? " wk-form-columns" : ""}`} style={{ gap: 12 }}>
          {hosted && <p className="wk-cap pz-full">Your name comes from your Provider profile. These are the details customers see on Work.</p>}
          {!hosted && <Field label={provider.kind === "company" ? "Contact person" : "Your full name"}>
            <input
              required
              minLength={2}
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </Field>}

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

          {!hosted && <Field label="Work phone">
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>}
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

          <button type="submit" disabled={busy} className="pv-button pv-button--primary pv-button--block">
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
            className="pv-button pv-button--primary pv-button--block"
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
          <button type="button" disabled={busy} onClick={() => saveZones()} className="pv-button pv-button--primary pv-button--block">
            {busy ? "Saving…" : "Save working zones"}
          </button>
        </div>
      )}

      {tab === "verification" && (
        <form onSubmit={saveVerification} className="wk-stack" style={{ gap: 22 }}>
          <section className="pv-card pv-card--pad pv-card--stack">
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

          <button type="submit" disabled={busy} className="pv-button pv-button--primary pv-button--block">
            {busy ? "Saving…" : "Save verification details"}
          </button>
        </form>
      )}
    </div>
  );
}
