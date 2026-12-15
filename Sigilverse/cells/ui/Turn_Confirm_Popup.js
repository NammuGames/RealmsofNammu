/**
 * @fileoverview Sigilverse/cells/ui/Turn_Confirm_Popup.js - End-Turn Confirmation Modal Overlay
 * @description Consolidated TurnConfirmPopup (confirmation state, actions & HexNode popup builder).
 */

(function (global) {
  'use strict';

  const fontSciFae = '"Sci-Fae", "SciFaePseudoScript10", "SciFae Pseudo Script 1.0", sans-serif';

  class TurnConfirmPopupClass {
    constructor() {
      this.active = false;
      this.containerNode = null;
      this.onConfirmCallback = null;
      this.options = {};
      this.keyHandler = null;

      // Real-time Tuning Configuration
      this.config = {
        frameW: 690, frameH: 200, frameApex: 60, frameX: 0, frameY: 240,
        subPodW: 248, subPodH: 126, subPodApex: 40, subPodSpacing: 360, subPodY: 0,
        iconX: -52, iconSize: 32, textX: 58, textY: 5, textSize: 54,
        msgTextSize: 48, msgTextY: 4
      };
    }

    setConfig(newCfg) {
      if (!newCfg) return;
      Object.assign(this.config, newCfg);
      if (this.isOpen()) {
        this.buildScene();
        global.BoardRenderer?.render?.();
      }
    }

    isOpen() {
      return this.active || !!(this.frameNode && this.frameNode.animating);
    }

    isMenuModal() {
      return !!(this.options?.isMenuModal || this.options?.title || this.options?.promptText || global.GameSettingsCanvas?.isOpen?.());
    }

    open(onConfirm = null, options = {}, origin = 'self') {
      if (this.isOpen()) return;
      this.active = true;
      this.onConfirmCallback = onConfirm;
      this.options = options || {};
      this._originId = options.originNodeOrId || origin;
      this.bindKeyboard();
      if (global.GameSettingsCanvas?.isOpen?.()) {
        global.GameSettingsCanvas.buildScene();
      } else {
        this.buildScene();
        if (global.TweenOrchestrator?.expandFrame && this.frameNode) {
          global.TweenOrchestrator.expandFrame(this.frameNode, this._originId || 'self');
        }
      }
      global.AudioSynth?.playClick?.();
      global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
      global.BoardRenderer?.render?.();
    }

    close(onDone) {
      if ((!this.active && !this.containerNode?.visible) || this.frameNode?.animating) return;
      this.active = false;
      this.onConfirmCallback = null;
      this.options = {};
      this.unbindKeyboard();
      const doCloseCleanup = () => {
        if (this.containerNode) {
          this.containerNode.visible = false;
          this.containerNode.children = [];
          if (typeof this.containerNode.invalidateCache === 'function') this.containerNode.invalidateCache();
        }
        if (global.HexUIEngine?.studioOverlay === this.containerNode) {
          global.HexUIEngine.setStudioOverlay(null);
        }
        if (global.GameSettingsCanvas?.isOpen?.()) {
          this.frameNode = null;
          this.containerNode = null;
          global.GameSettingsCanvas.buildScene();
        }
        global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
        global.BoardRenderer?.render?.();
        if (typeof onDone === 'function') onDone();
      };
      if (global.AudioSynth?.playClick) global.AudioSynth.playClick();
      if (!global.GameSettingsCanvas?.isOpen?.() && global.TweenOrchestrator?.collapseFrame && this.frameNode && this.containerNode?.visible) {
        global.TweenOrchestrator.collapseFrame(this.frameNode, this._originId || 'self', {
          onComplete: doCloseCleanup
        });
      } else {
        doCloseCleanup();
      }
    }

    confirm() {
      if (!this.active || this.frameNode?.animating) return;
      const cb = this.onConfirmCallback;
      this.close();
      if (typeof cb === 'function') cb();
    }

    bindKeyboard() {
      this.unbindKeyboard();
      this.keyHandler = (e) => {
        if (!this.active) return;
        const menuModal = this.isMenuModal();
        if (e.code === 'Space' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          if (!menuModal) this.confirm();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.close();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (menuModal) this.confirm();
        }
      };
      window.addEventListener('keydown', this.keyHandler, true);
    }

    unbindKeyboard() {
      if (this.keyHandler) {
        window.removeEventListener('keydown', this.keyHandler, true);
        this.keyHandler = null;
      }
    }

    getTurnSummaryMetrics(state) {
      if (!state) return { destroyedPts: 0, overflowPts: 0, diseaseDamage: 0 };
      const resolver = global.SigilResolver;
      const resonantSigilIds = resolver?.resonantSigils || new Set();
      const resonantArchZoneIds = resolver?.resonantArchZoneIds || global.SigilEngine?.lastResonantArchZoneIds || new Set();

      // 1. Identify all unique disease bodies (PlagueShape IDs) being destroyed this turn
      const destroyedPIds = new Set();

      // A. Resonant Sigil Detonations over Phased Disease
      if (resonantSigilIds.size > 0 && resolver?.activeSigils && state.board) {
        const resonantSigils = resolver.activeSigils.filter(s => resonantSigilIds.has(s.id));
        resonantSigils.forEach(sigil => {
          (sigil.tiles || []).forEach(tk => {
            const tile = state.board.get(tk);
            if (tile && tile.phased && tile.underneath) {
              const under = tile.underneath;
              const pId = under.plagueId || (global.ComponentDisease?.shapes ? Array.from(global.ComponentDisease.shapes.values()).find(s => s.components.some(c => c.key === tk))?.id : null);
              if (pId) destroyedPIds.add(pId);
            }
          });
        });
      }

      // B. Resonant Phase-Enhanced Arch zones
      if (state.archZones?.length > 0) global.SpellArch?.syncArchZones?.(state.archZones);
      if (resonantArchZoneIds.size > 0 && state.archZones && state.board) {
        state.archZones.forEach(z => {
          if (!resonantArchZoneIds.has(z.id) && !resonantArchZoneIds.has(`${z.center?.q},${z.center?.r}`)) return;
          if (z.enchantment === 'phase') {
            (z.flowerTiles || []).forEach(tk => {
              const t = state.board.get(tk);
              if (t && (t.color === 'disease' || t.plagueId)) {
                const pId = t.plagueId || (global.ComponentDisease?.shapes ? Array.from(global.ComponentDisease.shapes.values()).find(s => s.components.some(c => c.key === tk))?.id : null);
                if (pId) destroyedPIds.add(pId);
              }
            });
          }
        });
      }

      // C. Burn Destruction: Single-tile Burn & Burn Arch
      if (state.board) {
        if (state.archZones?.length > 0) {
          const burnZones = state.archZones.filter(z => z.enchantment === 'burn');
          burnZones.forEach(bz => {
            (bz.flowerTiles || []).forEach(tk => {
              const t = state.board.get(tk);
              if (t && (t.color === 'disease' || t.plagueId)) {
                const pId = t.plagueId || (global.ComponentDisease?.shapes ? Array.from(global.ComponentDisease.shapes.values()).find(s => s.components.some(c => c.key === tk))?.id : null);
                if (pId) destroyedPIds.add(pId);
              }
            });
          });
        }
        for (const [tk, tile] of state.board.entries()) {
          if (tile && tile.burned && tile.underneath) {
            const under = tile.underneath;
            if (under.color === 'disease' || under.plagueId) {
              const pId = under.plagueId || (global.ComponentDisease?.shapes ? Array.from(global.ComponentDisease.shapes.values()).find(s => s.components.some(c => c.key === tk))?.id : null);
              if (pId) destroyedPIds.add(pId);
            }
          }
        }
      }

      const destroyedPts = destroyedPIds.size;

      // 2. Impending Damage (used to predict Last Breath Heal holds before counting Overflow)
      let coveredDamage = 0;
      if (state.board) {
        for (const [tk, tile] of state.board.entries()) {
          if (tile && tile.coveredComponent) {
            const pId = tile.plagueId || (global.ComponentDisease?.shapes ? Array.from(global.ComponentDisease.shapes.values()).find(s => s.components.some(c => c.key === tk))?.id : null);
            if (!pId || !destroyedPIds.has(pId)) coveredDamage++;
          }
        }
      }

      let offBoardDiseaseDamage = 0;
      if (global.ComponentDisease?.shapes) {
        for (const shape of global.ComponentDisease.shapes.values()) {
          if (shape.offBoard && !destroyedPIds.has(shape.id)) offBoardDiseaseDamage++;
        }
      }

      const activeDmg = state.activeDamageTiles || [];
      const overhangDamage = activeDmg.filter(t => !t.plagueShapeId && !t.isPlacedPlague && t.color !== 'disease').length;
      const incomingDamage = coveredDamage + offBoardDiseaseDamage + overhangDamage;
      const netHp = state.hp + (state.pendingHeal || 0) - incomingDamage;
      let neededHealSpells = (incomingDamage > 0 && netHp <= 0) ? Math.ceil(Math.max(1, 1 - netHp) / 4) : 0;

      // 3. Spell Overflow Bonus Points (excluding Heal tokens held for Last Breath defense)
      let overflowPts = state.overflowSpells ? state.overflowSpells.length : 0;
      if (resonantSigilIds.size > 0 && resolver?.activeSigils) {
        const math = global.HexMath;
        const resonantSigils = resolver.activeSigils.filter(s => resonantSigilIds.has(s.id)).slice();
        resonantSigils.forEach(s => {
          if (!s.vertex && math?.findVertexForTiles) s.vertex = math.findVertexForTiles(s.tiles);
          s.vertexId = (s.vertex && math?.getVertexId) ? (math.getVertexId(s.vertex) || 999999) : (s.vertexId ?? 999999);
        });
        resonantSigils.sort((a, b) => a.vertexId - b.vertexId);

        const tempCharges = new Map();
        (state.spellbook || []).forEach(s => tempCharges.set(s.formula || s.name, s.charges ?? 0));
        let curBookLen = (state.spellbook || []).length;
        const maxCap = state.spellbookCapacity || 6;

        resonantSigils.forEach(sigil => {
          const isHeal = (sigil.formula === 'PPB' || sigil.spell?.toLowerCase() === 'heal' || sigil.element?.toLowerCase() === 'feral');
          if (isHeal && neededHealSpells > 0) {
            neededHealSpells--;
            return;
          }
          const key = sigil.formula;
          if (tempCharges.has(key)) {
            const curC = tempCharges.get(key);
            if (curC < 3) { tempCharges.set(key, curC + 1); sigil.targetDestination = 'spellbook'; }
            else { overflowPts++; sigil.targetDestination = 'score'; }
          } else if (curBookLen < maxCap) {
            tempCharges.set(key, 1);
            curBookLen++;
            sigil.targetDestination = 'spellbook';
          } else {
            overflowPts++;
            sigil.targetDestination = 'score';
          }
        });
      }

      return { destroyedPts, overflowPts, diseaseDamage: coveredDamage + offBoardDiseaseDamage };
    }
  }

  TurnConfirmPopupClass._fontSciFae = fontSciFae;

  const instance = new TurnConfirmPopupClass();
  global.TurnConfirmPopupClass = TurnConfirmPopupClass;
  global.TurnConfirmPopup = instance;
})(typeof window !== 'undefined' ? window : this);

(function (global) {
  'use strict';

  const TurnConfirmPopupClass = global.TurnConfirmPopupClass;
  if (!TurnConfirmPopupClass) return;

  const fontSciFae = TurnConfirmPopupClass._fontSciFae;
  const proto = TurnConfirmPopupClass.prototype;

  const makePodStyle = (col, bg, bgOp, isDouble = false, spread = 6) => {
    if (global.UIPodFactory?.makeStyle) {
      const s = global.UIPodFactory.makeStyle(col, bg, isDouble, bgOp);
      if (s.innerHighlight) s.innerHighlight.spread = spread;
      return s;
    }
    return {
      bgColor: bg, bgOpacity: bgOp,
      innerHighlight: { enabled: true, color: col, sharpEdgeColor: col, spread, intensity: 0.80, steps: 3 },
      outerHighlight: isDouble
        ? { enabled: true, color: col, sharpEdgeColor: col, spread: 8, intensity: 0.75, steps: 3 }
        : { enabled: false }
    };
  };

  const drawLabel = (ctx, text, x, y, size, withShadow = false) => {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 ${size}px ${fontSciFae}`;
    if (withShadow) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
      ctx.fillText(text, x + 0.5, y + 0.5);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x, y);
  };

  const drawBezelHex = (ctx, hx, hy, hr, col, bgOp, borderOp) => {
    const bz = global.HexBezelRenderer;
    if (!bz) {
      global.HexMath?.drawHexagon?.(ctx, hx, hy, hr, col, col, 2.0);
      return;
    }
    const verts = [];
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 180) * (30 + 60 * k);
      verts.push({ x: hx + hr * Math.cos(a), y: hy + hr * Math.sin(a) });
    }
    bz.renderFrameBezel(ctx, verts, {
      bgColor: col, bgOpacity: bgOp, strokeColor: col, strokeOpacity: borderOp,
      innerHighlight: {
        enabled: true, color: col, steps: 3, stepThickness: 2.0,
        borderOpacity: borderOp, stepDecrement: 0.25, zoom: 1.0, drawBoundaryLine: false
      }
    });
  };

  const drawSandwichIcon = (ctx, ix, iy, iconSize, hexCol, polyKey) => {
    const hexRadius = iconSize * 1.45;
    const pulseTime = global.BoardRenderer?.pulseTime ?? (performance.now() * 0.0025);
    const pulse = (Math.sin(pulseTime * 0.625) + 1.0) * 0.5;
    const pBg = Math.min(1.0, 0.10 + 0.34 * pulse);
    const pBorder = Math.min(1.0, 0.20 + 0.68 * pulse);
    drawBezelHex(ctx, ix, iy, hexRadius, hexCol, pBg, pBorder);
    global.PolyhedronRenderer?.drawComponent?.(ctx, ix, iy, iconSize, polyKey, 0, false, false, 1.0);
    drawBezelHex(ctx, ix, iy, hexRadius, hexCol, pBg, pBorder);
  };

  proto.buildNode = function() {
    const { HexNode, HexTraits: traits } = global;
    if (!HexNode || !traits) return null;

    const self = this;
    const cfg = this.config;
    const isMenuSubPods = !!this.options?.title;
    const isPromptModal = !!this.options?.promptText && !isMenuSubPods;
    const isCenteredModal = isMenuSubPods || isPromptModal;
    const fHighlightColor = this.options?.frameColor || (isCenteredModal ? '#ff3333' : '#10f000');

    const frame = new HexNode({
      id: 'turn-confirm-frame',
      position: isCenteredModal ? { x: 0, y: 0 } : { x: cfg.frameX, y: cfg.frameY },
      wBase: isMenuSubPods ? 733 : (isPromptModal ? 690 : cfg.frameW),
      hBase: isMenuSubPods ? 380 : (isPromptModal ? 200 : cfg.frameH),
      apex: isMenuSubPods ? 116 : (isPromptModal ? 60 : cfg.frameApex),
      orientation: 'flat',
      style: makePodStyle(fHighlightColor, 'rgba(5, 10, 20, 0.96)', 0.96, !!this.options?.isDouble, 8)
    });
    frame.isCustomSized = true;
    frame.offsetX = isCenteredModal ? 0 : cfg.frameX;
    frame.offsetY = isCenteredModal ? 0 : cfg.frameY;
    frame.addTrait(new traits.ButtonTrait({ hoverGlowColor: fHighlightColor, onClick: () => self.confirm() }));

    if (isMenuSubPods) {
      const rCfg = global.GameSettingsRenamePopup?.config || {};
      const pH = rCfg.height ?? 100, pApex = rCfg.apex ?? 32;
      const rowY = rCfg.rowY ?? 13, ySpacing = rCfg.ySpacing ?? 64;
      const textSize = rCfg.textSize ?? 44, textY = rCfg.textY ?? 3;
      const rows = [
        ['delete-sub-top', rowY - ySpacing, this.options?.topW || (rCfg.topW ?? 740), this.options?.topText || 'Are You Sure?'],
        ['delete-sub-btm', rowY + ySpacing, this.options?.bottomW || (rCfg.bottomW ?? 180), this.options?.bottomText || 'Delete']
      ];
      rows.forEach(([id, y, w, textStr]) => {
        const pod = new HexNode({
          id, position: { x: 0, y }, wBase: w, hBase: pH, apex: pApex, orientation: 'flat',
          style: makePodStyle(fHighlightColor, 'rgba(15, 23, 42, 1.0)', 1.0, false, 6)
        });
        pod.inert = true;
        pod.addTrait({ name: `${id}-render`, render(ctx) { ctx.save(); drawLabel(ctx, textStr, 0, textY, textSize, true); ctx.restore(); } });
        frame.addChild(pod);
      });
    } else {
      const m = this.getTurnSummaryMetrics(global.GameState);
      const isUnplaced = !global.GameState?.placedThisTurn;
      const isZeroBonus = (m.destroyedPts === 0 && m.overflowPts === 0);

      if (isPromptModal || isUnplaced || isZeroBonus) {
        const promptText = isPromptModal ? this.options.promptText : (isUnplaced ? 'Scatter Unplaced Material' : 'Confirm End Turn?');
        const promptSize = isPromptModal ? 48 : cfg.msgTextSize;
        const promptY = isPromptModal ? 4 : cfg.msgTextY;
        frame.addTrait({
          name: 'turn-confirm-prompt',
          render(ctx) { ctx.save(); drawLabel(ctx, promptText, 0, promptY, promptSize, false); ctx.restore(); }
        });
      } else {
        const metrics = [
          ['turn-metric-left', -cfg.subPodSpacing * 0.5, '#3d6eff', 'orange', `+${m.overflowPts}`],
          ['turn-metric-right', cfg.subPodSpacing * 0.5, '#ef4444', 'disease', `+${m.destroyedPts}`]
        ];
        metrics.forEach(([id, x, hexCol, polyKey, textStr]) => {
          const pod = new HexNode({
            id, position: { x, y: cfg.subPodY }, wBase: cfg.subPodW, hBase: cfg.subPodH, apex: cfg.subPodApex, orientation: 'flat',
            style: makePodStyle('#953ffd', 'rgba(15, 23, 42, 1.0)', 1.0, false, 6)
          });
          pod.inert = true;
          pod.addTrait({
            name: `${id}-render`,
            render(ctx) {
              ctx.save();
              drawSandwichIcon(ctx, cfg.iconX, 0, cfg.iconSize, hexCol, polyKey);
              drawLabel(ctx, textStr, cfg.textX, cfg.textY, cfg.textSize, false);
              ctx.restore();
            }
          });
          frame.addChild(pod);
        });
      }
    }

    this.frameNode = frame;
    frame.visible = true;
    return frame;
  };

  proto.buildScene = function() {
    const frame = this.buildNode();
    if (!frame) return;
    this.containerNode = frame;
    if (global.HexUIEngine?.setStudioOverlay) {
      global.HexUIEngine.setStudioOverlay(frame);
    }
  };

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Turn_Confirm_Popup', global.TurnConfirmPopup);
})(typeof window !== 'undefined' ? window : this);
