/**
 * @fileoverview cells/Responsive_Viewport_Adapter.js - Landscape Lock & Phone-Landscape Layout Adapter (Group E)
 * @description Enforces a landscape-only display (showing a Rotate-to-Landscape prompt in portrait
 * instead of 90deg CSS rotation) and proportionally scales Hex_UI_Engine sidebars, stat pods,
 * overlay frames, and HTML drawers for compact phone-landscape screens while leaving desktop intact.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const OVERLAY_ID = 'rotate-landscape-overlay';
  const STYLE_ID = 'responsive-viewport-adapter-css';
  // Single Source of Truth for calibrated UI geometry (1920x960 desktop baseline)
  const UI_BASELINE = Object.freeze({
    width: 1920,
    height: 960,
    sidebarWidth: 240,
    gapX: 5,
    minBoardWidth: 1430,
    apexHeight: 32,
    scrollGapY: 32
  });
  global.NAMMU_UI_BASELINE = UI_BASELINE;
  const VIRTUAL_BASE_W = UI_BASELINE.width;
  const VIRTUAL_BASE_H = UI_BASELINE.height;
  const MAX_DPR = 2;

  class ResponsiveViewportAdapterClass {
    constructor() {
      this.ctx = null;
      this.engine = null;
      this.dom = null;
      this.state = null;
      this.overlayEl = null;
      this.isPortrait = false;
      this.viewportClass = 'desktop'; // 'desktop' | 'compact-landscape' | 'portrait-locked'
      this.dpr = 1.0;
      this.stageScale = 1.0;
      this.cssWidth = VIRTUAL_BASE_W;
      this.cssHeight = VIRTUAL_BASE_H;
      this.virtualWidth = VIRTUAL_BASE_W;
      this.virtualHeight = VIRTUAL_BASE_H;
      this.sidebarScale = 1.0;
      this.podScale = 1.0;
      this.overlayScale = 1.0;
      this._initialized = false;
      this._wrappedEngine = false;
      this._wantsLandscapeFullscreen = false;
      this._lastIsPortrait = undefined;
      this._inputLocked = false;
      this._lockedCssW = 0;
      this._lockedCssH = 0;
      this.safeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
      this.visibleRect = { x: 0, y: 0, w: VIRTUAL_BASE_W, h: VIRTUAL_BASE_H };
      this._safeProbeEl = null;
    }

    _ensureSafeProbe() {
      if (typeof document === 'undefined') return null;
      if (this._safeProbeEl && this._safeProbeEl.isConnected) return this._safeProbeEl;
      let el = document.getElementById('nammu-safe-area-probe');
      if (!el && document.body) {
        el = document.createElement('div');
        el.id = 'nammu-safe-area-probe';
        el.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
        document.body.appendChild(el);
      }
      this._safeProbeEl = el;
      return el;
    }

    _readSafeInsets() {
      if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
        return { top: 0, right: 0, bottom: 0, left: 0 };
      }
      const probe = this._ensureSafeProbe();
      if (probe) {
        const ps = getComputedStyle(probe);
        const ppx = (v) => Math.max(0, Math.round(parseFloat(v) || 0));
        return {
          top: ppx(ps.paddingTop),
          right: ppx(ps.paddingRight),
          bottom: ppx(ps.paddingBottom),
          left: ppx(ps.paddingLeft)
        };
      }
      const cs = getComputedStyle(document.documentElement);
      const px = (prop) => Math.max(0, Math.round(parseFloat(cs.getPropertyValue(prop)) || 0));
      return {
        top: px('--safe-top'),
        right: px('--safe-right'),
        bottom: px('--safe-bottom'),
        left: px('--safe-left')
      };
    }

    init(ctx = {}) {
      this.ctx = ctx;
      this.engine = ctx.engine || global.HexUIEngine;
      this.dom = ctx.dom || {};
      this.state = ctx.state || global.COSMOS_STATE;

      if (!this._initialized) {
        this._injectStyles();
        this._createRotateOverlay();
        this._bindEvents();
        this._initialized = true;
      }

      this._hookEngineResize();
      this.syncViewport();
      return true;
    }

    _injectStyles() {
      if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = `
        html, body {
          position: fixed !important; inset: 0 !important;
          width: 100% !important; height: 100% !important;
          overflow: hidden !important; overscroll-behavior: none !important;
          touch-action: none !important; -webkit-touch-callout: none !important;
          margin: 0 !important; padding: 0 !important;
        }
        #viewport-container, #canvas-domain-warp, #canvas-board-overlay {
          position: fixed !important; inset: 0 !important;
          width: 100% !important; height: 100% !important;
          transform: none !important; max-width: none !important; max-height: none !important;
        }
        .hud-drawer { position: fixed !important; }
        .hud-drawer.dock-left.collapsed, #metrics-drawer:not(.dock-right).collapsed, #tuning-drawer.dock-left.collapsed {
          transform: translateX(-120%) !important;
        }
        .hud-drawer.dock-right.collapsed, #tuning-drawer:not(.dock-left).collapsed, #metrics-drawer.dock-right.collapsed {
          transform: translateX(120%) !important;
        }
        #${OVERLAY_ID} {
          position: fixed; inset: 0; z-index: 9999; display: none;
          align-items: center; justify-content: center; flex-direction: column; gap: 14px;
          background: radial-gradient(circle at center, rgba(6, 20, 18, 0.96) 0%, #000000 80%);
          color: #f8fafc; text-align: center; padding: 24px; pointer-events: auto;
        }
        #${OVERLAY_ID}.visible { display: flex; }
        #${OVERLAY_ID} .rlo-hex {
          width: 78px; height: 90px; display: flex; align-items: center; justify-content: center;
          border: 2px solid #10f000; border-radius: 14px; font-size: 32px; color: #10f000;
          box-shadow: 0 0 22px rgba(16, 240, 0, 0.32), inset 0 0 12px rgba(16, 240, 0, 0.22);
          animation: rloSpin 2.4s ease-in-out infinite;
        }
        #${OVERLAY_ID} .rlo-title {
          font-family: 'Orbitron', sans-serif; font-size: 18px; font-weight: 700;
          letter-spacing: 1px; color: #f8fafc;
        }
        #${OVERLAY_ID} .rlo-sub {
          font-size: 13px; color: #94a3b8; max-width: 280px; line-height: 1.5;
        }
        @keyframes rloSpin {
          0%, 20% { transform: rotate(0deg); }
          55%, 75% { transform: rotate(-90deg); }
          100% { transform: rotate(0deg); }
        }
        @media (max-height: 540px), (max-width: 960px) {
          .drawer-launcher { top: 8px; padding: 5px 10px; font-size: 11px; }
          .hud-drawer {
            width: min(290px, 76vw) !important;
            max-height: calc(100dvh - 48px) !important;
            top: 40px !important;
            padding: 10px !important;
          }
          #metrics-drawer.dock-left, #btn-toggle-metrics.dock-left { left: 8px; }
          #tuning-drawer.dock-right, #btn-toggle-tuning.dock-right { right: 8px; }
        }
      `;
      document.head.appendChild(style);
    }

    _createRotateOverlay() {
      if (typeof document === 'undefined') return;
      let el = document.getElementById(OVERLAY_ID);
      if (!el) {
        el = document.createElement('div');
        el.id = OVERLAY_ID;
        el.innerHTML = `
          <div class="rlo-hex">📱</div>
          <div class="rlo-title">NAMMU GAMES</div>
          <div class="rlo-sub">Rotate your device to <strong>Landscape</strong> mode to play.</div>
        `;
        document.body.appendChild(el);
      }
      this.overlayEl = el;
    }

    _isStandaloneMode() {
      if (typeof global !== 'undefined' && global.navigator?.standalone === true) return true;
      if (typeof global !== 'undefined' && typeof global.matchMedia === 'function') {
        return !!(global.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches);
      }
      return false;
    }

    _isFullscreenActive() {
      if (typeof document === 'undefined') return false;
      return !!(document.fullscreenElement || document.webkitFullscreenElement);
    }

    _requestMobileFullscreen() {
      if (typeof document === 'undefined' || this._isStandaloneMode() || this._isFullscreenActive()) {
        this._wantsLandscapeFullscreen = false;
        return;
      }
      if (document.fullscreenEnabled === false) {
        this._wantsLandscapeFullscreen = false;
        return;
      }
      const root = document.documentElement;
      const stdReq = root?.requestFullscreen;
      const wkReq = root?.webkitRequestFullscreen;
      if (typeof stdReq !== 'function' && typeof wkReq !== 'function') {
        this._wantsLandscapeFullscreen = false;
        return;
      }
      try {
        const res = (typeof stdReq === 'function')
          ? stdReq.call(root, { navigationUI: 'hide' })
          : wkReq.call(root);
        if (res && typeof res.then === 'function') {
          res.then(() => { this._wantsLandscapeFullscreen = false; }).catch(() => {});
        }
      } catch (_) {}
    }

    _exitMobileFullscreen() {
      if (typeof document === 'undefined' || !this._isFullscreenActive()) return;
      const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
      if (typeof exitFn !== 'function') return;
      try {
        const res = exitFn.call(document);
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch (_) {}
    }

    _getViewportEls() {
      return [
        this.dom?.viewport || document.getElementById('viewport-container'),
        this.dom?.canvasWarp || document.getElementById('canvas-domain-warp'),
        this.dom?.canvasBoard || document.getElementById('canvas-board-overlay')
      ].filter(Boolean);
    }

    lockViewportForInput() {
      if (typeof document === 'undefined' || this._inputLocked || this.isPortrait) return;
      const w = Math.max(240, Math.round(this.cssWidth || global.innerWidth || 800));
      const h = Math.max(180, Math.round(this.cssHeight || global.innerHeight || 400));
      this._inputLocked = true;
      this._lockedCssW = w;
      this._lockedCssH = h;
      for (const el of this._getViewportEls()) {
        el.style.setProperty('width', `${w}px`, 'important');
        el.style.setProperty('height', `${h}px`, 'important');
        el.style.setProperty('right', 'auto', 'important');
        el.style.setProperty('bottom', 'auto', 'important');
      }
    }

    unlockViewportForInput() {
      if (!this._inputLocked) return;
      this._inputLocked = false;
      for (const el of this._getViewportEls()) {
        el.style.removeProperty('width');
        el.style.removeProperty('height');
        el.style.removeProperty('right');
        el.style.removeProperty('bottom');
      }
      const isCoarseMobile = global.matchMedia?.('(pointer: coarse)')?.matches || Math.min(this.cssWidth || 999, this.cssHeight || 999) <= 560;
      if (!this.isPortrait && isCoarseMobile) this._wantsLandscapeFullscreen = true;
      queueMicrotask(() => this.syncViewport());
      setTimeout(() => this.syncViewport(), 120);
      setTimeout(() => this.syncViewport(), 340);
      setTimeout(() => this.syncViewport(), 580);
    }

    _bindEvents() {
      if (typeof window === 'undefined') return;
      const scheduleSync = () => {
        if (this._inputLocked) return;
        queueMicrotask(() => this.syncViewport());
        setTimeout(() => this.syncViewport(), 90);
        setTimeout(() => this.syncViewport(), 280);
        setTimeout(() => this.syncViewport(), 520);
      };
      window.addEventListener('resize', scheduleSync);
      window.addEventListener('orientationchange', () => {
        if (this._inputLocked) {
          const oType = global.screen?.orientation?.type || '';
          const turnedPortrait = oType.startsWith('portrait') || (global.innerHeight > global.innerWidth);
          if (turnedPortrait) {
            if (document.activeElement && typeof document.activeElement.blur === 'function') {
              try { document.activeElement.blur(); } catch (_) {}
            }
            this.unlockViewportForInput();
            return;
          }
        }
        scheduleSync();
      });
      window.addEventListener('focusout', scheduleSync);
      document.addEventListener('fullscreenchange', () => {
        if (this._isFullscreenActive()) this._wantsLandscapeFullscreen = false;
        scheduleSync();
      });
      document.addEventListener('webkitfullscreenchange', () => {
        if (this._isFullscreenActive()) this._wantsLandscapeFullscreen = false;
        scheduleSync();
      });
      global.visualViewport?.addEventListener('resize', scheduleSync);
      global.visualViewport?.addEventListener('scroll', scheduleSync);
      window.addEventListener('pageshow', scheduleSync);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') scheduleSync();
      });

      // Prevent iOS Safari native pinch-to-zoom on page chrome while keeping custom board zoom intact
      const preventSafariGesture = (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        if (e.cancelable) e.preventDefault();
      };
      document.addEventListener('gesturestart', preventSafariGesture, { passive: false });
      document.addEventListener('gesturechange', preventSafariGesture, { passive: false });

      // Mobile browsers require a user gesture to enter fullscreen if orientationchange was blocked
      const onMobileGesture = () => {
        if (this._wantsLandscapeFullscreen && !this.isPortrait && !this._isFullscreenActive()) {
          this._requestMobileFullscreen();
        }
      };
      window.addEventListener('pointerdown', onMobileGesture, { passive: true });
      window.addEventListener('touchend', onMobileGesture, { passive: true });
    }

    _hookEngineResize() {
      const engine = this.engine;
      if (!engine || this._wrappedEngine) return;
      const origResize = engine.resize.bind(engine);
      engine.resize = (w, h) => {
        const vw = this._syncing ? w : (this.virtualWidth || w);
        const vh = this._syncing ? h : (this.virtualHeight || h);
        origResize(vw, vh);
        this.applyLayoutToEngine(vw, vh);
      };
      if (typeof engine.setStudioOverlay === 'function') {
        const origSetOverlay = engine.setStudioOverlay.bind(engine);
        engine.setStudioOverlay = (node) => {
          origSetOverlay(node);
          if (node) {
            this.applyLayoutToEngine(this.virtualWidth || engine.viewWidth, this.virtualHeight || engine.viewHeight);
          }
        };
      }
      if (typeof engine.setForegroundOverlay === 'function') {
        const origSetFg = engine.setForegroundOverlay.bind(engine);
        engine.setForegroundOverlay = (node) => {
          origSetFg(node);
          if (node) {
            this.applyLayoutToEngine(this.virtualWidth || engine.viewWidth, this.virtualHeight || engine.viewHeight);
          }
        };
      }
      this._wrappedEngine = true;
    }

    /** Computes desktop vs virtual-anchored scale and keeps backing canvas Retina-crisp. */
    syncViewport() {
      if (this._inputLocked) return;
      const canvasWarp = this.dom?.canvasWarp || document.getElementById('canvas-domain-warp');
      const canvasBoard = this.dom?.canvasBoard || document.getElementById('canvas-board-overlay');
      const container = this.dom?.viewport || document.getElementById('viewport-container');
      const rect = (canvasBoard || container)?.getBoundingClientRect?.();
      const cssW = Math.max(240, Math.round((rect && rect.width > 0 ? rect.width : 0) || global.visualViewport?.width || global.innerWidth || 1280));
      const cssH = Math.max(180, Math.round((rect && rect.height > 0 ? rect.height : 0) || global.visualViewport?.height || global.innerHeight || 720));
      this.isPortrait = cssH > cssW;

      const vv = global.visualViewport;
      const vvUnzoomed = !!(vv && vv.width > 0 && vv.height > 0 && Math.abs((vv.scale || 1) - 1) < 0.02);
      const visX = vvUnzoomed ? Math.max(0, Math.round((vv.offsetLeft || 0) - (rect?.left || 0))) : 0;
      const visY = vvUnzoomed ? Math.max(0, Math.round((vv.offsetTop || 0) - (rect?.top || 0))) : 0;
      const visW = vvUnzoomed ? Math.max(240, Math.min(cssW - visX, Math.round(vv.width))) : cssW;
      const visH = vvUnzoomed ? Math.max(180, Math.min(cssH - visY, Math.round(vv.height))) : cssH;
      this.visibleRect = { x: visX, y: visY, w: visW, h: visH };

      const isCoarseMobile = global.matchMedia?.('(pointer: coarse)')?.matches || Math.min(visW, visH) <= 560;
      const dprCap = isCoarseMobile ? 1 : MAX_DPR;
      const dpr = Math.min(dprCap, Math.max(1, global.devicePixelRatio || 1));
      const safe = this._readSafeInsets();
      this.safeInsets = safe;
      // Horizontal symmetric safe-area padding (prevents sideways shift); vertical uses exact insets without double-charging
      const symPadX = Math.min(Math.round(visW * 0.25), Math.max(safe.left, safe.right));
      const safeW = Math.max(240, visW - symPadX * 2);
      const safeH = Math.max(180, visH - safe.top - safe.bottom);
      const stageScale = Math.min(safeW / VIRTUAL_BASE_W, safeH / VIRTUAL_BASE_H);
      const virtualW = VIRTUAL_BASE_W;
      const virtualH = VIRTUAL_BASE_H;

      this.dpr = dpr;
      this.stageScale = stageScale;
      this.cssWidth = cssW;
      this.cssHeight = cssH;
      this.virtualWidth = virtualW;
      this.virtualHeight = virtualH;

      const backW = Math.max(1, Math.round(cssW * dpr));
      const backH = Math.max(1, Math.round(cssH * dpr));
      const prevPortrait = this._lastIsPortrait;
      this._lastIsPortrait = this.isPortrait;
      if (isCoarseMobile) {
        if (this.isPortrait) {
          this._wantsLandscapeFullscreen = false;
          this._exitMobileFullscreen();
        } else if (prevPortrait === true || prevPortrait === undefined) {
          this._wantsLandscapeFullscreen = true;
          this._requestMobileFullscreen();
        }
      }
      const baseWarpScale = this.state?.warpRenderScale || 0.75;
      const warpScale = (isCoarseMobile && baseWarpScale >= 0.7) ? 0.45 : baseWarpScale;

      // Enforce Landscape-Only: never CSS-rotate #canvas-board-overlay sideways
      if (canvasBoard) {
        canvasBoard.classList.remove('portrait-mode');
        if (canvasBoard.width !== backW) canvasBoard.width = backW;
        if (canvasBoard.height !== backH) canvasBoard.height = backH;
      }
      if (canvasWarp) {
        const ww = Math.round(cssW * warpScale);
        const wh = Math.round(cssH * warpScale);
        if (canvasWarp.width !== ww) canvasWarp.width = ww;
        if (canvasWarp.height !== wh) canvasWarp.height = wh;
      }
      if (this.overlayEl) {
        this.overlayEl.classList.toggle('visible', this.isPortrait);
      }

      if (this.engine) {
        this.engine.isPortrait = false;
        this.engine.dpr = dpr;
        this.engine.stageScale = stageScale;
        this._syncing = true;
        try {
          this.engine.resize(virtualW, virtualH);
        } finally {
          this._syncing = false;
        }
      }
    }

    applyLayoutToEngine() {
      const engine = this.engine;
      if (!engine || !engine.initialized) return;

      const vw = VIRTUAL_BASE_W;
      const vh = VIRTUAL_BASE_H;
      const isCoarseMobile = global.matchMedia?.('(pointer: coarse)')?.matches || Math.min(this.cssWidth || 999, this.cssHeight || 999) <= 560;
      this.viewportClass = this.isPortrait ? 'portrait-locked' : (isCoarseMobile ? 'compact-landscape' : 'desktop');

      // Single Locked-Ratio Stage: horizontally dead-centered over visible viewport, vertically fitted to real safe insets
      const dpr = this.dpr || 1.0;
      const rootScale = dpr * (this.stageScale || 1.0);
      const vis = this.visibleRect || { x: 0, y: 0, w: this.cssWidth || vw, h: this.cssHeight || vh };
      const safe = this.safeInsets || { top: 0, right: 0, bottom: 0, left: 0 };
      const centerX = (vis.x + vis.w * 0.5) * dpr;
      const safeTopY = (vis.y + safe.top) * dpr;
      const safeVisH = Math.max(1, (vis.h - safe.top - safe.bottom) * dpr);
      this.sidebarScale = 1.0;
      this.podScale = 1.0;
      this.overlayScale = 1.0;

      if (engine.root) {
        engine.root.position.x = centerX - (vw * rootScale) * 0.5;
        engine.root.position.y = safeTopY + (safeVisH - vh * rootScale) * 0.5;
        engine.root.scale = rootScale;
      }
      if (engine.leftSidebar) engine.leftSidebar.scale = 1.0;
      if (engine.rightSidebar) engine.rightSidebar.scale = 1.0;
      if (engine.boardFrame) engine.boardFrame.scale = 1.0;
      if (engine.topPod) engine.topPod.scale = 1.0;
      if (engine.bottomPod) engine.bottomPod.scale = 1.0;

      const overlay = engine.studioOverlay;
      if (overlay && overlay.id !== 'hub-core-stage' && overlay.id !== 'turn-confirm-scrim') {
        if (!overlay.isCustomSized) {
          overlay.setDimensions(960, 800, 220, 'flat');
        }
        if (!overlay.animating) {
          overlay.scale = 1.0;
          overlay.position.x = vw * 0.5 + (overlay.offsetX || 0);
          overlay.position.y = vh * 0.5 + (overlay.offsetY || 0);
          if (typeof overlay.onResize === 'function') {
            overlay.onResize(overlay.dimensions.wBase, overlay.dimensions.hBase);
          }
        }
      }

      engine.root?.updateTransforms();
      engine._syncForegroundRootTransform?.();
      const fg = engine.foregroundOverlay;
      if (fg && !fg.animating) {
        fg.scale = 1.0;
        fg.position.x = vw * 0.5 + (fg.offsetX || 0);
        fg.position.y = vh * 0.5 + (fg.offsetY || 0);
        if (typeof fg.onResize === 'function') fg.onResize(vw, vh);
      }
      engine.foregroundRoot?.updateTransforms();
    }
  }

  const instance = new ResponsiveViewportAdapterClass();
  global.ResponsiveViewportAdapter = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Responsive_Viewport_Adapter', instance);
})(typeof window !== 'undefined' ? window : this);
