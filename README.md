# sandeep-alajangi.github.io

Personal website and engineering portfolio of **Sandeep Alajangi** — featuring in-depth AI Infrastructure & ML Systems technical monographs, interactive browser-native systems laboratories, career record, and notes beyond code.

Live at: **[https://sandeep-alajangi.github.io](https://sandeep-alajangi.github.io)**

## What's Inside

- **Technical Monographs & Interactive Instruments (`ENG-000` – `ENG-003`)**: Bottom-up systems analyses paired with 10 interactive HTML5 Canvas/SVG simulators (log-log hardware roofline, Paged KV CoW block tables, compressed Radix prefix trees, Sarathi chunked prefill Gantt/ITL timelines, disaggregated P→D transfer pipelining, prefix-locality routing, 3-tier NVMe prefetch crossover $L^*$, zero-copy Arrow C Data Interface ABI, SHA-256 DAG fusion, and clickable Merkle provenance trees).
- **Verified Empirical Benchmark Manifest**: All project benchmark cards read directly from [`assets/data/benchmarks.json`](assets/data/benchmarks.json), populated verbatim from verified Apple M5 Pro hardware runs in [`infercore`](https://github.com/sandeep-alajangi/infercore), [`kvmesh`](https://github.com/sandeep-alajangi/kvmesh), and [`streamledger`](https://github.com/sandeep-alajangi/streamledger) (with roofline-calibrated & discrete-event simulations explicitly tagged).
- **Career Record & Off the Clock**: Full production engineering trajectory (Google, AlphaGrep Securities, Directi, Goldman Sachs), BIT Mesra & competitive programming credentials, plus life away from profilers and compilers (cricket, soccer, badminton, systems mentorship, hardware tinkering).

## Architecture

- **Zero-build static stack**: Pure semantic HTML5, modern CSS3 (Archival Paper light mode & Anodized Carbon dark mode, toggleable with `T`), vanilla ES6 JavaScript, HiDPI Canvas/SVG interactive instruments, and KaTeX for mathematics. Served directly via GitHub Pages (`.nojekyll`).

## Technical Monographs

1. **[`ENG-000` · The AI Systems Roofline Playbook](https://sandeep-alajangi.github.io/posts/ai-systems-roofline-playbook.html)** — FLOPs, HBM bandwidth, arithmetic intensity, W4A16 vs. FP8/FP4 Tensor Core ceilings, KV-cache capacity physics, and serving goodput with an interactive Roofline Explorer (Apple M5 Pro, NVIDIA H100, NVIDIA B200).
2. **[`ENG-001` · Building `infercore`: A C++20 LLM Inference Engine from First Principles](https://sandeep-alajangi.github.io/posts/infercore-llm-inference-from-scratch.html)** — `mmap` Safetensors, GQA/RoPE/SwiGLU, FlashAttention online softmax, PagedAttention block tables & CoW, Radix prefix caching, and Sarathi chunked prefill scheduling.
3. **[`ENG-002` · Building `kvmesh`: Disaggregated Prefill–Decode Serving & Tiered KV Fabric](https://sandeep-alajangi.github.io/posts/kvmesh-disaggregated-serving-fabric.html)** — Layer-wise pipelined zero-copy KV transfer with saturation fallback, prefix-aware locality routing, VRAM→RAM→NVMe prefetch crossover ($L^*$), and lock-free out-of-process telemetry sidecars.
4. **[`ENG-003` · Building `streamledger`: Zero-Copy Arrow Data Engines, Fusion & Merkle Lineage](https://sandeep-alajangi.github.io/posts/streamledger-zero-copy-data-lineage.html)** — Apache Arrow C Data Interface ABI, deterministic warm-start prefetch, SHA-256 verified DAG operator fusion, 1,000× iterator-init deduplicated Merkle dataset lineage, and automated GPU input-stall attribution.
