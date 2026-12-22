import { composite, contrast, parseColor, toHex } from './color.js';
import { nearestPassing, rankFixes } from './fix.js';

export function requiredRatio(level, large) {
  if (level === 'AAA') return large ? 4.5 : 7;
  return large ? 3 : 4.5;
}

/** Check one pair of colours. A translucent background is an error: its result depends on what is behind it. */
export function checkPair(text, background, { level = 'AA', large = false } = {}) {
  const [front, back] = [text, background].map((value) => {
    const color = parseColor(value);
    if (!color) throw new RangeError(`not a colour: ${value}`);
    return color;
  });
  if (back.a < 1) throw new RangeError(`the background must be opaque: ${background}`);
  const min = requiredRatio(level, large);
  const ratio = contrast(front, back);
  const fixes = ratio >= min ? [] : rankFixes([
    { change: 'text', ...fixValue(nearestPassing(front, [{ color: back, min }], { original: text })) },
    { change: 'background', ...fixValue(nearestPassing(back, [{ color: front, min }], { role: 'background', original: background })) },
  ].filter((fix) => fix.value));
  for (const fix of fixes) {
    fix.ratio = fix.change === 'text' ? contrast(parseColor(fix.value), back) : contrast(front, parseColor(fix.value));
  }
  return {
    text: { value: text, hex: toHex(front) }, background: { value: background, hex: toHex(back) },
    shown: front.a < 1 ? toHex(composite(front, back)) : undefined, min, ratio, status: ratio >= min ? 'pass' : 'fail', fixes,
  };
}

const fixValue = (found) => (found ? { value: found.value, distance: found.distance } : {});

/**
 * Token file: { "pairs": [{ "name", "text", "background", "large" }], ...tokens }.
 * Colours are CSS values or {references} to tokens, plain or in the W3C design tokens format.
 */
export function checkTokens(json, { level = 'AA' } = {}) {
  if (!Array.isArray(json?.pairs)) throw new RangeError('no "pairs" array in this JSON file (see --help)');
  return json.pairs.map((pair, i) => {
    const { name = `pair ${i + 1}`, text, background, large = false } = Array.isArray(pair) ? { text: pair[0], background: pair[1] } : pair ?? {};
    if (typeof text !== 'string' || typeof background !== 'string') throw new RangeError(`${name}: "text" and "background" must be strings`);
    try {
      const result = checkPair(resolveToken(json, text), resolveToken(json, background), { level, large });
      return { name, ...result, text: { ...result.text, value: text }, background: { ...result.background, value: background } };
    } catch (error) {
      throw new RangeError(`${name}: ${error.message}`);
    }
  });
}

function resolveToken(json, value, seen = []) {
  const reference = /^\{([^{}]+)\}$/.exec(value)?.[1];
  if (!reference) return value;
  if (seen.includes(reference)) throw new RangeError(`circular reference: ${[...seen, reference].join(' -> ')}`);
  const find = (root) => reference.split('.').reduce((node, key) => (Object.hasOwn(Object(node), key) ? node[key] : undefined), root);
  const found = find(json) ?? find(json.tokens);
  const token = found?.$value ?? found?.value ?? found;
  if (typeof token === 'string') return resolveToken(json, token, [...seen, reference]);
  // The 2025 format stores colours as { colorSpace, components, alpha, hex }.
  if (token?.colorSpace && Array.isArray(token.components)) return fromComponents(token);
  throw new RangeError(`unknown token {${reference}}`);
}

function fromComponents({ colorSpace, components, alpha = 1, hex }) {
  const [x, y, z] = components.map((v) => (v === 'none' ? 0 : v));
  if (colorSpace === 'srgb') return `rgb(${x * 255} ${y * 255} ${z * 255} / ${alpha})`;
  if (colorSpace === 'hsl' || colorSpace === 'hwb') return `${colorSpace}(${x} ${y}% ${z}% / ${alpha})`;
  if (colorSpace === 'oklch' || colorSpace === 'oklab') return `${colorSpace}(${x} ${y} ${z} / ${alpha})`;
  if (hex) return hex;
  throw new RangeError(`colour space ${colorSpace} is not supported without a "hex" fallback`);
}
