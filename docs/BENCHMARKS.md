# Benchmarks

## Method

Node benchmark run through Vitest. Each operation was measured once in this run; update percentiles use 10,000 individual update timings.

## Node results

| Operation | Milliseconds |
| --- | ---: |
| setHistory 10k | 20.25 |
| setHistory 100k | 67.52 |
| applyUpdate p50 (10k) | 2.4541 |
| applyUpdate p95 (10k) | 6.4284 |
| buildRenderModel 1k stored | 21.80 |
| buildRenderModel 100k stored | 4.81 |
| resample 1m to 1h (100k) | 9.67 |

Machine and Node version should be recorded alongside future runs. These measurements cover core data and render-model work only; they do not measure browser painting, DOM events, device-pixel-ratio changes, network latency, or renderer-canvas throughput.

## Browser method

Open [browser.html](../benchmarks/browser.html), let the scripted five-second pan and zoom complete, and paste the printed p50/p95/max frame times and dropped-frame count here.
