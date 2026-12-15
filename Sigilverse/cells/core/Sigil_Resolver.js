/**
 * @fileoverview Sigilverse/cells/core/Sigil_Resolver.js - Candidate Resolution, Locking, Wild Cycling & Vertex Cursor
 * @description Consolidated Sigil Resolver (candidate evaluation, lock cascades, conflict arbitration,
 *   Ether wild spell cycling/permutation, board tile sigil sync, and 3-hex vertex cursor navigation).
 */

(function(global) {
  'use strict';

  class SigilResolverManager {
    constructor() {
      this.allCandidates = []; this.overlapsMap = new Map();
      this.activeSigilIds = new Set(); this.dormantSigilIds = new Set();
      this.selectedSigilId = null; this.sigilCursorVertex = { type: 'up', q: 0, r: 0 };
      this.activeSigils = []; this.resonantSigils = new Set();
      this.resonantArchZoneIds = new Set(); this.resonantPairs = [];
      this.inSigilStage = false; this.showSigilAlignments = false;
      this.savedWildSelections = new Map();
      this.newlyFormedSigilIds = new Set(); this.newlyFormedPairKeys = new Set();
      this.activatingSigilIds = new Set(); this.deactivatingSigilIds = new Set();
      this.growingPairKeys = new Set(); this.retractingPairKeys = new Set(); this.retractingPairs = [];
      this.isTransitionActive = false; this.transitionProgress = 1.0;
    }

    /**
     * Resets candidate and cursor tracking for a fresh round.
     */
    clear() {
      this.allCandidates = []; this.overlapsMap.clear(); this.dormantSigilIds.clear();
      this.selectedSigilId = null; this.sigilCursorVertex = { type: 'up', q: 0, r: 0 };
      this.inSigilStage = false; this.showSigilAlignments = false; this.resonantPairs = [];
      this.resonantArchZoneIds = new Set(); this.savedWildSelections.clear();
      this.newlyFormedSigilIds.clear(); this.newlyFormedPairKeys.clear();
      this.activatingSigilIds.clear(); this.deactivatingSigilIds.clear();
      this.growingPairKeys.clear(); this.retractingPairKeys.clear(); this.retractingPairs = [];
      this.isTransitionActive = false; this.transitionProgress = 1.0;
    }

    /**
     * Scans the board for all 3-hex triangle candidates and builds the overlap graph.
     * @param {Map} board
     */
    evaluateSigils(board) {
      if (!global.SigilEngine) return;
      if (this.allCandidates) {
        for (const c of this.allCandidates) {
          if (c.isWild && c.formula) {
            this.savedWildSelections.set(c.id, {
              formula: c.formula,
              formulaIndex: c.formulaIndex,
              permIndex: c.wildPermutationIndex ?? 0
            });
          }
        }
      }
      this.allCandidates = global.SigilEngine.findCandidates(board);
      if (this.savedWildSelections.size > 0) {
        for (const cand of this.allCandidates) {
          if (!cand.isWild || !this.savedWildSelections.has(cand.id)) continue;
          const saved = this.savedWildSelections.get(cand.id);
          if (saved && cand.validFormulas) {
            const idx = cand.validFormulas.findIndex(f => (typeof f === 'string' ? f : f.formula) === saved.formula);
            if (idx !== -1) {
              cand.formulaIndex = idx;
              const fDef = cand.validFormulas[idx];
              cand.formula = typeof fDef === 'string' ? fDef : fDef.formula;
              cand.spell = fDef.name || cand.spell;
              cand.element = fDef.element || cand.element;
              if (global.ComponentEther?.applyWildAssignment) {
                global.ComponentEther.applyWildAssignment(cand, saved.permIndex ?? 0);
              }
            }
          }
        }
      }
      this.overlapsMap = global.SigilEngine.computeOverlaps(this.allCandidates);
      this.syncBoardSigilTiles(board);
    }

    /**
     * Resolves initial sigil locks after a piece is placed:
     * - Candidates with 0 overlaps are automatically locked.
     * - Overlapping candidates: randomly select 1 to lock, marking partners dormant.
     * - Cascades uncontested dormant candidates to locked.
     * @param {Map} board
     */
    resolveInitialSigils(board, options = {}) {
      const validCandIds = new Set(this.allCandidates.map(c => c.id));
      const rawLocked = Array.from(this.activeSigilIds).filter(id => validCandIds.has(id));
      const prioritySet = options.prioritizeIds ? new Set(options.prioritizeIds) : null;
      if (prioritySet && prioritySet.size > 0) {
        rawLocked.sort((a, b) => (prioritySet.has(a) === prioritySet.has(b) ? 0 : (prioritySet.has(a) ? -1 : 1)));
      }
      const previouslyLocked = new Set();
      for (const id of rawLocked) {
        const oids = this.overlapsMap.get(id) || new Set();
        const conflictsWithAccepted = Array.from(oids).some(oid => previouslyLocked.has(oid));
        if (!conflictsWithAccepted) previouslyLocked.add(id);
      }
      const previouslyDormant = new Set(this.dormantSigilIds);
      const previouslyPairs = new Set((this.resonantPairs || []).flatMap(p => [`${p[0]?.id}:::${p[1]?.id}`, `${p[1]?.id}:::${p[0]?.id}`]));

      this.activeSigilIds = new Set(previouslyLocked);
      this.dormantSigilIds.clear();

      const unassigned = new Set(this.allCandidates.map(c => c.id));

      // Retain previously locked sigils and mark their overlapping partners dormant
      this.activeSigilIds.forEach(lockedId => {
        unassigned.delete(lockedId);
        (this.overlapsMap.get(lockedId) || []).forEach(oid => {
          if (unassigned.has(oid)) { this.dormantSigilIds.add(oid); unassigned.delete(oid); }
        });
      });

      // Singletons with 0 overlaps auto-lock
      for (const cand of this.allCandidates) {
        if (!unassigned.has(cand.id)) continue;
        const oids = this.overlapsMap.get(cand.id) || new Set();
        if (oids.size === 0) { this.activeSigilIds.add(cand.id); unassigned.delete(cand.id); }
      }

      // Contested candidates: choose 1 to lock (deterministic sorted order for synced online starts)
      while (unassigned.size > 0) {
        const idList = Array.from(unassigned);
        if (options.deterministic) idList.sort();
        const chosenId = options.deterministic ? idList[0] : idList[Math.floor(Math.random() * idList.length)];
        this.activeSigilIds.add(chosenId);
        unassigned.delete(chosenId);
        (this.overlapsMap.get(chosenId) || []).forEach(oid => {
          if (unassigned.has(oid)) { this.dormantSigilIds.add(oid); unassigned.delete(oid); }
        });
      }

      this.cascadeLockResolutions();
      this.syncBoardSigilTiles(board);

      // Identify newly formed active/dormant sigils and newly resonant pairs
      const newActive = Array.from(this.activeSigilIds).filter(id => !previouslyLocked.has(id));
      const newDormant = Array.from(this.dormantSigilIds).filter(id => !previouslyDormant.has(id));
      const newPairs = (this.resonantPairs || []).filter(p => !previouslyPairs.has(`${p[0]?.id}:::${p[1]?.id}`));
      this.newlyFormedSigilIds = new Set([...newActive, ...newDormant]);
      this.newlyFormedPairKeys = new Set(newPairs.flatMap(p => [`${p[0]?.id}:::${p[1]?.id}`, `${p[1]?.id}:::${p[0]?.id}`]));
      if (options.animate === false) {
        this.newlyFormedSigilIds.clear(); this.newlyFormedPairKeys.clear();
        if (typeof options.onComplete === 'function') options.onComplete();
      } else if (this.hasNewSigilTransition()) {
        this.playSigilTransition(options.onComplete, options.durationSec);
      } else if (typeof options.onComplete === 'function') {
        options.onComplete();
      }
    }

    /**
     * Checks if new active/dormant sigils or connection pairs formed and need animation.
     * @returns {boolean}
     */
    hasNewSigilTransition() {
      return (this.newlyFormedSigilIds?.size > 0 || this.newlyFormedPairKeys?.size > 0
        || this.activatingSigilIds?.size > 0 || this.deactivatingSigilIds?.size > 0);
    }

    /**
     * Executes the simultaneous 3 H-Beats (~908ms) transition for newly formed sigils, themed tiles, and ribbons.
     * @param {Function} [onComplete]
     * @param {number} [durationSec] Defaults to 3 H-Beats (~0.908s)
     */
    playSigilTransition(onComplete, durationSec = (global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768))) {
      if (!this.hasNewSigilTransition()) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }
      const dur = durationSec;
      this.isTransitionActive = true;
      this.transitionProgress = 0.0;

      const finishAnim = () => {
        this.transitionProgress = 1.0;
        this.isTransitionActive = false;
        this.newlyFormedSigilIds.clear();
        this.newlyFormedPairKeys.clear();
        this.activatingSigilIds.clear();
        this.deactivatingSigilIds.clear();
        this.growingPairKeys.clear();
        this.retractingPairKeys.clear();
        this.retractingPairs = [];
        global.BoardRenderer?.render?.();
        if (typeof onComplete === 'function') onComplete();
      };

      if (global.BoardRippleRenderer?.activeRipples) {
        const ripples = global.BoardRippleRenderer.activeRipples;
        for (let i = ripples.length - 1; i >= 0; i--) { if (ripples[i].type === 'sigil_transition') ripples.splice(i, 1); }
        ripples.push({
          type: 'sigil_transition', coords: [], color: '#ffffff', elapsed: 0, duration: dur, maxRadius: 0, thickness: 0, bands: 0, alpha0: 0,
          onTick: (t) => { this.transitionProgress = Math.max(0.0, Math.min(1.0, t)); global.BoardRenderer?.render?.(); },
          onComplete: finishAnim
        });
      } else {
        const start = performance.now();
        const step = () => {
          const t = Math.min(1.0, (performance.now() - start) / (dur * 1000));
          this.transitionProgress = t;
          global.BoardRenderer?.render?.();
          if (t < 1.0) requestAnimationFrame(step);
          else finishAnim();
        };
        requestAnimationFrame(step);
      }
    }

    /**
     * Cascading lock resolution:
     * If a dormant candidate has 0 overlapping partners currently in the locked set,
     * it automatically promotes to locked.
     */
    cascadeLockResolutions() {
      let changed = true;
      while (changed) {
        changed = false;
        const dormantList = Array.from(this.dormantSigilIds);
        for (const dId of dormantList) {
          const oids = this.overlapsMap.get(dId) || new Set();
          const hasLockedOverlap = Array.from(oids).some(oid => this.activeSigilIds.has(oid));
          if (!hasLockedOverlap) {
            this.dormantSigilIds.delete(dId);
            this.activeSigilIds.add(dId);
            changed = true;
            break;
          }
        }
      }
    }

    /**
     * Promotes a dormant candidate to locked, demoting any conflicting locked partners to dormant.
     * @param {string} chosenId
     * @param {Map} board
     * @returns {boolean}
     */
    placeDormantSigil(chosenId, board) {
      const isDormant = this.dormantSigilIds.has(chosenId) ||
        (this.allCandidates && this.allCandidates.some(c => c.id === chosenId && (!this.activeSigilIds || !this.activeSigilIds.has(chosenId))));
      if (!isDormant) return false;

      const prevLocked = new Set(this.activeSigilIds);
      const prevPairs = this.resonantPairs ? [...this.resonantPairs] : [];

      this.dormantSigilIds.delete(chosenId);
      this.activeSigilIds.add(chosenId);

      const oids = this.overlapsMap.get(chosenId) || new Set();
      oids.forEach(oid => {
        if (this.activeSigilIds.has(oid)) { this.activeSigilIds.delete(oid); this.dormantSigilIds.add(oid); }
      });

      this.cascadeLockResolutions();
      this.syncBoardSigilTiles(board);

      this.newlyFormedSigilIds.clear(); this.newlyFormedPairKeys.clear();
      this.activatingSigilIds = new Set(Array.from(this.activeSigilIds).filter(id => !prevLocked.has(id)));
      this.deactivatingSigilIds = new Set(Array.from(prevLocked).filter(id => !this.activeSigilIds.has(id)));
      this.growingPairKeys = new Set();
      this.retractingPairKeys = new Set();
      this.retractingPairs = [];

      const prevPairSet = new Set(prevPairs.flatMap(([a, b]) => [`${a.id}:::${b.id}`, `${b.id}:::${a.id}`]));
      const newPairs = this.resonantPairs || [];
      const newPairSet = new Set(newPairs.flatMap(([a, b]) => [`${a.id}:::${b.id}`, `${b.id}:::${a.id}`]));

      newPairs.forEach(([sA, sB]) => {
        if (!prevPairSet.has(`${sA.id}:::${sB.id}`)) {
          this.growingPairKeys.add(`${sA.id}:::${sB.id}`);
          this.growingPairKeys.add(`${sB.id}:::${sA.id}`);
        }
      });
      prevPairs.forEach(([pa, pb]) => {
        if (!newPairSet.has(`${pa.id}:::${pb.id}`)) {
          this.retractingPairKeys.add(`${pa.id}:::${pb.id}`);
          this.retractingPairKeys.add(`${pb.id}:::${pa.id}`);
          this.retractingPairs.push([pa, pb]);
        }
      });

      global.AudioSynth?.playClick?.();
      this.playSigilTransition(null, global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768));
      return true;
    }
  }

  const sigilResolverInstance = new SigilResolverManager();
  global.SigilResolverClass = SigilResolverManager;
  global.SigilResolver = sigilResolverInstance;
})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const proto = global.SigilResolverClass?.prototype;
  if (!proto) {
    console.error('[Sigil_Resolver_1.1] SigilResolverClass is not defined. Ensure Sigil_Resolver_1.0.js is loaded first.');
    return;
  }

  /**
   * Cycles the wild spell formula on a wild sigil candidate.
   */
  proto.cycleWildSpell = function(candId, board) {
    if (!candId || !this.activeSigilIds.has(candId)) return false;
    const cand = this.allCandidates.find(c => c.id === candId);
    if (!cand || !cand.isWild) return false;

    if (global.ComponentEther?.cycleNextSpell) {
      global.ComponentEther.cycleNextSpell(cand);
    } else if (cand.validFormulas && cand.validFormulas.length > 1) {
      const idx = cand.validFormulas.indexOf(cand.formula);
      const nextIdx = (idx + 1) % cand.validFormulas.length;
      cand.formula = cand.validFormulas[nextIdx];
      const spellDef = global.MaterialsData?.ELEMENTAL_SPELLS[cand.formula];
      if (spellDef) {
        cand.element = spellDef.element;
        cand.spell = spellDef.name;
      }
    }

    this.savedWildSelections.set(cand.id, {
      formula: cand.formula,
      formulaIndex: cand.formulaIndex,
      permIndex: cand.wildPermutationIndex ?? 0
    });
    this.syncBoardSigilTiles(board);
    global.AudioSynth?.playRotate?.();
    global.UISidebars?.showToast?.(`✨ Channeled: ${cand.spell?.toUpperCase() || cand.formula} (${cand.formula}) [Wild]`);
    return true;
  };

  /**
   * Permutes wild colors on an ether candidate.
   */
  proto.permuteWildColors = function(candId, dir, board) {
    if (!candId || !this.activeSigilIds.has(candId)) return false;
    const cand = this.allCandidates.find(c => c.id === candId);
    if (!cand || !cand.isWild) return false;

    let changed = false;
    if (global.ComponentEther?.permuteWildColors) {
      changed = global.ComponentEther.permuteWildColors(cand, dir);
    } else if (cand.validFormulas && cand.validFormulas.length > 1) {
      const idx = cand.validFormulas.indexOf(cand.formula);
      const nextIdx = (idx + (dir === -1 ? cand.validFormulas.length - 1 : 1)) % cand.validFormulas.length;
      cand.formula = cand.validFormulas[nextIdx];
      const spellDef = global.MaterialsData?.ELEMENTAL_SPELLS[cand.formula];
      if (spellDef) {
        cand.element = spellDef.element;
        cand.spell = spellDef.name;
      }
      changed = true;
    }

    if (changed) {
      this.savedWildSelections.set(cand.id, {
        formula: cand.formula,
        formulaIndex: cand.formulaIndex,
        permIndex: cand.wildPermutationIndex ?? 0
      });
      this.syncBoardSigilTiles(board);
      global.AudioSynth?.playRotate?.();
      global.UISidebars?.showToast?.(`🔄 Permuted Wild Colors: ${cand.spell?.toUpperCase() || cand.formula} (${cand.formula})`);
    }
    return changed;
  };

  /**
   * Synchronizes board tiles with their active sigil IDs and evaluates resonance alignments.
   * @param {Map} board
   */
  proto.syncBoardSigilTiles = function(board) {
    if (!board) return;
    for (const tile of board.values()) {
      tile.sigilId = null;
    }

    this.activeSigils = [];
    const lockedList = this.allCandidates.filter(c => this.activeSigilIds.has(c.id));

    lockedList.forEach(cand => {
      cand.tiles.forEach(tk => {
        const t = board.get(tk);
        if (t) t.sigilId = cand.id;
      });
      this.activeSigils.push(cand);
    });

    // Evaluate resonance alignments across locked sigils
    const archZones = (global.GameState?.archZones || []).slice();
    global.SpellArch?.syncArchZones?.(archZones);
    if (global.GameState?.inArchMode && global.SpellArch?.isPlaced && global.SpellArch?.placedCenter) {
      const center = global.SpellArch.placedCenter;
      const flower = global.SpellArch.getFlowerTilesFor
        ? global.SpellArch.getFlowerTilesFor(center.q, center.r)
        : (global.HexMath?.getFlowerTiles ? global.HexMath.getFlowerTiles(center.q, center.r) : []);
      const ench = global.SpellArch.getArchEnchantmentAt ? global.SpellArch.getArchEnchantmentAt(center.q, center.r) : null;
      archZones.push({ center, flowerTiles: flower, allZoneTiles: flower, enchantment: ench });
    }
    if (global.SigilEngine) {
      const res = global.SigilEngine.findResonances(lockedList, archZones);
      this.resonantSigils = res.resonantSigils;
      this.resonantPairs = res.resonantPairs;
      this.resonantArchZoneIds = res.resonantArchZoneIds || new Set();
    }

    // Synchronize active element color onto Ether wild tiles
    if (global.ComponentEther?.syncBoardEtherActiveColors) {
      global.ComponentEther.syncBoardEtherActiveColors(board, this.allCandidates, this.activeSigilIds);
    }
  };

  /**
   * Navigates the 3-hex vertex cursor across the board grid.
   * @param {string} dir - 'up' | 'down' | 'left' | 'right'
   * @param {number} boardRadius
   * @returns {boolean}
   */
  proto.moveSigilVertex = function(dir, boardRadius = 6) {
    if (!this.sigilCursorVertex || !global.HexMath) return false;
    const next = global.HexMath.stepVertex(this.sigilCursorVertex, dir);
    if (!next) return false;

    // Ensure at least one constituent tile is within boardRadius + 1
    const tiles = global.HexMath.getVertexTiles(next);
    const isInside = tiles.some(tk => {
      const [q, r] = tk.split(',').map(Number);
      return global.HexMath.hexDistance(q, r) <= boardRadius + 1;
    });

    if (isInside) {
      this.sigilCursorVertex = next;
      this.selectedSigilId = null;
      global.AudioSynth?.playClick?.();
      return true;
    }
    return false;
  };

  proto.focusSigil = function(sigilId) {
    this.selectedSigilId = sigilId;
    global.AudioSynth?.playClick?.();
    global.GameState?.syncUI?.();
  };

  proto.getEstimatedPoints = function() {
    return global.SigilEngine ? global.SigilEngine.calculateTotalPoints() : 0;
  };

  proto.getComboText = function() {
    return global.SigilEngine ? global.SigilEngine.getComboText() : '0';
  };

  proto.getActiveSigilAtCursor = function() {
    if (!this.sigilCursorVertex || !global.HexMath || !this.activeSigilIds || this.activeSigilIds.size === 0) return null;
    const tiles = global.HexMath.getVertexTiles(this.sigilCursorVertex).sort().join('|');
    const list = (this.activeSigils && this.activeSigils.length > 0)
      ? this.activeSigils
      : (this.allCandidates ? this.allCandidates.filter(c => this.activeSigilIds.has(c.id)) : []);
    return list.find(s =>
      this.activeSigilIds.has(s.id) && s.tiles.slice().sort().join('|') === tiles
    ) || null;
  };

  proto.getDormantSigilAtCursor = function() {
    if (!this.sigilCursorVertex || !global.HexMath || !this.allCandidates || this.allCandidates.length === 0) return null;
    const tiles = global.HexMath.getVertexTiles(this.sigilCursorVertex).sort().join('|');
    const list = this.allCandidates.filter(c => !this.activeSigilIds || !this.activeSigilIds.has(c.id));
    return list.find(s =>
      s.tiles.slice().sort().join('|') === tiles
    ) || null;
  };

  proto.getTargetableSigilAtCursor = function() {
    return this.getActiveSigilAtCursor() || this.getDormantSigilAtCursor();
  };

  /**
   * Re-runs sigil detector after piece placement or board-modifying spells.
   * Restores sigil stage if a piece was placed this turn.
   * @param {Map} board
   */
  proto.restoreSigilStageIfPlaced = function(board, options = {}) {
    if (!board) return;
    this.evaluateSigils(board);
    if (this.allCandidates && this.allCandidates.length > 0) {
      if (global.GameState && global.GameState.placedThisTurn) global.GameState.inSigilStage = true;
      this.resolveInitialSigils(board, options);
    } else {
      if (global.GameState) global.GameState.inSigilStage = false;
      this.dormantSigilIds.clear(); this.newlyFormedSigilIds.clear(); this.newlyFormedPairKeys.clear(); this.syncBoardSigilTiles(board);
      if (typeof options.onComplete === 'function') options.onComplete();
    }
  };

  proto.isWarpLocationVacant = function(v, board, boardRadius = 6) {
    if (global.SpellWarp?.inWarpMode && global.SpellWarp?.warpHeldSigil) {
      return global.SpellWarp.canPlaceSigilAt(v, global.GameState?.warpRotation || 0);
    }
    if (!v || !global.HexMath || !board) return false;
    const tiles = global.HexMath.getVertexTiles(v);
    for (const tk of tiles) {
      const [q, r] = tk.split(',').map(Number);
      if (global.HexMath.hexDistance(q, r) > boardRadius) return false;
      const tile = board.get(tk);
      if (!tile || tile.color !== null) return false;
    }
    return true;
  };

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Sigil_Resolver', global.SigilResolver);
})(typeof window !== 'undefined' ? window : this);
