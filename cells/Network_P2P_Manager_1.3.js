/**
 * @fileoverview cells/Network_P2P_Manager_1.3.js - Puzzle Turn Locks, Synced Start & Drawer UI (Part 4/4)
 * @description Attaches puzzle board turn-lock hooks, synchronized online Match-Start init
 * broadcast/replay, Phase E turn-end sync trigger, Tuning Drawer P2P controls, and singleton export.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const proto = global.NetworkP2PManagerClass?.prototype;
  if (!proto) {
    console.error('[Network_P2P_Manager_1.3] Load Network_P2P_Manager_1.0.js first.');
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
    const gid = msg.gameId || this.roomGameId || 'puzzle';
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
        if (gid === 'puzzle') {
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
      if (gid === 'puzzle') menu.close(startAnimated);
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

  const instance = new global.NetworkP2PManagerClass();
  global.NetworkP2PManager = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Network_P2P_Manager', instance);
})(typeof window !== 'undefined' ? window : this);
