/**
 * @fileoverview cells/hex_ui/Hex_UI_Engine_1.1.js - Multi-Part Cell: Part 1.1 of Hex_UI_Engine
 * @description Hit-Testing, input coordinate mapping, pointer & wheel event routing into Hex UI scene graph.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const Proto = (global.HexUIEngineClass && global.HexUIEngineClass.prototype) ||
                (global.HexUIEngine && Object.getPrototypeOf(global.HexUIEngine));

  if (!Proto) {
    console.error('[Hex_UI_Engine_1.1] HexUIEngineClass prototype not found. Ensure Hex_UI_Engine_1.0.js is loaded first.');
    return;
  }

  // --- Input Routing & Inverse Hit Testing ---
  Proto.hitTestNode = function(node, sx, sy) {
    if (!node || !node.visible || node.animating) return null;

    const isInside = node.containsScreenPoint(sx, sy);

    // If node clips content, normal children can only be hit if point is inside this node
    if (!node.clipContent || isInside) {
      for (let i = node.children.length - 1; i >= 0; i--) {
        const hit = this.hitTestNode(node.children[i], sx, sy);
        if (hit) return hit;
      }
    }

    // Tethered children are outside the clipping boundary
    for (let i = node.tetheredChildren.length - 1; i >= 0; i--) {
      const hit = this.hitTestNode(node.tetheredChildren[i], sx, sy);
      if (hit) return hit;
    }

    if (isInside && !node.inert && node.pointerEvents !== 'none') {
      return node;
    }
    return null;
  };

  Proto.hasForegroundOverlay = function() {
    return !!(this.foregroundOverlay && this.foregroundOverlay.visible);
  };

  Proto._getActivePromoPopup = function() {
    const ov = this.studioOverlay;
    return (ov && ov.visible && ov.id === 'polyeris-promo-popup') ? ov : null;
  };

  Proto._hitTestPromoPopup = function(sx, sy) {
    const ov = this._getActivePromoPopup();
    if (!ov) return null;
    const hit = this.hitTestNode(ov, sx, sy);
    if (hit) return hit;

    const menu = global.PolyerisMenuAndHUD;
    const allowed = [
      menu?.leftButtons?.[0], // Cancel
      menu?.leftButtons?.[3], // Left Arrow
      menu?.leftButtons?.[4], // Right Arrow
      menu?.rightButtons?.[5] // Confirm
    ];
    for (let i = 0; i < allowed.length; i++) {
      const btn = allowed[i];
      if (btn && btn.visible && !btn.inert && !btn.ghost && btn.containsScreenPoint?.(sx, sy)) {
        return btn;
      }
    }
    return null;
  };

  Proto.hitTestActiveLayer = function(sx, sy) {
    if (this.hasForegroundOverlay()) {
      return this.hitTestNode(this.foregroundRoot, sx, sy);
    }
    if (!this.baseLayerVisible || !this.baseLayerInteractive) return null;
    if (this._getActivePromoPopup()) {
      return this._hitTestPromoPopup(sx, sy);
    }
    return this.hitTestNode(this.root, sx, sy);
  };

  Proto._findScrollableList = function(hit) {
    if (!hit) return null;
    const isScrollable = (l) => !!(l && l.allowManualScroll && (typeof l.getMaxScroll !== 'function' || l.getMaxScroll() > 0));
    let curr = hit;
    while (curr) {
      const list = curr.getTrait('list');
      if (isScrollable(list)) return list;
      if (curr === this.rightSidebar && curr.children) {
        const activeCol = (curr.children[window.COSMOS_STATE?.rightSidebarActiveCol || 0]) || curr.children.find(c => c.visible && c.getTrait('list'));
        const colList = activeCol?.getTrait?.('list');
        if (isScrollable(colList)) return colList;
      }
      curr = curr.parent;
    }
    const scanOverlay = (node) => {
      if (!node || !node.visible) return null;
      const list = node.getTrait('list');
      if (isScrollable(list)) return list;
      for (let i = 0; i < (node.children?.length || 0); i++) {
        const found = scanOverlay(node.children[i]);
        if (found) return found;
      }
      return null;
    };
    if (this.studioOverlay && this.studioOverlay.visible) {
      let p = hit;
      while (p && p !== this.studioOverlay) p = p.parent;
      if (p === this.studioOverlay) return scanOverlay(this.studioOverlay);
    }
    return null;
  };

  Proto.bindEvents = function() {
    if (!this.canvas) return;

    const touchState = { id: null, startX: 0, startY: 0, lastY: 0, lastTime: 0, vy: 0, list: null, scrolling: false };
    const clearTouchScroll = () => {
      touchState.id = null; touchState.list = null; touchState.scrolling = false; touchState.vy = 0;
    };
    const findTouch = (list, id) => {
      for (let i = 0; i < (list?.length || 0); i++) {
        if (list[i].identifier === id) return list[i];
      }
      return null;
    };

    const getPos = (e) => {
      const t = (e.touches && e.touches[0]) ? e.touches[0] : ((e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : e);
      const clientX = t.clientX ?? 0;
      const clientY = t.clientY ?? 0;
      if (this.isPortrait) {
        return { x: clientY, y: window.innerWidth - clientX };
      }
      const r = this.canvas.getBoundingClientRect();
      const sx = r.width > 0 ? (this.canvas.width / r.width) : 1;
      const sy = r.height > 0 ? (this.canvas.height / r.height) : 1;
      return { x: (clientX - r.left) * sx, y: (clientY - r.top) * sy };
    };

    const isSyntheticMouse = (e) => !!e?.sourceCapabilities?.firesTouchEvents || (performance.now() - (global.__LAST_CANVAS_TOUCH_MS || -9999) < 700);
    const markTouch = () => { global.__LAST_CANVAS_TOUCH_MS = performance.now(); };

    this.canvas.addEventListener('mousemove', (e) => {
      if (isSyntheticMouse(e)) return;
      const pos = getPos(e);
      let hit = null;
      if (this.hasForegroundOverlay()) {
        hit = this.hitTestNode(this.foregroundRoot, pos.x, pos.y);
      } else if (!this.baseLayerVisible || !this.baseLayerInteractive) {
        hit = null;
      } else if (global.GameSettingsRenamePopup?.isOpen?.() && global.GameSettingsRenamePopup.frameNode) {
        hit = this.hitTestNode(global.GameSettingsRenamePopup.frameNode, pos.x, pos.y);
      } else if (global.TurnConfirmPopup?.isOpen?.() && global.TurnConfirmPopup.frameNode) {
        hit = this.hitTestNode(global.TurnConfirmPopup.frameNode, pos.x, pos.y);
        if (!hit) {
          if (global.TurnConfirmPopup.isMenuModal?.()) {
            const btnRet = global.UISidebarDeck?.leftButtonNodes?.[0];
            if (btnRet && btnRet.containsScreenPoint?.(pos.x, pos.y)) hit = btnRet;
            if (!hit) {
              const btnEnd = global.UISidebarDeck?.rightButtonNodes?.[5];
              if (btnEnd && !btnEnd.ghost && btnEnd.containsScreenPoint?.(pos.x, pos.y)) hit = btnEnd;
            }
          } else {
            const btnPlace = global.UISidebarDeck?.rightButtonNodes?.[4];
            if (btnPlace && btnPlace.containsScreenPoint?.(pos.x, pos.y)) hit = btnPlace;
          }
        }
      } else if (this._getActivePromoPopup()) {
        hit = this._hitTestPromoPopup(pos.x, pos.y);
      } else {
        hit = this.hitTestNode(this.root, pos.x, pos.y);
      }

      if (hit !== this.hoveredNode) {
        if (this.hoveredNode) {
          const btn = this.hoveredNode.getTrait('button');
          if (btn) btn.handlePointerLeave();
        }
        this.hoveredNode = hit;
        if (this.hoveredNode) {
          const btn = this.hoveredNode.getTrait('button');
          if (btn) btn.handlePointerEnter();
        }
      }
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (isSyntheticMouse(e)) return;
      const pos = getPos(e);
      if (!this.hasForegroundOverlay() && this.baseLayerVisible && this.baseLayerInteractive) {
        if (global.GameSettingsRenamePopup?.isOpen?.() && global.GameSettingsRenamePopup.frameNode) {
          const frame = global.GameSettingsRenamePopup.frameNode;
          const hitPopup = this.hitTestNode(frame, pos.x, pos.y);
          if (!hitPopup) {
            if (!frame.animating) global.GameSettingsRenamePopup.cancel();
            return;
          }
        } else if (global.TurnConfirmPopup?.isOpen?.() && global.TurnConfirmPopup.frameNode) {
          const frame = global.TurnConfirmPopup.frameNode;
          const hitPopup = this.hitTestNode(frame, pos.x, pos.y);
          const btnPlace = global.UISidebarDeck?.rightButtonNodes?.[4];
          const btnEnd = global.UISidebarDeck?.rightButtonNodes?.[5];
          const hitConfirmBtn = !!((btnPlace && btnPlace.containsScreenPoint?.(pos.x, pos.y)) || (btnEnd && !btnEnd.ghost && btnEnd.containsScreenPoint?.(pos.x, pos.y)));
          if (!hitPopup && !hitConfirmBtn) {
            if (!frame.animating) global.TurnConfirmPopup.close();
            return;
          }
        }
      }
      const hit = this.hitTestActiveLayer(pos.x, pos.y);
      this.pressedNode = hit;
      if (hit) {
        this.lastClickedNode = hit;
        const btn = hit.getTrait('button');
        if (btn) btn.handlePointerDown();
      }
    });

    this.canvas.addEventListener('touchstart', (e) => {
      markTouch();
      const t = e.touches && e.touches[0];
      if (!t || e.touches.length !== 1) { clearTouchScroll(); return; }
      const pos = getPos(t);
      if (!this.hasForegroundOverlay() && this.baseLayerVisible && this.baseLayerInteractive) {
        if (global.GameSettingsRenamePopup?.isOpen?.() && global.GameSettingsRenamePopup.frameNode) {
          const frame = global.GameSettingsRenamePopup.frameNode;
          const hitPopup = this.hitTestNode(frame, pos.x, pos.y);
          if (!hitPopup) {
            if (!frame.animating) global.GameSettingsRenamePopup.cancel();
            return;
          }
        } else if (global.TurnConfirmPopup?.isOpen?.() && global.TurnConfirmPopup.frameNode) {
          const frame = global.TurnConfirmPopup.frameNode;
          const hitPopup = this.hitTestNode(frame, pos.x, pos.y);
          const btnPlace = global.UISidebarDeck?.rightButtonNodes?.[4];
          const btnEnd = global.UISidebarDeck?.rightButtonNodes?.[5];
          const hitConfirmBtn = !!((btnPlace && btnPlace.containsScreenPoint?.(pos.x, pos.y)) || (btnEnd && !btnEnd.ghost && btnEnd.containsScreenPoint?.(pos.x, pos.y)));
          if (!hitPopup && !hitConfirmBtn) {
            if (!frame.animating) global.TurnConfirmPopup.close();
            return;
          }
        }
      }
      const hit = this.hitTestActiveLayer(pos.x, pos.y);
      this.pressedNode = hit;
      if (hit) {
        this.lastClickedNode = hit;
        if (hit.getTrait('button')) hit.getTrait('button').handlePointerDown();
      }
      const scrollList = this._findScrollableList(hit);
      if (scrollList) {
        touchState.id = t.identifier;
        touchState.startX = t.clientX;
        touchState.startY = t.clientY;
        touchState.lastY = t.clientY;
        touchState.lastTime = performance.now();
        touchState.vy = 0;
        touchState.list = scrollList;
        touchState.scrolling = false;
      } else {
        clearTouchScroll();
      }
    }, { passive: true });

    window.addEventListener('touchmove', (e) => {
      if (e.target === this.canvas) markTouch();
      if (touchState.id === null || !touchState.list) return;
      const t = findTouch(e.touches, touchState.id);
      if (!t) return;
      if (!touchState.scrolling) {
        if (Math.hypot(t.clientX - touchState.startX, t.clientY - touchState.startY) <= 8) return;
        touchState.scrolling = true;
        if (this.pressedNode) {
          const btn = this.pressedNode.getTrait('button');
          if (btn) btn.state = 'idle';
          this.pressedNode = null;
        }
      }
      if (e.cancelable) e.preventDefault();
      const now = performance.now();
      const dy = t.clientY - touchState.lastY;
      const r = this.canvas.getBoundingClientRect();
      const backScaleY = r.height > 0 ? (this.canvas.height / r.height) : 1;
      const wm = touchState.list.node?.worldMatrix;
      const nodeScaleY = wm ? Math.max(0.1, Math.hypot(wm[2], wm[3])) : 1;
      const dyLocal = (dy * backScaleY) / nodeScaleY;
      touchState.list.scrollBy(dyLocal, true);
      const dt = Math.max(0.008, (now - touchState.lastTime) * 0.001);
      touchState.vy = touchState.vy * 0.35 + (dyLocal / dt) * 0.65;
      touchState.lastY = t.clientY;
      touchState.lastTime = now;
      global.BoardRenderer?.render?.();
    }, { passive: false });

    window.addEventListener('mouseup', (e) => {
      if (isSyntheticMouse(e)) return;
      if (this.pressedNode) {
        const pos = getPos(e);
        const wasInside = this.pressedNode.containsScreenPoint(pos.x, pos.y);
        const btn = this.pressedNode.getTrait('button');
        if (btn) btn.handlePointerUp(wasInside);
        this.pressedNode = null;
      }
    });

    window.addEventListener('touchend', (e) => {
      if (e.target === this.canvas) {
        markTouch();
        if (e.cancelable) e.preventDefault();
      }
      const t = (touchState.id !== null) ? findTouch(e.changedTouches, touchState.id) : ((e.changedTouches && e.changedTouches[0]) || e);
      if (touchState.scrolling && t) {
        if (Math.abs(touchState.vy) > 60) {
          const flick = Math.max(-420, Math.min(420, touchState.vy * 0.14));
          touchState.list?.scrollBy?.(flick, false);
        }
        this.pressedNode = null;
        clearTouchScroll();
        return;
      }
      if (t) clearTouchScroll();
      if (this.pressedNode) {
        const pos = getPos(t || e);
        const wasInside = this.pressedNode.containsScreenPoint(pos.x, pos.y);
        const btn = this.pressedNode.getTrait('button');
        if (btn) btn.handlePointerUp(wasInside, true);
        this.pressedNode = null;
        this.hoveredNode = null;
      }
    }, { passive: false });

    window.addEventListener('touchcancel', (e) => {
      if (e?.target === this.canvas) markTouch();
      clearTouchScroll();
      if (this.pressedNode) {
        const btn = this.pressedNode.getTrait('button');
        if (btn) btn.handlePointerUp(false, true);
        this.pressedNode = null;
        this.hoveredNode = null;
      }
    }, { passive: true });

    this.canvas.addEventListener('wheel', (e) => {
      if (this.hasForegroundOverlay() || !this.baseLayerVisible || !this.baseLayerInteractive) return;
      if (global.TurnConfirmPopup?.isOpen?.() || global.GameSettingsRenamePopup?.isOpen?.() || this._getActivePromoPopup()) return;
      const pos = getPos(e);
      const hit = this.hitTestNode(this.root, pos.x, pos.y);
      if (hit) {
        // Check if hit node or any ancestor has ListTrait
        let curr = hit;
        while (curr) {
          const list = curr.getTrait('list');
          if (list) {
            list.handleWheel(e.deltaY);
            e.preventDefault();
            break;
          }
          if (curr === this.rightSidebar && curr.children) {
            const activeCol = (curr.children[window.COSMOS_STATE?.rightSidebarActiveCol || 0]) || curr.children.find(c => c.visible && c.getTrait('list'));
            if (activeCol && activeCol.getTrait('list')) {
              activeCol.getTrait('list').handleWheel(e.deltaY);
              e.preventDefault();
              break;
            }
          }
          if (curr === this.boardFrame && !this.studioOverlay?.visible) {
            const activeRen = (global.NyxRenderer?.mounted && global.NyxRenderer)
              || (global.PolyerisRenderer?.mounted && global.PolyerisRenderer)
              || global.BoardRenderer;
            if (activeRen?.setZoom) {
              const curZ = global.COSMOS_STATE?.targetZoom ?? activeRen.targetZoom ?? 1.0;
              const factor = e.deltaY < 0 ? 1.08 : 0.92;
              activeRen.setZoom(curZ * factor, 0, 0);
              e.preventDefault();
              break;
            }
          }
          curr = curr.parent;
        }
      }
    }, { passive: false });
  };

  // If engine instance already initialized canvas before 1.1 loaded, bind immediately
  if (global.HexUIEngine && global.HexUIEngine.canvas && !global.HexUIEngine._eventsBound) {
    global.HexUIEngine.bindEvents();
    global.HexUIEngine._eventsBound = true;
  }
})(typeof window !== 'undefined' ? window : this);

