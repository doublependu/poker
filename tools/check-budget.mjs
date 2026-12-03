// Fails the build when what loads before play grows past the budget: index.html and the scripts and styles it loads, gzipped.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = Number(process.env.BUDGET_KB ?? 260);
const dist = new URL('../dist/', import.meta.url).pathname;
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
let total = gzipSync(html).length;
const rows = [['index.html', gzipSync(html).length]];
for (const ref of refs) {
  const size = gzipSync(readFileSync(join(dist, ref))).length;
  total += size;
  rows.push([ref, size]);
}
const lazy = readdirSync(join(dist, 'assets')).filter((f) => !refs.includes(`assets/${f}`)).map((f) => [f, statSync(join(dist, 'assets', f)).size, gzipSync(readFileSync(join(dist, 'assets', f))).length]);
for (const [name, size] of rows) console.log(`before play  ${(size / 1024).toFixed(1).padStart(7)} KB gz  ${name}`);
for (const [name, , gz] of lazy) console.log(`lazy         ${(gz / 1024).toFixed(1).padStart(7)} KB gz  ${name}`);
console.log(`total before play: ${(total / 1024).toFixed(1)} KB gzip (budget ${BUDGET_KB} KB)`);
if (total / 1024 > BUDGET_KB) {
  console.error('Over budget.');
  process.exit(1);
}
