/**
 * @fileoverview Nyx_Nox_Nott/cells/Nyx_Turn_FX.js - Spawn Pulses, Capture Despawns, 4-Band Ripples & Win Arches
 * @description Dedicated FX cell for Nyx, Nox, Nott turn animations:
 * - Canonical spell color palette (Phase-Blue, Burn-Red, Lock-Purple, Weave-Yellow, Shift-Green, Arch-Orange).
 * - Start-of-turn 3-HB spawn pulse (34px) for local human hovering components & NPC/remote placed components.
 * - Back-to-back 3-HB capture despawn pulses (50px) on all 4 involved tiles (shrinking only the captured pair)
 *   with a joint straight-bridged 4-band stadium ripple firing at the end of the despawn pulse.
 * - Multi-alignment Arch electric plasma connections with color-tinted bookend nodes.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const H1_SEC = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
  const H3_SEC = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * H1_SEC);

  const SPELL_COLORS = Object.freeze({
    blue:   Object.freeze({ hex: '#3d6eff', rgb: '61, 110, 255' }),
    red:    Object.freeze({ hex: '#ff3333', rgb: '255, 51, 51' }),
    purple: Object.freeze({ hex: '#953ffd', rgb: '149, 63, 253' }),
    yellow: Object.freeze({ hex: '#fff700', rgb: '255, 247, 0' }),
    green:  Object.freeze({ hex: '#0abd0d', rgb: '10, 189, 13' }),
    orange: Object.freeze({ hex: '#ff9214', rgb: '255, 146, 20' })
  });

  function pHash(seed) {
    const v = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return v - Math.floor(v);
  }

  function nowMs() {
    return (typeof performance !== 'undefined') ? performance.now() : Date.now();
  }

  class NyxTurnFXClass {
    constructor() {
      this.scratchSize = 1600;
      this.scratchCanvas = (typeof document !== 'undefined') ? document.createElement('canvas') : null;
      if (this.scratchCanvas) { this.scratchCanvas.width = this.scratchSize; this.scratchCanvas.height = this.scratchSize; }
      this.scratchCtx = this.scratchCanvas ? this.scratchCanvas.getContext('2d') : null;

      this.turnSpawnAnim = null;
      this.placedSpawnAnim = null;
      this.captureQueue = null;
      this.captureRippleOffset = -0.5 * H1_SEC; // -0.5 H-Beat offset from end of 3-HB capture despawn pulse
      this.jointRipples = [];
      this.winArchAnim = null;
    }

    getSpellColor(colorKey) {
      return SPELL_COLORS[String(colorKey || '').toLowerCase()] || SPELL_COLORS.blue;
    }

    isBusy() {
      return !!(this.placedSpawnAnim || this.captureQueue);
    }

    resetAll() {
      this.turnSpawnAnim = null;
      this.placedSpawnAnim = null;
      this.captureQueue = null;
      this.jointRipples = [];
      this.winArchAnim = null;
    }

    clearTransient({ keepRipplesAndArches = false } = {}) {
      this.turnSpawnAnim = null;
      this.placedSpawnAnim = null;
      this.captureQueue = null;
      if (!keepRipplesAndArches) { this.jointRipples = []; this.winArchAnim = null; }
    }

    cancelTurnSpawnPulse() {
      this.turnSpawnAnim = null;
    }

    fastForwardTurnFX() {
      for (let guard = 0; guard < 8; guard++) {
        if (this.placedSpawnAnim) {
          const anim = this.placedSpawnAnim;
          this.placedSpawnAnim = null;
          if (typeof anim.onComplete === 'function') anim.onComplete();
          continue;
        }
        if (this.captureQueue) {
          const q = this.captureQueue;
          this.captureQueue = null;
          if (typeof q.onComplete === 'function') q.onComplete();
          continue;
        }
        break;
      }
    }

    playTurnSpawnPulse(q, r, colorKey, onComplete = null) {
      const col = this.getSpellColor(colorKey);
      this.turnSpawnAnim = { q, r, colorKey, hex: col.hex, startMs: nowMs(), durationMs: H3_SEC * 1000, maxRadius: 34, onComplete };
    }

    getTurnSpawnScale() {
      const anim = this.turnSpawnAnim;
      if (!anim) return 1.0;
      const t = Math.min(1.0, Math.max(0.0, (nowMs() - anim.startMs) / Math.max(16, anim.durationMs)));
      if (t >= 1.0) {
        const cb = anim.onComplete;
        this.turnSpawnAnim = null;
        if (typeof cb === 'function') cb();
        return 1.0;
      }
      return (t <= 0.5) ? 0.0 : (t - 0.5) / 0.5;
    }

    playPlacedSpawnPulse(q, r, colorKey, seedPhase = 0.25, seedTilt = 0.15, onComplete = null) {
      const col = this.getSpellColor(colorKey);
      this.turnSpawnAnim = null;
      this.placedSpawnAnim = { q, r, colorKey, hex: col.hex, seedPhase, seedTilt, startMs: nowMs(), durationMs: H3_SEC * 1000, maxRadius: 34, onComplete };
    }

    playCaptureSequence(pairRays, flankerColorKey, onComplete = null) {
      if (!Array.isArray(pairRays) || pairRays.length === 0) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }
      const col = this.getSpellColor(flankerColorKey);
      const rays = pairRays.map((ray) => {
        const t1 = ray.targets[0], t2 = ray.targets[1];
        const anchor = ray.anchor || { q: t1.q - ray.dq, r: t1.r - ray.dr };
        const end = ray.end || { q: t2.q + ray.dq, r: t2.r + ray.dr };
        return {
          coords: [{ q: anchor.q, r: anchor.r }, { q: t1.q, r: t1.r }, { q: t2.q, r: t2.r }, { q: end.q, r: end.r }],
          captured: [t1, t2]
        };
      });
      const captureDurSec = H3_SEC;
      const offsetSec = this.captureRippleOffset ?? (-0.5 * H1_SEC);
      this.captureQueue = {
        rays, index: 0, hex: col.hex, rgb: col.rgb,
        rayStartMs: nowMs(), durationMs: captureDurSec * 1000,
        rippleAtT: Math.max(0.0, Math.min(1.0, 1.0 + (offsetSec / captureDurSec))),
        rippleFired: false, maxRadius: 50, onComplete
      };
    }

    triggerJointRipple(coords, hexColor, opts = {}) {
      if (!Array.isArray(coords) || coords.length === 0) return;
      const maxRadius = opts.maxRadius ?? 360, speed = opts.speed ?? 144;
      this.jointRipples.push({
        coords: coords.map(c => ({ q: c.q, r: c.r })),
        color: hexColor || '#3d6eff',
        bands: opts.bands ?? 4, bandSpacing: opts.bandSpacing ?? 22, thickness: opts.thickness ?? 3,
        maxRadius, speed, duration: maxRadius / speed, alpha0: opts.alpha0 ?? 1.0, wallStartMs: nowMs()
      });
    }

    startArchWinAnim(lines, colorKey, { immediate = false } = {}) {
      const validLines = (Array.isArray(lines) ? lines : []).filter(l => Array.isArray(l) && l.length >= 2);
      if (validLines.length === 0) return;
      const col = this.getSpellColor(colorKey);
      this.winArchAnim = {
        lines: validLines.map(l => l.slice()),
        hex: col.hex, rgb: col.rgb,
        startMs: nowMs(), fadeMs: immediate ? 0 : (H1_SEC * 1.5 * 1000), alpha: immediate ? 1.0 : 0.0
      };
    }

    ensureWinArch(lines, colorKey) {
      if (this.winArchAnim && this.winArchAnim.lines?.length > 0) return;
      this.startArchWinAnim(lines, colorKey, { immediate: true });
    }

    _drawPulseDisc(ctx, x, y, r, strokeCol, scale, fillAlpha = 0.6) {
      if (r <= 0.5) return;
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = strokeCol; ctx.globalAlpha = fillAlpha; ctx.fill();
      ctx.lineWidth = Math.max(1.0, 3 * scale);
      ctx.strokeStyle = strokeCol; ctx.globalAlpha = 1.0; ctx.stroke();
      ctx.restore();
    }

    _traceCapsule(sCtx, scratchPts, bridges, radius) {
      if (bridges.length > 0) {
        sCtx.lineWidth = radius * 2.0;
        sCtx.beginPath();
        for (let k = 0; k < bridges.length; k++) {
          sCtx.moveTo(bridges[k][0].x, bridges[k][0].y);
          sCtx.lineTo(bridges[k][1].x, bridges[k][1].y);
        }
        sCtx.stroke();
      }
      for (let p = 0; p < scratchPts.length; p++) {
        sCtx.beginPath();
        sCtx.arc(scratchPts[p].x, scratchPts[p].y, radius, 0, Math.PI * 2);
        sCtx.fill();
      }
    }

    renderJointRipples(ctx, math, originX, originY, hexRadius) {
      if (this.jointRipples.length === 0 || !this.scratchCanvas || !this.scratchCtx || !math) return;
      const now = nowMs(), sCenter = this.scratchSize * 0.5, scale = hexRadius / 30;
      const sCtx = this.scratchCtx;

      for (let i = this.jointRipples.length - 1; i >= 0; i--) {
        const rp = this.jointRipples[i];
        const t = Math.max(0.001, (now - rp.wallStartMs) * 0.001) / Math.max(0.016, rp.duration);
        if (t >= 1.0) { this.jointRipples.splice(i, 1); continue; }

        const maxR = rp.maxRadius * scale, thickness = Math.max(1.0, rp.thickness * scale);
        const bandSpacing = rp.bandSpacing * scale, leadingRadius = t * maxR;
        const baseAlpha = rp.alpha0 * Math.pow(1.0 - t, 2);
        if (baseAlpha <= 0.005 || leadingRadius <= 0.5) continue;

        const pts = rp.coords.map(c => math.hexToScreen(c.q, c.r, originX, originY, hexRadius));
        let sumX = 0, sumY = 0;
        for (let p = 0; p < pts.length; p++) { sumX += pts[p].x; sumY += pts[p].y; }
        const cX = sumX / pts.length, cY = sumY / pts.length;
        const scratchPts = pts.map(p => ({ x: sCenter + (p.x - cX), y: sCenter + (p.y - cY) }));

        const bridges = [];
        for (let k = 0; k < scratchPts.length - 1; k++) bridges.push([scratchPts[k], scratchPts[k + 1]]);
        let maxSpread = 0;
        for (let p = 0; p < scratchPts.length; p++) {
          const d = Math.hypot(scratchPts[p].x - sCenter, scratchPts[p].y - sCenter);
          if (d > maxSpread) maxSpread = d;
        }

        for (let b = rp.bands - 1; b >= 0; b--) {
          const bandR = leadingRadius - (b * bandSpacing);
          if (bandR <= 1.0) continue;
          const bandAlpha = Math.max(0.0, Math.min(1.0, baseAlpha * (1.0 - (b / rp.bands) * 0.75)));
          if (bandAlpha <= 0.005) continue;

          const boxSize = Math.min(this.scratchSize, Math.ceil((bandR + maxSpread + 16 * scale) * 2));
          const halfBox = boxSize * 0.5;
          sCtx.clearRect(sCenter - halfBox, sCenter - halfBox, boxSize, boxSize);

          sCtx.globalCompositeOperation = 'source-over';
          sCtx.fillStyle = rp.color; sCtx.strokeStyle = rp.color;
          sCtx.lineCap = 'round'; sCtx.lineJoin = 'round';
          this._traceCapsule(sCtx, scratchPts, bridges, bandR);

          const innerR = Math.max(0, bandR - thickness);
          if (innerR > 0.5) {
            sCtx.globalCompositeOperation = 'destination-out';
            sCtx.fillStyle = 'rgba(0, 0, 0, 1.0)'; sCtx.strokeStyle = 'rgba(0, 0, 0, 1.0)';
            this._traceCapsule(sCtx, scratchPts, bridges, innerR);
            sCtx.globalCompositeOperation = 'source-over';
          }

          ctx.save();
          ctx.globalAlpha = bandAlpha;
          ctx.drawImage(this.scratchCanvas, sCenter - halfBox, sCenter - halfBox, boxSize, boxSize, cX - halfBox, cY - halfBox, boxSize, boxSize);
          ctx.restore();
        }
      }
    }

    collectAnimatingPieces(placedBatch, math, originX, originY, hexRadius, pScale, objAlpha = 1.0) {
      const now = nowMs();

      if (this.placedSpawnAnim) {
        const anim = this.placedSpawnAnim;
        const t = Math.min(1.0, Math.max(0.0, (now - anim.startMs) / Math.max(16, anim.durationMs)));
        if (t >= 1.0) {
          const { x, y } = math.hexToScreen(anim.q, anim.r, originX, originY, hexRadius);
          placedBatch.push({ cx: x, cy: y, radius: hexRadius * pScale, colorName: anim.colorKey, seedPhase: anim.seedPhase, seedTilt: anim.seedTilt, customAlpha: objAlpha });
          const cb = anim.onComplete;
          this.placedSpawnAnim = null;
          if (typeof cb === 'function') cb();
        } else if (t > 0.5) {
          const s = (t - 0.5) / 0.5;
          if (s > 0.005) {
            const { x, y } = math.hexToScreen(anim.q, anim.r, originX, originY, hexRadius);
            placedBatch.push({ cx: x, cy: y, radius: hexRadius * pScale * s, colorName: anim.colorKey, seedPhase: anim.seedPhase, seedTilt: anim.seedTilt, customAlpha: objAlpha });
          }
        }
      }

      if (this.captureQueue) {
        const q = this.captureQueue;
        const activeRay = q.rays[q.index];
        if (!activeRay) {
          const cb = q.onComplete;
          this.captureQueue = null;
          if (typeof cb === 'function') cb();
          return;
        }
        const t = Math.min(1.0, Math.max(0.0, (now - q.rayStartMs) / Math.max(16, q.durationMs)));
        if (!q.rippleFired && t >= q.rippleAtT) {
          q.rippleFired = true;
          this.triggerJointRipple(activeRay.coords, q.hex, { bands: 4 });
          global.AudioSynth?.playDetonate?.();
        }
        if (t >= 1.0) {
          q.index++;
          if (q.index >= q.rays.length) {
            const cb = q.onComplete;
            this.captureQueue = null;
            if (typeof cb === 'function') cb();
            return;
          }
          q.rayStartMs = now;
          q.rippleFired = false;
        }

        const curRay = q.rays[q.index];
        const curT = Math.min(1.0, Math.max(0.0, (now - q.rayStartMs) / Math.max(16, q.durationMs)));
        const shrinkScale = (curT <= 0.5) ? 1.0 : Math.max(0.0, 1.0 - (curT - 0.5) / 0.5);
        const pushPair = (list, sc) => {
          if (sc <= 0.005) return;
          for (const cap of list) {
            if (!cap || !cap.color) continue;
            const { x, y } = math.hexToScreen(cap.q, cap.r, originX, originY, hexRadius);
            placedBatch.push({ cx: x, cy: y, radius: hexRadius * pScale * sc, colorName: cap.color, seedPhase: cap.seedPhase ?? 0.25, seedTilt: cap.seedTilt ?? 0.15, customAlpha: objAlpha });
          }
        };
        pushPair(curRay.captured, shrinkScale);
        for (let j = q.index + 1; j < q.rays.length; j++) pushPair(q.rays[j].captured, 1.0);
      }
    }

    renderActivePulses(ctx, math, originX, originY, hexRadius, liveCursor = null) {
      if (!math) return;
      const now = nowMs(), scale = hexRadius / 30;
      const pulseRad = (t, maxR) => (t <= 0.5 ? (t / 0.5) * maxR : (1.0 - (t - 0.5) / 0.5) * maxR);

      if (this.turnSpawnAnim) {
        const anim = this.turnSpawnAnim;
        const t = Math.min(1.0, Math.max(0.0, (now - anim.startMs) / Math.max(16, anim.durationMs)));
        if (t >= 1.0) {
          const cb = anim.onComplete; this.turnSpawnAnim = null;
          if (typeof cb === 'function') cb();
        } else {
          const cq = liveCursor ? liveCursor.q : anim.q, cr = liveCursor ? liveCursor.r : anim.r;
          const { x, y } = math.hexToScreen(cq, cr, originX, originY, hexRadius);
          this._drawPulseDisc(ctx, x, y, pulseRad(t, anim.maxRadius * scale), anim.hex, scale, 0.6);
        }
      }

      if (this.placedSpawnAnim) {
        const anim = this.placedSpawnAnim;
        const t = Math.min(1.0, Math.max(0.0, (now - anim.startMs) / Math.max(16, anim.durationMs)));
        if (t < 1.0) {
          const { x, y } = math.hexToScreen(anim.q, anim.r, originX, originY, hexRadius);
          this._drawPulseDisc(ctx, x, y, pulseRad(t, anim.maxRadius * scale), anim.hex, scale, 0.6);
        }
      }

      if (this.captureQueue) {
        const q = this.captureQueue, curRay = q.rays[q.index];
        if (curRay) {
          const t = Math.min(1.0, Math.max(0.0, (now - q.rayStartMs) / Math.max(16, q.durationMs)));
          if (t < 1.0) {
            const r = pulseRad(t, q.maxRadius * scale);
            for (const c of curRay.coords) {
              const { x, y } = math.hexToScreen(c.q, c.r, originX, originY, hexRadius);
              this._drawPulseDisc(ctx, x, y, r, q.hex, scale, 0.6);
            }
          }
        }
      }
    }

    _drawArchBookendNode(ctx, pos, timeSec, hexWidth, colorRgb, alpha) {
      if (!ctx || !pos || alpha <= 0.001) return;
      const scale = hexWidth / 52;
      ctx.save();
      ctx.globalAlpha *= Math.max(0.0, Math.min(1.0, alpha));
      ctx.translate(pos.x, pos.y);
      ctx.beginPath(); ctx.arc(0, 0, 9.0 * scale, 0, Math.PI * 2); ctx.fillStyle = `rgba(${colorRgb}, 0.42)`; ctx.fill();
      ctx.beginPath(); ctx.arc(0, 0, 5.0 * scale, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();

      for (let rIdx = 0; rIdx < 3; rIdx++) {
        const rTick = Math.floor(timeSec * 12 + rIdx * 0.333);
        const flash = 0.70 + 0.30 * pHash(rTick * 37.3 + rIdx * 19.1);
        const rotOffset = pHash(rTick * 23.3 + rIdx * 41.7) * Math.PI * 2;
        ctx.beginPath();
        for (let j = 0; j < 8; j++) {
          const a = rotOffset + (j / 8) * Math.PI * 2 + (pHash(rTick * 11.3 + j * 7.1 + rIdx * 17.9) - 0.5) * 0.40;
          const minR = 5.0 * scale, maxR = (12.0 + pHash(rTick * 31.3 + j * 19.7 + rIdx * 29.3) * 5.0) * scale;
          const rad = minR + pHash(rTick * 47.9 + j * 23.1 + rIdx * 67.3) * (maxR - minR);
          if (j === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(${colorRgb}, ${0.88 * flash})`; ctx.lineWidth = Math.max(0.8, 1.8 * scale); ctx.stroke();
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.72 * flash})`; ctx.lineWidth = Math.max(0.4, 0.8 * scale); ctx.stroke();
      }
      ctx.restore();
    }

    renderWinArches(ctx, math, nyx, originX, originY, hexRadius, timeSec, objAlpha = 1.0) {
      if (!nyx?.gameOver || nyx.winner?.reason !== 'line' || this.captureQueue || this.placedSpawnAnim) return;
      if (!this.winArchAnim) {
        const lines = (Array.isArray(nyx.winner.lines) && nyx.winner.lines.length > 0)
          ? nyx.winner.lines
          : (nyx.winner.lineKeys?.length >= 2 ? [nyx.winner.lineKeys] : []);
        this.startArchWinAnim(lines, nyx.getPlayerById?.(nyx.winner.playerId)?.color || 'blue', { immediate: true });
      }
      const anim = this.winArchAnim;
      if (!anim || !anim.lines?.length) return;
      anim.alpha = (anim.fadeMs > 0 && anim.alpha < 1.0)
        ? Math.min(1.0, Math.max(0.0, (nowMs() - anim.startMs) / anim.fadeMs))
        : 1.0;
      const effAlpha = anim.alpha * objAlpha;
      if (effAlpha <= 0.005) return;

      const hexWidth = hexRadius * Math.sqrt(3), motionFX = global.AlignmentMotionFX;
      for (const line of anim.lines) {
        if (!Array.isArray(line) || line.length < 2) continue;
        const [qA, rA] = String(line[0]).split(',').map(Number);
        const [qB, rB] = String(line[line.length - 1]).split(',').map(Number);
        const pA = math.hexToScreen(qA, rA, originX, originY, hexRadius);
        const pB = math.hexToScreen(qB, rB, originX, originY, hexRadius);
        if (motionFX && typeof motionFX.drawPlasma === 'function') {
          motionFX.drawPlasma(ctx, pA, pB, timeSec, hexWidth, false, anim.rgb, effAlpha);
        } else {
          ctx.save();
          ctx.globalAlpha = 0.85 * effAlpha; ctx.lineCap = 'round';
          ctx.strokeStyle = anim.hex; ctx.lineWidth = Math.max(3, hexRadius * 0.22);
          ctx.beginPath(); ctx.moveTo(pA.x, pA.y); ctx.lineTo(pB.x, pB.y); ctx.stroke();
          ctx.restore();
        }
        this._drawArchBookendNode(ctx, pA, timeSec, hexWidth, anim.rgb, effAlpha);
        this._drawArchBookendNode(ctx, pB, timeSec, hexWidth, anim.rgb, effAlpha);
      }
    }

    _drawAidNode(ctx, pt, colorHex, scale, time, idx, alpha) {
      if (!pt || alpha <= 0.005) return;
      const pulse = 1.0 + 0.12 * Math.sin(time * 3.0 + idx);
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 9.6 * scale * pulse, 0, Math.PI * 2);
      ctx.fillStyle = colorHex;
      ctx.globalAlpha = 0.35 * alpha;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 7.7 * scale * pulse, 0, Math.PI * 2);
      ctx.strokeStyle = colorHex;
      ctx.lineWidth = Math.max(1.0, 2.0 * scale);
      ctx.globalAlpha = 0.90 * alpha;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.5 * scale * pulse, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = alpha;
      ctx.fill();
      ctx.restore();
    }

    _drawAidLine(ctx, p0, p1, colorHex, scale, time, alpha) {
      if (!p0 || !p1 || alpha <= 0.005) return;
      const shimmer = Math.sin(time * 26) * 0.8 + Math.cos(time * 42) * 0.4;
      const coreW = Math.max(0.8, (2.0 + shimmer * 0.5) * scale);
      const glowW = Math.max(1.8, (8.0 + shimmer * 1.5) * scale);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.strokeStyle = colorHex;
      ctx.lineWidth = glowW;
      ctx.globalAlpha = 0.45 * alpha;
      ctx.stroke();
      ctx.lineWidth = Math.max(1.2, glowW * 0.52);
      ctx.globalAlpha = 0.85 * alpha;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = coreW;
      ctx.globalAlpha = alpha;
      ctx.stroke();
      ctx.restore();
    }

    renderVisualAids(ctx, renderer, nyx, rules, math, cState, bz, effR, objAlpha = 1.0) {
      const mode = renderer?.visualAidMode;
      if (!mode || !ctx || !nyx || nyx.visualAids === false || !rules || !math || !nyx.matchStarted || nyx.gameOver) return;
      if (renderer._isModalBlocking?.()) return;
      const isOwnTurn = !!renderer.isLocalHumanTurn?.();
      const canOffTurn = !isOwnTurn && !!renderer.canInspectOffTurn?.();
      if (!isOwnTurn && !canOffTurn) return;
      const active = nyx.getActivePlayer?.();
      const origin = (isOwnTurn && renderer.stagedPlacement) ? renderer.stagedPlacement : renderer.placementCursor;
      if (!origin) return;

      const isLance = mode.endsWith('_lance');
      if (isLance && nyx.diagonals === false) return;
      const axes = isLance ? (rules.DIAGONAL_AXES || []) : (rules.PRIMARY_AXES || []);
      if (!axes.length) return;
      const colorHex = isOwnTurn
        ? this.getSpellColor(active?.color).hex
        : (renderer.getOffTurnAidColorHex?.() || '#ffffff');
      const boardR = nyx.boardRadius ?? 6;

      if (mode.startsWith('align_')) {
        const tBgOp = (cState.tileBgOpacity ?? 0.20) * objAlpha;
        const tBorderOp = (cState.tileBorderOpacity ?? 0.60) * objAlpha;
        for (let i = 0; i < axes.length; i++) {
          const [adq, adr] = axes[i];
          for (const sign of [1, -1]) {
            const dq = adq * sign, dr = adr * sign;
            for (let step = 1; ; step++) {
              const tq = origin.q + dq * step, tr = origin.r + dr * step;
              if (!rules.isInsideBoard(tq, tr, boardR)) break;
              const pt = math.hexToScreen(tq, tr, renderer.originX, renderer.originY, renderer.hexRadius);
              global.NyxBoardFX?.drawBoardBezelHex?.(ctx, math, cState, bz, renderer.zoom, pt.x, pt.y, effR, colorHex, colorHex, tBgOp, tBorderOp);
            }
          }
        }
        return;
      }

      const scale = renderer.hexRadius / 30;
      const time = nowMs() * 0.001;
      const p0 = math.hexToScreen(origin.q, origin.r, renderer.originX, renderer.originY, renderer.hexRadius);
      const rays = [];
      for (let i = 0; i < axes.length; i++) {
        const [adq, adr] = axes[i];
        for (const sign of [1, -1]) {
          const eq = origin.q + adq * sign * 3, er = origin.r + adr * sign * 3;
          rays.push({
            pEnd: math.hexToScreen(eq, er, renderer.originX, renderer.originY, renderer.hexRadius),
            onBoard: rules.isInsideBoard(eq, er, boardR)
          });
        }
      }
      const drawRay = (r, a) => {
        this._drawAidLine(ctx, p0, r.pEnd, colorHex, scale, time, a);
        this._drawAidNode(ctx, r.pEnd, colorHex, scale, time, 3, a);
      };
      for (let i = 0; i < rays.length; i++) if (!rays[i].onBoard) drawRay(rays[i], 0.35 * objAlpha);
      for (let i = 0; i < rays.length; i++) if (rays[i].onBoard) drawRay(rays[i], objAlpha);
      this._drawAidNode(ctx, p0, colorHex, scale, time, 0, objAlpha);
    }
  }

  const instance = new NyxTurnFXClass();
  global.NyxTurnFXClass = NyxTurnFXClass;
  global.NyxTurnFX = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_Turn_FX', instance);
})(typeof window !== 'undefined' ? window : this);
