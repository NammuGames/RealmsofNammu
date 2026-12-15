/**
 * @fileoverview Polyeris/cells/render/Polyeris_Render_Core.js - Polyeris Board Cache, Lifecycle, Fade Layers & Hex Primitives
 * @description Mounts onto HexUIEngine.boardRenderDelegate with:
 *   - Cached 235-tile hexagram offscreen background (neutral tiles + active player zones tinted
 *     at Puzzle active-sigil opacity: tileBgOpacity 0.20 / tileBorderOpacity 0.60)
 *   - Smooth 60-degree pass-and-play board rotation placing the active player's zone at the bottom
 *   - Upright CheTo rendering via ChetoRenderer (per-player base polygon/orientation/color,
 *     Bard Mode when paired, Seek-Gray #b8d1f4 for Tomb Stones)
 *   - Interactive move/capture/join/En-Passant/home-placement highlights & click handling
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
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
      this.resetCamera(true);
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
  }

  PolyerisRendererClass._helpers = {
    UNIT_HEX_CORNERS,
    shortestAngleDelta
  };

  const instance = new PolyerisRendererClass();
  global.PolyerisRendererClass = PolyerisRendererClass;
  global.PolyerisRenderer = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Renderer', instance);
})(typeof window !== 'undefined' ? window : this);
