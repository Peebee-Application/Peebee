"use client";

import { Ban, Info, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BuyCardFront, type BuyCardProduct } from "../buy/BuyProductCard";
import { PHARMACY_WHO, pharmacyBlockedNote, pharmacySuitability, type PharmacyWho } from "../../lib/buy-redesign";
import "../../app/buy-redesign.css";

export type PharmacyCardProduct = BuyCardProduct & { store_id: string; rx_required?: boolean; not_suitable_for?: unknown; suitable_for?: unknown };

/**
 * Pharmacy product card. "+" flips the card left to right and asks only who it is for, never how much to take.
 * Unsuitable picks are blocked with a "Not suitable" banner; anything else is added and the card flips back.
 * Prescription-only items open the prescription sheet instead.
 */
export function PharmacyFlipCard({ product, inCart, onAdd, onNeedsRx }: {
  product: PharmacyCardProduct;
  inCart: number;
  onAdd: (who: PharmacyWho) => void;
  onNeedsRx: () => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const [who, setWho] = useState<PharmacyWho | null>(null);
  const [done, setDone] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const verdict = who ? pharmacySuitability(product, who) : null;

  function pick(next: PharmacyWho) {
    setWho(next);
    if (pharmacySuitability(product, next) === "blocked") return;
    onAdd(next);
    setDone(true);
    timer.current = window.setTimeout(() => { setFlipped(false); setWho(null); timer.current = window.setTimeout(() => setDone(false), 900); }, 420);
  }

  return (
    <div className={`buyx-rxflip${flipped ? " is-flipped" : ""}`}>
      <div className="buyx-rxflip__in">
        <div className="buyx-rxflip__face" aria-hidden={flipped || undefined}>
          <BuyCardFront
            product={product}
            tag={product.rx_required ? "Rx" : null}
            tagTone="dark"
            inCart={inCart}
            fallbackCategory="pharmacy"
            plusLabel={product.rx_required ? `${product.title} needs a prescription. Send yours` : `Add ${product.title}`}
            state={{ busy: false, done, onTrigger: (e) => { e.preventDefault(); if (product.rx_required) onNeedsRx(); else { setWho(null); setFlipped(true); } } }}
          />
        </div>
        <div className="buyx-rxflip__face buyx-rxflip__back" aria-hidden={!flipped || undefined} role="group" aria-label={`Who is ${product.title} for?`}>
          <div className="buyx-bk__hd">
            <b>{product.title}</b>
            <button type="button" className="buyx-bk__x" aria-label="Close" tabIndex={flipped ? 0 : -1} onClick={() => { setFlipped(false); setWho(null); }}><X size={15} aria-hidden /></button>
          </div>
          <p className="buyx-bk__lb">Who is it for?</p>
          <div className="buyx-bk__cs">
            {PHARMACY_WHO.map((w) => {
              const on = who === w;
              const bad = on && verdict === "blocked";
              return (
                <button key={w} type="button" tabIndex={flipped ? 0 : -1} aria-pressed={on} className={`buyx-bk__ch${on ? (bad ? " is-bad" : " is-on") : ""}`} onClick={() => pick(w)}>{w}</button>
              );
            })}
          </div>
          {who && verdict === "blocked" ? (
            <p className="buyx-bk__warn" role="alert"><Ban size={14} aria-hidden />{pharmacyBlockedNote(who)}</p>
          ) : verdict === "unknown" || who == null ? (
            <span className="buyx-bk__dtag"><Info size={12} aria-hidden />The pharmacist confirms before dispensing</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
