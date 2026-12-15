/**
 * @fileoverview Nyx_Nox_Nott/cells/Nyx_State.js - Core Game State, Presets & 6-Slot Roster
 * @description Manages the configurable bilateral hex board (radius 3-12, default 6),
 * alignment win length (3-12, default 5), opening radius (default 2), presets, 6-slot player
 * roster (Human = Level 0, NPC = Level 1-6, min 2 active), capture target (default 3 + N),
 * turn tracking, and undo stack.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const PLAYER_SLOTS = Object.freeze([
    { id: 1, label: 'Player 1', color: 'blue',   hex: '#38bdf8', glow: 'rgba(56, 189, 248, 0.65)' },
    { id: 2, label: 'Player 2', color: 'red',    hex: '#f87171', glow: 'rgba(248, 113, 113, 0.65)' },
    { id: 3, label: 'Player 3', color: 'yellow', hex: '#fbbf24', glow: 'rgba(251, 191, 36, 0.65)' },
    { id: 4, label: 'Player 4', color: 'purple', hex: '#c084fc', glow: 'rgba(192, 132, 252, 0.65)' },
    { id: 5, label: 'Player 5', color: 'green',  hex: '#34d399', glow: 'rgba(52, 211, 153, 0.65)' },
    { id: 6, label: 'Player 6', color: 'orange', hex: '#fb923c', glow: 'rgba(251, 146, 60, 0.65)' }
  ]);

  const COLOR_ORDER = Object.freeze(['blue', 'red', 'yellow', 'purple', 'green', 'orange']);

  function getColorMeta(colorName) {
    const found = PLAYER_SLOTS.find(s => s.color === colorName);
    return found || PLAYER_SLOTS[0];
  }

  function localHexDist(q, r) {
    if (global.HexMath?.hexDistance) return global.HexMath.hexDistance(q, r);
    return ((q >= 0 && r >= 0) || (q <= 0 && r <= 0))
      ? (Math.abs(q) + Math.abs(r))
      : Math.max(Math.abs(q), Math.abs(r));
  }

  function makeDefaultPresets() {
    return [
      {
        id: 'nyx_classic',
        name: 'Classic',
        tagNumber: '001',
        isDefault: true,
        diagonals: true,
        visualAids: true,
        winLength: 5,
        captureTarget: 3, // base offset; total required = captureTarget + activePlayers
        openingRadius: 2,
        boardRadius: 6
      }
    ];
  }

  function makeDefaultRoster() {
    return COLOR_ORDER.map((color, idx) => ({
      active: idx < 2, // Cards 1-2 active by default; Cards 3-6 ghosted
      color,
      level: idx === 1 ? 1 : 0, // 0 = Human, 1-6 = NPC difficulty (Player 2 defaults to Level 1 NPC)
      customName: ''
    }));
  }

  class NyxStateClass {
    constructor() {
      this.boardRadius = 6;
      this.openingRadius = 2;
      this.winLength = 5;
      this.diagonals = true;
      this.visualAids = true;
      this.board = new Map();
      this.players = [];
      this.activePlayerIndex = 0;
      this.turnNumber = 1;
      this.round = 1;
      this.matchStarted = false;
      this.gameOver = false;
      this.winner = null; // { playerId, reason: 'line'|'capture'|'draw', lineKeys, capturedKeys }
      this.lastMove = null;
      this.undoStack = [];
      this.flipBook = null;
      this._lastTurnFlipDelta = null;
      this.grudge = {};
      this.matchName = '';

      this.presets = makeDefaultPresets();
      this.activePresetIndex = 0;
      this.roster = makeDefaultRoster();
      this._namesLockedInMatch = false;

      this.config = {
        playerCount: 2,
        seatTypes: ['human', 'npc', 'human', 'human', 'human', 'human'],
        diagonals: true,
        visualAids: true,
        captureTarget: 3,
        winLength: 5,
        openingRadius: 2,
        boardRadius: 6,
        pendingMatchName: '',
        pendingRoomCode: ''
      };
      this.syncConfigFromRoster();
      this.effectiveCaptureTarget = this.getEffectiveCaptureTarget();
      this.initBoard();
    }

    getPlayerSlot(idx) {
      return PLAYER_SLOTS[idx % PLAYER_SLOTS.length];
    }

    getColorMeta(colorName) {
      return getColorMeta(colorName);
    }

    // =========================================================================
    // PRESET MANAGEMENT
    // =========================================================================

    getActivePreset() {
      if (!Array.isArray(this.presets) || this.presets.length === 0) {
        this.presets = makeDefaultPresets();
        this.activePresetIndex = 0;
      }
      const idx = Math.max(0, Math.min(this.presets.length - 1, this.activePresetIndex || 0));
      this.activePresetIndex = idx;
      return this.presets[idx];
    }

    getNextPresetTag() {
      const used = new Set(this.presets.map((p, i) => parseInt(p.tagNumber || (i + 1), 10)).filter(n => !isNaN(n)));
      let n = 1;
      while (used.has(n)) n++;
      return String(n).padStart(3, '0');
    }

    sortPresets(target = null) {
      this.presets.forEach((p, idx) => {
        if (!p.tagNumber) p.tagNumber = String(idx + 1).padStart(3, '0');
      });
      this.presets.sort((a, b) => (parseInt(a.tagNumber, 10) || 0) - (parseInt(b.tagNumber, 10) || 0));
      return target ? Math.max(0, this.presets.indexOf(target)) : 0;
    }

    clonePreset(source, customName = null) {
      const src = source || this.getActivePreset();
      const copy = JSON.parse(JSON.stringify(src));
      copy.id = `nyx_preset_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      copy.name = customName ? String(customName).trim() : `${src.name} (Copy)`;
      copy.tagNumber = this.getNextPresetTag();
      copy.isDefault = false;
      this.presets.push(copy);
      this.activePresetIndex = this.sortPresets(copy);
      this.applyPresetToState(copy);
      return copy;
    }

    deletePresetById(id) {
      const idx = this.presets.findIndex(p => p.id === id);
      if (idx === -1 || this.presets[idx].isDefault || this.presets.length <= 1) return false;
      const activeObj = this.presets[this.activePresetIndex];
      this.presets.splice(idx, 1);
      const nextIdx = activeObj ? this.presets.indexOf(activeObj) : -1;
      this.activePresetIndex = nextIdx >= 0 ? nextIdx : Math.max(0, Math.min(this.presets.length - 1, idx));
      this.applyPresetToState(this.getActivePreset());
      return true;
    }

    applyPresetToState(preset = null) {
      const p = preset || this.getActivePreset();
      if (!p) return;
      this.diagonals = p.diagonals !== false;
      this.visualAids = p.visualAids !== false;
      this.winLength = Math.max(3, Math.min(12, Math.round(Number(p.winLength) || 5)));
      this.boardRadius = Math.max(3, Math.min(12, Math.round(Number(p.boardRadius) || 6)));
      this.openingRadius = Math.max(0, Math.min(this.boardRadius, Math.round(Number(p.openingRadius ?? 2))));
      this.config.diagonals = this.diagonals;
      this.config.visualAids = this.visualAids;
      this.config.winLength = this.winLength;
      this.config.boardRadius = this.boardRadius;
      this.config.openingRadius = this.openingRadius;
      this.config.captureTarget = (p.captureTarget === null || p.captureTarget === undefined)
        ? 3
        : Math.max(1, Math.min(24, Math.round(Number(p.captureTarget) || 3)));
      this.effectiveCaptureTarget = this.getEffectiveCaptureTarget();
    }

    // =========================================================================
    // 6-SLOT ROSTER MANAGEMENT (MIN 2 ACTIVE, SWAP-ONLY REORDER, DUPLICATE CHECK)
    // =========================================================================

    resetRoster() {
      this.roster = makeDefaultRoster();
      this._namesLockedInMatch = false;
      this.syncConfigFromRoster();
    }

    getActiveRoster() {
      return this.roster.filter(s => s && s.active);
    }

    getActivePlayerCount() {
      return Math.max(2, this.getActiveRoster().length);
    }

    _packRoster() {
      const active = this.roster.filter(s => s.active);
      const ghosted = this.roster.filter(s => !s.active);
      this.roster = [...active, ...ghosted];
      this.syncConfigFromRoster();
    }

    activateSlot(idx) {
      if (idx < 0 || idx >= this.roster.length) return -1;
      const slot = this.roster[idx];
      if (!slot) return -1;
      if (slot.active) return idx;
      slot.active = true;
      slot.level = 0; // Newly activated slots default to Human (Level 0)
      const used = new Set(this.roster.filter((s, i) => s.active && i !== idx).map(s => s.color));
      if (used.has(slot.color)) {
        const free = COLOR_ORDER.find(c => !used.has(c));
        if (free) slot.color = free;
      }
      this._packRoster();
      return this.roster.indexOf(slot);
    }

    removeSlot(idx) {
      if (idx < 0 || idx >= this.roster.length) return -1;
      if (!this.roster[idx]?.active) return -1;
      if (this.getActiveRoster().length <= 2) return -1; // Minimum 2 active players
      this.roster[idx].active = false;
      this.roster[idx].level = 0;
      this._packRoster();
      const newActiveCount = this.getActiveRoster().length;
      return Math.max(0, Math.min(newActiveCount - 1, idx));
    }

    cycleSlotColor(idx, delta = 1) {
      const slot = this.roster[idx];
      if (!slot || !slot.active) return null;
      const curIdx = COLOR_ORDER.indexOf(slot.color);
      slot.color = COLOR_ORDER[(curIdx + delta + COLOR_ORDER.length) % COLOR_ORDER.length];
      return slot.color;
    }

    cycleSlotLevel(idx, delta = 1) {
      const slot = this.roster[idx];
      if (!slot || !slot.active) return null;
      slot.level = ((slot.level || 0) + delta + 8) % 8; // 0 (Human) <-> 1..6 <-> 7 (Advanced)
      if (slot.level === 7 && !slot.npcConfig && global.NyxNPCPersonality) {
        slot.npcConfig = global.NyxNPCPersonality.createDefaultConfig();
      }
      this.syncConfigFromRoster();
      return slot.level;
    }

    moveSlot(idx, delta) {
      const target = idx + delta;
      if (idx < 0 || idx >= this.roster.length || target < 0 || target >= this.roster.length) return idx;
      if (!this.roster[idx]?.active || !this.roster[target]?.active) return idx; // Swap only among active players
      const tmp = this.roster[idx];
      this.roster[idx] = this.roster[target];
      this.roster[target] = tmp;
      this.syncConfigFromRoster();
      return target;
    }

    getDuplicateActiveColors() {
      const seen = new Set();
      const dupes = new Set();
      for (const s of this.roster) {
        if (!s.active) continue;
        if (seen.has(s.color)) dupes.add(s.color);
        else seen.add(s.color);
      }
      return dupes;
    }

    hasDuplicateActiveColors() {
      return this.getDuplicateActiveColors().size > 0;
    }

    syncConfigFromRoster() {
      const activeCount = Math.max(2, Math.min(6, this.roster.filter(s => s.active).length));
      this.config.playerCount = activeCount;
      this.config.seatTypes = this.roster.map(s => (s.level > 0 ? 'npc' : 'human'));
      this.effectiveCaptureTarget = this.getEffectiveCaptureTarget();
    }

    // =========================================================================
    // CAPTURE TARGET & LEGACY CONFIG COMPATIBILITY
    // =========================================================================

    getDefaultCaptureTarget(count = this.config.playerCount) {
      const n = Math.max(2, Math.min(6, Number(count) || 2));
      return 3 + n;
    }

    getEffectiveCaptureTarget() {
      const explicit = this.config.captureTarget;
      const base = (explicit !== null && explicit !== undefined && Number.isFinite(Number(explicit)))
        ? Math.max(1, Math.min(24, Math.round(Number(explicit))))
        : 3;
      const n = Math.max(2, Math.min(6, Number(this.config.playerCount) || 2));
      return base + n;
    }

    setConfig(updates = {}) {
      if (!updates || typeof updates !== 'object') return;
      const preset = this.getActivePreset();
      if (updates.playerCount !== undefined) {
        const count = Math.max(2, Math.min(6, Math.round(Number(updates.playerCount) || 2)));
        for (let i = 0; i < 6; i++) this.roster[i].active = (i < count);
        this.config.playerCount = count;
      }
      if (Array.isArray(updates.seatTypes)) {
        for (let i = 0; i < 6; i++) {
          const t = updates.seatTypes[i];
          if (t === 'human' || t === 'npc' || t === 'remote') {
            this.config.seatTypes[i] = t;
            this.roster[i].level = (t === 'npc') ? Math.max(1, this.roster[i].level || 1) : 0;
          }
        }
      }
      if (updates.captureTarget !== undefined) {
        const val = (updates.captureTarget === null) ? 3 : Math.max(1, Math.min(24, Math.round(Number(updates.captureTarget) || 3)));
        this.config.captureTarget = val;
        if (preset && !preset.isDefault) preset.captureTarget = val;
      }
      if (updates.winLength !== undefined) {
        const wl = Math.max(3, Math.min(12, Math.round(Number(updates.winLength) || 5)));
        this.winLength = wl;
        this.config.winLength = wl;
        if (preset && !preset.isDefault) preset.winLength = wl;
      }
      if (updates.boardRadius !== undefined) {
        const br = Math.max(3, Math.min(12, Math.round(Number(updates.boardRadius) || 6)));
        this.boardRadius = br;
        this.config.boardRadius = br;
        if (preset && !preset.isDefault) preset.boardRadius = br;
      }
      if (updates.diagonals !== undefined) {
        const dg = updates.diagonals !== false;
        this.diagonals = dg;
        this.config.diagonals = dg;
        if (preset && !preset.isDefault) preset.diagonals = dg;
      }
      if (updates.visualAids !== undefined) {
        const va = updates.visualAids !== false;
        this.visualAids = va;
        this.config.visualAids = va;
        if (preset && !preset.isDefault) preset.visualAids = va;
      }
      if (updates.openingRadius !== undefined) {
        const or = Math.max(0, Math.min(this.boardRadius, Math.round(Number(updates.openingRadius) || 0)));
        this.openingRadius = or;
        this.config.openingRadius = or;
        if (preset && !preset.isDefault) preset.openingRadius = or;
      }
      this.syncConfigFromRoster();
    }

    // =========================================================================
    // BOARD, MATCH LIFECYCLE & SNAPSHOTS
    // =========================================================================

    initBoard() {
      this.board.clear();
      const rad = this.boardRadius;
      for (let q = -rad; q <= rad; q++) {
        for (let r = -rad; r <= rad; r++) {
          if (localHexDist(q, r) <= rad) {
            const key = `${q},${r}`;
            this.board.set(key, {
              q, r, key,
              owner: null,
              color: null,
              seedPhase: (Math.abs(Math.sin(q * 12.9898 + r * 78.233) * 43758.5453)) % 1.0,
              seedTilt: (Math.abs(Math.cos(q * 39.346 + r * 11.135) * 24634.6345)) % 1.0
            });
          }
        }
      }
    }

    initMatch(cfgOverride = null) {
      this.applyPresetToState(this.getActivePreset());
      if (cfgOverride) this.setConfig(cfgOverride);
      this.initBoard();

      const activeSlots = this.getActiveRoster();
      this.syncConfigFromRoster();
      this.effectiveCaptureTarget = this.getEffectiveCaptureTarget();

      this.players = activeSlots.map((slot, idx) => {
        const id = idx + 1;
        const meta = getColorMeta(slot.color);
        const isAdvanced = (slot.level === 7);
        const resolved = isAdvanced && global.NyxNPCPersonality
          ? global.NyxNPCPersonality.resolveForMatch(slot.npcConfig)
          : null;
        const level = isAdvanced ? (resolved?.level || 4) : Math.max(0, Math.min(6, slot.level || 0));
        const type = (isAdvanced || level > 0) ? 'npc' : 'human';
        const cname = String(slot.customName || '').trim().slice(0, 12);
        return {
          id,
          index: idx,
          name: cname ? `P${id}: ${cname}` : (type === 'npc' ? `Player ${id} (L${level})` : `Player ${id}`),
          customName: cname,
          type,
          level,
          isAdvanced,
          npcTraits: resolved?.traits || null,
          color: meta.color,
          hex: meta.hex,
          glow: meta.glow,
          captures: 0,
          movesPlayed: 0,
          eliminated: false
        };
      });

      this.activePlayerIndex = 0;
      this.turnNumber = 1;
      this.round = 1;
      this.matchStarted = true;
      this.gameOver = false;
      this.winner = null;
      this.lastMove = null;
      this.undoStack = [];
      this.grudge = {};
      this.flipBook = { base: this._captureFlipBase(), entries: [] };
      this._lastTurnFlipDelta = null;
    }

    _captureFlipBase() {
      return {
        activePlayerIndex: this.activePlayerIndex,
        turnNumber: this.turnNumber,
        round: this.round,
        players: this.players.map(p => ({ id: p.id, captures: p.captures || 0, movesPlayed: p.movesPlayed || 0 })),
        tiles: []
      };
    }

    hasFlipBookHistory() {
      return !!(this.flipBook?.base && Array.isArray(this.flipBook.entries) && this.flipBook.entries.length > 0);
    }

    recordFlipEntry(entry) {
      if (!entry) return null;
      if (!this.flipBook || !this.flipBook.base) {
        this.flipBook = { base: this._captureFlipBase(), entries: [] };
      }
      if (!Array.isArray(this.flipBook.entries)) this.flipBook.entries = [];
      this.flipBook.entries.push(entry);
      return entry;
    }

    restoreFlipBookFrame(frameIdx) {
      if (!this.flipBook?.base || !Array.isArray(this.flipBook.entries)) return null;
      const entries = this.flipBook.entries;
      const clamped = Math.max(0, Math.min(entries.length - 1, Math.floor(Number(frameIdx) || 0)));
      const base = this.flipBook.base;

      for (const t of this.board.values()) { t.owner = null; t.color = null; }
      (base.tiles || []).forEach(st => {
        const tile = this.board.get(st.key);
        if (tile) { tile.owner = st.owner; tile.color = st.color; }
      });
      const basePlayers = Array.isArray(base.players) ? base.players : [];
      this.players.forEach((p, idx) => {
        const bp = basePlayers.find(x => x.id === p.id) || basePlayers[idx];
        p.captures = bp?.captures || 0;
        p.movesPlayed = bp?.movesPlayed || 0;
      });
      this.activePlayerIndex = base.activePlayerIndex ?? 0;
      this.turnNumber = base.turnNumber ?? 1;
      this.round = base.round ?? 1;
      this.gameOver = false;
      this.winner = null;
      this.lastMove = null;

      for (let i = 0; i < clamped; i++) {
        const e = entries[i];
        if (!e) continue;
        const tile = this.getTile(e.q, e.r);
        if (tile) {
          tile.owner = e.playerId;
          tile.color = e.color;
        }
        const actor = this.getPlayerById(e.playerId) || this.players[e.playerIdx];
        if (actor) {
          actor.movesPlayed = (actor.movesPlayed || 0) + 1;
          actor.captures = (actor.captures || 0) + (e.pairs || 0);
        }
        if (Array.isArray(e.captured)) {
          for (let c = 0; c < e.captured.length; c++) {
            const ct = this.getTile(e.captured[c][0], e.captured[c][1]);
            if (ct) { ct.owner = null; ct.color = null; }
          }
        }
        this.activePlayerIndex = e.nextPlayerIdx ?? this.activePlayerIndex;
        this.turnNumber = e.nextTurnNum ?? (this.turnNumber + 1);
        this.round = e.nextRound ?? this.round;
        this.gameOver = !!e.gameOver;
        this.winner = e.winner ? { ...e.winner } : null;
        this.lastMove = {
          q: e.q, r: e.r, key: `${e.q},${e.r}`,
          playerId: e.playerId, color: e.color,
          capturedKeys: Array.isArray(e.captured) ? e.captured.map(c => `${c[0]},${c[1]}`) : [],
          capturesGained: e.pairs || 0
        };
      }
      return { frameIdx: clamped, causalEntry: entries[clamped] || null };
    }

    getActivePlayer() { return this.players[this.activePlayerIndex] || null; }
    getPlayerById(id) { return this.players.find(p => p.id === id) || null; }
    getTile(q, r) { return this.board.get(`${q},${r}`) || null; }

    advanceTurn() {
      if (this.players.length === 0) return;
      for (let step = 0; step < this.players.length; step++) {
        this.activePlayerIndex = (this.activePlayerIndex + 1) % this.players.length;
        if (this.activePlayerIndex === 0) this.round++;
        if (!this.players[this.activePlayerIndex]?.eliminated) break;
      }
      this.turnNumber++;
      if (this.matchStarted) global.NyxMenuAndHUD?.saveActiveNyxMatch?.();
    }

    captureSnapshot(extra = {}) {
      const tiles = [];
      for (const t of this.board.values()) {
        if (t.owner !== null) tiles.push({ key: t.key, owner: t.owner, color: t.color });
      }
      return {
        tiles,
        players: this.players.map(p => ({ ...p, npcTraits: p.npcTraits ? { ...p.npcTraits } : null })),
        activePlayerIndex: this.activePlayerIndex,
        turnNumber: this.turnNumber,
        round: this.round,
        gameOver: this.gameOver,
        winner: this.winner ? { ...this.winner } : null,
        lastMove: this.lastMove ? { ...this.lastMove } : null,
        grudge: global.NyxNPCPersonality ? global.NyxNPCPersonality.cloneGrudge(this.grudge) : {},
        ...extra
      };
    }

    restoreSnapshot(snap) {
      if (!snap) return false;
      for (const t of this.board.values()) { t.owner = null; t.color = null; }
      (snap.tiles || []).forEach(st => {
        const tile = this.board.get(st.key);
        if (tile) { tile.owner = st.owner; tile.color = st.color; }
      });
      this.players = (snap.players || []).map(p => ({ ...p, npcTraits: p.npcTraits ? { ...p.npcTraits } : null }));
      this.activePlayerIndex = snap.activePlayerIndex ?? 0;
      this.turnNumber = snap.turnNumber ?? 1;
      this.round = snap.round ?? 1;
      this.gameOver = !!snap.gameOver;
      this.winner = snap.winner ? { ...snap.winner } : null;
      this.lastMove = snap.lastMove ? { ...snap.lastMove } : null;
      this.grudge = global.NyxNPCPersonality ? global.NyxNPCPersonality.cloneGrudge(snap.grudge) : {};
      return true;
    }

    undoLastTurn() {
      if (!this.matchStarted || this.undoStack.length === 0) return false;
      const ok = this.restoreSnapshot(this.undoStack.pop());
      if (ok && this.matchStarted) global.NyxMenuAndHUD?.saveActiveNyxMatch?.();
      return ok;
    }

    exportMatchSnapshot(opts = {}) {
      const cp = (v) => (v ? JSON.parse(JSON.stringify(v)) : null);
      const out = Object.assign(this.captureSnapshot(), {
        matchName: this.matchName || '',
        activePresetId: this.getActivePreset()?.id || null,
        diagonals: this.diagonals !== false, visualAids: this.visualAids !== false,
        boardRadius: this.boardRadius, openingRadius: this.openingRadius, winLength: this.winLength,
        captureTarget: this.config.captureTarget, effectiveCaptureTarget: this.effectiveCaptureTarget,
        roster: cp(this.roster), undoStack: [], matchStarted: !!this.matchStarted
      });
      if (opts.includeFlipBook !== false && this.flipBook?.base) {
        out.flipBook = cp(this.flipBook);
      }
      return out;
    }

    importMatchSnapshot(snap, opts = {}) {
      if (!snap || typeof snap !== 'object') return false;
      const cp = (v, fb = null) => (v ? JSON.parse(JSON.stringify(v)) : fb);
      if (snap.activePresetId) {
        const idx = this.presets.findIndex(p => p.id === snap.activePresetId);
        if (idx >= 0) this.activePresetIndex = idx;
      }
      if (Array.isArray(snap.roster) && snap.roster.length === 6) { this.roster = cp(snap.roster); this.syncConfigFromRoster(); }
      this.diagonals = snap.diagonals !== false;
      this.visualAids = snap.visualAids !== false;
      this.boardRadius = Math.max(3, Math.min(12, Number(snap.boardRadius) || 6));
      this.openingRadius = Math.max(0, Math.min(this.boardRadius, Number(snap.openingRadius ?? 2)));
      this.winLength = Math.max(3, Math.min(12, Number(snap.winLength) || 5));
      this.config.diagonals = this.diagonals; this.config.visualAids = this.visualAids;
      this.config.boardRadius = this.boardRadius; this.config.openingRadius = this.openingRadius;
      this.config.winLength = this.winLength; this.config.captureTarget = snap.captureTarget ?? null;
      this.effectiveCaptureTarget = snap.effectiveCaptureTarget || this.getEffectiveCaptureTarget();
      this.matchName = snap.matchName || '';
      this.initBoard();
      this.restoreSnapshot(snap);
      this.undoStack = [];
      if (!opts.preserveFlipBook) {
        this.flipBook = (snap.flipBook && snap.flipBook.base) ? cp(snap.flipBook, null) : null;
      }
      this.matchStarted = snap.matchStarted !== false;
      return true;
    }

    clearToMenu() {
      this.matchStarted = false;
      this.gameOver = false;
      this.winner = null;
      this.lastMove = null;
      this.undoStack = [];
      this.flipBook = null;
      this._lastTurnFlipDelta = null;
      this.grudge = {};
      this.matchName = '';
      this.players = [];
      this.initBoard();
    }
  }

  const instance = new NyxStateClass();
  global.NyxStateClass = NyxStateClass;
  global.NyxState = instance;
  global.PLAYER_SLOTS_NYX = PLAYER_SLOTS;
  global.COLOR_ORDER_NYX = COLOR_ORDER;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_State', instance);
})(typeof window !== 'undefined' ? window : this);
