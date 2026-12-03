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
      if (global.PolyerisMenuAndHUD?.isOpen?.() || global.PolyerisRenderer?.isRotating?.()) return false;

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

      // 1. Capture points (paired Cheto+Bard awards both; En Passant against paired enemy captures only the Bard)
      if (move.isCapture) {
        const capCell = move.isEnPassant ? state.getCell(move.epCaptureKey) : state.getCell(move.toKey);
        if (capCell?.piece) {
          if (move.isEnPassant && capCell.bard && !capCell.bard.tombStone) {
            score += state.getPieceValue(capCell.bard.type) * 18;
          } else {
            score += state.getPieceValue(capCell.piece.type) * 18;
            if (capCell.bard) score += (state.getPieceValue('bard') + 1) * 18;
          }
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

      // 4. Castling & Bard join / split synergy
      if (move.isCastling) score += 8.0;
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
      const fx = global.PolyerisTurnFX;
      if (!st || !rules || !math || st.gameOver || this._busy) return;
      if (global.PolyerisMenuAndHUD?.isOpen?.() || fx?.isBusy?.() || ren?.isRotating?.()) return;

      const cur = st.getCurrentPlayer();
      if (!cur || cur.eliminated || !cur.isNpc) return;

      this._busy = true;
      const level = Math.max(1, Math.min(6, cur.npcLevel || 3));
      let asyncFX = false;

      try {
        // A. Emergency Succession: Direct King Spawn (27 pts, un-threatened open home tiles only)
        if (st.pendingEmergencyRescue && st.pendingEmergencyRescue.ownerSlot === cur.slotIdx) {
          const tile = this._pickSafestHomeTile(st.pendingEmergencyRescue.validTiles, cur.slotIdx, st, rules);
          if (tile) {
            const spec = { ownerSlot: cur.slotIdx, chosenType: 'king', tileKey: tile, isEmergencyRescue: true };
            if (fx?.playRecruitCommit) {
              asyncFX = true;
              fx.playRecruitCommit(spec, () => {
                this._busy = false;
                rules.executeRecruit('king', tile, st);
                this._finishNpcAction(false);
              }, { playFullSpawn: true });
              return;
            }
            rules.executeRecruit('king', tile, st);
            global.AudioSynth?.playReward?.();
            this._finishNpcAction(false);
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

        // C. Evaluate all legal moves & recruitment options (3x recruit costs)
        const moves = rules.getAllLegalMoves(cur.slotIdx, st);
        const recruits = rules.getRecruitableTypes(cur.slotIdx, st);
        let bestRecruitType = null;
        let bestRecruitScore = -Infinity;
        if (recruits.length > 0 && (moves.length === 0 || level >= 2)) {
          const topType = [...recruits].sort((a, b) => st.getPieceValue(b) - st.getPieceValue(a))[0];
          const val = st.getPieceValue(topType);
          bestRecruitType = topType;
          bestRecruitScore = moves.length === 0 ? 999 : (val >= 5 ? 40 : (val >= 3 ? 22 : 10));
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
            const spec = { ownerSlot: cur.slotIdx, chosenType: bestRecruitType, tileKey: placeKey, isEmergencyRescue: false };
            if (fx?.playRecruitCommit) {
              asyncFX = true;
              fx.playRecruitCommit(spec, () => {
                this._busy = false;
                rules.executeRecruit(bestRecruitType, placeKey, st);
                this._finishNpcAction(false);
              }, { playFullSpawn: true });
              return;
            }
            rules.executeRecruit(bestRecruitType, placeKey, st);
            global.AudioSynth?.playConfirm?.();
            this._finishNpcAction(false);
            return;
          }
        }

        if (chosenEntry) {
          const mv = chosenEntry.move;
          const commitMove = () => {
            const res = rules.executeMove(mv, st);
            if (res?.migration) ren?.invalidateBackground?.();
            if (res?.status === 'pending_promotion' && st.pendingPromotion?.ownerSlot === cur.slotIdx) {
              const sorted = [...st.pendingPromotion.options].sort((a, b) => st.getPieceValue(b) - st.getPieceValue(a));
              rules.executePromotion(sorted[0], null, st);
              global.AudioSynth?.playReward?.();
            }
            this._finishNpcAction(false);
          };
          if (fx?.playMoveCommit) {
            asyncFX = true;
            fx.playMoveCommit(mv, () => {
              this._busy = false;
              commitMove();
            });
            return;
          }
          commitMove();
          return;
        }
      } finally {
        if (!asyncFX) this._busy = false;
      }
    }

    _finishNpcAction(fastFollowup = false) {
      const ren = global.PolyerisRenderer;
      const st = global.PolyerisState;
      const fx = global.PolyerisTurnFX;
      if (st?._pendingCheckmateCaptures?.length > 0 && fx?.playPendingCheckmates) {
        ren?.clearSelection?.();
        ren?.invalidateBackground?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        fx.playPendingCheckmates(st, () => this._finishNpcAction(fastFollowup));
        return;
      }
      ren?.clearSelection?.();
      ren?.invalidateBackground?.();
      ren?.syncCheckLockState?.();
      ren?.ensureValidCursor?.(true);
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
