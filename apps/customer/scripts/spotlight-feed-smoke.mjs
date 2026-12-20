import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const require = createRequire(new URL("../../api/node_modules/tsx/package.json", import.meta.url));
const { build } = require("esbuild");
const { outputFiles } = await build({
  stdin: {
    contents: `
      import { useState } from "react";
      import { createRoot } from "react-dom/client";
      import { useSpotlightFeed } from "./lib/use-spotlight-feed";
      function TestFeed() {
        const [filter, setFilter] = useState("foryou");
        const { feed, more, reload } = useSpotlightFeed(filter, true, "fixture-viewer", false);
        return <><button onClick={() => setFilter("following")}>Following</button>
          <button onClick={() => setFilter("market")}>Market</button>
          <button onClick={() => void more()}>More</button>
          <button onClick={() => void more(true)}>Retry page</button>
          <button onClick={() => void reload()}>Retry feed</button>
          <pre>{JSON.stringify({ filter, ...feed })}</pre></>;
      }
      createRoot(document.getElementById("root")).render(<TestFeed />);
    `,
    loader: "tsx",
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  bundle: true, write: false, platform: "browser", jsx: "automatic",
  plugins: [{
    name: "fixture-rails",
    setup(b) {
      b.onResolve({ filter: /^\.\/api$/ }, args =>
        args.importer.endsWith("/use-spotlight-feed.ts") ? { path: args.path, namespace: "fixture" } : undefined);
      b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const api = window.spotlightApi;" }));
    },
  }],
});
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage();
  await page.route("**/*", route => route.abort());
  await page.setContent('<div id="root"></div>');
  await page.evaluate(() => {
    window.requests = [];
    const request = (kind, cursor) => new Promise((resolve, reject) => window.requests.push({ kind, cursor, resolve, reject }));
    window.spotlightApi = { spotlightFeed: request, getMarketplaceSpotlight: () => request("market", null) };
  });
  await page.addScriptTag({ content: outputFiles[0].text });
  const waitFor = (kind, cursor) => page.waitForFunction(([k, c]) => window.requests.some(r => r.kind === k && r.cursor === c), [kind, cursor]);
  const reply = (kind, cursor, payload) => page.evaluate(([k, c, body]) => {
    const idx = window.requests.findIndex(r => r.kind === k && r.cursor === c);
    window.requests.splice(idx, 1)[0].resolve(body);
  }, [kind, cursor, payload]);
  const reject = (kind, cursor) => page.evaluate(([k, c]) => {
    const idx = window.requests.findIndex(r => r.kind === k && r.cursor === c);
    window.requests.splice(idx, 1)[0].reject(new Error("fixture offline"));
  }, [kind, cursor]);
  const state = () => page.locator("pre").innerText().then(JSON.parse);
  const fixturePosts = (prefix, type = "personal") => Array.from({ length: 6 }, (_, i) => ({ id: `${prefix}-${i + 1}`, publisher: { type } }));

  await waitFor("all", 0);
  await waitFor("market", null);
  await page.getByRole("button", { name: "Following", exact: true }).click();
  await waitFor("following", 0);
  await reply("following", 0, { posts: fixturePosts("following"), nextCursor: 6 });
  await page.locator("pre").waitFor({ state: "visible" }).then(() => page.waitForFunction(() => document.querySelector("pre").textContent.includes("following-1")));
  await reply("market", null, { spotlight: [{ id: "old-market" }] });
  await reply("all", 0, { posts: fixturePosts("old-explore"), nextCursor: null });
  assert.equal((await state()).posts[0].id, "following-1");

  await page.getByRole("button", { name: "More", exact: true }).click();
  await waitFor("following", 6);
  await page.getByRole("button", { name: "Market", exact: true }).click();
  await waitFor("all", 0);
  await waitFor("market", null);
  await reject("all", 0);
  await reply("market", null, { spotlight: [{ id: "market-ok" }] });
  await page.waitForFunction(() => document.querySelector("pre").textContent.includes("market-ok"));
  await reply("following", 6, { posts: fixturePosts("old-follow-page"), nextCursor: null });
  const partial = await state();
  assert.equal(partial.postsFailed, true);
  assert.equal(partial.storesFailed, false);
  assert.deepEqual(partial.posts, []);

  await page.getByRole("button", { name: "Retry feed", exact: true }).click();
  await waitFor("all", 0);
  await waitFor("market", null);
  await reply("all", 0, { posts: fixturePosts("market", "store"), nextCursor: 6 });
  await reply("market", null, { spotlight: [{ id: "market-ok" }] });
  await page.waitForFunction(() => document.querySelector("pre").textContent.includes("market-1"));
  await page.getByRole("button", { name: "More", exact: true }).click();
  await waitFor("all", 6);
  await reject("all", 6);
  await page.waitForFunction(() => JSON.parse(document.querySelector("pre").textContent).pageFailed === true);
  await page.getByRole("button", { name: "Retry page", exact: true }).click();
  await waitFor("all", 6);
  await reply("all", 6, { posts: [{ id: "market-1", publisher: { type: "store" } }, { id: "market-next", publisher: { type: "store" } }], nextCursor: null });
  await page.waitForFunction(() => document.querySelector("pre").textContent.includes("market-next"));
  const current = await state();
  assert.equal(current.pageFailed, false);
  assert.equal(current.posts.filter(x => x.id === "market-1").length, 1);
  console.log("Stream tab isolation, stale pagination, partial outage and retry passed in Chromium.");
} finally {
  await browser.close();
}
