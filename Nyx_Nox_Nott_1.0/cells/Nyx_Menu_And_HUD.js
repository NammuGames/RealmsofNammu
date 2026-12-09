/**
 * @fileoverview Nyx_Nox_Nott_1.0/cells/Nyx_Menu_And_HUD.js - Menu Shell, Column Stack, Sidebars & HUD
 * @description Puzzle-mirrored HexUI menu shell (960x800, apex 220), column stack navigation
 * (pushColumn/popColumn), scrollable ListTrait, context-aware Left & Right Sidebars (including
 * Local Players 6-button bar & Return-to-Hub Confirm/Cancel flow), and Top/Bottom Match HUD Pods.
 * Pod factories & modal popups live in Nyx_Menu_Pods.js.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const FONT_FAMILY = () => global.ACTIVE_FONT_FAMILY || '"Sci-Fae", "SciFaePseudoScript10", "Orbitron", sans-serif';

  function makeStyle(col = '#10f000', bg = 'rgba(7, 12, 24, 0.93)', isDouble = false, bgOp = 1.0) {
    return {
      bgColor: bg, bgOpacity: bgOp,
      innerHighlight: { enabled: true, color: col, sharpEdgeColor: col, spread: 8, intensity: 0.80, steps: 3 },
      outerHighlight: { enabled: !!isDouble, color: col, sharpEdgeColor: col, blur: 8, intensity: 0.82, steps: 3 }
    };
  }

  const DEFAULT_BTN_Y = { turn: 3, cap: 3, capreq: 9, align: 9, place: 3, end: 0 };
  const DEFAULT_BTN_SP = { capreq: 42, align: 42 };
  const COMP_SIZE = 20;
  const COMP_X = 46;

  function makeSidebarBtn({ id, w, h, apex, scale = 1.09, ghost = false, hotkey = '', inert = false, dir = null, isRight = false, getLabel, onClick }) {
    const { HexNode, HexTraits } = global;
    const node = new HexNode({ id, wBase: w, hBase: h, apex, orientation: 'flat', style: makeStyle('#10f000', '#000000', false, 0.80) });
    node.isSidebarButton = true;
    node.isNyxNode = true;
    node._isRight = !!isRight;
    node.scale = scale;
    if (ghost) { node.ghost = true; node.inert = true; return node; }
    if (inert) node.inert = true;
    if (dir && global.UIButtonSprites?.createNavSpriteTrait) {
      node.addTrait(global.UIButtonSprites.createNavSpriteTrait({ type: 'arrow', dir, hotkey, isRightSidebar: !!isRight, titleColor: '#38bdf8' }));
    } else {
      node.addTrait({
        name: `${id}-txt`,
        render(ctx) {
          const cs = global.COSMOS_STATE || {};
          const fontSize = cs.sidebarBtnFontSize || 32, lineSpacing = cs.sidebarBtnLineSpacing || 36;
          const info = typeof getLabel === 'function' ? getLabel() : { text: String(getLabel || '') };
          const bCol = info.borderColor || '#10f000';
          node.style.innerHighlight.color = bCol;
          node.style.innerHighlight.sharpEdgeColor = bCol;
          node.style.outerHighlight.enabled = !!info.isDouble;
          if (info.isDouble) {
            node.style.outerHighlight.color = bCol;
            node.style.outerHighlight.sharpEdgeColor = bCol;
          }
          const yOff = info.tuneKey ? (DEFAULT_BTN_Y[info.tuneKey] ?? 0) : 0;
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if (Array.isArray(info.lines)) {
            ctx.font = `700 ${info.size || fontSize}px ${FONT_FAMILY()}`;
            const sp = info.lineSpacing || (info.tuneKey && DEFAULT_BTN_SP[info.tuneKey]) || lineSpacing;
            const sy = yOff - ((info.lines.length - 1) * sp * 0.5);
            info.lines.forEach((ln, i) => {
              ctx.fillStyle = 'rgba(0, 0, 0, 0.75)'; ctx.fillText(ln, 1, sy + i * sp + 1);
              ctx.fillStyle = '#ffffff'; ctx.fillText(ln, 0, sy + i * sp);
            });
            if (info.polyColor && global.PolyhedronRenderer) {
              const t = cs.time || 0, row2Y = sy + sp;
              global.PolyhedronRenderer.drawComponent(ctx, -COMP_X, row2Y, COMP_SIZE, info.polyColor, t, false, false, 1.0, 0.15, 0.25);
              global.PolyhedronRenderer.drawComponent(ctx,  COMP_X, row2Y, COMP_SIZE, info.polyColor, t, false, false, 1.0, 0.65, 0.75);
            }
          } else {
            ctx.font = `700 ${info.size || fontSize}px ${FONT_FAMILY()}`;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.75)'; ctx.fillText(info.text || '', 1, yOff + 1);
            ctx.fillStyle = '#ffffff'; ctx.fillText(info.text || '', 0, yOff);
          }
          if (hotkey && global.UIButtonSprites?.drawCornerHotkey) {
            const st = node.getTrait('button')?.state;
            global.UIButtonSprites.drawCornerHotkey(ctx, hotkey, !!node._isRight, '#ffffff', st === 'hovered' || st === 'pressed', node);
          }
          ctx.restore();
        }
      });
    }
    if (!inert) {
      node.addTrait(new HexTraits.ButtonTrait({ hoverGlowColor: dir ? '#38bdf8' : '#ff9214', soundClick: !dir, onClick: () => { if (!node.ghost && onClick) onClick(node); } }));
    }
    return node;
  }

  class NyxMenuAndHUDClass {
    constructor() {
      this.engine = null;
      this.containerNode = null;
      this.listContainer = null;
      this.listTrait = null;
      this.active = false;
      this.mode = 'setup'; // 'setup' | 'pause'
      this.history = [];
      this.dims = { headerW: 640, headerH: 72, headerApex: 22, headerSpacing: 20, podW: 870, podH: 154, podApex: 42, podSpacing: 12 };

      this.leftList = null;
      this.rightList = null;
      this._savedLeft = null;
      this._savedRight = null;
      this._sidebarMode = null;
      this.leftButtons = [];
      this.rightButtons = [];

      this._hubConfirmOpen = false;
      this._textPopup = null;
      this._keyHandler = null;
      this._localPlayersSelectedIdx = 0;
      this._rosterEditMode = 'color'; // 'color' | 'level'
      this._rosterPickedUp = false;
      this._capCycleIdx = 0;
      this.activePresetDraft = null;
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
      this.leftButtons = []; this.rightButtons = [];
    }

    _ensureContainerNode() {
      if (this.containerNode) return;
      this.containerNode = new global.HexNode({
        id: 'nyx-menu-container', position: { x: 0, y: 0 },
        wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: false,
        style: { bgOpacity: 0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
      });
      this.containerNode.isCustomSized = true;
      this.containerNode.visible = false;
    }

    createPageFrame(id) {
      const f = new global.HexNode({
        id, position: { x: 0, y: 0 },
        wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: true,
        style: makeStyle('#10f000', 'rgba(5, 10, 20, 0.98)', false, 1.0)
      });
      f.isCustomSized = true;
      f.contentAlpha = 1.0;
      return f;
    }

    isOpen() { return !!this.active; }
    isAnimating() { return !!(this.getActiveFrame()?.animating); }
    getActiveFrame() { return this.history[this.history.length - 1]?.frame || this.containerNode; }
    getCurrentPageTitle() { return this.history[this.history.length - 1]?.title || ''; }

    openSetupMenu(opts = {}) {
      const eng = this.engine || global.HexUIEngine;
      if (!eng || !global.HexNode || !global.HexTraits) return null;
      this.engine = eng;
      this._ensureContainerNode();
      this.mode = 'setup';
      this.active = true;
      this._hubConfirmOpen = false;
      this._closeTextPopupSilent?.();
      this.containerNode.children = [];

      const rootFrame = this.createPageFrame('nyx-frame-root');
      rootFrame.contentAlpha = opts.initialContentAlpha ?? 1.0;
      this.containerNode.addChild(rootFrame);
      this.history = [{ title: 'Game Menu', renderFn: () => this.renderRootColumn(), frame: rootFrame }];
      if (opts?.initialColumn === 'Lobby' && typeof this.renderLobbyColumn === 'function') {
        rootFrame.visible = false;
        const lobbyFrame = this.createPageFrame('nyx-frame-lobby');
        this.containerNode.addChild(lobbyFrame);
        this.history.push({ title: 'Lobby', renderFn: () => this.renderLobbyColumn(), frame: lobbyFrame });
        this.buildScene(lobbyFrame);
        lobbyFrame.visible = true;
      } else {
        this.buildScene(rootFrame);
        rootFrame.visible = true;
      }

      eng.setStudioOverlay?.(this.containerNode);
      this.containerNode.visible = true;
      this.syncAll();
      return rootFrame;
    }

    openInGamePause() {
      const eng = this.engine || global.HexUIEngine;
      if (!eng || !global.HexNode || !global.HexTraits) return null;
      this.engine = eng;
      this._ensureContainerNode();
      this.mode = 'pause';
      this.active = true;
      this._hubConfirmOpen = false;
      this._closeTextPopupSilent?.();
      this.containerNode.children = [];

      const frame = this.createPageFrame('nyx-frame-pause');
      this.containerNode.addChild(frame);
      this.history = [{ title: 'Game Paused', renderFn: () => this.buildPauseScene(), frame }];
      this.buildScene(frame);
      eng.setStudioOverlay?.(this.containerNode);
      this.containerNode.visible = true;
      frame.visible = true;
      this.syncAll();
      return frame;
    }

    closeSetupMenu() {
      this.active = false;
      this._hubConfirmOpen = false;
      this.activePresetDraft = null;
      this._closeTextPopupSilent?.();
      if (this.containerNode && this.engine?.studioOverlay === this.containerNode) {
        this.engine.setStudioOverlay(null);
      }
      if (this.containerNode) {
        this.containerNode.visible = false;
        this.containerNode.children = [];
      }
      this.history = [];
      this.syncAll();
    }

    pushColumn(title, renderFn, metadata = {}, originNode = null) {
      if (!this.active || this.isAnimating()) return;
      const cur = this.history[this.history.length - 1];
      if (cur && this.listTrait) {
        cur.scroll = this.listTrait.scrollOffset;
        cur.targetScroll = this.listTrait.targetScrollOffset;
      }
      const origin = originNode || global.HexUIEngine?.lastClickedNode || 'nyx-l-ret';
      const originPos = global.TweenOrchestrator?.getOriginPoint?.(origin, 0, 0);
      const newFrame = this.createPageFrame(`nyx-frame-${title.replace(/\s+/g, '-').toLowerCase()}`);
      this.containerNode.addChild(newFrame);
      this.history.push(Object.assign({ title, renderFn, frame: newFrame, originPos }, metadata));
      this._nextScroll = 0; this._nextTargetScroll = 0;
      this.buildScene(newFrame);

      if (global.TweenOrchestrator?.expandFrame && originPos) {
        if (cur?.frame) cur.frame.visible = true;
        global.TweenOrchestrator.expandFrame(newFrame, originPos, {
          onComplete: () => { if (cur?.frame) cur.frame.visible = false; }
        });
      } else {
        newFrame.visible = true;
        if (cur?.frame) cur.frame.visible = false;
      }
      global.AudioSynth?.playClick?.();
      this.syncAll();
    }

    popColumn(opts = {}) {
      if (!this.active || this.isAnimating() || this.history.length <= 1) return;
      const closing = this.history.pop();
      if (closing?.title === 'Preset Settings') {
        if (!opts.confirmed && this.activePresetDraft && global.NyxState) {
          const prevIdx = this.activePresetDraft.previousActiveIndex;
          if (typeof prevIdx === 'number' && prevIdx >= 0 && prevIdx < global.NyxState.presets.length) {
            global.NyxState.activePresetIndex = prevIdx;
            global.NyxState.applyPresetToState(global.NyxState.presets[prevIdx]);
          }
        }
        this.activePresetDraft = null;
      }
      const parent = this.history[this.history.length - 1];
      this._nextScroll = parent?.scroll || 0;
      this._nextTargetScroll = parent?.targetScroll || 0;
      if (parent?.frame) {
        parent.frame.visible = true;
        parent.frame.scale = 1.0;
        parent.frame.contentAlpha = 1.0;
        parent.frame.position.x = 0; parent.frame.position.y = 0;
        this.buildScene(parent.frame);
      }
      const removeClosing = () => {
        if (closing?.frame) {
          closing.frame.visible = false;
          this.containerNode?.removeChild?.(closing.frame);
        }
      };
      if (!opts.skipAnimation && global.TweenOrchestrator?.collapseFrame && closing?.frame?.visible && closing.originPos) {
        global.TweenOrchestrator.collapseFrame(closing.frame, closing.originPos, { onComplete: removeClosing });
      } else {
        removeClosing();
      }
      if (!opts.silent) global.AudioSynth?.playClick?.();
      this.syncAll();
    }

    buildScene(targetFrame = null) {
      const frame = targetFrame || this.getActiveFrame();
      if (!frame || !this.active) return;
      frame.children = [];
      if (this.containerNode) {
        this.containerNode.children = this.containerNode.children.filter(c => !c.isNyxModal);
      }
      if (this.mode === 'pause') this.buildPauseScene(frame);
      else if (this.history.length <= 1) this.renderRootColumn(frame);
      else this.history[this.history.length - 1].renderFn(frame);

      if (this._hubConfirmOpen) this._mountHubConfirmPopup?.();
      else if (this._textPopup) this._mountTextPopup?.();
    }

    _stashExistingSidebars() {
      const ls = this.engine.leftSidebar, rs = this.engine.rightSidebar;
      if (!this._savedLeft && ls) { this._savedLeft = { children: ls.children.slice(), listTrait: ls.getTrait?.('list') || null }; ls.children.forEach(c => { c.visible = false; }); ls.children = []; }
      if (!this._savedRight && rs) { this._savedRight = { children: rs.children.slice(), listTrait: rs.getTrait?.('list') || null }; rs.children.forEach(c => { c.visible = false; }); rs.children = []; }
    }

    _restoreExistingSidebars() {
      const ls = this.engine.leftSidebar, rs = this.engine.rightSidebar;
      if (ls && this._savedLeft) { ls.children = this._savedLeft.children; ls.children.forEach(c => { c.visible = true; }); if (this._savedLeft.listTrait) ls.addTrait(this._savedLeft.listTrait); this._savedLeft = null; }
      if (rs && this._savedRight) { rs.children = this._savedRight.children; rs.children.forEach(c => { c.visible = true; }); if (this._savedRight.listTrait) rs.addTrait(this._savedRight.listTrait); this._savedRight = null; }
    }

    handleNavArrow(dir) {
      if (global.RoomStatCanvas?.isOpen?.()) {
        global.RoomStatCanvas.onArrow?.(dir);
        return;
      }
      if (global.NyxEndMatch?.isStatOpen?.()) {
        global.NyxEndMatch.handleStatArrow?.(dir);
        return;
      }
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
      if (global.RoomStatCanvas?.isOpen?.()) { global.RoomStatCanvas.onReturnPressed?.(); return; }
      if (global.NyxEndMatch?.isStatOpen?.()) { global.NyxEndMatch.exitStatToGameMenu?.(); return; }
      if (global.NyxEndMatch?.isPopupOpen?.()) { global.NyxEndMatch.closeVictoryPopup?.(); return; }
      if (global.NyxEndMatch?.isEndingMatch) return;
      if (!this.active) {
        if (global.NyxRenderer?.cancelStagedPlacement?.()) return;
        this.handleUndo();
        return;
      }
      if (this.mode === 'pause') { this.closeSetupMenu(); return; }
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
      if (global.RoomStatCanvas?.isOpen?.()) { global.RoomStatCanvas.onConfirmPressed?.(); return; }
      if (global.NyxEndMatch?.isStatOpen?.()) { global.NyxEndMatch.exitStatToGameMenu?.(); return; }
      if (global.NyxEndMatch?.isEndingMatch) return;
      if (!this.active) {
        if (global.NetTurnLog?.hasPendingEntries?.() || global.NetTurnLog?.active) {
          global.NetTurnLog.advanceOrSkip();
          return;
        }
        if (global.NyxState?.gameOver && !global.NyxTurnFX?.isBusy?.()) {
          global.NyxEndMatch?.triggerEndMatch?.();
          return;
        }
        global.NyxRenderer?.commitEndTurn?.();
        return;
      }
      if (this.mode === 'pause') { this.closeSetupMenu(); return; }
      if (this.getCurrentPageTitle() === 'Local Players') {
        if (!global.NyxState?.hasDuplicateActiveColors?.()) this.popColumn({ confirmed: true });
        else global.AudioSynth?.playCancel?.();
        return;
      }
      if (this.getCurrentPageTitle() === 'Preset Settings' && this.activePresetDraft) {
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
        makeSidebarBtn({ id, w, h, apex, scale: k, hotkey: hk, inert, dir, isRight: !!right, getLabel, onClick });
      const mkGhost = (id) => makeSidebarBtn({ id, w, h, apex, scale: k, ghost: true });

      // LEFT SIDEBAR — Puzzle Default Layout everywhere (Return, Up, Down, Left, Right, Menu/Leave)
      this.leftButtons = [
        mk('nyx-l-ret',   'ESC', false, () => ({ text: (this._hubConfirmOpen || this._textPopup || global.RoomStatCanvas?.isTextPopupOpen?.()) ? 'Cancel' : 'Return' }), () => this.handleSidebarReturn()),
        mk('nyx-l-up',    'W',   false, () => ({ text: '▲', size: 42 }), () => this.handleNavArrow('up'),    false, 'up'),
        mk('nyx-l-down',  'S',   false, () => ({ text: '▼', size: 42 }), () => this.handleNavArrow('down'),  false, 'down'),
        mk('nyx-l-left',  'A',   false, () => ({ text: '◄', size: 42 }), () => this.handleNavArrow('left'),  false, 'left'),
        mk('nyx-l-right', 'D',   false, () => ({ text: '►', size: 42 }), () => this.handleNavArrow('right'), false, 'right'),
        mk('nyx-l-menu',  'M',   false, () => ({
          text: mode === 'room' ? 'Leave' : 'Menu',
          borderColor: mode === 'room' ? '#ff3333' : '#10f000'
        }), () => {
          if (mode === 'room') global.RoomStatCanvas?.onLeavePressed?.();
          else if (!this.active) this.openInGamePause();
        })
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
        // RIGHT SIDEBAR (Local Players): Ghost (Shape slot), Color, Level, Activate/Remove, Select/Place, Confirm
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
        // In-Match Right Sidebar: Turn, P# Cap (cycle), Capture (win req), Align (win req), Place, End Turn / End Match
        this.rightButtons = [
          mk('nyx-r-turn', '', true, () => {
            const p = global.NyxState?.getActivePlayer?.();
            return { tuneKey: 'turn', lines: ['Turn', `P${p?.id || 1}`], polyColor: p?.color || 'blue' };
          }, null, true),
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
            const st = global.NyxState;
            const req = st?.effectiveCaptureTarget || st?.getEffectiveCaptureTarget?.() || 5;
            const aidsOn = st?.visualAids !== false;
            const aid = aidsOn ? global.NyxRenderer?.visualAidMode : null;
            const isCap = aid === 'capture_rook' || aid === 'capture_lance';
            return {
              tuneKey: 'capreq',
              lines: ['Capture', String(req)],
              borderColor: isCap ? '#ff9214' : '#10f000',
              isDouble: isCap
            };
          }, () => global.NyxRenderer?.cycleVisualAid?.('capture')),
          mk('nyx-r-align', '', true, () => {
            const st = global.NyxState;
            const aidsOn = st?.visualAids !== false;
            const aid = aidsOn ? global.NyxRenderer?.visualAidMode : null;
            const isAlign = aid === 'align_rook' || aid === 'align_lance';
            return {
              tuneKey: 'align',
              lines: ['Align', String(st?.winLength || 5)],
              borderColor: isAlign ? '#ff9214' : '#10f000',
              isDouble: isAlign
            };
          }, () => global.NyxRenderer?.cycleVisualAid?.('align')),
          mk('nyx-r-place', 'SPC', true, () => ({ tuneKey: 'place', text: 'Place' }), () => global.NyxRenderer?.confirmPlacementCursor?.()),
          mk('nyx-r-end', 'ENT', true, () => {
            const log = global.NetTurnLog;
            if (log?.hasPendingEntries?.() || log?.active) {
              return { tuneKey: 'end', text: 'Next', borderColor: '#ff9214', isDouble: true };
            }
            if (global.NyxState?.gameOver && !global.NyxTurnFX?.isBusy?.()) {
              return { tuneKey: 'end', lines: ['End', 'Match'], isDouble: true };
            }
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
      const nyx = global.NyxState;
      if (!nyx || !nyx.undoStack?.length || global.NyxTurnFX?.isBusy?.()) { global.AudioSynth?.playCancel?.(); return; }
      global.NyxNPC?.cancelScheduledTurn?.();
      if (nyx.undoLastTurn()) { global.NyxRenderer?.clearTransientFX?.(); global.AudioSynth?.playClick?.(); this.syncAll(); global.NyxRenderer?._onTurnReady?.(); }
    }

    syncAll() {
      if (!this.engine) return;
      const inRoom = !!global.RoomStatCanvas?.isOpen?.();
      const inStat = !!global.NyxEndMatch?.isStatOpen?.();
      const wantMode = inRoom ? 'room' : (inStat ? 'stat_canvas' : (this.active ? (this.getCurrentPageTitle() === 'Local Players' && !this._hubConfirmOpen && !this._textPopup ? 'local_players' : 'menu') : 'match'));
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
        const canScroll = (global.NyxEndMatch?.statListTrait?.getMaxScroll?.() || 0) > 0;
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
        const canScroll = !this._hubConfirmOpen && !this._textPopup && (this.listTrait?.getMaxScroll?.() > 0);
        if (this.leftButtons[0]) this.leftButtons[0].ghost = false;
        if (this.leftButtons[1]) this.leftButtons[1].ghost = !canScroll;
        if (this.leftButtons[2]) this.leftButtons[2].ghost = !canScroll;
        if (this.leftButtons[3]) this.leftButtons[3].ghost = true;
        if (this.leftButtons[4]) this.leftButtons[4].ghost = true;
        if (this.leftButtons[5]) this.leftButtons[5].ghost = true;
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
        const isHuman = !hasLogNext && !fxBusy && !isEnding && !isPopupOpen && !isSpec && !!(nyx?.matchStarted && !nyx?.gameOver && active?.type === 'human' && !fx?.matchStartAnim);
        const canMove = isHuman && !hasStaged;
        const cur = ren?.placementCursor || { q: 0, r: 0 };
        const canPlace = canMove && !!(rules?.canPlaceAt?.(nyx, cur.q, cur.r, active));
        const canEndMatch = !hasLogNext && !fxBusy && !isEnding && !!(nyx?.matchStarted && nyx?.gameOver && !fx?.matchStartAnim);
        const canEnd = hasLogNext || canEndMatch || (isHuman && hasStaged);

        if (this.leftButtons[0]) this.leftButtons[0].ghost = !isPopupOpen && (hasLogNext || fxBusy || isEnding || isSpec || !(hasStaged || (nyx?.matchStarted && nyx?.undoStack?.length > 0 && !nyx?.gameOver)));
        for (let i = 1; i <= 4; i++) if (this.leftButtons[i]) this.leftButtons[i].ghost = !canMove;
        if (this.leftButtons[5]) this.leftButtons[5].ghost = isPopupOpen || isEnding;

        const aidsOn = nyx?.visualAids !== false;
        if (ren?.visualAidMode && (!aidsOn || (nyx?.diagonals === false && ren.visualAidMode.endsWith('_lance')))) {
          ren.visualAidMode = null;
        }
        if (this.rightButtons[2]) {
          this.rightButtons[2].inert = !aidsOn;
          this.rightButtons[2].ghost = aidsOn ? !isHuman : false;
        }
        if (this.rightButtons[3]) {
          this.rightButtons[3].inert = !aidsOn;
          this.rightButtons[3].ghost = aidsOn ? !isHuman : false;
        }
        if (this.rightButtons[4]) this.rightButtons[4].ghost = !canPlace;
        if (this.rightButtons[5]) this.rightButtons[5].ghost = !canEnd;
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
        if (global.RoomStatCanvas?.isOpen?.()) {
          if (dirs[k]) { e.preventDefault(); this.handleNavArrow(dirs[k]); }
          return;
        }
        if (k === 'm') {
          if (global.NyxEndMatch?.isStatOpen?.() || global.NyxEndMatch?.isPopupOpen?.() || global.NyxEndMatch?.isEndingMatch) return;
          if (this.active && global.NyxState?.matchStarted) this.closeSetupMenu();
          else if (!this.active) this.openInGamePause();
          return;
        }
        if (dirs[k]) { e.preventDefault(); this.handleNavArrow(dirs[k]); return; }
        if (this.active) return;
        if (k === 'i' || k === 'o' || k === 'p') {
          if (global.NyxEndMatch?.isStatOpen?.() || global.NyxEndMatch?.isPopupOpen?.() || !global.NyxState?.matchStarted) return;
          e.preventDefault();
          const ren = global.NyxRenderer;
          if (!ren) return;
          if (k === 'p') { ren.resetCamera?.(); }
          else {
            const curZoom = global.COSMOS_STATE?.targetZoom ?? ren.targetZoom ?? 1.0;
            ren.setZoom?.(k === 'i' ? curZoom * 1.15 : curZoom / 1.15, 0, 0);
          }
          global.AudioSynth?.playClick?.();
          return;
        }
        if (k === 'z') this.handleUndo();
        else if (k === ' ') { e.preventDefault(); global.NyxRenderer?.confirmPlacementCursor?.(); }
      };
      global.addEventListener('keydown', this._keyHandler);
    }

    _unbindHotkeys() {
      if (this._keyHandler) { global.removeEventListener('keydown', this._keyHandler); this._keyHandler = null; }
    }
  }

  const instance = new NyxMenuAndHUDClass();
  global.NyxMenuAndHUDClass = NyxMenuAndHUDClass;
  global.NyxMenuAndHUD = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_Menu_And_HUD', instance);
})(typeof window !== 'undefined' ? window : this);
