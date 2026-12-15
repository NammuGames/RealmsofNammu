/**
 * @fileoverview Nyx_Nox_Nott/cells/Nyx_Menu_And_HUD.js - Nyx Menu Shell, Sidebars, Hotkeys & Player List
 * @description Wires Nyx's Menu Shell onto Hub UIMenuShell + UIPodFactory + UIModalKit, owns Nyx-specific
 * Left/Right Sidebars (Local Players, Room, Match HUD, Flip Book, Visual Aids), hotkeys, and the
 * epigenetic NyxPlayerList overlay controller.
 */

(function(global) {
  'use strict';

  const DEFAULT_BTN_Y = { turn: 3, cap: 3, capreq: 9, align: 9, place: 3, end: 0 };
  const DEFAULT_BTN_SP = { capreq: 42, align: 42 };
  const COMP_SIZE = 20;
  const COMP_X = 46;

  function makeNyxSidebarBtn(opts) {
    return global.UIPodFactory.makeSidebarBtn(Object.assign({}, opts, {
      tagFlag: 'isNyxNode',
      defaultYMap: DEFAULT_BTN_Y,
      defaultSpMap: DEFAULT_BTN_SP,
      renderExtra(ctx, info, { sy, sp, cs }) {
        if (info.polyColor && global.PolyhedronRenderer) {
          const t = cs.time || 0;
          const row2Y = sy + sp;
          global.PolyhedronRenderer.drawComponent(ctx, -COMP_X, row2Y, COMP_SIZE, info.polyColor, t, false, false, 1.0, 0.15, 0.25);
          global.PolyhedronRenderer.drawComponent(ctx,  COMP_X, row2Y, COMP_SIZE, info.polyColor, t, false, false, 1.0, 0.65, 0.75);
        }
      }
    }));
  }

  class NyxMenuAndHUDClass {
    constructor() {
      this._initShellState();
      this._localPlayersSelectedIdx = 0;
      this._rosterEditMode = 'color'; // 'color' | 'level'
      this._rosterPickedUp = false;
      this._capCycleIdx = 0;
    }

    mount(engine) {
      if (!engine || !global.HexNode || !global.HexTraits) return;
      if (this.engine) this.unmount();
      this.engine = engine;
      this._stashExistingSidebars();
      this._ensureContainerNode();
      engine.setTopPod?.(null);
      engine.setBottomPod?.(null);
      this._bindHotkeys();
      global.MemoryCardManager?._applyNyxPresets?.();
      this.restoreSelectedMatchFromCache?.();
      this.syncAll();
    }

    unmount() {
      this.closeSetupMenu();
      this._unbindHotkeys();
      if (this.engine) this._restoreExistingSidebars();
      this.containerNode = this.leftList = this.rightList = this._sidebarMode = this.engine = null;
      this.leftButtons = [];
      this.rightButtons = [];
    }

    handleNavArrow(dir) {
      if (global.RoomStatCanvas?.isOpen?.()) { global.RoomStatCanvas.onArrow?.(dir); return; }
      if (global.NyxEndMatch?.isStatOpen?.()) { global.NyxEndMatch.handleStatArrow?.(dir); return; }
      if (global.NyxPlayerList?.isOpen?.()) { global.NyxPlayerList.handleArrow?.(dir); return; }
      if (global.NyxEndMatch?.isPopupOpen?.() || global.NyxEndMatch?.isEndingMatch) return;
      if (this.active && !this._hubConfirmOpen && !this._textPopup && this.getCurrentPageTitle() === 'Local Players') {
        this.onLocalPlayerArrow?.(dir);
        return;
      }
      if (this.active && !this._hubConfirmOpen && !this._textPopup && this.listTrait) {
        if (dir === 'up') this.listTrait.scrollBy(166, false);
        else if (dir === 'down') this.listTrait.scrollBy(-166, false);
        return;
      }
      if (!this.active) global.NyxRenderer?.moveCursor?.(dir);
    }

    handleSidebarReturn() {
      if (this._textPopup) { this.cancelTextPopup?.(); return; }
      if (this._hubConfirmOpen) { this.closeReturnToHubPopup?.(); return; }
      if (this._confirmModal) { this.closeConfirmModal?.(); return; }
      if (global.RoomStatCanvas?.isOpen?.()) { global.RoomStatCanvas.onReturnPressed?.(); return; }
      if (global.NyxEndMatch?.isStatOpen?.()) { global.NyxEndMatch.exitStatToGameMenu?.(); return; }
      if (global.NyxPlayerList?.isOpen?.()) { global.NyxPlayerList.close?.(); return; }
      if (global.NyxEndMatch?.isPopupOpen?.()) { global.NyxEndMatch.closeVictoryPopup?.(); return; }
      if (global.NyxEndMatch?.isEndingMatch) return;
      if (!this.active) {
        if (global.NyxRenderer?.isInFlipBook?.()) {
          global.NyxRenderer.stepFlipBookBackward();
          return;
        }
        if (global.NyxRenderer?.cancelStagedPlacement?.()) return;
        this.handleUndo();
        return;
      }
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
    }

    handleSidebarConfirm() {
      if (this._textPopup) { this.confirmTextPopup?.(); return; }
      if (this._hubConfirmOpen) { global.HubGameLoader?.unloadCurrentGame?.(); return; }
      if (this._confirmModal) { this.confirmConfirmModal?.(); return; }
      if (global.RoomStatCanvas?.isOpen?.()) { global.RoomStatCanvas.onConfirmPressed?.(); return; }
      if (global.NyxEndMatch?.isStatOpen?.()) { global.NyxEndMatch.exitStatToGameMenu?.(); return; }
      if (global.NyxPlayerList?.isOpen?.()) { global.NyxPlayerList.close?.(); return; }
      if (global.NyxEndMatch?.isEndingMatch) return;
      if (!this.active) {
        if (global.NetTurnLog?.hasPendingEntries?.() || global.NetTurnLog?.active) {
          global.NetTurnLog.advanceOrSkip();
          return;
        }
        if (global.NyxRenderer?.isInFlipBook?.()) {
          global.NyxRenderer.stepFlipBookForward();
          return;
        }
        if (global.NyxState?.gameOver && !global.NyxTurnFX?.isBusy?.()) {
          global.NyxEndMatch?.triggerEndMatch?.();
          return;
        }
        global.NyxRenderer?.commitEndTurn?.();
        return;
      }
      if (this.mode === 'pause') {
        if (this.history.length > 1) this.popColumn();
        else this.closeSetupMenu();
        return;
      }
      const title = this.getCurrentPageTitle();
      if (title === 'Local Players') {
        if (!this.isMatchReadOnly?.() && global.NyxState?.hasDuplicateActiveColors?.()) {
          global.AudioSynth?.playCancel?.();
          return;
        }
        this._rosterPickedUp = false;
        this._rosterBackup = null;
        this.popColumn({ confirmed: true });
        return;
      }
      if (title === 'Matches') {
        this.commitPendingDeletions?.();
        this.popColumn({ confirmed: true });
        return;
      }
      if (title === 'Preset Settings' && this.activePresetDraft) {
        this.confirmPresetSettingsDraft?.();
        return;
      }
      if (this.history.length > 1) { this.popColumn(); return; }
      this.startNewMatch();
    }

    _rebuildSidebarsForMode(mode) {
      const eng = this.engine; if (!eng) return;
      const cs = global.COSMOS_STATE || {};
      const w = cs.btnW1 || 124, h = cs.btnHeight || 124, w2 = Math.max(w, cs.btnW2 || 200);
      const apex = Math.max(0, (w2 - w) * 0.5);
      const k = Math.max(0.25, Math.min(2.0, Number(cs.sidebarBtnScale ?? 1.09) || 1.09));
      const { ListTrait } = global.HexTraits;
      this._sidebarMode = mode;
      eng.leftSidebar.children = []; eng.rightSidebar.children = [];
      this.leftButtons = []; this.rightButtons = [];
      const mk = (id, hk, right, getLabel, onClick, inert = false, dir = null) =>
        makeNyxSidebarBtn({ id, w, h, apex, scale: k, hotkey: hk, inert, dir, isRight: !!right, getLabel, onClick });
      const mkGhost = (id) => makeNyxSidebarBtn({ id, w, h, apex, scale: k, ghost: true });

      // LEFT SIDEBAR — Standard Layout (Return, Up, Down, Left, Right, Menu/Leave)
      this.leftButtons = [
        mk('nyx-l-ret',   'ESC', false, () => ({ text: (this._hubConfirmOpen || this._confirmModal || this._textPopup || global.RoomStatCanvas?.isTextPopupOpen?.()) ? 'Cancel' : 'Return' }), () => this.handleSidebarReturn()),
        mk('nyx-l-up',    'W',   false, () => ({ text: '▲', size: 42 }), () => this.handleNavArrow('up'),    false, 'up'),
        mk('nyx-l-down',  'S',   false, () => ({ text: '▼', size: 42 }), () => this.handleNavArrow('down'),  false, 'down'),
        mk('nyx-l-left',  'A',   false, () => ({ text: '◄', size: 42 }), () => this.handleNavArrow('left'),  false, 'left'),
        mk('nyx-l-right', 'D',   false, () => ({ text: '►', size: 42 }), () => this.handleNavArrow('right'), false, 'right'),
        mk('nyx-l-menu',  'M',   false, () => ({
          text: mode === 'room' ? 'Leave' : 'Menu',
          borderColor: mode === 'room' ? '#ff3333' : '#10f000'
        }), () => this.handleSidebarMenu())
      ];

      if (mode === 'room') {
        const rb = (i, id, hk) => mk(id, hk, true, () => {
          const info = global.RoomStatCanvas?.getButtonStatesForSidebar?.().rightBtns?.[i] || { text: '' };
          return {
            text: info.ghost && i < 5 ? '' : info.text,
            size: (i === 3 || i === 5) ? 26 : 32,
            borderColor: info.active ? '#ff9214' : '#10f000',
            isDouble: !!info.active
          };
        }, () => {
          if (i === 5) global.RoomStatCanvas?.onConfirmPressed?.();
          else global.RoomStatCanvas?.onRightButton?.(i);
        });
        this.rightButtons = [
          rb(0, 'nyx-rm-0', ''), rb(1, 'nyx-rm-1', ''), rb(2, 'nyx-rm-2', ''),
          rb(3, 'nyx-rm-3', ''), rb(4, 'nyx-rm-4', ''), rb(5, 'nyx-rm-5', 'ENT')
        ];
      } else if (mode === 'local_players') {
        this.rightButtons = [
          mkGhost('nyx-rp-g0'),
          mk('nyx-rp-color', '', true, () => ({ text: 'Color', borderColor: this._rosterEditMode === 'color' ? '#ff9214' : '#10f000', isDouble: this._rosterEditMode === 'color' }), () => this.onLocalPlayerButton?.('color')),
          mk('nyx-rp-level', '', true, () => ({ text: 'Level', borderColor: this._rosterEditMode === 'level' ? '#ff9214' : '#10f000', isDouble: this._rosterEditMode === 'level' }), () => this.onLocalPlayerButton?.('level')),
          mk('nyx-rp-act',   '', true, () => {
            const slot = global.NyxState?.roster?.[this._localPlayersSelectedIdx];
            return { text: slot?.active ? 'Remove' : 'Activate', size: 26 };
          }, () => this.onLocalPlayerButton?.('toggle_active')),
          mk('nyx-rp-sel',   '', true, () => ({
            text: this._rosterPickedUp ? 'Place' : 'Select',
            borderColor: this._rosterPickedUp ? '#ff9214' : '#10f000',
            isDouble: this._rosterPickedUp
          }), () => this.onLocalPlayerButton?.('select_place')),
          mk('nyx-rp-ok', 'ENT', true, () => ({ text: 'Confirm', size: 28 }), () => this.handleSidebarConfirm())
        ];
      } else if (mode === 'menu' || mode === 'stat_canvas') {
        this.rightButtons = [
          mkGhost('nyx-rg-0'), mkGhost('nyx-rg-1'), mkGhost('nyx-rg-2'), mkGhost('nyx-rg-3'), mkGhost('nyx-rg-4'),
          mk('nyx-r-ok', 'ENT', true, () => ({ text: 'Confirm', size: 28 }), () => this.handleSidebarConfirm())
        ];
      } else {
        this.rightButtons = [
          mk('nyx-r-turn', '', true, () => {
            const p = global.NyxState?.getActivePlayer?.();
            return { tuneKey: 'turn', lines: ['Turn', `P${p?.id || 1}`], polyColor: p?.color || 'blue' };
          }, () => {
            if (global.NyxState?.matchStarted) global.NyxPlayerList?.toggle?.({ originNode: 'nyx-r-turn' });
          }),
          mk('nyx-r-cap', '', true, () => {
            const ps = global.NyxState?.players || [];
            const idx = ps.length ? (this._capCycleIdx % ps.length) : 0;
            const p = ps[idx] || { id: 1, captures: 0, color: 'blue' };
            return { tuneKey: 'cap', lines: [`P${p.id} Cap:`, String(p.captures || 0)], polyColor: p.color || 'blue' };
          }, () => {
            const len = global.NyxState?.players?.length || 1;
            this._capCycleIdx = (this._capCycleIdx + 1) % Math.max(1, len);
          }),
          mk('nyx-r-capreq', '', true, () => {
            if (global.NyxRenderer?.isInFlipBook?.()) return { text: 'Back 6', size: 28, borderColor: '#10f000', isDouble: false };
            const st = global.NyxState;
            const req = st?.effectiveCaptureTarget || st?.getEffectiveCaptureTarget?.() || 5;
            const aidsOn = st?.visualAids !== false;
            const aid = aidsOn ? global.NyxRenderer?.visualAidMode : null;
            const isCap = aid === 'capture_rook' || aid === 'capture_lance';
            return { tuneKey: 'capreq', lines: ['Capture', String(req)], borderColor: isCap ? '#ff9214' : '#10f000', isDouble: isCap };
          }, () => {
            if (global.NyxRenderer?.isInFlipBook?.()) { global.NyxRenderer.stepFlipBookBackwardBy(6); return; }
            global.NyxRenderer?.cycleVisualAid?.('capture');
          }),
          mk('nyx-r-align', '', true, () => {
            if (global.NyxRenderer?.isInFlipBook?.()) return { text: 'Skip 6', size: 28, borderColor: '#10f000', isDouble: false };
            const st = global.NyxState;
            const aidsOn = st?.visualAids !== false;
            const aid = aidsOn ? global.NyxRenderer?.visualAidMode : null;
            const isAlign = aid === 'align_rook' || aid === 'align_lance';
            return { tuneKey: 'align', lines: ['Align', String(st?.winLength || 5)], borderColor: isAlign ? '#ff9214' : '#10f000', isDouble: isAlign };
          }, () => {
            if (global.NyxRenderer?.isInFlipBook?.()) { global.NyxRenderer.stepFlipBookForwardBy(6); return; }
            global.NyxRenderer?.cycleVisualAid?.('align');
          }),
          mk('nyx-r-place', 'SPC', true, () => {
            if (global.NyxRenderer?.isInFlipBook?.()) {
              const atStart = !global.NyxRenderer.canStepFlipBookBackward?.();
              return { tuneKey: 'place', text: atStart ? 'End' : 'Start', borderColor: atStart ? '#ff9214' : '#10f000', isDouble: atStart };
            }
            return { tuneKey: 'place', text: 'Place' };
          }, () => {
            if (global.NyxRenderer?.isInFlipBook?.()) { global.NyxRenderer.jumpFlipBookStartOrEnd?.(); return; }
            global.NyxRenderer?.confirmPlacementCursor?.();
          }),
          mk('nyx-r-end', 'ENT', true, () => {
            const log = global.NetTurnLog;
            if (log?.hasPendingEntries?.() || log?.active) return { tuneKey: 'end', text: 'Next', borderColor: '#ff9214', isDouble: true };
            if (global.NyxRenderer?.isInFlipBook?.()) return { tuneKey: 'end', text: 'Next', borderColor: '#ff9214', isDouble: true };
            if (global.NyxState?.gameOver && !global.NyxTurnFX?.isBusy?.()) return { tuneKey: 'end', lines: ['End', 'Match'], isDouble: true };
            const ready = !!global.NyxRenderer?.stagedPlacement;
            return { tuneKey: 'end', lines: ['End', 'Turn'], isDouble: ready };
          }, () => this.handleSidebarConfirm())
        ];
      }
      this.leftButtons.forEach(b => eng.leftSidebar.addChild(b));
      this.rightButtons.forEach(b => eng.rightSidebar.addChild(b));
      this.leftList = new ListTrait({ slotHeight: h * k, spacing: cs.btnSpacing ?? 12, capacity: 6 });
      this.rightList = new ListTrait({ slotHeight: h * k, spacing: cs.btnSpacing ?? 12, capacity: 6 });
      eng.leftSidebar.addTrait(this.leftList);
      eng.rightSidebar.addTrait(this.rightList);
    }

    renderRootColumn() { this.renderColumn('Game Menu', [{ type: 'base', id: 'begin-match', title: 'Begin Match', color: '#10f000', onClick: () => this.startNewMatch() }]); }
    buildPauseScene() { this.renderColumn('Game Paused', [{ type: 'base', id: 'pause-resume', title: '▶ Resume Game', color: '#00ff88', isDoubleBorder: true, onClick: () => this.closeSetupMenu() }, { type: 'base', id: 'pause-leave', title: 'Leave Match', color: '#ff9214', onClick: () => { global.NyxState?.clearToMenu?.(); this.openSetupMenu(); } }]); }
    startNewMatch() { if (typeof this.launchMatch === 'function') return this.launchMatch(); global.NyxNPC?.cancelScheduledTurn?.(); global.NyxState?.initMatch?.(); this.closeSetupMenu(); global.NyxRenderer?.startMatch?.(global.NyxState?.boardRadius || 6); this.syncAll(); }

    handleUndo() {
      if (!global.NyxRenderer?.stepFlipBookBackward?.()) {
        global.AudioSynth?.playCancel?.();
      }
    }

    syncAll() {
      if (!this.engine) return;
      const inRoom = !!global.RoomStatCanvas?.isOpen?.();
      const inStat = !!global.NyxEndMatch?.isStatOpen?.();
      const inPlayerList = !!global.NyxPlayerList?.isOpen?.();
      const wantMode = inRoom ? 'room' : ((inStat || inPlayerList) ? 'stat_canvas' : (this.active ? (this.getCurrentPageTitle() === 'Local Players' && !this._hubConfirmOpen && !this._textPopup ? 'local_players' : 'menu') : 'match'));
      if (this._sidebarMode !== wantMode) this._rebuildSidebarsForMode(wantMode);
      const nyx = global.NyxState;

      if (wantMode === 'room') {
        const st = global.RoomStatCanvas?.getButtonStatesForSidebar?.();
        if (st) {
          const editActive = !!(st.rightBtns?.[0]?.active || st.rightBtns?.[1]?.active || st.rightBtns?.[2]?.active);
          st.leftGhosts.forEach((g, i) => {
            const b = this.leftButtons[i];
            if (!b) return;
            b.ghost = !!g;
            if (i === 3 || i === 4) b.setHighlight?.(!g && editActive);
          });
          st.rightBtns.forEach((rb, i) => { if (this.rightButtons[i]) this.rightButtons[i].ghost = !!rb.ghost; });
        }
      } else if (wantMode === 'stat_canvas') {
        const canScroll = inPlayerList
          ? ((global.NyxPlayerList?.listTrait?.getMaxScroll?.() || 0) > 0)
          : ((global.NyxEndMatch?.statListTrait?.getMaxScroll?.() || 0) > 0);
        if (this.leftButtons[0]) this.leftButtons[0].ghost = false;
        if (this.leftButtons[1]) this.leftButtons[1].ghost = !canScroll;
        if (this.leftButtons[2]) this.leftButtons[2].ghost = !canScroll;
        if (this.leftButtons[3]) this.leftButtons[3].ghost = true;
        if (this.leftButtons[4]) this.leftButtons[4].ghost = true;
        if (this.leftButtons[5]) this.leftButtons[5].ghost = true;
        if (this.rightButtons[5]) this.rightButtons[5].ghost = false;
      } else if (wantMode === 'local_players' && nyx) {
        const ro = !!this.isMatchReadOnly?.();
        const slot = nyx.roster[this._localPlayersSelectedIdx];
        const isAct = !!slot?.active;
        const activeCount = nyx.getActiveRoster().length;
        if (this.leftButtons[0]) this.leftButtons[0].ghost = false;
        if (this.leftButtons[1]) this.leftButtons[1].ghost = false;
        if (this.leftButtons[2]) this.leftButtons[2].ghost = false;
        const lrGhost = ro || !isAct || this._rosterPickedUp;
        const lrHighlight = !lrGhost && (this._rosterEditMode === 'color' || this._rosterEditMode === 'level');
        if (this.leftButtons[3]) { this.leftButtons[3].ghost = lrGhost; this.leftButtons[3].setHighlight?.(lrHighlight); }
        if (this.leftButtons[4]) { this.leftButtons[4].ghost = lrGhost; this.leftButtons[4].setHighlight?.(lrHighlight); }
        if (this.leftButtons[5]) this.leftButtons[5].ghost = true;
        if (this.rightButtons[1]) this.rightButtons[1].ghost = ro || !isAct || this._rosterPickedUp;
        if (this.rightButtons[2]) this.rightButtons[2].ghost = ro || !isAct || this._rosterPickedUp;
        if (this.rightButtons[3]) this.rightButtons[3].ghost = ro || this._rosterPickedUp || (isAct && activeCount <= 2);
        if (this.rightButtons[4]) this.rightButtons[4].ghost = ro || (!isAct && !this._rosterPickedUp);
        if (this.rightButtons[5]) this.rightButtons[5].ghost = ro ? false : !!nyx.hasDuplicateActiveColors();
      } else if (wantMode === 'menu') {
        const hasMod = !!(this._hubConfirmOpen || this._confirmModal || this._textPopup);
        const canScroll = !hasMod && (this.listTrait?.getMaxScroll?.() > 0);
        if (this.leftButtons[0]) this.leftButtons[0].ghost = false;
        if (this.leftButtons[1]) this.leftButtons[1].ghost = !canScroll;
        if (this.leftButtons[2]) this.leftButtons[2].ghost = !canScroll;
        if (this.leftButtons[3]) this.leftButtons[3].ghost = true;
        if (this.leftButtons[4]) this.leftButtons[4].ghost = true;
        if (this.leftButtons[5]) this.leftButtons[5].ghost = hasMod;
      } else if (wantMode === 'match') {
        const ren = global.NyxRenderer, rules = global.NyxRules, fx = global.NyxBoardFX, em = global.NyxEndMatch;
        const net = global.NetworkP2PManager, log = global.NetTurnLog;
        const hasLogNext = !!(log?.hasPendingEntries?.() || log?.active);
        const fxBusy = !!global.NyxTurnFX?.isBusy?.();
        const isPopupOpen = !!em?.isPopupOpen?.();
        const isEnding = !!(em?.isEndingMatch || fx?.matchEndAnim);
        const isSpec = !!(net?.isConnected?.() && !net.isLocalPlayersTurn?.());
        const active = nyx?.getActivePlayer?.();
        const hasStaged = !!ren?.stagedPlacement;
        const inFlipBook = !!ren?.isInFlipBook?.();
        if (inFlipBook && hasLogNext) { ren.exitFlipBook(true); return; }
        const isHuman = !inFlipBook && !hasLogNext && !fxBusy && !isEnding && !isPopupOpen && !isSpec && !!(nyx?.matchStarted && !nyx?.gameOver && active?.type === 'human' && !fx?.matchStartAnim);
        const canMove = isHuman && !hasStaged;
        const cur = ren?.placementCursor || { q: 0, r: 0 };
        const canPlace = canMove && !!(rules?.canPlaceAt?.(nyx, cur.q, cur.r, active));
        const canEndMatch = !inFlipBook && !hasLogNext && !fxBusy && !isEnding && !!(nyx?.matchStarted && nyx?.gameOver && !fx?.matchStartAnim);
        const canEnd = hasLogNext || canEndMatch || (isHuman && hasStaged);

        const canInspectOffTurn = !inFlipBook && !!ren?.canInspectOffTurn?.();
        const canMoveCursor = canMove || canInspectOffTurn;
        const canEnterFlipBook = !hasLogNext && !fxBusy && !isEnding && !isPopupOpen && !hasStaged && !fx?.matchStartAnim && !!nyx?.matchStarted && !!nyx?.hasFlipBookHistory?.() && (isHuman || !!nyx?.gameOver);
        if (this.leftButtons[0]) {
          if (isPopupOpen) this.leftButtons[0].ghost = false;
          else if (hasLogNext || fxBusy || isEnding) this.leftButtons[0].ghost = true;
          else if (inFlipBook) this.leftButtons[0].ghost = !ren.canStepFlipBookBackward?.();
          else if (hasStaged) this.leftButtons[0].ghost = false;
          else this.leftButtons[0].ghost = !canEnterFlipBook;
        }
        for (let i = 1; i <= 4; i++) if (this.leftButtons[i]) this.leftButtons[i].ghost = inFlipBook ? true : !canMoveCursor;
        if (this.leftButtons[5]) this.leftButtons[5].ghost = isPopupOpen || isEnding;

        const aidsOn = nyx?.visualAids !== false;
        if (ren?.visualAidMode && (!aidsOn || (nyx?.diagonals === false && ren.visualAidMode.endsWith('_lance')))) {
          ren.visualAidMode = null;
        }
        const canUseAids = isHuman || canInspectOffTurn;
        const canFlipBack = !!(inFlipBook && ren?.canStepFlipBookBackward?.());
        if (this.rightButtons[0]) { this.rightButtons[0].inert = inFlipBook; this.rightButtons[0].ghost = inFlipBook ? false : (isPopupOpen || isEnding || !nyx?.matchStarted); }
        if (this.rightButtons[1]) this.rightButtons[1].ghost = isPopupOpen || isEnding || !nyx?.matchStarted;
        if (this.rightButtons[2]) { this.rightButtons[2].inert = inFlipBook ? false : !aidsOn; this.rightButtons[2].ghost = inFlipBook ? !canFlipBack : (aidsOn ? !canUseAids : false); }
        if (this.rightButtons[3]) { this.rightButtons[3].inert = inFlipBook ? false : !aidsOn; this.rightButtons[3].ghost = inFlipBook ? false : (aidsOn ? !canUseAids : false); }
        if (this.rightButtons[4]) this.rightButtons[4].ghost = inFlipBook ? false : !canPlace;
        if (this.rightButtons[5]) this.rightButtons[5].ghost = inFlipBook ? false : !canEnd;
      }
      this.leftList?.layoutChildren?.();
      this.rightList?.layoutChildren?.();
    }

    _bindHotkeys() {
      this._unbindHotkeys();
      const dirs = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right' };
      this._keyHandler = (e) => {
        if (!this.engine) return;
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
        if (k === 'escape') { e.preventDefault(); this.handleSidebarReturn(); return; }
        if (k === 'enter') { e.preventDefault(); this.handleSidebarConfirm(); return; }
        if (global.RoomStatCanvas?.isOpen?.()) { if (dirs[k]) { e.preventDefault(); this.handleNavArrow(dirs[k]); } return; }
        if (k === 'm') { this.handleSidebarMenu(); return; }
        if (dirs[k]) { e.preventDefault(); this.handleNavArrow(dirs[k]); return; }
        if (this.active) return;
        if (k === 'i' || k === 'o' || k === 'p') {
          if (global.NyxEndMatch?.isStatOpen?.() || global.NyxEndMatch?.isPopupOpen?.() || !global.NyxState?.matchStarted) return;
          e.preventDefault();
          const ren = global.NyxRenderer;
          if (!ren) return;
          if (k === 'p') ren.resetCamera?.();
          else {
            const curZoom = global.COSMOS_STATE?.targetZoom ?? ren.targetZoom ?? 1.0;
            ren.setZoom?.(k === 'i' ? curZoom * 1.15 : curZoom / 1.15, 0, 0);
          }
          global.AudioSynth?.playClick?.();
          return;
        }
        if (k === 'z') { e.preventDefault(); this.handleSidebarReturn(); }
        else if (k === ' ') {
          e.preventDefault();
          if (global.NyxRenderer?.isInFlipBook?.()) global.NyxRenderer.jumpFlipBookStartOrEnd?.();
          else global.NyxRenderer?.confirmPlacementCursor?.();
        }
      };
      global.addEventListener('keydown', this._keyHandler);
    }

    _unbindHotkeys() {
      if (this._keyHandler) { global.removeEventListener('keydown', this._keyHandler); this._keyHandler = null; }
    }
  }

  // Attach shared Hub Menu Shell Stem Cell
  global.UIMenuShell.attachTo(NyxMenuAndHUDClass.prototype, {
    idPrefix: 'nyx',
    modalFlag: 'isNyxModal',
    defaultOrigin: 'nyx-l-ret',
    rightFontSize: 32,
    beforeOpen() {
      if (global.NyxRenderer?.isInFlipBook?.()) global.NyxRenderer.exitFlipBook(true);
      global.NyxPlayerList?.close?.({ immediate: true, silent: true, skipOnClose: true });
    },
    onPopColumn(host, closing, opts) {
      if (closing?.title === 'Preset Settings') {
        if (!opts.confirmed && host.activePresetDraft && global.NyxState) {
          const prevIdx = host.activePresetDraft.previousActiveIndex;
          if (typeof prevIdx === 'number' && prevIdx >= 0 && prevIdx < global.NyxState.presets.length) {
            global.NyxState.activePresetIndex = prevIdx;
            global.NyxState.applyPresetToState(global.NyxState.presets[prevIdx]);
          }
        }
        host.activePresetDraft = null;
      }
      if (closing?.title === 'Local Players') {
        host._rosterPickedUp = false;
        if (!opts.confirmed && host._rosterBackup && global.NyxState) {
          global.NyxState.roster = JSON.parse(JSON.stringify(host._rosterBackup));
          global.NyxState.syncConfigFromRoster();
        }
        host._rosterBackup = null;
      }
      host._matchCopyMode = false;
      host._matchDeleteMode = false;
    }
  });

  // Epigenetic Nyx Player List & Pass-Host Picker (driven by Hub UIModalKit)
  const playerList = global.UIModalKit.createPlayerListController({
    idPrefix: 'nyx',
    defaultOrigin: 'nyx-r-turn',
    isMatchReady: () => !!global.NyxState?.matchStarted,
    getPlayers: () => (Array.isArray(global.NyxState?.players) ? global.NyxState.players : []),
    isActiveTurn: (_p, idx) => !!(global.NyxState && !global.NyxState.gameOver && global.NyxState.activePlayerIndex === idx),
    getPlayerLabel(player) {
      if (!player) return 'P1: Player';
      const id = player.id || 1;
      const raw = String(player.customName || '').trim().slice(0, 12);
      if (raw) return `P${id}: ${raw}`;
      if (typeof player.name === 'string' && /^P\d+:\s+/.test(player.name)) return player.name;
      return `P${id}: Player`;
    },
    getCardStyle(player) {
      const spellHex = global.NyxTurnFX?.getSpellColor?.(player.color)?.hex || player.hex || '#3d6eff';
      return { leftBorder: spellHex, rightBorder: '#3d6eff', maxLeftW: 300 };
    },
    renderLeftFlanks(ctx, player, _idx, a) {
      if (player.color && global.PolyhedronRenderer) {
        const t = global.COSMOS_STATE?.time || 0;
        global.PolyhedronRenderer.drawComponent(ctx, -185, 0, 24, player.color, t, false, false, a, 0.15, 0.25);
        global.PolyhedronRenderer.drawComponent(ctx,  185, 0, 24, player.color, t, false, false, a, 0.65, 0.75);
      }
    },
    getRightTag(player) {
      const st = global.NyxState;
      if (st?.gameOver && st.winner?.reason === 'line' && st.winner?.playerId === player.id) return 'Align';
      return String(player.captures || 0);
    },
    onSyncHUD: () => global.NyxMenuAndHUD?.syncAll?.()
  });

  const instance = new NyxMenuAndHUDClass();
  global.NyxMenuAndHUDClass = NyxMenuAndHUDClass;
  global.NyxMenuAndHUD = instance;
  global.NyxPlayerList = playerList;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_Menu_And_HUD', instance);
  global.ROLL_CALL.set('Nyx_Menu_Pods', instance);
  global.ROLL_CALL.set('Nyx_Player_List', playerList);
})(typeof window !== 'undefined' ? window : this);
