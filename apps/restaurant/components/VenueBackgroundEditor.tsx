"use client";
/* eslint-disable @next/next/no-img-element -- local previews and private blobs */
import type { Restaurant } from "@peebee/shared";
import { ImagePlus, Moon, Sun, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../lib/api";
import "./venue-showcase.css";

type Variant = "light" | "dark";
const TYPES = ["image/jpeg", "image/png", "image/webp"];

/** The saved background for one variant, loaded as a private blob. */
function useSaved(restaurant: Restaurant, variant: Variant) {
  const key = variant === "dark" ? restaurant.background_dark_key : restaurant.background_key;
  const [image, setImage] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true, url: string | undefined;
    api.restaurantBackgroundBlob(restaurant.id, variant, key).then((blob) => { if (!live) return; url = URL.createObjectURL(blob); setImage({ key, url }); }).catch(() => {});
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [restaurant.id, variant, key]);
  return key && image?.key === key ? image.url : null;
}

/** One phone-shaped preview: the photo with the storefront's wash, the venue name and a hint of the menu card. */
function ScenePreview({ variant, url, name, onPick, onRemove, busy }: { variant: Variant; url: string | null; name: string; onPick: (file: File) => void; onRemove?: () => void; busy: boolean }) {
  const Icon = variant === "dark" ? Moon : Sun;
  return (
    <div className="venue-bg-tile" data-variant={variant}>
      <label className="venue-bg-phone" aria-label={`${url ? "Change" : "Choose"} the ${variant === "dark" ? "evening" : "daytime"} background`}>
        {url ? <img src={url} alt="" /> : <span className="venue-bg-empty"><ImagePlus size={28} aria-hidden /></span>}
        <span className="venue-bg-wash" aria-hidden />
        <span className="venue-bg-name" aria-hidden>{name}</span>
        <span className="venue-bg-card" aria-hidden />
        <input type="file" accept={TYPES.join(",")} className="sr-only" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onPick(file); }} />
      </label>
      <div className="venue-bg-foot">
        <span className="venue-bg-mode"><Icon size={16} aria-hidden />{variant === "dark" ? "Evening" : "Daytime"}</span>
        {onRemove && <button type="button" disabled={busy} onClick={onRemove} className="venue-bg-remove" aria-label={`Remove the ${variant === "dark" ? "evening" : "daytime"} background`}><Trash2 size={16} aria-hidden /></button>}
      </div>
    </div>
  );
}

/** Venue background: the photo behind the storefront in the customer app, with an optional evening version for dark mode. */
export function VenueBackgroundEditor({ restaurant, onSaved }: { restaurant: Restaurant; onSaved: () => Promise<void> }) {
  const savedLight = useSaved(restaurant, "light"), savedDark = useSaved(restaurant, "dark");
  const [pending, setPending] = useState<{ variant: Variant; file: File; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => () => { if (pending) URL.revokeObjectURL(pending.url); }, [pending]);

  function pick(variant: Variant, file: File) {
    setMessage(null);
    if (!TYPES.includes(file.type) || !file.size || file.size > 4 * 1024 * 1024) { setMessage("Choose a JPG, PNG or WebP image under 4 MB."); return; }
    setPending({ variant, file, url: URL.createObjectURL(file) });
  }
  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true); setMessage(null);
    try { await action(); await onSaved(); setPending(null); setMessage(done); } catch (err) { setMessage(errorMessage(err)); } finally { setBusy(false); }
  }
  const url = (variant: Variant) => (pending?.variant === variant ? pending.url : variant === "dark" ? savedDark : savedLight);
  const has = (variant: Variant) => !!(variant === "dark" ? restaurant.background_dark_key : restaurant.background_key);

  return (
    <section className="home-card space-y-4" aria-labelledby="venue-bg-title">
      <h2 id="venue-bg-title" className="font-bold">Venue background</h2>
      <div className="grid grid-cols-2 gap-3">
        {(["light", "dark"] as const).map((variant) => (
          <ScenePreview key={variant} variant={variant} url={url(variant)} name={restaurant.name} busy={busy} onPick={(file) => pick(variant, file)}
            onRemove={has(variant) && pending?.variant !== variant ? () => void run(() => api.removeRestaurantBackground(variant), "Background removed.") : undefined} />
        ))}
      </div>
      {pending && (
        <div className="grid grid-cols-2 gap-3">
          <button type="button" disabled={busy} onClick={() => setPending(null)} className="min-h-12 rounded-full border border-[var(--border-faint)] font-bold">Cancel</button>
          <button type="button" disabled={busy} onClick={() => void run(() => api.uploadRestaurantBackground(pending.file, pending.variant), "Background saved.")} className="min-h-12 rounded-full bg-gold font-bold text-ink-gold disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
        </div>
      )}
      {message && <p role="status" className="text-sm">{message}</p>}
    </section>
  );
}
