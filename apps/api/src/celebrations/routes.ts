import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { optionalUser } from "../channels/viewer.js";
import { fail } from "../channels/common.js";
import { publicRateLimit } from "../lib/guards.js";
import { isHost, canRead, change, check, pilot, read } from "./model.js";
import { create, edits, edit, list, start, visible, key } from "./cards.js";
import { wedding, weddingActions } from "./wedding.js";
import { choices, pay, payments, reconcile, summary } from "./gifts.js";
import {
  party,
  partyActions,
  guestView,
  visit,
  roster,
  requestCode,
  codeRequest,
} from "./party.js";

export const celebrations = new Hono();
// All reads are uncached POSTs. No invite credentials in URLs, media paths or previews.
celebrations.post("/celebrations", async (c) => {
  c.header("Cache-Control", "private, no-store");
  try {
    const cfg = await pilot();
    const body = await c.req.json().catch(() => null);
    if (body?.action === "enabled") return c.json({ enabled: !!cfg });
    check(cfg && body && typeof body === "object");
    const user = (await optionalUser(c))?.id ?? "";
    if (body.action === "list") return c.json(await list(user));
    const parsed = create.safeParse(body);
    if (parsed.success) return c.json(await start(user, parsed.data));
    const { id: raw, ...input } = body;
    const id = key.safeParse(raw);
    check(id.success);
    if (input.action === "code") {
      const b = codeRequest.safeParse(input);
      check(b.success);
      const limit = await publicRateLimit(
        c,
        "celebration",
        b.data.phone,
        "rate_limit_public_inquiry_per_hour",
        3600,
      );
      if (limit) return limit;
      return c.json(await requestCode(id.data, b.data.phone));
    }
    if (input.action === "guest" || input.action === "roster") {
      const { card } = await read(id.data);
      if (input.action === "roster") return c.json(roster(card, user));
      const b = guestView.safeParse(input);
      check(b.success);
      return c.json(await visit(card, b.data, cfg.celebrations.passSeconds));
    }
    const p = partyActions.safeParse(input);
    if (p.success) {
      const result = await change(id.data, (card, writes) =>
        party(card, user, p.data, writes),
      );
      return c.json(result ?? { ok: true });
    }
    if (input.action === "view" || input.action === "photo") {
      let { card } = await read(id.data);
      check(canRead(card, user));
      if (input.action === "photo") {
        const item = key.safeParse(input.item);
        check(
          item.success &&
            (item.data === card.cover ||
              visible(card, user).some((w) => w.photo === item.data)),
        );
        const photo = (
          await db.execute({
            sql: "SELECT jpeg FROM celebration_photos WHERE id=? AND card=?",
            args: [item.data, card.id],
          })
        ).rows[0];
        check(photo);
        return c.json({ jpeg: photo.jpeg });
      }
      if (card.gifts.some((g) => g.status === "pending" && g.donor === user)) {
        await reconcile(card.id);
        card = (await read(card.id)).card;
        check(canRead(card, user));
      }
      const {
        name,
        day,
        message,
        cover,
        age,
        public: discover,
        closed,
        published,
        claimed,
        archived,
      } = card;
      const mine = isHost(card, user);
      return c.json({
        name,
        day,
        message,
        cover,
        age,
        discover,
        closed,
        published,
        claimed,
        archived,
        mine,
        template: card.template,
        approved: card.approvals.includes(user),
        signed: !!user,
        wishes: visible(card, user).map(({ author, ...w }) => ({
          ...w,
          mine: author === user,
        })),
        giving: await summary(card, user, cfg),
        ...(mine
          ? {
              organizers: card.organizers,
              party: card.party,
              staff: card.staff,
              readers: card.readers,
            }
          : {}),
      });
    }
    const w = weddingActions.safeParse(input);
    if (w.success) {
      await change(id.data, async (card, writes) => {
        check(canRead(card, user));
        wedding(card, user, w.data, writes, await choices(card, cfg));
      });
      return c.json({ ok: true });
    }
    const action = z.union([edits, payments]).safeParse(input);
    check(action.success, "Check the details and try again.");
    await change(id.data, async (card, writes) => {
      check(canRead(card, user));
      const b = action.data;
      if (b.action === "configure" || b.action === "give")
        return pay(card, user, b, cfg, writes);
      return edit(card, user, b, writes);
    });
    return c.json({ ok: true });
  } catch (e) {
    return fail(c, e);
  }
});
