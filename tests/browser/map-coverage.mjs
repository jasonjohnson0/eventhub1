/**
 * Maps and missing coordinates: an event without a pin is never drawn at a
 * guessed spot and never silently dropped — visitors see it listed under the
 * map, and its coordinator sees why it is missing and can pin it by hand.
 */
import { chromium } from 'playwright-core';

const BASE = process.env.APP_URL ?? 'http://127.0.0.1:5199';
const MOCK = process.env.MOCK_URL ?? 'http://127.0.0.1:54199';
let failures = 0;
const check = (n, c, e = '') => {
  console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  <-- ' + e}`);
  if (!c) failures++;
};
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
});

// ---- visitor ------------------------------------------------------------------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${BASE}/events?view=map`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="map-coverage"]');
  await page.waitForSelector('.leaflet-marker-icon');
  const pins = await page.locator('.leaflet-marker-icon').count();
  const listed = await page.locator('[data-testid="unlocated-event"]').count();
  const summary = await page.innerText('[data-testid="map-coverage"]');
  check('only events with real coordinates get a pin', pins === 2, `${pins} pins`);
  check('events without coordinates are listed under the map', listed >= 3, `${listed} listed`);
  check('the summary accounts for every event', summary.startsWith(`2 of ${2 + listed} events are on the map`), summary);
  const list = await page.innerText('[data-testid="unlocated-events"]');
  check('an unlocated event keeps its location in words', list.includes('Jazz on the Water') && list.includes('The Landing'), list.slice(0, 200));
  check('a pinned event is not repeated in the unlocated list', !list.includes('Farmers Market'), list.slice(0, 200));
  check('unlocated listings link to the event', await page.locator('[data-testid="unlocated-event"] a[href*="/events/"]').count() === listed);

  await page.goto(`${BASE}/events?view=map&category=music`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="map-empty"]');
  check('with no pinned matches the map is replaced by a message, not an empty map of somewhere else',
    await page.locator('.leaflet-container').count() === 0);
  check('the unpinned matches are still shown', await page.locator('[data-testid="unlocated-event"]').count() >= 2);
  check('the summary says so plainly',
    /^None of the \d+ events have a map location yet\.$/.test(await page.innerText('[data-testid="map-coverage"]')),
    await page.innerText('[data-testid="map-coverage"]'));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/events?view=map`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="unlocated-events"]');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('390px: the map view has no sideways scroll', overflow <= 1, `${overflow}px`);
  check('no page errors (visitor)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---- coordinator diagnostics --------------------------------------------------
{
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const UID = '11111111-1111-1111-1111-111111111111';
  const now = Math.floor(Date.now() / 1000);
  const jwt = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: UID, aud: 'authenticated', role: 'authenticated', email: 'coord@example.com', iat: now, exp: now + 3600, iss: 'http://127.0.0.1:51993/auth/v1' }), 'c2lnbmF0dXJl'].join('.');
  const session = { access_token: jwt, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'fake-refresh',
    user: { id: UID, aud: 'authenticated', role: 'authenticated', email: 'coord@example.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
  await ctx.addInitScript(([k, v]) => { try { window.localStorage.setItem(k, v); } catch {} }, ['sb-127-auth-token', JSON.stringify(session)]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${BASE}/map`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="map-coverage-row"]');
  const summary = await page.innerText('[data-testid="map-coverage-summary"]');
  const rowsBefore = await page.locator('[data-testid="map-coverage-row"]').count();
  check('the coordinator sees how many of their events have a pin', /^2 of \d+ upcoming events have a map pin\./.test(summary), summary);
  const panel = await page.innerText('[data-testid="map-coverage-panel"]');
  check('each missing event names its reason', panel.includes('Address not placed on the map'), panel.slice(0, 300));
  check('another coordinator\'s event is not in the list', !panel.includes('Somebody Else'), 'leaked');
  check('nothing was looked up or pinned just by opening the page',
    (await (await fetch(`${MOCK}/__geocode_log`)).json()).length === 0 && (await (await fetch(`${MOCK}/__pins`)).json()).length === 0);

  const jazz = page.locator('[data-testid="map-coverage-row"]').filter({ hasText: 'Founders Day Picnic' });
  await jazz.getByRole('button', { name: 'Check address' }).click();
  await jazz.locator('[data-testid="map-coverage-match"]').waitFor();
  check('checking an address shows the match for the coordinator to confirm',
    (await jazz.innerText()).includes('City Park, Riverside, Florida'));
  check('checking alone saves nothing', (await (await fetch(`${MOCK}/__pins`)).json()).length === 0);
  await jazz.getByRole('button', { name: 'Save this pin' }).click();
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="map-coverage-row"]').length === n - 1, rowsBefore);
  const pins = await (await fetch(`${MOCK}/__pins`)).json();
  check('confirming saves exactly the matched coordinates', pins.length === 1 && pins[0].latitude === 30.775 && pins[0].longitude === -85.23, JSON.stringify(pins));

  const market = page.locator('[data-testid="map-coverage-row"]').filter({ hasText: 'Jazz on the Water' });
  await market.getByRole('button', { name: 'Check address' }).click();
  await market.getByText('No match found').waitFor();
  check('an address with no match is reported, and no pin is made up',
    (await (await fetch(`${MOCK}/__pins`)).json()).length === 1);
  check('no page errors (coordinator)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
process.exit(failures ? 1 : 0);
