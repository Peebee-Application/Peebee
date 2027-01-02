import { CLARION_NAV_ITEMS } from "./clarion-nav";
import { STUDIO_TABS } from "./studio-nav";

/** The Two Rooms drawer: a rail of modules, and the chosen module's room beside it. */
export type DrawerRoomId = "ride" | "buy" | "eat" | "learn" | "work" | "clarion" | "studio" | "spaces" | "care";
export type DrawerIcon =
  | "bike" | "car" | "taxi" | "crown" | "users" | "key" | "truck" | "ambulance"
  | "bag" | "basket" | "pill" | "store" | "deals" | "package"
  | "eat" | "chef" | "soup" | "coffee" | "pot" | "juice" | "croissant"
  | "book" | "radio" | "tv" | "school" | "handshake" | "cap"
  | "sparkles" | "shirt" | "wrench" | "hire" | "work"
  | "megaphone" | "folder" | "group" | "scroll" | "piggy" | "cake"
  | "studio" | "video" | "coins" | "user" | "pen"
  | "building" | "bed" | "wallet" | "plus" | "bank"
  | "stethoscope" | "calendar" | "flask" | "folderLock" | "heartHand"
  | "home" | "bell" | "settings" | "help" | "account" | "pin";

export type DrawerLink = { id: string; label: string; href: string; icon: DrawerIcon; module?: string; keywords?: string };
export type DrawerRoom = { id: DrawerRoomId; label: string; href: string; icon: DrawerIcon; module?: string; keywords?: string; links: DrawerLink[] };

export type DrawerRoomOptions = {
  labels: { ride: string; shopping: string; food: string; learn: string; hive: string };
  spaces: { enabled: boolean; label: string };
  isEnabled: (module: string) => boolean;
};

const clarionIcons: Record<string, DrawerIcon> = { campaigns: "megaphone", projects: "folder", groups: "group", petitions: "scroll", dsla: "piggy", celebrations: "cake" };
const clarionWords: Record<string, string> = {
  campaigns: "fundraise donate cause", projects: "community project", groups: "community members chat",
  petitions: "petition sign signature", dsla: "savings circle sacco", celebrations: "wedding birthday party",
};
const studioIcons: Record<string, DrawerIcon> = { post: "pen", broadcast: "tv", live: "radio", channel: "studio", members: "users", content: "video", money: "coins" };

/** Every room the drawer can show, in rail order, with modules Admin switched off left out. */
export function drawerRooms({ labels, spaces, isEnabled }: DrawerRoomOptions): DrawerRoom[] {
  const on = (link: DrawerLink) => !link.module || isEnabled(link.module);
  const rooms: DrawerRoom[] = [
    { id: "ride", label: labels.ride, href: "/ride", icon: "bike", module: "ride", keywords: "ride go trip travel transport where to", links: [
      { id: "boda", label: "Boda", href: "/ride/boda", icon: "bike", module: "ride.boda", keywords: "motorcycle bodaboda bike piki" },
      { id: "car", label: "Car", href: "/ride/car", icon: "car", module: "ride.car", keywords: "taxi cab driver" },
      { id: "taxipress", label: "TaxiPress", href: "/ride/taxipress", icon: "taxi", module: "ride.taxipress", keywords: "taxi matatu ticket bus" },
      { id: "luxury", label: "Luxury", href: "/ride/luxury", icon: "crown", module: "ride.luxury", keywords: "vip wedding chauffeur" },
      { id: "carpool", label: "Carpool", href: "/carpool", icon: "users", module: "ride.car.carpool", keywords: "share rideshare" },
      { id: "selfdrive", label: "Self-drive", href: "/rent", icon: "key", module: "ride.car.selfdrive", keywords: "rent rental hire car" },
      { id: "move", label: "Move", href: "/ride/move", icon: "truck", module: "ride.move", keywords: "moving truck furniture cargo" },
      { id: "ambulance", label: "Ambulance", href: "/ride/ambulance", icon: "ambulance", module: "ride.ambulance", keywords: "emergency hospital" },
    ] },
    { id: "buy", label: labels.shopping, href: "/shopping", icon: "bag", module: "buy", keywords: "buy shop shopping", links: [
      { id: "shop", label: "Shop", href: "/shopping", icon: "bag", module: "buy", keywords: "buy products" },
      { id: "groceries", label: "Groceries", href: "/groceries", icon: "basket", module: "buy.shopping", keywords: "supermarket market food" },
      { id: "pharmacy", label: "Pharmacy", href: "/pharmacy", icon: "pill", module: "buy.pharmacy", keywords: "medicine drugs chemist" },
      { id: "stores", label: "Stores", href: "/stores", icon: "store", module: "buy.marketplace", keywords: "marketplace shops" },
      { id: "hardware", label: "Hardware", href: "/hardware", icon: "wrench", module: "buy.hardware", keywords: "building tools cement paint garden plumbing electrical" },
      { id: "deals", label: "Deals", href: "/shopping/deals", icon: "deals", module: "buy", keywords: "offers discount sale" },
      { id: "send", label: "Send", href: "/deliver", icon: "package", module: "deliver", keywords: "parcel package courier deliver" },
    ] },
    { id: "eat", label: labels.food, href: "/food", icon: "eat", module: "buy.food", keywords: "eat food meals hungry", links: [
      { id: "restaurants", label: "Restaurants", href: "/restaurants", icon: "chef", module: "buy.food", keywords: "lunch dinner breakfast" },
      { id: "streetfood", label: "Street food", href: "/streetfood", icon: "soup", module: "buy.food", keywords: "rolex chapati" },
      { id: "cafes", label: "Cafés", href: "/cafes", icon: "coffee", module: "buy.food", keywords: "cafe coffee tea" },
      { id: "kitchens", label: "Kitchens", href: "/kitchens", icon: "pot", module: "buy.food", keywords: "home cooked" },
      { id: "juices", label: "Juices", href: "/juices", icon: "juice", module: "buy.food", keywords: "juice smoothie drinks" },
      { id: "bakeries", label: "Bakeries", href: "/bakeries", icon: "croissant", module: "buy.food", keywords: "bread cake bakery" },
    ] },
    { id: "learn", label: labels.learn, href: "/learn", icon: "book", module: "learn", keywords: "learn study course class school", links: [
      { id: "my", label: "My learning", href: "/learn/my", icon: "cap", module: "learn", keywords: "courses enrolled" },
      { id: "live", label: "Live classes", href: "/learn/live", icon: "radio", module: "learn.live", keywords: "live class" },
      { id: "tv", label: "TV Learn", href: "/learn/tv", icon: "tv", module: "learn.tv", keywords: "television video" },
      { id: "classroom", label: "Classroom", href: "/learn/classroom", icon: "school", module: "learn", keywords: "class teacher" },
      { id: "connect", label: "Connect", href: "/learn/connect", icon: "handshake", module: "learn", keywords: "tutor mentor" },
    ] },
    { id: "work", label: labels.hive, href: "/services", icon: "work", module: "hive", keywords: "work services jobs", links: [
      { id: "clean", label: "Clean", href: "/services/clean", icon: "sparkles", module: "hive.work", keywords: "cleaner house cleaning" },
      { id: "laundry", label: "Laundry", href: "/services/laundry", icon: "shirt", module: "hive.work", keywords: "wash clothes" },
      { id: "fix", label: "Fix", href: "/services/fix", icon: "wrench", module: "hive.work", keywords: "repair plumber electrician" },
      { id: "hire", label: "Hire", href: "/services/hire", icon: "hire", module: "hive.hire", keywords: "workers driver builder tutor" },
    ] },
    { id: "clarion", label: "Clarion", href: "/clarion", icon: "megaphone", keywords: "clarion community", links: CLARION_NAV_ITEMS.map(item => ({
      id: item.id, label: item.label, href: item.href, icon: clarionIcons[item.id] ?? "megaphone", keywords: clarionWords[item.id],
    })) },
    { id: "studio", label: "Studio", href: "/studio", icon: "studio", keywords: "studio creator channel", links: [
      ...STUDIO_TABS.map(tab => ({ id: tab.id, label: tab.label, href: tab.href, icon: studioIcons[tab.id] ?? "video" })),
      { id: "money", label: "Money", href: "/studio/money", icon: "coins", keywords: "earnings withdraw wallet payouts" },
    ] },
    ...(spaces.enabled ? [{ id: "spaces" as const, label: spaces.label, href: "/spaces", icon: "building" as const, module: "spaces", keywords: "spaces venue place", links: [
      { id: "all", label: "All spaces", href: "/spaces", icon: "building" as const, module: "spaces", keywords: "venue hall office" },
      { id: "stay", label: "Stay", href: "/spaces/stay", icon: "bed" as const, module: "spaces.stay", keywords: "room hotel lodge accommodation overnight" },
    ] }] : []),
    { id: "care", label: "Care", href: "/care", icon: "stethoscope", module: "care", keywords: "care doctor nurse clinic hospital appointment health medical checkup", links: [
      { id: "doctors", label: "Doctors", href: "/care/doctors", icon: "stethoscope", module: "care.appointments", keywords: "doctor specialist physician clinician" },
      { id: "visits", label: "Visits", href: "/care/visits", icon: "calendar", module: "care.appointments", keywords: "appointment booking queue check in" },
      { id: "tests", label: "Tests", href: "/care/tests", icon: "flask", module: "care.diagnostics", keywords: "lab scan imaging xray dental optical" },
      { id: "records", label: "Records", href: "/care/records", icon: "folderLock", module: "care.vault", keywords: "health vault medical history share" },
      { id: "refills", label: "Refills", href: "/care/refills", icon: "pill", module: "care.refills", keywords: "prescription medicine repeat chronic" },
      { id: "nurse", label: "Nurse", href: "/care/nurse", icon: "heartHand", module: "care.home_nursing", keywords: "home nurse midwife postnatal wound care" },
      { id: "fund", label: "Fund", href: "/care/fund", icon: "coins", module: "care.family_wallets", keywords: "family care wallet diaspora medical fund" },
    ] },
  ];
  return rooms.filter(room => !room.module || isEnabled(room.module)).map(room => ({ ...room, links: room.links.filter(on) }));
}

/** What the Peebee logo opens: the places that sit outside every module. */
export const DRAWER_ACCOUNT_LINKS: DrawerLink[] = [
  { id: "home", label: "Home", href: "/", icon: "home", keywords: "start main" },
  { id: "account", label: "Account", href: "/account", icon: "account", keywords: "profile me" },
  { id: "notifications", label: "Notifications", href: "/notifications", icon: "bell", keywords: "alerts activity" },
  { id: "settings", label: "Settings", href: "/settings", icon: "settings", keywords: "language theme dark light" },
  { id: "help", label: "Help", href: "/help", icon: "help", keywords: "support contact" },
];

export const DRAWER_ROOM_KEY = "peebee-drawer-room";

/** The room to reopen: the last one used if it is still on, otherwise the first (Ride). */
export function pickRoom(rooms: DrawerRoom[], saved: string | null | undefined): DrawerRoomId | null {
  return rooms.find(room => room.id === saved)?.id ?? rooms[0]?.id ?? null;
}

export type DrawerSearchResult = { key: string; label: string; place: string; href: string; icon: DrawerIcon; score: number };

const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const STOP = new Set(["i", "a", "to", "on", "the", "for", "please", "my", "want", "need", "me", "get", "find", "go", "open"]);

function near(a: string, b: string) {
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
}

/** Search all of Peebee from the drawer: every room, its sections and the account places. Best match first. */
export function searchDrawer(input: string, rooms: DrawerRoom[], limit = 8): DrawerSearchResult[] {
  const q = normalize(input);
  if (!q) return [];
  const terms = q.split(" ").filter(t => !STOP.has(t));
  if (!terms.length) return [];
  const candidates: Omit<DrawerSearchResult, "score">[] = [];
  const text = new Map<string, { label: string; words: string[] }>();
  const add = (key: string, label: string, place: string, href: string, icon: DrawerIcon, words: string) => {
    if (candidates.some(c => c.href === href && c.label === label)) return;
    candidates.push({ key, label, place, href, icon });
    text.set(key, { label: normalize(label), words: normalize(words).split(" ") });
  };
  for (const room of rooms) {
    add(`room-${room.id}`, room.label, "Peebee", room.href, room.icon, [room.id, room.label, room.keywords].join(" "));
    for (const link of room.links) add(`${room.id}-${link.id}`, link.label, room.label, link.href, link.icon, [link.id, link.label, link.keywords, room.label].join(" "));
  }
  for (const link of DRAWER_ACCOUNT_LINKS) add(`you-${link.id}`, link.label, "Peebee", link.href, link.icon, [link.id, link.label, link.keywords].join(" "));
  const scored = candidates.map(c => {
    const t = text.get(c.key)!;
    if (t.label === q) return { ...c, score: 100 };
    let score = 0;
    for (const term of terms) {
      let best = 0;
      for (const w of t.words) best = Math.max(best, w === term ? 4 : term.length >= 2 && w.startsWith(term) ? 2 : near(term, w) ? 1 : 0);
      if (!best) return { ...c, score: 0 };
      score += best + (t.label.split(" ").includes(term) || t.label.startsWith(term) ? 2 : 0);
    }
    return { ...c, score };
  });
  return scored.filter(r => r.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}
