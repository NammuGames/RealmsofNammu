/**
 * @fileoverview cells/Mobile_Input_Bar.js - Shared Mobile Digital Keyboard Input Bar
 * @description Mirrors Puzzle's floating #nammu-mobile-input-bar above the phone keyboard
 * (visualViewport tracking, ResponsiveViewportAdapter viewport lock/unlock, Done & Cancel buttons)
 * for Nyx, Polyeris, and the shared RoomStatCanvas across all three games.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  class NammuMobileInputBarClass {
    constructor() {
      this._bar = null;
      this._label = null;
      this._input = null;
      this._btnDone = null;
      this._btnCancel = null;
      this._onVvResize = null;
      this._active = false;
      this._onInput = null;
      this._onConfirm = null;
      this._onCancel = null;
      this._uppercase = false;
      this._maxLength = 18;
    }

    isMobileDevice() {
      return typeof window !== 'undefined' && (
        window.matchMedia?.('(pointer: coarse)')?.matches ||
        Math.min(window.innerWidth || 999, window.innerHeight || 999) <= 560
      );
    }

    _ensureBar() {
      if (typeof document === 'undefined') return null;
      if (this._bar) return this._bar;

      const bar = document.createElement('div');
      bar.id = 'nammu-shared-mobile-bar';
      Object.assign(bar.style, {
        position: 'fixed', top: '24%', left: '50%', transform: 'translate(-50%, -50%)',
        zIndex: '10000', display: 'none', alignItems: 'center', gap: '12px',
        width: 'min(580px, 86vw)', boxSizing: 'border-box',
        padding: '12px 16px', borderRadius: '14px',
        background: 'rgba(5, 12, 24, 0.96)', border: '2px solid #10f000',
        boxShadow: '0 8px 28px rgba(0, 0, 0, 0.82), 0 0 18px rgba(16, 240, 0, 0.30)',
        fontFamily: "'Orbitron', 'Inter', sans-serif"
      });

      const lbl = document.createElement('span');
      Object.assign(lbl.style, {
        fontSize: '14px', fontWeight: '700', color: '#38bdf8',
        whiteSpace: 'nowrap', letterSpacing: '0.6px', flexShrink: '0'
      });

      const inp = document.createElement('input');
      inp.id = 'nammu-shared-mobile-input';
      inp.type = 'text';
      inp.autocomplete = 'off';
      inp.spellcheck = false;
      inp.setAttribute('enterkeyhint', 'done');
      Object.assign(inp.style, {
        flex: '1', minWidth: '0', height: '48px', padding: '0 14px',
        borderRadius: '8px', border: '1.5px solid rgba(56, 189, 248, 0.75)',
        background: '#091526', color: '#f8fafc', fontSize: '20px', fontWeight: '600',
        outline: 'none', fontFamily: "'Inter', sans-serif"
      });

      const btnDone = document.createElement('button');
      btnDone.type = 'button';
      btnDone.textContent = 'Done';
      Object.assign(btnDone.style, {
        height: '48px', minWidth: '76px', padding: '0 16px', borderRadius: '8px',
        border: '1.5px solid #10f000', background: 'rgba(16, 240, 0, 0.20)',
        color: '#4ade80', fontSize: '15px', fontWeight: '700',
        cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: '0'
      });
      btnDone.addEventListener('pointerdown', (e) => { e.preventDefault(); });
      btnDone.addEventListener('click', () => { if (this._active) this._onConfirm?.(); });

      const btnCancel = document.createElement('button');
      btnCancel.type = 'button';
      btnCancel.textContent = '✕';
      Object.assign(btnCancel.style, {
        height: '48px', width: '48px', borderRadius: '8px',
        border: '1.5px solid rgba(248, 113, 113, 0.65)', background: 'rgba(248, 113, 113, 0.16)',
        color: '#f87171', fontSize: '18px', fontWeight: '700',
        cursor: 'pointer', flexShrink: '0'
      });
      btnCancel.addEventListener('pointerdown', (e) => { e.preventDefault(); });
      btnCancel.addEventListener('click', () => { if (this._active) this._onCancel?.(); });

      bar.append(lbl, inp, btnDone, btnCancel);
      document.body.appendChild(bar);
      this._bar = bar;
      this._label = lbl;
      this._input = inp;
      this._btnDone = btnDone;
      this._btnCancel = btnCancel;
      return bar;
    }

    _positionBar() {
      const bar = this._bar;
      if (!bar || !this.isMobileDevice()) return;
      const vv = global.visualViewport;
      const fullH = global.ResponsiveViewportAdapter?._lockedCssH || global.innerHeight || 400;
      const fullW = global.ResponsiveViewportAdapter?._lockedCssW || global.innerWidth || 800;
      const visH = (vv && vv.height > 0) ? vv.height : fullH;
      const visW = (vv && vv.width > 0) ? vv.width : fullW;
      const offTop = vv?.offsetTop || 0;
      const offLeft = vv?.offsetLeft || 0;
      const kbOpen = visH < fullH * 0.82;
      const targetY = kbOpen
        ? Math.max(46, Math.min(fullH * 0.30, offTop + visH * 0.5))
        : Math.round(fullH * 0.24);
      const targetX = Math.round(offLeft + visW * 0.5);
      bar.style.top = `${Math.round(targetY)}px`;
      bar.style.left = `${targetX}px`;
      bar.style.width = `${Math.min(580, Math.round(visW * 0.86))}px`;
    }

    open(opts = {}) {
      if (typeof document === 'undefined') return;
      const bar = this._ensureBar();
      const inp = this._input;
      if (!bar || !inp) return;

      this._active = true;
      this._uppercase = !!opts.uppercase;
      this._maxLength = Math.max(1, Number(opts.maxLength) || 18);
      this._onInput = typeof opts.onInput === 'function' ? opts.onInput : null;
      this._onConfirm = typeof opts.onConfirm === 'function' ? opts.onConfirm : null;
      this._onCancel = typeof opts.onCancel === 'function' ? opts.onCancel : null;

      const isMobile = this.isMobileDevice();
      inp.maxLength = this._maxLength;
      inp.autocapitalize = this._uppercase ? 'characters' : 'words';
      inp.placeholder = opts.placeholder || (this._uppercase ? 'CODE' : 'Name');
      if (this._label) {
        this._label.textContent = opts.label || (this._uppercase ? 'ROOM' : 'NAME');
      }

      if (isMobile) {
        global.ResponsiveViewportAdapter?.lockViewportForInput?.();
        Object.assign(bar.style, {
          display: 'flex', transform: 'translate(-50%, -50%)', opacity: '1',
          padding: '12px 16px', border: '2px solid #10f000',
          background: 'rgba(5, 12, 24, 0.96)', pointerEvents: 'auto',
          boxShadow: '0 8px 28px rgba(0, 0, 0, 0.82), 0 0 18px rgba(16, 240, 0, 0.30)'
        });
        this._positionBar();
        if (global.visualViewport && !this._onVvResize) {
          this._onVvResize = () => this._positionBar();
          global.visualViewport.addEventListener('resize', this._onVvResize);
          global.visualViewport.addEventListener('scroll', this._onVvResize);
        }
      } else {
        bar.style.display = 'block';
        Object.assign(bar.style, {
          left: '-9999px', top: '0', width: '2px', height: '2px', opacity: '0.001',
          padding: '0', border: 'none', background: 'transparent', boxShadow: 'none', pointerEvents: 'none'
        });
      }

      const sanitize = (raw) => {
        let v = String(raw || '');
        if (this._uppercase) v = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
        return v.slice(0, this._maxLength);
      };

      inp.value = sanitize(opts.value || '');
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
      };

      try { inp.focus({ preventScroll: true }); } catch { inp.focus(); }
      if (isMobile) setTimeout(() => this._positionBar(), 160);
    }

    close() {
      this._active = false;
      this._onInput = null;
      this._onConfirm = null;
      this._onCancel = null;
      if (global.visualViewport && this._onVvResize) {
        global.visualViewport.removeEventListener('resize', this._onVvResize);
        global.visualViewport.removeEventListener('scroll', this._onVvResize);
        this._onVvResize = null;
      }
      if (this._input) {
        try { this._input.blur(); } catch {}
      }
      if (this._bar) {
        this._bar.style.display = 'none';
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
