/**
 * @fileoverview cells/net_save/Memory_Card_Core.js - Profile, Presets & Dirty-Flag Cache
 * @description Manages unified same-origin localStorage keys, Saved/Unsaved dirty state tracking,
 * shorthand preset compression, globally unique match ### tag allocation, and preset persistence.
 */

(function(global) {
  'use strict';

  const KEYS = {
    PROFILE: 'nammu_mc_v1_profile',
    PRESETS: 'nammu_mc_v1_sigilverse_presets',
    SAVES: 'nammu_mc_v1_sigilverse_saves',
    DIRTY: 'nammu_mc_v1_sigilverse_dirty',
    SELECTED_MATCH: 'nammu_mc_v1_sigilverse_selected_match'
  };
  const LEGACY_KEYS = {
    PRESETS: 'nammu_mc_v1_puzzle_presets',
    SAVES: 'nammu_mc_v1_saves',
    DIRTY: 'nammu_mc_v1_dirty',
    SELECTED_MATCH: 'nammu_mc_v1_puzzle_selected_match'
  };
  let _legacyMigrated = false;
  function ensureLegacyMigration() {
    if (_legacyMigrated) return;
    _legacyMigrated = true;
    try {
      ['PRESETS', 'SAVES', 'DIRTY', 'SELECTED_MATCH'].forEach((k) => {
        if (localStorage.getItem(KEYS[k]) === null) {
          const oldVal = localStorage.getItem(LEGACY_KEYS[k]);
          if (oldVal !== null) localStorage.setItem(KEYS[k], oldVal);
        }
      });
    } catch {}
  }
  const MAX_SAVES = 48;
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const VALID_MATCH_TYPES = new Set(['Draft', 'Local', 'Host', 'Guest', 'Done']);

  function safeParse(raw, fallback) {
    try { return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function formatTagNumber(num) {
    const n = Math.max(1, Math.min(999, Number(num) || 1));
    return String(n).padStart(3, '0');
  }

  function normalizeGameId(gameId, fallback = 'sigilverse') {
    const g = String(gameId || '').trim().toLowerCase();
    if (g === 'puzzle') return 'sigilverse';
    return g || fallback;
  }

  function getKeysForGame(gameId) {
    const g = normalizeGameId(gameId);
    if (g === 'sigilverse') { ensureLegacyMigration(); return KEYS; }
    return {
      PROFILE: KEYS.PROFILE,
      PRESETS: `nammu_mc_v1_${g}_presets`,
      SAVES: `nammu_mc_v1_${g}_saves`,
      DIRTY: `nammu_mc_v1_${g}_dirty`,
      SELECTED_MATCH: `nammu_mc_v1_${g}_selected_match`
    };
  }

  function inferMatchType(entry) {
    if (!entry || typeof entry !== 'object') return 'Local';
    if (VALID_MATCH_TYPES.has(entry.matchType)) return entry.matchType;
    if (entry.isDraft || entry.matchStarted === false) return 'Draft';
    if (entry.lobbyMode === 'Online') {
      return entry.roleBadge === 'Host' ? 'Host' : 'Guest';
    }
    return 'Local';
  }

  function makeCode(len = 4) {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    return out;
  }

  function shortenVectorItem(it) {
    return {
      id: it.id, n: it.name, tg: it.tagNumber || '001',
      ts: it.turnStart, ti: it.turnInterval, te: it.turnEnd,
      sc: it.spawnCount ?? 1, ch: it.chance, dp: it.dupInterval ?? 0,
      eom: it.isEndOfMatch ? 1 : 0
    };
  }

  function expandVectorItem(s) {
    return {
      id: s.id || `vec_${Date.now()}`, name: s.n || 'Vector', tagNumber: s.tg || '001',
      turnStart: s.ts ?? 1, turnInterval: s.ti ?? 1, turnEnd: s.te ?? 24,
      spawnCount: s.sc ?? 1, chance: s.ch ?? 0, dupInterval: s.dp ?? 0,
      isEndOfMatch: !!s.eom
    };
  }

  function shortenPreset(p) {
    const m = p.match || {};
    const lk = p.luck || {};
    const bl = p.blight || {};
    return {
      id: p.id, n: p.name, tg: p.tagNumber || '001',
      m: {
        mc: m.materialComposition || 'Random', lc: m.luckComposition || 'Random',
        ss: m.startingSpells ?? 0, r: m.rounds ?? 144, br: m.boardRadius ?? 6, ie: m.isEndless ? 1 : 0
      },
      lk: {
        ap: lk.activePlayfieldIndex || 0, am: lk.activeMaterialIndex || 0,
        pf: (lk.playfieldItems || []).map(shortenVectorItem),
        mt: (lk.materialItems || []).map(shortenVectorItem)
      },
      bl: {
        ap: bl.activePlayfieldIndex || 0, am: bl.activeMaterialIndex || 0,
        pf: (bl.playfieldItems || []).map(shortenVectorItem),
        mt: (bl.materialItems || []).map(shortenVectorItem)
      }
    };
  }

  function expandPreset(s) {
    const m = s.m || {};
    const lk = s.lk || {};
    const bl = s.bl || {};
    return {
      id: s.id || `preset_${Date.now()}`,
      name: s.n || 'Custom Preset',
      tagNumber: s.tg || '004',
      isDefault: false,
      match: {
        materialComposition: m.mc || 'Random', luckComposition: m.lc || 'Random',
        startingSpells: m.ss ?? 0, rounds: m.r ?? 144, boardRadius: m.br ?? 6, isEndless: !!m.ie
      },
      luck: {
        activePlayfieldIndex: lk.ap || 0, activeMaterialIndex: lk.am || 0,
        playfieldItems: (lk.pf || []).map(expandVectorItem),
        materialItems: (lk.mt || []).map(expandVectorItem)
      },
      blight: {
        activePlayfieldIndex: bl.ap || 0, activeMaterialIndex: bl.am || 0,
        playfieldItems: (bl.pf || []).map(expandVectorItem),
        materialItems: (bl.mt || []).map(expandVectorItem)
      }
    };
  }

  class MemoryCardManagerClass {
    constructor() {
      this._puzzleHooked = false;
      this._presetSaveTimer = null;
      this.activeMatchId = null;
      this.activeMatchIds = {};
      this.onDirtyChange = null;
    }

    init() {
      return true;
    }

    resolveGameId(gameId = null) {
      return normalizeGameId(gameId || global.HubGameLoader?.activeGameId || 'sigilverse');
    }

    getStorageKeys(gameId = null) {
      return getKeysForGame(this.resolveGameId(gameId));
    }

    getActiveMatchId(gameId = null) {
      const g = this.resolveGameId(gameId);
      if (g === 'sigilverse') return this.activeMatchIds.sigilverse || this.activeMatchId || null;
      return this.activeMatchIds[g] || null;
    }

    setActiveMatchId(id, gameId = null) {
      const g = this.resolveGameId(gameId);
      this.activeMatchIds[g] = id || null;
      if (g === 'sigilverse') this.activeMatchId = id || null;
      return this.activeMatchIds[g];
    }

    getSelectedMatchId(gameId = null) {
      const g = this.resolveGameId(gameId);
      const keys = getKeysForGame(g);
      try {
        const id = localStorage.getItem(keys.SELECTED_MATCH) || '';
        if (!id) return null;
        if (typeof this.getSaveById === 'function' && !this.getSaveById(id, g)) {
          localStorage.removeItem(keys.SELECTED_MATCH);
          return null;
        }
        return id;
      } catch {
        return null;
      }
    }

    setSelectedMatchId(id, gameId = null) {
      const g = this.resolveGameId(gameId);
      const keys = getKeysForGame(g);
      try {
        if (id) localStorage.setItem(keys.SELECTED_MATCH, String(id));
        else localStorage.removeItem(keys.SELECTED_MATCH);
      } catch {}
      return id || null;
    }

    // ── SAVED / UNSAVED DIRTY STATE TRACKING (PER-GAME) ─────────────────────
    isSaved(gameId = null) {
      const keys = this.getStorageKeys(gameId);
      return localStorage.getItem(keys.DIRTY) !== '1';
    }

    getSavedStatusLabel(gameId = null) {
      return this.isSaved(gameId) ? 'Saved' : 'Unsaved';
    }

    markUnsaved(gameId = null) {
      const g = this.resolveGameId(gameId);
      localStorage.setItem(getKeysForGame(g).DIRTY, '1');
      this._notifyDirtyState(g);
    }

    markSaved(gameId = null) {
      const g = this.resolveGameId(gameId);
      localStorage.setItem(getKeysForGame(g).DIRTY, '0');
      this._notifyDirtyState(g);
    }

    _notifyDirtyState(gameId = null) {
      const g = this.resolveGameId(gameId);
      if (typeof this.onDirtyChange === 'function') this.onDirtyChange(this.isSaved(g), g);
      if (g === 'sigilverse') {
        const gsc = global.GameSettingsCanvas;
        const topTitle = gsc?.history?.length ? gsc.history[gsc.history.length - 1]?.title : '';
        if (gsc?.active && (gsc.history.length <= 1 || topTitle === 'Memory Card' || topTitle === 'Root')) {
          gsc.rebuildTopFrame?.();
        }
      } else if (g === 'polyeris') {
        const pm = global.PolyerisMenuAndHUD;
        const topTitle = pm?.getCurrentPageTitle?.() || '';
        if (pm?.active && (pm.history?.length <= 1 || topTitle === 'Memory Card' || topTitle === 'Game Menu')) {
          pm.buildScene?.();
        }
      } else if (g === 'nyx_nox_nott') {
        const nm = global.NyxMenuAndHUD;
        const topTitle = nm?.getCurrentPageTitle?.() || '';
        if (nm?.active && (nm.history?.length <= 1 || topTitle === 'Memory Card' || topTitle === 'Game Menu')) {
          nm.buildScene?.();
        }
      }
    }

    /** Generates a unique 4-char Room Code not yet used in this game's Saved Matches. */
    generateUniqueRoomCode(gameId = null) {
      const saves = this.getSavesMap(gameId);
      const used = new Set(Object.values(saves).map(s => s?.roomCode).filter(Boolean));
      for (let i = 0; i < 64; i++) {
        const candidate = makeCode(4);
        if (!used.has(candidate)) return candidate;
      }
      return makeCode(6);
    }

    /** Allocates the lowest unused 3-digit tag ('001'..'999') within this game's matches & drafts. */
    allocateMatchTagNumber(savesMap = null, gameId = null) {
      const g = this.resolveGameId(gameId);
      const saves = savesMap || safeParse(localStorage.getItem(getKeysForGame(g).SAVES), {});
      const used = new Set();
      Object.values(saves).forEach((s) => {
        if (s && normalizeGameId(s.game || 'sigilverse') === g && typeof s.tagNumber === 'string' && /^\d{3}$/.test(s.tagNumber)) {
          used.add(s.tagNumber);
        }
      });
      for (let i = 1; i <= 999; i++) {
        const tag = formatTagNumber(i);
        if (!used.has(tag)) return tag;
      }
      return formatTagNumber(999);
    }

    /** Normalizes legacy/imported match entries scoped strictly to gameId. */
    normalizeSavesMap(rawMap = {}, persistIfChanged = true, gameId = null) {
      const g = this.resolveGameId(gameId);
      const keys = getKeysForGame(g);
      const src = rawMap && typeof rawMap === 'object' ? rawMap : {};
      const usedTags = new Set();
      let changed = false;

      // Drop foreign-game entries from this game's map and preserve valid unique tags oldest-first
      const entries = Object.values(src).filter(e => {
        if (!e || typeof e !== 'object' || !e.id) return false;
        const eg = normalizeGameId(e.game || 'sigilverse');
        if (eg !== g) { delete src[e.id]; changed = true; return false; }
        if (e.game !== g) { e.game = g; changed = true; }
        return true;
      });
      entries.sort((a, b) => (a.createdAt || a.updatedAt || 0) - (b.createdAt || b.updatedAt || 0));

      for (const e of entries) {
        const inferred = inferMatchType(e);
        if (e.matchType !== inferred) { e.matchType = inferred; changed = true; }
        const isDraft = inferred === 'Draft';
        if (e.isDraft !== isDraft) { e.isDraft = isDraft; changed = true; }
        const started = !isDraft;
        if (e.matchStarted !== started) { e.matchStarted = started; changed = true; }
        const displayName = e.matchName || e.name || (e.roomCode ? `Match ${e.roomCode}` : 'Unnamed Match');
        if (e.matchName !== displayName || e.name !== displayName) {
          e.matchName = displayName;
          e.name = displayName;
          changed = true;
        }
        if (typeof e.tagNumber === 'string' && /^\d{3}$/.test(e.tagNumber) && !usedTags.has(e.tagNumber)) {
          usedTags.add(e.tagNumber);
        } else {
          e.tagNumber = null;
          changed = true;
        }
      }

      for (const e of entries) {
        if (!e.tagNumber) {
          let chosen = '999';
          for (let i = 1; i <= 999; i++) {
            const cand = formatTagNumber(i);
            if (!usedTags.has(cand)) { chosen = cand; break; }
          }
          e.tagNumber = chosen;
          usedTags.add(chosen);
        }
      }

      if (changed && persistIfChanged) {
        try { localStorage.setItem(keys.SAVES, JSON.stringify(src)); } catch {}
      }
      return src;
    }

    // ── PROFILE & PRESETS CACHE ─────────────────────────────────────────────
    getProfile() {
      const prof = safeParse(localStorage.getItem(KEYS.PROFILE), { v: 1, name: 'Player 1', tag: '001', updatedAt: 0 });
      const dp = global.NetworkP2PManager?.getDevicePeerId?.();
      if (dp && !prof.devicePeerId) prof.devicePeerId = dp;
      return prof;
    }

    setProfile(updates = {}) {
      const next = Object.assign(this.getProfile(), updates, { v: 1, updatedAt: Date.now() });
      localStorage.setItem(KEYS.PROFILE, JSON.stringify(next));
      this.markUnsaved();
      return next;
    }

    savePresetsFromMenu(settings = global.GameSettingsCanvas, opts = {}) {
      const cfg = settings?.config;
      if (!cfg) return false;
      const presets = Array.isArray(cfg.presets) ? cfg.presets : [];
      const active = presets[cfg.activePresetIndex || 0];
      const payload = {
        v: 1,
        playerCount: cfg.playerCount || 1,
        activePresetId: active?.id || null,
        activePresetIndex: cfg.activePresetIndex || 0,
        customPresets: presets.filter(p => p && !p.isDefault).map(shortenPreset),
        updatedAt: Date.now()
      };
      const prevRaw = localStorage.getItem(KEYS.PRESETS);
      const prevComparable = safeParse(prevRaw, {});
      const prevCustomJson = JSON.stringify(prevComparable.customPresets || []);
      const nextCustomJson = JSON.stringify(payload.customPresets || []);
      localStorage.setItem(KEYS.PRESETS, JSON.stringify(payload));
      if (!opts.silent && prevRaw !== null && prevCustomJson !== nextCustomJson) {
        this.markUnsaved('sigilverse');
      }
      return true;
    }

    applyPresetsToMenu(settings = global.GameSettingsCanvas) {
      const cfg = settings?.config;
      if (!cfg) return false;
      const cached = safeParse(localStorage.getItem(KEYS.PRESETS), null);
      if (!cached) return false;

      if (cached.playerCount >= 1 && cached.playerCount <= 6) {
        cfg.playerCount = cached.playerCount;
      }

      const defaults = (cfg.presets || []).filter(p => p && p.isDefault);
      const custom = Array.isArray(cached.customPresets) ? cached.customPresets.map(expandPreset) : [];
      cfg.presets = [...defaults, ...custom];
      if (typeof settings.sortPresetList === 'function') {
        settings.sortPresetList(cfg.presets);
      }

      if (cached.activePresetId) {
        const idx = cfg.presets.findIndex(p => p.id === cached.activePresetId);
        if (idx !== -1) cfg.activePresetIndex = idx;
      } else if (typeof cached.activePresetIndex === 'number') {
        cfg.activePresetIndex = Math.max(0, Math.min(cfg.presets.length - 1, cached.activePresetIndex));
      }
      if (settings.active) settings.rebuildTopFrame?.();
      return true;
    }
  }

  MemoryCardManagerClass._helpers = { KEYS, MAX_SAVES, safeParse, deepClone, formatTagNumber, inferMatchType, normalizeGameId, getKeysForGame };
  global.MemoryCardManagerClass = MemoryCardManagerClass;
})(typeof window !== 'undefined' ? window : this);
