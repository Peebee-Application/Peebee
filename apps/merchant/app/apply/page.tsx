"use client";

import { Select } from "@peebee/shared/select";
import { providerHosted } from "@peebee/shared/provider-path";

import type { MerchantCategory } from "@peebee/shared";
import { ArrowLeft, ChevronRight, LocateFixed, MapPin, Store } from "lucide-react";
import { useEffect, useState } from "react";
import { initials } from "../../components/account/AccountUI";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

/**
 * Merchant onboarding: the only place Merchant asks for its own details (business names, category, first outlet and
 * its location). Name, photo and email already live on the Provider profile, so they are shown, never asked for
 * again; the account's phone prefills the business phone. Once submitted, these details appear as the Merchant
 * section of the Provider profile.
 */
export default function ApplyPage() {
  const { user, refreshMerchants, logout } = useAuth();
  const [categories, setCategories] = useState<MerchantCategory[]>([]);
  const [businessKind, setBusinessKind] = useState<"business" | "personal_seller">("business");
  const [legalName, setLegalName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [outletName, setOutletName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [phone, setPhone] = useState(() => user?.phone ?? "");
  const [address, setAddress] = useState("");
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { api.merchantCategories().then((r) => { setCategories(r.categories); setCategoryId(r.categories[0]?.id ?? ""); }).catch((e) => setError(errorMessage(e))); }, []);

  function captureLocation() {
    setBusy(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (position) => { setLocation({ lat: position.coords.latitude, lng: position.coords.longitude }); setBusy(false); },
      () => { setError("Location is required to register the outlet and protect in-store payments."); setBusy(false); },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!location) { setError("Capture the outlet location before submitting."); return; }
    setBusy(true);
    setError("");
    try {
      await api.applyAsMerchant({ legalName, displayName, outletName, categoryId, businessKind, phone: phone || undefined, address: address || undefined, ...location } as any);
      await refreshMerchants();
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  }

  return <div className="pv-main pv-narrow pv-stack mx-apply" data-testid="merchant-apply">
    <header className="pv-greeting">
      <p className="pv-label">Become a provider · Merchant</p>
      <h1 className="pv-title">Register your business</h1>
      <p className="pv-muted">Tell us about your business. Peebee reviews every application before you can take payments.</p>
    </header>

    {user && <section aria-labelledby="mx-applying">
      <h2 id="mx-applying" className="pv-label">Applying as</h2>
      {/* From the Provider profile; profiles never show phone numbers. */}
      <a href={providerHosted ? "/?tab=account" : "#"} className="pv-card pv-row" aria-disabled={!providerHosted || undefined}>
        <span className="pv-avatar pv-avatar--lg" aria-hidden>{initials(user.name)}</span>
        <span className="pv-row-text"><strong>{user.name}</strong><small>{user.email ?? "Your Peebee account"}</small><small>From your Provider profile</small></span>
        {providerHosted && <ChevronRight size={18} aria-hidden className="pv-chevron" />}
      </a>
    </section>}

    <form onSubmit={submit} className="pv-card mx-form mx-form-columns" aria-labelledby="mx-business-title">
      <div className="mx-form-group">
      <div className="mx-form-head"><span className="pv-well"><Store size={20} aria-hidden /></span><h2 id="mx-business-title" className="pv-h2">Business details</h2></div>
      <div className="pv-field">
        <span id="mx-kind">Seller type</span>
        <Select aria-labelledby="mx-kind" value={businessKind} onValueChange={(v) => setBusinessKind(v === "personal_seller" ? "personal_seller" : "business")}>
          <option value="business">Registered business / Supermarket</option>
          <option value="personal_seller">Independent grocery shop / Stall / Individual seller</option>
        </Select>
      </div>
      <label className="pv-field"><span>{businessKind === "personal_seller" ? "Owner full name" : "Registered legal name"}</span><input required value={legalName} onChange={(e) => setLegalName(e.target.value)} placeholder={businessKind === "personal_seller" ? "As on your National ID" : "As on your registration"} autoComplete="organization" /></label>
      <label className="pv-field"><span>Trading name</span><input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="The name customers know" /></label>
      <div className="pv-field"><span id="mx-category">Business category</span><Select aria-labelledby="mx-category" required value={categoryId} onValueChange={(value) => setCategoryId(value)}><option value="">Choose a category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</Select></div>
      </div>

      <div className="mx-form-group">
      <div className="mx-form-head"><span className="pv-well"><MapPin size={20} aria-hidden /></span><h2 className="pv-h2">First outlet</h2></div>
      <label className="pv-field"><span>Outlet name</span><input required value={outletName} onChange={(e) => setOutletName(e.target.value)} placeholder="For example, Kampala Road" /></label>
      <label className="pv-field"><span>Outlet address</span><input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, building or landmark" autoComplete="street-address" /></label>
      <label className="pv-field"><span>Business phone</span><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Customers and Peebee can call this" inputMode="tel" autoComplete="tel" />{user?.phone && <small>Prefilled from your Peebee account. Change it if the business uses another number.</small>}</label>
      <button type="button" onClick={captureLocation} disabled={busy} className="pv-button pv-button--block" aria-pressed={location ? true : undefined}><LocateFixed size={18} aria-hidden />{location ? `Location captured (${location.lat.toFixed(4)}, ${location.lng.toFixed(4)})` : "Capture outlet location"}</button>
      </div>
      {error && <p role="alert" className="pv-alert mx-full">{error}</p>}
      <button disabled={busy || !location} className="pv-button pv-button--primary pv-button--block mx-full">{busy ? "Submitting…" : "Submit for review"}</button>
    </form>
    {providerHosted
      ? <a href="/onboarding?service=merchant" className="pv-back"><ArrowLeft size={16} aria-hidden />Back to Become a provider</a>
      : <button type="button" onClick={logout} className="pv-text-button">Use another account</button>}
  </div>;
}
