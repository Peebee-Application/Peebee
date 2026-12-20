import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
const require = createRequire(new URL('../../api/node_modules/tsx/package.json', import.meta.url));
const { build } = require('esbuild');
const mocks = {
  '../../lib/api': 'export const api = window.rideApi;',
  '../../lib/chat-drawer': 'export const useChatDrawer = () => ({});',
  '../../lib/calls-context': 'export const useCalls = () => ({});',
  '../../lib/order-display': 'export const stageLabel = () => ""; export const formatUgx = (amount) => amount == null ? "—" : "UGX " + amount.toLocaleString("en-UG");',
  '../../lib/ride-home': 'export const rideProgress = () => 0; export const whenLabel = () => ""; export const toLocalInput = () => "";',
  '../RiderProfileModal': 'export const RiderProfileModal = () => null;',
};
const { outputFiles } = await build({
  stdin: { contents: `import React from 'react'; import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom'; import { useRideTripDetails } from './components/ride/RideTripCard';
    function Details({order}) { return <pre>{JSON.stringify(useRideTripDetails(order))}</pre>; }
    const root = createRoot(document.getElementById('root')); window.setRide = (rider) => { window.currentRider = rider; flushSync(() => root.render(<Details order={{id: 'practice-order', rider_id: rider}} />)); };`, loader: 'tsx', resolveDir: fileURLToPath(new URL('..', import.meta.url)) },
  bundle: true, write: false, platform: 'browser', jsx: 'automatic',
  plugins: [{ name: 'mock-rails', setup(b) { b.onResolve({ filter: /.*/ }, args => mocks[args.path] ? { path: args.path, namespace: 'fixture' } : undefined); b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: mocks[args.path] })); } }],
});
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage();
  await page.setContent('<div id="root"></div>');
  await page.evaluate(() => {
    window.pending = [];
    window.rideApi = Object.fromEntries(['carBookingInfo', 'getApplicantProfile'].map(name => [name, () => new Promise((resolve, reject) => window.pending.push({ name, rider: window.currentRider, resolve, reject }))]));
  });
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.evaluate(() => window.setRide('practice-car-driver-01'));
  await page.evaluate(() => {
    window.pending.splice(0).forEach(p => p.resolve(p.name === 'carBookingInfo' ? { vehicleName: 'Toyota Wish' } : { verified: true, vehicleInfo: 'Toyota Wish', reviews: [] }));
  });
  await page.waitForFunction(() => document.querySelector('pre').textContent.includes('Toyota Wish'));
  const immediate = await page.evaluate(() => { window.setRide('practice-rider'); return JSON.parse(document.querySelector('pre').textContent); });
  assert.equal(immediate.car, null);
  assert.equal(immediate.rider, null);
  await page.evaluate(() => window.pending.splice(0).forEach(p => p.name === 'carBookingInfo' ? p.reject({ status: 404 }) : p.resolve({ verified: true, vehicleInfo: 'Boda', reviews: [] })));
  await page.waitForFunction(() => JSON.parse(document.querySelector('pre').textContent).vehicleKnown);
  assert.doesNotMatch(await page.locator('pre').innerText(), /Toyota Wish/);
  // A late result from a previous booking must not overwrite the next one.
  await page.evaluate(() => { window.setRide('practice-car-driver-02'); window.setRide('practice-rider'); });
  await page.evaluate(() => window.pending.splice(0).forEach(p => {
    if (p.rider === 'practice-car-driver-02') p.resolve(p.name === 'carBookingInfo' ? { vehicleName: 'Late Car' } : { verified: true, vehicleInfo: 'Late Car', reviews: [] });
    else if (p.name === 'carBookingInfo') p.reject({ status: 404 });
    else p.resolve({ verified: true, vehicleInfo: 'Boda', reviews: [] });
  }));
  await page.waitForFunction(() => { const v = JSON.parse(document.querySelector('pre').textContent); return v.vehicleKnown && v.rider?.vehicleInfo === 'Boda'; });
  assert.doesNotMatch(await page.locator('pre').innerText(), /Late Car|Toyota Wish/);
  console.log('PASS: same-ID Car → Boda clears cached vehicle and rider before new responses; Boda 404 resolves');
} finally { await browser.close(); }
