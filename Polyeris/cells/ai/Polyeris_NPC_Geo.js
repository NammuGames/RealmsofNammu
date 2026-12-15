/**
 * @fileoverview Polyeris/cells/Polyeris_NPC_Geo.js - Flat Hexagram Geometry & KM Conquest Planner
 * @description Precomputes and caches zero-GC flat integer lookup tables for Full (235) & Small (163)
 * Polyeris boards (with keyToIdx/idxToKey live-state bridges) plus King Migration Conquest planning (KM).
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const EMPTY = 0, PAWN = 1, BARD = 2, KNIGHT = 3, LANCE = 4, ROOK = 5, WITCH = 6, MAGE = 7, QUEEN = 8, KING = 9;
  const PIECE_VALUES  = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const RECRUIT_COSTS = Object.freeze([0, 3, 6, 9, 12, 15, 18, 21, 24, 27]);
  const IS_FAIRY      = Object.freeze([0, 0, 1, 0, 0, 0, 1, 1, 0, 0]);
  const PIECE_NAMES   = Object.freeze(['', 'pawn', 'bard', 'knight', 'lance', 'rook', 'witch', 'mage', 'queen', 'king']);
  const NAME_TO_PIECE = Object.freeze({ pawn: 1, bard: 2, knight: 3, lance: 4, rook: 5, witch: 6, mage: 7, queen: 8, king: 9 });

  const ADJ_DIRS  = [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]];
  const DIAG_DIRS = [[2, -1], [1, 1], [-1, 2], [-2, 1], [-1, -1], [1, -2]];
  const KNIGHT_LEAPS = [];
  for (let i = 0; i < 6; i++) {
    const a = ADJ_DIRS[i], l = ADJ_DIRS[(i + 1) % 6], r = ADJ_DIRS[(i + 5) % 6];
    KNIGHT_LEAPS.push([2 * a[0] + l[0], 2 * a[1] + l[1]]);
    KNIGHT_LEAPS.push([2 * a[0] + r[0], 2 * a[1] + r[1]]);
  }

  const ZONE_ROW_WIDTHS = [6, 5, 4, 3];

  function hexDist(q, r) {
    return ((q >= 0 && r >= 0) || (q <= 0 && r <= 0)) ? (Math.abs(q) + Math.abs(r)) : Math.max(Math.abs(q), Math.abs(r));
  }

  function rotateCW(q, r, steps) {
    let cq = q, cr = r;
    const s = ((steps % 6) + 6) % 6;
    for (let i = 0; i < s; i++) { const nq = cq + cr, nr = -cq; cq = nq; cr = nr; }
    return [cq, cr];
  }

  function findDirIndex(dirs, dq, dr) {
    for (let i = 0; i < dirs.length; i++) if (dirs[i][0] === dq && dirs[i][1] === dr) return i;
    return -1;
  }

  function buildGeometry(fullBoard) {
    const full = fullBoard !== false;
    const centerR = full ? 6 : 5;
    const maxRing = full ? 10 : 8;
    const keyToIdx = new Map();
    const idxToKey = [];
    const list = [];

    const addTile = (q, r, zoneIdx, depth, col) => {
      const key = `${q},${r}`;
      if (keyToIdx.has(key)) {
        const idx = keyToIdx.get(key);
        if (zoneIdx >= 0) { list[idx].zone = zoneIdx; list[idx].depth = depth; list[idx].col = col; }
        return idx;
      }
      const idx = list.length;
      keyToIdx.set(key, idx);
      idxToKey.push(key);
      list.push({ q, r, zone: zoneIdx, depth, col });
      return idx;
    };

    for (let q = -centerR; q <= centerR; q++) {
      for (let r = -centerR; r <= centerR; r++) {
        if (hexDist(q, r) <= centerR) addTile(q, r, -1, 0, -1);
      }
    }

    const zoneTileLists = [[], [], [], [], [], []];
    for (let z = 0; z < 6; z++) {
      for (let depth = 1; depth <= 4; depth++) {
        const width = ZONE_ROW_WIDTHS[depth - 1];
        const colStart = (!full && depth === 1) ? 1 : 0;
        const colEnd = (!full && depth === 1) ? (width - 2) : (width - 1);
        const rDepth = full ? depth : (depth - 1);
        for (let col = colStart; col <= colEnd; col++) {
          const [q, r] = rotateCW(-centerR + col, -rDepth - col, z);
          const idx = addTile(q, r, z, depth, col);
          zoneTileLists[z].push(idx);
        }
      }
    }

    const N = list.length;
    const tileQ = new Int8Array(N), tileR = new Int8Array(N);
    const tileZone = new Int8Array(N), tileDepth = new Int8Array(N), tileCol = new Int8Array(N);
    const tileCenter = new Float32Array(N);

    for (let i = 0; i < N; i++) {
      const t = list[i];
      tileQ[i] = t.q; tileR[i] = t.r;
      tileZone[i] = t.zone; tileDepth[i] = t.depth; tileCol[i] = t.col;
      tileCenter[i] = Math.max(0, 1.0 - hexDist(t.q, t.r) / Math.max(1, maxRing));
    }

    const lookup = (q, r) => { const v = keyToIdx.get(`${q},${r}`); return v === undefined ? -1 : v; };
    const adjStep = new Int16Array(N * 6); adjStep.fill(-1);
    const diagStep = new Int16Array(N * 6); diagStep.fill(-1);
    const knightNext = new Int16Array(N * 12); knightNext.fill(-1);

    for (let i = 0; i < N; i++) {
      const q = tileQ[i], r = tileR[i];
      for (let d = 0; d < 6; d++) {
        adjStep[i * 6 + d] = lookup(q + ADJ_DIRS[d][0], r + ADJ_DIRS[d][1]);
        diagStep[i * 6 + d] = lookup(q + DIAG_DIRS[d][0], r + DIAG_DIRS[d][1]);
      }
      for (let k = 0; k < 12; k++) knightNext[i * 12 + k] = lookup(q + KNIGHT_LEAPS[k][0], r + KNIGHT_LEAPS[k][1]);
    }

    const fwdStep = new Int16Array(6 * N * 2); fwdStep.fill(-1);
    const revFwdStep = new Int16Array(6 * N * 2); revFwdStep.fill(-1);
    const fwdBackDiagMask = new Uint8Array(6);
    const promoZoneMask = new Uint8Array(6);
    const castling = [];
    const shift = full ? 0 : 1;
    const rotIdx = (q, r, z) => { const [rq, rr] = rotateCW(q + shift, r + shift, z); return lookup(rq, rr); };

    for (let z = 0; z < 6; z++) {
      const dL = rotateCW(0, 1, z), dR = rotateCW(1, 0, z);
      const fd = rotateCW(1, 1, z), bk = rotateCW(-1, -1, z);
      const fi = findDirIndex(DIAG_DIRS, fd[0], fd[1]), bi = findDirIndex(DIAG_DIRS, bk[0], bk[1]);
      fwdBackDiagMask[z] = (fi >= 0 ? (1 << fi) : 0) | (bi >= 0 ? (1 << bi) : 0);
      promoZoneMask[z] = (1 << ((z + 2) % 6)) | (1 << ((z + 3) % 6)) | (1 << ((z + 4) % 6));

      for (let i = 0; i < N; i++) {
        const q = tileQ[i], r = tileR[i], base = (z * N + i) * 2;
        fwdStep[base]     = lookup(q + dL[0], r + dL[1]);
        fwdStep[base + 1] = lookup(q + dR[0], r + dR[1]);
        revFwdStep[base]     = lookup(q - dL[0], r - dL[1]);
        revFwdStep[base + 1] = lookup(q - dR[0], r - dR[1]);
      }

      const kf = rotIdx(-4, -4, z);
      castling.push([
        { rookFrom: rotIdx(-6, -4, z), rookTo: rotIdx(-5, -3, z), kingFrom: kf, kingTo: rotIdx(-6, -3, z) },
        { rookFrom: rotIdx(-4, -6, z), rookTo: rotIdx(-3, -5, z), kingFrom: kf, kingTo: rotIdx(-3, -6, z) }
      ]);
    }

    const zoneTiles = zoneTileLists.map(arr => new Int16Array(arr));
    const zoneAdvScore = new Float32Array(6 * N);
    const maxSpan = full ? 20 : 16;
    for (let z = 0; z < 6; z++) {
      const [tq, tr] = rotateCW(-centerR, -centerR, z);
      for (let i = 0; i < N; i++) {
        zoneAdvScore[z * N + i] = Math.min(1.0, hexDist(tileQ[i] - tq, tileR[i] - tr) / maxSpan);
      }
    }

    return {
      full, N, keyToIdx, idxToKey,
      tileQ, tileR, tileZone, tileDepth, tileCol, tileCenter,
      adjStep, diagStep, knightNext, fwdStep, revFwdStep,
      fwdBackDiagMask, promoZoneMask, castling, zoneTiles, zoneAdvScore
    };
  }

  const CACHE = { full: null, small: null };
  function getGeo(fullBoard = true) {
    if (fullBoard !== false) {
      if (!CACHE.full) CACHE.full = buildGeometry(true);
      return CACHE.full;
    }
    if (!CACHE.small) CACHE.small = buildGeometry(false);
    return CACHE.small;
  }

  function evalConquestPlan(board, slot, enAtkCnt, myAtkCnt, out) {
    out.zone = -1; out.entry = -1; out.nextStep = -1;
    out.val = 0; out.tombVal = 0; out.dist = 99; out.danger = 0;
    out.blockZone = -1; out.blockEntry = -1; out.blockVal = 0;
    for (let z = 0; z < 6; z++) out.zoneTombVals[z] = 0;

    if (!board.rules.kingMigration) return;
    const myK = board.kingTile[slot];
    if (myK < 0) return;

    const myHome = board.homeZone[slot];
    let hasCandidate = false;
    for (let z = 0; z < 6; z++) if (z !== myHome && board.zoneState[z] !== 1) { hasCandidate = true; break; }
    if (!hasCandidate) return;

    const geo = board.geo, N = geo.N, tq = geo.tileQ, tr = geo.tileR;
    const kq = tq[myK], kr = tr[myK], adj = geo.adjStep, diag = geo.diagStep;
    const elimVals = out._tmpVals;
    for (let s = 0; s < 6; s++) elimVals[s] = 0;
    for (let i = 0; i < N; i++) {
      if (board.tomb[i] && board.piece[i] !== EMPTY) {
        const o = board.owner[i];
        if (o >= 0 && o < 6) elimVals[o] += PIECE_VALUES[board.piece[i]] + (board.bard[i] ? 3 : 0);
      }
    }

    for (let z = 0; z < 6; z++) {
      if (z === myHome || board.zoneState[z] === 1) continue;
      const isTomb = (board.zoneState[z] === 2 && board.zoneOwner[z] >= 0);
      const tVal = isTomb ? elimVals[board.zoneOwner[z]] : 0;
      out.zoneTombVals[z] = tVal;

      const zt = geo.zoneTiles[z];
      let entry = -1, bestD = 99;
      for (let i = 0; i < zt.length; i++) {
        const ti = zt[i];
        if (board.tomb[ti]) continue;
        const d = hexDist(tq[ti] - kq, tr[ti] - kr);
        if (d < bestD) { bestD = d; entry = ti; }
      }
      if (entry < 0) continue;

      const eq = tq[entry], er = tr[entry];
      let cur = myK, firstStep = -1, hot = 0, shield = 0;
      const maxSteps = Math.min(bestD, 8);
      for (let st = 0; st < maxSteps; st++) {
        let bestNb = -1, bestScore = 1e9;
        for (let d = 0; d < 6; d++) {
          for (let k = 0; k < 2; k++) {
            const nb = k === 0 ? adj[cur * 6 + d] : diag[cur * 6 + d];
            if (nb < 0 || board.tomb[nb]) continue;
            const sc = hexDist(tq[nb] - eq, tr[nb] - er) * 10 + (enAtkCnt[nb] > 0 ? 3 : 0) - (myAtkCnt[nb] > 0 ? 1 : 0);
            if (sc < bestScore) { bestScore = sc; bestNb = nb; }
          }
        }
        if (bestNb < 0) break;
        if (st === 0) firstStep = bestNb;
        if (enAtkCnt[bestNb] > 0) hot++;
        if (myAtkCnt[bestNb] > 0) shield++;
        cur = bestNb;
        if (cur === entry) break;
      }

      const danger = Math.max(0, hot * 1.15 - shield * 0.45);
      const netVal = (tVal > 0 ? (tVal * 1.35 + 2.0) : 1.5) / (1 + bestD * 0.45 + danger * 0.70);
      if (netVal > out.val) {
        out.zone = z; out.entry = entry; out.nextStep = firstStep;
        out.val = netVal; out.tombVal = tVal; out.dist = bestD; out.danger = danger;
      }

      if (tVal >= 8) {
        let minRD = 99, rivalEntry = entry;
        for (let pi = 0; pi < board.playerCount; pi++) {
          const opp = board.turnOrder[pi];
          if (opp === slot || board.eliminated[opp]) continue;
          const ok = board.kingTile[opp];
          if (ok < 0) continue;
          const okq = tq[ok], okr = tr[ok];
          for (let i = 0; i < zt.length; i++) {
            const ti = zt[i];
            if (board.tomb[ti]) continue;
            const rd = hexDist(tq[ti] - okq, tr[ti] - okr);
            if (rd < minRD) { minRD = rd; rivalEntry = ti; }
          }
        }
        if (minRD <= 5) {
          const bVal = tVal / (1 + minRD * 0.4);
          if (bVal > out.blockVal) { out.blockZone = z; out.blockEntry = rivalEntry; out.blockVal = bVal; }
        }
      }
    }
  }

  global.PolyerisNPCGeo = {
    EMPTY, PAWN, BARD, KNIGHT, LANCE, ROOK, WITCH, MAGE, QUEEN, KING,
    PIECE_VALUES, RECRUIT_COSTS, IS_FAIRY, PIECE_NAMES, NAME_TO_PIECE,
    getGeo, evalConquestPlan
  };
})(typeof window !== 'undefined' ? window : globalThis);
