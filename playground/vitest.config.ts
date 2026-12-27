import { defineConfig } from "vitest/config";

const corePath = decodeURIComponent(new URL("../src/index.ts", import.meta.url).pathname).replace(/^\/([a-zA-Z]:)/, "$1");

export default defineConfig({
  resolve: { alias: { "@balans/core": corePath } },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
});
