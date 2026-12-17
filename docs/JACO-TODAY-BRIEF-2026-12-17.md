# Jaco Today tenant brief — what was done (2026-12-17)

EventHub is the platform; Jaco Today (`/c/jaco-today`) is one tenant. Nothing
platform-wide was renamed or restyled: the footer credit, `/tour`, `/about`,
the auth page, `/events` and non-tenant titles are untouched. Every new
capability is a generic, opt-in option on the coordinator branding system.

## Schema (one additive migration)

`drizzle/migrations/0009_calendar_page_layout_areas_featured_domain.sql`,
copied to `supabase/migrations/20261217174500_calendar_page_layout_areas_featured_domain.sql`.

- `coordinator_profiles`: `page_layout` ('classic' default | 'immersive'),
  `hero_tagline` (<= 80 chars), `hero_video_url` (https only),
  `show_newsletter_signup` (default false), `sub_areas text[]` (<= 40).
- `events`: `is_featured` (default false), `sub_area` (<= 60 chars).
- Unique index on `lower(custom_domain)`.
- `get_public_coordinator_profile(p_slug)` returns the five new presentation
  fields (dropped and recreated; grants unchanged: anon, authenticated, service_role).
- New `get_coordinator_slug_by_domain(p_host)` (SECURITY DEFINER, returns only
  the slug of a live calendar; `www.` treated as the same site).
- No RLS policy changed.

## 1. Jaco Today profile (data only)

Name kept as "Jaco Today" / slug `jaco-today` pending Jason's confirmation.
Set: primary `#56633a` (olive), secondary `#a4491f` (clay), tagline "What's
happening in Jackson County", a description, `page_layout = immersive`,
newsletter on, areas = Marianna, Graceville, Cottondale, Sneads, Malone,
Greenwood, Grand Ridge, Alford, Campbellton, Bascom. No logo or header image
yet (awaiting files).

Contrast (WCAG AA, normal text >= 4.5:1): white on olive 6.5:1, white on clay
5.9:1. Text color on any brand color is chosen by `src/lib/contrast.ts`
(`readableTextOn`), and a photo/video hero is darkened 60% so white text passes
over any image. Covered by `tests/unit/contrast.mjs`.

## 2. Opt-in "immersive" page layout

What the existing system already covered: colors, header image, custom CSS.
What it could not: a hero with a script accent line, an organic divider, a
restructured filter bar, a video. Those are now the `immersive` layout
(`src/components/calendar-immersive-hero.tsx`), selectable by any coordinator
under Settings -> Branding -> Page layout. `classic` is the default and renders
exactly as before. The calendar engine (views, recurrence, RSVP/ticketing) and
the embed (`/api/embed/$slug`) are untouched; the embed stays classic.

Video: muted, looping, with a pause button, hidden for visitors who prefer
reduced motion. It is a link field, not an upload.

## 3. Custom domain

Before: `custom_domain` was stored by onboarding and read nowhere — it did not
resolve a request to a calendar. Now: `/` asks `getHostCoordinatorSlug`
(`src/lib/coordinator.functions.ts`), which reads the request host and, when a
live calendar has bound it, redirects to `/c/<slug>`; any other host still goes
to `/events`. Platform hosts (the `PUBLIC_SITE_URL` host, `*.lovable.app`,
localhost) can never be claimed or resolved (`src/lib/custom-domain.ts`,
`tests/unit/custom-domain.mjs`). The field is editable under Settings ->
Branding -> Your own web address.

Still required before DNS is pointed: the domain must be connected to this
project in Lovable (Project settings -> Domains), and Jason must name it.
Limits: the address bar shows `/c/<slug>` after the redirect; canonical/share
links still use the platform origin.

## 5. Areas / neighborhoods

Coordinator-defined list on the profile; events carry one optional `sub_area`
(event create dialog and the manage page's Edit dialog). Filter on `/c/$slug`
via `?area=`: chips on the classic layout, a select in the immersive filter
bar; hidden when a calendar defines no areas. Jaco Today's events whose address
names a listed town were tagged (the 38 listed only as "Jackson County, FL"
stay untagged). Not added to the public Submit Event form or the bulk importer.

## 6. Featured flag

`events.is_featured`, set by the coordinator on the event (create/edit).
Upcoming featured events show in a "Featured" strip (max 3) on that calendar's
page. Independent of sponsor slots/campaigns; nothing is sold. No Jaco Today
event is featured yet.

## 7. Newsletter sign-up

`show_newsletter_signup` puts a "Get weekly event roundups" form at the bottom
of that calendar's page (source recorded as `calendar:<slug>`), and adds a
link under the RSVP button once a visitor is going. On for Jaco Today.

Gap found: the existing sign-up flow never sends a confirmation email
(`subscribeToMarketing` says "In Phase 1b, the confirmation email will be sent
here") and no roundup sender exists. The form therefore shows a "confirm your
subscription" link in place. `/marketing/subscribe` still shows its "Dev
preview" note.

## 4. Event ingestion — feasibility only, nothing built

- Facebook Events: Meta's Event reference limits event access on Pages to
  Facebook Marketing Partners and the Page reference lists no events edge, so
  an ordinary app has no official call that lists a Page's events
  (https://pipefetch.com/guides/facebook-page-events-api, checked 2026-12-02).
- Facebook Page posts (`/{page-id}/feed`): readable when the Page's own admin
  connects it (`pages_read_engagement` + `pages_read_user_content`); reading a
  Page you do not manage needs the Page Public Content Access feature
  (https://developers.facebook.com/docs/graph-api/reference/page/feed/). Access
  to data you do not own requires Meta App Review, and Advanced Access requires
  Business Verification
  (https://developers.facebook.com/documentation/development/permissions).
  Posts are free text and flyer images, so each would also need AI extraction
  into event fields. No API fee was found in these pages; cost was not
  otherwise verified.
- Other feeds: iCal/.ics URLs are already supported by the manual importer;
  a scheduled pull of a feed into the pending submission queue needs no
  third-party approval.

Recommendation: scheduled feed pulls into the moderation queue first; a
"connect your Facebook Page" flow (page admin grants access, posts become
pending submissions) second, after Meta review. Unofficial scraping of
Facebook is not recommended.

## Verified / not verified

Verified in a browser on the dev server: immersive hero, script font, filter
bar, area filter, featured strip, newsletter block, phone width (no sideways
scroll), another calendar unchanged, host -> calendar redirect (with a
temporary test domain, since removed). Unit suites and
`tests/browser/coordinator-page.mjs` pass.

Not verified: the settings and event-editor fields in a signed-in browser, the
RSVP nudge, the video hero (no video supplied), a real custom domain, and the
published site (not republished).
