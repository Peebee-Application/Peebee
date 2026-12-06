/** Owner photos for the wash & fold bags. Each picture belongs to one package.
 *  The id and the name are checked separately. If they name different bags, no
 *  picture is shown, so a mismatched row cannot borrow the wrong photo. */

const LAUNDRY_PACKAGE_PHOTOS = [
  {
    key: "single",
    ids: ["lp_single", "single-load", "single_load"],
    names: ["single load"],
    src: "/laundry/single-load.webp",
    alt: "Single load laundry bag",
  },
  {
    key: "couple",
    ids: ["lp_couple", "couple-load", "couple_load"],
    names: ["couple load"],
    src: "/laundry/couple-load.webp",
    alt: "Couple load laundry bag",
  },
  {
    key: "family",
    ids: ["lp_family", "family-load", "family_load"],
    names: ["family load"],
    src: "/laundry/family-load.webp",
    alt: "Family load laundry bag",
  },
] as const;

export type LaundryPackagePhoto = { src: string; alt: string };

function normName(value: string): string {
  return value.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

function normSlug(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/-+/g, "-");
}

type Photo = (typeof LAUNDRY_PACKAGE_PHOTOS)[number];

function matchId(id: string): Photo | undefined {
  if (!id) return undefined;
  return LAUNDRY_PACKAGE_PHOTOS.find((photo) => photo.ids.some((candidate) => normSlug(candidate) === id));
}

function matchName(name: string, nameSlug: string): Photo | undefined {
  if (!name) return undefined;
  return LAUNDRY_PACKAGE_PHOTOS.find((photo) => photo.names.some((candidate) => normName(candidate) === name || normSlug(candidate) === nameSlug));
}

/** The photo for this package, or null when it is not one of the three bags or the id and name disagree. */
export function laundryPackagePhoto(pkg: { id?: string | null; name?: string | null }): LaundryPackagePhoto | null {
  const byId = matchId(normSlug(pkg.id ?? ""));
  const byName = matchName(normName(pkg.name ?? ""), normSlug(pkg.name ?? ""));
  if (byId && byName && byId.key !== byName.key) return null;
  const match = byId ?? byName;
  if (!match) return null;
  return { src: match.src, alt: match.alt };
}
