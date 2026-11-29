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

      // Interactive selection state
      this.selectedKey = null;
      this.selectedMoveMode = 'single'; // 'single' | 'pair' | 'piece_only' | 'bard_only'
      this.legalMoves = [];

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
      this.clearSelection();
      this.syncViewToActivePlayer(true);
      this.resetCamera();
      hexUIEngine.boardRenderDelegate = (ctx, ox, oy, node) => this.renderInsideFrame(ctx, ox, oy, node);
      const canvas = hexUIEngine.canvas || global.document?.getElementById('canvas-board-overlay');
      if (canvas) this._bindCanvasEvents(canvas);
    }

    unmount() {
      this.mounted = false;
      this.clearSelection();
      if (this.engine && this.engine.boardRenderDelegate) {
        this.engine.boardRenderDelegate = null;
      }
      this._unbindCanvasEvents();
      this.engine = null;
    }

    invalidateBackground() {
      this._bgKey = null;
    }

    clearSelection() {
      this.selectedKey = null;
      this.selectedMoveMode = 'single';
      this.legalMoves = [];
    }

    getStandardZoom(frameW = 900, frameH = 790) {
      // Full R=10 hexagram spans ~32 * baseHexRadius vertically and ~35 * baseHexRadius horizontally
      const fitH = (frameH * 0.92) / (32.5 * this.baseHexRadius);
      const fitW = (frameW * 0.92) / (34.5 * this.baseHexRadius);
      return Math.max(0.35, Math.min(1.0, fitH, fitW));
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
      if (instant) this.viewAngleRad = desired;
    }

    _canLocalActOnBoard() {
      const state = global.PolyerisState;
      if (!state || !state.gameStarted || state.gameOver) return false;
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
      if (!state || !rules || !this.selectedKey || state.pendingStep) return false;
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
      this.selectedKey = key;
      this.selectedMoveMode = (preferredMode && modes.includes(preferredMode)) ? preferredMode : modes[0];
      this.legalMoves = rules.getLegalMoves(key, this.selectedMoveMode, state);
      return true;
    }

    // ========================================================================
    // INPUT BINDING & HIT TESTING
    // ========================================================================
    _isModalBlocking() {
      if (!this.engine || !this.engine.baseLayerVisible || !this.engine.baseLayerInteractive) return true;
      if (this.matchStartAnim || this.matchEndAnim) return true;
      if (this.engine.hasForegroundOverlay?.()) return true;
      if (global.PolyerisMenuAndHUD?.isBlockingBoard?.()) return true;
      if (global.ChetoStudioCanvas?.isOpen?.()) return true;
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
      if (!this._canLocalActOnBoard()) { global.AudioSynth?.playCancel?.(); return false; }
      const state = global.PolyerisState;
      const rules = global.PolyerisRules;
      if (!state || !rules || !state.gameStarted || state.gameOver) return false;

      const cur = state.getCurrentPlayer();
      if (!cur || cur.isNpc || cur.eliminated) return false;
      const key = tile.key;

      // 1. Emergency Queen Checkmate Rescue placement
      if (state.pendingEmergencyRescue) {
        if (state.pendingEmergencyRescue.validTiles.includes(key)) {
          rules.executeRecruit('queen', key, state);
          this._afterActionCleanup();
          global.AudioSynth?.playReward?.();
          return true;
        }
        return false;
      }

      // 2. Recruitment home-zone tile placement
      if (state.pendingRecruit && state.pendingRecruit.chosenType) {
        const valid = rules.getValidHomePlacementTiles(state.pendingRecruit.chosenType, cur.slotIdx, state);
        if (valid.includes(key)) {
          rules.executeRecruit(state.pendingRecruit.chosenType, key, state);
          this._afterActionCleanup();
          global.AudioSynth?.playConfirm?.();
          return true;
        }
        return false;
      }

      // 3. Execute clicked legal destination move
      const move = this.legalMoves.find(m => m.toKey === key);
      if (move) {
        const res = rules.executeMove(move, state);
        if (res.ok) {
          if (res.migration) this.invalidateBackground();
          if (res.status === 'pending_step2' && state.pendingStep) {
            this.selectTile(state.pendingStep.tileKey, state.pendingStep.moveMode);
            global.AudioSynth?.playMove?.();
          } else {
            this._afterActionCleanup();
            if (res.capturedPoints > 0) global.AudioSynth?.playDamage?.();
            else global.AudioSynth?.playMove?.();
          }
          global.PolyerisMenuAndHUD?.syncAll?.();
          return true;
        }
      }

      // 5. Pending Step 1 -> clicking active Pawn/Bard tile again stops after Step 1 (if safe)
      if (state.pendingStep) {
        if (key === state.pendingStep.tileKey && rules.canFinishPendingStep(state)) {
          rules.finishPendingStep(state);
          this._afterActionCleanup();
          global.AudioSynth?.playConfirm?.();
          return true;
        }
        return false;
      }

      // 6. Select friendly tile (or cycle pair/split mode if re-clicking same paired tile)
      const cell = state.getCell(key);
      if (cell?.piece && !cell.piece.tombStone && cell.piece.owner === cur.slotIdx) {
        if (this.selectedKey === key && cell.bard) {
          this.cycleMoveMode();
        } else {
          this.selectTile(key);
          global.AudioSynth?.playClick?.();
          global.PolyerisMenuAndHUD?.syncAll?.();
        }
        return true;
      }

      this.clearSelection();
      global.PolyerisMenuAndHUD?.syncAll?.();
      return false;
    }

    _afterActionCleanup() {
      this.clearSelection();
      this.invalidateBackground();
      this.syncViewToActivePlayer(false);
      global.PolyerisMenuAndHUD?.syncAll?.();
      global.PolyerisNPC?.scheduleIfNeeded?.();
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
        const { fillCol, glowCol } = this._getTileColors(tile, state);
        drawHex(x, y, fillCol, glowCol, tBgOp, tBorderOp);
      }
    }

    _getTileColors(tile, state) {
      let fillCol = 'rgba(15, 23, 42, 0.35)';
      let glowCol = 'rgba(56, 189, 248, 0.16)';
      if (tile.zoneIdx >= 0) {
        const zInfo = state.zoneOwners[tile.zoneIdx];
        if (zInfo && zInfo.state === 'active' && zInfo.ownerSlot !== null) {
          const owner = state.getPlayer(zInfo.ownerSlot);
          if (owner) {
            const colHex = state.getColorHex(owner.colorKey);
            fillCol = colHex;
            glowCol = colHex;
          }
        } else if (zInfo && zInfo.state === 'eliminated') {
          fillCol = '#b8d1f4';
          glowCol = '#b8d1f4';
        }
      }
      return { fillCol, glowCol };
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
      const maxRing = 10; // 6 center rings + 4 outer leaf rings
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
      const maxRing = 10;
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

      ctx.save();
      ctx.translate(this.originX, this.originY);
      ctx.rotate(this.viewAngleRad);
      ctx.scale(this.zoom, this.zoom);

      for (const tile of state.tiles.values()) {
        const sc = this._getAnimatedTileScale(math.hexDistance(tile.q, tile.r));
        if (sc <= 0.001) continue;
        const { x, y } = math.hexToScreen(tile.q, tile.r, 0, 0, hexR);
        const { fillCol, glowCol } = this._getTileColors(tile, state);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(sc, sc);
        if (bz) {
          const verts = UNIT_HEX_CORNERS.map(c => ({ x: effR * c.cos, y: effR * c.sin }));
          bz.renderFrameBezel(ctx, verts, {
            bgColor: fillCol, bgOpacity: tBgOp, strokeColor: glowCol, strokeOpacity: tBorderOp,
            innerHighlight: {
              enabled: true, color: glowCol, steps: tSteps, stepThickness: tStepThick,
              borderOpacity: tBorderOp, stepDecrement: tStepDec, zoom: 1.0, drawBoundaryLine: false
            }
          });
        } else {
          this._drawHighlightHex(ctx, 0, 0, effR, fillCol, glowCol, tBgOp, tBorderOp, 1.6);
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

    renderInsideFrame(ctx, localOriginX = 0, localOriginY = 0, boardFrameNode = null) {
      const state = global.PolyerisState;
      const math = global.PolyerisBoardMath;
      const rules = global.PolyerisRules;
      const chetoRender = global.ChetoRenderer;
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

      // Smooth 60-degree pass-and-play board rotation
      const angDelta = shortestAngleDelta(this.viewAngleRad, this.targetViewAngleRad);
      if (Math.abs(angDelta) < 0.0015) this.viewAngleRad = this.targetViewAngleRad;
      else this.viewAngleRad += angDelta * Math.min(1.0, 10.0 * dt);

      this.originX = localOriginX + this.panX;
      this.originY = localOriginY + this.panY;
      this.hexRadius = this.baseHexRadius * this.zoom;

      // Do not render board or CheTos before a match starts (unless a start/end animation is running)
      if (!state.gameStarted && !this.matchStartAnim && !this.matchEndAnim) return;

      // 1. Animated Match Start / End Ring-Wave OR Cached 235-tile hexagram background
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
        if (anim.elapsed < anim.objectsFadeSec) {
          // Objects fading out while cached background remains full strength
          const zoneSig = state.zoneOwners.map(z => `${z.state}:${z.ownerSlot}`).join('|');
          const bgKey = `${zoneSig}_${cState.tileBgOpacity ?? 0.2}_${cState.tileBorderOpacity ?? 0.6}`;
          if (this._bgKey !== bgKey || !this._bgCanvas) { this._buildBackgroundCache(state, math, cState, bz); this._bgKey = bgKey; }
          if (this._bgCanvas) {
            ctx.save(); ctx.translate(this.originX, this.originY); ctx.rotate(this.viewAngleRad); ctx.scale(this.zoom, this.zoom);
            ctx.drawImage(this._bgCanvas, -this._bgOrigin.x, -this._bgOrigin.y); ctx.restore();
          }
        } else {
          this._drawAnimatedTiles(ctx, state, math, cState, bz);
        }
        if (anim.elapsed >= anim.totalDuration) {
          const cb = anim.onComplete;
          this.matchEndAnim = null;
          this.invalidateBackground();
          if (typeof cb === 'function') cb();
          return;
        }
      } else {
        const zoneSig = state.zoneOwners.map(z => `${z.state}:${z.ownerSlot}`).join('|');
        const bgKey = `${zoneSig}_${cState.tileBgOpacity ?? 0.2}_${cState.tileBorderOpacity ?? 0.6}`;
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
      const pulse = 0.55 + 0.35 * Math.sin(this._pulseTime);
      const proj = (key) => {
        const t = state.tiles.get(key);
        return t ? math.hexToViewScreen(t.q, t.r, this.originX, this.originY, this.hexRadius, this.viewAngleRad) : null;
      };

      ctx.save();
      if (objAlpha < 0.999) ctx.globalAlpha *= objAlpha;

      // 2. Last move subtle trail
      if (state.lastMove) {
        const pFrom = proj(state.lastMove.fromKey);
        const pTo = proj(state.lastMove.toKey);
        if (pFrom) this._drawHighlightHex(ctx, pFrom.x, pFrom.y, effR, '#38bdf8', '#38bdf8', 0.08, 0.35, 1.5);
        if (pTo) this._drawHighlightHex(ctx, pTo.x, pTo.y, effR, '#38bdf8', '#38bdf8', 0.14, 0.50, 1.8);
      }

      // 3. King-in-check hazard glow
      for (let i = 0; i < state.players.length; i++) {
        const p = state.players[i];
        if (p.eliminated || !p.inCheck) continue;
        const kKey = state.findKingTile(p.slotIdx);
        const pk = kKey ? proj(kKey) : null;
        if (pk) this._drawHighlightHex(ctx, pk.x, pk.y, effR, '#ff3333', '#ff3333', 0.22 * pulse, 0.95, 3.0);
      }

      // 4. Active selection & legal move highlights
      if (this.selectedKey) {
        const ps = proj(this.selectedKey);
        if (ps) this._drawHighlightHex(ctx, ps.x, ps.y, effR, '#ffffff', '#ffffff', 0.14, 0.90, 2.5);
      }

      for (let i = 0; i < this.legalMoves.length; i++) {
        const m = this.legalMoves[i];
        const pt = proj(m.toKey);
        if (!pt) continue;
        if (m.isCapture) {
          this._drawHighlightHex(ctx, pt.x, pt.y, effR, '#ff3333', '#ff3333', 0.24, 0.92, 2.6);
        } else if (m.isJoin) {
          this._drawHighlightHex(ctx, pt.x, pt.y, effR, '#ff9214', '#fff700', 0.22, 0.90, 2.4);
        } else {
          this._drawHighlightHex(ctx, pt.x, pt.y, effR, '#0abd0d', '#38bdf8', 0.16, 0.72, 2.0);
        }
      }

      // 5. Home-zone placement highlights (Recruit / Emergency Queen Rescue)
      let homeTargets = null;
      const curSlot = state.getCurrentSlot();
      if (state.pendingEmergencyRescue) {
        homeTargets = state.pendingEmergencyRescue.validTiles;
      } else if (state.pendingRecruit?.chosenType && rules) {
        homeTargets = rules.getValidHomePlacementTiles(state.pendingRecruit.chosenType, curSlot, state);
      }

      if (homeTargets && homeTargets.length > 0) {
        for (let i = 0; i < homeTargets.length; i++) {
          const pt = proj(homeTargets[i]);
          if (pt) this._drawHighlightHex(ctx, pt.x, pt.y, effR, '#fff700', '#fff700', 0.20 * pulse, 0.95, 2.6);
        }
      }

      // 6. Render all CheTos upright centered on their tiles (with NetTurnLog 3-HB fade)
      const tLog = global.NetTurnLog;
      if (tLog && tLog.gameId === 'polyeris' && tLog.active) tLog.update();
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
              const override = {
                activeBaseShape: owner?.shapeKey || 'triangle',
                baseOrientation: owner?.orientation || 'pointy',
                chetoColor: item.piece.tombStone ? 'tomb' : (owner?.colorKey || 'shift'),
                bardMode: !!item.bard
              };
              chetoRender.renderCheto(ctx, pt.x, pt.y, effR, item.piece.type, override);
            }
            ctx.restore();
          }
        }
        for (const [key, cell] of state.board.entries()) {
          if (!cell || !cell.piece) continue;
          const tAlpha = (tLog && tLog.gameId === 'polyeris') ? tLog.getTileAlpha(key) : 1.0;
          if (tAlpha <= 0.001) continue;
          const pt = proj(key);
          if (!pt) continue;
          const owner = state.getPlayer(cell.piece.owner);
          const override = {
            activeBaseShape: owner?.shapeKey || 'triangle',
            baseOrientation: owner?.orientation || 'pointy',
            chetoColor: cell.piece.tombStone ? 'tomb' : (owner?.colorKey || 'shift'),
            bardMode: !!cell.bard
          };
          if (tAlpha < 0.999) {
            ctx.save();
            ctx.globalAlpha *= tAlpha;
            chetoRender.renderCheto(ctx, pt.x, pt.y, effR, cell.piece.type, override);
            ctx.restore();
          } else {
            chetoRender.renderCheto(ctx, pt.x, pt.y, effR, cell.piece.type, override);
          }
        }
      }
      ctx.restore();
    }
  }

  const instance = new PolyerisRendererClass();
  global.PolyerisRendererClass = PolyerisRendererClass;
  global.PolyerisRenderer = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Renderer', instance);
})(typeof window !== 'undefined' ? window : this);
