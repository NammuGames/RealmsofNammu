/**
 * @fileoverview cells/cheto/Cheto_Data.js - CheTo Configuration, Recipes & Shorthand Serializer
 * @description Holds the canonical 6-color palette, 6 base player-shapes (with per-shape sizes
 * and pointy/flat orientation), shared emblem circle & opacity settings, the 9 Cheto symbol
 * recipes (Pawn -> King), and compact shorthand JSON export.
 * Modular cell (12-24 KB target / 30 KB ceiling) with underscore naming conventions.
 */

(function(global) {
  'use strict';

  const CHETO_COLORS = [
    { key: 'weave', label: 'Weave-Yellow', short: 'Y', hex: '#fff700' },
    { key: 'lock',  label: 'Lock-Purple',  short: 'P', hex: '#953ffd' },
    { key: 'burn',  label: 'Burn-Red',     short: 'R', hex: '#ff3333' },
    { key: 'phase', label: 'Phase-Blue',   short: 'B', hex: '#3d6eff' },
    { key: 'arch',  label: 'Arch-Orange',  short: 'O', hex: '#ff9214' },
    { key: 'shift', label: 'Shift-Green',  short: 'G', hex: '#0abd0d' }
  ];

  const COLOR_BY_KEY = Object.fromEntries(CHETO_COLORS.map(c => [c.key, c]));

  const CHETO_BASE_SHAPES = [
    { key: 'triangle', label: 'Triangle', short: 'tri', sides: 3 },
    { key: 'square',   label: 'Square',   short: 'sqr', sides: 4 },
    { key: 'pentagon', label: 'Pentagon', short: 'pen', sides: 5 },
    { key: 'hexagon',  label: 'Hexagon',  short: 'hex', sides: 6 },
    { key: 'octogram', label: 'Octogram', short: 'oct', sides: 8 },
    { key: 'circle',   label: 'Circle',   short: 'cir', sides: 0 }
  ];

  const BASE_BY_KEY = Object.fromEntries(CHETO_BASE_SHAPES.map(b => [b.key, b]));

  function normalizeShapeKey(shapeKey) {
    if (shapeKey === 'octagon') return 'octogram';
    return BASE_BY_KEY[shapeKey] ? shapeKey : 'hexagon';
  }

  const SHAPE_TYPE_SHORT = {
    triangle: 'tri',
    square: 'sqr',
    rhombus: 'rho',
    circle: 'cir'
  };

  function roundN(v, digits = 3) {
    const p = Math.pow(10, digits);
    return Math.round(Number(v || 0) * p) / p;
  }

  function computeRegularHeight(type, w) {
    const width = Number(w || 0.4);
    if (type === 'triangle') return roundN(width * Math.sqrt(3) * 0.5, 3);
    return roundN(width, 3);
  }

  function makeShape(def) {
    const shape = {
      id: def.id,
      label: def.label,
      type: def.type,
      mirrored: !!def.mirrored,
      y: roundN(def.y ?? 0, 3),
      w: roundN(def.w ?? 0.5, 3),
      h: roundN(def.h ?? 0.5, 3),
      cut: def.type === 'circle' ? 0 : roundN(def.cut ?? 0.06, 3),
      reg: !!def.reg
    };
    if (shape.mirrored) {
      shape.z = roundN(def.z ?? 0.28, 3);
    }
    if (shape.type === 'triangle') {
      shape.slant = roundN(def.slant ?? 0, 3);
    }
    if (shape.reg) {
      shape.h = computeRegularHeight(shape.type, shape.w);
    }
    return shape;
  }

  function makeBardShape(y = -0.35, z = 0.42, w = 0.42, h = 0.42) {
    return makeShape({
      id: 'bardCir',
      label: 'Bard Mirrored Circles',
      type: 'circle',
      mirrored: true,
      y,
      z,
      w,
      h,
      reg: true
    });
  }

  function createDefaultPieces() {
    // Ordered left-to-right, top-down across the 9 slanted 3x3 Cheto Studio slots
    return [
      {
        key: 'pawn', label: 'Pawn',
        shapes: [
          makeShape({ id: 'tri', label: 'Triangle', type: 'triangle', y: 0.25, w: 1.32, h: 0.9, cut: 0.24, reg: false, slant: 0 }),
          makeShape({ id: 'cir', label: 'Circle',   type: 'circle',   y: -0.46, w: 0.6, h: 0.6, reg: true })
        ],
        bardShape: makeBardShape(-0.1, 0.6, 0.42, 0.42)
      },
      {
        key: 'bard', label: 'Bard',
        shapes: [
          makeShape({ id: 'tri',  label: 'Triangle',         type: 'triangle', y: 0.25, w: 1.32, h: 0.9, cut: 0.24, reg: false, slant: 0 }),
          makeShape({ id: 'cirM', label: 'Mirrored Circles', type: 'circle',   mirrored: true, y: -0.35, z: 0.32, w: 0.52, h: 0.52, reg: true })
        ],
        bardShape: makeBardShape(0.13, 0.65, 0.42, 0.42)
      },
      {
        key: 'lance', label: 'Lance',
        shapes: [
          makeShape({ id: 'tri', label: 'Triangle', type: 'triangle', y: 0.36, w: 1, h: 0.75, cut: 0.24, reg: false, slant: 0 }),
          makeShape({ id: 'rho', label: 'Rhombus',  type: 'rhombus',  y: -0.18, w: 0.8, h: 1.32, cut: 0, reg: false })
        ],
        bardShape: makeBardShape(0.18, 0.57, 0.42, 0.42)
      },
      {
        key: 'knight', label: 'Knight',
        shapes: [
          makeShape({ id: 'tri',  label: 'Center Triangle',    type: 'triangle', y: 0.36, w: 1, h: 0.75, cut: 0.24, reg: false, slant: 0 }),
          makeShape({ id: 'sqr',  label: 'Square',             type: 'square',   y: 0.02, w: 0.76, h: 0.57, cut: 0.25, reg: false }),
          makeShape({ id: 'triM', label: 'Mirrored Triangles', type: 'triangle', mirrored: true, y: -0.4, z: 0.08, w: 0.6, h: 0.6, cut: 0.06, reg: false, slant: 1 })
        ],
        bardShape: makeBardShape(0, 0.69, 0.42, 0.42)
      },
      {
        key: 'rook', label: 'Rook',
        shapes: [
          makeShape({ id: 'tri',  label: 'Triangle', type: 'triangle', y: 0.36,  w: 1,    h: 0.75, cut: 0.24, reg: false, slant: 0 }),
          makeShape({ id: 'sqr1', label: 'Square 1', type: 'square',   y: -0.08, w: 0.69, h: 0.81, cut: 0.24, reg: false }),
          makeShape({ id: 'sqr2', label: 'Square 2', type: 'square',   y: -0.45, w: 0.9,  h: 0.36, cut: 0,    reg: false })
        ],
        bardShape: makeBardShape(0, 0.69, 0.42, 0.42)
      },
      {
        key: 'witch', label: 'Witch',
        shapes: [
          makeShape({ id: 'rho',  label: 'Rhombus',            type: 'rhombus',  y: -0.18, w: 0.5, h: 1.11, cut: 0, reg: false }),
          makeShape({ id: 'triM', label: 'Mirrored Triangles', type: 'triangle', mirrored: true, y: 0.24, z: 0.2, w: 0.5, h: 0.7, cut: 0, reg: false, slant: 2.1 })
        ],
        bardShape: makeBardShape(-0.38, 0.55, 0.42, 0.42)
      },
      {
        key: 'mage', label: 'Mage',
        shapes: [
          makeShape({ id: 'sqr1', label: 'Square 1',           type: 'square',   y: -0.1,  w: 0.52, h: 0.75, cut: 0.34, reg: false }),
          makeShape({ id: 'sqr2', label: 'Square 2',           type: 'square',   y: -0.44, w: 0.72, h: 0.35, cut: 0,    reg: false }),
          makeShape({ id: 'triM', label: 'Mirrored Triangles', type: 'triangle', mirrored: true, y: 0.24, z: 0.2, w: 0.5, h: 0.7, cut: 0, reg: false, slant: 2.1 })
        ],
        bardShape: makeBardShape(-0.36, 0.63, 0.42, 0.42)
      },
      {
        key: 'queen', label: 'Queen',
        shapes: [
          makeShape({ id: 'sqr',  label: 'Square',             type: 'square',   y: 0.4,  w: 1.38, h: 0.33, cut: 0.2, reg: false }),
          makeShape({ id: 'rho',  label: 'Rhombus',            type: 'rhombus',  y: -0.2, w: 0.44, h: 1.3,  cut: 0,   reg: false }),
          makeShape({ id: 'triM', label: 'Mirrored Triangles', type: 'triangle', mirrored: true, y: 0, z: 0.01, w: 0.69, h: 0.75, cut: 0, reg: false, slant: 2.15 })
        ],
        bardShape: makeBardShape(-0.54, 0.42, 0.42, 0.42)
      },
      {
        key: 'king', label: 'King',
        shapes: [
          makeShape({ id: 'tri',  label: 'Center Triangle',    type: 'triangle', y: 0.25,  w: 1.32, h: 0.9,  cut: 0.24, reg: false, slant: 0 }),
          makeShape({ id: 'cir',  label: 'Circle',             type: 'circle',   y: -0.46, w: 0.6,  h: 0.6,  reg: true }),
          makeShape({ id: 'triM', label: 'Mirrored Triangles', type: 'triangle', mirrored: true, y: 0.26, z: 0.16, w: 0.93, h: 0.88, cut: 0.25, reg: false, slant: 1.15 })
        ],
        bardShape: makeBardShape(-0.35, 0.6, 0.42, 0.42)
      }
    ];
  }

  class ChetoDataClass {
    constructor() {
      this.COLORS = CHETO_COLORS;
      this.BASE_SHAPES = CHETO_BASE_SHAPES;
      this.reset();
    }

    reset() {
      this.config = {
        activeBaseShape: 'triangle',
        baseOrientation: 'pointy', // 'pointy' | 'flat'
        bardMode: false,
        baseSizes: {
          triangle: 0.9,
          square:   0.84,
          pentagon: 0.84,
          hexagon:  0.84,
          octogram: 0.9,
          circle:   0.8
        },
        octogramInnerRatio: 0.45,
        emblemRadius: 0.54,
        chetoColor: 'shift',
        borderSteps: 3,
        borderStepThicknessRatio: 0.028,
        borderStepDecrement: 0.30,
        selectedPiece: 'pawn'
      };
      this.pieces = createDefaultPieces();
      this._pieceMap = Object.fromEntries(this.pieces.map(p => [p.key, p]));
    }

    getColorHex(colorKey) {
      if (colorKey === 'tomb' || colorKey === 'seek') return '#b8d1f4';
      return (COLOR_BY_KEY[colorKey] || COLOR_BY_KEY.phase).hex;
    }

    getColorShort(colorKey) {
      return (COLOR_BY_KEY[colorKey] || COLOR_BY_KEY.phase).short;
    }

    normalizeShapeKey(shapeKey) {
      return normalizeShapeKey(shapeKey);
    }

    getBaseMeta(shapeKey) {
      return BASE_BY_KEY[normalizeShapeKey(shapeKey)] || BASE_BY_KEY.hexagon;
    }

    getPiece(pieceKey) {
      return this._pieceMap[pieceKey] || this.pieces[0];
    }

    computeRegularHeight(type, w) {
      return computeRegularHeight(type, w);
    }

    cycleBaseShape(delta = 1) {
      const idx = CHETO_BASE_SHAPES.findIndex(b => b.key === this.config.activeBaseShape);
      const cur = idx >= 0 ? idx : 0;
      const next = (cur + delta + CHETO_BASE_SHAPES.length) % CHETO_BASE_SHAPES.length;
      this.config.activeBaseShape = CHETO_BASE_SHAPES[next].key;
      return this.config.activeBaseShape;
    }

    toggleBaseOrientation() {
      this.config.baseOrientation = this.config.baseOrientation === 'pointy' ? 'flat' : 'pointy';
      return this.config.baseOrientation;
    }

    setActiveBaseSize(sizeRatio) {
      const val = Math.max(0.25, Math.min(1.40, Number(sizeRatio) || 0.80));
      const key = normalizeShapeKey(this.config.activeBaseShape);
      this.config.activeBaseShape = key;
      this.config.baseSizes[key] = roundN(val, 3);
      return this.config.baseSizes[key];
    }

    getActiveBaseSize() {
      const key = normalizeShapeKey(this.config.activeBaseShape);
      return this.config.baseSizes[key] ?? 0.84;
    }

    setOctogramInnerRatio(ratio) {
      const val = Math.max(0.25, Math.min(0.88, Number(ratio) || 0.45));
      this.config.octogramInnerRatio = roundN(val, 3);
      return this.config.octogramInnerRatio;
    }

    getOctogramInnerRatio() {
      return this.config.octogramInnerRatio ?? 0.45;
    }

    toggleBardMode() {
      this.config.bardMode = !this.config.bardMode;
      return this.config.bardMode;
    }

    updateShapeParam(pieceKey, shapeId, field, value) {
      const piece = this.getPiece(pieceKey);
      if (!piece) return null;
      const shape = (shapeId === 'bardCir')
        ? piece.bardShape
        : piece.shapes.find(s => s.id === shapeId);
      if (!shape) return null;

      if (field === 'reg') {
        shape.reg = !!value;
        if (shape.reg) {
          shape.h = computeRegularHeight(shape.type, shape.w);
        }
      } else if (field === 'w') {
        shape.w = roundN(Math.max(0.05, Math.min(2.0, Number(value) || 0.1)), 3);
        if (shape.reg) shape.h = computeRegularHeight(shape.type, shape.w);
      } else if (field === 'h') {
        shape.h = roundN(Math.max(0.05, Math.min(2.0, Number(value) || 0.1)), 3);
        if (shape.reg) {
          shape.w = shape.type === 'triangle'
            ? roundN(shape.h / (Math.sqrt(3) * 0.5), 3)
            : shape.h;
        }
      } else if (field === 'y') {
        shape.y = roundN(Math.max(-1.2, Math.min(1.2, Number(value) || 0)), 3);
      } else if (field === 'z' && shape.mirrored) {
        shape.z = roundN(Math.max(0.0, Math.min(1.2, Number(value) || 0)), 3);
      } else if (field === 'cut' && shape.type !== 'circle') {
        shape.cut = roundN(Math.max(0.0, Math.min(0.45, Number(value) || 0)), 3);
      } else if (field === 'slant' && shape.type === 'triangle') {
        shape.slant = roundN(Math.max(-3.0, Math.min(3.0, Number(value) || 0)), 3);
      }
      return shape;
    }

    /**
     * Compact shorthand JSON snapshot for clipboard export and code codification.
     */
    exportShorthand() {
      const cfg = this.config;
      const sz = {};
      CHETO_BASE_SHAPES.forEach(b => {
        sz[b.short] = roundN(cfg.baseSizes[b.key] ?? 0.84, 3);
      });

      const p = {};
      const bc = {};
      this.pieces.forEach(piece => {
        p[piece.key] = piece.shapes.map(s => {
          const entry = {
            t: SHAPE_TYPE_SHORT[s.type] || s.type,
            y: roundN(s.y, 3),
            w: roundN(s.w, 3),
            h: roundN(s.h, 3)
          };
          if (s.mirrored) {
            entry.m = 1;
            entry.z = roundN(s.z ?? 0, 3);
          }
          if (s.cut && s.type !== 'circle') {
            entry.c = roundN(s.cut, 3);
          }
          if (s.reg) {
            entry.r = 1;
          }
          if (s.type === 'triangle' && Math.abs(s.slant || 0) > 0.0005) {
            entry.sl = roundN(s.slant, 3);
          }
          return entry;
        });
        if (piece.bardShape) {
          const bs = piece.bardShape;
          const bEntry = {
            y: roundN(bs.y, 3),
            z: roundN(bs.z ?? 0, 3),
            w: roundN(bs.w, 3),
            h: roundN(bs.h, 3)
          };
          if (bs.reg) bEntry.r = 1;
          bc[piece.key] = bEntry;
        }
      });

      return {
        v: 1,
        b: {
          s: this.getBaseMeta(cfg.activeBaseShape).short,
          o: cfg.baseOrientation === 'pointy' ? 'P' : 'F',
          sz,
          oir: roundN(cfg.octogramInnerRatio ?? 0.45, 3)
        },
        e: { r: roundN(cfg.emblemRadius, 3) },
        c: this.getColorShort(cfg.chetoColor),
        bm: cfg.bardMode ? 1 : 0,
        p,
        bc
      };
    }

    exportShorthandText() {
      return JSON.stringify(this.exportShorthand());
    }
  }

  const instance = new ChetoDataClass();
  global.ChetoDataClass = ChetoDataClass;
  global.ChetoData = instance;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Cheto_Data', instance);
})(typeof window !== 'undefined' ? window : this);
