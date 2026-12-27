import { hasTable } from "../lib/schema.js";
import { sweepCauses } from "./causes.js";
import { sweepLive } from "./live.js";
import { renewSubscriptions } from "./money.js";
import { publishDuePosts } from "./posts.js";
import { getChannelsConfig } from "./settings.js";

/** Runs from the Worker's cron heartbeat. Every step is isolated and safe to repeat. */
export async function sweepChannels(): Promise<{ published: number; renewed: number; expired: number; causesEnded: number; liveEnded: number }> {
  const out = { published: 0, renewed: 0, expired: 0, causesEnded: 0, liveEnded: 0 };
  const cfg = await getChannelsConfig();
  if (!cfg.enabled || !(await hasTable("posts"))) return out;
  try {
    out.published = await publishDuePosts();
  } catch (err) {
    console.error("sweepChannels.publishDuePosts failed:", err);
  }
  if (cfg.monetization.enabled && (await hasTable("channel_subscriptions"))) {
    try {
      const r = await renewSubscriptions();
      out.renewed = r.renewed;
      out.expired = r.expired;
    } catch (err) {
      console.error("sweepChannels.renewSubscriptions failed:", err);
    }
  }
  if (cfg.causes.enabled) {
    try {
      out.causesEnded = (await sweepCauses()).ended;
    } catch (err) {
      console.error("sweepChannels.sweepCauses failed:", err);
    }
  }
  try {
    out.liveEnded = await sweepLive();
  } catch (err) {
    console.error("sweepChannels.sweepLive failed:", err);
  }
  return out;
}
