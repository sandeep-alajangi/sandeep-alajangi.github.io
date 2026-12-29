/* ==========================================================================
   ENG-000: Interactive Roofline & Hardware Physics Instrument (HiDPI Canvas)
   Exact W4A16 (FP16 Tensor Core) vs FP8 vs Native B200 FP4 ceilings,
   minor log-decade gridlines, sustained MFU/MBU derating, OOM markers, HUD.
   ========================================================================== */

(function () {
  'use strict';

  const GIB = 1024 * 1024 * 1024;
  const KIB = 1024;

  const HARDWARE = {
    m5pro: {
      name: 'Apple M5 Pro (20-core GPU)',
      short: 'M5 PRO',
      bwGBs: 307,
      vramGiB: 48,
      // Analytical ceiling estimates: FP16 shader ALU (~16.6 TF/s) & Neural Accel matrix (~33.2 TF/s)
      tflops: { bf16: 16.6, fp8: 33.2, w4a16: 16.6, fp4: null },
      note: 'Estimated analytical ceiling: 307 GB/s LPDDR5X unified memory, 48 GiB pool, 16.6 TF/s FP16 ALU / 33.2 TF/s matrix est.',
    },
    h100: {
      name: 'NVIDIA H100 SXM5',
      short: 'H100 SXM5',
      bwGBs: 3350,
      vramGiB: 80,
      // Dense non-sparse Tensor Core ceilings; W4A16 dequantizes to FP16 -> runs on 989 TF/s FP16 TC
      tflops: { bf16: 989, fp8: 1979, w4a16: 989, fp4: null },
      note: 'Dense non-sparse Tensor Core specs: 3,350 GB/s HBM3, 80 GiB VRAM, 989 TF/s BF16/FP16, 1,979 TF/s FP8. No native FP4 TC.',
    },
    b200: {
      name: 'NVIDIA B200 SXM',
      short: 'B200 SXM',
      bwGBs: 8000,
      vramGiB: 192,
      // Dense Blackwell TC ceilings; W4A16 still executes FP16 matmul (2,250 TF/s); native FP4 uses 9,000 TF/s TC
      tflops: { bf16: 2250, fp8: 4500, w4a16: 2250, fp4: 9000 },
      note: 'Dense Blackwell Tensor Core specs: 8,000 GB/s HBM3e, 192 GiB VRAM, 2,250 TF/s BF16, 4,500 TF/s FP8, 9,000 TF/s native FP4.',
    },
  };

  const MODELS = {
    '1.5b': { name: '1.5B (GQA 12:2)', params: 1.54e9, layers: 28, dModel: 1536, nHeads: 12, nKvHeads: 2, dHead: 128 },
    '8b':   { name: '8B (GQA 32:8)',   params: 8.03e9, layers: 32, dModel: 4096, nHeads: 32, nKvHeads: 8, dHead: 128 },
    '70b':  { name: '70B (GQA 64:8)',  params: 70.6e9, layers: 80, dModel: 8192, nHeads: 64, nKvHeads: 8, dHead: 128 },
    '405b': { name: '405B (GQA 128:8)',params: 405.0e9,layers: 126,dModel: 16384,nHeads: 128,nKvHeads: 8, dHead: 128 },
  };

  const PRECISION = {
    bf16:  { label: 'BF16 / FP16',       wBytes: 2.0,    kvBytes: 2.0 },
    fp8:   { label: 'FP8 (W8A8 + FP8 KV)', wBytes: 1.0,  kvBytes: 1.0 },
    w4a16: { label: 'W4A16 (FP16 TC)',   wBytes: 0.5625, kvBytes: 2.0 },
    fp4:   { label: 'FP4 Native (B200)', wBytes: 0.5625, kvBytes: 1.0 },
  };

  const BATCH_STEPS = [1, 2, 4, 8, 16, 32, 64, 128, 256];
  const CTX_STEPS = [512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072];

  function computeMetrics(hwKey, modelKey, precKey, batch, ctxLen, eff) {
    const hw = HARDWARE[hwKey];
    const m = MODELS[modelKey];
    const p = PRECISION[precKey];
    const baseTflops = hw.tflops[precKey] || hw.tflops.bf16;

    const weightBytes = m.params * p.wBytes;
    const kvPerTokenBytes = 2 * m.layers * m.nKvHeads * m.dHead * p.kvBytes;
    const kvTotalBytes = batch * ctxLen * kvPerTokenBytes;
    const totalMemGiB = (weightBytes + kvTotalBytes) / GIB;

    const usableSingleGiB = hw.vramGiB * 0.85;
    let tp = 1;
    while (totalMemGiB > usableSingleGiB * tp && tp < 64) {
      tp *= 2;
    }

    const peakTflops = baseTflops * tp * eff;
    const bwGBs = hw.bwGBs * tp * eff;
    const ridgeAI = (peakTflops * 1e12) / (bwGBs * 1e9);

    // Prefill (B * S tokens, FlashAttention tiled IO)
    const prefillFlops = 2 * m.params * batch * ctxLen + 2 * m.layers * batch * ctxLen * ctxLen * m.dModel;
    const prefillBytes = weightBytes + kvTotalBytes + 4 * m.layers * batch * ctxLen * m.dModel;
    const prefillAI = prefillFlops / prefillBytes;
    const prefillTflops = Math.min(peakTflops, (bwGBs * prefillAI) / 1000);
    const prefillTimeMs = (prefillFlops / (prefillTflops * 1e12)) * 1000;

    // Decode (1 step for B active sequences at context S)
    const decodeFlops = 2 * m.params * batch + 4 * m.layers * batch * ctxLen * m.dModel;
    const decodeBytes = weightBytes + kvTotalBytes;
    const decodeAI = decodeFlops / decodeBytes;
    const decodeTflops = Math.min(peakTflops, (bwGBs * decodeAI) / 1000);
    const decodeStepMs = (decodeFlops / (decodeTflops * 1e12)) * 1000;

    // Batch sweep B = 1..256 at fixed S (mark points exceeding single-chip 85% GiB as OOM)
    const decodeSweep = BATCH_STEPS.map((b) => {
      const kvB = b * ctxLen * kvPerTokenBytes;
      const memGiB = (weightBytes + kvB) / GIB;
      const fl = 2 * m.params * b + 4 * m.layers * b * ctxLen * m.dModel;
      const by = weightBytes + kvB;
      const ai = fl / by;
      const tf = Math.min(peakTflops, (bwGBs * ai) / 1000);
      return { b, ai, tf, singleChipOOM: memGiB > usableSingleGiB };
    });

    return {
      hw,
      m,
      p,
      tp,
      eff,
      peakTflops,
      bwGBs,
      ridgeAI,
      weightGiB: weightBytes / GIB,
      kvTotalGiB: kvTotalBytes / GIB,
      kvPerTokenKiB: kvPerTokenBytes / KIB,
      totalMemGiB,
      vramBudgetGiB: hw.vramGiB * tp,
      prefillAI,
      prefillTflops,
      prefillTimeMs,
      prefillRegime: prefillAI >= ridgeAI ? 'COMPUTE-BOUND' : 'MEMORY-BOUND',
      decodeAI,
      decodeTflops,
      decodeStepMs,
      decodeTokPerSecPerUser: 1000 / decodeStepMs,
      decodeTotalTokPerSec: (1000 / decodeStepMs) * batch,
      decodeRegime: decodeAI >= ridgeAI ? 'COMPUTE-BOUND' : 'MEMORY-BOUND',
      kvSharePct: (kvTotalBytes / decodeBytes) * 100,
      decodeSweep,
    };
  }

  function fmt(n, digits = 1) {
    if (!isFinite(n)) return '—';
    if (n >= 10000) return (n / 1000).toFixed(1) + 'k';
    if (n >= 100) return n.toFixed(0);
    if (n >= 10) return n.toFixed(digits);
    return n.toFixed(Math.max(digits, 2));
  }

  function fmtMs(ms) {
    if (ms >= 1000) return (ms / 1000).toFixed(2) + ' s';
    if (ms >= 10) return ms.toFixed(1) + ' ms';
    return ms.toFixed(2) + ' ms';
  }

  function initRooflineExplorer() {
    const root = document.getElementById('viz-roofline-explorer');
    if (!root) return;

    const canvas = document.getElementById('roofline-canvas');
    const batchRange = document.getElementById('rf-batch');
    const ctxRange = document.getElementById('rf-ctx');
    const batchValEl = document.getElementById('rf-batch-val');
    const ctxValEl = document.getElementById('rf-ctx-val');
    const tpBadgeEl = document.getElementById('rf-tp-badge');
    const hudEl = document.getElementById('rf-cursor-hud');
    const metricsEl = document.getElementById('rf-metrics');
    const noteEl = document.getElementById('rf-footnote');

    const state = {
      hw: 'h100',
      model: '8b',
      prec: 'bf16',
      eff: 1.0,
      batchIdx: 0, // B = 1 to open directly on the H100 B=1 failure symptom
      ctxIdx: 3,   // 4K
      hover: null, // { x, y }
      browserProbe: null, // { gbs, gflops, tflops, ridgeAI, ms }
    };

    const benchBtn = document.getElementById('rf-bench-btn');

    function runBrowserSiliconProbe() {
      if (benchBtn) {
        benchBtn.disabled = true;
        benchBtn.textContent = 'PROBING STREAM + SGEMM...';
      }
      requestAnimationFrame(() => {
        setTimeout(() => {
          // 1. Float64Array STREAM Triad (~100ms, 24 MiB working set exceeds per-core L2)
          const N = 1048576; // 1M doubles = 8 MiB per array -> 24 MiB total
          const a = new Float64Array(N);
          const b = new Float64Array(N);
          const c = new Float64Array(N);
          for (let i = 0; i < N; i++) {
            b[i] = 1.0 + (i & 7) * 0.125;
            c[i] = 2.0 - (i & 3) * 0.25;
          }
          const scalar = 3.14159265;
          let sink = 0;
          const t0 = performance.now();
          let streamIters = 0;
          while (performance.now() - t0 < 100 || streamIters < 2) {
            for (let i = 0; i < N; i++) {
              a[i] = b[i] + scalar * c[i];
            }
            sink += a[(streamIters * 997) & (N - 1)];
            streamIters++;
          }
          const streamMs = Math.max(0.1, performance.now() - t0);
          // 3 arrays * 8 bytes/double = 24 bytes/elem
          const measuredGBs = (streamIters * N * 24) / (streamMs / 1000) / 1e9;

          // 2. Tiled Float32 64x64 SGEMM (~100ms, 4x unrolled inner loop)
          const M = 64;
          const matA = new Float32Array(M * M);
          const matB = new Float32Array(M * M);
          const matC = new Float32Array(M * M);
          for (let i = 0; i < M * M; i++) {
            matA[i] = ((i % 13) - 6) * 0.1;
            matB[i] = ((i % 11) - 5) * 0.1;
          }
          const t1 = performance.now();
          let gemmIters = 0;
          while (performance.now() - t1 < 100 || gemmIters < 4) {
            for (let i = 0; i < M; i++) {
              const iOff = i * M;
              for (let k = 0; k < M; k++) {
                const aik = matA[iOff + k];
                const kOff = k * M;
                for (let j = 0; j < M; j += 4) {
                  matC[iOff + j] += aik * matB[kOff + j];
                  matC[iOff + j + 1] += aik * matB[kOff + j + 1];
                  matC[iOff + j + 2] += aik * matB[kOff + j + 2];
                  matC[iOff + j + 3] += aik * matB[kOff + j + 3];
                }
              }
            }
            sink += matC[(gemmIters * 31) & (M * M - 1)];
            gemmIters++;
          }
          const gemmMs = Math.max(0.1, performance.now() - t1);
          const flopsPerMatmul = 2 * M * M * M;
          const measuredGflops = (gemmIters * flopsPerMatmul) / (gemmMs / 1000) / 1e9;
          const measuredTflops = measuredGflops / 1000;
          const ridgeAI = measuredGflops / Math.max(0.01, measuredGBs);

          // Anti-DCE sink anchor
          if (sink === -999999999) console.log(sink);

          state.browserProbe = {
            gbs: measuredGBs,
            gflops: measuredGflops,
            tflops: measuredTflops,
            ridgeAI,
            ms: Math.round(streamMs + gemmMs),
          };

          if (benchBtn) {
            benchBtn.disabled = false;
            benchBtn.textContent = `RE-BENCH (${measuredGflops.toFixed(1)} GF/S · ${measuredGBs.toFixed(1)} GB/S)`;
          }
          draw();
        }, 16);
      });
    }

    window.runSiliconRooflineProbe = runBrowserSiliconProbe;

    let lastGeom = null;
    let lastRes = null;

    function syncSegmentedUI() {
      root.querySelectorAll('[data-rf-hw]').forEach((b) =>
        b.classList.toggle('active', b.getAttribute('data-rf-hw') === state.hw)
      );
      root.querySelectorAll('[data-rf-model]').forEach((b) =>
        b.classList.toggle('active', b.getAttribute('data-rf-model') === state.model)
      );
      root.querySelectorAll('[data-rf-eff]').forEach((b) =>
        b.classList.toggle('active', parseFloat(b.getAttribute('data-rf-eff')) === state.eff)
      );

      // Disable FP4 when hardware lacks native FP4 Tensor Cores
      const fp4Supported = HARDWARE[state.hw].tflops.fp4 !== null;
      if (!fp4Supported && state.prec === 'fp4') {
        state.prec = 'w4a16';
      }
      root.querySelectorAll('[data-rf-prec]').forEach((b) => {
        const key = b.getAttribute('data-rf-prec');
        const disabled = key === 'fp4' && !fp4Supported;
        b.disabled = disabled;
        b.classList.toggle('active', key === state.prec);
      });

      batchRange.value = String(state.batchIdx);
      ctxRange.value = String(state.ctxIdx);
    }

    function draw() {
      syncSegmentedUI();
      const batch = BATCH_STEPS[state.batchIdx] || 1;
      const ctxLen = CTX_STEPS[state.ctxIdx] || 4096;

      batchValEl.textContent = `B = ${batch}`;
      ctxValEl.textContent = ctxLen >= 1024 ? `${ctxLen / 1024}K TOK` : `${ctxLen} TOK`;

      const res = computeMetrics(state.hw, state.model, state.prec, batch, ctxLen, state.eff);
      lastRes = res;

      if (res.tp > 1) {
        tpBadgeEl.textContent = `TP=${res.tp} SHARDS (${res.vramBudgetGiB} GiB AGG)`;
        tpBadgeEl.className = 'spec-tag sig-orange';
      } else {
        tpBadgeEl.textContent = `SINGLE DEVICE (${res.vramBudgetGiB} GiB)`;
        tpBadgeEl.className = 'spec-tag sig-ok';
      }

      const t = window.getThemeTokens();
      const { ctx, w, h } = window.setupHiDPICanvas(canvas, 395);

      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { top: 30, right: 24, bottom: 48, left: 66 };
      const plotW = w - pad.left - pad.right;
      const plotH = h - pad.top - pad.bottom;

      const minXLog = -0.3;
      const maxXLog = 4.3;
      const minYLog = state.browserProbe ? -3.0 : -0.3; // Extend down to 1 GFLOP/s (1e-3 TF/s) when JS probe active
      const maxYLog = Math.max(2.0, Math.ceil(Math.log10(Math.max(res.peakTflops * 2.2, 60)) * 2) / 2);

      const xOf = (ai) => {
        const lx = Math.min(maxXLog, Math.max(minXLog, Math.log10(Math.max(0.5, ai))));
        return pad.left + ((lx - minXLog) / (maxXLog - minXLog)) * plotW;
      };
      const yOf = (tf) => {
        const floorVal = Math.pow(10, minYLog);
        const ly = Math.min(maxYLog, Math.max(minYLog, Math.log10(Math.max(floorVal, tf))));
        return pad.top + plotH - ((ly - minYLog) / (maxYLog - minYLog)) * plotH;
      };
      const invX = (px) => Math.pow(10, minXLog + ((px - pad.left) / plotW) * (maxXLog - minXLog));

      lastGeom = { pad, plotW, plotH, xOf, yOf, invX };

      // Shaded memory vs compute half-planes (ultra-subtle instrument wash)
      const ridgeX = xOf(res.ridgeAI);
      ctx.fillStyle = t.isDark ? 'rgba(245,166,35,0.04)' : 'rgba(184,104,0,0.04)';
      ctx.fillRect(pad.left, pad.top, Math.max(0, ridgeX - pad.left), plotH);
      ctx.fillStyle = t.isDark ? 'rgba(41,182,246,0.04)' : 'rgba(0,90,141,0.035)';
      ctx.fillRect(ridgeX, pad.top, Math.max(0, pad.left + plotW - ridgeX), plotH);

      // Minor log-decade gridlines (2..9 x 10^p)
      ctx.strokeStyle = t.gridMinor;
      ctx.lineWidth = 1;
      for (let p = -3; p <= 4; p++) {
        for (let m = 2; m <= 9; m++) {
          const xv = m * Math.pow(10, p);
          const lx = Math.log10(xv);
          if (lx > minXLog && lx < maxXLog) {
            const x = xOf(xv);
            ctx.beginPath();
            ctx.moveTo(x, pad.top);
            ctx.lineTo(x, pad.top + plotH);
            ctx.stroke();
          }
          const yv = m * Math.pow(10, p);
          const ly = Math.log10(yv);
          if (ly > minYLog && ly < maxYLog) {
            const y = yOf(yv);
            ctx.beginPath();
            ctx.moveTo(pad.left, y);
            ctx.lineTo(pad.left + plotW, y);
            ctx.stroke();
          }
        }
      }

      // Major power-of-10 gridlines + tick labels
      ctx.strokeStyle = t.gridMajor;
      ctx.lineWidth = 1;
      ctx.font = `500 10px ${t.fontMono}`;
      ctx.fillStyle = t.muted;

      for (let p = 0; p <= 4; p++) {
        const val = Math.pow(10, p);
        const x = xOf(val);
        ctx.beginPath();
        ctx.moveTo(x, pad.top);
        ctx.lineTo(x, pad.top + plotH);
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillText(val >= 1000 ? `${val / 1000}k` : String(val), x, pad.top + plotH + 16);
      }

      const startYPow = state.browserProbe ? -3 : 0;
      for (let p = startYPow; p <= Math.floor(maxYLog); p++) {
        const val = Math.pow(10, p);
        const y = yOf(val);
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();
        ctx.textAlign = 'right';
        const lbl =
          val >= 1000
            ? `${val / 1000}k`
            : val >= 1
              ? String(val)
              : `${Math.round(val * 1000)}G`;
        ctx.fillText(lbl, pad.left - 8, y + 3.5);
      }

      // Plot frame border
      ctx.strokeStyle = t.borderStrong;
      ctx.strokeRect(pad.left, pad.top, plotW, plotH);

      // Region annotations
      ctx.font = `600 9.5px ${t.fontMono}`;
      ctx.fillStyle = t.sigBw;
      ctx.textAlign = 'left';
      if (ridgeX - pad.left > 115) {
        ctx.fillText('BW-BOUND SLOPE', pad.left + 8, pad.top + 15);
      }
      ctx.fillStyle = t.sigCompute;
      ctx.textAlign = 'right';
      if (pad.left + plotW - ridgeX > 125) {
        ctx.fillText('COMPUTE CEILING', pad.left + plotW - 8, pad.top + 15);
      }

      // Axis labels
      ctx.fillStyle = t.secondary;
      ctx.font = `500 10.5px ${t.fontMono}`;
      ctx.textAlign = 'center';
      ctx.fillText('ARITHMETIC INTENSITY I [FLOP / BYTE, LOG10]', pad.left + plotW / 2, h - 10);

      ctx.save();
      ctx.translate(15, pad.top + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText('ATTAINABLE PERF [TFLOP/S, LOG10]', 0, 0);
      ctx.restore();

      // Ridge vertical hairline
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = t.sigOrange;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(ridgeX, pad.top);
      ctx.lineTo(ridgeX, pad.top + plotH);
      ctx.stroke();
      ctx.restore();

      // Roofline envelope curve
      ctx.save();
      ctx.strokeStyle = t.ink;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      const N = 140;
      for (let i = 0; i <= N; i++) {
        const ai = Math.pow(10, minXLog + (i / N) * (maxXLog - minXLog));
        const tf = Math.min(res.peakTflops, (res.bwGBs * ai) / 1000);
        const px = xOf(ai);
        const py = yOf(tf);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      // Decode Batch Sweep Trajectory (solid amber = fits 1 device; hollow red = single-chip OOM)
      ctx.save();
      ctx.strokeStyle = t.sigBw;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      res.decodeSweep.forEach((pt, idx) => {
        const px = xOf(pt.ai);
        const py = yOf(pt.tf);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.globalAlpha = 1;

      res.decodeSweep.forEach((pt) => {
        const px = xOf(pt.ai);
        const py = yOf(pt.tf);
        ctx.beginPath();
        ctx.arc(px, py, 3.2, 0, Math.PI * 2);
        if (pt.singleChipOOM) {
          ctx.fillStyle = t.bg;
          ctx.fill();
          ctx.strokeStyle = t.sigFault;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        } else {
          ctx.fillStyle = t.sigBw;
          ctx.fill();
        }
      });
      ctx.restore();

      // Track occupied callout boxes to guarantee zero overlapping labels
      const occupied = [];
      const calloutBounds = {
        left: pad.left,
        right: pad.left + plotW,
        top: pad.top + 22,
        bottom: pad.top + plotH,
      };

      // Ridge point marker + collision-checked label
      const ridgeY = yOf(res.peakTflops);
      ctx.fillStyle = t.sigOrange;
      ctx.fillRect(ridgeX - 3.5, ridgeY - 3.5, 7, 7);
      const ridgeLabel = `RIDGE I* = ${Math.round(res.ridgeAI)} FLOP/B`;
      ctx.font = `600 9.5px ${t.fontMono}`;
      const ridgeW = Math.ceil(ctx.measureText(ridgeLabel).width) + 12;
      const ridgeRect = window.VizGeom.placeCallout(
        { x: ridgeX - ridgeW / 2, y: ridgeY - 26, w: ridgeW, h: 18 },
        occupied,
        calloutBounds
      );
      ctx.fillStyle = t.surface;
      ctx.strokeStyle = t.sigOrange;
      ctx.lineWidth = 1;
      ctx.fillRect(ridgeRect.x, ridgeRect.y, ridgeRect.w, ridgeRect.h);
      ctx.strokeRect(ridgeRect.x, ridgeRect.y, ridgeRect.w, ridgeRect.h);
      ctx.fillStyle = t.sigOrange;
      ctx.textAlign = 'center';
      ctx.fillText(ridgeLabel, ridgeRect.x + ridgeRect.w / 2, ridgeRect.y + 12.5);

      // Measured sharp-corner callout marker with collision avoidance
      function drawMarker(ai, tf, color, line1, line2, preferLeft) {
        const px = xOf(ai);
        const py = yOf(tf);

        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, pad.top + plotH);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = t.bg;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.font = `600 9.5px ${t.fontMono}`;
        const w1 = ctx.measureText(line1).width;
        ctx.font = `500 9px ${t.fontMono}`;
        const w2 = ctx.measureText(line2).width;
        const boxW = Math.ceil(Math.max(w1, w2)) + 16;
        const boxH = 34;

        const prefX = preferLeft ? px - boxW - 12 : px + 12;
        const prefY = py - boxH / 2;
        const box = window.VizGeom.placeCallout(
          { x: prefX, y: prefY, w: boxW, h: boxH },
          occupied,
          calloutBounds
        );

        // Crisp leader line connecting point to box edge if offset
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.65;
        const cx = Math.max(box.x, Math.min(px, box.x + box.w));
        const cy = Math.max(box.y, Math.min(py, box.y + box.h));
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(cx, cy);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = t.surface;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.fillRect(box.x, box.y, box.w, box.h);
        ctx.strokeRect(box.x, box.y, box.w, box.h);

        ctx.textAlign = 'left';
        ctx.fillStyle = color;
        ctx.font = `600 9.5px ${t.fontMono}`;
        ctx.fillText(line1, box.x + 8, box.y + 13);
        ctx.fillStyle = t.secondary;
        ctx.font = `500 9px ${t.fontMono}`;
        ctx.fillText(line2, box.x + 8, box.y + 27);
      }

      drawMarker(
        res.decodeAI,
        res.decodeTflops,
        t.sigBw,
        `DECODE B=${batch}`,
        `${fmt(res.decodeAI)} FLOP/B · ${fmt(res.decodeTflops)} TF/s`,
        res.decodeAI > res.ridgeAI * 0.65
      );

      drawMarker(
        res.prefillAI,
        res.prefillTflops,
        t.sigCompute,
        `PREFILL ${batch}x${ctxLen >= 1024 ? ctxLen / 1024 + 'K' : ctxLen}`,
        `${fmt(res.prefillAI)} FLOP/B · ${fmt(res.prefillTflops)} TF/s`,
        true
      );

      // Live Visitor Browser Roofline Overlay (when [BENCH MY SILICON · 200MS] executed)
      if (state.browserProbe) {
        const bp = state.browserProbe;
        ctx.save();
        ctx.strokeStyle = t.sigOk;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        for (let i = 0; i <= 100; i++) {
          const ai = Math.pow(10, minXLog + (i / 100) * (maxXLog - minXLog));
          const tf = Math.min(bp.tflops, (bp.gbs * ai) / 1000);
          const px = xOf(ai);
          const py = yOf(tf);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();

        drawMarker(
          Math.max(0.6, bp.ridgeAI),
          bp.tflops,
          t.sigOk,
          `YOUR BROWSER (JS 1T)`,
          `${bp.gflops.toFixed(1)} GF/s · ${bp.gbs.toFixed(1)} GB/s (${bp.ms}ms)`,
          false
        );
      }

      // Interactive Crosshair Cursor Overlay
      if (
        state.hover &&
        state.hover.x >= pad.left &&
        state.hover.x <= pad.left + plotW &&
        state.hover.y >= pad.top &&
        state.hover.y <= pad.top + plotH
      ) {
        const hoverAI = invX(state.hover.x);
        const hoverRoof = Math.min(res.peakTflops, (res.bwGBs * hoverAI) / 1000);
        const roofY = yOf(hoverRoof);

        ctx.save();
        ctx.strokeStyle = t.ink;
        ctx.globalAlpha = 0.35;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(state.hover.x, pad.top);
        ctx.lineTo(state.hover.x, pad.top + plotH);
        ctx.moveTo(pad.left, roofY);
        ctx.lineTo(pad.left + plotW, roofY);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = t.ink;
        ctx.beginPath();
        ctx.arc(state.hover.x, roofY, 3.5, 0, Math.PI * 2);
        ctx.fill();

        const regime = hoverAI >= res.ridgeAI ? 'COMPUTE-BOUND' : 'BW-BOUND';
        hudEl.textContent = `CURSOR: I = ${fmt(hoverAI)} FLOP/B | ROOF = ${fmt(hoverRoof)} TF/s | REGIME: ${regime}`;
      } else {
        hudEl.textContent = `HOVER PLOT FOR LIVE CROSSHAIR · HOLLOW RED DOTS = SINGLE-DEVICE OOM (>85% ${res.hw.vramGiB} GiB)`;
      }

      const sloOk = res.decodeStepMs <= 50;
      const mfuPct = (res.decodeTflops / res.peakTflops) * 100;

      metricsEl.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">Ridge Point I*</div>
          <div class="metric-v" style="color:var(--sig-orange)">${Math.round(res.ridgeAI)} FLOP/B</div>
          <div class="metric-sub">${fmt(res.peakTflops)} TF/s · ${fmt(res.bwGBs)} GB/s (${Math.round(res.eff * 100)}%)</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Prefill Bound (TTFT)</div>
          <div class="metric-v" style="color:var(--sig-compute)">${fmtMs(res.prefillTimeMs)}</div>
          <div class="metric-sub">${res.prefillRegime} (${fmt(res.prefillAI)} FLOP/B)</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Decode Step (TPOT)</div>
          <div class="metric-v" style="color:var(--sig-bw)">${fmtMs(res.decodeStepMs)}</div>
          <div class="metric-sub">${fmt(res.decodeTokPerSecPerUser)} tok/s/usr · ${mfuPct.toFixed(1)}% compute</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Memory Footprint</div>
          <div class="metric-v">${fmt(res.totalMemGiB)} GiB</div>
          <div class="metric-sub">W ${fmt(res.weightGiB)} + KV ${fmt(res.kvTotalGiB)} GiB (${res.kvSharePct.toFixed(0)}% IO)</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">TPOT SLO (&le;50 ms)</div>
          <div class="metric-v" style="color:${sloOk ? 'var(--sig-ok)' : 'var(--sig-fault)'}">${sloOk ? 'PASS' : 'BREACH'}</div>
          <div class="metric-sub">KV ${res.kvPerTokenKiB.toFixed(0)} KiB/tok · ${fmt(res.decodeTotalTokPerSec)} agg tok/s</div>
        </div>
      `;

      const probeNote = state.browserProbe
        ? ` <strong style="color:var(--sig-ok);">Measured Browser JS Engine (1-thread Float64 STREAM + Float32 SGEMM, ${state.browserProbe.ms} ms):</strong> ${state.browserProbe.gflops.toFixed(2)} GFLOP/s, ${state.browserProbe.gbs.toFixed(2)} GB/s (ridge ${state.browserProbe.ridgeAI.toFixed(2)} FLOP/B; single-thread JS throughput, not native SIMD/GPU peak).`
        : '';

      noteEl.innerHTML = `<strong>Hardware Model (${res.hw.name}, ${Math.round(res.eff * 100)}% sustained efficiency):</strong> ${res.hw.note} W4A16 weights occupy 0.5625 B/param (INT4 + g32 FP16 scales) and dequantize into FP16 activations, capping matmuls at the FP16 Tensor Core ceiling. Hollow red dots along the amber batch sweep (B = 1&rarr;256) mark batch sizes exceeding 85% of a single chip's GiB capacity.${probeNote}`;
    }

    function clearPreset() {
      if (window.VizPresetUI) window.VizPresetUI.clear(root, '[data-rf-preset]');
    }

    // Bind segmented switches
    root.querySelectorAll('[data-rf-hw]').forEach((btn) =>
      btn.addEventListener('click', () => {
        clearPreset();
        state.hw = btn.getAttribute('data-rf-hw');
        draw();
      })
    );
    root.querySelectorAll('[data-rf-model]').forEach((btn) =>
      btn.addEventListener('click', () => {
        clearPreset();
        state.model = btn.getAttribute('data-rf-model');
        draw();
      })
    );
    root.querySelectorAll('[data-rf-prec]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        clearPreset();
        state.prec = btn.getAttribute('data-rf-prec');
        draw();
      })
    );
    root.querySelectorAll('[data-rf-eff]').forEach((btn) =>
      btn.addEventListener('click', () => {
        clearPreset();
        state.eff = parseFloat(btn.getAttribute('data-rf-eff'));
        draw();
      })
    );

    // Executable Scenario Presets
    const PRESETS = {
      h100_b1:   { hw: 'h100',  model: '8b',  prec: 'bf16',  eff: 1.0, batchIdx: 0, ctxIdx: 3 },
      m5_w4a16:  { hw: 'm5pro', model: '8b',  prec: 'w4a16', eff: 0.7, batchIdx: 0, ctxIdx: 3 },
      kv_wall:   { hw: 'h100',  model: '70b', prec: 'bf16',  eff: 0.7, batchIdx: 5, ctxIdx: 7 },
      b200_fp4:  { hw: 'b200',  model: '70b', prec: 'fp4',   eff: 0.7, batchIdx: 7, ctxIdx: 4 },
    };
    root.querySelectorAll('[data-rf-preset]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-rf-preset')];
        if (!p) return;
        if (window.VizPresetUI) window.VizPresetUI.setActive(root, '[data-rf-preset]', btn);
        Object.assign(state, p);
        draw();
      })
    );

    batchRange.addEventListener('input', () => {
      clearPreset();
      state.batchIdx = parseInt(batchRange.value, 10);
      draw();
    });
    ctxRange.addEventListener('input', () => {
      clearPreset();
      state.ctxIdx = parseInt(ctxRange.value, 10);
      draw();
    });

    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      state.hover = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      draw();
    });
    canvas.addEventListener('mouseleave', () => {
      state.hover = null;
      draw();
    });

    if (benchBtn) {
      benchBtn.addEventListener('click', runBrowserSiliconProbe);
    }

    window.addEventListener('resize', draw);
    window.addEventListener('themechange', draw);
    draw();

    if (window.location.hash === '#bench-silicon') {
      setTimeout(() => {
        root.scrollIntoView({ behavior: 'smooth', block: 'center' });
        runBrowserSiliconProbe();
      }, 120);
    }
  }

  document.addEventListener('DOMContentLoaded', initRooflineExplorer);
})();
