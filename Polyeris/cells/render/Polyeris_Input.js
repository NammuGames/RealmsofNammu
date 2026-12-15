/**
 * @fileoverview Polyeris/cells/render/Polyeris_Input.js - Cursor, Placement, Turn Staging, Canvas Input & Remote Action Replay
 * @description Extends PolyerisRendererClass.prototype with cursor movement, move/recruit staging,
 *   pointer/touch listeners, board click handling, remote turn playback, and post-action cleanup.
 */
(function(global) {
  'use strict';

  const Proto = global.PolyerisRendererClass?.prototype || (global.PolyerisRenderer && Object.getPrototypeOf(global.PolyerisRenderer));
  if (!Proto) {
    console.error('[Polyeris_Input] Missing PolyerisRendererClass; load Polyeris_Render_Core.js first.');
    return;
  }

  Proto.isInRecruitPlacementMode = function() {
    const state = global.PolyerisState;
    return !!(state && (state.pendingEmergencyRescue || state.pendingRecruit?.chosenType));
  };

  Proto.getActivePlacementTiles = function() {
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
  };

  Proto.ensureValidCursor = function(snapToKing = false) {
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
  };

  Proto.moveCursor = function(dir) {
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
  };

  Proto.hasStagedAction = function() {
    return !!(this.stagedMove || this.stagedRecruit);
  };

  Proto.selectAtCursor = function() {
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
  };

  Proto.placeAtCursor = function() {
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
  };

  Proto._computeStagedPreviewMoves = function(move, state, rules) {
    if (!move || !state || !rules) return [];
    const sim = rules.cloneSimState(state);
    rules.applyMoveToBoard(move, sim);
    if (move.pieceType === 'king') rules.applyKingMigration(move.ownerSlot, move.toKey, sim);
    const cell = sim.getCell(move.toKey);
    if (!cell || !cell.piece) return [];
    const nextMode = cell.bard ? 'pair' : 'single';
    return rules.getPseudoLegalMoves(move.toKey, nextMode, sim);
  };

  Proto.cancelStaging = function() {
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
  };

  Proto.commitStagedTurn = function() {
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
  };


  Proto._canLocalActOnBoard = function() {
    const state = global.PolyerisState;
    if (!state || !state.gameStarted || state.gameOver || this.isInFlipBook()) return false;
    if (this.isRotating() || global.PolyerisTurnFX?.isBusy?.()) return false;
    const net = global.NetworkP2PManager;
    if (net?.isConnected?.()) {
      if (global.NetTurnLog?.hasPendingEntries?.() || global.NetTurnLog?.active) return false;
      if (!net.isLocalPlayersTurn?.()) return false;
    }
    return true;
  };

  /**
   * Cycles or sets the movement mode ('pair' | 'piece_only' | 'bard_only') on a selected paired tile.
   */
  Proto.cycleMoveMode = function() {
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
  };

  Proto.selectTile = function(key, preferredMode = null) {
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
  };

  // ========================================================================
  // INPUT BINDING & HIT TESTING
  // ========================================================================
  Proto._isModalBlocking = function() {
    if (!this.engine || !this.engine.baseLayerVisible || !this.engine.baseLayerInteractive) return true;
    if (this.matchStartAnim || this.matchEndAnim || this.isRotating()) return true;
    if (this.engine.hasForegroundOverlay?.()) return true;
    if (global.PolyerisMenuAndHUD?.isBlockingBoard?.()) return true;
    if (global.PolyerisRecruitCanvas?.isOpen?.()) return true;
    if (global.PolyerisEndMatch?.isPopupOpen?.() || global.PolyerisEndMatch?.isStatOpen?.() || global.PolyerisEndMatch?.isEndingMatch) return true;
    return false;
  };

  Proto._getCanvasPos = function(canvas, e) {
    const t = (e.touches && e.touches[0]) ? e.touches[0] : ((e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : e);
    const r = canvas.getBoundingClientRect();
    const sx = r.width > 0 ? (canvas.width / r.width) : 1;
    const sy = r.height > 0 ? (canvas.height / r.height) : 1;
    return { x: (t.clientX - r.left) * sx, y: (t.clientY - r.top) * sy };
  };

  Proto._screenToTile = function(pos) {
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
  };

  Proto._bindCanvasEvents = function(canvas) {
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
  };

  Proto._unbindCanvasEvents = function() {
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
  };

  Proto.handleBoardClick = function(tile) {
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
  };

  /**
   * Replays a compact remote Polyeris turn action from NetTurnLog through the full
   * PolyerisTurnFX animation pipeline (path highlight, 1 tile/HB snaps, diagonal midpoints,
   * 4-step layered Knight jumps, ripples, capture despawn, recruit spawn, and past-move trail).
   */
  Proto.playRemoteTurnAction = function(entry, onComplete = null) {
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
  };

  Proto._afterActionCleanup = function() {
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
  };

})(typeof window !== 'undefined' ? window : this);
