/**
 * @fileoverview Sigilverse/cells/render/Board_Ripple_Detonation.js - Disease Destruction, Token Drift & Resonant Sigil Detonations
 * @description Extends BoardRippleRendererClass.prototype with disease destruction animations, pre/spell token drift,
 *   and resonant sigil detonation bursts & render passes.
 */

(function(global) {
  'use strict';

  const proto = global.BoardRippleRendererClass?.prototype;
  if (!proto) {
    console.error('[Board_Ripple_Renderer_1.2] BoardRippleRendererClass is not defined. Ensure Board_Ripple_Renderer_1.0.js is loaded first.');
    return;
  }
  const H1_SEC = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
  const H1_MS = H1_SEC * 1000;
  const H_HALF_MS = global.H_TIMING?.HALF_BEAT_MS ?? (H1_MS * 0.5);
  const H3_SEC = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * H1_SEC);
  const H3_MS = global.H_TIMING?.THREE_BEATS_MS ?? (3 * H1_MS);
  const H4_SEC = global.H_TIMING?.FOUR_BEATS_SEC ?? (4 * H1_SEC);
  const DRIFT_SPEED = global.H_TIMING?.DRIFT_PX_PER_SEC ?? (144 / H1_SEC);

  proto._getDiseaseAnims = function() {
    if (!Array.isArray(this.diseaseDestructionAnims)) this.diseaseDestructionAnims = [];
    return this.diseaseDestructionAnims;
  };

  /**
   * Plays a Burn/Phase disease destruction animation (supports concurrent staggered bodies):
   * 1. Board tokens undergo despawn animation with disease-grey pulses.
   * 2. Pre-placed disease token spawns in pre-place layer with Burn-red or Phase-blue back-tile and Red/Blue pulse.
   * 3. 1 H-Beat before end, placement ripple bursts across board tokens with bands = boardTokens.length.
   * 4. Pre-placed token persists on board in persistentPreTokens.
   */
  proto.playDiseaseDestructionAnimation = function(entry, onComplete, durationSec = H4_SEC) {
    const dur = durationSec || H4_SEC, rippleStartT = Math.max(0, 1 - H1_SEC / dur);
    const boardTokens = (entry.shape?.components && entry.shape.components.length > 0)
      ? entry.shape.components.map(c => ({ q: c.q, r: c.r })) : [{ q: entry.q, r: entry.r }];
    const bands = boardTokens.length, preColor = entry.type === 'burn' ? '#ef4444' : '#2563eb';
    boardTokens.forEach(tk => this.activeTileAnims.set(`${tk.q},${tk.r}`, { scale: 1.0, alpha: 1.0 }));

    let rippleFired = false;
    const startNow = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const tokenIdx = (this.persistentPreTokens?.length || 0) + this._getDiseaseAnims().filter(a => a.preType !== 'damage').length;
    const anim = {
      startTime: startNow, tokenSpawnTime: startNow, tokenIdx,
      durationMs: dur * 1000, preCoord: { q: entry.q, r: entry.r }, preType: entry.type,
      preColor, boardTokens, boardPulseColor: '#6b7280', bands, scalePre: 0.0, scaleBoard: 1.0,
      burnedTileKeys: new Set(boardTokens.filter(tk => entry.type === 'burn' && (`${tk.q},${tk.r}` === entry.tk || global.GameState?.board?.get(`${tk.q},${tk.r}`)?.burned)).map(tk => `${tk.q},${tk.r}`))
    };
    this._getDiseaseAnims().push(anim);
    const burnSigilIds = anim.burnedTileKeys.size > 0 ? (this._collectSigilIdsForKeys?.(anim.burnedTileKeys) || []) : [];
    this._setBurnSigilFades?.(burnSigilIds, 1.0);

    this.activeRipples.push({
      type: 'disease_destruction', coords: [], color: preColor, elapsed: 0, duration: dur,
      maxRadius: 0, thickness: 0, bands: 0, alpha0: 0,
      onTick: (t) => {
        const sBoard = t <= 0.5 ? 1.0 : Math.max(0.0, 1.0 - (t - 0.5) / 0.5);
        const sPre = t <= 0.5 ? 0.0 : Math.min(1.0, (t - 0.5) / 0.5);
        boardTokens.forEach(tk => this.activeTileAnims.set(`${tk.q},${tk.r}`, { scale: sBoard, alpha: 1.0 }));
        anim.scaleBoard = sBoard; anim.scalePre = sPre;
        this._setBurnSigilFades?.(burnSigilIds, Math.max(0.0, 1.0 - t));
        if (!rippleFired && t >= rippleStartT) {
          rippleFired = true;
          this.triggerPlacementRipple(boardTokens, preColor, { profile: 'disease', bands });
        }
      },
      onComplete: () => {
        boardTokens.forEach(tk => this.activeTileAnims.delete(`${tk.q},${tk.r}`));
        if (!this.persistentPreTokens) this.persistentPreTokens = [];
        this.persistentPreTokens.push({
          q: entry.q, r: entry.r, type: entry.type, color: preColor,
          spawnTime: anim.startTime, tokenIdx: anim.tokenIdx, pointValue: entry.pId ? 1 : 0
        });
        const list = this._getDiseaseAnims(), idx = list.indexOf(anim);
        if (idx !== -1) list.splice(idx, 1);
        if (typeof onComplete === 'function') onComplete();
        this._setBurnSigilFades?.(burnSigilIds, null);
      }
    });
  };

  /**
   * Helper to build and launch token drift payload into `this[stateKey]`.
   */
  proto._startDrift = function(stateKey, items, targetScreen, speedPxPerSec, isVertex, onComplete) {
    if (!items || items.length === 0) {
      this[stateKey] = null;
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    const br = global.BoardRenderer, math = global.HexMath, engine = global.HexUIEngine;
    const ox = br?.originX ?? (typeof window !== 'undefined' ? window.innerWidth * 0.5 : 0);
    const oy = br?.originY ?? (typeof window !== 'undefined' ? window.innerHeight * 0.5 : 0);
    const hr = br?.hexRadius ?? 30, speed = speedPxPerSec || DRIFT_SPEED, now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let target = targetScreen;
    if (engine?.boardFrame?.screenToLocal) target = engine.boardFrame.screenToLocal(targetScreen.x, targetScreen.y);
    else if (engine?.boardFrame?.position) target = { x: targetScreen.x - engine.boardFrame.position.x, y: targetScreen.y - engine.boardFrame.position.y };
    const mapped = items.map((it) => {
      const { x, y } = isVertex ? (math?.vertexToScreen ? math.vertexToScreen(it.vertex, ox, oy, hr) : { x: ox, y: oy }) : (math?.hexToScreen ? math.hexToScreen(it.q, it.r, ox, oy, hr) : { x: ox, y: oy });
      const dist = Math.hypot(target.x - x, target.y - y);
      return { ...it, startX: x, startY: y, targetX: target.x, targetY: target.y, dist, delayMs: 0, durationMs: Math.max(H_HALF_MS, (dist / speed) * 1000), completed: false };
    });
    this[stateKey] = { startTime: now, items: mapped, onComplete };
  };

  /**
   * Starts constant-speed smooth drift of all persistent disease bonus tokens to the score sub-pod.
   */
  proto.startPreTokensDrift = function(onComplete, speed = DRIFT_SPEED) {
    const target = global.NativeStatPod?.getScoreSubPodCenter?.() || { x: (typeof window !== 'undefined' ? window.innerWidth : 1920) * 0.5 + 100, y: 42 };
    const items = this.persistentPreTokens;
    this.persistentPreTokens = [];
    this._startDrift('driftingPreTokens', items, target, speed, false, onComplete);
  };

  /**
   * Starts drift of persistent spell tokens to Spell Book button (destination 'spellbook')
   * or Score sub-pod (destination 'score').
   */
  proto.startSpellTokensDrift = function(destination, onComplete, speed = DRIFT_SPEED) {
    const list = this.persistentSpellTokens || [];
    const toDrift = list.filter(t => t.destination === destination && !t.isHeldForLastBreath);
    this.persistentSpellTokens = list.filter(t => t.destination !== destination || t.isHeldForLastBreath);
    const btn = global.UISidebarDeck?.rightButtonNodes?.[0];
    const sbTarget = btn?.worldMatrix ? { x: btn.worldMatrix[4], y: btn.worldMatrix[5] } : { x: (typeof window !== 'undefined' ? window.innerWidth : 1920) - 100, y: 120 };
    const scTarget = global.NativeStatPod?.getScoreSubPodCenter?.() || { x: (typeof window !== 'undefined' ? window.innerWidth : 1920) * 0.5 + 100, y: 42 };
    this._startDrift('driftingSpellTokens', toDrift, destination === 'spellbook' ? sbTarget : scTarget, speed, true, onComplete);
  };

  /**
   * Renders the disease-grey despawn pulses directly onto the floor canvas (Layer 3.3/3.4),
   * strictly underneath placed board tokens.
   */
  proto.renderDiseaseBoardPulses = function(ctx, math, originX, originY, hexRadius) {
    const anims = this._getDiseaseAnims();
    if (anims.length === 0 || !math) return;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const scale = hexRadius / 30, maxR = 34 * scale;

    for (const anim of anims) {
      const t = Math.min(1.0, (now - anim.startTime) / anim.durationMs);
      const pulseR = (t <= 0.5) ? (t / 0.5) * maxR : (1.0 - (t - 0.5) / 0.5) * maxR;
      if (pulseR > 0.5 && Array.isArray(anim.boardTokens)) {
        anim.boardTokens.forEach(tk => {
          const pCol = anim.burnedTileKeys?.has(`${tk.q},${tk.r}`) ? '#ef4444' : (anim.boardPulseColor || '#6b7280');
          const { x, y } = math.hexToScreen(tk.q, tk.r, originX, originY, hexRadius);
          ctx.save(); ctx.beginPath(); ctx.arc(x, y, pulseR, 0, Math.PI * 2);
          ctx.fillStyle = pCol; ctx.globalAlpha = 0.6; ctx.fill();
          ctx.lineWidth = 3 * scale; ctx.strokeStyle = pCol;
          ctx.globalAlpha = 1.0; ctx.stroke(); ctx.restore();
        });
      }
    }
  };

  /**
   * Renders pre-placed layer elements (Layer 4.9):
   * 1. Active spawning tokens: Red/Blue spawn pulse, back-tile, and floating polyhedron.
   * 2. Persistent pre-placed tokens: scale 1.0 back-tile and polyhedron while waiting for drift.
   * 3. Drifting pre-placed tokens: sliding under stat-pod to score center, shrinking steadily to 0.
   */
  proto.renderDiseaseDestruction = function(ctx, math, originX, originY, hexRadius, elapsedTime, options = {}) {
    const pScale = global.COSMOS_STATE?.placedScale || 0.65;
    const borderOp = options.ghostBorderOp ?? 1.00;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());

    // 1. Active spawning pre-placed tokens (supports concurrent staggered bodies)
    const diseaseAnims = this._getDiseaseAnims();
    for (let idx = 0; idx < diseaseAnims.length; idx++) {
      const anim = diseaseAnims[idx];
      const t = Math.min(1.0, (now - anim.startTime) / anim.durationMs);
      const scale = hexRadius / 30, maxR = 50 * scale;
      const pulseR = (t <= 0.5) ? (t / 0.5) * maxR : (1.0 - (t - 0.5) / 0.5) * maxR;

      if (pulseR > 0.5 && anim.preCoord) {
        const { x, y } = math.hexToScreen(anim.preCoord.q, anim.preCoord.r, originX, originY, hexRadius);
        ctx.save(); ctx.beginPath(); ctx.arc(x, y, pulseR, 0, Math.PI * 2);
        ctx.fillStyle = anim.preColor; ctx.globalAlpha = 0.6; ctx.fill();
        ctx.lineWidth = 3 * scale; ctx.strokeStyle = anim.preColor; ctx.globalAlpha = 1.0; ctx.stroke(); ctx.restore();
      }

      if (anim.preCoord && typeof options.drawBezelHex === 'function') {
        const { x, y } = math.hexToScreen(anim.preCoord.q, anim.preCoord.r, originX, originY, hexRadius);
        this.drawDoubleTokenBackTiles(options.drawBezelHex, x, y, hexRadius - 1.5, anim.preColor, anim.preColor, borderOp, anim.tokenSpawnTime ?? anim.startTime, anim.tokenIdx ?? idx, now);
        const sPre = t <= 0.5 ? 0.0 : Math.min(1.0, (t - 0.5) / 0.5);
        if (sPre > 0.001 && global.PolyhedronRenderer?.drawComponent) {
          const sp = (Math.abs(Math.sin(anim.preCoord.q * 12.9898 + anim.preCoord.r * 78.233) * 43758.5453)) % 1.0;
          const st = (Math.abs(Math.cos(anim.preCoord.q * 39.346 + anim.preCoord.r * 11.135) * 24634.6345)) % 1.0;
          global.PolyhedronRenderer.drawComponent(ctx, x, y, hexRadius * pScale * sPre, 'disease', elapsedTime, false, false, 1.0, sp, st);
        }
      }
    }

    // 2. Stationary persistent pre-placed tokens (waiting for drift)
    if (Array.isArray(this.persistentPreTokens) && this.persistentPreTokens.length > 0 && typeof options.drawBezelHex === 'function') {
      this.persistentPreTokens.forEach((pt, idx) => {
        const { x, y } = math.hexToScreen(pt.q, pt.r, originX, originY, hexRadius);
        this.drawDoubleTokenBackTiles(options.drawBezelHex, x, y, hexRadius - 1.5, pt.color, pt.color, borderOp, pt.spawnTime ?? 0, pt.tokenIdx ?? idx, now);
        if (global.PolyhedronRenderer?.drawComponent) {
          const sp = (Math.abs(Math.sin(pt.q * 12.9898 + pt.r * 78.233) * 43758.5453)) % 1.0;
          const st = (Math.abs(Math.cos(pt.q * 39.346 + pt.r * 11.135) * 24634.6345)) % 1.0;
          global.PolyhedronRenderer.drawComponent(ctx, x, y, hexRadius * pScale, 'disease', elapsedTime, false, false, 1.0, sp, st);
        }
      });
    }

    // 3. Drifting pre-placed tokens (sliding under stat-pod to score sub-pod, shrinking to 0)
    if (this.driftingPreTokens && typeof options.drawBezelHex === 'function') {
      const drift = this.driftingPreTokens, elapsed = now - drift.startTime;
      let allDone = true;

      drift.items.forEach((it, idx) => {
        const itemElapsed = elapsed - (it.delayMs || 0);
        const p = itemElapsed <= 0 ? 0.0 : Math.min(1.0, itemElapsed / it.durationMs);
        if (p < 1.0) allDone = false;
        else if (!it.completed) {
          it.completed = true;
          global.AudioSynth?.playScoreTick?.();
          if (it.pointValue > 0) global.NativeStatPod?.awardArrivedScorePoint?.(it.pointValue);
          else global.NativeStatPod?.triggerScoreBounce?.();
        }

        const s = Math.max(0.0, 1.0 - p);
        if (s > 0.001) {
          const e = p * p * p;
          const curX = it.startX + (it.targetX - it.startX) * e;
          const curY = it.startY + (it.targetY - it.startY) * e;
          this.drawDoubleTokenBackTiles(options.drawBezelHex, curX, curY, (hexRadius - 1.5) * s, it.color, it.color, borderOp, it.spawnTime ?? drift.startTime, it.tokenIdx ?? idx, now);
          if (global.PolyhedronRenderer?.drawComponent) {
            const sp = (Math.abs(Math.sin(it.q * 12.9898 + it.r * 78.233) * 43758.5453)) % 1.0;
            const st = (Math.abs(Math.cos(it.q * 39.346 + it.r * 11.135) * 24634.6345)) % 1.0;
            global.PolyhedronRenderer.drawComponent(ctx, curX, curY, hexRadius * pScale * s, 'disease', elapsedTime, false, false, 1.0, sp, st);
          }
        }
      });

      if (allDone) {
        const cb = drift.onComplete;
        this.driftingPreTokens = null;
        if (typeof cb === 'function') cb();
      }
    }
  };

  /**
   * Preview trigger for Animation Tuning Lab spawn/slither demos
   */
  proto.triggerDemoSpawn = function(type = 'spawn') {
    const origin = { q: 0, r: 0 }, target = { q: 1, r: 0 };
    const state = global.GameState;
    const origTile = state?.board?.get('0,0');
    const targTile = state?.board?.get('1,0');
    const origOld = origTile?.color, targOld = targTile?.color;

    if (origTile) origTile.color = 'disease';
    const restore = () => { if (origTile && origOld !== 'disease') origTile.color = origOld; if (targTile && targOld !== 'disease') targTile.color = targOld; global.BoardRenderer?.render?.(); };
    if (type === 'slither' && targTile) {
      targTile.color = 'disease';
      this.playSlitherAnimation(origin, target, 'disease', restore, restore);
    } else {
      this.playSpawnAnimation(origin, 'disease', restore);
    }
  };

  // Register with global Roll Call

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const proto = global.BoardRippleRendererClass?.prototype;
  if (!proto) {
    console.error('[Board_Ripple_Detonation_FX] BoardRippleRendererClass is not defined. Ensure Board_Ripple_Renderer_1.0.js is loaded first.');
    return;
  }
  const H1_SEC = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
  const H6_SEC = global.H_TIMING?.SIX_BEATS_SEC ?? (6 * H1_SEC);

  proto._getDetonationAnims = function() {
    if (!Array.isArray(this.resonantDetonationAnims)) this.resonantDetonationAnims = [];
    return this.resonantDetonationAnims;
  };

  proto.isSigilDetonating = function(sigilId) {
    return this._getDetonationAnims().some(a => a.sigilId === sigilId);
  };

  proto.isSigilDetonatingTile = function(q, r) {
    const tk = `${q},${r}`;
    return this._getDetonationAnims().some(a => a.tiles?.includes(tk));
  };

  proto.isSigilDetonatingVertex = function(vertex) {
    if (!vertex) return false;
    return this._getDetonationAnims().some(a => a.vertex && a.vertex.q === vertex.q && a.vertex.r === vertex.r && a.vertex.type === vertex.type);
  };

  proto.getResonantSigilBackTileAlpha = function(target = null) {
    const list = this._getDetonationAnims();
    const anim = target ? list.find(a => a.sigilId === target || a.tiles?.includes(target)) : list[0];
    if (!anim) return 1.0;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const t = Math.min(1.0, (now - anim.startTime) / anim.durationMs);
    return t <= 0.5 ? Math.max(0.0, 1.0 - (t / 0.5)) : 0.0;
  };

  /**
   * Resonant Sigil Detonation Animation (Step 4 Adaptive Cascade):
   * 1. 0 to 3 H-Beats (~908ms, t <= 0.5): Emblem shrinks at vertex, aurora ribbons retract,
   *    back-tiles fade (1.0 -> 0.0), components remain at tile centers, spawn pulse in primary color
   *    expands over the emblem (0 -> maxR).
   * 2. 3 to 6 H-Beats (~908 to 1816ms, t > 0.5): Pulse contracts inward (maxR -> 0), spell bonus token expands
   *    (0.0 -> 1.0) layered over the pulse, components translate from tiles into vertex and shrink (1.0 -> 0.0).
   * 3. At offset -200ms (t >= 0.890): 3-band placement ripple bursts from the vertex in primary color, audio detonate plays.
   * 4. At t = 1.0: Tile entities clear, spell bonus token persists on board in persistentSpellTokens.
   */
  proto.playResonantSigilDetonation = function(sigil, onComplete, durationSec = H6_SEC) {
    if (!sigil || !Array.isArray(sigil.tiles) || sigil.tiles.length === 0) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    const math = global.HexMath;
    let vertex = sigil.vertex;
    if (!vertex && math?.findVertexForTiles) vertex = math.findVertexForTiles(sigil.tiles);
    if (!vertex) { if (typeof onComplete === 'function') onComplete(); return; }

    const state = global.GameState, dur = durationSec || H6_SEC;
    const elemName = sigil.element || global.MaterialsData?.ELEMENTAL_SPELLS?.[sigil.formula]?.element;
    const elemInfo = global.BoardOverlayRenderer?._getElemInfo?.(elemName);
    const primaryColor = elemInfo?.color || '#ff3333';
    const secondaryColor = elemInfo?.secondary || elemInfo?.sec || '#ffffff';
    const primaryName = elemInfo?.key || 'fire';
    const secondaryName = elemInfo?.secKey || primaryName;

    // Suppress static board components on constituent tiles during shrink
    sigil.tiles.forEach(tk => this.activeTileAnims.set(tk, { scale: 0.0, alpha: 0.0, enchantmentAlpha: 1.0 }));

    const offsetSec = this.placementRippleOffset ?? -0.20;
    const earlyTriggerT = offsetSec < 0 ? Math.max(0.5, 1.0 + (offsetSec / dur)) : 1.0;

    let rippleFired = false;
    const startNow = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const tokenIdx = (sigil.detonationIndex !== undefined) ? sigil.detonationIndex : ((this.persistentSpellTokens?.length || 0) + this._getDetonationAnims().length);
    const anim = {
      sigilId: sigil.id, sigil, vertex, tiles: sigil.tiles,
      primaryColor, secondaryColor, primaryName, secondaryName,
      startTime: startNow, tokenSpawnTime: startNow + dur * 500, tokenIdx,
      seedPhase: Math.random(), seedTilt: Math.random(),
      durationMs: dur * 1000
    };
    this._getDetonationAnims().push(anim);
    this.activeRipples.push({
      type: 'resonant_detonation', coords: [], color: primaryColor, elapsed: 0, duration: dur,
      maxRadius: 0, thickness: 0, bands: 0, alpha0: 0,
      onTick: (t) => {
        if (!rippleFired && t >= earlyTriggerT) {
          rippleFired = true;
          this.triggerPlacementRipple([vertex], primaryColor, { profile: 'scatter', bands: 3 });
          global.AudioSynth?.playDetonate?.(sigil.formula || sigil.spell || elemName);
          const sigilNum = (sigil.detonationIndex !== undefined) ? (sigil.detonationIndex + 1) : (sigil.pointValue || 1);
          global.OrbitParticleRenderer?.spawnSwarm?.(vertex, sigil.pointValue || sigilNum, sigilNum, primaryColor);
        }
      },
      onComplete: () => {
        sigil.tiles.forEach(tk => this.activeTileAnims.delete(tk));
        if (!this.persistentSpellTokens) this.persistentSpellTokens = [];
        this.persistentSpellTokens.push({ vertex, primaryColor, secondaryColor, destination: sigil.targetDestination || 'score', sigil, spawnTime: anim.tokenSpawnTime, tokenIdx: anim.tokenIdx, seedPhase: anim.seedPhase, seedTilt: anim.seedTilt });
        const list = this._getDetonationAnims();
        const rmIdx = list.indexOf(anim);
        if (rmIdx !== -1) list.splice(rmIdx, 1);
        if (typeof onComplete === 'function') onComplete();
      }
    });
  };

  /**
   * Master render pass for Resonant Detonations (Layer 4.95):
   * 1. Active detonating sigils (shrink into vertex + expanding pulse -> contracting pulse + spawning token)
   * 2. Persistent Spell Bonus Tokens on the board (vertex hex bezel + orange polyhedron)
   * 3. Drifting Spell Tokens (sliding to Spell Book button or Score sub-pod)
   */
  proto.renderResonantDetonations = function(ctx, math, originX, originY, hexRadius, elapsedTime, options = {}) {
    if (!math || !ctx) return;
    const state = global.GameState, pScale = global.COSMOS_STATE?.placedScale || 0.65;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const scale = hexRadius / 30, maxR = 34 * scale;
    const bgOp = this.spellTokenBgOpacity ?? global.COSMOS_STATE?.spellTokenBgOpacity ?? options.ghostBgOp ?? 0.60;
    const borderOp = options.ghostBorderOp ?? 1.00;

    // 1. Active detonating resonant sigils (supports concurrent overlapping animations)
    const activeAnims = this._getDetonationAnims();
    for (let aIdx = 0; aIdx < activeAnims.length; aIdx++) {
      const anim = activeAnims[aIdx];
      const t = Math.min(1.0, (now - anim.startTime) / anim.durationMs);
      const { x: vx, y: vy } = math.vertexToScreen(anim.vertex, originX, originY, hexRadius);
      const pulseR = t <= 0.5 ? (t / 0.5) * maxR : (1.0 - (t - 0.5) / 0.5) * maxR;
      const drawPulse = () => {
        if (pulseR > 0.5) {
          ctx.save(); ctx.beginPath(); ctx.arc(vx, vy, pulseR, 0, Math.PI * 2);
          ctx.fillStyle = anim.primaryColor; ctx.globalAlpha = 0.6; ctx.fill();
          ctx.lineWidth = 3 * scale; ctx.strokeStyle = anim.primaryColor; ctx.globalAlpha = 1.0; ctx.stroke();
          ctx.restore();
        }
      };
      if (t <= 0.5) {
        const p1 = t / 0.5;
        if (global.PolyhedronRenderer?.drawComponent) {
          anim.tiles.forEach(tk => {
            const [tq, tr] = tk.split(',').map(Number);
            const { x: tx, y: ty } = math.hexToScreen(tq, tr, originX, originY, hexRadius);
            const sp = (Math.abs(Math.sin(tq * 12.9898 + tr * 78.233) * 43758.5453)) % 1.0;
            const st = (Math.abs(Math.cos(tq * 39.346 + tr * 11.135) * 24634.6345)) % 1.0;
            global.PolyhedronRenderer.drawComponent(ctx, tx, ty, hexRadius * pScale, state?.board?.get(tk)?.color || anim.primaryName, elapsedTime, false, false, 1.0, sp, st);
          });
        }
        const elemInfo = global.BoardOverlayRenderer?._getElemInfo?.(anim.sigil?.element) || { color: anim.primaryColor };
        const activeR = Math.round(hexRadius * 0.60 * Math.max(0.0, 1.0 - p1));
        if (activeR > 1 && global.SigilEmblemRenderer?.renderEmblem) {
          ctx.save(); ctx.translate(vx, vy);
          global.SigilEmblemRenderer.renderEmblem(ctx, elemInfo, null, false, activeR, 'wireframe');
          ctx.restore();
        }
        drawPulse();
      } else {
        const p2 = (t - 0.5) / 0.5, s2 = Math.max(0.0, 1.0 - p2);
        if (global.PolyhedronRenderer?.drawComponent && s2 > 0.01) {
          anim.tiles.forEach(tk => {
            const [tq, tr] = tk.split(',').map(Number);
            const { x: tx, y: ty } = math.hexToScreen(tq, tr, originX, originY, hexRadius);
            const sp = (Math.abs(Math.sin(tq * 12.9898 + tr * 78.233) * 43758.5453)) % 1.0;
            const st = (Math.abs(Math.cos(tq * 39.346 + tr * 11.135) * 24634.6345)) % 1.0;
            global.PolyhedronRenderer.drawComponent(ctx, tx + (vx - tx) * p2, ty + (vy - ty) * p2, hexRadius * pScale * s2, state?.board?.get(tk)?.color || anim.primaryName, elapsedTime, false, false, 1.0, sp, st);
          });
        }
        drawPulse();
        this.drawDoubleTokenBackTiles(options.drawBezelHex, vx, vy, (hexRadius - 1.5) * p2, anim.primaryColor, anim.secondaryColor, borderOp, anim.tokenSpawnTime, anim.tokenIdx || 0, now);
        if (global.PolyhedronRenderer?.drawComponent) {
          global.PolyhedronRenderer.drawComponent(ctx, vx, vy, hexRadius * pScale * p2, 'orange', elapsedTime, false, false, 1.0, anim.seedPhase, anim.seedTilt);
        }
      }
    }

    // 2. Persistent Spell Bonus Tokens on the board (waiting for drift)
    if (Array.isArray(this.persistentSpellTokens) && this.persistentSpellTokens.length > 0) {
      const borderOp = options.ghostBorderOp ?? 1.00;
      this.persistentSpellTokens.forEach((tok, idx) => {
        const { x, y } = math.vertexToScreen(tok.vertex, originX, originY, hexRadius);
        this.drawDoubleTokenBackTiles(options.drawBezelHex, x, y, hexRadius - 1.5, tok.primaryColor, tok.secondaryColor, borderOp, tok.spawnTime, tok.tokenIdx ?? idx, now);
        if (global.PolyhedronRenderer?.drawComponent) {
          global.PolyhedronRenderer.drawComponent(ctx, x, y, hexRadius * pScale, 'orange', elapsedTime, false, false, 1.0, tok.seedPhase ?? 0.5, tok.seedTilt ?? 0.5);
        }
      });
    }

    // 3. Drifting Spell Tokens (sliding to Spell Book button or Score sub-pod)
    if (this.driftingSpellTokens && typeof options.drawBezelHex === 'function') {
      const drift = this.driftingSpellTokens, elapsed = now - drift.startTime;
      let allDone = true;
      const borderOp = options.ghostBorderOp ?? 1.00;

      drift.items.forEach((it, idx) => {
        const itemElapsed = elapsed - (it.delayMs || 0);
        const p = itemElapsed <= 0 ? 0.0 : Math.min(1.0, itemElapsed / it.durationMs);
        if (p < 1.0) allDone = false;
        else if (!it.completed) {
          it.completed = true;
          if (it.destination === 'spellbook') {
            global.AudioSynth?.playDiseaseDestroy?.();
          } else {
            global.AudioSynth?.playScoreTick?.();
            if (global.GameState) {
              global.GameState._creditedOverflowPts = (global.GameState._creditedOverflowPts || 0) + 1;
            }
            global.NativeStatPod?.awardArrivedScorePoint?.(1);
          }
        }
        const s = Math.max(0.0, 1.0 - p);
        if (s > 0.001) {
          const e = p * p * p;
          const cx = it.startX + (it.targetX - it.startX) * e, cy = it.startY + (it.targetY - it.startY) * e;
          this.drawDoubleTokenBackTiles(options.drawBezelHex, cx, cy, (hexRadius - 1.5) * s, it.primaryColor, it.secondaryColor, borderOp, it.spawnTime ?? drift.startTime, it.tokenIdx ?? idx, now);
          if (global.PolyhedronRenderer?.drawComponent) global.PolyhedronRenderer.drawComponent(ctx, cx, cy, hexRadius * pScale * s, 'orange', elapsedTime, false, false, 1.0, it.seedPhase ?? 0.5, it.seedTilt ?? 0.5);
        }
      });
      if (allDone) {
        const cb = drift.onComplete;
        this.driftingSpellTokens = null;
        if (typeof cb === 'function') cb();
      }
    }
  };

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Board_Ripple_Detonation', global.BoardRippleRenderer);
})(typeof window !== 'undefined' ? window : this);
