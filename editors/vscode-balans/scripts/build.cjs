"use strict";
const esbuild = require("esbuild");
const path = require("node:path");

esbuild.build({
  absWorkingDir: path.resolve(__dirname, ".."),
  entryPoints: { extension: "src/extension.mjs", "sim-worker": "src/sim-worker.mjs" },
  bundle: true, platform: "node", format: "cjs",
  target: "node18", external: ["vscode"], outdir: "dist",
  outExtension: { ".js": ".cjs" }, minify: false, sourcemap: false,
  legalComments: "eof"
}).catch(error => { console.error(error); process.exitCode = 1; });
