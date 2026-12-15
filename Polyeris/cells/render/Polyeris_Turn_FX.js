/**
 * @fileoverview Polyeris/cells/render/Polyeris_Turn_FX.js - Turn FX State, Triggers, Capture Swarms & Checkmate Queue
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

  }

  PolyerisTurnFXClass._helpers = {
    H1_SEC, H2_SEC, H3_SEC, H4_SEC, DRIFT_SPEED, nowMs
  };

  const instance = new PolyerisTurnFXClass();
  global.PolyerisTurnFXClass = PolyerisTurnFXClass;
  global.PolyerisTurnFX = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Turn_FX', instance);
})(typeof window !== 'undefined' ? window : this);
