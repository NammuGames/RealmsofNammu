/**
 * @fileoverview cells/ui_stem/UI_Menu_Shell.js - Shared Hex UI Column-Stack Menu Shell Stem Cell
 * @description Attaches the complete Puzzle/Nyx/Polyeris menu shell lifecycle onto any game menu
 * prototype via UIMenuShell.attachTo(Proto, adapter):
 *   - Container & page-frame lifecycle, column-stack push/pop with expand/collapse tweens
 *   - Sidebar stash/restore, pod-factory delegates, Return-to-Hub confirm & text-input modal hooks
 *   - Shared renderAdvancedNpcColumn(host, blueprint) supporting both multi-toggle & radio personality pages
 */

(function(global) {
  'use strict';

  function attachTo(Proto, adapter = {}) {
    if (!Proto) return;

    const idPrefix = adapter.idPrefix || 'hub';
    const modalFlag = adapter.modalFlag || 'isHubModal';
    const defaultOrigin = adapter.defaultOrigin || `${idPrefix}-l-ret`;
    const podOpts = {
      idPrefix,
      rightFontSize: adapter.rightFontSize || 32
    };

    // --- Core State & Frame Helpers ---
    Proto._initShellState = function() {
      this._uiIdPrefix = idPrefix;
      this._uiModalFlag = modalFlag;
      this.engine = null;
      this.containerNode = null;
      this.listContainer = null;
      this.listTrait = null;
      this.active = false;
      this.mode = 'setup'; // 'setup' | 'pause'
      this.history = [];
      this.dims = Object.assign({}, global.UIPodFactory?.DEFAULT_DIMS || {
        headerW: 640, headerH: 72, headerApex: 22, headerSpacing: 20,
        podW: 870, podH: 154, podApex: 42, podSpacing: 12
      });
      this.leftList = null;
      this.rightList = null;
      this._savedLeft = null;
      this._savedRight = null;
      this._sidebarMode = null;
      this.leftButtons = [];
      this.rightButtons = [];
      this._hubConfirmOpen = false;
      this._confirmModal = null;
      this._textPopup = null;
      this._keyHandler = null;
      this.activePresetDraft = null;
    };

    Proto._ensureContainerNode = function() {
      if (this.containerNode) return;
      this.containerNode = new global.HexNode({
        id: `${idPrefix}-menu-container`,
        position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220,
        orientation: 'flat', clipContent: false,
        style: { bgOpacity: 0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
      });
      this.containerNode.isCustomSized = true;
      this.containerNode.visible = false;
    };

    Proto.createPageFrame = function(id) {
      const style = global.UIPodFactory.makeStyle('#10f000', 'rgba(5, 10, 20, 0.98)', false, 1.0);
      const f = new global.HexNode({
        id: id || `${idPrefix}-frame-${Math.random().toString(36).substring(2, 7)}`,
        position: { x: 0, y: 0 }, wBase: 960, hBase: 800, apex: 220,
        orientation: 'flat', clipContent: true, style
      });
      f.isCustomSized = true;
      f.contentAlpha = 1.0;
      adapter.onCreatePageFrame?.(this, f);
      return f;
    };

    Proto.isOpen = function() { return !!this.active; };
    Proto.isAnimating = function() {
      return !!(this.history?.some(e => e.frame?.animating) || this.getActiveFrame()?.animating);
    };
    Proto.getActiveFrame = function() { return this.history[this.history.length - 1]?.frame || this.containerNode; };
    Proto.rebuildTopFrame = function() {
      const top = this.getActiveFrame();
      if (top) this.buildScene(top);
    };
    Proto.getCurrentPageTitle = function() { return this.history[this.history.length - 1]?.title || ''; };
    Proto._alphaOfFrame = function() { return this.getActiveFrame()?.contentAlpha ?? 1.0; };

    // --- Open / Pause / Close ---
    Proto.openSetupMenu = function(opts = {}) {
      const eng = this.engine || global.HexUIEngine;
      if (!eng || !global.HexNode || !global.HexTraits) return null;
      adapter.beforeOpen?.(this, 'setup', opts);
      this.engine = eng;
      this._ensureContainerNode();
      this.mode = 'setup';
      this.active = true;
      this._hubConfirmOpen = false;
      this._confirmModal = null;
      this._closeTextPopupSilent?.();
      this.containerNode.children = [];

      const rootFrame = this.createPageFrame(`${idPrefix}-frame-root`);
      rootFrame.contentAlpha = opts.initialContentAlpha ?? 1.0;
      this.containerNode.addChild(rootFrame);
      this.history = [{ title: 'Game Menu', renderFn: () => this.renderRootColumn(), frame: rootFrame }];

      if (opts?.initialColumn === 'Lobby' && typeof this.renderLobbyColumn === 'function') {
        rootFrame.visible = false;
        const lobbyFrame = this.createPageFrame(`${idPrefix}-frame-lobby`);
        lobbyFrame.contentAlpha = opts.initialContentAlpha ?? 1.0;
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
      this.syncAll?.();
      return rootFrame;
    };

    Proto.openInGamePause = function(opts = {}) {
      const eng = this.engine || global.HexUIEngine;
      if (!eng || !global.HexNode || !global.HexTraits) return null;
      adapter.beforeOpen?.(this, 'pause', opts);
      this.engine = eng;
      this._ensureContainerNode();
      this.mode = 'pause';
      this.active = true;
      this._hubConfirmOpen = false;
      this._confirmModal = null;
      this._closeTextPopupSilent?.();
      this.containerNode.children = [];

      const frame = this.createPageFrame(`${idPrefix}-frame-pause`);
      this.containerNode.addChild(frame);
      this.history = [{ title: 'Game Paused', renderFn: () => this.buildPauseScene(), frame }];
      this.buildScene(frame);
      eng.setStudioOverlay?.(this.containerNode);
      this.containerNode.visible = true;
      frame.visible = true;
      this.syncAll?.();
      return frame;
    };

    Proto.closeSetupMenu = function(opts = {}) {
      this.clearPendingDeletions?.();
      this.active = false;
      this._hubConfirmOpen = false;
      this._confirmModal = null;
      this.activePresetDraft = null;
      this._closeTextPopupSilent?.();
      adapter.beforeClose?.(this);
      if (this.containerNode && this.engine?.studioOverlay === this.containerNode) {
        this.engine.setStudioOverlay(null);
      }
      if (this.containerNode) {
        this.containerNode.visible = false;
        this.containerNode.children = [];
      }
      this.history = [];
      if (!opts?.keepSync) this.syncAll?.();
    };

    // --- Column Stack Push / Pop / Scene Rebuild ---
    Proto.pushColumn = function(title, renderFn, metadata = {}, originNode = null, options = {}) {
      if (!this.active || this.isAnimating()) return;
      this.clearPendingDeletions?.();
      const cur = this.history[this.history.length - 1];
      if (cur && this.listTrait) {
        cur.scroll = this.listTrait.scrollOffset;
        cur.targetScroll = this.listTrait.targetScrollOffset;
      }
      const origin = originNode || global.HexUIEngine?.lastClickedNode || cur?.originPos || defaultOrigin;
      const originPos = global.TweenOrchestrator?.getOriginPoint?.(origin, cur?.frame?.position?.x || 0, cur?.frame?.position?.y || 0);
      const frameId = adapter.preserveFrameTitleId ? `${idPrefix}-frame-${title}` : `${idPrefix}-frame-${title.replace(/\s+/g, '-').toLowerCase()}`;
      const newFrame = this.createPageFrame(frameId);
      this.containerNode.addChild(newFrame);
      this.history.push(Object.assign({ title, renderFn, frame: newFrame, originPos }, metadata));
      this._nextScroll = 0;
      this._nextTargetScroll = 0;
      this.buildScene(newFrame);

      const shouldSkip = !!(options?.skipAnimation || metadata?.skipAnimation || this._skipColumnAnimation);
      this._skipColumnAnimation = false;
      if (shouldSkip) {
        newFrame.visible = true;
        newFrame.scale = 1.0;
        newFrame.position.x = 0;
        newFrame.position.y = 0;
        newFrame.contentAlpha = 0.0;
        if (cur?.frame) cur.frame.visible = false;
      } else if (global.TweenOrchestrator?.expandFrame && originPos) {
        if (cur?.frame) cur.frame.visible = true;
        global.TweenOrchestrator.expandFrame(newFrame, originPos, {
          onComplete: () => { if (cur?.frame) cur.frame.visible = false; }
        });
      } else {
        newFrame.visible = true;
        if (cur?.frame) cur.frame.visible = false;
      }
      if (!options?.silent) global.AudioSynth?.playClick?.();
      this.syncAll?.();
      adapter.onAfterRender?.(this);
    };

    Proto.popColumn = function(opts = {}) {
      if (!this.active || this.isAnimating()) return;
      const shouldSkip = !!(opts?.skipAnimation || this._skipColumnAnimation);
      this._skipColumnAnimation = false;
      if (!opts?.confirmed) this.clearPendingDeletions?.();
      if (this.history.length > 1) {
        const closing = this.history.pop();
        adapter.onPopColumn?.(this, closing, opts);

        const parent = this.history[this.history.length - 1];
        this._nextScroll = parent?.scroll || 0;
        this._nextTargetScroll = parent?.targetScroll || 0;
        if (parent?.frame) {
          parent.frame.visible = true;
          parent.frame.scale = 1.0;
          parent.frame.contentAlpha = shouldSkip ? 0.0 : 1.0;
          parent.frame.position.x = 0;
          parent.frame.position.y = 0;
          this.buildScene(parent.frame);
        }

        const removeClosing = () => {
          if (closing?.frame) {
            closing.frame.visible = false;
            this.containerNode?.removeChild?.(closing.frame);
          }
        };
        if (!shouldSkip && global.TweenOrchestrator?.collapseFrame && closing?.frame?.visible && closing.originPos) {
          global.TweenOrchestrator.collapseFrame(closing.frame, closing.originPos, { onComplete: removeClosing });
        } else {
          removeClosing();
        }
        if (!shouldSkip && !opts?.silent) global.AudioSynth?.playClick?.();
      }
      this.syncAll?.();
      adapter.onAfterPop?.(this, opts);
    };

    Proto.popToRoot = function(options = {}) {
      if (!this.active || this.isAnimating() || this.history.length <= 1) return;
      while (this.history.length > 2) {
        const mid = this.history.splice(1, 1)[0];
        if (mid?.frame) {
          mid.frame.visible = false;
          this.containerNode?.removeChild?.(mid.frame);
        }
      }
      this.popColumn(options);
      if (this.history[0]?.frame) {
        this.history[0].frame.contentAlpha = 1.0;
        this.buildScene(this.history[0].frame);
      }
    };

    Proto.buildScene = function(targetFrame = null) {
      const frame = targetFrame || this.getActiveFrame();
      if (!frame || (!this.active && !adapter.allowBuildWhenInactive)) return;
      frame.children = [];
      if (this.containerNode) {
        if (typeof adapter.onBuildSceneCleanup === 'function') adapter.onBuildSceneCleanup(this, frame);
        else this.containerNode.children = this.containerNode.children.filter(c => !c[modalFlag]);
      }
      if (this.history.length > 1) this.history[this.history.length - 1].renderFn(frame);
      else if (this.mode === 'pause') this.buildPauseScene(frame);
      else this.renderRootColumn(frame);

      if (this._hubConfirmOpen) this._mountHubConfirmPopup?.();
      else if (this._confirmModal) this._mountConfirmModal?.();
      else if (this._textPopup) this._mountTextPopup?.();
      else adapter.mountExtraModals?.(this, frame);
      adapter.onAfterRender?.(this, frame);
    };

    // --- Sidebar Stash / Restore ---
    Proto._stashExistingSidebars = function() {
      const ls = this.engine?.leftSidebar;
      const rs = this.engine?.rightSidebar;
      if (!this._savedLeft && ls) {
        this._savedLeft = { children: ls.children.slice(), listTrait: ls.getTrait?.('list') || null };
        ls.children.forEach(c => { c.visible = false; });
        ls.children = [];
      }
      if (!this._savedRight && rs) {
        this._savedRight = { children: rs.children.slice(), listTrait: rs.getTrait?.('list') || null };
        rs.children.forEach(c => { c.visible = false; });
        rs.children = [];
      }
    };

    Proto._restoreExistingSidebars = function() {
      const ls = this.engine?.leftSidebar;
      const rs = this.engine?.rightSidebar;
      if (ls && this._savedLeft) {
        ls.children = this._savedLeft.children;
        ls.children.forEach(c => { c.visible = true; });
        if (this._savedLeft.listTrait) ls.addTrait(this._savedLeft.listTrait);
        this._savedLeft = null;
      }
      if (rs && this._savedRight) {
        rs.children = this._savedRight.children;
        rs.children.forEach(c => { c.visible = true; });
        if (this._savedRight.listTrait) rs.addTrait(this._savedRight.listTrait);
        this._savedRight = null;
      }
    };

    // --- Pod Factory Delegates ---
    Proto.setupListContainer = function(targetFrame = null) {
      return global.UIPodFactory.setupListContainer(this, targetFrame, podOpts);
    };
    Proto.renderColumn = function(title, items) {
      return global.UIPodFactory.renderColumn(this, title, items, podOpts);
    };
    Proto.createHeaderPod = function(titleText) {
      return global.UIPodFactory.createHeaderPod(this, titleText, podOpts);
    };
    Proto.createBaseButtonPod = function(item) {
      return global.UIPodFactory.createBaseButtonPod(this, item, podOpts);
    };
    Proto.createPresetNamePod = function(item) {
      return global.UIPodFactory.createPresetNamePod(this, item, podOpts);
    };
    Proto.createFullStepperPod = function(item, isHalf = false) {
      return global.UIPodFactory.createStepperPod(this, item, isHalf, podOpts);
    };

    // --- Shared Return-to-Hub & Single-Text Modals ---
    Proto.openReturnToHubPopup = function() {
      if (!this.active || this._hubConfirmOpen) return;
      this._hubConfirmOpen = true;
      this.buildScene();
      this.syncAll?.();
      global.AudioSynth?.playClick?.();
    };

    Proto.closeReturnToHubPopup = function() {
      if (!this._hubConfirmOpen) return;
      this._hubConfirmOpen = false;
      this.buildScene();
      this.syncAll?.();
      global.AudioSynth?.playCancel?.();
    };

    Proto._mountHubConfirmPopup = function() {
      global.UIModalKit.mountConfirmModal(this.containerNode, {
        idPrefix: `${idPrefix}-hub`,
        modalFlag,
        message: 'Return to Hub?'
      });
    };

    Proto.openConfirmModal = function(opts = {}) {
      if (!this.active || this._confirmModal) return;
      this._confirmModal = {
        message: opts.message || 'Are You Sure?',
        borderColor: opts.borderColor || '#ff3333',
        onConfirm: typeof opts.onConfirm === 'function' ? opts.onConfirm : null
      };
      this.buildScene();
      this.syncAll?.();
      global.AudioSynth?.playClick?.();
    };

    Proto.closeConfirmModal = function(silent = false) {
      if (!this._confirmModal) return;
      this._confirmModal = null;
      this.buildScene();
      this.syncAll?.();
      if (!silent) global.AudioSynth?.playCancel?.();
    };

    Proto.confirmConfirmModal = function() {
      const m = this._confirmModal;
      if (!m) return;
      this._confirmModal = null;
      this.buildScene();
      this.syncAll?.();
      global.AudioSynth?.playClick?.();
      if (typeof m.onConfirm === 'function') m.onConfirm();
    };

    Proto._mountConfirmModal = function() {
      const m = this._confirmModal;
      if (!m) return;
      global.UIModalKit.mountConfirmModal(this.containerNode, {
        idPrefix: `${idPrefix}-cfm`,
        modalFlag,
        message: m.message,
        borderColor: m.borderColor,
        onScrimClick: () => this.closeConfirmModal(),
        onBoxClick: () => this.confirmConfirmModal()
      });
    };

    Proto.renderSetupPauseColumn = function() {
      return renderSetupPauseColumn(this);
    };

    Proto.toggleSetupPause = function(originNode = null) {
      if (!this.active || this.mode !== 'setup' || this.isAnimating()) return;
      if (this._hubConfirmOpen || this._confirmModal || this._textPopup) return;
      const idx = this.history.findIndex(h => h._isSetupPause);
      if (idx >= 0) {
        while (this.history.length > idx + 1) {
          const extra = this.history.pop();
          if (extra?.frame) {
            extra.frame.visible = false;
            this.containerNode?.removeChild?.(extra.frame);
          }
        }
        this.popColumn();
      } else {
        this.pushColumn('Pause', () => this.renderSetupPauseColumn(), { _isSetupPause: true }, originNode);
      }
    };

    Proto.openTextPopup = function({
      title = 'Enter Name', initialValue = '', maxLength = 18,
      uppercase = false, allowEmpty = false, placeholder = '',
      originNode = null, onConfirm = null
    } = {}) {
      this._textPopup = {
        title, value: String(initialValue || '').slice(0, maxLength),
        maxLength, uppercase, allowEmpty, placeholder, originNode, expanded: false, onConfirm
      };
      this._focusTextInput();
      this.buildScene();
      this.syncAll?.();
    };

    Proto._focusTextInput = function() {
      global.UIModalKit.focusTextInput(this, { idPrefix });
    };

    Proto.confirmTextPopup = function() {
      const tp = this._textPopup;
      if (!tp) return;
      const val = String(tp.value || '').trim().slice(0, tp.maxLength || 18);
      if (!val && !tp.allowEmpty) {
        global.AudioSynth?.playCancel?.();
        this._focusTextInput();
        return;
      }
      const cb = tp.onConfirm;
      this._closeTextPopupSilent();
      global.AudioSynth?.playClick?.();
      if (typeof cb === 'function') cb(val);
      this.buildScene();
      this.syncAll?.();
    };

    Proto.cancelTextPopup = function() {
      if (!this._textPopup) return;
      this._closeTextPopupSilent();
      this.buildScene();
      this.syncAll?.();
      global.AudioSynth?.playCancel?.();
    };

    Proto._closeTextPopupSilent = function() {
      global.UIModalKit.closeTextInputSilent(this, { idPrefix });
    };

    Proto._mountTextPopup = function() {
      global.UIModalKit.mountTextPopup(this, { idPrefix, modalFlag });
    };

    Proto.renderVolumeColumn = function(opts = {}) {
      return renderVolumeColumn(this, opts);
    };
  }

  // ==========================================================================
  // SHARED ADVANCED NPC PERSONALITY PAGE RENDERER (Multi-Toggle or Radio)
  // ==========================================================================
  function renderAdvancedNpcColumn(host, blueprint = {}) {
    if (!host) return;
    const ro = !!blueprint.readOnly;
    const title = blueprint.title || 'Advanced NPC';
    const items = [];

    if (blueprint.levelStepper) {
      const ls = blueprint.levelStepper;
      items.push({
        type: 'half_stepper',
        id: ls.id || 'adv-npc-level',
        valText: ls.valText,
        isReadOnly: ro,
        onDelta: (d) => {
          if (ro) return;
          ls.onDelta?.(d);
          global.AudioSynth?.playClick?.();
          host.buildScene?.();
          host.syncAll?.();
        }
      });
    }

    (blueprint.toggles || []).forEach(t => {
      const active = !!t.active;
      items.push({
        type: 'preset_name',
        id: `adv-npc-${t.id}`,
        title: t.label || t.id,
        categoryIndexText: active ? 'ON' : 'OFF',
        color: ro ? '#953ffd' : (active ? '#10f000' : '#3d6eff'),
        leftBorderColor: ro ? '#953ffd' : (t.leftColor || (active ? '#10f000' : '#953ffd')),
        rightBorderColor: ro ? '#953ffd' : (active ? '#10f000' : '#3d6eff'),
        isDoubleBorder: !ro && active && !!blueprint.doubleBorderWhenActive,
        isLockedPurple: ro,
        isReadOnly: ro,
        onClick: ro ? null : () => {
          t.onToggle?.();
          global.AudioSynth?.playClick?.();
          host.buildScene?.();
          host.syncAll?.();
        }
      });
    });

    (blueprint.steppers || []).forEach(st => {
      items.push({
        type: st.half ? 'half_stepper' : 'full_stepper',
        id: `adv-npc-${st.id}`,
        valText: st.valText,
        color: st.color || '#10f000',
        isReadOnly: ro,
        onDelta: (d) => {
          if (ro) return;
          st.onDelta?.(d);
          global.AudioSynth?.playClick?.();
          host.buildScene?.();
          host.syncAll?.();
        }
      });
    });

    host.renderColumn(title, items);
  }

  // ==========================================================================
  // SHARED VOLUME SETTINGS PAGE RENDERER (Music & Sound Full-Steppers ±1 / ±12)
  // ==========================================================================
  function renderVolumeColumn(host, opts = {}) {
    if (!host) return;
    const audio = global.AudioSynth;
    const musicPct = audio?.getMusicVolumePct ? audio.getMusicVolumePct() : 100;
    const soundPct = audio?.getSfxVolumePct ? audio.getSfxVolumePct() : 100;
    const refresh = () => {
      if (typeof opts.onChange === 'function') opts.onChange();
      else {
        host.buildScene?.();
        host.syncAll?.();
      }
    };

    const items = [
      {
        type: 'full_stepper',
        id: 'volume-music',
        outerStep: 12,
        color: '#10f000',
        valText: `Music ${musicPct}%`,
        getValText: () => `Music ${global.AudioSynth?.getMusicVolumePct?.() ?? 100}%`,
        onDelta: (d) => {
          global.AudioSynth?.stepMusicVolume?.(d);
          refresh();
        }
      },
      {
        type: 'full_stepper',
        id: 'volume-sound',
        outerStep: 12,
        color: '#10f000',
        valText: `Sound ${soundPct}%`,
        getValText: () => `Sound ${global.AudioSynth?.getSfxVolumePct?.() ?? 100}%`,
        onDelta: (d) => {
          global.AudioSynth?.stepSfxVolume?.(d, true);
          refresh();
        }
      }
    ];

    if (opts.showConfirmBtn) {
      items.push({
        type: 'base',
        id: 'volume-confirm',
        title: opts.confirmLabel || 'Confirm',
        color: '#10f000',
        onClick: () => {
          if (typeof opts.onConfirm === 'function') opts.onConfirm();
          else host.popColumn?.();
        }
      });
    }

    if (typeof opts.renderColumn === 'function') {
      opts.renderColumn('Volume', items);
    } else if (typeof host.renderColumn === 'function') {
      if (host.renderColumn.length >= 3) host.renderColumn('Volume', true, items);
      else host.renderColumn('Volume', items);
    }
  }

  function renderSetupPauseColumn(host) {
    if (!host) return;
    const items = [
      {
        type: 'base',
        id: 'setup-pause-volume',
        title: 'Volume',
        color: '#10f000',
        onClick: () => host.pushColumn('Volume', () => host.renderVolumeColumn())
      },
      {
        type: 'base',
        id: 'setup-pause-resume',
        title: '▶ Resume',
        color: '#00ff88',
        isDoubleBorder: true,
        onClick: () => host.popColumn()
      }
    ];
    if (typeof host.renderColumn === 'function') {
      if (host.renderColumn.length >= 3) host.renderColumn('Pause', true, items);
      else host.renderColumn('Pause', items);
    }
  }

  const UIMenuShell = {
    attachTo,
    renderAdvancedNpcColumn,
    renderVolumeColumn,
    renderSetupPauseColumn
  };

  global.UIMenuShell = UIMenuShell;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('UI_Menu_Shell', UIMenuShell);
})(typeof window !== 'undefined' ? window : this);
