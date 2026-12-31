import type { BillCategoryId } from "./gateway.js";

export type BillerBundleDef = {
  name: string;
  detail: string;
  price: number;
};

export type BillerCatalogItem = {
  id: string;
  name: string;
  short: string;
  category: BillCategoryId;
  categoryLabel: string;
  routingUnit: string;
  field: string;
  placeholder: string;
  modes?: [string, string];
  sampleCustomer: string;
  sampleRef: string;
  token?: boolean;
  sampleDue?: number;
  bundles?: BillerBundleDef[];
};

export const ALL_BILL_CATEGORIES: { id: BillCategoryId; label: string; routingUnit: string }[] = [
  { id: "utilities", label: "Utilities", routingUnit: "bills.utilities" },
  { id: "airtime", label: "Airtime & Data", routingUnit: "bills.airtime" },
  { id: "pay_tv", label: "Pay TV", routingUnit: "bills.pay_tv" },
  { id: "internet", label: "Internet", routingUnit: "bills.internet" },
  { id: "solar", label: "Solar", routingUnit: "bills.solar" },
  { id: "school", label: "School", routingUnit: "bills.school" },
  { id: "gov", label: "Gov", routingUnit: "bills.gov" },
];

export const BILLERS_CATALOG: BillerCatalogItem[] = [
  {
    id: "uedcl",
    name: "UEDCL Light",
    short: "UEDCL Light",
    category: "utilities",
    categoryLabel: "Utilities",
    routingUnit: "bills.utilities",
    field: "Meter number",
    placeholder: "Enter 11-digit meter number",
    modes: ["Prepaid (Yaka)", "Postpaid"],
    sampleCustomer: "KAMAU JOHN",
    sampleRef: "0421 7788 4821",
    token: true,
    sampleDue: 86400,
  },
  {
    id: "nwsc",
    name: "NWSC",
    short: "NWSC",
    category: "utilities",
    categoryLabel: "Utilities",
    routingUnit: "bills.utilities",
    field: "Account number",
    placeholder: "Enter NWSC account number",
    sampleCustomer: "NABIRYE GRACE",
    sampleRef: "2104 5567 1094",
    sampleDue: 42300,
  },
  {
    id: "mtn",
    name: "MTN Uganda",
    short: "MTN Uganda",
    category: "airtime",
    categoryLabel: "Airtime & Data",
    routingUnit: "bills.airtime",
    field: "Phone number",
    placeholder: "0772 000 000",
    modes: ["Airtime", "Data Bundles"],
    sampleCustomer: "NAKATO SARAH",
    sampleRef: "0772 456 118",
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
    category: "airtime",
    categoryLabel: "Airtime & Data",
    routingUnit: "bills.airtime",
    field: "Phone number",
    placeholder: "0701 000 000",
    modes: ["Airtime", "Data Bundles"],
    sampleCustomer: "OKELLO BRIAN",
    sampleRef: "0701 223 904",
    bundles: [
      { name: "Daily 300MB", detail: "Valid 24 hours", price: 1000 },
      { name: "Weekly 2GB", detail: "Valid 7 days", price: 5000 },
      { name: "Monthly 7GB", detail: "Valid 30 days", price: 20000 },
      { name: "Monthly 25GB", detail: "Valid 30 days", price: 50000 },
    ],
  },
  { id: "dstv", name: "DStv", short: "DStv", category: "pay_tv", categoryLabel: "Pay TV", routingUnit: "bills.pay_tv", field: "Smartcard number", placeholder: "Enter smartcard number", sampleCustomer: "SSEKANDI PAUL", sampleRef: "7024 8813 55", modes: ["Renew", "Change package"] },
  { id: "gotv", name: "GOtv", short: "GOtv", category: "pay_tv", categoryLabel: "Pay TV", routingUnit: "bills.pay_tv", field: "IUC number", placeholder: "Enter IUC number", sampleCustomer: "ATIM JOYCE", sampleRef: "2011 4470 92" },
  { id: "startimes", name: "StarTimes", short: "StarTimes", category: "pay_tv", categoryLabel: "Pay TV", routingUnit: "bills.pay_tv", field: "Smartcard number", placeholder: "Enter smartcard number", sampleCustomer: "MUGISHA ERIC", sampleRef: "0218 6630 41" },
  { id: "azam", name: "Azam TV", short: "Azam TV", category: "pay_tv", categoryLabel: "Pay TV", routingUnit: "bills.pay_tv", field: "Smartcard number", placeholder: "Enter smartcard number", sampleCustomer: "NAMUSOKE RITAH", sampleRef: "4102 7781 06" },
  { id: "zukutv", name: "Zuku TV", short: "Zuku TV", category: "pay_tv", categoryLabel: "Pay TV", routingUnit: "bills.pay_tv", field: "Account number", placeholder: "Enter account number", sampleCustomer: "WASSWA DANIEL", sampleRef: "ZK 330 918" },
  { id: "zukufiber", name: "Zuku Fiber", short: "Zuku Fiber", category: "internet", categoryLabel: "Internet", routingUnit: "bills.internet", field: "Account number", placeholder: "Enter account number", sampleCustomer: "NALUBEGA ESTHER", sampleRef: "ZF 118 204" },
  { id: "roke", name: "Roke Telkom", short: "Roke Telkom", category: "internet", categoryLabel: "Internet", routingUnit: "bills.internet", field: "Account number", placeholder: "Enter account number", sampleCustomer: "KATO HENRY", sampleRef: "RK 902 117" },
  { id: "liquid", name: "Liquid Home", short: "Liquid Home", category: "internet", categoryLabel: "Internet", routingUnit: "bills.internet", field: "Account number", placeholder: "Enter account number", sampleCustomer: "ACHEN BRENDA", sampleRef: "LH 551 320" },
  { id: "savanna", name: "Savanna Fibre", short: "Savanna Fibre", category: "internet", categoryLabel: "Internet", routingUnit: "bills.internet", field: "Account number", placeholder: "Enter account number", sampleCustomer: "OPIO SAMUEL", sampleRef: "SF 774 012" },
  { id: "mkopa", name: "M-KOPA", short: "M-KOPA", category: "solar", categoryLabel: "Solar", routingUnit: "bills.solar", field: "Account number", placeholder: "Enter M-KOPA account number", sampleCustomer: "AUMA FLORENCE", sampleRef: "MK 4820 1173", token: true },
  { id: "sunking", name: "Sun King", short: "Sun King", category: "solar", categoryLabel: "Solar", routingUnit: "bills.solar", field: "Account number", placeholder: "Enter Sun King account number", sampleCustomer: "WAFULA PETER", sampleRef: "SK 2210 9084", token: true },
  { id: "dlight", name: "d.light", short: "d.light", category: "solar", categoryLabel: "Solar", routingUnit: "bills.solar", field: "Account number", placeholder: "Enter d.light account number", sampleCustomer: "NAKITTO DIANA", sampleRef: "DL 6630 2215", token: true },
  { id: "tugende", name: "Tugende", short: "Tugende", category: "solar", categoryLabel: "Solar", routingUnit: "bills.solar", field: "Account number", placeholder: "Enter Tugende account number", sampleCustomer: "SSENTONGO IVAN", sampleRef: "TG 1109 4472" },
  { id: "schoolpay", name: "SchoolPay", short: "SchoolPay", category: "school", categoryLabel: "School", routingUnit: "bills.school", field: "Student payment code", placeholder: "Enter school fees code", sampleCustomer: "NAMATOVU SHARON", sampleRef: "1004 882 317", sampleDue: 450000 },
  { id: "ura", name: "URA PRN", short: "URA PRN", category: "gov", categoryLabel: "Gov", routingUnit: "bills.gov", field: "PRN", placeholder: "Enter 13-digit PRN", sampleCustomer: "KASULE RONALD", sampleRef: "2230 0451 8876", sampleDue: 150000 },
  { id: "kcca", name: "KCCA PRN", short: "KCCA PRN", category: "gov", categoryLabel: "Gov", routingUnit: "bills.gov", field: "PRN", placeholder: "Enter PRN", sampleCustomer: "NAKAWUNDE IRENE", sampleRef: "2230 0912 3345", sampleDue: 60000 },
  { id: "nssf", name: "NSSF", short: "NSSF", category: "gov", categoryLabel: "Gov", routingUnit: "bills.gov", field: "Reference number", placeholder: "Enter NSSF reference", sampleCustomer: "MUKASA JOSEPH", sampleRef: "NSSF 7781 203", sampleDue: 200000 },
];

export function findBiller(billerCode: string): BillerCatalogItem | undefined {
  return BILLERS_CATALOG.find((b) => b.id === billerCode.toLowerCase());
}
