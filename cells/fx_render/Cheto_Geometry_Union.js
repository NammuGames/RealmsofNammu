/**
 * @fileoverview cells/cheto/Cheto_Geometry_Union.js - 2D Shape Primitives & Boolean Polygon Union
 * @description Generates Cheto base player-shapes, internal symbol primitives (triangle with slant,
 * square, rhombus, circle, locked corner cutoff, regular-ratio lock), and computes exact planar
 * boolean union contours so overlapping symbol shapes fuse into a single seamless border.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const EPS = 1e-6;
  const CIRCLE_SEGMENTS = 48;
  const BASE_CIRCLE_SEGMENTS = 64;

  function signedArea(pts) {
    let a = 0;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      a += p.x * q.y - q.x * p.y;
    }
    return a * 0.5;
  }

  // Canonical positive signed area in screen space (+y down => clockwise, interior on right of edge)
  function ensurePositiveArea(pts) {
    if (!pts || pts.length < 3) return [];
    const clean = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = clean[clean.length - 1];
      if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-4) {
        clean.push({ x: p.x, y: p.y });
      }
    }
    if (clean.length > 2) {
      const first = clean[0], last = clean[clean.length - 1];
      if (Math.hypot(first.x - last.x, first.y - last.y) <= 1e-4) clean.pop();
    }
    if (clean.length < 3) return [];
    if (signedArea(clean) < 0) clean.reverse();
    return clean;
  }

  function applyCornerCutoff(pts, cutRatio) {
    const c = Math.max(0, Math.min(0.45, Number(cutRatio) || 0));
    if (c <= 0.0005 || !pts || pts.length < 3) return pts;

    let minEdge = Infinity;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > 1e-5 && d < minEdge) minEdge = d;
    }
    if (!Number.isFinite(minEdge) || minEdge <= 1e-4) return pts;

    // Locked uniform cutoff across every corner of the shape
    const cutDist = c * minEdge;
    const out = [];
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];

      const v1x = prev.x - curr.x, v1y = prev.y - curr.y;
      const l1 = Math.hypot(v1x, v1y) || 1;
      const v2x = next.x - curr.x, v2y = next.y - curr.y;
      const l2 = Math.hypot(v2x, v2y) || 1;

      const d1 = Math.min(cutDist, l1 * 0.45);
      const d2 = Math.min(cutDist, l2 * 0.45);

      out.push({ x: curr.x + (v1x / l1) * d1, y: curr.y + (v1y / l1) * d1 });
      out.push({ x: curr.x + (v2x / l2) * d2, y: curr.y + (v2y / l2) * d2 });
    }
    return ensurePositiveArea(out);
  }

  function pointInPolygon(px, py, poly) {
    let inside = false;
    const n = poly.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = poly[i].x, yi = poly[i].y;
      const xj = poly[j].x, yj = poly[j].y;
      const intersect = ((yi > py) !== (yj > py)) &&
        (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function polyBBox(pts) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  }

  function bboxOverlap(a, b, pad = 1e-3) {
    return !(a.maxX + pad < b.minX || b.maxX + pad < a.minX ||
             a.maxY + pad < b.minY || b.maxY + pad < a.minY);
  }

  function pointOnSegmentSameDir(mx, my, dx, dy, segLen, a, b) {
    const ex = b.x - a.x, ey = b.y - a.y;
    const elen = Math.hypot(ex, ey);
    if (elen < 1e-5) return false;
    // Must run in the same direction (dot > 0) and be collinear
    const dot = (dx * ex + dy * ey) / (segLen * elen);
    if (dot < 0.999) return false;
    const cross = Math.abs((mx - a.x) * ey - (my - a.y) * ex) / elen;
    if (cross > 0.02) return false;
    const proj = ((mx - a.x) * ex + (my - a.y) * ey) / (elen * elen);
    return proj >= -1e-4 && proj <= 1 + 1e-4;
  }

  function simplifyLoop(pts) {
    if (!pts || pts.length < 3) return [];
    const out = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const ax = curr.x - prev.x, ay = curr.y - prev.y;
      const bx = next.x - curr.x, by = next.y - curr.y;
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (la < 1e-4 || lb < 1e-4) continue;
      const cross = Math.abs(ax * by - ay * bx) / (la * lb);
      const dot = (ax * bx + ay * by) / (la * lb);
      if (cross < 1e-3 && dot > 0) continue; // Redundant collinear vertex
      out.push(curr);
    }
    return out.length >= 3 ? out : pts;
  }

  class ChetoGeometryUnionClass {
    /**
     * Builds one of the 6 base player-shapes: triangle, square, pentagon, hexagon, octogram, circle.
     * Legacy 'octagon' automatically maps to 'octogram' (8-pointed {8/3} triangle-spike star).
     */
    buildBasePolygon(shapeKey, orientation = 'pointy', radius = 80, cx = 0, cy = 0, innerRatio = null) {
      const key = (shapeKey === 'octagon') ? 'octogram' : shapeKey;
      if (key === 'octogram') {
        const points = 8;
        const total = points * 2;
        const ratio = Math.max(
          0.20,
          Math.min(0.92, Number(innerRatio ?? global.ChetoData?.config?.octogramInnerRatio ?? 0.45) || 0.45)
        );
        const startAngle = (orientation === 'flat')
          ? (-Math.PI * 0.5 + Math.PI / points)
          : (-Math.PI * 0.5);
        const pts = [];
        for (let i = 0; i < total; i++) {
          const a = startAngle + (i * Math.PI) / points;
          const r = (i % 2 === 0) ? radius : (radius * ratio);
          pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
        }
        return ensurePositiveArea(pts);
      }

      const sidesMap = { triangle: 3, square: 4, pentagon: 5, hexagon: 6, circle: BASE_CIRCLE_SEGMENTS };
      const n = sidesMap[key] || 6;
      const isCircle = key === 'circle';
      const startAngle = (!isCircle && orientation === 'flat')
        ? (-Math.PI * 0.5 + Math.PI / n)
        : (-Math.PI * 0.5);

      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = startAngle + (i * Math.PI * 2) / n;
        pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
      }
      return ensurePositiveArea(pts);
    }

    /**
     * Builds a single internal symbol primitive polygon.
     * @param {Object} shape - Shape recipe from ChetoData
     * @param {number} originX
     * @param {number} originY
     * @param {number} emblemRadius - Pixel radius of the shared emblem circle
     * @param {number} [mirrorSign=1] - +1 for normal/right, -1 for mirrored left
     */
    buildPrimitivePolygon(shape, originX, originY, emblemRadius, mirrorSign = 1) {
      if (!shape) return [];
      const w = Math.max(0.02, Number(shape.w) || 0.4) * emblemRadius;
      const rawH = shape.reg
        ? (shape.type === 'triangle' ? (Number(shape.w) || 0.4) * Math.sqrt(3) * 0.5 : (Number(shape.w) || 0.4))
        : (Number(shape.h) || 0.4);
      const h = Math.max(0.02, rawH) * emblemRadius;

      const cx = originX + (shape.mirrored ? (Number(shape.z) || 0) * emblemRadius * mirrorSign : 0);
      const cy = originY + (Number(shape.y) || 0) * emblemRadius;

      let pts = [];
      if (shape.type === 'triangle') {
        const slant = Math.max(-3, Math.min(3, Number(shape.slant) || 0)) * mirrorSign;
        pts = [
          { x: cx + slant * (w * 0.5), y: cy - h * 0.5 },
          { x: cx + w * 0.5,           y: cy + h * 0.5 },
          { x: cx - w * 0.5,           y: cy + h * 0.5 }
        ];
        pts = applyCornerCutoff(ensurePositiveArea(pts), shape.cut || 0);
      } else if (shape.type === 'square') {
        const hw = w * 0.5, hh = h * 0.5;
        pts = [
          { x: cx - hw, y: cy - hh },
          { x: cx + hw, y: cy - hh },
          { x: cx + hw, y: cy + hh },
          { x: cx - hw, y: cy + hh }
        ];
        pts = applyCornerCutoff(ensurePositiveArea(pts), shape.cut || 0);
      } else if (shape.type === 'rhombus') {
        const hw = w * 0.5, hh = h * 0.5;
        pts = [
          { x: cx,      y: cy - hh },
          { x: cx + hw, y: cy },
          { x: cx,      y: cy + hh },
          { x: cx - hw, y: cy }
        ];
        pts = applyCornerCutoff(ensurePositiveArea(pts), shape.cut || 0);
      } else if (shape.type === 'circle') {
        const rx = w * 0.5, ry = h * 0.5;
        for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
          const a = -Math.PI * 0.5 + (i * Math.PI * 2) / CIRCLE_SEGMENTS;
          pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
        }
        pts = ensurePositiveArea(pts);
      }
      return pts;
    }

    /**
     * Expands all shapes of a Cheto piece (duplicating mirrored shapes symmetrically),
     * optionally appending the piece's Bard-mode mirrored circles.
     */
    buildPiecePolygons(piece, originX, originY, emblemRadius, bardMode = false) {
      if (!piece || !Array.isArray(piece.shapes)) return [];
      const polys = [];
      const appendShape = (s) => {
        if (!s) return;
        if (s.mirrored) {
          const left = this.buildPrimitivePolygon(s, originX, originY, emblemRadius, -1);
          const right = this.buildPrimitivePolygon(s, originX, originY, emblemRadius, 1);
          if (left.length >= 3) polys.push(left);
          if (right.length >= 3) polys.push(right);
        } else {
          const poly = this.buildPrimitivePolygon(s, originX, originY, emblemRadius, 1);
          if (poly.length >= 3) polys.push(poly);
        }
      };

      for (let i = 0; i < piece.shapes.length; i++) {
        appendShape(piece.shapes[i]);
      }
      if (bardMode && piece.bardShape) {
        appendShape(piece.bardShape);
      }
      return polys;
    }

    /**
     * Exact planar-arrangement boolean union of simple positive-area polygons.
     * Returns an array of closed contour loops (outer loops positive area, holes negative area).
     */
    unitePolygons(rawPolys) {
      const polys = (rawPolys || []).map(ensurePositiveArea).filter(p => p.length >= 3);
      if (polys.length === 0) return [];
      if (polys.length === 1) return [polys[0]];

      const bboxes = polys.map(polyBBox);
      const keptEdges = [];

      // 1. Split every polygon edge at all pairwise intersections with other polygons
      for (let pi = 0; pi < polys.length; pi++) {
        const polyA = polys[pi];
        const nA = polyA.length;

        for (let ei = 0; ei < nA; ei++) {
          const a1 = polyA[ei];
          const a2 = polyA[(ei + 1) % nA];
          const adx = a2.x - a1.x, ady = a2.y - a1.y;
          const aLen = Math.hypot(adx, ady);
          if (aLen < 1e-4) continue;

          const eBox = {
            minX: Math.min(a1.x, a2.x), maxX: Math.max(a1.x, a2.x),
            minY: Math.min(a1.y, a2.y), maxY: Math.max(a1.y, a2.y)
          };

          const splits = [0, 1];

          for (let pj = 0; pj < polys.length; pj++) {
            if (pj === pi || !bboxOverlap(eBox, bboxes[pj], 0.05)) continue;
            const polyB = polys[pj];
            const nB = polyB.length;

            for (let ej = 0; ej < nB; ej++) {
              const b1 = polyB[ej];
              const b2 = polyB[(ej + 1) % nB];
              const bdx = b2.x - b1.x, bdy = b2.y - b1.y;
              const denom = adx * bdy - ady * bdx;

              if (Math.abs(denom) > 1e-9) {
                const qpx = b1.x - a1.x, qpy = b1.y - a1.y;
                const t = (qpx * bdy - qpy * bdx) / denom;
                const u = (qpx * ady - qpy * adx) / denom;
                if (t > EPS && t < 1 - EPS && u >= -1e-5 && u <= 1 + 1e-5) {
                  splits.push(t);
                }
              } else {
                // Parallel/collinear: project b1 and b2 onto a1->a2
                const dist = Math.abs((b1.x - a1.x) * ady - (b1.y - a1.y) * adx) / aLen;
                if (dist <= 0.02) {
                  const lenSq = aLen * aLen;
                  const t1 = ((b1.x - a1.x) * adx + (b1.y - a1.y) * ady) / lenSq;
                  const t2 = ((b2.x - a1.x) * adx + (b2.y - a1.y) * ady) / lenSq;
                  if (t1 > EPS && t1 < 1 - EPS) splits.push(t1);
                  if (t2 > EPS && t2 < 1 - EPS) splits.push(t2);
                }
              }
            }
          }

          splits.sort((x, y) => x - y);
          const uniq = [splits[0]];
          for (let k = 1; k < splits.length; k++) {
            if (splits[k] - uniq[uniq.length - 1] > 1e-5) uniq.push(splits[k]);
          }

          // 2. Classify each atomic sub-segment using a tiny outward normal probe
          for (let k = 0; k < uniq.length - 1; k++) {
            const t0 = uniq[k], t1 = uniq[k + 1];
            const p0 = { x: a1.x + adx * t0, y: a1.y + ady * t0 };
            const p1 = { x: a1.x + adx * t1, y: a1.y + ady * t1 };
            const sdx = p1.x - p0.x, sdy = p1.y - p0.y;
            const sLen = Math.hypot(sdx, sdy);
            if (sLen < 1e-3) continue;

            const mx = (p0.x + p1.x) * 0.5;
            const my = (p0.y + p1.y) * 0.5;
            // Exterior normal (left of directed edge in screen coords)
            const probe = Math.min(0.02, sLen * 0.15);
            const outX = mx + (sdy / sLen) * probe;
            const outY = my - (sdx / sLen) * probe;

            let discard = false;
            for (let pj = 0; pj < polys.length; pj++) {
              if (pj === pi) continue;
              const bb = bboxes[pj];
              if (outX < bb.minX - 0.05 || outX > bb.maxX + 0.05 || outY < bb.minY - 0.05 || outY > bb.maxY + 0.05) {
                continue;
              }
              if (pointInPolygon(outX, outY, polys[pj])) {
                discard = true;
                break;
              }
              // Deduplicate identical exterior collinear overlap by keeping lowest polygon index
              if (pj < pi) {
                const polyB = polys[pj];
                for (let ej = 0; ej < polyB.length; ej++) {
                  if (pointOnSegmentSameDir(mx, my, sdx, sdy, sLen, polyB[ej], polyB[(ej + 1) % polyB.length])) {
                    discard = true;
                    break;
                  }
                }
                if (discard) break;
              }
            }

            if (!discard) {
              keptEdges.push({ p0, p1, used: false, ang: Math.atan2(sdy, sdx) });
            }
          }
        }
      }

      // 3. Chain kept directed boundary segments into closed loops
      return this._chainEdges(keptEdges);
    }

    _chainEdges(edges) {
      if (!edges || edges.length === 0) return [];
      const SNAP = 0.05; // px snap tolerance for connecting split vertices
      const loops = [];

      const findNext = (endPt, prevAng) => {
        let bestIdx = -1;
        let bestTurn = Infinity;
        const backAng = prevAng + Math.PI;

        for (let i = 0; i < edges.length; i++) {
          const e = edges[i];
          if (e.used) continue;
          const d = Math.hypot(e.p0.x - endPt.x, e.p0.y - endPt.y);
          if (d > SNAP) continue;

          // Choose tightest exterior-left turn at shared vertices
          let turn = (e.ang - backAng) % (Math.PI * 2);
          if (turn <= 0) turn += Math.PI * 2;
          if (turn < bestTurn) {
            bestTurn = turn;
            bestIdx = i;
          }
        }
        return bestIdx;
      };

      for (let i = 0; i < edges.length; i++) {
        if (edges[i].used) continue;
        const loop = [];
        let cur = edges[i];
        const startPt = cur.p0;
        let guard = 0;

        while (cur && guard++ < edges.length + 4) {
          cur.used = true;
          loop.push(cur.p0);
          if (Math.hypot(cur.p1.x - startPt.x, cur.p1.y - startPt.y) <= SNAP && loop.length >= 2) {
            break;
          }
          const nextIdx = findNext(cur.p1, cur.ang);
          if (nextIdx === -1) break;
          cur = edges[nextIdx];
        }

        const clean = simplifyLoop(loop);
        if (clean.length >= 3 && Math.abs(signedArea(clean)) > 0.05) {
          loops.push(clean);
        }
      }

      return loops;
    }

    /**
     * Traces an array of polygon loops onto a Canvas 2D context.
     */
    traceLoops(ctx, loops) {
      ctx.beginPath();
      for (let l = 0; l < loops.length; l++) {
        const pts = loops[l];
        if (!pts || pts.length < 3) continue;
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.closePath();
      }
    }
  }

  const instance = new ChetoGeometryUnionClass();
  global.ChetoGeometryUnionClass = ChetoGeometryUnionClass;
  global.ChetoGeometryUnion = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Cheto_Geometry_Union', instance);
})(typeof window !== 'undefined' ? window : this);
