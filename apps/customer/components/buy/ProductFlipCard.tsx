"use client";

import { useCartPushReveal } from "../cart-push/CartPushReveal";
import {
  cardOptions,
  DEFAULT_PRODUCT_VARIATIONS,
  defaultSelection,
  deriveProductOptions,
  findVariant,
  selectValue,
  type ProductOption,
  type ProductVariationSettings,
  type Selection,
  type VariantLike,
} from "@peebee/shared";
import { Check, Loader2, X } from "lucide-react";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { OptionPicker } from "./OptionPicker";

export type FlipVariant = VariantLike & { id: string; title: string; price: number };

export type FlipProduct = {
  id: string;
  price: number;
  variants?: FlipVariant[] | null;
  options?: ProductOption[] | null;
  inventory_quantity?: number | null;
};

export type FlipFrontContext = {
  hasVariants: boolean;
  busy: boolean;
  done: boolean;
  onTrigger: (e: React.MouseEvent) => void;
};

/**
 * 3D flip wrapper for product cards with selectable variations.
 * - Products without card options render `renderFront` directly with zero extra DOM.
 * - Products with options flip 180deg on "+" tap to reveal the back face with
 *   colour swatches / size chips / dropdowns. The back-face picker DOM is lazy-mounted
 *   only after the user taps "+" on that specific card so large grids stay lightweight.
 */
export function ProductFlipCard({
  product,
  title,
  settings = DEFAULT_PRODUCT_VARIATIONS,
  featured = false,
  onAdd,
  onPrice,
  renderFront,
}: {
  product: FlipProduct;
  title: string;
  settings?: ProductVariationSettings;
  featured?: boolean;
  onAdd: (variant: FlipVariant | undefined) => unknown;
  onPrice?: (price: number | null, compareAt: number | null) => void;
  renderFront: (ctx: FlipFrontContext) => ReactNode;
}) {
  const cartPush = useCartPushReveal();
  const variants = useMemo(() => (product.variants ?? []) as FlipVariant[], [product.variants]);
  const options = useMemo(
    () => (product.options && product.options.length ? product.options : deriveProductOptions(variants, settings)),
    [product.options, variants, settings],
  );
  const onCard = useMemo(() => cardOptions(options, settings), [options, settings]);
  const hasVariants = onCard.length > 0;

  const [hasOpened, setHasOpened] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [selection, setSelection] = useState<Selection>(() => defaultSelection(variants, options));
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const panelId = useId();

  const chosen = hasVariants ? (findVariant(variants, options, selection) as FlipVariant | null) : variants[0] ?? null;
  const soldOut = !!chosen && chosen.inventory_quantity != null && chosen.inventory_quantity <= 0;

  useEffect(() => {
    if (!flipped) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFlipped(false);
        onPrice?.(null, null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flipped, onPrice]);

  async function commit(variant: FlipVariant | undefined) {
    setState("busy");
    try {
      await onAdd(variant);
      cartPush.reveal(`${product.id}:${variant?.id || "default"}`);
      setState("done");
      window.setTimeout(() => {
        setFlipped(false);
        onPrice?.(null, null);
        window.setTimeout(() => setState("idle"), 450);
      }, 650);
    } catch {
      setState("idle");
    }
  }

  function handleTrigger(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!hasVariants) {
      if (state === "busy") return;
      void commit(variants[0]);
      return;
    }
    if (!hasOpened) setHasOpened(true);
    setFlipped(true);
    if (chosen) {
      onPrice?.(Number(chosen.price), chosen.compare_at_price != null ? Number(chosen.compare_at_price) : null);
    }
  }

  function handleClose(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setFlipped(false);
    onPrice?.(null, null);
  }

  if (!hasVariants) {
    return (
      <>
        {renderFront({
          hasVariants: false,
          busy: state === "busy",
          done: state === "done",
          onTrigger: handleTrigger,
        })}
      </>
    );
  }

  return (
    <div className={`buy-flip${featured ? " is-featured" : ""}${flipped ? " is-flipped" : ""}`}>
      <div className="buy-flip__inner">
        <div className="buy-flip__face buy-flip__front" aria-hidden={flipped || undefined} {...(flipped ? { inert: true } : {})}>
          {renderFront({
            hasVariants: true,
            busy: state === "busy",
            done: state === "done",
            onTrigger: handleTrigger,
          })}
        </div>

        <div
          id={panelId}
          className="buy-flip__face buy-flip__back"
          aria-hidden={!flipped || undefined}
          {...(!flipped ? { inert: true } : {})}
        >
          {hasOpened && (
            <>
              <div className="buy-flip__head">
                <p className="buy-flip__title">{title}</p>
                <button
                  type="button"
                  className="buy-flip__close"
                  aria-label={`Close options for ${title}`}
                  onClick={handleClose}
                >
                  <X className="h-3.5 w-3.5" strokeWidth={2.6} aria-hidden />
                </button>
              </div>

              <div className="buy-flip__body">
                <OptionPicker
                  options={onCard}
                  variants={variants}
                  selection={selection}
                  idPrefix={panelId}
                  onSelect={(key, value) => {
                    const next = selectValue(variants, options, selection, key, value);
                    setSelection(next);
                    const v = findVariant(variants, options, next) as FlipVariant | null;
                    onPrice?.(v ? Number(v.price) : null, v?.compare_at_price != null ? Number(v.compare_at_price) : null);
                  }}
                />
              </div>

              <button
                type="button"
                className={`buy-flip__cta${state === "done" ? " is-done" : ""}`}
                disabled={!chosen || soldOut || state === "busy"}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void commit(chosen ?? undefined);
                }}
              >
                {state === "busy" ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : state === "done" ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden />
                    Added
                  </>
                ) : soldOut ? (
                  "Sold out"
                ) : chosen ? (
                  `Add · UGX ${Number(chosen.price).toLocaleString("en-UG")}`
                ) : (
                  "Choose options"
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
