/**
 * @fileoverview cells/Board_Camera_Controller.js - Board Camera Pan, Zoom & Viewport Controller
 * @description Manages camera dragging, wheel zooming, pan/zoom exponential smoothing,
 * camera reset actions, and responsive canvas resizing with WebGL warp render scaling.
 */

(function(global) {
  'use strict';

  class BoardCameraControllerClass {
    constructor() {
      this.state = null;
      this.dom = null;
      this.engine = null;
      this.audio = null;
      this._touchPanActive = false;
      this._pinchActive = false;
      this.recenterNode = null;
      this._recenterAlpha = 0;
      this._recenterAngle = 0;
    }

    init(state, dom, engine, audio) {
      this.state = state;
      this.dom = dom;
      this.engine = engine;
      this.audio = audio || global.AudioSynth;

      this.initDragAndZoom();
      this.initResetButton();
      this.initRecenterChevron();
      this.initResizeListener();
    }

    getActiveRenderer() {
      return (global.NyxRenderer?.mounted && global.NyxRenderer)
        || (global.PolyerisRenderer?.mounted && global.PolyerisRenderer)
        || global.BoardRenderer;
    }

    isActiveMatchVisible() {
      const eng = this.engine, st = this.state;
      if (!eng || !st || !eng.baseLayerVisible || !eng.baseLayerInteractive) return false;
      if (eng.hasForegroundOverlay?.() || eng.studioOverlay?.visible) return false;
      if (st.cameraLocked || global.GameState?.cameraLocked) return false;
      if (global.NyxRenderer?.mounted) {
        const nyx = global.NyxState, fx = global.NyxBoardFX, em = global.NyxEndMatch;
        return !!(nyx?.matchStarted && !fx?.matchStartAnim && !fx?.matchEndAnim && !em?.isEndingMatch);
      }
      if (global.PolyerisRenderer?.mounted) {
        const ps = global.PolyerisState, pr = global.PolyerisRenderer;
        return !!(ps?.gameStarted && !pr.matchStartAnim && !pr.matchEndAnim);
      }
      if (global.BoardRenderer?.mountedEngine) {
        const gs = global.GameState;
        return !!(gs?.matchStarted && !gs?.isMatchStarting && !gs?.isMatchEnding);
      }
      return false;
    }

    resetActiveCamera() {
      const activeRen = this.getActiveRenderer();
      if (activeRen?.resetCamera) {
        activeRen.resetCamera(false);
      } else if (this.state) {
        this.state.targetPanX = 0;
        this.state.targetPanY = 0;
        this.state.targetZoom = 1.0;
      }
      if (this.audio) this.audio.playClick();
    }

    getSoftPanLimits() {
      const bf = this.engine?.boardFrame;
      const frameW = bf?.dimensions?.wBase || 900;
      const frameH = bf?.dimensions?.hBase || 790;
      const halfW = frameW * 0.5;
      const halfH = frameH * 0.5;
      let boardHalfW = halfW * 0.6;
      let boardHalfH = halfH * 0.6;

      if (global.PolyerisRenderer?.mounted) {
        const isFull = global.PolyerisState?.isFullBoard ? global.PolyerisState.isFullBoard() : true;
        const m = global.PolyerisBoardMath?.getBoardMetrics?.(isFull) || { spanV: 32.5, spanH: 34.5 };
        const pr = global.PolyerisRenderer;
        const hr = (pr.baseHexRadius || pr.hexRadius || 32) * (pr.zoom || 0.72);
        boardHalfW = m.spanH * 0.5 * hr;
        boardHalfH = m.spanV * 0.5 * hr;
      } else if (global.NyxRenderer?.mounted) {
        const r = global.NyxState?.boardRadius || 6;
        const hr = global.NyxRenderer.hexRadius || 36;
        boardHalfW = (r + 1.5) * Math.sqrt(3) * hr;
        boardHalfH = (r + 1.5) * 1.5 * hr;
      } else if (global.BoardRenderer) {
        const r = global.GameState?.boardRadius || 6;
        const hr = global.BoardRenderer.hexRadius || 24;
        boardHalfW = (r + 1.5) * Math.sqrt(3) * hr;
        boardHalfH = (r + 1.5) * 1.5 * hr;
      }

      const softX = Math.max(boardHalfW + halfW * 0.72, halfW * 1.05);
      const softY = Math.max(boardHalfH + halfH * 0.72, halfH * 1.05);
      return { softX, softY, hardX: softX * 1.22, hardY: softY * 1.22, boardHalfW, boardHalfH, halfW, halfH };
    }

    applyPanDelta(dx, dy) {
      const st = this.state;
      if (!st) return;
      const lim = this.getSoftPanLimits();
      const stepAxis = (val, delta, soft, hard) => {
        let eff = delta;
        if ((val > soft && delta > 0) || (val < -soft && delta < 0)) {
          const over = Math.min(1, (Math.abs(val) - soft) / Math.max(1, hard - soft));
          eff = delta * Math.max(0.08, 0.35 * (1 - over));
        }
        return Math.max(-hard, Math.min(hard, val + eff));
      };
      st.targetPanX = stepAxis(st.targetPanX || 0, dx, lim.softX, lim.hardX);
      st.targetPanY = stepAxis(st.targetPanY || 0, dy, lim.softY, lim.hardY);
    }

    initDragAndZoom() {
      const { canvasBoard, viewport } = this.dom;
      const state = this.state;
      const engine = this.engine;

      if (!canvasBoard || !viewport) return;

      const toBackingPos = (clientX, clientY) => {
        const rect = canvasBoard.getBoundingClientRect();
        const sx = rect.width > 0 ? (canvasBoard.width / rect.width) : 1;
        const sy = rect.height > 0 ? (canvasBoard.height / rect.height) : 1;
        return { x: (clientX - rect.left) * sx, y: (clientY - rect.top) * sy };
      };

      const getStageScale = () => global.ResponsiveViewportAdapter?.stageScale || engine?.stageScale || 1.0;
      const isSyntheticMouse = (e) => !!e?.sourceCapabilities?.firesTouchEvents || (performance.now() - (global.__LAST_CANVAS_TOUCH_MS || -9999) < 700);

      canvasBoard.addEventListener('mousedown', (e) => {
        if (isSyntheticMouse(e) || state.cameraLocked) return;
        const pos = toBackingPos(e.clientX, e.clientY);
        const hit = engine.hitTestNode(engine.root, pos.x, pos.y);
        if (hit === engine.boardFrame || hit === engine.root) {
          state.isDraggingBoard = true;
          state.lastMouseX = e.clientX;
          state.lastMouseY = e.clientY;
          viewport.style.cursor = 'grabbing';
        }
      });

      window.addEventListener('mousemove', (e) => {
        if (isSyntheticMouse(e) || !state.isDraggingBoard || state.cameraLocked) return;
        const sc = getStageScale();
        const dx = (e.clientX - state.lastMouseX) / sc;
        const dy = (e.clientY - state.lastMouseY) / sc;
        this.applyPanDelta(dx, dy);
        state.lastMouseX = e.clientX;
        state.lastMouseY = e.clientY;
      });

      window.addEventListener('mouseup', (e) => {
        if (isSyntheticMouse(e)) return;
        if (state.isDraggingBoard) {
          state.isDraggingBoard = false;
          viewport.style.cursor = 'default';
        }
      });

      let touchPanActive = false;
      let touchLastX = 0;
      let touchLastY = 0;
      let pinchActive = false;
      let pinchStartDist = 0;
      let pinchStartZoom = 1.0;
      let pinchMidX = 0;
      let pinchMidY = 0;
      const syncTouchFlags = () => {
        this._touchPanActive = touchPanActive;
        this._pinchActive = pinchActive;
      };

      const getActiveRenderer = () => this.getActiveRenderer();

      const isBoardHit = (t) => {
        const pos = toBackingPos(t.clientX, t.clientY);
        const hit = engine.hitTestNode(engine.root, pos.x, pos.y);
        return hit === engine.boardFrame || hit === engine.root;
      };

      canvasBoard.addEventListener('touchstart', (e) => {
        if (state.cameraLocked || global.InputController?.isAnyCanvasOpen?.()) return;
        if (e.touches.length === 2) {
          const t0 = e.touches[0], t1 = e.touches[1];
          if (!isBoardHit(t0) && !isBoardHit(t1)) return;
          touchPanActive = false;
          pinchActive = true;
          syncTouchFlags();
          pinchStartDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
          const activeRen = getActiveRenderer();
          pinchStartZoom = state.targetZoom ?? activeRen?.targetZoom ?? 1.0;
          pinchMidX = (t0.clientX + t1.clientX) * 0.5;
          pinchMidY = (t0.clientY + t1.clientY) * 0.5;
          global.__LAST_CANVAS_TOUCH_MS = performance.now();
          global.__LAST_BOARD_PINCH_MS = performance.now();
          if (engine) engine.pressedNode = null;
          if (e.cancelable) e.preventDefault();
          return;
        }
        if (e.touches.length !== 1) { touchPanActive = false; syncTouchFlags(); return; }
        const t = e.touches[0];
        if (isBoardHit(t)) {
          touchPanActive = true;
          syncTouchFlags();
          touchLastX = t.clientX;
          touchLastY = t.clientY;
        }
      }, { passive: false });

      window.addEventListener('touchmove', (e) => {
        if (state.cameraLocked) return;
        if (pinchActive && e.touches.length === 2) {
          if (e.cancelable) e.preventDefault();
          const t0 = e.touches[0], t1 = e.touches[1];
          const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
          const midX = (t0.clientX + t1.clientX) * 0.5;
          const midY = (t0.clientY + t1.clientY) * 0.5;
          const sc = getStageScale();
          if (pinchStartDist > 10 && dist > 10) {
            const nextZoom = pinchStartZoom * (dist / pinchStartDist);
            const activeRen = getActiveRenderer();
            if (activeRen?.setZoom) activeRen.setZoom(nextZoom, 0, 0);
            else state.targetZoom = Math.max(0.4, Math.min(2.5, nextZoom));
          }
          this.applyPanDelta((midX - pinchMidX) / sc, (midY - pinchMidY) / sc);
          pinchMidX = midX;
          pinchMidY = midY;
          global.__LAST_BOARD_PINCH_MS = performance.now();
          return;
        }
        if (!touchPanActive || e.touches.length !== 1) return;
        const t = e.touches[0];
        const sc = getStageScale();
        this.applyPanDelta((t.clientX - touchLastX) / sc, (t.clientY - touchLastY) / sc);
        touchLastX = t.clientX;
        touchLastY = t.clientY;
      }, { passive: false });

      const endTouchGestures = (e) => {
        const count = e?.touches ? e.touches.length : 0;
        if (count < 2) pinchActive = false;
        if (count === 0) touchPanActive = false;
        else if (count === 1) {
          // Avoid sudden jump when lifting one finger out of a pinch
          touchPanActive = false;
        }
        syncTouchFlags();
      };
      window.addEventListener('touchend', endTouchGestures, { passive: true });
      window.addEventListener('touchcancel', endTouchGestures, { passive: true });
    }

    initResetButton() {
      const { btnResetCam } = this.dom;
      if (btnResetCam) {
        btnResetCam.addEventListener('click', () => this.resetActiveCamera());
      }
    }

    initRecenterChevron() {
      const eng = this.engine;
      const HexNode = global.HexNode;
      const ButtonTrait = global.HexTraits?.ButtonTrait;
      if (!eng || !HexNode || !ButtonTrait || !eng.setBoardOverlayNode) return;

      const self = this;
      const hexR = 46;
      const hexStyle = global.UIPodFactory?.makeStyle
        ? global.UIPodFactory.makeStyle('#10f000', 'rgba(5, 10, 20, 0.84)', false, 0.84)
        : {
            bgColor: 'rgba(5, 10, 20, 0.84)',
            bgOpacity: 0.84,
            innerHighlight: { enabled: true, color: '#10f000', sharpEdgeColor: '#10f000', spread: 8, intensity: 0.80, steps: 3 },
            outerHighlight: { enabled: false }
          };

      const node = new HexNode({
        id: 'board-recenter-chevron',
        position: { x: 0, y: 0 },
        wBase: Math.round(Math.sqrt(3) * hexR),
        hBase: hexR,
        apex: Math.round(hexR * 0.5),
        orientation: 'pointy',
        clipContent: false,
        visible: false,
        alpha: 0,
        style: hexStyle
      });
      node.isCustomSized = true;
      node.isSidebarButton = true;
      node.inert = true;

      node.addTrait({
        name: 'board-recenter-chevron-render',
        render(ctx, n) {
          const sprites = global.UIButtonSprites;
          if (!sprites || (n.alpha ?? 0) <= 0.01) return;
          const btn = n.getTrait('button');
          const isHovered = btn ? (btn.state === 'hovered' || btn.state === 'pressed') : false;
          const isPressed = btn ? (btn.state === 'pressed') : false;
          const accent = isHovered ? '#ff9214' : '#38bdf8';
          const pulse = 1.0 + 0.05 * Math.sin((self.state?.time || 0) * 4.5);

          ctx.save();
          if (!isPressed) ctx.scale(pulse, pulse);
          sprites.drawArrow(ctx, 0, 0, 58, self._recenterAngle, {
            color: accent,
            sharpColor: isHovered ? '#ff9214' : '#ffffff',
            isHovered,
            isPressed
          });
          ctx.restore();
        }
      });

      node.addTrait(new ButtonTrait({
        hoverGlowColor: '#ff9214',
        hoverOutline: false,
        soundClick: false,
        onClick: () => {
          if (self._recenterAlpha <= 0.12) return;
          const btn = node.getTrait('button');
          if (btn) btn.state = 'idle';
          self.resetActiveCamera();
        }
      }));

      this.recenterNode = node;
      eng.setBoardOverlayNode(node);
    }

    initResizeListener() {
      const { canvasWarp, canvasBoard, sliderFrameW, sliderFrameH, sliderFrameApex, valFrameW, valFrameH, valFrameApex, lblFrameFootprint } = this.dom;
      const state = this.state;
      const engine = this.engine;

      const resize = () => {
        if (global.ResponsiveViewportAdapter?._initialized) {
          global.ResponsiveViewportAdapter.syncViewport();
        } else {
          const w = window.innerWidth;
          const h = window.innerHeight;
          const isPortrait = h > w;

          const warpScale = state.warpRenderScale || 0.75;
          if (canvasWarp) {
            canvasWarp.width = Math.round(w * warpScale);
            canvasWarp.height = Math.round(h * warpScale);
          }

          const gameW = isPortrait ? h : w;
          const gameH = isPortrait ? w : h;

          if (canvasBoard) {
            canvasBoard.width = gameW;
            canvasBoard.height = gameH;
            if (isPortrait) canvasBoard.classList.add('portrait-mode');
            else canvasBoard.classList.remove('portrait-mode');
          }

          if (engine) {
            engine.isPortrait = isPortrait;
            engine.resize(gameW, gameH);
          }
          if (global.NativeStatPod?.resize) global.NativeStatPod.resize(gameW, gameH);
        }

        const studio = global.SigilEmblemStudio;
        if (studio && (!studio.containerNode || !studio.containerNode.isCustomSized)) {
          state.frameW = 900;
          state.frameH = 790;
          state.frameApex = 250;
          state.frameOrientation = 'flat';
          if (sliderFrameW) sliderFrameW.value = state.frameW;
          if (sliderFrameH) sliderFrameH.value = state.frameH;
          if (sliderFrameApex) sliderFrameApex.value = state.frameApex;
          if (valFrameW) valFrameW.textContent = `${state.frameW} px`;
          if (valFrameH) valFrameH.textContent = `${state.frameH} px`;
          if (valFrameApex) valFrameApex.textContent = `+${state.frameApex} px`;
          if (lblFrameFootprint) lblFrameFootprint.textContent = `1400 × 790 px`;
        }
      };

      window.addEventListener('resize', resize);
      resize();
    }

    /**
     * 60Hz tick: enforces soft elastic pan boundary recovery and updates the
     * auto-fading recenter chevron overlay when the user pans away from the board.
     */
    update() {
      const st = this.state;
      const eng = this.engine;
      if (!st || !eng) return;

      // 1. Soft max pan cap elastic spring-back after releasing drag/pinch
      if (!st.isDraggingBoard && !this._touchPanActive && !this._pinchActive) {
        const lim = this.getSoftPanLimits();
        if (Math.abs(st.targetPanX || 0) > lim.softX) {
          const clampedX = Math.max(-lim.softX, Math.min(lim.softX, st.targetPanX));
          st.targetPanX += (clampedX - st.targetPanX) * 0.22;
          if (Math.abs(st.targetPanX - clampedX) < 0.5) st.targetPanX = clampedX;
        }
        if (Math.abs(st.targetPanY || 0) > lim.softY) {
          const clampedY = Math.max(-lim.softY, Math.min(lim.softY, st.targetPanY));
          st.targetPanY += (clampedY - st.targetPanY) * 0.22;
          if (Math.abs(st.targetPanY - clampedY) < 0.5) st.targetPanY = clampedY;
        }
      }

      // 2. Auto-fading Recenter Chevron Arrow
      const node = this.recenterNode;
      const bf = eng.boardFrame;
      if (!node || !bf) return;

      const canShow = this.isActiveMatchVisible();
      const panX = st.panX || 0;
      const panY = st.panY || 0;
      const hudScale = eng.hudScale || 1.0;
      const frameW = bf.dimensions?.wBase || 900;
      const frameH = bf.dimensions?.hBase || 790;
      const insetX = Math.max(64, 84 * hudScale);
      const insetY = Math.max(72, 104 * hudScale);
      const rx = Math.max(80, frameW * 0.5 - insetX);
      const ry = Math.max(80, frameH * 0.5 - insetY);

      let targetAlpha = 0;
      if (canShow) {
        const lim = this.getSoftPanLimits();
        const fadeStartX = Math.max(lim.halfW * 0.85, lim.boardHalfW + lim.halfW * 0.25);
        const fadeFullX = Math.max(fadeStartX + 120, lim.boardHalfW + lim.halfW * 0.62);
        const fadeStartY = Math.max(lim.halfH * 0.85, lim.boardHalfH + lim.halfH * 0.25);
        const fadeFullY = Math.max(fadeStartY + 110, lim.boardHalfH + lim.halfH * 0.62);
        const tX = Math.max(0, Math.min(1, (Math.abs(panX) - fadeStartX) / Math.max(1, fadeFullX - fadeStartX)));
        const tY = Math.max(0, Math.min(1, (Math.abs(panY) - fadeStartY) / Math.max(1, fadeFullY - fadeStartY)));
        targetAlpha = Math.max(tX, tY);
      }

      this._recenterAlpha += (targetAlpha - this._recenterAlpha) * (targetAlpha > this._recenterAlpha ? 0.16 : 0.20);
      if (this._recenterAlpha < 0.01) this._recenterAlpha = 0;

      if (this._recenterAlpha > 0.01) {
        const dist = Math.hypot(panX, panY);
        if (dist > 1) {
          const ux = panX / dist;
          const uy = panY / dist;
          const tx = Math.abs(ux) > 1e-4 ? (rx / Math.abs(ux)) : 1e9;
          const ty = Math.abs(uy) > 1e-4 ? (ry / Math.abs(uy)) : 1e9;
          const tEdge = Math.min(tx, ty);
          node.position.x = bf.position.x + ux * tEdge;
          node.position.y = bf.position.y + uy * tEdge;
          // Base arrow sprite points UP (0 rad); align apex toward board center (ux, uy)
          this._recenterAngle = Math.atan2(uy, ux) + Math.PI * 0.5;
        }
        node.scale = hudScale;
        node.alpha = this._recenterAlpha;
        node.visible = true;
        node.inert = this._recenterAlpha <= 0.12;
      } else {
        node.alpha = 0;
        node.visible = false;
        node.inert = true;
      }
    }
  }

  const instance = new BoardCameraControllerClass();
  global.BoardCameraController = instance;
  if (global.ROLL_CALL) global.ROLL_CALL.set('Board_Camera_Controller', instance);

})(typeof window !== 'undefined' ? window : this);
