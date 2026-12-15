/**
 * @fileoverview Sigilverse/cells/dev_labs/Border_Tuning_Lab.js - Dev Border & Tile Bezel Tuning Drawer Lab
 * @description Consolidated BorderTuningLab (target presets, slider bindings, live bezel tuning & JSON export).
 */

(function(global) {
  'use strict';

  function toHexColor(col, fallback = '#38bdf8') {
    if (!col) return fallback;
    if (typeof col !== 'string') return fallback;
    const trimmed = col.trim();
    if (trimmed.startsWith('#')) {
      if (trimmed.length === 7) return trimmed;
      if (trimmed.length === 4) {
        return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
      }
      return trimmed.slice(0, 7);
    }
    const match = trimmed.match(/\d+/g);
    if (match && match.length >= 3) {
      const r = Math.min(255, parseInt(match[0], 10)).toString(16).padStart(2, '0');
      const g = Math.min(255, parseInt(match[1], 10)).toString(16).padStart(2, '0');
      const b = Math.min(255, parseInt(match[2], 10)).toString(16).padStart(2, '0');
      return `#${r}${g}${b}`;
    }
    return fallback;
  }

  function deepClone(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    try {
      return JSON.parse(JSON.stringify(obj));
    } catch (e) {
      return { ...obj };
    }
  }

  class BorderTuningLabClass {
    constructor() {
      this.dom = null;
      this.audio = null;
      this.currentTarget = 'group-buttons';
      this.originalStyles = {};
      this.groupConfigs = {};
    }

    init(dom, audio) {
      this.dom = dom;
      this.audio = audio || global.AudioSynth;
      this.bindControls();
      ['group-buttons', 'group-enclosures', 'group-canvases', 'group-stat-pods', 'group-sigil-detail'].forEach(g => {
        const cfg = this.getGroupConfig(g);
        const nodes = this.getTargetNodes(g);
        if (nodes && nodes.length > 0) {
          nodes.forEach(n => this.applyConfigToNode(n, cfg, g));
        }
      });
      global.NativeStatPod?.updatePlayerTurnHighlight?.();
      this.syncUIFromTarget(this.currentTarget);
    }

    isColorPreserved(key) {
      return key === 'group-canvases' || key === 'group-sigil-detail' || key === 'group-stat-pods';
    }

    getTargetNodes(key) {
      switch (key) {
        case 'group-buttons': {
          const list = [];
          const addAll = (arr) => {
            if (arr && Array.isArray(arr)) {
              arr.forEach(n => { if (n && !list.includes(n)) list.push(n); });
            }
          };
          addAll(global.UISidebarDeck?.rightButtonNodes);
          addAll(global.UISidebarDeck?.leftButtonNodes);
          addAll(global.UICardsDeck?.spellButtonNodes);
          addAll(global.UICardsDeck?.materialsButtonNodes);
          addAll(global.UICardsDeck?.componentButtonNodes);
          if (global.UICardsDeck?.btnCompAction) list.push(global.UICardsDeck.btnCompAction);
          return list;
        }

        case 'group-enclosures': {
          return [
            global.HexUIEngine?.leftSidebar,
            global.HexUIEngine?.rightSidebar,
            global.HexUIEngine?.boardFrame
          ].filter(Boolean);
        }

        case 'group-canvases': {
          return [
            global.CanvasHub?.containerNode,
            (global.SigilNookCanvas?.stage !== 'detail' ? global.SigilNookCanvas?.gridFrame : null),
            global.SigilEmblemStudio?.containerNode,
            global.ComponentCanvas?.containerNode,
            global.AlignmentCanvas?.containerNode,
            global.FontCanvas?.containerNode,
            global.GlyphCanvas?.containerNode,
            global.StatCanvas?.containerNode
          ].filter(Boolean);
        }

        case 'group-sigil-detail': {
          const list = [];
          const detail = global.SigilNookCanvas?.detailFrame;
          if (detail) {
            list.push(detail);
            if (detail.children) {
              const title = detail.children.find(c => c.id === 'nook-detail-title-bar');
              const inst = detail.children.find(c => c.id === 'nook-detail-instructions');
              if (title) list.push(title);
              if (inst) list.push(inst);
            }
          }
          return list;
        }

        case 'group-stat-pods': {
          const list = [];
          const sp = global.NativeStatPod;
          if (sp) {
            if (sp.topPodNode) list.push(sp.topPodNode);
            if (sp.botPodNode) list.push(sp.botPodNode);
            if (sp.hpNode) list.push(sp.hpNode);
            if (sp.compNode) list.push(sp.compNode);
            if (sp.statDefs && sp.topPodNode?.children) {
              sp.statDefs.forEach(def => {
                const t = sp.topPodNode.children.find(c => c.id === `stat-type-${def.key}`);
                const v = sp.topPodNode.children.find(c => c.id === `stat-val-${def.key}`);
                if (t && !list.includes(t)) list.push(t);
                if (v && !list.includes(v)) list.push(v);
              });
            }
          }
          const vp = global.NativeVitalityPod;
          if (vp) {
            if (vp.botPodNode && !list.includes(vp.botPodNode)) list.push(vp.botPodNode);
            if (vp.hpNode && !list.includes(vp.hpNode)) list.push(vp.hpNode);
            if (vp.compNode && !list.includes(vp.compNode)) list.push(vp.compNode);
          }
          const sc = global.StatCanvas;
          if (sc && sc.containerNode) {
            const addTree = (node) => {
              if (!node || node === sc.containerNode || node.id === 'stat-canvas-list-container') return;
              if (!list.includes(node)) list.push(node);
              if (node.children) node.children.forEach(addTree);
            };
            if (sc.containerNode.children) sc.containerNode.children.forEach(addTree);
          }
          return list;
        }

        default:
          return [];
      }
    }

    snapshotOriginalStyle(key, nodes) {
      if (this.originalStyles[key] || !nodes || nodes.length === 0) return;
      this.originalStyles[key] = nodes.map(n => ({ node: n, style: deepClone(n.style), atlasKey: n.atlasKey }));
    }

    getGroupConfig(key) {
      if (this.groupConfigs[key]) return this.groupConfigs[key];
      const nodes = this.getTargetNodes(key);
      const first = nodes && nodes[0];
      const style = first?.style || {};
      const inner = style.innerHighlight || {};
      const outer = style.outerHighlight || {};
      const preserved = this.isColorPreserved(key);
      const isButtons = (key === 'group-buttons');
      const isEnclosures = (key === 'group-enclosures');
      const isCanvases = (key === 'group-canvases');
      const isStatPods = (key === 'group-stat-pods');
      const isSigilDetail = (key === 'group-sigil-detail');

      this.groupConfigs[key] = {
        spread: 8,
        innerIntensity: 0.80,
        innerSteps: inner.steps !== undefined ? inner.steps : 3,
        innerColor: preserved ? null : (isButtons || isEnclosures ? '#10f000' : (inner.color || '#38bdf8')),
        outerEnabled: isSigilDetail ? true : (isButtons || isEnclosures || isCanvases || isStatPods ? false : (outer.enabled !== undefined ? !!outer.enabled : false)),
        blur: isSigilDetail ? 8 : (isButtons ? 12 : (isEnclosures ? 16 : (isCanvases ? 24 : (isStatPods ? 18 : 16)))),
        outerIntensity: isSigilDetail ? 0.80 : (isButtons ? 0.80 : (isEnclosures || isCanvases ? 0.50 : (isStatPods ? 0.35 : 0.50))),
        outerSteps: outer.steps !== undefined ? outer.steps : 3,
        outerColor: preserved ? null : (isEnclosures ? '#a855f7' : (isButtons ? '#c084fc' : (outer.color || '#0284c7'))),
        bgOpacity: isEnclosures ? 0.12 : (isButtons ? 0.80 : (isCanvases || isSigilDetail ? 1.00 : (isStatPods ? 1.00 : 0.85))),
        bgColor: preserved ? (isSigilDetail ? '#000000' : null) : (isButtons || isEnclosures ? '#000000' : (style.bgColor || '#0f172a'))
      };
      return this.groupConfigs[key];
    }

    applyConfigToNode(node, cfg, key) {
      if (!node) return;
      if (node.atlasKey) node.atlasKey = null;

      if (!node.style) node.style = {};
      if (!node.style.innerHighlight) node.style.innerHighlight = { enabled: true };
      if (!node.style.outerHighlight) node.style.outerHighlight = { enabled: false };

      const preserved = this.isColorPreserved(key);

      node.style.innerHighlight.enabled = true;
      node.style.innerHighlight.spread = cfg.spread;
      node.style.innerHighlight.intensity = cfg.innerIntensity;
      node.style.innerHighlight.steps = cfg.innerSteps;
      if (!preserved && cfg.innerColor) {
        node.style.innerHighlight.color = cfg.innerColor;
        node.style.innerHighlight.sharpEdgeColor = cfg.innerColor;
      }

      node.style.outerHighlight.enabled = cfg.outerEnabled;
      node.style.outerHighlight.blur = cfg.blur;
      node.style.outerHighlight.intensity = cfg.outerIntensity;
      node.style.outerHighlight.steps = cfg.outerSteps;
      if (!preserved && cfg.outerColor) {
        node.style.outerHighlight.color = cfg.outerColor;
        node.style.outerHighlight.sharpEdgeColor = cfg.outerColor;
      }

      node.style.bgOpacity = cfg.bgOpacity;
      if (!preserved && cfg.bgColor) {
        node.style.bgColor = cfg.bgColor;
      }

      if (typeof node.invalidateCache === 'function') {
        node.invalidateCache();
      }
    }

    applyGroupStyle(node, key = this.currentTarget) {
      if (!node) return;
      const cfg = this.getGroupConfig(key);
      if (cfg) {
        this.applyConfigToNode(node, cfg, key);
      }
    }
  }

  BorderTuningLabClass._util = { toHexColor, deepClone };

  const instance = new BorderTuningLabClass();
  global.BorderTuningLabClass = BorderTuningLabClass;
  global.BorderTuningLab = instance;
})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const BorderTuningLabClass = global.BorderTuningLabClass;
  if (!BorderTuningLabClass) return;

  const { toHexColor, deepClone } = BorderTuningLabClass._util;
  const proto = BorderTuningLabClass.prototype;

  proto.syncUIFromTarget = function(key) {
    this.currentTarget = key;
    const nodes = this.getTargetNodes(key);
    if (nodes && nodes.length > 0) {
      this.snapshotOriginalStyle(key, nodes);
    }

    const cfg = this.getGroupConfig(key);
    const spread = cfg.spread;
    const innerIntensity = cfg.innerIntensity;
    const innerSteps = cfg.innerSteps;
    const innerColor = cfg.innerColor || '#38bdf8';

    const outerEnabled = cfg.outerEnabled;
    const blur = cfg.blur;
    const outerIntensity = cfg.outerIntensity;
    const outerSteps = cfg.outerSteps;
    const outerColor = cfg.outerColor || '#0284c7';

    const bgOpacity = cfg.bgOpacity;
    const bgColor = cfg.bgColor || '#0f172a';

    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
    const setText = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };

    setVal('slider-border-inner-spread', spread);
    setText('val-border-inner-spread', `${spread}px`);

    setVal('slider-border-inner-intensity', innerIntensity);
    setText('val-border-inner-intensity', Number(innerIntensity).toFixed(2));

    setVal('slider-border-inner-steps', innerSteps);
    setText('val-border-inner-steps', innerSteps);

    const chkOuter = document.getElementById('chk-border-outer-enabled');
    if (chkOuter) chkOuter.checked = outerEnabled;

    setVal('slider-border-outer-blur', blur);
    setText('val-border-outer-blur', `${blur}px`);

    setVal('slider-border-outer-intensity', outerIntensity);
    setText('val-border-outer-intensity', Number(outerIntensity).toFixed(2));

    setVal('slider-border-outer-steps', outerSteps);
    setText('val-border-outer-steps', outerSteps);

    setVal('slider-border-bg-opacity', bgOpacity);
    setText('val-border-bg-opacity', Number(bgOpacity).toFixed(2));

    // Color Handling: check if this group preserves distinct frame colors
    const preserved = this.isColorPreserved(key);
    const updateColorUI = (pickerId, txtId, labelId, colorVal, defaultHex) => {
      const picker = document.getElementById(pickerId);
      const txt = document.getElementById(txtId);
      const label = document.getElementById(labelId);
      if (picker && txt) {
        picker.disabled = preserved;
        txt.disabled = preserved;
        picker.style.opacity = preserved ? '0.35' : '1.0';
        txt.style.opacity = preserved ? '0.35' : '1.0';
        const hex = toHexColor(colorVal, defaultHex);
        picker.value = hex;
        txt.value = preserved ? '(Preserved)' : colorVal;
        if (label) label.textContent = preserved ? '(Preserved)' : hex;
      }
    };

    updateColorUI('picker-border-inner-color', 'txt-border-inner-color', 'val-border-inner-color', innerColor, '#38bdf8');
    updateColorUI('picker-border-outer-color', 'txt-border-outer-color', 'val-border-outer-color', outerColor, '#0284c7');
    updateColorUI('picker-border-bg-color', 'txt-border-bg-color', 'val-border-bg-color', bgColor, '#0f172a');
  };

  proto.applyChanges = function() {
    const getNum = (id) => parseFloat(document.getElementById(id)?.value || 0);
    const getStr = (id) => (document.getElementById(id)?.value || '').trim();
    const getBool = (id) => !!document.getElementById(id)?.checked;

    const spread = Math.round(getNum('slider-border-inner-spread'));
    const innerIntensity = getNum('slider-border-inner-intensity');
    const innerSteps = Math.round(getNum('slider-border-inner-steps'));

    const outerEnabled = getBool('chk-border-outer-enabled');
    const blur = Math.round(getNum('slider-border-outer-blur'));
    const outerIntensity = getNum('slider-border-outer-intensity');
    const outerSteps = Math.round(getNum('slider-border-outer-steps') || 3);

    const bgOpacity = getNum('slider-border-bg-opacity');

    const preserved = this.isColorPreserved(this.currentTarget);
    const innerColor = preserved ? null : (getStr('txt-border-inner-color') || getStr('picker-border-inner-color') || '#38bdf8');
    const outerColor = preserved ? null : (getStr('txt-border-outer-color') || getStr('picker-border-outer-color') || '#0284c7');
    const bgColor = preserved ? null : (getStr('txt-border-bg-color') || getStr('picker-border-bg-color') || '#0f172a');

    const cfg = {
      spread, innerIntensity, innerSteps, innerColor,
      outerEnabled, blur, outerIntensity, outerSteps, outerColor,
      bgOpacity, bgColor
    };
    this.groupConfigs[this.currentTarget] = cfg;

    const nodes = this.getTargetNodes(this.currentTarget);
    if (nodes && nodes.length > 0) {
      nodes.forEach(node => {
        this.applyConfigToNode(node, cfg, this.currentTarget);
      });
    }
  };

  proto.bindControls = function() {
    const selTarget = document.getElementById('select-border-frame-target');
    if (selTarget) {
      selTarget.addEventListener('change', (e) => {
        this.syncUIFromTarget(e.target.value);
        if (this.audio) this.audio.playClick();
      });
    }

    const wireSlider = (sliderId, labelId, suffix = '', isFloat = false) => {
      const slider = document.getElementById(sliderId);
      const label = document.getElementById(labelId);
      if (slider && label) {
        slider.addEventListener('input', () => {
          const val = isFloat ? Number(slider.value).toFixed(2) : slider.value;
          label.textContent = `${val}${suffix}`;
          this.applyChanges();
        });
      }
    };

    wireSlider('slider-border-inner-spread', 'val-border-inner-spread', 'px');
    wireSlider('slider-border-inner-intensity', 'val-border-inner-intensity', '', true);
    wireSlider('slider-border-inner-steps', 'val-border-inner-steps');
    wireSlider('slider-border-outer-blur', 'val-border-outer-blur', 'px');
    wireSlider('slider-border-outer-intensity', 'val-border-outer-intensity', '', true);
    wireSlider('slider-border-outer-steps', 'val-border-outer-steps');
    wireSlider('slider-border-bg-opacity', 'val-border-bg-opacity', '', true);

    const chkOuter = document.getElementById('chk-border-outer-enabled');
    if (chkOuter) {
      chkOuter.addEventListener('change', () => {
        this.applyChanges();
        if (this.audio) this.audio.playClick();
      });
    }

    const wireColor = (pickerId, txtId, labelId) => {
      const picker = document.getElementById(pickerId);
      const txt = document.getElementById(txtId);
      const label = document.getElementById(labelId);
      if (picker && txt) {
        picker.addEventListener('input', () => {
          if (this.isColorPreserved(this.currentTarget)) return;
          txt.value = picker.value;
          if (label) label.textContent = picker.value;
          this.applyChanges();
        });
        txt.addEventListener('change', () => {
          if (this.isColorPreserved(this.currentTarget)) return;
          const hex = toHexColor(txt.value, picker.value);
          picker.value = hex;
          if (label) label.textContent = hex;
          this.applyChanges();
        });
      }
    };

    wireColor('picker-border-inner-color', 'txt-border-inner-color', 'val-border-inner-color');
    wireColor('picker-border-outer-color', 'txt-border-outer-color', 'val-border-outer-color');
    wireColor('picker-border-bg-color', 'txt-border-bg-color', 'val-border-bg-color');

    // Copy Button
    const btnCopy = document.getElementById('btn-copy-border-config');
    if (btnCopy) {
      btnCopy.addEventListener('click', () => {
        const nodes = this.getTargetNodes(this.currentTarget);
        let style = (nodes && nodes[0]) ? deepClone(nodes[0].style) : null;
        if (!style || Object.keys(style).length === 0) {
          const cfg = this.getGroupConfig(this.currentTarget);
          style = {
            bgColor: cfg.bgColor || '#000000',
            bgOpacity: cfg.bgOpacity,
            innerHighlight: {
              enabled: true,
              color: cfg.innerColor || '#38bdf8',
              sharpEdgeColor: cfg.innerColor || '#38bdf8',
              spread: cfg.spread,
              intensity: cfg.innerIntensity,
              steps: cfg.innerSteps
            },
            outerHighlight: {
              enabled: cfg.outerEnabled,
              color: cfg.outerColor || '#c084fc',
              sharpEdgeColor: cfg.outerColor || '#c084fc',
              blur: cfg.blur,
              intensity: cfg.outerIntensity,
              steps: cfg.outerSteps
            }
          };
        }
        const json = JSON.stringify(style, null, 2);
        navigator.clipboard?.writeText(json).then(() => {
          const prev = btnCopy.textContent;
          btnCopy.textContent = '✅ Copied!';
          setTimeout(() => { btnCopy.textContent = prev; }, 1500);
          if (this.audio) this.audio.playClick();
        }).catch(err => {
          console.warn('Copy error:', err);
        });
      });
    }

    // Reset Button
    const btnReset = document.getElementById('btn-reset-border-config');
    if (btnReset) {
      btnReset.addEventListener('click', () => {
        const origList = this.originalStyles[this.currentTarget];
        delete this.groupConfigs[this.currentTarget];
        if (origList && Array.isArray(origList)) {
          origList.forEach(item => {
            if (item.node && item.style) {
              item.node.style = deepClone(item.style);
              item.node.atlasKey = item.atlasKey !== undefined ? item.atlasKey : null;
              if (typeof item.node.invalidateCache === 'function') {
                item.node.invalidateCache();
              }
            }
          });
        }
        this.syncUIFromTarget(this.currentTarget);
        if (this.audio) this.audio.playClick();
      });
    }
  };

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Border_Tuning_Lab', global.BorderTuningLab);
})(typeof window !== 'undefined' ? window : this);
