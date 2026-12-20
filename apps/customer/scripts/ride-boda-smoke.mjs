import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
const origin = process.env.PRACTICE_URL ?? 'http://localhost:3110';
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const escaped = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || url.pathname.startsWith('/v1/')) { escaped.push(url.href); return route.abort(); }
    return route.continue();
  });
  await page.goto(`${origin}/ride?practice=ui`);
  await page.getByRole('status', { name: 'Practice mode is on' }).waitFor();
  await page.getByRole('button', { name: /Practice home/ }).click();
  await page.getByRole('button', { name: 'Confirm route', exact: true }).click();
  const book = () => page.getByRole('button', { name: /Book Boda/ });
  await book().filter({ hasText: 'UGX 3,000' }).waitFor();
  // Pin a fictional Work detour (~3.8 km total) for the 3,000 → 5,000 release fixture.
  await page.evaluate(async () => {
    const response = await window.__peebeePracticeSession.respond(`${location.origin}/v1/locations/practice-work`, { method: 'PATCH', body: JSON.stringify({ lat: 0.078, lng: 32.464, address: 'Fictional Work stop' }) });
    if (!response.ok) throw new Error('Failed to seed fictional stop');
  });
  // Let the existing five-minute saved-place cache expire after fixture setup.
  await page.clock.install();
  await page.clock.fastForward(5 * 60_000 + 1);
  await page.getByRole('button', { name: /Add stop/ }).click();
  await page.getByRole('button', { name: /^Work/ }).last().click();
  await page.getByRole('button', { name: 'Add this stop', exact: true }).click();
  await book().filter({ hasText: 'UGX 5,000' }).waitFor();
  await book().click();
  await page.waitForURL(url => /\/orders\/.*\/pay/.test(url.pathname));
  await page.getByText('Total fare', { exact: true }).waitFor();
  assert.match(await page.locator('body').innerText(), /5,000/);
  const before = await page.evaluate(async () => (await window.__peebeePracticeSession.respond(`${location.origin}/v1/orders/practice-order`)).json());
  assert.equal(before.order.estimated_total, 5000);
  assert.equal(before.order.car_make, null);
  await page.getByRole('button', { name: /Slide to confirm/ }).press('Enter');
  await page.waitForURL(url => url.pathname === '/orders/practice-order');
  const after = await page.evaluate(async () => (await window.__peebeePracticeSession.respond(`${location.origin}/v1/orders/practice-order`)).json());
  assert.equal(after.order.rider_id, 'practice-rider');
  assert.equal(after.order.car_model, null);
  assert.equal(after.order.estimated_total, 5000);
  assert.ok(await page.evaluate(() => window.__peebeePracticeSession.requests.some(r => r.path.endsWith('/fund') && r.method === 'POST' && r.status === 200)));
  assert.doesNotMatch(await page.locator('body').innerText(), /Toyota Wish/);
  await page.goto(`${origin}/ride/ambulance?practice=ui`);
  await page.getByRole('status', { name: 'Practice mode is on' }).waitFor();
  await page.getByRole('button', { name: /Practice home/ }).click();
  await page.getByRole('button', { name: 'Confirm route', exact: true }).click();
  const simulatedAmbulance = page.getByRole('button', { name: 'Practice · simulate call', exact: true });
  await simulatedAmbulance.waitFor();
  assert.equal(await page.locator('a[href^="tel:"]').count(), 0, 'ambulance card has no device dialler link in Practice');
  await simulatedAmbulance.dispatchEvent("pointerdown", { pointerType: "touch", pointerId: 1, button: 0 });
  await page.clock.runFor(1201);
  await simulatedAmbulance.dispatchEvent("pointerup", { pointerType: "touch", pointerId: 1, button: 0 });
  await page.getByText('Simulated emergency call complete. No call was placed.', { exact: true }).waitFor();
  assert.deepEqual(escaped, [], 'all API/provider access stays inside Practice');
  assert.deepEqual(errors, []);
  console.log('PASS: Practice Boda UGX 3,000 → Work stop UGX 5,000 → Payment UGX 5,000 → mocked funding and Boda trip; no external requests');
} finally { await browser.close(); }
