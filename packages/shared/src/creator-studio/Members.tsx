"use client";

import type { TierView } from "../index.js";
import { CirclePlus, Crown, Lock, LockOpen, Plus, Users } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CsArea, CsField, CsLoading, CsNotice } from "./kit.js";
import { useMyChannel } from "./useMyChannel.js";
import { useStudio, useStudioNavAction } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { ugx } from "./format.js";

/** Memberships: a charcoal summary, one card per tier, then "Add a tier". "Add tier" is the bottom-nav action. */
export default function MembersPage() {
  const { api } = useStudio();
  const { channel, config, loading } = useMyChannel();
  const [tiers, setTiers] = useState<TierView[] | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState(5000);
  const [perks, setPerks] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const ctaRef = useRef<() => void>(() => undefined);
  const money = config?.monetization;
  const open = !!channel && !!money?.enabled && !!money.memberships;

  const load = useCallback(() => { api.myTiers().then((r) => setTiers(r.tiers)).catch((e) => setError(errorMessage(e))); }, []);
  useEffect(() => { if (channel && money?.enabled && money.memberships) load(); }, [channel, money, load]);

  const active = (tiers ?? []).filter((t) => t.active !== false);
  const canAdd = open && tiers !== null && active.length < (money?.maxTiers ?? 0);
  const inNav = useStudioNavAction(!loading && canAdd ? { label: busy ? "Adding…" : "Add tier", icon: Plus, busy, disabled: busy, onClick: () => ctaRef.current() } : null);

  if (loading) return <CsLoading />;
  if (!channel) return <CsNotice tone="info">Open a channel first to offer memberships.</CsNotice>;
  if (!money?.enabled || !money.memberships) return <CsNotice tone="info">Memberships are not available yet.</CsNotice>;

  async function create() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await api.createTier({ name: name.trim(), description: description || undefined, priceUgx: price, perks: perks.split("\n").map((p) => p.trim()).filter(Boolean) });
      setDone(`“${name.trim()}” is on sale.`);
      setName(""); setDescription(""); setPerks("");
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  ctaRef.current = () => {
    if (busy) return;
    if (!name.trim()) { document.getElementById("mt-name")?.focus(); return; }
    if (price < money.minTierPriceUgx || price > money.maxTierPriceUgx) { document.getElementById("mt-price")?.focus(); return; }
    void create();
  };
  const memberCount = (tiers ?? []).reduce((n, t) => n + t.members, 0);

  return (
    <div className="cs">
      <h1 className="page-title">Memberships</h1>
      <section className="cs-hero" aria-label="Memberships">
        <div className="cs-hero-id"><span className="cs-bal-ico"><Users aria-hidden /></span><b className="cs-hero-title">Memberships</b></div>
        <dl className="cs-bal-stats">
          <div><dt>Members</dt><dd>{memberCount.toLocaleString()}</dd></div>
          <div><dt>Tiers used</dt><dd>{active.length} of {money.maxTiers}</dd></div>
        </dl>
      </section>
      {error && <CsNotice tone="error">{error}</CsNotice>}
      {done && <CsNotice tone="ok">{done}</CsNotice>}

      {(tiers ?? []).map((t) => (
        <section key={t.id} className={t.active === false ? "cs-card cs-tier is-off" : "cs-card cs-tier"}>
          <div className="cs-tier-top">
            <span className="cs-tier-ico"><Crown aria-hidden /></span>
            <div className="cs-tier-copy">
              <b>{t.name}</b>
              <div className="cs-tier-name">
                <span className="cs-price">{ugx(t.priceUgx)} <small>/ {t.periodDays === 30 ? "month" : `${t.periodDays} days`}</small></span>
                <span className="cs-pill">{t.members} member{t.members === 1 ? "" : "s"}</span>
              </div>
            </div>
          </div>
          {t.description && <p className="cs-tier-desc">{t.description}</p>}
          {t.perks.length > 0 && <ul className="cs-perks">{t.perks.map((p) => <li key={p}><i className="cs-dot" aria-hidden />{p}</li>)}</ul>}
          {t.active === false && <p className="cs-note">Not for sale. Current members keep access until their period ends.</p>}
          <button type="button" onClick={async () => { await api.updateTier(t.id, { active: t.active === false }).catch((e) => setError(errorMessage(e))); load(); }} className={t.active === false ? "cs-btn cs-btn--gold cs-full" : "cs-btn cs-full"}>
            {t.active === false ? <><LockOpen aria-hidden />Turn back on</> : <><Lock aria-hidden />Stop selling</>}
          </button>
        </section>
      ))}

      {canAdd && (
        <form onSubmit={(e) => { e.preventDefault(); ctaRef.current(); }} className="cs-card">
          <h2 className="cs-h"><span className="cs-h-ico"><CirclePlus aria-hidden /></span>Add a tier<span className="cs-right">{ugx(money.minTierPriceUgx)} – {money.maxTierPriceUgx.toLocaleString()}</span></h2>
          <CsField id="mt-name" label="Name" value={name} onChange={setName} maxLength={40} required placeholder="Supporter" />
          <CsField id="mt-price" label="Price per month (UGX)" prefix="UGX" type="number" inputMode="numeric" value={price} onChange={(v) => setPrice(Number(v))} min={money.minTierPriceUgx} max={money.maxTierPriceUgx} required />
          <CsArea id="mt-desc" label="What members get (short)" value={description} onChange={setDescription} rows={2} maxLength={300} placeholder="Short description" />
          <CsArea id="mt-perks" label="Perks, one per line" value={perks} onChange={setPerks} rows={3} placeholder={"Members-only posts\nEarly access"} />
          {!inNav && <button type="submit" disabled={busy || !name.trim()} className="cs-btn cs-btn--gold cs-full"><Plus aria-hidden />{busy ? "Adding…" : "Add tier"}</button>}
        </form>
      )}
    </div>
  );
}
