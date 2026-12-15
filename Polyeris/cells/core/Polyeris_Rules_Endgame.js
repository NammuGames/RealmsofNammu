/**
 * @fileoverview Polyeris/cells/core/Polyeris_Rules_Endgame.js - Turn Execution, Promotion, Recruitment, Succession & Checkmate
 * @description Extends PolyerisRulesClass.prototype with live move/promotion/recruit execution,
 *   Flip Book turn commits, turn advancement, Queen Succession, Emergency Rescue, and elimination.
 */
(function(global) {
  'use strict';

  const Proto = global.PolyerisRulesClass?.prototype || (global.PolyerisRules && Object.getPrototypeOf(global.PolyerisRules));
  if (!Proto) {
    console.error('[Polyeris_Rules_Endgame] Missing PolyerisRulesClass; load Polyeris_Rules_Core.js first.');
    return;
  }

  // ========================================================================
  // 5. LIVE TURN EXECUTION, PROMOTION, RECRUITMENT & CHECKMATE LOOP
  // ========================================================================
  Proto._beginTurnFlipCapture = function(state) {
    if (global.PolyerisState === state && state.gameStarted) {
      if (state._turnFlipStartCount === null || state._turnFlipStartCount === undefined) {
        state._turnFlipStartCount = state.flipBook?.entries?.length || 0;
      }
      if (!state._pendingTurnHead) {
        state._pendingTurnHead = state.captureCompactHead?.() || null;
      }
    }
  };

  Proto._commitFlipFrame = function(state, isSkip = false) {
    if (global.PolyerisState !== state || !state.gameStarted) return;
    if (isSkip) {
      state.recordFlipBookTurn?.(null, true);
      return;
    }
    if (state._pendingTurnHead) {
      state.recordFlipBookTurn?.(state._pendingTurnHead, false);
      state._pendingTurnHead = null;
    }
  };

  Proto._finalizeLocalTurnHandoff = function(state) {
    const startIdx = state._turnFlipStartCount;
    state._turnFlipStartCount = null;
    if (state._replayingRemoteTurn) {
      state._pendingTurnAction = null;
      state._turnLogCaptured = false;
      return;
    }
    if (global.PolyerisState === state && state.gameStarted) {
      if (typeof startIdx === 'number' && Array.isArray(state.flipBook?.entries)) {
        state._lastTurnFlipDelta = state.flipBook.entries.slice(startIdx);
      } else {
        state._lastTurnFlipDelta = null;
      }
      if (state._pendingTurnAction && global.NetTurnLog?.recordPolyerisAction) {
        global.NetTurnLog.recordPolyerisAction(
          state._pendingTurnAction,
          state._turnStartCursor ?? state.turnCursor,
          state._turnStartNumber ?? state.turnNumber,
          state.turnCursor,
          state.turnNumber
        );
      } else {
        if (!state._turnLogCaptured) global.NetTurnLog?.beginTurnCapture?.('polyeris');
        global.NetTurnLog?.finalizeTurnCapture?.('polyeris', state.turnCursor, state.turnNumber);
      }
      state._pendingTurnAction = null;
      state._turnLogCaptured = false;
      global.PolyerisMenuAndHUD?.saveActivePolyerisMatch?.();
      global.NetworkP2PManager?.onTurnAdvancementComplete?.();
    } else {
      state._pendingTurnAction = null;
      state._turnLogCaptured = false;
    }
  };

  Proto.executeMove = function(move, state = this._state()) {
    if (!move || state.gameOver) return { ok: false };
    const player = state.getPlayer(move.ownerSlot);
    if (!player) return { ok: false };
    if (global.PolyerisState === state) {
      state._lastActorSlot = move.ownerSlot;
      state._pendingCheckmateCaptures = [];
      this._beginTurnFlipCapture(state);
    }
    if (global.PolyerisState === state && state.gameStarted && !state._replayingRemoteTurn) {
      state._turnStartCursor = state.turnCursor;
      state._turnStartNumber = state.turnNumber;
      state._pendingTurnAction = {
        kind: 'move',
        ownerSlot: move.ownerSlot,
        fromKey: move.fromKey,
        toKey: move.toKey,
        moveMode: move.moveMode || 'single',
        pieceType: move.pieceType,
        isCapture: !!move.isCapture,
        isEnPassant: !!move.isEnPassant,
        epCaptureKey: move.epCaptureKey || null,
        isJoin: !!move.isJoin,
        isStep2: !!move.isStep2,
        isCastling: !!move.isCastling,
        castleSide: move.castleSide || null,
        kingFromKey: move.kingFromKey || null,
        kingToKey: move.kingToKey || null,
        step1Key: move.step1Key || null,
        skipKeys: Array.isArray(move.skipKeys) ? move.skipKeys.slice() : null,
        isKnightLeap: !!move.isKnightLeap,
        promoType: null
      };
      state._turnLogCaptured = true;
    }

    const res = this.applyMoveToBoard(move, state);
    if (!res) return { ok: false };

    if (res.capturedPoints > 0) {
      player.points += res.capturedPoints;
      player.totalPointsEarned = (player.totalPointsEarned || 0) + res.capturedPoints;
    }

    // Track En Passant if a Pawn/Bard (or uncovered paired Bard) moved 2 steps (empty, capture, or join)
    if (move.isStep2 && (move.step1Key || (Array.isArray(move.skipKeys) && move.skipKeys.length > 0))) {
      const skipKeys = Array.isArray(move.skipKeys) && move.skipKeys.length > 0
        ? move.skipKeys.slice()
        : [move.step1Key];
      state.enPassantTarget = {
        skipKey: skipKeys[0],
        skipKeys,
        targetKey: move.toKey,
        ownerSlot: move.ownerSlot,
        pieceId: move.pieceId,
        turnCreated: state.turnNumber
      };
    }

    // Check Conquer (King Migration) on landing
    let migration = null;
    if (move.pieceType === 'king') {
      migration = this.applyKingMigration(move.ownerSlot, move.toKey, state);
    }

    const pathTiles = this.getMovePathTiles(move, state);
    const extraPaths = (move.isCastling && move.kingFromKey && move.kingToKey)
      ? [[move.kingFromKey, move.kingToKey]]
      : null;
    state.lastMove = { fromKey: move.fromKey, toKey: move.toKey, ownerSlot: move.ownerSlot, pathTiles, extraPaths };
    const flipPath = state.recordPastMovePath?.(move.ownerSlot, state.getColorHex(player.colorKey), pathTiles, !!move.isStep2, extraPaths);
    if (flipPath && global.PolyerisState === state) state._pendingFlipPath = flipPath;

    state.pendingStep = null;
    return this._afterMoveComplete(move.toKey, move.ownerSlot, state, { migration, capturedPoints: res.capturedPoints, pathTiles });
  };

  Proto.finishPendingStep = function(state = this._state()) {
    if (!state.pendingStep) return { ok: false };
    if (!this.canFinishPendingStep(state)) return { ok: false, reason: 'in_check' };
    const { tileKey, ownerSlot } = state.pendingStep;
    if (global.PolyerisState === state) {
      state._lastActorSlot = ownerSlot;
      state._pendingCheckmateCaptures = [];
      this._beginTurnFlipCapture(state);
    }
    state.pendingStep = null;
    return this._afterMoveComplete(tileKey, ownerSlot, state, {});
  };

  Proto._afterMoveComplete = function(landedKey, ownerSlot, state, meta = {}) {
    const cell = state.getCell(landedKey);
    if (cell?.piece && !cell.bard && cell.piece.owner === ownerSlot) {
      const opts = this.getPromotionOptions(cell.piece.type, ownerSlot, landedKey, state);
      if (opts.length > 0) {
        state.pendingPromotion = {
          tileKey: landedKey,
          pieceId: cell.piece.id,
          ownerSlot,
          options: opts,
          chosenType: null,
          isNormalMode: state.settings.promotionMode === 'normal'
        };
        return Object.assign({ ok: true, status: 'pending_promotion' }, meta);
      }
    }
    return Object.assign({ ok: true, status: 'turn_advanced' }, meta, this.advanceTurn(state));
  };

  Proto.executePromotion = function(chosenType, _placementKey = null, state = this._state()) {
    const pp = state.pendingPromotion;
    if (!pp) return { ok: false };
    if (chosenType === 'queen' && this._isQueenCapActive(state) && state.hasActiveQueen(pp.ownerSlot)) {
      return { ok: false };
    }
    if (global.PolyerisState === state) {
      state._lastActorSlot = pp.ownerSlot;
      state._pendingCheckmateCaptures = [];
    }
    if (state._pendingTurnAction) state._pendingTurnAction.promoType = chosenType || null;
    if (!chosenType) {
      // Declined promotion -> keep piece as-is and advance turn
      state.pendingPromotion = null;
      return Object.assign({ ok: true, status: 'turn_advanced' }, this.advanceTurn(state));
    }

    const cell = state.getCell(pp.tileKey);
    if (cell && cell.piece) {
      // Promote in place on the opposing zone tile
      cell.piece.type = chosenType;
    }

    state.pendingPromotion = null;
    return Object.assign({ ok: true, status: 'turn_advanced', promotedTo: chosenType }, this.advanceTurn(state));
  };

  Proto.executeRecruit = function(chosenType, placementKey, state = this._state()) {
    const ownerSlot = state.getCurrentSlot();
    const player = state.getPlayer(ownerSlot);
    if (!player || !placementKey) return { ok: false };

    const isRescue = !!(state.pendingEmergencyRescue && state.pendingEmergencyRescue.ownerSlot === ownerSlot);
    const effectiveType = isRescue ? 'king' : chosenType;
    if (!effectiveType) return { ok: false };
    if (!isRescue && effectiveType === 'queen' && this._isQueenCapActive(state) && state.hasActiveQueen(ownerSlot)) {
      return { ok: false };
    }

    const cost = state.getRecruitCost(effectiveType);
    if (cost === null || player.points < cost) return { ok: false };

    const validTiles = this.getValidHomePlacementTiles(effectiveType, ownerSlot, state);
    if (!validTiles.includes(placementKey)) return { ok: false };

    if (global.PolyerisState === state) {
      state._lastActorSlot = ownerSlot;
      state._pendingCheckmateCaptures = [];
      this._beginTurnFlipCapture(state);
    }
    if (global.PolyerisState === state && state.gameStarted && !state._replayingRemoteTurn) {
      state._turnStartCursor = state.turnCursor;
      state._turnStartNumber = state.turnNumber;
      state._pendingTurnAction = {
        kind: isRescue ? 'emergency_king' : 'recruit',
        ownerSlot,
        chosenType: effectiveType,
        tileKey: placementKey,
        isEmergencyRescue: isRescue
      };
      state._turnLogCaptured = true;
    }

    player.points -= cost;
    const spawned = state.makeCheto(effectiveType, ownerSlot, true);
    const dest = state.getCell(placementKey);
    if (!isRescue && effectiveType === 'bard' && dest && dest.piece && !dest.bard) {
      state.board.set(placementKey, { piece: dest.piece, bard: spawned });
    } else {
      state.board.set(placementKey, { piece: spawned, bard: null });
    }

    state.lastMove = { fromKey: placementKey, toKey: placementKey, ownerSlot, kind: isRescue ? 'emergency_king' : 'recruit' };
    const recPath = state.recordPastMovePath?.(ownerSlot, state.getColorHex(player.colorKey), [placementKey], false, null, true);
    if (recPath && global.PolyerisState === state) state._pendingFlipPath = recPath;
    state.pendingRecruit = null;

    if (isRescue) {
      // Direct King Emergency Succession counts as the move for this player's turn (un-threatened home tile only)
      state.pendingEmergencyRescue = null;
      player.inCheck = this.isKingInCheck(ownerSlot, state);
      return Object.assign({ ok: true, status: 'turn_advanced', isEmergencyRescue: true }, this.advanceTurn(state));
    }

    return Object.assign({ ok: true, status: 'turn_advanced' }, this.advanceTurn(state));
  };

  Proto.declineEmergencyRescue = function(state = this._state()) {
    const rescue = state.pendingEmergencyRescue;
    if (!rescue) return { ok: false };
    if (global.PolyerisState === state) {
      state._pendingCheckmateCaptures = [];
      this._beginTurnFlipCapture(state);
    }
    if (global.PolyerisState === state && state.gameStarted && !state._replayingRemoteTurn) {
      state._turnStartCursor = state.turnCursor;
      state._turnStartNumber = state.turnNumber;
      state._pendingTurnAction = { kind: 'decline_rescue', ownerSlot: rescue.ownerSlot };
      state._turnLogCaptured = true;
    }
    state.pendingEmergencyRescue = null;
    return this._eliminateAndAdvance(rescue.ownerSlot, state);
  };

  Proto.advanceTurn = function(state = this._state()) {
    if (state.gameOver || !state.turnOrder.length) return { turnStatus: 'game_over' };
    this._advancingDepth = (this._advancingDepth || 0) + 1;
    try {
      if (this._advancingDepth === 1 && global.PolyerisState === state && state.gameStarted) {
        if (state._turnFlipStartCount === null || state._turnFlipStartCount === undefined) {
          state._turnFlipStartCount = state.flipBook?.entries?.length || 0;
        }
        // Commit the active player's turn BEFORE advancing turnNumber / evaluating next player
        this._commitFlipFrame(state, false);
      }

      const len = state.turnOrder.length;
      let res = { turnStatus: 'game_over' };
      let guard = 0;
      while (guard++ < len + 1) {
        state.turnNumber = (state.turnNumber || 1) + 1;
        state.syncTurnCursorFromTurnNumber?.();
        const slot = state.getCurrentSlot();
        const p = state.getPlayer(slot);
        if (!p || p.eliminated) {
          this._commitFlipFrame(state, true);
          continue;
        }
        // Start next player's turn window BEFORE checkmate capture so victim King loss belongs to victim's frame
        if (global.PolyerisState === state && state.gameStarted) {
          state._pendingTurnHead = state.captureCompactHead?.() || null;
        }
        res = this.evaluateTurnStart(slot, state);
        break;
      }

      if (this._advancingDepth === 1) this._finalizeLocalTurnHandoff(state);
      return res;
    } finally {
      this._advancingDepth = Math.max(0, (this._advancingDepth || 1) - 1);
    }
  };

  Proto.evaluateTurnStart = function(slotIdx, state = this._state()) {
    const player = state.getPlayer(slotIdx);
    if (!player || player.eliminated) {
      this._commitFlipFrame(state, true);
      return this.advanceTurn(state);
    }

    this.clearExpiredEnPassant(slotIdx, state);
    state.clearPastMovePathForOwner?.(slotIdx);
    let guard = 0;

    while (guard++ < 16) {
      const inCheck = this.isKingInCheck(slotIdx, state);
      player.inCheck = inCheck;

      const legalMoves = this.getAllLegalMoves(slotIdx, state);
      if (legalMoves.length > 0) {
        return { turnStatus: 'play', activeSlot: slotIdx, inCheck };
      }

      // No board moves available: recruiting (including check-blocking spawns) can still save the turn
      const recruits = this.getRecruitableTypes(slotIdx, state);
      if (recruits.length > 0) {
        return { turnStatus: 'play', activeSlot: slotIdx, inCheck };
      }

      // CHECKMATE or STALEMATE: Treat King as captured.
      // Checkmate awards +9 pts (+12 with paired Bard) per threatening player; Stalemate awards 0 pts.
      const kingKey = state.findKingTile(slotIdx);
      if (kingKey) {
        const kCell = state.getCell(kingKey);
        const hasPairedBard = !!(kCell?.bard && !kCell.bard.tombStone);
        const rewardPerPlayer = inCheck
          ? (state.getPieceValue('king') + (hasPairedBard ? (state.getPieceValue('bard') + 1) : 0))
          : 0;
        const recipientSlots = [];
        if (inCheck) {
          for (let i = 0; i < state.players.length; i++) {
            const opp = state.players[i];
            if (opp.slotIdx === slotIdx || opp.eliminated) continue;
            if (this.isSquareAttackedBy(kingKey, opp.slotIdx, state)) {
              opp.points += rewardPerPlayer;
              opp.totalPointsEarned = (opp.totalPointsEarned || 0) + rewardPerPlayer;
              recipientSlots.push(opp.slotIdx);
            }
          }
        }
        if (global.PolyerisState === state && (recipientSlots.length > 0 || !inCheck)) {
          const victimOwner = state.getPlayer(slotIdx);
          const actorSlot = state._lastActorSlot;
          const displaySlot = recipientSlots.length > 0
            ? ((actorSlot !== undefined && actorSlot !== null && recipientSlots.includes(actorSlot)) ? actorSlot : recipientSlots[0])
            : null;
          if (!Array.isArray(state._pendingCheckmateCaptures)) state._pendingCheckmateCaptures = [];
          state._pendingCheckmateCaptures.push({
            key: kingKey,
            victimSlot: slotIdx,
            pieceType: 'king',
            bardMode: hasPairedBard,
            tombstoned: false,
            owner: victimOwner ? Object.assign({}, victimOwner) : null,
            colorHex: victimOwner ? state.getColorHex(victimOwner.colorKey) : '#ff3333',
            points: rewardPerPlayer,
            recipientSlots,
            displayRecipientSlot: displaySlot,
            isStalemateCapture: !inCheck
          });
        }
        // Eliminate both the stuck King and any paired Bard on its tile
        state.board.delete(kingKey);
      }

      // Queen Succession: on-board Queen becomes King -> Conquer (if ON) FIRST, then re-evaluate Check/Double-Checkmate
      if (state.settings.queenSuccession) {
        let queenKey = null;
        for (const [k, c] of state.board.entries()) {
          if (c.piece && !c.piece.tombStone && c.piece.owner === slotIdx && c.piece.type === 'queen') {
            queenKey = k;
            break;
          }
        }
        if (queenKey) {
          const qCell = state.getCell(queenKey);
          const promotedKing = qCell.piece;
          const hadPairedBard = !!(qCell.bard && !qCell.bard.tombStone);
          promotedKing.type = 'king';
          promotedKing.hasMoved = true;
          this.applyKingMigration(slotIdx, queenKey, state);
          if (global.PolyerisState === state) {
            const succOwner = state.getPlayer(slotIdx);
            if (!Array.isArray(state._pendingCheckmateCaptures)) state._pendingCheckmateCaptures = [];
            state._pendingCheckmateCaptures.push({
              kind: 'queen_succession',
              key: queenKey,
              victimSlot: slotIdx,
              bardMode: hadPairedBard,
              owner: succOwner ? Object.assign({}, succOwner) : null,
              colorHex: succOwner ? state.getColorHex(succOwner.colorKey) : '#fff700'
            });
          }
          continue; // Immediately run check/checkmate evaluation on the new King
        }
      }

      // Emergency Succession: if Recruiting is ON, spawn King at 3x value (27 pts) onto an un-threatened open home tile
      const rescueCost = state.getRecruitCost('king');
      if (state.settings.recruiting && rescueCost !== null && player.points >= rescueCost) {
        const openTiles = this.getValidHomePlacementTiles('king', slotIdx, state);
        if (openTiles.length > 0) {
          state.pendingEmergencyRescue = { ownerSlot: slotIdx, cost: rescueCost, pieceType: 'king', validTiles: openTiles };
          state.syncDerivedState?.(this);
          return { turnStatus: 'emergency_rescue', activeSlot: slotIdx };
        }
      }

      // No King, no Queen/un-threatened Emergency succession -> eliminate player on their turn frame
      return this._eliminateAndAdvance(slotIdx, state);
    }

    return this._eliminateAndAdvance(slotIdx, state);
  };

  Proto._eliminateAndAdvance = function(slotIdx, state = this._state()) {
    const player = state.getPlayer(slotIdx);
    if (player) {
      if (!player.eliminated) {
        state.eliminationCount = (state.eliminationCount || 0) + 1;
        player.eliminationOrder = state.eliminationCount;
      }
      player.eliminated = true;
      player.inCheck = false;
      if (state.settings.tombStoning) {
        if (player.homeZone >= 0) {
          state.zoneOwners[player.homeZone] = {
            state: 'eliminated',
            ownerSlot: slotIdx,
            originalOwnerSlot: slotIdx,
            originalColorKey: player.colorKey
          };
        }
        for (const cell of state.board.values()) {
          if (cell.piece && cell.piece.owner === slotIdx) cell.piece.tombStone = true;
          if (cell.bard && cell.bard.owner === slotIdx) cell.bard.tombStone = true;
        }
      } else {
        if (player.homeZone >= 0) {
          state.zoneOwners[player.homeZone] = { state: 'neutral', ownerSlot: null };
        }
        for (const [k, cell] of Array.from(state.board.entries())) {
          if (cell.piece && cell.piece.owner === slotIdx) state.board.delete(k);
        }
      }
      state.syncDerivedState?.(this);
    }

    // Commit this player's elimination turn frame (- King, no + King -> Tombstone by calculation)
    this._commitFlipFrame(state, false);

    const alive = state.players.filter(p => !p.eliminated);
    if (alive.length <= 1) {
      state.gameOver = true;
      state.winnerSlot = alive.length === 1 ? alive[0].slotIdx : null;
      state.endReason = 'last_standing';
      if (!this._advancingDepth) this._finalizeLocalTurnHandoff(state);
      return { turnStatus: 'game_over', winnerSlot: state.winnerSlot };
    }

    const res = this.advanceTurn(state);
    if (!this._advancingDepth) this._finalizeLocalTurnHandoff(state);
    return res;
  };

  if (global.ROLL_CALL) {
    global.ROLL_CALL.set('Polyeris_Rules_1.1', global.PolyerisRules);
  }
})(typeof window !== 'undefined' ? window : this);
