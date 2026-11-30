/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Menu_Pods.js - Puzzle/Nyx-Format Pod Factories, HUD Pods & Modals
 * @description Attaches Puzzle/Nyx-standard HexNode pod factories (Header, Base Button, two-subpod
 * Preset Name with optional flanking CheTo previews), Top/Bottom Match HUD Pods, centered Return-to-Hub
 * and single-text input popups (with 65% dark scrim), plus Promotion & Recruitment modals.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Proto = global.PolyerisMenuAndHUDClass?.prototype;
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

  // ========================================================================
  // 1. LIST CONTAINER & PUZZLE/NYX POD FACTORIES (154px height, 42px apex)
  // ========================================================================
  Proto.setupListContainer = function(targetFrame = null) {
    const { HexNode, HexTraits } = global, d = this.dims, self = this;
    const frame = targetFrame || this.getActiveFrame();
    const prevS = (this._nextScroll !== undefined) ? this._nextScroll : (this.listTrait?.scrollOffset || 0);
    const prevT = (this._nextTargetScroll !== undefined) ? this._nextTargetScroll : (this.listTrait?.targetScrollOffset || 0);
    this._nextScroll = undefined; this._nextTargetScroll = undefined;

    this.listContainer = new HexNode({
      id: 'polyeris-menu-list', position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: false,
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
    this.listContainer.addTrait({ name: 'polyeris-list-scroll', render: () => { self.listTrait?.update?.(); } });
    frame.addChild(this.listContainer);
  };

  Proto.renderColumn = function(title, items) {
    this.setupListContainer();
    this.listContainer.addChild(this.createHeaderPod(title));
    (items || []).forEach(it => {
      const pod = (it.type === 'preset_name') ? this.createPresetNamePod(it) : this.createBaseButtonPod(it);
      if (pod) this.listContainer.addChild(pod);
    });
    this.listTrait.clampScroll?.();
    this.listTrait.layoutChildren();
  };

  Proto.createHeaderPod = function(titleText) {
    const d = this.dims, self = this;
    const h = new global.HexNode({
      id: 'polyeris-col-header', wBase: d.headerW, hBase: d.headerH, apex: d.headerApex,
      orientation: 'flat', inert: true, style: makeStyle('#10f000')
    });
    h.addTrait({
      name: 'hdr-txt',
      render(ctx) {
        ctx.save(); ctx.globalAlpha *= self._alphaOfFrame();
        ctx.font = `400 42px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff'; ctx.fillText(titleText, 0, 2);
        ctx.restore();
      }
    });
    return h;
  };

  Proto.createBaseButtonPod = function(item) {
    const { HexNode, HexTraits } = global, d = this.dims, self = this, col = item.color || '#10f000';
    const pod = new HexNode({
      id: `polyeris-pod-${item.id}`, wBase: d.podW, hBase: d.podH, apex: d.podApex, orientation: 'flat',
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
        ctx.fillStyle = '#ffffff'; ctx.fillText(item.title || '', 0, 3);
        ctx.restore();
      }
    });
    return pod;
  };

  Proto.createPresetNamePod = function(item) {
    const { HexNode, HexTraits } = global, d = this.dims, self = this, col = item.color || '#10f000';
    const pod = new HexNode({
      id: `polyeris-pod-${item.id}`, wBase: d.podW, hBase: d.podH, apex: d.podApex, orientation: 'flat',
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
      id: `polyeris-lsub-${item.id}`, position: { x: leftX, y: 0 }, wBase: nameW, hBase: 72, apex: 20,
      orientation: 'flat', inert: !leftClickable, style: makeStyle(leftCol, 'rgba(15,23,42,1.0)')
    });
    if (leftClickable) {
      leftPod.isSidebarButton = true;
      leftPod.addTrait(new HexTraits.ButtonTrait({ hoverGlowColor: '#ff9214', onClick: () => item.onLeftSubClick(leftPod) }));
    }
    const maxLeftW = item.chetoPreview ? 320 : 480;
    leftPod.addTrait({
      name: 'lsub-txt',
      render(ctx) {
        const a = self._alphaOfFrame() * (pod.ghost ? 0.35 : 1.0);
        ctx.save(); ctx.globalAlpha *= a;
        ctx.font = `400 32px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff'; ctx.fillText(item.title || '', 0, 2, maxLeftW);
        // Optional flanking live CheTo previews (used on Local Players zone roster cards)
        if (item.chetoPreview && global.ChetoRenderer) {
          const cp = item.chetoPreview;
          const ov = { activeBaseShape: cp.shapeKey, baseOrientation: cp.orientation, chetoColor: cp.colorKey, bardMode: false };
          global.ChetoRenderer.renderCheto(ctx, -205, 0, 26, 'king', ov);
          global.ChetoRenderer.renderCheto(ctx,  205, 0, 26, 'king', ov);
        }
        ctx.restore();
      }
    });

    const rightPod = new HexNode({
      id: `polyeris-rsub-${item.id}`, position: { x: rightX, y: 0 }, wBase: tagW, hBase: 72, apex: 20,
      orientation: 'flat', inert: true,
      style: makeStyle(rightCol, item.isRightSubDoubleOrange ? 'rgba(28,18,8,0.95)' : 'rgba(15,23,42,1.0)', !!item.isRightSubDoubleOrange)
    });
    rightPod.addTrait({
      name: 'rsub-txt',
      render(ctx) {
        ctx.save(); ctx.globalAlpha *= self._alphaOfFrame() * (pod.ghost ? 0.35 : 1.0);
        ctx.font = `400 30px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff'; ctx.fillText(item.categoryIndexText || '', 0, 2);
        ctx.restore();
      }
    });

    pod.addChild(leftPod); pod.addChild(rightPod);
    return pod;
  };

  // ========================================================================
  // 2. CENTERED POPUPS ("RETURN TO HUB?" & SINGLE-TEXT INPUT, 65% SCRIM)
  // ========================================================================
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
      id: 'polyeris-hub-scrim', position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220, orientation: 'flat',
      style: { bgColor: '#000000', bgOpacity: 0.65, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
    });
    scrim.isPolyerisModal = true;
    const box = new HexNode({
      id: 'polyeris-hub-confirm-box', position: { x: 0, y: 0 }, wBase: 580, hBase: 230, apex: 68, orientation: 'flat', inert: true,
      style: makeStyle('#ff9214', 'rgba(5, 10, 20, 0.98)', true, 1.0)
    });
    box.isPolyerisModal = true;
    box.addTrait({
      name: 'hub-confirm-txt',
      render(ctx) {
        ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `400 46px ${FONT_FAMILY()}`; ctx.fillStyle = '#ffffff'; ctx.fillText('Return to Hub?', 0, -18);
        ctx.font = `400 22px ${FONT_FAMILY()}`; ctx.fillStyle = '#94a3b8'; ctx.fillText('Confirm (Right)  •  Cancel (Left)', 0, 44);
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
        onCancel: () => this.cancelTextPopup()
      });
      return;
    }
    let inp = document.getElementById('polyeris-hidden-text-input');
    if (!inp) {
      inp = document.createElement('input');
      inp.id = 'polyeris-hidden-text-input'; inp.type = 'text'; inp.autocomplete = 'off';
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
    if (typeof document !== 'undefined') document.getElementById('polyeris-hidden-text-input')?.blur?.();
  };

  Proto._mountTextPopup = function() {
    const { HexNode, HexTraits } = global, self = this;
    const tp = this._textPopup;
    if (!HexNode || !HexTraits || !tp) return;

    const scrim = new HexNode({
      id: 'polyeris-txt-scrim', position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220, orientation: 'flat',
      style: { bgColor: '#000000', bgOpacity: 0.65, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
    });
    scrim.isPolyerisModal = true;
    scrim.addTrait(new HexTraits.ButtonTrait({ hoverOutline: false, soundClick: false, onClick: () => self.cancelTextPopup() }));

    // Match Puzzle GameSettingsRenamePopup outer frame (733x380, apex 116, green #10f000)
    const box = new HexNode({
      id: 'polyeris-txt-box', position: { x: 0, y: 0 }, wBase: 733, hBase: 380, apex: 116, orientation: 'flat',
      style: {
        bgColor: 'rgba(5, 10, 20, 0.96)', bgOpacity: 0.96,
        innerHighlight: { enabled: true, color: '#10f000', sharpEdgeColor: '#10f000', spread: 8, intensity: 0.80, steps: 3 },
        outerHighlight: { enabled: false }
      }
    });
    box.isCustomSized = true;
    box.isPolyerisModal = true;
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
    box.addChild(makeSubPod('polyeris-txt-sub-top', rowY - ySpacing, subW, 'rgba(15, 23, 42, 1.0)', '#953ffd', 6, 0.75, false));
    box.addChild(makeSubPod('polyeris-txt-sub-btm', rowY + ySpacing, isRoom ? 240 : subW, 'rgba(20, 30, 55, 1.0)', btmCol, 8, 0.95, true));

    this.containerNode.addChild(scrim);
    this.containerNode.addChild(box);
    if (!tp.expanded && tp.originNode && global.TweenOrchestrator?.expandFrame) {
      tp.expanded = true;
      global.TweenOrchestrator.expandFrame(box, tp.originNode);
    }
  };

  // ========================================================================
  // 3. IN-MATCH PROMOTION & RECRUITMENT MODALS
  // ========================================================================
  Proto._closeModalPopup = function() {
    this._modalKind = null;
    if (this._modalPopup && this.engine) {
      if (this.engine.studioOverlay === this._modalPopup) this.engine.setStudioOverlay(this.active ? this.containerNode : null);
      if (this._modalPopup.parent) this._modalPopup.parent.removeChild(this._modalPopup);
    }
    this._modalPopup = null;
  };

  Proto._openPieceChoiceModal = function(kind, title, entries, onPick, onDecline) {
    this._closeModalPopup();
    if (!this.engine || !global.HexNode || !global.HexTraits) return;
    const { HexNode, HexTraits } = global;
    const st = global.PolyerisState, cur = st?.getCurrentPlayer(), self = this;

    this._modalKind = kind;
    const modal = new HexNode({
      id: `polyeris-modal-${kind}`, position: { x: 0, y: 0 }, wBase: 760, hBase: 460, apex: 80, orientation: 'flat',
      style: makeStyle('#38bdf8', 'rgba(5, 10, 20, 0.97)', true, 1.0)
    });
    modal.isCustomSized = true;
    modal.addTrait({
      name: 'modal-hdr',
      render(ctx) {
        ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `400 34px ${FONT_FAMILY()}`; ctx.fillStyle = '#ffffff'; ctx.fillText(title, 0, -175);
        ctx.restore();
      }
    });

    const cols = Math.min(4, Math.max(1, entries.length));
    const cellW = 165, cellH = 140;
    entries.forEach((ent, idx) => {
      const col = idx % cols, row = Math.floor(idx / cols);
      const rowCount = Math.min(cols, entries.length - row * cols);
      const x = (col - (rowCount - 1) * 0.5) * (cellW + 14);
      const y = -45 + row * (cellH + 14);

      const btn = new HexNode({
        id: `polyeris-pick-${ent.type}`, position: { x, y }, wBase: cellW, hBase: cellH, apex: 22, orientation: 'flat',
        style: makeStyle(cur ? st.getColorHex(cur.colorKey) : '#10f000', 'rgba(10, 18, 34, 0.95)', false, 1.0)
      });
      btn.addTrait({
        name: 'pick-render',
        render(ctx) {
          if (global.ChetoRenderer && cur) {
            global.ChetoRenderer.renderCheto(ctx, 0, -16, 36, ent.type, {
              activeBaseShape: cur.shapeKey, baseOrientation: cur.orientation, chetoColor: cur.colorKey, bardMode: false
            });
          }
          ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = `400 20px ${FONT_FAMILY()}`; ctx.fillStyle = '#ffffff'; ctx.fillText(ent.label, 0, 38);
          if (ent.sub) { ctx.font = `400 16px ${FONT_FAMILY()}`; ctx.fillStyle = '#fff700'; ctx.fillText(ent.sub, 0, 58); }
          ctx.restore();
        }
      });
      btn.addTrait(new HexTraits.ButtonTrait({ hoverGlowColor: '#ff9214', soundClick: true, onClick: () => { self._closeModalPopup(); onPick(ent.type); } }));
      modal.addChild(btn);
    });

    if (onDecline) {
      const decBtn = new HexNode({
        id: `polyeris-decline-${kind}`, position: { x: 0, y: 180 }, wBase: 280, hBase: 52, apex: 18, orientation: 'flat',
        style: makeStyle('#94a3b8', 'rgba(15, 23, 42, 0.95)', false, 1.0)
      });
      decBtn.addTrait({
        name: 'dec-txt',
        render(ctx) {
          ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = `400 22px ${FONT_FAMILY()}`; ctx.fillStyle = '#e2e8f0';
          ctx.fillText(kind === 'promotion' ? 'Decline Promotion' : 'Cancel', 0, 1);
          ctx.restore();
        }
      });
      decBtn.addTrait(new HexTraits.ButtonTrait({ hoverGlowColor: '#ff3333', soundClick: true, onClick: () => { self._closeModalPopup(); onDecline(); } }));
      modal.addChild(decBtn);
    }

    this._modalPopup = modal;
    this.engine.setStudioOverlay?.(modal);
    this.engine.root?.updateTransforms?.();
  };

  Proto.openPromotionChooser = function() {
    const st = global.PolyerisState, rules = global.PolyerisRules, pp = st?.pendingPromotion, net = global.NetworkP2PManager;
    if (!pp || !rules) return;
    if (net?.isConnected?.() && !net.isLocalPlayersTurn?.()) return;
    const entries = pp.options.map(t => ({ type: t, label: t.charAt(0).toUpperCase() + t.slice(1), sub: 'In Place' }));
    this._openPieceChoiceModal('promotion', 'Promote CheTo', entries, (chosen) => {
      rules.executePromotion(chosen, null, st);
      global.PolyerisRenderer?._afterActionCleanup?.();
    }, () => { rules.executePromotion(null, null, st); global.PolyerisRenderer?._afterActionCleanup?.(); });
  };

  Proto.openRecruitChooser = function() {
    const st = global.PolyerisState, rules = global.PolyerisRules, net = global.NetworkP2PManager;
    if (!st || !rules || st.gameOver) return;
    if (net?.isConnected?.() && !net.isLocalPlayersTurn?.()) { global.AudioSynth?.playCancel?.(); return; }
    const curSlot = st.getCurrentSlot(), types = rules.getRecruitableTypes(curSlot, st);
    if (!types.length) { global.AudioSynth?.playCancel?.(); return; }
    const entries = types.map(t => ({ type: t, label: t.charAt(0).toUpperCase() + t.slice(1), sub: `${st.getRecruitCost(t)} pts` }));
    this._openPieceChoiceModal('recruit', `Recruit CheTo (${st.getCurrentPlayer()?.points || 0} pts)`, entries, (chosen) => {
      st.pendingRecruit = { ownerSlot: curSlot, chosenType: chosen, isEmergencyRescue: false };
      global.PolyerisRenderer?.clearSelection?.();
      this.syncAll();
    }, () => { st.pendingRecruit = null; this.syncAll(); });
  };

  // ========================================================================
  // 4. MATCH TOP & BOTTOM HUD PODS
  // ========================================================================
  Proto._buildHudPods = function() {
    if (!this.engine || !global.HexNode) return;
    const { HexNode } = global;
    this.topPod = new HexNode({ id: 'polyeris-top-pod', wBase: 620, hBase: 54, apex: 22, orientation: 'flat', inert: true, style: makeStyle('#38bdf8', '#000000', false, 0.82) });
    this.topPod.addTrait({ name: 'polyeris-top-txt', render: (ctx) => this._renderTopPod(ctx) });
    this.bottomPod = new HexNode({ id: 'polyeris-bot-pod', wBase: 640, hBase: 48, apex: 18, orientation: 'flat', inert: true, style: makeStyle('#10f000', '#000000', false, 0.80) });
    this.bottomPod.addTrait({ name: 'polyeris-bot-txt', render: (ctx) => this._renderBottomPod(ctx) });
    this.engine.setTopPod?.(this.topPod);
    this.engine.setBottomPod?.(this.bottomPod);
    this._layoutHudPods();
  };

  Proto._layoutHudPods = function() {
    const e = this.engine; if (!e || !this.topPod || !this.bottomPod) return;
    const w = e.viewWidth || global.innerWidth || 1280, h = e.viewHeight || global.innerHeight || 720, s = e.hudScale || 1.0;
    this.topPod.position.x = w * 0.5; this.topPod.position.y = Math.round(34 * s);
    this.topPod.setDimensions(Math.round(620 * s), Math.round(52 * s), Math.round(20 * s), 'flat');
    this.bottomPod.position.x = w * 0.5; this.bottomPod.position.y = h - Math.round(32 * s);
    this.bottomPod.setDimensions(Math.round(640 * s), Math.round(48 * s), Math.round(18 * s), 'flat');
  };

  Proto._renderTopPod = function(ctx) {
    const st = global.PolyerisState, math = global.PolyerisBoardMath; if (!st) return;
    const s = this.engine?.hudScale || 1.0;
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `400 ${Math.round(23 * s)}px ${FONT_FAMILY()}`;
    if (st.gameOver) {
      const msg = st.endReason === 'stalemate' ? 'Stalemate — Draw' : `Victory! ${st.getPlayer(st.winnerSlot)?.name || 'Player'}`;
      this.topPod.style.innerHighlight.color = '#fff700';
      ctx.fillStyle = '#fff700'; ctx.fillText(msg, 0, 1);
    } else {
      const p = st.getCurrentPlayer();
      const col = p ? (p.inCheck ? '#ff3333' : st.getColorHex(p.colorKey)) : '#ffffff';
      this.topPod.style.innerHighlight.color = col;
      const zLbl = p ? (math?.ZONE_LABELS?.[p.homeZone] || `Zone ${p.homeZone + 1}`) : '';
      const txt = p ? `Turn ${st.turnNumber} • ${p.name} (${zLbl})${p.inCheck ? ' [CHECK!]' : ''}` : 'Polyeris';
      ctx.fillStyle = col; ctx.fillText(txt, 0, 1);
    }
    ctx.restore();
  };

  Proto._renderBottomPod = function(ctx) {
    const st = global.PolyerisState; if (!st) return;
    const s = this.engine?.hudScale || 1.0, p = st.getCurrentPlayer();
    let msg = 'Click a CheTo to view moves';
    if (st.gameOver) msg = 'Press Menu (M) to start a new match';
    else if (st.pendingEmergencyRescue) msg = 'CHECKMATE! Click glowing home tile for Queen → King (12 pts)';
    else if (st.pendingRecruit?.chosenType) msg = `Recruiting ${st.pendingRecruit.chosenType.toUpperCase()} — click glowing home tile`;
    else if (st.pendingStep) msg = 'Step 2: Move again or Confirm to stop after Step 1';
    else if (p?.isNpc) msg = `${p.name} (NPC Level ${p.npcLevel}) thinking...`;
    const prefix = p ? `Pts: ${p.points}  •  ` : '';
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `400 ${Math.round(19 * s)}px ${FONT_FAMILY()}`;
    ctx.fillStyle = st.gameOver ? '#4ade80' : '#cbd5e1';
    ctx.fillText(`${prefix}${msg}`, 0, 1);
    ctx.restore();
  };

  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Menu_Pods', global.PolyerisMenuAndHUD);
})(typeof window !== 'undefined' ? window : this);
