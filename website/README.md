# Balans website

Independent static Astro/Starlight site and integrated browser Playground. The root language package and Playground dependency manifests remain separate.

## Local preview

From the repository root:

```sh
npm ci --prefix playground
npm ci --prefix website
npm --prefix website run build
npm --prefix website test
npm --prefix website run preview -- --port 4180
```

Node.js 22.23.4 or newer is required for the site build. The root Balans package still supports Node.js 20+.

Routes: `/` and `/id/` are the English and Indonesian landings; `/docs/*` and `/id/docs/*` are static searchable documentation. `/play/` runs the existing browser worker, with `?lang=id` for Indonesian UI. Legacy root `#code=` URLs forward to Playground without altering the encoded source.

The formal English specification is generated from root SPEC.md; the Indonesian reference summarizes the contract and links to the normative original. Example code is imported from root examples, not copied. No cloud backend or telemetry is needed.

## Production build configuration

For an authorized deployment of this website, use project root `website`, include source files outside the root directory, install command `npm ci && npm ci --prefix ../playground`, build command `npm run build`, and output directory `dist`. The existing production Playground must not be replaced until the integrated site is reviewed. The website's dependencies and output never enter the npm package tarball.
