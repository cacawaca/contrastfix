import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/contrastfix.js', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

test('two colours', () => {
  const fail = run('#777', '#fff');
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /4\.48:1 {2}fails AA[^]*#767676/);
  assert.equal(run('#777', '#fff', '--large').status, 0);
  assert.equal(run('black', 'white', '--level', 'aaa').status, 0);
  assert.equal(JSON.parse(run('#777', '#fff', '--json').stdout).fixes[0].value, '#767676');
});

test('files, folders and bad usage', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'contrastfix-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const css = '.кнопка { color: #aaa; background: #fff }\r\n';
  mkdirSync(join(dir, 'node_modules'));
  writeFileSync(join(dir, 'node_modules', 'x.css'), css);
  writeFileSync(join(dir, 'ok.css'), '\uFEFF.a { color: #000; background: #fff }');
  assert.equal(run(dir).status, 0);
  writeFileSync(join(dir, 'a.css'), css);
  writeFileSync(join(dir, 't.json'), '\uFEFF{"ink":"#777","pairs":[{"text":"{ink}","background":"#fff"}]}');
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL 1: \.кнопка/);
  assert.equal(readFileSync(join(dir, 'a.css'), 'utf8'), css);
  assert.equal(run(join(dir, 't.json')).status, 1);
  const json = JSON.parse(run(dir, '--json').stdout);
  assert.deepEqual(json.pairs.map((p) => p.status), ['fail', 'pass']);

  writeFileSync(join(dir, 'bad.json'), '{');
  for (const args of [[], ['--nope'], ['#zzz', '#fff'], ['#fff'], ['missing.css'], [join(dir, 'bad.json')], [dir, '--level', 'b'], [dir, '--on', 'nope']]) {
    const bad = run(...args);
    assert.equal(bad.status, 2, args.join(' '));
    assert.ok(bad.stderr);
    assert.doesNotMatch(bad.stderr, /\n\s+at /);
  }
  assert.equal(run('--help').status, 0);
  assert.match(run('--version').stdout, /^\d+\.\d+\.\d+\n$/);
});
