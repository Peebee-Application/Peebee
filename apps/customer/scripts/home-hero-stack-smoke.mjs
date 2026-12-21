import assert from "node:assert/strict";
import { chromium } from "playwright";

// Run against a local Customer build. Never reach the live API or a payment provider.
const origin = process.env.PRACTICE_URL ?? "http://localhost:3110";
const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {});
const section = "Suggested next move";
const waitForFront = (deck, title) => deck.getByRole("heading", { name: title, exact: true }).waitFor();

async function assertKeyword(front, expected) {
  const title = front.locator("h2");
  const keyword = title.locator(".ph-hero-keyword");
  assert.equal(await keyword.count(), 1);
  assert.equal(await keyword.textContent(), expected);
  const colors = await keyword.evaluate(node => ({
    gold: getComputedStyle(node).getPropertyValue("--color-gold-400").trim().replace(/\s+/g, ", "),
    keyword: getComputedStyle(node).color,
    rest: getComputedStyle(node.parentElement).color,
  }));
  assert.equal(colors.keyword, `rgb(${colors.gold})`);
  assert.equal(colors.rest, "rgb(255, 255, 255)");
}

async function visit(width, reducedMotion, dark = false, touch = false) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, timezoneId: "Africa/Kampala", reducedMotion, hasTouch: touch, isMobile: touch });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin && !url.pathname.startsWith("/v1/") ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  await page.clock.install({ time: new Date("2026-12-21T05:00:00Z") });
  await page.goto(`${origin}/?practice=ui`);
  await page.locator(".ph-deck").waitFor({ state: "attached", timeout: 45_000 });
  const accountMenu = page.getByRole("tablist", { name: "Account menu", exact: true });
  if (await accountMenu.isVisible()) {
    await page.keyboard.press("Escape");
    await accountMenu.waitFor({ state: "hidden" });
  }
  const region = page.getByRole("region", { name: section });
  const deck = region.getByRole("group", { name: "Home suggestions" });
  await deck.waitFor({ timeout: 45_000 });
  await page.evaluate(dark => document.documentElement.dataset.theme = dark ? "dark" : "light", dark);
  return { page, region, deck };
}

try {
  const { page, region, deck } = await visit(390, "no-preference");
  const layers = deck.locator(".ph-deck-layer");
  assert.equal(await layers.count(), 3);
  const middle = deck.locator('[data-depth="1"]');
  const back = deck.locator('[data-depth="2"]');
  const front = deck.locator('[data-depth="0"]');
  const shot = await deck.evaluate(node => {
    return [0, 1, 2].map(depth => {
      const layer = node.querySelector(`[data-depth="${depth}"]`);
      const tint = getComputedStyle(layer.querySelector(".ph-deck-tint"));
      return { opacity: getComputedStyle(layer).opacity, border: getComputedStyle(layer).borderTopWidth, tintOpacity: tint.opacity, tintColor: tint.backgroundColor, tintFilter: tint.filter, top: layer.getBoundingClientRect().top, inert: layer.inert, image: layer.querySelector("img").getAttribute("src") };
    });
  });
  assert.deepEqual(shot.map(v => v.opacity), ["1", "1", "1"], "rear cards themselves stay opaque");
  assert.deepEqual(shot.map(v => v.border), ["1px", "0px", "0px"], "only the front card has a border");
  assert.deepEqual(shot.map(v => v.tintOpacity), ["0", "0.5", "0.7"], "only the gray overlays vary in opacity");
  assert.deepEqual(shot.map(v => v.tintFilter), ["grayscale(1)", "grayscale(1)", "grayscale(1)"]);
  const channels = v => v.tintColor.match(/^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/).slice(1).map(Number);
  assert.ok(channels(shot[2]).every((v, i) => v > channels(shot[1])[i]), "back overlay is lighter than the middle overlay");
  assert.deepEqual(shot.map(v => v.inert), [false, true, true]);
  assert.deepEqual(shot.map(v => Math.round(shot[0].top - v.top)), [0, 8, 16], "rear slices keep their existing height");
  assert.equal(shot[0].image, "/home-hero/morning-boda.webp");
  assert.ok(shot.every(v => /^\/home-(hero|screensaver)\/.+\.webp$/.test(v.image)));
  assert.equal(await deck.getByRole("link").count(), 1);
  assert.equal(await deck.getByRole("link").innerText(), "Find a boda");
  await page.waitForFunction(() => [...document.querySelectorAll(".ph-deck img")].every(img => img.complete && img.naturalWidth > 0));
  await waitForFront(deck, "Heading out this morning?");
  await assertKeyword(front, "morning");
  if (process.env.HERO_SCREENSHOT_DIR) await region.screenshot({ path: `${process.env.HERO_SCREENSHOT_DIR}/hero-390.png` });
  const nextTitle = await middle.locator("h2").textContent();
  const switcher = region.getByRole("button", { name: /Swipe to switch/ });
  await switcher.click();
  assert.equal(await front.evaluate(card => card.getAnimations().some(a => a.effect.getTiming().duration === 760)), true, "use the Wallet shuffle timing");
  await waitForFront(deck, nextTitle);
  assert.ok(await front.locator("img").getAttribute("src") === shot[1].image);
  const nextKeyword = await front.locator("h2 .ph-hero-keyword").textContent();
  assert.notEqual(nextKeyword, "morning");
  await assertKeyword(front, nextKeyword);
  await deck.focus();
  await deck.press("ArrowLeft");
  await waitForFront(deck, "Heading out this morning?");

  await front.scrollIntoViewIfNeeded();
  const bounds = await front.boundingBox();
  await page.mouse.move(bounds.x + bounds.width * .65, bounds.y + 110);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * .24, bounds.y + 107, { steps: 8 });
  await page.mouse.up();
  await waitForFront(deck, nextTitle);
  assert.ok(await back.count() === 1);
  assert.equal(new URL(page.url()).pathname, "/", "drag must not open a suggestion");

  const touch = await visit(390, "no-preference", false, true);
  const session = await touch.page.context().newCDPSession(touch.page);
  const touchFront = touch.deck.locator('[data-depth="0"]');
  const touchFirst = await touchFront.locator("h2").textContent();
  const touchNext = await touch.deck.locator('[data-depth="1"] h2').textContent();
  for (const [direction, title] of [[-1, touchNext], [1, touchFirst]]) {
    await touchFront.scrollIntoViewIfNeeded();
    const box = await touchFront.boundingBox();
    const start = Math.round(box.x + box.width * (direction < 0 ? .74 : .26));
    const y = Math.round(box.y + 115);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: start, y }] });
    for (let i = 1; i <= 6; i++) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start + direction * i * 25, y }] });
    }
    await touch.page.waitForFunction(direction => {
      const card = document.querySelector(".ph-deck-layer[data-depth='0']");
      const matrix = new DOMMatrixReadOnly(getComputedStyle(card).transform);
      return -direction * matrix.m13 > .38 && matrix.m43 > 25;
    }, direction, { timeout: 2000 });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await touch.page.waitForFunction(direction => {
      const card = document.querySelector(".ph-deck-layer[data-depth='0']");
      const matrix = new DOMMatrixReadOnly(getComputedStyle(card).transform);
      return card.getAnimations().some(animation => animation.effect.getTiming().duration === 760)
        && -direction * matrix.m13 > .55 && matrix.m43 > 60;
    }, direction, { timeout: 2500 });
    await waitForFront(touch.deck, title);
    assert.equal(new URL(touch.page.url()).pathname, "/", "touch swipe must not open a suggestion");
  }
  await session.detach();

  for (const width of [320, 1280]) {
    const dark = width === 320;
    const { page, region, deck } = await visit(width, "reduce", dark);
    await assertKeyword(deck.locator('[data-depth="0"]'), "morning");
    const next = await deck.locator('[data-depth="1"] h2').textContent();
    const switcher = region.getByRole("button", { name: /Swipe to switch/ });
    await switcher.click();
    await waitForFront(deck, next);
    const active = deck.locator('[data-depth="0"]');
    const firstModule = await active.getAttribute("data-module");
    const seen = new Set([firstModule]);
    for (let i = 0; i < 4; i++) {
      const nextModule = await deck.locator('[data-depth="1"]').getAttribute("data-module");
      assert.ok(!seen.has(nextModule), "do not repeat a module before seeing all five");
      await switcher.click();
      await deck.locator(`[data-depth="0"][data-module="${nextModule}"]`).waitFor();
      assert.ok(await active.getByRole("link").getAttribute("href"), "each module card has a destination");
      seen.add(nextModule);
    }
    assert.deepEqual([...seen].sort(), ["buy", "eat", "learn", "ride", "work"]);
    await switcher.click();
    await deck.locator(`[data-depth="0"][data-module="${firstModule}"]`).waitFor();
    assert.equal(await deck.evaluate(node => node.getAnimations({ subtree: true }).length), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "carousel created horizontal overflow");
    if (process.env.HERO_SCREENSHOT_DIR) await region.screenshot({ path: `${process.env.HERO_SCREENSHOT_DIR}/hero-${width}.png` });
  }
  console.log("Home hero: one card per module, original photos with gold keywords, opaque cards, 50%/70% gray overlays, Wallet shuffle, left/right touch flip, drag and reduced motion passed.");
} finally {
  await browser.close();
}
