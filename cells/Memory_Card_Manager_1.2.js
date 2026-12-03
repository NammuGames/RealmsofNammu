/**
 * @fileoverview cells/Memory_Card_Manager_1.2.js - .nammu Export/Import, Lifecycle Hooks & Singleton (Part 3/3)
 * @description Attaches shorthand .nammu file export/import, automatic Puzzle preset/save hooks,
 * Tuning Drawer Memory Card button wiring, and global MemoryCardManager singleton instantiation.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const MCM = global.MemoryCardManagerClass;
  const proto = MCM?.prototype;
  if (!proto || !MCM._helpers) {
    console.error('[Memory_Card_Manager_1.2] Load Memory_Card_Manager_1.0.js first.');
    return;
  }

  const { KEYS, safeParse, deepClone, normalizeGameId, getKeysForGame, persistTrimmedSaves } = MCM._helpers;

  function showMcToast(msg) {
    global.GameState?.showToast?.(msg);
  }

  // ── GENERIC GAME-EXCLUSIVE SAVE, PROMOTE & PRESET PERSISTENCE ─────────────
  proto.saveGameMatch = function(gameId, data = {}, matchId = null) {
    const gId = this.resolveGameId(gameId);
    const saves = this.getSavesMap(gId);
    const curId = matchId || this.getActiveMatchId(gId);
    const candidateCode = String(data.roomCode || '').trim().toUpperCase();
    let existing = curId ? saves[curId] : null;
    if (!existing && candidateCode) {
      existing = Object.values(saves).find(s => !s?.isDraft && String(s?.roomCode || '').toUpperCase() === candidateCode) || null;
    }
    const id = existing?.id || curId || `${gId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    this.setActiveMatchId(id, gId);

    const matchName = String(data.matchName || data.name || existing?.matchName || 'Saved Match').trim();
    const isExistingOnline = (existing?.matchType === 'Host' || existing?.matchType === 'Guest');
    const rawType = data.matchType;
    const matchType = (rawType && !(rawType === 'Local' && isExistingOnline))
      ? rawType
      : (existing?.matchType && existing.matchType !== 'Draft' ? existing.matchType : 'Local');
    const lobbyMode = (matchType === 'Host' || matchType === 'Guest') ? 'Online' : 'Local';
    const tagNumber = existing?.tagNumber || this.allocateMatchTagNumber(saves, gId);
    const preservedCode = (matchType === 'Done')
      ? ''
      : (String(data.roomCode || existing?.roomCode || '').trim().toUpperCase());
    const hasIncomingRoster = !!(data.rosterMeta && (data.rosterMeta.seatOwners?.length || data.rosterMeta.roomSeats?.length));
    const preservedRoster = hasIncomingRoster ? deepClone(data.rosterMeta) : (existing?.rosterMeta ? deepClone(existing.rosterMeta) : null);

    const snap = Object.assign({}, existing || {}, deepClone(data), {
      id,
      game: gId,
      name: matchName,
      matchName,
      matchType,
      tagNumber,
      isDraft: false,
      matchStarted: true,
      isLobbyPlaceholder: false,
      roomCode: preservedCode,
      rosterMeta: preservedRoster,
      lobbyMode,
      roleBadge: data.roleBadge || (matchType === 'Host' ? 'Host' : 'Player'),
      createdAt: existing?.createdAt || Date.now(),
      updatedAt: Date.now()
    });

    saves[id] = snap;
    persistTrimmedSaves(saves, gId);
    this.markUnsaved(gId);
    return snap;
  };

  proto.promoteGameDraft = function(gameId, draftId, data = {}) {
    const gId = this.resolveGameId(gameId);
    if (draftId) this.setActiveMatchId(draftId, gId);
    return this.saveGameMatch(gId, data, draftId || null);
  };

  /**
   * Saves (or promotes a Draft into) a confirmed pre-start online room placeholder
   * the moment the Host locks/confirms the room and its match name.
   */
  proto.savePreMatchOnlineRoom = function(gameId, opts = {}) {
    const gId = this.resolveGameId(gameId || opts.game);
    const code = String(opts.roomCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (!code) return null;
    const saves = this.getSavesMap(gId);
    const role = (opts.role === 'Host' || opts.matchType === 'Host') ? 'Host' : 'Guest';

    let existing = null;
    if (opts.draftId && saves[opts.draftId]) existing = saves[opts.draftId];
    if (!existing && opts.matchId && saves[opts.matchId]) existing = saves[opts.matchId];
    if (!existing) {
      existing = Object.values(saves).find(s => !s?.isDraft && String(s?.roomCode || '').toUpperCase() === code) || null;
    }

    // Do not downgrade an already-started match back into a pre-start placeholder
    if (existing && existing.matchStarted && !existing.isLobbyPlaceholder) {
      this.setActiveMatchId(existing.id, gId);
      this.setSelectedMatchId(existing.id, gId);
      return existing;
    }

    const id = existing?.id || opts.matchId || `${gId}_room_${code}_${Date.now().toString(36)}`;
    const tagNumber = existing?.tagNumber || this.allocateMatchTagNumber(saves, gId);
    const matchName = String(opts.matchName || opts.name || existing?.matchName || `Room ${code}`).trim().slice(0, 24) || `Room ${code}`;
    const hasRosterMeta = !!(opts.rosterMeta && (opts.rosterMeta.seatOwners?.length || opts.rosterMeta.roomSeats?.length));
    const rosterMeta = hasRosterMeta ? deepClone(opts.rosterMeta) : (existing?.rosterMeta ? deepClone(existing.rosterMeta) : null);
    const playerCount = Math.max(1, Math.min(6, Number(opts.playerCount) || rosterMeta?.roomSeats?.filter?.(s => s && s.active !== false)?.length || existing?.playerCount || 2));
    const now = Date.now();

    const record = Object.assign({}, existing || {}, {
      id,
      game: gId,
      name: matchName,
      matchName,
      matchType: role,
      tagNumber,
      isDraft: false,
      matchStarted: false,
      isLobbyPlaceholder: true,
      roomCode: code,
      roleBadge: role === 'Host' ? 'Host' : 'Player',
      lobbyMode: 'Online',
      playerCount,
      presetName: opts.presetName || existing?.presetName || (gId === 'puzzle' ? 'Meditate' : (gId === 'nyx_nox_nott' ? 'Classic' : 'Max Rules')),
      presetId: opts.presetId !== undefined ? opts.presetId : (existing?.presetId || null),
      settings: opts.settings ? deepClone(opts.settings) : (existing?.settings || null),
      roster: opts.roster ? deepClone(opts.roster) : (existing?.roster || null),
      matchConfig: opts.matchConfig ? deepClone(opts.matchConfig) : (existing?.matchConfig || null),
      presetSnapshot: opts.presetSnapshot ? deepClone(opts.presetSnapshot) : (existing?.presetSnapshot || null),
      rosterMeta,
      boardTiles: existing?.boardTiles || [],
      snapshot: null,
      createdAt: existing?.createdAt || now,
      updatedAt: now
    });

    saves[id] = record;
    persistTrimmedSaves(saves, gId);
    this.setActiveMatchId(id, gId);
    this.setSelectedMatchId(id, gId);
    this.markUnsaved(gId);
    return record;
  };

  proto.saveGamePresets = function(gameId, payload, opts = {}) {
    const gId = this.resolveGameId(gameId);
    if (gId === 'puzzle') return this.savePresetsFromMenu(global.GameSettingsCanvas, opts);
    const keys = getKeysForGame(gId);
    const prevRaw = localStorage.getItem(keys.PRESETS);
    const prevCustomJson = JSON.stringify(safeParse(prevRaw, {}).customPresets || []);
    const nextPayload = Object.assign({ v: 1, updatedAt: Date.now() }, deepClone(payload || {}));
    const nextCustomJson = JSON.stringify(nextPayload.customPresets || []);
    localStorage.setItem(keys.PRESETS, JSON.stringify(nextPayload));
    if (!opts.silent && prevRaw !== null && prevCustomJson !== nextCustomJson) {
      this.markUnsaved(gId);
    }
    return true;
  };

  proto.loadGamePresets = function(gameId) {
    const gId = this.resolveGameId(gameId);
    const keys = getKeysForGame(gId);
    return safeParse(localStorage.getItem(keys.PRESETS), null);
  };

  proto._syncPolyerisPresets = function(silent = true) {
    const st = global.PolyerisState;
    if (!st) return;
    const customPresets = (st.presets || []).filter(p => p && !p.isDefault).map(p => deepClone(p));
    this.saveGamePresets('polyeris', {
      activePresetId: st.activePresetId || null,
      customPresets
    }, { silent });
  };

  proto._applyPolyerisPresets = function() {
    const st = global.PolyerisState;
    const cached = this.loadGamePresets('polyeris');
    if (!st || !cached) return false;
    const defaults = (st.presets || []).filter(p => p && p.isDefault);
    const custom = Array.isArray(cached.customPresets) ? cached.customPresets.map(p => Object.assign({}, p, { isDefault: false })) : [];
    st.presets = [...defaults, ...custom];
    st.sortPresets?.();
    if (cached.activePresetId) {
      const target = st.presets.find(p => p.id === cached.activePresetId);
      if (target) st.applyPresetToState(target);
    }
    if (global.PolyerisMenuAndHUD?.active) global.PolyerisMenuAndHUD.buildScene?.();
    return true;
  };

  proto._syncNyxPresets = function(silent = true) {
    const nyx = global.NyxState;
    if (!nyx) return;
    const customPresets = (nyx.presets || []).filter(p => p && !p.isDefault).map(p => deepClone(p));
    this.saveGamePresets('nyx_nox_nott', {
      activePresetId: nyx.getActivePreset?.()?.id || null,
      customPresets
    }, { silent });
  };

  proto._applyNyxPresets = function() {
    const nyx = global.NyxState;
    const cached = this.loadGamePresets('nyx_nox_nott');
    if (!nyx || !cached) return false;
    const defaults = (nyx.presets || []).filter(p => p && p.isDefault);
    const custom = Array.isArray(cached.customPresets) ? cached.customPresets.map(p => Object.assign({}, p, { isDefault: false })) : [];
    nyx.presets = [...defaults, ...custom];
    nyx.sortPresets?.();
    if (cached.activePresetId) {
      const idx = nyx.presets.findIndex(p => p.id === cached.activePresetId);
      if (idx >= 0) { nyx.activePresetIndex = idx; nyx.applyPresetToState(nyx.presets[idx]); }
    }
    if (global.NyxMenuAndHUD?.active) global.NyxMenuAndHUD.buildScene?.();
    return true;
  };

  // ── SHORTHAND MEMORY CARD FILE (.nammu) EXPORT & IMPORT (GAME-EXCLUSIVE) ──
  proto.encodeMemoryCard = function(gameId = null) {
    const gId = this.resolveGameId(gameId);
    const keys = getKeysForGame(gId);
    if (gId === 'puzzle' && global.GameSettingsCanvas?.config) this.savePresetsFromMenu(global.GameSettingsCanvas, { silent: true });
    if (gId === 'polyeris' && global.PolyerisState) this._syncPolyerisPresets(true);
    if (gId === 'nyx_nox_nott' && global.NyxState) this._syncNyxPresets(true);
    const profile = this.getProfile();
    const devicePeerId = global.NetworkP2PManager?.getDevicePeerId?.() || profile.devicePeerId || null;
    const presets = safeParse(localStorage.getItem(keys.PRESETS), { v: 1, playerCount: 1, customPresets: [] });
    const saves = this.getSavesMap(gId);

    const cfgLine = gId === 'puzzle'
      ? { pc: presets.playerCount || 1, ap: presets.activePresetId || null, ai: presets.activePresetIndex || 0, ps: presets.customPresets || [] }
      : presets;

    return [
      '@NAMMU_MC v1',
      `@G ${gId}`,
      `@P ${JSON.stringify({ n: profile.name, t: profile.tag, dp: devicePeerId, u: profile.updatedAt })}`,
      `@CFG ${JSON.stringify(cfgLine)}`,
      `@SAV ${JSON.stringify(saves)}`
    ].join('\n');
  };

  proto.downloadMemoryCard = function(gameId = null) {
    const gId = this.resolveGameId(gameId);
    const profile = this.getProfile();
    const clean = (profile.name || 'player').replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
    const filename = `nammu_${gId}_${clean}_${profile.tag || '001'}.nammu`;
    const blob = new Blob([this.encodeMemoryCard(gId)], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.markSaved(gId);
    showMcToast(`💾 Saved Memory Card: ${filename}`);
    return filename;
  };

  proto.importMemoryCardText = function(rawText, expectedGameId = null) {
    if (typeof rawText !== 'string' || !rawText.trim().startsWith('@NAMMU_MC v1')) {
      throw new Error('Invalid Memory Card format (expected @NAMMU_MC v1 header).');
    }

    const targetGame = this.resolveGameId(expectedGameId);
    const keys = getKeysForGame(targetGame);
    const lines = rawText.split(/\r?\n/);

    // Verify file game identity first (legacy files without @G belong exclusively to 'puzzle')
    const gameLine = lines.find(l => l.startsWith('@G '));
    const fileGame = normalizeGameId(gameLine ? gameLine.slice(3).trim() : 'puzzle', 'puzzle');
    if (fileGame !== targetGame) {
      throw new Error(`Memory Card belongs to "${fileGame}", not "${targetGame}".`);
    }

    let importedPresets = 0;
    let importedSaves = 0;

    for (const line of lines) {
      if (line.startsWith('@P ')) {
        const p = safeParse(line.slice(3), null);
        if (p) {
          const profPayload = { v: 1, name: p.n || 'Player 1', tag: p.t || '001', devicePeerId: p.dp || null, updatedAt: Date.now() };
          localStorage.setItem(KEYS.PROFILE, JSON.stringify(profPayload));
          if (p.dp) global.NetworkP2PManager?.setDevicePeerId?.(p.dp);
        }
      } else if (line.startsWith('@CFG ')) {
        const c = safeParse(line.slice(5), null);
        if (c) {
          let payload;
          if (targetGame === 'puzzle') {
            payload = {
              v: 1, playerCount: c.pc || 1, activePresetId: c.ap || null,
              activePresetIndex: c.ai || 0, customPresets: Array.isArray(c.ps) ? c.ps : [],
              updatedAt: Date.now()
            };
          } else {
            payload = Object.assign({ v: 1, customPresets: [] }, c, { updatedAt: Date.now() });
          }
          importedPresets = payload.customPresets.length;
          localStorage.setItem(keys.PRESETS, JSON.stringify(payload));
        }
      } else if (line.startsWith('@SAV ')) {
        const incoming = safeParse(line.slice(5), null);
        if (incoming && typeof incoming === 'object') {
          const merged = Object.assign(this.getSavesMap(targetGame), incoming);
          importedSaves = Object.keys(incoming).length;
          this.normalizeSavesMap(merged, true, targetGame);
          localStorage.setItem(keys.SAVES, JSON.stringify(merged));
        }
      }
    }

    this.markSaved(targetGame);
    if (targetGame === 'puzzle' && global.GameSettingsCanvas?.config) this.applyPresetsToMenu(global.GameSettingsCanvas);
    else if (targetGame === 'polyeris') this._applyPolyerisPresets();
    else if (targetGame === 'nyx_nox_nott') this._applyNyxPresets();
    showMcToast(`📂 Memory Card Loaded (${importedPresets} presets, ${importedSaves} saves)`);
    return { ok: true, game: targetGame, countPresets: importedPresets, countSaves: importedSaves };
  };

  proto.promptImport = function(expectedGameId = null) {
    const targetGame = this.resolveGameId(expectedGameId);
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.nammu,.txt,.json';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) { resolve({ ok: false, canceled: true }); return; }
        try {
          const text = await file.text();
          resolve(this.importMemoryCardText(text, targetGame));
        } catch (err) {
          showMcToast(`⚠️ Memory Card Error: ${err.message}`);
          global.AudioSynth?.playCancel?.();
          resolve({ ok: false, error: err.message });
        }
      };
      input.click();
    });
  };

  // ── AUTOMATIC PUZZLE LIFECYCLE HOOKS ──────────────────────────────────────
  proto.hookPuzzleLifecycle = function() {
    const settings = global.GameSettingsCanvas;
    if (settings) this.applyPresetsToMenu(settings);
    if (this._puzzleHooked) return;
    this._puzzleHooked = true;

    const self = this;
    const schedulePresetSave = () => {
      clearTimeout(self._presetSaveTimer);
      self._presetSaveTimer = setTimeout(() => self.savePresetsFromMenu(), 120);
    };

    if (settings) {
      ['launchMatch', 'popColumn', 'confirmPresetEdit'].forEach((fnName) => {
        if (typeof settings[fnName] === 'function') {
          const orig = settings[fnName].bind(settings);
          settings[fnName] = (...args) => {
            const res = orig(...args);
            schedulePresetSave();
            return res;
          };
        }
      });
    }

    if (global.TurnManager && typeof global.TurnManager.completeRoundAdvancement === 'function') {
      const origAdvance = global.TurnManager.completeRoundAdvancement.bind(global.TurnManager);
      global.TurnManager.completeRoundAdvancement = (...args) => {
        const res = origAdvance(...args);
        if (global.GameState?.matchStarted && !global.GameState?.gameOver) {
          self.saveActivePuzzleMatch();
        }
        return res;
      };
    }
  };

  const instance = new MCM();
  global.MemoryCardManager = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Memory_Card_Manager', instance);
})(typeof window !== 'undefined' ? window : this);
