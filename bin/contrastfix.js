#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { listFiles, readText } from '../src/files.js';
import { checkCss, checkPair, checkTokens, formatRatio, parseColor } from '../src/index.js';

const USAGE = `contrastfix - check text contrast (WCAG 2.2) and get the nearest colour that passes

Usage:
  contrastfix "#777" "#fff"        text colour, background colour
  contrastfix styles.css src/      pairs found in .css, .html, .vue, .svelte and .astro files
  contrastfix tokens.json          pairs listed in a JSON file:
                                   { "ink": "#777", "pairs": [{ "text": "{ink}", "background": "#fff" }] }

Options:
  --level <aa|aaa>   aa needs 4.5:1 (large text 3:1), aaa needs 7:1 (4.5:1). Default aa
  --large            two colours: treat the text as large (24px, or 18.66px bold)
  --on <colour>      CSS: check rules that set only a text colour against this background,
                     for example --on "var(--bg)"
  --all              also list pairs that pass and rules that could not be checked
  --json             machine-readable output
  --help, --version

Put /* contrastfix: ignore */ inside a rule or right above it to skip it. Files are never changed.

Exit codes: 0 every checked pair passes, 1 a pair fails, 2 bad usage or unreadable input.
`;

class UsageError extends Error {}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      level: { type: 'string', default: 'aa' }, large: { type: 'boolean' }, on: { type: 'string' }, all: { type: 'boolean' },
      json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help) { process.stdout.write(USAGE); return 0; }
  if (values.version) {
    console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
    return 0;
  }
  const level = values.level.toUpperCase();
  if (!['AA', 'AAA'].includes(level)) throw new UsageError('--level must be aa or aaa');
  if (!positionals.length) throw new UsageError('nothing to check');
  if (positionals.length === 2 && positionals.some(parseColor) || positionals.some((p) => p.startsWith('#'))) {
    if (positionals.length !== 2) throw new UsageError('give two colours: text, then background');
    return runPair(positionals, { level, large: values.large }, values);
  }
  if (values.on && !/^var\(/i.test(values.on) && !parseColor(values.on)) throw new UsageError(`--on: not a colour: ${values.on}`);
  return runFiles(positionals, level, values);
}

function runPair([text, background], options, { json }) {
  let result;
  try {
    result = checkPair(text, background, options);
  } catch (error) {
    if (error instanceof RangeError) throw new UsageError(error.message);
    throw error;
  }
  if (json) console.log(JSON.stringify(result, null, 2));
  else {
    const shown = result.shown ? ` (shown as ${result.shown})` : '';
    console.log(`${text}${shown} on ${background}  ${formatRatio(result.ratio)}:1  ${verdict(result, options.level)}`);
    printFixes(result.fixes);
  }
  return result.status === 'pass' ? 0 : 1;
}

const verdict = ({ status, min }, level) => `${status === 'pass' ? 'passes' : 'fails'} ${level}, needs ${min}:1`;

function printFixes(fixes, indent = '  ') {
  fixes.forEach((fix, i) => {
    const what = fix.change === 'text' ? 'text      ' : 'background';
    const note = `${i === 0 && fixes.length > 1 ? ', smaller change' : ''}${fix.onlyThisPair ? ', only here: another pair with this value needs a different one' : ''}`;
    console.log(`${indent}${what} -> ${fix.value}  (${formatRatio(fix.ratio)}:1${note})`);
  });
}

function runFiles(paths, level, values) {
  const files = listFiles(paths, new Set(['.css', '.pcss', '.html', '.htm', '.vue', '.svelte', '.astro']));
  const tokenFiles = files.filter((f) => /\.json$/i.test(f));
  const report = checkCss(files.filter((f) => !tokenFiles.includes(f)).map((path) => ({ path, text: readText(path) })), { level, on: values.on });
  for (const file of tokenFiles) {
    try {
      report.pairs.push(...checkTokens(JSON.parse(readText(file).replace(/^\uFEFF/, '')), { level }).map(({ name, ...p }) => ({ file, selector: name, theme: null, ...p })));
    } catch (error) {
      if (error instanceof RangeError || error instanceof SyntaxError) throw new UsageError(`${file}: ${error.message}`);
      throw error;
    }
  }
  if (!files.length) throw new UsageError('no .css, .html, .vue, .svelte or .astro files found');
  const failed = report.pairs.filter((p) => p.status === 'fail');
  if (values.json) console.log(JSON.stringify(toJson(report), null, 2));
  else printReport(report, level, values.all);
  return failed.length ? 1 : 0;
}

const colorName = ({ token, value, hex }) => {
  const name = token ?? (value?.startsWith('{') ? value : null);
  return name ? `${hex} (${name})` : hex;
};

function printReport({ pairs, unchecked }, level, all) {
  const label = { fail: 'FAIL', warn: 'MAYBE', pass: 'ok' };
  let file = null;
  for (const pair of pairs.filter((p) => all || p.status !== 'pass')) {
    if (pair.file !== file) console.log(`${file === null ? '' : '\n'}${file = pair.file}`);
    const line = pair.line ? `${pair.line}: ` : '';
    console.log(`  ${label[pair.status]} ${line}${pair.selector}${pair.theme ? ` [${pair.theme}]` : ''}${pair.condition ? ` ${pair.condition}` : ''}`);
    console.log(`       ${colorName(pair.text)} on ${colorName(pair.background)}  ${formatRatio(pair.ratio)}:1, needs ${pair.min}:1${pair.large ? ' (large text)' : ''}${pair.note ? `, ${pair.note}` : ''}`);
    printFixes(pair.fixes ?? [], '       ');
  }
  if (all && unchecked.length) {
    console.log('\nNot checked:');
    for (const u of unchecked) console.log(`  ${u.file}:${u.line} ${u.selector}${u.theme ? ` [${u.theme}]` : ''}: ${u.reason}`);
  }
  const count = (status) => pairs.filter((p) => p.status === status).length;
  const more = [count('warn') && `${count('warn')} may fail`, unchecked.length && `${unchecked.length} not checked${all ? '' : ' (--all lists them)'}`].filter(Boolean);
  if (pairs.some((p) => all || p.status !== 'pass')) console.log('');
  console.log(`${pairs.length} colour pair${pairs.length === 1 ? '' : 's'}, ${count('fail')} fail WCAG ${level}${more.length ? `, ${more.join(', ')}` : ''}.`);
  if (!pairs.length) console.log('Pairs are found where one element gets both a text and a background colour. Try --on "<page background>".');
}

function toJson({ pairs, unchecked }) {
  const side = ({ hex, token, value, defined }) => ({ hex, token: token ?? undefined, value, defined: defined ?? undefined });
  return { pairs: pairs.map((p) => ({ ...p, text: side(p.text), background: side(p.background) })), unchecked };
}

try {
  process.exitCode = main();
} catch (error) {
  process.exitCode = 2;
  if (error instanceof UsageError || error.code?.startsWith('ERR_PARSE_ARGS')) console.error(`${error.message}\n\n${USAGE}`);
  else if (error.syscall) console.error(`contrastfix: ${error.code === 'ENOENT' ? `no such file or folder: ${error.path}` : error.message}`);
  else console.error(error);
}
