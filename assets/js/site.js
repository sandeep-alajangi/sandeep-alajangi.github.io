/* ==========================================================================
   Shared Site Runtime: Theme, Progress, Numbered TOC, Benchmarks, HiDPI
   ========================================================================== */

(function () {
  'use strict';

  const THEME_KEY = 'sandeep-ai-theme';

  function getPreferredTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    // Default to Swiss Archival Light Mode unless user explicitly prefers dark
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.textContent = theme === 'dark' ? 'PAPER' : 'CARBON';
      btn.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light paper' : 'dark carbon'} theme`);
    });
    window.dispatchEvent(new CustomEvent('themechange', { detail: { theme } }));
  }

  applyTheme(getPreferredTheme());

  window.getThemeTokens = function () {
    const cs = getComputedStyle(document.documentElement);
    const v = (name) => cs.getPropertyValue(name).trim();
    return {
      bg: v('--bg-viz-stage') || '#FCFBF8',
      surface: v('--bg-surface') || '#FAF9F5',
      elevated: v('--bg-surface') || '#FAF9F5',
      panel: v('--bg-panel') || '#ECEAE2',
      subtle: v('--bg-panel') || '#ECEAE2',
      ink: v('--ink') || '#111315',
      secondary: v('--ink-secondary') || '#383D42',
      muted: v('--ink-muted') || '#686E75',
      border: v('--border') || '#D5D2C8',
      borderStrong: v('--border-strong') || '#A8A498',
      gridMinor: v('--grid-minor') || 'rgba(17,19,21,0.06)',
      gridMajor: v('--grid-major') || 'rgba(17,19,21,0.14)',
      sigOrange: v('--sig-orange') || '#D94E1F',
      sigCompute: v('--sig-compute') || '#005A8D',
      sigBw: v('--sig-bw') || '#B86800',
      sigOk: v('--sig-ok') || '#0D7A49',
      sigFault: v('--sig-fault') || '#C42828',
      // Aliases
      accent: v('--sig-compute') || '#005A8D',
      amber: v('--sig-bw') || '#B86800',
      emerald: v('--sig-ok') || '#0D7A49',
      crimson: v('--sig-fault') || '#C42828',
      violet: v('--sig-orange') || '#D94E1F',
      fontSans: v('--font-sans') || 'IBM Plex Sans, sans-serif',
      fontMono: v('--font-mono') || 'IBM Plex Mono, monospace',
      isDark: document.documentElement.getAttribute('data-theme') === 'dark',
    };
  };

  window.setupHiDPICanvas = function (canvas, desiredHeight) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width || canvas.parentElement.clientWidth || 720));
    const h = desiredHeight || Math.floor(rect.height || 380);
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h, dpr };
  };

  /* Shared Zero-Overlap Geometry Guards for all Canvas Instruments */
  window.VizGeom = {
    fitsInside(ctx, text, availWidth, pad = 12) {
      return ctx.measureText(text).width + pad <= availWidth;
    },
    rectsOverlap(a, b, margin = 6) {
      return (
        a.x < b.x + b.w + margin &&
        a.x + a.w + margin > b.x &&
        a.y < b.y + b.h + margin &&
        a.y + a.h + margin > b.y
      );
    },
    placeCallout(preferred, occupied, bounds) {
      const clamp = (r) => ({
        x: Math.max(bounds.left + 4, Math.min(bounds.right - r.w - 4, r.x)),
        y: Math.max(bounds.top + 4, Math.min(bounds.bottom - r.h - 4, r.y)),
        w: r.w,
        h: r.h,
      });
      const candidates = [
        preferred,
        { ...preferred, y: preferred.y - preferred.h - 10 },
        { ...preferred, y: preferred.y + preferred.h + 10 },
        { ...preferred, x: preferred.x - preferred.w - 22 },
        { ...preferred, x: preferred.x + preferred.w + 22 },
        { ...preferred, x: preferred.x - preferred.w - 22, y: preferred.y - preferred.h - 10 },
        { ...preferred, x: preferred.x + preferred.w + 22, y: preferred.y + preferred.h + 10 },
        { ...preferred, y: bounds.top + 8 },
        { ...preferred, y: bounds.bottom - preferred.h - 8 },
      ].map(clamp);

      for (const cand of candidates) {
        if (!occupied.some((o) => window.VizGeom.rectsOverlap(cand, o, 6))) {
          occupied.push(cand);
          return cand;
        }
      }
      // Fallback: shift vertically until clear
      let fb = clamp(preferred);
      for (let step = 0; step < 12; step++) {
        if (!occupied.some((o) => window.VizGeom.rectsOverlap(fb, o, 4))) break;
        fb = clamp({ ...fb, y: fb.y + 18 });
      }
      occupied.push(fb);
      return fb;
    },
  };

  function initThemeToggle() {
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cur = document.documentElement.getAttribute('data-theme') || 'light';
        applyTheme(cur === 'dark' ? 'light' : 'dark');
      });
    });

    document.addEventListener('keydown', (e) => {
      if (
        e.key.toLowerCase() === 't' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)
      ) {
        const cur = document.documentElement.getAttribute('data-theme') || 'light';
        applyTheme(cur === 'dark' ? 'light' : 'dark');
      }
    });
  }

  function initReadingProgress() {
    const bar = document.getElementById('reading-progress');
    const pctEl = document.getElementById('toc-pct');
    if (!bar && !pctEl) return;

    const update = () => {
      const doc = document.documentElement;
      const maxScroll = doc.scrollHeight - doc.clientHeight;
      const pct = maxScroll > 0 ? Math.min(100, Math.max(0, (window.scrollY / maxScroll) * 100)) : 0;
      if (bar) bar.style.width = pct.toFixed(2) + '%';
      if (pctEl) pctEl.textContent = Math.round(pct) + '%';
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }

  function initTOC() {
    const tocList = document.getElementById('toc-list');
    const body = document.querySelector('.monograph-stream') || document.querySelector('.essay-body');
    if (!tocList || !body) return;

    // Exclude .viz-title headings inside interactive instruments so left INDEX stays clean
    const headings = Array.from(body.querySelectorAll('h2, h3:not(.viz-title)'));
    if (!headings.length) return;

    tocList.innerHTML = '';
    const linkMap = new Map();
    let secNum = 0;

    headings.forEach((h, idx) => {
      if (!h.id) {
        h.id =
          'sec-' +
          h.textContent
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') +
          '-' +
          idx;
      }
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = '#' + h.id;
      if (h.tagName === 'H2') {
        secNum++;
        const raw = h.textContent.replace(/^\d+\.\s*/, '').trim();
        a.textContent = `§ ${String(secNum).padStart(2, '0')} ${raw}`;
      } else {
        li.className = 'toc-sub';
        a.textContent = h.textContent.trim();
      }
      li.appendChild(a);
      tocList.appendChild(li);
      linkMap.set(h.id, a);
    });

    // Deterministic scrollspy: highlight the last heading with rect.top <= 130 (default headings[0])
    function updateActive() {
      let current = headings[0];
      for (let i = 0; i < headings.length; i++) {
        if (headings[i].getBoundingClientRect().top <= 130) {
          current = headings[i];
        } else {
          break;
        }
      }
      linkMap.forEach((el) => el.classList.remove('active'));
      const activeLink = linkMap.get(current.id);
      if (activeLink) activeLink.classList.add('active');
    }

    window.addEventListener('scroll', updateActive, { passive: true });
    window.addEventListener('resize', updateActive);
    updateActive();
  }

  function initCopyCode() {
    document.querySelectorAll('.copy-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pre = btn.closest('.code-wrap')?.querySelector('pre');
        if (!pre) return;
        navigator.clipboard?.writeText(pre.innerText).then(() => {
          const orig = btn.textContent;
          btn.textContent = 'COPIED';
          setTimeout(() => (btn.textContent = orig), 1400);
        });
      });
    });
  }

  async function initBenchmarks() {
    const panels = document.querySelectorAll('[data-benchmark-project]');
    if (!panels.length) return;

    const base = document.documentElement.getAttribute('data-asset-root') || '';
    const url = `${base}assets/data/benchmarks.json`;
    let manifest = null;

    try {
      const resp = await fetch(url, { cache: 'no-store' });
      if (resp.ok) manifest = await resp.json();
    } catch (_) {
      manifest = null;
    }

    panels.forEach((panel) => {
      const key = panel.getAttribute('data-benchmark-project');
      const proj = manifest?.projects?.[key];
      const badge = panel.querySelector('[data-bench-status]');
      const isCompact = panel.classList.contains('sys-bench-mini');

      if (!proj) {
        if (badge) {
          badge.textContent = 'PENDING HW RUN';
        }
        return;
      }

      const isMeasured =
        proj.status === 'verified' ||
        proj.status === 'verified_m5_pro' ||
        proj.metrics.some((m) => m.measured !== null);
      if (badge) {
        badge.textContent = isMeasured ? 'VERIFIED // M5 PRO' : 'PENDING HW RUN';
        if (isCompact) {
          badge.style.color = isMeasured ? 'var(--sig-ok)' : 'var(--sig-bw)';
          badge.style.fontWeight = '600';
        } else {
          badge.className = isMeasured ? 'spec-tag sig-ok' : 'spec-tag sig-bw';
        }
      }

      if (isCompact) {
        const rowsEl = panel.querySelector('.sys-bench-rows');
        if (!rowsEl) return;
        rowsEl.innerHTML = proj.metrics
          .slice(0, 3)
          .map((m) => {
            const hasVal = m.measured !== null && m.measured !== undefined;
            const valText = hasVal ? `${m.measured} ${m.unit}` : `PENDING (${m.unit})`;
            return `<div class="sys-bench-row"><span class="k">${m.label}</span><span class="v ${hasVal ? 'measured' : ''}">${valText}</span></div>`;
          })
          .join('');
      } else {
        const grid = panel.querySelector('.bench-grid');
        if (!grid) return;
        grid.innerHTML = proj.metrics
          .map((m) => {
            const hasVal = m.measured !== null && m.measured !== undefined;
            const displayVal = hasVal ? `${m.measured} ${m.unit}` : `PENDING RUN (${m.unit})`;
            return `
              <div class="bench-cell">
                <div class="bench-label">${m.label}</div>
                <div class="bench-val ${hasVal ? 'measured' : ''}">${displayVal}</div>
                <div class="bench-note">${m.analytical_note}</div>
              </div>
            `;
          })
          .join('');
      }
    });
  }

  function initKaTeX() {
    if (typeof renderMathInElement === 'function') {
      renderMathInElement(document.body, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false },
          { left: '\\[', right: '\\]', display: true },
        ],
        throwOnError: false,
      });
    }
  }

  function initLiveTelemetry() {
    const strip = document.getElementById('live-telemetry-strip');
    if (!strip) return;

    const gpuEl = document.getElementById('tel-gpu');
    const navEl = document.getElementById('tel-nav');
    const frameEl = document.getElementById('tel-frame');
    const sparkEl = document.getElementById('tel-spark');
    const toggleBtn = document.getElementById('tel-drawer-toggle');
    const drawer = document.getElementById('tel-waterfall-drawer');
    const envEl = document.getElementById('tel-wf-env');
    const barEl = document.getElementById('tel-wf-bar');
    const gridEl = document.getElementById('tel-wf-grid');

    // 1. Probe visitor silicon (WebGL renderer + logical threads)
    function detectSilicon() {
      let gpu = 'WEBGPU/CANVAS';
      try {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
        if (gl) {
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          const raw = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
          if (raw && typeof raw === 'string') {
            let cleaned = raw
              .replace(/^ANGLE\s*\(([^,]+),\s*/i, '')
              .replace(/^ANGLE\s+Metal\s+Renderer:\s*/i, '')
              .replace(/^ANGLE\s+Vulkan\s+Renderer:\s*/i, '')
              .replace(/,\s*(OpenGL|Direct3D|Unspecified).*$/i, '')
              .replace(/\s*\(0x[0-9a-f]+\)/gi, '')
              .replace(/\)$/g, '')
              .trim();
            if (cleaned.length > 26) cleaned = cleaned.slice(0, 25).trim();
            if (cleaned) gpu = cleaned;
          }
        }
      } catch (_) {}
      const threads = navigator.hardwareConcurrency ? `${navigator.hardwareConcurrency}T` : '';
      return threads ? `${gpu} · ${threads}` : gpu;
    }

    const siliconLabel = detectSilicon();
    if (gpuEl) gpuEl.textContent = `${siliconLabel} ▾`;

    // 2. Measure real PerformanceNavigationTiming waterfall
    function renderNavTiming() {
      const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
      const paintEntries = performance.getEntriesByType ? performance.getEntriesByType('paint') : [];
      const fcpEntry = paintEntries.find((e) => e.name === 'first-contentful-paint');

      const dns = nav ? Math.max(0, nav.domainLookupEnd - nav.domainLookupStart) : 0;
      const conn = nav ? Math.max(0, nav.connectEnd - nav.connectStart) : 0;
      const ttfb = nav ? Math.max(0, nav.responseStart - nav.requestStart) : 0;
      const dom = nav && nav.domInteractive > 0 ? nav.domInteractive : performance.now();
      const load = nav && nav.loadEventEnd > 0 ? nav.loadEventEnd : dom;
      const fcp = fcpEntry ? fcpEntry.startTime : dom;
      const xferKB = nav && nav.transferSize ? (nav.transferSize / 1024).toFixed(1) : 'cache';

      if (navEl) {
        navEl.textContent = `TTFB ${ttfb.toFixed(1)}ms · DOM ${Math.round(dom)}ms`;
      }
      if (envEl) {
        const dpr = (window.devicePixelRatio || 1).toFixed(1);
        envEl.textContent = `${siliconLabel} · ${window.innerWidth}×${window.innerHeight} @${dpr}x · XFER ${xferKB}${xferKB === 'cache' ? '' : ' KB'}`;
      }
      if (barEl && gridEl) {
        const total = Math.max(1, dns + conn + ttfb + Math.max(1, dom - ttfb) + Math.max(0, load - dom));
        const segs = [
          { k: 'DNS + TCP/TLS', v: `${(dns + conn).toFixed(1)} ms`, pct: ((dns + conn) / total) * 100, c: 'var(--sig-compute)' },
          { k: 'TTFB (NET)', v: `${ttfb.toFixed(1)} ms`, pct: (ttfb / total) * 100, c: 'var(--sig-orange)' },
          { k: 'DOM PARSE', v: `${Math.max(0, dom - ttfb).toFixed(1)} ms`, pct: (Math.max(0, dom - ttfb) / total) * 100, c: 'var(--sig-bw)' },
          { k: 'FCP PAINT', v: `${Math.round(fcp)} ms`, pct: (Math.max(0, load - dom) / total) * 100, c: 'var(--sig-ok)' },
        ];
        barEl.innerHTML = segs
          .map((s) => `<span class="tel-wf-seg" style="width:${Math.max(2, s.pct).toFixed(1)}%;background:${s.c}" title="${s.k}: ${s.v}"></span>`)
          .join('');
        const cells = [
          { k: 'DNS+CONN', v: `${(dns + conn).toFixed(1)} ms` },
          { k: 'TTFB', v: `${ttfb.toFixed(1)} ms` },
          { k: 'DOM READY', v: `${Math.round(dom)} ms` },
          { k: 'FCP', v: `${Math.round(fcp)} ms` },
          { k: 'DOC XFER', v: xferKB === 'cache' ? 'LOCAL/CACHE' : `${xferKB} KB` },
          { k: 'STATUS', v: dom < 300 ? 'SLO PASS' : 'WARM' },
        ];
        gridEl.innerHTML = cells
          .map((c) => `<div class="tel-wf-cell"><span class="k">${c.k}</span><span class="v">${c.v}</span></div>`)
          .join('');
      }
    }

    renderNavTiming();
    window.addEventListener('load', () => setTimeout(renderNavTiming, 60));

    // 3. Toggle expandable live waterfall drawer
    if (toggleBtn && drawer) {
      toggleBtn.addEventListener('click', () => {
        const open = drawer.hidden;
        drawer.hidden = !open;
        toggleBtn.setAttribute('aria-expanded', String(open));
        if (gpuEl) gpuEl.textContent = `${siliconLabel} ${open ? '▴' : '▾'}`;
        if (open) renderNavTiming();
      });
    }

    // 4. Calm rolling 48-sample rAF frame-pacing sparkline (auto-pauses when hidden)
    const deltas = [];
    let lastTs = performance.now();
    let frameCount = 0;

    function drawSparkline() {
      if (!sparkEl || deltas.length < 4) return;
      const w = 52;
      const h = 12;
      const maxMs = Math.max(25, ...deltas);
      const pts = deltas
        .map((d, i) => {
          const x = ((i / Math.max(1, deltas.length - 1)) * w).toFixed(1);
          const y = (h - 1 - Math.min(1, d / maxMs) * (h - 2)).toFixed(1);
          return `${x},${y}`;
        })
        .join(' ');
      sparkEl.innerHTML = `<polyline fill="none" stroke="var(--sig-orange)" stroke-width="1.25" points="${pts}" />`;
    }

    function tick(now) {
      if (!document.hidden) {
        const dt = now - lastTs;
        if (dt > 1 && dt < 200) {
          deltas.push(dt);
          if (deltas.length > 48) deltas.shift();
          frameCount++;
          if (frameCount % 15 === 0 && deltas.length >= 8) {
            const sorted = [...deltas].sort((a, b) => a - b);
            const p99 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
            if (frameEl) frameEl.textContent = `FRAME P99 ${p99.toFixed(1)}ms`;
            drawSparkline();
          }
        }
      }
      lastTs = now;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  document.addEventListener('DOMContentLoaded', () => {
    applyTheme(getPreferredTheme());
    initThemeToggle();
    initLiveTelemetry();
    initReadingProgress();
    initTOC();
    initCopyCode();
    initBenchmarks();
    initKaTeX();
  });
})();
