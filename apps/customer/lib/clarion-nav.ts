import { Cake, FolderHeart, Megaphone, PiggyBank, ScrollText, UsersRound } from "lucide-react";

export const CLARION_SECTIONS = [
  { id: "campaigns", label: "Campaigns", icon: Megaphone, href: "/clarion/campaigns" },
  { id: "projects", label: "Projects", icon: FolderHeart, href: "/clarion/projects" },
  { id: "groups", label: "Groups", icon: UsersRound, href: "/clarion/groups" },
  { id: "petitions", label: "Petitions", icon: ScrollText, href: "/clarion/petitions" },
  { id: "dsla", label: "Circles", icon: PiggyBank, href: "/clarion/circles" },
] as const;

export const CLARION_NAV_ITEMS = [
  ...CLARION_SECTIONS,
  { id: "celebrations", label: "Celebrations", icon: Cake, href: "/clarion/celebrations" },
] as const;

export type ClarionSection = (typeof CLARION_SECTIONS)[number]["id"];
export type ClarionNavId = (typeof CLARION_NAV_ITEMS)[number]["id"];

export function clarionSectionForPath(pathname: string): ClarionSection {
  const segment = pathname.split("/")[2];
  if (segment === "savings" || segment === "circles") return "dsla";
  return CLARION_SECTIONS.find(section => section.id === segment)?.id ?? "projects";
}

export function clarionNavItemForPath(pathname: string): ClarionNavId | null {
  const segment = pathname.split("/")[2];
  if (!segment) return null;
  if (segment === "celebrations") return "celebrations";
  if (segment === "savings" || segment === "circles") return "dsla";
  return CLARION_SECTIONS.find(section => section.id === segment)?.id ?? null;
}
