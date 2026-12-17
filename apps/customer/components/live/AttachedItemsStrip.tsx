"use client";

import type { AttachedItem } from "@peebee/shared";
import { AttachmentThumb, attachmentCtaIcon } from "@peebee/shared/creator-studio/AttachPicker";
import Link from "next/link";

const isMoney = (item: AttachedItem) => item.itemType === "product" || item.itemType === "dish" || item.itemType === "service";

/** A Clarion Give button opens the call with its Give sheet (quick giving amounts) already up. */
export function attachedCtaHref(item: Pick<AttachedItem, "targetUrl" | "itemType">): string {
  if (item.itemType !== "campaign" && item.itemType !== "project") return item.targetUrl;
  const [path, hash = ""] = item.targetUrl.split("#");
  return path + (path!.includes("?") ? "&" : "?") + "give=1" + (hash ? "#" + hash : "");
}

/**
 * The items a creator attached to a live stream or a video, each with the button that matches it: Buy (or Add to
 * cart) for a product, Order for a dish, Book for a service, Give, Sign or Join for Clarion. One or two sit stacked;
 * more scroll sideways. On a post page (`surface="card"`) it follows the page's light or dark look.
 */
export function AttachedItemsStrip({ items, surface = "video" }: { items: AttachedItem[] | null | undefined; surface?: "video" | "card" }) {
  if (!items?.length) return null;
  const scroll = items.length > 2;
  return (
    <div className={scroll ? "-mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" : "space-y-2"} data-testid="attached-items" aria-label="Attached items">
      {items.map((item) => {
        const Icon = attachmentCtaIcon(item);
        const card = surface === "video"
          ? "bg-white/95 text-[#111] shadow-[0_4px_16px_rgba(0,0,0,0.18)] dark:border dark:border-white/10 dark:bg-[rgb(18_18_18/0.8)] dark:text-white dark:shadow-none"
          : "bg-[rgb(var(--surface-muted))] text-ink";
        return (
          <div key={`${item.itemType}:${item.itemId}`} data-testid={`attached-item-${item.itemType}`}
            className={`flex min-h-16 items-center gap-3 rounded-[20px] p-2 backdrop-blur-md ${card} ${scroll ? "w-[85%] shrink-0 snap-start" : "w-full"}`}>
            <Link href={item.targetUrl} aria-label={`Open ${item.title}`} className="shrink-0"><AttachmentThumb item={item} size={48} /></Link>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-[14px] font-bold leading-tight">{item.title}</p>
              <p className={`mt-0.5 truncate text-[12.5px] ${isMoney(item) ? "font-extrabold text-[#8a6d12] dark:text-gold" : surface === "video" ? "text-[#4b5563] dark:text-white/75" : "text-ink-500"}`}>{item.subtitle}</p>
            </div>
            <Link href={attachedCtaHref(item)} data-testid="attached-cta" aria-label={`${item.ctaLabel}: ${item.title}`}
              className="flex h-11 min-w-[92px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-gold px-4 text-[14px] font-extrabold text-ink-gold transition active:scale-95">
              <Icon className="h-[15px] w-[15px]" strokeWidth={2.4} aria-hidden />{item.ctaLabel}
            </Link>
          </div>
        );
      })}
    </div>
  );
}
