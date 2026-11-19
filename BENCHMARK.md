# Rendering profile and benchmark

## Desktop and phone image quality

Compared the same 19×19 position in Chrome with the old 1,432 px cap, native 2× rendering with the original sprites, and native 2× rendering with newly rendered lossless sprites. Native rendering helped the grid and coordinate edges. The 240 px sprites made shell lines and stone silhouettes clearer than the 120 px versions at that desktop size. They were ray-rendered with the same camera and lighting at 4×, then downsampled, not enlarged from the old sprites.

| Display | CSS width | Backing width | Stone assets |
| --- | ---: | ---: | --- |
| Retina desktop (2×) | 820 px | 1,640 px | 240 px, loaded on demand |
| Phone comparison (3× emulated) | 350 px | 1,050 px | Original 120 px |

The canvas caps backing width at 2,048 px to limit memory. This covers a 1,024 px board at 2×; very large or highly zoomed boards can still upscale beyond the cap. The two RGBA backing surfaces take about 20.7 MiB at 1,640 px (previously 15.8 MiB at 1,432 px), 8.5 MiB in the phone comparison, or at most about 32.4 MiB at the cap, before browser overhead. The optional sprite module is about 61 KiB Brotli; it is not fetched for the tested phone-sized 19×19 board. The threshold is based on the drawn stone, not device type, so a phone showing a 9×9 board can also load the larger sprites. The full wood artwork is unchanged.

## Hover-only cache: measured result

The renderer now builds a settled-stone cache on pointer movement, reusing the existing grid canvas. New positions take the direct draw path. The preview and marks still draw in the original order.

| Headed Chrome, 720 CSS px at 2× | Before | After |
| --- | ---: | ---: |
| Dense hover, mean renderer main-frame work | 1.49 ms | 0.67 ms |
| Dense hover, p95 draw submission | 1.0 ms | 0.5 ms |
| Dense replay, mean renderer main-frame work | 1.62 ms | 1.61 ms |
| Dense replay, median / p95 draw submission | 0.5 / 0.7 ms | 0.5 / 0.8 ms |

The settled-stone cache reduced dense-hover main-frame work by about 55% in this paired run. No new canvas was allocated. The four sprites are now lossless WebP, with identical decoded pixels and 11.7 KiB less Brotli-compressed artwork. The wood is unchanged.

## Headed Chrome trace: no forced readback

Chrome 157 on an Apple M2 Pro, 720 CSS-pixel board, 60 Hz. The trace covers 120 updates paced by `requestAnimationFrame` after 15 warmups. Hover uses synthetic pointer events that move between intersections. Replay replaces positions with 172–219 stones. The first three traces at 2× took **9–14 ms to import** and **24–32 ms to mount**, over loopback. Mount includes artwork decode and the initial draw submission, not display presentation. Chrome's decode-worker event accounted for about **11–12 ms of aggregate work** before the steady-state window; that is not an additive slice of mount time.

| Baseline at 2× | Sparse hover (24 stones) | Dense hover (220 stones) | Dense replay |
| --- | ---: | ---: | ---: |
| Synchronous submission, median / p95 | 0.30 / 0.60 ms | 0.50 / 0.80 ms | 0.40–0.60 / 0.80 ms |
| Renderer main-frame task, mean | 0.95 ms | 1.64 ms | 1.48 ms |
| ↳ Raster command preparation on renderer, mean | 0.14 ms | 0.58 ms | 0.49 ms |
| GPU process raster decode / end-raster, mean | 0.13 / 0.27 ms | 0.46 / 0.40 ms | 0.37 / 0.32 ms |
| GPU process swap-buffers event, mean | 0.47 ms | 0.40 ms | 0.37 ms |
| Frame callback interval, p95 | 17.6 ms | 17.6 ms | 17.6 ms |

The rows describe nested or concurrent work, so **do not add them**. GPU process trace durations are CPU-side events, not GPU hardware time. Callback intervals are a pacing check, not click-to-photon latency. No baseline interval exceeded 25 ms in these runs. A 1× dense-hover run had about the same headed trace costs (1.76 ms renderer main-frame task), even though backing canvases are much larger at 2×.

### What the isolation runs found

| Dense 2× hover variant | Submission median | Renderer main-frame task, mean | Renderer raster command prep, mean |
| --- | ---: | ---: | ---: |
| Unchanged | 0.50 ms | 1.64 ms | 0.58 ms |
| Skip settled stones; keep preview, backdrop copy, and markers | 0.20 ms | 0.78 ms | 0.05 ms |
| Skip backdrop copy only | 0.60 ms | 1.73 ms | 0.58 ms |
| Skip the last-move marker only | 0.60 ms | 1.95 ms | 0.69 ms |
| Cache the completed scene | 0.20 ms | 0.65 ms | 0.05 ms |

Skipping settled stones changes the pixels, so the difference is a workload comparison, not an exact per-stage timer. It identifies the biggest tested cost: issuing, preparing, and rasterizing repeated stone draws. Skipping the backdrop copy or marker did not show a gain. The wood and grid are already cached at a steady size, and the trace recorded no layout events during these steady-state loops.

**The prototype is not a replay optimization.** It rebuilt the scene cache on every new position, then copied it. Headed replay submission increased from **0.4–0.6 ms to 1.2–1.5 ms**, with p95 rising from **0.8 to 1.8 ms** across two runs. That reverses the headless forced-readback result below. Only build a hover cache when useful; keep the direct render path for changing positions.

## Headless benchmark: forced readback

Chrome 157, headless, on an Apple M2 Pro. The board is 720 CSS pixels wide. Each result is the median of five batch averages after warming up. The harness forces a one-pixel canvas readback after each operation so it measures more than command submission. This can change Chrome's Canvas 2D backend; these are comparisons within the harness, not display latency or mobile frame rates.

| Device pixel ratio | Workload | Original renderer | Eager cache prototype |
| --- | --- | ---: | ---: |
| 1× | Hover, 24 stones | 0.88 ms | 0.60 ms |
| 1× | Hover, 220 stones | 2.98 ms | 0.59 ms |
| 1× | Replay, 172–219 stones | 2.73 ms | 1.61 ms |
| 2× | Hover, 24 stones | 3.34 ms | 2.25 ms |
| 2× | Hover, 220 stones | 10.16 ms | 2.59 ms |
| 2× | Replay, 172–219 stones | 9.22 ms | 3.06 ms |

For the two baseline runs, module import took 7–9 ms and mounting through the first readback took 28–31 ms over a loopback server. Those are single samples per pixel ratio, not network load estimates.

## Original recommendations

1. **Avoid repainting settled stones for pointer-only updates.** Keep direct rendering for new positions; build a reusable scene lazily on the first hover after a position change, or isolate the transient preview on an overlay if measurements justify the extra surface. Invalidate on frame or size changes and preserve mark-over-preview ordering. Re-run both headed hover and replay; aim for at least 30% less renderer main-frame work in dense hover with no replay p95 regression. Consider coalescing pointer bursts to one paint per animation frame if actual input traces show multiple redraws per frame.
2. **Encode the four stone sprites as lossless WebP.** The renderer modules total 136,861 bytes when separately Brotli-compressed at Node's defaults. The embedded artwork accounts for 132,810 bytes (97%). Lossless re-encoding reduced the artwork module to 120,935 bytes, saving 11.6 KiB. A decoded pixel comparison found no differences for any of the four sprites.
3. **Offer smaller wood only when the backing resolution fits.** A 900-pixel wood image plus lossless sprites reduced the artwork module to 43,313 Brotli bytes (42.3 KiB). Keep the original 1800-pixel image for larger or high-density boards. To actually save transfer bytes, load just the chosen asset; putting both variants in the same module defeats the purpose. Check grain quality on phones and avoid lowering the resolution of the live grid and marks.

4. **Validate on a real phone or slower laptop before adding complexity.** Check 60 Hz pacing and startup on a cold network load. One RGBA backing surface at 1440×1240 is about 6.8 MiB; the two existing surfaces are about 13.6 MiB before decoded artwork or browser copies. Treat any additional full-size layer as a memory cost. Keep Canvas 2D and the public API for now; the measurements do not justify WebGL or workers.

## Reproduce the measurements

Serve the repository with `python3 -m http.server 8768 --bind 127.0.0.1`. For a headed trace, open `/test/profile.html`, record in Chrome's Performance panel, and run `await window.profile('dense', 120)` in the console drawer. Use a fresh navigation for each run. Other workloads are `sparse` and `replay`. Inspect the span between the `goban-start` and `goban-end` timing marks. The isolation variants were local substitutions for the duration of the trace only.

For forced readback, open `/test/benchmark.html` in Chrome, and evaluate `await window.benchmark()` once after a fresh navigation. Use a viewport at least 750 CSS pixels wide and compare at the same device pixel ratio. The fixture benchmarks the checked-out renderer; the cached-frame prototype is not part of the shipped source.
