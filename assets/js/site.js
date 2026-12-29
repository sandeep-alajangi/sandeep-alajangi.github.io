/* ==========================================================================
   Shared Site Utilities: Theme, Progress, Scroll-Spy TOC, Benchmarks, HiDPI
   ========================================================================== */

(function () {
  'use strict';

  const THEME_KEY = 'sandeep-ai-theme';

  function getPreferredTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
    const btns = document.querySelectorAll('[data-theme-toggle]');
    btns.forEach((btn) => {
      btn.innerHTML = theme === 'dark' ? '&#9728; LIGHT' : '&#9790; DARK';
      btn.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`);
    });
    window.dispatchEvent(new CustomEvent('themechange', { detail: { theme } }));
  }

  // Apply immediately to avoid flash
  applyTheme(getPreferredTheme());

  window.getThemeTokens = function () {
    const cs = getComputedStyle(document.documentElement);
    const v = (name) => cs.getPropertyValue(name).trim();
    return {
      bg: v('--bg-viz-canvas') || '#f8fafc',
      elevated: v('--bg-elevated') || '#ffffff',
      subtle: v('--bg-subtle') || '#f1f5f9',
      ink: v('--ink') || '#0f172a',
      secondary: v('--ink-secondary') || '#334155',
      muted: v('--ink-muted') || '#64748b',
      border: v('--border') || '#e2e8f0',
      borderStrong: v('--border-strong') || '#cbd5e1',
      accent: v('--accent') || '#2563eb',
      amber: v('--amber') || '#d97706',
      emerald: v('--emerald') || '#059669',
      crimson: v('--crimson') || '#dc2626',
      violet: v('--violet') || '#7c3aed',
      cyan: v('--cyan') || '#0891b2',
      fontSans: v('--font-sans') || 'Inter, sans-serif',
      fontMono: v('--font-mono') || 'JetBrains Mono, monospace',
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
    if (!bar) return;
    const update = () => {
      const doc = document.documentElement;
      const maxScroll = doc.scrollHeight - doc.clientHeight;
      const pct = maxScroll > 0 ? Math.min(100, Math.max(0, (window.scrollY / maxScroll) * 100)) : 0;
      bar.style.width = pct.toFixed(2) + '%';
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }

  function initTOC() {
    const tocList = document.getElementById('toc-list');
    const body = document.querySelector('.essay-body');
    if (!tocList || !body) return;

    const headings = Array.from(body.querySelectorAll('h2, h3'));
    if (!headings.length) return;

    tocList.innerHTML = '';
    const linkMap = new Map();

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
      if (h.tagName === 'H3') li.className = 'toc-sub';
      const a = document.createElement('a');
      a.href = '#' + h.id;
      a.textContent = h.textContent;
      li.appendChild(a);
      tocList.appendChild(li);
      linkMap.set(h.id, a);
    });

    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              linkMap.forEach((el) => el.classList.remove('active'));
              const activeLink = linkMap.get(entry.target.id);
              if (activeLink) activeLink.classList.add('active');
            }
          });
        },
        { rootMargin: '-80px 0px -65% 0px', threshold: 0 }
      );
      headings.forEach((h) => observer.observe(h));
    }
  }

  function initCopyCode() {
    document.querySelectorAll('.copy-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pre = btn.closest('.code-wrap')?.querySelector('pre');
        if (!pre) return;
        const text = pre.innerText;
        navigator.clipboard?.writeText(text).then(() => {
          const orig = btn.textContent;
          btn.textContent = 'Copied!';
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
      const grid = panel.querySelector('.bench-grid');
      const badge = panel.querySelector('[data-bench-status]');
      const proj = manifest?.projects?.[key];

      if (!proj || !grid) {
        if (badge) {
          badge.textContent = 'PENDING HARDWARE RUN';
          badge.className = 'pill pill-amber';
        }
        return;
      }

      const isMeasured = proj.status === 'verified' || proj.metrics.some((m) => m.measured !== null);
      if (badge) {
        badge.textContent = isMeasured ? 'VERIFIED HARDWARE BENCHMARK' : 'PENDING HARDWARE RUN (ANALYTICAL)';
        badge.className = isMeasured ? 'pill pill-emerald' : 'pill pill-amber';
      }

      grid.innerHTML = proj.metrics
        .map((m) => {
          const hasVal = m.measured !== null && m.measured !== undefined;
          const displayVal = hasVal ? `${m.measured} ${m.unit}` : `Pending run (${m.unit})`;
          return `
            <div class="bench-cell">
              <div class="bench-label">${m.label}</div>
              <div class="bench-val ${hasVal ? 'measured' : ''}">${displayVal}</div>
              <div class="bench-note">${m.analytical_note}</div>
            </div>
          `;
        })
        .join('');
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
