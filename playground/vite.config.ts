import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

function location(relative: string): string {
  return decodeURIComponent(new URL(relative, import.meta.url).pathname).replace(/^\/([a-zA-Z]:)/, "$1");
}

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@balans/core": location("../src/index.ts") } },
  base: "./",
  server: {
    host: "127.0.0.1",
    fs: {
      allow: [location("."), location("../src"), location("../examples")],
      deny: ["**/.env*", "**/.git/**", "**/PROGRESS.md", "**/HANDOFF.md", "**/AGENTS.md", "**/src/cli.ts"],
    },
  },
  build: { target: "es2022" },
  worker: { format: "es" },
});
