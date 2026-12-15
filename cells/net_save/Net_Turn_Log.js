/**
 * @fileoverview cells/Net_Turn_Log.js - Shared Turn-End Snapshot Log & 3-HB Playback (Nyx & Polyeris)
 * @description Captures lightweight Pre-End and Post-End turn snapshots for Nyx & Polyeris,
 * tracks Host's authoritative log + local lastViewedSeq for reconnect catch-up, and plays
 * queued remote turns step-by-step on orange "Next" button press with a 3-HB cross-fade.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  function deepClone(obj) {
    return obj === undefined ? undefined : JSON.parse(JSON.stringify(obj));
  }

  class NetTurnLogClass {
    constructor() {
      this.gameId = null;
      this.matchId = null;
      this.nextSeq = 1;
      this.hostLog = [];
      this.lastViewedSeq = 0;
      this.pendingQueue = [];

      this._pendingPreEnd = null;
      this._pendingMeta = null;

      this.active = false;
      this.stage = 'IDLE'; // 'IDLE' | 'TO_PRE' | 'VIEW_PRE' | 'TO_POST' | 'VIEW_POST'
      this.entry = null;
      this.fromSnap = null;
      this.toSnap = null;
      this.startMs = 0;
      this.durationMs = 1500;
      this.progress = 1.0;

      this.fadeInKeys = new Set();
      this.fadeOutItems = [];
      this.deferredTurnSnap = null;
      this._showingSnapshot = false;
    }

    reset(matchId = null, gameId = null) {
      this.gameId = gameId || this._resolveGameId();
      this.matchId = matchId;
      this.nextSeq = 1;
      this.hostLog = [];
      this.lastViewedSeq = 0;
      this.pendingQueue = [];
      this._pendingPreEnd = null;
      this._pendingMeta = null;
      this._resetPlayback();
    }

    _resetPlayback() {
      this.active = false;
      this.stage = 'IDLE';
      this.entry = null;
      this.fromSnap = null;
      this.toSnap = null;
      this.progress = 1.0;
      this.fadeInKeys.clear();
      this.fadeOutItems = [];
      this.deferredTurnSnap = null;
      this._showingSnapshot = false;
    }

    _resolveGameId() {
      const gid = global.HubGameLoader?.activeGameId;
      if (gid === 'nyx_nox_nott' || gid === 'polyeris') return gid;
      if (global.PolyerisState?.gameStarted) return 'polyeris';
      if (global.NyxState?.matchStarted) return 'nyx_nox_nott';
      return this.gameId || 'nyx_nox_nott';
    }

    _getFadeDurationMs() {
      const h3Sec = global.H_TIMING?.THREE_BEATS_SEC ?? (3 * Math.pow(12, 8) / 1420405751.768);
      return Math.max(250, Math.round(h3Sec * 1000));
    }

    hasPendingEntries() {
      return this.pendingQueue.length > 0;
    }

    getPendingCount() {
      return this.pendingQueue.length;
    }

    exportState() {
      return {
        gameId: this.gameId,
        matchId: this.matchId,
        nextSeq: this.nextSeq,
        lastViewedSeq: this.lastViewedSeq,
        hostLog: deepClone(this.hostLog)
      };
    }

    importState(data) {
      if (!data) return;
      if (data.gameId) this.gameId = data.gameId;
      this.matchId = data.matchId ?? this.matchId;
      this.nextSeq = Math.max(1, Number(data.nextSeq) || ((data.hostLog?.length || 0) + 1));
      this.lastViewedSeq = Number(data.lastViewedSeq) || 0;
      this.hostLog = Array.isArray(data.hostLog) ? deepClone(data.hostLog) : [];
      this.pendingQueue = [];
      this._resetPlayback();
    }

    captureSnapshot(kind = 'POST_END', gameId = null) {
      const gid = gameId || this._resolveGameId();
      if (gid === 'nyx_nox_nott') {
        const nyx = global.NyxState;
        if (!nyx) return null;
        const tiles = [];
        nyx.board.forEach((t, k) => {
          if (t && t.owner !== null) tiles.push([k, t.owner, t.color]);
        });
        return {
          kind, gameId: gid,
          turnNumber: nyx.turnNumber || 1,
          round: nyx.round || 1,
          activePlayerIndex: nyx.activePlayerIndex || 0,
          gameOver: !!nyx.gameOver,
          winner: deepClone(nyx.winner),
          lastMove: deepClone(nyx.lastMove),
          players: (nyx.players || []).map(p => ({ id: p.id, captures: p.captures || 0, movesPlayed: p.movesPlayed || 0, eliminated: !!p.eliminated })),
          tiles
        };
      }
      if (gid === 'polyeris') {
        const st = global.PolyerisState;
        if (!st) return null;
        const cells = [];
        st.board.forEach((cell, k) => {
          if (cell && (cell.piece || cell.bard)) {
            cells.push([k, deepClone(cell.piece), deepClone(cell.bard)]);
          }
        });
        return {
          kind, gameId: gid,
          turnNumber: st.turnNumber || 1,
          turnCursor: st.turnCursor || 0,
          gameOver: !!st.gameOver,
          winnerSlot: st.winnerSlot ?? null,
          endReason: st.endReason || null,
          lastMove: deepClone(st.lastMove),
          zoneOwners: deepClone(st.zoneOwners),
          players: (st.players || []).map(p => ({
            slotIdx: p.slotIdx, points: p.points || 0, eliminated: !!p.eliminated,
            inCheck: !!p.inCheck, kingMigrated: !!p.kingMigrated
          })),
          cells
        };
      }
      return null;
    }

    applySnapshot(snap) {
      if (!snap) return false;
      const gid = snap.gameId || this._resolveGameId();
      if (gid === 'nyx_nox_nott') {
        const nyx = global.NyxState;
        if (!nyx) return false;
        nyx.board.forEach(t => { if (t) { t.owner = null; t.color = null; } });
        (snap.tiles || []).forEach(([k, owner, color]) => {
          const t = nyx.board.get(k);
          if (t) { t.owner = owner; t.color = color; }
        });
        (snap.players || []).forEach(sp => {
          const p = nyx.players.find(x => x.id === sp.id);
          if (p) {
            p.captures = sp.captures || 0;
            p.movesPlayed = sp.movesPlayed || 0;
            if (sp.eliminated !== undefined) p.eliminated = !!sp.eliminated;
          }
        });
        if (typeof snap.activePlayerIndex === 'number') nyx.activePlayerIndex = snap.activePlayerIndex;
        if (typeof snap.turnNumber === 'number') nyx.turnNumber = snap.turnNumber;
        if (typeof snap.round === 'number') nyx.round = snap.round;
        nyx.gameOver = !!snap.gameOver;
        nyx.winner = deepClone(snap.winner || null);
        nyx.lastMove = deepClone(snap.lastMove || null);
        global.NyxMenuAndHUD?.syncAll?.();
        return true;
      }
      if (gid === 'polyeris') {
        const st = global.PolyerisState;
        if (!st) return false;
        st.board.clear();
        (snap.cells || []).forEach(([k, piece, bard]) => {
          st.board.set(k, { piece: deepClone(piece), bard: deepClone(bard) });
        });
        (snap.players || []).forEach(sp => {
          const p = st.players.find(x => x.slotIdx === sp.slotIdx);
          if (p) {
            p.points = sp.points || 0;
            p.eliminated = !!sp.eliminated;
            p.inCheck = !!sp.inCheck;
            p.kingMigrated = !!sp.kingMigrated;
          }
        });
        if (Array.isArray(snap.zoneOwners)) st.zoneOwners = deepClone(snap.zoneOwners);
        if (typeof snap.turnCursor === 'number') st.turnCursor = snap.turnCursor;
        if (typeof snap.turnNumber === 'number') st.turnNumber = snap.turnNumber;
        st.gameOver = !!snap.gameOver;
        st.winnerSlot = snap.winnerSlot ?? null;
        st.endReason = snap.endReason || null;
        st.lastMove = deepClone(snap.lastMove || null);
        global.PolyerisRenderer?.clearSelection?.();
        global.PolyerisMenuAndHUD?.syncAll?.();
        return true;
      }
      return false;
    }

    beginTurnCapture(gameId = null, preSnapOverride = null) {
      const gid = gameId || this._resolveGameId();
      this.gameId = gid;
      const net = global.NetworkP2PManager;
      const adapter = net?.getActiveGameAdapter?.(gid);
      this._pendingMeta = {
        gameId: gid,
        playerIndex: adapter?.getActivePlayerIndex?.() || 0,
        turnNumber: adapter?.stateObj?.()?.turnNumber || 1
      };
      this._pendingPreEnd = preSnapOverride || this.captureSnapshot('PRE_END', gid);
      return this._pendingPreEnd;
    }

    finalizeTurnCapture(gameId = null, nextPlayerIndex = 0, nextTurnNumber = 1) {
      const gid = gameId || this.gameId || this._resolveGameId();
      const post = this.captureSnapshot('POST_END', gid);
      if (!post) { this._pendingPreEnd = null; this._pendingMeta = null; return null; }
      const pre = this._pendingPreEnd || deepClone(post);
      const seq = this.nextSeq++;
      const entry = {
        seq,
        gameId: gid,
        playerIndex: this._pendingMeta?.playerIndex ?? 0,
        round: this._pendingMeta?.turnNumber ?? 1,
        nextPlayerIndex,
        nextRound: nextTurnNumber,
        preEnd: pre,
        postEnd: post
      };
      this._pendingPreEnd = null;
      this._pendingMeta = null;
      this.hostLog.push(entry);
      if (gid !== 'polyeris' && this.hostLog.length > 240) this.hostLog.shift();
      this.lastViewedSeq = Math.max(this.lastViewedSeq, seq);
      return entry;
    }

    recordNyxMove(move, playerIndex = 0, round = 1, nextPlayerIndex = 0, nextRound = 1) {
      if (!move) return null;
      this.gameId = 'nyx_nox_nott';
      const seq = this.nextSeq++;
      const entry = {
        seq, gameId: 'nyx_nox_nott', playerIndex, round, nextPlayerIndex, nextRound,
        move: deepClone(move)
      };
      this.hostLog.push(entry);
      if (this.hostLog.length > 240) this.hostLog.shift();
      this.lastViewedSeq = Math.max(this.lastViewedSeq, seq);
      return entry;
    }

    recordPolyerisAction(action, playerIndex = 0, round = 1, nextPlayerIndex = 0, nextRound = 1) {
      if (!action) return null;
      this.gameId = 'polyeris';
      const seq = this.nextSeq++;
      const entry = {
        seq, gameId: 'polyeris', playerIndex, round, nextPlayerIndex, nextRound,
        action: deepClone(action)
      };
      this.hostLog.push(entry);
      this.lastViewedSeq = Math.max(this.lastViewedSeq, seq);
      return entry;
    }

    appendHostEntry(entry) {
      if (!entry || typeof entry.seq !== 'number') return;
      if (!this.hostLog.some(e => e.seq === entry.seq)) {
        this.hostLog.push(deepClone(entry));
        this.hostLog.sort((a, b) => a.seq - b.seq);
        if (entry.gameId !== 'polyeris' && this.hostLog.length > 240) this.hostLog.shift();
      }
      this.nextSeq = Math.max(this.nextSeq, entry.seq + 1);
    }

    mergeHostLogFromHandoff(data, opts = {}) {
      if (!data || typeof data !== 'object') return 0;
      if (data.gameId) this.gameId = data.gameId;
      if (data.matchId && !this.matchId) this.matchId = data.matchId;
      const incoming = Array.isArray(data.hostLog) ? data.hostLog : [];
      let maxSeq = 0;
      for (let i = 0; i < incoming.length; i++) {
        const e = incoming[i];
        if (!e || typeof e.seq !== 'number') continue;
        if (e.seq > maxSeq) maxSeq = e.seq;
        if (!opts.seqOnly) this.appendHostEntry(e);
      }
      const dataNext = Number(data.nextSeq) || 1;
      const localMax = this.hostLog.reduce((m, e) => Math.max(m, e?.seq || 0), 0);
      this.nextSeq = Math.max(this.nextSeq, dataNext, maxSeq + 1, localMax + 1, (this.lastViewedSeq || 0) + 1);
      if (opts.enqueueMissing && incoming.length > 0) {
        return this.enqueueIncomingEntries(incoming);
      }
      return 0;
    }

    getEntriesAfter(afterSeq = 0) {
      const base = Number(afterSeq) || 0;
      return this.hostLog.filter(e => e && e.seq > base).map(deepClone);
    }

    enqueueIncomingEntries(entries = []) {
      if (!Array.isArray(entries) || entries.length === 0) return 0;
      let added = 0;
      const seen = new Set(this.pendingQueue.map(e => e.seq));
      if (this.entry?.seq) seen.add(this.entry.seq);
      entries.forEach((e) => {
        if (!e || typeof e.seq !== 'number') return;
        this.nextSeq = Math.max(this.nextSeq, e.seq + 1);
        if (e.seq > this.lastViewedSeq && !seen.has(e.seq)) {
          seen.add(e.seq);
          this.pendingQueue.push(deepClone(e));
          added++;
        }
      });
      this.pendingQueue.sort((a, b) => a.seq - b.seq);
      return added;
    }

    shiftNextEntry() {
      return this.pendingQueue.length > 0 ? this.pendingQueue.shift() : null;
    }

    _itemMap(snap) {
      const map = new Map();
      if (!snap) return map;
      if (snap.gameId === 'nyx_nox_nott' || Array.isArray(snap.tiles)) {
        (snap.tiles || []).forEach(([k, owner, color]) => map.set(k, { key: k, sig: `${owner}:${color}`, data: { key: k, owner, color } }));
      } else if (snap.gameId === 'polyeris' || Array.isArray(snap.cells)) {
        (snap.cells || []).forEach(([k, piece, bard]) => {
          const sig = JSON.stringify([piece?.id, piece?.type, piece?.owner, piece?.tombStone, bard?.id, bard?.owner]);
          map.set(k, { key: k, sig, data: { key: k, piece, bard } });
        });
      }
      return map;
    }

    _computeDiff(fromSnap, toSnap) {
      this.fadeInKeys.clear();
      this.fadeOutItems = [];
      const a = this._itemMap(fromSnap);
      const b = this._itemMap(toSnap);
      b.forEach((v, k) => {
        const prev = a.get(k);
        if (!prev || prev.sig !== v.sig) this.fadeInKeys.add(k);
      });
      a.forEach((v, k) => {
        const next = b.get(k);
        if (!next || next.sig !== v.sig) this.fadeOutItems.push(v.data);
      });
    }

    _areDistinct(a, b) {
      if (!a || !b) return false;
      const mA = this._itemMap(a);
      const mB = this._itemMap(b);
      if (mA.size !== mB.size) return true;
      for (const [k, v] of mA.entries()) {
        if (mB.get(k)?.sig !== v.sig) return true;
      }
      return false;
    }

    _beginFade(fromSnap, toSnap, stageName) {
      if (!toSnap) return false;
      this.active = true;
      this._showingSnapshot = true;
      this.stage = stageName;
      this.fromSnap = fromSnap;
      this.toSnap = toSnap;
      this.startMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      this.durationMs = this._getFadeDurationMs();
      this.progress = 0.0;
      this.applySnapshot(toSnap);
      this._computeDiff(fromSnap, toSnap);
      return true;
    }

    _finishCaughtUp() {
      const targetSnap = this.deferredTurnSnap;
      this.active = false;
      this._showingSnapshot = false;
      this.stage = 'IDLE';
      this.entry = null;
      this.fromSnap = null;
      this.toSnap = null;
      this.progress = 1.0;
      this.fadeInKeys.clear();
      this.fadeOutItems = [];
      this.deferredTurnSnap = null;

      const net = global.NetworkP2PManager;
      if (targetSnap) {
        net?._applyRemoteStateSync?.(targetSnap, null, 'LOG_CATCHUP', this.lastViewedSeq, null, this.lastViewedSeq);
      } else {
        net?.getActiveGameAdapter?.()?.refreshUI?.();
      }
      global.AudioSynth?.playConfirm?.();
    }

    _beginNyxMoveReplay(next) {
      this.active = true;
      this._showingSnapshot = false;
      this.stage = 'NYX_MOVE';
      this.entry = next;
      this.fadeInKeys.clear();
      this.fadeOutItems = [];
      const ren = global.NyxRenderer;
      if (ren && typeof ren.playRemoteTurnMove === 'function') {
        ren.playRemoteTurnMove(next, () => this._onNyxMoveReplayDone(next));
        global.NyxMenuAndHUD?.syncAll?.();
        return true;
      }
      this._onNyxMoveReplayDone(next);
      return true;
    }

    _onNyxMoveReplayDone(doneEntry) {
      if (this.entry !== doneEntry) return;
      this.lastViewedSeq = Math.max(this.lastViewedSeq, doneEntry?.seq || 0);
      this.active = false;
      this.stage = 'IDLE';
      this.entry = null;
      if (!this.hasPendingEntries()) {
        this._finishCaughtUp();
      } else {
        global.NetworkP2PManager?.getActiveGameAdapter?.()?.refreshUI?.();
      }
    }

    _beginPolyerisMoveReplay(next) {
      this.active = true;
      this._showingSnapshot = false;
      this.stage = 'POLYERIS_MOVE';
      this.entry = next;
      this.fadeInKeys.clear();
      this.fadeOutItems = [];
      const ren = global.PolyerisRenderer;
      if (ren && typeof ren.playRemoteTurnAction === 'function') {
        ren.playRemoteTurnAction(next, () => this._onPolyerisMoveReplayDone(next));
        global.PolyerisMenuAndHUD?.syncAll?.();
        return true;
      }
      this._onPolyerisMoveReplayDone(next);
      return true;
    }

    _onPolyerisMoveReplayDone(doneEntry) {
      if (this.entry !== doneEntry) return;
      this.lastViewedSeq = Math.max(this.lastViewedSeq, doneEntry?.seq || 0);
      this.active = false;
      this.stage = 'IDLE';
      this.entry = null;
      if (!this.hasPendingEntries()) {
        this._finishCaughtUp();
      } else {
        global.NetworkP2PManager?.getActiveGameAdapter?.()?.refreshUI?.();
      }
    }

    advanceOrSkip() {
      if (this.active && this.stage === 'NYX_MOVE') {
        global.NyxTurnFX?.fastForwardTurnFX?.();
        return true;
      }
      if (this.active && this.stage === 'POLYERIS_MOVE') {
        global.PolyerisTurnFX?.fastForwardTurnFX?.();
        return true;
      }
      if (!this.active) {
        const next = this.shiftNextEntry();
        if (!next) { this._finishCaughtUp(); return false; }
        if (next.gameId === 'nyx_nox_nott' && next.move) {
          return this._beginNyxMoveReplay(next);
        }
        if (next.gameId === 'polyeris' && next.action) {
          return this._beginPolyerisMoveReplay(next);
        }
        this.entry = next;
        const cur = this.captureSnapshot('VIEW', next.gameId);
        const first = next.preEnd || next.postEnd;
        return this._beginFade(cur, first, next.preEnd ? 'TO_PRE' : 'TO_POST');
      }

      if (this.stage === 'TO_PRE' || this.stage === 'VIEW_PRE') {
        const curSnap = this.toSnap;
        const hasPost = this._areDistinct(this.entry?.preEnd, this.entry?.postEnd);
        if (hasPost) {
          return this._beginFade(curSnap, this.entry.postEnd, 'TO_POST');
        }
        this.lastViewedSeq = Math.max(this.lastViewedSeq, this.entry?.seq || 0);
        if (this.hasPendingEntries()) {
          const next = this.shiftNextEntry();
          this.entry = next;
          return this._beginFade(curSnap, next.preEnd || next.postEnd, next.preEnd ? 'TO_PRE' : 'TO_POST');
        }
        this._finishCaughtUp();
        return true;
      }

      if (this.stage === 'TO_POST' || this.stage === 'VIEW_POST') {
        const curSnap = this.toSnap;
        this.lastViewedSeq = Math.max(this.lastViewedSeq, this.entry?.seq || 0);
        if (this.hasPendingEntries()) {
          const next = this.shiftNextEntry();
          this.entry = next;
          return this._beginFade(curSnap, next.preEnd || next.postEnd, next.preEnd ? 'TO_PRE' : 'TO_POST');
        }
        this._finishCaughtUp();
        return true;
      }
      return false;
    }

    update() {
      if (!this.active) return;
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (this.stage === 'TO_PRE' || this.stage === 'TO_POST') {
        this.progress = Math.max(0, Math.min(1, (now - this.startMs) / Math.max(1, this.durationMs)));
        if (this.progress >= 1) {
          this.progress = 1.0;
          this.fadeInKeys.clear();
          this.fadeOutItems = [];
          if (this.stage === 'TO_PRE') {
            if (this._areDistinct(this.entry?.preEnd, this.entry?.postEnd)) {
              this.stage = 'VIEW_PRE';
            } else {
              this.stage = 'VIEW_POST';
              this.lastViewedSeq = Math.max(this.lastViewedSeq, this.entry?.seq || 0);
            }
          } else {
            this.stage = 'VIEW_POST';
            this.lastViewedSeq = Math.max(this.lastViewedSeq, this.entry?.seq || 0);
          }
          global.NetworkP2PManager?.getActiveGameAdapter?.()?.refreshUI?.();
        }
      }
    }

    getTileAlpha(key) {
      if (!this.active || (this.stage !== 'TO_PRE' && this.stage !== 'TO_POST')) return 1.0;
      return this.fadeInKeys.has(key) ? this.progress : 1.0;
    }

    getOutAlpha() {
      if (!this.active || (this.stage !== 'TO_PRE' && this.stage !== 'TO_POST')) return 0;
      return Math.max(0, 1.0 - this.progress);
    }
  }

  const instance = new NetTurnLogClass();
  global.NetTurnLogClass = NetTurnLogClass;
  global.NetTurnLog = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Net_Turn_Log', instance);
})(typeof window !== 'undefined' ? window : this);
