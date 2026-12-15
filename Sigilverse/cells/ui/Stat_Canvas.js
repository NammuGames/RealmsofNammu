/**
 * @fileoverview Sigilverse/cells/ui/Stat_Canvas.js - Full-Screen Match Stat & Standings Overlay
 * @description Consolidated StatCanvas (overlay lifecycle, standings cards, slot rendering & match stat summaries).
 */

(function(global) {
  'use strict';

  const fontSciFae = '"Sci-Fae", "SciFaePseudoScript10", "SciFae Pseudo Script 1.0", sans-serif';

  let _measCtx = null;
  function getMeasCtx() {
    if (!_measCtx && typeof document !== 'undefined') _measCtx = document.createElement('canvas').getContext('2d');
    return _measCtx;
  }

  function drawPointyHex(ctx, cx, cy, radius) {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const angle = -Math.PI * 0.5 + (k * Math.PI) / 3;
      const vx = cx + radius * Math.cos(angle);
      const vy = cy + radius * Math.sin(angle);
      if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
  }

  function drawSlotHex(ctx, sx, sy, R, fill, stroke, strokeW) {
    drawPointyHex(ctx, sx, sy, R);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeW; ctx.stroke(); }
  }

  const COMP_SLOT_PAL = {
    red:    { f: 'rgba(236, 14, 14, 0.16)', i: '#f87171' },
    blue:   { f: 'rgba(0, 64, 255, 0.16)',  i: '#38bdf8' },
    yellow: { f: 'rgba(255, 221, 87, 0.16)', i: '#fde047' },
    purple: { f: 'rgba(168, 85, 247, 0.16)', i: '#c084fc' }
  };

  class StatCanvasClass {
    constructor() {
      this.engine = null; this.containerNode = null; this.active = false; this.listTrait = null;

      // Real-time Configurable Parameters for green frame stat canvas pods
      this.config = {
        headerPodWidth: 640, headerPodHeight: 72, headerPodApex: 22,
        headerPodSpacing: 20, headerPairsSpacing: 14,
        playerPodWidth: 870, playerPodHeight: 154, playerPodApex: 42,
        playerPodSpacing: 12, playerPairsSpacing: 14, playerRowSpacing: 64, hpCompSpacing: 448
      };

      // Spawn-time seeds for deterministic 3D polyhedron animations across 6 players
      this.playerSeeds = Array.from({ length: 6 }, () => ({
        hpSeeds: Array.from({ length: 12 }, () => ({ phase: Math.random(), tilt: Math.random() })),
        bagSeeds: Array.from({ length: 12 }, () => ({ phase: Math.random(), tilt: Math.random() }))
      }));
    }

    setConfig(updates = {}) {
      Object.assign(this.config, updates);
      if (this.active) this.buildScene();
      global.BoardRenderer?.render?.();
    }

    init(engine) {
      this.engine = engine;
      const HexNode = global.HexNode;
      if (!HexNode) return false;

      this.containerNode = new HexNode({
        id: 'stat-canvas-frame', wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: true,
        style: {
          bgColor: 'rgba(5, 10, 20, 0.94)', bgOpacity: 0.94,
          innerHighlight: { enabled: true, color: '#10f000', sharpEdgeColor: '#10f000', spread: 8, intensity: 0.80, steps: 3 },
          outerHighlight: { enabled: false, color: '#0284c7', blur: 24, intensity: 0.50 }
        }
      });
      this.containerNode.visible = false;
      this.containerNode.onResize = () => { if (this.active) this.buildScene(); };
      return true;
    }

    isAnimating() { return !!this.containerNode?.animating; }
    isOpen() { return this.active || this.isAnimating(); }
    toggle() { if (this.isAnimating()) return; if (this.active) this.close(); else this.open(); }

    open(keepSelect = false) {
      if (this.isAnimating() || global.GameState?.isMatchStarting || global.GameState?.isMatchEnding) return;
      if (!keepSelect && (this.isOpen() || global.GameSettingsCanvas?.isOpen?.() || global.SigilNookCanvas?.isOpen?.() || global.SigilEmblemStudio?.isOpen?.() || global.TurnConfirmPopup?.isOpen?.())) return;
      if (global.SigilverseFlipBook?.isOpen?.()) global.SigilverseFlipBook.exit(true);
      if (!keepSelect) this.playerSelectCallback = null;
      this.active = true;
      this._prevScroll = 0; this._prevTarget = 0;
      if (this.engine?.setStudioOverlay) this.engine.setStudioOverlay(this.containerNode);
      this.containerNode.visible = true;
      this.buildScene();
      if (global.TweenOrchestrator?.expandFrame) {
        global.TweenOrchestrator.expandFrame(this.containerNode, 'native-bot-stat-pod');
      }
      if (!keepSelect) global.AudioSynth?.playClick?.();
      global.BoardRenderer?.render?.();
    }

    openForPlayerSelect(callback, options = {}) {
      this.playerSelectCallback = callback;
      this.playerSelectOptions = options || {};
      this.open(true);
    }

    close(silent = false, onDone = null) {
      let isSilent = !!silent;
      let immediate = false;
      let doneCb = onDone;
      if (silent && typeof silent === 'object') {
        isSilent = !!silent.silent;
        immediate = !!silent.immediate;
        doneCb = silent.onDone || onDone;
      }
      if ((!this.active && !this.containerNode?.visible) || this.isAnimating()) return;
      const wasSelect = !!this.playerSelectCallback;
      const selOpts = this.playerSelectOptions || {};
      const wasMimicHeal = !!(wasSelect && global.SpellCharge?.isMimicking && global.SpellCharge?.activeMimicSpell === 'heal');
      this.active = false;
      this.playerSelectCallback = null;
      this.playerSelectOptions = null;
      this._prevScroll = 0; this._prevTarget = 0;
      const doCloseCleanup = () => {
        if (this.containerNode) {
          this.containerNode.visible = false;
          this.containerNode.children = [];
          if (typeof this.containerNode.invalidateCache === 'function') this.containerNode.invalidateCache();
        }
        if (this.engine?.studioOverlay === this.containerNode && typeof this.engine.setStudioOverlay === 'function') {
          this.engine.setStudioOverlay(null);
        }
        global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
        global.BoardRenderer?.render?.();
        if (wasSelect && selOpts.returnToPause && typeof doneCb !== 'function') {
          global.GameSettingsCanvas?.openInGamePause?.();
          return;
        }
        if (typeof doneCb === 'function') doneCb();
      };
      if (!isSilent) global.AudioSynth?.playClick?.();
      if (!immediate && global.TweenOrchestrator?.collapseFrame && this.containerNode?.visible) {
        global.TweenOrchestrator.collapseFrame(this.containerNode, 'native-bot-stat-pod', {
          onComplete: doCloseCleanup
        });
      } else {
        doCloseCleanup();
      }
      global.BoardRenderer?.render?.();
      if (wasMimicHeal) {
        global.SpellCharge?.returnToChargeSelection?.();
      } else if (wasSelect && !selOpts.returnToPause) {
        global.UISidebarDeck?.openSpellbookColumn?.(false);
      }
    }

    refreshIfOpen() {
      if (!this.active) return;
      if (this.listTrait) {
        this._prevScroll = this.listTrait.scrollOffset || 0;
        this._prevTarget = this.listTrait.targetScrollOffset || 0;
      }
      this.buildScene();
      global.BoardRenderer?.render?.();
    }

    goBack() { if (this.isAnimating()) return true; if (this.active) { this.close(); return true; } return false; }

    getSortedPlayers() {
      const g = global.GameState || {};
      const isPeeking = !!global.POVManager?.isPeekingTurnStart?.();
      if (!isPeeking) global.MatchOrchestrator?.saveActivePlayerFromState?.(g);
      const round = Math.max(1, g.round || 1);
      const activeId = g.currentPlayerId || 1;
      const turnStartStats = isPeeking ? global.POVManager?._turnStartSnapshot?.stats : null;
      const pts = isPeeking ? 0 : (g.getEstimatedPoints ? g.getEstimatedPoints() : (g.roundBonusPoints || 0));
      const livePending = isPeeking ? 0 : ((typeof g.getPendingDamage === 'function') ? g.getPendingDamage() : (g.pendingDamage || 0));

      const sourceList = (Array.isArray(g.players) && g.players.length > 0)
        ? g.players
        : [{ id: 1, name: 'Player 1', hp: g.hp ?? 12, maxHp: g.maxHp || 12, score: g.score || 0, componentsBag: g.componentsBag || [] }];

      const all = sourceList.map((p, idx) => {
        const isActive = (p.id === activeId);
        const useTurnStart = isActive && isPeeking && turnStartStats;
        const score = useTurnStart ? (turnStartStats.score || 0) : (isActive ? (g.score || 0) : (p.score || 0));
        const rawAve = score / round;
        const average = rawAve >= 100 ? Math.round(rawAve) : Number(rawAve.toFixed(rawAve >= 10 ? 1 : 2));
        return {
          id: p.id, seatIndex: idx, name: p.name || `Player ${p.id}`,
          hp: useTurnStart ? (turnStartStats.hp ?? 12) : (isActive ? (g.hp ?? 12) : (p.hp ?? 12)),
          maxHp: p.maxHp || 12,
          pendingDamage: isActive ? livePending : 0,
          pendingHeal: useTurnStart ? (turnStartStats.pendingHeal || 0) : (isActive ? (g.pendingHeal || 0) : (p.pendingHeal || 0)),
          componentsBag: useTurnStart ? (turnStartStats.componentsBag || []) : (isActive ? (g.componentsBag || []) : (p.componentsBag || [])),
          points: isActive ? pts : 0, score, average
        };
      });
      all.sort((a, b) => (b.average || 0) - (a.average || 0));
      return all;
    }

    buildScene() {
      if (!this.containerNode) return;
      this.containerNode.children = [];

      const HexNode = global.HexNode;
      const traits = global.HexTraits;
      if (!HexNode || !traits) return;

      const self = this;
      const g = global.GameState || {};

      const prevScroll = (this._prevScroll !== undefined) ? this._prevScroll : (this.listTrait ? this.listTrait.scrollOffset : 0);
      const prevTarget = (this._prevTarget !== undefined) ? this._prevTarget : (this.listTrait ? this.listTrait.targetScrollOffset : 0);
      this._prevScroll = undefined;
      this._prevTarget = undefined;

      const listContainer = new HexNode({
        id: 'stat-canvas-list-container',
        position: { x: 0, y: 0 },
        wBase: 960, hBase: 800, apex: 220, orientation: 'flat',
        clipContent: false,
        style: { bgOpacity: 0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
      });

      this.listTrait = new traits.ListTrait({
        slotHeight: this.config.playerPodHeight,
        spacing: this.config.playerPodSpacing,
        capacity: 4,
        allowManualScroll: true
      });
      this.listTrait.scrollOffset = Math.min(0, prevScroll);
      this.listTrait.targetScrollOffset = Math.min(0, prevTarget);

      this.listTrait.layoutChildren = function() {
        if (!this.node || !this.node.children.length) return;
        const items = this.node.children;
        const canvasH = self.containerNode?.dimensions?.hBase || 800;
        let curY = -canvasH * 0.5 + 40 + this.scrollOffset;
        for (let i = 0; i < items.length; i++) {
          const item = items[i], h = item.dimensions?.hBase || self.config.playerPodHeight;
          item.position.x = 0; item.position.y = curY + h * 0.5;
          curY += h + ((i === 0) ? self.config.headerPodSpacing : self.config.playerPodSpacing);
        }
        this.node._dirtyGeometry = true;
      };

      this.listTrait.getMaxScroll = function() {
        if (!this.node) return 0;
        const items = this.node.children;
        let totalH = 0;
        for (let i = 0; i < items.length; i++) {
          totalH += (items[i].dimensions?.hBase || self.config.playerPodHeight) + ((i === 0) ? self.config.headerPodSpacing : self.config.playerPodSpacing);
        }
        totalH -= self.config.playerPodSpacing;
        const canvasH = self.containerNode?.dimensions?.hBase || 800;
        return Math.max(0, totalH - canvasH + 80);
      };

      this.listTrait.handleWheel = function(deltaY) {
        this.scrollBy(-deltaY * 0.6, false);
      };

      listContainer.addTrait(this.listTrait);
      listContainer.addTrait({
        name: 'scroll-anim',
        render: () => {
          if (self.listTrait) {
            const before = self.listTrait.scrollOffset;
            self.listTrait.update();
            if (Math.abs(self.listTrait.scrollOffset - before) > 0.01) {
              global.BoardRenderer?.render?.();
            }
          }
        }
      });

      // 1. Header Stat Pod
      const headerPod = this.createHeaderStatPod(g);
      listContainer.addChild(headerPod);

      // 2. All Player Double-High Stat Pods
      const sortedPlayers = this.getSortedPlayers();
      sortedPlayers.forEach((p, idx) => {
        const pod = this.createPlayerDoublePod(p, idx);
        listContainer.addChild(pod);
      });

      this.listTrait.layoutChildren();
      this.containerNode.addChild(listContainer);
    }
  }

  StatCanvasClass._gfx = { fontSciFae, getMeasCtx, drawSlotHex, COMP_SLOT_PAL };

  const instance = new StatCanvasClass();
  global.StatCanvasClass = StatCanvasClass;
  global.StatCanvas = instance;
  global.ROLL_CALL?.set?.('Stat_Canvas_1.0', instance);
})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const StatCanvasClass = global.StatCanvasClass;
  if (!StatCanvasClass) return;

  const { fontSciFae, getMeasCtx, drawSlotHex, COMP_SLOT_PAL } = StatCanvasClass._gfx;
  const proto = StatCanvasClass.prototype;

  proto.createHeaderStatPod = function(g) {
    const HexNode = global.HexNode;
    const spCfg = global.NativeStatPod?.config || {};
    const cfg = this.config;

    const podNode = new HexNode({
      id: 'stat-canvas-header-pod',
      wBase: cfg.headerPodWidth,
      hBase: cfg.headerPodHeight,
      apex: cfg.headerPodApex,
      orientation: 'flat',
      style: {
        bgColor: 'rgba(7, 12, 24, 0.93)', bgOpacity: 1.0,
        innerHighlight: { enabled: true, color: '#10f000', sharpEdgeColor: '#10f000', spread: 8, intensity: 0.80, steps: 3 },
        outerHighlight: { enabled: false }
      }
    });

    const endVal = g.isEndless ? '∞' : (g.maxRounds || g.totalRounds || 12).toString();
    const defs = [
      { key: 'turn', label: 'Turn', val: `P${g.currentPlayerId || 1}` },
      { key: 'round', label: 'Round', val: (g.round || 1).toString() },
      { key: 'end', label: 'End', val: endVal }
    ];

    const sHeight = spCfg.statHeight ?? 44, sApex = spCfg.statApex ?? 14;
    const sValW = spCfg.statValWidth ?? 72, sTextSize = spCfg.statTextSize ?? 30;
    this.layoutStatPairs(podNode, defs, sHeight, sApex, sValW, sTextSize, 0, cfg.headerPairsSpacing);
    return podNode;
  };

  proto.createPlayerDoublePod = function(player, playerIndex) {
    const HexNode = global.HexNode;
    const seeds = this.playerSeeds[playerIndex % this.playerSeeds.length];
    const spCfg = global.NativeStatPod?.config || {};
    const cfg = this.config;
    const net = global.NetworkP2PManager;
    const seatIdx = (player.seatIndex !== undefined) ? player.seatIndex : Math.max(0, (player.id || 1) - 1);
    const isLocalSeat = !net || net.role === 'offline' || net.isSeatLocal(seatIdx);
    const isSeatOnline = !net || net.role === 'offline' || net.isSeatOnline(seatIdx);
    const frameColor = isLocalSeat ? '#10f000' : '#3d6eff';
    const povIdx = global.POVManager?.getPOVIndex?.();
    const isCurrentPOV = (povIdx !== undefined && povIdx === seatIdx) && isLocalSeat;
    const isActiveTurn = (player.id === (global.GameState?.currentPlayerId || 1));
    const podInnerCol = isCurrentPOV ? '#ff9214' : frameColor;

    const podNode = new HexNode({
      id: `stat-canvas-player-pod-${player.id}`, wBase: cfg.playerPodWidth, hBase: cfg.playerPodHeight, apex: cfg.playerPodApex, orientation: 'flat',
      style: {
        bgColor: isCurrentPOV ? 'rgba(28, 18, 8, 0.95)' : 'rgba(7, 12, 24, 0.93)', bgOpacity: 1.0,
        innerHighlight: { enabled: true, color: podInnerCol, sharpEdgeColor: podInnerCol, spread: 8, intensity: isCurrentPOV ? 0.85 : 0.80, steps: 3 },
        outerHighlight: isCurrentPOV
          ? { enabled: true, color: '#ff9214', sharpEdgeColor: '#ff9214', blur: 8, intensity: 0.85, steps: 3 }
          : { enabled: false }
      }
    });
    if (this.playerSelectCallback && global.HexTraits?.ButtonTrait) {
      const cb = this.playerSelectCallback;
      const filterFn = this.playerSelectOptions?.isSelectable;
      const isSelectable = (typeof filterFn === 'function') ? !!filterFn(player, playerIndex) : true;
      if (isSelectable) {
        podNode.isSidebarButton = true;
        podNode.addTrait(new global.HexTraits.ButtonTrait({
          hoverGlowColor: '#ff9214',
          soundClick: false,
          onClick: () => {
            this.playerSelectCallback = null;
            this.playerSelectOptions = null;
            this.close(true, () => cb(player.id));
          }
        }));
      } else {
        podNode.setGhost(true);
      }
    } else {
      // Normal in-match StatCanvas: ghost offline players; local green pods switch POV on click
      if (!isSeatOnline) {
        podNode.setGhost(true);
      }
      if (isLocalSeat && global.HexTraits?.ButtonTrait) {
        podNode.isSidebarButton = true;
        podNode.addTrait(new global.HexTraits.ButtonTrait({
          hoverGlowColor: '#ff9214',
          soundClick: false,
          onClick: () => {
            if (global.POVManager?.setPOV) {
              global.POVManager.setPOV(seatIdx);
            } else if (global.GameState) {
              global.GameState.povPlayerIndex = seatIdx;
            }
            this.close(false);
          }
        }));
      }
    }

    // --- TOP ROW: 3 Stat Pairs (Player, Score, Average) ---
    const statDefs = [
      { key: 'player', label: 'Player', val: player.id.toString(), isDoubleOrange: isActiveTurn },
      { key: 'score', label: 'Score', val: player.score.toString() },
      { key: 'ave', label: 'Average', val: (typeof player.average === 'number' ? (player.average >= 100 ? Math.round(player.average) : Number(player.average.toFixed(player.average >= 10 ? 1 : 2))) : player.average).toString() }
    ];
    const sHeight = spCfg.statHeight ?? 44, sApex = spCfg.statApex ?? 14;
    const sValW = spCfg.statValWidth ?? 72, sTextSize = spCfg.statTextSize ?? 30;
    const row1Y = -cfg.playerRowSpacing * 0.5, row2Y = cfg.playerRowSpacing * 0.5;

    this.layoutStatPairs(podNode, statDefs, sHeight, sApex, sValW, sTextSize, row1Y, cfg.playerPairsSpacing);

    // --- BOTTOM ROW: HP Bar (left) and Inventory Bar (right) ---
    const scale = spCfg.hpCompScale ?? 1.5;
    const barW = Math.round(270 * scale), barH = Math.round(34 * scale), barApex = Math.round(10 * scale);
    const hpX = -cfg.hpCompSpacing * 0.5, compX = cfg.hpCompSpacing * 0.5;

    // 1. HP Bar
    const hpNode = new HexNode({
      id: `player-hp-${player.id}`, position: { x: hpX, y: row2Y },
      wBase: barW, hBase: barH, apex: barApex, orientation: 'flat',
      style: {
        bgColor: 'rgba(11, 17, 32, 1.0)', bgOpacity: 1.0,
        innerHighlight: { enabled: true, color: '#953ffd', sharpEdgeColor: '#953ffd', spread: 8, intensity: 0.65, lineWidth: 1.4 },
        outerHighlight: { enabled: false }
      }
    });

    hpNode.addTrait({
      name: 'hp-render',
      render(ctx) {
        const time = (global.COSMOS_STATE?.time || performance.now() * 0.001);
        const polyRender = global.PolyhedronRenderer;
        const s = scale;
        const startX = -121.0 * s, slotPitch = 22.0 * s, R = 9.0 * s, compSize = 7.5 * s;
        const hp = player.hp, dmg = player.pendingDamage || 0, heal = player.pendingHeal || 0;
        const net = heal - dmg, netCount = Math.abs(net);
        const backBgOp = 0.40, backBorderOp = 0.80;

        for (let i = 0; i < 12; i++) {
          const sx = startX + i * slotPitch, sy = 0, hasHp = (i < hp), isPending = (i < netCount);

          // 1. Base socket fill & stroke (healthy green if not pending)
          drawSlotHex(ctx, sx, sy, R, (hasHp && !isPending) ? 'rgba(16, 185, 129, 0.16)' : 'rgba(255, 255, 255, 0.03)', (hasHp && !isPending) ? '#10b981' : 'rgba(255, 255, 255, 0.14)', (hasHp && !isPending) ? 1.3 * s : 1.0 * s);

          // 2. Render 3D Polyhedron underneath the pending overlay
          if (hasHp && polyRender?.drawComponent) {
            polyRender.drawComponent(ctx, sx, sy, compSize, 'green', time, false, false, 1.0, seeds.hpSeeds[i].phase, seeds.hpSeeds[i].tilt);
          }

          // 3. Render Pending Back-Tile Layered ON TOP (0.40 fill / 0.80 inner & 1-step outer border)
          if (isPending) {
            const pulse = 0.5 + 0.5 * Math.sin(time * 2.2 - i * 0.50);
            const pBg = Math.min(1.0, backBgOp * (0.75 + 0.50 * pulse)), pBorder = Math.min(1.0, backBorderOp * (0.75 + 0.50 * pulse)), isDmg = net < 0;
            // 1-Step Outer Border: Feral green (#0abd0d) for PH, Silver (#cbd5e1) for PD
            drawSlotHex(ctx, sx, sy, R + 1.8 * s, null, isDmg ? `rgba(203, 213, 225, ${pBorder})` : `rgba(10, 189, 13, ${pBorder})`, 1.2 * s);
            // Back-Tile Fill & Inner Border: Grey (#64748b / #94a3b8) for PD, Feral brown (#a66a26) for PH
            drawSlotHex(ctx, sx, sy, R, isDmg ? `rgba(100, 116, 139, ${pBg})` : `rgba(166, 106, 38, ${pBg})`, isDmg ? `rgba(148, 163, 184, ${pBorder})` : `rgba(166, 106, 38, ${pBorder})`, 1.8 * s);
          }
        }
      }
    });
    hpNode.inert = true;
    podNode.addChild(hpNode);

    // 2. Inventory Bar
    const compNode = new HexNode({
      id: `player-comp-${player.id}`, position: { x: compX, y: row2Y },
      wBase: barW, hBase: barH, apex: barApex, orientation: 'flat',
      style: {
        bgColor: 'rgba(11, 17, 32, 1.0)', bgOpacity: 1.0,
        innerHighlight: { enabled: true, color: '#3d6eff', sharpEdgeColor: '#3d6eff', spread: 8, intensity: 0.65, lineWidth: 1.4 },
        outerHighlight: { enabled: false }
      }
    });

    compNode.addTrait({
      name: 'comp-render',
      render(ctx) {
        const time = (global.COSMOS_STATE?.time || performance.now() * 0.001);
        const polyRender = global.PolyhedronRenderer;
        const s = scale;
        const startX = -121.0 * s, slotPitch = 22.0 * s, R = 9.0 * s, compSize = 7.5 * s;
        const bag = player.componentsBag || [];

        for (let i = 0; i < 12; i++) {
          const sx = startX + i * slotPitch, sy = 0, comp = (i < bag.length) ? bag[i] : null;
          const compColor = (typeof comp === 'object' && comp) ? comp.color : comp;
          let enchColor = null;
          if (typeof comp === 'object' && comp) {
            enchColor = (comp.burned || comp.enchantment === 'burn') ? 'red'
                      : (comp.phased || comp.enchantment === 'phase') ? 'blue'
                      : (comp.woven || comp.enchantment === 'weave') ? 'yellow'
                      : (comp.locked || comp.enchantment === 'lock') ? 'purple' : null;
          }
          if (enchColor) {
            const pal = COMP_SLOT_PAL[enchColor];
            drawSlotHex(ctx, sx, sy, R, pal.f, pal.i, 1.2 * s);
          } else {
            drawSlotHex(ctx, sx, sy, R, 'rgba(255, 255, 255, 0.03)', 'rgba(255, 255, 255, 0.12)', 1.0 * s);
          }
          if (compColor && polyRender?.drawComponent) {
            polyRender.drawComponent(ctx, sx, sy, compSize, compColor, time, false, false, 0.95, seeds.bagSeeds[i].phase, seeds.bagSeeds[i].tilt);
          }
        }
      }
    });
    compNode.inert = true;
    podNode.addChild(compNode);

    return podNode;
  };

  proto.layoutStatPairs = function(parentPod, defs, statHeight, statApex, statValWidth, textSize, posY, gap = 10) {
    const HexNode = global.HexNode;
    const meas = getMeasCtx();
    const clearance = 4, leftPad = 8;
    const pairMetrics = [];
    let totalWidth = 0;

    defs.forEach(def => {
      let labelW = 20;
      if (meas) {
        meas.font = `400 ${textSize}px ${fontSciFae}`;
        meas.textAlign = 'left'; meas.textBaseline = 'middle';
        const metrics = meas.measureText(def.label);
        const inkW = metrics.actualBoundingBoxRight;
        labelW = Math.ceil((inkW && inkW > 0) ? inkW : metrics.width);
      }
      const rightWBase = Math.round(statValWidth / 2) * 2;
      const rightHalfSpan = rightWBase * 0.5 + statApex;
      const leftWBase = Math.round((leftPad + labelW + clearance + rightWBase * 0.5) / 2) * 2;
      const leftHalfSpan = leftWBase * 0.5 + statApex;

      const textEndX = - (leftWBase * 0.5) + leftPad + labelW;
      const dx = textEndX + clearance + rightHalfSpan;
      const pairSpan = leftHalfSpan + dx + rightHalfSpan;

      pairMetrics.push({ def, leftWBase, rightWBase, dx, leftHalfSpan, rightHalfSpan, pairSpan });
      totalWidth += pairSpan;
    });

    const fullSpan = totalWidth + (defs.length - 1) * gap;
    let curX = - fullSpan * 0.5;

    pairMetrics.forEach(m => {
      // Label Node (Fortify Purple #953ffd)
      const typeNode = new HexNode({
        id: `stat-type-${m.def.key}`, wBase: m.leftWBase, hBase: statHeight, apex: statApex, orientation: 'flat',
        position: { x: Math.round(curX + m.leftHalfSpan), y: posY },
        style: {
          bgColor: 'rgba(15, 23, 42, 1.0)', bgOpacity: 1.0,
          innerHighlight: { enabled: true, color: '#953ffd', sharpEdgeColor: '#953ffd', spread: 8, intensity: 0.65, lineWidth: 1.2, steps: 3 },
          outerHighlight: { enabled: false }
        }
      });
      typeNode.addTrait({
        name: 'type-label',
        render(ctx, node) {
          ctx.save();
          ctx.font = `400 ${textSize}px ${fontSciFae}`;
          ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
          const textStartX = - (node.dimensions.wBase * 0.5) + leftPad;
          const statTextY = global.NativeStatPod?.config?.statTextY ?? 1;
          const tY = statTextY + 0.5;
          ctx.fillStyle = '#ffffff';
          ctx.fillText(m.def.label, textStartX, tY);
          ctx.restore();
        }
      });
      typeNode.inert = true;
      parentPod.addChild(typeNode);

      // Value Node (Phase Blue #3d6eff by default, or Standard Double Orange #ff9214 for active turn number)
      const valCol = m.def.isDoubleOrange ? '#ff9214' : '#3d6eff';
      const valNode = new HexNode({
        id: `stat-val-${m.def.key}`, wBase: m.rightWBase, hBase: statHeight, apex: statApex, orientation: 'flat',
        position: { x: Math.round(typeNode.position.x + m.dx), y: posY },
        style: {
          bgColor: '#0f172a', bgOpacity: 1.0,
          innerHighlight: { enabled: true, color: valCol, sharpEdgeColor: valCol, spread: 8, intensity: m.def.isDoubleOrange ? 0.80 : 0.65, lineWidth: 1.4, steps: 3 },
          outerHighlight: m.def.isDoubleOrange
            ? { enabled: true, color: '#ff9214', sharpEdgeColor: '#ff9214', blur: 8, intensity: 0.80, steps: 3 }
            : { enabled: false }
        }
      });
      valNode.addTrait({
        name: 'val-display',
        render(ctx) {
          ctx.save(); ctx.font = `400 ${textSize}px ${fontSciFae}`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const tY = (global.NativeStatPod?.config?.statTextY ?? 1) + 1.5;
          ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'; ctx.fillText(m.def.val, 0.5, tY + 0.5);
          ctx.fillStyle = '#ffffff'; ctx.fillText(m.def.val, 0, tY);
          ctx.restore();
        }
      });
      valNode.inert = true;
      parentPod.addChild(valNode);

      curX += m.pairSpan + gap;
    });
  };

  global.ROLL_CALL?.set?.('Stat_Canvas_1.1', global.StatCanvas);
})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Stat_Canvas', global.StatCanvas);
})(typeof window !== 'undefined' ? window : this);
