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

  document.addEventListener('DOMContentLoaded', () => {
    applyTheme(getPreferredTheme());
    initThemeToggle();
    initReadingProgress();
    initTOC();
    initCopyCode();
    initBenchmarks();
    initKaTeX();
  });
})();
