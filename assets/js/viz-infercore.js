/* ==========================================================================
   ENG-001: infercore — 3 Precision Systems Instruments
   1. Paged KV Virtual Memory & Copy-on-Write Allocator
   2. Radix-Tree Prefix Cache Stepper (Orthographic SVG)
   3. Chunked Prefill Gantt Timeline & ITL SLO Monitor (HiDPI Canvas)
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     LAB 01: PagedAttention Block Table & CoW Fragmentation Simulator
     ------------------------------------------------------------------------ */
  function initPagedKV() {
    const root = document.getElementById('viz-paged-kv');
    if (!root) return;

    const BLOCK_SIZE = 16;
    const TOTAL_BLOCKS = 32; // 512 physical token slots
    const CONTIG_RESERVE_BLOCKS = 8; // 128 max_seq_len contiguous reserve

    const REQ_COLORS = ['#005A8D', '#0D7A49', '#D94E1F', '#B86800', '#385A7C', '#5C4D3C', '#2B6E68', '#8F3A1E'];

    let nextReqId = 1;
    let pagedBlocks = [];
    let requests = [];
    let contigPool = new Array(TOTAL_BLOCKS).fill(null);
    let cowSavedCount = 0;
    let lastLog = 'Initialized 32 physical KV blocks (16 tokens/block = 512 token slots).';

    function reset() {
      nextReqId = 1;
      cowSavedCount = 0;
      pagedBlocks = Array.from({ length: TOTAL_BLOCKS }, () => ({
        ref: 0,
        usedTokens: 0,
        owners: new Set(),
      }));
      contigPool = new Array(TOTAL_BLOCKS).fill(null);
      requests = [];
      addRequest(38);
      addRequest(22);
      lastLog = 'Seeded R1 (38 tok) and R2 (22 tok). Compare reserved contiguous spans against on-demand paged blocks.';
      render();
    }

    function allocPagedBlock(reqId, usedTokens) {
      const idx = pagedBlocks.findIndex((b) => b.ref === 0);
      if (idx === -1) return -1;
      pagedBlocks[idx].ref = 1;
      pagedBlocks[idx].usedTokens = usedTokens;
      pagedBlocks[idx].owners = new Set([reqId]);
      return idx;
    }

    function findContigSlot(lenBlocks) {
      let run = 0;
      for (let i = 0; i < TOTAL_BLOCKS; i++) {
        if (contigPool[i] === null) {
          run++;
          if (run === lenBlocks) return i - lenBlocks + 1;
        } else {
          run = 0;
        }
      }
      return -1;
    }

    function syncContigUsage(req) {
      if (req.contigStart === null) return;
      let rem = req.tokens;
      for (let k = 0; k < CONTIG_RESERVE_BLOCKS; k++) {
        const used = Math.min(BLOCK_SIZE, Math.max(0, rem));
        contigPool[req.contigStart + k] = { reqId: req.id, color: req.color, used };
        rem -= used;
      }
    }

    function addRequest(initTokens) {
      const tokens = initTokens || (18 + Math.floor(Math.random() * 34));
      const neededBlocks = Math.ceil(tokens / BLOCK_SIZE);
      const freeCount = pagedBlocks.filter((b) => b.ref === 0).length;
      if (freeCount < neededBlocks) {
        lastLog = `Paged pool exhausted (${freeCount} free blocks < ${neededBlocks} requested). Preempt or complete a sequence to reclaim blocks.`;
        render();
        return;
      }

      const id = nextReqId++;
      const color = REQ_COLORS[(id - 1) % REQ_COLORS.length];
      const blocks = [];
      let rem = tokens;
      for (let i = 0; i < neededBlocks; i++) {
        const used = Math.min(BLOCK_SIZE, rem);
        blocks.push(allocPagedBlock(id, used));
        rem -= used;
      }

      const contigStart = findContigSlot(CONTIG_RESERVE_BLOCKS);
      const req = {
        id,
        name: `R${id}`,
        color,
        tokens,
        blocks,
        contigStart: contigStart >= 0 ? contigStart : null,
        oomContig: contigStart < 0,
      };
      if (req.contigStart !== null) syncContigUsage(req);
      requests.push(req);

      lastLog = req.oomContig
        ? `Admitted ${req.name} (${tokens} tok -> ${neededBlocks} paged blocks). Contiguous allocator rejected with OOM (no ${CONTIG_RESERVE_BLOCKS}-block contiguous span).`
        : `Admitted ${req.name} (${tokens} tok). Paged allocator mapped ${neededBlocks} blocks on demand; contiguous allocator pinned ${CONTIG_RESERVE_BLOCKS} blocks upfront.`;
      render();
    }

    function stepDecode() {
      if (!requests.length) {
        lastLog = 'No active requests. Add a request to step token generation.';
        render();
        return;
      }
      const stepTokens = 10;
      let cowSplits = 0;
      let newBlocks = 0;
      let oomHit = false;

      requests.forEach((req) => {
        if (req.tokens + stepTokens > CONTIG_RESERVE_BLOCKS * BLOCK_SIZE) return;
        let toAdd = stepTokens;

        while (toAdd > 0) {
          const lastIdx = req.blocks[req.blocks.length - 1];
          const lastBlk = pagedBlocks[lastIdx];

          if (lastBlk && lastBlk.usedTokens < BLOCK_SIZE) {
            if (lastBlk.ref > 1) {
              const fresh = allocPagedBlock(req.id, lastBlk.usedTokens);
              if (fresh === -1) {
                oomHit = true;
                break;
              }
              lastBlk.ref--;
              lastBlk.owners.delete(req.id);
              req.blocks[req.blocks.length - 1] = fresh;
              cowSplits++;
              newBlocks++;
              const space = BLOCK_SIZE - pagedBlocks[fresh].usedTokens;
              const addNow = Math.min(space, toAdd);
              pagedBlocks[fresh].usedTokens += addNow;
              req.tokens += addNow;
              toAdd -= addNow;
            } else {
              const space = BLOCK_SIZE - lastBlk.usedTokens;
              const addNow = Math.min(space, toAdd);
              lastBlk.usedTokens += addNow;
              req.tokens += addNow;
              toAdd -= addNow;
            }
          } else {
            const addNow = Math.min(BLOCK_SIZE, toAdd);
            const fresh = allocPagedBlock(req.id, addNow);
            if (fresh === -1) {
              oomHit = true;
              break;
            }
            req.blocks.push(fresh);
            req.tokens += addNow;
            toAdd -= addNow;
            newBlocks++;
          }
        }
        syncContigUsage(req);
      });

      lastLog = oomHit
        ? `Decode step hit physical pool ceiling after ${newBlocks} block allocations (${cowSplits} CoW splits). Preempt oldest sequence to free capacity.`
        : `Stepped +${stepTokens} tokens per active sequence: allocated ${newBlocks} new physical blocks${cowSplits ? ` (${cowSplits} Copy-on-Write tail splits)` : ''}.`;
      render();
    }

    function forkCoW() {
      if (!requests.length) {
        lastLog = 'Add a request before issuing a Copy-on-Write beam fork.';
        render();
        return;
      }
      const parent = requests[requests.length - 1];
      const id = nextReqId++;
      const color = REQ_COLORS[(id - 1) % REQ_COLORS.length];

      parent.blocks.forEach((bIdx) => {
        pagedBlocks[bIdx].ref++;
        pagedBlocks[bIdx].owners.add(id);
      });
      cowSavedCount += parent.blocks.length;

      const contigStart = findContigSlot(CONTIG_RESERVE_BLOCKS);
      const child = {
        id,
        name: `R${id} (fork ${parent.name})`,
        color,
        tokens: parent.tokens,
        blocks: [...parent.blocks],
        contigStart: contigStart >= 0 ? contigStart : null,
        oomContig: contigStart < 0,
      };
      if (child.contigStart !== null) syncContigUsage(child);
      requests.push(child);

      lastLog = `Forked ${parent.name} -> ${child.name} via Copy-on-Write: 0 physical bytes copied (${parent.blocks.length} blocks incremented to ref>1).${child.oomContig ? ' Contiguous allocator OOMed.' : ''}`;
      render();
    }

    function completeOldest() {
      if (!requests.length) return;
      const req = requests.shift();
      let freed = 0;
      req.blocks.forEach((bIdx) => {
        const blk = pagedBlocks[bIdx];
        blk.ref--;
        blk.owners.delete(req.id);
        if (blk.ref <= 0) {
          blk.ref = 0;
          blk.usedTokens = 0;
          blk.owners.clear();
          freed++;
        }
      });
      if (req.contigStart !== null) {
        for (let k = 0; k < CONTIG_RESERVE_BLOCKS; k++) {
          contigPool[req.contigStart + k] = null;
        }
      }
      lastLog = `Completed ${req.name}: returned ${freed} blocks to free-list (${req.blocks.length - freed} retained by CoW siblings).`;
      render();
    }

    function render() {
      const stage = document.getElementById('paged-kv-stage');
      const metrics = document.getElementById('paged-kv-metrics');
      const logEl = document.getElementById('paged-kv-log');

      let contigReservedBlocks = 0;
      let contigActiveTokens = 0;
      contigPool.forEach((slot) => {
        if (slot) {
          contigReservedBlocks++;
          contigActiveTokens += slot.used;
        }
      });
      const contigReservedSlots = contigReservedBlocks * BLOCK_SIZE;
      const contigWastePct = contigReservedSlots
        ? (((contigReservedSlots - contigActiveTokens) / contigReservedSlots) * 100).toFixed(1)
        : '0.0';
      const contigAdmitted = requests.filter((r) => !r.oomContig).length;

      let pagedUsedBlocks = 0;
      let pagedActiveSlots = 0;
      let sharedBlocks = 0;
      pagedBlocks.forEach((b) => {
        if (b.ref > 0) {
          pagedUsedBlocks++;
          pagedActiveSlots += b.usedTokens;
          if (b.ref > 1) sharedBlocks++;
        }
      });
      const pagedAllocSlots = pagedUsedBlocks * BLOCK_SIZE;
      const pagedWastePct = pagedAllocSlots
        ? (((pagedAllocSlots - pagedActiveSlots) / pagedAllocSlots) * 100).toFixed(1)
        : '0.0';

      const contigCells = contigPool
        .map((slot, i) => {
          if (!slot) {
            return `<div title="Block ${i}: Free" style="height:26px;border:1px dashed var(--border-strong);background:var(--bg);font-size:9px;display:flex;align-items:center;justify-content:center;color:var(--ink-muted);font-family:var(--font-mono);">${String(i).padStart(2, '0')}</div>`;
          }
          const fillPct = Math.round((slot.used / BLOCK_SIZE) * 100);
          const isEmptyWaste = slot.used === 0;
          return `
            <div title="Block ${i} (R${slot.reqId}): ${slot.used}/${BLOCK_SIZE} tok" style="position:relative;height:26px;border:1px solid ${isEmptyWaste ? 'var(--sig-fault)' : slot.color};background:${isEmptyWaste ? 'repeating-linear-gradient(45deg, var(--sig-fault-soft), var(--sig-fault-soft) 3px, transparent 3px, transparent 6px)' : 'var(--bg-surface)'};overflow:hidden;font-family:var(--font-mono);font-size:9px;display:flex;align-items:center;justify-content:center;font-weight:600;">
              <div style="position:absolute;left:0;top:0;bottom:0;width:${fillPct}%;background:${slot.color};opacity:0.26;"></div>
              <span style="position:relative;z-index:1;color:${isEmptyWaste ? 'var(--sig-fault)' : 'var(--ink)'};">${isEmptyWaste ? 'IDLE' : 'R' + slot.reqId}</span>
            </div>
          `;
        })
        .join('');

      const pagedCells = pagedBlocks
        .map((blk, i) => {
          if (blk.ref === 0) {
            return `<div title="Physical Page P${i}: Free" style="height:26px;border:1px dashed var(--border-strong);background:var(--bg);font-size:9px;display:flex;align-items:center;justify-content:center;color:var(--ink-muted);font-family:var(--font-mono);">P${String(i).padStart(2, '0')}</div>`;
          }
          const fillPct = Math.round((blk.usedTokens / BLOCK_SIZE) * 100);
          const firstOwner = Array.from(blk.owners)[0];
          const color = REQ_COLORS[(firstOwner - 1) % REQ_COLORS.length];
          const isShared = blk.ref > 1;
          return `
            <div title="Physical Page P${i}: ${blk.usedTokens}/${BLOCK_SIZE} tok, ref=${blk.ref}" style="position:relative;height:26px;border:1px solid ${isShared ? 'var(--sig-ok)' : color};background:var(--bg-surface);overflow:hidden;font-family:var(--font-mono);font-size:9px;display:flex;align-items:center;justify-content:center;font-weight:600;">
              <div style="position:absolute;left:0;top:0;bottom:0;width:${fillPct}%;background:${isShared ? 'var(--sig-ok)' : color};opacity:0.26;"></div>
              <span style="position:relative;z-index:1;color:var(--ink);">${isShared ? `COWx${blk.ref}` : `P${String(i).padStart(2, '0')}`}</span>
            </div>
          `;
        })
        .join('');

      const blockTableRows = requests
        .map(
          (r) => `
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:5px 0;border-bottom:1px solid var(--border);font-family:var(--font-mono);font-size:10.5px;">
            <span style="display:inline-block;width:8px;height:8px;background:${r.color};"></span>
            <strong style="color:var(--ink);min-width:96px;">${r.name}</strong>
            <span style="color:var(--ink-muted);min-width:56px;">${r.tokens} tok</span>
            <span style="color:var(--ink-secondary);">[${r.blocks.map((b, li) => `L${li}&rarr;P${b}${pagedBlocks[b].ref > 1 ? '*' : ''}`).join(', ')}]</span>
            ${r.oomContig ? '<span class="spec-tag sig-fault" style="margin-left:auto;">CONTIG OOM</span>' : ''}
          </div>
        `
        )
        .join('');

      stage.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:1px;background:var(--border-strong);border:1px solid var(--border-strong);">
          <div style="background:var(--bg-surface);padding:13px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:9px;">
              <strong style="font-family:var(--font-mono);font-size:0.74rem;text-transform:uppercase;">Contiguous Pre-Allocation</strong>
              <span class="spec-tag sig-fault">${contigWastePct}% WASTE</span>
            </div>
            <div style="display:grid;grid-template-columns:repeat(8,1fr);gap:4px;">${contigCells}</div>
            <div style="margin-top:9px;font-family:var(--font-mono);font-size:0.7rem;color:var(--ink-muted);">
              Fixed ${CONTIG_RESERVE_BLOCKS}-block (${CONTIG_RESERVE_BLOCKS * BLOCK_SIZE} max_seq_len) reservation per sequence. Hatched cells are pinned but idle.
            </div>
          </div>

          <div style="background:var(--bg-surface);padding:13px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:9px;">
              <strong style="font-family:var(--font-mono);font-size:0.74rem;text-transform:uppercase;">infercore Paged KV Pool (CoW)</strong>
              <span class="spec-tag sig-ok">${pagedWastePct}% TAIL WASTE</span>
            </div>
            <div style="display:grid;grid-template-columns:repeat(8,1fr);gap:4px;">${pagedCells}</div>
            <div style="margin-top:9px;font-family:var(--font-mono);font-size:0.7rem;color:var(--ink-muted);">
              On-demand 16-token pages. <code>COWxN</code> cells share physical memory across forked beams via reference counting.
            </div>
          </div>
        </div>

        <div style="margin-top:12px;background:var(--bg-surface);border:1px solid var(--border-strong);padding:10px 13px;">
          <div style="font-family:var(--font-mono);font-size:0.68rem;text-transform:uppercase;color:var(--ink-muted);margin-bottom:6px;font-weight:600;">
            Logical &rarr; Physical Block Tables (* denotes ref_count &gt; 1 shared CoW page)
          </div>
          ${blockTableRows || '<div style="font-size:12px;color:var(--ink-muted);">No active sequences.</div>'}
        </div>
      `;

      metrics.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">Admitted Sequences</div>
          <div class="metric-v" style="color:var(--sig-ok)">${requests.length} <span style="font-size:0.74rem;color:var(--ink-muted)">(Contig: ${contigAdmitted})</span></div>
          <div class="metric-sub">${requests.length - contigAdmitted} spared from contiguous OOM</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Paged Internal Waste</div>
          <div class="metric-v" style="color:var(--sig-ok)">${pagedWastePct}%</div>
          <div class="metric-sub">vs ${contigWastePct}% contiguous waste</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Physical Pages Used</div>
          <div class="metric-v">${pagedUsedBlocks} / ${TOTAL_BLOCKS}</div>
          <div class="metric-sub">${TOTAL_BLOCKS - pagedUsedBlocks} free pages in O(1) stack</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">CoW Shared Pages</div>
          <div class="metric-v" style="color:var(--sig-orange)">${sharedBlocks} active</div>
          <div class="metric-sub">${cowSavedCount} physical page copies avoided</div>
        </div>
      `;

      logEl.innerHTML = `<strong>ALLOCATOR LOG:</strong> ${lastLog}`;
    }

    document.getElementById('pkv-add').addEventListener('click', () => addRequest());
    document.getElementById('pkv-step').addEventListener('click', stepDecode);
    document.getElementById('pkv-fork').addEventListener('click', forkCoW);
    document.getElementById('pkv-done').addEventListener('click', completeOldest);
    document.getElementById('pkv-reset').addEventListener('click', reset);

    reset();
  }

  /* ------------------------------------------------------------------------
     LAB 02: Radix-Tree Prefix Cache Stepper (Orthographic SVG)
     ------------------------------------------------------------------------ */
  function initRadixCache() {
    const root = document.getElementById('viz-radix-cache');
    if (!root) return;

    const PRESETS = {
      agent1: { label: 'Agent Turn 1', tokens: ['SYS(16)', 'TOOLS(16)', 'USR_A(16)', 'ANS_A1(16)'] },
      agent2: { label: 'Agent Turn 2 (Hit)', tokens: ['SYS(16)', 'TOOLS(16)', 'USR_A(16)', 'ANS_A1(16)', 'FOLLOWUP(16)'] },
      rag1:   { label: 'RAG Query (Split)', tokens: ['SYS(16)', 'TOOLS(16)', 'DOC_7(16)', 'Q_RAG(16)'] },
      code1:  { label: 'Code Task (Split SYS)', tokens: ['SYS(16)', 'CODE_ENV(16)', 'DIFF_1(16)'] },
      evict1: { label: 'New Tenant (LRU Evict)', tokens: ['SQL_SYS(16)', 'SCHEMA(16)', 'JOIN_Q(16)', 'EXPLAIN(16)'] },
    };

    let capacityBlocks = 12;
    let clock = 1;
    let totalReqTokens = 0;
    let totalHitTokens = 0;
    let nodeIdSeq = 1;
    let rootNode = null;
    let lastHitIds = new Set();
    let lastNewIds = new Set();
    let lastEvent = 'Initialized Radix tree root sentinel.';

    function makeNode(segs, ref = 0) {
      return { id: nodeIdSeq++, segs: [...segs], children: [], ref, lastUsed: clock++ };
    }

    function countBlocks(node) {
      return node.segs.length + node.children.reduce((s, c) => s + countBlocks(c), 0);
    }

    function countNodes(node) {
      return 1 + node.children.reduce((s, c) => s + countNodes(c), 0);
    }

    function reset() {
      clock = 1;
      totalReqTokens = 0;
      totalHitTokens = 0;
      nodeIdSeq = 1;
      rootNode = makeNode([], 1);
      lastHitIds.clear();
      lastNewIds.clear();
      insertSequence(PRESETS.agent1.tokens, PRESETS.agent1.label);
    }

    function evictLRUIfNeeded() {
      const evictedNames = [];
      while (countBlocks(rootNode) > capacityBlocks) {
        let victim = null;
        let victimParent = null;
        function dfs(node, parent) {
          if (node !== rootNode && node.children.length === 0 && node.ref === 0) {
            if (!victim || node.lastUsed < victim.lastUsed) {
              victim = node;
              victimParent = parent;
            }
          }
          node.children.forEach((c) => dfs(c, node));
        }
        dfs(rootNode, null);
        if (!victim || !victimParent) break;
        victimParent.children = victimParent.children.filter((c) => c.id !== victim.id);
        evictedNames.push(victim.segs.join('->'));
      }
      return evictedNames;
    }

    function insertSequence(tokens, label) {
      clock++;
      lastHitIds = new Set();
      lastNewIds = new Set();

      let cur = rootNode;
      let idx = 0;
      let matchedSegs = 0;
      let didSplit = false;

      while (idx < tokens.length) {
        const nextTok = tokens[idx];
        const child = cur.children.find((c) => c.segs[0] === nextTok);
        if (!child) break;

        let k = 0;
        while (k < child.segs.length && idx + k < tokens.length && child.segs[k] === tokens[idx + k]) {
          k++;
        }

        if (k === child.segs.length) {
          child.lastUsed = clock;
          lastHitIds.add(child.id);
          matchedSegs += k;
          idx += k;
          cur = child;
        } else {
          const prefixSegs = child.segs.slice(0, k);
          const suffixSegs = child.segs.slice(k);
          const splitNode = makeNode(prefixSegs, child.ref);
          splitNode.lastUsed = clock;
          child.segs = suffixSegs;
          splitNode.children.push(child);
          cur.children = cur.children.map((c) => (c.id === child.id ? splitNode : c));
          lastHitIds.add(splitNode.id);
          matchedSegs += k;
          idx += k;
          cur = splitNode;
          didSplit = true;
          break;
        }
      }

      const remaining = tokens.slice(idx);
      if (remaining.length > 0) {
        const leaf = makeNode(remaining, 0);
        leaf.lastUsed = clock;
        cur.children.push(leaf);
        lastNewIds.add(leaf.id);
      }

      const evicted = evictLRUIfNeeded();
      totalReqTokens += tokens.length * 16;
      totalHitTokens += matchedSegs * 16;

      const hitPct = Math.round((matchedSegs / tokens.length) * 100);
      lastEvent = `<strong>${label}:</strong> Matched <strong>${matchedSegs * 16}/${tokens.length * 16} tokens (${hitPct}% KV hit)</strong>; prefilled ${remaining.length * 16} suffix tokens.${didSplit ? ' [EDGE SPLIT]' : ''}${evicted.length ? ` [LRU EVICTED: ${evicted.join(', ')}]` : ''}`;
      render();
    }

    function togglePinFirstChild() {
      if (!rootNode.children.length) return;
      const target = rootNode.children[0];
      target.ref = target.ref > 0 ? 0 : 1;
      let leaf = target;
      while (leaf.children.length) leaf = leaf.children[0];
      leaf.ref = target.ref;
      lastEvent = target.ref > 0
        ? `Pinned branch <code>${target.segs[0]}</code> (<code>ref=1</code>): exempt from LRU eviction while in flight.`
        : `Unpinned branch <code>${target.segs[0]}</code> (<code>ref=0</code>): eligible for LRU leaf eviction under pool pressure.`;
      render();
    }

    function render() {
      const stage = document.getElementById('radix-svg-stage');
      const metrics = document.getElementById('radix-metrics');
      const logEl = document.getElementById('radix-log');
      const capLabel = document.getElementById('radix-cap-val');
      capLabel.textContent = `${capacityBlocks} blks (${capacityBlocks * 16} tok)`;

      const positions = new Map();
      let leafCursor = 0;

      function assignPos(node, depth) {
        if (!node.children.length) {
          const x = leafCursor++;
          positions.set(node.id, { x, depth, node });
          return x;
        }
        const xs = node.children.map((c) => assignPos(c, depth + 1));
        const mid = (xs[0] + xs[xs.length - 1]) / 2;
        positions.set(node.id, { x: mid, depth, node });
        return mid;
      }
      assignPos(rootNode, 0);

      const leafCount = Math.max(1, leafCursor);
      let maxDepth = 0;
      positions.forEach((p) => (maxDepth = Math.max(maxDepth, p.depth)));

      const svgW = Math.max(680, leafCount * 180);
      const svgH = Math.max(230, (maxDepth + 1) * 82 + 28);

      const toPx = (pos) => ({
        cx: ((pos.x + 0.5) / leafCount) * (svgW - 40) + 20,
        cy: 30 + pos.depth * 80,
      });

      let edgesSvg = '';
      let nodesSvg = '';

      positions.forEach((p) => {
        const from = toPx(p);
        p.node.children.forEach((c) => {
          const cp = positions.get(c.id);
          const to = toPx(cp);
          const isHit = lastHitIds.has(c.id);
          const isNew = lastNewIds.has(c.id);
          const stroke = isHit ? 'var(--sig-ok)' : isNew ? 'var(--sig-compute)' : 'var(--border-strong)';
          const sw = isHit || isNew ? 2.2 : 1.2;
          const midY = (from.cy + to.cy) / 2;
          // Orthographic stepped connector
          edgesSvg += `<polyline points="${from.cx},${from.cy + 19} ${from.cx},${midY} ${to.cx},${midY} ${to.cx},${to.cy - 20}" fill="none" stroke="${stroke}" stroke-width="${sw}" />`;
        });
      });

      positions.forEach((p) => {
        const { cx, cy } = toPx(p);
        const n = p.node;
        const isRoot = n === rootNode;
        const isHit = lastHitIds.has(n.id);
        const isNew = lastNewIds.has(n.id);

        const label = isRoot ? 'ROOT // KV_POOL' : n.segs.join(' -> ');
        const boxW = Math.min(188, Math.max(114, label.length * 6.3 + 20));
        const stroke = isRoot
          ? 'var(--ink-muted)'
          : isHit
            ? 'var(--sig-ok)'
            : isNew
              ? 'var(--sig-compute)'
              : n.ref > 0
                ? 'var(--sig-bw)'
                : 'var(--border-strong)';
        const fill = isHit
          ? 'var(--sig-ok-soft)'
          : isNew
            ? 'var(--sig-compute-soft)'
            : 'var(--bg-surface)';

        const statusTag = isRoot
          ? 'SENTINEL'
          : `${n.segs.length} BLK · REF=${n.ref}${isHit ? ' · HIT' : isNew ? ' · NEW' : ''}`;

        nodesSvg += `
          <g transform="translate(${cx - boxW / 2}, ${cy - 19})">
            <rect width="${boxW}" height="38" rx="0" fill="${fill}" stroke="${stroke}" stroke-width="${isHit || isNew ? 1.8 : 1.2}" />
            <text x="${boxW / 2}" y="15" text-anchor="middle" font-family="var(--font-mono)" font-size="9.5" font-weight="600" fill="var(--ink)">${label.length > 26 ? label.slice(0, 25) + '...' : label}</text>
            <text x="${boxW / 2}" y="30" text-anchor="middle" font-family="var(--font-mono)" font-size="8.5" fill="${isHit ? 'var(--sig-ok)' : isNew ? 'var(--sig-compute)' : 'var(--ink-muted)'}">${statusTag}</text>
          </g>
        `;
      });

      stage.innerHTML = `
        <div style="overflow-x:auto;">
          <svg viewBox="0 0 ${svgW} ${svgH}" style="width:100%;min-width:540px;height:${svgH}px;">
            ${edgesSvg}
            ${nodesSvg}
          </svg>
        </div>
      `;

      const usedBlks = countBlocks(rootNode);
      const hitRate = totalReqTokens ? ((totalHitTokens / totalReqTokens) * 100).toFixed(1) : '0.0';
      metrics.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">Cumulative Prefix Hit</div>
          <div class="metric-v" style="color:var(--sig-ok)">${hitRate}%</div>
          <div class="metric-sub">${totalHitTokens} / ${totalReqTokens} prompt tok skipped</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">KV Pool Occupancy</div>
          <div class="metric-v">${usedBlks} / ${capacityBlocks} blks</div>
          <div class="metric-sub">${usedBlks * 16} tokens retained in radix tree</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Compressed Radix Nodes</div>
          <div class="metric-v" style="color:var(--sig-orange)">${countNodes(rootNode) - 1}</div>
          <div class="metric-sub">Edges split dynamically on divergence</div>
        </div>
      `;
      logEl.innerHTML = lastEvent;
    }

    root.querySelectorAll('[data-radix-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-radix-preset')];
        if (p) insertSequence(p.tokens, p.label);
      });
    });

    document.getElementById('radix-pin').addEventListener('click', togglePinFirstChild);
    document.getElementById('radix-reset').addEventListener('click', reset);
    document.getElementById('radix-cap').addEventListener('input', (e) => {
      capacityBlocks = parseInt(e.target.value, 10);
      evictLRUIfNeeded();
      render();
    });

    reset();
  }

  /* ------------------------------------------------------------------------
     LAB 03: Chunked Prefill Gantt Timeline & ITL SLO Monitor (HiDPI Canvas)
     ------------------------------------------------------------------------ */
  function initChunkedPrefill() {
    const root = document.getElementById('viz-chunked-prefill');
    if (!root) return;

    const canvas = document.getElementById('chunked-canvas');
    const chunkSlider = document.getElementById('cp-chunk');
    const promptSlider = document.getElementById('cp-prompt');
    const batchSlider = document.getElementById('cp-batch');
    const chunkValEl = document.getElementById('cp-chunk-val');
    const promptValEl = document.getElementById('cp-prompt-val');
    const batchValEl = document.getElementById('cp-batch-val');
    const metricsEl = document.getElementById('cp-metrics');
    const noteEl = document.getElementById('cp-footnote');

    let mode = 'chunked';

    function simulate(policy, chunkBudget, promptLen, decodeBatch) {
      const decodeMs = 12 + decodeBatch * 1.1;
      const prefillRateMsPerTok = 0.042;
      const arrivalMs = decodeMs * 2;
      const totalHorizon = 420;
      const sloTPOT = 50;

      const events = [];
      const decodeCompletions = [];
      let t = 0;

      for (let i = 0; i < 2; i++) {
        events.push({ start: t, end: t + decodeMs, type: 'decode', label: `DEC(${decodeBatch})` });
        t += decodeMs;
        decodeCompletions.push(t);
      }

      let remPrompt = promptLen;
      let ttftMs = null;

      if (policy === 'prefill_first') {
        const pfDur = remPrompt * prefillRateMsPerTok;
        events.push({ start: t, end: t + pfDur, type: 'prefill', label: `MONOLITHIC PREFILL (${promptLen})` });
        t += pfDur;
        ttftMs = t - arrivalMs;
        while (t < totalHorizon) {
          events.push({ start: t, end: t + decodeMs, type: 'decode', label: `DEC(${decodeBatch + 1})` });
          t += decodeMs;
          decodeCompletions.push(t);
        }
      } else if (policy === 'decode_first') {
        for (let i = 0; i < 7 && t < totalHorizon; i++) {
          events.push({ start: t, end: t + decodeMs, type: 'decode', label: `DEC(${decodeBatch})` });
          t += decodeMs;
          decodeCompletions.push(t);
        }
        const pfDur = remPrompt * prefillRateMsPerTok;
        events.push({ start: t, end: t + pfDur, type: 'prefill', label: `QUEUED PREFILL (${promptLen})` });
        t += pfDur;
        ttftMs = t - arrivalMs;
        while (t < totalHorizon) {
          events.push({ start: t, end: t + decodeMs, type: 'decode', label: `DEC(${decodeBatch + 1})` });
          t += decodeMs;
          decodeCompletions.push(t);
        }
      } else {
        while (remPrompt > 0) {
          const take = Math.min(remPrompt, chunkBudget);
          const stepDur = decodeMs * 0.75 + take * prefillRateMsPerTok + 1.5;
          events.push({ start: t, end: t + stepDur, type: 'hybrid', label: `P(${take})+D(${decodeBatch})` });
          t += stepDur;
          decodeCompletions.push(t);
          remPrompt -= take;
        }
        ttftMs = t - arrivalMs;
        while (t < totalHorizon) {
          events.push({ start: t, end: t + decodeMs, type: 'decode', label: `DEC(${decodeBatch + 1})` });
          t += decodeMs;
          decodeCompletions.push(t);
        }
      }

      let maxITL = 0;
      let violations = 0;
      const itls = [];
      for (let i = 1; i < decodeCompletions.length; i++) {
        const gap = decodeCompletions[i] - decodeCompletions[i - 1];
        itls.push({ from: decodeCompletions[i - 1], to: decodeCompletions[i], gap });
        if (gap > maxITL) maxITL = gap;
        if (gap > sloTPOT) violations++;
      }

      return { events, itls, arrivalMs, ttftMs, maxITL, violations, sloTPOT, horizon: Math.max(totalHorizon, t) };
    }

    function draw() {
      const chunkBudget = parseInt(chunkSlider.value, 10);
      const promptLen = parseInt(promptSlider.value, 10);
      const decodeBatch = parseInt(batchSlider.value, 10);

      chunkValEl.textContent = `${chunkBudget} TOK`;
      promptValEl.textContent = `${promptLen} TOK`;
      batchValEl.textContent = `B = ${decodeBatch}`;

      const sim = simulate(mode, chunkBudget, promptLen, decodeBatch);
      const t = window.getThemeTokens();
      const { ctx, w, h } = window.setupHiDPICanvas(canvas, 285);

      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { top: 40, right: 18, bottom: 38, left: 18 };
      const plotW = w - pad.left - pad.right;
      const maxT = sim.horizon;
      const xOf = (ms) => pad.left + (ms / maxT) * plotW;

      // Time axis grid
      ctx.strokeStyle = t.gridMajor;
      ctx.lineWidth = 1;
      ctx.font = `500 9.5px ${t.fontMono}`;
      ctx.fillStyle = t.muted;
      ctx.textAlign = 'center';
      for (let ms = 0; ms <= maxT; ms += 50) {
        const x = xOf(ms);
        ctx.beginPath();
        ctx.moveTo(x, pad.top - 6);
        ctx.lineTo(x, h - pad.bottom);
        ctx.stroke();
        ctx.fillText(`${ms}ms`, x, h - pad.bottom + 15);
      }

      // Legend
      const legendItems = [
        { color: t.sigBw, label: 'Decode Batch' },
        { color: t.sigCompute, label: 'Monolithic Prefill' },
        { color: t.sigOk, label: 'Hybrid Chunked (Prefill + Decode)' },
        { color: t.sigFault, label: 'ITL > 50 ms SLO Breach' },
      ];
      let lx = pad.left;
      ctx.font = `500 10px ${t.fontMono}`;
      ctx.textAlign = 'left';
      legendItems.forEach((it) => {
        ctx.fillStyle = it.color;
        ctx.fillRect(lx, 12, 9, 9);
        ctx.fillStyle = t.secondary;
        ctx.fillText(it.label, lx + 13, 20);
        lx += ctx.measureText(it.label).width + 26;
      });

      // Lane 1: GPU Execution Stream (Perfetto-style square bars)
      const laneY = 64;
      const laneH = 54;
      ctx.fillStyle = t.muted;
      ctx.font = `600 9.5px ${t.fontMono}`;
      ctx.fillText('TRACK 01 // GPU BATCH EXECUTION STREAM', pad.left, laneY - 8);

      sim.events.forEach((ev) => {
        const x1 = xOf(ev.start);
        const x2 = xOf(ev.end);
        const bw = Math.max(2, x2 - x1 - 1.5);
        const color = ev.type === 'decode' ? t.sigBw : ev.type === 'prefill' ? t.sigCompute : t.sigOk;

        ctx.fillStyle = color;
        ctx.fillRect(x1, laneY, bw, laneH);

        if (bw > 44) {
          ctx.fillStyle = '#ffffff';
          ctx.font = `600 9px ${t.fontMono}`;
          ctx.textAlign = 'center';
          ctx.fillText(ev.label, x1 + bw / 2, laneY + 30);
        }
      });

      // Arrival Marker
      const arrX = xOf(sim.arrivalMs);
      ctx.save();
      ctx.strokeStyle = t.sigOrange;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(arrX, laneY - 12);
      ctx.lineTo(arrX, h - pad.bottom);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = t.sigOrange;
      ctx.font = `600 9.5px ${t.fontMono}`;
      ctx.textAlign = 'left';
      ctx.fillText(`ARRIVAL (${promptLen} TOK)`, arrX + 5, laneY - 8);

      // Lane 2: Active Decode User Inter-Token Latency (ITL)
      const itlY = 160;
      const itlH = 44;
      ctx.fillStyle = t.muted;
      ctx.font = `600 9.5px ${t.fontMono}`;
      ctx.textAlign = 'left';
      ctx.fillText('TRACK 02 // ACTIVE DECODE INTER-TOKEN LATENCY (SLO <= 50 MS)', pad.left, itlY - 8);

      sim.itls.forEach((seg) => {
        const x1 = xOf(seg.from);
        const x2 = xOf(seg.to);
        const bw = Math.max(2, x2 - x1 - 1.5);
        const bad = seg.gap > sim.sloTPOT;

        ctx.fillStyle = bad ? t.sigFault : t.sigOk;
        ctx.globalAlpha = bad ? 0.22 : 0.16;
        ctx.fillRect(x1, itlY, bw, itlH);
        ctx.globalAlpha = 1;

        ctx.strokeStyle = bad ? t.sigFault : t.sigOk;
        ctx.lineWidth = bad ? 1.8 : 1.1;
        ctx.strokeRect(x1, itlY, bw, itlH);

        if (bw > 28) {
          ctx.fillStyle = bad ? t.sigFault : t.sigOk;
          ctx.font = `600 9.5px ${t.fontMono}`;
          ctx.textAlign = 'center';
          ctx.fillText(`${Math.round(seg.gap)}ms`, x1 + bw / 2, itlY + 25);
        }
      });

      const sloPass = sim.maxITL <= sim.sloTPOT;
      metricsEl.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">Incoming Request TTFT</div>
          <div class="metric-v" style="color:var(--sig-compute)">${Math.round(sim.ttftMs)} ms</div>
          <div class="metric-sub">${promptLen} prompt tokens processed</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Max Decode ITL (P99 TPOT)</div>
          <div class="metric-v" style="color:${sloPass ? 'var(--sig-ok)' : 'var(--sig-fault)'}">${Math.round(sim.maxITL)} ms</div>
          <div class="metric-sub">Interactive SLO budget &le; 50 ms</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">TPOT SLO Breaches</div>
          <div class="metric-v" style="color:${sim.violations === 0 ? 'var(--sig-ok)' : 'var(--sig-fault)'}">${sim.violations}</div>
          <div class="metric-sub">${sim.violations === 0 ? 'Uninterrupted decode stream' : 'Active users stalled mid-stream'}</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Scheduler Verdict</div>
          <div class="metric-v" style="color:${sloPass ? 'var(--sig-ok)' : 'var(--sig-bw)'}">${sloPass ? 'SLO COMPLIANT' : 'INTERFERENCE'}</div>
          <div class="metric-sub">${mode === 'chunked' ? `Budget C=${chunkBudget} tok/iter` : mode.replace('_', '-')}</div>
        </div>
      `;

      noteEl.innerHTML =
        mode === 'chunked'
          ? `<strong>Sarathi Compute Piggybacking:</strong> Slicing the ${promptLen}-token prefill into &le;${chunkBudget}-token chunks lets active decode requests ride along on the same HBM weight load, keeping inter-token latency bounded while amortizing Tensor Core compute.`
          : mode === 'prefill_first'
            ? `<strong>Prefill-First Interference:</strong> Admitting all ${promptLen} prompt tokens atomically freezes all ${decodeBatch} active decode streams for <strong>${Math.round(sim.maxITL)} ms</strong>, breaching the 50 ms TPOT SLO.`
            : `<strong>Decode-First Starvation:</strong> Deferring prefill inflates incoming TTFT to <strong>${Math.round(sim.ttftMs)} ms</strong> while still stalling decode streams once the monolithic prefill executes.`;
    }

    root.querySelectorAll('[data-cp-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        root.querySelectorAll('[data-cp-mode]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        mode = btn.getAttribute('data-cp-mode');
        draw();
      });
    });

    [chunkSlider, promptSlider, batchSlider].forEach((el) => el.addEventListener('input', draw));
    window.addEventListener('resize', draw);
    window.addEventListener('themechange', draw);
    draw();
  }

  document.addEventListener('DOMContentLoaded', () => {
    initPagedKV();
    initRadixCache();
    initChunkedPrefill();
  });
})();
