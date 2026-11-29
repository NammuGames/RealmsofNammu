/**
 * @fileoverview cells/Hub_Tuning_Lab.js - Hub Branch Titles & Description Canvas Tuning Tab
 * @description Controls all 3 Hub game branch titles (linked to their Description Canvas
 * upper title pods), all 3 description text boxes, and the 3 shared sliders (Width, Height,
 * Mirrored ±Y) driving the linked upper/lower pods across every description canvas, plus JSON export.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const GAMES = [
    { id: 'nyx_nox_nott', label: 'Left Branch — Nyx, Nox, Nott' },
    { id: 'puzzle',       label: 'Center Branch — Puzzle' },
    { id: 'polyeris',     label: 'Right Branch — Polyeris' }
  ];

  const INPUT_STYLE = 'width:100%; padding:6px 8px; border-radius:6px; border:1px solid rgba(56,189,248,0.35); background:rgba(15,23,42,0.85); color:#f8fafc; font-size:12px; box-sizing:border-box; resize:vertical; font-family:inherit;';

  function toSingleLineTitle(raw) {
    return String(raw || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).join(' ');
  }

  class HubTuningLabClass {
    constructor() {
      this.audio = null;
      this.drawerLab = null;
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

    _makeTextareaField(id, labelText, rows, value, onInput) {
      const wrap = document.createElement('div');
      wrap.style.marginTop = '6px';
      const lbl = document.createElement('label');
      lbl.htmlFor = id;
      lbl.style.cssText = 'display:block; font-size:11px; color:#94a3b8; margin-bottom:3px;';
      lbl.textContent = labelText;
      const ta = document.createElement('textarea');
      ta.id = id;
      ta.rows = rows;
      ta.spellcheck = false;
      ta.style.cssText = INPUT_STYLE;
      ta.value = value || '';
      ta.addEventListener('input', () => onInput(ta.value));
      wrap.appendChild(lbl);
      wrap.appendChild(ta);
      return wrap;
    }

    _buildExportPayload() {
      const staging = global.HubLaunchStaging;
      const hub = global.HubCore;
      const layout = staging?.getTitleBarLayout?.() || { width: 864, height: 100, offsetY: 288 };
      const branchTuning = hub?.getBranchTuning?.() || {
        padW: 60, padH: 60, fontSize: 42, textOffsetY: 3, lineSpacing: 48, angleDeg: 60, distance: 360
      };
      const games = {};
      GAMES.forEach((g) => {
        const pCfg = staging?.getGamePreviewConfig?.(g.id) || {};
        const branchTitle = hub?.getBranchTitle?.(g.id) ?? pCfg.upperTitle ?? '';
        games[g.id] = {
          branchTitle,
          upperTitle: pCfg.upperTitle ?? toSingleLineTitle(branchTitle),
          description: pCfg.instructText ?? ''
        };
      });
      return { branchTuning, titleBarLayout: layout, games };
    }

    init(_dom, audio, drawerLab = null) {
      this.audio = audio || global.AudioSynth;
      this.drawerLab = drawerLab || global.TuningDrawerLab;

      const container = document.getElementById('hub-tuning-controls-container');
      const btnCopy = document.getElementById('btn-copy-hub-tuning-config');
      if (!container) return;

      const staging = () => global.HubLaunchStaging;
      const hub = () => global.HubCore;
      const lay = staging()?.getTitleBarLayout?.() || { width: 864, height: 100, offsetY: 288 };
      const bt = hub()?.getBranchTuning?.() || {
        padW: 60, padH: 60, fontSize: 42, textOffsetY: 3, lineSpacing: 48, angleDeg: 60, distance: 360
      };
      container.innerHTML = '';

      // 1. Branch Buttons (Auto-fit to Text + Additive Size, Linked Text, Polar Position)
      const branchTitle = document.createElement('div');
      branchTitle.className = 'group-title';
      branchTitle.textContent = '⬡ Hub Branch Buttons';
      container.appendChild(branchTitle);

      container.appendChild(
        this._makeSliderRow('Width (+Text)', `${bt.padW >= 0 ? '+' : ''}${bt.padW} px`, 'hub-br-padw', -60, 240, 2, bt.padW, (v) => {
          hub()?.setBranchTuning?.({ padW: v });
          return `${v >= 0 ? '+' : ''}${v} px`;
        })
      );
      container.appendChild(
        this._makeSliderRow('Height (+Text)', `${bt.padH >= 0 ? '+' : ''}${bt.padH} px`, 'hub-br-padh', -40, 200, 2, bt.padH, (v) => {
          hub()?.setBranchTuning?.({ padH: v });
          return `${v >= 0 ? '+' : ''}${v} px`;
        })
      );
      container.appendChild(
        this._makeSliderRow('Font Size', `${bt.fontSize} px`, 'hub-br-fsize', 12, 56, 1, bt.fontSize, (v) => {
          hub()?.setBranchTuning?.({ fontSize: v });
          return `${v} px`;
        })
      );
      container.appendChild(
        this._makeSliderRow('Text Y-Offset', `${bt.textOffsetY} px`, 'hub-br-ty', -50, 50, 1, bt.textOffsetY, (v) => {
          hub()?.setBranchTuning?.({ textOffsetY: v });
          return `${v} px`;
        })
      );
      container.appendChild(
        this._makeSliderRow('Line Spacing', `${bt.lineSpacing} px`, 'hub-br-lsp', 12, 72, 1, bt.lineSpacing, (v) => {
          hub()?.setBranchTuning?.({ lineSpacing: v });
          return `${v} px`;
        })
      );
      container.appendChild(
        this._makeSliderRow('Spread Angle', `${bt.angleDeg}°`, 'hub-br-ang', 10, 110, 1, bt.angleDeg, (v) => {
          hub()?.setBranchTuning?.({ angleDeg: v });
          return `${v}°`;
        })
      );
      container.appendChild(
        this._makeSliderRow('Root Distance', `${bt.distance} px`, 'hub-br-dist', 120, 460, 2, bt.distance, (v) => {
          hub()?.setBranchTuning?.({ distance: v });
          return `${v} px`;
        })
      );

      // 2. Shared 3-Slider Upper & Lower Description Pod Geometry
      const podTitle = document.createElement('div');
      podTitle.className = 'group-title';
      podTitle.style.marginTop = '14px';
      podTitle.textContent = '⬡ Description Upper & Lower Pods';
      container.appendChild(podTitle);

      container.appendChild(
        this._makeSliderRow('Pod Width', `${lay.width} px`, 'hub-pod-w', 180, 1160, 2, lay.width, (v) => {
          staging()?.setTitleBarLayout?.({ width: v });
          return `${v} px`;
        })
      );
      container.appendChild(
        this._makeSliderRow('Pod Height', `${lay.height} px`, 'hub-pod-h', 36, 180, 1, lay.height, (v) => {
          staging()?.setTitleBarLayout?.({ height: v });
          return `${v} px`;
        })
      );
      container.appendChild(
        this._makeSliderRow('Mirrored ±Y Position', `${lay.offsetY} px`, 'hub-pod-y', 140, 360, 1, lay.offsetY, (v) => {
          staging()?.setTitleBarLayout?.({ offsetY: v });
          return `${v} px`;
        })
      );

      // 2. Per-Game Linked Branch Title + Description Text Box
      GAMES.forEach((g) => {
        const pCfg = staging()?.getGamePreviewConfig?.(g.id) || {};
        const initBranchTitle = hub()?.getBranchTitle?.(g.id) ?? pCfg.upperTitle ?? '';

        const hdr = document.createElement('div');
        hdr.className = 'group-title';
        hdr.style.marginTop = '14px';
        hdr.textContent = `🌌 ${g.label}`;
        container.appendChild(hdr);

        container.appendChild(
          this._makeTextareaField(`input-hub-title-${g.id}`, 'Title (Branch Button & Canvas Header — newline wraps branch)', 2, initBranchTitle, (val) => {
            hub()?.setBranchTitle?.(g.id, val);
            staging()?.setGamePreviewConfig?.(g.id, { upperTitle: toSingleLineTitle(val) });
          })
        );
        container.appendChild(
          this._makeTextareaField(`input-hub-desc-${g.id}`, 'Description Canvas Text', 3, pCfg.instructText || '', (val) => {
            staging()?.setGamePreviewConfig?.(g.id, { instructText: val });
          })
        );
      });

      if (btnCopy) {
        btnCopy.addEventListener('click', () => {
          const text = JSON.stringify(this._buildExportPayload(), null, 2);
          if (this.drawerLab?._copyTextWithFeedback) {
            this.drawerLab._copyTextWithFeedback(text, btnCopy, '📋 Hub config copied as JSON!');
          } else if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(text).catch(() => {});
          }
          this.audio?.playClick?.();
        });
      }
    }
  }

  const instance = new HubTuningLabClass();
  global.HubTuningLabClass = HubTuningLabClass;
  global.HubTuningLab = instance;
  if (global.ROLL_CALL) global.ROLL_CALL.set('Hub_Tuning_Lab', instance);
})(typeof window !== 'undefined' ? window : this);
