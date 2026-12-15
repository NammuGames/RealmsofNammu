/**
 * @fileoverview Sigilverse/cells/ui/Game_Settings_Core.js - Match Setup Core, Stem-Backed Shell & Pod Delegates
 * @description Holds Sigilverse's hierarchical match parameters (Meditate/Adventure/Survival presets),
 *   modal lifecycle controls, UIMenuShell column-stack attachment, UIPodFactory pod delegates,
 *   and Sigilverse's unique 2-row Preview Pod.
 */

(function(global) {
  'use strict';

  const SIG_POD_OPTS = {
    idPrefix: 'menu',
    headerId: 'menu-column-header',
    baseIdPrefix: 'pod-base',
    presetIdPrefix: 'pod-preset',
    stepIdPrefix: 'pod-step',
    outerStep: 12
  };

  const makeSubStyle = (col, bg = 'rgba(15, 23, 42, 1.0)', spread = 6, intensity = 0.70) => ({
    bgColor: bg, bgOpacity: 1.0,
    innerHighlight: { enabled: true, color: col, sharpEdgeColor: col, spread, intensity, steps: 3 },
    outerHighlight: { enabled: false }
  });

  function drawShadowText(ctx, text, size, y) {
    const fontFam = global.UIPodFactory?.getFontFamily?.() || '"Sci-Fae", "SciFaePseudoScript10", sans-serif';
    ctx.save();
    ctx.font = `400 ${size}px ${fontFam}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.fillText(text, 0.5, y + 0.5);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, 0, y);
    ctx.restore();
  }

  class GameSettingsCanvasClass {
    constructor() {
      this.engine = null;
      this.containerNode = null;
      this.listContainer = null;
      this.listTrait = null;
      this.active = false;
      this.isMatchActive = false;
      this.mode = 'setup'; // 'setup' | 'pause'
      this.history = [];
      this.activePresetDraft = null;
      this.armedDraftId = null;
      this.armedDraftPreset = null;
      this._isMatchCopyMode = false;
      this.isPresetCopyMode = false;
      this._presetCopyCategory = null;
      this._pendingDeleteIds = new Set();
      this._pendingDeleteCommit = null;

      this.dims = { headerW: 640, headerH: 72, headerApex: 22, headerSpacing: 20, podW: 870, podH: 154, podApex: 42, podSpacing: 12 };

      this.config = {
        playerCount: 1,
        playerNames: ['', '', '', '', '', ''],
        activePresetIndex: 0,
        presets: [
          {
            id: 'p1', name: 'Meditate', tagNumber: '001', isDefault: true,
            match: { materialComposition: 'Even', luckComposition: 'Ether', startingSpells: 3, rounds: 144, boardRadius: 6, isEndless: false },
            luck: {
              activePlayfieldIndex: 0, activeMaterialIndex: 0,
              playfieldItems: [{ id: 'pl1', name: 'Boon', turnStart: 3, turnInterval: 3, turnEnd: 24, spawnCount: 1, chance: 100, dupInterval: 0, tagNumber: '001', isEndOfMatch: true }],
              materialItems: [{ id: 'ml1', name: 'Gifts', turnStart: 0, turnInterval: 1, turnEnd: 24, spawnCount: 4, chance: 6, dupInterval: 0, tagNumber: '001', isEndOfMatch: true }]
            },
            blight: {
              activePlayfieldIndex: 0, activeMaterialIndex: 0,
              playfieldItems: [{ id: 'ps1', name: 'Enemies', turnStart: 3, turnInterval: 1, turnEnd: 24, spawnCount: 1, chance: 0, dupInterval: 0, tagNumber: '001', isEndOfMatch: true }],
              materialItems: [{ id: 'ms1', name: 'Contamination', turnStart: 1, turnInterval: 1, turnEnd: 24, spawnCount: 1, chance: 0, dupInterval: 0, tagNumber: '001', isEndOfMatch: true }]
            }
          },
          {
            id: 'mat_1793327702025', name: 'Adventure', tagNumber: '002', isDefault: true,
            match: { materialComposition: 'Random', luckComposition: 'Random', startingSpells: 1, rounds: 144, boardRadius: 7, isEndless: false },
            luck: {
              activePlayfieldIndex: 0, activeMaterialIndex: 0,
              playfieldItems: [{ id: 'pl1', name: 'Boon', turnStart: 3, turnInterval: 3, turnEnd: 24, spawnCount: 1, chance: 100, dupInterval: 0, tagNumber: '001', isEndOfMatch: true }],
              materialItems: [{ id: 'ml1', name: 'Gifts', turnStart: 1, turnInterval: 1, turnEnd: 24, spawnCount: 2, chance: 12, dupInterval: 0, tagNumber: '001', isEndOfMatch: true }]
            },
            blight: {
              activePlayfieldIndex: 0, activeMaterialIndex: 0,
              playfieldItems: [
                { id: 'ps1', name: 'Enemies', turnStart: 3, turnInterval: 1, turnEnd: 24, spawnCount: 1, chance: 18, dupInterval: 0, tagNumber: '001', isEndOfMatch: true },
                { id: 'str_1795317067878', name: 'Waves', turnStart: 12, turnInterval: 12, turnEnd: 24, spawnCount: 3, chance: 100, dupInterval: 0, tagNumber: '002', isEndOfMatch: true }
              ],
              materialItems: [{ id: 'ms1', name: 'Contamination', turnStart: 1, turnInterval: 1, turnEnd: 24, spawnCount: 4, chance: 6, dupInterval: 0, tagNumber: '001', isEndOfMatch: true }]
            }
          },
          {
            id: 'mat_1793370175588', name: 'Survival', tagNumber: '003', isDefault: true,
            match: { materialComposition: 'Random', luckComposition: 'Random', startingSpells: 0, rounds: 144, boardRadius: 8, isEndless: true },
            luck: {
              activePlayfieldIndex: 0, activeMaterialIndex: 0,
              playfieldItems: [{ id: 'pl1', name: 'Boon', turnStart: 0, turnInterval: 3, turnEnd: 24, spawnCount: 1, chance: 0, dupInterval: 0, tagNumber: '001', isEndOfMatch: true }],
              materialItems: [{ id: 'ml1', name: 'Gifts', turnStart: 1, turnInterval: 1, turnEnd: 24, spawnCount: 1, chance: 0, dupInterval: 0, tagNumber: '001', isEndOfMatch: true }]
            },
            blight: {
              activePlayfieldIndex: 0, activeMaterialIndex: 0,
              playfieldItems: [
                { id: 'ps1', name: 'Enemies', turnStart: 1, turnInterval: 1, turnEnd: 24, spawnCount: 1, chance: 12, dupInterval: 12, tagNumber: '001', isEndOfMatch: true },
                { id: 'str_1795320308170', name: 'Waves', turnStart: 12, turnInterval: 12, turnEnd: 24, spawnCount: 3, chance: 100, dupInterval: 12, tagNumber: '002', isEndOfMatch: true },
                { id: 'str_1795317446093', name: 'Hord', turnStart: 1, turnInterval: 1, turnEnd: 1, spawnCount: 6, chance: 100, dupInterval: 0, tagNumber: '003', isEndOfMatch: false }
              ],
              materialItems: [{ id: 'ms1', name: 'Contamination', turnStart: 1, turnInterval: 1, turnEnd: 24, spawnCount: 4, chance: 6, dupInterval: 0, tagNumber: '001', isEndOfMatch: true }]
            }
          }
        ]
      };

      Object.defineProperties(this.config, {
        matchPresets: { get: () => (this.config.presets || []).map(p => ({ ...p.match, name: p.name, tagNumber: p.tagNumber, id: p.id })) },
        luckPresets: { get: () => (this.config.presets || []).map(p => ({ ...p.luck, name: p.name, tagNumber: p.tagNumber, id: p.id })) },
        blightPresets: { get: () => (this.config.presets || []).map(p => ({ ...p.blight, name: p.name, tagNumber: p.tagNumber, id: p.id })) },
        activeMatchPresetIndex: { get: () => this.config.activePresetIndex, set: (v) => { this.config.activePresetIndex = v; } },
        activeLuckPresetIndex: { get: () => this.config.activePresetIndex, set: (v) => { this.config.activePresetIndex = v; } },
        activeBlightPresetIndex: { get: () => this.config.activePresetIndex, set: (v) => { this.config.activePresetIndex = v; } }
      });
    }

    init(engine) {
      this.engine = engine;
      const HexNode = global.HexNode;
      if (!HexNode) return false;
      this.containerNode = new HexNode({
        id: 'game-settings-canvas-root', position: { x: 0, y: 0 },
        wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: false,
        style: { bgOpacity: 0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
      });
      this.containerNode.visible = false;
      this.containerNode.onResize = () => { if (this.active) this.rebuildTopFrame(); };
      return true;
    }

    _hasOtherOverlayOpen() {
      return !!(global.StatCanvas?.isOpen?.() || global.RoomStatCanvas?.isOpen?.() || global.SigilNookCanvas?.isOpen?.() || global.SigilEmblemStudio?.isOpen?.() || global.TurnConfirmPopup?.isOpen?.());
    }

    toggle() {
      if (this.isAnimating()) return;
      if (this.active) {
        if (this.mode === 'pause') this.close();
        else if (this.mode === 'setup') this.toggleSetupPause?.('btn-nav-menu');
      } else if (this.isMatchActive || global.GameState?.matchStarted) {
        this.openInGamePause();
      }
    }

    clearPendingDeletions() {
      this._pendingDeleteIds?.clear?.();
      this._pendingDeleteCommit = null;
      this._isMatchDeleteMode = false;
      this._isMatchCopyMode = false;
      this.isPresetDeleteMode = false;
      this._presetDeleteCategory = null;
      this.isPresetCopyMode = false;
      this._presetCopyCategory = null;
    }

    commitPendingDeletions() {
      const hasIds = this._pendingDeleteIds && this._pendingDeleteIds.size > 0;
      const fn = this._pendingDeleteCommit;
      if (hasIds && typeof fn === 'function') {
        const ids = new Set(this._pendingDeleteIds);
        this.clearPendingDeletions();
        fn(ids);
        return true;
      }
      this.clearPendingDeletions();
      return false;
    }

    formatCopyName(baseName, suffix = ' (Copy)') {
      const cleanBase = String(baseName || 'Preset').trim() || 'Preset';
      const raw = `${cleanBase}${suffix}`;
      const mk = global.UIModalKit || global.GameSettingsRenamePopup;
      if (!mk?.clampWeightedName || !mk?.getWeightedLength) return raw;
      const maxW = mk.DEFAULT_MAX_WEIGHT || 30.001;
      if (mk.getWeightedLength(raw) <= maxW) return raw;
      const maxBaseW = Math.max(1, maxW - mk.getWeightedLength(suffix));
      const trimmedBase = mk.clampWeightedName(cleanBase, maxBaseW).trimEnd();
      return mk.clampWeightedName(`${trimmedBase}${suffix}`);
    }

    getActiveWorkingPreset() {
      if (this.activePresetDraft?.draftItem) return this.activePresetDraft.draftItem;
      if (this.armedDraftId && this.armedDraftPreset) return this.armedDraftPreset;
      const list = this.config.presets || [];
      const idx = Math.max(0, Math.min(list.length - 1, this.config.activePresetIndex || 0));
      return list[idx] || list[0] || null;
    }
  }

  // Attach shared Hub UIMenuShell (createPageFrame, pushColumn, popColumn, popToRoot, buildScene, rebuildTopFrame)
  const Proto = GameSettingsCanvasClass.prototype;
  global.UIMenuShell?.attachTo?.(Proto, {
    idPrefix: 'settings',
    modalFlag: 'isSigilverseModal',
    defaultOrigin: 'btn-nav-menu',
    preserveFrameTitleId: true,
    allowBuildWhenInactive: true,
    onCreatePageFrame(_self, frame) {
      global.BorderTuningLab?.applyGroupStyle?.(frame, 'group-canvases');
    },
    onPopColumn(self, closing, opts) {
      if (closing?.title === 'Preset Settings') {
        if (self.activePresetDraft?.previousActiveIndex !== undefined) {
          self.config.activePresetIndex = self.activePresetDraft.previousActiveIndex;
        }
        self.activePresetDraft = null;
      } else if (closing?.title === 'Local Players') {
        self._localPlayersPickedUp = false;
        if (!opts?.confirmed) {
          if (typeof self._localPlayersBackup === 'number') self.config.playerCount = self._localPlayersBackup;
          if (Array.isArray(self._localPlayerNamesBackup)) self.config.playerNames = self._localPlayerNamesBackup.slice();
        }
        self._localPlayersBackup = null;
        self._localPlayerNamesBackup = null;
      }
    },
    onAfterPop() {
      global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
      global.BoardRenderer?.render?.();
    },
    onBuildSceneCleanup(self) {
      self.containerNode.children = self.containerNode.children.filter(
        c => c.id !== 'rename-popup-scrim' && (c.id !== 'rename-popup-frame' || global.GameSettingsRenamePopup?.frameNode?.animating) &&
             c.id !== 'turn-confirm-scrim' && (c.id !== 'turn-confirm-frame' || global.TurnConfirmPopup?.frameNode?.animating)
      );
    },
    mountExtraModals(self) {
      if (global.GameSettingsRenamePopup?.isOpen?.() || global.GameSettingsRenamePopup?.frameNode?.animating) {
        const pNode = global.GameSettingsRenamePopup.buildNode();
        if (pNode) {
          const idx = self.containerNode.children.indexOf(pNode);
          if (idx !== -1) self.containerNode.children.splice(idx, 1);
          self.containerNode.addChild(pNode);
        }
      }
      if (global.TurnConfirmPopup?.isOpen?.() || global.TurnConfirmPopup?.frameNode?.animating) {
        const { HexNode, HexTraits } = global;
        if (HexNode && HexTraits) {
          const scrim = new HexNode({
            id: 'turn-confirm-scrim', position: { x: 0, y: 0 },
            wBase: 960, hBase: 800, apex: 220, orientation: 'flat',
            style: { bgColor: '#000000', bgOpacity: 0.65, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
          });
          scrim.isCustomSized = true;
          scrim.addTrait(new HexTraits.ButtonTrait({
            onClick: () => { if (!global.TurnConfirmPopup?.frameNode?.animating) global.TurnConfirmPopup?.close?.(); }
          }));
          self.containerNode.addChild(scrim);
        }
        const cNode = global.TurnConfirmPopup.buildNode();
        if (cNode) {
          const idx = self.containerNode.children.indexOf(cNode);
          if (idx !== -1) self.containerNode.children.splice(idx, 1);
          self.containerNode.addChild(cNode);
        }
      }
    },
    onAfterRender() {
      global.BoardRenderer?.render?.();
    }
  });

  // Sigilverse-specific open/close/back & animating checks (preserving exact (origin, options) signatures)
  Proto.isAnimating = function() {
    return !!(this.history?.some(e => e.frame?.animating)
      || this.containerNode?.children?.some(c => typeof c.id === 'string' && c.id.startsWith('settings-frame-') && c.animating));
  };
  Proto.isOpen = function() { return this.active || this.isAnimating(); };

  Proto.openSetupMenu = function(origin = 'btn-nav-menu', options = {}) {
    if (this.isOpen() || this._hasOtherOverlayOpen()) return;
    if (!this.selectedSavedMatchId && !this.armedDraftId) this.restoreSelectedMatchFromCache?.();
    this.mode = 'setup'; this.history = []; this.open(origin, options);
  };
  Proto.openInGamePause = function(origin = 'btn-nav-menu', options = {}) {
    if (this.isOpen() || this._hasOtherOverlayOpen()) return;
    this.mode = 'pause'; this.open(origin, options);
  };

  Proto.open = function(origin = 'btn-nav-menu', options = {}) {
    if (this.active || this.isAnimating() || this._hasOtherOverlayOpen()) return;
    this._isLeavingMatch = false;
    this.active = true;
    this._originId = origin;
    this._nextScroll = 0; this._nextTargetScroll = 0;
    if (this.engine?.setStudioOverlay) this.engine.setStudioOverlay(this.containerNode);
    this.containerNode.visible = true;
    this.containerNode.children = [];
    this.history = [];

    const rootFrame = this.createPageFrame('settings-frame-root');
    this.containerNode.addChild(rootFrame);
    this.history.push({
      title: (this.mode === 'pause' ? 'Pause' : 'Root'),
      renderFn: () => (this.mode === 'pause' ? this.buildPauseScene(rootFrame) : this.renderRootColumn(rootFrame)),
      frame: rootFrame,
      originPos: origin
    });

    let expandTargetFrame = rootFrame;
    if (this.mode === 'setup' && options?.initialColumn === 'Lobby' && typeof this.renderMultiplayerColumn === 'function') {
      rootFrame.visible = false;
      const lobbyFrame = this.createPageFrame('settings-frame-Lobby');
      this.containerNode.addChild(lobbyFrame);
      const lobbyOrigin = global.TweenOrchestrator?.getOriginPoint?.('pod-preset-single-multiplayer', 0, 0) || origin;
      this.history.push({
        title: 'Lobby',
        renderFn: () => this.renderMultiplayerColumn(lobbyFrame),
        frame: lobbyFrame,
        originPos: lobbyOrigin
      });
      this.buildScene(lobbyFrame);
      expandTargetFrame = lobbyFrame;
    } else {
      this.buildScene(rootFrame);
    }

    if (options?.skipAnimation) {
      expandTargetFrame.visible = true;
      expandTargetFrame.scale = 1.0;
      expandTargetFrame.position.x = 0;
      expandTargetFrame.position.y = 0;
      if (options.initialContentAlpha !== undefined) expandTargetFrame.contentAlpha = options.initialContentAlpha;
    } else if (global.TweenOrchestrator?.expandFrame) {
      global.TweenOrchestrator.expandFrame(expandTargetFrame, origin);
    } else {
      expandTargetFrame.visible = true;
    }
    if (!options?.silent) global.AudioSynth?.playClick?.();
    global.BoardRenderer?.render?.();
  };

  Proto.close = function(onDone) {
    if ((!this.active && !this.containerNode?.visible) || this.isAnimating()) return;
    this.active = false;
    this.activePresetDraft = null;
    this.clearPendingDeletions();
    if (global.GameSettingsRenamePopup?.isOpen?.()) global.GameSettingsRenamePopup.close(true);

    const activeFrame = this.history[this.history.length - 1]?.frame || this.containerNode;
    const doCloseCleanup = () => {
      if (this.containerNode) {
        this.containerNode.visible = false;
        this.containerNode.children = [];
      }
      this.history = [];
      global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
      global.BoardRenderer?.render?.();
      if (typeof onDone === 'function') onDone();
    };
    global.AudioSynth?.playClick?.();
    if (global.TweenOrchestrator?.collapseFrame && activeFrame?.visible) {
      global.TweenOrchestrator.collapseFrame(activeFrame, this._originId || 'btn-nav-menu', { onComplete: doCloseCleanup });
    } else {
      doCloseCleanup();
    }
  };

  Proto.goBack = function() {
    if (!this.active) return false;
    if (this.isAnimating()) return true;
    if (global.TurnConfirmPopup?.isOpen?.()) { global.TurnConfirmPopup.close(); return true; }
    if (global.GameSettingsRenamePopup?.isOpen?.()) {
      if (typeof global.GameSettingsRenamePopup.cancel === 'function') global.GameSettingsRenamePopup.cancel();
      else global.GameSettingsRenamePopup.close();
      return true;
    }
    if (this.mode === 'pause') {
      if (this.history.length > 1) this.popColumn();
      else this.close();
      return true;
    }
    if (this.isLocalPlayersColumnOpen?.() && this._localPlayersPickedUp) {
      this._localPlayersPickedUp = false;
      this.buildScene();
      global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
      global.AudioSynth?.playClick?.();
      return true;
    }
    if (this.history.length > 1) { this.popColumn(); return true; }
    if (this.mode === 'setup' && global.HubGameLoader?.unloadCurrentGame) {
      if (global.TurnConfirmPopup?.open && !global.TurnConfirmPopup.isOpen?.()) {
        global.TurnConfirmPopup.open(() => global.HubGameLoader?.unloadCurrentGame?.(), {
          isMenuModal: true, promptText: 'Return to Hub?', frameColor: '#ff9214', isDouble: true
        });
      }
      return true;
    }
    this.close();
    return true;
  };

  // Scroll container with smooth lerp render trait
  Proto.setupListContainer = function(targetFrame = null) {
    const self = this;
    const created = global.UIPodFactory?.setupListContainer?.(this, targetFrame, { idPrefix: 'menu' });
    if (!created) return;
    this.listContainer.id = 'menu-list-container';
    this.listContainer.addTrait({
      name: 'scroll-anim',
      render: () => {
        if (self.listTrait && Math.abs(self.listTrait.targetScrollOffset - self.listTrait.scrollOffset) > 0.5) {
          self.listTrait.scrollOffset += (self.listTrait.targetScrollOffset - self.listTrait.scrollOffset) * 0.25;
          self.listTrait.layoutChildren();
          global.BoardRenderer?.render?.();
        }
      }
    });
  };

  // Pod factory delegates -> Hub UIPodFactory (+ Sigilverse's unique 2-row Preview Pod)
  Proto.createHeaderPod = function(titleText) {
    return global.UIPodFactory.createHeaderPod(this, titleText, SIG_POD_OPTS);
  };
  Proto.createBaseButtonPod = function(item) {
    return global.UIPodFactory.createBaseButtonPod(this, item, SIG_POD_OPTS);
  };
  Proto.createPresetNamePod = function(item) {
    return global.UIPodFactory.createPresetNamePod(this, item, SIG_POD_OPTS);
  };
  Proto.createFullStepperPod = function(item, isDoubleLine = false, isHalf = false) {
    return global.UIPodFactory.createStepperPod(this, item, isHalf, Object.assign({}, SIG_POD_OPTS, { isDoubleLine }));
  };
  Proto.createHalfStepperPod = function(item) {
    return this.createFullStepperPod(item, false, true);
  };

  Proto.createPreviewPod = function(item) {
    const { HexNode, HexTraits } = global, d = this.dims, cfg = this.subPodConfig || {};
    const col = item.color || '#10f000', isDouble = !!item.isDoubleBorder;
    const pod = new HexNode({
      id: `pod-prev-${item.id}`, wBase: d.podW, hBase: d.podH, apex: d.podApex, orientation: 'flat',
      style: global.UIPodFactory.makeStyle(col, isDouble ? 'rgba(8, 30, 24, 0.95)' : 'rgba(7, 12, 24, 0.93)', isDouble, 1.0)
    });
    if (!item.isReadOnly && typeof item.onClick === 'function') {
      pod.isSidebarButton = true;
      pod.addTrait(new HexTraits.ButtonTrait({ onClick: () => item.onClick?.() }));
    }
    if (item.ghost) pod.setGhost(true);

    const titlePod = new HexNode({
      id: `sub-title-${item.id}`, position: { x: 0, y: cfg.prevRow1Y ?? -30 },
      wBase: cfg.prevTitleW ?? 760, hBase: cfg.prevTitleH ?? 50, apex: cfg.prevTitleApex ?? 16,
      orientation: 'flat', inert: true, style: makeSubStyle('#953ffd')
    });
    titlePod.addTrait({ name: 'prev-title-render', render: (ctx) => drawShadowText(ctx, item.title, cfg.prevTitleTextSize ?? 24, cfg.prevTitleTextY ?? 1) });
    pod.addChild(titlePod);

    const badges = item.badges || [], count = badges.length;
    const bW = cfg.prevBadgeW ?? 110, bH = cfg.prevBadgeH ?? 36, bApex = cfg.prevBadgeApex ?? 12;
    const bSpacing = cfg.prevBadgeSpacing ?? 54, bSize = cfg.prevBadgeTextSize ?? 24, bTextY = cfg.prevBadgeTextY ?? 2;
    const r2Y = cfg.prevRow2Y ?? 30, badgeCol = item.isLockedPurple ? '#953ffd' : '#3d6eff';
    if (count > 0) {
      const bTotalW = bW + 2 * bApex, naturalPitch = bTotalW + bSpacing;
      const pitch = (count > 1 && (count - 1) * naturalPitch + bTotalW > d.podW) ? (d.podW - bTotalW) / (count - 1) : naturalPitch;
      const startX = -((count - 1) * pitch) * 0.5;
      for (let idx = count - 1; idx >= 0; idx--) {
        const bText = badges[idx];
        const badge = new HexNode({
          id: `badge-${item.id}-${idx}`, position: { x: startX + idx * pitch, y: r2Y },
          wBase: bW, hBase: bH, apex: bApex, orientation: 'flat', inert: true, style: makeSubStyle(badgeCol)
        });
        badge.addTrait({ name: 'badge-text-render', render: (ctx) => drawShadowText(ctx, bText, bSize, bTextY) });
        pod.addChild(badge);
      }
    }
    return pod;
  };

  const instance = new GameSettingsCanvasClass();
  global.GameSettingsCanvasClass = GameSettingsCanvasClass;
  global.GameSettingsCanvas = global.CanvasHub = instance;
  (window.ROLL_CALL = window.ROLL_CALL || new Map()).set('Game_Settings_Canvas', instance);
})(window);
