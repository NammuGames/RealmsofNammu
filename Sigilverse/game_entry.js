/**
 * @fileoverview Sigilverse/game_entry.js - On-Demand Sigilverse Module Entry Node
 * @description Exports window.GAME_ENTRIES.sigilverse (with legacy 'puzzle' alias) and its ordered
 *   Tissue-folder module list + mount/unmount lifecycle hooks for Hub_Game_Loader.
 */

(function(global) {
  'use strict';

  global.GAME_ENTRIES = global.GAME_ENTRIES || {};

  // Scripts loaded on demand (Shared Hub core cells are already loaded by root index.html)
  const PUZZLE_SCRIPTS = [
    // Core Tissue
    'cells/core/Materials_Data.js',
    'cells/core/Component_Ether.js',
    'cells/core/Component_Disease.js',
    'cells/core/Undo_Manager.js',
    'cells/core/Sigil_Engine.js',
    'cells/core/Sigil_Resolver.js',
    'cells/core/Match_Orchestrator.js',
    'cells/core/Match_Lifecycle.js',
    'cells/core/Turn_Manager.js',
    'cells/core/Turn_Phases.js',
    'cells/core/Turn_Log_Manager.js',
    'cells/core/Turn_Log_Player.js',
    'cells/core/Sigilverse_Flip_Book.js',
    'cells/core/POV_Manager.js',
    'cells/core/Last_Breath_Manager.js',
    // Spells Tissue (12 canonical spells)
    'cells/spells/Spell_Heal.js',
    'cells/spells/Spell_Lock.js',
    'cells/spells/Spell_Phase.js',
    'cells/spells/Spell_Burn.js',
    'cells/spells/Spell_Weave.js',
    'cells/spells/Spell_Seek.js',
    'cells/spells/Spell_Charge.js',
    'cells/spells/Spell_Warp.js',
    'cells/spells/Spell_Arch.js',
    'cells/spells/Spell_Shift.js',
    'cells/spells/Spell_Store.js',
    'cells/spells/Spell_Form.js',
    // Core State & Placement
    'cells/core/Spell_Manager.js',
    'cells/core/Piece_Placement.js',
    'cells/core/Game_State.js',
    // Render & Input Tissue
    'cells/render/Board_Ripple_Core.js',
    'cells/render/Board_Ripple_Waves.js',
    'cells/render/Board_Ripple_Detonation.js',
    'cells/render/Board_Ripple_Effects.js',
    'cells/render/Orbit_Particle_Renderer.js',
    'cells/render/Board_Renderer.js',
    'cells/render/Board_Tiles_Renderer.js',
    'cells/render/Warp_Halo_Renderer.js',
    'cells/render/Board_Cursor_Renderer.js',
    'cells/render/Board_Overlay_Renderer.js',
    'cells/render/Board_Ghost_Renderer.js',
    'cells/render/Input_Controller.js',
    // UI & Studios Tissue
    'cells/ui/Sigil_Emblem_Geometry.js',
    'cells/ui/Sigil_Emblem_Renderer.js',
    'cells/studios/Sigil_Emblem_Studio.js',
    'cells/studios/Component_Canvas.js',
    'cells/studios/Alignment_Canvas.js',
    'cells/ui/Game_Settings_Core.js',
    'cells/ui/Game_Settings_Presets.js',
    'cells/ui/Game_Settings_Columns.js',
    'cells/ui/Game_Settings_Lobby.js',
    'cells/ui/Game_Settings_Pause.js',
    'cells/ui/Game_Settings_Rename_Popup.js',
    'cells/ui/Turn_Confirm_Popup.js',
    'cells/ui/Sigil_Nook_Canvas.js',
    'cells/ui/Native_Stat_Pod.js',
    'cells/ui/Native_Vitality_Pod.js',
    'cells/ui/Stat_Canvas.js',
    'cells/ui/UI_Cards_Deck.js',
    'cells/ui/UI_Cards_Render.js',
    'cells/ui/UI_View_Button.js',
    'cells/ui/UI_Bridge_Legacy.js',
    'cells/ui/UI_Deck_Sync.js',
    'cells/ui/UI_Deck_Layout.js',
    'cells/ui/UI_Sidebar_Deck.js',
    'cells/ui/UI_Sidebar_Actions.js'
  ];

  // Dev-only Puzzle tuning & board edit labs (loaded strictly when dev_drawers.js is present)
  const PUZZLE_DEV_SCRIPTS = [
    'cells/dev_labs/Emblem_Tuner_HUD.js',
    'cells/dev_labs/Emblem_Palette_Lab.js',
    'cells/dev_labs/Border_Tuning_Lab.js',
    'cells/dev_labs/Menu_Tuning_Lab.js',
    'cells/dev_labs/Board_Edit_Lab.js',
    'cells/dev_labs/Board_Edit_Ops.js',
    'cells/dev_labs/Board_Edit_Renderer.js'
  ];

  // Heavy Font Studio authoring scripts deferred out of critical Step 0 launch path
  const FONT_STUDIO_SCRIPTS = [
    'https://cdn.jsdelivr.net/npm/opentype.js@1.3.4/dist/opentype.min.js',
    'https://cdn.jsdelivr.net/npm/paper@0.12.18/dist/paper-core.min.js',
    'cells/studios/Font_Studio_Presets.js',
    'cells/studios/Font_Studio_Data.js',
    'cells/studios/Font_Studio_Renderer.js',
    'cells/studios/Font_Path_Union.js',
    'cells/studios/Font_Builder.js',
    'cells/studios/Font_Canvas.js',
    'cells/studios/Glyph_Canvas.js',
    'cells/studios/Font_Studio_Deck.js'
  ];

  let _puzzleMountedOnce = false;

  global.GAME_ENTRIES.sigilverse = {
    id: 'sigilverse',
    sharedScripts: [
      'cells/fx_render/Polyhedron_Cache.js',
      'cells/fx_render/Polyhedron_Renderer.js'
    ],
    scripts: global.__NAMMU_DEV_DRAWERS__ ? PUZZLE_SCRIPTS.concat(PUZZLE_DEV_SCRIPTS) : PUZZLE_SCRIPTS,
    deferredScripts: FONT_STUDIO_SCRIPTS,

    async mount(ctx = {}, _meta = {}, opts = {}) {
      const state = ctx.state || global.COSMOS_STATE;
      const dom = ctx.dom || {};
      const warp = ctx.warp || global.CosmicDomainWarp;
      const engine = ctx.engine || global.HexUIEngine;
      const audio = ctx.audio || global.AudioSynth;
      const cameraCtrl = ctx.cameraCtrl || global.BoardCameraController;
      const ticker = ctx.ticker || global.EngineTicker;

      if (!engine || !state) {
        console.error('[Puzzle game_entry] Missing Hub engine or state context.');
        return;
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
        engine.setStudioOverlay(null);
      } else {
        engine.baseLayerVisible = false;
        engine.baseLayerAlpha = 1.0;
        engine.hudFrameAlpha = 0.0;
        engine.baseLayerInteractive = false;
        engine._podFadeAlpha = 0;
        engine._podsTargetHidden = true;
      }

      const polyRender = global.PolyhedronRenderer;
      const studio = global.SigilEmblemStudio;
      const compCanvas = global.ComponentCanvas;
      const alignCanvas = global.AlignmentCanvas;
      const fontCanvas = global.FontCanvas;
      const glyphCanvas = global.GlyphCanvas;
      const fontDeck = global.FontStudioDeck;
      const fontBuilder = global.FontBuilder;
      const statPod = global.NativeStatPod;
      const boardRenderer = global.BoardRenderer;
      const inputController = global.InputController;
      const deckSync = global.UIDeckSync;
      const sidebarDeck = global.UISidebarDeck;

      const timeSliced = !!(opts?.timeSliced || invisible);
      const yieldFrame = () => (typeof requestAnimationFrame === 'function'
        ? new Promise((r) => requestAnimationFrame(r))
        : Promise.resolve());
      const reportMountStep = async (step, total = 100) => {
        if (typeof opts?.onMountProgress === 'function') opts.onMountProgress(step, total);
        if (timeSliced) await yieldFrame();
      };

      if (!_puzzleMountedOnce) {
        if (boardRenderer) boardRenderer.mount(engine);
        if (inputController && dom.canvasBoard) inputController.init(dom.canvasBoard);
        await reportMountStep(5, 100);

        if (studio) studio.init(engine);
        if (compCanvas) compCanvas.init(engine);
        if (alignCanvas) alignCanvas.init(engine);
        if (fontCanvas) fontCanvas.init(engine);
        if (glyphCanvas) glyphCanvas.init(engine);
        if (fontDeck) fontDeck.init(engine, glyphCanvas);
        if (fontBuilder) {
          fontBuilder.init();
          const hasSciFae = typeof document !== 'undefined' && document.fonts?.check?.('400 32px "Sci-Fae"');
          if (!invisible || !hasSciFae) {
            fontBuilder.applyLiveToGame(true);
          } else if (!global.ACTIVE_FONT_FAMILY) {
            global.ACTIVE_FONT_FAMILY = '"Sci-Fae", "SciFaePseudoScript10", "Orbitron", sans-serif';
          }
        } else if (!global.ACTIVE_FONT_FAMILY) {
          global.ACTIVE_FONT_FAMILY = '"Sci-Fae", "SciFaePseudoScript10", "Orbitron", sans-serif';
        }
        if (global.SigilNookCanvas) global.SigilNookCanvas.init(engine);
        await reportMountStep(10, 100);

        if (statPod) statPod.init(engine);
        if (global.StatCanvas) global.StatCanvas.init(engine);
        if (global.RoomStatCanvas) global.RoomStatCanvas.init(engine);
        await reportMountStep(15, 100);

        if (deckSync) deckSync.initBridge();
        if (sidebarDeck) sidebarDeck.init(engine, state, audio);
        if (deckSync) deckSync.syncNativeStatPodWithGameState();
        await reportMountStep(20, 100);

        if (polyRender) {
          polyRender.vibrancy = state.polyVibrancy;
          polyRender.glassiness = state.polyGlassiness;
          polyRender.edgeNeonWidth = state.polyEdgeWidth;
          polyRender.lineMultiplierEarth = state.lineMultiplierEarth;
          if (global.PolyhedronLoopCache) {
            if (timeSliced && typeof global.PolyhedronLoopCache.bakeAllAsync === 'function') {
              await global.PolyhedronLoopCache.init(polyRender, {
                timeSliced: true,
                frameBudgetMs: 6.5,
                onProgress: (done, total) => {
                  if (typeof opts?.onMountProgress === 'function') {
                    opts.onMountProgress(20 + (done / Math.max(1, total)) * 74, 100);
                  }
                }
              });
            } else {
              global.PolyhedronLoopCache.init(polyRender);
            }
          }
        }
        if (global.SigilEmblemRenderer) {
          global.SigilEmblemRenderer.vibrancy = state.pyramidVibrancy;
        }
        if (global.SigilResolver && global.GameState) {
          global.SigilResolver.evaluateSigils(global.GameState.board);
        }
        await reportMountStep(95, 100);

        // Wire Puzzle-specific Tuning Labs inside the persistent HTML Tuning Drawer
        if (global.BorderTuningLab) global.BorderTuningLab.init(dom, audio);
        if (global.__NAMMU_DEV_DRAWERS__) {
          if (global.BoardEditLab) global.BoardEditLab.init();
          if (global.BoardEditRenderer) global.BoardEditRenderer.init();
        }
        if (global.EmblemTunerHUD) global.EmblemTunerHUD.init();
        if (global.GameSettingsCanvas) global.GameSettingsCanvas.init(engine);

        _puzzleMountedOnce = true;
      } else {
        if (boardRenderer) boardRenderer.mount(engine);
        if (statPod?.topPodNode) {
          engine.setTopPod(statPod.topPodNode);
          statPod.topPodNode.visible = !invisible;
        }
        if (global.NativeVitalityPod?.botPodNode) {
          engine.setBottomPod(global.NativeVitalityPod.botPodNode);
          global.NativeVitalityPod.botPodNode.visible = !invisible;
        }
      }

      if (ticker) {
        ticker.init(state, dom, warp, engine, polyRender, cameraCtrl, sidebarDeck, deckSync);
      }

      const w = engine.viewWidth || window.innerWidth;
      const h = engine.viewHeight || window.innerHeight;
      engine.resize(w, h);
      if (global.NativeStatPod?.resize) global.NativeStatPod.resize(w, h);
      if (global.ResponsiveViewportAdapter?.applyLayoutToEngine) {
        global.ResponsiveViewportAdapter.applyLayoutToEngine(w, h);
      }
      if (global.MemoryCardManager?.hookPuzzleLifecycle) {
        global.MemoryCardManager.hookPuzzleLifecycle();
      }
      if (global.NetworkP2PManager?.hookPuzzleNetwork) {
        global.NetworkP2PManager.hookPuzzleNetwork();
      }

      if (!opts?.skipAutoMenu && global.GameSettingsCanvas) {
        global.GameSettingsCanvas.openSetupMenu('btn-nav-menu', { silent: true });
      }
      if (global.ResponsiveViewportAdapter?.syncViewport) {
        global.ResponsiveViewportAdapter.syncViewport();
      }
      if (invisible) {
        engine.baseLayerVisible = false;
        engine.baseLayerAlpha = 1.0;
        engine.hudFrameAlpha = 0.0;
        engine.baseLayerInteractive = false;
        if (engine.topPod) { engine.topPod.visible = false; engine.topPod.alpha = 0; }
        if (engine.bottomPod) { engine.bottomPod.visible = false; engine.bottomPod.alpha = 0; }
        engine._podFadeAlpha = 0;
        engine._podsTargetHidden = true;
      }
      await reportMountStep(100, 100);
    },

    unmount(ctx = {}) {
      const engine = ctx.engine || global.HexUIEngine;
      const ticker = ctx.ticker || global.EngineTicker;

      if (global.SigilverseFlipBook?.isOpen?.()) global.SigilverseFlipBook.exit(true);
      if (global.GameSettingsCanvas?.isOpen?.()) global.GameSettingsCanvas.close();
      if (global.StatCanvas?.isOpen?.()) global.StatCanvas.close();
      if (global.RoomStatCanvas?.isOpen?.()) global.RoomStatCanvas.close({ returnToMenu: false, immediate: true, silent: true });
      if (global.SigilNookCanvas?.isOpen?.()) global.SigilNookCanvas.close();
      if (global.TurnConfirmPopup?.isOpen?.()) global.TurnConfirmPopup.close();

      if (engine) {
        if (engine.boardFrame) engine.boardFrame.visible = false;
        if (engine.leftSidebar) engine.leftSidebar.visible = false;
        if (engine.rightSidebar) engine.rightSidebar.visible = false;
        if (engine.topPod) engine.topPod.visible = false;
        if (engine.bottomPod) engine.bottomPod.visible = false;
        engine.boardRenderDelegate = null;
        engine.setStudioOverlay(null);
      }

      if (ticker) {
        ticker.polyRender = null;
        ticker.deck = null;
        ticker.deckSync = null;
      }
    }
  };
  global.GAME_ENTRIES.puzzle = global.GAME_ENTRIES.sigilverse;
})(typeof window !== 'undefined' ? window : this);
