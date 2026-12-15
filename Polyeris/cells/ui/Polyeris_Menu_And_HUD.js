/**
 * @fileoverview Polyeris/cells/Polyeris_Menu_And_HUD.js - Polyeris Menu Shell, Sidebars, Sync & Hotkeys
 * @description Wires Polyeris's Menu Shell onto Hub UIMenuShell + UIPodFactory, and owns Polyeris-specific
 * Left/Right Sidebars (Local Players, Room, Match HUD, Recruit, Target/Check/Bard, Flip Book), sidebar sync,
 * and keyboard shortcuts. (Promotion/Recruit modals & Player List live in Polyeris_Menu_Pods.js;
 * Lobby, Local Players, Advanced NPC & Match Launch live in Polyeris_Menu_Lobby.js.)
 */

(function(global) {
  'use strict';

  function drawFlankingPlayerShape(ctx, cx, cy, radius, shapeKey, orientation, colorHex) {
    const geom = global.ChetoGeometryUnion;
    const chetoRen = global.ChetoRenderer;
    if (!geom) return;
    const pts = geom.buildBasePolygon(shapeKey || 'triangle', orientation || 'pointy', radius, 0, 0);
    if (!pts || pts.length < 3) return;
    const trace = (c) => geom.traceLoops(c, [pts]);
    ctx.save();
    ctx.translate(cx, cy);
    trace(ctx);
    ctx.fillStyle = '#000000';
    ctx.fill();
    if (chetoRen?._renderInwardSteps) {
      chetoRen._renderInwardSteps(ctx, trace, colorHex || '#38bdf8', 3, Math.max(1.0, radius * 0.085), 0.30);
    } else {
      ctx.strokeStyle = colorHex || '#38bdf8';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  function makePolyerisSidebarBtn(opts) {
    return global.UIPodFactory.makeSidebarBtn(Object.assign({}, opts, {
      tagFlag: 'isPolyerisNode',
      maxWidth: 184,
      renderExtra(ctx, info, { sy, sp }) {
        if (info.flankShape) {
          const row2Y = sy + sp;
          const fx = info.flankX || 46;
          const fr = info.flankR || 18;
          drawFlankingPlayerShape(ctx, -fx, row2Y, fr, info.flankShape.shapeKey, info.flankShape.orientation, info.flankShape.colorHex);
          drawFlankingPlayerShape(ctx,  fx, row2Y, fr, info.flankShape.shapeKey, info.flankShape.orientation, info.flankShape.colorHex);
        }
      }
    }));
  }

  class PolyerisMenuAndHUDClass {
    constructor() {
      this._initShellState();
      this.topPod = null;
      this.bottomPod = null;
      this._modalPopup = null;
      this._modalKind = null; // 'promotion' | 'recruit'
      this._rosterSelectedIdx = 0;
      this._rosterEditMode = 'color'; // 'color' | 'shape' | 'level'
      this._rosterPickedUp = false;
      this._rosterBackup = null;
    }

    mount(engine) {
      if (!engine || !global.HexNode || !global.HexTraits) return;
      if (this.engine) this.unmount();
      this.engine = engine;
      this._stashExistingSidebars();
      this._ensureContainerNode();
      this.engine.setTopPod?.(null);
      this.engine.setBottomPod?.(null);
      this._bindHotkeys();
      global.MemoryCardManager?._applyPolyerisPresets?.();
      this.restoreSelectedMatchFromCache?.();
      this.syncAll();
    }

    unmount() {
      this.closeSetupMenu();
      this._closeModalPopup?.();
      this._unbindHotkeys();
      if (this.engine) {
        if (this.engine.topPod === this.topPod) this.engine.setTopPod(null);
        if (this.engine.bottomPod === this.bottomPod) this.engine.setBottomPod(null);
        this._restoreExistingSidebars();
      }
      this.containerNode = this.topPod = this.bottomPod = this.leftList = this.rightList = this._sidebarMode = this.engine = null;
      this.leftButtons = [];
      this.rightButtons = [];
    }

    isBlockingBoard() {
      return !!(this.active || this._hubConfirmOpen || this._textPopup || this._modalPopup ||
        global.PolyerisRecruitCanvas?.isOpen?.() || global.RoomStatCanvas?.isOpen?.() || global.PolyerisPlayerList?.isOpen?.());
    }

    startNewMatch() {
      return this.launchMatch?.();
    }

    // ========================================================================
    // SIDEBARS (Standard Left Sidebar + Contextual Right Sidebar)
    // ========================================================================
    _buildSidebars(mode) {
      const eng = this.engine;
      if (!eng?.leftSidebar || !eng?.rightSidebar) return;
      const cs = global.COSMOS_STATE || {};
      const w = cs.btnW1 || 124, h = cs.btnHeight || 124, w2 = Math.max(w, cs.btnW2 || 200);
      const apex = Math.max(0, (w2 - w) * 0.5);
      const k = Math.max(0.25, Math.min(2.0, Number(cs.sidebarBtnScale ?? 1.09) || 1.09));
      const { ListTrait } = global.HexTraits;
      const self = this;

      this._sidebarMode = mode;
      eng.leftSidebar.children = [];
      eng.rightSidebar.children = [];
      this.leftButtons = [];
      this.rightButtons = [];

      const mk = (id, hk, isRight, getLabel, onClick, dir = null, inert = false) =>
        makePolyerisSidebarBtn({ id, w, h, apex, scale: k, hotkey: hk, isRight, dir, inert, getLabel, onClick });
      const mkGhost = (id) => makePolyerisSidebarBtn({ id, w, h, apex, scale: k, ghost: true });

      this.leftButtons = [
        mk('pl-ret', 'ESC', false, () => ({
          text: (self._hubConfirmOpen || self._confirmModal || self._textPopup || self._modalPopup || global.RoomStatCanvas?.isTextPopupOpen?.() ||
            (!self.active && (global.PolyerisState?.pendingRecruit || global.PolyerisState?.pendingPromotion || global.PolyerisState?.pendingEmergencyRescue)))
            ? 'Cancel' : 'Return'
        }), () => self.handleSidebarReturn()),
        mk('pl-up',    'W', false, () => ({ text: '▲', size: 42 }), () => self.handleNavArrow('up'),    'up'),
        mk('pl-down',  'S', false, () => ({ text: '▼', size: 42 }), () => self.handleNavArrow('down'),  'down'),
        mk('pl-left',  'A', false, () => ({ text: '◄', size: 42 }), () => self.handleNavArrow('left'),  'left'),
        mk('pl-right', 'D', false, () => ({ text: '►', size: 42 }), () => self.handleNavArrow('right'), 'right'),
        mk('pl-menu',  'M', false, () => (self._sidebarMode === 'room'
          ? { text: 'Leave', size: 28, color: '#ff3333', borderColor: '#ff3333' }
          : { text: 'Menu' }), () => self.handleSidebarMenu())
      ];

      if (mode === 'room') {
        const mapBtn = (id, idx, hk = '') => mk(id, hk, true, () => {
          const info = global.RoomStatCanvas?.getButtonStatesForSidebar?.().rightBtns?.[idx] || { text: '' };
          return {
            text: (info.ghost && idx < 5) ? '' : info.text,
            yOff: idx >= 2 ? 3 : 0,
            borderColor: (idx < 5 && info.active) ? '#ff9214' : '#10f000',
            isDouble: !!info.active
          };
        }, () => {
          if (idx === 5) global.RoomStatCanvas?.onConfirmPressed?.();
          else global.RoomStatCanvas?.onRightButton?.(idx);
        });
        this.rightButtons = [
          mapBtn('pr-shape', 0), mapBtn('pr-color', 1), mapBtn('pr-level', 2),
          mapBtn('pr-act', 3), mapBtn('pr-sel', 4), mapBtn('pr-ok', 5, 'ENT')
        ];
      } else if (mode === 'local_players') {
        this.rightButtons = [
          mk('pr-shape', '', true, () => ({ text: 'Shape', borderColor: self._rosterEditMode === 'shape' ? '#ff9214' : '#10f000', isDouble: self._rosterEditMode === 'shape' }), () => self.onLocalPlayerButton('shape')),
          mk('pr-color', '', true, () => ({ text: 'Color', borderColor: self._rosterEditMode === 'color' ? '#ff9214' : '#10f000', isDouble: self._rosterEditMode === 'color' }), () => self.onLocalPlayerButton('color')),
          mk('pr-level', '', true, () => ({ text: 'Level', yOff: 3, borderColor: self._rosterEditMode === 'level' ? '#ff9214' : '#10f000', isDouble: self._rosterEditMode === 'level' }), () => self.onLocalPlayerButton('level')),
          mk('pr-act',   '', true, () => {
            const slot = global.PolyerisState?.roster?.[self._rosterSelectedIdx];
            return { text: slot?.active ? 'Remove' : 'Activate', yOff: 3 };
          }, () => self.onLocalPlayerButton('toggle_active')),
          mk('pr-sel',   '', true, () => ({
            text: self._rosterPickedUp ? 'Place' : 'Select',
            yOff: 3,
            borderColor: self._rosterPickedUp ? '#ff9214' : '#10f000',
            isDouble: self._rosterPickedUp
          }), () => self.onLocalPlayerButton('select_place')),
          mk('pr-ok', 'ENT', true, () => ({ text: 'Confirm', yOff: 3 }), () => self.handleSidebarConfirm())
        ];
      } else if (mode === 'menu' || mode === 'stat_canvas') {
        this.rightButtons = [
          mkGhost('pr-g0'), mkGhost('pr-g1'), mkGhost('pr-g2'), mkGhost('pr-g3'), mkGhost('pr-g4'),
          mk('pr-ok', 'ENT', true, () => ({ text: 'Confirm', yOff: 3 }), () => self.handleSidebarConfirm())
        ];
      } else {
        const getPOrdinal = (slotIdx) => {
          const order = global.PolyerisState?.turnOrder || [];
          const idx = order.indexOf(slotIdx);
          return idx >= 0 ? (idx + 1) : ((slotIdx || 0) + 1);
        };
        const getFlank = (p) => {
          if (!p) return null;
          const st = global.PolyerisState;
          return {
            shapeKey: p.shapeKey || 'triangle',
            orientation: p.orientation || 'pointy',
            colorHex: st ? st.getColorHex(p.colorKey) : '#38bdf8'
          };
        };

        this.rightButtons = [
          mk('pr-turn', '', true, () => {
            const cur = global.PolyerisState?.getCurrentPlayer?.();
            const pNum = cur ? getPOrdinal(cur.slotIdx) : 1;
            return { lines: ['Turn', `P${pNum}`], yOff: 3, flankShape: getFlank(cur) };
          }, null, null, true),

          mk('pr-cap', '', true, () => {
            const st = global.PolyerisState, ren = global.PolyerisRenderer;
            const slot = ren?.getInspectedCapSlot ? ren.getInspectedCapSlot() : (st?.getCurrentSlot?.() || 0);
            const p = st?.getPlayer?.(slot) || st?.getCurrentPlayer?.();
            const pNum = p ? getPOrdinal(p.slotIdx) : 1;
            const pts = Math.max(0, (p?.points || 0) + (global.PolyerisTurnFX?.getDisplayPointsOffset?.(p?.slotIdx) || 0));
            const isThreatOn = !!(ren && ren.highlightMode === 'threat_map' && !ren.isInCheckLock?.());
            return {
              lines: [`P${pNum} Cap:`, String(pts)], yOff: 3, flankShape: getFlank(p),
              borderColor: isThreatOn ? '#ff9214' : '#10f000', isDouble: isThreatOn
            };
          }, () => {
            if (global.PolyerisRecruitCanvas?.isOpen?.() || global.PolyerisRenderer?.isRotating?.()) return;
            global.PolyerisRenderer?.activateOrCycleThreatMap?.();
          }),

          mk('pr-rec', '', true, () => {
            if (global.PolyerisRenderer?.isInFlipBook?.()) {
              return { text: 'Back 6', yOff: 3, color: '#fff700', borderColor: '#10f000', isDouble: false };
            }
            const recOpen = !!(global.PolyerisRecruitCanvas?.isOpen?.() || global.PolyerisState?.pendingRecruit?.chosenType);
            return { text: 'Recruit', yOff: 3, borderColor: recOpen ? '#ff9214' : '#10f000', isDouble: recOpen };
          }, () => {
            const r = global.PolyerisRenderer;
            if (r?.isInFlipBook?.()) { r.stepFlipBookBackwardBy?.(6); return; }
            if (global.PolyerisRecruitCanvas?.isOpen?.() || r?.isRotating?.()) return;
            r?.deactivateSpecialHighlightMode?.();
            self.openRecruitChooser?.();
          }),

          mk('pr-target', '', true, () => {
            const r = global.PolyerisRenderer, st = global.PolyerisState;
            if (r?.isInFlipBook?.()) {
              return { text: 'Skip 6', yOff: 3, color: '#fff700', borderColor: '#10f000', isDouble: false };
            }
            const cell = (r?.selectedKey && !r?.stagedMove) ? st?.getCell?.(r.selectedKey) : null;
            if (cell?.bard && !cell.bard.tombStone) {
              const labels = { pair: 'Both', bard_only: 'Bard', piece_only: 'Piece' };
              return { text: labels[r.selectedMoveMode] || 'Both', yOff: 3, color: '#fff700', borderColor: '#ff9214', isDouble: true };
            }
            if (r?.isInCheckLock?.()) {
              return { text: 'Check', yOff: 3, color: '#ff6b6b', borderColor: '#ff3333', isDouble: true };
            }
            const isTgt = !!(r && r.highlightMode === 'target');
            return { text: 'Target', yOff: 3, borderColor: isTgt ? '#ff9214' : '#10f000', isDouble: isTgt };
          }, () => {
            const r = global.PolyerisRenderer, st = global.PolyerisState;
            if (r?.isInFlipBook?.()) { r.stepFlipBookForwardBy?.(6); return; }
            if (r?.isRotating?.()) return;
            const cell = (r?.selectedKey && !r?.stagedMove) ? st?.getCell?.(r.selectedKey) : null;
            if (cell?.bard && !cell.bard.tombStone) r.cycleMoveMode();
            else r?.toggleTargetMode?.();
          }),

          mk('pr-sel', 'SPC', true, () => {
            const r = global.PolyerisRenderer;
            if (r?.isInFlipBook?.()) {
              const atStart = !r.canStepFlipBookBackward?.();
              return { text: atStart ? 'End' : 'Start', yOff: 3, color: '#fff700', borderColor: atStart ? '#ff9214' : '#10f000', isDouble: atStart };
            }
            const canToggleJoint = !!(r?.stagedMove?.altStep1Key && r.cursorKey === r.stagedMove.toKey);
            const inPlace = !!(r && (((r.selectedKey && !r.stagedMove) || canToggleJoint) || (r.isInRecruitPlacementMode?.() && !r.stagedRecruit)));
            const isValidPlace = inPlace && (
              canToggleJoint ||
              (r.isInRecruitPlacementMode?.()
                ? !!(r.getActivePlacementTiles?.()?.includes(r.cursorKey))
                : !!(r.legalMoves?.some(m => m.toKey === r.cursorKey)))
            );
            return { text: inPlace ? 'Place' : 'Select', yOff: 3, borderColor: isValidPlace ? '#ff9214' : '#10f000', isDouble: isValidPlace };
          }, () => {
            const r = global.PolyerisRenderer;
            if (!r) return;
            if (r.isInFlipBook?.()) { r.jumpFlipBookStartOrEnd?.(); return; }
            const canToggleJoint = !!(r.stagedMove?.altStep1Key && r.cursorKey === r.stagedMove.toKey);
            if ((r.selectedKey && !r.stagedMove) || canToggleJoint || r.isInRecruitPlacementMode?.()) r.placeAtCursor();
            else r.selectAtCursor();
          }),

          mk('pr-end', 'ENT', true, () => {
            if (global.PolyerisRenderer?.isInFlipBook?.()) {
              return { text: 'Next', yOff: 3, color: '#fff700', borderColor: '#ff9214', isDouble: true };
            }
            const tl = global.NetTurnLog;
            if (tl && tl.gameId === 'polyeris' && (tl.hasPendingEntries() || tl.active)) {
              return { text: tl.active ? 'Skip / Next' : 'Next', yOff: 3, color: '#fff700', borderColor: '#ff9214', isDouble: true };
            }
            if (global.PolyerisState?.gameOver && !global.PolyerisTurnFX?.isBusy?.() && !global.PolyerisRenderer?.isRotating?.()) {
              return { lines: ['End', 'Match'], yOff: 3, borderColor: '#ff9214', isDouble: true };
            }
            if (global.PolyerisRecruitCanvas?.isOpen?.() || global.PolyerisState?.pendingPromotion) {
              return { text: 'Confirm', yOff: 3, borderColor: '#10f000', isDouble: false };
            }
            const ready = !!global.PolyerisRenderer?.hasStagedAction?.();
            return { lines: ['End', 'Turn'], yOff: 3, borderColor: ready ? '#ff9214' : '#10f000', isDouble: ready };
          }, () => self.handleSidebarConfirm())
        ];
      }

      this.leftButtons.forEach(b => eng.leftSidebar.addChild(b));
      this.rightButtons.forEach(b => eng.rightSidebar.addChild(b));
      this.leftList = new ListTrait({ slotHeight: h * k, spacing: cs.btnSpacing ?? 12, capacity: 6 });
      this.rightList = new ListTrait({ slotHeight: h * k, spacing: cs.btnSpacing ?? 12, capacity: 6 });
      eng.leftSidebar.addTrait(this.leftList);
      eng.rightSidebar.addTrait(this.rightList);
    }

    syncAll() {
      if (!this.engine) return;
      const st = global.PolyerisState, net = global.NetworkP2PManager, tl = global.NetTurnLog;
      const title = this.getCurrentPageTitle();
      const inRoom = !!global.RoomStatCanvas?.isOpen?.();
      const inStat = !!global.PolyerisEndMatch?.isStatOpen?.();
      const inPlayerList = !!global.PolyerisPlayerList?.isOpen?.();
      const inRoster = this.active && !inRoom && !inStat && !inPlayerList && title === 'Local Players' && !this._hubConfirmOpen && !this._textPopup;
      const wantMode = inRoom ? 'room' : ((inStat || inPlayerList) ? 'stat_canvas' : (this.active ? (inRoster ? 'local_players' : 'menu') : 'match'));

      if (this._sidebarMode !== wantMode) this._buildSidebars(wantMode);

      if (wantMode === 'stat_canvas') {
        const canScroll = inPlayerList
          ? ((global.PolyerisPlayerList?.listTrait?.getMaxScroll?.() || 0) > 0)
          : ((global.PolyerisEndMatch?.statListTrait?.getMaxScroll?.() || 0) > 0);
        if (this.leftButtons[0]) this.leftButtons[0].ghost = false;
        if (this.leftButtons[1]) this.leftButtons[1].ghost = !canScroll;
        if (this.leftButtons[2]) this.leftButtons[2].ghost = !canScroll;
        if (this.leftButtons[3]) this.leftButtons[3].ghost = true;
        if (this.leftButtons[4]) this.leftButtons[4].ghost = true;
        if (this.leftButtons[5]) this.leftButtons[5].ghost = true;
        if (this.rightButtons[5]) this.rightButtons[5].ghost = false;
        this.leftList?.layoutChildren?.();
        this.rightList?.layoutChildren?.();
        this.engine.root?.updateTransforms?.();
        return;
      }

      if (wantMode === 'room') {
        const rs = global.RoomStatCanvas?.getButtonStatesForSidebar?.();
        if (rs) {
          const editActive = !!(rs.rightBtns?.[0]?.active || rs.rightBtns?.[1]?.active || rs.rightBtns?.[2]?.active);
          rs.leftGhosts.forEach((g, i) => {
            const b = this.leftButtons[i];
            if (!b) return;
            b.ghost = !!g;
            if (i === 3 || i === 4) b.setHighlight?.(!g && editActive);
          });
          rs.rightBtns.forEach((rb, i) => { if (this.rightButtons[i]) this.rightButtons[i].ghost = !!rb.ghost; });
        }
        this.leftList?.layoutChildren?.();
        this.rightList?.layoutChildren?.();
        this.engine.root?.updateTransforms?.();
        return;
      }

      const promoOpen = !!(this._modalPopup && this._modalKind === 'promotion' && st?.pendingPromotion);
      const canCyclePromo = !!(promoOpen && (st.pendingPromotion.options?.length || 0) > 1);
      const hasModal = !!(this._hubConfirmOpen || this._confirmModal || this._textPopup);
      const arrowsActive = (inRoster || !this.active) && !promoOpen;
      if (this.leftButtons[0] && wantMode !== 'match') this.leftButtons[0].ghost = false;
      if (this.leftButtons[1]) this.leftButtons[1].ghost = hasModal || (!arrowsActive && !(this.listTrait?.getMaxScroll?.() > 0));
      if (this.leftButtons[2]) this.leftButtons[2].ghost = hasModal || (!arrowsActive && !(this.listTrait?.getMaxScroll?.() > 0));
      if (this.leftButtons[3]) this.leftButtons[3].ghost = hasModal || (promoOpen ? !canCyclePromo : (!inRoster && this.active));
      if (this.leftButtons[4]) this.leftButtons[4].ghost = hasModal || (promoOpen ? !canCyclePromo : (!inRoster && this.active));
      if (this.leftButtons[5]) this.leftButtons[5].ghost = inRoster || hasModal || promoOpen;

      if (wantMode === 'local_players' && st) {
        const ro = !!this.isMatchReadOnly?.();
        const slot = st.roster[this._rosterSelectedIdx];
        const isAct = !!slot?.active;
        const activeCount = st.getActiveRoster().length;
        const lrGhost = ro || !isAct || this._rosterPickedUp;
        const lrHighlight = !lrGhost && (this._rosterEditMode === 'shape' || this._rosterEditMode === 'color' || this._rosterEditMode === 'level');
        if (this.leftButtons[3]) { this.leftButtons[3].ghost = lrGhost; this.leftButtons[3].setHighlight?.(lrHighlight); }
        if (this.leftButtons[4]) { this.leftButtons[4].ghost = lrGhost; this.leftButtons[4].setHighlight?.(lrHighlight); }
        if (this.rightButtons[0]) this.rightButtons[0].ghost = ro || !isAct || this._rosterPickedUp;
        if (this.rightButtons[1]) this.rightButtons[1].ghost = ro || !isAct || this._rosterPickedUp;
        if (this.rightButtons[2]) this.rightButtons[2].ghost = ro || !isAct || this._rosterPickedUp;
        if (this.rightButtons[3]) this.rightButtons[3].ghost = ro || this._rosterPickedUp || (isAct && activeCount <= 2);
        if (this.rightButtons[4]) this.rightButtons[4].ghost = ro;
        if (this.rightButtons[5]) this.rightButtons[5].ghost = ro ? false : !!(st.hasRosterConflicts ? st.hasRosterConflicts() : st.hasDuplicateActiveColors());
      } else if (wantMode === 'match' && st) {
        const ren = global.PolyerisRenderer;
        const busy = !!(global.PolyerisTurnFX?.isBusy?.() || ren?.isRotating?.());
        const logActive = !!(tl && tl.gameId === 'polyeris' && tl.active);
        const hasLogNext = !!(tl && tl.gameId === 'polyeris' && (tl.hasPendingEntries() || logActive));
        const isSpec = !!(net?.isConnected?.() && !net.isLocalPlayersTurn?.());
        const curP = st.getCurrentPlayer();
        const isNpcTurn = !!(curP && curP.isNpc);
        const inFlipBook = !!ren?.isInFlipBook?.();
        const canAct = !isSpec && !isNpcTurn && !hasLogNext && !busy && !st.gameOver && !inFlipBook;
        const recruitOpen = !!global.PolyerisRecruitCanvas?.isOpen?.();
        const inPlace = !!(ren && ((ren.selectedKey && !ren.stagedMove) || (ren.isInRecruitPlacementMode?.() && !ren.stagedRecruit)));
        const hasStaged = !!ren?.hasStagedAction?.();

        let canSelectOrPlace = false;
        if (canAct && !recruitOpen && ren) {
          if (ren.stagedMove?.altStep1Key && ren.cursorKey === ren.stagedMove.toKey) {
            canSelectOrPlace = true;
          } else if (!hasStaged) {
            if (inPlace) {
              canSelectOrPlace = ren.isInRecruitPlacementMode?.()
                ? !!(ren.getActivePlacementTiles?.()?.includes(ren.cursorKey))
                : !!(ren.legalMoves?.some(m => m.toKey === ren.cursorKey));
            } else if (ren.cursorKey) {
              const c = st.getCell(ren.cursorKey);
              canSelectOrPlace = !!(c?.piece && !c.piece.tombStone && c.piece.owner === st.getCurrentSlot());
            }
          }
        }

        const hasCancel = !!(
          this._hubConfirmOpen || this._textPopup || this._modalPopup ||
          global.RoomStatCanvas?.isTextPopupOpen?.() || recruitOpen ||
          ren?.stagedMove || ren?.stagedRecruit || ren?.selectedKey ||
          st.pendingRecruit || st.pendingPromotion || st.pendingEmergencyRescue
        );
        const em = global.PolyerisEndMatch;
        const isPopupOpen = !!em?.isPopupOpen?.();
        const isEnding = !!(em?.isEndingMatch || ren?.matchEndAnim);
        const canEnterFlipBook = !!(st.gameStarted && !busy && !isEnding && !isPopupOpen && !logActive && !promoOpen && !recruitOpen && !hasCancel && st.hasFlipBookHistory?.());
        const canEndMatch = !hasLogNext && !busy && !isEnding && !inFlipBook && !!(st.gameStarted && st.gameOver && !ren?.matchStartAnim);

        if (this.leftButtons[0]) {
          if (isPopupOpen) this.leftButtons[0].ghost = false;
          else if (logActive || busy || isEnding) this.leftButtons[0].ghost = true;
          else if (inFlipBook) this.leftButtons[0].ghost = !ren.canStepFlipBookBackward?.();
          else if (hasCancel) this.leftButtons[0].ghost = false;
          else this.leftButtons[0].ghost = !canEnterFlipBook;
        }
        if (this.leftButtons[5]) this.leftButtons[5].ghost = this.active || promoOpen || isPopupOpen || isEnding;

        const canRec = !!(canAct && !promoOpen && !recruitOpen && !hasStaged && !st.pendingEmergencyRescue);
        const canTarget = !!(st.gameStarted && !st.gameOver && !promoOpen && !recruitOpen && !busy && !inFlipBook);
        const canEnd = !!(canAct && (promoOpen || recruitOpen || hasStaged));
        const isCaptureFx = !!global.PolyerisTurnFX?.isCaptureFunnelActive?.();
        const isRotating = !!ren?.isRotating?.();
        const canFlipBack = !!(inFlipBook && ren?.canStepFlipBookBackward?.());

        if (this.rightButtons[0]) this.rightButtons[0].ghost = false;
        if (this.rightButtons[1]) {
          this.rightButtons[1].inert = busy;
          this.rightButtons[1].ghost = inFlipBook ? false : (!st.gameStarted || promoOpen || (busy && !isCaptureFx && !isRotating));
        }
        if (this.rightButtons[2]) this.rightButtons[2].ghost = inFlipBook ? !canFlipBack : !canRec;
        if (this.rightButtons[3]) this.rightButtons[3].ghost = inFlipBook ? false : !canTarget;
        if (this.rightButtons[4]) this.rightButtons[4].ghost = inFlipBook ? false : (promoOpen ? true : !canSelectOrPlace);
        if (this.rightButtons[5]) this.rightButtons[5].ghost = (hasLogNext || inFlipBook || canEndMatch) ? false : !canEnd;
      }

      const canPopPromo = !(net?.isConnected?.() && !net.isLocalPlayersTurn?.()) &&
                          !(tl && tl.gameId === 'polyeris' && (tl.hasPendingEntries() || tl.active)) &&
                          !global.PolyerisTurnFX?.isBusy?.() &&
                          !global.PolyerisRenderer?.isRotating?.() &&
                          !global.PolyerisRecruitCanvas?.isOpen?.();
      if (!this.active && st?.pendingPromotion && !this._modalPopup && canPopPromo) {
        const cur = st.getCurrentPlayer();
        if (cur && !cur.isNpc) this.openPromotionChooser?.();
      }

      this.leftList?.layoutChildren?.();
      this.rightList?.layoutChildren?.();
      this.engine.root?.updateTransforms?.();
    }
  }

  // Attach shared Hub Menu Shell Stem Cell
  global.UIMenuShell.attachTo(PolyerisMenuAndHUDClass.prototype, {
    idPrefix: 'polyeris',
    modalFlag: 'isPolyerisModal',
    defaultOrigin: 'pl-ret',
    rightFontSize: 30,
    beforeOpen(host, mode) {
      if (mode === 'pause' && global.PolyerisRenderer?.isInFlipBook?.()) {
        global.PolyerisRenderer.exitFlipBook(true);
      }
      host._closeModalPopup?.();
      global.PolyerisPlayerList?.close?.({ immediate: true, silent: true, skipOnClose: true });
      if (mode === 'setup') host._rosterPickedUp = false;
    },
    beforeClose(host) {
      host._rosterPickedUp = false;
    },
    onPopColumn(host, closing, opts) {
      if (closing?.title === 'Local Players') {
        host._rosterPickedUp = false;
        if (!opts.confirmed && host._rosterBackup && global.PolyerisState) {
          global.PolyerisState.roster = JSON.parse(JSON.stringify(host._rosterBackup));
        }
        host._rosterBackup = null;
      }
      if (closing?.title === 'Preset Settings') {
        if (!opts.confirmed && host.activePresetDraft && global.PolyerisState) {
          const prevId = host.activePresetDraft.previousActivePresetId;
          const prevIdx = host.activePresetDraft.previousActiveIndex;
          const prevPreset = (prevId && global.PolyerisState.presets.find(x => x.id === prevId))
            || global.PolyerisState.presets[prevIdx]
            || global.PolyerisState.presets[0];
          if (prevPreset) global.PolyerisState.applyPresetToState(prevPreset);
        }
        host.activePresetDraft = null;
      }
    }
  });

  const instance = new PolyerisMenuAndHUDClass();
  global.PolyerisMenuAndHUDClass = PolyerisMenuAndHUDClass;
  global.PolyerisMenuAndHUD = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Menu_And_HUD', instance);
})(typeof window !== 'undefined' ? window : this);
