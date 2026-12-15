/**
 * @fileoverview cells/Hub_Boot.js - Nammu Games Hub Bootloader
 * @description Initializes shared COSMOS_STATE, DOM bindings, WebGL Domain Warp, HexUIEngine,
 * HexFrameAtlas, Camera, Viewport, MemoryCard, P2P, EngineTicker, and optional Dev Drawers.
 */

(function(global) {
  'use strict';

  const state = {
    deepDensity: 250, deepSize: 0.60, deepFreq: 3.00, deepEnabled: true,
    caustic: 0.50, vorticity: 0.50, flowMode: 0, flowAngleDeg: 35, flowSpeed: 0.20,
    mistDensity: 0.20, vaporHaze: 0.40, palette: 1, parallaxEnabled: true, warpRenderScale: 0.75,
    polyFire: { color: '#ec0e0e', scale: 0.90 }, polyWater: { color: '#0040ff', scale: 0.90 },
    polyAir: { color: '#ffdd57', scale: 0.95 }, polyEarth: { color: '#5900b3', scale: 1.00, lineMultiplier: 1.40 },
    polyStellated: { color: '#ff7614', scale: 1.00 }, polyCubocta: { color: '#008a02', scale: 0.95 },
    polyVibrancy: 2.00, pyramidVibrancy: 1.75, polyGlassiness: 0.50, polyEdgeWidth: 4.8,
    lineMultiplierEarth: 1.40, unplacedOpacity: 0.40, placedScale: 0.65,
    panX: 0, panY: 0, targetPanX: 0, targetPanY: 0, zoom: 1.0, targetZoom: 1.0,
    zoomBaseScale: 0.66, zoomClosestTile: 1.50, zoomOutBuffer: 0.20,
    isDraggingBoard: false, lastMouseX: 0, lastMouseY: 0,
    sidebarBtnCount: 6, btnHeight: 124, btnW1: 124, btnW2: 200, btnSpacing: 12, sidebarBtnScale: 1.09,
    sidebarBtnFontSize: 32, sidebarBtnLineSpacing: 36, hotkeyX: 42, hotkeyY: 48,
    spellEmblemSize: 44, spellSlotSize: 18, spellSpacing: 77, spellGroupX: 12, polySpinSpeed: 0.1,
    tokenScale: 0.88, etherPolySize: 0.42, etherPolyDist: 0.48,
    tileBgOpacity: 0.20, tileBorderOpacity: 0.60, spellTokenBgOpacity: 0.60,
    tileStepDecrement: 0.25, tileInnerSteps: 3, tileStepThickness: 2.0,
    rightSidebarActiveCol: 0, rightSidebarSlideX: 0, rightSidebarTargetSlideX: 0,
    frameW: 900, frameH: 790, frameApex: 250, frameOrientation: 'flat',
    time: 0
  };
  global.COSMOS_STATE = state;

  const dom = {
    viewport: document.getElementById('viewport-container'),
    canvasWarp: document.getElementById('canvas-domain-warp'),
    canvasBoard: document.getElementById('canvas-board-overlay'),
    valFps: document.getElementById('val-fps')
  };

  const warp = global.CosmicDomainWarp;
  const engine = global.HexUIEngine;
  const atlas = global.HexFrameAtlas;
  const cameraCtrl = global.BoardCameraController;
  const ticker = global.EngineTicker;
  const loader = global.HubGameLoader;

  if (!warp || !engine || !loader) {
    console.error('[Hub Boot] Missing shared core cells.');
    return;
  }

  if (atlas) {
    atlas.init(global.HexFrameGeometry, global.HexBezelRenderer);
    atlas.bakeButtonStamps(state.btnW1, state.btnHeight, Math.max(0, (state.btnW2 - state.btnW1) * 0.5));
  }

  global.ACTIVE_FONT_FAMILY = '"Sci-Fae", "SciFaePseudoScript10", "Orbitron", sans-serif';
  if (document.fonts?.load) {
    document.fonts.load('400 32px "Sci-Fae"').catch(() => {});
    document.fonts.load('700 32px "Sci-Fae"').catch(() => {});
  }

  warp.init(dom.canvasWarp);
  engine.init(dom.canvasBoard);
  engine.baseLayerVisible = false;
  engine.baseLayerInteractive = false;

  if (cameraCtrl) cameraCtrl.init(state, dom, engine, global.AudioSynth);
  if (global.ResponsiveViewportAdapter) global.ResponsiveViewportAdapter.init({ state, dom, engine });
  if (global.MemoryCardManager) global.MemoryCardManager.init(dom);
  if (global.NetworkP2PManager) global.NetworkP2PManager.init(dom);
  if (ticker) {
    ticker.init(state, dom, warp, engine, null, cameraCtrl, null, null);
    ticker.start();
  }

  const hubContext = {
    state, dom, warp, engine,
    audio: global.AudioSynth, cameraCtrl, ticker, loader,
    memoryCard: global.MemoryCardManager, network: global.NetworkP2PManager
  };
  loader.init(hubContext);

  if (global.__NAMMU_DEV_DRAWERS__) {
    loader.loadScript('cells/dev_labs/Dev_Drawers_Mount.js', true)
      .then(() => global.DevDrawersMount?.mount?.(state, dom, loader))
      .catch(() => {});
  }

  const showHub = (opts = {}) => {
    if (global.HubCore?.mount) {
      global.HubCore.mount(hubContext, opts);
      return;
    }
    console.error('[Hub Boot] HubCore missing.');
  };

  loader.onReturnToHub = () => showHub({ skipIntro: true });

  const params = new URLSearchParams(global.location.search);
  const startGame = params.get('game');
  if (startGame === 'puzzle' || startGame === 'sigilverse') {
    loader.launchGame('sigilverse');
  } else {
    showHub();
  }
})(typeof window !== 'undefined' ? window : this);
