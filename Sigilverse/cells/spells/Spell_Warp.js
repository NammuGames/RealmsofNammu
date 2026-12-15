/**
 * @fileoverview Sigilverse/cells/spells/Spell_Warp.js - Dark Warp / Teleport Spell (BBP)
 * @description Consolidated Dark Warp spell (initiation, cursor aiming, pickup, placement validation, rotation & undo).
 */

(function (global) {
  'use strict';

  class SpellWarpClass {
    constructor() {
      this.formula = 'BBP';
      this.element = 'Void';
      this.name = 'Warp';
      this.fullName = 'Dark Warp';

      this.inWarpMode = false; this.warpSpellIndex = null;
      this.warpHeldSigil = null; this.warpRotation = 0;
      this.isTransitioning = false; this.pickupProgress = null; this.castStartTime = null;
      this.isPickingUp = false; this.pickingUpSigilId = null; this.pickingUpTiles = null;
      this.isPlacing = false; this.placingSigilId = null;
      this.placementProgress = null; this.placementTargetTiles = null;
    }

    getTileBezelStyle(t, element) {
      if (!t) return { bg: '#38bdf8', stroke: '#38bdf8' };
      if (t.burned) return { bg: '#ef4444', stroke: '#ef4444' };
      if (t.phased) return { bg: '#2563eb', stroke: '#2563eb' };
      if (t.locked) return { bg: '#c084fc', stroke: '#c084fc' };
      if (t.woven) return { bg: '#fde047', stroke: '#fde047' };
      const elem = element ? global.BoardOverlayRenderer?._getElemInfo?.(element) : null;
      if (elem) return { bg: elem.color || '#ffffff', stroke: elem.secondary || elem.sec || '#38bdf8' };
      return { bg: '#38bdf8', stroke: '#38bdf8' };
    }

    getTileBezelColor(t, element) {
      return this.getTileBezelStyle(t, element).stroke;
    }

    /**
     * Initiates Dark Teleport (BBP) sigil relocation sequence.
     * @param {number} spellIndex - Index in spellbook
     * @returns {boolean} True if started
     */
    start(spellIndex) {
      const state = global.GameState;
      if (!state || state.gameOver || state.inSpellOverflow) return false;

      const hasTargetable = (state.activeSigilIds && state.activeSigilIds.size > 0) ||
        (state.dormantSigilIds && state.dormantSigilIds.size > 0) ||
        (state.allCandidates && state.allCandidates.length > 0);
      if (!hasTargetable) {
        if (global.UISidebars) {
          global.UISidebars.showToast('⚠️ No active or dormant Sigils on board to warp!');
        }
        return false;
      }

      this.inWarpMode = true; state.inWarpMode = true;
      this.warpSpellIndex = spellIndex; state.warpSpellIndex = spellIndex;
      this.warpHeldSigil = null; state.warpHeldSigil = null;
      this.warpRotation = 0; state.warpRotation = 0;
      this.castStartTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      state.warpCastStartTime = this.castStartTime;
      state.isMaterialSelected = false;

      // Position sigil cursor over first locked or dormant sigil if not already positioned
      if (!state.sigilCursorVertex) {
        const firstLocked = state.activeSigils ? state.activeSigils.find(s => state.activeSigilIds && state.activeSigilIds.has(s.id)) : null;
        let initialSigil = firstLocked;
        if (!initialSigil && state.allCandidates) {
          initialSigil = state.allCandidates.find(c => (state.dormantSigilIds && state.dormantSigilIds.has(c.id)) || (!state.activeSigilIds || !state.activeSigilIds.has(c.id)));
        }
        if (initialSigil && global.HexMath) {
          const v = global.HexMath.findVertexForTiles(initialSigil.tiles);
          if (v) state.sigilCursorVertex = v;
        }
      }

      if (global.UISidebars) {
        if (global.UISidebars.finishRotationInstantly) global.UISidebars.finishRotationInstantly();
        global.UISidebars.navigateTo('warp'); global.UISidebars.syncNavState();
        global.UISidebars.showToast('🌌 WARP: Aim cursor over a sigil and select it.');
      }
      return true;
    }

    /**
     * Contextual primary action:
     * - If not holding sigil: pick up sigil under cursor.
     * - If holding sigil: place held sigil at vacant cursor vertex.
     */
    triggerAction() {
      const state = global.GameState;
      if (!state || !this.inWarpMode) return false;
      return !this.warpHeldSigil ? this.pickUpSigil() : this.placeSigil();
    }

    /**
     * Picks up the locked or dormant sigil under cursor (auto-locking if dormant),
     * removing its tiles from board and storing in held state.
     */
    pickUpSigil() {
      const state = global.GameState;
      if (!state || !this.inWarpMode || this.warpHeldSigil || this.isTransitioning) return false;

      let targetSigil = state.getTargetableSigilAtCursor ? state.getTargetableSigilAtCursor() : (state.getActiveSigilAtCursor ? state.getActiveSigilAtCursor() : null);
      if (!targetSigil) {
        global.AudioSynth?.playCancel?.();
        global.UISidebars?.showToast?.('⚠️ No Sigil under cursor to pick up!');
        return false;
      }

      const prevActiveSigilIds = new Set(state.activeSigilIds || []);
      const prevDormantSigilIds = new Set(global.SigilResolver?.dormantSigilIds || []);
      const prevWildSelections = global.SigilResolver?.savedWildSelections
        ? new Map(Array.from(global.SigilResolver.savedWildSelections.entries()).map(([k, v]) => [k, { ...v }]))
        : null;

      // Auto-lock dormant sigil if selected
      const isDormant = (state.dormantSigilIds && state.dormantSigilIds.has(targetSigil.id)) ||
        (state.allCandidates && (!state.activeSigilIds || !state.activeSigilIds.has(targetSigil.id)));
      if (isDormant) {
        if (global.SigilResolver && global.SigilResolver.placeDormantSigil) {
          global.SigilResolver.placeDormantSigil(targetSigil.id, state.board);
        } else {
          state.dormantSigilIds?.delete(targetSigil.id);
          state.activeSigilIds?.add(targetSigil.id);
        }
      }

      const vTiles = global.HexMath.getVertexTiles(state.sigilCursorVertex);
      const components = vTiles.map(tk => {
        const t = state.board.get(tk);
        if (!t) return { color: null, key: tk };
        const bStyle = this.getTileBezelStyle(t, targetSigil.element);
        return {
          key: tk, color: t.color, bezelBg: bStyle.bg, bezelStroke: bStyle.stroke, bezelColor: bStyle.stroke,
          phased: !!t.phased, phaseOwner: t.phaseOwner || null, locked: !!t.locked, lockOwner: t.lockOwner || null,
          burned: !!t.burned, burnOwner: t.burnOwner || null, woven: !!t.woven, weaveOwner: t.weaveOwner || null,
          underneath: t.underneath ? { ...t.underneath } : null, plagueId: t.plagueId || null
        };
      });

      const held = {
        id: targetSigil.id, formula: targetSigil.formula, element: targetSigil.element, spell: targetSigil.spell,
        originalVertex: { ...state.sigilCursorVertex }, originalTiles: components.map(c => ({ ...c })),
        components, colors: components.map(c => c.color),
        prevActiveSigilIds, prevDormantSigilIds, prevWildSelections
      };

      const coords = vTiles.map(tk => {
        const [q, r] = tk.split(',').map(Number);
        const bStyle = this.getTileBezelStyle(state.board.get(tk), targetSigil.element);
        return { q, r, bezelBg: bStyle.bg, bezelStroke: bStyle.stroke, bezelColor: bStyle.stroke };
      });

      const finalizePickup = () => {
        this.isPickingUp = false; this.pickingUpSigilId = null; this.pickingUpTiles = null;
        this.pickupProgress = null;
        this.warpHeldSigil = held; state.warpHeldSigil = held;
        this.warpRotation = 0; state.warpRotation = 0;
        targetSigil.tiles.forEach(tk => {
          const tile = state.board.get(tk);
          if (!tile) return;
          if (tile.underneath) this._restoreTile(tile, tile.underneath, tk, state);
          else this._restoreTile(tile, null, tk, state);
        });
        state.activeSigilIds.delete(targetSigil.id);
        if (global.SigilEngine) {
          state.allCandidates = global.SigilEngine.findCandidates(state.board);
          state.overlapsMap = global.SigilEngine.computeOverlaps(state.allCandidates);
        }
        state.syncBoardSigilTiles();
        this.isTransitioning = false;
        global.AudioSynth?.playClick?.();
        global.UISidebars?.showToast?.(`✨ Picked up ${targetSigil.spell}! Move to a vacant spot.`);
        global.UISidebars?.syncNavState?.();
        global.BoardRenderer?.render?.();
      };

      this.isTransitioning = true;
      if (global.BoardRippleRenderer?.playMaterialPickup) {
        this.isPickingUp = true;
        this.pickingUpSigilId = targetSigil.id;
        this.pickingUpTiles = vTiles.slice();
        this.pickupProgress = 0.0;
        const h3Sec = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);
        global.BoardRippleRenderer.playMaterialPickup(coords, finalizePickup, h3Sec);
      } else {
        finalizePickup();
      }
      return true;
    }

    _restoreTile(tile, snap, key, state) {
      if (!tile) return;
      tile.color = snap ? snap.color : null;
      tile.sigilId = snap ? (snap.sigilId || null) : null;
      tile.phased = !!snap?.phased; tile.phaseOwner = snap?.phaseOwner || null;
      tile.locked = !!snap?.locked; tile.lockOwner = snap?.lockOwner || null;
      tile.burned = !!snap?.burned; tile.burnOwner = snap?.burnOwner || null;
      tile.woven = !!snap?.woven; tile.weaveOwner = snap?.weaveOwner || null;
      tile.underneath = snap?.underneath ? { ...snap.underneath } : null;
      tile.plagueId = snap?.plagueId || null;
      if (tile.locked) state?.lockedTiles?.add(key); else state?.lockedTiles?.delete(key);
    }
  }

  const spellWarpInstance = new SpellWarpClass();
  global.SpellWarpClass = SpellWarpClass;
  global.SpellWarp = spellWarpInstance;
})(window);

(function (global) {
  'use strict';

  const SpellWarpClass = global.SpellWarpClass;
  if (!SpellWarpClass) return;

  const proto = SpellWarpClass.prototype;

  /**
   * Checks if held sigil can be placed at vertex v with rotation rot by enchantment rules.
   */
  proto.canPlaceSigilAt = function (v, rot = 0) {
    const state = global.GameState;
    if (!state || !v || !global.HexMath || !state.board) return false;
    const held = this.warpHeldSigil;
    if (!held) return false;
    const comps = held.components || held.colors.map(c => ({ color: c }));
    const tiles = global.HexMath.getVertexTiles(v);
    const bRad = state.boardRadius || 6;

    for (let i = 0; i < 3; i++) {
      const tk = tiles[i];
      const [q, r] = tk.split(',').map(Number);
      if (global.HexMath.hexDistance(q, r) > bRad) return false;
      const tile = state.board.get(tk);
      if (!tile) return false;

      const comp = comps[(i + rot) % 3];
      if (!comp) return false;

      if (comp.burned) {
        if (tile.burned) return false;
      } else if (comp.phased) {
        if (tile.phased) return false;
      } else {
        if (tile.color !== null || tile.burned) return false;
      }
    }
    return true;
  };

  /**
   * Places held sigil onto board at vacant sigil cursor vertex.
   */
  proto.placeSigil = function () {
    const state = global.GameState;
    if (!state || !this.inWarpMode || !this.warpHeldSigil || this.isTransitioning) return false;

    if (!this.canPlaceSigilAt(state.sigilCursorVertex, this.warpRotation)) {
      global.AudioSynth?.playCancel?.();
      global.UISidebars?.showToast?.('⚠️ Target location is invalid for this Sigils enchantments!');
      return false;
    }

    const held = this.warpHeldSigil;
    const rot = this.warpRotation || 0;
    const targetTiles = global.HexMath.getVertexTiles(state.sigilCursorVertex);
    const targetSnapshots = [];
    const prePlaceActiveSigilIds = new Set(state.activeSigilIds || []);
    const prePlaceDormantSigilIds = new Set(global.SigilResolver?.dormantSigilIds || []);
    let hadAnnihilation = false;
    const comps = held.components;

    targetTiles.forEach((tk, idx) => {
      const tile = state.board.get(tk);
      if (!tile) return;
      const comp = comps ? comps[(idx + rot) % 3] : { color: held.colors[(idx + rot) % 3] };

      targetSnapshots.push({
        key: tk, color: tile.color, sigilId: tile.sigilId || null,
        phased: !!tile.phased, phaseOwner: tile.phaseOwner || null, locked: !!tile.locked, lockOwner: tile.lockOwner || null,
        burned: !!tile.burned, burnOwner: tile.burnOwner || null, woven: !!tile.woven, weaveOwner: tile.weaveOwner || null,
        underneath: tile.underneath ? { ...tile.underneath } : null, plagueId: tile.plagueId || null
      });

      // 1. Mutual Annihilation (Burn vs Phase)
      if ((comp.burned && tile.phased) || (comp.phased && tile.burned)) {
        this._restoreTile(tile, null, tk, state);
        hadAnnihilation = true;
        return;
      }

      // 2. Placing Burn or Phase over existing component / disease
      if ((comp.burned || comp.phased) && (tile.color !== null || tile.locked)) {
        const pId = tile.plagueId || (tile.color === 'disease' && global.ComponentDisease?.shapes
          ? Array.from(global.ComponentDisease.shapes.values()).find(s => s.components.some(c => c.key === tk))?.id : null);
        tile.underneath = { color: tile.color, sigilId: tile.sigilId || null, locked: !!tile.locked, lockOwner: tile.lockOwner || null, plagueId: pId || null };
        tile.color = comp.color;
        tile.burned = !!comp.burned; tile.burnOwner = comp.burned ? (comp.burnOwner || state.currentPlayerId || 1) : null;
        tile.phased = !!comp.phased; tile.phaseOwner = comp.phased ? (comp.phaseOwner || state.currentPlayerId || 1) : null;
        tile.locked = false; tile.lockOwner = null; tile.woven = false; tile.weaveOwner = null;
        if (tile.color !== 'disease') tile.plagueId = null;
        state.lockedTiles?.delete(tk);
        return;
      }

      // 3. Standard / vacant placement (do not carry stale underneath metadata from the source tiles)
      this._restoreTile(tile, { ...comp, underneath: null, sigilId: null }, tk, state);
    });

    const triKeys = targetTiles.slice().sort();
    const newSigilId = 'sigil_' + triKeys.join('|');
    if (!hadAnnihilation) state.activeSigilIds.add(newSigilId);

    const placeOpts = !hadAnnihilation ? { prioritizeIds: [newSigilId] } : {};
    if (global.SigilResolver) {
      if (state.placedThisTurn) global.SigilResolver.restoreSigilStageIfPlaced(state.board, placeOpts);
      else { global.SigilResolver.evaluateSigils(state.board); global.SigilResolver.resolveInitialSigils(state.board, placeOpts); }
      state.selectedSigilId = null;
    } else if (global.SigilEngine) {
      state.allCandidates = global.SigilEngine.findCandidates(state.board);
      state.overlapsMap = global.SigilEngine.computeOverlaps(state.allCandidates);
      state.syncBoardSigilTiles();
    }

    let consumedSpell = null;
    const sIdx = this.warpSpellIndex;
    if (sIdx !== null && sIdx < state.spellbook.length) {
      consumedSpell = { ...state.spellbook[sIdx] };
      state.spellbook.splice(sIdx, 1);
    }

    if (consumedSpell && global.UndoManager) {
      global.UndoManager.recordSpellCast({
        type: 'warp', name: consumedSpell.name || this.fullName,
        spell: consumedSpell, spellIndex: sIdx, originalSigilId: held.id,
        originalTiles: held.originalTiles ? held.originalTiles.slice() : [],
        targetTiles: targetTiles.slice(), targetSnapshots, newSigilId,
        previousActiveSigilIds: held.prevActiveSigilIds ? new Set(held.prevActiveSigilIds) : prePlaceActiveSigilIds,
        previousDormantSigilIds: held.prevDormantSigilIds ? new Set(held.prevDormantSigilIds) : prePlaceDormantSigilIds,
        prePlaceActiveSigilIds, prePlaceDormantSigilIds,
        heldSigil: { ...held }, rotation: rot, targetVertex: { ...state.sigilCursorVertex }
      });
    }

    const coords = targetTiles.map((tk, idx) => {
      const [q, r] = tk.split(',').map(Number);
      const comp = comps ? comps[(idx + rot) % 3] : null;
      const bBg = comp?.bezelBg || comp?.bezelColor || this.getTileBezelColor(comp, held.element);
      const bStroke = comp?.bezelStroke || comp?.bezelColor || this.getTileBezelColor(comp, held.element);
      return { q, r, bezelBg: bBg, bezelStroke: bStroke, bezelColor: bStroke };
    });

    this.warpHeldSigil = null; state.warpHeldSigil = null;
    this.isTransitioning = true;
    this.isPlacing = true;
    this.placingSigilId = newSigilId;
    this.placementTargetTiles = targetTiles.slice();
    this.placementProgress = 0.0;

    const finalizePlacement = () => {
      this.isTransitioning = false; this.isPlacing = false;
      this.placingSigilId = null; this.placementTargetTiles = null; this.placementProgress = null;
      global.AudioSynth?.playReward?.('warp');
      if (global.UISidebars) {
        global.UISidebars.showToast(`🌌 WARP COMPLETE: ${held.spell} relocated!`);
        global.UISidebars.resetToFace('materials', 'backward');
        global.UISidebars.renderTrayUI(); global.UISidebars.renderSpellbookUI();
        global.UISidebars.syncNavState(); global.UISidebars.updateTelemetry();
      }
      this.inWarpMode = false; state.inWarpMode = false;
      this.warpSpellIndex = null; state.warpSpellIndex = null;
      this.warpRotation = 0; this.castStartTime = null; state.warpCastStartTime = null;
      if (!state.placedThisTurn) state.isMaterialSelected = true;
      global.UISidebarDeck?.openSpellbookColumn(true);
      global.BoardRenderer?.render?.();
    };

    if (global.BoardRippleRenderer?.playMaterialPlacement) {
      global.BoardRippleRenderer.playMaterialPlacement(coords, '#06b6d4', finalizePlacement, global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768));
    } else {
      if (global.BoardRippleRenderer?.triggerPlacementRipple) global.BoardRippleRenderer.triggerPlacementRipple(coords, '#06b6d4');
      finalizePlacement();
    }
    return true;
  };

  /**
   * Restores held sigil back to its original tiles and returns to sigil selection stage.
   */
  proto.unpickSigil = function () {
    const state = global.GameState;
    if (!state || !this.inWarpMode || !this.warpHeldSigil || this.isTransitioning) return false;
    const held = this.warpHeldSigil;
    (held.originalTiles || []).forEach(snap => this._restoreTile(state.board.get(snap.key), snap, snap.key, state));
    if (held.prevActiveSigilIds) state.activeSigilIds = new Set(held.prevActiveSigilIds);
    else state.activeSigilIds.add(held.id);
    if (global.SigilResolver) {
      if (held.prevDormantSigilIds) global.SigilResolver.dormantSigilIds = new Set(held.prevDormantSigilIds);
      if (held.prevWildSelections) {
        global.SigilResolver.savedWildSelections = new Map(
          Array.from(held.prevWildSelections.entries()).map(([k, v]) => [k, { ...v }])
        );
      }
      const unpickOpts = { animate: false, prioritizeIds: held.id ? [held.id] : undefined };
      if (state.placedThisTurn) global.SigilResolver.restoreSigilStageIfPlaced(state.board, unpickOpts);
      else { global.SigilResolver.evaluateSigils(state.board); global.SigilResolver.resolveInitialSigils(state.board, unpickOpts); }
    } else if (global.SigilEngine) {
      state.allCandidates = global.SigilEngine.findCandidates(state.board);
      state.overlapsMap = global.SigilEngine.computeOverlaps(state.allCandidates);
      state.syncBoardSigilTiles();
    }
    this.warpHeldSigil = null; state.warpHeldSigil = null;
    this.warpRotation = 0; state.warpRotation = 0;
    if (global.AudioSynth) global.AudioSynth.playClick();
    if (global.UISidebars) {
      global.UISidebars.showToast('Sigil returned. Aim cursor over a sigil and select it.');
      global.UISidebars.syncNavState();
    }
    if (global.BoardRenderer) global.BoardRenderer.render();
    return true;
  };

  /**
   * Multi-stage undo: returns held sigil if held, else cancels Teleport.
   */
  proto.handleUndo = function () {
    if (this.warpHeldSigil) return this.unpickSigil();
    return this.cancel();
  };

  /**
   * Cancels Teleport mode, restoring any held sigil and returning to spellbook or Charge.
   */
  proto.cancel = function () {
    const state = global.GameState;
    if (!state || !this.inWarpMode || this.isTransitioning) return false;
    if (this.warpHeldSigil) this.unpickSigil();
    this.inWarpMode = false; state.inWarpMode = false;
    this.warpHeldSigil = null; state.warpHeldSigil = null;
    this.warpSpellIndex = null; this.warpRotation = 0; state.warpRotation = 0;
    this.castStartTime = null; state.warpCastStartTime = null;
    this.isPickingUp = false; this.pickingUpSigilId = null; this.pickingUpTiles = null; this.pickupProgress = null;
    this.isPlacing = false; this.placingSigilId = null; this.placementProgress = null; this.placementTargetTiles = null;
    if (!state.placedThisTurn) state.isMaterialSelected = true;
    global.AudioSynth?.playClick?.();
    if (global.UISidebars) {
      global.UISidebars.showToast('Warp Cancelled: Spell Preserved');
      global.UISidebars.syncNavState(); global.UISidebars.updateTelemetry();
    }
    global.UISidebarDeck?.openSpellbookColumn(false);
    global.BoardRenderer?.render?.();
    return true;
  };

  /**
   * Rotates held sigil orientation (0, 1, 2)
   * @param {'cw'|'ccw'} dir
   */
  proto.rotate = function (dir) {
    if (!this.warpHeldSigil || this.isTransitioning) return false;
    const state = global.GameState;
    if (dir === 'cw') {
      this.warpRotation = (this.warpRotation + 1) % 3;
    } else {
      this.warpRotation = (this.warpRotation + 2) % 3;
    }
    if (state) state.warpRotation = this.warpRotation;
    if (global.AudioSynth) global.AudioSynth.playRotate();
    if (global.BoardRenderer) {
      global.BoardRenderer.render();
    }
    return true;
  };

  /**
   * Undoes a previously cast Dark Teleport from current round.
   * @param {Object} entry - Spell undo entry
   * @returns {boolean}
   */
  proto.undo = function (entry) {
    const state = global.GameState;
    if (!state || !entry) return false;

    if (entry.targetSnapshots) {
      entry.targetSnapshots.forEach(snap => this._restoreTile(state.board.get(snap.key), snap, snap.key, state));
    } else if (entry.targetTiles) {
      entry.targetTiles.forEach(tk => this._restoreTile(state.board.get(tk), null, tk, state));
    }
    if (entry.newSigilId) state.activeSigilIds.delete(entry.newSigilId);

    const insertIdx = Math.min(entry.spellIndex ?? 0, state.spellbook.length);
    if (entry.spell) state.spellbook.splice(insertIdx, 0, entry.spell);

    let undoPrioritizeIds;
    if (entry.heldSigil) {
      if (entry.prePlaceActiveSigilIds) state.activeSigilIds = new Set(entry.prePlaceActiveSigilIds);
      if (entry.prePlaceDormantSigilIds && global.SigilResolver) {
        global.SigilResolver.dormantSigilIds = new Set(entry.prePlaceDormantSigilIds);
      }
      this.inWarpMode = true; state.inWarpMode = true;
      this.warpSpellIndex = insertIdx; state.warpSpellIndex = insertIdx;
      this.warpHeldSigil = { ...entry.heldSigil }; state.warpHeldSigil = this.warpHeldSigil;
      this.warpRotation = entry.rotation || 0; state.warpRotation = this.warpRotation;
      if (entry.targetVertex) state.sigilCursorVertex = { ...entry.targetVertex };
      state.isMaterialSelected = false;
      global.UISidebarDeck?.closeSpellbookColumn();
    } else {
      if (entry.originalTiles) entry.originalTiles.forEach(snap => this._restoreTile(state.board.get(snap.key), snap, snap.key, state));
      if (entry.previousActiveSigilIds) state.activeSigilIds = new Set(entry.previousActiveSigilIds);
      else if (entry.originalSigilId) state.activeSigilIds.add(entry.originalSigilId);
      if (entry.previousDormantSigilIds && global.SigilResolver) {
        global.SigilResolver.dormantSigilIds = new Set(entry.previousDormantSigilIds);
      }
      if (entry.originalSigilId) undoPrioritizeIds = [entry.originalSigilId];
    }

    if (global.SigilResolver) {
      const undoOpts = { animate: false, prioritizeIds: undoPrioritizeIds };
      if (state.placedThisTurn) global.SigilResolver.restoreSigilStageIfPlaced(state.board, undoOpts);
      else { global.SigilResolver.evaluateSigils(state.board); global.SigilResolver.resolveInitialSigils(state.board, undoOpts); }
    } else if (global.SigilEngine) {
      state.allCandidates = global.SigilEngine.findCandidates(state.board);
      state.overlapsMap = global.SigilEngine.computeOverlaps(state.allCandidates);
      state.syncBoardSigilTiles();
    }
    global.BoardRenderer?.render?.();
    global.AudioSynth?.playClick?.();
    if (global.UISidebars) {
      global.UISidebars.showToast('↶ Warp unconfirmed: Sigil returned to cursor.');
      global.UISidebars.renderTrayUI(); global.UISidebars.renderSpellbookUI();
      global.UISidebars.updateTelemetry(); global.UISidebars.syncNavState();
    }
    return true;
  };

  proto.renderFace = function () {
    // Native Canvas 2D scene graph handles visual feedback
  };

  global.ROLL_CALL?.set?.('Spell_Warp', global.SpellWarp);
})(window);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Spell_Warp', global.SpellWarp);
})(typeof window !== 'undefined' ? window : this);
