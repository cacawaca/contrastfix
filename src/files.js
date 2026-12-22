import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname } from 'node:path';

const SKIP = new Set(['node_modules', 'dist', 'build', 'coverage', 'vendor', 'out']);

/** Expand files and folders into a sorted list of files. Files named explicitly are taken whatever their extension is. */
export function listFiles(paths, extensions) {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = dir === '.' ? entry.name : `${dir.replace(/[\\/]+$/, '')}/${entry.name}`;
      if (entry.isDirectory()) { if (!SKIP.has(entry.name) && !entry.name.startsWith('.')) walk(path); }
      else if (entry.isFile() && extensions.has(extname(entry.name).toLowerCase()) && !/\.min\.css$/i.test(entry.name)) files.push(path);
    }
  };
  for (const path of paths) {
    const stats = statSync(path, { throwIfNoEntry: false });
    if (!stats) throw Object.assign(new Error(`${path}: no such file or folder`), { code: 'ENOENT', path, syscall: 'stat' });
    if (stats.isDirectory()) walk(path);
    else files.push(path);
  }
  return [...new Set(files)];
}

/** Read text as UTF-8, or UTF-16 LE when the file says so. */
export function readText(path) {
  const bytes = readFileSync(path);
  return bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString('utf16le') : bytes.toString('utf8');
}
