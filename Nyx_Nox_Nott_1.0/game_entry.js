/**
 * @fileoverview Nyx_Nox_Nott_1.0/game_entry.js - On-Demand Nyx, Nox, Nott Module Entry Node
 * @description Exports window.GAME_ENTRIES.nyx_nox_nott with its ordered module list
 * and mount/unmount lifecycle hooks for Hub_Game_Loader (zero iframes, shared Cosmic_Domain_Warp).
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  global.GAME_ENTRIES = global.GAME_ENTRIES || {};

  const NYX_SCRIPTS = [
    'cells/Nyx_State.js',
    'cells/Nyx_NPC_Personality.js',
    'cells/Nyx_Rules.js',
    'cells/Nyx_NPC.js',
    'cells/Nyx_Board_FX.js',
    'cells/Nyx_Turn_FX.js',
    'cells/Nyx_End_Match.js',
    'cells/Nyx_Renderer.js',
    'cells/Nyx_Menu_And_HUD.js',
    'cells/Nyx_Menu_Pods.js',
    'cells/Nyx_Menu_Pages.js',
    'cells/Nyx_Menu_Lobby.js',
    'cells/Nyx_Menu_Advanced_NPC.js'
  ];

  const SHARED_PREREQ_SCRIPTS = [
    'Puzzle_Test_2.5/cells/Hex_Bilateral_Math_1.0.js',
    'Puzzle_Test_2.5/cells/Hex_Bilateral_Math_1.1.js',
    'Puzzle_Test_2.5/cells/Polyhedron_Models.js',
    'Puzzle_Test_2.5/cells/Polyhedron_Renderer.js',
    'Puzzle_Test_2.5/cells/Polyhedron_Loop_Cache.js',
    'Puzzle_Test_2.5/cells/hex_ui/Alignment_Motion_FX_1.0.js',
    'Puzzle_Test_2.5/cells/hex_ui/Alignment_Motion_FX_1.1.js'
  ];

  let _setupFrame = null;

  global.GAME_ENTRIES.nyx_nox_nott = {
    id: 'nyx_nox_nott',
    scripts: NYX_SCRIPTS,

    async mount(ctx = {}, _meta = {}, opts = {}) {
      const state = ctx.state || global.COSMOS_STATE;
      const engine = ctx.engine || global.HexUIEngine;
      const ticker = ctx.ticker || global.EngineTicker;

      if (!engine || !state) {
        console.error('[Nyx game_entry] Missing Hub engine or state context.');
        return;
      }

      // Ensure shared HexMath, Polyhedron & AlignmentMotionFX cells are loaded (skipped cleanly if Puzzle already loaded them)
      const loader = ctx.loader || global.HubGameLoader;
      if (loader && (!global.HexMath || !global.PolyhedronLoopCache || !global.AlignmentMotionFX)) {
        const missing = SHARED_PREREQ_SCRIPTS.filter((src) => !loader.loadedScripts?.has(src));
        if (missing.length > 0) {
          await loader.loadScriptSequence(missing, null, { timeSliced: !!(opts?.timeSliced || opts?.invisibleMount) });
        }
      }
      if (global.PolyhedronRenderer && global.PolyhedronLoopCache && global.PolyhedronLoopCache.dirty !== false) {
        const poly = global.PolyhedronRenderer;
        poly.vibrancy = state.polyVibrancy ?? poly.vibrancy;
        poly.glassiness = state.polyGlassiness ?? poly.glassiness;
        poly.edgeNeonWidth = state.polyEdgeWidth ?? poly.edgeNeonWidth;
        if (typeof global.PolyhedronLoopCache.bakeAllAsync === 'function') {
          await global.PolyhedronLoopCache.init(poly, {
            timeSliced: true,
            frameBudgetMs: 6.5,
            onProgress: (done, total) => {
              opts?.onMountProgress?.(50 + (done / Math.max(1, total)) * 45, 100);
            }
          });
        } else {
          global.PolyhedronLoopCache.init(poly);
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
          ticker.init(state, ctx.dom || {}, ctx.warp || global.CosmicDomainWarp, engine, global.PolyhedronRenderer || null, ctx.cameraCtrl || global.BoardCameraController, null, null);
        } else {
          ticker.polyRender = global.PolyhedronRenderer || null;
          ticker.deck = null;
          ticker.deckSync = null;
        }
      }

      global.NyxRenderer?.mount?.(engine);
      global.NyxMenuAndHUD?.mount?.(engine);

      const w = engine.viewWidth || global.innerWidth;
      const h = engine.viewHeight || global.innerHeight;
      if (w && h) engine.resize(w, h);
      if (global.ResponsiveViewportAdapter?.applyLayoutToEngine) {
        global.ResponsiveViewportAdapter.applyLayoutToEngine(w, h);
      }
      global.NyxMenuAndHUD?.syncAll?.();

      if (invisible) {
        engine.baseLayerVisible = false;
        engine.baseLayerAlpha = 1.0;
        engine.hudFrameAlpha = 0.0;
        engine.baseLayerInteractive = false;
        if (engine.topPod) { engine.topPod.visible = false; engine.topPod.alpha = 0; }
        if (engine.bottomPod) { engine.bottomPod.visible = false; engine.bottomPod.alpha = 0; }
        engine._podFadeAlpha = 0;
        engine._podsTargetHidden = true;
      } else if (!opts?.skipAutoMenu) {
        this.openSetupMenu();
      }

      if (typeof opts?.onMountProgress === 'function') opts.onMountProgress(100, 100);
    },

    openSetupMenu(opts = {}) {
      const engine = global.HexUIEngine;
      if (!engine || !global.HexNode || !global.HexTraits) return null;
      const { ButtonTrait } = global.HexTraits;
      const font = global.ACTIVE_FONT_FAMILY || '"Sci-Fae", "SciFaePseudoScript10", sans-serif';

      if (global.NyxMenuAndHUD?.openSetupMenu) {
        return global.NyxMenuAndHUD.openSetupMenu(opts);
      }

      const frame = new global.HexNode({
        id: 'nyx-setup-placeholder', position: { x: 0, y: 0 },
        wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: true,
        style: {
          bgColor: 'rgba(5, 10, 20, 1.0)', bgOpacity: 1.0,
          innerHighlight: { enabled: true, color: '#10f000', sharpEdgeColor: '#10f000', spread: 8, intensity: 0.80, steps: 3 },
          outerHighlight: { enabled: false }
        }
      });
      frame.isCustomSized = true;
      frame.contentAlpha = opts.initialContentAlpha ?? 1.0;

      frame.addTrait({
        name: 'nyx-placeholder-title',
        render(ctx) {
          ctx.save();
          ctx.globalAlpha *= (frame.contentAlpha ?? 1.0);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `400 54px ${font}`;
          ctx.fillStyle = '#ffffff';
          ctx.fillText('Nyx, Nox, Nott', 0, -90);
          ctx.font = `400 32px ${font}`;
          ctx.fillStyle = '#94a3b8';
          ctx.fillText('Hub Shell Ready (Phase 1)', 0, 0);
          ctx.restore();
        }
      });

      const backBtn = new global.HexNode({
        id: 'nyx-btn-return-hub', position: { x: 0, y: 210 },
        wBase: 360, hBase: 83, apex: 24, orientation: 'flat',
        style: {
          bgColor: '#000000', bgOpacity: 0.9,
          innerHighlight: { enabled: true, color: '#10f000', sharpEdgeColor: '#10f000', spread: 8, intensity: 0.80, steps: 3 },
          outerHighlight: { enabled: false }
        }
      });
      backBtn.isSidebarButton = true;
      backBtn.addTrait({
        name: 'nyx-return-label',
        render(ctx) {
          ctx.save();
          ctx.globalAlpha *= (frame.contentAlpha ?? 1.0);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `400 40px ${font}`;
          ctx.fillStyle = '#ffffff';
          ctx.fillText('Return to Hub', 0, 2);
          ctx.restore();
        }
      });
      backBtn.addTrait(new ButtonTrait({
        hoverGlowColor: '#ff9214',
        onClick: () => { global.HubGameLoader?.unloadCurrentGame?.(); }
      }));

      frame.addChild(backBtn);
      _setupFrame = frame;
      engine.setStudioOverlay?.(frame);
      frame.visible = true;
      return frame;
    },

    getActiveFrame() {
      return global.NyxMenuAndHUD?.getActiveFrame?.() || _setupFrame;
    },

    onStagedReady() {
      global.NyxMenuAndHUD?.syncAll?.();
    },

    unmount(ctx = {}) {
      const engine = ctx.engine || global.HexUIEngine;
      const ticker = ctx.ticker || global.EngineTicker;
      global.NyxNPC?.cancelScheduledTurn?.();
      global.NyxEndMatch?.resetAll?.();
      global.NyxRenderer?.unmount?.();
      global.NyxMenuAndHUD?.unmount?.();
      _setupFrame = null;
      if (engine) {
        if (engine.boardFrame) engine.boardFrame.visible = false;
        if (engine.leftSidebar) engine.leftSidebar.visible = false;
        if (engine.rightSidebar) engine.rightSidebar.visible = false;
        if (engine.topPod) engine.topPod.visible = false;
        if (engine.bottomPod) engine.bottomPod.visible = false;
        engine.boardRenderDelegate = null;
        engine.setStudioOverlay?.(null);
      }
      if (ticker) {
        ticker.polyRender = null;
      }
    }
  };
})(typeof window !== 'undefined' ? window : this);
