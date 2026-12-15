/**
 * @fileoverview Sigilverse/cells/render/Board_Renderer.js - Board Viewport, Background Cache, Match Anims & Tile Bezels
 * @description Core BoardRenderer class: camera/zoom, offscreen background cache, match start/end tile animations,
 *   zoom-scoped bezel hex stamp renderer, and dynamic tile override collection.
 */

(function(global) {
  'use strict';

  const UNIT_HEX_CORNERS = Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 180) * (30 + 60 * k);
    return { cos: Math.cos(a), sin: Math.sin(a) };
  });

  class BoardRendererClass {
    constructor() {
      this.canvas = null;
      this.ctx = null;
      this.mountedEngine = null;

      // Board Dimensions & Geometry
      this.hexRadius = 24; this.baseHexRadius = 24;
      this.currentBoardRadius = null;
      this.originX = 0; this.originY = 0;
      this.pulseTime = 0; this.elapsedTime = 0;

      // Camera Zoom & Pan Mechanics
      this.zoom = 1.0; this.targetZoom = 1.0;
      this.panX = 0; this.panY = 0;
      this.targetPanX = 0; this.targetPanY = 0;

      // Offscreen Background Grid & Ring Outline Cache
      this.bgCanvas = (typeof document !== 'undefined') ? document.createElement('canvas') : null;
      this.bgCtx = this.bgCanvas ? this.bgCanvas.getContext('2d') : null;
      this.bgKey = '';
      this.bgOrigin = { x: 0, y: 0 };
      this.matchStartAnim = null;
      this.matchEndAnim = null;
      this.objFadeCanvas = (typeof document !== 'undefined') ? document.createElement('canvas') : null;
      this.objFadeCtx = this.objFadeCanvas ? this.objFadeCanvas.getContext('2d') : null;
    }

    /**
     * Mounts the board renderer directly into the Hex_UI_Engine boardFrame aperture.
     */
    mount(hexUIEngine) {
      if (!hexUIEngine) return;
      this.mountedEngine = hexUIEngine;
      hexUIEngine.boardRenderDelegate = (ctx, ox, oy, node) => this.renderInsideFrame(ctx, ox, oy, node);
    }

    /**
     * Optional standalone initialization for fallback canvas drawing.
     * @param {HTMLCanvasElement} canvasElement
     */
    init(canvasElement) {
      this.canvas = canvasElement;
      this.ctx = canvasElement.getContext('2d');
      this.resizeStandalone();
      window.addEventListener('resize', () => this.resizeStandalone());
    }

    /**
     * Calculates the dynamic camera zoom that frames the board's bounding box
     * to maintain a consistent relative visual size, while keeping base tile size fixed.
     * @param {number|null} boardR - Board radius in rings
     * @returns {number}
     */
    getStandardZoom(boardR = null) {
      const state = global.GameState, r = boardR !== null ? boardR : (state?.boardRadius || 6);
      const boxRatio = Math.max((Math.sqrt(3) * (2 * r + 1)) / (13 * Math.sqrt(3)), (3 * r + 2) / 20);
      return (1.0 / boxRatio) * (global.COSMOS_STATE?.zoomBaseScale ?? 0.66);
    }

    getZoomLimits(boardR = null) {
      const base = this.getStandardZoom(boardR), cs = global.COSMOS_STATE || {};
      return { minZoom: Math.max(0.15, base * (1.0 - (cs.zoomOutBuffer ?? 0.20))), maxZoom: Math.max(0.3, cs.zoomClosestTile ?? 1.50) };
    }

    resizeStandalone() {
      if (!this.canvas) return;
      const rect = this.canvas.parentElement ? this.canvas.parentElement.getBoundingClientRect() : this.canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      this.canvas.width = rect.width * dpr;
      this.canvas.height = rect.height * dpr;
      this.ctx.resetTransform();
      this.ctx.scale(dpr, dpr);

      this.baseHexRadius = Math.min(rect.width, rect.height) / (6 * 2 + 3.8);
      this.hexRadius = this.baseHexRadius * this.zoom;
      this.originX = (rect.width * 0.5) + this.panX;
      this.originY = (rect.height * 0.5) + this.panY;
    }

    /**
     * Renders the static empty hex grid and concentric ring outlines onto an offscreen canvas.
     */
    renderBackgroundCache(state, math, boardR, cState, bz) {
      if (!this.bgCanvas || !this.bgCtx) return;
      const hexR = this.baseHexRadius;
      const halfW = Math.ceil((boardR + 1.5) * Math.sqrt(3) * hexR) + 60;
      const halfH = Math.ceil((boardR + 1.5) * 1.5 * hexR + hexR) + 60;
      const w = halfW * 2, h = halfH * 2;

      if (this.bgCanvas.width !== w || this.bgCanvas.height !== h) {
        this.bgCanvas.width = w; this.bgCanvas.height = h;
      } else {
        this.bgCtx.clearRect(0, 0, w, h);
      }
      this.bgOrigin.x = halfW; this.bgOrigin.y = halfH;

      const tBgOp = cState.tileBgOpacity ?? 0.20, tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const tStepDec = cState.tileStepDecrement ?? 0.25, tSteps = cState.tileInnerSteps ?? 3, tStepThick = cState.tileStepThickness ?? 2.0;
      const effR = hexR - 1.5;

      const bgDrawBezel = (hx, hy, hr, fillCol, glowCol, bgOp, borderOp) => {
        if (!bz) return math.drawHexagon(this.bgCtx, hx, hy, hr, fillCol, glowCol, 2.0);
        const verts = UNIT_HEX_CORNERS.map(c => ({ x: hx + hr * c.cos, y: hy + hr * c.sin }));
        const style = {
          bgColor: fillCol, bgOpacity: bgOp, strokeColor: glowCol, strokeOpacity: borderOp,
          innerHighlight: {
            enabled: true, color: glowCol, steps: tSteps, stepThickness: tStepThick,
            borderOpacity: borderOp, stepDecrement: tStepDec, zoom: 1.0, drawBoundaryLine: false
          }
        };
        bz.renderFrameBezel(this.bgCtx, verts, style);
      };

      for (const tile of state.board.values()) {
        const { x, y } = math.hexToScreen(tile.q, tile.r, halfW, halfH, hexR);
        bgDrawBezel(x, y, effR, 'rgba(15, 23, 42, 0.35)', 'rgba(56, 189, 248, 0.14)', tBgOp, tBorderOp);
      }

      if (global.BoardOverlayRenderer?.drawRingOutlines) {
        global.BoardOverlayRenderer.drawRingOutlines(this.bgCtx, math, halfW, halfH, hexR, boardR, 1.0);
      }
    }

    /**
     * Converts a screen pixel coordinate into board axial (q, r).
     * Automatically inverts the Hex_UI_Engine boardFrame matrix if mounted.
     * @param {number} screenX
     * @param {number} screenY
     * @returns {{ q: number, r: number } | null}
     */
    screenToAxial(screenX, screenY) {
      const math = global.HexMath;
      if (!math) return null;
      if (this.mountedEngine?.boardFrame) {
        const frame = this.mountedEngine.boardFrame;
        const local = (typeof frame.screenToLocal === 'function') ? frame.screenToLocal(screenX, screenY) : { x: screenX - (frame.position?.x || 0), y: screenY - (frame.position?.y || 0) };
        return math.screenToHex(local.x - this.panX, local.y - this.panY, 0, 0, this.hexRadius);
      }
      return math.screenToHex(screenX, screenY, this.originX, this.originY, this.hexRadius);
    }

    /**
     * Adjusts target camera zoom with optional focal point.
     * @param {number} newZoom
     * @param {number|null} cursorX
     * @param {number|null} cursorY
     */
    setZoom(newZoom, cursorX = 0, cursorY = 0) {
      if (global.GameState?.cameraLocked) return;
      const { minZoom, maxZoom } = this.getZoomLimits();
      const clamped = Math.max(minZoom, Math.min(maxZoom, newZoom));
      if (cursorX !== null && cursorY !== null && this.targetZoom > 0) {
        const wx = (cursorX - this.targetPanX) / this.targetZoom, wy = (cursorY - this.targetPanY) / this.targetZoom;
        this.targetPanX = cursorX - (wx * clamped);
        this.targetPanY = cursorY - (wy * clamped);
      }
      this.targetZoom = clamped;
      if (global.COSMOS_STATE) { global.COSMOS_STATE.targetZoom = clamped; global.COSMOS_STATE.targetPanX = this.targetPanX; global.COSMOS_STATE.targetPanY = this.targetPanY; }
    }

    panBy(dx, dy) {
      if (global.GameState?.cameraLocked) return;
      this.targetPanX += dx;
      this.targetPanY += dy;
    }
    invalidateBackground() { this.bgKey = ''; }

    _getMatchAnimTimings() {
      const beatSec = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
      return {
        beatSec,
        tileSpawnSec: beatSec * 3,
        ringSpacingSec: beatSec * 0.5,
        boundaryFadeSec: beatSec
      };
    }

    startMatchStartAnim(boardR, optionsOrCb = null) {
      this.matchEndAnim = null;
      const opts = (typeof optionsOrCb === 'function') ? { onComplete: optionsOrCb } : (optionsOrCb || {});
      const { beatSec, tileSpawnSec, ringSpacingSec, boundaryFadeSec } = this._getMatchAnimTimings();
      const totalRingsTime = Math.max(0, boardR) * ringSpacingSec + tileSpawnSec;
      const objectsFadeSec = Math.max(0, Number(opts.objectsFadeSec) || 0);
      this.matchStartAnim = {
        boardR,
        elapsed: 0,
        tileSpawnSec,
        ringSpacingSec,
        boundaryFadeSec,
        objectsFadeSec,
        gsfDelaySec: beatSec,
        gsfPlayed: false,
        silent: !!opts.silent,
        totalRingsTime,
        totalDuration: totalRingsTime + boundaryFadeSec + objectsFadeSec,
        onComplete: opts.onComplete || null
      };
      this.bgKey = '';
    }

    startMatchEndAnim(boardR, options = {}) {
      this.matchStartAnim = null;
      const { beatSec, tileSpawnSec, ringSpacingSec, boundaryFadeSec } = this._getMatchAnimTimings();
      const objectsFadeSec = beatSec * 3;
      const despawnRingsDur = Math.max(0, boardR) * ringSpacingSec + tileSpawnSec;
      this.matchEndAnim = {
        boardR,
        elapsed: 0,
        objectsFadeSec,
        tileSpawnSec,
        ringSpacingSec,
        boundaryFadeSec,
        despawnRingsDur,
        soundDelaySec: objectsFadeSec + beatSec,
        soundPlayed: false,
        useGSF: !!options.useGSF,
        silent: !!options.silent,
        totalDuration: objectsFadeSec + boundaryFadeSec + despawnRingsDur,
        onComplete: options.onComplete || null
      };
      this.bgKey = '';
    }

    cancelMatchStartAnim() {
      this.matchStartAnim = null;
      this.matchEndAnim = null;
      this.bgKey = '';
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

    getTileSpawnScale(ring) {
      const anim = this.matchStartAnim;
      if (!anim) return 1.0;
      const localT = anim.elapsed - ring * anim.ringSpacingSec;
      if (localT <= 0) return 0.0;
      return this._evalOvershootCurve(localT / Math.max(0.016, anim.tileSpawnSec));
    }

    getTileDespawnScale(ring) {
      const anim = this.matchEndAnim;
      if (!anim) return 1.0;
      const ringsStart = anim.objectsFadeSec + anim.boundaryFadeSec;
      if (anim.elapsed <= ringsStart) return 1.0;
      const ringOffset = Math.max(0, anim.boardR - ring) * anim.ringSpacingSec;
      const localT = (anim.elapsed - ringsStart) - ringOffset;
      if (localT <= 0) return 1.0;
      const u = Math.min(1.0, localT / Math.max(0.016, anim.tileSpawnSec));
      return this._evalOvershootCurve(1.0 - u);
    }

    getMatchStartObjectsAlpha() {
      const anim = this.matchStartAnim;
      if (!anim || !anim.objectsFadeSec || anim.objectsFadeSec <= 0) return 1.0;
      const fadeStart = anim.totalRingsTime + anim.boundaryFadeSec;
      if (anim.elapsed <= fadeStart) return 0.0;
      return Math.min(1.0, (anim.elapsed - fadeStart) / Math.max(0.016, anim.objectsFadeSec));
    }

    getMatchEndObjectsAlpha() {
      const anim = this.matchEndAnim;
      if (!anim) return 1.0;
      if (anim.elapsed >= anim.objectsFadeSec) return 0.0;
      return Math.max(0.0, 1.0 - (anim.elapsed / Math.max(0.016, anim.objectsFadeSec)));
    }

    _drawAnimatedBaseTiles(ctx, state, math, cState, bz, scaleFn) {
      const hexR = this.baseHexRadius;
      const effR = hexR - 1.5;
      const tBgOp = cState.tileBgOpacity ?? 0.20, tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const tStepDec = cState.tileStepDecrement ?? 0.25, tSteps = cState.tileInnerSteps ?? 3, tStepThick = cState.tileStepThickness ?? 2.0;

      for (const tile of state.board.values()) {
        const tileScale = scaleFn(math.hexDistance(tile.q, tile.r));
        if (tileScale <= 0.001) continue;
        const { x, y } = math.hexToScreen(tile.q, tile.r, 0, 0, hexR);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(tileScale, tileScale);
        if (!bz) {
          math.drawHexagon(ctx, 0, 0, effR, 'rgba(15, 23, 42, 0.35)', 'rgba(56, 189, 248, 0.14)', 2.0);
        } else {
          const verts = UNIT_HEX_CORNERS.map(c => ({ x: effR * c.cos, y: effR * c.sin }));
          bz.renderFrameBezel(ctx, verts, {
            bgColor: 'rgba(15, 23, 42, 0.35)', bgOpacity: tBgOp,
            strokeColor: 'rgba(56, 189, 248, 0.14)', strokeOpacity: tBorderOp,
            innerHighlight: {
              enabled: true, color: 'rgba(56, 189, 248, 0.14)', steps: tSteps,
              stepThickness: tStepThick, borderOpacity: tBorderOp, stepDecrement: tStepDec,
              zoom: 1.0, drawBoundaryLine: false
            }
          });
        }
        ctx.restore();
      }
    }

    renderMatchStartBackground(ctx, state, math, boardR, cState, bz, dt) {
      const anim = this.matchStartAnim;
      if (!anim) return false;
      anim.elapsed += Math.min(0.1, Math.max(0, dt));
      if (!anim.gsfPlayed && anim.elapsed >= (anim.gsfDelaySec || 0)) {
        anim.gsfPlayed = true;
        if (!anim.silent) global.AudioSynth?.playGameStartFinish?.();
      }

      ctx.save();
      ctx.translate(this.originX, this.originY);
      ctx.scale(this.zoom, this.zoom);
      this._drawAnimatedBaseTiles(ctx, state, math, cState, bz, r => this.getTileSpawnScale(r));

      if (anim.elapsed >= anim.totalRingsTime && global.BoardOverlayRenderer?.drawRingOutlines) {
        const bAlpha = Math.min(1.0, (anim.elapsed - anim.totalRingsTime) / Math.max(0.016, anim.boundaryFadeSec));
        if (bAlpha > 0.001) {
          global.BoardOverlayRenderer.drawRingOutlines(ctx, math, 0, 0, this.baseHexRadius, boardR, 1.0, bAlpha);
        }
      }
      ctx.restore();

      if (anim.elapsed >= anim.totalDuration) {
        const cb = anim.onComplete;
        this.matchStartAnim = null;
        this.bgKey = '';
        if (typeof cb === 'function') {
          if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => cb());
          else cb();
        }
      }
      return true;
    }

    renderMatchEndBackground(ctx, state, math, boardR, cState, bz, dt) {
      const anim = this.matchEndAnim;
      if (!anim) return false;
      if (anim.completed) return true;
      anim.elapsed += Math.min(0.1, Math.max(0, dt));
      if (!anim.soundPlayed && anim.elapsed >= anim.soundDelaySec) {
        anim.soundPlayed = true;
        if (!anim.silent) {
          if (anim.useGSF) global.AudioSynth?.playGameStartFinish?.();
          else global.AudioSynth?.playGameOver?.();
        }
      }
      // During the 3 H-Beat object fade-out, static tiles + boundaries stay full strength via bgCanvas
      if (anim.elapsed < anim.objectsFadeSec) return false;

      ctx.save();
      ctx.translate(this.originX, this.originY);
      ctx.scale(this.zoom, this.zoom);
      this._drawAnimatedBaseTiles(ctx, state, math, cState, bz, r => this.getTileDespawnScale(r));

      const despawnT = anim.elapsed - anim.objectsFadeSec;
      if (despawnT < anim.boundaryFadeSec && global.BoardOverlayRenderer?.drawRingOutlines) {
        const bAlpha = Math.max(0.0, 1.0 - (despawnT / Math.max(0.016, anim.boundaryFadeSec)));
        if (bAlpha > 0.001) {
          global.BoardOverlayRenderer.drawRingOutlines(ctx, math, 0, 0, this.baseHexRadius, boardR, 1.0, bAlpha);
        }
      }
      ctx.restore();

      if (anim.elapsed >= anim.totalDuration) {
        anim.completed = true;
        const cb = anim.onComplete;
        const finishAnim = () => {
          if (typeof cb === 'function') cb();
          if (this.matchEndAnim === anim) {
            this.matchEndAnim = null;
            this.bgKey = '';
          }
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(finishAnim);
        else finishAnim();
      }
      return true;
    }

    resetCamera(instant = false) {
      if (global.GameState?.cameraLocked) return;
      const stdZoom = this.getStandardZoom();
      this.targetZoom = stdZoom; this.targetPanX = 0; this.targetPanY = 0;
      if (instant) {
        this.zoom = stdZoom; this.panX = 0; this.panY = 0; this.bgKey = '';
      }
      if (global.COSMOS_STATE) {
        global.COSMOS_STATE.targetZoom = stdZoom;
        global.COSMOS_STATE.targetPanX = 0;
        global.COSMOS_STATE.targetPanY = 0;
        if (instant) {
          global.COSMOS_STATE.zoom = stdZoom;
          global.COSMOS_STATE.panX = 0;
          global.COSMOS_STATE.panY = 0;
        }
      }
    }
    render() {}
  }

  BoardRendererClass.UNIT_HEX_CORNERS = UNIT_HEX_CORNERS;

  const boardRendererInstance = new BoardRendererClass();
  global.BoardRendererClass = BoardRendererClass;
  global.BoardRenderer = boardRendererInstance;

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const proto = global.BoardRendererClass?.prototype;
  if (!proto) {
    console.error('[Board_Renderer_1.1] BoardRendererClass is not defined. Ensure Board_Renderer_1.0.js is loaded first.');
    return;
  }

  const UNIT_HEX_CORNERS = global.BoardRendererClass?.UNIT_HEX_CORNERS || Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 180) * (30 + 60 * k);
    return { cos: Math.cos(a), sin: Math.sin(a) };
  });

  /**
   * Shared HexBezelRenderer wrapper for dynamic board tile borders & overlays.
   * Uses a zoom-scoped offscreen stamp cache for unrotated tiles to eliminate per-tile ctx.clip() overhead.
   */
  proto._drawBoardBezelHex = function(ctx, math, cState, bz, hx, hy, hr, fillCol, glowCol, bgOp, borderOp, outerCol = null, rotationRad = 0) {
    if (!bz) return math.drawHexagon(ctx, hx, hy, hr, fillCol, glowCol, 2.0);
    const tStepDec = cState.tileStepDecrement ?? 0.25, tSteps = cState.tileInnerSteps ?? 3, tStepThick = cState.tileStepThickness ?? 2.0;
    const cZoom = this.zoom || 1.0;

    if (!rotationRad && hr > 4 && typeof document !== 'undefined' && Math.abs((this.zoom || 1) - (this.targetZoom || 1)) < 0.005) {
      const rKey = Math.round(hr * 2);
      if (this._tileBezelZoomKey !== rKey) {
        this._tileBezelZoomKey = rKey;
        this._tileBezelCache = new Map();
      }
      const cache = this._tileBezelCache || (this._tileBezelCache = new Map());
      const bgQ = Math.round(Math.max(0, Math.min(1, bgOp)) * 50);
      const bdQ = Math.round(Math.max(0, Math.min(1, borderOp)) * 50);
      const key = `${fillCol}|${glowCol}|${bgQ}|${bdQ}|${outerCol || ''}|${tSteps}|${tStepThick}|${tStepDec}`;
      let stamp = cache.get(key);
      if (!stamp) {
        if (cache.size >= 64) cache.clear();
        const pad = outerCol ? Math.ceil(7 * cZoom * 2 + 8) : 6;
        const half = Math.ceil(hr + pad);
        const size = half * 2;
        const sc = document.createElement('canvas');
        sc.width = size; sc.height = size;
        const sCtx = sc.getContext('2d');
        const verts = UNIT_HEX_CORNERS.map(c => ({ x: half + hr * c.cos, y: half + hr * c.sin }));
        const style = {
          bgColor: fillCol, bgOpacity: bgQ / 50, strokeColor: glowCol, strokeOpacity: bdQ / 50,
          innerHighlight: {
            enabled: true, color: glowCol, steps: tSteps, stepThickness: tStepThick,
            borderOpacity: bdQ / 50, stepDecrement: tStepDec, zoom: cZoom, drawBoundaryLine: false
          }
        };
        if (outerCol) style.outerHighlight = { enabled: true, color: outerCol, steps: 3, reach: 7 * cZoom, intensity: 0.95 };
        bz.renderFrameBezel(sCtx, verts, style);
        stamp = { canvas: sc, half };
        cache.set(key, stamp);
      }
      ctx.drawImage(stamp.canvas, hx - stamp.half, hy - stamp.half);
      return;
    }

    const cosR = rotationRad ? Math.cos(rotationRad) : 1, sinR = rotationRad ? Math.sin(rotationRad) : 0;
    const verts = UNIT_HEX_CORNERS.map(c => ({
      x: hx + hr * (c.cos * cosR - c.sin * sinR),
      y: hy + hr * (c.sin * cosR + c.cos * sinR)
    }));
    const style = {
      bgColor: fillCol, bgOpacity: bgOp, strokeColor: glowCol, strokeOpacity: borderOp,
      innerHighlight: {
        enabled: true, color: glowCol, steps: tSteps, stepThickness: tStepThick,
        borderOpacity: borderOp, stepDecrement: tStepDec, zoom: cZoom, drawBoundaryLine: false
      }
    };
    if (outerCol) {
      style.outerHighlight = { enabled: true, color: outerCol, steps: 3, reach: 7 * cZoom, intensity: 0.95 };
    }
    bz.renderFrameBezel(ctx, verts, style);
  };

  /**
   * Collects locked/deactivating sigil tile border styles and active spell flower tiles.
   */
  proto._collectDynamicTileOverrides = function(state, math) {
    const activeTileStyles = [];
    const resolver = global.SigilResolver;
    const allSigilCands = (state.allCandidates?.length > 0) ? state.allCandidates : (state.activeSigils || []);
    if (resolver?.isTransitionActive && resolver?.deactivatingSigilIds?.size > 0) {
      allSigilCands.forEach(s => {
        if (resolver.deactivatingSigilIds.has(s.id) && Array.isArray(s.tiles)) {
          const elem = global.BoardOverlayRenderer?._getElemInfo?.(s.element);
          const tileAlpha = Math.max(0.0, 1.0 - resolver.transitionProgress);
          if (tileAlpha > 0.001) {
            const style = { bg: elem?.color || '#ffffff', stroke: elem?.secondary || elem?.sec || '#38bdf8', alpha: tileAlpha };
            s.tiles.forEach(tk => activeTileStyles.push({ tk, style }));
          }
        }
      });
    }
    if (state.activeSigilIds?.size > 0) {
      allSigilCands.forEach(s => {
        if (state.activeSigilIds.has(s.id) && Array.isArray(s.tiles)) {
          if (s.tiles.every(tk => !state.board?.get(tk)?.color)) return;
          const elem = global.BoardOverlayRenderer?._getElemInfo?.(s.element);
          let tileAlpha = 1.0;
          if (global.SpellWarp?.isPickingUp && s.id === global.SpellWarp?.pickingUpSigilId) {
            const p = global.SpellWarp?.pickupProgress ?? global.BoardRippleRenderer?.materialPickupProgress ?? 0.0;
            tileAlpha = Math.max(0.0, 1.0 - p);
          } else if (global.SpellWarp?.isPlacing && s.id === global.SpellWarp?.placingSigilId) {
            const p = global.SpellWarp?.placementProgress ?? global.BoardRippleRenderer?.materialPlacementProgress ?? 1.0;
            tileAlpha = Math.min(1.0, Math.max(0.0, p));
          } else if (resolver?.isTransitionActive && (resolver.newlyFormedSigilIds?.has(s.id) || resolver.activatingSigilIds?.has(s.id))) {
            tileAlpha = resolver.transitionProgress;
          }
          if (global.BoardRippleRenderer?.isSigilDetonating?.(s.id)) {
            tileAlpha = global.BoardRippleRenderer.getResonantSigilBackTileAlpha(s.id);
          }
          if (global.BoardRippleRenderer?.fadingExpiringSigilIds?.has(s.id)) {
            tileAlpha *= (global.BoardRippleRenderer.fadingExpiringProgress ?? 1.0);
          }
          if (global.BoardRippleRenderer?.getBurnSigilFadeAlpha) {
            tileAlpha *= global.BoardRippleRenderer.getBurnSigilFadeAlpha(s.id);
          }
          tileAlpha *= (global.TurnLogPlayer?.getSigilAlpha?.(s.id) ?? 1.0);
          if (tileAlpha > 0.001) {
            const style = { bg: elem?.color || '#ffffff', stroke: elem?.secondary || elem?.sec || '#38bdf8', alpha: tileAlpha };
            s.tiles.forEach(tk => activeTileStyles.push({ tk, style }));
          }
        }
      });
    }
    const outSigilStyles = global.TurnLogPlayer?.getOutgoingActiveTileStyles?.(global.BoardOverlayRenderer);
    if (outSigilStyles && outSigilStyles.length > 0) {
      for (let i = 0; i < outSigilStyles.length; i++) activeTileStyles.push(outSigilStyles[i]);
    }

    const spellFlowerMap = new Map();
    const cr = global.BoardCursorRenderer;
    if (math.getFlowerTiles && cr?.getFlowerTransition) {
      const ft = cr.getFlowerTransition(state);
      const spec = ft.active ? cr.getFlowerRenderSpec(state, math) : ft.snapshot;
      if (spec && ft.alpha > 0.001) {
        spec.tiles.forEach(tk => spellFlowerMap.set(tk, { col: spec.col, unp: spec.unp, alpha: ft.alpha }));
      }
    }
    return { activeTileStyles, spellFlowerMap };
  };
})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Board_Renderer', global.BoardRenderer);
})(typeof window !== 'undefined' ? window : this);
