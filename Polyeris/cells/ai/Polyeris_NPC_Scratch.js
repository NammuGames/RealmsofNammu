/**
 * @fileoverview Polyeris/cells/Polyeris_NPC_Scratch.js - Zero-GC Reversible Scratch Board
 * @description Syncs live PolyerisState once per NPC turn into preallocated typed arrays so SEE,
 * before-vs-after path analysis, and 2-ply/3-ply search run in O(1) without mutating live state.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const G = global.PolyerisNPCGeo;
  if (!G) {
    console.error('[Polyeris_NPC_Scratch] PolyerisNPCGeo not found. Load Polyeris_NPC_Geo.js first.');
    return;
  }
  const { EMPTY, PAWN, BARD, KNIGHT, LANCE, ROOK, WITCH, MAGE, QUEEN, KING, RECRUIT_COSTS, PIECE_NAMES, NAME_TO_PIECE } = G;

  class PolyerisNPCScratchBoard {
    constructor() {
      this.geo = G.getGeo(true);
      this.rules = {
        fullBoard: true, recruiting: true, enPassant: true, forwardLongDiagonals: true,
        fairyPieces: true, promotionMode: 0, queenSuccession: true, kingMigration: true, tombStoning: true
      };
      this.owner = new Int8Array(235); this.piece = new Uint8Array(235);
      this.bard = new Uint8Array(235); this.tomb = new Uint8Array(235); this.moved = new Uint8Array(235);
      this.active = new Uint8Array(6); this.eliminated = new Uint8Array(6); this.homeZone = new Int8Array(6);
      this.kingTile = new Int16Array(6); this.points = new Int16Array(6);
      this.queenCount = new Uint8Array(6); this.inCheck = new Uint8Array(6);
      this.zoneState = new Uint8Array(6); this.zoneOwner = new Int8Array(6);
      this.turnOrder = new Int8Array(6); this.playerCount = 2; this.turnCursor = 0;
      this.quietTurns = 0; this.pendingRescueSlot = -1;
      this.lastFrom = new Int16Array(6); this.lastTo = new Int16Array(6); this.recentTo = new Int16Array(18);
      this.epOwner = -1; this.epTarget = -1; this.epSkip0 = -1; this.epSkip1 = -1;

      this._undoStack = Array.from({ length: 12 }, () => ({
        nTiles: 0, tIdx: new Int16Array(6), tOwn: new Int8Array(6), tPce: new Uint8Array(6),
        tBrd: new Uint8Array(6), tTmb: new Uint8Array(6), tMov: new Uint8Array(6),
        slot: 0, oldHome: 0, oldKing: -1, oldPts: 0, oldQueen: 0, oldQueenTgt: -1,
        oldZ0: -1, oldZS0: 0, oldZO0: -1, oldZ1: -1, oldZS1: 0, oldZO1: -1,
        nReact: 0, reactTiles: new Int16Array(24), reactOldOwn: new Int8Array(24),
        epOwner: -1, epTarget: -1, epSkip0: -1, epSkip1: -1
      }));
      this._undoSp = 0;
    }

    syncFromLiveState(state) {
      const s = state.settings || {};
      const full = state.isFullBoard ? state.isFullBoard() : (s.fullBoard !== false);
      this.rules.fullBoard = full;
      this.rules.recruiting = !!s.recruiting;
      this.rules.enPassant = !!s.enPassant;
      this.rules.forwardLongDiagonals = !!s.forwardLongDiagonals;
      this.rules.fairyPieces = !!s.fairyPieces;
      this.rules.promotionMode = s.promotionMode === 'normal' ? 1 : 0;
      this.rules.queenSuccession = !!s.queenSuccession;
      this.rules.kingMigration = !!s.kingMigration;
      this.rules.tombStoning = !!s.tombStoning;
      this.geo = G.getGeo(full);

      this.owner.fill(-1); this.piece.fill(0); this.bard.fill(0); this.tomb.fill(0); this.moved.fill(0);
      this.active.fill(0); this.eliminated.fill(0); this.homeZone.fill(-1); this.kingTile.fill(-1);
      this.points.fill(0); this.queenCount.fill(0); this.inCheck.fill(0);
      this.zoneState.fill(0); this.zoneOwner.fill(-1);
      this.lastFrom.fill(-1); this.lastTo.fill(-1); this.recentTo.fill(-1);
      this._undoSp = 0;

      const order = state.turnOrder || [];
      this.playerCount = Math.min(6, order.length);
      for (let i = 0; i < this.playerCount; i++) this.turnOrder[i] = order[i];
      this.turnCursor = state.syncTurnCursorFromTurnNumber ? state.syncTurnCursorFromTurnNumber() : (state.turnCursor || 0);

      for (let i = 0; i < (state.players || []).length; i++) {
        const p = state.players[i];
        if (!p || p.slotIdx < 0 || p.slotIdx >= 6) continue;
        const sl = p.slotIdx;
        this.active[sl] = 1;
        this.eliminated[sl] = p.eliminated ? 1 : 0;
        this.homeZone[sl] = (typeof p.homeZone === 'number') ? p.homeZone : sl;
        this.points[sl] = p.points || 0;
        this.inCheck[sl] = p.inCheck ? 1 : 0;
      }

      for (let z = 0; z < 6; z++) {
        const zi = state.zoneOwners?.[z];
        if (!zi || zi.state === 'neutral') { this.zoneState[z] = 0; this.zoneOwner[z] = -1; }
        else if (zi.state === 'eliminated') { this.zoneState[z] = 2; this.zoneOwner[z] = (zi.ownerSlot ?? -1); }
        else { this.zoneState[z] = 1; this.zoneOwner[z] = (zi.ownerSlot ?? -1); }
      }

      const k2i = this.geo.keyToIdx;
      state.board.forEach((cell, key) => {
        if (!cell?.piece) return;
        const idx = k2i.get(key);
        if (idx === undefined) return;
        const pt = NAME_TO_PIECE[cell.piece.type] || EMPTY;
        if (pt === EMPTY) return;
        const own = cell.piece.owner;
        const isTmb = cell.piece.tombStone ? 1 : 0;
        this.owner[idx] = own;
        this.piece[idx] = pt;
        this.bard[idx] = (cell.bard && !cell.bard.tombStone) ? 1 : (cell.bard && isTmb ? 1 : 0);
        this.tomb[idx] = isTmb;
        this.moved[idx] = cell.piece.hasMoved ? 1 : 0;
        if (!isTmb && own >= 0 && own < 6) {
          if (pt === KING) this.kingTile[own] = idx;
          if (pt === QUEEN) this.queenCount[own]++;
        }
      });

      this.pendingRescueSlot = (state.pendingEmergencyRescue && typeof state.pendingEmergencyRescue.ownerSlot === 'number')
        ? state.pendingEmergencyRescue.ownerSlot : -1;

      const ep = state.enPassantTarget;
      if (ep && ep.targetKey && k2i.has(ep.targetKey)) {
        const skips = Array.isArray(ep.skipKeys) && ep.skipKeys.length ? ep.skipKeys : (ep.skipKey ? [ep.skipKey] : []);
        this.epOwner = typeof ep.ownerSlot === 'number' ? ep.ownerSlot : -1;
        this.epTarget = k2i.get(ep.targetKey);
        this.epSkip0 = skips[0] && k2i.has(skips[0]) ? k2i.get(skips[0]) : -1;
        this.epSkip1 = skips[1] && k2i.has(skips[1]) ? k2i.get(skips[1]) : -1;
      } else {
        this.epOwner = -1; this.epTarget = -1; this.epSkip0 = -1; this.epSkip1 = -1;
      }

      const paths = state.pastMovePaths || [];
      for (let i = 0; i < paths.length; i++) {
        const e = paths[i];
        if (!e || e.isRecruit || !Array.isArray(e.tiles) || e.tiles.length < 2) continue;
        const sl = e.ownerSlot;
        if (sl >= 0 && sl < 6) {
          const f = k2i.get(e.tiles[0]), t = k2i.get(e.tiles[e.tiles.length - 1]);
          if (f !== undefined && t !== undefined) {
            this.lastFrom[sl] = f; this.lastTo[sl] = t;
            const rb = sl * 3;
            this.recentTo[rb + 2] = this.recentTo[rb + 1];
            this.recentTo[rb + 1] = this.recentTo[rb];
            this.recentTo[rb] = t;
          }
        }
      }
      const entries = state.flipBook?.entries || [];
      let qt = 0;
      const cap = Math.max(40, this.playerCount * 15);
      for (let i = entries.length - 1; i >= 0 && qt < cap; i--) {
        const ent = entries[i];
        if (!ent) continue;
        if (ent.s && ent.s.length > 0) break;
        qt++;
      }
      this.quietTurns = qt;
      return this;
    }

    isSquareAttackedBy(t, attacker) {
      if (t < 0 || !this.active[attacker] || this.eliminated[attacker]) return false;
      const geo = this.geo, N = geo.N, own = this.owner, pce = this.piece, brd = this.bard, tmb = this.tomb;
      const adj = geo.adjStep, diag = geo.diagStep, kn = geo.knightNext;
      const z = this.homeZone[attacker], diagBlk = this.rules.forwardLongDiagonals ? 0 : geo.fwdBackDiagMask[z];

      for (let d = 0; d < 6; d++) {
        let cur = adj[t * 6 + d], dist = 1;
        while (cur >= 0) {
          const p = pce[cur];
          if (p !== EMPTY) {
            if (!tmb[cur] && own[cur] === attacker && (p === ROOK || p === MAGE || p === QUEEN || (dist === 1 && p === KING))) return true;
            break;
          }
          cur = adj[cur * 6 + d]; dist++;
        }
        const allowLong = (diagBlk & (1 << d)) === 0;
        cur = diag[t * 6 + d]; dist = 1;
        while (cur >= 0) {
          const p = pce[cur];
          if (p !== EMPTY) {
            if (!tmb[cur] && own[cur] === attacker && ((dist === 1 && p === KING) || (allowLong && (p === LANCE || p === WITCH || p === QUEEN)))) return true;
            break;
          }
          if (!allowLong) break;
          cur = diag[cur * 6 + d]; dist++;
        }
      }
      const kBase = t * 12;
      for (let k = 0; k < 12; k++) {
        const cur = kn[kBase + k];
        if (cur >= 0 && !tmb[cur] && own[cur] === attacker) {
          const p = pce[cur];
          if (p === KNIGHT || p === WITCH || p === MAGE) return true;
        }
      }
      const rev = geo.revFwdStep;
      const isPB = (idx) => idx >= 0 && !tmb[idx] && own[idx] === attacker && (pce[idx] === PAWN || pce[idx] === BARD || brd[idx] === 1);
      const rb = (z * N + t) * 2, s1L = rev[rb], s1R = rev[rb + 1];
      if (isPB(s1L) || isPB(s1R)) return true;
      if (s1L >= 0 && pce[s1L] === EMPTY) { const b2 = (z * N + s1L) * 2; if (isPB(rev[b2]) || isPB(rev[b2 + 1])) return true; }
      if (s1R >= 0 && pce[s1R] === EMPTY) { const b2 = (z * N + s1R) * 2; if (isPB(rev[b2]) || isPB(rev[b2 + 1])) return true; }
      return false;
    }

    isSquareAttackedByAnyEnemy(t, slot) {
      for (let i = 0; i < this.playerCount; i++) {
        const opp = this.turnOrder[i];
        if (opp !== slot && !this.eliminated[opp] && this.isSquareAttackedBy(t, opp)) return true;
      }
      return false;
    }

    isKingInCheck(slot) { const kt = this.kingTile[slot]; return kt >= 0 && this.isSquareAttackedByAnyEnemy(kt, slot); }

    _saveTile(rec, ti) {
      for (let i = 0; i < rec.nTiles; i++) if (rec.tIdx[i] === ti) return;
      const k = rec.nTiles++;
      rec.tIdx[k] = ti; rec.tOwn[k] = this.owner[ti]; rec.tPce[k] = this.piece[ti];
      rec.tBrd[k] = this.bard[ti]; rec.tTmb[k] = this.tomb[ti]; rec.tMov[k] = this.moved[ti];
    }

    makeMove(slot, from, to, meta, extra) {
      const rec = this._undoStack[this._undoSp++];
      rec.nTiles = 0; rec.nReact = 0; rec.slot = slot; rec.oldQueenTgt = -1;
      rec.oldHome = this.homeZone[slot]; rec.oldKing = this.kingTile[slot];
      rec.oldPts = this.points[slot]; rec.oldQueen = this.queenCount[slot];
      rec.oldZ0 = -1; rec.oldZ1 = -1;
      rec.epOwner = this.epOwner; rec.epTarget = this.epTarget; rec.epSkip0 = this.epSkip0; rec.epSkip1 = this.epSkip1;

      const pType = meta & 15, mode = (meta >> 4) & 3;
      const isEP = (meta & 128) !== 0, isJoin = (meta & 256) !== 0, isCastle = (meta & 512) !== 0;
      const isRecruit = (meta & 2048) !== 0, promoType = (meta >> 13) & 15;
      const oldQueenTgt = (to >= 0 && this.piece[to] === QUEEN && this.owner[to] !== slot) ? this.owner[to] : -1;

      if (isRecruit) {
        this._saveTile(rec, to);
        this.points[slot] -= RECRUIT_COSTS[pType];
        if (pType === BARD && this.piece[to] !== EMPTY && !this.bard[to]) this.bard[to] = 1;
        else {
          this.owner[to] = slot; this.piece[to] = pType; this.bard[to] = 0; this.tomb[to] = 0; this.moved[to] = 1;
          if (pType === KING) this.kingTile[slot] = to;
          if (pType === QUEEN) this.queenCount[slot]++;
        }
        return rec;
      }

      if (isCastle) {
        const kf = extra & 255, kt = (extra >> 8) & 255;
        this._saveTile(rec, from); this._saveTile(rec, to); this._saveTile(rec, kf); this._saveTile(rec, kt);
        const rBrd = (mode === 1) ? this.bard[from] : 0, kBrd = this.bard[kf];
        if (mode === 2 && this.bard[from]) { this.piece[from] = BARD; this.bard[from] = 0; this.moved[from] = 1; }
        else { this.owner[from] = -1; this.piece[from] = EMPTY; this.bard[from] = 0; this.moved[from] = 0; }
        this.owner[kf] = -1; this.piece[kf] = EMPTY; this.bard[kf] = 0; this.moved[kf] = 0;
        this.owner[to] = slot; this.piece[to] = ROOK; this.bard[to] = rBrd; this.tomb[to] = 0; this.moved[to] = 1;
        this.owner[kt] = slot; this.piece[kt] = KING; this.bard[kt] = kBrd; this.tomb[kt] = 0; this.moved[kt] = 1;
        this.kingTile[slot] = kt;
        return rec;
      }

      this._saveTile(rec, from); this._saveTile(rec, to);
      const srcPce = this.piece[from], srcBrd = this.bard[from];
      if (isEP && extra >= 0) {
        this._saveTile(rec, extra);
        if (this.bard[extra]) this.bard[extra] = 0;
        else if (this.piece[extra] !== EMPTY) { this.owner[extra] = -1; this.piece[extra] = EMPTY; this.bard[extra] = 0; this.moved[extra] = 0; }
      } else if (!isJoin && this.piece[to] !== EMPTY && oldQueenTgt >= 0 && this.queenCount[oldQueenTgt] > 0) {
        this.queenCount[oldQueenTgt]--;
      }

      const movingPiece = (mode === 3) ? BARD : srcPce, movingBard = (mode === 1) ? srcBrd : 0;
      if (mode === 2 && srcBrd) { this.piece[from] = BARD; this.bard[from] = 0; this.moved[from] = 1; }
      else if (mode === 3) this.bard[from] = 0;
      else { this.owner[from] = -1; this.piece[from] = EMPTY; this.bard[from] = 0; this.moved[from] = 0; }

      if (isJoin) {
        if (movingPiece === BARD) this.bard[to] = 1;
        else { this.piece[to] = movingPiece; this.bard[to] = 1; this.moved[to] = 1; }
      } else {
        const finalType = (promoType > 0 && !movingBard) ? promoType : movingPiece;
        if (finalType === QUEEN && movingPiece !== QUEEN) this.queenCount[slot]++;
        this.owner[to] = slot; this.piece[to] = finalType; this.bard[to] = movingBard; this.tomb[to] = 0; this.moved[to] = 1;
        if (finalType === KING) {
          this.kingTile[slot] = to;
          if (this.rules.kingMigration) this._applyKingMigration(slot, to, rec);
        }
      }
      rec.oldQueenTgt = oldQueenTgt;
      return rec;
    }

    _applyKingMigration(slot, to, rec) {
      const z = this.geo.tileZone[to];
      if (z < 0 || this.homeZone[slot] === z || this.zoneState[z] === 1) return;
      const oldZ = this.homeZone[slot];
      rec.oldZ0 = oldZ; rec.oldZS0 = oldZ >= 0 ? this.zoneState[oldZ] : 0; rec.oldZO0 = oldZ >= 0 ? this.zoneOwner[oldZ] : -1;
      rec.oldZ1 = z; rec.oldZS1 = this.zoneState[z]; rec.oldZO1 = this.zoneOwner[z];
      if (oldZ >= 0 && this.zoneOwner[oldZ] === slot) { this.zoneState[oldZ] = 0; this.zoneOwner[oldZ] = -1; }
      if (this.zoneState[z] === 2 && this.zoneOwner[z] >= 0) {
        const elimSlot = this.zoneOwner[z], N = this.geo.N;
        for (let i = 0; i < N; i++) {
          if (this.tomb[i] && this.owner[i] === elimSlot) {
            if (rec.nReact < 24) { rec.reactTiles[rec.nReact] = i; rec.reactOldOwn[rec.nReact] = elimSlot; rec.nReact++; }
            this.tomb[i] = 0; this.owner[i] = slot;
            if (this.piece[i] === QUEEN) this.queenCount[slot]++;
          }
        }
      }
      this.zoneState[z] = 1; this.zoneOwner[z] = slot; this.homeZone[slot] = z;
    }

    unmakeMove(rec) {
      this._undoSp--;
      if (rec.oldQueenTgt >= 0) this.queenCount[rec.oldQueenTgt]++;
      for (let i = 0; i < rec.nReact; i++) { const ti = rec.reactTiles[i]; this.tomb[ti] = 1; this.owner[ti] = rec.reactOldOwn[i]; }
      if (rec.oldZ0 >= 0) { this.zoneState[rec.oldZ0] = rec.oldZS0; this.zoneOwner[rec.oldZ0] = rec.oldZO0; }
      if (rec.oldZ1 >= 0) { this.zoneState[rec.oldZ1] = rec.oldZS1; this.zoneOwner[rec.oldZ1] = rec.oldZO1; }
      for (let i = 0; i < rec.nTiles; i++) {
        const ti = rec.tIdx[i];
        this.owner[ti] = rec.tOwn[i]; this.piece[ti] = rec.tPce[i]; this.bard[ti] = rec.tBrd[i]; this.tomb[ti] = rec.tTmb[i]; this.moved[ti] = rec.tMov[i];
      }
      const s = rec.slot;
      this.homeZone[s] = rec.oldHome; this.kingTile[s] = rec.oldKing; this.points[s] = rec.oldPts; this.queenCount[s] = rec.oldQueen;
      this.epOwner = rec.epOwner; this.epTarget = rec.epTarget; this.epSkip0 = rec.epSkip0; this.epSkip1 = rec.epSkip1;
    }
  }

  global.PolyerisNPCScratch = { PIECE_NAMES, PolyerisNPCScratchBoard };
})(typeof window !== 'undefined' ? window : globalThis);
