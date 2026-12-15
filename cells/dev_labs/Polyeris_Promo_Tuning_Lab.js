/**
 * @fileoverview Polyeris/cells/Polyeris_Promo_Tuning_Lab.js - Live Tuning Controller for Promotion Pop-up
 * @description Wires #tab-promo-tuning in the Tuning Drawer to adjust the live in-game
 * Polyeris Promotion Pop-up:
 *   - Independent Emblem size & center-to-center spacing (emblemSize, emblemSpacing)
 *   - Independent Chevron size & center-to-center spacing (chevronSize, chevronSpacing)
 *   - JSON export for codifying tuned defaults
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const DEFAULT_CONFIG = {
    emblemSize: 92,
    emblemSpacing: 408,
    chevronSize: 144,
    chevronSpacing: 562
  };

  const WINNER_DEFAULTS = {
    emblemSize: 48,
    emblemSpacing: 246,
    emblemYOffset: -2
  };

  class PolyerisPromoTuningLabClass {
    constructor() {
      this.audio = null;
      this.drawerLab = null;
      this._initialized = false;
      this._winnerToggleBtn = null;
    }

    _getConfig() {
      if (global.PolyerisMenuAndHUD?.getPromoPopupConfig) {
        return global.PolyerisMenuAndHUD.getPromoPopupConfig();
      }
      if (global.COSMOS_STATE) {
        global.COSMOS_STATE.promoPopupConfig = Object.assign(
          {},
          DEFAULT_CONFIG,
          global.COSMOS_STATE.promoPopupConfig || {}
        );
        return global.COSMOS_STATE.promoPopupConfig;
      }
      return Object.assign({}, DEFAULT_CONFIG);
    }

    _applyPatch(patch) {
      if (global.COSMOS_STATE) {
        global.COSMOS_STATE.promoPopupConfig = Object.assign(
          {},
          DEFAULT_CONFIG,
          global.COSMOS_STATE.promoPopupConfig || {},
          patch
        );
      }
      if (global.PolyerisMenuAndHUD?.setPromoPopupConfig) {
        global.PolyerisMenuAndHUD.setPromoPopupConfig(patch);
      }
    }

    _getWinnerConfig() {
      if (global.PolyerisEndMatch?.getWinnerPopupConfig) {
        return global.PolyerisEndMatch.getWinnerPopupConfig();
      }
      if (global.COSMOS_STATE) {
        global.COSMOS_STATE.winnerPopupConfig = Object.assign(
          {},
          WINNER_DEFAULTS,
          global.COSMOS_STATE.winnerPopupConfig || {}
        );
        return global.COSMOS_STATE.winnerPopupConfig;
      }
      return Object.assign({}, WINNER_DEFAULTS);
    }

    _applyWinnerPatch(patch) {
      if (global.COSMOS_STATE) {
        global.COSMOS_STATE.winnerPopupConfig = Object.assign(
          {},
          WINNER_DEFAULTS,
          global.COSMOS_STATE.winnerPopupConfig || {},
          patch
        );
      }
      if (global.PolyerisEndMatch?.setWinnerPopupConfig) {
        global.PolyerisEndMatch.setWinnerPopupConfig(patch);
      }
    }

    syncWinnerButtonState() {
      const btn = this._winnerToggleBtn;
      if (!btn) return;
      const isOpen = !!global.PolyerisEndMatch?.isPopupOpen?.();
      btn.textContent = isOpen ? '✖ Close Winner Pop-up' : '🏆 Open Winner Pop-up';
      btn.style.borderColor = isOpen ? '#ff9214' : '';
      btn.style.color = isOpen ? '#ff9214' : '';
    }

    _makeSliderRow(labelText, key, min, max, step, opts = {}) {
      const cfg = opts.getConfig ? opts.getConfig() : this._getConfig();
      const defaults = opts.defaults || DEFAULT_CONFIG;
      const prefix = opts.prefix || 'promo';
      const applyFn = opts.applyPatch || ((p) => this._applyPatch(p));

      const row = document.createElement('div');
      row.className = 'slider-row';
      row.style.marginTop = '6px';

      const hdr = document.createElement('div');
      hdr.className = 'slider-header';
      const lbl = document.createElement('span');
      lbl.className = 'slider-label';
      lbl.textContent = labelText;
      const valSpan = document.createElement('span');
      valSpan.className = 'slider-val';
      valSpan.id = `val-${prefix}-${key}`;
      valSpan.textContent = `${cfg[key] ?? defaults[key]} px`;
      hdr.appendChild(lbl);
      hdr.appendChild(valSpan);

      const inp = document.createElement('input');
      inp.type = 'range';
      inp.id = `slider-${prefix}-${key}`;
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(cfg[key] ?? defaults[key]);
      inp.addEventListener('input', () => {
        const num = Number(inp.value);
        valSpan.textContent = `${num} px`;
        applyFn({ [key]: num });
      });

      row.appendChild(hdr);
      row.appendChild(inp);
      return row;
    }

    _addSectionTitle(container, text, topMargin = '14px') {
      const title = document.createElement('div');
      title.className = 'group-title';
      if (topMargin) title.style.marginTop = topMargin;
      title.textContent = text;
      container.appendChild(title);
    }

    init(_dom, audio, drawerLab = null) {
      if (this._initialized) return;
      this.audio = audio || global.AudioSynth;
      this.drawerLab = drawerLab || global.TuningDrawerLab;

      const container = document.getElementById('promo-tuning-controls-container');
      const btnCopy = document.getElementById('btn-copy-promo-tuning-config');
      const pane = document.getElementById('tab-promo-tuning');
      if (!container || !pane) return;

      this._initialized = true;
      container.innerHTML = '';

      this._addSectionTitle(container, '♟️ Promotion Emblems', '0');
      container.appendChild(this._makeSliderRow('Emblem Size', 'emblemSize', 16, 100, 1));
      container.appendChild(this._makeSliderRow('Emblem Spacing', 'emblemSpacing', 120, 680, 2));

      this._addSectionTitle(container, '◀ ▶ Cycling Chevrons');
      container.appendChild(this._makeSliderRow('Chevron Size', 'chevronSize', 32, 200, 1));
      container.appendChild(this._makeSliderRow('Chevron Spacing', 'chevronSpacing', 120, 680, 2));

      this._addSectionTitle(container, '🏆 Polyeris Winner Pop-up');
      const winBtn = document.createElement('button');
      winBtn.id = 'btn-toggle-polyeris-winner-popup';
      winBtn.className = 'hud-btn';
      winBtn.style.width = '100%';
      winBtn.style.justifyContent = 'center';
      winBtn.style.padding = '7px 10px';
      winBtn.style.marginBottom = '8px';
      winBtn.style.fontWeight = '600';
      winBtn.addEventListener('click', () => {
        if (!global.PolyerisEndMatch?.togglePreviewVictoryPopup) {
          this.audio?.playCancel?.();
          global.GameState?.showToast?.('Open Polyeris first to preview the Winner Pop-up');
          return;
        }
        global.PolyerisEndMatch.togglePreviewVictoryPopup();
        this.syncWinnerButtonState();
      });
      this._winnerToggleBtn = winBtn;
      this.syncWinnerButtonState();
      container.appendChild(winBtn);

      const winOpts = {
        prefix: 'winner',
        defaults: WINNER_DEFAULTS,
        getConfig: () => this._getWinnerConfig(),
        applyPatch: (p) => this._applyWinnerPatch(p)
      };
      container.appendChild(this._makeSliderRow('Emblem Size', 'emblemSize', 10, 90, 1, winOpts));
      container.appendChild(this._makeSliderRow('Emblem Spacing', 'emblemSpacing', 80, 640, 2, winOpts));
      container.appendChild(this._makeSliderRow('Emblem Y-Offset', 'emblemYOffset', -90, 60, 1, winOpts));

      pane.addEventListener('keydown', (e) => {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.stopPropagation();
        }
      });

      if (btnCopy) {
        btnCopy.addEventListener('click', () => {
          const text = JSON.stringify({
            promoPopup: this._getConfig(),
            winnerPopup: this._getWinnerConfig()
          }, null, 2);
          if (this.drawerLab?._copyTextWithFeedback) {
            this.drawerLab._copyTextWithFeedback(text, btnCopy, '📋 Promo & Winner Pop-up config copied as JSON!');
          } else if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(text).catch(() => {});
          }
          this.audio?.playClick?.();
        });
      }
    }
  }

  const instance = new PolyerisPromoTuningLabClass();
  global.PolyerisPromoTuningLabClass = PolyerisPromoTuningLabClass;
  global.PolyerisPromoTuningLab = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Promo_Tuning_Lab', instance);
})(typeof window !== 'undefined' ? window : this);
