"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ChevronRight, KeyRound, Pencil, Settings2, X } from "lucide-react";
import type { AuthUser } from "@peebee/shared";
import { AccountUsernameSettings } from "@peebee/shared/account-username-settings";
import type { ProviderProfile, ProviderProfileAccount } from "@peebee/shared/provider-profile";
import type { ProviderDirectory, ProviderType } from "@peebee/shared/provider-workspaces";
import { api, TOKEN_KEY } from "../../lib/api";
import { SERVICE_META, initials, membershipLabel, statusChip, workspaceHref } from "./services";
import { businessSections } from "../../lib/business-sections";
import { StatusChip } from "./ui";

const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_PHOTO = 4 * 1024 * 1024;
const message = (cause: unknown) => cause instanceof Error ? cause.message : "Something went wrong. Please try again.";

/** Loads the one Provider profile (identity + every service's onboarding details). */
export function useProviderProfile() {
  const [profile, setProfile] = useState<ProviderProfile | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    api.providerProfile().then(result => { if (active) { setProfile(result); setError(""); } }).catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [version]);
  return { profile, error, reload: () => setVersion(value => value + 1) };
}

function usePhoto(userId: string, hasPhoto: boolean, version: number) {
  const [photo, setPhoto] = useState<{ key: string; url: string } | null>(null);
  const key = hasPhoto ? `${userId}:${version}` : "";
  useEffect(() => {
    if (!key) return;
    let objectUrl: string | null = null; let active = true;
    api.userPhotoBlob(userId).then(blob => { if (!active) return; objectUrl = URL.createObjectURL(blob); setPhoto({ key, url: objectUrl }); }).catch(() => undefined);
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [userId, key]);
  return photo && photo.key === key ? photo.url : null;
}

/** General details every service shares: name, photo, email and password. Never a phone number. */
export function ProfileCard({ user, profile, onChanged }: { user: AuthUser; profile: ProviderProfile | null; onChanged: () => void }) {
  const identity = profile?.identity;
  const [photoVersion, setPhotoVersion] = useState(0);
  const photo = usePhoto(user.id, identity?.hasPhoto ?? !!user.hasProfilePhoto, photoVersion);
  const [editing, setEditing] = useState<"profile" | "password" | null>(null);
  const [name, setName] = useState(user.name);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const displayName = identity?.name || user.name;
  const email = identity?.email ?? user.email ?? null;

  async function run(task: () => Promise<void>, done: string) {
    setBusy(true); setError(""); setNotice("");
    try { await task(); setNotice(done); onChanged(); } catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  }
  const saveName = (event: React.FormEvent) => { event.preventDefault(); void run(async () => { await api.updateMyDisplayName(name.trim()); setEditing(null); }, "Name saved"); };
  const savePassword = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => { const result = await api.changePassword(current, next); localStorage.setItem(TOKEN_KEY, result.token); setCurrent(""); setNext(""); setEditing(null); }, "Password changed");
  };
  const pickPhoto = (picked: File | undefined) => {
    if (!picked) return;
    if (!PHOTO_TYPES.has(picked.type)) { setError("Use a JPEG, PNG or WebP photo."); return; }
    if (picked.size > MAX_PHOTO) { setError("That photo is too large (max 4MB)."); return; }
    void run(async () => { await api.uploadUserProfilePhoto(picked); setPhotoVersion(value => value + 1); }, "Photo saved");
  };
  const removePhoto = () => void run(async () => { await api.deleteUserProfilePhoto(); setPhotoVersion(value => value + 1); }, "Photo removed");

  return <section className="pv-card pv-profile-card" aria-labelledby="pv-profile-name">
    <div className="pv-profile">
      <button type="button" className="pv-profile-photo" aria-label={photo ? "Change photo" : "Add a photo"} onClick={() => file.current?.click()} disabled={busy}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo ? <img src={photo} alt="" /> : <span className="pv-avatar pv-avatar--lg" aria-hidden>{initials(displayName)}</span>}
        <span className="pv-profile-camera" aria-hidden><Camera size={14} /></span>
      </button>
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={event => { pickPhoto(event.target.files?.[0]); event.target.value = ""; }} />
      <div className="pv-row-text">
        <h2 id="pv-profile-name">{displayName}</h2>
        {email && <p className="pv-muted">{email}{identity?.emailVerified && <> · <span className="pv-verified">Verified</span></>}</p>}
        <p className="pv-muted">One Provider profile for every service you provide.</p>
      </div>
      <button type="button" className="pv-icon-button" aria-label="Edit profile" aria-expanded={editing === "profile"} onClick={() => { setEditing(editing === "profile" ? null : "profile"); setName(displayName); }}><Pencil size={16} aria-hidden /></button>
    </div>
    {editing === "profile" && <form className="pv-profile-form" onSubmit={saveName}>
      <label className="pv-field"><span>Name</span><input value={name} onChange={event => setName(event.target.value)} required maxLength={80} autoComplete="name" /></label>
      <div className="pv-actions">
        <button className="pv-button pv-button--primary" disabled={busy || !name.trim()}>Save name</button>
        {photo && <button type="button" className="pv-button" onClick={removePhoto} disabled={busy}>Remove photo</button>}
        <button type="button" className="pv-button pv-button--quiet" onClick={() => setEditing(null)}><X size={16} aria-hidden />Cancel</button>
      </div>
    </form>}
    <AccountUsernameSettings key={user.id} api={api} className="pv-profile-form pv-field" inputClassName="w-full" buttonClassName="pv-button pv-button--primary" />
    {editing === "password" && <form className="pv-profile-form" onSubmit={savePassword}>
      <label className="pv-field"><span>Current password</span><input type="password" value={current} onChange={event => setCurrent(event.target.value)} required autoComplete="current-password" /></label>
      <label className="pv-field"><span>New password</span><input type="password" value={next} onChange={event => setNext(event.target.value)} required minLength={8} autoComplete="new-password" /></label>
      <div className="pv-actions">
        <button className="pv-button pv-button--primary" disabled={busy || next.length < 8}>Change password</button>
        <button type="button" className="pv-button pv-button--quiet" onClick={() => setEditing(null)}><X size={16} aria-hidden />Cancel</button>
      </div>
    </form>}
    {editing !== "password" && user.passwordSet !== false && <button type="button" className="pv-row pv-profile-link" onClick={() => setEditing("password")}><span className="pv-well"><KeyRound size={18} aria-hidden /></span><span className="pv-row-text"><strong>Password</strong><small>Change the password you sign in with</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></button>}
    {error && <p role="alert" className="pv-alert">{error}</p>}
    {notice && <p role="status" className="pv-note">{notice}</p>}
  </section>;
}

const EDITABLE_LABELS: Record<string, string> = {
  displayName: "Trading name", legalName: "Registered name",
  name: "Business name", cuisine: "Cuisine", description: "Description", address: "Address",
  companyName: "Company name", bio: "About", baseArea: "Based in",
  tagline: "Tagline", location: "Location",
};
/** Labels that read differently in one section. */
const SECTION_LABELS: Partial<Record<ProviderType, Record<string, string>>> = { work: { displayName: "Name on Work" }, learn: { name: "School name" } };
/** Editable fields that may be left empty. */
const OPTIONAL_FIELDS = new Set(["cuisine", "description", "address", "bio", "baseArea", "tagline", "location"]);

/** What kind of business this is, in the owner's words: Merchant store, Food business, Work business or Independent worker. */
export function businessKind(type: ProviderType, account: ProviderProfileAccount) {
  if (type === "work") return account.fields.find(field => field.key === "kind")?.value === "Company" ? "Work business" : "Independent worker";
  if (type === "merchant") return "Merchant store";
  if (type === "food") return "Food business";
  if (type === "car") return account.fields.find(field => field.key === "kind")?.value || "Car partner";
  if (type === "learn") {
    const kind = account.fields.find(field => field.key === "kind")?.value;
    return kind === "independent_tutor" ? "Independent tutor" : kind === "academy" ? "Academy" : kind === "college" ? "College" : kind === "training_centre" ? "Training centre" : "Learn school";
  }
  if (type === "gas") return "Fuel station";
  if (type === "studio") return "Creator channel";
  if (type === "pharmacy") return "Pharmacy";
  return "Boda rider";
}

function BusinessCard({ type, account, onChanged }: { type: ProviderType; account: ProviderProfileAccount; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(account.editable ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const meta = SERVICE_META[type]; const Icon = meta.icon;
  const shown = account.fields.filter(field => field.value && field.key !== "kind");
  // Learn: always show both switches (Available for chat and live, Accepting enrolment), even when the school filled every detail.
  // Car: keep the ride-request availability and self-drive listing rows visible too.
  const learnSwitches = type === "learn" ? shown.filter(field => field.key === "availability" || field.key === "accepting")
    : type === "car" ? shown.filter(field => field.key === "availability" || field.key === "listings") : [];
  const facts = learnSwitches.length
    ? [...shown.filter(field => !learnSwitches.includes(field)).slice(0, Math.max(0, 5 - learnSwitches.length)), ...learnSwitches]
    : shown.slice(0, 5);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      // Each section edits through the endpoint that owns it. Merchant: PATCH /v1/merchants/:id (owners, managers, finance).
      if (type === "merchant") await api.updateMerchant(account.id, { displayName: values.displayName?.trim(), legalName: values.legalName?.trim() });
      // Food: PATCH /v1/restaurants/me with this business selected by the X-Provider headers (owner only).
      if (type === "food") await api.updateProviderRestaurant(account.id, {
        name: values.name?.trim(), cuisine: values.cuisine?.trim() ?? "", description: values.description?.trim() ?? "", address: values.address?.trim() ?? "",
      });
      // Work: PUT /v1/work/provider/me with this account selected by the X-Provider headers (owner only). Never a phone number.
      if (type === "work") await api.updateProviderWork(account.id, {
        displayName: values.displayName?.trim(), ...(values.companyName !== undefined ? { companyName: values.companyName.trim() } : {}),
        bio: values.bio?.trim() ?? "", baseArea: values.baseArea?.trim() ?? "",
      });
      // Learn: PATCH /v1/education/studio/schools/:id (owner only). Never a phone number.
      if (type === "learn") await api.studioUpdateSchool(account.id, {
        name: values.name?.trim(), tagline: values.tagline?.trim() ?? "", bio: values.bio?.trim() ?? "", location: values.location?.trim() ?? "",
      });
      setEditing(false); onChanged();
    } catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  }
  const ref = { type, id: account.id, name: account.name, status: account.status, membership: account.membership };
  return <article id={`${type}-${account.id}`} className="pv-card pv-business" aria-label={`${businessKind(type, account)}: ${account.name}`}>
    <div className="pv-row pv-business-head">
      <span className="pv-well pv-well--gold"><Icon size={20} aria-hidden /></span>
      <span className="pv-row-text"><strong>{account.name}</strong><small>{businessKind(type, account)} · {membershipLabel(account.membership)}</small></span>
      <StatusChip {...statusChip(account.status)} />
    </div>
    {!editing ? facts.length > 0 && <dl className="pv-facts">{facts.map(field => <div key={field.key}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl>
      : <form className="pv-profile-form" onSubmit={save}>
        {Object.keys(account.editable ?? {}).map(key => <label key={key} className="pv-field"><span>{SECTION_LABELS[type]?.[key] ?? EDITABLE_LABELS[key] ?? key}</span><input value={values[key] ?? ""} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} required={!OPTIONAL_FIELDS.has(key)} minLength={OPTIONAL_FIELDS.has(key) ? undefined : 2} /></label>)}
        {error && <p role="alert" className="pv-alert">{error}</p>}
        <div className="pv-actions"><button className="pv-button pv-button--primary" disabled={busy}>Save details</button><button type="button" className="pv-button pv-button--quiet" onClick={() => { setEditing(false); setValues(account.editable ?? {}); }}><X size={16} aria-hidden />Cancel</button></div>
      </form>}
    {!editing && <div className="pv-actions pv-business-actions">
      {/* Opens the zone's Business settings (hours, photos and style, team, verification…) with this business selected. */}
      <a className="pv-button pv-button--primary pv-button--sm" href={workspaceHref(type, ref, type === "studio" ? "/profile" : type === "pharmacy" ? "/license" : "/business")}><Settings2 size={16} aria-hidden />{type === "studio" ? "Channel settings" : type === "pharmacy" ? "Manage licence" : "Manage business"}</a>
      {account.editable && <button type="button" className="pv-button pv-button--sm" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden />Edit details</button>}
      <a className="pv-button pv-button--ghost pv-button--sm" href={workspaceHref(type, ref)}>Open<ChevronRight size={16} aria-hidden /></a>
    </div>}
  </article>;
}

/** Every business on this Provider profile, grouped by service (Merchant first), each with its own Manage action. */
export function BusinessSections({ profile, directory, onChanged }: { directory: ProviderDirectory; profile: ProviderProfile | null; onChanged: () => void }) {
  useEffect(() => {
    if (!profile || !window.location.hash) return;
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [profile]);
  if (!profile) return <div className="pv-card pv-card--pad"><div className="pv-skeleton-row" /><div className="pv-skeleton-row" /></div>;
  const sections = businessSections(profile, directory);
  if (!sections.length) return <p className="pv-card pv-empty-card">No businesses yet. <a className="pv-link" href="/onboarding">Become a provider</a></p>;
  return <>{sections.map(section => {
    const meta = SERVICE_META[section.type]; const Icon = meta.icon;
    return <section key={section.type} id={section.type} aria-labelledby={`pv-section-${section.type}`} className="pv-service-section">
      <h3 id={`pv-section-${section.type}`} className="pv-label pv-label--icon"><Icon size={14} aria-hidden />{meta.label}</h3>
      <div className="pv-business-grid">{section.accounts.map(account => <BusinessCard key={account.id + account.membership} type={section.type} account={account} onChanged={onChanged} />)}</div>
    </section>;
  })}</>;
}
