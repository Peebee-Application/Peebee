"use client";

import {
  distinctServiceCategories,
  WORK_ID_TYPES,
  workCategoryLabel,
  type WorkProviderIdType,
  type WorkPublicSettings,
  type WorkService,
} from "@peebee/shared";
import { ArrowRight, Building2, Check, ShieldCheck, User } from "lucide-react";
import { ActionBar, Banner, CardHead, Field } from "../../components/ui/WorkUI";
import { IdDocumentPicker } from "../../components/ui/IdDocumentPicker";
import { useEffect, useState } from "react";
import { ProviderServicesPicker } from "../../components/ProviderServicesPicker";
import { WorkingZonesEditor } from "../../components/WorkingZonesEditor";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { providerHosted } from "@peebee/shared/provider-path";

const STEPS = [
  { id: 1, label: "Profile" },
  { id: 2, label: "Field & Services" },
  { id: 3, label: "Working Zones" },
  { id: 4, label: "Verification" },
] as const;

type IssueField = "displayName" | "companyName" | "phone" | "baseArea" | "idNumber";

export default function OnboardPage() {
  const { user, setProvider, refreshProvider } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [services, setServices] = useState<WorkService[]>([]);
  const [settings, setSettings] = useState<WorkPublicSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Step 1: Account & Profile
  const [kind, setKind] = useState<"individual" | "company">("individual");
  const [displayName, setDisplayName] = useState(user?.name ?? "");
  const [companyName, setCompanyName] = useState("");
  // Inside Provider phone numbers are never asked for; the name comes from the Provider profile.
  const [phone, setPhone] = useState(providerHosted ? "" : user?.phone ?? "");
  const [experienceYears, setExperienceYears] = useState("");
  const [bio, setBio] = useState("");

  // Step 2: Field & Services
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [primaryField, setPrimaryField] = useState("");

  // Step 3: Working Zones & Coverage
  const [baseArea, setBaseArea] = useState("");
  const [workingZones, setWorkingZones] = useState<string[]>([]);
  const [serviceRadiusKm, setServiceRadiusKm] = useState<number>(15);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Step 4: Identity & Trade Verification
  const [idType, setIdType] = useState<WorkProviderIdType>("national_id");
  const [idNumber, setIdNumber] = useState("");
  const [tradeCert, setTradeCert] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Which field the last validation message is about, so that field gets the error border.
  const [errorField, setErrorField] = useState<IssueField | null>(null);

  useEffect(() => {
    api
      .workCatalog()
      .then((res) => {
        setServices(res.services);
        setSettings(res.settings);
        const kinds = res.settings.providerKinds ?? ["individual", "company"];
        if (!kinds.includes("individual") && kinds.includes("company")) {
          setKind("company");
          setIdType("business_reg");
        }
      })
      .catch((err) => setLoadError(errorMessage(err)));
  }, []);

  const kinds = (settings?.providerKinds ?? ["individual", "company"]) as ("individual" | "company")[];
  const maxCategories = settings?.individualMaxCategories ?? 3;
  const activeCategories = distinctServiceCategories(services, selectedIds);

  function switchKind(next: "individual" | "company") {
    setKind(next);
    setError(null);
    if (next === "company" && idType === "national_id" && !idNumber) {
      setIdType("business_reg");
    } else if (next === "individual" && idType === "business_reg" && !idNumber) {
      setIdType("national_id");
    }
    // If switching from company down to individual with > maxCategories, trim excess categories cleanly
    if (next === "individual" && activeCategories.length > maxCategories) {
      const keptCats = new Set(activeCategories.slice(0, maxCategories));
      const trimmed = selectedIds.filter((id) => {
        const svc = services.find((s) => s.id === id);
        return svc ? keptCats.has(`${svc.type}:${svc.category || "general"}`.toLowerCase()) : false;
      });
      setSelectedIds(trimmed);
      const nextCats = distinctServiceCategories(services, trimmed);
      setPrimaryField(nextCats.includes(primaryField) ? primaryField : (nextCats[0] ?? ""));
    }
  }

  type Issue = { field: IssueField | null; message: string };
  function validateStep(s: 1 | 2 | 3 | 4): Issue | null {
    if (s === 1) {
      if (displayName.trim().length < 2) return { field: "displayName", message: "Enter your full name." };
      if (kind === "company" && companyName.trim().length < 2) return { field: "companyName", message: "Enter your company name." };
      if (phone.trim() && phone.trim().length < 7) return { field: "phone", message: "Enter a valid phone number." };
      return null;
    }
    if (s === 2) {
      if (selectedIds.length === 0) return { field: null, message: "Choose your primary field and at least one service you offer." };
      if (kind === "individual" && activeCategories.length > maxCategories) {
        return { field: null, message: `Individual accounts can cover up to ${maxCategories} categories. Remove a category or switch to a Company account.` };
      }
      return null;
    }
    if (s === 3) {
      if (!baseArea.trim()) return { field: "baseArea", message: "Enter your base neighbourhood or town." };
      if (workingZones.length === 0) return { field: null, message: "Select at least one working zone where you accept jobs." };
      return null;
    }
    if (idNumber.trim().length < 4) {
      return {
        field: "idNumber",
        message: kind === "company"
          ? "Enter your URSB registration number or owner ID number for verification."
          : "Enter your ID number (NIN, Passport, or Driving Permit) for verification.",
      };
    }
    return null;
  }

  function nextStep() {
    const issue = validateStep(step);
    if (issue) {
      setError(issue.message);
      setErrorField(issue.field);
      return;
    }
    setError(null);
    setStep((prev) => (prev < 4 ? ((prev + 1) as 1 | 2 | 3 | 4) : prev));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function prevStep() {
    setError(null);
    setStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3 | 4) : prev));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const issue = validateStep(4);
    if (issue) {
      setError(issue.message);
      setErrorField(issue.field);
      return;
    }
    setErrorField(null);
    setBusy(true);
    setError(null);
    try {
      const exp = experienceYears.trim() === "" ? undefined : Math.max(0, Math.min(60, Math.round(Number(experienceYears))));
      const res = await api.workProviderRegister({
        kind,
        displayName: displayName.trim(),
        companyName: kind === "company" ? companyName.trim() : undefined,
        phone: phone.trim() || undefined,
        bio: bio.trim(),
        serviceIds: selectedIds,
        primaryField: primaryField || activeCategories[0] || undefined,
        workingZones,
        serviceRadiusKm,
        baseArea: baseArea.trim() || undefined,
        experienceYears: Number.isFinite(exp) ? exp : undefined,
        idType,
        idNumber: idNumber.trim(),
        tradeCert: tradeCert.trim() || undefined,
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
      });
      setProvider(res.provider);
      await refreshProvider();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const activeIdMeta = WORK_ID_TYPES.find((t) => t.id === idType) ?? WORK_ID_TYPES[0];
  const errField = error ? errorField : null;

  return (
    <form onSubmit={submit} className={providerHosted ? "wk-screen pz-page pz-narrow" : "wk-screen"}>
      {providerHosted && (
        <a href="/onboarding?service=work" className="wk-link" data-testid="work-onboard-back">← All services</a>
      )}
      <div>
        <p className="wk-eyebrow">
          Step {step} of {STEPS.length} · {STEPS[step - 1].label}
        </p>
        <h1 className="wk-h1">
          {step === 1
            ? "Set up your provider profile"
            : step === 2
              ? "Define your field & services"
              : step === 3
                ? "Set your working zones"
                : "Verify your identity"}
        </h1>
        <p className="wk-sub">
          {step === 1
            ? "Choose whether you work independently or as a company. You can update these details in Settings anytime."
            : step === 2
              ? kind === "individual"
                ? `Pick your dedicated primary field and up to ${maxCategories} categories total.`
                : "Select all trades and cleaning services your company team delivers."
              : step === 3
                ? "Tell us where you are based and which zones you cover so we match you with nearby jobs."
                : "Peebee verifies every provider before they go live so customers can book with confidence."}
        </p>

        <div className="wk-prog" aria-label="Onboarding progress">
          {STEPS.map((s) => (
            <div key={s.id} className={`${s.id <= step ? "on" : ""} ${s.id === step ? "cur" : ""}`}>
              <i />
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      </div>

      {loadError && <Banner tone="err">{loadError}</Banner>}
      {error && <Banner tone="err">{error}</Banner>}

      {step === 1 && (
        <>
          <section className="wk-stack">
            <h2 className="wk-lbl">Account type</h2>
            <div className="wk-tiles">
              {([
                {
                  id: "individual",
                  label: "Individual",
                  hint: `Specialist · up to ${maxCategories} categories`,
                  icon: User,
                },
                {
                  id: "company",
                  label: "Company",
                  hint: "Team · multiple service lines",
                  icon: Building2,
                },
              ] as const)
                .filter((k) => kinds.includes(k.id))
                .map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => switchKind(k.id)}
                    aria-pressed={kind === k.id}
                    className="wk-tile"
                  >
                    {kind === k.id && !providerHosted && (
                      <span className="wk-tick" aria-hidden>
                        <Check className="h-[15px] w-[15px]" strokeWidth={3.2} />
                      </span>
                    )}
                    <span className="wk-tile-ic" aria-hidden>
                      <k.icon className="h-[22px] w-[22px]" />
                    </span>
                    <b>{k.label}</b>
                    <small>{k.hint}</small>
                  </button>
                ))}
            </div>
          </section>

          <section className="wk-stack">
            <h2 className="wk-lbl">{kind === "company" ? "About your company" : "About you"}</h2>
            {providerHosted && user?.name && (
              <div className="pv-card pv-row" data-testid="work-applying-as">
                <span className="pv-avatar" aria-hidden>{user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}</span>
                <span className="pv-row-text"><small>Applying as</small><strong>{user.name}</strong>{user.email && <small>{user.email}</small>}</span>
              </div>
            )}
            {(!providerHosted || !user?.name) && <Field label={kind === "company" ? "Contact person" : "Your full name"} error={errField === "displayName"}>
              <input
                required
                minLength={2}
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Samuel Mukasa"
                aria-invalid={errField === "displayName" || undefined}
              />
            </Field>}

            {kind === "company" && (
              <Field label="Registered company / business name" error={errField === "companyName"}>
                <input
                  required
                  minLength={2}
                  maxLength={100}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Kampala Prime Facilities Ltd"
                  aria-invalid={errField === "companyName" || undefined}
                />
              </Field>
            )}

            {!providerHosted && <Field label="Work phone number" error={errField === "phone"}>
              <input
                type="tel"
                value={phone ?? ""}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+256 7XX XXX XXX"
                aria-invalid={errField === "phone" || undefined}
              />
            </Field>}

            <Field label="Years of experience">
              <input
                type="number"
                min={0}
                max={60}
                inputMode="numeric"
                value={experienceYears}
                onChange={(e) => setExperienceYears(e.target.value)}
                placeholder="e.g. 5"
              />
            </Field>

            <Field label="Short professional bio (optional)" textarea>
              <textarea
                rows={3}
                maxLength={500}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Tools you carry, specialist equipment, training, or notable work…"
              />
            </Field>
          </section>
        </>
      )}

      {step === 2 && (
        <div className="wk-stack">
          {services.length === 0 && !loadError ? (
            <p className="wk-empty">Loading services…</p>
          ) : (
            <ProviderServicesPicker
              kind={kind}
              maxCategories={maxCategories}
              services={services}
              selectedIds={selectedIds}
              primaryField={primaryField}
              onChange={(nextIds, nextPrimary) => {
                setSelectedIds(nextIds);
                setPrimaryField(nextPrimary);
                setError(null);
              }}
              onSwitchToCompany={kinds.includes("company") ? () => switchKind("company") : undefined}
            />
          )}
        </div>
      )}

      {step === 3 && (
        <WorkingZonesEditor
          baseArea={baseArea}
          workingZones={workingZones}
          serviceRadiusKm={serviceRadiusKm}
          lat={coords?.lat ?? null}
          lng={coords?.lng ?? null}
          baseAreaError={errField === "baseArea"}
          onBaseAreaChange={setBaseArea}
          onZonesChange={setWorkingZones}
          onRadiusChange={setServiceRadiusKm}
          onCoordsChange={(lat, lng) => setCoords({ lat, lng })}
        />
      )}

      {step === 4 && (
        <>
          <section className="wk-card">
            <CardHead
              icon={<ShieldCheck className="h-5 w-5" aria-hidden />}
              title="Identity & trade verification"
              caption="Your ID number is kept strictly private and used only by Peebee staff to verify your account."
            />
          </section>

          <IdDocumentPicker idType={idType} onChange={setIdType} />

          <div className="wk-stack">
            <Field label={`${activeIdMeta.label} number`} error={errField === "idNumber"}>
              <input
                required
                minLength={4}
                maxLength={60}
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                placeholder={activeIdMeta.placeholder}
                aria-invalid={errField === "idNumber" || undefined}
              />
            </Field>

            <Field label="Trade licence / certificate reference (optional)">
              <input
                maxLength={120}
                value={tradeCert}
                onChange={(e) => setTradeCert(e.target.value)}
                placeholder="e.g. ERA Electrical Permit, NWSC Plumber ID, Directorate of Industrial Training cert"
              />
            </Field>
          </div>

          <section className="wk-card" style={{ gap: 10 }}>
            <p className="wk-lbl">Review summary</p>
            <div className="wk-sum-row">
              <span>Account</span>
              <b>{kind === "company" ? `${companyName.trim()} (Company)` : `${displayName.trim()} (Individual)`}</b>
            </div>
            <div className="wk-sum-row">
              <span>Primary field</span>
              <b>{primaryField ? workCategoryLabel(primaryField) : "—"}</b>
            </div>
            <div className="wk-sum-row">
              <span>Categories &amp; services</span>
              <b>
                {activeCategories.length} {activeCategories.length === 1 ? "category" : "categories"} · {selectedIds.length} {selectedIds.length === 1 ? "service" : "services"}
              </b>
            </div>
            <div className="wk-sum-row">
              <span>Coverage</span>
              <b>
                {baseArea.trim() || "—"} ({serviceRadiusKm} km) · {workingZones.length} {workingZones.length === 1 ? "zone" : "zones"}
              </b>
            </div>
          </section>
        </>
      )}

      <ActionBar onBack={step > 1 ? prevStep : undefined} backDisabled={busy}>
        {step < 4 ? (
          <button
            type="button"
            onClick={nextStep}
            disabled={services.length === 0 && step === 2}
            className="wk-act"
          >
            Continue <ArrowRight className="h-[22px] w-[22px]" strokeWidth={2.6} aria-hidden />
          </button>
        ) : (
          <button type="submit" disabled={busy || services.length === 0} className="wk-act">
            {busy ? "Submitting…" : "Submit for verification"}
            {!busy && <ShieldCheck className="h-[22px] w-[22px]" strokeWidth={2.4} aria-hidden />}
          </button>
        )}
      </ActionBar>
    </form>
  );
}
