/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Renderer.js - Hexagram Board Renderer & Interactive Controller
 * @description Mounts onto HexUIEngine.boardRenderDelegate with:
 *   - Cached 235-tile hexagram offscreen background (neutral tiles + active player zones tinted
 *     at Puzzle active-sigil opacity: tileBgOpacity 0.20 / tileBorderOpacity 0.60)
 *   - Smooth 60-degree pass-and-play board rotation placing the active player's zone at the bottom
 *   - Upright CheTo rendering via ChetoRenderer (per-player base polygon/orientation/color,
 *     Bard Mode when paired, Seek-Gray #b8d1f4 for Tomb Stones)
 *   - Interactive move/capture/join/En-Passant/home-placement highlights & click handling
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const UNIT_HEX_CORNERS = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 6; // Pointy-top hex corners
    return { cos: Math.cos(a), sin: Math.sin(a) };
  });

  function shortestAngleDelta(fromRad, toRad) {
    let diff = (toRad - fromRad) % (Math.PI * 2);
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }

  class PolyerisRendererClass {
    constructor() {
      this.engine = null;
      this.mounted = false;

      this.baseHexRadius = 32;
      this.hexRadius = 32;
      this.originX = 0;
      this.originY = 0;
      this.zoom = 0.72;
      this.targetZoom = 0.72;
      this.panX = 0;
      this.panY = 0;
      this.targetPanX = 0;
      this.targetPanY = 0;

      this.viewAngleRad = 0;
      this.targetViewAngleRad = 0;
      this._rotAnim = null;
      this._lastFrameMs = 0;
      this._pulseTime = 0;

      // Offscreen 235-tile hexagram background cache
      this._bgCanvas = null;
      this._bgCtx = null;
      this._bgOrigin = { x: 0, y: 0 };
      this._bgKey = null;

      // Match Start / End ring-wave board animations (matching Puzzle & Nyx H-Beat timings)
      this.matchStartAnim = null;
      this.matchEndAnim = null;

      // Interactive white cursor & ghost staging state
      this.cursorKey = null;
      this.upDownAxisState = 0; // Alternating Up/Down adjacent toggle (matches Puzzle & Nyx)
      this.selectedKey = null;
      this.selectedMoveMode = 'single'; // 'single' | 'pair' | 'piece_only' | 'bard_only'
      this.legalMoves = [];
      this.stagedMove = null;
      this.stagedPreviewMoves = [];
      this._committingPreview = null;
      this.stagedTetherAlpha = 0.0;
      this.stagedRecruit = null; // { chosenType, tileKey, isEmergencyRescue }

      // Highlight modes & 3 H-Beat multi-layer cross-fade state
      this.highlightMode = 'zone'; // 'zone' | 'threat_map' | 'target'
      this.capInspectSlot = null;
      this._zoneLayerAlpha = 1.0;
      this._fadeLayers = []; // [{ kind: 'threat_map'|'target', slotIdx, alpha, dir: +1|-1 }]
      this._inCheckLockActive = false;
      this._castleAnimStartMs = 0;

      // Past-Move Flip Book inspection state
      this.flipBookIdx = null;
      this._liveFlipSnap = null;
      this._liveCapInspectSlot = null;

      // Input listeners
      this._boundCanvas = null;
      this._listeners = null;
      this._pointerDown = false;
      this._dragged = false;
      this._downX = 0;
      this._downY = 0;
    }

    mount(hexUIEngine) {
      if (!hexUIEngine) return;
      this.engine = hexUIEngine;
      this.mounted = true;
      this.flipBookIdx = null;
      this._liveFlipSnap = null;
      this._liveCapInspectSlot = null;
      this.clearSelection();
      this.resetHighlightModes(true);
      this.syncViewToActivePlayer(true);
      this.ensureValidCursor(true);
      this.resetCamera();
      hexUIEngine.boardRenderDelegate = (ctx, ox, oy, node) => this.renderInsideFrame(ctx, ox, oy, node);
      hexUIEngine.overlayRenderDelegate = (ctx) => global.PolyerisTurnFX?.renderOverlayFX?.(ctx, this);
      const canvas = hexUIEngine.canvas || global.document?.getElementById('canvas-board-overlay');
      if (canvas) this._bindCanvasEvents(canvas);
    }

    unmount() {
      this.mounted = false;
      this.flipBookIdx = null;
      this._liveFlipSnap = null;
      this._liveCapInspectSlot = null;
      this.clearSelection();
      this.resetHighlightModes(true);
      global.PolyerisTurnFX?.resetAll?.();
      if (this.engine && this.engine.boardRenderDelegate) {
        this.engine.boardRenderDelegate = null;
      }
      if (this.engine && this.engine.overlayRenderDelegate) {
        this.engine.overlayRenderDelegate = null;
      }
      this._unbindCanvasEvents();
      this.engine = null;
    }

    invalidateBackground() {
      this._bgKey = null;
      this._zoneKey = null;
      this._hoverRev = (this._hoverRev || 0) + 1;
      this._hoverPathCacheKey = null;
    }

    clearSelection() {
      this.selectedKey = null;
      this.selectedMoveMode = 'single';
      this.legalMoves = [];
      this.stagedMove = null;
      this.stagedPreviewMoves = [];
      this._committingPreview = null;
      this.stagedTetherAlpha = 0.0;
      this.stagedRecruit = null;
      this._hoverPathCacheKey = null;
    }

    resetHighlightModes(instant = false) {
      this.highlightMode = 'zone';
      this._inCheckLockActive = false;
      if (instant) {
        this._zoneLayerAlpha = 1.0;
        this._fadeLayers = [];
      } else {
        this._fadeLayers.forEach(l => { l.dir = -1; });
      }
      global.PolyerisTurnFX?.resetCrossFade?.(instant);
    }

    _getThreeBeatsSec() {
      return global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);
    }

    _pushFadeInLayer(kind, slotIdx = null) {
      for (let i = 0; i < this._fadeLayers.length; i++) {
        this._fadeLayers[i].dir = -1;
      }
      const existing = this._fadeLayers.find(l => l.kind === kind && l.slotIdx === slotIdx);
      if (existing) {
        existing.dir = 1;
      } else {
        this._fadeLayers.push({ kind, slotIdx, alpha: 0.0, dir: 1 });
      }
    }

    _updateCrossFades(dt) {
      const tetherRate = 1 / Math.max(0.05, this._getThreeBeatsSec() / 3);
      if (this.stagedMove) {
        this.stagedTetherAlpha = Math.min(1.0, this.stagedTetherAlpha + tetherRate * dt);
      } else {
        this.stagedTetherAlpha = 0.0;
      }

      if (global.PolyerisTurnFX?.updateCrossFade) {
        global.PolyerisTurnFX.updateCrossFade(dt, this);
        return;
      }
      const rate = 1 / Math.max(0.05, this._getThreeBeatsSec());
      const wantZone = (this.highlightMode === 'zone') ? 1.0 : 0.0;
      if (this._zoneLayerAlpha < wantZone) {
        this._zoneLayerAlpha = Math.min(wantZone, this._zoneLayerAlpha + rate * dt);
      } else if (this._zoneLayerAlpha > wantZone) {
        this._zoneLayerAlpha = Math.max(wantZone, this._zoneLayerAlpha - rate * dt);
      }

      for (let i = this._fadeLayers.length - 1; i >= 0; i--) {
        const l = this._fadeLayers[i];
        l.alpha = Math.max(0, Math.min(1, l.alpha + l.dir * rate * dt));
        if (l.dir < 0 && l.alpha <= 0.001) {
          this._fadeLayers.splice(i, 1);
        }
      }
    }

    getZoneLayerAlpha() {
      return global.PolyerisTurnFX?.getZoneLayerAlpha
        ? global.PolyerisTurnFX.getZoneLayerAlpha()
        : this._zoneLayerAlpha;
    }

    getActiveFadeLayers() {
      return global.PolyerisTurnFX?.getFadeLayers
        ? global.PolyerisTurnFX.getFadeLayers()
        : this._fadeLayers;
    }

    getInspectedCapSlot() {
      const state = global.PolyerisState;
      if (!state || !state.turnOrder?.length) return 0;
      const valid = state.turnOrder.filter(s => {
        const p = state.getPlayer(s);
        return p && !p.eliminated;
      });
      if (!valid.length) return state.getCurrentSlot();
      if (this.capInspectSlot !== null && valid.includes(this.capInspectSlot)) return this.capInspectSlot;
      const cur = state.getCurrentSlot();
      this.capInspectSlot = valid.includes(cur) ? cur : valid[0];
      return this.capInspectSlot;
    }

    isInFlipBook() {
      return this.flipBookIdx !== null;
    }

    _findPrevNonEmptyFlipIdx(beforeIdx) {
      const state = global.PolyerisState;
      const entries = state?.flipBook?.entries;
      if (!Array.isArray(entries) || entries.length === 0) return -1;
      for (let i = Math.min(entries.length - 1, (beforeIdx ?? entries.length) - 1); i >= 0; i--) {
        if (state.isFlipEntryNonEmpty(entries[i])) return i;
      }
      return -1;
    }

    _findNextNonEmptyFlipIdx(afterIdx) {
      const state = global.PolyerisState;
      const entries = state?.flipBook?.entries;
      if (!Array.isArray(entries) || entries.length === 0) return -1;
      for (let i = Math.max(0, (afterIdx ?? -1) + 1); i < entries.length; i++) {
        if (state.isFlipEntryNonEmpty(entries[i])) return i;
      }
      return -1;
    }

    canStepFlipBookBackward() {
      const state = global.PolyerisState;
      if (!state?.hasFlipBookHistory?.()) return false;
      const cur = (this.flipBookIdx === null) ? (state.flipBook?.entries?.length || 0) : this.flipBookIdx;
      return this._findPrevNonEmptyFlipIdx(cur) >= 0;
    }

    _triggerFlipPathRipples(pathEntry, isForward = false) {
      const tfx = global.PolyerisTurnFX;
      if (!pathEntry || !tfx?.triggerPlacementRipple) return;
      const col = pathEntry.colorHex || '#38bdf8';
      const fireForArr = (arr) => {
        if (!Array.isArray(arr) || arr.length === 0) return;
        const key = isForward ? arr[arr.length - 1] : arr[0];
        if (key) tfx.triggerPlacementRipple(key, col);
      };
      fireForArr(pathEntry.tiles);
      if (Array.isArray(pathEntry.extraPaths)) {
        for (let i = 0; i < pathEntry.extraPaths.length; i++) fireForArr(pathEntry.extraPaths[i]);
      }
    }

    stepFlipBookBackward() {
      const state = global.PolyerisState;
      if (!state || !state.gameStarted || this.isRotating() || global.PolyerisTurnFX?.isBusy?.()) return false;
      if (!state.hasFlipBookHistory?.()) return false;

      if (this.flipBookIdx === null) {
        if (!this._canLocalActOnBoard()) return false;
        if (state.pendingPromotion || state.pendingRecruit || state.pendingEmergencyRescue) return false;
        const targetIdx = this._findPrevNonEmptyFlipIdx(state.flipBook.entries.length);
        if (targetIdx < 0) return false;
        this._liveFlipSnap = state.exportMatchSnapshot({ includeFlipBook: false });
        this._liveCapInspectSlot = this.capInspectSlot;
        this.clearSelection();
        this.deactivateSpecialHighlightMode();
        this.flipBookIdx = targetIdx;
      } else {
        const prevIdx = this._findPrevNonEmptyFlipIdx(this.flipBookIdx);
        if (prevIdx < 0) return false;
        this.flipBookIdx = prevIdx;
      }

      const res = state.restoreFlipBookFrame(this.flipBookIdx, global.PolyerisRules);
      const causalPath = res?.causalPath || null;
      this._lastFlipCausalPath = causalPath;
      const activeBefore = state.getCurrentPlayer?.();
      this.capInspectSlot = causalPath?.ownerSlot ?? activeBefore?.slotIdx ?? this.capInspectSlot;
      this._triggerFlipPathRipples(causalPath, false);
      this.invalidateBackground();
      global.AudioSynth?.playClick?.();
      global.PolyerisMenuAndHUD?.syncAll?.();
      return true;
    }

    stepFlipBookForward() {
      if (this.flipBookIdx === null) return false;
      const state = global.PolyerisState;
      const prevCausal = this._lastFlipCausalPath || null;
      const nextIdx = this._findNextNonEmptyFlipIdx(this.flipBookIdx);
      if (nextIdx >= 0) {
        this.flipBookIdx = nextIdx;
        const res = state.restoreFlipBookFrame(this.flipBookIdx, global.PolyerisRules);
        const causalPath = res?.causalPath || null;
        this._lastFlipCausalPath = causalPath;
        const activeBefore = state.getCurrentPlayer?.();
        this.capInspectSlot = causalPath?.ownerSlot ?? activeBefore?.slotIdx ?? this.capInspectSlot;
        this._triggerFlipPathRipples(prevCausal, true);
        this.invalidateBackground();
        global.AudioSynth?.playClick?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        return true;
      }
      this._triggerFlipPathRipples(prevCausal, true);
      return this.exitFlipBook(false);
    }

    _applyFlipBookTarget(targetIdx, isForward = false) {
      const state = global.PolyerisState;
      const prevCausal = this._lastFlipCausalPath || null;
      this.flipBookIdx = targetIdx;
      const res = state.restoreFlipBookFrame(this.flipBookIdx, global.PolyerisRules);
      const causalPath = res?.causalPath || null;
      this._lastFlipCausalPath = causalPath;
      const activeBefore = state.getCurrentPlayer?.();
      this.capInspectSlot = causalPath?.ownerSlot ?? activeBefore?.slotIdx ?? this.capInspectSlot;
      this._triggerFlipPathRipples(isForward ? prevCausal : causalPath, isForward);
      this.invalidateBackground();
      global.AudioSynth?.playClick?.();
      global.PolyerisMenuAndHUD?.syncAll?.();
      return true;
    }

    stepFlipBookBackwardBy(steps = 6) {
      if (this.flipBookIdx === null) return false;
      const n = Math.max(1, Math.round(steps) || 1);
      let target = this.flipBookIdx;
      for (let i = 0; i < n; i++) {
        const prev = this._findPrevNonEmptyFlipIdx(target);
        if (prev < 0) break;
        target = prev;
      }
      if (target === this.flipBookIdx) return false;
      return this._applyFlipBookTarget(target, false);
    }

    stepFlipBookForwardBy(steps = 6) {
      if (this.flipBookIdx === null) return false;
      const n = Math.max(1, Math.round(steps) || 1);
      let target = this.flipBookIdx;
      for (let i = 0; i < n; i++) {
        const next = this._findNextNonEmptyFlipIdx(target);
        if (next < 0) {
          this._triggerFlipPathRipples(this._lastFlipCausalPath || null, true);
          return this.exitFlipBook(false);
        }
        target = next;
      }
      return this._applyFlipBookTarget(target, true);
    }

    jumpFlipBookStartOrEnd() {
      if (this.flipBookIdx === null) return false;
      if (!this.canStepFlipBookBackward()) {
        this._triggerFlipPathRipples(this._lastFlipCausalPath || null, true);
        return this.exitFlipBook(false);
      }
      const firstIdx = this._findNextNonEmptyFlipIdx(-1);
      if (firstIdx < 0 || firstIdx === this.flipBookIdx) {
        this._triggerFlipPathRipples(this._lastFlipCausalPath || null, true);
        return this.exitFlipBook(false);
      }
      return this._applyFlipBookTarget(firstIdx, false);
    }

    exitFlipBook(silent = false) {
      if (this.flipBookIdx === null) return false;
      const state = global.PolyerisState;
      this.flipBookIdx = null;
      this._lastFlipCausalPath = null;
      if (state && this._liveFlipSnap) {
        state.importMatchSnapshot(this._liveFlipSnap, { preserveFlipBook: true });
      }
      this.capInspectSlot = this._liveCapInspectSlot;
      this._liveFlipSnap = null;
      this._liveCapInspectSlot = null;
      this.invalidateBackground();
      this.syncCheckLockState();
      if (!silent) global.AudioSynth?.playClick?.();
      global.PolyerisMenuAndHUD?.syncAll?.();
      return true;
    }

    syncCheckLockState() {
      if (this.isInFlipBook()) return;
      const state = global.PolyerisState;
      if (!state || !state.gameStarted || state.gameOver) {
        if (this._inCheckLockActive) {
          this._inCheckLockActive = false;
          this.deactivateSpecialHighlightMode();
        }
        return;
      }
      const cur = state.getCurrentPlayer();
      const shouldLock = !!(cur && !cur.eliminated && cur.inCheck && state.findKingTile(cur.slotIdx));
      if (shouldLock && !this._inCheckLockActive) {
        this._inCheckLockActive = true;
        this.highlightMode = 'target';
        this._pushFadeInLayer('target', cur.slotIdx);
      } else if (!shouldLock && this._inCheckLockActive) {
        this._inCheckLockActive = false;
        this.highlightMode = 'zone';
        this._fadeLayers.forEach(l => { l.dir = -1; });
      }
    }

    isInCheckLock() {
      return !!this._inCheckLockActive;
    }

    activateOrCycleThreatMap() {
      const state = global.PolyerisState;
      if (!state || !state.gameStarted || this.isRotating()) return false;
      const valid = state.turnOrder.filter(s => {
        const p = state.getPlayer(s);
        return p && !p.eliminated;
      });
      if (!valid.length) return false;
      const curDisp = this.getInspectedCapSlot();

      // While locked in Check or in Flip Book: cycle displayed capture scores only (do NOT show threat maps)
      if (this._inCheckLockActive || this.isInFlipBook()) {
        const idx = valid.indexOf(curDisp);
        this.capInspectSlot = valid[(idx + 1) % valid.length];
        global.AudioSynth?.playClick?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        return true;
      }

      if (this.highlightMode !== 'threat_map') {
        // First click activates threat map for currently displayed player without cycling yet
        this.highlightMode = 'threat_map';
        this._pushFadeInLayer('threat_map', curDisp);
      } else {
        // Subsequent clicks while active cycle to next active player in turn order
        const idx = valid.indexOf(curDisp);
        const nextSlot = valid[(idx + 1) % valid.length];
        this.capInspectSlot = nextSlot;
        this._pushFadeInLayer('threat_map', nextSlot);
      }
      global.AudioSynth?.playClick?.();
      global.PolyerisMenuAndHUD?.syncAll?.();
      return true;
    }

    toggleTargetMode() {
      const state = global.PolyerisState;
      if (!state || !state.gameStarted || this.isRotating() || this.isInFlipBook()) return false;
      if (this._inCheckLockActive) {
        // Locked on King's tile while in Check
        global.AudioSynth?.playClick?.();
        return false;
      }
      if (this.highlightMode === 'target') {
        this.highlightMode = 'zone';
        this._fadeLayers.forEach(l => { l.dir = -1; });
      } else {
        if (this.stagedMove) {
          // Do not undo a staged placement; just deactivate select mode
          this.selectedKey = null;
          this.selectedMoveMode = 'single';
          this.legalMoves = [];
        } else if (this.selectedKey) {
          this.clearSelection();
        }
        this.highlightMode = 'target';
        this._pushFadeInLayer('target', null);
      }
      global.AudioSynth?.playClick?.();
      global.PolyerisMenuAndHUD?.syncAll?.();
      return true;
    }

    deactivateSpecialHighlightMode() {
      if (this._inCheckLockActive) return;
      if (this.highlightMode !== 'zone') {
        this.highlightMode = 'zone';
        this._fadeLayers.forEach(l => { l.dir = -1; });
      }
    }

    isInRecruitPlacementMode() {
      const state = global.PolyerisState;
      return !!(state && (state.pendingEmergencyRescue || state.pendingRecruit?.chosenType));
    }

    getActivePlacementTiles() {
      const state = global.PolyerisState;
      const rules = global.PolyerisRules;
      if (!state || !rules) return null;
      if (state.pendingEmergencyRescue?.validTiles?.length) {
        return state.pendingEmergencyRescue.validTiles;
      }
      if (state.pendingRecruit?.chosenType) {
        return rules.getValidHomePlacementTiles(state.pendingRecruit.chosenType, state.getCurrentSlot(), state);
      }
      return null;
    }

    ensureValidCursor(snapToKing = false) {
      const state = global.PolyerisState;
      if (!state || !state.tiles?.size) return;
      const validPlace = this.getActivePlacementTiles();
      if (validPlace && validPlace.length > 0) {
        if (!this.cursorKey || !validPlace.includes(this.cursorKey)) {
          this.cursorKey = validPlace[0];
        }
        return;
      }
      if (snapToKing || !this.cursorKey || !state.tiles.has(this.cursorKey)) {
        const kKey = state.findKingTile?.(state.getCurrentSlot());
        this.cursorKey = (kKey && state.tiles.has(kKey)) ? kKey : (state.tiles.has('0,0') ? '0,0' : state.tiles.keys().next().value);
        this.upDownAxisState = 0;
      }
    }

    moveCursor(dir) {
      const state = global.PolyerisState;
      const math = global.PolyerisBoardMath;
      if (!state || !math || !state.gameStarted || this.isRotating()) return false;
      this.ensureValidCursor(false);
      const validPlace = this.getActivePlacementTiles();
      const allowedSet = (validPlace && validPlace.length > 0) ? new Set(validPlace) : null;
      const res = math.stepCursorInDirection(this.cursorKey, dir, state.tiles, this.viewAngleRad, allowedSet, this.upDownAxisState);
      const next = (res && typeof res === 'object') ? res.key : res;
      if (res && typeof res === 'object' && typeof res.nextAxisState === 'number') {
        this.upDownAxisState = res.nextAxisState;
      }
      if (next && next !== this.cursorKey) {
        this.cursorKey = next;
        global.AudioSynth?.playClick?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        return true;
      }
      return false;
    }

    hasStagedAction() {
      return !!(this.stagedMove || this.stagedRecruit);
    }

    selectAtCursor() {
      if (!this._canLocalActOnBoard()) { global.AudioSynth?.playCancel?.(); return false; }
      const state = global.PolyerisState;
      if (!state || !this.cursorKey) return false;
      if (this.isInRecruitPlacementMode()) return false;
      this.deactivateSpecialHighlightMode();
      const cell = state.getCell(this.cursorKey);
      const curSlot = state.getCurrentSlot();
      if (cell?.piece && !cell.piece.tombStone && cell.piece.owner === curSlot) {
        this.stagedMove = null;
        this.stagedPreviewMoves = [];
        this.selectTile(this.cursorKey);
        global.AudioSynth?.playClick?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        return true;
      }
      global.AudioSynth?.playCancel?.();
      return false;
    }

    placeAtCursor() {
      if (!this._canLocalActOnBoard()) { global.AudioSynth?.playCancel?.(); return false; }
      const state = global.PolyerisState;
      const rules = global.PolyerisRules;
      if (!state || !rules || !this.cursorKey) return false;

      // 1. Recruit / Emergency King Zone Placement (valid tiles only)
      const validPlace = this.getActivePlacementTiles();
      if (validPlace) {
        if (!validPlace.includes(this.cursorKey)) {
          global.AudioSynth?.playCancel?.();
          return false;
        }
        const isRescue = !!state.pendingEmergencyRescue;
        const chosenType = isRescue ? 'king' : state.pendingRecruit?.chosenType;
        this.stagedRecruit = { chosenType, tileKey: this.cursorKey, isEmergencyRescue: isRescue };
        const owner = state.getCurrentPlayer();
        global.PolyerisTurnFX?.triggerPlacementRipple?.(this.cursorKey, owner ? state.getColorHex(owner.colorKey) : '#fff700');
        global.AudioSynth?.playClick?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        return true;
      }

      // 2a. Second+ placement click toggles Pawn/Bard forward-diagonal joint (Left <-> Right)
      if (this.stagedMove) {
        if (this.stagedMove.altStep1Key && this.cursorKey === this.stagedMove.toKey) {
          const mv = this.stagedMove;
          const nextStep = mv.altStep1Key;
          mv.altStep1Key = mv.step1Key;
          mv.step1Key = nextStep;
          mv.skipKeys = [nextStep];
          mv.pathTiles = [mv.fromKey, nextStep, mv.toKey];
          global.AudioSynth?.playClick?.();
          global.PolyerisMenuAndHUD?.syncAll?.();
          return true;
        }
        global.AudioSynth?.playCancel?.();
        return false;
      }

      // 2b. Normal Move Staging (strictly valid legal destination tiles only)
      if (!this.selectedKey) {
        global.AudioSynth?.playCancel?.();
        return false;
      }
      const rawMove = this.legalMoves.find(m => m.toKey === this.cursorKey);
      if (!rawMove) {
        global.AudioSynth?.playCancel?.();
        return false;
      }
      const move = Object.assign({}, rawMove, {
        skipKeys: Array.isArray(rawMove.skipKeys) ? rawMove.skipKeys.slice() : null,
        pathTiles: Array.isArray(rawMove.pathTiles) ? rawMove.pathTiles.slice() : null
      });
      this.deactivateSpecialHighlightMode();
      this.stagedMove = move;
      this.stagedTetherAlpha = 0.0;
      this.stagedPreviewMoves = this._computeStagedPreviewMoves(move, state, rules);
      global.AudioSynth?.playClick?.();
      global.PolyerisMenuAndHUD?.syncAll?.();
      return true;
    }

    _computeStagedPreviewMoves(move, state, rules) {
      if (!move || !state || !rules) return [];
      const sim = rules.cloneSimState(state);
      rules.applyMoveToBoard(move, sim);
      if (move.pieceType === 'king') rules.applyKingMigration(move.ownerSlot, move.toKey, sim);
      const cell = sim.getCell(move.toKey);
      if (!cell || !cell.piece) return [];
      const nextMode = cell.bard ? 'pair' : 'single';
      return rules.getPseudoLegalMoves(move.toKey, nextMode, sim);
    }

    cancelStaging() {
      if (this.stagedRecruit) {
        this.stagedRecruit = null;
        global.AudioSynth?.playClick?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        return true;
      }
      if (this.stagedMove) {
        this.stagedMove = null;
        this.stagedPreviewMoves = [];
        this.stagedTetherAlpha = 0.0;
        global.AudioSynth?.playClick?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        return true;
      }
      if (this.selectedKey) {
        this.clearSelection();
        global.AudioSynth?.playClick?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        return true;
      }
      return false;
    }

    commitStagedTurn() {
      if (!this._canLocalActOnBoard()) { global.AudioSynth?.playCancel?.(); return false; }
      const state = global.PolyerisState;
      const rules = global.PolyerisRules;
      if (!state || !rules || state.gameOver) return false;

      if (this.stagedRecruit) {
        const sr = this.stagedRecruit;
        this.stagedRecruit = null;
        if (global.PolyerisTurnFX?.playRecruitCommit) {
          global.PolyerisTurnFX.playRecruitCommit(sr, () => {
            rules.executeRecruit(sr.chosenType, sr.tileKey, state);
            this._afterActionCleanup();
          });
          return true;
        }
        const res = rules.executeRecruit(sr.chosenType, sr.tileKey, state);
        if (res?.ok) {
          this._afterActionCleanup();
          if (sr.isEmergencyRescue) global.AudioSynth?.playReward?.();
          else global.AudioSynth?.playConfirm?.();
          return true;
        }
        return false;
      }

      if (this.stagedMove) {
        const mv = this.stagedMove;
        const ghostAlpha = 0.55 * Math.max(0.0, Math.min(1.0, this.stagedTetherAlpha || 1.0));
        const commitMoves = (this.stagedPreviewMoves || []).slice();
        this.stagedMove = null;
        this.stagedPreviewMoves = [];
        this.stagedTetherAlpha = 0.0;
        if (global.PolyerisTurnFX?.playMoveCommit) {
          this._committingPreview = { ownerSlot: mv.ownerSlot, fromKey: mv.fromKey, toKey: mv.toKey, moves: commitMoves, move: mv };
          global.PolyerisTurnFX.playMoveCommit(mv, () => {
            const res = rules.executeMove(mv, state);
            if (res?.migration) this.invalidateBackground();
            this._afterActionCleanup();
          }, { showGhostTether: true, ghostAlpha });
          return true;
        }
        const res = rules.executeMove(mv, state);
        if (res?.ok) {
          if (res.migration) this.invalidateBackground();
          this._afterActionCleanup();
          if (res.capturedPoints > 0) global.AudioSynth?.playDamage?.();
          else global.AudioSynth?.playMove?.();
          return true;
        }
      }
      return false;
    }

    getStandardZoom(frameW = 900, frameH = 790) {
      const isFull = global.PolyerisState?.isFullBoard ? global.PolyerisState.isFullBoard() : true;
      const metrics = global.PolyerisBoardMath?.getBoardMetrics?.(isFull) || { spanV: 32.5, spanH: 34.5 };
      const fitH = (frameH * 0.92) / (metrics.spanV * this.baseHexRadius);
      const fitW = (frameW * 0.92) / (metrics.spanH * this.baseHexRadius);
      return Math.max(0.35, Math.min(1.0, fitH, fitW));
    }

    getZoomLimits() {
      const dims = this.engine?.boardFrame?.dimensions;
      const base = this.getStandardZoom(dims?.wBase || 900, dims?.hBase || 790);
      const cs = global.COSMOS_STATE || {};
      return {
        minZoom: Math.max(0.15, base * (1.0 - (cs.zoomOutBuffer ?? 0.20))),
        maxZoom: Math.max(1.5, cs.zoomClosestTile ?? 1.50, base * 3.0)
      };
    }

    setZoom(newZoom, cursorX = 0, cursorY = 0) {
      if (global.COSMOS_STATE?.cameraLocked) return;
      const { minZoom, maxZoom } = this.getZoomLimits();
      const cs = global.COSMOS_STATE;
      const curZoom = cs?.targetZoom ?? this.targetZoom;
      const curPanX = cs?.targetPanX ?? this.targetPanX;
      const curPanY = cs?.targetPanY ?? this.targetPanY;
      const clamped = Math.max(minZoom, Math.min(maxZoom, newZoom));
      if (cursorX !== null && cursorY !== null && curZoom > 0) {
        const wx = (cursorX - curPanX) / curZoom, wy = (cursorY - curPanY) / curZoom;
        this.targetPanX = cursorX - (wx * clamped);
        this.targetPanY = cursorY - (wy * clamped);
      } else {
        this.targetPanX = curPanX;
        this.targetPanY = curPanY;
      }
      this.targetZoom = clamped;
      if (cs) { cs.targetZoom = clamped; cs.targetPanX = this.targetPanX; cs.targetPanY = this.targetPanY; }
    }

    resetCamera() {
      const dims = this.engine?.boardFrame?.dimensions;
      const std = this.getStandardZoom(dims?.wBase || 900, dims?.hBase || 790);
      this.zoom = std;
      this.targetZoom = std;
      this.panX = 0;
      this.panY = 0;
      this.targetPanX = 0;
      this.targetPanY = 0;
      if (global.COSMOS_STATE) {
        global.COSMOS_STATE.zoom = std;
        global.COSMOS_STATE.targetZoom = std;
        global.COSMOS_STATE.panX = 0;
        global.COSMOS_STATE.panY = 0;
        global.COSMOS_STATE.targetPanX = 0;
        global.COSMOS_STATE.targetPanY = 0;
      }
    }

    /**
     * Rotates the board view so the active player's home zone sits horizontally at the bottom.
     * For single-human vs NPC matches, keeps view anchored to the active human seat if desired;
     * for multi-human pass-and-play, rotates smoothly on every human turn.
     */
    syncViewToActivePlayer(instant = false) {
      const state = global.PolyerisState;
      const math = global.PolyerisBoardMath;
      if (!state || !math) return;

      const cur = state.getCurrentPlayer();
      let targetZone = cur ? cur.homeZone : 0;

      // If current player is NPC and exactly 1 non-eliminated human exists, keep human perspective
      if (cur && cur.isNpc) {
        const humans = state.players.filter(p => !p.eliminated && !p.isNpc);
        if (humans.length === 1) targetZone = humans[0].homeZone;
      }

      const net = global.NetworkP2PManager;
      if (net?.isConnected?.() && cur) {
        const curOwner = net.seatOwners?.[state.turnCursor];
        if (curOwner !== net.myPeerId && Array.isArray(net.seatOwners)) {
          const myTurnIdx = net.seatOwners.findIndex((pid, idx) => {
            if (pid !== net.myPeerId) return false;
            const slot = state.turnOrder?.[idx];
            const p = slot !== undefined ? state.getPlayer(slot) : null;
            return !!(p && !p.eliminated);
          });
          if (myTurnIdx >= 0) {
            const mp = state.getPlayer(state.turnOrder[myTurnIdx]);
            if (mp) targetZone = mp.homeZone;
          }
        }
      }

      const desired = math.getViewRotationAngle(targetZone);
      this.targetViewAngleRad = desired;
      if (instant) {
        this.viewAngleRad = desired;
        this._rotAnim = null;
        return;
      }
      const delta = shortestAngleDelta(this.viewAngleRad, desired);
      if (Math.abs(delta) < 0.0015) {
        this.viewAngleRad = desired;
        this._rotAnim = null;
        return;
      }
      const beatSec = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
      this._pointerDown = false;
      this._dragged = false;
      this._rotAnim = {
        startRad: this.viewAngleRad,
        targetRad: desired,
        deltaRad: delta,
        elapsedSec: 0,
        durationSec: beatSec * 8
      };
    }

    isRotating() {
      return !!this._rotAnim;
    }

    _canLocalActOnBoard() {
      const state = global.PolyerisState;
      if (!state || !state.gameStarted || state.gameOver || this.isInFlipBook()) return false;
      if (this.isRotating() || global.PolyerisTurnFX?.isBusy?.()) return false;
      const net = global.NetworkP2PManager;
      if (net?.isConnected?.()) {
        if (global.NetTurnLog?.hasPendingEntries?.() || global.NetTurnLog?.active) return false;
        if (!net.isLocalPlayersTurn?.()) return false;
      }
      return true;
    }

    /**
     * Cycles or sets the movement mode ('pair' | 'piece_only' | 'bard_only') on a selected paired tile.
     */
    cycleMoveMode() {
      if (!this._canLocalActOnBoard()) { global.AudioSynth?.playCancel?.(); return false; }
      const state = global.PolyerisState;
      const rules = global.PolyerisRules;
      if (!state || !rules || !this.selectedKey || this.stagedMove) return false;
      const owner = state.getCurrentSlot();
      const modes = rules.getAvailableMoveModes(this.selectedKey, owner, state);
      if (modes.length <= 1) return false;
      const idx = modes.indexOf(this.selectedMoveMode);
      this.selectedMoveMode = modes[(idx + 1) % modes.length];
      this.legalMoves = rules.getLegalMoves(this.selectedKey, this.selectedMoveMode, state);
      global.AudioSynth?.playClick?.();
      global.PolyerisMenuAndHUD?.syncAll?.();
      return true;
    }

    selectTile(key, preferredMode = null) {
      if (!this._canLocalActOnBoard()) return false;
      const state = global.PolyerisState;
      const rules = global.PolyerisRules;
      if (!state || !rules) return false;
      const owner = state.getCurrentSlot();
      const modes = rules.getAvailableMoveModes(key, owner, state);
      if (!modes.length) {
        this.clearSelection();
        return false;
      }
      this.deactivateSpecialHighlightMode();
      this.selectedKey = key;
      if (preferredMode && modes.includes(preferredMode)) {
        this.selectedMoveMode = preferredMode;
      } else {
        const legalModes = rules.getLegalMoveModes ? rules.getLegalMoveModes(key, owner, state) : [];
        this.selectedMoveMode = legalModes.includes('pair') ? 'pair' : (legalModes[0] || modes[0]);
      }
      this.legalMoves = rules.getLegalMoves(key, this.selectedMoveMode, state);
      this._castleAnimStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return true;
    }

    // ========================================================================
    // INPUT BINDING & HIT TESTING
    // ========================================================================
    _isModalBlocking() {
      if (!this.engine || !this.engine.baseLayerVisible || !this.engine.baseLayerInteractive) return true;
      if (this.matchStartAnim || this.matchEndAnim || this.isRotating()) return true;
      if (this.engine.hasForegroundOverlay?.()) return true;
      if (global.PolyerisMenuAndHUD?.isBlockingBoard?.()) return true;
      if (global.PolyerisRecruitCanvas?.isOpen?.()) return true;
      if (global.PolyerisEndMatch?.isPopupOpen?.() || global.PolyerisEndMatch?.isStatOpen?.() || global.PolyerisEndMatch?.isEndingMatch) return true;
      return false;
    }

    _getCanvasPos(canvas, e) {
      const t = (e.touches && e.touches[0]) ? e.touches[0] : ((e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : e);
      const r = canvas.getBoundingClientRect();
      const sx = r.width > 0 ? (canvas.width / r.width) : 1;
      const sy = r.height > 0 ? (canvas.height / r.height) : 1;
      return { x: (t.clientX - r.left) * sx, y: (t.clientY - r.top) * sy };
    }

    _screenToTile(pos) {
      const math = global.PolyerisBoardMath;
      const state = global.PolyerisState;
      const bf = this.engine?.boardFrame;
      if (!math || !state || !bf) return null;

      // Ignore clicks on sidebars or overlays outside boardFrame
      const hit = this.engine.hitTestNode(this.engine.root, pos.x, pos.y);
      if (hit && hit !== bf && hit !== this.engine.root) return null;

      const wm = bf.worldMatrix;
      if (!wm) return null;
      const det = wm[0] * wm[3] - wm[1] * wm[2];
      if (Math.abs(det) < 1e-6) return null;
      const dx = pos.x - wm[4], dy = pos.y - wm[5];
      const lx = (wm[3] * dx - wm[2] * dy) / det;
      const ly = (-wm[1] * dx + wm[0] * dy) / det;

      const hex = math.viewScreenToHex(lx, ly, this.originX, this.originY, this.hexRadius, this.viewAngleRad);
      const k = math.keyOf(hex.q, hex.r);
      return state.tiles.has(k) ? state.tiles.get(k) : null;
    }

    _bindCanvasEvents(canvas) {
      if (this._boundCanvas === canvas && this._listeners) return;
      this._unbindCanvasEvents();
      this._boundCanvas = canvas;

      const isSynth = (e) => !!e?.sourceCapabilities?.firesTouchEvents || (performance.now() - (global.__LAST_CANVAS_TOUCH_MS || -9999) < 700);
      const onMouseMove = (e) => {
        if (!this.mounted || isSynth(e)) return;
        if (this._pointerDown && Math.hypot(e.clientX - this._downX, e.clientY - this._downY) > 7) this._dragged = true;
        if (!this._pointerDown && !this._isModalBlocking() && e.target === canvas) {
          const tile = this._screenToTile(this._getCanvasPos(canvas, e));
          if (tile && tile.key !== this.cursorKey) {
            const validPlace = this.getActivePlacementTiles();
            if (!validPlace || validPlace.includes(tile.key)) {
              this.cursorKey = tile.key;
              global.PolyerisMenuAndHUD?.syncAll?.();
            }
          }
        }
      };
      const onMouseDown = (e) => {
        if (!this.mounted || e.button !== 0 || isSynth(e) || this._isModalBlocking()) return;
        this._pointerDown = true; this._dragged = false;
        this._downX = e.clientX; this._downY = e.clientY;
      };
      const onMouseUp = (e) => {
        if (!this.mounted || e.button !== 0 || isSynth(e)) return;
        const wasClick = this._pointerDown && !this._dragged;
        this._pointerDown = false; this._dragged = false;
        if (!wasClick || e.target !== canvas || this._isModalBlocking()) return;
        const tile = this._screenToTile(this._getCanvasPos(canvas, e));
        if (tile) this.handleBoardClick(tile);
      };
      const onTouchStart = (e) => {
        if (!this.mounted || e.touches.length !== 1 || this._isModalBlocking()) {
          this._pointerDown = false; this._dragged = true; return;
        }
        this._pointerDown = true; this._dragged = false;
        this._downX = e.touches[0].clientX; this._downY = e.touches[0].clientY;
      };
      const onTouchMove = (e) => {
        if (!this._pointerDown || e.touches.length !== 1) return;
        if (Math.hypot(e.touches[0].clientX - this._downX, e.touches[0].clientY - this._downY) > 7) this._dragged = true;
      };
      const onTouchEnd = (e) => {
        if (!this.mounted || !this._pointerDown) return;
        const wasTap = !this._dragged;
        this._pointerDown = false; this._dragged = false;
        if (!wasTap || this._isModalBlocking()) return;
        const tile = this._screenToTile(this._getCanvasPos(canvas, e));
        if (tile) this.handleBoardClick(tile);
      };
      const onDblClick = (e) => {
        if (!this.mounted || this._isModalBlocking()) return;
        const pos = this._getCanvasPos(canvas, e);
        const hit = this.engine.hitTestNode(this.engine.root, pos.x, pos.y);
        if (!hit || hit === this.engine.boardFrame || hit === this.engine.root) {
          this.resetCamera();
          global.AudioSynth?.playClick?.();
        }
      };

      canvas.addEventListener('mousemove', onMouseMove);
      canvas.addEventListener('mousedown', onMouseDown);
      global.addEventListener('mouseup', onMouseUp);
      canvas.addEventListener('touchstart', onTouchStart, { passive: true });
      canvas.addEventListener('touchmove', onTouchMove, { passive: true });
      canvas.addEventListener('touchend', onTouchEnd, { passive: true });
      canvas.addEventListener('dblclick', onDblClick);
      this._listeners = { onMouseMove, onMouseDown, onMouseUp, onTouchStart, onTouchMove, onTouchEnd, onDblClick };
    }

    _unbindCanvasEvents() {
      if (!this._boundCanvas || !this._listeners) return;
      const c = this._boundCanvas, l = this._listeners;
      c.removeEventListener('mousemove', l.onMouseMove);
      c.removeEventListener('mousedown', l.onMouseDown);
      global.removeEventListener('mouseup', l.onMouseUp);
      c.removeEventListener('touchstart', l.onTouchStart);
      c.removeEventListener('touchmove', l.onTouchMove);
      c.removeEventListener('touchend', l.onTouchEnd);
      c.removeEventListener('dblclick', l.onDblClick);
      this._boundCanvas = null;
      this._listeners = null;
    }

    handleBoardClick(tile) {
      const state = global.PolyerisState;
      const rules = global.PolyerisRules;
      if (!state || !rules || !state.gameStarted || state.gameOver) return false;

      const key = tile.key;
      const validPlace = this.getActivePlacementTiles();

      // Always move white cursor on click/tap (restricted to valid tiles during Recruit/Emergency placement)
      if (!validPlace || validPlace.includes(key)) {
        this.cursorKey = key;
      }

      const cell = state.getCell(key);
      if (!this._canLocalActOnBoard()) {
        if (!validPlace && !this.isInFlipBook() && state.gameStarted && !state.gameOver && !global.PolyerisTurnFX?.isBusy?.() && (!cell || !cell.piece)) {
          return this.toggleTargetMode();
        }
        global.PolyerisMenuAndHUD?.syncAll?.();
        return false;
      }

      const cur = state.getCurrentPlayer();
      if (!cur || cur.isNpc || cur.eliminated) return false;

      // 1. Recruit / Emergency King Zone Placement -> stage on valid tile (Place)
      if (validPlace) {
        if (validPlace.includes(key)) {
          return this.placeAtCursor();
        }
        global.AudioSynth?.playCancel?.();
        return false;
      }

      // 2a. Clicking the staged forward-diagonal destination again toggles Left <-> Right joint
      if (this.stagedMove && this.stagedMove.altStep1Key && key === this.stagedMove.toKey) {
        return this.placeAtCursor();
      }

      // 2b. If a piece is selected and not yet staged: clicking a legal destination stages it (Place)
      if (this.selectedKey && !this.stagedMove) {
        const move = this.legalMoves.find(m => m.toKey === key);
        if (move) {
          return this.placeAtCursor();
        }
        // Re-clicking the same paired tile cycles Both / Piece / Bard
        if (key === this.selectedKey && cell?.bard && !cell.bard.tombStone) {
          return this.cycleMoveMode();
        }
      }

      // 3. Clicking a friendly piece selects it (deactivates target mode if active)
      if (cell?.piece && !cell.piece.tombStone && cell.piece.owner === cur.slotIdx) {
        return this.selectAtCursor();
      }

      // 4. Empty tile click toggles Target mode as a shortcut (preserving any staged placement)
      if (!cell || !cell.piece) {
        return this.toggleTargetMode();
      }

      // Clicking elsewhere leaves white cursor there (useful in Target / hover inspection)
      if (this.selectedKey && !this.stagedMove) {
        this.clearSelection();
      }
      global.PolyerisMenuAndHUD?.syncAll?.();
      return false;
    }

    /**
     * Replays a compact remote Polyeris turn action from NetTurnLog through the full
     * PolyerisTurnFX animation pipeline (path highlight, 1 tile/HB snaps, diagonal midpoints,
     * 4-step layered Knight jumps, ripples, capture despawn, recruit spawn, and past-move trail).
     */
    playRemoteTurnAction(entry, onComplete = null) {
      const state = global.PolyerisState;
      const rules = global.PolyerisRules;
      const fx = global.PolyerisTurnFX;
      const act = entry?.action;
      if (!state || !rules || !act) {
        if (typeof onComplete === 'function') onComplete();
        return false;
      }

      this.clearSelection();
      state._replayingRemoteTurn = true;
      const finish = () => {
        if (state?._pendingCheckmateCaptures?.length > 0 && fx?.playPendingCheckmates) {
          this.clearSelection();
          this.invalidateBackground();
          global.PolyerisMenuAndHUD?.syncAll?.();
          fx.playPendingCheckmates(state, finish);
          return;
        }
        state._replayingRemoteTurn = false;
        this.clearSelection();
        this.invalidateBackground();
        this.syncCheckLockState();
        this.ensureValidCursor(true);
        this.syncViewToActivePlayer(false);
        global.PolyerisMenuAndHUD?.syncAll?.();
        if (typeof onComplete === 'function') onComplete();
      };

      if (act.kind === 'move') {
        const candidates = rules.getLegalMoves(act.fromKey, act.moveMode || 'single', state);
        const move = candidates.find(m => m.toKey === act.toKey) || Object.assign({}, act);
        const commitMove = () => {
          rules.executeMove(move, state);
          if (state.pendingPromotion) {
            rules.executePromotion(act.promoType || null, null, state);
          }
          finish();
        };
        if (fx?.playMoveCommit) {
          fx.playMoveCommit(move, commitMove);
          return true;
        }
        commitMove();
        return true;
      }

      if (act.kind === 'recruit' || act.kind === 'emergency_king') {
        const commitRecruit = () => {
          rules.executeRecruit(act.chosenType, act.tileKey, state);
          finish();
        };
        if (fx?.playRecruitCommit) {
          fx.playRecruitCommit(act, commitRecruit, { playFullSpawn: true });
          return true;
        }
        commitRecruit();
        return true;
      }

      if (act.kind === 'decline_rescue') {
        rules.declineEmergencyRescue(state);
        finish();
        return true;
      }

      finish();
      return false;
    }

    _afterActionCleanup() {
      const st = global.PolyerisState;
      const tfx = global.PolyerisTurnFX;
      if (st?._pendingCheckmateCaptures?.length > 0 && tfx?.playPendingCheckmates) {
        this.clearSelection();
        this.invalidateBackground();
        global.PolyerisMenuAndHUD?.syncAll?.();
        tfx.playPendingCheckmates(st, () => this._afterActionCleanup());
        return;
      }
      this.clearSelection();
      this.invalidateBackground();
      this.syncCheckLockState();
      this.ensureValidCursor(true);
      this.syncViewToActivePlayer(false);
      global.PolyerisMenuAndHUD?.syncAll?.();
      if (st?.gameOver) {
        if (st.endReason === 'draw') global.AudioSynth?.playGameOver?.();
        else global.AudioSynth?.playReward?.();
        global.PolyerisEndMatch?.scheduleVictoryPopup?.();
        return;
      }
      if (global.PolyerisState?.pendingPromotion) {
        global.PolyerisMenuAndHUD?.openPromotionChooser?.();
      } else {
        global.PolyerisNPC?.scheduleIfNeeded?.();
      }
    }

    // ========================================================================
    // OFFSCREEN 235-TILE HEXAGRAM CACHE & RENDER PIPELINE
    // ========================================================================
    _buildBackgroundCache(state, math, cState, bz) {
      if (typeof document === 'undefined') return;
      const hexR = this.baseHexRadius;
      const halfW = Math.ceil(19 * hexR) + 40;
      const halfH = Math.ceil(18 * hexR) + 40;
      const w = halfW * 2, h = halfH * 2;

      if (!this._bgCanvas) {
        this._bgCanvas = document.createElement('canvas');
        this._bgCtx = this._bgCanvas.getContext('2d');
      }
      if (this._bgCanvas.width !== w || this._bgCanvas.height !== h) {
        this._bgCanvas.width = w;
        this._bgCanvas.height = h;
      } else {
        this._bgCtx.clearRect(0, 0, w, h);
      }
      this._bgOrigin = { x: halfW, y: halfH };

      // Standard Puzzle neutral tile & active-sigil opacity settings
      const tBgOp = cState.tileBgOpacity ?? 0.20;
      const tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const tStepDec = cState.tileStepDecrement ?? 0.25;
      const tSteps = cState.tileInnerSteps ?? 3;
      const tStepThick = cState.tileStepThickness ?? 2.0;
      const effR = hexR - 1.5;

      const drawHex = (hx, hy, fillCol, glowCol, bgOp, borderOp) => {
        const verts = UNIT_HEX_CORNERS.map(c => ({ x: hx + effR * c.cos, y: hy + effR * c.sin }));
        if (bz) {
          bz.renderFrameBezel(this._bgCtx, verts, {
            bgColor: fillCol,
            bgOpacity: bgOp,
            strokeColor: glowCol,
            strokeOpacity: borderOp,
            innerHighlight: {
              enabled: true, color: glowCol, steps: tSteps, stepThickness: tStepThick,
              borderOpacity: borderOp, stepDecrement: tStepDec, zoom: 1.0, drawBoundaryLine: false
            }
          });
        } else {
          this._bgCtx.beginPath();
          verts.forEach((v, idx) => idx === 0 ? this._bgCtx.moveTo(v.x, v.y) : this._bgCtx.lineTo(v.x, v.y));
          this._bgCtx.closePath();
          this._bgCtx.fillStyle = fillCol;
          this._bgCtx.globalAlpha = bgOp;
          this._bgCtx.fill();
          this._bgCtx.strokeStyle = glowCol;
          this._bgCtx.globalAlpha = borderOp;
          this._bgCtx.lineWidth = 1.6;
          this._bgCtx.stroke();
          this._bgCtx.globalAlpha = 1.0;
        }
      };

      for (const tile of state.tiles.values()) {
        const { x, y } = math.hexToScreen(tile.q, tile.r, halfW, halfH, hexR);
        // Background cache holds ONLY neutral 235-tile grid so Zone tiles can cross-fade smoothly
        drawHex(x, y, 'rgba(15, 23, 42, 0.35)', 'rgba(56, 189, 248, 0.16)', tBgOp, tBorderOp);
      }
    }

    _computeZoneCacheKey(state, cState) {
      const isFull = state.isFullBoard ? (state.isFullBoard() ? 1 : 0) : 1;
      const tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const tStepDec = cState.tileStepDecrement ?? 0.25;
      const tSteps = cState.tileInnerSteps ?? 3;
      const tStepThick = cState.tileStepThickness ?? 2.0;
      const zSig = (state.zoneOwners || []).map((z) => {
        if (!z || z.state === 'neutral') return 'n';
        const owner = (z.ownerSlot !== null && z.ownerSlot !== undefined) ? state.getPlayer(z.ownerSlot) : null;
        return `${z.state}:${z.ownerSlot}:${z.originalColorKey || owner?.colorKey || ''}`;
      }).join(',');
      return `${isFull}|${tBorderOp}|${tStepDec}|${tSteps}|${tStepThick}|${zSig}`;
    }

    _buildZoneCache(state, math, cState, bz) {
      if (typeof document === 'undefined') return;
      const hexR = this.baseHexRadius;
      const halfW = Math.ceil(19 * hexR) + 40;
      const halfH = Math.ceil(18 * hexR) + 40;
      const w = halfW * 2, h = halfH * 2;

      if (!this._zoneCanvas) {
        this._zoneCanvas = document.createElement('canvas');
        this._zoneCtx = this._zoneCanvas.getContext('2d');
      }
      if (this._zoneCanvas.width !== w || this._zoneCanvas.height !== h) {
        this._zoneCanvas.width = w;
        this._zoneCanvas.height = h;
      } else {
        this._zoneCtx.clearRect(0, 0, w, h);
      }
      this._bgOrigin = { x: halfW, y: halfH };

      const tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const tStepDec = cState.tileStepDecrement ?? 0.25;
      const tSteps = cState.tileInnerSteps ?? 3;
      const tStepThick = cState.tileStepThickness ?? 2.0;
      const effR = hexR - 1.5;

      for (const tile of state.tiles.values()) {
        if (tile.zoneIdx < 0) continue;
        const zCol = this._getZoneTileColor(tile, state, math);
        if (!zCol) continue;
        const { x, y } = math.hexToScreen(tile.q, tile.r, halfW, halfH, hexR);
        const verts = UNIT_HEX_CORNERS.map(c => ({ x: x + effR * c.cos, y: y + effR * c.sin }));
        if (bz) {
          bz.renderFrameBezel(this._zoneCtx, verts, {
            bgColor: zCol, bgOpacity: 0, strokeColor: zCol, strokeOpacity: tBorderOp,
            innerHighlight: {
              enabled: true, color: zCol, steps: tSteps, stepThickness: tStepThick,
              borderOpacity: tBorderOp, stepDecrement: tStepDec, zoom: 1.0, drawBoundaryLine: false
            }
          });
        } else {
          this._zoneCtx.beginPath();
          verts.forEach((v, idx) => idx === 0 ? this._zoneCtx.moveTo(v.x, v.y) : this._zoneCtx.lineTo(v.x, v.y));
          this._zoneCtx.closePath();
          this._zoneCtx.strokeStyle = zCol;
          this._zoneCtx.globalAlpha = tBorderOp;
          this._zoneCtx.lineWidth = 1.6;
          this._zoneCtx.stroke();
          this._zoneCtx.globalAlpha = 1.0;
        }
      }
    }

    _getZoneTileColor(tile, state, math) {
      if (!tile || tile.zoneIdx < 0) return null;
      const zInfo = state.zoneOwners[tile.zoneIdx];
      if (!zInfo) return null;
      if (zInfo.state === 'active' && zInfo.ownerSlot !== null) {
        const owner = state.getPlayer(zInfo.ownerSlot);
        return owner ? state.getColorHex(owner.colorKey) : null;
      }
      if (zInfo.state === 'eliminated') {
        // 5 interior center tiles retain eliminated owner's color; outer 13 turn Seek-Gray
        if (math?.isEliminatedZoneCenterTile?.(tile)) {
          if (zInfo.originalColorKey) return state.getColorHex(zInfo.originalColorKey);
          const origOwner = state.getPlayer(zInfo.originalOwnerSlot ?? zInfo.ownerSlot);
          if (origOwner) return state.getColorHex(origOwner.colorKey);
        }
        return '#b8d1f4';
      }
      return null;
    }

    _getTileColors(tile, state) {
      const zCol = this._getZoneTileColor(tile, state, global.PolyerisBoardMath);
      if (zCol) return { fillCol: zCol, glowCol: zCol };
      return { fillCol: 'rgba(15, 23, 42, 0.35)', glowCol: 'rgba(56, 189, 248, 0.16)' };
    }

    _evalOvershootCurve(u) {
      if (u <= 0) return 0.0;
      if (u >= 1) return 1.0;
      const tPeak = 0.6;
      if (u <= tPeak) {
        const k = u / tPeak;
        return 1.20 * (1 - Math.pow(1 - k, 3));
      }
      const k = (u - tPeak) / (1 - tPeak);
      return 1.20 - 0.20 * (k * k * (3 - 2 * k));
    }

    startMatchStartAnim(onComplete = null, opts = {}) {
      this.matchEndAnim = null;
      const beatSec = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
      const isFull = global.PolyerisState?.isFullBoard ? global.PolyerisState.isFullBoard() : true;
      const maxRing = global.PolyerisBoardMath?.getBoardMetrics?.(isFull)?.maxRing ?? (isFull ? 10 : 8);
      const tileSpawnSec = beatSec * 3;
      const ringSpacingSec = beatSec * 0.45;
      const objectsFadeSec = beatSec * 2;
      const totalRingsTime = maxRing * ringSpacingSec + tileSpawnSec;
      this.matchStartAnim = {
        maxRing, elapsed: 0, tileSpawnSec, ringSpacingSec, objectsFadeSec,
        gsfDelaySec: beatSec, gsfPlayed: false, silent: !!opts.silent,
        totalRingsTime, totalDuration: totalRingsTime + objectsFadeSec,
        onComplete
      };
      this.invalidateBackground();
    }

    startMatchEndAnim(onComplete = null, opts = {}) {
      this.matchStartAnim = null;
      const beatSec = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
      const isFull = global.PolyerisState?.isFullBoard ? global.PolyerisState.isFullBoard() : true;
      const maxRing = global.PolyerisBoardMath?.getBoardMetrics?.(isFull)?.maxRing ?? (isFull ? 10 : 8);
      const objectsFadeSec = beatSec * 3;
      const tileSpawnSec = beatSec * 3;
      const ringSpacingSec = beatSec * 0.45;
      const despawnRingsDur = maxRing * ringSpacingSec + tileSpawnSec;
      this.matchEndAnim = {
        maxRing, elapsed: 0, objectsFadeSec, tileSpawnSec, ringSpacingSec,
        soundDelaySec: objectsFadeSec + beatSec, soundPlayed: false,
        useGSF: opts.useGSF !== false, silent: !!opts.silent,
        totalDuration: objectsFadeSec + despawnRingsDur,
        onComplete
      };
      this.invalidateBackground();
    }

    _getAnimatedTileScale(ring) {
      const start = this.matchStartAnim;
      if (start) {
        const localT = start.elapsed - ring * start.ringSpacingSec;
        if (localT <= 0) return 0.0;
        return this._evalOvershootCurve(localT / Math.max(0.016, start.tileSpawnSec));
      }
      const end = this.matchEndAnim;
      if (end) {
        if (end.elapsed <= end.objectsFadeSec) return 1.0;
        const ringOffset = Math.max(0, end.maxRing - ring) * end.ringSpacingSec;
        const localT = (end.elapsed - end.objectsFadeSec) - ringOffset;
        if (localT <= 0) return 1.0;
        const u = Math.min(1.0, localT / Math.max(0.016, end.tileSpawnSec));
        return this._evalOvershootCurve(1.0 - u);
      }
      return 1.0;
    }

    _getAnimatedObjectsAlpha() {
      const start = this.matchStartAnim;
      if (start) {
        if (start.elapsed <= start.totalRingsTime) return 0.0;
        return Math.min(1.0, (start.elapsed - start.totalRingsTime) / Math.max(0.016, start.objectsFadeSec));
      }
      const end = this.matchEndAnim;
      if (end) {
        if (end.elapsed >= end.objectsFadeSec) return 0.0;
        return Math.max(0.0, 1.0 - end.elapsed / Math.max(0.016, end.objectsFadeSec));
      }
      return 1.0;
    }

    _drawAnimatedTiles(ctx, state, math, cState, bz) {
      const hexR = this.baseHexRadius;
      const effR = hexR - 1.5;
      const tBgOp = cState.tileBgOpacity ?? 0.20, tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const tStepDec = cState.tileStepDecrement ?? 0.25, tSteps = cState.tileInnerSteps ?? 3, tStepThick = cState.tileStepThickness ?? 2.0;
      const zoneAlpha = this.getZoneLayerAlpha?.() ?? 1.0;
      const neutralFill = 'rgba(15, 23, 42, 0.35)';
      const neutralGlow = 'rgba(56, 189, 248, 0.16)';
      const verts = UNIT_HEX_CORNERS.map(c => ({ x: effR * c.cos, y: effR * c.sin }));

      ctx.save();
      ctx.translate(this.originX, this.originY);
      ctx.rotate(this.viewAngleRad);
      ctx.scale(this.zoom, this.zoom);

      for (const tile of state.tiles.values()) {
        const sc = this._getAnimatedTileScale(math.hexDistance(tile.q, tile.r));
        if (sc <= 0.001) continue;
        const { x, y } = math.hexToScreen(tile.q, tile.r, 0, 0, hexR);
        const zCol = (tile.zoneIdx >= 0 && zoneAlpha > 0.001) ? this._getZoneTileColor(tile, state, math) : null;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(sc, sc);
        if (bz) {
          bz.renderFrameBezel(ctx, verts, {
            bgColor: neutralFill, bgOpacity: tBgOp, strokeColor: neutralGlow, strokeOpacity: tBorderOp,
            innerHighlight: {
              enabled: true, color: neutralGlow, steps: tSteps, stepThickness: tStepThick,
              borderOpacity: tBorderOp, stepDecrement: tStepDec, zoom: 1.0, drawBoundaryLine: false
            }
          });
          if (zCol) {
            const zBorderOp = tBorderOp * zoneAlpha;
            bz.renderFrameBezel(ctx, verts, {
              bgColor: zCol, bgOpacity: 0, strokeColor: zCol, strokeOpacity: zBorderOp,
              innerHighlight: {
                enabled: true, color: zCol, steps: tSteps, stepThickness: tStepThick,
                borderOpacity: zBorderOp, stepDecrement: tStepDec, zoom: 1.0, drawBoundaryLine: false
              }
            });
          }
        } else {
          this._drawHighlightHex(ctx, 0, 0, effR, neutralFill, neutralGlow, tBgOp, tBorderOp, 1.6);
          if (zCol) {
            this._drawHighlightHex(ctx, 0, 0, effR, zCol, zCol, 0, tBorderOp * zoneAlpha, 1.6);
          }
        }
        ctx.restore();
      }
      ctx.restore();
    }

    _drawHighlightHex(ctx, x, y, hr, fillCol, strokeCol, fillOp, strokeOp, lineW = 2.5) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const vx = x + hr * UNIT_HEX_CORNERS[i].cos;
        const vy = y + hr * UNIT_HEX_CORNERS[i].sin;
        if (i === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      if (fillOp > 0.001) {
        ctx.fillStyle = fillCol;
        ctx.globalAlpha = fillOp;
        ctx.fill();
      }
      if (strokeOp > 0.001) {
        ctx.strokeStyle = strokeCol;
        ctx.globalAlpha = strokeOp;
        ctx.lineWidth = lineW;
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawBezelHex(ctx, x, y, hr, colorHex, bgOp, borderOp, cState, bz, alphaScale = 1.0) {
      if (alphaScale <= 0.001) return;
      const tStepDec = cState.tileStepDecrement ?? 0.25;
      const tSteps = cState.tileInnerSteps ?? 3;
      const tStepThick = cState.tileStepThickness ?? 2.0;
      const effBg = bgOp * alphaScale;
      const effBorder = borderOp * alphaScale;
      if (bz) {
        const verts = UNIT_HEX_CORNERS.map(c => ({ x: x + hr * c.cos, y: y + hr * c.sin }));
        bz.renderFrameBezel(ctx, verts, {
          bgColor: colorHex,
          bgOpacity: effBg,
          strokeColor: colorHex,
          strokeOpacity: effBorder,
          innerHighlight: {
            enabled: true, color: colorHex, steps: tSteps, stepThickness: tStepThick,
            borderOpacity: effBorder, stepDecrement: tStepDec, zoom: this.zoom, drawBoundaryLine: false
          }
        });
      } else {
        this._drawHighlightHex(ctx, x, y, hr, colorHex, colorHex, effBg, effBorder, Math.max(1.5, 2.0 * this.zoom));
      }
    }

    /**
     * Renders two counter-rotating tile-sized white hexagon borders centered at `pt`.
     */
    _drawSpinningWhiteHexPair(ctx, pt, effR, cState, bz, alpha = 1.0) {
      if (!pt || alpha <= 0.001) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const h1Sec = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
      if (!this._castleAnimStartMs) this._castleAnimStartMs = now;
      const ang = Math.max(0, (now - this._castleAnimStartMs) * 0.001) * ((24 * Math.PI / 180) / h1Sec);
      for (const dir of [1, -1]) {
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(dir * ang);
        this._drawBezelHex(ctx, 0, 0, effR, '#ffffff', 0, 1.0, cState, bz, alpha);
        ctx.restore();
      }
    }

    /**
     * Renders two counter-rotating tile-sized white hexagon borders over eligible Rook Castling destinations.
     */
    _drawCastlingIndicators(ctx, proj, effR, cState, bz) {
      if (!this.selectedKey || this.stagedMove || this._committingPreview || this.isInRecruitPlacementMode?.()) return;
      if (this.highlightMode === 'target' && !this._inCheckLockActive) return;
      if (!Array.isArray(this.legalMoves) || !this.legalMoves.some(m => m?.isCastling)) return;

      for (let i = 0; i < this.legalMoves.length; i++) {
        const m = this.legalMoves[i];
        if (!m?.isCastling) continue;
        const pt = proj(m.toKey);
        if (pt) this._drawSpinningWhiteHexPair(ctx, pt, effR, cState, bz, 1.0);
      }
    }

    /**
     * Renders the attached Pawn/Bard forward direction chevron using highlighted-tile bezel style.
     * Outer 3 vertices form a regular (equilateral) triangle from connected tile-edge midpoints to
     * front apex (-1.5R), while the 4th inner crotch is anchored at the tile's forward vertex (-R).
     */
    _getOrBuildChevronSprite(colorHex, cState, bz, math) {
      if (typeof document === 'undefined' || !math?.getForwardVertexPose) return null;
      if (!this._chevronCache) this._chevronCache = new Map();
      const tBgOp = cState.tileBgOpacity ?? 0.20;
      const tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const tStepDec = cState.tileStepDecrement ?? 0.25;
      const tSteps = cState.tileInnerSteps ?? 3;
      const tStepThick = cState.tileStepThickness ?? 2.0;
      const spriteR = 64;
      const key = `${colorHex}|${tBgOp}|${tBorderOp}|${tStepDec}|${tSteps}|${tStepThick}|${bz ? 1 : 0}`;
      const cached = this._chevronCache.get(key);
      if (cached) return cached;

      const pose = math.getForwardVertexPose(0, spriteR, 0);
      const pad = Math.ceil(tSteps * tStepThick * 2 + 12);
      const halfW = Math.ceil(Math.abs(pose.halfBase) + pad);
      const minY = Math.min(0, pose.apexOffset, pose.wingOffset) - pad;
      const maxY = Math.max(0, pose.apexOffset, pose.wingOffset) + pad;
      const w = halfW * 2;
      const h = Math.ceil(maxY - minY);
      const anchorX = halfW;
      const anchorY = -minY;

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const sCtx = canvas.getContext('2d');
      if (!sCtx) return null;

      const verts = [
        { x: 0,              y: pose.apexOffset },
        { x: pose.halfBase,  y: pose.wingOffset },
        { x: 0,              y: 0 },
        { x: -pose.halfBase, y: pose.wingOffset }
      ];
      sCtx.save();
      sCtx.translate(anchorX, anchorY);
      if (bz) {
        bz.renderFrameBezel(sCtx, verts, {
          bgColor: colorHex, bgOpacity: tBgOp, strokeColor: colorHex, strokeOpacity: tBorderOp,
          innerHighlight: {
            enabled: true, color: colorHex, steps: tSteps, stepThickness: tStepThick,
            borderOpacity: tBorderOp, stepDecrement: tStepDec, zoom: spriteR / Math.max(1, this.baseHexRadius || 30), drawBoundaryLine: false
          }
        });
      } else {
        sCtx.beginPath();
        sCtx.moveTo(verts[0].x, verts[0].y);
        for (let i = 1; i < verts.length; i++) sCtx.lineTo(verts[i].x, verts[i].y);
        sCtx.closePath();
        sCtx.fillStyle = colorHex; sCtx.globalAlpha = tBgOp; sCtx.fill();
        sCtx.strokeStyle = colorHex; sCtx.globalAlpha = tBorderOp; sCtx.lineWidth = 3.0; sCtx.stroke();
      }
      sCtx.restore();

      if (this._chevronCache.size >= 48) this._chevronCache.clear();
      const entry = { canvas, anchorX, anchorY, spriteR };
      this._chevronCache.set(key, entry);
      return entry;
    }

    _drawForwardChevron(ctx, pieceX, pieceY, effR, homeZoneIdx, colorHex, cState, bz, math, alphaScale = 1.0) {
      if (!math || alphaScale <= 0.001) return;
      const pose = math.getForwardVertexPose(homeZoneIdx, effR, this.viewAngleRad);
      const sprite = this._getOrBuildChevronSprite(colorHex, cState, bz, math);
      if (sprite) {
        ctx.save();
        ctx.translate(pieceX + pose.dx, pieceY + pose.dy);
        ctx.rotate(pose.rotRad);
        if (alphaScale < 0.999) ctx.globalAlpha *= alphaScale;
        const sc = effR / sprite.spriteR;
        ctx.drawImage(sprite.canvas, -sprite.anchorX * sc, -sprite.anchorY * sc, sprite.canvas.width * sc, sprite.canvas.height * sc);
        ctx.restore();
        return;
      }

      const tBgOp = (cState.tileBgOpacity ?? 0.20) * alphaScale;
      const tBorderOp = (cState.tileBorderOpacity ?? 0.60) * alphaScale;
      const tStepDec = cState.tileStepDecrement ?? 0.25;
      const tSteps = cState.tileInnerSteps ?? 3;
      const tStepThick = cState.tileStepThickness ?? 2.0;

      ctx.save();
      ctx.translate(pieceX + pose.dx, pieceY + pose.dy);
      ctx.rotate(pose.rotRad);
      const verts = [
        { x: 0,              y: pose.apexOffset },
        { x: pose.halfBase,  y: pose.wingOffset },
        { x: 0,              y: 0 },
        { x: -pose.halfBase, y: pose.wingOffset }
      ];
      if (bz) {
        bz.renderFrameBezel(ctx, verts, {
          bgColor: colorHex,
          bgOpacity: tBgOp,
          strokeColor: colorHex,
          strokeOpacity: tBorderOp,
          innerHighlight: {
            enabled: true, color: colorHex, steps: tSteps, stepThickness: tStepThick,
            borderOpacity: tBorderOp, stepDecrement: tStepDec, zoom: this.zoom, drawBoundaryLine: false
          }
        });
      } else {
        ctx.beginPath();
        ctx.moveTo(verts[0].x, verts[0].y);
        for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
        ctx.closePath();
        ctx.fillStyle = colorHex;
        ctx.globalAlpha = tBgOp;
        ctx.fill();
        ctx.strokeStyle = colorHex;
        ctx.globalAlpha = tBorderOp;
        ctx.lineWidth = Math.max(1.2, 1.8 * this.zoom);
        ctx.stroke();
      }
      ctx.restore();
    }

    _getStagedConquestPreview(state) {
      if (!state?.settings?.kingMigration) return null;
      const mv = this.stagedMove || this._committingPreview?.move;
      if (!mv || mv.pieceType !== 'king') return null;
      const tile = state.tiles.get(mv.toKey);
      if (!tile || tile.zoneIdx < 0) return null;
      const player = state.getPlayer(mv.ownerSlot);
      if (!player || player.homeZone === tile.zoneIdx) return null;
      const zInfo = state.zoneOwners?.[tile.zoneIdx];
      if (!zInfo || zInfo.state === 'active') return null;
      const elimSlot = (zInfo.state === 'eliminated' && zInfo.ownerSlot !== null && zInfo.ownerSlot !== undefined)
        ? zInfo.ownerSlot
        : null;
      return { ownerSlot: mv.ownerSlot, newZone: tile.zoneIdx, elimSlot, player };
    }

    /**
     * Draws an attached forward chevron if the rendered CheTo is a live Pawn, Bard, or paired Bard.
     */
    drawChetoForwardChevron(ctx, pieceX, pieceY, effR, pieceType, hasBard, isTombstoned, owner, state, cState, bz, math, alphaScale = 1.0, homeZoneOverride = null) {
      if (!owner || isTombstoned) return;
      if (pieceType !== 'pawn' && pieceType !== 'bard' && !hasBard) return;
      const colorHex = state ? state.getColorHex(owner.colorKey) : '#38bdf8';
      const zoneIdx = (homeZoneOverride !== null && homeZoneOverride !== undefined) ? homeZoneOverride : owner.homeZone;
      this._drawForwardChevron(ctx, pieceX, pieceY, effR, zoneIdx, colorHex, cState, bz, math, alphaScale);
    }

    /**
     * Computes individual legal path highlights for:
     *   - Staged move preview (paths originating from `stagedMove.toKey`), OR
     *   - Selected CheTo (`legalMoves` from `selectedKey`), OR
     *   - Any hovered non-tombstoned CheTo under `cursorKey` (friendly or opponent).
     * All highlighted tiles (including opponent capture & en passant targets) use `ownerHex`.
     * Returns Map<tileKey, { colorHex }>.
     */
    _computeHoverPathMap(state, rules) {
      const outEmpty = new Map();
      if (!state || !rules || this.isInRecruitPlacementMode()) return outEmpty;
      // Normal Target mode hides hover, selected, and staged paths for clearer threat inspection
      if (this.highlightMode === 'target' && !this._inCheckLockActive) return outEmpty;

      const curCell = this.cursorKey ? state.getCell(this.cursorKey) : null;
      const curSig = curCell?.piece
        ? `${curCell.piece.id}:${curCell.piece.type}:${curCell.piece.owner}:${curCell.piece.tombStone ? 1 : 0}:${curCell.bard?.id || 0}`
        : '';
      const stagedSig = this.stagedMove
        ? `${this.stagedMove.fromKey}>${this.stagedMove.toKey}:${this.stagedMove.step1Key || ''}:${this.stagedPreviewMoves?.length || 0}`
        : (this._committingPreview ? `c:${this._committingPreview.fromKey}>${this._committingPreview.toKey}:${this._committingPreview.moves?.length || 0}` : '');
      const cacheKey = `${this._hoverRev || 0}|${this.highlightMode}|${this._inCheckLockActive ? 1 : 0}|${state.turnNumber}|${state.board.size}|${state.getCurrentSlot()}|${this.flipBookIdx ?? ''}|${state.enPassantTarget?.skipKey || ''}|${stagedSig}|${this.selectedKey || ''}|${this.selectedMoveMode || ''}|${this.legalMoves?.length || 0}|${this.cursorKey || ''}|${curSig}`;
      if (this._hoverPathCacheKey === cacheKey && this._hoverPathCacheMap) {
        return this._hoverPathCacheMap;
      }

      const out = new Map();
      let sourceOwnerSlot = null;
      let movesToShow = null;

      if (this.stagedMove) {
        sourceOwnerSlot = this.stagedMove.ownerSlot;
        movesToShow = this.stagedPreviewMoves || [];
      } else if (this._committingPreview) {
        sourceOwnerSlot = this._committingPreview.ownerSlot;
        movesToShow = this._committingPreview.moves || [];
      } else if (this.selectedKey) {
        const sc = state.getCell(this.selectedKey);
        if (sc?.piece && !sc.piece.tombStone) {
          sourceOwnerSlot = sc.piece.owner;
          movesToShow = this.legalMoves || [];
        }
      } else if (this.cursorKey) {
        const hc = curCell;
        if (hc?.piece && !hc.piece.tombStone) {
          sourceOwnerSlot = hc.piece.owner;
          const legalModes = rules.getLegalMoveModes
            ? rules.getLegalMoveModes(this.cursorKey, sourceOwnerSlot, state)
            : rules.getAvailableMoveModes(this.cursorKey, sourceOwnerSlot, state);
          const mode = legalModes.includes('pair') ? 'pair' : (legalModes[0] || 'single');
          movesToShow = rules.getLegalMoves(this.cursorKey, mode, state);
        }
      }

      if (sourceOwnerSlot !== null && movesToShow && movesToShow.length) {
        const owner = state.getPlayer(sourceOwnerSlot);
        if (owner) {
          const ownerHex = state.getColorHex(owner.colorKey);
          const strong = !!(this.stagedMove || this.selectedKey || (sourceOwnerSlot !== state.getCurrentSlot()));

          for (let i = 0; i < movesToShow.length; i++) {
            const m = movesToShow[i];
            const tilesToHighlight = m.isKnightLeap
              ? [m.toKey]
              : (rules.getMovePathTiles ? rules.getMovePathTiles(m, state).slice(1) : [m.toKey]);
            for (let j = 0; j < tilesToHighlight.length; j++) {
              const tk = tilesToHighlight[j];
              if (!state.tiles.has(tk)) continue;
              if (!out.has(tk)) {
                out.set(tk, { colorHex: ownerHex, strong });
              }
            }
          }
        }
      }

      this._hoverPathCacheKey = cacheKey;
      this._hoverPathCacheMap = out;
      return out;
    }

    /**
     * Computes Target Mode / Check Lock winning tile colors using exact overlap rules:
     *   1. Occupied threatening CheTo tiles keep their own piece's highlight.
     *   2. Knight path tiles overrule empty tiles against line/pawn paths (Knight vs Knight by turn order).
     *   3. Line/step/pawn paths fill remaining empty tiles by turn order.
     * When `excludeOwnerSlot` is set (Check Target mode), defender paths belonging to that slot are omitted.
     */
    _computeTargetTileColors(targetKey, state, rules, excludeOwnerSlot = null) {
      const tileMap = new Map();
      if (!targetKey || !state || !rules) return tileMap;
      const rawThreats = rules.getTargetThreatsForTile ? rules.getTargetThreatsForTile(targetKey, state) : [];
      const threats = (excludeOwnerSlot !== null && excludeOwnerSlot !== undefined)
        ? rawThreats.filter(th => th.ownerSlot !== excludeOwnerSlot)
        : rawThreats;
      if (!threats.length) return tileMap;

      // Pass 1: Lock each threatening CheTo's own occupied tile
      for (let i = 0; i < threats.length; i++) {
        const th = threats[i];
        if (!tileMap.has(th.fromKey)) {
          tileMap.set(th.fromKey, { colorHex: th.colorHex, lockedOccupied: true });
        }
      }

      // Pass 2: Knight paths (ordered by turnOrderIdx -> first writer wins empty tiles)
      for (let i = 0; i < threats.length; i++) {
        const th = threats[i];
        if (!th.isKnight) continue;
        for (let j = 0; j < th.pathTiles.length; j++) {
          const tk = th.pathTiles[j];
          if (!state.tiles.has(tk)) continue;
          if (!tileMap.has(tk)) {
            tileMap.set(tk, { colorHex: th.colorHex, lockedOccupied: false });
          }
        }
      }

      // Pass 3: Line / step / Pawn paths (ordered by turnOrderIdx -> never overwrite occupied or Knight)
      for (let i = 0; i < threats.length; i++) {
        const th = threats[i];
        if (th.isKnight) continue;
        for (let j = 0; j < th.pathTiles.length; j++) {
          const tk = th.pathTiles[j];
          if (!state.tiles.has(tk)) continue;
          if (!tileMap.has(tk)) {
            tileMap.set(tk, { colorHex: th.colorHex, lockedOccupied: false });
          }
        }
      }

      return tileMap;
    }

    renderInsideFrame(ctx, localOriginX = 0, localOriginY = 0, boardFrameNode = null) {
      const state = global.PolyerisState;
      const math = global.PolyerisBoardMath;
      const rules = global.PolyerisRules;
      const chetoRender = global.ChetoRenderer;
      const turnFX = global.PolyerisTurnFX;
      if (!ctx || !state || !math) return;

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const dt = this._lastFrameMs ? Math.min(0.1, Math.max(0.001, (now - this._lastFrameMs) * 0.001)) : 0.016;
      this._lastFrameMs = now;
      this._pulseTime += dt * 3.0;

      // Sync camera lerp with COSMOS_STATE (BoardCameraController pan & zoom)
      const cState = global.COSMOS_STATE || {};
      if (typeof cState.targetZoom === 'number') this.targetZoom = cState.targetZoom;
      if (typeof cState.targetPanX === 'number') this.targetPanX = cState.targetPanX;
      if (typeof cState.targetPanY === 'number') this.targetPanY = cState.targetPanY;

      const lerp = Math.min(1.0, 14.0 * dt);
      this.zoom += (this.targetZoom - this.zoom) * lerp;
      this.panX += (this.targetPanX - this.panX) * lerp;
      this.panY += (this.targetPanY - this.panY) * lerp;
      cState.zoom = this.zoom; cState.panX = this.panX; cState.panY = this.panY;

      // 8 H-Beat pass-and-play board rotation (any non-zero rotation completes in 8-HB)
      if (this._rotAnim) {
        this._rotAnim.elapsedSec += dt;
        const u = Math.min(1.0, this._rotAnim.elapsedSec / Math.max(0.016, this._rotAnim.durationSec));
        const eased = u < 0.5 ? (4 * u * u * u) : (1 - Math.pow(-2 * u + 2, 3) / 2);
        this.viewAngleRad = this._rotAnim.startRad + this._rotAnim.deltaRad * eased;
        if (u >= 1.0) {
          this.viewAngleRad = this._rotAnim.targetRad;
          this._rotAnim = null;
          global.PolyerisMenuAndHUD?.syncAll?.();
          global.PolyerisNPC?.scheduleIfNeeded?.();
        }
      } else {
        this.viewAngleRad = this.targetViewAngleRad;
      }

      this.originX = localOriginX + this.panX;
      this.originY = localOriginY + this.panY;
      this.hexRadius = this.baseHexRadius * this.zoom;

      // Do not render board or CheTos before a match starts (unless a start/end animation is running)
      if (!state.gameStarted && !this.matchStartAnim && !this.matchEndAnim) return;

      // Update check-lock, cursor validity, 3-HB highlight cross-fades & Phase 4 turn FX
      if (state.gameStarted && !this.matchStartAnim && !this.matchEndAnim) {
        this.syncCheckLockState();
        this.ensureValidCursor(false);
        this._updateCrossFades(dt);
        turnFX?.update?.(dt);
      }

      const tBgOp = cState.tileBgOpacity ?? 0.20;
      const tBorderOp = cState.tileBorderOpacity ?? 0.60;

      // 1. Animated Match Start / End Ring-Wave OR Cached neutral 235-tile hexagram base
      const bz = global.HexBezelRenderer;
      if (this.matchStartAnim) {
        const anim = this.matchStartAnim;
        anim.elapsed += dt;
        if (!anim.gsfPlayed && anim.elapsed >= anim.gsfDelaySec) {
          anim.gsfPlayed = true;
          if (!anim.silent) global.AudioSynth?.playGameStartFinish?.();
        }
        this._drawAnimatedTiles(ctx, state, math, cState, bz);
        if (anim.elapsed >= anim.totalDuration) {
          const cb = anim.onComplete;
          this.matchStartAnim = null;
          this.invalidateBackground();
          if (typeof cb === 'function') cb();
        }
      } else if (this.matchEndAnim) {
        const anim = this.matchEndAnim;
        anim.elapsed += dt;
        if (!anim.soundPlayed && anim.elapsed >= anim.soundDelaySec) {
          anim.soundPlayed = true;
          if (!anim.silent) {
            if (anim.useGSF) global.AudioSynth?.playGameStartFinish?.();
            else global.AudioSynth?.playGameOver?.();
          }
        }
        this._drawAnimatedTiles(ctx, state, math, cState, bz);
        if (anim.elapsed >= anim.totalDuration) {
          const cb = anim.onComplete;
          this.matchEndAnim = null;
          this.invalidateBackground();
          if (typeof cb === 'function') cb();
          return;
        }
      } else {
        const isFull = state.isFullBoard ? (state.isFullBoard() ? 1 : 0) : 1;
        const bgKey = `neutral_${isFull}_${tBgOp}_${tBorderOp}`;
        if (this._bgKey !== bgKey || !this._bgCanvas) {
          this._buildBackgroundCache(state, math, cState, bz);
          this._bgKey = bgKey;
        }
        if (this._bgCanvas) {
          ctx.save();
          ctx.translate(this.originX, this.originY);
          ctx.rotate(this.viewAngleRad);
          ctx.scale(this.zoom, this.zoom);
          ctx.drawImage(this._bgCanvas, -this._bgOrigin.x, -this._bgOrigin.y);
          ctx.restore();
        }
      }

      const objAlpha = this._getAnimatedObjectsAlpha();
      if (objAlpha <= 0.001) return;

      const effR = Math.max(4, this.hexRadius - 1.5);
      const backBgOp = Math.min(1.0, tBgOp + 0.20);
      const backBorderOp = Math.min(1.0, tBorderOp + 0.20);
      const pulse = 0.55 + 0.35 * Math.sin(this._pulseTime);
      const proj = (key) => {
        const t = state.tiles.get(key);
        return t ? math.hexToViewScreen(t.q, t.r, this.originX, this.originY, this.hexRadius, this.viewAngleRad) : null;
      };

      ctx.save();
      if (objAlpha < 0.999) ctx.globalAlpha *= objAlpha;

      // Pre-compute individual hover / selected / staged path map (used for Zone overrule vs stack)
      const hoverPathMap = this._computeHoverPathMap(state, rules);

      // 2. Zone Tiles + Persistent Past-Move Trails (fade together at zoneAlpha)
      const zoneAlpha = this.getZoneLayerAlpha();
      if (zoneAlpha > 0.001) {
        // 2a. Colored Zone tiles (cached offscreen canvas drawn in 1 drawImage; skipped during start/end anim)
        if (!this.matchStartAnim && !this.matchEndAnim) {
          const zKey = this._computeZoneCacheKey(state, cState);
          if (this._zoneKey !== zKey || !this._zoneCanvas) {
            this._buildZoneCache(state, math, cState, bz);
            this._zoneKey = zKey;
          }
          if (this._zoneCanvas && this._bgOrigin) {
            const punchHexes = [];
            if (hoverPathMap.size > 0) {
              hoverPathMap.forEach((hp, tk) => {
                const tile = state.tiles.get(tk);
                if (!tile || tile.zoneIdx < 0) return;
                const zCol = this._getZoneTileColor(tile, state, math);
                if (zCol && hp.colorHex.toLowerCase() !== zCol.toLowerCase()) {
                  const pt = proj(tk);
                  if (pt) punchHexes.push(pt);
                }
              });
            }
            ctx.save();
            ctx.globalAlpha *= zoneAlpha;
            if (punchHexes.length > 0) {
              const pad = 4000;
              const punchR = Math.max(4, (this.baseHexRadius - 1.5) * this.zoom + 1.5);
              const cosA = Math.cos(this.viewAngleRad), sinA = Math.sin(this.viewAngleRad);
              ctx.beginPath();
              ctx.rect(this.originX - pad, this.originY - pad, pad * 2, pad * 2);
              for (let i = 0; i < punchHexes.length; i++) {
                const p = punchHexes[i];
                for (let c = 0; c < 6; c++) {
                  const lx = punchR * UNIT_HEX_CORNERS[c].cos;
                  const ly = punchR * UNIT_HEX_CORNERS[c].sin;
                  const vx = p.x + lx * cosA - ly * sinA;
                  const vy = p.y + lx * sinA + ly * cosA;
                  if (c === 0) ctx.moveTo(vx, vy);
                  else ctx.lineTo(vx, vy);
                }
                ctx.closePath();
              }
              ctx.clip('evenodd');
            }
            ctx.translate(this.originX, this.originY);
            ctx.rotate(this.viewAngleRad);
            ctx.scale(this.zoom, this.zoom);
            ctx.drawImage(this._zoneCanvas, -this._bgOrigin.x, -this._bgOrigin.y);
            ctx.restore();
          }
        }

        // 2b. Persistent Past-Move Paths + Live Placed/Committing Recruit Spinners
        const pastEntries = Array.isArray(state.pastMovePaths) ? state.pastMovePaths.slice().sort((a, b) => (a.seq || 0) - (b.seq || 0)) : [];
        const pastTileMap = new Map();
        const recruitKeys = new Set();
        const addPastTiles = (arr, colHex) => {
          if (!Array.isArray(arr)) return;
          for (let j = 0; j < arr.length; j++) {
            const tk = arr[j];
            if (state.tiles.has(tk)) pastTileMap.set(tk, colHex);
          }
        };
        for (let i = 0; i < pastEntries.length; i++) {
          const ent = pastEntries[i];
          if (!ent) continue;
          addPastTiles(ent.tiles, ent.colorHex);
          if (Array.isArray(ent.extraPaths)) {
            for (let p = 0; p < ent.extraPaths.length; p++) addPastTiles(ent.extraPaths[p], ent.colorHex);
          }
          if (ent.isRecruit && Array.isArray(ent.tiles)) {
            for (let j = 0; j < ent.tiles.length; j++) {
              if (state.tiles.has(ent.tiles[j])) recruitKeys.add(ent.tiles[j]);
            }
          }
        }
        if (this.stagedRecruit?.tileKey && state.tiles.has(this.stagedRecruit.tileKey)) {
          const curP = state.getCurrentPlayer();
          if (curP) pastTileMap.set(this.stagedRecruit.tileKey, state.getColorHex(curP.colorKey));
          recruitKeys.add(this.stagedRecruit.tileKey);
        }
        if (turnFX?.activeRecruit?.tileKey && state.tiles.has(turnFX.activeRecruit.tileKey)) {
          if (turnFX.activeRecruit.colorHex) pastTileMap.set(turnFX.activeRecruit.tileKey, turnFX.activeRecruit.colorHex);
          recruitKeys.add(turnFX.activeRecruit.tileKey);
        }
        pastTileMap.forEach((pCol, tk) => {
          const hp = hoverPathMap.get(tk);
          if (hp && hp.colorHex.toLowerCase() !== pCol.toLowerCase()) return;
          const pt = proj(tk);
          if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, pCol, 0, tBorderOp, cState, bz, zoneAlpha);
        });
        recruitKeys.forEach((tk) => {
          const pt = proj(tk);
          if (pt) this._drawSpinningWhiteHexPair(ctx, pt, effR, cState, bz, zoneAlpha);
        });
      }

      // 3. 3-HB Multi-Layer Cross-Fade Highlights (Button 2 Threat Map & Button 4 Target / Check Lock)
      const fadeLayers = this.getActiveFadeLayers();
      for (let li = 0; li < fadeLayers.length; li++) {
        const layer = fadeLayers[li];
        if (!layer || layer.alpha <= 0.001) continue;

        if (layer.kind === 'threat_map' && rules?.getPlayerThreatMap) {
          const owner = state.getPlayer(layer.slotIdx);
          if (!owner || owner.eliminated) continue;
          const ownHex = state.getColorHex(owner.colorKey);
          const tmap = rules.getPlayerThreatMap(layer.slotIdx, state);
          tmap.empty.forEach((tk) => {
            const pt = proj(tk);
            if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, ownHex, backBgOp, backBorderOp, cState, bz, layer.alpha);
          });
          tmap.friendly.forEach((tk) => {
            const pt = proj(tk);
            if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, ownHex, backBgOp, backBorderOp, cState, bz, layer.alpha);
          });
          tmap.enemy.forEach((_oppSlot, tk) => {
            const pt = proj(tk);
            if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, ownHex, backBgOp, backBorderOp, cState, bz, layer.alpha);
          });
        } else if (layer.kind === 'target') {
          const isCheckLayer = (layer.slotIdx !== null && layer.slotIdx !== undefined);
          const targetKey = this._inCheckLockActive
            ? state.findKingTile(state.getCurrentSlot())
            : this.cursorKey;
          const targetMap = this._computeTargetTileColors(targetKey, state, rules, isCheckLayer ? layer.slotIdx : null);
          targetMap.forEach((info, tk) => {
            const pt = proj(tk);
            if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, info.colorHex, backBgOp, backBorderOp, cState, bz, layer.alpha);
          });
        }
      }

      // 4. Individual Hover / Selected / Staged Paths (drawn ON TOP of Zone tiles & Check Target paths)
      hoverPathMap.forEach((info, tk) => {
        const pt = proj(tk);
        if (pt) {
          const pathBgOp = info.strong ? backBgOp : tBgOp;
          const pathBorderOp = info.strong ? backBorderOp : tBorderOp;
          this._drawBezelHex(ctx, pt.x, pt.y, effR, info.colorHex, pathBgOp, pathBorderOp, cState, bz, 1.0);
        }
      });

      // Castling availability indicators (counter-rotating white hexagon borders when Rook selected)
      this._drawCastlingIndicators(ctx, proj, effR, cState, bz);

      // Selected origin subtle marker
      if (this.selectedKey) {
        const ps = proj(this.selectedKey);
        if (ps) this._drawHighlightHex(ctx, ps.x, ps.y, effR, '#ffffff', '#ffffff', 0.12, 0.78, Math.max(1.8, 2.2 * this.zoom));
      }

      // 5. Recruit / Emergency King valid home-zone placement tiles
      const homeTargets = this.getActivePlacementTiles();
      if (homeTargets && homeTargets.length > 0) {
        const curP = state.getCurrentPlayer();
        const pCol = curP ? state.getColorHex(curP.colorKey) : '#fff700';
        for (let i = 0; i < homeTargets.length; i++) {
          const pt = proj(homeTargets[i]);
          if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, pCol, tBgOp * (0.9 + 0.35 * pulse), Math.min(1, tBorderOp * 1.35), cState, bz, 1.0);
        }
      }

      // 6. White Tile Cursor (always highlighted white)
      if (this.cursorKey && state.tiles.has(this.cursorKey)) {
        const pc = proj(this.cursorKey);
        if (pc) {
          this._drawBezelHex(ctx, pc.x, pc.y, effR, '#ffffff', 0.18, 0.95, cState, bz, 1.0);
          this._drawHighlightHex(ctx, pc.x, pc.y, effR, '#ffffff', '#ffffff', 0.0, 0.98, Math.max(2.0, 2.6 * this.zoom));
        }
      }

      // 7. Phase 4 FX Under-CheTo Pass (active commit path highlight & ripples)
      turnFX?.renderUnderChetos?.(ctx, this, state, math, cState, bz, effR);

      // 8. Pawn / Bard Forward Direction Chevron Indicators (layered directly under CheTos)
      const conquestPreview = this._getStagedConquestPreview(state);
      const tLog = global.NetTurnLog;
      if (tLog && tLog.gameId === 'polyeris' && tLog.active) tLog.update();
      for (const [key, cell] of state.board.entries()) {
        if (!cell || !cell.piece) continue;
        if (turnFX?.isTileHidden?.(key)) continue;
        const tAlpha = (tLog && tLog.gameId === 'polyeris') ? tLog.getTileAlpha(key) : 1.0;
        if (tAlpha <= 0.001) continue;
        if (cell.piece.tombStone) {
          if (conquestPreview && conquestPreview.elimSlot !== null && cell.piece.owner === conquestPreview.elimSlot) {
            const pt = proj(key);
            if (pt) {
              this.drawChetoForwardChevron(ctx, pt.x, pt.y, effR, cell.piece.type, !!cell.bard, false, conquestPreview.player, state, cState, bz, math, tAlpha * 0.65, conquestPreview.newZone);
            }
          }
          continue;
        }
        const origOv = turnFX?.getOriginOverride?.(key);
        const effType = origOv ? origOv.pieceType : cell.piece.type;
        const effBard = origOv ? !!origOv.bardMode : !!(cell.bard && !cell.bard.tombStone);
        const owner = origOv?.owner || state.getPlayer(cell.piece.owner);
        const previewZone = (conquestPreview && owner && owner.slotIdx === conquestPreview.ownerSlot) ? conquestPreview.newZone : null;
        const pt = proj(key);
        if (pt) {
          this.drawChetoForwardChevron(ctx, pt.x, pt.y, effR, effType, effBard, false, owner, state, cState, bz, math, tAlpha, previewZone);
        }
      }

      // 9. Live Board CheTos (with NetTurnLog fade + Phase 4 stepping exclusions)
      if (chetoRender) {
        if (tLog && tLog.gameId === 'polyeris' && tLog.active && tLog.fadeOutItems?.length > 0) {
          const outAlpha = tLog.getOutAlpha();
          if (outAlpha > 0.001) {
            ctx.save();
            ctx.globalAlpha *= outAlpha;
            for (let i = 0; i < tLog.fadeOutItems.length; i++) {
              const item = tLog.fadeOutItems[i];
              if (!item?.piece) continue;
              const pt = proj(item.key);
              if (!pt) continue;
              const owner = state.getPlayer(item.piece.owner);
              this.drawChetoForwardChevron(ctx, pt.x, pt.y, effR, item.piece.type, !!item.bard, !!item.piece.tombStone, owner, state, cState, bz, math, 1.0);
            }
            for (let i = 0; i < tLog.fadeOutItems.length; i++) {
              const item = tLog.fadeOutItems[i];
              if (!item?.piece) continue;
              const pt = proj(item.key);
              if (!pt) continue;
              const owner = state.getPlayer(item.piece.owner);
              const override = {
                activeBaseShape: owner?.shapeKey || 'triangle',
                baseOrientation: owner?.orientation || 'pointy',
                chetoColor: owner?.colorKey || 'shift',
                tombstoned: !!item.piece.tombStone,
                bardMode: !!item.bard
              };
              chetoRender.renderCheto(ctx, pt.x, pt.y, effR, item.piece.type, override);
            }
            ctx.restore();
          }
        }
        for (const [key, cell] of state.board.entries()) {
          if (!cell || !cell.piece) continue;
          if (turnFX?.isTileHidden?.(key)) continue;
          const tAlpha = (tLog && tLog.gameId === 'polyeris') ? tLog.getTileAlpha(key) : 1.0;
          if (tAlpha <= 0.001) continue;
          const pt = proj(key);
          if (!pt) continue;
          const origOv = turnFX?.getOriginOverride?.(key);
          const owner = origOv?.owner || state.getPlayer(cell.piece.owner);
          const pType = origOv ? origOv.pieceType : cell.piece.type;
          const override = {
            activeBaseShape: owner?.shapeKey || 'triangle',
            baseOrientation: owner?.orientation || 'pointy',
            chetoColor: owner?.colorKey || 'shift',
            tombstoned: origOv ? false : !!cell.piece.tombStone,
            bardMode: origOv ? !!origOv.bardMode : !!cell.bard
          };
          if (tAlpha < 0.999) {
            ctx.save();
            ctx.globalAlpha *= tAlpha;
            chetoRender.renderCheto(ctx, pt.x, pt.y, effR, pType, override);
            ctx.restore();
          } else {
            chetoRender.renderCheto(ctx, pt.x, pt.y, effR, pType, override);
          }
        }

        // 10. Ghost Copy for Staging Preview (hovering valid destination OR staged via Place OR Recruit placement)
        const ghostSpecs = [];
        const addMoveGhosts = (mv, fromKey) => {
          const sc = state.getCell(fromKey);
          const owner = state.getPlayer(mv?.ownerSlot);
          if (!mv || !sc?.piece || !owner) return;
          const pType = mv.moveMode === 'bard_only' ? 'bard' : sc.piece.type;
          const hasBard = (mv.moveMode === 'pair' && !!sc.bard) || !!mv.isJoin;
          ghostSpecs.push({ key: mv.toKey, pieceType: pType, bardMode: hasBard, owner });
          if (mv.isCastling && mv.kingFromKey && mv.kingToKey) {
            const kc = state.getCell(mv.kingFromKey);
            if (kc?.piece) {
              ghostSpecs.push({ key: mv.kingToKey, pieceType: 'king', bardMode: !!(kc.bard && !kc.bard.tombStone), owner });
            }
          }
        };
        if (this.stagedMove) {
          addMoveGhosts(this.stagedMove, this.stagedMove.fromKey);
        } else if (this.selectedKey && this.cursorKey) {
          const mv = this.legalMoves.find(m => m.toKey === this.cursorKey);
          if (mv) addMoveGhosts(mv, this.selectedKey);
        } else if (this.isInRecruitPlacementMode()) {
          const curP = state.getCurrentPlayer();
          const placeKey = this.stagedRecruit?.tileKey || this.cursorKey;
          const rType = this.stagedRecruit?.chosenType || (state.pendingEmergencyRescue ? 'king' : state.pendingRecruit?.chosenType);
          if (curP && placeKey && rType && homeTargets?.includes(placeKey)) {
            ghostSpecs.push({ key: placeKey, pieceType: rType, bardMode: false, owner: curP, isRecruit: true });
          }
        }

        for (let gi = 0; gi < ghostSpecs.length; gi++) {
          const gs = ghostSpecs[gi];
          if (gs.isRecruit && (turnFX?.spawnPulse?.tileKey === gs.key || turnFX?.activeRecruit?.tileKey === gs.key)) continue;
          const gp = proj(gs.key);
          if (!gp) continue;
          const gAlpha = gs.isRecruit ? (this.stagedRecruit ? 0.92 : 0.72) : 0.55;
          const ghostZone = (conquestPreview && gs.owner?.slotIdx === conquestPreview.ownerSlot) ? conquestPreview.newZone : null;
          this.drawChetoForwardChevron(ctx, gp.x, gp.y, effR, gs.pieceType, !!gs.bardMode, false, gs.owner, state, cState, bz, math, gAlpha, ghostZone);
          ctx.save();
          ctx.globalAlpha *= gAlpha;
          chetoRender.renderCheto(ctx, gp.x, gp.y, effR, gs.pieceType, {
            activeBaseShape: gs.owner.shapeKey || 'triangle',
            baseOrientation: gs.owner.orientation || 'pointy',
            chetoColor: gs.owner.colorKey || 'shift',
            bardMode: !!gs.bardMode
          });
          ctx.restore();
        }
      }

      // 11. Phase 4 FX Over-CheTo Pass (Knight/stepping piece layered on top of other CheTos, spawn/despawn)
      turnFX?.renderOverChetos?.(ctx, this, state, math, cState, bz, effR);

      ctx.restore();
    }
  }

  const instance = new PolyerisRendererClass();
  global.PolyerisRendererClass = PolyerisRendererClass;
  global.PolyerisRenderer = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Renderer', instance);
})(typeof window !== 'undefined' ? window : this);
