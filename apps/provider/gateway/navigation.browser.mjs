// Run from the repository root with node --test apps/provider/gateway/navigation.browser.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(new URL("../../customer/package.json", import.meta.url))("playwright");

test("Provider navigation fits its buttons, centres short menus and scrolls when needed", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const css = await readFile(new URL("../../../packages/shared/provider-chrome.css", import.meta.url), "utf8");
    await page.setContent(`<style>
      * { box-sizing: border-box } body {margin:0} nav {padding: 0 12px}
      .frame {display:flex;flex-direction:column;align-items:center}
      .customer-nav-shell {display:flex;width:100%}
      ${css}
    </style>
    <div class="pv-shell customer-chrome"><nav class="customer-nav"><div class="frame">
    <div class="customer-nav-shell"><div class="customer-nav-anchor">Home</div>
    <div class="customer-nav-menu-track"><ul class="customer-nav-items customer-nav-items--rotating"></ul></div>
    </div></div></nav></div>`);
    for (const [width, count] of [[768, 2], [1024, 2], [820, 4], [1024, 9], [768, 9], [375, 6], [320, 4], [820, 0]]) {
      await page.setViewportSize({width, height: 900});
      const layout = await page.evaluate(n => {
        const track = document.querySelector(".customer-nav-menu-track");
        track.style.setProperty("--nav-count", n);
        track.style.setProperty("--nav-visible", n > 4 ? 3.6 : Math.max(1,n));
        const list = track.firstElementChild;
        list.innerHTML = '<li><button class="customer-nav-item"><span>Settings</span></button></li>'.repeat(n);
        const bar = track.parentElement.getBoundingClientRect();
        list.scrollLeft = list.scrollWidth;
        return {left:bar.left, right:bar.right, width:bar.width, slot:list.firstElementChild?.offsetWidth, scroll:list.scrollLeft};
      }, count);
      const expected = Math.min(width - 24, (width < 360 ? 52 : 62) + 12 + count * 80);
      assert.equal(layout.width, expected, JSON.stringify({width,count,layout}));
      assert.equal(layout.left, width - layout.right);
      if (count) assert.ok(layout.slot <= 80);
      if (width >= 768 && count) assert.equal(layout.slot, 80);
      assert.equal(layout.scroll > 0, count > 4 && count * 80 + 74 > width - 24);
    }
    await page.setViewportSize({width:1200,height:900});
    assert.equal(await page.locator("nav").isVisible(),false);
  } finally {
    await browser.close();
  }
});
