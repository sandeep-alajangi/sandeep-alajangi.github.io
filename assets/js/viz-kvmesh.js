/* ==========================================================================
   ENG-002: kvmesh — 3 Precision Engineering Instruments (Zero-Overlap)
   1. Bulk P->D vs. Layer-Wise Pipelined Transfer & Saturation Fallback
   2. Prefix-Aware Bounded-Load Locality Router vs. RR / P2C / Consistent Hash
   3. 3-Tier KV Prefetch vs. Recompute Crossover (L*) Plot with Live HUD
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     LAB 01: Layer-Wise Pipelined P->D Transfer Timeline & Saturation Fallback
     ------------------------------------------------------------------------ */
  function initPDPipeline() {
    const root = document.getElementById('viz-pd-pipeline');
    if (!root) return;

    const canvas = document.getElementById('pd-canvas');
    const bwSlider = document.getElementById('pd-bw');
    const layersSlider = document.getElementById('pd-layers');
    const promptSlider = document.getElementById('pd-prompt');

    const bwVal = document.getElementById('pd-bw-val');
    const layersVal = document.getElementById('pd-layers-val');
    const promptVal = document.getElementById('pd-prompt-val');
    const badgeEl = document.getElementById('pd-status-badge');
    const metricsEl = document.getElementById('pd-metrics');
    const footEl = document.getElementById('pd-footnote');

    let prec = 'fp16';

    function draw() {
      const bwGBs = parseFloat(bwSlider.value);
      const L = parseInt(layersSlider.value, 10);
      const S = parseInt(promptSlider.value, 10);
      const kvBytesPerElem = prec === 'fp8' ? 1.0 : 2.0;

      bwVal.textContent = `${bwGBs} GB/s`;
      layersVal.textContent = `L = ${L}`;
      promptVal.textContent = `${(S / 1024).toFixed(0)}K TOK`;

      // 70B-class GQA (n_kv_heads=8, d_head=128) scaled by L layers
      const kvBytesPerLayer = 2 * 8 * 128 * kvBytesPerElem * S;
      const totalKvMiB = (kvBytesPerLayer * L) / (1024 * 1024);

      const layerFlops = 2 * 8.8e8 * S + 2 * S * S * 8192;
      const effFlopsSec = 650e12;
      const tCompLayerMs = (layerFlops / effFlopsSec) * 1000;
      const tCompTotalMs = tCompLayerMs * L;

      const tXferLayerMs = (kvBytesPerLayer / (bwGBs * 1e9)) * 1000 + 0.04;
      const tXferTotalMs = tXferLayerMs * L;

      const bulkTTFT = tCompTotalMs + tXferTotalMs;

      const compSpans = [];
      const xferSpans = [];
      let prevXferEnd = 0;
      for (let i = 0; i < L; i++) {
        const cStart = i * tCompLayerMs;
        const cEnd = (i + 1) * tCompLayerMs;
        const xStart = Math.max(cEnd, prevXferEnd);
        const xEnd = xStart + tXferLayerMs;
        compSpans.push({ start: cStart, end: cEnd });
        xferSpans.push({ start: xStart, end: xEnd });
        prevXferEnd = xEnd;
      }
      const pipeTTFT = prevXferEnd;
      const exposedXferMs = Math.max(0, pipeTTFT - tCompTotalMs);
      const hiddenXferMs = Math.max(0, tXferTotalMs - exposedXferMs);
      const overlapPct = tXferTotalMs > 0 ? (hiddenXferMs / tXferTotalMs) * 100 : 100;
      const saturated = tXferLayerMs > tCompLayerMs;

      if (saturated) {
        badgeEl.textContent = 'LINK SATURATED // FALLBACK ACTIVE';
        badgeEl.className = 'spec-tag sig-fault';
      } else {
        badgeEl.textContent = `PIPELINED // ${overlapPct.toFixed(0)}% HIDDEN`;
        badgeEl.className = 'spec-tag sig-ok';
      }

      const t = window.getThemeTokens();
      const { ctx, w, h } = window.setupHiDPICanvas(canvas, 326);
      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { top: 22, right: 24, bottom: 44, left: 132 };
      const plotW = w - pad.left - pad.right;
      const maxTime = Math.max(bulkTTFT, pipeTTFT) * 1.08;
      const xOf = (ms) => pad.left + (ms / maxTime) * plotW;

      // Auto-spaced X ticks (>= 54px separation)
      const candidates = [5, 10, 20, 50, 100, 200, 500, 1000];
      let stepMs = 50;
      for (const s of candidates) {
        if ((s / maxTime) * plotW >= 54) {
          stepMs = s;
          break;
        }
      }

      ctx.strokeStyle = t.gridMinor;
      ctx.lineWidth = 1;
      ctx.font = `500 9.5px ${t.fontMono}`;
      ctx.fillStyle = t.muted;
      ctx.textAlign = 'center';
      for (let ms = 0; ms <= maxTime; ms += stepMs) {
        const x = xOf(ms);
        ctx.beginPath();
        ctx.moveTo(x, pad.top);
        ctx.lineTo(x, h - pad.bottom);
        ctx.stroke();
        ctx.fillText(`${Math.round(ms)}ms`, x, h - pad.bottom + 16);
      }

      ctx.fillStyle = t.secondary;
      ctx.font = `500 9.5px ${t.fontMono}`;
      ctx.textAlign = 'center';
      ctx.fillText('PREFILL + KV TRANSFER TIMELINE [MS]', pad.left + plotW / 2, h - 8);

      function rowLabel(y, title, sub) {
        ctx.textAlign = 'right';
        ctx.fillStyle = t.ink;
        ctx.font = `600 10px ${t.fontMono}`;
        ctx.fillText(title, pad.left - 12, y + 14);
        ctx.fillStyle = t.muted;
        ctx.font = `500 9px ${t.fontMono}`;
        ctx.fillText(sub, pad.left - 12, y + 28);
      }

      // Row 1: Bulk P->D (y = 32..68)
      const r1Y = 32;
      const r1H = 36;
      rowLabel(r1Y, 'BULK P\u2192D', `${bulkTTFT.toFixed(1)} ms`);
      const wComp1 = Math.max(2, xOf(tCompTotalMs) - xOf(0));
      const wXfer1 = Math.max(2, xOf(bulkTTFT) - xOf(tCompTotalMs));

      ctx.fillStyle = t.sigCompute;
      ctx.fillRect(xOf(0), r1Y, wComp1, r1H);
      ctx.fillStyle = t.sigFault;
      ctx.fillRect(xOf(tCompTotalMs), r1Y, wXfer1, r1H);

      ctx.font = `600 9px ${t.fontMono}`;
      ctx.fillStyle = t.isDark ? '#0B0D0E' : '#ffffff';
      ctx.textAlign = 'center';
      const cLbl = `COMPUTE (${L}L)`;
      if (window.VizGeom.fitsInside(ctx, cLbl, wComp1, 10)) {
        ctx.fillText(cLbl, xOf(0) + wComp1 / 2, r1Y + 21);
      }
      ctx.fillStyle = '#ffffff';
      const xLbl = `BULK ${totalKvMiB.toFixed(0)} MiB`;
      if (window.VizGeom.fitsInside(ctx, xLbl, wXfer1, 10)) {
        ctx.fillText(xLbl, xOf(tCompTotalMs) + wXfer1 / 2, r1Y + 21);
      }

      // Row 2: kvmesh Layer-Wise Pipeline — draw every individual layer compute & true DMA pulse (no bucket aliasing)
      const r2Y = 104;
      rowLabel(r2Y + 8, 'KVMESH PIPE', `${pipeTTFT.toFixed(1)} ms`);

      // Subtle background well for the DMA lane so idle interconnect gaps are immediately visible
      ctx.fillStyle = t.panel;
      ctx.fillRect(pad.left, r2Y + 28, plotW, 24);
      ctx.strokeStyle = t.border;
      ctx.strokeRect(pad.left, r2Y + 28, plotW, 24);

      for (let i = 0; i < L; i++) {
        const cS = compSpans[i].start;
        const cE = compSpans[i].end;
        const xS = xferSpans[i].start;
        const xE = xferSpans[i].end;

        const cW = Math.max(1.5, xOf(cE) - xOf(cS) - 0.8);
        ctx.fillStyle = t.sigCompute;
        ctx.fillRect(xOf(cS), r2Y, cW, 24);

        const isExposed = xE > tCompTotalMs;
        const xW = Math.max(2, xOf(xE) - xOf(xS) - (saturated ? 0.5 : 0.4));
        ctx.fillStyle = saturated && isExposed ? t.sigFault : t.sigOrange;
        ctx.fillRect(xOf(xS), r2Y + 28, xW, 24);
      }

      // Decode-ready vertical hairline + collision-checked tag
      const pipeEndX = xOf(pipeTTFT);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = t.sigOk;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pipeEndX, r2Y - 6);
      ctx.lineTo(pipeEndX, r2Y + 58);
      ctx.stroke();
      ctx.restore();

      const readyLbl = `DECODE READY ${pipeTTFT.toFixed(1)}ms`;
      ctx.font = `600 9px ${t.fontMono}`;
      const rw = Math.ceil(ctx.measureText(readyLbl).width) + 10;
      const rx = Math.min(pad.left + plotW - rw, Math.max(pad.left, pipeEndX - rw / 2));
      ctx.fillStyle = t.surface;
      ctx.strokeStyle = t.sigOk;
      ctx.lineWidth = 1;
      ctx.fillRect(rx, r2Y + 62, rw, 16);
      ctx.strokeRect(rx, r2Y + 62, rw, 16);
      ctx.fillStyle = t.sigOk;
      ctx.textAlign = 'center';
      ctx.fillText(readyLbl, rx + rw / 2, r2Y + 73);

      // Row 3: Isolated Decode Pool (y = 208..244; >= 28px clearance below tag)
      const r3Y = 208;
      const r3H = 36;
      rowLabel(r3Y, 'DECODE POOL', saturated ? 'FALLBACK' : '0 STALL');
      ctx.fillStyle = t.panel;
      ctx.strokeStyle = t.borderStrong;
      ctx.fillRect(pad.left, r3Y, plotW, r3H);
      ctx.strokeRect(pad.left, r3Y, plotW, r3H);

      const isoW = Math.max(2, pipeEndX - pad.left);
      ctx.fillStyle = t.sigOk;
      ctx.globalAlpha = 0.2;
      ctx.fillRect(pad.left, r3Y, isoW, r3H);
      ctx.globalAlpha = 1;

      const isoLbl = 'ISOLATED DECODE POOL: ACTIVE USERS SERVED WITH 0 PREFILL INTERFERENCE';
      const isoShort = 'ISOLATED DECODE POOL (0 STALL)';
      ctx.font = `600 9.5px ${t.fontMono}`;
      ctx.fillStyle = t.sigOk;
      ctx.textAlign = 'left';
      if (window.VizGeom.fitsInside(ctx, isoLbl, plotW, 16)) {
        ctx.fillText(isoLbl, pad.left + 10, r3Y + 21);
      } else if (window.VizGeom.fitsInside(ctx, isoShort, plotW, 16)) {
        ctx.fillText(isoShort, pad.left + 10, r3Y + 21);
      }

      const savedMs = bulkTTFT - pipeTTFT;
      const ttftReductionPct = (savedMs / bulkTTFT) * 100;

      metricsEl.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">KV Payload (${prec.toUpperCase()})</div>
          <div class="metric-v">${totalKvMiB >= 1024 ? (totalKvMiB / 1024).toFixed(2) + ' GiB' : totalKvMiB.toFixed(0) + ' MiB'}</div>
          <div class="metric-sub">${(kvBytesPerLayer / (1024 * 1024)).toFixed(2)} MiB / layer</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Transfer Overlap Hidden</div>
          <div class="metric-v" style="color:${saturated ? 'var(--sig-fault)' : 'var(--sig-ok)'}">${overlapPct.toFixed(1)}%</div>
          <div class="metric-sub">${tXferLayerMs.toFixed(2)}ms xfer vs ${tCompLayerMs.toFixed(2)}ms comp/L</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Pipelined vs Bulk TTFT</div>
          <div class="metric-v" style="color:var(--sig-compute)">${pipeTTFT.toFixed(1)} ms</div>
          <div class="metric-sub">Bulk: ${bulkTTFT.toFixed(1)} ms (&minus;${ttftReductionPct.toFixed(1)}%)</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Exposed Transfer Tail</div>
          <div class="metric-v" style="color:${saturated ? 'var(--sig-fault)' : 'var(--sig-orange)'}">${exposedXferMs.toFixed(2)} ms</div>
          <div class="metric-sub">${saturated ? 'Link BW below layer rate' : 'Bounded by final single layer'}</div>
        </div>
      `;

      footEl.innerHTML = saturated
        ? `<strong>Saturation Fallback Triggered:</strong> At ${bwGBs} GB/s, per-layer KV transfer (<em>T</em><sub>xfer,&ell;</sub> = ${tXferLayerMs.toFixed(2)} ms) exceeds per-layer compute (<em>T</em><sub>comp,&ell;</sub> = ${tCompLayerMs.toFixed(2)} ms), growing an exposed DMA backlog of ${exposedXferMs.toFixed(1)} ms. <code>kvmesh</code> detects monotonic frame-timestamp skew and switches to FP8 wire compression or local chunked decode fallback.`
        : `<strong>Pipeline Equilibrium:</strong> Because <em>T</em><sub>xfer,&ell;</sub> (${tXferLayerMs.toFixed(2)} ms) &le; <em>T</em><sub>comp,&ell;</sub> (${tCompLayerMs.toFixed(2)} ms), layers 0&hellip;${L - 2} transfer underneath Prefill compute, leaving visible idle DMA gaps on fast links and exposing only the final layer (${exposedXferMs.toFixed(2)} ms) before Decode begins.`;
    }

    function clearPreset() {
      if (window.VizPresetUI) window.VizPresetUI.clear(root, '[data-pd-preset]');
    }

    const PD_PRESETS = {
      baseline:  { bw: 50,  layers: 64, prompt: 8192,  prec: 'fp16' },
      saturated: { bw: 1,   layers: 64, prompt: 8192,  prec: 'fp16' },
      fp8_fix:   { bw: 1,   layers: 64, prompt: 8192,  prec: 'fp8'  },
      nvlink32k: { bw: 200, layers: 80, prompt: 32768, prec: 'fp8'  },
    };

    root.querySelectorAll('[data-pd-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PD_PRESETS[btn.getAttribute('data-pd-preset')];
        if (!p) return;
        if (window.VizPresetUI) window.VizPresetUI.setActive(root, '[data-pd-preset]', btn);
        bwSlider.value = String(p.bw);
        layersSlider.value = String(p.layers);
        promptSlider.value = String(p.prompt);
        prec = p.prec;
        root.querySelectorAll('[data-pd-prec]').forEach((b) =>
          b.classList.toggle('active', b.getAttribute('data-pd-prec') === prec)
        );
        draw();
      });
    });

    root.querySelectorAll('[data-pd-prec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearPreset();
        root.querySelectorAll('[data-pd-prec]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        prec = btn.getAttribute('data-pd-prec');
        draw();
      });
    });

    [bwSlider, layersSlider, promptSlider].forEach((el) =>
      el.addEventListener('input', () => {
        clearPreset();
        draw();
      })
    );
    window.addEventListener('resize', draw);
    window.addEventListener('themechange', draw);
    draw();
  }

  /* ------------------------------------------------------------------------
     LAB 02: Prefix-Aware Bounded-Load Locality Router vs. RR / P2C / Hash
     ------------------------------------------------------------------------ */
  function initLocalityRouter() {
    const root = document.getElementById('viz-locality-router');
    if (!root) return;

    const skewSlider = document.getElementById('lr-skew');
    const loadSlider = document.getElementById('lr-load');
    const nodesSlider = document.getElementById('lr-nodes');
    const skewVal = document.getElementById('lr-skew-val');
    const loadVal = document.getElementById('lr-load-val');
    const nodesVal = document.getElementById('lr-nodes-val');
    const stageEl = document.getElementById('lr-stage');
    const metricsEl = document.getElementById('lr-metrics');
    const footEl = document.getElementById('lr-footnote');

    let policy = 'locality';

    function mulberry32(seed) {
      return function () {
        let t = (seed += 0x6d2b79f5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    function simulate() {
      const alpha = parseFloat(skewSlider.value);
      const qps = parseInt(loadSlider.value, 10);
      const N = parseInt(nodesSlider.value, 10);

      skewVal.innerHTML = `ZIPF <span style="text-transform:none;">&alpha;</span> = ${alpha.toFixed(1)}`;
      loadVal.textContent = `${qps} REQ/S`;
      nodesVal.textContent = `${N} NODES`;

      const numPrefixes = 16;
      const numReqs = 480;
      const rng = mulberry32(421337);

      const weights = [];
      let wSum = 0;
      for (let i = 1; i <= numPrefixes; i++) {
        const w = 1 / Math.pow(i, alpha);
        weights.push(w);
        wSum += w;
      }
      const cdf = [];
      let acc = 0;
      for (let i = 0; i < numPrefixes; i++) {
        acc += weights[i] / wSum;
        cdf.push(acc);
      }

      const nodes = Array.from({ length: N }, (_, idx) => ({
        id: idx,
        queue: 0,
        totalReqs: 0,
        hits: 0,
        cache: new Set(),
        cacheOrder: [],
      }));

      const CACHE_CAP = 4;
      const BOUNDED_CAP = Math.max(3, Math.ceil((qps / N) * 0.16));
      const ttfts = [];
      let totalHits = 0;

      function touchCache(node, prefixId) {
        if (node.cache.has(prefixId)) {
          node.cacheOrder = node.cacheOrder.filter((x) => x !== prefixId);
          node.cacheOrder.push(prefixId);
          return true;
        }
        if (node.cacheOrder.length >= CACHE_CAP) {
          const evict = node.cacheOrder.shift();
          node.cache.delete(evict);
        }
        node.cache.add(prefixId);
        node.cacheOrder.push(prefixId);
        return false;
      }

      for (let r = 0; r < numReqs; r++) {
        const serviceDrain = Math.max(0.18, 22 / qps);
        nodes.forEach((nd) => {
          nd.queue = Math.max(0, nd.queue - serviceDrain * 0.45);
        });

        const u = rng();
        let prefixId = cdf.findIndex((c) => u <= c);
        if (prefixId < 0) prefixId = numPrefixes - 1;

        const homeNode = prefixId % N;
        const backupNode = (prefixId * 7 + 3) % N;
        let chosen = 0;

        if (policy === 'rr') {
          chosen = r % N;
        } else if (policy === 'p2c') {
          const a = Math.floor(rng() * N);
          const b = Math.floor(rng() * N);
          chosen = nodes[a].queue <= nodes[b].queue ? a : b;
        } else if (policy === 'hash') {
          chosen = homeNode;
        } else {
          const avgQ = nodes.reduce((s, n) => s + n.queue, 0) / N;
          const threshold = Math.max(BOUNDED_CAP, avgQ * 1.35 + 2);
          if (nodes[homeNode].queue <= threshold) {
            chosen = homeNode;
          } else if (nodes[backupNode].queue <= threshold) {
            chosen = backupNode;
          } else {
            let best = 0;
            for (let k = 1; k < N; k++) {
              if (nodes[k].queue < nodes[best].queue) best = k;
            }
            chosen = best;
          }
        }

        const nd = nodes[chosen];
        const hit = touchCache(nd, prefixId);
        nd.totalReqs++;
        if (hit) {
          nd.hits++;
          totalHits++;
        }

        const serviceMs = hit ? 38 : 165;
        const queueWaitMs = nd.queue * 24;
        ttfts.push(serviceMs + queueWaitMs);
        nd.queue += hit ? 0.55 : 1.35;
      }

      ttfts.sort((a, b) => a - b);
      const p50 = ttfts[Math.floor(ttfts.length * 0.5)];
      const p95 = ttfts[Math.floor(ttfts.length * 0.95)];
      const hitRate = (totalHits / numReqs) * 100;
      const meanReqs = numReqs / N;
      const maxReqs = Math.max(...nodes.map((n) => n.totalReqs));
      const skewRatio = maxReqs / meanReqs;

      const cards = nodes
        .map((nd) => {
          const sharePct = ((nd.totalReqs / numReqs) * 100).toFixed(0);
          const ndHit = nd.totalReqs ? ((nd.hits / nd.totalReqs) * 100).toFixed(0) : 0;
          const barW = Math.min(100, (nd.totalReqs / Math.max(1, maxReqs)) * 100);
          const hot = nd.totalReqs > meanReqs * 1.65;
          return `
            <div style="background:var(--bg-surface);padding:10px 12px;border:1px solid ${hot ? 'var(--sig-fault)' : 'var(--border)'};">
              <div style="display:flex;justify-content:space-between;align-items:center;font-family:var(--font-mono);font-size:10.5px;margin-bottom:6px;">
                <strong>NODE-${String(nd.id).padStart(2, '0')}</strong>
                <span style="color:${hot ? 'var(--sig-fault)' : 'var(--sig-ok)'};font-weight:600;">${hot ? 'HOTSPOT' : ndHit + '% HIT'}</span>
              </div>
              <div style="height:7px;background:var(--bg-panel);border:1px solid var(--border);margin-bottom:6px;">
                <div style="height:100%;width:${barW}%;background:${hot ? 'var(--sig-fault)' : 'var(--sig-compute)'};"></div>
              </div>
              <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:9.5px;color:var(--ink-muted);">
                <span>${nd.totalReqs} reqs (${sharePct}%)</span>
                <span>LRU: ${nd.cacheOrder.map((p) => 'P' + p).join(',')}</span>
              </div>
            </div>
          `;
        })
        .join('');

      stageEl.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(178px,1fr));gap:8px;">
          ${cards}
        </div>
      `;

      const goodTail = p95 <= 240;
      metricsEl.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">Cluster Prefix Hit Rate</div>
          <div class="metric-v" style="color:var(--sig-ok)">${hitRate.toFixed(1)}%</div>
          <div class="metric-sub">${totalHits} / ${numReqs} cold prefills skipped</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Simulated P50 / P95 TTFT</div>
          <div class="metric-v" style="color:${goodTail ? 'var(--sig-compute)' : 'var(--sig-fault)'}">${Math.round(p50)} / ${Math.round(p95)} ms</div>
          <div class="metric-sub">Hit=38ms, Miss=165ms + queue wait</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Max / Mean Load Skew</div>
          <div class="metric-v" style="color:${skewRatio > 1.7 ? 'var(--sig-fault)' : 'var(--sig-ok)'}">${skewRatio.toFixed(2)}&times;</div>
          <div class="metric-sub">Peak node handled ${maxReqs} reqs</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Routing Regime</div>
          <div class="metric-v" style="color:${policy === 'locality' ? 'var(--sig-ok)' : 'var(--sig-bw)'}">${policy === 'locality' ? 'BOUNDED LOCALITY' : policy === 'hash' && skewRatio > 1.7 ? 'HOTSPOT SKEW' : 'CACHE THRASH'}</div>
          <div class="metric-sub">${N} nodes &middot; Zipf &alpha;=${alpha.toFixed(1)}</div>
        </div>
      `;

      const notes = {
        rr: `<strong>Stateless Round-Robin:</strong> Maintains near-1.0&times; queue balance, but scatters identical system prompts uniformly across all ${N} nodes—driving cluster prefix hit rate down to <strong>${hitRate.toFixed(1)}%</strong>.`,
        p2c: `<strong>Power-of-Two-Choices (P2C):</strong> Balances queues cleanly while remaining prefix-blind, discarding warm Radix trees on neighboring replicas and repeating cold prefill work.`,
        hash: `<strong>Naive Consistent Hashing:</strong> Pins every prefix rigidly to a single replica. Under Zipf skew (&alpha;=${alpha.toFixed(1)}), hot prefixes saturate <code>NODE-00</code> (${skewRatio.toFixed(2)}&times; skew) and inflate P95 TTFT.`,
        locality: `<strong>kvmesh Bounded-Load Locality:</strong> Routes to the prefix-warm owner up to its bounded queue threshold, then spills overflow traffic to a deterministic secondary replica—sustaining <strong>${hitRate.toFixed(1)}% hits</strong> while holding P95 TTFT at <strong>${Math.round(p95)} ms</strong>.`,
      };
      footEl.innerHTML = notes[policy];
    }

    function clearPreset() {
      if (window.VizPresetUI) window.VizPresetUI.clear(root, '[data-lr-preset]');
    }

    const LR_PRESETS = {
      baseline:  { policy: 'locality', skew: 1.2, load: 140, nodes: 8 },
      hot_hash:  { policy: 'hash',     skew: 1.6, load: 200, nodes: 8 },
      spillover: { policy: 'locality', skew: 1.6, load: 200, nodes: 8 },
      uniform:   { policy: 'rr',       skew: 0.0, load: 140, nodes: 8 },
    };

    root.querySelectorAll('[data-lr-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = LR_PRESETS[btn.getAttribute('data-lr-preset')];
        if (!p) return;
        if (window.VizPresetUI) window.VizPresetUI.setActive(root, '[data-lr-preset]', btn);
        policy = p.policy;
        root.querySelectorAll('[data-lr-policy]').forEach((b) =>
          b.classList.toggle('active', b.getAttribute('data-lr-policy') === policy)
        );
        skewSlider.value = String(p.skew);
        loadSlider.value = String(p.load);
        nodesSlider.value = String(p.nodes);
        simulate();
      });
    });

    root.querySelectorAll('[data-lr-policy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearPreset();
        root.querySelectorAll('[data-lr-policy]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        policy = btn.getAttribute('data-lr-policy');
        simulate();
      });
    });

    [skewSlider, loadSlider, nodesSlider].forEach((el) =>
      el.addEventListener('input', () => {
        clearPreset();
        simulate();
      })
    );
    simulate();
  }

  /* ------------------------------------------------------------------------
     LAB 03: 3-Tier KV Prefetch vs. Recompute Crossover (L*) Plot + Live HUD
     ------------------------------------------------------------------------ */
  function initTierCrossover() {
    const root = document.getElementById('viz-tier-crossover');
    if (!root) return;

    const canvas = document.getElementById('tier-canvas');
    const ramSlider = document.getElementById('tc-ram-bw');
    const nvmeSlider = document.getElementById('tc-nvme-bw');
    const ramVal = document.getElementById('tc-ram-val');
    const nvmeVal = document.getElementById('tc-nvme-val');
    const hudEl = document.getElementById('tc-hover-hud');
    const metricsEl = document.getElementById('tc-metrics');
    const footEl = document.getElementById('tc-footnote');

    const MODELS = {
      '8b':  { params: 8.03e9, L: 32, d: 4096, kvHeads: 8, dHead: 128, effTflops: 550 },
      '70b': { params: 70.6e9, L: 80, d: 8192, kvHeads: 8, dHead: 128, effTflops: 650 },
    };

    let modelKey = '70b';
    let precKey = 'fp16';
    let hoverX = null;

    function draw() {
      const m = MODELS[modelKey];
      const ramGBs = parseFloat(ramSlider.value);
      const nvmeGBs = parseFloat(nvmeSlider.value);
      const kvB = precKey === 'fp8' ? 1.0 : 2.0;

      ramVal.textContent = `${ramGBs} GB/s`;
      nvmeVal.textContent = `${nvmeGBs} GB/s`;

      const kvBytesPerTok = 2 * m.L * m.kvHeads * m.dHead * kvB;

      const recompMs = (N) => ((2 * m.params * N + 2 * m.L * m.d * N * N) / (m.effTflops * 1e12)) * 1000;
      const ramFetchMs = (N) => 0.15 + ((N * kvBytesPerTok) / (ramGBs * 1e9)) * 1000;
      const nvmeFetchMs = (N) => 0.65 + ((N * kvBytesPerTok) / (nvmeGBs * 1e9)) * 1000;

      function findCrossover(fetchFn) {
        for (let n = 128; n <= 131072; n += 128) {
          if (fetchFn(n) <= recompMs(n)) return n;
        }
        return null;
      }

      const lStarRam = findCrossover(ramFetchMs);
      const lStarNvme = findCrossover(nvmeFetchMs);

      const t = window.getThemeTokens();
      const { ctx, w, h } = window.setupHiDPICanvas(canvas, 340);
      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { top: 22, right: 24, bottom: 44, left: 66 };
      const plotW = w - pad.left - pad.right;
      const plotH = h - pad.top - pad.bottom;

      const minNLog = Math.log10(512);
      const maxNLog = Math.log10(131072);
      const maxY = Math.max(recompMs(131072), nvmeFetchMs(131072)) * 1.25;
      const minYLog = Math.log10(1);
      const maxYLog = Math.log10(Math.max(100, maxY));

      const xOf = (n) => pad.left + ((Math.log10(n) - minNLog) / (maxNLog - minNLog)) * plotW;
      const yOf = (ms) => {
        const ly = Math.log10(Math.max(1, ms));
        return pad.top + plotH - ((ly - minYLog) / (maxYLog - minYLog)) * plotH;
      };
      const invX = (px) => Math.pow(10, minNLog + ((px - pad.left) / plotW) * (maxNLog - minNLog));

      // Gridlines (major + clean tick spacing)
      ctx.strokeStyle = t.gridMajor;
      ctx.lineWidth = 1;
      ctx.font = `500 9.5px ${t.fontMono}`;
      ctx.fillStyle = t.muted;

      let lastTickX = -999;
      [512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072].forEach((n) => {
        const x = xOf(n);
        ctx.beginPath();
        ctx.moveTo(x, pad.top);
        ctx.lineTo(x, pad.top + plotH);
        ctx.stroke();
        if (x - lastTickX >= 40) {
          ctx.textAlign = 'center';
          ctx.fillText(n >= 1024 ? `${n / 1024}K` : String(n), x, pad.top + plotH + 16);
          lastTickX = x;
        }
      });

      [1, 10, 100, 1000, 10000].forEach((ms) => {
        if (Math.log10(ms) > maxYLog) return;
        const y = yOf(ms);
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();
        ctx.textAlign = 'right';
        ctx.fillText(ms >= 1000 ? `${ms / 1000}s` : `${ms}ms`, pad.left - 8, y + 3.5);
      });

      ctx.strokeStyle = t.borderStrong;
      ctx.strokeRect(pad.left, pad.top, plotW, plotH);

      ctx.fillStyle = t.secondary;
      ctx.font = `500 9.5px ${t.fontMono}`;
      ctx.textAlign = 'center';
      ctx.fillText('CACHED PREFIX LENGTH L [TOKENS, LOG10]', pad.left + plotW / 2, h - 8);

      ctx.save();
      ctx.translate(15, pad.top + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText('LATENCY [MS, LOG10]', 0, 0);
      ctx.restore();

      function plotCurve(fn, color, dashed) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        if (dashed) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        const steps = 100;
        for (let i = 0; i <= steps; i++) {
          const n = Math.pow(10, minNLog + (i / steps) * (maxNLog - minNLog));
          const x = xOf(n);
          const y = yOf(fn(n));
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      }

      plotCurve(recompMs, t.sigFault, false);
      plotCurve(ramFetchMs, t.sigOk, false);
      plotCurve(nvmeFetchMs, t.sigOrange, true);

      // Collision-checked crossover badges
      const occupied = [];
      const bounds = { left: pad.left, right: pad.left + plotW, top: pad.top, bottom: pad.top + plotH };

      function markCross(lStar, fn, color, label) {
        if (!lStar || lStar < 512) return;
        const x = xOf(lStar);
        const y = yOf(fn(lStar));

        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, pad.top + plotH);
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = t.bg;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        const txt = `${label} = ${(lStar / 1024).toFixed(1)}K`;
        ctx.font = `600 9.5px ${t.fontMono}`;
        const tw = Math.ceil(ctx.measureText(txt).width) + 12;
        const box = window.VizGeom.placeCallout(
          { x: x - tw / 2, y: y - 26, w: tw, h: 18 },
          occupied,
          bounds
        );

        ctx.fillStyle = t.surface;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.1;
        ctx.fillRect(box.x, box.y, box.w, box.h);
        ctx.strokeRect(box.x, box.y, box.w, box.h);
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.fillText(txt, box.x + box.w / 2, box.y + 12.5);
      }

      markCross(lStarRam, ramFetchMs, t.sigOk, 'L*_RAM');
      markCross(lStarNvme, nvmeFetchMs, t.sigOrange, 'L*_NVMe');

      // Live Crosshair Hover HUD
      if (hoverX !== null && hoverX >= pad.left && hoverX <= pad.left + plotW) {
        const n = invX(hoverX);
        ctx.save();
        ctx.strokeStyle = t.ink;
        ctx.globalAlpha = 0.35;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hoverX, pad.top);
        ctx.lineTo(hoverX, pad.top + plotH);
        ctx.stroke();
        ctx.restore();
        if (hudEl) {
          hudEl.textContent = `L = ${Math.round(n).toLocaleString()} TOK | RECOMP = ${recompMs(n).toFixed(1)}ms | RAM = ${ramFetchMs(n).toFixed(1)}ms | NVME = ${nvmeFetchMs(n).toFixed(1)}ms`;
        }
      } else if (hudEl) {
        hudEl.textContent = 'HOVER CURVES FOR EXACT RECOMPUTE VS HOST RAM VS NVME FETCH LATENCY';
      }

      const r32 = recompMs(32768);
      const ram32 = ramFetchMs(32768);
      const nvme32 = nvmeFetchMs(32768);

      metricsEl.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">Host RAM Crossover L*</div>
          <div class="metric-v" style="color:var(--sig-ok)">${lStarRam ? (lStarRam <= 128 ? 'ALWAYS FETCH' : (lStarRam / 1024).toFixed(1) + 'K tok') : '>128K tok'}</div>
          <div class="metric-sub">RAM fetch beats recompute above L*</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">NVMe SSD Crossover L*</div>
          <div class="metric-v" style="color:var(--sig-orange)">${lStarNvme ? (lStarNvme <= 128 ? 'ALWAYS FETCH' : (lStarNvme / 1024).toFixed(1) + 'K tok') : '>128K tok'}</div>
          <div class="metric-sub">NVMe fetch beats recompute above L*</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">32K Speedup (RAM)</div>
          <div class="metric-v" style="color:var(--sig-compute)">${(r32 / ram32).toFixed(1)}&times; faster</div>
          <div class="metric-sub">${ram32.toFixed(0)} ms fetch vs ${r32.toFixed(0)} ms recomp</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">32K Speedup (NVMe)</div>
          <div class="metric-v" style="color:${r32 > nvme32 ? 'var(--sig-ok)' : 'var(--sig-bw)'}">${(r32 / nvme32).toFixed(1)}&times;</div>
          <div class="metric-sub">${nvme32.toFixed(0)} ms NVMe vs ${r32.toFixed(0)} ms recomp</div>
        </div>
      `;

      footEl.innerHTML = `<strong>Quadratic vs. Linear Scaling:</strong> Tiered KV fetch scales strictly linearly <em>O</em>(<em>L</em>) while causal attention recomputation scales quadratically <em>O</em>(<em>L</em><sup>2</sup>). Above crossover <em>L</em><sup>*</sup>, even NVMe SSD prefetch beats Tensor Core recomputation, and FP8 KV halves <em>L</em><sup>*</sup> directly.`;
    }

    function clearPreset() {
      if (window.VizPresetUI) window.VizPresetUI.clear(root, '[data-tc-preset]');
    }

    const TC_PRESETS = {
      baseline:  { model: '70b', prec: 'fp16', ram: 48, nvme: 12 },
      fast_8b:   { model: '8b',  prec: 'fp16', ram: 64, nvme: 16 },
      fp8_70b:   { model: '70b', prec: 'fp8',  ram: 48, nvme: 20 },
      slow_nvme: { model: '70b', prec: 'fp16', ram: 16, nvme: 4  },
    };

    root.querySelectorAll('[data-tc-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = TC_PRESETS[btn.getAttribute('data-tc-preset')];
        if (!p) return;
        if (window.VizPresetUI) window.VizPresetUI.setActive(root, '[data-tc-preset]', btn);
        modelKey = p.model;
        precKey = p.prec;
        root.querySelectorAll('[data-tc-model]').forEach((b) =>
          b.classList.toggle('active', b.getAttribute('data-tc-model') === modelKey)
        );
        root.querySelectorAll('[data-tc-prec]').forEach((b) =>
          b.classList.toggle('active', b.getAttribute('data-tc-prec') === precKey)
        );
        ramSlider.value = String(p.ram);
        nvmeSlider.value = String(p.nvme);
        draw();
      });
    });

    root.querySelectorAll('[data-tc-model]').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearPreset();
        root.querySelectorAll('[data-tc-model]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        modelKey = btn.getAttribute('data-tc-model');
        draw();
      });
    });

    root.querySelectorAll('[data-tc-prec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearPreset();
        root.querySelectorAll('[data-tc-prec]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        precKey = btn.getAttribute('data-tc-prec');
        draw();
      });
    });

    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      hoverX = e.clientX - rect.left;
      draw();
    });
    canvas.addEventListener('mouseleave', () => {
      hoverX = null;
      draw();
    });

    [ramSlider, nvmeSlider].forEach((el) =>
      el.addEventListener('input', () => {
        clearPreset();
        draw();
      })
    );
    window.addEventListener('resize', draw);
    window.addEventListener('themechange', draw);
    draw();
  }

  document.addEventListener('DOMContentLoaded', () => {
    initPDPipeline();
    initLocalityRouter();
    initTierCrossover();
  });
})();
