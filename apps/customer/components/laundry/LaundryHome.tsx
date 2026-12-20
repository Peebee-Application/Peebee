"use client";

import { Ban, Bike, Building2, Check, ChevronLeft, Flame, Info, Shirt, Star, WashingMachine } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import { goUpFromModule } from "../../lib/nav-up";
import { Notice, Spinner } from "../work/WorkUI";
import { workFailure, type WorkFailure } from "../work/work-utils";
import { LaundryStore } from "./LaundryStore";
import { isBag, packageIcon, plain, sizeLabel, type LaundryCatalog, type LaundryPackage } from "./laundry-data";
import { laundryPackagePhoto } from "./laundry-package-photo";

const BOOK = "/services/laundry/book";

/** Laundry landing: what you need, the bag sizes, and the boda promise. Booking happens step by step at /services/laundry/book. */
export function LaundryHome() {
  const router = useRouter();
  useRegisterNavBack(true, () => goUpFromModule(router, window.location.pathname));
  const [data, setData] = useState<LaundryCatalog | null>(null);
  const [failure, setFailure] = useState<WorkFailure | null>(null);

  const load = useCallback(async () => {
    setFailure(null);
    try {
      setData(await api.laundryCatalog());
    } catch (err) {
      setFailure(workFailure(err));
    }
  }, []);
  useEffect(() => {
    api.laundryCatalog().then(setData).catch((err) => setFailure(workFailure(err)));
  }, []);

  const bags = (data?.packages ?? []).filter(isBag);

  return (
    <main className="lp-body mx-auto max-w-lg">
      <h1 className="page-title">Laundry</h1>

      <section className="lp-hero" aria-label="Pickup and return delivery">
        <img src="/home-hero/cleaning-laundry.webp" alt="" />
        <div className="lp-hero-shade" />
        <span className="lp-hero-tag"><Bike size={14} strokeWidth={2.4} aria-hidden />Pickup &amp; return delivery</span>
        <h2>Fresh laundry, at your door</h2>
      </section>

      <section aria-labelledby="lp-need">
        <div className="ph-section-heading"><h2 id="lp-need">What do you need?</h2></div>
        <div className="lp-tiles">
          <Link href={BOOK} className="lp-tile"><span className="ph-icon-chip"><WashingMachine size={28} strokeWidth={2} aria-hidden /></span><span>Wash &amp; fold</span></Link>
          <Link href={`${BOOK}?step=items&tab=dry_clean`} className="lp-tile"><span className="ph-icon-chip"><Shirt size={28} strokeWidth={2} aria-hidden /></span><span>Dry clean</span></Link>
          <Link href={`${BOOK}?step=items&tab=iron`} className="lp-tile"><span className="ph-icon-chip"><Flame size={28} strokeWidth={2} aria-hidden /></span><span>Ironing</span></Link>
          {/* Business laundry is quoted by hand: it goes to Help until quote requests exist. */}
          <Link href="/help" className="lp-tile"><span className="lp-badge">Quote</span><span className="ph-icon-chip"><Building2 size={28} strokeWidth={2} aria-hidden /></span><span>Business</span></Link>
        </div>
      </section>

      <section aria-labelledby="lp-sizes">
        <div className="ph-section-heading"><h2 id="lp-sizes">Wash &amp; fold bags</h2><Link href={BOOK} className="text-ink-500">See all</Link></div>
        {failure ? (
          <Notice failure={failure}><button type="button" className="font-bold underline" onClick={() => void load()}>Try again</button></Notice>
        ) : !data ? (
          <Spinner label="Loading sizes" />
        ) : (
          <Carousel bags={bags} onChoose={(p) => router.push(`${BOOK}?package=${encodeURIComponent(p.id)}`)} />
        )}
      </section>

      {data?.settings?.storeId && <LaundryStore storeId={data.settings.storeId} />}

      <p className="lp-foot"><Info size={18} aria-hidden />One price per Peebee bag.</p>
    </main>
  );
}

function Carousel({ bags, onChoose }: { bags: LaundryPackage[]; onChoose: (p: LaundryPackage) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Open on the Popular bag, with the neighbours peeking in on both sides.
  useEffect(() => {
    const el = ref.current;
    const card = el?.querySelector<HTMLElement>("[data-popular='true']");
    if (el && card) el.scrollLeft = Math.max(0, card.offsetLeft - el.offsetLeft - (el.clientWidth - card.clientWidth) / 2);
  }, [bags.length]);
  return (
    <div ref={ref} className="lp-carousel" role="list">
      {bags.map((p) => {
        const Icon = packageIcon(p);
        const photo = laundryPackagePhoto(p);
        const lines = (p.included ?? []).slice(0, 2);
        const no = (p.notAllowed ?? []).slice(0, 2);
        return (
          <article key={p.id} role="listitem" data-popular={p.popular} className={`lp-card lp-pk ${p.popular ? "lp-hl" : ""}`}>
            {p.popular ? <span className="lp-badge"><Star size={14} strokeWidth={2.6} aria-hidden />Popular</span> : null}
            {photo ? <img className="lp-pk-photo" src={photo.src} alt={photo.alt} width={800} height={450} loading="lazy" decoding="async" /> : null}
            <div className="lp-pk-head">
              <span className="ph-icon-chip"><Icon size={28} strokeWidth={2} aria-hidden /></span>
              <div className="min-w-0"><div className="lp-pk-name">{p.name}</div><div className="lp-pk-range">{sizeLabel(p)}</div></div>
            </div>
            <div className="lp-included">
              {lines.map((l) => <div key={l}><Check size={20} strokeWidth={2.6} aria-hidden />{l}</div>)}
              {no.length ? <div className="lp-policy-no"><Ban size={20} strokeWidth={2.4} aria-hidden />No {no.join(" or ").toLowerCase()}</div> : null}
            </div>
            <div className="lp-price"><small>Per bag</small><b>UGX {plain(p.priceUgx)}</b></div>
            <button type="button" className="lp-btn is-primary" onClick={() => onChoose(p)} aria-label={`Choose ${p.name}, see the bag policy`}>Choose</button>
          </article>
        );
      })}
    </div>
  );
}
