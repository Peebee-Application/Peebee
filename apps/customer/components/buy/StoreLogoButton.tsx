"use client";

import Link from "next/link";
import { venueInitials } from "../food/VenueLogoButton";
import { ProductImage } from "../ProductImage";

/** The store's logo as the dish screen's round 46px profile-style button; opens the store page (initials on gold when there is no logo). */
export function StoreLogoButton({ storeId, name, logoUrl }: { storeId?: string | null; name?: string | null; logoUrl?: string | null }) {
  const inner = logoUrl
    ? <ProductImage src={logoUrl} alt="" className="h-full w-full object-cover" />
    : <span aria-hidden="true">{venueInitials(name)}</span>;
  const label = name ? `Open ${name}` : "Open store";
  return storeId
    ? <Link href={`/store/${encodeURIComponent(storeId)}`} className="menu-item-venue-logo" aria-label={label}>{inner}</Link>
    : <span className="menu-item-venue-logo" aria-label={label}>{inner}</span>;
}
