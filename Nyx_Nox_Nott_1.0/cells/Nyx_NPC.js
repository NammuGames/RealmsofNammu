/**
 * @fileoverview Nyx_Nox_Nott_1.0/cells/Nyx_NPC.js - Multi-Player Hex Alignment & Capture AI
 * @description Evaluates legal moves across all 6 axes / 12 rays (orthogonal + diagonal):
 * instant 5-in-a-row win -> instant capture win -> immediate opponent win blocks & threat captures ->
 * open-4/open-3 building, multi-capture threats, trap avoidance, and center positioning.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  class NyxNPCClass {
    constructor() {
      this._timerId = null;
      this.thinkDelayMs = 460;
    }

    cancelScheduledTurn() {
      if (this._timerId !== null) {
        clearTimeout(this._timerId);
        this._timerId = null;
      }
    }

    /**
     * Counts line strength along active axes through (q, r) assuming ownerId places there.
     */
    _evalLineScoreFor(board, rules, q, r, ownerId, winLength = 5, allowDiagonals = true) {
      const targetLen = Math.max(3, Math.min(12, Math.round(Number(winLength) || 5)));
      let total = 0;
      let makesFive = false;
      let fourThreatCount = 0;
      let threeOpenCount = 0;
      const axes = rules.getActiveAxes ? rules.getActiveAxes(allowDiagonals) : rules.LINE_AXES;

      for (const [dq, dr] of axes) {
        let bCount = 0, fCount = 0;
        let bOpen = false, fOpen = false;

        for (let s = 1; s <= targetLen; s++) {
          const t = board.get(`${q - dq * s},${r - dr * s}`);
          if (!t) break;
          if (t.owner === ownerId) bCount++;
          else { if (t.owner === null) bOpen = true; break; }
        }
        for (let s = 1; s <= targetLen; s++) {
          const t = board.get(`${q + dq * s},${r + dr * s}`);
          if (!t) break;
          if (t.owner === ownerId) fCount++;
          else { if (t.owner === null) fOpen = true; break; }
        }

        const len = 1 + bCount + fCount;
        const openEnds = (bOpen ? 1 : 0) + (fOpen ? 1 : 0);

        if (len >= targetLen) {
          makesFive = true;
          total += 1000000;
        } else if (len === targetLen - 1) {
          if (openEnds === 2) { total += 32000; fourThreatCount += 2; }
          else if (openEnds === 1) { total += 4800; fourThreatCount += 1; }
        } else if (len === targetLen - 2 && len >= 2) {
          if (openEnds === 2) { total += 3600; threeOpenCount += 1; }
          else if (openEnds === 1) total += 420;
        } else if (len >= 2) {
          const stepScale = Math.max(1, len - 1);
          if (openEnds === 2) total += 240 * stepScale;
          else if (openEnds === 1) total += 55 * stepScale;
        }
      }

      if (threeOpenCount >= 2) total += 7500;
      return { score: total, makesFive, fourThreatCount, threeOpenCount };
    }

    /**
     * Estimates whether placing at (q, r) creates a 2-stone pair vulnerable to opponent flank capture.
     */
    _countCaptureExposure(board, rules, q, r, playerId, allowDiagonals = true) {
      let exposed = 0;
      const rays = rules.getActiveRays ? rules.getActiveRays(allowDiagonals) : rules.ALL_RAYS;
      for (const [dq, dr] of rays) {
        const adj = board.get(`${q + dq},${r + dr}`);
        const back = board.get(`${q - dq},${r - dr}`);
        const farAdj = board.get(`${q + dq * 2},${r + dr * 2}`);
        // Pattern: [back] - [q,r (You)] - [adj (You)] - [farAdj]
        if (adj && adj.owner === playerId) {
          const oppAtBack = back && back.owner !== null && back.owner !== playerId && (!farAdj || farAdj.owner === null);
          const oppAtFar = farAdj && farAdj.owner !== null && farAdj.owner !== playerId && (!back || back.owner === null);
          if ((oppAtBack && farAdj && farAdj.owner === null) || (oppAtFar && back && back.owner === null)) {
            exposed++;
          }
        }
      }
      return exposed;
    }

    chooseMove(state, player = null) {
      const rules = global.NyxRules;
      if (!state || !rules || !state.matchStarted || state.gameOver) return null;
      const actor = player || state.getActivePlayer();
      if (!actor) return null;

      const legalMoves = rules.getLegalMoves(state, actor);
      if (legalMoves.length === 0) return null;

      const winLen = state.winLength || 5;
      const diagOn = state.diagonals !== false;
      const capTarget = state.effectiveCaptureTarget || state.getEffectiveCaptureTarget();
      const opponents = state.players.filter(p => p.id !== actor.id);

      // 1. Immediate win check (winLength+ line OR capture target met)
      for (const mv of legalMoves) {
        if (rules.findWinningLine(state.board, mv.q, mv.r, actor.id, winLen, diagOn)) return mv;
        const caps = rules.findFlankedCaptures(state.board, mv.q, mv.r, actor.id, diagOn);
        if (actor.captures + caps.pairsCount >= capTarget) return mv;
      }

      // 2. Identify opponents 1 move from winning so we prioritize blocking or capturing out of threat
      const urgentBlocks = new Set();
      const threatTiles = new Set();
      for (const opp of opponents) {
        const oppMoves = rules.getLegalMoves(state, opp);
        for (const om of oppMoves) {
          const oppLine = rules.findWinningLine(state.board, om.q, om.r, opp.id, winLen, diagOn);
          if (oppLine) {
            urgentBlocks.add(om.key);
            oppLine.forEach(k => { if (k !== om.key) threatTiles.add(k); });
          }
          const oppCaps = rules.findFlankedCaptures(state.board, om.q, om.r, opp.id, diagOn);
          if (opp.captures + oppCaps.pairsCount >= capTarget) {
            urgentBlocks.add(om.key);
          }
        }
      }

      let bestMove = legalMoves[0];
      let bestScore = -Infinity;
      const remainingCaps = Math.max(1, capTarget - actor.captures);
      const captureBonus = 2400 + (remainingCaps <= 2 ? 3200 : 0);

      for (const mv of legalMoves) {
        let score = 0;
        const ownEval = this._evalLineScoreFor(state.board, rules, mv.q, mv.r, actor.id, winLen, diagOn);
        score += ownEval.score;

        // Flanking captures (bonus if capturing tokens actually breaks an urgent threat line!)
        const capInfo = rules.findFlankedCaptures(state.board, mv.q, mv.r, actor.id, diagOn);
        if (capInfo.pairsCount > 0) {
          score += capInfo.pairsCount * captureBonus;
          for (const ct of capInfo.capturedTiles) {
            if (threatTiles.has(ct.key)) score += 65000;
          }
        }

        // Block opponents' lines & urgent winning squares
        if (urgentBlocks.has(mv.key)) score += 120000;
        for (const opp of opponents) {
          const oppEval = this._evalLineScoreFor(state.board, rules, mv.q, mv.r, opp.id, winLen, diagOn);
          const oppNeedFactor = opp.captures + 1 >= capTarget ? 1.35 : 1.0;
          score += oppEval.score * 0.92 * oppNeedFactor;
          const oppCapsHere = rules.findFlankedCaptures(state.board, mv.q, mv.r, opp.id, diagOn);
          if (oppCapsHere.pairsCount > 0) score += oppCapsHere.pairsCount * 1100;
        }

        // Penalize walking into an open 2-token flank trap
        const exposure = this._countCaptureExposure(state.board, rules, mv.q, mv.r, actor.id, diagOn);
        score -= exposure * 950;

        // Center control preference
        const dist = rules.hexDistance(mv.q, mv.r);
        score += ((state.boardRadius || 6) + 1 - dist) * 18;

        // Small deterministic-friendly jitter for natural variation on equal moves
        score += Math.random() * 14;

        if (score > bestScore) {
          bestScore = score;
          bestMove = mv;
        }
      }

      return bestMove;
    }

    scheduleTurnIfNeeded(state, onMoveApplied) {
      this.cancelScheduledTurn();
      if (!state || !state.matchStarted || state.gameOver) return false;
      const net = global.NetworkP2PManager;
      if (net?.isConnected?.() && net.role !== 'host') return false;
      const actor = state.getActivePlayer();
      if (!actor || actor.type !== 'npc') return false;

      const expectedTurn = state.turnNumber;
      const expectedPlayerId = actor.id;
      this._timerId = setTimeout(() => {
        this._timerId = null;
        if (!state.matchStarted || state.gameOver || global.NyxTurnFX?.isBusy?.()) return;
        const cur = state.getActivePlayer();
        if (!cur || cur.id !== expectedPlayerId || state.turnNumber !== expectedTurn) return;
        const chosen = this.chooseMove(state, cur);
        if (!chosen) return;
        const ren = global.NyxRenderer;
        if (ren && typeof ren.playAnimatedNpcMove === 'function') {
          ren.playAnimatedNpcMove(chosen.q, chosen.r, cur);
          return;
        }
        const res = global.NyxRules?.applyMove?.(state, chosen.q, chosen.r, { skipUndoRecord: true });
        if (res?.ok && typeof onMoveApplied === 'function') {
          onMoveApplied(res);
        }
      }, this.thinkDelayMs);
      return true;
    }
  }

  const instance = new NyxNPCClass();
  global.NyxNPCClass = NyxNPCClass;
  global.NyxNPC = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_NPC', instance);
})(typeof window !== 'undefined' ? window : this);
