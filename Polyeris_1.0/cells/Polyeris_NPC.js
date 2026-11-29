/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_NPC.js - Polyeris NPC AI (Difficulty Levels 1-6)
 * @description Evaluates legal board moves, 2-step Pawn/Bard choices, Bard pairing/splitting,
 * promotions, home-zone recruitment (including emergency 12-pt Queen checkmate rescue),
 * King migration / Tomb Stone reclamation, and check/safety heuristics across NPC levels 1-6.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  class PolyerisNPCClass {
    constructor() {
      this._timer = null;
      this._busy = false;
    }

    cancel() {
      if (this._timer) {
        clearTimeout(this._timer);
        this._timer = null;
      }
      this._busy = false;
    }

    scheduleIfNeeded(delayMs = 420) {
      this.cancel();
      const net = global.NetworkP2PManager;
      if (net?.isConnected?.() && net.role !== 'host') return false;
      const st = global.PolyerisState;
      const rules = global.PolyerisRules;
      if (!st || !rules || !st.gameStarted || st.gameOver) return false;
      if (global.PolyerisMenuAndHUD?.isOpen?.()) return false;

      const cur = st.getCurrentPlayer();
      if (!cur || cur.eliminated || !cur.isNpc) return false;

      this._timer = setTimeout(() => {
        this._timer = null;
        this._executeTurnStep();
      }, Math.max(120, delayMs));
      return true;
    }

    _isAttackedByAnyEnemy(tileKey, ownerSlot, state, rules) {
      for (let i = 0; i < state.players.length; i++) {
        const p = state.players[i];
        if (p.slotIdx === ownerSlot || p.eliminated) continue;
        if (rules.isSquareAttackedBy(tileKey, p.slotIdx, state)) return true;
      }
      return false;
    }

    _pickSafestHomeTile(validTiles, ownerSlot, state, rules) {
      if (!validTiles || !validTiles.length) return null;
      let best = validTiles[0];
      let bestScore = -Infinity;
      for (let i = 0; i < validTiles.length; i++) {
        const k = validTiles[i];
        const t = state.tiles.get(k);
        let sc = (t?.depth || 1) * 2; // Prefer slightly deeper/safer home tiles
        if (this._isAttackedByAnyEnemy(k, ownerSlot, state, rules)) sc -= 40;
        sc += Math.random() * 1.5;
        if (sc > bestScore) { bestScore = sc; best = k; }
      }
      return best;
    }

    _scoreMove(move, level, state, rules, math) {
      const owner = move.ownerSlot;
      const player = state.getPlayer(owner);
      const tgtTile = state.tiles.get(move.toKey);
      let score = 0;

      // 1. Capture points (paired Cheto+Bard awards both)
      if (move.isCapture) {
        const capCell = move.isEnPassant ? state.getCell(move.epCaptureKey) : state.getCell(move.toKey);
        if (capCell?.piece) {
          score += state.getPieceValue(capCell.piece.type) * 18;
          if (capCell.bard) score += state.getPieceValue('bard') * 18;
        }
      }

      // 2. Promotion zone entry / advancement (requires active opponent-owned opposing zone)
      if (tgtTile && move.moveMode !== 'pair' && !move.isJoin && move.pieceType !== 'king' && move.pieceType !== 'queen') {
        const zInfo = state.zoneOwners?.[tgtTile.zoneIdx];
        const isActiveOppZone = !!(zInfo && zInfo.state === 'active' && zInfo.ownerSlot !== null && zInfo.ownerSlot !== owner);
        if (isActiveOppZone && math.isValidPromotionZone(player.homeZone, tgtTile.zoneIdx)) {
          score += 14 + state.getPieceValue(move.pieceType) * 2;
        } else if (move.pieceType === 'pawn' || move.pieceType === 'bard') {
          score += 2.5;
        }
      }

      // 3. Center control
      if (tgtTile) {
        const dist = math.hexDistance(tgtTile.q, tgtTile.r);
        if (dist <= 6) score += Math.max(0, 6 - dist) * 0.9;
      }

      // 4. Bard join / split synergy
      if (move.isJoin) {
        const tgtCell = state.getCell(move.toKey);
        const partnerType = move.pieceType === 'bard' ? tgtCell?.piece?.type : move.pieceType;
        const val = state.getPieceValue(partnerType || 'pawn');
        score += (val >= 4 ? 5.5 : 1.5);
      }

      // 5. Simulation lookahead (level >= 2: King migration, Check delivery, Threat avoidance)
      if (level >= 2) {
        const sim = rules.cloneSimState(state);
        rules.applyMoveToBoard(move, sim);

        if (move.pieceType === 'king' && state.settings.kingMigration) {
          const mig = rules.applyKingMigration(owner, move.toKey, sim);
          if (mig) {
            score += mig.reactivatedCount > 0 ? (45 + mig.reactivatedCount * 16) : 6;
          }
        }

        // Check / pressure against opponent Kings
        for (let i = 0; i < sim.players.length; i++) {
          const opp = sim.players[i];
          if (opp.slotIdx === owner || opp.eliminated) continue;
          if (rules.isKingInCheck(opp.slotIdx, sim)) {
            score += 12 + level * 2.5;
          }
        }

        // Penalize hanging a valuable Cheto on an enemy-attacked tile (level >= 3)
        if (level >= 3) {
          const attacked = this._isAttackedByAnyEnemy(move.toKey, owner, sim, rules);
          if (attacked) {
            const selfVal = state.getPieceValue(move.pieceType) + (move.moveMode === 'pair' ? 2 : 0);
            score -= selfVal * (level >= 5 ? 13 : 8);
          }
        }
      }

      // Difficulty noise
      const noiseScale = [22, 12, 6, 2.8, 0.9, 0.05][Math.max(0, Math.min(5, level - 1))];
      score += (Math.random() - 0.5) * noiseScale;
      return score;
    }

    _executeTurnStep() {
      const st = global.PolyerisState;
      const rules = global.PolyerisRules;
      const math = global.PolyerisBoardMath;
      const ren = global.PolyerisRenderer;
      if (!st || !rules || !math || st.gameOver || this._busy) return;
      if (global.PolyerisMenuAndHUD?.isOpen?.()) return;

      const cur = st.getCurrentPlayer();
      if (!cur || cur.eliminated || !cur.isNpc) return;

      this._busy = true;
      const level = Math.max(1, Math.min(6, cur.npcLevel || 3));

      try {
        // A. Emergency Checkmate Queen Rescue (always rescue if able!)
        if (st.pendingEmergencyRescue && st.pendingEmergencyRescue.ownerSlot === cur.slotIdx) {
          const tile = this._pickSafestHomeTile(st.pendingEmergencyRescue.validTiles, cur.slotIdx, st, rules);
          if (tile) {
            rules.executeRecruit('queen', tile, st);
            global.AudioSynth?.playReward?.();
            this._finishNpcAction(true);
            return;
          }
          rules.declineEmergencyRescue(st);
          this._finishNpcAction(false);
          return;
        }

        // B. Pending Promotion Choice (promotes in place)
        if (st.pendingPromotion && st.pendingPromotion.ownerSlot === cur.slotIdx) {
          const pp = st.pendingPromotion;
          const sorted = [...pp.options].sort((a, b) => st.getPieceValue(b) - st.getPieceValue(a));
          rules.executePromotion(sorted[0], null, st);
          global.AudioSynth?.playReward?.();
          this._finishNpcAction(false);
          return;
        }

        // C. Evaluate all legal moves
        const moves = rules.getAllLegalMoves(cur.slotIdx, st);

        // If on Step 2 of a Pawn/Bard move, compare best Step-2 move vs stopping after Step 1
        if (st.pendingStep && st.pendingStep.ownerSlot === cur.slotIdx) {
          const canStop = rules.canFinishPendingStep(st);
          let bestMove = null;
          let bestScore = canStop ? 4.0 : -Infinity; // Stopping safely has modest baseline value
          for (let i = 0; i < moves.length; i++) {
            const sc = this._scoreMove(moves[i], level, st, rules, math);
            if (sc > bestScore) { bestScore = sc; bestMove = moves[i]; }
          }
          if (bestMove) {
            const res = rules.executeMove(bestMove, st);
            if (res.capturedPoints > 0) global.AudioSynth?.playDamage?.();
            else global.AudioSynth?.playMove?.();
          } else if (canStop) {
            rules.finishPendingStep(st);
            global.AudioSynth?.playConfirm?.();
          }
          this._finishNpcAction(true);
          return;
        }

        // D. Evaluate Recruitment vs Board Moves
        const recruits = rules.getRecruitableTypes(cur.slotIdx, st);
        let bestRecruitType = null;
        let bestRecruitScore = -Infinity;
        if (recruits.length > 0 && (moves.length === 0 || level >= 2)) {
          const topType = [...recruits].sort((a, b) => st.getPieceValue(b) - st.getPieceValue(a))[0];
          const val = st.getPieceValue(topType);
          // Strongly favor recruiting Queen/Witch/Mage/Rook/Lance when affordable
          bestRecruitType = topType;
          bestRecruitScore = moves.length === 0 ? 999 : (val >= 5 ? 36 : (val >= 3 ? 20 : 8));
        }

        const scored = moves.map(m => ({ move: m, score: this._scoreMove(m, level, st, rules, math) }));
        scored.sort((a, b) => b.score - a.score);
        const poolK = [6, 4, 3, 2, 1, 1][level - 1];
        const pickPool = scored.slice(0, Math.max(1, Math.min(poolK, scored.length)));
        const chosenEntry = pickPool[Math.floor(Math.random() * pickPool.length)] || null;

        if (bestRecruitType && (!chosenEntry || bestRecruitScore > chosenEntry.score)) {
          const tiles = rules.getValidHomePlacementTiles(bestRecruitType, cur.slotIdx, st);
          const placeKey = this._pickSafestHomeTile(tiles, cur.slotIdx, st, rules);
          if (placeKey) {
            rules.executeRecruit(bestRecruitType, placeKey, st);
            global.AudioSynth?.playConfirm?.();
            this._finishNpcAction(false);
            return;
          }
        }

        if (chosenEntry) {
          const res = rules.executeMove(chosenEntry.move, st);
          if (res.migration) ren?.invalidateBackground?.();
          if (res.capturedPoints > 0) global.AudioSynth?.playDamage?.();
          else global.AudioSynth?.playMove?.();
          this._finishNpcAction(res.status === 'pending_step2' || res.status === 'pending_promotion');
          return;
        }
      } finally {
        this._busy = false;
      }
    }

    _finishNpcAction(fastFollowup = false) {
      const ren = global.PolyerisRenderer;
      ren?.clearSelection?.();
      ren?.invalidateBackground?.();
      ren?.syncViewToActivePlayer?.(false);
      global.PolyerisMenuAndHUD?.syncAll?.();
      this.scheduleIfNeeded(fastFollowup ? 260 : 460);
    }
  }

  const instance = new PolyerisNPCClass();
  global.PolyerisNPCClass = PolyerisNPCClass;
  global.PolyerisNPC = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_NPC', instance);
})(typeof window !== 'undefined' ? window : this);
