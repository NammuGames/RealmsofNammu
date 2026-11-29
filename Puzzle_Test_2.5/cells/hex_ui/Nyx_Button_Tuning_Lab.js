/**
 * @fileoverview Puzzle_Test_2.5/cells/hex_ui/Nyx_Button_Tuning_Lab.js - Nyx Right-Sidebar Button Tuning Tab
 * @description Attaches live Tuning Drawer sliders for each Nyx in-match right-sidebar button's
 * line spacing and Y-offset, shared mirrored component size & X-offset for Turn/P# Cap,
 * and JSON clipboard export via TuningDrawerLab.
 * Strictly adheres to the 500-line hard cap and modular architecture.
 */

(function(global) {
  'use strict';

  const BUTTON_DEFS = [
    { key: 'turn',   label: 'Turn P#',  lineSpacing: 36, yOffset: 3 },
    { key: 'cap',    label: 'P# Cap:',  lineSpacing: 36, yOffset: 3 },
    { key: 'capreq', label: 'Capture',  lineSpacing: 42, yOffset: 9 },
    { key: 'align',  label: 'Align',    lineSpacing: 42, yOffset: 9 },
    { key: 'place',  label: 'Place',    lineSpacing: 36, yOffset: 3 },
    { key: 'end',    label: 'End Turn', lineSpacing: 36, yOffset: 0 }
  ];

  function createDefaultTuning(baseSp = 36) {
    const buttons = {};
    BUTTON_DEFS.forEach(b => {
      buttons[b.key] = { lineSpacing: b.lineSpacing || baseSp, yOffset: b.yOffset || 0 };
    });
    return { buttons, components: { size: 20, xOffset: 46 } };
  }

  class NyxButtonTuningLabClass {
    constructor() {
      this.state = null;
      this.audio = null;
      this.drawerLab = null;
    }

    ensureConfig() {
      const cs = this.state || global.COSMOS_STATE || (global.COSMOS_STATE = {});
      const baseSp = cs.sidebarBtnLineSpacing || 36;
      if (!cs.nyxButtonTuning) {
        cs.nyxButtonTuning = createDefaultTuning(baseSp);
      } else {
        cs.nyxButtonTuning.buttons = cs.nyxButtonTuning.buttons || {};
        BUTTON_DEFS.forEach(b => {
          const cur = cs.nyxButtonTuning.buttons[b.key];
          if (!cur) cs.nyxButtonTuning.buttons[b.key] = { lineSpacing: b.lineSpacing || baseSp, yOffset: b.yOffset || 0 };
          else {
            if (typeof cur.lineSpacing !== 'number') cur.lineSpacing = b.lineSpacing || baseSp;
            if (typeof cur.yOffset !== 'number') cur.yOffset = b.yOffset || 0;
          }
        });
        cs.nyxButtonTuning.components = Object.assign({ size: 20, xOffset: 46 }, cs.nyxButtonTuning.components || {});
      }
      return cs.nyxButtonTuning;
    }

    _makeSliderRow(labelText, valText, idPrefix, min, max, step, value, onInput) {
      const row = document.createElement('div');
      row.className = 'slider-row';
      row.style.marginTop = '6px';

      const header = document.createElement('div');
      header.className = 'slider-header';
      const lbl = document.createElement('span');
      lbl.className = 'slider-label';
      lbl.textContent = labelText;
      const valSpan = document.createElement('span');
      valSpan.className = 'slider-val';
      valSpan.id = `val-${idPrefix}`;
      valSpan.textContent = valText;
      header.appendChild(lbl);
      header.appendChild(valSpan);

      const input = document.createElement('input');
      input.type = 'range';
      input.id = `slider-${idPrefix}`;
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(value);
      input.addEventListener('input', () => {
        const num = Number(input.value);
        valSpan.textContent = onInput(num);
      });

      row.appendChild(header);
      row.appendChild(input);
      return row;
    }

    init(state, _dom, audio, drawerLab = null) {
      this.state = state || global.COSMOS_STATE;
      this.audio = audio || global.AudioSynth;
      this.drawerLab = drawerLab || global.TuningDrawerLab;

      const container = document.getElementById('nyx-buttons-controls-container');
      const btnCopy = document.getElementById('btn-copy-nyx-buttons-config');
      if (!container) return;

      const cfg = this.ensureConfig();
      container.innerHTML = '';

      BUTTON_DEFS.forEach((b, idx) => {
        const entry = cfg.buttons[b.key];
        const title = document.createElement('div');
        title.className = 'group-title';
        if (idx > 0) title.style.marginTop = '14px';
        title.textContent = `✦ ${b.label}`;
        container.appendChild(title);

        container.appendChild(
          this._makeSliderRow('Line Spacing', `${entry.lineSpacing} px`, `nyx-btn-${b.key}-sp`, 14, 72, 1, entry.lineSpacing, (v) => {
            entry.lineSpacing = v;
            return `${v} px`;
          })
        );
        container.appendChild(
          this._makeSliderRow('Text Y-Offset', `${entry.yOffset} px`, `nyx-btn-${b.key}-y`, -40, 40, 1, entry.yOffset, (v) => {
            entry.yOffset = v;
            return `${v} px`;
          })
        );
      });

      const compTitle = document.createElement('div');
      compTitle.className = 'group-title';
      compTitle.style.marginTop = '14px';
      compTitle.textContent = '◈ Shared Flanking Components (Turn & Cap)';
      container.appendChild(compTitle);

      container.appendChild(
        this._makeSliderRow('Component Size', `${cfg.components.size} px`, 'nyx-comp-size', 6, 36, 1, cfg.components.size, (v) => {
          cfg.components.size = v;
          return `${v} px`;
        })
      );
      container.appendChild(
        this._makeSliderRow('Mirrored ±X Offset', `${cfg.components.xOffset} px`, 'nyx-comp-x', 16, 96, 1, cfg.components.xOffset, (v) => {
          cfg.components.xOffset = v;
          return `${v} px`;
        })
      );

      if (btnCopy) {
        btnCopy.addEventListener('click', () => {
          const text = JSON.stringify(this.ensureConfig(), null, 2);
          if (this.drawerLab?._copyTextWithFeedback) {
            this.drawerLab._copyTextWithFeedback(text, btnCopy, '📋 Nyx button config copied as JSON!');
          } else if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(text).catch(() => {});
          }
          this.audio?.playClick?.();
        });
      }
    }
  }

  const instance = new NyxButtonTuningLabClass();
  global.NyxButtonTuningLabClass = NyxButtonTuningLabClass;
  global.NyxButtonTuningLab = instance;
  if (global.ROLL_CALL) global.ROLL_CALL.set('Nyx_Button_Tuning_Lab', instance);
})(typeof window !== 'undefined' ? window : this);
