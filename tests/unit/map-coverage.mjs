import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const js = ts.transpileModule(readFileSync('src/lib/map-coverage.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022 } }).outputText;
const { hasPin, splitByPin, locationIssue, pinBounds, coverageSummary } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`
);

// A pin is only a pin when both coordinates are real.
assert.equal(hasPin({ latitude: 30.77, longitude: -85.22 }), true);
for (const bad of [{}, { latitude: null, longitude: null }, { latitude: 30.7, longitude: null }, { latitude: 0, longitude: 0 }, { latitude: NaN, longitude: 1 }, { latitude: 95, longitude: 10 }, { latitude: 10, longitude: 200 }]) {
  assert.equal(hasPin(bad), false, `not a pin: ${JSON.stringify(bad)}`);
}
// Events without a pin are kept and listed, never dropped and never given coordinates.
const events = [{ id: 'a', latitude: 30.77, longitude: -85.22 }, { id: 'b', latitude: null, longitude: null }, { id: 'c', latitude: 0, longitude: 0 }];
const { located, unlocated } = splitByPin(events);
assert.deepEqual(located.map((e) => e.id), ['a']);
assert.deepEqual(unlocated.map((e) => e.id), ['b', 'c']);
assert.equal(unlocated[0].latitude, null, 'no coordinates are invented');
// Reasons a coordinator can act on.
assert.equal(locationIssue({ location: null }), 'no_location');
assert.equal(locationIssue({ location: '   ' }), 'no_location');
assert.equal(locationIssue({ location: 'Jackson County, FL' }), 'area_only');
assert.equal(locationIssue({ location: 'Marianna, FL' }), 'area_only');
assert.equal(locationIssue({ location: 'TBA' }), 'area_only');
assert.equal(locationIssue({ location: '2880 Madison St, Marianna, FL 32446' }), 'not_pinned');
assert.equal(locationIssue({ location: 'Citizens Lodge Park' }), 'not_pinned');
assert.equal(locationIssue({ location: null, event_format: 'virtual' }), 'online', 'online events are not a problem');
// The map frames real pins only.
assert.equal(pinBounds([{ latitude: null, longitude: null }]), null);
assert.deepEqual(pinBounds([{ latitude: 30, longitude: -85 }, { latitude: 31, longitude: -86 }, { latitude: null, longitude: null }]), [[30, -86], [31, -85]]);
// Visitors are told how many events the map is not showing.
assert.equal(coverageSummary(0, 0), 'No events match these filters.');
assert.equal(coverageSummary(3, 0), 'All 3 events are on the map.');
assert.equal(coverageSummary(0, 2), 'None of the 2 events have a map location yet.');
assert.equal(coverageSummary(5, 1), '5 of 6 events are on the map. 1 has no map location and is listed below.');
console.log('PASS map coverage rules');
