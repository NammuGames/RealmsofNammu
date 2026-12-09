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

  /**
   * Returns `{ isKnight, pathTiles }` if `cheto` at `fromKey` threatens or defends `targetKey`,
   * or `null` otherwise. Used by Target Mode & Check-locked inspection.
   */
  Proto._getChetoAttackPathToTile = function(fromKey, cheto, attackerHomeZone, targetKey, state = this._state()) {
    const math = this._math();
    const fromTile = state.tiles.get(fromKey);
    const tgtTile = state.tiles.get(targetKey);
    if (!fromTile || !tgtTile || !cheto || cheto.tombStone || fromKey === targetKey) return null;

    const type = cheto.type;
    const dqTot = tgtTile.q - fromTile.q;
    const drTot = tgtTile.r - fromTile.r;

    if (type === 'pawn' || type === 'bard') {
      const [dL, dR] = math.getZoneForwardDirs(attackerHomeZone);
      const qL = fromTile.q + dL[0], rL = fromTile.r + dL[1];
      const qR = fromTile.q + dR[0], rR = fromTile.r + dR[1];
      const keyL = math.keyOf(qL, rL);
      const keyR = math.keyOf(qR, rR);
      if (keyL === targetKey || keyR === targetKey) {
        return { isKnight: false, pathTiles: [fromKey, targetKey] };
      }
      const s1LEmpty = state.tiles.has(keyL) && !state.getCell(keyL)?.piece;
      const s1REmpty = state.tiles.has(keyR) && !state.getCell(keyR)?.piece;
      if (s1LEmpty && math.keyOf(qL + dL[0], rL + dL[1]) === targetKey) {
        return { isKnight: false, pathTiles: [fromKey, keyL, targetKey] };
      }
      if (s1REmpty && math.keyOf(qR + dR[0], rR + dR[1]) === targetKey) {
        return { isKnight: false, pathTiles: [fromKey, keyR, targetKey] };
      }
      if ((s1LEmpty || s1REmpty) && math.keyOf(fromTile.q + dL[0] + dR[0], fromTile.r + dL[1] + dR[1]) === targetKey) {
        const pathTiles = (s1LEmpty && s1REmpty)
          ? [fromKey, keyL, keyR, targetKey]
          : [fromKey, s1LEmpty ? keyL : keyR, targetKey];
        return { isKnight: false, pathTiles };
      }
      return null;
    }

    const checkKnightPath = () => {
      const lp = math.findKnightLeapPath?.(dqTot, drTot);
      if (!lp) return null;
      return {
        isKnight: true,
        pathTiles: [fromKey, targetKey]
      };
    };

    const checkRayPath = (rays) => {
      for (let i = 0; i < rays.length; i++) {
        const [dq, dr] = rays[i];
        let cq = fromTile.q + dq;
        let cr = fromTile.r + dr;
        const trail = [fromKey];
        while (true) {
          const k = math.keyOf(cq, cr);
          if (!state.tiles.has(k)) break;
          trail.push(k);
          if (k === targetKey) return { isKnight: false, pathTiles: trail };
          if (state.getCell(k)?.piece) break;
          cq += dq;
          cr += dr;
        }
      }
      return null;
    };

    const diagRays = () => {
      if (state.settings.forwardLongDiagonals) return math.DIAG_DIRS;
      const [fwd, back] = math.getZoneForwardBackDiags(attackerHomeZone);
      return math.DIAG_DIRS.filter(d => !dirMatches(d, fwd) && !dirMatches(d, back));
    };

    if (type === 'knight') return checkKnightPath();
    if (type === 'rook')   return checkRayPath(math.ADJ_DIRS);
    if (type === 'lance')  return checkRayPath(diagRays());
    if (type === 'witch')  return checkKnightPath() || checkRayPath(diagRays());
    if (type === 'mage')   return checkKnightPath() || checkRayPath(math.ADJ_DIRS);
    if (type === 'queen')  return checkRayPath(math.ADJ_DIRS) || checkRayPath(diagRays());
    if (type === 'king') {
      for (let i = 0; i < math.ADJ_DIRS.length; i++) {
        if (math.ADJ_DIRS[i][0] === dqTot && math.ADJ_DIRS[i][1] === drTot) {
          return { isKnight: false, pathTiles: [fromKey, targetKey] };
        }
      }
      for (let i = 0; i < math.DIAG_DIRS.length; i++) {
        if (math.DIAG_DIRS[i][0] === dqTot && math.DIAG_DIRS[i][1] === drTot) {
          return { isKnight: false, pathTiles: [fromKey, targetKey] };
        }
      }
    }
    return null;
  };

  /**
   * Computes all tiles threatened or defended by `ownerSlot` (for Button 2 Threat Map):
   *   - `empty`: Set<tileKey>
   *   - `friendly`: Set<tileKey> (occupied by ownerSlot's own active CheTos)
   *   - `enemy`: Map<tileKey, enemyOwnerSlot> (occupied by opposing active CheTos)
   */
  Proto.getPlayerThreatMap = function(ownerSlot, state = this._state()) {
    const empty = new Set();
    const friendly = new Set();
    const enemy = new Map();
    const math = this._math();
    const player = state?.getPlayer?.(ownerSlot);
    if (!math || !player || player.eliminated) return { empty, friendly, enemy };

    const recordTile = (k) => {
      if (!state.tiles.has(k)) return 'offboard';
      const cell = state.getCell(k);
      if (!cell || !cell.piece) {
        empty.add(k);
        return 'empty';
      }
      if (cell.piece.tombStone) return 'blocked'; // Tombstones block rays but are not active targets
      if (cell.piece.owner === ownerSlot) friendly.add(k);
      else enemy.set(k, cell.piece.owner);
      return 'blocked';
    };

    const diagRays = () => {
      if (state.settings.forwardLongDiagonals) return math.DIAG_DIRS;
      const [fwd, back] = math.getZoneForwardBackDiags(player.homeZone);
      return math.DIAG_DIRS.filter(d => !dirMatches(d, fwd) && !dirMatches(d, back));
    };

    const traceCheto = (fromTile, type) => {
      if (type === 'pawn' || type === 'bard') {
        const [dL, dR] = math.getZoneForwardDirs(player.homeZone);
        const qL = fromTile.q + dL[0], rL = fromTile.r + dL[1];
        const qR = fromTile.q + dR[0], rR = fromTile.r + dR[1];
        const r1L = recordTile(math.keyOf(qL, rL));
        const r1R = recordTile(math.keyOf(qR, rR));
        if (r1L === 'empty') {
          recordTile(math.keyOf(qL + dL[0], rL + dL[1]));
          recordTile(math.keyOf(qL + dR[0], rL + dR[1]));
        }
        if (r1R === 'empty') {
          recordTile(math.keyOf(qR + dL[0], rR + dL[1]));
          recordTile(math.keyOf(qR + dR[0], rR + dR[1]));
        }
        return;
      }
      const addKnights = () => {
        for (let i = 0; i < math.KNIGHT_LEAPS.length; i++) {
          recordTile(math.keyOf(fromTile.q + math.KNIGHT_LEAPS[i][0], fromTile.r + math.KNIGHT_LEAPS[i][1]));
        }
      };
      const addRays = (rays) => {
        for (let i = 0; i < rays.length; i++) {
          const [dq, dr] = rays[i];
          let cq = fromTile.q + dq, cr = fromTile.r + dr;
          while (recordTile(math.keyOf(cq, cr)) === 'empty') {
            cq += dq; cr += dr;
          }
        }
      };
      if (type === 'knight') addKnights();
      else if (type === 'rook') addRays(math.ADJ_DIRS);
      else if (type === 'lance') addRays(diagRays());
      else if (type === 'witch') { addKnights(); addRays(diagRays()); }
      else if (type === 'mage') { addKnights(); addRays(math.ADJ_DIRS); }
      else if (type === 'queen') { addRays(math.ADJ_DIRS); addRays(diagRays()); }
      else if (type === 'king') {
        for (let i = 0; i < math.ADJ_DIRS.length; i++) {
          recordTile(math.keyOf(fromTile.q + math.ADJ_DIRS[i][0], fromTile.r + math.ADJ_DIRS[i][1]));
        }
        for (let i = 0; i < math.DIAG_DIRS.length; i++) {
          recordTile(math.keyOf(fromTile.q + math.DIAG_DIRS[i][0], fromTile.r + math.DIAG_DIRS[i][1]));
        }
      }
    };

    for (const [k, cell] of state.board.entries()) {
      if (!cell || !cell.piece || cell.piece.tombStone || cell.piece.owner !== ownerSlot) continue;
      const fromTile = state.tiles.get(k);
      if (!fromTile) continue;
      traceCheto(fromTile, cell.piece.type);
      if (cell.bard && !cell.bard.tombStone) traceCheto(fromTile, cell.bard.type);
    }

    return { empty, friendly, enemy };
  };

  /**
   * Returns all active CheTos threatening or defending `targetKey`, ordered by `state.turnOrder`,
   * with full path tiles and `isKnight` flag for Target Mode / Check Lock rendering.
   */
  Proto.getTargetThreatsForTile = function(targetKey, state = this._state()) {
    const out = [];
    if (!state || !targetKey || !state.tiles.has(targetKey)) return out;
    const order = state.turnOrder || [];

    for (let oi = 0; oi < order.length; oi++) {
      const slotIdx = order[oi];
      const player = state.getPlayer(slotIdx);
      if (!player || player.eliminated) continue;
      const colorHex = state.getColorHex(player.colorKey);

      for (const [k, cell] of state.board.entries()) {
        if (!cell || !cell.piece || cell.piece.tombStone || cell.piece.owner !== slotIdx) continue;
        if (k === targetKey) continue;

        const pHit = this._getChetoAttackPathToTile(k, cell.piece, player.homeZone, targetKey, state);
        if (pHit) {
          out.push({
            ownerSlot: slotIdx,
            colorHex,
            fromKey: k,
            pieceType: cell.piece.type,
            isKnight: pHit.isKnight,
            pathTiles: pHit.pathTiles,
            turnOrderIdx: oi
          });
        }
        if (cell.bard && !cell.bard.tombStone) {
          const bHit = this._getChetoAttackPathToTile(k, cell.bard, player.homeZone, targetKey, state);
          if (bHit && (!pHit || pHit.isKnight !== bHit.isKnight)) {
            out.push({
              ownerSlot: slotIdx,
              colorHex,
              fromKey: k,
              pieceType: cell.bard.type,
              isKnight: bHit.isKnight,
              pathTiles: bHit.pathTiles,
              turnOrderIdx: oi
            });
          }
        }
      }
    }
    return out;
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
      if (!this.isKingInCheck(m.ownerSlot, sim)) {
        legal.push(m);
      }
    }
    return legal;
  };

  Proto.getLegalMoveModes = function(fromKey, ownerSlot, state = this._state()) {
    const modes = this.getAvailableMoveModes(fromKey, ownerSlot, state);
    return modes.filter(mode => this.getLegalMoves(fromKey, mode, state).length > 0);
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
    const inCheck = (targetType !== 'king') && this.isKingInCheck(ownerSlot, state);
    const allowBardShare = (!inCheck && targetType === 'bard' && !!state.settings.fairyPieces);
    const out = [];

    const isTileThreatened = (tileKey) => {
      for (let oi = 0; oi < state.players.length; oi++) {
        const opp = state.players[oi];
        if (opp.slotIdx === ownerSlot || opp.eliminated) continue;
        if (this.isSquareAttackedBy(tileKey, opp.slotIdx, state)) return true;
      }
      return false;
    };

    for (let i = 0; i < zTiles.length; i++) {
      const k = zTiles[i].key;
      const cell = state.getCell(k);
      if (!cell || !cell.piece) {
        if (targetType === 'king') {
          if (!isTileThreatened(k)) out.push(k);
        } else if (inCheck) {
          // While in check, an empty home-zone spawn tile is valid only if placing a CheTo there blocks check
          const sim = this.cloneSimState(state);
          sim.board.set(k, { piece: state.makeCheto(targetType, ownerSlot, true), bard: null });
          if (!this.isKingInCheck(ownerSlot, sim)) out.push(k);
        } else {
          out.push(k);
        }
      } else if (allowBardShare && !cell.bard && !cell.piece.tombStone && cell.piece.owner === ownerSlot) {
        out.push(k);
      }
    }
    return out;
  };

  Proto._isQueenCapActive = function(state = this._state()) {
    return !!state?.settings?.queenSuccession;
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
    const queenCap = this._isQueenCapActive(state);
    const chain = ['pawn', 'bard', 'knight', 'lance', 'rook', 'witch', 'mage', 'queen']
      .filter(t => fairy || !state.isFairyPiece(t));

    if (isNormal) {
      if (pieceType !== 'pawn' && !(pieceType === 'bard' && fairy)) return [];
      const curVal = state.getPieceValue(pieceType);
      return chain.filter(t => state.getPieceValue(t) > curVal && !(t === 'queen' && queenCap && state.hasActiveQueen(ownerSlot)));
    }

    // Single linear promotion line (stays in place; stops at Queen; 1-Queen cap only if Queen Succession is ON)
    const idx = chain.indexOf(pieceType);
    if (idx < 0 || idx + 1 >= chain.length) return [];
    const nextType = chain[idx + 1];
    if (nextType === 'queen' && queenCap && state.hasActiveQueen(ownerSlot)) return [];
    return [nextType];
  };

  Proto.getRecruitableTypes = function(ownerSlot, state = this._state()) {
    if (!state.settings.recruiting || state.pendingStep) return [];
    const player = state.getPlayer(ownerSlot);
    if (!player || player.eliminated) return [];

    const fairy = !!state.settings.fairyPieces;
    const hasQueen = state.hasActiveQueen(ownerSlot);
    const queenCap = this._isQueenCapActive(state);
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
