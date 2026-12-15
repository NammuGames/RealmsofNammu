/**
 * @fileoverview cells/core/Hex_Bilateral_Math.js - Shared Duodecimal Bilateral Coordinate Math & Registries
 * @description Core hex coordinate math shared across Sigilverse, Nyx, and Polyeris: physical dimensions,
 * neighbor vectors, axial distance, rotation, Yard/Perch projections, Canvas 2D screen conversions,
 * and concentric CCW Vertex & Tile topology registries.
 */

(function(global) {
  'use strict';

  // Base Duodecimal Physical Dimensions
  const YARD_R = 14;
  const YARD_r = YARD_R * Math.sqrt(3) / 2;
  const YARD_W = 2 * YARD_r;

  const PERCH_INRADIUS = 6.0 * YARD_W;          // ~145.49px
  const PERCH_R = 12.0 * YARD_R;                 // 168px
  const PERCH_STEP_DIST = 2.0 * PERCH_INRADIUS;  // ~290.98px

  // Pure Leftward Tie-Breaker Math (breaks boundary ties Westward with zero vertical drift)
  const TIE_BIAS_Q = -0.0001;
  const TIE_BIAS_R =  0.0001;

  // Bilateral 6-Direction Neighbor Vectors (Point-Up Hex Grid)
  const HEX_NEIGHBORS = [
    [1, -1],  // Pure East (0°)
    [1, 0],   // Top-Right / Northeast (60°)
    [0, 1],   // Top-Left / Northwest (120°)
    [-1, 1],  // Pure West (180°)
    [-1, 0],  // Down-Left / Southwest (240°)
    [0, -1]   // Down-Right / Southeast (300°)
  ];

  const AXIAL_DIRS = [
    { q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 },
    { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 }
  ];

  // 1-Ring Perch Flower: Center Perch (0, 0) + 6 Ring-1 Neighbor Perches (7 Perches Total)
  const PERCH_FLOWER_PERCHES = [
    { q: 0, r: 0, ring: 0, label: 'Center' },
    { q: 1, r: 0, ring: 1, label: 'Northeast' }, { q: 1, r: -1, ring: 1, label: 'East' },
    { q: 0, r: -1, ring: 1, label: 'Southeast' }, { q: -1, r: 0, ring: 1, label: 'Southwest' },
    { q: -1, r: 1, ring: 1, label: 'West' }, { q: 0, r: 1, ring: 1, label: 'Northwest' }
  ];

  function hexDistance(q, r) {
    return ((q >= 0 && r >= 0) || (q <= 0 && r <= 0)) ? (Math.abs(q) + Math.abs(r)) : Math.max(Math.abs(q), Math.abs(r));
  }

  function hexDistanceBetween(q1, r1, q2, r2) {
    return hexDistance(q2 - q1, r2 - r1);
  }

  function rotateCoordsCCW(coords) {
    return coords.map(([q, r]) => [-r, q + r]);
  }

  function rotateCoordsCW(coords) {
    return coords.map(([q, r]) => [q + r, -q]);
  }

  function getNeighbors(q, r) {
    return HEX_NEIGHBORS.map(([dq, dr]) => [q + dq, r + dr]);
  }

  function getFlowerTiles(q, r) {
    return [`${q},${r}`, ...HEX_NEIGHBORS.map(([dq, dr]) => `${q + dq},${r + dr}`)];
  }

  function axialToOffset(q, r, stepDist) {
    const x = stepDist * (q - r) * 0.5;
    const y = -stepDist * (q + r) * (Math.sqrt(3) / 2);
    return { x, y };
  }

  function pixelToAxial(x, y, stepDist) {
    const invDist = 1 / stepDist;
    const sqrt3InvDist = 1 / (Math.sqrt(3) * stepDist);

    const qFrac = (x * invDist) - (y * sqrt3InvDist) + TIE_BIAS_Q;
    const rFrac = -(x * invDist) - (y * sqrt3InvDist) + TIE_BIAS_R;
    const sFrac = -qFrac - rFrac;

    let q = Math.round(qFrac);
    let r = Math.round(rFrac);
    let s = Math.round(sFrac);

    const qDiff = Math.abs(q - qFrac);
    const rDiff = Math.abs(r - rFrac);
    const sDiff = Math.abs(s - sFrac);

    if (qDiff > rDiff && qDiff > sDiff) q = -r - s;
    else if (rDiff > sDiff) r = -q - s;
    return { q, r };
  }

  function quantizeAxial(q, r, factor = 12) {
    const qFrac = (q + TIE_BIAS_Q) / factor;
    const rFrac = (r + TIE_BIAS_R) / factor;
    const sFrac = -qFrac - rFrac;

    let rq = Math.round(qFrac);
    let rr = Math.round(rFrac);
    let rs = Math.round(sFrac);

    const qDiff = Math.abs(rq - qFrac);
    const rDiff = Math.abs(rr - rFrac);
    const sDiff = Math.abs(rs - sFrac);

    if (qDiff > rDiff && qDiff > sDiff) rq = -rr - rs;
    else if (rDiff > sDiff) rr = -rq - rs;
    return { q: rq, r: rr };
  }

  function yardToPerch(yq, yr) {
    return quantizeAxial(yq, yr, 12);
  }

  function isInsidePerchFlower(pq, pr) {
    return (pq === 0 && pr === 0) || (hexDistance(pq, pr) === 1);
  }

  const PERCH_YARD_OFFSETS = [];
  for (let dq = -12; dq <= 12; dq++) {
    for (let dr = -12; dr <= 12; dr++) {
      const p = yardToPerch(dq, dr);
      if (p.q === 0 && p.r === 0) PERCH_YARD_OFFSETS.push({ dq, dr });
    }
  }

  function hexToScreen(q, r, originX, originY, hexRadius) {
    const stepDist = hexRadius * Math.sqrt(3);
    const x = originX + stepDist * (q - r) * 0.5;
    const y = originY - stepDist * (q + r) * (Math.sqrt(3) / 2);
    return { x, y };
  }

  function screenToHex(px, py, originX, originY, hexRadius, clampMaxRadius = null) {
    const stepDist = hexRadius * Math.sqrt(3);
    const relX = px - originX;
    const relY = py - originY;

    const u = relX / (stepDist * 0.5);
    const v = -relY / (stepDist * (Math.sqrt(3) / 2));

    const floatQ = (v + u) * 0.5;
    const floatR = (v - u) * 0.5;

    const q = Math.round(floatQ + TIE_BIAS_Q);
    const r = Math.round(floatR + TIE_BIAS_R);

    if (clampMaxRadius === null || hexDistance(q, r) <= clampMaxRadius) {
      return { q, r };
    }
    return null;
  }

  function drawHexagon(ctx, centerX, centerY, radius, fillColor, strokeColor, lineWidth = 1) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 180) * (30 + 60 * i);
      const vx = centerX + radius * Math.cos(angle);
      const vy = centerY + radius * Math.sin(angle);
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    if (fillColor) { ctx.fillStyle = fillColor; ctx.fill(); }
    if (strokeColor) { ctx.strokeStyle = strokeColor; ctx.lineWidth = lineWidth; ctx.stroke(); }
  }

  // ==========================================================================
  // VERTEX GEOMETRY & SCREEN MAPPING
  // ==========================================================================
  function getVertexTiles(v) {
    if (!v) return [];
    if (v.type === 'up') {
      return [`${v.q},${v.r}`, `${v.q + 1},${v.r}`, `${v.q},${v.r + 1}`];
    }
    return [`${v.q},${v.r}`, `${v.q},${v.r - 1}`, `${v.q - 1},${v.r}`];
  }

  function vertexToScreen(v, originX, originY, hexRadius) {
    if (!v) return { x: originX, y: originY };
    const center = hexToScreen(v.q, v.r, originX, originY, hexRadius);
    return v.type === 'up'
      ? { x: center.x, y: center.y - hexRadius }
      : { x: center.x, y: center.y + hexRadius };
  }

  function stepVertex(v, dir) {
    if (!v) return { type: 'up', q: 0, r: 0 };
    const { type, q, r } = v;
    if (type === 'up') {
      if (dir === 'up') return { type: 'down', q: q + 1, r: r + 1 };
      if (dir === 'down') return { type: 'down', q, r };
      if (dir === 'left') return { type: 'down', q, r: r + 1 };
      if (dir === 'right') return { type: 'down', q: q + 1, r };
    } else {
      if (dir === 'up') return { type: 'up', q, r };
      if (dir === 'down') return { type: 'up', q: q - 1, r: r - 1 };
      if (dir === 'left') return { type: 'up', q: q - 1, r };
      if (dir === 'right') return { type: 'up', q, r: r - 1 };
    }
    return v;
  }

  function findVertexForTiles(tiles) {
    if (!tiles || tiles.length < 3) return null;
    const set = new Set(tiles);
    for (const tk of tiles) {
      const [q, r] = tk.split(',').map(Number);
      if (set.has(`${q + 1},${r}`) && set.has(`${q},${r + 1}`)) return { type: 'up', q, r };
      if (set.has(`${q},${r - 1}`) && set.has(`${q - 1},${r}`)) return { type: 'down', q, r };
    }
    return null;
  }

  function findClosestVertex(screenX, screenY, originX, originY, hexRadius) {
    const h = screenToHex(screenX, screenY, originX, originY, hexRadius);
    if (!h) return null;
    const candidateVertices = [
      { type: 'up', q: h.q, r: h.r },
      { type: 'down', q: h.q, r: h.r },
      { type: 'up', q: h.q, r: h.r - 1 },
      { type: 'down', q: h.q, r: h.r + 1 },
      { type: 'up', q: h.q - 1, r: h.r },
      { type: 'down', q: h.q + 1, r: h.r }
    ];
    let bestV = null, bestDist = Infinity;
    for (const v of candidateVertices) {
      const pos = vertexToScreen(v, originX, originY, hexRadius);
      const d = Math.hypot(screenX - pos.x, screenY - pos.y);
      if (d < bestDist) { bestDist = d; bestV = v; }
    }
    return bestV;
  }

  // ==========================================================================
  // CONCENTRIC CCW VERTEX & TILE REGISTRIES
  // ==========================================================================
  const VERTEX_REGISTRY = new Map();
  const VERTEX_LOOKUP = new Map();
  const RING_REGISTRY = new Map();

  function initVertexRegistry(maxRings = 14) {
    const rawRings = Array.from({ length: maxRings + 1 }, () => []);
    const visited = new Set();
    const scanLimit = maxRings + 1;
    RING_REGISTRY.clear();
    VERTEX_REGISTRY.clear();
    VERTEX_LOOKUP.clear();

    for (let q = -scanLimit; q <= scanLimit; q++) {
      for (let r = -scanLimit; r <= scanLimit; r++) {
        if (hexDistance(q, r) > scanLimit) continue;
        for (const type of ['up', 'down']) {
          const key = `${type},${q},${r}`;
          if (visited.has(key)) continue;
          visited.add(key);

          const tiles = getVertexTiles({ type, q, r });
          let dMax = 0;
          for (const tk of tiles) {
            const [tq, tr] = tk.split(',').map(Number);
            const dist = hexDistance(tq, tr);
            if (dist > dMax) dMax = dist;
          }
          const ring = dMax - 1;
          if (ring >= 0 && ring <= maxRings) {
            const pos = vertexToScreen({ type, q, r }, 0, 0, 100);
            let angle = Math.atan2(pos.x, pos.y);
            if (angle < -1e-6) angle += Math.PI * 2;
            else if (Math.abs(angle) <= 1e-6) angle = 0;
            rawRings[ring].push({ type, q, r, angle, key });
          }
        }
      }
    }

    let nextId = 1;
    for (let ring = 0; ring <= maxRings; ring++) {
      rawRings[ring].sort((a, b) => a.angle - b.angle);
      RING_REGISTRY.set(ring, rawRings[ring].map(item => ({ type: item.type, q: item.q, r: item.r })));
      rawRings[ring].forEach((item, idx) => {
        const id = nextId++;
        VERTEX_REGISTRY.set(id, { id, ring, indexInRing: idx + 1, type: item.type, q: item.q, r: item.r });
        VERTEX_LOOKUP.set(item.key, id);
      });
    }
  }
  initVertexRegistry(14);

  function getVertexId(v) { return v ? (VERTEX_LOOKUP.get(`${v.type},${v.q},${v.r}`) || null) : null; }
  function getVertexById(id) { return VERTEX_REGISTRY.get(id) || null; }
  function getRingVertices(ring) { return RING_REGISTRY.get(ring) || null; }

  const TILE_REGISTRY = new Map();
  const TILE_LOOKUP = new Map();
  const TILE_RING_REGISTRY = new Map();

  function initTileRegistry(maxRings = 14) {
    const rawRings = Array.from({ length: maxRings + 1 }, () => []);
    TILE_RING_REGISTRY.clear();
    TILE_REGISTRY.clear();
    TILE_LOOKUP.clear();

    for (let q = -maxRings; q <= maxRings; q++) {
      for (let r = -maxRings; r <= maxRings; r++) {
        const ring = hexDistance(q, r);
        if (ring <= maxRings) {
          const pos = hexToScreen(q, r, 0, 0, 100);
          let angle = Math.atan2(pos.x, pos.y);
          if (angle < -1e-6) angle += Math.PI * 2;
          else if (Math.abs(angle) <= 1e-6) angle = 0;
          rawRings[ring].push({ q, r, angle, key: `${q},${r}` });
        }
      }
    }

    let nextId = 1;
    for (let ring = 0; ring <= maxRings; ring++) {
      rawRings[ring].sort((a, b) => a.angle - b.angle);
      TILE_RING_REGISTRY.set(ring, rawRings[ring].map(item => ({ q: item.q, r: item.r })));
      rawRings[ring].forEach((item, idx) => {
        const id = nextId++;
        TILE_REGISTRY.set(id, { id, ring, indexInRing: idx + 1, q: item.q, r: item.r, key: item.key });
        TILE_LOOKUP.set(item.key, id);
      });
    }
  }
  initTileRegistry(14);

  function getTileId(q, r) {
    if (typeof q === 'object' && q !== null) return TILE_LOOKUP.get(`${q.q},${q.r}`) || null;
    return TILE_LOOKUP.get(`${q},${r}`) || null;
  }
  function getTileById(id) { return TILE_REGISTRY.get(id) || null; }
  function getRingTiles(ring) { return TILE_RING_REGISTRY.get(ring) || null; }

  const hexMathInstance = {
    YARD_R, YARD_r, YARD_W, PERCH_INRADIUS, PERCH_R, PERCH_STEP_DIST,
    TIE_BIAS_Q, TIE_BIAS_R, HEX_NEIGHBORS, AXIAL_DIRS,
    PERCH_FLOWER_PERCHES, PERCH_YARD_OFFSETS,
    hexDistance, hexDistanceBetween, rotateCoordsCCW, rotateCoordsCW,
    getNeighbors, getFlowerTiles, axialToOffset, pixelToAxial, quantizeAxial,
    yardToPerch, isInsidePerchFlower, hexToScreen, screenToHex, drawHexagon,
    getVertexTiles, vertexToScreen, stepVertex, findVertexForTiles, findClosestVertex,
    getVertexId, getVertexById, getRingVertices,
    VERTEX_REGISTRY, VERTEX_LOOKUP, RING_REGISTRY, initVertexRegistry,
    getTileId, getTileById, getRingTiles,
    TILE_REGISTRY, TILE_LOOKUP, TILE_RING_REGISTRY, initTileRegistry
  };

  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Hex_Bilateral_Math', hexMathInstance);
  global.HexMath = hexMathInstance;
  global.HexBilateralMath = hexMathInstance;
})(typeof window !== 'undefined' ? window : this);
