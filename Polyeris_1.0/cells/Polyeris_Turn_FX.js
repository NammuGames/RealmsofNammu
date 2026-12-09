/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Turn_FX.js - Smooth Glide, Disease Tether, Ripples & Spawn/Despawn FX
 * @description Dedicated turn animation engine for Polyeris:
 *   - Highlights taken move paths, renders ghosted staged tethers & growing live movement tethers
 *     using Puzzle-style shimmering beam (player color outer + white core, no middle ring, joint nodes).
 *   - Smoothly glides the moving CheTo at 2 steps per H-Beat along path waypoints (with diagonal
 *     midpoints and 4-tile Knight bends), emitting ripples as each step is crossed.
 *   - Plays a 3-HB capture despawn pulse (with fading tether) and 3-HB recruit spawn pulse.
 */

(function(global) {
  'use strict';

  const H1_SEC = () => global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
  const H2_SEC = () => global.H_TIMING?.TWO_BEATS_SEC ?? (2 * H1_SEC());
  const H3_SEC = () => global.H_TIMING?.THREE_BEATS_SEC ?? (3 * H1_SEC());
  const H4_SEC = () => global.H_TIMING?.FOUR_BEATS_SEC ?? (4 * H1_SEC());
  const DRIFT_SPEED = () => global.H_TIMING?.DRIFT_PX_PER_SEC ?? (144 / H1_SEC());

  function nowMs() {
    return (typeof performance !== 'undefined') ? performance.now() : Date.now();
  }

  class PolyerisTurnFXClass {
    constructor() {
      this.activeMove = null;      // Active snap-step + optional capture-despawn animation
      this.activeRecruit = null;   // Active recruit/emergency spawn commit animation
      this.spawnPulse = null;      // Non-blocking recruit canvas -> zone spawn pulse
      this.activeCheckmate = null; // Sequential checkmate King capture animation
      this._checkmateQueue = [];
      this._checkmateOnDone = null;
      this.captureSwarms = [];     // Orbiting particle swarms around capture hexes
      this.activeFunnel = null;    // Drifting Bezier stream targeting Right-bar Button 2
      this.pendingPointAdditions = {};
      this.pendingPointDeductions = {};
      this.btn2BounceStartMs = 0;
      this.ripples = [];           // [{ q, r, colorHex, startMs, durationSec, maxRadius, bands, bandSpacing, thickness, alpha0 }]
    }

    isBusy() {
      return !!(this.activeMove || this.activeRecruit || this.activeCheckmate || this.captureSwarms.length > 0 || this.activeFunnel);
    }

    isCaptureFunnelActive() {
      return !!(
        (this.activeMove && this.activeMove.captureSpec && this.activeMove.capStage && this.activeMove.capStage !== 'WAIT') ||
        this.activeCheckmate ||
        this.captureSwarms.length > 0 ||
        this.activeFunnel
      );
    }

    getDisplayPointsOffset(slotIdx) {
      if (slotIdx === null || slotIdx === undefined) return 0;
      return (this.pendingPointAdditions[slotIdx] || 0) - (this.pendingPointDeductions[slotIdx] || 0);
    }

    getBtn2BounceScale() {
      if (!this.btn2BounceStartMs) return 1.0;
      const elapsed = nowMs() - this.btn2BounceStartMs;
      if (elapsed < 0 || elapsed >= 180) { this.btn2BounceStartMs = 0; return 1.0; }
      return 1.0 + 0.14 * Math.sin((elapsed / 180) * Math.PI);
    }

    resetAll() {
      this.activeMove = null;
      this.activeRecruit = null;
      this.spawnPulse = null;
      this.activeCheckmate = null;
      this._checkmateQueue = [];
      this._checkmateOnDone = null;
      this.captureSwarms = [];
      this.activeFunnel = null;
      this.pendingPointAdditions = {};
      this.pendingPointDeductions = {};
      this.btn2BounceStartMs = 0;
      this.ripples = [];
    }

    /**
     * Immediately completes any in-flight move/recruit/checkmate turn animation and fires its callback.
     */
    fastForwardTurnFX() {
      this.captureSwarms = [];
      this.activeFunnel = null;
      this.pendingPointAdditions = {};
      this.pendingPointDeductions = {};
      for (let guard = 0; guard < 8; guard++) {
        if (this.activeMove) {
          const anim = this.activeMove;
          this.activeMove = null;
          if (typeof anim.onComplete === 'function') anim.onComplete();
          continue;
        }
        if (this.activeRecruit) {
          const anim = this.activeRecruit;
          this.activeRecruit = null;
          if (typeof anim.onComplete === 'function') anim.onComplete();
          continue;
        }
        if (this.activeCheckmate) {
          this.activeCheckmate = null;
          this._checkmateQueue = [];
          const cb = this._checkmateOnDone;
          this._checkmateOnDone = null;
          if (typeof cb === 'function') cb();
          continue;
        }
        break;
      }
      this.spawnPulse = null;
    }

    /**
     * Emits a standard expanding ripple matching Puzzle (single profile) & Nyx (NyxBoardFX.triggerSingleRipple):
     *   bands: 1, maxRadius: 360 * (hexRadius/30), speed: 144 (2.5s), thickness: 3 * scale, alpha = (1 - t)^2.
     */
    triggerRippleAtCoord(q, r, colorHex = '#38bdf8', opts = {}) {
      const maxRadius = opts.maxRadius ?? 360;
      const speed = opts.speed ?? 144;
      this.ripples.push({
        q: Number(q) || 0,
        r: Number(r) || 0,
        colorHex: colorHex || '#38bdf8',
        startMs: nowMs(),
        durationSec: opts.durationSec ?? (maxRadius / speed),
        maxRadius,
        bands: opts.bands ?? 1,
        bandSpacing: opts.bandSpacing ?? 22,
        thickness: opts.thickness ?? 3,
        alpha0: opts.alpha0 ?? 1.0
      });
    }

    triggerSnapRipple(q, r, colorHex) {
      // Half of the 144 default speed exclusively for movement step ripples
      this.triggerRippleAtCoord(q, r, colorHex, {
        maxRadius: 360,
        speed: 72,
        bands: 1,
        thickness: 3,
        alpha0: 1.0
      });
    }

    triggerPlacementRipple(tileKey, colorHex) {
      const math = global.PolyerisBoardMath;
      if (!math || !tileKey) return;
      const c = math.parseKey(tileKey);
      this.triggerRippleAtCoord(c.q, c.r, colorHex, {
        maxRadius: 360,
        speed: 144,
        bands: 1,
        thickness: 3,
        alpha0: 1.0
      });
    }

    /**
     * Non-blocking 3-HB spawn pulse matching Puzzle & Nyx standards:
     *   Linear triangle radius (0 -> 34*scale -> 0), fillAlpha 0.6, strokeWidth 3*scale,
     *   piece scales 0 -> 1 on second half (t > 0.5), no ripple fired during spawn.
     */
    playRecruitSpawnPulse(tileKey, pieceType, owner, colorHex = '#fff700', onComplete = null) {
      const math = global.PolyerisBoardMath;
      if (!math || !tileKey) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }
      const c = math.parseKey(tileKey);
      this.spawnPulse = {
        tileKey, q: c.q, r: c.r, pieceType,
        owner: owner ? Object.assign({}, owner) : null,
        colorHex,
        maxRadius: 34,
        startMs: nowMs(),
        durationMs: H3_SEC() * 1000,
        onComplete
      };
    }

    /**
     * Expands an ordered list of tile keys `[k0, k1, ..., kN]` into snap waypoints.
     * Any diagonal step (matching DIAG_DIRS) automatically receives an extra midpoint snap
     * at the shared vertex/seam midpoint between the two tiles.
     */
    _buildSnapWaypoints(pathTiles) {
      const math = global.PolyerisBoardMath;
      if (!math || !Array.isArray(pathTiles) || pathTiles.length === 0) return [];
      const coords = pathTiles.map(k => Object.assign({ key: k }, math.parseKey(k)));
      const out = [{ q: coords[0].q, r: coords[0].r, key: coords[0].key, isMidpoint: false }];

      for (let i = 0; i < coords.length - 1; i++) {
        const a = coords[i];
        const b = coords[i + 1];
        const dq = b.q - a.q;
        const dr = b.r - a.r;
        const isDiag = math.DIAG_DIRS.some(d => d[0] === dq && d[1] === dr);
        if (isDiag) {
          out.push({
            q: (a.q + b.q) * 0.5,
            r: (a.r + b.r) * 0.5,
            key: null,
            isMidpoint: true
          });
        }
        out.push({ q: b.q, r: b.r, key: b.key, isMidpoint: false });
      }
      return out;
    }

    /**
     * Identifies non-collinear bend waypoints along `waypoints` (e.g. Knight hook corner or
     * Pawn forward-diagonal joint), plus forced step-1 En Passant joints for straight 2-step
     * Pawn/Bard moves (`forceStep1Joint`), so connected beam segments meet at a visible node joint.
     */
    _extractBendWaypoints(waypoints, forceStep1Joint = false) {
      const joints = [];
      if (!Array.isArray(waypoints) || waypoints.length < 3) return joints;
      for (let i = 1; i < waypoints.length - 1; i++) {
        const a = waypoints[i - 1], b = waypoints[i], c = waypoints[i + 1];
        const dq1 = b.q - a.q, dr1 = b.r - a.r;
        const dq2 = c.q - b.q, dr2 = c.r - b.r;
        const cross = Math.abs(dq1 * dr2 - dr1 * dq2);
        const dot = dq1 * dq2 + dr1 * dr2;
        if (cross > 1e-4 || dot <= 0 || (forceStep1Joint && i === 1)) {
          joints.push({ stepIdx: i, q: b.q, r: b.r });
        }
      }
      return joints;
    }

    /**
     * Interpolates continuous `(q, r)`, fractional step progress, and DESPAWN ghost fade alpha.
     * Live move tethers never fade out (fadeAlpha = 1.0) so they transition seamlessly into pastMovePaths.
     */
    _getGlideState(anim, now) {
      const wps = anim.waypoints;
      const n = anim.totalSteps;
      if (anim.glideDone) {
        const last = wps[wps.length - 1];
        const t = anim.despawnStartMs ? Math.max(0, Math.min(1, (now - anim.despawnStartMs) / Math.max(16, anim.despawnMs))) : 1;
        return { q: last.q, r: last.r, rawStep: n, fadeAlpha: 1.0, ghostFadeAlpha: Math.max(0.0, 1.0 - t) };
      }
      const rawStep = Math.max(0, Math.min(n, (now - anim.glideStartMs) / Math.max(16, anim.stepMs)));
      const seg = Math.min(n - 1, Math.floor(rawStep));
      const frac = rawStep - seg;
      const a = wps[seg], b = wps[seg + 1];
      return { q: a.q + (b.q - a.q) * frac, r: a.r + (b.r - a.r) * frac, rawStep, fadeAlpha: 1.0, ghostFadeAlpha: 1.0 };
    }

    /**
     * Plays the full turn-commit animation for a staged/NPC/remote move:
     *   1. Highlights the taken path tiles in the player's color.
     *   2. Smoothly glides the real CheTo at 1 step/H-Beat, emitting ripples across waypoints
     *      and growing a player-colored + white-core disease tether (plus ghost tether if local).
     *   3. If capturing, runs a 3-HB despawn pulse on the captured CheTo; live tether persists.
     */
    playMoveCommit(move, onComplete = null, opts = {}) {
      const state = global.PolyerisState;
      const rules = global.PolyerisRules;
      const math = global.PolyerisBoardMath;
      if (!move || !state || !rules || !math) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }

      const fromCell = state.getCell(move.fromKey);
      const owner = state.getPlayer(move.ownerSlot);
      if (!fromCell || !fromCell.piece || !owner) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }

      const pathTiles = rules.getMovePathTiles(move, state);
      const waypoints = this._buildSnapWaypoints(pathTiles);
      if (waypoints.length <= 1) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }

      const colorHex = state.getColorHex(owner.colorKey);
      const movingType = (move.moveMode === 'bard_only') ? 'bard' : fromCell.piece.type;
      const movingHasBard = (move.moveMode === 'pair' && !!fromCell.bard);

      let captureSpec = null;
      const capKey = move.isEnPassant ? move.epCaptureKey : (move.isCapture ? move.toKey : null);
      if (capKey) {
        const capCell = state.getCell(capKey);
        if (capCell?.piece) {
          const capOwner = state.getPlayer(capCell.piece.owner);
          const capCoord = math.parseKey(capKey);
          const epPairedBard = !!(move.isEnPassant && capCell.bard && !capCell.bard.tombStone);
          const capType = epPairedBard ? capCell.bard.type : capCell.piece.type;
          const capBardMode = epPairedBard ? false : !!capCell.bard;
          const capPts = (state.getPieceValue(capType) || 0) + (capBardMode ? ((state.getPieceValue('bard') || 2) + 1) : 0);
          captureSpec = {
            key: capKey, q: capCoord.q, r: capCoord.r,
            pieceType: capType,
            bardMode: capBardMode,
            tombstoned: epPairedBard ? !!capCell.bard.tombStone : !!capCell.piece.tombStone,
            pairedRemaining: epPairedBard ? { pieceType: capCell.piece.type, bardMode: false, owner: capOwner ? Object.assign({}, capOwner) : null } : null,
            owner: capOwner ? Object.assign({}, capOwner) : null,
            colorHex: capOwner ? state.getColorHex(capOwner.colorKey) : '#ff3333',
            points: capPts,
            recipientSlot: owner.slotIdx,
            pointMode: 'add',
            rippleBands: 1
          };
        }
      }

      let originRemaining = null;
      if (move.moveMode === 'piece_only' && fromCell.bard) {
        originRemaining = { pieceType: 'bard', bardMode: false, owner: Object.assign({}, owner) };
      } else if (move.moveMode === 'bard_only' && fromCell.piece) {
        originRemaining = { pieceType: fromCell.piece.type, bardMode: false, owner: Object.assign({}, owner) };
      }

      let secondaryKing = null;
      if (move.isCastling && move.kingFromKey && move.kingToKey) {
        const kCell = state.getCell(move.kingFromKey);
        if (kCell?.piece) {
          const kingWps = this._buildSnapWaypoints([move.kingFromKey, move.kingToKey]);
          if (kingWps.length > 1) {
            secondaryKing = {
              fromKey: move.kingFromKey,
              toKey: move.kingToKey,
              waypoints: kingWps,
              joints: this._extractBendWaypoints(kingWps, false),
              triggeredStep: 0,
              bardMode: !!(kCell.bard && !kCell.bard.tombStone),
              owner: Object.assign({}, owner)
            };
          }
        }
      }

      // 1 step per H-Beat (~303ms/step), capped at 8 H-Beats total glide while keeping all step ripples; Sigil Resonance capture detonation runs 6 H-Beats
      const totalSteps = waypoints.length - 1;
      const baseStepMs = H1_SEC() * 1000;
      const maxMoveMs = 8 * baseStepMs;
      const stepMs = (totalSteps * baseStepMs > maxMoveMs)
        ? (maxMoveMs / totalSteps)
        : baseStepMs;
      const despawnSec = H4_SEC();
      const captureRippleOffset = -0.20;
      const startMs = nowMs();
      const totalGlideMs = totalSteps * stepMs;
      const despawnStartMs = captureSpec
        ? (startMs + Math.max(0, totalGlideMs - 0.5 * baseStepMs))
        : 0;
      this.activeMove = {
        move,
        fromKey: move.fromKey,
        toKey: move.toKey,
        moveMode: move.moveMode,
        owner: Object.assign({}, owner),
        colorHex,
        movingType,
        movingHasBard,
        originRemaining,
        secondaryKing,
        pathTiles,
        waypoints,
        joints: this._extractBendWaypoints(waypoints, !!move.isStep2),
        totalSteps,
        stage: 'GLIDE', // 'GLIDE' | 'CAPTURE'
        glideDone: false,
        capStage: captureSpec ? 'WAIT' : 'NONE', // 'WAIT' | 'DESPAWN' | 'ORBIT_DELAY' | 'FUNNEL' | 'DONE'
        glideStartMs: startMs,
        triggeredStep: 0,
        stepMs,
        showGhostTether: !!opts.showGhostTether,
        ghostAlpha: opts.ghostAlpha ?? 0.55,
        captureSpec,
        despawnStartMs,
        despawnMs: despawnSec * 1000,
        despawnMaxRadius: 50,
        despawnRippleAtT: Math.max(0.5, Math.min(1.0, 1.0 + (captureRippleOffset / Math.max(0.1, despawnSec)))),
        despawnRippleFired: false,
        orbitDelayStartMs: 0,
        orbitDelayMs: H3_SEC() * 1000,
        onComplete
      };
      if (captureSpec && startMs >= despawnStartMs) {
        this.activeMove.capStage = 'DESPAWN';
        this._autoFocusCapButton(captureSpec.recipientSlot);
      }
    }

    _autoFocusCapButton(slotIdx) {
      const ren = global.PolyerisRenderer;
      if (ren && slotIdx !== null && slotIdx !== undefined) {
        ren.capInspectSlot = slotIdx;
      }
      global.PolyerisMenuAndHUD?.syncAll?.();
    }

    _distributeParticlesToRings(N) {
      if (N <= 0) return [];
      const K = Math.ceil(N / 6);
      const B = Math.floor(N / K);
      const R = N % K;
      const ringCounts = [];
      for (let k = 0; k < K; k++) {
        const getsRemainder = k >= (K - R);
        ringCounts.push(B + (getsRemainder ? 1 : 0));
      }
      return ringCounts;
    }

    _spawnCaptureSwarm(q, r, count, colorHex = '#ff3333') {
      if (count <= 0) return;
      const now = nowMs();
      const h1Sec = H1_SEC();
      const ringCounts = this._distributeParticlesToRings(count);
      const K = ringCounts.length;
      const outerDir = 1;

      const rings = ringCounts.map((mCount, k) => {
        const isSameAsOuter = ((K - 1 - k) % 2 === 0);
        const direction = isSameAsOuter ? outerDir : -outerDir;
        const baseRadiusFactor = 1.5 + k * 1.0;
        const speed = (0.5 / h1Sec) / baseRadiusFactor;
        const angleStep = (Math.PI * 2) / Math.max(1, mCount);
        const startPhase = (k * 0.618033) * Math.PI * 2;
        const particles = [];
        for (let i = 0; i < mCount; i++) {
          particles.push({ angleOffset: startPhase + i * angleStep });
        }
        return { ringIndex: k, count: mCount, direction, speed, baseRadiusFactor, particles };
      });

      this.captureSwarms.push({ q, r, count, colorHex: colorHex || '#ff3333', rings, spawnTime: now });
    }

    _tileToScreenPos(renderer, q, r) {
      const math = global.PolyerisBoardMath;
      if (!renderer || !math) return { x: 0, y: 0, hexR: 30 };
      const lp = math.hexToViewScreen(q, r, renderer.originX, renderer.originY, renderer.hexRadius, renderer.viewAngleRad);
      const wm = renderer.engine?.boardFrame?.worldMatrix;
      if (wm) {
        const frameScale = Math.hypot(wm[0], wm[1]) || 1.0;
        return {
          x: wm[0] * lp.x + wm[2] * lp.y + wm[4],
          y: wm[1] * lp.x + wm[3] * lp.y + wm[5],
          hexR: (renderer.hexRadius || 30) * frameScale
        };
      }
      return { x: lp.x, y: lp.y, hexR: renderer.hexRadius || 30 };
    }

    _getBtn2ScreenTarget(renderer) {
      const btn2 = global.PolyerisMenuAndHUD?.rightButtons?.[1];
      const bwm = btn2?.worldMatrix;
      if (bwm) return { x: bwm[4], y: bwm[5] };
      const eng = renderer?.engine || global.HexUIEngine;
      return { x: (eng?.viewWidth || 1920) - 100, y: 220 };
    }

    _startCaptureFunnel(recipientSlot, pointMode, onComplete) {
      if (this.captureSwarms.length === 0) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }
      const ren = global.PolyerisRenderer;
      const target = this._getBtn2ScreenTarget(ren);
      const now = nowMs();
      const h1Ms = H1_SEC() * 1000;
      const h3Ms = H3_SEC() * 1000;
      const streamingParticles = [];
      let globalIndex = 0;

      this.captureSwarms.forEach(swarm => {
        const pos = this._tileToScreenPos(ren, swarm.q, swarm.r);
        swarm.rings.forEach(ring => {
          const rPix = pos.hexR * ring.baseRadiusFactor;
          ring.particles.forEach(p => {
            streamingParticles.push({
              index: globalIndex++,
              vx: pos.x, vy: pos.y, rPix,
              colorHex: swarm.colorHex || '#ff3333',
              spawnTime: swarm.spawnTime,
              angleOffset: p.angleOffset,
              direction: ring.direction,
              angularSpeed: ring.speed,
              targetX: target.x, targetY: target.y,
              delayMs: 0, launched: false, arrived: false
            });
          });
        });
      });

      const totalCount = streamingParticles.length;
      const stepMs = totalCount > 1 ? Math.min(h1Ms, h3Ms / (totalCount - 1)) : 0;
      streamingParticles.forEach((p, idx) => { p.delayMs = idx * stepMs; });

      this.captureSwarms = [];
      this.activeFunnel = {
        startTime: now,
        speed: DRIFT_SPEED(),
        recipientSlot,
        pointMode: pointMode || 'add',
        particles: streamingParticles,
        onComplete
      };
    }

    playPendingCheckmates(state, onComplete = null) {
      const list = Array.isArray(state?._pendingCheckmateCaptures)
        ? state._pendingCheckmateCaptures.splice(0)
        : [];
      if (list.length === 0) {
        if (typeof onComplete === 'function') onComplete();
        return false;
      }
      for (let i = 0; i < list.length; i++) {
        const ent = list[i];
        const rs = ent.displayRecipientSlot;
        if (rs !== null && rs !== undefined && ent.points > 0) {
          this.pendingPointDeductions[rs] = (this.pendingPointDeductions[rs] || 0) + ent.points;
        }
      }
      this._checkmateQueue = list;
      this._checkmateOnDone = onComplete;
      this._startNextCheckmate();
      return true;
    }

    _startNextCheckmate() {
      const math = global.PolyerisBoardMath;
      if (!this._checkmateQueue.length) {
        this.activeCheckmate = null;
        const cb = this._checkmateOnDone;
        this._checkmateOnDone = null;
        if (typeof cb === 'function') cb();
        return;
      }
      const next = this._checkmateQueue.shift();
      if (next.kind === 'queen_succession') {
        this.activeCheckmate = null;
        this.playRecruitCommit({
          ownerSlot: next.victimSlot,
          tileKey: next.key,
          chosenType: 'king',
          bardMode: !!next.bardMode,
          isEmergencyRescue: true,
          isQueenSuccession: true
        }, () => {
          this._startNextCheckmate();
        }, { playFullSpawn: true });
        return;
      }
      const coord = math ? math.parseKey(next.key) : { q: 0, r: 0 };
      const despawnSec = H4_SEC();
      if (next.displayRecipientSlot !== null && next.displayRecipientSlot !== undefined) {
        this._autoFocusCapButton(next.displayRecipientSlot);
      }
      this.activeCheckmate = {
        stage: 'DESPAWN',
        captureSpec: {
          key: next.key,
          q: coord.q, r: coord.r,
          pieceType: next.pieceType || 'king',
          bardMode: !!next.bardMode,
          tombstoned: !!next.tombstoned,
          owner: next.owner,
          colorHex: next.colorHex || '#ff3333',
          points: (next.points !== undefined && next.points !== null) ? next.points : 9,
          recipientSlot: next.displayRecipientSlot,
          pointMode: 'deduct',
          rippleBands: 3
        },
        despawnStartMs: nowMs(),
        despawnMs: despawnSec * 1000,
        despawnMaxRadius: 50,
        despawnRippleAtT: Math.max(0.5, Math.min(1.0, 1.0 + (-0.20 / Math.max(0.1, despawnSec)))),
        despawnRippleFired: false,
        orbitDelayStartMs: 0,
        orbitDelayMs: H3_SEC() * 1000
      };
    }

    /**
     * Plays the recruit / emergency-king commit FX (with optional spawn pulse for NPC/remote turns)
     * and simple placement ripple, then fires `onComplete()`.
     */
    playRecruitCommit(recruitSpec, onComplete = null, opts = {}) {
      const state = global.PolyerisState;
      const math = global.PolyerisBoardMath;
      if (!recruitSpec || !state || !math || !recruitSpec.tileKey) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }

      const ownerSlot = recruitSpec.ownerSlot ?? state.getCurrentSlot();
      const owner = state.getPlayer(ownerSlot);
      const colorHex = owner ? state.getColorHex(owner.colorKey) : '#fff700';
      const c = math.parseKey(recruitSpec.tileKey);
      const playFullSpawn = !!opts.playFullSpawn;

      if (!playFullSpawn) {
        // Local player already saw the Recruit Canvas spawn pulse; commit right after ripple trigger
        this.triggerPlacementRipple(recruitSpec.tileKey, colorHex);
        if (recruitSpec.isEmergencyRescue) global.AudioSynth?.playReward?.();
        else global.AudioSynth?.playConfirm?.();
        if (typeof onComplete === 'function') onComplete();
        return;
      }

      this.activeRecruit = {
        tileKey: recruitSpec.tileKey,
        q: c.q,
        r: c.r,
        pieceType: recruitSpec.chosenType || 'pawn',
        bardMode: !!recruitSpec.bardMode,
        owner: owner ? Object.assign({}, owner) : null,
        colorHex,
        maxRadius: 34,
        isEmergencyRescue: !!recruitSpec.isEmergencyRescue,
        isQueenSuccession: !!recruitSpec.isQueenSuccession,
        startMs: nowMs(),
        durationMs: H3_SEC() * 1000,
        onComplete
      };
    }

    /**
     * Returns true if the static board CheTo on `tileKey` should be hidden because
     * PolyerisTurnFX is currently stepping or despawning it.
     */
    isTileHidden(tileKey) {
      if (!tileKey) return false;
      if (this.activeMove) {
        if (tileKey === this.activeMove.fromKey && !this.activeMove.originRemaining) return true;
        if (this.activeMove.secondaryKing && tileKey === this.activeMove.secondaryKing.fromKey) return true;
        const capActive = !!(this.activeMove.capStage && this.activeMove.capStage !== 'WAIT' && this.activeMove.capStage !== 'NONE');
        if (capActive && this.activeMove.captureSpec?.key === tileKey && !this.activeMove.captureSpec?.pairedRemaining) return true;
      }
      return false;
    }

    /**
     * For paired Bard splits (`piece_only` / `bard_only`) or En Passant captures leaving the partner intact,
     * returns the surviving piece to render on `tileKey` while the captured/moving piece animates separately.
     */
    getOriginOverride(tileKey) {
      if (this.activeMove && tileKey === this.activeMove.fromKey && this.activeMove.originRemaining) {
        return this.activeMove.originRemaining;
      }
      const capActive = !!(this.activeMove?.capStage && this.activeMove.capStage !== 'WAIT' && this.activeMove.capStage !== 'NONE');
      if (this.activeMove && capActive && tileKey === this.activeMove.captureSpec?.key && this.activeMove.captureSpec?.pairedRemaining) {
        return this.activeMove.captureSpec.pairedRemaining;
      }
      if (this.activeRecruit?.isQueenSuccession && tileKey === this.activeRecruit.tileKey && this.activeRecruit.owner) {
        return { pieceType: 'queen', bardMode: !!this.activeRecruit.bardMode, owner: this.activeRecruit.owner };
      }
      if (Array.isArray(this._checkmateQueue) && this._checkmateQueue.length > 0) {
        const qSucc = this._checkmateQueue.find(e => e && e.kind === 'queen_succession' && e.key === tileKey);
        if (qSucc && qSucc.owner) {
          return { pieceType: 'queen', bardMode: !!qSucc.bardMode, owner: qSucc.owner };
        }
      }
      return null;
    }

    _tickCaptureLifecycle(holder, now, onFinished) {
      const cap = holder?.captureSpec;
      if (!cap) { if (typeof onFinished === 'function') onFinished(); return; }

      if (holder.stage === 'DESPAWN') {
        const t = Math.max(0, Math.min(1, (now - holder.despawnStartMs) / Math.max(16, holder.despawnMs)));
        if (!holder.despawnRippleFired && t >= (holder.despawnRippleAtT ?? 0.89)) {
          holder.despawnRippleFired = true;
          this.triggerRippleAtCoord(cap.q, cap.r, cap.colorHex, {
            maxRadius: 360, speed: 144, bands: cap.rippleBands || 1, bandSpacing: 22, thickness: 3, alpha0: 1.0
          });
          global.AudioSynth?.playDamage?.();
          if (cap.points > 0) this._spawnCaptureSwarm(cap.q, cap.r, cap.points, cap.colorHex);
        }
        if (t >= 1.0) {
          if (cap.points > 0 && this.captureSwarms.length > 0) {
            holder.stage = 'ORBIT_DELAY';
            holder.orbitDelayStartMs = now;
            holder.orbitDelayMs = holder.orbitDelayMs || (H3_SEC() * 1000);
          } else {
            if (typeof onFinished === 'function') onFinished();
          }
        }
      } else if (holder.stage === 'ORBIT_DELAY') {
        if ((now - holder.orbitDelayStartMs) >= holder.orbitDelayMs) {
          holder.stage = 'FUNNEL';
          this._startCaptureFunnel(cap.recipientSlot, cap.pointMode || 'add', onFinished);
        }
      }
    }

    _updateActiveFunnel(now) {
      if (!this.activeFunnel) return;
      const stream = this.activeFunnel;
      const ren = global.PolyerisRenderer;
      const elapsedStreamMs = now - stream.startTime;
      const h2Sec = H2_SEC();
      const target = this._getBtn2ScreenTarget(ren);
      const speed = stream.speed || DRIFT_SPEED();
      let allDone = true;

      for (let i = 0; i < stream.particles.length; i++) {
        const p = stream.particles[i];
        p.targetX = target.x;
        p.targetY = target.y;
        if (elapsedStreamMs < p.delayMs) {
          allDone = false;
          continue;
        }
        if (!p.launched) {
          p.launched = true;
          const launchElapsedSec = ((stream.startTime + p.delayMs) - p.spawnTime) * 0.001;
          const burstEase = Math.sin(Math.min(1.0, Math.max(0.0, launchElapsedSec / h2Sec)) * Math.PI * 0.5);
          const angle = p.angleOffset + p.direction * p.angularSpeed * launchElapsedSec;
          const rCur = p.rPix * burstEase;
          p.startX = p.vx + Math.cos(angle) * rCur;
          p.startY = p.vy + Math.sin(angle) * rCur;
          const dx = p.targetX - p.startX, dy = p.targetY - p.startY;
          const dist = Math.hypot(dx, dy);
          p.flightDurationMs = Math.max(300, (dist / Math.max(1, speed)) * 1000);
          const flightSec = p.flightDurationMs * 0.001;
          const tx = -Math.sin(angle) * p.direction, ty = Math.cos(angle) * p.direction;
          const tangLen = (rCur * p.angularSpeed * flightSec) / 3.0;
          p.ctrl1X = p.startX + tx * tangLen;
          p.ctrl1Y = p.startY + ty * tangLen;
          const nx = -dy / (dist || 1), ny = dx / (dist || 1);
          const archOffset = Math.min(90, dist * 0.25) * ((p.index % 2 === 0) ? 1 : -1);
          const p2X = p.startX + dx * 0.28, p2Y = p.startY + dy * 0.28;
          p.ctrl2X = p2X + nx * archOffset;
          p.ctrl2Y = Math.min(p2Y - Math.abs(archOffset) * 0.4, p2Y + ny * archOffset);
        }
        const u = Math.min(1.0, (elapsedStreamMs - p.delayMs) / Math.max(16, p.flightDurationMs));
        if (u < 1.0) {
          allDone = false;
        } else if (!p.arrived) {
          p.arrived = true;
          if (global.AudioSynth?.playScoreTick) global.AudioSynth.playScoreTick();
          this.btn2BounceStartMs = now;
          const slot = stream.recipientSlot;
          if (slot !== null && slot !== undefined) {
            if (stream.pointMode === 'deduct') {
              this.pendingPointDeductions[slot] = Math.max(0, (this.pendingPointDeductions[slot] || 0) - 1);
            } else {
              this.pendingPointAdditions[slot] = (this.pendingPointAdditions[slot] || 0) + 1;
            }
          }
        }
      }

      if (allDone) {
        const cb = stream.onComplete;
        this.activeFunnel = null;
        if (typeof cb === 'function') cb();
      }
    }

    update(_dt) {
      const now = nowMs();

      const btn2 = global.PolyerisMenuAndHUD?.rightButtons?.[1];
      if (btn2) btn2.scale = 1.09 * this.getBtn2BounceScale();

      // 1. Update non-blocking Recruit Canvas spawn pulse
      if (this.spawnPulse) {
        if (now - this.spawnPulse.startMs >= this.spawnPulse.durationMs) {
          const cb = this.spawnPulse.onComplete;
          this.spawnPulse = null;
          if (typeof cb === 'function') cb();
        }
      }

      // 2. Update active recruit commit (NPC / online replay: 3-HB spawn pulse -> placement ripple at completion)
      if (this.activeRecruit) {
        if (now - this.activeRecruit.startMs >= this.activeRecruit.durationMs) {
          const rec = this.activeRecruit;
          this.activeRecruit = null;
          this.triggerPlacementRipple(rec.tileKey, rec.colorHex);
          if (rec.isEmergencyRescue) global.AudioSynth?.playReward?.();
          else global.AudioSynth?.playConfirm?.();
          if (typeof rec.onComplete === 'function') rec.onComplete();
        }
      }

      // 3. Update active smooth-gliding move + Sigil Resonance capture lifecycle
      if (this.activeMove) {
        const anim = this.activeMove;
        if (!anim.glideDone) {
          const rawStep = (now - anim.glideStartMs) / Math.max(16, anim.stepMs);
          const reached = Math.min(anim.totalSteps, Math.floor(rawStep));
          while (anim.triggeredStep < reached) {
            anim.triggeredStep++;
            const wp = anim.waypoints[anim.triggeredStep];
            this.triggerSnapRipple(wp.q, wp.r, anim.colorHex);
            global.AudioSynth?.playMove?.();
          }
          const sk = anim.secondaryKing;
          if (sk?.waypoints?.length > 1) {
            const gFrac = Math.min(1.0, Math.max(0.0, rawStep / Math.max(1, anim.totalSteps)));
            const skReached = Math.min(sk.waypoints.length - 1, Math.floor(gFrac * (sk.waypoints.length - 1)));
            while ((sk.triggeredStep || 0) < skReached) {
              sk.triggeredStep = (sk.triggeredStep || 0) + 1;
              const kwp = sk.waypoints[sk.triggeredStep];
              this.triggerSnapRipple(kwp.q, kwp.r, anim.colorHex);
            }
          }
          if (rawStep >= anim.totalSteps) {
            anim.glideDone = true;
            anim.stage = anim.captureSpec ? 'CAPTURE' : 'DONE';
          }
        }

        if (anim.captureSpec) {
          if (anim.capStage === 'WAIT' && now >= anim.despawnStartMs) {
            anim.capStage = 'DESPAWN';
            this._autoFocusCapButton(anim.captureSpec.recipientSlot);
          }
          if (anim.capStage !== 'WAIT' && anim.capStage !== 'DONE') {
            anim.stage = anim.capStage;
            this._tickCaptureLifecycle(anim, now, () => {
              anim.capStage = 'DONE';
            });
            anim.capStage = (anim.capStage === 'DONE') ? 'DONE' : anim.stage;
          }
          if (anim.glideDone && anim.capStage === 'DONE') {
            const cb = anim.onComplete;
            const rs = anim.captureSpec?.recipientSlot;
            if (rs !== null && rs !== undefined) delete this.pendingPointAdditions[rs];
            this.captureSwarms = [];
            this.activeMove = null;
            if (typeof cb === 'function') cb();
          }
        } else if (anim.glideDone) {
          const cb = anim.onComplete;
          this.activeMove = null;
          if (typeof cb === 'function') cb();
        }
      }

      // 3b. Sequential Checkmate King capture lifecycle
      if (this.activeCheckmate) {
        const cm = this.activeCheckmate;
        this._tickCaptureLifecycle(cm, now, () => {
          this.captureSwarms = [];
          this.activeCheckmate = null;
          this._startNextCheckmate();
        });
      }

      // 3c. Streaming particles to Button 2
      if (this.activeFunnel) {
        this._updateActiveFunnel(now);
      }

      // 4. Prune finished ripples
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const rp = this.ripples[i];
        if (((now - rp.startMs) * 0.001) >= Math.max(0.016, rp.durationSec)) {
          this.ripples.splice(i, 1);
        }
      }
    }

    _drawPulseDisc(ctx, x, y, r, colorHex, scale, fillAlpha = 0.6) {
      if (r <= 0.5) return;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = colorHex;
      ctx.globalAlpha = fillAlpha;
      ctx.fill();
      ctx.lineWidth = Math.max(1.0, 3 * scale);
      ctx.strokeStyle = colorHex;
      ctx.globalAlpha = 1.0;
      ctx.stroke();
      ctx.restore();
    }

    _drawTetherNode(ctx, pt, colorHex, scale, time, idx, alpha) {
      if (!pt || alpha <= 0.005) return;
      const pulse = 1.0 + 0.12 * Math.sin(time * 3.0 + idx);
      const outerR = 9.6 * scale * pulse;
      const ringR = 7.7 * scale * pulse;
      const coreR = 3.5 * scale * pulse;
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, outerR, 0, Math.PI * 2);
      ctx.fillStyle = colorHex;
      ctx.globalAlpha = 0.35 * alpha;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = colorHex;
      ctx.lineWidth = Math.max(1.0, 2.0 * scale);
      ctx.globalAlpha = 0.90 * alpha;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, coreR, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = alpha;
      ctx.fill();
      ctx.restore();
    }

    /**
     * Draws a Puzzle-style disease connection polyline (no middle oval ring) using the acting
     * player's color as outer glow/sheath + crisp white core + matching socket nodes.
     */
    _drawDiseaseTether(ctx, pts, colorHex, scale, time, alpha = 1.0) {
      if (!pts || pts.length < 2 || alpha <= 0.005) return;
      const shimmer = Math.sin(time * 26) * 0.8 + Math.cos(time * 42) * 0.4;
      const coreWidth = Math.max(0.8, (2.0 + shimmer * 0.5) * scale);
      const glowWidth = Math.max(1.8, (8.0 + shimmer * 1.5) * scale);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);

      ctx.strokeStyle = colorHex;
      ctx.lineWidth = glowWidth;
      ctx.globalAlpha = 0.45 * alpha;
      ctx.stroke();

      ctx.lineWidth = Math.max(1.2, glowWidth * 0.52);
      ctx.globalAlpha = 0.85 * alpha;
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = coreWidth;
      ctx.globalAlpha = alpha;
      ctx.stroke();
      ctx.restore();

      for (let i = 0; i < pts.length; i++) {
        this._drawTetherNode(ctx, pts[i], colorHex, scale, time, i, alpha);
      }
    }

    /**
     * Lower FX pass (rendered after tiles/cursor, before all CheTos):
     *   - Active single taken move path highlight
     *   - Expanding ripples
     *   - Staged ghost tether & live growing movement tether (over tiles, under all CheTos)
     */
    renderUnderChetos(ctx, renderer, state, math, cState, bz, effR) {
      if (!ctx || !renderer || !state || !math) return;
      const now = nowMs();
      const time = now * 0.001;
      const scale = renderer.hexRadius / 30;
      const tBgOp = cState.tileBgOpacity ?? 0.20;
      const tBorderOp = cState.tileBorderOpacity ?? 0.60;
      const backBgOp = Math.min(1.0, tBgOp + 0.20);
      const backBorderOp = Math.min(1.0, tBorderOp + 0.20);

      // 1. Highlight the single taken move path in the acting player's color
      if (this.activeMove?.pathTiles?.length) {
        const anim = this.activeMove;
        const hlKeys = anim.secondaryKing
          ? anim.pathTiles.concat([anim.secondaryKing.fromKey, anim.secondaryKing.toKey])
          : anim.pathTiles;
        for (let i = 0; i < hlKeys.length; i++) {
          const tk = hlKeys[i];
          if (!state.tiles.has(tk)) continue;
          const t = state.tiles.get(tk);
          const pt = math.hexToViewScreen(t.q, t.r, renderer.originX, renderer.originY, renderer.hexRadius, renderer.viewAngleRad);
          renderer._drawBezelHex(ctx, pt.x, pt.y, effR, anim.colorHex, backBgOp, backBorderOp, cState, bz, 1.0);
        }
      }

      // 2. Render expanding concentric ripples in rotated view-screen space
      if (this.ripples.length > 0) {
        for (let i = 0; i < this.ripples.length; i++) {
          const rp = this.ripples[i];
          const t = Math.max(0.001, (now - rp.startMs) * 0.001) / Math.max(0.016, rp.durationSec);
          if (t >= 1.0) continue;

          const pt = math.hexToViewScreen(rp.q, rp.r, renderer.originX, renderer.originY, renderer.hexRadius, renderer.viewAngleRad);
          const maxR = rp.maxRadius * scale;
          const spacing = rp.bandSpacing * scale;
          const thick = Math.max(1.0, rp.thickness * scale);
          const leadR = t * maxR;
          const baseAlpha = rp.alpha0 * Math.pow(1.0 - t, 2);
          if (baseAlpha <= 0.005 || leadR <= 0.5) continue;

          ctx.save();
          ctx.strokeStyle = rp.colorHex;
          ctx.lineWidth = thick;
          for (let b = rp.bands - 1; b >= 0; b--) {
            const bandR = leadR - (b * spacing);
            if (bandR <= 1.0) continue;
            const bandA = Math.max(0, Math.min(1, baseAlpha * (1.0 - (b / rp.bands) * 0.72)));
            if (bandA <= 0.005) continue;
            ctx.globalAlpha = bandA;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, bandR, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 3a. Persisted Past-Move Tether Lines (1 per player until their next move, rendered over past-move tiles)
      const projCoord = (q, r) => math.hexToViewScreen(q, r, renderer.originX, renderer.originY, renderer.hexRadius, renderer.viewAngleRad);
      const drawTileTether = (tileList, hasJoint, colHex, alpha) => {
        if (!Array.isArray(tileList) || tileList.length < 2) return;
        const wps = this._buildSnapWaypoints(tileList);
        if (wps.length < 2) return;
        const joints = this._extractBendWaypoints(wps, !!hasJoint);
        const pts = [projCoord(wps[0].q, wps[0].r)];
        for (let j = 0; j < joints.length; j++) pts.push(projCoord(joints[j].q, joints[j].r));
        pts.push(projCoord(wps[wps.length - 1].q, wps[wps.length - 1].r));
        this._drawDiseaseTether(ctx, pts, colHex, scale, time, alpha);
      };
      const zoneAlpha = renderer.getZoneLayerAlpha?.() ?? 1.0;
      if (zoneAlpha > 0.001 && Array.isArray(state.pastMovePaths) && state.pastMovePaths.length > 0) {
        const sortedPast = state.pastMovePaths.slice().sort((a, b) => (a.seq || 0) - (b.seq || 0));
        for (let i = 0; i < sortedPast.length; i++) {
          const ent = sortedPast[i];
          if (!ent) continue;
          const colHex = ent.colorHex || '#ffffff';
          drawTileTether(ent.tiles, ent.hasStepJoint, colHex, zoneAlpha);
          if (Array.isArray(ent.extraPaths)) {
            for (let p = 0; p < ent.extraPaths.length; p++) {
              drawTileTether(ent.extraPaths[p], false, colHex, zoneAlpha);
            }
          }
        }
      }

      // 3b. Staged local ghost tether (fades in when Place is pressed, never shown for opponents)
      if (!this.activeMove && renderer.stagedMove && renderer.stagedTetherAlpha > 0.001) {
        const mv = renderer.stagedMove;
        const owner = state.getPlayer(mv.ownerSlot);
        const rules = global.PolyerisRules;
        if (owner && rules) {
          const colHex = state.getColorHex(owner.colorKey);
          const pTiles = rules.getMovePathTiles(mv, state);
          drawTileTether(pTiles, mv.isStep2, colHex, 0.55 * renderer.stagedTetherAlpha);
          if (mv.isCastling && mv.kingFromKey && mv.kingToKey) {
            drawTileTether([mv.kingFromKey, mv.kingToKey], false, colHex, 0.55 * renderer.stagedTetherAlpha);
          }
        }
      }

      // 3c. Active move tethers (optional local ghost tether + persistent full-color growing live tether)
      if (this.activeMove) {
        const anim = this.activeMove;
        const gs = this._getGlideState(anim, now);
        const drawTrackTethers = (wps, joints, trackRawStep, trackCoord) => {
          if (!Array.isArray(wps) || wps.length < 2) return;
          const p0 = projCoord(wps[0].q, wps[0].r);
          const pDest = projCoord(wps[wps.length - 1].q, wps[wps.length - 1].r);

          if (anim.showGhostTether && (anim.ghostAlpha * gs.ghostFadeAlpha) > 0.005) {
            const ghostPts = [p0];
            for (let i = 0; i < joints.length; i++) ghostPts.push(projCoord(joints[i].q, joints[i].r));
            ghostPts.push(pDest);
            this._drawDiseaseTether(ctx, ghostPts, anim.colorHex, scale, time, anim.ghostAlpha * gs.ghostFadeAlpha);
          }

          const curPt = projCoord(trackCoord.q, trackCoord.r);
          if (Math.hypot(curPt.x - p0.x, curPt.y - p0.y) > 0.8) {
            const livePts = [p0];
            for (let i = 0; i < joints.length; i++) {
              if (trackRawStep > joints[i].stepIdx) {
                livePts.push(projCoord(joints[i].q, joints[i].r));
              }
            }
            livePts.push(curPt);
            this._drawDiseaseTether(ctx, livePts, anim.colorHex, scale, time, 1.0);
          }
        };

        drawTrackTethers(anim.waypoints, anim.joints, gs.rawStep, gs);

        const sk = anim.secondaryKing;
        if (sk?.waypoints?.length > 1) {
          const skTotal = sk.waypoints.length - 1;
          const gFrac = Math.min(1.0, Math.max(0.0, gs.rawStep / Math.max(1, anim.totalSteps)));
          const skRaw = gFrac * skTotal;
          const skIdx = Math.min(skTotal - 1, Math.floor(skRaw));
          const skLocalT = Math.min(1.0, Math.max(0.0, skRaw - skIdx));
          const wa = sk.waypoints[skIdx], wb = sk.waypoints[skIdx + 1];
          drawTrackTethers(sk.waypoints, sk.joints || [], skRaw, {
            q: wa.q + (wb.q - wa.q) * skLocalT,
            r: wa.r + (wb.r - wa.r) * skLocalT
          });
        }
      }
    }

    _renderCaptureDetonation(ctx, renderer, state, math, cState, bz, effR, holder, now, scale, pulseRad) {
      const chetoRender = global.ChetoRenderer;
      const isDespawn = (holder?.capStage ? holder.capStage === 'DESPAWN' : holder?.stage === 'DESPAWN');
      if (!holder || !isDespawn || !holder.captureSpec || !chetoRender) return;
      const cap = holder.captureSpec;
      const t = Math.max(0, Math.min(1, (now - holder.despawnStartMs) / Math.max(16, holder.despawnMs)));
      const pt = math.hexToViewScreen(cap.q, cap.r, renderer.originX, renderer.originY, renderer.hexRadius, renderer.viewAngleRad);
      const pulseR = pulseRad(t, (holder.despawnMaxRadius || 50) * scale);
      const shrink = (t <= 0.5) ? 1.0 : Math.max(0.0, 1.0 - (t - 0.5) / 0.5);

      if (shrink > 0.01 && cap.owner) {
        renderer.drawChetoForwardChevron?.(ctx, pt.x, pt.y, effR * shrink, cap.pieceType, !!cap.bardMode, !!cap.tombstoned, cap.owner, state, cState, bz, math, shrink);
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.scale(shrink, shrink);
        chetoRender.renderCheto(ctx, 0, 0, effR, cap.pieceType, {
          activeBaseShape: cap.owner.shapeKey || 'triangle',
          baseOrientation: cap.owner.orientation || 'pointy',
          chetoColor: cap.owner.colorKey || 'shift',
          tombstoned: !!cap.tombstoned,
          bardMode: !!cap.bardMode
        });
        ctx.restore();
      }
      this._drawPulseDisc(ctx, pt.x, pt.y, pulseR, cap.colorHex, scale, 0.6);
    }

    /**
     * Upper FX pass (rendered ON TOP of all live board CheTos):
     *   - Capture Sigil-Resonance detonation (shrinking captured CheTo + 50px pulse disc, under attacker)
     *   - Moving/landed real CheTo snapping step-by-step (layered on top of other CheTos)
     *   - Recruit / Emergency spawn pulse
     */
    renderOverChetos(ctx, renderer, state, math, cState, bz, effR) {
      const chetoRender = global.ChetoRenderer;
      if (!ctx || !renderer || !math || !chetoRender) return;
      const now = nowMs();

      const scale = renderer.hexRadius / 30;
      const pulseRad = (t, maxR) => (t <= 0.5 ? (t / 0.5) * maxR : (1.0 - (t - 0.5) / 0.5) * maxR);

      // 1a. Capture detonation & Checkmate King capture detonation layered UNDER the attacking CheTo
      if (this.activeMove && this.activeMove.capStage === 'DESPAWN' && this.activeMove.captureSpec) {
        this._renderCaptureDetonation(ctx, renderer, state, math, cState, bz, effR, this.activeMove, now, scale, pulseRad);
      }
      if (this.activeCheckmate && this.activeCheckmate.stage === 'DESPAWN') {
        this._renderCaptureDetonation(ctx, renderer, state, math, cState, bz, effR, this.activeCheckmate, now, scale, pulseRad);
      }

      // 1b. Active move: stepping/landed real CheTo layered on top
      if (this.activeMove) {
        const anim = this.activeMove;

        const gs = this._getGlideState(anim, now);
        const pt = math.hexToViewScreen(gs.q, gs.r, renderer.originX, renderer.originY, renderer.hexRadius, renderer.viewAngleRad);
        renderer.drawChetoForwardChevron?.(ctx, pt.x, pt.y, effR, anim.movingType, !!anim.movingHasBard, false, anim.owner, state, cState, bz, math, 1.0);
        chetoRender.renderCheto(ctx, pt.x, pt.y, effR, anim.movingType, {
          activeBaseShape: anim.owner.shapeKey || 'triangle',
          baseOrientation: anim.owner.orientation || 'pointy',
          chetoColor: anim.owner.colorKey || 'shift',
          bardMode: !!anim.movingHasBard
        });

        const sk = anim.secondaryKing;
        if (sk?.waypoints?.length > 1) {
          const gFrac = Math.min(1.0, Math.max(0.0, (now - anim.glideStartMs) / Math.max(16, anim.totalSteps * anim.stepMs)));
          const raw = gFrac * (sk.waypoints.length - 1);
          const idx = Math.min(sk.waypoints.length - 2, Math.floor(raw));
          const localT = Math.min(1.0, Math.max(0.0, raw - idx));
          const wa = sk.waypoints[idx], wb = sk.waypoints[idx + 1];
          const kPt = math.hexToViewScreen(wa.q + (wb.q - wa.q) * localT, wa.r + (wb.r - wa.r) * localT, renderer.originX, renderer.originY, renderer.hexRadius, renderer.viewAngleRad);
          renderer.drawChetoForwardChevron?.(ctx, kPt.x, kPt.y, effR, 'king', !!sk.bardMode, false, sk.owner, state, cState, bz, math, 1.0);
          chetoRender.renderCheto(ctx, kPt.x, kPt.y, effR, 'king', {
            activeBaseShape: sk.owner.shapeKey || 'triangle',
            baseOrientation: sk.owner.orientation || 'pointy',
            chetoColor: sk.owner.colorKey || 'shift',
            bardMode: !!sk.bardMode
          });
        }
      }

      // 1c. Fallback Queen visual if double-checkmate deleted a queued Queen Succession tile from state.board
      if (Array.isArray(this._checkmateQueue)) {
        for (let qi = 0; qi < this._checkmateQueue.length; qi++) {
          const qs = this._checkmateQueue[qi];
          if (qs?.kind === 'queen_succession' && qs.owner && !state.board.has(qs.key)) {
            const qCoord = math.parseKey(qs.key);
            const qPt = math.hexToViewScreen(qCoord.q, qCoord.r, renderer.originX, renderer.originY, renderer.hexRadius, renderer.viewAngleRad);
            renderer.drawChetoForwardChevron?.(ctx, qPt.x, qPt.y, effR, 'queen', !!qs.bardMode, false, qs.owner, state, cState, bz, math, 1.0);
            chetoRender.renderCheto(ctx, qPt.x, qPt.y, effR, 'queen', {
              activeBaseShape: qs.owner.shapeKey || 'triangle',
              baseOrientation: qs.owner.orientation || 'pointy',
              chetoColor: qs.owner.colorKey || 'shift',
              bardMode: !!qs.bardMode
            });
          }
        }
      }

      // 2. Recruit spawn pulse (standard 3-HB 34px linear triangle pulse, matching Puzzle & Nyx)
      const sp = this.activeRecruit || this.spawnPulse;
      if (sp) {
        if (sp.isQueenSuccession && sp.owner && !state.board.has(sp.tileKey)) {
          const basePt = math.hexToViewScreen(sp.q, sp.r, renderer.originX, renderer.originY, renderer.hexRadius, renderer.viewAngleRad);
          renderer.drawChetoForwardChevron?.(ctx, basePt.x, basePt.y, effR, 'queen', !!sp.bardMode, false, sp.owner, state, cState, bz, math, 1.0);
          chetoRender.renderCheto(ctx, basePt.x, basePt.y, effR, 'queen', {
            activeBaseShape: sp.owner.shapeKey || 'triangle',
            baseOrientation: sp.owner.orientation || 'pointy',
            chetoColor: sp.owner.colorKey || 'shift',
            bardMode: !!sp.bardMode
          });
        }
        const t = Math.max(0, Math.min(1, (now - sp.startMs) / Math.max(16, sp.durationMs)));
        const pt = math.hexToViewScreen(sp.q, sp.r, renderer.originX, renderer.originY, renderer.hexRadius, renderer.viewAngleRad);
        const pulseR = pulseRad(t, (sp.maxRadius || 34) * scale);
        const grow = (t <= 0.5) ? 0.0 : (t - 0.5) / 0.5;

        if (grow > 0.01 && sp.owner) {
          renderer.drawChetoForwardChevron?.(ctx, pt.x, pt.y, effR * grow, sp.pieceType, !!sp.bardMode, false, sp.owner, state, cState, bz, math, grow);
          ctx.save();
          ctx.translate(pt.x, pt.y);
          ctx.scale(grow, grow);
          chetoRender.renderCheto(ctx, 0, 0, effR, sp.pieceType, {
            activeBaseShape: sp.owner.shapeKey || 'triangle',
            baseOrientation: sp.owner.orientation || 'pointy',
            chetoColor: sp.owner.colorKey || 'shift',
            bardMode: !!sp.bardMode
          });
          ctx.restore();
        }
        this._drawPulseDisc(ctx, pt.x, pt.y, pulseR, sp.colorHex, scale, 0.6);
      }
    }

    _drawParticleComet(ctx, px, py, ux, uy, tailLen, ballR, tailW, tailAlpha, color = '#ff3333') {
      const prevAlpha = ctx.globalAlpha;
      const nx = -uy, ny = ux;
      ctx.beginPath();
      ctx.moveTo(px - ux * tailLen, py - uy * tailLen);
      ctx.lineTo(px + nx * tailW, py + ny * tailW);
      ctx.lineTo(px - nx * tailW, py - ny * tailW);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.globalAlpha = prevAlpha * tailAlpha;
      ctx.fill();
      ctx.globalAlpha = prevAlpha;

      ctx.beginPath();
      ctx.arc(px, py, ballR * 2.1, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.globalAlpha = prevAlpha * 0.28;
      ctx.fill();
      ctx.globalAlpha = prevAlpha;

      ctx.beginPath();
      ctx.arc(px, py, ballR, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(px, py, ballR * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    /**
     * Unclipped root-canvas FX pass (Layer 1.3): renders orbiting capture swarms and
     * Bezier score-funnel comet particles flying seamlessly to Right-bar Button 2.
     */
    renderOverlayFX(ctx, renderer) {
      if (!ctx || !renderer) return;
      if (this.captureSwarms.length === 0 && !this.activeFunnel) return;
      const now = nowMs();
      const h2Sec = H2_SEC();
      const wm = renderer.engine?.boardFrame?.worldMatrix;
      const frameScale = wm ? (Math.hypot(wm[0], wm[1]) || 1.0) : 1.0;
      const scale = ((renderer.hexRadius || 30) * frameScale) / 30;
      const ballR = 2.5 * scale;
      const tailLen = 10 * scale;
      const tailW = ballR * 0.85;

      if (this.captureSwarms.length > 0) {
        ctx.save();
        for (let s = 0; s < this.captureSwarms.length; s++) {
          const swarm = this.captureSwarms[s];
          const pos = this._tileToScreenPos(renderer, swarm.q, swarm.r);
          const elapsedSec = (now - swarm.spawnTime) * 0.001;
          const burstProgress = Math.min(1.0, Math.max(0.0, elapsedSec / h2Sec));
          const burstEase = Math.sin(burstProgress * Math.PI * 0.5);
          for (let r = 0; r < swarm.rings.length; r++) {
            const ring = swarm.rings[r];
            const rPix = pos.hexR * ring.baseRadiusFactor * burstEase;
            const dir = ring.direction;
            for (let i = 0; i < ring.particles.length; i++) {
              const p = ring.particles[i];
              const angle = p.angleOffset + dir * ring.speed * elapsedSec;
              const px = pos.x + Math.cos(angle) * rPix;
              const py = pos.y + Math.sin(angle) * rPix;
              const tx = -Math.sin(angle) * dir, ty = Math.cos(angle) * dir;
              this._drawParticleComet(ctx, px, py, tx, ty, tailLen * burstEase, ballR, tailW, 0.40, swarm.colorHex);
            }
          }
        }
        ctx.restore();
      }

      if (this.activeFunnel) {
        ctx.save();
        const stream = this.activeFunnel;
        const elapsedStreamMs = now - stream.startTime;
        for (let i = 0; i < stream.particles.length; i++) {
          const p = stream.particles[i];
          if (elapsedStreamMs < p.delayMs) {
            const elapsedSec = (now - p.spawnTime) * 0.001;
            const burstEase = Math.sin(Math.min(1.0, Math.max(0.0, elapsedSec / h2Sec)) * Math.PI * 0.5);
            const angle = p.angleOffset + p.direction * p.angularSpeed * elapsedSec;
            const rPix = p.rPix * burstEase;
            const px = p.vx + Math.cos(angle) * rPix;
            const py = p.vy + Math.sin(angle) * rPix;
            const tx = -Math.sin(angle) * p.direction, ty = Math.cos(angle) * p.direction;
            this._drawParticleComet(ctx, px, py, tx, ty, tailLen * burstEase, ballR, tailW, 0.40, p.colorHex);
            continue;
          }
          if (!p.launched || p.arrived) continue;
          const u = Math.min(1.0, Math.max(0.0, (elapsedStreamMs - p.delayMs) / Math.max(16, p.flightDurationMs)));
          const invU = 1.0 - u, invU2 = invU * invU, u2 = u * u;
          const w0 = invU2 * invU, w1 = 3.0 * invU2 * u, w2 = 3.0 * invU * u2, w3 = u2 * u;
          const cx = w0 * p.startX + w1 * p.ctrl1X + w2 * p.ctrl2X + w3 * p.targetX;
          const cy = w0 * p.startY + w1 * p.ctrl1Y + w2 * p.ctrl2Y + w3 * p.targetY;
          const dX = 3.0 * invU2 * (p.ctrl1X - p.startX) + 6.0 * invU * u * (p.ctrl2X - p.ctrl1X) + 3.0 * u2 * (p.targetX - p.ctrl2X);
          const dY = 3.0 * invU2 * (p.ctrl1Y - p.startY) + 6.0 * invU * u * (p.ctrl2Y - p.ctrl1Y) + 3.0 * u2 * (p.targetY - p.ctrl2Y);
          const tDist = Math.hypot(dX, dY) || 1;
          const ux = dX / tDist, uy = dY / tDist;
          const streamTailLen = Math.max(tailLen * (1.0 - u), Math.min(16 * scale, tDist * 0.08) * Math.sin(Math.PI * u));
          this._drawParticleComet(ctx, cx, cy, ux, uy, streamTailLen, ballR, tailW, 0.50, p.colorHex);
        }
        ctx.restore();
      }
    }
  }

  const instance = new PolyerisTurnFXClass();
  global.PolyerisTurnFXClass = PolyerisTurnFXClass;
  global.PolyerisTurnFX = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Turn_FX', instance);
})(typeof window !== 'undefined' ? window : this);
