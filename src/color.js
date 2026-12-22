// Colour parsing, sRGB <-> OKLCH, gamut mapping and WCAG contrast.
// Colours are { r, g, b, a } with every channel in 0..1 (gamma-encoded sRGB).
// OKLab matrices: https://bottosson.github.io/posts/oklab/

const NAMED = new Map([...`aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000
blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50
cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400
darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a
darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493
deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff
gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4
indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6
lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a
lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00
limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db
mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970
mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500
orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9
peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1
saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd
slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347
turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32`
  .matchAll(/(\w+) (\w+)/g)].map(([, name, digits]) => [name, digits]));

const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n));

/** Parse a CSS colour. Returns null for anything that is not a concrete colour (currentColor, color-mix, var). */
export function parseColor(input) {
  const text = String(input).trim().toLowerCase();
  if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (NAMED.has(text)) return fromHexDigits(NAMED.get(text));
  if (text[0] === '#') return /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(text) ? fromHexDigits(text.slice(1)) : null;
  const call = /^(rgba?|hsla?|hwb|oklab|oklch)\(([^()]*)\)$/.exec(text);
  return call ? fromFunction(call[1].replace(/a$/, ''), call[2]) : null;
}

function fromHexDigits(digits) {
  const full = digits.length < 6 ? [...digits].map((d) => d + d).join('') : digits;
  const [r, g, b, a = 1] = full.match(/../g).map((pair) => parseInt(pair, 16) / 255);
  return { r, g, b, a };
}

function fromFunction(name, body) {
  const legacy = body.includes(',');
  if (legacy && (body.includes('/') || name === 'hwb' || name.startsWith('ok'))) return null;
  const parts = legacy ? body.split(',').map((s) => s.trim()) : body.replace('/', ' / ').trim().split(/\s+/);
  if (!legacy && parts.length === 5 && parts[3] === '/') parts.splice(3, 1);
  if (parts.length < 3 || parts.length > 4 || (parts.length === 4 && !legacy && !body.includes('/'))) return null;
  const [x, y, z] = parts;
  // The comma syntax is stricter: rgb() may not mix numbers and percentages, hsl() needs the % signs.
  if (legacy && new Set((name === 'hsl' ? [y, z, '%'] : [x, y, z]).map((p) => p.endsWith('%'))).size > 1) return null;
  const a = parts.length === 4 ? number(parts[3], 1) : 1;
  let rgb;
  if (name === 'rgb') rgb = [x, y, z].map((p) => number(p, 255) / 255);
  else if (name === 'hsl') rgb = hslToRgb(angle(x), clamp(number(y, 100) / 100), clamp(number(z, 100) / 100));
  else if (name === 'hwb') rgb = hwbToRgb(angle(x), number(y, 100) / 100, number(z, 100) / 100);
  else if (name === 'oklab') rgb = oklabToRgb(clamp(number(x, 1)), number(y, 0.4), number(z, 0.4));
  else rgb = polarToRgb(clamp(number(x, 1)), Math.max(0, number(y, 0.4)), angle(z));
  if ([...rgb, a].some(Number.isNaN)) return null;
  // Out-of-gamut values are clipped per channel, because that is what browsers show on an sRGB screen.
  const [r, g, b] = rgb.map((c) => clamp(c));
  return { r, g, b, a: clamp(a) };
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/;
/** A number, or a percentage of `whole`. `none` counts as 0. */
function number(text, whole) {
  if (text === 'none') return 0;
  const found = NUMBER.exec(text);
  const unit = found && text.slice(found[0].length);
  if (unit === '') return Number(found[0]);
  return unit === '%' ? (Number(found[0]) / 100) * whole : NaN;
}

function angle(text) {
  if (text === 'none') return 0;
  const found = NUMBER.exec(text);
  const perUnit = { '': 1, deg: 1, rad: 180 / Math.PI, grad: 0.9, turn: 360 }[found ? text.slice(found[0].length) : 'x'];
  return perUnit ? (((Number(found[0]) * perUnit) % 360) + 360) % 360 : NaN;
}

function hslToRgb(h, s, l) {
  const channel = (n) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

function hwbToRgb(h, w, b) {
  if (w + b >= 1) return Array(3).fill(w / (w + b));
  return hslToRgb(h, 1, 0.5).map((c) => c * (1 - w - b) + w);
}

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

export function rgbToOklab({ r, g, b }) {
  const [lr, lg, lb] = [r, g, b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** Unclipped: channels outside 0..1 mean the colour does not fit in sRGB. */
function oklabToRgb(L, A, B) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(toGamma);
}

const polarToRgb = (l, c, h) => oklabToRgb(l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180));

export function rgbToOklch(color) {
  const { l, a, b } = rgbToOklab(color);
  const c = Math.hypot(a, b);
  // The hue of a grey is rounding noise, so report 0.
  return { l, c, h: c < 1e-4 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

/** OKLCH -> sRGB. When the colour does not fit, chroma is reduced; lightness and hue stay. */
export function oklchToRgb({ l, c, h }) {
  const fits = (rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);
  const lightness = clamp(l);
  let rgb = polarToRgb(lightness, c, h);
  if (!fits(rgb)) {
    let low = 0;
    let high = c;
    while (high - low > 1e-5) {
      const mid = (low + high) / 2;
      if (fits(polarToRgb(lightness, mid, h))) low = mid;
      else high = mid;
    }
    rgb = polarToRgb(lightness, low, h);
  }
  const [r, g, b] = rgb.map((v) => clamp(v));
  return { r, g, b, a: 1 };
}

const byte = (v) => Math.round(clamp(v) * 255);
export function toHex({ r, g, b, a = 1 }) {
  const bytes = [r, g, b, ...(byte(a) < 255 ? [a] : [])].map(byte);
  return `#${bytes.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Colour distance in OKLab. About 0.02 is a just noticeable difference. */
export function deltaE(x, y) {
  const [p, q] = [rgbToOklab(x), rgbToOklab(y)];
  return Math.hypot(p.l - q.l, p.a - q.a, p.b - q.b);
}

/** Draw `top` over an opaque `bottom`, in gamma-encoded sRGB as browsers do. */
export function composite(top, bottom) {
  const mix = (channel) => top[channel] * top.a + bottom[channel] * (1 - top.a);
  return { r: mix('r'), g: mix('g'), b: mix('b'), a: 1 };
}

function luminance(color) {
  // Rounded to 8 bits first: that is the colour people get, and rounding alone can turn 4.50 into 4.49.
  const [r, g, b] = [color.r, color.g, color.b].map((v) => toLinear(byte(v) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio. A translucent `text` is drawn over `background`, which must be opaque. */
export function contrast(text, background) {
  const [x, y] = [luminance(text.a < 1 ? composite(text, background) : text), luminance(background)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Two decimals, but a ratio that fails a WCAG threshold is never rounded up to it. */
export function formatRatio(ratio) {
  const rounded = Math.round(ratio * 100) / 100;
  const crossed = [3, 4.5, 7].some((limit) => ratio < limit && rounded >= limit);
  return (crossed ? Math.floor(ratio * 100) / 100 : rounded).toFixed(2);
}
