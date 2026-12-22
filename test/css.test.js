import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createResolver, flattenRules, onlyStyleBlocks, parseCss, splitTop } from '../src/css.js';
import { describeRule } from '../src/scopes.js';

const rules = (css) => flattenRules(parseCss(css)).map((r) => [r.selectors.join(', '), Object.fromEntries(r.declarations.map((d) => [d.prop, d.value]))]);

test('comments, strings and url() do not confuse the parser', () => {
  const css = `/* a { color: red } */
.a::before { content: "}; /* no */ \\" {"; background: url(data:image/png;base64,AA/*B==); color: /* why */ blue !important }
.b\\:c { color: green }`;
  assert.deepEqual(rules(css), [
    ['.a::before', { content: '"}; /* no */ \\" {"', background: 'url(data:image/png;base64,AA/*B==)', color: 'blue' }],
    ['.b\\:c', { color: 'green' }],
  ]);
});

test('offsets and lines point into the original text, also with CRLF and a BOM', () => {
  const css = '\uFEFF/* one\r\ntwo */\r\n.я { color : #777 ; }\r\n.b{--x:{a:b;c};color:var(--x)}';
  const sheet = parseCss(css);
  const [first, second] = flattenRules(sheet);
  const [color] = first.declarations;
  assert.equal(css.slice(color.valueStart, color.valueEnd), '#777');
  assert.equal(sheet.lineAt(color.valueStart), 3);
  assert.deepEqual(second.declarations.map((d) => css.slice(d.valueStart, d.valueEnd)), ['{a:b;c}', 'var(--x)']);
});

test('nesting and at-rules', () => {
  const css = `.card, .box { color: red; &:hover { color: blue } .title { color: green } @media (width > 1px) { color: pink } }
@layer base { @supports (color: red) { p { color: cyan } } }
@keyframes x { from { color: red } }
@theme inline { --color-a: red }`;
  assert.deepEqual(rules(css), [
    ['.card, .box', { color: 'red' }],
    ['.card:hover, .box:hover', { color: 'blue' }],
    ['.card .title, .box .title', { color: 'green' }],
    ['.card, .box', { color: 'pink' }],
    ['p', { color: 'cyan' }],
    ['', { '--color-a': 'red' }],
  ]);
});

test('broken CSS does not throw or hang', () => {
  for (const css of ['', '}', '}}}a{', '{', 'a{b', 'a{color:', 'a{color:"x\ncolor:red}', '/*', 'a{background:url(', '@media', 'a{(;}b{color:red}', '--x:{{', '\\']) {
    assert.doesNotThrow(() => rules(css), css);
  }
  assert.deepEqual(rules('a{color:"x\n;color:red}')[0][1], { color: 'red' });
});

test('custom properties: fallbacks, cycles, chains', () => {
  const vars = {
    '--a': 'red', '--b': 'var(--a)', '--x': 'var(--y)', '--y': 'var(--x, blue)', '--self': 'var(--self, red)', '--after': 'var(--x, green)',
    '--h': '210 90%', '--broken': 'var(--missing)',
  };
  const resolve = createResolver((name) => vars[name]);
  for (const [value, expected] of [
    ['var(--b)', 'red'], ['1px solid VAR( --a )', '1px solid red'], ['var(--missing, var(--a))', 'red'], ['var(--missing)', null],
    ['var(--missing, rgb(1, 2, 3))', 'rgb(1, 2, 3)'], ['var(--broken, 1px)', '1px'], ['hsl(var(--h) 50% / .5)', 'hsl(210 90% 50% / .5)'],
    // Per spec every property in a cycle is invalid, even one with a fallback; the fallback of the user outside the cycle applies.
    ['var(--x)', null], ['var(--self)', null], ['var(--self, pink)', 'pink'], ['var(--after)', 'green'], ['--not-var(--a)', '--not-var(--a)'],
  ]) assert.equal(resolve(value), expected, value);
});

test('a chain that doubles at every step is cut off', () => {
  const resolve = createResolver((name) => { const n = Number(name.slice(3)); return n < 60 ? `var(--v${n + 1}) var(--v${n + 1})` : 'aaaa'; });
  assert.equal(resolve('var(--v0)'), null);
});

test('splitTop respects brackets and strings', () => {
  assert.deepEqual(splitTop('a, rgb(1, 2, 3), "x,y"'), ['a', 'rgb(1, 2, 3)', '"x,y"']);
  assert.deepEqual(splitTop('1px  solid rgb(1 2 3)', ' '), ['1px', 'solid', 'rgb(1 2 3)']);
});

test('style blocks keep their position in the file', () => {
  const html = '<p style="color:red">\n<!-- <style>.no{color:red}</style> -->\n<style media="screen">\n.a{color:red}\n</style><style lang="scss">$x: 1</style>';
  const css = onlyStyleBlocks(html);
  assert.equal(css.length, html.length);
  assert.equal(css.indexOf('.a{'), html.indexOf('.a{'));
  assert.equal(css.trim(), '.a{color:red}');
});

test('theme detection', () => {
  const describe = (css) => flattenRules(parseCss(css)).flatMap(describeRule).map((e) => [e.theme, e.base]);
  for (const [css, theme, base] of [
    ['.dark .card{a:b}', 'dark', '.card'], ['html[data-theme="dark"]{a:b}', 'dark', 'html'], ['[data-bs-theme=dark]{a:b}', 'dark', ':root'],
    ['@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){a:b}}', 'dark', ':root'],
    ['@media (prefers-color-scheme: dark){html:not(.dark-mode){a:b}}', 'dark', 'html'], [':root:not(.dark){a:b}', 'light', ':root'],
    ['@media (prefers-color-scheme: dark){:root:not([data-theme="light"], .light){a:b}}', 'dark', ':root'], ['.a:not(.b){a:b}', null, '.a:not(.b)'],
    ['.x:is(.dark *){a:b}', 'dark', '.x'], ['.x{&:where(.dark, .dark *){a:b}}', 'dark', '.x'], ['.x{@variant dark{a:b}}', 'dark', '.x'],
    ['body.theme-dark .card{a:b}', 'dark', '.card'], ['[data-theme=ocean]{a:b}', 'ocean', ':root'], ['@theme{--a:b}', null, ':root'],
    // Not themes.
    ['.dark\\:bg-x{a:b}', null, '.dark\\:bg-x'], ['.darken{a:b}', null, '.darken'], ['[data-mode=inline]{a:b}', null, '[data-mode=inline]'],
  ]) assert.deepEqual(describe(css), [[theme, base]], css);
});
