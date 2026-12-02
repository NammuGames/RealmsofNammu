/**
 * @fileoverview cells/cheto/Cheto_Renderer.js - Tile-Ratio CheTo & Board Tile Reference Renderer
 * @description Renders:
 *   1) Standard pointy-top board tile reference hexagons matching Board_Renderer / Nyx_Renderer.
 *   2) Fused Base Player-Shape + Emblem Circle cutout (Base steps go inward, Emblem Circle steps
 *      go outward, Emblem center is 100% transparent, Base fill is cut out by Emblem Circle).
 *   3) Fused Single-Border Internal Symbol (overlapping primitives united into one seamless outline
 *      with unified fill opacity and 100% first-step inward alpha steps).
 * Reusable by both Cheto_Studio_Canvas (enlarged) and the upcoming Chess variant (board scale).
 * Adheres strictly to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  class ChetoRendererClass {
    constructor() {}

    /**
     * Renders a reference board tile hexagon (pointy-top) matching standard board tile styling.
     */
    renderBoardTileReference(ctx, x, y, tileRadius) {
      if (!ctx || tileRadius <= 0) return;
      const geom = global.HexFrameGeometry;
      const bezel = global.HexBezelRenderer;
      const cState = global.COSMOS_STATE || {};

      const wBase = tileRadius * Math.sqrt(3);
      const hBase = tileRadius;
      const apex = tileRadius * 0.5;
      const zoomScale = tileRadius / 36;

      const tBgOp = cState.tileBgOpacity ?? 0.20;
      const tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const tSteps = cState.tileInnerSteps ?? 3;
      const tStepThick = cState.tileStepThickness ?? 2.0;
      const tStepDec = cState.tileStepDecrement ?? 0.25;
      const borderCol = cState.subBorderColor || cState.boardBorderColor || '#3d6eff';

      ctx.save();
      ctx.translate(x, y);

      if (geom && bezel) {
        const verts = geom.getVertices(wBase, hBase, apex, 'pointy');
        bezel.renderFrameBezel(ctx, verts, {
          bgColor: '#0f172a',
          bgOpacity: tBgOp,
          outerHighlight: { enabled: false },
          innerHighlight: {
            enabled: true,
            color: borderCol,
            steps: tSteps,
            stepThickness: tStepThick,
            borderOpacity: tBorderOp,
            stepDecrement: tStepDec,
            zoom: zoomScale
          }
        });
      } else {
        // Fallback pointy-top hex outline
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = -Math.PI * 0.5 + (i * Math.PI) / 3;
          const vx = Math.cos(a) * tileRadius;
          const vy = Math.sin(a) * tileRadius;
          if (i === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        ctx.fillStyle = `rgba(15, 23, 42, ${tBgOp})`;
        ctx.fill();
        ctx.strokeStyle = borderCol;
        ctx.globalAlpha = tBorderOp;
        ctx.lineWidth = Math.max(1, tStepThick * zoomScale);
        ctx.stroke();
      }

      ctx.restore();
    }

    /**
     * Renders inward stepped hex-frame borders clipped to the path interior.
     * Step 1 is strictly 100% opacity per specification.
     */
    _renderInwardSteps(ctx, buildPathFn, colorHex, steps, stepW, stepDec) {
      const baseAlpha = ctx.globalAlpha ?? 1.0;
      if (baseAlpha <= 0.001) return;

      ctx.save();
      buildPathFn(ctx);
      ctx.clip('evenodd');

      ctx.strokeStyle = colorHex;
      ctx.lineJoin = 'miter';
      ctx.miterLimit = 6;

      for (let s = steps; s >= 1; s--) {
        ctx.lineWidth = s * stepW * 2.0; // Half clipped inside
        const stepAlpha = s === 1 ? 1.0 : Math.max(0.05, 1.0 - (s - 1) * stepDec);
        ctx.globalAlpha = baseAlpha * stepAlpha;
        buildPathFn(ctx);
        ctx.stroke();
      }

      ctx.restore();
    }

    /**
     * Renders outward stepped hex-frame borders clipped strictly outside the circle.
     * Step 1 is strictly 100% opacity per specification.
     */
    _renderOutwardCircleSteps(ctx, radius, colorHex, steps, stepW, stepDec, clipExtent) {
      const baseAlpha = ctx.globalAlpha ?? 1.0;
      if (baseAlpha <= 0.001) return;

      ctx.save();
      ctx.beginPath();
      ctx.rect(-clipExtent, -clipExtent, clipExtent * 2, clipExtent * 2);
      ctx.moveTo(radius, 0);
      ctx.arc(0, 0, radius, 0, Math.PI * 2, false);
      ctx.closePath();
      ctx.clip('evenodd');

      ctx.strokeStyle = colorHex;
      for (let s = steps; s >= 1; s--) {
        ctx.lineWidth = s * stepW * 2.0; // Half clipped outside
        const stepAlpha = s === 1 ? 1.0 : Math.max(0.05, 1.0 - (s - 1) * stepDec);
        ctx.globalAlpha = baseAlpha * stepAlpha;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }

    /**
     * Renders a complete CheTo centered at (x, y), scaled proportionally to tileRadius.
     * - Base player-shape & Emblem circle center are filled solid black (100%).
     * - Base inward steps & Emblem outward steps share the unified CheTo color (step 1 = 100%).
     * - Symbol shapes fill solid 100% in the unified CheTo color with no border steps.
     */
    renderCheto(ctx, x, y, tileRadius, pieceKey, overrideCfg = null) {
      if (!ctx || tileRadius <= 0) return;
      const data = global.ChetoData;
      const geom = global.ChetoGeometryUnion;
      if (!data || !geom) return;

      const cfg = overrideCfg ? Object.assign({}, data.config, overrideCfg) : data.config;
      const piece = data.getPiece(pieceKey);
      if (!piece) return;

      const rawShape = cfg.activeBaseShape || 'hexagon';
      const baseShape = data.normalizeShapeKey ? data.normalizeShapeKey(rawShape) : (rawShape === 'octagon' ? 'octogram' : rawShape);
      const baseOrient = cfg.baseOrientation || 'pointy';
      const baseRatio = (cfg.baseSizes && cfg.baseSizes[baseShape] !== undefined)
        ? cfg.baseSizes[baseShape]
        : 0.84;
      const emblemRatio = cfg.emblemRadius ?? 0.54;

      const baseR = Math.max(4, baseRatio * tileRadius);
      const emblemR = Math.max(3, emblemRatio * tileRadius);
      const steps = Math.max(1, Math.round(cfg.borderSteps ?? 3));
      const stepW = Math.max(0.75, (cfg.borderStepThicknessRatio ?? 0.028) * tileRadius);
      const stepDec = cfg.borderStepDecrement ?? 0.30;

      const isTombstoned = !!(cfg.tombstoned || cfg.tombStone);
      const omitBaseShape = !!cfg.omitBaseShape;
      const symbolHex = cfg.symbolColor ? data.getColorHex(cfg.symbolColor) : data.getColorHex(cfg.chetoColor);
      const frameHex = isTombstoned ? '#b8d1f4' : symbolHex;
      const basePts = omitBaseShape
        ? []
        : geom.buildBasePolygon(baseShape, baseOrient, baseR, 0, 0, cfg.octogramInnerRatio);
      const traceBase = (c) => geom.traceLoops(c, [basePts]);
      const clipExtent = Math.ceil(Math.max(baseR, emblemR) + steps * stepW + 8);

      ctx.save();
      ctx.translate(x, y);

      // 1. Base player-shape solid black fill (100%) + inward colored border steps
      if (!omitBaseShape && basePts.length >= 3) {
        traceBase(ctx);
        ctx.fillStyle = '#000000';
        ctx.fill();
        this._renderInwardSteps(ctx, traceBase, frameHex, steps, stepW, stepDec);
      }

      // 2. Emblem circle solid black fill (100%, cleanly masks any base border inside circle)
      ctx.beginPath();
      ctx.arc(0, 0, emblemR, 0, Math.PI * 2);
      ctx.fillStyle = '#000000';
      ctx.fill();

      // 3. Emblem circle outward colored border steps (step 1 = 100%)
      this._renderOutwardCircleSteps(ctx, emblemR, frameHex, steps, stepW, stepDec, clipExtent);

      // 4. Internal symbol shapes filled solid 100% (retains owner color even when tombstoned)
      const rawPolys = geom.buildPiecePolygons(piece, 0, 0, emblemR, !!cfg.bardMode);
      if (rawPolys.length > 0) {
        geom.traceLoops(ctx, rawPolys);
        ctx.fillStyle = symbolHex;
        ctx.fill('nonzero');
      }

      ctx.restore();
    }
  }

  const instance = new ChetoRendererClass();
  global.ChetoRendererClass = ChetoRendererClass;
  global.ChetoRenderer = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Cheto_Renderer', instance);
})(typeof window !== 'undefined' ? window : this);
