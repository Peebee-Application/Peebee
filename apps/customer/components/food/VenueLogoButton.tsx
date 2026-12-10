"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";

/** Up to two initials of a venue's name, for the gold chip when it has no logo. */
export function venueInitials(name?: string | null) {
  const words = (name ?? "").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w && !/^(the|and|of)$/i.test(w));
  return words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "P";
}

/** The venue's logo as a round profile-style button on the dish screen; opens the venue's single-view page. */
export function VenueLogoButton({ restaurantId, name, logoKey }: { restaurantId: string; name?: string; logoKey?: string | null }) {
  const [image, setImage] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    if (!logoKey) return;
    let live = true, url: string | undefined;
    api.restaurantLogoBlob(restaurantId, logoKey)
      .then((blob) => { if (live && blob.type.startsWith("image/")) { url = URL.createObjectURL(blob); setImage({ key: logoKey, url }); } })
      .catch(() => {});
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [restaurantId, logoKey]);
  const logo = image && image.key === logoKey ? image.url : null;
  return (
    <Link href={`/restaurants/${encodeURIComponent(restaurantId)}`} className="menu-item-venue-logo" aria-label={name ? `Open ${name}` : "Open venue"}>
      {logo
        // Venue logos are blob URLs fetched from the API; next/image cannot optimize these.
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={logo} alt="" />
        : <span aria-hidden="true">{venueInitials(name)}</span>}
    </Link>
  );
}
