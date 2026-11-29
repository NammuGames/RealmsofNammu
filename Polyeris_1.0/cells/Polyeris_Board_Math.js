/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Board_Math.js - Hexagram Board & Bilateral Vector Math
 * @description Exact 235-tile hexagram coordinate generator (6-ring center = 127 tiles + 6 outer
 * 6,5,4,3 zones = 108 tiles), using the canonical Hex_Bilateral_Math pointy-top coordinate space:
 *   x = stepDist * (q - r) * 0.5
 *   y = -stepDist * (q + r) * (sqrt(3) / 2)
 * Provides 60-degree axial rotations, zone ownership lookups, seat-relative Pawn/Bard forward
 * vectors, Lance diagonal rays, Rook adjacent rays, and Puzzle LL/LR Knight leaps.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const SQRT3 = Math.sqrt(3);
  const CENTER_RADIUS = 6;
  const ZONE_DEPTH = 4;
  const ZONE_ROW_WIDTHS = [6, 5, 4, 3]; // 18 tiles per zone (depth 1 -> 4)
  const ZONE_COUNT = 6;

  // Canonical 6 Adjacent Directions (Rook rays, matching Hex_Bilateral_Math)
  // 0:E, 1:NE (up-right), 2:NW (up-left), 3:W, 4:SW, 5:SE
  const ADJ_DIRS = [
    [1, -1],
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1]
  ];

  // Canonical 6 Diagonal Directions (Lance rays: dir[i] + dir[i+1])
  // 0:ENE, 1:N (straight up), 2:WNW, 3:WSW, 4:S (straight down), 5:ESE
  const DIAG_DIRS = [
    [2, -1],
    [1, 1],
    [-1, 2],
    [-2, 1],
    [-1, -1],
    [1, -2]
  ];

  // 12 Exact LL / LR Knight Leap Vectors (2 adjacent + 1 step angled 60 deg)
  const KNIGHT_LEAPS = (() => {
    const out = [];
    for (let i = 0; i < 6; i++) {
      const a = ADJ_DIRS[i];
      const left = ADJ_DIRS[(i + 1) % 6];
      const right = ADJ_DIRS[(i + 5) % 6];
      out.push([2 * a[0] + left[0], 2 * a[1] + left[1]]);
      out.push([2 * a[0] + right[0], 2 * a[1] + right[1]]);
    }
    return out;
  })();

  const ZONE_LABELS = ['South', 'South-West', 'North-West', 'North', 'North-East', 'South-East'];

  function keyOf(q, r) {
    return `${q},${r}`;
  }

  function parseKey(key) {
    const parts = String(key || '').split(',');
    return { q: parseInt(parts[0], 10) || 0, r: parseInt(parts[1], 10) || 0 };
  }

  function hexDistance(q, r) {
    return ((q >= 0 && r >= 0) || (q <= 0 && r <= 0))
      ? (Math.abs(q) + Math.abs(r))
      : Math.max(Math.abs(q), Math.abs(r));
  }

  function hexDistanceBetween(q1, r1, q2, r2) {
    return hexDistance(q2 - q1, r2 - r1);
  }

  // Rotate (q, r) clockwise by 60 deg * steps in bilateral space: CW(q, r) = (q + r, -q)
  function rotateCW(q, r, steps = 1) {
    const s = ((steps % 6) + 6) % 6;
    let cq = q, cr = r;
    for (let i = 0; i < s; i++) {
      const nq = cq + cr;
      const nr = -cq;
      cq = nq;
      cr = nr;
    }
    return [cq, cr];
  }

  // Rotate (q, r) counter-clockwise by 60 deg * steps: CCW(q, r) = (-r, q + r)
  function rotateCCW(q, r, steps = 1) {
    const s = ((steps % 6) + 6) % 6;
    let cq = q, cr = r;
    for (let i = 0; i < s; i++) {
      const nq = -cr;
      const nr = cq + cr;
      cq = nq;
      cr = nr;
    }
    return [cq, cr];
  }

  /**
   * Builds all 235 tiles of the Polyeris hexagram:
   * - 127 center tiles (zoneIdx = -1, hexDistance <= 6)
   * - 6 outer zones (zoneIdx = 0..5, clockwise from South), each 4 rows (6, 5, 4, 3 = 18 tiles)
   */
  function buildHexagramTiles() {
    const tiles = new Map();
    const zoneTiles = [[], [], [], [], [], []];

    // 1. Center 6-ring hexagon (127 tiles)
    for (let q = -CENTER_RADIUS; q <= CENTER_RADIUS; q++) {
      for (let r = -CENTER_RADIUS; r <= CENTER_RADIUS; r++) {
        if (hexDistance(q, r) <= CENTER_RADIUS) {
          const k = keyOf(q, r);
          tiles.set(k, { q, r, key: k, zoneIdx: -1, depth: 0, col: -1 });
        }
      }
    }

    // 2. Six outer 6-5-4-3 leaves (Zone 0 = South; Zone z = rotateCW(Zone 0, z))
    for (let z = 0; z < ZONE_COUNT; z++) {
      for (let depth = 1; depth <= ZONE_DEPTH; depth++) {
        const width = ZONE_ROW_WIDTHS[depth - 1];
        for (let col = 0; col < width; col++) {
          // Zone 0 (South, horizontal left-to-right): q = -6 + col, r = -depth - col
          const baseQ = -CENTER_RADIUS + col;
          const baseR = -depth - col;
          const [q, r] = rotateCW(baseQ, baseR, z);
          const k = keyOf(q, r);
          const tile = { q, r, key: k, zoneIdx: z, depth, col };
          tiles.set(k, tile);
          zoneTiles[z].push(tile);
        }
      }
    }

    return { tiles, zoneTiles };
  }

  /**
   * Returns [upLeft, upRight] axial unit steps relative to a player's homeZoneIdx.
   * For Zone 0 (South, facing UP): up-left = NW [0, 1], up-right = NE [1, 0].
   */
  function getZoneForwardDirs(homeZoneIdx = 0) {
    return [
      rotateCW(0, 1, homeZoneIdx),
      rotateCW(1, 0, homeZoneIdx)
    ];
  }

  /**
   * Returns [forwardDiag, backwardDiag] straight vertical diagonal vectors relative to homeZoneIdx.
   * Disabled when Match Setting `forwardLongDiagonals` is OFF.
   */
  function getZoneForwardBackDiags(homeZoneIdx = 0) {
    return [
      rotateCW(1, 1, homeZoneIdx),
      rotateCW(-1, -1, homeZoneIdx)
    ];
  }

  /**
   * Returns the 3 valid promotion zone indices (opposite half of the hexagram relative to homeZoneIdx).
   * Excludes own zone (z) and the two immediately adjacent zones (z+1, z+5).
   */
  function getValidPromotionZones(homeZoneIdx = 0) {
    const z = ((homeZoneIdx % 6) + 6) % 6;
    return [(z + 2) % 6, (z + 3) % 6, (z + 4) % 6];
  }

  function isValidPromotionZone(homeZoneIdx, targetZoneIdx) {
    if (targetZoneIdx === null || targetZoneIdx === undefined || targetZoneIdx < 0) return false;
    const diff = ((targetZoneIdx - homeZoneIdx) % 6 + 6) % 6;
    return diff === 2 || diff === 3 || diff === 4;
  }

  /**
   * Screen rotation angle (radians) that brings `viewZoneIdx` horizontally to the bottom of the screen.
   * Because pointy-top hexes have 60-degree symmetry, all tiles remain upright pointy-top.
   */
  function getViewRotationAngle(viewZoneIdx = 0) {
    const z = ((viewZoneIdx % 6) + 6) % 6;
    return -z * (Math.PI / 3);
  }

  function hexToScreen(q, r, originX, originY, hexRadius) {
    const stepDist = hexRadius * SQRT3;
    return {
      x: originX + stepDist * (q - r) * 0.5,
      y: originY - stepDist * (q + r) * (SQRT3 * 0.5)
    };
  }

  function screenToHex(screenX, screenY, originX, originY, hexRadius) {
    const stepDist = hexRadius * SQRT3;
    const dx = screenX - originX;
    const dy = screenY - originY;
    const invDist = 1 / stepDist;
    const sqrt3Inv = 1 / (SQRT3 * stepDist);

    const qFrac = (dx * invDist) - (dy * sqrt3Inv) - 0.0001;
    const rFrac = -(dx * invDist) - (dy * sqrt3Inv) + 0.0001;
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

  /**
   * Projects (q, r) into rotated view space where `viewAngleRad` (e.g. -z * pi/3) puts
   * the active player's zone at the bottom of the viewport.
   */
  function hexToViewScreen(q, r, originX, originY, hexRadius, viewAngleRad = 0) {
    const p = hexToScreen(q, r, 0, 0, hexRadius);
    if (Math.abs(viewAngleRad) < 1e-6) {
      return { x: originX + p.x, y: originY + p.y };
    }
    const c = Math.cos(viewAngleRad), s = Math.sin(viewAngleRad);
    return {
      x: originX + (p.x * c - p.y * s),
      y: originY + (p.x * s + p.y * c)
    };
  }

  function viewScreenToHex(screenX, screenY, originX, originY, hexRadius, viewAngleRad = 0) {
    let lx = screenX - originX;
    let ly = screenY - originY;
    if (Math.abs(viewAngleRad) >= 1e-6) {
      const c = Math.cos(-viewAngleRad), s = Math.sin(-viewAngleRad);
      const rx = lx * c - ly * s;
      const ry = lx * s + ly * c;
      lx = rx;
      ly = ry;
    }
    return screenToHex(lx, ly, 0, 0, hexRadius);
  }

  const PolyerisBoardMath = {
    CENTER_RADIUS,
    ZONE_DEPTH,
    ZONE_ROW_WIDTHS,
    ZONE_COUNT,
    ZONE_LABELS,
    ADJ_DIRS,
    DIAG_DIRS,
    KNIGHT_LEAPS,
    keyOf,
    parseKey,
    hexDistance,
    hexDistanceBetween,
    rotateCW,
    rotateCCW,
    buildHexagramTiles,
    getZoneForwardDirs,
    getZoneForwardBackDiags,
    getValidPromotionZones,
    isValidPromotionZone,
    getViewRotationAngle,
    hexToScreen,
    screenToHex,
    hexToViewScreen,
    viewScreenToHex
  };

  global.PolyerisBoardMath = PolyerisBoardMath;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Board_Math', PolyerisBoardMath);
})(typeof window !== 'undefined' ? window : this);
