// A small tolerant CSS parser: comments, strings, url(), nesting and at-rules. Every offset points into the original text.

const isIdent = (c) => c !== undefined && /[\w-]/.test(c);

function skipString(text, start) {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === text[start]) return i + 1;
    else if (text[i] === '\n') return i; // a broken string ends with its line
  }
  return text.length;
}

/** If a string or an unquoted url() starts at i, return the offset after it; otherwise i. */
function skipOpaque(text, i) {
  if (text[i] === '"' || text[i] === "'") return skipString(text, i);
  if ((text[i] === 'u' || text[i] === 'U') && !isIdent(text[i - 1]) && /^url\(\s*[^\s"']/i.test(text.slice(i, i + 40))) {
    const end = text.indexOf(')', i);
    return end < 0 ? text.length : end + 1;
  }
  return i;
}

/** Replace comments with spaces, keeping length and line breaks. */
function maskComments(source) {
  const comments = [];
  let out = '';
  let kept = 0;
  for (let i = 0; i < source.length; ) {
    if (source[i] === '\\') { i += 2; continue; }
    if (source[i] === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      const end = close < 0 ? source.length : close + 2;
      const text = source.slice(i, end);
      comments.push({ start: i, end, text });
      out += source.slice(kept, i) + text.replace(/[^\n\r]/g, ' ');
      kept = i = end;
      continue;
    }
    const next = skipOpaque(source, i);
    i = next === i ? i + 1 : next;
  }
  return { text: out + source.slice(kept), comments };
}

function lineCounter(source) {
  const starts = [0];
  for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (starts[mid] <= offset) low = mid;
      else high = mid;
    }
    return low + 1;
  };
}

function closingBrace(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; ) {
    const next = skipOpaque(text, i);
    if (next !== i) { i = next; continue; }
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i;
    i++;
  }
  return text.length;
}

/**
 * Parse into { nodes, comments, lineAt }. A node is a block:
 * { prelude, start, open, end, declarations: [{ prop, value, important, start, end, valueStart, valueEnd }], nodes }
 */
export function parseCss(source) {
  const { text, comments } = maskComments(source);
  const root = { prelude: '', start: 0, open: 0, end: text.length, declarations: [], nodes: [] };
  const stack = [root];
  let start = 0;
  let depth = 0;

  const flush = (end) => {
    const raw = text.slice(start, end);
    const found = /^\s*(--[^\s:]*|[*_]?-?[a-z][\w-]*)\s*:/i.exec(raw);
    if (found) {
      const important = /\s*!\s*important\s*$/i.exec(raw);
      const body = raw.slice(found[0].length, important ? important.index : undefined);
      const valueStart = start + found[0].length + (body.length - body.trimStart().length);
      const value = body.trim();
      stack.at(-1).declarations.push({
        prop: found[1].startsWith('--') ? found[1] : found[1].toLowerCase(), value, important: Boolean(important),
        start: start + raw.length - raw.trimStart().length, end, valueStart, valueEnd: valueStart + value.length,
      });
    }
    start = end + 1;
    depth = 0;
  };

  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if (c === '\\') { i += 2; continue; }
    const next = skipOpaque(text, i);
    if (next !== i) { i = next; continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    else if (c === ';' && depth === 0) flush(i);
    else if (c === '}') {
      flush(i);
      if (stack.length > 1) stack.pop().end = i + 1;
    } else if (c === '{') {
      const raw = text.slice(start, i);
      if (/^\s*--[^\s:]*\s*:/.test(raw)) { i = closingBrace(text, i) + 1; continue; } // --x: { ... } is a value
      const node = { prelude: raw.trim(), start: start + raw.length - raw.trimStart().length, open: i, end: text.length, declarations: [], nodes: [] };
      stack.at(-1).nodes.push(node);
      stack.push(node);
      start = i + 1;
      depth = 0;
    }
    i++;
  }
  flush(text.length);
  return { nodes: root.nodes, comments, lineAt: lineCounter(source) };
}

/** Split on a separator that is outside brackets and strings. */
export function splitTop(text, separator = ',') {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; ) {
    if (text[i] === '\\') { i += 2; continue; }
    const next = skipOpaque(text, i);
    if (next !== i) { i = next; continue; }
    if ('([{'.includes(text[i])) depth++;
    else if (')]}'.includes(text[i])) depth--;
    else if (depth === 0 && (separator === ' ' ? /\s/.test(text[i]) : text[i] === separator)) {
      parts.push(text.slice(from, i));
      from = i + 1;
    }
    i++;
  }
  parts.push(text.slice(from));
  return parts.map((p) => p.trim()).filter((p, i) => p || (separator !== ' ' && i < parts.length - 1));
}

const MAX_SELECTORS = 200; // deep nesting of long selector lists multiplies
function nestSelectors(parents, prelude) {
  const own = splitTop(prelude).map((s) => s.replace(/\s+/g, ' '));
  if (!parents.length) return own;
  return parents.flatMap((parent) => own.map((s) => (s.includes('&') ? s.replaceAll('&', parent) : `${parent} ${s}`))).slice(0, MAX_SELECTORS);
}

const KEYFRAMES = /^@(-[a-z]+-)?keyframes\b/i;
const NOT_STYLES = /^@(-[a-z]+-)?(font-face|page|property|counter-style|font-feature-values|font-palette-values|view-transition)\b/i;

/** Flat list of style rules with nesting resolved: { selectors, atRules: [{ name, params }], declarations, start, end } */
export function flattenRules(sheet, { keyframes = false } = {}) {
  const rules = [];
  const visit = (nodes, selectors, atRules) => {
    for (const node of nodes) {
      if (NOT_STYLES.test(node.prelude) || (!keyframes && KEYFRAMES.test(node.prelude))) continue;
      const at = /^@([\w-]+)\s*([^]*)$/.exec(node.prelude);
      const inner = at ? selectors : nestSelectors(selectors, node.prelude);
      const context = at ? [...atRules, { name: at[1].toLowerCase(), params: at[2].replace(/\s+/g, ' ').trim() }] : atRules;
      if (node.declarations.length) rules.push({ selectors: inner, atRules: context, declarations: node.declarations, start: node.start, end: node.end });
      visit(node.nodes, inner, context);
    }
  };
  visit(sheet.nodes, [], []);
  return rules;
}

const VAR = /(?<![\w-])var\(/i;
function findVar(value) {
  const found = VAR.exec(value);
  if (!found) return null;
  const open = found.index + found[0].length;
  let depth = 1;
  let end = open;
  for (; end < value.length; ) {
    const next = skipOpaque(value, end);
    if (next !== end) { end = next; continue; }
    if (value[end] === '(') depth++;
    else if (value[end] === ')' && --depth === 0) break;
    end++;
  }
  const inside = value.slice(open, end);
  const comma = inside.indexOf(',');
  return {
    start: found.index, end: end + 1, name: (comma < 0 ? inside : inside.slice(0, comma)).trim(),
    fallback: comma < 0 ? null : inside.slice(comma + 1).trim(),
  };
}

/** Names of all custom properties a value refers to, including those inside fallbacks. */
export function varNames(value) {
  const names = [];
  for (const found of value.matchAll(/(?<![\w-])var\(\s*(--[^\s,)]+)/gi)) names.push(found[1]);
  return names;
}

const MAX_VALUE = 20_000; // stops --a: var(--b) var(--b) chains that double at every step

/** Returns resolve(value) -> text without var(), or null when a variable is missing or part of a cycle. */
export function createResolver(lookup) {
  const cache = new Map();
  const cyclic = (name) => {
    const seen = new Set();
    const queue = varNames(lookup(name) ?? '');
    while (queue.length) {
      const next = queue.pop();
      if (next === name) return true;
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(...varNames(lookup(next) ?? ''));
    }
    return false;
  };
  const property = (name) => {
    if (!cache.has(name)) {
      const value = lookup(name);
      cache.set(name, value === undefined || cyclic(name) ? null : resolve(value));
    }
    return cache.get(name);
  };
  function resolve(value) {
    let done = '';
    let rest = value;
    for (let found = findVar(rest); found; found = findVar(rest)) {
      const replacement = property(found.name) ?? (found.fallback === null ? null : resolve(found.fallback));
      if (replacement === null || done.length > MAX_VALUE) return null;
      done += rest.slice(0, found.start) + replacement;
      rest = rest.slice(found.end);
    }
    return done + rest;
  }
  return resolve;
}

/** Keep only the contents of <style> elements; everything else becomes spaces, so offsets still match the file. */
export function onlyStyleBlocks(html) {
  const blank = (text) => text.replace(/[^\n\r]/g, ' ');
  let out = '';
  let from = 0;
  for (const found of html.matchAll(/<!--[^]*?-->|(<style\b[^>]*>)([^]*?)<\/style\s*>/gi)) {
    if (!found[1] || /\blang\s*=\s*["']?(scss|sass|less|stylus)/i.test(found[1])) continue;
    const start = found.index + found[1].length;
    out += blank(html.slice(from, start)) + found[2];
    from = start + found[2].length;
  }
  return out + blank(html.slice(from));
}
