/**
 * @fileoverview cells/net_save/Room_Stat_Canvas.js - Multiplayer Room Stat Canvas (Lifecycle & Actions)
 * @description Core class, open/close lifecycle, pre-match lobby vs saved-match re-entry modes,
 * room lock on Host Confirm, Enter Match action, and coordinated Left/Right sidebar sync.
 */

(function(global) {
  'use strict';

  const fontSciFae = '"Sci-Fae", "SciFaePseudoScript10", sans-serif';

  class RoomStatCanvasClass {
    constructor() {
      this.engine = null;
      this.containerNode = null;
      this.listTrait = null;
      this.active = false;
      this.mode = 'lobby'; // 'lobby' | 'saved_reentry'
      this.savedMatch = null;
      this._originId = 'btn-nav-menu';
      this._prevScroll = 0;
      this._prevTarget = 0;
      this._selectedIdx = 0;
      this._pickedUp = false;
      this._editMode = 'color'; // 'color' | 'shape' | 'level'
      this._textPopup = null;
    }

    init(engine) {
      this.engine = engine;
      const HexNode = global.HexNode;
      if (!HexNode) return false;

      this.containerNode = new HexNode({
        id: 'room-stat-canvas-frame',
        wBase: 960, hBase: 800, apex: 220, orientation: 'flat', clipContent: true,
        style: {
          bgColor: 'rgba(5, 10, 20, 0.96)', bgOpacity: 0.96,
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
    isTextPopupOpen() { return !!this._textPopup; }

    isSavedReentryMode() {
      const net = global.NetworkP2PManager;
      return this.mode === 'saved_reentry' || !!net?._isMatchActive?.();
    }

    canEnterMatch() {
      if (!this.isSavedReentryMode()) return false;
      const net = global.NetworkP2PManager;
      if (!net || net.role === 'offline') return true;
      if (net.role === 'host') return true;
      return !!net.isHostOnline?.();
    }

    getActiveGameId() {
      const net = global.NetworkP2PManager;
      return net?.roomGameId || net?.getActiveGameId?.() || global.HubGameLoader?.activeGameId || 'sigilverse';
    }

    _toast(msg) {
      if (global.GameState?.showToast) global.GameState.showToast(msg);
      else if (msg) console.log('[RoomStatCanvas]', msg);
    }

    _refreshHostSidebars() {
      const gid = this.getActiveGameId();
      if (gid === 'sigilverse') {
        global.UIDeckSync?.syncMaterialsTrayWithGameState?.();
        global.BoardRenderer?.render?.();
      } else {
        global.NetworkP2PManager?.getActiveGameAdapter?.(gid)?.refreshUI?.();
      }
    }

    open(options = {}) {
      const eng = this.engine || global.HexUIEngine;
      if (!this.containerNode && eng) this.init(eng);
      if (!this.containerNode) return;
      const net = global.NetworkP2PManager;
      const nextMode = options.mode || (net?._isMatchActive?.() ? 'saved_reentry' : 'lobby');
      if (options.savedMatch !== undefined) this.savedMatch = options.savedMatch;
      this._returnToRootOnBack = !!options.returnToRoot;

      if (this.active) {
        this.mode = nextMode;
        this.refreshIfOpen();
        return;
      }
      if (this.isAnimating()) return;

      const gsc = global.GameSettingsCanvas;
      if (gsc?.isOpen?.()) {
        gsc.active = false;
        gsc._joiningRoom = false;
        if (gsc.containerNode) gsc.containerNode.visible = false;
        if (Array.isArray(gsc.history) && gsc.history.length > 1) {
          for (let i = 1; i < gsc.history.length; i++) {
            const f = gsc.history[i]?.frame;
            if (f && f.parent === gsc.containerNode) gsc.containerNode.removeChild(f);
          }
          gsc.history = [gsc.history[0]];
        }
      }
      if (global.NyxMenuAndHUD?.isOpen?.()) global.NyxMenuAndHUD.closeSetupMenu({ keepSync: true });
      if (global.PolyerisMenuAndHUD?.isOpen?.()) global.PolyerisMenuAndHUD.closeSetupMenu({ keepSync: true });

      this.mode = nextMode;
      this._selectedIdx = 0;
      this._pickedUp = false;
      this._editMode = 'color';
      this._ensureSelVisible = true;
      if (this.mode === 'lobby' && net?.role === 'host' && net.roomLocked && !net._isMatchActive?.()) {
        net.setRoomLocked?.(false);
      }

      this.active = true;
      this._originId = options.origin || 'btn-nav-menu';
      this._prevScroll = 0;
      this._prevTarget = 0;
      if (this.engine?.setStudioOverlay) this.engine.setStudioOverlay(this.containerNode);
      this.containerNode.visible = true;
      this.buildScene();

      if (!options.skipAnim && global.TweenOrchestrator?.expandFrame) {
        global.TweenOrchestrator.expandFrame(this.containerNode, this._originId);
      } else {
        this.containerNode.scale = 1.0;
        this.containerNode.alpha = 1.0;
        this.containerNode.contentAlpha = 1.0;
      }
      if (!options.silent) global.AudioSynth?.playClick?.();
      this._refreshHostSidebars();
    }

    close(options = {}) {
      if ((!this.active && !this.containerNode?.visible) || this.isAnimating()) return;
      const returnToMenu = options.returnToMenu !== false;
      const gid = this.getActiveGameId();
      this.active = false;
      this._pickedUp = false;
      this._closeRoomTextPopupSilent?.();
      this._prevScroll = 0;
      this._prevTarget = 0;

      const finish = () => {
        if (this.containerNode) {
          this.containerNode.visible = false;
          this.containerNode.children = [];
          this.containerNode.invalidateCache?.();
        }
        if (this.engine?.studioOverlay === this.containerNode) {
          this.engine.setStudioOverlay(null);
        }
        if (returnToMenu) {
          const openOpts = { silent: true };
          if (options.returnToPage) openOpts.initialColumn = options.returnToPage;
          if (gid === 'nyx_nox_nott' && global.NyxMenuAndHUD) {
            global.NyxMenuAndHUD.openSetupMenu(openOpts);
          } else if (gid === 'polyeris' && global.PolyerisMenuAndHUD) {
            global.PolyerisMenuAndHUD.openSetupMenu(openOpts);
          } else if (global.GameSettingsCanvas) {
            global.GameSettingsCanvas.openSetupMenu('btn-nav-undo', openOpts);
          }
        }
        this._refreshHostSidebars();
        if (typeof options.onDone === 'function') options.onDone();
      };

      if (!options.silent) global.AudioSynth?.playClick?.();
      if (!options.immediate && global.TweenOrchestrator?.collapseFrame && this.containerNode?.visible) {
        global.TweenOrchestrator.collapseFrame(this.containerNode, this._originId || 'btn-nav-undo', { onComplete: finish });
      } else {
        finish();
      }
    }

    refreshIfOpen() {
      if (!this.active) return;
      if (this.listTrait) {
        this._prevScroll = this.listTrait.scrollOffset || 0;
        this._prevTarget = this.listTrait.targetScrollOffset || 0;
      }
      this.buildScene();
      this._refreshHostSidebars();
    }

    getSeatList() {
      const net = global.NetworkP2PManager;
      const hasLiveRoom = !!(net && (net.role === 'host' || (net.role === 'guest' && (net.isConnected?.() || net._isMatchActive?.()))));
      const live = hasLiveRoom ? net.getRoomSeats?.() : null;
      if (Array.isArray(live) && live.length > 0) return live;
      const savedSeats = this.savedMatch?.rosterMeta?.roomSeats;
      if (Array.isArray(savedSeats) && savedSeats.length > 0) return savedSeats;
      const gid = this.getActiveGameId();
      const localPrefs = !this.isSavedReentryMode() ? (net?._collectLocalSeatPrefs?.(gid) || []) : [];
      const cnt = this.isSavedReentryMode()
        ? (this.savedMatch?.playerCount || 1)
        : Math.max(1, localPrefs.length);
      const out = Array.from({ length: cnt }, (_, i) => {
        const pref = localPrefs[i] || {};
        const defCol = (gid !== 'sigilverse') ? (pref.colorKey || net?._pickFreeRoomColor?.(gid, i)) : undefined;
        const defSh = (gid === 'polyeris' && !pref.shapeKey) ? net?._pickFreeRoomShape?.(null, null, i) : null;
        return {
          seatIndex: i, zoneIndex: i, active: true, playerNum: i + 1, name: `Player ${i + 1}`,
          customName: pref.customName || '',
          colorKey: defCol,
          shapeKey: pref.shapeKey || defSh?.shapeKey,
          orientation: pref.orientation || defSh?.orientation,
          isNpc: !!pref.isNpc, npcLevel: pref.npcLevel || 0,
          deviceName: 'Local', ownerPeerId: net?.myPeerId || 'local', isHost: true, guestNum: 0
        };
      });
      if (!this.isSavedReentryMode()) {
        while (out.length < 6) {
          const i = out.length;
          out.push({
            seatIndex: i, zoneIndex: i, active: false, playerNum: null,
            name: gid === 'polyeris' ? `Zone ${i + 1}` : `Player ${i + 1}`,
            deviceName: 'Empty', ownerPeerId: null, isHost: false, guestNum: 0
          });
        }
      }
      return out;
    }

    getActiveSeatCount() {
      return this.getSeatList().filter(s => s && s.active !== false).length;
    }

    isOverPlayerLimit() {
      return !this.isSavedReentryMode() && this.getActiveSeatCount() > 6;
    }

    hasValidationErrors() {
      if (this.isSavedReentryMode()) return false;
      const gid = this.getActiveGameId();
      const cnt = this.getActiveSeatCount();
      const minP = (gid === 'sigilverse') ? 1 : 2;
      if (cnt > 6 || cnt < minP) return true;
      const net = global.NetworkP2PManager;
      return !!(net?.hasDuplicateRoomColors?.(gid) || net?.hasDuplicateRoomShapes?.(gid));
    }

    syncSidebars(deck) {
      if (this._syncSidebarsImpl) return this._syncSidebarsImpl(deck);
    }

    onReturnPressed() {
      if (this._textPopup) {
        this.cancelRoomTextPopup?.();
        return;
      }
      if (this._pickedUp) {
        this._pickedUp = false;
        this.refreshIfOpen();
        return;
      }
      const wasReentry = this.isSavedReentryMode();
      global.NetworkP2PManager?.cancelAutoEnterOnConnect?.();
      if (wasReentry) {
        const backPage = this._returnToRootOnBack ? null : 'Lobby';
        this._returnToRootOnBack = false;
        this.close({ returnToMenu: true, returnToPage: backPage });
        return;
      }
      const net = global.NetworkP2PManager;
      const gid = this.getActiveGameId();
      if (net) {
        if (net.role === 'host') net.closeRoomAndSave?.();
        else if (net.role === 'guest' || net.searchingCode) net.leaveRoom?.();
      }
      if (gid === 'sigilverse' && global.GameSettingsCanvas && !global.GameSettingsCanvas.selectedSavedMatchId) {
        global.GameSettingsCanvas.config.lobbyMode = 'Local';
      }
      this.savedMatch = null;
      this.mode = 'lobby';
      this.close({ returnToMenu: true, returnToPage: 'Lobby' });
    }

    onLeavePressed() {
      const net = global.NetworkP2PManager;
      const gid = this.getActiveGameId();
      this._returnToRootOnBack = false;
      if (net) {
        net.cancelAutoEnterOnConnect?.();
        if (net.role === 'host') net.closeRoomAndSave?.();
        else net.leaveRoom?.();
      }
      if (gid === 'sigilverse' && global.GameSettingsCanvas && !global.GameSettingsCanvas.selectedSavedMatchId) {
        global.GameSettingsCanvas.config.lobbyMode = 'Local';
      }
      this.savedMatch = null;
      this.mode = 'lobby';
      this.close({ returnToMenu: true, returnToPage: 'Lobby' });
    }

    _resolveExistingHostMatchName(gid) {
      const net = global.NetworkP2PManager;
      const mc = global.MemoryCardManager;
      if (gid === 'polyeris') {
        const pm = global.PolyerisMenuAndHUD, st = global.PolyerisState;
        const armed = pm?._armedMatchId ? mc?.getSaveById?.(pm._armedMatchId, 'polyeris') : null;
        return String(armed?.matchName || armed?.name || net?.matchName || st?.config?.pendingMatchName || '').trim();
      }
      if (gid === 'nyx_nox_nott') {
        const nm = global.NyxMenuAndHUD, nyx = global.NyxState;
        const armed = nm?._armedMatchId ? mc?.getSaveById?.(nm._armedMatchId, 'nyx_nox_nott') : null;
        return String(armed?.matchName || armed?.name || net?.matchName || nyx?.config?.pendingMatchName || '').trim();
      }
      const gsc = global.GameSettingsCanvas;
      const armedDraft = gsc?.getArmedDraft?.();
      const armedSave = gsc?.getArmedSavedMatch?.();
      return String(armedDraft?.matchName || armedSave?.matchName || net?.matchName || gsc?.config?.pendingMatchName || '').trim();
    }

    _finalizeHostRoomConfirm(gid, resolvedName) {
      const net = global.NetworkP2PManager;
      const mc = global.MemoryCardManager;
      if (!net || net.role !== 'host') return;
      const activeCnt = this.getActiveSeatCount();
      const cleanName = String(resolvedName || '').trim().slice(0, 24) || `Room ${net.roomCode || 'LIVE'}`;

      this._syncOrderedSeatsToHostGame?.(gid);
      net.matchName = cleanName;
      const rosterMeta = net.getRosterMetadata?.() || null;
      let saveOpts = { role: 'Host', roomCode: net.roomCode, matchName: cleanName, playerCount: activeCnt, rosterMeta };

      if (gid === 'polyeris') {
        const pm = global.PolyerisMenuAndHUD, st = global.PolyerisState;
        if (st?.config) {
          st.config.pendingMatchName = cleanName;
          st.config.pendingRoomCode = net.roomCode || '';
        }
        const curPreset = st?.getActivePreset?.();
        const armed = pm?._armedMatchId ? mc?.getSaveById?.(pm._armedMatchId, 'polyeris') : null;
        const draftId = (armed?.matchType === 'Draft') ? armed.id : null;
        Object.assign(saveOpts, {
          draftId,
          presetName: curPreset?.name || 'Max Rules',
          presetId: curPreset?.id || st?.activePresetId || null,
          settings: st?.settings || null,
          roster: st?.roster || null
        });
      } else if (gid === 'nyx_nox_nott') {
        const nm = global.NyxMenuAndHUD, nyx = global.NyxState;
        if (nyx?.config) {
          nyx.config.pendingMatchName = cleanName;
          nyx.config.pendingRoomCode = net.roomCode || '';
        }
        const curPreset = nyx?.getActivePreset?.();
        const armed = nm?._armedMatchId ? mc?.getSaveById?.(nm._armedMatchId, 'nyx_nox_nott') : null;
        const draftId = (armed?.matchType === 'Draft') ? armed.id : null;
        Object.assign(saveOpts, {
          draftId,
          presetName: curPreset?.name || 'Classic',
          presetId: curPreset?.id || nyx?.activePresetId || null,
          settings: nyx ? {
            diagonals: nyx.diagonals, visualAids: nyx.visualAids,
            captureTarget: nyx.captureTarget, winLength: nyx.winLength,
            openingRadius: nyx.openingRadius, boardRadius: nyx.boardRadius
          } : null,
          roster: nyx?.roster || null
        });
      } else {
        const gsc = global.GameSettingsCanvas;
        if (gsc?.config) {
          gsc.config.lobbyMode = 'Online';
          gsc.config.pendingMatchName = cleanName;
          gsc.config.pendingRoomCode = net.roomCode || '';
        }
        const wp = gsc?.getActiveWorkingPreset?.();
        const draftId = gsc?.armedDraftId || null;
        Object.assign(saveOpts, {
          draftId,
          presetName: wp?.name || 'Meditate',
          presetSnapshot: wp || null,
          matchConfig: wp?.match ? Object.assign({}, wp.match, { presetName: wp.name }) : null
        });
      }

      const saved = mc?.savePreMatchOnlineRoom?.(gid, saveOpts) || null;
      if (saved) {
        if (gid === 'polyeris' && global.PolyerisMenuAndHUD) {
          global.PolyerisMenuAndHUD._armedMatchId = saved.id;
        } else if (gid === 'nyx_nox_nott' && global.NyxMenuAndHUD) {
          global.NyxMenuAndHUD._armedMatchId = saved.id;
        } else if (gid === 'sigilverse' && global.GameSettingsCanvas) {
          global.GameSettingsCanvas.clearArmedDraft?.();
          global.GameSettingsCanvas.selectedSavedMatchId = saved.id;
        }
      }

      net.setRoomLocked?.(true, {
        gameId: gid,
        matchId: saved?.id || null,
        matchName: cleanName,
        playerCount: activeCnt,
        presetName: saveOpts.presetName,
        presetId: saveOpts.presetId || null,
        settings: saveOpts.settings || null,
        roster: saveOpts.roster || null,
        matchConfig: saveOpts.matchConfig || null,
        rosterMeta
      });
      this._toast(`🔒 Saved & Locked "${cleanName}" (Room ${net.roomCode})`);
      this.close({ returnToMenu: true, returnToPage: 'Lobby' });
    }

    onConfirmPressed() {
      if (this._textPopup) {
        this.confirmRoomTextPopup?.();
        return;
      }
      if (this.isSavedReentryMode()) {
        if (!this.canEnterMatch()) {
          global.AudioSynth?.playCancel?.();
          this._toast('⏳ Waiting for Host to come online...');
          return;
        }
        this.close({ returnToMenu: true, returnToPage: 'Lobby' });
        return;
      }
      const net = global.NetworkP2PManager;
      if (net?.role !== 'host') return;
      const gid = this.getActiveGameId();
      const activeCnt = this.getActiveSeatCount();
      if (activeCnt > 6) {
        global.AudioSynth?.playCancel?.();
        this._toast('⚠️ Max 6 players! Remove players to confirm.');
        return;
      }
      if (gid !== 'sigilverse' && activeCnt < 2) {
        global.AudioSynth?.playCancel?.();
        this._toast('⚠️ At least 2 players required.');
        return;
      }
      if (net.hasDuplicateRoomColors?.(gid)) {
        global.AudioSynth?.playCancel?.();
        this._toast('⚠️ Duplicate player colors!');
        return;
      }
      if (net.hasDuplicateRoomShapes?.(gid)) {
        global.AudioSynth?.playCancel?.();
        this._toast('⚠️ Duplicate player shapes!');
        return;
      }

      const existingName = this._resolveExistingHostMatchName(gid);
      if (existingName) {
        this._finalizeHostRoomConfirm(gid, existingName);
        return;
      }
      if (typeof this.openMatchNamePopup === 'function') {
        this.openMatchNamePopup('', (entered) => {
          this._finalizeHostRoomConfirm(gid, entered);
        });
      } else {
        this._finalizeHostRoomConfirm(gid, `Room ${net.roomCode || 'LIVE'}`);
      }
    }
  }

  RoomStatCanvasClass._gfx = { fontSciFae };

  const instance = new RoomStatCanvasClass();
  global.RoomStatCanvasClass = RoomStatCanvasClass;
  global.RoomStatCanvas = instance;
  global.ROLL_CALL?.set?.('Room_Stat_Canvas_1.0', instance);
})(typeof window !== 'undefined' ? window : this);
