"use client";

import {
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  Check,
  ChevronRight,
  Droplets,
  FileText,
  Flame,
  HandHeart,
  Home,
  MapPin,
  Megaphone,
  Menu,
  MessageSquare,
  Plus,
  Receipt,
  Route,
  Search,
  Settings,
  ShoppingBag,
  Smartphone,
  Star,
  Tv,
  User,
  UtensilsCrossed,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  Bell as PhBell,
  BookOpen as PhBookOpen,
  Briefcase as PhBriefcase,
  Buildings as PhBuildings,
  CaretRight as PhCaretRight,
  ChatCircle as PhChatCircle,
  Check as PhCheck,
  DeviceMobile as PhDeviceMobile,
  Drop as PhDrop,
  FileText as PhFileText,
  Flame as PhFlame,
  ForkKnife as PhForkKnife,
  Gear as PhGear,
  HandHeart as PhHandHeart,
  House as PhHouse,
  Lightning as PhLightning,
  List as PhList,
  MagnifyingGlass as PhMagnifyingGlass,
  MapPin as PhMapPin,
  Megaphone as PhMegaphone,
  Path as PhPath,
  Plus as PhPlus,
  Receipt as PhReceipt,
  ShoppingBag as PhShoppingBag,
  Star as PhStar,
  Television as PhTelevision,
  User as PhUser,
  Wallet as PhWallet,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { createContext, useContext } from "react";
import {
  DEFAULT_UI_TOOLKIT,
  UI_ICON_SLOTS,
  type IconLibraryId,
  type PhosphorIconWeight,
  type UiCustomFont,
  type UiCustomIcon,
  type UiToolkitConfig,
} from "./ui-toolkit.js";

export type UiToolkitContextValue = {
  config: UiToolkitConfig;
  customFonts: UiCustomFont[];
  customIcons: UiCustomIcon[];
  loading: boolean;
};

export const UiToolkitContext = createContext<UiToolkitContextValue>({
  config: DEFAULT_UI_TOOLKIT,
  customFonts: [],
  customIcons: [],
  loading: false,
});

export function useUiToolkit(): UiToolkitContextValue {
  return useContext(UiToolkitContext);
}

const LUCIDE_MAP: Record<string, LucideIcon> = {
  Route,
  ShoppingBag,
  UtensilsCrossed,
  BookOpen,
  Briefcase,
  Building2,
  Flame,
  Megaphone,
  Receipt,
  HandHeart,
  Wallet,
  FileText,
  Zap,
  Droplets,
  Smartphone,
  Tv,
  Home,
  Search,
  MessageSquare,
  Bell,
  Menu,
  ChevronRight,
  MapPin,
  Settings,
  User,
  Star,
  Check,
  Plus,
};

const PHOSPHOR_MAP: Record<string, PhosphorIcon> = {
  Path: PhPath,
  ShoppingBag: PhShoppingBag,
  ForkKnife: PhForkKnife,
  BookOpen: PhBookOpen,
  Briefcase: PhBriefcase,
  Buildings: PhBuildings,
  Flame: PhFlame,
  Megaphone: PhMegaphone,
  Receipt: PhReceipt,
  HandHeart: PhHandHeart,
  Wallet: PhWallet,
  FileText: PhFileText,
  Lightning: PhLightning,
  Drop: PhDrop,
  DeviceMobile: PhDeviceMobile,
  Television: PhTelevision,
  House: PhHouse,
  MagnifyingGlass: PhMagnifyingGlass,
  ChatCircle: PhChatCircle,
  Bell: PhBell,
  List: PhList,
  CaretRight: PhCaretRight,
  MapPin: PhMapPin,
  Gear: PhGear,
  User: PhUser,
  Star: PhStar,
  Check: PhCheck,
  Plus: PhPlus,
};

export function UiIcon({
  slot,
  size,
  className = "",
  color,
  strokeWidth,
  weight,
  overrideConfig,
  overrideCustomIcons,
}: {
  slot: string;
  size?: number;
  className?: string;
  color?: string;
  strokeWidth?: number;
  weight?: PhosphorIconWeight;
  /** Optional local config (used by the Admin live preview pane). */
  overrideConfig?: UiToolkitConfig;
  overrideCustomIcons?: UiCustomIcon[];
}) {
  const ctx = useUiToolkit();
  const cfg = overrideConfig ?? ctx.config;
  const availableCustomIcons = overrideCustomIcons ?? ctx.customIcons;
  const def = UI_ICON_SLOTS.find((s) => s.slot === slot);
  const perIcon = cfg.icons.overrides?.[slot];

  const resolvedSize = perIcon?.sizePx ?? size ?? cfg.icons.sizes.tile;
  const resolvedColor = perIcon?.color ?? color;

  // 1. Custom uploaded icon (.svg / .png / .webp) assigned to this slot takes top priority.
  if (perIcon?.customIconId) {
    const custom = availableCustomIcons.find((ic) => ic.id === perIcon.customIconId);
    if (custom?.url) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={custom.url}
          alt=""
          aria-hidden
          width={resolvedSize}
          height={resolvedSize}
          className={`shrink-0 object-contain ${className}`}
          style={{ width: resolvedSize, height: resolvedSize }}
        />
      );
    }
  }

  const lib: IconLibraryId = perIcon?.library ?? cfg.icons.library ?? "lucide";
  const customName = perIcon?.name?.trim();

  // 2. Native Phosphor Icons with all 6 weights: thin, light, regular, bold, fill, duotone.
  if (lib === "phosphor") {
    const phKey = customName && PHOSPHOR_MAP[customName] ? customName : def?.phosphor ?? "Star";
    const PhComp = PHOSPHOR_MAP[phKey] ?? PhStar;
    const resolvedWeight: PhosphorIconWeight =
      perIcon?.phosphorWeight ?? weight ?? cfg.icons.phosphorWeight ?? "bold";
    return (
      <PhComp
        size={resolvedSize}
        weight={resolvedWeight}
        color={resolvedColor}
        className={className}
        aria-hidden
      />
    );
  }

  // 3. Native Lucide Icons (default — matches Peebee Home).
  const resolvedStroke = perIcon?.strokeWidth ?? strokeWidth ?? cfg.icons.strokeWidth;
  const filled = cfg.icons.shape === "filled";
  const lucideKey = customName && LUCIDE_MAP[customName] ? customName : def?.lucide ?? "Star";
  const Comp = LUCIDE_MAP[lucideKey] ?? Star;
  return (
    <Comp
      size={resolvedSize}
      strokeWidth={resolvedStroke}
      color={resolvedColor}
      fill={filled ? "currentColor" : "none"}
      fillOpacity={filled ? 0.16 : 0}
      className={className}
      aria-hidden
    />
  );
}
