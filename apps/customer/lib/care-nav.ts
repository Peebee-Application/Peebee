import { CalendarDays, FlaskConical, FolderLock, HandHeart, HandCoins, Pill, Stethoscope } from "lucide-react";

/** The Care cluster's bottom-nav links, in the approved order. Care home is the landing page, so it is not a link. */
export const CARE_NAV_ITEMS = [
  { id: "doctors", label: "Doctors", icon: Stethoscope, href: "/care/doctors" },
  { id: "visits", label: "Visits", icon: CalendarDays, href: "/care/visits" },
  { id: "tests", label: "Tests", icon: FlaskConical, href: "/care/tests" },
  { id: "records", label: "Records", icon: FolderLock, href: "/care/records" },
  { id: "refills", label: "Refills", icon: Pill, href: "/care/refills" },
  { id: "nurse", label: "Nurse", icon: HandHeart, href: "/care/nurse" },
  { id: "fund", label: "Fund", icon: HandCoins, href: "/care/fund" },
] as const;

export type CareNavId = (typeof CARE_NAV_ITEMS)[number]["id"];

/** Which Care link a path lights. Reminders, Family, Updates, clinics and pay requests light none. */
export function careNavItemForPath(pathname: string): CareNavId | null {
  const segment = pathname.split("/")[2];
  if (!segment) return null;
  return CARE_NAV_ITEMS.find((item) => item.id === segment)?.id ?? null;
}

export function isCarePath(pathname: string) {
  return pathname === "/care" || pathname.startsWith("/care/");
}
