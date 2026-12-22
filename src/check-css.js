import { composite, contrast, parseColor, toHex } from './color.js';
import { createResolver, flattenRules, onlyStyleBlocks, parseCss, splitTop } from './css.js';
import { nearestPassing, parseToken, rankFixes } from './fix.js';
import { describeRule, isGlobal } from './scopes.js';
import { requiredRatio } from './check-tokens.js';

const WHITE = parseColor('white');
const BLACK = parseColor('black');
const IGNORE = /contrastfix:\s*ignore/i;
const STATE = /:(hover|focus-visible|focus-within|focus|active|visited|checked|target|open)(?![\w-])/g;
const PLACEHOLDER = /::?(-webkit-input-|-moz-|-ms-input-)?placeholder$/;
const NO_TEXT = /(^|[\s>+~])(hr|img|video|canvas|progress|meter)(?![\w-])[^\s]*$/;
// WCAG exempts inactive controls.
const DISABLED = /:disabled|\[disabled|\[aria-disabled|\.(is-)?disabled(?![\w-])/;

/**
 * Check text/background pairs in CSS. files: [{ path, text }]
 * options: { level: 'AA'|'AAA', on: background for rules that only set a text colour }
 * Returns { pairs, unchecked }.
 */
export function checkCss(files, { level = 'AA', on = null } = {}) {
  const sheets = files.map(readSheet);
  const themes = [null, ...new Set(sheets.flatMap((s) => s.entries.map((e) => e.theme)).filter(Boolean))];
  const pairs = [];
  const unchecked = [];
  for (const sheet of sheets) {
    const context = { sheet, sheets, level, on, pairs, unchecked, seen: new Set() };
    for (const theme of themes) checkTokenNames(context, theme);
    for (const group of sheet.groups.values()) {
      for (const entry of group) {
        if (!entry.paints) continue;
        for (const theme of entry.theme ? [entry.theme] : themes) checkElement(context, group, entry, theme);
      }
    }
  }
  addFixes(pairs);
  const position = new Map(files.map(({ path }, i) => [path, i]));
  pairs.sort((x, y) => position.get(x.file) - position.get(y.file) || x.line - y.line);
  return { pairs, unchecked };
}

function readSheet({ path, text }) {
  const isCss = !/\.(html?|vue|svelte|astro)$/i.test(path);
  const sheet = parseCss(isCss ? text : onlyStyleBlocks(text));
  const ignores = sheet.comments.filter((c) => IGNORE.test(c.text));
  const entries = [];
  for (const rule of flattenRules(sheet)) {
    // The comment may stand inside the rule or directly above it.
    if (ignores.some((c) => (c.start > rule.start && c.end < rule.end) || (c.end <= rule.start && !text.slice(c.end, rule.start).trim()))) continue;
    for (const entry of describeRule(rule)) {
      if (/@media [^]*\bprint\b/.test(entry.condition) || DISABLED.test(entry.base) || NO_TEXT.test(entry.base)) continue;
      const states = entry.base.includes(':not(') ? [] : entry.base.match(STATE) ?? [];
      const plain = states.length ? entry.base.replace(STATE, '') : entry.base;
      entries.push({
        ...entry, state: states.join(''), placeholder: PLACEHOLDER.test(plain), key: plain.replace(PLACEHOLDER, '').trim(),
        paints: rule.declarations.some((d) => /^(color|background|background-color)$/.test(d.prop)),
      });
    }
  }
  return { path, lineAt: sheet.lineAt, entries, groups: groupByKey(entries), tokens: collectTokens(entries) };
}

function groupByKey(entries) {
  const groups = new Map();
  for (const entry of entries) {
    if (!groups.has(entry.key)) groups.set(entry.key, []);
    groups.get(entry.key).push(entry);
  }
  return groups;
}

/** theme -> custom property name -> declaration */
function collectTokens(entries) {
  const tokens = new Map();
  for (const { base, theme, condition, rule } of entries) {
    if (!isGlobal(base) || condition) continue;
    if (!tokens.has(theme)) tokens.set(theme, new Map());
    for (const d of rule.declarations) if (d.prop.startsWith('--')) tokens.get(theme).set(d.prop, d);
  }
  return tokens;
}

/** Look in the file itself first, then in the others: a folder may hold unrelated pages. */
function tokenLookup({ sheet, sheets }, theme, local = new Map()) {
  return (name) => {
    if (local.has(name)) return { decl: local.get(name), sheet };
    for (const s of [sheet, ...sheets]) {
      const decl = s.tokens.get(theme)?.get(name) ?? s.tokens.get(null)?.get(name);
      if (decl) return { decl, sheet: s };
    }
    return undefined;
  };
}

/** The winning declaration for each property on one element, in one theme and state. */
function cascade(entries) {
  const won = new Map();
  for (const entry of entries) {
    for (const decl of entry.rule.declarations) {
      const rank = [decl.important, !entry.layered, entry.placeholder, Boolean(entry.state), entry.theme !== null && !entry.viaMedia, decl.start].map(Number);
      const current = won.get(decl.prop);
      if (!current || compareRanks(rank, current.rank) >= 0) won.set(decl.prop, { decl, rank, entry });
    }
  }
  return won;
}
function compareRanks(x, y) {
  const at = x.findIndex((v, i) => v !== y[i]);
  return at < 0 ? 0 : x[at] - y[at];
}

function readElement(context, group, entry, theme) {
  const applies = (e) => (e.theme === null || e.theme === theme) && (!e.condition || e.condition === entry.condition)
    && (!e.state || e.state === entry.state) && (!e.placeholder || entry.placeholder);
  const entries = group.filter(applies);
  const styles = cascade(entries);
  const local = new Map([...styles].filter(([prop]) => prop.startsWith('--')).map(([prop, { decl }]) => [prop, decl]));
  const lookup = tokenLookup(context, theme, local);
  const resolve = createResolver((name) => lookup(name)?.decl.value);
  // ::placeholder has its own colour, but the background is the field's.
  const own = entry.placeholder ? cascade(entries.filter((e) => e.placeholder)) : styles;
  return { styles, own, lookup, resolve };
}

function readBackground(styles, resolve) {
  const [shorthand, color, image] = ['background', 'background-color', 'background-image'].map((p) => styles.get(p));
  const later = (x, y) => x && (!y || compareRanks(x.rank, y.rank) > 0);
  if (styles.get('background-clip')?.decl.value === 'text' || styles.get('-webkit-background-clip')?.decl.value === 'text') return { kind: 'none' };
  if (later(image, shorthand) && resolve(image.decl.value) !== 'none') return { kind: 'image', source: image };
  const source = later(color, shorthand) ? color : shorthand;
  if (!source) return { kind: 'none' };
  const value = resolve(source.decl.value);
  if (value === null) return { kind: 'unknown', source };
  if (/(gradient|url|image|image-set|element|cross-fade)\(/i.test(value)) return { kind: 'image', source };
  if (/^(none|inherit|initial|unset|revert|revert-layer)$/i.test(value)) return { kind: 'none' };
  const found = splitTop(value, ' ').map(parseColor).find(Boolean);
  if (!found) return { kind: 'unknown', source };
  return found.a === 0 ? { kind: 'none' } : { kind: 'color', color: found, source, value };
}

/** Background of the page itself in this theme: body, then html, then :root. Null when unknown. */
function pageBackground(context, theme) {
  for (const sheet of [context.sheet, ...context.sheets]) {
    for (const key of ['body', 'html', ':root']) {
      const group = sheet.groups.get(key);
      if (!group) continue;
      const { styles, resolve } = readElement({ ...context, sheet }, group, { condition: '', state: '' }, theme);
      const found = readBackground(styles, resolve);
      if (found.kind === 'color' && found.color.a === 1) return found.color;
    }
  }
  return theme === null || theme === 'light' ? WHITE : null;
}

function checkElement(context, group, entry, theme) {
  const { styles, own, lookup, resolve } = readElement(context, group, entry, theme);
  const textSource = own.get('color');
  if (!textSource) return;
  const textValue = resolve(textSource.decl.value);
  if (textValue !== null && /^(inherit|currentcolor|initial|unset|revert|revert-layer)$/i.test(textValue)) return;
  let background = readBackground(styles, resolve);
  const around = background.kind === 'none' ? ancestorBackground(context, entry, theme) : null;
  if (around) background = around;
  else if (background.kind === 'none') {
    if (!context.on) return;
    const value = createResolver((name) => lookup(name)?.decl.value)(context.on);
    const color = value === null ? null : parseToken(value);
    background = color ? { kind: 'color', color, value: context.on } : { kind: 'unknown' };
  }
  const where = {
    file: context.sheet.path, line: context.sheet.lineAt(textSource.decl.start), selector: entry.selector, theme, condition: entry.condition || undefined,
    ...(around && { inside: around.inside }),
  };
  const text = textValue === null ? null : parseColor(textValue);
  if (text?.a === 0) return;
  if (around && (!text || around.kind !== 'color' || around.color.a < 1)) return;
  if (!text || background.kind !== 'color') {
    const reason = !text ? 'text colour could not be resolved' : background.kind === 'image' ? 'background is an image or gradient' : 'background could not be resolved';
    if (once(context, ['unchecked', textSource.decl.start, reason])) context.unchecked.push({ ...where, reason });
    return;
  }
  record(context, theme, {
    ...where, large: isLargeText(styles, resolve, entry.key),
    text: side(textSource.decl, text, textValue, lookup), background: side(background.source?.decl, background.color, background.value, lookup),
  });
}

/**
 * `.card .meta` sets only a text colour, but `.card` has a background: use that. Something in between may have its own
 * background, so a failure found this way is only a warning. Returns null when nothing in the selector has one.
 */
function ancestorBackground(context, entry, theme) {
  const read = (key) => {
    const group = context.sheet.groups.get(key);
    if (!group) return { kind: 'none' };
    const { styles, resolve, lookup } = readElement(context, group, { condition: entry.condition, state: '' }, theme);
    return { ...readBackground(styles, resolve), lookup };
  };
  if (/[+~]/.test(entry.key)) return null;
  // Nearest first: the element itself (for ::before), then rules for one of its classes, then its ancestors.
  const element = entry.key.replace(/::?(before|after|marker|first-letter|first-line)$/, '');
  const gaps = [...element.matchAll(/\s*[ >]\s*(?![^([]*[)\]])/g)];
  const last = gaps.length ? element.slice(gaps.at(-1).index + gaps.at(-1)[0].length) : element;
  const candidates = [element, ...(last.match(/[.#][\w-]+/g) ?? []), ...gaps.reverse().map((gap) => element.slice(0, gap.index))];
  for (const key of candidates.filter((k) => k !== entry.key)) {
    const found = read(key);
    if (found.kind !== 'none') return { ...found, inside: key };
  }
  return null;
}

function side(decl, color, value, lookup) {
  const raw = decl?.value ?? value;
  const direct = /^var\(\s*(--[^\s,)]+)\s*(,[^]*)?\)$/i.exec(raw) ?? /^hsla?\(\s*var\(\s*(--[^\s,)]+)\s*\)\s*\)$/i.exec(raw);
  const token = direct && lookup(direct[1]) ? direct[1] : null;
  const definition = token ? lookup(token) : null;
  return {
    color, hex: toHex(color), token, decl: definition?.decl ?? decl,
    // The notation of the literal behind the variable decides how a fix is written.
    original: direct?.[0].startsWith('hsl') ? value.replace(/^hsla?\(|\)$/gi, '') : value,
    defined: definition ? { file: definition.sheet.path, line: definition.sheet.lineAt(definition.decl.start) } : null,
  };
}

function record(context, theme, pair) {
  const { level, pairs } = context;
  if (!once(context, [pair.text.decl?.start, pair.background.decl?.start, pair.line, pair.text.hex, pair.background.hex, pair.large])) return;
  const min = requiredRatio(level, pair.large);
  const { text, background } = pair;
  if (background.color.a === 1) {
    const ratio = contrast(text.color, background.color);
    if (ratio >= min) pairs.push({ ...pair, min, ratio, status: 'pass' });
    else if (pair.inside) pairs.push({ ...pair, min, ratio, status: 'warn', note: `if nothing between it and ${pair.inside} has its own background` });
    else pairs.push({ ...pair, min, ratio, status: 'fail' });
    return;
  }
  // Translucent background: certain only when it fails whatever is behind it. Contrast peaks over black or over white.
  const over = (backdrop) => contrast(text.color, composite(background.color, backdrop));
  const page = pageBackground(context, theme);
  const best = Math.max(over(WHITE), over(BLACK));
  if (text.color.a === 1 && best < min) {
    pairs.push({ ...pair, min, ratio: best, status: 'fail', note: 'at best, whatever is behind the translucent background' });
  } else if (page) {
    const ratio = over(page);
    pairs.push({ ...pair, min, ratio, status: ratio >= min ? 'pass' : 'warn', note: `if it sits on the page background ${toHex(page)}` });
  } else context.unchecked.push({ file: pair.file, line: pair.line, selector: pair.selector, theme, reason: 'translucent background over an unknown colour' });
}

function isLargeText(styles, resolve, key) {
  const heading = /(^|[\s>+~])h([1-3])$/.exec(key);
  const sizeText = styles.has('font-size') ? resolve(styles.get('font-size').decl.value) : null;
  const weightText = styles.has('font-weight') ? resolve(styles.get('font-weight').decl.value) : null;
  const found = /^(?:clamp\(\s*)?([\d.]+)(px|rem|em|pt)/i.exec(sizeText ?? '');
  const px = found ? Number(found[1]) * { px: 1, rem: 16, em: 16, pt: 4 / 3 }[found[2].toLowerCase()] : heading ? [32, 24, 18.72][heading[2] - 1] : 16;
  const bold = weightText ? /^bold/i.test(weightText) || Number(weightText) >= 700 : Boolean(heading);
  // 18pt, or 14pt bold.
  return px >= 24 || (bold && px >= 18.66);
}

/** Design-system naming conventions that promise a readable pair: --primary-foreground on --primary, --on-primary on --primary. */
function checkTokenNames(context, theme) {
  const own = new Set([...(context.sheet.tokens.get(null)?.keys() ?? []), ...(context.sheet.tokens.get(theme)?.keys() ?? [])]);
  const lookup = tokenLookup(context, theme);
  const resolve = createResolver((name) => lookup(name)?.decl.value);
  for (const name of own) {
    const found = /^--(color-)?(?:(?:(.+)-)?foreground|on-(.+))$/.exec(name);
    if (!found) continue;
    const [, prefix = '', of, on] = found;
    const partners = [`--${prefix}${on ?? of ?? 'background'}`, ...(of === 'muted' ? [`--${prefix}background`] : [])];
    for (const partner of partners.filter((p) => own.has(p))) {
      const values = [resolve(`var(${name})`), resolve(`var(${partner})`)];
      const colors = values.map((v) => (v === null ? null : parseToken(v)));
      if (colors.some((c) => !c || c.a === 0) || colors[1].a < 1) continue;
      // Tailwind re-exports --x as --color-x: the same two colours, so report them once.
      if (!once(context, ['tokens', name.replace('--color-', '--'), partner.replace('--color-', '--'), ...colors.map(toHex)])) continue;
      const [text, background] = [name, partner].map((n, i) => side({ value: `var(${n})` }, colors[i], values[i], lookup));
      record({ ...context, seen: new Set() }, theme, {
        file: text.defined.file, line: text.defined.line, selector: `${name} on ${partner}`, theme, large: false, text, background,
      });
    }
  }
}

function once({ seen }, parts) {
  const key = parts.join('|');
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

/** A shared variable gets one suggestion that works for every pair it appears in, when such a colour exists. */
function addFixes(pairs) {
  const users = { text: new Map(), background: new Map() };
  for (const pair of pairs) {
    if (pair.background.color.a < 1) continue;
    for (const role of ['text', 'background']) {
      const { decl } = pair[role];
      if (decl) users[role].set(decl, [...(users[role].get(decl) ?? []), pair]);
    }
  }
  for (const pair of pairs) {
    if (pair.status === 'pass' || pair.background.color.a < 1) continue;
    pair.fixes = rankFixes(['text', 'background'].flatMap((role) => {
      const other = role === 'text' ? 'background' : 'text';
      const { color, original, decl } = pair[role];
      const partner = ({ [other]: o, min }) => ({ color: o.color, min });
      const all = (users[role].get(decl) ?? [pair]).filter((p) => p[role].hex === pair[role].hex);
      const shared = nearestPassing(color, all.map(partner), { role, original });
      const found = shared ?? nearestPassing(color, [partner(pair)], { role, original });
      if (!found) return [];
      const pairNow = role === 'text' ? [found.color, pair.background.color] : [pair.text.color, found.color];
      return [{ change: role, value: found.value, ratio: contrast(...pairNow), distance: found.distance, onlyThisPair: !shared && all.length > 1 }];
    }));
  }
}
