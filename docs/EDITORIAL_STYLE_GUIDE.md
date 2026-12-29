# Editorial & Systems Visualization Style Guide

**Author:** Sandeep Alajangi  
**Target Standard:** Oxide Computer × Teenage Engineering Datasheet × IEEE Monograph / Distill.pub × Bartosz Ciechanowski  
**Core Voice:** Mechanistic, ground-up, zero-black-box, implementation-driven engineering prose. Every concept must earn its place by answering one question: *what physically breaks in memory, bandwidth, or tail latency if you remove it?*

---

## 1. The 6-Stage "End-to-End Deconstruction" Monograph Blueprint

Every technical monograph (`ENG-XXX`) follows six disciplined stages from silicon symptom to 100× cluster limits:

1. **The Illusion / Black Box**  
   Open immediately with the misleading high-level abstraction (`dist.all_reduce(grad)`, `989 TFLOP/s` on a spec sheet, a clean Python `for` decode loop) — never a generic motivational throat-clearer.
2. **What Physically Breaks If You Remove It**  
   Name the exact hardware failure mode in concrete numbers (e.g., `0.34%` Tensor Core utilization at `B = 1`, `60%–80%` contiguous KV VRAM waste, `42 ms` burned in per-op `waitUntilCompleted` sync stalls, `600K QPS` per-row lineage storms).
3. **Physical Path & Verbatim Memory / Wire Layout**  
   Show the exact struct, cache-line alignment, header layout, or C ABI boundary copied **verbatim** from a compiled source file in the repository, paired with a clickable GitHub line-range permalink (`blob/main/...#L...`) in `.code-header`. Never fabricate placeholder structs or field names.
4. **Hand-Traced Math with Tiny Numbers (`.worked-example`)**  
   Lock every equation down with a pencil-and-paper trace using tiny, verifiable numbers (1 single `4096×4096` row, 2 requests on a 4-block KV pool, 4 layers at `20 ms` vs `2 ms` DMA, 4 ranks on `[a, b, c, d]`) tracing exact bytes, virtual addresses, timestamps, and hop counts step by step.
5. **Interactive State-Machine Sandbox (`.viz-card`)**  
   Provide a zero-dependency HTML5 Canvas or orthographic SVG instrument spanning monograph columns 2–3 (`936px`) so readers can push sliders past ridge points, saturation cliffs, OOM boundaries, and bit-flip tampers directly in the browser.
6. **Staff Trade-Offs, Real Profiling Scars & `What Breaks at 100× Scale`**  
   Document at least one real engineering scar measured during implementation (what broke first, what counter exposed it, what the fix gained) and close every monograph with an honest `What Breaks at 100× Scale` section covering multi-node collectives, NUMA/PCIe affinity, straggler amplification, or topology walls.

---

## 2. Prose & Editorial Voice Laws

- **Zero exclamation marks (`!`)** in all visible prose, captions, footnotes, and allocator logs.
- **Zero AI-slop phrasing:** Ban *non-negotiable*, *seamlessly*, *unlocking*, *orchestrating*, *game-changer*, *classic rookie mistake*, *read that equation twice*, *built from silicon up*, *delve*, and emoji headings.
- **Zero fabricated benchmarks:** Empirical numbers live exclusively in [`assets/data/benchmarks.json`](../assets/data/benchmarks.json) and must trace verbatim to verified `benchmarks/results/*.json` artifacts. Any analytical or discrete-event simulation must be explicitly tagged as such.
- **Exact binary vs. decimal units:**
  - Memory capacities & offsets: `KiB` ($1024$), `MiB` ($1024^2$), `GiB` ($1024^3$).
  - Bus bandwidths & compute rates: `GB/s` ($10^9\text{ B/s}$), `TFLOP/s` ($10^{12}\text{ FLOP/s}$).
  - Verify exact arithmetic on every table row and worked trace before commit (e.g., `32 × 32,768² × 2 B = 64 GiB`, `ArrowArray = 80 B`, `ArrowSchema = 72 B`, `INT4 g32 = 0.5625 B/param`).
- **Clean-room IP hygiene:** Only cite public open-source code, public datasheets, and publicly stated career impact metrics. Never include proprietary internal codenames or confidential implementation details.
- **Privacy hygiene:** Never commit plaintext personal email addresses or `mailto` links into static HTML/JS; route public contact through LinkedIn.

---

## 3. Visual Design System & Typography Tokens

### Palette (`assets/css/main.css`)
| Role | Archival Paper (Light Default) | Anodized Carbon (`[data-theme="dark"]`) |
| --- | --- | --- |
| Ground / Surface | `#F4F3EE` / `#FAF9F5` | `#0B0D0E` / `#111417` |
| Panel / Instrument Stage | `#ECEAE2` / `#FCFBF8` | `#161A1E` / `#07090A` |
| Primary / Secondary / Muted Ink | `#111315` / `#383D42` / `#686E75` | `#ECEAE4` / `#B8BDC2` / `#8E969E` |
| Borders (Subtle / Strong) | `#D5D2C8` / `#A8A498` | `#202529` / `#363D44` |
| Signal Orange (Primary / Index) | `#D94E1F` | `#FF5C28` |
| Compute / Prefill (`--sig-compute`) | `#005A8D` | `#29B6F6` |
| Bandwidth / Decode (`--sig-bw`) | `#B86800` | `#F5A623` |
| Verified / Hit / Zero-Copy (`--sig-ok`) | `#0D7A49` | `#2EE59D` |
| Fault / OOM / Tamper (`--sig-fault`) | `#C42828` | `#FF4D4D` |

### Mechanical Geometry & Iconography
- **Max `border-radius: 2px`** site-wide (`0px` on CAD schematics, canvases, flush grids; `2px` max on buttons/badges). Zero drop shadows, zero gradients, zero `backdrop-filter` blur, zero `999px` pill bloat, zero `translateY` hover bounce.
- **Typography:** `IBM Plex Sans` (400/500/600) for UI/headings, `Source Serif 4` (`18px`, `line-height: 1.68`, `65ch`) exclusively for monograph long-form prose, and `IBM Plex Mono` with `font-variant-numeric: tabular-nums` on all metrics, tables, and axes. Minimum CSS font size `>= 0.66rem` (`>= 10.5px`); minimum SVG/Canvas font size `>= 9px`.
- **Greek & SI unit protection:** Inside uppercase `.ctrl-label` headers, wrap lowercase Greek letters and SI prefixes (`α`, `β`, `µs`) in `<span style="text-transform:none">` so CSS `text-transform: uppercase` never mutates `µs → ΜS` or `α → Α`.
- **Icons:** Internal nav and section headers remain 100% typographic text. External links use monochrome `currentColor` SVGs (GitHub Octocat, square-chassis `rx="1"` LinkedIn `in`, `12×12px` Leica contrast-aperture dial for theme toggle, `11×11px` square-cap miter reticle arrows) with `80ms linear` color snap to `--sig-orange`.

---

## 4. Zero-Overlap Diagram Law (`window.VizGeom`)

Every interactive Canvas and SVG instrument must obey five hard geometric invariants:
1. **External Legends:** Always render legends in a dedicated HTML `.viz-legend` strip outside the `<canvas>`, never floating over curves or bars.
2. **Inline Label Guard:** Never draw text inside a bar or timeline slice unless `window.VizGeom.fitsInside(ctx, label, width, pad)` returns `true`. Narrow slices omit inline text and expose full details in the `.viz-hud` hover readout.
3. **Collision-Free Callouts:** Route all plot annotations (`Ridge I*`, `Prefill`, `Decode`, `L*`, `M*`, `MAX ITL`, `SLO 50ms`) through `window.VizGeom.placeCallout(preferred, occupied, bounds)` so two callout boxes can never touch or overlap at any slider value or viewport width.
4. **No Raw LaTeX in Dynamic JS Strings:** KaTeX auto-render runs once at `DOMContentLoaded`. Dynamic JS footnotes and readouts must use clean semantic HTML (`<em>L</em><sup>*</sup>`, `<em>O</em>(log <em>N</em>)`, `<em>T</em><sub>xfer,&ell;</sub>`), never raw `$...$`.
5. **Dark-Mode Bar Contrast:** On bright Carbon-mode bar fills (`#2EE59D`, `#F5A623`, `#29B6F6`), switch inline bar label fill to `#0B0D0E` when `t.isDark` is true.

---

## 5. Pre-Push Verification Gate

Run this exact check before every push to `origin/main`:

```bash
# 1. Privacy & stale identifier purge (must return 0 matches)
grep -rn --exclude-dir=.git "@gmail\.com\|mailto:\|CRC32C\|crc32c" index.html posts/ assets/

# 2. ES6 syntax validation (macOS JavaScriptCore — zero Node required)
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -e \
  '["assets/js/site.js","assets/js/viz-roofline.js","assets/js/viz-infercore.js","assets/js/viz-kvmesh.js","assets/js/viz-streamledger.js","assets/js/viz-meshgrad.js"].forEach(f => { checkSyntax(f); print("OK:", f); });'

# 3. Benchmark manifest JSON validation
python3 -m json.tool assets/data/benchmarks.json > /dev/null
```
