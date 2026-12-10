// The source, built the way a bundler reads it: every module under src/ goes through esbuild, and any warning fails. It catches what no
// unit test reaches, such as a class with two methods of the same name (the later one silently replaces the earlier: that broke every
// room in itr 1), duplicate object keys, assigning to a constant, or importing a name a module doesn't export. And every room channel
// is one the p3p2 server takes: it closes the connection of a page that sends on any other, and the page reconnects only to be cut off
// again (a channel named "hole?" did that to every page that came back mid-hand).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const p = join(dir, d.name);
  return d.isDirectory() ? files(p) : /\.js$/.test(d.name) ? [p] : [];
});

test('every module under src/ builds with no warnings', async () => {
  const entryPoints = files('src');
  assert.ok(entryPoints.length > 40, 'found the modules');
  const result = await build({
    entryPoints,
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    outdir: 'out',
    write: false,
    logLevel: 'silent',
    external: ['three', '@p3p2/client'],
    define: { __SINGLE__: 'false', 'import.meta.env': '{}' },
    loader: { '.woff2': 'empty', '.css': 'empty' },
    // Vite's ?inline suffix: the file itself is what matters here
    plugins: [{ name: 'vite-suffix', setup(b) { b.onResolve({ filter: /\?inline$/ }, () => ({ path: 'inline', namespace: 'empty' })); b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '', loader: 'js' })); } }]
  });
  const text = result.warnings.map((w) => `${w.location ? `${w.location.file}:${w.location.line}: ` : ''}${w.text}`);
  assert.deepEqual([...new Set(text)], []);
});

test('every room channel is a name the p3p2 server takes', () => {
  // p3p2's protocol: frames.ts
  const valid = /^[A-Za-z0-9_.:$-]{1,32}$/;
  const used = new Set();
  for (const f of files('src')) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\broom\.(?:on|off|send|sendEach)\(\s*(['"`])([^'"`]*)\1/g)) used.add(m[2]);
  }
  assert.ok(used.has('hole'), 'found the channels');
  assert.deepEqual([...used].filter((c) => !valid.test(c)), []);
});
