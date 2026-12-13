import { defineConfig } from "vite";

/** Proxies feed traffic in development so the browser never needs the server port or API key. */
export default defineConfig({
  server: {
    proxy: {
      "/stream": { target: "ws://localhost:8787", ws: true },
      "/history": "http://localhost:8787",
      "/chaos": "http://localhost:8787",
    },
  },
});
