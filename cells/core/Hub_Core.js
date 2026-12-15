/**
 * @fileoverview cells/Hub_Core.js - Nammu Games Hub Opening Sequence & Crown Navigation (Group E)
 * @description Renders the pure Canvas 2D Hub landing sequence over Cosmic_Domain_Warp:
 * 1. Solid #000000 boot -> slow fade-in of the WebGL Cosmic Background.
 * 2. Expansion of the regular point-up Root hex ("Nammu" / "Games").
 * 3. Click drifts 3 regular point-up branch hexes (Empty / Puzzle / Empty) into a 3-point crown
 *    tethered by black-core, green-sides Aurora ribbons (Alignment_Motion_FX).
 * 4. Clicking "Puzzle" fades out Hub UI cleanly before Hub_Game_Loader mounts Puzzle.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const AURORA_CORE_GREEN = { color: '#000000', secondary: '#0abd0d', glow: '#0abd0d' };
  const AURORA_BRIGHT_GREEN = { color: '#000000', secondary: '#10f000', glow: '#10f000' };
  const FONT_SCI_FAE = '"Sci-Fae", "SciFaePseudoScript10", sans-serif';

  function makeRegularPointyHexDims(radius) {
    const r = Math.max(24, radius);
    return {
      wBase: Math.round(Math.sqrt(3) * r),
      hBase: Math.round(r),
      apex: Math.round(r * 0.5),
      orientation: 'pointy'
    };
  }

  function makeRegularFlatHexDims(radius) {
    const r = Math.max(24, radius);
    return {
      wBase: Math.round(r),
      hBase: Math.round(Math.sqrt(3) * r),
      apex: Math.round(r * 0.5),
      orientation: 'flat'
    };
  }

  class HubCoreClass {
    constructor() {
      this.ctx = null;
      this.stageNode = null;
      this.rootNode = null;
      this.branchNodes = []; // [leftNyx, midSigilverse, rightPolyeris, bottomMenu]

      this.stage = 'idle'; // 'fade_cosmos' | 'expand_root' | 'idle_root' | 'crown_expand' | 'idle_crown' | 'hub_menu' | 'launching'
      this.veilAlpha = 1.0;
      this.uiAlpha = 1.0;
      this.crownProgress = 0.0;
      this.ribbonProgress = 0.0;
      this.crownOpen = false;
      this.rootTextOffsetY = 3;
      this.branchTitles = { nyx_nox_nott: 'Nyx Nox Nott', puzzle: 'Sigilverse', polyeris: 'Polyeris', menu: 'Menu' };
      this.branchTuning = {
        padW: 60, padH: 60,
        fontSize: 42, textOffsetY: 3, lineSpacing: 48,
        angleDeg: 60, distance: 360
      };
      this.metrics = { rootR: 112, branchR: 84, rootCrownY: 96, spreadX: 225, sideY: -78, topY: -162, scale: 1 };
    }

    _formatBranchLabel(raw) {
      const lines = String(raw || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      return lines.length > 1 ? lines : (lines[0] || '');
    }

    getBranchTitle(gameId) {
      return this.branchTitles?.[gameId] ?? '';
    }

    setBranchTitle(gameId, rawText) {
      if (!gameId) return '';
      this.branchTitles[gameId] = String(rawText ?? '');
      const idx = gameId === 'nyx_nox_nott' ? 0 : (gameId === 'polyeris' ? 2 : (gameId === 'menu' ? 3 : 1));
      const txt = this.branchNodes?.[idx]?.getTrait?.('text');
      if (txt) txt.title = this._formatBranchLabel(this.branchTitles[gameId]);
      if (this.stageNode) {
        this._layoutForViewport(this.stageNode.dimensions?.wBase || 1280, this.stageNode.dimensions?.hBase || 720);
      }
      return this.branchTitles[gameId];
    }

    getBranchTuning() {
      return { ...this.branchTuning };
    }

    setBranchTuning(updates = {}) {
      const clamp = (v, lo, hi, fb) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb;
      };
      const bt = this.branchTuning;
      if (updates.padW !== undefined) bt.padW = clamp(updates.padW, -60, 240, bt.padW);
      if (updates.padH !== undefined) bt.padH = clamp(updates.padH, -40, 200, bt.padH);
      if (updates.fontSize !== undefined) bt.fontSize = clamp(updates.fontSize, 12, 56, bt.fontSize);
      if (updates.textOffsetY !== undefined) bt.textOffsetY = clamp(updates.textOffsetY, -50, 50, bt.textOffsetY);
      if (updates.lineSpacing !== undefined) bt.lineSpacing = clamp(updates.lineSpacing, 12, 72, bt.lineSpacing);
      if (updates.angleDeg !== undefined) bt.angleDeg = clamp(updates.angleDeg, 10, 110, bt.angleDeg);
      if (updates.distance !== undefined) bt.distance = clamp(updates.distance, 120, 460, bt.distance);
      if (this.stageNode) {
        this._layoutForViewport(this.stageNode.dimensions?.wBase || 1280, this.stageNode.dimensions?.hBase || 720);
      }
      return this.getBranchTuning();
    }

    _measureBranchHexDims(label, fontSize, lineSpacing, s) {
      if (!this._measureCtx && typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        this._measureCtx = c.getContext('2d');
      }
      const mCtx = this._measureCtx;
      const lines = Array.isArray(label)
        ? label
        : String(label || ' ').split(/\r?\n/).filter(Boolean);
      const safeLines = lines.length ? lines : [' '];
      let maxW = fontSize * 2;
      if (mCtx) {
        const fam = global.ACTIVE_FONT_FAMILY || FONT_SCI_FAE;
        mCtx.font = `700 ${fontSize}px ${fam}`;
        maxW = Math.max(...safeLines.map(line => mCtx.measureText(line).width));
      }
      const textH = (safeLines.length - 1) * lineSpacing + fontSize;
      const bt = this.branchTuning;
      const wBase = Math.max(40, Math.round(maxW + bt.padW * s));
      const hBase = Math.max(36, Math.round(textH + bt.padH * s));
      const apex = Math.max(10, Math.round(hBase * 0.2887));
      return { wBase, hBase, apex };
    }

    getRootTextOffsetY() { return this.rootTextOffsetY ?? 3; }

    setRootTextOffsetY(y) {
      const val = Number.isFinite(Number(y)) ? Number(y) : 0;
      this.rootTextOffsetY = Math.max(-80, Math.min(80, val));
      const txt = this.rootNode?.getTrait?.('text');
      if (txt) txt.offsetY = this.rootTextOffsetY;
      return this.rootTextOffsetY;
    }

    /**
     * Mounts the Hub scene graph onto HexUIEngine and begins the opening sequence.
     * @param {Object} hubContext
     * @param {Object} [opts]
     */
    mount(hubContext = {}, opts = {}) {
      this.ctx = hubContext;
      const engine = hubContext.engine || global.HexUIEngine;
      if (!engine || !global.HexNode || !global.HexTraits) {
        console.error('[Hub_Core] Missing HexUIEngine, HexNode, or HexTraits.');
        return false;
      }

      engine.baseLayerVisible = false;
      engine.baseLayerInteractive = false;
      engine.hudFrameAlpha = 1.0;
      engine.forceGhostSidebars = false;

      this._buildScene(engine);
      if (typeof engine.setForegroundOverlay === 'function') {
        engine.setForegroundOverlay(this.stageNode);
      } else {
        engine.setStudioOverlay(this.stageNode);
      }
      this._layoutForViewport(engine.viewWidth || window.innerWidth, engine.viewHeight || window.innerHeight);

      // Re-measure branch hex frames once Sci-Fae font finishes loading (fast Hub boot can finish before OTF loads)
      if (typeof document !== 'undefined' && document.fonts) {
        const relayoutAfterFont = () => {
          if (this.stageNode && this.stageNode.visible !== false && engine.foregroundOverlay === this.stageNode) {
            this._layoutForViewport(engine.viewWidth || window.innerWidth, engine.viewHeight || window.innerHeight);
          }
        };
        document.fonts.load?.('700 42px "Sci-Fae"')?.then(relayoutAfterFont).catch(() => {});
        document.fonts.ready?.then(relayoutAfterFont).catch(() => {});
      }

      if (opts.skipIntro) {
        this._cancelTweens();
        this.veilAlpha = 0.0;
        this.uiAlpha = 1.0;
        this.crownOpen = true;
        this.crownProgress = 1.0;
        this.ribbonProgress = 1.0;
        this.stage = 'idle_crown';
        this.rootNode.visible = true;
        this.rootNode.scale = 1.0;
        this.rootNode.alpha = 1.0;
        this.branchNodes.forEach((b) => {
          b.visible = true;
          b.scale = 1.0;
          b.alpha = 1.0;
        });
        this._applyPositions();
      } else {
        this._startIntroSequence();
      }
      return true;
    }

    /** Unmounts the Hub overlay cleanly before handing over to a launched game. */
    unmount() {
      this._cancelTweens();
      const engine = this.ctx?.engine || global.HexUIEngine;
      if (engine) {
        if (engine.foregroundOverlay === this.stageNode && typeof engine.setForegroundOverlay === 'function') {
          engine.setForegroundOverlay(null);
        } else if (engine.studioOverlay === this.stageNode) {
          engine.setStudioOverlay(null);
        }
      }
      if (this.stageNode) this.stageNode.visible = false;
    }

    _cancelTweens() {
      const tweens = global.TweenOrchestrator;
      if (!tweens?.cancel) return;
      tweens.cancel('hub_cosmos_fade');
      tweens.cancel('hub_root_expand');
      tweens.cancel('hub_crown_drift');
      tweens.cancel('hub_fade_out');
    }

    _buildScene(engine) {
      const HexNode = global.HexNode;
      const { ButtonTrait, TextTrait } = global.HexTraits;
      const self = this;

      // Full-viewport inert stage container centered by HexUIEngine
      const stageNode = new HexNode({
        id: 'hub-core-stage',
        wBase: 1920,
        hBase: 1080,
        apex: 0,
        orientation: 'flat',
        clipContent: false,
        inert: true,
        style: { bgColor: '#000000', bgOpacity: 0.0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
      });
      stageNode.pointerEvents = 'none';
      stageNode.isCustomSized = true;
      stageNode.onResize = () => {
        self._layoutForViewport(engine.viewWidth || window.innerWidth, engine.viewHeight || window.innerHeight);
      };

      // Trait drawing Aurora ribbons underneath branch/root nodes and boot black veil
      stageNode.addTrait({
        name: 'hubStageBackdrop',
        render(ctx) {
          self._renderStageBackdrop(ctx);
        }
      });

      const makeStyle = (isEnabled) => ({
        bgColor: isEnabled ? 'rgba(4, 12, 14, 1.0)' : 'rgba(6, 10, 16, 1.0)',
        bgOpacity: 1.0,
        innerHighlight: { enabled: true, color: isEnabled ? '#10f000' : '#1f3a2e', sharpEdgeColor: isEnabled ? '#10f000' : '#2d5240', spread: 8, intensity: 0.80, steps: 3 },
        outerHighlight: { enabled: false }
      });

      const createBranch = (id, label, gameId, onClickOverride = null) => {
        const isEnabled = !!(gameId || onClickOverride);
        const bt = this.branchTuning;
        const node = new HexNode({ id, ...makeRegularFlatHexDims(84), clipContent: false, visible: false, alpha: 1, scale: 0.65, style: makeStyle(isEnabled) });
        node.isCustomSized = true;
        if (isEnabled) node.isSidebarButton = true;
        node.addTrait(new TextTrait({
          title: label,
          titleSize: bt.fontSize,
          lineSpacing: bt.lineSpacing,
          offsetY: bt.textOffsetY,
          titleColor: isEnabled ? '#f8fafc' : 'rgba(203, 213, 225, 0.55)',
          fontFamily: FONT_SCI_FAE
        }));
        node.addTrait(new ButtonTrait({
          disabled: !isEnabled, hoverGlowColor: '#ff9214', hoverOutline: isEnabled, soundClick: false,
          onClick: () => {
            if (typeof onClickOverride === 'function') onClickOverride();
            else if (gameId) self._onGameClicked(gameId);
          }
        }));
        return node;
      };

      const leftNyx = createBranch('hub-branch-nyx', this._formatBranchLabel(this.branchTitles.nyx_nox_nott), 'nyx_nox_nott');
      const midPuzzle = createBranch('hub-branch-puzzle', this._formatBranchLabel(this.branchTitles.puzzle), 'sigilverse');
      const rightPolyeris = createBranch('hub-branch-polyeris', this._formatBranchLabel(this.branchTitles.polyeris), 'polyeris');
      const bottomMenu = createBranch('hub-branch-menu', this._formatBranchLabel(this.branchTitles.menu), null, () => self._onMenuClicked());

      // Root node is added LAST so branch nodes visibly emerge from behind it
      const rootNode = new HexNode({
        id: 'hub-root-nammu-games', ...makeRegularPointyHexDims(112),
        clipContent: false, visible: false, alpha: 0, scale: 0.001, style: makeStyle(true)
      });
      rootNode.isCustomSized = true;
      rootNode.isSidebarButton = true;
      rootNode.addTrait(new TextTrait({
        title: ['Nammu', 'Games'], titleSize: 42, lineSpacing: 46,
        offsetY: this.rootTextOffsetY || 0,
        titleColor: '#f8fafc', fontFamily: FONT_SCI_FAE
      }));
      rootNode.addTrait(new ButtonTrait({ hoverGlowColor: '#ff9214', soundClick: false, onClick: () => self._onRootClicked() }));

      stageNode.addChild(leftNyx);
      stageNode.addChild(midPuzzle);
      stageNode.addChild(rightPolyeris);
      stageNode.addChild(bottomMenu);
      stageNode.addChild(rootNode);

      this.stageNode = stageNode;
      this.rootNode = rootNode;
      this.branchNodes = [leftNyx, midPuzzle, rightPolyeris, bottomMenu];
    }

    _layoutForViewport(w, h) {
      if (!this.stageNode || !this.rootNode) return;
      const vw = Math.max(320, w || 1280);
      const vh = Math.max(240, h || 720);
      this.stageNode.setDimensions(vw, vh, 0, 'flat');

      const s = Math.min(1.0, vw / 1180, vh / 680);
      const rootR = Math.round(112 * s);
      const branchR = Math.round(84 * s);

      this.metrics = {
        rootR,
        branchR,
        scale: s,
        viewW: vw,
        viewH: vh,
        rootCrownY: Math.round(32 * s),
        ribbonWidth: Math.max(44, Math.round(104 * s))
      };

      const rootDims = makeRegularPointyHexDims(rootR);
      this.rootNode.setDimensions(rootDims.wBase, rootDims.hBase, rootDims.apex, 'pointy');
      const rootText = this.rootNode.getTrait('text');
      if (rootText) {
        rootText.titleSize = Math.max(18, Math.round(42 * s));
        rootText.lineSpacing = Math.max(20, Math.round(46 * s));
      }

      const bt = this.branchTuning;
      const fontSize = Math.max(10, Math.round(bt.fontSize * s));
      const lineSpacing = Math.max(10, Math.round(bt.lineSpacing * s));
      const offsetY = Math.round(bt.textOffsetY * s);
      this.branchNodes.forEach((b) => {
        const txt = b.getTrait('text');
        if (txt) {
          txt.titleSize = fontSize;
          txt.lineSpacing = lineSpacing;
          txt.offsetY = offsetY;
        }
        const branchDims = this._measureBranchHexDims(txt?.title, fontSize, lineSpacing, s);
        b.setDimensions(branchDims.wBase, branchDims.hBase, branchDims.apex, 'flat');
      });

      this._applyPositions();
      global.HubPauseMenu?.syncScale?.();
      this.stageNode.updateTransforms();
    }

    _applyPositions() {
      if (!this.rootNode || this.branchNodes.length < 3) return;
      const m = this.metrics;
      const p = this.crownProgress;
      const rootY = m.rootCrownY * p;

      this.rootNode.position.x = 0;
      this.rootNode.position.y = rootY;

      const s = m.scale || 1.0;
      const vh = m.viewH || 720;
      const bt = this.branchTuning;
      const maxUpDist = Math.max(150 * s, vh * 0.5 - 72 * s + m.rootCrownY);
      const dist = Math.min(bt.distance * s, maxUpDist);
      const maxDownDist = Math.max(140 * s, vh * 0.5 - 68 * s - m.rootCrownY);
      const downDist = Math.min(Math.round(bt.distance * 0.72 * s), maxDownDist);
      const rad = (bt.angleDeg * Math.PI) / 180;
      const targets = [
        { x: -dist * Math.sin(rad), y: m.rootCrownY - dist * Math.cos(rad) },
        { x: 0,                     y: m.rootCrownY - dist },
        { x:  dist * Math.sin(rad), y: m.rootCrownY - dist * Math.cos(rad) },
        { x: 0,                     y: m.rootCrownY + downDist }
      ];

      this.branchNodes.forEach((b, i) => {
        const tgt = targets[i] || targets[1];
        b.position.x = tgt.x * p;
        b.position.y = rootY + (tgt.y - rootY) * p;
      });
    }

    _startIntroSequence() {
      this._cancelTweens();
      this.stage = 'fade_cosmos';
      this.veilAlpha = 1.0;
      this.uiAlpha = 1.0;
      this.crownOpen = false;
      this.crownProgress = 0.0;
      this.ribbonProgress = 0.0;

      this.rootNode.visible = false;
      this.rootNode.scale = 0.001;
      this.rootNode.alpha = 0.0;
      this.branchNodes.forEach((b) => {
        b.visible = false;
        b.alpha = 1.0;
      });
      this._applyPositions();

      const tweens = global.TweenOrchestrator;
      const beatMs = (global.H_TIMING?.BEAT_SEC || 0.302718) * 1000;

      if (!tweens?.add) {
        this.veilAlpha = 0.0;
        this._expandRootButton();
        return;
      }

      // Phase A: Slow Cosmic Background fade-in from pure black
      tweens.add({
        id: 'hub_cosmos_fade',
        from: 1.0,
        to: 0.0,
        duration: Math.round(beatMs * 6),
        easing: 'easeInOutQuad',
        onUpdate: (val) => { this.veilAlpha = val; },
        onComplete: () => {
          this.veilAlpha = 0.0;
          this._expandRootButton();
        }
      });
    }

    _expandRootButton() {
      this.stage = 'expand_root';
      this.rootNode.visible = true;
      this.rootNode.scale = 0.02;
      this.rootNode.alpha = 0.0;

      const tweens = global.TweenOrchestrator;
      const beatMs = (global.H_TIMING?.BEAT_SEC || 0.302718) * 1000;

      if (!tweens?.add) {
        this.rootNode.scale = 1.0;
        this.rootNode.alpha = 1.0;
        this.stage = 'idle_root';
        return;
      }

      tweens.add({
        id: 'hub_root_expand',
        from: 0.0,
        to: 1.0,
        duration: Math.round(beatMs * 3),
        easing: 'easeOutBack',
        onUpdate: (val, rawT) => {
          this.rootNode.scale = Math.max(0.02, val);
          this.rootNode.alpha = Math.min(1.0, rawT * 1.4);
          this.stageNode?.updateTransforms();
        },
        onComplete: () => {
          this.rootNode.scale = 1.0;
          this.rootNode.alpha = 1.0;
          this.stage = 'idle_root';
          this.stageNode?.updateTransforms();
        }
      });
    }

    _onRootClicked() {
      const canExpand = (this.stage === 'idle_root') || (this.stage === 'expand_root' && (this.rootNode?.scale || 0) >= 0.70);
      if (!canExpand || this.crownOpen) return;
      global.TweenOrchestrator?.cancel?.('hub_root_expand');
      if (this.rootNode) { this.rootNode.scale = 1.0; this.rootNode.alpha = 1.0; }
      this.crownOpen = true;
      this.ribbonProgress = 1.0;
      this.stage = 'crown_expand';
      if (this.stageNode) {
        const eng = this.ctx?.engine || global.HexUIEngine;
        this._layoutForViewport(eng?.viewWidth || window.innerWidth, eng?.viewHeight || window.innerHeight);
      }
      global.AudioSynth?.playConfirm?.();

      const tweens = global.TweenOrchestrator;
      const beatMs = (global.H_TIMING?.BEAT_SEC || 0.302718) * 1000;

      this.branchNodes.forEach((b) => {
        b.visible = true;
        b.scale = 0.72;
        b.alpha = this.uiAlpha;
      });

      if (!tweens?.add) {
        this.crownProgress = 1.0;
        this.ribbonProgress = 1.0;
        this.branchNodes.forEach((b) => { b.scale = 1.0; b.alpha = this.uiAlpha; });
        this._applyPositions();
        this.stage = 'idle_crown';
        return;
      }

      tweens.add({
        id: 'hub_crown_drift',
        from: 0.0,
        to: 1.0,
        duration: Math.round(beatMs * 3.5),
        easing: 'easeOutCubic',
        onUpdate: (val) => {
          this.crownProgress = val;
          this.ribbonProgress = 1.0;
          const bScale = 0.72 + 0.28 * val;
          this.branchNodes.forEach((b) => {
            b.alpha = this.uiAlpha;
            b.scale = bScale;
          });
          this._applyPositions();
          this.stageNode?.updateTransforms();
        },
        onComplete: () => {
          this.crownProgress = 1.0;
          this.ribbonProgress = 1.0;
          this.branchNodes.forEach((b) => {
            b.scale = 1.0;
            b.alpha = this.uiAlpha;
          });
          this._applyPositions();
          this.stage = 'idle_crown';
          this.stageNode?.updateTransforms();
        }
      });
    }

    _onGameClicked(gameId = 'sigilverse') {
      if (gameId === 'puzzle') gameId = 'sigilverse';
      const canClick = (this.stage === 'idle_crown') || (this.stage === 'crown_expand' && this.crownProgress >= 0.65);
      if (!canClick) return;
      const branchIdx = gameId === 'nyx_nox_nott' ? 0 : (gameId === 'polyeris' ? 2 : 1);
      global.TweenOrchestrator?.cancel?.('hub_crown_drift');
      this.crownProgress = 1.0; this.ribbonProgress = 1.0;
      this.branchNodes.forEach((b) => { b.scale = 1.0; b.alpha = 1.0; });
      this._applyPositions();
      this.stage = 'preview_popup';
      global.AudioSynth?.playConfirm?.();

      if (global.HubLaunchStaging?.startGameSequence) {
        global.HubLaunchStaging.startGameSequence(gameId, this, this.branchNodes[branchIdx]);
        return;
      }
      if (gameId === 'sigilverse' && global.HubLaunchStaging?.startPuzzleSequence) {
        global.HubLaunchStaging.startPuzzleSequence(this, this.branchNodes[1]);
        return;
      }
      this.unmount();
      this.ctx?.loader?.launchGame?.(gameId);
    }

    _onPuzzleClicked() {
      this._onGameClicked('sigilverse');
    }

    _onMenuClicked() {
      const canClick = (this.stage === 'idle_crown') || (this.stage === 'crown_expand' && this.crownProgress >= 0.65);
      if (!canClick) return;
      global.TweenOrchestrator?.cancel?.('hub_crown_drift');
      this.crownProgress = 1.0;
      this.ribbonProgress = 1.0;
      this.branchNodes.forEach((b) => { b.scale = 1.0; b.alpha = 1.0; });
      this._applyPositions();
      this.stage = 'hub_menu';
      global.AudioSynth?.playConfirm?.();
      global.HubPauseMenu?.open?.(this, this.branchNodes[3] || 'hub-branch-menu');
    }

    _renderStageBackdrop(ctx) {
      // 1. Aurora ribbons (black core, green sides) anchored to Root -> 3 Crown branch centers
      if (this.crownProgress > 0.01 && this.uiAlpha > 0.01 && global.AlignmentMotionFX?.drawAurora && this.rootNode) {
        const time = this.ctx?.state?.time ?? (performance.now() * 0.001);
        const pRoot = { x: this.rootNode.position.x, y: this.rootNode.position.y };
        ctx.save();
        ctx.globalAlpha *= Math.max(0, Math.min(1, this.uiAlpha));
        this.branchNodes.forEach((branch, idx) => {
          if (!branch.visible) return;
          const pTarget = { x: branch.position.x, y: branch.position.y };
          const phase = idx * 1.4;
          global.AlignmentMotionFX.drawAurora(
            ctx,
            pRoot,
            pTarget,
            time,
            AURORA_CORE_GREEN,
            AURORA_BRIGHT_GREEN,
            phase,
            this.metrics.ribbonWidth || 92,
            1.0
          );
        });
        ctx.restore();
      }

      // 2. Opening Black Boot Veil fading out cleanly to reveal full-bleed Cosmic_Domain_Warp
      if (this.veilAlpha > 0.002 && ctx.canvas) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = Math.max(0, Math.min(1, this.veilAlpha));
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.restore();
      }
    }
  }

  const instance = new HubCoreClass();
  global.HubCore = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Hub_Core', instance);
})(typeof window !== 'undefined' ? window : this);
