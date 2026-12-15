/**
 * @fileoverview Sigilverse/cells/spells/Spell_Form.js - Heat Form / Manifest Spell (RRB)
 * @description Consolidated Heat Form spell (zone cursor, Ring-2 Weave checks, slot staging/recalling, mutual annihilation, finalize & undo).
 */

(function(global) {
  'use strict';

  class SpellFormClass {
    constructor() {
      this.formula = 'RRB'; this.element = 'Heat'; this.name = 'Form'; this.fullName = 'Heat Form';
      this.inFormMode = false; this.formSpellIndex = null; this.stage = 'zone'; this.zoneCursor = { q: 0, r: 0 };
      this.isPlaced = false; this.placedCenter = null; this.flowerTiles = []; this.allowedTiles = new Set();
      this.componentCursor = { q: 0, r: 0 }; this.stagedPlacements = new Map(); this.actionHistory = [];
      this.originalBagBackup = []; this.isFinalizing = false;
    }

    isZoneValidAt(q, r) {
      const state = global.GameState;
      return !!(state?.board && state.board.has(`${q},${r}`));
    }

    _restoreTile(t, tk, s, state) {
      if (!t) return;
      if (s) {
        t.color = s.color; t.sigilId = s.sigilId || null; t.burned = s.burned; t.burnOwner = s.burnOwner; t.phased = s.phased; t.phaseOwner = s.phaseOwner;
        t.woven = s.woven; t.weaveOwner = s.weaveOwner; t.locked = s.locked; t.lockOwner = s.lockOwner; t.underneath = s.underneath || null; t.plagueId = s.plagueId || null;
        if (t.locked) state?.lockedTiles?.add(tk); else state?.lockedTiles?.delete(tk);
      } else {
        t.color = null; t.sigilId = null; t.burned = false; t.burnOwner = null; t.phased = false; t.phaseOwner = null; t.woven = false; t.weaveOwner = null;
        t.locked = false; t.lockOwner = null; t.underneath = null; t.plagueId = null; state?.lockedTiles?.delete(tk);
      }
    }

    start(spellIndex) {
      const state = global.GameState;
      if (!state || state.gameOver || state.inSpellOverflow) return false;

      const hasComponents = state.componentsBag && state.componentsBag.some(c => c && (typeof c === 'object' ? (c.color || c.burned || c.phased || c.woven || c.locked) : c));
      if (!hasComponents) {
        global.UISidebars?.showToast?.('⚠️ Inventory is empty! Extract components with Store first.');
        return false;
      }

      this.inFormMode = true; state.inFormMode = true;
      this.formSpellIndex = spellIndex; state.formSpellIndex = spellIndex;
      this.stage = 'zone'; this.zoneCursor = { q: 0, r: 0 };
      this.isPlaced = false; this.placedCenter = null;
      this.flowerTiles = []; this.allowedTiles = new Set(); this.stagedPlacements.clear(); this.actionHistory = [];
      this.originalBagBackup = state.componentsBag ? state.componentsBag.map(c => (typeof c === 'object' && c) ? { ...c } : c) : [];
      this.isFinalizing = false; state.isMaterialSelected = false;
      global.BoardCursorRenderer?.startFlowerIn?.(false);

      if (global.UISidebars) {
        if (global.UISidebars.finishRotationInstantly) global.UISidebars.finishRotationInstantly();
        global.UISidebars.navigateTo('form'); global.UISidebars.syncNavState();
        global.UISidebars.showToast('🔥 HEAT FORM: Position 7-tile flower with WASD, then press SPACE to place!');
      }
      return true;
    }

    _step(pos, dir, state) {
      let { q, r } = pos;
      if (dir === 'left') { q -= 1; r += 1; } else if (dir === 'right') { q += 1; r -= 1; }
      else if (dir === 'up') { if (state.upDownAxisState === 0) r += 1; else q += 1; state.upDownAxisState = 1 - state.upDownAxisState; }
      else if (dir === 'down') { if (state.upDownAxisState === 0) q -= 1; else r -= 1; state.upDownAxisState = 1 - state.upDownAxisState; }
      return { q, r };
    }

    hasWeaveInBag(state) {
      const bag = state?.componentsBag || [];
      return bag.some((c, idx) => !this.stagedPlacements.has(idx) && c && (c.woven || c.enchantment === 'weave'));
    }

    isCursorInRing2() {
      if (!this.inFormMode || this.stage !== 'component' || !this.placedCenter) return false;
      const dist = global.HexMath ? global.HexMath.hexDistance(this.componentCursor.q - this.placedCenter.q, this.componentCursor.r - this.placedCenter.r) : 0;
      return dist === 2;
    }

    _isTileAllowed(q, r, state) {
      const key = `${q},${r}`;
      if (this.allowedTiles.has(key)) return true;
      if (!this.placedCenter || !state?.board?.has(key)) return false;
      const dist = global.HexMath ? global.HexMath.hexDistance(q - this.placedCenter.q, r - this.placedCenter.r) : 99;
      return dist === 2 && this.hasWeaveInBag(state);
    }

    moveDirection(dir) {
      const state = global.GameState;
      if (!state || !this.inFormMode) return false;

      if (this.stage === 'zone') {
        const next = this._step(this.zoneCursor, dir, state);
        if (global.HexMath && global.HexMath.hexDistance(next.q, next.r) <= (state.boardRadius || 6) + 1) {
          this.zoneCursor = next;
          global.AudioSynth?.playClick?.(); global.UISidebars?.syncNavState?.();
          return true;
        }
        return false;
      }

      const next = this._step(this.componentCursor, dir, state);
      if (this._isTileAllowed(next.q, next.r, state)) {
        this.componentCursor = next;
        global.AudioSynth?.playClick?.(); global.UISidebars?.syncNavState?.();
        global.UICardsDeck?.syncComponentsColumn?.();
        return true;
      }
      if (dir === 'up' || dir === 'down') {
        let altQ = this.componentCursor.q, altR = this.componentCursor.r;
        if (dir === 'up') { if (state.upDownAxisState === 0) altQ += 1; else altR += 1; }
        else { if (state.upDownAxisState === 0) altR -= 1; else altQ -= 1; }
        if (this._isTileAllowed(altQ, altR, state)) {
          this.componentCursor = { q: altQ, r: altR };
          global.AudioSynth?.playClick?.(); global.UISidebars?.syncNavState?.(); global.UICardsDeck?.syncComponentsColumn?.();
          return true;
        }
      }
      return false;
    }

    triggerAction() {
      return this.stage === 'zone' ? this.placeZone() : this.triggerComponentAction();
    }

    placeZone() {
      const state = global.GameState;
      if (!state || !this.inFormMode || this.stage !== 'zone') return false;
      if (!this.isZoneValidAt(this.zoneCursor.q, this.zoneCursor.r)) {
        global.AudioSynth?.playCancel?.(); global.UISidebars?.showToast?.('⚠️ Center of Heat Form Zone must be on the board!');
        return false;
      }
      this.isPlaced = true; this.placedCenter = { ...this.zoneCursor };
      this.flowerTiles = global.HexMath ? global.HexMath.getFlowerTiles(this.placedCenter.q, this.placedCenter.r) : [];
      this.allowedTiles = new Set(this.flowerTiles.filter(tk => state.board.has(tk)));
      this.stagedPlacements.clear(); this.stage = 'component'; this.componentCursor = { ...this.placedCenter };
      global.AudioSynth?.playPlace?.();
      global.UISidebars?.syncNavState?.();
      global.UISidebars?.showToast?.('🔥 7-Tile Zone Placed! Select component slots to place, then press ENTER to finalize.');
      global.UISidebarDeck?.openComponentsColumn?.();
      return true;
    }

    selectSigil() { return this.placeZone(); }

    canPlaceAtCursor(state = global.GameState) {
      if (!state || !this.inFormMode || this.stage !== 'component') return false;
      const cKey = `${this.componentCursor.q},${this.componentCursor.r}`;
      if (!this.allowedTiles.has(cKey) && !this._isTileAllowed(this.componentCursor.q, this.componentCursor.r, state)) return false;
      for (const [_, data] of this.stagedPlacements.entries()) { if (data.placedKey === cKey) return true; }
      const tile = state.board?.get(cKey);
      if (!tile) return false;
      const isVacant = !tile.color && !tile.burned && !tile.phased && !tile.woven && !tile.locked, isRing2 = this.isCursorInRing2();
      return (state.componentsBag || []).some((rawComp, i) => {
        if (this.stagedPlacements.has(i) || !rawComp) return false;
        if (isRing2 && !(typeof rawComp === 'object' && (rawComp.woven || rawComp.enchantment === 'weave'))) return false;
        const isBurn = typeof rawComp === 'object' && (rawComp.burned || rawComp.enchantment === 'burn');
        const isPhase = typeof rawComp === 'object' && (rawComp.phased || rawComp.enchantment === 'phase');
        return isVacant || (isBurn && !tile.burned) || (isPhase && !tile.phased);
      });
    }

    triggerComponentAction() {
      const state = global.GameState;
      if (!state || !this.inFormMode || this.stage !== 'component') return false;

      const cursorKey = `${this.componentCursor.q},${this.componentCursor.r}`;
      if (!this.allowedTiles.has(cursorKey) && !this._isTileAllowed(this.componentCursor.q, this.componentCursor.r, state)) {
        global.AudioSynth?.playCancel?.();
        global.UISidebars?.showToast?.('⚠️ Target tile is outside the flower zone!');
        return false;
      }

      for (const [sIdx, data] of this.stagedPlacements.entries()) {
        if (data.placedKey === cursorKey) return this.handleSlotClick(sIdx);
      }

      const tile = state.board.get(cursorKey);
      if (!tile) {
        global.AudioSynth?.playCancel?.();
        return false;
      }

      const isRing2 = this.isCursorInRing2();
      const isVacant = !tile.color && !tile.burned && !tile.phased && !tile.woven && !tile.locked;
      const bag = state.componentsBag || [];
      for (let i = 0; i < bag.length; i++) {
        if (this.stagedPlacements.has(i)) continue;
        const rawComp = bag[i];
        if (!rawComp) continue;
        const isWeave = typeof rawComp === 'object' && (rawComp.woven || rawComp.enchantment === 'weave');
        if (isRing2 && !isWeave) continue;
        const isBurn = typeof rawComp === 'object' && (rawComp.burned || rawComp.enchantment === 'burn');
        const isPhase = typeof rawComp === 'object' && (rawComp.phased || rawComp.enchantment === 'phase');
        if (isVacant) return this.handleSlotClick(i);
        if (isBurn || isPhase) {
          if (isPhase && tile.phased) continue;
          if (isBurn && tile.burned) continue;
          return this.handleSlotClick(i);
        }
      }

      global.AudioSynth?.playCancel?.();
      const msg = !isVacant ? '⚠️ Tile is occupied! Only Burn or Phase can place on top.' : (isRing2 ? '⚠️ Second ring only accepts Weave components!' : '⚠️ All bag components have already been placed!');
      global.UISidebars?.showToast?.(msg);
      return false;
    }
  }

  const spellFormInstance = new SpellFormClass();
  global.SpellFormClass = SpellFormClass;
  global.SpellForm = spellFormInstance;
})(window);

(function(global) {
  'use strict';

  const SpellFormClass = global.SpellFormClass;
  if (!SpellFormClass) return;

  const proto = SpellFormClass.prototype;

  proto.handleSlotClick = function(slotIndex) {
    const state = global.GameState;
    if (!state || !this.inFormMode || this.stage !== 'component') return false;

    const bag = state.componentsBag || [];

    // If slot is already placed, unstage/recall it
    if (this.stagedPlacements.has(slotIndex)) {
      const staged = this.stagedPlacements.get(slotIndex);
      this._restoreTile(state.board?.get(staged.placedKey), staged.placedKey, staged.prevTileState, state);
      bag[slotIndex] = staged.item;
      state.componentsBag = bag;
      this.stagedPlacements.delete(slotIndex);
      if (this.actionHistory) {
        const aIdx = this.actionHistory.findIndex(a => a.slotIndex === slotIndex);
        if (aIdx !== -1) this.actionHistory.splice(aIdx, 1);
      }
      global.AudioSynth?.playClick?.();
      global.UISidebars?.showToast?.(`Recalled component back to Slot ${slotIndex + 1}.`);
      global.UICardsDeck?.syncComponentsColumn?.();
      global.NativeStatPod?.setComponents?.(bag);
      global.BoardRenderer?.render?.(); state.syncUI?.();
      return true;
    }

    const rawComp = (slotIndex < bag.length) ? bag[slotIndex] : null;
    if (!rawComp) {
      global.AudioSynth?.playCancel?.();
      return false;
    }

    const isEnchanted = typeof rawComp === 'object' && rawComp && (rawComp.burned || rawComp.phased || rawComp.woven || rawComp.locked);
    const compColor = (typeof rawComp === 'object' && rawComp) ? (rawComp.color || null) : rawComp;
    if (!compColor && !isEnchanted) {
      global.AudioSynth?.playCancel?.();
      return false;
    }

    const cursorKey = `${this.componentCursor.q},${this.componentCursor.r}`;
    if (!this.allowedTiles.has(cursorKey) && !this._isTileAllowed(this.componentCursor.q, this.componentCursor.r, state)) {
      global.AudioSynth?.playCancel?.();
      global.UISidebars?.showToast?.('⚠️ Target tile is outside the flower zone!');
      return false;
    }

    const isRing2 = this.isCursorInRing2();
    const isWeave = typeof rawComp === 'object' && rawComp && (rawComp.woven || rawComp.enchantment === 'weave');
    if (isRing2 && !isWeave) {
      global.AudioSynth?.playCancel?.();
      global.UISidebars?.showToast?.('⚠️ Second ring only accepts Weave components!');
      return false;
    }

    const tile = state.board?.get(cursorKey);
    if (!tile) {
      global.AudioSynth?.playCancel?.();
      return false;
    }

    const isVacant = !tile.color && !tile.burned && !tile.phased && !tile.woven && !tile.locked;
    const isBurn = !!(rawComp.burned || rawComp.enchantment === 'burn');
    const isPhase = !!(rawComp.phased || rawComp.enchantment === 'phase');
    const canPlaceOnTop = isBurn || isPhase;

    if (!isVacant && !canPlaceOnTop) {
      global.AudioSynth?.playCancel?.(); global.UISidebars?.showToast?.('⚠️ Tile is occupied! Only Burn or Phase can place on top.'); return false;
    }
    if (isPhase && tile.phased) { global.AudioSynth?.playCancel?.(); global.UISidebars?.showToast?.('⚠️ Phase cannot be placed over Phase!'); return false; }
    if (isBurn && tile.burned) { global.AudioSynth?.playCancel?.(); global.UISidebars?.showToast?.('⚠️ Burn cannot be placed over Burn!'); return false; }

    const prevTileState = {
      color: tile.color, sigilId: tile.sigilId || null, burned: !!tile.burned, burnOwner: tile.burnOwner || null,
      phased: !!tile.phased, phaseOwner: tile.phaseOwner || null, woven: !!tile.woven, weaveOwner: tile.weaveOwner || null,
      locked: !!tile.locked, lockOwner: tile.lockOwner || null, underneath: tile.underneath ? JSON.parse(JSON.stringify(tile.underneath)) : null, plagueId: tile.plagueId || null
    };

    const pId = state.currentPlayerId || 1;
    const isMutualAnnihilation = (isBurn && tile.phased) || (isPhase && tile.burned);

    if (isMutualAnnihilation) {
      tile.color = null; tile.sigilId = null; tile.phased = false; tile.phaseOwner = null;
      tile.burned = false; tile.burnOwner = null; tile.locked = false; tile.lockOwner = null;
      tile.underneath = null; tile.plagueId = null; state.lockedTiles?.delete(cursorKey);
    } else if (!isVacant) {
      const pIdFound = tile.plagueId || (tile.color === 'disease' && global.ComponentDisease?.shapes
        ? Array.from(global.ComponentDisease.shapes.values()).find(s => s.components.some(c => c.key === cursorKey))?.id : null);
      tile.underneath = { color: tile.color, sigilId: tile.sigilId || null, locked: !!tile.locked, lockOwner: tile.lockOwner || null, plagueId: pIdFound || null };
      tile.color = compColor;
      if (isBurn) { tile.burned = true; tile.burnOwner = pId; tile.phased = false; tile.phaseOwner = null; }
      else if (isPhase) { tile.phased = true; tile.phaseOwner = pId; tile.burned = false; tile.burnOwner = null; }
      if (tile.color !== 'disease') tile.plagueId = null;
    } else {
      tile.color = compColor; tile.underneath = null;
      if (isEnchanted) {
        if (isBurn) { tile.burned = true; tile.burnOwner = pId; }
        if (isPhase) { tile.phased = true; tile.phaseOwner = pId; }
        if (rawComp.woven || rawComp.enchantment === 'weave') { tile.woven = true; tile.weaveOwner = pId; }
        if (rawComp.locked || rawComp.fortified || rawComp.enchantment === 'lock' || rawComp.enchantment === 'fortify') { tile.locked = true; tile.lockOwner = pId; state.lockedTiles?.add(cursorKey); }
      }
    }

    bag[slotIndex] = null;
    state.componentsBag = bag;

    const pEntry = { item: (typeof rawComp === 'object') ? { ...rawComp } : rawComp, color: compColor, isEnchanted, placedKey: cursorKey, prevTileState, isMutualAnnihilation };
    this.stagedPlacements.set(slotIndex, pEntry);
    this.actionHistory = this.actionHistory || [];
    this.actionHistory.push({ slotIndex, toKey: cursorKey, ...pEntry });

    if (isMutualAnnihilation) {
      global.AudioSynth?.playPlace?.(); global.UISidebars?.syncNavState?.();
      global.UISidebars?.showToast?.('💥 MUTUAL ANNIHILATION: Burn and Phase annihilated each other!');
    } else {
      global.AudioSynth?.playPlace?.();
      if (global.UISidebars) {
        global.UISidebars.syncNavState();
        const label = isEnchanted
          ? (isBurn ? 'BURN TILE' : (isPhase ? 'PHASE TILE' : (rawComp.woven ? 'WEAVE TILE' : 'LOCK TILE')))
          : (compColor ? compColor.toUpperCase() : 'COMPONENT');
        global.UISidebars.showToast(`🔥 Placed ${label} onto the board!`);
      }
    }
    global.UICardsDeck?.syncComponentsColumn?.();
    global.NativeStatPod?.setComponents?.(bag);
    global.BoardRenderer?.render?.(); state.syncUI?.();
    return true;
  };

  proto.finalizeForm = function() {
    const state = global.GameState;
    if (!state || !this.inFormMode || this.isFinalizing) return false;

    if (this.stage === 'zone' || !this.isPlaced) {
      global.AudioSynth?.playCancel?.(); global.UISidebars?.showToast?.('⚠️ Position and press SPACE to place the 7-Tile Zone first!');
      return false;
    }
    if (this.stagedPlacements.size === 0) {
      global.AudioSynth?.playCancel?.(); global.UISidebars?.showToast?.('⚠️ Place at least 1 component slot before finalizing!');
      return false;
    }

    const center = this.placedCenter || this.zoneCursor;
    if (global.BoardRippleRenderer?.triggerPlacementRipple && center) {
      global.BoardRippleRenderer.triggerPlacementRipple([{ q: center.q, r: center.r }], '#eb66ff', { profile: 'material', bands: 1 });
    }
    global.BoardCursorRenderer?.startFlowerOut?.();

    this.isFinalizing = true;
    try {
      const placedSlots = Array.from(this.stagedPlacements.keys()).sort((a, b) => b - a), tilesPlaced = [];
      placedSlots.forEach(sIdx => {
        const p = this.stagedPlacements.get(sIdx);
        tilesPlaced.push({ slot: sIdx, key: p.placedKey, color: p.color, item: p.item, isEnchanted: p.isEnchanted, prevTileState: p.prevTileState });
        state.componentsBag[sIdx] = null; if (state.storeSlots) state.storeSlots.delete(sIdx);
      });
      const mIdx = this.formSpellIndex, spellData = (mIdx !== null && mIdx < state.spellbook.length) ? { ...state.spellbook[mIdx] } : { formula: 'RRB', element: 'Heat', name: 'Manifest', usableRound: state.round };
      if (mIdx !== null && mIdx < state.spellbook.length) state.spellbook.splice(mIdx, 1);
      else { const f = state.spellbook.findIndex(s => s.formula === 'RRB' || s.name === 'Manifest'); if (f !== -1) state.spellbook.splice(f, 1); }
      if (global.UndoManager) {
        global.UndoManager.recordSpellCast({
          type: 'form', name: 'Manifest', formula: 'RRB', spell: 'Manifest',
          tilesPlaced, previousBag: [...this.originalBagBackup],
          placedCenter: this.placedCenter ? { ...this.placedCenter } : { q: 0, r: 0 },
          previousActiveSigilIds: new Set(state.activeSigilIds || []),
          previousDormantSigilIds: new Set(global.SigilResolver?.dormantSigilIds || []),
          spellbookIndex: (mIdx !== null) ? mIdx : 0, spellData
        });
      }
      global.AudioSynth?.playReward?.('form');
      if (global.SigilResolver && state.board) {
        state.placedThisTurn ? global.SigilResolver.restoreSigilStageIfPlaced(state.board)
          : (global.SigilResolver.evaluateSigils(state.board), global.SigilResolver.resolveInitialSigils(state.board));
      }
      this.inFormMode = false; state.inFormMode = false; this.formSpellIndex = null; state.formSpellIndex = null;
      this.stage = 'zone'; this.isPlaced = false; this.placedCenter = null; this.flowerTiles = [];
      this.stagedPlacements.clear(); this.originalBagBackup = [];
      if (!state.placedThisTurn) state.isMaterialSelected = true;

      if (global.UISidebars) {
        global.UISidebars.showToast(`🔥 FORM FINALIZED: ${tilesPlaced.length} component(s) forged into the board!`);
        global.UISidebars.updateComponentsBar(); global.UISidebars.resetToFace('materials', 'backward');
        global.UISidebars.renderTrayUI(); global.UISidebars.renderSpellbookUI();
        global.UISidebars.syncNavState(); global.UISidebars.updateTelemetry(); global.UISidebars.updateHpBar();
      }
      global.UISidebarDeck?.openSpellbookColumn(true);
      return true;
    } finally {
      this.isFinalizing = false;
    }
  };

  proto.handleUndo = function() {
    const state = global.GameState;
    if (!state || !this.inFormMode) return false;
    if (this.actionHistory && this.actionHistory.length > 0) {
      const last = this.actionHistory.pop();
      this._restoreTile(state.board?.get(last.toKey), last.toKey, last.prevTileState, state);
      if (state.componentsBag) {
        while (state.componentsBag.length <= last.slotIndex) state.componentsBag.push(null);
        state.componentsBag[last.slotIndex] = (last.item !== undefined) ? last.item : (last.color || null);
      }
      this.stagedPlacements.delete(last.slotIndex); global.AudioSynth?.playClick?.();
      if (global.UISidebars) {
        global.UISidebars.syncNavState();
        global.UISidebars.showToast(`Recalled ${last.isEnchanted ? 'enchanted tile' : (last.color ? last.color.toUpperCase() : 'component')} back to Slot ${last.slotIndex + 1}.`);
      }
      global.UICardsDeck?.syncComponentsColumn?.(); global.NativeStatPod?.setComponents?.(state.componentsBag);
      global.BoardRenderer?.render?.(); state.syncUI?.(); return true;
    }
    if (this.stage === 'component') {
      this.stage = 'zone'; this.isPlaced = false; this.placedCenter = null; this.flowerTiles = []; this.allowedTiles = new Set();
      global.UISidebarDeck?.closeComponentsColumn?.(); global.AudioSynth?.playClick?.();
      if (global.UISidebars) { global.UISidebars.showToast('↶ Manifest zone unplaced. Move with WASD, then press SPACE to place.'); global.UISidebars.syncNavState(); }
      global.BoardRenderer?.render?.(); return true;
    }
    return this.cancel();
  };

  proto.cancel = function() {
    const state = global.GameState;
    global.BoardCursorRenderer?.startFlowerOut?.();
    if (state?.board) {
      for (const [_, data] of this.stagedPlacements.entries()) this._restoreTile(state.board.get(data.placedKey), data.placedKey, data.prevTileState, state);
    }
    if (state && this.originalBagBackup.length > 0) state.componentsBag = this.originalBagBackup.map(c => (typeof c === 'object' && c) ? { ...c } : c);
    this.inFormMode = false; if (state) { state.inFormMode = false; this.formSpellIndex = null; state.formSpellIndex = null; }
    this.stage = 'zone'; this.isPlaced = false; this.placedCenter = null; this.flowerTiles = [];
    this.stagedPlacements.clear(); this.actionHistory = []; this.originalBagBackup = []; this.isFinalizing = false;
    if (state && !state.placedThisTurn) state.isMaterialSelected = true;
    global.AudioSynth?.playClick?.();
    if (global.UISidebars) {
      global.UISidebars.showToast('Form spell cancelled.'); global.UISidebars.resetToFace('spells', 'backward');
      global.UISidebars.renderSpellbookUI(); global.UISidebars.syncNavState();
      global.UICardsDeck?.syncComponentsColumn?.(); global.NativeStatPod?.setComponents?.(state?.componentsBag);
    }
    global.UISidebarDeck?.openSpellbookColumn(false);
    return true;
  };

  proto.undo = function(entry) {
    const state = global.GameState;
    if (!state || !entry) return false;
    if (entry.tilesPlaced) { for (const t of entry.tilesPlaced) this._restoreTile(state.board.get(t.key), t.key, t.prevTileState, state); }
    if (entry.previousBag) state.componentsBag = entry.previousBag.map(c => (typeof c === 'object' && c) ? { ...c } : c);
    if (entry.previousActiveSigilIds) state.activeSigilIds = new Set(entry.previousActiveSigilIds);
    const restoredSpell = entry.spellData || { formula: 'RRB', element: 'Heat', name: 'Form', usableRound: state.round };
    const insertIdx = (entry.spellbookIndex !== undefined && entry.spellbookIndex <= state.spellbook.length) ? entry.spellbookIndex : state.spellbook.length;
    state.spellbook.splice(insertIdx, 0, restoredSpell);
    if (global.SigilResolver && state.board) {
      if (entry.previousDormantSigilIds) global.SigilResolver.dormantSigilIds = new Set(entry.previousDormantSigilIds);
      state.placedThisTurn ? global.SigilResolver.restoreSigilStageIfPlaced(state.board, { animate: false }) : (global.SigilResolver.evaluateSigils(state.board), global.SigilResolver.resolveInitialSigils(state.board, { animate: false }));
    }
    const c = entry.placedCenter || { q: 0, r: 0 };
    this.inFormMode = true; state.inFormMode = true; this.formSpellIndex = insertIdx; state.formSpellIndex = insertIdx;
    this.zoneCursor = { ...c }; this.stage = 'zone'; this.actionHistory = [];
    this.originalBagBackup = state.componentsBag ? state.componentsBag.map(x => (typeof x === 'object' && x) ? { ...x } : x) : [];
    state.isMaterialSelected = false; this.placeZone();
    if (global.UISidebars) {
      global.UISidebars.showToast('🔥 Form unconfirmed: Placed components recalled to inventory.');
      global.UISidebars.updateComponentsBar(); global.UISidebars.renderTrayUI(); global.UISidebars.renderSpellbookUI(); global.UISidebars.syncNavState(); global.UISidebars.updateHpBar();
      global.UICardsDeck?.syncComponentsColumn?.(); global.NativeStatPod?.setComponents?.(state?.componentsBag);
    }
    return true;
  };

  proto.renderFace = function() {};

})(window);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Spell_Form', global.SpellForm);
})(typeof window !== 'undefined' ? window : this);
