/**
 * @fileoverview cells/cheto/Cheto_Tuning_Lab.js - Tuning Drawer Controller for CheTo Studio
 * @description Wires the #tab-cheto-studio Tuning Drawer tab:
 *   - Top button to open/close Cheto_Studio_Canvas
 *   - Base player-shape cycler (Triangle..Circle), Pointy/Flat orientation toggle, per-shape size
 *   - Shared emblem circle size, 6-color border & fill selectors, unified player/symbol fill opacities
 *   - Dynamic per-piece internal shape controls (y, z for mirrored, w, h, reg lock, cut, slant for triangles)
 *   - Shorthand JSON clipboard export
 * Adheres strictly to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  class ChetoTuningLabClass {
    constructor() {
      this.dom = null;
      this.audio = null;
      this._initialized = false;
    }

    init(dom, audio) {
      if (this._initialized) return;
      this.dom = dom;
      this.audio = audio || global.AudioSynth;

      const pane = document.getElementById('tab-cheto-studio');
      if (!pane || !global.ChetoData) return;

      this._initialized = true;
      this._bindStudioToggle();
      this._bindBardModeToggle();
      this._bindBaseShapeControls();
      this._bindGlobalStyleControls();
      this._buildColorPickers();
      this._buildPieceSelector();
      this._renderSelectedPieceControls();
      this._bindCopyButton();
      this._initBardRulesControls();
      this._bindTabArrowControls(pane);
    }

    _bindTabArrowControls(pane) {
      if (!pane) return;
      pane.addEventListener('pointerdown', (e) => {
        const ctrl = e.target?.closest?.('input, button, select, textarea');
        if (ctrl && typeof ctrl.focus === 'function') {
          ctrl.focus({ preventScroll: true });
        }
      });

      pane.addEventListener('keydown', (e) => {
        const key = e.key;
        const isArrow = (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown');
        if (!isArrow) return;

        const tgt = e.target;
        if (!tgt) return;

        // Always keep window-level game hotkeys from hijacking arrow keys in this tab
        e.stopPropagation();

        if (tgt.tagName === 'TEXTAREA' || tgt.tagName === 'INPUT') {
          // Native <input type="range"> steps by `step` (1 or 0.01); textarea moves caret
          return;
        }

        if (tgt.tagName === 'BUTTON') {
          const delta = (key === 'ArrowRight' || key === 'ArrowUp') ? 1 : -1;
          const grid = tgt.closest('#cheto-color-grid, #cheto-piece-selector');
          if (grid) {
            const btns = Array.from(grid.querySelectorAll('button'));
            const idx = btns.indexOf(tgt);
            if (idx >= 0 && btns.length > 0) {
              e.preventDefault();
              const nextBtn = btns[(idx + delta + btns.length) % btns.length];
              nextBtn.click();
              nextBtn.focus({ preventScroll: true });
            }
            return;
          }
          if (tgt.id === 'btn-cheto-base-prev' || tgt.id === 'btn-cheto-base-next') {
            e.preventDefault();
            const targetBtn = document.getElementById(delta > 0 ? 'btn-cheto-base-next' : 'btn-cheto-base-prev');
            targetBtn?.click();
            tgt.focus({ preventScroll: true });
            return;
          }
          if (tgt.id === 'btn-cheto-base-orient') {
            e.preventDefault();
            tgt.click();
            tgt.focus({ preventScroll: true });
          }
        }
      });
    }

    _clickSfx() {
      if (this.audio?.playClick) this.audio.playClick();
    }

    _bindStudioToggle() {
      const btn = document.getElementById('btn-cheto-toggle-studio');
      const studio = global.ChetoStudioCanvas;
      if (!btn || !studio) return;

      const syncBtn = (isOpen) => {
        btn.textContent = isOpen ? '✕ Close Cheto Studio' : '♟️ Open Cheto Studio';
        btn.classList.toggle('active', !!isOpen);
      };

      studio.onStateChange(syncBtn);
      syncBtn(studio.isOpen());

      btn.addEventListener('click', () => {
        studio.toggle();
      });
    }

    _bindBardModeToggle() {
      const btn = document.getElementById('btn-cheto-bard-mode');
      const data = global.ChetoData;
      if (!btn || !data) return;

      const syncBtn = (on) => {
        btn.textContent = on ? '🎵 Bard Mode: ON' : '🎵 Bard Mode: OFF';
        btn.classList.toggle('active', !!on);
      };

      syncBtn(data.config.bardMode);

      btn.addEventListener('click', () => {
        const next = data.toggleBardMode();
        syncBtn(next);
        this._renderSelectedPieceControls();
        this._clickSfx();
      });
    }

    _bindBaseShapeControls() {
      const data = global.ChetoData;
      const btnPrev = document.getElementById('btn-cheto-base-prev');
      const btnNext = document.getElementById('btn-cheto-base-next');
      const lblShape = document.getElementById('lbl-cheto-base-shape');
      const btnOrient = document.getElementById('btn-cheto-base-orient');
      const sliderSize = document.getElementById('slider-cheto-base-size');
      const valSize = document.getElementById('val-cheto-base-size');
      const rowOcto = document.getElementById('row-cheto-octogram-inner');
      const sliderOcto = document.getElementById('slider-cheto-octogram-inner');
      const valOcto = document.getElementById('val-cheto-octogram-inner');

      const syncBaseUI = () => {
        const meta = data.getBaseMeta(data.config.activeBaseShape);
        if (lblShape) lblShape.textContent = meta.label;
        if (btnOrient) {
          const isPointy = data.config.baseOrientation === 'pointy';
          btnOrient.textContent = isPointy ? '▲ Pointy Top' : '▬ Flat Top';
          btnOrient.style.opacity = meta.key === 'circle' ? '0.5' : '1';
        }
        const sz = data.getActiveBaseSize();
        if (sliderSize) sliderSize.value = sz;
        if (valSize) valSize.textContent = `${Math.round(sz * 100)}%`;
        if (rowOcto) rowOcto.style.display = meta.key === 'octogram' ? '' : 'none';
        const oir = data.getOctogramInnerRatio ? data.getOctogramInnerRatio() : (data.config.octogramInnerRatio ?? 0.45);
        if (sliderOcto) sliderOcto.value = oir;
        if (valOcto) valOcto.textContent = `${Math.round(oir * 100)}%`;
      };

      if (btnPrev) btnPrev.addEventListener('click', () => {
        data.cycleBaseShape(-1);
        syncBaseUI();
        this._clickSfx();
      });

      if (btnNext) btnNext.addEventListener('click', () => {
        data.cycleBaseShape(1);
        syncBaseUI();
        this._clickSfx();
      });

      if (btnOrient) btnOrient.addEventListener('click', () => {
        data.toggleBaseOrientation();
        syncBaseUI();
        this._clickSfx();
      });

      if (sliderSize) sliderSize.addEventListener('input', () => {
        const v = data.setActiveBaseSize(parseFloat(sliderSize.value));
        if (valSize) valSize.textContent = `${Math.round(v * 100)}%`;
      });

      if (sliderOcto) sliderOcto.addEventListener('input', () => {
        const v = data.setOctogramInnerRatio
          ? data.setOctogramInnerRatio(parseFloat(sliderOcto.value))
          : parseFloat(sliderOcto.value);
        if (valOcto) valOcto.textContent = `${Math.round(v * 100)}%`;
      });

      syncBaseUI();
    }

    _bindGlobalStyleControls() {
      const data = global.ChetoData;

      const bindPct = (sliderId, valId, getVal, setVal) => {
        const s = document.getElementById(sliderId);
        const vEl = document.getElementById(valId);
        if (!s || !vEl) return;
        const initV = getVal();
        s.value = initV;
        vEl.textContent = `${Math.round(initV * 100)}%`;
        s.addEventListener('input', () => {
          const num = parseFloat(s.value);
          setVal(num);
          vEl.textContent = `${Math.round(num * 100)}%`;
        });
      };

      bindPct(
        'slider-cheto-emblem-size', 'val-cheto-emblem-size',
        () => data.config.emblemRadius,
        (v) => { data.config.emblemRadius = Math.round(v * 1000) / 1000; }
      );
    }

    _buildColorPickers() {
      const data = global.ChetoData;
      const host = document.getElementById('cheto-color-grid');
      if (!host) return;
      host.innerHTML = '';

      const buttons = [];
      const refreshActive = () => {
        const cur = data.config.chetoColor;
        buttons.forEach(({ key, el, hex }) => {
          const on = key === cur;
          el.style.borderColor = on ? '#ffffff' : 'rgba(148, 163, 184, 0.35)';
          el.style.boxShadow = on ? `0 0 8px ${hex}` : 'none';
          el.style.background = on ? 'rgba(30, 41, 59, 0.95)' : 'rgba(15, 23, 42, 0.72)';
        });
      };

      data.COLORS.forEach(col => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.title = col.label;
        btn.style.cssText = 'display:flex;align-items:center;gap:5px;padding:4px 6px;border-radius:5px;border:1px solid rgba(148,163,184,0.35);color:#e2e8f0;font-size:10px;cursor:pointer;';

        const swatch = document.createElement('span');
        swatch.style.cssText = `width:10px;height:10px;border-radius:50%;background:${col.hex};flex-shrink:0;box-shadow:0 0 4px ${col.hex};`;

        const lbl = document.createElement('span');
        lbl.textContent = col.label.split('-')[0];
        lbl.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

        btn.appendChild(swatch);
        btn.appendChild(lbl);
        btn.addEventListener('click', () => {
          data.config.chetoColor = col.key;
          refreshActive();
          this._clickSfx();
        });

        host.appendChild(btn);
        buttons.push({ key: col.key, el: btn, hex: col.hex });
      });

      refreshActive();
    }

    _buildPieceSelector() {
      const data = global.ChetoData;
      const host = document.getElementById('cheto-piece-selector');
      if (!host) return;
      host.innerHTML = '';

      const buttons = [];
      const refreshActive = () => {
        const cur = data.config.selectedPiece;
        buttons.forEach(({ key, el }) => {
          const on = key === cur;
          el.style.borderColor = on ? '#38bdf8' : 'rgba(148, 163, 184, 0.25)';
          el.style.color = on ? '#38bdf8' : '#cbd5e1';
          el.style.background = on ? 'rgba(14, 116, 144, 0.28)' : 'rgba(15, 23, 42, 0.72)';
        });
      };

      data.pieces.forEach(piece => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = piece.label;
        btn.style.cssText = 'padding:5px 4px;border-radius:5px;border:1px solid rgba(148,163,184,0.25);font-size:10px;font-weight:600;cursor:pointer;text-align:center;';
        btn.addEventListener('click', () => {
          data.config.selectedPiece = piece.key;
          refreshActive();
          this._renderSelectedPieceControls();
          this._clickSfx();
        });
        host.appendChild(btn);
        buttons.push({ key: piece.key, el: btn });
      });

      refreshActive();
    }

    _renderSelectedPieceControls() {
      const data = global.ChetoData;
      const host = document.getElementById('cheto-shapes-editor');
      if (!host) return;
      host.innerHTML = '';

      const piece = data.getPiece(data.config.selectedPiece);
      if (!piece) return;

      const shapesToEdit = data.config.bardMode
        ? (piece.bardShape ? [piece.bardShape] : [])
        : piece.shapes;

      shapesToEdit.forEach(shape => {
        const card = document.createElement('div');
        card.style.cssText = 'margin-top:8px;padding:8px;border-radius:6px;background:rgba(15,23,42,0.65);border:1px solid rgba(56,189,248,0.22);';

        // Header + Regular Ratio Lock Toggle
        const header = document.createElement('div');
        header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;padding-bottom:4px;border-bottom:1px solid rgba(148,163,184,0.18);';

        const title = document.createElement('span');
        title.textContent = shape.label;
        title.style.cssText = 'font-size:11px;font-weight:700;color:#38bdf8;letter-spacing:0.3px;';

        const regWrap = document.createElement('label');
        regWrap.style.cssText = 'display:flex;align-items:center;gap:4px;font-size:10px;color:#cbd5e1;cursor:pointer;user-select:none;';
        const regChk = document.createElement('input');
        regChk.type = 'checkbox';
        regChk.checked = !!shape.reg;
        regWrap.appendChild(regChk);
        regWrap.appendChild(document.createTextNode('Regular'));

        header.appendChild(title);
        header.appendChild(regWrap);
        card.appendChild(header);

        const refs = {};

        const addSlider = (field, labelText, min, max, step, fmt) => {
          const row = document.createElement('div');
          row.className = 'slider-row';
          row.style.marginTop = '5px';

          const sh = document.createElement('div');
          sh.className = 'slider-header';
          const lbl = document.createElement('span');
          lbl.className = 'slider-label';
          lbl.textContent = labelText;
          const val = document.createElement('span');
          val.className = 'slider-val';
          val.textContent = fmt(shape[field]);
          sh.appendChild(lbl);
          sh.appendChild(val);

          const inp = document.createElement('input');
          inp.type = 'range';
          inp.min = String(min);
          inp.max = String(max);
          inp.step = String(step);
          inp.value = String(shape[field]);

          inp.addEventListener('input', () => {
            data.updateShapeParam(piece.key, shape.id, field, parseFloat(inp.value));
            val.textContent = fmt(shape[field]);
            // Keep width/height sliders visually synced when Regular Ratio is active
            if (shape.reg && field === 'w' && refs.h) {
              refs.h.inp.value = String(shape.h);
              refs.h.val.textContent = refs.h.fmt(shape.h);
            } else if (shape.reg && field === 'h' && refs.w) {
              refs.w.inp.value = String(shape.w);
              refs.w.val.textContent = refs.w.fmt(shape.w);
            }
          });

          row.appendChild(sh);
          row.appendChild(inp);
          card.appendChild(row);
          refs[field] = { inp, val, fmt };
        };

        const fmtDec = v => Number(v).toFixed(2);
        const fmtPct = v => `${Math.round(Number(v) * 100)}%`;

        // Y-Position (every shape)
        addSlider('y', 'Y-Position', -1.00, 1.00, 0.01, fmtDec);

        // Mirror Spacing (only mirrored shapes)
        if (shape.mirrored) {
          addSlider('z', 'Mirror Spacing', 0.00, 1.00, 0.01, fmtDec);
        }

        // Width & Height (every shape)
        addSlider('w', 'Width', 0.10, 1.80, 0.01, fmtPct);
        addSlider('h', 'Height', 0.10, 1.80, 0.01, fmtPct);

        // Corner Cutoff (non-circle polygons, all corners locked together)
        if (shape.type !== 'circle') {
          addSlider('cut', 'Corner Cutoff', 0.00, 0.45, 0.01, fmtPct);
        }

        // Slant (triangles only: shifts peak left/right, 3x range)
        if (shape.type === 'triangle') {
          addSlider('slant', 'Peak Slant', -3.00, 3.00, 0.01, fmtDec);
        }

        regChk.addEventListener('change', () => {
          data.updateShapeParam(piece.key, shape.id, 'reg', regChk.checked);
          if (refs.h) {
            refs.h.inp.value = String(shape.h);
            refs.h.val.textContent = refs.h.fmt(shape.h);
          }
          this._clickSfx();
        });

        host.appendChild(card);
      });
    }

    _copyText(text, onDone) {
      const fallback = () => {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.left = '-9999px';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          if (onDone) onDone();
        } catch (e) {}
      };

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
          if (onDone) onDone();
        }).catch(fallback);
      } else {
        fallback();
      }
    }

    _bindCopyButton() {
      const btn = document.getElementById('btn-copy-cheto-config');
      if (!btn || !global.ChetoData) return;

      btn.addEventListener('click', () => {
        const shorthand = global.ChetoData.exportShorthandText();
        this._copyText(shorthand, () => {
          const orig = btn.textContent;
          btn.textContent = '✓ Copied Shorthand!';
          setTimeout(() => { btn.textContent = orig; }, 1500);
          if (global.GameState?.showToast) {
            global.GameState.showToast('📋 Cheto shorthand config copied!');
          }
        });
        this._clickSfx();
      });
    }

    _initBardRulesControls() {
      const host = document.getElementById('bard-rules-tuning-container');
      if (!host) return;
      host.innerHTML = '';

      const defaultCfg = {
        descriptionText: 'Bards can share a space with friendly pieces.\n\nPaired pieces can choose to move together, or split up.\n\nPieces cannot Promote while Paired.',
        frameX: 0, frameY: 90, frameW: 768, frameH: 510, frameApex: 144,
        textX: 0, textY: 3, textW: 880, textSize: 45, lineHeight: 54,
        titleY: -276, emblemSpacing: 651, emblemSize: 108
      };
      if (global.COSMOS_STATE) {
        global.COSMOS_STATE.bardRulesConfig = Object.assign({}, defaultCfg, global.COSMOS_STATE.bardRulesConfig || {});
      }
      const getCfg = () => global.PolyerisRecruitCanvas?.bardRulesConfig || global.COSMOS_STATE?.bardRulesConfig || defaultCfg;
      const applyPatch = (patch) => {
        if (global.COSMOS_STATE?.bardRulesConfig) Object.assign(global.COSMOS_STATE.bardRulesConfig, patch);
        if (global.PolyerisRecruitCanvas?.setBardRulesConfig) global.PolyerisRecruitCanvas.setBardRulesConfig(patch);
      };

      const btnPrev = document.createElement('button');
      btnPrev.type = 'button';
      btnPrev.className = 'btn-action-secondary';
      btnPrev.style.cssText = 'margin-top:6px; width:100%; justify-content:center;';
      const syncPreviewBtn = () => {
        const open = !!(global.PolyerisRecruitCanvas?.isOpen?.() && global.PolyerisRecruitCanvas.getStage?.() === 'bard_rules');
        btnPrev.textContent = open ? '✕ Close Bard Rules Preview' : '🎵 Open Bard Rules Preview';
        btnPrev.classList.toggle('active', open);
      };
      syncPreviewBtn();
      btnPrev.addEventListener('click', async () => {
        if (!global.PolyerisRecruitCanvas && global.HubGameLoader?.loadScriptSequence) {
          await global.HubGameLoader.loadScriptSequence(['Polyeris_1.0/cells/Polyeris_Recruit_Canvas.js']);
          if (global.PolyerisRecruitCanvas && global.COSMOS_STATE?.bardRulesConfig) {
            global.PolyerisRecruitCanvas.setBardRulesConfig(global.COSMOS_STATE.bardRulesConfig);
          }
          global.PolyerisRecruitCanvas?.onStateChange?.(syncPreviewBtn);
        }
        global.PolyerisRecruitCanvas?.toggleBardRulesPreview?.();
        syncPreviewBtn();
        this._clickSfx();
      });
      global.PolyerisRecruitCanvas?.onStateChange?.(syncPreviewBtn);
      host.appendChild(btnPrev);

      // Description Text editor
      const txtWrap = document.createElement('div');
      txtWrap.style.marginTop = '8px';
      const txtLbl = document.createElement('label');
      txtLbl.style.cssText = 'display:block; font-size:11px; color:#94a3b8; margin-bottom:3px;';
      txtLbl.textContent = 'Description Text';
      const ta = document.createElement('textarea');
      ta.rows = 5;
      ta.spellcheck = false;
      ta.style.cssText = 'width:100%; padding:6px 8px; border-radius:6px; border:1px solid rgba(56,189,248,0.35); background:rgba(15,23,42,0.85); color:#f8fafc; font-size:11px; box-sizing:border-box; resize:vertical; font-family:inherit;';
      ta.value = getCfg().descriptionText || '';
      ta.addEventListener('input', () => applyPatch({ descriptionText: ta.value }));
      txtWrap.appendChild(txtLbl);
      txtWrap.appendChild(ta);
      host.appendChild(txtWrap);

      const addSlider = (label, key, min, max, step = 1) => {
        const row = document.createElement('div');
        row.className = 'slider-row';
        row.style.marginTop = '6px';
        const hdr = document.createElement('div');
        hdr.className = 'slider-header';
        const l = document.createElement('span'); l.className = 'slider-label'; l.textContent = label;
        const v = document.createElement('span'); v.className = 'slider-val'; v.textContent = `${getCfg()[key]}px`;
        hdr.appendChild(l); hdr.appendChild(v);
        const inp = document.createElement('input');
        inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.step = String(step);
        inp.value = String(getCfg()[key]);
        inp.addEventListener('input', () => {
          const num = Number(inp.value);
          v.textContent = `${num}px`;
          applyPatch({ [key]: num });
        });
        row.appendChild(hdr); row.appendChild(inp);
        host.appendChild(row);
      };

      addSlider('Title + Emblems Y',       'titleY',        -360,   0, 1);
      addSlider('Flanking Emblem Spacing', 'emblemSpacing',  320, 920, 1);
      addSlider('Flanking Emblem Size',    'emblemSize',      20, 160, 1);
      addSlider('Frame Width',             'frameW',         300, 920, 1);
      addSlider('Frame Height',            'frameH',         160, 600, 1);
      addSlider('Frame Apex',              'frameApex',       20, 200, 1);
      addSlider('Frame Offset X',          'frameX',        -200, 200, 1);
      addSlider('Frame Offset Y',          'frameY',        -150, 260, 1);
      addSlider('Inner Text Width',        'textW',          240, 900, 1);
      addSlider('Inner Text Size',         'textSize',        16,  64, 1);
      addSlider('Inner Line Height',       'lineHeight',      22,  84, 1);
      addSlider('Inner Text X',            'textX',         -160, 160, 1);
      addSlider('Inner Text Y',            'textY',         -160, 160, 1);

      const btnCopy = document.createElement('button');
      btnCopy.type = 'button';
      btnCopy.className = 'btn-action-secondary';
      btnCopy.style.cssText = 'margin-top:10px; width:100%; justify-content:center;';
      btnCopy.textContent = '📋 Copy Bard Rules JSON';
      btnCopy.addEventListener('click', () => {
        this._copyText(JSON.stringify(getCfg(), null, 2), () => {
          const orig = btnCopy.textContent;
          btnCopy.textContent = '✓ Copied Bard Rules!';
          setTimeout(() => { btnCopy.textContent = orig; }, 1400);
        });
        this._clickSfx();
      });
      host.appendChild(btnCopy);
    }
  }

  const instance = new ChetoTuningLabClass();
  global.ChetoTuningLabClass = ChetoTuningLabClass;
  global.ChetoTuningLab = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Cheto_Tuning_Lab', instance);
})(typeof window !== 'undefined' ? window : this);
