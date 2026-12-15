/**
 * @fileoverview cells/fx_render/Alignment_Motion_FX.js - Disease Hum Network & Elemental Conduits
 * @description Hardware-optimized runtime renderer for:
 * 1. Disease Resonant Hum Network (topology caching, offscreen hum buffer, stamped oval rings & caps).
 * 2. Breathing Aurora (dual interwoven ribbons for resonant sigils, zero per-frame allocations).
 * 3. Plasma Arcs & Terminal Caps (12Hz electric discharge arcs for Arch & Nyx win conduits).
 */

(function(global) {
  'use strict';

  function pHash(seed) {
    const v = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return v - Math.floor(v);
  }

  const ELEM_PALETTES = {
    cyber: { primary: '#b8d1f4', secondary: '#ff9214', glow: '#ff9214', pKey: 'grey', sKey: 'orange' },
    storm: { primary: '#ff9214', secondary: '#fff700', glow: '#ff9214', pKey: 'orange', sKey: 'yellow' },
    air:   { primary: '#fff700', secondary: '#b8d1f4', glow: '#fff700', pKey: 'yellow', sKey: 'grey' },
    water: { primary: '#3d6eff', secondary: '#000000', glow: '#3d6eff', pKey: 'blue', sKey: 'black' },
    ice:   { primary: '#06b6d4', secondary: '#3d6eff', glow: '#06b6d4', pKey: 'cyan', sKey: 'blue' },
    dark:  { primary: '#000000', secondary: '#06b6d4', glow: '#06b6d4', pKey: 'black', sKey: 'cyan' },
    feral: { primary: '#a66a26', secondary: '#0abd0d', glow: '#0abd0d', pKey: 'brown', sKey: 'green' },
    wood:  { primary: '#0abd0d', secondary: '#953ffd', glow: '#0abd0d', pKey: 'green', sKey: 'purple' },
    stone: { primary: '#953ffd', secondary: '#a66a26', glow: '#953ffd', pKey: 'purple', sKey: 'brown' },
    fire:  { primary: '#ff3333', secondary: '#ffffff', glow: '#ff3333', pKey: 'red', sKey: 'white' },
    heat:  { primary: '#eb66ff', secondary: '#ff3333', glow: '#eb66ff', pKey: 'magenta', sKey: 'red' },
    light: { primary: '#ffffff', secondary: '#eb66ff', glow: '#eb66ff', pKey: 'white', sKey: 'magenta' }
  };
  ELEM_PALETTES.metal = ELEM_PALETTES.cyber; ELEM_PALETTES.void = ELEM_PALETTES.dark;
  ELEM_PALETTES.earth = ELEM_PALETTES.stone; ELEM_PALETTES.solar = ELEM_PALETTES.light;

  function getElemPalette(elem) {
    if (!elem) return ELEM_PALETTES.light;
    if (typeof elem === 'object' && elem.color && (elem.secondary || elem.sec)) {
      const p = elem.color, s = elem.secondary || elem.sec;
      return { primary: p, secondary: s, glow: elem.glow || (p === '#000000' ? s : p) };
    }
    const k = (typeof elem === 'string' ? elem : (elem.element || elem.key || elem.name || '')).toLowerCase();
    const d = ELEM_PALETTES[k] || ELEM_PALETTES.light, cp = global.COSMOS_PALETTE;
    if (cp && d.pKey && d.sKey) {
      const p = cp[d.pKey] || d.primary, s = cp[d.sKey] || d.secondary;
      return { primary: p, secondary: s, glow: p === '#000000' ? s : p };
    }
    return d;
  }

  // Pre-allocated typed arrays for plasma arc & ribbon coordinates
  const PLASMA_SEGMENTS = 10, MAX_RIBBON_PTS = 64;
  const plasmaPtsX = new Float32Array(PLASMA_SEGMENTS + 1), plasmaPtsY = new Float32Array(PLASMA_SEGMENTS + 1);
  const ribbonCx = new Float32Array(MAX_RIBBON_PTS), ribbonW = new Float32Array(MAX_RIBBON_PTS), ribbonY = new Float32Array(MAX_RIBBON_PTS);

  function drawRibbon(ctx, length, time, timeSpeed, timePhase, pal, hexWidth = 52, growProgress = 1.0) {
    const scale = hexWidth / 52;
    const progress = Math.max(0.0, Math.min(1.0, growProgress));
    if (progress <= 0.001) return;

    const visibleLength = length * progress;
    const step = Math.max(3, Math.round(6 * scale));
    const nPts = Math.min(MAX_RIBBON_PTS - 1, Math.floor(visibleLength / step));
    if (nPts < 2) return;
    const sway = 6 * scale, baseW = 5 * scale, pulseW = 1.1 * scale;

    for (let i = 0; i <= nPts; i++) {
      const y = (i === nPts) ? visibleLength : i * step;
      const tNorm = y / length;
      const tipTaper = (progress < 1.0) ? Math.min(1.0, Math.max(0.0, (visibleLength - y) / (step * 2))) : 1.0;
      const env = Math.sin(tNorm * Math.PI) * tipTaper;
      ribbonY[i] = y;
      ribbonCx[i] = env * Math.sin(time * timeSpeed + (y / scale) * 0.026 + timePhase) * sway;
      ribbonW[i] = env * (baseW + Math.sin(time * (timeSpeed * 0.8) + (y / scale) * 0.03 + timePhase) * pulseW);
    }

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ribbonCx[0] - ribbonW[0], ribbonY[0]);
    for (let i = 1; i <= nPts; i++) ctx.lineTo(ribbonCx[i] - ribbonW[i], ribbonY[i]);
    for (let i = nPts; i >= 0; i--) ctx.lineTo(ribbonCx[i] + ribbonW[i], ribbonY[i]);
    ctx.closePath();
    ctx.fillStyle = pal.secondary; ctx.globalAlpha = 0.60; ctx.fill();

    ctx.beginPath();
    ctx.moveTo(ribbonCx[0], ribbonY[0]);
    for (let i = 1; i <= nPts; i++) ctx.lineTo(ribbonCx[i], ribbonY[i]);
    ctx.strokeStyle = pal.primary; ctx.lineWidth = Math.max(1.2, 2.2 * scale); ctx.globalAlpha = 0.85; ctx.stroke();
    ctx.restore();
  }

  class AlignmentMotionFXClass {
    constructor() {
      this.cachedSig = null;
      this.cachedEdges = [];
      this.cachedNodes = [];
      this.ovalSprites = this.createOvalSprites();
      this.capSprite = this.createCapSprite();
    }

    createRingSprite(angle) {
      if (typeof document === 'undefined') return null;
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const sCtx = c.getContext('2d');
      sCtx.save();
      sCtx.translate(32, 32);
      sCtx.rotate(angle);
      sCtx.beginPath();
      sCtx.ellipse(0, 0, 18, 11, 0, 0, Math.PI * 2);
      sCtx.strokeStyle = 'rgba(255, 255, 255, 0.28)'; sCtx.lineWidth = 5.0; sCtx.stroke();
      sCtx.strokeStyle = 'rgba(248, 250, 252, 0.70)'; sCtx.lineWidth = 2.6; sCtx.stroke();
      sCtx.strokeStyle = '#ffffff'; sCtx.lineWidth = 1.3; sCtx.stroke();
      sCtx.restore();
      return c;
    }

    createOvalSprites() {
      return [
        this.createRingSprite(Math.PI / 2),
        this.createRingSprite(Math.PI / 6),
        this.createRingSprite(5 * Math.PI / 6)
      ];
    }

    createCapSprite() {
      if (typeof document === 'undefined') return null;
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const sCtx = c.getContext('2d'), cx = 32, cy = 32;
      sCtx.beginPath(); sCtx.arc(cx, cy, 18, 0, Math.PI * 2); sCtx.fillStyle = 'rgba(255, 255, 255, 0.25)'; sCtx.fill();
      sCtx.beginPath(); sCtx.arc(cx, cy, 14.5, 0, Math.PI * 2); sCtx.strokeStyle = 'rgba(255, 255, 255, 0.85)'; sCtx.lineWidth = 2.0; sCtx.stroke();
      sCtx.beginPath(); sCtx.arc(cx, cy, 6.5, 0, Math.PI * 2); sCtx.fillStyle = '#ffffff'; sCtx.fill();
      sCtx.beginPath(); sCtx.arc(cx, cy, 2.8, 0, Math.PI * 2); sCtx.fill();
      return c;
    }

    updateTopologyCache(state, compDisease, math, originX, originY, hexRadius) {
      let sig = `${compDisease.shapes.size}:${originX.toFixed(1)}:${originY.toFixed(1)}:${hexRadius.toFixed(1)}:`;
      compDisease.shapes.forEach(s => {
        sig += `${s.id}_${s.components.length};`;
        s.components.forEach(c => { sig += `${c.key}|`; });
      });
      if (this.cachedSig === sig && this.cachedEdges && this.cachedNodes) return;

      this.cachedSig = sig;
      this.cachedEdges = [];
      const drawnPairs = new Set();
      const nodeMap = new Map();
      const isDiseaseTile = (t, sId) => t && ((t.color === 'disease' && (t.plagueId === sId || !t.plagueId)) || (t.underneath && (t.underneath.color === 'disease' || t.underneath.plagueId === sId)));

      compDisease.shapes.forEach(shape => {
        if (!shape || !shape.components || shape.components.length < 2) return;
        const comps = shape.components;
        for (let i = 0; i < comps.length; i++) {
          const c1 = comps[i];
          const t1 = state.board.get(c1.key);
          if (c1.onBoard && !isDiseaseTile(t1, shape.id)) continue;

          for (let j = i + 1; j < comps.length; j++) {
            const c2 = comps[j];
            const t2 = state.board.get(c2.key);
            if (c2.onBoard && !isDiseaseTile(t2, shape.id)) continue;

            const dist = math.hexDistanceBetween
              ? math.hexDistanceBetween(c1.q, c1.r, c2.q, c2.r)
              : (math.hexDistance ? math.hexDistance(c1.q - c2.q, c1.r - c2.r) : 999);

            if (dist === 1) {
              const pairKey = c1.key < c2.key ? `${c1.key}|${c2.key}` : `${c2.key}|${c1.key}`;
              if (drawnPairs.has(pairKey)) continue;
              drawnPairs.add(pairKey);

              const p1 = math.hexToScreen(c1.q, c1.r, originX, originY, hexRadius);
              const p2 = math.hexToScreen(c2.q, c2.r, originX, originY, hexRadius);
              const dx = p2.x - p1.x, dy = p2.y - p1.y;
              const length = Math.hypot(dx, dy), angle = Math.atan2(dy, dx);
              const diffQ = Math.abs(c2.q - c1.q), diffR = Math.abs(c2.r - c1.r);
              const dirIndex = (diffQ === 1 && diffR === 1) ? 0 : (diffQ === 1 ? 1 : 2);

              this.cachedEdges.push({ p1, p2, dx, dy, length, angle, dirIndex, q1: c1.q, r1: c1.r, q2: c2.q, r2: c2.r });
              if (!nodeMap.has(c1.key)) nodeMap.set(c1.key, { ...p1, q: c1.q, r: c1.r });
              if (!nodeMap.has(c2.key)) nodeMap.set(c2.key, { ...p2, q: c2.q, r: c2.r });
            }
          }
        }
      });

      this.cachedNodes = Array.from(nodeMap.values());
    }

    drawBatchedNodes(ctx, nodes, time, scale = 1) {
      if (!nodes || nodes.length === 0 || !this.capSprite) return;
      const rippleRenderer = global.BoardRippleRenderer;
      const lp = global.TurnLogPlayer;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        let animScale = 1.0;
        if (n.q !== undefined && rippleRenderer?.getTileAnimState) {
          const anim = rippleRenderer.getTileAnimState(n.q, n.r);
          if (anim && anim.scale !== undefined) animScale = anim.scale;
        }
        const logAlpha = (n._forcedAlpha !== undefined) ? n._forcedAlpha : ((n.q !== undefined && lp?.getDiseaseNodeAlpha) ? lp.getDiseaseNodeAlpha(`${n.q},${n.r}`) : 1.0);
        const nodeAlpha = animScale * logAlpha;
        if (animScale <= 0.01 || nodeAlpha <= 0.01) continue;
        const pulse = 1.0 + 0.12 * Math.sin(time * 3.0 + i);
        const s = 34 * scale * pulse * animScale;
        if (nodeAlpha < 0.99) {
          ctx.save();
          ctx.globalAlpha = nodeAlpha;
          ctx.drawImage(this.capSprite, n.x - s / 2, n.y - s / 2, s, s);
          ctx.restore();
        } else {
          ctx.drawImage(this.capSprite, n.x - s / 2, n.y - s / 2, s, s);
        }
      }
    }

    drawDiseaseConnections(ctx, math, originX, originY, hexRadius, time) {
      const state = global.GameState;
      const compDisease = global.ComponentDisease;
      if (!state || !state.board || !compDisease || !compDisease.shapes) return;

      this.updateTopologyCache(state, compDisease, math, originX, originY, hexRadius);

      const lp = global.TurnLogPlayer;
      const logActive = !!lp?.active;
      const outAlpha = logActive ? Math.max(0, 1.0 - (lp.progress ?? 1.0)) : 0;
      const outEdgesRaw = (outAlpha > 0.005 && lp?.fadeOutDiseaseEdges?.length) ? lp.fadeOutDiseaseEdges : [];
      const outNodesRaw = (outAlpha > 0.005 && lp?.fadeOutDiseaseNodes?.length) ? lp.fadeOutDiseaseNodes : [];

      const edges = this.cachedEdges ? this.cachedEdges.slice() : [];
      const nodes = this.cachedNodes ? this.cachedNodes.slice() : [];
      for (let i = 0; i < outEdgesRaw.length; i++) {
        const oe = outEdgesRaw[i];
        const p1 = math.hexToScreen(oe.q1, oe.r1, originX, originY, hexRadius);
        const p2 = math.hexToScreen(oe.q2, oe.r2, originX, originY, hexRadius);
        edges.push({ p1, p2, dx: p2.x - p1.x, dy: p2.y - p1.y, dirIndex: oe.dirIndex, q1: oe.q1, r1: oe.r1, q2: oe.q2, r2: oe.r2, _forcedAlpha: outAlpha });
      }
      for (let i = 0; i < outNodesRaw.length; i++) {
        const on = outNodesRaw[i];
        const pt = math.hexToScreen(on.q, on.r, originX, originY, hexRadius);
        nodes.push({ x: pt.x, y: pt.y, q: on.q, r: on.r, _forcedAlpha: outAlpha });
      }
      if (edges.length === 0 && nodes.length === 0) return;

      const scale = hexRadius / 30;
      this.humFrame = (this.humFrame || 0) + 1;
      const camChanged = Math.abs((this.lastOriginX ?? originX) - originX) > 0.5 ||
                         Math.abs((this.lastOriginY ?? originY) - originY) > 0.5 ||
                         Math.abs((this.lastHexR ?? hexRadius) - hexRadius) > 0.2;
      if (camChanged || this.lastOriginX === undefined) {
        this.lastOriginX = originX;
        this.lastOriginY = originY;
        this.lastHexR = hexRadius;
      }

      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < nodes.length; i++) {
        const nx = nodes[i].x, ny = nodes[i].y;
        if (nx < minX) minX = nx; if (nx > maxX) maxX = nx;
        if (ny < minY) minY = ny; if (ny > maxY) maxY = ny;
      }
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        if (e.p1.x < minX) minX = e.p1.x; if (e.p1.x > maxX) maxX = e.p1.x;
        if (e.p2.x < minX) minX = e.p2.x; if (e.p2.x > maxX) maxX = e.p2.x;
        if (e.p1.y < minY) minY = e.p1.y; if (e.p1.y > maxY) maxY = e.p1.y;
        if (e.p2.y < minY) minY = e.p2.y; if (e.p2.y > maxY) maxY = e.p2.y;
      }
      if (!Number.isFinite(minX)) return;
      const pad = Math.ceil(36 * scale);
      const bx = Math.floor(minX - pad), by = Math.floor(minY - pad);
      const bw = Math.max(72, Math.ceil(maxX - minX + pad * 2));
      const bh = Math.max(72, Math.ceil(maxY - minY + pad * 2));

      if (!this.humCanvas) this.humCanvas = document.createElement('canvas');
      if (this.humCanvas.width !== bw || this.humCanvas.height !== bh) {
        this.humCanvas.width = bw;
        this.humCanvas.height = bh;
        this.humDirty = true;
      }

      const hasTileAnims = (global.BoardRippleRenderer?.activeTileAnims?.size || 0) > 0 || logActive;
      const animsJustEnded = !hasTileAnims && this.lastHadTileAnims;
      this.lastHadTileAnims = hasTileAnims;

      if (this.humFrame % 6 === 0 || camChanged || this.humDirty || hasTileAnims || animsJustEnded || !this.humBufferValid) {
        const bCtx = this.humCanvas.getContext('2d');
        bCtx.clearRect(0, 0, bw, bh);
        bCtx.save();
        bCtx.translate(-bx, -by);

        const rippleRenderer = global.BoardRippleRenderer;
        for (let i = 0; i < edges.length; i++) {
          const e = edges[i];
          if (e._forcedAlpha !== undefined) { e._alpha = e._forcedAlpha; continue; }
          let alpha = 1.0;
          if (rippleRenderer?.getTileAnimState) {
            const a1 = rippleRenderer.getTileAnimState(e.q1, e.r1);
            const a2 = rippleRenderer.getTileAnimState(e.q2, e.r2);
            const s1 = (a1 && a1.scale !== undefined) ? a1.scale : 1.0;
            const s2 = (a2 && a2.scale !== undefined) ? a2.scale : 1.0;
            alpha = Math.min(s1, s2);
          }
          if (logActive && lp?.getDiseaseEdgeAlpha) {
            const k1 = `${e.q1},${e.r1}`, k2 = `${e.q2},${e.r2}`;
            alpha *= lp.getDiseaseEdgeAlpha(k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`);
          }
          e._alpha = Math.max(0.0, Math.min(1.0, alpha));
        }

        const shimmer = Math.sin(time * 26) * 0.8 + Math.cos(time * 42) * 0.4;
        const coreWidth = Math.max(0.6, (2.0 + shimmer * 0.5) * scale);
        const glowWidth = Math.max(1.5, (8 + shimmer * 1.5) * scale);

        bCtx.beginPath();
        let hasSolid = false;
        for (let i = 0; i < edges.length; i++) {
          if (edges[i]._alpha >= 0.99) {
            bCtx.moveTo(edges[i].p1.x, edges[i].p1.y);
            bCtx.lineTo(edges[i].p2.x, edges[i].p2.y);
            hasSolid = true;
          }
        }
        if (hasSolid) {
          bCtx.strokeStyle = 'rgba(255, 255, 255, 0.22)'; bCtx.lineWidth = glowWidth; bCtx.stroke();
          bCtx.strokeStyle = '#ffffff'; bCtx.lineWidth = coreWidth; bCtx.stroke();
        }

        for (let i = 0; i < edges.length; i++) {
          const e = edges[i];
          if (e._alpha > 0.01 && e._alpha < 0.99) {
            bCtx.save();
            bCtx.globalAlpha = e._alpha;
            bCtx.beginPath();
            bCtx.moveTo(e.p1.x, e.p1.y);
            bCtx.lineTo(e.p2.x, e.p2.y);
            bCtx.strokeStyle = 'rgba(255, 255, 255, 0.22)'; bCtx.lineWidth = glowWidth; bCtx.stroke();
            bCtx.strokeStyle = '#ffffff'; bCtx.lineWidth = coreWidth; bCtx.stroke();
            bCtx.restore();
          }
        }

        if (this.ovalSprites) {
          for (let i = 0; i < edges.length; i++) {
            const e = edges[i];
            if (e._alpha <= 0.01) continue;
            const sprite = this.ovalSprites[e.dirIndex];
            if (!sprite) continue;
            const nx = e.p1.x + e.dx * 0.5, ny = e.p1.y + e.dy * 0.5;
            const s = 18 * scale * (0.8 + 0.3 * Math.abs(Math.sin(time * 3.0 + i * 0.8)));
            if (e._alpha < 0.99) {
              bCtx.save();
              bCtx.globalAlpha = e._alpha;
              bCtx.drawImage(sprite, nx - s / 2, ny - s / 2, s, s);
              bCtx.restore();
            } else {
              bCtx.drawImage(sprite, nx - s / 2, ny - s / 2, s, s);
            }
          }
        }

        this.drawBatchedNodes(bCtx, nodes, time, scale);
        bCtx.restore();
        this.humBufferValid = true;
        this.humDirty = false;
        this.lastBx = bx;
        this.lastBy = by;
      }

      ctx.drawImage(this.humCanvas, this.lastBx ?? bx, this.lastBy ?? by);
    }

    drawHum(ctx, p1, p2, time) { this.drawDiseaseConnections(ctx, global.HexMath, 0, 0, 30, time); }
    drawDiseaseSocketCap(ctx, x, y, time) { this.drawBatchedNodes(ctx, [{ x, y }], time); }

    drawAurora(ctx, p1, p2, time, elemA, elemB, connPhase = 0, hexWidth = 52, growProgress = 1.0) {
      const dx = p2.x - p1.x, dy = p2.y - p1.y, length = Math.hypot(dx, dy);
      if (length < 2) return;
      const angleAtoB = Math.atan2(dy, dx);
      const angleBtoA = Math.atan2(-dy, -dx);
      const palA = getElemPalette(elemA), palB = getElemPalette(elemB);

      ctx.save();
      ctx.translate(p1.x, p1.y);
      ctx.rotate(angleAtoB - Math.PI / 2);
      drawRibbon(ctx, length, time, 0.85, 0.0 + connPhase, palA, hexWidth, growProgress);
      ctx.restore();

      ctx.save();
      ctx.translate(p2.x, p2.y);
      ctx.rotate(angleBtoA - Math.PI / 2);
      drawRibbon(ctx, length, time, 1.10, 1.2 + connPhase, palB, hexWidth, growProgress);
      ctx.restore();
    }

    drawPlasma(ctx, p1, p2, time, hexWidth = 52, drawCap = true, colorRgb = '249, 115, 22', alpha = 1.0) {
      if (alpha <= 0.001) return;
      const dx = p2.x - p1.x, dy = p2.y - p1.y;
      const length = Math.hypot(dx, dy);
      if (length < 2) return;
      const angle = Math.atan2(dy, dx), scale = hexWidth / 52;

      ctx.save();
      ctx.globalAlpha *= Math.max(0.0, Math.min(1.0, alpha));
      ctx.translate(p1.x, p1.y);
      ctx.rotate(angle - Math.PI / 2);

      const fps = 12, segments = PLASMA_SEGMENTS;
      for (let arcIdx = 0; arcIdx < 3; arcIdx++) {
        const arcTick = Math.floor(time * fps + arcIdx * 0.333);
        const arcFlash = 0.70 + 0.30 * pHash(arcTick * 53.1 + arcIdx * 29.3);

        plasmaPtsX[0] = 0; plasmaPtsY[0] = 0;
        for (let i = 1; i < segments; i++) {
          const tNorm = i / segments;
          const py = tNorm * length;
          const env = Math.sin(tNorm * Math.PI);
          const r = pHash(arcTick * 37.19 + i * 19.31 + arcIdx * 71.3);
          const sign = pHash(arcTick * 13.1 + i * 7.9 + arcIdx * 41.7) > 0.5 ? 1 : -1;
          const maxAmp = (arcIdx === 0 ? 8.5 : (arcIdx === 1 ? 5.5 : 3.0)) * scale;
          plasmaPtsX[i] = sign * (r * maxAmp + 1.2 * scale) * env;
          plasmaPtsY[i] = py;
        }
        plasmaPtsX[segments] = 0; plasmaPtsY[segments] = length;

        ctx.beginPath();
        for (let i = 0; i <= segments; i++) {
          if (i === 0) ctx.moveTo(plasmaPtsX[0], plasmaPtsY[0]);
          else ctx.lineTo(plasmaPtsX[i], plasmaPtsY[i]);
        }
        ctx.strokeStyle = `rgba(${colorRgb}, ${0.28 * arcFlash})`; ctx.lineWidth = Math.max(1.0, (6.0 - arcIdx * 1.0) * scale); ctx.stroke();
        ctx.strokeStyle = `rgba(${colorRgb}, ${0.70 * arcFlash})`; ctx.lineWidth = Math.max(0.6, (3.0 - arcIdx * 0.5) * scale); ctx.stroke();
        ctx.strokeStyle = `rgba(255, 247, 237, ${0.95 * arcFlash})`; ctx.lineWidth = Math.max(0.4, (1.4 - arcIdx * 0.2) * scale); ctx.stroke();
      }

      ctx.restore();
      if (drawCap) this.drawPlasmaCap(ctx, p2, time, hexWidth, colorRgb, alpha);
    }

    drawPlasmaCap(ctx, pos, time, hexWidth = 52, colorRgb = '249, 115, 22', alpha = 1.0) {
      if (!ctx || !pos || alpha <= 0.001) return;
      const scale = hexWidth / 52;
      ctx.save();
      ctx.globalAlpha *= Math.max(0.0, Math.min(1.0, alpha));
      ctx.translate(pos.x, pos.y);
      ctx.beginPath(); ctx.arc(0, 0, 9.0 * scale, 0, Math.PI * 2); ctx.fillStyle = `rgba(${colorRgb}, 0.35)`; ctx.fill();
      ctx.beginPath(); ctx.arc(0, 0, 5.0 * scale, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();

      for (let rIdx = 0; rIdx < 3; rIdx++) {
        const rTick = Math.floor(time * 12 + rIdx * 0.333);
        const flash = 0.70 + 0.30 * pHash(rTick * 37.3 + rIdx * 19.1);
        const rotOffset = pHash(rTick * 23.3 + rIdx * 41.7) * Math.PI * 2;
        const joints = 8;
        ctx.beginPath();
        for (let j = 0; j < joints; j++) {
          const a = rotOffset + (j / joints) * Math.PI * 2 + (pHash(rTick * 11.3 + j * 7.1 + rIdx * 17.9) - 0.5) * 0.40;
          const minR = 5.0 * scale, maxR = (12.0 + pHash(rTick * 31.3 + j * 19.7 + rIdx * 29.3) * 5.0) * scale;
          const t = pHash(rTick * 47.9 + j * 23.1 + rIdx * 67.3);
          const rad = minR + t * (maxR - minR);
          if (j === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(254, 215, 170, ${0.85 * flash})`; ctx.lineWidth = Math.max(0.6, 1.2 * scale); ctx.stroke();
      }
      ctx.restore();
    }
  }

  const instance = new AlignmentMotionFXClass();
  global.AlignmentMotionFXClass = AlignmentMotionFXClass;
  global.AlignmentMotionFX = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Alignment_Motion_FX', instance);
})(typeof window !== 'undefined' ? window : this);
