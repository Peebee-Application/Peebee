import assert from "node:assert/strict";
import { chromium } from "playwright";

// Run on local Customer with NEXT_PUBLIC_API_URL set to the mock API origin.
// The browser enforces the real app CSP; no other external traffic is allowed.
const origin = process.env.PRACTICE_URL ?? "http://localhost:3112";
const api = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";
const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {});
const at = new Date("2026-12-21T05:15:00Z");
const user = { id: "weather-test", name: "Christo", role: "customer", status: "active", emailVerifiedAt: "2026-01-01", passwordSet: true };
const cases = [
  ["clearsky_day", "clear", 0],
  ["fair_day", "few", 0],
  ["cloudy", "cloud", 0],
  ["lightrain", "drizzle", 26],
  ["rain", "rain", 64],
  ["rainandthunder", "storm", 84],
  ["stale", "neutral", 0],
  ["offline", "neutral", 0],
  ["practice", "neutral", 0],
];
try {
  let baseline;
  for (const [symbol, state, drops] of cases) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
      timezoneId: "Africa/Kampala", serviceWorkers: "block",
      reducedMotion: state === "storm" ? "reduce" : "no-preference",
      colorScheme: state === "storm" ? "dark" : "light",
    });
    let calls = 0;
    await context.addInitScript(user => {
      localStorage.setItem("peebee_customer_user", JSON.stringify(user));
      localStorage.setItem("peebee_customer_token", "weather-fixture-only");
      localStorage.setItem("peebee-customer-coordinates", JSON.stringify({
        label: "Test location, Entebbe", city: "Entebbe", lat: 0.0517, lng: 32.464,
      }));
    }, user);
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === api && url.pathname.startsWith("/v1/home/weather/")) {
        calls++;
        assert.equal(url.pathname, "/v1/home/weather/0.1/32.5");
        assert.equal(url.search, "");
        assert.equal(route.request().headers().authorization, undefined);
        assert.equal(route.request().headers().referer, undefined);
        if (symbol === "offline") return route.abort();
        return route.fulfill({
          headers: { "access-control-allow-origin": origin },
          json: { temperature: 20.4, validUntil: symbol === "stale" ? +at - 1 : Date.parse("2026-12-21T06:00:00Z"), symbol },
        });
      }
      if (url.origin === api) {
        const headers = {
          "access-control-allow-origin": origin,
          "access-control-allow-headers": "authorization, content-type",
          "access-control-allow-methods": "GET, OPTIONS",
        };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        if (url.pathname === "/v1/auth/me") return route.fulfill({ json: { user }, headers });
        return route.fulfill({ status: 404, json: {}, headers });
      }
      return url.origin === origin ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on("console", line => { if (line.text().includes("Content Security Policy") && line.text().includes("/v1/home/weather/")) errors.push(line.text()); });
    await page.clock.install({ time: at });
    const response = await page.goto(origin + (symbol === "practice" ? "/?practice=ui" : "/"));
    assert.ok(response.headers()["content-security-policy"]);
    const sky = page.locator(".pb-sky");
    await page.waitForFunction(() => document.querySelector(".pb-date")?.textContent.includes("Entebbe"), null, { timeout: 25_000 });
    if (symbol !== "practice") {
      for (let i = 0; !calls && i < 40; i++) await new Promise(resolve => setTimeout(resolve, 100));
      assert.equal(calls, 1, `one weather request through the live policy for ${symbol}`);
    }
    await page.locator(`.pb-sky[data-weather="${state}"]`).waitFor();
    assert.equal(errors.length, 0);
    assert.equal(await sky.locator(".pb-city-art").getAttribute("src"), "/home-cities/entebbe-airport.webp");
    assert.equal(await sky.locator(".pb-rain > span").count(), drops);
    const clouds = sky.locator(".pb-weather-clouds");
    const cloudType = state === "few" ? "few" : state === "storm" ? "storm" :
      ["cloud", "drizzle", "rain"].includes(state) ? "overcast" : undefined;
    if (cloudType) {
      assert.equal(await clouds.getAttribute("src"), `/home-weather/${cloudType}.webp`);
      await page.waitForFunction(() => document.querySelector(".pb-weather-clouds")?.naturalWidth > 0);
    } else {
      assert.equal(await clouds.count(), 0);
    }
    if (state === "clear") assert.equal(await sky.locator(".pb-atmosphere path, .pb-atmosphere circle").count(), 0);
    if (["cloud", "drizzle", "rain", "storm"].includes(state)) assert.equal(await sky.locator(".pb-orb").isVisible(), false);
    if (drops) {
      assert.equal(await sky.locator(".pb-rain").evaluate(el => getComputedStyle(el).transform), "none");
      const motion = await sky.locator(".pb-rain").evaluate(el => {
        const sample = drop => {
          const anim = drop.getAnimations()[0];
          const { duration } = anim.effect.getTiming();
          anim.pause();
          // Sample the real computed movement at two points in the same fall.
          const snapshot = fraction => {
            anim.currentTime = Number(duration) * fraction + anim.effect.getTiming().delay;
            return new DOMMatrixReadOnly(getComputedStyle(drop).transform);
          };
          const a = snapshot(.25), b = snapshot(.75);
          return { x: b.m41 - a.m41, y: b.m42 - a.m42, tilt: Math.atan2(b.m12, b.m11) };
        };
        return [sample(el.querySelector("span:not([data-foreground])")), sample(el.querySelector("[data-foreground]"))];
      });
      assert.ok(motion.every(({ x, y, tilt }) => x > 0 && y > x && tilt < 0), "drops travel and lean down-right");
      assert.ok(motion[1].x / motion[1].y > motion[0].x / motion[0].y, "near drops drift more than distant rain");
    }
    assert.equal(await sky.locator(".pb-lightning").count(), state === "storm" ? 1 : 0);
    assert.equal((await sky.locator(".pb-date").innerText()).includes("20°C"), state !== "neutral");
    const layout = await sky.evaluate(el => {
      const r = el.getBoundingClientRect();
      const headings = el.querySelector("h1").getBoundingClientRect();
      return [r.width, r.height, headings.x, headings.y, headings.width];
    });
    if (symbol !== "practice") {
      baseline ??= layout;
      assert.deepEqual(layout, baseline, "weather must not move or resize the Home header");
    }
    if (state === "storm") {
      assert.equal(await sky.locator(".pb-date > span").evaluate(el => getComputedStyle(el).color), "rgb(241, 246, 255)");
      assert.equal(await sky.locator(".pb-rain > span").first().evaluate(el => getComputedStyle(el).animationPlayState), "paused");
      assert.equal(await sky.locator(".pb-lightning").evaluate(el => el.getAnimations().length), 0);
    }
    assert.equal(calls, symbol === "practice" ? 0 : 1);
    await context.close();
  }
  console.log("Home weather: production CSP, six weather states, unchanged layout/art, reduced motion, stale/offline and Practice passed.");
} finally {
  await browser.close();
}
