"use client";

import type { TierView } from "../index.js";
import { Crown, Pause, Play, Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CsField, CsLoading, CsNotice, CsRange, CsSheet } from "./kit.js";
import { useMyChannel } from "./useMyChannel.js";
import { useStudio, useStudioNavAction } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { ugx } from "./format.js";

/** Memberships (Screens 42–43): stat cards, horizontal tier carousel with dots, and Add a tier bottom sheet. */
export default function MembersPage() {
  const { api } = useStudio();
  const { channel, config, loading } = useMyChannel();
  const [tiers, setTiers] = useState<TierView[] | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState(5000);
  const [perks, setPerks] = useState<string[]>(["Members-only posts"]);
  const [perkDraft, setPerkDraft] = useState("");
  const [addingPerk, setAddingPerk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const money = config?.monetization;
  const open = !!channel && !!money?.enabled && !!money.memberships;

  const load = useCallback(() => { api.myTiers().then((r) => setTiers(r.tiers)).catch((e) => setError(errorMessage(e))); }, [api]);
  useEffect(() => { if (channel && money?.enabled && money.memberships) load(); }, [channel, money, load]);

  const active = (tiers ?? []).filter((t) => t.active !== false);
  const canAdd = open && tiers !== null && active.length < (money?.maxTiers ?? 0);
  const inNav = useStudioNavAction(!loading && canAdd ? { label: "Add tier", icon: Plus, onClick: () => { setPrice(Math.max(money!.minTierPriceUgx, Math.min(money!.maxTierPriceUgx, 10000))); setSheetOpen(true); } } : null);

  if (loading) return <CsLoading />;
  if (!channel) return <CsNotice tone="info">Open a channel first to offer memberships.</CsNotice>;
  if (!money?.enabled || !money.memberships) return <CsNotice tone="info">Memberships are not available yet.</CsNotice>;

  function addPerk() {
    const clean = perkDraft.trim();
    if (clean && !perks.includes(clean)) setPerks((p) => [...p, clean]);
    setPerkDraft("");
    setAddingPerk(false);
  }

  async function create() {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await api.createTier({ name: name.trim(), description: description || undefined, priceUgx: price, perks: perks.filter(Boolean) });
      setDone(`“${name.trim()}” is on sale.`);
      setName(""); setDescription(""); setPerks(["Members-only posts"]);
      setSheetOpen(false);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const memberCount = (tiers ?? []).reduce((n, t) => n + t.members, 0);
  const estMonthly = (tiers ?? []).reduce((n, t) => n + t.members * t.priceUgx, 0);

  return (
    <div className="cs">
      <h1 className="page-title">Members</h1>

      <div className="cs-wstats">
        <div className="cs-wstat"><small>Members</small><b>{memberCount.toLocaleString()}</b></div>
        <div className="cs-wstat"><small>Tiers on sale</small><b>{active.length} of {money.maxTiers}</b></div>
      </div>
      <div className="cs-wstat cs-wstat--wide">
        <small>Last 30 days</small>
        <b>{ugx(estMonthly)}</b>
      </div>

      {error && <CsNotice tone="error">{error}</CsNotice>}
      {done && <CsNotice tone="ok">{done}</CsNotice>}

      <h2 className="cs-sec"><Crown aria-hidden />Tiers<span className="cs-count">{(tiers ?? []).length} of {money.maxTiers}</span></h2>

      {tiers && tiers.length > 0 && (
        <>
          <div
            ref={scrollRef}
            className="cs-tiers-scroll"
            onScroll={(e) => {
              const el = e.currentTarget;
              const idx = Math.round(el.scrollLeft / Math.max(1, el.clientWidth * 0.84));
              setActiveIdx(Math.max(0, Math.min(tiers.length - 1, idx)));
            }}
          >
            {tiers.map((t) => (
              <section key={t.id} className={t.active === false ? "cs-card cs-tier is-off" : "cs-card cs-tier"}>
                <div className="cs-tier-top">
                  <span className="cs-tier-ico"><Crown aria-hidden /></span>
                  <div className="cs-tier-name-row">
                    <b>{t.name}</b>
                    <span className="cs-pill">{t.members} member{t.members === 1 ? "" : "s"}</span>
                  </div>
                </div>
                <p className="cs-tier-price">{ugx(t.priceUgx)} <small>/ {t.periodDays === 30 ? "month" : `${t.periodDays} days`}</small></p>
                {t.description && <p className="cs-tier-desc">{t.description}</p>}
                {t.perks.length > 0 && <ul className="cs-perks">{t.perks.map((p) => <li key={p}><i className="cs-dot" aria-hidden />{p}</li>)}</ul>}
                <button type="button" onClick={async () => { await api.updateTier(t.id, { active: t.active === false }).catch((e) => setError(errorMessage(e))); load(); }} className={t.active === false ? "cs-btn cs-btn--gold cs-full" : "cs-btn cs-btn--outline cs-full"}>
                  {t.active === false ? <><Play aria-hidden />Turn back on</> : <><Pause aria-hidden />Stop selling</>}
                </button>
              </section>
            ))}
          </div>
          {tiers.length > 1 && (
            <div className="cs-carousel-dots" aria-hidden>
              {tiers.map((t, i) => <button key={t.id} type="button" className={activeIdx === i ? "cs-carousel-dot is-on" : "cs-carousel-dot"} onClick={() => scrollRef.current?.scrollTo({ left: i * scrollRef.current.clientWidth * 0.84, behavior: "smooth" })} />)}
            </div>
          )}
        </>
      )}

      {tiers?.length === 0 && (
        <div className="cs-empty-card">
          <span className="cs-empty-ico" aria-hidden><Crown /></span>
          <b>No tiers yet</b>
          {canAdd && <button type="button" onClick={() => setSheetOpen(true)} className="cs-btn cs-btn--gold cs-btn--sm"><Plus aria-hidden />Add tier</button>}
        </div>
      )}

      {!inNav && canAdd && tiers && tiers.length > 0 && (
        <button type="button" onClick={() => setSheetOpen(true)} className="cs-btn cs-btn--gold cs-full"><Plus aria-hidden />Add tier</button>
      )}

      <CsSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Add a tier"
        footer={
          <button type="button" disabled={busy || !name.trim()} onClick={() => void create()} className="cs-btn cs-btn--gold cs-full">
            <Plus aria-hidden />{busy ? "Adding…" : "Add tier"}
          </button>
        }
      >
        <CsField id="mt-name" label="Name" value={name} onChange={setName} maxLength={40} placeholder="Supporter" required />
        <CsRange
          id="mt-price"
          label="Price per month"
          value={price}
          display={ugx(price)}
          min={money.minTierPriceUgx}
          max={money.maxTierPriceUgx}
          step={1000}
          minLabel={ugx(money.minTierPriceUgx)}
          maxLabel={ugx(money.maxTierPriceUgx)}
          onChange={setPrice}
        />
        <CsField id="mt-desc" label="What members get" value={description} onChange={setDescription} maxLength={300} placeholder="Short description" />
        <div className="space-y-2">
          <span className="cs-label mb-0">Perks</span>
          <div className="cs-tags-row">
            {perks.map((p) => (
              <span key={p} className="cs-tag-pill">
                {p}
                <button type="button" aria-label={`Remove perk ${p}`} onClick={() => setPerks((prev) => prev.filter((x) => x !== p))}><X className="h-3.5 w-3.5" /></button>
              </span>
            ))}
            {addingPerk ? (
              <form onSubmit={(e) => { e.preventDefault(); addPerk(); }} className="cs-box field-box min-h-[36px] rounded-full px-3">
                <input autoFocus value={perkDraft} onChange={(e) => setPerkDraft(e.target.value)} onBlur={addPerk} placeholder="Perk" className="h-8 w-28 text-sm" />
              </form>
            ) : (
              <button type="button" onClick={() => setAddingPerk(true)} className="cs-tag-add"><Plus className="h-3.5 w-3.5" aria-hidden />Add perk</button>
            )}
          </div>
        </div>
      </CsSheet>
    </div>
  );
}
