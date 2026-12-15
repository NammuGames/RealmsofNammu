/**
 * @fileoverview Nyx_Nox_Nott/cells/render/Nyx_Board_Renderer.js - Board Renderer, Camera & Render Loop
 * @description Mounts onto HexUIEngine.boardRenderDelegate with Perch Flower grid, central bilateral
 * mirror spine, cached board tiles + ring outlines, Emerald 2-ring opening flower, camera zoom/pan,
 * and 0.65x settled 3D polyhedron rendering. (Pointer input, staging & Flip Book live in Nyx_Input_And_FlipBook.js.)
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
      this._offTurnCursorActive = false;
      this.flipBookIdx = null;
      this._liveFlipSnap = null;
      this._liveCapCycleIdx = 0;
      this._lastFlipEntry = null;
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
      this.resetCamera(true);
      hexUIEngine.boardRenderDelegate = (ctx, ox, oy, node) => this.renderInsideFrame(ctx, ox, oy, node);
      const canvas = hexUIEngine.canvas || global.document?.getElementById('canvas-board-overlay');
      if (canvas) this._bindCanvasEvents?.(canvas);
    }

    unmount() {
      this.mounted = false;
      this.stagedPlacement = null;
      this.visualAidMode = null;
      this._offTurnCursorActive = false;
      this.flipBookIdx = null;
      this._liveFlipSnap = null;
      this._liveCapCycleIdx = 0;
      this._lastFlipEntry = null;
      global.NyxBoardFX?.resetAll?.();
      if (this.engine && this.engine.boardRenderDelegate) {
        this.engine.boardRenderDelegate = null;
      }
      this._unbindCanvasEvents?.();
      this.engine = null;
    }

    clearTransientFX(opts = {}) {
      this.stagedPlacement = null;
      this.visualAidMode = null;
      this._offTurnCursorActive = false;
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
      return {
        minZoom: Math.max(0.15, base * (1.0 - (cs.zoomOutBuffer ?? 0.20))),
        maxZoom: Math.max(0.3, cs.zoomClosestTile ?? 1.50)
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

    resetCamera(instant = false) {
      const std = this.getStandardZoom();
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
      if (instant) global.NyxBoardFX?.invalidateBackground?.();
    }

    startMatch(boardR = 6, opts = {}) {
      this.placementCursor = { q: 0, r: 0 };
      this.stagedPlacement = null;
      this.upDownAxisState = 0;
      this.visualAidMode = null;
      this._offTurnCursorActive = false;
      this.flipBookIdx = null;
      this._liveFlipSnap = null;
      this._liveCapCycleIdx = 0;
      this._lastFlipEntry = null;
      this.resetCamera(true);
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
        this._offTurnCursorActive = false;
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

    _canLocalActOnBoard() {
      const net = global.NetworkP2PManager;
      if (global.NetTurnLog?.hasPendingEntries?.() || global.NetTurnLog?.active) return false;
      if (global.NyxTurnFX?.isBusy?.()) return false;
      if (net?.isConnected?.() && !net.isLocalPlayersTurn?.()) return false;
      return true;
    }

    isLocalHumanTurn() {
      if (this.isInFlipBook?.()) return false;
      const nyx = global.NyxState, fx = global.NyxBoardFX, em = global.NyxEndMatch;
      if (!nyx || !nyx.matchStarted || nyx.gameOver || fx?.matchStartAnim || fx?.matchEndAnim) return false;
      if (em?.isEndingMatch || em?.isPopupOpen?.()) return false;
      if (!this._canLocalActOnBoard()) return false;
      const active = nyx.getActivePlayer?.();
      return !!(active && active.type === 'human');
    }

    canInspectOffTurn() {
      if (this.isInFlipBook?.()) return false;
      const nyx = global.NyxState, fx = global.NyxBoardFX, em = global.NyxEndMatch;
      if (!nyx || nyx.visualAids === false || !nyx.matchStarted || nyx.gameOver) return false;
      if (fx?.matchStartAnim || fx?.matchEndAnim || em?.isEndingMatch || em?.isPopupOpen?.()) return false;
      if (global.NetTurnLog?.hasPendingEntries?.() || global.NetTurnLog?.active) return false;
      return !this.isLocalHumanTurn();
    }

    getOffTurnAidColorHex() {
      const nyx = global.NyxState, net = global.NetworkP2PManager, tfx = global.NyxTurnFX;
      if (!nyx || !tfx) return '#ffffff';
      if (net?.isConnected?.() && Array.isArray(net.seatOwners)) {
        const idx = net.seatOwners.indexOf(net.myPeerId);
        const localP = (idx >= 0) ? nyx.players?.[idx] : null;
        if (localP?.color) return tfx.getSpellColor(localP.color).hex;
      } else {
        const humans = (nyx.players || []).filter(p => p && p.type === 'human');
        if (humans.length === 1 && humans[0].color) return tfx.getSpellColor(humans[0].color).hex;
      }
      return '#ffffff';
    }

    onMoveApplied(res, opts = {}) {
      if (!res || !res.ok) return;
      if (opts.fromEndTurn) this.visualAidMode = null;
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

      // Emerald Starting 2-Ring Flower
      if (!fx.matchStartAnim && !fx.matchEndAnim) fx.renderOpeningFlower(ctx, nyx, math, cState, bz, this.zoom, this.originX, this.originY, this.hexRadius);

      // Floor Ripples & Visual Aids
      const tfx = global.NyxTurnFX;
      if (!fx.matchStartAnim && !fx.matchEndAnim) {
        fx.updateAndRenderRipples(ctx, math, this.originX, this.originY, this.hexRadius, dt);
        tfx?.renderJointRipples?.(ctx, math, this.originX, this.originY, this.hexRadius);
        tfx?.renderVisualAids?.(ctx, this, nyx, rules, math, cState, bz, this.hexRadius - 1.5, objAlpha);
      }

      // Settled Placed Polyhedra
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

      // 2-Step Placement Ghost (own turn) OR Component Cursor (off-turn visual aid inspection)
      const active = nyx.getActivePlayer();
      if (this.isLocalHumanTurn() && !this.stagedPlacement && this.placementCursor && !this._isModalBlocking()) {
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
      } else if (this.canInspectOffTurn() && (this._offTurnCursorActive || this.visualAidMode) && this.placementCursor && !this._isModalBlocking()) {
        const cur = this.placementCursor;
        const { x, y } = math.hexToScreen(cur.q, cur.r, this.originX, this.originY, this.hexRadius);
        const compBgOp = Math.min(1.0, tBgOp + 0.20);
        const compBorderOp = Math.min(1.0, tBorderOp + 0.20);
        fx.drawBoardBezelHex(ctx, math, cState, bz, this.zoom, x, y, effR, '#ffffff', '#ffffff', compBgOp, compBorderOp);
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
