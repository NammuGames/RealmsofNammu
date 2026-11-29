/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Rules_1.1.js - Check, Checkmate, Succession, Promotion, Recruitment & Migration
 * @description Part 1.1 of Polyeris_Rules (attached onto PolyerisRulesClass.prototype):
 *   - Attack detection (ignoring Tomb Stones, including 1-step & 2-step Pawn/Bard threat)
 *   - Strict legal move filtering (King capture immunity; never end turn in check)
 *   - Promotion (Polyeris tiered home-zone relocation + 1-Queen cap vs. Normal in-place)
 *   - Recruitment (2x Value home-zone spawn; emergency 12-pt Queen checkmate rescue)
 *   - Queen Succession (auto-promote to King + immediate check re-evaluation loop)
 *   - King Migration (claim neutral/eliminated zone, reorient Pawns/Bards, reactivate Tomb Stones)
 *   - Elimination (Seek-Gray Tomb Stones vs. disappearance) & Stalemate game over
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Proto = global.PolyerisRulesClass?.prototype || (global.PolyerisRules && Object.getPrototypeOf(global.PolyerisRules));
  if (!Proto) {
    console.error('[Polyeris_Rules_1.1] PolyerisRulesClass not found. Load Polyeris_Rules_1.0.js first.');
    return;
  }

  function dirMatches(d, t) { return d[0] === t[0] && d[1] === t[1]; }

  // ========================================================================
  // 1. ATTACK & CHECK DETECTION (Tomb Stones never deliver check)
  // ========================================================================
  Proto._chetoAttacksSquare = function(fromKey, cheto, attackerHomeZone, targetKey, state) {
    const math = this._math();
    const fromTile = state.tiles.get(fromKey);
    const tgtTile = state.tiles.get(targetKey);
    if (!fromTile || !tgtTile || !cheto || cheto.tombStone) return false;

    const type = cheto.type;
    const dqTot = tgtTile.q - fromTile.q;
    const drTot = tgtTile.r - fromTile.r;

    if (type === 'pawn' || type === 'bard') {
      const fwdDirs = math.getZoneForwardDirs(attackerHomeZone);
      for (let i = 0; i < fwdDirs.length; i++) {
        const s1q = fromTile.q + fwdDirs[i][0];
        const s1r = fromTile.r + fwdDirs[i][1];
        const s1Key = math.keyOf(s1q, s1r);
        if (s1Key === targetKey) return true;
        // 2-step unobstructed Pawn/Bard threat (step 1 must be an empty valid board tile)
        if (state.tiles.has(s1Key) && !state.getCell(s1Key)?.piece) {
          for (let j = 0; j < fwdDirs.length; j++) {
            if (math.keyOf(s1q + fwdDirs[j][0], s1r + fwdDirs[j][1]) === targetKey) return true;
          }
        }
      }
      return false;
    }

    const checkKnight = () => {
      for (let i = 0; i < math.KNIGHT_LEAPS.length; i++) {
        if (math.KNIGHT_LEAPS[i][0] === dqTot && math.KNIGHT_LEAPS[i][1] === drTot) return true;
      }
      return false;
    };

    const checkRays = (rays) => {
      for (let i = 0; i < rays.length; i++) {
        const [dq, dr] = rays[i];
        let cq = fromTile.q + dq;
        let cr = fromTile.r + dr;
        while (true) {
          const k = math.keyOf(cq, cr);
          if (!state.tiles.has(k)) break;
          if (k === targetKey) return true;
          if (state.getCell(k)?.piece) break; // Blocked before target
          cq += dq;
          cr += dr;
        }
      }
      return false;
    };

    const diagRays = () => {
      if (state.settings.forwardLongDiagonals) return math.DIAG_DIRS;
      const [fwd, back] = math.getZoneForwardBackDiags(attackerHomeZone);
      return math.DIAG_DIRS.filter(d => !dirMatches(d, fwd) && !dirMatches(d, back));
    };

    if (type === 'knight') return checkKnight();
    if (type === 'rook')   return checkRays(math.ADJ_DIRS);
    if (type === 'lance')  return checkRays(diagRays());
    if (type === 'witch')  return checkKnight() || checkRays(diagRays());
    if (type === 'mage')   return checkKnight() || checkRays(math.ADJ_DIRS);
    if (type === 'queen')  return checkRays(math.ADJ_DIRS) || checkRays(diagRays());
    if (type === 'king') {
      for (let i = 0; i < math.ADJ_DIRS.length; i++) {
        if (math.ADJ_DIRS[i][0] === dqTot && math.ADJ_DIRS[i][1] === drTot) return true;
      }
      for (let i = 0; i < math.DIAG_DIRS.length; i++) {
        if (math.DIAG_DIRS[i][0] === dqTot && math.DIAG_DIRS[i][1] === drTot) return true;
      }
    }
    return false;
  };

  Proto.isSquareAttackedBy = function(targetKey, attackerSlot, state = this._state()) {
    const attacker = state.getPlayer(attackerSlot);
    if (!attacker || attacker.eliminated) return false;

    for (const [k, cell] of state.board.entries()) {
      if (!cell || !cell.piece || cell.piece.tombStone || cell.piece.owner !== attackerSlot) continue;
      if (this._chetoAttacksSquare(k, cell.piece, attacker.homeZone, targetKey, state)) return true;
      if (cell.bard && !cell.bard.tombStone && this._chetoAttacksSquare(k, cell.bard, attacker.homeZone, targetKey, state)) {
        return true;
      }
    }
    return false;
  };

  Proto.isKingInCheck = function(ownerSlot, state = this._state()) {
    const kingKey = state.findKingTile(ownerSlot);
    if (!kingKey) return false;
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      if (p.slotIdx === ownerSlot || p.eliminated) continue;
      if (this.isSquareAttackedBy(kingKey, p.slotIdx, state)) return true;
    }
    return false;
  };

  // ========================================================================
  // 2. KING MIGRATION & TOMB STONE REACTIVATION
  // ========================================================================
  Proto.applyKingMigration = function(ownerSlot, toKey, state = this._state()) {
    if (!state.settings.kingMigration) return null;
    const tile = state.tiles.get(toKey);
    if (!tile || tile.zoneIdx < 0) return null;

    const z = tile.zoneIdx;
    const player = state.getPlayer(ownerSlot);
    if (!player || player.homeZone === z) return null;

    const zInfo = state.zoneOwners[z];
    if (!zInfo || zInfo.state === 'active') return null; // Cannot take an active player's zone

    const oldZone = player.homeZone;
    if (oldZone >= 0 && state.zoneOwners[oldZone]?.ownerSlot === ownerSlot) {
      state.zoneOwners[oldZone] = { state: 'neutral', ownerSlot: null };
    }

    let reactivatedCount = 0;
    if (zInfo.state === 'eliminated' && zInfo.ownerSlot !== null) {
      const elimSlot = zInfo.ownerSlot;
      for (const cell of state.board.values()) {
        if (cell.piece && cell.piece.tombStone && cell.piece.owner === elimSlot) {
          cell.piece.tombStone = false;
          cell.piece.owner = ownerSlot;
          reactivatedCount++;
        }
        if (cell.bard && cell.bard.tombStone && cell.bard.owner === elimSlot) {
          cell.bard.tombStone = false;
          cell.bard.owner = ownerSlot;
          reactivatedCount++;
        }
      }
    }

    state.zoneOwners[z] = { state: 'active', ownerSlot };
    player.homeZone = z;
    return { newZone: z, oldZone, reactivatedCount };
  };

  // ========================================================================
  // 3. STRICT LEGAL MOVE FILTERING (Never end turn with King in check)
  // ========================================================================
  Proto.getLegalMoves = function(fromKey, moveMode = 'single', state = this._state()) {
    const pseudo = this.getPseudoLegalMoves(fromKey, moveMode, state);
    if (!pseudo.length) return [];

    const legal = [];
    for (let i = 0; i < pseudo.length; i++) {
      const m = pseudo[i];
      const sim = this.cloneSimState(state);
      this.applyMoveToBoard(m, sim);
      if (m.pieceType === 'king') this.applyKingMigration(m.ownerSlot, m.toKey, sim);

      const safeNow = !this.isKingInCheck(m.ownerSlot, sim);

      if (m.endsTurn) {
        if (safeNow) legal.push(m);
      } else {
        // Step 1 of Pawn/Bard: legal if stopping after Step 1 is safe OR a Step-2 move resolves check
        if (safeNow) {
          m.canStopAfterStep1 = true;
          legal.push(m);
        } else {
          sim.pendingStep = {
            tileKey: m.toKey, startKey: m.fromKey, pieceId: m.pieceId,
            moveMode: m.moveMode === 'piece_only' || m.moveMode === 'bard_only' ? 'single' : m.moveMode,
            ownerSlot: m.ownerSlot, step1Key: m.toKey
          };
          const step2Mode = sim.pendingStep.moveMode;
          const step2Pseudo = this.getPseudoLegalMoves(m.toKey, step2Mode, sim);
          let hasSafeStep2 = false;
          for (let j = 0; j < step2Pseudo.length; j++) {
            const sim2 = this.cloneSimState(sim);
            this.applyMoveToBoard(step2Pseudo[j], sim2);
            if (!this.isKingInCheck(m.ownerSlot, sim2)) { hasSafeStep2 = true; break; }
          }
          if (hasSafeStep2) {
            m.canStopAfterStep1 = false;
            legal.push(m);
          }
        }
      }
    }
    return legal;
  };

  Proto.getAllLegalMoves = function(ownerSlot, state = this._state()) {
    const all = [];
    if (state.pendingStep && state.pendingStep.ownerSlot === ownerSlot) {
      return this.getLegalMoves(state.pendingStep.tileKey, state.pendingStep.moveMode, state);
    }
    for (const [k, cell] of state.board.entries()) {
      if (!cell || !cell.piece || cell.piece.tombStone || cell.piece.owner !== ownerSlot) continue;
      const modes = this.getAvailableMoveModes(k, ownerSlot, state);
      for (let m = 0; m < modes.length; m++) {
        const list = this.getLegalMoves(k, modes[m], state);
        for (let i = 0; i < list.length; i++) all.push(list[i]);
      }
    }
    return all;
  };

  Proto.canFinishPendingStep = function(state = this._state()) {
    if (!state.pendingStep) return false;
    return !this.isKingInCheck(state.pendingStep.ownerSlot, state);
  };

  // ========================================================================
  // 4. HOME-ZONE PLACEMENT, PROMOTION & RECRUITMENT
  // ========================================================================
  Proto.getValidHomePlacementTiles = function(targetType, ownerSlot, state = this._state()) {
    const player = state.getPlayer(ownerSlot);
    if (!player) return [];
    const zTiles = state.zoneTiles[player.homeZone] || [];
    const allowBardShare = (targetType === 'bard' && !!state.settings.fairyPieces);
    const out = [];

    for (let i = 0; i < zTiles.length; i++) {
      const k = zTiles[i].key;
      const cell = state.getCell(k);
      if (!cell || !cell.piece) {
        out.push(k);
      } else if (allowBardShare && !cell.bard && !cell.piece.tombStone && cell.piece.owner === ownerSlot) {
        out.push(k);
      }
    }
    return out;
  };

  Proto.getPromotionOptions = function(pieceType, ownerSlot, tileKey, state = this._state()) {
    const math = this._math();
    const player = state.getPlayer(ownerSlot);
    const tile = state.tiles.get(tileKey);
    const cell = state.getCell(tileKey);
    if (!player || !tile || !cell || !cell.piece) return [];

    // Paired Cheto+Bard cannot promote (must split first)
    if (cell.bard) return [];
    if (!math.isValidPromotionZone(player.homeZone, tile.zoneIdx)) return [];

    // Opposing zone must be actively owned by an opponent
    const zInfo = state.zoneOwners?.[tile.zoneIdx];
    if (!zInfo || zInfo.state !== 'active' || zInfo.ownerSlot === null || zInfo.ownerSlot === ownerSlot) {
      return [];
    }

    const fairy = !!state.settings.fairyPieces;
    const isNormal = state.settings.promotionMode === 'normal';

    if (isNormal) {
      if (pieceType !== 'pawn' && !(pieceType === 'bard' && fairy)) return [];
      const opts = [];
      if (pieceType === 'pawn' && fairy) opts.push('bard');
      opts.push('knight', 'lance', 'rook');
      if (fairy) opts.push('witch', 'mage');
      opts.push('queen');
      return opts;
    }

    // Polyeris tiered promotion (stays in place; 1-Queen cap)
    const hasQueen = state.hasActiveQueen(ownerSlot);
    if (pieceType === 'pawn') return fairy ? ['bard'] : ['knight'];
    if (pieceType === 'bard') return ['knight'];
    if (pieceType === 'knight') return ['lance', 'rook'];
    if (pieceType === 'lance' || pieceType === 'rook') return fairy ? ['witch', 'mage'] : (hasQueen ? [] : ['queen']);
    if (pieceType === 'witch' || pieceType === 'mage') return hasQueen ? [] : ['queen'];
    return [];
  };

  Proto.getRecruitableTypes = function(ownerSlot, state = this._state()) {
    if (!state.settings.recruiting || state.pendingStep) return [];
    const player = state.getPlayer(ownerSlot);
    if (!player || player.eliminated) return [];
    if (this.isKingInCheck(ownerSlot, state)) return []; // Recruiting counts as a move; blocked in check

    const fairy = !!state.settings.fairyPieces;
    const hasQueen = state.hasActiveQueen(ownerSlot);
    const queenCap = state.settings.promotionMode === 'polyeris';
    const order = ['pawn', 'bard', 'knight', 'lance', 'rook', 'witch', 'mage', 'queen'];
    const out = [];

    for (let i = 0; i < order.length; i++) {
      const t = order[i];
      if (!fairy && state.isFairyPiece(t)) continue;
      if (t === 'queen' && queenCap && hasQueen) continue;
      const cost = state.getRecruitCost(t);
      if (cost === null || player.points < cost) continue;
      if (this.getValidHomePlacementTiles(t, ownerSlot, state).length === 0) continue;
      out.push(t);
    }
    return out;
  };

  // ========================================================================
  // 5. LIVE TURN EXECUTION, PROMOTION, RECRUITMENT & CHECKMATE LOOP
  // ========================================================================
  Proto._commitCompletedTurn = function(state) {
    if (global.PolyerisState === state && state.gameStarted) {
      if (!state._turnLogCaptured) global.NetTurnLog?.beginTurnCapture?.('polyeris');
      global.NetTurnLog?.finalizeTurnCapture?.('polyeris', state.turnCursor, state.turnNumber);
      state._turnLogCaptured = false;
      global.PolyerisMenuAndHUD?.saveActivePolyerisMatch?.();
      global.NetworkP2PManager?.onTurnAdvancementComplete?.();
    } else {
      state._turnLogCaptured = false;
    }
  };

  Proto.executeMove = function(move, state = this._state()) {
    if (!move || state.gameOver) return { ok: false };
    const player = state.getPlayer(move.ownerSlot);
    if (!player) return { ok: false };

    if (global.PolyerisState === state && state.gameStarted && !state._turnLogCaptured) {
      global.NetTurnLog?.beginTurnCapture?.('polyeris');
      state._turnLogCaptured = true;
    }

    const res = this.applyMoveToBoard(move, state);
    if (!res) return { ok: false };

    if (res.capturedPoints > 0) {
      player.points += res.capturedPoints;
    }

    // Track En Passant if a Pawn/Bard just completed Step 2 onto an empty tile
    if (move.isStep2 && !move.isCapture && !move.isJoin && state.pendingStep) {
      state.enPassantTarget = {
        skipKey: state.pendingStep.step1Key,
        targetKey: move.toKey,
        ownerSlot: move.ownerSlot,
        pieceId: move.pieceId,
        turnCreated: state.turnNumber
      };
    }

    // Check King Migration on landing
    let migration = null;
    if (move.pieceType === 'king') {
      migration = this.applyKingMigration(move.ownerSlot, move.toKey, state);
    }

    state.lastMove = { fromKey: move.fromKey, toKey: move.toKey, ownerSlot: move.ownerSlot };

    // Handle Step 1 of Pawn/Bard -> enter pendingStep if legal Step-2 moves exist
    if (!move.endsTurn) {
      const nextMode = (move.moveMode === 'piece_only' || move.moveMode === 'bard_only') ? 'single' : move.moveMode;
      state.pendingStep = {
        tileKey: move.toKey,
        startKey: move.fromKey,
        pieceId: move.pieceId,
        moveMode: nextMode,
        ownerSlot: move.ownerSlot,
        step1Key: move.toKey
      };
      const step2Moves = this.getLegalMoves(move.toKey, nextMode, state);
      if (step2Moves.length > 0) {
        return { ok: true, status: 'pending_step2', migration, capturedPoints: res.capturedPoints };
      }
      // No legal step-2 moves -> auto-finish step 1
      return this.finishPendingStep(state);
    }

    state.pendingStep = null;
    return this._afterMoveComplete(move.toKey, move.ownerSlot, state, { migration, capturedPoints: res.capturedPoints });
  };

  Proto.finishPendingStep = function(state = this._state()) {
    if (!state.pendingStep) return { ok: false };
    if (!this.canFinishPendingStep(state)) return { ok: false, reason: 'in_check' };
    const { tileKey, ownerSlot } = state.pendingStep;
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
    if (!player || !chosenType || !placementKey) return { ok: false };

    const isRescue = !!(state.pendingEmergencyRescue && state.pendingEmergencyRescue.ownerSlot === ownerSlot);
    const cost = state.getRecruitCost(chosenType);
    if (cost === null || player.points < cost) return { ok: false };

    const validTiles = this.getValidHomePlacementTiles(chosenType, ownerSlot, state);
    if (!validTiles.includes(placementKey)) return { ok: false };

    if (global.PolyerisState === state && state.gameStarted && !state._turnLogCaptured) {
      global.NetTurnLog?.beginTurnCapture?.('polyeris');
      state._turnLogCaptured = true;
    }

    player.points -= cost;
    const spawned = state.makeCheto(isRescue ? 'king' : chosenType, ownerSlot);
    const dest = state.getCell(placementKey);
    if (!isRescue && chosenType === 'bard' && dest && dest.piece && !dest.bard) {
      state.board.set(placementKey, { piece: dest.piece, bard: spawned });
    } else {
      state.board.set(placementKey, { piece: spawned, bard: null });
    }
    state.lastMove = { fromKey: placementKey, toKey: placementKey, ownerSlot };
    state.pendingRecruit = null;

    if (isRescue) {
      // Emergency Queen recruit auto-promoted to King -> immediately restart check evaluation!
      state.pendingEmergencyRescue = null;
      return Object.assign({ ok: true, status: 'rescue_recheck' }, this.evaluateTurnStart(ownerSlot, state));
    }

    return Object.assign({ ok: true, status: 'turn_advanced' }, this.advanceTurn(state));
  };

  Proto.declineEmergencyRescue = function(state = this._state()) {
    const rescue = state.pendingEmergencyRescue;
    if (!rescue) return { ok: false };
    if (global.PolyerisState === state && state.gameStarted && !state._turnLogCaptured) {
      global.NetTurnLog?.beginTurnCapture?.('polyeris');
      state._turnLogCaptured = true;
    }
    state.pendingEmergencyRescue = null;
    return this._eliminateAndAdvance(rescue.ownerSlot, state);
  };

  Proto.advanceTurn = function(state = this._state()) {
    if (state.gameOver || !state.turnOrder.length) return { turnStatus: 'game_over' };
    this._advancingDepth = (this._advancingDepth || 0) + 1;
    try {
      const len = state.turnOrder.length;
      for (let step = 1; step <= len; step++) {
        const nextIdx = (state.turnCursor + step) % len;
        const slot = state.turnOrder[nextIdx];
        const p = state.getPlayer(slot);
        if (p && !p.eliminated) {
          state.turnCursor = nextIdx;
          state.turnNumber++;
          const res = this.evaluateTurnStart(slot, state);
          if (this._advancingDepth === 1) this._commitCompletedTurn(state);
          return res;
        }
      }
      return { turnStatus: 'game_over' };
    } finally {
      this._advancingDepth = Math.max(0, (this._advancingDepth || 1) - 1);
    }
  };

  Proto.evaluateTurnStart = function(slotIdx, state = this._state()) {
    const player = state.getPlayer(slotIdx);
    if (!player || player.eliminated) return this.advanceTurn(state);

    this.clearExpiredEnPassant(slotIdx, state);
    let guard = 0;

    while (guard++ < 16) {
      const inCheck = this.isKingInCheck(slotIdx, state);
      player.inCheck = inCheck;

      const legalMoves = this.getAllLegalMoves(slotIdx, state);
      if (legalMoves.length > 0) {
        return { turnStatus: 'play', activeSlot: slotIdx, inCheck };
      }

      // No board moves available: check Stalemate vs Checkmate
      if (!inCheck) {
        const recruits = this.getRecruitableTypes(slotIdx, state);
        if (recruits.length > 0) {
          return { turnStatus: 'play', activeSlot: slotIdx, inCheck: false };
        }
        state.gameOver = true;
        state.winnerSlot = null;
        state.endReason = 'stalemate';
        return { turnStatus: 'stalemate', activeSlot: slotIdx };
      }

      // CHECKMATE: Remove checkmated King
      const kingKey = state.findKingTile(slotIdx);
      if (kingKey) {
        const kCell = state.getCell(kingKey);
        if (kCell?.bard) {
          state.board.set(kingKey, { piece: kCell.bard, bard: null });
        } else {
          state.board.delete(kingKey);
        }
      }

      // Queen Succession: existing Queen promotes to King & immediately restarts check evaluation
      if (state.settings.queenSuccession) {
        let queenKey = null;
        for (const [k, c] of state.board.entries()) {
          if (c.piece && !c.piece.tombStone && c.piece.owner === slotIdx && c.piece.type === 'queen') {
            queenKey = k;
            break;
          }
        }
        if (queenKey) {
          state.getCell(queenKey).piece.type = 'king';
          continue; // Immediately restart check evaluation on this same turn!
        }

        // Emergency Queen Recruit Rescue (12 pts + open home-zone tile)
        if (state.settings.recruiting && player.points >= 12) {
          const openTiles = this.getValidHomePlacementTiles('queen', slotIdx, state);
          if (openTiles.length > 0) {
            state.pendingEmergencyRescue = { ownerSlot: slotIdx, cost: 12, validTiles: openTiles };
            return { turnStatus: 'emergency_rescue', activeSlot: slotIdx };
          }
        }
      }

      // No King, no Queen succession -> eliminate player
      return this._eliminateAndAdvance(slotIdx, state);
    }

    return this._eliminateAndAdvance(slotIdx, state);
  };

  Proto._eliminateAndAdvance = function(slotIdx, state = this._state()) {
    const player = state.getPlayer(slotIdx);
    if (player) {
      player.eliminated = true;
      player.inCheck = false;
      if (state.settings.tombStoning) {
        if (player.homeZone >= 0) {
          state.zoneOwners[player.homeZone] = { state: 'eliminated', ownerSlot: slotIdx };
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
    }

    const alive = state.players.filter(p => !p.eliminated);
    if (alive.length <= 1) {
      state.gameOver = true;
      state.winnerSlot = alive.length === 1 ? alive[0].slotIdx : null;
      state.endReason = 'last_standing';
      if (!this._advancingDepth) this._commitCompletedTurn(state);
      return { turnStatus: 'game_over', winnerSlot: state.winnerSlot };
    }

    return this.advanceTurn(state);
  };

  if (global.ROLL_CALL) {
    global.ROLL_CALL.set('Polyeris_Rules_1.1', global.PolyerisRules);
  }
})(typeof window !== 'undefined' ? window : this);
