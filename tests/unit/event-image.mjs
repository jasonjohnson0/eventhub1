import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync('src/lib/event-image.ts', 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022 } }).outputText;
const { resolveEventImage, eventPhotoPath, isSafePhotoPath, eventImageAlt } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`
);
const STORE = 'https://abc.supabase.co/storage/v1/object';

// Uploaded photos are served through the app, never from the private bucket's public-style address.
assert.equal(resolveEventImage(`${STORE}/public/event-photos/submissions/a-1.jpg`), '/api/public/event-photo/submissions/a-1.jpg');
assert.equal(resolveEventImage(`${STORE}/sign/event-photos/u/b.png?token=abc`), '/api/public/event-photo/u/b.png', 'a stale signed address is rewritten too');
assert.equal(resolveEventImage(`${STORE}/public/event-photos/a.webp`, 'https://site.example'), 'https://site.example/api/public/event-photo/a.webp', 'share cards get an absolute address');
assert.equal(resolveEventImage('/api/public/event-photo/a.webp', 'https://site.example'), 'https://site.example/api/public/event-photo/a.webp', 'already-resolved addresses stay resolved');
// Outside images: https only.
assert.equal(resolveEventImage('https://images.example/pic.jpg?w=1200'), 'https://images.example/pic.jpg?w=1200');
for (const bad of [null, undefined, '', '   ', 'http://images.example/pic.jpg', 'javascript:alert(1)', 'data:image/png;base64,AAAA', 'not a url']) {
  assert.equal(resolveEventImage(bad), null, `rejected: ${bad}`);
}
// Paths the photo address will never serve.
assert.equal(resolveEventImage(`${STORE}/public/event-photos/../branding/logo.png`), null, 'no climbing out of the bucket');
assert.equal(resolveEventImage(`${STORE}/public/event-photos/a%2F..%2Fb.png`), null, 'encoded traversal is rejected');
assert.equal(resolveEventImage(`${STORE}/public/event-photos/notes.svg`), null, 'only photo file types');
assert.equal(eventPhotoPath(`${STORE}/public/branding/u/logo.png`), null, 'other buckets are not event photos');
assert.equal(isSafePhotoPath('submissions/1d2c.jpeg'), true);
for (const bad of ['', '/a.png', 'a//b.png', 'a/./b.png', 'a b.png', 'a.png?x=1', `${'x'.repeat(301)}.png`]) {
  assert.equal(isSafePhotoPath(bad), false, `unsafe path: ${bad.slice(0, 20)}`);
}
// Alt text: the coordinator's own wording, else the event title — never empty.
assert.equal(eventImageAlt('A band on stage', 'Jazz Night'), 'A band on stage');
assert.equal(eventImageAlt('   ', 'Jazz Night'), 'Jazz Night');
assert.equal(eventImageAlt(null, 'Jazz Night'), 'Jazz Night');
console.log('PASS event image address and alt-text rules');
