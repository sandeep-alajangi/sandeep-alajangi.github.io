/* ==========================================================================
   ENG-004: meshgrad — 2 Precision Distributed Training Instruments
   1. Collective Communications Alpha-Beta Crossover Analyzer (HiDPI Canvas)
   2. 1F1B Pipeline Bubble & FSDP Comm-Compute Overlap Timeline (HiDPI Canvas)
   Zero-Overlap Geometry: external HTML legends, fitsInside(), placeCallout()
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     FIG 04.1: Collective Communications Alpha-Beta Crossover Analyzer
     ------------------------------------------------------------------------ */
  function initCollectivesViz() {
    const root = document.getElementById('viz-collectives');
    if (!root) return;

    const canvas = document.getElementById('coll-canvas');
    const ranksSlider = document.getElementById('cl-ranks');
    const bwSlider = document.getElementById('cl-bw');
    const latSlider = document.getElementById('cl-lat');
    const msgSlider = document.getElementById('cl-msg');

    const ranksVal = document.getElementById('cl-ranks-val');
    const bwVal = document.getElementById('cl-bw-val');
    const latVal = document.getElementById('cl-lat-val');
    const msgVal = document.getElementById('cl-msg-val');
    const hudEl = document.getElementById('cl-hover-hud');
    const winnerBadge = document.getElementById('cl-winner-badge');
    const metricsEl = document.getElementById('cl-metrics');
    const footEl = document.getElementById('cl-footnote');

    const RANK_STEPS = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];
    // Message sizes from 4 KiB (2^12) to 1 GiB (2^30)
    const MSG_POWS = [12, 14, 16, 18, 20, 22, 24, 26, 28, 30];

    let hoverX = null;

    function fmtBytes(b) {
      if (b >= 1024 * 1024 * 1024) return (b / (1024 * 1024 * 1024)).toFixed(0) + ' GiB';
      if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(b >= 10 * 1024 * 1024 ? 0 : 1) + ' MiB';
      return Math.round(b / 1024) + ' KiB';
    }

    function fmtTimeUs(us) {
      if (us >= 1e6) return (us / 1e6).toFixed(2) + ' s';
      if (us >= 1000) return (us / 1000).toFixed(us >= 10000 ? 1 : 2) + ' ms';
      return us.toFixed(1) + ' \u00b5s';
    }

    function draw() {
      const N = RANK_STEPS[parseInt(ranksSlider.value, 10)] || 64;
      const bwGBs = parseFloat(bwSlider.value); // GB/s per rank link
      const alphaUs = parseFloat(latSlider.value); // us per hop
      const activeBytes = Math.pow(2, MSG_POWS[parseInt(msgSlider.value, 10)] || 24);

      ranksVal.textContent = `N = ${N} RANKS`;
      bwVal.textContent = `${bwGBs} GB/s`;
      latVal.innerHTML = `${alphaUs.toFixed(1)} <span style="text-transform:none;">&mu;s</span>`;
      msgVal.textContent = fmtBytes(activeBytes);

      // Hockney alpha-beta completion time models (returns microseconds)
      // bytes / (bwGBs * 1e9) * 1e6 = bytes / (bwGBs * 1000)
      const xferUs = (bytes) => bytes / (bwGBs * 1000);
      const log2N = Math.log2(N);
      // Realistic cross-spine contention factor for Rabenseifner on large multi-rail messages (1.28x for N>8)
      const rhdContention = N > 8 ? 1.28 : 1.05;

      const tRing = (M) => 2 * (N - 1) * alphaUs + 2 * ((N - 1) / N) * xferUs(M);
      const tRHD = (M) => 2 * log2N * alphaUs + 2 * rhdContention * ((N - 1) / N) * xferUs(M);
      const tBcast = (M) => log2N * (alphaUs + xferUs(M));
      const tAllToAll = (M) => (N - 1) * alphaUs + ((N - 1) / N) * xferUs(M);

      // Analytical Ring vs Rabenseifner crossover M* (bytes)
      let mStarBytes = null;
      if (N > 2 && rhdContention > 1.0) {
        const num = (N - 1 - log2N) * alphaUs * (bwGBs * 1000);
        const den = (rhdContention - 1.0) * ((N - 1) / N);
        mStarBytes = num / den;
      }

      const ringAct = tRing(activeBytes);
      const rhdAct = tRHD(activeBytes);
      const bcastAct = tBcast(activeBytes);
      const a2aAct = tAllToAll(activeBytes);
      const ringWins = ringAct <= rhdAct;

      winnerBadge.textContent = ringWins ? 'OPTIMAL ALLREDUCE: RING' : 'OPTIMAL ALLREDUCE: HALVING-DOUBLING';
      winnerBadge.className = ringWins ? 'spec-tag sig-compute' : 'spec-tag sig-ok';

      const t = window.getThemeTokens();
      const { ctx, w, h } = window.setupHiDPICanvas(canvas, 355);
      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { top: 22, right: 24, bottom: 44, left: 68 };
      const plotW = w - pad.left - pad.right;
      const plotH = h - pad.top - pad.bottom;

      const minXLog = Math.log10(4096); // 4 KiB
      const maxXLog = Math.log10(1024 * 1024 * 1024); // 1 GiB
      const minYVal = Math.max(1, Math.min(tRHD(4096), tBcast(4096)) * 0.5);
      const maxYVal = Math.max(tRing(1024 * 1024 * 1024), tBcast(1024 * 1024 * 1024), tAllToAll(1024 * 1024 * 1024)) * 1.4;
      const minYLog = Math.floor(Math.log10(minYVal));
      const maxYLog = Math.ceil(Math.log10(maxYVal));

      const xOf = (bytes) => {
        const lx = Math.min(maxXLog, Math.max(minXLog, Math.log10(Math.max(4096, bytes))));
        return pad.left + ((lx - minXLog) / (maxXLog - minXLog)) * plotW;
      };
      const yOf = (us) => {
        const ly = Math.min(maxYLog, Math.max(minYLog, Math.log10(Math.max(1, us))));
        return pad.top + plotH - ((ly - minYLog) / (maxYLog - minYLog)) * plotH;
      };
      const invX = (px) => Math.pow(10, minXLog + ((px - pad.left) / plotW) * (maxXLog - minXLog));

      // Gridlines (power-of-4 bytes on X, power-of-10 us on Y)
      ctx.strokeStyle = t.gridMajor;
      ctx.lineWidth = 1;
      ctx.font = `500 9.5px ${t.fontMono}`;
      ctx.fillStyle = t.muted;

      let lastTickX = -999;
      MSG_POWS.forEach((p) => {
        const bytes = Math.pow(2, p);
        const x = xOf(bytes);
        ctx.beginPath();
        ctx.moveTo(x, pad.top);
        ctx.lineTo(x, pad.top + plotH);
        ctx.stroke();
        if (x - lastTickX >= 48) {
          ctx.textAlign = 'center';
          ctx.fillText(fmtBytes(bytes), x, pad.top + plotH + 16);
          lastTickX = x;
        }
      });

      for (let p = minYLog; p <= maxYLog; p++) {
        const us = Math.pow(10, p);
        const y = yOf(us);
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();
        ctx.textAlign = 'right';
        const lbl = us >= 1e6 ? `${us / 1e6}s` : us >= 1000 ? `${us / 1000}ms` : `${us}\u00b5s`;
        ctx.fillText(lbl, pad.left - 8, y + 3.5);
      }

      ctx.strokeStyle = t.borderStrong;
      ctx.strokeRect(pad.left, pad.top, plotW, plotH);

      ctx.fillStyle = t.secondary;
      ctx.font = `500 9.5px ${t.fontMono}`;
      ctx.textAlign = 'center';
      ctx.fillText('TENSOR PAYLOAD SIZE M [BYTES, LOG10]', pad.left + plotW / 2, h - 8);

      ctx.save();
      ctx.translate(15, pad.top + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText('COMPLETION TIME [LOG10]', 0, 0);
      ctx.restore();

      function plotCurve(fn, color, dashed) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.1;
        if (dashed) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        const steps = 110;
        for (let i = 0; i <= steps; i++) {
          const m = Math.pow(10, minXLog + (i / steps) * (maxXLog - minXLog));
          const x = xOf(m);
          const y = yOf(fn(m));
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      }

      plotCurve(tRing, t.sigCompute, false);
      plotCurve(tRHD, t.sigOk, false);
      plotCurve(tBcast, t.sigBw, true);
      plotCurve(tAllToAll, t.sigOrange, true);

      // Active message size vertical indicator
      const actX = xOf(activeBytes);
      ctx.save();
      ctx.strokeStyle = t.ink;
      ctx.globalAlpha = 0.4;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(actX, pad.top);
      ctx.lineTo(actX, pad.top + plotH);
      ctx.stroke();
      ctx.restore();

      // Collision-checked callouts for Crossover M* and Active M
      const occupied = [];
      const bounds = { left: pad.left, right: pad.left + plotW, top: pad.top, bottom: pad.top + plotH };

      if (mStarBytes && mStarBytes >= 4096 && mStarBytes <= 1024 * 1024 * 1024) {
        const cx = xOf(mStarBytes);
        const cy = yOf(tRing(mStarBytes));
        ctx.beginPath();
        ctx.arc(cx, cy, 5, 0, Math.PI * 2);
        ctx.fillStyle = t.sigOrange;
        ctx.fill();
        ctx.strokeStyle = t.bg;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        const lbl = `CROSSOVER M* = ${fmtBytes(mStarBytes)}`;
        ctx.font = `600 9.5px ${t.fontMono}`;
        const tw = Math.ceil(ctx.measureText(lbl).width) + 12;
        const box = window.VizGeom.placeCallout({ x: cx - tw / 2, y: cy - 26, w: tw, h: 18 }, occupied, bounds);
        ctx.fillStyle = t.surface;
        ctx.strokeStyle = t.sigOrange;
        ctx.lineWidth = 1.1;
        ctx.fillRect(box.x, box.y, box.w, box.h);
        ctx.strokeRect(box.x, box.y, box.w, box.h);
        ctx.fillStyle = t.sigOrange;
        ctx.textAlign = 'center';
        ctx.fillText(lbl, box.x + box.w / 2, box.y + 12.5);
      }

      // Active M points on Ring & RHD
      [
        { y: yOf(ringAct), c: t.sigCompute },
        { y: yOf(rhdAct), c: t.sigOk },
      ].forEach((pt) => {
        ctx.beginPath();
        ctx.arc(actX, pt.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = pt.c;
        ctx.fill();
        ctx.strokeStyle = t.bg;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      });

      // Hover HUD
      if (hoverX !== null && hoverX >= pad.left && hoverX <= pad.left + plotW) {
        const hm = invX(hoverX);
        ctx.save();
        ctx.strokeStyle = t.sigOrange;
        ctx.globalAlpha = 0.5;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hoverX, pad.top);
        ctx.lineTo(hoverX, pad.top + plotH);
        ctx.stroke();
        ctx.restore();
        if (hudEl) {
          hudEl.textContent = `M = ${fmtBytes(hm)} | RING = ${fmtTimeUs(tRing(hm))} | RHD = ${fmtTimeUs(tRHD(hm))} | BCAST = ${fmtTimeUs(tBcast(hm))} | ALL2ALL = ${fmtTimeUs(tAllToAll(hm))}`;
        }
      } else if (hudEl) {
        hudEl.textContent = 'HOVER PLOT FOR EXACT COLLECTIVE COMPLETION TIMES ACROSS ALL 4 ALGORITHMS';
      }

      // Effective algorithmic bus bandwidth for Ring-AllReduce: 2 * (N-1)/N * M / T
      const ringEffBusGBs = (2 * ((N - 1) / N) * activeBytes) / (ringAct * 1000);

      metricsEl.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">Ring-AllReduce (${fmtBytes(activeBytes)})</div>
          <div class="metric-v" style="color:var(--sig-compute)">${fmtTimeUs(ringAct)}</div>
          <div class="metric-sub">Eff bus BW: ${ringEffBusGBs.toFixed(1)} / ${bwGBs} GB/s</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Rabenseifner RHD</div>
          <div class="metric-v" style="color:var(--sig-ok)">${fmtTimeUs(rhdAct)}</div>
          <div class="metric-sub">${(ringAct / rhdAct).toFixed(2)}&times; vs Ring at ${fmtBytes(activeBytes)}</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Tree Bcast / MoE All2All</div>
          <div class="metric-v" style="color:var(--sig-bw)">${fmtTimeUs(bcastAct)} / ${fmtTimeUs(a2aAct)}</div>
          <div class="metric-sub">log2(N)=${log2N.toFixed(0)} hops vs ${N - 1} peers</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Ring / RHD Crossover M*</div>
          <div class="metric-v" style="color:var(--sig-orange)">${mStarBytes ? fmtBytes(mStarBytes) : 'N/A'}</div>
          <div class="metric-sub">RHD wins &lt; M*; Ring wins &gt; M*</div>
        </div>
      `;

      footEl.innerHTML = `<strong>Alpha-Beta Selection Policy (N = ${N}, &beta; = ${bwGBs} GB/s, &alpha; = ${alphaUs.toFixed(1)} &mu;s):</strong> Ring-AllReduce pays linear hop latency 2(<em>N</em>&minus;1)&alpha; = ${fmtTimeUs(2 * (N - 1) * alphaUs)}, which dominates small gradient buckets and high rank counts. Switching to Rabenseifner Halving&ndash;Doubling below <em>M</em><sup>*</sup> cuts latency steps to 2 log<sub>2</sub>(<em>N</em>)&alpha; = ${fmtTimeUs(2 * log2N * alphaUs)}, while Ring dominates large multi-rail gradient buckets above <em>M</em><sup>*</sup>.`;
    }

    function clearPreset() {
      if (window.VizPresetUI) window.VizPresetUI.clear(root, '[data-cl-preset]');
    }

    const PRESETS = {
      ib64:     { r: 5, bw: 50,  lat: 4.5, msg: 6 },  // Baseline: 64 GPUs, 50 GB/s IB NDR
      nvlink8:  { r: 2, bw: 450, lat: 1.5, msg: 8 },  // 8 GPUs, 450 GB/s NVLink, 64 MiB (Ring wins)
      mega1024: { r: 9, bw: 50,  lat: 6.0, msg: 6 },  // 1024 GPUs, 50 GB/s IB (RHD wins 13x)
      eth100g:  { r: 4, bw: 12.5,lat: 14.0,msg: 5 },  // 32 GPUs, 100GbE
    };

    root.querySelectorAll('[data-cl-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-cl-preset')];
        if (!p) return;
        if (window.VizPresetUI) window.VizPresetUI.setActive(root, '[data-cl-preset]', btn);
        ranksSlider.value = String(p.r);
        bwSlider.value = String(p.bw);
        latSlider.value = String(p.lat);
        msgSlider.value = String(p.msg);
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

    [ranksSlider, bwSlider, latSlider, msgSlider].forEach((el) =>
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
     FIG 04.2: 1F1B Pipeline Bubble & FSDP Comm-Compute Overlap Timeline
     ------------------------------------------------------------------------ */
  function initPipelineFSDP() {
    const root = document.getElementById('viz-pipeline-fsdp');
    if (!root) return;

    const canvas = document.getElementById('pipe-canvas');
    const mbSlider = document.getElementById('pf-mb');
    const commSlider = document.getElementById('pf-comm');
    const mbVal = document.getElementById('pf-mb-val');
    const commVal = document.getElementById('pf-comm-val');
    const hudEl = document.getElementById('pf-hover-hud');
    const metricsEl = document.getElementById('pf-metrics');
    const footEl = document.getElementById('pf-footnote');

    let P = 4;
    let sched = '1f1b'; // '1f1b' | 'gpipe'
    let fsdpOverlap = true;
    let hoverX = null;

    // Build exact 1F1B or GPipe microbatch timeline (Forward = 1 unit, Backward = 2 units)
    function buildSchedule(numStages, numMB, policy) {
      const TF = 1;
      const TB = 2;
      const blocks = []; // { stage, type: 'F'|'B', mb, start, end }

      if (policy === 'gpipe') {
        // All M forwards wave down, then all M backwards wave up
        const fEnd = Array.from({ length: numStages }, () => new Array(numMB).fill(0));
        for (let m = 0; m < numMB; m++) {
          for (let s = 0; s < numStages; s++) {
            const prevStage = s > 0 ? fEnd[s - 1][m] : 0;
            const prevMB = m > 0 ? fEnd[s][m - 1] : 0;
            const st = Math.max(prevStage, prevMB);
            fEnd[s][m] = st + TF;
            blocks.push({ stage: s, type: 'F', mb: m, start: st, end: st + TF });
          }
        }
        const bStartBase = fEnd[numStages - 1][numMB - 1];
        const bEnd = Array.from({ length: numStages }, () => new Array(numMB).fill(0));
        for (let m = numMB - 1; m >= 0; m--) {
          for (let s = numStages - 1; s >= 0; s--) {
            const nextStage = s < numStages - 1 ? bEnd[s + 1][m] : bStartBase;
            const prevMB = m < numMB - 1 ? bEnd[s][m + 1] : fEnd[s][numMB - 1];
            const st = Math.max(nextStage, prevMB);
            bEnd[s][m] = st + TB;
            blocks.push({ stage: s, type: 'B', mb: m, start: st, end: st + TB });
          }
        }
        const totalSlots = bEnd[0][0];
        return { blocks, totalSlots, peakActivations: numMB };
      }

      // 1F1B (PipeDream-Flush): Warmup (P-1-s) forwards -> Steady 1F1B -> Cooldown backwards
      const stageFree = new Array(numStages).fill(0);
      const fwdDone = Array.from({ length: numStages }, () => new Array(numMB).fill(0));
      const bwdDone = Array.from({ length: numStages }, () => new Array(numMB).fill(0));
      const nextF = new Array(numStages).fill(0);
      const nextB = new Array(numStages).fill(0);

      // Iterative dependency-respecting 1F1B event progression
      let scheduled = 0;
      const totalOps = numStages * numMB * 2;
      let guard = 0;
      while (scheduled < totalOps && guard < totalOps * 10) {
        guard++;
        let progressed = false;
        for (let s = 0; s < numStages; s++) {
          const warmupLimit = Math.min(numMB, numStages - s);
          const inFlight = nextF[s] - nextB[s];

          // Prefer Bwd once warmup quota is full and Bwd dependency is ready
          const canB =
            nextB[s] < nextF[s] &&
            (s === numStages - 1 || bwdDone[s + 1][nextB[s]] > 0);
          const wantB = inFlight >= warmupLimit || nextF[s] >= numMB;

          if (wantB && canB) {
            const m = nextB[s];
            const dep = s === numStages - 1 ? fwdDone[s][m] : bwdDone[s + 1][m];
            const st = Math.max(stageFree[s], dep);
            bwdDone[s][m] = st + TB;
            stageFree[s] = st + TB;
            blocks.push({ stage: s, type: 'B', mb: m, start: st, end: st + TB });
            nextB[s]++;
            scheduled++;
            progressed = true;
            continue;
          }

          // Otherwise schedule next Fwd if dependency ready and within activation window
          const canF =
            nextF[s] < numMB &&
            inFlight < warmupLimit &&
            (s === 0 || fwdDone[s - 1][nextF[s]] > 0);
          if (canF) {
            const m = nextF[s];
            const dep = s === 0 ? 0 : fwdDone[s - 1][m];
            const st = Math.max(stageFree[s], dep);
            fwdDone[s][m] = st + TF;
            stageFree[s] = st + TF;
            blocks.push({ stage: s, type: 'F', mb: m, start: st, end: st + TF });
            nextF[s]++;
            scheduled++;
            progressed = true;
          }
        }
        if (!progressed) break;
      }

      const totalSlots = Math.max(...stageFree);
      return { blocks, totalSlots, peakActivations: numStages };
    }

    function draw() {
      const M = parseInt(mbSlider.value, 10);
      const commPct = parseInt(commSlider.value, 10); // FSDP comm as % of layer compute

      mbVal.textContent = `M = ${M} MICROBATCHES`;
      commVal.textContent = `${commPct}% OF BWD COMP`;

      const sch = buildSchedule(P, M, sched);
      // Exact analytical bubble fraction = (P - 1) / (M + P - 1)
      const exactBubblePct = ((P - 1) / (M + P - 1)) * 100;
      const busySlotsPerStage = M * 3; // M * (1 F + 2 B)
      const empiricalBubblePct = ((sch.totalSlots - busySlotsPerStage) / sch.totalSlots) * 100;

      // FSDP Layer Comm-Compute Overlap model over 6 representative Transformer layers
      const fsdpLayers = 6;
      const compUnit = 1.0;
      const commUnit = commPct / 100;
      let fsdpCompTotal = fsdpLayers * compUnit;
      let fsdpWallTotal = 0;
      const fsdpSpans = [];

      if (fsdpOverlap) {
        // Async prefetch layer l+1 AllGather & overlap layer l-1 ReduceScatter under compute
        let tComp = 0;
        let tComm = 0;
        for (let l = 0; l < fsdpLayers; l++) {
          const cStart = l === 0 ? commUnit * 0.5 : Math.max(tComp, tComm - commUnit * 0.2);
          const cEnd = cStart + compUnit;
          const kStart = l === 0 ? 0 : Math.max(tComm, cStart);
          const kEnd = kStart + commUnit;
          fsdpSpans.push({ l, cStart, cEnd, kStart, kEnd, exposed: Math.max(0, kEnd - cEnd) });
          tComp = cEnd;
          tComm = kEnd;
        }
        fsdpWallTotal = Math.max(tComp, tComm);
      } else {
        // Blocking FSDP: AllGather -> Compute -> ReduceScatter serialized
        let cur = 0;
        for (let l = 0; l < fsdpLayers; l++) {
          const kStart = cur;
          const kEnd = cur + commUnit;
          const cStart = kEnd;
          const cEnd = cStart + compUnit;
          fsdpSpans.push({ l, cStart, cEnd, kStart, kEnd, exposed: commUnit });
          cur = cEnd;
        }
        fsdpWallTotal = cur;
      }

      const exposedCommPct = ((fsdpWallTotal - fsdpCompTotal) / fsdpWallTotal) * 100;
      const eff3DMult = (1 - exactBubblePct / 100) * (1 - exposedCommPct / 100) * 100;

      const t = window.getThemeTokens();
      const stageRowH = P <= 4 ? 26 : P <= 6 ? 22 : 18;
      const stageGap = 5;
      const track1Top = 26;
      const track1H = P * stageRowH + (P - 1) * stageGap;
      const track2TitleY = track1Top + track1H + 38; // >= 38px clearance
      const track2Top = track2TitleY + 12;
      const track2H = 48;
      const canvasH = track2Top + track2H + 40;

      const { ctx, w, h } = window.setupHiDPICanvas(canvas, canvasH);
      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { left: 72, right: 20 };
      const plotW = w - pad.left - pad.right;

      // ---- TRACK 01: Pipeline Stages S0..S_{P-1} ----
      ctx.fillStyle = t.muted;
      ctx.font = `600 9.5px ${t.fontMono}`;
      ctx.textAlign = 'left';
      ctx.fillText(`TRACK 01 // ${sched.toUpperCase()} PIPELINE SCHEDULE (P=${P}, M=${M}, BWD=2\u00d7FWD)`, pad.left, 16);

      ctx.fillStyle = t.sigOrange;
      ctx.textAlign = 'right';
      ctx.fillText(`BUBBLE = ${exactBubblePct.toFixed(1)}% · PEAK ACT = ${sch.peakActivations} MBs`, pad.left + plotW, 16);

      const xPipe = (slot) => pad.left + (slot / sch.totalSlots) * plotW;

      for (let s = 0; s < P; s++) {
        const y = track1Top + s * (stageRowH + stageGap);
        // Idle bubble backdrop
        ctx.fillStyle = t.panel;
        ctx.fillRect(pad.left, y, plotW, stageRowH);
        ctx.strokeStyle = t.border;
        ctx.strokeRect(pad.left, y, plotW, stageRowH);

        ctx.fillStyle = t.ink;
        ctx.font = `600 9.5px ${t.fontMono}`;
        ctx.textAlign = 'right';
        ctx.fillText(`STAGE ${s}`, pad.left - 10, y + stageRowH / 2 + 3.5);
      }

      sch.blocks.forEach((b) => {
        const y = track1Top + b.stage * (stageRowH + stageGap);
        const x1 = xPipe(b.start);
        const x2 = xPipe(b.end);
        const bw = Math.max(2, x2 - x1 - 1);
        ctx.fillStyle = b.type === 'F' ? t.sigCompute : t.sigBw;
        ctx.fillRect(x1, y + 1, bw, stageRowH - 2);

        const lbl = `${b.type}${b.mb}`;
        ctx.font = `600 9px ${t.fontMono}`;
        if (window.VizGeom.fitsInside(ctx, lbl, bw, 6) && stageRowH >= 18) {
          ctx.fillStyle = t.isDark ? '#0B0D0E' : '#ffffff';
          ctx.textAlign = 'center';
          ctx.fillText(lbl, x1 + bw / 2, y + stageRowH / 2 + 3);
        }
      });

      // ---- TRACK 02: FSDP / ZeRO-3 Comm-Compute Overlap (6 Layers) ----
      ctx.fillStyle = t.muted;
      ctx.font = `600 9.5px ${t.fontMono}`;
      ctx.textAlign = 'left';
      ctx.fillText('TRACK 02 // FSDP ALLGATHER + REDUCESCATTER OVERLAP (6 LAYERS)', pad.left, track2TitleY);

      ctx.fillStyle = exposedCommPct > 12 ? t.sigFault : t.sigOk;
      ctx.textAlign = 'right';
      ctx.fillText(
        fsdpOverlap
          ? `ASYNC OVERLAP: ${exposedCommPct.toFixed(1)}% EXPOSED COMM`
          : `BLOCKING SERIAL: ${exposedCommPct.toFixed(1)}% EXPOSED COMM`,
        pad.left + plotW,
        track2TitleY
      );

      const xFsdp = (u) => pad.left + (u / fsdpWallTotal) * plotW;

      // Sub-lane labels
      ctx.fillStyle = t.ink;
      ctx.font = `600 9px ${t.fontMono}`;
      ctx.textAlign = 'right';
      ctx.fillText('COMPUTE', pad.left - 10, track2Top + 14);
      ctx.fillText('FSDP COMM', pad.left - 10, track2Top + 39);

      // Sub-lane frames
      ctx.fillStyle = t.panel;
      ctx.fillRect(pad.left, track2Top, plotW, 21);
      ctx.fillRect(pad.left, track2Top + 26, plotW, 21);
      ctx.strokeStyle = t.border;
      ctx.strokeRect(pad.left, track2Top, plotW, 21);
      ctx.strokeRect(pad.left, track2Top + 26, plotW, 21);

      fsdpSpans.forEach((sp) => {
        const cx1 = xFsdp(sp.cStart);
        const cx2 = xFsdp(sp.cEnd);
        const cw = Math.max(2, cx2 - cx1 - 1.5);
        ctx.fillStyle = t.sigCompute;
        ctx.fillRect(cx1, track2Top + 1, cw, 19);
        ctx.font = `600 9px ${t.fontMono}`;
        const cl = `L${sp.l} COMP`;
        if (window.VizGeom.fitsInside(ctx, cl, cw, 8)) {
          ctx.fillStyle = t.isDark ? '#0B0D0E' : '#ffffff';
          ctx.textAlign = 'center';
          ctx.fillText(cl, cx1 + cw / 2, track2Top + 14);
        }

        const kx1 = xFsdp(sp.kStart);
        const kx2 = xFsdp(sp.kEnd);
        const kw = Math.max(2, kx2 - kx1 - 1.5);
        const isStall = !fsdpOverlap || commUnit > compUnit;
        ctx.fillStyle = isStall ? t.sigFault : t.sigOk;
        ctx.fillRect(kx1, track2Top + 27, kw, 19);
        const kl = `L${sp.l} AG/RS`;
        if (window.VizGeom.fitsInside(ctx, kl, kw, 8)) {
          ctx.fillStyle = t.isDark && !isStall ? '#0B0D0E' : '#ffffff';
          ctx.textAlign = 'center';
          ctx.fillText(kl, kx1 + kw / 2, track2Top + 40);
        }
      });

      // Bottom time axis caption
      ctx.fillStyle = t.secondary;
      ctx.font = `500 9.5px ${t.fontMono}`;
      ctx.textAlign = 'center';
      ctx.fillText('NORMALIZED STEP EXECUTION TIMELINE (1F = 1 SLOT, 1B = 2 SLOTS)', pad.left + plotW / 2, h - 10);

      // Hover readout
      if (hoverX !== null && hoverX >= pad.left && hoverX <= pad.left + plotW) {
        const slot = ((hoverX - pad.left) / plotW) * sch.totalSlots;
        ctx.save();
        ctx.strokeStyle = t.ink;
        ctx.globalAlpha = 0.35;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hoverX, track1Top);
        ctx.lineTo(hoverX, track1Top + track1H);
        ctx.stroke();
        ctx.restore();

        const activeAtSlot = sch.blocks.filter((b) => slot >= b.start && slot <= b.end);
        if (hudEl) {
          const summary = activeAtSlot.length
            ? activeAtSlot.map((b) => `S${b.stage}:${b.type}${b.mb}`).join(' · ')
            : 'PIPELINE BUBBLE';
          hudEl.textContent = `SLOT ${slot.toFixed(1)} / ${sch.totalSlots} | ACTIVE (${activeAtSlot.length}/${P} STAGES): ${summary}`;
        }
      } else if (hudEl) {
        hudEl.textContent = 'HOVER PIPELINE TRACK TO INSPECT CONCURRENT ACTIVE STAGES & BUBBLE SLOTS';
      }

      const actSavings = M / P;

      metricsEl.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">Pipeline Bubble Fraction</div>
          <div class="metric-v" style="color:${exactBubblePct <= 15 ? 'var(--sig-ok)' : 'var(--sig-bw)'}">${exactBubblePct.toFixed(1)}%</div>
          <div class="metric-sub">(P&minus;1)/(M+P&minus;1) &middot; sim ${empiricalBubblePct.toFixed(1)}%</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Peak Activation Memory</div>
          <div class="metric-v" style="color:${sched === '1f1b' ? 'var(--sig-ok)' : 'var(--sig-fault)'}">${sch.peakActivations} microbatches</div>
          <div class="metric-sub">${sched === '1f1b' ? `${actSavings.toFixed(1)}&times; less than GPipe (${M})` : `GPipe buffers all ${M} in flight`}</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">FSDP Exposed Comm</div>
          <div class="metric-v" style="color:${exposedCommPct <= 12 ? 'var(--sig-ok)' : 'var(--sig-fault)'}">${exposedCommPct.toFixed(1)}%</div>
          <div class="metric-sub">${fsdpOverlap ? 'Async prefetch + backward RS' : 'Blocking serial collectives'}</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Net 3D Compute Efficiency</div>
          <div class="metric-v" style="color:var(--sig-compute)">${eff3DMult.toFixed(1)}%</div>
          <div class="metric-sub">(1 &minus; bubble) &times; (1 &minus; exposed comm)</div>
        </div>
      `;

      footEl.innerHTML = `<strong>Why 1F1B + Async FSDP Governs Large-Scale Training MFU:</strong> Keeping <em>M</em> &ge; 4<em>P</em> compresses the pipeline bubble below 20% while 1F1B caps peak saved activations at <em>P</em> instead of <em>M</em> (${actSavings.toFixed(1)}&times; activation memory reduction). Prefetching FSDP <code>AllGather</code> one layer ahead hides parameter assembly underneath compute whenever communication time remains below layer compute time.`;
    }

    function clearPreset() {
      if (window.VizPresetUI) window.VizPresetUI.clear(root, '[data-pf-preset]');
    }

    const PF_PRESETS = {
      baseline:   { sched: '1f1b',  P: 4, overlap: true,  mb: 16, comm: 65 },
      gpipe_wall: { sched: 'gpipe', P: 8, overlap: true,  mb: 32, comm: 65 },
      blocking:   { sched: '1f1b',  P: 4, overlap: false, mb: 16, comm: 120 },
      low_bubble: { sched: '1f1b',  P: 4, overlap: true,  mb: 32, comm: 40 },
    };

    root.querySelectorAll('[data-pf-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PF_PRESETS[btn.getAttribute('data-pf-preset')];
        if (!p) return;
        if (window.VizPresetUI) window.VizPresetUI.setActive(root, '[data-pf-preset]', btn);
        sched = p.sched;
        P = p.P;
        fsdpOverlap = p.overlap;
        root.querySelectorAll('[data-pf-sched]').forEach((b) =>
          b.classList.toggle('active', b.getAttribute('data-pf-sched') === sched)
        );
        root.querySelectorAll('[data-pf-p]').forEach((b) =>
          b.classList.toggle('active', parseInt(b.getAttribute('data-pf-p'), 10) === P)
        );
        root.querySelectorAll('[data-pf-overlap]').forEach((b) =>
          b.classList.toggle('active', (b.getAttribute('data-pf-overlap') === 'on') === fsdpOverlap)
        );
        mbSlider.value = String(p.mb);
        commSlider.value = String(p.comm);
        draw();
      });
    });

    root.querySelectorAll('[data-pf-p]').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearPreset();
        root.querySelectorAll('[data-pf-p]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        P = parseInt(btn.getAttribute('data-pf-p'), 10);
        draw();
      });
    });

    root.querySelectorAll('[data-pf-sched]').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearPreset();
        root.querySelectorAll('[data-pf-sched]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        sched = btn.getAttribute('data-pf-sched');
        draw();
      });
    });

    root.querySelectorAll('[data-pf-overlap]').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearPreset();
        root.querySelectorAll('[data-pf-overlap]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        fsdpOverlap = btn.getAttribute('data-pf-overlap') === 'on';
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

    [mbSlider, commSlider].forEach((el) =>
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
    initCollectivesViz();
    initPipelineFSDP();
  });
})();
