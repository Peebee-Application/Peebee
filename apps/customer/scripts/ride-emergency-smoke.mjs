import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// Bundle the real component with only the legacy Practice flag stubbed. Every
// live completion uses an injected mock; telephone links are intercepted too.
const require = createRequire(new URL("../../api/node_modules/tsx/package.json", import.meta.url));
const { build } = require("esbuild");
const { outputFiles } = await build({
  stdin: { contents: `import React from 'react'; import { createRoot } from 'react-dom/client'; import { HoldToCall } from './components/ride/HoldToCall';
    window.renderCall = (mode) => { window.__legacyPractice = mode === 'legacy'; window.__peebeePracticeSession = mode === 'ui' ? { role: 'customer' } : undefined;
      window.__callRoot ??= createRoot(document.getElementById('root'));
      window.__callRoot.render(<div key={mode}><HoldToCall number="000123" dial={(number) => window.dials.push(number)} /></div>); };`, loader: "tsx", resolveDir: fileURLToPath(new URL("..", import.meta.url)) },
  bundle: true, write: false, platform: "browser", jsx: "automatic",
  plugins: [{ name: "practice-flag", setup(b) {
    b.onResolve({ filter: /^@peebee\/shared$/ }, () => ({ path: "flag", namespace: "mock" }));
    b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: "export const isPracticeMode = () => !!window.__legacyPractice" }));
  } }],
});
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage({ hasTouch: true });
  await page.setContent('<div id="root"></div>');
  await page.evaluate(() => {
    window.dials = [];
    document.addEventListener('click', e => { const link = e.target.closest('a[href^="tel:"]'); if (link) { e.preventDefault(); window.dials.push(link.getAttribute('href')); } }, true);
  });
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.clock.install();
  const hold = page.getByRole('button', { name: /Hold · call|Practice · simulate call/ });
  const pointer = (type) => hold.dispatchEvent(type, { pointerType: 'touch', pointerId: 1, button: 0 });
  for (const mode of ['live', 'ui', 'legacy']) {
    await page.evaluate(mode => { window.dials = []; window.renderCall(mode); }, mode);
    await hold.waitFor();
    for (const interrupt of ['pointerup', 'pointercancel', 'pointerleave', 'blur', 'window-blur', 'visibility', 'keyup']) {
      await pointer('pointerdown');
      await page.clock.runFor(600);
      if (interrupt === 'window-blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      else if (interrupt === 'visibility') await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      else if (interrupt === 'keyup') await hold.dispatchEvent('keyup', { key: 'Enter' });
      else if (interrupt === 'pointerleave') await hold.dispatchEvent('pointerout');
      else if (interrupt === 'blur') await hold.dispatchEvent('focusout');
      else await hold.dispatchEvent(interrupt);
      await page.clock.runFor(1200);
      assert.deepEqual(await page.evaluate(() => window.dials), [], `${mode} ${interrupt}`);
    }
    for (const key of ['Enter', ' ']) {
      await hold.dispatchEvent('keydown', { key, repeat: false });
      await page.clock.runFor(600);
      await hold.dispatchEvent('keyup', { key });
      await page.clock.runFor(1201);
      assert.deepEqual(await page.evaluate(() => window.dials), []);
    }
    for (const key of ['Enter', ' ']) {
      await hold.dispatchEvent('keydown', { key, repeat: false });
      await hold.dispatchEvent('keydown', { key, repeat: true });
      await page.clock.runFor(1201);
      await hold.dispatchEvent('keyup', { key });
    }
    await pointer('pointerdown'); await page.clock.runFor(1201); await pointer('pointerup');
    assert.deepEqual(await page.evaluate(() => window.dials), mode === 'live' ? ['000123', '000123', '000123'] : [], `${mode}: completed touch and keyboard holds`);
    if (mode !== 'live') {
      assert.match(await hold.textContent(), /Practice · simulate/);
      assert.match(await page.getByRole('status').first().textContent(), /No call was placed/);
    }
    // Alternative for screen-reader users or those unable to maintain a hold.
    const expected = await page.evaluate(() => window.dials.slice());
    await page.getByRole('button', { name: 'Use confirmation instead of holding' }).click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.dials), expected);
    await page.getByRole('button', { name: 'Use confirmation instead of holding' }).click();
    await page.getByRole('button', { name: mode === 'live' ? 'Open dialler' : 'Simulate call', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.dials), mode === 'live' ? [...expected, '000123'] : expected);
    // Unmount cancels an in-flight timer.
    const beforeUnmount = await page.evaluate(() => window.dials);
    await pointer('pointerdown'); await page.clock.runFor(600);
    assert.match(await hold.getAttribute('class'), /\bis-holding\b/, `${mode}: hold is active before unmount`);
    assert.deepEqual(await page.evaluate(() => window.dials), beforeUnmount);
    // createRoot.render(null) merely schedules a concurrent render. Commit the
    // unmount before advancing the clock, otherwise a stale mounted timer can
    // legitimately expire before React has processed the scheduled update.
    await page.evaluate(() => {
      window.__callRoot.unmount();
      window.__callRoot = undefined;
    });
    await hold.waitFor({ state: 'detached' });
    await page.clock.runFor(1201);
    assert.deepEqual(await page.evaluate(() => window.dials), beforeUnmount, `${mode}: unmount cancels the active hold`);
  }
  // Starting Practice while a live hold is in flight also fails closed.
  await page.evaluate(() => { window.dials = []; window.renderCall('live'); }); await hold.waitFor();
  await pointer('pointerdown'); await page.clock.runFor(600);
  await page.evaluate(() => { window.__peebeePracticeSession = { role: 'customer' }; });
  await page.clock.runFor(1201);
  assert.deepEqual(await page.evaluate(() => window.dials), []);
  console.log('PASS: live mocked dialler; UI/legacy Practice; touch, Enter, Space; seven interruptions; unmount; Practice transition');
} finally { await browser.close(); }
