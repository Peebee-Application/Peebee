import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// Exercise the real Worker headers, rather than a static server without CSP.
const base = process.env.TAXIBEE_TEST_URL || 'http://localhost:3015';
const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.route('**/api/**', route => route.fulfill({ json: { provider: 'osm' } }));
  const response = await page.goto(base + '/?preview=1');
  const policy = response.headers()['content-security-policy'];
  assert.match(policy, /script-src-attr 'none'/);
  assert.doesNotMatch(policy.split(';').find(d => d.trim().startsWith('script-src ')), /unsafe-inline|unsafe-eval/);
  await page.waitForSelector('.home-redesign');
  await page.evaluate(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', event => window.__cspViolations.push(event.effectiveDirective));
    const script = document.createElement('script');
    script.textContent = 'window.__injectedScriptRan = true';
    document.body.append(script);
    const element = document.createElement('button');
    element.setAttribute('onclick', 'window.__injectedHandlerRan = true');
    document.body.append(element);
    element.click();
    const image = document.createElement('img');
    image.setAttribute('onerror', 'window.__injectedImageHandlerRan = true');
    document.body.append(image);
    image.dispatchEvent(new Event('error'));
  });
  await page.waitForFunction(() => window.__cspViolations.length >= 3);
  assert.deepEqual(await page.evaluate(() => [window.__injectedScriptRan, window.__injectedHandlerRan, window.__injectedImageHandlerRan].map(Boolean)), [false, false, false]);
  // Newly rendered source actions must still work with all inline handlers blocked.
  await page.evaluate(() => {
    window.__sourceCalls = [];
    window.handleSearchSubmit = value => window.__sourceCalls.push(value);
    const form = document.createElement('form');
    form.id = 'source-listener-fixture';
    form.dataset.sourceSubmit = 'search';
    form.innerHTML = '<input class="search-input" value="Kampala"><button type="submit">Search fixture</button>';
    document.body.append(form);
  });
  await page.locator('#source-listener-fixture').evaluate(form => form.requestSubmit());
  assert.deepEqual(await page.evaluate(() => window.__sourceCalls), ['Kampala']);
  await page.evaluate(() => {
    const element = document.createElement('button');
    element.id = 'unknown-action-fixture';
    element.dataset.sourceClick = 'eval';
    element.dataset.sourceValue = 'window.__unknownActionRan = true';
    document.body.append(element);
  });
  await page.locator('#unknown-action-fixture').evaluate(button => button.click());
  assert.equal(await page.evaluate(() => Boolean(window.__unknownActionRan)), false);
  console.log('PASS: real CSP blocks inline scripts and event handlers; dynamic explicit listeners still work; unknown actions do not execute');
} finally { await browser.close(); }
