/**
 * @fileoverview Polyeris/cells/render/Polyeris_Render_Pieces.js - Forward Chevron Sprites, Conquest Preview & Main Board Render Pipeline
 * @description Extends PolyerisRendererClass.prototype with forward chevron caching/drawing,
 *   staged conquest direction preview, and the full renderInsideFrame draw loop.
 */
(function(global) {
  'use strict';

  const Cls = global.PolyerisRendererClass;
  const Proto = Cls?.prototype || (global.PolyerisRenderer && Object.getPrototypeOf(global.PolyerisRenderer));
  if (!Proto || !Cls?._helpers) {
    console.error('[Polyeris_Render_Pieces] Missing PolyerisRendererClass; load Polyeris_Render_Core.js first.');
    return;
  }
  const { UNIT_HEX_CORNERS } = Cls._helpers;

  Proto._getOrBuildChevronSprite = function(colorHex, cState, bz, math) {
    if (typeof document === 'undefined' || !math?.getForwardVertexPose) return null;
    if (!this._chevronCache) this._chevronCache = new Map();
    const tBgOp = cState.tileBgOpacity ?? 0.20;
    const tBorderOp = cState.tileBorderOpacity ?? 0.60;
    const tStepDec = cState.tileStepDecrement ?? 0.25;
    const tSteps = cState.tileInnerSteps ?? 3;
    const tStepThick = cState.tileStepThickness ?? 2.0;
    const spriteR = 64;
    const key = `${colorHex}|${tBgOp}|${tBorderOp}|${tStepDec}|${tSteps}|${tStepThick}|${bz ? 1 : 0}`;
    const cached = this._chevronCache.get(key);
    if (cached) return cached;

    const pose = math.getForwardVertexPose(0, spriteR, 0);
    const pad = Math.ceil(tSteps * tStepThick * 2 + 12);
    const halfW = Math.ceil(Math.abs(pose.halfBase) + pad);
    const minY = Math.min(0, pose.apexOffset, pose.wingOffset) - pad;
    const maxY = Math.max(0, pose.apexOffset, pose.wingOffset) + pad;
    const w = halfW * 2;
    const h = Math.ceil(maxY - minY);
    const anchorX = halfW;
    const anchorY = -minY;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const sCtx = canvas.getContext('2d');
    if (!sCtx) return null;

    const verts = [
      { x: 0,              y: pose.apexOffset },
      { x: pose.halfBase,  y: pose.wingOffset },
      { x: 0,              y: 0 },
      { x: -pose.halfBase, y: pose.wingOffset }
    ];
    sCtx.save();
    sCtx.translate(anchorX, anchorY);
    if (bz) {
      bz.renderFrameBezel(sCtx, verts, {
        bgColor: colorHex, bgOpacity: tBgOp, strokeColor: colorHex, strokeOpacity: tBorderOp,
        innerHighlight: {
          enabled: true, color: colorHex, steps: tSteps, stepThickness: tStepThick,
          borderOpacity: tBorderOp, stepDecrement: tStepDec, zoom: spriteR / Math.max(1, this.baseHexRadius || 30), drawBoundaryLine: false
        }
      });
    } else {
      sCtx.beginPath();
      sCtx.moveTo(verts[0].x, verts[0].y);
      for (let i = 1; i < verts.length; i++) sCtx.lineTo(verts[i].x, verts[i].y);
      sCtx.closePath();
      sCtx.fillStyle = colorHex; sCtx.globalAlpha = tBgOp; sCtx.fill();
      sCtx.strokeStyle = colorHex; sCtx.globalAlpha = tBorderOp; sCtx.lineWidth = 3.0; sCtx.stroke();
    }
    sCtx.restore();

    if (this._chevronCache.size >= 48) this._chevronCache.clear();
    const entry = { canvas, anchorX, anchorY, spriteR };
    this._chevronCache.set(key, entry);
    return entry;
  };

  Proto._drawForwardChevron = function(ctx, pieceX, pieceY, effR, homeZoneIdx, colorHex, cState, bz, math, alphaScale = 1.0) {
    if (!math || alphaScale <= 0.001) return;
    const pose = math.getForwardVertexPose(homeZoneIdx, effR, this.viewAngleRad);
    const sprite = this._getOrBuildChevronSprite(colorHex, cState, bz, math);
    if (sprite) {
      ctx.save();
      ctx.translate(pieceX + pose.dx, pieceY + pose.dy);
      ctx.rotate(pose.rotRad);
      if (alphaScale < 0.999) ctx.globalAlpha *= alphaScale;
      const sc = effR / sprite.spriteR;
      ctx.drawImage(sprite.canvas, -sprite.anchorX * sc, -sprite.anchorY * sc, sprite.canvas.width * sc, sprite.canvas.height * sc);
      ctx.restore();
      return;
    }

    const tBgOp = (cState.tileBgOpacity ?? 0.20) * alphaScale;
    const tBorderOp = (cState.tileBorderOpacity ?? 0.60) * alphaScale;
    const tStepDec = cState.tileStepDecrement ?? 0.25;
    const tSteps = cState.tileInnerSteps ?? 3;
    const tStepThick = cState.tileStepThickness ?? 2.0;

    ctx.save();
    ctx.translate(pieceX + pose.dx, pieceY + pose.dy);
    ctx.rotate(pose.rotRad);
    const verts = [
      { x: 0,              y: pose.apexOffset },
      { x: pose.halfBase,  y: pose.wingOffset },
      { x: 0,              y: 0 },
      { x: -pose.halfBase, y: pose.wingOffset }
    ];
    if (bz) {
      bz.renderFrameBezel(ctx, verts, {
        bgColor: colorHex,
        bgOpacity: tBgOp,
        strokeColor: colorHex,
        strokeOpacity: tBorderOp,
        innerHighlight: {
          enabled: true, color: colorHex, steps: tSteps, stepThickness: tStepThick,
          borderOpacity: tBorderOp, stepDecrement: tStepDec, zoom: this.zoom, drawBoundaryLine: false
        }
      });
    } else {
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
      ctx.closePath();
      ctx.fillStyle = colorHex;
      ctx.globalAlpha = tBgOp;
      ctx.fill();
      ctx.strokeStyle = colorHex;
      ctx.globalAlpha = tBorderOp;
      ctx.lineWidth = Math.max(1.2, 1.8 * this.zoom);
      ctx.stroke();
    }
    ctx.restore();
  };

  Proto._getStagedConquestPreview = function(state) {
    if (!state?.settings?.kingMigration) return null;
    const mv = this.stagedMove || this._committingPreview?.move;
    if (!mv || mv.pieceType !== 'king') return null;
    const tile = state.tiles.get(mv.toKey);
    if (!tile || tile.zoneIdx < 0) return null;
    const player = state.getPlayer(mv.ownerSlot);
    if (!player || player.homeZone === tile.zoneIdx) return null;
    const zInfo = state.zoneOwners?.[tile.zoneIdx];
    if (!zInfo || zInfo.state === 'active') return null;
    const elimSlot = (zInfo.state === 'eliminated' && zInfo.ownerSlot !== null && zInfo.ownerSlot !== undefined)
      ? zInfo.ownerSlot
      : null;
    return { ownerSlot: mv.ownerSlot, newZone: tile.zoneIdx, elimSlot, player };
  };

  /**
   * Draws an attached forward chevron if the rendered CheTo is a live Pawn, Bard, or paired Bard.
   */
  Proto.drawChetoForwardChevron = function(ctx, pieceX, pieceY, effR, pieceType, hasBard, isTombstoned, owner, state, cState, bz, math, alphaScale = 1.0, homeZoneOverride = null) {
    if (!owner || isTombstoned) return;
    if (pieceType !== 'pawn' && pieceType !== 'bard' && !hasBard) return;
    const colorHex = state ? state.getColorHex(owner.colorKey) : '#38bdf8';
    const zoneIdx = (homeZoneOverride !== null && homeZoneOverride !== undefined) ? homeZoneOverride : owner.homeZone;
    this._drawForwardChevron(ctx, pieceX, pieceY, effR, zoneIdx, colorHex, cState, bz, math, alphaScale);
  };

  /**
   * Computes individual legal path highlights for:
   *   - Staged move preview (paths originating from `stagedMove.toKey`), OR
   *   - Selected CheTo (`legalMoves` from `selectedKey`), OR
   *   - Any hovered non-tombstoned CheTo under `cursorKey` (friendly or opponent).
   * All highlighted tiles (including opponent capture & en passant targets) use `ownerHex`.
   * Returns Map<tileKey, { colorHex }>.
   */

  Proto.renderInsideFrame = function(ctx, localOriginX = 0, localOriginY = 0, boardFrameNode = null) {
    const state = global.PolyerisState;
    const math = global.PolyerisBoardMath;
    const rules = global.PolyerisRules;
    const chetoRender = global.ChetoRenderer;
    const turnFX = global.PolyerisTurnFX;
    if (!ctx || !state || !math) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = this._lastFrameMs ? Math.min(0.1, Math.max(0.001, (now - this._lastFrameMs) * 0.001)) : 0.016;
    this._lastFrameMs = now;
    this._pulseTime += dt * 3.0;

    // Sync camera lerp with COSMOS_STATE (BoardCameraController pan & zoom)
    const cState = global.COSMOS_STATE || {};
    if (typeof cState.targetZoom === 'number') this.targetZoom = cState.targetZoom;
    if (typeof cState.targetPanX === 'number') this.targetPanX = cState.targetPanX;
    if (typeof cState.targetPanY === 'number') this.targetPanY = cState.targetPanY;

    const lerp = Math.min(1.0, 14.0 * dt);
    this.zoom += (this.targetZoom - this.zoom) * lerp;
    this.panX += (this.targetPanX - this.panX) * lerp;
    this.panY += (this.targetPanY - this.panY) * lerp;
    cState.zoom = this.zoom; cState.panX = this.panX; cState.panY = this.panY;

    // 8 H-Beat pass-and-play board rotation (any non-zero rotation completes in 8-HB)
    if (this._rotAnim) {
      this._rotAnim.elapsedSec += dt;
      const u = Math.min(1.0, this._rotAnim.elapsedSec / Math.max(0.016, this._rotAnim.durationSec));
      const eased = u < 0.5 ? (4 * u * u * u) : (1 - Math.pow(-2 * u + 2, 3) / 2);
      this.viewAngleRad = this._rotAnim.startRad + this._rotAnim.deltaRad * eased;
      if (u >= 1.0) {
        this.viewAngleRad = this._rotAnim.targetRad;
        this._rotAnim = null;
        global.PolyerisMenuAndHUD?.syncAll?.();
        global.PolyerisNPC?.scheduleIfNeeded?.();
      }
    } else {
      this.viewAngleRad = this.targetViewAngleRad;
    }

    this.originX = localOriginX + this.panX;
    this.originY = localOriginY + this.panY;
    this.hexRadius = this.baseHexRadius * this.zoom;

    // Do not render board or CheTos before a match starts (unless a start/end animation is running)
    if (!state.gameStarted && !this.matchStartAnim && !this.matchEndAnim) return;

    // Update check-lock, cursor validity, 3-HB highlight cross-fades & Phase 4 turn FX
    if (state.gameStarted && !this.matchStartAnim && !this.matchEndAnim) {
      this.syncCheckLockState();
      this.ensureValidCursor(false);
      this._updateCrossFades(dt);
      turnFX?.update?.(dt);
    }

    const tBgOp = cState.tileBgOpacity ?? 0.20;
    const tBorderOp = cState.tileBorderOpacity ?? 0.60;

    // 1. Animated Match Start / End Ring-Wave OR Cached neutral 235-tile hexagram base
    const bz = global.HexBezelRenderer;
    if (this.matchStartAnim) {
      const anim = this.matchStartAnim;
      anim.elapsed += dt;
      if (!anim.gsfPlayed && anim.elapsed >= anim.gsfDelaySec) {
        anim.gsfPlayed = true;
        if (!anim.silent) global.AudioSynth?.playGameStartFinish?.();
      }
      this._drawAnimatedTiles(ctx, state, math, cState, bz);
      if (anim.elapsed >= anim.totalDuration) {
        const cb = anim.onComplete;
        this.matchStartAnim = null;
        this.invalidateBackground();
        if (typeof cb === 'function') cb();
      }
    } else if (this.matchEndAnim) {
      const anim = this.matchEndAnim;
      anim.elapsed += dt;
      if (!anim.soundPlayed && anim.elapsed >= anim.soundDelaySec) {
        anim.soundPlayed = true;
        if (!anim.silent) {
          if (anim.useGSF) global.AudioSynth?.playGameStartFinish?.();
          else global.AudioSynth?.playGameOver?.();
        }
      }
      this._drawAnimatedTiles(ctx, state, math, cState, bz);
      if (anim.elapsed >= anim.totalDuration) {
        const cb = anim.onComplete;
        this.matchEndAnim = null;
        this.invalidateBackground();
        if (typeof cb === 'function') cb();
        return;
      }
    } else {
      const isFull = state.isFullBoard ? (state.isFullBoard() ? 1 : 0) : 1;
      const bgKey = `neutral_${isFull}_${tBgOp}_${tBorderOp}`;
      if (this._bgKey !== bgKey || !this._bgCanvas) {
        this._buildBackgroundCache(state, math, cState, bz);
        this._bgKey = bgKey;
      }
      if (this._bgCanvas) {
        ctx.save();
        ctx.translate(this.originX, this.originY);
        ctx.rotate(this.viewAngleRad);
        ctx.scale(this.zoom, this.zoom);
        ctx.drawImage(this._bgCanvas, -this._bgOrigin.x, -this._bgOrigin.y);
        ctx.restore();
      }
    }

    const objAlpha = this._getAnimatedObjectsAlpha();
    if (objAlpha <= 0.001) return;

    const effR = Math.max(4, this.hexRadius - 1.5);
    const backBgOp = Math.min(1.0, tBgOp + 0.20);
    const backBorderOp = Math.min(1.0, tBorderOp + 0.20);
    const pulse = 0.55 + 0.35 * Math.sin(this._pulseTime);
    const proj = (key) => {
      const t = state.tiles.get(key);
      return t ? math.hexToViewScreen(t.q, t.r, this.originX, this.originY, this.hexRadius, this.viewAngleRad) : null;
    };

    ctx.save();
    if (objAlpha < 0.999) ctx.globalAlpha *= objAlpha;

    // Pre-compute individual hover / selected / staged path map (used for Zone overrule vs stack)
    const hoverPathMap = this._computeHoverPathMap(state, rules);

    // 2. Zone Tiles + Persistent Past-Move Trails (fade together at zoneAlpha)
    const zoneAlpha = this.getZoneLayerAlpha();
    if (zoneAlpha > 0.001) {
      // 2a. Colored Zone tiles (cached offscreen canvas drawn in 1 drawImage; skipped during start/end anim)
      if (!this.matchStartAnim && !this.matchEndAnim) {
        const zKey = this._computeZoneCacheKey(state, cState);
        if (this._zoneKey !== zKey || !this._zoneCanvas) {
          this._buildZoneCache(state, math, cState, bz);
          this._zoneKey = zKey;
        }
        if (this._zoneCanvas && this._bgOrigin) {
          const punchHexes = [];
          if (hoverPathMap.size > 0) {
            hoverPathMap.forEach((hp, tk) => {
              const tile = state.tiles.get(tk);
              if (!tile || tile.zoneIdx < 0) return;
              const zCol = this._getZoneTileColor(tile, state, math);
              if (zCol && hp.colorHex.toLowerCase() !== zCol.toLowerCase()) {
                const pt = proj(tk);
                if (pt) punchHexes.push(pt);
              }
            });
          }
          ctx.save();
          ctx.globalAlpha *= zoneAlpha;
          if (punchHexes.length > 0) {
            const pad = 4000;
            const punchR = Math.max(4, (this.baseHexRadius - 1.5) * this.zoom + 1.5);
            const cosA = Math.cos(this.viewAngleRad), sinA = Math.sin(this.viewAngleRad);
            ctx.beginPath();
            ctx.rect(this.originX - pad, this.originY - pad, pad * 2, pad * 2);
            for (let i = 0; i < punchHexes.length; i++) {
              const p = punchHexes[i];
              for (let c = 0; c < 6; c++) {
                const lx = punchR * UNIT_HEX_CORNERS[c].cos;
                const ly = punchR * UNIT_HEX_CORNERS[c].sin;
                const vx = p.x + lx * cosA - ly * sinA;
                const vy = p.y + lx * sinA + ly * cosA;
                if (c === 0) ctx.moveTo(vx, vy);
                else ctx.lineTo(vx, vy);
              }
              ctx.closePath();
            }
            ctx.clip('evenodd');
          }
          ctx.translate(this.originX, this.originY);
          ctx.rotate(this.viewAngleRad);
          ctx.scale(this.zoom, this.zoom);
          ctx.drawImage(this._zoneCanvas, -this._bgOrigin.x, -this._bgOrigin.y);
          ctx.restore();
        }
      }

      // 2b. Persistent Past-Move Paths + Live Placed/Committing Recruit Spinners
      const pastEntries = Array.isArray(state.pastMovePaths) ? state.pastMovePaths.slice().sort((a, b) => (a.seq || 0) - (b.seq || 0)) : [];
      const pastTileMap = new Map();
      const recruitKeys = new Set();
      const addPastTiles = (arr, colHex) => {
        if (!Array.isArray(arr)) return;
        for (let j = 0; j < arr.length; j++) {
          const tk = arr[j];
          if (state.tiles.has(tk)) pastTileMap.set(tk, colHex);
        }
      };
      for (let i = 0; i < pastEntries.length; i++) {
        const ent = pastEntries[i];
        if (!ent) continue;
        addPastTiles(ent.tiles, ent.colorHex);
        if (Array.isArray(ent.extraPaths)) {
          for (let p = 0; p < ent.extraPaths.length; p++) addPastTiles(ent.extraPaths[p], ent.colorHex);
        }
        if (ent.isRecruit && Array.isArray(ent.tiles)) {
          for (let j = 0; j < ent.tiles.length; j++) {
            if (state.tiles.has(ent.tiles[j])) recruitKeys.add(ent.tiles[j]);
          }
        }
      }
      if (this.stagedRecruit?.tileKey && state.tiles.has(this.stagedRecruit.tileKey)) {
        const curP = state.getCurrentPlayer();
        if (curP) pastTileMap.set(this.stagedRecruit.tileKey, state.getColorHex(curP.colorKey));
        recruitKeys.add(this.stagedRecruit.tileKey);
      }
      if (turnFX?.activeRecruit?.tileKey && state.tiles.has(turnFX.activeRecruit.tileKey)) {
        if (turnFX.activeRecruit.colorHex) pastTileMap.set(turnFX.activeRecruit.tileKey, turnFX.activeRecruit.colorHex);
        recruitKeys.add(turnFX.activeRecruit.tileKey);
      }
      pastTileMap.forEach((pCol, tk) => {
        const hp = hoverPathMap.get(tk);
        if (hp && hp.colorHex.toLowerCase() !== pCol.toLowerCase()) return;
        const pt = proj(tk);
        if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, pCol, 0, tBorderOp, cState, bz, zoneAlpha);
      });
      recruitKeys.forEach((tk) => {
        const pt = proj(tk);
        if (pt) this._drawSpinningWhiteHexPair(ctx, pt, effR, cState, bz, zoneAlpha);
      });
    }

    // 3. 3-HB Multi-Layer Cross-Fade Highlights (Button 2 Threat Map & Button 4 Target / Check Lock)
    const fadeLayers = this.getActiveFadeLayers();
    for (let li = 0; li < fadeLayers.length; li++) {
      const layer = fadeLayers[li];
      if (!layer || layer.alpha <= 0.001) continue;

      if (layer.kind === 'threat_map' && rules?.getPlayerThreatMap) {
        const owner = state.getPlayer(layer.slotIdx);
        if (!owner || owner.eliminated) continue;
        const ownHex = state.getColorHex(owner.colorKey);
        const tmap = rules.getPlayerThreatMap(layer.slotIdx, state);
        tmap.empty.forEach((tk) => {
          const pt = proj(tk);
          if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, ownHex, backBgOp, backBorderOp, cState, bz, layer.alpha);
        });
        tmap.friendly.forEach((tk) => {
          const pt = proj(tk);
          if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, ownHex, backBgOp, backBorderOp, cState, bz, layer.alpha);
        });
        tmap.enemy.forEach((_oppSlot, tk) => {
          const pt = proj(tk);
          if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, ownHex, backBgOp, backBorderOp, cState, bz, layer.alpha);
        });
      } else if (layer.kind === 'target') {
        const isCheckLayer = (layer.slotIdx !== null && layer.slotIdx !== undefined);
        const targetKey = this._inCheckLockActive
          ? state.findKingTile(state.getCurrentSlot())
          : this.cursorKey;
        const targetMap = this._computeTargetTileColors(targetKey, state, rules, isCheckLayer ? layer.slotIdx : null);
        targetMap.forEach((info, tk) => {
          const pt = proj(tk);
          if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, info.colorHex, backBgOp, backBorderOp, cState, bz, layer.alpha);
        });
      }
    }

    // 4. Individual Hover / Selected / Staged Paths (drawn ON TOP of Zone tiles & Check Target paths)
    hoverPathMap.forEach((info, tk) => {
      const pt = proj(tk);
      if (pt) {
        const pathBgOp = info.strong ? backBgOp : tBgOp;
        const pathBorderOp = info.strong ? backBorderOp : tBorderOp;
        this._drawBezelHex(ctx, pt.x, pt.y, effR, info.colorHex, pathBgOp, pathBorderOp, cState, bz, 1.0);
      }
    });

    // Castling availability indicators (counter-rotating white hexagon borders when Rook selected)
    this._drawCastlingIndicators(ctx, proj, effR, cState, bz);

    // Selected origin subtle marker
    if (this.selectedKey) {
      const ps = proj(this.selectedKey);
      if (ps) this._drawHighlightHex(ctx, ps.x, ps.y, effR, '#ffffff', '#ffffff', 0.12, 0.78, Math.max(1.8, 2.2 * this.zoom));
    }

    // 5. Recruit / Emergency King valid home-zone placement tiles
    const homeTargets = this.getActivePlacementTiles();
    if (homeTargets && homeTargets.length > 0) {
      const curP = state.getCurrentPlayer();
      const pCol = curP ? state.getColorHex(curP.colorKey) : '#fff700';
      for (let i = 0; i < homeTargets.length; i++) {
        const pt = proj(homeTargets[i]);
        if (pt) this._drawBezelHex(ctx, pt.x, pt.y, effR, pCol, tBgOp * (0.9 + 0.35 * pulse), Math.min(1, tBorderOp * 1.35), cState, bz, 1.0);
      }
    }

    // 6. White Tile Cursor (always highlighted white)
    if (this.cursorKey && state.tiles.has(this.cursorKey)) {
      const pc = proj(this.cursorKey);
      if (pc) {
        this._drawBezelHex(ctx, pc.x, pc.y, effR, '#ffffff', 0.18, 0.95, cState, bz, 1.0);
        this._drawHighlightHex(ctx, pc.x, pc.y, effR, '#ffffff', '#ffffff', 0.0, 0.98, Math.max(2.0, 2.6 * this.zoom));
      }
    }

    // 7. Phase 4 FX Under-CheTo Pass (active commit path highlight & ripples)
    turnFX?.renderUnderChetos?.(ctx, this, state, math, cState, bz, effR);

    // 8. Pawn / Bard Forward Direction Chevron Indicators (layered directly under CheTos)
    const conquestPreview = this._getStagedConquestPreview(state);
    const tLog = global.NetTurnLog;
    if (tLog && tLog.gameId === 'polyeris' && tLog.active) tLog.update();
    for (const [key, cell] of state.board.entries()) {
      if (!cell || !cell.piece) continue;
      if (turnFX?.isTileHidden?.(key)) continue;
      const tAlpha = (tLog && tLog.gameId === 'polyeris') ? tLog.getTileAlpha(key) : 1.0;
      if (tAlpha <= 0.001) continue;
      if (cell.piece.tombStone) {
        if (conquestPreview && conquestPreview.elimSlot !== null && cell.piece.owner === conquestPreview.elimSlot) {
          const pt = proj(key);
          if (pt) {
            this.drawChetoForwardChevron(ctx, pt.x, pt.y, effR, cell.piece.type, !!cell.bard, false, conquestPreview.player, state, cState, bz, math, tAlpha * 0.65, conquestPreview.newZone);
          }
        }
        continue;
      }
      const origOv = turnFX?.getOriginOverride?.(key);
      const effType = origOv ? origOv.pieceType : cell.piece.type;
      const effBard = origOv ? !!origOv.bardMode : !!(cell.bard && !cell.bard.tombStone);
      const owner = origOv?.owner || state.getPlayer(cell.piece.owner);
      const previewZone = (conquestPreview && owner && owner.slotIdx === conquestPreview.ownerSlot) ? conquestPreview.newZone : null;
      const pt = proj(key);
      if (pt) {
        this.drawChetoForwardChevron(ctx, pt.x, pt.y, effR, effType, effBard, false, owner, state, cState, bz, math, tAlpha, previewZone);
      }
    }

    // 9. Live Board CheTos (with NetTurnLog fade + Phase 4 stepping exclusions)
    if (chetoRender) {
      if (tLog && tLog.gameId === 'polyeris' && tLog.active && tLog.fadeOutItems?.length > 0) {
        const outAlpha = tLog.getOutAlpha();
        if (outAlpha > 0.001) {
          ctx.save();
          ctx.globalAlpha *= outAlpha;
          for (let i = 0; i < tLog.fadeOutItems.length; i++) {
            const item = tLog.fadeOutItems[i];
            if (!item?.piece) continue;
            const pt = proj(item.key);
            if (!pt) continue;
            const owner = state.getPlayer(item.piece.owner);
            this.drawChetoForwardChevron(ctx, pt.x, pt.y, effR, item.piece.type, !!item.bard, !!item.piece.tombStone, owner, state, cState, bz, math, 1.0);
          }
          for (let i = 0; i < tLog.fadeOutItems.length; i++) {
            const item = tLog.fadeOutItems[i];
            if (!item?.piece) continue;
            const pt = proj(item.key);
            if (!pt) continue;
            const owner = state.getPlayer(item.piece.owner);
            const override = {
              activeBaseShape: owner?.shapeKey || 'triangle',
              baseOrientation: owner?.orientation || 'pointy',
              chetoColor: owner?.colorKey || 'shift',
              tombstoned: !!item.piece.tombStone,
              bardMode: !!item.bard
            };
            chetoRender.renderCheto(ctx, pt.x, pt.y, effR, item.piece.type, override);
          }
          ctx.restore();
        }
      }
      for (const [key, cell] of state.board.entries()) {
        if (!cell || !cell.piece) continue;
        if (turnFX?.isTileHidden?.(key)) continue;
        const tAlpha = (tLog && tLog.gameId === 'polyeris') ? tLog.getTileAlpha(key) : 1.0;
        if (tAlpha <= 0.001) continue;
        const pt = proj(key);
        if (!pt) continue;
        const origOv = turnFX?.getOriginOverride?.(key);
        const owner = origOv?.owner || state.getPlayer(cell.piece.owner);
        const pType = origOv ? origOv.pieceType : cell.piece.type;
        const override = {
          activeBaseShape: owner?.shapeKey || 'triangle',
          baseOrientation: owner?.orientation || 'pointy',
          chetoColor: owner?.colorKey || 'shift',
          tombstoned: origOv ? false : !!cell.piece.tombStone,
          bardMode: origOv ? !!origOv.bardMode : !!cell.bard
        };
        if (tAlpha < 0.999) {
          ctx.save();
          ctx.globalAlpha *= tAlpha;
          chetoRender.renderCheto(ctx, pt.x, pt.y, effR, pType, override);
          ctx.restore();
        } else {
          chetoRender.renderCheto(ctx, pt.x, pt.y, effR, pType, override);
        }
      }

      // 10. Ghost Copy for Staging Preview (hovering valid destination OR staged via Place OR Recruit placement)
      const ghostSpecs = [];
      const addMoveGhosts = (mv, fromKey) => {
        const sc = state.getCell(fromKey);
        const owner = state.getPlayer(mv?.ownerSlot);
        if (!mv || !sc?.piece || !owner) return;
        const pType = mv.moveMode === 'bard_only' ? 'bard' : sc.piece.type;
        const hasBard = (mv.moveMode === 'pair' && !!sc.bard) || !!mv.isJoin;
        ghostSpecs.push({ key: mv.toKey, pieceType: pType, bardMode: hasBard, owner });
        if (mv.isCastling && mv.kingFromKey && mv.kingToKey) {
          const kc = state.getCell(mv.kingFromKey);
          if (kc?.piece) {
            ghostSpecs.push({ key: mv.kingToKey, pieceType: 'king', bardMode: !!(kc.bard && !kc.bard.tombStone), owner });
          }
        }
      };
      if (this.stagedMove) {
        addMoveGhosts(this.stagedMove, this.stagedMove.fromKey);
      } else if (this.selectedKey && this.cursorKey) {
        const mv = this.legalMoves.find(m => m.toKey === this.cursorKey);
        if (mv) addMoveGhosts(mv, this.selectedKey);
      } else if (this.isInRecruitPlacementMode()) {
        const curP = state.getCurrentPlayer();
        const placeKey = this.stagedRecruit?.tileKey || this.cursorKey;
        const rType = this.stagedRecruit?.chosenType || (state.pendingEmergencyRescue ? 'king' : state.pendingRecruit?.chosenType);
        if (curP && placeKey && rType && homeTargets?.includes(placeKey)) {
          ghostSpecs.push({ key: placeKey, pieceType: rType, bardMode: false, owner: curP, isRecruit: true });
        }
      }

      for (let gi = 0; gi < ghostSpecs.length; gi++) {
        const gs = ghostSpecs[gi];
        if (gs.isRecruit && (turnFX?.spawnPulse?.tileKey === gs.key || turnFX?.activeRecruit?.tileKey === gs.key)) continue;
        const gp = proj(gs.key);
        if (!gp) continue;
        const gAlpha = gs.isRecruit ? (this.stagedRecruit ? 0.92 : 0.72) : 0.55;
        const ghostZone = (conquestPreview && gs.owner?.slotIdx === conquestPreview.ownerSlot) ? conquestPreview.newZone : null;
        this.drawChetoForwardChevron(ctx, gp.x, gp.y, effR, gs.pieceType, !!gs.bardMode, false, gs.owner, state, cState, bz, math, gAlpha, ghostZone);
        ctx.save();
        ctx.globalAlpha *= gAlpha;
        chetoRender.renderCheto(ctx, gp.x, gp.y, effR, gs.pieceType, {
          activeBaseShape: gs.owner.shapeKey || 'triangle',
          baseOrientation: gs.owner.orientation || 'pointy',
          chetoColor: gs.owner.colorKey || 'shift',
          bardMode: !!gs.bardMode
        });
        ctx.restore();
      }
    }

    // 11. Phase 4 FX Over-CheTo Pass (Knight/stepping piece layered on top of other CheTos, spawn/despawn)
    turnFX?.renderOverChetos?.(ctx, this, state, math, cState, bz, effR);

    ctx.restore();
  };
})(typeof window !== 'undefined' ? window : this);
