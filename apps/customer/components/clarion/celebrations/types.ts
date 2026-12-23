import type { CelebrationOccasionKey } from "@peebee/shared";
import { Baby, Cake, Flower2, Gem, Gift, GraduationCap, Heart, PartyPopper, type LucideIcon } from "lucide-react";

export type OccasionKey = CelebrationOccasionKey;

export const OCCASION_LIST: Array<{
  key: OccasionKey;
  label: string;
  icon: LucideIcon;
  cover: string;
}> = [
  { key: "birthday", label: "Birthday", icon: Cake, cover: "/clarion/practice-birthday-cover.webp" },
  { key: "wedding", label: "Wedding", icon: Heart, cover: "/clarion/practice-wedding-cover.webp" },
  { key: "anniversary", label: "Anniversary", icon: Gem, cover: "/clarion/practice-anniversary-cover.webp" },
  { key: "graduation", label: "Graduation", icon: GraduationCap, cover: "/clarion/practice-graduation-cover.webp" },
  { key: "baby_shower", label: "Baby shower", icon: Baby, cover: "/clarion/practice-baby-shower-cover.webp" },
  { key: "retirement", label: "Retirement", icon: Gift, cover: "/clarion/practice-retirement-cover.webp" },
  { key: "memorial", label: "Remembrance", icon: Flower2, cover: "/clarion/practice-memorial-cover.webp" },
  { key: "other", label: "Other", icon: PartyPopper, cover: "/clarion/practice-other-celebration-cover.webp" },
];

export const OCCASION_MAP: Record<OccasionKey, (typeof OCCASION_LIST)[number]> = Object.fromEntries(
  OCCASION_LIST.map((item) => [item.key, item]),
) as Record<OccasionKey, (typeof OCCASION_LIST)[number]>;

export function occasionMeta(key?: string | null) {
  if (key && Object.prototype.hasOwnProperty.call(OCCASION_MAP, key)) {
    return OCCASION_MAP[key as OccasionKey];
  }
  return OCCASION_MAP.other;
}

export type VenueVisibility = "after_rsvp" | "after_verify" | "always_invited";

export const VENUE_VISIBILITY_OPTIONS: Array<{ value: VenueVisibility; label: string; sub: string }> = [
  { value: "after_rsvp", label: "After RSVP", sub: "Shown once the guest responds yes" },
  { value: "after_verify", label: "After verification", sub: "Shown right after opening the invite" },
  { value: "always_invited", label: "Always, to invited guests", sub: "Visible on the invitation card" },
];

export type CelebrationCardVM = {
  id: string;
  title: string;
  occasion: OccasionKey;
  schedule: string;
  host?: string;
  status?: "draft" | "published" | "cancelled" | string;
  visibility?: "public" | "private";
  cover?: string | null;
  guestsCount?: number;
  goingCount?: number;
  admittedCount?: number;
  giftsTotalUgx?: number;
  pendingCount?: number;
};

export type GuestVM = {
  id: string;
  name: string;
  status: "yes" | "no" | "invited" | "revoked";
  checkedIn: boolean;
  inviteVersion?: number;
  plusOnes?: number;
};

export type WishVM = {
  id: string;
  name: string;
  text: string;
  time?: string;
  hidden?: boolean;
};

export type CommentVM = {
  id: string;
  name: string;
  text: string;
  time?: string;
  isHost?: boolean;
  hidden?: boolean;
};

export type UpdateVM = {
  id: string;
  text: string;
  author?: string;
  time?: string;
  image?: string | null;
  hidden?: boolean;
};

export type GiftRecordVM = {
  id: string;
  name: string;
  amountUgx: number;
  date: string;
  note?: string;
};

export type GiftIdeaVM = {
  label: string;
  amount: number;
};

export const DEFAULT_GIFT_IDEAS: GiftIdeaVM[] = [
  { label: "Toast", amount: 15_000 },
  { label: "Cake", amount: 35_000 },
  { label: "Flowers", amount: 50_000 },
  { label: "Dinner", amount: 100_000 },
];

export function formatKampalaDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-UG", {
    timeZone: "Africa/Kampala",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
