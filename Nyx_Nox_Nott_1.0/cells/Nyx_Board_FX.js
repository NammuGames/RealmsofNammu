/**
 * @fileoverview Nyx_Nox_Nott_1.0/cells/Nyx_Board_FX.js - Puzzle-Format Board Cache, Ripples & Transitions
 * @description Implements Puzzle_Test_2.5 visual fidelity for Nyx, Nox, Nott:
 * - Offscreen cached 6-ring base hex grid & concentric ring outlines (HexMath.getRingVertices + evenodd bezel)
 * - Ring-by-ring match start overshoot spawn & reverse despawn animations (3 H-Beat tiles + 0.5 H-Beat rings)
 * - 3 H-Beat Emerald (#10b981) 2-ring opening flower bezel transition
 * - Material placement scale settle (0.90 -> 0.65) + 1-band expanding ripple + capture/win FX
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const UNIT_HEX_CORNERS = Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 180) * (30 + 60 * k);
    return { cos: Math.cos(a), sin: Math.sin(a) };
  });

  const H1_SEC = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
  const H3_SEC = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * H1_SEC);
  const EMERALD_COL = '#10b981';

  class NyxBoardFXClass {
    constructor() {
      this.bgCanvas = (typeof document !== 'undefined') ? document.createElement('canvas') : null;
      this.bgCtx = this.bgCanvas ? this.bgCanvas.getContext('2d') : null;
      this.bgKey = '';
      this.bgOrigin = { x: 0, y: 0 };

      this._tileBezelZoomKey = null;
      this._tileBezelCache = new Map();

      this.matchStartAnim = null;
      this.matchEndAnim = null;

      this._flowerTrans = { active: false, fromAlpha: 0, toAlpha: 0, startMs: 0, prevShow: false };
      this.tileAnims = new Map();
      this.ripples = [];
      this.captureFX = [];
    }

    resetAll() {
      this.matchStartAnim = null;
      this.matchEndAnim = null;
      this.bgKey = '';
      this.tileAnims.clear();
      this.ripples = [];
      this.captureFX = [];
      this._flowerTrans = { active: false, fromAlpha: 0, toAlpha: 0, startMs: 0, prevShow: false };
      global.NyxTurnFX?.resetAll?.();
    }

    invalidateBackground() {
      this.bgKey = '';
    }

    drawBoardBezelHex(ctx, math, cState, bz, zoom, hx, hy, hr, fillCol, glowCol, bgOp, borderOp, useCache = true) {
      if (!bz) return math.drawHexagon(ctx, hx, hy, hr, fillCol, glowCol, 2.0);
      const tStepDec = cState.tileStepDecrement ?? 0.25;
      const tSteps = cState.tileInnerSteps ?? 3;
      const tStepThick = cState.tileStepThickness ?? 2.0;

      if (useCache && hr > 4 && typeof document !== 'undefined') {
        const rKey = Math.round(hr * 2);
        if (this._tileBezelZoomKey !== rKey) {
          this._tileBezelZoomKey = rKey;
          this._tileBezelCache.clear();
        }
        const bgQ = Math.round(Math.max(0, Math.min(1, bgOp)) * 50);
        const bdQ = Math.round(Math.max(0, Math.min(1, borderOp)) * 50);
        const key = `${fillCol}|${glowCol}|${bgQ}|${bdQ}|${tSteps}|${tStepThick}|${tStepDec}`;
        let stamp = this._tileBezelCache.get(key);
        if (!stamp) {
          if (this._tileBezelCache.size >= 64) this._tileBezelCache.clear();
          const half = Math.ceil(hr + 6);
          const sc = document.createElement('canvas');
          sc.width = half * 2;
          sc.height = half * 2;
          const sCtx = sc.getContext('2d');
          const verts = UNIT_HEX_CORNERS.map(c => ({ x: half + hr * c.cos, y: half + hr * c.sin }));
          bz.renderFrameBezel(sCtx, verts, {
            bgColor: fillCol, bgOpacity: bgQ / 50, strokeColor: glowCol, strokeOpacity: bdQ / 50,
            innerHighlight: {
              enabled: true, color: glowCol, steps: tSteps, stepThickness: tStepThick,
              borderOpacity: bdQ / 50, stepDecrement: tStepDec, zoom: zoom || 1.0, drawBoundaryLine: false
            }
          });
          stamp = { canvas: sc, half };
          this._tileBezelCache.set(key, stamp);
        }
        ctx.drawImage(stamp.canvas, hx - stamp.half, hy - stamp.half);
        return;
      }

      const verts = UNIT_HEX_CORNERS.map(c => ({ x: hx + hr * c.cos, y: hy + hr * c.sin }));
      bz.renderFrameBezel(ctx, verts, {
        bgColor: fillCol, bgOpacity: bgOp, strokeColor: glowCol, strokeOpacity: borderOp,
        innerHighlight: {
          enabled: true, color: glowCol, steps: tSteps, stepThickness: tStepThick,
          borderOpacity: borderOp, stepDecrement: tStepDec, zoom: zoom || 1.0, drawBoundaryLine: false
        }
      });
    }

    drawRingOutlines(ctx, math, originX, originY, hexRadius, boardRadius = 6, zoom = 1.0, alphaMult = 1.0) {
      if (!ctx || !math || typeof math.getRingVertices !== 'function' || alphaMult <= 0.001) return;
      const cState = global.COSMOS_STATE || {};
      const stepW = (cState.tileStepThickness ?? 2.0) * zoom;
      const steps = cState.tileInnerSteps ?? 3;
      const interiorRings = [0, 3, 6, 9, 12].filter(r => r < boardRadius);
      const subCol = cState.subBorderColor || cState.boardBorderColor || '#3d6eff';
      const outerCol = cState.outerBorderColor || '#953ffd';

      const drawRing = (ring, intensity, color) => {
        const verts = math.getRingVertices(ring);
        if (!verts || verts.length < 3) return;
        const pts = verts.map(v => math.vertexToScreen(v, originX, originY, hexRadius));
        const stepDec = intensity <= 0.20 ? (intensity / steps) : (cState.tileStepDecrement ?? 0.25);
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let i = 0; i < pts.length; i++) {
          if (pts[i].x < minX) minX = pts[i].x;
          if (pts[i].x > maxX) maxX = pts[i].x;
          if (pts[i].y < minY) minY = pts[i].y;
          if (pts[i].y > maxY) maxY = pts[i].y;
        }
        const pad = steps * stepW * 2.0 + 80;
        ctx.save();
        ctx.beginPath();
        ctx.rect(minX - pad, minY - pad, (maxX - minX) + pad * 2, (maxY - minY) + pad * 2);
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.clip('evenodd');
        ctx.strokeStyle = color;
        for (let s = steps; s >= 1; s--) {
          ctx.lineWidth = s * stepW * 2.0;
          ctx.globalAlpha = Math.max(0, intensity - (s - 1) * stepDec) * alphaMult;
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.closePath();
          ctx.stroke();
        }
        ctx.restore();
      };

      for (const r of interiorRings) drawRing(r, 0.14, subCol);
      drawRing(boardRadius, 0.14, outerCol);
    }

    renderBackgroundCache(nyx, math, baseHexR, boardR, cState, bz) {
      if (!this.bgCanvas || !this.bgCtx) return;
      const halfW = Math.ceil((boardR + 1.5) * Math.sqrt(3) * baseHexR) + 60;
      const halfH = Math.ceil((boardR + 1.5) * 1.5 * baseHexR + baseHexR) + 60;
      const w = halfW * 2, h = halfH * 2;
      if (this.bgCanvas.width !== w || this.bgCanvas.height !== h) {
        this.bgCanvas.width = w; this.bgCanvas.height = h;
      } else {
        this.bgCtx.clearRect(0, 0, w, h);
      }
      this.bgOrigin.x = halfW;
      this.bgOrigin.y = halfH;

      const tBgOp = cState.tileBgOpacity ?? 0.20;
      const tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const effR = baseHexR - 1.5;

      for (const tile of nyx.board.values()) {
        const { x, y } = math.hexToScreen(tile.q, tile.r, halfW, halfH, baseHexR);
        this.drawBoardBezelHex(this.bgCtx, math, cState, bz, 1.0, x, y, effR, 'rgba(15, 23, 42, 0.35)', 'rgba(56, 189, 248, 0.14)', tBgOp, tBorderOp, false);
      }
      this.drawRingOutlines(this.bgCtx, math, halfW, halfH, baseHexR, boardR, 1.0, 1.0);
    }

    _evalOvershootCurve(u) {
      if (u <= 0) return 0.0;
      if (u >= 1) return 1.0;
      if (u <= 0.6) {
        const k = u / 0.6;
        return 1.20 * (1 - Math.pow(1 - k, 3));
      }
      const k = (u - 0.6) / 0.4;
      return 1.20 - 0.20 * (k * k * (3 - 2 * k));
    }

    startMatchStartAnim(boardR = 6, onComplete = null, opts = {}) {
      this.matchEndAnim = null;
      const tileSpawnSec = H1_SEC * 3;
      const ringSpacingSec = H1_SEC * 0.5;
      const boundaryFadeSec = H1_SEC;
      const objectsFadeSec = Math.max(0, Number(opts?.objectsFadeSec) || 0);
      const totalRingsTime = Math.max(0, boardR) * ringSpacingSec + tileSpawnSec;
      this.matchStartAnim = {
        boardR, elapsed: 0, tileSpawnSec, ringSpacingSec, boundaryFadeSec, objectsFadeSec,
        gsfDelaySec: H1_SEC, gsfPlayed: false, silent: !!opts?.silent, completed: false,
        totalRingsTime, totalDuration: totalRingsTime + boundaryFadeSec + objectsFadeSec, onComplete
      };
      this.bgKey = '';
    }

    startMatchEndAnim(boardR = 6, onComplete = null, opts = {}) {
      this.matchStartAnim = null;
      const objectsFadeSec = H1_SEC * 3;
      const tileDespawnSec = H1_SEC * 3;
      const ringSpacingSec = H1_SEC * 0.5;
      const ringsDur = Math.max(0, boardR) * ringSpacingSec + tileDespawnSec;
      this.matchEndAnim = {
        boardR, elapsed: 0, objectsFadeSec, tileDespawnSec, ringSpacingSec,
        soundDelaySec: objectsFadeSec + H1_SEC, soundPlayed: false, completed: false,
        useGSF: opts.useGSF !== false, silent: !!opts.silent,
        totalDuration: objectsFadeSec + ringsDur, onComplete
      };
      this.bgKey = '';
    }

    getMatchStartObjectsAlpha() {
      const anim = this.matchStartAnim;
      if (!anim) return 1.0;
      if (!anim.objectsFadeSec || anim.objectsFadeSec <= 0) return 0.0;
      const fadeStart = anim.totalRingsTime + anim.boundaryFadeSec;
      if (anim.elapsed <= fadeStart) return 0.0;
      return Math.min(1.0, (anim.elapsed - fadeStart) / Math.max(0.016, anim.objectsFadeSec));
    }

    getMatchEndObjectsAlpha() {
      const anim = this.matchEndAnim;
      if (!anim) return 1.0;
      if (anim.elapsed >= anim.objectsFadeSec) return 0.0;
      return Math.max(0.0, 1.0 - anim.elapsed / Math.max(0.016, anim.objectsFadeSec));
    }

    renderMatchEndBackground(ctx, nyx, math, baseHexR, zoom, originX, originY, boardR, cState, bz, dt) {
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

      const effR = baseHexR - 1.5;
      const tBgOp = cState.tileBgOpacity ?? 0.20;
      const tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const objAlpha = this.getMatchEndObjectsAlpha();

      ctx.save();
      ctx.translate(originX, originY);
      ctx.scale(zoom, zoom);
      for (const tile of nyx.board.values()) {
        const ring = math.hexDistance(tile.q, tile.r);
        let sc = 1.0;
        if (anim.elapsed > anim.objectsFadeSec) {
          const ringOff = Math.max(0, boardR - ring) * anim.ringSpacingSec;
          const localT = (anim.elapsed - anim.objectsFadeSec) - ringOff;
          if (localT > 0) {
            const u = Math.min(1.0, localT / Math.max(0.016, anim.tileDespawnSec));
            sc = this._evalOvershootCurve(1.0 - u);
          }
        }
        if (sc <= 0.001) continue;
        const { x, y } = math.hexToScreen(tile.q, tile.r, 0, 0, baseHexR);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(sc, sc);
        this.drawBoardBezelHex(ctx, math, cState, bz, 1.0, 0, 0, effR, 'rgba(15, 23, 42, 0.35)', 'rgba(56, 189, 248, 0.14)', tBgOp, tBorderOp, false);
        ctx.restore();
      }
      if (objAlpha > 0.001) {
        this.drawRingOutlines(ctx, math, 0, 0, baseHexR, boardR, 1.0, objAlpha);
      }
      ctx.restore();

      if (anim.elapsed >= anim.totalDuration) {
        anim.completed = true;
        const cb = anim.onComplete;
        const finishAnim = () => {
          if (typeof cb === 'function') cb();
          if (this.matchEndAnim === anim) { this.matchEndAnim = null; this.bgKey = ''; }
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(finishAnim);
        else finishAnim();
      }
      return true;
    }

    renderMatchStartBackground(ctx, nyx, math, baseHexR, zoom, originX, originY, boardR, cState, bz, dt) {
      const anim = this.matchStartAnim;
      if (!anim) return false;
      if (!anim.completed) anim.elapsed += Math.min(0.1, Math.max(0, dt));
      if (!anim.gsfPlayed && anim.elapsed >= anim.gsfDelaySec) {
        anim.gsfPlayed = true;
        if (!anim.silent) global.AudioSynth?.playGameStartFinish?.();
      }

      const effR = baseHexR - 1.5;
      const tBgOp = cState.tileBgOpacity ?? 0.20;
      const tBorderOp = cState.tileBorderOpacity ?? 0.60;

      ctx.save();
      ctx.translate(originX, originY);
      ctx.scale(zoom, zoom);
      for (const tile of nyx.board.values()) {
        const ring = math.hexDistance(tile.q, tile.r);
        const localT = anim.elapsed - ring * anim.ringSpacingSec;
        if (localT <= 0) continue;
        const sc = this._evalOvershootCurve(localT / Math.max(0.016, anim.tileSpawnSec));
        if (sc <= 0.001) continue;
        const { x, y } = math.hexToScreen(tile.q, tile.r, 0, 0, baseHexR);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(sc, sc);
        this.drawBoardBezelHex(ctx, math, cState, bz, 1.0, 0, 0, effR, 'rgba(15, 23, 42, 0.35)', 'rgba(56, 189, 248, 0.14)', tBgOp, tBorderOp, false);
        ctx.restore();
      }
      if (anim.elapsed >= anim.totalRingsTime) {
        const bAlpha = Math.min(1.0, (anim.elapsed - anim.totalRingsTime) / Math.max(0.016, anim.boundaryFadeSec));
        this.drawRingOutlines(ctx, math, 0, 0, baseHexR, boardR, 1.0, bAlpha);
      }
      ctx.restore();

      if (!anim.completed && anim.elapsed >= anim.totalDuration) {
        anim.completed = true;
        const cb = anim.onComplete;
        const finishAnim = () => {
          if (this.matchStartAnim === anim) { this.matchStartAnim = null; this.bgKey = ''; }
          if (typeof cb === 'function') cb();
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(finishAnim);
        else finishAnim();
      }
      return true;
    }

    getOpeningFlowerAlpha(nyx) {
      const active = nyx.getActivePlayer();
      const shouldShow = !!(nyx.matchStarted && !nyx.gameOver && !this.matchStartAnim && active && (active.movesPlayed || 0) === 0);
      const now = (typeof performance !== 'undefined') ? performance.now() : Date.now();
      const durMs = H3_SEC * 1000;
      const tr = this._flowerTrans;

      if (shouldShow !== tr.prevShow) {
        const curAlpha = this._evalFlowerAlphaNow(now, durMs);
        tr.prevShow = shouldShow;
        tr.active = true;
        tr.fromAlpha = curAlpha;
        tr.toAlpha = shouldShow ? 1.0 : 0.0;
        tr.startMs = now;
      }
      return this._evalFlowerAlphaNow(now, durMs);
    }

    _evalFlowerAlphaNow(now, durMs) {
      const tr = this._flowerTrans;
      if (!tr.active) return tr.prevShow ? 1.0 : 0.0;
      const u = Math.min(1.0, Math.max(0.0, (now - tr.startMs) / Math.max(16, durMs)));
      const val = tr.fromAlpha + (tr.toAlpha - tr.fromAlpha) * u;
      if (u >= 1.0) tr.active = false;
      return val;
    }

    renderOpeningFlower(ctx, nyx, math, cState, bz, zoom, originX, originY, hexRadius) {
      const alpha = this.getOpeningFlowerAlpha(nyx);
      if (alpha <= 0.001) return;
      const tBgOp = cState.tileBgOpacity ?? 0.20;
      const tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const backBgOp = Math.min(1.0, tBgOp + 0.20);
      const backBorderOp = Math.min(1.0, tBorderOp + 0.20);
      const effR = hexRadius - 1.5;
      const rad = nyx.openingRadius ?? 2;

      for (let q = -rad; q <= rad; q++) {
        for (let r = -rad; r <= rad; r++) {
          if (math.hexDistance(q, r) > rad) continue;
          const { x, y } = math.hexToScreen(q, r, originX, originY, hexRadius);
          this.drawBoardBezelHex(ctx, math, cState, bz, zoom, x, y, effR, EMERALD_COL, EMERALD_COL, backBgOp * alpha, backBorderOp * alpha, true);
        }
      }
    }

    playPlacementTransition(q, r, bezelColor = '#22c55e', rippleColor = '#22c55e') {
      const key = `${q},${r}`;
      const dur = 0.06;
      let rippleFired = false;
      this.tileAnims.set(key, { scale: 0.90 / 0.65, bezelAlpha: 1.0, bezelColor });
      this.ripples.push({
        type: 'placement_transition',
        q, r, color: rippleColor, bezelColor,
        elapsed: 0, duration: dur, bands: 0,
        onTick: (t) => {
          const curScale = (0.90 - 0.25 * t) / 0.65;
          this.tileAnims.set(key, { scale: curScale, bezelAlpha: Math.max(0.0, 1.0 - t), bezelColor });
          if (t >= 1.0 && !rippleFired) {
            rippleFired = true;
            this.triggerSingleRipple(q, r, rippleColor);
          }
        },
        onComplete: () => {
          this.tileAnims.delete(key);
          if (!rippleFired) { rippleFired = true; this.triggerSingleRipple(q, r, rippleColor); }
        }
      });
    }

    triggerSingleRipple(q, r, color = '#22c55e') {
      const maxRadius = 360, speed = 144;
      this.ripples.push({
        type: 'single_ripple',
        q, r, color,
        elapsed: 0, duration: maxRadius / speed,
        speed, thickness: 3, maxRadius, alpha0: 1.0
      });
    }

    addCaptureFX(cap, hexColor) {
      this.captureFX.push({ q: cap.q, r: cap.r, color: cap.color, hex: hexColor, elapsed: 0, duration: 0.68 });
      this.triggerSingleRipple(cap.q, cap.r, hexColor);
    }

    updateAndRenderRipples(ctx, math, originX, originY, hexRadius, dt) {
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const rp = this.ripples[i];
        rp.elapsed += Math.min(0.05, Math.max(0.001, dt));
        const t = rp.elapsed / Math.max(0.016, rp.duration);
        if (typeof rp.onTick === 'function') rp.onTick(Math.min(1.0, t));
        if (t >= 1.0) {
          if (typeof rp.onComplete === 'function') rp.onComplete();
          this.ripples.splice(i, 1);
          continue;
        }
        if (rp.type !== 'single_ripple') continue;

        const scale = hexRadius / 30;
        const rPx = t * rp.maxRadius * scale;
        const alpha = rp.alpha0 * Math.pow(1.0 - t, 2);
        if (alpha <= 0.005 || rPx <= 0.5) continue;
        const pos = math.hexToScreen(rp.q, rp.r, originX, originY, hexRadius);
        ctx.save();
        ctx.strokeStyle = rp.color;
        ctx.lineWidth = Math.max(1.0, rp.thickness * scale);
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, rPx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    renderCaptureAndWinFX(ctx, math, nyx, originX, originY, hexRadius, dt, timeSec) {
      if (global.NyxTurnFX) return;
      const poly = global.PolyhedronRenderer;
      for (let i = this.captureFX.length - 1; i >= 0; i--) {
        const fx = this.captureFX[i];
        fx.elapsed += dt;
        if (fx.elapsed >= fx.duration) { this.captureFX.splice(i, 1); continue; }
        const u = Math.min(1.0, fx.elapsed / fx.duration);
        const p = math.hexToScreen(fx.q, fx.r, originX, originY, hexRadius);
        const alpha = 1.0 - u;
        ctx.save();
        ctx.globalAlpha = alpha;
        math.drawHexagon(ctx, p.x, p.y, (hexRadius - 1.5) * (0.9 + u * 0.55), null, fx.hex, 2.5 * alpha);
        if (poly && fx.color) {
          poly.drawComponent(ctx, p.x, p.y, hexRadius * 0.72 * (1 - u * 0.7), fx.color, timeSec, true, false, alpha * 0.85);
        }
        ctx.restore();
      }

      if (nyx.gameOver && nyx.winner?.reason === 'line' && nyx.winner.lineKeys?.length >= 2) {
        const col = nyx.getPlayerById(nyx.winner.playerId)?.hex || '#38bdf8';
        const pts = nyx.winner.lineKeys.map(k => {
          const [q, r] = k.split(',').map(Number);
          return math.hexToScreen(q, r, originX, originY, hexRadius);
        });
        const first = pts[0], last = pts[pts.length - 1];
        const pulse = 0.65 + 0.35 * Math.sin(timeSec * 5.0);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.shadowColor = col; ctx.shadowBlur = 24;
        ctx.strokeStyle = col; ctx.globalAlpha = 0.48 * pulse;
        ctx.lineWidth = Math.max(8, hexRadius * 0.42);
        ctx.beginPath(); ctx.moveTo(first.x, first.y); ctx.lineTo(last.x, last.y); ctx.stroke();
        ctx.shadowBlur = 10; ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.85 * pulse;
        ctx.lineWidth = Math.max(3, hexRadius * 0.14);
        ctx.beginPath(); ctx.moveTo(first.x, first.y); ctx.lineTo(last.x, last.y); ctx.stroke();
        ctx.restore();
      }
    }
  }

  const instance = new NyxBoardFXClass();
  global.NyxBoardFXClass = NyxBoardFXClass;
  global.NyxBoardFX = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_Board_FX', instance);
})(typeof window !== 'undefined' ? window : this);
