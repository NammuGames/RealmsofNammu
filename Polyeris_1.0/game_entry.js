/**
 * @fileoverview Polyeris_1.0/game_entry.js - On-Demand Polyeris Module Entry Node
 * @description Exports window.GAME_ENTRIES.polyeris with its ordered module list
 * and mount/unmount lifecycle hooks for Hub_Game_Loader (zero iframes, shared Cosmic_Domain_Warp).
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  global.GAME_ENTRIES = global.GAME_ENTRIES || {};

  const POLYERIS_SCRIPTS = [
    'cells/Polyeris_Board_Math.js',
    'cells/Polyeris_State.js',
    'cells/Polyeris_Rules_1.0.js',
    'cells/Polyeris_Rules_1.1.js',
    'cells/Polyeris_Turn_FX.js',
    'cells/Polyeris_End_Match.js',
    'cells/Polyeris_Renderer.js',
    'cells/Polyeris_Recruit_Canvas.js',
    'cells/Polyeris_Menu_And_HUD.js',
    'cells/Polyeris_Menu_Pods.js',
    'cells/Polyeris_Menu_Pages.js',
    'cells/Polyeris_Menu_Lobby.js',
    'cells/Polyeris_Menu_Advanced_NPC.js',
    'cells/Polyeris_NPC_Geo.js',
    'cells/Polyeris_NPC_Scratch.js',
    'cells/Polyeris_NPC_Moves.js',
    'cells/Polyeris_NPC_AltGenes.js',
    'cells/Polyeris_NPC_Personality.js',
    'cells/Polyeris_NPC_Brain.js',
    'cells/Polyeris_NPC.js'
  ];

  const SHARED_PREREQ_SCRIPTS = [
    'Puzzle_Test_2.5/cells/Hex_Bilateral_Math_1.0.js',
    'Puzzle_Test_2.5/cells/Hex_Bilateral_Math_1.1.js'
  ];

  global.GAME_ENTRIES.polyeris = {
    id: 'polyeris',
    scripts: POLYERIS_SCRIPTS,

    async mount(ctx = {}, _meta = {}, opts = {}) {
      const state = ctx.state || global.COSMOS_STATE;
      const engine = ctx.engine || global.HexUIEngine;
      const ticker = ctx.ticker || global.EngineTicker;

      if (!engine || !state) {
        console.error('[Polyeris game_entry] Missing Hub engine or state context.');
        return;
      }

      // Ensure shared HexMath cells are loaded (skipped cleanly if already loaded)
      const loader = ctx.loader || global.HubGameLoader;
      if (loader && !global.HexMath) {
        const missing = SHARED_PREREQ_SCRIPTS.filter((src) => !loader.loadedScripts?.has(src));
        if (missing.length > 0) {
          await loader.loadScriptSequence(missing, null, { timeSliced: !!(opts?.timeSliced || opts?.invisibleMount) });
        }
      }

      const invisible = !!(opts?.invisibleMount || opts?.preserveOverlay);
      if (engine.boardFrame) { engine.boardFrame.visible = true; engine.boardFrame.alpha = 1; }
      if (engine.leftSidebar) { engine.leftSidebar.visible = true; engine.leftSidebar.alpha = 1; }
      if (engine.rightSidebar) { engine.rightSidebar.visible = true; engine.rightSidebar.alpha = 1; }
      engine.boardContentAlpha = 1.0;

      if (!invisible) {
        engine.baseLayerVisible = true;
        engine.baseLayerAlpha = 1.0;
        engine.hudFrameAlpha = 1.0;
        engine.baseLayerInteractive = true;
        engine.forceGhostSidebars = false;
        engine.setStudioOverlay?.(null);
      } else {
        engine.baseLayerVisible = false;
        engine.baseLayerAlpha = 1.0;
        engine.hudFrameAlpha = 0.0;
        engine.baseLayerInteractive = false;
        engine._podFadeAlpha = 0;
        engine._podsTargetHidden = true;
      }

      if (ticker) {
        if (!ticker.initialized && typeof ticker.init === 'function') {
          ticker.init(state, ctx.dom || {}, ctx.warp || global.CosmicDomainWarp, engine, null, ctx.cameraCtrl || global.BoardCameraController, null, null);
        } else {
          ticker.polyRender = null;
          ticker.deck = null;
          ticker.deckSync = null;
        }
      }

      global.PolyerisRenderer?.mount?.(engine);
      global.PolyerisMenuAndHUD?.mount?.(engine);

      const w = engine.viewWidth || global.innerWidth;
      const h = engine.viewHeight || global.innerHeight;
      if (w && h) engine.resize(w, h);
      if (global.ResponsiveViewportAdapter?.applyLayoutToEngine) {
        global.ResponsiveViewportAdapter.applyLayoutToEngine(w, h);
      }
      global.PolyerisMenuAndHUD?.syncAll?.();

      if (invisible) {
        engine.baseLayerVisible = false;
        engine.baseLayerAlpha = 1.0;
        engine.hudFrameAlpha = 0.0;
        engine.baseLayerInteractive = false;
      }
    },

    openSetupMenu(opts = {}) {
      global.PolyerisMenuAndHUD?.openSetupMenu?.(opts);
    },

    getActiveFrame() {
      return global.PolyerisMenuAndHUD?.getActiveFrame?.() || null;
    },

    unmount() {
      global.PolyerisNPC?.cancel?.();
      global.PolyerisEndMatch?.resetAll?.();
      global.PolyerisTurnFX?.resetAll?.();
      global.PolyerisRecruitCanvas?.close?.({ promotionHandled: true });
      global.PolyerisMenuAndHUD?.unmount?.();
      global.PolyerisRenderer?.unmount?.();
    }
  };
})(typeof window !== 'undefined' ? window : this);
