/**
 * @fileoverview Nyx_Nox_Nott/cells/Nyx_End_Match.js - Victory Pop-Up & Match Over Stat Canvas
 * @description Implements the Nyx, Nox, Nott end-of-match sequence:
 * - 12 H-Beat delayed Victory/Draw centered pop-up (48px Sci-Fae, 2 rows, winner component flanks).
 * - Left-Bar Return closes the pop-up to inspect the final board; Right-Bar "End Match" closes
 *   the pop-up (if open), marks the save as "Done ###", despawns the board, and opens the
 *   "Match Over" Nyx Stat Canvas.
 * - Sorted player Name Cards (winner first, rest by highest captures, tie-breaker player ID;
 *   right sub-pod shows "Align" for an alignment winner, capture count otherwise).
 * - Return & Confirm both expand Game Menu from center over the Stat Canvas, removing it unseen.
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

  function getPlayerLabel(player) {
    if (!player) return 'P1: Player';
    const id = player.id || 1;
    const raw = String(player.customName || '').trim().slice(0, 12);
    if (raw) return `P${id}: ${raw}`;
    if (typeof player.name === 'string' && /^P\d+:\s+/.test(player.name)) return player.name;
    return `P${id}: Player`;
  }

  class NyxEndMatchClass {
    constructor() {
      this._delayTimer = null;
      this.popupOpen = false;
      this.popupNode = null;
      this.popupData = null;

      this.isEndingMatch = false;
      this.statOpen = false;
      this.statFrame = null;
      this.statListTrait = null;
      this.statData = null;
      this._exitingStat = false;
    }

    isPopupOpen() {
      return !!(this.popupOpen || this.popupNode?.animating);
    }

    isStatOpen() {
      return !!(this.statOpen || this.statFrame?.animating);
    }

    isBusy() {
      return !!(this.isEndingMatch || this._exitingStat || this.popupNode?.animating || this.statFrame?.animating);
    }

    cancelScheduledPopup() {
      if (this._delayTimer !== null) {
        clearTimeout(this._delayTimer);
        this._delayTimer = null;
      }
    }

    resetAll() {
      this.cancelScheduledPopup();
      this.isEndingMatch = false;
      this._exitingStat = false;
      const eng = global.HexUIEngine;
      if (this.popupNode) {
        global.TweenOrchestrator?.cancel?.(`frame_trans_${this.popupNode.id}`);
        if (eng?.studioOverlay === this.popupNode) eng.setStudioOverlay(null);
        this.popupNode.visible = false;
        this.popupNode.children = [];
      }
      this.popupOpen = false;
      this.popupNode = null;
      this.popupData = null;

      if (this.statFrame) {
        global.TweenOrchestrator?.cancel?.(`frame_trans_${this.statFrame.id}`);
        const menu = global.NyxMenuAndHUD;
        if (menu?.containerNode) menu.containerNode.removeChild?.(this.statFrame);
        if (eng?.studioOverlay === this.statFrame) eng.setStudioOverlay(null);
        this.statFrame.visible = false;
        this.statFrame.children = [];
      }
      this.statOpen = false;
      this.statFrame = null;
      this.statListTrait = null;
      this.statData = null;
    }

    // ── 1. SCHEDULE & OPEN 12-HB VICTORY / DRAW POP-UP ────────────────────────
    scheduleVictoryPopup() {
      this.cancelScheduledPopup();
      const nyx = global.NyxState;
      if (!nyx || !nyx.matchStarted || !nyx.gameOver || this.isEndingMatch || this.statOpen) return;
      this._delayTimer = setTimeout(() => {
        this._delayTimer = null;
        const st = global.NyxState;
        if (!st || !st.matchStarted || !st.gameOver || this.isEndingMatch || this.statOpen) return;
        if (global.NyxMenuAndHUD?.active || global.RoomStatCanvas?.isOpen?.() || global.NyxPlayerList?.isOpen?.() || global.NyxRenderer?.isInFlipBook?.()) return;
        this.openVictoryPopup();
      }, VICTORY_POPUP_DELAY_MS);
    }

    openVictoryPopup() {
      const eng = global.HexUIEngine, HexNode = global.HexNode, nyx = global.NyxState;
      if (!eng || !HexNode || !nyx || !nyx.gameOver || this.isPopupOpen() || this.statOpen) return;

      const winner = nyx.winner || { reason: 'draw', playerId: null };
      const winPlayer = (winner.playerId != null) ? nyx.getPlayerById?.(winner.playerId) : null;
      const isDraw = !winPlayer || winner.reason === 'draw';
      const spellHex = (!isDraw && winPlayer?.color)
        ? (global.NyxTurnFX?.getSpellColor?.(winPlayer.color)?.hex || winPlayer.hex || '#10f000')
        : '#10f000';

      this.popupData = {
        isDraw,
        topText: isDraw ? 'Match' : getPlayerLabel(winPlayer),
        bottomText: isDraw ? 'Draw' : 'Wins',
        colorKey: isDraw ? null : (winPlayer?.color || 'blue'),
        borderHex: spellHex
      };

      const frame = new HexNode({
        id: 'nyx-victory-popup', position: { x: 0, y: 0 },
        wBase: 690, hBase: 200, apex: 60, orientation: 'flat', inert: true,
        style: makeStyle(spellHex, 'rgba(5, 10, 20, 0.96)', false, 0.96)
      });
      frame.isCustomSized = true;
      frame.contentAlpha = 0.0;

      const data = this.popupData;
      frame.addTrait({
        name: 'nyx-victory-popup-render',
        render(ctx) {
          const a = frame.contentAlpha ?? 1.0;
          if (a <= 0.005) return;
          ctx.save();
          ctx.globalAlpha *= a;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `400 48px ${FONT_FAMILY()}`;

          const topY = -36, btmY = 36;
          ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
          ctx.fillText(data.topText, 1, topY + 1, 540);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(data.topText, 0, topY, 540);

          ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
          ctx.fillText(data.bottomText, 1, btmY + 1);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(data.bottomText, 0, btmY);

          if (!data.isDraw && data.colorKey && global.PolyhedronRenderer) {
            const w = ctx.measureText(data.bottomText).width;
            const flankX = Math.max(82, Math.round(w * 0.5 + 42));
            const t = global.COSMOS_STATE?.time || 0;
            global.PolyhedronRenderer.drawComponent(ctx, -flankX, btmY - 2, 24, data.colorKey, t, false, false, a, 0.15, 0.25);
            global.PolyhedronRenderer.drawComponent(ctx,  flankX, btmY - 2, 24, data.colorKey, t, false, false, a, 0.65, 0.75);
          }
          ctx.restore();
        }
      });

      this.popupNode = frame;
      this.popupOpen = true;
      eng.setStudioOverlay?.(frame);
      frame.visible = true;
      if (global.TweenOrchestrator?.expandFrame) {
        global.TweenOrchestrator.expandFrame(frame, 'self');
      } else {
        frame.contentAlpha = 1.0;
      }
      global.AudioSynth?.playClick?.();
      global.NyxMenuAndHUD?.syncAll?.();
    }

    closeVictoryPopup(onDone = null, { silent = false } = {}) {
      if (!this.popupOpen && !this.popupNode?.visible) {
        if (typeof onDone === 'function') onDone();
        return;
      }
      if (this.popupNode?.animating) {
        global.TweenOrchestrator?.cancel?.(`frame_trans_${this.popupNode.id}`);
        this.popupNode.animating = false;
      }
      const node = this.popupNode;
      this.popupOpen = false;
      const finish = () => {
        if (node) {
          node.visible = false;
          node.children = [];
        }
        if (global.HexUIEngine?.studioOverlay === node) {
          global.HexUIEngine.setStudioOverlay(null);
        }
        if (this.popupNode === node) this.popupNode = null;
        global.NyxMenuAndHUD?.syncAll?.();
        if (typeof onDone === 'function') onDone();
      };
      if (!silent) global.AudioSynth?.playClick?.();
      if (node && node.visible && global.TweenOrchestrator?.collapseFrame) {
        global.TweenOrchestrator.collapseFrame(node, 'self', { onComplete: finish });
      } else {
        finish();
      }
    }

    // ── 2. END MATCH BUTTON -> CLOSE POP-UP -> SAVE "DONE" -> DESPAWN -> STATS
    triggerEndMatch() {
      const nyx = global.NyxState, menu = global.NyxMenuAndHUD;
      if (!nyx || !nyx.matchStarted || !nyx.gameOver || this.isEndingMatch || this.statOpen) return false;
      if (global.NyxRenderer?.isInFlipBook?.()) global.NyxRenderer.exitFlipBook(true);
      global.NyxPlayerList?.close?.({ immediate: true, silent: true, skipOnClose: true });
      this.cancelScheduledPopup();
      this.isEndingMatch = true;

      // Capture standings before clearing state
      const playersSnap = (nyx.players || []).map(p => ({ ...p }));
      const winnerSnap = nyx.winner ? JSON.parse(JSON.stringify(nyx.winner)) : null;
      const boardR = nyx.boardRadius || 6;

      // Save match as "Done ###" and clear selection + online room
      const mc = global.MemoryCardManager, net = global.NetworkP2PManager;
      menu?.saveActiveNyxMatch?.('Done');
      if (net && net.role !== 'offline') {
        if (net.role === 'host') net.closeRoomAndSave?.();
        else net.leaveRoom?.();
      }
      mc?.setActiveMatchId?.(null, 'nyx_nox_nott');
      mc?.setSelectedMatchId?.(null, 'nyx_nox_nott');
      if (menu) menu._armedMatchId = null;
      if (nyx.config) { nyx.config.pendingMatchName = ''; nyx.config.pendingRoomCode = ''; }

      global.NyxNPC?.cancelScheduledTurn?.();
      if (global.NyxRenderer) global.NyxRenderer.stagedPlacement = null;
      menu?.syncAll?.();

      const beginBoardDespawn = () => {
        const onDespawnDone = () => {
          this.isEndingMatch = false;
          global.NyxRenderer?.clearTransientFX?.();
          nyx.clearToMenu?.();
          nyx.resetRoster?.();
          this.openMatchOverStats({ players: playersSnap, winner: winnerSnap });
        };
        if (global.NyxBoardFX?.startMatchEndAnim) {
          global.NyxBoardFX.startMatchEndAnim(boardR, onDespawnDone, { useGSF: true });
        } else {
          onDespawnDone();
        }
      };

      if (this.isPopupOpen()) {
        this.closeVictoryPopup(beginBoardDespawn, { silent: false });
      } else {
        global.AudioSynth?.playConfirm?.();
        beginBoardDespawn();
      }
      return true;
    }

    // ── 3. NYX STAT CANVAS ("Match Over") ─────────────────────────────────────
    getSortedStandings(players = [], winner = null) {
      const winId = (winner && winner.reason !== 'draw' && winner.playerId != null) ? winner.playerId : null;
      return (players || []).slice().sort((a, b) => {
        const aWin = (winId !== null && a.id === winId) ? 1 : 0;
        const bWin = (winId !== null && b.id === winId) ? 1 : 0;
        if (aWin !== bWin) return bWin - aWin;
        const capDiff = (b.captures || 0) - (a.captures || 0);
        if (capDiff !== 0) return capDiff;
        return (a.id || 0) - (b.id || 0);
      });
    }

    openMatchOverStats({ players = [], winner = null } = {}) {
      const eng = global.HexUIEngine, HexNode = global.HexNode, HexTraits = global.HexTraits;
      if (!eng || !HexNode || !HexTraits) return;

      this.statData = { players: players.slice(), winner };
      const frame = new HexNode({
        id: 'nyx-stat-canvas-frame', position: { x: 0, y: 0 },
        wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: true,
        style: makeStyle('#10f000', 'rgba(5, 10, 20, 0.98)', false, 1.0)
      });
      frame.isCustomSized = true;
      frame.contentAlpha = 0.0;

      const listContainer = new HexNode({
        id: 'nyx-stat-list', position: { x: 0, y: 0 },
        wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: false,
        style: { bgOpacity: 0, innerHighlight: { enabled: false }, outerHighlight: { enabled: false } }
      });
      const dims = { headerW: 640, headerH: 72, headerApex: 22, headerSpacing: 20, podW: 870, podH: 154, podApex: 42, podSpacing: 12 };
      const listTrait = new HexTraits.ListTrait({ slotHeight: dims.podH, spacing: dims.podSpacing, capacity: 4, allowManualScroll: true });
      listTrait.scrollOffset = 0;
      listTrait.targetScrollOffset = 0;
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
      listContainer.addTrait({ name: 'nyx-stat-scroll', render: () => { listTrait.update?.(); } });

      // Header Pod: "Match Over"
      const header = new HexNode({
        id: 'nyx-stat-header', wBase: dims.headerW, hBase: dims.headerH, apex: dims.headerApex,
        orientation: 'flat', inert: true, style: makeStyle('#10f000')
      });
      header.addTrait({
        name: 'nyx-stat-hdr-txt',
        render(ctx) {
          ctx.save(); ctx.globalAlpha *= (frame.contentAlpha ?? 1.0);
          ctx.font = `400 42px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff'; ctx.fillText('Match Over', 0, 2); ctx.restore();
        }
      });
      listContainer.addChild(header);

      // Sorted Player Name Cards
      const sorted = this.getSortedStandings(players, winner);
      const isLineWin = winner?.reason === 'line' && winner?.playerId != null;
      sorted.forEach((p, idx) => {
        const rightText = (isLineWin && p.id === winner.playerId) ? 'Align' : String(p.captures || 0);
        listContainer.addChild(this._createStatPlayerCard(frame, p, idx, rightText, dims));
      });

      listTrait.layoutChildren();
      frame.addChild(listContainer);

      this.statFrame = frame;
      this.statListTrait = listTrait;
      this.statOpen = true;
      this._exitingStat = false;
      eng.setStudioOverlay?.(frame);
      frame.visible = true;
      if (global.TweenOrchestrator?.expandFrame) {
        global.TweenOrchestrator.expandFrame(frame, 'self');
      } else {
        frame.contentAlpha = 1.0;
      }
      global.AudioSynth?.playClick?.();
      global.NyxMenuAndHUD?.syncAll?.();
    }

    _createStatPlayerCard(parentFrame, player, idx, rightText, dims) {
      const HexNode = global.HexNode;
      const spellHex = global.NyxTurnFX?.getSpellColor?.(player.color)?.hex || player.hex || '#3d6eff';
      const pod = new HexNode({
        id: `nyx-stat-card-${idx}`, wBase: dims.podW, hBase: dims.podH, apex: dims.podApex,
        orientation: 'flat', inert: true, style: makeStyle('#10f000', 'rgba(7, 12, 24, 0.93)', false)
      });

      const nameW = 530, tagW = 230, gap = 54, total = nameW + gap + tagW;
      const leftX = -total * 0.5 + nameW * 0.5, rightX = total * 0.5 - tagW * 0.5;
      const label = getPlayerLabel(player);

      const leftPod = new HexNode({
        id: `nyx-stat-lsub-${idx}`, position: { x: leftX, y: 0 }, wBase: nameW, hBase: 72, apex: 20,
        orientation: 'flat', inert: true, style: makeStyle(spellHex, 'rgba(15, 23, 42, 1.0)')
      });
      leftPod.addTrait({
        name: `nyx-stat-ltxt-${idx}`,
        render(ctx) {
          const a = parentFrame.contentAlpha ?? 1.0;
          ctx.save(); ctx.globalAlpha *= a;
          ctx.font = `400 32px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff'; ctx.fillText(label, 0, 2, 300);
          if (player.color && global.PolyhedronRenderer) {
            const t = global.COSMOS_STATE?.time || 0;
            global.PolyhedronRenderer.drawComponent(ctx, -185, 0, 24, player.color, t, false, false, a, 0.15, 0.25);
            global.PolyhedronRenderer.drawComponent(ctx,  185, 0, 24, player.color, t, false, false, a, 0.65, 0.75);
          }
          ctx.restore();
        }
      });

      const rightPod = new HexNode({
        id: `nyx-stat-rsub-${idx}`, position: { x: rightX, y: 0 }, wBase: tagW, hBase: 72, apex: 20,
        orientation: 'flat', inert: true, style: makeStyle('#3d6eff', 'rgba(15, 23, 42, 1.0)')
      });
      rightPod.addTrait({
        name: `nyx-stat-rtxt-${idx}`,
        render(ctx) {
          ctx.save(); ctx.globalAlpha *= (parentFrame.contentAlpha ?? 1.0);
          ctx.font = `400 32px ${FONT_FAMILY()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff'; ctx.fillText(rightText, 0, 2); ctx.restore();
        }
      });

      pod.addChild(leftPod);
      pod.addChild(rightPod);
      return pod;
    }

    handleStatArrow(dir) {
      if (!this.statOpen || !this.statListTrait) return;
      if (dir === 'up') this.statListTrait.scrollBy(166, false);
      else if (dir === 'down') this.statListTrait.scrollBy(-166, false);
    }

    // ── 4. EXIT STAT CANVAS -> EXPAND GAME MENU FROM CENTER OVER IT ───────────
    exitStatToGameMenu() {
      if (!this.statOpen || this._exitingStat || this.statFrame?.animating) return;
      this._exitingStat = true;
      const oldStatFrame = this.statFrame;
      this.statOpen = false;
      this.statFrame = null;
      this.statListTrait = null;
      this.statData = null;

      const menu = global.NyxMenuAndHUD, nyx = global.NyxState, mc = global.MemoryCardManager;
      if (menu) menu._armedMatchId = null;
      mc?.setActiveMatchId?.(null, 'nyx_nox_nott');
      mc?.setSelectedMatchId?.(null, 'nyx_nox_nott');
      if (nyx?.config) { nyx.config.pendingMatchName = ''; nyx.config.pendingRoomCode = ''; }
      nyx?.clearToMenu?.();
      nyx?.resetRoster?.();

      const rootFrame = menu?.openSetupMenu?.({ initialContentAlpha: 0.0 });
      if (rootFrame && oldStatFrame && menu?.containerNode && global.TweenOrchestrator?.expandFrame) {
        oldStatFrame.visible = true;
        oldStatFrame.scale = 1.0;
        oldStatFrame.position.x = 0;
        oldStatFrame.position.y = 0;
        oldStatFrame.contentAlpha = 1.0;
        oldStatFrame.inert = true;
        // Place Stat Canvas behind the expanding Game Menu rootFrame so it despawns unseen
        menu.containerNode.children.unshift(oldStatFrame);
        oldStatFrame.parent = menu.containerNode;
        global.TweenOrchestrator.expandFrame(rootFrame, 'self', {
          onComplete: () => {
            oldStatFrame.visible = false;
            oldStatFrame.children = [];
            menu.containerNode?.removeChild?.(oldStatFrame);
            this._exitingStat = false;
            menu.syncAll?.();
          }
        });
        global.AudioSynth?.playClick?.();
      } else {
        if (oldStatFrame) { oldStatFrame.visible = false; oldStatFrame.children = []; }
        if (rootFrame) rootFrame.contentAlpha = 1.0;
        this._exitingStat = false;
        menu?.syncAll?.();
      }
    }
  }

  const instance = new NyxEndMatchClass();
  global.NyxEndMatchClass = NyxEndMatchClass;
  global.NyxEndMatch = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Nyx_End_Match', instance);
})(typeof window !== 'undefined' ? window : this);
