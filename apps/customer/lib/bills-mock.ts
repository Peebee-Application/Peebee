import type { ComponentType } from "react";
import { Droplets, GraduationCap, Landmark, Smartphone, Sun, Tv, Wifi, Zap } from "lucide-react";

export type BillScreen = "home" | "form" | "review" | "processing" | "receipt" | "history";
export type BillCategory = "Utilities" | "Airtime & Data" | "Pay TV" | "Internet" | "Solar" | "School" | "Gov";
export type BillStatus = "Paid" | "Pending" | "Failed";
export type BillMode = "a" | "b";
export type BillPayMethod = "wallet" | "momo" | "card";

export interface BillBundle {
  name: string;
  detail: string;
  price: number;
}

export interface Biller {
  id: string;
  name: string;
  short: string;
  cat: BillCategory;
  icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  field: string;
  placeholder: string;
  modes?: [string, string];
  customer: string;
  ref: string;
  token?: boolean;
  due?: number;
  bundles?: BillBundle[];
}

export interface SavedBillAccount {
  id: string;
  biller: string;
  nick: string;
  account: string;
  last4: string;
  mode?: BillMode;
}

export interface BillPaymentRecord {
  id: string;
  biller: string;
  title: string;
  account: string;
  ref: string;
  date: string;
  amount: number;
  status: BillStatus;
  mode?: BillMode;
  method?: BillPayMethod;
  reference: string;
  token?: string;
  units?: string;
}

export interface BillFormState {
  billerId: string;
  mode: BillMode;
  account: string;
  verified: boolean;
  save: boolean;
  nickname: string;
  bundle?: number;
}

export interface BillPayState {
  amount: number;
  method: BillPayMethod;
}

export const BILL_CATEGORIES: ("All" | BillCategory)[] = [
  "All",
  "Utilities",
  "Airtime & Data",
  "Pay TV",
  "Internet",
  "Solar",
  "School",
  "Gov",
];

export const BILL_FEE = 500;
export const BILL_QUICK_AMOUNTS = [10000, 20000, 50000, 100000];
export const MOCK_WALLET_BALANCE = 340000;
export const MOCK_TOKEN = "4821 9034 1172 8840 5512";

export const BILLERS: Biller[] = [
  {
    id: "uedcl",
    name: "UEDCL Light",
    short: "UEDCL Light",
    cat: "Utilities",
    icon: Zap,
    field: "Meter number",
    placeholder: "Enter 11-digit meter number",
    modes: ["Prepaid (Yaka)", "Postpaid"],
    customer: "KAMAU JOHN",
    ref: "0421 7788 4821",
    token: true,
    due: 86400,
  },
  {
    id: "nwsc",
    name: "NWSC",
    short: "NWSC",
    cat: "Utilities",
    icon: Droplets,
    field: "Account number",
    placeholder: "Enter NWSC account number",
    customer: "NABIRYE GRACE",
    ref: "2104 5567 1094",
    due: 42300,
  },
  {
    id: "mtn",
    name: "MTN Uganda",
    short: "MTN Uganda",
    cat: "Airtime & Data",
    icon: Smartphone,
    field: "Phone number",
    placeholder: "0772 000 000",
    modes: ["Airtime", "Data Bundles"],
    customer: "NAKATO SARAH",
    ref: "0772 456 118",
    bundles: [
      { name: "Daily 250MB", detail: "Valid 24 hours", price: 1000 },
      { name: "Weekly 1.5GB", detail: "Valid 7 days", price: 5000 },
      { name: "Monthly 6GB", detail: "Valid 30 days", price: 20000 },
      { name: "Monthly 22GB", detail: "Valid 30 days", price: 50000 },
    ],
  },
  {
    id: "airtel",
    name: "Airtel Uganda",
    short: "Airtel Uganda",
    cat: "Airtime & Data",
    icon: Smartphone,
    field: "Phone number",
    placeholder: "0701 000 000",
    modes: ["Airtime", "Data Bundles"],
    customer: "OKELLO BRIAN",
    ref: "0701 223 904",
    bundles: [
      { name: "Daily 300MB", detail: "Valid 24 hours", price: 1000 },
      { name: "Weekly 2GB", detail: "Valid 7 days", price: 5000 },
      { name: "Monthly 7GB", detail: "Valid 30 days", price: 20000 },
      { name: "Monthly 25GB", detail: "Valid 30 days", price: 50000 },
    ],
  },
  {
    id: "dstv",
    name: "DStv",
    short: "DStv",
    cat: "Pay TV",
    icon: Tv,
    field: "Smartcard number",
    placeholder: "Enter smartcard number",
    customer: "SSEKANDI PAUL",
    ref: "7024 8813 55",
    modes: ["Renew", "Change package"],
  },
  { id: "gotv", name: "GOtv", short: "GOtv", cat: "Pay TV", icon: Tv, field: "IUC number", placeholder: "Enter IUC number", customer: "ATIM JOYCE", ref: "2011 4470 92" },
  { id: "startimes", name: "StarTimes", short: "StarTimes", cat: "Pay TV", icon: Tv, field: "Smartcard number", placeholder: "Enter smartcard number", customer: "MUGISHA ERIC", ref: "0218 6630 41" },
  { id: "azam", name: "Azam TV", short: "Azam TV", cat: "Pay TV", icon: Tv, field: "Smartcard number", placeholder: "Enter smartcard number", customer: "NAMUSOKE RITAH", ref: "4102 7781 06" },
  { id: "zukutv", name: "Zuku TV", short: "Zuku TV", cat: "Pay TV", icon: Tv, field: "Account number", placeholder: "Enter account number", customer: "WASSWA DANIEL", ref: "ZK 330 918" },
  { id: "zukufiber", name: "Zuku Fiber", short: "Zuku Fiber", cat: "Internet", icon: Wifi, field: "Account number", placeholder: "Enter account number", customer: "NALUBEGA ESTHER", ref: "ZF 118 204" },
  { id: "roke", name: "Roke Telkom", short: "Roke Telkom", cat: "Internet", icon: Wifi, field: "Account number", placeholder: "Enter account number", customer: "KATO HENRY", ref: "RK 902 117" },
  { id: "liquid", name: "Liquid Home", short: "Liquid Home", cat: "Internet", icon: Wifi, field: "Account number", placeholder: "Enter account number", customer: "ACHEN BRENDA", ref: "LH 551 320" },
  { id: "savanna", name: "Savanna Fibre", short: "Savanna Fibre", cat: "Internet", icon: Wifi, field: "Account number", placeholder: "Enter account number", customer: "OPIO SAMUEL", ref: "SF 774 012" },
  { id: "mkopa", name: "M-KOPA", short: "M-KOPA", cat: "Solar", icon: Sun, field: "Account number", placeholder: "Enter M-KOPA account number", customer: "AUMA FLORENCE", ref: "MK 4820 1173", token: true },
  { id: "sunking", name: "Sun King", short: "Sun King", cat: "Solar", icon: Sun, field: "Account number", placeholder: "Enter Sun King account number", customer: "WAFULA PETER", ref: "SK 2210 9084", token: true },
  { id: "dlight", name: "d.light", short: "d.light", cat: "Solar", icon: Sun, field: "Account number", placeholder: "Enter d.light account number", customer: "NAKITTO DIANA", ref: "DL 6630 2215", token: true },
  { id: "tugende", name: "Tugende", short: "Tugende", cat: "Solar", icon: Sun, field: "Account number", placeholder: "Enter Tugende account number", customer: "SSENTONGO IVAN", ref: "TG 1109 4472" },
  { id: "schoolpay", name: "SchoolPay", short: "SchoolPay", cat: "School", icon: GraduationCap, field: "Student payment code", placeholder: "Enter school fees code", customer: "NAMATOVU SHARON", ref: "1004 882 317", due: 450000 },
  { id: "ura", name: "URA PRN", short: "URA PRN", cat: "Gov", icon: Landmark, field: "PRN", placeholder: "Enter 13-digit PRN", customer: "KASULE RONALD", ref: "2230 0451 8876", due: 150000 },
  { id: "kcca", name: "KCCA PRN", short: "KCCA PRN", cat: "Gov", icon: Landmark, field: "PRN", placeholder: "Enter PRN", customer: "NAKAWUNDE IRENE", ref: "2230 0912 3345", due: 60000 },
  { id: "nssf", name: "NSSF", short: "NSSF", cat: "Gov", icon: Landmark, field: "Reference number", placeholder: "Enter NSSF reference", customer: "MUKASA JOSEPH", ref: "NSSF 7781 203", due: 200000 },
];

export const INITIAL_SAVED_ACCOUNTS: SavedBillAccount[] = [
  { id: "s1", biller: "uedcl", nick: "Home Yaka", account: "0421 7788 4821", last4: "4821", mode: "a" },
  { id: "s2", biller: "nwsc", nick: "Mum's NWSC", account: "2104 5567 1094", last4: "1094" },
  { id: "s3", biller: "dstv", nick: "Lounge DStv", account: "7024 8813 55", last4: "1355" },
  { id: "s4", biller: "mtn", nick: "My MTN", account: "0772 456 118", last4: "6118", mode: "a" },
];

export const INITIAL_BILL_HISTORY: BillPaymentRecord[] = [
  { id: "h1", biller: "uedcl", title: "Home Yaka", account: "0421 7788 4821", ref: "••••4821", date: "Today, 09:12", amount: 50500, status: "Paid", mode: "a", method: "wallet", reference: "PB-BIL-7K2M9Q", token: MOCK_TOKEN, units: "78.4 kWh" },
  { id: "h2", biller: "nwsc", title: "Mum's NWSC", account: "2104 5567 1094", ref: "••••1094", date: "Today, 08:40", amount: 42800, status: "Pending", method: "momo", reference: "PB-BIL-4P9X2L" },
  { id: "h3", biller: "mtn", title: "My MTN", account: "0772 456 118", ref: "••••6118", date: "Yesterday, 19:05", amount: 10500, status: "Paid", mode: "a", method: "wallet", reference: "PB-BIL-9D3R1N" },
  { id: "h4", biller: "uedcl", title: "Office UEDCL", account: "0421 1190 7730", ref: "••••7730", date: "28 Dec, 14:22", amount: 86900, status: "Failed", mode: "b", method: "momo", reference: "PB-BIL-2V8C5T" },
  { id: "h5", biller: "schoolpay", title: "SchoolPay", account: "1004 882 317", ref: "••••2317", date: "22 Dec, 11:30", amount: 450500, status: "Paid", method: "card", reference: "PB-BIL-6H1W8B" },
  { id: "h6", biller: "mkopa", title: "M-KOPA", account: "MK 4820 1173", ref: "••••1173", date: "20 Dec, 17:48", amount: 15500, status: "Paid", method: "wallet", reference: "PB-BIL-3Q7Z4K", token: "2290 8814 5502 9183 4407", units: "7 days" },
  { id: "h7", biller: "ura", title: "URA PRN", account: "2230 0451 8876", ref: "••••8876", date: "18 Dec, 10:02", amount: 150500, status: "Pending", method: "momo", reference: "PB-BIL-8J5M2P" },
];

export function billerById(id: string): Biller {
  return BILLERS.find((b) => b.id === id) ?? BILLERS[0]!;
}

export function ugx(amount: number): string {
  return `UGX ${Math.round(amount).toLocaleString("en-UG")}`;
}

export function formatNum(amount: number): string {
  return Math.round(amount).toLocaleString("en-UG");
}

export function makeBillReference(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i += 1) code += chars[Math.floor(Math.random() * chars.length)]!;
  return `PB-BIL-${code}`;
}

export function makeLast4(account: string): string {
  const clean = account.replace(/\D/g, "");
  return clean.slice(-4) || account.replace(/\s+/g, "").slice(-4) || "0000";
}

export function methodLabel(method: BillPayMethod): string {
  if (method === "wallet") return "Peebee Main Wallet";
  if (method === "momo") return "Mobile Money";
  return "Debit / Credit Card";
}
