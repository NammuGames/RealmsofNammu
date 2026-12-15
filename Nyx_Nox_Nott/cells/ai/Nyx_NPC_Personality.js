/**
 * @fileoverview Nyx_Nox_Nott/cells/Nyx_NPC_Personality.js - Advanced NPC Traits & Grudge Engine
 * @description Manages the Advanced NPC configuration schema, -6..0..+6..Random cycle wheels,
 * Random ON/OFF snapshot/restore, match-start rolling, serializable Grudge Memory, and
 * personality motive multipliers layered safely on top of Set_42 (Stepped_T2).
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const ADVANCED_LEVEL = 7;
  const LEVEL_WHEEL = Object.freeze([1, 2, 3, 4, 5, 6, 'random']);
  const TRAIT_WHEEL = Object.freeze([-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 'random']);
  const PRIMARY_AXES = [[1, -1], [1, 0], [0, 1]];
  const ALL_AXES = [[1, -1], [1, 0], [0, 1], [1, 1], [2, -1], [-1, 2]];

  // Ordered card definitions (last entry is the swappable game-specific slot)
  const TRAIT_DEFS = Object.freeze([
    { key: 'aggression', neg: 'Defensive', pos: 'Aggressive', gameSpecific: false },
    { key: 'vengeful',   neg: 'Timid',     pos: 'Vengeful',   gameSpecific: false },
    { key: 'lurker',     neg: 'Lurker',    pos: 'Enforcer',   gameSpecific: false },
    { key: 'builder',    neg: 'Builder',   pos: 'Hunter',     gameSpecific: true  }
  ]);

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function sanitizeLevelVal(v) {
    if (v === 'random') return 'random';
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? clamp(n, 1, 6) : 4;
  }

  function sanitizeTraitVal(v) {
    if (v === 'random') return 'random';
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? clamp(n, -6, 6) : 0;
  }

  function createDefaultConfig() {
    return {
      randomAll: false,
      level: 4,
      aggression: 0,
      vengeful: 0,
      lurker: 0,
      builder: 0,
      _saved: null
    };
  }

  function ensureConfig(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const cfg = {
      randomAll: !!src.randomAll,
      level: sanitizeLevelVal(src.level ?? 4),
      aggression: sanitizeTraitVal(src.aggression ?? 0),
      vengeful: sanitizeTraitVal(src.vengeful ?? 0),
      lurker: sanitizeTraitVal(src.lurker ?? 0),
      builder: sanitizeTraitVal(src.builder ?? 0),
      _saved: null
    };
    if (src._saved && typeof src._saved === 'object') {
      cfg._saved = {
        level: sanitizeLevelVal(src._saved.level ?? 4),
        aggression: sanitizeTraitVal(src._saved.aggression ?? 0),
        vengeful: sanitizeTraitVal(src._saved.vengeful ?? 0),
        lurker: sanitizeTraitVal(src._saved.lurker ?? 0),
        builder: sanitizeTraitVal(src._saved.builder ?? 0)
      };
    }
    return cfg;
  }

  function cycleInWheel(wheel, current, delta) {
    const idx = wheel.indexOf(current);
    const start = idx >= 0 ? idx : 0;
    const step = delta >= 0 ? 1 : -1;
    return wheel[(start + step + wheel.length) % wheel.length];
  }

  function stepLevel(cfg, delta) {
    if (!cfg) return 4;
    if (cfg.randomAll) { cfg.randomAll = false; cfg._saved = null; }
    cfg.level = cycleInWheel(LEVEL_WHEEL, sanitizeLevelVal(cfg.level), delta);
    return cfg.level;
  }

  function stepTrait(cfg, key, delta) {
    if (!cfg || !key) return 0;
    if (cfg.randomAll) { cfg.randomAll = false; cfg._saved = null; }
    cfg[key] = cycleInWheel(TRAIT_WHEEL, sanitizeTraitVal(cfg[key]), delta);
    return cfg[key];
  }

  function toggleRandomAll(cfg) {
    if (!cfg) return false;
    if (!cfg.randomAll) {
      cfg._saved = {
        level: sanitizeLevelVal(cfg.level),
        aggression: sanitizeTraitVal(cfg.aggression),
        vengeful: sanitizeTraitVal(cfg.vengeful),
        lurker: sanitizeTraitVal(cfg.lurker),
        builder: sanitizeTraitVal(cfg.builder)
      };
      cfg.randomAll = true;
      cfg.level = 'random';
      for (let i = 0; i < TRAIT_DEFS.length; i++) cfg[TRAIT_DEFS[i].key] = 'random';
    } else {
      const prev = cfg._saved || createDefaultConfig();
      cfg.randomAll = false;
      cfg.level = sanitizeLevelVal(prev.level);
      for (let i = 0; i < TRAIT_DEFS.length; i++) {
        const k = TRAIT_DEFS[i].key;
        cfg[k] = sanitizeTraitVal(prev[k]);
      }
      cfg._saved = null;
    }
    return cfg.randomAll;
  }

  function getResolvedDisplayConfig(slot, resolvedPlayer) {
    if (resolvedPlayer && (resolvedPlayer.isAdvanced || resolvedPlayer.npcTraits)) {
      const tr = resolvedPlayer.npcTraits || {};
      return {
        randomAll: false,
        level: sanitizeLevelVal(resolvedPlayer.level ?? 4),
        aggression: sanitizeTraitVal(tr.aggression ?? 0),
        vengeful: sanitizeTraitVal(tr.vengeful ?? 0),
        lurker: sanitizeTraitVal(tr.lurker ?? 0),
        builder: sanitizeTraitVal(tr.builder ?? 0),
        _saved: null
      };
    }
    return ensureConfig(slot?.npcConfig);
  }

  function formatRightSubLabel(slot, resolvedPlayer = null) {
    if (!slot || !slot.active) return 'Empty';
    const lv = slot.level || 0;
    if (lv === 0) return 'Human';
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

  function formatTraitLabel(def, val) {
    const v = sanitizeTraitVal(val);
    if (v === 'random') return 'Random';
    if (v === 0) return 'Neutral 0';
    return v < 0 ? `${def.neg} ${v}` : `${def.pos} +${v}`;
  }

  function resolveForMatch(rawCfg) {
    const c = ensureConfig(rawCfg);
    const level = c.level === 'random' ? (1 + Math.floor(Math.random() * 6)) : c.level;
    const traits = {};
    for (let i = 0; i < TRAIT_DEFS.length; i++) {
      const k = TRAIT_DEFS[i].key;
      traits[k] = c[k] === 'random' ? (Math.floor(Math.random() * 13) - 6) : c[k];
    }
    return { level, traits };
  }

  // ── GRUDGE MEMORY (SERIALIZABLE FOR UNDO & SAVE/LOAD) ─────────────────────
  function cloneGrudge(grudge) {
    const out = {};
    if (!grudge || typeof grudge !== 'object') return out;
    const victims = Object.keys(grudge);
    for (let i = 0; i < victims.length; i++) {
      const vk = victims[i], row = grudge[vk];
      if (row && typeof row === 'object') out[vk] = Object.assign({}, row);
    }
    return out;
  }

  function _addGrudge(grudge, victimId, attackerId, amount) {
    if (!victimId || !attackerId || victimId === attackerId || amount <= 0) return;
    if (!grudge[victimId]) grudge[victimId] = {};
    const next = Math.min(12.0, (grudge[victimId][attackerId] || 0) + amount);
    grudge[victimId][attackerId] = Math.round(next * 100) / 100;
  }

  function recordMoveEvents(state, actor, capturedInfo, q, r) {
    if (!state || !actor) return;
    if (!state.grudge || typeof state.grudge !== 'object') state.grudge = {};
    const grudge = state.grudge;

    // 1. Mild passive decay on the acting player's own grudges each turn
    const ownRow = grudge[actor.id];
    if (ownRow) {
      const keys = Object.keys(ownRow);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i], decayed = ownRow[k] * 0.90;
        if (decayed < 0.15) delete ownRow[k];
        else ownRow[k] = Math.round(decayed * 100) / 100;
      }
    }

    // 2. Capture grudge: +1.0 per captured stone (+2.0 per flanked pair)
    if (Array.isArray(capturedInfo)) {
      for (let i = 0; i < capturedInfo.length; i++) {
        const ct = capturedInfo[i];
        if (ct && ct.owner && ct.owner !== actor.id) _addGrudge(grudge, ct.owner, actor.id, 1.0);
      }
    }

    // 3. Threat-break grudge: +1.0 if actor blocked an opponent's contiguous (W-2)+ run
    const board = state.board;
    if (!board || q === undefined || r === undefined) return;
    const axes = (state.diagonals !== false) ? ALL_AXES : PRIMARY_AXES;
    const minRun = Math.max(2, (state.winLength || 5) - 2);
    const brokenOpps = new Set();

    for (let a = 0; a < axes.length; a++) {
      const [dq, dr] = axes[a];
      const f1 = board.get(`${q + dq},${r + dr}`), b1 = board.get(`${q - dq},${r - dr}`);
      const checkSide = (startTile, dir) => {
        if (!startTile || !startTile.owner || startTile.owner === actor.id) return { owner: null, len: 0 };
        const opp = startTile.owner;
        let len = 1, cq = q + dq * dir * 2, cr = r + dr * dir * 2;
        while (len < 12) {
          const t = board.get(`${cq},${cr}`);
          if (!t || t.owner !== opp) break;
          len++; cq += dq * dir; cr += dr * dir;
        }
        return { owner: opp, len };
      };
      const fwd = checkSide(f1, 1), bwd = checkSide(b1, -1);
      if (fwd.owner && fwd.owner === bwd.owner) {
        if (fwd.len + bwd.len >= minRun) brokenOpps.add(fwd.owner);
      } else {
        if (fwd.owner && fwd.len >= minRun) brokenOpps.add(fwd.owner);
        if (bwd.owner && bwd.len >= minRun) brokenOpps.add(bwd.owner);
      }
    }
    brokenOpps.forEach(oppId => _addGrudge(grudge, oppId, actor.id, 1.0));
  }

  // ── PERSONALITY MULTIPLIER ENGINE (SAFE ON TOP OF SET_42) ─────────────────
  function getEffectiveProfile(baseProfile, actorObj, state, n, capturesArr, capTarget) {
    if (!baseProfile || !actorObj || !actorObj.npcTraits) {
      return { profile: baseProfile, targetMod: null };
    }

    const t = actorObj.npcTraits;
    const ag = clamp((Number(t.aggression) || 0) / 6, -1, 1);
    const ve = clamp((Number(t.vengeful) || 0) / 6, -1, 1);
    const lu = clamp((Number(t.lurker) || 0) / 6, -1, 1);
    const bu = clamp((Number(t.builder) || 0) / 6, -1, 1);

    if (ag === 0 && ve === 0 && lu === 0 && bu === 0) {
      return { profile: baseProfile, targetMod: null };
    }

    let mOA = 1, mOC = 1, mDA = 1, mDC = 1, mR = 1, mP = 1;
    let mT = 1, mT2 = 1, mMP = 1, mFork = 1, mGap = 1, mRW = 1;

    // 1. Defensive (-) / Aggressive (+)
    if (ag > 0) {
      mOA *= 1 + 0.48 * ag; mOC *= 1 + 0.48 * ag; mFork *= 1 + 0.30 * ag;
      mDA *= 1 - 0.30 * ag; mDC *= 1 - 0.30 * ag; mR *= 1 - 0.36 * ag; mRW *= 1 - 0.24 * ag;
    } else if (ag < 0) {
      const d = -ag;
      mDA *= 1 + 0.48 * d; mDC *= 1 + 0.48 * d; mR *= 1 + 0.36 * d; mRW *= 1 + 0.24 * d;
      mOA *= 1 - 0.28 * d; mOC *= 1 - 0.28 * d;
    }

    // 2. Lurker (-) / Enforcer (+)
    if (lu < 0) {
      const l = -lu;
      let maxCapRatio = 0;
      const denom = Math.max(1, capTarget || 5);
      if (capturesArr) {
        for (let s = 1; s <= n; s++) maxCapRatio = Math.max(maxCapRatio, (capturesArr[s] || 0) / denom);
      }
      const turnRatio = (state?.turnNumber || 1) / Math.max(12, n * 9);
      const progress = Math.max(maxCapRatio, turnRatio);
      if (progress < 0.60) {
        mT *= 1 - 0.45 * l; mT2 *= 1 - 0.45 * l; mP *= 1 + 0.25 * l; mR *= 1 + 0.20 * l;
      } else {
        mOA *= 1 + 0.25 * l; mOC *= 1 + 0.25 * l; mT *= 1 + 0.35 * l;
      }
    } else if (lu > 0) {
      mT *= 1 + 0.50 * lu; mT2 *= 1 + 0.35 * lu;
      mDA *= 1 + 0.20 * lu; mDC *= 1 + 0.20 * lu; mMP *= 1 + 0.25 * lu;
    }

    // 3. Builder (-) / Hunter (+) [Game-Specific Nyx Slot]
    if (bu < 0) {
      const b = -bu;
      mOA *= 1 + 0.48 * b; mFork *= 1 + 0.40 * b; mGap *= 1 + 0.35 * b;
      mOC *= 1 - 0.45 * b; mDC *= 1 - 0.15 * b;
    } else if (bu > 0) {
      mOC *= 1 + 0.54 * bu; mDC *= 1 + 0.30 * bu;
      mOA *= 1 - 0.32 * bu; mFork *= 1 - 0.25 * bu;
    }

    // 4. Timid (-) / Vengeful (+) + Grudge Target Modifiers
    let targetMod = null;
    if (ve < 0) {
      const tm = -ve;
      mDC *= 1 + 0.25 * tm; mR *= 1 + 0.18 * tm;
    }
    const myGrudge = state?.grudge?.[actorObj.id];
    if (ve !== 0 && myGrudge && Array.isArray(state?.players)) {
      targetMod = [1, 1, 1, 1, 1, 1, 1];
      let hasMod = false;
      for (let s = 1; s <= n; s++) {
        const pl = state.players[s - 1];
        if (!pl || pl.id === actorObj.id) continue;
        const g = Math.min(1.0, (myGrudge[pl.id] || 0) / 4.0);
        if (g <= 0) continue;
        targetMod[s] = ve > 0 ? (1 + 0.65 * ve * g) : (1 - 0.40 * (-ve) * g);
        hasMod = true;
      }
      if (!hasMod) targetMod = null;
    }

    // Apply safety clamp [0.35x, 2.20x] so stacked extremes stay competitive
    const C = (v) => clamp(v, 0.35, 2.20);
    const baseT = (baseProfile.T === 0 && lu > 0) ? (0.30 * lu) : baseProfile.T;
    const profile = {
      level: baseProfile.level,
      OA: baseProfile.OA * C(mOA),
      OC: baseProfile.OC * C(mOC),
      DA: baseProfile.DA * C(mDA),
      DC: baseProfile.DC * C(mDC),
      R: baseProfile.R * C(mR),
      P: baseProfile.P * C(mP),
      T: baseT * C(mT),
      T2: baseProfile.T2 * C(mT2),
      MP: baseProfile.MP * C(mMP),
      Fork: baseProfile.Fork * C(mFork),
      Gap: baseProfile.Gap * C(mGap),
      depth: baseProfile.depth,
      topK: baseProfile.topK,
      pool: baseProfile.pool,
      noise: baseProfile.noise,
      blkM: baseProfile.blkM,
      capM: baseProfile.capM,
      rw: baseProfile.rw * clamp(mRW, 0.65, 1.35)
    };

    return { profile, targetMod };
  }

  const api = {
    ADVANCED_LEVEL,
    LEVEL_WHEEL,
    TRAIT_WHEEL,
    TRAIT_DEFS,
    createDefaultConfig,
    ensureConfig,
    stepLevel,
    stepTrait,
    toggleRandomAll,
    getResolvedDisplayConfig,
    formatRightSubLabel,
    formatLevelLabel,
    formatTraitLabel,
    resolveForMatch,
    cloneGrudge,
    recordMoveEvents,
    getEffectiveProfile
  };

  global.NyxNPCPersonality = api;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_NPC_Personality', api);
})(typeof window !== 'undefined' ? window : this);
