/**
 * @fileoverview Sigilverse/cells/core/Component_Disease.js - Disease Hazard Registry, Growth, Destruction & Rendering
 * @description Consolidated Disease hazard module (state, shape registry, placement, Turn 7+ periodic spawns,
 *   growth/slithering, Phase/Burn destruction, off-board damage, snapshots, and canvas rendering).
 */

(function(global) {
  'use strict';

  class ComponentDiseaseClass {
    constructor() {
      this.name = 'Disease';
      this.type = 'hazard';
      this.shapes = new Map(); // plagueId -> PlagueShape
      this.nextId = 0;
    }

    /**
     * Resets all active plague shapes (e.g. on new game or full board reset).
     */
    reset() {
      this.shapes.clear();
      this.nextId = 0;
    }

    /**
     * Checks if a tile or coordinate is a Disease component.
     * @param {Object} tile
     * @returns {boolean}
     */
    isDisease(tile) {
      return !!tile && (tile.color === 'disease' || tile.isDisease === true);
    }

    /**
     * Initializes and registers a new individual PlagueShape.
     * @param {number} q
     * @param {number} r
     * @param {boolean} onBoard
     * @param {number} spawnTurn
     * @returns {Object} Newly created PlagueShape
     */
    initPlagueShape(q, r, onBoard = true, spawnTurn = 1) {
      const state = global.GameState;
      const key = `${q},${r}`;
      const shapeId = 'plague_' + (++this.nextId);

      const shape = {
        id: shapeId,
        components: [{ q, r, key, onBoard }],
        offBoard: !onBoard,
        spawnTurn
      };

      this.shapes.set(shapeId, shape);

      if (onBoard && state && state.board) {
        const tile = state.board.get(key);
        if (tile) {
          tile.color = 'disease';
          tile.sigilId = null;
          tile.locked = false;
          tile.phased = false;
          tile.weaveStep = null;
          tile.plagueId = shapeId;
        }
      }

      return shape;
    }

    /**
     * Registers a plague component placed onto the board by the player from a Material.
     * @param {number} q
     * @param {number} r
     * @param {number} turn
     * @returns {Object} Newly registered PlagueShape
     */
    registerPlacedPlague(q, r, turn = 1) {
      return this.initPlagueShape(q, r, true, turn);
    }

    /**
     * Spawns a brand new 1-component PlagueShape on a random vacant board tile
     * once every 6 turns starting on Turn 7 (Turn 7, 13, 19, 25...).
     * @param {Object} state - GameState instance
     * @returns {boolean} True if a plague spawned
     */
    spawnBoardPlagueIfDue(state) {
      if (!state || !state.board) return false;
      const round = state.round || 1;

      // Spawns once every 6 turns, starting on Turn 7
      if (round < 7 || ((round - 7) % 6 !== 0)) {
        return false;
      }

      // Gather all completely vacant tiles on the board (no component, no covered component)
      const vacantTiles = [];
      for (const [key, tile] of state.board.entries()) {
        if (!tile.color && !tile.coveredComponent && !tile.burned && !tile.phased && !tile.locked && !tile.woven && !tile.plagueId) {
          vacantTiles.push({ q: tile.q, r: tile.r, key });
        }
      }

      if (vacantTiles.length === 0) return false;

      // Pick a random vacant tile
      const picked = vacantTiles[Math.floor(Math.random() * vacantTiles.length)];
      this.initPlagueShape(picked.q, picked.r, true, round);
      global.BoardRippleRenderer?.triggerPlacementRipple([{ q: picked.q, r: picked.r }], 'disease', { profile: 'disease', bands: 1 });

      if (global.AudioSynth) {
        if (typeof global.AudioSynth.playDiseaseGrow === 'function') {
          global.AudioSynth.playDiseaseGrow();
        } else {
          global.AudioSynth.playClick?.();
        }
      }

      if (global.UISidebars) {
        global.UISidebars.showToast(`☣️ PLAGUE SPAWN: A wild plague spore emerged at (${picked.q}, ${picked.r})!`);
        global.UISidebars.updateHpBar?.();
      }

      return true;
    }

    /**
     * Executes the beginning-of-turn Plague growth for all existing Plague Shapes:
     * - Size 1 to 3: Grows by appending 1 component to a valid adjacent location (1 -> 2 -> 3 -> 4).
     * - Size 4: Selects a valid adjacent location, places head, and moves oldest component (tail) there.
     * - Valid locations: Adjacent tiles without Ether or Plague components.
     * - Covering: Covering a normal component stores it in tile.coveredComponent (cannot form sigils, deals pending damage).
     * - Off-Board: Growing off-board tags the entire shape off-board for end-of-turn removal with damage equal to component count.
     * @param {Object} state - GameState instance
     * @returns {{ grownCount: number, movedCount: number, coveredCount: number }}
     */
    /**
     * Collects staggered Plague growth tasks for all existing on-board Plague Shapes.
     * Snapshotted prior to round spawns so newly spawned Blight does not also grow on the same turn.
     */
    prepareTurnGrowth(state) {
      if (!state || !state.board) return { tasks: [], finish: () => ({ grownCount: 0, movedCount: 0, coveredCount: 0 }) };
      const hexMath = global.HexMath;
      if (!hexMath) return { tasks: [], finish: () => ({ grownCount: 0, movedCount: 0, coveredCount: 0 }) };

      let totalGrown = 0, totalMoved = 0, totalCovered = 0;

      // Iterate through all active Plague Shapes (off-board shapes persist and must grow onto valid on-board tiles)
      const activeShapes = Array.from(this.shapes.values()).filter(Boolean);

      // Sort active shapes by lowest Tile ID among all constituent tile locations
      const getShapeLowestTileId = (s) => {
        let minId = 999999;
        if (!s.components || s.components.length === 0) return minId;
        for (const c of s.components) {
          const tid = hexMath.getTileId ? hexMath.getTileId(c.q, c.r) : null;
          if (tid && tid < minId) minId = tid;
        }
        return minId;
      };
      activeShapes.sort((a, b) => getShapeLowestTileId(a) - getShapeLowestTileId(b));

      const growSingleShape = (shape, sIdx, stepDone) => {
        if (!shape) { stepDone?.(); return; }

        // Step 1: For 4-part bodies, select least-connected component (protecting bridges from removal)
        let partToRemove = null, remainingParts = shape.components;
        if (shape.components.length >= 4) {
          const counts = shape.components.map(c1 => ({
            comp: c1,
            deg: shape.components.reduce((d, c2) => d + (c1 !== c2 && hexMath.hexDistanceBetween(c1.q, c1.r, c2.q, c2.r) === 1 ? 1 : 0), 0)
          }));
          const minDeg = Math.min(...counts.map(i => i.deg));
          const minTies = counts.filter(i => i.deg === minDeg);
          partToRemove = minTies[Math.floor(Math.random() * minTies.length)].comp;
          remainingParts = shape.components.filter(c => c !== partToRemove);
        }

        // Step 2: Gather valid candidates adjacent to surviving components
        const frontierCandidates = [];
        const seenKeys = new Set();
        for (const comp of remainingParts) {
          const neighbors = hexMath.getNeighbors(comp.q, comp.r);
          for (const [nq, nr] of neighbors) {
            const nKey = `${nq},${nr}`;
            if (seenKeys.has(nKey)) continue;
            seenKeys.add(nKey);

            // Cannot grow onto existing disease/plague component on-board
            const isOnBoard = state.isInsideBoard(nq, nr);
            if (shape.offBoard && !isOnBoard) continue; // Off-board disease cannot grow further off-board
            const boardTile = isOnBoard ? state.board.get(nKey) : null;
            if (boardTile && (boardTile.color === 'disease' || boardTile.plagueId)) continue;

            // Cannot grow onto Ether components
            if (boardTile && (boardTile.color === 'ether' || boardTile.isEther)) continue;

            // Flat Rule: Cannot grow onto any enchanted tile space (Phased, Fortified/Locked, Burned, Woven)
            if (boardTile && (boardTile.phased || boardTile.locked || boardTile.burned || boardTile.woven || boardTile.weaveStep)) continue;

            // Cannot grow onto existing off-board disease tiles
            const isOffBoardDisease = state.activeDamageTiles && state.activeDamageTiles.some(
              d => d.q === nq && d.r === nr && (d.color === 'disease' || d.isDisease)
            );
            if (isOffBoardDisease) continue;

            frontierCandidates.push({ q: nq, r: nr, key: nKey, onBoard: isOnBoard, tile: boardTile });
          }
        }

        if (frontierCandidates.length === 0) { stepDone?.(); return; } // Shape completely surrounded

        // Step 3: Pick a random valid frontier candidate
        const pickIdx = Math.floor(Math.random() * frontierCandidates.length);
        const chosen = frontierCandidates[pickIdx];

        // Step 4: Setup off-board state or on-board tile state
        if (!chosen.onBoard) {
          shape.offBoard = true;
          shape.greyBackTileAlpha = 0.0;
          if (state.activeDamageTiles && !state.activeDamageTiles.some(d => d.q === chosen.q && d.r === chosen.r)) {
            state.activeDamageTiles.push({ q: chosen.q, r: chosen.r, color: 'disease', isDisease: true, plagueShapeId: shape.id });
          }
          if (global.UISidebars) {
            global.UISidebars.showToast(`⚠️ PLAGUE OFF-BOARD: Plague ${shape.id} breached the hull! (-1 HP/turn until purged or slithered back)`);
          }
        } else {
          // On-board growth onto non-enchanted tile
          const targetTile = chosen.tile;

          if (targetTile.color !== null) {
            targetTile.coveredComponent = {
              color: targetTile.color,
              sigilId: targetTile.sigilId || null,
              locked: false,
              lockOwner: null
            };
            totalCovered++;
          }

          targetTile.color = 'disease'; targetTile.sigilId = null; targetTile.locked = false;
          targetTile.lockOwner = null; targetTile.phased = false; targetTile.phaseOwner = null;
          targetTile.weaveStep = null; targetTile.plagueId = shape.id;
        }

        // Step 5: Growth phase (size < 4) vs Slither phase (size == 4)
        if (!partToRemove) {
          // Growth phase: Append new component and play spawn animation
          shape.components.push({ q: chosen.q, r: chosen.r, key: chosen.key, onBoard: chosen.onBoard });
          totalGrown++;

          if (!chosen.onBoard && state.activeDamageTiles) {
            shape.components.forEach(c => {
              if (!c.onBoard && !state.activeDamageTiles.some(d => d.q === c.q && d.r === c.r)) {
                state.activeDamageTiles.push({ q: c.q, r: c.r, color: 'disease', isDisease: true, plagueShapeId: shape.id });
              }
            });
          }

          const onGrowDone = () => {
            if (global.AudioSynth?.playDiseaseGrow) global.AudioSynth.playDiseaseGrow();
            global.BoardRenderer?.render?.();
            stepDone?.();
          };

          if (global.BoardRippleRenderer?.playSpawnAnimation) {
            const onSpawnTick = !chosen.onBoard ? (t) => { shape.greyBackTileAlpha = t; } : null;
            global.BoardRippleRenderer.playSpawnAnimation({ q: chosen.q, r: chosen.r }, 'disease', () => {
              if (!chosen.onBoard) shape.greyBackTileAlpha = 1.0;
              onGrowDone();
            }, null, { onTick: onSpawnTick });
          } else {
            global.BoardRippleRenderer?.triggerPlacementRipple([{ q: chosen.q, r: chosen.r }], 'disease', { profile: 'disease', bands: 1 });
            onGrowDone();
          }
        } else {
          // Slither phase: Size is 4, move least-connected component (partToRemove) to chosen location
          let tailCleared = false;
          const clearTail = () => {
            if (tailCleared) return;
            tailCleared = true;
            const oldTile = state.board.get(partToRemove.key);
            if (oldTile) {
              if (oldTile.plagueId === shape.id) {
                oldTile.color = null; oldTile.plagueId = null; oldTile.coveredComponent = null;
              } else if (oldTile.underneath?.plagueId === shape.id) {
                oldTile.underneath = null; oldTile.coveredComponent = null;
              }
            }
            if (state.activeDamageTiles) {
              state.activeDamageTiles = state.activeDamageTiles.filter(d => !(d.q === partToRemove.q && d.r === partToRemove.r));
            }
            shape.components = remainingParts.slice();
            if (!shape.components.some(c => c.key === chosen.key)) {
              shape.components.push({ q: chosen.q, r: chosen.r, key: chosen.key, onBoard: chosen.onBoard });
            }
            shape.offBoard = shape.components.some(c => !c.onBoard);
            if (state.activeDamageTiles && shape.offBoard) {
              shape.components.forEach(c => {
                if (!c.onBoard && !state.activeDamageTiles.some(d => d.q === c.q && d.r === c.r)) {
                  state.activeDamageTiles.push({ q: c.q, r: c.r, color: 'disease', isDisease: true, plagueShapeId: shape.id });
                }
              });
            }
            global.BoardRenderer?.render?.();
          };

          const onSlitherDone = () => {
            clearTail();
            totalMoved++;
            if (global.AudioSynth?.playDiseaseGrow) global.AudioSynth.playDiseaseGrow();
            global.BoardRenderer?.render?.();
            stepDone?.();
          };

          if (global.BoardRippleRenderer?.playSlitherAnimation) {
            const onSpawnTick = !chosen.onBoard ? (t) => { shape.greyBackTileAlpha = t; } : null;
            global.BoardRippleRenderer.playSlitherAnimation(
              { q: partToRemove.q, r: partToRemove.r },
              { q: chosen.q, r: chosen.r },
              'disease',
              () => {
                if (!chosen.onBoard) shape.greyBackTileAlpha = 1.0;
                onSlitherDone();
              },
              clearTail,
              onSpawnTick
            );
          } else {
            onSlitherDone();
            global.BoardRippleRenderer?.triggerPlacementRipple([{ q: chosen.q, r: chosen.r }], 'disease', { profile: 'disease', bands: 1 });
          }
        }
      };

      const finish = () => {
        if (totalGrown > 0 || totalMoved > 0 || totalCovered > 0) {
          if (global.AudioSynth && !global.BoardRippleRenderer?.runStaggeredWave && !global.BoardRippleRenderer?.runSequentialPlacement) {
            if (typeof global.AudioSynth.playDiseaseGrow === 'function') global.AudioSynth.playDiseaseGrow();
            else global.AudioSynth.playClick?.();
          }
          if (global.UISidebars) {
            const coveredMsg = totalCovered > 0 ? ` (${totalCovered} normal component(s) covered!)` : '';
            global.UISidebars.showToast(`☣️ PLAGUE ACTIVE: ${totalGrown} grew, ${totalMoved} slithered${coveredMsg}`);
            global.UISidebars.updateHpBar?.();
          }
          if (state.evaluateSigils) state.evaluateSigils();
        }
        return { grownCount: totalGrown, movedCount: totalMoved, coveredCount: totalCovered };
      };

      const tasks = activeShapes.map((shape, i) => (stepDone) => growSingleShape(shape, i, stepDone));
      return { tasks, finish };
    }

    advanceTurnGrowth(state, onComplete) {
      const wave = this.prepareTurnGrowth(state);
      if (wave.tasks.length === 0) {
        const res = wave.finish();
        onComplete?.(res);
        return res;
      }
      if (global.BoardRippleRenderer?.runStaggeredWave && (global.BoardRippleRenderer?.playSpawnAnimation || global.BoardRippleRenderer?.playSlitherAnimation)) {
        global.BoardRippleRenderer.runStaggeredWave(wave.tasks, () => {
          const res = wave.finish();
          onComplete?.(res);
        });
      } else {
        wave.tasks.forEach(t => t(() => {}));
        const res = wave.finish();
        onComplete?.(res);
        return res;
      }
      return { grownCount: 0, movedCount: 0, coveredCount: 0 };
    }
  }

  const componentDiseaseInstance = new ComponentDiseaseClass();

  // Register with global Roll Call
  global.ComponentDiseaseClass = ComponentDiseaseClass;
  global.ComponentDisease = componentDiseaseInstance;

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';

  const Proto = (global.ComponentDiseaseClass && global.ComponentDiseaseClass.prototype) ||
                (global.ComponentDisease && Object.getPrototypeOf(global.ComponentDisease));

  if (!Proto) {
    console.error('[Component_Disease_1.1] ComponentDiseaseClass prototype not found. Ensure Component_Disease_1.0.js is loaded first.');
    return;
  }

  /**
   * Completely destroys a PlagueShape without inflicting damage:
   * - Frees any components covered by its non-incinerated parts.
   * - If directHitKey is specified (e.g. from Fire Burn or Phase alignment detonate),
   *   that specific tile was incinerated/cleared directly.
   * - All other components of the shape dissolve, restoring what they covered.
   * @param {string} plagueId - ID of the PlagueShape
   * @param {string} reason - Cause of destruction ('burn' | 'phase')
   * @param {string|Array<string>|Set<string>} directHitKey - Coordinate key(s)
   * @returns {Object|null} Dissolution record
   */
  Proto.destroyPlagueShape = function(plagueId, reason = 'burn', directHitKey = null, opts = {}) {
    const state = global.GameState;
    if (!plagueId) return null;

    const shape = this.shapes.get(plagueId);
    if (!shape) return null;

    let freedComponentsCount = 0;
    const dissolutionRecord = {
      plagueId: shape.id,
      reason: reason,
      shapeSnapshot: JSON.parse(JSON.stringify(shape)),
      clearedTiles: []
    };

    const directHitSet = directHitKey instanceof Set
      ? directHitKey
      : (Array.isArray(directHitKey)
        ? new Set(directHitKey)
        : new Set(directHitKey ? [directHitKey] : []));

    shape.components.forEach(comp => {
      if (directHitSet.has(comp.key)) return; // Direct hit tile handled by calling spell

      if (state && state.board) {
        const tile = state.board.get(comp.key);
        if (tile && (tile.plagueId === plagueId || tile.color === 'disease' || tile.underneath?.plagueId === plagueId)) {
          dissolutionRecord.clearedTiles.push({
            key: comp.key,
            previousColor: 'disease',
            previousPlagueId: plagueId,
            previousCoveredComponent: tile.coveredComponent ? { ...tile.coveredComponent } : null
          });

          if (tile.phased) {
            // Phased component remains on top! Only restore or clear what was underneath
            if (tile.coveredComponent) {
              tile.underneath = {
                color: tile.coveredComponent.color,
                sigilId: tile.coveredComponent.sigilId || null,
                locked: tile.coveredComponent.locked || false,
                lockOwner: tile.coveredComponent.lockOwner || null
              };
              tile.coveredComponent = null;
              freedComponentsCount++;
            } else {
              tile.underneath = null;
            }
            tile.plagueId = null;
          } else {
            if (tile.coveredComponent) {
              // Restore covered normal component
              tile.color = tile.coveredComponent.color;
              tile.sigilId = tile.coveredComponent.sigilId || null;
              tile.locked = tile.coveredComponent.locked || false;
              tile.lockOwner = tile.coveredComponent.lockOwner || null;
              tile.coveredComponent = null;
              tile.plagueId = null;
              freedComponentsCount++;
            } else {
              tile.color = null;
              tile.sigilId = null;
              tile.plagueId = null;
            }
            if (tile.underneath?.plagueId === plagueId || tile.underneath?.color === 'disease') tile.underneath = null;
          }
        }
      }
    });

    // Purge all pending damage segments registered for this plague shape in activeDamageTiles
    if (state && state.activeDamageTiles) {
      state.activeDamageTiles = state.activeDamageTiles.filter(
        d => d.plagueShapeId !== plagueId && !shape.components.some(c => c.q === d.q && c.r === d.r && (d.color === 'disease' || d.isDisease))
      );
    }

    this.shapes.delete(plagueId);

    const bonusPts = 1;
    dissolutionRecord.bonusPoints = bonusPts;
    if (state) {
      if (!opts?.deferScore) {
        if (global.NativeStatPod?.awardArrivedScorePoint) global.NativeStatPod.awardArrivedScorePoint(bonusPts);
        else state.score = (state.score || 0) + bonusPts;
      }
      state.roundBonusPoints = (state.roundBonusPoints || 0) + bonusPts;
    }

    if (global.UISidebars) {
      const freedMsg = freedComponentsCount > 0 ? ` (${freedComponentsCount} covered component(s) freed!)` : '';
      const actionLabel = reason === 'phase' ? 'Water Phase Alignment' : 'Fire Burn';
      global.UISidebars.showToast(`✨ PLAGUE PURGED (+${bonusPts} PTS): Plague ${plagueId} dissolved via ${actionLabel}!${freedMsg}`);
      global.UISidebars.updateHpBar?.();
    }

    if (state && state.evaluateSigils) {
      state.evaluateSigils();
    }

    return dissolutionRecord;
  };

  /**
   * Calculates the total count of normal components currently covered by plague components.
   * @param {Object} state - GameState instance
   * @returns {number}
   */
  Proto.getCoveredNormalComponentsCount = function(state) {
    if (!state || !state.board) return 0;
    let count = 0;
    for (const tile of state.board.values()) {
      if (tile && tile.coveredComponent) count++;
    }
    return count;
  };

  /**
   * Calculates the total impending damage from all Plague Shapes that have grown off-board.
   * @returns {number}
   */
  Proto.getOffBoardPlagueDamage = function() {
    let dmg = 0;
    for (const shape of this.shapes.values()) {
      if (shape.offBoard) dmg += 1;
    }
    return dmg;
  };

  /**
   * Creates a deep snapshot of the current plague shapes for undo/reversal tracking.
   * @returns {Object}
   */
  Proto.createSnapshot = function() {
    const serializedShapes = [];
    for (const [, shape] of this.shapes.entries()) {
      serializedShapes.push({
        id: shape.id,
        components: JSON.parse(JSON.stringify(shape.components)),
        offBoard: shape.offBoard,
        spawnTurn: shape.spawnTurn
      });
    }
    return { nextId: this.nextId, shapes: serializedShapes };
  };

  /**
   * Restores a previously created snapshot.
   * @param {Object} snap
   */
  Proto.restoreSnapshot = function(snap) {
    if (!snap) return;
    this.shapes.clear();
    this.nextId = snap.nextId || 0;
    if (snap.shapes && Array.isArray(snap.shapes)) {
      snap.shapes.forEach(s => {
        this.shapes.set(s.id, {
          id: s.id,
          components: JSON.parse(JSON.stringify(s.components)),
          offBoard: s.offBoard,
          spawnTurn: s.spawnTurn
        });
      });
    }
  };

  /**
   * Renders the Disease component canvas visual:
   * - Stark bone-white porcelain hexagon base
   * - Concentric pathogen spore ring and hazard core
   * - Off-board hazard styling with warning indicator
   * - Normal components underneath are invisible per design.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} x - Center X
   * @param {number} y - Center Y
   * @param {number} radius - Hexagon radius
   * @param {boolean} isOffBoard - Whether placed outside board boundary
   * @param {number} pulseTime - Animation ticker
   * @param {Object} math - HexMath instance
   */
  Proto.draw = function(ctx, x, y, radius, isOffBoard = false, pulseTime = 0, math = null) {
    const hexMath = math || global.HexMath;
    if (!hexMath) return;

    ctx.save();
    const pulse = (Math.sin(pulseTime * 3) + 1) * 0.5;

    // 1. Base Stark White Hexagon
    const baseFill = '#f8fafc';
    const baseStroke = isOffBoard
      ? `rgba(239, 68, 68, ${0.8 + pulse * 0.2})`
      : `rgba(203, 213, 225, ${0.7 + pulse * 0.3})`;
    const baseStrokeWidth = isOffBoard ? 2.5 : 1.5;

    // Dual-pass outer aura stroke (Zero Gaussian shadowBlur for mobile GPU efficiency)
    ctx.globalAlpha = 0.25;
    hexMath.drawHexagon(ctx, x, y, radius - 0.5, null, isOffBoard ? '#ef4444' : '#ffffff', baseStrokeWidth + 4.5);
    ctx.globalAlpha = 1.0;

    hexMath.drawHexagon(ctx, x, y, radius - 1.5, baseFill, baseStroke, baseStrokeWidth);
    ctx.restore();

    // 2. Inner Spore Contagion Core (Pale Slate / Ash)
    ctx.save();
    const coreRadius = radius * 0.45;
    const coreFill = 'rgba(148, 163, 184, 0.25)';
    const coreStroke = 'rgba(100, 116, 139, 0.5)';
    hexMath.drawHexagon(ctx, x, y, coreRadius, coreFill, coreStroke, 1);
    ctx.restore();

    // 3. Central Biohazard Glyph
    ctx.save();
    ctx.fillStyle = isOffBoard ? '#dc2626' : '#475569';
    ctx.font = `900 ${Math.round(radius * 0.5)}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('☣', x, y);
    ctx.restore();
  };

})(typeof window !== 'undefined' ? window : this);

(function(global) {
  'use strict';
  global.ROLL_CALL = global.ROLL_CALL || new Map();
  global.ROLL_CALL.set('Component_Disease', global.ComponentDisease);
})(typeof window !== 'undefined' ? window : this);
