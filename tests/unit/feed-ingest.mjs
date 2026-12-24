import assert from 'node:assert/strict';
import { planIngest, submissionFromItem, planSummary } from '../../src/lib/feed-ingest.ts';
import { duplicateKey } from '../../src/lib/event-import.ts';
import { isPreviewHost } from '../../src/lib/preview-host.ts';
import { loadFixture, icsUtc } from '../support/fixtures.mjs';
const now = new Date('2027-01-01T12:00:00Z');
const start = '2027-01-04T15:00:00Z', end = '2027-01-04T16:00:00Z';
const pstart = '2027-01-05T18:00:00Z', pend = '2027-01-05T20:00:00Z';
const ics = loadFixture('tests/fixtures/import/community-feed.ics', {
  EXISTING_TITLE:'Farmers Market', EXISTING_START:icsUtc(start), EXISTING_END:icsUtc(end),
  PENDING_TITLE:'Peanut Festival', PENDING_START:icsUtc(pstart), PENDING_END:icsUtc(pend),
}, now);
const plan = planIngest({ icsText:ics, zone:'America/Chicago', now,
  calendarKeys: new Set([duplicateKey('farmers market', start)]),
  reviewKeys: new Set([duplicateKey('Peanut Festival', pstart)]) });
assert.deepEqual(plan.counts, { new:5, on_calendar:1, in_review:1, repeat_in_feed:1, past:1, invalid:1 });
assert.equal(plan.feed.cancelledSkipped, 1, 'cancelled event is not a candidate');
assert.equal(plan.feed.recurringSeries, 1);
assert.equal(plan.items.filter(i=>i.title==='Tuesday Market').length, 3, 'recurrence becomes three review candidates');
const river = plan.items.find(i=>i.title==='Riverwalk Lantern Parade' && i.verdict==='new');
assert.equal(river.start_time, '2027-01-09T00:00:00.000Z', 'feed TZID honoured');
assert.equal(river.location, 'Riverwalk Pavilion, 400 Water St', 'escaped comma unescaped');
assert.equal(river.description, 'Bring a lantern.\nStarts at dusk.', 'multiline description unescaped');
assert.equal(plan.items.find(i=>i.title==='Seed Library Opening').end_time, '2027-01-10T06:00:00.000Z', 'date-only event lasts a day');
const entry = submissionFromItem(river, 'Community Calendar');
assert.equal(entry.status, 'pending', 'ingestion NEVER publishes');
assert.equal(entry.event_data.title, river.title);
assert.deepEqual(entry.event_data.source, {kind:'ical',label:'Community Calendar'});
for(const item of plan.items.filter(i=>i.verdict!=='new')) assert.throws(()=>submissionFromItem(item,'feed'), /Only new/);
// Rechecking after queueing: none of the same events may be sent again.
const reviewKeys = new Set(plan.items.filter(i=>i.verdict==='new'||i.verdict==='in_review').map(i=>duplicateKey(i.title,i.start_time)));
const again = planIngest({icsText:ics,zone:'America/Chicago',now,calendarKeys:new Set([duplicateKey('Farmers Market', start)]),reviewKeys});
assert.equal(again.counts.new, 0);
assert(planSummary(plan).includes('5 new'));
// Preview classification doesn't let the published address or a lookalike through.
for(const host of ['localhost','127.0.0.1','id-preview--abc.lovable.app','id-preview-6--abc.lovable.app','id-preview-deadbeef--abc.lovable.app','preview-2--abc.lovable.app']) assert.equal(isPreviewHost(host),true,host);
for(const host of ['www.dothantoday.com','dothantoday.com','sparkle-calendar-co.lovable.app','id-preview--abc.evil.com','evil.lovable.app','project--abc.lovable.app','id-preview--abc.lovable.app.evil.com']) assert.equal(isPreviewHost(host),false,host);
console.log('PASS feed dry-run duplicate detection, pending-only queue shape, recurrence, timezone and preview-only host rules');
