/**
 * A tiny stand-in for Supabase, speaking just enough PostgREST and GoTrue for
 * EventHawk's public pages.
 *
 * Pointing VITE_SUPABASE_URL and SUPABASE_URL at this lets both the browser and
 * the server loader hit the same fixtures, which is the only way to exercise a
 * route whose data is fetched server-side.
 *
 *   node mock-supabase.mjs [port]
 */
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';

const PORT = Number(process.argv[2] || 54321);

const SLOT_LIVE = 'dddddddd-1111-4111-8111-111111111111';
const SLOT_HOSTILE = 'dddddddd-2222-4222-8222-222222222222';
const SLOT_EXPIRED = 'dddddddd-3333-4333-8333-333333333333';
// What record_ad_event wrote, so a test can assert on it.
export const AD_LOG = [];
// What submitEvent() wrote, so a test can assert which coordinator it actually
// landed on -- the exact thing the tenant-routing bug got wrong.
export const SUBMISSIONS = [];

const COORD = '11111111-1111-1111-1111-111111111111';
const OTHER = '99999999-9999-9999-9999-999999999999';
const EMPTY_COORD = '77777777-7777-4777-8777-777777777777';
const TWO_COORD = '88888888-8888-4888-8888-888888888888';

// Calendars whose only purpose is the feed ad-policy suite. Each mirrors one
// row shape that coordinator_effective_ads() distinguishes: free vs paid vs
// lapsed, and which of ads_local / ads_network is stored.
const AD_POLICY = {
  'a1000000-0000-4000-8000-000000000001': { slug: 'ads-free-local', plan: 'free', local: true, network: false, named: true },
  'a1000000-0000-4000-8000-000000000002': { slug: 'ads-free-network', plan: 'free', local: false, network: true, named: true },
  'a1000000-0000-4000-8000-000000000003': { slug: 'ads-free-both', plan: 'free', local: true, network: true, named: true },
  'a1000000-0000-4000-8000-000000000004': { slug: 'ads-paid-off', plan: 'paid', local: false, network: false, named: true },
  'a1000000-0000-4000-8000-000000000005': { slug: 'ads-paid-off-unnamed', plan: 'paid', local: false, network: false, named: false },
  'a1000000-0000-4000-8000-000000000006': { slug: 'ads-paid-network', plan: 'paid', local: false, network: true, named: false },
  // Paid and ad-free, then the plan ended; its last non-empty choice was Network.
  'a1000000-0000-4000-8000-000000000007': { slug: 'ads-lapsed', plan: 'lapsed', local: false, network: false, lastLocal: false, lastNetwork: true, named: true },
  // Lapsed with no remembered choice falls back to Local.
  'a1000000-0000-4000-8000-000000000008': { slug: 'ads-lapsed-default', plan: 'lapsed', local: false, network: false, named: false },
};

// Same rule as public.coordinator_effective_ads (migration 0002).
function effectiveAds(p) {
  if (p.plan === 'paid') return { local: p.local, network: p.network };
  if (p.local || p.network) return { local: p.local, network: p.network };
  if (p.lastLocal || p.lastNetwork) return { local: !!p.lastLocal, network: !!p.lastNetwork };
  return { local: true, network: false };
}

const POLICY_CAMPAIGNS = {
  calendars: { ad_key: 'c_c1000000-0000-4000-8000-00000000000a', scope: 'calendars', business_name: 'Main Street Bakery', headline: 'Picked this calendar' },
  geo: { ad_key: 'c_c1000000-0000-4000-8000-00000000000b', scope: 'geo', business_name: 'County Hardware', headline: 'Local area ad' },
  network: { ad_key: 'c_c1000000-0000-4000-8000-00000000000c', scope: 'network', business_name: 'Statewide Credit Union', headline: 'Network-wide ad' },
};

// A tenant that has opted in to everything a calendar can switch on: the
// immersive layout, its own colours and tagline, areas and the newsletter
// block. Stands in for a calendar like Jaco Today without naming it.
export const TENANT = 'b2000000-0000-4000-8000-000000000001';
const TENANT_PROFILE = {
  coordinator_id: TENANT, slug: 'county-today', company_name: 'County Today',
  description: 'Everything happening around the county.', logo_url: null, favicon_url: null,
  primary_color: '#56633a', secondary_color: '#a4491f', setup_completed_at: '2026-01-01T00:00:00.000Z',
  page_layout: 'immersive', hero_tagline: "What's happening in the county", hero_video_url: null,
  show_newsletter_signup: true, sub_areas: ['Marianna', 'Graceville', 'Sneads'], custom_domain: null,
};

const COORDINATORS = [TENANT_PROFILE, ...Object.entries(AD_POLICY).map(([id, p]) => ({
  coordinator_id: id, slug: p.slug, company_name: `Ad policy ${p.slug}`, description: null,
  logo_url: null, favicon_url: null, primary_color: '#0f766e', secondary_color: '#f97316',
  setup_completed_at: '2026-01-01T00:00:00.000Z',
})), {
  coordinator_id: COORD,
  slug: 'riverside',
  company_name: 'Riverside Events Co.',
  description: 'Community festivals, markets and live music along the river.',
  logo_url: null,
  favicon_url: null,
  primary_color: '#0f766e',
  secondary_color: '#f97316',
  // A finished coordinator, for tests that sign in as COORD and expect the
  // full coordinator dashboard rather than the "not a coordinator yet" one.
  setup_completed_at: '2026-01-01T00:00:00.000Z',
}, {
  coordinator_id: EMPTY_COORD,
  slug: 'empty-feed',
  company_name: 'Empty Feed Test',
  description: 'No upcoming events.',
  logo_url: null,
  favicon_url: null,
  primary_color: '#0f766e',
  secondary_color: '#f97316',
  setup_completed_at: '2026-01-01T00:00:00.000Z',
}, {
  coordinator_id: TWO_COORD,
  slug: 'two-feed',
  company_name: 'Two Event Test',
  description: 'Exactly two upcoming events.',
  logo_url: null,
  favicon_url: null,
  primary_color: '#0f766e',
  secondary_color: '#f97316',
  setup_completed_at: '2026-01-01T00:00:00.000Z',
}, {
  // A second, unrelated live coordinator -- so "is this slug taken by
  // someone else" has a real someone else to be taken by, distinct from a
  // coordinator re-checking their own current (and therefore available to
  // them) address.
  coordinator_id: OTHER,
  slug: 'obrien',
  company_name: "O'Brien & Sons Events",
  description: null,
  logo_url: null,
  favicon_url: null,
  primary_color: '#0f766e',
  secondary_color: '#f97316',
  setup_completed_at: '2026-01-01T00:00:00.000Z',
}];

// A coordinator who reached the Review step without ever choosing a calendar
// address -- the exact shape of the bug where "Go live" completed onboarding
// with slug='' and told the coordinator their (nonexistent) calendar was live.
const UNSLUGGED = 'cccccccc-1111-4111-8111-111111111111';
const UNSLUGGED_PROFILE = {
  coordinator_id: UNSLUGGED,
  full_name: 'No Slug Yet',
  contact_email: 'noslug@example.com',
  company_name: 'No Slug Yet Events',
  description: null,
  logo_url: null,
  favicon_url: null,
  primary_color: '#f97316',
  secondary_color: '#06b6d4',
  slug: '',
  custom_domain: null,
  email_provider: 'lovable',
  dns_records_acknowledged: false,
  setup_step: 7,
  setup_completed_at: null,
  updated_at: new Date().toISOString(),
};

const day = (n, h = 18) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(h, 0, 0, 0);
  return d.toISOString();
};

const EVENTS = [
  // County Today (the opted-in tenant): two areas, one featured, one untagged.
  { id: 'c7000000-0000-4000-8000-000000000001', coordinator_id: TENANT, title: 'Courthouse Square Concert', description: 'Live on the square.', location: 'Courthouse Square', start_time: day(3, 18), end_time: day(3, 21), category: 'music', status: 'approved', timezone: 'America/Chicago', sub_area: 'Marianna', is_featured: true },
  { id: 'c7000000-0000-4000-8000-000000000002', coordinator_id: TENANT, title: 'Harvest Day Parade', description: 'Floats and bands.', location: 'Brown Street', start_time: day(4, 10), end_time: day(4, 12), category: 'community', status: 'approved', timezone: 'America/Chicago', sub_area: 'Graceville', is_featured: false },
  { id: 'c7000000-0000-4000-8000-000000000003', coordinator_id: TENANT, title: 'Countywide Yard Sale', description: 'All over.', location: 'Jackson County, FL', start_time: day(5, 8), end_time: day(5, 14), category: 'community', status: 'approved', timezone: 'America/Chicago', sub_area: null, is_featured: false },
  { id: 'c7000000-0000-4000-8000-000000000004', coordinator_id: TENANT, title: 'Library Story Hour', description: 'For little ones.', location: '2929 Green St', start_time: day(6, 10), end_time: day(6, 11), category: 'education', status: 'approved', timezone: 'America/Chicago', sub_area: 'Marianna', is_featured: false },
  { id: 'two-1', coordinator_id: TWO_COORD, title: 'First Small Calendar Event', description: null, location: 'Test Hall', start_time: day(2, 10), end_time: day(2, 11), category: 'education', status: 'approved', timezone: 'America/Chicago' },
  { id: 'two-2', coordinator_id: TWO_COORD, title: 'Second Small Calendar Event', description: null, location: 'Test Park', start_time: day(3, 14), end_time: day(3, 16), category: 'social', status: 'approved', timezone: 'America/Chicago' },
  // timezone: America/Chicago is deliberate here (spec 03) -- lets a browser
  // test assert the event page labels the event's own zone and, only when
  // the viewer is elsewhere, shows a secondary "your time" line.
  { id: 'e1', coordinator_id: COORD, title: 'Harvest Festival', description: 'Music, food and a parade.', location: 'Main Street', start_time: day(2), end_time: day(2, 22), category: 'community', status: 'approved', timezone: 'America/Chicago' },
  // venue_id set (spec 05): lets a test exercise the timeline's group-by-venue
  // toggle -- e5 below shares this same venue, e1/e3/e4 have none.
  { id: 'e2', coordinator_id: COORD, title: 'Farmers Market', description: 'Local growers and makers.', location: 'Riverfront Park', start_time: day(5, 9), end_time: day(5, 13), category: 'community', status: 'approved', venue_id: 'venue-1' },
  { id: 'e3', coordinator_id: COORD, title: 'Jazz on the Water', description: 'Live quartet at sunset.', location: 'The Landing', start_time: day(9, 19), end_time: day(9, 22), category: 'music', status: 'approved' },
  { id: 'e4', coordinator_id: COORD, title: '<img src=x onerror="window.__XSS=1">', description: 'hostile "quoted" & <b>markup</b>', location: "O'Brien Hall", start_time: day(12, 10), end_time: day(12, 12), category: 'other', status: 'approved' },
  // Spans 3 calendar days (spec 02) -- same day-offset range as e1-e4, which
  // is already proven to stay inside the visible month grid in this suite.
  { id: 'e5', coordinator_id: COORD, title: 'River Bend Music Fest', description: 'A weekend of live music on the water.', location: 'Riverfront Park', start_time: day(2, 18), end_time: day(4, 14), category: 'music', status: 'approved', venue_id: 'venue-1' },
  // Belongs to a different coordinator: must never appear on /c/riverside.
  { id: 'x1', coordinator_id: OTHER, title: 'Somebody Else’s Gala', description: 'Not Riverside.', location: 'Elsewhere', start_time: day(3), end_time: day(3, 22), category: 'other', status: 'approved' },
  // Unlisted (spec 04): must never appear on /c/riverside, /events, or the
  // embed, but must still open directly at /events/$id. Real UUID since
  // getEvent (shared with /manage) validates the id shape.
  { id: 'bbbbbbbb-2222-4222-8222-222222222222', coordinator_id: COORD, title: 'Backyard BBQ', description: 'Just the regulars.', location: 'Someone\'s backyard', start_time: day(6, 17), end_time: day(6, 20), category: 'social', status: 'approved', visibility: 'unlisted' },
  // Admin force-publish/unpublish (P1 backlog item 6): real UUID since
  // adminRemoveEvent/adminRestoreEvent's own input validators require one
  // ('e1'-'e5' above predate those and would fail z.string().uuid()).
  { id: 'cccccccc-3333-4333-8333-333333333333', coordinator_id: COORD, title: 'Founders Day Picnic', description: 'Annual picnic for admin-moderation coverage.', location: 'City Park', start_time: day(15, 12), end_time: day(15, 16), category: 'community', status: 'approved' },
  // getEvent (and the attendee functions it shares /manage and /checkin with)
  // validate `id` as a real UUID, same as production event ids -- the short
  // 'e1'-style ids above fail that check. This one exists only so
  // manage-authorization.mjs can exercise those routes.
  { id: 'aaaaaaaa-1111-4111-8111-111111111111', coordinator_id: COORD, title: 'Harvest Festival', description: 'Music, food and a parade.', location: 'Main Street', start_time: day(2), end_time: day(2, 22), category: 'community', status: 'approved', timezone: 'America/Chicago' },
];

// Spec 05's timeline group-by-venue toggle -- e2 and e5 above both carry
// venue_id: 'venue-1'.
const VENUES = [{ id: 'venue-1', name: 'Riverfront Park' }];

// Spec 06 (speaker workflows). Attached to the UUID-id Harvest Festival
// fixture, not 'e1' -- getEventOrganizers/getPublicPerson validate their id
// inputs as real uuids, same as every other server fn touching event ids.
const HARVEST_UUID = 'aaaaaaaa-1111-4111-8111-111111111111';
const UNLISTED_ID = 'bbbbbbbb-2222-4222-8222-222222222222';
export const ORG_SPEAKER = 'eeeeeeee-1111-4111-8111-111111111111';
export const ORG_ORGANIZER = 'eeeeeeee-2222-4222-8222-222222222222';
export const ORG_BOTH = 'eeeeeeee-3333-4333-8333-333333333333';

const ORGANIZERS = [
  { id: ORG_SPEAKER, coordinator_id: COORD, name: 'Jamie Speaker', bio: 'Keynote on river ecology.', photo_url: null, title: 'Ecologist', credentials: 'PhD, State University', social_links: { website: 'https://example.com/jamie' }, kind: 'speaker', created_at: '2026-01-01T00:00:00.000Z' },
  { id: ORG_ORGANIZER, coordinator_id: COORD, name: 'Riley Organizer', bio: null, photo_url: null, title: 'Festival Director', credentials: null, social_links: {}, kind: 'organizer', created_at: '2026-01-01T00:00:00.000Z' },
  { id: ORG_BOTH, coordinator_id: COORD, name: 'Sam Both', bio: 'Runs the show and speaks too.', photo_url: null, title: 'Co-founder', credentials: null, social_links: {}, kind: 'both', created_at: '2026-01-01T00:00:00.000Z' },
];

const EVENT_ORGANIZERS = [
  { event_id: HARVEST_UUID, organizer_id: ORG_ORGANIZER, role: 'organizer', display_order: 0 },
  { event_id: HARVEST_UUID, organizer_id: ORG_SPEAKER, role: 'speaker', display_order: 1 },
  { event_id: HARVEST_UUID, organizer_id: ORG_BOTH, role: 'both', display_order: 2 },
  // Jamie also "speaks" at the unlisted event -- getPublicPerson must not
  // let this leak onto /c/riverside/p/$id's upcoming-events list.
  { event_id: UNLISTED_ID, organizer_id: ORG_SPEAKER, role: 'speaker', display_order: 0 },
];

// Spec 07 (unified email logs). Mixed types/statuses across two of
// riverside's events plus one row that belongs to OTHER -- proves the
// workspace-wide settings log and the event-scoped manage-page log both
// filter by the *signed-in* coordinator, not just by whatever event id (or
// no event id at all) the query happened to pass.
const EMAIL_SENDS = [
  { id: 'f0000001-0000-4000-8000-000000000001', coordinator_id: COORD, event_id: HARVEST_UUID, invitation_id: null, type: 'invitation', recipient_email: 'guest1@example.com', subject: "You're invited: Harvest Festival", provider: 'sendgrid', status: 'sent', error: null, sent_at: day(-1), opened_at: day(-1, 20), clicked_at: null, created_at: day(-1) },
  { id: 'f0000001-0000-4000-8000-000000000002', coordinator_id: COORD, event_id: HARVEST_UUID, invitation_id: null, type: 'announcement', recipient_email: 'attendee@example.com', subject: 'Update: Harvest Festival', provider: 'sendgrid', status: 'failed', error: 'SendGrid 401: Unauthorized', sent_at: null, opened_at: null, clicked_at: null, created_at: day(-1, 6) },
  { id: 'f0000001-0000-4000-8000-000000000003', coordinator_id: COORD, event_id: HARVEST_UUID, invitation_id: null, type: 'reminder', recipient_email: 'attendee2@example.com', subject: 'Reminder: Harvest Festival — tomorrow', provider: 'lovable', status: 'simulated', error: null, sent_at: day(-1, 12), opened_at: null, clicked_at: null, created_at: day(-1, 12) },
  { id: 'f0000001-0000-4000-8000-000000000004', coordinator_id: COORD, event_id: 'e2', invitation_id: null, type: 'update', recipient_email: 'farmer@example.com', subject: 'Update: Farmers Market', provider: 'sendgrid', status: 'sent', error: null, sent_at: day(-2), opened_at: null, clicked_at: null, created_at: day(-2) },
  { id: 'f0000001-0000-4000-8000-000000000005', coordinator_id: COORD, event_id: HARVEST_UUID, invitation_id: null, type: 'reminder', recipient_email: '', subject: null, provider: null, status: 'skipped', error: 'No email on file', sent_at: null, opened_at: null, clicked_at: null, created_at: day(-1, 12) },
  { id: 'f0000001-0000-4000-8000-000000000006', coordinator_id: OTHER, event_id: null, invitation_id: null, type: 'announcement', recipient_email: 'not-riversides@example.com', subject: 'Update', provider: 'sendgrid', status: 'sent', error: null, sent_at: day(-1), opened_at: null, clicked_at: null, created_at: day(-1) },
];

// Spec 08 (Slack/Discord notifications). Empty by default -- COORD starts
// with no row, same as any real coordinator who's never opened this section.
const CHAT_HOOKS = [];

// Spec 09 (REST API). All empty by default -- populated per-test via the
// real create/list/insert paths (API keys created through the settings UI,
// events/venues/tickets created through /api/v1 itself), same "prove the
// write round-trips" posture as everything else in this mock.
export const API_KEYS = [];
export const EVENT_TICKETS = [];
const API_RATE_BUCKETS = [];
// Populated per-test via adminRemoveEvent/adminRestoreEvent's real inserts,
// same posture as everything else here -- proves the write round-trips
// rather than asserting against a canned fixture.
const ADMIN_AUDIT_LOG = [];
let nextAuditId = 1;

// GoTrue admin.listUsers() fixture, for the admin Users page (promoteUser,
// banUser). COORD is seeded as admin below so the pre-existing "every
// fixture user is admin by default" nav-gating behavior (route.tsx's own
// user_roles lookup) keeps working -- OTHER starts with no role at all
// ("user"), a genuine promote target.
const ADMIN_USERS = [
  { id: COORD, email: 'coord@example.com', created_at: '2026-01-01T00:00:00.000Z', last_sign_in_at: '2026-09-01T00:00:00.000Z' },
  { id: OTHER, email: 'other@example.com', created_at: '2026-02-01T00:00:00.000Z', last_sign_in_at: null },
];
const USER_ROLES = [{ user_id: COORD, role: 'admin' }];
// Private-event personas (gap-closure phase 3). Deliberately NOT admins --
// has_role below treats every fixture user as admin unless listed here, and
// an "admin" invitee would see everything and prove nothing.
export const INVITEE = '77777777-7777-4777-8777-777777777777';
export const INVITEE_EMAIL = 'invitee@example.com';
const NON_ADMINS = new Set([OTHER, INVITEE]);
// event_invites rows, as the service role sees them (token_hash, never the token).
const EVENT_INVITES = [];
// Test email outbox (see sendViaOutbox in src/lib/email-providers.server.ts).
// Off by default -- other suites assert on "No email provider configured" --
// and switched on per test via /__outbox/enable.
const OUTBOX = [];
let outboxEnabled = false;
export const PRIVATE_EVENT = 'cccccccc-1111-4111-8111-111111111111';
let nextEventId = 1;
let nextVenueId = 1;
let nextTicketId = 1;

// ---- event photos -----------------------------------------------------------
// Uploaded photos live in a private bucket and are stored as public-style
// addresses (exactly what the app writes). Which event each is attached to is
// what /api/public/event-photo decides on.
const photoUrl = (path) => `http://127.0.0.1:${PORT}/storage/v1/object/public/event-photos/${path}`;
const PHOTO_DRAFT_EVENT = 'dddddddd-aaaa-4aaa-8aaa-000000000001';
const PHOTO_PRIVATE_EVENT = 'dddddddd-aaaa-4aaa-8aaa-000000000002';
// Looked up by id only (never listed), so no other suite sees them.
const PHOTO_ONLY_EVENTS = [
  { id: PHOTO_DRAFT_EVENT, coordinator_id: COORD, title: 'Unreviewed Draft', status: 'draft', visibility: 'public' },
  { id: PHOTO_PRIVATE_EVENT, coordinator_id: COORD, title: 'Private Dinner', status: 'approved', visibility: 'private' },
];
const EVENT_DETAILS = [
  // Uploaded cover on an approved public event, with the coordinator's own alt text.
  { event_id: 'e1', landscape_image_url: photoUrl('covers/harvest.png'), portrait_image_url: null, metadata: { image_alt_text: 'A marching band on Main Street' } },
  { event_id: 'aaaaaaaa-1111-4111-8111-111111111111', landscape_image_url: photoUrl('covers/harvest.png'), portrait_image_url: null, metadata: { image_alt_text: 'A marching band on Main Street' } },
  // An outside image that does not load: the card must fall back, not break.
  { event_id: 'e2', landscape_image_url: 'https://images.invalid/gone.jpg', portrait_image_url: null, metadata: {} },
  // Not https: never rendered.
  { event_id: 'e3', landscape_image_url: 'http://insecure.example/a.jpg', portrait_image_url: null, metadata: {} },
  { event_id: PHOTO_DRAFT_EVENT, landscape_image_url: photoUrl('covers/draft.png'), portrait_image_url: null, metadata: {} },
  { event_id: PHOTO_PRIVATE_EVENT, landscape_image_url: photoUrl('covers/private.png'), portrait_image_url: null, metadata: {} },
];
// Two of riverside's events are pinned; the rest have a location in words only.
const EVENT_LOCATIONS = [
  { id: 'loc-1', event_id: 'e1', location_name: 'Main Street', latitude: 30.7744, longitude: -85.2264 },
  { id: 'loc-2', event_id: 'e2', location_name: 'Riverfront Park', latitude: 30.7801, longitude: -85.2412 },
];
const PIN_LOG = [];
const GEOCODE_LOG = [];
const EVENT_PHOTOS = [
  { id: 'ph-2', event_id: 'e5', photo_url: photoUrl('gallery/parade.png'), caption: 'Musicians by the river', created_at: '2026-01-01T00:00:00Z' },
  { id: 'ph-1', event_id: 'aaaaaaaa-1111-4111-8111-111111111111', photo_url: photoUrl('gallery/parade.png'), caption: 'The parade route', created_at: '2026-01-01T00:00:00Z' },
];
const UPLOAD_LOG = [];
let uploadFailNext = false;
const STORED_OBJECTS = new Set(['covers/harvest.png', 'covers/draft.png', 'covers/private.png', 'gallery/parade.png', 'submissions/pending.png']);
// 1x1 PNG.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export const SIGN_LOG = [];

function parseIn(search, field) {
  const v = new URLSearchParams(search).get(field);
  const m = v ? /^in\.\((.*)\)$/.exec(v) : null;
  return m ? m[1].split(',').map((x) => x.replace(/^"|"$/g, '')).filter(Boolean) : null;
}
function parseLike(search, field) {
  const v = new URLSearchParams(search).get(field);
  const m = v ? /^like\.(.*)$/.exec(v) : null;
  if (!m) return null;
  // PostgREST accepts * as well as % for the wildcard.
  const rx = m[1].split(/[%*]/).map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/_/g, '.')).join('.*');
  return new RegExp(`^${rx}$`);
}

function parseEq(search, field) {
  const v = new URLSearchParams(search).get(field);
  if (!v) return null;
  const m = /^eq\.(.*)$/.exec(v);
  return m ? decodeURIComponent(m[1]) : null;
}

const server = createServer((req, res) => {
  // A plain PATCH (an update, as opposed to the POST-with-on_conflict every
  // upsert in this app used until updateCalendarSlug's real .update() call)
  // never had its body read at all -- every "PATCH" handler below silently
  // saw an empty body and applied a no-op, which nothing before this had a
  // reason to trip over.
  if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'PUT') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { req.__body = body; handle(req, res); });
    return;
  }
  handle(req, res);
});

function handle(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  const wantsObject = (req.headers.accept || '').includes('vnd.pgrst.object');

  const send = (body, extra = {}) => {
    const payload = JSON.stringify(body);
    res.writeHead(200, {
      'content-type': 'application/json',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-expose-headers': 'content-range',
      ...extra,
    });
    res.end(payload);
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' });
    return res.end();
  }

  // Decodes whatever bearer token the caller actually sent, rather than
  // returning one fixed identity regardless of it. That distinction matters:
  // _authenticated/route.tsx's beforeLoad calls supabase.auth.getUser(), which
  // hits this endpoint, and is the one place in the app that resolves "who is
  // signed in" for every authenticated page including /dashboard. A fixed
  // response here made it impossible for any test to exercise a second
  // identity through that path -- every forged session, no matter whose JWT it
  // held, was silently treated as the one hardcoded user. Real GoTrue verifies
  // and returns the user matching the token; this at least decodes it.
  function userFromAuthHeader() {
    const header = req.headers['authorization'] || '';
    const token = header.replace(/^Bearer\s+/i, '');
    const parts = token.split('.');
    if (parts.length === 3) {
      try {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        if (payload.sub) {
          return {
            id: payload.sub, aud: payload.aud ?? 'authenticated',
            role: payload.role ?? 'authenticated', email: payload.email ?? null,
            app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(),
          };
        }
      } catch {
        // fall through to the default identity below
      }
    }
    return {
      id: COORD, aud: 'authenticated', role: 'authenticated', email: 'coord@example.com',
      app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(),
    };
  }
  // Enough GoTrue for an authenticated page to render: getUser() reads /user,
  // and the server functions' middleware verifies a token against the same.
  if (path === '/auth/v1/user') return send(userFromAuthHeader());
  // supabaseAdmin.auth.admin.getUserById(id) -- requestEventAccess emails the
  // coordinator at their account address.
  {
    const m = /^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/.exec(path);
    if (m) {
      const known = ADMIN_USERS.find((u) => u.id === m[1]);
      return send({ user: known ?? { id: m[1], email: m[1] === INVITEE ? INVITEE_EMAIL : `${m[1].slice(0, 8)}@example.com` } });
    }
  }

  // ---- RLS emulation for private events (gap-closure phase 3) --------------
  // Who is asking, the way Postgres RLS would see it: the service role (the
  // server's supabaseAdmin, which bypasses RLS), a signed-in user (JWT sub),
  // or anon. Stricter than userFromAuthHeader(), which falls back to COORD
  // for GoTrue's sake -- for RLS, "no valid JWT" must mean anon.
  function rlsIdentity() {
    const bearer = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '');
    if (bearer === 'test-service-key' || req.headers['apikey'] === 'test-service-key') return { service: true, sub: null };
    const parts = bearer.split('.');
    if (parts.length === 3) {
      try {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        if (payload.sub) return { service: false, sub: payload.sub };
      } catch {}
    }
    return { service: false, sub: null };
  }
  const isAdmin = (sub) => !!sub && !NON_ADMINS.has(sub) && USER_ROLES.some((r) => r.user_id === sub && r.role === 'admin');
  // Mirrors "Public reads approved events" (not private) + "Invited guests
  // read private events" + workspace/admin policies, for one event row.
  function canReadEvent(ev, who) {
    if (who.service || (ev.visibility ?? 'public') !== 'private') return true;
    if (!who.sub) return false;
    if (who.sub === ev.coordinator_id || isAdmin(who.sub)) return true;
    return EVENT_INVITES.some((i) => i.event_id === ev.id && i.user_id === who.sub && i.status === 'accepted');
  }
  // Generic PostgREST filter subset: eq / neq / in / is.null over every query
  // param that isn't a modifier.
  function applyFilters(rows) {
    const skip = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);
    for (const [k, raw] of new URLSearchParams(url.search)) {
      if (skip.has(k)) continue;
      const m = /^(eq|neq|in|is)\.(.*)$/.exec(raw);
      if (!m) continue;
      const [, op, val] = m;
      if (op === 'eq') rows = rows.filter((r) => String(r[k]) === val);
      else if (op === 'neq') rows = rows.filter((r) => String(r[k]) !== val);
      else if (op === 'is') rows = rows.filter((r) => (val === 'null' ? r[k] == null : String(r[k]) === val));
      else if (op === 'in') {
        const set = new Set(val.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')));
        rows = rows.filter((r) => set.has(String(r[k])));
      }
    }
    return rows;
  }
  if (path === '/auth/v1/.well-known/jwks.json') return send({ keys: [] });
  // supabaseAdmin.auth.admin.listUsers() -- the admin Users page's fixture
  // list. Must come before the /auth/v1 catch-all below, which would
  // otherwise answer with a session-shaped body listUsers() can't parse.
  if (path === '/auth/v1/admin/users') return send({ users: ADMIN_USERS, aud: 'authenticated' });
  if (path.startsWith('/auth/v1')) return send({ data: { session: null }, session: null, user: null });

  if (path === '/rest/v1/user_roles') {
    const userId = parseEq(url.search, 'user_id');
    const role = parseEq(url.search, 'role');
    if (req.method === 'POST') {
      // promoteUser's / the admin-setup / staff-invite upsert(onConflict:
      // "user_id,role") -- idempotent, same as a real upsert.
      let body = {};
      try { body = JSON.parse(req.__body || '{}'); } catch {}
      const incoming = Array.isArray(body) ? body : [body];
      for (const r of incoming) {
        if (!USER_ROLES.some((x) => x.user_id === r.user_id && x.role === r.role)) {
          USER_ROLES.push({ user_id: r.user_id, role: r.role });
        }
      }
      return send(wantsObject ? incoming[0] : incoming);
    }
    let rows = USER_ROLES;
    if (userId) rows = rows.filter((r) => r.user_id === userId);
    if (role) rows = rows.filter((r) => r.role === role);
    return send(wantsObject ? (rows[0] ?? null) : rows);
  }

  // The coordinator lookup goes through an RPC now, not a table select,
  // because production does not grant anon SELECT on coordinator_profiles.
  // A calendar's public address: slug, own domain and demo flag.
  if (path === '/rest/v1/rpc/get_calendar_public_meta') {
    let args = {};
    try { args = JSON.parse(req.__body || '{}'); } catch {}
    const row = COORDINATORS.find((c) => c.setup_completed_at && c.slug && (
      (args.p_slug && (c.slug === args.p_slug || (c.slug_aliases ?? []).includes(args.p_slug))) ||
      (args.p_coordinator_id && c.coordinator_id === args.p_coordinator_id))) ?? null;
    return send(row ? [{
      coordinator_id: row.coordinator_id, slug: row.slug, company_name: row.company_name,
      custom_domain: row.custom_domain || null, is_demo: row.is_demo === true,
      logo_url: row.logo_url ?? null, primary_color: row.primary_color ?? null,
    }] : []);
  }
  if (path === '/rest/v1/rpc/get_public_calendar_directory') {
    return send(COORDINATORS
      .filter((c) => c.setup_completed_at && c.slug && !c.is_demo)
      .map((c) => ({ coordinator_id: c.coordinator_id, slug: c.slug, company_name: c.company_name, logo_url: c.logo_url ?? null, custom_domain: c.custom_domain || null })));
  }

  if (path === '/rest/v1/rpc/get_public_coordinator_profile') {
    let slug = null;
    try { slug = JSON.parse(req.__body || '{}').p_slug ?? null; } catch {}
    const row = COORDINATORS.find((c) => c.slug === slug) ?? COORDINATORS.find((c) => (c.slug_aliases ?? []).includes(slug)) ?? null;
    return send(row ? [row] : []);
  }

  if (path === '/rest/v1/coordinator_profiles') {
    const slug = parseEq(url.search, 'slug');
    // saveCoordinatorProfile upserts via a plain POST with ?on_conflict=
    // coordinator_id -- there's no coordinator_id=eq.* filter on an upsert
    // (the key lives in the body, not the URL), so the row to patch has to be
    // looked up there instead of only from the query string.
    let body = {};
    if (req.method === 'PATCH' || req.method === 'POST') {
      try { body = JSON.parse(req.__body || '{}'); } catch {}
    }
    const coordinatorId = parseEq(url.search, 'coordinator_id') || body.coordinator_id || null;
    const row = slug
      ? (COORDINATORS.find((c) => c.slug === slug) ?? null)
      : coordinatorId === UNSLUGGED
        ? UNSLUGGED_PROFILE
        : coordinatorId
          ? (COORDINATORS.find((c) => c.coordinator_id === coordinatorId) ?? null)
          : null;
    // Applying the body onto the matched fixture in place is what lets a test
    // (or a manual smoke check) verify the write actually round-trips, rather
    // than silently getting the pre-save row back.
    if ((req.method === 'PATCH' || req.method === 'POST') && row) {
      Object.assign(row, body);
    }
    return send(wantsObject ? row : row ? [row] : []);
  }
  if (path === '/rest/v1/coordinator_chat_hooks') {
    let body = {};
    if (req.method === 'PATCH' || req.method === 'POST') {
      try { body = JSON.parse(req.__body || '{}'); } catch {}
    }
    const coordinatorId = parseEq(url.search, 'coordinator_id') || body.coordinator_id || null;
    let row = coordinatorId ? CHAT_HOOKS.find((r) => r.coordinator_id === coordinatorId) : null;
    if ((req.method === 'PATCH' || req.method === 'POST') && coordinatorId) {
      if (row) Object.assign(row, body);
      else {
        row = {
          coordinator_id: coordinatorId,
          slack_webhook_url: null,
          discord_webhook_url: null,
          notify_submission: true,
          notify_rsvp_going: false,
          notify_ticket_sold: true,
          notify_event_cancelled: true,
          updated_at: new Date().toISOString(),
          ...body,
        };
        CHAT_HOOKS.push(row);
      }
    }
    return send(wantsObject ? (row ?? null) : row ? [row] : []);
  }

  // Spec 09: coordinator API keys. GET lists/looks-up (by coordinator_id,
  // by id, or by secret_hash -- the last is how authenticateApiRequest()
  // looks a Bearer token up), POST inserts, PATCH-by-id revokes.
  if (path === '/rest/v1/coordinator_api_keys') {
    const id = parseEq(url.search, 'id');
    const secretHash = parseEq(url.search, 'secret_hash');
    if (req.method === 'PATCH' && id) {
      const row = API_KEYS.find((k) => k.id === id);
      if (row) {
        let body = {};
        try { body = JSON.parse(req.__body || '{}'); } catch {}
        Object.assign(row, body);
      }
      return send(wantsObject ? (row ?? null) : row ? [row] : []);
    }
    if (req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(req.__body || '{}'); } catch {}
      const row = {
        id: `92000000-0000-4000-8000-${String(API_KEYS.length + 1).padStart(12, '0')}`,
        last_used_at: null,
        revoked_at: null,
        created_at: new Date().toISOString(),
        ...body,
      };
      API_KEYS.push(row);
      return send(wantsObject ? row : [row]);
    }
    if (secretHash) {
      const row = API_KEYS.find((k) => k.secret_hash === secretHash) ?? null;
      return send(wantsObject ? row : row ? [row] : []);
    }
    const coordinatorId = parseEq(url.search, 'coordinator_id');
    let rows = coordinatorId ? API_KEYS.filter((k) => k.coordinator_id === coordinatorId) : API_KEYS;
    if (id) rows = rows.filter((k) => k.id === id);
    return send(wantsObject ? (rows[0] ?? null) : rows);
  }

  if (path === '/rest/v1/api_rate_buckets') {
    if (req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(req.__body || '{}'); } catch {}
      const existing = API_RATE_BUCKETS.find(
        (b) => b.key_id === body.key_id && b.window_start === body.window_start,
      );
      if (existing) Object.assign(existing, body);
      else API_RATE_BUCKETS.push({ ...body });
      return send(wantsObject ? body : [body]);
    }
    const keyId = parseEq(url.search, 'key_id');
    const windowStart = parseEq(url.search, 'window_start');
    let rows = keyId ? API_RATE_BUCKETS.filter((b) => b.key_id === keyId) : API_RATE_BUCKETS;
    if (windowStart) rows = rows.filter((b) => b.window_start === windowStart);
    return send(wantsObject ? (rows[0] ?? null) : rows);
  }

  if (path === '/rest/v1/event_tickets') {
    const id = parseEq(url.search, 'id');
    if (req.method === 'DELETE' && id) {
      const idx = EVENT_TICKETS.findIndex((t) => t.id === id);
      if (idx >= 0) EVENT_TICKETS.splice(idx, 1);
      return send([]);
    }
    if (req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(req.__body || '{}'); } catch {}
      const row = {
        id: `93000000-0000-4000-8000-${String(nextTicketId++).padStart(12, '0')}`,
        quantity_sold: 0,
        ...body,
      };
      EVENT_TICKETS.push(row);
      return send(wantsObject ? row : [row]);
    }
    const eventId = parseEq(url.search, 'event_id');
    let rows = eventId ? EVENT_TICKETS.filter((t) => t.event_id === eventId) : EVENT_TICKETS;
    if (id) rows = rows.filter((t) => t.id === id);
    return send(wantsObject ? (rows[0] ?? null) : rows);
  }

  // No fixture is workspace staff anywhere in this mock; made explicit rather
  // than left to the generic fallback at the bottom of this file, so it reads
  // as a deliberate "nobody is staff" rather than an unhandled route.
  if (path === '/rest/v1/workspace_staff') return send(wantsObject ? null : []);

  if (path === '/rest/v1/admin_audit_log') {
    if (req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(req.__body || '{}'); } catch {}
      const row = {
        id: `audit-${nextAuditId++}`,
        created_at: new Date().toISOString(),
        change_details: {},
        ...body,
      };
      ADMIN_AUDIT_LOG.push(row);
      return send(wantsObject ? row : [row]);
    }
    const rows = ADMIN_AUDIT_LOG.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
    return send(wantsObject ? (rows[0] ?? null) : rows);
  }


  // event_invites (gap-closure phase 3). Service role: everything. Others:
  // mirrors the table's RLS -- the event's coordinator/admin read and write
  // all of an event's rows; a guest reads only rows carrying their user_id.
  if (path === '/rest/v1/event_invites') {
    const who = rlsIdentity();
    const canManage = (row) => {
      if (who.service) return true;
      const ev = EVENTS.find((e) => e.id === row.event_id);
      return !!who.sub && !!ev && (ev.coordinator_id === who.sub || isAdmin(who.sub));
    };
    const visibleRow = (row) => canManage(row) || (!!who.sub && row.user_id === who.sub);
    let body = null;
    try { body = JSON.parse(req.__body || 'null'); } catch {}
    if (req.method === 'POST') {
      const incoming = (Array.isArray(body) ? body : [body]).filter(Boolean);
      if (!incoming.every(canManage)) {
        res.writeHead(403, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
        return res.end(JSON.stringify({ message: 'new row violates row-level security policy' }));
      }
      const now = new Date().toISOString();
      const rows = incoming.map((r) => ({ id: randomUUID(), created_at: now, updated_at: now, user_id: null, email: null, token_hash: null, message: null, responded_at: null, status: 'pending', ...r }));
      EVENT_INVITES.push(...rows);
      return send(wantsObject ? rows[0] : rows);
    }
    const matched = applyFilters(EVENT_INVITES).filter(visibleRow);
    if (req.method === 'PATCH') {
      const writable = matched.filter(canManage);
      for (const r of writable) Object.assign(r, body ?? {}, { updated_at: new Date().toISOString() });
      return send(wantsObject ? (writable[0] ?? null) : writable);
    }
    if (req.method === 'DELETE') {
      const writable = matched.filter(canManage);
      for (const r of writable) EVENT_INVITES.splice(EVENT_INVITES.indexOf(r), 1);
      return send(wantsObject ? (writable[0] ?? null) : writable);
    }
    const out = matched.slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
    return send(wantsObject ? (out[0] ?? null) : out);
  }
  // Test hooks: a private event owned by COORD, and invites seeded with a
  // KNOWN token (stored hashed, like the real table) so a test can open the
  // accept link the email would have carried.
  if (path === '/__private/setup') {
    const now = new Date();
    const at = (d, h) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), d, h)).toISOString();
    if (!EVENTS.some((e) => e.id === PRIVATE_EVENT)) {
      EVENTS.push({ id: PRIVATE_EVENT, coordinator_id: COORD, title: 'Board Retreat (Private)', description: 'Strategy offsite for the board.', location: 'Lake House', start_time: at(20, 15), end_time: at(20, 20), category: 'networking', status: 'approved', visibility: 'private', timezone: 'UTC', __private: true });
    }
    return send({ ok: true });
  }
  if (path === '/__private/invite') {
    let b = {};
    try { b = JSON.parse(req.__body || '{}'); } catch {}
    const now = new Date().toISOString();
    const row = { id: randomUUID(), event_id: b.event_id ?? PRIVATE_EVENT, email: b.email ?? null, user_id: b.user_id ?? null,
      token_hash: b.token ? createHash('sha256').update(b.token).digest('hex') : null, status: b.status ?? 'pending',
      invited_by: COORD, message: b.message ?? null, responded_at: null, created_at: now, updated_at: now };
    EVENT_INVITES.push(row);
    return send(row);
  }
  if (path === '/__private/invites') return send(EVENT_INVITES);
  if (path === '/__outbox/enable') { outboxEnabled = true; return send({ ok: true }); }
  if (path === '/__outbox/disable') { outboxEnabled = false; OUTBOX.length = 0; return send({ ok: true }); }
  if (path === '/__outbox' && req.method === 'POST') {
    try { OUTBOX.push(JSON.parse(req.__body || '{}')); } catch {}
    return send({ ok: true });
  }
  if (path === '/__outbox') return send(OUTBOX);
  // platform_config: only ever answers with the test outbox, and only while
  // a test has enabled it; otherwise "no row" (email unconfigured), as before.
  if (path === '/rest/v1/platform_config' && req.method === 'GET' && outboxEnabled) {
    const row = { email_provider: 'outbox', email_api_key: null, email_from_name: 'EventHawk Test',
      email_from_address: 'noreply@events.example', email_extra: null, email_configured: true };
    return send(wantsObject ? row : [row]);
  }
  if (path === '/__private/reset') {
    EVENT_INVITES.length = 0;
    for (let i = EVENTS.length - 1; i >= 0; i--) if (EVENTS[i].__private) EVENTS.splice(i, 1);
    return send([]);
  }
  // ---- storage: uploads to the private event-photos bucket (in memory only) ---
  // Mirrors the real rule: only a signed-in user may add a file. Nothing is
  // written to disk; a path is merely remembered so signing can find it.
  if (path === '/__uploads') return send(UPLOAD_LOG);
  if (path === '/__uploads/fail-next') { uploadFailNext = true; return send({ ok: true }); }
  if (path.startsWith('/storage/v1/object/event-photos/') && req.method === 'POST') {
    const one = decodeURIComponent(path.slice('/storage/v1/object/event-photos/'.length));
    const who = rlsIdentity();
    const reply = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }); return res.end(JSON.stringify(body)); };
    if (!who.service && !who.sub) {
      UPLOAD_LOG.push({ path: one, outcome: 'denied' });
      return reply(403, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
    }
    if (uploadFailNext) {
      uploadFailNext = false;
      UPLOAD_LOG.push({ path: one, outcome: 'failed' });
      return reply(500, { statusCode: '500', error: 'Internal', message: 'simulated storage failure' });
    }
    STORED_OBJECTS.add(one);
    UPLOAD_LOG.push({ path: one, outcome: 'stored', by: who.sub });
    return reply(200, { Key: `event-photos/${one}`, Id: randomUUID() });
  }
  // Approval copies a submitted image onto the new event.
  if (path === '/rest/v1/event_details' && req.method === 'POST') {
    let body = {};
    try { body = JSON.parse(req.__body || '{}'); } catch {}
    for (const row of Array.isArray(body) ? body : [body]) {
      const old = EVENT_DETAILS.find((d) => d.event_id === row.event_id);
      if (old) Object.assign(old, row);
      else EVENT_DETAILS.push({ portrait_image_url: null, metadata: {}, ...row });
    }
    return send([]);
  }
  // ---- storage: signed addresses for the private event-photos bucket ---------
  if (path.startsWith('/storage/v1/object/sign/event-photos')) {
    const one = path.slice('/storage/v1/object/sign/event-photos/'.length);
    if (req.method === 'POST' && one && path !== '/storage/v1/object/sign/event-photos') {
      const who = rlsIdentity();
      if (!who.service) { res.writeHead(403, { 'content-type': 'application/json' }); return res.end('{"message":"forbidden"}'); }
      if (!STORED_OBJECTS.has(one)) { res.writeHead(404, { 'content-type': 'application/json' }); return res.end('{"message":"Object not found"}'); }
      SIGN_LOG.push(one);
      return send({ signedURL: `/object/sign/event-photos/${one}?token=test-signed` });
    }
    if (req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(req.__body || '{}'); } catch {}
      return send((body.paths ?? []).map((p) => (STORED_OBJECTS.has(p)
        ? { path: p, signedURL: `/object/sign/event-photos/${p}?token=test-signed`, error: null }
        : { path: p, signedURL: null, error: 'Object not found' })));
    }
    if (url.searchParams.get('token') === 'test-signed' && STORED_OBJECTS.has(one)) {
      res.writeHead(200, { 'content-type': 'image/png', 'access-control-allow-origin': '*' });
      return res.end(PIXEL);
    }
    res.writeHead(400); return res.end();
  }
  // The bucket is private: the public-style address never serves a file.
  if (path.startsWith('/storage/v1/object/public/event-photos/')) {
    res.writeHead(400, { 'content-type': 'application/json' });
    return res.end('{"error":"Bucket not found"}');
  }
  if (path === '/__sign_log') return send(SIGN_LOG);

  // ---- map pins ---------------------------------------------------------------
  // Stand-in for the address lookup service: one known address, nothing else.
  if (path === '/__geocode/search') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    GEOCODE_LOG.push(q);
    return send(q.includes('city park') ? [{ lat: '30.7750', lon: '-85.2300', display_name: 'City Park, Riverside, Florida' }] : []);
  }
  if (path === '/__pins') return send(PIN_LOG);
  if (path === '/__geocode_log') return send(GEOCODE_LOG);
  if (path === '/rest/v1/event_locations') {
    if (req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(req.__body || '{}'); } catch {}
      const row = { id: randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...body };
      const at = EVENT_LOCATIONS.findIndex((l) => l.event_id === row.event_id);
      if (at >= 0) EVENT_LOCATIONS[at] = row; else EVENT_LOCATIONS.push(row);
      PIN_LOG.push(row);
      return send(wantsObject ? row : [row]);
    }
    const ids = parseIn(url.search, 'event_id');
    const one = parseEq(url.search, 'event_id');
    let rows = EVENT_LOCATIONS;
    if (ids) rows = rows.filter((l) => ids.includes(l.event_id));
    if (one) rows = rows.filter((l) => l.event_id === one);
    // getMapEvents embeds the event itself (events!inner) and filters on it.
    if ((url.searchParams.get('select') ?? '').includes('events')) {
      const nowIso = new Date().toISOString();
      rows = rows
        .map((l) => ({ ...l, events: EVENTS.find((e) => e.id === l.event_id) }))
        .filter((l) => l.events && l.events.status === 'approved' && (l.events.visibility ?? 'public') === 'public' && l.events.end_time >= nowIso);
    }
    return send(wantsObject ? (rows[0] ?? null) : rows);
  }

  if (path === '/rest/v1/event_details' && req.method === 'GET') {
    const ids = parseIn(url.search, 'event_id');
    const one = parseEq(url.search, 'event_id');
    const land = parseLike(url.search, 'landscape_image_url');
    const port = parseLike(url.search, 'portrait_image_url');
    const who = rlsIdentity();
    let rows = EVENT_DETAILS;
    // Same rule as "Public reads details of approved events".
    if (!who.service) rows = rows.filter((d) => !PHOTO_ONLY_EVENTS.some((e) => e.id === d.event_id && e.status !== 'approved'));
    if (ids) rows = rows.filter((d) => ids.includes(d.event_id));
    if (one) rows = rows.filter((d) => d.event_id === one);
    if (land) rows = rows.filter((d) => d.landscape_image_url && land.test(d.landscape_image_url));
    if (port) rows = rows.filter((d) => d.portrait_image_url && port.test(d.portrait_image_url));
    return send(wantsObject ? (rows[0] ?? null) : rows);
  }
  if (path === '/rest/v1/event_photos' && req.method === 'GET') {
    const one = parseEq(url.search, 'event_id');
    const ids = parseIn(url.search, 'event_id');
    const like = parseLike(url.search, 'photo_url');
    let rows = EVENT_PHOTOS;
    if (ids) rows = rows.filter((d) => ids.includes(d.event_id));
    if (one) rows = rows.filter((d) => d.event_id === one);
    if (like) rows = rows.filter((d) => like.test(d.photo_url));
    return send(wantsObject ? (rows[0] ?? null) : rows);
  }

  if (path === '/rest/v1/events') {
    const idIn = parseIn(url.search, 'id');
    if (idIn && req.method === 'GET') {
      return send([...EVENTS, ...PHOTO_ONLY_EVENTS].filter((e) => idIn.includes(e.id)));
    }
    const coordinator = parseEq(url.search, 'coordinator_id');
    const id = parseEq(url.search, 'id');
    // updateEvent() PATCHes by id. Applying onto the matched fixture in
    // place is what lets a test verify a change (e.g. spec 04's visibility
    // toggle) actually round-trips through a subsequent getEvent() refetch,
    // rather than silently getting the pre-save row back -- same pattern as
    // coordinator_profiles above.
    if (req.method === 'PATCH' && id) {
      const row = EVENTS.find((e) => e.id === id);
      if (row) {
        let body = {};
        try { body = JSON.parse(req.__body || '{}'); } catch {}
        Object.assign(row, body);
      }
      return send(wantsObject ? (row ?? null) : row ? [row] : []);
    }
    // Spec 09: POST /api/v1/events (and the coordinator dashboard's own
    // createEvent) both insert here. A real UUID, not an 'e1'-style short
    // id, since /api/v1/events/$id validates :id shape-free but downstream
    // getEvent-style lookups elsewhere in the app expect a real uuid.
    if (req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(req.__body || '{}'); } catch {}
      const rows = (Array.isArray(body) ? body : [body]).map((b) => ({
        id: `90000000-0000-4000-8000-${String(nextEventId++).padStart(12, '0')}`,
        status: 'approved', tags: [], ...b,
      }));
      EVENTS.push(...rows);
      return send(wantsObject ? rows[0] : rows);
    }
    // Only filter on visibility when the caller actually asked for it (spec
    // 04's public-listing queries do; a direct single-event fetch, e.g. the
    // public event page or getEvent(), deliberately does not -- an unlisted
    // event still has to open by direct link).
    const visibility = parseEq(url.search, 'visibility');
    // Every public-facing query relies on this defaulting to approved-only
    // (real RLS's equivalent), but admin moderation explicitly asks for
    // status=eq.removed (or no filter at all, "all") to see what a public
    // caller never would -- respect an explicit filter when one is given
    // rather than hardcoding approved-only unconditionally.
    const statusFilter = parseEq(url.search, 'status');
    const statuses = parseIn(url.search, 'status');
    // A direct-by-id lookup (adminRestoreEvent's own read-before-write, or
    // getEvent()) is never status-filtered by default either -- same
    // reasoning as the visibility comment above, and the actual callers
    // agree: adminRestoreEvent explicitly looks up an event *because* it
    // expects status='removed', so defaulting the lookup to approved-only
    // would make every restore see a false "not found".
    let rows = statuses ? EVENTS.filter((e) => statuses.includes(e.status)) : statusFilter
      ? EVENTS.filter((e) => e.status === statusFilter)
      : id || ((url.searchParams.get('select') ?? '') === 'id,title,start_time' && rlsIdentity().sub)
        ? EVENTS
        : EVENTS.filter((e) => e.status === 'approved');
    if (coordinator) rows = rows.filter((e) => e.coordinator_id === coordinator);
    if (id) rows = rows.filter((e) => e.id === id);
    if (visibility) rows = rows.filter((e) => (e.visibility ?? 'public') === visibility);
    // Private events: only the coordinator, admins and accepted guests.
    const who = rlsIdentity();
    rows = rows.filter((e) => canReadEvent(e, who));
    for (const field of ['start_time', 'end_time']) {
      for (const value of url.searchParams.getAll(field)) {
        if (value.startsWith('gte.')) rows = rows.filter((e) => e[field] >= value.slice(4));
        if (value.startsWith('lte.')) rows = rows.filter((e) => e[field] <= value.slice(4));
      }
    }
    rows = rows.slice().sort((a, b) => a.start_time.localeCompare(b.start_time));
    const offset = Number(url.searchParams.get('offset') || 0);
    const limit = Number(url.searchParams.get('limit') || rows.length);
    rows = rows.slice(offset, offset + limit);
    return send(wantsObject ? (rows[0] ?? null) : rows);
  }

  // No RSVP rows are actually tracked in this mock, so the count is honestly
  // 0 rather than a fake nonzero placeholder -- getEvent()'s counts.going/
  // interested/declined (spec 04's manage-page visibility toggle checks
  // these to decide whether to confirm) would otherwise always read as
  // artificially nonzero for every event, regardless of the real RSVP state.
  // Bulk venue-name lookup (spec 05's timeline group-by-venue toggle). No
  // `in.()` parsing here -- this fixture set is small enough that returning
  // the full list unfiltered is harmless, same laissez-faire approach as
  // every other bulk lookup in this mock.
  if (path === '/rest/v1/venues') {
    const id = parseEq(url.search, 'id');
    if (req.method === 'DELETE' && id) {
      const idx = VENUES.findIndex((v) => v.id === id);
      if (idx >= 0) VENUES.splice(idx, 1);
      return send([]);
    }
    if ((req.method === 'PATCH' || req.method === 'POST') && id) {
      const row = VENUES.find((v) => v.id === id);
      if (row) {
        let body = {};
        try { body = JSON.parse(req.__body || '{}'); } catch {}
        Object.assign(row, body);
      }
      return send(wantsObject ? (row ?? null) : row ? [row] : []);
    }
    // Spec 09: POST /api/v1/venues inserts a real row here.
    if (req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(req.__body || '{}'); } catch {}
      const row = { id: `91000000-0000-4000-8000-${String(nextVenueId++).padStart(12, '0')}`, ...body };
      VENUES.push(row);
      return send(wantsObject ? row : [row]);
    }
    // Spec 05's bulk group-by-venue lookup deliberately asks for everything,
    // no coordinator filter -- only filter when a caller actually passes
    // one (spec 09's /api/v1/venues does), so that existing unfiltered use
    // stays exactly as harmless-and-unfiltered as its own comment says.
    const coordinator = parseEq(url.search, 'coordinator_id');
    let rows = coordinator ? VENUES.filter((v) => v.coordinator_id === coordinator) : VENUES;
    if (id) rows = rows.filter((v) => v.id === id);
    return send(wantsObject ? (rows[0] ?? null) : rows);
  }

  if (path === '/rest/v1/event_rsvps') return send([], { 'content-range': '0-0/0' });
  if (path === '/rest/v1/sponsored_slots') {
    const eventId = parseEq(url.search, 'event_id');
    return send(eventId === HARVEST_UUID ? [{ id: 'dddddddd-1111-4111-8111-111111111111', event_id: HARVEST_UUID, position: 1, slot_type: 'card', status: 'available', cost_cents: 15000 }] : []);
  }
  // The public going/interested/declined aggregate. e1 gets a deliberately
  // nonzero, distinctive value so a test can tell "wired to the RPC" apart
  // from "silently fell back to 0" -- the exact failure mode of the bug this
  // RPC replaced, where a direct table count read as zero for almost everyone.
  if (path === '/rest/v1/rpc/get_event_rsvp_counts') {
    let b = {};
    try { b = JSON.parse(req.__body || '{}'); } catch {}
    if (b.p_event_id === 'e1' || b.p_event_id === HARVEST_UUID) return send([{ going: 42, interested: 7, declined: 2 }]);
    return send([{ going: 0, interested: 0, declined: 0 }]);
  }
  if (path === '/rest/v1/rpc/get_event_rsvp_counts_bulk') {
    let b = {};
    try { b = JSON.parse(req.__body || '{}'); } catch {}
    const ids = Array.isArray(b.p_event_ids) ? b.p_event_ids : [];
    const known = { e1: [42, 7, 2], e2: [3, 1, 0], e3: [0, 0, 0] };
    return send(
      ids
        .filter((id) => id in known)
        .map((id) => ({
          event_id: id,
          going: known[id][0],
          interested: known[id][1],
          declined: known[id][2],
        })),
    );
  }
  if (path === '/rest/v1/rpc/get_public_coordinator_sponsors') {
    let sp = {};
    try { sp = JSON.parse(req.__body || '{}'); } catch {}
    if (AD_POLICY[sp.p_coordinator_id]) return send([]);
    return send([
      { slot_id: SLOT_LIVE, event_id: 'e1', event_title: 'Harvest Festival',
        business_name: 'Riverside Auto', logo_url: 'https://cdn.example.com/logo.png',
        link_url: 'https://riverside.example/offer',
        headline: 'Free brake check', body: 'Mention the festival & save 20%.' },
      // Hostile: must be rendered inert, never as a live link.
      { slot_id: SLOT_HOSTILE, event_id: 'e2', event_title: 'Farmers Market',
        business_name: '<script>window.__XSS2=1</script>', logo_url: 'javascript:alert(1)',
        link_url: 'javascript:alert(1)', headline: null, body: null },
    ]);
  }
  // Stands in for the SECURITY DEFINER functions: only a live placement counts,
  // and only a live placement resolves a destination.
  // Every fixture user is admin by default, since most tests only need "an
  // admin" and not a specific non-admin identity. OTHER is the one deliberate
  // exception -- "a stranger, belongs to a different coordinator" -- so a test
  // can exercise the "not authorized" path without that path being accidentally
  // bypassed by the admin fallback.
  if (path === '/rest/v1/rpc/has_role') {
    let b = {};
    try { b = JSON.parse(req.__body || '{}'); } catch {}
    return send(!NON_ADMINS.has(b._user_id));
  }
  // getEvent's authorization gate: the caller must own the event's coordinator
  // account or be accepted staff there. is_workspace_member's real definition
  // treats "is the coordinator themself" as membership too, which this mirrors;
  // no fixture staff relationship exists here, so anyone else is refused.
  if (path === '/rest/v1/rpc/is_workspace_member') {
    let b = {};
    try { b = JSON.parse(req.__body || '{}'); } catch {}
    return send(b._user_id === b._coord_id);
  }
  if (path === '/rest/v1/rpc/get_all_coordinator_billing') {
    return send([
      { coordinator_id: COORD, company_name: 'North Florida Events', slug: 'north-florida',
        email: 'coord@example.com', state: 'fee_due', sponsored_enabled: true,
        active_sponsorships: 0, monthly_fee_cents: 4900, amount_due_cents: 4900,
        grace_ends_at: null, approved_events: 36, unpaid_cents: 4900, has_billing_row: true },
      { coordinator_id: OTHER, company_name: "O'Brien & Sons Events", slug: 'obrien',
        email: 'obrien@example.com', state: 'free_sponsored', sponsored_enabled: true,
        active_sponsorships: 2, monthly_fee_cents: 4900, amount_due_cents: 0,
        grace_ends_at: null, approved_events: 8, unpaid_cents: 0, has_billing_row: true },
      { coordinator_id: '77777777-7777-4777-8777-777777777777', company_name: 'Unpriced Co',
        slug: null, email: 'new@example.com', state: 'free_no_fee', sponsored_enabled: true,
        active_sponsorships: 0, monthly_fee_cents: 0, amount_due_cents: 0,
        grace_ends_at: null, approved_events: 3, unpaid_cents: 0, has_billing_row: false },
    ]);
  }
  if (path === '/rest/v1/billing') {
    return send([
      { id: 'b1', coordinator_id: COORD, amount_cents: 4900, status: 'pending',
        period_month: '2026-08-01', description: 'Calendar hosting for August 2026 (no sponsor running)',
        created_at: new Date().toISOString() },
    ]);
  }
  if (path === '/rest/v1/rpc/get_coordinator_billing_status') {
    return send([{
      coordinator_id: COORD, state: 'fee_due',
      reason: 'No sponsor is currently running, so the monthly fee applies.',
      sponsored_enabled: true, active_sponsorships: 0,
      monthly_fee_cents: 4900, amount_due_cents: 4900,
      grace_ends_at: null, grace_days_left: 0, next_assessment_on: '2026-10-01',
    }]);
  }
  if (path === '/rest/v1/rpc/get_sponsor_ad_stats') {
    return send([
      { slot_id: SLOT_LIVE, event_id: 'e1', event_title: 'Harvest Festival',
        business_name: "O'Brien & Sons Hardware", position: 1, slot_type: 'featured',
        starts_at: null, ends_at: null,
        views: 1840, unique_viewers: 1204, clicks: 96, unique_clickers: 88,
        views_on_embeds: 1502 },
      { slot_id: SLOT_EXPIRED, event_id: 'e2', event_title: 'Farmers Market',
        business_name: 'Riverside Auto', position: 1, slot_type: 'banner',
        starts_at: null, ends_at: null,
        views: 310, unique_viewers: 0, clicks: 0, unique_clickers: 0,
        views_on_embeds: 120 },
    ]);
  }
  if (path === '/rest/v1/rpc/record_ad_event') {
    let b = {};
    try { b = JSON.parse(req.__body || '{}'); } catch {}
    const live = b.p_slot_id === SLOT_LIVE || b.p_slot_id === SLOT_HOSTILE;
    const okShape = ['impression', 'click'].includes(b.p_kind)
      && ['embed', 'site'].includes(b.p_surface)
      && typeof b.p_visitor_hash === 'string'
      && b.p_visitor_hash.length >= 16 && b.p_visitor_hash.length <= 64;
    const counted = live && okShape;
    if (counted) AD_LOG.push(b);
    return send(counted);
  }
  if (path === '/rest/v1/rpc/get_ad_destination') {
    let b = {};
    try { b = JSON.parse(req.__body || '{}'); } catch {}
    if (b.p_slot_id === SLOT_LIVE) return send('https://riverside.example/offer');
    // The hostile row's javascript: URL must never come back as a destination.
    return send(null);
  }
  // A window for tests to read what was recorded.
  if (path === '/__adlog') return send(AD_LOG);
  if (path === '/__adlog/reset') { AD_LOG.length = 0; return send([]); }

  // Timeline fixtures (tests/browser/timeline-view.mjs). Injected on demand
  // and removed again by /reset, rather than living in EVENTS permanently:
  //  - the day(n)-relative fixtures above drift across month boundaries as
  //    the calendar date moves (on the 27th, day(2..4) is next month), which
  //    silently clipped the old multi-day width check; these are pinned to
  //    fixed days of the *current* month instead;
  //  - 250 extra events would change counts other suites assert on.
  // ?n=<count> adds that many deterministic "dense" events on top.
  if (path === '/__events/timeline') {
    const n = Math.min(Number(url.searchParams.get('n') ?? 0) || 0, 2000);
    const now = new Date();
    const at = (d, h, m = 0) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), d, h, m)).toISOString();
    const base = { coordinator_id: COORD, status: 'approved', timezone: 'UTC', __timeline: true };
    EVENTS.push(
      { ...base, id: 'tl-multi', title: 'Timeline Three-Day Fair', description: '', location: 'Fairgrounds', start_time: at(10, 18), end_time: at(13, 14), category: 'community', venue_id: 'venue-1' },
      { ...base, id: 'tl-short', title: 'Timeline Evening Talk', description: '', location: 'Library', start_time: at(20, 18), end_time: at(20, 22), category: 'education' },
      { ...base, id: 'tl-overlap', title: 'Timeline Overlapping Mixer', description: '', location: 'Library', start_time: at(20, 19), end_time: at(20, 21), category: 'networking' },
    );
    let seed = 1234;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let i = 0; i < n; i++) {
      const day = 1 + Math.floor(rand() * 27);
      const hour = Math.floor(rand() * 20);
      const s = Date.parse(at(day, hour));
      const hours = rand() < 0.1 ? 24 + Math.floor(rand() * 48) : 1 + Math.floor(rand() * 4);
      EVENTS.push({
        ...base,
        id: `tl-dense-${i}`,
        title: `Dense Event ${i}`,
        description: '',
        location: 'Somewhere',
        start_time: new Date(s).toISOString(),
        end_time: new Date(s + hours * 3_600_000).toISOString(),
        category: ['community', 'music', 'sports', 'education'][i % 4],
      });
    }
    return send({ added: n + 3 });
  }
  // Timezone fixtures (tests/browser/timezone-display.mjs, gap-closure
  // section): events at fixed WALL times in their own zones on fixed days of
  // the current month, so a test can assert the exact day cell and hour row
  // each must land in regardless of the viewer's zone.
  if (path === '/__events/tz') {
    const now = new Date();
    const y = now.getUTCFullYear();
    const mo = now.getUTCMonth();
    const off = (t, tz) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
    };
    const wall = (d, h, m, tz) => {
      const guess = Date.UTC(y, mo, d, h, m);
      const t1 = guess - off(guess, tz);
      return new Date(guess - off(t1, tz)).toISOString();
    };
    const base = { coordinator_id: COORD, status: 'approved', description: '', location: 'Somewhere', category: 'community', __tz: true };
    EVENTS.push(
      { ...base, id: 'tz-chi', title: 'Chicago Six PM', timezone: 'America/Chicago', start_time: wall(15, 18, 0, 'America/Chicago'), end_time: wall(15, 22, 0, 'America/Chicago') },
      { ...base, id: 'tz-tok', title: 'Tokyo Morning', timezone: 'Asia/Tokyo', start_time: wall(16, 8, 30, 'Asia/Tokyo'), end_time: wall(16, 10, 0, 'Asia/Tokyo') },
      { ...base, id: 'tz-phx', title: 'Phoenix Evening', timezone: 'America/Phoenix', start_time: wall(17, 18, 0, 'America/Phoenix'), end_time: wall(17, 20, 0, 'America/Phoenix') },
    );
    return send({ added: 3 });
  }
  if (path === '/__events/tz/reset') {
    for (let i = EVENTS.length - 1; i >= 0; i--) if (EVENTS[i].__tz) EVENTS.splice(i, 1);
    return send([]);
  }
  if (path === '/__events/timeline/reset') {
    for (let i = EVENTS.length - 1; i >= 0; i--) if (EVENTS[i].__timeline) EVENTS.splice(i, 1);
    return send([]);
  }

  // Backs the /submit-event "which community is this for?" picker.
  if (path === '/rest/v1/rpc/get_public_coordinator_list') {
    return send(
      COORDINATORS
        .filter((c) => c.setup_completed_at && !c.is_demo)
        .map((c) => ({ slug: c.slug, company_name: c.company_name, logo_url: c.logo_url })),
    );
  }

  // Backs both the onboarding Address step and the Settings "Change address"
  // dialog's live availability check. Mirrors is_slug_available(): taken by
  // some OTHER coordinator is refused; the caller's own current slug (or
  // anything unused) reads as available.
  if (path === '/rest/v1/rpc/is_slug_available') {
    let b = {};
    try { b = JSON.parse(req.__body || '{}'); } catch {}
    const holder = COORDINATORS.find((c) => c.slug === b._slug);
    const available = !holder || holder.coordinator_id === b._coordinator_id;
    return send(available);
  }

  // Change-address itself is a plain PATCH on coordinator_profiles, not a
  // bespoke RPC -- the generic handler below already applies it to the
  // matching fixture, same as any other profile edit.

  // The admin "delete my calendar" danger zone. Mirrors delete_own_calendar():
  // wrong confirmation is refused, a match "deletes" (just reports success --
  // this mock has no real cascade to verify, that's what the DB suite is for).
  if (path === '/rest/v1/rpc/delete_own_calendar') {
    let b = {};
    try { b = JSON.parse(req.__body || '{}'); } catch {}
    const row = COORDINATORS.find((c) => c.coordinator_id === b._coordinator_id);
    if (!row || row.slug !== b._confirm_slug) {
      res.writeHead(400, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      return res.end(JSON.stringify({ message: 'Confirmation did not match' }));
    }
    return send([{ deleted_slug: row.slug, deleted_events: 0 }]);
  }

  if (path === '/rest/v1/event_submissions' && req.method === 'POST') {
    let body = {};
    try { body = JSON.parse(req.__body || '{}'); } catch {}
    const row = { id: randomUUID(), submitted_at: new Date().toISOString(), reviewed_by: null, reviewed_at: null, notes: null, created_event_id: null, ...body };
    SUBMISSIONS.push(row);
    return send(wantsObject ? row : [row]);
  }
  // The review queue: a coordinator sees their own calendar's submissions, an
  // admin sees all (same split as the real access rules).
  if (path === '/rest/v1/event_submissions') {
    const who = rlsIdentity();
    const id = parseEq(url.search, 'id');
    const status = parseEq(url.search, 'status');
    const coordinator = parseEq(url.search, 'coordinator_id');
    let rows = SUBMISSIONS.filter((r) => who.service || isAdmin(who.sub) || r.coordinator_id === who.sub);
    if (id) rows = rows.filter((r) => r.id === id);
    if (status) rows = rows.filter((r) => r.status === status);
    if (coordinator) rows = rows.filter((r) => r.coordinator_id === coordinator);
    const from = Number(url.searchParams.get('offset') || 0);
    const count = Number(url.searchParams.get('limit') || rows.length);
    rows = rows.slice(from, from + count);
    if (req.method === 'PATCH') {
      let body = {};
      try { body = JSON.parse(req.__body || '{}'); } catch {}
      for (const r of rows) Object.assign(r, body);
    }
    return send(wantsObject ? (rows[0] ?? null) : rows);
  }
  if (path === '/__events') return send(EVENTS);
  if (path === '/__submissions') return send(SUBMISSIONS);
  if (path === '/__submissions/reset') { SUBMISSIONS.length = 0; return send([]); }

  // get_coordinator_slug() returns text (scalar), same wire shape as
  // is_slug_available()'s boolean above -- not wrapped in an array.
  if (path === '/rest/v1/rpc/get_coordinator_slug') {
    let b = {};
    try { b = JSON.parse(req.__body || '{}'); } catch {}
    const row = COORDINATORS.find((c) => c.coordinator_id === b.p_coordinator_id) ?? null;
    return send(row?.slug ?? null);
  }

  if (path === '/rest/v1/rpc/get_campaign_sponsors_for_calendar') {
    let b = {};
    try { b = JSON.parse(req.__body || '{}'); } catch {}
    const p = AD_POLICY[b.p_coordinator_id];
    if (!p) return send([]);
    const eff = effectiveAds(p);
    const rows = [];
    if (p.named) rows.push(POLICY_CAMPAIGNS.calendars);
    if (eff.local) rows.push(POLICY_CAMPAIGNS.geo);
    if (eff.network) rows.push(POLICY_CAMPAIGNS.network);
    return send(rows.map((r) => ({ logo_url: null, link_url: 'https://advertiser.example/', body: null, ...r })));
  }
  if (path.startsWith('/rest/v1/rpc/')) return send([]);

  // Spec 06: getEventOrganizers (event_id=eq.*, embeds organizers(*)) and
  // getPublicPerson's event-lookup (organizer_id=eq.*, embeds events!inner)
  // both hit this table but with different filters, so the query params
  // themselves disambiguate which caller this is.
  if (path === '/rest/v1/event_organizers') {
    const eventId = parseEq(url.search, 'event_id');
    if (eventId) {
      const rows = EVENT_ORGANIZERS
        .filter((r) => r.event_id === eventId)
        .sort((a, b) => a.display_order - b.display_order)
        .map((r) => ({
          display_order: r.display_order,
          role: r.role,
          organizers: ORGANIZERS.find((o) => o.id === r.organizer_id) ?? null,
        }));
      return send(rows);
    }
    const organizerId = parseEq(url.search, 'organizer_id');
    if (organizerId) {
      const nowIso = new Date().toISOString();
      const rows = EVENT_ORGANIZERS
        .filter((r) => r.organizer_id === organizerId)
        .map((r) => ({ role: r.role, events: EVENTS.find((e) => e.id === r.event_id) ?? null }))
        .filter((r) => r.events && r.events.status === 'approved' && (r.events.visibility ?? 'public') === 'public' && r.events.end_time >= nowIso)
        .sort((a, b) => a.events.start_time.localeCompare(b.events.start_time));
      return send(rows);
    }
    return send([]);
  }

  if (path === '/rest/v1/email_sends') {
    const params = new URLSearchParams(url.search);
    const coordinatorId = parseEq(url.search, 'coordinator_id');
    let rows = EMAIL_SENDS.filter((r) => r.coordinator_id === coordinatorId);
    const eventId = parseEq(url.search, 'event_id');
    if (eventId) rows = rows.filter((r) => r.event_id === eventId);
    const type = parseEq(url.search, 'type');
    if (type) rows = rows.filter((r) => r.type === type);
    const status = parseEq(url.search, 'status');
    if (status) rows = rows.filter((r) => r.status === status);
    const searchRaw = params.get('recipient_email'); // ilike.%25needle%25
    const m = searchRaw && /^ilike\.%25(.*)%25$/.exec(searchRaw);
    if (m) {
      const needle = decodeURIComponent(m[1]).toLowerCase();
      rows = rows.filter((r) => r.recipient_email.toLowerCase().includes(needle));
    }
    rows = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
    return send(rows);
  }

  if (path === '/rest/v1/organizers') {
    const id = parseEq(url.search, 'id');
    if (id) {
      const row = ORGANIZERS.find((o) => o.id === id) ?? null;
      return send(wantsObject ? row : row ? [row] : []);
    }
    const coordinatorId = parseEq(url.search, 'coordinator_id');
    if (coordinatorId) {
      const kindFilter = new URLSearchParams(url.search).get('kind');
      const kinds = kindFilter?.startsWith('in.(') ? kindFilter.slice(4, -1).split(',') : null;
      const rows = ORGANIZERS.filter(
        (o) => o.coordinator_id === coordinatorId && (!kinds || kinds.includes(o.kind)),
      );
      return send(rows);
    }
    return send([]);
  }

  // event_details, event_photos, event_locations, venues, profiles: empty is
  // a valid answer for all of them.
  return send(wantsObject ? null : []);
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock supabase on http://127.0.0.1:${PORT}`);
  console.log(`  coordinator slug: riverside (${COORD})`);
  console.log(`  ${EVENTS.filter((e) => e.coordinator_id === COORD).length} events for riverside, 1 for another coordinator`);
});
