/**
 * @fileoverview cells/ui/Game_Settings_Rename_Popup.js - Sigilverse Rename, Tag-Cascade & Room-Code Modal
 * @description Consolidated single cell (merged 1.0 + 1.1) backed by Hub UIModalKit weighted Sci-Fae length
 * helpers and UIPodFactory styling. Supports 3 modes:
 *   - 'rename': 2-field Preset Name + ### Tag with default-slot guard & cascade-push replacement
 *   - 'roomCode': 4-char uppercase P2P room code entry
 *   - 'singleText': Single-field Match / Player / Save name entry
 */

(function(global) {
  'use strict';

  const DEFAULT_POPUP_CONFIG = {
    height: 100, apex: 32, rowY: 13, ySpacing: 64, topW: 740, bottomW: 180, textSize: 44, textY: 3
  };

  const getFontFamily = () => global.UIPodFactory?.getFontFamily?.() || '"Sci-Fae", "SciFaePseudoScript10", sans-serif';
  const getWeightedLength = (s) => global.UIModalKit ? global.UIModalKit.getWeightedLength(s) : String(s || '').length;
  const clampWeightedName = (s, w) => global.UIModalKit ? global.UIModalKit.clampWeightedName(s, w) : String(s || '');
  const getWideChars = () => global.UIModalKit?.WIDE_CHARS || new Set(['M', 'W', 'X', 'Y', 'Z', 'm', 'w', '#']);
  const getMaxWeight = () => global.UIModalKit?.DEFAULT_MAX_WEIGHT || 30.001;

  class GameSettingsRenamePopupClass {
    constructor() {
      this.active = false; this.mode = 'rename'; this.targetItem = null; this.categoryLabel = 'Preset'; this.defaultNum = 1;
      this.activeField = null; this.rawTagBuffer = null; this.cursorVisible = true; this.cursorInterval = null;
      this.keyHandler = null; this.onDoneCallback = null; this.presetList = null; this._mobileInput = null;
      this.config = Object.assign({}, DEFAULT_POPUP_CONFIG);
    }

    _buildMobileInputOpts() {
      const isRoom = (this.mode === 'roomCode');
      const isTag = (this.mode === 'rename' && this.activeField === 'tag');
      const isNone = (this.mode === 'rename' && !this.activeField);
      const maxW = (this.mode === 'singleText' && this._singleMaxWeight) ? this._singleMaxWeight : getMaxWeight();
      const maxC = (this.mode === 'singleText' && this._singleMaxChars) ? this._singleMaxChars : 0;
      const curTag = this.rawTagBuffer !== null
        ? this.rawTagBuffer
        : String(parseInt(this.targetItem?.tagNumber || this.defaultNum, 10) || '');

      return {
        uppercase: isRoom,
        numericOnly: isTag,
        inputMode: isTag ? 'numeric' : 'text',
        maxLength: isRoom ? 4 : (isTag ? 3 : (maxC > 0 ? maxC : 0)),
        value: isTag ? curTag : (isNone ? '' : (this.targetItem?.name || '')),
        sanitize: isRoom
          ? (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
          : (isTag ? (v) => v.replace(/\D/g, '').slice(0, 3) : (maxC > 0 ? (v) => v.slice(0, maxC) : (v) => clampWeightedName(v, maxW))),
        onInput: (clean) => {
          if (!this.active || !this.targetItem || isNone) return;
          if (isTag) {
            if (this.rawTagBuffer !== clean) {
              this.rawTagBuffer = clean;
              global.AudioSynth?.playClick?.();
              this.triggerRender();
            }
            return;
          }
          if (this.targetItem.name !== clean) {
            this.targetItem.name = clean;
            global.AudioSynth?.playClick?.();
            this.triggerRender();
          }
        },
        onConfirm: () => this.confirm(),
        onCancel: () => this.cancel(),
        onTab: this.mode === 'rename' ? () => this._cycleRenameField() : null,
        onKeyboardChange: () => {
          if (this.frameNode) global.NammuMobileInputBar?.applyPopupOffset?.(this.frameNode, global.HexUIEngine);
          global.BoardRenderer?.render?.();
        }
      };
    }

    _focusMobileInput(refocusOnly = false) {
      if (typeof document === 'undefined' || !this.active) return;
      const bar = global.NammuMobileInputBar;
      if (bar?.open) {
        const opts = this._buildMobileInputOpts();
        if (refocusOnly && bar.refocus) bar.refocus(opts);
        else bar.open(opts);
        this._mobileInput = bar.getInputElement?.() || null;
      }
    }

    _blurMobileInput() {
      global.NammuMobileInputBar?.close?.();
      this._mobileInput = null;
    }

    getWeightedLength(str) { return getWeightedLength(str); }
    clampWeightedName(str, maxWeight = getMaxWeight()) { return clampWeightedName(str, maxWeight); }

    openRoomCode(initialCode = '', onConfirm = null, options = {}) {
      const cleaned = String(initialCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      return this.open({ name: cleaned, tagNumber: '' }, 'Room Code', 1, onConfirm, null, { ...options, mode: 'roomCode' });
    }

    openSingleText(opts = {}) {
      this._singleTitle = opts.title || 'Enter Name';
      this._singlePlaceholder = opts.placeholder || 'Name';
      this._singleMaxWeight = opts.maxWeight || getMaxWeight();
      this._singleMaxChars = opts.maxChars || 0;
      this._requireNonEmpty = !!opts.requireNonEmpty;
      this._allowEmpty = !!opts.allowEmpty;
      const init = this._singleMaxChars > 0
        ? String(opts.initialValue || '').slice(0, this._singleMaxChars)
        : clampWeightedName(opts.initialValue || '', this._singleMaxWeight);
      return this.open({ name: init, tagNumber: '' }, this._singleTitle, 1, opts.onConfirm, null, { ...opts, mode: 'singleText' });
    }

    setConfig(updates) {
      if (!this.config) this.config = Object.assign({}, DEFAULT_POPUP_CONFIG);
      Object.assign(this.config, updates);
      if (this.active) this.triggerRender();
    }

    isOpen() { return this.active || !!(this.frameNode && this.frameNode.animating); }

    getNameButtonOrigin() {
      const engine = global.HexUIEngine;
      const activeFrame = global.GameSettingsCanvas?.getActiveFrame?.();
      const ids = [
        'pod-base-fused-preset-name-btn', 'pod-base-luck-playfield-name', 'pod-base-luck-material-name',
        'pod-base-blight-playfield-name', 'pod-base-blight-material-name', 'pod-base-save-rename'
      ];
      for (const id of ids) {
        const node = activeFrame ? engine?.findNodeById?.(id, activeFrame) : engine?.findNodeById?.(id);
        if (node) return node;
      }
      if (activeFrame?.id === 'settings-frame-Presets') {
        const activeIdx = global.GameSettingsCanvas?.config?.activePresetIndex ?? 0;
        const cardNode = engine?.findNodeById?.(`pod-preset-fused-preset-opt-${activeIdx}`, activeFrame);
        if (cardNode) return cardNode;
      }
      return null;
    }

    getCurrentCandidateTag() {
      let raw = (this.rawTagBuffer !== null) ? this.rawTagBuffer : (this.targetItem?.tagNumber != null ? String(this.targetItem.tagNumber) : null);
      if (raw == null) return '';
      const digits = String(raw).replace(/\D/g, '');
      if (!digits) return '';
      const num = parseInt(digits, 10);
      return isNaN(num) ? '' : String(num).padStart(3, '0').slice(-3);
    }

    isTagDuplicate() {
      const list = this.presetList || global.GameSettingsCanvas?.getCurrentDraft?.()?.list || null;
      if (!Array.isArray(list)) return false;
      const candTag = this.getCurrentCandidateTag();
      if (!candTag) return false;
      const candNum = parseInt(candTag, 10);
      const draft = global.GameSettingsCanvas?.getCurrentDraft?.();
      return list.some(p => {
        if (!p || p === this.targetItem) return false;
        if (draft?.draftItem === this.targetItem && (p === draft.targetItem || p === draft.targetPreset)) return false;
        if (p.id && this.targetItem?.id && p.id === this.targetItem.id) return false;
        const pNum = parseInt(p.tagNumber != null ? p.tagNumber : '', 10);
        return !isNaN(pNum) && pNum === candNum;
      });
    }

    isDefaultSlot(num) {
      if (isNaN(num)) return false;
      if (this.categoryLabel === 'Preset' && num >= 1 && num <= 3) return true;
      return !!this.presetList?.some(p => p.isDefault && parseInt(p.tagNumber, 10) === num);
    }

    finalizeNameInput() {
      if (this.targetItem && !(this.targetItem.name || '').trim()) {
        this.targetItem.name = 'Preset';
      }
    }

    finalizeTagInput() {
      if (this.isTagDuplicate()) return;
      if (this.rawTagBuffer !== null && this.targetItem) {
        const digits = this.rawTagBuffer.replace(/\D/g, '');
        const num = parseInt(digits, 10);
        const val = isNaN(num) ? (this.defaultNum || 1) : num;
        this.targetItem.tagNumber = String(val).padStart(3, '0').slice(-3);
        this.rawTagBuffer = null;
      } else if (this.targetItem && (!this.targetItem.tagNumber || !this.targetItem.tagNumber.trim())) {
        this.targetItem.tagNumber = String(this.defaultNum || 1).padStart(3, '0');
      }
    }

    open(targetItem, categoryLabel = 'Preset', defaultNum = 1, onDone = null, presetList = null, options = {}) {
      if (this.isOpen()) return;
      this.active = true;
      this.mode = (options?.mode === 'roomCode' || options?.mode === 'singleText') ? options.mode : 'rename';
      this.targetItem = (typeof targetItem === 'object' && targetItem) ? targetItem : { name: String(targetItem || 'Preset') };
      this.initialName = this.targetItem.name;
      this.initialTagNumber = this.targetItem.tagNumber;
      this.categoryLabel = categoryLabel;
      this.defaultNum = defaultNum;
      this.onDoneCallback = onDone;
      this.presetList = presetList || global.GameSettingsCanvas?.getCurrentDraft?.()?.list || null;
      this.activeField = (this.mode === 'roomCode') ? 'code' : 'name';
      this.rawTagBuffer = null;
      this.isAddNew = !!(options && (options.isAddNew || options.isNew));
      this.originNode = options?.originNode || options?.originNodeOrId || global.HexUIEngine?.lastClickedNode;

      if (this.mode === 'rename' && !this.targetItem.tagNumber) {
        this.targetItem.tagNumber = String(defaultNum).padStart(3, '0');
      }

      this.cursorVisible = true;
      if (this.cursorInterval) clearInterval(this.cursorInterval);
      this.cursorInterval = setInterval(() => {
        this.cursorVisible = !this.cursorVisible;
        global.BoardRenderer?.render?.();
      }, 450);

      this.bindKeyboard();
      this._focusMobileInput();
      global.AudioSynth?.playClick?.();
      global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
      this.triggerRender();

      if (global.TweenOrchestrator?.expandFrame && this.frameNode) {
        const pf = global.GameSettingsCanvas?.getActiveFrame?.();
        global.TweenOrchestrator.expandFrame(this.frameNode, this.originNode, { parentFrame: pf, concurrentFade: true });
      }
    }

    _cleanupFrame() {
      if (this.frameNode) {
        this.frameNode.visible = false;
        this.frameNode.animating = false;
        if (this.frameNode.parent) this.frameNode.parent.removeChild(this.frameNode);
      }
      const pf = global.GameSettingsCanvas?.getActiveFrame?.();
      if (pf) pf.contentAlpha = 1.0;
      this.triggerRender();
    }

    cancel() {
      if (!this.active || this.frameNode?.animating) return;
      if (this.targetItem) {
        if (this.initialName !== undefined) this.targetItem.name = this.initialName;
        if (this.initialTagNumber !== undefined) this.targetItem.tagNumber = this.initialTagNumber;
      }
      this.rawTagBuffer = null;
      this.active = false;
      this.activeField = null;
      this._blurMobileInput();
      if (this.cursorInterval) { clearInterval(this.cursorInterval); this.cursorInterval = null; }
      this.unbindKeyboard();
      global.AudioSynth?.playClick?.();
      global.UIDeckSync?.syncMaterialsTrayWithGameState?.();

      if (global.TweenOrchestrator?.collapseFrame && this.frameNode && this.frameNode.visible) {
        this.frameNode.animating = true;
        const shrinkTarget = this.isAddNew ? this.originNode : (this.getNameButtonOrigin() || this.originNode);
        global.TweenOrchestrator.collapseFrame(this.frameNode, shrinkTarget, {
          concurrentFade: true,
          getParentFrame: () => global.GameSettingsCanvas?.getActiveFrame?.(),
          onComplete: () => this._cleanupFrame()
        });
      } else {
        this._cleanupFrame();
      }
    }

    close(force = false) {
      if (!this.active || (!force && this.frameNode?.animating)) return;
      const isRoomMode = (this.mode === 'roomCode');
      const isSingleText = (this.mode === 'singleText');
      if (!force && !isRoomMode && !isSingleText) {
        const candNum = parseInt(this.getCurrentCandidateTag(), 10);
        if (this.isDefaultSlot(candNum)) {
          global.AudioSynth?.playDetonateChime?.(1);
          global.GameState?.showToast?.('⚠️ Slots 001, 002, and 003 are reserved for default presets!');
          return;
        }
        if (this.isTagDuplicate()) {
          (global.AudioSynth?.playDetonateChime || global.AudioSynth?.playClick)?.call(global.AudioSynth, 1);
          global.GameState?.showToast?.(`⚠️ #${this.getCurrentCandidateTag()} is already taken in this list!`);
          return;
        }
      }
      if (isRoomMode) {
        this.targetItem.name = String(this.targetItem?.name || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      } else if (isSingleText) {
        const trimmed = (this.targetItem?.name || '').trim();
        if (!force && this._requireNonEmpty && !trimmed) {
          global.AudioSynth?.playDetonateChime?.(1);
          global.GameState?.showToast?.('⚠️ Please enter a match name!');
          this._focusMobileInput?.();
          return;
        }
        this.targetItem.name = trimmed || (this._requireNonEmpty ? '' : (this._singlePlaceholder || 'Match 001'));
      } else {
        this.finalizeNameInput();
        this.finalizeTagInput();
      }
      this.active = false;
      this.activeField = null;
      this._blurMobileInput();
      if (this.cursorInterval) { clearInterval(this.cursorInterval); this.cursorInterval = null; }
      this.unbindKeyboard();
      global.AudioSynth?.playClick?.();
      global.UIDeckSync?.syncMaterialsTrayWithGameState?.();

      if (this.frameNode) this.frameNode.animating = true;
      if (this.isAddNew && global.GameSettingsCanvas) global.GameSettingsCanvas._skipColumnAnimation = true;
      if (typeof this.onDoneCallback === 'function') this.onDoneCallback((isRoomMode || isSingleText) ? this.targetItem?.name : undefined);

      const onDone = () => this._cleanupFrame();
      if (global.TweenOrchestrator?.collapseFrame && this.frameNode && this.frameNode.visible) {
        const shrinkTarget = this.getNameButtonOrigin() || this.originNode;
        global.TweenOrchestrator.collapseFrame(this.frameNode, shrinkTarget, {
          concurrentFade: true,
          getOrigin: () => this.getNameButtonOrigin() || this.originNode,
          getParentFrame: () => global.GameSettingsCanvas?.getActiveFrame?.(),
          onComplete: onDone
        });
      } else {
        onDone();
      }
    }

    applyCascadeAndConfirm(targetNum) {
      const list = this.presetList || global.GameSettingsCanvas?.getCurrentDraft?.()?.list || null;
      const draft = global.GameSettingsCanvas?.getCurrentDraft?.();
      let shiftCount = 0;
      if (Array.isArray(list)) {
        let curr = targetNum;
        const shiftChain = [];
        while (true) {
          const occupied = list.find(p => {
            if (!p || p === this.targetItem) return false;
            if (draft?.draftItem === this.targetItem && (p === draft.targetItem || p === draft.targetPreset)) return false;
            if (p.id && this.targetItem?.id && p.id === this.targetItem.id) return false;
            const pNum = parseInt(p.tagNumber != null ? p.tagNumber : '', 10);
            return !isNaN(pNum) && pNum === curr;
          });
          if (!occupied) break;
          shiftChain.push(occupied);
          curr++;
        }
        shiftCount = shiftChain.length;
        for (let i = shiftChain.length - 1; i >= 0; i--) {
          const item = shiftChain[i];
          const oldNum = parseInt(item.tagNumber, 10) || 0;
          item.tagNumber = String(oldNum + 1).padStart(3, '0').slice(-3);
        }
        global.GameSettingsCanvas?.sortPresetList?.(list);
      }
      if (this.targetItem) this.targetItem.tagNumber = String(targetNum).padStart(3, '0').slice(-3);
      this.rawTagBuffer = null;
      this.close(true);
      if (shiftCount > 0) {
        global.GameState?.showToast?.(`✦ Slot #${String(targetNum).padStart(3, '0')} assigned (pushed ${shiftCount} down)`);
      }
    }

    confirm() {
      if (!this.active) return;
      if (this.mode === 'roomCode') {
        const code = String(this.targetItem?.name || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
        if (code.length < 4) {
          global.AudioSynth?.playDetonateChime?.(1);
          global.GameState?.showToast?.('⚠️ Enter a 4-character Room Code!');
          this._focusMobileInput?.();
          return;
        }
        this.targetItem.name = code;
        this.close(true);
        return;
      }
      if (this.mode === 'singleText') {
        const trimmed = (this.targetItem?.name || '').trim();
        if (this._requireNonEmpty && !trimmed) {
          global.AudioSynth?.playDetonateChime?.(1);
          global.GameState?.showToast?.('⚠️ Please enter a match name!');
          this._focusMobileInput?.();
          return;
        }
        this.targetItem.name = this._allowEmpty
          ? (this._singleMaxChars > 0 ? trimmed.slice(0, this._singleMaxChars) : trimmed)
          : (trimmed || (this._requireNonEmpty ? '' : (this._singlePlaceholder || 'Match 001')));
        this.close(true);
        return;
      }
      this.finalizeNameInput();
      this.finalizeTagInput();
      const candTag = this.getCurrentCandidateTag();
      if (!candTag || parseInt(candTag, 10) === 0) {
        global.GameState?.showToast?.('⚠️ Please enter a valid preset number (1-999)!');
        return;
      }
      const candNum = parseInt(candTag, 10);
      if (this.isDefaultSlot(candNum)) {
        global.AudioSynth?.playDetonateChime?.(1);
        global.GameState?.showToast?.('⚠️ Slots 001, 002, and 003 are reserved for default presets!');
        return;
      }
      if (this.isTagDuplicate()) {
        if (global.TurnConfirmPopup?.open) {
          global.TurnConfirmPopup.open(() => this.applyCascadeAndConfirm(candNum), {
            title: 'Replace Slot', topText: 'Number Slot Is Taken', bottomText: 'Replace?', bottomW: 260, frameColor: '#ff3333'
          });
        } else {
          this.applyCascadeAndConfirm(candNum);
        }
        return;
      }
      this.close();
    }

    triggerRender() {
      if (global.GameSettingsCanvas?.buildScene) global.GameSettingsCanvas.buildScene();
      else global.BoardRenderer?.render?.();
    }

    _cycleRenameField() {
      if (this.mode !== 'rename') return;
      if (this.activeField === 'tag') this.finalizeTagInput();
      this.activeField = (this.activeField === 'name') ? 'tag' : 'name';
      if (this.activeField === 'tag' && this.rawTagBuffer === null) {
        this.rawTagBuffer = String(parseInt(this.targetItem?.tagNumber || this.defaultNum, 10) || '');
      }
      this._focusMobileInput?.(true);
      global.AudioSynth?.playClick?.();
      this.triggerRender();
    }

    bindKeyboard() {
      this.unbindKeyboard();
      const wideChars = getWideChars();
      this.keyHandler = (e) => {
        if (!this.active || !this.targetItem) return;
        if (this._mobileInput && e.target === this._mobileInput) return;
        e.stopPropagation();

        if (e.key === 'Escape') { e.preventDefault(); this.cancel(); return; }
        if (this.mode === 'roomCode') {
          if (e.key === 'Enter') { e.preventDefault(); this.confirm(); }
          else if (e.key === 'Backspace') {
            e.preventDefault();
            this.targetItem.name = (this.targetItem.name || '').slice(0, -1);
            if (this._mobileInput) this._mobileInput.value = this.targetItem.name;
            global.AudioSynth?.playClick?.();
            this.triggerRender();
          } else if (/^[a-zA-Z0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            const cur = (this.targetItem.name || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (cur.length < 4) {
              this.targetItem.name = cur + e.key.toUpperCase();
              if (this._mobileInput) this._mobileInput.value = this.targetItem.name;
              global.AudioSynth?.playClick?.();
              this.triggerRender();
            }
          }
          return;
        }
        if (e.key === 'Tab') { e.preventDefault(); this._cycleRenameField(); return; }
        if (e.key === 'Enter') { e.preventDefault(); this.confirm(); return; }

        if (this.activeField === 'name') {
          const maxW = (this.mode === 'singleText' && this._singleMaxWeight) ? this._singleMaxWeight : getMaxWeight();
          const maxC = (this.mode === 'singleText' && this._singleMaxChars) ? this._singleMaxChars : 0;
          if (e.key === 'Backspace') {
            e.preventDefault();
            this.targetItem.name = (this.targetItem.name || '').slice(0, -1);
            if (this._mobileInput) this._mobileInput.value = this.targetItem.name;
            global.AudioSynth?.playClick?.();
            this.triggerRender();
          } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            const addW = wideChars.has(e.key) ? 1.6 : 1;
            const fits = maxC > 0 ? ((this.targetItem.name || '').length < maxC) : (getWeightedLength(this.targetItem.name) + addW <= maxW);
            if (fits) {
              this.targetItem.name = (this.targetItem.name || '') + e.key;
              if (this._mobileInput) this._mobileInput.value = this.targetItem.name;
              global.AudioSynth?.playClick?.();
              this.triggerRender();
            }
          }
        } else if (this.activeField === 'tag') {
          if (e.key === 'Backspace') {
            e.preventDefault();
            if (this.rawTagBuffer === null) this.rawTagBuffer = String(parseInt(this.targetItem.tagNumber || this.defaultNum, 10) || '');
            this.rawTagBuffer = this.rawTagBuffer.slice(0, -1);
            global.AudioSynth?.playClick?.();
            this.triggerRender();
          } else if (/^[0-9]$/.test(e.key)) {
            e.preventDefault();
            if (this.rawTagBuffer === null) this.rawTagBuffer = e.key;
            else if (this.rawTagBuffer.length < 3) this.rawTagBuffer += e.key;
            global.AudioSynth?.playClick?.();
            this.triggerRender();
          }
        }
      };
      global.addEventListener('keydown', this.keyHandler, true);
    }

    unbindKeyboard() {
      if (this.keyHandler) { global.removeEventListener('keydown', this.keyHandler, true); this.keyHandler = null; }
    }

    buildNode() {
      if (this.frameNode && this.frameNode.animating) return this.frameNode;
      if (!this.active || !this.targetItem) return null;
      const self = this, HexNode = global.HexNode, traits = global.HexTraits;
      if (!HexNode || !traits) return null;

      const isRoomMode = (this.mode === 'roomCode');
      const isSingleText = (this.mode === 'singleText');
      const handleRoomTap = () => {
        const code = String(self.targetItem?.name || '').replace(/[^A-Za-z0-9]/g, '');
        if (code.length >= 4) self.confirm();
        else self._focusMobileInput?.();
      };

      const frame = new HexNode({
        id: 'rename-popup-frame', position: { x: 0, y: 0 }, wBase: 733, hBase: 380, apex: 116, orientation: 'flat',
        style: global.UIPodFactory.makeStyle('#10f000', 'rgba(5, 10, 20, 0.96)', false, 0.96)
      });
      frame.isCustomSized = true;
      frame.addTrait(new traits.ButtonTrait({
        hoverOutline: false, soundClick: false,
        onClick: () => {
          if (isRoomMode) { handleRoomTap(); return; }
          if (isSingleText) { self.confirm(); return; }
          self.finalizeTagInput();
          self.activeField = null;
          self.triggerRender();
        }
      }));

      const cfg = this.config || DEFAULT_POPUP_CONFIG;
      const pH = cfg.height ?? 83, pApex = cfg.apex ?? 24, rowY = cfg.rowY ?? 0;
      const ySpacing = cfg.ySpacing ?? 60, topW = cfg.topW ?? 338, bottomW = cfg.bottomW ?? 338;
      const textSize = cfg.textSize ?? 34, textY = cfg.textY ?? 2;

      const makeSubPod = (id, y, w, baseCol, activeCol, fieldKey, getTxt) => {
        const isFoc = (self.activeField === fieldKey);
        const isDup = (fieldKey === 'tag' && self.isTagDuplicate());
        const col = isDup ? '#ff3333' : (isFoc ? activeCol : baseCol);
        const bgCol = isDup ? 'rgba(35, 12, 16, 1.0)' : (isFoc ? 'rgba(20, 30, 55, 1.0)' : 'rgba(15, 23, 42, 1.0)');
        const pod = new HexNode({
          id, position: { x: 0, y }, wBase: w, hBase: pH, apex: pApex, orientation: 'flat',
          style: {
            bgColor: bgCol, bgOpacity: 1.0,
            innerHighlight: { enabled: true, color: col, sharpEdgeColor: col, spread: isFoc ? 8 : 6, intensity: isFoc ? 0.95 : 0.75, steps: 3 }
          }
        });
        pod.isSidebarButton = true;
        pod.addTrait(new traits.ButtonTrait({
          onClick: () => {
            if (isRoomMode) { handleRoomTap(); return; }
            if (isSingleText) { self._focusMobileInput?.(); return; }
            if (self.activeField === 'tag' && fieldKey !== 'tag') self.finalizeTagInput();
            self.activeField = fieldKey;
            if (fieldKey === 'tag' && self.rawTagBuffer === null) {
              self.rawTagBuffer = String(parseInt(self.targetItem.tagNumber || self.defaultNum, 10) || '');
            }
            self._focusMobileInput?.(true);
            global.AudioSynth?.playClick?.();
            self.triggerRender();
          }
        }));
        pod.addTrait({
          name: `${id}-render`,
          render(ctx) {
            ctx.save();
            ctx.font = `400 ${textSize}px ${getFontFamily()}`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            const rawTxt = getTxt() != null ? String(getTxt()) : '';
            const isPlaceholder = (isRoomMode && fieldKey === 'code' && rawTxt.length === 0);
            const displayTxt = isPlaceholder ? 'xxxx' : rawTxt;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'; ctx.fillText(displayTxt, 0.5, textY + 0.5);
            ctx.fillStyle = isPlaceholder ? 'rgba(148, 163, 184, 0.55)' : (isDup ? '#ff3333' : (isFoc ? '#ffffff' : '#e2e8f0'));
            ctx.fillText(displayTxt, 0, textY);
            if (isFoc && self.cursorVisible) {
              const curX = isPlaceholder ? (ctx.measureText('xxxx').width * 0.5 + 4) : (ctx.measureText(rawTxt).width * 0.5 + 4);
              ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'; ctx.fillText('|', curX + 0.5, textY + 0.5);
              ctx.fillStyle = isDup ? '#ff3333' : '#ffffff'; ctx.fillText('|', curX, textY);
            }
            ctx.restore();
          }
        });
        return pod;
      };

      if (isRoomMode) {
        const curLen = String(this.targetItem?.name || '').length;
        frame.addChild(makeSubPod('rename-sub-top', rowY - ySpacing, topW, '#953ffd', '#953ffd', null, () => 'Enter Room Code'));
        frame.addChild(makeSubPod('rename-sub-btm', rowY + ySpacing, Math.max(bottomW, 240), curLen >= 4 ? '#10f000' : '#3d6eff', curLen >= 4 ? '#4ade80' : '#38bdf8', 'code', () => this.targetItem.name || ''));
      } else if (isSingleText) {
        frame.addChild(makeSubPod('rename-sub-top', rowY - ySpacing, topW, '#953ffd', '#953ffd', null, () => this._singleTitle || 'Enter Name'));
        frame.addChild(makeSubPod('rename-sub-btm', rowY + ySpacing, topW, '#3d6eff', '#38bdf8', 'name', () => this.targetItem.name || ''));
      } else {
        frame.addChild(makeSubPod('rename-sub-top', rowY - ySpacing, topW, '#953ffd', '#c084fc', 'name', () => (self.targetItem.name != null ? self.targetItem.name : '')));
        frame.addChild(makeSubPod('rename-sub-btm', rowY + ySpacing, bottomW, '#3d6eff', '#38bdf8', 'tag', () => (self.activeField === 'tag' && self.rawTagBuffer !== null) ? self.rawTagBuffer : (self.targetItem.tagNumber || '')));
      }

      this.frameNode = frame;
      frame.visible = true;
      global.NammuMobileInputBar?.applyPopupOffset?.(frame);
      return frame;
    }
  }

  const instance = new GameSettingsRenamePopupClass();
  global.GameSettingsRenamePopupClass = GameSettingsRenamePopupClass;
  global.GameSettingsRenamePopup = instance;
  instance.DEFAULT_CONFIG = DEFAULT_POPUP_CONFIG;
  if (global.ROLL_CALL) {
    global.ROLL_CALL.set('Game_Settings_Rename_Popup', instance);
    global.ROLL_CALL.set('Game_Settings_Rename_Popup_1.0', instance);
    global.ROLL_CALL.set('Game_Settings_Rename_Popup_1.1', instance);
  }
})(typeof window !== 'undefined' ? window : this);
