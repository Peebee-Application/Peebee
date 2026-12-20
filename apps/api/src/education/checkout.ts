import { Hono } from "hono";
import { z } from "zod";
import { executeBatch } from "../db/client.js";
import { creatorDb as db } from "./creator-db.js";
import { getOptions } from "../lib/option-settings.js";
import { getLearnSettings } from "./settings.js";
import { one } from "./studio.js";
import { courseRules, courseFinished } from "./rewards.js";
import { openCohorts } from "./community.js";
import { publicationFor } from "./creator-study.js";
import { sandbox, android } from "./checkout-access.js";
import {
  type Intent,
  play,
  playState,
  momo,
  packageName,
} from "./checkout-provider.js";

const joined =
  "SELECT i.*,c.token,c.acknowledged FROM edu_intents i JOIN edu_checks c USING(id) ";
const run = (sql: string, ...args: unknown[]) => db.execute({ sql, args });
const load = async (where: string, ...args: string[]) =>
  (await one(joined + "WHERE " + where, args)) as Intent | null;
const enc = encodeURIComponent;
export async function reverse(id: string, reason: string) {
  await executeBatch([
    {
      sql: "INSERT INTO edu_adjustments(id,reason) VALUES(?,?) ON CONFLICT(id) DO NOTHING",
      args: [id, reason],
    },
    { sql: "UPDATE edu_checks SET pending=0 WHERE id=?", args: [id] },
  ]);
}
export async function check(i: Intent) {
  await run("UPDATE edu_checks SET checked=unixepoch() WHERE id=?", i.id);
  let proof: string;
  let ack = false;
  if (i.channel === "google_play") {
    if (!i.token) return false;
    const data = (await play("productsv2/tokens/" + enc(i.token))) as {
      acknowledgementState?: string;
    };
    const state = playState(i, data);
    if (state === "PENDING") return false;
    if (state === "CANCELLED") {
      await reverse(i.id, "cancelled");
      return false;
    }
    ack = data.acknowledgementState !== "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";
    proof = "play:" + i.token;
  } else {
    const data = await momo(i);
    if (!data || data.status === "PENDING") return false;
    if (data.status === "FAILED") {
      await reverse(i.id, "failed");
      return false;
    }
    if (!data.financialTransactionId) return false;
    proof = "mtn:" + data.financialTransactionId;
  }
  await executeBatch([
    {
      sql: "INSERT INTO edu_receipts(id,proof) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM edu_adjustments WHERE id=?) ON CONFLICT(id) DO NOTHING",
      args: [i.id, proof, i.id],
    },
    { sql: "UPDATE edu_checks SET pending=0 WHERE id=?", args: [i.id] },
  ]);
  if (!(await one("SELECT id FROM edu_verified WHERE id=?", [i.id])))
    return false;
  if (ack && !i.acknowledged) {
    try {
      await play(
        "products/" +
          enc(i.product) +
          "/tokens/" +
          enc(i.token) +
          ":acknowledge",
        true,
      );
    } catch {
      return true;
    } // Access is committed. Keep the retry flag clear for the scheduled sweep.
  }
  await run("UPDATE edu_checks SET acknowledged=1 WHERE id=?", i.id);
  return true;
}

export const checkout = new Hono();
checkout.use("*", async (c, next) => {
  if (!(await sandbox())) return c.json({ error: "disabled" }, 403);
  await next();
});
checkout.post("/intent", async (c) => {
  const buyer = c.get("user").sub;
  const { course, publication, price, payer } = z
    .object({
      course: z.string(),
      publication: z.string(),
      price: z.number().int().positive(),
      payer: z
        .string()
        .regex(/^256[0-9]{9}$/)
        .optional(),
    })
    .parse(await c.req.json());
  const channel = payer ? "web_momo" : "google_play";
  if (
    payer &&
    (android(c.req.header("user-agent")) ||
      !process.env.LEARN_TEST_WEB_ORIGIN ||
      c.req.header("origin") !== process.env.LEARN_TEST_WEB_ORIGIN ||
      c.req.header("origin") === "https://app.peebee.online")
  )
    return c.json({ error: "web_only" }, 403);
  const current = await load(
    "i.buyer=? AND i.course=? AND i.channel=? AND c.pending=1",
    buyer,
    course,
    channel,
  );
  if (current) {
    if (
      current.publication !== publication ||
      current.gross !== price ||
      (payer && current.payer !== payer)
    )
      return c.json({ error: "pending_offer" }, 409);
    return c.json({
      id: current.id,
      account: current.account,
      product: current.product,
    });
  }
  const o = await getOptions([
    "learn_dual_sandbox",
    "learn_web_share",
    "learn_play_share",
    "learn_creator_selling_enabled",
  ]);
  const settings = await getLearnSettings();
  const p = await publicationFor(buyer, course, false);
  const rules = await courseRules(course);
  if (
    settings.prerequisitesEnabled &&
    rules.prerequisiteCourseId &&
    !(await courseFinished(buyer, rules.prerequisiteCourseId))
  )
    return c.json({ error: "prerequisite" }, 409);
  if (settings.cohortsEnabled && (await openCohorts(course)).length)
    return c.json({ error: "unsupported_cohort" }, 409);
  const offer = await one(
    `SELECT o.* FROM edu_offers o JOIN edu_courses c ON c.id=?
 JOIN edu_schools s ON s.id=c.school_id AND s.owner_id=o.educator
 JOIN edu_course_drafts d ON d.course_id=c.id AND d.context!='store'
 WHERE o.publication=? AND o.gross=?`,
    [course, publication, price],
  );
  if (
    !o.learn_dual_sandbox ||
    !o.learn_creator_selling_enabled ||
    !settings.enrolmentsEnabled ||
    !settings.paidCoursesEnabled ||
    !offer ||
    (!payer && !offer.product) ||
    p.access ||
    p.publication.id !== publication ||
    p.draft.priceUgx !== price ||
    offer.educator === buyer
  )
    return c.json({ error: "unavailable" }, 409);
  const id = crypto.randomUUID();
  const account = Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(packageName + ":" + buyer),
      ),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  await executeBatch([
    {
      sql: "INSERT INTO edu_intents(id,buyer,course,publication,educator,channel,product,account,gross,share,payer) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      args: [
        id,
        buyer,
        course,
        publication,
        offer.educator,
        channel,
        offer.product,
        account,
        price,
        payer ? o.learn_web_share : o.learn_play_share,
        payer ?? null,
      ],
    },
    {
      sql: "INSERT INTO edu_checks(id,buyer,course,channel) VALUES(?,?,?,?)",
      args: [id, buyer, course, channel],
    },
  ]);
  if (payer) await momo((await load("i.id=?", id))!, true);
  return c.json({ id, product: offer.product, account });
});
checkout.post("/verify", async (c) => {
  const buyer = c.get("user").sub;
  const { id, token } = z
    .object({
      id: z.string().uuid(),
      token: z.string().min(1).max(4096).optional(),
    })
    .parse(await c.req.json());
  const i = await load("i.id=? AND i.buyer=?", id, buyer);
  if (!i) return c.json({ error: "unknown" }, 404);
  if (token) {
    if (i.channel !== "google_play" || (i.token && i.token !== token))
      return c.json({ error: "conflict" }, 409);
    const bound = await load("c.token=?",token);
    if (bound && bound.id !== id) return c.json({error:"conflict"},409);
    playState(i, await play("productsv2/tokens/" + enc(token)));
    await run(
      "UPDATE edu_checks SET token=? WHERE id=? AND token IS NULL",
      token,
      id,
    );
    i.token = (await load("i.id=?", id))!.token;
    if (i.token !== token) return c.json({ error: "conflict" }, 409);
  }
  return c.json({ verified: await check(i) });
});

// Access restricted to an authenticated sandbox relay. Notifications never grant access.
export const reconciliation = new Hono();
reconciliation.use("*", async (c, next) => {
  const secret = process.env.LEARN_TEST_RELAY_SECRET;
  if (
    !secret ||
    c.req.header("authorization") !== "Bearer " + secret ||
    !(await sandbox())
  )
    return c.json({ error: "forbidden" }, 403);
  await next();
});
reconciliation.post("/rtdn", async (c) => {
  const { message } = z
    .object({ message: z.object({ data: z.string() }) })
    .parse(await c.req.json());
  const event = z
    .object({
      packageName: z.literal(packageName),
      oneTimeProductNotification: z
        .object({ purchaseToken: z.string() })
        .optional(),
      voidedPurchaseNotification: z
        .object({ purchaseToken: z.string() })
        .optional(),
    })
    .parse(JSON.parse(atob(message.data)));
  const token =
    event.voidedPurchaseNotification?.purchaseToken ??
    event.oneTimeProductNotification?.purchaseToken;
  if (token) {
    const i = await load("c.token=?", token);
    if (i) {
      if (event.voidedPurchaseNotification) await reverse(i.id, "voided");
      else await check(i);
    }
  }
  return c.json({ ok: true });
});
reconciliation.post("/statement", async (c) => {
  const { id, reference, fee, tax, gross } = z
    .object({
      id: z.string().uuid(),
      reference: z.string().min(1),
      fee: z.number().int().nonnegative(),
      tax: z.number().int().nonnegative(),
      gross: z.number().int().positive(),
    })
    .parse(await c.req.json());
  await run(
    `INSERT INTO edu_statements(id,reference,fee,tax)
 SELECT id,?,?,? FROM edu_verified WHERE id=? AND gross=? ON CONFLICT(id) DO NOTHING`,
    reference,
    fee,
    tax,
    id,
    gross,
  );
  if (
    !(await one(
      "SELECT 1 FROM edu_statements JOIN edu_intents USING(id) WHERE id=? AND reference=? AND fee=? AND tax=? AND gross=?",
      [id, reference, fee, tax, gross],
    ))
  )
    return c.json({ error: "conflict" }, 409);
  return c.json({ ok: true });
});
reconciliation.post("/refund", async (c) => {
  const { id, proof } = z
    .object({ id: z.string().uuid(), proof: z.string().min(1) })
    .parse(await c.req.json());
  if (
    !(await one("SELECT 1 FROM edu_receipts WHERE id=? AND proof=?", [
      id,
      proof,
    ]))
  )
    return c.json({ error: "unknown" }, 404);
  await reverse(id, "refunded");
  return c.json({ ok: true });
});

export async function sweepCheckout() {
  if (!(await sandbox())) return;
  if (process.env.LEARN_PLAY_TEST_ACCESS_TOKEN) {
    try {
      const cursor = await one(
        "SELECT page FROM edu_void_cursor WHERE id=1",
        [],
      );
      const page = (await play(
        "voidedpurchases" +
          (cursor?.page ? "?token=" + enc(String(cursor.page)) : ""),
      )) as {
        voidedPurchases?: Array<{ purchaseToken: string }>;
        tokenPagination?: { nextPageToken?: string };
      };
      for (const v of page.voidedPurchases ?? []) {
        const i = await load("c.token=?", v.purchaseToken);
        if (i) await reverse(i.id, "voided");
      }
      await run(
        "UPDATE edu_void_cursor SET page=? WHERE id=1",
        page.tokenPagination?.nextPageToken ?? null,
      );
    } catch {
      console.warn("Learn void reconciliation deferred");
    }
  }
  const rows = await db.execute(
    joined +
      "WHERE (c.token IS NOT NULL OR c.channel='web_momo') AND NOT EXISTS(SELECT 1 FROM edu_adjustments a WHERE a.id=i.id) ORDER BY checked,c.id LIMIT 8",
  );
  for (const row of rows.rows) {
    try {
      await check(row as unknown as Intent);
    } catch {
      console.warn("Learn verification deferred", row.id);
    }
  }
}
