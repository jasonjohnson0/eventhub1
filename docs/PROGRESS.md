# EventHub — Progress / Handoff Log

Running log. **Newest entry first; never delete older entries.** Each entry is a
dated snapshot checked against the code, the shared database and the live site
at that time. Feature-by-feature status lives in `docs/ROADMAP.md`; this file
records where the project stands, what is unproven, and what to do next.
No passwords, keys or tokens belong in this file.

How to add an entry: copy the headings of the latest entry, re-check each claim
(cite a file, query or URL), and mark anything you could not check `UNVERIFIED`.

---



## 2026-12-25 — Remaining blockers, offline-safe parts (preview only)

Scope: existing project code and the local test stand-in only. **Not
published.** No shared database or storage writes, no migration, no permission
change, no outbound message, no external call, nothing installed.
"SIMULATED" below means the local stand-in backend (`tests/support/mock-supabase.mjs`)
or plain in-memory data; "REAL" means the actual preview, read-only.

### 1. Practice review queue for feed checks (DONE, preview; simulated)

- `src/lib/feed-review-queue.ts` (new, pure): a practice queue that is plain
  data kept in the coordinator's browser tab. `practiceSend`, `applyPractice`,
  `clearPractice`, `parsePracticeQueue`, plus `chooseForDelivery`, now shared
  with the guarded server send so both pick items the same way. The file has
  no function that can reach a database, storage or the network.
- `src/routes/_authenticated/coordinator.ingest.tsx`: **Practise sending**,
  "Make the first one fail", a "Practice queue for <calendar>" list
  (Pending (practice)), Clear, and a notice when a saved copy is unreadable.
  `feed-ingest.functions.ts` returns the calendar id so records stay apart.
- The existing real Send control is unchanged: disabled on the preview,
  refused by the server, live only against the stand-in backend.
- Tests, SIMULATED: `tests/unit/feed-review-queue.mjs` PASS (pending-only
  records, repeat imports, stale plan cannot duplicate, two calendars, failure
  then recovery, damaged/tampered saved copy). `tests/browser/feed-practice.py`
  PASS: 6 of 7 become practice records with one simulated failure, retry adds
  only the failed one, repeat check after reload finds 0 new, second calendar
  sees none and clearing it leaves the first, unreadable saved copy reset with
  a notice, zero events/review entries written, 390px.
- NOT checked REAL: the practice screen needs a signed-in coordinator; no
  account was used in the real preview.

### 2. Category compatibility (DONE, preview; migration text offline)

- Finding from migration text: `event_category` is created with 7 values
  (`20260706034150…sql`); `20261010000000_expand_event_categories.sql` adds 10;
  no other file in `supabase/migrations` or `drizzle/migrations` adds any.
  Together they equal the 17 the app shows. The live list was **not re-read**
  in this run; it had 7 values at the 2026-12-24 check.
- `src/lib/category-support.ts` (new): the savable list, one flag
  `CATEGORY_EXPANSION_APPLIED` (false), `categoryProblem()` wording, and a
  recogniser for a database refusal. `src/lib/category-schema.ts`: one
  validator used by create/update event, series, category change, bulk import,
  public submission and REST API v1; MCP create/update check in the handler.
  Filters and searches keep all 17.
- No silent re-filing: approval used to fall through to the database error;
  it now stops before writing and names the category. The reviewer picks a
  category on the card (`submissions.tsx`), the submission itself keeps what
  was sent. Imports: a known-but-unsavable category blocks the row with the
  reason; a banner lists affected rows per category; "Import these events as
  Other" is an explicit choice (default: leave out). CSV near-matches
  ("Concert" → Social) used to be silent and now carry a note on the row.
- Forms (`submit-event.tsx`, `event-modal.tsx`, manage page, import bulk
  select) show the 10 greyed out "— not available yet" via
  `components/category-select-items.tsx`.
- Tests: `tests/unit/category-support.mjs` PASS (OFFLINE, reads the migration
  files). `tests/browser/category-compat.py` (SIMULATED), `rest-api.mjs` and
  `import-ingest.py` updated — results in the regression note below.
  REAL, read-only: `/submit-event?c=jaco-today` shows the note and 10
  unavailable options; no write requests were made.
- After the migration is applied: set the flag to true and update the one
  assertion in the unit test. Nothing else changes.

### 3. Guest submissions and private photos (DONE, preview; storage simulated)

- Upload rule unchanged (signed-in only); no bucket or policy touched.
- `submit-event.tsx`: a guest sees guidance and a "Sign in to add a photo"
  link instead of a file control that can only fail; text-only sending works
  as before. Typed text is kept in the tab (`src/lib/submission-draft.ts`,
  text fields only, never the photo or the spam-trap field), restored after a
  reload or the sign-in detour, cleared after sending. Wrong file type, over
  5 MB and a failed upload each show an inline message and keep the form.
- Tests: `tests/unit/submission-draft.mjs` PASS.
  `tests/browser/guest-submission-photos.py` PASS, SIMULATED: guest guidance,
  draft restore, text-only pending submission with no upload attempt,
  anonymous upload refused by the stand-in, failed upload then retry, pending
  photo 404 for a guest and for an unrelated signed-in user, public-style
  storage address refused, another calendar's reviewer cannot see the
  submission, own reviewer gets a signed preview, photo served only after a
  fixture approval, missing file shows the fallback note, 390px.
  The stand-in gained an in-memory upload endpoint with the same rule; no file
  is written anywhere.
- REAL, read-only: guest guidance renders on `/submit-event?c=jaco-today`.
- Still UNVERIFIED against real storage: signed redirect and reviewer preview
  (no real uploaded photo exists; creating one is a shared-storage write).

### 4. Reconciled

`roadmap.md`, `docs/ROADMAP.md` (feed, category and new guest-photo rows),
`docs/FEED_INGESTION.md` (practice section), `AGENTS.md` (category rule).

### Regression

- Unit: all 22 `tests/unit/*.mjs` PASS (19 earlier + feed-review-queue,
  category-support, submission-draft).
- Browser, new suites run alone: feed-practice PASS, guest-submission-photos
  PASS. Full browser pass (all 35 suites, fresh fixtures per suite, 7m22s):
  34 PASS, 1 FAIL — `timezone-display`. Cause: two of its checks assumed
  daylight time ("1:00 PM CDT", searching "CDT"); in December Chicago is on
  CST and the app's "12:00 PM CST" is correct. No app code involved; the
  suite was not part of the earlier 13-suite pass. Checks made season-aware;
  rerun alone: PASS. So every suite has passed on current code, though not
  in one single uninterrupted run.
- Independent code review of this entry's changes: 0 critical, 0 high.
- Build check: OK after the last source change.

### Remaining dependencies (unchanged unless noted)

1. Real feed delivery — isolated preview data, or permission to write the
   shared review queue. The practice queue does not replace this.
2. Category expansion — permission for a database change; then flip the flag.
3. Guest photo uploads — an access decision for the photo bucket.
4. Real private-storage check — a real uploaded photo.
5. Email sender setup, scheduled jobs, live payments, publishing — outside
   this run's scope. Jaco Today domain, logo and header media — Jason.

---

## 2026-12-24 — Final regression completion

The pending isolated regression pass completed successfully (exit 0, 8m39s).
All 19 unit suites and all 13 selected browser suites passed: tenant-calendars,
map-coverage, event-photos, coordinator-page, event-detail, embed-endpoint,
submit-event, private-events, private-event-access, url-hygiene, feed-ad-policy,
import-ingest and seo-embed. This closes the earlier pending test result.

Evidence: final run log
`/tmp/exec-logs/bgexec_1ndmzese7z8zr9efg0hf1bp10s.log` (temporary sandbox
artifact); retained tests in `tests/unit/` and `tests/browser/`. The final run
used fresh fixture data between suites. Import Update/Skip, unticking, pending
feed review, privacy, tenant separation and script-free embeds all passed.

No application changes, publishing or production writes in this completion
step. Preview remains unpublished; real feed delivery remains disabled on the
shared backend. The blockers and next item below are unchanged.

---

## 2026-12-24 (evening) — Autonomous build run, preview only

Scope: code and tests only, in the unpublished preview. **Not published.** No
database changes, no data writes, no outbound messages, no moderation
decisions (preview and live share one database, so every item below was built
to need no schema change). Tests run against the stand-in backend in
`tests/support/mock-supabase.mjs`; preview checks were read-only.
Items are logged in the order they were finished.

### Item 1 — Event photos reach visitors (DONE, preview)

- Finding: no event in the shared database has a cover image yet (0 of the
  `event_details` rows; the 3 gallery photos are outside https links), and the
  `event-photos` bucket holds 0 files. The fault was structural: uploads go to
  a private bucket but the stored address is the public-style one, which a
  private bucket refuses.
- Fix without opening the bucket: `src/routes/api/public/event-photo.$.ts`
  answers only for a photo attached (cover or gallery) to an event that is
  approved and not private, then redirects to a one-hour signed address.
  Draft, removed, private and pending-submission photos answer 404, same as a
  missing file. `src/lib/event-image.ts` rewrites stored addresses to that
  route and rejects anything that is not https.
- `src/components/event-image.tsx`: one image component with a fallback when
  the address is unusable or the image fails, so no broken-image icons. Used
  on network cards (`event-card-public.tsx`), the calendar feed
  (`social-feed.tsx`), photo view (`views/PhotoView.tsx`), featured strip
  (`c.$slug.tsx`), event page cover + gallery (`events.$id.tsx`), venue widget,
  manage page and gallery manager. Alt text is the coordinator's own
  description when present, otherwise the event title.
- Share cards and the script-free embed get an absolute address
  (`event-meta.functions.ts`, `api/embed.$slug.ts`).
- Reviewers can now preview a submitted image before approval
  (`submissions.functions.ts` signs it only for rows the reviewer's own access
  already returned); the submit form previews the picked file locally.
- Tests: `tests/unit/event-image.mjs` PASS; `tests/browser/event-photos.mjs`
  PASS (who can load a photo, feed, photo view, `/events`, event
  page, share image, 390px, embed). Regression: `coordinator-page`,
  `event-detail`, `embed-endpoint`, `submit-event` PASS.
- Preview: `/events`, `/c/jaco-today`, any `/events/<id>`. With no uploaded
  photos in the data, cards show their fallback artwork; `/api/public/event-photo/x.png` → 404.
- Remaining: (a) a visitor who is **not signed in** still cannot attach an
  image on Submit Event — the bucket only accepts uploads from signed-in
  users, and widening that is an access-control change for Jason to decide.
  (b) UNVERIFIED against real storage: the signed redirect has only run
  against the stand-in backend because no real uploaded photo exists.
- Test-only change: the loopback exception in `src/server.ts` now also covers
  images (development test mode only; production policy unchanged).

### Item 2 — Maps and missing coordinates (DONE, preview)

- `src/lib/map-coverage.ts`: what counts as a pin (0,0 and out-of-range are
  not), a plain reason for each event without one (no location / area only /
  address not placed / online), and the summary sentence.
- Public map (`/events?view=map`): pins only for real coordinates; a summary
  line ("1 of 6 events are on the map…"); events without coordinates listed
  under the map (`src/components/unlocated-events.tsx`); when nothing has a pin
  the map is replaced by a message. The hardcoded Jacksonville default centre
  is gone — the map frames the pins it has (`map-canvas.tsx`).
- Coordinator diagnostics on the signed-in `/map` page
  (`src/components/map-coverage-panel.tsx`, `map-coverage.functions.ts`): "N of
  M upcoming events have a map pin", each missing event with its reason and a
  link to manage it. "Check address" shows the closest match; a pin is saved
  only when the coordinator presses "Save this pin". Nothing is looked up or
  written by opening the page. **No backfill was run; the 81 unpinned events
  are unchanged.**
- Tests: `tests/unit/map-coverage.mjs` PASS; `tests/browser/map-coverage.mjs`
  PASS (visitor + coordinator, incl. "checking alone saves nothing" and "no
  match → no pin"). Regression: `url-hygiene`, `coordinator-page` PASS.
- Preview: `/events?view=map` (checked: "1 of 6 events are on the map. 5 have
  no map location and are listed below."), `/map` (signed in — UNVERIFIED in
  preview with a real account; covered by the mock-backend test).
- Test-only hook: `GEOCODER_URL` lets the test runner point the address lookup
  at a local stand-in; unset everywhere else.


### Item 3 — Tenant browsing, submission, filters and branding (DONE, preview)

- `submit-event.tsx`: area picker uses only the chosen calendar's own area
  list; a calendar with no areas shows no picker. `submissions.server.ts` /
  `submissions.functions.ts` validate the area against that calendar, store it
  in the existing submission JSON, and carry it onto the approved event.
- Fixed an actual cross-tenant fault in `approveSubmission`: it used the
  reviewer's account as the new event's calendar. Now it uses the calendar the
  submission was sent to. **Only fixture approvals were exercised. No real
  submissions were reviewed.**
- `tests/browser/tenant-calendars.mjs` PASS: opt-in immersive look and colours,
  another calendar unchanged, per-calendar event scoping across views, area +
  text filters, invalid areas, featured not sponsored, mobile layout,
  submission routing + pending state, area carried through approval by an
  admin who owns another calendar. No domain was assigned.
- Preview read-only: `/c/jaco-today?view=list&area=Marianna` renders its own
  header + filter; `/submit-event?c=jaco-today` offers 10 areas plus "not sure";
  `/c/dothan-weekend` has no immersive header. Regression: `submit-event`,
  `coordinator-page`, `feed-ad-policy`, `admin-moderation` PASS.
- Known blocker confirmed (not changed): the live database's category enum
  still accepts only the original seven values, while code offers 17
  (`categories.ts`; manual migration `20261010000000_expand_event_categories.sql`
  exists but the live enum has no `music`, etc.). Saving those newer categories
  can fail until that separate schema change is permitted. No migration was run.

### Item 4 — Import and moderation fixture regressions (DONE, preview)

- Kept fixtures in `tests/fixtures/import/events.csv` and
  `community-feed.ics`, with a date-token loader (`tests/support/fixtures.mjs`).
- `tests/unit/event-import.mjs` PASS: auto mapping, quoted fields, workspace
  timezone, flexible dates, missing end, row errors, duplicate keys, 500 cap.
- `tests/browser/import-ingest.py` PASS (Python Chromium, isolated test
  backend): CSV → mapping → validation → saves 3 drafts from a 6-row fixture,
  skips the in-file repeat and 2 invalid rows; re-import creates no events.
  Moderation round-trip is covered by `tenant-calendars` above.
- Fixed server validation: reversed start/end is rejected by the import
  request validator. Duplicate lookups now page by the number actually
  returned and use a stable id tie-breaker (`event-import.functions.ts`).
- The mock backend now supports array inserts, ranges and draft duplicate
  lookups — older tests didn't exercise an actual batch insert at all.
- Preview: `/coordinator/import` (signed in); real saving NOT exercised,
  because this run permits no writes to the shared live database.

### Item 5 — iCal → review workflow, dry-run only (DONE with safety limit)

- `/coordinator/ingest`: upload or paste .ics text, check each candidate, see
  why it is new / on calendar / already in review / repeated / old / invalid;
  cancelled listings are left out; recurrence and TZID reused from the
  existing parser. Nothing runs on a timer, and nothing fetches a real feed.
- Pure planner: `src/lib/feed-ingest.ts`; authenticated operations:
  `feed-ingest.functions.ts`; own-calendar lookup: `workspace.server.ts`;
  preview-address classifier: `preview-host.ts`. Link on Import appears only
  in preview. Published addresses cannot use either operation.
- **Actual preview is dry-run-only.** Sending into the review queue is
  disabled in the preview UI and rejected server-side unless running against
  the isolated fixture backend. Preview shares the live queue: enabling a
  real send would violate Jason's no-production-writes constraint. Fixtures
  exercise selection → pending queue → repeat check; nothing is published.
- `tests/unit/feed-ingest.mjs` PASS: matching calendar and pending entries,
  in-feed duplicates, past/cancelled/invalid, TZID, recurrence, pending-only
  payload, repeat run, preview vs published/lookalike hosts.
  `tests/browser/import-ingest.py` PASS: dry run writes nothing; selected 4
  items queue as pending in fixtures only; repeat check recognises them;
  no published events; 390px no overflow.
- To enable real delivery later: supply an isolated preview database or
  explicitly permit writes to the shared review queue. Live scheduling,
  public feed URL fetching and Facebook connection remain unbuilt/blocked.



### Item 6 — Safe backlog: photos, SEO, embeds and launch truth (DONE, preview)

- Gallery-only events now supply their first gallery photo to cards, the
  public detail-page cover and share metadata (`queries/events.ts`,
  `events.$id.tsx`, `event-meta.functions.ts`); before, all cards had no image
  because there were no `event_details` covers. Checked a real preview event:
  `/events/41bb5abc-a663-477e-9c43-7c61e13192bf` (Jackson County Sprint
  Triathlon) now has a **loaded** gallery photo as its cover, with the caption
  as alt text and a share image. No event/photo records were changed.
- Tightened photo reference matching to this project's exact storage address.
  Newer metadata code explicitly excludes private/unlisted events and adds
  `noindex` when no public metadata exists; share images include Twitter.
- `tests/browser/seo-embed.py` PASS: sitemap parses, both fixture calendars
  listed, unlisted/private tooling absent, no invented lastmod; robots points
  to sitemap; all five embed views stay script-free and tenant-scoped; no-JS
  hostile host still displays cards and real links; 390px no sideways scroll.
- WordPress: `test-wp-plugin.php` PASS (24 checks) against the fixture app,
  using local PHP. No plugin code or downloadable archive changed.
- Unit suite: all 19 `tests/unit/*.mjs` PASS. Existing privacy regressions
  `private-events` and `private-event-access` PASS; photo/event/embed regressions
  PASS after the gallery fallback.
- `docs/ROADMAP.md`: added a preview checkpoint rather than rewriting the
  historical September entries. `docs/DEPLOY_VERCEL.md` now marked historical;
  the retired configuration was preserved. Feed run instructions:
  `docs/FEED_INGESTION.md`.
- A combined regression pass initially failed because I inadvertently ran a
  second fixture-writing suite against the same stand-in backend concurrently.
  Evidence: `submit-event` saw the feed test's Pending Picnic row, and the
  second import saw drafts from the first import. No app failure or live data
  was involved. The runner now restarts the fixture backend between suites
  (`tests/run.sh`); no overlapping fixture-writing suites are used in the final
  pass. `import-ingest` passed alone, including Update existing + unticking.
- Independent code review: **0 critical, 0 high** findings. No production
  policy was widened. No database migration, scheduling, moderation decision,
  payment, outbound message, domain assignment or publication in this run.

### Remaining safe-queue blockers / next checkpoint

1. Real feed delivery: needs isolated preview data or explicit permission to
   write the shared live review queue. Actual preview remains dry-run-only.
2. New categories: requires the existing enum expansion migration; blocked by
   no-database-writes scope. Do not silently substitute category values.
3. Anonymous image uploads: existing signed-in-only upload policy blocks
   them; needs an access-control decision. No bucket/policy changes made.
4. Private-storage end-to-end check: no uploaded event photos exist in shared
   storage; creating one is prohibited here. Guarded delivery tested in fixtures.
5. Sender domain/email configuration, scheduled ingestion/reminders, live
   payment tests and publishing are deliberately skipped. Logo/header media
   and any Jaco Today domain wait on Jason; no stand-ins or domains assigned.
6. Existing broader backlog (two-way sync, general outbound webhooks, SMS,
   guest checkout, payouts) is outside the safe queue for this run. Newsletter
   confirmation/roundup delivery cannot be completed without outbound setup.


---

## 2026-12-24 — Handoff snapshot (documentation only)

Scope: compared `docs/ROADMAP.md`, `roadmap.md` and
`docs/JACO-TODAY-BRIEF-2026-12-17.md` with the code at commit `a2803cb`, the
shared Lovable Cloud database (read-only queries) and `https://www.dothantoday.com`.
No code, schema, data or publish changes were made in this pass.

### Deployment status

| Thing | Status | Evidence |
|---|---|---|
| Live site | Up at `https://www.dothantoday.com` (apex redirects to www). Last publish: 2026-10-25. | `/c/jaco-today`, `/advertise`, `/robots.txt`, `/sitemap.xml` all HTTP 200 on 2026-12-24 |
| Code since last publish | **Not published.** Commits `80f9cc4` (sponsor pricing lookup) and `a2803cb` (immersive layout, areas, featured, newsletter block, domain landing) are preview-only. | Live `/c/jaco-today` HTML has no script-font hero and no newsletter block; the dev server has both |
| Database | One instance serves preview and live, so every migration through `0009` and the Jaco Today profile data are **already live** even though the matching code is not. | `drizzle/migrations/0000`–`0009`; profile query: `jaco-today` = `immersive` |
| Risk from that gap | Live code still reads `sponsor_pricing` directly, which was restricted to admins on 2026-12-17. Whether `/advertise` prices and sponsor sign-up still work on the live site is **UNVERIFIED** (page returns 200; prices load client-side). Publishing closes the gap. | `supabase/migrations/20261217153500_restrict_sponsor_pricing_rls.sql`, `src/lib/sponsor-campaigns.functions.ts` (`loadPricing`) |
| Separate production database | If one exists outside this project, 61 files in `supabase/migrations/` must be applied by hand (newest two are dated 2026-12-17). Whether such a database exists is **UNVERIFIED**. | `supabase/migrations/` |
| Hosting leftovers | `vercel.json` and `docs/DEPLOY_VERCEL.md` describe a retired Vercel deployment. | `.lovable/CLAUDE-HANDOFF.md` §0 says Vercel is retired |

### Completed (code present and exercised)

- **Tenant separation.** No source file branches on a calendar slug (`rg "jaco|dothan-weekend" src` → no matches). Tenant looks are opt-in profile fields read through `get_public_coordinator_profile`. `AGENTS.md` records both rules. Another calendar was checked unchanged after the Jaco work (`tests/browser/coordinator-page.mjs` passes).
- **Jaco Today calendar.** Slug `jaco-today`, name confirmed by Jason. Olive `#56633a` / clay `#a4491f` (white text 6.5:1 and 5.9:1), tagline, description, 10 towns as areas, immersive layout, newsletter block on. 53 approved events; 14 carry a town tag. `src/lib/contrast.ts`, `tests/unit/contrast.mjs`.
- **Opt-in immersive layout, areas, featured strip, newsletter block.** `src/components/calendar-immersive-hero.tsx`, `src/components/newsletter-signup.tsx`, `src/routes/c.$slug.tsx`, `src/components/branding-settings.tsx`, `src/components/event-modal.tsx`. Browser-checked on the dev server (desktop and 390px).
- **Sponsorship campaigns** (event / calendars / network / area) with Local and Network-wide calendar settings. `src/lib/sponsor-campaigns.functions.ts`, `drizzle/migrations/0001`–`0002`, `tests/browser/feed-ad-policy.mjs`.
- **Social feed + script-free embed feed.** `src/components/social-feed.tsx`, `src/routes/api/embed.$slug.ts`, `docs/SOCIAL_FEED.md`.
- **Bulk import (CSV / iCal).** `src/lib/event-import.ts`, `src/routes/_authenticated/coordinator.import.tsx`, `docs/IMPORT_EVENTS.md`. CSV preview exercised only (see Unverified).
- **Location search** without PostGIS (plain distance over stored coordinates), server-side ZIP lookup. `src/lib/geocode.functions.ts`, `supabase/migrations/20261025122500_remove_postgis_use_plain_distance.sql`.
- **Security fixes.** Open `spatial_ref_sys` removed, event-photo reads owner-only, sponsor pricing table admin-only with a public four-tier lookup.
- **SEO basics.** `src/routes/sitemap[.]xml.ts` (static pages, live calendars, upcoming events), `src/routes/robots[.]txt.ts`, canonical on `/c/$slug` and `/events/$id`, per-calendar title `"<name> — Events"`.
- **Embed + WordPress plugin.** `/api/embed/jaco-today` returns 200; shortcode `[eventhub_calendar slug="jaco-today"]`; `wordpress-plugin/`, `public/downloads/eventhub-calendar.zip`.

### Partial

| Area | What exists | What is missing |
|---|---|---|
| Custom domains | `/` resolves a bound host to its calendar (`getHostCoordinatorSlug` in `src/lib/coordinator.functions.ts`, `src/routes/index.tsx`, `src/lib/custom-domain.ts`, unit-tested). Proven only with a stand-in host header. | No calendar has a domain bound (all `custom_domain` empty). The address bar shows `/c/<slug>` after landing; canonical, share links, sitemap and emails still use the platform address. Not live until published. |
| Dothan vs Jaco addresses | dothantoday.com is the only public address and is the platform home (`/` → `/events`). `DEFAULT_COORDINATOR_SLUG` locks public submissions to one calendar. | Jaco Today has no address of its own; Jason has not named one. Submissions on the shared address go to the default calendar, not Jaco Today. |
| Jaco Today branding | Colours, tagline, layout. | No logo, no hero photo or video (profile has none). |
| Newsletter | Sign-up form per calendar, post-RSVP link, consent stored in `marketing_consent` (0 rows). | No confirmation email (`src/lib/marketing.functions.ts:54` still says it will be added); no roundup sender anywhere; `/marketing/subscribe` still shows a "Dev preview" note. |
| Email | Mailer, templates, send log, reminder endpoint exist (`src/lib/platform-mailer.server.ts`, `src/routes/api/cron.email-reminders.ts`). | `platform_config.email_configured` is **false**, so invitations, announcements and reminders do not send. The reminder schedule is defined only in the retired `vercel.json`; nothing schedules it on the current host. Sign-in emails use the default shared sender and a reset did not reach an omegatechllc.com inbox on 2026-11-07; no sender domain is set up. |
| Areas | Tag on events, filter on the calendar page. | Not on the public Submit Event form or the bulk importer; 39 Jaco events untagged. |
| Featured | Flag + strip (max 3). | No event is featured on any calendar. |
| Map pins | Five Marianna events pinned by hand. | 81 approved events have no map pin, so they are absent from "near me" results. Approval now looks up an address, but imported/scraped events were not backfilled. |
| Ticketing vs subscriptions | Two separate money flows on one webhook: ticket purchases (`src/lib/monetization.functions.ts`) and coordinator plans (`src/lib/annual-plan.functions.ts`), plus sponsor campaigns (`src/routes/api/stripe.webhook.ts`). A payment key is stored. | 0 sponsor campaigns exist. No end-to-end payment of any of the three kinds has been run in this project (see Unverified). Stale placeholders remain: "Sponsorship checkout ships in Phase 1b" (`src/routes/_authenticated/calendar.tsx:445`), "Share would open … wiring in Phase 1b" (`events.$id.manage.tsx:458`), "Top-sponsor rankings appear once payments start flowing" (`admin.sponsorship.tsx:63`). |
| `docs/ROADMAP.md` | Accurate for what it lists. | "Last verified 2026-09-27". No rows for sponsorship campaigns, social feed ad settings, bulk import, location search changes, immersive layout, areas, featured, domain landing. Still cites Vercel Cron for reminders and says reminders "actually email now", which is not true while email is unconfigured. |
| Event photos | Bucket is private with owner-only reads. | Public pages build public links to those photos, so uploaded photos do not show to visitors. |

### Incomplete (not built)

- Automated event ingestion of any kind (scheduled feed pulls, Facebook). The Jaco events were a one-time manual copy on 2026-12-17 with no refresh.
- Newsletter confirmation email and weekly roundup.
- A tenant's own address as the canonical one (links, sitemap, emails per tenant).
- Embed support for the immersive layout, areas and featured strip (`src/routes/api/embed.$slug.ts` has none; embed stays classic by design).
- Everything under "Not built" in `docs/ROADMAP.md` (two-way calendar sync, outbound webhooks, SMS, promo codes, guest checkout, per-coordinator payouts).

### Proposed (discussed, not started)

1. Scheduled pulls of calendar feeds into the pending review queue (no third-party approval needed).
2. "Connect your Facebook Page" for a Page's own admin, posts becoming pending submissions — needs Meta app review and business verification; cost unconfirmed. Signing in to Facebook with Jason's own login was declined.
3. A sender domain for sign-in and platform email.
4. Tagging the 39 Jaco events listed only as "Jackson County, FL".

### Unverified

- Live `/advertise` prices and sponsor sign-up since the 2026-12-17 pricing restriction (see Deployment).
- Signed-in screens for the new settings: Page layout, domain and area cards, the area/featured fields in the event editor, the post-RSVP newsletter link, the video hero.
- Bulk import: saving rows and both iCal paths in the app.
- Real payments: ticket purchase, coordinator plan, sponsor campaign; real sponsor impressions/clicks (tests use a mock backend).
- Visitor location detection on the live host.
- Database test suites (`tests/db/*.py`, incl. `calendar-ad-flags.py`) — never run here; the local database helper will not start in this environment.
- Full browser suite in one run (exceeded its time limit on 2026-10-25; individual suites pass).
- Local Database Reconstruction Kit (five SQL files in the user's Files) — never executed against a real server.
- Deep security scan — not run. One known open finding: public read of the ZIP code list (left as is by request).
- Two approximate map pins (Carpenters Table, Lafayette Landing).
- Apple sign-in — button exists in `src/routes/auth.tsx`; provider setup not checked.

### Blockers (need Jason)

1. Go-ahead to publish (clears the code/database gap above).
2. The web address for Jaco Today, then connecting it in project settings.
3. Jaco Today logo and hero photo or video.
4. Decision on email: set up a sender domain and turn platform email on.
5. 38 pending submissions awaiting review.
6. Whether a separate production database exists that needs the migrations.

### Next steps, in priority order

1. Publish, then re-check `/advertise`, sponsor sign-up and `/c/jaco-today` on the live site.
2. Set up email sending (sender domain, platform email on, a schedule for reminders on the current host) and confirm a password reset arrives.
3. Bind the Jaco Today address once named; decide whether it should also be the canonical/share address.
4. Sign in and walk through the unverified settings and event-editor fields; add logo and hero media.
5. Fix public display of event photos.
6. Backfill map pins and area tags for imported events; add the area field to Submit Event and the importer.
7. Newsletter confirmation email, then the roundup.
8. Scheduled feed pulls into the review queue.
9. Run one real payment of each kind in test mode; run the deep security scan.
10. Bring `docs/ROADMAP.md` up to date; remove the Vercel leftovers and stale "Phase 1b" placeholders.

### Test status

- Unit: `tests/unit/*.mjs` (15 files) — `contrast` and `custom-domain` passed 2026-12-17.
- Browser (mock backend): `tests/browser/*.mjs` (27 files) — `coordinator-page` passed 2026-12-17, `feed-ad-policy` passed when written; others last run 2026-10-25 with mixed filtered results, later fixed for the dashboard.
- Database: `tests/db/*.py` (19 files) — not run.

### Reference documents

`docs/ROADMAP.md`, `docs/JACO-TODAY-BRIEF-2026-12-17.md`, `docs/DEFICIENCY-FOLLOWUP-2026-10-25.md`, `docs/SOCIAL_FEED.md`, `docs/IMPORT_EVENTS.md`, `docs/EMBED_ARCHITECTURE.md`, `.lovable/CLAUDE-HANDOFF.md`, `roadmap.md`, `AGENTS.md`.
