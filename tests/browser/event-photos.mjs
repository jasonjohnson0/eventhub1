/**
 * Event photos: uploaded photos sit in a private bucket, so they reach
 * visitors only through /api/public/event-photo, and only for events that are
 * approved and not private. Cards and the event page must never show a
 * broken-image icon, and must carry real alt text.
 */
import { chromium } from 'playwright-core';

const BASE = process.env.APP_URL ?? 'http://127.0.0.1:5199';
const HARVEST = 'aaaaaaaa-1111-4111-8111-111111111111';
let failures = 0;
const check = (n, c, e = '') => {
  console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  <-- ' + e}`);
  if (!c) failures++;
};
const photo = (p) => fetch(`${BASE}/api/public/event-photo/${p}`, { redirect: 'manual' });

// ---- who can load an uploaded photo -------------------------------------------
let r = await photo('covers/harvest.png');
check('approved public event: cover redirects to a signed address',
  r.status === 302 && /\/object\/sign\/event-photos\/covers\/harvest\.png\?token=/.test(r.headers.get('location') ?? ''),
  `${r.status} ${r.headers.get('location')}`);
const followed = await fetch(`${BASE}/api/public/event-photo/covers/harvest.png`);
check('the signed address returns the image', followed.ok && followed.headers.get('content-type') === 'image/png', `${followed.status}`);
r = await photo('gallery/parade.png');
check('approved public event: gallery photo is served', r.status === 302, String(r.status));
for (const [label, p] of [
  ['draft event', 'covers/draft.png'],
  ['private event', 'covers/private.png'],
  ['pending submission (attached to no event)', 'submissions/pending.png'],
  ['file that does not exist', 'covers/nope.png'],
  ['non-image file type', 'covers/harvest.svg'],
  ['path climbing out of the bucket', '..%2Fbranding%2Flogo.png'],
]) {
  r = await photo(p);
  check(`${label}: not served`, r.status === 404, String(r.status));
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const loaded = (sel) => page.$$eval(sel, (imgs) => imgs.map((i) => ({ src: i.getAttribute('src'), alt: i.getAttribute('alt'), ok: i.complete && i.naturalWidth > 0 })));
// /events keeps background requests open (map, location), so idle is best-effort.
const idle = () => page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
const settle = async () => {
  await idle();
  await page.evaluate(async () => {
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise((res) => setTimeout(res, 300));
    window.scrollTo(0, 0);
  });
  await idle();
  await page.waitForTimeout(500);
};

// ---- branded calendar feed ----------------------------------------------------
await page.goto(`${BASE}/c/riverside?view=feed`, { waitUntil: 'networkidle' });
await settle();
let imgs = await loaded('[data-social-feed] img[data-event-image]');
check('feed: the uploaded cover is shown and actually loads',
  imgs.some((i) => i.src === '/api/public/event-photo/covers/harvest.png' && i.ok), JSON.stringify(imgs));
check('feed: an image that fails to load is removed, not left broken', imgs.every((i) => i.ok), JSON.stringify(imgs));
check('feed: a non-https image is never rendered', !imgs.some((i) => (i.src ?? '').startsWith('http:')), JSON.stringify(imgs));
check('feed: every event still has its card', await page.locator('[data-feed-event]').count() >= 3);

// ---- photo view on a branded calendar -----------------------------------------
await page.goto(`${BASE}/c/riverside?view=photo`, { waitUntil: 'networkidle' });
await settle();
imgs = await loaded('img[data-event-image]');
check('photo view: uploaded cover loads with the coordinator\'s alt text',
  imgs.some((i) => i.ok && i.alt === 'A marching band on Main Street'), JSON.stringify(imgs));
check('photo view: no broken images remain', imgs.every((i) => i.ok), JSON.stringify(imgs));

// ---- network-wide cards -------------------------------------------------------
await page.goto(`${BASE}/events`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('a[href*="/events/"]');
await settle();
imgs = await loaded('img[data-event-image]');
check('/events: uploaded cover loads on its card', imgs.some((i) => i.ok && i.src?.endsWith('/covers/harvest.png')), JSON.stringify(imgs));
check('/events: no broken images remain', imgs.every((i) => i.ok), JSON.stringify(imgs));
check('/events: a gallery-only event uses its photo on the card', imgs.some((i) => i.ok && i.src?.endsWith('/gallery/parade.png') && i.alt === 'Musicians by the river'), JSON.stringify(imgs));
check('/events: cards without a usable image show the fallback artwork',
  await page.locator('[data-event-image-fallback]').count() >= 2);
check('/events: every content image has alt text', imgs.every((i) => (i.alt ?? '').trim().length > 0), JSON.stringify(imgs));

// ---- event page ---------------------------------------------------------------
await page.goto(`${BASE}/events/${HARVEST}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('h1');
await settle();
imgs = await loaded('img[data-event-image]');
check('event page: cover loads with its alt text',
  imgs.some((i) => i.ok && i.src?.endsWith('/covers/harvest.png') && i.alt === 'A marching band on Main Street'), JSON.stringify(imgs));
check('event page: gallery photo loads with its caption as alt text',
  imgs.some((i) => i.ok && i.src?.endsWith('/gallery/parade.png') && i.alt === 'The parade route'), JSON.stringify(imgs));
const og = await page.getAttribute('meta[property="og:image"]', 'content').catch(() => null);
check('event page: share image is an absolute address on this site',
  og === 'https://events.example/api/public/event-photo/covers/harvest.png', String(og));

// ---- phone width --------------------------------------------------------------
await page.setViewportSize({ width: 390, height: 844 });
for (const path of ['/events', '/c/riverside?view=feed', `/events/${HARVEST}`]) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('a[href*="/events/"], h1');
  await idle();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`390px: ${path} has no sideways scroll`, overflow <= 1, `${overflow}px`);
}

// ---- script-free embed --------------------------------------------------------
const embed = await (await fetch(`${BASE}/api/embed/riverside?view=feed`)).text();
check('embed: uploaded cover uses an absolute address on this site',
  embed.includes('https://events.example/api/public/event-photo/covers/harvest.png'));
check('embed: the private bucket address is never emitted', !embed.includes('/storage/v1/object/public/event-photos/'));
check('embed: a non-https image is never emitted', !embed.includes('http://insecure.example'));

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
process.exit(failures ? 1 : 0);
