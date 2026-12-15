/**
 * @fileoverview Polyeris/cells/render/Polyeris_Flip_Book.js - Flip Book History Navigation, Check Lock, Threat/Target Modes & Camera
 * @description Extends PolyerisRendererClass.prototype with Flip Book step/jump/exit controls,
 *   Check Lock, Threat/Target/Hover highlight mode maps, and board camera zoom/rotation.
 */
(function(global) {
  'use strict';

  const Cls = global.PolyerisRendererClass;
  const Proto = Cls?.prototype || (global.PolyerisRenderer && Object.getPrototypeOf(global.PolyerisRenderer));
  if (!Proto || !Cls?._helpers) {
    console.error('[Polyeris_Flip_Book] Missing PolyerisRendererClass; load Polyeris_Render_Core.js first.');
    return;
  }
  const { shortestAngleDelta } = Cls._helpers;

  Proto.isInFlipBook = function() {
    return this.flipBookIdx !== null;
  };

  Proto._findPrevNonEmptyFlipIdx = function(beforeIdx) {
    const state = global.PolyerisState;
    const entries = state?.flipBook?.entries;
    if (!Array.isArray(entries) || entries.length === 0) return -1;
    for (let i = Math.min(entries.length - 1, (beforeIdx ?? entries.length) - 1); i >= 0; i--) {
      if (state.isFlipEntryNonEmpty(entries[i])) return i;
    }
    return -1;
  };

  Proto._findNextNonEmptyFlipIdx = function(afterIdx) {
    const state = global.PolyerisState;
    const entries = state?.flipBook?.entries;
    if (!Array.isArray(entries) || entries.length === 0) return -1;
    for (let i = Math.max(0, (afterIdx ?? -1) + 1); i < entries.length; i++) {
      if (state.isFlipEntryNonEmpty(entries[i])) return i;
    }
    return -1;
  };

  Proto.canStepFlipBookBackward = function() {
    const state = global.PolyerisState;
    if (!state?.hasFlipBookHistory?.()) return false;
    const cur = (this.flipBookIdx === null) ? (state.flipBook?.entries?.length || 0) : this.flipBookIdx;
    return this._findPrevNonEmptyFlipIdx(cur) >= 0;
  };

  Proto._triggerFlipPathRipples = function(pathEntry, isForward = false) {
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
  };

  Proto.stepFlipBookBackward = function() {
    const state = global.PolyerisState;
    if (!state || !state.gameStarted || this.isRotating() || global.PolyerisTurnFX?.isBusy?.() || global.NetTurnLog?.active) return false;
    if (!state.hasFlipBookHistory?.()) return false;

    if (this.flipBookIdx === null) {
      if (global.PolyerisMenuAndHUD?.active || global.RoomStatCanvas?.isOpen?.() || global.PolyerisEndMatch?.isPopupOpen?.()) return false;
      if (this.stagedMove || this.stagedRecruit || this.selectedKey) return false;
      if (state.pendingPromotion || state.pendingRecruit || state.pendingEmergencyRescue) return false;
      const targetIdx = this._findPrevNonEmptyFlipIdx(state.flipBook.entries.length);
      if (targetIdx < 0) return false;
      global.PolyerisNPC?.cancel?.();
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
  };

  Proto.stepFlipBookForward = function() {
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
  };

  Proto._applyFlipBookTarget = function(targetIdx, isForward = false) {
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
  };

  Proto.stepFlipBookBackwardBy = function(steps = 6) {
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
  };

  Proto.stepFlipBookForwardBy = function(steps = 6) {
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
  };

  Proto.jumpFlipBookStartOrEnd = function() {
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
  };

  Proto.exitFlipBook = function(silent = false) {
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
    if (state?.gameStarted && !state.gameOver) global.PolyerisNPC?.scheduleIfNeeded?.();
    return true;
  };

  Proto.syncCheckLockState = function() {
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
  };

  Proto.isInCheckLock = function() {
    return !!this._inCheckLockActive;
  };

  Proto.activateOrCycleThreatMap = function() {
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
  };

  Proto.toggleTargetMode = function() {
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
  };

  Proto.deactivateSpecialHighlightMode = function() {
    if (this._inCheckLockActive) return;
    if (this.highlightMode !== 'zone') {
      this.highlightMode = 'zone';
      this._fadeLayers.forEach(l => { l.dir = -1; });
    }
  };


  Proto.getStandardZoom = function(frameW = 900, frameH = 790) {
    const isFull = global.PolyerisState?.isFullBoard ? global.PolyerisState.isFullBoard() : true;
    const metrics = global.PolyerisBoardMath?.getBoardMetrics?.(isFull) || { spanV: 32.5, spanH: 34.5 };
    const fitH = (frameH * 0.92) / (metrics.spanV * this.baseHexRadius);
    const fitW = (frameW * 0.92) / (metrics.spanH * this.baseHexRadius);
    return Math.max(0.35, Math.min(1.0, fitH, fitW));
  };

  Proto.getZoomLimits = function() {
    const dims = this.engine?.boardFrame?.dimensions;
    const base = this.getStandardZoom(dims?.wBase || 900, dims?.hBase || 790);
    const cs = global.COSMOS_STATE || {};
    return {
      minZoom: Math.max(0.15, base * (1.0 - (cs.zoomOutBuffer ?? 0.20))),
      maxZoom: Math.max(1.5, cs.zoomClosestTile ?? 1.50, base * 3.0)
    };
  };

  Proto.setZoom = function(newZoom, cursorX = 0, cursorY = 0) {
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
  };

  Proto.resetCamera = function(instant = false) {
    const dims = this.engine?.boardFrame?.dimensions;
    const std = this.getStandardZoom(dims?.wBase || 900, dims?.hBase || 790);
    this.targetZoom = std;
    this.targetPanX = 0;
    this.targetPanY = 0;
    if (instant) {
      this.zoom = std;
      this.panX = 0;
      this.panY = 0;
    }
    if (global.COSMOS_STATE) {
      global.COSMOS_STATE.targetZoom = std;
      global.COSMOS_STATE.targetPanX = 0;
      global.COSMOS_STATE.targetPanY = 0;
      if (instant) {
        global.COSMOS_STATE.zoom = std;
        global.COSMOS_STATE.panX = 0;
        global.COSMOS_STATE.panY = 0;
      }
    }
  };

  /**
   * Rotates the board view so the active player's home zone sits horizontally at the bottom.
   * For single-human vs NPC matches, keeps view anchored to the active human seat if desired;
   * for multi-human pass-and-play, rotates smoothly on every human turn.
   */
  Proto.syncViewToActivePlayer = function(instant = false) {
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
  };

  Proto.isRotating = function() {
    return !!this._rotAnim;
  };


  Proto._computeHoverPathMap = function(state, rules) {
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
  };

  /**
   * Computes Target Mode / Check Lock winning tile colors using exact overlap rules:
   *   1. Occupied threatening CheTo tiles keep their own piece's highlight.
   *   2. Knight path tiles overrule empty tiles against line/pawn paths (Knight vs Knight by turn order).
   *   3. Line/step/pawn paths fill remaining empty tiles by turn order.
   * When `excludeOwnerSlot` is set (Check Target mode), defender paths belonging to that slot are omitted.
   */
  Proto._computeTargetTileColors = function(targetKey, state, rules, excludeOwnerSlot = null) {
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
  };

})(typeof window !== 'undefined' ? window : this);
