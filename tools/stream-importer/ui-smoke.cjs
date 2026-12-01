// Run against the local Admin server. Every API request is intercepted; no live writes.
const assert = require('node:assert/strict');
const { chromium } = require('../../apps/customer/node_modules/playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.on('pageerror', error => console.error('Browser error:', error.message));
    page.on('requestfailed', request => { if (request.failure()?.errorText !== 'net::ERR_ABORTED') console.error('Request failed:', request.url(), request.failure()?.errorText); });
    page.on('console', message => { if (message.type() === 'error') console.error('Browser console:', message.text()); });
    const user = { id: 'admin', name: 'Test Admin', role: 'admin', adminRole: 'super_admin' };
    await page.addInitScript(({ user }) => {
      localStorage.setItem('peebee_admin_token', 'local-fixture');
      localStorage.setItem('peebee_admin_user', JSON.stringify(user));
    }, { user });
    let config = { searchMode: "interactive", searchTimeoutSeconds: 60, enabled: false, reviewRequired: true, includeSourceCredit: true, maxVideosPerBotPerDay: 2, maxDurationSeconds: 180, maxVideoMb: 40, maxHeight: 720, discoveryLimit: 20, searchResultLimit: 12, jobsPerRun: 4, checkIntervalMinutes: 30, retryMinutes: 30, maxAttempts: 3, leaseMinutes: 20, downloadTimeoutSeconds: 300, uploadTimeoutSeconds: 300, sources: [] };
    const bots = [{ user_id: 'bot1', name: 'Nakato Namusoke', gender: 'woman', category: 'Food', active: 1 }, { user_id: 'bot2', name: 'Kato Ssemakula', gender: 'man', category: 'Sports', active: 1 }];
    const videos = ['abcdefghijk', 'bcdefghijkl', 'cdefghijklm', 'defghijklmn'].map((id, i) => ({ url: `https://www.youtube.com/watch?v=${id}`, title: `Video ${i}`, creator: 'Chef', duration: i === 3 ? 500 : 30, views: i * 100 + 100, width: 405, height: 720, timestamp: Date.now() / 1000, thumbnail: null }));
    let published;
    await page.route('**/v1/**', async route => {
      const request = route.request();
      if (!['api.peebee.online', 'localhost', '127.0.0.1'].includes(new URL(request.url()).hostname)) return route.continue();
      const path = new URL(request.url()).pathname.replace('/v1', '');
      let json = {};
      if (path === '/admin/settings/stream-imports') {
        if (request.method() === 'PUT') config = request.postDataJSON();
        json = { config };
      } else if (path === '/admin/stream-imports') json = { migrationApplied: true, searchConfigured: true, runnerConfigured: true, bots, jobs: [], sources: [] };
      else if (path === '/admin/stream-imports/search') json = { searchId: 'search1', dispatched: true };
      else if (path === '/admin/stream-imports/search/search1') json = { status: 'complete', results: videos, error: null };
      else if (path === '/admin/stream-imports/publish') { published = request.postDataJSON(); json = { queued: published.urls.length, duplicates: 0 }; }
      else if (path === '/auth/me') json = { user };
      else if (path === '/settings') json = { settings: {} };
      else if (path === '/health') json = { ok: true };
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS', 'Access-Control-Allow-Private-Network': 'true' }, body: JSON.stringify(json) });
    });
    await page.route('https://www.youtube-nocookie.com/embed/**', route => route.fulfill({ contentType: 'text/html', body: '<html><body>Embedded video test fixture</body></html>' }));
    await page.goto(process.env.ADMIN_TEST_URL ?? 'http://localhost:3122/settings/stream-imports');
    await page.getByLabel('Search terms', { exact: true }).waitFor();
    await page.getByLabel('Search terms', { exact: true }).fill('Ugandan food');
    await page.getByRole('button', { name: 'Find videos', exact: true }).click();
    await page.getByText('3 videos to explore', { exact: true }).waitFor({ timeout: 20000 });
    await page.getByRole('button', { name: 'Play Video 0', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    assert.match(await dialog.locator('iframe').getAttribute('src'), /youtube-nocookie.com\/embed\/abcdefghijk\?autoplay=1/);
    await dialog.getByRole('button', { name: 'Select this video', exact: true }).click();
    await dialog.getByRole('button', { name: 'Next video', exact: true }).click();
    assert.match(await dialog.locator('iframe').getAttribute('src'), /embed\/bcdefghijkl/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('iframe').count(), 0, 'closing preview stops the player');
    assert.equal(await page.getByRole('button', { name: 'Play Video 0', exact: true }).evaluate(el => document.activeElement === el), true, 'closing returns keyboard focus to the thumbnail');
    await page.getByRole('checkbox', { name: 'Select Video 2', exact: true }).click({ modifiers: ['Shift'] });
    assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 3, 'shift-click selects a range');
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByLabel('Minimum views', { exact: true }).fill('150');
    await page.getByText('2 videos to explore · 1 selected outside these filters', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.getByRole('button', { name: 'Select all 2', exact: true }).click();
    await page.getByLabel('Assign to bot', { exact: true }).selectOption('bot1');
    await page.getByRole('button', { name: 'Publish 2', exact: true }).click();
    await page.getByText(/2 videos queued for Cloudinary and Stream/).waitFor();
    assert.equal(published.botId, 'bot1');
    assert.deepEqual(published.urls, [videos[1].url, videos[2].url]);
    await page.getByRole('button', { name: 'Automate search', exact: true }).click();
    await page.getByRole('button', { name: 'Add scheduled search rule' }).click();
    await page.getByRole('button', { name: 'Save settings', exact: true }).click();
    await page.getByText('All changes saved.', { exact: true }).waitFor();
    assert.equal(config.sources[0].query, 'Ugandan food');
    assert.equal(config.sources[0].filters.minViews, 150);
    assert.equal(config.sources[0].botId, 'bot1');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'mobile document overflow');
    await page.getByRole('button', { name: 'Discover', exact: true }).click();
    await page.getByRole('button', { name: 'Play Video 1', exact: true }).click();
    assert.equal(await dialog.isVisible(), true);
    await dialog.getByRole('button', { name: 'Close preview', exact: true }).click();
    console.log('Studio UI: in-app player, next video, close cleanup, shift-select, filter retention, bulk publish, scheduling and mobile passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
