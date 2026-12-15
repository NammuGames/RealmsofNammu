/**
 * @fileoverview cells/net_save/Network_P2P_Session.js - P2P Lobby Lifecycle, Seat Roster & Pass Host
 * @description Attaches Host/Join/Leave room lifecycle, multi-seat roster management, and
 * 2-step Pass Host handoff onto NetworkP2PManagerClass.prototype.
 */

(function(global) {
  'use strict';

  const Cls = global.NetworkP2PManagerClass;
  const proto = Cls?.prototype;
  if (!proto || !Cls._helpers) {
    console.error('[Network_P2P_Session] Load Network_P2P_Core.js first.');
    return;
  }

  const { makeRoomCode, makePeerId } = Cls._helpers;

  // ── HOST / JOIN / LEAVE LIFECYCLE ─────────────────────────────────────────
  proto.stopSearch = function() {
    this._joinSeq++;
    if (this._searchRetryTimer) { clearTimeout(this._searchRetryTimer); this._searchRetryTimer = null; }
    this._pendingJoinResolve = null;
    this.searchingCode = '';
    this.searchStatus = '';
  };

  proto.hostRoom = async function(customCode = null, opts = {}) {
    this.stopSearch();
    const sess = (this._sessionSeq = (this._sessionSeq || 0) + 1);
    await this._cleanupTransportOnly();
    if (this._sessionSeq !== sess) return { ok: false, stale: true };
    const code = (customCode || makeRoomCode(4)).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const gId = opts.gameId || this.getActiveGameId();
    const localCount = Math.max(1, Math.min(6, opts.localPlayerCount || this.getActiveGameAdapter(gId).getLocalPlayerCount?.() || this.localPlayerCount || 1));
    this.roomGameId = gId;
    this.localPlayerCount = localCount;
    this.hostLocalPlayerCount = localCount;
    this.myPeerId = this.myPeerId || makePeerId();
    this.searchStatus = 'Opening Room...';
    this._notifyLobbyUpdate?.();

    try {
      this.transport = this._createTransport();
      await this.transport.connect(code, { brokerIndex: 0, allowFailover: true });
      if (this._sessionSeq !== sess) { this._cleanupTransportOnly(); return { ok: false, stale: true }; }
      this.role = 'host';
      this.roomCode = code;
      this.roomGameId = gId;
      this.hostPeerId = this.myPeerId;
      this.hostOnline = true;
      this.roomLocked = !!opts.roomLocked;
      this.matchStarted = !!opts.matchStarted;
      this.joinRejectedReason = '';
      this.searchStatus = '';
      this.matchName = opts.matchName !== undefined ? (opts.matchName || '') : (this.matchName || '');
      const prof = global.MemoryCardManager?.getProfile?.() || { name: 'Host' };
      this.onlinePeerIds = new Set([this.myPeerId]);
      const hasSavedSeats = (Array.isArray(opts.seatOwners) && opts.seatOwners.length > 0)
        || (Array.isArray(opts.roomSeats) && opts.roomSeats.length > 0);
      if (hasSavedSeats) {
        this.hydrateSavedRoster?.({
          hostPeerId: this.myPeerId,
          seatOwners: opts.seatOwners,
          roomSeats: opts.roomSeats,
          peers: opts.peers,
          matchStarted: this.matchStarted
        });
      } else if (!this.matchStarted || !Array.isArray(this.seatOwners) || this.seatOwners.length === 0) {
        this.roomSeats = []; this.peerMeta.clear();
        this.peerMeta.set(this.myPeerId, { name: prof.name || 'Host', seatIndex: 0, localPlayerCount: localCount });
        this._rebuildSeatRoster();
      }
      this._startHeartbeat();
      this._broadcastRoster();
      this._updateDrawerUI?.();
      this._notifyLobbyUpdate();
      global.GameState?.showToast?.(`🌐 Hosting Room: ${code}`);
      return { ok: true, roomCode: code, peerId: this.myPeerId };
    } catch (err) {
      if (this._sessionSeq !== sess) return { ok: false, stale: true };
      const hasRemoteSeats = !!(opts.matchStarted && Array.isArray(this.seatOwners) && this.seatOwners.some(id => id && id !== this.myPeerId));
      this.hostOnline = false;
      if (!hasRemoteSeats) this.role = 'offline';
      this.searchStatus = `Host Error: ${err?.message || 'Relay Unavailable'}`;
      this._notifyLobbyUpdate();
      global.GameState?.showToast?.(`⚠️ Relay Host Error: ${err?.message || 'Unavailable'}`);
      this._updateDrawerUI?.();
      throw err;
    }
  };

  proto.hostSavedMatch = async function(saveId = null) {
    const mc = global.MemoryCardManager;
    const saves = mc?.listSaves?.() || [];
    const target = saveId ? saves.find(s => s.id === saveId) : saves[0];
    if (!target) {
      global.GameState?.showToast?.('⚠️ No saved match in localStorage to resume.');
      return false;
    }
    if (global.HubGameLoader?.activeGameId !== 'sigilverse') {
      await global.HubGameLoader?.launchGame?.('sigilverse');
    }
    const roster = target.rosterMeta || {};
    await this.hostRoom(target.roomCode || null, {
      matchName: target.matchName || target.name || '',
      matchStarted: true,
      roomLocked: true,
      seatOwners: roster.seatOwners || target.seatOwners,
      roomSeats: roster.roomSeats || target.roomSeats,
      peers: roster.peers || target.peers
    });
    mc.restorePuzzleState(target);
    if (!Array.isArray(this.seatOwners) || this.seatOwners.length === 0) {
      this._assignDefaultSeats(target.playerCount || global.GameState?.playerCount || 1);
      this._syncLockedRoomSeats?.();
    }
    this._broadcastRoster();
    global.GameState?.showToast?.(`🌐 Hosting "${target.matchName || target.name || this.roomCode}" (Code ${this.roomCode})`);
    return true;
  };

  proto._onGuestConnectedToHost = function(hostPeerId) {
    if (this.role !== 'guest' || !hostPeerId) return;
    const firstJoin = !this.hostOnline || !this.connections.has(hostPeerId);
    this.hostPeerId = hostPeerId;
    this.hostOnline = true;
    this.connections.set(hostPeerId, { peer: hostPeerId, open: true, lastSeen: Date.now() });
    this.onlinePeerIds.add(hostPeerId);
    this.onlinePeerIds.add(this.myPeerId);
    if (firstJoin) {
      if (this._searchRetryTimer) { clearTimeout(this._searchRetryTimer); this._searchRetryTimer = null; }
      this.searchingCode = '';
      this.searchStatus = '';
      this._startHeartbeat();
      global.GameState?.showToast?.(`🌐 Joined Room: ${this.roomCode}`);
      const done = this._pendingJoinResolve;
      this._pendingJoinResolve = null;
      if (typeof done === 'function') done({ ok: true, roomCode: this.roomCode, peerId: this.myPeerId });
    }
  };

  proto.joinRoom = async function(roomCode, opts = {}) {
    const code = (roomCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (code.length < 4) {
      global.GameState?.showToast?.('⚠️ Enter a valid 4-character Room Code.');
      return false;
    }
    this.stopSearch();
    this._sessionSeq = (this._sessionSeq || 0) + 1;
    const seq = this._joinSeq;
    const keepSearching = !!opts.keepSearching;
    const isStale = () => this._joinSeq !== seq || (keepSearching && this.searchingCode !== code);
    if (opts.gameId) this.roomGameId = opts.gameId;
    const curGid = this.getActiveGameId();
    this.localPlayerCount = Math.max(1, Math.min(6, opts.localPlayerCount || this.getActiveGameAdapter(curGid).getLocalPlayerCount?.() || this.localPlayerCount || 1));
    this.myPeerId = this.myPeerId || makePeerId();
    this.searchingCode = code;
    this.searchStatus = 'Connecting to Relay...';
    this._notifyLobbyUpdate();

    await this._cleanupTransportOnly();
    if (isStale()) return false;

    return new Promise(async (resolve, reject) => {
      this._pendingJoinResolve = resolve;
      let brokerIdx = 0;
      let helloTries = 0;

      const connectAndProbe = async () => {
        if (isStale() || this.isConnected()) return;
        try {
          this.transport = this._createTransport();
          const info = await this.transport.connect(code, { brokerIndex: brokerIdx, allowFailover: true });
          if (isStale()) { this._cleanupTransportOnly(); return; }
          brokerIdx = info?.brokerIndex ?? brokerIdx;
          this.role = 'guest';
          this.roomCode = code;
          this.searchStatus = 'Waiting for Host...';
          this._notifyLobbyUpdate();
          helloTries = 0;
          this._sendHello();
          scheduleProbe();
        } catch (err) {
          if (isStale()) return;
          if (keepSearching) {
            this.searchStatus = 'Relay Busy — Retrying...';
            this._notifyLobbyUpdate();
            this._searchRetryTimer = setTimeout(() => { brokerIdx = (brokerIdx + 1) % 2; connectAndProbe(); }, 2800);
          } else {
            this.stopSearch();
            this.role = 'offline';
            global.GameState?.showToast?.(`⚠️ Could not reach Relay (${err?.message || 'Error'})`);
            this._updateDrawerUI?.();
            reject(err);
          }
        }
      };

      const scheduleProbe = () => {
        if (this._searchRetryTimer) clearTimeout(this._searchRetryTimer);
        this._searchRetryTimer = setTimeout(async () => {
          if (isStale() || this.isConnected()) return;
          helloTries++;
          if (!keepSearching && helloTries >= 5) {
            this.stopSearch();
            await this._cleanupTransportOnly();
            this.role = 'offline';
            global.GameState?.showToast?.(`⚠️ Could not find Room ${code} (timed out).`);
            this._updateDrawerUI?.();
            this._notifyLobbyUpdate();
            reject(new Error('timeout'));
            return;
          }
          if (keepSearching && helloTries >= 4 && !this.transport?.customRelayUrl) {
            brokerIdx = (brokerIdx + 1) % (this.transport?.brokers?.length || 2);
            this.searchStatus = 'Checking Backup Relay...';
            this._notifyLobbyUpdate();
            await this._cleanupTransportOnly();
            connectAndProbe();
            return;
          }
          this.searchStatus = 'Waiting for Host...';
          this._notifyLobbyUpdate();
          this._sendHello();
          scheduleProbe();
        }, 2500);
      };

      connectAndProbe();
    });
  };

  proto.leaveRoom = async function() {
    this.stopSearch();
    const sess = (this._sessionSeq = (this._sessionSeq || 0) + 1);
    const prevTransport = this.transport;
    const prevRole = this.role;
    this.role = 'offline';
    this.roomCode = ''; this.roomGameId = null; this.matchName = ''; this.hostPresetName = ''; this.hostMatchConfig = null;
    this.hostPeerId = null;
    this.hostOnline = false;
    this.roomLocked = false;
    this.matchStarted = false;
    this.joinRejectedReason = '';
    this.pendingMatchStartSnap = null;
    this._awaitingEnterMatch = false;
    this.cancelAutoEnterOnConnect?.();
    this._openingRoomCode = '';
    this.seatOwners = [];
    this.roomSeats = [];
    this.peerMeta.clear();
    this.onlinePeerIds.clear();
    this.pendingHostOfferToPeerId = null;
    this.pendingHostOfferForMe = false;
    if (prevTransport?.connected && prevRole !== 'offline') {
      try { await prevTransport.publish({ type: 'GOODBYE', from: this.myPeerId, to: '*' }); } catch {}
    }
    if (this._sessionSeq !== sess) {
      if (prevTransport && prevTransport !== this.transport) {
        try { prevTransport.disconnect(); } catch {}
      }
      return;
    }
    await this._cleanupTransportOnly();
    this._updateDrawerUI?.();
    this._notifyLobbyUpdate();
    global.GameState?.showToast?.('🔌 Disconnected from Online Room');
  };

  proto.closeRoomAndSave = async function(opts = {}) {
    const ad = this.getActiveGameAdapter();
    if (!opts?.skipSave && ad.isMatchStarted()) ad.saveMatch?.();
    const sess = this._sessionSeq || 0;
    const prevTransport = this.transport;
    if (this.role === 'host' && prevTransport?.connected) {
      try { await prevTransport.publish({ type: 'ROOM_CLOSING', from: this.myPeerId, to: '*' }); } catch {}
    }
    if ((this._sessionSeq || 0) !== sess) return;
    await this.leaveRoom();
  };

  // ── SEAT ROSTER & PASS HOST ───────────────────────────────────────────────
  proto._assignDefaultSeats = function(playerCount = 6) {
    const ids = [this.myPeerId, ...Array.from(this.connections.keys())].filter(Boolean);
    for (let i = 0; i < Math.max(playerCount, ids.length); i++) {
      if (!this.seatOwners[i] && ids[i]) {
        this.seatOwners[i] = ids[i];
        const meta = this.peerMeta.get(ids[i]);
        if (meta) meta.seatIndex = i;
      }
    }
  };

  proto._notifyLobbyUpdate = function() {
    global.RoomStatCanvas?.refreshIfOpen?.();
    global.StatCanvas?.refreshIfOpen?.();
    const gsc = global.GameSettingsCanvas;
    if (gsc?.active) gsc.rebuildTopFrame?.();
    const nm = global.NyxMenuAndHUD;
    if (nm?.active) { nm.buildScene?.(); nm.syncAll?.(); }
    const pm = global.PolyerisMenuAndHUD;
    if (pm?.active) { pm.buildScene?.(); pm.syncAll?.(); }
  };

  proto._rebuildSeatRoster = function() {
    if (this.role !== 'host') return this.getRoomSeats();
    if (this._isMatchActive() && Array.isArray(this.seatOwners) && this.seatOwners.length > 0) {
      return this._syncLockedRoomSeats?.() || this.roomSeats;
    }
    const seats = [];
    const owners = [];
    const hostCount = Math.max(1, Math.min(6, this.hostLocalPlayerCount || this.localPlayerCount || 1));
    const hostMeta = this.peerMeta.get(this.myPeerId) || { name: 'Host' };

    for (let i = 0; i < hostCount; i++) {
      const idx = seats.length;
      owners.push(this.myPeerId);
      seats.push({ seatIndex: idx, playerNum: idx + 1, name: `Player ${idx + 1}`, deviceName: hostMeta.name || 'Host', ownerPeerId: this.myPeerId, isHost: true });
    }

    this.connections.forEach((_, pid) => {
      if (pid === this.myPeerId) return;
      const meta = this.peerMeta.get(pid) || {};
      const cnt = Math.max(1, Math.min(6, meta.localPlayerCount || 1));
      meta.seatIndex = seats.length;
      this.peerMeta.set(pid, meta);
      for (let k = 0; k < cnt; k++) {
        const idx = seats.length;
        owners.push(pid);
        seats.push({ seatIndex: idx, playerNum: idx + 1, name: `Player ${idx + 1}`, deviceName: meta.name || 'Guest', ownerPeerId: pid, isHost: false });
      }
    });

    this.seatOwners = owners;
    this.roomSeats = seats;
    return seats;
  };

  proto.getRoomSeats = function() {
    if (this.role === 'host') return this._rebuildSeatRoster();
    if (this.role === 'guest' && Array.isArray(this.roomSeats) && this.roomSeats.length > 0) {
      if (this.isConnected() || this._isMatchActive()) return this.roomSeats;
    }
    const cnt = Math.max(1, Math.min(6, this.localPlayerCount || global.GameSettingsCanvas?.config?.playerCount || 1));
    const out = [];
    for (let i = 0; i < cnt; i++) {
      out.push({ seatIndex: i, playerNum: i + 1, name: `Player ${i + 1}`, deviceName: 'You (Local)', ownerPeerId: this.myPeerId || 'local', isHost: false });
    }
    return out;
  };

  proto.setLocalPlayerCount = function(count) {
    const clean = Math.max(1, Math.min(6, Number(count) || 1));
    this.localPlayerCount = clean;
    if (this.role === 'host') {
      this.hostLocalPlayerCount = clean;
      this._rebuildSeatRoster();
      this._broadcastRoster();
      this._notifyLobbyUpdate();
    } else if (this.role === 'guest' && this.isConnected()) {
      this._sendHello();
      this._notifyLobbyUpdate();
    }
  };

  proto._buildRosterPayload = function() {
    const gid = this.roomGameId || this.getActiveGameId();
    const ad = this.getActiveGameAdapter(gid);
    const seats = this.getRoomSeats() || [];
    const matchActive = this._isMatchActive();
    const playerCount = matchActive ? ad.getPlayerCount() : Math.max(1, seats.filter(s => s?.active !== false).length);

    let presetName = 'Custom', matchName = this.matchName || '', matchConfig = null;
    if (gid === 'nyx_nox_nott') {
      const nyx = global.NyxState;
      const p = nyx?.getActivePreset?.();
      presetName = p?.name || 'Classic';
      matchName = matchName || nyx?.matchName || nyx?.config?.pendingMatchName || '';
      matchConfig = p ? { diagonals: p.diagonals !== false, visualAids: p.visualAids !== false, winLength: p.winLength, captureTarget: p.captureTarget, openingRadius: p.openingRadius, boardRadius: p.boardRadius, presetName } : null;
    } else if (gid === 'polyeris') {
      const st = global.PolyerisState;
      const p = st?.getActivePreset?.();
      presetName = p?.name || 'Max Rules';
      matchName = matchName || st?.matchName || st?.config?.pendingMatchName || '';
      matchConfig = st?.settings ? { ...st.settings, presetName } : null;
    } else {
      const gsc = global.GameSettingsCanvas;
      const wp = gsc?.getActiveWorkingPreset?.();
      presetName = wp?.name || global.GameState?.matchConfig?.presetName || 'Meditate';
      matchName = matchName || global.GameState?.matchName || '';
      matchConfig = wp?.match
        ? { ...wp.match, presetName: wp.name, luckPreset: wp.luck || null, blightPreset: wp.blight || null }
        : (global.GameState?.matchConfig || null);
    }

    return {
      type: 'ROOM_ROSTER',
      gameId: gid,
      roomCode: this.roomCode,
      matchName,
      presetName,
      playerCount,
      matchConfig,
      hostPeerId: this.hostPeerId,
      roomLocked: !!this.roomLocked,
      matchStarted: matchActive,
      onlinePeerIds: this.getOnlinePeerIds?.() || [this.myPeerId],
      seatOwners: this.seatOwners,
      seats,
      peers: Array.from(this.peerMeta.entries())
    };
  };

  proto._sendRosterTo = function(targetPeerId) {
    this._publishRoom(this._buildRosterPayload(), targetPeerId || '*');
  };

  proto._broadcastRoster = function() {
    this._publishRoom(this._buildRosterPayload(), '*');
  };

  proto.offerHostToPlayer = function(playerId) {
    if (this.role !== 'host') return false;
    const seatIdx = Math.max(0, (Number(playerId) || 1) - 1);
    const targetPeerId = this.seatOwners[seatIdx];
    const seat = this.roomSeats?.[seatIdx];
    if (seat?.isNpc || !targetPeerId || targetPeerId === this.myPeerId || !this.connections.has(targetPeerId)) {
      global.GameState?.showToast?.('⚠️ That player is not currently connected online.');
      return false;
    }
    this.pendingHostOfferToPeerId = targetPeerId;
    // Broadcast to '*' so any previously offered guest clears its stale offer flag
    this._publishRoom({ type: 'HOST_OFFER', targetPeerId, targetPlayerId: seatIdx + 1, fromHostPeerId: this.myPeerId }, '*');
    global.GameState?.showToast?.(`👑 Offered Host to Player ${seatIdx + 1}`);
    this._updateDrawerUI?.();
    this._notifyLobbyUpdate?.();
    return true;
  };

  proto.acceptHostOffer = function() {
    if (this.role !== 'guest' || !this.pendingHostOfferForMe) return false;
    this.pendingHostOfferForMe = false;
    this._publishRoom({ type: 'HOST_ACCEPT', peerId: this.myPeerId }, this.hostPeerId || '*');
    global.GameState?.showToast?.('🔄 Accepting Host role...');
    this._updateDrawerUI?.();
    this._notifyLobbyUpdate?.();
    return true;
  };

  proto.offerHostToNextPeer = function() {
    if (this.role !== 'host') return false;
    const targetPeerId = Array.from(this.connections.keys()).find(pid => pid && pid !== this.myPeerId);
    if (!targetPeerId) {
      global.GameState?.showToast?.('⚠️ No connected guest available.');
      return false;
    }
    this.pendingHostOfferToPeerId = targetPeerId;
    this._publishRoom({ type: 'HOST_OFFER', targetPeerId, fromHostPeerId: this.myPeerId }, '*');
    global.GameState?.showToast?.('👑 Offered Host to connected device');
    this._updateDrawerUI?.();
    this._notifyLobbyUpdate?.();
    return true;
  };

  proto.passHost = function(targetPeerId = null) {
    if (this.role !== 'host') return false;
    const candidates = Array.from(this.connections.keys()).filter(pid => pid && pid !== this.myPeerId);
    const nextHostId = targetPeerId || candidates[0];
    if (!nextHostId || !this.connections.has(nextHostId)) {
      global.GameState?.showToast?.('⚠️ No connected guest available for Pass Host.');
      return false;
    }
    this.pendingHostOfferToPeerId = null;
    if (this._pendingSync) {
      clearInterval(this._pendingSync.timer);
      this._pendingSync = null;
    }
    const ad = this.getActiveGameAdapter();
    const lm = ad.getTurnLog?.();
    const saved = ad.isMatchStarted() ? (ad.saveMatch?.() || ad.captureNetSnap?.() || null) : null;
    const snap = this._stripFlipBookFromSnap ? this._stripFlipBookFromSnap(saved) : saved;
    const turnLog = lm?.exportState?.() || null;
    const payload = {
      type: 'HOST_HANDOFF',
      gameId: ad.id,
      fromHostPeerId: this.myPeerId,
      newHostPeerId: nextHostId,
      seatOwners: this.seatOwners.slice(),
      onlinePeerIds: this.getOnlinePeerIds?.() || [],
      peers: Array.from(this.peerMeta.entries()),
      turnLog,
      snap
    };
    this._broadcast(payload);
    this._acceptHostHandoff(payload);
    return true;
  };

  proto._acceptHostHandoff = function(msg) {
    const nextHost = msg?.newHostPeerId;
    if (!nextHost) return;
    if (this._pendingSync) {
      clearInterval(this._pendingSync.timer);
      this._pendingSync = null;
    }
    if (this._logCatchUpTimer) {
      clearTimeout(this._logCatchUpTimer);
      this._logCatchUpTimer = null;
    }

    const oldHost = msg.fromHostPeerId || msg.from || this.hostPeerId || null;
    this.hostPeerId = nextHost;
    this.hostOnline = true;
    this.pendingHostOfferToPeerId = null;
    this.pendingHostOfferForMe = false;
    if (msg.gameId) this.roomGameId = msg.gameId;
    if (Array.isArray(msg.seatOwners)) this.seatOwners = msg.seatOwners.slice();
    if (Array.isArray(msg.peers)) this.peerMeta = new Map(msg.peers);
    if (Array.isArray(msg.onlinePeerIds)) this.onlinePeerIds = new Set(msg.onlinePeerIds);

    const now = Date.now();
    const ad = this.getActiveGameAdapter(msg.gameId || this.roomGameId);
    const lm = ad.getTurnLog?.();
    const lp = (lm === global.TurnLogManager) ? global.TurnLogPlayer : lm;
    const handoffLog = msg.turnLog || msg.snap?.turnLog || null;

    if (this.myPeerId === nextHost) {
      this.role = 'host';
      if (global.GameState) global.GameState.roleBadge = 'Host';
      const onlineSet = Array.isArray(msg.onlinePeerIds) ? new Set(msg.onlinePeerIds) : null;
      const nextConns = new Map();
      const registerPeer = (pid) => {
        if (!pid || pid === this.myPeerId) return;
        nextConns.set(pid, { peer: pid, open: true, lastSeen: now });
        this.onlinePeerIds.add(pid);
      };
      if (oldHost && oldHost !== this.myPeerId) registerPeer(oldHost);
      if (onlineSet) {
        onlineSet.forEach(pid => registerPeer(pid));
      } else {
        this.peerMeta.forEach((_, pid) => registerPeer(pid));
      }
      this.connections = nextConns;
      this.onlinePeerIds.add(this.myPeerId);

      // Transfer authoritative turn history & nextSeq so new Host never emits stale seq numbers
      if (handoffLog && lm?.mergeHostLogFromHandoff) {
        const added = lm.mergeHostLogFromHandoff(handoffLog, { enqueueMissing: true });
        if (added > 0 && msg.snap && lp) {
          lp.deferredTurnSnap = msg.snap;
        }
      }

      this._rebuildSeatRoster();
      this._broadcastRoster();
      if (ad.isMatchStarted()) ad.saveMatch?.();
      ad.onHostRoleChanged?.(true);
      global.GameState?.showToast?.('👑 You are now the Match Host!');
    } else {
      this.role = 'guest';
      if (global.GameState) global.GameState.roleBadge = 'Player';
      this.connections.clear();
      this.connections.set(nextHost, { peer: nextHost, open: true, lastSeen: now });
      this.onlinePeerIds.add(nextHost);
      this.onlinePeerIds.add(this.myPeerId);

      if (handoffLog && lm?.mergeHostLogFromHandoff) {
        lm.mergeHostLogFromHandoff(handoffLog, { seqOnly: true });
      }

      this._syncLockedRoomSeats?.();
      if (global.NyxPlayerList?.isOpen?.() && global.NyxPlayerList?.opts?.selectMode) {
        global.NyxPlayerList.close({ immediate: true, silent: true });
      }
      if (global.PolyerisPlayerList?.isOpen?.() && global.PolyerisPlayerList?.opts?.selectMode) {
        global.PolyerisPlayerList.close({ immediate: true, silent: true });
      }
      ad.onHostRoleChanged?.(false);
      if (ad.isMatchStarted()) ad.saveMatch?.();
      global.GameState?.showToast?.('🔄 Host transferred smoothly');
    }
    ad.refreshUI?.();
    this._updateDrawerUI?.();
    this._notifyLobbyUpdate();
  };
})(typeof window !== 'undefined' ? window : this);
