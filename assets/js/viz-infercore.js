/* ==========================================================================
   Essay 01: infercore — 3 Interactive Systems Visualizers
   1. PagedAttention Block Table & Fragmentation Simulator
   2. Radix-Tree Prefix Cache Stepper (SVG)
   3. Chunked Prefill Timeline & TTFT/TPOT Tradeoff Visualizer (HiDPI Canvas)
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     VIZ 1: PagedAttention Block Table & CoW Fragmentation Simulator
     ------------------------------------------------------------------------ */
  function initPagedKV() {
    const root = document.getElementById('viz-paged-kv');
    if (!root) return;

    const BLOCK_SIZE = 16;
    const TOTAL_BLOCKS = 32; // 512 total KV token slots
    const CONTIG_RESERVE_BLOCKS = 8; // 128 max_seq_len per req in naive contiguous engine

    const REQ_COLORS = ['#1a4b84', '#1b6b4c', '#8c5a18', '#c2410c', '#15606e', '#5b4b3a', '#355c7d', '#9a3412'];

    let nextReqId = 1;
    let pagedBlocks = []; // { ref: number, usedTokens: number, owners: Set<number>, cowCopy?: bool }
    let requests = []; // { id, name, color, tokens, blocks: number[], active: bool, contigStart: number|null, oomContig: bool }
    let contigPool = new Array(TOTAL_BLOCKS).fill(null); // null or { reqId, activeTokens }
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
      lastLog = 'Reset KV pool. Seeded 2 initial requests to compare Contiguous vs. Paged allocation.';
      addRequest(38);
      addRequest(22);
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
        lastLog = `Paged Pool full (${freeCount} free blocks < ${neededBlocks} needed). Complete/preempt a request first!`;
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
        active: true,
        contigStart: contigStart >= 0 ? contigStart : null,
        oomContig: contigStart < 0,
      };
      if (req.contigStart !== null) syncContigUsage(req);
      requests.push(req);

      lastLog = req.oomContig
        ? `Added ${req.name} (${tokens} tok \u2192 ${neededBlocks} paged blocks). Contiguous allocator REJECTED (OOM: no ${CONTIG_RESERVE_BLOCKS}-block span)!`
        : `Added ${req.name} (${tokens} tok). Paged allocated ${neededBlocks} blocks on demand; Contiguous reserved ${CONTIG_RESERVE_BLOCKS} blocks upfront.`;
      render();
    }

    function stepDecode() {
      if (!requests.length) {
        lastLog = 'No active requests. Click "+ New Request" first.';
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
            // If shared (ref > 1), Copy-on-Write split before mutating!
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
        ? `Decode step hit physical KV block ceiling! Allocated ${newBlocks} blocks (${cowSplits} CoW splits). Preempt oldest to continue.`
        : `Stepped +${stepTokens} decode tokens/seq: allocated ${newBlocks} new physical blocks${cowSplits ? ` (${cowSplits} Copy-on-Write tail splits!)` : ''}.`;
      render();
    }

    function forkCoW() {
      if (!requests.length) {
        lastLog = 'Add a request before forking a beam!';
        render();
        return;
      }
      const parent = requests[requests.length - 1];
      const id = nextReqId++;
      const color = REQ_COLORS[(id - 1) % REQ_COLORS.length];

      // Zero physical block copies! Bump refcount on all parent blocks.
      parent.blocks.forEach((bIdx) => {
        pagedBlocks[bIdx].ref++;
        pagedBlocks[bIdx].owners.add(id);
      });
      cowSavedCount += parent.blocks.length;

      // Contiguous allocator must duplicate full contiguous reservation!
      const contigStart = findContigSlot(CONTIG_RESERVE_BLOCKS);
      const child = {
        id,
        name: `R${id} (fork ${parent.name})`,
        color,
        tokens: parent.tokens,
        blocks: [...parent.blocks],
        active: true,
        contigStart: contigStart >= 0 ? contigStart : null,
        oomContig: contigStart < 0,
      };
      if (child.contigStart !== null) syncContigUsage(child);
      requests.push(child);

      lastLog = `Forked ${parent.name} \u2192 ${child.name} via Copy-on-Write: 0 blocks copied (${parent.blocks.length} physical blocks now ref>1).${child.oomContig ? ' Contiguous engine OOMed!' : ''}`;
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
      lastLog = `Completed ${req.name}: reclaimed ${freed} physical blocks (${req.blocks.length - freed} still retained by CoW siblings).`;
      render();
    }

    function render() {
      const stage = document.getElementById('paged-kv-stage');
      const metrics = document.getElementById('paged-kv-metrics');
      const logEl = document.getElementById('paged-kv-log');

      // Compute Contiguous stats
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

      // Compute Paged stats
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
            return `<div title="Block ${i}: Free" style="height:28px;border-radius:4px;border:1px dashed var(--border-strong);background:var(--bg);font-size:9px;display:flex;align-items:center;justify-content:center;color:var(--ink-muted);font-family:var(--font-mono);">${i}</div>`;
          }
          const fillPct = Math.round((slot.used / BLOCK_SIZE) * 100);
          const isEmptyWaste = slot.used === 0;
          return `
            <div title="Block ${i} (R${slot.reqId}): ${slot.used}/${BLOCK_SIZE} tok" style="position:relative;height:28px;border-radius:4px;border:1px solid ${isEmptyWaste ? 'var(--crimson)' : slot.color};background:${isEmptyWaste ? 'repeating-linear-gradient(45deg, var(--crimson-soft), var(--crimson-soft) 4px, transparent 4px, transparent 8px)' : 'var(--bg)'};overflow:hidden;font-family:var(--font-mono);font-size:9px;display:flex;align-items:center;justify-content:center;font-weight:700;">
              <div style="position:absolute;left:0;top:0;bottom:0;width:${fillPct}%;background:${slot.color};opacity:0.32;"></div>
              <span style="position:relative;z-index:1;color:${isEmptyWaste ? 'var(--crimson)' : 'var(--ink)'};">${isEmptyWaste ? 'WASTE' : 'R' + slot.reqId}</span>
            </div>
          `;
        })
        .join('');

      const pagedCells = pagedBlocks
        .map((blk, i) => {
          if (blk.ref === 0) {
            return `<div title="Physical Block P${i}: Free" style="height:28px;border-radius:4px;border:1px dashed var(--border-strong);background:var(--bg);font-size:9px;display:flex;align-items:center;justify-content:center;color:var(--ink-muted);font-family:var(--font-mono);">P${i}</div>`;
          }
          const fillPct = Math.round((blk.usedTokens / BLOCK_SIZE) * 100);
          const firstOwner = Array.from(blk.owners)[0];
          const color = REQ_COLORS[(firstOwner - 1) % REQ_COLORS.length];
          const isShared = blk.ref > 1;
          return `
            <div title="Physical Block P${i}: ${blk.usedTokens}/${BLOCK_SIZE} tok, ref=${blk.ref}" style="position:relative;height:28px;border-radius:4px;border:1.5px solid ${isShared ? 'var(--emerald)' : color};background:var(--bg);overflow:hidden;font-family:var(--font-mono);font-size:9px;display:flex;align-items:center;justify-content:center;font-weight:700;">
              <div style="position:absolute;left:0;top:0;bottom:0;width:${fillPct}%;background:${isShared ? 'var(--emerald)' : color};opacity:0.32;"></div>
              <span style="position:relative;z-index:1;color:var(--ink);">${isShared ? `CoW×${blk.ref}` : `P${i}`}</span>
            </div>
          `;
        })
        .join('');

      const blockTableRows = requests
        .map(
          (r) => `
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:5px 0;border-bottom:1px solid var(--border);font-family:var(--font-mono);font-size:11px;">
            <span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${r.color};"></span>
            <strong style="color:var(--ink);min-width:92px;">${r.name}</strong>
            <span style="color:var(--ink-muted);min-width:56px;">${r.tokens} tok</span>
            <span style="color:var(--ink-secondary);">[${r.blocks.map((b, li) => `L${li}&rarr;P${b}${pagedBlocks[b].ref > 1 ? '*' : ''}`).join(', ')}]</span>
            ${r.oomContig ? '<span class="pill pill-crimson" style="margin-left:auto;font-size:10px;">Contig: OOM</span>' : ''}
          </div>
        `
        )
        .join('');

      stage.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:18px;">
          <div style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:10px;padding:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong style="font-size:0.86rem;">Naive Contiguous Pre-Allocation</strong>
              <span class="pill pill-crimson">${contigWastePct}% Internal Waste</span>
            </div>
            <div style="display:grid;grid-template-columns:repeat(8,1fr);gap:5px;">${contigCells}</div>
            <div style="margin-top:10px;font-size:0.76rem;color:var(--ink-muted);">
              Each request reserves ${CONTIG_RESERVE_BLOCKS} contiguous blocks (${CONTIG_RESERVE_BLOCKS * BLOCK_SIZE} max_seq_len). Striped red blocks are pinned but empty.
            </div>
          </div>

          <div style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:10px;padding:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong style="font-size:0.86rem;">infercore Paged KV Pool (CoW)</strong>
              <span class="pill pill-emerald">${pagedWastePct}% Tail Waste</span>
            </div>
            <div style="display:grid;grid-template-columns:repeat(8,1fr);gap:5px;">${pagedCells}</div>
            <div style="margin-top:10px;font-size:0.76rem;color:var(--ink-muted);">
              Blocks allocated 1 at a time on demand. Emerald cells (<code>CoW&times;N</code>) are zero-copy shared across forked sequences.
            </div>
          </div>
        </div>

        <div style="margin-top:14px;background:var(--bg-elevated);border:1px solid var(--border);border-radius:10px;padding:12px 14px;">
          <div style="font-family:var(--font-mono);font-size:10.5px;text-transform:uppercase;color:var(--ink-muted);margin-bottom:6px;font-weight:700;">
            Per-Request Logical &rarr; Physical Block Tables (* = ref &gt; 1 Copy-on-Write shared)
          </div>
          ${blockTableRows || '<div style="font-size:12px;color:var(--ink-muted);">No active requests.</div>'}
        </div>
      `;

      metrics.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">Admitted Requests</div>
          <div class="metric-v" style="color:var(--emerald)">${requests.length} <span style="font-size:0.78rem;color:var(--ink-muted)">(Contig: ${contigAdmitted})</span></div>
          <div class="metric-sub">${requests.length - contigAdmitted} saved from contiguous OOM</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Paged Internal Waste</div>
          <div class="metric-v" style="color:var(--emerald)">${pagedWastePct}%</div>
          <div class="metric-sub">vs ${contigWastePct}% contiguous waste</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Physical Pool Used</div>
          <div class="metric-v">${pagedUsedBlocks} / ${TOTAL_BLOCKS}</div>
          <div class="metric-sub">${TOTAL_BLOCKS - pagedUsedBlocks} blocks free for new tokens</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">CoW Shared Blocks</div>
          <div class="metric-v" style="color:var(--violet)">${sharedBlocks} active</div>
          <div class="metric-sub">${cowSavedCount} block copies avoided total</div>
        </div>
      `;

      logEl.innerHTML = `<strong>Allocator Event:</strong> ${lastLog}`;
    }

    document.getElementById('pkv-add').addEventListener('click', () => addRequest());
    document.getElementById('pkv-step').addEventListener('click', stepDecode);
    document.getElementById('pkv-fork').addEventListener('click', forkCoW);
    document.getElementById('pkv-done').addEventListener('click', completeOldest);
    document.getElementById('pkv-reset').addEventListener('click', reset);

    reset();
  }

  /* ------------------------------------------------------------------------
     VIZ 2: Radix-Tree Prefix Cache Stepper (SVG)
     ------------------------------------------------------------------------ */
  function initRadixCache() {
    const root = document.getElementById('viz-radix-cache');
    if (!root) return;

    const PRESETS = {
      agent1: {
        label: 'Agent Turn 1',
        tokens: ['SYS(16)', 'TOOLS(16)', 'USR_A(16)', 'ANS_A1(16)'],
      },
      agent2: {
        label: 'Agent Turn 2 (Deep Hit)',
        tokens: ['SYS(16)', 'TOOLS(16)', 'USR_A(16)', 'ANS_A1(16)', 'FOLLOWUP(16)'],
      },
      rag1: {
        label: 'RAG Query (Splits TOOLS)',
        tokens: ['SYS(16)', 'TOOLS(16)', 'DOC_7(16)', 'Q_RAG(16)'],
      },
      code1: {
        label: 'Coding Task (Splits SYS)',
        tokens: ['SYS(16)', 'CODE_ENV(16)', 'DIFF_1(16)'],
      },
      evict1: {
        label: 'New Tenant (Triggers LRU Eviction)',
        tokens: ['SQL_SYS(16)', 'SCHEMA(16)', 'JOIN_Q(16)', 'EXPLAIN(16)'],
      },
    };

    let capacityBlocks = 12;
    let clock = 1;
    let totalReqTokens = 0;
    let totalHitTokens = 0;
    let nodeIdSeq = 1;
    let rootNode = null;
    let lastHitIds = new Set();
    let lastNewIds = new Set();
    let lastEvent = 'Empty Radix prefix cache. Click any workload prompt to insert and watch prefix sharing, node splitting, and LRU eviction.';

    function makeNode(segs, ref = 0) {
      return {
        id: nodeIdSeq++,
        segs: [...segs], // each segment = 1 KV block (16 tokens)
        children: [],
        ref,
        lastUsed: clock++,
      };
    }

    function countBlocks(node) {
      let sum = node.segs.length;
      node.children.forEach((c) => (sum += countBlocks(c)));
      return sum;
    }

    function countNodes(node) {
      let sum = 1;
      node.children.forEach((c) => (sum += countNodes(c)));
      return sum;
    }

    function reset() {
      clock = 1;
      totalReqTokens = 0;
      totalHitTokens = 0;
      nodeIdSeq = 1;
      rootNode = makeNode([], 1);
      lastHitIds.clear();
      lastNewIds.clear();
      lastEvent = 'Initialized Radix tree with root sentinel. Inserted Agent Turn 1 to seed cache.';
      insertSequence(PRESETS.agent1.tokens, PRESETS.agent1.label);
    }

    function evictLRUIfNeeded() {
      const evictedNames = [];
      while (countBlocks(rootNode) > capacityBlocks) {
        // Find unpinned (ref === 0) leaf with smallest lastUsed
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
        evictedNames.push(victim.segs.join('\u2192'));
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

        // Longest common prefix along child.segs
        let k = 0;
        while (k < child.segs.length && idx + k < tokens.length && child.segs[k] === tokens[idx + k]) {
          k++;
        }

        if (k === child.segs.length) {
          // Full edge match
          child.lastUsed = clock;
          lastHitIds.add(child.id);
          matchedSegs += k;
          idx += k;
          cur = child;
        } else {
          // Partial edge match -> SPLIT edge!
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
      lastEvent = `<strong>${label}:</strong> Matched <strong>${matchedSegs * 16}/${tokens.length * 16} tokens (${hitPct}% KV hit)</strong>, prefilled ${remaining.length * 16} new tokens.${didSplit ? ' <span style="color:var(--violet)">[Radix Edge Split]</span>' : ''}${evicted.length ? ` <span style="color:var(--crimson)">[LRU Evicted: ${evicted.join(', ')}]</span>` : ''}`;
      render();
    }

    function togglePinFirstChild() {
      if (!rootNode.children.length) return;
      const target = rootNode.children[0];
      target.ref = target.ref > 0 ? 0 : 1;
      // Also propagate pin to first leaf so user sees protection from LRU
      let leaf = target;
      while (leaf.children.length) leaf = leaf.children[0];
      leaf.ref = target.ref;
      lastEvent = target.ref > 0
        ? `Pinned branch <code>${target.segs[0]}</code> (<code>ref=1</code>): protected from LRU eviction while request is in-flight.`
        : `Unpinned branch <code>${target.segs[0]}</code> (<code>ref=0</code>): now eligible for LRU eviction under memory pressure.`;
      render();
    }

    function render() {
      const stage = document.getElementById('radix-svg-stage');
      const metrics = document.getElementById('radix-metrics');
      const logEl = document.getElementById('radix-log');
      const capLabel = document.getElementById('radix-cap-val');
      capLabel.textContent = `${capacityBlocks} blocks (${capacityBlocks * 16} tok)`;

      // Compute tree layout (simple leaf-counting x assignment)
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

      const svgW = Math.max(660, leafCount * 175);
      const svgH = Math.max(240, (maxDepth + 1) * 86 + 32);

      const toPx = (pos) => ({
        cx: ((pos.x + 0.5) / leafCount) * (svgW - 40) + 20,
        cy: 34 + pos.depth * 84,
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
          const stroke = isHit ? 'var(--emerald)' : isNew ? 'var(--accent)' : 'var(--border-strong)';
          const sw = isHit || isNew ? 2.6 : 1.5;
          edgesSvg += `<path d="M ${from.cx} ${from.cy + 20} C ${from.cx} ${(from.cy + to.cy) / 2}, ${to.cx} ${(from.cy + to.cy) / 2}, ${to.cx} ${to.cy - 22}" fill="none" stroke="${stroke}" stroke-width="${sw}" />`;
        });
      });

      positions.forEach((p) => {
        const { cx, cy } = toPx(p);
        const n = p.node;
        const isRoot = n === rootNode;
        const isHit = lastHitIds.has(n.id);
        const isNew = lastNewIds.has(n.id);

        const label = isRoot ? 'ROOT (kv_pool)' : n.segs.join(' \u2192 ');
        const boxW = Math.min(185, Math.max(106, label.length * 6.5 + 22));
        const stroke = isRoot
          ? 'var(--ink-muted)'
          : isHit
            ? 'var(--emerald)'
            : isNew
              ? 'var(--accent)'
              : n.ref > 0
                ? 'var(--amber)'
                : 'var(--border-strong)';
        const fill = isHit
          ? 'var(--emerald-soft)'
          : isNew
            ? 'var(--accent-soft)'
            : 'var(--bg-elevated)';

        const statusTag = isRoot
          ? 'sentinel'
          : `${n.segs.length} blk · ref=${n.ref}${isHit ? ' · HIT' : isNew ? ' · NEW' : ''}`;

        nodesSvg += `
          <g transform="translate(${cx - boxW / 2}, ${cy - 21})">
            <rect width="${boxW}" height="42" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="${isHit || isNew ? 2.2 : 1.4}" />
            <text x="${boxW / 2}" y="17" text-anchor="middle" font-family="var(--font-mono)" font-size="10" font-weight="700" fill="var(--ink)">${label.length > 26 ? label.slice(0, 25) + '\u2026' : label}</text>
            <text x="${boxW / 2}" y="33" text-anchor="middle" font-family="var(--font-mono)" font-size="9" fill="${isHit ? 'var(--emerald)' : isNew ? 'var(--accent)' : 'var(--ink-muted)'}">${statusTag}</text>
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
          <div class="metric-v" style="color:var(--emerald)">${hitRate}%</div>
          <div class="metric-sub">${totalHitTokens} / ${totalReqTokens} prompt tokens skipped</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">KV Cache Occupancy</div>
          <div class="metric-v">${usedBlks} / ${capacityBlocks} blks</div>
          <div class="metric-sub">${usedBlks * 16} cached tokens retained</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Compressed Radix Nodes</div>
          <div class="metric-v" style="color:var(--violet)">${countNodes(rootNode) - 1}</div>
          <div class="metric-sub">Edges auto-split on partial prefix matches</div>
        </div>
      `;
      logEl.innerHTML = lastEvent;
    }

    root.querySelectorAll('[data-radix-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-radix-preset');
        const p = PRESETS[key];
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
     VIZ 3: Chunked Prefill Timeline & TTFT/TPOT Tradeoff Visualizer (Canvas)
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

    let mode = 'chunked'; // 'prefill_first' | 'decode_first' | 'chunked'

    // Analytical step duration model (e.g., 8B FP16 on H100-class reference):
    // Decode step for B active users: ~14ms base + 0.9ms * B
    // Prefill tokens: ~0.042ms per prompt token (e.g., 4096 tok ~ 172ms)
    // Piggyback hybrid batch saves weight reload (~0.78x overlap factor on decode overhead!)
    function simulate(policy, chunkBudget, promptLen, decodeBatch) {
      const decodeMs = 12 + decodeBatch * 1.1;
      const prefillRateMsPerTok = 0.042;
      const arrivalMs = decodeMs * 2; // Long prompt arrives after 2 clean decode steps
      const totalHorizon = 420;
      const sloTPOT = 50; // 50ms inter-token SLO

      const events = []; // { start, end, type: 'decode'|'prefill'|'hybrid', label, tokens }
      const decodeCompletions = [];
      let t = 0;

      // 2 initial decode steps before arrival
      for (let i = 0; i < 2; i++) {
        events.push({ start: t, end: t + decodeMs, type: 'decode', label: `Dec(B=${decodeBatch})` });
        t += decodeMs;
        decodeCompletions.push(t);
      }

      let remPrompt = promptLen;
      let ttftMs = null;

      if (policy === 'prefill_first') {
        // Monolithic prefill stalls all decode users!
        const pfDur = remPrompt * prefillRateMsPerTok;
        events.push({ start: t, end: t + pfDur, type: 'prefill', label: `FULL PREFILL (${promptLen} tok)` });
        t += pfDur;
        ttftMs = t - arrivalMs;
        remPrompt = 0;

        while (t < totalHorizon) {
          events.push({ start: t, end: t + decodeMs, type: 'decode', label: `Dec(B=${decodeBatch + 1})` });
          t += decodeMs;
          decodeCompletions.push(t);
        }
      } else if (policy === 'decode_first') {
        // Active decode users keep taking priority for 8 decode steps before prefill gets admitted
        for (let i = 0; i < 7 && t < totalHorizon; i++) {
          events.push({ start: t, end: t + decodeMs, type: 'decode', label: `Dec(B=${decodeBatch})` });
          t += decodeMs;
          decodeCompletions.push(t);
        }
        const pfDur = remPrompt * prefillRateMsPerTok;
        events.push({ start: t, end: t + pfDur, type: 'prefill', label: `STARVED PREFILL (${promptLen} tok)` });
        t += pfDur;
        ttftMs = t - arrivalMs;
        while (t < totalHorizon) {
          events.push({ start: t, end: t + decodeMs, type: 'decode', label: `Dec(B=${decodeBatch + 1})` });
          t += decodeMs;
          decodeCompletions.push(t);
        }
      } else {
        // Sarathi-style Chunked Prefill: piggyback decode tokens with <= chunkBudget prefill tokens!
        while (remPrompt > 0) {
          const take = Math.min(remPrompt, chunkBudget);
          // Shared weight load: step cost = decodeMs * 0.72 + take * prefillRateMsPerTok + 2ms sched
          const stepDur = decodeMs * 0.75 + take * prefillRateMsPerTok + 1.5;
          events.push({
            start: t,
            end: t + stepDur,
            type: 'hybrid',
            label: `P(${take})+D(${decodeBatch})`,
          });
          t += stepDur;
          decodeCompletions.push(t);
          remPrompt -= take;
        }
        ttftMs = t - arrivalMs;
        while (t < totalHorizon) {
          events.push({ start: t, end: t + decodeMs, type: 'decode', label: `Dec(B=${decodeBatch + 1})` });
          t += decodeMs;
          decodeCompletions.push(t);
        }
      }

      // Compute Inter-Token Latencies (ITL)
      let maxITL = 0;
      let violations = 0;
      const itls = [];
      for (let i = 1; i < decodeCompletions.length; i++) {
        const gap = decodeCompletions[i] - decodeCompletions[i - 1];
        itls.push({ from: decodeCompletions[i - 1], to: decodeCompletions[i], gap });
        if (gap > maxITL) maxITL = gap;
        if (gap > sloTPOT) violations++;
      }

      return {
        events,
        itls,
        arrivalMs,
        ttftMs,
        maxITL,
        violations,
        sloTPOT,
        horizon: Math.max(totalHorizon, t),
      };
    }

    function draw() {
      const chunkBudget = parseInt(chunkSlider.value, 10);
      const promptLen = parseInt(promptSlider.value, 10);
      const decodeBatch = parseInt(batchSlider.value, 10);

      chunkValEl.textContent = `${chunkBudget} tok`;
      promptValEl.textContent = `${promptLen} tok`;
      batchValEl.textContent = `B = ${decodeBatch}`;

      const sim = simulate(mode, chunkBudget, promptLen, decodeBatch);
      const t = window.getThemeTokens();
      const { ctx, w, h } = window.setupHiDPICanvas(canvas, 285);

      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { top: 44, right: 20, bottom: 42, left: 20 };
      const plotW = w - pad.left - pad.right;
      const maxT = sim.horizon;
      const xOf = (ms) => pad.left + (ms / maxT) * plotW;

      // Time gridlines every 50ms
      ctx.strokeStyle = t.border;
      ctx.lineWidth = 1;
      ctx.font = `500 10px ${t.fontMono}`;
      ctx.fillStyle = t.muted;
      ctx.textAlign = 'center';
      for (let ms = 0; ms <= maxT; ms += 50) {
        const x = xOf(ms);
        ctx.beginPath();
        ctx.moveTo(x, pad.top - 8);
        ctx.lineTo(x, h - pad.bottom);
        ctx.stroke();
        ctx.fillText(`${ms}ms`, x, h - pad.bottom + 16);
      }

      // Legend at top
      const legendItems = [
        { color: t.amber, label: 'Decode Batch' },
        { color: t.accent, label: 'Monolithic Prefill' },
        { color: t.emerald, label: 'Hybrid Chunked (Prefill + Piggybacked Decode)' },
        { color: t.crimson, label: 'TPOT > 50ms Stall' },
      ];
      let lx = pad.left;
      ctx.font = `600 10.5px ${t.fontSans}`;
      ctx.textAlign = 'left';
      legendItems.forEach((it) => {
        ctx.fillStyle = it.color;
        ctx.fillRect(lx, 12, 10, 10);
        ctx.fillStyle = t.secondary;
        ctx.fillText(it.label, lx + 15, 21);
        lx += ctx.measureText(it.label).width + 32;
      });

      // Lane 1: GPU Execution Stream
      const laneY = 66;
      const laneH = 58;
      ctx.fillStyle = t.muted;
      ctx.font = `700 10px ${t.fontMono}`;
      ctx.fillText('GPU EXECUTION TIMELINE (BATCH ITERATIONS)', pad.left, laneY - 8);

      sim.events.forEach((ev) => {
        const x1 = xOf(ev.start);
        const x2 = xOf(ev.end);
        const bw = Math.max(2, x2 - x1 - 2);
        const color =
          ev.type === 'decode' ? t.amber : ev.type === 'prefill' ? t.accent : t.emerald;

        ctx.fillStyle = color;
        ctx.globalAlpha = t.isDark ? 0.82 : 0.88;
        ctx.beginPath();
        ctx.roundRect(x1, laneY, bw, laneH, 5);
        ctx.fill();
        ctx.globalAlpha = 1;

        if (bw > 44) {
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 9.5px ${t.fontMono}`;
          ctx.textAlign = 'center';
          ctx.fillText(ev.label, x1 + bw / 2, laneY + 33);
        }
      });

      // Arrival Marker
      const arrX = xOf(sim.arrivalMs);
      ctx.strokeStyle = t.violet;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(arrX, laneY - 14);
      ctx.lineTo(arrX, h - pad.bottom);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = t.violet;
      ctx.font = `700 10px ${t.fontMono}`;
      ctx.textAlign = 'left';
      ctx.fillText(`Prompt Arrives (${promptLen} tok)`, arrX + 5, laneY - 8);

      // Lane 2: Active Decode User Inter-Token Latency (ITL)
      const itlY = 166;
      const itlH = 44;
      ctx.fillStyle = t.muted;
      ctx.font = `700 10px ${t.fontMono}`;
      ctx.textAlign = 'left';
      ctx.fillText('ACTIVE DECODE USER INTER-TOKEN LATENCY (SLO \u2264 50 ms)', pad.left, itlY - 8);

      sim.itls.forEach((seg) => {
        const x1 = xOf(seg.from);
        const x2 = xOf(seg.to);
        const bw = Math.max(2, x2 - x1 - 2);
        const bad = seg.gap > sim.sloTPOT;

        ctx.fillStyle = bad ? t.crimson : t.emerald;
        ctx.globalAlpha = bad ? 0.25 : 0.18;
        ctx.beginPath();
        ctx.roundRect(x1, itlY, bw, itlH, 4);
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.strokeStyle = bad ? t.crimson : t.emerald;
        ctx.lineWidth = bad ? 2 : 1.2;
        ctx.stroke();

        if (bw > 30) {
          ctx.fillStyle = bad ? t.crimson : t.emerald;
          ctx.font = `700 10px ${t.fontMono}`;
          ctx.textAlign = 'center';
          ctx.fillText(`${Math.round(seg.gap)}ms`, x1 + bw / 2, itlY + 26);
        }
      });

      const sloPass = sim.maxITL <= sim.sloTPOT;
      metricsEl.innerHTML = `
        <div class="metric-box">
          <div class="metric-k">Incoming Request TTFT</div>
          <div class="metric-v" style="color:var(--accent)">${Math.round(sim.ttftMs)} ms</div>
          <div class="metric-sub">${promptLen} prompt tokens processed</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Max Decode ITL (P99 TPOT)</div>
          <div class="metric-v" style="color:${sloPass ? 'var(--emerald)' : 'var(--crimson)'}">${Math.round(sim.maxITL)} ms</div>
          <div class="metric-sub">Target interactive SLO &le; 50 ms</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">TPOT SLO Breaches</div>
          <div class="metric-v" style="color:${sim.violations === 0 ? 'var(--emerald)' : 'var(--crimson)'}">${sim.violations}</div>
          <div class="metric-sub">${sim.violations === 0 ? 'Smooth token stream' : 'Visible generation stutter!'}</div>
        </div>
        <div class="metric-box">
          <div class="metric-k">Scheduling Verdict</div>
          <div class="metric-v" style="color:${sloPass ? 'var(--emerald)' : 'var(--amber)'}">${sloPass ? 'SLO COMPLIANT' : 'INTERFERENCE'}</div>
          <div class="metric-sub">${mode === 'chunked' ? `Budget C=${chunkBudget} tok/iter` : mode.replace('_', '-')}</div>
        </div>
      `;

      noteEl.innerHTML =
        mode === 'chunked'
          ? `<strong>Sarathi Piggybacking:</strong> Splitting the ${promptLen}-token prefill into &le;${chunkBudget}-token chunks lets active decode requests ride along on the <em>same weight load</em>, keeping every inter-token gap bounded while sustaining high compute utilization.`
          : mode === 'prefill_first'
            ? `<strong>Generation Stall Exposed:</strong> Admitting the entire ${promptLen}-token prefill atomically freezes all ${decodeBatch} active decode streams for <strong>${Math.round(sim.maxITL)} ms</strong>—shattering the 50 ms interactive TPOT SLO.`
            : `<strong>Prefill Starvation Exposed:</strong> Prioritizing decode steps delays the incoming request's TTFT to <strong>${Math.round(sim.ttftMs)} ms</strong> and still stalls decodes once the monolithic prefill eventually runs.`;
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
