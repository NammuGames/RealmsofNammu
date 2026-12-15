/**
 * @fileoverview cells/ui_stem/Hex_Frame_Renderer.js - Prismatic Hex Geometry, Bezel Renderer & Stamp Atlas
 * @description Consolidated Hub UI stem cell combining:
 *   1. HexFrameGeometry (3D parameterized pointy/flat hex vertices, paths, hit-testing, AABB)
 *   2. HexBezelRenderer (glassmorphic fills, sharp-edged inner/outer concentric highlights)
 *   3. HexFrameAtlas    (pre-baked offscreen tile & button bezel bitmap stamp cache)
 */

(function(global) {
  'use strict';

  // ==========================================================================
  // 1. HEX FRAME GEOMETRY (Vertices, Paths, Ray-Cast Hit Test & AABB)
  // ==========================================================================
  class HexFrameGeometryClass {
    constructor() {}

    /**
     * Calculates the 6 local polygon vertices centered at (0, 0).
     * @param {number} wBase - Width of central rectangular foundation.
     * @param {number} hBase - Height of central rectangular foundation.
     * @param {number} apex - Apex extrusion (height for pointy-top, width for flat-top).
     * @param {string} orientation - 'pointy' (vertical apex) | 'flat' (horizontal apex).
     * @returns {Array<{x: number, y: number}>} Array of 6 polygon vertices.
     */
    getVertices(wBase, hBase, apex = 0, orientation = 'pointy') {
      const hw = Math.max(0, wBase) * 0.5;
      const hh = Math.max(0, hBase) * 0.5;
      const ap = Math.max(0, apex);

      if (orientation === 'flat') {
        // Flat-Top Prismatic Hex (Horizontal Apex Caps)
        return [
          { x: -hw,       y: -hh }, // V0: Top-Left
          { x:  hw,       y: -hh }, // V1: Top-Right
          { x:  hw + ap,  y:   0 }, // V2: Right Apex
          { x:  hw,       y:  hh }, // V3: Bottom-Right
          { x: -hw,       y:  hh }, // V4: Bottom-Left
          { x: -(hw + ap),y:   0 }  // V5: Left Apex
        ];
      } else {
        // Pointy-Top Prismatic Hex (Vertical Apex Caps)
        return [
          { x:   0, y: -(hh + ap) }, // V0: Top Apex
          { x:  hw, y: -hh },        // V1: Top-Right
          { x:  hw, y:  hh },        // V2: Bottom-Right
          { x:   0, y:  hh + ap },   // V3: Bottom Apex
          { x: -hw, y:  hh },        // V4: Bottom-Left
          { x: -hw, y: -hh }         // V5: Top-Left
        ];
      }
    }

    /**
     * Constructs a closed Canvas 2D path from an array of vertices.
     */
    buildPath(ctx, vertices) {
      if (!ctx || !vertices || vertices.length === 0) return;
      ctx.beginPath();
      ctx.moveTo(vertices[0].x, vertices[0].y);
      for (let i = 1; i < vertices.length; i++) {
        ctx.lineTo(vertices[i].x, vertices[i].y);
      }
      ctx.closePath();
    }

    /**
     * Pixel-perfect point-in-polygon ray-casting test.
     * @param {number} px - Query point X in local coordinate space.
     * @param {number} py - Query point Y in local coordinate space.
     * @param {Array<{x: number, y: number}>} vertices - Array of local vertices.
     * @returns {boolean} True if point lies inside the hex frame.
     */
    containsPoint(px, py, vertices) {
      if (!vertices || vertices.length < 3) return false;
      let inside = false;
      for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
        const xi = vertices[i].x, yi = vertices[i].y;
        const xj = vertices[j].x, yj = vertices[j].y;
        const intersect = ((yi > py) !== (yj > py)) &&
                          (px < (xj - xi) * (py - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
      }
      return inside;
    }

    /**
     * Computes the axis-aligned bounding box for an array of vertices.
     */
    getBoundingBox(vertices) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < vertices.length; i++) {
        const v = vertices[i];
        if (v.x < minX) minX = v.x;
        if (v.x > maxX) maxX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
      }
      return {
        minX, maxX, minY, maxY,
        width: maxX - minX,
        height: maxY - minY
      };
    }

    /**
     * Helper to compute parameters for a standard regular hexagon from radius R.
     */
    createRegular(radius, orientation = 'pointy') {
      if (orientation === 'flat') {
        return {
          wBase: radius,
          hBase: radius * Math.sqrt(3),
          apex: radius * 0.5,
          orientation: 'flat'
        };
      } else {
        return {
          wBase: radius * Math.sqrt(3),
          hBase: radius,
          apex: radius * 0.5,
          orientation: 'pointy'
        };
      }
    }
  }

  const geomInstance = new HexFrameGeometryClass();
  global.HexFrameGeometry = geomInstance;
  if (global.ROLL_CALL && typeof global.ROLL_CALL.set === 'function') {
    global.ROLL_CALL.set('Hex_Frame_Geometry', geomInstance);
  }

  // ==========================================================================
  // 2. HEX BEZEL RENDERER (Background Fills & Concentric Inner/Outer Halos)
  // ==========================================================================
  function toSolidRgb(col, fallback = '#0f172a') {
    if (!col || typeof col !== 'string') return fallback;
    const trimmed = col.trim();
    if (trimmed.startsWith('#')) return trimmed;
    if (trimmed.startsWith('rgba') || trimmed.startsWith('rgb')) {
      const match = trimmed.match(/\d+/g);
      if (match && match.length >= 3) {
        return `rgb(${match[0]}, ${match[1]}, ${match[2]})`;
      }
    }
    return trimmed;
  }

  class HexBezelRendererClass {
    constructor() {}

    /**
     * Renders the complete background and bezel highlight stack for a HexFrame.
     * @param {CanvasRenderingContext2D} ctx - Target 2D canvas context.
     * @param {Array<{x: number, y: number}>} vertices - Array of local polygon vertices.
     * @param {Object} style - Visual styling configuration.
     */
    renderFrameBezel(ctx, vertices, style = {}) {
      this.renderFrameBackground(ctx, vertices, style);
      this.renderFrameBorders(ctx, vertices, style);
    }

    /**
     * Renders outer bloom and background fill (base layer under contents).
     */
    renderFrameBackground(ctx, vertices, style = {}) {
      if (!ctx || !vertices || vertices.length < 3) return;

      const geom = global.HexFrameGeometry;
      if (!geom) return;

      const bgColor = style.bgColor || '#0f172a';
      const bgOpacity = style.bgOpacity !== undefined ? style.bgOpacity : 0.45;
      const outer = style.outerHighlight || {};

      ctx.save();
      const baseAlpha = (ctx.globalAlpha !== undefined) ? ctx.globalAlpha : 1.0;
      if (baseAlpha <= 0.0001) { ctx.restore(); return; }

      // 1. OUTER HIGHLIGHT PASS (Outward Bloom Snapped Adjacently to Frame)
      if (outer.enabled) {
        ctx.save();
        const oColor = outer.color || '#c084fc';
        const oBlur = outer.blur !== undefined ? outer.blur : (outer.spread !== undefined ? outer.spread : (outer.reach !== undefined ? outer.reach : 16));
        const oIntensity = outer.intensity !== undefined ? outer.intensity : 0.8;
        const oSteps = Math.max(1, Math.round(outer.steps || 3));

        // Inverted Outer-Only Clip Mask (evenodd rule: masks out the polygon interior)
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let i = 0; i < vertices.length; i++) {
          const v = vertices[i];
          if (v.x < minX) minX = v.x;
          if (v.x > maxX) maxX = v.x;
          if (v.y < minY) minY = v.y;
          if (v.y > maxY) maxY = v.y;
        }
        const reach = Math.max(oBlur, 1.0);
        const pad = reach * 2.0 + 80;
        ctx.beginPath();
        ctx.rect(minX - pad, minY - pad, (maxX - minX) + pad * 2, (maxY - minY) + pad * 2);
        ctx.moveTo(vertices[0].x, vertices[0].y);
        for (let i = 1; i < vertices.length; i++) {
          ctx.lineTo(vertices[i].x, vertices[i].y);
        }
        ctx.closePath();
        ctx.clip('evenodd');

        // Multi-Step Concentric Halos (Equal divisions of total outer reach, matching inner border)
        ctx.strokeStyle = oColor;
        const topAlpha = Math.min(1.0, oIntensity * 1.0);
        const lowAlpha = Math.min(1.0, oIntensity * 0.25);
        geom.buildPath(ctx, vertices);
        for (let s = oSteps; s >= 1; s--) {
          const stepRatio = s / oSteps;
          ctx.lineWidth = reach * stepRatio * 2.0; // Half clipped inside polygon
          const alphaRatio = oSteps > 1 ? (s - 1) / (oSteps - 1) : 1.0;
          ctx.globalAlpha = baseAlpha * (topAlpha + alphaRatio * (lowAlpha - topAlpha));
          ctx.stroke();
        }

        ctx.restore(); // Restore outer clip
      }

      // 2. BACKGROUND FILL PASS (Full 0% to 100% Opacity Scaling)
      if (bgOpacity > 0.001) {
        ctx.save();
        geom.buildPath(ctx, vertices);
        ctx.globalAlpha = baseAlpha * Math.min(1.0, Math.max(0.0, bgOpacity));
        ctx.fillStyle = toSolidRgb(bgColor, '#0f172a');
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
    }

    /**
     * Renders inner highlight and perimeter stroke (top layer over contents).
     */
    renderFrameBorders(ctx, vertices, style = {}) {
      if (!ctx || !vertices || vertices.length < 3) return;

      const geom = global.HexFrameGeometry;
      if (!geom) return;

      const inner = style.innerHighlight || {};
      const outer = style.outerHighlight || {};

      ctx.save();
      const baseAlpha = (ctx.globalAlpha !== undefined) ? ctx.globalAlpha : 1.0;
      if (baseAlpha <= 0.0001) { ctx.restore(); return; }

      // 3. INNER HIGHLIGHT PASS (Inward Glow with Sharp Outer Boundary)
      if (inner.enabled) {
        ctx.save();
        // Clip strictly to the frame polygon interior
        geom.buildPath(ctx, vertices);
        ctx.clip();

        const iColor = inner.color || '#38bdf8';
        const zoom = inner.zoom !== undefined ? inner.zoom : (inner.scale !== undefined ? inner.scale : 1.0);
        const steps = Math.max(1, Math.round(inner.steps || 3));

        if (inner.stepThickness !== undefined) {
          // Option A: Width added per step, locked to grid zoom; layer 1 is perimeter border
          const stepW = inner.stepThickness * zoom;
          const borderOp = inner.borderOpacity !== undefined ? inner.borderOpacity : (inner.intensity || 0.50);
          const stepDec = inner.stepDecrement !== undefined ? inner.stepDecrement : 0.10;
          ctx.strokeStyle = iColor;
          geom.buildPath(ctx, vertices);
          for (let s = steps; s >= 1; s--) {
            ctx.lineWidth = s * stepW * 2.0; // Half clipped inside polygon
            ctx.globalAlpha = baseAlpha * Math.max(0, borderOp - (s - 1) * stepDec);
            ctx.stroke();
          }
        } else {
          // Inward glow spread (3 diffusion passes)
          const fade = (inner.fade !== undefined ? inner.fade : (inner.lowestWidth !== undefined ? inner.lowestWidth : (inner.spread !== undefined ? inner.spread : 14))) * zoom;
          if (fade > 0.001) {
            ctx.strokeStyle = iColor;
            const topAlpha = inner.topOpacity !== undefined ? inner.topOpacity : (inner.sharpOpacity !== undefined ? inner.sharpOpacity : (inner.intensity || 0.65));
            const lowAlpha = inner.lowestOpacity !== undefined ? inner.lowestOpacity : (topAlpha * 0.25);
            geom.buildPath(ctx, vertices);
            for (let s = steps; s >= 1; s--) {
              const stepRatio = s / steps;
              ctx.lineWidth = fade * stepRatio * 2.0;
              const alphaRatio = steps > 1 ? (s - 1) / (steps - 1) : 1.0;
              ctx.globalAlpha = baseAlpha * (topAlpha + alphaRatio * (lowAlpha - topAlpha));
              ctx.stroke();
            }
          }
        }

        ctx.restore(); // Restore clip
      }

      // Base Perimeter Stroke (Fallback / Core Definition)
      if (!inner.enabled && !outer.enabled && style.strokeColor) {
        ctx.save();
        geom.buildPath(ctx, vertices);
        ctx.strokeStyle = style.strokeColor;
        ctx.globalAlpha = baseAlpha * (style.strokeOpacity !== undefined ? style.strokeOpacity : 0.8);
        ctx.lineWidth = style.lineWidth || 1.5;
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }
  }

  const bezelInstance = new HexBezelRendererClass();
  global.HexBezelRenderer = bezelInstance;
  if (global.ROLL_CALL && typeof global.ROLL_CALL.set === 'function') {
    global.ROLL_CALL.set('Hex_Bezel_Renderer', bezelInstance);
  }

  // ==========================================================================
  // 3. HEX FRAME ATLAS (Pre-Baked Offscreen Board Tile & Button Stamps)
  // ==========================================================================
  class HexFrameAtlasClass {
    constructor() {
      this.geom = null;
      this.bezelRenderer = null;
      this.tileStamps = {};     // 'normal', 'spine', 'active' -> { canvas, halfW, halfH }
      this.buttonStamps = {};   // `${colorKey}_idle`, `${colorKey}_hover` -> { canvas, halfW, halfH }
      this.tileRadius = 24;
      this.btnParams = { wBase: 124, hBase: 124, apex: 38, orientation: 'flat' };
      this.dirty = true;
      this.enabled = true;

      this.COLOR_MAP = {
        red:     { prim: '#ec0e0e', edge: '#fca5a5' },
        blue:    { prim: '#0040ff', edge: '#93c5fd' },
        yellow:  { prim: '#ffdd57', edge: '#fef08a' },
        purple:  { prim: '#5900b3', edge: '#d8b4fe' },
        orange:  { prim: '#ff7614', edge: '#fdba74' },
        green:   { prim: '#008a02', edge: '#86efac' },
        cyan:    { prim: '#38bdf8', edge: '#e0f2fe' },
        white:   { prim: '#ffffff', edge: '#ffffff' }
      };
    }

    init(geom, bezelRenderer) {
      this.geom = geom || global.HexFrameGeometry;
      this.bezelRenderer = bezelRenderer || global.HexBezelRenderer;
      this.bakeAll();
      return this;
    }

    invalidate() {
      this.dirty = true;
    }

    bakeTileStamps(radius = 24) {
      if (!this.geom || !this.bezelRenderer) return;
      this.tileRadius = radius;

      const wBase = radius * Math.sqrt(3);
      const hBase = radius;
      const apex = radius * 0.5;
      const vertices = this.geom.getVertices(wBase, hBase, apex, 'pointy');

      const cw = 64;
      const ch = 64;
      const halfW = cw * 0.5;
      const halfH = ch * 0.5;

      const styles = {
        normal: {
          bgColor: 'rgba(15, 23, 42, 0.62)',
          bgOpacity: 0.62,
          outerHighlight: { enabled: true, color: 'rgba(56, 189, 248, 0.35)', sharpEdgeColor: '#38bdf8', blur: 6, intensity: 0.45, lineWidth: 1.1 },
          innerHighlight: { enabled: true, color: '#38bdf8', sharpEdgeColor: '#7dd3fc', spread: 5, intensity: 0.40, lineWidth: 1.0 }
        },
        active: {
          bgColor: 'rgba(20, 30, 55, 0.80)',
          bgOpacity: 0.80,
          outerHighlight: { enabled: true, color: '#38bdf8', sharpEdgeColor: '#ffffff', blur: 12, intensity: 0.80, lineWidth: 1.6 },
          innerHighlight: { enabled: true, color: '#38bdf8', sharpEdgeColor: '#ffffff', spread: 8, intensity: 0.75, lineWidth: 1.4 }
        }
      };

      for (const key of ['normal', 'active']) {
        let entry = this.tileStamps[key];
        if (!entry) {
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          entry = { canvas, halfW, halfH };
          this.tileStamps[key] = entry;
        }
        const ctx = entry.canvas.getContext('2d');
        ctx.clearRect(0, 0, cw, ch);
        ctx.save();
        ctx.translate(halfW, halfH);
        this.bezelRenderer.renderFrameBezel(ctx, vertices, styles[key]);
        ctx.restore();
      }
    }

    bakeButtonStamps(wBase = 124, hBase = 124, apex = 38) {
      if (!this.geom || !this.bezelRenderer) return;
      this.btnParams = { wBase, hBase, apex, orientation: 'flat' };

      const vertices = this.geom.getVertices(wBase, hBase, apex, 'flat');
      const pad = 24;
      const cw = Math.max(1, Math.ceil((wBase * 0.5 + apex + pad) * 2));
      const ch = Math.max(1, Math.ceil((hBase * 0.5 + pad) * 2));
      const halfW = cw * 0.5;
      const halfH = ch * 0.5;

      for (const colorKey in this.COLOR_MAP) {
        const pal = this.COLOR_MAP[colorKey];
        const states = [
          {
            name: 'idle',
            style: {
              bgColor: 'rgba(15, 23, 42, 0.72)',
              bgOpacity: 0.72,
              innerHighlight: { enabled: true, color: pal.prim, sharpEdgeColor: pal.edge, spread: 10, intensity: 0.55 },
              outerHighlight: { enabled: true, color: pal.prim, sharpEdgeColor: pal.prim, blur: 12, intensity: 0.40 }
            }
          },
          {
            name: 'hover',
            style: {
              bgColor: 'rgba(24, 32, 58, 0.88)',
              bgOpacity: 0.88,
              innerHighlight: { enabled: true, color: pal.prim, sharpEdgeColor: '#ffffff', spread: 14, intensity: 0.80 },
              outerHighlight: { enabled: true, color: pal.prim, sharpEdgeColor: pal.edge, blur: 18, intensity: 0.75 }
            }
          }
        ];

        for (const st of states) {
          const cacheKey = `${colorKey}_${st.name}`;
          let entry = this.buttonStamps[cacheKey];
          if (!entry || entry.canvas.width !== cw || entry.canvas.height !== ch) {
            const canvas = document.createElement('canvas');
            canvas.width = cw;
            canvas.height = ch;
            entry = { canvas, halfW, halfH };
            this.buttonStamps[cacheKey] = entry;
          }
          const ctx = entry.canvas.getContext('2d');
          ctx.clearRect(0, 0, cw, ch);
          ctx.save();
          ctx.translate(halfW, halfH);
          this.bezelRenderer.renderFrameBezel(ctx, vertices, st.style);
          ctx.restore();
        }
      }
    }

    bakeAll() {
      this.bakeTileStamps(this.tileRadius);
      this.bakeButtonStamps(this.btnParams.wBase, this.btnParams.hBase, this.btnParams.apex);
      this.dirty = false;
    }

    getTileStamp(type = 'normal') {
      if (this.dirty) this.bakeAll();
      return this.tileStamps[type] || this.tileStamps.normal || null;
    }

    getButtonStamp(colorKey = 'cyan', isHovered = false) {
      if (this.dirty) this.bakeAll();
      const stateKey = isHovered ? 'hover' : 'idle';
      const key = `${colorKey}_${stateKey}`;
      return this.buttonStamps[key] || this.buttonStamps[`cyan_${stateKey}`] || null;
    }

    getVramAllocMB() {
      let totalBytes = 0;
      for (const k in this.tileStamps) {
        const c = this.tileStamps[k]?.canvas;
        if (c) totalBytes += c.width * c.height * 4;
      }
      for (const k in this.buttonStamps) {
        const c = this.buttonStamps[k]?.canvas;
        if (c) totalBytes += c.width * c.height * 4;
      }
      return totalBytes / (1024 * 1024);
    }
  }

  const atlasInstance = new HexFrameAtlasClass();
  global.HexFrameAtlas = atlasInstance;
  if (global.ROLL_CALL && typeof global.ROLL_CALL.set === 'function') {
    global.ROLL_CALL.set('Hex_Frame_Atlas', atlasInstance);
  }
})(typeof window !== 'undefined' ? window : this);
