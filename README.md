# sandeep-alajangi.github.io

First-principles Staff AI Infrastructure engineering blog & interactive systems laboratory by **Sandeep Alajangi**.

Live at: **[https://sandeep-alajangi.github.io](https://sandeep-alajangi.github.io)**

## Architecture

- **Zero-build static stack**: Pure semantic HTML5, modern CSS3 (dark/light editorial theme), vanilla ES6 JavaScript, HiDPI Canvas/SVG interactive simulators, and KaTeX for mathematics. Served directly by GitHub Pages (`.nojekyll`).
- **Dynamic empirical benchmark manifest**: All hardware benchmark cards read from [`assets/data/benchmarks.json`](assets/data/benchmarks.json). Until real hardware runs from `infercore`, `kvmesh`, and `streamledger` are synced into `benchmarks.json`, cards explicitly display `pending_hardware_run` alongside analytical first-principles bounds—never fabricated measurements.

## Interactive Essays

1. **[The AI Systems Roofline Playbook](https://sandeep-alajangi.github.io/posts/ai-systems-roofline-playbook.html)** — FLOPs, HBM bandwidth, arithmetic intensity, KV-cache capacity math, and serving goodput with an interactive Roofline & Hardware Explorer (Apple M5 Pro, NVIDIA H100, NVIDIA B200).
2. **[Building `infercore`: A C++20 LLM Inference Engine from First Principles](https://sandeep-alajangi.github.io/posts/infercore-llm-inference-from-scratch.html)** — `mmap` Safetensors, GQA/RoPE/SwiGLU, FlashAttention online softmax, PagedAttention block tables, Radix prefix caching, and Sarathi chunked prefill scheduling.
3. **[Building `kvmesh`: Disaggregated Prefill–Decode Serving & Tiered KV Fabric](https://sandeep-alajangi.github.io/posts/kvmesh-disaggregated-serving-fabric.html)** — Layer-wise pipelined zero-copy KV transfer with saturation fallback, prefix-aware locality routing, VRAM→RAM→NVMe prefetch crossover ($L^*$), and 1,000x deduplicated telemetry sidecars.
4. **[Building `streamledger`: Zero-Copy Arrow Data Engines, Fusion & Exabyte Merkle Lineage](https://sandeep-alajangi.github.io/posts/streamledger-zero-copy-data-lineage.html)** — Apache Arrow C Data Interface ABI, deterministic warm-start prefetch, SHA-256 verified DAG operator fusion, and 1,000x iterator-init deduplicated Merkle dataset lineage.
