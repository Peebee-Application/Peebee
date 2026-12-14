"use client";

import Link from "next/link";

import { FOOD_BUSINESS_TYPES, type FoodBusinessType } from "@peebee/shared";
import type { Restaurant } from "@peebee/shared";
import { foodBusinessLabel } from "@peebee/shared";
import { providerHosted } from "@peebee/shared/provider-path";
import { ArrowLeft, Building2, LogOut, MapPin, Palette, Settings, Store, User, LifeBuoy, ChevronRight, Clock, GraduationCap, Pencil } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { AppearanceSettings } from "../../components/AppearanceSettings";
import { CoverEditor } from "../../components/CoverEditor";
import { VenueBackgroundEditor } from "../../components/VenueBackgroundEditor";
import { LogoEditor } from "../../components/LogoEditor";
import { BusinessStyleEditor } from "../../components/BusinessStyleEditor";
import { ChangePasswordPanel } from "../../components/ChangePasswordPanel";
import { LanguageSettings } from "../../components/LanguageSettings";
import { PracticeModeCard } from "../../components/PracticeMode";
import { Accordion } from "../../components/Accordion";
import { TabBar } from "../../components/TabBar";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { PageLoading } from "../../components/PageLoading";

const LocationMapPicker = dynamic(
  () => import("../../components/LocationMapPicker").then((m) => m.LocationMapPicker),
  { ssr: false },
);

function Field({
  label,
  value,
  onChange,
  placeholder,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <div className="space-y-1">
      <label className="text-base font-semibold text-ink-500">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-h-14 w-full rounded-xl border border-[var(--border-faint)] px-4 text-lg outline-none focus:border-gold"
      />
    </div>
  );
}


function initials(name?: string | null) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

const STATUS_LABEL: Record<Restaurant["status"], string> = {
  pending_approval: "Pending approval",
  active: "Active",
  suspended: "Suspended",
};

export default function AccountPage() {
  const { user, restaurant: authRestaurant, restaurantReady, refreshRestaurant, logout } = useAuth();
  const [restaurant, setRestaurant] = useState<Restaurant | null>(authRestaurant);

  const [businessType, setBusinessType] = useState<FoodBusinessType | "">("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [openTime, setOpenTime] = useState("");
  const [closeTime, setCloseTime] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [tab, setTab] = useState<"business" | "settings">("business");

  useEffect(() => {
    api
      .myRestaurant()
      .then((res) => applyRestaurant(res.restaurant))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The business can arrive from auth after this screen mounts; fill the form from it so Save updates, never re-applies.
  useEffect(() => {
    if (authRestaurant && !restaurant) applyRestaurant(authRestaurant);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authRestaurant]);

  function applyRestaurant(r: Restaurant) {
    setRestaurant(r);
    setName(r.name);
    setBusinessType(r.business_type ?? "restaurant");
    setDescription(r.description ?? "");
    setCuisine(r.cuisine ?? "");
    setPhone(r.phone ?? "");
    setAddress(r.address ?? "");
    if (r.lat != null && r.lng != null) setCoords({ lat: r.lat, lng: r.lng });
    setOpenTime(r.open_time ?? "");
    setCloseTime(r.close_time ?? "");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      if (!businessType) throw new Error("Choose your food business type.");
      const input = {
        businessType,
        name,
        description: description || undefined,
        cuisine: cuisine || undefined,
        phone: phone || undefined,
        address: address || undefined,
        lat: coords?.lat,
        lng: coords?.lng,
        openTime: openTime || null,
        closeTime: closeTime || null,
      };
      const res = restaurant ? await api.updateRestaurant(input) : await api.applyAsRestaurant(input);
      applyRestaurant(res.restaurant);
      await refreshRestaurant();
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleOpen(isOpen: boolean) {
    if (!restaurant) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateRestaurant({ isOpen });
      applyRestaurant(res.restaurant);
      await refreshRestaurant();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }


  // Inside Peebee Provider: the person's name, photo and email live on the one Provider profile (never a phone).
  // This screen links there, and keeps only the food business: its details, hours, pickup pin, photos and style.
  if (providerHosted) {
    if (!restaurantReady || (authRestaurant && !restaurant)) return <PageLoading label="Loading your food business…" />;
    const timeField = "min-h-12 w-full rounded-2xl px-4 text-base";
    const businessFields = (
      <>
        <fieldset className="pz-full">
          <legend className="mb-3 text-base font-bold">What kind of food business do you run?</legend>
          <div className="pv-choices food-type-choices" role="radiogroup" aria-label="Food business type">
            {FOOD_BUSINESS_TYPES.map(type => (
              <button key={type.value} type="button" role="radio" aria-checked={businessType === type.value} className="pv-choice !items-start"
                onClick={() => setBusinessType(type.value)}>
                <span className="pv-row-text"><strong>{type.label}</strong><small>{type.description}</small></span>
              </button>
            ))}
          </div>
        </fieldset>
        <label className="pz-field">Business name<input required value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Kampala Kitchen" /></label>
        <label className="pz-field">Cuisine<input value={cuisine} onChange={e => setCuisine(e.target.value)} placeholder="e.g. Ugandan, fast food, pizza" /></label>
        <label className="pz-field pz-full">Description<input value={description} onChange={e => setDescription(e.target.value)} placeholder="A short line about your food business" /></label>
        <label className="pz-field">Address<input value={address} onChange={e => setAddress(e.target.value)} placeholder="Street, area" /></label>
        <div className="pz-field">
          <span>Pickup location</span>
          <button type="button" onClick={() => setShowMap(true)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-gold px-4 text-base font-bold text-gold">
            <MapPin className="h-4 w-4" strokeWidth={2} aria-hidden />
            {coords ? "Change pickup pin" : "Set pickup pin"}
          </button>
          {coords && <small>Pinned at {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}: where a rider collects orders.</small>}
        </div>
        <div className="pz-field pz-full">
          <span>Scheduled hours (optional)</span>
          <div className="flex items-center gap-2">
            <input type="time" aria-label="Opens at" value={openTime} onChange={e => setOpenTime(e.target.value)} className={timeField} />
            <span className="text-sm text-ink-500">to</span>
            <input type="time" aria-label="Closes at" value={closeTime} onChange={e => setCloseTime(e.target.value)} className={timeField} />
          </div>
          <small>Opens and closes automatically at these times (Uganda time). A manual change lasts until the next scheduled time. Leave both empty for manual control.</small>
        </div>
        {error && <p role="alert" className="pv-alert !m-0">{error}</p>}
        {saved && <p role="status" className="text-sm font-semibold text-green">Saved.</p>}
        <button type="submit" disabled={busy || !name.trim() || !businessType} className="pz-full min-h-14 w-full rounded-full bg-gold px-4 text-lg font-bold text-ink-gold disabled:opacity-60">
          {busy ? "Saving…" : restaurant ? "Save changes" : "Register food business"}
        </button>
      </>
    );
    const mapPicker = showMap && (
      <LocationMapPicker
        initial={coords ?? undefined}
        onCancel={() => setShowMap(false)}
        onConfirm={(loc) => {
          setCoords({ lat: loc.lat, lng: loc.lng });
          setAddress(loc.address ?? `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`);
          setShowMap(false);
        }}
      />
    );
    const profileCard = (
      /* eslint-disable-next-line @next/next/no-html-link-for-pages -- Provider root is a full navigation out of the zone. */
      <a href="/?tab=account" className="pv-card pv-row" data-testid="provider-profile-link">
        <span className="pv-avatar pv-avatar--lg" aria-hidden>{initials(user?.name)}</span>
        <span className="pv-row-text"><strong>{user?.name ?? "Your Peebee profile"}</strong>{user?.email && <small>{user.email}</small>}<small>Name, photo and sign-in are managed in Provider</small></span>
        <ChevronRight size={18} aria-hidden className="pv-chevron" />
      </a>
    );

    if (!restaurant) {
      // Registration: who is applying comes from the Provider profile; only the food business is asked for.
      return (
        <div className="pz-page pz-narrow">
          <a href="/onboarding?service=food" className="inline-flex min-h-11 items-center gap-2 text-base font-bold text-ink-500"><ArrowLeft className="h-5 w-5" aria-hidden />Services</a>
          <header className="pz-head"><div><p className="pz-kicker">Food on Peebee</p><h1 className="pz-title">Register your food business</h1></div></header>
          <section aria-labelledby="food-applying-as" className="grid gap-2">
            <h2 id="food-applying-as" className="pv-label">Applying as</h2>
            {profileCard}
          </section>
          <form onSubmit={submit} className="home-card pz-form pz-form-columns">{businessFields}</form>
          {mapPicker}
        </div>
      );
    }

    const refreshPhotos = async () => { const res = await api.myRestaurant(); setRestaurant(res.restaurant); await refreshRestaurant(); };
    const typeLabel = foodBusinessLabel(restaurant.business_type);
    const hours = restaurant.open_time && restaurant.close_time ? `${restaurant.open_time.slice(0, 5)}–${restaurant.close_time.slice(0, 5)}` : "Manual open and close";
    return (
      <div className="pz-page pz-dash" data-testid="food-account">
        <header className="pz-head"><div><p className="pz-kicker">{restaurant.name}</p><h1 className="pz-title">Account</h1></div></header>
        <div className="pz-col">
          <section aria-labelledby="food-profile" className="grid gap-2">
            <h2 id="food-profile" className="pv-label">Provider profile</h2>
            {profileCard}
          </section>
          <section aria-labelledby="food-details" className="grid gap-2">
            <h2 id="food-details" className="pv-label">Food business</h2>
            <div className="pv-card pv-rows">
              <div className="pv-row">
                <span className="pv-well"><Store size={20} aria-hidden /></span>
                <span className="pv-row-text"><strong>{restaurant.name}</strong><small>{[typeLabel, restaurant.cuisine].filter(Boolean).join(" · ")}</small></span>
              </div>
              <div className="pv-row">
                <span className="pv-well"><Clock size={20} aria-hidden /></span>
                <span className="pv-row-text"><strong>{STATUS_LABEL[restaurant.status]}</strong><small>{hours}</small></span>
                {restaurant.status === "active" && (
                  <button type="button" role="switch" aria-checked={!!restaurant.is_open} aria-label={`${restaurant.name} accepting new orders`} disabled={busy}
                    onClick={() => void toggleOpen(!restaurant.is_open)} className="food-switch">
                    <span>{restaurant.is_open ? "Open" : "Closed"}</span><span aria-hidden className="food-switch-track"><span /></span>
                  </button>
                )}
              </div>
              {restaurant.status === "pending_approval" && <p className="pv-row text-sm text-ink-500">An admin needs to approve your food business before customers can see it.</p>}
              {restaurant.status === "suspended" && <p className="pv-row text-sm text-ink-500">Contact support if you think this is a mistake.</p>}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Provider root profile. */}
              <a href="/?tab=account#food" className="pv-row"><span className="pv-well"><Pencil size={18} aria-hidden /></span><span className="pv-row-text"><strong>Food details on your profile</strong><small>Name, cuisine and address also show on Provider</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></a>
            </div>
          </section>
          <Accordion title="Photos and style" icon={Palette}>
            <CoverEditor restaurant={restaurant} onSaved={refreshPhotos} />
            <VenueBackgroundEditor restaurant={restaurant} onSaved={refreshPhotos} />
            <LogoEditor restaurant={restaurant} onSaved={refreshPhotos} />
            <BusinessStyleEditor restaurant={restaurant} onSaved={refreshPhotos} />
          </Accordion>
          <nav aria-label="Food account" className="pv-tiles">
            <Link href="/help" className="pv-tile"><span className="pv-well"><LifeBuoy size={20} aria-hidden /></span><span className="pv-tile-text"><strong>Help &amp; support</strong><small>Chat with us</small></span></Link>
            <Link href="/practice" className="pv-tile"><span className="pv-well"><GraduationCap size={20} aria-hidden /></span><span className="pv-tile-text"><strong>Practice</strong><small>Learn without real orders</small></span></Link>
          </nav>
          <LanguageSettings />
          <a href="/settings" className="pv-card pv-row" data-testid="provider-settings-link"><span className="pv-well"><Settings size={20} aria-hidden /></span><span className="pv-row-text"><strong>Settings</strong><small>Appearance, password, notifications and sign out</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></a>
        </div>
        <section aria-labelledby="food-edit" className="pz-col">
          <form onSubmit={submit} className="home-card pz-form pz-form-columns">
            <h2 id="food-edit" className="pz-full text-xl font-bold">Business details</h2>
            {businessFields}
          </form>
        </section>
        {mapPicker}
      </div>
    );
  }

  return (
    <div className="space-y-5 px-4 pb-6 pt-4">
      <h1 className="text-3xl font-black text-ink">Account</h1>

      <section className="home-card flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold">
          <User className="h-6 w-6" strokeWidth={1.75} aria-hidden />
        </span>
        <span>
          <span className="block text-xl font-bold text-ink">{user?.name ?? "—"}</span>
          {/* Profiles never show phone numbers. */}
          {user?.email && <span className="block text-base text-ink-500">{user.email}</span>}
        </span>
      </section>

      {restaurant && (
        <section className="home-card flex items-center gap-3">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
              restaurant.status === "active" ? "bg-green/15 text-green" : "bg-gold/15 text-gold"
            }`}
          >
            <Store className="h-4.5 w-4.5" strokeWidth={1.75} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-bold text-ink">{STATUS_LABEL[restaurant.status]}</span>
            {restaurant.status === "pending_approval" && (
              <span className="block text-xs text-ink-500">
                An admin needs to approve your food business before customers can see it.
              </span>
            )}
            {restaurant.status === "suspended" && (
              <span className="block text-xs text-ink-500">Contact support if you think this is a mistake.</span>
            )}
          </span>
          {restaurant.status === "active" && (
            <label className="flex shrink-0 items-center gap-2">
              <span className="text-lg font-bold text-ink">{restaurant.is_open ? "Open" : "Closed"}</span>
              <input
                type="checkbox"
                checked={!!restaurant.is_open}
                onChange={(e) => toggleOpen(e.target.checked)}
                disabled={busy}
                className="h-8 w-8 shrink-0 accent-gold"
              />
            </label>
          )}
        </section>
      )}

      <TabBar label="Account" active={tab} onChange={setTab} tabs={[{ id: "business", label: "Business", icon: Building2 }, { id: "settings", label: "Settings", icon: Settings }]} />

      {tab === "business" && (
        <div className="space-y-4" role="tabpanel" aria-label="Business">
      {restaurant && (
        <Accordion title="Photos and style" icon={Palette}>
      {restaurant&&<CoverEditor restaurant={restaurant} onSaved={async()=>{const res=await api.myRestaurant();setRestaurant(res.restaurant);await refreshRestaurant();}}/>}
      {restaurant&&<VenueBackgroundEditor restaurant={restaurant} onSaved={async()=>{const res=await api.myRestaurant();setRestaurant(res.restaurant);await refreshRestaurant();}}/>}
      {restaurant&&<LogoEditor restaurant={restaurant} onSaved={async()=>{const res=await api.myRestaurant();setRestaurant(res.restaurant);await refreshRestaurant();}}/>}
      {restaurant&&<BusinessStyleEditor restaurant={restaurant} onSaved={async()=>{const res=await api.myRestaurant();setRestaurant(res.restaurant);await refreshRestaurant();}}/>}
        </Accordion>
      )}
      <form onSubmit={submit} className="home-card space-y-3">
        <h2 className="text-xl font-bold text-ink">{restaurant ? "Business details" : "Register your food business"}</h2>
        <fieldset className="food-type-picker"><legend className="mb-3 text-sm font-semibold">What kind of food business do you run?</legend><div className="grid grid-cols-2 gap-3">{FOOD_BUSINESS_TYPES.map(type => <label key={type.value} className={`food-type-option ${businessType === type.value ? "selected" : ""}`}><input type="radio" name="businessType" required value={type.value} checked={businessType === type.value} onChange={() => setBusinessType(type.value)} /><span className="block font-bold">{type.label}</span><span className="mt-1 block text-xs text-ink-500">{type.description}</span></label>)}</div></fieldset>
        <Field label="Name" value={name} onChange={setName} placeholder="e.g. Kampala Kitchen" required />
        <Field label="Cuisine" value={cuisine} onChange={setCuisine} placeholder="e.g. Ugandan, fast food, pizza" />
        <Field label="Description" value={description} onChange={setDescription} placeholder="A short line about your food business" />
        <Field label="Phone" value={phone} onChange={setPhone} placeholder="+256…" />
        <Field label="Address" value={address} onChange={setAddress} placeholder="Street, area" />

        <div className="space-y-1">
          <label className="text-xs font-semibold text-ink-500">Scheduled hours (optional)</label>
          <div className="flex items-center gap-2">
            <input
              type="time"
              value={openTime}
              onChange={(e) => setOpenTime(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
            <span className="text-sm text-ink-500">to</span>
            <input
              type="time"
              value={closeTime}
              onChange={(e) => setCloseTime(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
          </div>
          <p className="text-xs text-ink-500">
            Your business opens and closes automatically at these times (Uganda time), even when the app is closed.
            A manual change lasts until the next scheduled opening or closing time. Leave both empty for manual control.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowMap(true)}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full border border-gold px-4 text-lg font-bold text-gold"
        >
          <MapPin className="h-4 w-4" strokeWidth={2} aria-hidden />
          {coords ? "Change pickup location" : "Set pickup location"}
        </button>
        {coords && (
          <p className="text-xs text-ink-500">
            Pinned at {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)} — this is where a rider picks up orders from.
          </p>
        )}

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {saved && <p className="text-sm font-medium text-green">Saved.</p>}

        <button
          type="submit"
          disabled={busy || !name.trim() || !businessType}
          className="min-h-14 w-full rounded-full bg-gold px-4 text-lg font-bold text-ink-gold disabled:opacity-60"
        >
          {busy ? "Saving…" : restaurant ? "Save changes" : "Register food business"}
        </button>
      </form>

        </div>
      )}

      {tab === "settings" && (
        <div className="space-y-4" role="tabpanel" aria-label="Settings">
      <Link href="/help" className="home-card flex min-h-16 items-center gap-3 !rounded-2xl text-lg font-bold text-ink">
        <LifeBuoy className="h-6 w-6 text-gold" strokeWidth={1.75} aria-hidden />
        <span className="flex-1">Help &amp; support</span>
        <ChevronRight className="h-6 w-6 shrink-0 text-ink-500" strokeWidth={1.75} aria-hidden />
      </Link>
      <PracticeModeCard role="restaurant" />
      {!restaurant&&<AppearanceSettings />}
      <LanguageSettings />
      <ChangePasswordPanel />

      <button
        onClick={logout}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full border border-red-300 px-4 text-lg font-bold text-red-600"
      >
        <LogOut className="h-4 w-4" strokeWidth={2} aria-hidden />
        Log out
      </button>

        </div>
      )}

      {showMap && (
        <LocationMapPicker
          initial={coords ?? undefined}
          onCancel={() => setShowMap(false)}
          onConfirm={(loc) => {
            setCoords({ lat: loc.lat, lng: loc.lng });
            setAddress(loc.address ?? `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`);
            setShowMap(false);
          }}
        />
      )}
    </div>
  );
}
