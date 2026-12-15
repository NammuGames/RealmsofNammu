/**
 * @fileoverview Polyeris/cells/Polyeris_NPC_Brain.js - Era 4 Grand Champion Polyeris AI (Set_87)
 * @description Implements the 18-Gene Zero-Redundancy Grandmaster Brain (Gen 51-52 Set_87 Champ_LightTrdEmp):
 *   11 Core: OC, SEE, CK, R, D, PR, RC, KM, T, MP, P2 | 2 Era 3: DEV, SWM | 5 Era 4 Pers: PHX, HNT, BLZ, EMP, TRD
 *   All 10 Engine Fixes: SEE minimax, full attack/2-step SEE, hanging-piece risk, bluff-free reply, Desperado,
 *   symmetric 1v1 3-ply ctr, L5+ mate rescue, Queen-Succession/27-pt life awareness, L6 quiet-mate defense +
 *   rescueDefense, and Anti-Promotion awareness + concave per-piece mobility & 3-move loop guard.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const G = global.PolyerisNPCGeo, M = global.PolyerisNPCMoves, A = global.PolyerisNPCAltGenes;
  if (!G || !M || !A) { console.error('[Polyeris_NPC_Brain] Missing Geo/Moves/AltGenes.'); return; }
  const { EMPTY, PAWN, BARD, KNIGHT, LANCE, ROOK, WITCH, MAGE, QUEEN, KING, PIECE_VALUES, RECRUIT_COSTS } = G;
  const LEVEL_PROFILES = A.LEVEL_PROFILES, MAX_ROLE_BONUS = 2.5;

  const hexDist2 = (q1, r1, q2, r2) => { const dq = q2 - q1, dr = r2 - r1; return ((dq >= 0 && dr >= 0) || (dq <= 0 && dr <= 0)) ? (Math.abs(dq) + Math.abs(dr)) : Math.max(Math.abs(dq), Math.abs(dr)); };
  const sortAsc = (arr, len) => { for (let i = 1; i < len; i++) { const v = arr[i]; let j = i - 1; while (j >= 0 && arr[j] > v) { arr[j + 1] = arr[j]; j--; } arr[j + 1] = v; } };
  const sortPairsDesc = (sc, ids, len) => { for (let i = 1; i < len; i++) { const s = sc[i], id = ids[i]; let j = i - 1; while (j >= 0 && sc[j] < s) { sc[j + 1] = sc[j]; ids[j + 1] = ids[j]; j--; } sc[j + 1] = s; ids[j + 1] = id; } };

  class PolyerisNPCBrain {
    constructor() {
      this._moves0 = M.makeMoveList(); this._moves1 = M.makeMoveList(); this._moves2 = M.makeMoveList();
      this._scores = new Float32Array(M.MAX_MOVES);
      this._topIdx = new Int32Array(24); this._topVal = new Float32Array(24);
      this._candIdx = new Int32Array(24); this._candScore = new Float32Array(24);
      this._targetMult = new Float32Array(6); this._oppPieces = new Uint8Array(6);
      this._kingHunger = new Float32Array(6); this._matBuf = new Int16Array(6);
      this._preyKing = -1; this._preyHunger = 0; this._matLead = 0; this._pFade = 1.0; this._aliveOpps = 1;
      this._myAtkCnt = new Uint8Array(235); this._myMinAtk = new Uint8Array(235);
      this._enAtkCnt = new Uint8Array(235); this._enMinAtk = new Uint8Array(235);
      this._enMaxMult = new Float32Array(235); this._roleBonus = new Float32Array(235);
      this._seeOwn = new Uint8Array(16); this._seeEn = new Uint8Array(16); this._seeGains = new Int16Array(18);
      this._repOut = { bestOff: 0, mateThreat: false, bestMi: -1 };
      this._conq = {
        zone: -1, entry: -1, nextStep: -1, val: 0, tombVal: 0, dist: 99, danger: 0,
        blockZone: -1, blockEntry: -1, blockVal: 0, zoneTombVals: new Int16Array(6), _tmpVals: new Int16Array(6)
      };
    }

    _prepareTargets(board, slot, pr) {
      const mult = this._targetMult, n = board.playerCount, matBuf = this._matBuf, oppP = this._oppPieces;
      mult.fill(1.0); matBuf.fill(0); oppP.fill(0); this._kingHunger.fill(1.0);
      let nextAlive = -1, secondAlive = -1;
      for (let step = 1; step < n; step++) {
        const s = board.turnOrder[(board.turnCursor + step) % n];
        if (!board.eliminated[s]) {
          if (nextAlive < 0) nextAlive = s;
          else if (secondAlive < 0) { secondAlive = s; break; }
        }
      }
      const N = board.geo.N, own = board.owner, pce = board.piece, brd = board.bard, tmb = board.tomb;
      for (let t = 0; t < N; t++) {
        const p = pce[t];
        if (p === EMPTY || tmb[t]) continue;
        const o = own[t];
        if (o >= 0 && !board.eliminated[o]) {
          matBuf[o] += PIECE_VALUES[p] + (brd[t] ? 3 : 0);
          if (p !== KING) oppP[o]++;
        }
      }
      const usePts = !!board.rules.recruiting;
      const myMat = matBuf[slot] + (usePts ? board.points[slot] : 0);
      let leader = -1, bestM = -1, aliveOpps = 0, totOppP = 0;
      this._preyKing = -1; this._preyHunger = 0;
      for (let i = 0; i < n; i++) {
        const s = board.turnOrder[i]; if (s === slot || board.eliminated[s]) continue;
        aliveOpps++;
        const mat = matBuf[s] + (usePts ? board.points[s] : 0), pCnt = oppP[s]; totOppP += pCnt;
        const matEdge = myMat - mat, leadBoost = matEdge >= 10 ? Math.min(1.5, (matEdge - 8) * 0.05) : 0;
        const hunger = (pCnt <= 1 ? 3.2 : (pCnt <= 3 ? 2.3 : (pCnt <= 6 ? 1.5 : 0.8))) + leadBoost + (board.quietTurns >= n * 5 ? 0.45 : 0);
        this._kingHunger[s] = hunger;
        if (board.kingTile[s] >= 0 && hunger > this._preyHunger) { this._preyHunger = hunger; this._preyKing = board.kingTile[s]; }
        if (mat > bestM) { bestM = mat; leader = s; }
      }
      this._matLead = bestM >= 0 ? (myMat - bestM) : 0;
      this._aliveOpps = aliveOpps;
      this._pFade = (pr.P2 > 0 && A) ? A.calcPFade(board, totOppP, aliveOpps) : 1.0;
      if (pr.T > 0) {
        const tNext = 1 + 0.22 * pr.T, tLead = 1 + 0.16 * pr.T;
        for (let i = 0; i < n; i++) {
          const s = board.turnOrder[i]; if (s === slot || board.eliminated[s]) continue;
          let k = 1.0;
          if (s === nextAlive) k *= tNext;
          if (s === leader) k *= tLead;
          mult[s] = k;
        }
      }
      return { nextAlive, secondAlive, aliveOpps };
    }

    _analyzeBoard(board, slot, pr) {
      const geo = board.geo, N = geo.N, own = board.owner, pce = board.piece, brd = board.bard, tmb = board.tomb;
      const adj = geo.adjStep, diag = geo.diagStep, kn = geo.knightNext, fwd = geo.fwdStep;
      const myCnt = this._myAtkCnt, myMin = this._myMinAtk, enCnt = this._enAtkCnt, enMin = this._enMinAtk;
      const enMult = this._enMaxMult, role = this._roleBonus, tMult = this._targetMult;

      for (let i = 0; i < N; i++) { myCnt[i] = 0; myMin[i] = 99; enCnt[i] = 0; enMin[i] = 99; enMult[i] = 1.0; role[i] = 0; }
      let mobScore = 0, kingPress = 0;
      const fullDiag = !!board.rules.forwardLongDiagonals;

      for (let from = 0; from < N; from++) {
        const p = pce[from];
        if (p === EMPTY || tmb[from]) continue;
        const o = own[from];
        if (board.eliminated[o]) continue;
        const isMine = (o === slot), pVal = PIECE_VALUES[p], z = board.homeZone[o]; let pMob = 0;
        const diagBlk = fullDiag ? 0 : geo.fwdBackDiagMask[z], oppM = isMine ? 1.0 : tMult[o];

        const hitTile = (to, atkVal) => {
          const tp = pce[to];
          if (tp === EMPTY) {
            if (isMine) { myCnt[to]++; if (atkVal < myMin[to]) myMin[to] = atkVal; pMob += 0.28 + geo.tileCenter[to] * 0.45; }
            else { enCnt[to]++; if (atkVal < enMin[to]) enMin[to] = atkVal; if (oppM > enMult[to]) enMult[to] = oppM; }
            return 1;
          }
          if (tmb[to]) return 0;
          if (isMine) {
            if (own[to] === slot) { myCnt[to]++; if (atkVal < myMin[to]) myMin[to] = atkVal; }
            else if (tp === KING) { kingPress += 18.0 * tMult[own[to]]; role[from] += 1.2; }
            else { myCnt[to]++; if (atkVal < myMin[to]) myMin[to] = atkVal; role[from] += PIECE_VALUES[tp] * 0.16; }
          } else {
            if (own[to] === slot && tp === KING) kingPress -= 16.0 * oppM;
            else { enCnt[to]++; if (atkVal < enMin[to]) enMin[to] = atkVal; if (oppM > enMult[to]) enMult[to] = oppM; }
          }
          return 0;
        };

        const scanRays = (stepArr, blkMask, val) => {
          for (let d = 0; d < 6; d++) {
            if ((blkMask & (1 << d)) !== 0) continue;
            let cur = stepArr[from * 6 + d];
            while (cur >= 0) { if (hitTile(cur, val) === 0) break; cur = stepArr[cur * 6 + d]; }
          }
        };
        const scanKnights = (val) => { const kb = from * 12; for (let k = 0; k < 12; k++) { const to = kn[kb + k]; if (to >= 0) hitTile(to, val); } };
        const scanPawn = (val) => {
          const b = (z * N + from) * 2, s1L = fwd[b], s1R = fwd[b + 1];
          const eL = s1L >= 0 && hitTile(s1L, val) === 1, eR = s1R >= 0 && hitTile(s1R, val) === 1;
          if (eL) { const tLL = fwd[(z * N + s1L) * 2]; if (tLL >= 0) hitTile(tLL, val); }
          if (eR) { const tRR = fwd[(z * N + s1R) * 2 + 1]; if (tRR >= 0) hitTile(tRR, val); }
          if (eL || eR) { const tC = eL ? fwd[(z * N + s1L) * 2 + 1] : fwd[(z * N + s1R) * 2]; if (tC >= 0) hitTile(tC, val); }
        };

        if (p === PAWN || p === BARD) scanPawn(pVal);
        else if (p === KNIGHT) scanKnights(pVal);
        else if (p === LANCE) scanRays(diag, diagBlk, pVal);
        else if (p === ROOK) scanRays(adj, 0, pVal);
        else if (p === WITCH) { scanKnights(pVal); scanRays(diag, diagBlk, pVal); }
        else if (p === MAGE) { scanKnights(pVal); scanRays(adj, 0, pVal); }
        else if (p === QUEEN) { scanRays(adj, 0, pVal); scanRays(diag, diagBlk, pVal); }
        else if (p === KING) {
          for (let d = 0; d < 6; d++) {
            const a = adj[from * 6 + d]; if (a >= 0) hitTile(a, pVal);
            const g = diag[from * 6 + d]; if (g >= 0) hitTile(g, pVal);
          }
        }
        if (brd[from] && p !== PAWN && p !== BARD) scanPawn(PIECE_VALUES[BARD]);
        if (isMine && pMob > 0) mobScore += Math.sqrt(pMob * 3.6);
      }

      let riskScore = 0, defScore = 0, threatScore = 0;
      const myKing = board.kingTile[slot];
      for (let i = 0; i < N; i++) {
        const p = pce[i]; if (p === EMPTY || tmb[i]) continue;
        const o = own[i]; if (board.eliminated[o]) continue;
        const baseV = PIECE_VALUES[p] + (brd[i] ? 3 : 0);
        if (o === slot) {
          const effV = baseV + Math.min(MAX_ROLE_BONUS, role[i] + (enCnt[i] > 0 && myCnt[i] > 0 ? 0.45 : 0));
          if (p !== KING && enCnt[i] > 0) {
            if (myCnt[i] === 0 || enCnt[i] > myCnt[i]) riskScore -= effV * 14.0 * enMult[i];
            else if (enMin[i] < effV) riskScore -= (effV - enMin[i] + 0.5) * 14.0 * enMult[i];
            else defScore += Math.min(effV, 5) * 2.2;
          }
          if (pr.D > 0 && myKing >= 0 && i !== myKing) {
            const kb = myKing * 6;
            for (let d = 0; d < 6; d++) if (adj[kb + d] === i) { defScore += 2.6; break; }
          }
        } else if (p !== KING && myCnt[i] > 0) {
          const tm = tMult[o];
          if (enCnt[i] === 0 || myCnt[i] > enCnt[i]) threatScore += baseV * 3.8 * tm;
          else if (myMin[i] < baseV) threatScore += (baseV - myMin[i] + 0.5) * 5.2 * tm;
          else threatScore += baseV * 0.7 * tm;
        }
      }
      if (pr.CK > 0) {
        for (let i = 0; i < board.playerCount; i++) {
          const opp = board.turnOrder[i]; if (opp === slot || board.eliminated[opp]) continue;
          const kt = board.kingTile[opp]; if (kt < 0) continue;
          const hunger = this._kingHunger[opp], tm = tMult[opp];
          let openEsc = 0, cutOff = 0;
          for (let d = 0; d < 6; d++) {
            const n1 = adj[kt * 6 + d], n2 = diag[kt * 6 + d];
            if (n1 >= 0 && pce[n1] === EMPTY && myCnt[n1] === 0) openEsc++; else cutOff++;
            if (n2 >= 0 && pce[n2] === EMPTY && myCnt[n2] === 0) openEsc++; else cutOff++;
          }
          kingPress += (cutOff * 2.2 * hunger + (openEsc <= 2 ? (3 - openEsc) * 14.0 * hunger : 0)) * tm;
          if (hunger >= 1.5) kingPress += (1.0 - geo.tileCenter[kt]) * 14.0 * hunger * tm;
        }
      }
      const swmScore = (pr.SWM > 0 && A) ? A.scoreSwarmBoard(board, slot, myCnt, enCnt, pr, this._pFade) : 0;
      const persScore = ((pr.PHX > 0 || pr.HNT > 0 || pr.TRD > 0 || pr.PR > 0) && A) ? A.scorePersBoard(board, slot, myCnt, enCnt, this._kingHunger, tMult, pr, this._pFade, this._aliveOpps) : 0;
      return riskScore * pr.R + defScore * pr.D + threatScore * pr.OC + kingPress * pr.CK + mobScore * (pr.P2 * this._pFade) + swmScore + persScore;
    }

    _evalSEE(board, slot, toTile, movingVal, capturedVal, maxDepth) {
      if (maxDepth <= 0) return capturedVal;
      const geo = board.geo, N = geo.N, own = board.owner, pce = board.piece, brd = board.bard, tmb = board.tomb;
      const adj = geo.adjStep, diag = geo.diagStep, kn = geo.knightNext, rev = geo.revFwdStep;
      const ownL = this._seeOwn, enL = this._seeEn;
      let nOwn = 0, nEn = 0;
      const addAtk = (ti, val) => {
        if (ti < 0 || tmb[ti]) return;
        const o = own[ti];
        if (o < 0 || board.eliminated[o]) return;
        if (o === slot) { if (nOwn < 16) ownL[nOwn++] = val; } else if (nEn < 16) enL[nEn++] = val;
      };
      for (let d = 0; d < 6; d++) {
        let cur = adj[toTile * 6 + d], dist = 1;
        while (cur >= 0) {
          const p = pce[cur];
          if (p !== EMPTY) { if (!tmb[cur] && (p === ROOK || p === MAGE || p === QUEEN || (dist === 1 && p === KING))) addAtk(cur, PIECE_VALUES[p]); break; }
          cur = adj[cur * 6 + d]; dist++;
        }
        cur = diag[toTile * 6 + d]; dist = 1;
        while (cur >= 0) {
          const p = pce[cur];
          if (p !== EMPTY) {
            if (!tmb[cur]) {
              const okDiag = board.rules.forwardLongDiagonals || ((geo.fwdBackDiagMask[board.homeZone[own[cur]]] & (1 << d)) === 0);
              if ((dist === 1 && p === KING) || (okDiag && (p === LANCE || p === WITCH || p === QUEEN))) addAtk(cur, PIECE_VALUES[p]);
            }
            break;
          }
          cur = diag[cur * 6 + d]; dist++;
        }
      }
      const kb = toTile * 12;
      for (let k = 0; k < 12; k++) {
        const cur = kn[kb + k];
        if (cur >= 0 && !tmb[cur] && (pce[cur] === KNIGHT || pce[cur] === WITCH || pce[cur] === MAGE)) addAtk(cur, PIECE_VALUES[pce[cur]]);
      }
      const addPawn = (ti, s) => { if (ti >= 0 && own[ti] === s && !tmb[ti] && (pce[ti] === PAWN || pce[ti] === BARD || brd[ti])) addAtk(ti, pce[ti] === PAWN ? 1 : 2); };
      for (let i = 0; i < board.playerCount; i++) {
        const s = board.turnOrder[i]; if (board.eliminated[s]) continue;
        const hz = board.homeZone[s], rb = (hz * N + toTile) * 2, a = rev[rb], b = rev[rb + 1];
        const eA = a >= 0 && pce[a] === EMPTY, eB = b >= 0 && pce[b] === EMPTY;
        if (!eA) addPawn(a, s); else addPawn(rev[(hz * N + a) * 2], s);
        if (!eB) addPawn(b, s); else addPawn(rev[(hz * N + b) * 2 + 1], s);
        if (eA || eB) addPawn(eA ? rev[(hz * N + a) * 2 + 1] : rev[(hz * N + b) * 2], s);
      }
      if (nEn === 0) return capturedVal;
      sortAsc(ownL, nOwn); sortAsc(enL, nEn);
      const gains = this._seeGains;
      gains[0] = capturedVal;
      let gLen = 1, onTile = movingVal, oi = 0, ei = 0, side = 1;
      const lim = Math.min(maxDepth, nOwn + nEn, 17);
      for (let step = 0; step < lim; step++) {
        if (side === 1) { if (ei >= nEn) break; gains[gLen] = onTile - gains[gLen - 1]; gLen++; onTile = enL[ei++]; }
        else { if (oi >= nOwn) break; gains[gLen] = onTile - gains[gLen - 1]; gLen++; onTile = ownL[oi++]; }
        side ^= 1;
      }
      for (let k = gLen - 1; k > 0; k--) { const ng = -gains[k]; if (ng < gains[k - 1]) gains[k - 1] = ng; }
      return gains[0];
    }

    _preScoreMove(board, slot, from, to, meta, extra, pr) {
      const geo = board.geo, pce = board.piece, brd = board.bard, own = board.owner;
      const pType = meta & 15, mode = (meta >> 4) & 3;
      const isCap = (meta & 64) !== 0, isEP = (meta & 128) !== 0, isCastle = (meta & 512) !== 0;
      const isRecruit = (meta & 2048) !== 0, isRescue = (meta & 4096) !== 0, promoType = (meta >> 13) & 15;
      const movVal = PIECE_VALUES[pType] + (mode === 1 && from >= 0 && brd[from] ? 3 : 0);

      if (isRescue) return 5000 + geo.tileDepth[to] * 4 * Math.max(pr.D, 0.8);
      if (isRecruit) {
        const val = PIECE_VALUES[pType], ptsLeft = board.points[slot] - RECRUIT_COSTS[pType], safeRec = this._enAtkCnt[to] === 0;
        let sc = (val * 12.0 + (board.inCheck[slot] ? 60 : 0) - (ptsLeft < 6 ? 4 : 0)) * pr.RC + geo.tileDepth[to] * 1.4 * pr.D;
        if (!safeRec) sc -= val * 22.0 * pr.R;
        if (pr.EMP > 0 && A) sc += A.scorePersMove(board, slot, -1, to, pType, false, 0, safeRec, true, this._myAtkCnt, -1, 0, this._matLead, this._aliveOpps, this._pFade, pr);
        return sc;
      }

      let score = 0, capVal = 0, tgtMult = 1.0;
      if (isCap) {
        if (isEP && extra >= 0) { capVal = brd[extra] ? PIECE_VALUES[BARD] : PIECE_VALUES[pce[extra]]; tgtMult = this._targetMult[own[extra]] || 1.0; }
        else if (pce[to] !== EMPTY) { capVal = PIECE_VALUES[pce[to]] + (brd[to] ? 3 : 0); tgtMult = this._targetMult[own[to]] || 1.0; }
        if (pr.OC > 0) score += capVal * 22.0 * pr.OC * tgtMult;
      }
      const fHang = from >= 0 && this._enAtkCnt[from] > 0 && (this._myAtkCnt[from] === 0 || this._enMinAtk[from] < movVal || this._enAtkCnt[from] > this._myAtkCnt[from]);
      const fLoss = !fHang ? 0 : ((this._myAtkCnt[from] === 0 || this._enAtkCnt[from] > this._myAtkCnt[from]) ? movVal : Math.max(0, movVal - this._enMinAtk[from]));
      let safeTo = (this._enAtkCnt[to] === 0);
      if (!safeTo || isEP) {
        if (pr.SEE > 0 && pr.seeDepth > 0) {
          const info = board.makeMove(slot, from, to, meta, extra);
          const seeNet = this._evalSEE(board, slot, to, movVal, capVal, pr.seeDepth);
          board.unmakeMove(info);
          const rawL = capVal - seeNet, desp = fHang && isCap && rawL > 0;
          score -= (desp ? Math.max(0, rawL - fLoss) : rawL) * (21.0 * pr.SEE + (pr.EMP > 0 ? 4.0 * pr.EMP : 0) + (pr.TRD > 0 ? (this._aliveOpps >= 2 ? 5.5 : 2.0) * pr.TRD : 0)) + (desp ? 10.0 : 0);
          if (seeNet >= capVal) safeTo = true;
        } else if (this._enMinAtk[to] < movVal || this._enAtkCnt[to] > this._myAtkCnt[to]) {
          score -= Math.max(0, movVal - capVal) * 14.0 * pr.R;
        }
      }
      if (pr.D > 0 && fHang && safeTo) score += movVal * 12.0 * pr.D;
      if (pr.DEV > 0 && A) score += A.scoreDevMove(board, slot, pType, from, to, safeTo, isCap, this._myAtkCnt, pr, this._pFade);
      if (promoType > 0) {
        if (pr.PR > 0) score += (PIECE_VALUES[promoType] - PIECE_VALUES[pType]) * 24.0 * pr.PR;
      } else if (pr.PR > 0 && !(mode === 1 && from >= 0 && brd[from])) {
        const fairy = !!board.rules.fairyPieces;
        const canPromo = board.rules.promotionMode === 1 ? (pType === PAWN || (pType === BARD && fairy)) : (pType !== KING && pType !== QUEEN && !(board.rules.queenSuccession && board.queenCount[slot] > 0 && pType === (fairy ? MAGE : ROOK)));
        if (canPromo) {
          const hz = board.homeZone[slot], adv = geo.zoneAdvScore[hz * geo.N + to] - geo.zoneAdvScore[hz * geo.N + from];
          if (adv > 0) score += adv * (pType <= BARD ? 22.0 : 9.0) * pr.PR;
        }
      }
      if (isCastle) score += 22.0 * pr.D;
      if (pr.KM > 0 && board.rules.kingMigration) {
        const cq = this._conq;
        if (pType === KING) {
          const tz = geo.tileZone[to];
          if (tz >= 0 && tz !== board.homeZone[slot] && board.zoneState[tz] !== 1) {
            const tv = cq.zoneTombVals[tz] || 0;
            const rawBon = board.zoneState[tz] === 2 ? (12.0 + tv * 5.2) : 10.0;
            score += (rawBon - (this._myAtkCnt[to] === 0 && tv < 6 ? 10.0 : 0)) * pr.KM;
          } else if (cq.zone >= 0 && cq.val >= 2.2 && (cq.danger <= 1.2 || this._myAtkCnt[to] >= 1)) {
            const eq = geo.tileQ[cq.entry], er = geo.tileR[cq.entry];
            if (hexDist2(geo.tileQ[to], geo.tileR[to], eq, er) < hexDist2(geo.tileQ[from], geo.tileR[from], eq, er)) {
              score += Math.min(18.0, cq.val * 2.2) * pr.KM;
            }
          }
        } else {
          if (cq.zone >= 0 && cq.tombVal >= 5 && cq.nextStep >= 0 && hexDist2(geo.tileQ[to], geo.tileR[to], geo.tileQ[cq.nextStep], geo.tileR[cq.nextStep]) <= 1) {
            score += Math.min(12.0, cq.tombVal * 0.45) * (this._enAtkCnt[to] > 0 ? 1.35 : 0.85) * pr.KM;
          }
          if (cq.blockZone >= 0 && cq.blockEntry >= 0 && (geo.tileZone[to] === cq.blockZone || hexDist2(geo.tileQ[to], geo.tileR[to], geo.tileQ[cq.blockEntry], geo.tileR[cq.blockEntry]) <= 2)) {
            score += Math.min(14.0, cq.blockVal * 1.1) * pr.KM;
          }
        }
      }
      if (this._preyKing >= 0 && this._preyHunger >= 1.35 && pr.CK > 0) {
        const pkq = geo.tileQ[this._preyKing], pkr = geo.tileR[this._preyKing];
        const dd = hexDist2(geo.tileQ[from], geo.tileR[from], pkq, pkr) - hexDist2(geo.tileQ[to], geo.tileR[to], pkq, pkr);
        if (dd > 0) score += dd * (pType > PAWN ? 5.2 : 2.0) * this._preyHunger * pr.CK;
      }
      if ((pr.PHX > 0 || pr.HNT > 0 || pr.BLZ > 0 || pr.EMP > 0 || pr.TRD > 0 || pr.PR > 0) && A) {
        score += A.scorePersMove(board, slot, from, to, pType, isCap, capVal, safeTo, false, this._myAtkCnt, this._preyKing, this._preyHunger, this._matLead, this._aliveOpps, this._pFade, pr);
      }
      if (A) score += A.scoreLoopPenalty(board, slot, from, to, pType, isCap, promoType);
      return score + (geo.tileCenter[to] - geo.tileCenter[from]) * 7.5 * (pr.P2 * this._pFade);
    }

    _extractTopK(count, k) {
      const lim = Math.min(count, k), scores = this._scores, tIdx = this._topIdx, tVal = this._topVal;
      let filled = 0;
      for (let i = 0; i < count; i++) {
        const sc = scores[i];
        if (filled >= lim && sc <= tVal[lim - 1]) continue;
        let pos = filled < lim ? filled++ : (lim - 1);
        while (pos > 0 && sc > tVal[pos - 1]) { tVal[pos] = tVal[pos - 1]; tIdx[pos] = tIdx[pos - 1]; pos--; }
        tVal[pos] = sc; tIdx[pos] = i;
      }
      return filled;
    }

    _bestOppReply(board, oppSlot, actorSlot, mvs, chkQuiet) {
      const out = this._repOut;
      out.bestOff = 0; out.mateThreat = false; out.bestMi = -1;
      const cnt = M.generateLegalActions(board, oppSlot, mvs, false);
      if (cnt === 0) return out;
      const buf = mvs.buf, pce = board.piece, brd = board.bard, own = board.owner;
      for (let i = 0; i < cnt; i++) {
        const o = i * 4, from = buf[o], to = buf[o + 1], meta = buf[o + 2], extra = buf[o + 3];
        const isCap = (meta & 64) !== 0, promo = (meta >> 13) & 15;
        let off = 0;
        if (isCap) {
          const isEP = (meta & 128) !== 0 && extra >= 0, tgtOwn = isEP ? own[extra] : own[to];
          const capV = isEP ? (brd[extra] ? 2 : PIECE_VALUES[pce[extra]]) : (PIECE_VALUES[pce[to]] + (brd[to] ? 3 : 0));
          const attV = PIECE_VALUES[meta & 15] + (((meta >> 4) & 3) === 1 && brd[from] ? 3 : 0);
          const netV = (tgtOwn === actorSlot && board.isSquareAttackedBy(to, actorSlot)) ? Math.max(0, capV - attV) : capV;
          off += netV * (tgtOwn === actorSlot ? 22.0 : 8.0);
        }
        if (promo > 0) off += Math.max(1.5, PIECE_VALUES[promo] - PIECE_VALUES[meta & 15]) * 28.0;
        if (off > out.bestOff) { out.bestOff = off; out.bestMi = i; }
        if (board.kingTile[actorSlot] >= 0 && (chkQuiet || isCap || promo > 0 || off >= 18)) {
          const info = board.makeMove(oppSlot, from, to, meta, extra);
          const mate = board.isKingInCheck(actorSlot) && !M.hasAnyLegalAction(board, actorSlot);
          const hasLife = mate && ((board.rules.queenSuccession && board.queenCount[actorSlot] > 0) || (board.rules.recruiting && board.points[actorSlot] >= RECRUIT_COSTS[KING]));
          board.unmakeMove(info);
          if (mate) {
            if (!hasLife) { out.bestOff = 9000; out.mateThreat = true; out.bestMi = i; return out; }
            if (250 > out.bestOff) { out.bestOff = 250; out.bestMi = i; }
          }
        }
      }
      return out;
    }

    chooseAction(board, slot, level = 3, profileOverride = null) {
      const pr = profileOverride || LEVEL_PROFILES[Math.max(0, Math.min(5, (Math.round(level) || 3) - 1))];
      const mvs = this._moves0, cnt = M.generateLegalActions(board, slot, mvs, true);
      if (cnt === 0) return null;
      const buf = mvs.buf;
      const unpack = (i) => ({ from: buf[i * 4], to: buf[i * 4 + 1], meta: buf[i * 4 + 2], extra: buf[i * 4 + 3] });
      if (cnt === 1) return unpack(0);

      const { nextAlive, secondAlive, aliveOpps } = this._prepareTargets(board, slot, pr);
      const beforeScore = this._analyzeBoard(board, slot, pr);
      if (pr.KM > 0 && board.rules.kingMigration) G.evalConquestPlan(board, slot, this._enAtkCnt, this._myAtkCnt, this._conq);
      else { this._conq.zone = -1; this._conq.blockZone = -1; }
      for (let i = 0; i < cnt; i++) {
        const o = i * 4;
        this._scores[i] = this._preScoreMove(board, slot, buf[o], buf[o + 1], buf[o + 2], buf[o + 3], pr);
      }
      if (pr.level >= 5 && pr.depth >= 2 && pr.CK > 0 && nextAlive >= 0 && A) A.rescueMates(board, slot, nextAlive, buf, cnt, this._scores, M);
      const nDelta = this._extractTopK(cnt, pr.deltaK);
      const candIdx = this._candIdx, candScore = this._candScore;
      for (let k = 0; k < nDelta; k++) {
        const mi = this._topIdx[k], o = mi * 4;
        const info = board.makeMove(slot, buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
        const afterScore = this._analyzeBoard(board, slot, pr);
        let checkBon = 0;
        if (nextAlive >= 0) {
          const chk = board.isKingInCheck(nextAlive);
          const oppLife = (board.rules.queenSuccession && board.queenCount[nextAlive] > 0) || (board.rules.recruiting && board.points[nextAlive] >= RECRUIT_COSTS[KING]);
          if (chk) {
            checkBon = 20.0 * pr.CK * this._targetMult[nextAlive];
            if (!M.hasAnyLegalAction(board, nextAlive)) checkBon += oppLife ? 130.0 : 4500.0;
          } else if (this._kingHunger[nextAlive] >= 2.0 && !M.hasAnyLegalAction(board, nextAlive)) {
            checkBon += oppLife ? 100.0 : 3200.0;
          }
        }
        board.unmakeMove(info);
        candIdx[k] = mi;
        candScore[k] = this._topVal[k] + (afterScore - beforeScore) * 0.55 + checkBon;
      }

      if (pr.depth <= 1 || nextAlive < 0) {
        if (pr.noise > 0) for (let k = 0; k < nDelta; k++) candScore[k] += (Math.random() * 2 - 1) * pr.noise;
        sortPairsDesc(candScore, candIdx, nDelta);
        let chosen = candIdx[0];
        if (pr.pool > 1 && nDelta > 1) {
          const lim = Math.min(pr.pool, nDelta), topS = candScore[0], gap = Math.max(15, pr.noise * 2.0);
          let valid = 1;
          for (let k = 1; k < lim; k++) { if (topS - candScore[k] <= gap) valid++; else break; }
          chosen = candIdx[Math.floor(Math.random() * valid)];
        }
        return unpack(chosen);
      }

      sortPairsDesc(candScore, candIdx, nDelta);
      const extraOpps = Math.max(0, aliveOpps - 1);
      let rawK = pr.topK;
      if (pr.MP > 0 && aliveOpps >= 4) rawK = Math.min(rawK, pr.level >= 6 ? 7 : (pr.level === 5 ? 4 : 2));
      else if (pr.MP > 0 && aliveOpps === 3) rawK = Math.min(rawK, pr.level >= 6 ? 8 : (pr.level === 5 ? 4 : 2));
      const nTop = Math.min(nDelta, Math.max(2, rawK));
      const baseRW = (pr.MP > 0 && aliveOpps >= 3) ? Math.min(pr.rw, 0.56) : pr.rw;
      const replyWt = Math.max(0.22, baseRW / (1 + 0.55 * pr.MP * extraOpps));

      const chkQ = pr.level >= 6;
      let bestMi = candIdx[0], bestVal = -1e9;
      for (let k = 0; k < nTop; k++) {
        const mi = candIdx[k], o = mi * 4;
        const info = board.makeMove(slot, buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
        const rep = this._bestOppReply(board, nextAlive, slot, this._moves1, chkQ);
        let val = rep.mateThreat ? (candScore[k] - 9000) : (candScore[k] - rep.bestOff * replyWt);
        if (pr.depth >= 3 && !rep.mateThreat) {
          if (secondAlive >= 0) {
            const rep2 = this._bestOppReply(board, secondAlive, slot, this._moves2, chkQ);
            val = rep2.mateThreat ? (val - 9000) : (val - rep2.bestOff * replyWt * 0.55);
          } else {
            const hasRep = rep.bestMi >= 0 && rep.bestOff >= 18;
            const rInfo = hasRep ? board.makeMove(nextAlive, this._moves1.buf[rep.bestMi * 4], this._moves1.buf[rep.bestMi * 4 + 1], this._moves1.buf[rep.bestMi * 4 + 2], this._moves1.buf[rep.bestMi * 4 + 3]) : null;
            const ctr = this._bestOppReply(board, slot, nextAlive, this._moves2, false);
            if (rInfo) board.unmakeMove(rInfo);
            val += (hasRep ? Math.min(rep.bestOff * 0.45, ctr.bestOff * 0.30) : (ctr.mateThreat ? 65 : 0)) * replyWt;
          }
        }
        board.unmakeMove(info);
        if (pr.noise > 0) val += (Math.random() * 2 - 1) * pr.noise;
        if (val > bestVal) { bestVal = val; bestMi = mi; }
      }
      if (chkQ && bestVal < -4000 && A) { const saved = A.rescueDefense(board, slot, nextAlive, buf, cnt, this._scores, this._moves1, M); if (saved >= 0) bestMi = saved; }
      return unpack(bestMi);
    }
  }

  global.PolyerisNPCBrainClass = PolyerisNPCBrain;
  global.POLYERIS_NPC_PROFILES = LEVEL_PROFILES;
})(typeof window !== 'undefined' ? window : globalThis);
