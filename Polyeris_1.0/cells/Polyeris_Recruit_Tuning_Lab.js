/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_Recruit_Tuning_Lab.js - Live Tuning Controller for Recruit Canvas
 * @description Wires #tab-recruit-tuning in the Tuning Drawer to adjust the live in-game
 * Polyeris Recruit / Promotion Canvas:
 *   - Linked Button Size (tileRadius across all 9 slots) & 3x3 Grid Spacing (gridSpacing)
 *   - Name Tag Frame dimensions & position (barWBase, barHBase, barX, barY) with 60-deg locked apex
 *   - Name Tag Text size & position (textSize, textX, textY)
 *   - JSON export for codifying tuned defaults
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const DEFAULT_CONFIG = {
    tileRadius: 120,
    gridSpacing: 228,
    barWBase: 288,
    barHBase: 84,
    barX: 0,
    barY: 104,
    textX: 0,
    textY: 4,
    textSize: 48,
    bardBtnTextSize: 48,
    bardBtnLineSpacing: 54,
    bardBtnTextY: 2
  };

  function computeLockedApex(hBase) {
    return Math.max(4, Math.round(Number(hBase || 0) / (2 * Math.sqrt(3))));
  }

  class PolyerisRecruitTuningLabClass {
    constructor() {
      this.audio = null;
      this.drawerLab = null;
      this._initialized = false;
    }

    _getConfig() {
      if (global.PolyerisRecruitCanvas?.recruitConfig) {
        return global.PolyerisRecruitCanvas.recruitConfig;
      }
      if (global.COSMOS_STATE) {
        global.COSMOS_STATE.recruitCanvasConfig = Object.assign(
          {},
          DEFAULT_CONFIG,
          global.COSMOS_STATE.recruitCanvasConfig || {}
        );
        return global.COSMOS_STATE.recruitCanvasConfig;
      }
      return Object.assign({}, DEFAULT_CONFIG);
    }

    _applyPatch(patch) {
      if (global.COSMOS_STATE) {
        global.COSMOS_STATE.recruitCanvasConfig = Object.assign(
          {},
          DEFAULT_CONFIG,
          global.COSMOS_STATE.recruitCanvasConfig || {},
          patch
        );
      }
      if (global.PolyerisRecruitCanvas?.setRecruitConfig) {
        global.PolyerisRecruitCanvas.setRecruitConfig(patch);
      }
    }

    _makeSliderRow(labelText, key, min, max, step, onAfterChange) {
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
      valSpan.id = `val-recruit-${key}`;
      valSpan.textContent = `${cfg[key] ?? DEFAULT_CONFIG[key]} px`;
      hdr.appendChild(lbl);
      hdr.appendChild(valSpan);

      const inp = document.createElement('input');
      inp.type = 'range';
      inp.id = `slider-recruit-${key}`;
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(cfg[key] ?? DEFAULT_CONFIG[key]);
      inp.addEventListener('input', () => {
        const num = Number(inp.value);
        valSpan.textContent = `${num} px`;
        this._applyPatch({ [key]: num });
        if (onAfterChange) onAfterChange(num);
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

      const container = document.getElementById('recruit-tuning-controls-container');
      const btnCopy = document.getElementById('btn-copy-recruit-tuning-config');
      const pane = document.getElementById('tab-recruit-tuning');
      if (!container || !pane) return;

      this._initialized = true;
      const cfg = this._getConfig();
      container.innerHTML = '';

      this._addSectionTitle(container, '⬡ Buttons & 3x3 Grid', '0');
      container.appendChild(this._makeSliderRow('Button Size (Radius)', 'tileRadius', 40, 160, 1));
      container.appendChild(this._makeSliderRow('Grid Spacing', 'gridSpacing', 90, 340, 1));

      this._addSectionTitle(container, '🏷️ Name Tag Frame (60° Apex)');
      const apexNote = document.createElement('div');
      apexNote.id = 'val-recruit-barApex-locked';
      apexNote.style.cssText = 'font-size:11px; color:#38bdf8; margin:4px 0 8px 0; font-family:monospace;';
      const syncApexNote = (h) => {
        apexNote.textContent = `Apex (Locked 60°): ${computeLockedApex(h)} px`;
      };
      syncApexNote(cfg.barHBase ?? DEFAULT_CONFIG.barHBase);
      container.appendChild(apexNote);

      container.appendChild(this._makeSliderRow('Frame Width', 'barWBase', 60, 320, 1));
      container.appendChild(this._makeSliderRow('Frame Height', 'barHBase', 16, 100, 1, syncApexNote));
      container.appendChild(this._makeSliderRow('Frame X Offset', 'barX', -120, 120, 1));
      container.appendChild(this._makeSliderRow('Frame Y Offset', 'barY', -120, 140, 1));

      this._addSectionTitle(container, '🔤 Name Tag Text');
      container.appendChild(this._makeSliderRow('Text Size', 'textSize', 10, 56, 1));
      container.appendChild(this._makeSliderRow('Text X Offset', 'textX', -100, 100, 1));
      container.appendChild(this._makeSliderRow('Text Y Offset', 'textY', -60, 60, 1));

      this._addSectionTitle(container, '🎵 Bard Rules Button Text');
      container.appendChild(this._makeSliderRow('Text Size', 'bardBtnTextSize', 16, 72, 1));
      container.appendChild(this._makeSliderRow('Line Spacing', 'bardBtnLineSpacing', 16, 96, 1));
      container.appendChild(this._makeSliderRow('Text Y Offset', 'bardBtnTextY', -60, 60, 1));

      // Keep arrow keys inside slider inputs from steering the in-game cursor
      pane.addEventListener('keydown', (e) => {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.stopPropagation();
        }
      });

      if (btnCopy) {
        btnCopy.addEventListener('click', () => {
          const cur = this._getConfig();
          const payload = Object.assign({}, cur, {
            barApexLocked: computeLockedApex(cur.barHBase)
          });
          const text = JSON.stringify(payload, null, 2);
          if (this.drawerLab?._copyTextWithFeedback) {
            this.drawerLab._copyTextWithFeedback(text, btnCopy, '📋 Recruit Canvas config copied as JSON!');
          } else if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(text).catch(() => {});
          }
          this.audio?.playClick?.();
        });
      }
    }
  }

  const instance = new PolyerisRecruitTuningLabClass();
  global.PolyerisRecruitTuningLabClass = PolyerisRecruitTuningLabClass;
  global.PolyerisRecruitTuningLab = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Recruit_Tuning_Lab', instance);
})(typeof window !== 'undefined' ? window : this);
