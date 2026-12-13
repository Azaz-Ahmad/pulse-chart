import { defineConfig } from "vite";

/** Builds the browser distribution while keeping declarations produced by tsc. */
export default defineConfig({
  build: {
    emptyOutDir: false,
    lib: {
      entry: "src/index.ts",
      name: "PulseChart",
      formats: ["es", "iife"],
      fileName: (format) => format === "iife" ? "pulse-chart.iife.js" : "index.js",
    },
    rollupOptions: {
      output: {
        extend: false,
      },
    },
  },
});
