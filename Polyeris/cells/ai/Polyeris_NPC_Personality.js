/**
 * @fileoverview Polyeris/cells/Polyeris_NPC_Personality.js - Advanced NPC Personalities & Scaling
 * @description Manages the Advanced NPC configuration schema for Polyeris:
 *   - Top Level half-stepper wheel: 1..6 <-> 'random' (default 4)
 *   - 7 mutually exclusive ON/OFF personality cards: Random, Phalanx, Blitz, Swarm, Assassin, Economist, Ironclad
 *   - Default all-OFF (personality: null) = pure Era 4 Grand Champion Set_87 base AI
 *   - Match-start random resolution (level + personality rolled once per match)
 *   - Safe Level 1-6 profile scaling preserving each level's depth, topK, pool, noise, seeDepth, deltaK & guardrails
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const ADVANCED_LEVEL = 7;
  const LEVEL_WHEEL = Object.freeze([1, 2, 3, 4, 5, 6, 'random']);

  // Ordered ON/OFF personality cards displayed below the Level half-stepper
  const PERSONALITY_DEFS = Object.freeze([
    { key: 'random',    label: 'Random',    isRandom: true  },
    { key: 'phalanx',   label: 'Phalanx',   isRandom: false },
    { key: 'blitz',     label: 'Blitz',     isRandom: false },
    { key: 'swarm',     label: 'Swarm',     isRandom: false },
    { key: 'assassin',  label: 'Assassin',  isRandom: false },
    { key: 'economist', label: 'Economist', isRandom: false },
    { key: 'ironclad',  label: 'Ironclad',  isRandom: false }
  ]);

  const PLAYABLE_KEYS = Object.freeze(
    PERSONALITY_DEFS.filter(d => !d.isRandom).map(d => d.key)
  );
  const VALID_KEYS = new Set(PERSONALITY_DEFS.map(d => d.key));

  // Relative style multipliers & level-scaled signature floors layered cleanly on Set_87 (L1-L6)
  const ARCHETYPE_MODS = Object.freeze({
    phalanx: {
      mult:  { PR: 1.22, D: 1.18, R: 1.14, SWM: 1.22, PHX: 1.45, TRD: 1.25, BLZ: 0.55, HNT: 0.72, rw: 1.12 },
      floor: { PHX: 1.30, SWM: 0.60 }
    },
    blitz: {
      mult:  { OC: 1.16, CK: 1.14, P2: 1.14, DEV: 1.22, BLZ: 1.55, D: 0.78, R: 0.86, PHX: 0.55, TRD: 0.65, rw: 0.86 },
      floor: { BLZ: 1.35, DEV: 0.45 }
    },
    swarm: {
      mult:  { SWM: 1.48, P2: 1.16, DEV: 1.18, PR: 1.10, D: 1.08, PHX: 0.68, BLZ: 0.78, rw: 1.04 },
      floor: { SWM: 1.35, DEV: 0.40 }
    },
    assassin: {
      mult:  { HNT: 1.48, CK: 1.26, T: 1.25, OC: 1.10, KM: 1.08, PHX: 0.65, TRD: 0.65, rw: 0.94 },
      floor: { HNT: 1.35, T: 0.45 }
    },
    economist: {
      mult:  { EMP: 1.85, RC: 1.28, KM: 1.22, SEE: 1.12, D: 1.08, R: 1.06, BLZ: 0.65, HNT: 0.78, rw: 1.12 },
      floor: { EMP: 1.25 }
    },
    ironclad: {
      mult:  { TRD: 2.10, D: 1.28, R: 1.22, SEE: 1.16, PHX: 1.12, SWM: 1.10, OC: 0.94, BLZ: 0.45, HNT: 0.68, rw: 1.14 },
      floor: { TRD: 1.10, PHX: 0.75 }
    }
  });

  const SCALABLE_GENES = Object.freeze([
    'OC', 'SEE', 'CK', 'R', 'D', 'PR', 'RC', 'KM', 'T', 'MP', 'P2',
    'DEV', 'SWM', 'PHX', 'HNT', 'BLZ', 'EMP', 'TRD'
  ]);

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function sanitizeLevelVal(v) {
    if (v === 'random') return 'random';
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? clamp(n, 1, 6) : 4;
  }

  function sanitizePersonalityKey(k) {
    if (typeof k !== 'string') return null;
    const clean = k.trim().toLowerCase();
    return VALID_KEYS.has(clean) ? clean : null;
  }

  function createDefaultConfig() {
    return {
      level: 4,
      personality: null // All OFF by default -> standard Set_87
    };
  }

  function ensureConfig(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    return {
      level: sanitizeLevelVal(src.level ?? 4),
      personality: sanitizePersonalityKey(src.personality ?? null)
    };
  }

  function stepLevel(cfg, delta) {
    if (!cfg) return 4;
    const cur = sanitizeLevelVal(cfg.level);
    const idx = LEVEL_WHEEL.indexOf(cur);
    const start = idx >= 0 ? idx : 3;
    const step = delta >= 0 ? 1 : -1;
    cfg.level = LEVEL_WHEEL[(start + step + LEVEL_WHEEL.length) % LEVEL_WHEEL.length];
    return cfg.level;
  }

  // Exclusive ON/OFF toggle: clicking an OFF card turns it ON (turning all others OFF);
  // clicking the currently-ON card turns it OFF (returning to all-OFF Standard).
  function togglePersonality(cfg, key) {
    if (!cfg) return null;
    const clean = sanitizePersonalityKey(key);
    if (!clean) return cfg.personality;
    cfg.personality = (cfg.personality === clean) ? null : clean;
    return cfg.personality;
  }

  function getResolvedDisplayConfig(slot, resolvedPlayer = null) {
    if (resolvedPlayer && (resolvedPlayer.isAdvanced || resolvedPlayer.npcPersonality !== undefined)) {
      return {
        level: sanitizeLevelVal(resolvedPlayer.npcLevel ?? 4),
        personality: sanitizePersonalityKey(resolvedPlayer.npcPersonality ?? null)
      };
    }
    return ensureConfig(slot?.npcConfig);
  }

  function formatRightSubLabel(slot, resolvedPlayer = null) {
    if (!slot || !slot.active) return 'Empty';
    if (!slot.isNpc) return 'Human';
    const lv = slot.npcLevel || 1;
    if (lv === ADVANCED_LEVEL) {
      const c = resolvedPlayer ? getResolvedDisplayConfig(slot, resolvedPlayer) : ensureConfig(slot.npcConfig);
      return c.level === 'random' ? 'Advanced R' : `Advanced ${c.level}`;
    }
    return `Level ${lv}`;
  }

  function formatLevelLabel(val) {
    const v = sanitizeLevelVal(val);
    return v === 'random' ? 'Level Random' : `Level ${v}`;
  }

  function resolveForMatch(rawCfg) {
    const c = ensureConfig(rawCfg);
    const level = c.level === 'random' ? (1 + Math.floor(Math.random() * 6)) : c.level;
    let personality = c.personality;
    if (personality === 'random') {
      personality = PLAYABLE_KEYS[Math.floor(Math.random() * PLAYABLE_KEYS.length)];
    }
    return { level, personality };
  }

  // Returns an effective Set_87 profile scaled for (level 1..6, personalityKey), or null for Standard
  function getEffectiveProfile(level, personalityKey) {
    const clean = sanitizePersonalityKey(personalityKey);
    if (!clean || clean === 'random') return null;
    const mod = ARCHETYPE_MODS[clean];
    const profiles = global.PolyerisNPCAltGenes?.LEVEL_PROFILES || global.POLYERIS_NPC_PROFILES;
    if (!mod || !Array.isArray(profiles) || !profiles.length) return null;

    const lv = clamp(Math.round(Number(level) || 3), 1, 6);
    const base = profiles[lv - 1];
    if (!base) return null;

    const lvRatio = lv / 6;
    const mult = mod.mult || {};
    const floor = mod.floor || {};
    const out = Object.assign({}, base);

    for (let i = 0; i < SCALABLE_GENES.length; i++) {
      const g = SCALABLE_GENES[i];
      let val = Number(base[g]) || 0;
      if (mult[g] !== undefined) val *= mult[g];
      if (floor[g] !== undefined) {
        const minV = floor[g] * lvRatio;
        if (val < minV) val = minV;
      }
      out[g] = Math.round(clamp(val, 0, 3.2) * 1000) / 1000;
    }

    if (mult.rw !== undefined) {
      out.rw = Math.round(clamp((Number(base.rw) || 0.50) * mult.rw, 0.35, 0.70) * 1000) / 1000;
    }

    // Preserve exact level search/depth/noise/seeDepth/deltaK guardrails
    out.level = base.level;
    out.depth = base.depth;
    out.topK = base.topK;
    out.pool = base.pool;
    out.noise = base.noise;
    out.seeDepth = base.seeDepth;
    out.deltaK = base.deltaK;

    return out;
  }

  const api = {
    ADVANCED_LEVEL,
    LEVEL_WHEEL,
    PERSONALITY_DEFS,
    PLAYABLE_KEYS,
    createDefaultConfig,
    ensureConfig,
    stepLevel,
    togglePersonality,
    getResolvedDisplayConfig,
    formatRightSubLabel,
    formatLevelLabel,
    resolveForMatch,
    getEffectiveProfile
  };

  global.PolyerisNPCPersonality = api;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_NPC_Personality', api);
})(typeof window !== 'undefined' ? window : this);
