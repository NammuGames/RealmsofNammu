/**
 * @fileoverview Polyeris/cells/Polyeris_End_Match.js - Victory Pop-Up, Match Over & Offer Draw
 * @description Implements the Nyx-mirrored Polyeris end-of-match sequence and Pause Offer Draw:
 * - 12 H-Beat delayed Victory/Draw centered pop-up (48px Sci-Fae, 2 rows, winner King CheTo flanks).
 * - Left-Bar Return closes the pop-up to inspect the final board; Right-Bar "End Match" saves "Done",
 *   despawns the board, and opens "Match Over" (survivors colored, eliminated grey, total pts earned).
 * - Pause Menu "Offer Draw" / "Accept Draw" / "Cancel Draw" mirroring Pass Host / Receive Host.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const H1_SEC = global.H_TIMING?.BEAT_SEC ?? (Math.pow(12, 8) / 1420405751.768);
  const VICTORY_POPUP_DELAY_MS = Math.round(12 * H1_SEC * 1000);
  const FONT_FAMILY = () => global.ACTIVE_FONT_FAMILY || '"Sci-Fae", "SciFaePseudoScript10", "Orbitron", sans-serif';

  function makeStyle(col = '#10f000', bg = 'rgba(7, 12, 24, 0.93)', isDouble = false, bgOp = 1.0) {
    return {
      bgColor: bg, bgOpacity: bgOp,
      innerHighlight: { enabled: true, color: col, sharpEdgeColor: col, spread: 8, intensity: 0.80, steps: 3 },
      outerHighlight: { enabled: !!isDouble, color: col, sharpEdgeColor: col, blur: 8, intensity: 0.82, steps: 3 }
    };
  }

  const WINNER_POPUP_DEFAULTS = { emblemSize: 48, emblemSpacing: 246, emblemYOffset: -2 };

  function getOrdinal(player, turnOrder) {
    const idx = Array.isArray(turnOrder) ? turnOrder.indexOf(player?.slotIdx) : -1;
    return idx >= 0 ? (idx + 1) : ((player?.slotIdx ?? 0) + 1);
  }

  function getPlayerLabel(player, turnOrder) {
    if (!player) return 'P1: Player';
    const num = getOrdinal(player, turnOrder);
    const raw = String(player.customName || '').trim().slice(0, 12);
    if (raw) return `P${num}: ${raw}`;
    if (typeof player.name === 'string' && /^P\d+:\s+/.test(player.name)) return player.name;
    return `P${num}: Player`;
  }

  function drawKingFlanks(ctx, player, xOffset, yPos, radius, alpha, tombstoned = false) {
    const cr = global.ChetoRenderer;
    if (!cr || !player) return;
    const ov = { activeBaseShape: player.shapeKey || 'triangle', baseOrientation: player.orientation || 'pointy', chetoColor: player.colorKey || 'shift', tombstoned: !!tombstoned, bardMode: false };
    ctx.save(); ctx.globalAlpha *= alpha;
    cr.renderCheto(ctx, -xOffset, yPos, radius, 'king', ov);
    cr.renderCheto(ctx,  xOffset, yPos, radius, 'king', ov);
    ctx.restore();
  }

  class PolyerisEndMatchClass {
    constructor() {
      this._delayTimer = null;
      this.popupOpen = false; this.popupNode = null; this.popupData = null;
      this._isPreviewPopup = false; this._prevOverlayBeforePreview = null;
      this._winnerPopupConfig = null;
      this.isEndingMatch = false; this._exitingStat = false;
      this.statOpen = false; this.statFrame = null; this.statListTrait = null; this.statData = null;
    }

    isPopupOpen() { return !!(this.popupOpen || this.popupNode?.animating); }
    isStatOpen() { return !!(this.statOpen || this.statFrame?.animating); }
    isBusy() { return !!(this.isEndingMatch || this._exitingStat || this.popupNode?.animating || this.statFrame?.animating); }

    cancelScheduledPopup() {
      if (this._delayTimer !== null) { clearTimeout(this._delayTimer); this._delayTimer = null; }
    }

    resetAll() {
      this.cancelScheduledPopup();
      this.isEndingMatch = false; this._exitingStat = false;
      const eng = global.HexUIEngine;
      if (this.popupNode) {
        global.TweenOrchestrator?.cancel?.(`frame_trans_${this.popupNode.id}`);
        if (eng?.studioOverlay === this.popupNode) eng.setStudioOverlay(null);
        this.popupNode.visible = false; this.popupNode.children = [];
      }
      this.popupOpen = false; this.popupNode = null; this.popupData = null;
      this._isPreviewPopup = false; this._prevOverlayBeforePreview = null;
      global.PolyerisPromoTuningLab?.syncWinnerButtonState?.();
      if (this.statFrame) {
        global.TweenOrchestrator?.cancel?.(`frame_trans_${this.statFrame.id}`);
        global.PolyerisMenuAndHUD?.containerNode?.removeChild?.(this.statFrame);
        if (eng?.studioOverlay === this.statFrame) eng.setStudioOverlay(null);
        this.statFrame.visible = false; this.statFrame.children = [];
      }
      this.statOpen = false; this.statFrame = null; this.statListTrait = null; this.statData = null;
    }

    // ── 1. OFFER DRAW / ACCEPT DRAW (PAUSE MENU, LOCAL & ONLINE) ─────────────
    _getAliveHumanSlots(st) {
      return (st?.players || []).filter(p => p && !p.eliminated && !p.isNpc).map(p => p.slotIdx);
    }

    _getMyAliveHumanSlots(st, net) {
      const alive = this._getAliveHumanSlots(st);
      if (!alive.length) return [];
      if (net?.isConnected?.() && Array.isArray(net.seatOwners) && net.seatOwners.length > 0) {
        const order = st.turnOrder || [];
        return alive.filter(slot => { const ti = order.indexOf(slot); return ti >= 0 && net.seatOwners[ti] === net.myPeerId; });
      }
      if (alive.length <= 1) return alive;
      const curSlot = st.getCurrentSlot?.();
      return alive.includes(curSlot) ? [curSlot] : [alive[0]];
    }

    getDrawButtonState() {
      const st = global.PolyerisState, net = global.NetworkP2PManager;
      const disabled = { mode: 'disabled', title: 'Offer Draw', color: '#953ffd', isDouble: false, ghost: true };
      if (!st || !st.gameStarted || st.gameOver) return disabled;
      const aliveHumans = this._getAliveHumanSlots(st), mySlots = this._getMyAliveHumanSlots(st, net);
      if (!aliveHumans.length || !mySlots.length) return disabled;
      const offer = st.drawOffer;
      if (!offer) return { mode: 'offer', title: 'Offer Draw', color: '#3d6eff', isDouble: false, ghost: false };
      if (offer.soloConfirm && aliveHumans.length === 1) return { mode: 'accept', title: 'Accept Draw', color: '#10f000', isDouble: true, ghost: false };
      const acc = new Set(offer.acceptedSlots || []);
      if (mySlots.every(s => acc.has(s))) return { mode: 'cancel', title: 'Cancel Draw', color: '#ff9214', isDouble: true, ghost: false };
      return { mode: 'accept', title: 'Accept Draw', color: '#10f000', isDouble: true, ghost: false };
    }

    handlePauseDrawClick() {
      const st = global.PolyerisState, net = global.NetworkP2PManager, menu = global.PolyerisMenuAndHUD;
      const btn = this.getDrawButtonState();
      if (btn.mode === 'disabled' || !st) return false;
      const aliveHumans = this._getAliveHumanSlots(st), mySlots = this._getMyAliveHumanSlots(st, net);

      if (btn.mode === 'cancel') {
        st.drawOffer = null;
        if (net?.isConnected?.()) net._publishRoom?.({ type: 'POLYERIS_DRAW_STATE', drawOffer: null }, '*');
        global.AudioSynth?.playCancel?.(); menu?.buildScene?.(); menu?.syncAll?.();
        return true;
      }
      if (btn.mode === 'offer' && aliveHumans.length === 1 && !net?.isConnected?.()) {
        st.drawOffer = { proposerSlot: mySlots[0], acceptedSlots: [], soloConfirm: true };
        global.AudioSynth?.playClick?.(); menu?.buildScene?.(); menu?.syncAll?.();
        return true;
      }

      const acc = new Set(st.drawOffer?.acceptedSlots || []);
      mySlots.forEach(s => acc.add(s));
      st.drawOffer = { proposerSlot: st.drawOffer?.proposerSlot ?? mySlots[0], acceptedSlots: Array.from(acc), soloConfirm: false };

      if (aliveHumans.every(s => acc.has(s))) { this._finalizeAgreedDraw(false); return true; }
      if (net?.isConnected?.()) net._publishRoom?.({ type: 'POLYERIS_DRAW_STATE', drawOffer: st.drawOffer, fromPeerId: net.myPeerId }, '*');
      global.AudioSynth?.playClick?.(); menu?.buildScene?.(); menu?.syncAll?.();
      return true;
    }

    handleRemoteDrawMessage(msg) {
      const st = global.PolyerisState, menu = global.PolyerisMenuAndHUD;
      if (!st || !st.gameStarted || st.gameOver) return;
      if (msg.type === 'POLYERIS_DRAW_ACCEPTED') { this._finalizeAgreedDraw(true); return; }
      if (msg.type === 'POLYERIS_DRAW_STATE') {
        st.drawOffer = msg.drawOffer ? JSON.parse(JSON.stringify(msg.drawOffer)) : null;
        global.GameState?.showToast?.(st.drawOffer ? '🤝 Draw offered! Open Pause → Accept Draw.' : 'Draw offer cancelled.');
        if (menu?.active) { menu.buildScene?.(); menu.syncAll?.(); }
      }
    }

    _finalizeAgreedDraw(fromRemote = false) {
      const st = global.PolyerisState, menu = global.PolyerisMenuAndHUD, net = global.NetworkP2PManager;
      if (!st || st.gameOver) return;
      st.drawOffer = null; st.gameOver = true; st.winnerSlot = null; st.endReason = 'draw';
      global.PolyerisNPC?.cancel?.(); global.PolyerisRenderer?.clearSelection?.();
      if (menu?.active) menu.closeSetupMenu();
      menu?.saveActivePolyerisMatch?.();
      if (!fromRemote && net?.isConnected?.()) {
        net._publishRoom?.({ type: 'POLYERIS_DRAW_ACCEPTED', gameId: 'polyeris' }, '*');
        net.syncFullState?.('DRAW_ACCEPTED');
      }
      global.AudioSynth?.playGameOver?.(); menu?.syncAll?.();
      this.scheduleVictoryPopup();
    }

    // ── 2. SCHEDULE & OPEN 12-HB VICTORY / DRAW POP-UP ───────────────────────
    scheduleVictoryPopup() {
      this.cancelScheduledPopup();
      const st = global.PolyerisState;
      if (!st || !st.gameStarted || !st.gameOver || this.isEndingMatch || this.statOpen) return;
      this._delayTimer = setTimeout(() => {
        this._delayTimer = null;
        const cur = global.PolyerisState;
        if (!cur || !cur.gameStarted || !cur.gameOver || this.isEndingMatch || this.statOpen) return;
        if (global.PolyerisMenuAndHUD?.active || global.RoomStatCanvas?.isOpen?.() || global.PolyerisPlayerList?.isOpen?.()) return;
        this.openVictoryPopup();
      }, VICTORY_POPUP_DELAY_MS);
    }

    getWinnerPopupConfig() {
      if (!this._winnerPopupConfig) {
        this._winnerPopupConfig = Object.assign({}, WINNER_POPUP_DEFAULTS, global.COSMOS_STATE?.winnerPopupConfig || {});
        if (global.COSMOS_STATE) global.COSMOS_STATE.winnerPopupConfig = this._winnerPopupConfig;
      }
      return this._winnerPopupConfig;
    }

    setWinnerPopupConfig(updates = {}) {
      const cfg = this.getWinnerPopupConfig();
      Object.assign(cfg, updates);
      if (global.COSMOS_STATE) global.COSMOS_STATE.winnerPopupConfig = cfg;
    }

    togglePreviewVictoryPopup() {
      if (this.isPopupOpen()) { this.closeVictoryPopup(null, { silent: false }); return false; }
      return !!this.openVictoryPopup({ preview: true });
    }

    openVictoryPopup(opts = {}) {
      const eng = global.HexUIEngine, HexNode = global.HexNode, st = global.PolyerisState, isPreview = !!opts.preview;
      if (!eng || !HexNode || this.isPopupOpen() || (!isPreview && (!st || !st.gameOver || this.statOpen))) return false;
      const isDraw = !isPreview && (st.endReason === 'draw' || st.winnerSlot === null || st.winnerSlot === undefined);
      let winPlayer = !isDraw ? st?.getPlayer?.(st.winnerSlot) : null;
      if (isPreview && !winPlayer) {
        const rs = st?.players?.find?.(p => p && !p.eliminated) || st?.roster?.find?.(s => s?.active);
        winPlayer = rs ? Object.assign({}, rs) : { slotIdx: 0, name: 'Player 1', colorKey: 'shift', shapeKey: 'triangle', orientation: 'pointy' };
      }
      const borderHex = (!isDraw && winPlayer && st?.getColorHex) ? st.getColorHex(winPlayer.colorKey) : '#10f000';
      this.popupData = {
        isDraw: isDraw || !winPlayer, borderHex,
        topText: (!isDraw && winPlayer) ? getPlayerLabel(winPlayer, st?.turnOrder) : 'Match',
        bottomText: (!isDraw && winPlayer) ? 'Wins' : 'Draw',
        winPlayer: (!isDraw && winPlayer) ? Object.assign({}, winPlayer) : null
      };
      const frame = new HexNode({
        id: 'polyeris-victory-popup', position: { x: 0, y: 0 }, wBase: 690, hBase: 200, apex: 60,
        orientation: 'flat', inert: true, style: makeStyle(borderHex, 'rgba(5, 10, 20, 0.96)', false, 0.96)
      });
      frame.isCustomSized = true; frame.contentAlpha = 0.0;
      const data = this.popupData, self = this;
      frame.addTrait({
        name: 'polyeris-victory-popup-render',
        render(ctx) {
          const a = frame.contentAlpha ?? 1.0;
          if (a <= 0.005) return;
          ctx.save(); ctx.globalAlpha *= a;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `400 48px ${FONT_FAMILY()}`;
          const topY = -36, btmY = 36;
          ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'; ctx.fillText(data.topText, 1, topY + 1, 540);
          ctx.fillStyle = '#ffffff'; ctx.fillText(data.topText, 0, topY, 540);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'; ctx.fillText(data.bottomText, 1, btmY + 1);
          ctx.fillStyle = '#ffffff'; ctx.fillText(data.bottomText, 0, btmY);
          if (!data.isDraw && data.winPlayer) {
            const cfg = self.getWinnerPopupConfig();
            const sz = Math.max(8, Number(cfg.emblemSize ?? WINNER_POPUP_DEFAULTS.emblemSize) || 48);
            const flankX = Math.max(0, (Number(cfg.emblemSpacing ?? WINNER_POPUP_DEFAULTS.emblemSpacing) || 0) * 0.5);
            const yOff = Number(cfg.emblemYOffset ?? WINNER_POPUP_DEFAULTS.emblemYOffset) || 0;
            drawKingFlanks(ctx, data.winPlayer, flankX, btmY + yOff, sz, a, false);
          }
          ctx.restore();
        }
      });
      this._isPreviewPopup = isPreview;
      this._prevOverlayBeforePreview = isPreview ? (eng.studioOverlay || null) : null;
      this.popupNode = frame; this.popupOpen = true;
      eng.setStudioOverlay?.(frame); frame.visible = true;
      if (global.TweenOrchestrator?.expandFrame) global.TweenOrchestrator.expandFrame(frame, 'self');
      else frame.contentAlpha = 1.0;
      global.AudioSynth?.playClick?.(); global.PolyerisMenuAndHUD?.syncAll?.();
      global.PolyerisPromoTuningLab?.syncWinnerButtonState?.();
      return true;
    }

    closeVictoryPopup(onDone = null, { silent = false } = {}) {
      if (!this.popupOpen && !this.popupNode?.visible) { if (typeof onDone === 'function') onDone(); return; }
      if (this.popupNode?.animating) { global.TweenOrchestrator?.cancel?.(`frame_trans_${this.popupNode.id}`); this.popupNode.animating = false; }
      const node = this.popupNode, restoreOverlay = this._isPreviewPopup ? this._prevOverlayBeforePreview : null;
      this.popupOpen = false; this._isPreviewPopup = false; this._prevOverlayBeforePreview = null;
      const finish = () => {
        if (node) { node.visible = false; node.children = []; }
        if (global.HexUIEngine?.studioOverlay === node) global.HexUIEngine.setStudioOverlay(restoreOverlay || null);
        if (this.popupNode === node) this.popupNode = null;
        global.PolyerisMenuAndHUD?.syncAll?.(); global.PolyerisPromoTuningLab?.syncWinnerButtonState?.();
        if (typeof onDone === 'function') onDone();
      };
      if (!silent) global.AudioSynth?.playClick?.();
      if (node && node.visible && global.TweenOrchestrator?.collapseFrame) global.TweenOrchestrator.collapseFrame(node, 'self', { onComplete: finish });
      else finish();
    }

    // ── 3. END MATCH -> SAVE "DONE" -> DESPAWN -> MATCH OVER STATS ───────────
    triggerEndMatch() {
      const st = global.PolyerisState, menu = global.PolyerisMenuAndHUD, ren = global.PolyerisRenderer;
      if (!st || !st.gameStarted || !st.gameOver || this.isEndingMatch || this.statOpen) return false;
      global.PolyerisPlayerList?.close?.({ immediate: true, silent: true, skipOnClose: true });
      this.cancelScheduledPopup();
      if (ren?.isInFlipBook?.()) ren.exitFlipBook(true);
      this.isEndingMatch = true;

      const playersSnap = (st.players || []).map(p => Object.assign({}, p));
      const turnOrderSnap = (st.turnOrder || []).slice();
      const winnerSlot = st.winnerSlot ?? null, endReason = st.endReason || 'last_standing';

      const mc = global.MemoryCardManager, net = global.NetworkP2PManager;
      menu?.saveActivePolyerisMatch?.('Done');
      if (net && net.role !== 'offline') {
        if (net.role === 'host') net.closeRoomAndSave?.({ skipSave: true });
        else net.leaveRoom?.();
      }
      mc?.setActiveMatchId?.(null, 'polyeris'); mc?.setSelectedMatchId?.(null, 'polyeris');
      if (menu) menu._armedMatchId = null;
      if (st.config) { st.config.pendingMatchName = ''; st.config.pendingRoomCode = ''; }
      global.PolyerisNPC?.cancel?.(); ren?.clearSelection?.(); menu?.syncAll?.();

      const beginDespawn = () => {
        const onDespawnDone = () => {
          this.isEndingMatch = false;
          global.PolyerisMatchLogLab?.archiveCurrentMatch?.(st);
          global.PolyerisTurnFX?.resetAll?.();
          st.clearToMenu?.(); st.resetRoster?.();
          this.openMatchOverStats({ players: playersSnap, turnOrder: turnOrderSnap, winnerSlot, endReason });
        };
        if (ren?.startMatchEndAnim) ren.startMatchEndAnim(onDespawnDone, { useGSF: true });
        else onDespawnDone();
      };

      if (this.isPopupOpen()) this.closeVictoryPopup(beginDespawn, { silent: false });
      else { global.AudioSynth?.playConfirm?.(); beginDespawn(); }
      return true;
    }

    // ── 4. MATCH OVER STAT CANVAS (ELIMINATION ORDER & TOTAL POINTS EARNED) ──
    getSortedStandings(players = [], turnOrder = [], winnerSlot = null) {
      return (players || []).slice().sort((a, b) => {
        const aAlive = !a.eliminated ? 1 : 0, bAlive = !b.eliminated ? 1 : 0;
        if (aAlive !== bAlive) return bAlive - aAlive;
        if (aAlive) {
          const aWin = (winnerSlot !== null && a.slotIdx === winnerSlot) ? 1 : 0;
          const bWin = (winnerSlot !== null && b.slotIdx === winnerSlot) ? 1 : 0;
          if (aWin !== bWin) return bWin - aWin;
        } else {
          const elimDiff = (b.eliminationOrder || 0) - (a.eliminationOrder || 0);
          if (elimDiff !== 0) return elimDiff;
        }
        const ptsDiff = (b.totalPointsEarned ?? b.points ?? 0) - (a.totalPointsEarned ?? a.points ?? 0);
        return ptsDiff !== 0 ? ptsDiff : (getOrdinal(a, turnOrder) - getOrdinal(b, turnOrder));
      });
    }

    openMatchOverStats({ players = [], turnOrder = [], winnerSlot = null, endReason = 'last_standing' } = {}) {
      const eng = global.HexUIEngine, HexNode = global.HexNode, HexTraits = global.HexTraits;
      if (!eng || !HexNode || !HexTraits) return;

      this.statData = { players: players.slice(), turnOrder: turnOrder.slice(), winnerSlot, endReason };
      const frame = new HexNode({
        id: 'polyeris-stat-canvas-frame', position: { x: 0, y: 0 },
        wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: true,
        style: makeStyle('#10f000', 'rgba(5, 10, 20, 0.98)', false, 1.0)
      });
      frame.isCustomSized = true; frame.contentAlpha = 0.0;

      const listContainer = new HexNode({
        id: 'polyeris-stat-list', position: { x: 0, y: 0 },
        wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: false,
        style: { bgOpacity: 0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
      });
      const dims = { headerW: 640, headerH: 72, headerApex: 22, headerSpacing: 20, podW: 870, podH: 154, podApex: 42, podSpacing: 12 };
      const listTrait = new HexTraits.ListTrait({ slotHeight: dims.podH, spacing: dims.podSpacing, capacity: 4, allowManualScroll: true });
      listTrait.scrollOffset = 0; listTrait.targetScrollOffset = 0;
      listTrait.layoutChildren = function() {
        if (!this.node || !this.node.children.length) return;
        this.clampScroll?.();
        let curY = -400 + 40 + this.scrollOffset;
        for (let i = 0; i < this.node.children.length; i++) {
          const it = this.node.children[i], h = it.dimensions?.hBase || dims.podH;
          it.position.x = 0; it.position.y = curY + h * 0.5;
          curY += h + (i === 0 ? dims.headerSpacing : dims.podSpacing);
        }
        this.node._dirtyGeometry = true;
      };
      listTrait.getMaxScroll = function() {
        if (!this.node) return 0;
        let total = 0;
        for (let i = 0; i < this.node.children.length; i++) {
          total += (this.node.children[i].dimensions?.hBase || dims.podH) + (i === 0 ? dims.headerSpacing : dims.podSpacing);
        }
        return Math.max(0, total - dims.podSpacing - 800 + 80);
      };
      listTrait.handleWheel = function(dy) { this.scrollBy(-dy * 0.6, false); };
      listContainer.addTrait(listTrait);
      listContainer.addTrait({ name: 'polyeris-stat-scroll', render: () => { listTrait.update?.(); } });

      const header = new HexNode({
        id: 'polyeris-stat-header', wBase: dims.headerW, hBase: dims.headerH, apex: dims.headerApex,
        orientation: 'flat', inert: true, style: makeStyle('#10f000')
      });
      header.addTrait({
        name: 'polyeris-stat-hdr-txt',
        render(ctx) {
          ctx.save(); ctx.globalAlpha *= (frame.contentAlpha ?? 1.0);
          ctx.font = `400 42px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff'; ctx.fillText('Match Over', 0, 2); ctx.restore();
        }
      });
      listContainer.addChild(header);

      const sorted = this.getSortedStandings(players, turnOrder, winnerSlot);
      sorted.forEach((p, idx) => listContainer.addChild(this._createStatPlayerCard(frame, p, idx, turnOrder, dims)));

      listTrait.layoutChildren();
      frame.addChild(listContainer);
      this.statFrame = frame; this.statListTrait = listTrait; this.statOpen = true; this._exitingStat = false;
      eng.setStudioOverlay?.(frame); frame.visible = true;
      if (global.TweenOrchestrator?.expandFrame) global.TweenOrchestrator.expandFrame(frame, 'self');
      else frame.contentAlpha = 1.0;
      global.AudioSynth?.playClick?.(); global.PolyerisMenuAndHUD?.syncAll?.();
    }

    _createStatPlayerCard(parentFrame, player, idx, turnOrder, dims) {
      const HexNode = global.HexNode, st = global.PolyerisState;
      const isElim = !!player.eliminated;
      const pHex = st?.getColorHex ? st.getColorHex(player.colorKey) : '#38bdf8';
      const cardCol = isElim ? '#64748b' : pHex;
      const cardBg = 'rgba(7, 12, 24, 0.93)', subBg = 'rgba(15, 23, 42, 1.0)';
      const pod = new HexNode({ id: `polyeris-stat-card-${idx}`, wBase: dims.podW, hBase: dims.podH, apex: dims.podApex, orientation: 'flat', inert: true, style: makeStyle(cardCol, cardBg, !isElim) });
      const nameW = 530, tagW = 230, gap = 54, total = nameW + gap + tagW;
      const leftX = -total * 0.5 + nameW * 0.5, rightX = total * 0.5 - tagW * 0.5;
      const label = getPlayerLabel(player, turnOrder), totalPtsText = String(player.totalPointsEarned ?? player.points ?? 0);
      const leftPod = new HexNode({ id: `polyeris-stat-lsub-${idx}`, position: { x: leftX, y: 0 }, wBase: nameW, hBase: 72, apex: 20, orientation: 'flat', inert: true, style: makeStyle(cardCol, subBg) });
      leftPod.addTrait({
        name: `polyeris-stat-ltxt-${idx}`,
        render(ctx) {
          const a = (parentFrame.contentAlpha ?? 1.0) * (isElim ? 0.72 : 1.0);
          ctx.save(); ctx.globalAlpha *= a;
          ctx.font = `400 32px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff'; ctx.fillText(label, 0, 2, 300);
          drawKingFlanks(ctx, player, 185, 0, 20, a, isElim);
          ctx.restore();
        }
      });

      const rightPod = new HexNode({
        id: `polyeris-stat-rsub-${idx}`, position: { x: rightX, y: 0 }, wBase: tagW, hBase: 72, apex: 20,
        orientation: 'flat', inert: true, style: makeStyle(cardCol, subBg)
      });
      rightPod.addTrait({
        name: `polyeris-stat-rtxt-${idx}`,
        render(ctx) {
          ctx.save(); ctx.globalAlpha *= (parentFrame.contentAlpha ?? 1.0) * (isElim ? 0.72 : 1.0);
          ctx.font = `400 32px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff'; ctx.fillText(totalPtsText, 0, 2); ctx.restore();
        }
      });

      pod.addChild(leftPod); pod.addChild(rightPod);
      return pod;
    }

    handleStatArrow(dir) {
      if (!this.statOpen || !this.statListTrait) return;
      if (dir === 'up') this.statListTrait.scrollBy(166, false);
      else if (dir === 'down') this.statListTrait.scrollBy(-166, false);
    }

    exitStatToGameMenu() {
      if (!this.statOpen || this._exitingStat || this.statFrame?.animating) return;
      this._exitingStat = true;
      const oldStatFrame = this.statFrame;
      this.statOpen = false; this.statFrame = null; this.statListTrait = null; this.statData = null;

      const menu = global.PolyerisMenuAndHUD, st = global.PolyerisState, mc = global.MemoryCardManager;
      if (menu) menu._armedMatchId = null;
      mc?.setActiveMatchId?.(null, 'polyeris'); mc?.setSelectedMatchId?.(null, 'polyeris');
      if (st?.config) { st.config.pendingMatchName = ''; st.config.pendingRoomCode = ''; }
      st?.clearToMenu?.(); st?.resetRoster?.();

      const rootFrame = menu?.openSetupMenu?.({ initialContentAlpha: 0.0 });
      if (rootFrame && oldStatFrame && menu?.containerNode && global.TweenOrchestrator?.expandFrame) {
        oldStatFrame.visible = true; oldStatFrame.scale = 1.0; oldStatFrame.position.x = 0; oldStatFrame.position.y = 0;
        menu.containerNode.children.unshift(oldStatFrame);
        rootFrame.contentAlpha = 0.0;
        global.TweenOrchestrator.expandFrame(rootFrame, 'self', {
          onComplete: () => {
            oldStatFrame.visible = false; oldStatFrame.children = [];
            menu.containerNode?.removeChild?.(oldStatFrame);
            this._exitingStat = false; menu?.syncAll?.();
          }
        });
      } else {
        if (oldStatFrame) { oldStatFrame.visible = false; oldStatFrame.children = []; }
        if (rootFrame) rootFrame.contentAlpha = 1.0;
        this._exitingStat = false; menu?.syncAll?.();
      }
      global.AudioSynth?.playClick?.();
    }
  }

  const instance = new PolyerisEndMatchClass();
  global.PolyerisEndMatchClass = PolyerisEndMatchClass;
  global.PolyerisEndMatch = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_End_Match', instance);
})(typeof window !== 'undefined' ? window : this);
