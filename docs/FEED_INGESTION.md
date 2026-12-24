# iCal feed check — preview only (2026-12-24)

Open `/coordinator/import` while signed in; the preview offers **check another
calendar's feed**, leading to `/coordinator/ingest`. It is not offered on the
published site. Paste iCal text or upload an `.ics` file (up to 1 MB), then press
**Check feed (changes nothing)**.

The dry run compares the parsed events with **your own** calendar and pending
review queue. Each row says one of: New, Already on your calendar, Already
waiting for review, Listed twice in the feed, Already over, Can't be read.
Cancelled events are left out; recurring events are expanded with the existing
import parser, using their TZID or the workspace timezone. Matching uses
case-insensitive title + exact start instant, the same rule as bulk import.

## Safety limit on the actual preview

Preview and published app share a database. Therefore the actual preview's
**Send to review queue** button is disabled, and the server rejects delivery.
The dry run is safe: it reads, but does not insert, update, schedule, publish or
send messages. No real feed URL is fetched; only the file/text you give it is
read. No feed settings are stored and nothing runs on a timer.

The full delivery flow is implemented and tested **only against the isolated
fixture backend**: selected new events become `pending` submissions in the
calendar's existing review queue, with a source label for the reviewer. Each
candidate is rechecked just before delivery. Duplicates, old, cancelled and
invalid events are never queued. Queueing never publishes an event and never
sends an outbound message. A coordinator must review/approve separately.

To permit actual delivery later, provide isolated preview storage or explicitly
permit writes to the shared review queue; then replace the test-only delivery
guard with that approved arrangement. Until then it must stay dry-run-only.

## Evidence

- Pure planning + pending-entry shape: `src/lib/feed-ingest.ts`.
- Authenticated own-calendar reads and guarded delivery:
  `src/lib/feed-ingest.functions.ts`, `src/lib/workspace.server.ts`.
- Preview address classifier: `src/lib/preview-host.ts`. A preview-looking
  name on an unrecognised domain is not a preview; classification never
  authorises a user.
- Screen: `src/routes/_authenticated/coordinator.ingest.tsx`.
- Fixtures: `tests/fixtures/import/community-feed.ics`.
- Unit: `tests/run.sh unit feed-ingest`.
- Browser: `tests/run.sh browser import-ingest` (isolated fixture backend only).

No schema changes, live feed fetching, scheduling, Facebook sign-in, domain
assignment or production data changes are part of this feature.
