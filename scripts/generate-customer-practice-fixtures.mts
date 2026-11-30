// Build fictional configuration from the same defaults as the real app.
// No database, provider or network connection is used by this generator.
import { writeFileSync } from "node:fs";
import { setD1Binding } from "../apps/api/src/db/client.js";

globalThis.fetch = async () => { throw new Error("Fixture generation must not use the network"); };
setD1Binding({
  prepare() {
    return { bind() { return this; }, async all() { return { results: [], success: true, meta: { changes: 0, last_row_id: 0 } }; } };
  },
  async batch() { return []; },
});
const { fullSettings } = await import("../apps/api/src/settings/routes.js");
const settings = await fullSettings();
settings.practiceModeEnabled = true;
settings.paymentsDemoMode = true;
settings.platformEnvironment = "live";
for (const entry of Object.values(settings.modules.flags)) { entry.live = true; entry.practice = true; }
for (const entry of Object.values(settings.modules.available)) { entry.live = true; entry.practice = true; }
writeFileSync(new URL("../apps/customer/lib/practice/settings.fixture.json", import.meta.url), JSON.stringify(settings, null, 2) + "\n");
const { DEFAULT_CHANNELS_CONFIG } = await import("../packages/shared/src/index.js");
const { publicConfig } = await import("../apps/api/src/channels/routes.js");
const channels = structuredClone(DEFAULT_CHANNELS_CONFIG);
channels.enabled = true;
channels.general.channelsOpen = true;
channels.publishing.personalPosting = true;
channels.live.enabled = true;
channels.monetization.enabled = true;
channels.kyc.withdrawalsEnabled = true;
channels.causes.enabled = true;
writeFileSync(new URL("../apps/customer/lib/practice/channels.fixture.json", import.meta.url), JSON.stringify(publicConfig(channels), null, 2) + "\n");
const { creatorOptions } = await import("../apps/api/src/education/creator-service.js");
const o = await creatorOptions();
const creator = { enabled: true, ready: true, aiEnabled: true, tutoringEnabled: true, uploadsEnabled: true, publishingEnabled: true, sellingEnabled: true, maxUploadMb: Number(o.learn_creator_max_upload_mb), maxModules: Number(o.learn_creator_max_modules), maxLessons: Number(o.learn_creator_max_lessons), maxResources: Number(o.learn_creator_max_resources), reviewRequired: Boolean(o.learn_creator_review_required) };
writeFileSync(new URL("../apps/customer/lib/practice/creator.fixture.json", import.meta.url), JSON.stringify(creator, null, 2) + "\n");
const { getLaundrySettings } = await import("../apps/api/src/work/laundry-settings.js");
writeFileSync(new URL("../apps/customer/lib/practice/laundry.fixture.json", import.meta.url), JSON.stringify(await getLaundrySettings(), null, 2) + "\n");
