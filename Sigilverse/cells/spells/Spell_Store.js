/**
 * @fileoverview Sigilverse/cells/spells/Spell_Store.js - Ice Store / Ritual Spell (BBR)
 * @description Consolidated Ice Store spell (zone placement, Ring-2 Weave checks, component/enchantment extraction, finalize & undo).
 */

(function(global) {
  'use strict';

  class SpellStoreClass {
    constructor() {
      this.formula = 'BBR';
      this.element = 'Ice';
      this.name = 'Store';
      this.fullName = 'Ice Store';

      this.inStoreMode = false; this.storeSpellIndex = null; this.stage = 'zone'; this.zoneCursor = { q: 0, r: 0 };
      this.isPlaced = false; this.placedCenter = null; this.flowerTiles = []; this.allowedTiles = new Set();
      this.componentCursor = { q: 0, r: 0 }; this.stagedExtractions = new Map(); this.copiedTileKeys = new Set();
      this.originalBagBackup = []; this.originalStoreSlotsBackup = new Set(); this.originalTilesBackup = new Map();
      this.isFinalizing = false;
    }

    isZoneValidAt(q, r) {
      const state = global.GameState;
      return !!(state?.board && state.board.has(`${q},${r}`));
    }

    start(spellIndex) {
      const state = global.GameState;
      if (!state || state.gameOver || state.inSpellOverflow) return false;

      this.inStoreMode = true; state.inStoreMode = true; this.storeSpellIndex = spellIndex; state.storeSpellIndex = spellIndex;
      this.stage = 'zone'; this.zoneCursor = { q: 0, r: 0 }; this.isPlaced = false; this.placedCenter = null;
      this.flowerTiles = []; this.allowedTiles = new Set(); this.stagedExtractions.clear(); this.copiedTileKeys.clear(); this.actionHistory = [];
      if (state.newlyCopiedSlots) state.newlyCopiedSlots.clear(); else state.newlyCopiedSlots = new Set();
      this.originalBagBackup = state.componentsBag ? state.componentsBag.map(c => (typeof c === 'object' && c) ? { ...c } : c) : [];
      this.originalStoreSlotsBackup = state.storeSlots ? new Set(state.storeSlots) : new Set();
      this.originalTilesBackup.clear(); this.isFinalizing = false; state.isMaterialSelected = false;
      global.BoardCursorRenderer?.startFlowerIn?.(false);

      if (global.UISidebars) {
        if (global.UISidebars.finishRotationInstantly) global.UISidebars.finishRotationInstantly();
        global.UISidebars.navigateTo('store');
        global.UISidebars.syncNavState();
        global.UISidebars.showToast('❄️ ICE STORE: Position 7-tile flower with WASD, then press SPACE to place!');
      }
      return true;
    }

    _step(pos, dir, state) {
      let { q, r } = pos;
      if (dir === 'left') { q -= 1; r += 1; }
      else if (dir === 'right') { q += 1; r -= 1; }
      else if (dir === 'up') { if (state.upDownAxisState === 0) r += 1; else q += 1; state.upDownAxisState = 1 - state.upDownAxisState; }
      else if (dir === 'down') { if (state.upDownAxisState === 0) q -= 1; else r -= 1; state.upDownAxisState = 1 - state.upDownAxisState; }
      return { q, r };
    }

    _isTileAllowed(q, r, state) {
      const key = `${q},${r}`;
      if (this.allowedTiles.has(key)) return true;
      if (!this.placedCenter || !state?.board?.has(key)) return false;
      const dist = global.HexMath ? global.HexMath.hexDistance(q - this.placedCenter.q, r - this.placedCenter.r) : 99;
      return dist === 2 && !!state.board.get(key)?.woven;
    }

    moveDirection(dir) {
      const state = global.GameState;
      if (!state || !this.inStoreMode) return false;

      if (this.stage === 'zone') {
        const next = this._step(this.zoneCursor, dir, state);
        if (global.HexMath && global.HexMath.hexDistance(next.q, next.r) <= (state.boardRadius || 6) + 1) {
          this.zoneCursor = next;
          if (global.AudioSynth) global.AudioSynth.playClick();
          if (global.UISidebars) global.UISidebars.syncNavState();
          return true;
        }
        return false;
      }

      // Stage 'component'
      const next = this._step(this.componentCursor, dir, state);
      if (this._isTileAllowed(next.q, next.r, state)) {
        this.componentCursor = next;
        if (global.AudioSynth) global.AudioSynth.playClick();
        if (global.UISidebars) global.UISidebars.syncNavState();
        return true;
      }
      if (dir === 'up' || dir === 'down') {
        let altQ = this.componentCursor.q, altR = this.componentCursor.r;
        if (dir === 'up') { if (state.upDownAxisState === 0) altQ += 1; else altR += 1; }
        else { if (state.upDownAxisState === 0) altR -= 1; else altQ -= 1; }
        if (this._isTileAllowed(altQ, altR, state)) {
          this.componentCursor = { q: altQ, r: altR };
          if (global.AudioSynth) global.AudioSynth.playClick();
          if (global.UISidebars) global.UISidebars.syncNavState();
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
      if (!state || !this.inStoreMode || this.stage !== 'zone') return false;

      if (!this.isZoneValidAt(this.zoneCursor.q, this.zoneCursor.r)) {
        if (global.AudioSynth) global.AudioSynth.playCancel();
        if (global.UISidebars) global.UISidebars.showToast('⚠️ Center of Ice Store Zone must be on the board!');
        return false;
      }

      this.isPlaced = true;
      this.placedCenter = { ...this.zoneCursor };
      this.flowerTiles = global.HexMath ? global.HexMath.getFlowerTiles(this.placedCenter.q, this.placedCenter.r) : [];
      this.allowedTiles = new Set(this.flowerTiles.filter(tk => state.board.has(tk)));
      this.stagedExtractions.clear();

      this.originalTilesBackup.clear();
      this.flowerTiles.forEach(tk => {
        const tile = state.board.get(tk);
        this.originalTilesBackup.set(tk, tile && tile.color ? tile.color : null);
      });

      this.stage = 'component';
      this.componentCursor = { ...this.placedCenter };

      if (global.AudioSynth) global.AudioSynth.playPlace();
      if (global.UISidebars) {
        global.UISidebars.syncNavState();
        global.UISidebarDeck?.openComponentsColumn?.();
        global.UISidebars.showToast('❄️ 7-Tile Zone Placed! Move cursor over a component and click an empty or ritual slot in the deck.');
      }
      return true;
    }

    selectSigil() {
      return this.placeZone();
    }

    canPickUpAtCursor(state = global.GameState) {
      if (!state || !this.inStoreMode || this.stage !== 'component') return false;
      const cKey = `${this.componentCursor.q},${this.componentCursor.r}`;
      if (!this.allowedTiles.has(cKey) && !this._isTileAllowed(this.componentCursor.q, this.componentCursor.r, state)) return false;
      if (this.copiedTileKeys && this.copiedTileKeys.has(cKey)) return false;
      const tile = state.board?.get(cKey);
      const isEnch = !!(tile && (tile.burned || tile.phased || tile.woven || tile.locked));
      if (!tile || (!tile.color && !isEnch) || tile.color === 'disease' || tile.color === 'ether' || (!tile.phased && tile.plagueId)) return false;
      const bag = state.componentsBag || [];
      return bag.some(c => !c) || !!(state.storeSlots && state.storeSlots.size > 0);
    }

    triggerComponentAction() {
      const state = global.GameState;
      if (!state || !this.inStoreMode || this.stage !== 'component') return false;
      const bag = state.componentsBag || [];
      let targetSlot = -1;
      for (let s = 0; s < 12; s++) { if (!bag[s]) { targetSlot = s; break; } }
      if (targetSlot === -1 && state.storeSlots && state.storeSlots.size > 0) {
        for (let s = 0; s < 12; s++) { if (state.storeSlots.has(s)) { targetSlot = s; break; } }
      }
      if (targetSlot === -1) {
        global.AudioSynth?.playCancel?.();
        global.UISidebars?.showToast?.('⚠️ All 12 component slots are full of non-ritual items!');
        return false;
      }
      return this.handleSlotClick(targetSlot);
    }
  }

  const spellStoreInstance = new SpellStoreClass();
  global.SpellStoreClass = SpellStoreClass;
  global.SpellStore = spellStoreInstance;
})(window);

(function(global) {
  'use strict';

  const SpellStoreClass = global.SpellStoreClass;
  if (!SpellStoreClass) return;

  const proto = SpellStoreClass.prototype;

  proto.handleSlotClick = function(slotIndex) {
    const state = global.GameState;
    if (!state || !this.inStoreMode || this.stage !== 'component') return false;

    const bag = state.componentsBag || [];
    const cursorKey = `${this.componentCursor.q},${this.componentCursor.r}`;
    if (!this.allowedTiles.has(cursorKey) && !this._isTileAllowed(this.componentCursor.q, this.componentCursor.r, state)) {
      if (global.AudioSynth) global.AudioSynth.playCancel();
      if (global.UISidebars) global.UISidebars.showToast('⚠️ Move cursor to a component within the flower zone to copy!');
      return false;
    }

    if (this.copiedTileKeys && this.copiedTileKeys.has(cursorKey)) {
      if (global.AudioSynth) global.AudioSynth.playCancel();
      if (global.UISidebars) global.UISidebars.showToast('⚠️ This board component has already been copied!');
      return false;
    }

    const tile = state.board.get(cursorKey);
    const isEnchanted = !!(tile && (tile.burned || tile.phased || tile.woven || tile.locked));
    if (!tile || (!tile.color && !isEnchanted)) {
      if (global.AudioSynth) global.AudioSynth.playCancel();
      if (global.UISidebars) global.UISidebars.showToast('⚠️ Hover over an occupied or enchanted flower hex to copy into this slot.');
      return false;
    }
    if (tile.color === 'disease' || (!tile.phased && tile.plagueId)) {
      if (global.AudioSynth) global.AudioSynth.playCancel();
      if (global.UISidebars) global.UISidebars.showToast('⚠️ Ritual cannot copy Disease components!');
      return false;
    }
    if (tile.color === 'ether') {
      if (global.AudioSynth) global.AudioSynth.playCancel();
      if (global.UISidebars) global.UISidebars.showToast('⚠️ Ritual cannot copy Ether components!');
      return false;
    }

    // If overwriting a slot that already staged an extraction during this cast, release the old tile
    const prevStaged = this.stagedExtractions.get(slotIndex);
    if (prevStaged && prevStaged.fromKey) {
      this.copiedTileKeys.delete(prevStaged.fromKey);
    }
    this.copiedTileKeys.add(cursorKey);

    const copiedColor = tile.color || null;
    let itemToStore;
    if (isEnchanted) {
      itemToStore = {
        color: copiedColor,
        burned: !!tile.burned,
        phased: !!tile.phased,
        woven: !!tile.woven,
        locked: !!tile.locked,
        enchantment: tile.burned ? 'burn' : (tile.phased ? 'phase' : (tile.woven ? 'weave' : 'lock'))
      };
    } else {
      itemToStore = copiedColor;
    }

    const previousItem = (slotIndex < bag.length) ? bag[slotIndex] : null;

    while (bag.length <= slotIndex) bag.push(null);
    bag[slotIndex] = itemToStore;
    state.componentsBag = bag;

    if (!state.newlyCopiedSlots) state.newlyCopiedSlots = new Set();
    state.newlyCopiedSlots.add(slotIndex);

    this.stagedExtractions.set(slotIndex, {
      item: (typeof itemToStore === 'object') ? { ...itemToStore } : itemToStore,
      color: copiedColor,
      isEnchanted,
      fromKey: cursorKey,
      previousItem
    });
    this.actionHistory = this.actionHistory || [];
    this.actionHistory.push({ slotIndex, fromKey: cursorKey, item: itemToStore, previousItem });

    if (global.AudioSynth) global.AudioSynth.playClick();
    if (global.UISidebars) {
      global.UISidebars.syncNavState();
      global.UISidebars.updateComponentsBar?.();
      const label = isEnchanted
        ? (tile.burned ? 'BURN TILE' : (tile.phased ? 'PHASE TILE' : (tile.woven ? 'WEAVE TILE' : 'LOCK TILE')))
        : (copiedColor ? copiedColor.toUpperCase() : 'COMPONENT');
      global.UISidebars.showToast(`❄️ Copied ${label} into slot ${slotIndex + 1}!`);
    }
    if (global.UICardsDeck) global.UICardsDeck.syncComponentsColumn();
    if (global.NativeStatPod) global.NativeStatPod.setComponents(bag);
    if (global.BoardRenderer) global.BoardRenderer.render();
    state.syncUI?.();
    return true;
  };

  proto.finalizeStore = function() {
    const state = global.GameState;
    if (!state || !this.inStoreMode || this.isFinalizing) return false;

    if (this.stage === 'zone' || !this.isPlaced) {
      if (global.AudioSynth) global.AudioSynth.playCancel();
      if (global.UISidebars) global.UISidebars.showToast('⚠️ Position and press SPACE to place the 7-Tile Zone first!');
      return false;
    }

    if (this.stagedExtractions.size === 0) {
      if (global.AudioSynth) global.AudioSynth.playCancel();
      if (global.UISidebars) global.UISidebars.showToast('⚠️ Copy at least 1 component before finalizing!');
      return false;
    }

    const center = this.placedCenter || this.zoneCursor;
    if (global.BoardRippleRenderer?.triggerPlacementRipple && center) {
      global.BoardRippleRenderer.triggerPlacementRipple([{ q: center.q, r: center.r }], '#06b6d4', { profile: 'material', bands: 1 });
    }
    global.BoardCursorRenderer?.startFlowerOut?.();

    this.isFinalizing = true;
    try {
      state.componentsBag = state.componentsBag || [];
      this.stagedExtractions.forEach((data, slotIdx) => {
        while (state.componentsBag.length <= slotIdx) state.componentsBag.push(null);
        state.componentsBag[slotIdx] = (data.item !== undefined) ? data.item : data.color;
        if (!state.storeSlots) state.storeSlots = new Set();
        state.storeSlots.add(slotIdx);
      });

      const storeIdx = this.storeSpellIndex;
      const spellData = (storeIdx !== null && storeIdx < state.spellbook.length)
        ? { ...state.spellbook[storeIdx] } : { formula: 'BBR', element: 'Ice', name: 'Ritual', usableRound: state.round };

      if (storeIdx !== null && storeIdx < state.spellbook.length) state.spellbook.splice(storeIdx, 1);
      else { const f = state.spellbook.findIndex(s => s.formula === 'BBR' || s.name === 'Ritual'); if (f !== -1) state.spellbook.splice(f, 1); }

      if (global.UndoManager) {
        global.UndoManager.recordSpellCast({
          type: 'store', name: 'Ritual', formula: 'BBR', spell: 'Ritual',
          tilesCleared: [], previousBag: [...this.originalBagBackup],
          previousStoreSlots: new Set(this.originalStoreSlotsBackup || []),
          placedCenter: this.placedCenter ? { ...this.placedCenter } : { q: 0, r: 0 },
          spellbookIndex: (storeIdx !== null) ? storeIdx : 0, spellData
        });
      }

      if (global.AudioSynth) global.AudioSynth.playReward('store');
      if (global.SigilResolver && state.board) {
        state.placedThisTurn ? global.SigilResolver.restoreSigilStageIfPlaced(state.board)
          : (global.SigilResolver.evaluateSigils(state.board), global.SigilResolver.resolveInitialSigils(state.board));
      }

      const count = this.stagedExtractions.size;
      this.inStoreMode = false; state.inStoreMode = false; this.storeSpellIndex = null; state.storeSpellIndex = null;
      this.stage = 'zone'; this.isPlaced = false; this.placedCenter = null; this.flowerTiles = []; this.allowedTiles = new Set();
      this.copiedTileKeys.clear(); this.stagedExtractions.clear();
      if (state.newlyCopiedSlots) state.newlyCopiedSlots.clear();
      this.originalBagBackup = []; this.originalStoreSlotsBackup = new Set(); this.originalTilesBackup.clear();
      if (!state.placedThisTurn) state.isMaterialSelected = true;

      if (global.UISidebars) {
        global.UISidebars.showToast(`❄️ RITUAL FINALIZED: ${count} component(s) copied into your inventory!`);
        global.UISidebars.updateComponentsBar(); global.UISidebars.renderTrayUI();
        global.UISidebars.renderSpellbookUI(); global.UISidebars.syncNavState();
        global.UISidebars.updateTelemetry(); global.UISidebars.updateHpBar();
      }
      global.UISidebarDeck?.openSpellbookColumn(true);
      if (global.UICardsDeck) global.UICardsDeck.syncComponentsColumn();
      if (global.BoardRenderer) global.BoardRenderer.render();
      return true;
    } finally {
      this.isFinalizing = false;
    }
  };

  proto.handleUndo = function() {
    const state = global.GameState;
    if (!state || !this.inStoreMode) return false;

    // Step-by-step undo of each copy action
    if (this.actionHistory && this.actionHistory.length > 0) {
      const last = this.actionHistory.pop();
      if (last && last.fromKey) this.copiedTileKeys.delete(last.fromKey);
      if (state.componentsBag && last.slotIndex < state.componentsBag.length) {
        state.componentsBag[last.slotIndex] = (last.previousItem !== undefined) ? last.previousItem : (last.previousColor || null);
      }
      if (state.newlyCopiedSlots) state.newlyCopiedSlots.delete(last.slotIndex);
      this.stagedExtractions.delete(last.slotIndex);
      if (global.AudioSynth) global.AudioSynth.playClick();
      if (global.UISidebars) {
        global.UISidebars.syncNavState();
        global.UISidebars.updateComponentsBar?.();
        global.UISidebars.showToast(`Reverted slot ${last.slotIndex + 1}.`);
      }
      if (global.UICardsDeck) global.UICardsDeck.syncComponentsColumn();
      if (global.NativeStatPod) global.NativeStatPod.setComponents(state.componentsBag);
      if (global.BoardRenderer) global.BoardRenderer.render();
      state.syncUI?.();
      return true;
    }

    if (this.stage === 'component') {
      this.stage = 'zone';
      this.isPlaced = false;
      this.placedCenter = null;
      this.flowerTiles = [];
      this.allowedTiles = new Set();
      this.copiedTileKeys.clear();
      this.originalTilesBackup.clear();
      state.syncUI?.();
      global.UISidebarDeck?.closeComponentsColumn?.();

      if (global.AudioSynth) global.AudioSynth.playClick();
      if (global.UISidebars) {
        global.UISidebars.showToast('↶ Ritual zone unplaced. Move with WASD, then press SPACE to place.');
        global.UISidebars.syncNavState();
      }
      if (global.BoardRenderer) global.BoardRenderer.render();
      return true;
    }
    return this.cancel();
  };

  proto.cancel = function() {
    const state = global.GameState;
    global.BoardCursorRenderer?.startFlowerOut?.();
    this.stagedExtractions.clear(); this.copiedTileKeys.clear(); this.inStoreMode = false;
    if (state) {
      state.inStoreMode = false; this.storeSpellIndex = null; state.storeSpellIndex = null;
      if (state.componentsBag) state.componentsBag = [...this.originalBagBackup];
      if (state.newlyCopiedSlots) state.newlyCopiedSlots.clear();
      state.syncUI?.();
    }
    this.stage = 'zone'; this.isPlaced = false; this.placedCenter = null;
    this.flowerTiles = []; this.allowedTiles = new Set();
    this.originalBagBackup = []; this.originalStoreSlotsBackup = new Set();
    this.originalTilesBackup.clear(); this.isFinalizing = false;
    if (state && !state.placedThisTurn) state.isMaterialSelected = true;

    global.AudioSynth?.playClick?.();
    if (global.UISidebars) {
      global.UISidebars.showToast('Ritual spell cancelled.'); global.UISidebars.resetToFace('spells', 'backward');
      global.UISidebars.updateComponentsBar?.(); global.UISidebars.renderSpellbookUI(); global.UISidebars.syncNavState();
    }
    if (global.UICardsDeck) global.UICardsDeck.syncComponentsColumn();
    if (global.BoardRenderer) global.BoardRenderer.render();
    global.UISidebarDeck?.openSpellbookColumn(false);
    return true;
  };

  proto.undo = function(entry) {
    const state = global.GameState;
    if (!state || !entry) return false;
    if (entry.tilesCleared?.length > 0) {
      for (const { key, color } of entry.tilesCleared) { const tile = state.board.get(key); if (tile) tile.color = color; }
    }
    if (entry.previousBag) state.componentsBag = [...entry.previousBag];
    if (entry.previousStoreSlots) state.storeSlots = new Set(entry.previousStoreSlots);

    const restoredSpell = entry.spellData || { formula: 'BBR', element: 'Ice', name: 'Ritual', desc: 'Allows you to copy any of the 7 flower tiles into your components inventory.', usableRound: state.round };
    const insertIdx = (entry.spellbookIndex !== undefined && entry.spellbookIndex <= state.spellbook.length) ? entry.spellbookIndex : state.spellbook.length;
    state.spellbook.splice(insertIdx, 0, restoredSpell);

    if (global.SigilResolver && state.board) {
      state.placedThisTurn ? global.SigilResolver.restoreSigilStageIfPlaced(state.board, { animate: false }) : (global.SigilResolver.evaluateSigils(state.board), global.SigilResolver.resolveInitialSigils(state.board, { animate: false }));
    }
    const c = entry.placedCenter || { q: 0, r: 0 };
    this.inStoreMode = true; state.inStoreMode = true;
    this.storeSpellIndex = insertIdx; state.storeSpellIndex = insertIdx;
    this.zoneCursor = { ...c }; this.stage = 'zone'; this.actionHistory = []; this.copiedTileKeys.clear();
    this.originalBagBackup = state.componentsBag ? state.componentsBag.map(x => (typeof x === 'object' && x) ? { ...x } : x) : [];
    this.originalStoreSlotsBackup = state.storeSlots ? new Set(state.storeSlots) : new Set();
    state.isMaterialSelected = false;
    this.placeZone();
    if (global.UISidebars) {
      global.UISidebars.showToast('❄️ Store unconfirmed: Copied components reverted.');
      global.UISidebars.updateComponentsBar(); global.UISidebars.renderTrayUI(); global.UISidebars.renderSpellbookUI(); global.UISidebars.syncNavState(); global.UISidebars.updateHpBar();
    }
    if (global.UICardsDeck) global.UICardsDeck.syncComponentsColumn();
    return true;
  };

  proto.renderFace = function() {};

})(window);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Spell_Store', global.SpellStore);
})(typeof window !== 'undefined' ? window : this);
