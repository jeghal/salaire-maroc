import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

const root = new URL('../public/',import.meta.url);

test('every published file is available offline and served locally',async () => {
  const worker = await readFile(new URL('sw.js',root),'utf8');
  const server = await readFile(new URL('../server.mjs',import.meta.url),'utf8');
  const saved = [...worker.match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'\.\/([^']*)'/g)].map(match => match[1] || 'index.html');
  const published = (await readdir(root)).filter(name => name !== 'sw.js');
  assert.deepEqual([...saved].sort(),published.filter(name => name !== 'apple-touch-icon.png').sort());
  for (const name of [...published,'sw.js']) assert.ok(server.includes("['" + name + "'"),name + ' is missing from server.mjs');
});

test('the manifest names icons that exist',async () => {
  const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest',root),'utf8'));
  const files = await readdir(root);
  for (const icon of manifest.icons) assert.ok(files.includes(icon.src.slice(2)),icon.src);
});
