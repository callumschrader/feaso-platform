import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    setupFiles: ["./tests/no-paid-api.ts"],
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "tests/**/*.unit.test.ts"],
  },
});
