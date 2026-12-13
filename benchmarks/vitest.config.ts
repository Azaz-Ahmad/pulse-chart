import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["benchmarks/core.bench.ts"],
    environment: "node",
  },
});
