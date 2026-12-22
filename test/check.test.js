import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCss, checkPair, checkTokens, contrast, nearestPassing, parseColor, rgbToOklch, toHex } from '../src/index.js';
import { parseToken } from '../src/fix.js';

const check = (text, options) => checkCss([{ path: 'a.css', text }], options);
/** "theme selector text/background status" for every pair */
const summary = (text, options) => check(text, options).pairs.map((p) => `${p.theme ?? '-'} ${p.selector} ${p.text.hex}/${p.background.hex} ${p.status}`);

test('suggested colours pass after rounding, and keep the hue', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 200; i++) {
    const [color, other] = [0, 1].map(() => parseColor(`rgb(${random() * 255} ${random() * 255} ${random() * 255})`));
    for (const min of [3, 4.5]) {
      const found = nearestPassing(color, [{ color: other, min }]);
      assert.ok(found, 'black or white always reaches 4.5');
      assert.ok(contrast(parseColor(found.value), other) >= min, `${toHex(color)} on ${toHex(other)} -> ${found.value}`);
      const [from, to] = [rgbToOklch(color), rgbToOklch(parseColor(found.value))];
      if (from.c > 0.08 && to.c > 0.08) assert.ok(Math.abs(((from.h - to.h + 540) % 360) - 180) < 3, `hue ${from.h} -> ${to.h}`);
    }
  }
});

test('the suggestion is the nearest one', () => {
  assert.equal(checkPair('#777', '#fff').fixes[0].value, '#767676');
  assert.deepEqual(checkPair('#767676', '#fff').fixes, []);
});

test('7:1 is impossible on a mid grey, so only the background can change', () => {
  const { fixes } = checkPair('#fff', '#777', { level: 'AAA' });
  assert.deepEqual(fixes.map((f) => f.change), ['background']);
});

test('translucent text: measured as drawn, fixed by raising alpha when lightness is not enough', () => {
  const result = checkPair('rgb(0 0 0 / 0.4)', '#fff');
  assert.equal(result.shown, '#999999');
  assert.match(result.fixes[0].value, /^#000000[\da-f]{2}$/);
  assert.ok(contrast(parseColor(result.fixes[0].value), parseColor('#fff')) >= 4.5);
  assert.throws(() => checkPair('#000', '#fff8'), /opaque/);
});

test('pairs in one rule, in merged rules, and in states', () => {
  assert.deepEqual(summary('.a { color: #777; background: #fff url() } .b { color: #000 } .c { background: #fff }'), []);
  assert.deepEqual(summary('.a { color: #777; background: #fff no-repeat }'), ['- .a #777777/#ffffff fail']);
  assert.deepEqual(summary('.a { color: #333 } .a { background: #fff }'), ['- .a #333333/#ffffff pass']);
  assert.deepEqual(summary('.a { color: #fff; background: #333 } .a:hover { background: #ddd }'), ['- .a #ffffff/#333333 pass', '- .a:hover #ffffff/#dddddd fail']);
  assert.deepEqual(summary('input { color: #111; background: #fff } input::placeholder { color: #bbb }'), ['- input #111111/#ffffff pass', '- input::placeholder #bbbbbb/#ffffff fail']);
});

test('the cascade decides which declaration counts', () => {
  assert.deepEqual(summary('.a { color: #000 !important; background: #fff } .a { color: #eee }'), ['- .a #000000/#ffffff pass']);
  assert.deepEqual(summary('.a { color: #000; background: #fff } @layer base { .a { color: #eee } }'), ['- .a #000000/#ffffff pass']);
  assert.deepEqual(summary('.a { color: #eee; background: #111 } @media (width < 9px) { .a { background: #fff } }'), ['- .a #eeeeee/#111111 pass', '- .a #eeeeee/#ffffff fail']);
});

test('dark theme: a background changes but the text does not', () => {
  const base = ':root { --bg: #fff } .a { color: #333; background: var(--bg) }';
  for (const dark of ['.dark { --bg: #111 }', '[data-theme="dark"] { --bg: #111 }', '@media (prefers-color-scheme: dark) { :root { --bg: #111 } }', '.dark .a { background: #111 }']) {
    assert.deepEqual(summary(`${base} ${dark}`), ['- .a #333333/#ffffff pass', 'dark .a #333333/#111111 fail'], dark);
  }
  assert.deepEqual(summary(`${base} .dark { --bg: #111 } .dark .a { color: #eee }`), ['- .a #333333/#ffffff pass', 'dark .a #eeeeee/#111111 pass']);
});

test('token naming conventions, with the fix in the notation of the source', () => {
  const css = ':root { --background: 0 0% 100%; --muted: 210 40% 96%; --muted-foreground: 215 16% 60%; } .a { color: hsl(var(--muted-foreground)); background: hsl(var(--background)) }';
  const { pairs } = check(css);
  assert.deepEqual(pairs.map((p) => [p.selector, p.status]), [
    ['--muted-foreground on --muted', 'fail'], ['--muted-foreground on --background', 'fail'], ['.a', 'fail'],
  ]);
  const values = pairs.map((p) => p.fixes.find((f) => f.change === 'text').value);
  assert.match(values[0], /^[\d.]+ [\d.]+% [\d.]+%$/);
  assert.equal(new Set(values).size, 1, 'one variable, one suggestion');
  for (const { background } of pairs) assert.ok(contrast(parseToken(values[0]), parseColor(background.hex)) >= 4.5);
  assert.deepEqual(summary(':root { --on-primary: #fff; --primary: oklch(70% 0.1 250) }').length, 1);
});

test('large text needs 3:1', () => {
  const at = (extra, selector = '.a') => check(`${selector} { color: #888; background: #fff; ${extra} }`).pairs[0].status;
  assert.equal(at('font-size: 24px'), 'pass');
  assert.equal(at('font-size: 1.2rem; font-weight: 700'), 'pass');
  assert.equal(at('font-size: 1.2rem'), 'fail');
  assert.equal(at('font-size: clamp(2rem, 5vw, 4rem)'), 'pass');
  assert.equal(at('', 'h1'), 'pass');
  assert.equal(at('font-size: 14px', 'h1'), 'fail');
});

test('says nothing where it cannot know', () => {
  for (const css of [
    '.a { color: #fff; background: linear-gradient(red, blue) }', '.a { color: #fff; background: url(x.png) #fff }', '.a { color: var(--nope); background: #fff }',
    '.a { color: transparent; background: #fff }', '.a { color: inherit; background: #fff }', '.a:disabled { color: #ccc; background: #fff }',
    '@media print { .a { color: #ccc; background: #fff } }', 'hr { color: #ddd; background: #ddd }', '.a { color: #ccc; background: none }',
    '.a { /* contrastfix: ignore */ color: #ccc; background: #fff }', '/* contrastfix: ignore */\n.a { color: #ccc; background: #fff }',
    '.a { color: #888; background: #fff; background-image: url(x) }',
  ]) assert.deepEqual(summary(css), [], css);
  assert.equal(check('.a { color: #fff; background: linear-gradient(red, blue) }').unchecked.length, 1);
});

test('uncertain pairs are warnings, not failures', () => {
  assert.deepEqual(summary('.a { color: #22c55e; background: rgb(34 197 94 / .1) }'), ['- .a #22c55e/#22c55e1a warn']);
  assert.deepEqual(summary('.a { background: #fff } .a .b { color: #aaa }'), ['- .a .b #aaaaaa/#ffffff warn']);
  assert.deepEqual(summary('.a { background: #fff } .b { background: #000 } .a .b { color: #aaa }'), ['- .a .b #aaaaaa/#000000 pass']);
  assert.deepEqual(summary('.x { background: #fff } .x>.t { background: #111 } .x>.t:before { color: #eee }'), ['- .x>.t:before #eeeeee/#111111 pass']);
  assert.deepEqual(summary('.x { background: #fff } .t { background: #111 } .x .t.on { color: #eee }'), ['- .x .t.on #eeeeee/#111111 pass']);
  // Fails over black, over white and over anything between.
  assert.deepEqual(summary('.a { color: #888; background: rgb(128 128 128 / .9) }'), ['- .a #888888/#808080e6 fail']);
});

test('--on supplies the page background per theme', () => {
  const css = ':root { --bg: #fff } .dark { --bg: #111 } .a { color: #999 }';
  assert.deepEqual(summary(css, { on: 'var(--bg)' }), ['- .a #999999/#ffffff fail', 'dark .a #999999/#111111 pass']);
});

test('variables are shared between files, but a file prefers its own', () => {
  const files = [{ path: 'tokens.css', text: ':root { --ink: #ccc }' }, { path: 'a.css', text: '.a { color: var(--ink); background: #fff }' }, { path: 'b.html', text: '<style>:root { --ink: #000 } .b { color: var(--ink); background: #fff }</style>' }];
  assert.deepEqual(checkCss(files).pairs.map((p) => [p.file, p.status, p.text.defined.file]), [['a.css', 'fail', 'tokens.css'], ['b.html', 'pass', 'b.html']]);
});

test('token files: references, W3C values, cycles', () => {
  const json = {
    color: { ink: { $type: 'color', $value: '{color.gray}' }, gray: { $value: '#777' }, paper: { $value: { colorSpace: 'srgb', components: [1, 1, 1] } }, loop: { $value: '{color.loop}' } },
    pairs: [{ name: 'body', text: '{color.ink}', background: '{color.paper}' }, ['#000', '#fff'], { text: '#777', background: '#fff', large: true }],
  };
  assert.deepEqual(checkTokens(json).map((p) => [p.name, p.status]), [['body', 'fail'], ['pair 2', 'pass'], ['pair 3', 'pass']]);
  assert.throws(() => checkTokens({ ...json, pairs: [['{color.loop}', '#fff']] }), /circular/);
  assert.throws(() => checkTokens({ ...json, pairs: [['{color.nope}', '#fff']] }), /unknown token/);
  assert.throws(() => checkTokens({}), /pairs/);
});
