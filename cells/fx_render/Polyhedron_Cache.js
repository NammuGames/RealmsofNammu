/**
 * @fileoverview cells/fx_render/Polyhedron_Cache.js - 3D Polyhedron Models & Harmonic Sprite Sheet Cache
 * @description Provides normalized 3D solid meshes (PolyhedronModels) for all 7 crystal solids
 * plus the 3-axis harmonic 720-frame sprite sheet cache (PolyhedronLoopCache) shared by Sigilverse & Nyx.
 */

(function(global) {
  'use strict';

  // ==========================================================================
  // 1. STATIC 3D POLYHEDRAL SOLID MODELS
  // ==========================================================================
  const PHI = (1 + Math.sqrt(5)) / 2;
  const INV_PHI = 1 / PHI;

  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

  function orientModel(model) {
    const { vertices, faces } = model;
    const orientedFaces = faces.map(face => {
      const v0 = vertices[face[0]], v1 = vertices[face[1]], v2 = vertices[face[2]];
      const edge1 = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]];
      const edge2 = [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]];
      const normal = cross3(edge1, edge2);
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < face.length; i++) {
        cx += vertices[face[i]][0];
        cy += vertices[face[i]][1];
        cz += vertices[face[i]][2];
      }
      return (dot3(normal, [cx, cy, cz]) < 0) ? face.slice().reverse() : face;
    });
    return { vertices, faces: orientedFaces };
  }

  function createModels() {
    const models = {};

    const dScale = 1 / Math.sqrt(3);
    const dVerts = [
      [ 1, 1, 1], [ 1, 1, -1], [ 1, -1, 1], [ 1, -1, -1], [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1],
      [0, PHI, INV_PHI], [0, PHI, -INV_PHI], [0, -PHI, INV_PHI], [0, -PHI, -INV_PHI],
      [INV_PHI, 0, PHI], [INV_PHI, 0, -PHI], [-INV_PHI, 0, PHI], [-INV_PHI, 0, -PHI],
      [PHI, INV_PHI, 0], [PHI, -INV_PHI, 0], [-PHI, INV_PHI, 0], [-PHI, -INV_PHI, 0]
    ].map(v => [v[0] * dScale, v[1] * dScale, v[2] * dScale]);
    const dFaces = [
      [8, 9, 1, 16, 0], [8, 0, 12, 14, 4], [8, 4, 18, 5, 9], [10, 11, 7, 19, 6],
      [10, 6, 14, 12, 2], [10, 2, 17, 3, 11], [0, 16, 17, 2, 12], [1, 9, 5, 15, 13],
      [1, 13, 3, 17, 16], [4, 14, 6, 19, 18], [5, 18, 19, 7, 15], [3, 13, 15, 7, 11]
    ];
    models.dodecahedron = orientModel({ vertices: dVerts, faces: dFaces });

    const iScale = 1 / Math.sqrt(1 + PHI * PHI);
    const iVerts = [
      [0, 1, PHI], [0, 1, -PHI], [0, -1, PHI], [0, -1, -PHI],
      [1, PHI, 0], [1, -PHI, 0], [-1, PHI, 0], [-1, -PHI, 0],
      [PHI, 0, 1], [PHI, 0, -1], [-PHI, 0, 1], [-PHI, 0, -1]
    ].map(v => [v[0] * iScale, v[1] * iScale, v[2] * iScale]);
    const iFaces = [
      [0, 8, 4], [0, 4, 6], [0, 6, 10], [0, 10, 2], [0, 2, 8],
      [1, 4, 9], [1, 9, 3], [1, 3, 11], [1, 11, 6], [1, 6, 4],
      [2, 5, 8], [2, 7, 5], [2, 10, 7], [3, 9, 5], [3, 5, 7], [3, 7, 11],
      [8, 5, 9], [8, 9, 4], [10, 6, 11], [10, 11, 7]
    ];
    models.icosahedron = orientModel({ vertices: iVerts, faces: iFaces });

    const oVerts = [[ 1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const oFaces = [
      [0, 2, 4], [0, 4, 3], [0, 3, 5], [0, 5, 2],
      [1, 4, 2], [1, 3, 4], [1, 5, 3], [1, 2, 5]
    ];
    models.octahedron = orientModel({ vertices: oVerts, faces: oFaces });

    const cScale = 1 / Math.sqrt(3);
    const cubeVerts = [
      [ 1, 1, 1], [ 1, 1, -1], [ 1, -1, 1], [ 1, -1, -1],
      [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]
    ].map(v => [v[0] * cScale, v[1] * cScale, v[2] * cScale]);
    const cubeFaces = [
      [0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]
    ];
    models.cube = orientModel({ vertices: cubeVerts, faces: cubeFaces });

    const coScale = 1 / Math.SQRT2;
    const cuboctaVerts = [
      [ 1, 1, 0], [ 1, -1, 0], [-1, -1, 0], [-1, 1, 0],
      [ 1, 0, 1], [ 1, 0, -1], [-1, 0, -1], [-1, 0, 1],
      [ 0, 1, 1], [ 0, 1, -1], [ 0, -1, -1], [ 0, -1, 1]
    ].map(v => [v[0] * coScale, v[1] * coScale, v[2] * coScale]);
    const rawCuboctaFaces = [
      [0, 4, 1, 5], [3, 6, 2, 7], [0, 8, 3, 9], [1, 10, 2, 11], [4, 8, 7, 11], [5, 10, 6, 9],
      [0, 8, 4], [0, 5, 9], [1, 4, 11], [1, 10, 5], [3, 7, 8], [3, 9, 6], [2, 11, 7], [2, 6, 10]
    ];
    models.cuboctahedron = orientModel({ vertices: cuboctaVerts, faces: rawCuboctaFaces });

    const tipScale = 1 / Math.sqrt(3);
    const vVal = 1 / Math.sqrt(3);
    const stellatedVerts = [
      [ 1, 1, 1], [ 1, 1, -1], [ 1, -1, 1], [ 1, -1, -1],
      [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]
    ].map(v => [v[0] * tipScale, v[1] * tipScale, v[2] * tipScale]);
    stellatedVerts.push([vVal, 0, 0], [-vVal, 0, 0], [0, vVal, 0], [0, -vVal, 0], [0, 0, vVal], [0, 0, -vVal]);
    const rawStellatedFaces = [
      [0, 8, 10], [0, 10, 12], [0, 12, 8], [1, 8, 10], [1, 10, 13], [1, 13, 8],
      [2, 8, 11], [2, 11, 12], [2, 12, 8], [3, 8, 11], [3, 11, 13], [3, 13, 8],
      [4, 9, 10], [4, 10, 12], [4, 12, 9], [5, 9, 10], [5, 10, 13], [5, 13, 9],
      [6, 9, 11], [6, 11, 12], [6, 12, 9], [7, 9, 11], [7, 11, 13], [7, 13, 9]
    ];
    models.stellated_octahedron = orientModel({ vertices: stellatedVerts, faces: rawStellatedFaces });

    const tScale = 1 / Math.sqrt(3);
    const tVerts = [[ 1, 1, 1], [ 1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(v => [v[0] * tScale, v[1] * tScale, v[2] * tScale]);
    const tFaces = [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]];
    models.tetrahedron = orientModel({ vertices: tVerts, faces: tFaces });

    return models;
  }

  let _cachedModels = null;
  const PolyhedronModels = {
    getModels() {
      if (!_cachedModels) _cachedModels = createModels();
      return _cachedModels;
    },
    orientModel
  };

  // ==========================================================================
  // 2. 3-AXIS HARMONIC PRE-RENDERED SPRITE SHEET CACHE
  // ==========================================================================
  class PolyhedronLoopCacheClass {
    constructor() {
      this.enabled = true;
      this.dirty = true;
      this.polyRender = null;
      this.sheets = {};
      this._bakeToken = 0;
      this.COLORS = ['red', 'blue', 'yellow', 'purple', 'orange', 'green', 'ether'];
      this._configureLayout();
    }

    _configureLayout() {
      const isMobile = typeof window !== 'undefined' && (
        window.matchMedia?.('(pointer: coarse)')?.matches ||
        Math.min(window.innerWidth || 999, window.innerHeight || 999) <= 560
      );
      this.duration = 6.0;
      this.frameCount = 720;
      this.frameSize = isMobile ? 64 : 96;
      this.baseRadius = isMobile ? (46.0 * (64 / 96)) : 46.0;

      const maxTex = global.CosmicDomainWarp?.maxTextureSize || 8192;
      const needSplit = (30 * this.frameSize > maxTex) || (24 * this.frameSize > maxTex);
      if (needSplit) {
        this.sheetsPerColor = 2;
        this.framesPerSheet = 360;
        this.cols = 20;
        this.rows = 18;
      } else {
        this.sheetsPerColor = 1;
        this.framesPerSheet = 720;
        this.cols = 30;
        this.rows = 24;
      }

      this.frameSheetIdx = new Uint8Array(this.frameCount);
      this.frameSX = new Int16Array(this.frameCount);
      this.frameSY = new Int16Array(this.frameCount);
      this.initLUT();
    }

    initLUT() {
      const fSize = this.frameSize, cols = this.cols, perSheet = this.framesPerSheet;
      for (let k = 0; k < this.frameCount; k++) {
        this.frameSheetIdx[k] = Math.floor(k / perSheet);
        const localK = k % perSheet;
        this.frameSX[k] = (localK % cols) * fSize;
        this.frameSY[k] = Math.floor(localK / cols) * fSize;
      }
    }

    init(polyRender, opts = null) {
      this.polyRender = polyRender;
      if (polyRender) polyRender.loopCache = this;
      this._configureLayout();
      if (opts && (opts.timeSliced || opts.async)) return this.bakeAllAsync(opts);
      this.bakeAll();
      return this;
    }

    invalidate() {
      this._bakeToken++;
      this.dirty = true;
    }

    _ensureColorSheets(colorName) {
      const sheetW = this.cols * this.frameSize, sheetH = this.rows * this.frameSize;
      const count = this.sheetsPerColor;
      let arr = this.sheets[colorName];
      const valid = Array.isArray(arr) && arr.length === count
        && arr.every(s => s?.canvas && s.ctx && s.canvas.width === sheetW && s.canvas.height === sheetH);
      if (!valid) {
        arr = [];
        for (let i = 0; i < count; i++) {
          const canvas = document.createElement('canvas');
          canvas.width = sheetW;
          canvas.height = sheetH;
          const sCtx = canvas.getContext('2d', { alpha: true });
          if (!sCtx) { this.enabled = false; this.sheets = {}; return null; }
          arr.push({ canvas, ctx: sCtx });
        }
        this.sheets[colorName] = arr;
      }
      for (let i = 0; i < arr.length; i++) arr[i].ctx.clearRect(0, 0, sheetW, sheetH);
      return arr;
    }

    _renderFrame(poly, model, style, colorName, sheetsArr, k) {
      const half = this.frameSize * 0.5;
      const polyR = this.baseRadius * (colorName === 'ether' ? 0.77 : 0.80);
      const theta = (k / this.frameCount) * Math.PI * 2;
      const sObj = sheetsArr[this.frameSheetIdx[k]];
      poly.renderProjectedPolyhedron(
        sObj.ctx, this.frameSX[k] + half, this.frameSY[k] + half,
        polyR, model, 2 * theta, 3 * theta, theta, colorName, style, false, 1.0
      );
    }

    bakeColor(colorName) {
      if (!this.polyRender || !this.enabled) return null;
      const poly = this.polyRender;
      const modelKey = poly.POLYHEDRON_MAP[colorName];
      if (!modelKey || !poly.models[modelKey]) return null;
      const model = poly.models[modelKey];
      const style = poly.overrideStyle || 'gem';
      const sheetsArr = this._ensureColorSheets(colorName);
      if (!sheetsArr) return null;

      try {
        for (let k = 0; k < this.frameCount; k++) {
          this._renderFrame(poly, model, style, colorName, sheetsArr, k);
        }
      } catch (_) {
        this.enabled = false;
        this.sheets = {};
        return null;
      }
      return sheetsArr;
    }

    bakeAll() {
      if (!this.polyRender || !this.enabled) return;
      for (let i = 0; i < this.COLORS.length; i++) {
        if (!this.bakeColor(this.COLORS[i])) {
          this.enabled = false;
          this.sheets = {};
          return;
        }
      }
      this.dirty = false;
    }

    async bakeAllAsync(opts = {}) {
      if (!this.polyRender || !this.enabled) return this;
      const token = ++this._bakeToken;
      const poly = this.polyRender;
      const style = poly.overrideStyle || 'gem';
      const budgetMs = Math.max(2, Number(opts.frameBudgetMs) || 6.5);
      const totalFrames = this.COLORS.length * this.frameCount;
      const yieldFrame = () => (typeof requestAnimationFrame === 'function'
        ? new Promise((r) => requestAnimationFrame(r))
        : new Promise((r) => setTimeout(r, 0)));

      let baked = 0;
      let sliceStart = performance.now();

      for (let c = 0; c < this.COLORS.length; c++) {
        if (token !== this._bakeToken || !this.enabled) return this;
        const colorName = this.COLORS[c];
        const modelKey = poly.POLYHEDRON_MAP[colorName];
        const model = modelKey ? poly.models[modelKey] : null;
        if (!model) { baked += this.frameCount; continue; }

        const sheetsArr = this._ensureColorSheets(colorName);
        if (!sheetsArr) return this;

        for (let k = 0; k < this.frameCount; k++) {
          if (token !== this._bakeToken || !this.enabled) return this;
          try {
            this._renderFrame(poly, model, style, colorName, sheetsArr, k);
          } catch (_) {
            this.enabled = false;
            this.sheets = {};
            return this;
          }
          baked++;
          if ((k & 3) === 3 && (performance.now() - sliceStart) >= budgetMs) {
            if (typeof opts.onProgress === 'function') opts.onProgress(baked, totalFrames);
            await yieldFrame();
            sliceStart = performance.now();
          }
        }
        if (typeof opts.onProgress === 'function') opts.onProgress(baked, totalFrames);
        await yieldFrame();
        sliceStart = performance.now();
      }

      if (token === this._bakeToken) this.dirty = false;
      return this;
    }

    getSheet(colorName) {
      if (this.dirty) this.bakeAll();
      let sheetsArr = this.sheets[colorName];
      if (!sheetsArr) sheetsArr = this.bakeColor(colorName);
      return sheetsArr;
    }

    draw(ctx, cx, cy, radius, colorName, time = 0, customAlpha = null, seedPhase = null, seedTilt = null) {
      if (!this.enabled) return false;
      const sheetsArr = this.getSheet(colorName);
      if (!sheetsArr || !sheetsArr.length) return false;

      if (seedPhase === null || seedPhase === undefined || seedTilt === null || seedTilt === undefined) {
        const s1 = Math.abs(Math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453);
        if (seedPhase === null || seedPhase === undefined) seedPhase = s1 - Math.floor(s1);
        const s2 = Math.abs(Math.cos(cx * 39.346 + cy * 11.135) * 24634.6345);
        if (seedTilt === null || seedTilt === undefined) seedTilt = s2 - Math.floor(s2);
      }

      const progress = ((time / this.duration) + seedPhase) % 1.0;
      const normProgress = progress < 0 ? progress + 1.0 : progress;
      const frameIndex = Math.floor(normProgress * this.frameCount) % this.frameCount;
      const tiltAngle = (seedTilt * 2.0 - 1.0) * Math.PI;

      const fSize = this.frameSize;
      const destSize = fSize * (radius / this.baseRadius);
      const halfDest = destSize * 0.5;
      const sObj = sheetsArr[this.frameSheetIdx[frameIndex]] || sheetsArr[0];
      if (!sObj?.canvas) return false;

      ctx.save();
      ctx.translate(cx, cy);
      if (customAlpha !== null && customAlpha !== undefined) {
        ctx.globalAlpha = (ctx.globalAlpha || 1.0) * customAlpha;
      }
      ctx.rotate(tiltAngle);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(sObj.canvas, this.frameSX[frameIndex], this.frameSY[frameIndex], fSize, fSize, -halfDest, -halfDest, destSize, destSize);
      ctx.restore();
      return true;
    }

    drawBatch(ctx, items, time = 0) {
      if (!this.enabled || !items || items.length === 0) return false;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      const baseTransform = ctx.getTransform();
      const baseAlpha = ctx.globalAlpha !== undefined ? ctx.globalAlpha : 1.0;

      const groups = {};
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const c = it.colorName;
        if (!groups[c]) groups[c] = [];
        groups[c].push(it);
      }

      const fSize = this.frameSize, bRad = this.baseRadius;
      const invDuration = 1.0 / this.duration, fCount = this.frameCount;
      let prevRadius = -1, destSize = 0, halfDest = 0;

      for (const colorName in groups) {
        const sheetsArr = this.getSheet(colorName);
        if (!sheetsArr || !sheetsArr.length) continue;
        const group = groups[colorName];
        for (let j = 0; j < group.length; j++) {
          const it = group[j];
          let sPhase = it.seedPhase, sTilt = it.seedTilt;
          if (sPhase === null || sPhase === undefined || sTilt === null || sTilt === undefined) {
            const s1 = Math.abs(Math.sin(it.cx * 12.9898 + it.cy * 78.233) * 43758.5453);
            if (sPhase === null || sPhase === undefined) sPhase = s1 - Math.floor(s1);
            const s2 = Math.abs(Math.cos(it.cx * 39.346 + it.cy * 11.135) * 24634.6345);
            if (sTilt === null || sTilt === undefined) sTilt = s2 - Math.floor(s2);
          }

          const progress = (time * invDuration + sPhase) % 1.0;
          const normProgress = progress < 0 ? progress + 1.0 : progress;
          const frameIndex = Math.floor(normProgress * fCount) % fCount;
          const tiltAngle = (sTilt * 2.0 - 1.0) * Math.PI;

          if (it.radius !== prevRadius) {
            prevRadius = it.radius;
            destSize = fSize * (it.radius / bRad);
            halfDest = destSize * 0.5;
          }

          const sObj = sheetsArr[this.frameSheetIdx[frameIndex]] || sheetsArr[0];
          if (!sObj?.canvas) continue;

          ctx.setTransform(baseTransform);
          ctx.translate(it.cx, it.cy);
          ctx.globalAlpha = (it.customAlpha !== null && it.customAlpha !== undefined) ? (baseAlpha * it.customAlpha) : baseAlpha;
          ctx.rotate(tiltAngle);
          ctx.drawImage(sObj.canvas, this.frameSX[frameIndex], this.frameSY[frameIndex], fSize, fSize, -halfDest, -halfDest, destSize, destSize);
        }
      }

      ctx.setTransform(baseTransform);
      ctx.globalAlpha = baseAlpha;
      ctx.restore();
      return true;
    }

    getVramAllocMB() {
      let totalBytes = 0;
      for (const cKey in this.sheets) {
        const arr = this.sheets[cKey];
        if (!Array.isArray(arr)) continue;
        for (let i = 0; i < arr.length; i++) {
          const c = arr[i]?.canvas;
          if (c) totalBytes += c.width * c.height * 4;
        }
      }
      return totalBytes / (1024 * 1024);
    }
  }

  const loopCache = new PolyhedronLoopCacheClass();
  global.PolyhedronModels = PolyhedronModels;
  global.PolyhedronLoopCache = loopCache;
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Polyhedron_Models', PolyhedronModels);
  global.ROLL_CALL.set('Polyhedron_Loop_Cache', loopCache);
})(typeof window !== 'undefined' ? window : this);
