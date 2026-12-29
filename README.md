# sandeep-alajangi.github.io

Personal website and engineering portfolio of **Sandeep Alajangi** — featuring in-depth AI Infrastructure & ML Systems technical monographs, 12 interactive browser-native systems instruments, live client-side `/inferz` telemetry, a `[⌘K]` engineering command palette, dual-theme editorial code listings, career record, and notes off the clock.

Live at: **[https://sandeep-alajangi.github.io](https://sandeep-alajangi.github.io)**

## What's Inside

- **Technical Monographs & Interactive Instruments (`ENG-000` – `ENG-004`)**: Bottom-up systems analyses paired with 12 zero-overlap HTML5 Canvas/SVG instruments (log-log hardware roofline with live 200ms in-browser Float64 STREAM + Float32 SGEMM silicon probe, Paged KV CoW block tables, compressed Radix prefix trees, Sarathi chunked prefill Gantt/ITL timelines, disaggregated P→D transfer pipelining, prefix-locality routing, 3-tier NVMe prefetch crossover $L^*$, zero-copy Arrow C Data Interface ABI, SHA-256 DAG fusion, clickable Merkle provenance trees, Hockney $\alpha\text{-}\beta$ collective crossover analyzer, and 1F1B pipeline + FSDP overlap scheduler).
- **Zero-Dependency UX Primitives**:
  - **Live `/inferz` Telemetry Strip** (`index.html`): Detects visitor GPU SKU, plots real `PerformanceNavigationTiming` waterfall, and draws a rolling rAF frame-pacing sparkline.
  - **`[⌘K]` Command Palette** (every page, shortcuts `⌘K` / `Ctrl+K` / `/`): Fuzzy jump across all 5 monographs, 4 GitHub repositories, homepage sections, Paper/Carbon theme (`T`), live `/inferz` waterfall, LinkedIn profile, and the 200ms silicon probe.
  - **Editorial Syntax Highlighting & Code Chrome** (`assets/js/site.js` + `assets/css/main.css`): Zero-dependency tokenizer supporting C++20, C/C ABI, CUDA, Metal, Python, Bash/Shell, JSON, and SQL with dual-theme Paper & Carbon palettes, non-copied line numbers, single-line source permalinks, SVG copy feedback, and thin theme-matched scrollbars.
- **Verified Multi-Hardware Empirical Benchmark Manifest**: All project benchmark cards read directly from [`assets/data/benchmarks.json`](assets/data/benchmarks.json), explicitly tagging hardware provenance:
  - **Apple M5 Pro** (`infercore`, `kvmesh`, `streamledger` core Metal/AMX/POSIX/100M-stress baselines, verbatim from `summary.json`, `qwen7b_summary.json`, `e2e_infercore_disagg.json`, `scale_stress_100m.json`).
  - **Linux x86_64 · 4-Core Intel Xeon** (`meshgrad` full collectives/3D/async-checkpoint suite plus `infercore`, `kvmesh`, and `streamledger` roadmap extensions from `extensions_x86_64.json`).
- **Career Record, Upstream OSS & Off the Clock**: Full production engineering trajectory (Google, AlphaGrep Securities, Directi, Goldman Sachs), upstream TensorFlow `tf.data` contributions (`warm_start` async prefetch and Grappler `parallel_map_fusion`), BIT Mesra & competitive programming credentials, plus life away from profilers and compilers.

## Architecture

- **Zero-build static stack**: Pure semantic HTML5, Oxide/Datasheet CSS3 (Archival Paper light mode & Anodized Carbon dark mode, toggleable with `T`), vanilla ES6 JavaScript, HiDPI Canvas/SVG interactive instruments with shared `VizGeom` collision guards, and KaTeX for mathematics. Served directly via GitHub Pages (`.nojekyll`).

## Technical Monographs

1. **[`ENG-000` · The AI Systems Roofline Playbook](https://sandeep-alajangi.github.io/posts/ai-systems-roofline-playbook.html)** — FLOPs, HBM bandwidth, arithmetic intensity, W4A16 vs. FP8/FP4 Tensor Core ceilings, KV-cache capacity physics, serving goodput, and live 200ms `[BENCH MY SILICON]` browser probe.
2. **[`ENG-001` · Building `infercore`: A C++20 LLM Inference Engine from First Principles](https://sandeep-alajangi.github.io/posts/infercore-llm-inference-from-scratch.html)** — `mmap` Safetensors, GQA/RoPE/SwiGLU, FlashAttention online softmax, PagedAttention block tables & CoW, Radix prefix caching, Sarathi chunked prefill, batched prefill GEMM, fused QKV+Gate/Up, and exact speculative decoding.
3. **[`ENG-002` · Building `kvmesh`: Disaggregated Prefill–Decode Serving & Tiered KV Fabric](https://sandeep-alajangi.github.io/posts/kvmesh-disaggregated-serving-fabric.html)** — Layer-wise pipelined zero-copy SHM/TCP/RDMA-UCX KV transfer with saturation fallback, FP16/BF16/FP8 wire quantization, prefix-aware locality routing, VRAM→RAM→NVMe prefetch crossover ($L^*$), and lock-free out-of-process telemetry sidecars.
4. **[`ENG-003` · Building `streamledger`: Zero-Copy Arrow Data Engines, Fusion & Merkle Lineage](https://sandeep-alajangi.github.io/posts/streamledger-zero-copy-data-lineage.html)** — Apache Arrow C Data Interface ABI & zero-copy Parquet adapter, Linux `io_uring` async `O_DIRECT`, deterministic warm-start prefetch, SHA-256 verified DAG operator fusion, 1,000× iterator-init deduplicated Merkle dataset lineage with DuckDB SQL queries, and automated GPU input-stall attribution.
5. **[`ENG-004` · Building `meshgrad`: Distributed Training Collectives, 3D Parallelism & Async Checkpointing](https://sandeep-alajangi.github.io/posts/meshgrad-distributed-training-collectives.html)** — Hockney $\alpha\text{-}\beta$ crossover between Ring-AllReduce and Rabenseifner Halving–Doubling, 1F1B pipeline bubbles vs. GPipe activation memory, overlapped FSDP parameter sharding, and double-buffered asynchronous checkpointing.

## Current Status & Verification

### Shipped & Verified
- All 5 monographs (`ENG-000`–`ENG-004`) and 12 zero-overlap interactive instruments live on `main` (zero build toolchain required).
- `assets/data/benchmarks.json` (`v1.3.0`) wired with verified Apple M5 Pro + Linux x86_64 Xeon metrics across all 4 C++20 systems (`infercore`, `kvmesh`, `streamledger`, `meshgrad`) with explicit hardware badges and per-metric hardware tags.
- Full-width dual-theme editorial code listings (Paper & Carbon) with zero-dependency syntax highlighting, non-copied line numbers, and clean single-line GitHub permalink chrome.
- Live `/inferz` telemetry strip, `[⌘K]` Command Palette, and live 200ms `[BENCH MY SILICON]` Roofline probe active across Paper and Carbon themes.

### Local Preview & Pre-Push Verification
```bash
# Local preview (no Node/Docker required)
python3 -m http.server 8000

# JS syntax & JSON manifest validation
for f in assets/js/*.js; do node --check "$f" && echo "OK: $f"; done
python3 -m json.tool assets/data/benchmarks.json > /dev/null
```
