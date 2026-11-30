/**
 * @fileoverview cells/Network_P2P_Manager_1.4.js - Room Lock, Seat Reclaim & Host-Drop Protocol (Part 5/5)
 * @description Attaches pre-match room locking, locked-roster HELLO validation & persistent seat
 * reclaim, saved-roster hydration, Host-drop kick-to-RoomStatCanvas, and deferred Enter Match sync
 * onto NetworkP2PManagerClass.prototype.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const proto = global.NetworkP2PManagerClass?.prototype;
  if (!proto) {
    console.error('[Network_P2P_Manager_1.4] Load Network_P2P_Manager_1.0.js first.');
    return;
  }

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
  proto.setRoomLocked = function(locked) {
    if (this.role !== 'host') return false;
    this.roomLocked = !!locked;
    this._publishRoom?.({ type: 'ROOM_LOCK_STATE', roomLocked: this.roomLocked }, '*');
    this._broadcastRoster?.();
    this._notifyLobbyUpdate?.();
    return true;
  };

  proto._handleJoinRejected = async function(msg = {}) {
    const reason = msg.reason || 'Room is locked';
    this.joinRejectedReason = reason;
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
    this.hostOnline = false;
    this._awaitingEnterMatch = true;
    if (this.hostPeerId) {
      this.connections.delete(this.hostPeerId);
      this.onlinePeerIds.delete(this.hostPeerId);
    }
    this.searchStatus = 'Host Offline — Waiting...';
    global.GameState?.showToast?.(toastMsg);

    const ad = this.getActiveGameAdapter();
    if (ad.isMatchStarted()) ad.saveMatch?.();
    if (global.TurnConfirmPopup?.isOpen?.()) global.TurnConfirmPopup.close?.();
    if (global.StatCanvas?.isOpen?.()) global.StatCanvas.close?.({ immediate: true, silent: true });
    if (global.SigilNookCanvas?.isOpen?.()) global.SigilNookCanvas.close?.({ silent: true });
    if (global.GameSettingsCanvas?.isOpen?.()) global.GameSettingsCanvas.close?.();
    if (global.NyxMenuAndHUD?.isOpen?.()) global.NyxMenuAndHUD.closeSetupMenu?.();
    if (global.PolyerisMenuAndHUD?.isOpen?.()) global.PolyerisMenuAndHUD.closeSetupMenu?.();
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

  /** Called by RoomStatCanvas when clicking active "Enter Match" on a saved Host/Guest resume. */
  proto.enterLoadedMatch = async function() {
    this._awaitingEnterMatch = false;
    const ad = this.getActiveGameAdapter();
    const menu = ad.menu?.();
    if (menu?.isOpen?.()) {
      if (ad.id === 'puzzle') menu.close();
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
        pending.snapSeq ?? null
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
})(typeof window !== 'undefined' ? window : this);
