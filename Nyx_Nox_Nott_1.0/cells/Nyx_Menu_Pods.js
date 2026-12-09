/**
 * @fileoverview Nyx_Nox_Nott_1.0/cells/Nyx_Menu_Pods.js - Puzzle-Format Pod Factories & Popups
 * @description Attaches native HexNode pod factories (Header, Base Button, Preset Name with optional
 * flanking 3D polyhedra, Half/Full Stepper) and centered Popups ("Return to Hub?" and single-text
 * input) onto NyxMenuAndHUDClass.prototype.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Proto = global.NyxMenuAndHUDClass
    ? global.NyxMenuAndHUDClass.prototype
    : (global.NyxMenuAndHUD ? Object.getPrototypeOf(global.NyxMenuAndHUD) : null);
  if (!Proto) return;

  const FONT_FAMILY = () => global.ACTIVE_FONT_FAMILY || '"Sci-Fae", "SciFaePseudoScript10", "Orbitron", sans-serif';

  function makeStyle(col = '#10f000', bg = 'rgba(7, 12, 24, 0.93)', isDouble = false, bgOp = 1.0) {
    return {
      bgColor: bg, bgOpacity: bgOp,
      innerHighlight: { enabled: true, color: col, sharpEdgeColor: col, spread: 8, intensity: 0.80, steps: 3 },
      outerHighlight: { enabled: !!isDouble, color: col, sharpEdgeColor: col, blur: 8, intensity: 0.82, steps: 3 }
    };
  }

  Proto._alphaOfFrame = function() {
    return this.getActiveFrame()?.contentAlpha ?? 1.0;
  };

  Proto.setupListContainer = function(targetFrame = null) {
    const { HexNode, HexTraits } = global, d = this.dims, self = this;
    const frame = targetFrame || this.getActiveFrame();
    const prevS = (this._nextScroll !== undefined) ? this._nextScroll : (this.listTrait?.scrollOffset || 0);
    const prevT = (this._nextTargetScroll !== undefined) ? this._nextTargetScroll : (this.listTrait?.targetScrollOffset || 0);
    this._nextScroll = undefined; this._nextTargetScroll = undefined;

    this.listContainer = new HexNode({
      id: 'nyx-menu-list', position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: false,
      style: { bgOpacity: 0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
    });
    this.listTrait = new HexTraits.ListTrait({ slotHeight: d.podH, spacing: d.podSpacing, capacity: 4, allowManualScroll: true });
    this.listTrait.scrollOffset = Math.min(0, prevS);
    this.listTrait.targetScrollOffset = Math.min(0, prevT);
    this.listTrait.layoutChildren = function() {
      if (!this.node || !this.node.children.length) return;
      this.clampScroll?.();
      const ch = frame?.dimensions?.hBase || 800;
      let curY = -ch * 0.5 + 40 + this.scrollOffset;
      for (let i = 0; i < this.node.children.length; i++) {
        const item = this.node.children[i], h = item.dimensions?.hBase || d.podH;
        item.position.x = 0; item.position.y = curY + h * 0.5;
        curY += h + (i === 0 ? d.headerSpacing : d.podSpacing);
      }
      this.node._dirtyGeometry = true;
    };
    this.listTrait.getMaxScroll = function() {
      if (!this.node) return 0;
      let total = 0;
      for (let i = 0; i < this.node.children.length; i++) {
        total += (this.node.children[i].dimensions?.hBase || d.podH) + (i === 0 ? d.headerSpacing : d.podSpacing);
      }
      return Math.max(0, total - d.podSpacing - (frame?.dimensions?.hBase || 800) + 80);
    };
    this.listTrait.handleWheel = function(dy) { this.scrollBy(-dy * 0.6, false); };
    this.listContainer.addTrait(this.listTrait);
    this.listContainer.addTrait({ name: 'nyx-list-scroll', render: () => { self.listTrait?.update?.(); } });
    frame.addChild(this.listContainer);
  };

  Proto.renderColumn = function(title, items) {
    this.setupListContainer();
    this.listContainer.addChild(this.createHeaderPod(title));
    (items || []).forEach(it => {
      let pod = null;
      if (it.type === 'preset_name') pod = this.createPresetNamePod(it);
      else if (it.type === 'half_stepper') pod = this.createFullStepperPod(it, true);
      else if (it.type === 'full_stepper') pod = this.createFullStepperPod(it, false);
      else pod = this.createBaseButtonPod(it);
      if (pod) this.listContainer.addChild(pod);
    });
    this.listTrait.clampScroll?.();
    this.listTrait.layoutChildren();
  };

  Proto.createHeaderPod = function(titleText) {
    const d = this.dims, self = this;
    const h = new global.HexNode({
      id: 'nyx-col-header', wBase: d.headerW, hBase: d.headerH, apex: d.headerApex,
      orientation: 'flat', inert: true, style: makeStyle('#10f000')
    });
    h.addTrait({
      name: 'hdr-txt',
      render(ctx) {
        ctx.save(); ctx.globalAlpha *= self._alphaOfFrame();
        ctx.font = `400 42px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff'; ctx.fillText(titleText, 0, 2); ctx.restore();
      }
    });
    return h;
  };

  Proto.createBaseButtonPod = function(item) {
    const { HexNode, HexTraits } = global, d = this.dims, self = this, col = item.color || '#10f000';
    const pod = new HexNode({
      id: `nyx-pod-${item.id}`, wBase: d.podW, hBase: d.podH, apex: d.podApex, orientation: 'flat',
      style: makeStyle(col, item.isDoubleBorder ? 'rgba(8,30,24,0.95)' : 'rgba(7,12,24,0.93)', item.isDoubleBorder)
    });
    if (!item.isReadOnly && typeof item.onClick === 'function') {
      pod.isSidebarButton = true;
      pod.addTrait(new HexTraits.ButtonTrait({ hoverGlowColor: col, onClick: () => { if (!pod.ghost) item.onClick(); } }));
    } else {
      pod.inert = true;
    }
    if (item.ghost) pod.ghost = true;
    pod.addTrait({
      name: 'base-txt',
      render(ctx) {
        ctx.save(); ctx.globalAlpha *= self._alphaOfFrame() * (pod.ghost ? 0.38 : 1.0);
        const sz = item.underline ? 50 : 44;
        ctx.font = `400 ${sz}px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if (item.underline) {
          const hw = ctx.measureText(item.title || '').width * 0.5 + 6, ly = 3 + Math.round(sz * 0.44);
          ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-hw, ly); ctx.lineTo(hw, ly); ctx.stroke();
        }
        ctx.fillStyle = '#ffffff'; ctx.fillText(item.title || '', 0, 3); ctx.restore();
      }
    });
    return pod;
  };

  Proto.createPresetNamePod = function(item) {
    const { HexNode, HexTraits } = global, d = this.dims, self = this, col = item.color || '#10f000';
    const pod = new HexNode({
      id: `nyx-pod-${item.id}`, wBase: d.podW, hBase: d.podH, apex: d.podApex, orientation: 'flat',
      style: makeStyle(col, item.isDoubleBorder ? 'rgba(28,18,8,0.95)' : 'rgba(7,12,24,0.93)', item.isDoubleBorder)
    });
    if (!item.isReadOnly && typeof item.onClick === 'function') {
      pod.isSidebarButton = true;
      pod.addTrait(new HexTraits.ButtonTrait({ hoverGlowColor: col, allowGhostClick: !!item.allowGhostClick, onClick: () => item.onClick() }));
    } else {
      pod.inert = true;
    }
    if (item.ghost) pod.ghost = true;

    const nameW = 530, tagW = 230, gap = 54, total = nameW + gap + tagW;
    const leftX = -total * 0.5 + nameW * 0.5, rightX = total * 0.5 - tagW * 0.5;
    const leftCol = item.leftBorderColor || (col === '#ff3333' ? '#ff3333' : '#953ffd');
    const rightCol = item.rightBorderColor || (item.isRightSubDoubleOrange ? '#ff9214' : (col === '#ff3333' ? '#ff3333' : (item.isLockedPurple ? '#953ffd' : '#3d6eff')));

    const leftClickable = !item.isReadOnly && typeof item.onLeftSubClick === 'function';
    const leftPod = new HexNode({
      id: `nyx-lsub-${item.id}`, position: { x: leftX, y: 0 }, wBase: nameW, hBase: 72, apex: 20,
      orientation: 'flat', inert: !leftClickable, style: makeStyle(leftCol, 'rgba(15,23,42,1.0)')
    });
    if (leftClickable) {
      leftPod.isSidebarButton = true;
      leftPod.addTrait(new HexTraits.ButtonTrait({ hoverGlowColor: '#ff9214', onClick: () => item.onLeftSubClick(leftPod) }));
    }
    const maxLeftW = item.polyColor ? 300 : 480;
    leftPod.addTrait({
      name: 'lsub-txt',
      render(ctx) {
        const a = self._alphaOfFrame() * (pod.ghost ? 0.35 : 1.0);
        ctx.save(); ctx.globalAlpha *= a;
        ctx.font = `400 32px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff'; ctx.fillText(item.title || '', 0, 2, maxLeftW);
        if (item.polyColor && global.PolyhedronRenderer) {
          const t = global.COSMOS_STATE?.time || 0;
          global.PolyhedronRenderer.drawComponent(ctx, -185, 0, 24, item.polyColor, t, false, false, a, 0.15, 0.25);
          global.PolyhedronRenderer.drawComponent(ctx, 185, 0, 24, item.polyColor, t, false, false, a, 0.65, 0.75);
        }
        ctx.restore();
      }
    });

    const rightClickable = (!item.isReadOnly || !!item.allowRightSubClickWhenReadOnly) && typeof item.onRightSubClick === 'function';
    const rightPod = new HexNode({
      id: `nyx-rsub-${item.id}`, position: { x: rightX, y: 0 }, wBase: tagW, hBase: 72, apex: 20,
      orientation: 'flat', inert: !rightClickable,
      style: makeStyle(rightCol, item.isRightSubDoubleOrange ? 'rgba(28,18,8,0.95)' : 'rgba(15,23,42,1.0)', !!item.isRightSubDoubleOrange)
    });
    if (rightClickable) {
      rightPod.isSidebarButton = true;
      rightPod.addTrait(new HexTraits.ButtonTrait({ hoverGlowColor: item.rightHoverGlowColor || '#ff9214', onClick: () => item.onRightSubClick(rightPod) }));
    }
    rightPod.addTrait({
      name: 'rsub-txt',
      render(ctx) {
        ctx.save(); ctx.globalAlpha *= self._alphaOfFrame() * (pod.ghost ? 0.35 : 1.0);
        ctx.font = `400 32px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff'; ctx.fillText(item.categoryIndexText || '', 0, 2, tagW - 28); ctx.restore();
      }
    });
    pod.addChild(leftPod); pod.addChild(rightPod);
    return pod;
  };

  Proto.createFullStepperPod = function(item, isHalf = false) {
    const { HexNode, HexTraits } = global, d = this.dims, self = this, ro = !!item.isReadOnly;
    const col = ro ? '#953ffd' : (item.color || '#10f000');
    const pod = new HexNode({ id: `nyx-step-${item.id}`, wBase: d.podW, hBase: d.podH, apex: d.podApex, orientation: 'flat', style: makeStyle(col) });
    const ctrClickable = !ro && typeof item.onCenterClick === 'function';
    const ctrCol = ro ? '#953ffd' : (item.isLocked ? '#ff9214' : (ctrClickable ? '#10f000' : '#953ffd'));

    const ctr = new HexNode({
      id: `nyx-ctr-${item.id}`, position: { x: 0, y: 0 }, wBase: 320, hBase: 72, apex: 21,
      orientation: 'flat', style: makeStyle(ctrCol, 'rgba(15,23,42,1.0)', !!item.isLocked)
    });
    if (ctrClickable) {
      ctr.isSidebarButton = true;
      ctr.addTrait(new HexTraits.ButtonTrait({ onClick: () => item.onCenterClick() }));
    } else {
      ctr.inert = true;
    }
    ctr.addTrait({
      name: 'ctr-txt',
      render(ctx) {
        ctx.save(); ctx.globalAlpha *= self._alphaOfFrame();
        ctx.font = `400 30px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff'; ctx.fillText(item.valText || '', 0, 2, 276); ctx.restore();
      }
    });
    pod.addChild(ctr);

    const steps = isHalf
      ? [{ l: '−1', d: -1, x: -250 }, { l: '+1', d: 1, x: 250 }]
      : [{ l: '−5', d: -5, x: -380 }, { l: '−1', d: -1, x: -250 }, { l: '+1', d: 1, x: 250 }, { l: '+5', d: 5, x: 380 }];
    steps.forEach(st => {
      const b = new HexNode({
        id: `nyx-st-${item.id}-${st.d}`, position: { x: st.x, y: 0 }, wBase: 72, hBase: 72, apex: 21,
        orientation: 'flat', style: makeStyle(ro ? '#953ffd' : '#3d6eff', 'rgba(15,23,42,1.0)')
      });
      if (!ro) {
        b.isSidebarButton = true;
        b.addTrait(new HexTraits.ButtonTrait({ onClick: () => item.onDelta?.(st.d) }));
      } else {
        b.ghost = true; b.inert = true;
      }
      b.addTrait({
        name: 'st-txt',
        render(ctx) {
          ctx.save(); ctx.globalAlpha *= self._alphaOfFrame() * (b.ghost ? 0.35 : 1.0);
          ctx.font = `400 30px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff'; ctx.fillText(st.l, 0, 2); ctx.restore();
        }
      });
      pod.addChild(b);
    });
    return pod;
  };

  // ── CENTERED POPUPS ("RETURN TO HUB?" & SINGLE-TEXT INPUT) ─────────────────
  Proto.openReturnToHubPopup = function() {
    if (!this.active || this._hubConfirmOpen) return;
    this._hubConfirmOpen = true;
    this.buildScene();
    this.syncAll();
    global.AudioSynth?.playClick?.();
  };

  Proto.closeReturnToHubPopup = function() {
    if (!this._hubConfirmOpen) return;
    this._hubConfirmOpen = false;
    this.buildScene();
    this.syncAll();
    global.AudioSynth?.playCancel?.();
  };

  Proto._mountHubConfirmPopup = function() {
    const { HexNode } = global;
    const scrim = new HexNode({
      id: 'nyx-hub-scrim', position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220, orientation: 'flat',
      style: { bgColor: '#000000', bgOpacity: 0.65, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
    });
    scrim.isNyxModal = true;
    const box = new HexNode({
      id: 'nyx-hub-confirm-box', position: { x: 0, y: 0 }, wBase: 690, hBase: 200, apex: 60, orientation: 'flat', inert: true,
      style: makeStyle('#ff9214', 'rgba(5, 10, 20, 0.96)', true, 0.96)
    });
    box.isCustomSized = true;
    box.isNyxModal = true;
    box.addTrait({
      name: 'hub-confirm-txt',
      render(ctx) {
        ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `400 48px ${FONT_FAMILY()}`; ctx.fillStyle = '#ffffff'; ctx.fillText('Return to Hub?', 0, 4);
        ctx.restore();
      }
    });
    this.containerNode.addChild(scrim);
    this.containerNode.addChild(box);
  };

  Proto.openTextPopup = function({ title = 'Enter Name', initialValue = '', maxLength = 18, uppercase = false, allowEmpty = false, placeholder = '', originNode = null, onConfirm = null } = {}) {
    this._textPopup = { title, value: String(initialValue || '').slice(0, maxLength), maxLength, uppercase, allowEmpty, placeholder, originNode, expanded: false, onConfirm };
    this._focusTextInput();
    this.buildScene();
    this.syncAll();
  };

  Proto._focusTextInput = function() {
    const tp = this._textPopup;
    if (typeof document === 'undefined' || !tp) return;
    if (global.NammuMobileInputBar?.open) {
      global.NammuMobileInputBar.open({
        label: tp.uppercase ? 'ROOM' : (tp.title || 'NAME'),
        value: tp.value,
        placeholder: tp.placeholder || (tp.uppercase ? 'CODE' : 'Name'),
        maxLength: tp.maxLength || 18,
        uppercase: !!tp.uppercase,
        onInput: (v) => {
          if (!this._textPopup) return;
          if (this._textPopup.value !== v) {
            this._textPopup.value = v;
            global.AudioSynth?.playClick?.();
          }
        },
        onConfirm: () => this.confirmTextPopup(),
        onCancel: () => this.cancelTextPopup(),
        onKeyboardChange: () => {
          const box = this.containerNode?.children?.find?.(c => c.id === 'nyx-txt-box');
          if (box) global.NammuMobileInputBar?.applyPopupOffset?.(box, this.engine);
        }
      });
      return;
    }
    let inp = document.getElementById('nyx-hidden-text-input');
    if (!inp) {
      inp = document.createElement('input');
      inp.id = 'nyx-hidden-text-input'; inp.type = 'text'; inp.autocomplete = 'off';
      Object.assign(inp.style, { position: 'fixed', opacity: '0', pointerEvents: 'none', left: '-999px', top: '0', fontSize: '16px' });
      document.body.appendChild(inp);
    }
    inp.maxLength = tp.maxLength || 18;
    inp.value = tp.value;
    inp.oninput = () => {
      if (!this._textPopup) return;
      let v = inp.value;
      if (this._textPopup.uppercase) v = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (this._textPopup.value !== v) {
        this._textPopup.value = v;
        global.AudioSynth?.playClick?.();
      }
      if (inp.value !== v) inp.value = v;
    };
    inp.focus();
  };

  Proto.confirmTextPopup = function() {
    const tp = this._textPopup;
    if (!tp) return;
    const val = String(tp.value || '').trim().slice(0, tp.maxLength || 18);
    if (!val && !tp.allowEmpty) { global.AudioSynth?.playCancel?.(); this._focusTextInput(); return; }
    const cb = tp.onConfirm;
    this._closeTextPopupSilent();
    global.AudioSynth?.playClick?.();
    if (typeof cb === 'function') cb(val);
    this.buildScene();
    this.syncAll();
  };

  Proto.cancelTextPopup = function() {
    if (!this._textPopup) return;
    this._closeTextPopupSilent();
    this.buildScene();
    this.syncAll();
    global.AudioSynth?.playCancel?.();
  };

  Proto._closeTextPopupSilent = function() {
    this._textPopup = null;
    global.NammuMobileInputBar?.close?.();
    if (typeof document !== 'undefined') document.getElementById('nyx-hidden-text-input')?.blur?.();
  };

  Proto._mountTextPopup = function() {
    const { HexNode, HexTraits } = global, self = this;
    const tp = this._textPopup;
    if (!HexNode || !HexTraits || !tp) return;

    const scrim = new HexNode({
      id: 'nyx-txt-scrim', position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220, orientation: 'flat',
      style: { bgColor: '#000000', bgOpacity: 0.65, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
    });
    scrim.isNyxModal = true;
    scrim.addTrait(new HexTraits.ButtonTrait({ hoverOutline: false, soundClick: false, onClick: () => self.cancelTextPopup() }));

    // Match Puzzle GameSettingsRenamePopup outer frame (733x380, apex 116, green #10f000)
    const box = new HexNode({
      id: 'nyx-txt-box', position: { x: 0, y: 0 }, wBase: 733, hBase: 380, apex: 116, orientation: 'flat',
      style: {
        bgColor: 'rgba(5, 10, 20, 0.96)', bgOpacity: 0.96,
        innerHighlight: { enabled: true, color: '#10f000', sharpEdgeColor: '#10f000', spread: 8, intensity: 0.80, steps: 3 },
        outerHighlight: { enabled: false }
      }
    });
    box.isCustomSized = true;
    box.isNyxModal = true;
    box.addTrait(new HexTraits.ButtonTrait({ hoverOutline: false, soundClick: false, onClick: () => self.confirmTextPopup() }));

    const rowY = 13, ySpacing = 64, subW = 740, subH = 100, subApex = 32, textY = 3;
    const makeSubPod = (id, y, w, bgCol, glowCol, spread, intensity, isInput) => {
      const pod = new HexNode({
        id, position: { x: 0, y }, wBase: w, hBase: subH, apex: subApex, orientation: 'flat',
        style: {
          bgColor: bgCol, bgOpacity: 1.0,
          innerHighlight: { enabled: true, color: glowCol, sharpEdgeColor: glowCol, spread, intensity, steps: 3 }
        }
      });
      pod.isSidebarButton = true;
      pod.addTrait(new HexTraits.ButtonTrait({ onClick: () => self._focusTextInput() }));
      pod.addTrait({
        name: `${id}-render`,
        render(ctx) {
          const curTp = self._textPopup; if (!curTp) return;
          ctx.save();
          ctx.font = `400 44px ${FONT_FAMILY()}`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const rawTxt = isInput ? String(curTp.value || '') : String(curTp.title || 'Enter Name');
          const isPlaceholder = isInput && rawTxt.length === 0 && (curTp.uppercase || !!curTp.placeholder);
          const displayTxt = isPlaceholder ? (curTp.uppercase ? 'xxxx' : curTp.placeholder) : rawTxt;
          ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'; ctx.fillText(displayTxt, 0.5, textY + 0.5);
          ctx.fillStyle = isPlaceholder ? 'rgba(148, 163, 184, 0.55)' : (isInput ? '#ffffff' : '#e2e8f0');
          ctx.fillText(displayTxt, 0, textY);
          if (isInput && (Math.floor(Date.now() / 450) % 2 === 0)) {
            const curX = (isPlaceholder ? 0 : ctx.measureText(rawTxt).width) * 0.5 + 4;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'; ctx.fillText('|', curX + 0.5, textY + 0.5);
            ctx.fillStyle = '#ffffff'; ctx.fillText('|', curX, textY);
          }
          ctx.restore();
        }
      });
      return pod;
    };

    const isRoom = !!tp.uppercase;
    const btmCol = (isRoom && String(tp.value || '').length >= 4) ? '#4ade80' : '#38bdf8';
    box.addChild(makeSubPod('nyx-txt-sub-top', rowY - ySpacing, subW, 'rgba(15, 23, 42, 1.0)', '#953ffd', 6, 0.75, false));
    box.addChild(makeSubPod('nyx-txt-sub-btm', rowY + ySpacing, isRoom ? 240 : subW, 'rgba(20, 30, 55, 1.0)', btmCol, 8, 0.95, true));

    this.containerNode.addChild(scrim);
    this.containerNode.addChild(box);
    global.NammuMobileInputBar?.applyPopupOffset?.(box, this.engine);
    if (!tp.expanded && tp.originNode && global.TweenOrchestrator?.expandFrame) {
      tp.expanded = true;
      global.TweenOrchestrator.expandFrame(box, tp.originNode);
    }
  };

  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_Menu_Pods', global.NyxMenuAndHUD);
})(typeof window !== 'undefined' ? window : this);
