import { pickupFor, kitProduct } from "./fulfilment.js";
import { sendSms } from "../lib/sms-gateway.js";
import { Hono } from "hono";
import { z } from "zod";
import { type Values, addSpaceMonths, goods, kits, methods, spaceBookingStart, spaceBookingTerms } from "@peebee/shared";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { requireAuth } from "../auth/middleware.js";
import { getPlatformEnvironment as env } from "../lib/settings.js";
import { newId } from "../lib/ids.js";
import { active, getSpacesConfig } from "./config.js";
import { values, contact, valid } from "./validation.js";
import { notifyUser } from "../lib/webpush.js";
import { eventHook, paymentHooks, simulate } from "./hooks.js";
export const bookingRoutes = new Hono();
const app = bookingRoutes;
app.use("*", requireAuth);
const query =
  "SELECT b.*,s.owner_id,s.authorized_manager_id,s.cluster,s.public_json,s.private_json,s.revision FROM space_bookings b JOIN spaces s ON s.id=b.space_id WHERE s.environment=? AND (? IN (b.customer,s.owner_id) OR (?=s.authorized_manager_id AND s.status='verified_active' AND s.expires>unixepoch() AND s.blacklisted=0 AND b.status='confirmed'))";
app.get("/", async (c) => {
  const user = c.get("user").sub;
  const rows = (
    await db.execute({
      sql:
        query +
        " AND (s.cluster<>'stay' OR b.status<>'accepted' OR EXISTS(SELECT 1 FROM stay_intervals WHERE id=b.id AND status='held' AND hold_until_ms>unixepoch()*1000)) ORDER BY b.rowid DESC",
      args: [await env(), user, user],
    })
  ).rows;
  const environment = await env(),
    config = await getSpacesConfig();
  const results = [];
  for (const r of rows) {
    const { id, starts, ends, status, cluster } = r;
    const role = user === r.customer ? "customer" : user === r.owner_id ? "owner" : "manager";
    const p: Values = JSON.parse(String(r.access_json ?? "{}")),
      d: Values = JSON.parse(String(r.detail));
    delete d.booking_request_fingerprint;
    const { exact_lat, exact_lng, plot_unit, access_notes } = p;
    const events = (
      await db.execute({ sql: "SELECT * FROM space_events WHERE booking=? ORDER BY rowid", args: [id] })
    ).rows;
    const intake = events.find(e => e.kind === "intake");
    const release = events.find(e => e.kind === "release" && e.confirmed_at);
    const outstandingPossession = !!intake && !release;
    const initialRefund = events.find(e => e.kind === "refund" && e.id === "settle_receipt_" + id);
    const pickup =
      role === "customer" && cluster === "storage" && status === "confirmed"
        ? await pickupFor(String(id), user, environment)
        : undefined;
    results.push({
      id,
      starts,
      ends,
      status,
      cluster,
      role,
      title: d.title,
      detail:
        role === "manager"
          ? { category: d.category, quantity: d.quantity, kind: d.kind }
          : {
              ...d,
              environment,
              ...(role === "customer" && status === "confirmed"
                ? {
                    kit_product: kitProduct(config, d.kit),
                    pickup_service: cluster === "storage" ? config.pickupServiceId : undefined,
                    ...pickup,
                  }
                : {}),
            },
      occupancyStatus: status === "closed" ? "closed" : status === "cancelled" ? "cancelled" : release ? "returned" : intake?.confirmed_at ? "in_possession" : intake ? "handover_pending" : status === "confirmed" ? "awaiting_arrival" : "not_confirmed",
      initialPaymentRefunded: role === "manager" ? undefined : !!initialRefund,
      access:
        status === "confirmed" && !release && (
          role !== "customer" || outstandingPossession ||
          (Date.now() >= Number(starts) - config.accessLeadMinutes * 60000 && Date.now() < Number(ends))
        )
          ? { exact_lat, exact_lng, plot_unit, access_notes }
          : undefined,
      events: events
        .filter((e) =>
          e.kind === "support_reply"
            ? JSON.parse(String(e.payload)).recipient === user
            : ["support", "report"].includes(String(e.kind))
              ? e.actor === user
              : role !== "manager" || ["intake", "release", "maintenance"].includes(String(e.kind)),
        )
        .map((e) => ({
          id: e.id,
          kind: e.kind,
          mine: e.actor === user,
          payload:
            e.kind === "support_reply"
              ? { message: JSON.parse(String(e.payload)).message }
              : JSON.parse(String(e.payload)),
          recorded_at: e.recorded_at,
          confirmed_at: e.confirmed_at,
        })),
    });
  }
  return c.json(results);
});
const request = z.object({
  space: z.string(),
  requestKey: z.string().uuid().optional(),
  kind: z.enum(["viewing", "booking"]),
  start: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),
  units: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().positive().default(1),
  category: z.enum(goods).optional(),
  permitted: z.literal("yes").optional(),
  kit: z.enum(kits).optional(),
  company: z.string().max(120).optional(),
  tin: z.string().max(30).optional(),
  projector: z.literal("yes").optional(),
  refreshments: z.literal("yes").optional(),
  extra: z.coerce.number().int().nonnegative().default(0),
});
export const addMonths = addSpaceMonths;
app.post("/", async (c) => {
  const input = request.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "invalid_request" }, 400);
  const { requestKey, ...x } = input.data;
  const user = c.get("user").sub;
  const environment = await env();
  const config = await getSpacesConfig();
  if (!config.enabled) return c.json({ error: "closed" }, 503);
  const digest = async (value: unknown) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)))))
    .map(byte => byte.toString(16).padStart(2, "0")).join("");
  const id = requestKey ? "sb_" + (await digest([environment, user, requestKey])).slice(0, 20) : newId("sb");
  const fingerprint = requestKey ? await digest(x) : undefined;
  const existingRequest = async () => {
    if (!fingerprint) return null;
    const old = (await db.execute({
      sql: "SELECT b.detail FROM space_bookings b JOIN spaces s ON s.id=b.space_id WHERE b.id=? AND b.customer=? AND s.environment=?",
      args: [id, user, environment],
    })).rows[0];
    if (!old) return null;
    return JSON.parse(String(old.detail)).booking_request_fingerprint === fingerprint
      ? c.json({ id })
      : c.json({ error: "booking_request_conflict", message: "Start a new request for different booking details." }, 409);
  };
  const previous = await existingRequest();
  if (previous) return previous;
  const r = (
    await db.execute({
      sql: "SELECT * FROM spaces WHERE id=? AND environment=? AND " + active,
      args: [x.space, environment],
    })
  ).rows[0];
  if (!r || r.owner_id === user || r.authorized_manager_id === user || r.cluster === "stay") return c.notFound();
  const d: Values = JSON.parse(String(r.public_json));
  const home = r.cluster === "homes",
    office = r.cluster === "offices",
    storage = r.cluster === "storage",
    view = x.kind === "viewing";
  const start = spaceBookingStart(x.start);
  if (
    !Number.isFinite(start) ||
    start <= Date.now() ||
    (view && !home) ||
    (home && !view && x.units < +d.minimum_months) ||
    (storage && (!x.category || !x.permitted || x.quantity > +d.capacity)) ||
    (x.kit && (!home || view || d.furnishing === "furnished")) ||
    (office && !!x.company !== !!x.tin) ||
    (x.company && contact(x.company))
  )
    return c.json(
      { error: "terms", message: "Check the start, minimum term, company details and permitted goods." },
      400,
    );
  const convert = d.pricing_currency === "USD" && environment === "live";
  const fx = convert && !view ? config.ugxPerUsd : 1;
  if (!fx)
    return c.json(
      {
        error: "conversion_unavailable",
        message: "USD bookings are unavailable until the exchange rate is configured.",
      },
      409,
    );
  const { unit, quantity, extra, end, periodRate, base, deposit, projector, refreshments, extraHours, subtotal, fee, total } =
    spaceBookingTerms(r.cluster as "homes" | "offices" | "storage", d, x, start, config, fx);
  if (
    !Number.isSafeInteger(subtotal * config.feeBps) ||
    !Number.isSafeInteger(total) ||
    !Number.isSafeInteger(end) ||
    end <= start
  )
    return c.json({ error: "range" }, 400);
  const detail = {
    booking_request_fingerprint: fingerprint,
    title: d.title,
    kind: x.kind,
    revision: String(r.revision),
    currency: convert ? "UGX" : d.pricing_currency,
    ugx_per_usd: convert && !view ? String(fx) : undefined,
    initial_units: String(x.units),
    extra_minutes: String(extra * 60),
    period_rate: String(periodRate),
    unit: view ? "viewing" : unit,
    units: String(view ? 1 : x.units),
    quantity: String(quantity),
    base: String(base),
    deposit: String(deposit),
    projector: String(projector),
    refreshments: String(refreshments),
    extra_hours: String(extraHours),
    fee_bps: String(config.feeBps),
    included_platform_fee: String(fee),
    total: String(total),
    category: storage ? x.category : undefined,
    kit: x.kit,
    company: office ? x.company : undefined,
    tin: office ? x.tin : undefined,
    efris: d.is_efris_ready,
    sandbox: environment === "sandbox" && config.sandboxPayment ? "yes" : "no",
  };
  const result = await db.execute({
    sql: "INSERT INTO space_bookings(id,space_id,customer,starts,ends,detail) SELECT ?,?,?,?,?,? WHERE (SELECT coalesce(sum(CAST(json_extract(detail,'$.quantity') AS INTEGER)),0) FROM space_bookings WHERE space_id=? AND status='confirmed' AND starts<=? AND ends>?) + ? <= ? ON CONFLICT(id) DO NOTHING",
    args: [
      id,
      x.space,
      user,
      start,
      end,
      JSON.stringify(detail),
      x.space,
      start,
      start,
      quantity,
      Number(d.capacity ?? 1),
    ],
  });
  if (!result.rowsAffected) return (await existingRequest()) ?? c.json({ error: "occupied", message: "Choose another time." }, 409);
  await alertUser(String(r.owner_id), String(r.cluster), id);
  return c.json({ id });
});
export async function alertUser(user: string, cluster: string, id: string) {
  if ((await env()) === "live" && (await getSpacesConfig()).smsFallback) {
    const row = (
      await db.execute({
        sql: "SELECT phone FROM users WHERE id=? AND NOT EXISTS(SELECT 1 FROM push_subscriptions WHERE user_id=?)",
        args: [user, user],
      })
    ).rows[0];
    if (row?.phone) {
      await sendSms(String(row.phone), "Pbee Spaces update. Open Pbee for details.").catch(() => {});
      return;
    }
  }
  await notifyUser(user, {
    title: "Spaces",
    body: "Open Pbee for a booking update.",
    url: "/spaces/" + cluster,
    tag: id,
  }).catch(() => {});
}
const action = z.object({
  kind: z.enum([
    "chat",
    "maintenance",
    "report",
    "intake",
    "release",
    "confirm",
    "close",
    "accept",
    "cancel",
    "pay",

    "support",
    "extension",
    "approve_extension",
    "settle",
  ]),
  payload: values,
});
app.post("/:id", async (c) => {
  const input = action.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "invalid" }, 400);
  const id = c.req.param("id")!,
    user = c.get("user").sub,
    environment = await env();
  const r = (await db.execute({ sql: query + " AND b.id=?", args: [environment, user, user, id] })).rows[0];
  if (!r) return c.notFound();
  const { kind, payload: p } = input.data;
  if (!(await getSpacesConfig()).enabled && !["cancel", "chat", "support", "report", "maintenance", "intake", "release", "confirm", "close"].includes(kind))
    return c.json({ error: "closed", message: "New bookings and payments are paused; existing booking recovery remains available." }, 503);
  const owner = user === r.owner_id,
    customer = user === r.customer,
    manager = !owner && !customer,
    paid = r.status === "confirmed";
  const d: Values = JSON.parse(String(r.detail));
  if (r.status === "cancelled" && !["chat", "support", "report"].includes(kind)) return c.notFound();
  if (r.status === "closed" && !["chat", "support", "report"].includes(kind)) return c.notFound();
  const bad = () =>
    c.json(
      {
        error: "unavailable",
        message: "Check permissions, booking status and details. Keep contact and payment inside Pbee.",
      },
      409,
    );
  const event = {
    sql: "INSERT INTO space_events(id,booking,actor,kind,payload) VALUES(?,?,?,?,?)",
    args: [newId("se"), id, user, kind, JSON.stringify(p)],
  };
  if (
    owner &&
    kind === "chat" &&
    /(?:send|pay|transfer|deposit).{0,30}(?:direct|outside|cash|momo|mobile money|number|whatsapp)/i.test(
      p.message ?? "",
    )
  ) {
    await db.execute({
      sql: "UPDATE spaces SET status='suspended_flagged',authorized_manager_id=NULL,revision=revision+1 WHERE id=?",
      args: [r.space_id],
    });
    return bad();
  }
  if (kind === "accept" || kind === "cancel") {
    if (manager || paid || r.cluster === "stay" || (kind === "accept" && (!owner || r.status !== "requested")))
      return bad();
    if (
      !(
        await db.execute({
          sql: "UPDATE space_bookings SET status=? WHERE id=? AND status=?",
          args: [kind === "accept" ? "accepted" : "cancelled", id, r.status],
        })
      ).rowsAffected
    )
      return bad();
  } else if (kind === "pay") {
    const config = await getSpacesConfig();
    if (
      !customer ||
      environment !== "sandbox" ||
      !config.sandboxPayment ||
      r.status !== "accepted" ||
      !valid({ method: methods }, p) ||
      Number(r.starts) <= Date.now()
    )
      return bad();
    const authorization = await simulate({
      reference: id,
      method: p.method,
      amount: +d.total,
      currency: d.currency,
    });
    if (authorization.result !== "simulated" || !authorization.rail) return bad();
    try {
      await executeBatch([
        {
          sql:
            "UPDATE space_bookings SET status='confirmed',paid_at=unixepoch(),access_json=? WHERE id=? AND status='accepted' AND EXISTS(SELECT 1 FROM spaces WHERE id=? AND revision=? AND " +
            active +
            ")",
          args: [
            JSON.stringify(
              Object.fromEntries(
                Object.entries(JSON.parse(String(r.private_json))).filter(([k]) =>
                  ["exact_lat", "exact_lng", "plot_unit", "access_notes"].includes(k),
                ),
              ),
            ),
            id,
            r.space_id,
            +d.revision,
          ],
        },
        requireChangedRow,
        { ...event, args: [event.args[0], id, user, "payment", JSON.stringify(p)] },
        ...paymentHooks(
          id,
          d,
          String(r.owner_id),
          JSON.parse(String(r.private_json)).bank_account,
          p.method,
          authorization.rail,
        ),
      ]);
    } catch {
      return bad();
    }
  } else if (kind === "extension") {
    if (r.cluster === "stay") return bad();
    if (
      !paid ||
      !customer ||
      d.kind === "viewing" ||
      !valid({ units: "positive" }, p) ||
      Number(r.ends) <= Date.now()
    )
      return bad();
    const extra = +p.units,
      unit = d.unit,
      config = await getSpacesConfig();
    const hours =
      unit === "week"
        ? 168
        : unit === "hour"
          ? 1
          : unit === "half_day"
            ? config.halfDayHours
            : r.cluster === "offices"
              ? config.dayHours
              : 24;
    const until =
      unit === "month"
        ? addMonths(Number(r.starts), +d.units + extra) + (Number(d.extra_minutes) || 0) * 60000
        : Number(r.ends) + extra * hours * 3600000;
    const amount = Number(d.period_rate) * extra;
    if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(until) || until <= Number(r.ends)) return bad();
    await db.execute({
      ...event,
      args: [
        ...event.args.slice(0, 4),
        JSON.stringify({
          ...p,
          from: String(r.ends),
          until: String(until),
          amount: String(amount),
          currency: d.currency,
        }),
      ],
    });
  } else if (kind === "approve_extension") {
    if (!owner || !paid || !valid({ event: "text" }, p)) return bad();
    if (
      !(
        await db.execute({
          sql: "UPDATE space_events SET confirmed_by=?,confirmed_at=CURRENT_TIMESTAMP WHERE booking=? AND id=? AND kind='extension' AND confirmed_by IS NULL",
          args: [user, id, p.event],
        })
      ).rowsAffected
    )
      return bad();
  } else if (kind === "settle") {
    if (
      !paid ||
      !customer ||
      environment !== "sandbox" ||
      !(await getSpacesConfig()).sandboxPayment ||
      !valid({ event: "text", method: methods }, p)
    )
      return bad();
    const invoice = (
      await db.execute({
        sql: "SELECT * FROM space_events WHERE booking=? AND id=? AND (kind='rent_invoice' OR (kind='extension' AND confirmed_by IS NOT NULL))",
        args: [id, p.event],
      })
    ).rows[0];
    if (!invoice) return bad();
    const line = JSON.parse(String(invoice.payload));
    const extension = invoice.kind === "extension";
    const receipt = { ...p, amount: line.amount, currency: d.currency };
    try {
      await executeBatch([
        ...(extension
          ? [
              {
                sql:
                  "UPDATE space_bookings SET ends=?,detail=json_set(detail,'$.units',?) WHERE id=? AND ends=? AND ends>? AND EXISTS(SELECT 1 FROM spaces WHERE id=? AND " +
                  active +
                  " AND revision=?)",
                args: [
                  +line.until,
                  String(+d.units + Number(line.units)),
                  id,
                  +line.from,
                  Date.now(),
                  r.space_id,
                  +d.revision,
                ],
              },
              requireChangedRow,
            ]
          : []),
        { ...event, args: ["receipt_" + p.event, id, user, "receipt", JSON.stringify(receipt)] },
        eventHook(id, "escrow.supplement", { sandbox: true, receipt }),
        eventHook(id, "efris.invoice", { sandbox: true, receipt }),
      ]);
    } catch {
      return bad();
    }
  } else if (kind === "confirm") {
    if (!paid || !valid({ event: "text" }, p)) return bad();
    // Evidence and acknowledgement belong to different contracting sides.
    // The atomic update rechecks booking state and that the current facility
    // manager (if any) is still authorized.
    const update = await db.execute({
      sql: `UPDATE space_events SET confirmed_by=?,confirmed_at=CURRENT_TIMESTAMP
        WHERE booking=? AND id=? AND kind IN ('intake','release') AND confirmed_by IS NULL
        AND (actor=?)<>? AND EXISTS(SELECT 1 FROM space_bookings b JOIN spaces s ON s.id=b.space_id
          WHERE b.id=space_events.booking AND b.status='confirmed' AND s.environment=?
          AND (? IN (b.customer,s.owner_id) OR (?=s.authorized_manager_id AND s.status='verified_active' AND s.expires>unixepoch() AND s.blacklisted=0)))
        AND (kind='release' OR EXISTS(SELECT 1 FROM space_bookings b WHERE b.id=space_events.booking
          AND b.starts<=unixepoch(space_events.recorded_at)*1000+999 AND b.ends>unixepoch(space_events.recorded_at)*1000))
        AND EXISTS(SELECT 1 FROM space_bookings b JOIN spaces s ON s.id=b.space_id WHERE b.id=space_events.booking
          AND (s.cluster<>'storage' OR (CAST(json_extract(space_events.payload,'$.count') AS INTEGER) BETWEEN 1 AND CAST(json_extract(b.detail,'$.quantity') AS INTEGER)
            AND (space_events.kind='intake' OR EXISTS(SELECT 1 FROM space_events i WHERE i.booking=b.id AND i.kind='intake'
              AND i.confirmed_at IS NOT NULL AND json_extract(i.payload,'$.count')=json_extract(space_events.payload,'$.count'))))))`,
      args: [user, id, p.event, r.customer, Number(customer), environment, user, user],
    });
    if (!update.rowsAffected) return bad();
  } else if (kind === "intake" || kind === "release") {
    const storage = r.cluster === "storage", now = Date.now();
    if (
      !paid || d.kind === "viewing" || now < Number(r.starts) ||
      (kind === "intake" && now >= Number(r.ends)) ||
      !valid(storage
        ? { count: "positive", condition: "text", temperature: "text", photo: "text" }
        : r.cluster === "offices" || r.cluster === "stay"
          ? { condition: "text", photo: "text" }
          : { inventory: "text", yaka: "number", water: "number", photo: "text" }, p)
    ) return bad();
    if (storage && (!Number.isSafeInteger(+p.count) || +p.count > +d.quantity)) return bad();
    if (storage) p.category = d.category;
    // Full-batch custody only: any discrepancy or partial return needs
    // support, not a falsely completed release.
    const result = await db.execute({
      sql: `INSERT OR IGNORE INTO space_events(id,booking,actor,kind,payload)
        SELECT ?,?,?,?,? FROM space_bookings b JOIN spaces s ON s.id=b.space_id
        WHERE b.id=? AND b.status='confirmed' AND s.environment=?
          AND (? IN (b.customer,s.owner_id) OR (?=s.authorized_manager_id AND s.status='verified_active' AND s.expires>unixepoch() AND s.blacklisted=0))
          AND b.starts<=? AND (?='release' OR b.ends>?)
          AND EXISTS(SELECT 1 FROM space_media m WHERE m.booking=b.id AND m.environment=s.environment AND m.id=? AND m.owner=? AND m.document=0)
          AND (s.cluster<>'storage' OR CAST(json_extract(?,'$.count') AS INTEGER)<=CAST(json_extract(b.detail,'$.quantity') AS INTEGER))
          AND (?<>'intake' OR s.cluster<>'storage' OR CAST(json_extract(?,'$.count') AS INTEGER) + coalesce((
            SELECT sum(CAST(json_extract(i.payload,'$.count') AS INTEGER)) FROM space_events i
            JOIN space_bookings other ON other.id=i.booking WHERE other.space_id=b.space_id AND other.id<>b.id
              AND i.kind='intake' AND NOT EXISTS(SELECT 1 FROM space_events r WHERE r.booking=i.booking AND r.kind='release'
                AND r.confirmed_at IS NOT NULL AND json_extract(r.payload,'$.count')=json_extract(i.payload,'$.count'))
          ),0)<=CAST(json_extract(s.public_json,'$.capacity') AS INTEGER))
          AND (?='intake' OR EXISTS(SELECT 1 FROM space_events i WHERE i.booking=b.id AND i.kind='intake'
            AND i.confirmed_by IS NOT NULL AND (s.cluster<>'storage' OR json_extract(i.payload,'$.count')=json_extract(?,'$.count'))))
          AND NOT EXISTS(SELECT 1 FROM space_events e WHERE e.booking=b.id AND e.kind='release')
          AND (s.cluster<>'storage' OR ?<>'release' OR NOT EXISTS(SELECT 1 FROM work_jobs j
            WHERE j.customer_id=b.customer AND j.idempotency_key='spaces-pickup:'||b.id AND j.environment=s.environment
            AND j.status NOT IN ('settled','cancelled','expired','refunded')))`,
      args: [...event.args.slice(0,4),JSON.stringify(p),id,environment,user,user,now,kind,now,p.photo,user,JSON.stringify(p),kind,JSON.stringify(p),kind,JSON.stringify(p),kind],
    });
    if (!result.rowsAffected) return bad();
  } else if (kind === "close") {
    // Closure is distinct from a refund. A jointly confirmed return is
    // required, and only the owner/customer can close the reservation.
    if (!paid || manager || Object.keys(p).length) return bad();
    const closedAt = Date.now();
    try {
      await executeBatch([
        {sql: `UPDATE space_bookings SET status='closed',access_json=NULL
          WHERE id=? AND status='confirmed' AND EXISTS(SELECT 1 FROM space_events
            WHERE booking=? AND kind='release' AND confirmed_at IS NOT NULL)
          AND NOT EXISTS(SELECT 1 FROM space_events WHERE booking=? AND kind IN ('report','support') AND confirmed_at IS NULL)`,
          args:[id,id,id]},
        requireChangedRow,
        ...(r.cluster === "stay" ? [{
          sql: `UPDATE stay_intervals SET
            blocked_until_ms=min(blocked_until_ms,max(start_ms+1,?)+(blocked_until_ms-end_ms)),
            end_ms=min(end_ms,max(start_ms+1,?))
            WHERE id=? AND listing_id=? AND status='confirmed'`,
          args:[closedAt,closedAt,id,r.space_id],
        },requireChangedRow] : []),
        event,
      ]);
    } catch { return bad(); }
  } else {
    if (
      manager ||
      !valid({ message: "textarea" }, p) ||
      contact(p.message) ||
      (kind === "maintenance" && !paid) ||
      (kind === "report" && !customer)
    )
      return bad();
    await executeBatch([
      event,
      ...(kind === "report"
        ? [
            {
              sql: "UPDATE spaces SET status='suspended_flagged',authorized_manager_id=NULL,revision=revision+1 WHERE id=?",
              args: [r.space_id],
            },
          ]
        : []),
      ...(["support", "report"].includes(kind) ? [eventHook(id, kind, { event: event.args[0] })] : []),
    ]);
  }
  if (!["support", "report"].includes(kind))
    await alertUser(String(customer ? r.owner_id : r.customer), String(r.cluster), id);
  return c.json({ ok: true });
});
