"use client";

/**
 * Drop-in lucide-react adapter for Peebee UI Toolkit.
 * Redirected by packages/shared/lucide-alias.mjs so all 767+ files obey
 * Admin-controlled icon library (Lucide / Phosphor 6 weights), stroke width,
 * and shape settings with zero JSX rewrites.
 */
import { forwardRef, useContext } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";
import {
  Accessibility as _L_Accessibility,
  Activity as _L_Activity,
  AlertCircle as _L_AlertCircle,
  AlertTriangle as _L_AlertTriangle,
  AlignLeft as _L_AlignLeft,
  Ambulance as _L_Ambulance,
  Archive as _L_Archive,
  ArchiveRestore as _L_ArchiveRestore,
  Armchair as _L_Armchair,
  ArrowDown as _L_ArrowDown,
  ArrowDownLeft as _L_ArrowDownLeft,
  ArrowDownToLine as _L_ArrowDownToLine,
  ArrowLeft as _L_ArrowLeft,
  ArrowLeftRight as _L_ArrowLeftRight,
  ArrowRight as _L_ArrowRight,
  ArrowRightLeft as _L_ArrowRightLeft,
  ArrowRightToLine as _L_ArrowRightToLine,
  ArrowUp as _L_ArrowUp,
  ArrowUpDown as _L_ArrowUpDown,
  ArrowUpRight as _L_ArrowUpRight,
  AtSign as _L_AtSign,
  AudioLines as _L_AudioLines,
  Award as _L_Award,
  Baby as _L_Baby,
  Backpack as _L_Backpack,
  BadgeCheck as _L_BadgeCheck,
  BadgeDollarSign as _L_BadgeDollarSign,
  BadgePercent as _L_BadgePercent,
  Ban as _L_Ban,
  Bandage as _L_Bandage,
  Banknote as _L_Banknote,
  BarChart3 as _L_BarChart3,
  Barcode as _L_Barcode,
  Bed as _L_Bed,
  BedDouble as _L_BedDouble,
  Beef as _L_Beef,
  Bell as _L_Bell,
  BellOff as _L_BellOff,
  BellPlus as _L_BellPlus,
  BellRing as _L_BellRing,
  Bike as _L_Bike,
  BookOpen as _L_BookOpen,
  BookOpenText as _L_BookOpenText,
  BookUser as _L_BookUser,
  Bookmark as _L_Bookmark,
  BookmarkPlus as _L_BookmarkPlus,
  Bot as _L_Bot,
  Box as _L_Box,
  Boxes as _L_Boxes,
  Briefcase as _L_Briefcase,
  BriefcaseBusiness as _L_BriefcaseBusiness,
  Bug as _L_Bug,
  Building as _L_Building,
  Building2 as _L_Building2,
  Bus as _L_Bus,
  Cake as _L_Cake,
  CakeSlice as _L_CakeSlice,
  Calculator as _L_Calculator,
  Calendar as _L_Calendar,
  CalendarCheck as _L_CalendarCheck,
  CalendarCheck2 as _L_CalendarCheck2,
  CalendarClock as _L_CalendarClock,
  CalendarDays as _L_CalendarDays,
  CalendarPlus as _L_CalendarPlus,
  Camera as _L_Camera,
  Car as _L_Car,
  CarFront as _L_CarFront,
  CarTaxiFront as _L_CarTaxiFront,
  Check as _L_Check,
  CheckCheck as _L_CheckCheck,
  CheckCircle2 as _L_CheckCircle2,
  ChefHat as _L_ChefHat,
  ChevronDown as _L_ChevronDown,
  ChevronLeft as _L_ChevronLeft,
  ChevronRight as _L_ChevronRight,
  ChevronUp as _L_ChevronUp,
  ChevronsRight as _L_ChevronsRight,
  ChevronsUpDown as _L_ChevronsUpDown,
  Church as _L_Church,
  Circle as _L_Circle,
  CircleAlert as _L_CircleAlert,
  CircleCheck as _L_CircleCheck,
  CircleCheckBig as _L_CircleCheckBig,
  CircleDot as _L_CircleDot,
  CircleHelp as _L_CircleHelp,
  CirclePlus as _L_CirclePlus,
  CircleUserRound as _L_CircleUserRound,
  Citrus as _L_Citrus,
  Clapperboard as _L_Clapperboard,
  ClipboardCheck as _L_ClipboardCheck,
  ClipboardList as _L_ClipboardList,
  ClipboardPaste as _L_ClipboardPaste,
  Clock as _L_Clock,
  Clock3 as _L_Clock3,
  CloudOff as _L_CloudOff,
  Code2 as _L_Code2,
  Coffee as _L_Coffee,
  Coins as _L_Coins,
  Columns2 as _L_Columns2,
  Compass as _L_Compass,
  Contact as _L_Contact,
  Contrast as _L_Contrast,
  Cookie as _L_Cookie,
  CookingPot as _L_CookingPot,
  Copy as _L_Copy,
  CornerDownLeft as _L_CornerDownLeft,
  CreditCard as _L_CreditCard,
  Croissant as _L_Croissant,
  Crosshair as _L_Crosshair,
  Crown as _L_Crown,
  CupSoda as _L_CupSoda,
  Delete as _L_Delete,
  DollarSign as _L_DollarSign,
  DoorClosed as _L_DoorClosed,
  DoorOpen as _L_DoorOpen,
  Download as _L_Download,
  Droplet as _L_Droplet,
  Droplets as _L_Droplets,
  Drumstick as _L_Drumstick,
  Dumbbell as _L_Dumbbell,
  Edit3 as _L_Edit3,
  EggFried as _L_EggFried,
  Ellipsis as _L_Ellipsis,
  Eraser as _L_Eraser,
  Expand as _L_Expand,
  ExternalLink as _L_ExternalLink,
  Eye as _L_Eye,
  EyeOff as _L_EyeOff,
  Facebook as _L_Facebook,
  FileCheck as _L_FileCheck,
  FileCheck2 as _L_FileCheck2,
  FileCode as _L_FileCode,
  FileDown as _L_FileDown,
  FileEdit as _L_FileEdit,
  FileHeart as _L_FileHeart,
  FilePen as _L_FilePen,
  FilePlus2 as _L_FilePlus2,
  FileSignature as _L_FileSignature,
  FileText as _L_FileText,
  FileUp as _L_FileUp,
  Film as _L_Film,
  Filter as _L_Filter,
  Fingerprint as _L_Fingerprint,
  Fish as _L_Fish,
  Flag as _L_Flag,
  Flame as _L_Flame,
  FlaskConical as _L_FlaskConical,
  Flower2 as _L_Flower2,
  FolderArchive as _L_FolderArchive,
  FolderHeart as _L_FolderHeart,
  FolderKanban as _L_FolderKanban,
  FolderLock as _L_FolderLock,
  FolderOpen as _L_FolderOpen,
  Footprints as _L_Footprints,
  Fuel as _L_Fuel,
  Gauge as _L_Gauge,
  Gavel as _L_Gavel,
  Gem as _L_Gem,
  Gift as _L_Gift,
  GitBranch as _L_GitBranch,
  GitCompare as _L_GitCompare,
  GitFork as _L_GitFork,
  Globe as _L_Globe,
  Globe2 as _L_Globe2,
  GraduationCap as _L_GraduationCap,
  Grid2X2 as _L_Grid2X2,
  Grid3x3 as _L_Grid3x3,
  Hammer as _L_Hammer,
  Hand as _L_Hand,
  HandCoins as _L_HandCoins,
  HandHeart as _L_HandHeart,
  HandHelping as _L_HandHelping,
  Handshake as _L_Handshake,
  HardDrive as _L_HardDrive,
  HardHat as _L_HardHat,
  Hash as _L_Hash,
  Headphones as _L_Headphones,
  Headset as _L_Headset,
  Heart as _L_Heart,
  HeartHandshake as _L_HeartHandshake,
  HeartPulse as _L_HeartPulse,
  HelpCircle as _L_HelpCircle,
  History as _L_History,
  Home as _L_Home,
  Hospital as _L_Hospital,
  Hourglass as _L_Hourglass,
  House as _L_House,
  IceCreamCone as _L_IceCreamCone,
  IdCard as _L_IdCard,
  Image as _L_Image,
  ImageIcon as _L_ImageIcon,
  ImageOff as _L_ImageOff,
  ImagePlus as _L_ImagePlus,
  Images as _L_Images,
  Inbox as _L_Inbox,
  Infinity as _L_Infinity,
  Info as _L_Info,
  Instagram as _L_Instagram,
  Key as _L_Key,
  KeyRound as _L_KeyRound,
  Keyboard as _L_Keyboard,
  Landmark as _L_Landmark,
  Languages as _L_Languages,
  Laptop as _L_Laptop,
  Layers as _L_Layers,
  LayoutDashboard as _L_LayoutDashboard,
  LayoutGrid as _L_LayoutGrid,
  LayoutList as _L_LayoutList,
  Leaf as _L_Leaf,
  Library as _L_Library,
  LifeBuoy as _L_LifeBuoy,
  Lightbulb as _L_Lightbulb,
  Link2 as _L_Link2,
  List as _L_List,
  ListChecks as _L_ListChecks,
  ListFilter as _L_ListFilter,
  ListVideo as _L_ListVideo,
  Loader2 as _L_Loader2,
  LoaderCircle as _L_LoaderCircle,
  LocateFixed as _L_LocateFixed,
  Lock as _L_Lock,
  LockKeyhole as _L_LockKeyhole,
  LogOut as _L_LogOut,
  Luggage as _L_Luggage,
  Mail as _L_Mail,
  MailCheck as _L_MailCheck,
  Map as _L_Map,
  MapPin as _L_MapPin,
  MapPinned as _L_MapPinned,
  Maximize2 as _L_Maximize2,
  Megaphone as _L_Megaphone,
  Menu as _L_Menu,
  MessageCircle as _L_MessageCircle,
  MessageSquare as _L_MessageSquare,
  MessageSquareShare as _L_MessageSquareShare,
  MessageSquareText as _L_MessageSquareText,
  MessageSquareWarning as _L_MessageSquareWarning,
  MessagesSquare as _L_MessagesSquare,
  Mic as _L_Mic,
  MicOff as _L_MicOff,
  Microscope as _L_Microscope,
  Minimize2 as _L_Minimize2,
  Minus as _L_Minus,
  Monitor as _L_Monitor,
  MonitorSmartphone as _L_MonitorSmartphone,
  MonitorUp as _L_MonitorUp,
  Moon as _L_Moon,
  MoreHorizontal as _L_MoreHorizontal,
  MoreVertical as _L_MoreVertical,
  Move as _L_Move,
  Music as _L_Music,
  Music2 as _L_Music2,
  Navigation as _L_Navigation,
  Newspaper as _L_Newspaper,
  NotebookPen as _L_NotebookPen,
  Package as _L_Package,
  PackageCheck as _L_PackageCheck,
  PackageOpen as _L_PackageOpen,
  PackageX as _L_PackageX,
  Paintbrush as _L_Paintbrush,
  Palette as _L_Palette,
  PanelLeft as _L_PanelLeft,
  PanelLeftClose as _L_PanelLeftClose,
  PanelLeftOpen as _L_PanelLeftOpen,
  Paperclip as _L_Paperclip,
  PartyPopper as _L_PartyPopper,
  Pause as _L_Pause,
  PauseCircle as _L_PauseCircle,
  PenLine as _L_PenLine,
  PenTool as _L_PenTool,
  Pencil as _L_Pencil,
  Percent as _L_Percent,
  Phone as _L_Phone,
  PhoneCall as _L_PhoneCall,
  PhoneMissed as _L_PhoneMissed,
  PhoneOff as _L_PhoneOff,
  PiggyBank as _L_PiggyBank,
  Pill as _L_Pill,
  Pin as _L_Pin,
  PinOff as _L_PinOff,
  Pizza as _L_Pizza,
  Play as _L_Play,
  PlayCircle as _L_PlayCircle,
  Plug as _L_Plug,
  Plus as _L_Plus,
  PlusCircle as _L_PlusCircle,
  PlusSquare as _L_PlusSquare,
  Power as _L_Power,
  Presentation as _L_Presentation,
  Printer as _L_Printer,
  QrCode as _L_QrCode,
  Radio as _L_Radio,
  Receipt as _L_Receipt,
  ReceiptText as _L_ReceiptText,
  RefreshCw as _L_RefreshCw,
  Refrigerator as _L_Refrigerator,
  Repeat as _L_Repeat,
  Repeat2 as _L_Repeat2,
  Replace as _L_Replace,
  Reply as _L_Reply,
  Rocket as _L_Rocket,
  RotateCcw as _L_RotateCcw,
  RotateCw as _L_RotateCw,
  Route as _L_Route,
  Ruler as _L_Ruler,
  Salad as _L_Salad,
  Sandwich as _L_Sandwich,
  Save as _L_Save,
  Scale as _L_Scale,
  ScanBarcode as _L_ScanBarcode,
  ScanLine as _L_ScanLine,
  School as _L_School,
  Scissors as _L_Scissors,
  ScrollText as _L_ScrollText,
  Search as _L_Search,
  SearchX as _L_SearchX,
  Send as _L_Send,
  SendHorizontal as _L_SendHorizontal,
  Settings as _L_Settings,
  Settings2 as _L_Settings2,
  Share2 as _L_Share2,
  Shield as _L_Shield,
  ShieldAlert as _L_ShieldAlert,
  ShieldCheck as _L_ShieldCheck,
  ShieldOff as _L_ShieldOff,
  Shirt as _L_Shirt,
  ShoppingBag as _L_ShoppingBag,
  ShoppingBasket as _L_ShoppingBasket,
  ShoppingCart as _L_ShoppingCart,
  Siren as _L_Siren,
  Sliders as _L_Sliders,
  SlidersHorizontal as _L_SlidersHorizontal,
  Smartphone as _L_Smartphone,
  Smile as _L_Smile,
  SmilePlus as _L_SmilePlus,
  Snowflake as _L_Snowflake,
  Sofa as _L_Sofa,
  Soup as _L_Soup,
  Sparkles as _L_Sparkles,
  SprayCan as _L_SprayCan,
  Sprout as _L_Sprout,
  Square as _L_Square,
  SquarePen as _L_SquarePen,
  SquarePlus as _L_SquarePlus,
  Star as _L_Star,
  Stethoscope as _L_Stethoscope,
  StickyNote as _L_StickyNote,
  Store as _L_Store,
  Sun as _L_Sun,
  SunMoon as _L_SunMoon,
  Sunrise as _L_Sunrise,
  Sunset as _L_Sunset,
  SwitchCamera as _L_SwitchCamera,
  Syringe as _L_Syringe,
  Table as _L_Table,
  Tablet as _L_Tablet,
  Tag as _L_Tag,
  Target as _L_Target,
  TestTube as _L_TestTube,
  Thermometer as _L_Thermometer,
  ThumbsUp as _L_ThumbsUp,
  Ticket as _L_Ticket,
  TicketCheck as _L_TicketCheck,
  TicketX as _L_TicketX,
  Timer as _L_Timer,
  Tractor as _L_Tractor,
  Trash2 as _L_Trash2,
  Trees as _L_Trees,
  TrendingUp as _L_TrendingUp,
  TriangleAlert as _L_TriangleAlert,
  Trophy as _L_Trophy,
  Truck as _L_Truck,
  Tv as _L_Tv,
  Undo2 as _L_Undo2,
  Unlink2 as _L_Unlink2,
  Unlock as _L_Unlock,
  Upload as _L_Upload,
  User as _L_User,
  UserCheck as _L_UserCheck,
  UserMinus as _L_UserMinus,
  UserPlus as _L_UserPlus,
  UserRound as _L_UserRound,
  UserRoundPlus as _L_UserRoundPlus,
  UserSearch as _L_UserSearch,
  Users as _L_Users,
  UsersRound as _L_UsersRound,
  Utensils as _L_Utensils,
  UtensilsCrossed as _L_UtensilsCrossed,
  Video as _L_Video,
  VideoOff as _L_VideoOff,
  Volume2 as _L_Volume2,
  VolumeX as _L_VolumeX,
  Vote as _L_Vote,
  Wallet as _L_Wallet,
  WalletCards as _L_WalletCards,
  Wand2 as _L_Wand2,
  Warehouse as _L_Warehouse,
  WashingMachine as _L_WashingMachine,
  Waypoints as _L_Waypoints,
  Wheat as _L_Wheat,
  Wifi as _L_Wifi,
  WifiOff as _L_WifiOff,
  Wind as _L_Wind,
  Wrench as _L_Wrench,
  X as _L_X,
  XCircle as _L_XCircle,
  Youtube as _L_Youtube,
  Zap as _L_Zap,
  ZoomIn as _L_ZoomIn,
  ZoomOut as _L_ZoomOut,
} from "lucide-react";
import {
  ArrowDown as _P_ArrowDown,
  ArrowLeft as _P_ArrowLeft,
  ArrowRight as _P_ArrowRight,
  ArrowUp as _P_ArrowUp,
  ArrowsClockwise as _P_ArrowsClockwise,
  Bank as _P_Bank,
  Bell as _P_Bell,
  BellSlash as _P_BellSlash,
  Bicycle as _P_Bicycle,
  BookOpen as _P_BookOpen,
  BookmarkSimple as _P_BookmarkSimple,
  Briefcase as _P_Briefcase,
  Buildings as _P_Buildings,
  Calendar as _P_Calendar,
  Camera as _P_Camera,
  Car as _P_Car,
  CaretDown as _P_CaretDown,
  CaretLeft as _P_CaretLeft,
  CaretRight as _P_CaretRight,
  CaretUp as _P_CaretUp,
  ChatCircle as _P_ChatCircle,
  Check as _P_Check,
  CheckCircle as _P_CheckCircle,
  Clock as _P_Clock,
  Compass as _P_Compass,
  Copy as _P_Copy,
  CreditCard as _P_CreditCard,
  DeviceMobile as _P_DeviceMobile,
  DotsThree as _P_DotsThree,
  DownloadSimple as _P_DownloadSimple,
  Drop as _P_Drop,
  Envelope as _P_Envelope,
  Eye as _P_Eye,
  EyeSlash as _P_EyeSlash,
  FileText as _P_FileText,
  Flame as _P_Flame,
  FloppyDisk as _P_FloppyDisk,
  ForkKnife as _P_ForkKnife,
  Funnel as _P_Funnel,
  GasPump as _P_GasPump,
  Gear as _P_Gear,
  Gift as _P_Gift,
  Globe as _P_Globe,
  GraduationCap as _P_GraduationCap,
  Hammer as _P_Hammer,
  HandHeart as _P_HandHeart,
  Heart as _P_Heart,
  House as _P_House,
  Info as _P_Info,
  Key as _P_Key,
  Lightning as _P_Lightning,
  List as _P_List,
  ListBullets as _P_ListBullets,
  Lock as _P_Lock,
  MagnifyingGlass as _P_MagnifyingGlass,
  MapPin as _P_MapPin,
  Megaphone as _P_Megaphone,
  Microphone as _P_Microphone,
  MicrophoneSlash as _P_MicrophoneSlash,
  Minus as _P_Minus,
  Money as _P_Money,
  Moon as _P_Moon,
  NavigationArrow as _P_NavigationArrow,
  Package as _P_Package,
  Path as _P_Path,
  Pause as _P_Pause,
  PencilSimple as _P_PencilSimple,
  Phone as _P_Phone,
  PhoneCall as _P_PhoneCall,
  PhoneSlash as _P_PhoneSlash,
  Pill as _P_Pill,
  Play as _P_Play,
  Plus as _P_Plus,
  Printer as _P_Printer,
  QrCode as _P_QrCode,
  Receipt as _P_Receipt,
  ShareNetwork as _P_ShareNetwork,
  Shield as _P_Shield,
  ShieldCheck as _P_ShieldCheck,
  ShoppingBag as _P_ShoppingBag,
  SignOut as _P_SignOut,
  SlidersHorizontal as _P_SlidersHorizontal,
  Sparkle as _P_Sparkle,
  SpeakerHigh as _P_SpeakerHigh,
  SpeakerSlash as _P_SpeakerSlash,
  SquaresFour as _P_SquaresFour,
  Star as _P_Star,
  Stethoscope as _P_Stethoscope,
  Storefront as _P_Storefront,
  Sun as _P_Sun,
  Tag as _P_Tag,
  Television as _P_Television,
  Ticket as _P_Ticket,
  Trash as _P_Trash,
  Truck as _P_Truck,
  UploadSimple as _P_UploadSimple,
  User as _P_User,
  Users as _P_Users,
  VideoCamera as _P_VideoCamera,
  VideoCameraSlash as _P_VideoCameraSlash,
  Wallet as _P_Wallet,
  Warning as _P_Warning,
  WarningCircle as _P_WarningCircle,
  WifiHigh as _P_WifiHigh,
  WifiSlash as _P_WifiSlash,
  Wrench as _P_Wrench,
  X as _P_X,
  XCircle as _P_XCircle,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { UiToolkitContext } from "./ui-icons.js";

export type { LucideIcon, LucideProps } from "lucide-react";
export { createLucideIcon } from "lucide-react";

function wrapIcon(LucideComp: LucideIcon, PhosphorComp?: PhosphorIcon): LucideIcon {
  const Wrapped = forwardRef<SVGSVGElement, LucideProps>(function UiToolkitIcon(props, ref) {
    const { config } = useContext(UiToolkitContext);
    if (!config.enabled) {
      return <LucideComp ref={ref} {...props} />;
    }
    if (PhosphorComp && config.icons.library === "phosphor") {
      const numericSize = typeof props.size === "number" ? props.size : undefined;
      return (
        <PhosphorComp
          ref={ref}
          size={numericSize}
          weight={config.icons.phosphorWeight}
          color={props.color}
          className={props.className}
          style={props.style}
          aria-hidden={props["aria-hidden"] as boolean | "true" | "false" | undefined}
          aria-label={props["aria-label"]}
        />
      );
    }
    const filled = config.icons.shape === "filled";
    return (
      <LucideComp
        ref={ref}
        {...props}
        strokeWidth={config.icons.strokeWidth}
        fill={filled ? (props.fill ?? "currentColor") : props.fill}
        fillOpacity={filled ? (props.fillOpacity ?? 0.16) : props.fillOpacity}
      />
    );
  });
  return Wrapped as unknown as LucideIcon;
}

export const Accessibility = wrapIcon(_L_Accessibility);
export const Activity = wrapIcon(_L_Activity);
export const AlertCircle = wrapIcon(_L_AlertCircle, _P_WarningCircle);
export const AlertTriangle = wrapIcon(_L_AlertTriangle, _P_Warning);
export const AlignLeft = wrapIcon(_L_AlignLeft);
export const Ambulance = wrapIcon(_L_Ambulance);
export const Archive = wrapIcon(_L_Archive);
export const ArchiveRestore = wrapIcon(_L_ArchiveRestore);
export const Armchair = wrapIcon(_L_Armchair);
export const ArrowDown = wrapIcon(_L_ArrowDown, _P_ArrowDown);
export const ArrowDownLeft = wrapIcon(_L_ArrowDownLeft);
export const ArrowDownToLine = wrapIcon(_L_ArrowDownToLine);
export const ArrowLeft = wrapIcon(_L_ArrowLeft, _P_ArrowLeft);
export const ArrowLeftRight = wrapIcon(_L_ArrowLeftRight);
export const ArrowRight = wrapIcon(_L_ArrowRight, _P_ArrowRight);
export const ArrowRightLeft = wrapIcon(_L_ArrowRightLeft);
export const ArrowRightToLine = wrapIcon(_L_ArrowRightToLine);
export const ArrowUp = wrapIcon(_L_ArrowUp, _P_ArrowUp);
export const ArrowUpDown = wrapIcon(_L_ArrowUpDown);
export const ArrowUpRight = wrapIcon(_L_ArrowUpRight);
export const AtSign = wrapIcon(_L_AtSign);
export const AudioLines = wrapIcon(_L_AudioLines);
export const Award = wrapIcon(_L_Award);
export const Baby = wrapIcon(_L_Baby);
export const Backpack = wrapIcon(_L_Backpack);
export const BadgeCheck = wrapIcon(_L_BadgeCheck);
export const BadgeDollarSign = wrapIcon(_L_BadgeDollarSign);
export const BadgePercent = wrapIcon(_L_BadgePercent);
export const Ban = wrapIcon(_L_Ban);
export const Bandage = wrapIcon(_L_Bandage);
export const Banknote = wrapIcon(_L_Banknote, _P_Money);
export const BarChart3 = wrapIcon(_L_BarChart3);
export const Barcode = wrapIcon(_L_Barcode);
export const Bed = wrapIcon(_L_Bed);
export const BedDouble = wrapIcon(_L_BedDouble);
export const Beef = wrapIcon(_L_Beef);
export const Bell = wrapIcon(_L_Bell, _P_Bell);
export const BellOff = wrapIcon(_L_BellOff, _P_BellSlash);
export const BellPlus = wrapIcon(_L_BellPlus);
export const BellRing = wrapIcon(_L_BellRing);
export const Bike = wrapIcon(_L_Bike, _P_Bicycle);
export const BookOpen = wrapIcon(_L_BookOpen, _P_BookOpen);
export const BookOpenText = wrapIcon(_L_BookOpenText, _P_BookOpen);
export const BookUser = wrapIcon(_L_BookUser);
export const Bookmark = wrapIcon(_L_Bookmark, _P_BookmarkSimple);
export const BookmarkPlus = wrapIcon(_L_BookmarkPlus);
export const Bot = wrapIcon(_L_Bot);
export const Box = wrapIcon(_L_Box);
export const Boxes = wrapIcon(_L_Boxes);
export const Briefcase = wrapIcon(_L_Briefcase, _P_Briefcase);
export const BriefcaseBusiness = wrapIcon(_L_BriefcaseBusiness, _P_Briefcase);
export const Bug = wrapIcon(_L_Bug);
export const Building = wrapIcon(_L_Building);
export const Building2 = wrapIcon(_L_Building2, _P_Buildings);
export const Bus = wrapIcon(_L_Bus);
export const Cake = wrapIcon(_L_Cake);
export const CakeSlice = wrapIcon(_L_CakeSlice);
export const Calculator = wrapIcon(_L_Calculator);
export const Calendar = wrapIcon(_L_Calendar, _P_Calendar);
export const CalendarCheck = wrapIcon(_L_CalendarCheck);
export const CalendarCheck2 = wrapIcon(_L_CalendarCheck2);
export const CalendarClock = wrapIcon(_L_CalendarClock);
export const CalendarDays = wrapIcon(_L_CalendarDays, _P_Calendar);
export const CalendarPlus = wrapIcon(_L_CalendarPlus);
export const Camera = wrapIcon(_L_Camera, _P_Camera);
export const Car = wrapIcon(_L_Car, _P_Car);
export const CarFront = wrapIcon(_L_CarFront, _P_Car);
export const CarTaxiFront = wrapIcon(_L_CarTaxiFront);
export const Check = wrapIcon(_L_Check, _P_Check);
export const CheckCheck = wrapIcon(_L_CheckCheck);
export const CheckCircle2 = wrapIcon(_L_CheckCircle2, _P_CheckCircle);
export const ChefHat = wrapIcon(_L_ChefHat);
export const ChevronDown = wrapIcon(_L_ChevronDown, _P_CaretDown);
export const ChevronLeft = wrapIcon(_L_ChevronLeft, _P_CaretLeft);
export const ChevronRight = wrapIcon(_L_ChevronRight, _P_CaretRight);
export const ChevronUp = wrapIcon(_L_ChevronUp, _P_CaretUp);
export const ChevronsRight = wrapIcon(_L_ChevronsRight);
export const ChevronsUpDown = wrapIcon(_L_ChevronsUpDown);
export const Church = wrapIcon(_L_Church);
export const Circle = wrapIcon(_L_Circle);
export const CircleAlert = wrapIcon(_L_CircleAlert, _P_WarningCircle);
export const CircleCheck = wrapIcon(_L_CircleCheck, _P_CheckCircle);
export const CircleCheckBig = wrapIcon(_L_CircleCheckBig, _P_CheckCircle);
export const CircleDot = wrapIcon(_L_CircleDot);
export const CircleHelp = wrapIcon(_L_CircleHelp);
export const CirclePlus = wrapIcon(_L_CirclePlus);
export const CircleUserRound = wrapIcon(_L_CircleUserRound);
export const Citrus = wrapIcon(_L_Citrus);
export const Clapperboard = wrapIcon(_L_Clapperboard);
export const ClipboardCheck = wrapIcon(_L_ClipboardCheck);
export const ClipboardList = wrapIcon(_L_ClipboardList);
export const ClipboardPaste = wrapIcon(_L_ClipboardPaste);
export const Clock = wrapIcon(_L_Clock, _P_Clock);
export const Clock3 = wrapIcon(_L_Clock3, _P_Clock);
export const CloudOff = wrapIcon(_L_CloudOff);
export const Code2 = wrapIcon(_L_Code2);
export const Coffee = wrapIcon(_L_Coffee);
export const Coins = wrapIcon(_L_Coins);
export const Columns2 = wrapIcon(_L_Columns2);
export const Compass = wrapIcon(_L_Compass, _P_Compass);
export const Contact = wrapIcon(_L_Contact);
export const Contrast = wrapIcon(_L_Contrast);
export const Cookie = wrapIcon(_L_Cookie);
export const CookingPot = wrapIcon(_L_CookingPot);
export const Copy = wrapIcon(_L_Copy, _P_Copy);
export const CornerDownLeft = wrapIcon(_L_CornerDownLeft);
export const CreditCard = wrapIcon(_L_CreditCard, _P_CreditCard);
export const Croissant = wrapIcon(_L_Croissant);
export const Crosshair = wrapIcon(_L_Crosshair);
export const Crown = wrapIcon(_L_Crown);
export const CupSoda = wrapIcon(_L_CupSoda);
export const Delete = wrapIcon(_L_Delete);
export const DollarSign = wrapIcon(_L_DollarSign);
export const DoorClosed = wrapIcon(_L_DoorClosed);
export const DoorOpen = wrapIcon(_L_DoorOpen);
export const Download = wrapIcon(_L_Download, _P_DownloadSimple);
export const Droplet = wrapIcon(_L_Droplet, _P_Drop);
export const Droplets = wrapIcon(_L_Droplets, _P_Drop);
export const Drumstick = wrapIcon(_L_Drumstick);
export const Dumbbell = wrapIcon(_L_Dumbbell);
export const Edit3 = wrapIcon(_L_Edit3);
export const EggFried = wrapIcon(_L_EggFried);
export const Ellipsis = wrapIcon(_L_Ellipsis, _P_DotsThree);
export const Eraser = wrapIcon(_L_Eraser);
export const Expand = wrapIcon(_L_Expand);
export const ExternalLink = wrapIcon(_L_ExternalLink);
export const Eye = wrapIcon(_L_Eye, _P_Eye);
export const EyeOff = wrapIcon(_L_EyeOff, _P_EyeSlash);
export const Facebook = wrapIcon(_L_Facebook);
export const FileCheck = wrapIcon(_L_FileCheck);
export const FileCheck2 = wrapIcon(_L_FileCheck2);
export const FileCode = wrapIcon(_L_FileCode);
export const FileDown = wrapIcon(_L_FileDown);
export const FileEdit = wrapIcon(_L_FileEdit);
export const FileHeart = wrapIcon(_L_FileHeart);
export const FilePen = wrapIcon(_L_FilePen);
export const FilePlus2 = wrapIcon(_L_FilePlus2);
export const FileSignature = wrapIcon(_L_FileSignature);
export const FileText = wrapIcon(_L_FileText, _P_FileText);
export const FileUp = wrapIcon(_L_FileUp);
export const Film = wrapIcon(_L_Film);
export const Filter = wrapIcon(_L_Filter, _P_Funnel);
export const Fingerprint = wrapIcon(_L_Fingerprint);
export const Fish = wrapIcon(_L_Fish);
export const Flag = wrapIcon(_L_Flag);
export const Flame = wrapIcon(_L_Flame, _P_Flame);
export const FlaskConical = wrapIcon(_L_FlaskConical);
export const Flower2 = wrapIcon(_L_Flower2);
export const FolderArchive = wrapIcon(_L_FolderArchive);
export const FolderHeart = wrapIcon(_L_FolderHeart);
export const FolderKanban = wrapIcon(_L_FolderKanban);
export const FolderLock = wrapIcon(_L_FolderLock);
export const FolderOpen = wrapIcon(_L_FolderOpen);
export const Footprints = wrapIcon(_L_Footprints);
export const Fuel = wrapIcon(_L_Fuel, _P_GasPump);
export const Gauge = wrapIcon(_L_Gauge);
export const Gavel = wrapIcon(_L_Gavel);
export const Gem = wrapIcon(_L_Gem);
export const Gift = wrapIcon(_L_Gift, _P_Gift);
export const GitBranch = wrapIcon(_L_GitBranch);
export const GitCompare = wrapIcon(_L_GitCompare);
export const GitFork = wrapIcon(_L_GitFork);
export const Globe = wrapIcon(_L_Globe, _P_Globe);
export const Globe2 = wrapIcon(_L_Globe2);
export const GraduationCap = wrapIcon(_L_GraduationCap, _P_GraduationCap);
export const Grid2X2 = wrapIcon(_L_Grid2X2);
export const Grid3x3 = wrapIcon(_L_Grid3x3);
export const Hammer = wrapIcon(_L_Hammer, _P_Hammer);
export const Hand = wrapIcon(_L_Hand);
export const HandCoins = wrapIcon(_L_HandCoins);
export const HandHeart = wrapIcon(_L_HandHeart, _P_HandHeart);
export const HandHelping = wrapIcon(_L_HandHelping);
export const Handshake = wrapIcon(_L_Handshake);
export const HardDrive = wrapIcon(_L_HardDrive);
export const HardHat = wrapIcon(_L_HardHat);
export const Hash = wrapIcon(_L_Hash);
export const Headphones = wrapIcon(_L_Headphones);
export const Headset = wrapIcon(_L_Headset);
export const Heart = wrapIcon(_L_Heart, _P_Heart);
export const HeartHandshake = wrapIcon(_L_HeartHandshake);
export const HeartPulse = wrapIcon(_L_HeartPulse);
export const HelpCircle = wrapIcon(_L_HelpCircle);
export const History = wrapIcon(_L_History);
export const Home = wrapIcon(_L_Home, _P_House);
export const Hospital = wrapIcon(_L_Hospital);
export const Hourglass = wrapIcon(_L_Hourglass);
export const House = wrapIcon(_L_House, _P_House);
export const IceCreamCone = wrapIcon(_L_IceCreamCone);
export const IdCard = wrapIcon(_L_IdCard);
export const Image = wrapIcon(_L_Image);
export const ImageIcon = wrapIcon(_L_ImageIcon);
export const ImageOff = wrapIcon(_L_ImageOff);
export const ImagePlus = wrapIcon(_L_ImagePlus);
export const Images = wrapIcon(_L_Images);
export const Inbox = wrapIcon(_L_Inbox);
export const Infinity = wrapIcon(_L_Infinity);
export const Info = wrapIcon(_L_Info, _P_Info);
export const Instagram = wrapIcon(_L_Instagram);
export const Key = wrapIcon(_L_Key, _P_Key);
export const KeyRound = wrapIcon(_L_KeyRound, _P_Key);
export const Keyboard = wrapIcon(_L_Keyboard);
export const Landmark = wrapIcon(_L_Landmark, _P_Bank);
export const Languages = wrapIcon(_L_Languages);
export const Laptop = wrapIcon(_L_Laptop);
export const Layers = wrapIcon(_L_Layers);
export const LayoutDashboard = wrapIcon(_L_LayoutDashboard);
export const LayoutGrid = wrapIcon(_L_LayoutGrid, _P_SquaresFour);
export const LayoutList = wrapIcon(_L_LayoutList);
export const Leaf = wrapIcon(_L_Leaf);
export const Library = wrapIcon(_L_Library);
export const LifeBuoy = wrapIcon(_L_LifeBuoy);
export const Lightbulb = wrapIcon(_L_Lightbulb);
export const Link2 = wrapIcon(_L_Link2);
export const List = wrapIcon(_L_List, _P_ListBullets);
export const ListChecks = wrapIcon(_L_ListChecks);
export const ListFilter = wrapIcon(_L_ListFilter);
export const ListVideo = wrapIcon(_L_ListVideo);
export const Loader2 = wrapIcon(_L_Loader2);
export const LoaderCircle = wrapIcon(_L_LoaderCircle);
export const LocateFixed = wrapIcon(_L_LocateFixed);
export const Lock = wrapIcon(_L_Lock, _P_Lock);
export const LockKeyhole = wrapIcon(_L_LockKeyhole);
export const LogOut = wrapIcon(_L_LogOut, _P_SignOut);
export const Luggage = wrapIcon(_L_Luggage);
export const Mail = wrapIcon(_L_Mail, _P_Envelope);
export const MailCheck = wrapIcon(_L_MailCheck);
export const Map = wrapIcon(_L_Map);
export const MapPin = wrapIcon(_L_MapPin, _P_MapPin);
export const MapPinned = wrapIcon(_L_MapPinned);
export const Maximize2 = wrapIcon(_L_Maximize2);
export const Megaphone = wrapIcon(_L_Megaphone, _P_Megaphone);
export const Menu = wrapIcon(_L_Menu, _P_List);
export const MessageCircle = wrapIcon(_L_MessageCircle, _P_ChatCircle);
export const MessageSquare = wrapIcon(_L_MessageSquare, _P_ChatCircle);
export const MessageSquareShare = wrapIcon(_L_MessageSquareShare);
export const MessageSquareText = wrapIcon(_L_MessageSquareText);
export const MessageSquareWarning = wrapIcon(_L_MessageSquareWarning);
export const MessagesSquare = wrapIcon(_L_MessagesSquare);
export const Mic = wrapIcon(_L_Mic, _P_Microphone);
export const MicOff = wrapIcon(_L_MicOff, _P_MicrophoneSlash);
export const Microscope = wrapIcon(_L_Microscope);
export const Minimize2 = wrapIcon(_L_Minimize2);
export const Minus = wrapIcon(_L_Minus, _P_Minus);
export const Monitor = wrapIcon(_L_Monitor);
export const MonitorSmartphone = wrapIcon(_L_MonitorSmartphone);
export const MonitorUp = wrapIcon(_L_MonitorUp);
export const Moon = wrapIcon(_L_Moon, _P_Moon);
export const MoreHorizontal = wrapIcon(_L_MoreHorizontal, _P_DotsThree);
export const MoreVertical = wrapIcon(_L_MoreVertical);
export const Move = wrapIcon(_L_Move);
export const Music = wrapIcon(_L_Music);
export const Music2 = wrapIcon(_L_Music2);
export const Navigation = wrapIcon(_L_Navigation, _P_NavigationArrow);
export const Newspaper = wrapIcon(_L_Newspaper);
export const NotebookPen = wrapIcon(_L_NotebookPen);
export const Package = wrapIcon(_L_Package, _P_Package);
export const PackageCheck = wrapIcon(_L_PackageCheck);
export const PackageOpen = wrapIcon(_L_PackageOpen);
export const PackageX = wrapIcon(_L_PackageX);
export const Paintbrush = wrapIcon(_L_Paintbrush);
export const Palette = wrapIcon(_L_Palette);
export const PanelLeft = wrapIcon(_L_PanelLeft);
export const PanelLeftClose = wrapIcon(_L_PanelLeftClose);
export const PanelLeftOpen = wrapIcon(_L_PanelLeftOpen);
export const Paperclip = wrapIcon(_L_Paperclip);
export const PartyPopper = wrapIcon(_L_PartyPopper);
export const Pause = wrapIcon(_L_Pause, _P_Pause);
export const PauseCircle = wrapIcon(_L_PauseCircle);
export const PenLine = wrapIcon(_L_PenLine, _P_PencilSimple);
export const PenTool = wrapIcon(_L_PenTool);
export const Pencil = wrapIcon(_L_Pencil, _P_PencilSimple);
export const Percent = wrapIcon(_L_Percent);
export const Phone = wrapIcon(_L_Phone, _P_Phone);
export const PhoneCall = wrapIcon(_L_PhoneCall, _P_PhoneCall);
export const PhoneMissed = wrapIcon(_L_PhoneMissed);
export const PhoneOff = wrapIcon(_L_PhoneOff, _P_PhoneSlash);
export const PiggyBank = wrapIcon(_L_PiggyBank);
export const Pill = wrapIcon(_L_Pill, _P_Pill);
export const Pin = wrapIcon(_L_Pin);
export const PinOff = wrapIcon(_L_PinOff);
export const Pizza = wrapIcon(_L_Pizza);
export const Play = wrapIcon(_L_Play, _P_Play);
export const PlayCircle = wrapIcon(_L_PlayCircle);
export const Plug = wrapIcon(_L_Plug);
export const Plus = wrapIcon(_L_Plus, _P_Plus);
export const PlusCircle = wrapIcon(_L_PlusCircle);
export const PlusSquare = wrapIcon(_L_PlusSquare);
export const Power = wrapIcon(_L_Power);
export const Presentation = wrapIcon(_L_Presentation);
export const Printer = wrapIcon(_L_Printer, _P_Printer);
export const QrCode = wrapIcon(_L_QrCode, _P_QrCode);
export const Radio = wrapIcon(_L_Radio);
export const Receipt = wrapIcon(_L_Receipt, _P_Receipt);
export const ReceiptText = wrapIcon(_L_ReceiptText, _P_Receipt);
export const RefreshCw = wrapIcon(_L_RefreshCw, _P_ArrowsClockwise);
export const Refrigerator = wrapIcon(_L_Refrigerator);
export const Repeat = wrapIcon(_L_Repeat);
export const Repeat2 = wrapIcon(_L_Repeat2);
export const Replace = wrapIcon(_L_Replace);
export const Reply = wrapIcon(_L_Reply);
export const Rocket = wrapIcon(_L_Rocket);
export const RotateCcw = wrapIcon(_L_RotateCcw);
export const RotateCw = wrapIcon(_L_RotateCw, _P_ArrowsClockwise);
export const Route = wrapIcon(_L_Route, _P_Path);
export const Ruler = wrapIcon(_L_Ruler);
export const Salad = wrapIcon(_L_Salad);
export const Sandwich = wrapIcon(_L_Sandwich);
export const Save = wrapIcon(_L_Save, _P_FloppyDisk);
export const Scale = wrapIcon(_L_Scale);
export const ScanBarcode = wrapIcon(_L_ScanBarcode);
export const ScanLine = wrapIcon(_L_ScanLine);
export const School = wrapIcon(_L_School);
export const Scissors = wrapIcon(_L_Scissors);
export const ScrollText = wrapIcon(_L_ScrollText);
export const Search = wrapIcon(_L_Search, _P_MagnifyingGlass);
export const SearchX = wrapIcon(_L_SearchX);
export const Send = wrapIcon(_L_Send);
export const SendHorizontal = wrapIcon(_L_SendHorizontal);
export const Settings = wrapIcon(_L_Settings, _P_Gear);
export const Settings2 = wrapIcon(_L_Settings2, _P_SlidersHorizontal);
export const Share2 = wrapIcon(_L_Share2, _P_ShareNetwork);
export const Shield = wrapIcon(_L_Shield, _P_Shield);
export const ShieldAlert = wrapIcon(_L_ShieldAlert);
export const ShieldCheck = wrapIcon(_L_ShieldCheck, _P_ShieldCheck);
export const ShieldOff = wrapIcon(_L_ShieldOff);
export const Shirt = wrapIcon(_L_Shirt);
export const ShoppingBag = wrapIcon(_L_ShoppingBag, _P_ShoppingBag);
export const ShoppingBasket = wrapIcon(_L_ShoppingBasket);
export const ShoppingCart = wrapIcon(_L_ShoppingCart, _P_ShoppingBag);
export const Siren = wrapIcon(_L_Siren);
export const Sliders = wrapIcon(_L_Sliders);
export const SlidersHorizontal = wrapIcon(_L_SlidersHorizontal, _P_SlidersHorizontal);
export const Smartphone = wrapIcon(_L_Smartphone, _P_DeviceMobile);
export const Smile = wrapIcon(_L_Smile);
export const SmilePlus = wrapIcon(_L_SmilePlus);
export const Snowflake = wrapIcon(_L_Snowflake);
export const Sofa = wrapIcon(_L_Sofa);
export const Soup = wrapIcon(_L_Soup);
export const Sparkles = wrapIcon(_L_Sparkles, _P_Sparkle);
export const SprayCan = wrapIcon(_L_SprayCan);
export const Sprout = wrapIcon(_L_Sprout);
export const Square = wrapIcon(_L_Square);
export const SquarePen = wrapIcon(_L_SquarePen);
export const SquarePlus = wrapIcon(_L_SquarePlus);
export const Star = wrapIcon(_L_Star, _P_Star);
export const Stethoscope = wrapIcon(_L_Stethoscope, _P_Stethoscope);
export const StickyNote = wrapIcon(_L_StickyNote);
export const Store = wrapIcon(_L_Store, _P_Storefront);
export const Sun = wrapIcon(_L_Sun, _P_Sun);
export const SunMoon = wrapIcon(_L_SunMoon);
export const Sunrise = wrapIcon(_L_Sunrise);
export const Sunset = wrapIcon(_L_Sunset);
export const SwitchCamera = wrapIcon(_L_SwitchCamera);
export const Syringe = wrapIcon(_L_Syringe);
export const Table = wrapIcon(_L_Table);
export const Tablet = wrapIcon(_L_Tablet);
export const Tag = wrapIcon(_L_Tag, _P_Tag);
export const Target = wrapIcon(_L_Target);
export const TestTube = wrapIcon(_L_TestTube);
export const Thermometer = wrapIcon(_L_Thermometer);
export const ThumbsUp = wrapIcon(_L_ThumbsUp);
export const Ticket = wrapIcon(_L_Ticket, _P_Ticket);
export const TicketCheck = wrapIcon(_L_TicketCheck);
export const TicketX = wrapIcon(_L_TicketX);
export const Timer = wrapIcon(_L_Timer);
export const Tractor = wrapIcon(_L_Tractor);
export const Trash2 = wrapIcon(_L_Trash2, _P_Trash);
export const Trees = wrapIcon(_L_Trees);
export const TrendingUp = wrapIcon(_L_TrendingUp);
export const TriangleAlert = wrapIcon(_L_TriangleAlert, _P_Warning);
export const Trophy = wrapIcon(_L_Trophy);
export const Truck = wrapIcon(_L_Truck, _P_Truck);
export const Tv = wrapIcon(_L_Tv, _P_Television);
export const Undo2 = wrapIcon(_L_Undo2);
export const Unlink2 = wrapIcon(_L_Unlink2);
export const Unlock = wrapIcon(_L_Unlock);
export const Upload = wrapIcon(_L_Upload, _P_UploadSimple);
export const User = wrapIcon(_L_User, _P_User);
export const UserCheck = wrapIcon(_L_UserCheck);
export const UserMinus = wrapIcon(_L_UserMinus);
export const UserPlus = wrapIcon(_L_UserPlus);
export const UserRound = wrapIcon(_L_UserRound, _P_User);
export const UserRoundPlus = wrapIcon(_L_UserRoundPlus);
export const UserSearch = wrapIcon(_L_UserSearch);
export const Users = wrapIcon(_L_Users, _P_Users);
export const UsersRound = wrapIcon(_L_UsersRound, _P_Users);
export const Utensils = wrapIcon(_L_Utensils, _P_ForkKnife);
export const UtensilsCrossed = wrapIcon(_L_UtensilsCrossed, _P_ForkKnife);
export const Video = wrapIcon(_L_Video, _P_VideoCamera);
export const VideoOff = wrapIcon(_L_VideoOff, _P_VideoCameraSlash);
export const Volume2 = wrapIcon(_L_Volume2, _P_SpeakerHigh);
export const VolumeX = wrapIcon(_L_VolumeX, _P_SpeakerSlash);
export const Vote = wrapIcon(_L_Vote);
export const Wallet = wrapIcon(_L_Wallet, _P_Wallet);
export const WalletCards = wrapIcon(_L_WalletCards, _P_Wallet);
export const Wand2 = wrapIcon(_L_Wand2);
export const Warehouse = wrapIcon(_L_Warehouse);
export const WashingMachine = wrapIcon(_L_WashingMachine);
export const Waypoints = wrapIcon(_L_Waypoints);
export const Wheat = wrapIcon(_L_Wheat);
export const Wifi = wrapIcon(_L_Wifi, _P_WifiHigh);
export const WifiOff = wrapIcon(_L_WifiOff, _P_WifiSlash);
export const Wind = wrapIcon(_L_Wind);
export const Wrench = wrapIcon(_L_Wrench, _P_Wrench);
export const X = wrapIcon(_L_X, _P_X);
export const XCircle = wrapIcon(_L_XCircle, _P_XCircle);
export const Youtube = wrapIcon(_L_Youtube);
export const Zap = wrapIcon(_L_Zap, _P_Lightning);
export const ZoomIn = wrapIcon(_L_ZoomIn);
export const ZoomOut = wrapIcon(_L_ZoomOut);
