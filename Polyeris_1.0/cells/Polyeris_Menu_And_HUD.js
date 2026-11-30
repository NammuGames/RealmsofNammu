/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Menu_And_HUD.js - Puzzle/Nyx-Format Menu Shell, Sidebars & HUD
 * @description Coordinates the 960x800 HexUI menu shell (154px pods, expand/collapse tweens),
 * Puzzle-default Left Sidebar (Return, Up, Down, Left, Right, Menu), contextual Right Sidebar
 * (including Local Players: Color, Shape, Level, Activate/Remove, Select/Place, Confirm),
 * Return-to-Hub confirm modal, and Top/Bottom Match HUD Pods.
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

  function makeSidebarBtn({ id, w, h, apex, scale = 1.09, ghost = false, hotkey = '', isRight = false, dir = null, getLabel, onClick }) {
    const { HexNode, HexTraits } = global;
    const cs = global.COSMOS_STATE || {};
    const fontSize = cs.sidebarBtnFontSize || 32, lineSpacing = cs.sidebarBtnLineSpacing || 36;
    const node = new HexNode({ id, wBase: w, hBase: h, apex, orientation: 'flat', style: makeStyle('#10f000', '#000000', false, 0.80) });
    node.isSidebarButton = true;
    node.isPolyerisNode = true;
    node._isRight = !!isRight;
    node.scale = scale;
    if (ghost) { node.ghost = true; node.inert = true; return node; }

    if (dir && global.UIButtonSprites?.createNavSpriteTrait) {
      node.addTrait(global.UIButtonSprites.createNavSpriteTrait({ type: 'arrow', dir, hotkey, isRightSidebar: !!isRight, titleColor: '#38bdf8' }));
    } else {
      node.addTrait({
        name: `${id}-txt`,
        render(ctx) {
          const info = typeof getLabel === 'function' ? getLabel() : { text: String(getLabel || ''), color: '#ffffff' };
          if (info.borderColor) {
            node.style.innerHighlight.color = info.borderColor;
            node.style.innerHighlight.sharpEdgeColor = info.borderColor;
          } else {
            node.style.innerHighlight.color = '#10f000';
            node.style.innerHighlight.sharpEdgeColor = '#10f000';
          }
          node.style.outerHighlight.enabled = !!info.isDouble;
          if (info.isDouble) {
            node.style.outerHighlight.color = info.borderColor || '#ff9214';
            node.style.outerHighlight.sharpEdgeColor = info.borderColor || '#ff9214';
          }
          ctx.save();
          ctx.globalAlpha *= node.ghost ? 0.35 : 1.0;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if (Array.isArray(info.lines)) {
            const sz = info.size || fontSize;
            ctx.font = `400 ${sz}px ${FONT_FAMILY()}`;
            const ls = info.lineSpacing || lineSpacing;
            const sy = -((info.lines.length - 1) * ls * 0.5);
            info.lines.forEach((ln, i) => {
              ctx.fillStyle = 'rgba(0, 0, 0, 0.75)'; ctx.fillText(ln, 1, sy + i * ls + 1);
              ctx.fillStyle = info.color || '#ffffff'; ctx.fillText(ln, 0, sy + i * ls);
            });
          } else {
            const sz = info.size || fontSize;
            ctx.font = `400 ${sz}px ${FONT_FAMILY()}`;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.75)'; ctx.fillText(info.text || '', 1, 1);
            ctx.fillStyle = info.color || '#ffffff'; ctx.fillText(info.text || '', 0, 0);
          }
          if (hotkey && global.UIButtonSprites?.drawCornerHotkey) {
            const st = node.getTrait('button')?.state;
            global.UIButtonSprites.drawCornerHotkey(ctx, hotkey, !!node._isRight, '#ffffff', st === 'hovered' || st === 'pressed', node);
          }
          ctx.restore();
        }
      });
    }
    node.addTrait(new HexTraits.ButtonTrait({
      hoverGlowColor: dir ? '#38bdf8' : '#ff9214', soundClick: !dir,
      onClick: () => { if (!node.ghost && onClick) onClick(node); }
    }));
    return node;
  }

  class PolyerisMenuAndHUDClass {
    constructor() {
      this.engine = null;
      this.containerNode = null;
      this.listContainer = null;
      this.listTrait = null;
      this.active = false;
      this.mode = 'setup'; // 'setup' | 'pause'
      this.history = [];
      // Exact Puzzle / Nyx menu dimensions
      this.dims = { headerW: 640, headerH: 72, headerApex: 22, headerSpacing: 20, podW: 870, podH: 154, podApex: 42, podSpacing: 12 };

      this.topPod = null;
      this.bottomPod = null;
      this.leftList = null;
      this.rightList = null;
      this.leftButtons = [];
      this.rightButtons = [];
      this._savedLeft = null;
      this._savedRight = null;
      this._sidebarMode = null;

      this._hubConfirmOpen = false;
      this._textPopup = null;
      this._modalPopup = null;
      this._modalKind = null; // 'promotion' | 'recruit'

      // Local Players (Players Select) state
      this._rosterSelectedIdx = 0;
      this._rosterEditMode = 'color'; // 'color' | 'shape' | 'level'
      this._rosterPickedUp = false;   // Select / Place card pickup state
      this._rosterBackup = null;
      this.activePresetDraft = null;

      this._keyHandler = null;
    }

    mount(engine) {
      if (!engine || !global.HexNode || !global.HexTraits) return;
      if (this.engine) this.unmount();
      this.engine = engine;
      this._stashExistingSidebars();
      this._ensureContainerNode();
      this._buildHudPods();
      this._bindHotkeys();
      global.MemoryCardManager?._applyPolyerisPresets?.();
      this.restoreSelectedMatchFromCache?.();
      this.syncAll();
    }

    unmount() {
      this.closeSetupMenu();
      this._closeModalPopup();
      this._unbindHotkeys();
      if (this.engine) {
        if (this.engine.topPod === this.topPod) this.engine.setTopPod(null);
        if (this.engine.bottomPod === this.bottomPod) this.engine.setBottomPod(null);
        this._restoreExistingSidebars();
      }
      this.containerNode = null;
      this.topPod = null;
      this.bottomPod = null;
      this.leftList = null;
      this.rightList = null;
      this.leftButtons = [];
      this.rightButtons = [];
      this._sidebarMode = null;
      this.engine = null;
    }

    isOpen() { return !!this.active; }
    isAnimating() { return !!(this.getActiveFrame()?.animating); }
    isBlockingBoard() { return !!(this.active || this._hubConfirmOpen || this._textPopup || this._modalPopup); }
    getActiveFrame() { return this.history[this.history.length - 1]?.frame || this.containerNode; }
    getCurrentPageTitle() { return this.history[this.history.length - 1]?.title || ''; }

    _ensureContainerNode() {
      if (this.containerNode) return;
      this.containerNode = new global.HexNode({
        id: 'polyeris-menu-container', position: { x: 0, y: 0 },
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

    openSetupMenu(opts = {}) {
      const eng = this.engine || global.HexUIEngine;
      if (!eng || !global.HexNode) return null;
      this.engine = eng;
      this._ensureContainerNode();
      this._closeModalPopup();
      this._closeTextPopupSilent?.();
      this.mode = 'setup';
      this.active = true;
      this._hubConfirmOpen = false;
      this._rosterPickedUp = false;
      this.containerNode.children = [];

      const rootFrame = this.createPageFrame('polyeris-frame-root');
      rootFrame.contentAlpha = opts.initialContentAlpha ?? 1.0;
      this.containerNode.addChild(rootFrame);
      this.history = [{ title: 'Game Menu', renderFn: () => this.renderRootColumn(), frame: rootFrame }];
      if (opts.initialColumn === 'Lobby') {
        const lobbyFrame = this.createPageFrame('polyeris-frame-lobby');
        lobbyFrame.contentAlpha = opts.initialContentAlpha ?? 1.0;
        rootFrame.visible = false;
        this.containerNode.addChild(lobbyFrame);
        this.history.push({ title: 'Lobby', renderFn: () => this.renderLobbyColumn(), frame: lobbyFrame });
        this.buildScene(lobbyFrame);
      } else {
        this.buildScene(rootFrame);
      }

      eng.setStudioOverlay?.(this.containerNode);
      this.containerNode.visible = true;
      rootFrame.visible = true;
      this.syncAll();
      return rootFrame;
    }

    openInGamePause() {
      const eng = this.engine || global.HexUIEngine;
      if (!eng || !global.HexNode) return null;
      this.engine = eng;
      this._ensureContainerNode();
      this._closeModalPopup();
      this._closeTextPopupSilent?.();
      this.mode = 'pause';
      this.active = true;
      this._hubConfirmOpen = false;
      this.containerNode.children = [];

      const frame = this.createPageFrame('polyeris-frame-pause');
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
      this._rosterPickedUp = false;
      this.activePresetDraft = null;
      this.clearPendingDeletions?.();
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
      this.clearPendingDeletions?.();
      const cur = this.history[this.history.length - 1];
      if (cur && this.listTrait) {
        cur.scroll = this.listTrait.scrollOffset;
        cur.targetScroll = this.listTrait.targetScrollOffset;
      }
      const origin = originNode || global.HexUIEngine?.lastClickedNode || 'pl-ret';
      const originPos = global.TweenOrchestrator?.getOriginPoint?.(origin, 0, 0);
      const newFrame = this.createPageFrame(`polyeris-frame-${title.replace(/\s+/g, '-').toLowerCase()}`);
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
      if (!this.active || this.isAnimating()) return;
      if (!opts.confirmed) this.clearPendingDeletions?.();
      const leaving = this.getCurrentPageTitle();
      if (leaving === 'Local Players') {
        this._rosterPickedUp = false;
        if (!opts.confirmed && this._rosterBackup && global.PolyerisState) {
          global.PolyerisState.roster = JSON.parse(JSON.stringify(this._rosterBackup));
        }
        this._rosterBackup = null;
      }
      if (leaving === 'Preset Settings') {
        if (!opts.confirmed && this.activePresetDraft && global.PolyerisState) {
          const prevId = this.activePresetDraft.previousActivePresetId;
          const prevIdx = this.activePresetDraft.previousActiveIndex;
          const prevPreset = (prevId && global.PolyerisState.presets.find(x => x.id === prevId))
            || global.PolyerisState.presets[prevIdx]
            || global.PolyerisState.presets[0];
          if (prevPreset) global.PolyerisState.applyPresetToState(prevPreset);
        }
        this.activePresetDraft = null;
      }
      if (this.history.length <= 1) return;

      const closing = this.history.pop();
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
        this.containerNode.children = this.containerNode.children.filter(c => !c.isPolyerisModal);
      }
      if (this.mode === 'pause') this.buildPauseScene(frame);
      else if (this.history.length <= 1) this.renderRootColumn(frame);
      else this.history[this.history.length - 1].renderFn(frame);

      if (this._hubConfirmOpen) this._mountHubConfirmPopup?.();
      else if (this._textPopup) this._mountTextPopup?.();
    }

    _buildPolyerisSavePayload(overrideType = null) {
      const st = global.PolyerisState, net = global.NetworkP2PManager, mc = global.MemoryCardManager;
      if (!st) return null;
      const curPreset = st.getActivePreset?.();
      const activeId = mc?.getActiveMatchId?.('polyeris');
      const existing = activeId ? mc?.getSaveById?.(activeId, 'polyeris') : null;
      const prevOnlineType = (existing?.matchType === 'Host' || existing?.matchType === 'Guest') ? existing.matchType : null;
      const mType = overrideType || (existing?.matchType === 'Done' ? 'Done' : (net?.role === 'host' ? 'Host' : (net?.role === 'guest' ? 'Guest' : (prevOnlineType || 'Local'))));
      const liveCode = (net && net.role !== 'offline') ? (net.roomCode || '') : '';
      const roomCode = (mType === 'Done') ? '' : (liveCode || existing?.roomCode || '');
      const liveRoster = (net && net.role !== 'offline') ? net.getRosterMetadata?.() : null;
      const rosterMeta = (liveRoster && (liveRoster.seatOwners?.length || liveRoster.roomSeats?.length)) ? liveRoster : (existing?.rosterMeta || null);
      return {
        matchName: st.matchName || 'Polyeris Match',
        matchType: mType,
        roomCode,
        playerCount: st.players?.length || st.getActiveRoster().length,
        presetName: curPreset?.name || 'Max Rules',
        presetId: curPreset?.id || st.activePresetId,
        settings: Object.assign({}, st.settings),
        roster: st.roster,
        rosterMeta,
        turnLog: global.NetTurnLog?.exportState?.() || null,
        snapshot: st.exportMatchSnapshot ? st.exportMatchSnapshot() : null
      };
    }

    _captureNetSnap() {
      const mc = global.MemoryCardManager;
      const id = mc?.getActiveMatchId?.('polyeris');
      return Object.assign({ id, game: 'polyeris' }, this._buildPolyerisSavePayload());
    }

    _applyRemoteSnapshot(saveOrSnap) {
      const st = global.PolyerisState, ren = global.PolyerisRenderer, mc = global.MemoryCardManager;
      const snap = saveOrSnap?.snapshot || saveOrSnap;
      const wasStarted = !!st?.gameStarted;
      if (!st || !snap || !st.importMatchSnapshot?.(snap)) return false;
      global.PolyerisNPC?.cancel?.();
      if (saveOrSnap?.presetName) st._remotePresetName = saveOrSnap.presetName;
      if (saveOrSnap?.id) {
        mc?.setActiveMatchId?.(saveOrSnap.id, 'polyeris');
        this._armedMatchId = saveOrSnap.id;
        mc?.setSelectedMatchId?.(saveOrSnap.id, 'polyeris');
      }
      if (saveOrSnap?.turnLog && global.NetTurnLog) global.NetTurnLog.importState(saveOrSnap.turnLog);
      if (st.config) { st.config.pendingMatchName = ''; st.config.pendingRoomCode = ''; }
      st._namesLockedInMatch = true;
      this.closeSetupMenu();
      ren?.clearSelection?.();
      ren?.invalidateBackground?.();
      ren?.syncViewToActivePlayer?.(!wasStarted);
      if (!wasStarted) {
        ren?.resetCamera?.();
        this.syncAll();
        if (ren?.startMatchStartAnim) ren.startMatchStartAnim(() => { this.syncAll(); global.PolyerisNPC?.scheduleIfNeeded?.(); });
        else { global.AudioSynth?.playGameStartFinish?.(); global.PolyerisNPC?.scheduleIfNeeded?.(); }
      } else {
        this.syncAll();
        global.PolyerisNPC?.scheduleIfNeeded?.();
      }
      return true;
    }

    _applyRemoteMatchStartInit(msg) {
      const snapWrap = msg?.snap;
      const st = global.PolyerisState, mc = global.MemoryCardManager;
      if (!st || !snapWrap?.snapshot) return false;
      global.NetTurnLog?.reset?.(msg.matchId, 'polyeris');
      if (msg.matchId) mc?.setActiveMatchId?.(msg.matchId, 'polyeris');
      st.gameStarted = false;
      this._applyRemoteSnapshot(snapWrap);
      this.saveActivePolyerisMatch?.();
      return true;
    }

    saveActivePolyerisMatch() {
      const st = global.PolyerisState, mc = global.MemoryCardManager;
      if (!st?.gameStarted || !mc?.saveGameMatch) return null;
      return mc.saveGameMatch('polyeris', this._buildPolyerisSavePayload());
    }

    _resumeSavedMatch(save) {
      const st = global.PolyerisState, ren = global.PolyerisRenderer, mc = global.MemoryCardManager, net = global.NetworkP2PManager;
      if (!st || !save?.snapshot || !st.importMatchSnapshot?.(save.snapshot)) return false;
      global.PolyerisNPC?.cancel?.();
      if (save.presetName) st._remotePresetName = save.presetName;
      if (save.turnLog && global.NetTurnLog) global.NetTurnLog.importState(save.turnLog);
      else global.NetTurnLog?.reset?.(save.id, 'polyeris');
      mc?.setActiveMatchId?.(save.id, 'polyeris');
      mc?.setSelectedMatchId?.(save.id, 'polyeris');
      if (st.config) { st.config.pendingMatchName = ''; st.config.pendingRoomCode = ''; }
      st._namesLockedInMatch = true;
      this._armedMatchId = save.id;
      if (save.matchType === 'Host' && net?.openSavedOnlineRoom) {
        net.openSavedOnlineRoom(save, { gameId: 'polyeris', openCanvas: false, autoSyncOnConnect: true });
      }
      this.closeSetupMenu();
      ren?.clearSelection?.();
      ren?.invalidateBackground?.();
      ren?.syncViewToActivePlayer?.(true);
      ren?.resetCamera?.();
      if (save.matchType === 'Host' && !net?.openSavedOnlineRoom && net?.role === 'host') {
        setTimeout(() => net.syncFullState?.('MATCH_RESUME'), 200);
      } else if (save.matchType === 'Guest' && net?.role === 'guest') {
        net.requestLogCatchUp?.();
      }
      this.syncAll();

      if (ren?.startMatchStartAnim) {
        ren.startMatchStartAnim(() => {
          this.syncAll();
          global.PolyerisNPC?.scheduleIfNeeded?.();
        });
      } else {
        global.AudioSynth?.playGameStartFinish?.();
        global.PolyerisNPC?.scheduleIfNeeded?.();
      }
      return true;
    }

    launchMatch() {
      const st = global.PolyerisState, mc = global.MemoryCardManager, net = global.NetworkP2PManager;
      if (!st) return;

      if (st.gameStarted && !st.gameOver) {
        this.closeSetupMenu();
        return;
      }

      const armed = this._armedMatchId ? mc?.getSaveById?.(this._armedMatchId, 'polyeris') : null;
      if (armed && armed.matchType !== 'Draft' && armed.snapshot) {
        if (armed.matchType === 'Guest') {
          if (!net || net.role !== 'guest' || !net.isHostOnline?.()) { global.AudioSynth?.playCancel?.(); return; }
          if (net.pendingMatchStartSnap) { net.enterLoadedMatch?.(); return; }
        }
        this._resumeSavedMatch(armed);
        return;
      }

      if (net?.role === 'guest' && net?.isConnected?.()) {
        global.AudioSynth?.playCancel?.();
        return;
      }

      if (st.getActiveRoster().length < 2 || st.hasDuplicateActiveColors()) {
        global.AudioSynth?.playCancel?.();
        return;
      }

      const existingName = String(
        armed?.matchName || armed?.name || (net?.role === 'host' ? net.matchName : '') || st.config?.pendingMatchName || ''
      ).trim();

      if (existingName) {
        this._executeNewMatchLaunch(existingName, armed);
        return;
      }

      this.openTextPopup({
        title: 'Name Your Match',
        initialValue: '',
        maxLength: 24,
        onConfirm: (entered) => {
          const clean = String(entered || '').trim();
          if (!clean) return;
          st.config.pendingMatchName = clean;
          if (net?.role === 'host') net.matchName = clean;
          this._executeNewMatchLaunch(clean, armed);
        }
      });
    }

    _executeNewMatchLaunch(resolvedMatchName, armedDraft = null) {
      const st = global.PolyerisState, rules = global.PolyerisRules, ren = global.PolyerisRenderer;
      const mc = global.MemoryCardManager, net = global.NetworkP2PManager;
      if (!st) return;
      global.PolyerisNPC?.cancel?.();

      st.matchName = String(resolvedMatchName || '').trim() || 'Polyeris Match';
      st.config.pendingMatchName = '';
      st.config.pendingRoomCode = '';
      st._namesLockedInMatch = true;
      this._armedMatchId = null;

      if (net?.role === 'host' && net.isConnected()) {
        global.RoomStatCanvas?._syncOrderedSeatsToHostGame?.('polyeris');
      }
      st.setupStartingBoard();
      if (rules) rules.evaluateTurnStart(st.getCurrentSlot(), st);

      const payload = this._buildPolyerisSavePayload(net?.role === 'host' ? 'Host' : 'Local');
      let saved = null;
      if (mc && payload) {
        saved = (armedDraft?.id && mc.promoteGameDraft)
          ? mc.promoteGameDraft('polyeris', armedDraft.id, payload)
          : (mc.saveGameMatch ? mc.saveGameMatch('polyeris', payload) : null);
        this._armedMatchId = saved?.id || null;
        mc.setSelectedMatchId?.(this._armedMatchId, 'polyeris');
      }
      global.NetTurnLog?.reset?.(saved?.id || mc?.getActiveMatchId?.('polyeris'), 'polyeris');
      if (net?.role === 'host' && net.isConnected()) {
        net.broadcastMatchStartInit?.({ gameId: 'polyeris', snap: this._captureNetSnap() });
      }

      this.closeSetupMenu();
      ren?.clearSelection?.();
      ren?.invalidateBackground?.();
      ren?.syncViewToActivePlayer?.(true);
      ren?.resetCamera?.();
      this.syncAll();

      if (ren?.startMatchStartAnim) {
        ren.startMatchStartAnim(() => {
          this.syncAll();
          global.PolyerisNPC?.scheduleIfNeeded?.();
        });
      } else {
        global.AudioSynth?.playGameStartFinish?.();
        global.PolyerisNPC?.scheduleIfNeeded?.();
      }
    }

    startNewMatch() {
      return this.launchMatch();
    }

    // ========================================================================
    // SIDEBARS (Puzzle Default Left Sidebar + Contextual Right Sidebar)
    // ========================================================================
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
      eng.leftSidebar.children = []; eng.rightSidebar.children = [];
      this.leftButtons = []; this.rightButtons = [];

      const mk = (id, hk, isRight, getLabel, onClick, dir = null) => makeSidebarBtn({ id, w, h, apex, scale: k, hotkey: hk, isRight, dir, getLabel, onClick });
      const mkGhost = (id) => makeSidebarBtn({ id, w, h, apex, scale: k, ghost: true });

      // LEFT SIDEBAR — Puzzle Default Layout: Return, Up, Down, Left, Right, Menu
      this.leftButtons = [
        mk('pl-ret',   'ESC', false, () => ({ text: (self._hubConfirmOpen || self._textPopup || self._modalPopup || global.RoomStatCanvas?.isTextPopupOpen?.() || (!self.active && (global.PolyerisState?.pendingRecruit || global.PolyerisState?.pendingPromotion || global.PolyerisState?.pendingEmergencyRescue))) ? 'Cancel' : 'Return' }), () => self.handleSidebarReturn()),
        mk('pl-up',    'W',   false, () => ({ text: '▲', size: 42 }), () => self.handleNavArrow('up'),    'up'),
        mk('pl-down',  'S',   false, () => ({ text: '▼', size: 42 }), () => self.handleNavArrow('down'),  'down'),
        mk('pl-left',  'A',   false, () => ({ text: '◄', size: 42 }), () => self.handleNavArrow('left'),  'left'),
        mk('pl-right', 'D',   false, () => ({ text: '►', size: 42 }), () => self.handleNavArrow('right'), 'right'),
        mk('pl-menu',  'M',   false, () => (self._sidebarMode === 'room'
          ? { text: 'Leave', size: 28, color: '#ff3333', borderColor: '#ff3333' }
          : { text: 'Menu' }), () => {
          if (self._sidebarMode === 'room') global.RoomStatCanvas?.onLeavePressed?.();
          else if (!self.active) self.openInGamePause();
        })
      ];

      if (mode === 'room') {
        const mapBtn = (id, idx, hk = '') => mk(id, hk, true, () => {
          const info = global.RoomStatCanvas?.getButtonStatesForSidebar?.().rightBtns?.[idx] || { text: '' };
          return {
            text: (info.ghost && idx < 5) ? '' : info.text,
            size: (idx === 3 || idx === 5) ? 26 : 32,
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
        // RIGHT SIDEBAR (Players Select): Shape, Color, Level, Activate/Remove, Select/Place, Confirm
        this.rightButtons = [
          mk('pr-shape', '', true, () => ({ text: 'Shape', borderColor: self._rosterEditMode === 'shape' ? '#ff9214' : '#10f000', isDouble: self._rosterEditMode === 'shape' }), () => self.onLocalPlayerButton('shape')),
          mk('pr-color', '', true, () => ({ text: 'Color', borderColor: self._rosterEditMode === 'color' ? '#ff9214' : '#10f000', isDouble: self._rosterEditMode === 'color' }), () => self.onLocalPlayerButton('color')),
          mk('pr-level', '', true, () => ({ text: 'Level', borderColor: self._rosterEditMode === 'level' ? '#ff9214' : '#10f000', isDouble: self._rosterEditMode === 'level' }), () => self.onLocalPlayerButton('level')),
          mk('pr-act',   '', true, () => {
            const slot = global.PolyerisState?.roster?.[self._rosterSelectedIdx];
            return { text: slot?.active ? 'Remove' : 'Activate', size: 26 };
          }, () => self.onLocalPlayerButton('toggle_active')),
          mk('pr-sel',   '', true, () => ({
            text: self._rosterPickedUp ? 'Place' : 'Select',
            borderColor: self._rosterPickedUp ? '#ff9214' : '#10f000',
            isDouble: self._rosterPickedUp
          }), () => self.onLocalPlayerButton('select_place')),
          mk('pr-ok', 'ENT', true, () => ({ text: 'Confirm', size: 28 }), () => self.handleSidebarConfirm())
        ];
      } else if (mode === 'menu') {
        this.rightButtons = [
          mkGhost('pr-g0'), mkGhost('pr-g1'), mkGhost('pr-g2'), mkGhost('pr-g3'), mkGhost('pr-g4'),
          mk('pr-ok', 'ENT', true, () => ({ text: 'Confirm', size: 28 }), () => self.handleSidebarConfirm())
        ];
      } else {
        // In-Match Right Sidebar
        this.rightButtons = [
          mk('pr-mode', '', true, () => {
            const r = global.PolyerisRenderer, st = global.PolyerisState;
            const cell = r?.selectedKey ? st?.getCell(r.selectedKey) : null;
            if (!cell?.bard) return { lines: ['Pair', 'Split'], size: 24, lineSpacing: 28 };
            const map = { pair: ['Move', 'Together'], piece_only: ['Move', 'Piece'], bard_only: ['Move', 'Bard'] };
            return { lines: map[r.selectedMoveMode] || ['Pair'], size: 22, lineSpacing: 26, color: '#fff700', borderColor: '#ff9214', isDouble: true };
          }, () => global.PolyerisRenderer?.cycleMoveMode?.()),
          mk('pr-rec', '', true, () => ({ text: 'Recruit', size: 26 }), () => self.openRecruitChooser()),
          mk('pr-cam', '', true, () => ({ lines: ['Reset', 'View'], size: 26, lineSpacing: 28 }), () => global.PolyerisRenderer?.resetCamera?.()),
          mkGhost('pr-g3'), mkGhost('pr-g4'),
          mk('pr-end', 'ENT', true, () => {
            const tl = global.NetTurnLog;
            if (tl && tl.gameId === 'polyeris' && (tl.hasPendingEntries() || tl.active)) {
              return { text: tl.active ? 'Skip / Next' : 'Next', size: tl.active ? 22 : 28, color: '#fff700', borderColor: '#ff9214', isDouble: true };
            }
            return {
              lines: global.PolyerisState?.pendingStep ? ['Stop', 'Step 1'] : null,
              text: global.PolyerisState?.pendingStep ? '' : 'Confirm',
              size: global.PolyerisState?.pendingStep ? 26 : 28,
              lineSpacing: 28
            };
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

    handleNavArrow(dir) {
      if (global.RoomStatCanvas?.isOpen?.()) {
        global.RoomStatCanvas.onArrow(dir);
        return;
      }
      if (this.active && !this._hubConfirmOpen && !this._textPopup && this.getCurrentPageTitle() === 'Local Players') {
        this.onLocalPlayerArrow?.(dir);
        return;
      }
      if (this.active && !this._hubConfirmOpen && !this._textPopup && this.listTrait) {
        if (dir === 'up') this.listTrait.scrollBy(166, false);
        else if (dir === 'down') this.listTrait.scrollBy(-166, false);
        return;
      }
      // In-match pan camera gently with arrows
      if (!this.active && global.COSMOS_STATE) {
        const step = 80;
        if (dir === 'up') global.COSMOS_STATE.targetPanY = (global.COSMOS_STATE.targetPanY || 0) + step;
        else if (dir === 'down') global.COSMOS_STATE.targetPanY = (global.COSMOS_STATE.targetPanY || 0) - step;
        else if (dir === 'left') global.COSMOS_STATE.targetPanX = (global.COSMOS_STATE.targetPanX || 0) + step;
        else if (dir === 'right') global.COSMOS_STATE.targetPanX = (global.COSMOS_STATE.targetPanX || 0) - step;
      }
    }

    handleSidebarReturn() {
      if (this._textPopup) { this.cancelTextPopup?.(); return; }
      if (this._hubConfirmOpen) { this.closeReturnToHubPopup?.(); return; }
      if (global.RoomStatCanvas?.isOpen?.()) { global.RoomStatCanvas.onReturnPressed(); return; }
      if (!this.active) { this.handleMatchCancel(); return; }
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
      if (global.RoomStatCanvas?.isOpen?.()) { global.RoomStatCanvas.onConfirmPressed(); return; }
      if (!this.active) {
        const tl = global.NetTurnLog;
        if (tl && tl.gameId === 'polyeris' && (tl.hasPendingEntries() || tl.active)) {
          tl.advanceOrSkip();
          this.syncAll();
          return;
        }
        const net = global.NetworkP2PManager;
        if (net?.isConnected?.() && !net.isLocalPlayersTurn?.()) { global.AudioSynth?.playCancel?.(); return; }
        const st = global.PolyerisState, rules = global.PolyerisRules;
        if (st?.pendingStep && rules?.canFinishPendingStep?.(st)) {
          rules.finishPendingStep(st);
          global.PolyerisRenderer?._afterActionCleanup?.();
          global.AudioSynth?.playConfirm?.();
        }
        return;
      }
      if (this.mode === 'pause') { this.closeSetupMenu(); return; }
      if (this.getCurrentPageTitle() === 'Local Players') {
        if (!this.isMatchReadOnly?.() && global.PolyerisState?.hasDuplicateActiveColors?.()) { global.AudioSynth?.playCancel?.(); return; }
        this._rosterPickedUp = false;
        this.popColumn({ confirmed: true });
        return;
      }
      if (this.getCurrentPageTitle() === 'Preset Settings' && this.activePresetDraft) {
        this.confirmPresetSettingsDraft?.();
        return;
      }
      if (this.getCurrentPageTitle() === 'Matches') {
        this.commitPendingDeletions?.();
        this.popColumn({ confirmed: true });
        return;
      }
      if (this.history.length > 1) { this.popColumn(); return; }
      this.launchMatch();
    }

    handleMatchCancel() {
      const st = global.PolyerisState, rules = global.PolyerisRules, net = global.NetworkP2PManager;
      if (net?.isConnected?.() && !net.isLocalPlayersTurn?.()) return;
      if (this._modalPopup) {
        if (this._modalKind === 'promotion' && st?.pendingPromotion) {
          rules?.executePromotion?.(null, null, st);
          global.PolyerisRenderer?._afterActionCleanup?.();
        }
        this._closeModalPopup();
        this.syncAll();
        return;
      }
      if (st?.pendingRecruit) { st.pendingRecruit = null; this.syncAll(); return; }
      if (st?.pendingEmergencyRescue) { rules?.declineEmergencyRescue?.(st); global.PolyerisRenderer?._afterActionCleanup?.(); return; }
      if (st?.pendingPromotion) { rules?.executePromotion?.(null, null, st); global.PolyerisRenderer?._afterActionCleanup?.(); return; }
      global.PolyerisRenderer?.clearSelection?.();
      this.syncAll();
    }

    syncAll() {
      if (!this.engine) return;
      const st = global.PolyerisState, rules = global.PolyerisRules, net = global.NetworkP2PManager, tl = global.NetTurnLog;
      const title = this.getCurrentPageTitle();
      const inRoom = !!global.RoomStatCanvas?.isOpen?.();
      const inRoster = this.active && !inRoom && title === 'Local Players' && !this._hubConfirmOpen && !this._textPopup;
      const wantMode = inRoom ? 'room' : (this.active ? (inRoster ? 'local_players' : 'menu') : 'match');

      if (this._sidebarMode !== wantMode) this._buildSidebars(wantMode);

      if (wantMode === 'room') {
        const rs = global.RoomStatCanvas?.getButtonStatesForSidebar?.();
        if (rs) {
          rs.leftGhosts.forEach((g, i) => { if (this.leftButtons[i]) this.leftButtons[i].ghost = !!g; });
          rs.rightBtns.forEach((rb, i) => { if (this.rightButtons[i]) this.rightButtons[i].ghost = !!rb.ghost; });
        }
        this.leftList?.layoutChildren?.();
        this.rightList?.layoutChildren?.();
        if (this.topPod) this.topPod.visible = false;
        if (this.bottomPod) this.bottomPod.visible = false;
        this.engine.root?.updateTransforms?.();
        return;
      }

      // Left Sidebar ghosting
      const arrowsActive = inRoster || !this.active;
      if (this.leftButtons[1]) this.leftButtons[1].ghost = !arrowsActive && !(this.listTrait?.getMaxScroll?.() > 0);
      if (this.leftButtons[2]) this.leftButtons[2].ghost = !arrowsActive && !(this.listTrait?.getMaxScroll?.() > 0);
      if (this.leftButtons[3]) this.leftButtons[3].ghost = !inRoster && this.active;
      if (this.leftButtons[4]) this.leftButtons[4].ghost = !inRoster && this.active;
      if (this.leftButtons[5]) this.leftButtons[5].ghost = this.active;

      if (wantMode === 'local_players' && st) {
        const ro = !!this.isMatchReadOnly?.();
        const slot = st.roster[this._rosterSelectedIdx];
        const isAct = !!slot?.active;
        const activeCount = st.getActiveRoster().length;
        if (this.leftButtons[3]) this.leftButtons[3].ghost = ro || !isAct || this._rosterPickedUp;
        if (this.leftButtons[4]) this.leftButtons[4].ghost = ro || !isAct || this._rosterPickedUp;
        if (this.rightButtons[0]) this.rightButtons[0].ghost = ro || !isAct || this._rosterPickedUp;
        if (this.rightButtons[1]) this.rightButtons[1].ghost = ro || !isAct || this._rosterPickedUp;
        if (this.rightButtons[2]) this.rightButtons[2].ghost = ro || !isAct || this._rosterPickedUp;
        if (this.rightButtons[3]) this.rightButtons[3].ghost = ro || this._rosterPickedUp || (isAct && activeCount <= 2);
        if (this.rightButtons[4]) this.rightButtons[4].ghost = ro;
        if (this.rightButtons[5]) this.rightButtons[5].ghost = ro ? false : !!st.hasDuplicateActiveColors();
      } else if (wantMode === 'match' && st) {
        const ren = global.PolyerisRenderer;
        const cell = ren?.selectedKey ? st.getCell(ren.selectedKey) : null;
        const hasLogNext = !!(tl && tl.gameId === 'polyeris' && (tl.hasPendingEntries() || tl.active));
        const isSpec = !!(net?.isConnected?.() && !net.isLocalPlayersTurn?.());
        const canAct = !isSpec && !hasLogNext;
        const canRec = !!(canAct && rules && rules.getRecruitableTypes(st.getCurrentSlot(), st).length > 0 && !st.gameOver);
        const canEnd = !!(canAct && st.pendingStep && rules?.canFinishPendingStep?.(st));
        if (this.rightButtons[0]) this.rightButtons[0].ghost = !canAct || !cell?.bard;
        if (this.rightButtons[1]) this.rightButtons[1].ghost = !canRec;
        if (this.rightButtons[5]) this.rightButtons[5].ghost = hasLogNext ? false : !canEnd;
      }

      const canPopPromo = !(net?.isConnected?.() && !net.isLocalPlayersTurn?.()) && !(tl && tl.gameId === 'polyeris' && (tl.hasPendingEntries() || tl.active));
      if (!this.active && st?.pendingPromotion && !this._modalPopup && canPopPromo) {
        const cur = st.getCurrentPlayer();
        if (cur && !cur.isNpc) {
          this.openPromotionChooser();
        }
      }

      this.leftList?.layoutChildren?.();
      this.rightList?.layoutChildren?.();
      this._layoutHudPods?.();
      if (this.topPod) this.topPod.visible = !this.active;
      if (this.bottomPod) this.bottomPod.visible = !this.active;
      this.engine.root?.updateTransforms?.();
    }

    _bindHotkeys() {
      this._unbindHotkeys();
      const arrowMap = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right' };
      this._keyHandler = (e) => {
        if (!this.engine || !this.engine.baseLayerVisible || e.repeat) return;
        if (global.ChetoStudioCanvas?.isOpen?.()) return;
        const k = e.key?.toLowerCase();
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
        if (k === 'escape') { e.preventDefault(); this.handleSidebarReturn(); return; }
        if (k === 'enter') { e.preventDefault(); this.handleSidebarConfirm(); return; }
        if (k === 'm') { if (this.active && global.PolyerisState?.gameStarted) this.closeSetupMenu(); else if (!this.active) this.openInGamePause(); return; }
        if (arrowMap[k]) { e.preventDefault(); this.handleNavArrow(arrowMap[k]); }
      };
      global.addEventListener('keydown', this._keyHandler);
    }

    _unbindHotkeys() {
      if (this._keyHandler) { global.removeEventListener('keydown', this._keyHandler); this._keyHandler = null; }
    }
  }

  const instance = new PolyerisMenuAndHUDClass();
  global.PolyerisMenuAndHUDClass = PolyerisMenuAndHUDClass;
  global.PolyerisMenuAndHUD = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Menu_And_HUD', instance);
})(typeof window !== 'undefined' ? window : this);
