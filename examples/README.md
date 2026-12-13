# Pulse Chart examples

Start the allow-listed examples server:

```sh
pnpm examples
```

Open `http://127.0.0.1:3000/examples/vanilla-js.html`. The server exposes only `examples/`, `benchmarks/`, and `/lib/` (mapped to `packages/chart/dist/`), and rejects dotfiles. `vanilla-js.html` uses the IIFE distribution, `multiple-instances.html` demonstrates independent charts, and `iframe-embed.html` shows mobile and desktop embedding. `typescript.ts` is a typed public-API usage snippet.
