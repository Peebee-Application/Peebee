/**
 * The Peebee receipt email: one layout for every module and every status. Inline styles only (email clients ignore
 * stylesheets), brand palette only: ink #0A0A0A, cream #F7F3EE, gold #C9A227 and a white card surface.
 */

export type ReceiptStatus = "successful" | "pending" | "abandoned" | "unsuccessful";
export const RECEIPT_STATUSES: ReceiptStatus[] = ["successful", "pending", "abandoned", "unsuccessful"];

import type { ReceiptAddon } from "./addons.js";

export type ReceiptLine = { label: string; amount?: number; value?: string; imageUrl?: string | null };
export type ReceiptRoute = { pickup: string; dropoff: string; distanceKm?: number | null; mapUrl?: string | null };
export type ReceiptImage = { url: string; alt: string };

/** Absolute https URL for an image or link, or null. Relative paths resolve against peebee.online (or the given base). */
export function absoluteUrl(raw: unknown, base = "https://peebee.online"): string | null {
  if (typeof raw !== "string") return null;
  const u = raw.trim();
  if (!u || /["'<>\s]/.test(u)) return null;
  if (/^https:\/\//i.test(u)) return u;
  if (/^http:\/\//i.test(u)) return "https://" + u.slice(7);
  if (u.startsWith("//")) return "https:" + u;
  if (u.startsWith("/")) return base.replace(/\/$/, "") + u;
  return null;
}

export type ReceiptInput = {
  status: ReceiptStatus;
  amount: number;
  currency?: string;
  reference: string;
  module: string;
  title?: string;
  customerName?: string | null;
  method?: string | null;
  at: string | Date;
  lines?: ReceiptLine[];
  sandbox?: boolean;
  /** The main picture: the dish, product, course, campaign or channel. */
  hero?: ReceiptImage | null;
  /** Rides and deliveries: pickup to drop-off, with a static map when one is available. */
  route?: ReceiptRoute | null;
  /** Dynamic addons (upsells, cross-sells, discounts, special offers), already filtered for this receipt. */
  addons?: ReceiptAddon[];
};

const INK = "#0A0A0A";
const CREAM = "#F7F3EE";
const GOLD = "#C9A227";
const SURFACE = "#FFFFFF";
const MUTED = "#6B6B6B";
const FAINT = "#E8E1D6";

const COPY: Record<ReceiptStatus, { pill: string; heading: string; message: string; pillBg: string; pillFg: string }> = {
  successful: { pill: "Successful", heading: "Payment received", message: "Thank you. Your payment went through and this email is your receipt.", pillBg: GOLD, pillFg: INK },
  pending: { pill: "Pending", heading: "Payment pending", message: "We are waiting for your payment to be confirmed. You do not need to pay again; we will email you as soon as it settles.", pillBg: CREAM, pillFg: INK },
  abandoned: { pill: "Unconfirmed", heading: "Payment confirmation unavailable", message: "Peebee has not confirmed the outcome of this checkout. Payment confirmation can arrive later. Do not pay again while the payment is unresolved. Check your payment status and balance in the Peebee app; if money was deducted or you are unsure, contact support with this reference.", pillBg: FAINT, pillFg: INK },
  unsuccessful: { pill: "Unsuccessful", heading: "Payment unsuccessful", message: "This payment was reported unsuccessful. Check your payment status and balance before trying again. If money was deducted or you are unsure, contact support with this reference.", pillBg: INK, pillFg: CREAM },
};

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** "UGX 12,500". Whole shillings, no decimals. */
export function formatUgx(amount: number, currency = "UGX"): string {
  const n = Math.round(Number.isFinite(amount) ? amount : 0);
  const sign = n < 0 ? "-" : "";
  return `${sign}${currency} ${Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

/** SQLite "YYYY-MM-DD HH:MM:SS" is UTC; ISO strings carry their own zone. */
export function parseDbTime(value: string | Date): Date {
  if (value instanceof Date) return value;
  const s = String(value);
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(" ", "T")}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/** East Africa Time (UTC+3, no daylight saving), computed without relying on the runtime's time-zone data. */
export function formatEat(value: string | Date): string {
  const d = new Date(parseDbTime(value).getTime() + 3 * 3600_000);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const h = d.getUTCHours();
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hour12}:${mm} ${h < 12 ? "AM" : "PM"} EAT`;
}

export function receiptSubject(input: Pick<ReceiptInput, "status" | "module" | "amount" | "currency">): string {
  const amount = formatUgx(input.amount, input.currency);
  switch (input.status) {
    case "successful": return `Your Peebee receipt: ${input.module}, ${amount}`;
    case "pending": return `Payment pending: ${input.module}, ${amount}`;
    case "abandoned": return `Payment not confirmed: ${input.module}, ${amount}`;
    default: return `Payment unsuccessful: ${input.module}, ${amount}`;
  }
}

export function renderReceipt(input: ReceiptInput): { subject: string; html: string; text: string } {
  const copy = COPY[input.status];
  const currency = input.currency || "UGX";
  const amount = formatUgx(input.amount, currency);
  const when = formatEat(input.at);
  const subject = receiptSubject(input);
  const greeting = input.customerName ? `Hi ${input.customerName.split(" ")[0]},` : "Hi,";
  const details: Array<[string, string]> = [
    ["Reference", input.reference],
    ["Service", input.module],
    ...(input.title ? [["Item", input.title] as [string, string]] : []),
    ...(input.method ? [["Payment method", input.method] as [string, string]] : []),
    ["Date", when],
    ["Status", copy.pill],
  ];
  const lines = (input.lines ?? []).filter((l) => l.label);
  const lineValue = (l: ReceiptLine) => (l.amount != null ? formatUgx(l.amount, currency) : l.value ?? "");

  const hero = input.hero ? absoluteUrl(input.hero.url) : null;
  const route = input.route && (input.route.pickup || input.route.dropoff) ? input.route : null;
  const mapUrl = route ? absoluteUrl(route.mapUrl) : null;
  const addons = (input.addons ?? []).filter((a) => a.title);
  const img = (url: string, alt: string, w: number, h: number, radius: number) =>
    '<img src="' + escapeHtml(url) + '" alt="' + escapeHtml(alt) + '" width="' + w + '" height="' + h + '" style="display:block;width:' + w + 'px;max-width:100%;height:' + h + 'px;border:0;outline:none;border-radius:' + radius + 'px;object-fit:cover;background:' + CREAM + ';">';
  const heroHtml = hero ? '<div style="margin:0 0 20px;">' + img(hero, input.hero!.alt || input.module, 510, 220, 12) + '</div>' : "";
  const routeHtml = !route ? "" :
    '<div style="margin:0 0 20px;border:1px solid ' + FAINT + ';border-radius:12px;overflow:hidden;background:' + CREAM + ';">' +
    (mapUrl ? img(mapUrl, "Route from " + route.pickup + " to " + route.dropoff, 510, 238, 0) : "") +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:12px 14px;">' +
    '<tr><td width="18" style="vertical-align:top;padding:4px 0;"><span style="display:inline-block;width:10px;height:10px;border-radius:5px;background:' + INK + ';"></span></td><td style="font-size:14px;color:' + INK + ';padding:2px 0;"><span style="color:' + MUTED + ';font-size:12px;">Pickup</span><br>' + escapeHtml(route.pickup || "Pickup point") + '</td></tr>' +
    '<tr><td width="18" style="vertical-align:top;padding:4px 0;"><span style="display:inline-block;width:10px;height:10px;border-radius:5px;background:' + GOLD + ';"></span></td><td style="font-size:14px;color:' + INK + ';padding:2px 0;"><span style="color:' + MUTED + ';font-size:12px;">Drop-off</span><br>' + escapeHtml(route.dropoff || "Drop-off point") + '</td></tr>' +
    (route.distanceKm && route.distanceKm > 0 ? '<tr><td></td><td style="font-size:12px;color:' + MUTED + ';padding-top:4px;">' + route.distanceKm.toFixed(1) + ' km</td></tr>' : "") +
    '</table></div>';
  const ADDON_LABEL: Record<string, string> = { upsell: "Recommended", cross_sell: "You might also like", discount: "Discount", special_offer: "Special offer" };
  const addonsHtml = !addons.length ? "" :
    '<tr><td style="background:' + SURFACE + ';padding:4px 24px 8px;border-left:1px solid ' + FAINT + ';border-right:1px solid ' + FAINT + ';">' +
    '<p style="margin:12px 0 10px;font-size:13px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;color:' + MUTED + ';">For you</p>' +
    addons.map((a) => {
      const pic = absoluteUrl(a.imageUrl);
      const cta = a.ctaLabel ? absoluteUrl(a.ctaUrl) : null;
      return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 10px;background:' + CREAM + ';border:1px solid ' + FAINT + ';border-radius:12px;"><tr>' +
        (pic ? '<td width="80" style="padding:12px 0 12px 12px;vertical-align:top;">' + img(pic, a.title, 68, 68, 10) + '</td>' : "") +
        '<td style="padding:12px 14px;vertical-align:top;">' +
        '<span style="display:inline-block;font-size:11px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;color:' + GOLD + ';">' + escapeHtml(ADDON_LABEL[a.type] ?? "Offer") + '</span>' +
        '<p style="margin:2px 0 4px;font-size:15px;font-weight:700;color:' + INK + ';">' + escapeHtml(a.title) + '</p>' +
        (a.body ? '<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:' + INK + ';">' + escapeHtml(a.body) + '</p>' : "") +
        (a.promoCode ? '<p style="margin:0 0 8px;font-size:13px;color:' + INK + ';">Use code <span style="display:inline-block;padding:3px 8px;border:1px dashed ' + GOLD + ';border-radius:6px;background:' + SURFACE + ';font-weight:800;letter-spacing:1px;">' + escapeHtml(a.promoCode) + '</span></p>' : "") +
        (cta ? '<a href="' + escapeHtml(cta) + '" style="display:inline-block;padding:8px 14px;border-radius:999px;background:' + INK + ';color:' + CREAM + ';font-size:13px;font-weight:700;text-decoration:none;">' + escapeHtml(a.ctaLabel!) + '</a>' : "") +
        '</td></tr></table>';
    }).join("") + '</td></tr>';

  const row = (k: string, v: string, strong = false) =>
    `<tr><td style="padding:8px 0;color:${MUTED};font-size:14px;">${escapeHtml(k)}</td><td style="padding:8px 0;text-align:right;color:${INK};font-size:14px;${strong ? "font-weight:700;" : ""}">${escapeHtml(v)}</td></tr>`;

  const lineRow = (l: ReceiptLine) => {
    const pic = absoluteUrl(l.imageUrl);
    if (!pic) return row(l.label, lineValue(l));
    return '<tr><td style="padding:8px 0;color:' + INK + ';font-size:14px;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="56" style="vertical-align:middle;">' + img(pic, l.label, 44, 44, 8) + '</td><td style="vertical-align:middle;font-size:14px;color:' + INK + ';">' + escapeHtml(l.label) + '</td></tr></table></td><td style="padding:8px 0;text-align:right;color:' + INK + ';font-size:14px;vertical-align:middle;">' + escapeHtml(lineValue(l)) + '</td></tr>';
  };

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${CREAM};font-family:Roboto,Helvetica,Arial,sans-serif;color:${INK};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
<tr><td style="background:${INK};border-radius:16px 16px 0 0;padding:20px 24px;">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
    <td style="width:36px;height:36px;border-radius:10px;background:${GOLD};color:${INK};font-weight:800;font-size:20px;text-align:center;vertical-align:middle;">P</td>
    <td style="padding-left:10px;color:${GOLD};font-size:22px;font-weight:800;letter-spacing:0.5px;">Peebee</td>
  </tr></table>
</td></tr>
<tr><td style="background:${SURFACE};padding:28px 24px 8px;border-left:1px solid ${FAINT};border-right:1px solid ${FAINT};">
  ${heroHtml}
  <span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${copy.pillBg};color:${copy.pillFg};font-size:12px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;border:1px solid ${FAINT};">${copy.pill}</span>
  <h1 style="margin:16px 0 4px;font-size:24px;line-height:1.25;color:${INK};">${escapeHtml(copy.heading)}</h1>
  <p style="margin:0 0 16px;font-size:36px;font-weight:800;color:${INK};">${escapeHtml(amount)}</p>
  <p style="margin:0 0 4px;font-size:15px;line-height:1.6;">${escapeHtml(greeting)}</p>
  <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:${INK};">${escapeHtml(copy.message)}</p>
  ${routeHtml}
  ${input.sandbox ? `<p style="margin:0 0 16px;padding:10px 12px;border-radius:10px;background:${CREAM};font-size:13px;">Sandbox test transaction. No real money moved.</p>` : ""}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${FAINT};">${details.map(([k, v]) => row(k, v)).join("")}</table>
  ${lines.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${FAINT};margin-top:8px;">${lines.map((l) => lineRow(l)).join("")}</table>` : ""}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid ${INK};margin-top:8px;">${row("Total", amount, true)}</table>
</td></tr>
${addonsHtml}
<tr><td style="background:${SURFACE};padding:8px 24px 28px;border:1px solid ${FAINT};border-top:0;border-radius:0 0 16px 16px;">
  <p style="margin:12px 0 0;font-size:13px;line-height:1.6;color:${MUTED};">Questions about this transaction? Reply from the Help section in the Peebee app and quote reference <strong style="color:${INK};">${escapeHtml(input.reference)}</strong>.</p>
</td></tr>
<tr><td style="padding:18px 8px;text-align:center;font-size:12px;line-height:1.6;color:${MUTED};">
  <span style="color:${GOLD};font-weight:700;">Peebee</span> · Shopping, delivery and transport for Uganda · <a href="https://peebee.online" style="color:${INK};">peebee.online</a><br>
  You are receiving this automated receipt because of a transaction on your Peebee account. Amounts in Uganda shillings; times in East Africa Time.
</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `Peebee: ${copy.heading}`,
    "",
    greeting,
    copy.message,
    ...(input.sandbox ? ["", "Sandbox test transaction. No real money moved."] : []),
    "",
    `Amount: ${amount}`,
    ...details.map(([k, v]) => `${k}: ${v}`),
    ...(route ? ["", "Pickup: " + (route.pickup || "Pickup point"), "Drop-off: " + (route.dropoff || "Drop-off point"), ...(route.distanceKm && route.distanceKm > 0 ? ["Distance: " + route.distanceKm.toFixed(1) + " km"] : [])] : []),
    ...(lines.length ? ["", ...lines.map((l) => `${l.label}: ${lineValue(l)}`)] : []),
    `Total: ${amount}`,
    ...(addons.length ? ["", "For you", ...addons.flatMap((a) => [
      "- " + a.title + (a.body ? ": " + a.body : ""),
      ...(a.promoCode ? ["  Code: " + a.promoCode] : []),
      ...(a.ctaLabel && absoluteUrl(a.ctaUrl) ? ["  " + a.ctaLabel + ": " + absoluteUrl(a.ctaUrl)] : []),
    ])] : []),
    "",
    `Questions? Use Help in the Peebee app and quote reference ${input.reference}.`,
    "Peebee · peebee.online",
  ].join("\n");

  return { subject, html, text };
}
