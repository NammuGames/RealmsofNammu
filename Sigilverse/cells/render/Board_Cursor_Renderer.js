/**
 * @fileoverview Sigilverse/cells/render/Board_Cursor_Renderer.js - Hex, Sigil, Flower Cursors & Active Spell Halo Renderer
 * @description Consolidated cursor renderer handling component/sigil/flower cursors, flower transitions,
 *   active spell halo rendering, and Weave cursor dots.
 */

(function(global) {
  'use strict';

  class BoardCursorRendererClass {
    constructor() {
      this._flowerTrans = { active: false, fromAlpha: 0, toAlpha: 0, startMs: 0, isArch: false, snapshot: null, confirmed: false };
    }

    /** Returns the active flower spell's tile list, color, unplaced flag, and Arch preview zone. */
    getFlowerRenderSpec(state = global.GameState, math = global.HexMath) {
      if (!state || !math?.getFlowerTiles) return null;
      const defs = [
        [state.inShiftMode && global.SpellShift, '#34d399'],
        [state.inStoreMode && global.SpellStore, '#38bdf8'],
        [state.inFormMode && global.SpellForm, '#ef4444']
      ];
      for (const [sp, col] of defs) {
        if (!sp) continue;
        const u = sp.stage === 'zone', c = u ? sp.zoneCursor : sp.placedCenter;
        const tiles = (!u && sp.flowerTiles?.length > 0) ? sp.flowerTiles.slice() : (c ? math.getFlowerTiles(c.q, c.r) : []);
        return tiles.length ? { tiles, col, unp: u, isArch: false } : null;
      }
      if (state.inArchMode && global.SpellArch) {
        const a = global.SpellArch, u = !a.isPlaced, c = u ? a.zoneCursor : a.placedCenter;
        const tiles = (c && a.getFlowerTilesFor) ? a.getFlowerTilesFor(c.q, c.r) : (c ? math.getFlowerTiles(c.q, c.r) : []);
        const valid = !!(c && (!a.isZoneValidAt || a.isZoneValidAt(c.q, c.r)));
        const ench = (c && a.getArchEnchantmentAt) ? a.getArchEnchantmentAt(c.q, c.r) : null;
        const previewArchZone = valid ? { id: 'preview_arch', center: { ...c }, flowerTiles: tiles.slice(), enchantment: ench } : null;
        return tiles.length ? { tiles, col: u ? '#f97316' : '#fbbf24', unp: u, isArch: true, previewArchZone } : null;
      }
      return null;
    }

    startFlowerIn(isArch = false) {
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const tObj = this._flowerTrans;
      const h3Ms = global.H_TIMING?.THREE_BEATS_MS ?? (3 * Math.pow(12, 8) / 1420405751.768 * 1000);
      const cur = (tObj.active && tObj.toAlpha === 0)
        ? Math.max(0.0, tObj.fromAlpha * (1.0 - Math.min(1.0, Math.max(0.0, (now - tObj.startMs) / h3Ms))))
        : 0.0;
      this._flowerTrans = { active: true, fromAlpha: cur, toAlpha: 1, startMs: now, isArch: !!isArch, snapshot: null, confirmed: false };
    }

    startFlowerOut(opts = {}) {
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const cur = this.getFlowerTransition(global.GameState).alpha;
      const spec = this.getFlowerRenderSpec(global.GameState, global.HexMath);
      if (cur <= 0.001 || !spec) {
        this._flowerTrans = { active: false, fromAlpha: 0, toAlpha: 0, startMs: now, isArch: false, snapshot: null, confirmed: false };
        return;
      }
      this._flowerTrans = { active: true, fromAlpha: cur, toAlpha: 0, startMs: now, isArch: !!spec.isArch, snapshot: spec, confirmed: !!opts.confirmed };
    }

    /** Evaluates current 3 H-Beat flower fade progress (0..1) and optional exit snapshot. */
    getFlowerTransition(state = global.GameState) {
      const active = !!(state && (state.inShiftMode || state.inStoreMode || state.inFormMode || state.inArchMode));
      const tObj = this._flowerTrans;
      const h3Ms = global.H_TIMING?.THREE_BEATS_MS ?? (3 * Math.pow(12, 8) / 1420405751.768 * 1000);
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const t = tObj.active ? Math.min(1.0, Math.max(0.0, (now - tObj.startMs) / h3Ms)) : 1.0;
      if (active) {
        const isArch = !!(state.inArchMode && global.SpellArch?.inArchMode);
        if (tObj.active && tObj.toAlpha === 0) { tObj.active = false; tObj.snapshot = null; }
        const alpha = (tObj.active && tObj.toAlpha === 1) ? (tObj.fromAlpha + (1.0 - tObj.fromAlpha) * t) : 1.0;
        return { alpha, active: true, isArch, snapshot: null, confirmed: false };
      }
      if (tObj.active && tObj.toAlpha === 0) {
        const alpha = Math.max(0.0, tObj.fromAlpha * (1.0 - t));
        if (t >= 1.0 || alpha <= 0.001) {
          tObj.active = false; tObj.snapshot = null;
          return { alpha: 0.0, active: false, isArch: false, snapshot: null, confirmed: false };
        }
        return { alpha, active: false, isArch: tObj.isArch, snapshot: tObj.snapshot, confirmed: !!tObj.confirmed };
      }
      return { alpha: 0.0, active: false, isArch: false, snapshot: null, confirmed: false };
    }

    /**
     * Highlights 1 single hex bezel at pixel (x, y).
     */
    _drawBezelHex(ctx, math, x, y, r, fill, stroke, style = {}) {
      const bz = global.HexBezelRenderer;
      if (!bz) return math.drawHexagon(ctx, x, y, r, fill, stroke, 2.5);
      const cState = global.COSMOS_STATE || {};
      const zoom = cState.zoom || 1.0;
      const bgOp = style.bgOpacity !== undefined ? style.bgOpacity : (cState.tileBgOpacity ?? 0.20);
      const borderOp = style.borderOpacity !== undefined ? style.borderOpacity : (cState.tileBorderOpacity ?? 0.60);
      const verts = [0, 1, 2, 3, 4, 5].map(k => {
        const a = (Math.PI / 180) * (30 + 60 * k); return { x: x + r * Math.cos(a), y: y + r * Math.sin(a) };
      });
      bz.renderFrameBezel(ctx, verts, {
        bgColor: fill, bgOpacity: bgOp, strokeColor: stroke, strokeOpacity: borderOp,
        innerHighlight: {
          enabled: true, color: stroke, steps: cState.tileInnerSteps ?? 3,
          stepThickness: cState.tileStepThickness ?? 2.0,
          borderOpacity: borderOp, stepDecrement: cState.tileStepDecrement ?? 0.25,
          zoom, drawBoundaryLine: false
        }
      });
    }

    /**
     * Active Spell Halo FX delegate (delegates to WarpHaloRenderer cell)
     */
    drawSpellHalo(ctx, math, vertex, originX, originY, hexRadius, time, mode = 'warp') {
      if (global.WarpHaloRenderer?.render) {
        global.WarpHaloRenderer.render(ctx, math, vertex, originX, originY, hexRadius, time, mode);
      }
    }

    /**
     * Highlights 1 single tile at axial (q, r).
     */
    drawComponentCursor(ctx, math, q, r, originX, originY, hexRadius, style = {}) {
      if (!ctx || !math) return [];
      const { x, y } = math.hexToScreen(q, r, originX, originY, hexRadius);
      const stroke = style.strokeColor || '#ffffff';
      const fill = '#ffffff';
      const cState = global.COSMOS_STATE || {};
      const cursorStyle = {
        bgOpacity: Math.min(1.0, (cState.tileBgOpacity ?? 0.20) + 0.20),
        borderOpacity: Math.min(1.0, (cState.tileBorderOpacity ?? 0.60) + 0.20),
        ...style,
        bgColor: fill
      };

      ctx.save();
      this._drawBezelHex(ctx, math, x, y, hexRadius - 1.5, fill, stroke, cursorStyle);
      ctx.restore();
      return [`${q},${r}`];
    }

    /**
     * Highlights 3 mutual adjacent tiles meeting at a vertex.
     */
    drawSigilCursor(ctx, math, vertex, originX, originY, hexRadius, style = {}) {
      if (!ctx || !math || !vertex) return [];
      const cAlpha = style.cursorAlpha !== undefined ? style.cursorAlpha : 1.0;
      if (cAlpha <= 0.001) return [];
      const tiles = math.getVertexTiles ? math.getVertexTiles(vertex) : [];
      if (!tiles || tiles.length === 0) return [];

      const stroke = style.strokeColor || '#ffffff';
      const fill = style.fillColor || '#ffffff';
      const cState = global.COSMOS_STATE || {};
      const cursorStyle = {
        bgOpacity: Math.min(1.0, (cState.tileBgOpacity ?? 0.20) + 0.20) * cAlpha,
        borderOpacity: Math.min(1.0, (cState.tileBorderOpacity ?? 0.60) + 0.20) * cAlpha,
        ...style
      };

      ctx.save();
      tiles.forEach(tk => {
        const [tq, tr] = tk.split(',').map(Number);
        const { x, y } = math.hexToScreen(tq, tr, originX, originY, hexRadius);
        this._drawBezelHex(ctx, math, x, y, hexRadius - 1.5, fill, stroke, cursorStyle);
      });

      // Small vertex marker at mutual junction (Dual-Pass Alpha, Zero Gaussian shadowBlur)
      if (style.showVertexMarker !== false && math.vertexToScreen) {
        const vPos = math.vertexToScreen(vertex, originX, originY, hexRadius);
        ctx.save();
        ctx.globalAlpha = (ctx.globalAlpha || 1.0) * cAlpha * 0.30;
        ctx.beginPath();
        ctx.arc(vPos.x, vPos.y, 8.0, 0, Math.PI * 2);
        ctx.fillStyle = stroke;
        ctx.fill();
        ctx.globalAlpha = (ctx.globalAlpha || 1.0) * cAlpha;
        ctx.beginPath();
        ctx.arc(vPos.x, vPos.y, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
      return tiles;
    }

    /**
     * Highlights 7 tiles forming a 1-ring hex flower zone (center + 6 neighbors).
     */
    drawFlowerCursor(ctx, math, centerQ, centerR, originX, originY, hexRadius, style = {}) {
      if (!ctx || !math) return [];
      const flowerTiles = style.tiles || (math.getFlowerTiles ? math.getFlowerTiles(centerQ, centerR) : []);
      if (!flowerTiles || flowerTiles.length === 0) return [];

      ctx.save();
      if (style.fillTiles) {
        const fill = style.fillColor || 'rgba(249, 115, 22, 0.20)';
        flowerTiles.forEach(tk => {
          const [fq, fr] = tk.split(',').map(Number);
          const { x, y } = math.hexToScreen(fq, fr, originX, originY, hexRadius);
          math.drawHexagon(ctx, x, y, hexRadius - 1.5, fill, null, 0);
        });
      }
      ctx.restore();
      return flowerTiles;
    }
  }

  const cursorRendererInstance = new BoardCursorRendererClass();
  global.BoardCursorRendererClass = BoardCursorRendererClass;
  global.BoardCursorRenderer = cursorRendererInstance;
})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const proto = global.BoardCursorRendererClass?.prototype;
  if (!proto) {
    console.error('[Board_Cursor_Renderer_1.1] BoardCursorRendererClass is not defined. Ensure Board_Cursor_Renderer_1.0.js is loaded first.');
    return;
  }

  /**
   * Renders selection, vertex, and spell-mode cursors (layered UNDER dormant emblems).
   */
  proto.drawCursors = function(ctx, math, data, originX, originY, hexRadius, pulseTime = 0) {
    const state = global.GameState;
    if (!ctx || !state || !math || global.SigilverseFlipBook?.isOpen?.()) return;

    ctx.save();

    // 1. Active Spell Mode Zone & Component Cursors
    if (state.inShiftMode && global.SpellShift) {
      const shift = global.SpellShift;
      if (shift.stage === 'zone' && shift.zoneCursor) {
        const isValid = shift.isZoneValidAt ? shift.isZoneValidAt(shift.zoneCursor.q, shift.zoneCursor.r) : true;
        this.drawFlowerCursor(ctx, math, shift.zoneCursor.q, shift.zoneCursor.r, originX, originY, hexRadius, {
          strokeColor: isValid ? '#34d399' : '#ef4444',
          fillColor: isValid ? 'rgba(52, 211, 153, 0.15)' : 'rgba(239, 68, 68, 0.25)'
        });
      } else if (shift.componentCursor) {
        if (shift.placedCenter) {
          this.drawFlowerCursor(ctx, math, shift.placedCenter.q, shift.placedCenter.r, originX, originY, hexRadius, {
            strokeColor: '#34d399',
            fillColor: 'rgba(52, 211, 153, 0.12)',
            tiles: (shift.flowerTiles?.length > 0) ? shift.flowerTiles : null
          });
        }
        const stroke = shift.heldComponent?.woven ? '#fde047' : (shift.heldComponent?.phased ? '#38bdf8' : (shift.heldComponent?.locked ? '#c084fc' : '#34d399'));
        this.drawComponentCursor(ctx, math, shift.componentCursor.q, shift.componentCursor.r, originX, originY, hexRadius, { strokeColor: stroke });
        if (shift.heldComponent && global.PolyhedronRenderer) {
          const sq = shift.componentCursor.q, sr = shift.componentCursor.r;
          const seedPhase = (Math.abs(Math.sin(sq * 12.9898 + sr * 78.233) * 43758.5453)) % 1.0;
          const seedTilt = (Math.abs(Math.cos(sq * 39.346 + sr * 11.135) * 24634.6345)) % 1.0;
          const { x, y } = math.hexToScreen(sq, sr, originX, originY, hexRadius);
          global.PolyhedronRenderer.drawComponent(ctx, x, y, hexRadius * 0.85, shift.heldComponent.color, pulseTime, false, false, 0.90, seedPhase, seedTilt);
        }
      }
    } else if (state.inStoreMode && global.SpellStore) {
      const ritual = global.SpellStore;
      if (ritual.stage === 'zone' && ritual.zoneCursor) {
        const isValid = ritual.isZoneValidAt ? ritual.isZoneValidAt(ritual.zoneCursor.q, ritual.zoneCursor.r) : true;
        this.drawFlowerCursor(ctx, math, ritual.zoneCursor.q, ritual.zoneCursor.r, originX, originY, hexRadius, {
          strokeColor: isValid ? '#38bdf8' : '#ef4444',
          fillColor: isValid ? 'rgba(56, 189, 248, 0.15)' : 'rgba(239, 68, 68, 0.25)'
        });
      } else if (ritual.componentCursor) {
        if (ritual.placedCenter) {
          this.drawFlowerCursor(ctx, math, ritual.placedCenter.q, ritual.placedCenter.r, originX, originY, hexRadius, {
            strokeColor: '#38bdf8',
            fillColor: 'rgba(56, 189, 248, 0.12)'
          });
        }
        const isCopied = !!(ritual.copiedTileKeys && ritual.copiedTileKeys.has(`${ritual.componentCursor.q},${ritual.componentCursor.r}`));
        this.drawComponentCursor(ctx, math, ritual.componentCursor.q, ritual.componentCursor.r, originX, originY, hexRadius, {
          strokeColor: isCopied ? '#64748b' : '#38bdf8'
        });
      }
    } else if (state.inFormMode && global.SpellForm) {
      const manifest = global.SpellForm;
      if (manifest.stage === 'zone' && manifest.zoneCursor) {
        const isValid = manifest.isZoneValidAt ? manifest.isZoneValidAt(manifest.zoneCursor.q, manifest.zoneCursor.r) : true;
        this.drawFlowerCursor(ctx, math, manifest.zoneCursor.q, manifest.zoneCursor.r, originX, originY, hexRadius, {
          strokeColor: isValid ? '#ef4444' : '#f43f5e',
          fillColor: isValid ? 'rgba(239, 68, 68, 0.15)' : 'rgba(244, 63, 94, 0.25)'
        });
      } else if (manifest.componentCursor) {
        if (manifest.placedCenter) {
          this.drawFlowerCursor(ctx, math, manifest.placedCenter.q, manifest.placedCenter.r, originX, originY, hexRadius, {
            strokeColor: '#ef4444',
            fillColor: 'rgba(239, 68, 68, 0.12)'
          });
        }
        const isRing2 = manifest.isCursorInRing2 ? manifest.isCursorInRing2() : false;
        this.drawComponentCursor(ctx, math, manifest.componentCursor.q, manifest.componentCursor.r, originX, originY, hexRadius, {
          strokeColor: isRing2 ? '#eb66ff' : '#ef4444'
        });
      }
      if (manifest.stagedPlacements?.size > 0 && global.PolyhedronRenderer) {
        manifest.stagedPlacements.forEach(dObj => {
          if (!dObj?.placedKey) return;
          const [pq, pr] = dObj.placedKey.split(',').map(Number);
          const { x, y } = math.hexToScreen(pq, pr, originX, originY, hexRadius);
          const seedPhase = (Math.abs(Math.sin(pq * 12.9898 + pr * 78.233) * 43758.5453)) % 1.0;
          const seedTilt = (Math.abs(Math.cos(pq * 39.346 + pr * 11.135) * 24634.6345)) % 1.0;
          global.PolyhedronRenderer.drawComponent(ctx, x, y, hexRadius * 0.75, dObj.color, pulseTime, false, false, 0.95, seedPhase, seedTilt);
        });
      }
    } else if (state.inArchMode && global.SpellArch) {
      const arch = global.SpellArch;
      const center = arch.isPlaced ? arch.placedCenter : arch.zoneCursor;
      if (center) {
        const isValid = arch.isZoneValidAt ? arch.isZoneValidAt(center.q, center.r) : true;
        const flowerTiles = arch.getFlowerTilesFor ? arch.getFlowerTilesFor(center.q, center.r) : null;
        this.drawFlowerCursor(ctx, math, center.q, center.r, originX, originY, hexRadius, {
          strokeColor: arch.isPlaced ? '#fbbf24' : (isValid ? '#f97316' : '#ef4444'),
          fillColor: arch.isPlaced ? 'rgba(251, 191, 36, 0.18)' : (isValid ? 'rgba(249, 115, 22, 0.15)' : 'rgba(239, 68, 68, 0.25)'),
          tiles: flowerTiles
        });
      }
    }

    // 3. Sigil Selection Cursor & Teleport Ghost Preview (Layered OVER flowers, UNDER plasma)
    const isWarpTransitioning = !!(global.SpellWarp?.isTransitioning);
    if (state.inWarpMode && state.warpHeldSigil && state.sigilCursorVertex) {
      const held = state.warpHeldSigil, rot = state.warpRotation || 0;
      const canPlace = global.SpellWarp?.canPlaceSigilAt
        ? global.SpellWarp.canPlaceSigilAt(state.sigilCursorVertex, rot)
        : (state.isWarpLocationVacant ? state.isWarpLocationVacant(state.sigilCursorVertex) : false);
      const cursorTiles = math.getVertexTiles(state.sigilCursorVertex);
      const comps = held.components || (held.colors ? held.colors.map(c => ({ color: c })) : []);
      const cState = global.COSMOS_STATE || {};
      const ghostBgOp = cState.tileBgOpacity ?? 0.20;
      const ghostBorderOp = cState.tileBorderOpacity ?? 0.60;
      cursorTiles.forEach((tk, idx) => {
        const [cq, cr] = tk.split(',').map(Number);
        const { x, y } = math.hexToScreen(cq, cr, originX, originY, hexRadius);
        const comp = comps[(idx + rot) % 3] || {};
        const colorName = comp.color || held.colors?.[(idx + rot) % 3];
        let bBg = comp.bezelBg;
        let bStroke = comp.bezelStroke || comp.bezelColor;
        if (!bBg || !bStroke) {
          if (comp.burned) { bBg = '#ef4444'; bStroke = '#ef4444'; }
          else if (comp.phased) { bBg = '#2563eb'; bStroke = '#2563eb'; }
          else if (comp.locked) { bBg = '#c084fc'; bStroke = '#c084fc'; }
          else if (comp.woven) { bBg = '#fde047'; bStroke = '#fde047'; }
          else {
            const elem = held.element ? global.BoardOverlayRenderer?._getElemInfo?.(held.element) : null;
            bBg = elem?.color || '#000000';
            bStroke = elem?.secondary || elem?.sec || '#06b6d4';
          }
        }
        ctx.save();
        this._drawBezelHex(ctx, math, x, y, hexRadius - 1.5, canPlace ? bBg : 'rgba(239, 68, 68, 0.35)', canPlace ? bStroke : '#ef4444', {
          bgOpacity: ghostBgOp,
          borderOpacity: ghostBorderOp
        });
        if (global.PolyhedronRenderer && colorName) {
          const seedPhase = (Math.abs(Math.sin(cq * 12.9898 + cr * 78.233) * 43758.5453)) % 1.0;
          const seedTilt = (Math.abs(Math.cos(cq * 39.346 + cr * 11.135) * 24634.6345)) % 1.0;
          const uScale = global.COSMOS_STATE?.unplacedScale || 0.90;
          global.PolyhedronRenderer.drawComponent(ctx, x, y, hexRadius * uScale, colorName, pulseTime, false, false, canPlace ? 0.90 : 0.60, seedPhase, seedTilt);
        }
        ctx.restore();
      });
    } else if (state.sigilCursorVertex) {
      const ft = this.getFlowerTransition(state);
      let cursorAlpha = 1.0;
      let stroke = '#ffffff';
      let fill = '#ffffff';
      if (state.inChargeMode) {
        if (global.SpellCharge?.isSelecting) {
          const p = (global.SpellCharge?.selectionProgress !== null && global.SpellCharge?.selectionProgress !== undefined)
            ? global.SpellCharge.selectionProgress : 0.0;
          cursorAlpha = Math.min(1.0, Math.max(0.0, p));
          stroke = '#ffffff'; fill = '#ffffff';
        } else {
          const castStart = global.SpellCharge?.castStartTime || state.chargeCastStartTime;
          if (castStart) {
            const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            const prog = Math.min(1.0, Math.max(0.0, (now - castStart) / 1600));
            const r = Math.round(255 + (235 - 255) * prog);
            const g = Math.round(255 + (102 - 255) * prog);
            stroke = `rgb(${r},${g},255)`;
            fill = stroke;
          } else {
            stroke = '#eb66ff'; fill = '#eb66ff';
          }
        }
      } else if (state.inWarpMode) {
        if (global.SpellWarp?.isPlacing) {
          const p = global.SpellWarp?.placementProgress ?? global.BoardRippleRenderer?.materialPlacementProgress ?? 0.0;
          cursorAlpha = Math.min(1.0, Math.max(0.0, p));
          stroke = '#ffffff'; fill = '#ffffff';
        } else if (isWarpTransitioning) {
          const p = global.BoardRippleRenderer?.materialPickupProgress ?? global.SpellWarp?.pickupProgress ?? 0.0;
          cursorAlpha = Math.max(0.0, 1.0 - p);
          stroke = '#06b6d4'; fill = '#06b6d4';
        } else {
          const castStart = global.SpellWarp?.castStartTime || state.warpCastStartTime;
          if (castStart) {
            const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            const prog = Math.min(1.0, Math.max(0.0, (now - castStart) / 1600));
            const r = Math.round(255 + (6 - 255) * prog);
            const g = Math.round(255 + (182 - 255) * prog);
            const b = Math.round(255 + (212 - 255) * prog);
            stroke = `rgb(${r},${g},${b})`; fill = stroke;
          } else { stroke = '#06b6d4'; fill = '#06b6d4'; }
        }
      } else if (ft.active || ft.alpha > 0.001) {
        cursorAlpha = state.inSigilStage ? Math.max(0.0, 1.0 - ft.alpha) : 0.0;
        stroke = '#ffffff'; fill = '#ffffff';
      } else if (!state.inSigilStage) {
        cursorAlpha = 0.0;
      }
      const rr = global.BoardRippleRenderer;
      if (rr?.isFadingSigilCursor) cursorAlpha *= (rr.fadingDormantProgress ?? 1.0);
      if (cursorAlpha > 0.001) {
        this.drawSigilCursor(ctx, math, state.sigilCursorVertex, originX, originY, hexRadius, {
          strokeColor: stroke,
          fillColor: fill,
          lineWidth: 3.5,
          cursorAlpha
        });
      }
    }

    ctx.restore();
  };

  /**
   * Renders active spell halos (Warp or Charge) layered directly on top of the board aperture.
   */
  proto.renderActiveHalo = function(ctx, math, originX, originY, hexRadius, pulseTime) {
    const state = global.GameState;
    if (!ctx || !state || !math || !state.sigilCursorVertex) return;
    if (state.inWarpMode) {
      this.drawSpellHalo(ctx, math, state.sigilCursorVertex, originX, originY, hexRadius, pulseTime, 'warp');
    } else if (state.inChargeMode) {
      this.drawSpellHalo(ctx, math, state.sigilCursorVertex, originX, originY, hexRadius, pulseTime, 'charge');
    }
  };

  /**
   * Renders small rotating component polyhedra on the left and right vertices
   * of the Weave cursor back-tile (in front of the back-tile, behind the center polyhedron).
   */
  proto.drawWeaveCursorDots = function(ctx, cx, cy, radius, activeMat, placedCount, time = null) {
    if (!ctx || placedCount >= 4) return;
    let unplaced = (global.SpellWeave?.inWeaveMode && Array.isArray(global.SpellWeave?.unplacedSlots) && global.SpellWeave.unplacedSlots.length > 0)
      ? global.SpellWeave.unplacedSlots
      : (activeMat?.colors ? activeMat.colors.map((c, i) => ({ slot: i, color: c })).slice(placedCount) : []);
    if (global.SpellWeave?.inWeaveMode && (!global.SpellWeave.unplacedSlots || global.SpellWeave.unplacedSlots.length === 0) && unplaced.length > 0) {
      global.SpellWeave.unplacedSlots = [...unplaced];
    }
    if (!unplaced || unplaced.length === 0) return;

    // 4 immutable slot vertices in pointy-top hex:
    // Slot 0: Top-Left (210°), Slot 1: Bottom-Left (150°), Slot 2: Top-Right (330°), Slot 3: Bottom-Right (30°)
    const vertexIndices = [3, 2, 5, 0];
    const polyRender = global.PolyhedronRenderer;
    const effTime = (time !== null && time !== undefined) ? time : (global.COSMOS_STATE?.time ?? performance.now() * 0.001);
    const miniR = Math.max(5.0, radius * 0.30);

    ctx.save();
    unplaced.forEach(item => {
      const k = vertexIndices[item.slot % vertexIndices.length];
      const a = (Math.PI / 180) * (30 + 60 * k);
      const vx = cx + radius * Math.cos(a);
      const vy = cy + radius * Math.sin(a);
      const cName = item.color;

      if (polyRender?.drawComponent && cName) {
        polyRender.drawComponent(ctx, vx, vy, miniR, cName, effTime, false, false, 1.0, (item.slot % 4) * 0.25, 0);
      } else {
        const hex = global.MaterialsData?.COLOR_MAP?.[cName]?.hex || polyRender?.colors?.[cName] || cName || '#ffffff';
        ctx.beginPath();
        ctx.arc(vx, vy, Math.max(3.0, radius * 0.14), 0, Math.PI * 2);
        ctx.fillStyle = hex;
        ctx.fill();
      }
    });
    ctx.restore();
  };

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Board_Cursor_Renderer', global.BoardCursorRenderer);
})(typeof window !== 'undefined' ? window : this);
