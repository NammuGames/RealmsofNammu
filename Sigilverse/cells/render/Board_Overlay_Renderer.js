/**
 * @fileoverview Sigilverse/cells/render/Board_Overlay_Renderer.js - Active/Dormant Sigil Markers & Resonance Alignments
 * @description Consolidated board overlay renderer handling active/dormant sigil markers, alignment conduits,
 *   Arch overlays, and cursor pass delegation.
 */

(function (global) {
  'use strict';

  const ELEMENT_MAP = {
    feral: { key: 'feral', color: '#a66a26', sec: '#0abd0d', secondary: '#0abd0d', basinBg: '#0abd0d' },
    metal: { key: 'cyber', color: '#b8d1f4', sec: '#ff9214', secondary: '#ff9214', basinBg: '#ff9214' },
    cyber: { key: 'cyber', color: '#b8d1f4', sec: '#ff9214', secondary: '#ff9214', basinBg: '#ff9214' },
    void: { key: 'dark', color: '#000000', sec: '#06b6d4', secondary: '#06b6d4', basinBg: '#06b6d4' },
    dark: { key: 'dark', color: '#000000', sec: '#06b6d4', secondary: '#06b6d4', basinBg: '#06b6d4' },
    solar: { key: 'light', color: '#ffffff', sec: '#eb66ff', secondary: '#eb66ff', basinBg: '#eb66ff' },
    light: { key: 'light', color: '#ffffff', sec: '#eb66ff', secondary: '#eb66ff', basinBg: '#eb66ff' },
    wood: { key: 'wood', color: '#0abd0d', sec: '#953ffd', secondary: '#953ffd', basinBg: '#953ffd' },
    storm: { key: 'storm', color: '#ff9214', sec: '#fff700', secondary: '#fff700', basinBg: '#fff700' },
    ice: { key: 'ice', color: '#06b6d4', sec: '#3d6eff', secondary: '#3d6eff', basinBg: '#3d6eff' },
    heat: { key: 'heat', color: '#eb66ff', sec: '#ff3333', secondary: '#ff3333', basinBg: '#ff3333' },
    stone: { key: 'stone', color: '#953ffd', sec: '#a66a26', secondary: '#a66a26', basinBg: '#a66a26' },
    earth: { key: 'stone', color: '#953ffd', sec: '#a66a26', secondary: '#a66a26', basinBg: '#a66a26' },
    air: { key: 'air', color: '#fff700', sec: '#b8d1f4', secondary: '#b8d1f4', basinBg: '#b8d1f4' },
    water: { key: 'water', color: '#3d6eff', sec: '#000000', secondary: '#000000', basinBg: '#000000' },
    fire: { key: 'fire', color: '#ff3333', sec: '#ffffff', secondary: '#ffffff', basinBg: '#ffffff' }
  };

  class BoardOverlayRendererClass {
    constructor() { }

    // ========================================================================
    // 1. TILE-HIGHLIGHTING CURSOR FUNCTIONS
    // ========================================================================

    _drawBezelHex(ctx, math, x, y, r, fill, stroke, style = {}) {
      return global.BoardCursorRenderer?._drawBezelHex?.(ctx, math, x, y, r, fill, stroke, style);
    }

    drawComponentCursor(ctx, math, q, r, originX, originY, hexRadius, style = {}) {
      return global.BoardCursorRenderer?.drawComponentCursor?.(ctx, math, q, r, originX, originY, hexRadius, style) || [];
    }

    drawSigilCursor(ctx, math, vertex, originX, originY, hexRadius, style = {}) {
      return global.BoardCursorRenderer?.drawSigilCursor?.(ctx, math, vertex, originX, originY, hexRadius, style) || [];
    }

    drawFlowerCursor(ctx, math, centerQ, centerR, originX, originY, hexRadius, style = {}) {
      return global.BoardCursorRenderer?.drawFlowerCursor?.(ctx, math, centerQ, centerR, originX, originY, hexRadius, style) || [];
    }

    // ========================================================================
    // 2. SIGIL SYSTEM VISUAL ENGINE (LOCKED & DORMANT EMBLEMS)
    // ========================================================================

    _getElemInfo(elementName) {
      const key = (elementName || 'fire').toLowerCase();
      return ELEMENT_MAP[key] || ELEMENT_MAP.fire;
    }

    _isVertexSelected(state, v) {
      if (!state || !state.sigilCursorVertex || !v) return false;
      const cv = state.sigilCursorVertex;
      return cv.type === v.type && cv.q === v.q && cv.r === v.r;
    }

    /**
     * Draws green boundary outlines and full procedural vector emblems on active (resolved) sigils.
     */
    drawActiveSigilMarkers(ctx, math, originX, originY, hexRadius, pulseTime) {
      const state = global.GameState;
      if (!state || !math || !ctx) return;
      const resolver = global.SigilResolver;
      const allCands = (state.allCandidates && state.allCandidates.length > 0)
        ? state.allCandidates
        : (state.activeSigils || []);
      const activeSigilsList = allCands.filter(s =>
        (state.activeSigilIds && state.activeSigilIds.has(s.id)) ||
        (resolver?.isTransitionActive && resolver?.deactivatingSigilIds?.has(s.id))
      );

      const emblemRenderer = global.SigilEmblemRenderer;
      const pulse = (Math.sin((pulseTime || 0) * 4) + 1) * 0.5;

      (activeSigilsList || []).forEach(sigil => {
        if (global.BoardRippleRenderer?.isSigilDetonating?.(sigil.id)) return;
        let emblemScale = 1.0, expAlpha = 1.0;
        const rr = global.BoardRippleRenderer;
        if (global.SpellWarp?.isPickingUp && sigil.id === global.SpellWarp?.pickingUpSigilId) {
          const p = (global.SpellWarp?.pickupProgress !== null && global.SpellWarp?.pickupProgress !== undefined)
            ? global.SpellWarp.pickupProgress
            : (global.BoardRippleRenderer?.materialPickupProgress ?? 0.0);
          emblemScale = Math.max(0.0, 1.0 - p);
        } else if (global.SpellWarp?.isPlacing && sigil.id === global.SpellWarp?.placingSigilId) {
          const p = (global.SpellWarp?.placementProgress !== null && global.SpellWarp?.placementProgress !== undefined)
            ? global.SpellWarp.placementProgress
            : (global.BoardRippleRenderer?.materialPlacementProgress ?? 1.0);
          emblemScale = Math.min(1.0, Math.max(0.0, p));
        } else if (resolver?.isTransitionActive) {
          if (resolver.newlyFormedSigilIds?.has(sigil.id) || resolver.activatingSigilIds?.has(sigil.id)) {
            emblemScale = resolver.transitionProgress;
          } else if (resolver.deactivatingSigilIds?.has(sigil.id)) {
            emblemScale = Math.max(0.0, 1.0 - resolver.transitionProgress);
          }
        }
        if (rr?.fadingExpiringSigilIds?.has(sigil.id)) {
          const ea = rr.fadingExpiringProgress !== undefined ? rr.fadingExpiringProgress : 1.0;
          expAlpha *= ea;
          emblemScale *= ea;
        }
        const burnAlpha = rr?.getBurnSigilFadeAlpha ? rr.getBurnSigilFadeAlpha(sigil.id) : 1.0;
        if (burnAlpha < 1.0) {
          expAlpha *= burnAlpha;
          emblemScale *= burnAlpha;
        }
        expAlpha *= (global.TurnLogPlayer?.getSigilAlpha?.(sigil.id) ?? 1.0);
        if (emblemScale <= 0.001 || expAlpha <= 0.001) return;

        const elemInfo = this._getElemInfo(sigil.element);
        if (!sigil.vertex && math.findVertexForTiles) sigil.vertex = math.findVertexForTiles(sigil.tiles);
        const v = sigil.vertex;
        const isSelected = this._isVertexSelected(state, v);
        // Vector Emblem Medallion at Center Vertex (Boundary outlines removed per request)
        if (v && emblemRenderer?.renderEmblem) {
          const emblemR = Math.round(hexRadius * 0.60 * emblemScale);
          if (emblemR < 1) return;
          const { x: vx, y: vy } = math.vertexToScreen(v, originX, originY, hexRadius);
          ctx.save();
          if (expAlpha < 1.0) ctx.globalAlpha *= expAlpha;
          ctx.translate(vx, vy);
          emblemRenderer.renderEmblem(ctx, elemInfo, null, isSelected, emblemR, 'wireframe');
          ctx.restore();
        }
      });
      global.TurnLogPlayer?.renderOutgoingSigils?.(ctx, math, originX, originY, hexRadius);
    }

    /**
     * Draws cyan outlines and reduced small versions of emblems on dormant sigils.
     */
    drawDormantSigilMarkers(ctx, math, originX, originY, hexRadius, pulseTime) {
      const state = global.GameState;
      if (!state || !math || !ctx) return;
      const resolver = global.SigilResolver;
      const dormantCands = (state.allCandidates && state.allCandidates.length > 0)
        ? state.allCandidates.filter(c =>
          (state.dormantSigilIds && state.dormantSigilIds.has(c.id)) ||
          (resolver?.isTransitionActive && resolver?.activatingSigilIds?.has(c.id))
        )
        : [];

      const emblemRenderer = global.SigilEmblemRenderer;

      (dormantCands || []).forEach(cand => {
        if (global.BoardRippleRenderer?.isSigilDetonating?.(cand.id)) return;
        if (!cand.vertex && math.findVertexForTiles) cand.vertex = math.findVertexForTiles(cand.tiles);
        const v = cand.vertex;
        if (global.BoardRippleRenderer?.isSigilDetonatingVertex?.(v)) return;
        let dormantScale = 1.0;
        if (global.SpellWarp?.isPickingUp && Array.isArray(global.SpellWarp?.pickingUpTiles)) {
          const sharesTile = cand.tiles?.some(tk => global.SpellWarp.pickingUpTiles.includes(tk));
          if (sharesTile) {
            const p = (global.SpellWarp?.pickupProgress !== null && global.SpellWarp?.pickupProgress !== undefined)
              ? global.SpellWarp.pickupProgress
              : (global.BoardRippleRenderer?.materialPickupProgress ?? 0.0);
            dormantScale = Math.max(0.0, 1.0 - p);
          }
        } else if (global.SpellWarp?.isPlacing && Array.isArray(global.SpellWarp?.placementTargetTiles)) {
          const sharesTile = cand.tiles?.some(tk => global.SpellWarp.placementTargetTiles.includes(tk));
          if (sharesTile) {
            const p = (global.SpellWarp?.placementProgress !== null && global.SpellWarp?.placementProgress !== undefined)
              ? global.SpellWarp.placementProgress
              : (global.BoardRippleRenderer?.materialPlacementProgress ?? 1.0);
            dormantScale = Math.min(1.0, Math.max(0.0, p));
          }
        } else if (resolver?.isTransitionActive && resolver?.newlyFormedSigilIds?.has(cand.id)) {
          dormantScale = resolver.transitionProgress;
        }
        const rr = global.BoardRippleRenderer;
        let expAlpha = 1.0;
        if (rr?.fadingDormantSigilIds?.has(cand.id)) {
          dormantScale *= (rr.fadingDormantProgress !== undefined ? rr.fadingDormantProgress : 1.0);
        }
        if (rr?.fadingExpiringSigilIds?.has(cand.id)) {
          const ea = rr.fadingExpiringProgress !== undefined ? rr.fadingExpiringProgress : 1.0;
          expAlpha *= ea;
          dormantScale *= ea;
        }
        const burnAlpha = rr?.getBurnSigilFadeAlpha ? rr.getBurnSigilFadeAlpha(cand.id) : 1.0;
        if (burnAlpha < 1.0) {
          expAlpha *= burnAlpha;
          dormantScale *= burnAlpha;
        }
        expAlpha *= (global.TurnLogPlayer?.getDormantSigilAlpha?.(cand.id) ?? 1.0);
        if (dormantScale <= 0.001 || expAlpha <= 0.001) return;

        const elemInfo = this._getElemInfo(cand.element);
        const isSelected = this._isVertexSelected(state, v);
        // Reduced Small Version of the Emblem at Center Vertex (Boundary outlines removed per request)
        if (v && emblemRenderer?.renderEmblem) {
          const smallR = Math.round(hexRadius * 0.32 * dormantScale);
          if (smallR < 1) return;
          const { x: vx, y: vy } = math.vertexToScreen(v, originX, originY, hexRadius);
          ctx.save();
          if (expAlpha < 1.0) ctx.globalAlpha *= expAlpha;
          ctx.translate(vx, vy);
          emblemRenderer.renderEmblem(ctx, elemInfo, null, isSelected, smallR, 'dormant');
          ctx.restore();
        }
      });
      global.TurnLogPlayer?.renderOutgoingDormantSigils?.(ctx, math, originX, originY, hexRadius);
    }
  }

  const boardOverlayRendererInstance = new BoardOverlayRendererClass();

  global.BoardOverlayRendererClass = BoardOverlayRendererClass;
  global.BoardOverlayRenderer = boardOverlayRendererInstance;
})(typeof window !== 'undefined' ? window : this);

(function (global) {
  'use strict';

  const BoardOverlayRendererClass = global.BoardOverlayRendererClass;
  if (!BoardOverlayRendererClass) return;

  const proto = BoardOverlayRendererClass.prototype;

  /**
   * Draws animated alignment lines: Aurora for basic alignments, Orange Plasma Arc
   * for Arch conduits, and Resonant Hum for same-body disease components.
   */
  proto.drawAlignments = function (ctx, math, originX, originY, hexRadius, pulseTime = 0, layer = 'all') {
    const state = global.GameState;
    if (!state || !math || !ctx) return;
    const time = (global.COSMOS_STATE?.time !== undefined) ? global.COSMOS_STATE.time : (performance.now() * 0.001);
    const fx = global.AlignmentMotionFX;
    const resolver = global.SigilResolver;

    // 1. Same-Body Disease Components (Resonant Hum)
    if (layer === 'all' || layer === 'disease') {
      if (fx) fx.drawDiseaseConnections(ctx, math, originX, originY, hexRadius, time);
    }
    if (layer === 'disease') return;

    // Check flower cursor transition (0..1)
    const inArch = !!(state.inArchMode && global.SpellArch?.inArchMode);
    const ft = global.BoardCursorRenderer?.getFlowerTransition?.(state) || { alpha: 0, active: false, isArch: inArch, snapshot: null, confirmed: false };
    const flowerAlpha = ft.alpha;
    const oppositeAlpha = Math.max(0.0, Math.min(1.0, 1.0 - flowerAlpha));

    const adjacentPairs = (state.resonantPairs && state.resonantPairs.length > 0)
      ? state.resonantPairs : (global.SigilEngine ? global.SigilEngine.getAdjacentPairs() : []);

    // 2. Adjacent Resonant Sigils (Breathing Aurora) - grows opposite flower fade
    if (oppositeAlpha > 0.001 && (layer === 'all' || layer === 'aurora' || layer === 'aurora_plasma')) {
      const resSigils = state.resonantSigils || resolver?.resonantSigils;

      if (adjacentPairs && adjacentPairs.length > 0) {
        adjacentPairs.forEach(([sA, sB]) => {
          if (sA.detonated || sB.detonated) return;
          if (resSigils && (!resSigils.has(sA.id) || !resSigils.has(sB.id))) return;
          if (resolver?.activeSigilIds && (!resolver.activeSigilIds.has(sA.id) || !resolver.activeSigilIds.has(sB.id))) return;
          const isDead = sA.tiles?.every(tk => !state?.board?.get(tk)?.color) || sB.tiles?.every(tk => !state?.board?.get(tk)?.color);
          if (isDead) return;
          const isDetonating = !!(global.BoardRippleRenderer?.isSigilDetonating?.(sA.id) || global.BoardRippleRenderer?.isSigilDetonating?.(sB.id));
          if (global.SigilEngine?.areSigilsAdjacent && !global.SigilEngine.areSigilsAdjacent(sA, sB)) return;
          if (!sA.vertex && math.findVertexForTiles) sA.vertex = math.findVertexForTiles(sA.tiles);
          if (!sB.vertex && math.findVertexForTiles) sB.vertex = math.findVertexForTiles(sB.tiles);
          const vA = sA.vertex, vB = sB.vertex;
          if (vA && vB) {
            let growProgress = 1.0;
            if (isDetonating) {
              const rr = global.BoardRippleRenderer;
              const aAlpha = rr?.isSigilDetonating?.(sA.id) ? rr.getResonantSigilBackTileAlpha(sA.id) : 1.0;
              const bAlpha = rr?.isSigilDetonating?.(sB.id) ? rr.getResonantSigilBackTileAlpha(sB.id) : 1.0;
              growProgress = Math.min(aAlpha, bAlpha);
            } else if (global.SpellWarp?.isPickingUp && (sA.id === global.SpellWarp?.pickingUpSigilId || sB.id === global.SpellWarp?.pickingUpSigilId)) {
              const p = (global.SpellWarp?.pickupProgress !== null && global.SpellWarp?.pickupProgress !== undefined)
                ? global.SpellWarp.pickupProgress
                : (global.BoardRippleRenderer?.materialPickupProgress ?? 0.0);
              growProgress = Math.max(0.0, 1.0 - p);
            } else if (global.SpellWarp?.isPlacing && (sA.id === global.SpellWarp?.placingSigilId || sB.id === global.SpellWarp?.placingSigilId)) {
              const p = (global.SpellWarp?.placementProgress !== null && global.SpellWarp?.placementProgress !== undefined)
                ? global.SpellWarp.placementProgress
                : (global.BoardRippleRenderer?.materialPlacementProgress ?? 1.0);
              growProgress = Math.min(1.0, Math.max(0.0, p));
            } else if (resolver?.isTransitionActive) {
              const pairKey1 = `${sA.id}:::${sB.id}`, pairKey2 = `${sB.id}:::${sA.id}`;
              if (resolver.growingPairKeys?.has(pairKey1) || resolver.growingPairKeys?.has(pairKey2)
                || resolver.newlyFormedPairKeys?.has(pairKey1) || resolver.newlyFormedPairKeys?.has(pairKey2)) {
                growProgress = resolver.transitionProgress;
              }
            }
            growProgress = Math.min(growProgress, oppositeAlpha, global.TurnLogPlayer?.getAuroraProgress?.(sA.id, sB.id) ?? 1.0);
            if (growProgress <= 0.001) return;

            const pA = math.vertexToScreen(vA, originX, originY, hexRadius);
            const pB = math.vertexToScreen(vB, originX, originY, hexRadius);
            if (sA.vertexId === undefined) sA.vertexId = math.getVertexId ? (math.getVertexId(vA) || (Math.abs(vA.q * 17 + vA.r * 31) + 1)) : 1;
            if (sB.vertexId === undefined) sB.vertexId = math.getVertexId ? (math.getVertexId(vB) || (Math.abs(vB.q * 17 + vB.r * 31) + 2)) : 2;
            const hexWidth = hexRadius * Math.sqrt(3);
            const timeStagger = 3.14 * Math.min(sA.vertexId, sB.vertexId);
            const connTime = time + timeStagger;
            if (fx) fx.drawAurora(ctx, pA, pB, connTime, this._getElemInfo(sA.element), this._getElemInfo(sB.element), 0, hexWidth, growProgress);
          }
        });
      }

      // Retracting Pairs (switched to dormant - reverse animation)
      if (resolver?.isTransitionActive && resolver.retractingPairs?.length > 0) {
        const retractProgress = Math.max(0.0, 1.0 - resolver.transitionProgress) * oppositeAlpha;
        if (retractProgress > 0.001) {
          resolver.retractingPairs.forEach(([sA, sB]) => {
            if (!sA.vertex && math.findVertexForTiles) sA.vertex = math.findVertexForTiles(sA.tiles);
            if (!sB.vertex && math.findVertexForTiles) sB.vertex = math.findVertexForTiles(sB.tiles);
            const vA = sA.vertex, vB = sB.vertex;
            if (vA && vB) {
              const pA = math.vertexToScreen(vA, originX, originY, hexRadius);
              const pB = math.vertexToScreen(vB, originX, originY, hexRadius);
              if (sA.vertexId === undefined) sA.vertexId = math.getVertexId ? (math.getVertexId(vA) || (Math.abs(vA.q * 17 + vA.r * 31) + 1)) : 1;
              if (sB.vertexId === undefined) sB.vertexId = math.getVertexId ? (math.getVertexId(vB) || (Math.abs(vB.q * 17 + vB.r * 31) + 2)) : 2;
              const hexWidth = hexRadius * Math.sqrt(3);
              const timeStagger = 3.14 * Math.min(sA.vertexId, sB.vertexId);
              const connTime = time + timeStagger;
              if (fx) fx.drawAurora(ctx, pA, pB, connTime, this._getElemInfo(sA.element), this._getElemInfo(sB.element), 0, hexWidth, retractProgress);
            }
          });
        }
      }
      global.TurnLogPlayer?.renderOutgoingAurora?.(ctx, math, originX, originY, hexRadius, time, oppositeAlpha, this);
    }

    // 3. Arch Spell Conduit Connections (Orange Plasma Arc)
    // Non-Arch flowers fade existing conduits out/in opposite the flower; Arch fades only its preview
    const baseArchAlpha = ft.isArch ? 1.0 : oppositeAlpha;
    let archZones = (baseArchAlpha > 0.001) ? (state.archZones || []).slice() : [];
    if (inArch) {
      const previewZone = global.BoardCursorRenderer?.getFlowerRenderSpec?.(state, math)?.previewArchZone;
      if (previewZone) archZones.push(previewZone);
    } else if (ft.isArch && !ft.confirmed && ft.snapshot?.previewArchZone && flowerAlpha > 0.001) {
      archZones.push(ft.snapshot.previewArchZone);
    }

    const hasOutPlasma = !!global.TurnLogPlayer?.hasOutgoingPlasma?.();
    if ((layer === 'all' || layer === 'plasma' || layer === 'aurora_plasma') && (archZones.length > 0 || hasOutPlasma)) {
      const sigils = (state.activeSigils && state.activeSigils.length > 0) ? state.activeSigils : (state.allCandidates || []);
      const hexWidth = hexRadius * Math.sqrt(3);
      const seenCaps = new Map();
      const addCap = (pos, rgb, alpha) => {
        if (!pos || alpha <= 0.001) return;
        const k = `${Math.round(pos.x)},${Math.round(pos.y)}`;
        const prev = seenCaps.get(k);
        if (!prev || alpha > prev.alpha) seenCaps.set(k, { pos, rgb, alpha });
      };
      const zoneAlpha = (z) => (z?.id === 'preview_arch' ? flowerAlpha : baseArchAlpha);
      const lp = global.TurnLogPlayer;

      const ENCH_PLASMA_RGB = {
        'lock': '149, 63, 253', // Stone PPR (#953ffd)
        'weave': '255, 247, 0',   // Air YYB (#fff700)
        'phase': '61, 110, 255',  // Water BBY (#3d6eff)
        'burn': '255, 51, 51'    // Fire RRP (#ff3333)
      };
      const getZoneColorRgb = (z) => {
        const ench = (z?.center && global.SpellArch?.getArchEnchantmentAt)
          ? global.SpellArch.getArchEnchantmentAt(z.center.q, z.center.r)
          : (() => {
            const tile = state.board?.get(`${z.center?.q},${z.center?.r}`);
            if (!tile) return null;
            if (tile.locked) return 'lock';
            if (tile.woven) return 'weave';
            if (tile.phased) return 'phase';
            if (tile.burned) return 'burn';
            return null;
          })();
        return (ench && ENCH_PLASMA_RGB[ench]) || '249, 115, 22';
      };

      // 0. Ensure every Arch center node (confirmed and preview) renders even with no connections
      archZones.forEach(z => {
        if (!z?.center) return;
        const capLogA = (z.id === 'preview_arch') ? 1.0 : (lp?.getPlasmaCapAlpha?.(z.center.q, z.center.r) ?? 1.0);
        const eAlpha = zoneAlpha(z) * capLogA;
        if (eAlpha <= 0.001) return;
        addCap(math.hexToScreen(z.center.q, z.center.r, originX, originY, hexRadius), getZoneColorRgb(z), eAlpha);
      });

      const { interArchEdges, sigilArchEdges, diseaseArchEdges } = global.SigilEngine?.getValidArchConnections
        ? global.SigilEngine.getValidArchConnections(sigils, archZones)
        : { interArchEdges: [], sigilArchEdges: [], diseaseArchEdges: [] };

      // 1. Inter-Arch touching pseudo-sigil connections
      interArchEdges.forEach(([zA, zB]) => {
        if (!zA.center || !zB.center) return;
        const kA = `${zA.center.q},${zA.center.r}`, kB = `${zB.center.q},${zB.center.r}`;
        const edgeKey = `ia:${kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`}`;
        const isPrev = (zA.id === 'preview_arch' || zB.id === 'preview_arch');
        const eAlpha = Math.min(zoneAlpha(zA), zoneAlpha(zB)) * (isPrev ? 1.0 : (lp?.getPlasmaEdgeAlpha?.(edgeKey) ?? 1.0));
        if (eAlpha <= 0.001) return;
        const posA = math.hexToScreen(zA.center.q, zA.center.r, originX, originY, hexRadius);
        const posB = math.hexToScreen(zB.center.q, zB.center.r, originX, originY, hexRadius);
        const rgb = getZoneColorRgb(zA);
        if (fx) fx.drawPlasma(ctx, posA, posB, time, hexWidth, false, rgb, eAlpha);
        addCap(posA, rgb, eAlpha);
        addCap(posB, rgb, eAlpha);
      });

      // 2. Real Sigils to Arch conduits
      sigilArchEdges.forEach(({ sigil, zone }) => {
        if (!zone.center || sigil.detonated) return;
        const edgeKey = `sa:${sigil.id}|${zone.center.q},${zone.center.r}`;
        const eAlpha = zoneAlpha(zone) * (zone.id === 'preview_arch' ? 1.0 : (lp?.getPlasmaEdgeAlpha?.(edgeKey) ?? 1.0));
        if (eAlpha <= 0.001) return;
        const lockedIds = resolver?.activeSigilIds || state.activeSigilIds;
        if (lockedIds && !lockedIds.has(sigil.id)) return;
        if (!sigil.vertex && math.findVertexForTiles) sigil.vertex = math.findVertexForTiles(sigil.tiles);
        const vSig = sigil.vertex;
        if (vSig) {
          const posSig = math.vertexToScreen(vSig, originX, originY, hexRadius);
          const posZone = math.hexToScreen(zone.center.q, zone.center.r, originX, originY, hexRadius);
          const rgb = getZoneColorRgb(zone);
          if (fx) fx.drawPlasma(ctx, posSig, posZone, time, hexWidth, false, rgb, eAlpha);
          addCap(posZone, rgb, eAlpha);
        }
      });

      // 3. Burn Arch to disease tokens
      (diseaseArchEdges || []).forEach(({ zone, tileKey }) => {
        if (!zone.center) return;
        const edgeKey = `da:${tileKey}|${zone.center.q},${zone.center.r}`;
        const eAlpha = zoneAlpha(zone) * (zone.id === 'preview_arch' ? 1.0 : (lp?.getPlasmaEdgeAlpha?.(edgeKey) ?? 1.0));
        if (eAlpha <= 0.001) return;
        const [dq, dr] = tileKey.split(',').map(Number);
        const posDis = math.hexToScreen(dq, dr, originX, originY, hexRadius);
        const posZone = math.hexToScreen(zone.center.q, zone.center.r, originX, originY, hexRadius);
        const rgb = ENCH_PLASMA_RGB.burn;
        if (fx) fx.drawPlasma(ctx, posDis, posZone, time, hexWidth, false, rgb, eAlpha);
        addCap(posZone, rgb, eAlpha);
        addCap(posDis, rgb, eAlpha);
      });

      if (hasOutPlasma) {
        lp.renderOutgoingPlasma(ctx, math, originX, originY, hexRadius, time, baseArchAlpha, addCap);
      }

      // Terminal discharge center point & 3 jittery rings layered strictly OVER plasma lines
      if (fx?.drawPlasmaCap) {
        seenCaps.forEach(c => fx.drawPlasmaCap(ctx, c.pos, time, hexWidth, c.rgb, c.alpha));
      }
    }
  };

  // ========================================================================
  // 3. MASTER OVERLAY DISPATCHER PASS
  // ========================================================================

  /**
   * Dispatch cursors to BoardCursorRenderer.
   */
  proto.drawCursors = function (ctx, math, data, originX, originY, hexRadius, pulseTime = 0) {
    if (global.BoardCursorRenderer?.drawCursors) {
      return global.BoardCursorRenderer.drawCursors(ctx, math, data, originX, originY, hexRadius, pulseTime);
    }
  };

  /**
   * Master overlay render pass (Locked vector emblems).
   */
  proto.renderOverlays = function (ctx, math, data, originX, originY, hexRadius, pulseTime = 0) {
    const state = global.GameState;
    if (!ctx || !state || !math) return;

    ctx.save();
    // Active Sigil Markers (Locked Emblems layered OVER connections & cursors)
    this.drawActiveSigilMarkers(ctx, math, originX, originY, hexRadius, pulseTime);
    ctx.restore();
  };

  /**
   * Renders standard white bezel outlines around concentric board rings stepping outward.
   * Outermost ring at 0.80 intensity; inner rings (0, 3, 6, 9 within board) at inactive tile intensity (0.14).
   */
  proto.drawRingOutlines = function (ctx, math, originX, originY, hexRadius, boardRadius = 6, zoom = 1.0, alphaMult = 1.0) {
    if (!ctx || !math || typeof math.getRingVertices !== 'function' || alphaMult <= 0.001) return;

    const cState = global.COSMOS_STATE || {};
    const stepThick = cState.tileStepThickness ?? 2.0;
    const steps = cState.tileInnerSteps ?? 3;
    const stepW = stepThick * zoom;
    const outerRing = boardRadius;
    const interiorRings = [0, 3, 6, 9, 12].filter(r => r < outerRing);
    const subBorderCol = cState.subBorderColor || cState.boardBorderColor || '#3d6eff';
    const outerBorderCol = cState.outerBorderColor || '#953ffd';

    const drawRing = (ring, intensity, color = subBorderCol) => {
      const ringVerts = math.getRingVertices(ring);
      if (!ringVerts || ringVerts.length < 3) return;
      const screenVerts = ringVerts.map(v => math.vertexToScreen(v, originX, originY, hexRadius));
      const stepDec = intensity <= 0.20 ? (intensity / steps) : (cState.tileStepDecrement ?? 0.25);

      ctx.save();
      // Inverted outer-only clip mask (evenodd rule: masks out the polygon interior)
      // Snaps the border strictly to the ring perimeter and steps outward
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < screenVerts.length; i++) {
        const pt = screenVerts[i];
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
      const reach = steps * stepW;
      const pad = reach * 2.0 + 80;
      ctx.beginPath();
      ctx.rect(minX - pad, minY - pad, (maxX - minX) + pad * 2, (maxY - minY) + pad * 2);
      ctx.moveTo(screenVerts[0].x, screenVerts[0].y);
      for (let i = 1; i < screenVerts.length; i++) ctx.lineTo(screenVerts[i].x, screenVerts[i].y);
      ctx.closePath();
      ctx.clip('evenodd');

      ctx.strokeStyle = color;
      for (let s = steps; s >= 1; s--) {
        ctx.lineWidth = s * stepW * 2.0; // Half clipped inside polygon by evenodd
        ctx.globalAlpha = Math.max(0, intensity - (s - 1) * stepDec) * alphaMult;
        ctx.beginPath();
        ctx.moveTo(screenVerts[0].x, screenVerts[0].y);
        for (let i = 1; i < screenVerts.length; i++) ctx.lineTo(screenVerts[i].x, screenVerts[i].y);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    };

    for (const r of interiorRings) drawRing(r, 0.14, subBorderCol);
    drawRing(outerRing, 0.14, outerBorderCol);
  };

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Board_Overlay_Renderer', global.BoardOverlayRenderer);
})(typeof window !== 'undefined' ? window : this);
