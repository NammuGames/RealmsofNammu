/**
 * @fileoverview cells/ui_stem/Hex_Node.js - Retained-Mode Scene Graph Node, Transforms & Aperture Render Pipeline
 * @description Consolidated Hub UI stem cell combining Hex_Node_1.0 (scene graph state, 2D affine transforms,
 * modular ECT traits, vertex caching, hit testing) and Hex_Node_1.1 (offscreen bezel caching, frustum culling,
 * auto-highlight borders, aperture clipping, and recursive rendering of traits, children, and tethered satellites).
 */

(function(global) {
  'use strict';

  function getBezelStyleKey(style) {
    if (!style) return '';
    const ih = style.innerHighlight;
    const oh = style.outerHighlight;
    const iKey = ih?.enabled ? `1:${ih.color || ''}:${ih.spread ?? ih.fade ?? ih.lowestWidth ?? ''}:${ih.stepThickness ?? ''}:${ih.steps ?? ''}:${ih.intensity ?? ih.borderOpacity ?? ''}` : '0';
    const oKey = oh?.enabled ? `1:${oh.color || ''}:${oh.blur ?? oh.spread ?? oh.reach ?? ''}:${oh.steps ?? ''}:${oh.intensity ?? ''}` : '0';
    return `${style.bgColor || ''}|${style.bgOpacity ?? ''}|${style.strokeColor || ''}|${iKey}|${oKey}`;
  }

  class HexNode {
    /**
     * @param {Object} options - Node initialization configuration.
     */
    constructor(options = {}) {
      this.id = options.id || `hex-node-${Math.random().toString(36).substring(2, 9)}`;
      this.position = options.position ? { x: options.position.x || 0, y: options.position.y || 0 } : { x: (options.x !== undefined ? options.x : 0), y: (options.y !== undefined ? options.y : 0) };
      this.scale = options.scale !== undefined ? options.scale : 1.0;
      this.rotation = options.rotation || 0.0;
      this.visible = options.visible !== undefined ? options.visible : true;
      this.clipContent = options.clipContent !== undefined ? options.clipContent : true;
      this.alpha = options.alpha !== undefined ? options.alpha : 1.0;
      this.contentAlpha = options.contentAlpha !== undefined ? options.contentAlpha : 1.0;
      this.animating = options.animating || false;

      // 3D Prismatic Hex Dimensions (Foundation + Apex)
      this.dimensions = {
        wBase: options.wBase || 80,
        hBase: options.hBase || 80,
        apex: options.apex !== undefined ? options.apex : 20,
        orientation: options.orientation || 'pointy' // 'pointy' | 'flat'
      };

      // Visual Styling
      this.style = Object.assign({
        bgColor: '#0f172a',
        bgOpacity: 0.45,
        innerHighlight: { enabled: false },
        outerHighlight: { enabled: false }
      }, options.style || {});

      // Inactive Ghost Mode, Standard Double Orange Auto-Highlight Mode & Inert Sub-Pod Flag
      this.ghost = options.ghost !== undefined ? options.ghost : false;
      this.highlight = options.highlight !== undefined ? options.highlight : false;
      this.inert = options.inert !== undefined ? options.inert : false;

      // Hierarchy
      this.parent = null;
      this.children = [];          // Mode A: Internally nested (clipped by aperture)
      this.tetheredChildren = [];  // Mode B: Externally anchored satellites

      // Modular ECT Traits (Only active traits exist)
      this.traits = new Map();

      // Transform Matrices (2D Affine: [a, b, c, d, e, f])
      this.localMatrix = [1, 0, 0, 1, 0, 0];
      this.worldMatrix = [1, 0, 0, 1, 0, 0];
      this.invWorldMatrix = [1, 0, 0, 1, 0, 0];

      // Cached Polygon Vertices
      this._cachedVertices = null;
      this._dirtyGeometry = true;

      // Shared Atlas Stamp Key (e.g. 'cyan', 'red', 'blue')
      this.atlasKey = options.atlasKey || null;

      // Offscreen Cached Bezel Bitmap (zero redundant path & clip rebuilds)
      this.cacheBezel = false;
      this._cachedBezel = null;
      this._cachedBezelKey = '';
      this._bezelHalfW = 0;
      this._bezelHalfH = 0;
      this._cachedBg = null;
      this._cachedBgKey = '';
      this._bgHalfW = 0;
      this._bgHalfH = 0;
      this._cachedBorder = null;
      this._cachedBorderKey = '';
      this._borderHalfW = 0;
      this._borderHalfH = 0;
      this._dirtyBezel = true;
    }

    /**
     * Returns the 6 local vertices for this node's dimensions.
     */
    getVertices() {
      if (this._dirtyGeometry || !this._cachedVertices) {
        const geom = global.HexFrameGeometry;
        if (geom) {
          this._cachedVertices = geom.getVertices(
            this.dimensions.wBase,
            this.dimensions.hBase,
            this.dimensions.apex,
            this.dimensions.orientation
          );
          this._dirtyGeometry = false;
        } else {
          return [];
        }
      }
      return this._cachedVertices;
    }

    setDimensions(wBase, hBase, apex, orientation) {
      let changed = false;
      if (wBase !== undefined && this.dimensions.wBase !== wBase) { this.dimensions.wBase = wBase; changed = true; }
      if (hBase !== undefined && this.dimensions.hBase !== hBase) { this.dimensions.hBase = hBase; changed = true; }
      if (apex !== undefined && this.dimensions.apex !== apex) { this.dimensions.apex = apex; changed = true; }
      if (orientation !== undefined && this.dimensions.orientation !== orientation) { this.dimensions.orientation = orientation; changed = true; }
      if (!changed) return;
      this._dirtyGeometry = true;
      this._dirtyBezel = true;
    }

    setGhost(ghost = true) {
      this.ghost = !!ghost;
      if (this.ghost) {
        this.highlight = false;
        this.highlightColor = null;
      }
      const btn = this.getTrait('button');
      if (btn) btn.disabled = this.ghost;
    }

    setHighlight(highlight = true, color = null) {
      this.highlight = !!highlight;
      this.highlightColor = highlight ? color : null;
      if (this.highlight) {
        this.ghost = false;
        const btn = this.getTrait('button');
        if (btn) btn.disabled = false;
      }
    }

    invalidateCache() {
      this._dirtyGeometry = true;
      this._dirtyBezel = true;
      this._cachedBezelKey = '';
      this._cachedBgKey = '';
      this._cachedBorderKey = '';
    }

    // --- Trait Lifecycle (ECT) ---
    addTrait(trait) {
      if (!trait) return this;
      const name = trait.name || (typeof trait.render === 'function' ? 'viewport' : `trait-${Math.random().toString(36).substring(2, 8)}`);
      trait.name = name;
      this.traits.set(name, trait);
      if (typeof trait.onAttach === 'function') {
        trait.onAttach(this);
      }
      return this;
    }

    getTrait(name) {
      return this.traits.get(name) || null;
    }

    removeTrait(name) {
      const trait = this.traits.get(name);
      if (trait) {
        if (typeof trait.onDetach === 'function') {
          trait.onDetach(this);
        }
        this.traits.delete(name);
      }
      return this;
    }

    // --- Hierarchy Lifecycle ---
    addChild(child) {
      if (!child || child === this) return this;
      if (child.parent) child.parent.removeChild(child);
      child.parent = this;
      this.children.push(child);
      return this;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        child.parent = null;
        this.children.splice(idx, 1);
      }
      return this;
    }

    addTetheredChild(child) {
      if (!child || child === this) return this;
      if (child.parent) child.parent.removeChild(child);
      child.parent = this;
      this.tetheredChildren.push(child);
      return this;
    }

    removeTetheredChild(child) {
      const idx = this.tetheredChildren.indexOf(child);
      if (idx !== -1) {
        child.parent = null;
        this.tetheredChildren.splice(idx, 1);
      }
      return this;
    }

    // --- Matrix Math & Transform Cascades ---
    updateTransforms(parentWorldMatrix = null) {
      const cos = Math.cos(this.rotation) * this.scale;
      const sin = Math.sin(this.rotation) * this.scale;
      const x = this.position.x;
      const y = this.position.y;

      // Local 2D affine matrix
      this.localMatrix = [cos, sin, -sin, cos, x, y];

      if (parentWorldMatrix) {
        // Concatenate: world = parent * local
        const p = parentWorldMatrix;
        const l = this.localMatrix;
        this.worldMatrix = [
          p[0] * l[0] + p[2] * l[1],
          p[1] * l[0] + p[3] * l[1],
          p[0] * l[2] + p[2] * l[3],
          p[1] * l[2] + p[3] * l[3],
          p[0] * l[4] + p[2] * l[5] + p[4],
          p[1] * l[4] + p[3] * l[5] + p[5]
        ];
      } else {
        this.worldMatrix = this.localMatrix.slice();
      }

      // Compute inverse world matrix for hit testing
      const w = this.worldMatrix;
      const det = w[0] * w[3] - w[1] * w[2];
      if (Math.abs(det) > 1e-8) {
        const invDet = 1.0 / det;
        this.invWorldMatrix = [
          w[3] * invDet,
          -w[1] * invDet,
          -w[2] * invDet,
          w[0] * invDet,
          (w[2] * w[5] - w[3] * w[4]) * invDet,
          (w[1] * w[4] - w[0] * w[5]) * invDet
        ];
      }

      // Update traits
      this.traits.forEach(trait => {
        if (typeof trait.update === 'function') {
          trait.update(this);
        }
      });

      // Cascade to children
      for (let i = 0; i < this.children.length; i++) {
        this.children[i].updateTransforms(this.worldMatrix);
      }
      for (let i = 0; i < this.tetheredChildren.length; i++) {
        this.tetheredChildren[i].updateTransforms(this.worldMatrix);
      }
    }

    /**
     * Transforms screen pixel coordinates into this node's local coordinate space.
     */
    screenToLocal(screenX, screenY) {
      const inv = this.invWorldMatrix;
      return {
        x: inv[0] * screenX + inv[2] * screenY + inv[4],
        y: inv[1] * screenX + inv[3] * screenY + inv[5]
      };
    }

    /**
     * Hit tests query screen coordinates against this node's polygon boundary.
     */
    containsScreenPoint(screenX, screenY) {
      if (!this.visible || this.animating) return false;
      const local = this.screenToLocal(screenX, screenY);
      const geom = global.HexFrameGeometry;
      return geom ? geom.containsPoint(local.x, local.y, this.getVertices()) : false;
    }

    // --- Offscreen Bezel Rasterization & Render Pipeline ---
    _rasterizeLayerCanvas(existing, vertices, style, drawFn) {
      if (typeof document === 'undefined') return null;
      const oh = style?.outerHighlight;
      const pad = (oh?.enabled ? (oh.blur ?? oh.spread ?? oh.reach ?? 18) : 4) + 12;
      const hw = (this.dimensions.wBase * 0.5 + this.dimensions.apex) + pad;
      const hh = (this.dimensions.hBase * 0.5 + this.dimensions.apex) + pad;
      const cw = Math.max(1, Math.ceil(hw * 2));
      const ch = Math.max(1, Math.ceil(hh * 2));

      const canvas = existing || document.createElement('canvas');
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const bCtx = canvas.getContext('2d');
      bCtx.setTransform(1, 0, 0, 1, 0, 0);
      bCtx.clearRect(0, 0, cw, ch);
      bCtx.setTransform(1, 0, 0, 1, cw * 0.5, ch * 0.5);
      drawFn(bCtx, vertices, style);
      return { canvas, halfW: cw * 0.5, halfH: ch * 0.5 };
    }

    _rasterizeBezelCache(bezel, vertices, style = this.style) {
      const res = this._rasterizeLayerCanvas(this._cachedBezel, vertices, style, (bCtx, verts, st) => bezel.renderFrameBezel(bCtx, verts, st));
      if (!res) return;
      this._cachedBezel = res.canvas;
      this._bezelHalfW = res.halfW;
      this._bezelHalfH = res.halfH;
      this._cachedBezelKey = getBezelStyleKey(style);
      this._dirtyBezel = false;
    }

    /**
     * Primary retained-mode Canvas 2D render pipeline for this node and its children.
     * @param {CanvasRenderingContext2D} ctx - Target 2D rendering context.
     */
    render(ctx) {
      if (!this.visible) return;

      // Fast Viewport Frustum Culling for leaf nodes (skips off-screen rendered items)
      if (this.parent && this.children.length === 0 && !this.clipContent) {
        const wx = this.worldMatrix[4];
        const wy = this.worldMatrix[5];
        const wScale = Math.max(0.25, Math.hypot(this.worldMatrix[0], this.worldMatrix[1]));
        const maxExtent = (this.dimensions.wBase * 0.5 + this.dimensions.apex + 40) * wScale;
        const cw = ctx.canvas?.width || 2500;
        const ch = ctx.canvas?.height || 2500;
        if (wx + maxExtent < 0 || wx - maxExtent > cw || wy + maxExtent < 0 || wy - maxExtent > ch) {
          return;
        }
      }

      const cAlpha = (this.contentAlpha !== undefined) ? Math.max(0, Math.min(1, this.contentAlpha)) : 1.0;

      ctx.save();
      try {
        if (this.alpha !== undefined && this.alpha < 1.0) {
          ctx.globalAlpha *= Math.max(0, this.alpha);
        }
        if (this.ghost) {
          ctx.globalAlpha *= 0.35;
        }

        // Apply world transform
        const w = this.worldMatrix;
        ctx.setTransform(w[0], w[1], w[2], w[3], w[4], w[5]);

        const vertices = this.getVertices();

        // 1. Render Frame Bezel (Shared Atlas Stamp, Cached Bitmap, or Direct Vector Path)
        const atlas = global.HexFrameAtlas;
        const btnTrait = this.getTrait('button');
        const isHovered = (!this.ghost && btnTrait) ? (btnTrait.state === 'hovered' || btnTrait.state === 'pressed' || btnTrait.active) : false;
        const isSidebarBtn = this.isSidebarButton || (typeof this.id === 'string' && (
          this.id.startsWith('btn-nav-') ||
          this.id.startsWith('btn-ctrl-') ||
          this.id.startsWith('btn-spell-slot-') ||
          this.id.startsWith('btn-mat-slot-') ||
          this.id.startsWith('btn-comp-') ||
          this.id === 'native-top-stat-pod' ||
          this.id === 'native-bot-stat-pod'
        ));
        const hasChildren = this.children.length > 0;
        const bezel = global.HexBezelRenderer;
        let activeStyle = this.style;

        // Auto-Highlight Mode: Standard Double Wireframe Borders (Orange #ff9214 by default, or Yellow #fde047 with orange on hover/click)
        if (this.highlight && bezel && this.style && !this.ghost) {
          const isYellow = this.highlightColor === 'yellow' || this.highlightColor === '#fde047';
          const isCyan = this.highlightColor === 'cyan' || this.highlightColor === '#38bdf8' || this.highlightColor === '#06b6d4';
          const hlColor = isCyan ? '#38bdf8' : ((isYellow && isHovered) ? '#ff9214' : (isYellow ? '#fde047' : (this.highlightColor || '#ff9214')));
          activeStyle = {
            ...this.style,
            innerHighlight: {
              ...(this.style.innerHighlight || {}),
              enabled: true,
              color: hlColor,
              sharpEdgeColor: hlColor,
              spread: 8,
              intensity: 0.85,
              steps: 3
            },
            outerHighlight: {
              ...(this.style.outerHighlight || {}),
              enabled: true,
              color: hlColor,
              sharpEdgeColor: hlColor,
              blur: 8,
              intensity: 0.85,
              steps: 3
            }
          };
        } else if (bezel && isHovered && isSidebarBtn && this.style && !this.ghost) {
          const isSpellBtn = typeof this.id === 'string' && this.id.startsWith('btn-spell-slot-');
          const prim = isSpellBtn ? (this.elemInfo?.color || this.spellData?.prim || '#ff9214') : '#ff9214';
          const sec = isSpellBtn ? (this.elemInfo?.sec || this.spellData?.sec || '#ffffff') : '#ff9214';
          const innerThickness = this.style.innerHighlight?.stepThickness !== undefined
            ? (this.style.innerHighlight.stepThickness * (this.style.innerHighlight?.steps || 3))
            : (this.style.innerHighlight?.spread !== undefined
                ? this.style.innerHighlight.spread
                : (this.style.innerHighlight?.fade !== undefined ? this.style.innerHighlight.fade : 8));
          const innerSteps = this.style.innerHighlight?.steps !== undefined ? this.style.innerHighlight.steps : 3;

          activeStyle = {
            ...this.style,
            innerHighlight: {
              ...(this.style.innerHighlight || {}),
              enabled: true,
              color: prim,
              sharpEdgeColor: prim
            },
            outerHighlight: {
              ...(this.style.outerHighlight || {}),
              enabled: true,
              color: sec,
              sharpEdgeColor: sec,
              blur: innerThickness,
              intensity: 0.80,
              steps: innerSteps
            }
          };
        }

        const styleKey = (bezel && this.cacheBezel) ? getBezelStyleKey(activeStyle) : '';

        if (!hasChildren && !isSidebarBtn && this.atlasKey && atlas && atlas.enabled && !this.highlight) {
          const stamp = atlas.getButtonStamp(this.atlasKey, isHovered);
          if (stamp) {
            ctx.drawImage(stamp.canvas, -stamp.halfW, -stamp.halfH);
          }
        } else if (bezel) {
          if (hasChildren) {
            // Container background renders as base layer underneath traits and children
            if (this.cacheBezel) {
              if (!this._cachedBg || this._dirtyGeometry || this._dirtyBezel || this._cachedBgKey !== styleKey) {
                const res = this._rasterizeLayerCanvas(this._cachedBg, vertices, activeStyle, (bCtx, verts, st) => bezel.renderFrameBackground(bCtx, verts, st));
                if (res) {
                  this._cachedBg = res.canvas; this._bgHalfW = res.halfW; this._bgHalfH = res.halfH;
                  this._cachedBgKey = styleKey;
                }
              }
              if (this._cachedBg) ctx.drawImage(this._cachedBg, -this._bgHalfW, -this._bgHalfH);
            } else {
              bezel.renderFrameBackground(ctx, vertices, activeStyle);
            }
          } else if (this.cacheBezel) {
            if (!this._cachedBezel || this._dirtyGeometry || this._dirtyBezel || this._cachedBezelKey !== styleKey) {
              this._rasterizeBezelCache(bezel, vertices, activeStyle);
            }
            if (this._cachedBezel) {
              ctx.drawImage(this._cachedBezel, -this._bezelHalfW, -this._bezelHalfH);
            }
          } else {
            bezel.renderFrameBezel(ctx, vertices, activeStyle);
          }
        }

        // 2. Render Node Traits & 3. Internally Nested Children (Clipped to Aperture)
        if (cAlpha > 0.001) {
          ctx.save();
          if (cAlpha < 0.999) ctx.globalAlpha *= cAlpha;
          this.traits.forEach(trait => {
            if (typeof trait.render === 'function') {
              try {
                trait.render(ctx, this);
              } catch (err) {
                console.warn(`Error rendering trait ${trait.name || ''} on node ${this.id}:`, err);
              }
            }
          });

          if (hasChildren) {
            ctx.save();
            try {
              if (this.clipContent) {
                const geom = global.HexFrameGeometry;
                if (geom) {
                  geom.buildPath(ctx, vertices);
                  ctx.clip();
                }
              }
              for (let i = 0; i < this.children.length; i++) {
                this.children[i].render(ctx);
              }
            } finally {
              ctx.restore();
            }
          }
          ctx.restore();
        }

        // 4. Render Frame Borders ON TOP of Children (contents layer under borders, over background)
        if (hasChildren && bezel) {
          if (this.cacheBezel) {
            if (!this._cachedBorder || this._dirtyGeometry || this._dirtyBezel || this._cachedBorderKey !== styleKey) {
              const res = this._rasterizeLayerCanvas(this._cachedBorder, vertices, activeStyle, (bCtx, verts, st) => bezel.renderFrameBorders(bCtx, verts, st));
              if (res) {
                this._cachedBorder = res.canvas; this._borderHalfW = res.halfW; this._borderHalfH = res.halfH;
                this._cachedBorderKey = styleKey;
                this._dirtyBezel = false;
              }
            }
            if (this._cachedBorder) ctx.drawImage(this._cachedBorder, -this._borderHalfW, -this._borderHalfH);
          } else {
            bezel.renderFrameBorders(ctx, vertices, activeStyle);
          }
        }

        // Ghost Mode: Grounded dark translucent veil over button surface
        if (this.ghost) {
          const geom = global.HexFrameGeometry;
          if (geom) {
            ctx.save();
            geom.buildPath(ctx, vertices);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.40)';
            ctx.fill();
            ctx.restore();
          }
        }
      } finally {
        ctx.restore();
      }

      // 5. Render Tethered Satellite Children & Filaments (Outside Frame)
      if (this.tetheredChildren.length > 0 && cAlpha > 0.001) {
        ctx.save();
        if (cAlpha < 0.999) ctx.globalAlpha *= cAlpha;
        for (let i = 0; i < this.tetheredChildren.length; i++) {
          const child = this.tetheredChildren[i];
          const tetherTrait = child.getTrait('tether');
          if (tetherTrait && typeof tetherTrait.renderConnector === 'function') {
            tetherTrait.renderConnector(ctx, this, child);
          }
          child.render(ctx);
        }
        ctx.restore();
      }
    }
  }

  global.HexNode = HexNode;
  if (global.ROLL_CALL && typeof global.ROLL_CALL.set === 'function') {
    global.ROLL_CALL.set('Hex_Node', HexNode);
  }
})(typeof window !== 'undefined' ? window : this);
