/**
 * @fileoverview Polyeris/cells/ui/Polyeris_Recruit_Render.js - 3x3 Recruit Grid & Bard Rules Stage Rendering
 * @description Extends PolyerisRecruitCanvasClass.prototype with HexNode stage builders,
 *   slot cursor styling, fallback name-bar rendering, and Bard Rules detail canvas rendering.
 */
(function(global) {
  'use strict';

  const Cls = global.PolyerisRecruitCanvasClass;
  const Proto = Cls?.prototype || (global.PolyerisRecruitCanvas && Object.getPrototypeOf(global.PolyerisRecruitCanvas));
  if (!Proto || !Cls?._helpers) {
    console.error('[Polyeris_Recruit_Render] Missing PolyerisRecruitCanvasClass; load Polyeris_Recruit_Canvas.js first.');
    return;
  }
  const { FONT_FAMILY, RECRUIT_SLOTS, BASE_W, BASE_H, BASE_APEX, BASE_SPACING, BASE_TILE_RADIUS, computeLockedHexApex, createDefaultRecruitCanvasConfig } = Cls._helpers;

  Proto._buildGridStage = function() {
    const HexNode = global.HexNode;
    const traits = global.HexTraits;
    if (!this.gridFrame || !HexNode || !traits) return;
    this.gridFrame.children = [];

    const self = this;
    const st = global.PolyerisState;
    const player = this._getContextPlayer();
    const ownerHex = st ? st.getColorHex(player.colorKey) : '#38bdf8';

    if (this.gridFrame.style?.innerHighlight) {
      this.gridFrame.style.innerHighlight.color = ownerHex;
      this.gridFrame.style.innerHighlight.sharpEdgeColor = ownerHex;
      this.gridFrame.invalidateCache?.();
    }

    const rCfg = this.recruitConfig || createDefaultRecruitCanvasConfig();
    const tileRadius = Math.max(32, Number(rCfg.tileRadius) || BASE_TILE_RADIUS);
    const spacing = Math.max(40, Number(rCfg.gridSpacing) || BASE_SPACING);
    const dx = spacing;
    const dy = spacing * (Math.sqrt(3) * 0.5);
    const wBase = tileRadius * Math.sqrt(3);
    const hBase = tileRadius;
    const apex = tileRadius * 0.5;

    RECRUIT_SLOTS.forEach((slot, idx) => {
      const cx = (slot.q + slot.r * 0.5) * dx;
      const cy = slot.r * dy;
      const { enabled } = this._getSlotActiveState(slot);
      const isCursor = (idx === this.cursorIdx);
      const borderCol = isCursor ? '#ff9214' : (enabled ? ownerHex : '#475569');

      const btn = new HexNode({
        id: `polyeris-recruit-slot-${slot.key}`,
        position: { x: cx, y: cy },
        wBase, hBase, apex, orientation: 'pointy',
        style: {
          bgColor: '#0f172a',
          bgOpacity: enabled ? 0.55 : 0.25,
          strokeColor: borderCol,
          strokeOpacity: isCursor ? 0.95 : (enabled ? 0.72 : 0.35),
          innerHighlight: {
            enabled: true, color: borderCol, sharpEdgeColor: borderCol,
            spread: 6, intensity: isCursor ? 0.95 : (enabled ? 0.75 : 0.35), steps: 3
          },
          outerHighlight: {
            enabled: isCursor, color: '#ff9214', sharpEdgeColor: '#ff9214',
            blur: 8, intensity: 0.90, lineWidth: 2.0, steps: 3
          }
        }
      });

      btn.addTrait({
        name: `recruit-slot-render-${slot.key}`,
        render(ctx) {
          if (slot.isBardRules) {
            const bCfg = self.recruitConfig || createDefaultRecruitCanvasConfig();
            const bSize = Math.max(10, Number(bCfg.bardBtnTextSize) || 48);
            const bHalfGap = (Number.isFinite(Number(bCfg.bardBtnLineSpacing)) ? Number(bCfg.bardBtnLineSpacing) : 54) * 0.5;
            const bOffsetY = Number.isFinite(Number(bCfg.bardBtnTextY)) ? Number(bCfg.bardBtnTextY) : 2;
            ctx.save();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = `400 ${bSize}px ${FONT_FAMILY()}`;
            ctx.fillStyle = '#ffffff';
            ctx.fillText('Bard', 0, bOffsetY - bHalfGap);
            ctx.fillText('Rules', 0, bOffsetY + bHalfGap);
            ctx.restore();
            return;
          }

          // Render CheTo (ghosted if unaffordable/unavailable, active if valid)
          if (global.ChetoRenderer) {
            const { enabled: isActive } = self._getSlotActiveState(slot);
            ctx.save();
            if (!isActive) ctx.globalAlpha *= 0.35;
            global.ChetoRenderer.renderCheto(ctx, 0, 0, tileRadius * 0.92, slot.key, {
              activeBaseShape: player.shapeKey || 'triangle',
              baseOrientation: player.orientation || 'pointy',
              chetoColor: player.colorKey || 'shift',
              bardMode: false
            });
            ctx.restore();
          }
        }
      });

      btn.addTrait(new traits.ButtonTrait({
        hoverGlowColor: '#ff9214',
        soundClick: false,
        onHover: () => {
          if (self.cursorIdx !== idx) {
            self.cursorIdx = idx;
            self._syncSlotCursorStyles();
          }
        },
        onClick: () => {
          self.cursorIdx = idx;
          self._syncSlotCursorStyles();
          self.confirmCurrentSlot();
        }
      }));

      this.gridFrame.addChild(btn);
    });

    // Top overlay pass so the highlighted CheTo's 100%-opaque name tag renders above all slots
    const tagOverlay = new HexNode({
      id: 'polyeris-recruit-nametag-overlay',
      position: { x: 0, y: 0 },
      wBase: BASE_W, hBase: BASE_H, apex: BASE_APEX, orientation: 'flat',
      cacheBezel: false,
      inert: true,
      pointerEvents: 'none',
      style: { bgOpacity: 0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
    });
    tagOverlay.addTrait({
      name: 'recruit-nametag-overlay-render',
      render(ctx) {
        const idx = self.cursorIdx;
        const slot = RECRUIT_SLOTS[idx];
        if (!slot || slot.isBardRules) return;
        const curCfg = self.recruitConfig || createDefaultRecruitCanvasConfig();
        const curSpacing = Math.max(40, Number(curCfg.gridSpacing) || BASE_SPACING);
        const curDx = curSpacing;
        const curDy = curSpacing * (Math.sqrt(3) * 0.5);
        const slotX = (slot.q + slot.r * 0.5) * curDx;
        const slotY = slot.r * curDy;
        const tag = self._getSlotTagText(slot);
        const barCfg = Object.assign({}, curCfg, {
          barApex: computeLockedHexApex(curCfg.barHBase),
          bgOpacity: 1.0,
          strokeOpacity: 1.0,
          innerSpread: 8,
          innerIntensity: 0.80,
          innerSteps: 3,
          outerBlur: 8,
          outerIntensity: 0.80,
          outerSteps: 3,
          forceOpaque: true,
          fontFamily: FONT_FAMILY()
        });

        ctx.save();
        ctx.translate(slotX, slotY);
        if (global.UIViewButton?.drawBottomHexBar) {
          global.UIViewButton.drawBottomHexBar(ctx, tag, ownerHex, '#ffffff', barCfg);
        } else {
          self._drawFallbackNameBar(ctx, tag, ownerHex, barCfg);
        }
        ctx.restore();
      }
    });
    this.gridFrame.addChild(tagOverlay);
  };

  Proto._syncSlotCursorStyles = function() {
    if (!this.gridFrame) return;
    const st = global.PolyerisState;
    const player = this._getContextPlayer();
    const ownerHex = st ? st.getColorHex(player.colorKey) : '#38bdf8';

    this.gridFrame.children.forEach((btn, idx) => {
      const slot = RECRUIT_SLOTS[idx];
      if (!slot || !btn.style) return;
      const { enabled } = this._getSlotActiveState(slot);
      const isCursor = (idx === this.cursorIdx);
      const borderCol = isCursor ? '#ff9214' : (enabled ? ownerHex : '#475569');
      btn.style.strokeColor = borderCol;
      btn.style.strokeOpacity = isCursor ? 0.95 : (enabled ? 0.72 : 0.35);
      if (btn.style.innerHighlight) {
        btn.style.innerHighlight.color = borderCol;
        btn.style.innerHighlight.sharpEdgeColor = borderCol;
        btn.style.innerHighlight.intensity = isCursor ? 0.95 : (enabled ? 0.75 : 0.35);
      }
      if (btn.style.outerHighlight) {
        btn.style.outerHighlight.enabled = isCursor;
        btn.style.outerHighlight.color = '#ff9214';
        btn.style.outerHighlight.sharpEdgeColor = '#ff9214';
      }
      btn.invalidateCache?.();
    });
  };

  Proto._drawFallbackNameBar = function(ctx, label, primColor, cfg = this.recruitConfig) {
    const barW = cfg?.barWBase ?? 288;
    const barH = cfg?.barHBase ?? 84;
    const ap = cfg?.barApex ?? computeLockedHexApex(barH);
    const hw = barW * 0.5, hh = barH * 0.5;
    ctx.save();
    ctx.globalAlpha = 1.0;
    ctx.translate(cfg?.barX || 0, cfg?.barY ?? 104);
    ctx.beginPath();
    ctx.moveTo(-hw, -hh); ctx.lineTo(hw, -hh); ctx.lineTo(hw + ap, 0);
    ctx.lineTo(hw, hh); ctx.lineTo(-hw, hh); ctx.lineTo(-(hw + ap), 0);
    ctx.closePath();
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.strokeStyle = primColor || '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${cfg?.textSize ?? 48}px ${FONT_FAMILY()}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cfg?.textX || 0, cfg?.textY ?? 4);
    ctx.restore();
  };

  /**
   * Mirrors Sigil_Nook_Canvas_1.1 buildDetailStage, flanking with base-less Bard CheTos.
   */
  Proto._buildBardRulesStage = function() {
    const HexNode = global.HexNode;
    if (!this.detailFrame || !HexNode) return;
    this.detailFrame.children = [];

    const self = this;
    const st = global.PolyerisState;
    const player = this._getContextPlayer();
    const primColor = st ? st.getColorHex(player.colorKey) : '#38bdf8';
    const secColor = '#ffffff';
    const cfg = this.bardRulesConfig;

    if (this.detailFrame.style) {
      if (this.detailFrame.style.innerHighlight) {
        this.detailFrame.style.innerHighlight.color = primColor;
        this.detailFrame.style.innerHighlight.sharpEdgeColor = primColor;
      }
      this.detailFrame.style.outerHighlight = {
        enabled: true, color: secColor, sharpEdgeColor: secColor,
        blur: 8, intensity: 0.80, lineWidth: 1.5, steps: 3
      };
      if (global.BorderTuningLab?.applyGroupStyle) {
        global.BorderTuningLab.applyGroupStyle(this.detailFrame, 'group-sigil-detail');
      }
      this.detailFrame.invalidateCache?.();
    }

    // 1. Centered Large Flat-Top Hex Title Bar ("Bard Rules")
    const titleBar = new HexNode({
      id: 'polyeris-bard-title-bar',
      position: { x: 0, y: cfg.titleY },
      wBase: 338, hBase: 83, apex: 24, orientation: 'flat',
      style: {
        bgColor: '#000000', bgOpacity: 0.90, strokeColor: secColor, strokeOpacity: 0.80,
        innerHighlight: { enabled: true, color: primColor, sharpEdgeColor: primColor, spread: 8, intensity: 0.80, steps: 3 },
        outerHighlight: { enabled: true, color: secColor, sharpEdgeColor: secColor, blur: 8, intensity: 0.80, lineWidth: 1.5, steps: 3 }
      }
    });
    if (global.BorderTuningLab?.applyGroupStyle) global.BorderTuningLab.applyGroupStyle(titleBar, 'group-sigil-detail');
    titleBar.addTrait({
      name: 'bard-title-render',
      render(ctx) {
        ctx.save();
        ctx.font = `400 50px ${FONT_FAMILY()}`;
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = primColor;
        ctx.shadowBlur = 8;
        ctx.fillText('Bard Rules', 0, 3);
        ctx.restore();
      }
    });
    this.detailFrame.addChild(titleBar);

    // 2. Flanking Bard CheTos WITHOUT outer player polygon (omitBaseShape: true)
    const halfSpan = (cfg.emblemSpacing ?? 640) * 0.5;
    const embR = cfg.emblemSize ?? 80;
    [-halfSpan, halfSpan].forEach((posX, i) => {
      const flank = new HexNode({
        id: `polyeris-bard-flank-${i === 0 ? 'left' : 'right'}`,
        position: { x: posX, y: cfg.titleY },
        wBase: embR * 2, hBase: embR * 2, apex: 0, orientation: 'flat',
        style: { bgColor: 'rgba(0,0,0,0)', bgOpacity: 0 }
      });
      flank.addTrait({
        name: 'bard-flank-render',
        render(ctx) {
          if (global.ChetoRenderer) {
            global.ChetoRenderer.renderCheto(ctx, 0, 0, embR, 'bard', {
              chetoColor: player.colorKey || 'shift',
              bardMode: false,
              omitBaseShape: true
            });
          }
        }
      });
      this.detailFrame.addChild(flank);
    });

    // 3. Centered Tunable Description Frame & Wrapped Inner Text
    const descFrame = new HexNode({
      id: 'polyeris-bard-desc-frame',
      position: { x: cfg.frameX || 0, y: cfg.frameY ?? 96 },
      wBase: Math.max(200, cfg.frameW ?? 733),
      hBase: Math.max(120, cfg.frameH ?? 420),
      apex: Math.max(12, cfg.frameApex ?? 116),
      orientation: 'flat',
      style: {
        bgColor: '#000000', bgOpacity: 0.90, strokeColor: secColor, strokeOpacity: 0.80,
        innerHighlight: { enabled: true, color: primColor, sharpEdgeColor: primColor, spread: 8, intensity: 0.80, steps: 3 },
        outerHighlight: { enabled: true, color: secColor, sharpEdgeColor: secColor, blur: 8, intensity: 0.80, lineWidth: 1.5, steps: 3 }
      }
    });
    if (global.BorderTuningLab?.applyGroupStyle) global.BorderTuningLab.applyGroupStyle(descFrame, 'group-sigil-detail');
    descFrame.addTrait({
      name: 'bard-desc-text-render',
      render(ctx) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `400 ${cfg.textSize ?? 34}px ${FONT_FAMILY()}`;
        ctx.fillStyle = '#ffffff';
        self._wrapText(
          ctx,
          cfg.descriptionText || '',
          cfg.textX || 0,
          cfg.textY || 0,
          Math.max(120, cfg.textW ?? 760),
          Math.max(16, cfg.lineHeight ?? 46)
        );
        ctx.restore();
      }
    });
    this.detailFrame.addChild(descFrame);
  };

  Proto._wrapText = function(ctx, text, x, yOffset, maxWidth, lineHeight) {
    if (!text) return;
    const paragraphs = String(text).split('\n');
    const lines = [];
    for (let p = 0; p < paragraphs.length; p++) {
      const para = paragraphs[p];
      if (!para.trim()) { lines.push(''); continue; }
      const words = para.split(' ').filter(w => w.length > 0);
      let cur = '';
      for (let n = 0; n < words.length; n++) {
        const test = cur ? `${cur} ${words[n]}` : words[n];
        if (ctx.measureText(test).width > maxWidth && cur) {
          lines.push(cur);
          cur = words[n];
        } else {
          cur = test;
        }
      }
      if (cur) lines.push(cur);
    }
    if (!lines.length) return;
    const startY = yOffset - ((lines.length - 1) * lineHeight * 0.5);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]) ctx.fillText(lines[i], x, startY + i * lineHeight);
    }
  };
})(typeof window !== 'undefined' ? window : this);
