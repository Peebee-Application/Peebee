"use client";
import { smsReportStatus, smsRecordedCost } from "../../lib/sms-report";

import { DatePicker } from "@peebee/shared/date-time-picker";
import { ExistingDigitalPurchases } from "../../components/store/ExistingDigitalPurchases";
import { LearningCreatorLink } from "@peebee/shared/learning-creator-link";
import { SectionContentEditor } from "../../components/SectionContentEditor";
import { type PlanInfo } from "../../components/store/PlanLadder";
import { StoreUpgrade } from "../../components/store/StoreUpgrade";
import { CatalogView } from "../../components/store/CatalogView";
import { BigRow, CornerBadge, HubTile, PageHeader, Seg, StoreGlow, card, fieldCls, ghostBtn, goldBtn, labelCls } from "../../components/store/StoreUI";
import { Select } from "@peebee/shared/select";
import type {
  MarketplaceSettings,
  StoreCollection,
  StoreCustomerLoyalty,
  StoreDiscount,
  StoreDraftOrder,
  StoreEliteAnalytics,
  StoreOutletInventoryRow,
  StorePosSale,
  StoreStockTransfer,
  StoreSupplier,
  StorePurchaseOrder,
  StorePurchaseOrderItem,
  StoreBundle,
  StoreBundleItem,
  StoreWinbackCampaign,
  StorefrontSection,
  StoreSmsLog,
  StoreDigitalProduct,
  StoreDigitalFulfillment,
  StoreLmsCourse,
  StoreLmsEnrollment,
} from "@peebee/shared";
import {
  AlertCircle,
  ArrowUp,
  ArrowDown,
  EyeOff,
  MessageSquare,
  GraduationCap,
  Download,
  BookOpen,
  Award,
  FileCode,
  Key,
  PlayCircle,
  Video,
  BarChart3,
  Briefcase,
  Building2,
  Camera,
  Check,
  ChevronRight,
  Crown,
  Eye,
  FileText,
  Flame,
  Gift,
  Globe,
  Heart,
  Layers,
  LayoutGrid,
  Megaphone,
  Package,
  Palette,
  Plus,
  Radio,
  Search,
  Send,
  Share2,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Store as StoreIcon,
  Tag,
  Trash2,
  TrendingUp,
  Truck,
  Tv,
  Users,
  X,
  Zap,
  Loader2,
  ArrowRight,
  BadgeCheck,
  ExternalLink,
  Info,
  Leaf,
  Link2,
  Lock,
  MessageCircle,
  Music2,
  Smartphone,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { DEFAULT_PRODUCT_VARIATIONS, resolveProductVariations, type ProductVariationSettings } from "@peebee/shared";
import { EMPTY_EDITOR, VariationEditor, editorFromProduct, editorPayload, variantSummary, variationProblem, type EditorState } from "../../components/store/VariationEditor";
import { BottomSheet } from "../../components/store/BottomSheet";
import { StoreSettings } from "../../components/store/StoreSettings";
import { useAuth } from "../../lib/auth-context";

interface ProStore {
  permissions?: Record<string, boolean>;
  id: string;
  merchant_id: string;
  name: string;
  slug: string;
  category: "groceries" | "stores";
  sub_category?: string;
  description: string | null;
  announcement?: string | null;
  logo_url: string | null;
  banner_url: string | null;
  phone: string | null;
  whatsapp_number?: string | null;
  address?: string | null;
  min_order_amount?: number;
  pro_tier?: string;
  elite_tier?: number;
  plan?: PlanInfo;
  custom_domain?: string | null;
  domain_verified?: number;
  domain_verify_token?: string | null;
  theme_layout?: "grid" | "editorial" | "compact";
  theme_accent?: "gold" | "ink" | "cream";
  hero_headline?: string | null;
  hero_subheadline?: string | null;
  hero_cta_text?: string | null;
  seo_title?: string | null;
  seo_description?: string | null;
  meta_pixel_id?: string | null;
  tiktok_pixel_id?: string | null;
  loyalty_enabled?: number;
  loyalty_cashback_percent?: number;
  b2b_wholesale_enabled?: number;
  b2b_min_order_amount?: number;
  is_live?: number;
  live_channel_title?: string | null;
  live_stream_url?: string | null;
  live_viewer_count?: number;
  is_open?: number | null;
  delivery_enabled?: number | null;
  pickup_enabled?: number | null;
  status: "active" | "inactive";
  created_at: string;
}

interface ProductVariant {
  id?: string;
  title: string;
  values?: string[];
  price: number;
  compare_at_price?: number;
  sku?: string;
  inventory_quantity?: number;
}

interface StoreProduct {
  id: string;
  store_id: string;
  title: string;
  description: string | null;
  price: number;
  compare_at_price: number | null;
  cost_price?: number | null;
  inventory_quantity: number;
  category_name?: string | null;
  badge?: string | null;
  image_url: string | null;
  video_url: string | null;
  has_variants?: number | boolean;
  variants?: ProductVariant[];
  options?: Array<{ key: string; name: string; values: Array<{ value: string; hex?: string }> }>;
  status: string;
}

interface LiveChat {
  id: string;
  user_name: string;
  message: string;
  is_merchant_pinned: boolean;
  created_at: string;
}

interface AdCampaign {
  id: string;
  platform: "whatsapp" | "meta" | "tiktok";
  headline: string;
  daily_budget_ugx: number;
  duration_days: number;
  status: string;
  impressions: number;
  clicks: number;
  created_at: string;
}

const ugx = (val: number) => `UGX ${Number(val || 0).toLocaleString()}`;
const CUSTOMER = process.env.NEXT_PUBLIC_CUSTOMER_APP_URL ?? "https://app.peebee.online";
type StoreSection = "home" | "catalog" | "live" | "ads" | "elite" | "settings";

export default function MerchantProStorePage() {
  const pathname = usePathname();
  const { merchant } = useAuth();

  const [loading, setLoading] = useState(true);
  const loadRequest = useRef(0);
  const posRequest = useRef<{payload: string; id: string} | null>(null);
  const transferRequest = useRef<{payload: string; id: string} | null>(null);
  const [store, setStore] = useState<ProStore | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [settings, setSettings] = useState<MarketplaceSettings | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [activeTab, setActiveTab] = useState<StoreSection>("home");
  const [eliteOpen, setEliteOpen] = useState(false);
  const [planSheet, setPlanSheet] = useState(false);
  const router = useRouter();

  // Elite OS sub-navigation
  const [eliteMenuOpen, setEliteMenuOpen] = useState(false);
  const [eliteSection, setEliteSection] = useState<
    "overview" | "pos" | "theme" | "sections" | "sms" | "digital" | "lms" | "collections" | "discounts" | "inventory" | "b2b" | "crm" | "po" | "bundles" | "winback"
  >("overview");

  // Tier 3: Digital Products & LMS State
  const [digitalProducts, setDigitalProducts] = useState<StoreDigitalProduct[]>([]);
  const [digitalFulfillments, setDigitalFulfillments] = useState<StoreDigitalFulfillment[]>([]);
  const [showNewDigitalProduct, setShowNewDigitalProduct] = useState(false);
  const [digTitle, setDigTitle] = useState("");
  const [digKind, setDigKind] = useState<"download" | "license_key" | "template" | "service">("download");
  const [digDescription, setDigDescription] = useState("");
  const [digPrice, setDigPrice] = useState("");
  const [digCompareAt, setDigCompareAt] = useState("");
  const [digFileUrl, setDigFileUrl] = useState("");
  const [digFileName, setDigFileName] = useState("");
  const [digMaxDownloads, setDigMaxDownloads] = useState("5");
  const [digExpiryDays, setDigExpiryDays] = useState("30");
  const [digLicenseKeys, setDigLicenseKeys] = useState("");
  const [digDeliveryInstructions, setDigDeliveryInstructions] = useState("");
  const [digCoverUrl, setDigCoverUrl] = useState("");
  const [savingDigitalProduct, setSavingDigitalProduct] = useState(false);

  // Tier 3: LMS Courses & Student Enrollments State (Peebee Learn Direct Sync)
  const [lmsCourses, setLmsCourses] = useState<StoreLmsCourse[]>([]);
  const [lmsEnrollments, setLmsEnrollments] = useState<StoreLmsEnrollment[]>([]);
  const [syncingLearn, setSyncingLearn] = useState(false);
  const [showNewCourse, setShowNewCourse] = useState(false);
  const [courseTitle, setCourseTitle] = useState("");
  const [courseStream, setCourseStream] = useState<"skills" | "academy" | "compass" | "sprouts" | "foundations">("skills");
  const [courseSummary, setCourseSummary] = useState("");
  const [coursePrice, setCoursePrice] = useState("");
  const [courseCoverUrl, setCourseCoverUrl] = useState("");
  const [courseCertEnabled, setCourseCertEnabled] = useState(true);
  const [savingCourse, setSavingCourse] = useState(false);

  // LMS Student Enrollment form modal
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [enrollCourseId, setEnrollCourseId] = useState("");
  const [enrollStudentName, setEnrollStudentName] = useState("");
  const [enrollStudentPhone, setEnrollStudentPhone] = useState("");
  const [enrollStudentEmail, setEnrollStudentEmail] = useState("");
  const [enrollSendSms, setEnrollSendSms] = useState(true);
  const [enrollingStudent, setEnrollingStudent] = useState(false);
  const [upgradingTier, setUpgradingTier] = useState(false);

  // Elite data states
  const [analytics, setAnalytics] = useState<StoreEliteAnalytics | null>(null);
  const [collections, setCollections] = useState<StoreCollection[]>([]);
  const [discounts, setDiscounts] = useState<StoreDiscount[]>([]);
  const [outlets, setOutlets] = useState<Array<{ id: string; name: string; code: string; address: string | null; status: string }>>([]);
  const [outletInventory, setOutletInventory] = useState<StoreOutletInventoryRow[]>([]);
  const [draftOrders, setDraftOrders] = useState<StoreDraftOrder[]>([]);
  const [posSales, setPosSales] = useState<StorePosSale[]>([]);
  const [stockTransfers, setStockTransfers] = useState<StoreStockTransfer[]>([]);
  const [crmCustomers, setCrmCustomers] = useState<StoreCustomerLoyalty[]>([]);
  const [crmPage, setCrmPage] = useState<{ offset: number; limit: number; hasMore: boolean } | null>(null);
  const [crmPageBusy, setCrmPageBusy] = useState(false);
  const [crmError, setCrmError] = useState("");
  const crmRequest = useRef(0);

  // Phase 4 states: Suppliers, POs, Bundles, Win-Back
  const [suppliers, setSuppliers] = useState<StoreSupplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<StorePurchaseOrder[]>([]);
  const [bundles, setBundles] = useState<StoreBundle[]>([]);
  const [winbackCampaigns, setWinbackCampaigns] = useState<StoreWinbackCampaign[]>([]);
  const [storefrontSections, setStorefrontSections] = useState<StorefrontSection[]>([]);
  const [savingSections, setSavingSections] = useState(false);
  const [smsLogs, setSmsLogs] = useState<StoreSmsLog[]>([]);
  const [posSendSmsReceipt, setPosSendSmsReceipt] = useState(true);
  const [smsRecipientPhone, setSmsRecipientPhone] = useState("");
  const [smsRecipientName, setSmsRecipientName] = useState("");
  const [smsBody, setSmsBody] = useState("");
  const [smsMessageType, setSmsMessageType] = useState<"pos_receipt" | "order_confirmation" | "dispatch_alert" | "abandoned_cart">("pos_receipt");
  const [sendingSms, setSendingSms] = useState(false);
  const [lastSmsSent, setLastSmsSent] = useState<{ id: string; status: string; costUgx: number } | null>(null);
  const [inactiveCustomers, setInactiveCustomers] = useState<StoreCustomerLoyalty[]>([]);

  // New PO form
  const [showNewPo, setShowNewPo] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState("");
  const [poOutletId, setPoOutletId] = useState("");
  const [poItems, setPoItems] = useState<StorePurchaseOrderItem[]>([]);
  const [poNotes, setPoNotes] = useState("");
  const [poSubmitting, setPoSubmitting] = useState(false);
  const [receivingPoId, setReceivingPoId] = useState<string | null>(null);
  const [reviewPoId, setReviewPoId] = useState<string | null>(null);
  const [reviewQuantities, setReviewQuantities] = useState<string[]>([]);

  // New Supplier form
  const [showNewSupplier, setShowNewSupplier] = useState(false);
  const [supName, setSupName] = useState("");
  const [supContact, setSupContact] = useState("");
  const [supPhone, setSupPhone] = useState("");
  const [supEmail, setSupEmail] = useState("");
  const [supAddress, setSupAddress] = useState("");
  const [supSubmitting, setSupSubmitting] = useState(false);

  // New Bundle form
  const [showNewBundle, setShowNewBundle] = useState(false);
  const [bundleTitle, setBundleTitle] = useState("");
  const [bundleDesc, setBundleDesc] = useState("");
  const [bundlePrice, setBundlePrice] = useState("");
  const [bundleCompareAt, setBundleCompareAt] = useState("");
  const [bundleItems, setBundleItems] = useState<StoreBundleItem[]>([]);
  const [bundleSubmitting, setBundleSubmitting] = useState(false);

  // Win-back form
  const [winbackPhone, setWinbackPhone] = useState("");
  const [winbackName, setWinbackName] = useState("");
  const [winbackDiscount, setWinbackDiscount] = useState("WELCOME10");
  const [winbackMessage, setWinbackMessage] = useState("");
  const [winbackSubmitting, setWinbackSubmitting] = useState(false);
  const [winbackResultUrl, setWinbackResultUrl] = useState("");
  const [crmSummary, setCrmSummary] = useState<{
    totalCustomers: number;
    vipCount: number;
    repeatCount: number;
    b2bCount: number;
    totalLoyaltyBalanceUgx: number;
  }>({ totalCustomers: 0, vipCount: 0, repeatCount: 0, b2bCount: 0, totalLoyaltyBalanceUgx: 0 });

  // Elite Theme & Brand Builder state
  const [customDomain, setCustomDomain] = useState("");
  const [verifyingDomain, setVerifyingDomain] = useState(false);
  const [themeLayout, setThemeLayout] = useState<"grid" | "editorial" | "compact">("grid");
  const [themeAccent, setThemeAccent] = useState<"gold" | "ink" | "cream">("gold");
  const [heroHeadline, setHeroHeadline] = useState("");
  const [heroSubheadline, setHeroSubheadline] = useState("");
  const [heroCtaText, setHeroCtaText] = useState("Shop Now");
  const [metaPixelId, setMetaPixelId] = useState("");
  const [tiktokPixelId, setTiktokPixelId] = useState("");
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(false);
  const [loyaltyCashback, setLoyaltyCashback] = useState("5");
  const [savingTheme, setSavingTheme] = useState(false);

  // Elite Collections form state
  const [colTitle, setColTitle] = useState("");
  const [colKind, setColKind] = useState<"smart" | "manual">("smart");
  const [colRuleField, setColRuleField] = useState<"category" | "price_lte" | "price_gte" | "badge" | "in_stock">("price_lte");
  const [colRuleValue, setColRuleValue] = useState("50000");
  const [savingCol, setSavingCol] = useState(false);

  // Elite Discounts form state
  const [discCode, setDiscCode] = useState("");
  const [discTitle, setDiscTitle] = useState("");
  const [discKind, setDiscKind] = useState<"percent" | "fixed" | "free_delivery" | "bogo">("percent");
  const [discValue, setDiscValue] = useState("15");
  const [discMinOrder, setDiscMinOrder] = useState("20000");
  const [discAuto, setDiscAuto] = useState(false);
  const [discPublic, setDiscPublic] = useState(false);
  const [discExpires, setDiscExpires] = useState("");
  const [savingDisc, setSavingDisc] = useState(false);

  // Elite Multi-Outlet Inventory & Branch Transfer form state
  const [selectedInvOutlet, setSelectedInvOutlet] = useState("");
  const [selectedInvProduct, setSelectedInvProduct] = useState("");
  const [invQuantity, setInvQuantity] = useState("25");
  const [savingInv, setSavingInv] = useState(false);
  const [transferProductId, setTransferProductId] = useState("");
  const [transferFromOutletId, setTransferFromOutletId] = useState("");
  const [transferToOutletId, setTransferToOutletId] = useState("");
  const [transferQty, setTransferQty] = useState("5");
  const [transferNote, setTransferNote] = useState("");
  const [savingTransfer, setSavingTransfer] = useState(false);

  // Elite Omnichannel POS Register form state
  const [posOutletId, setPosOutletId] = useState("");
  const [posProductId, setPosProductId] = useState("");
  const [posQty, setPosQty] = useState("1");
  const [posCustomerPhone, setPosCustomerPhone] = useState("");
  const [posCustomerName, setPosCustomerName] = useState("");
  const [posDiscountUgx, setPosDiscountUgx] = useState("0");
  const [posRedeemLoyaltyUgx, setPosRedeemLoyaltyUgx] = useState("0");
  const [posPaymentMethod, setPosPaymentMethod] = useState<"peebee_code" | "momo" | "cash">("peebee_code");
  const [savingPosSale, setSavingPosSale] = useState(false);

  // Elite B2B Draft Order form state
  const [b2bCustomerName, setB2bCustomerName] = useState("");
  const [b2bCompany, setB2bCompany] = useState("");
  const [b2bPhone, setB2bPhone] = useState("");
  const [b2bProductId, setB2bProductId] = useState("");
  const [b2bQty, setB2bQty] = useState("10");
  const [b2bUnitPrice, setB2bUnitPrice] = useState("");
  const [b2bDiscountUgx, setB2bDiscountUgx] = useState("0");
  const [b2bTerms, setB2bTerms] = useState<"immediate" | "net_7" | "net_14" | "net_30">("net_14");
  const [savingDraft, setSavingDraft] = useState(false);

  // Onboarding wizard state (if no store yet)
  const [wizardName, setWizardName] = useState("");
  const [wizardCategory, setWizardCategory] = useState<"groceries" | "stores">("groceries");
  const [wizardDesc, setWizardDesc] = useState("");
  const [wizardCreating, setWizardCreating] = useState(false);

  const [variationSettings, setVariationSettings] = useState<ProductVariationSettings>(DEFAULT_PRODUCT_VARIATIONS);
  const [variationProduct, setVariationProduct] = useState<StoreProduct | null>(null);
  const [variationEdit, setVariationEdit] = useState<EditorState>(EMPTY_EDITOR);
  const [savingVariations, setSavingVariations] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);

  // Live broadcast studio state
  const [isLiveActive, setIsLiveActive] = useState(false);
  const [showLiveStudio, setShowLiveStudio] = useState(false);
  // A camera live (the creator pipeline) left open, so the Live screen can offer to go back to it.
  const [cameraLiveOpen, setCameraLiveOpen] = useState(false);
  const [liveTitle, setLiveTitle] = useState("");
  const [liveStreamUrl, setLiveStreamUrl] = useState("");
  const [pinnedProductId, setPinnedProductId] = useState<string>("");
  const [startingLive, setStartingLive] = useState(false);

  // Social ads state
  const [adPlatform, setAdPlatform] = useState<"whatsapp" | "meta" | "tiktok">("whatsapp");
  const [adHeadline, setAdHeadline] = useState("");
  const [adBudget, setAdBudget] = useState("15000");
  const [adDuration, setAdDuration] = useState("7");
  const [adTargetProduct, setAdTargetProduct] = useState("");

  // Storefront mobile preview state (Inspiration UI 3-screens)
  const [showStorefrontPreview, setShowStorefrontPreview] = useState(false);
  const [previewScreen, setPreviewScreen] = useState<"storefront" | "product" | "cart">("storefront");
  const [previewSelectedSize, setPreviewSelectedSize] = useState("M");

  useEffect(() => {
    loadData();
  }, [merchant]);

  // Each Store section is its own screen; the phone's back button returns to the Store home (or the Elite tools).
  useEffect(() => {
    const sync = (st: unknown) => {
      const h = (st ?? {}) as { storeSection?: StoreSection; eliteTool?: boolean; peebeeSheet?: boolean };
      if (h.peebeeSheet) return;
      setNotice("");
      setActiveTab(h.storeSection ?? "home");
      setEliteOpen(Boolean(h.eliteTool));
    };
    const t = setTimeout(() => {
      sync(window.history.state);
      try {
        const saved = sessionStorage.getItem("peebee_store_notice");
        if (saved) { sessionStorage.removeItem("peebee_store_notice"); setNotice(saved); }
        if (sessionStorage.getItem("peebee_store_open") === "live-link") {
          sessionStorage.removeItem("peebee_store_open");
          pushSection("live");
          setShowLiveStudio(true);
        }
      } catch { /* storage blocked */ }
    }, 0);
    const onPop = (e: PopStateEvent) => sync(e.state);
    window.addEventListener("popstate", onPop);
    return () => { clearTimeout(t); window.removeEventListener("popstate", onPop); };
  }, []);

  useEffect(() => {
    if (activeTab !== "live") return;
    let off = false;
    api.storeCameraLive().then((r) => { if (!off) setCameraLiveOpen(!!r.live); }).catch(() => undefined);
    return () => { off = true; };
  }, [activeTab]);

  function pushSection(section: StoreSection, eliteTool = false) {
    try { window.history.pushState({ ...(window.history.state ?? {}), storeSection: section, eliteTool }, "", window.location.href); } catch { /* history unavailable */ }
    setActiveTab(section);
    setEliteOpen(eliteTool);
    setNotice("");
    window.scrollTo({ top: 0 });
  }
  function openSection(section: StoreSection) { pushSection(section); }
  function backHome() {
    const h = window.history.state as { storeSection?: StoreSection } | null;
    if (h?.storeSection && h.storeSection !== "home") window.history.back();
    else { setActiveTab("home"); setEliteOpen(false); }
    window.scrollTo({ top: 0 });
  }
  function openTool(id: typeof eliteSection) { setEliteSection(id); pushSection("elite", true); }
  function closeTool() {
    const h = window.history.state as { eliteTool?: boolean } | null;
    if (h?.eliteTool) window.history.back();
    else setEliteOpen(false);
    window.scrollTo({ top: 0 });
  }

  async function loadCrmPage(offset: number) {
    if (!merchant || crmPageBusy || loading || store?.merchant_id !== merchant.id) return;
    const request = ++crmRequest.current;
    const storeRequest = loadRequest.current;
    setCrmPageBusy(true);
    setCrmError("");
    try {
      const result = await api.getMerchantCrmCustomers({ offset, limit: 50 });
      if (request !== crmRequest.current || storeRequest !== loadRequest.current) return;
      setCrmCustomers(result.customers);
      setCrmSummary(result.summary);
      setCrmPage(result.pagination ?? null);
    } catch (err) {
      if (request === crmRequest.current && storeRequest === loadRequest.current) setCrmError(errorMessage(err));
    } finally {
      if (request === crmRequest.current && storeRequest === loadRequest.current) setCrmPageBusy(false);
    }
  }

  async function loadData() {
    if (!merchant) return;
    const request = ++loadRequest.current;
    ++crmRequest.current;
    setCrmPageBusy(false);
    setCrmPage(null);
    setCrmError("");
    setLoading(true);
    setError("");
    const unavailable: string[] = [];
    const failed = (feature: string) => { unavailable.push(feature); };
    const previous = store?.merchant_id === merchant.id;

    try {
      const storeRes = await api.getMerchantProStore();
      if (request !== loadRequest.current) return;

      if (storeRes && "settings" in storeRes && storeRes.settings) {
        setSettings(storeRes.settings);
      }

      if (storeRes?.store) {
        const s: ProStore = storeRes.store;
        setStore(s);
        setIsLiveActive(Boolean(s.is_live));
        if (s.live_channel_title) setLiveTitle(s.live_channel_title);
        if (s.live_stream_url) setLiveStreamUrl(s.live_stream_url);
        if (s.custom_domain) setCustomDomain(s.custom_domain);
        if (s.theme_layout) setThemeLayout(s.theme_layout);
        if (s.theme_accent) setThemeAccent(s.theme_accent);
        if (s.hero_headline) setHeroHeadline(s.hero_headline);
        if (s.hero_subheadline) setHeroSubheadline(s.hero_subheadline);
        if (s.hero_cta_text) setHeroCtaText(s.hero_cta_text);
        if (s.meta_pixel_id) setMetaPixelId(s.meta_pixel_id);
        if (s.tiktok_pixel_id) setTiktokPixelId(s.tiktok_pixel_id);
        setLoyaltyEnabled(Boolean(s.loyalty_enabled));
        if (s.loyalty_cashback_percent != null) setLoyaltyCashback(String(s.loyalty_cashback_percent));

        const [prodRes, colRes, discRes, invRes, drfRes, anaRes, posRes, trfRes, crmRes, secRes, smsRes, digRes, fulRes, crsRes, enrRes] = await Promise.all([
          (s.plan?.features?.catalog ? api.getMerchantProProducts() : Promise.resolve({products: [], variationSettings: undefined})).catch(() => { failed("Catalog"); return { products: previous ? products : [], variationSettings: undefined }; }),
          (s.plan?.features?.catalog ? api.getMerchantCollections() : Promise.resolve({collections: []})).catch(() => { failed("Collections"); return { collections: previous ? collections : [] }; }),
          (s.plan?.features?.catalog ? api.getMerchantDiscounts() : Promise.resolve({discounts: []})).catch(() => { failed("Discounts"); return { discounts: previous ? discounts : [] }; }),
          (s.plan?.isElite ? api.getMerchantOutletInventory() : Promise.resolve({outlets: [], inventory: []})).catch(() => { failed("OutletInventory"); return { outlets: previous ? outlets : [], inventory: previous ? outletInventory : [] }; }),
          (s.plan?.isElite ? api.getMerchantDraftOrders() : Promise.resolve({draftOrders: []})).catch(() => { failed("DraftOrders"); return { draftOrders: previous ? draftOrders : [] }; }),
          (s.plan?.isElite ? api.getMerchantEliteAnalytics() : Promise.resolve({analytics: null})).catch(() => { failed("POS report"); return { analytics: previous ? analytics : null }; }),
          (s.plan?.isElite ? api.getMerchantPosSales() : Promise.resolve({sales: []})).catch(() => { failed("PosSales"); return { sales: previous ? posSales : [] }; }),
          (s.plan?.isElite ? api.getMerchantStockTransfers() : Promise.resolve({transfers: []})).catch(() => { failed("StockTransfers"); return { transfers: previous ? stockTransfers : [] }; }),
          (s.plan?.isElite ? api.getMerchantCrmCustomers({ offset: 0, limit: 50 }) : Promise.resolve({customers: [], summary: null, pagination: undefined})).catch(() => { failed("CrmCustomers"); return {
            customers: [], summary: null, pagination: undefined,
          }; }),
          (s.plan?.features?.catalog ? api.getMerchantStorefrontSections() : Promise.resolve({sections: []})).catch(() => { failed("StorefrontSections"); return { sections: previous ? storefrontSections : [] }; }),
          (s.plan?.isElite ? api.getMerchantSmsLogs() : Promise.resolve({logs: []})).catch(() => { failed("SmsLogs"); return { logs: previous ? smsLogs : [] }; }),
          (s.plan?.isElite && s.permissions?.manage_digital !== false ? api.getMerchantDigitalProducts() : Promise.resolve({products: []})).catch(() => { failed("DigitalProducts"); return { products: previous ? digitalProducts : [] }; }),
          (s.permissions?.manage_digital !== false ? api.getMerchantDigitalFulfillments() : Promise.resolve({fulfillments: []})).catch(() => { failed("DigitalFulfillments"); return { fulfillments: previous ? digitalFulfillments : [] }; }),
          (s.plan?.isElite && s.permissions?.manage_digital !== false ? api.getMerchantLmsCourses() : Promise.resolve({courses: []})).catch(() => { failed("Courses"); return { courses: previous ? lmsCourses : [] }; }),
          (s.plan?.isElite && s.permissions?.manage_digital !== false ? api.getMerchantLmsEnrollments() : Promise.resolve({enrollments: []})).catch(() => { failed("Learners"); return { enrollments: previous ? lmsEnrollments : [] }; }),
        ]);
        if (request !== loadRequest.current) return;
        setStorefrontSections(secRes.sections || []);
        setSmsLogs(smsRes.logs || []);
        setDigitalProducts(digRes.products || []);
        setDigitalFulfillments(fulRes.fulfillments || []);
        setLmsCourses(crsRes.courses || []);
        setLmsEnrollments(enrRes.enrollments || []);
        const loadedProducts = prodRes.products || [];
        setProducts(loadedProducts);
        setVariationSettings(resolveProductVariations(prodRes.variationSettings));
        setCollections(colRes.collections || []);
        setDiscounts(discRes.discounts || []);
        setOutlets(invRes.outlets || []);
        setOutletInventory(invRes.inventory || []);
        setDraftOrders(drfRes.draftOrders || []);
        setPosSales(posRes.sales || []);
        setStockTransfers(trfRes.transfers || []);
        setCrmCustomers(crmRes.customers || []);
        setCrmPage(crmRes.pagination ?? null);
        if (crmRes.summary) setCrmSummary(crmRes.summary);
        else {
          setCrmSummary({ totalCustomers: 0, vipCount: 0, repeatCount: 0, b2bCount: 0, totalLoyaltyBalanceUgx: 0 });
          if (s.plan?.isElite) setCrmError("Customer directory could not load. Retry before relying on these totals.");
        }
        setAnalytics(anaRes.analytics);

        if (invRes.outlets?.[0] && !selectedInvOutlet) {
          setSelectedInvOutlet(invRes.outlets[0].id);
          setPosOutletId(invRes.outlets[0].id);
          setTransferFromOutletId(invRes.outlets[0].id);
          if (invRes.outlets[1]) setTransferToOutletId(invRes.outlets[1].id);
        }
        if (loadedProducts[0] && !selectedInvProduct) {
          setSelectedInvProduct(loadedProducts[0].id);
          setPosProductId(loadedProducts[0].id);
          setTransferProductId(loadedProducts[0].id);
          setB2bProductId(loadedProducts[0].id);
          setB2bUnitPrice(String(Math.round(loadedProducts[0].price * 0.85)));
        }
      }
      if (unavailable.length) setError(`Some tools could not load (${unavailable.join(", ")}). Previously loaded records may be out of date. Check access or retry.`);
    } catch (err) {
      if (request === loadRequest.current) setError(errorMessage(err));
    } finally {
      if (request === loadRequest.current) setLoading(false);
    }
  }

  function moveSection(index: number, direction: "up" | "down") {
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= storefrontSections.length) return;
    const next = [...storefrontSections];
    const temp = next[index];
    next[index] = next[targetIdx];
    next[targetIdx] = temp;
    next.forEach((s, idx) => { s.order = idx + 1; });
    setStorefrontSections(next);
  }

  function toggleSection(id: string) {
    setStorefrontSections(storefrontSections.map((s) => s.id === id ? { ...s, enabled: !s.enabled } : s));
  }

  function updateSectionTitle(id: string, title: string, subtitle?: string) {
    setStorefrontSections(storefrontSections.map((s) => s.id === id ? { ...s, title, subtitle: subtitle ?? s.subtitle } : s));
  }

  function updateSectionSettings(id: string, settings: Record<string, any>) {
    setStorefrontSections(storefrontSections.map((s) => (s.id === id ? { ...s, settings } : s)));
  }

  async function handleSaveSections() {
    setSavingSections(true);
    try {
      await api.updateMerchantStorefrontSections(storefrontSections);
      alert("Storefront section layout saved successfully!");
    } catch (err) {
      alert("Failed to save sections: " + errorMessage(err));
    } finally {
      setSavingSections(false);
    }
  }

  async function handleSendDirectSms(e: React.FormEvent) {
    e.preventDefault();
    if (!smsRecipientPhone.trim() || !smsBody.trim()) {
      alert("Please provide recipient phone number and message body.");
      return;
    }
    setSendingSms(true);
    setLastSmsSent(null);
    try {
      const res = await api.sendMerchantSms({
        recipient_phone: smsRecipientPhone,
        recipient_name: smsRecipientName || undefined,
        message_type: smsMessageType,
        body: smsBody,
      });
      setLastSmsSent({ id: res.logId, status: res.status, costUgx: res.costUgx });
      const refreshed = await api.getMerchantSmsLogs().catch(() => null);
      if (refreshed) setSmsLogs(refreshed.logs || []);
      else setError("SMS logs could not refresh. The displayed recent records may be out of date.");
      if (res.ok && res.status !== "failed") setSmsBody("");
    } catch (err) {
      alert("Failed to send SMS: " + errorMessage(err));
    } finally {
      setSendingSms(false);
    }
  }

  async function handleCreateDigitalProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!digTitle.trim()) return;
    setSavingDigitalProduct(true);
    try {
      const keys = digLicenseKeys
        ? digLicenseKeys.split("\n").map((k) => k.trim()).filter(Boolean)
        : [];
      const res = await api.createMerchantDigitalProduct({
        title: digTitle.trim(),
        kind: digKind,
        description: digDescription.trim() || null,
        price_ugx: Number(digPrice) || 0,
        compare_at_price_ugx: digCompareAt ? Number(digCompareAt) : null,
        file_url: digFileUrl.trim() || null,
        file_name: digFileName.trim() || null,
        max_downloads: Number(digMaxDownloads) || 5,
        expiry_days: Number(digExpiryDays) || 30,
        license_keys_pool: keys.length > 0 ? keys : null,
        delivery_instructions: digDeliveryInstructions.trim() || null,
        cover_image_url: digCoverUrl.trim() || null,
        status: "published",
      });
      setDigitalProducts((prev) => [res.product, ...prev]);
      setShowNewDigitalProduct(false);
      setDigTitle("");
      setDigDescription("");
      setDigPrice("");
      setDigCompareAt("");
      setDigFileUrl("");
      setDigFileName("");
      setDigLicenseKeys("");
      setDigDeliveryInstructions("");
      setDigCoverUrl("");
      setNotice("Digital product published successfully!");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingDigitalProduct(false);
    }
  }

  async function handleDeleteDigitalProduct(id: string) {
    if (!confirm("Are you sure you want to remove this digital product?")) return;
    try {
      await api.deleteMerchantDigitalProduct(id);
      setDigitalProducts((prev) => prev.filter((p) => p.id !== id));
      setNotice("Digital product removed.");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleRevokeFulfillment(id: string) {
    try {
      await api.revokeMerchantDigitalFulfillment(id);
      setDigitalFulfillments((prev) =>
        prev.map((f) => (f.id === id ? { ...f, status: "revoked" } : f))
      );
      setNotice("Access token revoked.");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleRefundFulfillment(id: string) {
    if (!window.confirm("Refund this sale? The buyer gets their money back from your balance.")) return;
    try {
      await api.refundMerchantDigitalFulfillment(id);
      setDigitalFulfillments((prev) => prev.map((f) => (f.id === id ? { ...f, refunded_at: new Date().toISOString() } : f)));
      setNotice("Refunded.");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleResendFulfillment(id: string) {
    try {
      const res = await api.resendMerchantDigitalFulfillment(id);
      setNotice(res.ok ? `New link sent (${res.sms}).` : `Could not send the text: ${res.error ?? "try again"}`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleFulfilLicense(id: string) {
    const key = window.prompt("Licence key for this buyer");
    if (!key?.trim()) return;
    try {
      await api.fulfillMerchantDigitalLicense(id, key.trim());
      setDigitalFulfillments((prev) => prev.map((f) => (f.id === id ? { ...f, license_key_issued: key.trim(), needs_manual_fulfilment: false } : f)));
      setNotice("Key added to the purchase.");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleUploadDigitalFile(productId: string, file: File | undefined) {
    if (!file) return;
    setError("");
    try {
      const res = await api.uploadMerchantDigitalFile(productId, file);
      setDigitalProducts((prev) => prev.map((p) => (p.id === productId ? { ...p, file_name: res.file.name, file_size_bytes: res.file.sizeBytes, file_url: null } : p)));
      setNotice(`${res.file.name} uploaded to private storage.`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    if (!courseTitle.trim()) return;
    setSavingCourse(true);
    try {
      const res = await api.createMerchantLmsCourse({
        title: courseTitle.trim(),
        stream: courseStream,
        summary: courseSummary.trim(),
        price_ugx: Number(coursePrice) || 0,
        cover_url: courseCoverUrl.trim() || undefined,
        certificate_enabled: courseCertEnabled,
      });
      setLmsCourses((prev) => [res.course, ...prev]);
      setShowNewCourse(false);
      setCourseTitle("");
      setCourseSummary("");
      setCoursePrice("");
      setCourseCoverUrl("");
      setNotice("Masterclass course created and synced with Peebee Learn!");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingCourse(false);
    }
  }

  async function handleSyncFromLearn() {
    setSyncingLearn(true);
    try {
      const res = await api.syncMerchantLmsFromLearn();
      setLmsCourses((await api.getMerchantLmsCourses()).courses || []);
      setNotice(`Sync complete! ${res.importedCount} courses synchronized from Peebee Learn Studio.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSyncingLearn(false);
    }
  }

  async function handleListInLearn(courseId: string, listed: boolean) {
    try {
      await api.listMerchantCourseInLearn(courseId, listed);
      setLmsCourses((prev) => prev.map((c) => (c.id === courseId ? { ...c, learn_synced: listed } : c)));
      setNotice(listed ? "The course is now in the Peebee Learn catalogue." : "The course is no longer listed in Peebee Learn (it is still on sale in your store).");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleIssueCertificate(enrollmentId: string) {
    try {
      await api.issueMerchantCertificate(enrollmentId);
      setLmsEnrollments((prev) => prev.map((e) => (e.id === enrollmentId ? { ...e, certificate_issued: true } : e)));
      setNotice("Certificate issued.");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleEnrollStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollCourseId || !enrollStudentName.trim() || !enrollStudentPhone.trim()) return;
    setEnrollingStudent(true);
    try {
      const res = await api.enrollMerchantLmsStudent({
        courseId: enrollCourseId,
        studentName: enrollStudentName.trim(),
        studentPhone: enrollStudentPhone.trim(),
        studentEmail: enrollStudentEmail.trim() || undefined,
        sendSmsNotice: enrollSendSms,
      });
      setLmsEnrollments((prev) => [res.enrollment, ...prev]);
      setShowEnrollModal(false);
      setEnrollStudentName("");
      setEnrollStudentPhone("");
      setEnrollStudentEmail("");
      const told = res.notice ? (res.notice.status === "failed" ? ` We could not reach them by ${res.notice.channel}: ${res.notice.error ?? "try again"}.` : res.notice.status === "simulated" ? " (No text was sent: no SMS provider is connected.)" : ` They were told by ${res.notice.channel}.`) : "";
      setNotice(`${enrollStudentName.trim()} is enrolled${res.accountCreated ? " and a Peebee account was created for them" : ""}.${told} Portal link: ${res.learnPortalUrl}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEnrollingStudent(false);
    }
  }

  async function refreshEliteData() {
    await loadData();
  }

  async function handlePlanChanged(updated: any, message: string) {
    setStore((prev) => (prev ? { ...prev, ...updated } : updated));
    setNotice(message);
    await refreshEliteData();
  }

  async function handleVerifyDomain() {
    setVerifyingDomain(true);
    setError("");
    try {
      const res = await api.verifyMerchantStoreDomain();
      if (res.verified) {
        setStore((prev: any) => (prev ? { ...prev, domain_verified: 1 } : prev));
        setNotice("✓ Domain verified. Your store now answers on it.");
      } else {
        setError(res.message);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setVerifyingDomain(false);
    }
  }

  async function handleSaveTheme() {
    if (!store) return;
    setSavingTheme(true);
    setError("");
    try {
      const res = await api.updateMerchantProStore({
        // Only sent when it changed: an emptied field disconnects the domain, an untouched one leaves it alone.
        ...(customDomain.trim() !== (store.custom_domain ?? "") ? { custom_domain: customDomain.trim() } : {}),
        theme_layout: themeLayout,
        theme_accent: themeAccent,
        hero_headline: heroHeadline.trim() || undefined,
        hero_subheadline: heroSubheadline.trim() || undefined,
        hero_cta_text: heroCtaText.trim() || undefined,
        meta_pixel_id: metaPixelId.trim() || undefined,
        tiktok_pixel_id: tiktokPixelId.trim() || undefined,
        loyalty_enabled: loyaltyEnabled,
        loyalty_cashback_percent: Number(loyaltyCashback) || 0,
      });
      setStore(res.store);
      if (pathname === "/store/setup") {
        const wanted = new URLSearchParams(window.location.search).get("tier");
        router.push(`/store/plans${wanted === "elite" || wanted === "pro_live" ? `?tier=${wanted}` : ""}`);
      }
      setNotice("🎨 Online Store 2.0 Theme, Custom Domain & VIP Loyalty settings saved!");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingTheme(false);
    }
  }

  async function handleCreateCollection() {
    if (!colTitle.trim()) {
      setError("Enter a collection title.");
      return;
    }
    setSavingCol(true);
    setError("");
    try {
      await api.createMerchantCollection({
        title: colTitle.trim(),
        kind: colKind,
        rule_field: colKind === "smart" ? colRuleField : null,
        rule_value: colKind === "smart" ? colRuleValue : null,
        pinned: true,
      });
      setColTitle("");
      await refreshEliteData();
      setNotice("📚 Smart Collection created and pinned to your storefront!");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingCol(false);
    }
  }

  async function handleDeleteCollection(id: string) {
    try {
      await api.deleteMerchantCollection(id);
      await refreshEliteData();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleCreateDiscount() {
    if (!discCode.trim() || !discTitle.trim()) {
      setError("Enter a promo code and campaign title.");
      return;
    }
    setSavingDisc(true);
    setError("");
    try {
      await api.createMerchantDiscount({
        code: discCode.trim().toUpperCase(),
        title: discTitle.trim(),
        kind: discKind,
        value: discKind === "free_delivery" ? 0 : Number(discValue) || 10,
        min_order_amount: Number(discMinOrder) || 0,
        is_automatic: discAuto,
        is_public: discPublic,
        expires_at: discExpires || null,
      });
      setDiscExpires("");
      setDiscPublic(false);
      setDiscCode("");
      setDiscTitle("");
      await refreshEliteData();
      setNotice("🏷️ Promo code & discount rule activated!");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingDisc(false);
    }
  }

  async function handleDeleteDiscount(id: string) {
    try {
      await api.deleteMerchantDiscount(id);
      await refreshEliteData();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleSaveOutletInventory() {
    if (!selectedInvOutlet || !selectedInvProduct) {
      setError("Select both a branch outlet and a product.");
      return;
    }
    setSavingInv(true);
    setError("");
    try {
      const res = await api.updateMerchantOutletInventory({
        outletId: selectedInvOutlet,
        productId: selectedInvProduct,
        quantity: Number(invQuantity) || 0,
        lowStockThreshold: 5,
      });
      await refreshEliteData();
      setNotice(`📦 Branch inventory updated! Total synced product stock: ${res.totalQuantity} units.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingInv(false);
    }
  }

  async function handleCreatePosSale() {
    const prod = products.find((p) => p.id === posProductId) || products[0];
    if (!prod) {
      setError("Add a product to your catalog before ringing a POS sale.");
      return;
    }
    setSavingPosSale(true);
    setError("");
    try {
      const qty = Math.max(1, Number(posQty) || 1);
      const payload = {
        outlet_id: posOutletId || null,
        customer_phone: posCustomerPhone.trim() || undefined,
        customer_name: posCustomerName.trim() || undefined,
        items: [
          {
            productId: prod.id,
            title: prod.title,
            unitPrice: prod.price,
            quantity: qty,
          },
        ],
        discount_amount: Number(posDiscountUgx) || 0,
        redeem_loyalty_ugx: Number(posRedeemLoyaltyUgx) || 0,
        payment_method: posPaymentMethod,
      };
      const fingerprint = JSON.stringify(payload);
      if (posRequest.current?.payload !== fingerprint) posRequest.current = {payload: fingerprint, id: crypto.randomUUID()};
      const res = await api.createMerchantPosSale({...payload, requestId: posRequest.current.id});
      posRequest.current = null;
      await refreshEliteData();
      setPosRedeemLoyaltyUgx("0");
      setPosDiscountUgx("0");
      setNotice(
        `🧾 POS Receipt ${res.receiptCode} completed (${ugx(res.total)})! Inventory auto-synced${
          res.loyaltyEarnedUgx > 0 ? ` · +${ugx(res.loyaltyEarnedUgx)} VIP points credited` : ""
        }.`
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingPosSale(false);
    }
  }

  async function handleCreateStockTransfer() {
    if (!transferProductId || !transferFromOutletId || !transferToOutletId) {
      setError("Select product, source branch, and destination branch.");
      return;
    }
    setSavingTransfer(true);
    setError("");
    try {
      const payload = {
        productId: transferProductId,
        fromOutletId: transferFromOutletId,
        toOutletId: transferToOutletId,
        quantity: Math.max(1, Number(transferQty) || 1),
        note: transferNote.trim() || undefined,
      };
      const fingerprint = JSON.stringify(payload);
      if (transferRequest.current?.payload !== fingerprint) transferRequest.current = {payload: fingerprint, id: crypto.randomUUID()};
      const res = await api.createMerchantStockTransfer({...payload, requestId: transferRequest.current.id});
      transferRequest.current = null;
      setTransferNote("");
      await refreshEliteData();
      setNotice(
        `🔄 Stock transfer completed! Source branch now has ${res.fromQuantityAfter} units; destination branch has ${res.toQuantityAfter} units.`
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingTransfer(false);
    }
  }

  async function handleCreateDraftOrder() {
    const prod = products.find((p) => p.id === b2bProductId) || products[0];
    if (!b2bCustomerName.trim() || !prod) {
      setError("Enter B2B buyer name and select a product.");
      return;
    }
    setSavingDraft(true);
    setError("");
    try {
      const unitPrice = Number(b2bUnitPrice) || prod.price;
      const qty = Math.max(1, Number(b2bQty) || 1);
      const res = await api.createMerchantDraftOrder({
        customer_name: b2bCustomerName.trim(),
        customer_company: b2bCompany.trim() || undefined,
        customer_phone: b2bPhone.trim() || undefined,
        items: [
          {
            productId: prod.id,
            title: prod.title,
            unitPrice,
            quantity: qty,
          },
        ],
        discount_amount: Number(b2bDiscountUgx) || 0,
        payment_terms: b2bTerms,
      });
      setB2bCustomerName("");
      setB2bCompany("");
      setB2bPhone("");
      await refreshEliteData();
      setNotice(`🤝 B2B Wholesale Invoice created (${ugx(res.total)}) — 1-Tap Payment Link ready to share!`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleCreateStore() {
    if (!wizardName.trim()) {
      setError("Please provide a store name.");
      return;
    }
    setWizardCreating(true);
    setError("");
    try {
      const res = await api.createMerchantProStore({
        name: wizardName.trim(),
        category: wizardCategory,
        description: wizardDesc.trim() || undefined,
        min_order_amount: 5000,
      });
      setStore(res.store);
      setNotice("🎉 Store created successfully! Let's populate your catalog.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setWizardCreating(false);
    }
  }

  async function handleLoadStarterPack() {
    if (!store) return;
    setError("");
    setNotice("Loading starter pack items…");
    try {
      const res = await api.triggerMerchantProStarterPack();
      await refreshEliteData();
      setNotice(`✅ Loaded ${res.addedCount} starter pack items! Your store is now ready for customers.`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleSaveVariations() {
    if (!variationProduct) return;
    const problem = variationProblem(variationEdit);
    if (problem) { setError(problem); return; }
    setSavingVariations(true);
    setError("");
    try {
      await api.updateMerchantProductVariations(variationProduct.id, editorPayload(variationEdit));
      await refreshEliteData();
      setNotice(`✅ Variations saved for "${variationProduct.title}".`);
      setVariationProduct(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingVariations(false);
    }
  }

  async function handleStartLiveSession() {
    if (!store || !liveTitle.trim() || !/^https:\/\//i.test(liveStreamUrl.trim())) {
      setError("Give the stream a title and a hosted HTTPS stream URL.");
      return;
    }
    setStartingLive(true);
    setError("");
    try {
      await api.startMerchantProLive({
        title: liveTitle.trim(),
        streamUrl: liveStreamUrl.trim() || undefined,
      });
      setIsLiveActive(true);
      setShowLiveStudio(true);
      setNotice("Your hosted stream is listed on the store. This does not broadcast your camera, send notifications or record video.");

    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setStartingLive(false);
    }
  }

  async function handleEndLiveSession() {
    try {
      await api.endMerchantProLive();
      setIsLiveActive(false);
      setShowLiveStudio(false);
      setNotice("Live listing ended. No video recording was created by Peebee.");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleLaunchAd() {
    setNotice("Preview only: no money has been charged and no advertisement has been submitted. Connected advertising is not available yet.");
  }

  async function endPreviousBroadcast() {
    setStartingLive(true); setError(""); setNotice("");
    try {
      const state = await api.storeCameraLive();
      const existingId = state.live?.id ?? ("existingLiveId" in state && typeof state.existingLiveId === "string" ? state.existingLiveId : null);
      if (existingId) await api.storeCameraEnd(existingId);
      await api.endMerchantProLive();
      setIsLiveActive(false); setCameraLiveOpen(false);
      setNotice("The previous broadcast has ended.");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setStartingLive(false); }
  }

  const canCatalog = store?.plan?.features?.catalog === true;
  const canLive = store?.plan?.features?.live === true;
  const canAds = store?.plan?.features?.ads === true;
  const isElite = store?.plan?.isElite === true;
  useEffect(() => {
    if ((activeTab === "catalog" && !canCatalog) || (activeTab === "live" && !canLive)
      || (activeTab === "ads" && !canAds) || (activeTab === "elite" && !isElite)) setActiveTab("home");
  }, [activeTab, canCatalog, canLive, canAds, isElite]);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-3 border-gold border-t-transparent" />
          <p className="text-sm font-semibold text-ink-500">Loading your Store Studio…</p>
        </div>
      </div>
    );
  }

  const isProFree = settings?.proPricingMode !== "paid";
  const elitePrice = settings?.elitePriceUgx ?? 150000;

  if (store && !canCatalog && !canLive && !canAds && !isElite) {
    return <div className="mx-auto max-w-3xl space-y-5 px-4 pb-8 pt-5" data-testid="merchant-payments-plan">
      <StoreUpgrade />
      {error && <p role="alert" className={`${card} p-4`}>{error}<button onClick={() => void loadData()} className="ml-3 min-h-11 font-bold underline">Retry</button></p>}
      {notice && <p role="status" className={`${card} p-4`}>{notice}</p>}
      {(isLiveActive || cameraLiveOpen) && store.permissions?.manage_store_settings !== false && <section className={`${card} space-y-3 p-5`}>
        <h2 className="text-xl font-black">An earlier broadcast is still active</h2>
        <p className="text-base text-ink-500">You can end it here. Starting another broadcast requires an eligible plan.</p>
        <button type="button" disabled={startingLive} onClick={() => void endPreviousBroadcast()} className={`${ghostBtn} min-h-12`} data-testid="end-previous-broadcast">{startingLive ? "Ending…" : "End previous broadcast"}</button>
      </section>}
      <ExistingDigitalPurchases purchases={digitalFulfillments} canRefund={store.permissions?.refund_revoke !== false} onRefund={handleRefundFulfillment} onRevoke={handleRevokeFulfillment} />
    </div>;
  }

  // 1. Initial State: No store created yet -> Chap Chap 2-Minute Onboarding Wizard
  if (!store && error) return <div className="space-y-4 p-5"><h1 className="text-xl font-bold">Store unavailable</h1><p role="alert">{error}</p><button className="min-h-11 rounded-full border border-gold px-4 font-bold" onClick={() => void loadData()}>Retry loading store</button></div>;
  if (!store && pathname !== "/store/setup") return <div className="mx-auto max-w-3xl px-4 pb-8 pt-5"><StoreUpgrade /></div>;
  if (!store) {
    return (
      <div className="relative mx-auto max-w-xl space-y-5 overflow-x-clip px-4 pb-10 pt-5" data-testid="store-create">
        <StoreGlow />
        <section className="relative overflow-hidden rounded-[32px] border-[1.5px] border-gold/45 bg-black p-5 text-white shadow-[0_14px_40px_rgba(0,0,0,.25)]">
          <div aria-hidden className="pointer-events-none absolute -right-[70px] -top-[70px] h-[220px] w-[220px] rounded-full bg-[radial-gradient(circle,rgb(var(--gold)/0.45),transparent_70%)]" />
          <div className="relative space-y-3">
            <span className="grid h-16 w-16 place-items-center rounded-[20px] bg-gold text-ink-gold"><StoreIcon className="h-9 w-9" /></span>
            <h1 className="text-[28px] font-black leading-tight">Open your store</h1>
            <p className="text-[18px] font-semibold text-white/75">Sell in Buy and on your own website.</p>
          </div>
        </section>

        {error && (
          <div className="relative flex items-start gap-3 rounded-[20px] bg-red-600/10 p-4 text-[17px] font-bold text-red-600 dark:text-red-400">
            <AlertCircle className="mt-0.5 h-6 w-6 shrink-0" />
            <span role="alert" className="min-w-0 flex-1">{error}</span>
            <button type="button" className="min-h-12 shrink-0 rounded-full px-3 underline" onClick={() => void loadData()}>Retry</button>
          </div>
        )}

        <div className={`${card} relative space-y-5 p-5`}>
          <div>
            <label htmlFor="store-field-1" className={labelCls}>Store name</label>
            <input id="store-field-1" type="text" value={wizardName} onChange={(e) => setWizardName(e.target.value)} placeholder="e.g. Chic Kampala Boutique" className={fieldCls} data-testid="create-name" />
          </div>
          <div>
            <span className={labelCls}>Category</span>
            <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Category">
              {([["groceries", "Groceries", Leaf], ["stores", "Shop & boutique", ShoppingBag]] as const).map(([v, t, Icon]) => (
                <button key={v} type="button" role="radio" aria-checked={wizardCategory === v} onClick={() => setWizardCategory(v)} data-testid={`create-cat-${v}`}
                  className={`flex min-h-[104px] min-w-0 flex-col items-start justify-between gap-2 rounded-[22px] border-2 p-3.5 text-left text-[18px] font-black ${wizardCategory === v ? "border-gold bg-gold/12 text-ink" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"}`}>
                  <span className={`grid h-11 w-11 place-items-center rounded-[14px] ${wizardCategory === v ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-card))] text-ink"}`}><Icon className="h-6 w-6" /></span>
                  <span className="break-words leading-tight">{t}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="store-field-2" className={labelCls}>Tagline <span className="font-semibold text-ink-500">(optional)</span></label>
            <input id="store-field-2" type="text" value={wizardDesc} onChange={(e) => setWizardDesc(e.target.value)} placeholder="e.g. Delivered in 25 mins" className={fieldCls} />
          </div>
          <button type="button" onClick={handleCreateStore} disabled={wizardCreating || !wizardName.trim()} className={`${goldBtn} min-h-16 text-[20px]`} data-testid="create-store">
            {wizardCreating ? <Loader2 className="h-6 w-6 animate-spin" /> : <Check className="h-6 w-6" strokeWidth={3} />}
            {wizardCreating ? "Opening store…" : "Open my store"}
          </button>
        </div>
      </div>
    );
  }

  // 2. Active Pro & Elite Store Dashboard
  const planName = isElite ? "Elite" : store.plan?.plan === "merchant" ? "Merchant" : "Pro";
  const siteHost = store.custom_domain || `${store.slug}.peebee.online`;
  const buyUrl = `${CUSTOMER}/store/${store.slug}`;
  const feePercent = isElite ? settings?.eliteCommissionPercent ?? 5 : settings?.commissionPercent ?? 10;
  const endsOn = store.plan?.expiresAt ? new Date(store.plan.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null;
  const storeLogo = store.logo_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={store.logo_url} alt="" className="h-[76px] w-[76px] shrink-0 rounded-[22px] border-2 border-gold/70 object-cover" />
  ) : (
    <span className="grid h-[76px] w-[76px] shrink-0 place-items-center rounded-[22px] border-2 border-gold/70 bg-gold/15 text-gold">
      {store.category === "groceries" ? <Leaf className="h-10 w-10" /> : <ShoppingBag className="h-10 w-10" />}
    </span>
  );
  const eliteTools: Array<{ group: string; items: Array<{ id: typeof eliteSection; label: string; icon: typeof Crown; count?: number }> }> = [
    { group: "Sell", items: [
      { id: "overview", label: "Profit & sales", icon: BarChart3 },
      { id: "pos", label: "Till (POS)", icon: ShoppingBag, count: posSales.length },
      { id: "discounts", label: "Promos", icon: Tag, count: discounts.length },
      { id: "bundles", label: "Bundles", icon: Package, count: bundles.length },
      { id: "b2b", label: "B2B quotes", icon: Briefcase, count: draftOrders.length },
      { id: "digital", label: "Digital items", icon: Download, count: digitalProducts.length },
      { id: "lms", label: "Courses", icon: GraduationCap, count: lmsCourses.length },
    ] },
    { group: "Customers", items: [
      { id: "crm", label: "VIP customers", icon: Users, count: crmCustomers.length },
      { id: "winback", label: "Win-back", icon: Send, count: winbackCampaigns.length },
      { id: "sms", label: "SMS receipts", icon: MessageSquare, count: smsLogs.length },
    ] },
    { group: "Stock", items: [
      { id: "inventory", label: "Outlets & transfers", icon: Building2 },
      { id: "po", label: "Supplier orders", icon: Truck, count: purchaseOrders.length },
      { id: "collections", label: "Collections", icon: Layers, count: collections.length },
    ] },
    { group: "Website", items: [
      { id: "theme", label: "Theme & domain", icon: Palette },
      { id: "sections", label: "Page builder", icon: SlidersHorizontal, count: storefrontSections.length },
    ] },
  ];
  const currentTool = eliteTools.flatMap((g) => g.items).find((t) => t.id === eliteSection);

  async function shareLink(url: string, title: string) {
    try {
      if (navigator.share) { await navigator.share({ title, url }); return; }
      await navigator.clipboard.writeText(url);
      setNotice("Link copied.");
    } catch { /* closed or blocked */ }
  }

  return (
    <div className="relative mx-auto max-w-xl space-y-4 overflow-x-clip px-4 pb-24 pt-4" data-testid="store-page">
      <StoreGlow />
      <div className="relative space-y-4">
      {notice && (
        <div className="flex items-start gap-3 rounded-[20px] border-[1.5px] border-gold/50 bg-gold/15 p-4 text-[17px] font-bold text-ink" data-testid="store-notice">
          <span className="min-w-0 flex-1 break-words">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-black/10 dark:bg-white/10"><X className="h-5 w-5" /></button>
        </div>
      )}

      {error && (
        <div className="flex flex-wrap items-center gap-2 rounded-[20px] bg-red-600/10 p-4 text-[17px] font-bold text-red-600 dark:text-red-400">
          <span role="alert" className="min-w-0 flex-1 break-words">{error}</span>
          <button type="button" className="min-h-12 shrink-0 rounded-full px-3 underline" onClick={() => void loadData()}>Retry</button>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss" className="grid h-11 w-11 shrink-0 place-items-center rounded-full"><X className="h-5 w-5" /></button>
        </div>
      )}

      {activeTab === "home" && (
        <div className="space-y-4" data-testid="store-home">
          <section className="relative overflow-hidden rounded-[32px] border-[1.5px] border-gold/45 bg-black p-[18px] text-white shadow-[0_14px_40px_rgba(0,0,0,.25)]" data-testid="store-card">
            <div aria-hidden className="pointer-events-none absolute -right-[70px] -top-[70px] h-[220px] w-[220px] rounded-full bg-[radial-gradient(circle,rgb(var(--gold)/0.45),transparent_70%)]" />
            <div className="relative space-y-4">
              <div className="flex items-center gap-3.5">
                {storeLogo}
                <div className="min-w-0 flex-1">
                  <h1 className="break-words text-[27px] font-black leading-tight" data-testid="store-name">{store.name}</h1>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <span className={`inline-flex h-[34px] items-center gap-1.5 rounded-full px-3 text-[15px] font-black ${store.status === "active" ? "bg-[#22c55e]/20 text-[#5fe0a0]" : "bg-white/15 text-white/80"}`}>
                      <i className={`block h-2.5 w-2.5 rounded-full ${store.status === "active" ? "bg-[#22c55e]" : "bg-white/60"}`} />{store.status === "active" ? "Open" : "Closed"}
                    </span>
                    <span className={`inline-flex h-[34px] items-center gap-1.5 rounded-full px-3 text-[15px] font-black ${isElite ? "bg-gold text-ink-gold" : "bg-white/15 text-white"}`} data-testid="plan-pill">
                      {isElite ? <Crown className="h-[17px] w-[17px]" strokeWidth={2.6} /> : <BadgeCheck className="h-[17px] w-[17px]" strokeWidth={2.6} />}{planName}
                    </span>
                  </div>
                </div>
              </div>
              {canCatalog && <p className="flex items-start gap-2 break-all text-[16px] font-bold text-white/75"><Globe className="mt-0.5 h-5 w-5 shrink-0" />{siteHost}</p>}
              <div className="grid grid-cols-2 gap-2.5">
                <button type="button" onClick={() => setPlanSheet(true)} data-testid="open-plan-links"
                  className="flex min-h-[60px] min-w-0 items-center justify-center gap-2 rounded-[18px] border-[1.5px] border-white/20 bg-white/10 px-2 text-[18px] font-black text-white active:scale-[.98]">
                  <Link2 className="h-[22px] w-[22px] shrink-0" /><span className="min-w-0 text-center leading-tight">Plan &amp; links</span>
                </button>
                {canCatalog && <button type="button" onClick={() => { setPreviewScreen("storefront"); setShowStorefrontPreview(true); }} data-testid="open-preview"
                  className="flex min-h-[60px] min-w-0 items-center justify-center gap-2 rounded-[18px] bg-gold px-2 text-[18px] font-black text-ink-gold active:scale-[.98]">
                  <Eye className="h-[22px] w-[22px] shrink-0" /><span className="truncate">Preview</span>
                </button>}
              </div>
            </div>
          </section>

          {canCatalog && <Link href="/store/items/new" data-testid="add-item" className="flex min-h-[72px] items-center gap-3.5 rounded-[24px] bg-gold px-[18px] text-[21px] font-black text-ink-gold shadow-[0_10px_26px_rgb(var(--gold)/0.35)] transition active:scale-[.98]">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-black text-gold"><Plus className="h-7 w-7" strokeWidth={3} /></span>
            <span className="flex-1">Add item</span>
            <ChevronRight className="h-7 w-7" strokeWidth={3} />
          </Link>}

          <div className="grid grid-cols-2 gap-3 pt-1">
            {canCatalog && <HubTile icon={Package} title="Catalog" sub="Your items" badge={products.length} onClick={() => openSection("catalog")} testId="tile-catalog" />}
            {canLive && <HubTile icon={Radio} tone="red" title="Live" sub={isLiveActive ? "On air now" : "Sell on camera"} onClick={() => openSection("live")} testId="tile-live" />}
            {canAds && <HubTile icon={Megaphone} title="Ads" sub="Plan a promo" onClick={() => openSection("ads")} testId="tile-ads" />}
            <HubTile icon={StoreIcon} title="Settings" sub="Store details" onClick={() => openSection("settings")} testId="tile-settings" />
            {isElite && <button type="button" onClick={() => openSection("elite")} data-testid="tile-elite"
              className="col-span-2 flex min-h-[96px] min-w-0 items-center gap-3.5 rounded-[26px] border-[1.5px] border-gold/50 bg-black p-4 text-left text-white active:scale-[.98] dark:bg-[#000]">
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-[18px] bg-gold text-ink-gold"><Crown className="h-[30px] w-[30px]" /></span>
              <span className="min-w-0 flex-1"><span className="block text-[20px] font-black">Elite</span><span className="block text-[16px] font-semibold text-white/65">{isElite ? `${eliteTools.reduce((n, g) => n + g.items.length, 0)} tools` : "Unlock more"}</span></span>
              <ChevronRight className="h-[30px] w-[30px] shrink-0 text-gold" strokeWidth={3} />
            </button>}
          </div>
        </div>
      )}

      {planSheet && (
        <BottomSheet title="Plan & links" subtitle={store.name} imageUrl={store.logo_url} onClose={() => setPlanSheet(false)} testId="plan-links-sheet">
          <div className="space-y-4 pt-1">
            <div className="relative space-y-3.5 overflow-hidden rounded-[26px] border-[1.5px] border-gold/50 bg-black p-[18px] text-white" data-testid="plan-card">
              <div aria-hidden className="pointer-events-none absolute -right-[60px] -top-[60px] h-[180px] w-[180px] rounded-full bg-[radial-gradient(circle,rgb(var(--gold)/0.4),transparent_70%)]" />
              <div className="relative flex items-center gap-3">
                <span className="grid h-[60px] w-[60px] shrink-0 place-items-center rounded-[18px] bg-gold text-ink-gold"><Crown className="h-[30px] w-[30px]" /></span>
                <div className="min-w-0"><p className="text-[24px] font-black leading-tight">Merchant {planName === "Merchant" ? "" : planName}</p><p className="text-[16px] font-bold text-white/70">Your plan</p></div>
              </div>
              <div className="relative grid grid-cols-2 gap-2.5">
                <div className="rounded-[18px] bg-white/10 px-3.5 py-3"><p className="text-[15px] font-bold text-white/65">{store.plan?.warn ? "Ends" : "Renews"}</p><p className="text-[21px] font-black">{endsOn ?? "—"}</p></div>
                <div className="rounded-[18px] bg-white/10 px-3.5 py-3"><p className="text-[15px] font-bold text-white/65">Fee</p><p className="text-[21px] font-black">{feePercent}%</p></div>
              </div>
              {store.plan?.warn && store.plan.daysLeft !== null && (
                <p className="relative rounded-[16px] bg-gold/20 px-3.5 py-2.5 text-[17px] font-bold text-gold" role="status">Ends {store.plan.daysLeft <= 0 ? "today" : `in ${store.plan.daysLeft} day${store.plan.daysLeft === 1 ? "" : "s"}`}</p>
              )}
              <button type="button" data-testid="change-plan" onClick={() => router.push(store.plan?.warn ? `/store/plans?tier=${isElite ? "elite" : "pro_live"}` : "/store/plans")}
                className="relative flex min-h-[60px] w-full items-center justify-center gap-2 rounded-[18px] bg-gold text-[18px] font-black text-ink-gold active:scale-[.98]">
                <ArrowRight className="h-[22px] w-[22px]" strokeWidth={2.8} /> {store.plan?.warn ? "Renew plan" : "Change plan"}
              </button>
            </div>
            {[
              { icon: Smartphone, name: "Peebee Buy", host: buyUrl.replace(/^https?:\/\//, ""), url: buyUrl, id: "buy" },
              { icon: Globe, name: "My website", host: siteHost, url: `https://${siteHost}`, id: "site" },
            ].map((l) => (
              <div key={l.id} className={`${card} space-y-3 !rounded-[24px] p-4`} data-testid={`link-${l.id}`}>
                <div className="flex items-center gap-3">
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-[18px] bg-gold/15 text-[#8a6d0b] dark:text-gold"><l.icon className="h-7 w-7" /></span>
                  <div className="min-w-0"><p className="text-[21px] font-black text-ink">{l.name}</p><p className="break-all text-[16px] font-bold text-ink-500">{l.host}</p></div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <a href={l.url} target="_blank" rel="noreferrer" className={ghostBtn}><ExternalLink className="h-[22px] w-[22px]" /> Open</a>
                  <button type="button" onClick={() => void shareLink(l.url, store.name)} className={ghostBtn}><Share2 className="h-[22px] w-[22px]" /> Share</button>
                </div>
              </div>
            ))}
          </div>
        </BottomSheet>
      )}


      {activeTab === "elite" && (
        <div className="space-y-4" data-testid="elite">
          {!(isElite && eliteOpen) && (
            <PageHeader title="Elite" onBack={backHome}
              right={isElite ? <span className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-gold px-4 text-[17px] font-black text-ink-gold"><Crown className="h-5 w-5" /> On</span> : undefined} />
          )}
          {!isElite && (
            <div className="relative space-y-4 overflow-hidden rounded-[28px] border-[1.5px] border-gold/50 bg-black p-5 text-white" data-testid="elite-upsell">
              <div aria-hidden className="pointer-events-none absolute -right-[70px] -top-[70px] h-[220px] w-[220px] rounded-full bg-[radial-gradient(circle,rgb(var(--gold)/0.4),transparent_70%)]" />
              <span className="relative grid h-[84px] w-[84px] place-items-center rounded-[24px] bg-gold text-ink-gold"><Crown className="h-11 w-11" /></span>
              <div className="relative">
                <p className="text-[27px] font-black leading-tight">Merchant Elite</p>
                <p className="mt-1 text-[22px] font-black text-gold">{isProFree ? "Free for now" : ugx(elitePrice)} {!isProFree && <span className="text-[17px] font-bold text-white/70">/ month</span>}</p>
                <p className="mt-1 text-[17px] font-semibold text-white/70">{settings?.eliteCommissionPercent ?? 5}% fee instead of {settings?.commissionPercent ?? 10}%</p>
              </div>
              <div className="relative grid grid-cols-2 gap-2.5">
                {([[BarChart3, "Profit"], [ShoppingBag, "Till"], [Building2, "Outlets"], [Tag, "Promos"], [Users, "VIP list"], [Download, "Digital"]] as const).map(([Icon, t]) => (
                  <span key={t} className="flex min-h-[60px] min-w-0 items-center gap-2.5 rounded-[18px] bg-white/10 px-3.5 text-[18px] font-black"><Icon className="h-6 w-6 shrink-0 text-gold" /><span className="truncate">{t}</span></span>
                ))}
              </div>
              <button type="button" onClick={() => router.push("/store/plans?tier=elite")} disabled={settings?.eliteEnabled === false} data-testid="elite-upgrade"
                className="relative flex min-h-16 w-full items-center justify-center gap-2.5 rounded-[20px] bg-gold text-[20px] font-black text-ink-gold active:scale-[.98] disabled:opacity-50">
                <Crown className="h-6 w-6" /> {settings?.eliteEnabled === false ? "Paused for now" : "Upgrade"}
              </button>
            </div>
          )}

          {isElite && !eliteOpen && (
            <div className="space-y-5" data-testid="elite-tools">
              {eliteTools.map((g) => (
                <section key={g.group} className="space-y-3">
                  <h2 className="flex items-center gap-2 text-[16px] font-black uppercase tracking-[.06em] text-ink-500">{g.group}</h2>
                  <div className="grid grid-cols-2 gap-3">
                    {g.items.map((t) => (
                      <button key={t.id} type="button" onClick={() => openTool(t.id)} data-testid={`elite-tool-${t.id}`}
                        className={`${card} relative flex min-h-[116px] min-w-0 flex-col items-start justify-between gap-2.5 !rounded-[24px] p-3.5 text-left active:scale-[.98]`}>
                        {t.count ? <CornerBadge n={t.count} /> : null}
                        <span className="grid h-[50px] w-[50px] place-items-center rounded-[16px] bg-gold/15 text-[#8a6d0b] dark:text-gold"><t.icon className="h-[26px] w-[26px]" /></span>
                        <span className="block max-w-full break-words text-[18px] font-black leading-tight text-ink">{t.label}</span>
                      </button>
                    ))}
                    {g.group === "Sell" && (
                      <Link href="/reports" data-testid="elite-tool-statements"
                        className={`${card} relative flex min-h-[116px] min-w-0 flex-col items-start justify-between gap-2.5 !rounded-[24px] p-3.5 text-left active:scale-[.98]`}>
                        <span className="grid h-[50px] w-[50px] place-items-center rounded-[16px] bg-gold/15 text-[#8a6d0b] dark:text-gold"><FileText className="h-[26px] w-[26px]" /></span>
                        <span className="block text-[18px] font-black leading-tight text-ink">Statements</span>
                      </Link>
                    )}
                  </div>
                </section>
              ))}
            </div>
          )}

          {isElite && eliteOpen && (
          <>
          <PageHeader title={currentTool?.label ?? "Elite"} onBack={closeTool} testId="elite-tool-header" />
          {/* ELITE SECTION 1: EXECUTIVE P&L & MARGIN ANALYTICS */}
          {eliteSection === "overview" && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-base text-ink flex items-center gap-2">
                      <BarChart3 className="h-4.5 w-4.5 text-gold" />
                      <span>Recorded POS sales & cost estimates</span>
                    </h3>
                    <p className="text-xs text-ink-500">
                      All-time recorded POS sales. Costs use current product costs; fees are estimates. Online orders, refunds, tax and operating expenses are excluded.
                    </p>
                  </div>
                  <span className="rounded-full bg-gold/15 px-3 py-1 text-xs font-black text-gold">
                    {analytics?.netMarginPercent == null ? (analytics?.costsComplete === false ? "Costs incomplete" : "No recorded POS sales") : `${analytics.netMarginPercent}% estimated margin`}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3">
                    <span className="text-[10px] font-bold uppercase text-ink-500">Recorded POS sales</span>
                    <p className="mt-1 font-mono text-sm font-black text-ink">{ugx(analytics?.grossRevenueUgx ?? 0)}</p>
                  </div>
                  <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3">
                    <span className="text-[10px] font-bold uppercase text-ink-500">Est. COGS</span>
                    <p className="mt-1 font-mono text-sm font-bold text-ink-500">{analytics?.estimatedCogsUgx == null ? "Unavailable" : ugx(analytics.estimatedCogsUgx)}</p>
                  </div>
                  <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3">
                    <span className="text-[10px] font-bold uppercase text-ink-500">Estimated platform fee</span>
                    <p className="mt-1 font-mono text-sm font-bold text-ink-500">{ugx(analytics?.platformCommissionUgx ?? 0)}</p>
                  </div>
                  <div className="rounded-2xl bg-gold/15 p-3">
                    <span className="text-[10px] font-bold uppercase text-gold">Est. contribution</span>
                    <p className="mt-1 font-mono text-sm font-black text-ink">{analytics?.netMarginUgx == null ? "Unavailable" : ugx(analytics.netMarginUgx)}</p>
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 border-t border-[var(--border-faint)] pt-3 text-center">
                  <div>
                    <p className="text-lg font-black text-ink">{analytics?.totalStockUnits ?? 0}</p>
                    <p className="text-[10px] font-semibold text-ink-500">Total Stock Units</p>
                  </div>
                  <div>
                    <p className="text-lg font-black text-gold">{analytics?.lowStockCount ?? 0}</p>
                    <p className="text-[10px] font-semibold text-ink-500">Low-Stock Alerts</p>
                  </div>
                  <div>
                    <p className="font-mono text-xs font-black text-ink mt-1">{ugx(analytics?.b2bPipelineUgx ?? 0)}</p>
                    <p className="text-[10px] font-semibold text-ink-500">B2B Quote Pipeline</p>
                  </div>
                  <div>
                    <p className="font-mono text-xs font-black text-gold mt-1">{ugx(analytics?.posRevenueUgx ?? 0)}</p>
                    <p className="text-[10px] font-semibold text-ink-500">Walk-In POS ({analytics?.posSalesCount ?? 0})</p>
                  </div>
                  <div>
                    <p className="text-lg font-black text-ink">{analytics?.vipCustomersCount ?? crmSummary.vipCount}</p>
                    <p className="text-[10px] font-semibold text-ink-500">VIP & B2B Buyers</p>
                  </div>
                  <div>
                    <p className="font-mono text-xs font-black text-ink mt-1">{ugx(analytics?.loyaltyBalanceLiabilityUgx ?? crmSummary.totalLoyaltyBalanceUgx)}</p>
                    <p className="text-[10px] font-semibold text-ink-500">VIP Points Balance</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ELITE SECTION 1B: OMNICHANNEL IN-STORE POS REGISTER */}
          {eliteSection === "pos" && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-base text-ink">Omnichannel In-Store POS Register</h3>
                    <p className="text-xs text-ink-500">
                      Record a walk-in sale after independently confirming payment. Selecting a tender does not collect money. Stock and loyalty update together.
                    </p>
                  </div>
                  <span className="rounded-full bg-gold/15 px-3 py-1 text-[10px] font-black uppercase text-gold">
                    Live Stock Sync
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-xs font-semibold text-ink-500">Checkout Branch</label>
                    <Select
                      aria-label="POS Checkout Branch"
                      value={posOutletId}
                      onValueChange={(val) => setPosOutletId(val)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    >
                      <option value="">Main Store Inventory</option>
                      {outlets.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({o.code})
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-ink-500">Product Item</label>
                    <Select
                      aria-label="POS Product Item"
                      value={posProductId}
                      onValueChange={(val) => setPosProductId(val)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title} ({ugx(p.price)} · {p.inventory_quantity} left)
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <label htmlFor="store-field-3" className="text-xs font-semibold text-ink-500">Quantity</label>
                    <input id="store-field-3"
                      type="number"
                      min={1}
                      value={posQty}
                      onChange={(e) => setPosQty(e.target.value)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="store-field-4" className="text-xs font-semibold text-ink-500">Customer Phone (for VIP Loyalty)</label>
                    <input id="store-field-4"
                      type="text"
                      value={posCustomerPhone}
                      onChange={(e) => setPosCustomerPhone(e.target.value)}
                      placeholder="e.g. +256 772 123456"
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="store-field-5" className="text-xs font-semibold text-ink-500">Customer Name (Optional)</label>
                    <input id="store-field-5"
                      type="text"
                      value={posCustomerName}
                      onChange={(e) => setPosCustomerName(e.target.value)}
                      placeholder="e.g. Grace Nakato"
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-xs font-semibold text-ink-500">Payment Tender</label>
                    <Select
                      aria-label="POS Payment Tender"
                      value={posPaymentMethod}
                      onValueChange={(val) => setPosPaymentMethod(val as typeof posPaymentMethod)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    >
                      <option value="peebee_code">⚡ Peebee Merchant Code</option>
                      <option value="momo">📱 Mobile Money</option>
                      <option value="cash">💵 Cash at Counter</option>
                    </Select>
                  </div>
                  <div>
                    <label htmlFor="store-field-6" className="text-xs font-semibold text-ink-500">Counter Discount (UGX)</label>
                    <input id="store-field-6"
                      type="number"
                      min={0}
                      value={posDiscountUgx}
                      onChange={(e) => setPosDiscountUgx(e.target.value)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="store-field-7" className="text-xs font-semibold text-ink-500">Redeem Loyalty Points (UGX)</label>
                    <input id="store-field-7"
                      type="number"
                      min={0}
                      value={posRedeemLoyaltyUgx}
                      onChange={(e) => setPosRedeemLoyaltyUgx(e.target.value)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCreatePosSale}
                  disabled={savingPosSale || products.length === 0}
                  className="w-full rounded-full bg-gold py-3 text-xs font-bold text-ink-gold shadow transition active:scale-98 disabled:opacity-50"
                >
                  {savingPosSale ? "Processing POS Checkout…" : "Complete Walk-In POS Sale & Sync Stock →"}
                </button>
              </div>

              {posSales.length > 0 && (
                <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-2.5">
                  <h4 className="text-xs font-bold uppercase text-ink-500">Recent Walk-In POS Receipts</h4>
                  {posSales.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg bg-gold/20 px-2 py-0.5 font-mono text-[10px] font-black text-gold">
                            {s.receipt_code}
                          </span>
                          <span className="font-bold text-ink">
                            {s.customer_name || s.customer_phone || "Walk-In Shopper"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[10px] text-ink-500">
                          {s.outlet_name || "Main Store"} · {s.payment_method.replace("_", " ").toUpperCase()}
                          {s.loyalty_earned_ugx > 0 ? ` · +${ugx(s.loyalty_earned_ugx)} VIP earned` : ""}
                          {s.loyalty_redeemed_ugx > 0 ? ` · -${ugx(s.loyalty_redeemed_ugx)} redeemed` : ""}
                        </p>
                      </div>
                      <span className="font-mono font-black text-ink">{ugx(s.total_amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ELITE SECTION 2: ONLINE STORE 2.0 THEME, CUSTOM DOMAIN & PIXELS */}
          {eliteSection === "theme" && (
            <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-base text-ink">Online Store 2.0 Theme & Custom Domain</h3>
                  <p className="text-xs text-ink-500">
                    Customize standalone storefront layout, hero banner, loyalty cashback, and tracking pixels
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewScreen("storefront");
                    setShowStorefrontPreview(true);
                  }}
                  className="flex items-center gap-1.5 rounded-full bg-gold/15 px-3 py-1.5 text-xs font-bold text-gold"
                >
                  <Eye className="h-3.5 w-3.5" /> Preview
                </button>
              </div>

              <div className="space-y-3">
                <div className="rounded-2xl border border-gold/30 bg-gold/10 p-3 text-xs">
                  <p className="font-bold text-ink">
                    Dedicated Storefront Subdomain: <span className="font-mono text-gold">https://{store.slug}.peebee.online</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-500">
                    Your custom Store 2.0 theme, brand accent, hero banner, and smart collections power your standalone{" "}
                    <span className="font-mono font-semibold">{store.slug}.peebee.online</span> site. The Peebee Customer App
                    maintains its unified Peebee UI while auto-syncing your products, inventory, and promotions in real time.
                  </p>
                </div>

                <div>
                  <label htmlFor="store-field-8" className="text-xs font-semibold text-ink-500">Optional Custom Domain Override (CNAME to {store.slug}.peebee.online)</label>
                  <input id="store-field-8"
                    type="text"
                    value={customDomain}
                    onChange={(e) => setCustomDomain(e.target.value)}
                    placeholder="e.g. shop.mybrand.ug"
                    className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-sm text-ink"
                  />
                  {store.custom_domain && Number(store.domain_verified || 0) === 1 && (
                    <p className="mt-1.5 text-[11px] font-bold text-emerald-600">✓ {store.custom_domain} is verified and serving your store.</p>
                  )}
                  {store.custom_domain && Number(store.domain_verified || 0) !== 1 && store.domain_verify_token && (
                    <div className="mt-2 space-y-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-[11px] text-ink">
                      <p className="font-bold">Prove you own {store.custom_domain}</p>
                      <p className="text-ink-500">Add this TXT record at your domain provider, then press Check now. It can take a few minutes to appear.</p>
                      <p className="break-all font-mono">_peebee-verify.{store.custom_domain}</p>
                      <p className="break-all font-mono">peebee-verify={store.domain_verify_token}</p>
                      <button type="button" onClick={handleVerifyDomain} disabled={verifyingDomain} className="rounded-full bg-gold px-4 py-2 text-xs font-black text-ink-gold disabled:opacity-60">
                        {verifyingDomain ? "Checking…" : "Check now"}
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-ink-500">Storefront Layout</label>
                    <Select
                      aria-label="Storefront Layout"
                      value={themeLayout}
                      onValueChange={(val) => setThemeLayout(val as "grid" | "editorial" | "compact")}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-sm text-ink"
                    >
                      <option value="grid">2-Column Modern Grid</option>
                      <option value="editorial">Editorial Lookbook (Fashion)</option>
                      <option value="compact">Rapid Aisle List (Supermarket)</option>
                    </Select>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-ink-500">Brand Accent Token</label>
                    <Select
                      aria-label="Brand Accent Token"
                      value={themeAccent}
                      onValueChange={(val) => setThemeAccent(val as "gold" | "ink" | "cream")}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-sm text-ink"
                    >
                      <option value="gold">Peebee Gold</option>
                      <option value="ink">Obsidian Ink</option>
                      <option value="cream">Warm Cream</option>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="store-field-9" className="text-xs font-semibold text-ink-500">Hero Banner Headline</label>
                    <input id="store-field-9"
                      type="text"
                      value={heroHeadline}
                      onChange={(e) => setHeroHeadline(e.target.value)}
                      placeholder="e.g. New Season Collection"
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-sm text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="store-field-10" className="text-xs font-semibold text-ink-500">Hero Subtitle</label>
                    <input id="store-field-10"
                      type="text"
                      value={heroSubheadline}
                      onChange={(e) => setHeroSubheadline(e.target.value)}
                      placeholder="e.g. Same-day Kampala delivery on all orders"
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-sm text-ink"
                    />
                  </div>
                </div>

                {/* VIP Loyalty Cashback */}
                <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="block text-xs font-bold text-ink flex items-center gap-1.5">
                        <Gift className="h-3.5 w-3.5 text-gold" /> Store VIP Loyalty Points & Cashback
                      </span>
                      <span className="text-[10px] text-ink-500">
                        Automatically reward repeat shoppers with store credit (Max{" "}
                        {settings?.eliteMaxLoyaltyCashbackPercent ?? 15}%)
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={loyaltyEnabled}
                      onChange={(e) => setLoyaltyEnabled(e.target.checked)}
                      className="h-4 w-4 accent-gold"
                    />
                  </div>
                  {loyaltyEnabled && (
                    <div>
                      <label htmlFor="store-field-11" className="text-[11px] font-semibold text-ink-500">Cashback Reward (%)</label>
                      <input id="store-field-11"
                        type="number"
                        min={1}
                        max={settings?.eliteMaxLoyaltyCashbackPercent ?? 15}
                        value={loyaltyCashback}
                        onChange={(e) => setLoyaltyCashback(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2 text-xs text-ink"
                      />
                    </div>
                  )}
                </div>

                {/* Retargeting Pixels */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="store-field-12" className="text-xs font-semibold text-ink-500">Meta / Instagram Pixel ID</label>
                    <input id="store-field-12"
                      type="text"
                      value={metaPixelId}
                      onChange={(e) => setMetaPixelId(e.target.value)}
                      placeholder="e.g. 1092837465"
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="store-field-13" className="text-xs font-semibold text-ink-500">TikTok Pixel ID</label>
                    <input id="store-field-13"
                      type="text"
                      value={tiktokPixelId}
                      onChange={(e) => setTiktokPixelId(e.target.value)}
                      placeholder="e.g. C9A8B7D6E5"
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-xs text-ink"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSaveTheme}
                  disabled={savingTheme}
                  className="w-full rounded-full bg-gold py-3 text-xs font-bold text-ink-gold shadow transition active:scale-98 disabled:opacity-50"
                >
                  {savingTheme ? "Saving Storefront 2.0…" : "Save Theme, Domain & Loyalty Settings"}
                </button>
              </div>
            </div>
          )}

          {/* ELITE SECTION 3: SMART & MANUAL COLLECTIONS */}
          {eliteSection === "collections" && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-3">
                <h3 className="font-bold text-base text-ink">Smart Automated Collections</h3>
                <p className="text-xs text-ink-500">
                  Group products automatically by price cap, category, badge, or stock level (Shopify Smart Collections)
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="store-field-14" className="text-xs font-semibold text-ink-500">Collection Title</label>
                    <input id="store-field-14"
                      type="text"
                      value={colTitle}
                      onChange={(e) => setColTitle(e.target.value)}
                      placeholder="e.g. Under UGX 50,000 Deals"
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-sm text-ink"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-ink-500">Collection Type</label>
                    <Select
                      aria-label="Collection Type"
                      value={colKind}
                      onValueChange={(val) => setColKind(val as "smart" | "manual")}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-sm text-ink"
                    >
                      <option value="smart">⚡ Smart Rule-Based</option>
                      <option value="manual">📌 Manual Curated</option>
                    </Select>
                  </div>
                </div>

                {colKind === "smart" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-ink-500">Auto-Match Condition</label>
                      <Select
                        aria-label="Auto-Match Condition"
                        value={colRuleField}
                        onValueChange={(val) => setColRuleField(val as typeof colRuleField)}
                        className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-sm text-ink"
                      >
                        <option value="price_lte">Price ≤ (UGX)</option>
                        <option value="price_gte">Price ≥ (UGX)</option>
                        <option value="category">Category matches</option>
                        <option value="badge">Badge matches</option>
                        <option value="in_stock">Currently in stock</option>
                      </Select>
                    </div>
                    {colRuleField !== "in_stock" && (
                      <div>
                        <label htmlFor="store-field-15" className="text-xs font-semibold text-ink-500">Target Value</label>
                        <input id="store-field-15"
                          type="text"
                          value={colRuleValue}
                          onChange={(e) => setColRuleValue(e.target.value)}
                          placeholder="50000 or Organic"
                          className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-sm text-ink"
                        />
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCreateCollection}
                  disabled={savingCol || !colTitle.trim()}
                  className="w-full rounded-full bg-gold py-3 text-xs font-bold text-ink-gold shadow transition active:scale-98 disabled:opacity-50"
                >
                  {savingCol ? "Creating Collection…" : "+ Create Smart Collection"}
                </button>
              </div>

              {collections.length > 0 && (
                <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-2.5">
                  <h4 className="text-xs font-bold uppercase text-ink-500">Active Storefront Collections</h4>
                  {collections.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs"
                    >
                      <div>
                        <span className="font-bold text-ink">{c.title}</span>
                        <p className="text-[10px] text-ink-500">
                          {c.kind === "smart" ? `Smart Rule: ${c.rule_field} ${c.rule_value || ""}` : "Manual"} ·{" "}
                          <strong className="text-gold">{c.matching_products_count ?? 0} products matched</strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteCollection(c.id)}
                        className="text-red-500 hover:text-red-700 p-1"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ELITE SECTION 4: PROMOTIONS, COUPON CODES & BOGO ENGINE */}
          {eliteSection === "discounts" && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-3">
                <h3 className="font-bold text-base text-ink">Promotions, Coupon Codes & BOGO Engine</h3>
                <p className="text-xs text-ink-500">
                  Create checkout discount codes, automatic cart spend rewards, or merchant-subsidized free delivery
                </p>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="store-field-16" className="text-xs font-semibold text-ink-500">Promo Code</label>
                    <input id="store-field-16"
                      type="text"
                      value={discCode}
                      onChange={(e) => setDiscCode(e.target.value.toUpperCase())}
                      placeholder="e.g. KAMPALA20"
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 font-mono text-sm font-bold text-ink uppercase"
                    />
                  </div>
                  <div>
                    <label htmlFor="store-field-17" className="text-xs font-semibold text-ink-500">Campaign Title</label>
                    <input id="store-field-17"
                      type="text"
                      value={discTitle}
                      onChange={(e) => setDiscTitle(e.target.value)}
                      placeholder="e.g. Weekend Flash Sale"
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 py-2.5 text-sm text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-xs font-semibold text-ink-500">Discount Type</label>
                    <Select
                      aria-label="Discount Type"
                      value={discKind}
                      onValueChange={(val) => setDiscKind(val as typeof discKind)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    >
                      <option value="percent">% Percentage Off</option>
                      <option value="fixed">Fixed UGX Off</option>
                      <option value="free_delivery">Free Delivery</option>
                      <option value="bogo">Buy 1 Get 1 (BOGO)</option>
                    </Select>
                  </div>

                  <div>
                    <label htmlFor="store-field-18" className="text-xs font-semibold text-ink-500">
                      {discKind === "percent" ? "Percent (%)" : "Value (UGX)"}
                    </label>
                    <input id="store-field-18"
                      type="number"
                      disabled={discKind === "free_delivery"}
                      value={discKind === "free_delivery" ? 0 : discValue}
                      onChange={(e) => setDiscValue(e.target.value)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>

                  <div>
                    <label htmlFor="store-field-19" className="text-xs font-semibold text-ink-500">Min Spend (UGX)</label>
                    <input id="store-field-19"
                      type="number"
                      value={discMinOrder}
                      onChange={(e) => setDiscMinOrder(e.target.value)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={discAuto}
                    onChange={(e) => setDiscAuto(e.target.checked)}
                    className="h-4 w-4 accent-gold"
                  />
                  <span>Apply automatically at checkout when minimum cart spend is reached</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                  <input type="checkbox" checked={discPublic} onChange={(e) => setDiscPublic(e.target.checked)} className="h-4 w-4 accent-gold" />
                  <span>List this code on my web store (otherwise customers need to be given it)</span>
                </label>

                <div>
                  <label htmlFor="store-field-20" className="text-xs font-semibold text-ink-500">Ends on (optional)</label>
                  <DatePicker id="store-field-20" value={discExpires} onValueChange={(__val) => setDiscExpires(__val)} className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink" />
                </div>

                <button
                  type="button"
                  onClick={handleCreateDiscount}
                  disabled={savingDisc || !discCode.trim() || !discTitle.trim()}
                  className="w-full rounded-full bg-gold py-3 text-xs font-bold text-ink-gold shadow transition active:scale-98 disabled:opacity-50"
                >
                  {savingDisc ? "Saving Promo…" : "+ Launch Discount Campaign"}
                </button>
              </div>

              {discounts.length > 0 && (
                <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-2.5">
                  <h4 className="text-xs font-bold uppercase text-ink-500">Active Promotions</h4>
                  {discounts.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg bg-gold px-2 py-0.5 font-mono text-[11px] font-black text-ink-gold">
                            {d.code}
                          </span>
                          <span className="font-bold text-ink">{d.title}</span>
                        </div>
                        <p className="mt-1 text-[10px] text-ink-500">
                          {d.kind === "percent"
                            ? `${d.value}% OFF`
                            : d.kind === "fixed"
                              ? `${ugx(d.value)} OFF`
                              : d.kind === "free_delivery"
                                ? "Free Delivery"
                                : "BOGO Offer"}{" "}
                          · Min order {ugx(d.min_order_amount)} {d.is_automatic ? "· Auto-applied" : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteDiscount(d.id)}
                        className="text-red-500 hover:text-red-700 p-1"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ELITE SECTION 5: MULTI-OUTLET INVENTORY MATRIX */}
          {eliteSection === "inventory" && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-3">
                <h3 className="font-bold text-base text-ink">Multi-Outlet Branch Stock Matrix</h3>
                <p className="text-xs text-ink-500">
                  Assign stock quantities per physical branch (`merchant_outlets`) for intelligent nearest-branch boda
                  and matatu dispatch
                </p>

                {outlets.length === 0 ? (
                  <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-xs text-ink-500">
                    No physical outlets found.{" "}
                    <Link href="/outlets" className="font-bold text-gold underline">
                      Create an outlet branch
                    </Link>{" "}
                    to track multi-location inventory.
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="text-xs font-semibold text-ink-500">Physical Branch</label>
                        <Select
                          aria-label="Physical Branch"
                          value={selectedInvOutlet}
                          onValueChange={(val) => setSelectedInvOutlet(val)}
                          className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                        >
                          {outlets.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.name} ({o.code})
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-ink-500">Product SKU</label>
                        <Select
                          aria-label="Product SKU"
                          value={selectedInvProduct}
                          onValueChange={(val) => setSelectedInvProduct(val)}
                          className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div>
                        <label htmlFor="store-field-21" className="text-xs font-semibold text-ink-500">Branch Qty</label>
                        <input id="store-field-21"
                          type="number"
                          min={0}
                          value={invQuantity}
                          onChange={(e) => setInvQuantity(e.target.value)}
                          className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleSaveOutletInventory}
                      disabled={savingInv || !selectedInvOutlet || !selectedInvProduct}
                      className="w-full rounded-full bg-gold py-3 text-xs font-bold text-ink-gold shadow transition active:scale-98 disabled:opacity-50"
                    >
                      {savingInv ? "Syncing Branch Stock…" : "Update Branch Stock & Sync Catalog Total"}
                    </button>
                  </div>
                )}
              </div>

              {outlets.length >= 2 && (
                <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-3">
                  <h4 className="text-sm font-bold text-ink">Branch-to-Branch Stock Transfer</h4>
                  <p className="text-xs text-ink-500">
                    Move units between physical outlets with an auditable stock ledger
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="text-xs font-semibold text-ink-500">Product</label>
                      <Select
                        aria-label="Transfer Product"
                        value={transferProductId}
                        onValueChange={(val) => setTransferProductId(val)}
                        className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-ink-500">From Branch</label>
                      <Select
                        aria-label="Transfer From Branch"
                        value={transferFromOutletId}
                        onValueChange={(val) => setTransferFromOutletId(val)}
                        className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                      >
                        {outlets.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-ink-500">To Branch</label>
                      <Select
                        aria-label="Transfer To Branch"
                        value={transferToOutletId}
                        onValueChange={(val) => setTransferToOutletId(val)}
                        className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                      >
                        {outlets.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label htmlFor="store-field-22" className="text-xs font-semibold text-ink-500">Transfer Qty</label>
                      <input id="store-field-22"
                        type="number"
                        min={1}
                        value={transferQty}
                        onChange={(e) => setTransferQty(e.target.value)}
                        className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCreateStockTransfer}
                    disabled={savingTransfer || transferFromOutletId === transferToOutletId}
                    className="w-full rounded-full bg-gold py-2.5 text-xs font-bold text-ink-gold shadow transition active:scale-98 disabled:opacity-50"
                  >
                    {savingTransfer ? "Moving Stock…" : "Transfer Stock Between Branches →"}
                  </button>
                </div>
              )}

              {outletInventory.length > 0 && (
                <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-2.5">
                  <h4 className="text-xs font-bold uppercase text-ink-500">Live Stock by Branch</h4>
                  {outletInventory.map((row, idx) => (
                    <div
                      key={row.id || idx}
                      className="flex items-center justify-between rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs"
                    >
                      <div>
                        <span className="font-bold text-ink">{row.product_title || "Product"}</span>
                        <p className="text-[10px] text-ink-500">Branch: {row.outlet_name}</p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 font-mono text-xs font-black ${
                          row.quantity <= row.low_stock_threshold
                            ? "bg-red-500/15 text-red-600"
                            : "bg-gold/15 text-gold"
                        }`}
                      >
                        {row.quantity} units
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {stockTransfers.length > 0 && (
                <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-2.5">
                  <h4 className="text-xs font-bold uppercase text-ink-500">Branch Transfer Audit Log</h4>
                  {stockTransfers.map((trf) => (
                    <div
                      key={trf.id}
                      className="flex items-center justify-between rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs"
                    >
                      <div>
                        <span className="font-bold text-ink">{trf.product_title || "Product"}</span>
                        <p className="text-[10px] text-ink-500">
                          {trf.from_outlet_name || trf.from_outlet_id} → {trf.to_outlet_name || trf.to_outlet_id}
                        </p>
                      </div>
                      <span className="rounded-full bg-gold/15 px-2.5 py-1 font-mono text-xs font-black text-gold">
                        {trf.quantity} moved
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ELITE SECTION 6: B2B WHOLESALE & DRAFT ORDERS */}
          {eliteSection === "b2b" && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-3">
                <h3 className="font-bold text-base text-ink">B2B Wholesale & Draft Orders (Merchant Elite)</h3>
                <p className="text-xs text-ink-500">
                  Create custom wholesale quotes with negotiated unit pricing, Net-7/14/30 credit terms, and 1-tap
                  WhatsApp payment links
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="store-field-23" className="text-xs font-semibold text-ink-500">Buyer Contact Name</label>
                    <input id="store-field-23"
                      type="text"
                      value={b2bCustomerName}
                      onChange={(e) => setB2bCustomerName(e.target.value)}
                      placeholder="e.g. Sarah Namubiru"
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="store-field-24" className="text-xs font-semibold text-ink-500">Business / Kiosk Name</label>
                    <input id="store-field-24"
                      type="text"
                      value={b2bCompany}
                      onChange={(e) => setB2bCompany(e.target.value)}
                      placeholder="e.g. Ntinda Mini Mart"
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="store-field-25" className="text-xs font-semibold text-ink-500">WhatsApp / Phone</label>
                    <input id="store-field-25"
                      type="text"
                      value={b2bPhone}
                      onChange={(e) => setB2bPhone(e.target.value)}
                      placeholder="+256 772..."
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-xs font-semibold text-ink-500">Product</label>
                    <Select
                      aria-label="B2B Product"
                      value={b2bProductId}
                      onValueChange={(val) => {
                        setB2bProductId(val);
                        const found = products.find((p) => p.id === val);
                        if (found) setB2bUnitPrice(String(Math.round(found.price * 0.85)));
                      }}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title} (Retail {ugx(p.price)})
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label htmlFor="store-field-26" className="text-xs font-semibold text-ink-500">Wholesale Unit Price (UGX)</label>
                    <input id="store-field-26"
                      type="number"
                      value={b2bUnitPrice}
                      onChange={(e) => setB2bUnitPrice(e.target.value)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="store-field-27" className="text-xs font-semibold text-ink-500">Case / Carton Quantity</label>
                    <input id="store-field-27"
                      type="number"
                      min={1}
                      value={b2bQty}
                      onChange={(e) => setB2bQty(e.target.value)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-semibold text-ink-500">Payment Terms</label>
                    <Select
                      aria-label="Payment Terms"
                      value={b2bTerms}
                      onValueChange={(val) => setB2bTerms(val as typeof b2bTerms)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    >
                      <option value="immediate">Due on Receipt (1-Tap Escrow)</option>
                      <option value="net_7">Net 7 Days Credit</option>
                      <option value="net_14">Net 14 Days Credit</option>
                      <option value="net_30">Net 30 Days Credit</option>
                    </Select>
                  </div>
                  <div>
                    <label htmlFor="store-field-28" className="text-xs font-semibold text-ink-500">Extra Invoice Discount (UGX)</label>
                    <input id="store-field-28"
                      type="number"
                      min={0}
                      value={b2bDiscountUgx}
                      onChange={(e) => setB2bDiscountUgx(e.target.value)}
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2.5 text-xs text-ink"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCreateDraftOrder}
                  disabled={savingDraft || !b2bCustomerName.trim() || products.length === 0}
                  className="w-full rounded-full bg-gold py-3 text-xs font-bold text-ink-gold shadow transition active:scale-98 disabled:opacity-50"
                >
                  {savingDraft ? "Generating B2B Invoice…" : "Create Wholesale Draft Order & Payment Link →"}
                </button>
              </div>

              {draftOrders.length > 0 && (
                <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-2.5">
                  <h4 className="text-xs font-bold uppercase text-ink-500">B2B Wholesale Quotes & Invoices</h4>
                  {draftOrders.map((drf) => (
                    <div
                      key={drf.id}
                      className="flex items-center justify-between rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs"
                    >
                      <div>
                        <span className="font-bold text-ink">
                          {drf.customer_company ? `${drf.customer_company} (${drf.customer_name})` : drf.customer_name}
                        </span>
                        <p className="text-[10px] text-ink-500">
                          {drf.payment_terms.replace("_", " ").toUpperCase()} · {drf.items?.length || 1} line item(s)
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="block font-mono font-black text-gold">{ugx(drf.total_amount)}</span>
                        <span className="text-[10px] font-bold uppercase text-green-600">{drf.status}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ELITE SECTION 7: VIP CUSTOMER CRM & LOYALTY LEDGER */}
          {eliteSection === "crm" && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-base text-ink">VIP Customer CRM & Loyalty Cashback Ledger</h3>
                    <p className="text-xs text-ink-500">
                      Buyer and loyalty totals across this store’s recorded storefront, marketplace and walk-in POS customers.
                    </p>
                  </div>
                  <span className="rounded-full bg-gold/15 px-3 py-1 text-xs font-black text-gold">
                    {crmError && !crmPage ? "Totals unavailable" : `${crmSummary.totalCustomers} Buyers`}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3">
                    <span className="text-[10px] font-bold uppercase text-gold">VIP Tier Buyers</span>
                    <p className="mt-1 text-lg font-black text-ink">{crmError && !crmPage ? "—" : crmSummary.vipCount}</p>
                  </div>
                  <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3">
                    <span className="text-[10px] font-bold uppercase text-ink-500">Repeat Buyers</span>
                    <p className="mt-1 text-lg font-black text-ink">{crmError && !crmPage ? "—" : crmSummary.repeatCount}</p>
                  </div>
                  <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3">
                    <span className="text-[10px] font-bold uppercase text-ink-500">Points Available</span>
                    <p className="mt-1 font-mono text-sm font-black text-gold">
                      {crmError && !crmPage ? "—" : ugx(crmSummary.totalLoyaltyBalanceUgx)}
                    </p>
                  </div>
                </div>

                {crmError && <p role="alert" className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs">{crmError} <button type="button" className="font-bold underline" onClick={() => void loadCrmPage(crmPage?.offset ?? 0)} disabled={crmPageBusy || loading}>Retry</button></p>}
                {crmCustomers.length === 0 && !crmError ? (
                  <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-xs text-ink-500">
                    {crmPage && crmPage.offset > 0 ? "No buyers on this page. Return to the previous page or refresh the directory." : "Customer profiles and VIP loyalty points populate as shoppers purchase on your dedicated storefront, Peebee app or walk-in POS register."}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {crmCustomers.length > 0 && <p role="status" className="text-xs text-ink-500">
                      Showing {(crmPage?.offset ?? 0) + 1}–{(crmPage?.offset ?? 0) + crmCustomers.length} of {crmSummary.totalCustomers} recorded buyers, ordered by spend. Totals cover all recorded buyers; rankings may change as new sales arrive.
                    </p>}
                    {crmCustomers.map((cust) => (
                      <div
                        key={cust.id}
                        className="flex items-center justify-between rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-ink">
                              {cust.customer_name || cust.customer_phone}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${
                                cust.tier === "vip" || cust.tier === "b2b"
                                  ? "bg-gold text-ink-gold"
                                  : "bg-[rgb(var(--surface-card))] text-ink-500"
                              }`}
                            >
                              {cust.tier}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10px] text-ink-500">
                            {cust.customer_phone} · {cust.orders_count} order(s) · Total spent {ugx(cust.total_spent_ugx)}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="block font-mono font-black text-gold">
                            {ugx(cust.points_balance_ugx)}
                          </span>
                          <span className="text-[10px] text-ink-500">Loyalty credit</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {crmPage && (crmPage.offset > 0 || crmPage.hasMore) && <div className="flex justify-between gap-3">
                  <button type="button" disabled={crmPageBusy || loading || crmPage.offset === 0} className="rounded-xl border border-[var(--border-faint)] px-4 py-2 text-sm disabled:opacity-40" onClick={() => void loadCrmPage(Math.max(0, crmPage.offset - crmPage.limit))}>Previous</button>
                  <button type="button" disabled={crmPageBusy || loading || !crmPage.hasMore} className="rounded-xl border border-[var(--border-faint)] px-4 py-2 text-sm disabled:opacity-40" onClick={() => void loadCrmPage(crmPage.offset + crmPage.limit)}>{crmPageBusy ? "Loading…" : "Next"}</button>
                </div>}
              </div>
            </div>
          )}

          {/* ELITE SECTION: DYNAMIC DIGITAL PRODUCTS MANAGEMENT */}
          {eliteSection === "digital" && store.permissions?.manage_digital === false && <p role="status" className="home-card">Your team role cannot manage digital products. Ask the business owner for access.</p>}
          {eliteSection === "digital" && store.permissions?.manage_digital !== false && (
            <div className="space-y-5">
              {/* Top Digital Stats Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">Digital SKUs</span>
                  <div className="mt-1 font-serif text-xl font-black text-ink">{digitalProducts.length}</div>
                  <span className="text-[10px] text-ink-400">PDFs, Keys, Templates</span>
                </div>
                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">Downloads Served</span>
                  <div className="mt-1 font-serif text-xl font-black text-emerald-600">
                    {digitalProducts.reduce((sum, p) => sum + (p.downloads_count || 0), 0)}
                  </div>
                  <span className="text-[10px] text-ink-400">Secure token downloads</span>
                </div>
                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">Digital Sales</span>
                  <div className="mt-1 font-serif text-xl font-black text-gold">
                    {ugx(digitalProducts.reduce((sum, p) => sum + (p.sales_count || 0) * (p.price_ugx || 0), 0))}
                  </div>
                  <span className="text-[10px] text-ink-400">Zero physical delivery cost</span>
                </div>
                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">Active Fulfillments</span>
                  <div className="mt-1 font-serif text-xl font-black text-ink">{digitalFulfillments.length}</div>
                  <span className="text-[10px] text-ink-400">Customer license passes</span>
                </div>
              </div>

              {/* Action Bar */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="font-bold text-base text-ink">Dynamic Digital Products Manager</h3>
                  <p className="text-xs text-ink-500">
                    Sell downloadable guides, templates, software license keys, and educational presets with instant automated delivery.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewDigitalProduct(!showNewDigitalProduct)}
                  className="flex items-center gap-2 rounded-full bg-gold px-4 py-2 text-xs font-bold text-ink-gold shadow-sm transition active:scale-95"
                >
                  <Plus className="h-4 w-4" />
                  <span>{showNewDigitalProduct ? "Close Form" : "Add Digital Product"}</span>
                </button>
              </div>

              {/* Add Digital Product Form */}
              {showNewDigitalProduct && (
                <form
                  onSubmit={handleCreateDigitalProduct}
                  className="rounded-[24px] border border-gold/30 bg-[rgb(var(--surface-card))] p-5 shadow-md space-y-4 animate-in fade-in slide-in-from-top-2"
                >
                  <div className="flex items-center justify-between border-b border-[var(--border-faint)] pb-3">
                    <span className="font-bold text-sm text-ink flex items-center gap-2">
                      <Download className="h-4 w-4 text-gold" /> Create Digital Download or Software Key
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowNewDigitalProduct(false)}
                      className="text-ink-400 hover:text-ink text-xs"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="store-field-29" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Product Title</label>
                      <input id="store-field-29"
                        type="text"
                        required
                        value={digTitle}
                        onChange={(e) => setDigTitle(e.target.value)}
                        placeholder="e.g. Modern Poultry Farming Master Guide (PDF)"
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink font-semibold"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-30" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Product Kind</label>
                      <Select sizing="stretch" id="store-field-30" value={digKind} onValueChange={(__val) => setDigKind(__val as any)} className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink font-semibold">
                        <option value="download">File Download (PDF, ZIP, EPUB)</option>
                        <option value="license_key">Software License Key / Serial Code</option>
                        <option value="template">Spreadsheet / Design Template</option>
                        <option value="service">Digital Consultation / Coaching Session</option>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="store-field-31" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Price (UGX)</label>
                      <input id="store-field-31"
                        type="number"
                        required
                        min="0"
                        value={digPrice}
                        onChange={(e) => setDigPrice(e.target.value)}
                        placeholder="25000"
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-32" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Compare-At Price (UGX)</label>
                      <input id="store-field-32"
                        type="number"
                        min="0"
                        value={digCompareAt}
                        onChange={(e) => setDigCompareAt(e.target.value)}
                        placeholder="40000"
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-33" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Cover Image URL</label>
                      <input id="store-field-33"
                        type="url"
                        value={digCoverUrl}
                        onChange={(e) => setDigCoverUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="store-field-34" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Product Description</label>
                    <textarea id="store-field-34"
                      rows={2}
                      value={digDescription}
                      onChange={(e) => setDigDescription(e.target.value)}
                      placeholder="Detailed overview of what the customer will receive upon instant download..."
                      className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="store-field-35" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Download File URL (R2 / CDN / Google Drive)</label>
                      <input id="store-field-35"
                        type="url"
                        value={digFileUrl}
                        onChange={(e) => setDigFileUrl(e.target.value)}
                        placeholder="https://peebee.online/downloads/guide.pdf"
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-36" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">File Display Name</label>
                      <input id="store-field-36"
                        type="text"
                        value={digFileName}
                        onChange={(e) => setDigFileName(e.target.value)}
                        placeholder="poultry-master-guide-2026.pdf"
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink"
                      />
                    </div>
                  </div>

                  {digKind === "license_key" && (
                    <div>
                      <label htmlFor="store-field-37" className="block text-[11px] font-bold uppercase text-gold mb-1">
                        License Keys Pool (One key per line — automatically assigned to buyers)
                      </label>
                      <textarea id="store-field-37"
                        rows={3}
                        value={digLicenseKeys}
                        onChange={(e) => setDigLicenseKeys(e.target.value)}
                        placeholder={"KEY-PB-8841-A91X\nKEY-PB-9922-C44Z\nKEY-PB-3310-M77Q"}
                        className="w-full rounded-xl border border-gold/40 bg-[rgb(var(--surface-input))] p-2.5 text-xs font-mono text-ink"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="store-field-38" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Max Downloads Per Buyer (0 = Unlimited)</label>
                      <input id="store-field-38"
                        type="number"
                        min="0"
                        max="100"
                        value={digMaxDownloads}
                        onChange={(e) => setDigMaxDownloads(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs font-mono text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-39" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Token Expiry (Days, 0 = Never)</label>
                      <input id="store-field-39"
                        type="number"
                        min="0"
                        max="365"
                        value={digExpiryDays}
                        onChange={(e) => setDigExpiryDays(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs font-mono text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-40" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Delivery Instructions</label>
                      <input id="store-field-40"
                        type="text"
                        value={digDeliveryInstructions}
                        onChange={(e) => setDigDeliveryInstructions(e.target.value)}
                        placeholder="Click button or use SMS pass..."
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-faint)]">
                    <button
                      type="button"
                      onClick={() => setShowNewDigitalProduct(false)}
                      className="rounded-full px-4 py-2 text-xs font-bold text-ink-500 hover:text-ink"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingDigitalProduct}
                      className="rounded-full bg-gold px-6 py-2 text-xs font-black text-ink-gold shadow transition active:scale-95 disabled:opacity-60"
                    >
                      {savingDigitalProduct ? "Publishing…" : "Publish Digital Product →"}
                    </button>
                  </div>
                </form>
              )}

              {/* Live Digital Products Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {digitalProducts.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs flex flex-col justify-between space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="rounded-full bg-gold/15 text-gold px-2 py-0.5 text-[10px] font-bold uppercase">
                          {p.kind.replace("_", " ")}
                        </span>
                        <span className="font-mono text-xs font-black text-ink">{ugx(p.price_ugx)}</span>
                      </div>
                      <h4 className="font-bold text-sm text-ink line-clamp-1">{p.title}</h4>
                      {p.description && <p className="text-[11px] text-ink-500 line-clamp-2">{p.description}</p>}
                    </div>

                    <div className="pt-2 border-t border-[var(--border-faint)] flex items-center justify-between text-[11px] text-ink-400">
                      <div className="flex items-center gap-2">
                        <span>📥 {p.downloads_count || 0} dl</span>
                        <span>🛒 {p.sales_count || 0} sales</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {p.kind === "license_key" && (
                          <span className="font-mono" title="Licence keys left / sold">🔑 {p.license_keys_available ?? 0} left · {p.license_keys_issued ?? 0} sold</span>
                        )}
                        {p.file_name && !p.file_url && <span className="truncate max-w-[8rem]" title={p.file_name}>🔒 {p.file_name}</span>}
                        <label className="cursor-pointer text-gold font-bold hover:underline">
                          {p.file_name && !p.file_url ? "Replace file" : "Upload file"}
                          <input type="file" className="sr-only" onChange={(e) => { void handleUploadDigitalFile(p.id, e.target.files?.[0]); e.target.value = ""; }} />
                        </label>
                        {p.file_url && (
                          <a
                            href={p.file_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-gold font-bold hover:underline"
                          >
                            Test URL
                          </a>
                        )}
                        <button
                          type="button"
                          aria-label={`Delete ${p.title}`} onClick={() => handleDeleteDigitalProduct(p.id)}
                          className="text-red-500 hover:text-red-600 pl-2"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Customer Digital Fulfillments Audit Table */}
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-sm text-ink">Customer Digital Passes & License Keys</h4>
                  <span className="text-xs text-ink-400">{digitalFulfillments.length} issued</span>
                </div>

                {digitalFulfillments.length === 0 ? (
                  <p className="text-xs text-ink-400 py-4 text-center">No digital orders fulfilled yet.</p>
                ) : (
                  <div className="space-y-2">
                    {digitalFulfillments.map((f) => (
                      <div
                        key={f.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-ink">{f.customer_name || "Customer"}</span>
                            <span className="font-mono text-ink-500">({f.customer_phone})</span>
                            <span className="rounded bg-gold/15 text-gold px-1.5 py-0.2 text-[10px] font-mono">
                              link …{f.token_hint ?? "----"}
                            </span>
                          </div>
                          <div className="text-[11px] text-ink-500 mt-1 flex items-center gap-2">
                            <span>{f.digital_product_title}</span>
                            {f.license_key_issued && (
                              <span className="font-mono font-bold text-gold">Key: {f.license_key_issued}</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono text-[11px] text-ink-400">
                            {f.download_count} / {f.max_downloads} downloads
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              f.status === "active" ? "bg-emerald-500/15 text-emerald-600" : "bg-red-500/15 text-red-600"
                            }`}
                          >
                            {f.status}
                          </span>
                          {f.needs_manual_fulfilment && (
                            <button type="button" onClick={() => handleFulfilLicense(f.id)} className="text-[10px] text-gold font-bold hover:underline">
                              Add key
                            </button>
                          )}
                          {f.status === "active" && (
                            <button type="button" onClick={() => handleResendFulfillment(f.id)} className="text-[10px] text-ink-500 font-bold hover:underline">
                              Resend{f.sms_status ? ` (${f.sms_status})` : ""}
                            </button>
                          )}
                          {!f.refunded_at && Number(f.price_paid_ugx) > 0 && (
                            <button type="button" onClick={() => handleRefundFulfillment(f.id)} className="text-[10px] text-red-500 font-bold hover:underline">
                              Refund {ugx(Number(f.price_paid_ugx))}
                            </button>
                          )}
                          {f.status === "active" && (
                            <button
                              type="button"
                              onClick={() => handleRevokeFulfillment(f.id)}
                              className="text-[10px] text-red-500 font-bold hover:underline"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ELITE SECTION: ROBUST LMS & PEEBEE LEARN DIRECT SYNC */}
          {eliteSection === "lms" && store.permissions?.manage_digital === false && <p role="status" className="home-card">Your team role cannot manage courses. Ask the business owner for access.</p>}
          {eliteSection === "lms" && store.permissions?.manage_digital !== false && (
            <div className="space-y-5">
              {/* Header with Peebee Learn Sync Status */}
              <div className="rounded-[24px] border border-gold/40 bg-gradient-to-br from-black-900 via-neutral-900 to-black-900 p-5 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      Peebee Learn Engine Synced
                    </span>
                    <span className="font-mono text-xs text-gold">edu_courses · live</span>
                  </div>
                  <h3 className="font-serif text-xl font-black mt-1">Tier 3 Merchant Learning Management System (LMS)</h3>
                  <p className="text-xs text-neutral-300 mt-1 max-w-xl">
                    Create courses, masterclasses, video curricula, and quizzes. Students who purchase are instantly enrolled in the Peebee Learn player with automated progress tracking and certificates.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={syncingLearn}
                    onClick={handleSyncFromLearn}
                    className="flex items-center gap-2 rounded-full border border-gold/50 bg-gold/15 px-4 py-2 text-xs font-bold text-gold hover:bg-gold hover:text-ink-gold transition active:scale-95 disabled:opacity-50"
                  >
                    <span>{syncingLearn ? "Syncing Learn…" : "⟳ Sync with Peebee Learn"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNewCourse(!showNewCourse)}
                    className="flex items-center gap-2 rounded-full bg-gold px-4 py-2 text-xs font-black text-ink-gold shadow transition active:scale-95"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Create Masterclass</span>
                  </button>
                </div>
              </div>

              {/* LMS Metrics */}
              <LearningCreatorLink api={api} href={`/store/learning?store=${encodeURIComponent(store.id)}`} label="Create a course with AI" />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">Active Courses</span>
                  <div className="mt-1 font-serif text-xl font-black text-ink">{lmsCourses.length}</div>
                  <span className="text-[10px] text-ink-400">Masterclasses & Certifications</span>
                </div>
                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">Enrolled Students</span>
                  <div className="mt-1 font-serif text-xl font-black text-emerald-600">
                    {lmsEnrollments.length}
                  </div>
                  <span className="text-[10px] text-ink-400">Active learners in portal</span>
                </div>
                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">Avg Completion Rate</span>
                  <div className="mt-1 font-serif text-xl font-black text-gold">{lmsEnrollments.length ? `${Math.round(lmsEnrollments.reduce((sum, e) => sum + Number(e.progress_percent || 0), 0) / lmsEnrollments.length)}%` : "No learners yet"}</div>
                  <span className="text-[10px] text-ink-400">Module & lesson mastery</span>
                </div>
                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">Certificates Issued</span>
                  <div className="mt-1 font-serif text-xl font-black text-ink">
                    {lmsEnrollments.filter((e) => e.certificate_issued).length}
                  </div>
                  <span className="text-[10px] text-ink-400">Verified credentials</span>
                </div>
              </div>

              {/* Create Course Form */}
              {showNewCourse && (
                <form
                  onSubmit={handleCreateCourse}
                  className="rounded-[24px] border border-gold/40 bg-[rgb(var(--surface-card))] p-5 shadow-md space-y-4 animate-in fade-in slide-in-from-top-2"
                >
                  <div className="flex items-center justify-between border-b border-[var(--border-faint)] pb-3">
                    <span className="font-bold text-sm text-ink flex items-center gap-2">
                      <GraduationCap className="h-4 w-4 text-gold" /> Create Online Course / Masterclass
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowNewCourse(false)}
                      className="text-ink-400 hover:text-ink text-xs"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="store-field-41" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Course Title</label>
                      <input id="store-field-41"
                        type="text"
                        required
                        value={courseTitle}
                        onChange={(e) => setCourseTitle(e.target.value)}
                        placeholder="e.g. Commercial Horticulture & Greenhouse Farming"
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink font-semibold"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-42" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Peebee Learn Stream</label>
                      <Select sizing="stretch" id="store-field-42" value={courseStream} onValueChange={(__val) => setCourseStream(__val as any)} className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink font-semibold">
                        <option value="skills">Skills & Vocational Mastery</option>
                        <option value="academy">Academy & High School Level</option>
                        <option value="compass">Compass Professional Career</option>
                        <option value="foundations">Foundations & Primary</option>
                        <option value="sprouts">Sprouts Early Learning</option>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="store-field-43" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Enrollment Price (UGX)</label>
                      <input id="store-field-43"
                        type="number"
                        min="0"
                        value={coursePrice}
                        onChange={(e) => setCoursePrice(e.target.value)}
                        placeholder="85000"
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-44" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Cover Artwork URL</label>
                      <input id="store-field-44"
                        type="url"
                        value={courseCoverUrl}
                        onChange={(e) => setCourseCoverUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="store-field-45" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Course Summary & Outcomes</label>
                    <textarea id="store-field-45"
                      rows={2}
                      value={courseSummary}
                      onChange={(e) => setCourseSummary(e.target.value)}
                      placeholder="What practical skills will the student learn? Includes 4 video modules, hands-on tasks, and final certification exam..."
                      className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="checkbox"
                      id="courseCertCheck"
                      checked={courseCertEnabled}
                      onChange={(e) => setCourseCertEnabled(e.target.checked)}
                      className="rounded border-[var(--border-faint)] text-gold focus:ring-gold"
                    />
                    <label htmlFor="courseCertCheck" className="text-xs text-ink font-semibold">
                      Issue verified digital certificate upon 100% course completion
                    </label>
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-faint)]">
                    <button
                      type="button"
                      onClick={() => setShowNewCourse(false)}
                      className="rounded-full px-4 py-2 text-xs font-bold text-ink-500 hover:text-ink"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingCourse}
                      className="rounded-full bg-gold px-6 py-2 text-xs font-black text-ink-gold shadow transition active:scale-95 disabled:opacity-60"
                    >
                      {savingCourse ? "Saving Course…" : "Create & Sync to Peebee Learn →"}
                    </button>
                  </div>
                </form>
              )}

              {/* Masterclasses List */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-sm text-ink">Active Masterclasses & Syllabi</h4>
                  <button
                    type="button"
                    onClick={() => {
                      if (lmsCourses[0]) setEnrollCourseId(lmsCourses[0].id);
                      setShowEnrollModal(true);
                    }}
                    className="flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/10 px-3 py-1.5 text-xs font-bold text-gold hover:bg-gold hover:text-ink-gold transition"
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>Enroll Walk-In / B2B Student</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {lmsCourses.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-xs space-y-4 flex flex-col justify-between"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="rounded-full bg-emerald-500/15 text-emerald-600 px-2.5 py-0.5 text-[10px] font-bold uppercase">
                            {c.stream}
                          </span>
                          <span className="font-mono text-sm font-black text-ink">{ugx(c.price_ugx)}</span>
                        </div>
                        <h4 className="font-serif text-base font-black text-ink">{c.title}</h4>
                        <p className="text-xs text-ink-500 line-clamp-2">{c.summary}</p>

                        {/* Modules preview */}
                        {c.modules && c.modules.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            <span className="text-[10px] font-bold uppercase text-ink-400">Curriculum Structure:</span>
                            {c.modules.slice(0, 2).map((m, idx) => (
                              <div
                                key={m.id || idx}
                                className="rounded-lg bg-[rgb(var(--surface-muted))] px-2.5 py-1.5 text-[11px] flex items-center justify-between"
                              >
                                <span className="font-semibold text-ink line-clamp-1">{m.title}</span>
                                <span className="text-ink-400 font-mono text-[10px] shrink-0">
                                  {m.lessons?.length || 2} lessons
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="pt-3 border-t border-[var(--border-faint)] flex items-center justify-between text-xs">
                        <a className="font-semibold text-gold underline" href={`/store/learning?store=${encodeURIComponent(store.id)}&course=${encodeURIComponent(c.id)}`}>Open authoring</a>
                        <div className="flex items-center gap-2 text-ink-400 text-[11px]">
                          <span>👥 {c.enrolled_students_count || 0} students</span>
                          {c.certificate_enabled ? <span>📜 Certificate</span> : <span>No certificate</span>}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleListInLearn(c.id, !c.learn_synced)}
                          className="rounded-full border border-[var(--border-faint)] px-3 py-1 text-[11px] font-bold text-ink"
                        >
                          {c.learn_synced ? "Unlist from Learn" : "List in Learn"}
                        </button>
                        <a
                          href={`https://app.peebee.online/learn/course/${c.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 font-bold text-gold hover:underline text-xs"
                        >
                          <PlayCircle className="h-3.5 w-3.5" />
                          <span>Peebee Learn Player →</span>
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Student Enrollments CRM */}
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-sm text-ink">Enrolled Learners & Progress Ledger</h4>
                  <span className="text-xs text-ink-400">{lmsEnrollments.length} active students</span>
                </div>

                {lmsEnrollments.length === 0 ? (
                  <p className="text-xs text-ink-400 py-4 text-center">No student enrollments yet.</p>
                ) : (
                  <div className="space-y-2">
                    {lmsEnrollments.map((enr) => (
                      <div
                        key={enr.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[rgb(var(--surface-muted))] p-3.5 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-ink">{enr.student_name}</span>
                            <span className="font-mono text-ink-500">({enr.student_phone})</span>
                            {enr.certificate_issued && (
                              <span className="rounded-full bg-gold/15 text-gold px-2 py-0.5 text-[10px] font-bold">
                                🎖️ Certified
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-ink-500 flex items-center gap-2">
                            <span>{enr.course_title}</span>
                            {enr.quiz_average_score != null && (
                              <span className="font-mono text-emerald-600 font-bold">Quiz: {enr.quiz_average_score}%</span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="w-24 text-right">
                            <div className="flex items-center justify-between text-[10px] font-mono text-ink-500">
                              <span>Progress</span>
                              <span className="font-bold text-ink">{enr.progress_percent}%</span>
                            </div>
                            <div className="mt-1 h-1.5 w-full rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                              <div
                                className="h-full bg-emerald-500 transition-all duration-300"
                                style={{ width: `${enr.progress_percent}%` }}
                              />
                            </div>
                          </div>

                          {enr.progress_percent >= 100 && !enr.certificate_issued && (
                            <button type="button" onClick={() => void handleIssueCertificate(enr.id)} className="rounded-full bg-gold px-3 py-1.5 text-[11px] font-black text-ink-gold">
                              Issue certificate
                            </button>
                          )}
                          <a
                            href={enr.learn_portal_url}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-1.5 text-[11px] font-bold text-ink hover:text-gold transition"
                          >
                            Classroom →
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Manual Student Enrollment Modal */}
              {showEnrollModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
                  <div className="w-full max-w-md rounded-[24px] border border-gold/40 bg-[rgb(var(--surface-card))] p-6 shadow-2xl space-y-4">
                    <div className="flex items-center justify-between border-b border-[var(--border-faint)] pb-3">
                      <h4 className="font-bold text-base text-ink">Enroll Student in Academy</h4>
                      <button
                        type="button"
                        onClick={() => setShowEnrollModal(false)}
                        className="text-ink-400 hover:text-ink text-xs"
                      >
                        ✕
                      </button>
                    </div>

                    <form onSubmit={handleEnrollStudent} className="space-y-3">
                      <div>
                        <label htmlFor="store-field-46" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Select Masterclass</label>
                        <Select sizing="stretch" id="store-field-46" required value={enrollCourseId} onValueChange={(__val) => setEnrollCourseId(__val)} className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink font-semibold">
                          <option value="">Choose a course...</option>
                          {lmsCourses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.title} ({ugx(c.price_ugx)})
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div>
                        <label htmlFor="store-field-47" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Student Full Name</label>
                        <input id="store-field-47"
                          type="text"
                          required
                          value={enrollStudentName}
                          onChange={(e) => setEnrollStudentName(e.target.value)}
                          placeholder="e.g. Juliet Namubiru"
                          className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink"
                        />
                      </div>

                      <div>
                        <label htmlFor="store-field-48" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Student Phone (MTN / Airtel)</label>
                        <input id="store-field-48"
                          type="tel"
                          required
                          value={enrollStudentPhone}
                          onChange={(e) => setEnrollStudentPhone(e.target.value)}
                          placeholder="+256 772 123 456"
                          className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs font-mono text-ink"
                        />
                      </div>

                      <div>
                        <label htmlFor="store-field-49" className="block text-[11px] font-bold uppercase text-ink-500 mb-1">Email Address (Optional)</label>
                        <input id="store-field-49"
                          type="email"
                          value={enrollStudentEmail}
                          onChange={(e) => setEnrollStudentEmail(e.target.value)}
                          placeholder="student@gmail.com"
                          className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-2.5 text-xs text-ink"
                        />
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="checkbox"
                          id="enrollSendSmsCheck"
                          checked={enrollSendSms}
                          onChange={(e) => setEnrollSendSms(e.target.checked)}
                          className="rounded border-[var(--border-faint)] text-gold focus:ring-gold"
                        />
                        <label htmlFor="enrollSendSmsCheck" className="text-xs text-ink font-semibold">
                          Dispatch automated SMS with Peebee Learn login credentials
                        </label>
                      </div>

                      <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-faint)]">
                        <button
                          type="button"
                          onClick={() => setShowEnrollModal(false)}
                          className="rounded-full px-4 py-2 text-xs font-bold text-ink-500 hover:text-ink"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={enrollingStudent}
                          className="rounded-full bg-gold px-6 py-2 text-xs font-black text-ink-gold shadow transition active:scale-95 disabled:opacity-60"
                        >
                          {enrollingStudent ? "Enrolling…" : "Confirm & Grant Access →"}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION 9: PURCHASE ORDERS & STOCK RECEIVING */}
          {eliteSection === "po" && (
            <div className="space-y-4">
              {/* Header & Quick Restock Suggestions */}
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className="font-bold text-base text-ink">Supplier POs & 1-Tap Stock Receiving</h3>
                    <p className="text-xs text-ink-500">
                      Procure inventory from wholesalers, restock low items, and receive shipments directly into branch outlets.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewSupplier(!showNewSupplier)}
                      className="rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 py-2 text-xs font-bold text-ink transition active:scale-95"
                    >
                      {showNewSupplier ? "Cancel" : "+ Add Supplier"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewPo(!showNewPo);
                        if (!showNewPo && poItems.length === 0 && products.length > 0) {
                          setPoItems([{ productId: products[0].id, title: products[0].title, quantity: 10, unitCost: Math.round(products[0].price * 0.7) }]);
                        }
                      }}
                      className="flex items-center gap-1.5 rounded-full bg-gold px-4 py-2 text-xs font-bold text-ink-gold shadow transition active:scale-95"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Create PO</span>
                    </button>
                  </div>
                </div>

                {/* Low Stock Warning Banner */}
                {products.filter((p) => p.inventory_quantity <= 5).length > 0 && (
                  <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 flex items-center justify-between flex-wrap gap-2 text-xs">
                    <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>
                        <strong>{products.filter((p) => p.inventory_quantity <= 5).length} product(s)</strong> are low on stock (5 or fewer units remaining).
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const lowItems = products
                          .filter((p) => p.inventory_quantity <= 5)
                          .map((p) => ({ productId: p.id, title: p.title, quantity: 20, unitCost: Math.round(p.price * 0.7) }));
                        setPoItems(lowItems);
                        setShowNewPo(true);
                      }}
                      className="rounded-full bg-amber-600 px-3 py-1 font-bold text-white shadow-sm transition active:scale-95"
                    >
                      1-Tap Restock All Low Items
                    </button>
                  </div>
                )}

                {/* Add Supplier Form */}
                {showNewSupplier && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!supName.trim()) return;
                      setSupSubmitting(true);
                      try {
                        const res = await api.createMerchantSupplier({
                          name: supName.trim(),
                          contact_person: supContact.trim() || undefined,
                          phone: supPhone.trim() || undefined,
                          email: supEmail.trim() || undefined,
                          address: supAddress.trim() || undefined,
                        });
                        if (res.ok) {
                          setNotice("Supplier added successfully.");
                          setShowNewSupplier(false);
                          setSupName("");
                          setSupContact("");
                          setSupPhone("");
                          setSupEmail("");
                          setSupAddress("");
                          const sRes = await api.getMerchantSuppliers();
                          setSuppliers(sRes.suppliers || []);
                        }
                      } catch (err) {
                        setNotice("Failed: " + errorMessage(err));
                      } finally {
                        setSupSubmitting(false);
                      }
                    }}
                    className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4 space-y-3"
                  >
                    <h4 className="text-xs font-bold uppercase tracking-wider text-ink-500">Register New Wholesaler / Supplier</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="store-field-50" className="block text-[11px] font-bold text-ink-500 mb-1">Company / Supplier Name *</label>
                        <input id="store-field-50"
                          type="text"
                          required
                          value={supName}
                          onChange={(e) => setSupName(e.target.value)}
                          placeholder="e.g. Mukwano Industries Ltd"
                          className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink placeholder:text-ink-300"
                        />
                      </div>
                      <div>
                        <label htmlFor="store-field-51" className="block text-[11px] font-bold text-ink-500 mb-1">Contact Person</label>
                        <input id="store-field-51"
                          type="text"
                          value={supContact}
                          onChange={(e) => setSupContact(e.target.value)}
                          placeholder="e.g. Sarah Namubiru"
                          className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink placeholder:text-ink-300"
                        />
                      </div>
                      <div>
                        <label htmlFor="store-field-52" className="block text-[11px] font-bold text-ink-500 mb-1">Phone Number</label>
                        <input id="store-field-52"
                          type="text"
                          value={supPhone}
                          onChange={(e) => setSupPhone(e.target.value)}
                          placeholder="e.g. 0772 123 456"
                          className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink placeholder:text-ink-300"
                        />
                      </div>
                      <div>
                        <label htmlFor="store-field-53" className="block text-[11px] font-bold text-ink-500 mb-1">Address / Warehouse</label>
                        <input id="store-field-53"
                          type="text"
                          value={supAddress}
                          onChange={(e) => setSupAddress(e.target.value)}
                          placeholder="e.g. 6th Street Industrial Area"
                          className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink placeholder:text-ink-300"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowNewSupplier(false)}
                        className="rounded-xl border border-[var(--border-faint)] px-3 py-1.5 text-xs text-ink-500"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={supSubmitting}
                        className="rounded-xl bg-gold px-4 py-1.5 text-xs font-bold text-ink-gold disabled:opacity-50"
                      >
                        {supSubmitting ? "Saving..." : "Save Supplier"}
                      </button>
                    </div>
                  </form>
                )}

                {/* Create PO Form */}
                {showNewPo && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (poItems.length === 0) {
                        setNotice("Add at least one item to the PO.");
                        return;
                      }
                      setPoSubmitting(true);
                      try {
                        const res = await api.createMerchantPurchaseOrder({
                          supplier_id: poSupplierId || undefined,
                          outlet_id: poOutletId || undefined,
                          items: poItems,
                          notes: poNotes.trim() || undefined,
                        });
                        if (res.ok) {
                          setNotice(`Purchase Order ${res.poNumber} created successfully.`);
                          setShowNewPo(false);
                          setPoItems([]);
                          setPoNotes("");
                          const poRes = await api.getMerchantPurchaseOrders();
                          setPurchaseOrders(poRes.purchaseOrders || []);
                        }
                      } catch (err) {
                        setNotice("Failed: " + errorMessage(err));
                      } finally {
                        setPoSubmitting(false);
                      }
                    }}
                    className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-ink-500">Draft Purchase Order</h4>
                      <span className="text-xs font-mono font-bold text-gold">
                        Total: {ugx(poItems.reduce((sum, it) => sum + (it.quantity || 1) * (it.unitCost || 0), 0))}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="store-field-54" className="block text-[11px] font-bold text-ink-500 mb-1">Select Supplier</label>
                        <Select sizing="stretch" id="store-field-54" value={poSupplierId} onValueChange={(__val) => setPoSupplierId(__val)} className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink">
                          <option value="">Direct Wholesaler / Unlisted</option>
                          {suppliers.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} {s.contact_person ? `(${s.contact_person})` : ""}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div>
                        <label htmlFor="store-field-55" className="block text-[11px] font-bold text-ink-500 mb-1">Destination Receiving Outlet</label>
                        <Select sizing="stretch" id="store-field-55" value={poOutletId} onValueChange={(__val) => setPoOutletId(__val)} className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink">
                          <option value="">Master Central Warehouse</option>
                          {outlets.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.name} ({o.address || "Branch"})
                            </option>
                          ))}
                        </Select>
                      </div>
                    </div>

                    {/* PO Items */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-ink-500">Order Items</label>
                        <button
                          type="button"
                          onClick={() => {
                            if (products.length > 0) {
                              setPoItems([...poItems, { productId: products[0].id, title: products[0].title, quantity: 10, unitCost: Math.round(products[0].price * 0.7) }]);
                            }
                          }}
                          className="text-[11px] font-bold text-gold hover:underline"
                        >
                          + Add Item Row
                        </button>
                      </div>

                      {poItems.map((it, idx) => (
                        <div key={idx} className="flex items-center gap-2 bg-[rgb(var(--surface-card))] p-2 rounded-xl text-xs">
                          <Select sizing="stretch" value={it.productId} onValueChange={(__val) => {
                              const found = products.find((p) => p.id === __val);
                              const updated = [...poItems];
                              updated[idx] = {
                                ...updated[idx],
                                productId: __val,
                                title: found?.title || "Product",
                                unitCost: found ? Math.round(found.price * 0.7) : updated[idx].unitCost,
                              };
                              setPoItems(updated);
                            }} className="flex-1 rounded-lg border border-[var(--border-faint)] bg-transparent px-2 py-1 text-xs text-ink">
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.title} (Stock: {p.inventory_quantity})
                              </option>
                            ))}
                          </Select>

                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-ink-500">Qty:</span>
                            <input
                              type="number"
                              min="1"
                              value={it.quantity}
                              onChange={(e) => {
                                const updated = [...poItems];
                                updated[idx].quantity = Math.max(1, parseInt(e.target.value, 10) || 1);
                                setPoItems(updated);
                              }}
                              className="w-16 rounded-lg border border-[var(--border-faint)] bg-transparent px-2 py-1 text-xs text-ink"
                            />
                          </div>

                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-ink-500">Unit UGX:</span>
                            <input
                              type="number"
                              min="0"
                              value={it.unitCost}
                              onChange={(e) => {
                                const updated = [...poItems];
                                updated[idx].unitCost = Math.max(0, parseInt(e.target.value, 10) || 0);
                                setPoItems(updated);
                              }}
                              className="w-24 rounded-lg border border-[var(--border-faint)] bg-transparent px-2 py-1 text-xs text-ink"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setPoItems(poItems.filter((_, i) => i !== idx));
                            }}
                            className="p-1 text-red-500 hover:opacity-75"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div>
                      <label htmlFor="store-field-56" className="block text-[11px] font-bold text-ink-500 mb-1">Notes / Terms</label>
                      <input id="store-field-56"
                        type="text"
                        value={poNotes}
                        onChange={(e) => setPoNotes(e.target.value)}
                        placeholder="e.g. Payment on delivery via Mobile Money, expected Tuesday morning"
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink placeholder:text-ink-300"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowNewPo(false)}
                        className="rounded-xl border border-[var(--border-faint)] px-3 py-1.5 text-xs text-ink-500"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={poSubmitting}
                        className="rounded-xl bg-gold px-4 py-1.5 text-xs font-bold text-ink-gold disabled:opacity-50"
                      >
                        {poSubmitting ? "Generating..." : "Generate Purchase Order"}
                      </button>
                    </div>
                  </form>
                )}

                {/* PO List */}
                {purchaseOrders.length === 0 ? (
                  <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-xs text-ink-500">
                    No purchase orders logged yet. Tap <strong>"Create PO"</strong> above or use <strong>"1-Tap Restock"</strong> to generate supply orders with automatic stock receiving.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {purchaseOrders.map((po) => (
                      <div
                        key={po.id}
                        className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-sm text-ink">{po.po_number}</span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${
                                po.status === "received"
                                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                  : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                              }`}
                            >
                              {po.status}
                            </span>
                            {po.supplier_name && (
                              <span className="text-xs text-ink-500">from {po.supplier_name}</span>
                            )}
                          </div>

                          <div className="flex items-center gap-3">
                            <span className="font-mono font-black text-sm text-gold">
                              {ugx(po.total_cost_ugx)}
                            </span>

                            {(po.status === "draft" || po.status === "ordered") && reviewPoId !== po.id && (
                              <button type="button" disabled={receivingPoId !== null} onClick={() => { setReviewPoId(po.id); setReviewQuantities((po.items ?? []).map(() => "")); }} className="flex items-center gap-1.5 rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-ink-gold disabled:opacity-50">
                                Review stock receipt
                              </button>
                            )}
                          </div>
                        </div>

                        {reviewPoId === po.id && (po.status === "draft" || po.status === "ordered") && (
                          <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
                            <p className="text-xs text-ink-500">Enter only physically counted, accepted stock. This workflow supports a complete receipt; leave short, damaged or partial orders open. Receiving stock does not pay the supplier.</p>
                            {(po.items ?? []).map((item, index) => (
                              <label key={`${item.productId}-${index}`} className="flex items-center justify-between gap-2 text-xs">
                                <span>{item.title} · ordered {item.quantity}</span>
                                <input aria-label={`Accepted quantity for ${item.title}, line ${index + 1}`} inputMode="numeric" value={reviewQuantities[index] ?? ""} disabled={receivingPoId !== null} onChange={e => setReviewQuantities(prev => prev.map((v, i) => i === index ? e.target.value.replace(/\D/g, "") : v))} className="w-20 rounded-lg border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-2 py-1 text-right" placeholder="Count" />
                              </label>
                            ))}
                            <div className="flex items-center justify-end gap-2">
                              <button type="button" disabled={receivingPoId !== null} onClick={() => setReviewPoId(null)} className="rounded-lg px-3 py-2 text-xs font-bold text-ink-500">Cancel</button>
                              <button type="button" disabled={receivingPoId !== null || !po.items?.length || !po.items.every((item, i) => reviewQuantities[i] !== "" && Number(reviewQuantities[i]) === item.quantity)} onClick={async () => {
                                setReceivingPoId(po.id);
                                try {
                                  const res = await api.receiveMerchantPurchaseOrder(po.id, undefined, (po.items ?? []).map((item, index) => ({productId: item.productId, quantity: Number(reviewQuantities[index])})));
                                  if (res.ok) {
                                    setNotice(res.itemsReceivedCount === 0 ? `PO ${po.po_number} was already received; no further stock added.` : `PO ${po.po_number}: ${res.itemsReceivedCount} reviewed line(s) received.`);
                                    setReviewPoId(null);
                                    const poRes = await api.getMerchantPurchaseOrders();
                                    setPurchaseOrders(poRes.purchaseOrders || []);
                                    api.getMerchantProProducts().then(res => setProducts(res.products || [])).catch(() => {});
                                  }
                                } catch (err) { setNotice("Receiving failed: " + errorMessage(err)); }
                                finally { setReceivingPoId(null); }
                              }} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                                {receivingPoId === po.id ? "Recording…" : "Confirm full receipt"}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Items preview */}
                        <div className="flex items-center gap-2 flex-wrap text-[11px] text-ink-500 border-t border-[var(--border-faint)] pt-2">
                          <span>Items ({po.items?.length || 0}):</span>
                          {po.items?.map((it, i) => (
                            <span key={i} className="rounded-md bg-[rgb(var(--surface-card))] px-2 py-0.5 text-ink">
                              {it.quantity}x {it.title} ({ugx(it.unitCost)})
                            </span>
                          ))}
                          {po.outlet_name && (
                            <span className="ml-auto text-[10px] text-ink-500">
                              Receiving to: <strong>{po.outlet_name}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 10: PRODUCT BUNDLES & KITS */}
          {eliteSection === "bundles" && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className="font-bold text-base text-ink">Product Bundles, Kits & Hampers</h3>
                    <p className="text-xs text-ink-500">
                      Offer package deals, gift baskets, and starter kits with bundle discount pricing.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewBundle(!showNewBundle);
                      if (!showNewBundle && bundleItems.length === 0 && products.length >= 2) {
                        setBundleItems([
                          { productId: products[0].id, title: products[0].title, quantity: 1 },
                          { productId: products[1].id, title: products[1].title, quantity: 1 },
                        ]);
                        setBundlePrice(String(Math.round((products[0].price + products[1].price) * 0.85)));
                        setBundleCompareAt(String(products[0].price + products[1].price));
                      }
                    }}
                    className="flex items-center gap-1.5 rounded-full bg-gold px-4 py-2 text-xs font-bold text-ink-gold shadow transition active:scale-95"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Create Bundle</span>
                  </button>
                </div>

                {/* Create Bundle Form */}
                {showNewBundle && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!bundleTitle.trim()) return;
                      if (bundleItems.length === 0) {
                        setNotice("Add at least one item to bundle.");
                        return;
                      }
                      setBundleSubmitting(true);
                      try {
                        const res = await api.createMerchantBundle({
                          title: bundleTitle.trim(),
                          description: bundleDesc.trim() || undefined,
                          price: Math.max(0, parseInt(bundlePrice, 10) || 0),
                          compare_at_price: bundleCompareAt ? parseInt(bundleCompareAt, 10) : undefined,
                          items: bundleItems,
                        });
                        if (res.ok) {
                          setNotice("Bundle created successfully.");
                          setShowNewBundle(false);
                          setBundleTitle("");
                          setBundleDesc("");
                          setBundlePrice("");
                          setBundleCompareAt("");
                          setBundleItems([]);
                          const bRes = await api.getMerchantBundles();
                          setBundles(bRes.bundles || []);
                        }
                      } catch (err) {
                        setNotice("Failed: " + errorMessage(err));
                      } finally {
                        setBundleSubmitting(false);
                      }
                    }}
                    className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4 space-y-3"
                  >
                    <h4 className="text-xs font-bold uppercase tracking-wider text-ink-500">Configure Product Bundle / Hamper</h4>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="store-field-57" className="block text-[11px] font-bold text-ink-500 mb-1">Bundle Title *</label>
                        <input id="store-field-57"
                          type="text"
                          required
                          value={bundleTitle}
                          onChange={(e) => setBundleTitle(e.target.value)}
                          placeholder="e.g. Weekend Family BBQ Combo"
                          className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink placeholder:text-ink-300"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label htmlFor="store-field-58" className="block text-[11px] font-bold text-ink-500 mb-1">Bundle Price (UGX) *</label>
                          <input id="store-field-58"
                            type="number"
                            required
                            min="0"
                            value={bundlePrice}
                            onChange={(e) => setBundlePrice(e.target.value)}
                            placeholder="e.g. 45000"
                            className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink"
                          />
                        </div>
                        <div>
                          <label htmlFor="store-field-59" className="block text-[11px] font-bold text-ink-500 mb-1">Original Price (UGX)</label>
                          <input id="store-field-59"
                            type="number"
                            min="0"
                            value={bundleCompareAt}
                            onChange={(e) => setBundleCompareAt(e.target.value)}
                            placeholder="e.g. 55000"
                            className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="store-field-60" className="block text-[11px] font-bold text-ink-500 mb-1">Description</label>
                      <input id="store-field-60"
                        type="text"
                        value={bundleDesc}
                        onChange={(e) => setBundleDesc(e.target.value)}
                        placeholder="e.g. Complete barbecue kit with beef, sausages, burger buns and barbecue sauce."
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink placeholder:text-ink-300"
                      />
                    </div>

                    {/* Bundle Component Items */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-ink-500">Component Products</label>
                        <button
                          type="button"
                          onClick={() => {
                            if (products.length > 0) {
                              setBundleItems([...bundleItems, { productId: products[0].id, title: products[0].title, quantity: 1 }]);
                            }
                          }}
                          className="text-[11px] font-bold text-gold hover:underline"
                        >
                          + Add Component
                        </button>
                      </div>

                      {bundleItems.map((it, idx) => (
                        <div key={idx} className="flex items-center gap-2 bg-[rgb(var(--surface-card))] p-2 rounded-xl text-xs">
                          <Select sizing="stretch" value={it.productId} onValueChange={(__val) => {
                              const found = products.find((p) => p.id === __val);
                              const updated = [...bundleItems];
                              updated[idx] = {
                                ...updated[idx],
                                productId: __val,
                                title: found?.title || "Product",
                              };
                              setBundleItems(updated);
                            }} className="flex-1 rounded-lg border border-[var(--border-faint)] bg-transparent px-2 py-1 text-xs text-ink">
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.title} ({ugx(p.price)})
                              </option>
                            ))}
                          </Select>

                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-ink-500">Qty:</span>
                            <input
                              type="number"
                              min="1"
                              value={it.quantity}
                              onChange={(e) => {
                                const updated = [...bundleItems];
                                updated[idx].quantity = Math.max(1, parseInt(e.target.value, 10) || 1);
                                setBundleItems(updated);
                              }}
                              className="w-16 rounded-lg border border-[var(--border-faint)] bg-transparent px-2 py-1 text-xs text-ink"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setBundleItems(bundleItems.filter((_, i) => i !== idx));
                            }}
                            className="p-1 text-red-500 hover:opacity-75"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowNewBundle(false)}
                        className="rounded-xl border border-[var(--border-faint)] px-3 py-1.5 text-xs text-ink-500"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={bundleSubmitting}
                        className="rounded-xl bg-gold px-4 py-1.5 text-xs font-bold text-ink-gold disabled:opacity-50"
                      >
                        {bundleSubmitting ? "Saving..." : "Save Bundle"}
                      </button>
                    </div>
                  </form>
                )}

                {/* Bundles List */}
                {bundles.length === 0 ? (
                  <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-xs text-ink-500">
                    No product bundles created yet. Combine high-velocity products into gift boxes and kits to boost Average Order Value (AOV).
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {bundles.map((b) => {
                      const savings = b.compare_at_price && b.compare_at_price > b.price ? b.compare_at_price - b.price : 0;
                      return (
                        <div
                          key={b.id}
                          className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 flex flex-col justify-between space-y-3"
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <h4 className="font-bold text-sm text-ink">{b.title}</h4>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await api.deleteMerchantBundle(b.id);
                                    setNotice("Bundle removed.");
                                    const bRes = await api.getMerchantBundles();
                                    setBundles(bRes.bundles || []);
                                  } catch (err) {
                                    setNotice("Delete failed: " + errorMessage(err));
                                  }
                                }}
                                className="text-red-500 hover:opacity-75 p-1"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                            {b.description && (
                              <p className="mt-1 text-xs text-ink-500 line-clamp-2">{b.description}</p>
                            )}
                            <div className="mt-2 flex items-center gap-2">
                              <span className="font-mono font-black text-sm text-gold">{ugx(b.price)}</span>
                              {b.compare_at_price && (
                                <span className="font-mono text-xs text-ink-400 line-through">
                                  {ugx(b.compare_at_price)}
                                </span>
                              )}
                              {savings > 0 && (
                                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-600">
                                  Save {ugx(savings)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="border-t border-[var(--border-faint)] pt-2 text-[11px] text-ink-500 space-y-1">
                            <span className="block font-bold">Includes ({b.items?.length || 0}):</span>
                            <div className="flex flex-wrap gap-1">
                              {b.items?.map((it, i) => (
                                <span key={i} className="rounded bg-[rgb(var(--surface-card))] px-2 py-0.5 text-ink">
                                  {it.quantity}x {it.title}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 11: WIN-BACK CAMPAIGNS */}
          {eliteSection === "winback" && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-4">
                <div>
                  <h3 className="font-bold text-base text-ink">Customer Win-Back & Abandoned Cart Recovery</h3>
                  <p className="text-xs text-ink-500">
                    Re-engage shoppers who have not purchased recently or abandoned their bags with 1-tap WhatsApp promotions.
                  </p>
                </div>

                {/* Quick WhatsApp Campaign Sender Form */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!winbackPhone.trim()) return;
                    setWinbackSubmitting(true);
                    try {
                      const res = await api.sendMerchantWinbackCampaign({
                        customer_phone: winbackPhone.trim(),
                        customer_name: winbackName.trim() || undefined,
                        discount_code: winbackDiscount.trim() || undefined,
                        channel: "whatsapp",
                        message: winbackMessage.trim(),
                      });
                      if (res.ok) {
                        setNotice("Campaign logged! Opening WhatsApp...");
                        setWinbackResultUrl(res.whatsappUrl);
                        window.open(res.whatsappUrl, "_blank");
                        const cRes = await api.getMerchantWinbackCampaigns();
                        setWinbackCampaigns(cRes.campaigns || []);
                      }
                    } catch (err) {
                      setNotice("Failed: " + errorMessage(err));
                    } finally {
                      setWinbackSubmitting(false);
                    }
                  }}
                  className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4 space-y-3"
                >
                  <h4 className="text-xs font-bold uppercase tracking-wider text-ink-500">Send WhatsApp Promotional Offer</h4>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="store-field-61" className="block text-[11px] font-bold text-ink-500 mb-1">Customer Phone *</label>
                      <input id="store-field-61"
                        type="text"
                        required
                        value={winbackPhone}
                        onChange={(e) => setWinbackPhone(e.target.value)}
                        placeholder="e.g. 0772 123 456"
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink placeholder:text-ink-300"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-62" className="block text-[11px] font-bold text-ink-500 mb-1">Customer Name</label>
                      <input id="store-field-62"
                        type="text"
                        value={winbackName}
                        onChange={(e) => setWinbackName(e.target.value)}
                        placeholder="e.g. Christine"
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink placeholder:text-ink-300"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-63" className="block text-[11px] font-bold text-ink-500 mb-1">Promo Code</label>
                      <input id="store-field-63"
                        type="text"
                        value={winbackDiscount}
                        onChange={(e) => setWinbackDiscount(e.target.value)}
                        placeholder="e.g. WELCOME10"
                        className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2 text-xs text-ink placeholder:text-ink-300"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold text-ink-500">Personalized Message</label>
                      <button
                        type="button"
                        onClick={() => {
                          const storeName = store?.name || "our store";
                          const link = `https://${store?.slug || 'shop'}.peebee.online` || "https://peebee.online";
                          setWinbackMessage(
                            `Hello ${winbackName || "there"}! We miss you at ${storeName}. Use coupon ${winbackDiscount || "VIP10"} for special discounts on your next order today at ${link}`
                          );
                        }}
                        className="text-[11px] font-bold text-gold hover:underline"
                      >
                        Auto-generate Message
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      required
                      value={winbackMessage}
                      onChange={(e) => setWinbackMessage(e.target.value)}
                      placeholder="Enter WhatsApp message text..."
                      className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3 text-xs text-ink placeholder:text-ink-300"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    {winbackResultUrl ? (
                      <a
                        href={winbackResultUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-bold text-emerald-600 hover:underline flex items-center gap-1"
                      >
                        <span>✓ WhatsApp Chat Ready (Click to reopen)</span>
                      </a>
                    ) : <div />}

                    <button
                      type="submit"
                      disabled={winbackSubmitting}
                      className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow transition active:scale-95 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{winbackSubmitting ? "Generating..." : "Prepare WhatsApp offer"}</span>
                    </button>
                  </div>
                </form>

                {/* Inactive & VIP Customers List for 1-Tap Win-Back */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-ink-500">
                    Inactive & Repeat Buyers Ready for Re-Engagement ({inactiveCustomers.length})
                  </h4>

                  {inactiveCustomers.length === 0 ? (
                    <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-xs text-ink-500">
                      No inactive buyers found. As shoppers complete orders, those who haven't ordered recently will automatically appear here.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {inactiveCustomers.map((cust) => (
                        <div
                          key={cust.id}
                          className="flex items-center justify-between rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs flex-wrap gap-2"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-ink">{cust.customer_name || cust.customer_phone}</span>
                              <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-black uppercase text-gold">
                                {cust.tier}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[10px] text-ink-500">
                              {cust.customer_phone} · {cust.orders_count} orders · Spent {ugx(cust.total_spent_ugx)}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setWinbackPhone(cust.customer_phone);
                              setWinbackName(cust.customer_name || "");
                              const storeName = store?.name || "our store";
                              const link = `https://${store?.slug || 'shop'}.peebee.online` || "https://peebee.online";
                              setWinbackMessage(
                                `Hello ${cust.customer_name || "friend"}! We miss you at ${storeName}. We loaded ${ugx(cust.points_balance_ugx)} in loyalty points on your account! Use code ${winbackDiscount} on your next order today: ${link}`
                              );
                            }}
                            className="rounded-full bg-[rgb(var(--surface-card))] border border-[var(--border-faint)] px-3 py-1.5 text-xs font-bold text-ink transition hover:border-gold active:scale-95"
                          >
                            Select for Win-Back
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Campaign History Log */}
                {winbackCampaigns.length > 0 && (
                  <div className="space-y-2 border-t border-[var(--border-faint)] pt-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-ink-500">Recent Campaign Log</h4>
                    <div className="space-y-2">
                      {winbackCampaigns.map((camp) => (
                        <div
                          key={camp.id}
                          className="flex items-center justify-between rounded-xl bg-[rgb(var(--surface-muted))] p-2.5 text-xs"
                        >
                          <div>
                            <span className="font-bold text-ink">{camp.customer_name || camp.customer_phone}</span>
                            <span className="ml-2 text-[10px] text-ink-500">({camp.channel})</span>
                            <p className="text-[10px] text-ink-500 line-clamp-1">{camp.message}</p>
                          </div>
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-600">
                            {camp.status === "draft" ? "Prepared · delivery unconfirmed" : camp.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ELITE SUB-TAB: STORE 2.0 VISUAL SECTION PAGE BUILDER */}
          {eliteSection === "sections" && (
            <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-faint)] pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gold/15 text-gold font-bold">
                      <SlidersHorizontal className="h-4 w-4" />
                    </span>
                    <h3 className="font-serif text-lg font-black text-ink">Store 2.0 Visual Section Page Builder</h3>
                    <span className="rounded-full bg-gold/20 px-2.5 py-0.5 text-[10px] font-black text-gold">Merchant Elite Level</span>
                  </div>
                  <p className="mt-1 text-xs text-ink-500">
                    Reorder homepage sections, toggle visibility, and customize section headlines directly without code.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {store && (
                    <a
                      href={store.custom_domain ? `https://${store.custom_domain}` : `https://${store.slug}.peebee.online`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 py-2 text-xs font-bold text-ink hover:text-gold"
                    >
                      <Globe className="h-3.5 w-3.5 text-gold" />
                      View Live Storefront
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={savingSections}
                    onClick={handleSaveSections}
                    className="rounded-full bg-gold px-5 py-2 text-xs font-black text-ink-gold shadow-sm transition active:scale-95 disabled:opacity-60"
                  >
                    {savingSections ? "Saving Layout…" : "Save Section Layout ✓"}
                  </button>
                </div>
              </div>

              {/* Sections Reordering List */}
              <div className="space-y-3">
                {storefrontSections.map((sec, idx) => (
                  <div
                    key={sec.id}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border p-4 transition ${
                      sec.enabled
                        ? "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-xs"
                        : "border-dashed border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/60 opacity-60"
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                      {/* Order Controls */}
                      <div className="flex flex-col items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveSection(idx, "up")}
                          aria-label="Move Section Up"
                          className="flex h-6 w-6 items-center justify-center rounded bg-[rgb(var(--surface-muted))] text-ink-500 hover:text-ink disabled:opacity-20"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <span className="font-mono text-xs font-bold text-ink-500">{sec.order}</span>
                        <button
                          type="button"
                          disabled={idx === storefrontSections.length - 1}
                          onClick={() => moveSection(idx, "down")}
                          aria-label="Move Section Down"
                          className="flex h-6 w-6 items-center justify-center rounded bg-[rgb(var(--surface-muted))] text-ink-500 hover:text-ink disabled:opacity-20"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* Section Info & Editable Headlines */}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] font-black uppercase tracking-wider bg-gold/15 text-gold px-2 py-0.5 rounded">
                            {sec.type.replace("_", " ")}
                          </span>
                          <span className="text-xs font-bold text-ink">{sec.title}</span>
                          {!sec.enabled && (
                            <span className="text-[10px] font-bold text-ink-400 bg-black/10 px-1.5 py-0.5 rounded">Hidden</span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={sec.title}
                            onChange={(e) => updateSectionTitle(sec.id, e.target.value)}
                            placeholder="Section Title"
                            className="rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-1.5 text-xs font-bold text-ink"
                          />
                          <input
                            type="text"
                            value={sec.subtitle || ""}
                            onChange={(e) => updateSectionTitle(sec.id, sec.title, e.target.value)}
                            placeholder="Subtitle / Caption (Optional)"
                            className="rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-1.5 text-xs text-ink-500"
                          />
                        </div>
                        <SectionContentEditor section={sec} onChange={(settings) => updateSectionSettings(sec.id, settings)} />
                      </div>
                    </div>

                    {/* Toggle Visibility */}
                    <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleSection(sec.id)}
                        className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                          sec.enabled
                            ? "bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25"
                            : "bg-surface-muted text-ink-500 hover:bg-black/10"
                        }`}
                      >
                        {sec.enabled ? (
                          <>
                            <Eye className="h-3.5 w-3.5" /> Visible
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-3.5 w-3.5" /> Hidden
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ELITE SUB-TAB: AUTOMATED SMS RECEIPTS & ORDER ALERTS */}
          {eliteSection === "sms" && (
            <div className="space-y-5">
              {/* Top SMS Status Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">SMS Gateway Configuration</span>
                  <div className="mt-1 font-bold text-sm text-ink">{settings?.smsProvider ?? "Not reported"}</div>
                  <span className="text-[10px] text-ink-400">{settings?.smsProvider === "simulator" ? "Simulation only; no carrier delivery" : "Configured provider; availability and recipient delivery unverified"}</span>
                </div>

                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">Rate Per SMS</span>
                  <div className="mt-1 font-mono text-base font-black text-ink">
                    {smsRecordedCost(settings?.eliteSmsCostPerMessageUgx)}
                  </div>
                  <span className="text-[10px] text-ink-400">Configured rate per accepted message; actual provider invoice separate</span>
                </div>

                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">Recent SMS Records</span>
                  <div className="mt-1 font-mono text-base font-black text-gold">{smsLogs.length} shown</div>
                  <span className="text-[10px] text-ink-400">Latest 50 records; no verified delivery rate</span>
                </div>

                <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-xs">
                  <span className="text-[10px] font-bold uppercase text-ink-500">Auto POS Receipts</span>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="autoPosSms"
                      checked={posSendSmsReceipt}
                      onChange={(e) => setPosSendSmsReceipt(e.target.checked)}
                      className="rounded text-gold focus:ring-gold"
                    />
                    <label htmlFor="autoPosSms" className="text-xs font-bold text-ink cursor-pointer">
                      {posSendSmsReceipt ? "Enabled (Auto)" : "Disabled"}
                    </label>
                  </div>
                  <span className="text-[10px] text-ink-400">Triggers on register sale</span>
                </div>
              </div>

              {/* Direct SMS Notification Dispatcher */}
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-[var(--border-faint)] pb-3">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gold/15 text-gold font-bold">
                      <MessageSquare className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="font-serif text-base font-black text-ink">Dispatch Direct SMS Notification</h3>
                      <p className="text-[11px] text-ink-500">Send an instant customer alert or test SMS message</p>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleSendDirectSms} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="store-field-64" className="text-xs font-semibold text-ink-500">Customer Phone Number</label>
                      <input id="store-field-64"
                        type="text"
                        value={smsRecipientPhone}
                        onChange={(e) => setSmsRecipientPhone(e.target.value)}
                        placeholder="e.g. +256 701 445889"
                        className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2 text-xs font-mono font-bold text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-65" className="text-xs font-semibold text-ink-500">Customer Name (Optional)</label>
                      <input id="store-field-65"
                        type="text"
                        value={smsRecipientName}
                        onChange={(e) => setSmsRecipientName(e.target.value)}
                        placeholder="e.g. Dr. Julian M."
                        className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2 text-xs text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-field-66" className="text-xs font-semibold text-ink-500">Alert Type</label>
                      <Select sizing="stretch" id="store-field-66" value={smsMessageType} onValueChange={(__val) => {
                          const val = __val as any;
                          setSmsMessageType(val);
                          // Keep the operator-authored message. Selecting a type does not verify a receipt or dispatch.
                        }} className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3 py-2 text-xs font-bold text-ink">
                        <option value="pos_receipt">Digital POS Receipt</option>
                        <option value="order_confirmation">Storefront Order Confirmation</option>
                        <option value="dispatch_alert">Boda Delivery Dispatch Alert</option>
                        <option value="abandoned_cart">Abandoned Cart SMS Recovery</option>
                      </Select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="store-field-67" className="text-xs font-semibold text-ink-500">SMS Message Content</label>
                    <textarea id="store-field-67"
                      rows={2}
                      value={smsBody}
                      onChange={(e) => setSmsBody(e.target.value)}
                      placeholder="Type SMS text message..."
                      className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-3 text-xs text-ink"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-ink-400">
                      {smsBody.length} characters · carrier segment count not verified
                    </span>
                    <button
                      type="submit"
                      disabled={sendingSms}
                      className="rounded-full bg-gold px-6 py-2.5 text-xs font-black text-ink-gold shadow-sm transition active:scale-95 disabled:opacity-60"
                    >
                      {sendingSms ? "Sending SMS…" : "Send Instant SMS Notification →"}
                    </button>
                  </div>
                </form>

                {lastSmsSent && (
                  <div role={lastSmsSent.status === "failed" ? "alert" : "status"} className="rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3 space-y-1 text-xs">
                    <p className={lastSmsSent.status === "failed" ? "font-bold text-red-700" : "font-bold text-ink"}>{smsReportStatus(lastSmsSent.status).label}</p>
                    <p className="text-ink-500">Log ID: {lastSmsSent.id} · Recorded cost: {smsRecordedCost(lastSmsSent.costUgx)}</p>
                  </div>
                )}
              </div>

              {/* Recent SMS Delivery Logs */}
              <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b border-[var(--border-faint)] pb-3">
                  <h4 className="font-bold text-xs uppercase tracking-wider text-ink-500">Recent SMS Submission Logs</h4>
                  <span className="text-xs text-ink-400">{smsLogs.length} recorded</span>
                </div>

                {smsLogs.length === 0 ? (
                  <p className="text-xs text-ink-500 py-4 text-center">No SMS notifications recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {smsLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-ink">{log.recipient_phone}</span>
                            {log.recipient_name && (
                              <span className="text-[11px] text-ink-500">({log.recipient_name})</span>
                            )}
                            <span className="font-mono text-[10px] font-bold uppercase bg-gold/15 text-gold px-1.5 py-0.5 rounded">
                              {log.message_type.replace("_", " ")}
                            </span>
                          </div>
                          <p className="text-[11px] text-ink-500 mt-1 line-clamp-1">{log.body}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[10px] text-ink-400">{smsRecordedCost(log.cost_ugx)}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${smsReportStatus(log.status).tone === "error" ? "bg-red-500/15 text-red-700" : "bg-[rgb(var(--surface-card))] text-ink"}`}>
                            {smsReportStatus(log.status).label}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
          </>
          )}
        </div>
      )}

      {canCatalog && activeTab === "catalog" && (
        <CatalogView
          products={products}
          pinnedId={pinnedProductId}
          onPin={(p) => {
            if (pinnedProductId === p.id) { setPinnedProductId(""); setNotice(`Unpinned "${p.title}" from Live.`); }
            else { setPinnedProductId(p.id); setNotice(`📌 Pinned "${p.title}" for your live stream!`); }
          }}
          onEdit={(p) => router.push(`/store/items/new?edit=${encodeURIComponent(p.id)}`)}
          onVariations={(p) => {
            const full = products.find((x) => x.id === p.id);
            if (!full) return;
            setError(""); setVariationEdit(editorFromProduct(full)); setVariationProduct(full);
          }}
          onBack={backHome}
          onStarterPack={handleLoadStarterPack}
          customerUrl={CUSTOMER}
          footer={!isElite ? <ExistingDigitalPurchases purchases={digitalFulfillments} canRefund={store.permissions?.refund_revoke !== false} onRefund={handleRefundFulfillment} onRevoke={handleRevokeFulfillment} /> : undefined}
        />
      )}

      {canLive && activeTab === "live" && (() => {
        const pinned = products.find((p) => p.id === pinnedProductId);
        return (
        <div className="space-y-4" data-testid="live">
          <PageHeader title="Live" onBack={backHome} />
          <div className="relative space-y-4 overflow-hidden rounded-[28px] border-[1.5px] border-red-600/40 bg-[linear-gradient(150deg,#3a0d0d,#0a0a0a_60%)] p-5 text-white">
            <span className="grid h-[72px] w-[72px] place-items-center rounded-[22px] bg-red-600 text-white shadow-[0_0_0_6px_rgba(220,38,38,.25)]"><Radio className="h-9 w-9" /></span>
            <div>
              <p className="text-[26px] font-black leading-tight">{isLiveActive || cameraLiveOpen ? "You're live" : "Sell on camera"}</p>
              <p className="mt-1 text-[17px] font-semibold text-white/75">{isLiveActive ? "From your stream link." : "Use your phone camera. Shoppers buy in one tap."}</p>
            </div>
            {cameraLiveOpen && !isLiveActive ? (
              <button type="button" onClick={() => router.push("/store/live")} data-testid="back-to-live" className="flex min-h-16 w-full items-center justify-center gap-2.5 rounded-[20px] bg-red-600 text-[20px] font-black text-white shadow-[0_10px_24px_rgba(220,38,38,.35)] active:scale-[.98]">
                <Video className="h-6 w-6" /> Back to my live
              </button>
            ) : isLiveActive ? (
              <button type="button" onClick={handleEndLiveSession} data-testid="live-end" className="flex min-h-16 w-full items-center justify-center gap-2.5 rounded-[20px] border-2 border-white/30 bg-white/10 text-[20px] font-black text-white active:scale-[.98]">
                <X className="h-6 w-6" strokeWidth={3} /> End live
              </button>
            ) : (
              <div className="space-y-2.5">
                <button type="button" onClick={() => router.push(pinnedProductId ? `/store/live?pin=${encodeURIComponent(pinnedProductId)}` : "/store/live")} data-testid="go-live-camera" className="flex min-h-16 w-full items-center justify-center gap-2.5 rounded-[20px] bg-red-600 text-[21px] font-black text-white shadow-[0_10px_24px_rgba(220,38,38,.35)] active:scale-[.98]">
                  <Camera className="h-7 w-7" /> Go live
                </button>
                <button type="button" onClick={() => setShowLiveStudio(true)} data-testid="open-live-studio" className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-[20px] border-2 border-white/25 bg-white/5 text-[18px] font-black text-white/90 active:scale-[.98]">
                  <Link2 className="h-5 w-5" /> Use a stream link
                </button>
              </div>
            )}
          </div>

          {isLiveActive ? (
            <div className="relative mx-auto aspect-[9/16] w-full max-w-sm overflow-hidden rounded-[28px] bg-black shadow-2xl" data-testid="live-player">
              {liveStreamUrl ? (
                <video src={liveStreamUrl} autoPlay loop muted playsInline className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center text-white">
                  <Camera className="h-12 w-12 text-gold" />
                  <p className="text-[20px] font-black">No hosted stream connected</p>
                </div>
              )}
              <div className="absolute left-4 top-4 flex flex-wrap items-center gap-2">
                <span className="flex h-9 items-center gap-1.5 rounded-full bg-red-600 px-3 text-[15px] font-black text-white"><Radio className="h-4 w-4" /> LIVE</span>
                <span className="flex h-9 items-center gap-1.5 rounded-full bg-black/60 px-3 text-[15px] font-bold text-white"><Users className="h-4 w-4 text-gold" /> Viewers hidden</span>
              </div>
              {pinned && (
                <div className="absolute inset-x-3 bottom-20 flex items-center gap-3 rounded-[18px] border border-gold/40 bg-black/75 p-2.5 text-white">
                  {pinned.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={pinned.image_url} alt="" className="h-12 w-12 shrink-0 rounded-[12px] object-cover" />
                  ) : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[12px] bg-gold text-ink-gold"><Tag className="h-6 w-6" /></span>}
                  <div className="min-w-0 flex-1"><p className="truncate text-[17px] font-black">{pinned.title}</p><p className="text-[16px] font-bold text-gold">{ugx(pinned.price)}</p></div>
                </div>
              )}
              <p className="absolute inset-x-3 bottom-3 rounded-[14px] bg-[rgb(var(--surface-card))] p-2.5 text-[15px] font-semibold text-ink">Chat runs in your stream app.</p>
            </div>
          ) : (
            <BigRow icon={Sparkles} title="Shown in Spotlight" sub="With your items to buy" trailing={<span />} testId="live-status" />
          )}

          <p className="flex items-center gap-2 pt-1 text-[16px] font-black uppercase tracking-[.06em] text-ink-500"><Flame className="h-5 w-5" /> Pinned item</p>
          {pinned ? (
            <div className={`${card} flex min-h-[84px] items-center gap-3 !rounded-[22px] p-2.5 pr-3`} data-testid="live-pinned">
              {pinned.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={pinned.image_url} alt="" className="h-[60px] w-[60px] shrink-0 rounded-[14px] object-cover" />
              ) : <span className="grid h-[60px] w-[60px] shrink-0 place-items-center rounded-[14px] bg-[rgb(var(--surface-muted))]"><Package className="h-7 w-7 text-ink-500" /></span>}
              <div className="min-w-0 flex-1"><p className="break-words text-[19px] font-black leading-tight text-ink">{pinned.title}</p><p className="text-[16px] font-bold text-ink-500">{ugx(pinned.price)}</p></div>
              <button type="button" onClick={() => setPinnedProductId("")} aria-label={`Unpin ${pinned.title}`} className="grid h-14 w-14 shrink-0 place-items-center rounded-[16px] bg-gold text-ink-gold"><Flame className="h-6 w-6" /></button>
            </div>
          ) : (
            <BigRow icon={Flame} title="Nothing pinned" sub="Tap the flame on an item in Catalog" onClick={() => openSection("catalog")} />
          )}

          {showLiveStudio && !isLiveActive && (
            <BottomSheet title="Live Studio" subtitle={store.name} onClose={() => setShowLiveStudio(false)} testId="live-studio"
              footer={
                <button type="button" onClick={handleStartLiveSession} disabled={startingLive || !liveTitle.trim() || !/^https:\/\//i.test(liveStreamUrl.trim())} data-testid="go-live"
                  className="flex min-h-16 w-full items-center justify-center gap-2.5 rounded-full bg-red-600 text-[20px] font-black text-white shadow-[0_8px_22px_rgba(220,38,38,.35)] active:scale-[.98] disabled:opacity-50">
                  {startingLive ? <Loader2 className="h-6 w-6 animate-spin" /> : <Radio className="h-6 w-6" />} {startingLive ? "Going live…" : "Go live"}
                </button>
              }>
              <div className="space-y-5 pt-1">
                <div>
                  <label htmlFor="store-field-68" className={labelCls}>Title</label>
                  <input id="store-field-68" type="text" value={liveTitle} onChange={(e) => setLiveTitle(e.target.value)} placeholder="e.g. Weekend sale" className={fieldCls} data-testid="live-title" />
                </div>
                <div>
                  <label htmlFor="store-field-69" className={labelCls}><Link2 className="h-5 w-5" /> Stream link</label>
                  <input id="store-field-69" type="url" inputMode="url" value={liveStreamUrl} onChange={(e) => setLiveStreamUrl(e.target.value)} placeholder="https://…/stream.m3u8" className={fieldCls} data-testid="live-url" />
                </div>
                <div>
                  <span className={labelCls}><Flame className="h-5 w-5" /> First item</span>
                  <Select sizing="stretch" aria-label="First item" value={pinnedProductId} onValueChange={(val) => setPinnedProductId(val)} className={`${fieldCls} !text-[19px]`}>
                    <option value="">No item pinned</option>
                    {products.map((p) => (<option key={p.id} value={p.id}>{p.title} · {ugx(p.price)}</option>))}
                  </Select>
                </div>
                <p className="flex items-start gap-2.5 rounded-[18px] bg-[rgb(var(--surface-muted))] p-3.5 text-[17px] font-semibold text-ink-500"><Info className="mt-0.5 h-5 w-5 shrink-0" /> Chat runs in your stream app.</p>
              </div>
            </BottomSheet>
          )}
        </div>
        );
      })()}

      {canAds && activeTab === "ads" && (
        <div className="space-y-5" data-testid="ads">
          <PageHeader title="Ads" onBack={backHome} />
          <p className="flex items-center gap-3 rounded-[20px] border-[1.5px] border-gold/50 bg-gold/15 p-4 text-[17px] font-black text-ink"><Info className="h-6 w-6 shrink-0" /> Plan only · no money is charged</p>
          <div>
            <span className={labelCls}>Where</span>
            <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Where">
              {([["whatsapp", "WhatsApp", MessageCircle, "bg-[#25d366] text-white"], ["meta", "Instagram", Camera, "bg-[#c13584] text-white"], ["tiktok", "TikTok", Music2, "bg-black text-white dark:bg-white dark:text-black"]] as const).map(([v, t, Icon, tone]) => (
                <button key={v} type="button" role="radio" aria-checked={adPlatform === v} onClick={() => setAdPlatform(v)} data-testid={`ad-${v}`}
                  className={`flex min-h-[76px] min-w-0 items-center gap-3 rounded-[22px] border-2 px-3 text-left text-[19px] font-black text-ink ${adPlatform === v ? "border-gold bg-gold/10 shadow-[0_0_0_3px_rgb(var(--gold)/0.25)]" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}>
                  <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[15px] ${tone}`}><Icon className="h-6 w-6" /></span>
                  <span className="min-w-0 break-words leading-tight">{t}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="store-field-70" className={labelCls}>Message</label>
            <textarea id="store-field-70" rows={2} value={adHeadline} onChange={(e) => setAdHeadline(e.target.value)} placeholder="e.g. Fresh sneakers, delivered today" className={`${fieldCls} py-3.5`} data-testid="ad-message" />
          </div>
          <div>
            <label htmlFor="store-field-71" className={labelCls}>Per day</label>
            <div className="flex min-h-[60px] items-center gap-2 rounded-[20px] border-2 border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-4 focus-within:border-gold">
              <span className="text-[17px] font-bold text-ink-500">UGX</span>
              <input id="store-field-71" inputMode="numeric" value={adBudget ? Number(adBudget.replace(/\D/g, "")).toLocaleString("en-US") : ""} onChange={(e) => setAdBudget(e.target.value.replace(/\D/g, ""))} className="min-w-0 flex-1 bg-transparent text-[21px] font-black text-ink outline-none" data-testid="ad-budget" />
            </div>
          </div>
          <div>
            <span className={labelCls}>Item</span>
            <Select sizing="stretch" aria-label="Promote Product" value={adTargetProduct} onValueChange={(val) => setAdTargetProduct(val)} className={`${fieldCls} !text-[19px]`}>
              <option value="">Whole store</option>
              {products.map((p) => (<option key={p.id} value={p.id}>{p.title} ({ugx(p.price)})</option>))}
            </Select>
          </div>
          <div>
            <span className={labelCls}>Days</span>
            <Seg label="Days" wide value={adDuration as "3" | "7" | "14"} onChange={(v) => setAdDuration(v)} testId="ad-days" options={[{ v: "3", label: "3" }, { v: "7", label: "7" }, { v: "14", label: "14" }]} />
          </div>
          <div className={`${card} space-y-2 p-4 text-[18px]`} data-testid="ad-summary">
            <p className="flex justify-between gap-3 font-semibold text-ink-500"><span>Per day</span><b className="text-ink">{ugx(Number(adBudget) || 0)}</b></p>
            <p className="flex justify-between gap-3 font-semibold text-ink-500"><span>Days</span><b className="text-ink">{adDuration}</b></p>
            <p className="flex justify-between gap-3 border-t border-[var(--border-faint)] pt-2 text-[20px] font-black text-ink"><span>Total</span><span data-testid="ad-total">{ugx((Number(adBudget) || 0) * Number(adDuration))}</span></p>
            <p className="flex justify-between gap-3 font-semibold text-ink-500"><span>Ads</span><b className="text-[#8a6d0b] dark:text-gold">Not connected</b></p>
          </div>
          <button type="button" onClick={handleLaunchAd} disabled={!adHeadline.trim()} className={`${goldBtn} min-h-16 text-[20px]`} data-testid="ad-preview">
            <Check className="h-6 w-6" strokeWidth={3} /> Preview plan
          </button>
        </div>
      )}

      {activeTab === "settings" && (
        <StoreSettings
          key={store.id}
          store={store}
          canEdit={merchant?.member_role === "owner" || merchant?.member_role === "manager"}
          onBack={backHome}
          onSaved={(patch) => setStore((prev) => (prev ? { ...prev, ...(patch as Partial<ProStore>) } : prev))}
          logo={storeLogo}
          siteHost={siteHost}
          buyUrl={buyUrl}
        />
      )}


      {/* EDIT VARIATIONS SHEET */}
      {variationProduct && (() => {
        const summary = variantSummary(variationEdit);
        return (
          <BottomSheet
            testId="variations-sheet"
            title="Variations"
            subtitle={variationProduct.title}
            imageUrl={variationProduct.image_url}
            onClose={() => { setVariationProduct(null); setError(""); }}
            footer={
              <div className="space-y-2.5">
                {summary.count > 0 && (
                  <p className="flex items-center justify-between gap-3 px-1 text-[17px] font-bold text-ink-500" data-testid="variations-summary">
                    <span>{summary.count} variant{summary.count === 1 ? "" : "s"}</span>
                    {summary.from != null && <b className="font-black text-ink">From {ugx(summary.from)}</b>}
                  </p>
                )}
                {error && <p className="rounded-2xl bg-red-600/10 px-4 py-3 text-base font-bold text-red-600" role="alert">{error}</p>}
                <button
                  type="button"
                  onClick={handleSaveVariations}
                  disabled={savingVariations}
                  className="flex min-h-16 w-full items-center justify-center gap-2.5 rounded-full bg-gold text-xl font-black text-ink-gold shadow-[0_8px_22px_rgb(var(--gold)/0.35)] transition active:scale-[.98] disabled:opacity-50"
                >
                  {savingVariations ? <Loader2 className="h-6 w-6 animate-spin" /> : <Check className="h-6 w-6" strokeWidth={3} />}
                  {savingVariations ? "Saving…" : "Save variations"}
                </button>
              </div>
            }
          >
            <VariationEditor mode="sheet" value={variationEdit} onChange={(next) => { setVariationEdit(next); setError(""); }} settings={variationSettings} basePrice={variationProduct.price} baseStock={variationProduct.inventory_quantity} />
          </BottomSheet>
        );
      })()}

      {/* STOREFRONT PREVIEW MODAL */}
      {showStorefrontPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-md rounded-[32px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-2xl space-y-3 my-4">
            <div className="flex items-center justify-between border-b border-[var(--border-faint)] pb-2.5">
              <div>
                <h3 className="font-bold text-sm text-ink flex items-center gap-1.5">
                  <Eye className="h-4 w-4 text-gold" />
                  <span>Customer View Preview ({themeLayout.toUpperCase()})</span>
                </h3>
                <p className="text-[10px] text-ink-500">
                  {customDomain ? customDomain : `peebee.online/${store.category}/${store.slug}`}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowStorefrontPreview(false)}
                className="rounded-full p-1.5 text-ink-500 hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[rgb(var(--surface-muted))] p-1 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setPreviewScreen("storefront")}
                className={`rounded-xl py-2 transition text-center ${
                  previewScreen === "storefront"
                    ? "bg-gold text-ink-gold shadow-sm font-extrabold"
                    : "text-ink-500 hover:text-ink"
                }`}
              >
                1. Storefront
              </button>
              <button
                type="button"
                onClick={() => setPreviewScreen("product")}
                className={`rounded-xl py-2 transition text-center ${
                  previewScreen === "product"
                    ? "bg-gold text-ink-gold shadow-sm font-extrabold"
                    : "text-ink-500 hover:text-ink"
                }`}
              >
                2. Product
              </button>
              <button
                type="button"
                onClick={() => setPreviewScreen("cart")}
                className={`rounded-xl py-2 transition text-center ${
                  previewScreen === "cart"
                    ? "bg-gold text-ink-gold shadow-sm font-extrabold"
                    : "text-ink-500 hover:text-ink"
                }`}
              >
                3. Cart
              </button>
            </div>

            <div className="rounded-[32px] border-2 border-neutral-700 bg-[rgb(var(--color-bg))] p-3.5 space-y-3 max-h-[580px] overflow-y-auto no-scrollbar shadow-inner text-ink">
              {previewScreen === "storefront" && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[rgb(var(--surface-muted))] text-ink">
                      <LayoutGrid className="h-4.5 w-4.5" />
                    </div>
                    <div className="text-center min-w-0 px-2">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-ink-500">
                        {store.address || "Kampala, UG"}
                      </p>
                      <h4 className="text-xs font-black text-ink truncate">{store.name}</h4>
                    </div>
                    <div className="h-9 w-9 rounded-full bg-gold/20 border border-gold/40 flex items-center justify-center text-xs font-bold text-gold">
                      {store.name.slice(0, 2).toUpperCase()}
                    </div>
                  </div>

                  {loyaltyEnabled && (
                    <div className="rounded-xl bg-gold/15 px-3 py-1.5 text-[10px] font-bold text-gold flex items-center justify-between">
                      <span>🎁 VIP Loyalty Active: Earn {loyaltyCashback}% cashback points</span>
                      <span>ELITE</span>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <div className="field-box flex-1 flex items-center rounded-xl px-3 py-2 text-xs">
                      <Search className="h-3.5 w-3.5 text-ink-500 mr-2 shrink-0" />
                      <span className="text-[11px] text-ink-500">Search products…</span>
                    </div>
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold/15 text-gold border border-gold/30">
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                    </div>
                  </div>

                  <div className="relative overflow-hidden rounded-[24px] border border-gold/30 bg-gradient-to-r from-gold/20 via-gold/10 to-[rgb(var(--surface-card))] p-3">
                    <div className="flex items-center gap-2.5">
                      <div className="h-16 w-16 rounded-xl bg-neutral-900 overflow-hidden shrink-0">
                        {products[0]?.image_url ? (
                          <img src={products[0].image_url || undefined} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-xl">🛍️</div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="rounded-full bg-gold/30 px-2 py-0.5 text-[8px] font-black uppercase text-gold">
                          {heroCtaText || "Featured"}
                        </span>
                        <h5 className="text-xs font-bold text-ink truncate mt-0.5">
                          {heroHeadline || products[0]?.title || "Store Collection"}
                        </h5>
                        <p className="text-[9px] text-ink-500 line-clamp-1">
                          {heroSubheadline || "Up to 40% OFF trending products"}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-1.5 overflow-x-auto text-[10px] font-bold">
                    <span className="rounded-full bg-gold px-3 py-1 text-ink-gold">All</span>
                    {collections.map((c) => (
                      <span
                        key={c.id}
                        className="rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 text-ink whitespace-nowrap"
                      >
                        {c.title}
                      </span>
                    ))}
                    <span className="rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 text-ink-500">Popular</span>
                  </div>

                  <div className={themeLayout === "compact" ? "space-y-2 pt-1" : "grid grid-cols-2 gap-2 pt-1"}>
                    {(products.length > 0 ? products.slice(0, 4) : [1, 2]).map((item, idx) => {
                      const prod = typeof item === "object" ? item : null;
                      return (
                        <div
                          key={idx}
                          className="rounded-[20px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-2.5 space-y-1.5"
                        >
                          <div className="relative aspect-[4/5] rounded-[16px] bg-neutral-900 overflow-hidden">
                            {prod?.image_url ? (
                              <img src={prod.image_url || undefined} alt="" className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-2xl">🛍️</div>
                            )}
                            <div className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/40 backdrop-blur-xs flex items-center justify-center text-white">
                              <Heart className="h-3 w-3" />
                            </div>
                          </div>
                          <div className="text-[11px] font-bold text-ink truncate">{prod?.title || `Product Item ${idx + 1}`}</div>
                          <div className="flex items-center justify-between pt-0.5">
                            <span className="text-[11px] font-black text-ink">{ugx(prod?.price || 15000)}</span>
                            <div className="flex h-5 w-5 items-center justify-center rounded-full bg-gold text-ink-gold text-[10px] font-bold">
                              +
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {previewScreen === "product" && (
                <div className="space-y-3">
                  <div className="relative h-48 w-full rounded-b-[28px] bg-neutral-900 overflow-hidden -mx-3.5 -mt-3.5 mb-2">
                    {products[0]?.image_url ? (
                      <img src={products[0].image_url || undefined} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-4xl">🛍️</div>
                    )}
                    <div className="absolute top-3 left-3 h-8 w-8 rounded-full bg-black/40 backdrop-blur-xs flex items-center justify-center text-white">
                      <ChevronRight className="h-4 w-4 rotate-180" />
                    </div>
                  </div>

                  <div className="flex items-start justify-between">
                    <div>
                      <h4 className="text-sm font-extrabold text-ink">{products[0]?.title || "Designer Item"}</h4>
                      <p className="text-[10px] text-gold font-semibold">Premium Collection</p>
                    </div>
                    <span className="text-sm font-black text-gold">{ugx(products[0]?.price || 25000)}</span>
                  </div>

                  <p className="text-[10px] text-ink-500 leading-relaxed">
                    {products[0]?.description || "Soft comfortable fabric with elegant tailoring and versatile styling."}
                  </p>

                  <div className="space-y-1">
                    <span className="text-[10px] font-bold uppercase text-ink">Size</span>
                    <div className="flex gap-1.5">
                      {["S", "M", "L", "XL"].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setPreviewSelectedSize(s)}
                          className={`h-7 w-8 rounded-lg text-[10px] font-bold ${
                            previewSelectedSize === s ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink-500"
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-faint)]">
                    <button
                      type="button"
                      className="flex-1 h-10 rounded-full bg-gold text-xs font-bold text-ink-gold shadow-sm"
                    >
                      Buy Now
                    </button>
                    <div className="h-10 w-10 rounded-full bg-[rgb(var(--surface-muted))] border border-[var(--border-faint)] flex items-center justify-center text-ink">
                      <ShoppingBag className="h-4 w-4" />
                    </div>
                  </div>
                </div>
              )}

              {previewScreen === "cart" && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-[var(--border-faint)] pb-2">
                    <LayoutGrid className="h-4 w-4 text-ink-500" />
                    <span className="text-xs font-bold text-ink">Cart</span>
                    <div className="h-6 w-6 rounded-full bg-gold/20 text-gold flex items-center justify-center text-[10px] font-bold">
                      PB
                    </div>
                  </div>

                  <div className="space-y-2">
                    {[1, 2].map((i) => (
                      <div
                        key={i}
                        className="rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="h-10 w-10 rounded-lg bg-neutral-900 overflow-hidden shrink-0">
                          {products[i - 1]?.image_url ? (
                            <img src={products[i - 1]?.image_url || undefined} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-xs">🛍️</div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-bold text-ink truncate">
                            {products[i - 1]?.title || `Store Item ${i}`}
                          </p>
                          <span className="text-[10px] font-black text-gold">{ugx(products[i - 1]?.price || 15000)}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold text-ink">- 1 +</span>
                          <span className="h-4 w-4 rounded-md bg-gold flex items-center justify-center text-ink-gold text-[9px] font-black">
                            ✓
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {discounts.length > 0 && (
                    <div className="rounded-xl bg-gold/15 px-3 py-1.5 text-[10px] font-bold text-gold flex items-center justify-between">
                      <span>🏷️ Promo applied: {discounts[0].code}</span>
                      <span>{discounts[0].title}</span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-[var(--border-faint)] flex items-center justify-between">
                    <div>
                      <span className="text-[9px] font-bold uppercase text-ink-500 block">Total</span>
                      <span className="text-xs font-black text-gold">{ugx(35000)}</span>
                    </div>
                    <button
                      type="button"
                      className="rounded-full bg-gold px-5 py-2 text-xs font-bold text-ink-gold shadow-sm"
                    >
                      Pay Now
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
