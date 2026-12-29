/* ==========================================================================
   Interactive Roofline & Hardware Explorer (HiDPI Canvas)
   Essay 0: The AI Systems Roofline Playbook
   ========================================================================== */

(function () {
  'use strict';

  const HARDWARE = {
    m5pro: {
      name: 'Apple M5 Pro (20-core GPU)',
      memType: 'LPDDR5X Unified',
      bwGBs: 307,
      vramGB: 48,
      // Conservative FP16 shader ALU (16.6) & GPU Neural Accelerator matrix peak (33.2)
      tflops: { fp16: 16.6, fp8: 33.2, int4: 33.2 },
      note: '20-core Apple GPU Family 10, 307 GB/s unified memory, 48 GB pool.',
    },
    h100: {
      name: 'NVIDIA H100 SXM5',
      memType: 'HBM3',
      bwGBs: 3350,
      vramGB: 80,
      tflops: { fp16: 989, fp8: 1979, int4: 1979 },
      note: 'Dense Tensor Core specs (non-sparse), 3.35 TB/s HBM3, 80 GB VRAM.',
    },
    b200: {
      name: 'NVIDIA B200 SXM',
      memType: 'HBM3e',
      bwGBs: 8000,
      vramGB: 192,
      tflops: { fp16: 2250, fp8: 4500, int4: 9000 },
      note: 'Dense Blackwell Tensor Core specs (FP16/FP8/FP4), 8.0 TB/s HBM3e, 192 GB VRAM.',
    },
  };

  const MODELS = {
    '1.5b': {
      name: '1.5B (GQA 12:2)',
      params: 1.54e9,
      layers: 28,
      dModel: 1536,
      nHeads: 12,
      nKvHeads: 2,
      dHead: 128,
    },
    '8b': {
      name: '8B (GQA 32:8)',
      params: 8.03e9,
      layers: 32,
      dModel: 4096,
      nHeads: 32,
      nKvHeads: 8,
      dHead: 128,
    },
    '70b': {
      name: '70B (GQA 64:8)',
      params: 70.6e9,
      layers: 80,
      dModel: 8192,
      nHeads: 64,
      nKvHeads: 8,
      dHead: 128,
    },
    '405b': {
      name: '405B (GQA 128:8)',
      params: 405.0e9,
      layers: 126,
      dModel: 16384,
      nHeads: 128,
      nKvHeads: 8,
      dHead: 128,
    },
  };

  const PRECISION = {
    fp16: { label: 'FP16 / BF16', wBytes: 2.0, kvBytes: 2.0, kvLabel: 'FP16 KV' },
    fp8: { label: 'FP8 (W8A8 + FP8 KV)', wBytes: 1.0, kvBytes: 1.0, kvLabel: 'FP8 KV' },
    int4: { label: 'INT4 (W4A16 g128 + FP16 KV)', wBytes: 0.5625, kvBytes: 2.0, kvLabel: 'FP16 KV' },
  };

  function computeMetrics(hwKey, modelKey, precKey, batch, ctxLen) {
    const hw = HARDWARE[hwKey];
    const m = MODELS[modelKey];
    const p = PRECISION[precKey];

    const weightBytes = m.params * p.wBytes;
    const kvPerTokenBytes = 2 * m.layers * m.nKvHeads * m.dHead * p.kvBytes;
    const kvTotalBytes = batch * ctxLen * kvPerTokenBytes;
    const totalMemGB = (weightBytes + kvTotalBytes) / 1e9;

    // Auto Tensor-Parallel shard count if exceeding 85% usable device memory
    const usablePerChip = hw.vramGB * 0.85;
    let tp = 1;
    while (totalMemGB > usablePerChip * tp && tp < 64) {
      tp *= 2;
    }

    // Ideal aggregate system roof (TP scaling; note: real TP has AllReduce overhead)
    const peakTflops = hw.tflops[precKey] * tp;
    const bwGBs = hw.bwGBs * tp;
    const bwBytesPerSec = bwGBs * 1e9;
    const peakFlopsPerSec = peakTflops * 1e12;
    const ridgeAI = peakFlopsPerSec / bwBytesPerSec; // FLOPs / Byte

    // --- Prefill (1 forward pass over B * S tokens) ---
    // Causal self-attention: 2 * L * B * S^2 * dModel FLOPs; Linear/FFN: 2 * P * B * S FLOPs
    const prefillLinearFlops = 2 * m.params * batch * ctxLen;
    const prefillAttnFlops = 2 * m.layers * batch * ctxLen * ctxLen * m.dModel;
    const prefillFlops = prefillLinearFlops + prefillAttnFlops;
    // With FlashAttention tiling: weights read once + KV written + minimal activation IO
    const prefillBytes = weightBytes + kvTotalBytes + 4 * m.layers * batch * ctxLen * m.dModel;
    const prefillAI = prefillFlops / prefillBytes;
    const prefillAttainableTflops = Math.min(peakTflops, (bwGBs * prefillAI) / 1000);
    const prefillTimeMs = (prefillFlops / (prefillAttainableTflops * 1e12)) * 1000;

    // --- Decode (1 step generating B tokens against S context) ---
    const decodeLinearFlops = 2 * m.params * batch;
    const decodeAttnFlops = 4 * m.layers * batch * ctxLen * m.dModel;
    const decodeFlops = decodeLinearFlops + decodeAttnFlops;
    // Read all weights + read all KV cache for B * S tokens
    const decodeBytes = weightBytes + kvTotalBytes;
    const decodeAI = decodeFlops / decodeBytes;
    const decodeAttainableTflops = Math.min(peakTflops, (bwGBs * decodeAI) / 1000);
    const decodeStepMs = (decodeFlops / (decodeAttainableTflops * 1e12)) * 1000;
    const decodeTokPerSecPerUser = 1000 / decodeStepMs;
    const decodeTotalTokPerSec = batch * decodeTokPerSecPerUser;

    // Batch trajectory for Decode (B = 1, 2, 4, 8, 16, 32, 64, 128, 256)
    const sweepBatches = [1, 2, 4, 8, 16, 32, 64, 128, 256];
    const decodeSweep = sweepBatches.map((b) => {
      const kvB = b * ctxLen * kvPerTokenBytes;
      const fl = 2 * m.params * b + 4 * m.layers * b * ctxLen * m.dModel;
      const by = weightBytes + kvB;
      const ai = fl / by;
      const tf = Math.min(peakTflops, (bwGBs * ai) / 1000);
      return { b, ai, tf };
    });

    return {
      hw,
      m,
      p,
      tp,
      peakTflops,
      bwGBs,
      ridgeAI,
      weightGB: weightBytes / 1e9,
      kvTotalGB: kvTotalBytes / 1e9,
      kvPerTokenKB: kvPerTokenBytes / 1024,
      totalMemGB,
      vramBudgetGB: hw.vramGB * tp,
      prefillAI,
      prefillAttainableTflops,
      prefillTimeMs,
      prefillRegime: prefillAI >= ridgeAI ? 'Compute-Bound' : 'Memory-Bound',
      decodeAI,
      decodeAttainableTflops,
      decodeStepMs,
      decodeTokPerSecPerUser,
      decodeTotalTokPerSec,
      decodeRegime: decodeAI >= ridgeAI ? 'Compute-Bound' : 'Memory-Bound',
      kvShareOfDecodeBytes: (kvTotalBytes / decodeBytes) * 100,
      decodeSweep,
    };
  }

  function formatNum(n, digits = 1) {
    if (!isFinite(n)) return '—';
    if (n >= 10000) return (n / 1000).toFixed(1) + 'k';
    if (n >= 100) return n.toFixed(0);
    if (n >= 10) return n.toFixed(digits);
    return n.toFixed(Math.max(digits, 2));
  }

  function formatMs(ms) {
    if (ms >= 1000) return (ms / 1000).toFixed(2) + ' s';
    if (ms >= 10) return ms.toFixed(1) + ' ms';
    return ms.toFixed(2) + ' ms';
  }

  function initRooflineExplorer() {
    const root = document.getElementById('viz-roofline-explorer');
    if (!root) return;

    const canvas = document.getElementById('roofline-canvas');
    const hwSel = document.getElementById('rf-hw');
    const modelSel = document.getElementById('rf-model');
    const precSel = document.getElementById('rf-prec');
    const batchRange = document.getElementById('rf-batch');
    const ctxRange = document.getElementById('rf-ctx');

    const batchValEl = document.getElementById('rf-batch-val');
    const ctxValEl = document.getElementById('rf-ctx-val');
    const tpBadgeEl = document.getElementById('rf-tp-badge');
    const metricsEl = document.getElementById('rf-metrics');
    const noteEl = document.getElementById('rf-footnote');

    const ctxSteps = [512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072];
    const batchSteps = [1, 2, 4, 8, 16, 32, 64, 128, 256];

    function getState() {
      return {
        hw: hwSel.value,
        model: modelSel.value,
        prec: precSel.value,
        batch: batchSteps[parseInt(batchRange.value, 10)] || 1,
        ctx: ctxSteps[parseInt(ctxRange.value, 10)] || 4096,
      };
    }

    function draw() {
      const st = getState();
      batchValEl.textContent = `B = ${st.batch}`;
      ctxValEl.textContent = st.ctx >= 1024 ? `${st.ctx / 1024}K tok` : `${st.ctx} tok`;

      const res = computeMetrics(st.hw, st.model, st.prec, st.batch, st.ctx);

      if (res.tp > 1) {
        tpBadgeEl.textContent = `Auto-Sharded: TP=${res.tp} (${res.vramBudgetGB} GB agg.)`;
        tpBadgeEl.className = 'pill pill-violet';
      } else {
        tpBadgeEl.textContent = `Single Device (${res.vramBudgetGB} GB)`;
        tpBadgeEl.className = 'pill pill-emerald';
      }

      const t = window.getThemeTokens();
      const { ctx, w, h } = window.setupHiDPICanvas(canvas, 390);

      // Clear background
      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { top: 34, right: 28, bottom: 50, left: 66 };
      const plotW = w - pad.left - pad.right;
      const plotH = h - pad.top - pad.bottom;

      // Log10 domain
      const minXLog = -0.3; // ~0.5 FLOP/B
      const maxXLog = 4.2;  // ~15,800 FLOP/B
      const maxYVal = Math.max(res.peakTflops * 2.2, 60);
      const minYLog = -0.3; // 0.5 TFLOP/s
      const maxYLog = Math.ceil(Math.log10(maxYVal) * 2) / 2;

      const xOf = (ai) => {
        const lx = Math.log10(Math.max(0.5, ai));
        const clamped = Math.min(maxXLog, Math.max(minXLog, lx));
        return pad.left + ((clamped - minXLog) / (maxXLog - minXLog)) * plotW;
      };

      const yOf = (tf) => {
        const ly = Math.log10(Math.max(0.5, tf));
        const clamped = Math.min(maxYLog, Math.max(minYLog, ly));
        return pad.top + plotH - ((clamped - minYLog) / (maxYLog - minYLog)) * plotH;
      };

      // Shaded regions: Memory-Bound (left of ridge) vs Compute-Bound (right of ridge)
      const ridgeX = xOf(res.ridgeAI);
      ctx.fillStyle = t.isDark ? 'rgba(251, 191, 36, 0.055)' : 'rgba(217, 119, 6, 0.05)';
      ctx.fillRect(pad.left, pad.top, Math.max(0, ridgeX - pad.left), plotH);

      ctx.fillStyle = t.isDark ? 'rgba(56, 189, 248, 0.055)' : 'rgba(37, 99, 235, 0.045)';
      ctx.fillRect(ridgeX, pad.top, Math.max(0, pad.left + plotW - ridgeX), plotH);

      // Region Headers
      ctx.font = `600 10.5px ${t.fontMono}`;
      ctx.fillStyle = t.amber;
      ctx.textAlign = 'left';
      if (ridgeX - pad.left > 110) {
        ctx.fillText('MEMORY-BOUND (BW ROOF)', pad.left + 10, pad.top + 18);
      }
      ctx.fillStyle = t.accent;
      ctx.textAlign = 'right';
      if (pad.left + plotW - ridgeX > 120) {
        ctx.fillText('COMPUTE-BOUND (FLOP ROOF)', pad.left + plotW - 10, pad.top + 18);
      }

      // Gridlines (powers of 10)
      ctx.strokeStyle = t.border;
      ctx.lineWidth = 1;
      ctx.font = `500 10.5px ${t.fontMono}`;
      ctx.fillStyle = t.muted;

      for (let p = 0; p <= 4; p++) {
        const val = Math.pow(10, p);
        const x = xOf(val);
        ctx.beginPath();
        ctx.moveTo(x, pad.top);
        ctx.lineTo(x, pad.top + plotH);
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillText(val >= 1000 ? `${val / 1000}k` : String(val), x, pad.top + plotH + 18);
      }

      for (let p = 0; p <= Math.floor(maxYLog); p++) {
        const val = Math.pow(10, p);
        const y = yOf(val);
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();

        ctx.textAlign = 'right';
        ctx.fillText(val >= 1000 ? `${val / 1000}k` : String(val), pad.left - 10, y + 4);
      }

      // Axis labels
      ctx.fillStyle = t.secondary;
      ctx.font = `600 11px ${t.fontSans}`;
      ctx.textAlign = 'center';
      ctx.fillText('Arithmetic Intensity (FLOPs / Byte, log scale)', pad.left + plotW / 2, h - 10);

      ctx.save();
      ctx.translate(16, pad.top + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText('Attainable Performance (TFLOP/s, log)', 0, 0);
      ctx.restore();

      // Vertical Ridge Line
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = t.violet;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ridgeX, pad.top);
      ctx.lineTo(ridgeX, pad.top + plotH);
      ctx.stroke();
      ctx.restore();

      // Roofline Ceiling Curve (Sloped BW + Flat Compute Peak)
      ctx.save();
      ctx.strokeStyle = t.ink;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      const steps = 120;
      for (let i = 0; i <= steps; i++) {
        const lx = minXLog + (i / steps) * (maxXLog - minXLog);
        const ai = Math.pow(10, lx);
        const tf = Math.min(res.peakTflops, (res.bwGBs * ai) / 1000);
        const px = xOf(ai);
        const py = yOf(tf);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      // Decode Batch Sweep Trajectory (ghost dots)
      ctx.save();
      ctx.strokeStyle = t.amber;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      res.decodeSweep.forEach((pt, idx) => {
        const px = xOf(pt.ai);
        const py = yOf(pt.tf);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();

      res.decodeSweep.forEach((pt) => {
        ctx.beginPath();
        ctx.arc(xOf(pt.ai), yOf(pt.tf), 3, 0, Math.PI * 2);
        ctx.fillStyle = t.amber;
        ctx.fill();
      });
      ctx.restore();

      // Ridge Point Marker
      const ridgeY = yOf(res.peakTflops);
      ctx.beginPath();
      ctx.arc(ridgeX, ridgeY, 5, 0, Math.PI * 2);
      ctx.fillStyle = t.violet;
      ctx.fill();
      ctx.font = `700 10.5px ${t.fontMono}`;
      ctx.fillStyle = t.violet;
      ctx.textAlign = 'center';
      ctx.fillText(`Ridge: ${Math.round(res.ridgeAI)} FLOP/B`, ridgeX, Math.max(pad.top + 32, ridgeY - 12));

      // Helper for operating points
      function drawPoint(ai, tf, color, label, sublabel, preferLeft) {
        const px = xOf(ai);
        const py = yOf(tf);

        // Drop guide line
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, pad.top + plotH);
        ctx.stroke();
        ctx.restore();

        // Glow ring
        ctx.beginPath();
        ctx.arc(px, py, 11, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.2;
        ctx.fill();
        ctx.globalAlpha = 1;

        // Solid dot
        ctx.beginPath();
        ctx.arc(px, py, 6, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = t.elevated;
        ctx.stroke();

        // Callout pill
        const textW = Math.max(label.length, sublabel.length) * 6.8 + 18;
        let bx = preferLeft ? px - textW - 12 : px + 12;
        if (bx < pad.left + 4) bx = px + 12;
        if (bx + textW > pad.left + plotW - 4) bx = px - textW - 12;
        let by = py - 24;
        if (by < pad.top + 24) by = py + 12;
        if (by + 36 > pad.top + plotH - 6) by = pad.top + plotH - 42;

        ctx.fillStyle = t.elevated;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(bx, by, textW, 35, 6);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = color;
        ctx.font = `700 10.5px ${t.fontMono}`;
        ctx.fillText(label, bx + 8, by + 14);
        ctx.fillStyle = t.secondary;
        ctx.font = `500 10px ${t.fontMono}`;
        ctx.fillText(sublabel, bx + 8, by + 28);
      }

      drawPoint(
        res.decodeAI,
        res.decodeAttainableTflops,
        t.amber,
        `DECODE (B=${st.batch})`,
        `${formatNum(res.decodeAI)} FLOP/B · ${formatNum(res.decodeAttainableTflops)} TF/s`,
        res.decodeAI > res.ridgeAI * 0.7
      );

      drawPoint(
        res.prefillAI,
        res.prefillAttainableTflops,
        t.accent,
        `PREFILL (${st.batch}×${st.ctx >= 1024 ? st.ctx / 1024 + 'K' : st.ctx})`,
        `${formatNum(res.prefillAI)} FLOP/B · ${formatNum(res.prefillAttainableTflops)} TF/s`,
        true
      );

      // Update Metric Cards
      const sloOk = res.decodeStepMs <= 50; // <= 50ms TPOT (~20 tok/s human reading comfort)
      metricsEl.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">Ridge Point (Peak / BW)</div>
          <div class="metric-v" style="color:var(--violet)">${Math.round(res.ridgeAI)} FLOP/B</div>
          <div class="metric-sub">${formatNum(res.peakTflops)} TF/s · ${formatNum(res.bwGBs)} GB/s</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Prefill Bounds (TTFT)</div>
          <div class="metric-v" style="color:var(--accent)">${formatMs(res.prefillTimeMs)}</div>
          <div class="metric-sub">${res.prefillRegime} (${formatNum(res.prefillAI)} FLOP/B)</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Decode Step (TPOT)</div>
          <div class="metric-v" style="color:var(--amber)">${formatMs(res.decodeStepMs)}</div>
          <div class="metric-sub">${formatNum(res.decodeTokPerSecPerUser)} tok/s/user · ${formatNum(res.decodeTotalTokPerSec)} agg.</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Memory Footprint</div>
          <div class="metric-v">${formatNum(res.totalMemGB)} GB</div>
          <div class="metric-sub">Weights ${formatNum(res.weightGB)}G + KV ${formatNum(res.kvTotalGB)}G (${res.kvShareOfDecodeBytes.toFixed(0)}% IO)</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Interactive TPOT SLO (&le;50ms)</div>
          <div class="metric-v" style="color:${sloOk ? 'var(--emerald)' : 'var(--crimson)'}">${sloOk ? 'PASSING' : 'VIOLATED'}</div>
          <div class="metric-sub">${res.decodeRegime} · KV ${res.kvPerTokenKB.toFixed(0)} KB/tok</div>
        </div>
      `;

      noteEl.innerHTML = `<strong>Analytical Roofline Bound (Ideal 100% HW Efficiency):</strong> ${res.hw.name} (${res.hw.note}). Real kernels typically achieve 55%–82% of peak roofline due to kernel launch latency, non-coalesced GQA loads, and TP AllReduce synchronization when TP&gt;1. Amber trajectory dots sweep Decode Batch Size B = 1 &rarr; 256 at fixed context S = ${st.ctx.toLocaleString()}.`;
    }

    [hwSel, modelSel, precSel, batchRange, ctxRange].forEach((el) => {
      el.addEventListener('input', draw);
      el.addEventListener('change', draw);
    });

    window.addEventListener('resize', draw);
    window.addEventListener('themechange', draw);
    draw();
  }

  document.addEventListener('DOMContentLoaded', initRooflineExplorer);
})();
