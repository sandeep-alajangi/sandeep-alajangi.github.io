# sandeep-alajangi.github.io

Personal website and engineering portfolio of **Sandeep Alajangi** — featuring in-depth AI Infrastructure & ML Systems technical monographs, 12 interactive browser-native systems instruments, live client-side `/inferz` telemetry, a `[⌘K]` engineering command palette, career record, and notes off the clock.

Live at: **[https://sandeep-alajangi.github.io](https://sandeep-alajangi.github.io)**

## What's Inside

- **Technical Monographs & Interactive Instruments (`ENG-000` – `ENG-004`)**: Bottom-up systems analyses paired with 12 zero-overlap HTML5 Canvas/SVG instruments (log-log hardware roofline with live 200ms in-browser Float64 STREAM + Float32 SGEMM silicon probe, Paged KV CoW block tables, compressed Radix prefix trees, Sarathi chunked prefill Gantt/ITL timelines, disaggregated P→D transfer pipelining, prefix-locality routing, 3-tier NVMe prefetch crossover $L^*$, zero-copy Arrow C Data Interface ABI, SHA-256 DAG fusion, clickable Merkle provenance trees, Hockney $\alpha\text{-}\beta$ collective crossover analyzer, and 1F1B pipeline + FSDP overlap scheduler).
- **Zero-Dependency UX Primitives**:
  - **Live `/inferz` Telemetry Strip** (`index.html`): Detects visitor GPU SKU, plots real `PerformanceNavigationTiming` waterfall, and draws a rolling rAF frame-pacing sparkline.
  - **`[⌘K]` Command Palette** (every page, shortcuts `⌘K` / `Ctrl+K` / `/`): Fuzzy jump across all 5 monographs, 4 GitHub repositories, homepage sections, Paper/Carbon theme (`T`), live `/inferz` waterfall, contact email copy, and the 200ms silicon probe.
- **Verified Empirical Benchmark Manifest**: All project benchmark cards read directly from [`assets/data/benchmarks.json`](assets/data/benchmarks.json), populated verbatim from verified Apple M5 Pro hardware runs in [`infercore`](https://github.com/sandeep-alajangi/infercore), [`kvmesh`](https://github.com/sandeep-alajangi/kvmesh), and [`streamledger`](https://github.com/sandeep-alajangi/streamledger), with [`meshgrad`](https://github.com/sandeep-alajangi/meshgrad) initialized honestly as `pending_hardware_run`.
- **Career Record & Off the Clock**: Full production engineering trajectory (Google, AlphaGrep Securities, Directi, Goldman Sachs), BIT Mesra & competitive programming credentials, plus life away from profilers and compilers (cricket, soccer, badminton, systems mentorship, hardware tinkering).

## Architecture

- **Zero-build static stack**: Pure semantic HTML5, Oxide/Datasheet CSS3 (Archival Paper light mode & Anodized Carbon dark mode, toggleable with `T`), vanilla ES6 JavaScript, HiDPI Canvas/SVG interactive instruments with shared `VizGeom` collision guards, and KaTeX for mathematics. Served directly via GitHub Pages (`.nojekyll`).

## Technical Monographs

1. **[`ENG-000` · The AI Systems Roofline Playbook](https://sandeep-alajangi.github.io/posts/ai-systems-roofline-playbook.html)** — FLOPs, HBM bandwidth, arithmetic intensity, W4A16 vs. FP8/FP4 Tensor Core ceilings, KV-cache capacity physics, serving goodput, and live 200ms `[BENCH MY SILICON]` browser probe.
2. **[`ENG-001` · Building `infercore`: A C++20 LLM Inference Engine from First Principles](https://sandeep-alajangi.github.io/posts/infercore-llm-inference-from-scratch.html)** — `mmap` Safetensors, GQA/RoPE/SwiGLU, FlashAttention online softmax, PagedAttention block tables & CoW, Radix prefix caching, and Sarathi chunked prefill scheduling.
3. **[`ENG-002` · Building `kvmesh`: Disaggregated Prefill–Decode Serving & Tiered KV Fabric](https://sandeep-alajangi.github.io/posts/kvmesh-disaggregated-serving-fabric.html)** — Layer-wise pipelined zero-copy KV transfer with saturation fallback, prefix-aware locality routing, VRAM→RAM→NVMe prefetch crossover ($L^*$), and lock-free out-of-process telemetry sidecars.
4. **[`ENG-003` · Building `streamledger`: Zero-Copy Arrow Data Engines, Fusion & Merkle Lineage](https://sandeep-alajangi.github.io/posts/streamledger-zero-copy-data-lineage.html)** — Apache Arrow C Data Interface ABI, deterministic warm-start prefetch, SHA-256 verified DAG operator fusion, 1,000× iterator-init deduplicated Merkle dataset lineage, and automated GPU input-stall attribution.
5. **[`ENG-004` · Building `meshgrad`: Distributed Training Collectives, 3D Parallelism & Async Checkpointing](https://sandeep-alajangi.github.io/posts/meshgrad-distributed-training-collectives.html)** — Hockney $\alpha\text{-}\beta$ crossover between Ring-AllReduce and Rabenseifner Halving–Doubling, 1F1B pipeline bubbles vs. GPipe activation memory, overlapped FSDP parameter sharding, and double-buffered asynchronous checkpointing.

## Current Status & Next Steps

### Shipped & Verified
- All 5 monographs (`ENG-000`–`ENG-004`) and 12 zero-overlap interactive instruments live on `main` (zero build toolchain required).
- `assets/data/benchmarks.json` wired with verified Apple M5 Pro metrics for `infercore`, `kvmesh`, and `streamledger`.
- Live `/inferz` telemetry strip, `[⌘K]` Command Palette, and live 200ms `[BENCH MY SILICON]` Roofline probe active across Paper and Carbon themes.

### Next Steps (Lightweight — Works on Any Low-RAM Machine)
1. **Wire `meshgrad` M5 Pro Benchmarks**: Once `meshgrad/benchmarks/results/summary.json` completes, update the `"meshgrad"` entry in [`assets/data/benchmarks.json`](assets/data/benchmarks.json) (`"status": "verified_m5_pro"`, replace `null` fields with exact measured values). Both `index.html` and `ENG-004` update automatically on reload.
2. **Local Preview Without Node/Docker**: Run `python3 -m http.server 8000` from repo root and inspect `http://localhost:8000` in any browser.
3. **Syntax & Hygiene Check Before Push**:
   ```bash
   /System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -e \
     '["assets/js/site.js","assets/js/viz-roofline.js","assets/js/viz-infercore.js","assets/js/viz-kvmesh.js","assets/js/viz-streamledger.js","assets/js/viz-meshgrad.js"].forEach(f => { checkSyntax(f); print("OK:", f); });'
   python3 -m json.tool assets/data/benchmarks.json > /dev/null
   ```
