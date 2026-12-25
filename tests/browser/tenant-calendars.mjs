/**
 * Tenant separation, end to end: a calendar that opted in to its own look,
 * areas, featured events and newsletter shows them; a calendar that did not
 * is unchanged; browsing, filters and submissions never cross calendars; and
 * an approved submission is published on the calendar it was sent to.
 * No domain is assigned to any calendar here.
 */
import { chromium } from 'playwright-core';

const BASE = process.env.APP_URL ?? 'http://127.0.0.1:5199';
const MOCK = process.env.MOCK_URL ?? 'http://127.0.0.1:54199';
const TENANT = 'b2000000-0000-4000-8000-000000000001';
const RIVERSIDE = '11111111-1111-1111-1111-111111111111';
let failures = 0;
const check = (n, c, e = '') => {
  console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  <-- ' + e}`);
  if (!c) failures++;
};
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const go = async (path) => {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[role="tablist"], form, h1');
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  return page.innerText('body');
};
const OWN = ['Courthouse Square Concert', 'Harvest Day Parade', 'Countywide Yard Sale', 'Library Story Hour'];
const OTHERS = ['Harvest Festival', 'Farmers Market', 'Jazz on the Water', 'Somebody Else'];

// ---- branding: opted-in calendar ----------------------------------------------
let body = await go('/c/county-today?view=list');
check('opted-in calendar shows its own hero', await page.locator('[data-testid="immersive-hero"]').count() === 1);
check('hero carries the calendar\'s tagline and name', body.includes("What's happening in the county") && /county today/i.test(body), body.slice(0, 200));
const heroColor = await page.locator('[data-testid="immersive-hero"]').evaluate((el) => {
  const seen = new Set();
  for (const n of [el, ...el.querySelectorAll('*')]) seen.add(getComputedStyle(n).backgroundColor);
  return [...seen];
});
check('hero uses the calendar\'s own primary colour', heroColor.includes('rgb(86, 99, 58)'), heroColor.join(' | '));
const barColor = await page.locator('[data-testid="calendar-filter-bar"]').evaluate((el) => getComputedStyle(el).backgroundColor);
check('filter bar uses the calendar\'s own secondary colour', barColor === 'rgb(164, 73, 31)', barColor);
check('newsletter block is shown because this calendar switched it on', await page.locator('[data-testid="newsletter-signup"]').count() === 1);
check('page title is the calendar\'s, not the platform\'s', (await page.title()) === 'County Today — Events', await page.title());
check('the platform credit is still EventHawk (the tenant does not rename the platform)', body.includes('EventHawk'));

// ---- browsing never crosses calendars -----------------------------------------
check('shows all of its own events', OWN.every((t) => body.includes(t)), body.slice(0, 300));
check('shows no other calendar\'s events', !OTHERS.some((t) => body.includes(t)));
for (const view of ['feed', 'month', 'week', 'agenda', 'photo', 'summary', 'timeline']) {
  body = await go(`/c/county-today?view=${view}`);
  check(`view=${view}: no other calendar's events`, !OTHERS.some((t) => body.includes(t)) && !/Cannot read|is not a function/.test(body));
}

// ---- featured: the coordinator's own highlight --------------------------------
body = await go('/c/county-today?view=list');
const featured = await page.locator('[data-testid="featured-event"]').allInnerTexts();
check('only the featured event is in the featured strip', featured.length === 1 && featured[0].includes('Courthouse Square Concert'), JSON.stringify(featured));
check('featured is not labelled as sponsored', !featured.join(' ').match(/sponsor/i));

// ---- area filter --------------------------------------------------------------
const listed = async () => (await page.locator('main').innerText());
await go('/c/county-today?view=list&area=Marianna');
let main = await listed();
check('area filter keeps only that area\'s events',
  main.includes('Library Story Hour') && !main.includes('Harvest Day Parade') && !main.includes('Countywide Yard Sale'), main.slice(0, 300));
await page.getByRole('tab', { name: 'Agenda', exact: true }).click();
await page.waitForURL(/view=agenda/);
check('switching view keeps the area filter', new URL(page.url()).searchParams.get('area') === 'Marianna', page.url());
await go('/c/county-today?view=list');
await page.getByLabel('Filter by area').selectOption('Graceville');
await page.waitForURL(/area=Graceville/);
main = await listed();
check('choosing an area in the filter bar filters and updates the address',
  main.includes('Harvest Day Parade') && !main.includes('Library Story Hour'), main.slice(0, 300));
await go('/c/county-today?view=list&area=Nowhere');
main = await listed();
check('an unknown area shows the whole calendar instead of an empty one', OWN.every((t) => main.includes(t)), main.slice(0, 200));
await go('/c/county-today?view=list&q=parade');
main = await listed();
check('search narrows within this calendar only', main.includes('Harvest Day Parade') && !main.includes('Library Story Hour'), main.slice(0, 200));
await go('/c/county-today?view=list&area=Marianna&q=parade');
check('area and search combine', !(await listed()).includes('Harvest Day Parade'));

// ---- a calendar that opted in to nothing is unchanged -------------------------
body = await go('/c/riverside?view=list');
check('classic calendar has no immersive hero', await page.locator('[data-testid="immersive-hero"]').count() === 0);
check('classic calendar has no newsletter block', await page.locator('[data-testid="newsletter-signup"]').count() === 0);
check('classic calendar has no area filter (it defined none)', await page.getByRole('navigation', { name: 'Filter by area' }).count() === 0);
check('classic calendar shows none of the tenant\'s events', !OWN.some((t) => body.includes(t)));
check('another calendar\'s area in the address does nothing here',
  (await go('/c/riverside?view=list&area=Marianna')).includes('Farmers Market'));

// ---- phone --------------------------------------------------------------------
await page.setViewportSize({ width: 390, height: 844 });
await go('/c/county-today');
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('390px: tenant page has no sideways scroll', overflow <= 1, `${overflow}px`);
await page.setViewportSize({ width: 1280, height: 1400 });

// ---- submissions go to the calendar the visitor was on ------------------------
await fetch(`${MOCK}/__submissions/reset`);
await go('/c/county-today?view=list');
await page.locator('[data-testid="calendar-filter-bar"]').getByRole('link', { name: /submit/i }).click();
await page.waitForURL(/\/submit-event\?c=county-today/);
await page.getByText('Submitting to').waitFor();
body = await page.innerText('body');
check('the submit form is locked to this calendar by name', body.includes('County Today') && !body.includes('Which community calendar'), body.slice(0, 300));
const field = (text) => page.locator(`xpath=//label[normalize-space(text())="${text}"]/following-sibling::*[self::input or self::textarea][1]`);
await field('Your email').fill('visitor@example.com');
await field('Event title').fill('Peanut Festival Kickoff');
await page.getByLabel('Date', { exact: true }).fill('2027-05-01');
await page.getByLabel('Start time', { exact: true }).fill('18:00');
await page.getByRole('combobox', { name: 'Area' }).click();
const options = await page.getByRole('option').allInnerTexts();
check('the area list is this calendar\'s own', ['Marianna', 'Graceville', 'Sneads'].every((a) => options.includes(a)) && options.length === 4, options.join(','));
await page.getByRole('option', { name: 'Graceville', exact: true }).click();
await page.getByRole('button', { name: 'Submit for review' }).click();
await page.getByText('Thanks — we got it').waitFor();
let subs = await (await fetch(`${MOCK}/__submissions`)).json();
check('the submission is queued for this calendar, pending review',
  subs.length === 1 && subs[0].coordinator_id === TENANT && subs[0].status === 'pending', JSON.stringify(subs));
check('the chosen area travels with the submission', subs[0]?.event_data?.sub_area === 'Graceville', JSON.stringify(subs[0]?.event_data));
const eventsBefore = (await (await fetch(`${MOCK}/__events`)).json()).length;
check('a submission publishes nothing by itself', !(await go('/c/county-today?view=month&on=2027-05-01')).includes('Peanut Festival Kickoff'));

await go('/submit-event?c=riverside');
check('a calendar with no areas shows no area field', await page.getByRole('combobox', { name: 'Area' }).count() === 0);

// ---- approval publishes on the calendar it was sent to ------------------------
{
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  // Riverside's owner is also a platform admin in the fixtures: the exact case
  // that used to publish an approved event on the reviewer's own calendar.
  const jwt = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: RIVERSIDE, aud: 'authenticated', role: 'authenticated', email: 'coord@example.com', iat: now, exp: now + 3600, iss: 'http://127.0.0.1:51993/auth/v1' }), 'c2lnbmF0dXJl'].join('.');
  const session = { access_token: jwt, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'fake-refresh',
    user: { id: RIVERSIDE, aud: 'authenticated', role: 'authenticated', email: 'coord@example.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } };
  const actx = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
  await actx.addInitScript(([k, v]) => { try { window.localStorage.setItem(k, v); } catch {} }, ['sb-127-auth-token', JSON.stringify(session)]);
  const apage = await actx.newPage();
  apage.on('pageerror', (e) => errors.push(String(e)));
  await apage.goto(`${BASE}/submissions`, { waitUntil: 'domcontentloaded' });
  await apage.getByText('Peanut Festival Kickoff').waitFor();
  check('the reviewer sees the area the visitor chose', (await apage.innerText('body')).includes('Graceville'));
  await apage.getByRole('button', { name: /Approve & publish/ }).click();
  await apage.waitForFunction(async (args) => (await (await fetch(`${args[0]}/__events`)).json()).length === args[1] + 1, [MOCK, eventsBefore]);
  const created = (await (await fetch(`${MOCK}/__events`)).json()).find((e) => e.title === 'Peanut Festival Kickoff');
  check('the approved event is published on the calendar it was submitted to, not the reviewer\'s',
    created?.coordinator_id === TENANT, JSON.stringify(created));
  check('the approved event keeps its area', created?.sub_area === 'Graceville', JSON.stringify(created));
  subs = await (await fetch(`${MOCK}/__submissions`)).json();
  check('the submission is marked approved and linked to the event', subs[0].status === 'approved' && subs[0].created_event_id === created?.id, JSON.stringify(subs[0]));
  await actx.close();
}
// A different address from the earlier visit: the page is cacheable for a minute.
body = await go('/c/county-today?view=week&on=2027-05-01');
check('once approved it appears on its own calendar', body.includes('Peanut Festival Kickoff'));
check('and not on the reviewer\'s calendar', !(await go('/c/riverside?view=month&on=2027-05-01')).includes('Peanut Festival Kickoff'));

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
process.exit(failures ? 1 : 0);
