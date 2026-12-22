// Which theme (light, dark, a named one) does a rule belong to, and which element is left once the theme part is removed?

const ATTRIBUTE = String.raw`\[[\w-]*(?:theme|mode|scheme|appearance)[\w-]*\s*[~|^$*]?=\s*["']?[\w-]+["']?(?:\s+i)?\s*\]`;
const CLASS = String.raw`\.(?:theme-|mode-|scheme-|is-)?(?:dark|light)(?:-?(?:theme|mode|scheme))?(?![\w\\-])`;
const MARKER = new RegExp(`${ATTRIBUTE}|${CLASS}`, 'gi');
const ONE_MARKER = new RegExp(`^(?:${ATTRIBUTE}|${CLASS})$`, 'i');
const NEGATED = /:not\(([^()]*)\)/gi;
const WRAPPED = /:(?:is|where|global|host|host-context)\(([^()]*)\)/gi;

function markerTheme(marker) {
  if (marker[0] === '.') return /dark/i.test(marker) ? 'dark' : 'light';
  const value = /=\s*["']?([\w-]+)/.exec(marker)[1].toLowerCase();
  if (/^dark|dark$/.test(value)) return 'dark';
  if (/^light|light$/.test(value)) return 'light';
  return /theme/i.test(marker) ? value : null; // [data-mode=inline] is not a theme
}

/**
 * `.dark .card` -> { theme: 'dark', base: '.card' }; `html[data-theme=dark]` -> dark, `html`.
 * `:root:not(.dark)` -> { theme: null, excluded: 'dark', base: ':root' }.
 */
export function splitTheme(selector) {
  let theme = null;
  let excluded = null;
  let base = selector.replace(NEGATED, (whole, inside) => {
    const parts = inside.split(',').map((part) => part.trim());
    if (!parts.every((part) => ONE_MARKER.test(part) && markerTheme(part))) return whole;
    excluded = markerTheme(parts[0]);
    return '';
  });
  const take = (marker) => {
    const found = markerTheme(marker);
    if (!found) return marker;
    theme = found;
    return '';
  };
  base = base.replace(WRAPPED, (whole, inside) => {
    const found = inside.split(',').map((part) => (part.match(MARKER) ?? []).map(markerTheme)[0]);
    if (!found[0] || found.some((t) => t !== found[0])) return whole;
    theme = found[0];
    return '';
  });
  base = base.replace(MARKER, take).replace(/\s+/g, ' ').trim();
  if (base !== selector) base = base.replace(/^(html|body|:root|:host) (?![>+~])/i, '') || ':root';
  return { theme, excluded, base };
}

export const isGlobal = (base) => /^(:root|html|body|:host|\*|:where\(:root\)|:root body|html body)$/i.test(base);

const TRANSPARENT_AT_RULES = new Set(['layer', 'supports', 'theme', 'scope', 'utility', 'variant', 'starting-style']);

/** One entry per selector of a flattened rule: { selector, base, theme, viaMedia, condition, layered, rule } */
export function describeRule(rule) {
  let mediaTheme = null;
  const conditions = [];
  for (const { name, params } of rule.atRules) {
    const scheme = /prefers-color-scheme\s*:\s*(dark|light)/i.exec(params);
    if (scheme) mediaTheme = scheme[1].toLowerCase();
    else if (name === 'variant' && /^(dark|light)$/.test(params)) mediaTheme = params;
    else if (!TRANSPARENT_AT_RULES.has(name)) conditions.push(`@${name} ${params}`);
  }
  const last = rule.atRules.at(-1);
  let { selectors } = rule;
  if (!selectors.length && last?.name === 'theme') selectors = [':root'];
  if (!selectors.length && last?.name === 'utility') selectors = [`.${last.params}`];
  return selectors.map((selector) => {
    const { theme, excluded, base } = splitTheme(selector);
    return {
      // Inside a dark media query, `:root:not(.dark)` still means dark; elsewhere it means light.
      selector, base, rule, theme: theme ?? mediaTheme ?? (excluded === 'dark' ? 'light' : null), viaMedia: theme === null && mediaTheme !== null,
      condition: conditions.join(' '), layered: rule.atRules.some((at) => at.name === 'layer'),
    };
  });
}
