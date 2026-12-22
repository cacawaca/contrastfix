import { contrast, deltaE, oklchToRgb, parseColor, rgbToOklch, toHex } from './color.js';

const trim = (n, digits) => String(Number(n.toFixed(digits)));

function hslTriplet({ r, g, b }) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d > 0) h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  return `${trim(h, 1)} ${trim(s * 100, 1)}% ${trim(l * 100, 1)}%`;
}

function oklchText(color) {
  const { l, c, h } = rgbToOklch(color);
  return `oklch(${trim(l * 100, 1)}% ${trim(c, 3)} ${trim(h, 1)}${color.a < 1 ? ` / ${trim(color.a, 2)}` : ''})`;
}

export const HSL_TRIPLET = /^[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%$/;

/** Read a token value; bare `220 9% 46%` triplets are used as hsl(var(--x)). */
export const parseToken = (text) => parseColor(HSL_TRIPLET.test(text) ? `hsl(${text})` : text);

/** Write a colour in the notation the author used, because a hex inside hsl(var(--x)) would break the page. */
function writerFor(original) {
  if (HSL_TRIPLET.test(original)) return hslTriplet;
  return /^oklch\(/i.test(original) ? oklchText : toHex;
}

/**
 * The colour closest to `color` that reaches the required ratio with every partner, found by moving OKLCH lightness.
 * partners: [{ color, min }]. role: is `color` the text or the background? Returns { value, color, distance } or null.
 */
export function nearestPassing(color, partners, { role = 'text', original = '' } = {}) {
  const { l, c, h } = rgbToOklch(color);
  const write = writerFor(original.trim());
  const passes = (candidate) => partners.every(({ color: other, min }) =>
    (role === 'text' ? contrast(candidate, other) : contrast(other, candidate)) >= min);
  const option = (value) => {
    const candidate = parseToken(value);
    return { value, color: candidate, distance: deltaE(candidate, color) + Math.abs(candidate.a - color.a) };
  };
  for (let step = 1; step <= 1000; step++) {
    const options = [l - step / 1000, l + step / 1000].filter((v) => v >= 0 && v <= 1).map((lightness) => {
      // Test the text we print, not the exact number behind it: rounding can lose the last hundredth.
      return option(write({ ...oklchToRgb({ l: lightness, c, h }), a: color.a }));
    }).filter((o) => passes(o.color));
    if (options.length) return options.sort((x, y) => x.distance - y.distance)[0];
  }
  // Translucent text that is too faint at any lightness: make it less translucent.
  for (let alpha = Math.ceil(color.a * 50 + 0.5) / 50; color.a < 1 && alpha <= 1; alpha += 0.02) {
    const found = option(toHex({ ...color, a: Math.min(1, alpha) }));
    if (passes(found.color)) return found;
  }
  return color.a < 1 ? nearestPassing({ ...color, a: 1 }, partners, { role, original }) : null;
}

/** Smallest change first. An alternative that turns the design inside out (black for white) is dropped. */
export function rankFixes(fixes) {
  return fixes.sort((x, y) => x.distance - y.distance).filter((fix, i) => i === 0 || fix.distance < 0.35);
}
