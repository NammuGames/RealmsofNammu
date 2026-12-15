/**
 * @fileoverview Polyeris/cells/Polyeris_NPC_Moves.js - Zero-GC Legal Move & Recruit Generator
 * @description Generates legal Polyeris moves and home-zone recruits into preallocated Int32Array
 * buffers (stride 4: [from, to, meta, extra]) for Polyeris_NPC_Brain's lookahead and checkmate probes.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const G = global.PolyerisNPCGeo;
  if (!G) {
    console.error('[Polyeris_NPC_Moves] PolyerisNPCGeo not found. Load Polyeris_NPC_Geo.js first.');
    return;
  }
  const { EMPTY, PAWN, BARD, KNIGHT, LANCE, ROOK, WITCH, MAGE, QUEEN, KING, RECRUIT_COSTS, IS_FAIRY } = G;

  const MAX_MOVES = 640;
  const makeMoveList = () => ({ buf: new Int32Array(MAX_MOVES * 4), count: 0 });
  const _validEmpty = new Int16Array(32);
  const _prunedEmpty = new Int16Array(6);
  const _probeList = makeMoveList();

  function _bestPromoType(board, slot, pieceType, toTile) {
    const z = board.geo.tileZone[toTile];
    if (z < 0 || board.zoneState[z] !== 1 || board.zoneOwner[z] === slot) return 0;
    if ((board.geo.promoZoneMask[board.homeZone[slot]] & (1 << z)) === 0) return 0;
    const fairy = !!board.rules.fairyPieces;
    const queenBlocked = !!(board.rules.queenSuccession && board.queenCount[slot] > 0);
    if (board.rules.promotionMode === 1) {
      if (pieceType !== PAWN && !(pieceType === BARD && fairy)) return 0;
      return !queenBlocked ? QUEEN : (fairy ? MAGE : ROOK);
    }
    let next = pieceType + 1;
    while (next <= QUEEN && !fairy && IS_FAIRY[next]) next++;
    if (next > QUEEN || (next === QUEEN && queenBlocked)) return 0;
    return next;
  }

  function _pushIfLegal(board, slot, from, to, meta, extra, out, stopOnFirst) {
    if (out.count >= MAX_MOVES) return false;
    const info = board.makeMove(slot, from, to, meta, extra);
    const legal = !board.isKingInCheck(slot);
    board.unmakeMove(info);
    if (!legal) return false;
    const o = out.count * 4;
    out.buf[o] = from; out.buf[o + 1] = to; out.buf[o + 2] = meta; out.buf[o + 3] = extra;
    out.count++;
    return stopOnFirst;
  }

  function _genPieceMoves(board, slot, from, mode, out, stopOnFirst) {
    const geo = board.geo, N = geo.N;
    const own = board.owner, pce = board.piece, brd = board.bard, tmb = board.tomb;
    const moving = (mode === 3) ? BARD : pce[from];
    const hasPaired = (mode === 1 && brd[from] === 1);
    const canEP = (moving === PAWN || moving === BARD || hasPaired) && !!board.rules.enPassant && board.epOwner >= 0 && board.epOwner !== slot;
    const z = board.homeZone[slot], allowFairy = !!board.rules.fairyPieces;
    const diagBlocked = board.rules.forwardLongDiagonals ? 0 : geo.fwdBackDiagMask[z];

    const tryTarget = (to, isStep2, extraVal) => {
      if (to < 0) return 0;
      const tp = pce[to];
      if (tp === EMPTY) {
        let epFlag = 0, capFlag = 0, ex = extraVal;
        if (canEP && (to === board.epSkip0 || to === board.epSkip1)) {
          const epT = board.epTarget;
          if (epT >= 0 && !tmb[epT] && own[epT] === board.epOwner && (brd[epT] || pce[epT] !== KING)) {
            epFlag = 128; capFlag = 64; ex = epT;
          }
        }
        const promo = (!hasPaired && moving < QUEEN) ? _bestPromoType(board, slot, moving, to) : 0;
        const meta = moving | (mode << 4) | capFlag | epFlag | (isStep2 ? 1024 : 0) | (promo << 13);
        if (_pushIfLegal(board, slot, from, to, meta, ex, out, stopOnFirst)) return 2;
        return 1;
      }
      if (tmb[to]) return 0;
      if (own[to] === slot) {
        if (allowFairy && mode !== 1 && !brd[to] && (moving === BARD || tp === BARD)) {
          const meta = moving | (mode << 4) | 256 | (isStep2 ? 1024 : 0);
          if (_pushIfLegal(board, slot, from, to, meta, extraVal, out, stopOnFirst)) return 2;
        }
        return 0;
      }
      if (tp !== KING) {
        const promo = (!hasPaired && moving < QUEEN) ? _bestPromoType(board, slot, moving, to) : 0;
        const meta = moving | (mode << 4) | 64 | (isStep2 ? 1024 : 0) | (promo << 13);
        if (_pushIfLegal(board, slot, from, to, meta, extraVal, out, stopOnFirst)) return 2;
      }
      return 0;
    };

    const doRays = (stepArr, blockMask) => {
      for (let d = 0; d < 6; d++) {
        if ((blockMask & (1 << d)) !== 0) continue;
        let cur = stepArr[from * 6 + d];
        while (cur >= 0) {
          const r = tryTarget(cur, false, -1);
          if (r === 2) return true;
          if (r === 0) break;
          cur = stepArr[cur * 6 + d];
        }
      }
      return false;
    };
    const doKnights = () => {
      const kb = from * 12;
      for (let k = 0; k < 12; k++) { const to = geo.knightNext[kb + k]; if (to >= 0 && tryTarget(to, false, -1) === 2) return true; }
      return false;
    };
    const doPawnTwoStep = () => {
      const b = (z * N + from) * 2, s1L = geo.fwdStep[b], s1R = geo.fwdStep[b + 1];
      let eL = false, eR = false;
      if (s1L >= 0) { const rL = tryTarget(s1L, false, -1); if (rL === 2) return true; eL = (rL === 1); }
      if (s1R >= 0) { const rR = tryTarget(s1R, false, -1); if (rR === 2) return true; eR = (rR === 1); }
      if (eL) { const tLL = geo.fwdStep[(z * N + s1L) * 2]; if (tLL >= 0 && tryTarget(tLL, true, s1L | (255 << 8)) === 2) return true; }
      if (eR) { const tRR = geo.fwdStep[(z * N + s1R) * 2 + 1]; if (tRR >= 0 && tryTarget(tRR, true, s1R | (255 << 8)) === 2) return true; }
      if (eL || eR) {
        const tC = eL ? geo.fwdStep[(z * N + s1L) * 2 + 1] : geo.fwdStep[(z * N + s1R) * 2];
        const ex = (eL && eR) ? (s1L | (s1R << 8)) : ((eL ? s1L : s1R) | (255 << 8));
        if (tC >= 0 && tryTarget(tC, true, ex) === 2) return true;
      }
      return false;
    };

    if (moving === PAWN || moving === BARD) { if (doPawnTwoStep()) return true; }
    else if (moving === KNIGHT) { if (doKnights()) return true; }
    else if (moving === LANCE) { if (doRays(geo.diagStep, diagBlocked)) return true; }
    else if (moving === ROOK) {
      if (doRays(geo.adjStep, 0)) return true;
      if (!board.moved[from] && !board.isKingInCheck(slot)) {
        const cfgs = geo.castling[z];
        for (let ci = 0; ci < cfgs.length; ci++) {
          const c = cfgs[ci];
          if (from !== c.rookFrom || c.rookTo < 0 || c.kingTo < 0) continue;
          if (pce[c.rookTo] !== EMPTY || pce[c.kingTo] !== EMPTY) continue;
          if (c.kingFrom < 0 || own[c.kingFrom] !== slot || pce[c.kingFrom] !== KING || tmb[c.kingFrom] || board.moved[c.kingFrom]) continue;
          if (_pushIfLegal(board, slot, from, c.rookTo, ROOK | (mode << 4) | 512, c.kingFrom | (c.kingTo << 8), out, stopOnFirst)) return true;
        }
      }
    } else if (moving === WITCH) { if (doKnights() || doRays(geo.diagStep, diagBlocked)) return true; }
    else if (moving === MAGE) { if (doKnights() || doRays(geo.adjStep, 0)) return true; }
    else if (moving === QUEEN) { if (doRays(geo.adjStep, 0) || doRays(geo.diagStep, diagBlocked)) return true; }
    else if (moving === KING) {
      for (let d = 0; d < 6; d++) {
        if (tryTarget(geo.adjStep[from * 6 + d], false, -1) === 2) return true;
        if (tryTarget(geo.diagStep[from * 6 + d], false, -1) === 2) return true;
      }
    }
    if (hasPaired && moving !== PAWN && moving !== BARD && doPawnTwoStep()) return true;
    return false;
  }

  function _genRecruits(board, slot, out, stopOnFirst) {
    if (!board.rules.recruiting) return false;
    const z = board.homeZone[slot];
    if (z < 0) return false;
    const zt = board.geo.zoneTiles[z], pts = board.points[slot];

    if (board.pendingRescueSlot === slot) {
      if (pts < RECRUIT_COSTS[KING]) return false;
      for (let i = 0; i < zt.length; i++) {
        const ti = zt[i];
        if (board.piece[ti] === EMPTY && !board.isSquareAttackedByAnyEnemy(ti, slot)) {
          const o = out.count * 4;
          out.buf[o] = -1; out.buf[o + 1] = ti; out.buf[o + 2] = KING | 2048 | 4096; out.buf[o + 3] = -1;
          out.count++;
          if (stopOnFirst) return true;
        }
      }
      return false;
    }

    if (pts < RECRUIT_COSTS[PAWN]) return false;
    const inChk = board.isKingInCheck(slot), allowFairy = !!board.rules.fairyPieces;
    const queenCap = !!(board.rules.queenSuccession && board.queenCount[slot] > 0);

    let nValid = 0;
    for (let i = 0; i < zt.length; i++) {
      const ti = zt[i];
      if (board.piece[ti] !== EMPTY) continue;
      if (inChk) {
        const info = board.makeMove(slot, -1, ti, PAWN | 2048, -1);
        const blocks = !board.isKingInCheck(slot);
        board.unmakeMove(info);
        if (!blocks) continue;
      }
      _validEmpty[nValid++] = ti;
      if (stopOnFirst) return true;
    }

    let useArr = _validEmpty, nUse = nValid;
    if (!inChk && nValid > 4) {
      const depth = board.geo.tileDepth, ctr = board.geo.tileCenter;
      let tFront = -1, sFront = -1e9, tBack = -1, sBack = -1e9, tMid = -1, sMid = -1e9, tAlt = -1, sAlt = -1e9;
      for (let i = 0; i < nValid; i++) {
        const ti = _validEmpty[i], d = depth[ti], c = ctr[ti];
        if (c * 10 - d > sFront) { sFront = c * 10 - d; tFront = ti; }
        if (d * 2 + c > sBack) { sBack = d * 2 + c; tBack = ti; }
        if (ti !== tFront && ti !== tBack && c * 5 > sMid) { sMid = c * 5; tMid = ti; }
      }
      nUse = 0;
      if (tFront >= 0) _prunedEmpty[nUse++] = tFront;
      if (tBack >= 0 && tBack !== tFront) _prunedEmpty[nUse++] = tBack;
      if (tMid >= 0 && tMid !== tFront && tMid !== tBack) _prunedEmpty[nUse++] = tMid;
      for (let i = 0; i < nValid; i++) {
        const ti = _validEmpty[i];
        if (ti === tFront || ti === tBack || ti === tMid) continue;
        const aSc = ctr[ti] * 6 + depth[ti] * 0.5;
        if (aSc > sAlt) { sAlt = aSc; tAlt = ti; }
      }
      if (tAlt >= 0) _prunedEmpty[nUse++] = tAlt;
      useArr = _prunedEmpty;
    }

    for (let t = QUEEN; t >= PAWN; t--) {
      if ((!allowFairy && IS_FAIRY[t]) || (t === QUEEN && queenCap) || pts < RECRUIT_COSTS[t]) continue;
      for (let i = 0; i < nUse; i++) {
        if (out.count >= MAX_MOVES) return false;
        const o = out.count * 4;
        out.buf[o] = -1; out.buf[o + 1] = useArr[i]; out.buf[o + 2] = t | 2048; out.buf[o + 3] = -1;
        out.count++;
        if (stopOnFirst) return true;
      }
      if (!inChk && t === BARD && allowFairy) {
        for (let i = 0; i < zt.length; i++) {
          const ti = zt[i];
          if (board.piece[ti] !== EMPTY && !board.bard[ti] && !board.tomb[ti] && board.owner[ti] === slot) {
            if (out.count >= MAX_MOVES) return false;
            const o = out.count * 4;
            out.buf[o] = -1; out.buf[o + 1] = ti; out.buf[o + 2] = BARD | 2048; out.buf[o + 3] = -1;
            out.count++;
            if (stopOnFirst) return true;
          }
        }
      }
    }
    return false;
  }

  function generateLegalActions(board, slot, out, includeRecruits = true) {
    out.count = 0;
    if (board.pendingRescueSlot === slot) { _genRecruits(board, slot, out, false); return out.count; }
    const N = board.geo.N, own = board.owner, pce = board.piece, brd = board.bard, tmb = board.tomb;
    for (let i = 0; i < N; i++) {
      if (pce[i] === EMPTY || tmb[i] || own[i] !== slot) continue;
      if (brd[i]) {
        _genPieceMoves(board, slot, i, 1, out, false);
        _genPieceMoves(board, slot, i, 2, out, false);
        _genPieceMoves(board, slot, i, 3, out, false);
      } else {
        _genPieceMoves(board, slot, i, 0, out, false);
      }
    }
    if (includeRecruits) _genRecruits(board, slot, out, false);
    return out.count;
  }

  function hasAnyLegalAction(board, slot) {
    _probeList.count = 0;
    const N = board.geo.N, own = board.owner, pce = board.piece, brd = board.bard, tmb = board.tomb;
    for (let i = 0; i < N; i++) {
      if (pce[i] === EMPTY || tmb[i] || own[i] !== slot) continue;
      if (brd[i]) {
        if (_genPieceMoves(board, slot, i, 1, _probeList, true)) return true;
        if (_genPieceMoves(board, slot, i, 2, _probeList, true)) return true;
        if (_genPieceMoves(board, slot, i, 3, _probeList, true)) return true;
      } else if (_genPieceMoves(board, slot, i, 0, _probeList, true)) return true;
    }
    return _genRecruits(board, slot, _probeList, true);
  }

  global.PolyerisNPCMoves = { MAX_MOVES, makeMoveList, generateLegalActions, hasAnyLegalAction };
})(typeof window !== 'undefined' ? window : globalThis);
