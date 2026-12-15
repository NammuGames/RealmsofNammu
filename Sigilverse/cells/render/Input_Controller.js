/**
 * @fileoverview Sigilverse/cells/render/Input_Controller.js - Board Pointer, Touch, Keyboard & Spell Interaction Controller
 * @description Consolidated input controller handling canvas click/drag/touch, hex picking, spell click routing,
 *   keyboard navigation, and active mode bindings.
 */

(function(global) {
  'use strict';

  class InputControllerClass {
    constructor() {
      this.canvas = null;
      this.initialized = false;

      // Mouse & Drag State
      this.mouseDownX = 0;
      this.mouseDownY = 0;
      this.isMouseDown = false;
      this.hasDragged = false;
      this.dragThreshold = 6; // Pixels
    }

    isAnyCanvasOpen() {
      const eng = global.HexUIEngine;
      if (eng && (!eng.baseLayerVisible || !eng.baseLayerInteractive || eng.foregroundOverlay?.visible)) return true;
      return !!(global.StatCanvas?.isOpen?.() || global.GameSettingsCanvas?.isOpen?.() || global.CanvasHub?.isOpen?.() || global.SigilNookCanvas?.isOpen?.() || global.SigilEmblemStudio?.isOpen?.() || (eng?.studioOverlay?.visible));
    }

    /**
     * Initializes input listeners on the board canvas and window.
     * @param {HTMLCanvasElement} canvasElement - Canvas 2D scene graph element
     */
    init(canvasElement) {
      if (this.initialized || !canvasElement) return;
      this.canvas = canvasElement;

      this.bindMouseEvents();
      if (typeof this.bindKeyboardEvents === 'function') {
        this.bindKeyboardEvents();
      }
      this.initialized = true;
    }

    /**
     * Binds mouse and touch events on the canvas.
     */
    bindMouseEvents() {
      const canvas = this.canvas;
      if (!canvas) return;

      const getScreenPos = (e) => {
        const t = (e.touches && e.touches[0]) ? e.touches[0] : ((e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : e);
        const clientX = t.clientX ?? 0;
        const clientY = t.clientY ?? 0;
        if (global.HexUIEngine?.isPortrait) {
          return { x: clientY, y: window.innerWidth - clientX };
        }
        const rect = canvas.getBoundingClientRect();
        const sx = rect.width > 0 ? (canvas.width / rect.width) : 1;
        const sy = rect.height > 0 ? (canvas.height / rect.height) : 1;
        return { x: (clientX - rect.left) * sx, y: (clientY - rect.top) * sy };
      };

      const isSyntheticMouse = (e) => !!e?.sourceCapabilities?.firesTouchEvents || (performance.now() - (global.__LAST_CANVAS_TOUCH_MS || -9999) < 700);
      const markTouch = () => { global.__LAST_CANVAS_TOUCH_MS = performance.now(); };

      // 1. Mouse Move: Hover tracking & Drag delta
      canvas.addEventListener('mousemove', (e) => {
        if (isSyntheticMouse(e)) return;
        const pos = getScreenPos(e);
        const state = global.GameState;
        const renderer = global.BoardRenderer;
        const engine = global.HexUIEngine;

        if (this.isMouseDown) {
          const dist = Math.hypot(e.clientX - this.mouseDownX, e.clientY - this.mouseDownY);
          if (dist > this.dragThreshold) {
            this.hasDragged = true;
          }
        }

        if (this.isAnyCanvasOpen() || !state?.matchStarted || state?.isMatchStarting || state?.isMatchEnding) {
          if (state) state.hoveredHex = null;
          return;
        }
        // Only track board hover if not hitting a sidebar UI node
        if (state && renderer && engine) {
          const hit = engine.hitTestNode(engine.root, pos.x, pos.y);
          if (!hit || hit === engine.boardFrame || hit === engine.root) {
            const hex = renderer.screenToAxial(pos.x, pos.y);
            state.hoveredHex = (hex && global.HexMath && global.HexMath.hexDistance(hex.q, hex.r) <= state.boardRadius + 3) ? hex : null;
          } else {
            state.hoveredHex = null;
          }
        }
      });

      canvas.addEventListener('mouseleave', () => {
        if (global.GameState) global.GameState.hoveredHex = null;
        this.isMouseDown = false;
        this.hasDragged = false;
      });

      // 2. Mouse & Touch Down: Track start of potential drag
      canvas.addEventListener('mousedown', (e) => {
        if (isSyntheticMouse(e)) return;
        if (this.isAnyCanvasOpen() || !global.GameState?.matchStarted || global.GameState?.isMatchStarting || global.GameState?.isMatchEnding) return;
        this.isMouseDown = true;
        this.hasDragged = false;
        this.mouseDownX = e.clientX;
        this.mouseDownY = e.clientY;
      });

      canvas.addEventListener('touchstart', (e) => {
        markTouch();
        if (e.touches.length > 1) { this.isMouseDown = false; this.hasDragged = true; return; }
        if (this.isAnyCanvasOpen() || !global.GameState?.matchStarted || global.GameState?.isMatchStarting || global.GameState?.isMatchEnding) return;
        this.isMouseDown = true;
        this.hasDragged = false;
        const t = e.touches[0] || {};
        this.mouseDownX = t.clientX ?? 0;
        this.mouseDownY = t.clientY ?? 0;
      }, { passive: true });

      canvas.addEventListener('touchmove', (e) => {
        markTouch();
        if (e.touches.length > 1) { this.isMouseDown = false; this.hasDragged = true; return; }
        if (!this.isMouseDown) return;
        const t = e.touches[0];
        if (!t) return;
        const dist = Math.hypot((t.clientX ?? 0) - this.mouseDownX, (t.clientY ?? 0) - this.mouseDownY);
        if (dist > this.dragThreshold) {
          this.hasDragged = true;
        }
      }, { passive: true });

      // 3. Window Mouse & Touch Up: Detect clicks vs pans on board
      window.addEventListener('mouseup', (e) => {
        if (isSyntheticMouse(e)) return;
        if (!this.isMouseDown) return;
        this.isMouseDown = false;

        // If not dragged and target is our canvas, handle click
        if (!this.hasDragged && e.target === canvas) {
          const pos = getScreenPos(e);
          this.handleBoardClick(pos.x, pos.y);
        }
        this.hasDragged = false;
      });

      window.addEventListener('touchend', (e) => {
        if (e.target === canvas) markTouch();
        if (!this.isMouseDown) return;
        this.isMouseDown = false;
        const recentlyPinched = (performance.now() - (global.__LAST_BOARD_PINCH_MS || -9999)) < 350;
        if (!this.hasDragged && !recentlyPinched && e.target === canvas) {
          const t = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : e;
          const pos = getScreenPos(t);
          this.handleBoardClick(pos.x, pos.y);
        }
        this.hasDragged = false;
      }, { passive: true });

      window.addEventListener('touchcancel', () => {
        this.isMouseDown = false;
        this.hasDragged = false;
      }, { passive: true });

      // 4. Mouse Wheel: Shift + Wheel rotates piece, otherwise camera zooms
      canvas.addEventListener('wheel', (e) => {
        if (this.isAnyCanvasOpen() || !global.GameState?.matchStarted || global.GameState?.isMatchStarting || global.GameState?.isMatchEnding || global.GameState?.cameraLocked) return;
        const state = global.GameState, engine = global.HexUIEngine;
        if (!state) return;

        // Check if cursor is over the board frame
        const pos = getScreenPos(e);
        const hit = engine ? engine.hitTestNode(engine.root, pos.x, pos.y) : null;
        const isOverBoard = !hit || hit === engine?.boardFrame || hit === engine?.root;

        if (e.shiftKey && isOverBoard) {
          e.preventDefault();
          if (global.SigilverseFlipBook?.isOpen?.() || global.POVManager?.isSpectatingOrMismatched?.()) return;
          state.rotatePiece(e.deltaY > 0 ? 'cw' : 'ccw');
        }
      }, { passive: false });

      // 5. Double Click: Reset camera
      canvas.addEventListener('dblclick', (e) => {
        if (this.isAnyCanvasOpen() || global.GameState?.cameraLocked) return;
        const engine = global.HexUIEngine, pos = getScreenPos(e);
        const hit = engine ? engine.hitTestNode(engine.root, pos.x, pos.y) : null;
        if (!hit || hit === engine?.boardFrame || hit === engine?.root) {
          if (global.BoardRenderer) global.BoardRenderer.resetCamera();
          if (global.AudioSynth) global.AudioSynth.playClick();
        }
      });
    }

    /**
     * Handles single click on the board canvas.
     * Snaps cursor or places piece on board.
     * @param {number} sx - Screen pixel X
     * @param {number} sy - Screen pixel Y
     */
    handleBoardClick(sx, sy) {
      if (this.isAnyCanvasOpen()) return;
      if (global.SigilverseFlipBook?.isOpen?.()) return;
      if (global.POVManager?.isSpectatingOrMismatched?.()) return;
      const state = global.GameState, renderer = global.BoardRenderer, engine = global.HexUIEngine, math = global.HexMath, audio = global.AudioSynth;
      if (!state || !renderer || !math || !state.matchStarted || state.isMatchStarting || state.isMatchEnding || state.isSequentialPlacing) return;

      // Ensure click is within board frame and not on sidebars
      if (engine) {
        const hit = engine.hitTestNode(engine.root, sx, sy);
        if (hit && hit !== engine.boardFrame && hit !== engine.root) return;
      }

      const hex = renderer.screenToAxial(sx, sy);
      if (!hex) return;

      // Max allowable placement reach is boardRadius + 3 (overhangs allowed)
      if (math.hexDistance(hex.q, hex.r) > state.boardRadius + 3) return;

      // Handle active elemental spell targeting modes if engaged
      if (state.inShiftMode && global.SpellShift) {
        this.handleShiftClick(hex);
        return;
      }
      if (state.inArchMode && global.SpellArch) {
        this.handleArchClick(hex);
        return;
      }
      if (state.inStoreMode && global.SpellStore) {
        this.handleStoreClick(hex);
        return;
      }
      if (state.inFormMode && global.SpellForm) {
        this.handleFormClick(hex);
        return;
      }
      if (state.inWarpMode || state.inChargeMode || state.inSigilStage) {
        this.handleVertexClick(hex);
        return;
      }

      // Standard Tetrahex Piece Placement
      if (!state.placedThisTurn) {
        if (state.activeMaterialMod === 'weave' && global.SpellWeave?.placedTiles?.length >= 4) {
          state.placeActiveMaterial();
          return;
        }
        if (!state.isMaterialSelected) {
          state.isMaterialSelected = true;
          state.selectedTrayIndex = 0;
        }
        const cursor = state.placementCursor;
        const isSameHex = cursor && cursor.q === hex.q && cursor.r === hex.r;

        if (isSameHex) {
          // Second click on same tile: Attempt piece placement
          if (state.canPlaceMaterialAt(hex.q, hex.r)) {
            state.placeActiveMaterial();
          } else {
            if (audio) audio.playCancel();
            state.showToast('⚠️ Cannot place here (must anchor on an empty board tile)!');
          }
        } else {
          // Snap cursor to clicked tile
          state.placementCursor = { q: hex.q, r: hex.r };
          if (audio) audio.playClick();
          state.syncUI();
        }
      }
    }

    handleShiftClick(hex) {
      const shift = global.SpellShift;
      if (!shift) return;
      if (shift.stage === 'zone') {
        shift.zoneCursor = { q: hex.q, r: hex.r };
        global.AudioSynth?.playClick?.();
      } else {
        const key = `${hex.q},${hex.r}`;
        if (shift.allowedTiles && shift.allowedTiles.has(key)) {
          shift.componentCursor = { q: hex.q, r: hex.r };
          shift.triggerComponentAction?.();
        } else {
          global.AudioSynth?.playCancel?.();
          global.UISidebars?.showToast?.('⚠️ Target tile is outside the flower zone!');
        }
      }
      global.GameState?.syncUI?.();
    }

    handleArchClick(hex) {
      const arch = global.SpellArch;
      if (!arch || arch.isPlaced) return;
      arch.zoneCursor = { q: hex.q, r: hex.r };
      arch.updatePreview?.();
      global.AudioSynth?.playClick?.();
      global.GameState?.syncUI?.();
    }

    handleStoreClick(hex) {
      const ritual = global.SpellStore;
      if (!ritual) return;
      if (ritual.stage === 'zone') {
        ritual.zoneCursor = { q: hex.q, r: hex.r };
        global.AudioSynth?.playClick?.();
      } else {
        const key = `${hex.q},${hex.r}`;
        if (ritual.allowedTiles && ritual.allowedTiles.has(key)) {
          ritual.componentCursor = { q: hex.q, r: hex.r };
          ritual.triggerComponentAction?.();
        } else {
          global.AudioSynth?.playCancel?.();
          global.UISidebars?.showToast?.('⚠️ Target tile is outside the flower zone!');
        }
      }
      global.GameState?.syncUI?.();
    }

    handleFormClick(hex) {
      const manifest = global.SpellForm;
      if (!manifest) return;
      if (manifest.stage === 'zone') {
        manifest.zoneCursor = { q: hex.q, r: hex.r };
        global.AudioSynth?.playClick?.();
      } else {
        const key = `${hex.q},${hex.r}`;
        if (manifest.allowedTiles && manifest.allowedTiles.has(key)) {
          manifest.componentCursor = { q: hex.q, r: hex.r };
          manifest.triggerComponentAction?.();
        } else {
          global.AudioSynth?.playCancel?.();
          global.UISidebars?.showToast?.('⚠️ Target tile is outside the flower zone!');
        }
      }
      global.GameState?.syncUI?.();
    }

    handleVertexClick(hex) {
      const state = global.GameState;
      const math = global.HexMath;
      if (!state || !hex || !math) return;

      const key = `${hex.q},${hex.r}`;
      let v = null;

      // 1. If clicked tile belongs to a candidate sigil, snap directly to its vertex
      const cand = (state.allCandidates || []).find(c => c.tiles && c.tiles.includes(key));
      if (cand && typeof math.findVertexForTiles === 'function') {
        v = math.findVertexForTiles(cand.tiles);
      }

      // 2. Otherwise snap directly to vertex anchored at clicked hex
      if (!v) {
        v = { type: 'up', q: hex.q, r: hex.r };
      }

      const isSameVertex = state.sigilCursorVertex && v &&
        state.sigilCursorVertex.type === v.type &&
        state.sigilCursorVertex.q === v.q &&
        state.sigilCursorVertex.r === v.r;

      state.sigilCursorVertex = v;
      state.selectedSigilId = cand ? cand.id : null;

      if (state.inWarpMode && isSameVertex) {
        state.placeActiveMaterial();
        return;
      }

      if (state.inSigilStage && isSameVertex) {
        state.placeActiveMaterial();
        return;
      }

      global.AudioSynth?.playClick?.();
      state.syncUI();
      if (global.BoardRenderer) global.BoardRenderer.render();
    }
  }

  global.InputControllerClass = InputControllerClass;

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  if (!global.InputControllerClass) {
    console.error('[Input_Controller_1.1] global.InputControllerClass not found. Load Input_Controller_1.0.js first.');
    return;
  }

  /**
   * Binds keyboard controls (WASD, Arrows, Space, Enter, Z, Q, E, 1-6, etc.).
   */
  global.InputControllerClass.prototype.bindKeyboardEvents = function() {
    window.addEventListener('keydown', (e) => {
      const state = global.GameState;
      const renderer = global.BoardRenderer;
      const audio = global.AudioSynth;
      if (!state) return;
      const eng = global.HexUIEngine;
      if (eng && (!eng.baseLayerVisible || !eng.baseLayerInteractive || eng.foregroundOverlay?.visible)) return;
      if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      if (global.GameSettingsRenamePopup?.isOpen?.() || global.TurnConfirmPopup?.isOpen?.() || global.RoomStatCanvas?.isTextPopupOpen?.()) return;

      // Prevent tab default navigation
      if (e.key === 'Tab') {
        e.preventDefault();
        return;
      }

      // Helper: Trigger button node click, respecting ghost and disabled parameters
      const clickButtonNode = (node) => {
        if (!node) return false;
        const trait = node.getTrait?.('button');
        if (!trait) return false;
        if ((node.ghost || trait.disabled) && !trait.allowGhostClick) return false;
        if (global.HexUIEngine) global.HexUIEngine.lastClickedNode = node;
        if (trait.soundClick && audio?.playClick) audio.playClick();
        trait.onClick?.(node);
        return true;
      };

      // M: Menu (tied to leftButtonNodes[5], ghosted when button is ghosted)
      if (['m', 'M'].includes(e.key)) {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[5]);
        return;
      }

      // V: Lower Stat Pod / Stat Canvas toggle
      if (['v', 'V'].includes(e.key)) {
        e.preventDefault();
        if (global.StatCanvas?.isOpen?.()) {
          global.StatCanvas.close?.();
        } else if (!this.isAnyCanvasOpen() && global.StatCanvas?.toggle) {
          if (global.SigilverseFlipBook?.isOpen?.()) global.SigilverseFlipBook.exit(true);
          global.StatCanvas.toggle();
        }
        return;
      }

      // Studio / Canvas Overlay Active Guard: Do not move board pieces or trigger board actions
      if (this.isAnyCanvasOpen()) {
        const k = e.key?.toLowerCase();
        const inPlayerList = !!(global.RoomStatCanvas?.isOpen?.() || global.GameSettingsCanvas?.isLocalPlayersColumnOpen?.());
        if (e.key === 'Escape') {
          e.preventDefault();
          clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[0]);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          clickButtonNode(global.UISidebarDeck?.rightButtonNodes?.[5]);
        } else if (inPlayerList && (k === 'w' || k === 'arrowup')) {
          e.preventDefault();
          clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[1]);
        } else if (inPlayerList && (k === 's' || k === 'arrowdown')) {
          e.preventDefault();
          clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[2]);
        } else if (inPlayerList && (k === 'a' || k === 'arrowleft')) {
          e.preventDefault();
          clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[3]);
        } else if (inPlayerList && (k === 'd' || k === 'arrowright')) {
          e.preventDefault();
          clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[4]);
        } else if (inPlayerList && k === 'e') {
          e.preventDefault();
          clickButtonNode(global.UISidebarDeck?.rightButtonNodes?.[3]);
        } else if (e.key === ' ' || e.code === 'Space') {
          if (global.RoomStatCanvas?.isOpen?.() || global.GameSettingsCanvas?.isLocalPlayersColumnOpen?.()) {
            e.preventDefault();
            clickButtonNode(global.UISidebarDeck?.rightButtonNodes?.[4]);
          } else if (global.SigilEmblemStudio?.isOpen?.() && global.SigilEmblemStudio.stage === 'variants') {
            e.preventDefault();
            global.SigilEmblemStudio.saveSelectedVariant?.();
          }
        } else if (['t', 'T'].includes(e.key)) {
          e.preventDefault();
          global.EmblemTunerHUD?.toggle?.();
        }
        return;
      }

      if (!state.matchStarted || state.isMatchStarting || state.isMatchEnding || state.isSequentialPlacing || global.TurnManager?.isEndingTurn) return;

      // Foresight Mode Intercept
      if (state.inSeekMode) {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (state.seekSwappedIndex !== null) state.finalizeSeekSwap();
          else {
            if (audio?.playCancel) audio.playCancel();
            state.showToast('Select an upcoming material (Slots 2–6) to swap into Slot 1!');
          }
        } else if (e.key === 'Escape') {
          e.preventDefault();
          if (global.UISidebarDeck) global.UISidebarDeck.handleUndo();
          else state.cancelSeekSwap();
        } else if (['1', '2', '3', '4', '5', '6'].includes(e.key)) {
          e.preventDefault();
          state.selectSeekMaterial(parseInt(e.key, 10) - 1);
        }
        return;
      }

      // Spell Overflow Intercept
      if (state.inSpellOverflow) {
        if (e.key === 'Enter') {
          e.preventDefault();
          state.confirmSpellOverflow();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          state.inSpellOverflow = false;
        }
        return;
      }

      // 1. WASD & Arrow Keys: 4-Way Bilateral Cursor Movement (tied to leftButtonNodes[1..4])
      if (['ArrowUp', 'w', 'W'].includes(e.key)) {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[1]);
      } else if (['ArrowDown', 's', 'S'].includes(e.key)) {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[2]);
      } else if (['ArrowLeft', 'a', 'A'].includes(e.key)) {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[3]);
      } else if (['ArrowRight', 'd', 'D'].includes(e.key)) {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[4]);

      // 2. Q / E: 60° Piece Rotation (tied to rightButtonNodes[2..3])
      } else if (['q', 'Q'].includes(e.key)) {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.rightButtonNodes?.[2]);
      } else if (['e', 'E'].includes(e.key)) {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.rightButtonNodes?.[3]);

      // 3. Spacebar: Place Active Piece at Cursor / Pick-up / Place (tied to rightButtonNodes[4])
      } else if (e.code === 'Space') {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.rightButtonNodes?.[4]);

      // 4. Enter: Confirm Placement / Finalize Spell / End Turn (tied to rightButtonNodes[5] or btnCompAction in inventory col)
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (global.UISidebarDeck?.state?.rightSidebarActiveCol === 3) {
          clickButtonNode(global.UICardsDeck?.btnCompAction);
        } else {
          clickButtonNode(global.UISidebarDeck?.rightButtonNodes?.[5]);
        }

      // 5. Z: Undo Last Action (tied to leftButtonNodes[0] Return/Undo button)
      } else if (['z', 'Z'].includes(e.key)) {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[0]);

      // 6. Right-Bar Inventory Column (12 slots: 1-9, 0, -, =)
      } else if (global.UISidebarDeck?.state?.rightSidebarActiveCol === 3 && '1234567890-='.includes(e.key)) {
        const compKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];
        const slotIdx = compKeys.indexOf(e.key);
        if (slotIdx !== -1) {
          e.preventDefault();
          clickButtonNode(global.UICardsDeck?.componentButtonNodes?.[slotIdx]);
        }

      // 6b. 1–6: Quick Slot Material Select
      } else if (['1', '2', '3', '4', '5', '6'].includes(e.key)) {
        const slot = parseInt(e.key, 10) - 1;
        if (state.inSeekMode) {
          e.preventDefault();
          state.selectSeekMaterial(slot);
        } else if (
          slot === 0 &&
          !state.placedThisTurn &&
          !global.SigilverseFlipBook?.isOpen?.() &&
          !global.SpellManager?.isTurnTransitionBusy?.() &&
          !global.POVManager?.isSpectatingOrMismatched?.() &&
          (!global.NetworkP2PManager?.isConnected?.() || global.NetworkP2PManager.isLocalPlayersTurn())
        ) {
          state.selectedTrayIndex = 0;
          state.isMaterialSelected = true;
          if (audio) audio.playClick();
          state.syncUI();
        }

      // 7. Camera Controls: I (Zoom In), O (Zoom Out), P (Zoom Reset)
      } else if (['i', 'I'].includes(e.key)) {
        e.preventDefault();
        if (global.GameState?.cameraLocked) return;
        const curZoom = global.COSMOS_STATE?.targetZoom ?? renderer?.targetZoom ?? 1.0;
        const limits = renderer?.getZoomLimits ? renderer.getZoomLimits() : { minZoom: 0.15, maxZoom: 2.5 };
        const newZoom = Math.min(limits.maxZoom, curZoom * 1.15);
        if (renderer?.setZoom) renderer.setZoom(newZoom);
        else if (global.COSMOS_STATE) global.COSMOS_STATE.targetZoom = newZoom;
        if (audio?.playClick) audio.playClick();

      } else if (['o', 'O'].includes(e.key)) {
        e.preventDefault();
        if (global.GameState?.cameraLocked) return;
        const curZoom = global.COSMOS_STATE?.targetZoom ?? renderer?.targetZoom ?? 1.0;
        const limits = renderer?.getZoomLimits ? renderer.getZoomLimits() : { minZoom: 0.15, maxZoom: 2.5 };
        const newZoom = Math.max(limits.minZoom, curZoom / 1.15);
        if (renderer?.setZoom) renderer.setZoom(newZoom);
        else if (global.COSMOS_STATE) global.COSMOS_STATE.targetZoom = newZoom;
        if (audio?.playClick) audio.playClick();

      } else if (['p', 'P'].includes(e.key)) {
        e.preventDefault();
        if (global.GameState?.cameraLocked) return;
        if (renderer?.resetCamera) {
          renderer.resetCamera();
        } else if (global.COSMOS_STATE) {
          global.COSMOS_STATE.targetPanX = 0;
          global.COSMOS_STATE.targetPanY = 0;
          global.COSMOS_STATE.targetZoom = renderer?.getStandardZoom ? renderer.getStandardZoom() : 1.0;
        }
        if (audio?.playClick) audio.playClick();

      // 8. B: Spell Book Button (tied to rightButtonNodes[0], respecting ghost state)
      } else if (['b', 'B'].includes(e.key)) {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.rightButtonNodes?.[0]);

      // 8b. N: Toggle Sigil Nook Column / Materials (tied to rightButtonNodes[1], respecting ghost state)
      } else if (['n', 'N'].includes(e.key)) {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.rightButtonNodes?.[1]);

      // 9. Escape: Cancel active targeting spell or Return (tied to leftButtonNodes[0])
      } else if (e.key === 'Escape') {
        e.preventDefault();
        clickButtonNode(global.UISidebarDeck?.leftButtonNodes?.[0]);
      }
    });
  };

  // Instantiate singleton once both parts 1.0 and 1.1 are loaded
  const inputControllerInstance = new global.InputControllerClass();

  // Register with global Roll Call & global namespace
  global.InputController = inputControllerInstance;

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Input_Controller', global.InputController);
})(typeof window !== 'undefined' ? window : this);
