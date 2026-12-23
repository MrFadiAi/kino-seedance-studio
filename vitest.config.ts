import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * F9 unit-test config (spec §I) — pure lib modules only, node environment,
 * no jsdom/react plugin needed. `server-only` is stubbed so server modules
 * (sculta/script.ts) import cleanly outside Next's react-server condition.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
  },
});
