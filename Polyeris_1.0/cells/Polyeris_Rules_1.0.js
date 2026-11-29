/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Rules_1.0.js - Movement, Captures, En Passant & Bard Co-Occupancy
 * @description Part 1.0 of Polyeris_Rules:
 *   - Pseudo-legal move generation for all 9 CheTos (Pawn, Bard, Knight, Lance, Rook, Witch, Mage, Queen, King)
 *   - 2-step Pawn/Bard turn flow (stop after 1, change direction, mandatory stop on step-1 capture)
 *   - En Passant capture onto skipped step-1 tile
 *   - Bard co-occupancy (joining ends turn, move together vs split independently, paired capture awards both)
 *   - Respects Forward Long-Range Diagonals, En Passant, Fairy Pieces, and Tomb Stone blocking
 * Part 1.1 attaches attack/check/checkmate filtering, Queen succession, Promotion, Recruitment & King migration.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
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

      const tryPushTarget = (tq, tr, allowCapture = true, allowJoin = true) => {
        const toKey = math.keyOf(tq, tr);
        if (!state.tiles.has(toKey)) return 'offboard';

        const target = state.getCell(toKey);
        const occupied = !!(target && target.piece);

        if (!occupied) {
          // Check En Passant capture on empty skipped tile (Pawn/Bard only)
          const ep = state.enPassantTarget;
          if (
            allowCapture &&
            isTwoStepType &&
            state.settings.enPassant &&
            ep &&
            ep.ownerSlot !== ownerSlot &&
            ep.skipKey === toKey
          ) {
            const epCell = state.getCell(ep.targetKey);
            if (epCell?.piece && !epCell.piece.tombStone && epCell.piece.owner === ep.ownerSlot && epCell.piece.type !== 'king') {
              moves.push({
                fromKey, toKey, moveMode, ownerSlot,
                pieceId: moving.id, pieceType: type,
                isCapture: true, isEnPassant: true, epCaptureKey: ep.targetKey,
                isJoin: false, isStep2, endsTurn: true
              });
              return 'empty';
            }
          }

          moves.push({
            fromKey, toKey, moveMode, ownerSlot,
            pieceId: moving.id, pieceType: type,
            isCapture: false, isEnPassant: false, epCaptureKey: null,
            isJoin: false, isStep2,
            endsTurn: !isTwoStepType || isStep2
          });
          return 'empty';
        }

        // Occupied by Tomb Stone -> solid obstacle, cannot capture or join
        if (target.piece.tombStone) return 'blocked';

        // Occupied by Friendly -> check valid Bard join; blocks sliding past regardless
        if (target.piece.owner === ownerSlot) {
          if (allowJoin && this._canJoinFriendly(moving, moveMode, target, state)) {
            moves.push({
              fromKey, toKey, moveMode, ownerSlot,
              pieceId: moving.id, pieceType: type,
              isCapture: false, isEnPassant: false, epCaptureKey: null,
              isJoin: true, isStep2, endsTurn: true
            });
          }
          return 'blocked';
        }

        // Occupied by Enemy -> Kings cannot be captured; all others can be captured
        if (allowCapture && target.piece.type !== 'king') {
          moves.push({
            fromKey, toKey, moveMode, ownerSlot,
            pieceId: moving.id, pieceType: type,
            isCapture: true, isEnPassant: false, epCaptureKey: null,
            isJoin: false, isStep2, endsTurn: true
          });
        }
        return 'blocked';
      };

      const addSlidingRays = (rays) => {
        for (let i = 0; i < rays.length; i++) {
          const [dq, dr] = rays[i];
          let cq = fromTile.q + dq;
          let cr = fromTile.r + dr;
          while (true) {
            const res = tryPushTarget(cq, cr, true, true);
            if (res !== 'empty') break;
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
        for (let i = 0; i < math.KNIGHT_LEAPS.length; i++) {
          const [dq, dr] = math.KNIGHT_LEAPS[i];
          tryPushTarget(fromTile.q + dq, fromTile.r + dr, true, true);
        }
      };

      if (type === 'pawn' || type === 'bard') {
        const fwdDirs = math.getZoneForwardDirs(player.homeZone);
        for (let i = 0; i < fwdDirs.length; i++) {
          const [dq, dr] = fwdDirs[i];
          tryPushTarget(fromTile.q + dq, fromTile.r + dr, true, true);
        }
      } else if (type === 'knight') {
        addKnightLeaps();
      } else if (type === 'lance') {
        addSlidingRays(getAllowedDiagRays());
      } else if (type === 'rook') {
        addSlidingRays(math.ADJ_DIRS);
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
          tryPushTarget(fromTile.q + dq, fromTile.r + dr, true, true);
        }
        for (let i = 0; i < math.DIAG_DIRS.length; i++) {
          const [dq, dr] = math.DIAG_DIRS[i];
          tryPushTarget(fromTile.q + dq, fromTile.r + dr, true, true);
        }
      }

      return moves;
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
          capturedPieces.push(epCell.piece);
          capturedPoints += state.getPieceValue(epCell.piece.type);
          if (epCell.bard) {
            capturedPieces.push(epCell.bard);
            capturedPoints += state.getPieceValue(epCell.bard.type);
          }
          state.board.delete(move.epCaptureKey);
        }
      } else if (move.isCapture) {
        const tgt = state.getCell(move.toKey);
        if (tgt?.piece) {
          capturedPieces.push(tgt.piece);
          capturedPoints += state.getPieceValue(tgt.piece.type);
          if (tgt.bard) {
            capturedPieces.push(tgt.bard);
            capturedPoints += state.getPieceValue(tgt.bard.type);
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
