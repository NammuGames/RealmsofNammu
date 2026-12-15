/**
 * @fileoverview Polyeris/cells/Polyeris_Menu_Pods.js - Polyeris Promotion/Recruit Modals & Player List
 * @description Attaches Polyeris-exclusive in-match Promotion & Recruit modal choosers onto
 * PolyerisMenuAndHUDClass.prototype, plus registers the epigenetic PolyerisPlayerList controller
 * built on Hub UIModalKit (standard menu pod factories & text/confirm popups live in Hub UI stem cells).
 */

(function(global) {
  'use strict';

  const Proto = global.PolyerisMenuAndHUDClass?.prototype;
  if (!Proto) return;

  const FONT_FAMILY = () => global.UIPodFactory?.getFontFamily?.() || global.ACTIVE_FONT_FAMILY || '"Sci-Fae", "SciFaePseudoScript10", "Orbitron", sans-serif';
  const makeStyle = (col, bg, isDouble, bgOp) => global.UIPodFactory.makeStyle(col, bg, isDouble, bgOp);

  // ========================================================================
  // 1. IN-MATCH PROMOTION & RECRUITMENT MODALS
  // ========================================================================
  Proto._closeModalPopup = function() {
    this._modalKind = null;
    this._promoIdx = 0;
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

  Proto.cyclePromotionOption = function(delta = 1) {
    const opts = global.PolyerisState?.pendingPromotion?.options;
    if (!Array.isArray(opts) || opts.length <= 1) return false;
    this._promoIdx = ((this._promoIdx || 0) + delta + opts.length) % opts.length;
    global.AudioSynth?.playClick?.();
    return true;
  };

  Proto.confirmPromotionPopup = function() {
    const st = global.PolyerisState, rules = global.PolyerisRules;
    const opts = st?.pendingPromotion?.options;
    if (!st?.pendingPromotion || !rules || !Array.isArray(opts) || !opts.length) return false;
    const idx = Math.max(0, Math.min(opts.length - 1, this._promoIdx || 0));
    const chosen = opts[idx];
    this._closeModalPopup();
    global.AudioSynth?.playConfirm?.();
    rules.executePromotion(chosen, null, st);
    global.PolyerisRenderer?._afterActionCleanup?.();
    return true;
  };

  const PROMO_POPUP_DEFAULTS = {
    emblemSize: 92,
    emblemSpacing: 408,
    chevronSize: 144,
    chevronSpacing: 562
  };

  function computePromoFlankLayout(cfg) {
    const embSz = Math.max(12, Number(cfg.emblemSize) || PROMO_POPUP_DEFAULTS.emblemSize);
    const embHalf = (Number(cfg.emblemSpacing) ?? PROMO_POPUP_DEFAULTS.emblemSpacing) * 0.5;
    const chevSz = Math.max(16, Number(cfg.chevronSize) || PROMO_POPUP_DEFAULTS.chevronSize);
    const chevHalf = (Number(cfg.chevronSpacing) ?? PROMO_POPUP_DEFAULTS.chevronSpacing) * 0.5;

    const embMin = embHalf - embSz * 0.65;
    const embMax = embHalf + embSz * 0.65;
    const chevMin = chevHalf - chevSz * 0.52;
    const chevMax = chevHalf + chevSz * 0.52;

    const minX = Math.max(55, Math.min(embMin, chevMin));
    const maxX = Math.max(minX + 60, embMax, chevMax);
    const hitCenterDist = (minX + maxX) * 0.5;
    const hitW = Math.round(maxX - minX);
    const hitH = Math.max(96, Math.round(Math.max(embSz * 1.30, chevSz * 1.15)));
    return { embSz, embHalf, chevSz, chevHalf, hitCenterDist, hitW, hitH };
  }

  Proto.getPromoPopupConfig = function() {
    if (!this._promoPopupConfig) {
      this._promoPopupConfig = Object.assign({}, PROMO_POPUP_DEFAULTS, global.COSMOS_STATE?.promoPopupConfig || {});
      if (global.COSMOS_STATE) global.COSMOS_STATE.promoPopupConfig = this._promoPopupConfig;
    }
    return this._promoPopupConfig;
  };

  Proto.setPromoPopupConfig = function(updates = {}) {
    const cfg = this.getPromoPopupConfig();
    Object.assign(cfg, updates);
    if (global.COSMOS_STATE) global.COSMOS_STATE.promoPopupConfig = cfg;

    if (this._modalPopup && this._modalKind === 'promotion') {
      const lay = computePromoFlankLayout(cfg);
      [-1, 1].forEach((dir) => {
        const side = dir < 0 ? 'left' : 'right';
        const flank = this._modalPopup.children?.find(c => c.id === `polyeris-promo-flank-${side}`);
        if (flank) {
          flank.position.x = dir * lay.hitCenterDist;
          flank.setDimensions?.(lay.hitW, lay.hitH, 0, 'flat');
        }
      });
      this.engine?.root?.updateTransforms?.();
    }
  };

  Proto.openPromotionChooser = function() {
    if (this._modalPopup && this._modalKind === 'promotion') return;
    const st = global.PolyerisState, rules = global.PolyerisRules, pp = st?.pendingPromotion, net = global.NetworkP2PManager;
    if (!pp || !rules || !Array.isArray(pp.options) || !pp.options.length || !this.engine || !global.HexNode || !global.HexTraits) return;
    if (net?.isConnected?.() && !net.isLocalPlayersTurn?.()) return;

    this._closeModalPopup();
    const { HexNode, HexTraits } = global;
    const cur = st.getCurrentPlayer();
    const self = this;
    const canCycle = pp.options.length > 1;
    const lay = computePromoFlankLayout(this.getPromoPopupConfig());
    this._modalKind = 'promotion';
    this._promoIdx = 0;

    const modal = new HexNode({
      id: 'polyeris-promo-popup', position: { x: 0, y: 240 }, wBase: 690, hBase: 200, apex: 60, orientation: 'flat',
      pointerEvents: 'none', style: makeStyle('#10f000', 'rgba(5, 10, 20, 0.96)', false, 0.96)
    });
    modal.isCustomSized = true;
    modal.offsetX = 0;
    modal.offsetY = 240;
    modal.addTrait({
      name: 'promo-txt',
      render(ctx) {
        ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `400 48px ${FONT_FAMILY()}`; ctx.fillStyle = '#ffffff'; ctx.fillText('Promote?', 0, 4);
        ctx.restore();
      }
    });

    [-1, 1].forEach((dir) => {
      const flank = new HexNode({
        id: `polyeris-promo-flank-${dir < 0 ? 'left' : 'right'}`,
        position: { x: dir * lay.hitCenterDist, y: 2 }, wBase: lay.hitW, hBase: lay.hitH, apex: 0, orientation: 'flat',
        cacheBezel: false, inert: !canCycle, style: { bgColor: 'rgba(0,0,0,0)', bgOpacity: 0 }
      });
      if (canCycle) {
        flank.addTrait(new HexTraits.ButtonTrait({
          hoverOutline: false, hoverGlowColor: '#ffffff', soundClick: false,
          onClick: () => self.cyclePromotionOption(dir)
        }));
      }
      flank.addTrait({
        name: `promo-flank-render-${dir < 0 ? 'l' : 'r'}`,
        render(ctx) {
          const opts = global.PolyerisState?.pendingPromotion?.options || pp.options;
          const idx = Math.max(0, Math.min(opts.length - 1, self._promoIdx || 0));
          const targetType = opts[idx];
          const liveLay = computePromoFlankLayout(self.getPromoPopupConfig());
          const bt = flank.getTrait?.('button');
          const isHov = !!(canCycle && bt && (bt.state === 'hovered' || bt.state === 'pressed'));
          const isPressed = !!(canCycle && bt?.state === 'pressed');
          const chevX = dir * (liveLay.chevHalf - liveLay.hitCenterDist);
          const embX = dir * (liveLay.embHalf - liveLay.hitCenterDist);

          ctx.save();
          if (isPressed) ctx.scale(0.92, 0.92);
          if (canCycle) {
            const ang = dir < 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            if (global.UIButtonSprites?.drawArrow) {
              global.UIButtonSprites.drawArrow(ctx, chevX, 0, liveLay.chevSz, ang, {
                color: '#ffffff', sharpColor: '#ffffff', isHovered: isHov, isPressed: false
              });
            } else {
              const sc = liveLay.chevSz / 118;
              ctx.save(); ctx.translate(chevX, 0); ctx.scale(sc, sc); ctx.rotate(ang);
              ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(30, 18); ctx.lineTo(0, 0); ctx.lineTo(-30, 18); ctx.closePath();
              ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5; ctx.stroke();
              ctx.restore();
            }
          }
          if (global.ChetoRenderer && targetType) {
            global.ChetoRenderer.renderCheto(ctx, embX, 0, liveLay.embSz, targetType, {
              chetoColor: cur?.colorKey || 'shift', bardMode: false, omitBaseShape: true
            });
          }
          ctx.restore();
        }
      });
      modal.addChild(flank);
    });

    this._modalPopup = modal;
    this.engine.setStudioOverlay?.(modal);
    this.engine.root?.updateTransforms?.();
    if (global.TweenOrchestrator?.expandFrame) {
      global.TweenOrchestrator.expandFrame(modal, this.rightButtons?.[5] || modal);
    }
    global.AudioSynth?.playClick?.();
    this.syncAll();
  };

  Proto.openRecruitChooser = function() {
    if (global.PolyerisRecruitCanvas?.openRecruit) {
      global.PolyerisRecruitCanvas.openRecruit();
      return;
    }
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

  Proto._buildHudPods = function() {
    this.topPod = null;
    this.bottomPod = null;
    this.engine?.setTopPod?.(null);
    this.engine?.setBottomPod?.(null);
  };
  Proto._layoutHudPods = function() {};

  // ========================================================================
  // 2. SIDEBAR INPUT ROUTING & KEYBOARD SHORTCUTS
  // ========================================================================
  Proto.handleNavArrow = function(dir) {
    if (this._modalKind === 'promotion' && global.PolyerisState?.pendingPromotion) {
      if (dir === 'left') this.cyclePromotionOption?.(-1);
      else if (dir === 'right') this.cyclePromotionOption?.(1);
      return;
    }
    if (global.PolyerisRecruitCanvas?.isOpen?.()) { global.PolyerisRecruitCanvas.onArrow(dir); return; }
    if (global.RoomStatCanvas?.isOpen?.()) { global.RoomStatCanvas.onArrow(dir); return; }
    if (global.PolyerisEndMatch?.isStatOpen?.()) { global.PolyerisEndMatch.handleStatArrow?.(dir); return; }
    if (global.PolyerisPlayerList?.isOpen?.()) { global.PolyerisPlayerList.handleArrow?.(dir); return; }
    if (global.PolyerisEndMatch?.isPopupOpen?.() || global.PolyerisEndMatch?.isEndingMatch) return;
    if (this.active && !this._hubConfirmOpen && !this._textPopup && this.getCurrentPageTitle() === 'Local Players') {
      this.onLocalPlayerArrow?.(dir);
      return;
    }
    if (this.active && !this._hubConfirmOpen && !this._textPopup && this.listTrait) {
      if (dir === 'up') this.listTrait.scrollBy(166, false);
      else if (dir === 'down') this.listTrait.scrollBy(-166, false);
      return;
    }
    if (!this.active && global.PolyerisRenderer?.moveCursor) global.PolyerisRenderer.moveCursor(dir);
  };

  Proto.handleSidebarReturn = function() {
    if (this._textPopup) { this.cancelTextPopup?.(); return; }
    if (this._hubConfirmOpen) { this.closeReturnToHubPopup?.(); return; }
    if (this._confirmModal) { this.closeConfirmModal?.(); return; }
    if (global.PolyerisRecruitCanvas?.isOpen?.()) { global.PolyerisRecruitCanvas.onReturn(); return; }
    if (global.RoomStatCanvas?.isOpen?.()) { global.RoomStatCanvas.onReturnPressed(); return; }
    if (global.PolyerisEndMatch?.isStatOpen?.()) { global.PolyerisEndMatch.exitStatToGameMenu?.(); return; }
    if (global.PolyerisPlayerList?.isOpen?.()) { global.PolyerisPlayerList.close?.(); return; }
    if (global.PolyerisEndMatch?.isPopupOpen?.()) { global.PolyerisEndMatch.closeVictoryPopup?.(); return; }
    if (global.PolyerisEndMatch?.isEndingMatch) return;
    if (!this.active) { this.handleMatchCancel(); return; }
    if (this.mode === 'pause') {
      if (this.history.length > 1) this.popColumn();
      else this.closeSetupMenu();
      return;
    }
    if (this.getCurrentPageTitle() === 'Local Players' && this._rosterPickedUp) {
      this._rosterPickedUp = false;
      this.buildScene();
      this.syncAll();
      return;
    }
    if (this.history.length > 1) { this.popColumn(); return; }
    this.openReturnToHubPopup?.();
  };

  Proto.handleSidebarConfirm = function() {
    if (this._textPopup) { this.confirmTextPopup?.(); return; }
    if (this._hubConfirmOpen) { global.HubGameLoader?.unloadCurrentGame?.(); return; }
    if (this._confirmModal) { this.confirmConfirmModal?.(); return; }
    if (global.PolyerisRecruitCanvas?.isOpen?.()) { global.PolyerisRecruitCanvas.confirmCurrentSlot(); return; }
    if (global.RoomStatCanvas?.isOpen?.()) { global.RoomStatCanvas.onConfirmPressed(); return; }
    if (global.PolyerisEndMatch?.isStatOpen?.()) { global.PolyerisEndMatch.exitStatToGameMenu?.(); return; }
    if (global.PolyerisPlayerList?.isOpen?.()) { global.PolyerisPlayerList.close?.(); return; }
    if (global.PolyerisEndMatch?.isEndingMatch) return;
    if (!this.active) {
      if (this._modalKind === 'promotion' && global.PolyerisState?.pendingPromotion) {
        this.confirmPromotionPopup?.();
        return;
      }
      if (global.PolyerisRenderer?.isInFlipBook?.()) { global.PolyerisRenderer.stepFlipBookForward(); return; }
      const tl = global.NetTurnLog;
      if (tl && tl.gameId === 'polyeris' && (tl.hasPendingEntries() || tl.active)) {
        const ren = global.PolyerisRenderer;
        if (ren) {
          ren.deactivateSpecialHighlightMode?.();
          ren.clearSelection?.();
        }
        tl.advanceOrSkip();
        this.syncAll();
        return;
      }
      if (global.PolyerisState?.gameOver && !global.PolyerisTurnFX?.isBusy?.() && !global.PolyerisRenderer?.isRotating?.()) {
        global.PolyerisEndMatch?.triggerEndMatch?.();
        return;
      }
      const net = global.NetworkP2PManager;
      if (net?.isConnected?.() && !net.isLocalPlayersTurn?.()) { global.AudioSynth?.playCancel?.(); return; }
      if (global.PolyerisRenderer?.isRotating?.() || global.PolyerisTurnFX?.isBusy?.()) return;
      const st = global.PolyerisState, rules = global.PolyerisRules;
      if (global.PolyerisRenderer?.hasStagedAction?.()) { global.PolyerisRenderer.commitStagedTurn(); return; }
      if (st?.pendingStep && rules?.canFinishPendingStep?.(st)) {
        rules.finishPendingStep(st);
        global.PolyerisRenderer?._afterActionCleanup?.();
        global.AudioSynth?.playConfirm?.();
      }
      return;
    }
    if (this.mode === 'pause') {
      if (this.history.length > 1) this.popColumn();
      else this.closeSetupMenu();
      return;
    }
    const title = this.getCurrentPageTitle();
    if (title === 'Local Players') {
      const hasConf = global.PolyerisState?.hasRosterConflicts
        ? global.PolyerisState.hasRosterConflicts()
        : global.PolyerisState?.hasDuplicateActiveColors?.();
      if (!this.isMatchReadOnly?.() && hasConf) { global.AudioSynth?.playCancel?.(); return; }
      this._rosterPickedUp = false;
      this.popColumn({ confirmed: true });
      return;
    }
    if (title === 'Preset Settings' && this.activePresetDraft) { this.confirmPresetSettingsDraft?.(); return; }
    if (title === 'Matches') { this.commitPendingDeletions?.(); this.popColumn({ confirmed: true }); return; }
    if (this.history.length > 1) { this.popColumn(); return; }
    this.launchMatch?.();
  };

  Proto.handleMatchCancel = function() {
    const st = global.PolyerisState, rules = global.PolyerisRules, net = global.NetworkP2PManager, tl = global.NetTurnLog;
    if (tl && tl.gameId === 'polyeris' && tl.active) return;
    if (global.PolyerisRenderer?.isRotating?.() || global.PolyerisTurnFX?.isBusy?.()) return;
    if (global.PolyerisRenderer?.isInFlipBook?.()) { global.PolyerisRenderer.stepFlipBookBackward(); return; }
    const isSpec = !!(net?.isConnected?.() && !net.isLocalPlayersTurn?.());
    const hasLogNext = !!(tl && tl.gameId === 'polyeris' && (tl.hasPendingEntries() || tl.active));
    if (!isSpec && !hasLogNext) {
      if (this._modalPopup) {
        if (this._modalKind === 'promotion' && st?.pendingPromotion) {
          rules?.executePromotion?.(null, null, st);
          global.PolyerisRenderer?._afterActionCleanup?.();
        }
        this._closeModalPopup?.();
        this.syncAll();
        return;
      }
      if (global.PolyerisRenderer?.cancelStaging?.()) return;
      if (st?.pendingRecruit) { st.pendingRecruit = null; this.syncAll(); return; }
      if (st?.pendingEmergencyRescue) { rules?.declineEmergencyRescue?.(st); global.PolyerisRenderer?._afterActionCleanup?.(); return; }
      if (st?.pendingPromotion) { rules?.executePromotion?.(null, null, st); global.PolyerisRenderer?._afterActionCleanup?.(); return; }
    }
    if (st?.gameStarted && st.hasFlipBookHistory?.()) {
      global.PolyerisRenderer?.stepFlipBookBackward?.();
      return;
    }
    global.PolyerisRenderer?.clearSelection?.();
    this.syncAll();
  };

  Proto._bindHotkeys = function() {
    this._unbindHotkeys();
    const arrowMap = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right' };
    this._keyHandler = (e) => {
      if (!this.engine || !this.engine.baseLayerVisible) return;
      const k = e.key?.toLowerCase();
      if (e.repeat && k !== 'i' && k !== 'o') return;
      const tgt = e.target;
      if (tgt && (tgt.closest?.('#tuning-drawer, #metrics-drawer') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(tgt.tagName))) return;
      if (this._textPopup) {
        if (k === 'enter') { e.preventDefault(); this.confirmTextPopup?.(); }
        else if (k === 'escape') { e.preventDefault(); this.cancelTextPopup?.(); }
        return;
      }
      if (global.RoomStatCanvas?.isTextPopupOpen?.()) {
        if (k === 'enter') { e.preventDefault(); global.RoomStatCanvas.confirmRoomTextPopup?.(); }
        else if (k === 'escape') { e.preventDefault(); global.RoomStatCanvas.cancelRoomTextPopup?.(); }
        return;
      }
      if (global.RoomStatCanvas?.isOpen?.()) {
        if (k === 'escape') { e.preventDefault(); global.RoomStatCanvas.onReturnPressed(); }
        else if (k === 'enter') { e.preventDefault(); global.RoomStatCanvas.onConfirmPressed(); }
        else if (arrowMap[k]) { e.preventDefault(); global.RoomStatCanvas.onArrow(arrowMap[k]); }
        return;
      }
      if (k === 'escape' || k === 'z') { e.preventDefault(); this.handleSidebarReturn(); return; }
      if (k === 'enter') { e.preventDefault(); this.handleSidebarConfirm(); return; }
      if (k === ' ' && !this.active && !global.PolyerisRecruitCanvas?.isOpen?.()) {
        e.preventDefault();
        if (this._modalKind === 'promotion' && global.PolyerisState?.pendingPromotion) {
          this.confirmPromotionPopup?.();
          return;
        }
        const r = global.PolyerisRenderer;
        if (r && !this.rightButtons[4]?.ghost) {
          if (r.isInFlipBook?.()) { r.jumpFlipBookStartOrEnd?.(); return; }
          const canToggleJoint = !!(r.stagedMove?.altStep1Key && r.cursorKey === r.stagedMove.toKey);
          if ((r.selectedKey && !r.stagedMove) || canToggleJoint || r.isInRecruitPlacementMode?.()) r.placeAtCursor();
          else r.selectAtCursor();
        }
        return;
      }
      if (k === 'm') { this.handleSidebarMenu(); return; }
      if ((k === 'i' || k === 'o' || k === 'p') && !this.active && !this._modalPopup && !global.PolyerisRecruitCanvas?.isOpen?.() && !global.PolyerisEndMatch?.isStatOpen?.() && !global.PolyerisEndMatch?.isPopupOpen?.() && global.PolyerisState?.gameStarted) {
        e.preventDefault();
        const ren = global.PolyerisRenderer;
        if (!ren) return;
        if (k === 'p') ren.resetCamera?.();
        else {
          const curZoom = global.COSMOS_STATE?.targetZoom ?? ren.targetZoom ?? 1.0;
          ren.setZoom?.(k === 'i' ? curZoom * 1.15 : curZoom / 1.15, 0, 0);
        }
        global.AudioSynth?.playClick?.();
        return;
      }
      if (arrowMap[k]) { e.preventDefault(); this.handleNavArrow(arrowMap[k]); }
    };
    global.addEventListener('keydown', this._keyHandler);
  };

  Proto._unbindHotkeys = function() {
    if (this._keyHandler) { global.removeEventListener('keydown', this._keyHandler); this._keyHandler = null; }
  };

  // ========================================================================
  // 3. EPIGENETIC POLYERIS PLAYER LIST & PASS-HOST PICKER (via Hub UIModalKit)
  // ========================================================================
  const playerList = global.UIModalKit.createPlayerListController({
    idPrefix: 'polyeris',
    defaultOrigin: 'pl-ret',
    isMatchReady: () => !!global.PolyerisState?.gameStarted,
    getPlayers() {
      const st = global.PolyerisState;
      if (!st) return [];
      const order = Array.isArray(st.turnOrder) && st.turnOrder.length
        ? st.turnOrder
        : (st.players || []).map(p => p.slotIdx);
      return order.map(slotIdx => st.getPlayer?.(slotIdx)).filter(Boolean);
    },
    isActiveTurn: (_p, turnIdx) => !!(global.PolyerisState && !global.PolyerisState.gameOver && global.PolyerisState.turnCursor === turnIdx),
    resolveOuterColor(player, _idx, { selectMode, isSelectable, highlighted }) {
      if (highlighted) return '#ff9214';
      if (selectMode) return isSelectable ? '#3d6eff' : '#64748b';
      return player?.eliminated ? '#64748b' : '#10f000';
    },
    getPlayerLabel(player, turnIdx) {
      const num = (turnIdx ?? 0) + 1;
      if (!player) return `P${num}: Player`;
      const raw = String(player.customName || '').trim().slice(0, 12);
      if (raw) return `P${num}: ${raw}`;
      if (typeof player.name === 'string' && /^P\d+:\s+/.test(player.name)) return player.name;
      return `P${num}: Player`;
    },
    getCardStyle(player, _idx, { selectMode }) {
      const st = global.PolyerisState;
      const pHex = st?.getColorHex ? st.getColorHex(player.colorKey) : '#38bdf8';
      const isElim = !!player?.eliminated;
      const subCol = isElim ? '#64748b' : pHex;
      return {
        leftBorder: subCol,
        rightBorder: selectMode ? '#3d6eff' : subCol,
        alphaMult: isElim ? 0.72 : 1.0,
        maxLeftW: 300
      };
    },
    renderLeftFlanks(ctx, player, _idx, a) {
      const cr = global.ChetoRenderer;
      if (!cr || !player) return;
      const ov = {
        activeBaseShape: player.shapeKey || 'triangle',
        baseOrientation: player.orientation || 'pointy',
        chetoColor: player.colorKey || 'shift',
        tombstoned: !!player.eliminated,
        bardMode: false
      };
      ctx.save();
      ctx.globalAlpha *= a;
      cr.renderCheto(ctx, -185, 0, 20, 'king', ov);
      cr.renderCheto(ctx,  185, 0, 20, 'king', ov);
      ctx.restore();
    },
    getRightTag: (player) => String(player?.points || 0),
    onSyncHUD: () => global.PolyerisMenuAndHUD?.syncAll?.()
  });

  global.PolyerisPlayerList = playerList;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Menu_Pods', global.PolyerisMenuAndHUD);
  global.ROLL_CALL.set('Polyeris_Player_List', playerList);
})(typeof window !== 'undefined' ? window : this);
