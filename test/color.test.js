import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composite, contrast, formatRatio, oklchToRgb, parseColor, rgbToOklch, toHex } from '../src/color.js';

const near = (actual, expected, tolerance, message) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`);
const hex = (text) => { const c = parseColor(text); return c && toHex(c); };

test('contrast matches the WebAIM contrast checker', () => {
  // Values from https://webaim.org/resources/contrastchecker/ (its API cuts off after two decimals instead of rounding).
  for (const [text, background, expected] of [
    ['#777', '#fff', 4.47], ['#767676', '#fff', 4.54], ['#000', '#fff', 21], ['#fff', '#fff', 1],
    ['#00f', '#fff', 8.59], ['#f00', '#fff', 3.99], ['#949494', '#fff', 3.03], ['#959595', '#fff', 2.99], ['#595959', '#fff', 7],
  ]) {
    const [front, back] = [parseColor(text), parseColor(background)];
    assert.equal(Math.floor(contrast(front, back) * 100) / 100, expected, `${text} on ${background}`);
    assert.equal(contrast(front, back), contrast(back, front));
  }
  assert.equal(formatRatio(contrast(parseColor('#777'), parseColor('#fff'))), '4.48');
});

test('a failing ratio is never shown as the threshold it misses', () => {
  assert.equal(formatRatio(4.497), '4.49');
  assert.equal(formatRatio(4.5), '4.50');
  assert.equal(formatRatio(6.999), '6.99');
  assert.equal(formatRatio(5.997), '6.00');
});

test('contrast uses the rounded 8-bit colour', () => {
  const almost = { r: 118.4 / 255, g: 118.4 / 255, b: 118.4 / 255, a: 1 };
  assert.equal(contrast(almost, parseColor('#fff')), contrast(parseColor('#767676'), parseColor('#fff')));
});

test('sRGB to OKLCH matches the examples in CSS Color 4', () => {
  // https://www.w3.org/TR/css-color-4/#specifying-oklab-oklch
  for (const [rgb, l, c, h] of [
    ['rgb(49.06% 13.87% 15.9%)', 0.40101, 0.12332, 21.555],
    ['rgb(77.61% 36.34% 2.45%)', 0.59686, 0.15619, 49.7694],
    ['rgb(61.65% 57.51% 9.28%)', 0.65125, 0.13138, 104.097],
    ['rgb(40.73% 65.12% 22.35%)', 0.66016, 0.15546, 134.231],
    ['rgb(38.29% 67.27% 93.85%)', 0.72322, 0.12403, 247.996],
    ['blue', 0.452, 0.313, 264.1],
    ['yellow', 0.968, 0.211, 109.8],
  ]) {
    const actual = rgbToOklch(parseColor(rgb));
    near(actual.l, l, 0.0006, `${rgb} L`);
    near(actual.c, c, 0.0006, `${rgb} C`);
    near(actual.h, h, 0.1, `${rgb} h`);
  }
});

test('every 8-bit colour sampled survives a round trip through OKLCH', () => {
  for (let i = 0; i < 0xffffff; i += 4999) {
    const text = `#${i.toString(16).padStart(6, '0')}`;
    assert.equal(toHex(oklchToRgb(rgbToOklch(parseColor(text)))), text);
  }
});

test('gamut mapping keeps lightness and hue', () => {
  for (let h = 0; h < 360; h += 15) {
    for (const l of [0.3, 0.5, 0.7, 0.9]) {
      const mapped = rgbToOklch(oklchToRgb({ l, c: 0.4, h }));
      near(mapped.l, l, 0.002, `L at ${l}/${h}`);
      const turn = Math.abs(((mapped.h - h + 540) % 360) - 180);
      assert.ok(turn < 1, `hue ${h} became ${mapped.h}`);
    }
  }
});

test('parses the CSS colour notations', () => {
  // Checked against Chromium's canvas.
  for (const [text, expected] of [
    ['#abc', '#aabbcc'], ['#abcd', '#aabbccdd'], ['RebeccaPurple', '#663399'], ['rgb(1, 2, 3)', '#010203'], ['rgba(1,2,3,.5)', '#01020380'],
    ['rgb(10% 20% 30%)', '#1a334d'], ['rgb(300 -5 0)', '#ff0000'], ['hsl(120 100% 25%)', '#008000'], ['hsl(0.5turn 100% 50%)', '#00ffff'],
    ['hsl(-120, 100%, 50%)', '#0000ff'], ['hwb(0 50% 50%)', '#808080'], ['oklch(none none none)', '#000000'], ['oklch(63.7% 0.237 25.331)', '#fb2c36'],
    ['transparent', '#00000000'], ['oklch(100% 0 0 / 50%)', '#ffffff80'],
  ]) assert.equal(hex(text), expected, text);
});

test('rejects what a browser rejects, and what it cannot know', () => {
  for (const text of ['', '#12345', '#ggg', 'rgb(1 2)', 'rgb(1 2 3 4)', 'rgb(1, 2, 3 / 1)', 'rgb(10%, 20, 30)', 'hsl(120, 100, 50)', 'hsl(1px 2% 3%)',
    'currentColor', 'inherit', 'var(--x)', 'color-mix(in srgb, red, blue)', 'constructor', 'rgb(from red r g b)']) {
    assert.equal(parseColor(text), null, text);
  }
});

test('alpha compositing happens in sRGB', () => {
  assert.equal(toHex(composite(parseColor('rgb(0 0 0 / 50%)'), parseColor('#fff'))), '#808080');
  assert.equal(toHex(composite(parseColor('#ff000000'), parseColor('#123456'))), '#123456');
});
