/**
 * @fileoverview cells/cheto/Cheto_Studio_Canvas.js - 9-Slot Slanted 3x3 CheTo Studio Canvas
 * @description Standard HexNode studio canvas (960x800 + 220 apex, flat-top) rendering the 9 CheTos
 * (Pawn, Bard, Lance, Knight, Rook, Witch, Mage, Queen, King) in the slanted 3x3 Sigil Nook layout
 * (center filled; Storm, Water, Fire, Wood positions omitted). Each slot renders an enlarged
 * reference board tile with its ratio-scaled CheTo. Clicking slots does nothing.
 * Safely mounts on either Hub foregroundOverlay or in-game studioOverlay and restores state on close.
 * Adheres strictly to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  // Exact 9-slot slanted 3x3 coordinates derived from Sigil_Nook_Canvas
  // (q in {-1,0,1}, r in {-1,0,1}; x = (q + r * 0.5) * dx, y = r * dy)
  const SLOT_LAYOUT = [
    // Row 0 (top, y = -dy)
    { key: 'pawn',   q: -1, r: -1 },
    { key: 'bard',   q:  0, r: -1 },
    { key: 'lance',  q:  1, r: -1 },
    // Row 1 (middle, y = 0)
    { key: 'knight', q: -1, r:  0 },
    { key: 'rook',   q:  0, r:  0 },
    { key: 'witch',  q:  1, r:  0 },
    // Row 2 (bottom, y = +dy)
    { key: 'mage',   q: -1, r:  1 },
    { key: 'queen',  q:  0, r:  1 },
    { key: 'king',   q:  1, r:  1 }
  ];

  const BASE_W = 960;
  const BASE_H = 800;
  const BASE_APEX = 220;
  const BASE_SPACING = 224;
  const BASE_TILE_RADIUS = 104;

  class ChetoStudioCanvasClass {
    constructor() {
      this.engine = null;
      this.containerNode = null;
      this.frameNode = null;
      this.active = false;
      this._mountLayer = null; // 'foreground' | 'studio'
      this._prevForeground = null;
      this._prevForegroundVisible = false;
      this._prevStudio = null;
      this._prevStudioVisible = false;
      this._scale = 1.0;
      this._stateListeners = [];
      this._keyHandler = null;
    }

    init(engine) {
      this.engine = engine || global.HexUIEngine;
      const HexNode = global.HexNode;
      if (!this.engine || !HexNode) return false;

      if (this.containerNode) return true;

      this.containerNode = new HexNode({
        id: 'cheto-studio-root',
        position: { x: 0, y: 0 },
        wBase: BASE_W,
        hBase: BASE_H,
        apex: BASE_APEX,
        orientation: 'flat',
        clipContent: false,
        style: {
          bgOpacity: 0,
          innerHighlight: { enabled: false },
          outerHighlight: { enabled: false }
        }
      });
      this.containerNode.visible = false;
      this.containerNode.inert = true;
      this.containerNode.pointerEvents = 'none';

      this.frameNode = this._createStudioFrame();
      this.containerNode.addChild(this.frameNode);

      this.containerNode.onResize = () => {
        this.syncLayout();
      };

      this._bindKeyHandler();
      return true;
    }

    _createStudioFrame() {
      const HexNode = global.HexNode;
      const self = this;

      const frame = new HexNode({
        id: 'cheto-studio-frame',
        position: { x: 0, y: 0 },
        wBase: BASE_W,
        hBase: BASE_H,
        apex: BASE_APEX,
        orientation: 'flat',
        clipContent: true,
        style: {
          bgColor: 'rgba(5, 10, 20, 1.0)',
          bgOpacity: 1.0,
          innerHighlight: {
            enabled: true,
            color: '#38bdf8',
            sharpEdgeColor: '#38bdf8',
            spread: 8,
            intensity: 0.80,
            steps: 3
          },
          outerHighlight: {
            enabled: false,
            color: '#0284c7',
            blur: 24,
            intensity: 0.50
          }
        }
      });

      if (global.BorderTuningLab?.applyGroupStyle) {
        global.BorderTuningLab.applyGroupStyle(frame, 'group-canvases');
      }

      // Clicking inside the studio canvas does nothing (non-interactive preview)
      frame.inert = true;
      frame.pointerEvents = 'none';

      frame.addTrait({
        name: 'cheto-studio-grid-render',
        render(ctx) {
          self._renderGrid(ctx);
        }
      });

      return frame;
    }

    _bindKeyHandler() {
      if (this._keyHandler || typeof window === 'undefined') return;
      this._keyHandler = (e) => {
        if (!this.active) return;
        if (e.key === 'Escape') {
          const tag = (document.activeElement?.tagName || '').toLowerCase();
          if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
          this.close();
        }
      };
      window.addEventListener('keydown', this._keyHandler);
    }

    onStateChange(fn) {
      if (typeof fn === 'function') this._stateListeners.push(fn);
    }

    _notifyState() {
      for (let i = 0; i < this._stateListeners.length; i++) {
        try { this._stateListeners[i](this.active); } catch (e) {}
      }
    }

    isOpen() {
      return !!this.active;
    }

    syncLayout() {
      if (!this.engine || !this.containerNode || !this.frameNode) return;
      const vw = this.engine.viewWidth || global.innerWidth || 1280;
      const vh = this.engine.viewHeight || global.innerHeight || 800;

      let scale = 1.0;
      if (this._mountLayer === 'foreground') {
        const fitW = (vw - 40) / (BASE_W + BASE_APEX * 2);
        const fitH = (vh - 40) / BASE_H;
        scale = Math.max(0.35, Math.min(1.0, fitW, fitH));
        this.containerNode.setDimensions(BASE_W * scale, BASE_H * scale, BASE_APEX * scale, 'flat');
        this.frameNode.setDimensions(BASE_W * scale, BASE_H * scale, BASE_APEX * scale, 'flat');
      } else {
        const dims = this.containerNode.dimensions;
        if (dims && dims.wBase > 0 && dims.hBase > 0) {
          scale = Math.max(0.35, Math.min(dims.wBase / BASE_W, dims.hBase / BASE_H));
          this.frameNode.setDimensions(dims.wBase, dims.hBase, dims.apex, 'flat');
        } else {
          scale = this.engine.hudScale || 1.0;
          this.frameNode.setDimensions(BASE_W * scale, BASE_H * scale, BASE_APEX * scale, 'flat');
        }
      }

      this._scale = scale;
      this.frameNode.position.x = 0;
      this.frameNode.position.y = 0;
    }

    open() {
      if (!this.engine && !this.init(global.HexUIEngine)) return false;
      if (this.active) return true;

      this.active = true;
      this.containerNode.visible = true;
      this.frameNode.visible = true;
      this.frameNode.scale = 1.0;
      this.frameNode.alpha = 1.0;

      // Mount on foregroundOverlay when on Hub (baseLayerVisible=false or Hub shell active),
      // otherwise mount on standard studioOverlay when inside a game.
      const useForeground = !this.engine.baseLayerVisible || !!(this.engine.foregroundOverlay && this.engine.foregroundOverlay.visible);

      if (useForeground) {
        this._mountLayer = 'foreground';
        this._prevForeground = this.engine.foregroundOverlay || null;
        this._prevForegroundVisible = !!(this._prevForeground && this._prevForeground.visible);
        if (this._prevForeground) this._prevForeground.visible = false;
        this.engine.setForegroundOverlay(this.containerNode);
      } else {
        this._mountLayer = 'studio';
        this._prevStudio = this.engine.studioOverlay || null;
        this._prevStudioVisible = !!(this._prevStudio && this._prevStudio.visible);
        if (this._prevStudio) this._prevStudio.visible = false;
        this.engine.setStudioOverlay(this.containerNode);
      }

      this.syncLayout();
      if (this.engine.viewWidth && this.engine.viewHeight) {
        this.engine.resize(this.engine.viewWidth, this.engine.viewHeight);
      }
      if (global.AudioSynth?.playClick) global.AudioSynth.playClick();
      this._notifyState();
      return true;
    }

    close() {
      if (!this.active) return false;
      this.active = false;

      if (this.containerNode) this.containerNode.visible = false;

      if (this.engine) {
        if (this._mountLayer === 'foreground') {
          if (this.engine.foregroundOverlay === this.containerNode) {
            this.engine.setForegroundOverlay(this._prevForeground || null);
          }
          if (this._prevForeground) {
            this._prevForeground.visible = this._prevForegroundVisible;
          }
        } else if (this._mountLayer === 'studio') {
          if (this.engine.studioOverlay === this.containerNode) {
            this.engine.setStudioOverlay(this._prevStudio || null);
          }
          if (this._prevStudio) {
            this._prevStudio.visible = this._prevStudioVisible;
          }
        }
        if (this.engine.viewWidth && this.engine.viewHeight) {
          this.engine.resize(this.engine.viewWidth, this.engine.viewHeight);
        }
      }

      this._mountLayer = null;
      this._prevForeground = null;
      this._prevForegroundVisible = false;
      this._prevStudio = null;
      this._prevStudioVisible = false;

      if (global.AudioSynth?.playClick) global.AudioSynth.playClick();
      this._notifyState();
      return true;
    }

    toggle() {
      return this.active ? this.close() : this.open();
    }

    _renderGrid(ctx) {
      const renderer = global.ChetoRenderer;
      const data = global.ChetoData;
      if (!ctx || !renderer || !data) return;

      const s = this._scale || 1.0;
      const dx = BASE_SPACING * s;
      const dy = dx * (Math.sqrt(3) * 0.5);
      const tileRadius = BASE_TILE_RADIUS * s;
      const fontSize = Math.max(10, Math.round(14 * s));
      const labelOffsetY = tileRadius + Math.round(14 * s);
      const selectedKey = data.config?.selectedPiece || 'pawn';

      ctx.save();
      for (let i = 0; i < SLOT_LAYOUT.length; i++) {
        const slot = SLOT_LAYOUT[i];
        const sx = (slot.q + slot.r * 0.5) * dx;
        const sy = slot.r * dy;
        const piece = data.getPiece(slot.key);

        // 1. Reference board tile hexagon
        renderer.renderBoardTileReference(ctx, sx, sy, tileRadius);

        // 2. Ratio-scaled CheTo rendered centered on the reference board tile
        renderer.renderCheto(ctx, sx, sy, tileRadius, slot.key);

        // 3. Subtle piece label in the vertex pocket below each tile
        if (piece) {
          const isSelected = slot.key === selectedKey;
          ctx.save();
          ctx.font = `${isSelected ? '700' : '500'} ${fontSize}px "Sci-Fae", "Orbitron", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = isSelected ? '#38bdf8' : 'rgba(226, 232, 240, 0.72)';
          ctx.fillText(piece.label, sx, sy + labelOffsetY);
          ctx.restore();
        }
      }
      ctx.restore();
    }
  }

  const instance = new ChetoStudioCanvasClass();
  global.ChetoStudioCanvasClass = ChetoStudioCanvasClass;
  global.ChetoStudioCanvas = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Cheto_Studio_Canvas', instance);
})(typeof window !== 'undefined' ? window : this);
