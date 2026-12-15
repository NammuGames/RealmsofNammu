/**
 * @fileoverview cells/net_save/Network_P2P_Roster.js - Match Start Hooks, Room Lock, Seat Reclaim & Host-Drop Protocol
 * @description Consolidated P2P roster & match-sync hooks cell (merged Network_P2P_Manager_1.3 + 1.4):
 *   1. Puzzle board turn-lock hooks, synchronized online Match-Start init broadcast/replay, turn-end sync & menu refresh
 *   2. Pre-match room lock, locked-roster HELLO validation & persistent seat reclaim, saved-roster hydration,
 *      Host-drop recovery, deferred Enter Match sync, and NetworkP2PManager singleton export.
 */

(function(global) {
  'use strict';

  const proto = global.NetworkP2PManagerClass?.prototype;
  if (!proto) {
    console.error('[Network_P2P_Roster] Load Network_P2P_Core.js first.');
    return;
  }

  // ── PUZZLE BOARD LOCK & TURN-END SYNC HOOKS ───────────────────────────────
  proto.hookPuzzleNetwork = function() {
    if (this._puzzleHooked) return;
    this._puzzleHooked = true;
    const self = this;

    const guardTurn = (fn) => function(...args) {
      if (!self._applyingRemote && (global.POVManager?.isSpectatingOrMismatched?.() || (self.isConnected() && !self.isLocalPlayersTurn()))) {
        global.AudioSynth?.playCancel?.();
        global.GameState?.showToast?.('👀 Spectating — board locked until your turn');
        return false;
      }
      return fn.apply(this, args);
    };

    const g = global.GameState;
    if (g) {
      ['moveDirection', 'rotatePiece', 'placeActiveMaterial', 'confirmPlacementAndExit'].forEach((m) => {
        if (typeof g[m] !== 'function') return;
        const orig = g[m];
        g[m] = guardTurn(function(...args) {
          const res = orig.apply(this, args);
          if (!self._applyingRemote && self.isConnected() && !self.turnOnlySync) {
            if (m === 'moveDirection') self._emit('ACTION', { op: 'MOVE', dir: args[0] });
            else if (m === 'rotatePiece') self._emit('ACTION', { op: 'ROTATE', dir: args[0] });
            else if (m === 'placeActiveMaterial') { self._emit('ACTION', { op: 'PLACE' }); self.syncFullState('PLACE'); }
            else if (m === 'confirmPlacementAndExit') { self._emit('ACTION', { op: 'CONFIRM' }); self.syncFullState('CONFIRM'); }
            self.broadcastCursorThrottled();
          }
          return res;
        });
      });
    }

    if (global.InputController?.handleBoardClick) {
      const origClick = global.InputController.handleBoardClick;
      global.InputController.handleBoardClick = guardTurn(function(sx, sy) {
        const res = origClick.call(this, sx, sy);
        if (!self._applyingRemote && self.isConnected() && !self.turnOnlySync) {
          self._emit('ACTION', { op: 'CLICK', sx, sy });
          self.broadcastCursorThrottled();
        }
        return res;
      });
    }

    if (global.SpellManager?.castSpell) {
      global.SpellManager.castSpell = guardTurn(global.SpellManager.castSpell);
    }

    if (global.UndoManager?.undoLastAction) {
      const origUndo = global.UndoManager.undoLastAction;
      global.UndoManager.undoLastAction = guardTurn(function(...args) {
        const res = origUndo.apply(this, args);
        if (!self._applyingRemote && self.isConnected() && res !== false && !self.turnOnlySync) {
          self._emit('ACTION', { op: 'UNDO' });
          self.syncFullState('UNDO');
        }
        return res;
      });
    }

    if (global.TurnManager?.endTurn) {
      const origEnd = global.TurnManager.endTurn;
      global.TurnManager.endTurn = guardTurn(function(...args) {
        const res = origEnd.apply(this, args);
        if (!self._applyingRemote && self.isConnected() && res !== false && !self.turnOnlySync) {
          self._emit('ACTION', { op: 'END_TURN' });
        }
        return res;
      });
    }

    if (global.TurnManager?.completeRoundAdvancement) {
      const origComplete = global.TurnManager.completeRoundAdvancement;
      global.TurnManager.completeRoundAdvancement = function(...args) {
        const prevIdx = global.GameState?.activePlayerIndex || 0;
        if (self.isSeatLocal(prevIdx)) self.lastLocalActivePlayerIndex = prevIdx;
        const res = origComplete.apply(this, args);
        const curIdx = global.GameState?.activePlayerIndex || 0;
        if (self.isSeatLocal(curIdx)) self.lastLocalActivePlayerIndex = curIdx;
        self._updateDrawerUI();
        return res;
      };
    }

    if (global.MatchOrchestrator?.initMatch) {
      const origInit = global.MatchOrchestrator.initMatch;
      global.MatchOrchestrator.initMatch = function(state, config, options = {}) {
        if (self.role === 'host' && !options?.fromRemote) {
          self._assignDefaultSeats(config?.playerCount || 1);
        }
        return origInit.call(this, state, config, options);
      };
    }
  };

  /** Broadcasts pre-determined Turn 0/1 match setup so all peers animate menu shrink + spawns together. */
  proto.broadcastMatchStartInit = function(initData = {}) {
    if (this.role !== 'host' || this._applyingRemote || !this.isConnected()) return;
    this.matchStarted = true;
    this.roomLocked = true;
    const gid = initData.gameId || this.roomGameId || this.getActiveGameId();
    this.roomGameId = gid;
    const ad = this.getActiveGameAdapter(gid);
    const mc = global.MemoryCardManager;
    const curId = mc?.getActiveMatchId?.(gid);
    const matchId = curId || `match_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    mc?.setActiveMatchId?.(matchId, gid);
    const syncId = `${this.myPeerId}:${++this._syncSeq}`;
    const payload = {
      type: 'MATCH_START_INIT', sender: this.myPeerId, syncId, matchId, gameId: gid, roomCode: this.roomCode,
      matchName: this.matchName || ad.stateObj?.()?.matchName || '',
      hostPeerId: this.hostPeerId || this.myPeerId,
      seatOwners: this.seatOwners?.length ? this.seatOwners.slice() : undefined,
      roomSeats: this.roomSeats?.length ? this.roomSeats : undefined,
      peers: Array.from(this.peerMeta.entries()),
      ...initData
    };
    if (this._pendingSync) { clearInterval(this._pendingSync.timer); this._pendingSync = null; }
    this._publishRoom?.(payload, '*');
    if (this.connections.size > 0) {
      let retries = 0;
      const timer = setInterval(() => {
        if (!this._pendingSync || this._pendingSync.syncId !== syncId || !this.isConnected() || ++retries > 5) {
          clearInterval(timer);
          if (this._pendingSync?.syncId === syncId) this._pendingSync = null;
          return;
        }
        this._publishRoom?.(payload, '*');
      }, 2400);
      this._pendingSync = { syncId, msg: payload, timer };
    }
  };

  proto._applyRemoteMatchStartInit = async function(msg) {
    this.matchStarted = true;
    this.roomLocked = true;
    this._awaitingEnterMatch = false;
    this.pendingMatchStartSnap = null;
    this.cancelAutoEnterOnConnect?.();
    const gid = this.normalizeGameId ? this.normalizeGameId(msg.gameId || this.roomGameId || 'sigilverse') : (msg.gameId || this.roomGameId || 'sigilverse');
    this.roomGameId = gid;
    if (msg.hostPeerId) this.hostPeerId = msg.hostPeerId;
    if (typeof msg.matchName === 'string' && msg.matchName) this.matchName = msg.matchName;
    if (Array.isArray(msg.seatOwners) && msg.seatOwners.length > 0) this.seatOwners = msg.seatOwners.slice();
    if (Array.isArray(msg.roomSeats) && msg.roomSeats.length > 0) this.roomSeats = msg.roomSeats;
    if (Array.isArray(msg.peers)) this.peerMeta = new Map(msg.peers);
    if (global.HubGameLoader?.activeGameId !== gid) await global.HubGameLoader?.launchGame?.(gid);
    const mc = global.MemoryCardManager;
    const existingByCode = (msg.roomCode || this.roomCode)
      ? mc?.findSaveByRoomCode?.(msg.roomCode || this.roomCode, gid)
      : null;
    const targetMatchId = existingByCode?.id || msg.matchId || null;
    if (mc && targetMatchId) {
      mc.setActiveMatchId?.(targetMatchId, gid);
      mc.setSelectedMatchId?.(targetMatchId, gid);
    }
    const ad = this.getActiveGameAdapter(gid);
    const menu = ad.menu?.();
    const startAnimated = () => {
      this._applyingRemote = true;
      try {
        if (gid === 'sigilverse') {
          if (global.GameState && this.matchName) global.GameState.matchName = this.matchName;
          global.MatchOrchestrator?.initMatch?.(global.GameState, msg.config, { preRolled: msg, fromRemote: true });
          const saved = mc?.saveActivePuzzleMatch?.(targetMatchId);
          if (global.GameSettingsCanvas && (saved?.id || targetMatchId)) {
            global.GameSettingsCanvas.clearArmedDraft?.();
            global.GameSettingsCanvas.selectedSavedMatchId = saved?.id || targetMatchId;
          }
        } else if (menu?._applyRemoteMatchStartInit) {
          menu._applyRemoteMatchStartInit(Object.assign({}, msg, { resolvedSaveId: targetMatchId }));
        }
        this._updateDrawerUI();
      } finally { this._applyingRemote = false; }
    };
    if (global.RoomStatCanvas?.isOpen?.()) {
      global.RoomStatCanvas.close({ returnToMenu: false, immediate: false, silent: true, onDone: startAnimated });
    } else if (menu?.isOpen?.()) {
      if (gid === 'sigilverse') menu.close(startAnimated);
      else { menu.closeSetupMenu?.(); startAnimated(); }
    } else {
      startAnimated();
    }
  };

  /** Invoked when a turn completes (Phase E in Puzzle, or end-of-turn in Nyx/Polyeris). */
  proto.onTurnAdvancementComplete = function() {
    const ad = this.getActiveGameAdapter();
    const curIdx = ad.getActivePlayerIndex();
    if (this.isSeatLocal(curIdx)) this.lastLocalActivePlayerIndex = curIdx;
    if (!this._applyingRemote && this.isConnected()) {
      this.syncFullState('TURN_END');
    }
    this._updateDrawerUI();
  };

  // ── GAME MENU / PAUSE CANVAS LIVE REFRESH ─────────────────────────────────
  proto._updateDrawerUI = function() {
    const gsc = global.GameSettingsCanvas;
    const topTitle = gsc?.history?.length ? gsc.history[gsc.history.length - 1]?.title : '';
    if (gsc?.active && (gsc.mode === 'pause' || !topTitle || topTitle === 'Root' || topTitle === 'Lobby' || topTitle === 'Host' || topTitle === 'Join')) {
      gsc.rebuildTopFrame?.();
    }
    const nm = global.NyxMenuAndHUD;
    if (nm?.active) { nm.buildScene?.(); nm.syncAll?.(); }
    const pm = global.PolyerisMenuAndHUD;
    if (pm?.active) { pm.buildScene?.(); pm.syncAll?.(); }
  };

  // ── ONLINE PRESENCE & SAVED ROSTER METADATA ───────────────────────────────
  proto.getOnlinePeerIds = function() {
    if (this.role === 'host') {
      const ids = new Set([this.myPeerId]);
      this.connections.forEach((_, pid) => ids.add(pid));
      return Array.from(ids);
    }
    return Array.from(this.onlinePeerIds);
  };

  proto.getRosterMetadata = function() {
    const seats = this.getRoomSeats?.() || [];
    return {
      hostPeerId: this.hostPeerId || (this.role === 'host' ? this.myPeerId : null),
      seatOwners: Array.isArray(this.seatOwners) ? this.seatOwners.slice() : [],
      roomSeats: seats.map(s => ({ ...s })),
      peers: Array.from(this.peerMeta.entries())
    };
  };

  proto._syncLockedRoomSeats = function() {
    const owners = Array.isArray(this.seatOwners) ? this.seatOwners : [];
    const existing = Array.isArray(this.roomSeats) ? this.roomSeats : [];
    const existingActive = existing.filter(s => s && s.active !== false);
    const out = [];
    for (let i = 0; i < owners.length; i++) {
      const ownerId = owners[i];
      const prev = existingActive[i] || existing[i] || {};
      const meta = ownerId ? this.peerMeta.get(ownerId) : null;
      const isHostSeat = !!(ownerId && ownerId === this.hostPeerId);
      const guestNum = isHostSeat ? 0 : (prev.guestNum || meta?.guestNum || this.getGuestNumberForPeer?.(ownerId) || 1);
      out.push({
        seatIndex: i,
        zoneIndex: prev.zoneIndex ?? i,
        active: true,
        playerNum: i + 1,
        name: prev.name || `Player ${i + 1}`,
        customName: String(prev.customName || '').trim().slice(0, 12),
        deviceName: meta?.name || prev.deviceName || (isHostSeat ? 'Host' : `Guest ${guestNum}`),
        ownerPeerId: ownerId || null,
        isHost: isHostSeat,
        guestNum,
        colorKey: prev.colorKey,
        shapeKey: prev.shapeKey,
        orientation: prev.orientation,
        isNpc: !!prev.isNpc,
        npcLevel: prev.npcLevel || 0
      });
    }
    this.roomSeats = out;
    return out;
  };

  proto.hydrateSavedRoster = function(meta = {}) {
    if (meta.hostPeerId) this.hostPeerId = meta.hostPeerId;
    if (Array.isArray(meta.peers)) this.peerMeta = new Map(meta.peers);
    if (Array.isArray(meta.seatOwners)) this.seatOwners = meta.seatOwners.slice();
    if (Array.isArray(meta.roomSeats) && meta.roomSeats.length > 0) {
      let pNum = 1;
      this.roomSeats = meta.roomSeats.map((s, idx) => {
        const isAct = s.active !== false;
        const ownerId = isAct ? (s.ownerPeerId ?? this.seatOwners[pNum - 1] ?? null) : null;
        const isHostSeat = !!(isAct && (s.isHost || (ownerId && ownerId === this.hostPeerId)));
        const peerInfo = ownerId ? this.peerMeta.get(ownerId) : null;
        const guestNum = (!isAct || isHostSeat) ? 0 : (s.guestNum || peerInfo?.guestNum || 1);
        return {
          seatIndex: s.seatIndex ?? idx,
          zoneIndex: s.zoneIndex ?? idx,
          active: isAct,
          playerNum: isAct ? (s.playerNum ?? pNum++) : null,
          name: s.name || `Player ${idx + 1}`,
          customName: String(s.customName || '').trim().slice(0, 12),
          deviceName: s.deviceName || (isAct ? (isHostSeat ? 'Host' : `Guest ${guestNum}`) : 'Empty'),
          ownerPeerId: ownerId,
          isHost: isHostSeat,
          guestNum,
          colorKey: s.colorKey,
          shapeKey: s.shapeKey,
          orientation: s.orientation,
          isNpc: !!s.isNpc,
          npcLevel: s.npcLevel || 0
        };
      });
      if (this.seatOwners.length === 0) {
        this.seatOwners = this.roomSeats.filter(s => s.active !== false).map(s => s.ownerPeerId || null);
      }
    } else if (this.seatOwners.length > 0) {
      this._syncLockedRoomSeats();
    }
    if (typeof meta.matchStarted === 'boolean') this.matchStarted = meta.matchStarted;
    return this.roomSeats;
  };

  // ── PRE-MATCH ROOM LOCK PROTOCOL ──────────────────────────────────────────
  proto.setRoomLocked = function(locked, lockMeta = null) {
    if (this.role !== 'host') return false;
    this.roomLocked = !!locked;
    const msg = Object.assign({ type: 'ROOM_LOCK_STATE', roomLocked: this.roomLocked }, lockMeta || {});
    this._publishRoom?.(msg, '*');
    this._broadcastRoster?.();
    this._notifyLobbyUpdate?.();
    return true;
  };

  proto._handleJoinRejected = async function(msg = {}) {
    const reason = msg.reason || 'Room is locked';
    this.joinRejectedReason = reason;
    this.cancelAutoEnterOnConnect?.();
    const done = this._pendingJoinResolve;
    this._pendingJoinResolve = null;
    this.stopSearch();
    await this._cleanupTransportOnly();
    this.role = 'offline';
    this.roomLocked = false;
    global.GameState?.showToast?.(`🔒 ${reason}`);
    if (typeof done === 'function') done({ ok: false, rejected: true, reason });
    this._updateDrawerUI?.();
    this._notifyLobbyUpdate?.();
  };

  // ── HOST HELLO VALIDATION (LOCKED ROOM & PERSISTENT SEAT RECLAIM) ─────────
  proto._handleHostHello = function(fromPeerId, msg = {}) {
    if (this.role !== 'host' || !fromPeerId) return;
    const matchActive = this._isMatchActive();
    const ownsSeat = Array.isArray(this.seatOwners) && this.seatOwners.includes(fromPeerId);

    if (matchActive) {
      if (!ownsSeat) {
        this._publishRoom?.({ type: 'JOIN_REJECTED', reason: 'Match already in progress' }, fromPeerId);
        return;
      }
      const wasConnected = this.connections.has(fromPeerId);
      this.connections.set(fromPeerId, { peer: fromPeerId, open: true, lastSeen: Date.now() });
      this.onlinePeerIds.add(fromPeerId);
      const existing = this.peerMeta.get(fromPeerId) || {};
      const seatIdx = this.seatOwners.indexOf(fromPeerId);
      this.peerMeta.set(fromPeerId, {
        name: msg.name || existing.name || `Player ${seatIdx + 1}`,
        seatIndex: seatIdx,
        localPlayerCount: existing.localPlayerCount || this.seatOwners.filter(id => id === fromPeerId).length || 1
      });
      this._syncLockedRoomSeats();
      this._broadcastRoster?.();
      if (!wasConnected) {
        const { snap: netSnap, hostMaxSeq, snapSeq } = this._getAuthoritativeNetSnap
          ? this._getAuthoritativeNetSnap(false)
          : { snap: null, hostMaxSeq: 0, snapSeq: 0 };
        if (netSnap) {
          this._publishRoom?.({
            type: 'STATE_SYNC', reason: 'JOIN', hostMaxSeq, snapSeq,
            seatOwners: this.seatOwners?.length ? this.seatOwners.slice() : undefined,
            snap: netSnap
          }, fromPeerId);
        }
      }
      this._updateDrawerUI?.();
      this._notifyLobbyUpdate?.();
      return;
    }

    if (this.roomLocked && !this.connections.has(fromPeerId) && !ownsSeat) {
      this._publishRoom?.({ type: 'JOIN_REJECTED', reason: 'Room is locked' }, fromPeerId);
      return;
    }
    if (msg.gameId && this.roomGameId && msg.gameId !== this.roomGameId) {
      this._publishRoom?.({ type: 'JOIN_REJECTED', reason: 'Wrong game room' }, fromPeerId);
      return;
    }

    const wasConnected = this.connections.has(fromPeerId);
    const existing = this.peerMeta.get(fromPeerId);
    const seatCount = (wasConnected && existing && typeof existing.localPlayerCount === 'number')
      ? existing.localPlayerCount
      : Math.max(1, Math.min(6, msg.localPlayerCount || 1));
    this.connections.set(fromPeerId, { peer: fromPeerId, open: true, lastSeen: Date.now() });
    this.onlinePeerIds.add(fromPeerId);
    const seatIdx = existing?.seatIndex ?? this.seatOwners.length;
    const guestNum = existing?.guestNum || this._allocateGuestNumber?.(fromPeerId) || 1;
    this.peerMeta.set(fromPeerId, {
      name: msg.name || `Player ${seatIdx + 1}`,
      seatIndex: seatIdx,
      guestNum,
      localPlayerCount: seatCount,
      seatPrefs: Array.isArray(msg.seatPrefs) ? msg.seatPrefs : (existing?.seatPrefs || null)
    });
    if (!this.roomLocked) this._rebuildSeatRoster?.();
    this._broadcastRoster?.();
    this._updateDrawerUI?.();
    this._notifyLobbyUpdate?.();
  };

  // ── HOST-DROP RECOVERY & DEFERRED ENTER MATCH ─────────────────────────────
  proto._handleHostDroppedInMatch = function(toastMsg = '🔌 Host went offline — waiting in Room') {
    if (this.role !== 'guest') return;
    const ad = this.getActiveGameAdapter();
    if (ad.isMatchStarted()) ad.saveMatch?.();
    this.hostOnline = false;
    this._awaitingEnterMatch = true;
    if (this.hostPeerId) {
      this.connections.delete(this.hostPeerId);
      this.onlinePeerIds.delete(this.hostPeerId);
    }
    this.searchStatus = 'Host Offline — Waiting...';
    global.GameState?.showToast?.(toastMsg);

    if (global.TurnConfirmPopup?.isOpen?.()) global.TurnConfirmPopup.close?.();
    if (global.StatCanvas?.isOpen?.()) global.StatCanvas.close?.({ immediate: true, silent: true });
    if (global.SigilNookCanvas?.isOpen?.()) global.SigilNookCanvas.close?.({ silent: true });
    if (global.GameSettingsCanvas?.isOpen?.()) global.GameSettingsCanvas.close?.();
    if (global.NyxMenuAndHUD?.isOpen?.()) global.NyxMenuAndHUD.closeSetupMenu?.();
    if (global.NyxPlayerList?.isOpen?.()) global.NyxPlayerList.close?.({ immediate: true, silent: true, skipOnClose: true });
    if (global.PolyerisMenuAndHUD?.isOpen?.()) global.PolyerisMenuAndHUD.closeSetupMenu?.();
    if (global.PolyerisPlayerList?.isOpen?.()) global.PolyerisPlayerList.close?.({ immediate: true, silent: true, skipOnClose: true });
    if (ad.isMatchStarted()) ad.despawnMatch?.();
    if (global.RoomStatCanvas) {
      if (!global.RoomStatCanvas.isOpen?.()) {
        global.RoomStatCanvas.open?.({ origin: 'btn-nav-menu', mode: 'saved_reentry', silent: true });
      } else {
        global.RoomStatCanvas.refreshIfOpen?.();
      }
    }

    // Begin gentle HELLO probe loop so Guest auto-reconnects when Host reopens their Host save
    if (this.roomCode && !this._searchRetryTimer) {
      this._startHostReturnProbe();
    }
    this._notifyLobbyUpdate?.();
  };

  proto._startHostReturnProbe = function() {
    if (this._searchRetryTimer) clearTimeout(this._searchRetryTimer);
    this._searchRetryTimer = setTimeout(() => {
      this._searchRetryTimer = null;
      if (this.role !== 'guest' || !this.roomCode || this.hostOnline) return;
      if (this.transport?.connected) {
        this._sendHello?.();
      }
      this._startHostReturnProbe();
    }, 3000);
  };

  /** Cancels any pending Guest auto-enter-on-connect transition. */
  proto.cancelAutoEnterOnConnect = function() {
    this._autoEnterOnConnect = false;
    this._autoEnterSave = null;
    if (this._autoEnterTimer) {
      clearTimeout(this._autoEnterTimer);
      this._autoEnterTimer = null;
    }
  };

  /** Automatically enters a Guest match once Host connection & live match state are ready. */
  proto._tryAutoEnterGuestMatch = function(opts = {}) {
    if (!this._autoEnterOnConnect || this.role !== 'guest') return false;
    const gid = this.roomGameId || this.getActiveGameId();
    const ad = this.getActiveGameAdapter(gid);
    if (ad?.isMatchStarted?.() && !global.RoomStatCanvas?.isOpen?.()) {
      this.cancelAutoEnterOnConnect();
      return false;
    }
    const waitingInUI = !!(global.RoomStatCanvas?.isOpen?.() || ad?.menu?.()?.isOpen?.());
    if (!waitingInUI) return false;

    if (this.pendingMatchStartSnap) {
      this.cancelAutoEnterOnConnect();
      this.enterLoadedMatch?.();
      return true;
    }
    if (!this.isHostOnline?.() || !this.matchStarted) return false;

    if (!opts.fromFallback) {
      if (!this._autoEnterTimer) {
        this._autoEnterTimer = setTimeout(() => {
          this._autoEnterTimer = null;
          this._tryAutoEnterGuestMatch({ fromFallback: true });
        }, 450);
      }
      return false;
    }

    const save = this._autoEnterSave || global.RoomStatCanvas?.savedMatch || null;
    if (!save || save.isLobbyPlaceholder) return false;
    this.cancelAutoEnterOnConnect();
    this._awaitingEnterMatch = false;
    if (global.RoomStatCanvas?.isOpen?.()) {
      global.RoomStatCanvas.close({ returnToMenu: false, immediate: true, silent: true });
    }
    if (gid === 'nyx_nox_nott') {
      global.NyxMenuAndHUD?._resumeSavedMatch?.(save);
    } else if (gid === 'polyeris') {
      global.PolyerisMenuAndHUD?._resumeSavedMatch?.(save);
    } else if (global.GameSettingsCanvas) {
      global.GameSettingsCanvas.clearArmedDraft?.();
      global.GameSettingsCanvas.isMatchActive = true;
      if (global.GameSettingsCanvas.isOpen?.()) global.GameSettingsCanvas.close?.();
      global.MemoryCardManager?.restorePuzzleState?.(save);
      this.requestLogCatchUp?.();
    }
    return true;
  };

  /** Called by RoomStatCanvas when clicking active "Enter Match" on a saved Host/Guest resume. */
  proto.enterLoadedMatch = async function() {
    this.cancelAutoEnterOnConnect?.();
    this._awaitingEnterMatch = false;
    const ad = this.getActiveGameAdapter();
    const menu = ad.menu?.();
    if (menu?.isOpen?.()) {
      if (ad.id === 'sigilverse') menu.close();
      else menu.closeSetupMenu?.();
    }
    if (this.role === 'guest' && this.pendingMatchStartSnap) {
      const pending = this.pendingMatchStartSnap;
      this.pendingMatchStartSnap = null;
      await this._applyRemoteStateSync(
        pending.snap,
        pending.logEntry || null,
        pending.reason || 'JOIN',
        pending.hostMaxSeq || 0,
        pending.seatOwners || null,
        pending.snapSeq ?? null,
        pending.extraMeta || null
      );
      return true;
    }
    if (global.RoomStatCanvas?.isOpen?.()) {
      global.RoomStatCanvas.close({ returnToMenu: false, immediate: false, silent: false });
    }
    if (this.role === 'guest' && this.isConnected()) {
      this.requestLogCatchUp?.();
    }
    return true;
  };

  /**
   * Opens or reconnects a saved online Host/Guest match's Room (synchronously hydrating seat
   * ownership so local-turn/POV checks are accurate immediately while the relay connects).
   */
  proto.openSavedOnlineRoom = function(save, opts = {}) {
    if (!save) return Promise.resolve(false);
    const type = save.matchType;
    if (type !== 'Host' && type !== 'Guest') return Promise.resolve(false);

    const gid = opts.gameId || save.game || this.getActiveGameId();
    const code = String(save.roomCode || '').trim().toUpperCase();
    const mName = save.matchName || save.name || '';
    const roster = save.rosterMeta || {};
    const isStarted = !!(save.matchStarted && !save.isLobbyPlaceholder);
    const openCanvas = !!opts.openCanvas;
    const origin = opts.origin || 'btn-nav-menu';

    if (type === 'Host') {
      const savedSeats = Array.isArray(roster.roomSeats) && roster.roomSeats.length > 0
        ? roster.roomSeats
        : (Array.isArray(save.roomSeats) ? save.roomSeats : []);
      const savedOwners = (Array.isArray(roster.seatOwners) && roster.seatOwners.length > 0)
        ? roster.seatOwners
        : ((Array.isArray(save.seatOwners) && save.seatOwners.length > 0)
            ? save.seatOwners
            : savedSeats.filter(s => s && s.active !== false).map(s => s.ownerPeerId || null));
      const savedPeers = Array.isArray(roster.peers) ? roster.peers : (Array.isArray(save.peers) ? save.peers : []);
      const alreadyHosting = (this.role === 'host' && code && this.roomCode === code && (this.transport?.connected || this._openingRoomCode === code));
      if (!alreadyHosting) {
        const myId = this.getDevicePeerId?.() || this.myPeerId;
        this.role = 'host';
        this.roomGameId = gid;
        this.roomCode = code;
        this.matchName = mName;
        this.hostPeerId = myId;
        this.roomLocked = true;
        this.matchStarted = isStarted;
        this._openingRoomCode = code || '__pending__';
        this.hydrateSavedRoster?.({
          hostPeerId: myId,
          seatOwners: savedOwners,
          roomSeats: savedSeats,
          peers: savedPeers,
          matchStarted: isStarted
        });
        if (!this.seatOwners?.length) {
          const pCnt = Math.max(1, save.playerCount || 1);
          this.seatOwners = Array.from({ length: pCnt }, (_, i) => (i === 0 ? myId : null));
          this._syncLockedRoomSeats?.();
        }
        const hostPromise = this.hostRoom(code || null, {
          gameId: gid,
          matchName: mName,
          matchStarted: isStarted,
          roomLocked: true,
          seatOwners: this.seatOwners.slice(),
          roomSeats: savedSeats.length ? savedSeats : this.roomSeats,
          peers: savedPeers,
          localPlayerCount: Math.max(1, this.seatOwners.filter(id => id === myId).length || 1)
        }).then((res) => {
          this._openingRoomCode = '';
          if (this.role === 'host') {
            this._broadcastRoster?.();
            if (isStarted && opts.autoSyncOnConnect && this.getActiveGameAdapter(gid).isMatchStarted()) {
              this.syncFullState?.('MATCH_RESUME');
            }
          }
          return res;
        }).catch(() => {
          this._openingRoomCode = '';
          return false;
        });
        if (openCanvas && global.RoomStatCanvas?.open) {
          global.RoomStatCanvas.open({ origin, mode: 'saved_reentry', savedMatch: save });
        }
        return hostPromise;
      }

      if (isStarted && opts.autoSyncOnConnect) {
        setTimeout(() => {
          if (this.role === 'host' && this.getActiveGameAdapter(gid).isMatchStarted()) {
            this.syncFullState?.('MATCH_RESUME');
          }
        }, 200);
      }
      if (openCanvas && global.RoomStatCanvas?.open) {
        global.RoomStatCanvas.open({ origin, mode: 'saved_reentry', savedMatch: save });
      }
      return Promise.resolve(true);
    }

    // Guest saved online match
    if (!code) {
      global.GameState?.showToast?.('⚠️ Online P2P room unavailable for this Guest save.');
      return Promise.resolve(false);
    }
    if (opts.autoEnterOnConnect) {
      this.cancelAutoEnterOnConnect?.();
      this._autoEnterOnConnect = true;
      this._autoEnterSave = save;
    } else {
      this.cancelAutoEnterOnConnect?.();
    }
    const alreadyInRoom = (this.role === 'guest' && this.roomCode === code && (this.isConnected?.() || this.searchingCode === code || this.transport?.connected));
    if (!alreadyInRoom) {
      this.roomGameId = gid;
      this.matchName = mName;
      this.roomCode = code;
      this.role = 'guest';
      this.hostOnline = false;
      this.roomLocked = true;
      this.matchStarted = isStarted;
      this._awaitingEnterMatch = isStarted;
      this.hydrateSavedRoster?.({
        hostPeerId: roster.hostPeerId || null,
        seatOwners: roster.seatOwners || save.seatOwners || [],
        roomSeats: roster.roomSeats || save.roomSeats || [],
        peers: roster.peers || save.peers || [],
        matchStarted: isStarted
      });
      const localCount = this.getActiveGameAdapter(gid)?.getLocalPlayerCount?.() || save.playerCount || 1;
      this.joinRoom(code, { gameId: gid, keepSearching: true, localPlayerCount: localCount }).catch(() => {});
    }
    if (openCanvas && global.RoomStatCanvas?.open) {
      global.RoomStatCanvas.open({ origin, mode: 'saved_reentry', savedMatch: save, returnToRoot: !!opts.autoEnterOnConnect });
    }
    if (alreadyInRoom && this._autoEnterOnConnect && (this.pendingMatchStartSnap || this.isHostOnline?.())) {
      this._tryAutoEnterGuestMatch?.();
    }
    return Promise.resolve(true);
  };

  // ── SINGLETON EXPORT & ROLL CALL REGISTRATION ─────────────────────────────
  const instance = new global.NetworkP2PManagerClass();
  global.NetworkP2PManager = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Network_P2P_Manager', instance);
})(typeof window !== 'undefined' ? window : this);
