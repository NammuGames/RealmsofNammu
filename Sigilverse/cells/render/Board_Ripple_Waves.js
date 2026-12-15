/**
 * @fileoverview Sigilverse/cells/render/Board_Ripple_Waves.js - Enchantment Fades, Material Pulses & Staggered Wave Sequencer
 * @description Extends BoardRippleRendererClass.prototype with enchantment expiration fades, Burn despawn fades,
 *   dormant emblem fades, material spawn/pickup/placement pulses, and sequential/staggered wave runners.
 */

(function(global) {
  'use strict';
  const proto = global.BoardRippleRendererClass?.prototype;
  if (!proto) {
    console.error('[Board_Ripple_Waves] BoardRippleRendererClass is not defined. Ensure Board_Ripple_Core.js is loaded first.');
    return;
  }
  const H1_SEC = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
  const H3_SEC = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * H1_SEC);
  const H4_SEC = global.H_TIMING?.FOUR_BEATS_SEC ?? (4 * H1_SEC);

  /**
   * Simultaneous Enchantment Expiration:
   * Fades out enchanted tile bezels & overlays over 3 H-Beats (~908ms).
   * Halfway through (1.5 H-Beats ~454ms), expands a color-matched placement ripple from each expiring hex.
   * @param {Array<{q: number, r: number, color: string, type: string}>} expiringTiles
   * @param {Function} [onComplete]
   * @param {number} [durationSec] Defaults to 3 H-Beats (~0.908s)
   */
  proto.playEnchantmentExpiration = function(expiringTiles, onComplete, durationSec = H3_SEC) {
    if (!Array.isArray(expiringTiles) || expiringTiles.length === 0) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }

    const dur = durationSec, state = global.GameState;
    for (const t of expiringTiles) {
      this.activeTileAnims.set(`${t.q},${t.r}`, { scale: 1.0, alpha: 1.0, enchantmentAlpha: 1.0 });
    }
    const fadingPhaseKeys = new Set(expiringTiles.filter(t => {
      if (t.type !== 'phase') return false;
      const bt = state?.board?.get(`${t.q},${t.r}`);
      return !bt?.underneath?.color || bt.underneath.color !== bt.color;
    }).map(t => `${t.q},${t.r}`));
    const fadingIds = new Set();
    if (state?.board && Array.isArray(state.allCandidates)) {
      state.allCandidates.forEach(cand => {
        if (Array.isArray(cand.tiles) && cand.tiles.some(tk => !state.board.get(tk)?.color || fadingPhaseKeys.has(tk))) {
          fadingIds.add(cand.id);
        }
      });
    }
    this.fadingExpiringSigilIds = fadingIds.size > 0 ? fadingIds : null;
    this.fadingExpiringProgress = 1.0;

    let rippleFired = false;
    this.activeRipples.push({
      type: 'expiration',
      coords: expiringTiles.map(t => ({ q: t.q, r: t.r })),
      color: '#ffffff',
      elapsed: 0,
      duration: dur,
      maxRadius: 0,
      thickness: 0,
      bands: 0,
      alpha0: 0,
      onTick: (t) => {
        const a = Math.max(0.0, 1.0 - t);
        this.fadingExpiringProgress = a;
        for (const tile of expiringTiles) {
          this.activeTileAnims.set(`${tile.q},${tile.r}`, { scale: tile.type === 'phase' ? a : 1.0, alpha: 1.0, enchantmentAlpha: a });
        }
        if (!rippleFired && t >= 0.50) {
          rippleFired = true;
          for (const tile of expiringTiles) {
            this.triggerPlacementRipple([{ q: tile.q, r: tile.r }], tile.color || tile.type, { profile: tile.type, bands: 1 });
          }
          global.AudioSynth?.playEnchantmentExpiration?.(expiringTiles.map(tile => tile.type));
        }
      },
      onComplete: () => {
        for (const tile of expiringTiles) {
          this.activeTileAnims.delete(`${tile.q},${tile.r}`);
        }
        this.fadingExpiringSigilIds = null;
        this.fadingExpiringProgress = 1.0;
        if (typeof onComplete === 'function') onComplete();
      }
    });
  };

  /**
   * Collects all sigil candidate IDs containing any tile in keySet, and tracks per-sigil Burn fade alpha.
   */
  proto._collectSigilIdsForKeys = function(keySet) {
    const ids = [], cands = global.GameState?.allCandidates;
    if (!keySet?.size || !Array.isArray(cands)) return ids;
    for (const cand of cands) {
      if (cand?.id && Array.isArray(cand.tiles) && cand.tiles.some(tk => keySet.has(tk))) {
        ids.push(cand.id);
      }
    }
    return ids;
  };

  proto._setBurnSigilFades = function(sigilIds, alpha) {
    if (!Array.isArray(sigilIds) || sigilIds.length === 0) return;
    if (!this.fadingBurnSigils) this.fadingBurnSigils = new Map();
    for (const id of sigilIds) {
      if (alpha === null) this.fadingBurnSigils.delete(id);
      else this.fadingBurnSigils.set(id, alpha);
    }
  };

  proto.getBurnSigilFadeAlpha = function(sigilId) {
    return this.fadingBurnSigils?.has(sigilId) ? this.fadingBurnSigils.get(sigilId) : 1.0;
  };

  /**
   * Standard 2-half red (#ef4444) despawn animation for Burned / Burn-Arch components,
   * shrinking components to 0 while fading affected sigils/emblems across the full 3 H-Beats.
   */
  proto.playBurnDespawnAnimation = function(targets, onComplete, durationSec = H3_SEC) {
    if (!Array.isArray(targets) || targets.length === 0) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    const dur = durationSec || H3_SEC, h1Sec = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
    const rippleStartT = Math.max(0, 1 - h1Sec / dur);
    const burnKeys = new Set(targets.map(tgt => tgt.key || `${tgt.q},${tgt.r}`));
    const burnSigilIds = this._collectSigilIdsForKeys(burnKeys);
    this._setBurnSigilFades(burnSigilIds, 1.0);
    let doneCount = 0;

    targets.forEach((tgt, idx) => {
      const key = tgt.key || `${tgt.q},${tgt.r}`;
      const isLead = (idx === 0);
      this.activeTileAnims.set(key, { scale: 1.0, alpha: 1.0, enchantmentAlpha: 1.0 });
      let rippleFired = false;
      this.activeRipples.push({
        type: 'despawn', coords: [{ q: tgt.q, r: tgt.r }], color: '#ef4444',
        elapsed: 0, duration: dur, maxRadius: 50, thickness: 3, bands: 1, bandSpacing: 22, alpha0: 1.0, fillAlpha: 0.6,
        onTick: (t) => {
          const s = t <= 0.5 ? 1.0 : Math.max(0.0, 1.0 - (t - 0.5) / 0.5);
          this.activeTileAnims.set(key, { scale: s, alpha: 1.0, enchantmentAlpha: 1.0 });
          if (isLead) this._setBurnSigilFades(burnSigilIds, Math.max(0.0, 1.0 - t));
          if (!rippleFired && t >= rippleStartT) {
            rippleFired = true;
            this.triggerPlacementRipple([{ q: tgt.q, r: tgt.r }], '#ef4444', { profile: 'burn', bands: 1 });
          }
        },
        onComplete: () => {
          this.activeTileAnims.delete(key);
          if (++doneCount >= targets.length) {
            if (typeof onComplete === 'function') onComplete();
            this._setBurnSigilFades(burnSigilIds, null);
          }
        }
      });
    });
  };

  /**
   * Smoothly fades out dormant emblems connected to resonating sigils or Arch zones
   * right before the resonant detonations cascade begins.
   */
  proto.fadeConnectedDormantEmblems = function(resonantSigils, resonantArchZoneIds, onComplete, durationSec = H1_SEC) {
    const state = global.GameState, resolver = global.SigilResolver;
    if (!state || !resolver) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }

    const resonantTileSet = new Set();
    if (Array.isArray(resonantSigils)) resonantSigils.forEach(s => s.tiles?.forEach(tk => resonantTileSet.add(tk)));
    if (state.archZones && resonantArchZoneIds && resonantArchZoneIds.size > 0) {
      global.SpellArch?.syncArchZones?.(state.archZones);
      state.archZones.forEach(z => {
        if (resonantArchZoneIds.has(z.id) || resonantArchZoneIds.has(`${z.center?.q},${z.center?.r}`)) {
          (z.flowerTiles || []).forEach(tk => resonantTileSet.add(tk));
        }
      });
    }

    const connectedDormantIds = [];
    const dormantIds = resolver.dormantSigilIds || state.dormantSigilIds || new Set();
    (state.allCandidates || []).forEach(cand => {
      if (dormantIds.has(cand.id)) {
        if (cand.tiles && cand.tiles.some(tk => resonantTileSet.has(tk))) {
          connectedDormantIds.push(cand.id);
        }
      }
    });

    const shouldFadeCursor = !!state.inSigilStage;
    if (connectedDormantIds.length === 0 && !shouldFadeCursor) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }

    this.fadingDormantSigilIds = connectedDormantIds.length > 0 ? new Set(connectedDormantIds) : null;
    this.isFadingSigilCursor = shouldFadeCursor;
    this.fadingDormantProgress = 1.0;

    this.activeRipples.push({
      type: 'dormant_fade',
      coords: [],
      color: '#38bdf8',
      elapsed: 0,
      duration: durationSec || H1_SEC,
      maxRadius: 0, thickness: 0, bands: 0, alpha0: 0,
      onTick: (t) => {
        this.fadingDormantProgress = Math.max(0.0, 1.0 - t);
      },
      onComplete: () => {
        connectedDormantIds.forEach(id => {
          resolver.dormantSigilIds?.delete(id);
          state.dormantSigilIds?.delete(id);
        });
        if (shouldFadeCursor) state.inSigilStage = false;
        this.fadingDormantSigilIds = null;
        this.isFadingSigilCursor = false;
        this.fadingDormantProgress = 1.0;
        if (typeof onComplete === 'function') onComplete();
      }
    });
  };


})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const proto = global.BoardRippleRendererClass?.prototype;
  if (!proto) {
    console.error('[Board_Ripple_Renderer_1.3] BoardRippleRendererClass is not defined. Ensure Board_Ripple_Renderer_1.0.js is loaded first.');
    return;
  }
  const H3_SEC = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);

  /**
   * Plays simultaneous Spawn Pulse animation across all components of an active material.
   * 1. 0 to 1.5 H-Beats (~454ms, t <= 0.5): Ripple expands to peak (34px) with 0.6 translucent fill in each component's color. Polyhedra scale = 0.
   * 2. 1.5 to 3 H-Beats (~454 to 908ms, t > 0.5): Ripple contracts back inward; polyhedra scale up from center (0.0 to 1.0) simultaneously.
   * 3. No placement ripple is fired upon completion.
   * @param {Array<{q: number, r: number, color: string}>} components
   * @param {Function} [onComplete]
   * @param {number} [durationSec] Defaults to 3 H-Beats (~0.908s)
   */
  proto.playMaterialSpawnPulse = function(components, onComplete, durationSec = H3_SEC, onMidpoint = null) {
    if (!Array.isArray(components) || components.length === 0) {
      if (typeof onMidpoint === 'function') onMidpoint();
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    this.materialSpawnAnim = {
      startTime: (typeof performance !== 'undefined' ? performance.now() : Date.now()),
      durationMs: (durationSec || H3_SEC) * 1000,
      components,
      scale: 0.0,
      isDespawn: false,
      maxRadius: 34,
      _midpointFired: false,
      onMidpoint,
      onComplete
    };
  };

  /**
   * Plays simultaneous Despawn Pulse animation across unplaced material components (no ripples).
   * 1. 0 to 1.5 H-Beats (~454ms, t <= 0.5): Ripple expands to 50px peak while polyhedra and back-tiles hold at 1.0 scale.
   * 2. 1.5 to 3 H-Beats (~454 to 908ms, t > 0.5): Ripple contracts back inward (50px to 0) while polyhedra and back-tiles shrink from 1.0 down to 0.0.
   * 3. No placement ripple is fired upon completion.
   * @param {Array<{q: number, r: number, color: string}>} components
   * @param {Function} [onComplete]
   * @param {number} [durationSec] Defaults to 3 H-Beats (~0.908s)
   */
  proto.playMaterialDespawnPulse = function(components, onComplete, durationSec = H3_SEC) {
    if (!Array.isArray(components) || components.length === 0) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    const durMs = (durationSec || H3_SEC) * 1000;
    const anim = {
      startTime: (typeof performance !== 'undefined' ? performance.now() : Date.now()),
      durationMs: durMs,
      components,
      scale: 1.0,
      isDespawn: true,
      maxRadius: 50,
      onComplete
    };
    anim._fallbackTimer = setTimeout(() => {
      if (this.materialSpawnAnim !== anim || anim._done) return;
      anim._done = true;
      this.materialSpawnAnim = null;
      if (typeof onComplete === 'function') onComplete();
    }, Math.ceil(durMs) + 60);
    this.materialSpawnAnim = anim;
  };

  proto.getMaterialAnimScale = function() {
    const state = global.GameState;
    if (state && (!state.isMaterialSelected || state.placedThisTurn)) return 0.0;
    if (!this.materialSpawnAnim) return 1.0;
    const anim = this.materialSpawnAnim;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const t = Math.min(1.0, (now - anim.startTime) / anim.durationMs);
    if (t >= 0.5 && !anim._midpointFired) {
      anim._midpointFired = true;
      if (typeof anim.onMidpoint === 'function') anim.onMidpoint();
    }
    const s = anim.isDespawn
      ? (t <= 0.5 ? 1.0 : Math.max(0.0, 1.0 - (t - 0.5) / 0.5))
      : (t <= 0.5 ? 0.0 : (t - 0.5) / 0.5);
    anim.scale = s;
    if (t >= 1.0 && !anim._done) {
      anim._done = true;
      if (anim._fallbackTimer) clearTimeout(anim._fallbackTimer);
      const cb = anim.onComplete;
      this.materialSpawnAnim = null;
      if (typeof cb === 'function') cb();
      return anim.isDespawn ? 0.0 : 1.0;
    }
    return s;
  };

  proto.renderMaterialSpawnPulses = function(ctx, math, originX, originY, hexRadius) {
    if (!this.materialSpawnAnim || !math) return;
    const anim = this.materialSpawnAnim;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const t = Math.min(1.0, (now - anim.startTime) / anim.durationMs);
    if (t >= 0.5 && !anim._midpointFired) {
      anim._midpointFired = true;
      if (typeof anim.onMidpoint === 'function') anim.onMidpoint();
    }
    if (t >= 1.0) {
      if (!anim._done) {
        anim._done = true;
        if (anim._fallbackTimer) clearTimeout(anim._fallbackTimer);
        const cb = anim.onComplete;
        this.materialSpawnAnim = null;
        if (typeof cb === 'function') cb();
      }
      return;
    }

    const scale = hexRadius / 30;
    const maxR = (anim.maxRadius || (anim.isDespawn ? 50 : 34)) * scale;
    const pulseR = t <= 0.5 ? (t / 0.5) * maxR : (1.0 - (t - 0.5) / 0.5) * maxR;
    if (pulseR <= 0.5) return;

    anim.components.forEach(c => {
      const { x, y } = math.hexToScreen(c.q, c.r, originX, originY, hexRadius);
      const col = this.resolveRippleColor(c.color);
      const fillCol = (c.color === 'ether') ? '#000000' : col;
      this._drawPulseDisc(ctx, x, y, pulseR, col, fillCol, scale, 0.6);
    });
  };

  /**
   * Mid-Turn Material Placement Transition:
   * 1. Shrinks components from unplaced scale (0.90) to board placed scale (0.65) over 40ms.
   * 2. Fades green back-tiles from 1.0 to 0.0 opacity over 40ms.
   * 3. Triggers 4-band floor placement ripple right at the end of placement (40ms).
   * @param {Array<{q: number, r: number}>} coords
   * @param {string} [rippleColor='#22c55e']
   * @param {Function} [onComplete]
   * @param {number} [durationSec=0.04]
   * @param {string} [bezelColor='#22c55e']
   */
  proto.playMaterialPlacement = function(coords, rippleColor = '#22c55e', onComplete, durationSec = 0.30, bezelColor = '#22c55e') {
    if (!Array.isArray(coords) || coords.length === 0) { if (typeof onComplete === 'function') onComplete(); return; }
    const dur = durationSec || 0.30, startScale = 0.90 / 0.65;
    this.materialPlacementProgress = 0.0;
    if (global.SpellWarp?.isPlacing) global.SpellWarp.placementProgress = 0.0;
    coords.forEach(c => this.activeTileAnims.set(`${c.q},${c.r}`, {
      scale: startScale, alpha: 1.0, bezelAlpha: 1.0,
      bezelBg: c.bezelBg || c.bezelColor || bezelColor,
      bezelStroke: c.bezelStroke || c.bezelColor || bezelColor,
      bezelColor: c.bezelColor || bezelColor
    }));
    let rippleFired = false;
    const triggerRipple = () => {
      if (!rippleFired) {
        rippleFired = true;
        const profile = (global.GameState?.activeMaterialMod) ? 'enchantment' : 'material';
        this.triggerPlacementRipple(coords, rippleColor, { profile, bands: 4 });
      }
    };
    this.activeRipples.push({
      type: 'placement_transition', coords: coords.map(c => ({ q: c.q, r: c.r })), color: '#ffffff', elapsed: 0, duration: dur,
      maxRadius: 0, thickness: 0, bands: 0, alpha0: 0,
      onTick: (t) => {
        this.materialPlacementProgress = t;
        if (global.SpellWarp?.isPlacing) global.SpellWarp.placementProgress = t;
        const curScale = (0.90 - 0.25 * t) / 0.65, bAlpha = Math.max(0.0, 1.0 - t);
        coords.forEach(c => this.activeTileAnims.set(`${c.q},${c.r}`, {
          scale: curScale, alpha: 1.0, bezelAlpha: bAlpha,
          bezelBg: c.bezelBg || c.bezelColor || bezelColor,
          bezelStroke: c.bezelStroke || c.bezelColor || bezelColor,
          bezelColor: c.bezelColor || bezelColor
        }));
        if (t >= 1.0) triggerRipple();
      },
      onComplete: () => {
        this.materialPlacementProgress = null;
        if (global.SpellWarp?.isPlacing) global.SpellWarp.placementProgress = null;
        coords.forEach(c => this.activeTileAnims.delete(`${c.q},${c.r}`));
        triggerRipple();
        if (typeof onComplete === 'function') onComplete();
      }
    });
  };

  proto.playMaterialPickup = function(coords, onComplete, durationSec = 0.30, defaultBezel = '#38bdf8') {
    if (!Array.isArray(coords) || coords.length === 0) { if (typeof onComplete === 'function') onComplete(); return; }
    const dur = durationSec || 0.30;
    this.materialPickupProgress = 0.0;
    if (global.SpellWarp) global.SpellWarp.pickupProgress = 0.0;
    coords.forEach(c => this.activeTileAnims.set(`${c.q},${c.r}`, {
      scale: 1.0, alpha: 1.0, bezelAlpha: 1.0,
      bezelBg: c.bezelBg || c.bezelColor || defaultBezel,
      bezelStroke: c.bezelStroke || c.bezelColor || defaultBezel,
      bezelColor: c.bezelColor || defaultBezel
    }));
    this.activeRipples.push({
      type: 'pickup_transition', coords: coords.map(c => ({ q: c.q, r: c.r })), color: '#ffffff', elapsed: 0, duration: dur,
      maxRadius: 0, thickness: 0, bands: 0, alpha0: 0,
      onTick: (t) => {
        this.materialPickupProgress = t;
        if (global.SpellWarp) global.SpellWarp.pickupProgress = t;
        const curScale = (0.65 + 0.25 * t) / 0.65;
        coords.forEach(c => this.activeTileAnims.set(`${c.q},${c.r}`, {
          scale: curScale, alpha: 1.0, bezelAlpha: 1.0,
          bezelBg: c.bezelBg || c.bezelColor || defaultBezel,
          bezelStroke: c.bezelStroke || c.bezelColor || defaultBezel,
          bezelColor: c.bezelColor || defaultBezel
        }));
      },
      onComplete: () => {
        this.materialPickupProgress = null;
        if (global.SpellWarp) global.SpellWarp.pickupProgress = null;
        coords.forEach(c => this.activeTileAnims.delete(`${c.q},${c.r}`));
        if (typeof onComplete === 'function') onComplete();
      }
    });
  };

  /**
   * Selects random vacant tiles and orders them by concentric Tile ID ascending.
   */
  proto.pickAndOrderVacantTiles = function(vacant, count) {
    if (!Array.isArray(vacant) || vacant.length === 0 || count <= 0) return [];
    const pool = vacant.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const hexMath = global.HexMath;
    return pool.slice(0, count).map(v => ({
      ...v,
      tileId: (hexMath?.getTileId ? hexMath.getTileId(v.q, v.r) : 999999) || 999999
    })).sort((a, b) => a.tileId - b.tileId);
  };

  /**
   * Executes a list of placement actions sequentially. Supports synchronous or async (step, idx, next) steps.
   */
  proto.runSequentialPlacement = function(items, onStep, onComplete, intervalMs = 120) {
    const state = global.GameState;
    if (!Array.isArray(items) || items.length === 0) { if (typeof onComplete === 'function') onComplete(); return; }
    if (state) state.isSequentialPlacing = true;
    let idx = 0;
    const step = () => {
      if (idx < items.length) {
        const next = () => {
          idx++;
          if (idx < items.length) setTimeout(step, intervalMs);
          else {
            if (state) state.isSequentialPlacing = false;
            if (typeof onComplete === 'function') setTimeout(onComplete, Math.max(16, Math.floor(intervalMs * 0.5)));
          }
        };
        try {
          if (onStep.length >= 3) onStep(items[idx], idx, next);
          else { onStep(items[idx], idx); next(); }
        } catch (err) { console.error('Error in sequential placement step:', err); next(); }
      }
    };
    step();
  };

  /**
   * Launches an array of async animation tasks (`done => void`) as one staggered wave
   * using `baseBeats` spacing compressed within `maxWindowBeats` down to a `minBeats` floor.
   */
  proto.runStaggeredWave = function(tasks, onComplete, baseBeats = 3, maxWindowBeats = 12, minBeats = 2) {
    if (!Array.isArray(tasks) || tasks.length === 0) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    const state = global.GameState;
    const h1Sec = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
    const count = tasks.length;
    const stepBeats = count <= 1 ? 0 : Math.max(minBeats, ((count - 1) * baseBeats > maxWindowBeats) ? (maxWindowBeats / (count - 1)) : baseBeats);
    const stepMs = stepBeats * h1Sec * 1000;
    let completedCount = 0;
    if (state) state.isSequentialPlacing = true;
    const onItemDone = () => {
      if (++completedCount >= count) {
        if (state) state.isSequentialPlacing = false;
        if (typeof onComplete === 'function') onComplete();
      }
    };
    tasks.forEach((task, i) => {
      const launch = () => {
        try { task(onItemDone); }
        catch (err) { console.error('Error in staggered wave task:', err); onItemDone(); }
      };
      if (i === 0) launch();
      else setTimeout(launch, i * stepMs);
    });
  };


})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Board_Ripple_Waves', global.BoardRippleRenderer);
})(typeof window !== 'undefined' ? window : this);
