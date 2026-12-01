// Run against the local Admin server. Every API request is intercepted; no live writes.
const assert = require('node:assert/strict');
const { chromium } = require('../../apps/customer/node_modules/playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.on('pageerror', error => console.error('Browser error:', error.message));
    page.on('requestfailed', request => console.error('Request failed:', request.url(), request.failure()?.errorText));
    page.on('console', message => { if (message.type() === 'error') console.error('Browser console:', message.text()); });
    const user = { id: 'admin', name: 'Test Admin', role: 'admin', adminRole: 'super_admin' };
    await page.addInitScript(({ user }) => {
      localStorage.setItem('peebee_admin_token', 'local-fixture');
      localStorage.setItem('peebee_admin_user', JSON.stringify(user));
    }, { user });
    let config = { enabled: false, reviewRequired: true, includeSourceCredit: true, maxVideosPerBotPerDay: 2, maxDurationSeconds: 180, maxVideoMb: 40, maxHeight: 720, discoveryLimit: 20, searchResultLimit: 12, jobsPerRun: 4, checkIntervalMinutes: 30, retryMinutes: 30, maxAttempts: 3, leaseMinutes: 20, downloadTimeoutSeconds: 300, uploadTimeoutSeconds: 300, sources: [] };
    const bots = [{ user_id: 'bot1', name: 'Nakato Namusoke', gender: 'woman', category: 'Food', active: 1 }, { user_id: 'bot2', name: 'Kato Ssemakula', gender: 'man', category: 'Sports', active: 1 }];
    const videos = ['abcdefghijk', 'bcdefghijkl', 'cdefghijklm'].map((id, i) => ({ url: `https://www.youtube.com/watch?v=${id}`, title: `Video ${i}`, creator: 'Chef', duration: i === 2 ? 500 : 30, views: i * 100 + 100, width: 405, height: 720, timestamp: Date.now() / 1000, thumbnail: null }));
    let published;
    await page.route('**/v1/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace('/v1', '');
      let json = {};
      if (path === '/admin/settings/stream-imports') {
        if (request.method() === 'PUT') config = request.postDataJSON();
        json = { config };
      } else if (path === '/admin/stream-imports') json = { migrationApplied: true, runnerConfigured: true, bots, jobs: [], sources: [] };
      else if (path === '/admin/stream-imports/search') json = { searchId: 'search1', dispatched: true };
      else if (path === '/admin/stream-imports/search/search1') json = { status: 'complete', results: videos, error: null };
      else if (path === '/admin/stream-imports/publish') { published = request.postDataJSON(); json = { queued: published.urls.length, duplicates: 0 }; }
      else if (path === '/auth/me') json = { user };
      else if (path === '/settings') json = { settings: {} };
      else if (path === '/health') json = { ok: true };
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS', 'Access-Control-Allow-Private-Network': 'true' }, body: JSON.stringify(json) });
    });
    await page.goto(process.env.ADMIN_TEST_URL ?? 'http://localhost:3122/settings/stream-imports');
    await page.getByRole('heading', { name: 'Find videos' }).waitFor().catch(async error => { console.error(await page.locator('body').innerText()); throw error; });
    await page.getByLabel('Search terms', { exact: true }).fill('Ugandan food');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByText('2 matching · 0 selected', { exact: true }).waitFor({ timeout: 20000 });
    await page.getByLabel('Minimum views', { exact: true }).fill('150');
    await page.getByText('1 matching · 0 selected', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Select all matching' }).click();
    await page.getByLabel('Assign to bot', { exact: true }).selectOption('bot1');
    await page.getByRole('button', { name: 'Publish 1 videos', exact: true }).click();
    await page.getByText(/1 videos queued for Cloudinary and Stream/).waitFor();
    assert.equal(published.botId, 'bot1');
    assert.deepEqual(published.urls, [videos[1].url]);
    await page.getByRole('button', { name: 'Add scheduled search rule' }).click();
    await page.getByRole('button', { name: 'Save settings', exact: true }).click();
    await page.getByText('All changes saved.', { exact: true }).waitFor();
    assert.equal(config.sources[0].query, 'Ugandan food');
    assert.equal(config.sources[0].filters.minViews, 150);
    assert.equal(config.sources[0].botId, 'bot1');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'mobile document overflow');
    console.log('Admin UI: search, filter, bulk-select, assign, publish, save scheduled rule and mobile width passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
