/**
 * @fileoverview cells/Network_P2P_Room_Seats.js - Multi-Game Room Seat Order, Ghost Slots & Guest Permissions
 * @description Extends NetworkP2PManagerClass.prototype with game-aware pre-match seat rosters:
 *   - Puzzle & Nyx: contiguous active seats padded with trailing ghost slots up to 6 (+ >6 overflow).
 *   - Polyeris: 6 Hexagram Zone slots allowing inactive ghost cards between active ones + >6 overflow.
 *   - Device-numbered Guest tags ("Guest 1", "Guest 2", ...) shared by all seats from the same device.
 *   - Guests can customize Color/Shape/Level on owned seats (SEAT_CUSTOMIZE) and Activate/Remove own
 *     seats (SEAT_TOGGLE, min 1 own seat); Host can remove any seat (including Guest's last seat,
 *     leaving Guest connected in room) and Host's slot activation wins race collisions.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const proto = global.NetworkP2PManagerClass?.prototype;
  if (!proto) {
    console.error('[Network_P2P_Room_Seats] Load Network_P2P_Manager_1.0.js first.');
    return;
  }

  const NYX_COLORS = ['blue', 'red', 'yellow', 'purple', 'orange', 'green'];
  const POLY_COLORS = ['shift', 'burn', 'weave', 'phase', 'lock', 'arch'];
  const cleanSeatName = (val) => String(val || '').trim().slice(0, 12);
  const normPolyShape = (k) => (k === 'octagon' ? 'octogram' : (k || 'triangle'));
  const POLY_SHAPES = [
    { shapeKey: 'triangle', orientation: 'pointy' }, { shapeKey: 'triangle', orientation: 'flat' },
    { shapeKey: 'square',   orientation: 'pointy' }, { shapeKey: 'square',   orientation: 'flat' },
    { shapeKey: 'pentagon', orientation: 'pointy' }, { shapeKey: 'pentagon', orientation: 'flat' },
    { shapeKey: 'hexagon',  orientation: 'pointy' }, { shapeKey: 'hexagon',  orientation: 'flat' },
    { shapeKey: 'octogram', orientation: 'pointy' }, { shapeKey: 'octogram', orientation: 'flat' },
    { shapeKey: 'circle',   orientation: 'pointy' }
  ];
  const DEFAULT_SLOT_SHAPES = [
    { shapeKey: 'triangle', orientation: 'pointy' }, { shapeKey: 'square',   orientation: 'flat'   },
    { shapeKey: 'pentagon', orientation: 'pointy' }, { shapeKey: 'hexagon',  orientation: 'pointy' },
    { shapeKey: 'octogram', orientation: 'pointy' }, { shapeKey: 'circle',   orientation: 'pointy' }
  ];

  proto._allocateGuestNumber = function(peerId) {
    if (!peerId || peerId === this.hostPeerId) return 0;
    const cur = this.peerMeta?.get?.(peerId);
    if (cur?.guestNum > 0) return cur.guestNum;
    const used = new Set();
    this.peerMeta?.forEach?.((meta, pid) => {
      if (pid !== this.hostPeerId && meta?.guestNum > 0) used.add(meta.guestNum);
    });
    let n = 1;
    while (used.has(n)) n++;
    return n;
  };

  proto.getGuestNumberForPeer = function(peerId) {
    if (!peerId || peerId === this.hostPeerId) return 0;
    const meta = this.peerMeta?.get?.(peerId);
    if (meta?.guestNum > 0) return meta.guestNum;
    const seen = [];
    (this.roomSeats || []).forEach(s => {
      if (s && s.active !== false && s.ownerPeerId && !s.isHost && !seen.includes(s.ownerPeerId)) {
        seen.push(s.ownerPeerId);
      }
    });
    const idx = seen.indexOf(peerId);
    return idx >= 0 ? (idx + 1) : 1;
  };

  proto._collectLocalSeatPrefs = function(gid = null) {
    const id = gid || this.getActiveGameId();
    const freshFallback = [{ customName: '', isFreshDefault: true, isNpc: false, npcLevel: 0 }];
    if (id === 'puzzle' && global.GameSettingsCanvas?.config) {
      const cfg = global.GameSettingsCanvas.config;
      const cnt = Math.max(1, Math.min(6, cfg.playerCount || 1));
      const names = Array.isArray(cfg.playerNames) ? cfg.playerNames : [];
      const named = [];
      for (let i = 0; i < cnt; i++) { const n = cleanSeatName(names[i]); if (n) named.push({ customName: n }); }
      return named.length > 0 ? named : freshFallback;
    }
    if (id === 'nyx_nox_nott' && global.NyxState) {
      const named = global.NyxState.getActiveRoster()
        .map(s => ({ colorKey: s.color || 'blue', isNpc: (s.level || 0) > 0, npcLevel: s.level || 0, customName: cleanSeatName(s.customName) }))
        .filter(s => s.customName.length > 0);
      return named.length > 0 ? named : freshFallback;
    }
    if (id === 'polyeris' && global.PolyerisState) {
      const named = global.PolyerisState.getActiveRoster()
        .map(s => ({
          colorKey: s.colorKey || 'shift', shapeKey: s.shapeKey || 'triangle', orientation: s.orientation || 'pointy',
          isNpc: !!s.isNpc, npcLevel: s.isNpc ? (s.npcLevel || 3) : 0,
          customName: cleanSeatName(s.customName || (s.name && !/^Player \d+$/.test(s.name) ? s.name : ''))
        }))
        .filter(s => s.customName.length > 0);
      return named.length > 0 ? named : freshFallback;
    }
    return freshFallback;
  };

  proto.getLocalRoomTransferCount = function(gid = null) {
    const prefs = this._collectLocalSeatPrefs?.(gid);
    return (Array.isArray(prefs) && prefs.length > 0) ? prefs.length : 1;
  };

  proto._makeGhostSeat = function(gid, slotIdx, baseSlot = null) {
    const defColor = gid === 'nyx_nox_nott' ? NYX_COLORS[slotIdx % 6] : POLY_COLORS[slotIdx % 6];
    const defShape = DEFAULT_SLOT_SHAPES[slotIdx % 6];
    return {
      seatIndex: slotIdx, zoneIndex: slotIdx, active: false, playerNum: null,
      name: gid === 'polyeris' ? `Zone ${slotIdx + 1}` : `Player ${slotIdx + 1}`,
      customName: '', deviceName: 'Empty', ownerPeerId: null, isHost: false, guestNum: 0,
      colorKey: baseSlot?.colorKey || defColor,
      shapeKey: normPolyShape(baseSlot?.shapeKey || defShape.shapeKey),
      orientation: baseSlot?.orientation || defShape.orientation,
      isNpc: false, npcLevel: 0
    };
  };

  proto._makeSeatDefaults = function(gid, slotIdx, ownerPeerId, deviceName, isHost, pref = null, prev = null) {
    const src = prev || pref || {};
    const defColor = gid === 'nyx_nox_nott' ? NYX_COLORS[slotIdx % 6] : POLY_COLORS[slotIdx % 6];
    const defShape = DEFAULT_SLOT_SHAPES[slotIdx % 6];
    const npcLevel = src.npcLevel !== undefined ? src.npcLevel : (src.isNpc ? 3 : 0);
    const guestNum = isHost ? 0 : (prev?.guestNum || this._allocateGuestNumber(ownerPeerId) || 1);
    return {
      seatIndex: slotIdx, zoneIndex: slotIdx, active: true, playerNum: slotIdx + 1,
      name: `Player ${slotIdx + 1}`, customName: cleanSeatName(src.customName),
      deviceName: deviceName || (isHost ? 'Host' : `Guest ${guestNum}`),
      ownerPeerId: ownerPeerId || null, isHost: !!isHost, guestNum,
      colorKey: src.colorKey || src.color || defColor,
      shapeKey: normPolyShape(src.shapeKey || defShape.shapeKey),
      orientation: src.orientation || defShape.orientation,
      isNpc: !!src.isNpc && npcLevel > 0,
      npcLevel: src.isNpc ? Math.max(1, Math.min(6, npcLevel || 3)) : 0
    };
  };

  proto._recomputeActiveSeatOwners = function() {
    const gid = this.roomGameId || this.getActiveGameId();
    const seats = this.roomSeats || [];
    const owners = [];
    let pNum = 1;
    seats.forEach((s, i) => {
      s.seatIndex = i;
      s.zoneIndex = i;
      if (s.active !== false) {
        s.playerNum = pNum++;
        s.name = `Player ${s.playerNum}`;
        s.guestNum = s.isHost ? 0 : (s.guestNum || this.getGuestNumberForPeer(s.ownerPeerId) || 1);
        owners.push(s.ownerPeerId || null);
      } else {
        s.playerNum = null;
        s.name = gid === 'polyeris' ? `Zone ${i + 1}` : `Player ${i + 1}`;
        s.guestNum = 0;
      }
    });
    this.seatOwners = owners;
  };

  proto._rebuildSeatRoster = function() {
    const gid = this.roomGameId || this.getActiveGameId();
    if (this.role !== 'host') return this.getRoomSeats();
    if (this._isMatchActive() && Array.isArray(this.seatOwners) && this.seatOwners.length > 0) {
      return this._syncLockedRoomSeats?.() || this.roomSeats;
    }

    const hostId = this.myPeerId;
    const hostMeta = this.peerMeta.get(hostId) || { name: 'Host' };
    const prevByOwner = new Map();
    (this.roomSeats || []).forEach(s => {
      if (!s || !s.ownerPeerId || s.active === false) return;
      if (!prevByOwner.has(s.ownerPeerId)) prevByOwner.set(s.ownerPeerId, []);
      prevByOwner.get(s.ownerPeerId).push(s);
    });

    const usedColors = new Set(), usedShapeKeys = new Set(), usedShapePairs = new Set();
    const trackSeat = (s) => {
      if (!s || s.active === false) return;
      if (s.colorKey) usedColors.add(s.colorKey);
      if (s.shapeKey) {
        usedShapeKeys.add(s.shapeKey);
        usedShapePairs.add(`${s.shapeKey}:${s.orientation || 'pointy'}`);
      }
    };
    const resolveFreshPref = (pref, slotIdx) => {
      const out = (pref && !pref.isFreshDefault) ? { ...pref } : { customName: '', isNpc: false, npcLevel: 0 };
      if (gid !== 'puzzle' && (!out.colorKey || usedColors.has(out.colorKey))) {
        out.colorKey = this._pickFreeRoomColor(gid, slotIdx, usedColors);
      }
      if ((!pref || pref.isFreshDefault) && gid === 'polyeris') {
        const sh = this._pickFreeRoomShape(usedShapeKeys, usedShapePairs, slotIdx);
        out.shapeKey = sh.shapeKey; out.orientation = sh.orientation;
      }
      return out;
    };

    if (gid === 'polyeris') {
      const zones = Array.from({ length: 6 }, (_, z) => this._makeGhostSeat('polyeris', z));
      const overflow = [];
      const hostPrev = prevByOwner.get(hostId) || [];
      if (hostPrev.length > 0) {
        hostPrev.forEach((ps, idx) => {
          const tIdx = (ps.zoneIndex >= 0 && ps.zoneIndex < 6 && !zones[ps.zoneIndex].active)
            ? ps.zoneIndex : zones.findIndex(z => !z.active);
          const seat = this._makeSeatDefaults('polyeris', tIdx >= 0 ? tIdx : (6 + overflow.length), hostId, hostMeta.name || 'Host', true, null, ps);
          trackSeat(seat);
          if (tIdx >= 0) zones[tIdx] = seat;
          else overflow.push(seat);
        });
      } else {
        const hostPrefs = this._collectLocalSeatPrefs('polyeris') || [];
        hostPrefs.slice(0, 6).forEach((rawPref, idx) => {
          const seat = this._makeSeatDefaults('polyeris', idx, hostId, hostMeta.name || 'Host', true, resolveFreshPref(rawPref, idx), null);
          trackSeat(seat);
          zones[idx] = seat;
        });
      }

      this.connections.forEach((_, pid) => {
        if (pid === hostId) return;
        const meta = this.peerMeta.get(pid) || {};
        if (!meta.guestNum) { meta.guestNum = this._allocateGuestNumber(pid); this.peerMeta.set(pid, meta); }
        const prevList = prevByOwner.get(pid) || [];
        const prefs = Array.isArray(meta.seatPrefs) ? meta.seatPrefs : [];
        const cnt = Math.max(0, Math.min(6, meta.localPlayerCount ?? (prefs.length || 1)));
        for (let k = 0; k < cnt; k++) {
          const prevSeat = prevList[k] || null;
          const tIdx = (prevSeat && prevSeat.zoneIndex >= 0 && prevSeat.zoneIndex < 6 && !zones[prevSeat.zoneIndex].active)
            ? prevSeat.zoneIndex : zones.findIndex(z => !z.active);
          const slotIdx = tIdx >= 0 ? tIdx : (6 + overflow.length);
          const pref = prevSeat ? null : resolveFreshPref(prefs[k] || null, slotIdx);
          const seat = this._makeSeatDefaults('polyeris', slotIdx, pid, meta.name || `Guest ${meta.guestNum}`, false, pref, prevSeat);
          trackSeat(seat);
          if (tIdx >= 0) zones[tIdx] = seat;
          else overflow.push(seat);
        }
      });

      this.roomSeats = [...zones, ...overflow];
      this._recomputeActiveSeatOwners();
      return this.roomSeats;
    }

    // Puzzle or Nyx (contiguous active seats in queue order, padded with trailing ghost slots up to 6)
    const seats = [];
    const hostPrev = prevByOwner.get(hostId) || [];
    if (hostPrev.length > 0) {
      hostPrev.forEach(prev => {
        const seat = this._makeSeatDefaults(gid, seats.length, hostId, hostMeta.name || 'Host', true, null, prev);
        trackSeat(seat);
        seats.push(seat);
      });
    } else {
      const hostPrefs = this._collectLocalSeatPrefs(gid) || [];
      hostPrefs.slice(0, 6).forEach((rawPref, idx) => {
        const seat = this._makeSeatDefaults(gid, seats.length, hostId, hostMeta.name || 'Host', true, resolveFreshPref(rawPref, idx), null);
        trackSeat(seat);
        seats.push(seat);
      });
    }

    this.connections.forEach((_, pid) => {
      if (pid === hostId) return;
      const meta = this.peerMeta.get(pid) || {};
      if (!meta.guestNum) { meta.guestNum = this._allocateGuestNumber(pid); this.peerMeta.set(pid, meta); }
      const prevList = prevByOwner.get(pid) || [];
      const prefs = Array.isArray(meta.seatPrefs) ? meta.seatPrefs : [];
      const cnt = Math.max(0, Math.min(6, meta.localPlayerCount ?? (prefs.length || 1)));
      meta.seatIndex = seats.length;
      this.peerMeta.set(pid, meta);
      for (let k = 0; k < cnt; k++) {
        const prevSeat = prevList[k] || null;
        const pref = prevSeat ? null : resolveFreshPref(prefs[k] || null, seats.length);
        const seat = this._makeSeatDefaults(gid, seats.length, pid, meta.name || `Guest ${meta.guestNum}`, false, pref, prevSeat);
        trackSeat(seat);
        seats.push(seat);
      }
    });

    while (seats.length < 6) {
      seats.push(this._makeGhostSeat(gid, seats.length));
    }

    this.roomSeats = seats;
    this._recomputeActiveSeatOwners();
    return seats;
  };

  proto.moveRoomSeat = function(fromIdx, toIdx) {
    if (this.role !== 'host' || this._isMatchActive()) return false;
    const seats = this.roomSeats;
    if (!Array.isArray(seats) || fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= seats.length || toIdx >= seats.length) {
      return false;
    }
    const tmp = seats[fromIdx];
    seats[fromIdx] = seats[toIdx];
    seats[toIdx] = tmp;
    this._recomputeActiveSeatOwners();
    this._broadcastRoster?.();
    this._notifyLobbyUpdate?.();
    return true;
  };

  proto._pickFreeRoomColor = function(gid, fallbackIdx = 0, usedOverride = null) {
    const palette = gid === 'nyx_nox_nott' ? NYX_COLORS : POLY_COLORS;
    const used = usedOverride || new Set((this.roomSeats || []).filter(s => s && s.active !== false).map(s => s.colorKey));
    return palette.find(c => !used.has(c)) || palette[fallbackIdx % palette.length];
  };

  proto._pickFreeRoomShape = function(usedKeys = null, usedPairs = null, fallbackIdx = 0) {
    let keys = usedKeys, pairs = usedPairs;
    if (!keys || !pairs) {
      keys = new Set(); pairs = new Set();
      (this.roomSeats || []).forEach(s => {
        if (s && s.active !== false && s.shapeKey) { keys.add(s.shapeKey); pairs.add(`${s.shapeKey}:${s.orientation || 'pointy'}`); }
      });
    }
    return POLY_SHAPES.find(p => !keys.has(p.shapeKey))
      || POLY_SHAPES.find(p => !pairs.has(`${p.shapeKey}:${p.orientation}`))
      || POLY_SHAPES[fallbackIdx % POLY_SHAPES.length];
  };

  proto._syncPeerCountFromSeats = function(peerId) {
    if (!peerId) return;
    const cnt = (this.roomSeats || []).filter(s => s && s.active !== false && s.ownerPeerId === peerId).length;
    const meta = this.peerMeta.get(peerId);
    if (meta) {
      meta.localPlayerCount = cnt;
      this.peerMeta.set(peerId, meta);
    }
    if (peerId === this.myPeerId && this.role === 'host') {
      this.hostLocalPlayerCount = Math.max(1, cnt);
      this.localPlayerCount = Math.max(1, cnt);
    }
  };

  proto._applyHostSeatToggle = function(actorPeerId, action, idx) {
    if (this.role !== 'host' || this._isMatchActive()) return false;
    const gid = this.roomGameId || this.getActiveGameId();
    const seats = this.roomSeats;
    if (!Array.isArray(seats) || idx < 0 || idx >= seats.length) return false;
    const target = seats[idx];
    const isActorHost = (actorPeerId === this.myPeerId);
    const activeCount = seats.filter(s => s && s.active !== false).length;

    if (action === 'activate') {
      // Host selection wins race collisions: if slot is already active or room is full, reject & re-sync
      if (target.active !== false || activeCount >= 6) {
        this._broadcastRoster?.();
        return false;
      }
      const meta = this.peerMeta.get(actorPeerId) || { name: isActorHost ? 'Host' : 'Guest' };
      if (!isActorHost && !meta.guestNum) {
        meta.guestNum = this._allocateGuestNumber(actorPeerId);
        this.peerMeta.set(actorPeerId, meta);
      }
      const freeCol = gid === 'puzzle' ? null : this._pickFreeRoomColor(gid, idx);
      const freeSh = gid === 'polyeris' ? this._pickFreeRoomShape(null, null, idx) : null;
      const pref = {
        colorKey: freeCol,
        shapeKey: freeSh?.shapeKey || target.shapeKey,
        orientation: freeSh?.orientation || target.orientation,
        isNpc: false,
        npcLevel: 0
      };
      const devName = meta.name || (isActorHost ? 'Host' : `Guest ${meta.guestNum || 1}`);

      if (gid === 'polyeris') {
        seats[idx] = this._makeSeatDefaults('polyeris', idx, actorPeerId, devName, isActorHost, pref, null);
      } else {
        const firstGhost = seats.findIndex(s => s && s.active === false);
        if (firstGhost < 0) { this._broadcastRoster?.(); return false; }
        seats[firstGhost] = this._makeSeatDefaults(gid, firstGhost, actorPeerId, devName, isActorHost, pref, null);
      }
      this._syncPeerCountFromSeats(actorPeerId);
      this._recomputeActiveSeatOwners();
      this._broadcastRoster?.();
      this._notifyLobbyUpdate?.();
      return true;
    }

    if (action === 'remove') {
      if (target.active === false) { this._broadcastRoster?.(); return false; }
      if (!isActorHost && target.ownerPeerId !== actorPeerId) return false;
      if (target.ownerPeerId === actorPeerId) {
        const ownedCount = seats.filter(s => s && s.active !== false && s.ownerPeerId === actorPeerId).length;
        if (ownedCount <= 1) return false; // A device cannot remove its own last seat
      }
      const removedOwner = target.ownerPeerId;
      if (gid === 'polyeris') {
        if (idx >= 6) seats.splice(idx, 1);
        else seats[idx] = this._makeGhostSeat('polyeris', idx, target);
      } else {
        seats.splice(idx, 1);
        while (seats.length < 6) seats.push(this._makeGhostSeat(gid, seats.length));
      }
      this._syncPeerCountFromSeats(removedOwner);
      this._recomputeActiveSeatOwners();
      this._broadcastRoster?.();
      this._notifyLobbyUpdate?.();
      return true;
    }
    return false;
  };

  proto.toggleRoomSeat = function(idx) {
    if (this._isMatchActive()) return false;
    const seats = this.roomSeats;
    if (!Array.isArray(seats) || idx < 0 || idx >= seats.length) return false;
    const target = seats[idx];
    const action = (target.active !== false) ? 'remove' : 'activate';

    if (action === 'activate') {
      const activeCount = seats.filter(s => s && s.active !== false).length;
      if (activeCount >= 6) return false;
    } else {
      const isHost = this.role === 'host';
      if (!isHost && target.ownerPeerId !== this.myPeerId) return false;
      if (target.ownerPeerId === this.myPeerId) {
        const myOwned = seats.filter(s => s && s.active !== false && s.ownerPeerId === this.myPeerId).length;
        if (myOwned <= 1) return false;
      }
    }

    if (this.role === 'host') {
      return this._applyHostSeatToggle(this.myPeerId, action, idx);
    }
    if (this.role === 'guest' && this.isConnected()) {
      this._publishRoom?.({ type: 'SEAT_TOGGLE', action, seatIndex: idx }, this.hostPeerId || '*');
      return true;
    }
    return false;
  };

  proto.toggleHostLocalSeat = function(idx) {
    return this.toggleRoomSeat(idx);
  };

  proto._handleHostSeatToggle = function(fromPeerId, msg = {}) {
    if (this.role !== 'host' || this._isMatchActive() || !fromPeerId) return;
    const idx = Number(msg.seatIndex);
    const action = msg.action === 'activate' ? 'activate' : (msg.action === 'remove' ? 'remove' : null);
    if (!action || !Number.isInteger(idx)) return;
    this._applyHostSeatToggle(fromPeerId, action, idx);
  };

  proto._applySeatEditToObj = function(seat, gid, updates = {}) {
    if (!seat) return;
    if (updates.customName !== undefined) seat.customName = cleanSeatName(updates.customName);
    if (updates.colorKey !== undefined && gid !== 'puzzle') seat.colorKey = updates.colorKey;
    if (updates.shapeKey !== undefined && gid === 'polyeris') seat.shapeKey = normPolyShape(updates.shapeKey);
    if (updates.orientation !== undefined && gid === 'polyeris') seat.orientation = updates.orientation;
    if (updates.npcLevel !== undefined && gid !== 'puzzle') {
      const lvl = Math.max(0, Math.min(6, Number(updates.npcLevel) || 0));
      seat.npcLevel = lvl;
      seat.isNpc = lvl > 0;
    }
  };

  proto.customizeRoomSeat = function(idx, updates = {}) {
    if (this._isMatchActive()) return false;
    const gid = this.roomGameId || this.getActiveGameId();
    const seat = this.roomSeats?.[idx];
    if (!seat || seat.active === false) return false;
    if (seat.ownerPeerId !== this.myPeerId && !(this.role === 'host' && !seat.ownerPeerId)) return false;

    if (this.role === 'host') {
      this._applySeatEditToObj(seat, gid, updates);
      this._broadcastRoster?.();
      this._notifyLobbyUpdate?.();
      return true;
    }
    if (this.role === 'guest' && this.isConnected()) {
      this._applySeatEditToObj(seat, gid, updates);
      this._publishRoom?.({ type: 'SEAT_CUSTOMIZE', seatIndex: idx, ...updates }, this.hostPeerId || '*');
      this._notifyLobbyUpdate?.();
      return true;
    }
    return false;
  };

  proto._handleHostSeatCustomize = function(fromPeerId, msg) {
    if (this.role !== 'host' || this._isMatchActive()) return;
    const gid = this.roomGameId || this.getActiveGameId();
    const idx = Number(msg.seatIndex);
    const seat = Number.isInteger(idx) ? this.roomSeats?.[idx] : null;
    if (!seat || seat.active === false || seat.ownerPeerId !== fromPeerId) return;
    this._applySeatEditToObj(seat, gid, msg);
    this._broadcastRoster?.();
    this._notifyLobbyUpdate?.();
  };

  proto.hasDuplicateRoomColors = function(gidOverride = null) {
    const gid = gidOverride || this.roomGameId || this.getActiveGameId();
    if (gid === 'puzzle') return false;
    const seen = new Set();
    for (const s of (this.roomSeats || [])) {
      if (!s || s.active === false) continue;
      if (seen.has(s.colorKey)) return true;
      seen.add(s.colorKey);
    }
    return false;
  };

  proto.hasDuplicateRoomShapes = function(gidOverride = null) {
    const gid = gidOverride || this.roomGameId || this.getActiveGameId();
    if (gid !== 'polyeris') return false;
    const seen = new Set();
    for (const s of (this.roomSeats || [])) {
      if (!s || s.active === false) continue;
      const key = normPolyShape(s.shapeKey);
      if (seen.has(key)) return true;
      seen.add(key);
    }
    return false;
  };
})(typeof window !== 'undefined' ? window : this);
