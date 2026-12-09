/**
 * @fileoverview Nyx_Nox_Nott_1.0/cells/Nyx_Renderer.js - Puzzle-Format Board Renderer & 2-Step Controller
 * @description Mounts onto HexUIEngine.boardRenderDelegate with full Puzzle_Test_2.5 framing,
 * Perch Flower grid, central bilateral mirror spine, cached board tiles + ring outlines,
 * Emerald 2-ring opening flower, 2-step cursor confirm placement (click/WASD + confirm),
 * and 0.65x settled 3D polyhedron rendering.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  class NyxRendererClass {
    constructor() {
      this.engine = null;
      this.mounted = false;

      this.baseHexRadius = 36;
      this.hexRadius = 36;
      this.originX = 0;
      this.originY = 0;
      this.zoom = 1.0;
      this.targetZoom = 1.0;
      this.panX = 0;
      this.panY = 0;
      this.targetPanX = 0;
      this.targetPanY = 0;

      this.placementCursor = { q: 0, r: 0 };
      this.stagedPlacement = null;
      this.upDownAxisState = 0;
      this.visualAidMode = null; // null | 'capture_rook' | 'capture_lance' | 'align_rook' | 'align_lance'
      this._lastFrameMs = 0;
      this._boundCanvas = null;
      this._listeners = null;
      this._pointerDown = false;
      this._downX = 0;
      this._downY = 0;
      this._dragged = false;
    }

    mount(hexUIEngine) {
      if (!hexUIEngine) return;
      this.engine = hexUIEngine;
      this.mounted = true;
      this.resetCamera();
      hexUIEngine.boardRenderDelegate = (ctx, ox, oy, node) => this.renderInsideFrame(ctx, ox, oy, node);
      const canvas = hexUIEngine.canvas || global.document?.getElementById('canvas-board-overlay');
      if (canvas) this._bindCanvasEvents(canvas);
    }

    unmount() {
      this.mounted = false;
      this.stagedPlacement = null;
      this.visualAidMode = null;
      global.NyxBoardFX?.resetAll?.();
      if (this.engine && this.engine.boardRenderDelegate) {
        this.engine.boardRenderDelegate = null;
      }
      this._unbindCanvasEvents();
      this.engine = null;
    }

    clearTransientFX(opts = {}) {
      this.stagedPlacement = null;
      this.visualAidMode = null;
      global.NyxBoardFX?.tileAnims?.clear?.();
      if (global.NyxBoardFX) {
        if (!opts.keepRipplesAndArches) global.NyxBoardFX.ripples = [];
        global.NyxBoardFX.captureFX = [];
      }
      global.NyxTurnFX?.clearTransient?.(opts);
    }

    getStandardZoom(boardR = null) {
      const r = boardR !== null ? boardR : (global.NyxState?.boardRadius || 6);
      const boxRatio = Math.max((Math.sqrt(3) * (2 * r + 1)) / (13 * Math.sqrt(3)), (3 * r + 2) / 20);
      return (1.0 / boxRatio) * (global.COSMOS_STATE?.zoomBaseScale ?? 0.66);
    }

    getZoomLimits(boardR = null) {
      const base = this.getStandardZoom(boardR), cs = global.COSMOS_STATE || {};
      return { minZoom: Math.max(0.15, base * (1.0 - (cs.zoomOutBuffer ?? 0.20))), maxZoom: Math.max(0.3, cs.zoomClosestTile ?? 1.50) };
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
      const std = this.getStandardZoom();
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
      global.NyxBoardFX?.invalidateBackground?.();
    }

    startMatch(boardR = 6, opts = {}) {
      this.placementCursor = { q: 0, r: 0 };
      this.stagedPlacement = null;
      this.upDownAxisState = 0;
      this.visualAidMode = null; // null | 'capture_rook' | 'capture_lance' | 'align_rook' | 'align_lance'
      this.resetCamera();
      const fx = global.NyxBoardFX;
      if (fx) {
        fx.resetAll();
        const nyx = global.NyxState;
        let hasPlaced = false;
        if (nyx?.board) {
          for (const t of nyx.board.values()) { if (t && t.owner !== null) { hasPlaced = true; break; } }
        }
        const h3Sec = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);
        const objectsFadeSec = (opts?.objectsFadeSec !== undefined)
          ? opts.objectsFadeSec
          : ((hasPlaced || nyx?.gameOver) ? h3Sec : 0);
        fx.startMatchStartAnim(boardR, () => this._onTurnReady(), { objectsFadeSec, silent: !!opts?.silent });
      } else {
        this._onTurnReady();
      }
    }

    _onTurnReady() {
      const nyx = global.NyxState;
      global.NyxMenuAndHUD?.syncAll?.();
      if (!nyx || !nyx.matchStarted || nyx.gameOver) return;
      const active = nyx.getActivePlayer();
      if (!active) return;
      if (active.type === 'human' && this._canLocalActOnBoard() && !this.stagedPlacement) {
        this.triggerTurnStartSpawnPulse();
      } else {
        this.triggerNPCIfNeeded();
      }
    }

    triggerTurnStartSpawnPulse() {
      const nyx = global.NyxState, tfx = global.NyxTurnFX, fx = global.NyxBoardFX;
      if (!nyx || !tfx || !nyx.matchStarted || nyx.gameOver || fx?.matchStartAnim || fx?.matchEndAnim) return;
      if (!this._canLocalActOnBoard() || this.stagedPlacement) return;
      const active = nyx.getActivePlayer();
      if (!active || active.type !== 'human') return;
      const cur = this.placementCursor || { q: 0, r: 0 };
      tfx.playTurnSpawnPulse(cur.q, cur.r, active.color);
    }

    _getCanvasPos(canvas, e) {
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;
      const cx = t.clientX ?? 0;
      const cy = t.clientY ?? 0;
      if (this.engine?.isPortrait) {
        return { x: cy, y: (global.innerWidth || canvas.height) - cx };
      }
      const rect = canvas.getBoundingClientRect();
      const sx = rect.width > 0 ? (canvas.width / rect.width) : 1;
      const sy = rect.height > 0 ? (canvas.height / rect.height) : 1;
      return { x: (cx - rect.left) * sx, y: (cy - rect.top) * sy };
    }

    _isModalBlocking() {
      const eng = this.engine;
      if (!eng) return true;
      if (!eng.baseLayerVisible || !eng.baseLayerInteractive) return true;
      if (eng.foregroundOverlay?.visible) return true;
      if (eng.studioOverlay?.visible) return true;
      return false;
    }

    _screenToTile(pos) {
      const math = global.HexMath;
      const frame = this.engine?.boardFrame;
      if (!math || !frame) return null;
      const hit = this.engine.hitTestNode(this.engine.root, pos.x, pos.y);
      if (hit && hit !== frame && hit !== this.engine.root) return null;
      const local = (typeof frame.screenToLocal === 'function')
        ? frame.screenToLocal(pos.x, pos.y)
        : { x: pos.x - (frame.position?.x || 0), y: pos.y - (frame.position?.y || 0) };
      return math.screenToHex(local.x - this.panX, local.y - this.panY, 0, 0, this.hexRadius, global.NyxState?.boardRadius ?? 6);
    }

    _bindCanvasEvents(canvas) {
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

    _canLocalActOnBoard() {
      const net = global.NetworkP2PManager;
      if (global.NetTurnLog?.hasPendingEntries?.() || global.NetTurnLog?.active) return false;
      if (global.NyxTurnFX?.isBusy?.()) return false;
      if (net?.isConnected?.() && !net.isLocalPlayersTurn?.()) return false;
      return true;
    }

    handleBoardClick(hex) {
      const nyx = global.NyxState, fx = global.NyxBoardFX;
      if (!this._canLocalActOnBoard()) { global.AudioSynth?.playCancel?.(); return false; }
      if (!nyx || !nyx.matchStarted || nyx.gameOver || fx?.matchStartAnim || fx?.matchEndAnim || this.stagedPlacement) return false;
      const active = nyx.getActivePlayer();
      if (!active || active.type !== 'human') return false;

      const cur = this.placementCursor;
      if (cur && cur.q === hex.q && cur.r === hex.r) return this.confirmPlacementCursor();
      this.placementCursor = { q: hex.q, r: hex.r };
      global.AudioSynth?.playClick?.();
      global.NyxMenuAndHUD?.syncAll?.();
      return true;
    }

    moveCursor(dir) {
      const nyx = global.NyxState, math = global.HexMath, fx = global.NyxBoardFX;
      if (!this._canLocalActOnBoard()) return false;
      if (!nyx || !math || !nyx.matchStarted || nyx.gameOver || fx?.matchStartAnim || fx?.matchEndAnim || this.stagedPlacement) return false;
      const active = nyx.getActivePlayer();
      if (!active || active.type !== 'human') return false;

      let nq = this.placementCursor.q, nr = this.placementCursor.r;
      if (dir === 'left') { nq -= 1; nr += 1; }
      else if (dir === 'right') { nq += 1; nr -= 1; }
      else if (dir === 'up') { if (this.upDownAxisState === 0) nr += 1; else nq += 1; this.upDownAxisState = 1 - this.upDownAxisState; }
      else if (dir === 'down') { if (this.upDownAxisState === 0) nq -= 1; else nr -= 1; this.upDownAxisState = 1 - this.upDownAxisState; }
      if (math.hexDistance(nq, nr) <= (nyx.boardRadius ?? 6)) {
        this.placementCursor = { q: nq, r: nr };
        global.AudioSynth?.playClick?.();
        global.NyxMenuAndHUD?.syncAll?.();
        return true;
      }
      return false;
    }

    confirmPlacementCursor() {
      const nyx = global.NyxState, rules = global.NyxRules, fx = global.NyxBoardFX;
      if (!this._canLocalActOnBoard()) { global.AudioSynth?.playCancel?.(); return false; }
      if (!nyx || !rules || !nyx.matchStarted || nyx.gameOver || fx?.matchStartAnim || fx?.matchEndAnim || this.stagedPlacement) return false;
      const active = nyx.getActivePlayer();
      if (!active || active.type !== 'human') return false;

      const cur = this.placementCursor || { q: 0, r: 0 };
      if (!rules.canPlaceAt(nyx, cur.q, cur.r, active)) { global.AudioSynth?.playCancel?.(); return false; }
      const tile = nyx.getTile(cur.q, cur.r);
      if (!tile) { global.AudioSynth?.playCancel?.(); return false; }

      this.stagedPlacement = { q: cur.q, r: cur.r, key: tile.key, playerId: active.id, color: active.color, seedPhase: tile.seedPhase, seedTilt: tile.seedTilt };
      global.NyxTurnFX?.cancelTurnSpawnPulse?.();
      const spellHex = global.NyxTurnFX?.getSpellColor?.(active.color)?.hex || '#3d6eff';
      fx?.playPlacementTransition?.(cur.q, cur.r, spellHex, spellHex);
      global.AudioSynth?.playPlace?.();
      global.NyxMenuAndHUD?.syncAll?.();
      return true;
    }

    cancelStagedPlacement() {
      const sp = this.stagedPlacement;
      if (!sp) return false;
      this.stagedPlacement = null;
      this.placementCursor = { q: sp.q, r: sp.r };
      global.NyxBoardFX?.tileAnims?.delete?.(sp.key);
      global.AudioSynth?.playClick?.();
      global.NyxMenuAndHUD?.syncAll?.();
      return true;
    }

    cycleVisualAid(kind) {
      const nyx = global.NyxState, fx = global.NyxBoardFX, tfx = global.NyxTurnFX;
      if (!nyx || nyx.visualAids === false) { this.visualAidMode = null; return false; }
      if (!nyx.matchStarted || nyx.gameOver || fx?.matchStartAnim || fx?.matchEndAnim) return false;
      if (tfx?.isBusy?.() || !this._canLocalActOnBoard()) return false;
      const active = nyx.getActivePlayer?.();
      if (!active || active.type !== 'human') return false;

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
      global.AudioSynth?.playClick?.();
      global.NyxMenuAndHUD?.syncAll?.();
      return true;
    }

    commitEndTurn() {
      if (!this._canLocalActOnBoard()) { global.AudioSynth?.playCancel?.(); return false; }
      const nyx = global.NyxState, rules = global.NyxRules, fx = global.NyxBoardFX, sp = this.stagedPlacement;
      if (!sp || !nyx || !rules || !nyx.matchStarted || nyx.gameOver || fx?.matchStartAnim || fx?.matchEndAnim) { global.AudioSynth?.playCancel?.(); return false; }
      const active = nyx.getActivePlayer();
      if (!active || active.type !== 'human') return false;
      this.stagedPlacement = null;
      this.visualAidMode = null;
      const res = rules.applyMove(nyx, sp.q, sp.r);
      if (!res.ok) { global.AudioSynth?.playCancel?.(); global.NyxMenuAndHUD?.syncAll?.(); return false; }
      this.onMoveApplied(res, { fromEndTurn: true });
      return true;
    }

    playAnimatedNpcMove(q, r, actor = null) {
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
    }

    playRemoteTurnMove(entry, onDone = null) {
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
    }

    onMoveApplied(res, opts = {}) {
      if (!res || !res.ok) return;
      this.visualAidMode = null;
      const nyx = global.NyxState, fx = global.NyxBoardFX, tfx = global.NyxTurnFX;
      const spellHex = tfx?.getSpellColor?.(res.playerColor)?.hex || '#3d6eff';

      if (fx && !opts.fromEndTurn && !opts.fromPlacedSpawn) {
        fx.playPlacementTransition(res.q, res.r, spellHex, spellHex);
      } else if (fx && opts.fromPlacedSpawn && opts.fromReplay) {
        fx.triggerSingleRipple(res.q, res.r, spellHex);
      }
      if (!res.pairRays?.length) {
        if (opts.fromEndTurn) global.AudioSynth?.playConfirm?.();
        else global.AudioSynth?.playPlace?.();
      }

      const finishTurnFX = () => {
        if (nyx?.gameOver) {
          if (nyx.winner?.reason === 'line') {
            const winLines = nyx.winner.lines || (nyx.winner.lineKeys?.length >= 2 ? [nyx.winner.lineKeys] : []);
            tfx?.startArchWinAnim?.(winLines, res.playerColor);
          }
          if (nyx.winner?.reason === 'draw') global.AudioSynth?.playGameOver?.();
          else global.AudioSynth?.playReward?.();
          global.NyxEndMatch?.scheduleVictoryPopup?.();
        }
        global.NyxMenuAndHUD?.syncAll?.();
        if (typeof opts.onComplete === 'function') opts.onComplete();
        if (!opts.fromReplay && nyx && !nyx.gameOver) {
          this._onTurnReady();
        }
      };

      if (tfx && res.pairRays?.length > 0) {
        global.NyxMenuAndHUD?.syncAll?.();
        tfx.playCaptureSequence(res.pairRays, res.playerColor, finishTurnFX);
      } else {
        finishTurnFX();
      }
    }

    triggerNPCIfNeeded() {
      const nyx = global.NyxState;
      const npc = global.NyxNPC;
      if (!nyx || !npc || !nyx.matchStarted || nyx.gameOver) return;
      npc.scheduleTurnIfNeeded(nyx, (npcRes) => this.onMoveApplied(npcRes));
    }

    _drawWorldGuides(ctx, math, frameH) {
      if (math.PERCH_FLOWER_PERCHES) {
        const perchStepPx = this.hexRadius * 12 * Math.sqrt(3);
        const perchRadiusPx = this.hexRadius * 12;
        ctx.save();
        ctx.setLineDash([3, 5]);
        ctx.lineWidth = 1;
        for (const perch of math.PERCH_FLOWER_PERCHES) {
          const pt = math.axialToOffset(perch.q, perch.r, perchStepPx);
          const col = (perch.q === 0 && perch.r === 0) ? 'rgba(56, 189, 248, 0.16)' : 'rgba(56, 189, 248, 0.05)';
          math.drawHexagon(ctx, this.originX + pt.x, this.originY + pt.y, perchRadiusPx - 2, null, col, 1);
        }
        ctx.restore();
      }
      ctx.save();
      ctx.setLineDash([4, 6]);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.20)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(this.originX, -frameH * 0.5 + 20);
      ctx.lineTo(this.originX, frameH * 0.5 - 20);
      ctx.stroke();
      ctx.restore();
    }

    renderInsideFrame(ctx, localOriginX = 0, localOriginY = 0, boardFrameNode = null) {
      const nyx = global.NyxState;
      const rules = global.NyxRules;
      const math = global.HexMath;
      const poly = global.PolyhedronRenderer;
      const fx = global.NyxBoardFX;
      const bz = global.HexBezelRenderer;
      const cState = global.COSMOS_STATE || {};
      if (!nyx || !rules || !math || !fx) return;

      const nowMs = (typeof performance !== 'undefined') ? performance.now() : Date.now();
      const dt = this._lastFrameMs ? Math.min(0.1, Math.max(0.001, (nowMs - this._lastFrameMs) * 0.001)) : 0.016;
      this._lastFrameMs = nowMs;
      const timeSec = cState.time ?? (nowMs * 0.001);

      if (typeof cState.targetZoom === 'number') this.targetZoom = cState.targetZoom;
      if (typeof cState.targetPanX === 'number') this.targetPanX = cState.targetPanX;
      if (typeof cState.targetPanY === 'number') this.targetPanY = cState.targetPanY;
      const lerp = Math.min(1.0, 16.0 * dt);
      this.zoom += (this.targetZoom - this.zoom) * lerp;
      this.panX += (this.targetPanX - this.panX) * lerp;
      this.panY += (this.targetPanY - this.panY) * lerp;
      cState.zoom = this.zoom; cState.panX = this.panX; cState.panY = this.panY;

      const frameW = boardFrameNode?.dimensions?.wBase || 900;
      const frameH = boardFrameNode?.dimensions?.hBase || 790;
      const boardR = nyx.boardRadius || 6;
      this.baseHexRadius = Math.min(frameW, frameH) / (6 * 2 + 3.8);
      this.hexRadius = this.baseHexRadius * this.zoom;
      this.originX = localOriginX + this.panX;
      this.originY = localOriginY + this.panY;

      this._drawWorldGuides(ctx, math, frameH);
      if (!nyx.matchStarted && !fx.matchEndAnim) return;

      // Base Grid & Ring Outlines (Spawn / Despawn Animation -> Cached Frame)
      const didEndBg = fx.renderMatchEndBackground(ctx, nyx, math, this.baseHexRadius, this.zoom, this.originX, this.originY, boardR, cState, bz, dt);
      if (!didEndBg && !fx.renderMatchStartBackground(ctx, nyx, math, this.baseHexRadius, this.zoom, this.originX, this.originY, boardR, cState, bz, dt)) {
        const subCol = cState.subBorderColor || cState.boardBorderColor || '#3d6eff';
        const outCol = cState.outerBorderColor || '#953ffd';
        const bgKey = `${boardR}_${Math.round(this.baseHexRadius)}_${cState.tileBgOpacity ?? 0.2}_${cState.tileBorderOpacity ?? 0.6}_${subCol}_${outCol}`;
        if (fx.bgKey !== bgKey || !fx.bgCanvas) {
          fx.renderBackgroundCache(nyx, math, this.baseHexRadius, boardR, cState, bz);
          fx.bgKey = bgKey;
        }
        if (fx.bgCanvas) {
          ctx.save();
          ctx.translate(this.originX, this.originY);
          ctx.scale(this.zoom, this.zoom);
          ctx.drawImage(fx.bgCanvas, -fx.bgOrigin.x, -fx.bgOrigin.y);
          ctx.restore();
        }
      }

      const objAlpha = fx.matchEndAnim
        ? fx.getMatchEndObjectsAlpha()
        : (fx.matchStartAnim ? fx.getMatchStartObjectsAlpha() : 1.0);
      if (objAlpha <= 0.001) return;

      // Emerald Starting 2-Ring Flower (Spell-Flower Format: backBgOp=0.40, backBorderOp=0.80)
      if (!fx.matchStartAnim && !fx.matchEndAnim) fx.renderOpeningFlower(ctx, nyx, math, cState, bz, this.zoom, this.originX, this.originY, this.hexRadius);

      // Floor Ripples (Single-Band Placement + Joint 4-Band Capture Ripples) & Visual Aids
      const tfx = global.NyxTurnFX;
      if (!fx.matchStartAnim && !fx.matchEndAnim) {
        fx.updateAndRenderRipples(ctx, math, this.originX, this.originY, this.hexRadius, dt);
        tfx?.renderJointRipples?.(ctx, math, this.originX, this.originY, this.hexRadius);
        tfx?.renderVisualAids?.(ctx, this, nyx, rules, math, cState, bz, this.hexRadius - 1.5, objAlpha);
      }

      // Settled Placed Polyhedra (0.65x scale + active shrink/bezel fade transition + NetTurnLog diff fade)
      const log = global.NetTurnLog;
      if (log?.active) log.update();
      const pScale = cState.placedScale ?? 0.65;
      const tBgOp = cState.tileBgOpacity ?? 0.20, tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const ghostBgOp = Math.min(1.0, tBgOp + 0.40), ghostBorderOp = Math.min(1.0, tBorderOp + 0.40);
      const effR = this.hexRadius - 1.5;
      const placedBatch = [];

      for (const tile of nyx.board.values()) {
        if (tile.owner === null || !tile.color) continue;
        const { x, y } = math.hexToScreen(tile.q, tile.r, this.originX, this.originY, this.hexRadius);
        const anim = fx.tileAnims.get(tile.key);
        const logFade = log?.active ? log.getTileAlpha(tile.key) : 1.0;
        if (anim && anim.bezelAlpha > 0.001) {
          fx.drawBoardBezelHex(ctx, math, cState, bz, this.zoom, x, y, effR, anim.bezelColor, anim.bezelColor, ghostBgOp * anim.bezelAlpha * objAlpha, ghostBorderOp * anim.bezelAlpha * objAlpha);
        }
        placedBatch.push({
          cx: x, cy: y,
          radius: this.hexRadius * pScale * (anim?.scale ?? 1.0),
          colorName: tile.color, seedPhase: tile.seedPhase, seedTilt: tile.seedTilt, customAlpha: objAlpha * logFade
        });
      }
      if (!fx.matchEndAnim) {
        tfx?.collectAnimatingPieces?.(placedBatch, math, this.originX, this.originY, this.hexRadius, pScale, objAlpha);
      }
      if (log?.active && log.fadeOutItems?.length) {
        const outA = log.getOutAlpha() * objAlpha;
        if (outA > 0.01) {
          log.fadeOutItems.forEach((it) => {
            const tObj = nyx.board.get(it.key);
            if (!tObj || !it.color) return;
            const { x, y } = math.hexToScreen(tObj.q, tObj.r, this.originX, this.originY, this.hexRadius);
            placedBatch.push({
              cx: x, cy: y, radius: this.hexRadius * pScale,
              colorName: it.color, seedPhase: tObj.seedPhase, seedTilt: tObj.seedTilt, customAlpha: outA
            });
          });
        }
      }
      if (this.stagedPlacement && !fx.matchEndAnim) {
        const sp = this.stagedPlacement;
        const { x, y } = math.hexToScreen(sp.q, sp.r, this.originX, this.originY, this.hexRadius);
        const anim = fx.tileAnims.get(sp.key);
        if (anim && anim.bezelAlpha > 0.001) {
          fx.drawBoardBezelHex(ctx, math, cState, bz, this.zoom, x, y, effR, anim.bezelColor, anim.bezelColor, ghostBgOp * anim.bezelAlpha, ghostBorderOp * anim.bezelAlpha);
        }
        placedBatch.push({
          cx: x, cy: y, radius: this.hexRadius * pScale * (anim?.scale ?? 1.0),
          colorName: sp.color, seedPhase: sp.seedPhase, seedTilt: sp.seedTilt, customAlpha: 1.0
        });
      }
      if (poly && placedBatch.length > 0) poly.drawBatch(ctx, placedBatch, timeSec);
      tfx?.renderWinArches?.(ctx, math, nyx, this.originX, this.originY, this.hexRadius, timeSec, objAlpha);
      if (fx.matchStartAnim || fx.matchEndAnim) return;

      // Material-Format 2-Step Placement Ghost (0.90x full-alpha crystal + green/orange bezel + white anchor dot)
      const active = nyx.getActivePlayer();
      if (this._canLocalActOnBoard() && !nyx.gameOver && !this.stagedPlacement && active?.type === 'human' && this.placementCursor && !this._isModalBlocking()) {
        const spawnScale = tfx ? tfx.getTurnSpawnScale() : 1.0;
        if (spawnScale > 0.005) {
          const cur = this.placementCursor;
          const { x, y } = math.hexToScreen(cur.q, cur.r, this.originX, this.originY, this.hexRadius);
          const canPlace = rules.canPlaceAt(nyx, cur.q, cur.r, active);
          const gCol = canPlace ? '#22c55e' : '#f97316';
          if (spawnScale < 0.999) {
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(spawnScale, spawnScale);
            fx.drawBoardBezelHex(ctx, math, cState, bz, this.zoom, 0, 0, effR, gCol, gCol, ghostBgOp, ghostBorderOp);
            ctx.restore();
          } else {
            fx.drawBoardBezelHex(ctx, math, cState, bz, this.zoom, x, y, effR, gCol, gCol, ghostBgOp, ghostBorderOp);
          }
          if (poly && active.color) {
            poly.drawComponent(ctx, x, y, this.hexRadius * (cState.unplacedScale ?? 0.90) * spawnScale, active.color, timeSec, false, false, 1.0, 0.25, 0.15);
          }
          ctx.save();
          ctx.beginPath();
          ctx.arc(x, y, 4 * spawnScale, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.restore();
        }
      }

      tfx?.renderActivePulses?.(ctx, math, this.originX, this.originY, this.hexRadius, this.placementCursor);
      fx.renderCaptureAndWinFX(ctx, math, nyx, this.originX, this.originY, this.hexRadius, dt, timeSec);
    }
  }

  const instance = new NyxRendererClass();
  global.NyxRendererClass = NyxRendererClass;
  global.NyxRenderer = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_Renderer', instance);
})(typeof window !== 'undefined' ? window : this);
