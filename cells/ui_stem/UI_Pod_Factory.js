/**
 * @fileoverview cells/ui_stem/UI_Pod_Factory.js - Shared Hex UI Pod, List & Sidebar Button Stem Cell
 * @description Single source of truth for standard HexNode menu primitives across all games:
 *   - makeStyle, FONT_FAMILY, DEFAULT_DIMS
 *   - setupListContainer (960x800 scrollable ListTrait layout + wheel clamping)
 *   - renderColumn (declarative blueprint renderer: header, base, preset_name, half/full stepper, custom)
 *   - createHeaderPod, createBaseButtonPod, createPresetNamePod (with epigenetic flank hooks), createStepperPod
 *   - makeSidebarBtn (unified Left/Right sidebar button with nav arrows, multi-line text, hotkeys, & flank icons)
 */

(function(global) {
  'use strict';

  const DEFAULT_DIMS = Object.freeze({
    headerW: 640, headerH: 72, headerApex: 22, headerSpacing: 20,
    podW: 870, podH: 154, podApex: 42, podSpacing: 12
  });

  function getFontFamily() {
    return global.ACTIVE_FONT_FAMILY || '"Sci-Fae", "SciFaePseudoScript10", "Orbitron", sans-serif';
  }

  function makeStyle(col = '#10f000', bg = 'rgba(7, 12, 24, 0.93)', isDouble = false, bgOp = 1.0) {
    return {
      bgColor: bg,
      bgOpacity: bgOp,
      innerHighlight: { enabled: true, color: col, sharpEdgeColor: col, spread: 8, intensity: 0.80, steps: 3 },
      outerHighlight: { enabled: !!isDouble, color: col, sharpEdgeColor: col, blur: 8, intensity: 0.82, steps: 3 }
    };
  }

  function alphaOfHost(host, explicitFrame = null) {
    if (explicitFrame) return explicitFrame.contentAlpha ?? 1.0;
    if (typeof host?._alphaOfFrame === 'function') return host._alphaOfFrame();
    return host?.getActiveFrame?.()?.contentAlpha ?? 1.0;
  }

  function dimsOf(host) {
    return host?.dims || DEFAULT_DIMS;
  }

  function prefixOf(host, opts) {
    return opts?.idPrefix || host?._uiIdPrefix || 'hub';
  }

  // ==========================================================================
  // 1. SCROLLABLE 960x800 LIST CONTAINER (ListTrait + Wheel + Clamping)
  // ==========================================================================
  function createScrollList(frame, opts = {}) {
    const { HexNode, HexTraits } = global;
    if (!HexNode || !HexTraits || !frame) return null;

    const d = opts.dims || DEFAULT_DIMS;
    const idPrefix = opts.idPrefix || 'hub';
    const wBase = opts.wBase || frame.dimensions?.wBase || 960;
    const hBase = opts.hBase || frame.dimensions?.hBase || 800;
    const apex = opts.apex ?? frame.dimensions?.apex ?? 220;
    const prevS = opts.scrollOffset ?? 0;
    const prevT = opts.targetScrollOffset ?? prevS;

    const listContainer = new HexNode({
      id: `${idPrefix}-menu-list`,
      position: { x: 0, y: 0 },
      wBase, hBase, apex,
      orientation: 'flat',
      clipContent: false,
      style: { bgOpacity: 0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
    });

    const listTrait = new HexTraits.ListTrait({
      slotHeight: d.podH,
      spacing: d.podSpacing,
      capacity: opts.capacity || 4,
      allowManualScroll: true
    });
    listTrait.scrollOffset = Math.min(0, prevS);
    listTrait.targetScrollOffset = Math.min(0, prevT);

    listTrait.layoutChildren = function() {
      if (!this.node || !this.node.children.length) return;
      this.clampScroll?.();
      const ch = frame.dimensions?.hBase || hBase;
      let curY = -ch * 0.5 + 40 + this.scrollOffset;
      for (let i = 0; i < this.node.children.length; i++) {
        const item = this.node.children[i];
        const h = item.dimensions?.hBase || d.podH;
        item.position.x = 0;
        item.position.y = curY + h * 0.5;
        curY += h + (i === 0 ? d.headerSpacing : d.podSpacing);
      }
      this.node._dirtyGeometry = true;
    };

    listTrait.getMaxScroll = function() {
      if (!this.node) return 0;
      let total = 0;
      for (let i = 0; i < this.node.children.length; i++) {
        total += (this.node.children[i].dimensions?.hBase || d.podH) + (i === 0 ? d.headerSpacing : d.podSpacing);
      }
      return Math.max(0, total - d.podSpacing - (frame.dimensions?.hBase || hBase) + 80);
    };

    listTrait.handleWheel = function(dy) {
      this.scrollBy(-dy * 0.6, false);
    };

    listContainer.addTrait(listTrait);
    listContainer.addTrait({
      name: `${idPrefix}-list-scroll`,
      render: () => { listTrait.update?.(); }
    });
    frame.addChild(listContainer);

    return { listContainer, listTrait };
  }

  function setupListContainer(host, targetFrame = null, opts = {}) {
    const frame = targetFrame || host?.getActiveFrame?.();
    if (!frame) return null;
    const prevS = (host._nextScroll !== undefined) ? host._nextScroll : (host.listTrait?.scrollOffset || 0);
    const prevT = (host._nextTargetScroll !== undefined) ? host._nextTargetScroll : (host.listTrait?.targetScrollOffset || 0);
    host._nextScroll = undefined;
    host._nextTargetScroll = undefined;

    const created = createScrollList(frame, Object.assign({
      dims: dimsOf(host),
      idPrefix: prefixOf(host, opts),
      scrollOffset: prevS,
      targetScrollOffset: prevT
    }, opts));
    if (!created) return null;

    host.listContainer = created.listContainer;
    host.listTrait = created.listTrait;
    return created;
  }

  // ==========================================================================
  // 2. STANDARD POD FACTORIES (Header, Base Button, Preset Name, Stepper)
  // ==========================================================================
  function createHeaderPod(host, titleText, opts = {}) {
    const d = opts.dims || dimsOf(host);
    const idPrefix = prefixOf(host, opts);
    const frame = opts.frame || null;
    const cfg = opts.subPodConfig || host?.subPodConfig || {};
    const borderCol = opts.color || '#10f000';
    const h = new global.HexNode({
      id: opts.headerId || `${idPrefix}-col-header`,
      wBase: d.headerW, hBase: d.headerH, apex: d.headerApex,
      orientation: 'flat', inert: true,
      style: makeStyle(borderCol)
    });
    const hSize = cfg.headerTextSize ?? opts.fontSize ?? 42;
    const hY = cfg.headerTextY ?? 2;
    h.addTrait({
      name: 'hdr-txt',
      render(ctx) {
        ctx.save();
        ctx.globalAlpha *= alphaOfHost(host, frame);
        ctx.font = `400 ${hSize}px ${getFontFamily()}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(titleText || '', 0, hY);
        ctx.restore();
      }
    });
    return h;
  }

  function createBaseButtonPod(host, item, opts = {}) {
    const { HexNode, HexTraits } = global;
    const d = opts.dims || dimsOf(host);
    const idPrefix = prefixOf(host, opts);
    const frame = opts.frame || null;
    const cfg = opts.subPodConfig || host?.subPodConfig || {};
    const col = item.color || '#10f000';
    const bgCol = item.bgColor || (item.isDoubleBorder ? 'rgba(8,30,24,0.95)' : 'rgba(7,12,24,0.93)');

    const pod = new HexNode({
      id: item.nodeId || `${opts.baseIdPrefix || `${idPrefix}-pod`}-${item.id}`,
      wBase: item.wBase || d.podW, hBase: item.hBase || d.podH, apex: item.apex ?? d.podApex,
      orientation: 'flat',
      style: makeStyle(col, bgCol, !!item.isDoubleBorder)
    });

    if (!item.isReadOnly && typeof item.onClick === 'function') {
      pod.isSidebarButton = true;
      pod.addTrait(new HexTraits.ButtonTrait({
        hoverGlowColor: item.hoverGlowColor || col,
        allowGhostClick: !!item.allowGhostClick,
        onClick: () => { if (!pod.ghost || item.allowGhostClick) item.onClick(pod); }
      }));
    } else {
      pod.inert = true;
    }
    if (item.ghost) pod.ghost = true;

    const hasUnderline = !!item.underline || (item.id === 'fused-preset-name-btn');
    const bY = cfg.baseBtnTextY ?? 3;
    pod.addTrait({
      name: 'base-txt',
      render(ctx) {
        const a = alphaOfHost(host, frame) * (pod.ghost ? 0.38 : 1.0);
        ctx.save();
        ctx.globalAlpha *= a;
        const sz = item.fontSize || (item.id === 'fused-preset-name-btn'
          ? (cfg.presetNameBtnTextSize ?? 52)
          : (hasUnderline ? 50 : (cfg.baseBtnTextSize ?? 44)));
        ctx.font = `400 ${sz}px ${getFontFamily()}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const label = typeof item.getTitle === 'function' ? item.getTitle() : (item.title || '');
        if (hasUnderline) {
          const hw = ctx.measureText(label).width * 0.5 + 6;
          const ly = bY + Math.round(sz * 0.44);
          ctx.strokeStyle = col;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(-hw, ly);
          ctx.lineTo(hw, ly);
          ctx.stroke();
        }
        ctx.fillStyle = item.textColor || '#ffffff';
        ctx.fillText(label, 0, bY);
        if (typeof item.renderExtra === 'function') item.renderExtra(ctx, a, pod);
        ctx.restore();
      }
    });
    return pod;
  }

  function createPresetNamePod(host, item, opts = {}) {
    const { HexNode, HexTraits } = global;
    const d = opts.dims || dimsOf(host);
    const idPrefix = prefixOf(host, opts);
    const frame = opts.frame || null;
    const cfg = opts.subPodConfig || host?.subPodConfig || {};
    const col = item.color || '#10f000';
    const isRed = (col === '#ff3333');
    const isDouble = !isRed && !!item.isDoubleBorder;
    const bgCol = item.bgColor || (isDouble ? 'rgba(28,18,8,0.95)' : 'rgba(7,12,24,0.93)');

    const pod = new HexNode({
      id: item.nodeId || `${opts.presetIdPrefix || `${idPrefix}-pod`}-${item.id}`,
      wBase: item.wBase || d.podW, hBase: item.hBase || d.podH, apex: item.apex ?? d.podApex,
      orientation: 'flat',
      style: makeStyle(col, bgCol, isDouble)
    });

    if (!item.isReadOnly && typeof item.onClick === 'function') {
      pod.isSidebarButton = true;
      pod.addTrait(new HexTraits.ButtonTrait({
        hoverGlowColor: item.hoverGlowColor || col,
        allowGhostClick: !!item.allowGhostClick,
        onClick: () => item.onClick(pod)
      }));
    } else {
      pod.inert = true;
    }
    if (item.ghost) pod.ghost = true;

    const rowY = cfg.presetRowY ?? 0;
    const pH = cfg.presetHeight ?? 72;
    const pApex = cfg.presetApex ?? 20;
    const nameW = item.leftW || cfg.presetNameW || 530;
    const tagW = item.rightW || cfg.presetTagW || 230;
    const gap = item.subGap ?? cfg.presetSpacing ?? 54;
    const total = nameW + gap + tagW;
    const leftX = -total * 0.5 + nameW * 0.5;
    const rightX = total * 0.5 - tagW * 0.5;

    const leftCol = item.leftBorderColor || (isRed ? '#ff3333' : '#953ffd');
    const rightCol = item.rightBorderColor || (
      item.isRightSubDoubleOrange ? '#ff9214'
        : (isRed ? '#ff3333' : (item.isLockedPurple ? '#953ffd' : '#3d6eff'))
    );

    const leftClickable = !item.isReadOnly && typeof item.onLeftSubClick === 'function';
    const leftPod = new HexNode({
      id: `${idPrefix}-lsub-${item.id}`,
      position: { x: leftX, y: rowY }, wBase: nameW, hBase: pH, apex: pApex,
      orientation: 'flat', inert: !leftClickable,
      style: makeStyle(leftCol, item.leftBgColor || 'rgba(15,23,42,1.0)', !!item.isLeftSubDouble)
    });
    if (leftClickable) {
      leftPod.isSidebarButton = true;
      leftPod.addTrait(new HexTraits.ButtonTrait({
        hoverGlowColor: item.leftHoverGlowColor || '#ff9214',
        onClick: () => item.onLeftSubClick(leftPod)
      }));
    }

    const hasFlank = !!(item.renderFlanks || item.polyColor || item.chetoPreview);
    const maxLeftW = item.maxLeftW || (item.polyColor ? 300 : (item.chetoPreview ? 320 : (hasFlank ? 310 : (nameW - 40))));
    const leftSz = item.leftFontSize || cfg.presetNameTextSize || 32;
    const leftTY = cfg.presetNameTextY ?? 2;
    leftPod.addTrait({
      name: 'lsub-txt',
      render(ctx) {
        const a = alphaOfHost(host, frame) * (pod.ghost ? 0.35 : 1.0);
        ctx.save();
        ctx.globalAlpha *= a;
        ctx.font = `400 ${leftSz}px ${getFontFamily()}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = item.leftTextColor || '#ffffff';
        ctx.fillText(item.title || '', 0, leftTY, maxLeftW);

        if (typeof item.renderFlanks === 'function') {
          item.renderFlanks(ctx, a, leftPod, pod);
        } else if (item.polyColor && global.PolyhedronRenderer) {
          const t = global.COSMOS_STATE?.time || 0;
          global.PolyhedronRenderer.drawComponent(ctx, -185, 0, 24, item.polyColor, t, false, false, a, 0.15, 0.25);
          global.PolyhedronRenderer.drawComponent(ctx,  185, 0, 24, item.polyColor, t, false, false, a, 0.65, 0.75);
        } else if (item.chetoPreview && global.ChetoRenderer) {
          const cp = item.chetoPreview;
          const ov = { activeBaseShape: cp.shapeKey, baseOrientation: cp.orientation, chetoColor: cp.colorKey, bardMode: false };
          global.ChetoRenderer.renderCheto(ctx, -205, 0, 26, 'king', ov);
          global.ChetoRenderer.renderCheto(ctx,  205, 0, 26, 'king', ov);
        }
        ctx.restore();
      }
    });

    const rightClickable = (!item.isReadOnly || !!item.allowRightSubClickWhenReadOnly) && typeof item.onRightSubClick === 'function';
    const rightPod = new HexNode({
      id: `${idPrefix}-rsub-${item.id}`,
      position: { x: rightX, y: rowY }, wBase: tagW, hBase: pH, apex: pApex,
      orientation: 'flat', inert: !rightClickable,
      style: makeStyle(
        rightCol,
        item.rightBgColor || (item.isRightSubDoubleOrange ? 'rgba(28,18,8,0.95)' : 'rgba(15,23,42,1.0)'),
        !!(item.isRightSubDoubleOrange || item.isRightSubDouble)
      )
    });
    if (rightClickable) {
      rightPod.isSidebarButton = true;
      rightPod.addTrait(new HexTraits.ButtonTrait({
        hoverGlowColor: item.rightHoverGlowColor || '#ff9214',
        onClick: () => item.onRightSubClick(rightPod)
      }));
    }
    const rightFontSize = item.rightFontSize || cfg.presetTagTextSize || opts.rightFontSize || 32;
    const rightTY = cfg.presetTagTextY ?? 2;
    rightPod.addTrait({
      name: 'rsub-txt',
      render(ctx) {
        ctx.save();
        ctx.globalAlpha *= alphaOfHost(host, frame) * (pod.ghost ? 0.35 : 1.0);
        ctx.font = `400 ${rightFontSize}px ${getFontFamily()}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = item.rightTextColor || '#ffffff';
        const tagTxt = typeof item.getRightText === 'function' ? item.getRightText() : (item.categoryIndexText || '');
        ctx.fillText(tagTxt, 0, rightTY, tagW - 28);
        ctx.restore();
      }
    });

    pod.addChild(leftPod);
    pod.addChild(rightPod);
    return pod;
  }

  function createStepperPod(host, item, isHalf = false, opts = {}) {
    const { HexNode, HexTraits } = global;
    const d = opts.dims || dimsOf(host);
    const idPrefix = prefixOf(host, opts);
    const frame = opts.frame || null;
    const cfg = opts.subPodConfig || host?.subPodConfig || {};
    const isDoubleLine = !!(opts.isDoubleLine || item.isDoubleLine);
    const ro = !!item.isReadOnly;
    const col = ro ? '#953ffd' : (item.color || '#10f000');

    const pod = new HexNode({
      id: item.nodeId || `${opts.stepIdPrefix || `${idPrefix}-step`}-${item.id}`,
      wBase: item.wBase || d.podW, hBase: item.hBase || d.podH, apex: item.apex ?? d.podApex,
      orientation: 'flat',
      style: makeStyle(col)
    });

    const cW = cfg.stepCenterW ?? (isDoubleLine ? 340 : 320);
    const cH = isDoubleLine ? (cfg.stepDoubleH ?? 88) : (cfg.stepCenterH ?? 72);
    const cApex = cfg.stepCenterApex ?? 21;
    const cY = cfg.stepCenterRowY ?? 0;
    const cTextY = cfg.stepCenterTextY ?? 2;
    const ctrClickable = !ro && typeof item.onCenterClick === 'function';
    const ctrCol = ro ? '#953ffd' : (item.isLocked ? '#ff9214' : (ctrClickable ? '#10f000' : '#953ffd'));
    const ctr = new HexNode({
      id: `${idPrefix}-ctr-${item.id}`,
      position: { x: 0, y: cY }, wBase: cW, hBase: cH, apex: cApex,
      orientation: 'flat', ghost: !!item.isCenterGhost,
      style: makeStyle(ctrCol, 'rgba(15,23,42,1.0)', !ro && !!item.isLocked)
    });
    if (ctrClickable) {
      ctr.isSidebarButton = true;
      ctr.addTrait(new HexTraits.ButtonTrait({ onClick: () => item.onCenterClick() }));
    } else {
      ctr.inert = true;
    }
    const cFontSize = cfg.stepCenterTextSize ?? 30;
    const dFontSize = cfg.stepDoubleValTextSize ?? cfg.stepDoubleTitleTextSize ?? 32;
    const dSpacing = cfg.stepDoubleLineSpacing ?? 29;
    ctr.addTrait({
      name: 'ctr-txt',
      render(ctx) {
        ctx.save();
        ctx.globalAlpha *= alphaOfHost(host, frame) * (ctr.ghost ? 0.35 : 1.0);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        const val = typeof item.getValText === 'function' ? item.getValText() : (item.valText || '');
        if (isDoubleLine) {
          ctx.font = `400 ${dFontSize}px ${getFontFamily()}`;
          ctx.fillText(item.title || '', 0, -dSpacing * 0.5 + cTextY, cW - 36);
          ctx.fillText(val, 0, dSpacing * 0.5 + cTextY, cW - 36);
        } else {
          ctx.font = `400 ${cFontSize}px ${getFontFamily()}`;
          ctx.fillText(val, 0, cTextY, cW - 36);
        }
        ctx.restore();
      }
    });
    pod.addChild(ctr);

    const innerX = cfg.stepInnerX ?? 250;
    const outerX = cfg.stepOuterX ?? 380;
    const bigStep = item.outerStep ?? opts.outerStep ?? 5;
    const steps = Array.isArray(item.steps) ? item.steps : (
      isHalf
        ? [{ l: '−1', d: -1, x: -innerX }, { l: '+1', d: 1, x: innerX }]
        : [{ l: `−${bigStep}`, d: -bigStep, x: -outerX }, { l: '−1', d: -1, x: -innerX }, { l: '+1', d: 1, x: innerX }, { l: `+${bigStep}`, d: bigStep, x: outerX }]
    );

    const btnY = cfg.stepBtnRowY ?? 0;
    const btnW = cfg.stepBtnW ?? 72;
    const btnH = cfg.stepBtnH ?? 72;
    const btnApex = cfg.stepBtnApex ?? 21;
    const btnSize = cfg.stepBtnTextSize ?? 30;
    const btnTY = cfg.stepBtnTextY ?? 2;
    steps.forEach(st => {
      const b = new HexNode({
        id: `${idPrefix}-st-${item.id}-${st.d}`,
        position: { x: st.x, y: btnY }, wBase: btnW, hBase: btnH, apex: btnApex,
        orientation: 'flat',
        style: makeStyle(ro ? '#953ffd' : '#3d6eff', 'rgba(15,23,42,1.0)')
      });
      if (!ro) {
        b.isSidebarButton = true;
        b.addTrait(new HexTraits.ButtonTrait({ onClick: () => item.onDelta?.(st.d) }));
      } else {
        b.ghost = true;
        b.inert = true;
      }
      b.addTrait({
        name: 'st-txt',
        render(ctx) {
          ctx.save();
          ctx.globalAlpha *= alphaOfHost(host, frame) * (b.ghost ? 0.35 : 1.0);
          ctx.font = `400 ${btnSize}px ${getFontFamily()}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(st.l, 0, btnTY);
          ctx.restore();
        }
      });
      pod.addChild(b);
    });

    return pod;
  }

  function renderColumn(host, title, items, opts = {}) {
    const created = setupListContainer(host, opts.frame || null, opts);
    if (!created) return null;
    const { listContainer, listTrait } = created;
    if (title !== null && title !== undefined) {
      listContainer.addChild(createHeaderPod(host, title, opts));
    }
    (items || []).forEach(it => {
      if (!it) return;
      let pod = null;
      if (it.type === 'custom' && typeof it.build === 'function') pod = it.build(host, opts);
      else if (it.type === 'preset_name') pod = createPresetNamePod(host, it, opts);
      else if (it.type === 'half_stepper') pod = createStepperPod(host, it, true, opts);
      else if (it.type === 'full_stepper') pod = createStepperPod(host, it, false, opts);
      else pod = createBaseButtonPod(host, it, opts);
      if (pod) listContainer.addChild(pod);
    });
    listTrait.clampScroll?.();
    listTrait.layoutChildren();
    return created;
  }

  // ==========================================================================
  // 3. UNIFIED SIDEBAR BUTTON STEM CELL
  // ==========================================================================
  function makeSidebarBtn(opts = {}) {
    const { HexNode, HexTraits } = global;
    if (!HexNode || !HexTraits) return null;

    const {
      id, w, h, apex, scale = 1.09, ghost = false, inert = false,
      hotkey = '', isRight = false, dir = null, getLabel = null, onClick = null,
      tagFlag = null, defaultYMap = null, defaultSpMap = null, maxWidth = null, renderExtra = null
    } = opts;

    const node = new HexNode({
      id, wBase: w, hBase: h, apex, orientation: 'flat',
      style: makeStyle('#10f000', '#000000', false, 0.80)
    });
    node.isSidebarButton = true;
    if (tagFlag) node[tagFlag] = true;
    node._isRight = !!isRight;
    node.scale = scale;

    if (ghost) {
      node.ghost = true;
      node.inert = true;
      return node;
    }
    if (inert) node.inert = true;

    if (dir && global.UIButtonSprites?.createNavSpriteTrait) {
      node.addTrait(global.UIButtonSprites.createNavSpriteTrait({
        type: 'arrow', dir, hotkey, isRightSidebar: !!isRight, titleColor: '#38bdf8'
      }));
    } else {
      node.addTrait({
        name: `${id}-txt`,
        render(ctx) {
          const cs = global.COSMOS_STATE || {};
          const fontSize = cs.sidebarBtnFontSize || 32;
          const lineSpacing = cs.sidebarBtnLineSpacing || 36;
          const raw = typeof getLabel === 'function' ? getLabel(node) : getLabel;
          const info = (raw && typeof raw === 'object') ? raw : { text: String(raw || '') };

          const bCol = info.borderColor || '#10f000';
          node.style.innerHighlight.color = bCol;
          node.style.innerHighlight.sharpEdgeColor = bCol;
          node.style.outerHighlight.enabled = !!info.isDouble;
          if (info.isDouble) {
            const oCol = info.outerColor || info.borderColor || '#ff9214';
            node.style.outerHighlight.color = oCol;
            node.style.outerHighlight.sharpEdgeColor = oCol;
          }

          const yOff = info.yOff ?? ((info.tuneKey && defaultYMap) ? (defaultYMap[info.tuneKey] ?? 0) : 0);
          const sz = info.size || fontSize;
          const textCol = info.color || '#ffffff';
          const mw = info.maxWidth ?? maxWidth;

          ctx.save();
          if (node.ghost) ctx.globalAlpha *= 0.35;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `700 ${sz}px ${getFontFamily()}`;

          let sy = yOff;
          let sp = info.lineSpacing || ((info.tuneKey && defaultSpMap) ? defaultSpMap[info.tuneKey] : null) || lineSpacing;
          if (Array.isArray(info.lines)) {
            sy = yOff - ((info.lines.length - 1) * sp * 0.5);
            for (let i = 0; i < info.lines.length; i++) {
              const ln = info.lines[i];
              const ly = sy + i * sp;
              ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
              if (mw) ctx.fillText(ln, 1, ly + 1, mw); else ctx.fillText(ln, 1, ly + 1);
              ctx.fillStyle = textCol;
              if (mw) ctx.fillText(ln, 0, ly, mw); else ctx.fillText(ln, 0, ly);
            }
          } else {
            const txt = info.text || '';
            ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
            if (mw) ctx.fillText(txt, 1, yOff + 1, mw); else ctx.fillText(txt, 1, yOff + 1);
            ctx.fillStyle = textCol;
            if (mw) ctx.fillText(txt, 0, yOff, mw); else ctx.fillText(txt, 0, yOff);
          }

          if (typeof renderExtra === 'function') {
            renderExtra(ctx, info, { sy, sp, yOff, node, cs });
          }

          if (hotkey && global.UIButtonSprites?.drawCornerHotkey) {
            const st = node.getTrait('button')?.state;
            global.UIButtonSprites.drawCornerHotkey(
              ctx, hotkey, !!node._isRight, '#ffffff', st === 'hovered' || st === 'pressed', node
            );
          }
          ctx.restore();
        }
      });
    }

    if (!inert) {
      node.addTrait(new HexTraits.ButtonTrait({
        hoverGlowColor: dir ? '#38bdf8' : '#ff9214',
        soundClick: !dir,
        onClick: () => { if (!node.ghost && onClick) onClick(node); }
      }));
    }
    return node;
  }

  const UIPodFactory = {
    DEFAULT_DIMS,
    getFontFamily,
    makeStyle,
    createScrollList,
    setupListContainer,
    createHeaderPod,
    createBaseButtonPod,
    createPresetNamePod,
    createStepperPod,
    renderColumn,
    makeSidebarBtn
  };

  global.UIPodFactory = UIPodFactory;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('UI_Pod_Factory', UIPodFactory);
})(typeof window !== 'undefined' ? window : this);
