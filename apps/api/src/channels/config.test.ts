import test from "node:test";
import assert from "node:assert/strict";
import { CHANNELS_FIELDS, channelsSettingsPatch, DEFAULT_CHANNELS_CONFIG, mergeChannelsConfig, parseGiftOptions, sanitizeChannelsConfig } from "@peebee/shared";

test("channels config: defaults are complete, stable and safe", () => {
  assert.deepEqual(sanitizeChannelsConfig(DEFAULT_CHANNELS_CONFIG), DEFAULT_CHANNELS_CONFIG, "sanitising the defaults changes nothing");
  assert.deepEqual(sanitizeChannelsConfig(null), DEFAULT_CHANNELS_CONFIG);
  const paths = new Set(CHANNELS_FIELDS.map((f) => f.path));
  assert.equal(paths.size, CHANNELS_FIELDS.length, "no duplicate settings");
  // Money, identity and fundraising features ship off until the business is licensed.
  const c = DEFAULT_CHANNELS_CONFIG;
  assert.equal(c.enabled, false);
  assert.equal(c.monetization.enabled, false);
  assert.equal(c.causes.enabled, false);
  assert.equal(c.projects.guestResourcesEnabled, false);
  assert.equal(c.projects.livePlanningEnabled, false);
  assert.equal(c.projects.livePilotEnabled,false);
  assert.equal(c.projects.livePilotAccountIds,"");
  assert.equal(c.rewards.enabled, false);
  assert.equal(c.kyc.withdrawalsEnabled, false);
  // The agreed starting values.
  assert.deepEqual([c.monetization.membershipCutPercent, c.monetization.payPerViewCutPercent, c.monetization.tipCutPercent, c.causes.donationCutPercent], [15, 20, 10, 0]);
  assert.equal(c.rewards.rateLock, "at_earn");
  assert.equal(c.causes.defaultFundingMode, "keep");
  assert.equal(c.kyc.minAgeToWithdraw, 18);
  assert.equal(c.general.minAge, 13);
  assert.equal(c.general.channelsOpen, true);
  assert.deepEqual(c.publishing.postTypes, ["video", "image", "carousel", "text"], "live and audio start off");
  assert.equal(c.kyc.required, true);
});

test("channels config: patches merge, clamp and cannot contradict themselves", () => {
  const next = mergeChannelsConfig(DEFAULT_CHANNELS_CONFIG, { monetization: { enabled: true, tipCutPercent: 12 }, causes: { allowAllOrNothing: false, defaultFundingMode: "all_or_nothing" } });
  assert.equal(next.monetization.enabled, true);
  assert.equal(next.monetization.tipCutPercent, 12);
  assert.equal(next.monetization.membershipCutPercent, 15, "untouched settings keep their values");
  assert.equal(next.causes.defaultFundingMode, "keep", "all-or-nothing cannot be the default while it is not allowed");
  const wild = sanitizeChannelsConfig({ kyc: { minWithdrawUgx: 5_000_000, maxWithdrawUgx: 10 }, rewards: { rateLock: "never", pointsPerQualifiedView: 1e9 } });
  assert.ok(wild.kyc.maxWithdrawUgx >= wild.kyc.minWithdrawUgx);
  assert.equal(wild.rewards.rateLock, "at_earn");
  assert.equal(wild.rewards.pointsPerQualifiedView, 100);
});

test("channels config: the gift menu parses leniently", () => {
  assert.deepEqual(parseGiftOptions("Rose:1000, Star:5000,Bad,Free:0,Crown:abc"), [{ name: "Rose", priceUgx: 1000 }, { name: "Star", priceUgx: 5000 }]);
});


test("Clarion website destinations are empty by default and accept only credential-free HTTPS", () => {
  assert.equal(DEFAULT_CHANNELS_CONFIG.website.facebookUrl, "");
  const cfg = sanitizeChannelsConfig({ website: { facebookUrl: " https://www.facebook.com/example ", instagramUrl: "data:text/html,bad", youtubeUrl: "https://user:pass@example.com", playStoreUrl: "http://example.com", appStoreUrl: "https://apps.apple.com/app/example/id123" } });
  assert.equal(cfg.website.facebookUrl, "https://www.facebook.com/example");
  assert.equal(cfg.website.instagramUrl, ""); assert.equal(cfg.website.youtubeUrl, ""); assert.equal(cfg.website.playStoreUrl, "");
  assert.equal(cfg.website.appStoreUrl, "https://apps.apple.com/app/example/id123");
});

test("each admin form saves only its own settings", () => {
  const areas = ["channels", "calls", "celebrations", "projects", "groups", "website"] as const;
  const patches = areas.map((area) => channelsSettingsPatch(DEFAULT_CHANNELS_CONFIG, area));
  for (const { path } of CHANNELS_FIELDS) {
    const [key] = path.split(".");
    const expected = key === "causes" || key === "practiceDiscovery" || path === "attachments.allowPrivateCircles" ? "calls"
      : ["celebrations", "projects", "groups", "website"].includes(key!) ? key : "channels";
    const owners = areas.filter((_, i) => path.split(".").reduce<unknown>(
      (obj, name) => (obj as Record<string, unknown> | undefined)?.[name], patches[i],
    ) !== undefined);
    assert.deepEqual(owners, [expected], path);
  }
  const current = mergeChannelsConfig(DEFAULT_CHANNELS_CONFIG, {
    attachments: { allowPrivateCircles: true }, celebrations: { enabled: true },
  });
  assert.deepEqual(mergeChannelsConfig(current, patches[0]), current);
});


test("stale Channels or other Clarion forms cannot undo live planning and group refund settings", () => {
  const stale = DEFAULT_CHANNELS_CONFIG;
  const fresh = mergeChannelsConfig(stale, { projects: { livePlanningEnabled: true, guestResourcesEnabled: true, guestOffersPerHour: 11, guestMaxQuantity: 17 }, groups: { refundsEnabled: true } });
  for (const area of ["channels", "calls", "celebrations", "website"] as const) {
    const next = mergeChannelsConfig(fresh, channelsSettingsPatch(stale, area));
    assert.equal(next.projects.livePlanningEnabled, true, area);
    assert.equal(next.projects.guestResourcesEnabled, true, area);
    assert.equal(next.projects.guestOffersPerHour, 11, area);
    assert.equal(next.projects.guestMaxQuantity, 17, area);
    assert.equal(next.groups.refundsEnabled, true, area);
  }
  assert.deepEqual(channelsSettingsPatch(fresh, "projects").projects, fresh.projects);
  assert.deepEqual(channelsSettingsPatch(fresh, "groups").groups, fresh.groups);
});


test("Practice discovery belongs only to Clarion calls; scoped saves protect example choices and guest policy", () => {
  const stale = DEFAULT_CHANNELS_CONFIG;
  assert.equal(stale.practiceDiscovery.enabled, true);
  assert.deepEqual(stale.practiceDiscovery.disabledExamples, []);
  const selected = mergeChannelsConfig(stale, {practiceDiscovery:{enabled:false, disabledExamples:["birthday-private"]},projects:{livePlanningEnabled:true,guestResourcesEnabled:true,guestOffersPerHour:11,guestMaxQuantity:17}});
  assert.deepEqual(channelsSettingsPatch(selected,"calls").practiceDiscovery,selected.practiceDiscovery);
  for (const area of ["channels","celebrations","projects","groups","website"] as const) {
    const next=mergeChannelsConfig(selected,channelsSettingsPatch(stale,area));
    assert.deepEqual(next.practiceDiscovery, selected.practiceDiscovery, area);
  }
  const next=mergeChannelsConfig(selected,channelsSettingsPatch(stale,"calls"));
  assert.deepEqual(next.projects,selected.projects);
  assert.equal(next.causes.enabled,false);
  assert.equal(next.celebrations.enabled,false);
});


test("restricted Projects pilot cannot silently activate public planning or guest offers",()=>{
  const stale=mergeChannelsConfig(DEFAULT_CHANNELS_CONFIG,{projects:{livePlanningEnabled:true,guestResourcesEnabled:true}});
  const pilot=mergeChannelsConfig(stale,{projects:{livePilotEnabled:true,livePilotAccountIds:" owner, second_id "}});
  assert.equal(pilot.projects.livePilotAccountIds,"owner,second_id");
  assert.equal(pilot.projects.livePlanningEnabled,false);
  assert.equal(pilot.projects.guestResourcesEnabled,false);
  const stopped=mergeChannelsConfig(pilot,{projects:{livePilotEnabled:false}});
  assert.equal(stopped.projects.livePlanningEnabled,false);
  assert.equal(stopped.projects.guestResourcesEnabled,false);
  for(const malformed of ["owner,+256123", "owner,,second", "owner,"+"z".repeat(2050), Array.from({length:21},(_,i)=>`u${i}`).join(",")]){
    assert.equal(mergeChannelsConfig(pilot,{projects:{livePilotAccountIds:malformed}}).projects.livePilotAccountIds,"");
  }
});
