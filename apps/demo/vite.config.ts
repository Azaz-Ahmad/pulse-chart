import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";

/** Proxies feed traffic in development so the browser never needs the server port or API key. */
export default defineConfig({
  resolve: {
    alias: {
      "@pulse/core": fileURLToPath(new URL("../../packages/core/src/index.ts", import.meta.url)),
      "@pulse/chart": fileURLToPath(new URL("../../packages/chart/src/index.ts", import.meta.url)),
      "@pulse/feed": fileURLToPath(new URL("../../packages/feed/src/index.ts", import.meta.url)),
      "@pulse/renderer-canvas": fileURLToPath(new URL("../../packages/renderer-canvas/src/index.ts", import.meta.url)),
    },
  },
  server: {
    proxy: {
      "/stream": { target: "ws://localhost:8787", ws: true },
      "/history": "http://localhost:8787",
      "/chaos": "http://localhost:8787",
      "/ask": "http://127.0.0.1:8787",
      "/health": "http://127.0.0.1:8787",
    },
  },
});
