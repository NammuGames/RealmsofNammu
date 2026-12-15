/**
 * @fileoverview Polyeris/cells/core/Polyeris_Rules_Core.js - Polyeris Movement Generator & Board Simulator
 * @description Part 1.0 of Polyeris_Rules:
 *   - Pseudo-legal move generation for all 9 CheTos (Pawn, Bard, Knight, Lance, Rook, Witch, Mage, Queen, King)
 *   - 2-step Pawn/Bard turn flow (stop after 1, change direction, mandatory stop on step-1 capture)
 *   - En Passant capture onto skipped step-1 tile
 *   - Bard co-occupancy (joining ends turn, move together vs split independently, paired capture awards both)
 *   - Respects Forward Long-Range Diagonals, En Passant, Fairy Pieces, and Tomb Stone blocking
 * Part 1.1 attaches attack/check/checkmate filtering, Queen succession, Promotion, Recruitment & King migration.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  function dirMatches(d, target) {
    return d[0] === target[0] && d[1] === target[1];
  }

  class PolyerisRulesClass {
    constructor() {}

    _math() { return global.PolyerisBoardMath; }
    _state() { return global.PolyerisState; }

    /**
     * Returns available move modes for a tile owned by `ownerSlot`:
     * - Unpaired tile: ['single']
     * - Paired tile (Cheto + Bard): ['pair', 'piece_only', 'bard_only']
     */
    getAvailableMoveModes(tileKey, ownerSlot, state = this._state()) {
      if (!state) return [];
      const cell = state.getCell(tileKey);
      if (!cell || !cell.piece || cell.piece.tombStone || cell.piece.owner !== ownerSlot) return [];

      // During a pending step-2 Pawn/Bard move, lock to the active moveMode
      if (state.pendingStep) {
        if (state.pendingStep.tileKey !== tileKey) return [];
        return [state.pendingStep.moveMode];
      }

      if (cell.bard && !cell.bard.tombStone) {
        return ['pair', 'piece_only', 'bard_only'];
      }
      return ['single'];
    }

    /**
     * Resolves which Cheto drives movement for a given cell & moveMode.
     */
    _getMovingCheto(cell, moveMode) {
      if (!cell || !cell.piece) return null;
      if (moveMode === 'bard_only') return cell.bard || null;
      return cell.piece;
    }

    /**
     * Checks whether moving `movingCheto` with `moveMode` onto friendly `targetCell` is a valid Bard join.
     */
    _canJoinFriendly(movingCheto, moveMode, targetCell, state) {
      if (!movingCheto || !targetCell || !targetCell.piece) return false;
      if (!state.settings.fairyPieces) return false;
      if (moveMode === 'pair') return false;          // Cannot stack a 3rd piece onto a pair
      if (targetCell.bard) return false;              // Target tile is already paired
      if (targetCell.piece.tombStone) return false;
      if (targetCell.piece.owner !== movingCheto.owner) return false;
      return movingCheto.type === 'bard' || targetCell.piece.type === 'bard';
    }

    /**
     * Generates all pseudo-legal moves for `(fromKey, moveMode)` without check filtering.
     * Each move object:
     *   { fromKey, toKey, moveMode, ownerSlot, pieceId, pieceType,
     *     isCapture, isEnPassant, epCaptureKey, isJoin, isStep2, endsTurn }
     */
    getPseudoLegalMoves(fromKey, moveMode = 'single', state = this._state()) {
      const math = this._math();
      if (!state || !math) return [];

      const cell = state.getCell(fromKey);
      if (!cell || !cell.piece || cell.piece.tombStone) return [];

      const ownerSlot = cell.piece.owner;
      const player = state.getPlayer(ownerSlot);
      if (!player || player.eliminated) return [];

      // If mid-turn on Step 2, only the pending piece can move
      const isStep2 = !!(state.pendingStep && state.pendingStep.tileKey === fromKey);
      if (state.pendingStep && !isStep2) return [];
      if (isStep2 && moveMode !== state.pendingStep.moveMode) return [];

      if (moveMode === 'pair' && !cell.bard) return [];
      if (moveMode === 'bard_only' && !cell.bard) return [];

      const moving = this._getMovingCheto(cell, moveMode);
      if (!moving || moving.tombStone) return [];

      const fromTile = state.tiles.get(fromKey);
      if (!fromTile) return [];

      const moves = [];
      const type = moving.type;
      const isTwoStepType = (type === 'pawn' || type === 'bard');
      const hasPairedBard = (moveMode === 'pair' && !!(cell.bard && !cell.bard.tombStone));
      const canEnPassant = isTwoStepType || hasPairedBard;

      const tryPushTarget = (tq, tr, allowCapture = true, allowJoin = true, extra = null) => {
        const toKey = math.keyOf(tq, tr);
        if (!state.tiles.has(toKey)) return 'offboard';

        const skipIfCovered = !!(extra?.covered && extra.covered.has(toKey));
        const target = state.getCell(toKey);
        const occupied = !!(target && target.piece);
        const step2Flag = !!(extra?.isStep2 || isStep2);
        const baseExtra = extra ? {
          step1Key: extra.step1Key || null,
          altStep1Key: extra.altStep1Key || null,
          skipKeys: extra.skipKeys || null,
          pathTiles: extra.pathTiles || null,
          isKnightLeap: !!extra.isKnightLeap
        } : { step1Key: null, altStep1Key: null, skipKeys: null, pathTiles: null, isKnightLeap: false };

        if (!occupied) {
          // En Passant capture onto skipped joint tile (Pawn, Bard, or any paired CheTo+Bard)
          const ep = state.enPassantTarget;
          const epHit = !!(ep && (Array.isArray(ep.skipKeys) ? ep.skipKeys.includes(toKey) : ep.skipKey === toKey));
          if (
            allowCapture &&
            canEnPassant &&
            state.settings.enPassant &&
            ep &&
            ep.ownerSlot !== ownerSlot &&
            epHit
          ) {
            const epCell = state.getCell(ep.targetKey);
            const epPairedBard = !!(epCell?.bard && !epCell.bard.tombStone);
            if (epCell?.piece && !epCell.piece.tombStone && epCell.piece.owner === ep.ownerSlot && (epPairedBard || epCell.piece.type !== 'king')) {
              if (!skipIfCovered) {
                moves.push(Object.assign({
                  fromKey, toKey, moveMode, ownerSlot,
                  pieceId: moving.id, pieceType: type,
                  isCapture: true, isEnPassant: true, epCaptureKey: ep.targetKey,
                  isJoin: false, isStep2: step2Flag, endsTurn: true
                }, baseExtra));
              }
              return 'empty';
            }
          }

          if (!skipIfCovered) {
            moves.push(Object.assign({
              fromKey, toKey, moveMode, ownerSlot,
              pieceId: moving.id, pieceType: type,
              isCapture: false, isEnPassant: false, epCaptureKey: null,
              isJoin: false, isStep2: step2Flag,
              endsTurn: true
            }, baseExtra));
          }
          return 'empty';
        }

        // Occupied by Tomb Stone -> solid obstacle, cannot capture or join
        if (target.piece.tombStone) return 'blocked';

        // Occupied by Friendly -> check valid Bard join; blocks sliding past regardless
        if (target.piece.owner === ownerSlot) {
          if (!skipIfCovered && allowJoin && this._canJoinFriendly(moving, moveMode, target, state)) {
            moves.push(Object.assign({
              fromKey, toKey, moveMode, ownerSlot,
              pieceId: moving.id, pieceType: type,
              isCapture: false, isEnPassant: false, epCaptureKey: null,
              isJoin: true, isStep2: step2Flag, endsTurn: true
            }, baseExtra));
          }
          return 'blocked';
        }

        // Occupied by Enemy -> Kings cannot be captured; all others can be captured
        if (!skipIfCovered && allowCapture && target.piece.type !== 'king') {
          moves.push(Object.assign({
            fromKey, toKey, moveMode, ownerSlot,
            pieceId: moving.id, pieceType: type,
            isCapture: true, isEnPassant: false, epCaptureKey: null,
            isJoin: false, isStep2: step2Flag, endsTurn: true
          }, baseExtra));
        }
        return 'blocked';
      };

      const addSlidingRays = (rays) => {
        for (let i = 0; i < rays.length; i++) {
          const [dq, dr] = rays[i];
          let cq = fromTile.q + dq;
          let cr = fromTile.r + dr;
          const trail = [fromKey];
          while (true) {
            const toK = math.keyOf(cq, cr);
            const nextTrail = trail.concat(toK);
            const res = tryPushTarget(cq, cr, true, true, { pathTiles: nextTrail });
            if (res !== 'empty') break;
            trail.push(toK);
            cq += dq;
            cr += dr;
          }
        }
      };

      const getAllowedDiagRays = () => {
        if (state.settings.forwardLongDiagonals) return math.DIAG_DIRS;
        const [fwd, back] = math.getZoneForwardBackDiags(player.homeZone);
        return math.DIAG_DIRS.filter(d => !dirMatches(d, fwd) && !dirMatches(d, back));
      };

      const addKnightLeaps = () => {
        const leapDefs = math.KNIGHT_LEAP_PATHS || [];
        for (let i = 0; i < leapDefs.length; i++) {
          const lp = leapDefs[i];
          const [a0, a1] = lp.straight;
          const p1 = math.keyOf(fromTile.q + a0, fromTile.r + a1);
          const p2 = math.keyOf(fromTile.q + 2 * a0, fromTile.r + 2 * a1);
          const p3 = math.keyOf(fromTile.q + lp.dq, fromTile.r + lp.dr);
          tryPushTarget(fromTile.q + lp.dq, fromTile.r + lp.dr, true, true, {
            isKnightLeap: true,
            pathTiles: [fromKey, p1, p2, p3]
          });
        }
      };

      const addForwardTwoStepMoves = (coveredSet = null) => {
        // Single-move 1-step & 2-step forward options (2-step records skipped step-1 joint for En Passant)
        const [dL, dR] = math.getZoneForwardDirs(player.homeZone);
        const s1Lq = fromTile.q + dL[0], s1Lr = fromTile.r + dL[1];
        const s1Rq = fromTile.q + dR[0], s1Rr = fromTile.r + dR[1];
        const keyL = math.keyOf(s1Lq, s1Lr);
        const keyR = math.keyOf(s1Rq, s1Rr);

        const resL = tryPushTarget(s1Lq, s1Lr, true, true, { isStep2: false, pathTiles: [fromKey, keyL], covered: coveredSet });
        const resR = tryPushTarget(s1Rq, s1Rr, true, true, { isStep2: false, pathTiles: [fromKey, keyR], covered: coveredSet });

        const s1LEmpty = (resL === 'empty');
        const s1REmpty = (resR === 'empty');

        if (!isStep2) {
          if (s1LEmpty) {
            const qLL = s1Lq + dL[0], rLL = s1Lr + dL[1];
            const keyLL = math.keyOf(qLL, rLL);
            tryPushTarget(qLL, rLL, true, true, {
              isStep2: true, step1Key: keyL, skipKeys: [keyL],
              pathTiles: [fromKey, keyL, keyLL], covered: coveredSet
            });
          }
          if (s1REmpty) {
            const qRR = s1Rq + dR[0], rRR = s1Rr + dR[1];
            const keyRR = math.keyOf(qRR, rRR);
            tryPushTarget(qRR, rRR, true, true, {
              isStep2: true, step1Key: keyR, skipKeys: [keyR],
              pathTiles: [fromKey, keyR, keyRR], covered: coveredSet
            });
          }
          if (s1LEmpty || s1REmpty) {
            const qC = fromTile.q + dL[0] + dR[0];
            const rC = fromTile.r + dL[1] + dR[1];
            const keyC = math.keyOf(qC, rC);
            const canToggleJoint = (s1LEmpty && s1REmpty);
            const defaultJoint = s1LEmpty ? keyL : keyR;
            const pathTiles = [fromKey, defaultJoint, keyC];
            tryPushTarget(qC, rC, true, true, {
              isStep2: true,
              step1Key: defaultJoint,
              altStep1Key: canToggleJoint ? keyR : null,
              skipKeys: [defaultJoint],
              pathTiles,
              covered: coveredSet
            });
          }
        }
      };

      if (type === 'pawn' || type === 'bard') {
        addForwardTwoStepMoves(null);
      } else if (type === 'knight') {
        addKnightLeaps();
      } else if (type === 'lance') {
        addSlidingRays(getAllowedDiagRays());
      } else if (type === 'rook') {
        addSlidingRays(math.ADJ_DIRS);
        // Castling (always active; unmoved Rook + unmoved King in home zone, not in Check, destinations vacant)
        if (!isStep2 && !moving.hasMoved) {
          const isFull = state.isFullBoard ? state.isFullBoard() : (state.settings?.fullBoard !== false);
          const cfgs = math.getCastlingConfigs?.(player.homeZone, isFull) || [];
          for (let ci = 0; ci < cfgs.length; ci++) {
            const cfg = cfgs[ci];
            if (fromKey !== cfg.rookFromKey) continue;
            if (state.getCell(cfg.rookToKey)?.piece || state.getCell(cfg.kingToKey)?.piece) continue;
            const kCell = state.getCell(cfg.kingFromKey);
            if (!kCell?.piece || kCell.piece.tombStone || kCell.piece.owner !== ownerSlot || kCell.piece.type !== 'king' || kCell.piece.hasMoved) {
              continue;
            }
            if (this.isKingInCheck?.(ownerSlot, state)) break;
            moves.push({
              fromKey,
              toKey: cfg.rookToKey,
              moveMode,
              ownerSlot,
              pieceId: moving.id,
              pieceType: 'rook',
              isCapture: false,
              isEnPassant: false,
              epCaptureKey: null,
              isJoin: false,
              isStep2: false,
              isCastling: true,
              castleSide: cfg.side,
              kingFromKey: cfg.kingFromKey,
              kingToKey: cfg.kingToKey,
              step1Key: null,
              altStep1Key: null,
              skipKeys: null,
              pathTiles: [fromKey, cfg.rookToKey],
              isKnightLeap: false,
              endsTurn: true
            });
          }
        }
      } else if (type === 'witch') {
        addKnightLeaps();
        addSlidingRays(getAllowedDiagRays());
      } else if (type === 'mage') {
        addKnightLeaps();
        addSlidingRays(math.ADJ_DIRS);
      } else if (type === 'queen') {
        addSlidingRays(math.ADJ_DIRS);
        addSlidingRays(getAllowedDiagRays());
      } else if (type === 'king') {
        for (let i = 0; i < math.ADJ_DIRS.length; i++) {
          const [dq, dr] = math.ADJ_DIRS[i];
          const toK = math.keyOf(fromTile.q + dq, fromTile.r + dr);
          tryPushTarget(fromTile.q + dq, fromTile.r + dr, true, true, { pathTiles: [fromKey, toK] });
        }
        for (let i = 0; i < math.DIAG_DIRS.length; i++) {
          const [dq, dr] = math.DIAG_DIRS[i];
          const toK = math.keyOf(fromTile.q + dq, fromTile.r + dr);
          tryPushTarget(fromTile.q + dq, fromTile.r + dr, true, true, { pathTiles: [fromKey, toK] });
        }
      }

      // Paired CheTo moving together ('pair'): primary CheTo is favored; paired Bard fills any uncovered gaps
      if (hasPairedBard && !isTwoStepType) {
        const covered = new Set(moves.map(m => m.toKey));
        addForwardTwoStepMoves(covered);
      }

      return moves;
    }

    /**
     * Returns the ordered tile-key path from `move.fromKey` to `move.toKey`
     * (including 4-tile Knight paths [P0, P1, P2, P3], step-by-step rays, or 2-step Pawn/Bard trails).
     */
    getMovePathTiles(move, state = this._state()) {
      if (!move) return [];
      if (Array.isArray(move.pathTiles) && move.pathTiles.length >= 1) return move.pathTiles.slice();
      const { fromKey, toKey } = move;
      if (!fromKey) return toKey ? [toKey] : [];
      if (!toKey || fromKey === toKey) return [fromKey];

      const math = this._math();
      if (!math) return [fromKey, toKey];
      const f = math.parseKey(fromKey);
      const t = math.parseKey(toKey);
      const dq = t.q - f.q;
      const dr = t.r - f.r;

      // Knight 3-straight + 1-hook path (4 tiles total)
      const leap = math.findKnightLeapPath?.(dq, dr);
      if (leap && (move.isKnightLeap || move.pieceType === 'knight' || move.pieceType === 'witch' || move.pieceType === 'mage')) {
        const [a0, a1] = leap.straight;
        return [
          fromKey,
          math.keyOf(f.q + a0, f.r + a1),
          math.keyOf(f.q + 2 * a0, f.r + 2 * a1),
          toKey
        ];
      }

      // Explicit 2-step Pawn/Bard joint path (must check before collinear DIAG_DIRS ray)
      if (move.step1Key && (move.isStep2 || move.pieceType === 'pawn' || move.pieceType === 'bard')) {
        return [fromKey, move.step1Key, toKey];
      }

      // Collinear ADJ or DIAG ray
      const allDirs = math.ADJ_DIRS.concat(math.DIAG_DIRS);
      for (let i = 0; i < allDirs.length; i++) {
        const [sq, sr] = allDirs[i];
        let steps = 0;
        if (sq !== 0 && dq % sq === 0) steps = dq / sq;
        else if (sr !== 0 && dr % sr === 0) steps = dr / sr;
        if (steps > 0 && sq * steps === dq && sr * steps === dr) {
          const out = [fromKey];
          for (let s = 1; s <= steps; s++) out.push(math.keyOf(f.q + sq * s, f.r + sr * s));
          return out;
        }
      }

      if (move.step1Key) return [fromKey, move.step1Key, toKey];
      return [fromKey, toKey];
    }

    /**
     * Low-level board mutation applying a single move (used both for live execution and check simulation).
     * Returns a compact summary `{ capturedPieces, capturedPoints, movedPiece, movedBard, createdEnPassant }`.
     */
    applyMoveToBoard(move, state = this._state()) {
      const fromCell = state.getCell(move.fromKey);
      if (!fromCell || !fromCell.piece) return null;

      let movingPiece = null;
      let movingBard = null;

      // 1. Extract moving Cheto(s) from origin cell
      if (move.moveMode === 'pair') {
        movingPiece = fromCell.piece;
        movingBard = fromCell.bard;
        state.board.delete(move.fromKey);
      } else if (move.moveMode === 'piece_only') {
        movingPiece = fromCell.piece;
        // Promote remaining Bard into primary slot so cell.piece is always populated
        state.board.set(move.fromKey, { piece: fromCell.bard, bard: null });
      } else if (move.moveMode === 'bard_only') {
        movingPiece = fromCell.bard;
        state.board.set(move.fromKey, { piece: fromCell.piece, bard: null });
      } else {
        movingPiece = fromCell.piece;
        movingBard = fromCell.bard || null;
        state.board.delete(move.fromKey);
      }

      // 2. Resolve captures (normal or En Passant)
      const capturedPieces = [];
      let capturedPoints = 0;

      if (move.isEnPassant && move.epCaptureKey) {
        const epCell = state.getCell(move.epCaptureKey);
        if (epCell?.piece) {
          if (epCell.bard && !epCell.bard.tombStone) {
            // Paired enemy: En Passant captures only the Bard (leaving partner intact on tile)
            capturedPieces.push(epCell.bard);
            capturedPoints += state.getPieceValue(epCell.bard.type);
            epCell.bard = null;
          } else {
            capturedPieces.push(epCell.piece);
            capturedPoints += state.getPieceValue(epCell.piece.type);
            state.board.delete(move.epCaptureKey);
          }
        }
      } else if (move.isCapture) {
        const tgt = state.getCell(move.toKey);
        if (tgt?.piece) {
          capturedPieces.push(tgt.piece);
          capturedPoints += state.getPieceValue(tgt.piece.type);
          if (tgt.bard) {
            capturedPieces.push(tgt.bard);
            capturedPoints += state.getPieceValue(tgt.bard.type) + 1;
          }
        }
        state.board.delete(move.toKey);
      }

      // 3. Place moving Cheto(s) on destination cell (Join vs Normal landing)
      if (move.isJoin) {
        const tgt = state.getCell(move.toKey);
        if (tgt && tgt.piece) {
          // Ensure non-Bard stays in `piece` and Bard sits in `bard` (for Bard+Bard, order doesn't matter)
          if (movingPiece.type === 'bard') {
            state.board.set(move.toKey, { piece: tgt.piece, bard: movingPiece });
          } else {
            state.board.set(move.toKey, { piece: movingPiece, bard: tgt.piece });
          }
        }
      } else {
        state.board.set(move.toKey, { piece: movingPiece, bard: movingBard || null });
      }
      if (movingPiece) movingPiece.hasMoved = true;
      if (movingBard) movingBard.hasMoved = true;

      // Castling simultaneous King diagonal move (carrying any paired Bard on the King)
      if (move.isCastling && move.kingFromKey && move.kingToKey) {
        const kCell = state.getCell(move.kingFromKey);
        if (kCell?.piece) {
          kCell.piece.hasMoved = true;
          if (kCell.bard) kCell.bard.hasMoved = true;
          state.board.set(move.kingToKey, { piece: kCell.piece, bard: kCell.bard || null });
          state.board.delete(move.kingFromKey);
        }
      }

      return {
        capturedPieces,
        capturedPoints,
        movedPiece: movingPiece,
        movedBard: movingBard
      };
    }

    /**
     * Deep-clones the minimal board & player state needed for legal-move check simulation.
     */
    cloneSimState(state = this._state()) {
      const boardCopy = new Map();
      for (const [k, c] of state.board.entries()) {
        boardCopy.set(k, {
          piece: c.piece ? Object.assign({}, c.piece) : null,
          bard: c.bard ? Object.assign({}, c.bard) : null
        });
      }
      return {
        tiles: state.tiles,
        zoneTiles: state.zoneTiles,
        settings: state.settings,
        board: boardCopy,
        players: state.players.map(p => Object.assign({}, p)),
        zoneOwners: state.zoneOwners.map(z => Object.assign({}, z)),
        enPassantTarget: state.enPassantTarget ? Object.assign({}, state.enPassantTarget) : null,
        pendingStep: state.pendingStep ? Object.assign({}, state.pendingStep) : null,
        getCell(k) { return this.board.get(k) || null; },
        getPlayer(slot) { return this.players.find(p => p.slotIdx === slot) || null; },
        getPieceValue(t) { return state.getPieceValue(t); },
        findKingTile(slot) {
          for (const [k, c] of this.board.entries()) {
            if (c.piece && c.piece.owner === slot && !c.piece.tombStone && c.piece.type === 'king') return k;
          }
          return null;
        }
      };
    }

    /**
     * Clears any En Passant target owned by `slotIdx` when their turn begins again.
     */
    clearExpiredEnPassant(slotIdx, state = this._state()) {
      if (state.enPassantTarget && state.enPassantTarget.ownerSlot === slotIdx) {
        state.enPassantTarget = null;
      }
    }
  }

  const instance = new PolyerisRulesClass();
  global.PolyerisRulesClass = PolyerisRulesClass;
  global.PolyerisRules = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Rules_1.0', instance);
})(typeof window !== 'undefined' ? window : this);
