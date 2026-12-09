/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_NPC_AltGenes.js - Era 3 & Era 4 Strategic & Personality Genes
 * @description Clean, zero-dead-code gene evaluators for live Polyeris_1.0 (Set_87 Era 4 Grand Champion):
 *   Era 3 Core:  calcPFade, scoreDevMove, scoreSwarmBoard
 *   Era 4 Pers:  PHX (Pawn-Wall chains), HNT (King-Ring kill-net), BLZ (1v1/Classic tempo),
 *                EMP (FFA recruiting/conquest), TRD (FFA value-trade & partial pawn/mid-piece shield wall)
 *   Engine Fixes: Fix #7 rescueMates, Fix #8 Queen-Succession/27-pt Rescue awareness,
 *                 Fix #9 emergency rescueDefense (L6), Fix #10 Anti-Promotion awareness, Loop Guard.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const G = global.PolyerisNPCGeo;
  if (!G) {
    console.error('[Polyeris_NPC_AltGenes] PolyerisNPCGeo not found. Load Polyeris_NPC_Geo.js first.');
    return;
  }
  const { EMPTY, PAWN, BARD, KNIGHT, LANCE, ROOK, MAGE, QUEEN, KING, PIECE_VALUES } = G;

  const hexDist2 = (q1, r1, q2, r2) => {
    const dq = q2 - q1, dr = r2 - r1;
    return ((dq >= 0 && dr >= 0) || (dq <= 0 && dr <= 0)) ? (Math.abs(dq) + Math.abs(dr)) : Math.max(Math.abs(dq), Math.abs(dr));
  };

  // Smooth game-phase fade (1.0 opening -> 0.0 late endgame)
  function calcPFade(board, totOppP, aliveOpps) {
    const avgOppP = aliveOpps > 0 ? (totOppP / aliveOpps) : 0;
    const baseP = board.geo.full ? 18.0 : 12.0;
    return Math.max(0.0, Math.min(1.0, (avgOppP - 2.5) / (baseP - 2.5)));
  }

  // DEV (Move): Opening piece mobilization, pawn-wall support, sheltered majors & standoff tension breaker
  function scoreDevMove(board, slot, pType, from, to, safeTo, isCap, myAtkCnt, pr, pFade) {
    if (from < 0 || !pr.DEV) return 0;
    const w = pr.DEV, unmoved = !board.moved[from], phase = 0.40 + 0.60 * pFade;
    let sc = 0;
    if (unmoved && safeTo) {
      if (pType >= KNIGHT && pType <= MAGE) sc += 16.0 * phase * w;
      else if (pType === QUEEN) sc += 11.0 * phase * w;
      else if (pType <= BARD) sc += 7.0 * phase * w;
    } else if (pType <= BARD) {
      if (myAtkCnt[to] >= 1 && safeTo) sc += 5.5 * w;
      else if (!isCap && myAtkCnt[to] === 0) sc -= 7.0 * w;
    }
    const geo = board.geo;
    if (safeTo && pType >= KNIGHT && pType <= QUEEN) {
      if (myAtkCnt[to] >= 1) {
        if (geo.tileCenter[to] > geo.tileCenter[from]) sc += 6.0 * w;
      } else if (!isCap && pType >= ROOK && geo.tileCenter[to] >= 0.40) {
        sc -= 8.0 * w;
      }
    }
    const qStart = board.playerCount * 6;
    if (board.quietTurns >= qStart) {
      const tension = Math.min(1.0, (board.quietTurns - qStart + 2) / (board.playerCount * 12));
      if (isCap) sc += 14.0 * tension;
      else if (pType <= BARD && safeTo) sc += 10.0 * tension;
      else if (pType >= ROOK && from === board.lastTo[slot]) sc -= 12.0 * tension;
    }
    return sc;
  }

  // SWM (Board): Mutual backup (pawn walls + 2-3 power pieces), multi-piece overlap territory & focus-fire
  function scoreSwarmBoard(board, slot, myCnt, enCnt, pr, pFade) {
    const swmW = pr.SWM || 0;
    if (swmW <= 0) return 0;
    const qStart = board.playerCount * 6;
    const tension = board.quietTurns >= qStart ? Math.min(1.0, (board.quietTurns - qStart + 2) / (board.playerCount * 12)) : 0;
    const phase = (0.40 + 0.60 * (pFade !== undefined ? pFade : 1.0)) * (1.0 - 0.50 * tension);
    const geo = board.geo, N = geo.N, own = board.owner, pce = board.piece, tmb = board.tomb, mov = board.moved;
    const tc = geo.tileCenter, tz = geo.tileZone, hz = board.homeZone[slot];
    let swm = 0;
    for (let i = 0; i < N; i++) {
      const mc = myCnt[i];
      if (mc === 0) continue;
      const p = pce[i];
      if (p === EMPTY) {
        if (mc >= 2 && (tc[i] >= 0.30 || (tz[i] >= 0 && tz[i] !== hz))) {
          const ov = Math.min(3, mc) - 1;
          swm += ov * (1.35 + tc[i] * 2.0 + (enCnt[i] > 0 && mc >= enCnt[i] ? 1.15 : 0));
        }
      } else if (!tmb[i]) {
        if (own[i] === slot) {
          if (p <= BARD) swm += mov[i] ? 3.6 : 2.4;
          else if (p >= KNIGHT && p <= QUEEN) {
            if (mov[i]) swm += 3.4 + (mc >= 2 ? 1.4 : 0);
            else swm += 0.8;
          }
        } else if (mc >= 2 && !board.eliminated[own[i]]) {
          swm += (Math.min(3, mc) - 1) * (2.8 + PIECE_VALUES[p] * 0.45);
        }
      }
    }
    return swm * swmW * phase;
  }

  // Era 4 Personality + Anti-Promotion Board Evaluator: PHX + HNT + TRD + Enemy Promotion Defense (PR)
  function scorePersBoard(board, slot, myCnt, enCnt, kingHunger, tMult, pr, pFade, aliveOpps) {
    const phxW = pr.PHX || 0, hntW = pr.HNT || 0, trdW = pr.TRD || 0, prW = pr.PR || 0;
    if (phxW <= 0 && hntW <= 0 && trdW <= 0 && prW <= 0) return 0;
    const geo = board.geo, N = geo.N, own = board.owner, pce = board.piece, tmb = board.tomb, mov = board.moved;
    let sc = 0;

    if (phxW > 0) {
      let phx = 0;
      const hz = board.homeZone[slot], advArr = geo.zoneAdvScore;
      for (let i = 0; i < N; i++) {
        if (own[i] !== slot || pce[i] === EMPTY || tmb[i]) continue;
        const p = pce[i], mc = myCnt[i];
        if (p <= BARD && mov[i]) {
          if (mc >= 1) phx += 2.8 + advArr[hz * N + i] * 4.5;
        } else if (p >= ROOK && p <= QUEEN && mov[i]) {
          if (mc >= 1) phx += 2.4;
          else if (enCnt[i] > 0) phx -= 3.5;
        }
      }
      sc += phx * phxW * (0.55 + 0.45 * pFade);
    }

    if (hntW > 0) {
      let hnt = 0;
      const adj = geo.adjStep, diag = geo.diagStep;
      for (let i = 0; i < board.playerCount; i++) {
        const opp = board.turnOrder[i]; if (opp === slot || board.eliminated[opp]) continue;
        const kt = board.kingTile[opp]; if (kt < 0) continue;
        const mult = (kingHunger[opp] || 1.0) * (tMult[opp] || 1.0);
        let ringOv = 0;
        for (let d = 0; d < 6; d++) {
          const n1 = adj[kt * 6 + d], n2 = diag[kt * 6 + d];
          if (n1 >= 0 && myCnt[n1] >= 2) ringOv += (Math.min(3, myCnt[n1]) - 1);
          if (n2 >= 0 && myCnt[n2] >= 2) ringOv += (Math.min(3, myCnt[n2]) - 1) * 0.75;
        }
        hnt += ringOv * 4.2 * mult;
      }
      sc += hnt * hntW;
    }

    if (trdW > 0) {
      let trd = 0;
      const trdCtx = (aliveOpps >= 2) ? 1.0 : 0.35;
      const myKing = board.kingTile[slot], adj = geo.adjStep;
      for (let i = 0; i < N; i++) {
        if (own[i] !== slot || pce[i] === EMPTY || tmb[i]) continue;
        const p = pce[i], mc = myCnt[i], ec = enCnt[i];
        if (p <= BARD) {
          if (mc >= 1) trd += 1.9 + (ec > 0 ? 2.5 : 0);
        } else if (p >= KNIGHT && p <= LANCE) {
          if (mc >= 1) trd += 2.1 + (ec > 0 ? 2.2 : 0);
        } else if (p >= ROOK && p <= QUEEN) {
          if (mc >= 1 && ec <= mc) trd += 2.0;
          else if (ec > mc) trd -= 4.5;
        }
      }
      if (myKing >= 0) {
        const kb = myKing * 6;
        for (let d = 0; d < 6; d++) {
          const nb = adj[kb + d];
          if (nb >= 0 && own[nb] === slot && !tmb[nb] && pce[nb] !== EMPTY && pce[nb] <= LANCE && myCnt[nb] >= 1) trd += 2.4;
        }
      }
      sc += trd * trdW * trdCtx * (0.60 + 0.40 * pFade);
    }

    // Fix #10 — Anti-Promotion Defense: penalize unchallenged enemy pieces marching deep toward promotion
    if (prW > 0) {
      let ap = 0;
      const advArr = geo.zoneAdvScore, norm = board.rules.promotionMode === 1, fairy = !!board.rules.fairyPieces;
      const topTier = fairy ? MAGE : ROOK;
      for (let i = 0; i < N; i++) {
        const p = pce[i];
        if (p === EMPTY || tmb[i] || p === KING || p === QUEEN) continue;
        const o = own[i];
        if (o === slot || o < 0 || board.eliminated[o]) continue;
        if (norm ? (p !== PAWN && !(p === BARD && fairy)) : (board.rules.queenSuccession && board.queenCount[o] > 0 && p === topTier)) continue;
        const adv = advArr[board.homeZone[o] * N + i];
        if (adv >= 0.58) {
          const u = (adv - 0.55) / 0.45;
          const gain = norm ? ((board.rules.queenSuccession && board.queenCount[o] > 0) ? 5.5 : 8.0) : (p <= BARD ? 2.6 : 1.9);
          ap -= u * u * gain * (myCnt[i] >= 1 ? 10.0 : 16.0) * (tMult[o] || 1.0);
        }
      }
      sc += ap * prW;
    }
    return sc;
  }

  // Era 4 Personality Move Evaluator: PHX + HNT + BLZ + EMP + TRD + Anti-Promotion Capture Bounty
  function scorePersMove(board, slot, from, to, pType, isCap, capVal, safeTo, isRecruit, myAtkCnt, preyKing, preyHunger, matLead, aliveOpps, pFade, pr) {
    let sc = 0;
    const geo = board.geo;

    // PHX: Pawn-wall chain push & heavy-piece anchor discipline
    if (pr.PHX > 0 && !isRecruit && from >= 0) {
      if (pType <= BARD && safeTo) {
        const hz = board.homeZone[slot], adv = geo.zoneAdvScore[hz * geo.N + to] - geo.zoneAdvScore[hz * geo.N + from];
        if (adv > 0 && myAtkCnt[to] >= 1) sc += 9.0 * pr.PHX;
      } else if (pType >= ROOK && pType <= QUEEN && !isCap && myAtkCnt[to] === 0 && geo.tileCenter[to] >= 0.35) {
        sc -= 6.5 * pr.PHX;
      }
    }

    // HNT: Assassin king-ring closing convergence
    if (pr.HNT > 0 && !isRecruit && from >= 0 && preyKing >= 0 && pType !== KING) {
      const dd = hexDist2(geo.tileQ[from], geo.tileR[from], geo.tileQ[preyKing], geo.tileR[preyKing])
               - hexDist2(geo.tileQ[to], geo.tileR[to], geo.tileQ[preyKing], geo.tileR[preyKing]);
      if (dd > 0 && safeTo) {
        const closeBoost = (preyHunger >= 1.25 ? preyHunger : 0.75) + (matLead >= 10 ? 0.65 : 0);
        sc += dd * (pType > PAWN ? 4.4 : 2.2) * closeBoost * pr.HNT;
      }
    }

    // BLZ: Context-aware 1v1 / Classic vanguard tempo
    if (pr.BLZ > 0 && !isRecruit && from >= 0) {
      const blzCtx = (aliveOpps <= 1) ? 1.0 : ((!board.rules.recruiting && !board.rules.fullBoard) ? 0.80 : 0.22);
      if (isCap && safeTo) sc += capVal * 4.2 * blzCtx * pr.BLZ;
      else if (safeTo && !board.moved[from] && pType >= KNIGHT && pType <= QUEEN) sc += 7.5 * pFade * blzCtx * pr.BLZ;
      else if (safeTo && geo.tileCenter[to] > geo.tileCenter[from] && pType >= KNIGHT && pType <= QUEEN) sc += 4.0 * blzCtx * pr.BLZ;
    }

    // EMP: Context-aware FFA recruiting tempo & empire conquest scaling
    if (pr.EMP > 0) {
      const empCtx = (aliveOpps >= 3 || (board.rules.recruiting && board.rules.fullBoard)) ? 1.0 : ((board.rules.recruiting || board.rules.kingMigration) ? 0.65 : 0.20);
      if (isRecruit && safeTo) sc += (PIECE_VALUES[pType] || 1) * 5.2 * empCtx * pr.EMP;
      else if (!isRecruit && pType === KING && board.rules.kingMigration) {
        const tz = geo.tileZone[to];
        if (tz >= 0 && tz !== board.homeZone[slot] && board.zoneState[tz] === 2) sc += 16.0 * empCtx * pr.EMP;
      }
    }

    // TRD: Context-aware FFA value-favorable trade discipline & cheap/mid-piece defended shield
    if (pr.TRD > 0 && !isRecruit && from >= 0) {
      const trdCtx = (aliveOpps >= 2) ? 1.0 : 0.35;
      const movV = PIECE_VALUES[pType] || 1;
      if (isCap && safeTo && capVal > movV) sc += (capVal - movV) * 6.0 * trdCtx * pr.TRD;
      else if (!isCap && safeTo && pType <= LANCE && myAtkCnt[to] >= 1) sc += 3.5 * trdCtx * pr.TRD;
    }

    // Fix #10 — Anti-Promotion Capture Bounty: prioritize stopping deep enemy runners before they promote
    if (pr.PR > 0 && isCap && !isRecruit && to >= 0) {
      const tp = board.piece[to], toOwn = board.owner[to];
      if (tp !== EMPTY && tp !== KING && tp !== QUEEN && toOwn >= 0 && toOwn !== slot) {
        const norm = board.rules.promotionMode === 1, fairy = !!board.rules.fairyPieces;
        const canP = norm ? (tp === PAWN || (tp === BARD && fairy)) : !(board.rules.queenSuccession && board.queenCount[toOwn] > 0 && tp === (fairy ? MAGE : ROOK));
        if (canP) {
          const adv = geo.zoneAdvScore[board.homeZone[toOwn] * geo.N + to];
          if (adv >= 0.58) {
            const u = (adv - 0.55) / 0.45;
            sc += u * u * (norm ? 8.0 : 2.5) * 18.0 * pr.PR;
          }
        }
      }
    }
    return sc;
  }

  // Loop Guard: Breaks 2-move A<->B AND 3-move A->B->C->A perpetual check / Queen-orbit triangles
  function scoreLoopPenalty(board, slot, from, to, pType, isCap, promoType) {
    if (isCap || promoType > 0 || from < 0 || board.inCheck[slot]) return 0;
    if (from === board.lastTo[slot] && to === board.lastFrom[slot]) {
      return -(board.quietTurns >= 24 ? 68.0 : (board.quietTurns >= board.playerCount * 4 ? 32.0 : 14.0));
    }
    if (pType > BARD && board.quietTurns >= 8 && board.recentTo) {
      const rb = slot * 3;
      if (to === board.recentTo[rb] || to === board.recentTo[rb + 1] || to === board.recentTo[rb + 2]) {
        return -(board.quietTurns >= 24 ? 68.0 : 22.0);
      }
    }
    return 0;
  }

  // Fix #7 + #8: Rescue legal Checkmate-in-1s before deltaK pruning, distinguishing true lethal
  // checkmate (+4500) from non-lethal King-kill when opp has Queen Succession or 27-pt Rescue (+130)
  function rescueMates(board, slot, nextAlive, buf, cnt, scores, M) {
    if (nextAlive < 0 || board.kingTile[nextAlive] < 0) return;
    const qRule = !!board.rules.queenSuccession, recRule = !!board.rules.recruiting;
    for (let i = 0; i < cnt; i++) {
      const o = i * 4;
      const info = board.makeMove(slot, buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
      const isM = board.isKingInCheck(nextAlive) && !M.hasAnyLegalAction(board, nextAlive);
      const hasLife = isM && ((qRule && board.queenCount[nextAlive] > 0) || (recRule && board.points[nextAlive] >= 27));
      board.unmakeMove(info);
      if (isM) scores[i] += hasLife ? 130.0 : 4500.0;
    }
  }

  // Fix #9: Emergency mate-defense fallback when all L6 topK moves walk into a lethal Mate-in-1
  function rescueDefense(board, slot, nextAlive, buf, cnt, scores, mvsOpp, M) {
    if (nextAlive < 0 || board.kingTile[slot] < 0) return -1;
    const qRule = !!board.rules.queenSuccession, recRule = !!board.rules.recruiting;
    let bestMi = -1, bestSc = -1e9;
    for (let i = 0; i < cnt; i++) {
      if (scores[i] <= bestSc) continue;
      const o = i * 4;
      const info = board.makeMove(slot, buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
      const oCnt = M.generateLegalActions(board, nextAlive, mvsOpp, false);
      let lethal = false;
      const oBuf = mvsOpp.buf;
      for (let j = 0; j < oCnt; j++) {
        const oo = j * 4;
        const info2 = board.makeMove(nextAlive, oBuf[oo], oBuf[oo + 1], oBuf[oo + 2], oBuf[oo + 3]);
        const isM = board.isKingInCheck(slot) && !M.hasAnyLegalAction(board, slot);
        const hasLife = isM && ((qRule && board.queenCount[slot] > 0) || (recRule && board.points[slot] >= 27));
        board.unmakeMove(info2);
        if (isM && !hasLife) { lethal = true; break; }
      }
      board.unmakeMove(info);
      if (!lethal) { bestSc = scores[i]; bestMi = i; }
    }
    return bestMi;
  }

  // Era 4 Grand Champion Set_87 (Champ_LightTrdEmp — Gen 51-52 #1 Mixed, 88% 2P L6, 0 Fin/All upsets, 70% direct L6>L5)
  const LEVEL_PROFILES = Object.freeze([
    { level: 1, OC: 0.68, SEE: 0.00, CK: 0.42, R: 0.32, D: 0.38, PR: 0.58, RC: 0.45, KM: 0.38, T: 0.00, MP: 0.00, P2: 0.50, DEV: 0.00, SWM: 0.00, PHX: 0.00, HNT: 0.00, BLZ: 0.00, EMP: 0.00, TRD: 0.00, depth: 1, topK: 0, pool: 4, noise: 22.0, rw: 0.55, seeDepth:  0, deltaK:  4 },
    { level: 2, OC: 0.78, SEE: 0.72, CK: 0.64, R: 0.80, D: 0.78, PR: 0.72, RC: 0.70, KM: 0.72, T: 0.00, MP: 0.54, P2: 0.66, DEV: 0.25, SWM: 0.00, PHX: 0.20, HNT: 0.00, BLZ: 0.15, EMP: 0.00, TRD: 0.00, depth: 1, topK: 0, pool: 2, noise: 13.0, rw: 0.55, seeDepth:  1, deltaK:  6 },
    { level: 3, OC: 0.90, SEE: 0.92, CK: 0.86, R: 0.96, D: 0.92, PR: 0.86, RC: 0.92, KM: 0.98, T: 0.00, MP: 0.80, P2: 0.78, DEV: 0.50, SWM: 0.28, PHX: 0.40, HNT: 0.25, BLZ: 0.35, EMP: 0.15, TRD: 0.15, depth: 1, topK: 0, pool: 2, noise:  9.8, rw: 0.55, seeDepth:  2, deltaK:  9 },
    { level: 4, OC: 1.12, SEE: 1.32, CK: 1.20, R: 1.36, D: 1.28, PR: 1.10, RC: 1.20, KM: 1.32, T: 0.85, MP: 1.16, P2: 0.88, DEV: 0.75, SWM: 0.55, PHX: 0.60, HNT: 0.52, BLZ: 0.52, EMP: 0.32, TRD: 0.25, depth: 2, topK: 2, pool: 1, noise: 10.5, rw: 0.52, seeDepth:  3, deltaK: 13 },
    { level: 5, OC: 1.42, SEE: 1.88, CK: 1.66, R: 1.82, D: 1.72, PR: 1.42, RC: 1.50, KM: 1.70, T: 1.22, MP: 1.46, P2: 0.96, DEV: 1.02, SWM: 0.88, PHX: 0.84, HNT: 0.88, BLZ: 0.72, EMP: 0.50, TRD: 0.35, depth: 2, topK: 3, pool: 1, noise:  5.5, rw: 0.50, seeDepth:  5, deltaK: 18 },
    { level: 6, OC: 1.78, SEE: 2.40, CK: 2.12, R: 2.20, D: 2.12, PR: 1.72, RC: 1.85, KM: 2.10, T: 1.60, MP: 1.74, P2: 1.05, DEV: 1.28, SWM: 1.15, PHX: 1.05, HNT: 1.25, BLZ: 0.90, EMP: 0.70, TRD: 0.45, depth: 3, topK: 8, pool: 1, noise:  0.0, rw: 0.50, seeDepth: 10, deltaK: 24 }
  ]);

  global.PolyerisNPCAltGenes = {
    LEVEL_PROFILES, calcPFade, scoreDevMove, scoreSwarmBoard,
    scorePersBoard, scorePersMove, scoreLoopPenalty, rescueMates, rescueDefense
  };
  global.POLYERIS_NPC_PROFILES = LEVEL_PROFILES;
})(typeof window !== 'undefined' ? window : globalThis);
