/**
 * The Peebee receipt email: one layout for every module and every status. Inline styles only (email clients ignore
 * stylesheets), brand palette only: ink #0A0A0A, cream #F7F3EE, gold #C9A227 and a white card surface.
 */

export type ReceiptStatus = "successful" | "pending" | "abandoned" | "unsuccessful";
export const RECEIPT_STATUSES: ReceiptStatus[] = ["successful", "pending", "abandoned", "unsuccessful"];

export type ReceiptLine = { label: string; amount?: number; value?: string };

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
  abandoned: { pill: "Abandoned", heading: "Payment not completed", message: "This checkout was started but never completed, so you have not been charged. You can try again from the Peebee app whenever you are ready.", pillBg: FAINT, pillFg: INK },
  unsuccessful: { pill: "Unsuccessful", heading: "Payment unsuccessful", message: "Your payment did not go through and no money was taken for it. Please check your balance or payment method and try again in the Peebee app.", pillBg: INK, pillFg: CREAM },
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
    case "abandoned": return `Checkout not completed: ${input.module}, ${amount}`;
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

  const row = (k: string, v: string, strong = false) =>
    `<tr><td style="padding:8px 0;color:${MUTED};font-size:14px;">${escapeHtml(k)}</td><td style="padding:8px 0;text-align:right;color:${INK};font-size:14px;${strong ? "font-weight:700;" : ""}">${escapeHtml(v)}</td></tr>`;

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
  <span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${copy.pillBg};color:${copy.pillFg};font-size:12px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;border:1px solid ${FAINT};">${copy.pill}</span>
  <h1 style="margin:16px 0 4px;font-size:24px;line-height:1.25;color:${INK};">${escapeHtml(copy.heading)}</h1>
  <p style="margin:0 0 16px;font-size:36px;font-weight:800;color:${INK};">${escapeHtml(amount)}</p>
  <p style="margin:0 0 4px;font-size:15px;line-height:1.6;">${escapeHtml(greeting)}</p>
  <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:${INK};">${escapeHtml(copy.message)}</p>
  ${input.sandbox ? `<p style="margin:0 0 16px;padding:10px 12px;border-radius:10px;background:${CREAM};font-size:13px;">Sandbox test transaction. No real money moved.</p>` : ""}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${FAINT};">${details.map(([k, v]) => row(k, v)).join("")}</table>
  ${lines.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${FAINT};margin-top:8px;">${lines.map((l) => row(l.label, lineValue(l))).join("")}</table>` : ""}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid ${INK};margin-top:8px;">${row("Total", amount, true)}</table>
</td></tr>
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
    ...(lines.length ? ["", ...lines.map((l) => `${l.label}: ${lineValue(l)}`)] : []),
    `Total: ${amount}`,
    "",
    `Questions? Use Help in the Peebee app and quote reference ${input.reference}.`,
    "Peebee · peebee.online",
  ].join("\n");

  return { subject, html, text };
}
