import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync('src/lib/custom-domain.ts', 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022 } }).outputText;
const { parseCustomDomain, isPlatformHost, normalizeHost, cleanAreaList } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`
);
const PLATFORM = 'https://www.dothantoday.com';

assert.equal(parseCustomDomain('https://WWW.JacoToday.com/events', PLATFORM), 'www.jacotoday.com', 'typed URL becomes a bare host');
assert.equal(parseCustomDomain('', PLATFORM), null, 'empty clears the domain');
assert.throws(() => parseCustomDomain('not a domain', PLATFORM), /domain like/, 'junk is rejected');
// A calendar may never claim the platform's own address or its hosting.
assert.throws(() => parseCustomDomain('dothantoday.com', PLATFORM), /platform/, 'platform apex is rejected');
assert.throws(() => parseCustomDomain('www.dothantoday.com', PLATFORM), /platform/, 'platform www is rejected');
assert.throws(() => parseCustomDomain('sparkle-calendar-co.lovable.app', PLATFORM), /platform/, 'hosting address is rejected');
assert.equal(isPlatformHost('localhost:8080', PLATFORM), true, 'localhost is a platform host');
assert.equal(isPlatformHost('jacotoday.com', PLATFORM), false, 'another domain is not a platform host');
assert.equal(normalizeHost('Example.com:443'), 'example.com', 'port is dropped');
assert.deepEqual(cleanAreaList([' Marianna ', 'marianna', '', 'Graceville']), ['Marianna', 'Graceville'], 'areas are trimmed and de-duplicated');
console.log('PASS custom-domain and area-list rules');
