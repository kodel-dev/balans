import { cp, mkdir, stat, readdir, readFile, writeFile } from 'node:fs/promises';
const src = new URL('../../playground/dist/', import.meta.url);
const dst = new URL('../dist/play/', import.meta.url);
if (!(await stat(new URL('index.html', src))).isFile()) throw new Error('Playground build missing');
await mkdir(dst, { recursive: true });
await cp(src, dst, { recursive: true, force: true });
console.log('Integrated Playground at /play/');

// Starlight prefixes manual sidebar links (and derived pagination) with the locale.
// The Playground is one shared route, so normalize these exact links in the static output.
const localizedDocsDir = new URL('../dist/id/docs/', import.meta.url);
let normalizedLinks = 0;
for (const name of await readdir(localizedDocsDir, { recursive: true })) {
  if (!name.endsWith('index.html')) continue;
  const file = new URL(name, localizedDocsDir);
  const html = await readFile(file, 'utf8');
  const matches = html.match(/\bhref="\/id\/play\/"/g);
  if (!matches) continue;
  await writeFile(file, html.replaceAll('href="/id/play/"', 'href="/play/?lang=id"'));
  normalizedLinks += matches.length;
}
console.log('Direct Indonesian Playground navigation links:', normalizedLinks);
