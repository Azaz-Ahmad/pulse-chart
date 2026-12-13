# Benchmarks

## Method

Node benchmark run through Vitest. Each operation was measured once in this run; update percentiles use 10,000 individual update timings.

## Node results

| Operation | Milliseconds |
| --- | ---: |
| setHistory 10k | 28.96 |
| setHistory 100k | 88.10 |
| applyUpdate p50 (10k) | 3.3837 |
| applyUpdate p95 (10k) | 9.2613 |
| buildRenderModel 1k stored | 29.54 |
| buildRenderModel 100k stored | 1.07 |
| resample 1m to 1h (100k) | 25.76 |

Machine and Node version should be recorded alongside future runs. These measurements cover core data and render-model work only; they do not measure browser painting, DOM events, device-pixel-ratio changes, network latency, or renderer-canvas throughput.

## Browser method

Open [browser.html](../benchmarks/browser.html), let the scripted five-second pan and zoom complete, and paste the printed p50/p95/max frame times and dropped-frame count here.
