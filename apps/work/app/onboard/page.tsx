"use client";

import {
  distinctServiceCategories,
  WORK_ID_TYPES,
  workCategoryLabel,
  type WorkProviderIdType,
  type WorkPublicSettings,
  type WorkService,
} from "@peebee/shared";
import { ArrowLeft, ArrowRight, Building2, Check, ShieldCheck, User } from "lucide-react";
import { useEffect, useState } from "react";
import { ProviderServicesPicker } from "../../components/ProviderServicesPicker";
import { WorkingZonesEditor } from "../../components/WorkingZonesEditor";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

const STEPS = [
  { id: 1, label: "Profile" },
  { id: 2, label: "Field & Services" },
  { id: 3, label: "Working Zones" },
  { id: 4, label: "Verification" },
] as const;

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
  const [phone, setPhone] = useState(user?.phone ?? "");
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

  function validateStep(s: 1 | 2 | 3 | 4): string | null {
    if (s === 1) {
      if (displayName.trim().length < 2) return "Enter your full name.";
      if (kind === "company" && companyName.trim().length < 2) return "Enter your company name.";
      if (phone.trim() && phone.trim().length < 7) return "Enter a valid phone number.";
      return null;
    }
    if (s === 2) {
      if (selectedIds.length === 0) return "Choose your primary field and at least one service you offer.";
      if (kind === "individual" && activeCategories.length > maxCategories) {
        return `Individual accounts can cover up to ${maxCategories} categories. Remove a category or switch to a Company account.`;
      }
      return null;
    }
    if (s === 3) {
      if (!baseArea.trim()) return "Enter your base neighbourhood or town.";
      if (workingZones.length === 0) return "Select at least one working zone where you accept jobs.";
      return null;
    }
    if (idNumber.trim().length < 4) {
      return kind === "company"
        ? "Enter your URSB registration number or owner ID number for verification."
        : "Enter your ID number (NIN, Passport, or Driving Permit) for verification.";
    }
    return null;
  }

  function nextStep() {
    const issue = validateStep(step);
    if (issue) {
      setError(issue);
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
      setError(issue);
      return;
    }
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

  return (
    <form onSubmit={submit} className="space-y-5 pb-6">
      <div className="space-y-2">
        <p className="text-xs font-black uppercase tracking-wider text-gold">
          Step {step} of {STEPS.length} · {STEPS[step - 1].label}
        </p>
        <h1 className="text-2xl font-black text-ink">
          {step === 1
            ? "Set up your provider profile"
            : step === 2
              ? "Define your field & services"
              : step === 3
                ? "Set your working zones"
                : "Verify your identity"}
        </h1>
        <p className="text-sm font-medium text-ink-500">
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

        <div className="grid grid-cols-4 gap-1.5 pt-1" aria-label="Onboarding progress">
          {STEPS.map((s) => (
            <div key={s.id} className="space-y-1">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  s.id <= step ? "bg-gold" : "bg-[var(--border-faint)]"
                }`}
              />
              <span className={`block truncate text-[11px] font-bold ${s.id === step ? "text-ink" : "text-ink-500"}`}>
                {s.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {loadError && (
        <div className="rounded-2xl bg-red-500/10 p-3 text-sm font-bold text-red-600" role="alert">
          {loadError}
        </div>
      )}
      {error && (
        <div className="rounded-2xl bg-red-500/10 p-3 text-sm font-bold text-red-600" role="alert">
          {error}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <section className="space-y-2">
            <h2 className="text-sm font-black uppercase tracking-wider text-ink-500">Account type</h2>
            <div className="grid grid-cols-2 gap-2.5">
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
                    className="select-card items-start gap-1 text-left"
                  >
                    <k.icon className="select-card__icon h-5 w-5 text-ink-500" aria-hidden />
                    <span className="select-card__title text-lg text-ink">{k.label}</span>
                    <span className="select-card__sub !text-xs">{k.hint}</span>
                  </button>
                ))}
            </div>
          </section>

          <section className="home-card space-y-4 p-4">
            <label className="block space-y-1">
              <span className="text-sm font-bold text-ink-500">{kind === "company" ? "Contact person" : "Your full name"}</span>
              <input
                required
                minLength={2}
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Samuel Mukasa"
                className="w-full text-base font-medium text-ink outline-none"
              />
            </label>

            {kind === "company" && (
              <label className="block space-y-1">
                <span className="text-sm font-bold text-ink-500">Registered company / business name</span>
                <input
                  required
                  minLength={2}
                  maxLength={100}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Kampala Prime Facilities Ltd"
                  className="w-full text-base font-medium text-ink outline-none"
                />
              </label>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-sm font-bold text-ink-500">Work phone number</span>
                <input
                  type="tel"
                  value={phone ?? ""}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+256 7XX XXX XXX"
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
                  placeholder="e.g. 5"
                  className="w-full text-base font-medium text-ink outline-none"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-sm font-bold text-ink-500">Short professional bio (optional)</span>
              <textarea
                rows={3}
                maxLength={500}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Tools you carry, specialist equipment, training, or notable work…"
                className="w-full resize-none text-base font-medium text-ink outline-none"
              />
            </label>
          </section>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          {services.length === 0 && !loadError ? (
            <p className="text-base text-ink-500">Loading services…</p>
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
          onBaseAreaChange={setBaseArea}
          onZonesChange={setWorkingZones}
          onRadiusChange={setServiceRadiusKm}
          onCoordsChange={(lat, lng) => setCoords({ lat, lng })}
        />
      )}

      {step === 4 && (
        <div className="space-y-4">
          <section className="home-card space-y-4 p-4">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden />
              <div>
                <p className="text-sm font-black text-ink">Identity &amp; trade verification</p>
                <p className="text-xs font-medium text-ink-500">
                  Your ID number is kept strictly private and used only by Peebee staff to verify your account.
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
              <span className="text-sm font-bold text-ink-500">Trade licence / certificate reference (optional)</span>
              <input
                maxLength={120}
                value={tradeCert}
                onChange={(e) => setTradeCert(e.target.value)}
                placeholder="e.g. ERA Electrical Permit, NWSC Plumber ID, Directorate of Industrial Training cert"
                className="w-full text-base font-medium text-ink outline-none"
              />
            </label>
          </section>

          <section className="home-card space-y-2 p-4 text-sm">
            <p className="text-xs font-black uppercase tracking-wider text-ink-500">Review summary</p>
            <div className="flex justify-between gap-2">
              <span className="text-ink-500">Account</span>
              <span className="font-bold text-ink">
                {kind === "company" ? `${companyName.trim()} (Company)` : `${displayName.trim()} (Individual)`}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-ink-500">Primary field</span>
              <span className="font-bold text-ink">
                {primaryField ? workCategoryLabel(primaryField) : "—"}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-ink-500">Categories &amp; services</span>
              <span className="font-bold text-ink">
                {activeCategories.length} {activeCategories.length === 1 ? "category" : "categories"} · {selectedIds.length} {selectedIds.length === 1 ? "service" : "services"}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-ink-500">Coverage</span>
              <span className="text-right font-bold text-ink">
                {baseArea.trim() || "—"} ({serviceRadiusKm} km) · {workingZones.length} {workingZones.length === 1 ? "zone" : "zones"}
              </span>
            </div>
          </section>
        </div>
      )}

      <div className="flex items-center gap-2.5 pt-2">
        {step > 1 && (
          <button
            type="button"
            onClick={prevStep}
            disabled={busy}
            className="inline-flex min-h-14 items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-faint)] px-5 text-base font-black text-ink transition active:scale-[0.98]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back
          </button>
        )}

        {step < 4 ? (
          <button
            type="button"
            onClick={nextStep}
            disabled={services.length === 0 && step === 2}
            className="inline-flex min-h-14 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-gold px-5 text-lg font-black text-ink-gold shadow transition active:scale-[0.98] disabled:opacity-50"
          >
            Continue <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        ) : (
          <button
            type="submit"
            disabled={busy || services.length === 0}
            className="min-h-14 flex-1 rounded-2xl bg-gold px-5 text-lg font-black text-ink-gold shadow transition active:scale-[0.98] disabled:opacity-50"
          >
            {busy ? "Submitting…" : "Submit for verification"}
          </button>
        )}
      </div>
    </form>
  );
}
