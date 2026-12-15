/**
 * @fileoverview Nyx_Nox_Nott/cells/Nyx_Rules.js - Alignment, Flanking Capture & Move Rules
 * @description Implements Nyx, Nox, Nott rules on the 6-ring bilateral hex grid:
 * - Each player's 1st move restricted to within 2 rings of center (hexDistance <= 2).
 * - 6 line axes / 12 rays (3 primary hex axes + 3 diagonal hex axes).
 * - Flanking capture of any 2 opponent tokens ([You]-[OppA]-[OppB]-[You]).
 * - Win by 5+ in a row along any of the 6 axes or reaching captureTarget.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  // 3 Primary Hex Axes + 3 Diagonal Hex Axes (spaced cleanly every 30 deg)
  const PRIMARY_AXES = Object.freeze([
    [1, -1], // East - West (0 deg)
    [1, 0],  // NE - SW (60 deg)
    [0, 1]   // NW - SE (120 deg)
  ]);

  const DIAGONAL_AXES = Object.freeze([
    [1, 1],  // Vertical Spine (90 deg)
    [2, -1], // ENE - WSW Diagonal (30 deg)
    [-1, 2]  // NNW - SSE Diagonal (150 deg)
  ]);

  const PRIMARY_RAYS = Object.freeze(
    PRIMARY_AXES.flatMap(([dq, dr]) => [[dq, dr], [-dq, -dr]])
  );

  const LINE_AXES = Object.freeze([...PRIMARY_AXES, ...DIAGONAL_AXES]);

  const ALL_RAYS = Object.freeze(
    LINE_AXES.flatMap(([dq, dr]) => [[dq, dr], [-dq, -dr]])
  );

  function hexDistance(q, r) {
    if (global.HexMath?.hexDistance) return global.HexMath.hexDistance(q, r);
    return ((q >= 0 && r >= 0) || (q <= 0 && r <= 0))
      ? (Math.abs(q) + Math.abs(r))
      : Math.max(Math.abs(q), Math.abs(r));
  }

  class NyxRulesClass {
    constructor() {
      this.PRIMARY_AXES = PRIMARY_AXES;
      this.PRIMARY_RAYS = PRIMARY_RAYS;
      this.DIAGONAL_AXES = DIAGONAL_AXES;
      this.LINE_AXES = LINE_AXES;
      this.ALL_RAYS = ALL_RAYS;
    }

    getActiveAxes(allowDiagonals = null) {
      const diag = (allowDiagonals === null || allowDiagonals === undefined)
        ? (global.NyxState?.diagonals !== false)
        : !!allowDiagonals;
      return diag ? LINE_AXES : PRIMARY_AXES;
    }

    getActiveRays(allowDiagonals = null) {
      const diag = (allowDiagonals === null || allowDiagonals === undefined)
        ? (global.NyxState?.diagonals !== false)
        : !!allowDiagonals;
      return diag ? ALL_RAYS : PRIMARY_RAYS;
    }

    hexDistance(q, r) {
      return hexDistance(q, r);
    }

    isInsideBoard(q, r, radius = null) {
      const rLim = (radius !== null && radius !== undefined) ? radius : (global.NyxState?.boardRadius ?? 6);
      return hexDistance(q, r) <= rLim;
    }

    canPlaceAt(state, q, r, player = null) {
      if (!state || !state.matchStarted || state.gameOver) return false;
      const actor = player || state.getActivePlayer();
      if (!actor) return false;
      const tile = state.getTile(q, r);
      if (!tile || tile.owner !== null) return false;

      // Each player's first move must lie within the 2-ring flower radius of center (0,0)
      if ((actor.movesPlayed || 0) === 0 && hexDistance(q, r) > (state.openingRadius ?? 2)) {
        return false;
      }
      return true;
    }

    getLegalMoves(state, player = null) {
      if (!state || !state.matchStarted || state.gameOver) return [];
      const actor = player || state.getActivePlayer();
      if (!actor) return [];
      const firstMove = (actor.movesPlayed || 0) === 0;
      const openRad = state.openingRadius ?? 2;
      const moves = [];

      for (const tile of state.board.values()) {
        if (tile.owner !== null) continue;
        if (firstMove && hexDistance(tile.q, tile.r) > openRad) continue;
        moves.push({ q: tile.q, r: tile.r, key: tile.key });
      }
      return moves;
    }

    /**
     * Checks active rays (12 when diagonals enabled, 6 orthogonal when disabled) from (q, r)
     * for flanking captures of ANY 2 opponent tokens: [You (placed)] -> [OppA] -> [OppB] -> [You].
     * @returns {{ pairsCount: number, capturedTiles: Array<Object>, pairRays: Array<Object> }}
     */
    findFlankedCaptures(board, q, r, playerId, allowDiagonals = null) {
      const capturedTiles = [];
      const seenKeys = new Set();
      const pairRays = [];
      const rays = this.getActiveRays(allowDiagonals);

      for (const [dq, dr] of rays) {
        const t1 = board.get(`${q + dq},${r + dr}`);
        const t2 = board.get(`${q + dq * 2},${r + dr * 2}`);
        const t3 = board.get(`${q + dq * 3},${r + dr * 3}`);

        if (t1 && t2 && t3 &&
            t1.owner !== null && t1.owner !== playerId &&
            t2.owner !== null && t2.owner !== playerId &&
            t3.owner === playerId) {
          pairRays.push({
            dq, dr,
            anchorKey: `${q},${r}`,
            endKey: t3.key,
            anchor: { q, r, key: `${q},${r}` },
            end: { q: t3.q, r: t3.r, key: t3.key },
            targets: [
              { q: t1.q, r: t1.r, key: t1.key, owner: t1.owner, color: t1.color, seedPhase: t1.seedPhase, seedTilt: t1.seedTilt },
              { q: t2.q, r: t2.r, key: t2.key, owner: t2.owner, color: t2.color, seedPhase: t2.seedPhase, seedTilt: t2.seedTilt }
            ]
          });
          if (!seenKeys.has(t1.key)) { seenKeys.add(t1.key); capturedTiles.push(t1); }
          if (!seenKeys.has(t2.key)) { seenKeys.add(t2.key); capturedTiles.push(t2); }
        }
      }

      return { pairsCount: pairRays.length, capturedTiles, pairRays };
    }

    /**
     * Scans active axes (orthogonal + diagonal when enabled, orthogonal only otherwise) from (q, r)
     * for ALL winLength+ contiguous lines owned by playerId.
     * Returns array of winning tile-key arrays (empty if none).
     */
    findAllWinningLines(board, q, r, playerId, winLength = 5, allowDiagonals = null) {
      const targetLen = Math.max(3, Math.min(12, Math.round(Number(winLength) || 5)));
      const scanSteps = Math.max(6, targetLen + 2);
      const lines = [];
      const axes = this.getActiveAxes(allowDiagonals);

      for (const [dq, dr] of axes) {
        const backward = [];
        for (let step = 1; step <= scanSteps; step++) {
          const t = board.get(`${q - dq * step},${r - dr * step}`);
          if (t && t.owner === playerId) backward.push(t.key);
          else break;
        }
        backward.reverse();

        const forward = [];
        for (let step = 1; step <= scanSteps; step++) {
          const t = board.get(`${q + dq * step},${r + dr * step}`);
          if (t && t.owner === playerId) forward.push(t.key);
          else break;
        }

        const lineKeys = [...backward, `${q},${r}`, ...forward];
        if (lineKeys.length >= targetLen) lines.push(lineKeys);
      }

      return lines;
    }

    /**
     * Scans active axes from (q, r) for winLength+ contiguous tokens owned by playerId.
     * Returns longest array of winning tile keys (length >= winLength) or null.
     */
    findWinningLine(board, q, r, playerId, winLength = 5, allowDiagonals = null) {
      const lines = this.findAllWinningLines(board, q, r, playerId, winLength, allowDiagonals);
      if (lines.length === 0) return null;
      let bestLine = lines[0];
      for (let i = 1; i < lines.length; i++) {
        if (lines[i].length > bestLine.length) bestLine = lines[i];
      }
      return bestLine;
    }

    /**
     * Executes a single token placement, resolves 12-ray flanked captures, checks wins/draw,
     * and advances to the next player unless gameOver.
     */
    applyMove(state, q, r, opts = {}) {
      if (!state) return { ok: false, reason: 'no_state' };
      const player = state.getActivePlayer();
      if (!player || !this.canPlaceAt(state, q, r, player)) {
        return { ok: false, reason: 'illegal_move' };
      }

      const prevPlayerIdx = state.activePlayerIndex;
      const prevTurnNum = state.turnNumber;
      const prevRound = state.round;

      const tile = state.getTile(q, r);
      tile.owner = player.id;
      tile.color = player.color;
      player.movesPlayed++;

      const allowDiag = state.diagonals !== false;
      const capResult = this.findFlankedCaptures(state.board, q, r, player.id, allowDiag);
      const capturedInfo = capResult.capturedTiles.map(ct => ({
        q: ct.q, r: ct.r, key: ct.key, owner: ct.owner, color: ct.color,
        seedPhase: ct.seedPhase, seedTilt: ct.seedTilt
      }));

      capResult.capturedTiles.forEach(ct => {
        ct.owner = null;
        ct.color = null;
      });
      player.captures += capResult.pairsCount;
      global.NyxNPCPersonality?.recordMoveEvents?.(state, player, capturedInfo, q, r);

      const winLen = state.winLength || 5;
      const winLines = this.findAllWinningLines(state.board, q, r, player.id, winLen, allowDiag);
      const winLine = winLines[0] || null;
      const capTarget = state.effectiveCaptureTarget || state.getEffectiveCaptureTarget();

      state.lastMove = {
        q, r, key: tile.key,
        playerId: player.id,
        color: player.color,
        capturedKeys: capturedInfo.map(c => c.key),
        capturesGained: capResult.pairsCount
      };

      if (winLine) {
        state.gameOver = true;
        state.winner = { playerId: player.id, reason: 'line', lineKeys: winLine, lines: winLines, capturedKeys: [] };
      } else if (player.captures >= capTarget) {
        state.gameOver = true;
        state.winner = { playerId: player.id, reason: 'capture', lineKeys: [], lines: [], capturedKeys: state.lastMove.capturedKeys };
      } else {
        let hasAnyEmpty = false;
        for (const bt of state.board.values()) {
          if (bt.owner === null) { hasAnyEmpty = true; break; }
        }
        if (!hasAnyEmpty) {
          state.gameOver = true;
          state.winner = { playerId: null, reason: 'draw', lineKeys: [], lines: [], capturedKeys: [] };
        } else {
          state.advanceTurn();
        }
      }
      if (state.matchStarted && !opts.skipFlipRecord) {
        const flipEntry = {
          q, r,
          playerId: player.id,
          playerIdx: prevPlayerIdx,
          color: player.color,
          prevPlayerIdx, prevTurnNum, prevRound,
          nextPlayerIdx: state.activePlayerIndex,
          nextTurnNum: state.turnNumber,
          nextRound: state.round,
          captured: capturedInfo.map(c => [c.q, c.r]),
          pairs: capResult.pairsCount,
          gameOver: !!state.gameOver,
          winner: state.winner ? { ...state.winner } : null
        };
        state.recordFlipEntry?.(flipEntry);
        if (!opts.fromReplay) state._lastTurnFlipDelta = [flipEntry];
      }
      if (state.matchStarted && !opts.fromReplay) {
        if (global.NetTurnLog && !global.NetworkP2PManager?._applyingRemote) {
          global.NetTurnLog.recordNyxMove?.(
            { q, r, playerId: player.id, color: player.color },
            prevPlayerIdx, prevTurnNum, state.activePlayerIndex, state.turnNumber
          );
        }
        global.NyxMenuAndHUD?.saveActiveNyxMatch?.();
        global.NetworkP2PManager?.onTurnAdvancementComplete?.();
      }

      return {
        ok: true,
        q, r, key: tile.key,
        playerId: player.id,
        playerColor: player.color,
        capturesGained: capResult.pairsCount,
        capturedInfo,
        pairRays: capResult.pairRays,
        winLine,
        winLines,
        winner: state.winner,
        nextPlayer: state.gameOver ? null : state.getActivePlayer()
      };
    }
  }

  const instance = new NyxRulesClass();
  global.NyxRulesClass = NyxRulesClass;
  global.NyxRules = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_Rules', instance);
})(typeof window !== 'undefined' ? window : this);
