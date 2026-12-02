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
  const H3_SEC = () => global.H_TIMING?.THREE_BEATS_SEC ?? (3 * H1_SEC());

  function nowMs() {
    return (typeof performance !== 'undefined') ? performance.now() : Date.now();
  }

  class PolyerisTurnFXClass {
    constructor() {
      this.activeMove = null;      // Active snap-step + optional capture-despawn animation
      this.activeRecruit = null;   // Active recruit/emergency spawn commit animation
      this.spawnPulse = null;      // Non-blocking recruit canvas -> zone spawn pulse
      this.ripples = [];           // [{ q, r, colorHex, startMs, durationSec, maxRadius, bands, bandSpacing, thickness, alpha0 }]
    }

    isBusy() {
      return !!(this.activeMove || this.activeRecruit);
    }

    resetAll() {
      this.activeMove = null;
      this.activeRecruit = null;
      this.spawnPulse = null;
      this.ripples = [];
    }

    /**
     * Immediately completes any in-flight move/recruit turn animation and fires its callback.
     */
    fastForwardTurnFX() {
      for (let guard = 0; guard < 6; guard++) {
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
      if (anim.stage === 'DESPAWN') {
        const last = wps[wps.length - 1];
        const t = Math.max(0, Math.min(1, (now - anim.despawnStartMs) / Math.max(16, anim.despawnMs)));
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
          captureSpec = {
            key: capKey, q: capCoord.q, r: capCoord.r,
            pieceType: epPairedBard ? capCell.bard.type : capCell.piece.type,
            bardMode: epPairedBard ? false : !!capCell.bard,
            tombstoned: epPairedBard ? !!capCell.bard.tombStone : !!capCell.piece.tombStone,
            pairedRemaining: epPairedBard ? { pieceType: capCell.piece.type, bardMode: false, owner: capOwner ? Object.assign({}, capOwner) : null } : null,
            owner: capOwner ? Object.assign({}, capOwner) : null,
            colorHex: capOwner ? state.getColorHex(capOwner.colorKey) : '#ff3333'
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
              bardMode: !!(kCell.bard && !kCell.bard.tombStone),
              owner: Object.assign({}, owner)
            };
          }
        }
      }

      // 1 step per H-Beat (~303ms/step)
      const stepMs = H1_SEC() * 1000;
      const despawnSec = H3_SEC();
      const captureRippleOffset = -0.5 * H1_SEC();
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
        totalSteps: waypoints.length - 1,
        stage: 'GLIDE', // 'GLIDE' | 'DESPAWN'
        glideStartMs: nowMs(),
        triggeredStep: 0,
        stepMs,
        showGhostTether: !!opts.showGhostTether,
        ghostAlpha: opts.ghostAlpha ?? 0.55,
        captureSpec,
        despawnStartMs: 0,
        despawnMs: despawnSec * 1000,
        despawnMaxRadius: 50,
        despawnRippleAtT: Math.max(0.0, Math.min(1.0, 1.0 + (captureRippleOffset / despawnSec))),
        despawnRippleFired: false,
        onComplete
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
        owner: owner ? Object.assign({}, owner) : null,
        colorHex,
        maxRadius: 34,
        isEmergencyRescue: !!recruitSpec.isEmergencyRescue,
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
        if (this.activeMove.stage === 'DESPAWN' && this.activeMove.captureSpec?.key === tileKey && !this.activeMove.captureSpec?.pairedRemaining) return true;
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
      if (this.activeMove && this.activeMove.stage === 'DESPAWN' && tileKey === this.activeMove.captureSpec?.key && this.activeMove.captureSpec?.pairedRemaining) {
        return this.activeMove.captureSpec.pairedRemaining;
      }
      return null;
    }

    update(_dt) {
      const now = nowMs();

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

      // 3. Update active smooth-gliding move + capture despawn
      if (this.activeMove) {
        const anim = this.activeMove;
        if (anim.stage === 'GLIDE') {
          const rawStep = (now - anim.glideStartMs) / Math.max(16, anim.stepMs);
          const reached = Math.min(anim.totalSteps, Math.floor(rawStep));
          while (anim.triggeredStep < reached) {
            anim.triggeredStep++;
            const wp = anim.waypoints[anim.triggeredStep];
            this.triggerSnapRipple(wp.q, wp.r, anim.colorHex);
            global.AudioSynth?.playMove?.();
          }
          if (rawStep >= anim.totalSteps) {
            if (anim.captureSpec) {
              anim.stage = 'DESPAWN';
              anim.despawnStartMs = now;
              anim.despawnRippleFired = false;
            } else {
              const cb = anim.onComplete;
              this.activeMove = null;
              if (typeof cb === 'function') cb();
            }
          }
        } else if (anim.stage === 'DESPAWN') {
          const t = Math.max(0, Math.min(1, (now - anim.despawnStartMs) / Math.max(16, anim.despawnMs)));
          if (!anim.despawnRippleFired && t >= (anim.despawnRippleAtT ?? 0.833) && anim.captureSpec) {
            anim.despawnRippleFired = true;
            this.triggerRippleAtCoord(anim.captureSpec.q, anim.captureSpec.r, anim.captureSpec.colorHex, {
              maxRadius: 360, speed: 144, bands: 1, thickness: 3, alpha0: 1.0
            });
            global.AudioSynth?.playDamage?.();
          }
          if (t >= 1.0) {
            const cb = anim.onComplete;
            this.activeMove = null;
            if (typeof cb === 'function') cb();
          }
        }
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
      const zoneAlpha = renderer.getZoneLayerAlpha?.() ?? 1.0;
      if (zoneAlpha > 0.001 && Array.isArray(state.pastMovePaths) && state.pastMovePaths.length > 0) {
        const sortedPast = state.pastMovePaths.slice().sort((a, b) => (a.seq || 0) - (b.seq || 0));
        for (let i = 0; i < sortedPast.length; i++) {
          const ent = sortedPast[i];
          if (!ent?.tiles || ent.tiles.length < 2) continue;
          const wps = this._buildSnapWaypoints(ent.tiles);
          if (wps.length < 2) continue;
          const joints = this._extractBendWaypoints(wps, !!ent.hasStepJoint);
          const pts = [projCoord(wps[0].q, wps[0].r)];
          for (let j = 0; j < joints.length; j++) pts.push(projCoord(joints[j].q, joints[j].r));
          pts.push(projCoord(wps[wps.length - 1].q, wps[wps.length - 1].r));
          this._drawDiseaseTether(ctx, pts, ent.colorHex || '#ffffff', scale, time, zoneAlpha);
        }
      }

      // 3b. Staged local ghost tether (fades in when Place is pressed, never shown for opponents)
      if (!this.activeMove && renderer.stagedMove && renderer.stagedTetherAlpha > 0.001) {
        const mv = renderer.stagedMove;
        const owner = state.getPlayer(mv.ownerSlot);
        const rules = global.PolyerisRules;
        if (owner && rules) {
          const pTiles = rules.getMovePathTiles(mv, state);
          const wps = this._buildSnapWaypoints(pTiles);
          if (wps.length >= 2) {
            const joints = this._extractBendWaypoints(wps, !!mv.isStep2);
            const pts = [projCoord(wps[0].q, wps[0].r)];
            for (let i = 0; i < joints.length; i++) pts.push(projCoord(joints[i].q, joints[i].r));
            pts.push(projCoord(wps[wps.length - 1].q, wps[wps.length - 1].r));
            this._drawDiseaseTether(ctx, pts, state.getColorHex(owner.colorKey), scale, time, 0.55 * renderer.stagedTetherAlpha);
          }
        }
      }

      // 3c. Active move tethers (optional local ghost tether + persistent full-color growing live tether)
      if (this.activeMove) {
        const anim = this.activeMove;
        const gs = this._getGlideState(anim, now);
        const p0 = projCoord(anim.waypoints[0].q, anim.waypoints[0].r);
        const pDest = projCoord(anim.waypoints[anim.waypoints.length - 1].q, anim.waypoints[anim.waypoints.length - 1].r);

        if (anim.showGhostTether && (anim.ghostAlpha * gs.ghostFadeAlpha) > 0.005) {
          const ghostPts = [p0];
          for (let i = 0; i < anim.joints.length; i++) ghostPts.push(projCoord(anim.joints[i].q, anim.joints[i].r));
          ghostPts.push(pDest);
          this._drawDiseaseTether(ctx, ghostPts, anim.colorHex, scale, time, anim.ghostAlpha * gs.ghostFadeAlpha);
        }

        const curPt = projCoord(gs.q, gs.r);
        if (Math.hypot(curPt.x - p0.x, curPt.y - p0.y) > 0.8) {
          const livePts = [p0];
          for (let i = 0; i < anim.joints.length; i++) {
            if (gs.rawStep > anim.joints[i].stepIdx) {
              livePts.push(projCoord(anim.joints[i].q, anim.joints[i].r));
            }
          }
          livePts.push(curPt);
          this._drawDiseaseTether(ctx, livePts, anim.colorHex, scale, time, 1.0);
        }
      }
    }

    /**
     * Upper FX pass (rendered ON TOP of all live board CheTos):
     *   - Capture despawn shrinking CheTo + 3-HB pulse disc
     *   - Moving real CheTo snapping step-by-step (layered on top of other CheTos for Knight jumps)
     *   - Recruit / Emergency spawn pulse
     */
    renderOverChetos(ctx, renderer, state, math, cState, bz, effR) {
      const chetoRender = global.ChetoRenderer;
      if (!ctx || !renderer || !math || !chetoRender) return;
      const now = nowMs();

      const scale = renderer.hexRadius / 30;
      const pulseRad = (t, maxR) => (t <= 0.5 ? (t / 0.5) * maxR : (1.0 - (t - 0.5) / 0.5) * maxR);

      // 1. Active move: despawning captured CheTo + stepping real CheTo layered on top
      if (this.activeMove) {
        const anim = this.activeMove;

        // 1a. Capture despawn animation on final step (standard 3-HB 50px linear triangle pulse)
        if (anim.stage === 'DESPAWN' && anim.captureSpec) {
          const cap = anim.captureSpec;
          const t = Math.max(0, Math.min(1, (now - anim.despawnStartMs) / Math.max(16, anim.despawnMs)));
          const pt = math.hexToViewScreen(cap.q, cap.r, renderer.originX, renderer.originY, renderer.hexRadius, renderer.viewAngleRad);
          const pulseR = pulseRad(t, (anim.despawnMaxRadius || 50) * scale);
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

        // 1b. Moving real CheTo smoothly gliding along waypoints (always layered on top of other CheTos)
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

      // 2. Recruit spawn pulse (standard 3-HB 34px linear triangle pulse, matching Puzzle & Nyx)
      const sp = this.activeRecruit || this.spawnPulse;
      if (sp) {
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
            bardMode: false
          });
          ctx.restore();
        }
        this._drawPulseDisc(ctx, pt.x, pt.y, pulseR, sp.colorHex, scale, 0.6);
      }
    }
  }

  const instance = new PolyerisTurnFXClass();
  global.PolyerisTurnFXClass = PolyerisTurnFXClass;
  global.PolyerisTurnFX = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Turn_FX', instance);
})(typeof window !== 'undefined' ? window : this);
