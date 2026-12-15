/**
 * @fileoverview Sigilverse/cells/core/Match_Orchestrator.js - Round Schedule, Material Factory, Roster & Turn Progression
 * @description Consolidated Match Orchestrator core (Playfield/Material Luck & Blight schedules, procedural material factory,
 *   1-6 player roster/themes, GameState serialization/deserialization, and turn/round progression).
 */

(function(global) {
  'use strict';

  const BASE_COLORS = ['blue', 'red', 'purple', 'yellow'];
  const RANDOM_LUCK_POOL = ['blue', 'red', 'purple', 'yellow', 'ether'];

  class MatchOrchestratorClass {
    constructor() {
      this.scheduleCache = new Map(); // round -> { playfieldLuck, materialLuck, playfieldBlight, materialBlight }
    }

    /**
     * Evaluates a vector list of Boons or Strains for a specific round and returns
     * the flat array of active spawn percentages scheduled for that round.
     * Duplicate (dupInterval > 0) adds linear shifted series (start + k * dupInterval)
     * without duplicating the duplicator itself (zero exponential growth).
     * @param {Array<Object>} items
     * @param {number} round
     * @param {number|string} maxRounds
     * @param {boolean} isEndless
     * @returns {Array<number>}
     */
    evaluateVectorForRound(items, round, maxRounds = 12, isEndless = false, asMaterialEntries = false) {
      if (!Array.isArray(items) || round < 0) return [];
      const out = [];
      const numericMax = (isEndless || maxRounds === '∞') ? Infinity : (Number(maxRounds) || 432);

      for (const item of items) {
        if (!item) continue;
        const chance = Number(item.chance || 0);
        if (chance <= 0) continue;

        const start = Number(item.turnStart ?? 1);
        const interval = Math.max(1, Number(item.turnInterval || 1));
        const duration = Math.max(1, Number(item.turnEnd ?? 24));
        const dup = Math.max(0, Number(item.dupInterval || 0));
        const maxCap = asMaterialEntries ? 4 : 24;
        const spawnCount = Math.max(1, Math.min(maxCap, Number(item.spawnCount ?? 1) || 1));

        // k = 0 is the original series; k = 1, 2, ... are linear shifted duplicate series
        for (let k = 0; ; k++) {
          const offset = k * dup;
          const sStart = start + offset;
          if (sStart > round) break;

          const sEnd = item.isEndOfMatch ? numericMax : (sStart + duration - 1);
          if (round >= sStart && round <= sEnd && ((round - sStart) % interval === 0)) {
            if (asMaterialEntries) {
              out.push({ pct: chance, pickCount: spawnCount });
            } else {
              for (let s = 0; s < spawnCount; s++) out.push(chance);
            }
          }

          if (dup === 0) break;
        }
      }
      return out;
    }

    /** Builds and caches the Round Schedule for fast O(1) lookup per round. */
    buildRoundSchedule(config) {
      this.scheduleCache.clear();
      if (!config) return;
      const isEndless = !!config.isEndless || config.rounds === '∞';
      const maxR = isEndless ? 432 : Math.max(12, Number(config.rounds) || 12);
      for (let r = 0; r <= maxR; r++) this.getRoundScheduleEntry({ matchConfig: config }, r);
    }

    /** Retrieves (or computes on demand for Endless mode) the Round Schedule entry for a round. */
    getRoundScheduleEntry(state, round) {
      if (this.scheduleCache.has(round)) return this.scheduleCache.get(round);
      const cfg = state?.matchConfig;
      if (!cfg) return { playfieldLuck: [], materialLuck: [], playfieldBlight: [], materialBlight: [] };
      const isEndless = !!cfg.isEndless || cfg.rounds === '∞';
      const maxRounds = cfg.rounds;
      const luckP = cfg.luckPreset || {}, blightP = cfg.blightPreset || {};

      const entry = {
        playfieldLuck: this.evaluateVectorForRound(luckP.playfieldItems, round, maxRounds, isEndless, false),
        materialLuck: this.evaluateVectorForRound(luckP.materialItems, round, maxRounds, isEndless, true),
        playfieldBlight: this.evaluateVectorForRound(blightP.playfieldItems, round, maxRounds, isEndless, false),
        materialBlight: this.evaluateVectorForRound(blightP.materialItems, round, maxRounds, isEndless, true)
      };
      this.scheduleCache.set(round, entry);
      return entry;
    }

    /** Selects a spawned Luck component based on the active Luck Composition setting. */
    pickLuckComponent(matchConfig) {
      if (matchConfig?.luckComposition === 'Random') {
        return RANDOM_LUCK_POOL[Math.floor(Math.random() * RANDOM_LUCK_POOL.length)];
      }
      return 'ether';
    }

    /**
     * Generates a single Material using the active Match Settings:
     * - Material Composition: 'Even' (1 of each color) vs 'Random' (4 independent random base colors)
     * - Material Luck & Material Blight per-component rolls (Luck rolls first and cannot be overwritten by Disease).
     * @param {Object} state - GameState instance
     * @param {Array<string>} excludedShapeIds - Currently queued shape IDs to avoid duplicates
     * @param {number|null} roundOverride - Optional round number override (e.g., 0 for Turn 0 initial queue)
     * @returns {Object} Generated Material object
     */
    createMatchMaterial(state, excludedShapeIds = [], roundOverride = null) {
      const shapes = global.MaterialsData?.TETRAHEX_SHAPES || [];
      if (shapes.length === 0) return null;

      const cfg = state?.matchConfig;
      if (!cfg) {
        const allowSpecials = ((state?.totalMaterialsSpawned || 0) >= 6);
        return global.MaterialsData.createRandomMaterialExcluding(excludedShapeIds, allowSpecials);
      }

      const available = shapes.filter(s => !excludedShapeIds.includes(s.id));
      const pool = available.length > 0 ? available : shapes;
      const shapeDef = pool[Math.floor(Math.random() * pool.length)];

      // 1. Base Material Composition ('Even' vs 'Random')
      let baseColors;
      if (cfg.materialComposition === 'Random') {
        baseColors = [0, 1, 2, 3].map(() => BASE_COLORS[Math.floor(Math.random() * BASE_COLORS.length)]);
      } else {
        baseColors = [...BASE_COLORS].sort(() => Math.random() - 0.5);
      }

      const colors = [...baseColors];
      const targetRound = (roundOverride !== null && roundOverride !== undefined)
        ? roundOverride
        : (state.round ?? 1);
      const sched = this.getRoundScheduleEntry(state, targetRound);

      // 2. Per-Component Spawning: each entry picks `pickCount` (1-4) distinct components at random;
      // Luck rolls first, Disease rolls second (cannot overwrite Luck).
      const pickRandomIndices = (count) => {
        const idxPool = [0, 1, 2, 3];
        const k = Math.max(1, Math.min(4, count || 4));
        if (k === 4) return idxPool;
        for (let i = idxPool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = idxPool[i]; idxPool[i] = idxPool[j]; idxPool[j] = tmp;
        }
        return idxPool.slice(0, k);
      };

      const luckIndices = new Set();
      for (const spec of sched.materialLuck) {
        const pct = typeof spec === 'object' ? spec.pct : spec;
        const pickCount = typeof spec === 'object' ? spec.pickCount : 4;
        for (const i of pickRandomIndices(pickCount)) {
          if (!luckIndices.has(i) && Math.random() * 100 < pct) {
            colors[i] = 'ether';
            luckIndices.add(i);
          }
        }
      }
      for (const spec of sched.materialBlight) {
        const pct = typeof spec === 'object' ? spec.pct : spec;
        const pickCount = typeof spec === 'object' ? spec.pickCount : 4;
        for (const i of pickRandomIndices(pickCount)) {
          if (!luckIndices.has(i) && colors[i] !== 'disease' && Math.random() * 100 < pct) {
            colors[i] = 'disease';
          }
        }
      }

      return {
        id: shapeDef.id,
        name: shapeDef.name,
        coords: JSON.parse(JSON.stringify(shapeDef.coords)),
        colors,
        originalColors: [...baseColors]
      };
    }

    /**
     * Refills the active player's material queue up to 6 slots using createMatchMaterial.
     * Supports Turn 0 (24 components), normal turn replenishment (4 components), and Foresight refills.
     * @param {Object} state - GameState instance
     * @param {number|null} roundOverride - Round number to evaluate Material Luck/Blight against
     */
    refillPlayerTray(state, roundOverride = null) {
      if (!state || !global.MaterialsData) return;
      while (state.materialsTray.length < 6) {
        const currentShapes = state.materialsTray.map(m => m?.id).filter(Boolean);
        const newMat = this.createMatchMaterial(state, currentShapes, roundOverride);
        if (!newMat) break;
        state.materialsTray.push(newMat);
        state.totalMaterialsSpawned = (state.totalMaterialsSpawned || 0) + 1;
      }
      state.selectedTrayIndex = 0;
    }
  }

  const instance = new MatchOrchestratorClass();
  global.MatchOrchestratorClass = MatchOrchestratorClass;
  global.MatchOrchestrator = instance;

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const PLAYER_THEMES = [
    { id: 1, name: 'Player 1', color: '#00f0ff', accent: '#38bdf8' },
    { id: 2, name: 'Player 2', color: '#b347ff', accent: '#c084fc' },
    { id: 3, name: 'Player 3', color: '#ffaa00', accent: '#fbbf24' },
    { id: 4, name: 'Player 4', color: '#00ff88', accent: '#34d399' },
    { id: 5, name: 'Player 5', color: '#ff2a55', accent: '#f87171' },
    { id: 6, name: 'Player 6', color: '#ff66cc', accent: '#f472b6' }
  ];

  const proto = global.MatchOrchestratorClass?.prototype;
  if (!proto) {
    console.error('[Match_Orchestrator_1.1] MatchOrchestratorClass is not defined. Ensure Match_Orchestrator_1.0.js is loaded first.');
    return;
  }

  /**
   * Initializes a new match from the Game Menu configuration, building the board,
   * Round Schedule, and revolving roster of 1-6 players.
   * @param {Object} state - GameState instance
   * @param {Object} config - Match configuration
   */
  proto.initMatch = function(state, config, options = {}) {
    if (!state || !config) return;
    const preRolled = options?.preRolled || null;
    state.matchConfig = config;
    state.isEndless = !!config.isEndless || config.rounds === '∞';
    state.maxRounds = state.isEndless ? '∞' : (Number(config.rounds) || 12);
    state.totalRounds = state.maxRounds;
    state.playerCount = Math.max(1, Math.min(6, Number(config.playerCount) || 1));
    state.activePlayerIndex = 0;
    state.currentPlayerId = 1;
    state.round = 1;
    state.level = 1;
    state.gameOver = false;
    state.activeDamageTiles = [];
    state.archZones = [];
    state.lockedTiles?.clear?.();
    state.placedThisTurn = false;
    state.inSigilStage = false;
    state.activeMaterialMod = null;
    state.roundBonusPoints = 0;
    state.pendingHeal = 0;

    // 1. Configure Board Size (Radius 3..12) & reset Disease / Camera / Undo
    const targetRadius = Math.max(3, Math.min(12, Number(config.boardRadius) || 6));
    state.boardRadius = targetRadius;
    state.initBoard();
    state.matchStarted = true;
    state.isMatchStarting = true;
    state.isMatchEnding = false;
    state.turnPhase = 'START_TURN';
    state.placedThisTurn = true;
    state.isMaterialSelected = false;
    state.materialsTray = [];
    state.spellbook = [];
    state.players = [];
    global.ComponentDisease?.reset?.();
    global.UndoManager?.clearTurnHistory?.();
    global.TurnLogManager?.reset?.(global.MemoryCardManager?.activeMatchId || null);
    global.TurnLogPlayer?.reset?.();
    global.POVManager?.reset?.();
    if (global.BoardRenderer) {
      global.BoardRenderer.currentBoardRadius = targetRadius;
      global.BoardRenderer.resetCamera?.();
      if (typeof global.BoardRenderer.targetZoom === 'number') {
        global.BoardRenderer.zoom = global.BoardRenderer.targetZoom;
        global.BoardRenderer.panX = 0;
        global.BoardRenderer.panY = 0;
      }
    }

    // 2. Build Round Schedule & pre-determine Round 0/1 rosters + spawns so online peers animate in lockstep
    this.buildRoundSchedule(config);
    let plannedPlayers = null, plannedRound0 = null, plannedRound1 = null;
    if (preRolled?.players) {
      plannedPlayers = JSON.parse(JSON.stringify(preRolled.players));
      plannedRound0 = Array.isArray(preRolled.round0Spawns) ? preRolled.round0Spawns : [];
      plannedRound1 = Array.isArray(preRolled.round1Spawns) ? preRolled.round1Spawns : [];
    } else {
      const startingSpells = Math.max(0, Math.min(3, Number(config.startingSpells ?? 0)));
      plannedPlayers = [];
      for (let i = 0; i < state.playerCount; i++) {
        const theme = PLAYER_THEMES[i % PLAYER_THEMES.length];
        const spellbook = global.MaterialsData?.createDefaultSpellbook?.(false, startingSpells) || [];
        state.spellbook = spellbook;
        state.enablePermanentSpellbook();
        const tray = [];
        for (let m = 0; m < 6; m++) {
          const excluded = tray.map(item => item.id);
          const mat = this.createMatchMaterial(state, excluded, 0);
          if (mat) tray.push(mat);
        }
        const net = global.NetworkP2PManager;
        const gscCfg = global.GameSettingsCanvas?.config;
        const rawSeatName = (net?.isConnected?.() ? gscCfg?.roomSeatNames?.[i] : gscCfg?.playerNames?.[i]) ?? config?.playerNames?.[i];
        const cleanSeat = String(rawSeatName || '').trim().slice(0, 12);
        plannedPlayers.push({
          id: theme.id, name: cleanSeat ? `P${i + 1}: ${cleanSeat}` : theme.name, customName: cleanSeat, color: theme.color, accent: theme.accent,
          hp: 12, maxHp: 12, pendingHeal: 0, score: 0, turnsPlayed: 0,
          materialsTray: tray, spellbook, componentsBag: Array(12).fill(null), overflowSpells: []
        });
      }
      state.spellbook = [];
      const occ = new Set();
      plannedRound0 = this.planRoundSpawns ? this.planRoundSpawns(state, 0, occ) : [];
      plannedRound1 = this.planRoundSpawns ? this.planRoundSpawns(state, 1, occ) : [];
      if (!options?.fromRemote && global.NetworkP2PManager?.role === 'host' && global.NetworkP2PManager?.isConnected?.()) {
        global.NetworkP2PManager.broadcastMatchStartInit?.({
          config, players: plannedPlayers, round0Spawns: plannedRound0, round1Spawns: plannedRound1
        });
      }
    }
    state.syncUI();
    global.UICardsDeck?.syncMaterialsQueueColumn?.();
    global.UICardsDeck?.syncSpellbookColumn?.();

    const runRound0Operations = () => {
      if (!state.matchStarted) return;

      // 3. Round 0 Operations: Assign pre-rolled Revolving Player Roster (kept hidden until Round 1)
      state.players = plannedPlayers || [];
      state.materialsTray = [];
      state.spellbook = [];
      state.isMaterialSelected = false;

      const startRound1Operations = () => {
        if (!state.matchStarted) return;
        // 4. Round 1 Begins: Reveal Player 1 roster (materials tray + spellbook) & play Round 1 spawns
        this.loadPlayerIntoState(state, 0);
        state.placedThisTurn = true;
        state.isMaterialSelected = false;
        global.UICardsDeck?.syncMaterialsQueueColumn?.();
        global.UICardsDeck?.syncSpellbookColumn?.();
        state.syncUI();

        const finalizeRound1 = () => {
          if (!state.matchStarted) return;
          const finishActivation = () => {
            if (!state.matchStarted) return;
            const net = global.NetworkP2PManager;
            const isLocalTurn = !net?.isConnected?.() || net.isLocalPlayersTurn();
            state.isMatchStarting = false;
            state.turnPhase = 'MID_TURN';
            state.placedThisTurn = false;
            state.isMaterialSelected = isLocalTurn;
            state.selectedTrayIndex = 0;
            state.selectedRotation = 0;
            state.upDownAxisState = 0;
            state.placementCursor = { q: 0, r: 0 };
            global.POVManager?.onTurnStarted?.(state.activePlayerIndex || 0);

            if (isLocalTurn) {
              this.triggerActiveMaterialSpawnPulse(state);
            }

            state.syncUI();
            global.UICardsDeck?.syncMaterialsQueueColumn?.();
            global.UICardsDeck?.syncSpellbookColumn?.();
            global.TurnLogManager?.captureBaseSnapshot?.();
            global.BoardRenderer?.render?.();
            global.MemoryCardManager?.saveActivePuzzleMatch?.();
          };

          const h3Sec = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);
          state.evaluateSigils();
          if (global.SigilResolver && state.board) {
            global.SigilResolver.resolveInitialSigils(state.board, {
              durationSec: h3Sec,
              deterministic: !!global.NetworkP2PManager?.isConnected?.(),
              onComplete: finishActivation
            });
          } else {
            finishActivation();
          }
        };

        this.spawnPlayfieldForRound(state, 1, finalizeRound1, false, plannedRound1);
      };

      this.spawnPlayfieldForRound(state, 0, startRound1Operations, false, plannedRound0);
    };

    if (global.BoardRenderer?.startMatchStartAnim) {
      global.BoardRenderer.startMatchStartAnim(targetRadius, runRound0Operations);
      global.BoardRenderer?.render?.();
    } else {
      runRound0Operations();
    }
  };

  /**
   * Saves the active player's live GameState fields back into their roster entry.
   * @param {Object} state
   */
  proto.saveActivePlayerFromState = function(state) {
    if (!state?.players || state.players.length === 0) return;
    const p = state.players[state.activePlayerIndex % state.players.length];
    if (!p) return;
    p.hp = state.hp;
    p.maxHp = state.maxHp;
    p.pendingHeal = state.pendingHeal || 0;
    p.score = state.score || 0;
    p.materialsTray = state.materialsTray;
    p.spellbook = state.spellbook;
    p.componentsBag = state.componentsBag;
    p.overflowSpells = state.overflowSpells || [];
  };

  /**
   * Loads the specified player index from state.players into active GameState fields.
   * @param {Object} state
   * @param {number} playerIdx
   */
  proto.loadPlayerIntoState = function(state, playerIdx) {
    if (!state?.players || state.players.length === 0) return;
    const idx = playerIdx % state.players.length;
    const p = state.players[idx];
    if (!p) return;
    state.activePlayerIndex = idx;
    state.currentPlayerId = p.id;
    state.hp = p.hp;
    state.maxHp = p.maxHp || 12;
    state.pendingHeal = p.pendingHeal || 0;
    state.score = p.score || 0;
    state.materialsTray = p.materialsTray || [];
    state.spellbook = p.spellbook || [];
    state.enablePermanentSpellbook();
    state.componentsBag = p.componentsBag || Array(12).fill(null);
    state.overflowSpells = p.overflowSpells || [];
  };

  /**
   * Replenishes the active player's material queue at end of turn, rotates to the next
   * surviving player in the roster, increments the round when wrapping back to the first player,
   * and returns whether a new round began.
   * @param {Object} state
   * @returns {{ wrappedNewRound: boolean, matchEnded: boolean }}
   */
  proto.advanceTurnAndRound = function(state) {
    if (!state) return { wrappedNewRound: false, matchEnded: false };

    // 1. Replenish current player's conveyor queue for the round they just played
    if (state.placedThisTurn || state.unplacedMaterialDiscarded) {
      if (state.materialsTray[0] === null || state.unplacedMaterialDiscarded) {
        state.materialsTray.shift();
      }
      const first = state.materialsTray[0];
      const rest = state.materialsTray.slice(1).filter(Boolean);
      state.materialsTray = first ? [first, ...rest] : rest;
      this.refillPlayerTray(state, state.round);
    }
    state.unplacedMaterialDiscarded = false;

    // 2. Save active player's state and increment their turnsPlayed counter
    if (state.players && state.players.length > 0) {
      const n = state.players.length;
      const curP = state.players[state.activePlayerIndex % n];
      if (curP) curP.turnsPlayed = (curP.turnsPlayed || 0) + 1;
      this.saveActivePlayerFromState(state);

      // 3. Advance to next player with > 0 HP; skip downed players; end match if all skipped in a round
      let nextIdx = state.activePlayerIndex;
      let wrappedNewRound = false;
      let skippedCount = 0;
      const skippedNames = [];

      while (skippedCount < n) {
        nextIdx = (nextIdx + 1) % n;
        if (nextIdx === 0) {
          wrappedNewRound = true;
          state.round++;
          if (!state.isEndless && typeof state.maxRounds === 'number' && state.round > state.maxRounds) {
            state.round = state.maxRounds;
            state.gameOver = true;
            this.loadPlayerIntoState(state, 0);
            state.showToast(`🏆 MATCH COMPLETE! Final Round ${state.maxRounds} concluded.`);
            this.triggerMatchEndSequence(state, true);
            return { wrappedNewRound: true, matchEnded: true };
          }
        }
        const candidate = state.players[nextIdx];
        if (candidate && (candidate.hp || 0) > 0) {
          if (skippedNames.length > 0) state.showToast(`⏭️ Skipped (0 HP): ${skippedNames.join(', ')}`);
          this.loadPlayerIntoState(state, nextIdx);
          return { wrappedNewRound, matchEnded: false };
        }
        skippedCount++;
        if (candidate) skippedNames.push(candidate.name || `Player ${candidate.id}`);
      }

      state.gameOver = true;
      this.loadPlayerIntoState(state, 0);
      state.showToast('☠️ GAME OVER: All players eliminated (0 HP)!');
      this.triggerMatchEndSequence(state, false);
      return { wrappedNewRound, matchEnded: true };
    }

    // Fallback single-player progression when no roster is initialized
    if ((state.hp || 0) <= 0) {
      state.gameOver = true;
      state.showToast('☠️ GAME OVER: Vitality depleted (0 HP)!');
      this.triggerMatchEndSequence(state, false);
      return { wrappedNewRound: true, matchEnded: true };
    }
    state.round++;
    this.refillPlayerTray(state, state.round);
    return { wrappedNewRound: true, matchEnded: false };
  };

  /**
   * Replays the 3-HB ripple + scale spawn pulse for the active unplaced material.
   * @param {Object} state
   * @param {{ silent?: boolean }} [opts]
   */
  proto.triggerActiveMaterialSpawnPulse = function(state, opts = {}) {
    if (!state) return false;
    const activeMat = state.getActiveMaterial ? state.getActiveMaterial() : null;
    if (!activeMat) return false;
    if (activeMat.activeCoords && global.BoardRippleRenderer?.playMaterialSpawnPulse) {
      const cq = state.placementCursor?.q || 0;
      const cr = state.placementCursor?.r || 0;
      const coordsWithColors = activeMat.activeCoords.map(([dq, dr], idx) => ({
        q: cq + dq,
        r: cr + dr,
        color: activeMat.colors[idx] || 'blue'
      }));
      const h3Sec = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);
      global.BoardRippleRenderer.playMaterialSpawnPulse(coordsWithColors, () => {
        if (!opts.silent) global.AudioSynth?.playMaterialBurst?.(4, 0, 0.5);
        state.syncUI();
        global.UICardsDeck?.syncSpellbookColumnWithGameState?.();
        global.BoardRenderer?.render?.();
      }, h3Sec);
      return true;
    }
    if (!opts.silent) global.AudioSynth?.playMaterialBurst?.(4, 0, 0.5);
    return false;
  };

  proto._runBoardDespawnAnim = function(state, { silent = false, useGSF = false, onAfterDespawn = null } = {}) {
    if (!state) { onAfterDespawn?.(); return; }
    state.isMatchEnding = true;
    const finishDespawn = () => {
      state.placedThisTurn = true;
      state.isMaterialSelected = false;
      if (global.BoardRippleRenderer) {
        global.BoardRippleRenderer.activeRipples = [];
        global.BoardRippleRenderer.activeTileAnims?.clear?.();
        global.BoardRippleRenderer.materialSpawnAnim = null;
      }
      if (global.GameSettingsCanvas) {
        global.GameSettingsCanvas.isMatchActive = false;
        global.GameSettingsCanvas._isLeavingMatch = false;
      }
      if (global.TurnManager) global.TurnManager.isEndingTurn = false;
      onAfterDespawn?.();
    };
    if (global.BoardRenderer?.startMatchEndAnim) {
      global.BoardRenderer.startMatchEndAnim(state.boardRadius || 6, {
        useGSF: !!useGSF,
        silent: !!silent,
        onComplete: finishDespawn
      });
      global.BoardRenderer?.render?.();
    } else {
      finishDespawn();
    }
  };

  proto.spawnBoardSilently = function(state, opts = {}) {
    if (!state) return;
    if (!global.BoardRenderer?.startMatchStartAnim) {
      opts.onReady?.();
      return;
    }
    const h3Sec = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);
    state.isMatchStarting = true;
    state.isMaterialSelected = false;
    global.BoardRenderer.startMatchStartAnim(state.boardRadius || 6, {
      silent: true,
      objectsFadeSec: h3Sec,
      onComplete: () => {
        if (!state.matchStarted) return;
        state.isMatchStarting = false;
        opts.onReady?.();
      }
    });
  };

  proto.despawnBoardSilently = function(state, onComplete = null) {
    if (!state?.matchStarted) {
      if (global.GameSettingsCanvas) {
        global.GameSettingsCanvas.isMatchActive = false;
        global.GameSettingsCanvas._isLeavingMatch = false;
      }
      state?.clearToPreMatch?.();
      onComplete?.();
      return;
    }
    this._runBoardDespawnAnim(state, {
      silent: true,
      useGSF: false,
      onAfterDespawn: () => {
        state.clearToPreMatch?.();
        onComplete?.();
      }
    });
  };

  proto.triggerMatchEndSequence = function(state, isVictory = false) {
    if (!state) return;
    this._runBoardDespawnAnim(state, {
      silent: false,
      useGSF: !!isVictory,
      onAfterDespawn: () => {
        state.matchStarted = false;
        state.isMatchEnding = false;
        state.placedThisTurn = false;
        state.isMaterialSelected = false;
        state.activeDamageTiles = [];
        state.archZones = [];
        state.lockedTiles?.clear?.();
        state.inSigilStage = false;
        state.activeMaterialMod = null;
        state.materialsTray = [];
        state.spellbook = [];
        state.board?.clear?.();
        global.ComponentDisease?.reset?.();
        global.UndoManager?.clearTurnHistory?.();
        state.evaluateSigils?.();
        state.syncUI();
        global.UICardsDeck?.syncMaterialsQueueColumn?.();
        global.UICardsDeck?.syncSpellbookColumn?.();
        global.BoardRenderer?.render?.();
        global.StatCanvas?.open?.();
      }
    });
  };

  // Expose player themes
  if (global.MatchOrchestrator) {
    global.MatchOrchestrator.PLAYER_THEMES = PLAYER_THEMES;
  }
  global.MatchOrchestratorClass.PLAYER_THEMES = PLAYER_THEMES;


})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Match_Orchestrator', global.MatchOrchestrator);
})(typeof window !== 'undefined' ? window : this);
