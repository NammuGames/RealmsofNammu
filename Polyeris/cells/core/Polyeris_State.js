/**
 * @fileoverview Polyeris/cells/core/Polyeris_State.js - Polyeris Board, Presets, Roster & Setup State
 * @description Holds the 235-tile hexagram board occupancy (piece + optional co-occupying Bard),
 * 6-slot Nyx-style ghostable player roster (mapping slots 1-6 to outer zones & turn order),
 * all 8 Polyeris Match Settings toggles + Presets, piece point values & 2x recruit costs,
 * capture points, En Passant tracking, mid-turn Pawn/Bard step state, and starting board builder.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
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
  }

  const instance = new PolyerisStateClass();
  global.PolyerisStateClass = PolyerisStateClass;
  global.PolyerisState = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyeris_State', instance);
})(typeof window !== 'undefined' ? window : this);
