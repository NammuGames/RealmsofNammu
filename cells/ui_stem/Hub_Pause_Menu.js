/**
 * @fileoverview cells/ui_stem/Hub_Pause_Menu.js - Sidebar-Less Cosmic Hub Pause Menu Overlay
 * @description Opens from the Hub's straight-down "Menu" branch over Cosmic_Domain_Warp with no sidebars:
 *   - Root "Menu" page: Volume, dormant Donations, and basic Confirm button.
 *   - Sub-page "Volume": Shared UIMenuShell.renderVolumeColumn (Music & Sound full-steppers ±1 / ±12 + Confirm).
 *   - Dismissible via Confirm, ESC, or clicking outside on the dark scrim.
 */
(function(global) {
  'use strict';

  class HubPauseMenuClass {
    constructor() {
      this._initShellState();
      this._hubCore = null;
      this._originNode = null;
      this._scrimNode = null;
      this._hubKeyHandler = null;
    }

    isOpen() {
      return !!(this.active || this.isAnimating());
    }

    syncScale() {
      if (!this.containerNode) return;
      const eng = this.engine || global.HexUIEngine;
      const vw = eng?.viewWidth || window.innerWidth || 1280;
      const vh = eng?.viewHeight || window.innerHeight || 720;
      this.containerNode.scale = Math.min(1.0, (vw * 0.94) / 1400, (vh * 0.94) / 800);
    }

    _setHubButtonsLocked(hubCore, locked) {
      const setLocked = (n) => {
        const b = n?.getTrait?.('button');
        if (b) b.disabled = locked;
      };
      setLocked(hubCore?.rootNode);
      hubCore?.branchNodes?.forEach(setLocked);
    }

    _bindKeys() {
      this._unbindKeys();
      this._hubKeyHandler = (e) => {
        if (!this.active || this.isAnimating()) return;
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.goBack();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          this.goBack();
        }
      };
      window.addEventListener('keydown', this._hubKeyHandler, true);
    }

    _unbindKeys() {
      if (this._hubKeyHandler) {
        window.removeEventListener('keydown', this._hubKeyHandler, true);
        this._hubKeyHandler = null;
      }
    }

    open(hubCore, originNode) {
      if (this.active || this.isAnimating()) return;
      const stageNode = hubCore?.stageNode;
      const engine = hubCore?.ctx?.engine || global.HexUIEngine;
      const { HexNode, HexTraits } = global;
      if (!stageNode || !engine || !HexNode || !HexTraits) return;

      this.engine = engine;
      this._hubCore = hubCore;
      this._originNode = originNode || 'hub-branch-menu';
      this.mode = 'setup';
      this.active = true;
      this._setHubButtonsLocked(hubCore, true);

      const self = this;
      const scrim = new HexNode({
        id: 'hub-pause-menu-scrim',
        position: { x: 0, y: 0 },
        wBase: 3200,
        hBase: 2000,
        apex: 0,
        orientation: 'flat',
        style: { bgColor: '#000000', bgOpacity: 0.52, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
      });
      scrim.addTrait(new HexTraits.ButtonTrait({
        hoverOutline: false,
        soundClick: false,
        onClick: () => { if (!self.isAnimating()) self.goBack(); }
      }));

      this._ensureContainerNode();
      this.containerNode.visible = true;
      this.containerNode.children = [];
      this.history = [];

      const rootFrame = this.createPageFrame('hub-menu-frame-root');
      this.containerNode.addChild(rootFrame);
      this.history.push({
        title: 'Menu',
        renderFn: () => this.renderRootColumn(),
        frame: rootFrame,
        originPos: this._originNode
      });
      this.buildScene(rootFrame);

      stageNode.addChild(scrim);
      stageNode.addChild(this.containerNode);
      this.syncScale();
      stageNode.updateTransforms();
      this._scrimNode = scrim;
      this._bindKeys();

      if (global.TweenOrchestrator?.expandFrame) {
        global.TweenOrchestrator.expandFrame(rootFrame, this._originNode);
      } else {
        rootFrame.visible = true;
      }
      engine.foregroundRoot?.updateTransforms?.();
    }

    goBack() {
      if (!this.active || this.isAnimating()) return;
      if (this.history.length > 1) {
        this.popColumn();
        return;
      }
      this.close();
    }

    close(onDone) {
      if (!this.active || this.isAnimating()) return;
      this.active = false;
      this._unbindKeys();
      const hubCore = this._hubCore;
      const stageNode = hubCore?.stageNode;
      const scrim = this._scrimNode;
      const container = this.containerNode;
      const activeFrame = this.getActiveFrame();
      const origin = this._originNode || 'hub-branch-menu';

      const finishClose = () => {
        if (scrim?.parent === stageNode) stageNode.removeChild(scrim);
        if (container?.parent === stageNode) stageNode.removeChild(container);
        if (container) {
          container.visible = false;
          container.children = [];
        }
        this._scrimNode = null;
        this.history = [];
        if (hubCore) {
          hubCore.stage = 'idle_crown';
          this._setHubButtonsLocked(hubCore, false);
        }
        if (typeof onDone === 'function') onDone();
      };

      global.AudioSynth?.playClick?.();
      if (global.TweenOrchestrator?.collapseFrame && activeFrame?.visible) {
        global.TweenOrchestrator.collapseFrame(activeFrame, origin, { onComplete: finishClose });
      } else {
        finishClose();
      }
    }

    renderRootColumn() {
      const self = this;
      this.renderColumn('Menu', [
        {
          type: 'base',
          id: 'hub-volume',
          title: 'Volume',
          color: '#10f000',
          onClick: () => {
            self.pushColumn('Volume', () => self.renderVolumeColumn({
              showConfirmBtn: true,
              confirmLabel: 'Confirm',
              onConfirm: () => self.popColumn()
            }));
          }
        },
        {
          type: 'base',
          id: 'hub-donations',
          title: 'Donations',
          color: '#953ffd',
          ghost: true,
          isReadOnly: true
        },
        {
          type: 'base',
          id: 'hub-confirm',
          title: 'Confirm',
          color: '#10f000',
          onClick: () => self.close()
        }
      ]);
    }
  }

  const Proto = HubPauseMenuClass.prototype;
  global.UIMenuShell?.attachTo?.(Proto, {
    idPrefix: 'hub-menu',
    modalFlag: 'isHubMenuModal',
    defaultOrigin: 'hub-branch-menu',
    onCreatePageFrame(_self, frame) {
      if (global.HexTraits?.ButtonTrait) {
        frame.addTrait(new global.HexTraits.ButtonTrait({ hoverOutline: false, soundClick: false }));
      }
    },
    onAfterRender(self) {
      self._hubCore?.stageNode?.updateTransforms?.();
      self.engine?.foregroundRoot?.updateTransforms?.();
    }
  });

  const instance = new HubPauseMenuClass();
  global.HubPauseMenuClass = HubPauseMenuClass;
  global.HubPauseMenu = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Hub_Pause_Menu', instance);
})(typeof window !== 'undefined' ? window : this);
