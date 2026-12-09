/**
 * @fileoverview Polyeris_1.0/cells/Polyeris_State.js - Match State, 6-Slot Zone Roster & Rule Toggles
 * @description Holds the 235-tile hexagram board occupancy (piece + optional co-occupying Bard),
 * 6-slot Nyx-style ghostable player roster (mapping slots 1-6 to outer zones & turn order),
 * all 8 Polyeris Match Settings toggles + Presets, piece point values & 2x recruit costs,
 * capture points, En Passant tracking, mid-turn Pawn/Bard step state, and starting board builder.
 * Strictly adheres to the 500-line hard cap and underscore naming conventions.
 */

(function(global) {
  'use strict';

  const PIECE_VALUES = {
    pawn: 1,
    bard: 2,
    knight: 3,
    lance: 4,
    rook: 5,
    witch: 6,
    mage: 7,
    queen: 8,
    king: 9
  };

  const RECRUIT_COSTS = {
    pawn: 3,
    bard: 6,
    knight: 9,
    lance: 12,
    rook: 15,
    witch: 18,
    mage: 21,
    queen: 24,
    king: 27
  };

  const FAIRY_PIECES = ['bard', 'witch', 'mage'];

  const PLAYER_COLORS = [
    { key: 'shift', label: 'Shift-Green',  hex: '#0abd0d' },
    { key: 'phase', label: 'Phase-Blue',   hex: '#3d6eff' },
    { key: 'burn',  label: 'Burn-Red',     hex: '#ff3333' },
    { key: 'weave', label: 'Weave-Yellow', hex: '#fff700' },
    { key: 'lock',  label: 'Lock-Purple',  hex: '#953ffd' },
    { key: 'arch',  label: 'Arch-Orange',  hex: '#ff9214' }
  ];

  const PLAYER_SHAPES = ['triangle', 'square', 'pentagon', 'hexagon', 'octogram', 'circle'];

  // Starting 6-5-4-3 outer zone layout (depth 1 inner -> depth 4 outer, left-to-right col)
  const STARTING_ZONE_LAYOUT = [
    // Depth 1 (6 tiles): Pawn, Pawn+Bard, Pawn, Pawn, Pawn+Bard, Pawn
    [
      { piece: 'pawn', bard: false },
      { piece: 'pawn', bard: true  },
      { piece: 'pawn', bard: false },
      { piece: 'pawn', bard: false },
      { piece: 'pawn', bard: true  },
      { piece: 'pawn', bard: false }
    ],
    // Depth 2 (5 tiles): Pawn, Knight, King, Knight, Pawn
    [
      { piece: 'pawn',   bard: false },
      { piece: 'knight', bard: false },
      { piece: 'king',   bard: false },
      { piece: 'knight', bard: false },
      { piece: 'pawn',   bard: false }
    ],
    // Depth 3 (4 tiles): Witch, Lance, Lance, Mage
    [
      { piece: 'witch', bard: false },
      { piece: 'lance', bard: false },
      { piece: 'lance', bard: false },
      { piece: 'mage',  bard: false }
    ],
    // Depth 4 (3 tiles): Rook, Queen, Rook
    [
      { piece: 'rook',  bard: false },
      { piece: 'queen', bard: false },
      { piece: 'rook',  bard: false }
    ]
  ];

  // Small Board starting zone layout (A1/A6 neutral & empty; 4 Bards at A3, A4, B1, B5)
  const SMALL_STARTING_ZONE_LAYOUT = [
    // Row A (depth 1): A1(neutral), A2(Pawn), A3(Pawn+Bard), A4(Pawn+Bard), A5(Pawn), A6(neutral)
    [
      null,
      { piece: 'pawn', bard: false },
      { piece: 'pawn', bard: true  },
      { piece: 'pawn', bard: true  },
      { piece: 'pawn', bard: false },
      null
    ],
    // Row B (depth 2): B1(Pawn+Bard), B2(Knight), B3(King), B4(Knight), B5(Pawn+Bard)
    [
      { piece: 'pawn',   bard: true  },
      { piece: 'knight', bard: false },
      { piece: 'king',   bard: false },
      { piece: 'knight', bard: false },
      { piece: 'pawn',   bard: true  }
    ],
    // Row C (depth 3): C1(Witch -> Pawn if Fairy OFF), C2(Lance), C3(Lance), C4(Mage -> Pawn if Fairy OFF)
    [
      { piece: 'witch', bard: false },
      { piece: 'lance', bard: false },
      { piece: 'lance', bard: false },
      { piece: 'mage',  bard: false }
    ],
    // Row D (depth 4): D1(Rook), D2(Queen), D3(Rook)
    [
      { piece: 'rook',  bard: false },
      { piece: 'queen', bard: false },
      { piece: 'rook',  bard: false }
    ]
  ];

  const PRESETS = [
    {
      id: 'polyeris',
      name: 'Max Rules',
      desc: 'Full Polyeris ruleset: all rule toggles ON.',
      settings: {
        fullBoard: true,
        recruiting: true,
        enPassant: true,
        forwardLongDiagonals: true,
        fairyPieces: true,
        promotionMode: 'polyeris',
        queenSuccession: true,
        kingMigration: true,
        tombStoning: true
      }
    },
    {
      id: 'classic_ish',
      name: 'Classic(ish)',
      desc: 'Traditional chess feel: all rule toggles OFF.',
      settings: {
        fullBoard: false,
        recruiting: false,
        enPassant: false,
        forwardLongDiagonals: false,
        fairyPieces: false,
        promotionMode: 'normal',
        queenSuccession: false,
        kingMigration: false,
        tombStoning: false
      }
    }
  ];

  function createDefaultRoster() {
    // 6 fixed zone slots (0=South .. 5=South-East). Default: Slots 0 (South) & 3 (North) active head-to-head.
    const defaults = [
      { active: true,  name: 'Player 1', colorKey: 'shift', shapeKey: 'triangle', orientation: 'pointy', isNpc: false, npcLevel: 3 },
      { active: false, name: 'Player 2', colorKey: 'phase', shapeKey: 'square',   orientation: 'flat',   isNpc: false, npcLevel: 3 },
      { active: false, name: 'Player 3', colorKey: 'burn',  shapeKey: 'pentagon', orientation: 'pointy', isNpc: false, npcLevel: 3 },
      { active: true,  name: 'Player 4', colorKey: 'weave', shapeKey: 'hexagon',  orientation: 'pointy', isNpc: true,  npcLevel: 3 },
      { active: false, name: 'Player 5', colorKey: 'lock',  shapeKey: 'octogram', orientation: 'pointy', isNpc: false, npcLevel: 3 },
      { active: false, name: 'Player 6', colorKey: 'arch',  shapeKey: 'circle',   orientation: 'pointy', isNpc: false, npcLevel: 3 }
    ];
    return defaults.map((d, idx) => Object.assign({ slotIdx: idx }, d));
  }

  class PolyerisStateClass {
    constructor() {
      this.PIECE_VALUES = PIECE_VALUES;
      this.RECRUIT_COSTS = RECRUIT_COSTS;
      this.FAIRY_PIECES = FAIRY_PIECES;
      this.PLAYER_COLORS = PLAYER_COLORS;
      this.PLAYER_SHAPES = PLAYER_SHAPES;
      this.PRESETS = PRESETS;
      this.STARTING_ZONE_LAYOUT = STARTING_ZONE_LAYOUT;

      this._nextPieceId = 1;
      this.presets = PRESETS.map((p, idx) => ({
        id: p.id,
        name: p.name,
        desc: p.desc,
        isDefault: true,
        tagNumber: String(idx + 1).padStart(3, '0'),
        settings: Object.assign({}, p.settings)
      }));
      this.activePresetIndex = 0;
      this.activePresetId = this.presets[0].id;
      this.settings = Object.assign({}, this.presets[0].settings);
      this.config = { pendingMatchName: '', pendingRoomCode: '' };
      this.roster = createDefaultRoster();
      this._namesLockedInMatch = false;

      this.tiles = new Map();
      this.zoneTiles = [[], [], [], [], [], []];
      this.zoneOwners = [];     // 6 entries: { state: 'neutral'|'active'|'eliminated', ownerSlot: number|null }
      this.board = new Map();   // tileKey -> { piece: Cheto|null, bard: Cheto|null }
      this.players = [];        // Active player runtime objects keyed by slotIdx
      this.turnOrder = [];      // Ordered slotIdx list of active seats
      this.turnCursor = 0;      // Derived runtime cache: (turnNumber - 1) % turnOrder.length
      this.turnNumber = 1;

      this.enPassantTarget = null;       // { skipKey, targetKey, ownerSlot, pieceId, turnCreated }
      this.pendingStep = null;           // { tileKey, pieceId, isBardMove, stepsRemaining: 1 }
      this.pendingPromotion = null;      // { tileKey, pieceId, ownerSlot, options: string[], isNormalMode }
      this.pendingRecruit = null;        // { ownerSlot, chosenType: string|null, isEmergencyRescue: boolean }
      this.pendingEmergencyRescue = null;// { ownerSlot, canAfford: boolean }

      this.lastMove = null;              // { fromKey, toKey, ownerSlot }
      this.pastMovePaths = [];           // [{ ownerSlot, colorHex, tiles: string[], seq }]
      this._pastMoveSeq = 0;
      this.flipBook = { base: null, entries: [] }; // Ultra-light full match Flip Book ({ base, entries: [{ m, p, s }] })
      this.gameStarted = false;
      this.gameOver = false;
      this.winnerSlot = null;
      this.endReason = null;             // 'last_standing' | 'draw' | null
      this.eliminationCount = 0;
      this.drawOffer = null;             // { proposerSlot, acceptedSlots: number[] } | null

      this._initGeometry();
    }

    isFullBoard() {
      return this.settings?.fullBoard !== false;
    }

    _initGeometry(fullBoard = this.isFullBoard()) {
      const math = global.PolyerisBoardMath;
      if (!math) return;
      const full = fullBoard !== false;
      const built = math.buildHexagramTiles(full);
      this.tiles = built.tiles;
      this.zoneTiles = built.zoneTiles;
      this._geometryFullBoard = full;
    }

    getColorHex(colorKey) {
      if (colorKey === 'tomb' || colorKey === 'seek') return '#b8d1f4';
      const found = PLAYER_COLORS.find(c => c.key === colorKey);
      return found ? found.hex : '#0abd0d';
    }

    getPieceValue(type) {
      return PIECE_VALUES[type] || 1;
    }

    getRecruitCost(type) {
      return RECRUIT_COSTS[type] || null;
    }

    isFairyPiece(type) {
      return FAIRY_PIECES.includes(type);
    }

    getActivePreset() {
      const idx = Math.max(0, Math.min(this.presets.length - 1, this.activePresetIndex || 0));
      return this.presets[idx] || this.presets[0];
    }

    sortPresets() {
      this.presets.sort((a, b) => {
        if (!!a.isDefault !== !!b.isDefault) return a.isDefault ? -1 : 1;
        return parseInt(a.tagNumber || '999', 10) - parseInt(b.tagNumber || '999', 10);
      });
    }

    applyPresetToState(preset) {
      if (!preset) return false;
      const idx = this.presets.indexOf(preset);
      if (idx >= 0) this.activePresetIndex = idx;
      this.activePresetId = preset.id;
      this.settings = Object.assign({ fullBoard: true }, preset.settings);
      return true;
    }

    applyPreset(presetId) {
      const preset = this.presets.find(p => p.id === presetId);
      if (!preset) return false;
      return this.applyPresetToState(preset);
    }

    clonePreset(sourcePreset, newName) {
      const used = new Set(this.presets.map(p => parseInt(p.tagNumber || '0', 10)).filter(n => !isNaN(n)));
      let n = 1;
      while (used.has(n)) n++;
      const copy = {
        id: `poly_preset_${Date.now()}`,
        name: String(newName || `${sourcePreset.name} (Copy)`).trim(),
        desc: sourcePreset.desc || 'Custom Polyeris ruleset',
        isDefault: false,
        tagNumber: String(n).padStart(3, '0'),
        settings: Object.assign({}, sourcePreset.settings)
      };
      this.presets.push(copy);
      this.applyPresetToState(copy);
      return copy;
    }

    deletePresetById(id) {
      const idx = this.presets.findIndex(p => p.id === id);
      if (idx < 0 || this.presets[idx].isDefault || this.presets.length <= 1) return false;
      this.presets.splice(idx, 1);
      if (this.activePresetIndex >= this.presets.length) this.activePresetIndex = 0;
      this.applyPresetToState(this.getActivePreset());
      return true;
    }

    setSetting(key, value) {
      if (!(key in this.settings)) return;
      this.settings[key] = value;
      const cur = this.getActivePreset();
      if (cur && !cur.isDefault) cur.settings[key] = value;
    }

    resetRoster() {
      this.roster = createDefaultRoster();
      this._namesLockedInMatch = false;
    }

    getActiveRoster() {
      return this.roster.filter(r => r.active);
    }

    normalizeShapeKey(shapeKey) {
      if (global.ChetoData?.normalizeShapeKey) return global.ChetoData.normalizeShapeKey(shapeKey);
      if (shapeKey === 'octagon') return 'octogram';
      return PLAYER_SHAPES.includes(shapeKey) ? shapeKey : 'triangle';
    }

    getDuplicateActiveColors() {
      const counts = new Map();
      const dupes = new Set();
      for (const r of this.roster) {
        if (!r.active) continue;
        const c = (counts.get(r.colorKey) || 0) + 1;
        counts.set(r.colorKey, c);
        if (c > 1) dupes.add(r.colorKey);
      }
      return dupes;
    }

    hasDuplicateActiveColors() {
      return this.getDuplicateActiveColors().size > 0;
    }

    getDuplicateActiveShapes() {
      const counts = new Map();
      const dupes = new Set();
      for (const r of this.roster) {
        if (!r.active) continue;
        // Pointy-top and flat-top share the same base shapeKey and count as a collision
        const key = this.normalizeShapeKey(r.shapeKey);
        const c = (counts.get(key) || 0) + 1;
        counts.set(key, c);
        if (c > 1) dupes.add(key);
      }
      return dupes;
    }

    hasDuplicateActiveShapes() {
      return this.getDuplicateActiveShapes().size > 0;
    }

    hasRosterConflicts() {
      return this.hasDuplicateActiveColors() || this.hasDuplicateActiveShapes();
    }

    clearToMenu() {
      this.board.clear();
      this.players = [];
      this.turnOrder = [];
      this.turnCursor = 0;
      this.turnNumber = 1;
      this.zoneOwners = Array.from({ length: 6 }, () => ({ state: 'neutral', ownerSlot: null }));
      this.enPassantTarget = null;
      this.lastMove = null;
      this.pastMovePaths = [];
      this._pastMoveSeq = 0;
      this.flipBook = { base: null, entries: [] };
      this.gameStarted = false;
      this.gameOver = false;
      this.winnerSlot = null;
      this.endReason = null;
      this.eliminationCount = 0;
      this.drawOffer = null;
      this.pendingStep = null;
      this.pendingPromotion = null;
      this.pendingRecruit = null;
      this.pendingEmergencyRescue = null;
      this.matchName = '';
    }

    /**
     * Swaps two roster cards (including swapping an active player with a ghosted empty zone slot).
     */
    swapRosterSlots(idxA, idxB) {
      if (idxA < 0 || idxA >= 6 || idxB < 0 || idxB >= 6 || idxA === idxB) return false;
      const a = this.roster[idxA];
      const b = this.roster[idxB];
      this.roster[idxA] = Object.assign({}, b, { slotIdx: idxA });
      this.roster[idxB] = Object.assign({}, a, { slotIdx: idxB });
      return true;
    }

    getPlayer(slotIdx) {
      return this.players.find(p => p.slotIdx === slotIdx) || null;
    }

    syncTurnCursorFromTurnNumber() {
      const len = this.turnOrder?.length || 0;
      this.turnCursor = len > 0 ? ((Math.max(1, this.turnNumber || 1) - 1) % len) : 0;
      return this.turnCursor;
    }

    getCurrentPlayer() {
      if (!this.turnOrder.length) return null;
      const slot = this.turnOrder[this.syncTurnCursorFromTurnNumber()];
      return this.getPlayer(slot);
    }

    getCurrentSlot() {
      if (!this.turnOrder.length) return 0;
      return this.turnOrder[this.syncTurnCursorFromTurnNumber()];
    }

    getCell(key) {
      return this.board.get(key) || null;
    }

    isCellEmpty(key) {
      const c = this.board.get(key);
      return !c || (!c.piece && !c.bard);
    }

    makeCheto(type, ownerSlot, hasMoved = false) {
      return {
        id: this._nextPieceId++,
        type,
        owner: ownerSlot,
        tombStone: false,
        hasMoved: !!hasMoved
      };
    }

    hasActiveQueen(slotIdx) {
      for (const cell of this.board.values()) {
        if (cell.piece && cell.piece.owner === slotIdx && !cell.piece.tombStone && cell.piece.type === 'queen') {
          return true;
        }
      }
      return false;
    }

    findKingTile(slotIdx) {
      for (const [key, cell] of this.board.entries()) {
        if (cell.piece && cell.piece.owner === slotIdx && !cell.piece.tombStone && cell.piece.type === 'king') {
          return key;
        }
      }
      return null;
    }

    /**
     * Resets the 235-tile board and spawns all active roster seats into their chosen outer zones.
     */
    setupStartingBoard() {
      const isFull = this.isFullBoard();
      this._initGeometry(isFull);
      this._nextPieceId = 1;
      this.board.clear();
      this.players = [];
      this.turnOrder = [];
      this.turnCursor = 0;
      this.turnNumber = 1;

      this.enPassantTarget = null;
      this.pendingStep = null;
      this.pendingPromotion = null;
      this.pendingRecruit = null;
      this.pendingEmergencyRescue = null;
      this.lastMove = null;
      this.pastMovePaths = [];
      this._pastMoveSeq = 0;
      this.flipBook = { base: null, entries: [] };
      this.gameStarted = true;
      this.gameOver = false;
      this.winnerSlot = null;
      this.endReason = null;
      this.eliminationCount = 0;
      this.drawOffer = null;

      this.zoneOwners = Array.from({ length: 6 }, () => ({ state: 'neutral', ownerSlot: null }));

      const allowFairy = !!this.settings.fairyPieces;

      this.roster.forEach((slot) => {
        if (!slot.active) return;
        const z = slot.slotIdx;
        this.turnOrder.push(z);
        this.zoneOwners[z] = { state: 'active', ownerSlot: z };

        const cname = String(slot.customName || (slot.name && !/^Player \d+$/.test(slot.name) ? slot.name : '')).trim().slice(0, 12);
        const isAdv = !!(slot.isNpc && slot.npcLevel === 7);
        const resolvedAdv = (isAdv && global.PolyerisNPCPersonality)
          ? global.PolyerisNPCPersonality.resolveForMatch(slot.npcConfig)
          : null;
        this.players.push({
          slotIdx: z,
          name: cname || slot.name || `Player ${z + 1}`,
          customName: cname,
          homeZone: z,
          colorKey: slot.colorKey,
          shapeKey: this.normalizeShapeKey(slot.shapeKey || 'triangle'),
          orientation: slot.orientation || 'pointy',
          isNpc: !!slot.isNpc,
          npcLevel: resolvedAdv ? resolvedAdv.level : Math.max(1, Math.min(6, slot.npcLevel || 3)),
          isAdvanced: isAdv,
          npcPersonality: resolvedAdv ? resolvedAdv.personality : null,
          points: 0,
          totalPointsEarned: 0,
          eliminated: false,
          eliminationOrder: null,
          inCheck: false
        });

        // Populate this seat's outer zone tiles (Full: 6,5,4,3; Small: 4,5,4,3 with 4 Bards)
        const layout = isFull ? STARTING_ZONE_LAYOUT : SMALL_STARTING_ZONE_LAYOUT;
        const zTiles = this.zoneTiles[z] || [];
        for (let i = 0; i < zTiles.length; i++) {
          const t = zTiles[i];
          const rowDef = layout[t.depth - 1];
          const spec = rowDef ? rowDef[t.col] : null;
          if (!spec) continue;

          let pType = spec.piece;
          let skipPiece = false;
          if (!allowFairy && this.isFairyPiece(pType)) {
            if (!isFull && (pType === 'witch' || pType === 'mage')) {
              pType = 'pawn';
            } else {
              skipPiece = true;
            }
          }
          const hasBard = allowFairy && !!spec.bard;

          if (!skipPiece || hasBard) {
            this.board.set(t.key, {
              piece: skipPiece ? null : this.makeCheto(pType, z),
              bard: hasBard ? this.makeCheto('bard', z) : null
            });
          }
        }
      });

      this.flipBook = { base: this.captureFlipBase(), entries: [] };
      return true;
    }

    clearPastMovePathForOwner(ownerSlot) {
      if (!Array.isArray(this.pastMovePaths)) { this.pastMovePaths = []; return; }
      this.pastMovePaths = this.pastMovePaths.filter(e => e && e.ownerSlot !== ownerSlot);
    }

    recordPastMovePath(ownerSlot, colorHex, tiles, hasStepJoint = false, extraPaths = null, isRecruit = false) {
      if (!Array.isArray(this.pastMovePaths)) this.pastMovePaths = [];
      this.clearPastMovePathForOwner(ownerSlot);
      if (!Array.isArray(tiles) || tiles.length === 0) return null;
      this._pastMoveSeq = (this._pastMoveSeq || 0) + 1;
      const entry = {
        ownerSlot,
        colorHex: colorHex || '#ffffff',
        tiles: tiles.slice(),
        extraPaths: Array.isArray(extraPaths)
          ? extraPaths.map(p => (Array.isArray(p) ? p.slice() : [])).filter(p => p.length > 0)
          : [],
        hasStepJoint: !!hasStepJoint,
        isRecruit: !!isRecruit,
        seq: this._pastMoveSeq
      };
      this.pastMovePaths.push(entry);
      return entry;
    }

    exportMatchSnapshot(opts = {}) {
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
    }

    hasFlipBookHistory() {
      const entries = this.flipBook?.entries;
      if (!Array.isArray(entries) || entries.length === 0) return false;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        if (e && ((e.m && e.m.length) || (e.p && e.p.length) || (e.s && e.s.length))) return true;
      }
      return false;
    }

    isFlipEntryNonEmpty(ent) {
      return !!(ent && ((ent.m && ent.m.length) || (ent.p && ent.p.length) || (ent.s && ent.s.length)));
    }

    captureCompactHead() {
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
    }

    captureFlipBase() {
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
    }

    recordFlipBookTurn(prevHead, isSkip = false) {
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
    }

    syncDerivedState(rules = global.PolyerisRules) {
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
    }

    _deriveFlipPathEntry(stepIdx, actorSlot, ent, cellsBefore, cellsAfter, ptsBefore, ptsAfter, rules) {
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
    }

    restoreFlipBookFrame(frameIdx, rules = global.PolyerisRules) {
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
    }

    importMatchSnapshot(snap, opts = {}) {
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
    }
  }

  const instance = new PolyerisStateClass();
  global.PolyerisStateClass = PolyerisStateClass;
  global.PolyerisState = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_State', instance);
})(typeof window !== 'undefined' ? window : this);
