import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
const root = new URL('../../', import.meta.url);
const site = new URL('../', import.meta.url);
for (const folder of ['public/', 'src/assets/', 'src/content/docs/docs/']) {
  await mkdir(new URL(folder, site), { recursive: true });
}
for (const name of ['balans-logo.png', 'balans-mark.png']) {
  const input = new URL('playground/public/' + name, root);
  await copyFile(input, new URL('public/' + name, site));
  await copyFile(input, new URL('src/assets/' + name, site));
}
const spec = await readFile(new URL('SPEC.md', root), 'utf8');
const body = spec.replace(/^# Balans Language Specification[^\n]*\n/, '').replace(/^~~~ebnf$/gm, '~~~text').replace(/^\x60\x60\x60ebnf$/gm, '\x60\x60\x60text');
await writeFile(new URL('src/content/docs/docs/spec.md', site),
  '---\ntitle: Language specification\ndescription: Formal Balans grammar, validation, runtime semantics and CLI contract.\neditUrl: https://github.com/kodel-dev/balans/edit/main/SPEC.md\n---\n\nThis page is generated directly from [SPEC.md](https://github.com/kodel-dev/balans/blob/main/SPEC.md). The language and report schema version is 0.1.0.\n' + body);
