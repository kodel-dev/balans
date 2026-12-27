import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
const output = new URL('../dist/', import.meta.url);
const repo = new URL('../../', import.meta.url);
const paths = ['', 'docs/getting-started/', 'docs/language/', 'docs/simulation/', 'docs/examples/', 'docs/cli-and-api/', 'docs/spec/', 'play/'];
let checks = 0;
for (const route of paths) {
  const html = await readFile(new URL(route + 'index.html', output), 'utf8');
  assert.match(html, /<title>/);
  assert.match(html, /rel="canonical"/);
  assert.match(html, /og:image/);
  assert.match(html, /twitter:card/);
  if (route !== 'play/') assert.match(html, /<h1[ >]/);
  checks++;
}
const docs = await readFile(new URL('docs/examples/index.html', output), 'utf8');
for (const name of ['rpg_shop', 'idle_tycoon', 'gacha_pity']) {
  const source = await readFile(new URL('examples/' + name + '.econ', repo), 'utf8');
  const target = '/play/#code=' + Buffer.from(source, 'utf8').toString('base64url');
  assert.ok(docs.includes(target), 'Missing exact share code for ' + name);
  checks++;
}
const landing = await readFile(new URL('index.html', output), 'utf8');
assert.ok(landing.includes("location.hash.startsWith('#code=')") && landing.includes("location.replace('/play/'"));
assert.ok(landing.includes('49.2') && landing.includes('@core-dev-group/balans'));
assert.ok(landing.includes('/docs/getting-started/'));
assert.match(landing, /<meta\b(?=[^>]*name="google-site-verification")(?=[^>]*content="[A-Za-z0-9_-]+")[^>]*>/);
checks += 4;
const spec = await readFile(new URL('docs/spec/index.html', output), 'utf8');
assert.ok(spec.includes('E405') && spec.includes('Runtime Semantics') && spec.includes('Command-line interface'));
checks++;
const sitemapFiles = (await readdir(output)).filter(name => /^sitemap-\d+\.xml$/.test(name));
assert.ok(sitemapFiles.length > 0);
const sitemap = (await Promise.all(sitemapFiles.map(name => readFile(new URL(name, output), 'utf8')))).join('');
for (const path of paths) assert.ok(sitemap.includes('https://balans-lang.vercel.app/' + path), 'Not in sitemap: ' + path);
checks++;
const seo = ['robots.txt', 'sitemap-index.xml', 'og-balans.png', 'balans-logo.png', 'balans-mark.png', 'pagefind/pagefind.js', 'play/balans-logo.png'];
for (const name of seo) assert.ok((await stat(new URL(name, output))).size > 0, name);
checks += seo.length;
const play = await readFile(new URL('play/index.html', output), 'utf8');
assert.match(play, /\/play\/assets\/index-.*\.js/);
assert.ok((await readdir(new URL('play/assets/', output))).some(file => /^sim\.worker-.*\.js$/.test(file)));
checks += 2;
console.log('PASS:', checks, 'static route, SEO, pagefind, legacy hash, example and worker checks');
const idRoutes = paths.filter(path => path !== 'play/').map(path => 'id/' + path);
for (const route of idRoutes) {
  const html = await readFile(new URL(route + 'index.html', output), 'utf8');
  assert.match(html, /<html[^>]*lang="id"/);
  assert.match(html, /rel="canonical"/);
  assert.match(html, /og:image/);
  assert.ok(sitemap.includes('https://balans-lang.vercel.app/' + route));
  checks++;
}
const indo = await readFile(new URL('id/docs/examples/index.html', output), 'utf8');
for (const name of ['rpg_shop', 'idle_tycoon', 'gacha_pity']) {
  const source = await readFile(new URL('examples/' + name + '.econ', repo), 'utf8');
  assert.ok(indo.includes('/play/?lang=id#code=' + Buffer.from(source, 'utf8').toString('base64url')));
  checks++;
}
const localizedPlay = await readFile(new URL('id/play/index.html', output), 'utf8');
assert.ok(localizedPlay.includes('/play/?lang=id') && localizedPlay.includes('location.hash'));
assert.ok(!sitemap.includes('https://balans-lang.vercel.app/id/play/'));
checks += 2;
console.log('PASS:', checks, 'total static checks including Indonesian routes');

const deployment = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
assert.equal(deployment.trailingSlash, true);
checks++;

function expectMeta(html, attribute, key, content) {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(match => match[0]);
  assert.ok(metas.some(tag => tag.includes(attribute + '="' + key + '"') && tag.includes('content="' + content + '"')), 'Missing meta ' + key + ': ' + content);
  checks++;
}
for (const [attribute, key, content] of [
  ['property', 'og:site_name', 'Balans'],
  ['property', 'og:image:width', '1200'],
  ['property', 'og:image:height', '630'],
  ['property', 'og:image:alt', 'Balans game economy playground'],
  ['name', 'twitter:title', 'Balans Playground'],
  ['name', 'twitter:description', 'Run deterministic game economy models in your browser.'],
  ['name', 'twitter:image', 'https://balans-lang.vercel.app/og-balans.png'],
]) expectMeta(play, attribute, key, content);

for (const [route, opposite, alt] of [
  ['index.html', 'id_ID', 'Balans game economy simulation language'],
  ['id/index.html', 'en_US', 'Balans bahasa simulasi ekonomi game'],
]) {
  const html = await readFile(new URL(route, output), 'utf8');
  expectMeta(html, 'property', 'og:site_name', 'Balans');
  expectMeta(html, 'property', 'og:locale:alternate', opposite);
  expectMeta(html, 'property', 'og:image:alt', alt);
  assert.match(html, /<link\b(?=[^>]*rel="sitemap")(?=[^>]*href="\/sitemap-index\.xml")[^>]*>/);
  checks++;
}

for (const route of [...paths.filter(path => path.startsWith('docs/')), ...idRoutes.filter(path => path.startsWith('id/docs/'))]) {
  const html = await readFile(new URL(route + 'index.html', output), 'utf8');
  expectMeta(html, 'property', 'og:image:width', '1200');
  expectMeta(html, 'property', 'og:image:height', '630');
  const isId = route.startsWith('id/');
  assert.ok(html.includes(isId ? 'href="/play/?lang=id"' : 'href="/play/"'), 'Missing direct Playground navigation: ' + route);
  assert.ok(!html.includes('href="/id/play/"'), 'Playground crawl hop: ' + route);
  checks++;
}

const site = 'https://balans-lang.vercel.app/';
const expectedUrls = [...paths, ...idRoutes].map(path => site + path).sort();
const entries = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(match => match[1]);
const locations = entries.map(entry => entry.match(/<loc>(.*?)<\/loc>/)?.[1]);
assert.equal(entries.length, 15, 'Expected 15 canonical sitemap URLs');
assert.deepEqual([...locations].sort(), expectedUrls, 'Missing, duplicated or unexpected sitemap URL');
assert.match(sitemap, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/);
checks += 3;
for (const entry of entries) {
  const loc = entry.match(/<loc>(.*?)<\/loc>/)[1];
  const links = [...entry.matchAll(/<xhtml:link\b[^>]*>/g)].map(match => {
    const attrs = Object.fromEntries([...match[0].matchAll(/([\w:-]+)="([^"]*)"/g)].map(attr => [attr[1], attr[2]]));
    assert.equal(attrs.rel, 'alternate');
    return [attrs.hreflang, attrs.href];
  });
  if (loc === site + 'play/') {
    assert.deepEqual(links, [], 'Shared Playground has no separate indexed locale route');
  } else {
    const path = loc.slice(site.length).replace(/^id\//, '');
    assert.deepEqual(links.sort(([a], [b]) => a.localeCompare(b)), [
      ['en', site + path],
      ['id', site + 'id/' + path],
    ], 'Missing reciprocal language links for ' + loc);
  }
  checks++;
}
const idGettingStarted = await readFile(new URL('id/docs/getting-started/index.html', output), 'utf8');
assert.match(idGettingStarted, /<a\b(?=[^>]*href="\/play\/\?lang=id")(?=[^>]*rel="prev")[^>]*>/);
const enGettingStarted = await readFile(new URL('docs/getting-started/index.html', output), 'utf8');
assert.match(enGettingStarted, /<a\b(?=[^>]*href="\/play\/")(?=[^>]*rel="prev")[^>]*>/);
assert.match(localizedPlay, /<meta\b(?=[^>]*name="robots")(?=[^>]*content="noindex)[^>]*>/);
checks += 3;
console.log('PASS:', checks, 'total static checks including SEO audit (15 canonical URLs, 7 reciprocal EN/ID pairs)');
