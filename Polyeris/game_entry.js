/**
 * @fileoverview Polyeris/game_entry.js - On-Demand Polyeris Module Entry Node
 * @description Exports window.GAME_ENTRIES.polyeris with its ordered Tissue-folder module list
 * and mount/unmount lifecycle hooks for Hub_Game_Loader (zero iframes, shared Cosmic_Domain_Warp).
 */

(function(global) {
  'use strict';

  global.GAME_ENTRIES = global.GAME_ENTRIES || {};

  const POLYERIS_SCRIPTS = [
    // Core Tissue
    'cells/core/Polyeris_Board_Math.js',
    'cells/core/Polyeris_State.js',
    'cells/core/Polyeris_Snapshots.js',
    'cells/core/Polyeris_Rules_Core.js',
    'cells/core/Polyeris_Rules_Actions.js',
    'cells/core/Polyeris_Rules_Endgame.js',
    // Render & FX Tissue
    'cells/render/Polyeris_Turn_FX.js',
    'cells/render/Polyeris_Turn_Replay.js',
    'cells/render/Polyeris_Render_Core.js',
    'cells/render/Polyeris_Render_Pieces.js',
    'cells/render/Polyeris_Input.js',
    'cells/render/Polyeris_Flip_Book.js',
    // UI Tissue
    'cells/ui/Polyeris_End_Match.js',
    'cells/ui/Polyeris_Recruit_Canvas.js',
    'cells/ui/Polyeris_Recruit_Render.js',
    'cells/ui/Polyeris_Menu_And_HUD.js',
    'cells/ui/Polyeris_Menu_Pods.js',
    'cells/ui/Polyeris_Menu_Pages.js',
    'cells/ui/Polyeris_Menu_Lobby.js',
    // AI Tissue
    'cells/ai/Polyeris_NPC_Geo.js',
    'cells/ai/Polyeris_NPC_Scratch.js',
    'cells/ai/Polyeris_NPC_Moves.js',
    'cells/ai/Polyeris_NPC_AltGenes.js',
    'cells/ai/Polyeris_NPC_Personality.js',
    'cells/ai/Polyeris_NPC_Brain.js',
    'cells/ai/Polyeris_NPC.js'
  ];

  const SHARED_PREREQ_SCRIPTS = [
    'cells/core/Hex_Bilateral_Math.js'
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
      global.PolyerisPlayerList?.close?.({ immediate: true, silent: true, skipOnClose: true });
      global.PolyerisEndMatch?.resetAll?.();
      global.PolyerisTurnFX?.resetAll?.();
      global.PolyerisRecruitCanvas?.close?.({ promotionHandled: true });
      global.PolyerisMenuAndHUD?.unmount?.();
      global.PolyerisRenderer?.unmount?.();
    }
  };
})(typeof window !== 'undefined' ? window : this);
