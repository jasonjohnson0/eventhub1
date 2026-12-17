import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync('src/lib/contrast.ts', 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022 } }).outputText;
const { contrastRatio, readableTextOn, passesAA, LIGHT_TEXT, DARK_TEXT } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`
);

assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21, 'black on white is 21:1');
assert.equal(contrastRatio('#777777', '#777777'), 1, 'a color against itself is 1:1');
assert.equal(readableTextOn('#ffffff'), DARK_TEXT, 'dark text on white');
assert.equal(readableTextOn('#000000'), LIGHT_TEXT, 'light text on black');
assert.equal(readableTextOn('#56633a'), LIGHT_TEXT, 'white is preferred when it passes');
assert.equal(passesAA('#ffffff', '#f97316'), false, 'white on the default orange fails AA');

// Whatever a coordinator picks, the text color the layout chooses passes AA.
for (let r = 0; r <= 255; r += 15) for (let g = 0; g <= 255; g += 15) for (let b = 0; b <= 255; b += 15) {
  const bg = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  assert.ok(passesAA(readableTextOn(bg), bg), `chosen text passes AA on ${bg}`);
}

// Jaco Today's palette: white text on both the olive hero and the clay bar.
assert.ok(passesAA('#ffffff', '#56633a'), 'white on olive passes AA');
assert.ok(passesAA('#ffffff', '#a4491f'), 'white on clay passes AA');
console.log('PASS brand-color text contrast always meets WCAG AA');
