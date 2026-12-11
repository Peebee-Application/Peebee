"use client";
/* eslint-disable @next/next/no-img-element -- blob/demo photos, same as the restaurant page */

import { FOOD_BUSINESS_TYPES, foodBusinessLabel, haversineKm, type FoodBusinessType, type MenuItem, type MenuItemBadge, type Restaurant, type RestaurantMenu } from "@peebee/shared";
import { demoFoodPhotoPath, demoRestaurantPhotoPath } from "@peebee/shared/demo-food";
import { BadgeCheck, Beef, CakeSlice, ChefHat, ChevronLeft, ChevronRight, Clock, Coffee, Croissant, CupSoda, Drumstick, EggFried, Fish, Flame, IceCreamCone, LayoutGrid, Leaf, Link2, Lock, Pizza, RotateCcw, Salad, Sandwich, ShieldCheck, ShoppingBag, Snowflake, Soup, Store, Tag, Timer, UtensilsCrossed, Wheat, Sparkles, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { FilterSearchBar, FilterSearchDock, type FilterTabOption } from "../FilterSearchBar";
import { api, errorMessage } from "../../lib/api";
import { cartOwnerId, formatCartDate } from "../../lib/cart";
import { listFoodCarts, listFoodEarlierCarts } from "../../lib/food-carts";
import { FOOD_CART_EVENT } from "../../lib/venue-home";
import { goBackOr, useRegisterNavBack } from "../../lib/nav-primary-action";
import { menuItemPricing } from "../../lib/product-pricing";
import { CartPushProvider } from "../cart-push/CartPushReveal";
import { useFoodQuickAdd } from "../../lib/use-food-quick-add";
import { formatDistanceKm, useCustomerLocation } from "../../lib/location";
import { businessTypeOf, collectDishes, cuisineTags, dishesUnder, featuredDishes, hoursLabel, matchesQuery, menuSections, quickDishes, type SubHomeDish } from "../../lib/food-subhome";

const BADGE: Record<MenuItemBadge, string> = { trending: "Popular", new: "New", sale: "Offer" };

/** Photo for a dish: the demo photo, or the uploaded one (same rules as the restaurant page). */
function useDishPhoto(item: MenuItem | undefined) {
  const demo = item ? demoFoodPhotoPath(item.id) : null;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!item || demo || !item.photo_key) return;
    let live = true, objectUrl: string | null = null;
    const rev = item.updated_at ? Date.parse(item.updated_at.includes("T") ? item.updated_at : item.updated_at.replace(" ", "T") + "Z") : undefined;
    api.menuItemPhotoBlob(item.id, rev).then((blob) => { if (!live || !blob.type.startsWith("image/")) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }).catch(() => {});
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [item?.id, item?.photo_key, item?.updated_at, demo]);
  return demo ?? (item?.photo_key ? url : null);
}

/** Cover for a business: demo cover, or its uploaded cover; null shows a plain icon. */
function useCover(b: Restaurant) {
  const demo = b.is_demo ? demoRestaurantPhotoPath(b.id) ?? null : null;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (demo || !b.cover_key) return;
    let live = true, objectUrl: string | null = null;
    api.restaurantCoverBlob(b.id).then((blob) => { if (!live || !blob.type.startsWith("image/")) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }).catch(() => {});
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [b.id, b.cover_key, demo]);
  return demo ?? (b.cover_key ? url : null);
}

function Price({ item }: { item: MenuItem }) {
  const p = menuItemPricing(item);
  return <span className="fc-price"><span className="fc-price__ccyline">{p.from && <span className="fc-price__from">from</span>}<span className="fc-price__ccy">UGX</span></span><span className="fc-price__amount">{p.price.toLocaleString("en-UG")}</span></span>;
}

const dishHref = (d: SubHomeDish) => `/restaurants/${d.restaurant.id}/items/${d.item.id}`;

type QuickAddCtx = { add: (d: SubHomeDish) => void; countFor: (restaurantId: string, itemId: string) => number };
const QuickAddContext = createContext<QuickAddCtx | null>(null);

/** "Add +" on a listed dish card: a real button above the card's link. Adds one portion to the
 * venue's Eat cart and plays the cart push; once the dish is in the cart it shows "(n) +". */
function AddPill({ d }: { d: SubHomeDish }) {
  const quick = useContext(QuickAddContext);
  if (!d.restaurant.is_open) return <span className="fc-add" aria-disabled="true">Closed</span>;
  const count = quick ? quick.countFor(d.restaurant.id, d.item.id) : 0;
  return (
    <button
      type="button"
      className={`fc-add fc-add--quick ${count > 0 ? "is-counted" : ""}`}
      aria-label={count > 0 ? `Add another ${d.item.name}, ${count} in cart` : `Add ${d.item.name}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); quick?.add(d); }}
    >
      <span className="fc-add__label">{count > 0 ? <>({count})</> : "Add"}</span><span aria-hidden="true">+</span>
    </button>
  );
}

/** Dish photo in the cart push panel, from the cluster's already loaded menus. */
function ListCartThumb({ restaurantId, menuItemId, menus }: { restaurantId: string; menuItemId: string; menus: Record<string, RestaurantMenu | undefined> }) {
  const menu = menus[restaurantId];
  const item = menu ? [...menu.categories.flatMap((c) => c.items), ...menu.uncategorizedItems].find((i) => i.id === menuItemId) : undefined;
  return <DishThumb item={item} />;
}

function DishThumb({ item }: { item: MenuItem | undefined }) {
  const photo = useDishPhoto(item);
  return photo ? <img src={photo} alt="" decoding="async" /> : null;
}

/** Featured card: full photo, frosted base, badge top-right, prep time top-left. */
function FeaturedCard({ d, showPlace = true }: { d: SubHomeDish; showPlace?: boolean }) {
  const photo = useDishPhoto(d.item);
  return (
    <article className="fc-card fc-card--featured">
      <Link href={dishHref(d)} className="fc-hit" aria-label={`View ${d.item.name} from ${d.restaurant.name}`} />
      <span className={`fc-feature__media ${photo ? "" : "is-empty"}`} aria-hidden="true">
        {photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : <UtensilsCrossed size={44} />}
        <span className="fc-feature__blur" /><span className="fc-feature__tint" />
      </span>
      {d.item.prep_time_minutes ? <span className="fc-glass-pill fc-overlay fc-overlay--left"><Clock size={13} aria-hidden="true" />{d.item.prep_time_minutes} min</span> : null}
      {d.item.badge && <span className="fc-badge fc-overlay fc-overlay--right"><BadgeCheck size={12} strokeWidth={2.4} aria-hidden="true" />{BADGE[d.item.badge]}</span>}
      <span className="fc-feature__body">
        <h3 className="fc-name" title={d.item.name}>{d.item.name}</h3>
        {showPlace && <span className="fc-desc">{d.restaurant.name}</span>}
        <span className="fc-row"><span className="fc-feature__left"><Price item={d.item} /></span><AddPill d={d} /></span>
      </span>
    </article>
  );
}

/** General card: photo in a rounded square, prep time top-left and badge top-right on the photo, name, vendor and a bottom row with the stacked price left of Add +. */
function GeneralCard({ d }: { d: SubHomeDish }) {
  const photo = useDishPhoto(d.item);
  return (
    <article className="fc-card fc-card--general">
      <Link href={dishHref(d)} className="fc-hit" aria-label={`View ${d.item.name} from ${d.restaurant.name}`} />
      <span className={`fc-general__media ${photo ? "" : "is-empty"}`}>
        {photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : <UtensilsCrossed size={34} />}
        {d.item.prep_time_minutes ? <span className="fc-glass-pill fc-overlay fc-overlay--left"><Clock size={13} aria-hidden="true" />{d.item.prep_time_minutes} min</span> : null}
        {d.item.badge && <span className="fc-badge fc-overlay fc-overlay--right"><BadgeCheck size={12} strokeWidth={2.4} aria-hidden="true" />{BADGE[d.item.badge]}</span>}
      </span>
      <span className="fc-general__body">
        <h3 className="fc-name" title={d.item.name}>{d.item.name}</h3>
        <span className="fc-desc">{d.restaurant.name}</span>
        <span className="fc-row">
          <Price item={d.item} />
          <AddPill d={d} />
        </span>
      </span>
    </article>
  );
}

function Rail({ dishes, label, showPlace = true }: { dishes: SubHomeDish[]; label: string; showPlace?: boolean }) {
  return <div aria-label={label} className="edge-carousel food-dish-rail rail-visible flex snap-x snap-mandatory gap-3 overflow-x-auto pb-6 pt-1">{dishes.map((d) => <FeaturedCard key={d.item.id} d={d} showPlace={showPlace} />)}</div>;
}

function Grid({ dishes }: { dishes: SubHomeDish[] }) {
  return <div className="grid grid-cols-2 gap-3">{dishes.map((d) => <GeneralCard key={d.item.id} d={d} />)}</div>;
}

function Section({ title, aside, children, id }: { title: string; aside?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return <section id={id} className="fsh-sec"><div className="fsh-hd"><h2>{title}</h2>{aside && <span className="fsh-aside">{aside}</span>}</div>{children}</section>;
}

/** Wide business row: cover, open state, type, name, cuisine, published hours. */
function BusinessRow({ b }: { b: Restaurant }) {
  const cover = useCover(b);
  const hours = hoursLabel(b);
  return (
    <Link href={`/restaurants/${b.id}`} className="fsh-shop">
      <span className="fsh-shop__img">{cover ? <img src={cover} alt="" loading="lazy" /> : <Store size={30} aria-hidden="true" />}<span className={`fsh-chip ${b.is_open ? "is-open" : "is-shut"}`}>{b.is_open ? "Open" : "Closed"}</span></span>
      <span className="fsh-shop__body">
        <small className="fsh-gold">{foodBusinessLabel(b.business_type)}</small>
        <b>{b.name}</b>
        {b.cuisine && <small className="fsh-muted fsh-1">{b.cuisine}</small>}
        {hours && <span className="fsh-meta"><Clock size={12} aria-hidden="true" />{hours}</span>}
      </span>
      <ChevronRight size={18} className="fsh-muted shrink-0" aria-hidden="true" />
    </Link>
  );
}

/** Compact venue row matching the Buy home nearby cards. */
function NearbyBusinessRow({ b, distanceKm }: { b: Restaurant; distanceKm: number | null }) {
  const cover = useCover(b);
  const details = b.cuisine?.trim() || b.description?.trim();
  return (
    <Link href={`/restaurants/${encodeURIComponent(b.id)}`} className="fsh-nearby">
      <span className="fsh-nearby__img">{cover ? <img src={cover} alt="" loading="lazy" /> : <Store size={25} aria-hidden="true" />}</span>
      <span className="fsh-nearby__body">
        <b>{b.name}</b>
        <span className="fsh-nearby__meta"><span className={b.is_open ? "is-open" : "is-closed"}>{b.is_open ? "Open" : "Closed"}</span>{distanceKm != null && <> · {formatDistanceKm(distanceKm)}</>}</span>
        {details && <span className="fsh-nearby__sub">{details}</span>}
      </span>
    </Link>
  );
}

function Stall({ b }: { b: Restaurant }) {
  const cover = useCover(b);
  return (
    <Link href={`/restaurants/${b.id}`} className="fsh-stall">
      <span className="fsh-stall__av">{cover ? <img src={cover} alt="" loading="lazy" /> : <ChefHat size={24} aria-hidden="true" />}</span>
      <span className="min-w-0 flex-1"><b className="fsh-1">{b.name}</b>{b.cuisine && <small className="fsh-muted fsh-1">{b.cuisine}</small>}<small className={b.is_open ? "fsh-gold" : "fsh-muted"}>{b.is_open ? "Open now" : "Closed"}</small></span>
      <ChevronRight size={18} className="fsh-muted shrink-0" aria-hidden="true" />
    </Link>
  );
}

function SectionTile({ name, restaurantId, item }: { name: string; restaurantId: string; item: MenuItem | null }) {
  const photo = useDishPhoto(item ?? ({ id: "", photo_key: null } as MenuItem));
  return <Link href={`/restaurants/${restaurantId}`} className="fsh-bento__tile">{photo ? <img src={photo} alt="" loading="lazy" /> : <span className="fsh-bento__empty"><UtensilsCrossed size={28} aria-hidden="true" /></span>}<span className="fsh-bento__label"><b>{name}</b></span></Link>;
}

/** Lucide icon for a cuisine word the businesses use ("Burgers", "Café", "Pizza · Italian"). */
const CUISINE_ICONS: [RegExp, LucideIcon][] = [
  [/burger/i, Beef],
  [/caf[eé]|coffee/i, Coffee],
  [/pizza/i, Pizza],
  [/italian/i, Pizza],
  [/sandwich/i, Sandwich],
  [/rolex|egg/i, EggFried],
  [/chapati|bread|wheat/i, Wheat],
  [/pastr|croissant|bake/i, Croissant],
  [/cake|dessert|treat/i, CakeSlice],
  [/ice ?cream|gelato/i, IceCreamCone],
  [/juice|smoothie|shot|drink/i, CupSoda],
  [/fish|seafood/i, Fish],
  [/grill|bbq/i, Flame],
  [/chicken|roast/i, Drumstick],
  [/healthy|salad|wellness|vegan|vegetarian/i, Salad],
  [/ugandan|african|local|home|comfort|soup|stew/i, Soup],
];
export function cuisineIcon(label: string): LucideIcon {
  return CUISINE_ICONS.find(([re]) => re.test(label))?.[1] ?? UtensilsCrossed;
}

const COPY: Record<FoodBusinessType | "cafe", { eyebrow: string; title: string; search: string }> = {
  restaurant: { eyebrow: "Sit-down favourites, delivered", title: "Restaurants", search: "Search restaurants…" },
  cafe: { eyebrow: "Coffee, brunch and a little treat", title: "Cafes", search: "Search cafes…" },
  kitchen: { eyebrow: "Home kitchens", title: "Craving home cooking?", search: "Search dishes…" },
  bakery: { eyebrow: "Fresh from the oven", title: "Bakeries", search: "Search bakes…" },
  street_food: { eyebrow: "Hot off the pan", title: "Street food", search: "Search street food…" },
  juices: { eyebrow: "Pressed and sealed", title: "Juices", search: "Search juices…" },
};

type Mood = { key: string; label: string; Icon: typeof Flame; test: (d: SubHomeDish) => boolean };
const MOODS: Mood[] = [
  { key: "quick", label: "Under 30 min", Icon: Timer, test: (d) => !!d.item.prep_time_minutes && d.item.prep_time_minutes <= 30 },
  { key: "trending", label: "Popular", Icon: Flame, test: (d) => d.item.badge === "trending" },
  { key: "new", label: "New", Icon: Sparkles, test: (d) => d.item.badge === "new" },
  { key: "sale", label: "Offers", Icon: Tag, test: (d) => d.item.badge === "sale" },
];

type FoodSubHomeType = FoodBusinessType | "cafe";
const CAFE_MATCH = /cafe|café|coffee/i;

export function FoodSubHome({ type }: { type: FoodSubHomeType }) {
  const router = useRouter();
  useRegisterNavBack(true, () => goBackOr(router, "/food"));
  const { lat, lng } = useCustomerLocation();
  const quick = useFoodQuickAdd();
  const quickValue = useMemo<QuickAddCtx>(() => ({
    add: (d) => quick.add({ restaurantId: d.restaurant.id, restaurantName: d.restaurant.name }, d.item),
    countFor: quick.countFor,
  }), [quick]);
  const [all, setAll] = useState<Restaurant[] | null>(null);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [menus, setMenus] = useState<Record<string, RestaurantMenu | undefined>>({});
  const [query, setQuery] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [mood, setMood] = useState<string | null>(null);
  const [carts, setCarts] = useState<{ earlier: ReturnType<typeof listFoodEarlierCarts>; open: ReturnType<typeof listFoodCarts> }>({ earlier: [], open: [] });
  const copy = COPY[type];
  const info = FOOD_BUSINESS_TYPES.find((t) => t.value === type);

  useEffect(() => {
    let live = true;
    api.listRestaurants().then((res) => { if (!live) return; setAll(res.restaurants); setPaused(!!res.paused); }).catch((err) => { if (live) setError(errorMessage(err)); });
    return () => { live = false; };
  }, [attempt]);

  const businesses = useMemo(() => (all ?? []).filter((b) => type === "cafe"
    ? businessTypeOf(b) === "restaurant" && CAFE_MATCH.test(`${b.name} ${b.cuisine ?? ""} ${b.description ?? ""}`)
    : businessTypeOf(b) === type), [all, type]);

  useEffect(() => {
    let live = true;
    for (const b of businesses) {
      api.getRestaurantMenu(b.id).then((m) => { if (live) setMenus((prev) => ({ ...prev, [b.id]: m })); }).catch(() => {});
    }
    return () => { live = false; };
  }, [businesses]);

  useEffect(() => {
    const refresh = () => { try { const owner = cartOwnerId(); setCarts({ earlier: listFoodEarlierCarts(owner), open: listFoodCarts(owner) }); } catch { /* storage unavailable */ } };
    queueMicrotask(refresh);
    window.addEventListener(FOOD_CART_EVENT, refresh);
    return () => window.removeEventListener(FOOD_CART_EVENT, refresh);
  }, []);

  const ids = new Set(businesses.map((b) => b.id));
  const shown = businesses.filter((b) => (!openOnly || !!b.is_open) && (!tag || (b.cuisine ?? "").includes(tag)) && matchesQuery(`${b.name} ${b.cuisine ?? ""} ${b.description ?? ""}`, query));
  const shownIds = new Set(shown.map((b) => b.id));
  const dishesAll = collectDishes(businesses, menus);
  const dishes = dishesAll.filter((d) => (!openOnly || !!d.restaurant.is_open) && (!tag || (d.restaurant.cuisine ?? "").includes(tag)) && (shownIds.has(d.restaurant.id) || matchesQuery(d.item.name, query)) && (matchesQuery(`${d.item.name} ${d.restaurant.name}`, query)));
  const featured = featuredDishes(dishes);
  const earlier = carts.earlier.find((c) => ids.has(c.restaurantId));
  const openCart = carts.open.find((c) => ids.has(c.restaurantId));
  const openCount = businesses.filter((b) => b.is_open).length;
  const loading = !error && all === null;

  const list = (title: string) => shown.length > 0 && (
    <Section id="fsh-all-places" title={title} aside={`${shown.length} ${shown.length === 1 ? "place" : "places"}`}><div className="fsh-list">{shown.map((b) => <BusinessRow key={b.id} b={b} />)}</div></Section>
  );
  const nearby = shown.filter((b) => !!b.is_open)
    .map((b) => ({ b, distanceKm: b.lat != null && b.lng != null ? haversineKm(lat, lng, Number(b.lat), Number(b.lng)) : null }))
    .sort((a, b) => (a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY))
    .slice(0, 3);
  const nearbySection = nearby.length > 0 && (
    <Section title="Open near you" aside={<Link href="#fsh-all-places" className="fsh-see-all">See all <ChevronRight size={14} aria-hidden="true" /></Link>}>
      <div className="fsh-nearby-list">{nearby.map(({ b, distanceKm }) => <NearbyBusinessRow key={b.id} b={b} distanceKm={distanceKm} />)}</div>
    </Section>
  );

  const renderFilterSearch = (tabs: FilterTabOption[], activeId: string, onSelect: (id: string) => void, ariaLabel: string) => (
    <FilterSearchDock className="mt-4">
      <FilterSearchBar
        tabs={tabs}
        activeId={activeId}
        onSelect={onSelect}
        query={query}
        onQueryChange={setQuery}
        placeholder={copy.search}
        ariaLabel={ariaLabel}
        searchAriaLabel={copy.search.replace("…", "")}
      />
    </FilterSearchDock>
  );

  const openTabs: FilterTabOption[] = [
    { id: "all", label: "All", icon: <LayoutGrid aria-hidden="true" /> },
    { id: "open", label: "Open now", icon: <Clock aria-hidden="true" /> },
  ];
  const openFilterBar = renderFilterSearch(openTabs, openOnly ? "open" : "all", (id) => setOpenOnly(id === "open"), "Availability");

  let body: React.ReactNode = null;
  if (type === "restaurant" || type === "cafe") {
    const tags = cuisineTags(businesses);
    const tabs: FilterTabOption[] = [
      { id: "__all", label: "All", icon: <LayoutGrid aria-hidden="true" /> },
      { id: "__open", label: "Open now", icon: <Clock aria-hidden="true" /> },
      ...tags.map((t) => { const Icon = cuisineIcon(t); return { id: t, label: t, icon: <Icon aria-hidden="true" /> }; }),
    ];
    const activeId = tag ?? (openOnly ? "__open" : "__all");
    body = <>
      {renderFilterSearch(tabs, activeId, (id) => {
        if (id === "__all") { setTag(null); setOpenOnly(false); }
        else if (id === "__open") { setTag(null); setOpenOnly(true); }
        else { setOpenOnly(false); setTag(tag === id ? null : id); }
      }, "Cuisine")}
      {nearbySection}
      {featured.length > 0 && <Section title="Tonight's table" aside="Chef-picked"><Rail dishes={featured.slice(0, 8)} label="Featured dishes" /></Section>}
      {earlier && <Link href={`/restaurants/${earlier.restaurantId}`} className="fsh-again"><span><small className="fsh-gold">Order again</small><b className="fsh-1">{earlier.restaurantName || "Your earlier order"}</b><small className="fsh-muted">Saved {formatCartDate(earlier.updatedAt)} · {earlier.count} item{earlier.count === 1 ? "" : "s"}</small></span><span className="fsh-goldbtn"><RotateCcw size={15} aria-hidden="true" />Reorder</span></Link>}
      {list(type === "cafe" ? "All cafes" : "All restaurants")}
    </>;
  } else if (type === "kitchen") {
    const moods = MOODS.filter((m) => dishesAll.some(m.test));
    const picked = mood ? dishes.filter(MOODS.find((m) => m.key === mood)!.test) : dishes;
    const tabs: FilterTabOption[] = [
      { id: "__all", label: "All dishes", icon: <LayoutGrid aria-hidden="true" /> },
      { id: "__open", label: "Open now", icon: <Clock aria-hidden="true" /> },
      ...moods.map((m) => ({ id: m.key, label: m.label, icon: <m.Icon aria-hidden="true" /> })),
    ];
    const activeId = mood ?? (openOnly ? "__open" : "__all");
    body = <>
      {renderFilterSearch(tabs, activeId, (id) => {
        if (id === "__all") { setMood(null); setOpenOnly(false); }
        else if (id === "__open") { setMood(null); setOpenOnly(true); }
        else { setOpenOnly(false); setMood(mood === id ? null : id); }
      }, "Filter dishes")}
      {nearbySection}
      {picked.length > 0 && <Section title="On the menu" aside={`${picked.length} dish${picked.length === 1 ? "" : "es"} · ${new Set(picked.map((d) => d.restaurant.id)).size} kitchens`}><Grid dishes={picked.slice(0, 8)} /></Section>}
      {list("All kitchens")}
    </>;
  } else if (type === "bakery") {
    const sections = menuSections(businesses.filter((b) => shownIds.has(b.id)), menus);
    body = <>
      {openFilterBar}
      {nearbySection}
      {sections.length > 0 && <Section title="Shop by bake"><div className={`fsh-bento n${sections.length}`}>{sections.map((s) => <SectionTile key={s.name} name={s.name} restaurantId={s.restaurantId} item={s.item} />)}</div></Section>}
      {openCart && <Link href={`/restaurants/${openCart.restaurantId}`} className="fsh-again"><span><small className="fsh-gold">Saved cart</small><b className="fsh-1">{openCart.restaurantName || "Bakery cart"}</b><small className="fsh-muted">{openCart.count} item{openCart.count === 1 ? "" : "s"} · not ordered yet</small></span><span className="fsh-goldbtn"><ShoppingBag size={15} aria-hidden="true" />Open</span></Link>}
      {featured.length > 0 && <Section title="Baker's picks"><Rail dishes={featured.slice(0, 8)} label="Featured bakes" /></Section>}
      {list("All bakeries")}
    </>;
  } else if (type === "street_food") {
    const quick = quickDishes(dishes, 15);
    const cheap = dishesUnder(dishes, 10000);
    body = <>
      {openCount > 0 && <p className="fsh-ticker" role="status"><Flame size={16} aria-hidden="true" />{openCount} {openCount === 1 ? "stall is" : "stalls are"} open now</p>}
      {openFilterBar}
      {shown.length > 0 && <Section title="Stalls" aside={`${shown.length} ${shown.length === 1 ? "stall" : "stalls"}`}><div className="fsh-list">{shown.map((b) => <Stall key={b.id} b={b} />)}</div></Section>}
      {quick.length > 0 && <Section title="Quick bites" aside="Ready in 15 min or less"><Grid dishes={quick.slice(0, 6)} /></Section>}
      <Link href="/juices" className="fsh-combo"><span className="fsh-combo__ic"><Link2 size={18} aria-hidden="true" /></span><span><b>Add a juice</b><small className="fsh-muted">Combine baskets from two places into one delivery</small></span><ChevronRight size={18} className="fsh-muted" aria-hidden="true" /></Link>
      {cheap.length > 0 && <Section title="Under UGX 10,000"><Rail dishes={cheap.slice(0, 8)} label="Dishes under UGX 10,000" /></Section>}
    </>;
  } else {
    body = <>
      {nearbySection}
      <div className="fsh-seal"><b><ShieldCheck size={18} aria-hidden="true" />Spill-Proof &amp; Freshness Guarantee</b><p>Drinks are freshly prepared and sealed in specialized spill-proof packaging to maintain optimal temperature and freshness during transit.</p><ul><li><Snowflake size={13} aria-hidden="true" />Kept cold</li><li><Lock size={13} aria-hidden="true" />Sealed</li><li><Leaf size={13} aria-hidden="true" />Fresh</li></ul></div>
      {openFilterBar}
      {featured.length > 0 && <Section title="Featured drinks" aside={`${featured.length} drinks`}><Rail dishes={featured.slice(0, 8)} label="Featured drinks" /></Section>}
      <Link href="/bakeries" className="fsh-combo"><span className="fsh-combo__ic"><Link2 size={18} aria-hidden="true" /></span><span><b>Pair it with a bakery</b><small className="fsh-muted">Combine baskets from two places into one delivery</small></span><ChevronRight size={18} className="fsh-muted" aria-hidden="true" /></Link>
      {list("Juice bars")}
    </>;
  }

  return (
    <QuickAddContext.Provider value={quickValue}>
    <CartPushProvider
      lines={quick.pushLines.map((row) => ({ key: row.key, name: row.name, unitPrice: row.unitPrice, quantity: row.quantity, choiceNames: row.choiceNames }))}
      renderPhoto={(line) => <ListCartThumb restaurantId={quick.pushRestaurantId} menuItemId={quick.pushLines.find((row) => row.key === line.key)?.menuItemId ?? ""} menus={menus} />}
    >
    <div className="fsh px-5 pb-8 pt-6" data-food-type={type}>
      <h1 className="page-title">{copy.title}</h1>
      {paused && <p role="status" className="home-card mt-4 text-sm">Food ordering is currently paused by the platform.</p>}
      {error && <div role="alert" className="home-card mt-4 text-sm"><p className="font-semibold">Couldn&apos;t load {info?.label.toLowerCase() ?? "food places"}.</p><p className="mt-1 text-ink-500">{error}</p><button type="button" className="fsh-goldbtn mt-3" onClick={() => { setError(null); setAll(null); setAttempt((n) => n + 1); }}>Try again</button></div>}
      {loading && <p role="status" className="py-8 text-center text-sm text-ink-500">Loading {info?.label.toLowerCase() ?? "food places"}…</p>}
      {!error && all !== null && (businesses.length === 0
        ? <div className="home-card mt-5 py-8 text-center"><p className="font-semibold">Nothing here just yet.</p><p className="mt-2 text-sm text-ink-500">No places in this category are taking orders right now.</p><Link href="/food" className="fsh-goldbtn mt-4 inline-flex">Browse all food</Link></div>
        : <>{body}{shown.length === 0 && dishes.length === 0 && <div className="home-card mt-5 py-8 text-center"><p className="font-semibold">No matches.</p><p className="mt-2 text-sm text-ink-500">Try another search{openOnly ? " or include closed places" : ""}.</p></div>}</>)}
    </div>
    </CartPushProvider>
    </QuickAddContext.Provider>
  );
}
