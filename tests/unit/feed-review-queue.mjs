// SIMULATED: everything here runs on plain in-memory data. No database,
// storage or network is involved, and no real review queue can be reached.
import assert from 'node:assert/strict';
import { planIngest } from '../../src/lib/feed-ingest.ts';
import {
  applyPractice, chooseForDelivery, clearPractice, emptyPracticeQueue, parsePracticeQueue,
  practiceRecordsFor, practiceSend, IN_PRACTICE_NOTE, SIMULATED_FAILURE,
} from '../../src/lib/feed-review-queue.ts';
import { loadFixture, icsUtc } from '../support/fixtures.mjs';

const now = new Date('2027-01-01T12:00:00Z');
const ics = loadFixture('tests/fixtures/import/community-feed.ics', {
  EXISTING_TITLE: 'Farmers Market', EXISTING_START: icsUtc('2027-01-04T15:00:00Z'), EXISTING_END: icsUtc('2027-01-04T16:00:00Z'),
  PENDING_TITLE: 'Peanut Festival', PENDING_START: icsUtc('2027-01-05T18:00:00Z'), PENDING_END: icsUtc('2027-01-05T20:00:00Z'),
}, now);
const plan = planIngest({ icsText: ics, zone: 'America/Chicago', now });
const fresh = plan.items.filter((i) => i.verdict === 'new');
const notNew = plan.items.filter((i) => i.verdict !== 'new');
assert(fresh.length >= 5 && notNew.length >= 2, 'fixture has new and not-new items');
const A = 'calendar-a', B = 'calendar-b';
const allKeys = plan.items.map((i) => i.key);

// --- pending records ---------------------------------------------------------
let q = emptyPracticeQueue();
let r = practiceSend(q, { tenant: A, plan, keys: allKeys, label: 'Chamber', now });
assert.equal(r.outcome.queued.length, fresh.length, 'every new item is queued');
assert.deepEqual(new Set(r.outcome.skipped), new Set(notNew.map((i) => i.key)), 'past, invalid and repeated items are skipped, not queued');
assert.equal(r.outcome.failed.length, 0);
assert(r.queue.records.every((x) => x.status === 'pending' && x.tenant === A && x.label === 'Chamber'), 'records are pending only');
assert.equal(q.records.length, 0, 'the earlier queue value is not mutated');
q = r.queue;

// --- repeat imports ------------------------------------------------------------
const again = applyPractice(plan, q, A);
assert.equal(again.counts.new, 0, 'a repeat check finds nothing new');
assert.equal(again.counts.in_review, plan.counts.in_review + fresh.length);
assert(again.items.filter((i) => i.notes.includes(IN_PRACTICE_NOTE)).length === fresh.length, 'the reason is stated on each row');
assert.equal(Object.values(again.counts).reduce((a, b) => a + b, 0), plan.items.length, 'counts still add up');
r = practiceSend(q, { tenant: A, plan: again, keys: allKeys, label: 'Chamber', now });
assert.equal(r.outcome.queued.length, 0, 'sending the re-checked plan adds nothing');
// Even a stale plan that still says "new" cannot add a second copy.
r = practiceSend(q, { tenant: A, plan, keys: allKeys, label: 'Chamber', now });
assert.equal(r.outcome.queued.length, 0, 'a stale plan cannot duplicate');
assert.equal(r.queue.records.length, fresh.length);

// --- tenant isolation ------------------------------------------------------------
assert.equal(applyPractice(plan, q, B).counts.new, fresh.length, "another calendar's check is unaffected");
assert.equal(practiceRecordsFor(q, B).length, 0);
r = practiceSend(q, { tenant: B, plan, keys: [fresh[0].key], label: 'Other', now });
assert.equal(r.outcome.queued.length, 1, 'the same event may wait in a different calendar');
assert.equal(practiceRecordsFor(r.queue, A).length, fresh.length, "the first calendar's records are untouched");
assert.equal(practiceRecordsFor(r.queue, B).length, 1);
const cleared = clearPractice(r.queue, B);
assert.equal(practiceRecordsFor(cleared, B).length, 0);
assert.equal(practiceRecordsFor(cleared, A).length, fresh.length, 'clearing one calendar leaves the other');
assert.throws(() => practiceSend(q, { tenant: '', plan, keys: allKeys, label: '' }), /calendar it belongs to/);

// --- failures and recovery ---------------------------------------------------------
let f = practiceSend(emptyPracticeQueue(), { tenant: A, plan, keys: allKeys, label: 'x', now, failKeys: new Set([fresh[1].key]) });
assert.deepEqual(f.outcome.failed, [{ key: fresh[1].key, title: fresh[1].title, reason: SIMULATED_FAILURE }]);
assert.equal(f.outcome.queued.length, fresh.length - 1, 'one failure does not stop the rest');
const afterFail = applyPractice(plan, f.queue, A);
assert.deepEqual(afterFail.items.filter((i) => i.verdict === 'new').map((i) => i.key), [fresh[1].key], 'only the failed item is still new');
f = practiceSend(f.queue, { tenant: A, plan: afterFail, keys: allKeys, label: 'x', now });
assert.deepEqual(f.outcome.queued, [fresh[1].key], 'the retry sends only the failed item');
assert.equal(f.queue.records.length, fresh.length, 'no duplicates after recovery');
assert.equal(new Set(f.queue.records.map((x) => x.id)).size, fresh.length, 'ids stay unique');

// --- saved copy: round trip, damage and tampering -----------------------------------
const saved = JSON.stringify(f.queue);
assert.deepEqual(parsePracticeQueue(saved), { queue: f.queue, recovered: false });
assert.deepEqual(parsePracticeQueue(null), { queue: emptyPracticeQueue(), recovered: false });
for (const bad of ['{not json', '[]', '{"version":2,"records":[]}', '"x"', 'null']) {
  const p = parsePracticeQueue(bad);
  assert.equal(p.queue.records.length, 0, bad);
  assert.equal(p.recovered, true, bad);
}
const damaged = JSON.parse(saved);
damaged.records[0].status = 'approved'; // a practice record can never be anything but pending
damaged.records.push({ ...damaged.records[1] }); // repeated record
damaged.records.push({ id: 'x' });
const rec = parsePracticeQueue(JSON.stringify(damaged));
assert.equal(rec.recovered, true);
assert.equal(rec.queue.records.length, fresh.length - 1, 'bad, repeated and non-pending records are dropped, good ones kept');
assert(rec.queue.records.every((x) => x.status === 'pending'));

// --- the shared chooser ---------------------------------------------------------------
const pick = chooseForDelivery(plan, [fresh[0].key, notNew[0].key, 'no-such-key']);
assert.deepEqual(pick.fresh.map((i) => i.key), [fresh[0].key]);
assert.deepEqual(new Set(pick.skipped), new Set([notNew[0].key, 'no-such-key']));
console.log('PASS (simulated) practice review queue: pending-only records, repeat imports, calendar separation, failure + recovery, damaged saved copy');
