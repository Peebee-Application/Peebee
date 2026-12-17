import { HandCoins, HeartHandshake, Home, ListVideo, Tv, UserRound, Users } from "lucide-react";

/** Studio's tab bar, in order. Create a post is the bottom-nav action, not a tab. */
export const STUDIO_TABS = [
  { id: "home", href: "/studio", label: "Home", icon: Home },
  { id: "posts", href: "/studio/posts", label: "Posts", icon: ListVideo },
  { id: "broadcast", href: "/studio/broadcast", label: "Broadcasts", icon: Tv },
  { id: "money", href: "/studio/money", label: "Money", icon: HandCoins },
  { id: "members", href: "/studio/members", label: "Members", icon: Users },
  { id: "causes", href: "/studio/causes", label: "Causes", icon: HeartHandshake },
  { id: "profile", href: "/studio/profile", label: "Profile", icon: UserRound },
] as const;

/** The selected tab and the header title for a Studio path. */
export function studioSection(pathname: string): { tab: string; title: string } {
  const path = pathname.replace(/\/+$/, "") || "/studio";
  if (path === "/studio") return { tab: "home", title: "Studio" };
  if (path.startsWith("/studio/new")) return { tab: "", title: "Create a post" };
  if (path.startsWith("/studio/withdraw")) return { tab: "money", title: "Withdraw" };
  const tab = STUDIO_TABS.find((t) => t.id !== "home" && (path === t.href || path.startsWith(t.href + "/")));
  return tab ? { tab: tab.id, title: tab.label } : { tab: "", title: "Studio" };
}
