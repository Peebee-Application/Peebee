import { Clapperboard, Library, Radio, SquarePlus, Tv, Users } from "lucide-react";

/**
 * Studio's own bottom navigation menu, in order:
 * Post, Broadcast, Go Live, Channel, Members, Content.
 * Home (/studio) is the Stream Studio landing page (accessed from the app menu or Back).
 * Money and Withdraw remain accessible from Stream Studio Home, the drawer, and direct links.
 */
export const STUDIO_TABS = [
  { id: "post", href: "/studio/new", label: "Post", icon: SquarePlus },
  { id: "broadcast", href: "/studio/broadcast", label: "Broadcast", icon: Tv },
  { id: "live", href: "/live", label: "Go Live", icon: Radio },
  { id: "channel", href: "/studio/profile", label: "Channel", icon: Clapperboard },
  { id: "members", href: "/studio/members", label: "Members", icon: Users },
  { id: "content", href: "/studio/posts", label: "Content", icon: Library },
] as const;

export type StudioTabId = (typeof STUDIO_TABS)[number]["id"];

/** The selected tab and the header title for a Studio path. */
export function studioSection(pathname: string): { tab: string; title: string } {
  const path = pathname.replace(/\/+$/, "") || "/studio";
  if (path === "/studio") return { tab: "", title: "Stream Studio" };
  if (path.startsWith("/studio/new")) return { tab: "post", title: "Post" };
  if (path.startsWith("/studio/broadcast")) return { tab: "broadcast", title: "Broadcast" };
  if (path === "/live" || path.startsWith("/live/")) return { tab: "live", title: "Go Live" };
  if (path.startsWith("/studio/profile")) return { tab: "channel", title: "Channel" };
  if (path.startsWith("/studio/members")) return { tab: "members", title: "Members" };
  if (path.startsWith("/studio/posts")) return { tab: "content", title: "Content" };
  if (path.startsWith("/studio/money")) return { tab: "", title: "Money" };
  if (path.startsWith("/studio/withdraw")) return { tab: "", title: "Withdraw" };
  return { tab: "", title: "Stream Studio" };
}
