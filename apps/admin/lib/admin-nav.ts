import { hasPermission, type AdminRole } from "@peebee/shared";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  AtSign,
  Banknote,
  BookOpen,
  Briefcase,
  Building2,
  Bus,
  Calculator,
  Car,
  Clapperboard,
  ClipboardList,
  Compass,
  CreditCard,
  Fingerprint,
  FlaskConical,
  Gift,
  GraduationCap,
  Headset,
  Home,
  KeyRound,
  Languages,
  LayoutDashboard,
  Layers,
  Mail,
  MapPin,
  Megaphone,
  MessageCircle,
  Mic,
  Package,
  Phone,
  PiggyBank,
  Power,
  Route,
  Ruler,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Smartphone,
  Sparkles,
  Store,
  Stethoscope,
  Trophy,
  User,
  UserRound,
  Users,
  UsersRound,
  Video,
  Wallet,
  Waypoints,
  Wrench,
} from "lucide-react";

export type NavZone = "overview" | "functional" | "modules" | "settings";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Short description shown in the command palette and settings index. */
  hint?: string;
  /** Extra words the command palette should match. */
  keywords?: string;
  visible?: (role: AdminRole | null) => boolean;
  /** Sub-pages: searchable and used for breadcrumbs, optionally shown in module drawers. */
  children?: { href: string; label: string }[];
};

export type NavGroup = {
  id: string;
  zone: NavZone;
  label: string;
  icon: LucideIcon;
  description?: string;
  items: NavItem[];
};

export const ZONE_META: Record<NavZone, { label: string; shortLabel: string; eyebrow: string; description: string }> = {
  overview: {
    label: "Overview",
    shortLabel: "Home",
    eyebrow: "Workspace",
    description: "Command center, activity stream, and full directory",
  },
  functional: {
    label: "Functional",
    shortLabel: "Core",
    eyebrow: "Cross-Platform",
    description: "Operations, people, finance, growth, and app experience",
  },
  modules: {
    label: "Modules",
    shortLabel: "Modules",
    eyebrow: "Product Verticals",
    description: "Self-contained Peebee verticals and their dedicated settings",
  },
  settings: {
    label: "Settings",
    shortLabel: "Settings",
    eyebrow: "System & Infrastructure",
    description: "Environment state, module switches, security, maps, AI keys, and OTA",
  },
};

const can = (p: Parameters<typeof hasPermission>[1]) => (role: AdminRole | null) => hasPermission(role, p);
const superOnly = (role: AdminRole | null) => role === "super_admin";

/**
 * Single source of truth for Peebee Admin's information architecture.
 * Drives the independent Desktop Shell (dual-rail + collapsible context sidebar),
 * the Mobile Shell (drawer & settings hub), Command Palette (⌘K), and Breadcrumbs.
 */
export const NAV_GROUPS: NavGroup[] = [
  // ======================== OVERVIEW ========================
  {
    id: "overview",
    zone: "overview",
    label: "Overview",
    icon: LayoutDashboard,
    description: "Executive stats, audit log, and directory",
    items: [
      { href: "/", label: "Command Center", icon: LayoutDashboard, hint: "Stats, orders and platform health", keywords: "dashboard home overview kpi" },
      { href: "/activity", label: "Activity log", icon: ClipboardList, hint: "Who changed what", visible: can("activity_log.view") },
      { href: "/settings", label: "Control center", icon: Settings2, hint: "Every functional area and module in one directory", keywords: "all settings directory index hub" },
      { href: "/account", label: "My account", icon: User, hint: "Password, security and profile" },
    ],
  },

  // ======================== FUNCTIONAL ========================
  {
    id: "operations",
    zone: "functional",
    label: "Operations & Support",
    icon: Headset,
    description: "Daily orders, customer support, and sandbox practice",
    items: [
      { href: "/orders", label: "Orders", icon: Package, hint: "Parcels, shopping, rides, food" },
      { href: "/support-chat", label: "Support chat", icon: MessageCircle, hint: "Website chat: AI assistant and your team", keywords: "live chat helpdesk customers inbox ai agent handoff", visible: can("chat.view_support") },
      { href: "/settings/customer-tools", label: "Customer tools", icon: Wrench, hint: "Device sessions, contact verification, push and lost property", keywords: "sessions verification push lost property support tools", visible: (r) => hasPermission(r, "settings.manage") || hasPermission(r, "chat.view_support") },
      { href: "/practice", label: "Practice world", icon: FlaskConical, hint: "The simulated world for every app", keywords: "demo sandbox sample data training simulate", visible: can("settings.manage") },
    ],
  },
  {
    id: "people",
    zone: "functional",
    label: "People & Access",
    icon: UsersRound,
    description: "Users, provider identity, staff roles, and onboarding",
    items: [
      { href: "/people", label: "Users", icon: UsersRound, hint: "Customers, riders, merchants", visible: (r) => hasPermission(r, "customers.view") || hasPermission(r, "riders.view"), keywords: "customers riders merchants restaurants" },
      { href: "/people/types", label: "All user types", icon: Users, hint: "Every kind of person, with counts and who is waiting", keywords: "owners drivers educators learners providers workers creators agents stations attendants pharmacies taxipress relay approvals", visible: can("stats.view") },
      { href: "/settings/provider-identity", label: "Provider identity", icon: Fingerprint, hint: "ID, live selfie, passkeys and provider review", keywords: "kyc verification selfie passkey identity review", visible: can("settings.manage") },
      { href: "/staff", label: "Staff accounts", icon: ShieldCheck, hint: "Team access and roles", visible: superOnly },
      { href: "/onboarding", label: "Sales onboarding", icon: Store, hint: "Agents and activation policy", visible: superOnly },
    ],
  },
  {
    id: "finance",
    zone: "functional",
    label: "Finance & Pricing",
    icon: Banknote,
    description: "Revenue, money splits, fares, payments, and wallets",
    items: [
      { href: "/income", label: "Income streams", icon: Banknote, hint: "Every way Peebee earns, by area", keywords: "revenue commission subscription fees ads plans earn", visible: can("stats.view") },
      { href: "/money-flow", label: "Money flow", icon: Banknote, hint: "Commission, gateway fees, tax, who gets what", keywords: "commission transaction fee tax vat maintenance aggregator flutterwave yo pesapal split", visible: can("payments.manage") },
      { href: "/pricing", label: "Pricing & fares", icon: Calculator, hint: "Fares, distance bands, fuel and rush-hour multipliers, fees", keywords: "price fare per km minimum fuel surge peak night traffic weather cancel waiting delay", visible: can("payments.manage") },
      { href: "/settings/delivery", label: "Delivery pricing", icon: Banknote, hint: "Per-km rates and delivery fees" },
      { href: "/settings/monetization", label: "Monetization", icon: Banknote, hint: "Commissions, fees, Rider Pro", visible: can("payments.manage"), keywords: "commission subscription pro" },
      { href: "/settings/payments", label: "Payments", icon: CreditCard, hint: "MTN / Airtel aggregators", visible: can("payments.manage") },
      { href: "/settings/merchant-payments", label: "Merchant payments", icon: Store, hint: "Custody gate and payouts", visible: can("merchant_finance.manage") },
      { href: "/settings/fuel-payouts", label: "Fuel station payouts", icon: Banknote, hint: "Review station withdrawal requests and record outcomes", visible: can("merchant_finance.manage") },
      { href: "/refund-reconciliation", label: "Refund reconciliation", icon: ClipboardList, hint: "Historical digital refunds and payment evidence", visible: can("merchant_finance.manage") },
      { href: "/settings/transaction-receipts", label: "Transaction receipts", icon: Mail, hint: "Automated receipt emails", keywords: "receipt email invoice successful pending abandoned unsuccessful failed", visible: can("payments.manage") },
      { href: "/settings/customer-wallet", label: "Customer wallet", icon: Wallet, hint: "Caps, accounts, requests", visible: can("payments.manage") },
      { href: "/settings/rider-wallet", label: "Rider wallet", icon: Wallet, hint: "Minimum reserve", visible: can("payments.manage") },
      { href: "/settings/stage-savings", label: "Stage savings", icon: PiggyBank, hint: "Cycles and loans", visible: can("payments.manage") },
    ],
  },
  {
    id: "growth",
    zone: "functional",
    label: "Growth & Offers",
    icon: Gift,
    description: "Promotions, rider incentives, wallet bonuses, and travel credit",
    items: [
      { href: "/offers", label: "Customer offers", icon: Gift, hint: "Promo codes, discounts, ride packs, cashback", keywords: "promo coupon discount voucher referral cashback pack", visible: can("payments.manage") },
      { href: "/offers/incentives", label: "Rider incentives", icon: Trophy, hint: "Streaks, boosts, bonuses for riders", keywords: "bonus streak boost target commission holiday reward", visible: can("payments.manage") },
      { href: "/offers/discount-wallet", label: "Rider discount wallet", icon: Wallet, hint: "How riders are compensated for offers", keywords: "compensation commission offset payout clearing", visible: can("payments.manage") },
      { href: "/offers/credit", label: "Wallet credit & bonuses", icon: PiggyBank, hint: "Deposit bonus, covered fees, where credit works", keywords: "bonus top-up credit withdraw lock fee", visible: can("payments.manage") },
      { href: "/settings/travel-credit", label: "Travel credit", icon: CreditCard, hint: "Taxibee and ride travel credit rules", keywords: "travel credit taxibee voucher rides", visible: can("payments.manage") },
    ],
  },
  {
    id: "experience",
    zone: "functional",
    label: "App Experience",
    icon: Home,
    description: "Home screen layout, guest access, loading, and audio",
    items: [
      { href: "/settings/ui-toolkit", label: "UI Toolkit (fonts & icons)", icon: Sliders, hint: "Fonts, icons, buttons, tabs, lists, borders, shadows & live preview", keywords: "fonts upload typography h1 h2 icons lucide font awesome tabler phosphor material buttons tabs borders shadows colours theme design system", visible: can("settings.manage") },
      { href: "/settings/home-menu", label: "Home menu", icon: Home, hint: "Names and Hive shortcuts", visible: can("settings.manage") },
      { href: "/settings/home-templates", label: "Home templates & cities", icon: Home, hint: "City maps, coverage, designs and timing", keywords: "cities city radius map coordinates coverage artwork skyline random rotation sticky notes diary ticket", visible: can("settings.manage") },
      { href: "/settings/guest", label: "Guest access", icon: UserRound, hint: "Browsing, shared links and alerts" },
      { href: "/settings/account-deletion", label: "Account deletion", icon: ShieldCheck, hint: "Customer self-delete rules", visible: can("settings.manage") },
      { href: "/settings/account-usernames", label: "Account usernames", icon: AtSign, hint: "Username rollout, length and reserved names", visible: can("settings.manage") },
      { href: "/settings/loading", label: "App loading", icon: Activity, hint: "Customer read timeout", visible: can("settings.manage") },
      { href: "/settings/voice", label: "Voice notes", icon: Mic, hint: "Max duration" },
      { href: "/settings/luganda-audio", label: "Luganda reading", icon: Languages, hint: "Audio voices" },
    ],
  },
  // ======================== SETTINGS ========================
  {
    id: "system",
    zone: "settings",
    label: "System & Infrastructure",
    icon: Sliders,
    description: "Environment state, module switches, security, maps, AI keys, and OTA",
    items: [
      { href: "/settings/services", label: "Services switch", icon: Power, hint: "Every module, on or off in Live and in Practice", keywords: "pause enable modules clusters features live practice" },
      { href: "/settings/platform", label: "Live / sandbox", icon: Activity, hint: "Platform environment", keywords: "environment production" },
      { href: "/settings/security", label: "Account security", icon: ShieldCheck, hint: "MFA and payment confirmation", visible: can("settings.manage") },
      { href: "/settings/maps", label: "Maps", icon: MapPin, hint: "TomTom / Mapbox / Jawg", visible: can("payments.manage") },
      { href: "/settings/navigation", label: "Navigation & tracking", icon: Compass, hint: "Live routes", visible: (r) => hasPermission(r, "payments.manage") || hasPermission(r, "settings.manage") },
      { href: "/settings/calls", label: "Voice calls", icon: Phone, hint: "Call provider", visible: can("payments.manage") },
      { href: "/settings/ai-features", label: "AI features", icon: Sparkles, hint: "Gemini: translation and support chat, shared or separate keys", keywords: "gemini ai luganda translation support chat keys separate toggle", visible: can("settings.manage") },
      { href: "/settings/ai-keys", label: "Google AI keys", icon: KeyRound, hint: "Auto-rotation", visible: can("settings.manage") },
      { href: "/settings/email-keys", label: "Email keys", icon: KeyRound, hint: "Resend", visible: can("settings.manage") },
      { href: "/settings/website-maintenance", label: "Website maintenance", icon: Power, hint: "Maintenance page on peebee.online", keywords: "maintenance website offline down notify back peebee.online", visible: can("settings.manage") },
      { href: "/settings/app-updates", label: "App updates", icon: Smartphone, hint: "Send fixes to the Android app without a new APK", keywords: "android apk ota over the air update version rollback mobile capacitor", visible: can("settings.manage") },
    ],
  },

  // ======================== MODULES ========================
  {
    id: "mod-mobility",
    zone: "modules",
    label: "Mobility & Rides",
    icon: Car,
    description: "Peebee Car, Taxipress, Boda stages, dispatch, and relay",
    items: [
      {
        href: "/settings/car",
        label: "Peebee Car",
        icon: Car,
        hint: "Rides, carpool, self-drive",
        visible: can("car.view"),
        children: [{ href: "/settings/car/fleet", label: "Fleet & car types" }],
      },
      { href: "/settings/taxipress", label: "Taxipress", icon: Bus, hint: "Shared-taxi seats on fixed routes", visible: (r) => hasPermission(r, "settings.manage") },
      { href: "/stages", label: "Boda stages", icon: Waypoints, hint: "Boda stages and approvals", children: [{ href: "/stages/pending", label: "Pending" }] },
      { href: "/settings/matching", label: "Rider matching", icon: Route, hint: "Dispatch and bidding rules" },
      { href: "/settings/relay", label: "Relay delivery", icon: Bus, hint: "Boda → matatu → boda", visible: (r) => hasPermission(r, "settings.manage") || hasPermission(r, "riders.view") || hasPermission(r, "orders.view") },
    ],
  },
  {
    id: "mod-commerce",
    zone: "modules",
    label: "Commerce & Shopping",
    icon: ShoppingBag,
    description: "Marketplace, Pro stores, variations, and shopping tools",
    items: [
      { href: "/settings/marketplace", label: "Marketplace", icon: Store, hint: "Pro stores, live and ads" },
      { href: "/settings/commerce-options", label: "Store & services options", icon: Store, hint: "Web store, digital products, courses, services", keywords: "checkout domain promo storage licence refund approval rate limit roles demo" },
      { href: "/settings/shopping-features", label: "Shopping features", icon: Sparkles, hint: "Photo search, membership, in-store code and featured slides", visible: can("settings.manage") },
      { href: "/settings/shopping-units", label: "Shopping units", icon: Ruler, hint: "Measures and matching", visible: can("settings.manage") },
      { href: "/settings/product-variations", label: "Product variations", icon: Ruler, hint: "Colour, size and other options, and which open on Buy cards", keywords: "variant option colour color size swatch merchant product", visible: can("settings.manage") },
      { href: "/wholesale", label: "Wholesale Marketplace", icon: Package, hint: "Bulk lots, MOQs, Harvest Rescue, pools, and bus relay corridors", keywords: "wholesale bulk moq rescue pool corridor", visible: can("settings.manage") },
    ],
  },
  {
    id: "mod-work",
    zone: "modules",
    label: "Peebee Work",
    icon: Briefcase,
    description: "Clean, Laundry, Fix jobs, providers, and standalone services",
    items: [
      {
        href: "/work",
        label: "Work overview",
        icon: Briefcase,
        hint: "Clean, Laundry, Fix jobs",
        visible: can("work.view"),
        keywords: "hive jobs providers",
        children: [
          { href: "/work/catalogue", label: "Catalogue" },
          { href: "/work/providers", label: "Providers" },
          { href: "/work/flags", label: "Flags" },
          { href: "/work/settings", label: "Work settings" },
          { href: "/work/demo", label: "Demo" },
          { href: "/work/jobs", label: "Job" },
        ],
      },
      { href: "/work/catalogue", label: "Catalogue", icon: Layers, hint: "Work service categories and pricing", visible: can("work.view") },
      { href: "/work/providers", label: "Work providers", icon: Users, hint: "Verified Clean, Laundry & Fix pros", visible: can("work.view") },
      { href: "/work/flags", label: "Work flags & demo", icon: Sliders, hint: "Feature flags and work settings", visible: can("work.view") },
      { href: "/settings/services-platform", label: "Services platform", icon: Briefcase, hint: "Standalone services & aggregator isolation" },
    ],
  },
  {
    id: "mod-hire",
    zone: "modules",
    label: "Peebee Hire",
    icon: Users,
    description: "Talent jobs, workers, disputes, safety, and payouts",
    items: [
      {
        href: "/talent",
        label: "Hire overview",
        icon: Users,
        hint: "Workers, hiring and fees",
        visible: can("talent.view"),
        keywords: "talent jobs workers",
        children: [
          { href: "/talent/jobs", label: "Jobs" },
          { href: "/talent/workers", label: "Workers" },
          { href: "/talent/disputes", label: "Disputes" },
          { href: "/talent/safety", label: "Safety" },
          { href: "/talent/money", label: "Money" },
          { href: "/talent/settings", label: "Hire settings" },
        ],
      },
      { href: "/talent/jobs", label: "Hire jobs", icon: Briefcase, hint: "Active job postings and matches", visible: can("talent.view") },
      { href: "/talent/workers", label: "Workers & reviews", icon: UsersRound, hint: "Worker profiles and approvals", visible: can("talent.view") },
      { href: "/talent/disputes", label: "Disputes & safety", icon: ShieldCheck, hint: "Dispute resolution and safety reports", visible: can("talent.view") },
      { href: "/talent/money", label: "Hire money & settings", icon: Banknote, hint: "Hiring fees, payouts and rules", visible: can("talent.view") },
    ],
  },
  {
    id: "mod-learn",
    zone: "modules",
    label: "Peebee Learn",
    icon: GraduationCap,
    description: "Course Studio, schools, educators, and Learning AI models",
    items: [
      { href: "/course-studio", label: "Course Studio", icon: BookOpen, hint: "Generate courses, review private drafts, Peebee schools & scheduled jobs", keywords: "peebee course studio batch generator drafts publish schools scheduled jobs", visible: can("settings.manage") },
      { href: "/settings/learn", label: "Schools & courses", icon: GraduationCap, hint: "Schools, educators and courses" },
      { href: "/settings/school-subscriptions", label: "School subscriptions", icon: GraduationCap, hint: "Institution-wide and per-student plans, custom school proposals", visible: can("settings.view") },
      { href: "/settings/learning-ai", label: "Learning AIs", icon: Sparkles, hint: "Course AI models, per-stage languages & dedicated Learn API keys", keywords: "learn ai course generator gemini llama flux tts stt languages keys isolated", visible: can("settings.manage") },
      { href: "/settings/learn-media", label: "Learn Video & Media", icon: Video, hint: "Dual-provider upload routing (Cloudinary & Cloudflare Stream), YouTube curation & storage usage", keywords: "peebee learn video to course cloudinary cloudflare stream youtube virtual chaptering", visible: can("settings.manage") },
    ],
  },
  {
    id: "mod-channels",
    zone: "modules",
    label: "Channels & Media",
    icon: Clapperboard,
    description: "Creators, Spotlight, video providers, ads, and Stream Studio",
    items: [
      {
        href: "/settings/channels",
        label: "Channels",
        icon: Clapperboard,
        hint: "Creators, Spotlight, memberships, rewards",
        keywords: "creator spotlight membership reward kyc verification",
        visible: (r) => hasPermission(r, "channels.view") || hasPermission(r, "settings.manage"),
        children: [{ href: "/settings/channels/review", label: "Channels review queues" }],
      },
      { href: "/settings/video-ads", label: "Video & ads", icon: Video, hint: "Creator video providers and ads", keywords: "channels creators cloudinary mux bunny cloudflare advertising campaigns", visible: can("settings.manage") },
      { href: "/settings/stream-imports", label: "Stream Studio", icon: Video, hint: "Discover, preview and publish video batches", keywords: "cron automated curator download shorts youtube tiktok cloudinary", visible: can("settings.manage") },
    ],
  },
  {
    id: "mod-clarion",
    zone: "modules",
    label: "Clarion",
    icon: Megaphone,
    description: "Calls, causes, fundraising verification, and private Clarion circles",
    items: [
      {
        href: "/settings/clarion",
        label: "Campaigns & calls",
        icon: Megaphone,
        hint: "Calls, causes, fundraising fees, private circles and attachments",
        keywords: "clarion calls causes fundraising donations milestones circles attachments",
        visible: (r) => hasPermission(r, "channels.view") || hasPermission(r, "settings.manage"),
      },
      {
        href: "/settings/clarion/celebrations",
        label: "Celebrations",
        icon: Gift,
        hint: "Manage RSVPs, guest passes, venue visibility, wallet gifts and birthday reminders.",
        keywords: "clarion celebrations rsvp birthday reminders guests venue wallet",
        visible: (r) => hasPermission(r, "channels.view") || hasPermission(r, "settings.manage"),
      },
      {
        href: "/settings/clarion/projects",
        label: "Projects",
        icon: ClipboardList,
        hint: "Manage real non-money planning, supplier confirmations and sandbox payments.",
        keywords: "clarion projects supplier sandbox wallet mobile money",
        visible: (r) => hasPermission(r, "channels.view") || hasPermission(r, "settings.manage"),
      },
      {
        href: "/settings/clarion/groups",
        label: "Groups",
        icon: UsersRound,
        hint: "Manage free and paid tiers, admission, publishing, offers and moderation limits.",
        keywords: "clarion groups free paid tiers chat membership",
        visible: (r) => hasPermission(r, "channels.view") || hasPermission(r, "settings.manage"),
      },
      {
        href: "/settings/clarion/website",
        label: "Website links",
        icon: AtSign,
        hint: "Set official social profiles and app store links. Empty links leave the icons visible without a destination.",
        keywords: "clarion website social facebook instagram youtube downloads google play app store",
        visible: (r) => hasPermission(r, "channels.view") || hasPermission(r, "settings.manage"),
      },
      {
        href: "/settings/clarion/review",
        label: "Clarion review",
        icon: Megaphone,
        hint: "Review causes, fundraiser reports, group reports and finance-approved membership refunds",
        keywords: "clarion causes fundraising moderation groups reports refunds",
        visible: (r) => hasPermission(r,"channels.view") || hasPermission(r,"payments.manage"),
      },
      {
        href: "/settings/clarion/circles",
        label: "Circles",
        icon: Users,
        hint: "SACCO finance, invitations, elections, loan policies, installments, fines and low-bandwidth previews",
        keywords: "clarion circles sacco finance governance loans savings elections installments fines",
        visible: (r) => hasPermission(r, "channels.view") || hasPermission(r, "settings.manage"),
      },
      {
        href: "/settings/clarion/circles-meetings",
        label: "Circles Meetings",
        icon: Users,
        hint: "Live private audio policy, 15/10/5m system reminders, and JaaS readiness",
        keywords: "clarion circles meetings audio reminders 15 10 5 minutes jitsi jaas host",
        visible: (r) => hasPermission(r, "channels.view") || hasPermission(r, "settings.manage"),
      },
      {
        href: "/settings/clarion/petitions",
        label: "Petitions",
        icon: ClipboardList,
        hint: "Practice & live petition gates, authorities directory, Rule 31 profiles, review queues and audit log",
        keywords: "clarion petitions uganda entebbe nakiwogo signatures register pdf rule 31 authorities review audit",
        visible: can("settings.manage"),
      },
      {
        href: "/settings/clarion/circles-cash",
        label: "Circles Cash Records",
        icon: Users,
        hint: "Private member statements and independent cash record review",
        keywords: "clarion circles cash contribution statement review ledger",
        visible: (r) => hasPermission(r, "channels.view") || hasPermission(r, "settings.manage"),
      },
      {
        href: "/settings/clarion/enterprise",
        label: "Enterprise & USSD",
        icon: Users,
        hint: "Enterprise Group workspace, external loan passbooks, daily cashbook, PIN toggles, USSD simulator and SMS fallback",
        keywords: "clarion enterprise group workspace passbook cashbook ussd mtn airtel africas talking sms fallback pin",
        visible: (r) => hasPermission(r, "channels.view") || hasPermission(r, "settings.manage"),
      },
    ],
  },
  {
    id: "mod-spaces",
    zone: "modules",
    label: "Spaces & Stay",
    icon: Building2,
    description: "Spaces verification, bookings, support, and Stay rentals",
    items: [
      {
        href: "/settings/spaces",
        label: "Spaces & Stay",
        icon: Building2,
        hint: "Listing verification, booking rules, support threads and Stay settings",
        keywords: "spaces stay rentals accommodation property verification booking host",
        visible: can("settings.manage"),
      },
    ],
  },
  {
    id: "mod-care",
    zone: "modules",
    label: "Peebee Care",
    icon: Stethoscope,
    description: "Doctor, nurse, clinic & hospital verification, clinical feature gates, policies, plans and incidents",
    items: [
      {
        href: "/care",
        label: "Peebee Care",
        icon: Stethoscope,
        hint: "Practitioner & facility verification, feature gates, booking policies, plans and incidents",
        keywords: "care doctors nurses clinics hospitals appointments queues clinical vault prescriptions pharmacy insurance verification",
        visible: can("care.view"),
      },
    ],
  },
];

export function visibleGroups(role: AdminRole | null): NavGroup[] {
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => !i.visible || i.visible(role)),
  })).filter((g) => g.items.length > 0);
}

export function visibleGroupsByZone(role: AdminRole | null, zone: NavZone): NavGroup[] {
  return visibleGroups(role).filter((g) => g.zone === zone);
}

const matches = (path: string, href: string) =>
  href === "/" ? path === "/" : path === href || path.startsWith(href + "/");

/** Where a path sits: its group (with zone), top-level item and (if any) sub-page — for breadcrumbs and active state. */
export function locate(path: string): { group: NavGroup; item: NavItem; child?: { href: string; label: string } } | null {
  let best: { group: NavGroup; item: NavItem; child?: { href: string; label: string }; len: number } | null = null;
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (matches(path, item.href) && (!best || item.href.length > best.len)) {
        best = { group, item, len: item.href.length };
      }
      for (const child of item.children ?? []) {
        if (matches(path, child.href) && (!best || child.href.length > best.len)) {
          best = { group, item, child, len: child.href.length };
        }
      }
    }
  }
  return best;
}

export function isActive(path: string, href: string): boolean {
  const hit = locate(path);
  return !!hit && hit.item.href === href;
}
