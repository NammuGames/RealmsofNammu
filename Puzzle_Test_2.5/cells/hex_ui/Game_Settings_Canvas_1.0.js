/**
 * @fileoverview cells/hex_ui/Game_Settings_Canvas_1.0.js - Match Setup Frame & Core State Engine
 * @description Part 1.0 of the multi-part Game Settings Canvas system.
 * Holds hierarchical match parameters (Match, Luck, Blight presets) and modal lifecycle controls.
 * (Navigation stack & ListTrait container live in Game_Settings_Navigation.js; pod factories in Part 1.3).
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  class GameSettingsCanvasClass {
    constructor() {
      this.engine = null;
      this.containerNode = null;
      this.listContainer = null;
      this.listTrait = null;
      this.active = false;
      this.isMatchActive = false;
      this.mode = 'setup'; // 'setup' | 'pause'
      this.history = [];   // Stack of { title, renderFn }
      this.activePresetDraft = null; // Working isolated draft for preset editing
      this.armedDraftId = null;      // Currently armed persisted Match Draft ID
      this.armedDraftPreset = null;  // Editable preset snapshot owned by armed Match Draft
      this._isMatchCopyMode = false;
      this.isPresetCopyMode = false;
      this._presetCopyCategory = null;
      this._pendingDeleteIds = new Set();
      this._pendingDeleteCommit = null;

      // Standard Menu Layout Dimensions (Mirrors Stat Canvas Pods)
      this.dims = { headerW: 640, headerH: 72, headerApex: 22, headerSpacing: 20, podW: 870, podH: 154, podApex: 42, podSpacing: 12 };

      // Hierarchical Match Parameters (Unified Game Mode Defaults)
      this.config = {
        playerCount: 1,
        playerNames: ['', '', '', '', '', ''],
        activePresetIndex: 0,
        presets: [
          {
            id: 'p1',
            name: 'Meditate',
            tagNumber: '001',
            isDefault: true,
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
            id: 'mat_1793327702025',
            name: 'Adventure',
            tagNumber: '002',
            isDefault: true,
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
            id: 'mat_1793370175588',
            name: 'Survival',
            tagNumber: '003',
            isDefault: true,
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

      // Legacy fallback getters for backward compatibility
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

    createPageFrame(id = null) {
      const HexNode = global.HexNode;
      const frame = new HexNode({
        id: id || `settings-frame-${Math.random().toString(36).substring(2, 7)}`, position: { x: 0, y: 0 },
        wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: true,
        style: {
          bgColor: 'rgba(5, 10, 20, 1.0)', bgOpacity: 1.00,
          innerHighlight: { enabled: true, color: '#10f000', sharpEdgeColor: '#10f000', spread: 8, intensity: 0.80, steps: 3 },
          outerHighlight: { enabled: false, color: '#0284c7', blur: 24, intensity: 0.50 }
        }
      });
      if (global.BorderTuningLab?.applyGroupStyle) {
        global.BorderTuningLab.applyGroupStyle(frame, 'group-canvases');
      }
      return frame;
    }

    getActiveFrame() {
      if (this.history && this.history.length > 0) {
        return this.history[this.history.length - 1].frame || this.containerNode;
      }
      return this.containerNode;
    }

    rebuildTopFrame() {
      const top = this.getActiveFrame();
      if (top) this.buildScene(top);
    }

    isAnimating() {
      return !!(this.history?.some(e => e.frame?.animating)
        || this.containerNode?.children?.some(c => typeof c.id === 'string' && c.id.startsWith('settings-frame-') && c.animating));
    }

    _hasOtherOverlayOpen() {
      return !!(global.StatCanvas?.isOpen?.() || global.RoomStatCanvas?.isOpen?.() || global.SigilNookCanvas?.isOpen?.() || global.SigilEmblemStudio?.isOpen?.() || global.TurnConfirmPopup?.isOpen?.());
    }

    isOpen() { return this.active || this.isAnimating(); }

    toggle() {
      if (this.isAnimating()) return;
      if (this.active) { this.close(); }
      else { if (this.isMatchActive || global.GameState?.matchStarted) this.openInGamePause(); else this.openSetupMenu(); }
    }

    openSetupMenu(origin = 'btn-nav-menu', options = {}) {
      if (this.isOpen() || this._hasOtherOverlayOpen()) return;
      if (!this.selectedSavedMatchId && !this.armedDraftId) this.restoreSelectedMatchFromCache?.();
      this.mode = 'setup'; this.history = []; this.open(origin, options);
    }
    openInGamePause(origin = 'btn-nav-menu', options = {}) {
      if (this.isOpen() || this._hasOtherOverlayOpen()) return;
      this.mode = 'pause'; this.open(origin, options);
    }

    open(origin = 'btn-nav-menu', options = {}) {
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
      const rootEntry = {
        title: (this.mode === 'pause' ? 'Pause' : 'Root'),
        renderFn: () => (this.mode === 'pause' ? this.buildPauseScene(rootFrame) : this.renderRootColumn(rootFrame)),
        frame: rootFrame,
        originPos: origin
      };
      this.history.push(rootEntry);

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
      if (!options?.silent && global.AudioSynth?.playClick) global.AudioSynth.playClick();
      global.BoardRenderer?.render?.();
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

    close(onDone) {
      if ((!this.active && !this.containerNode?.visible) || this.isAnimating()) return;
      this.active = false;
      this.activePresetDraft = null;
      this.clearPendingDeletions();
      if (global.GameSettingsRenamePopup?.isOpen?.()) global.GameSettingsRenamePopup.close(true);

      const topEntry = this.history[this.history.length - 1];
      const activeFrame = topEntry?.frame || this.containerNode;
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
      if (global.AudioSynth?.playClick) global.AudioSynth.playClick();
      if (global.TweenOrchestrator?.collapseFrame && activeFrame?.visible) {
        global.TweenOrchestrator.collapseFrame(activeFrame, this._originId || 'btn-nav-menu', {
          onComplete: doCloseCleanup
        });
      } else {
        doCloseCleanup();
      }
    }

    goBack() {
      if (!this.active) return false;
      if (this.isAnimating()) return true;
      if (global.TurnConfirmPopup?.isOpen?.()) { global.TurnConfirmPopup.close(); return true; }
      if (global.GameSettingsRenamePopup?.isOpen?.()) {
        if (typeof global.GameSettingsRenamePopup.cancel === 'function') global.GameSettingsRenamePopup.cancel();
        else global.GameSettingsRenamePopup.close();
        return true;
      }
      if (this.mode === 'pause') { this.close(); return true; }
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
          global.TurnConfirmPopup.open(() => {
            global.HubGameLoader?.unloadCurrentGame?.();
          }, {
            isMenuModal: true,
            promptText: 'Return to Hub?',
            frameColor: '#ff9214',
            isDouble: true
          });
        }
        return true;
      }
      this.close();
      return true;
    }

    formatCopyName(baseName, suffix = ' (Copy)') {
      const cleanBase = String(baseName || 'Preset').trim() || 'Preset';
      const raw = `${cleanBase}${suffix}`;
      const rPop = global.GameSettingsRenamePopup;
      if (!rPop?.clampWeightedName || !rPop?.getWeightedLength) return raw;
      if (rPop.getWeightedLength(raw) <= 30.001) return raw;
      const maxBaseW = Math.max(1, 30.001 - rPop.getWeightedLength(suffix));
      const trimmedBase = rPop.clampWeightedName(cleanBase, maxBaseW).trimEnd();
      return rPop.clampWeightedName(`${trimmedBase}${suffix}`);
    }

    getActiveWorkingPreset() {
      if (this.activePresetDraft?.draftItem) {
        return this.activePresetDraft.draftItem;
      }
      if (this.armedDraftId && this.armedDraftPreset) {
        return this.armedDraftPreset;
      }
      const list = this.config.presets || [];
      const idx = Math.max(0, Math.min(list.length - 1, this.config.activePresetIndex || 0));
      return list[idx] || list[0] || null;
    }
  }

  const instance = new GameSettingsCanvasClass();
  global.GameSettingsCanvasClass = GameSettingsCanvasClass;
  global.GameSettingsCanvas = global.CanvasHub = instance;
  (window.ROLL_CALL = window.ROLL_CALL || new Map()).set('Game_Settings_Canvas', instance);
})(window);
