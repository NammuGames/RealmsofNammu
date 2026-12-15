/**
 * @fileoverview Polyeris/cells/Polyeris_Board_Math.js - Hexagram Board & Bilateral Vector Math
 * @description Exact 235-tile hexagram coordinate generator (6-ring center = 127 tiles + 6 outer
 * 6,5,4,3 zones = 108 tiles), using the canonical Hex_Bilateral_Math pointy-top coordinate space:
 *   x = stepDist * (q - r) * 0.5
 *   y = -stepDist * (q + r) * (sqrt(3) / 2)
 * Provides 60-degree axial rotations, zone ownership lookups, seat-relative Pawn/Bard forward
 * vectors, Lance diagonal rays, Rook adjacent rays, and Puzzle LL/LR Knight leaps.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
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
  // Plus structured path metadata (3 straight tiles P0->P1->P2 + 1 hook tile P3)
  const KNIGHT_LEAP_PATHS = (() => {
    const out = [];
    for (let i = 0; i < 6; i++) {
      const a = ADJ_DIRS[i];
      const left = ADJ_DIRS[(i + 1) % 6];
      const right = ADJ_DIRS[(i + 5) % 6];
      out.push({ dq: 2 * a[0] + left[0],  dr: 2 * a[1] + left[1],  straight: a, hook: left });
      out.push({ dq: 2 * a[0] + right[0], dr: 2 * a[1] + right[1], straight: a, hook: right });
    }
    return out;
  })();

  const KNIGHT_LEAPS = KNIGHT_LEAP_PATHS.map(p => [p.dq, p.dr]);

  function findKnightLeapPath(dq, dr) {
    for (let i = 0; i < KNIGHT_LEAP_PATHS.length; i++) {
      if (KNIGHT_LEAP_PATHS[i].dq === dq && KNIGHT_LEAP_PATHS[i].dr === dr) return KNIGHT_LEAP_PATHS[i];
    }
    return null;
  }

  const ZONE_LABELS = ['South', 'South-West', 'North-West', 'North', 'North-East', 'South-East'];
  const ZONE_TIP_KEYS = Array.from({ length: ZONE_COUNT }, (_, z) => {
    const [q, r] = rotateCW(-CENTER_RADIUS, -CENTER_RADIUS, z);
    return keyOf(q, r);
  });

  function getZoneTipKey(zoneIdx) {
    return (zoneIdx >= 0 && zoneIdx < ZONE_COUNT) ? ZONE_TIP_KEYS[zoneIdx] : null;
  }

  function getZoneIdxFromTipKey(key) {
    return ZONE_TIP_KEYS.indexOf(key);
  }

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

  function getBoardMetrics(fullBoard = true) {
    const full = fullBoard !== false;
    return {
      fullBoard: full,
      centerRadius: full ? CENTER_RADIUS : 5,
      maxRing: full ? 10 : 8,
      spanV: full ? 32.5 : 26.5,
      spanH: full ? 34.5 : 28.5
    };
  }

  /**
   * Builds the Polyeris hexagram tiles:
   * - Full Board (235 tiles): 6-ring center (127 tiles) + 6 outer 6-5-4-3 leaves (108 tiles)
   * - Small Board (163 tiles): 4 open center rings (61 tiles) + ring-5 Row A (A2..A5 zoned,
   *   A1/A6 corners neutral) + 3 outward leaf rings (B=5, C=4, D=3) -> 16 tiles per zone
   */
  function buildHexagramTiles(fullBoard = true) {
    const full = fullBoard !== false;
    const centerR = full ? CENTER_RADIUS : 5;
    const tiles = new Map();
    const zoneTiles = [[], [], [], [], [], []];

    // 1. Center hexagon (radius 6 = 127 tiles for Full; radius 5 = 91 tiles for Small)
    for (let q = -centerR; q <= centerR; q++) {
      for (let r = -centerR; r <= centerR; r++) {
        if (hexDistance(q, r) <= centerR) {
          const k = keyOf(q, r);
          tiles.set(k, { q, r, key: k, zoneIdx: -1, depth: 0, col: -1 });
        }
      }
    }

    // 2. Six outer zones (Zone 0 = South; Zone z = rotateCW(Zone 0, z))
    // Full Board:  depth 1..4 outside centerR=6 -> widths 6,5,4,3 (18 tiles/zone)
    // Small Board: depth 1 sits on Ring 5 skipping overlapping corners A1(col 0)/A6(col 5),
    //              depth 2..4 extend 3 rings out (widths 5,4,3 -> 16 tiles/zone)
    for (let z = 0; z < ZONE_COUNT; z++) {
      for (let depth = 1; depth <= ZONE_DEPTH; depth++) {
        const width = ZONE_ROW_WIDTHS[depth - 1];
        const colStart = (!full && depth === 1) ? 1 : 0;
        const colEnd = (!full && depth === 1) ? (width - 2) : (width - 1);
        const rDepth = full ? depth : (depth - 1);
        for (let col = colStart; col <= colEnd; col++) {
          const baseQ = -centerR + col;
          const baseR = -rDepth - col;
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
   * Returns Left and Right Castling endpoints relative to `homeZoneIdx`:
   * King moves 1 step diagonally back-left / back-right; that side's Rook moves
   * 1 step diagonally straight-forward (`[1, 1]` rotated into homeZone).
   */
  function getCastlingConfigs(homeZoneIdx = 0, fullBoard = true) {
    const shift = (fullBoard !== false) ? 0 : 1;
    const rotKey = (q, r) => {
      const [rq, rr] = rotateCW(q + shift, r + shift, homeZoneIdx);
      return keyOf(rq, rr);
    };
    const kingFromKey = rotKey(-4, -4);
    return [
      {
        side: 'left',
        rookFromKey: rotKey(-6, -4),
        rookToKey:   rotKey(-5, -3),
        kingFromKey,
        kingToKey:   rotKey(-6, -3)
      },
      {
        side: 'right',
        rookFromKey: rotKey(-4, -6),
        rookToKey:   rotKey(-3, -5),
        kingFromKey,
        kingToKey:   rotKey(-3, -6)
      }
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

  /**
   * Returns true for the 5 interior center tiles of a 6-5-4-3 outer zone leaf
   * (depth 2 cols 1..3 and depth 3 cols 1..2), which retain owner color when tombstoned.
   */
  function isEliminatedZoneCenterTile(tile) {
    if (!tile || tile.zoneIdx < 0) return false;
    return (tile.depth === 2 && tile.col >= 1 && tile.col <= 3) ||
           (tile.depth === 3 && tile.col >= 1 && tile.col <= 2);
  }

  /**
   * Computes the front-vertex position, rotation, and equilateral-triangle chevron offsets
   * for the Pawn/Bard forward direction indicator relative to the piece center in rotated
   * view-screen space. Outer 3 points form an equilateral triangle (base at connected tile-edge
   * midpoints, apex at -1.5*R from center), with the 4th inner crotch anchored at (0, -R).
   */
  function getForwardVertexPose(homeZoneIdx = 0, effRadius = 30, viewAngleRad = 0) {
    const z = ((homeZoneIdx % 6) + 6) % 6;
    const theta = -Math.PI * 0.5 + z * (Math.PI / 3) + viewAngleRad;
    return {
      dx: Math.cos(theta) * effRadius,
      dy: Math.sin(theta) * effRadius,
      rotRad: theta + Math.PI * 0.5,
      halfBase: (SQRT3 * effRadius) * 0.25,
      apexOffset: -0.5 * effRadius,
      wingOffset: 0.25 * effRadius
    };
  }

  /**
   * Steps a hex tile cursor in screen-aligned direction ('up'|'down'|'left'|'right'),
   * matching Puzzle & Nyx's alternating `upDownAxisState` (0 <-> 1) zigzag for Up/Down
   * rotated into the current 60-degree view orientation.
   * When `allowedSet` is provided (Recruit Zone placement), prefers valid alternating
   * adjacents and skips invalid/occupied tiles so the cursor can never get walled off.
   * Returns `{ key, nextAxisState }`.
   */
  function stepCursorInDirection(fromKey, dir, tilesMap, viewAngleRad = 0, allowedSet = null, axisState = 0) {
    const curAxis = axisState ? 1 : 0;
    if (!tilesMap || tilesMap.size === 0) return { key: fromKey, nextAxisState: curAxis };

    if (allowedSet && allowedSet.size > 0 && (!fromKey || !allowedSet.has(fromKey))) {
      return { key: allowedSet.values().next().value, nextAxisState: curAxis };
    }
    const fromTile = tilesMap.get(fromKey);
    if (!fromTile) {
      const fb = tilesMap.has('0,0') ? '0,0' : tilesMap.keys().next().value;
      return { key: fb, nextAxisState: curAxis };
    }

    const viewSteps = ((Math.round(-viewAngleRad / (Math.PI / 3)) % 6) + 6) % 6;
    const isAllowed = (k) => tilesMap.has(k) && (!allowedSet || allowedSet.has(k));

    // Direct screen-aligned adjacent stepping (matching Puzzle Game_State / Spell_Shift / Nyx_Renderer)
    if (dir === 'left' || dir === 'right') {
      const [dq, dr] = rotateCW(dir === 'left' ? -1 : 1, dir === 'left' ? 1 : -1, viewSteps);
      const nk = keyOf(fromTile.q + dq, fromTile.r + dr);
      if (isAllowed(nk)) return { key: nk, nextAxisState: curAxis };
      if (!allowedSet) return { key: fromKey, nextAxisState: curAxis };
    } else if (dir === 'up' || dir === 'down') {
      const step0 = dir === 'up' ? rotateCW(0, 1, viewSteps) : rotateCW(-1, 0, viewSteps);
      const step1 = dir === 'up' ? rotateCW(1, 0, viewSteps) : rotateCW(0, -1, viewSteps);
      const primary = (curAxis === 0) ? step0 : step1;
      const alt = (curAxis === 0) ? step1 : step0;

      const pk = keyOf(fromTile.q + primary[0], fromTile.r + primary[1]);
      if (isAllowed(pk)) return { key: pk, nextAxisState: 1 - curAxis };

      const ak = keyOf(fromTile.q + alt[0], fromTile.r + alt[1]);
      if (isAllowed(ak)) return { key: ak, nextAxisState: curAxis };

      if (!allowedSet) return { key: fromKey, nextAxisState: curAxis };
    }

    // Valid-only skip fallback when navigating restricted Recruit Zone tiles
    const dirVec = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
    if (!dirVec) return { key: fromKey, nextAxisState: curAxis };
    const fromPos = hexToViewScreen(fromTile.q, fromTile.r, 0, 0, 1, viewAngleRad);
    const [ux, uy] = dirVec;
    const isHoriz = (dir === 'left' || dir === 'right');

    const searchPass = (minCos, perpWeight) => {
      let bestKey = null;
      let bestScore = Infinity;
      for (const k of allowedSet.values()) {
        if (k === fromKey) continue;
        const t = tilesMap.get(k);
        if (!t) continue;
        const p = hexToViewScreen(t.q, t.r, 0, 0, 1, viewAngleRad);
        const dx = p.x - fromPos.x;
        const dy = p.y - fromPos.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 1e-4) continue;
        const proj = dx * ux + dy * uy;
        if (proj <= 0.05) continue;
        if ((proj / dist) < minCos) continue;
        const perp = Math.abs(dx * (-uy) + dy * ux);
        const score = dist + perp * (isHoriz ? perpWeight * 2.2 : perpWeight);
        if (score < bestScore - 1e-6) {
          bestScore = score;
          bestKey = k;
        }
      }
      return bestKey;
    };

    const nextKey = searchPass(isHoriz ? 0.72 : 0.35, 1.55) || searchPass(0.05, 1.8) || fromKey;
    const nextAxis = (dir === 'up' || dir === 'down') && nextKey !== fromKey ? (1 - curAxis) : curAxis;
    return { key: nextKey, nextAxisState: nextAxis };
  }

  const PolyerisBoardMath = {
    CENTER_RADIUS,
    ZONE_DEPTH,
    ZONE_ROW_WIDTHS,
    ZONE_COUNT,
    ZONE_LABELS,
    ZONE_TIP_KEYS,
    getZoneTipKey,
    getZoneIdxFromTipKey,
    ADJ_DIRS,
    DIAG_DIRS,
    KNIGHT_LEAPS,
    KNIGHT_LEAP_PATHS,
    findKnightLeapPath,
    keyOf,
    parseKey,
    hexDistance,
    hexDistanceBetween,
    rotateCW,
    rotateCCW,
    getBoardMetrics,
    buildHexagramTiles,
    getZoneForwardDirs,
    getZoneForwardBackDiags,
    getCastlingConfigs,
    getValidPromotionZones,
    isValidPromotionZone,
    isEliminatedZoneCenterTile,
    getForwardVertexPose,
    stepCursorInDirection,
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
