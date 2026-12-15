/**
 * @fileoverview cells/Mobile_Input_Bar.js - Invisible Digital Keyboard Bridge & OSK Viewport Sensor
 * @description Summons the OS digital keyboard via an invisible focusable <input> (no floating HTML
 * bar or buttons) and detects when the digital keyboard is open so any active HexUI naming pop-up
 * shifts upward by 1/4 of the absolute UI baseline height (-240px in 1920x960 stage coordinates).
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  class NammuMobileInputBarClass {
    constructor() {
      this._input = null;
      this._onSensorChange = null;
      this._timers = [];
      this._active = false;
      this._keyboardOpen = false;
      this._restHeight = 0;
      this._onInput = null;
      this._onConfirm = null;
      this._onCancel = null;
      this._onTab = null;
      this._onKeyboardChange = null;
      this._uppercase = false;
      this._numericOnly = false;
      this._maxLength = 18;
      this._customSanitize = null;
    }

    getInputElement() {
      return this._ensureInput();
    }

    isKeyboardOpen() {
      return !!this._keyboardOpen;
    }

    getPopupOffsetY() {
      if (!this._keyboardOpen) return 0;
      const baseH = global.NAMMU_UI_BASELINE?.height || global.ResponsiveViewportAdapter?.virtualHeight || 960;
      return -Math.round(baseH * 0.25);
    }

    applyPopupOffset(node, engine = null) {
      if (!node) return 0;
      const offsetY = this.getPopupOffsetY();
      node.offsetY = offsetY;
      if (!node.animating) node.position.y = offsetY;
      node.updateTransforms?.();
      engine?.root?.updateTransforms?.();
      return offsetY;
    }

    _shouldLockViewport() {
      if (typeof window === 'undefined') return false;
      return !!(
        ('ontouchstart' in window) ||
        (global.navigator?.maxTouchPoints || 0) > 0 ||
        window.matchMedia?.('(pointer: coarse)')?.matches ||
        Math.min(window.innerWidth || 999, window.innerHeight || 999) <= 900 ||
        global.navigator?.virtualKeyboard
      );
    }

    _ensureInput() {
      if (typeof document === 'undefined') return null;
      if (this._input && document.body?.contains(this._input)) return this._input;
      let inp = document.getElementById('nammu-shared-mobile-input');
      if (!inp) {
        inp = document.createElement('input');
        inp.id = 'nammu-shared-mobile-input';
        inp.type = 'text';
        inp.autocomplete = 'off';
        inp.spellcheck = false;
        inp.setAttribute('enterkeyhint', 'done');
        Object.assign(inp.style, {
          position: 'fixed', top: '8px', left: '8px',
          width: '2px', height: '2px', opacity: '0.001',
          fontSize: '16px', padding: '0', margin: '0', border: '0',
          outline: 'none', background: 'transparent', color: 'transparent',
          caretColor: 'transparent', pointerEvents: 'none', zIndex: '0'
        });
        document.body.appendChild(inp);
      }
      this._input = inp;
      return inp;
    }

    _clearTimers() {
      for (let i = 0; i < this._timers.length; i++) clearTimeout(this._timers[i]);
      this._timers = [];
    }

    _isMobileDevice() {
      if (typeof window === 'undefined') return false;
      const rva = global.ResponsiveViewportAdapter;
      const cssW = rva?.cssWidth || global.innerWidth || 999;
      const cssH = rva?.cssHeight || global.innerHeight || 999;
      return !!(
        rva?.viewportClass === 'compact-landscape' ||
        rva?.viewportClass === 'portrait-locked' ||
        global.matchMedia?.('(pointer: coarse)')?.matches ||
        Math.min(cssW, cssH) <= 560
      );
    }

    _detectKeyboardOpen() {
      if (!this._active || typeof window === 'undefined') return false;
      if (this._isMobileDevice()) return true;
      const vkH = global.navigator?.virtualKeyboard?.boundingRect?.height || 0;
      if (vkH > 40) return true;
      const vv = global.visualViewport;
      const visH = (vv && vv.height > 0) ? vv.height : (global.innerHeight || 0);
      const baseH = Math.max(
        global.ResponsiveViewportAdapter?._lockedCssH || 0,
        this._restHeight || 0
      );
      return !!(baseH > 0 && visH > 0 && visH < baseH * 0.85);
    }

    _syncKeyboardState(forceNotify = false) {
      const next = this._detectKeyboardOpen();
      if (next && this._shouldLockViewport()) {
        global.ResponsiveViewportAdapter?.lockViewportForInput?.();
      }
      if (forceNotify || next !== this._keyboardOpen) {
        this._keyboardOpen = next;
        this._onKeyboardChange?.(next, this.getPopupOffsetY());
      }
    }

    _bindSensor() {
      if (this._onSensorChange || typeof window === 'undefined') return;
      this._onSensorChange = () => this._syncKeyboardState(false);
      global.visualViewport?.addEventListener('resize', this._onSensorChange);
      global.visualViewport?.addEventListener('scroll', this._onSensorChange);
      global.navigator?.virtualKeyboard?.addEventListener?.('geometrychange', this._onSensorChange);
      window.addEventListener('resize', this._onSensorChange);
    }

    _unbindSensor() {
      if (!this._onSensorChange || typeof window === 'undefined') return;
      global.visualViewport?.removeEventListener('resize', this._onSensorChange);
      global.visualViewport?.removeEventListener('scroll', this._onSensorChange);
      global.navigator?.virtualKeyboard?.removeEventListener?.('geometrychange', this._onSensorChange);
      window.removeEventListener('resize', this._onSensorChange);
      this._onSensorChange = null;
    }

    _applyInputConfig(opts = {}) {
      const inp = this._ensureInput();
      if (!inp) return null;

      this._uppercase = !!opts.uppercase;
      this._numericOnly = !!opts.numericOnly;
      this._maxLength = (opts.maxLength === 0) ? 0 : Math.max(1, Number(opts.maxLength) || 18);
      this._customSanitize = typeof opts.sanitize === 'function' ? opts.sanitize : null;
      if (typeof opts.onInput === 'function' || opts.onInput === null) this._onInput = opts.onInput;
      if (typeof opts.onConfirm === 'function' || opts.onConfirm === null) this._onConfirm = opts.onConfirm;
      if (typeof opts.onCancel === 'function' || opts.onCancel === null) this._onCancel = opts.onCancel;
      if (typeof opts.onTab === 'function' || opts.onTab === null) this._onTab = opts.onTab;
      if (typeof opts.onKeyboardChange === 'function') this._onKeyboardChange = opts.onKeyboardChange;

      if (this._maxLength > 0) inp.maxLength = this._maxLength;
      else inp.removeAttribute('maxlength');
      inp.inputMode = opts.inputMode || (this._numericOnly ? 'numeric' : 'text');
      inp.autocapitalize = this._uppercase ? 'characters' : 'words';

      const sanitize = (raw) => {
        if (this._customSanitize) return this._customSanitize(String(raw || ''));
        let v = String(raw || '');
        if (this._numericOnly) v = v.replace(/\D/g, '');
        else if (this._uppercase) v = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
        return this._maxLength > 0 ? v.slice(0, this._maxLength) : v;
      };

      inp.value = sanitize(opts.value !== undefined ? opts.value : '');
      inp.oninput = () => {
        if (!this._active) return;
        const clean = sanitize(inp.value);
        if (inp.value !== clean) inp.value = clean;
        this._onInput?.(clean);
      };
      inp.onkeydown = (e) => {
        if (!this._active) return;
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this._onConfirm?.(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this._onCancel?.(); }
        else if (e.key === 'Tab' && this._onTab) { e.preventDefault(); e.stopPropagation(); this._onTab(); }
      };
      return inp;
    }

    _scheduleSensorChecks() {
      this._clearTimers();
      for (const ms of [80, 220, 450]) {
        this._timers.push(setTimeout(() => {
          if (this._active) this._syncKeyboardState(false);
        }, ms));
      }
    }

    open(opts = {}) {
      if (typeof document === 'undefined') return;
      const wasActive = this._active;
      this._active = true;
      if (!wasActive) {
        if (this._shouldLockViewport()) {
          global.ResponsiveViewportAdapter?.lockViewportForInput?.();
        }
        this._restHeight = Math.max(
          global.ResponsiveViewportAdapter?._lockedCssH || 0,
          global.visualViewport?.height || 0,
          global.innerHeight || 0
        );
      }

      const inp = this._applyInputConfig(opts);
      if (!inp) return;
      this._bindSensor();

      try { inp.focus({ preventScroll: true }); } catch { inp.focus(); }
      this._syncKeyboardState(true);
      this._scheduleSensorChecks();
    }

    refocus(opts = {}) {
      if (!this._active) { this.open(opts); return; }
      const inp = this._applyInputConfig(opts);
      if (!inp) return;
      try { inp.focus({ preventScroll: true }); } catch { inp.focus(); }
      this._scheduleSensorChecks();
    }

    close() {
      this._active = false;
      this._clearTimers();
      this._onInput = null;
      this._onConfirm = null;
      this._onCancel = null;
      this._onTab = null;
      const notifyClose = this._onKeyboardChange;
      this._onKeyboardChange = null;
      this._customSanitize = null;
      this._unbindSensor();
      const wasKbOpen = this._keyboardOpen;
      this._keyboardOpen = false;
      if (wasKbOpen && notifyClose) notifyClose(false, 0);
      if (this._input) {
        try { this._input.blur(); } catch {}
      }
      if (global.ResponsiveViewportAdapter?.unlockViewportForInput) {
        global.ResponsiveViewportAdapter.unlockViewportForInput();
      } else if (typeof window !== 'undefined' && global.ResponsiveViewportAdapter?.syncViewport) {
        setTimeout(() => global.ResponsiveViewportAdapter.syncViewport(), 120);
        setTimeout(() => global.ResponsiveViewportAdapter.syncViewport(), 420);
      }
    }
  }

  const instance = new NammuMobileInputBarClass();
  global.NammuMobileInputBarClass = NammuMobileInputBarClass;
  global.NammuMobileInputBar = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Mobile_Input_Bar', instance);
})(typeof window !== 'undefined' ? window : this);
