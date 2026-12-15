/**
 * @fileoverview Polyeris/cells/core/Polyeris_Snapshots.js - Match Snapshots, Derived Sync & Flip Book History
 * @description Extends PolyerisStateClass.prototype with match snapshot export/import,
 *   compact Flip Book delta recording/restoration, and derived state synchronization.
 */
(function(global) {
  'use strict';

  const Proto = global.PolyerisStateClass?.prototype || (global.PolyerisState && Object.getPrototypeOf(global.PolyerisState));
  if (!Proto) {
    console.error('[Polyeris_Snapshots] Missing PolyerisStateClass; load Polyeris_State.js first.');
    return;
  }

  Proto.exportMatchSnapshot = function(opts = {}) {
    const cp = (v) => (v ? JSON.parse(JSON.stringify(v)) : null);
    const includeFlip = (opts.includeFlipBook !== false);
    return {
      _nextPieceId: this._nextPieceId, matchName: this.matchName, activePresetId: this.activePresetId,
      settings: Object.assign({}, this.settings), roster: cp(this.roster), players: cp(this.players),
      turnOrder: this.turnOrder.slice(), turnCursor: this.syncTurnCursorFromTurnNumber(), turnNumber: this.turnNumber,
      zoneOwners: cp(this.zoneOwners), board: Array.from(this.board.entries()),
      enPassantTarget: cp(this.enPassantTarget), lastMove: cp(this.lastMove),
      pastMovePaths: cp(this.pastMovePaths || []), _pastMoveSeq: this._pastMoveSeq || 0,
      flipBook: includeFlip ? cp(this.flipBook) : undefined,
      pendingStep: cp(this.pendingStep), pendingPromotion: cp(this.pendingPromotion),
      pendingRecruit: cp(this.pendingRecruit), pendingEmergencyRescue: cp(this.pendingEmergencyRescue),
      gameStarted: !!this.gameStarted, gameOver: !!this.gameOver,
      winnerSlot: this.winnerSlot, endReason: this.endReason,
      eliminationCount: this.eliminationCount || 0, drawOffer: cp(this.drawOffer)
    };
  };

  Proto.hasFlipBookHistory = function() {
    const entries = this.flipBook?.entries;
    if (!Array.isArray(entries) || entries.length === 0) return false;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e && ((e.m && e.m.length) || (e.p && e.p.length) || (e.s && e.s.length))) return true;
    }
    return false;
  };

  Proto.isFlipEntryNonEmpty = function(ent) {
    return !!(ent && ((ent.m && ent.m.length) || (ent.p && ent.p.length) || (ent.s && ent.s.length)));
  };

  Proto.captureCompactHead = function() {
    const pieces = new Map();
    this.board.forEach((cell, k) => {
      if (cell?.piece) {
        pieces.set(k, { owner: cell.piece.owner, type: cell.piece.type, bard: !!(cell.bard) });
      }
    });
    const zones = Array.from({ length: 6 }, (_, z) => {
      const zi = this.zoneOwners?.[z];
      return (zi && zi.state !== 'neutral' && zi.ownerSlot !== null && zi.ownerSlot !== undefined) ? zi.ownerSlot : null;
    });
    const points = {};
    (this.players || []).forEach(p => { points[p.slotIdx] = p.points || 0; });
    return { turnNumber: this.turnNumber || 1, pieces, zones, points };
  };

  Proto.captureFlipBase = function() {
    const math = global.PolyerisBoardMath;
    const b = [];
    this.board.forEach((cell, k) => {
      if (!cell?.piece) return;
      b.push(cell.bard ? [k, cell.piece.owner, cell.piece.type, 1] : [k, cell.piece.owner, cell.piece.type]);
    });
    for (let z = 0; z < 6; z++) {
      const zi = this.zoneOwners?.[z];
      const tip = math?.getZoneTipKey?.(z);
      if (tip && zi && zi.state !== 'neutral' && zi.ownerSlot !== null && zi.ownerSlot !== undefined) {
        b.push([tip, zi.ownerSlot, 'zone']);
      }
    }
    return { b };
  };

  Proto.recordFlipBookTurn = function(prevHead, isSkip = false) {
    if (!this.flipBook || !this.flipBook.base) {
      this.flipBook = { base: this.flipBook?.base || this.captureFlipBase(), entries: this.flipBook?.entries || [] };
    }
    if (isSkip || !prevHead) {
      const skip = {};
      this.flipBook.entries.push(skip);
      return skip;
    }
    const math = global.PolyerisBoardMath;
    const curr = this.captureCompactHead();
    const m = [];
    const p = [];
    const s = [];

    // 1. Zone changes via off-board tip keys; conquer transfers eliminated owner's surviving pieces
    for (let z = 0; z < 6; z++) {
      const prevZ = prevHead.zones[z];
      const currZ = curr.zones[z];
      const tip = math?.getZoneTipKey?.(z);
      if (!tip || prevZ === currZ) continue;
      if (currZ === null) {
        m.push(tip);
      } else {
        p.push([tip, currZ, 'zone']);
        if (prevZ !== null) {
          prevHead.pieces.forEach((pc) => { if (pc.owner === prevZ) pc.owner = currZ; });
        }
      }
    }

    // 2. Removed & placed/updated board tiles
    prevHead.pieces.forEach((_pv, k) => {
      if (!curr.pieces.has(k)) m.push(k);
    });
    curr.pieces.forEach((cv, k) => {
      const pv = prevHead.pieces.get(k);
      if (!pv || pv.owner !== cv.owner || pv.type !== cv.type || !!pv.bard !== !!cv.bard) {
        p.push(cv.bard ? [k, cv.owner, cv.type, 1] : [k, cv.owner, cv.type]);
      }
    });

    // 3. Invisible En Passant joint marker created on this turn (cleared automatically at owner's next turn)
    const ep = this.enPassantTarget;
    if (ep && ep.turnCreated === prevHead.turnNumber && ep.skipKey) {
      p.push([ep.skipKey, ep.ownerSlot, 'ep']);
    }

    // 4. Score deltas (only slots whose points changed)
    for (const slotKey of Object.keys(curr.points)) {
      const slot = Number(slotKey);
      if ((curr.points[slot] || 0) !== (prevHead.points[slot] || 0)) {
        s.push([slot, curr.points[slot] || 0]);
      }
    }

    const ent = {};
    if (m.length) ent.m = m;
    if (p.length) ent.p = p;
    if (s.length) ent.s = s;
    this.flipBook.entries.push(ent);
    return ent;
  };

  Proto.syncDerivedState = function(rules = global.PolyerisRules) {
    const kingSlots = new Set();
    this.board.forEach((cell) => {
      if (cell?.piece?.type === 'king') kingSlots.add(cell.piece.owner);
    });
    const rescueSlot = this.pendingEmergencyRescue?.ownerSlot ?? null;
    const useTomb = !!this.settings?.tombStoning;

    this.players.forEach((p) => {
      const hasKing = kingSlots.has(p.slotIdx);
      const alive = !this.gameStarted || hasKing || (rescueSlot === p.slotIdx);
      p.eliminated = !alive;
      if (p.homeZone >= 0 && this.zoneOwners?.[p.homeZone]?.ownerSlot === p.slotIdx) {
        if (alive) {
          this.zoneOwners[p.homeZone] = { state: 'active', ownerSlot: p.slotIdx };
        } else if (useTomb) {
          this.zoneOwners[p.homeZone] = {
            state: 'eliminated', ownerSlot: p.slotIdx,
            originalOwnerSlot: p.slotIdx, originalColorKey: p.colorKey
          };
        } else {
          this.zoneOwners[p.homeZone] = { state: 'neutral', ownerSlot: null };
        }
      }
    });

    this.board.forEach((cell) => {
      if (cell?.piece) {
        cell.piece.tombStone = !!(this.gameStarted && useTomb && !kingSlots.has(cell.piece.owner) && rescueSlot !== cell.piece.owner);
      }
      if (cell?.bard) {
        cell.bard.tombStone = !!(this.gameStarted && useTomb && !kingSlots.has(cell.bard.owner) && rescueSlot !== cell.bard.owner);
      }
    });

    if (rules?.isKingInCheck && this.gameStarted) {
      const curSlot = this.getCurrentSlot();
      this.players.forEach(p => {
        p.inCheck = (!p.eliminated && p.slotIdx === curSlot) ? !!rules.isKingInCheck(p.slotIdx, this) : false;
      });
    }
    this.syncTurnCursorFromTurnNumber();
  };

  Proto._deriveFlipPathEntry = function(stepIdx, actorSlot, ent, cellsBefore, cellsAfter, ptsBefore, ptsAfter, rules) {
    if (!this.isFlipEntryNonEmpty(ent)) return null;
    const math = global.PolyerisBoardMath;
    const isZone = (k) => (math?.getZoneIdxFromTipKey?.(k) ?? -1) >= 0;
    const boardM = (ent.m || []).filter(k => !isZone(k));
    const boardP = (ent.p || []).filter(arr => arr && !isZone(arr[0]));
    const epItem = boardP.find(arr => arr[2] === 'ep') || null;
    const realP = boardP.filter(arr => arr[2] !== 'ep');
    if (realP.length === 0) return null;

    const player = this.getPlayer(actorSlot);
    const colorHex = player ? this.getColorHex(player.colorKey) : '#ffffff';
    const seq = stepIdx + 1;

    // Pure Recruit (no tiles removed, 1 piece placed)
    if (boardM.length === 0 && realP.length === 1) {
      return { ownerSlot: actorSlot, colorHex, tiles: [realP[0][0]], extraPaths: [], hasStepJoint: false, isRecruit: true, seq };
    }

    // Castling (King + Rook both vacated & placed)
    if (boardM.length === 2 && realP.length === 2 && realP.some(x => x[2] === 'king')) {
      const kTo = realP.find(x => x[2] === 'king')[0];
      const rTo = realP.find(x => x[2] !== 'king')[0];
      const kFrom = boardM.find(mk => cellsBefore.get(mk)?.type === 'king') || boardM[0];
      const rFrom = boardM.find(mk => mk !== kFrom) || boardM[1];
      return { ownerSlot: actorSlot, colorHex, tiles: [rFrom, rTo], extraPaths: [[kFrom, kTo]], hasStepJoint: false, isRecruit: false, seq };
    }

    // Split move from paired CheTo+Bard (origin lost bard flag, destination updated/gained piece)
    if (boardM.length === 0 && realP.length === 2) {
      const k0 = realP[0][0], k1 = realP[1][0];
      const fromKey = (cellsBefore.get(k0)?.bard && !cellsAfter.get(k0)?.bard) ? k0 : k1;
      const toItem = (fromKey === k0) ? realP[1] : realP[0];
      const toKey = toItem[0];
      const movedType = (cellsBefore.get(fromKey)?.type === toItem[2] && cellsAfter.get(fromKey)?.type !== 'bard') ? toItem[2] : (toItem[3] ? 'bard' : toItem[2]);
      const tiles = epItem ? [fromKey, epItem[0], toKey] : (rules?.getMovePathTiles?.({ fromKey, toKey, pieceType: movedType }, this) || [fromKey, toKey]);
      return { ownerSlot: actorSlot, colorHex, tiles, extraPaths: [], hasStepJoint: !!epItem, isRecruit: false, seq };
    }

    // Emergency King placement (points decreased & King placed onto home zone)
    const dest = realP[0];
    const toKey = dest[0], toType = dest[2];
    if (toType === 'king' && (ptsAfter[actorSlot] || 0) < (ptsBefore[actorSlot] || 0)) {
      return { ownerSlot: actorSlot, colorHex, tiles: [toKey], extraPaths: [], hasStepJoint: false, isRecruit: true, seq };
    }

    // Normal / Capture / En Passant / Paired / Queen-Succession move
    const actorOrigins = boardM.filter(mk => cellsBefore.get(mk)?.owner === actorSlot);
    let fromKey = actorOrigins[0] || boardM[0];
    if (actorOrigins.length > 1) {
      fromKey = actorOrigins.find(mk => cellsBefore.get(mk)?.type !== 'king') || actorOrigins[0];
    }
    if (!fromKey || !toKey) return null;
    const tiles = epItem
      ? [fromKey, epItem[0], toKey]
      : (rules?.getMovePathTiles?.({ fromKey, toKey, pieceType: toType }, this) || [fromKey, toKey]);
    return { ownerSlot: actorSlot, colorHex, tiles, extraPaths: [], hasStepJoint: !!epItem, isRecruit: false, seq };
  };

  Proto.restoreFlipBookFrame = function(frameIdx, rules = global.PolyerisRules) {
    const base = this.flipBook?.base;
    const entries = this.flipBook?.entries;
    if (!base || !Array.isArray(entries)) return null;
    const math = global.PolyerisBoardMath;
    const targetIdx = Math.max(0, Math.min(entries.length, Number(frameIdx) || 0));
    const len = Math.max(1, this.turnOrder?.length || 1);
    const pastWindowStart = Math.max(0, targetIdx - Math.max(0, len - 1));

    const cells = new Map();
    const zones = [null, null, null, null, null, null];
    const epTokens = new Map();
    const pts = {};
    this.players.forEach(p => { pts[p.slotIdx] = 0; });

    (base.b || []).forEach(([k, owner, type, bard]) => {
      const zi = math?.getZoneIdxFromTipKey?.(k) ?? -1;
      if (zi >= 0) zones[zi] = owner;
      else cells.set(k, { owner, type, bard: !!bard });
    });

    const cloneCells = (src) => {
      const m = new Map();
      src.forEach((v, k) => m.set(k, { owner: v.owner, type: v.type, bard: v.bard }));
      return m;
    };

    const applyEntry = (stepIdx, ent, collectPast) => {
      const actorSlot = this.turnOrder[stepIdx % len];
      epTokens.forEach((ev, ek) => { if (ev.owner === actorSlot) epTokens.delete(ek); });

      const captureNeeded = collectPast || (stepIdx === targetIdx);
      const cellsBefore = captureNeeded ? cloneCells(cells) : null;
      const ptsBefore = captureNeeded ? Object.assign({}, pts) : null;

      (ent.m || []).forEach((k) => {
        const zi = math?.getZoneIdxFromTipKey?.(k) ?? -1;
        if (zi >= 0) zones[zi] = null;
        else cells.delete(k);
      });
      (ent.p || []).forEach(([k, owner, type, bard]) => {
        if (type === 'ep') {
          epTokens.set(k, { owner, turnCreated: stepIdx + 1 });
          return;
        }
        const zi = math?.getZoneIdxFromTipKey?.(k) ?? -1;
        if (zi >= 0) {
          const prevOwner = zones[zi];
          zones[zi] = owner;
          if (prevOwner !== null && prevOwner !== owner) {
            cells.forEach((c) => { if (c.owner === prevOwner) c.owner = owner; });
          }
        } else {
          cells.set(k, { owner, type, bard: !!bard });
        }
      });
      (ent.s || []).forEach(([slot, newPts]) => { pts[slot] = newPts; });

      return captureNeeded
        ? this._deriveFlipPathEntry(stepIdx, actorSlot, ent, cellsBefore, cells, ptsBefore, pts, rules)
        : null;
    };

    const pastPaths = [];
    for (let i = 0; i < targetIdx; i++) {
      const pe = applyEntry(i, entries[i] || {}, i >= pastWindowStart);
      if (pe) {
        for (let j = pastPaths.length - 1; j >= 0; j--) {
          if (pastPaths[j].ownerSlot === pe.ownerSlot) pastPaths.splice(j, 1);
        }
        pastPaths.push(pe);
      }
    }

    // Hydrate live board & state from reconstructed frame
    this.board.clear();
    cells.forEach((v, k) => {
      this.board.set(k, {
        piece: { id: this._nextPieceId++, type: v.type, owner: v.owner, tombStone: false, hasMoved: true },
        bard: v.bard ? { id: this._nextPieceId++, type: 'bard', owner: v.owner, tombStone: false, hasMoved: true } : null
      });
    });
    this.zoneOwners = zones.map(ownerSlot => (ownerSlot !== null ? { state: 'active', ownerSlot } : { state: 'neutral', ownerSlot: null }));
    this.players.forEach((p) => {
      p.points = pts[p.slotIdx] || 0;
      const zi = zones.indexOf(p.slotIdx);
      if (zi >= 0) p.homeZone = zi;
    });
    this.turnNumber = targetIdx + 1;
    this.pendingEmergencyRescue = null;
    this.pendingPromotion = null;
    this.pendingRecruit = null;
    this.pendingStep = null;
    this.syncDerivedState(rules);

    // Determine causal path of entries[targetIdx] if inspecting a past turn
    let causalPath = null;
    if (targetIdx < entries.length && this.isFlipEntryNonEmpty(entries[targetIdx])) {
      const simCells = cloneCells(cells);
      const simPts = Object.assign({}, pts);
      const actorSlot = this.turnOrder[targetIdx % len];
      const nextEnt = entries[targetIdx];
      // Compute causal move path on a non-destructive read
      const cellsBefore = simCells;
      const cellsAfter = cloneCells(cells);
      (nextEnt.m || []).forEach(k => { if ((math?.getZoneIdxFromTipKey?.(k) ?? -1) < 0) cellsAfter.delete(k); });
      (nextEnt.p || []).forEach(([k, owner, type, bard]) => {
        if (type !== 'ep' && (math?.getZoneIdxFromTipKey?.(k) ?? -1) < 0) cellsAfter.set(k, { owner, type, bard: !!bard });
      });
      (nextEnt.s || []).forEach(([slot, np]) => { simPts[slot] = np; });
      causalPath = this._deriveFlipPathEntry(targetIdx, actorSlot, nextEnt, cellsBefore, cellsAfter, pts, simPts, rules);
    }

    if (causalPath) {
      this.pastMovePaths = pastPaths.filter(e => e.ownerSlot !== causalPath.ownerSlot).concat([causalPath]);
    } else {
      this.pastMovePaths = pastPaths;
    }
    this._pastMoveSeq = this.pastMovePaths.reduce((m, e) => Math.max(m, e?.seq || 0), 0);

    const alive = this.players.filter(p => !p.eliminated);
    if (alive.length <= 1) {
      this.gameOver = true;
      this.winnerSlot = alive.length === 1 ? alive[0].slotIdx : null;
      this.endReason = 'last_standing';
    } else {
      this.gameOver = false;
      this.winnerSlot = null;
      this.endReason = null;
    }

    return { frameIdx: targetIdx, causalPath };
  };

  Proto.importMatchSnapshot = function(snap, opts = {}) {
    if (!snap || typeof snap !== 'object') return false;
    if (this.tiles.size === 0) this._initGeometry();
    const cp = (v, fb = null) => (v ? JSON.parse(JSON.stringify(v)) : fb);
    if (snap.activePresetId) this.applyPreset(snap.activePresetId);
    if (snap.settings) this.settings = Object.assign({ fullBoard: true }, this.settings, snap.settings);
    if (this.tiles.size === 0 || this._geometryFullBoard !== this.isFullBoard()) {
      this._initGeometry(this.isFullBoard());
    }
    if (Array.isArray(snap.roster) && snap.roster.length === 6) {
      this.roster = cp(snap.roster).map(r => Object.assign({}, r, { shapeKey: this.normalizeShapeKey(r.shapeKey) }));
    }
    this._nextPieceId = snap._nextPieceId || 1;
    this.matchName = snap.matchName || '';
    this.players = cp(snap.players, []).map(p => Object.assign({}, p, {
      shapeKey: this.normalizeShapeKey(p.shapeKey),
      totalPointsEarned: p.totalPointsEarned ?? p.points ?? 0,
      eliminationOrder: p.eliminationOrder ?? null
    }));
    this.turnOrder = Array.isArray(snap.turnOrder) ? snap.turnOrder.slice() : [];
    this.turnNumber = snap.turnNumber || 1;
    this.syncTurnCursorFromTurnNumber();
    this.zoneOwners = cp(snap.zoneOwners, Array.from({ length: 6 }, () => ({ state: 'neutral', ownerSlot: null })));
    this.board = new Map(Array.isArray(snap.board) ? cp(snap.board, []) : []);
    this.enPassantTarget = cp(snap.enPassantTarget);
    this.lastMove = cp(snap.lastMove);
    this.pastMovePaths = Array.isArray(snap.pastMovePaths) ? cp(snap.pastMovePaths, []) : [];
    this._pastMoveSeq = Number(snap._pastMoveSeq) || this.pastMovePaths.reduce((m, e) => Math.max(m, e?.seq || 0), 0);
    if (snap.flipBook && snap.flipBook.base) {
      this.flipBook = cp(snap.flipBook, { base: null, entries: [] });
    } else if (!opts.preserveFlipBook) {
      this.flipBook = { base: null, entries: [] };
    }
    this.pendingStep = cp(snap.pendingStep);
    this.pendingPromotion = cp(snap.pendingPromotion);
    this.pendingRecruit = cp(snap.pendingRecruit);
    this.pendingEmergencyRescue = cp(snap.pendingEmergencyRescue);
    this.gameStarted = snap.gameStarted !== false;
    this.gameOver = !!snap.gameOver;
    this.winnerSlot = snap.winnerSlot ?? null;
    this.endReason = snap.endReason || null;
    this.eliminationCount = Number(snap.eliminationCount) || 0;
    this.drawOffer = cp(snap.drawOffer);
    this.syncDerivedState();
    return true;
  };
})(typeof window !== 'undefined' ? window : this);
