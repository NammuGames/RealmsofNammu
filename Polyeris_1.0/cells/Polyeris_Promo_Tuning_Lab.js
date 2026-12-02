/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Promo_Tuning_Lab.js - Live Tuning Controller for Promotion Pop-up
 * @description Wires #tab-promo-tuning in the Tuning Drawer to adjust the live in-game
 * Polyeris Promotion Pop-up:
 *   - Independent Emblem size & center-to-center spacing (emblemSize, emblemSpacing)
 *   - Independent Chevron size & center-to-center spacing (chevronSize, chevronSpacing)
 *   - JSON export for codifying tuned defaults
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const DEFAULT_CONFIG = {
    emblemSize: 92,
    emblemSpacing: 386,
    chevronSize: 144,
    chevronSpacing: 562
  };

  class PolyerisPromoTuningLabClass {
    constructor() {
      this.audio = null;
      this.drawerLab = null;
      this._initialized = false;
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

    _makeSliderRow(labelText, key, min, max, step) {
      const cfg = this._getConfig();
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
      valSpan.id = `val-promo-${key}`;
      valSpan.textContent = `${cfg[key] ?? DEFAULT_CONFIG[key]} px`;
      hdr.appendChild(lbl);
      hdr.appendChild(valSpan);

      const inp = document.createElement('input');
      inp.type = 'range';
      inp.id = `slider-promo-${key}`;
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(cfg[key] ?? DEFAULT_CONFIG[key]);
      inp.addEventListener('input', () => {
        const num = Number(inp.value);
        valSpan.textContent = `${num} px`;
        this._applyPatch({ [key]: num });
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

      pane.addEventListener('keydown', (e) => {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.stopPropagation();
        }
      });

      if (btnCopy) {
        btnCopy.addEventListener('click', () => {
          const text = JSON.stringify(this._getConfig(), null, 2);
          if (this.drawerLab?._copyTextWithFeedback) {
            this.drawerLab._copyTextWithFeedback(text, btnCopy, '📋 Promotion Pop-up config copied as JSON!');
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
