"use client";

import {
  Ambulance, BadgePercent, Bell, Bike, BookOpen, BedDouble, BriefcaseBusiness, Building2, Cake, CalendarDays, Car, CarTaxiFront, ChefHat, ChevronRight,
  CircleHelp, CirclePlus, CircleUserRound, Clapperboard, Coffee, CookingPot, Croissant, Crown, CupSoda, FlaskConical, FolderHeart, FolderLock, GraduationCap, HandCoins,
  HandHeart, Handshake, House, KeyRound, Landmark, ListVideo, MapPin, Megaphone, Package, PiggyBank, Pill, Radio, School, ScrollText, Search, Settings,
  Shirt, ShoppingBag, ShoppingBasket, Soup, Sparkles, SquarePen, Stethoscope, Store, Truck, Tv, UserRound, UserSearch, Users, UsersRound,
  UtensilsCrossed, Wallet, Wrench, X, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { SavedLocation } from "@peebee/shared";
import { useAuth } from "../lib/auth-context";
import { DRAWER_ACCOUNT_LINKS, DRAWER_ROOM_KEY, pickRoom, searchDrawer, type DrawerIcon, type DrawerLink, type DrawerRoom, type DrawerRoomId } from "../lib/drawer-rooms";
import { loadActivity } from "../lib/notification-activity";
import { loadPlaces } from "../lib/places";

const ICONS: Record<DrawerIcon, LucideIcon> = {
  bike: Bike, car: Car, taxi: CarTaxiFront, crown: Crown, users: Users, key: KeyRound, truck: Truck, ambulance: Ambulance,
  bag: ShoppingBag, basket: ShoppingBasket, pill: Pill, store: Store, deals: BadgePercent, package: Package,
  eat: UtensilsCrossed, chef: ChefHat, soup: Soup, coffee: Coffee, pot: CookingPot, juice: CupSoda, croissant: Croissant,
  book: BookOpen, radio: Radio, tv: Tv, school: School, handshake: Handshake, cap: GraduationCap,
  sparkles: Sparkles, shirt: Shirt, wrench: Wrench, hire: UserSearch, work: BriefcaseBusiness,
  megaphone: Megaphone, folder: FolderHeart, group: UsersRound, scroll: ScrollText, piggy: PiggyBank, cake: Cake,
  studio: Clapperboard, video: ListVideo, coins: HandCoins, user: UserRound, pen: SquarePen,
  building: Building2, bed: BedDouble, wallet: Wallet, plus: CirclePlus, bank: Landmark,
  stethoscope: Stethoscope, calendar: CalendarDays, flask: FlaskConical, folderLock: FolderLock, heartHand: HandHeart,
  home: House, bell: Bell, settings: Settings, help: CircleHelp, account: CircleUserRound, pin: MapPin,
};

function readStoredRoom(): string | null {
  try { return localStorage.getItem(DRAWER_ROOM_KEY); } catch { return null; }
}

function Icon({ name, size = 26 }: { name: DrawerIcon; size?: number }) {
  const Glyph = ICONS[name];
  return <Glyph size={size} aria-hidden />;
}

type Props = {
  open: boolean;
  pathname: string;
  rooms: DrawerRoom[];
  closerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onNavigate: () => void;
};

type ActiveRoom = DrawerRoomId | "you";

/** Saved places and the notification count are fetched when the drawer opens, at most once a minute. */
let activityCache: { at: number; count: number } | null = null;

export function TwoRoomsDrawer({ open, pathname, rooms, closerRef, onClose, onNavigate }: Props) {
  const { user } = useAuth();
  const router = useRouter();
  const [chosen, setChosen] = useState<ActiveRoom | null>(null);
  const [saved, setSaved] = useState<SavedLocation[]>([]);
  const [alerts, setAlerts] = useState(0);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const [stored, setStored] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    // Each opening starts from the last room used; closing clears the search.
    setWasOpen(open);
    setChosen(null);
    setQuery("");
    if (open) setStored(readStoredRoom());
  }
  const active: ActiveRoom | null = chosen === "you" ? "you" : pickRoom(rooms, chosen ?? stored);
  const room = rooms.find(r => r.id === active) ?? null;
  const results = useMemo(() => searchDrawer(query, rooms), [query, rooms]);

  useEffect(() => {
    if (!open || !user) return;
    let live = true;
    void loadPlaces().then(places => { if (live) setSaved(places.saved.slice(0, 3)); }).catch(() => {});
    const count = activityCache && Date.now() - activityCache.at < 60_000
      ? Promise.resolve(activityCache.count)
      : loadActivity().then(items => {
        activityCache = { at: Date.now(), count: items.length };
        return items.length;
      });
    void count.then(n => { if (live) setAlerts(n); }).catch(() => {});
    return () => { live = false; };
  }, [open, user]);

  function choose(id: ActiveRoom) {
    setChosen(id);
    setQuery("");
    if (id === "you") return;
    setStored(id);
    try { localStorage.setItem(DRAWER_ROOM_KEY, id); } catch {}
  }

  const go = () => { setQuery(""); onNavigate(); };
  const linkProps = (href: string) => ({ href, onClick: go, "aria-current": pathname === href ? ("page" as const) : undefined });

  const tiles = (links: DrawerLink[]) => (
    <div className="trd-tiles">
      {links.map((link, i) => (
        <Link key={link.id} {...linkProps(link.href)} className="trd-tile" data-span={i === links.length - 1 && links.length % 2 === 1 ? "full" : undefined}>
          <Icon name={link.icon} size={28} />
          <span>{link.label}</span>
        </Link>
      ))}
    </div>
  );

  return (
    <div className="trd" data-query={query ? "true" : "false"}>
      <nav className="trd-rail" aria-label="Peebee modules">
        <button type="button" className="trd-logo" aria-label="Account, settings and help" aria-pressed={active === "you"} onClick={() => choose("you")}>
          <span className="trd-logo-mark"><i /></span>
        </button>
        {rooms.map(r => (
          <button key={r.id} type="button" className="trd-rail-item" aria-pressed={active === r.id} onClick={() => choose(r.id)}>
            <Icon name={r.icon} size={26} />
            <span>{r.label}</span>
          </button>
        ))}
      </nav>

      <section className="trd-room" aria-label={active === "you" ? "Peebee" : room?.label}>
        <div className="trd-room-head">
          {active === "you"
            ? <strong>Peebee</strong>
            : room && <Link {...linkProps(room.href)} className="trd-room-title">{room.label}<ChevronRight size={22} aria-hidden /></Link>}
          <span className="trd-room-actions">
            <Link {...linkProps("/notifications")} className="trd-round" aria-label={alerts ? `Notifications, ${alerts} new` : "Notifications"}>
              <Bell size={22} aria-hidden />
              {alerts > 0 && <span className="trd-badge">{alerts > 9 ? "9+" : alerts}</span>}
            </Link>
            <button ref={closerRef} type="button" className="trd-round trd-close" aria-label="Close sidebar" onClick={onClose}><X size={24} aria-hidden /></button>
          </span>
        </div>

        {active === "you" && tiles(DRAWER_ACCOUNT_LINKS)}

        {room?.id === "ride" && (
          <>
            <Link {...linkProps("/ride")} className="trd-where"><Search size={22} aria-hidden /><span>Where to?</span></Link>
            {tiles(room.links)}
            {saved.length > 0 && (
              <ul className="trd-places" aria-label="Saved places">
                {saved.map(place => (
                  <li key={place.id}>
                    <Link {...linkProps("/ride")} className="trd-place">
                      <span className="trd-chip"><Icon name={/home/i.test(place.label) ? "home" : /work|office/i.test(place.label) ? "work" : "pin"} size={20} /></span>
                      <span><b>{place.label}</b>{place.area && <small>{place.area}</small>}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {room && room.id !== "ride" && tiles(room.links)}
      </section>

      {query && (
        <div className="trd-results" role="listbox" aria-label="Search results">
          {results.length === 0
            ? <p className="trd-empty"><Search size={22} aria-hidden />No match</p>
            : results.map(result => (
              <Link key={result.key} {...linkProps(result.href)} className="trd-result" role="option" aria-selected={false}>
                <span className="trd-chip"><Icon name={result.icon} size={20} /></span>
                <span><b>{result.label}</b><small>{result.place}</small></span>
                <ChevronRight size={20} aria-hidden />
              </Link>
            ))}
        </div>
      )}

      <form className="trd-search" role="search" onSubmit={event => {
        event.preventDefault();
        const first = results[0];
        if (!first) return;
        router.push(first.href);
        go();
      }}>
        <Search size={22} aria-hidden />
        <input ref={input} type="search" value={query} placeholder="Search Peebee" aria-label="Search Peebee" enterKeyHint="go"
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === "Escape" && query) { event.stopPropagation(); setQuery(""); } }} />
        {query && <button type="button" className="trd-clear" aria-label="Clear search" onClick={() => { setQuery(""); input.current?.focus(); }}><X size={20} aria-hidden /></button>}
      </form>
    </div>
  );
}
