/**
 * @fileoverview Polyeris/cells/ui/Polyeris_Recruit_Canvas.js - 3x3 Recruit/Promotion Overlay Controller & Navigation
 * @description Implements:
 *   1. 9-slot slanted 3x3 Recruit & Promotion Canvas (Cheto_Studio_Canvas geometry, King omitted):
 *        Row 0: Pawn (-1,-1) | Bard (0,-1) | Bard Rules (1,-1)
 *        Row 1: Knight (-1,0) | Lance (0,0, center default cursor) | Rook (1,0)
 *        Row 2: Witch (-1,1) | Mage (0,1)  | Queen (1,1)
 *      - Double-orange cursor highlight & Puzzle UI_View_Button-ratio bottom hex name tag ("<Name>, #")
 *        rendered in full color on both active and ghosted CheTos.
 *      - Recruit Mode: always openable on turn; confirming an affordable CheTo triggers spawn pulse
 *        and enters valid-only Recruit Zone Placement.
 *      - Promotion Mode: active valid upgrades + base value tag; confirming original CheTo or Return declines.
 *   2. Bard Rules Detail Canvas mirroring Sigil_Nook_Canvas_1.1 buildDetailStage:
 *      - Flanked by base-less Bard CheTos (omitBaseShape: true), live-tunable via Tuning Drawer.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const FONT_FAMILY = () => global.ACTIVE_FONT_FAMILY || '"Sci-Fae", "SciFaePseudoScript10", "Orbitron", sans-serif';

  // Exact 9-slot slanted 3x3 coordinates (King omitted; Knight & Lance ordered 1..8)
  const RECRUIT_SLOTS = [
    // Row 0 (top)
    { key: 'pawn',       label: 'Pawn',       q: -1, r: -1, row: 0, col: 0 },
    { key: 'bard',       label: 'Bard',       q:  0, r: -1, row: 0, col: 1 },
    { key: 'bard_rules', label: 'Bard Rules', q:  1, r: -1, row: 0, col: 2, isBardRules: true },
    // Row 1 (middle — cursor starts on center index 4: Lance)
    { key: 'knight',     label: 'Knight',     q: -1, r:  0, row: 1, col: 0 },
    { key: 'lance',      label: 'Lance',      q:  0, r:  0, row: 1, col: 1 },
    { key: 'rook',       label: 'Rook',       q:  1, r:  0, row: 1, col: 2 },
    // Row 2 (bottom)
    { key: 'witch',      label: 'Witch',      q: -1, r:  1, row: 2, col: 0 },
    { key: 'mage',       label: 'Mage',       q:  0, r:  1, row: 2, col: 1 },
    { key: 'queen',      label: 'Queen',      q:  1, r:  1, row: 2, col: 2 }
  ];

  const BASE_W = 960;
  const BASE_H = 800;
  const BASE_APEX = 220;
  const BASE_SPACING = 224;
  const BASE_TILE_RADIUS = 104;

  function computeLockedHexApex(hBase) {
    return Math.max(4, Math.round(Number(hBase || 0) / (2 * Math.sqrt(3))));
  }

  function createDefaultRecruitCanvasConfig() {
    return {
      tileRadius: 120,
      gridSpacing: 228,
      barWBase: 288,
      barHBase: 84,
      barX: 0,
      barY: 104,
      textX: 0,
      textY: 4,
      textSize: 48,
      bardBtnTextSize: 48,
      bardBtnLineSpacing: 54,
      bardBtnTextY: 2
    };
  }

  function createDefaultBardRulesConfig() {
    return {
      descriptionText: 'Bards can share a space with friendly pieces.\n\nPaired pieces can choose to move together, or split up.\n\nPieces cannot Promote while Paired.',
      frameX: 0,
      frameY: 90,
      frameW: 768,
      frameH: 510,
      frameApex: 144,
      textX: 0,
      textY: 3,
      textW: 880,
      textSize: 45,
      lineHeight: 54,
      titleY: -276,
      emblemSpacing: 651,
      emblemSize: 108
    };
  }

  class PolyerisRecruitCanvasClass {
    constructor() {
      this.engine = null;
      this.containerNode = null;
      this.gridFrame = null;
      this.detailFrame = null;

      this.active = false;
      this.mode = 'recruit'; // 'recruit' | 'promotion' | 'preview_bard'
      this.stage = 'closed'; // 'closed' | 'grid' | 'bard_rules'
      this.cursorIdx = 4;    // Center slot (Knight)
      this._mountLayer = null;
      this._prevOverlay = null;
      this._prevOverlayVis = false;
      this._stateListeners = [];

      this.bardRulesConfig = Object.assign(
        createDefaultBardRulesConfig(),
        global.COSMOS_STATE?.bardRulesConfig || {}
      );
      this.recruitConfig = Object.assign(
        createDefaultRecruitCanvasConfig(),
        global.COSMOS_STATE?.recruitCanvasConfig || {}
      );
      if (global.COSMOS_STATE) {
        global.COSMOS_STATE.bardRulesConfig = this.bardRulesConfig;
        global.COSMOS_STATE.recruitCanvasConfig = this.recruitConfig;
      }
    }

    isOpen() { return !!this.active; }
    getStage() { return this.stage; }
    getMode() { return this.mode; }

    onStateChange(fn) {
      if (typeof fn === 'function') this._stateListeners.push(fn);
    }

    _notifyState() {
      for (let i = 0; i < this._stateListeners.length; i++) {
        try { this._stateListeners[i](this.active, this.stage); } catch (e) {}
      }
    }

    setBardRulesConfig(updates = {}) {
      Object.assign(this.bardRulesConfig, updates);
      if (global.COSMOS_STATE) global.COSMOS_STATE.bardRulesConfig = this.bardRulesConfig;
      if (this.active && this.stage === 'bard_rules') {
        this._buildBardRulesStage();
        this.engine?.root?.updateTransforms?.();
      }
    }

    exportBardRulesConfig() {
      return JSON.parse(JSON.stringify(this.bardRulesConfig));
    }

    setRecruitConfig(updates = {}) {
      Object.assign(this.recruitConfig, updates);
      if (global.COSMOS_STATE) global.COSMOS_STATE.recruitCanvasConfig = this.recruitConfig;
      if (this.active && this.stage === 'grid') {
        this._buildGridStage();
        this._syncLayout();
        this.engine?.root?.updateTransforms?.();
      }
    }

    exportRecruitConfig() {
      const out = JSON.parse(JSON.stringify(this.recruitConfig));
      out.barApex = computeLockedHexApex(out.barHBase);
      return out;
    }

    _ensureNodes(engine) {
      this.engine = engine || this.engine || global.HexUIEngine;
      const HexNode = global.HexNode;
      if (!this.engine || !HexNode) return false;
      if (this.containerNode) return true;

      this.containerNode = new HexNode({
        id: 'polyeris-recruit-root', position: { x: 0, y: 0 },
        wBase: BASE_W, hBase: BASE_H, apex: BASE_APEX, orientation: 'flat', clipContent: false,
        style: { bgOpacity: 0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
      });
      this.containerNode.visible = false;
      this.containerNode.onResize = () => this._syncLayout();

      const makeFrame = (id) => {
        const f = new HexNode({
          id, position: { x: 0, y: 0 },
          wBase: BASE_W, hBase: BASE_H, apex: BASE_APEX, orientation: 'flat', clipContent: true,
          style: {
            bgColor: 'rgba(5, 10, 20, 0.96)', bgOpacity: 1.0,
            innerHighlight: { enabled: true, color: '#38bdf8', sharpEdgeColor: '#38bdf8', spread: 8, intensity: 0.85, steps: 3 },
            outerHighlight: { enabled: false, color: '#ffffff', sharpEdgeColor: '#ffffff', blur: 8, intensity: 0.80, lineWidth: 1.5, steps: 3 }
          }
        });
        if (global.BorderTuningLab?.applyGroupStyle) {
          global.BorderTuningLab.applyGroupStyle(f, 'group-canvases');
        }
        return f;
      };

      this.gridFrame = makeFrame('polyeris-recruit-grid-frame');
      this.detailFrame = makeFrame('polyeris-bard-rules-frame');
      this.detailFrame.visible = false;
      this.containerNode.addChild(this.gridFrame);
      this.containerNode.addChild(this.detailFrame);
      return true;
    }

    _syncLayout() {
      if (!this.engine || !this.containerNode) return;
      const vw = this.engine.viewWidth || global.innerWidth || 1280;
      const vh = this.engine.viewHeight || global.innerHeight || 800;
      const dims = this.containerNode.dimensions;

      if (this._mountLayer === 'foreground') {
        const fitW = (vw - 40) / (BASE_W + BASE_APEX * 2);
        const fitH = (vh - 40) / BASE_H;
        const sc = Math.max(0.35, Math.min(1.0, fitW, fitH));
        this.containerNode.setDimensions(BASE_W * sc, BASE_H * sc, BASE_APEX * sc, 'flat');
        this.gridFrame.scale = sc;
        this.detailFrame.scale = sc;
      } else {
        const sc = (dims && dims.wBase > 0 && dims.hBase > 0)
          ? Math.max(0.35, Math.min(dims.wBase / BASE_W, dims.hBase / BASE_H))
          : (this.engine.hudScale || 1.0);
        this.gridFrame.scale = sc;
        this.detailFrame.scale = sc;
      }
      this.gridFrame.position.x = 0; this.gridFrame.position.y = 0;
      this.detailFrame.position.x = 0; this.detailFrame.position.y = 0;
      this.engine.root?.updateTransforms?.();
    }

    _mountOverlay() {
      if (!this.engine || !this.containerNode) return;
      const alreadyFg = (this.engine.foregroundOverlay === this.containerNode);
      const alreadyStudio = (this.engine.studioOverlay === this.containerNode);
      if (alreadyFg || alreadyStudio) {
        this._mountLayer = alreadyFg ? 'foreground' : 'studio';
      } else {
        const useFg = !this.engine.baseLayerVisible || !!(this.engine.foregroundOverlay && this.engine.foregroundOverlay.visible);
        if (useFg) {
          this._mountLayer = 'foreground';
          this._prevOverlay = this.engine.foregroundOverlay || null;
          this._prevOverlayVis = !!(this._prevOverlay && this._prevOverlay.visible);
          if (this._prevOverlay) this._prevOverlay.visible = false;
          this.engine.setForegroundOverlay(this.containerNode);
        } else {
          this._mountLayer = 'studio';
          this._prevOverlay = this.engine.studioOverlay || null;
          this._prevOverlayVis = !!(this._prevOverlay && this._prevOverlay.visible);
          if (this._prevOverlay) this._prevOverlay.visible = false;
          this.engine.setStudioOverlay(this.containerNode);
        }
      }
      this.containerNode.visible = true;
      this._syncLayout();
      if (this.engine.viewWidth && this.engine.viewHeight) {
        this.engine.resize(this.engine.viewWidth, this.engine.viewHeight);
      }
    }

    openRecruit() {
      if (this.active && this.mode === 'recruit') return true;
      const st = global.PolyerisState, net = global.NetworkP2PManager;
      if (!st || st.gameOver) return false;
      if (net?.isConnected?.() && !net.isLocalPlayersTurn?.()) { global.AudioSynth?.playCancel?.(); return false; }
      if (!this._ensureNodes(global.HexUIEngine)) return false;

      if (global.PolyerisRenderer) {
        global.PolyerisRenderer.deactivateSpecialHighlightMode?.();
        global.PolyerisRenderer.capInspectSlot = st.getCurrentSlot();
      }
      this.mode = 'recruit';
      this.stage = 'grid';
      this.cursorIdx = 4; // Center slot: Knight
      this.gridFrame.visible = true;
      this.detailFrame.visible = false;
      this._buildGridStage();
      this.active = true;
      this._mountOverlay();
      global.AudioSynth?.playClick?.();
      global.PolyerisMenuAndHUD?.syncAll?.();
      this._notifyState();
      return true;
    }

    openPromotion() {
      if (this.active && this.mode === 'promotion') return true;
      const st = global.PolyerisState, net = global.NetworkP2PManager;
      if (!st || !st.pendingPromotion) return false;
      if (net?.isConnected?.() && !net.isLocalPlayersTurn?.()) return false;
      if (!this._ensureNodes(global.HexUIEngine)) return false;

      if (global.PolyerisRenderer) {
        global.PolyerisRenderer.deactivateSpecialHighlightMode?.();
        global.PolyerisRenderer.capInspectSlot = st.getCurrentSlot();
      }
      this.mode = 'promotion';
      this.stage = 'grid';
      this.cursorIdx = 4; // Center slot: Knight
      this.gridFrame.visible = true;
      this.detailFrame.visible = false;
      this._buildGridStage();
      this.active = true;
      this._mountOverlay();
      global.AudioSynth?.playClick?.();
      global.PolyerisMenuAndHUD?.syncAll?.();
      this._notifyState();
      return true;
    }

    openBardRulesPreview() {
      if (!this._ensureNodes(global.HexUIEngine)) return false;
      this.active = true;
      this.mode = 'preview_bard';
      this.stage = 'bard_rules';
      this.gridFrame.visible = false;
      this.detailFrame.visible = true;
      this._buildBardRulesStage();
      this._mountOverlay();
      global.AudioSynth?.playClick?.();
      this._notifyState();
      return true;
    }

    toggleBardRulesPreview() {
      if (this.active && this.stage === 'bard_rules' && this.mode === 'preview_bard') {
        this.close();
      } else {
        this.openBardRulesPreview();
      }
    }

    openBardRulesStage() {
      if (!this.active) return;
      this.stage = 'bard_rules';
      this.gridFrame.visible = false;
      this.detailFrame.visible = true;
      this._buildBardRulesStage();
      this._syncLayout();
      global.AudioSynth?.playClick?.();
      global.PolyerisMenuAndHUD?.syncAll?.();
      this._notifyState();
    }

    close(opts = {}) {
      if (!this.active) return false;
      const wasPromo = (this.mode === 'promotion');
      this.active = false;
      this.stage = 'closed';
      if (this.containerNode) this.containerNode.visible = false;

      if (this.engine) {
        if (this._mountLayer === 'foreground') {
          if (this.engine.foregroundOverlay === this.containerNode) {
            this.engine.setForegroundOverlay(this._prevOverlay || null);
          }
          if (this._prevOverlay) this._prevOverlay.visible = this._prevOverlayVis;
        } else if (this._mountLayer === 'studio') {
          if (this.engine.studioOverlay === this.containerNode) {
            this.engine.setStudioOverlay(this._prevOverlay || null);
          }
          if (this._prevOverlay) this._prevOverlay.visible = this._prevOverlayVis;
        }
        if (this.engine.viewWidth && this.engine.viewHeight) {
          this.engine.resize(this.engine.viewWidth, this.engine.viewHeight);
        }
      }
      this._mountLayer = null;
      this._prevOverlay = null;
      this._prevOverlayVis = false;

      if (wasPromo && !opts.promotionHandled && global.PolyerisState?.pendingPromotion) {
        global.PolyerisRules?.executePromotion?.(null, null, global.PolyerisState);
        global.PolyerisRenderer?._afterActionCleanup?.();
      }
      global.PolyerisMenuAndHUD?.syncAll?.();
      this._notifyState();
      return true;
    }

    _getContextPlayer() {
      const st = global.PolyerisState;
      const cur = st?.getCurrentPlayer?.();
      if (cur) return cur;
      return {
        slotIdx: 0,
        colorKey: global.ChetoData?.config?.chetoColor || 'shift',
        shapeKey: global.ChetoData?.config?.activeBaseShape || 'triangle',
        orientation: global.ChetoData?.config?.baseOrientation || 'pointy',
        points: 0
      };
    }

    _getSlotActiveState(slot) {
      if (slot.isBardRules) return { enabled: true, isOriginalPromo: false };
      const st = global.PolyerisState;
      const rules = global.PolyerisRules;
      if (!st || !rules) return { enabled: false, isOriginalPromo: false };

      if (this.mode === 'promotion' && st.pendingPromotion) {
        const pp = st.pendingPromotion;
        const origCell = st.getCell(pp.tileKey);
        const origType = origCell?.piece?.type || null;
        if (slot.key === origType) return { enabled: true, isOriginalPromo: true };
        return { enabled: Array.isArray(pp.options) && pp.options.includes(slot.key), isOriginalPromo: false };
      }

      // Recruit Mode
      const curSlot = st.getCurrentSlot();
      const recruitable = rules.getRecruitableTypes(curSlot, st);
      return { enabled: recruitable.includes(slot.key), isOriginalPromo: false };
    }

    _getSlotTagText(slot) {
      const st = global.PolyerisState;
      if (!st || slot.isBardRules) return '';
      const num = (this.mode === 'promotion')
        ? st.getPieceValue(slot.key)
        : st.getRecruitCost(slot.key);
      return `${slot.label}, ${num ?? 0}`;
    }

    // ========================================================================
    // NAVIGATION & ACTIONS (Arrows, Confirm, Return)
    // ========================================================================
    onArrow(dir) {
      if (!this.active || this.stage !== 'grid') return false;
      const cur = RECRUIT_SLOTS[this.cursorIdx] || RECRUIT_SLOTS[4];
      let r = cur.row, c = cur.col;
      if (dir === 'left') c = (c + 2) % 3;
      else if (dir === 'right') c = (c + 1) % 3;
      else if (dir === 'up') r = (r + 2) % 3;
      else if (dir === 'down') r = (r + 1) % 3;
      this.cursorIdx = r * 3 + c;
      this._syncSlotCursorStyles();
      global.AudioSynth?.playClick?.();
      return true;
    }

    confirmCurrentSlot() {
      if (!this.active) return false;
      if (this.stage === 'bard_rules') return this.onReturn();
      const slot = RECRUIT_SLOTS[this.cursorIdx];
      if (!slot) return false;

      if (slot.isBardRules) {
        this.openBardRulesStage();
        return true;
      }

      const st = global.PolyerisState;
      const rules = global.PolyerisRules;
      const ren = global.PolyerisRenderer;
      if (!st || !rules) return false;

      const { enabled, isOriginalPromo } = this._getSlotActiveState(slot);
      if (!enabled) {
        global.AudioSynth?.playCancel?.();
        return false;
      }

      if (this.mode === 'promotion') {
        this.close({ promotionHandled: true });
        rules.executePromotion(isOriginalPromo ? null : slot.key, null, st);
        ren?._afterActionCleanup?.();
        global.AudioSynth?.playConfirm?.();
        return true;
      }

      // Recruit Mode: enter valid-only Recruit Zone Placement + trigger 3-HB spawn pulse
      const curSlot = st.getCurrentSlot();
      const validTiles = rules.getValidHomePlacementTiles(slot.key, curSlot, st);
      if (!validTiles.length) {
        global.AudioSynth?.playCancel?.();
        return false;
      }
      this.close();
      st.pendingRecruit = { ownerSlot: curSlot, chosenType: slot.key, isEmergencyRescue: false };
      if (ren) {
        ren.clearSelection();
        ren.cursorKey = validTiles[0];
      }
      const curP = st.getCurrentPlayer();
      global.PolyerisTurnFX?.playRecruitSpawnPulse?.(
        validTiles[0], slot.key, curP, curP ? st.getColorHex(curP.colorKey) : '#fff700'
      );
      global.AudioSynth?.playConfirm?.();
      global.PolyerisMenuAndHUD?.syncAll?.();
      return true;
    }

    onReturn() {
      if (!this.active) return false;
      if (this.stage === 'bard_rules' && this.mode !== 'preview_bard') {
        this.stage = 'grid';
        this.detailFrame.visible = false;
        this.gridFrame.visible = true;
        this._buildGridStage();
        this._syncLayout();
        global.AudioSynth?.playClick?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        this._notifyState();
        return true;
      }
      this.close();
      global.AudioSynth?.playClick?.();
      return true;
    }
  }

  PolyerisRecruitCanvasClass._helpers = {
    FONT_FAMILY,
    RECRUIT_SLOTS,
    BASE_W,
    BASE_H,
    BASE_APEX,
    BASE_SPACING,
    BASE_TILE_RADIUS,
    computeLockedHexApex,
    createDefaultRecruitCanvasConfig
  };

  const instance = new PolyerisRecruitCanvasClass();
  global.PolyerisRecruitCanvasClass = PolyerisRecruitCanvasClass;
  global.PolyerisRecruitCanvas = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_Recruit_Canvas', instance);
})(typeof window !== 'undefined' ? window : this);
