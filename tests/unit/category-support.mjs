// OFFLINE: compares the app's category lists with the text of the migration
// files in this repository. It does not ask any database which migrations
// have been applied.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATEGORIES, categoryLabel } from '../../src/lib/categories.ts';
import {
  BASE_CATEGORIES, EXPANSION_CATEGORIES, CATEGORY_EXPANSION_APPLIED, categoryProblem, enumValuesAdded, enumValuesCreated,
  isCategoryRefusal, isSavableCategory, savableCategories,
} from '../../src/lib/category-support.ts';
import { savableCategory } from '../../src/lib/category-schema.ts';
import { normalizeCategory, parseCsv, guessMapping, rowsFromCsv } from '../../src/lib/event-import.ts';

const created = enumValuesCreated(readFileSync('supabase/migrations/20260706034150_42511ba3-2d34-434d-ad4a-94bdade710c4.sql', 'utf8'), 'event_category');
const added = enumValuesAdded(readFileSync('supabase/migrations/20261010000000_expand_event_categories.sql', 'utf8'), 'event_category');
assert.deepEqual([...created].sort(), [...BASE_CATEGORIES].sort(), 'the seven original values match the migration that created the list');
assert.deepEqual([...added].sort(), [...EXPANSION_CATEGORIES].sort(), 'the ten newer values match the expansion migration');
assert.deepEqual([...created, ...added].sort(), [...CATEGORIES].sort(), 'together they are exactly the choices the app shows');
assert.equal(new Set([...created, ...added]).size, 17);
// No other migration file changes this list, so the two above are the whole story.
import { readdirSync } from 'node:fs';
for (const dir of ['supabase/migrations', 'drizzle/migrations']) {
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql'))) {
    const sql = readFileSync(`${dir}/${f}`, 'utf8');
    if (f.startsWith('20261010000000_')) continue;
    assert.deepEqual(enumValuesAdded(sql, 'event_category'), [], `${dir}/${f} adds category values the app does not know about`);
  }
}

assert.equal(CATEGORY_EXPANSION_APPLIED, false, 'flip only once the expansion migration has been applied; then update this test');
assert.deepEqual(savableCategories(), BASE_CATEGORIES);
assert.deepEqual(savableCategories(true), CATEGORIES, 'after the expansion every category is savable');
for (const c of BASE_CATEGORIES) { assert.equal(isSavableCategory(c), true, c); assert.equal(categoryProblem(c), null, c); }
for (const c of EXPANSION_CATEGORIES) {
  assert.equal(isSavableCategory(c), false, c);
  const msg = categoryProblem(c);
  assert(msg.includes(categoryLabel(c)) && msg.includes("can't be saved yet") && msg.includes('Sports'), msg);
  assert.equal(categoryProblem(c, true), null, 'no problem once expanded');
  assert.equal(savableCategory.safeParse(c).success, false, `${c} is refused by every save path`);
  assert.equal(savableCategory.safeParse(c).error.issues[0].message, msg, 'the refusal says why');
}
assert(/not a category/.test(categoryProblem('picnics')));
assert(/not a category/.test(categoryProblem(null)));
assert.equal(savableCategory.safeParse('picnics').success, false);
assert.equal(savableCategory.default('other').parse(undefined), 'other', 'a missing category is still Other, as before');
assert.equal(isCategoryRefusal('invalid input value for enum event_category: "music"'), true);
assert.equal(isCategoryRefusal('invalid input value for enum public.event_category: "music"'), true);
assert.equal(isCategoryRefusal('new row violates row-level security policy'), false);

// Imports never change a category without saying so.
assert.deepEqual(normalizeCategory('Music'), { value: 'music', unknown: false, matchedFrom: null }, 'a known category is kept as written, even if it cannot be saved yet');
assert.deepEqual(normalizeCategory('Concert'), { value: 'social', unknown: false, matchedFrom: 'Concert' });
assert.deepEqual(normalizeCategory('Money Stuff'), { value: 'other', unknown: true, matchedFrom: null });
const table = parseCsv('Title,Start,Category\nA,2027-03-01 10:00,music\nB,2027-03-02 10:00,Concert\nC,2027-03-03 10:00,Money Stuff\nD,2027-03-04 10:00,workshop\n');
const { rows } = rowsFromCsv(table, guessMapping(table[0]), 'America/Chicago');
assert.equal(rows[0].category, 'music'); assert(categoryProblem(rows[0].category), 'the row is reported, not re-filed');
assert(rows[1].warnings.some((w) => /"Concert" read as social/.test(w)), 'a near-match is stated on the row');
assert(rows[2].warnings.some((w) => /Unknown category "Money Stuff"/.test(w)), 'an unknown category is stated on the row');
assert.deepEqual(rows[3].warnings.filter((w) => /ategory/.test(w)), [], 'an exact, savable category needs no note');
console.log('PASS (offline, migration text) category lists match the migrations; unsupported saves refused with a reason; imports state every category change');
