/**
 * @fileoverview Nyx_Nox_Nott/cells/render/Nyx_Input_And_FlipBook.js - Board Input, Staging, Visual Aids & Flip Book
 * @description Attaches pointer/touch event bindings, 2-step placement staging, cursor movement, visual aid
 * cycling, turn commit/NPC/remote move replay, and Flip Book history playback onto NyxRendererClass.prototype.
 */

(function(global) {
  'use strict';

  const Proto = global.NyxRendererClass?.prototype;
  if (!Proto) {
    console.error('[Nyx_Input_And_FlipBook] Load Nyx_Board_Renderer.js first.');
    return;
  }

  // ==========================================================================
  // 1. CANVAS POINTER / TOUCH EVENT BINDING
  // ==========================================================================
  Proto._bindCanvasEvents = function(canvas) {
    if (this._boundCanvas === canvas && this._listeners) return;
    this._unbindCanvasEvents();
    this._boundCanvas = canvas;

    const isSynth = (e) => !!e?.sourceCapabilities?.firesTouchEvents || (performance.now() - (global.__LAST_CANVAS_TOUCH_MS || -9999) < 700);
    const onMouseMove = (e) => {
      if (!this.mounted || isSynth(e)) return;
      if (this._pointerDown && Math.hypot(e.clientX - this._downX, e.clientY - this._downY) > 7) {
        this._dragged = true;
      }
    };
    const onMouseDown = (e) => {
      if (!this.mounted || e.button !== 0 || isSynth(e)) return;
      if (this._isModalBlocking()) return;
      this._pointerDown = true;
      this._dragged = false;
      this._downX = e.clientX;
      this._downY = e.clientY;
    };
    const onMouseUp = (e) => {
      if (!this.mounted || e.button !== 0 || isSynth(e)) return;
      const wasClick = this._pointerDown && !this._dragged;
      this._pointerDown = false;
      this._dragged = false;
      if (!wasClick || e.target !== canvas || this._isModalBlocking()) return;
      const hex = this._screenToTile(this._getCanvasPos(canvas, e));
      if (hex) this.handleBoardClick(hex);
    };
    const onTouchStart = (e) => {
      if (!this.mounted || e.touches.length !== 1 || this._isModalBlocking()) {
        this._pointerDown = false;
        this._dragged = true;
        return;
      }
      this._pointerDown = true;
      this._dragged = false;
      this._downX = e.touches[0].clientX;
      this._downY = e.touches[0].clientY;
    };
    const onTouchMove = (e) => {
      if (!this._pointerDown || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (Math.hypot(t.clientX - this._downX, t.clientY - this._downY) > 7) this._dragged = true;
    };
    const onTouchEnd = (e) => {
      if (!this.mounted || !this._pointerDown) return;
      const wasTap = !this._dragged;
      this._pointerDown = false;
      this._dragged = false;
      if (!wasTap || this._isModalBlocking()) return;
      const t = e.changedTouches?.[0];
      if (!t) return;
      const hex = this._screenToTile(this._getCanvasPos(canvas, e));
      if (hex) this.handleBoardClick(hex);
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

  // ==========================================================================
  // 2. FLIP BOOK HISTORY PLAYBACK
  // ==========================================================================
  Proto.isInFlipBook = function() {
    return this.flipBookIdx !== null;
  };

  Proto.canStepFlipBookBackward = function() {
    const nyx = global.NyxState;
    if (!nyx?.hasFlipBookHistory?.()) return false;
    if (this.flipBookIdx === null) return true;
    return this.flipBookIdx > 0;
  };

  Proto._triggerFlipRipple = function(entry) {
    if (!entry) return;
    const fx = global.NyxBoardFX, tfx = global.NyxTurnFX;
    const spellHex = tfx?.getSpellColor?.(entry.color)?.hex || '#38bdf8';
    fx?.triggerSingleRipple?.(entry.q, entry.r, spellHex);
  };

  Proto._applyFlipBookFrame = function(targetIdx, isForward = false) {
    const nyx = global.NyxState;
    if (!nyx?.flipBook?.entries?.length) return false;
    const prevEntry = this._lastFlipEntry || null;
    this.flipBookIdx = targetIdx;
    const res = nyx.restoreFlipBookFrame(this.flipBookIdx);
    const causal = res?.causalEntry || null;
    this._lastFlipEntry = causal;
    global.NyxTurnFX?.clearTransient?.();
    if (global.NyxMenuAndHUD) {
      const actorIdx = causal?.playerIdx ?? nyx.activePlayerIndex ?? 0;
      global.NyxMenuAndHUD._capCycleIdx = Math.max(0, actorIdx);
    }
    this._triggerFlipRipple(isForward ? prevEntry : causal);
    global.AudioSynth?.playClick?.();
    global.NyxMenuAndHUD?.syncAll?.();
    return true;
  };

  Proto.stepFlipBookBackward = function() {
    const nyx = global.NyxState, fx = global.NyxBoardFX, em = global.NyxEndMatch;
    if (!nyx || !nyx.matchStarted || fx?.matchStartAnim || fx?.matchEndAnim || em?.isEndingMatch) return false;
    if (global.NyxTurnFX?.isBusy?.() || global.NetTurnLog?.active) return false;
    if (!nyx.hasFlipBookHistory?.()) return false;

    if (this.flipBookIdx === null) {
      if (this.stagedPlacement || global.NyxMenuAndHUD?.active || global.RoomStatCanvas?.isOpen?.() || em?.isPopupOpen?.()) return false;
      const lastIdx = nyx.flipBook.entries.length - 1;
      if (lastIdx < 0) return false;
      global.NyxNPC?.cancelScheduledTurn?.();
      this._liveFlipSnap = nyx.exportMatchSnapshot({ includeFlipBook: false });
      this._liveCapCycleIdx = global.NyxMenuAndHUD?._capCycleIdx || 0;
      this.visualAidMode = null;
      this._offTurnCursorActive = false;
      global.NyxTurnFX?.cancelTurnSpawnPulse?.();
      return this._applyFlipBookFrame(lastIdx, false);
    }
    if (this.flipBookIdx <= 0) return false;
    return this._applyFlipBookFrame(this.flipBookIdx - 1, false);
  };

  Proto.stepFlipBookForward = function() {
    if (this.flipBookIdx === null) return false;
    const entries = global.NyxState?.flipBook?.entries || [];
    if (this.flipBookIdx + 1 < entries.length) {
      return this._applyFlipBookFrame(this.flipBookIdx + 1, true);
    }
    this._triggerFlipRipple(this._lastFlipEntry);
    return this.exitFlipBook(false);
  };

  Proto.stepFlipBookBackwardBy = function(steps = 6) {
    if (this.flipBookIdx === null || this.flipBookIdx <= 0) return false;
    const n = Math.max(1, Math.round(steps) || 1);
    const target = Math.max(0, this.flipBookIdx - n);
    if (target === this.flipBookIdx) return false;
    return this._applyFlipBookFrame(target, false);
  };

  Proto.stepFlipBookForwardBy = function(steps = 6) {
    if (this.flipBookIdx === null) return false;
    const entries = global.NyxState?.flipBook?.entries || [];
    const n = Math.max(1, Math.round(steps) || 1);
    const target = this.flipBookIdx + n;
    if (target >= entries.length) {
      this._triggerFlipRipple(this._lastFlipEntry);
      return this.exitFlipBook(false);
    }
    return this._applyFlipBookFrame(target, true);
  };

  Proto.jumpFlipBookStartOrEnd = function() {
    if (this.flipBookIdx === null) return false;
    if (this.flipBookIdx <= 0) {
      this._triggerFlipRipple(this._lastFlipEntry);
      return this.exitFlipBook(false);
    }
    return this._applyFlipBookFrame(0, false);
  };

  Proto.exitFlipBook = function(silent = false) {
    if (this.flipBookIdx === null) return false;
    const nyx = global.NyxState;
    this.flipBookIdx = null;
    this._lastFlipEntry = null;
    if (nyx && this._liveFlipSnap) {
      nyx.importMatchSnapshot(this._liveFlipSnap, { preserveFlipBook: true });
    }
    if (global.NyxMenuAndHUD) {
      global.NyxMenuAndHUD._capCycleIdx = this._liveCapCycleIdx || 0;
    }
    this._liveFlipSnap = null;
    this._liveCapCycleIdx = 0;
    global.NyxTurnFX?.clearTransient?.();
    if (nyx?.gameOver && nyx.winner?.reason === 'line') {
      const winLines = nyx.winner.lines || (nyx.winner.lineKeys?.length >= 2 ? [nyx.winner.lineKeys] : []);
      const winPlayer = nyx.getPlayerById?.(nyx.winner.playerId);
      global.NyxTurnFX?.ensureWinArch?.(winLines, winPlayer?.color || 'blue');
    }
    if (!silent) global.AudioSynth?.playClick?.();
    global.NyxMenuAndHUD?.syncAll?.();
    if (nyx?.matchStarted && !nyx.gameOver) global.NyxNPC?.scheduleTurnIfNeeded?.(nyx);
    return true;
  };

  // ==========================================================================
  // 3. CURSOR, 2-STEP PLACEMENT STAGING, VISUAL AIDS & TURN EXECUTION
  // ==========================================================================
  Proto.handleBoardClick = function(hex) {
    if (this.isLocalHumanTurn()) {
      if (this.stagedPlacement) return false;
      const cur = this.placementCursor;
      if (cur && cur.q === hex.q && cur.r === hex.r) return this.confirmPlacementCursor();
      this.placementCursor = { q: hex.q, r: hex.r };
      global.AudioSynth?.playClick?.();
      global.NyxMenuAndHUD?.syncAll?.();
      return true;
    }
    if (this.canInspectOffTurn()) {
      const cur = this.placementCursor;
      const changed = !cur || cur.q !== hex.q || cur.r !== hex.r || !this._offTurnCursorActive;
      this.placementCursor = { q: hex.q, r: hex.r };
      this._offTurnCursorActive = true;
      if (changed) global.AudioSynth?.playClick?.();
      global.NyxMenuAndHUD?.syncAll?.();
      return true;
    }
    global.AudioSynth?.playCancel?.();
    return false;
  };

  Proto.moveCursor = function(dir) {
    const nyx = global.NyxState, math = global.HexMath;
    if (!nyx || !math) return false;
    const ownTurn = this.isLocalHumanTurn() && !this.stagedPlacement;
    const offTurn = !ownTurn && this.canInspectOffTurn();
    if (!ownTurn && !offTurn) return false;

    let nq = this.placementCursor.q, nr = this.placementCursor.r;
    if (dir === 'left') { nq -= 1; nr += 1; }
    else if (dir === 'right') { nq += 1; nr -= 1; }
    else if (dir === 'up') { if (this.upDownAxisState === 0) nr += 1; else nq += 1; this.upDownAxisState = 1 - this.upDownAxisState; }
    else if (dir === 'down') { if (this.upDownAxisState === 0) nq -= 1; else nr -= 1; this.upDownAxisState = 1 - this.upDownAxisState; }
    if (math.hexDistance(nq, nr) <= (nyx.boardRadius ?? 6)) {
      this.placementCursor = { q: nq, r: nr };
      if (offTurn) this._offTurnCursorActive = true;
      global.AudioSynth?.playClick?.();
      global.NyxMenuAndHUD?.syncAll?.();
      return true;
    }
    return false;
  };

  Proto.confirmPlacementCursor = function() {
    const nyx = global.NyxState, rules = global.NyxRules, fx = global.NyxBoardFX;
    if (!this._canLocalActOnBoard()) { global.AudioSynth?.playCancel?.(); return false; }
    if (!nyx || !rules || !nyx.matchStarted || nyx.gameOver || fx?.matchStartAnim || fx?.matchEndAnim || this.stagedPlacement) return false;
    const active = nyx.getActivePlayer();
    if (!active || active.type !== 'human') return false;

    const cur = this.placementCursor || { q: 0, r: 0 };
    if (!rules.canPlaceAt(nyx, cur.q, cur.r, active)) { global.AudioSynth?.playCancel?.(); return false; }
    const tile = nyx.getTile(cur.q, cur.r);
    if (!tile) { global.AudioSynth?.playCancel?.(); return false; }

    this.stagedPlacement = {
      q: cur.q, r: cur.r, key: tile.key,
      playerId: active.id, color: active.color,
      seedPhase: tile.seedPhase, seedTilt: tile.seedTilt
    };
    global.NyxTurnFX?.cancelTurnSpawnPulse?.();
    const spellHex = global.NyxTurnFX?.getSpellColor?.(active.color)?.hex || '#3d6eff';
    fx?.playPlacementTransition?.(cur.q, cur.r, spellHex, spellHex);
    global.AudioSynth?.playPlace?.();
    global.NyxMenuAndHUD?.syncAll?.();
    return true;
  };

  Proto.cancelStagedPlacement = function() {
    const sp = this.stagedPlacement;
    if (!sp) return false;
    this.stagedPlacement = null;
    this.placementCursor = { q: sp.q, r: sp.r };
    global.NyxBoardFX?.tileAnims?.delete?.(sp.key);
    global.AudioSynth?.playClick?.();
    global.NyxMenuAndHUD?.syncAll?.();
    return true;
  };

  Proto.cycleVisualAid = function(kind) {
    const nyx = global.NyxState;
    if (!nyx || nyx.visualAids === false) { this.visualAidMode = null; return false; }
    const ownTurn = this.isLocalHumanTurn();
    const offTurn = !ownTurn && this.canInspectOffTurn();
    if (!ownTurn && !offTurn) return false;

    const allowDiag = nyx.diagonals !== false;
    if (kind === 'capture') {
      if (!allowDiag) {
        this.visualAidMode = (this.visualAidMode === 'capture_rook') ? null : 'capture_rook';
      } else {
        this.visualAidMode = (this.visualAidMode === 'capture_rook') ? 'capture_lance'
          : ((this.visualAidMode === 'capture_lance') ? null : 'capture_rook');
      }
    } else if (kind === 'align') {
      if (!allowDiag) {
        this.visualAidMode = (this.visualAidMode === 'align_rook') ? null : 'align_rook';
      } else {
        this.visualAidMode = (this.visualAidMode === 'align_rook') ? 'align_lance'
          : ((this.visualAidMode === 'align_lance') ? null : 'align_rook');
      }
    } else {
      this.visualAidMode = null;
    }
    if (offTurn && this.visualAidMode) this._offTurnCursorActive = true;
    global.AudioSynth?.playClick?.();
    global.NyxMenuAndHUD?.syncAll?.();
    return true;
  };

  Proto.commitEndTurn = function() {
    if (!this._canLocalActOnBoard()) { global.AudioSynth?.playCancel?.(); return false; }
    const nyx = global.NyxState, rules = global.NyxRules, fx = global.NyxBoardFX, sp = this.stagedPlacement;
    if (!sp || !nyx || !rules || !nyx.matchStarted || nyx.gameOver || fx?.matchStartAnim || fx?.matchEndAnim) {
      global.AudioSynth?.playCancel?.();
      return false;
    }
    const active = nyx.getActivePlayer();
    if (!active || active.type !== 'human') return false;
    this.stagedPlacement = null;
    this.visualAidMode = null;
    const res = rules.applyMove(nyx, sp.q, sp.r);
    if (!res.ok) { global.AudioSynth?.playCancel?.(); global.NyxMenuAndHUD?.syncAll?.(); return false; }
    this.onMoveApplied(res, { fromEndTurn: true });
    return true;
  };

  Proto.playAnimatedNpcMove = function(q, r, actor = null) {
    const nyx = global.NyxState, rules = global.NyxRules, tfx = global.NyxTurnFX;
    if (!nyx || !rules || !nyx.matchStarted || nyx.gameOver) return false;
    const cur = actor || nyx.getActivePlayer();
    if (!cur || cur.type !== 'npc') return false;
    const tile = nyx.getTile(q, r);
    const commitNpc = () => {
      if (!nyx.matchStarted || nyx.gameOver) return;
      const res = rules.applyMove(nyx, q, r, { skipUndoRecord: true });
      if (res?.ok) this.onMoveApplied(res, { fromPlacedSpawn: true });
      else global.NyxMenuAndHUD?.syncAll?.();
    };
    if (tfx && typeof tfx.playPlacedSpawnPulse === 'function') {
      tfx.playPlacedSpawnPulse(q, r, cur.color, tile?.seedPhase ?? 0.25, tile?.seedTilt ?? 0.15, commitNpc);
      global.NyxMenuAndHUD?.syncAll?.();
      return true;
    }
    commitNpc();
    return true;
  };

  Proto.playRemoteTurnMove = function(entry, onDone = null) {
    if (this.isInFlipBook()) this.exitFlipBook(true);
    const nyx = global.NyxState, rules = global.NyxRules, tfx = global.NyxTurnFX;
    const mv = entry?.move;
    if (!nyx || !rules || !mv) { if (typeof onDone === 'function') onDone(); return false; }
    if (typeof entry.playerIndex === 'number' && entry.playerIndex >= 0 && entry.playerIndex < nyx.players.length) {
      nyx.activePlayerIndex = entry.playerIndex;
    }
    const actor = nyx.players.find(p => p.id === mv.playerId) || nyx.getActivePlayer();
    const color = mv.color || actor?.color || 'blue';
    const tile = nyx.getTile(mv.q, mv.r);
    if (!tile || !rules.canPlaceAt(nyx, mv.q, mv.r, actor)) {
      if (typeof onDone === 'function') onDone();
      return false;
    }
    const commitReplay = () => {
      const res = rules.applyMove(nyx, mv.q, mv.r, { skipUndoRecord: true, fromReplay: true });
      if (res?.ok) {
        this.onMoveApplied(res, { fromPlacedSpawn: true, fromReplay: true, onComplete: onDone });
      } else {
        global.NyxMenuAndHUD?.syncAll?.();
        if (typeof onDone === 'function') onDone();
      }
    };
    if (tfx && typeof tfx.playPlacedSpawnPulse === 'function') {
      tfx.playPlacedSpawnPulse(mv.q, mv.r, color, tile.seedPhase ?? 0.25, tile.seedTilt ?? 0.15, commitReplay);
      global.NyxMenuAndHUD?.syncAll?.();
      return true;
    }
    commitReplay();
    return true;
  };
})(typeof window !== 'undefined' ? window : this);
